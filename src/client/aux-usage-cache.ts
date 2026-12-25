/**
 * Browser-side cache of auxiliary model-call usage observed by the Host
 * (`session-title` etc.). Chat cost pills combine these with TurnTokenUsage.
 *
 * @module dsh-kmt-connect/client/aux-usage-cache
 */

import type { AuxiliaryUsageRecord, BalanceRemote } from '../shared/balance-rpc'

type AuxList = readonly AuxiliaryUsageRecord[]

let remote: BalanceRemote | undefined
let records: AuxList | undefined
let loading: Promise<void> | undefined
let lastAttemptAt = 0
let version = 0
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of [...listeners]) listener()
}

/** Observable source consumed through slot injection. */
export const auxiliaryUsageSource = {
  getSnapshot(): AuxList | undefined {
    return records
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
}

/** Replace page-side auxiliary usage records. */
export function publishAuxiliaryUsage(next: AuxList): void {
  version += 1
  records = next
  emit()
}

/** Bind the remote and warm the cache at plugin activation. */
export function initAuxiliaryUsageCache(nextRemote: BalanceRemote | undefined): void {
  remote = nextRemote
  void ensureAuxiliaryUsage()
}

/**
 * Refresh auxiliary usage. Calls are coalesced; `force` bypasses the short
 * cadence throttle (used once after a new reply in case a slow title call had
 * not settled when the row first rendered).
 */
export async function ensureAuxiliaryUsage(force = false): Promise<void> {
  if (remote === undefined || loading !== undefined || typeof remote.getAuxiliaryUsage !== 'function') return
  const now = Date.now()
  if (!force && records !== undefined && now - lastAttemptAt < 1_000) return
  lastAttemptAt = now
  const startedVersion = version
  loading = remote.getAuxiliaryUsage().then((result) => {
    if (result.ok && result.value !== undefined && version === startedVersion) {
      publishAuxiliaryUsage(result.value)
    }
  }).catch(() => {
    // Costs remain hidden until a later refresh succeeds; chat itself is unaffected.
  }).finally(() => {
    loading = undefined
  })
  await loading
}
