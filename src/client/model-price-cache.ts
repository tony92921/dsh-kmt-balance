/**
 * Browser-side price catalog shared by the settings panel and turn-cost pills.
 *
 * The Host persists prices in `kmt-model-prices.json`; this cache only keeps
 * the latest copy in page memory and notifies open chat rows when it changes.
 * No secrets or network credentials live here.
 *
 * @module dsh-kmt-balance/client/model-price-cache
 */

import type { BalanceRemote, ModelPriceView } from '../shared/balance-rpc'

type PriceMap = Readonly<Record<string, ModelPriceView>>

let remote: BalanceRemote | undefined
let prices: PriceMap | undefined
let loading: Promise<void> | undefined
let lastAttemptAt = 0
let version = 0
let retryTimer: ReturnType<typeof setTimeout> | undefined
let retryCount = 0
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of [...listeners]) listener()
}

/** Observable source consumed through slot injection as `useModelPrices`. */
export const modelPriceSource = {
  getSnapshot(): PriceMap | undefined {
    return prices
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
}

/**
 * Replace the page's price map (e.g. from a settings listing response).
 * @param next - model id -> price view from the Host.
 */
export function publishModelPrices(next: Readonly<Record<string, ModelPriceView>>): void {
  version += 1
  prices = next
  emit()
}

/**
 * Read the Host's persisted prices once at activation.
 * @param nextRemote - mounted balance Remote, or undefined when unavailable.
 */
export function initModelPriceCache(nextRemote: BalanceRemote | undefined): void {
  remote = nextRemote
  retryCount = 0
  if (retryTimer !== undefined) {
    clearTimeout(retryTimer)
    retryTimer = undefined
  }
  void ensureModelPrices()
}

/**
 * Empty means the Host has not produced prices yet. A legacy persisted
 * conditional price lacks `billingExpr`; it is still usable for display, but
 * turn costs need the refreshed catalog that carries the expression.
 */
function needsRefresh(): boolean {
  if (prices === undefined) return true
  const views = Object.values(prices)
  if (views.length === 0) return true
  return views.some(view => (view.tiers?.length ?? 0) > 1 && view.billingExpr === undefined)
}

function scheduleRetry(): void {
  if (retryTimer !== undefined || retryCount >= 6) return
  retryCount += 1
  retryTimer = setTimeout(() => {
    retryTimer = undefined
    void ensureModelPrices()
  }, 5_200 * retryCount)
}

/**
 * Lazily fetch persisted prices when none are loaded, retrying an empty result
 * after a short gap so a boot-time race cannot leave chat costs permanently
 * blank. Concurrent callers share one request.
 */
export async function ensureModelPrices(): Promise<void> {
  if (remote === undefined || loading !== undefined || typeof remote.getModelPrices !== 'function') return
  if (!needsRefresh()) return
  const now = Date.now()
  if (now - lastAttemptAt < 5_000) return
  lastAttemptAt = now
  const startedVersion = version
  loading = remote.getModelPrices().then((result) => {
    if (result.ok && result.value !== undefined && version === startedVersion) {
      publishModelPrices(result.value)
    }
  }).catch(() => {
    // Keep whatever the settings panel already published; chat costs stay hidden.
  }).finally(() => {
    loading = undefined
    if (needsRefresh()) scheduleRetry()
  })
  await loading
}
