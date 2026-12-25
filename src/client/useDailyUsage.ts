/**
 * Shared 30-day usage data loop for the composer popover and the settings page.
 *
 * Both seats show the same chart and share one module-level cache and one
 * in-flight request, so mounting the settings page while the popover is open
 * never doubles the ~11 upstream log pages. The RPC is only issued while a seat
 * that actually displays the chart is active (`enabled`), keeping the 60-second
 * balance poll free of log paging.
 *
 * @module dsh-kmt-connect/client/useDailyUsage
 */

import { useCallback, useEffect, useState } from 'react'
import type { BalanceRemote, DailyUsagePoint } from '../shared/balance-rpc'

/** How long the client trusts a successful daily-usage read without refetching. */
const CLIENT_STALE_MS = 5 * 60_000

/** Shared state across mounted seats. */
export interface DailyUsageState {
  days: readonly DailyUsagePoint[] | undefined
  busy: boolean
  error: string | undefined
  refresh: () => Promise<void>
}

interface CacheEntry {
  at: number
  days: readonly DailyUsagePoint[]
}

let cache: CacheEntry | undefined
let busy = false
let error: string | undefined
let inflight: Promise<void> | undefined
const listeners = new Set<() => void>()

function snapshot(): { days: readonly DailyUsagePoint[] | undefined; busy: boolean; error: string | undefined } {
  return { days: cache?.days, busy, error }
}

function publish(): void {
  for (const listener of listeners) listener()
}

/** Drop the cached chart (e.g. after sign-out or an explicit balance refresh). */
export function invalidateDailyUsage(): void {
  cache = undefined
  error = undefined
  publish()
}

async function load(remote: BalanceRemote | undefined, force: boolean): Promise<void> {
  if (remote === undefined) return
  if (!force && cache !== undefined && Date.now() - cache.at < CLIENT_STALE_MS) return
  if (inflight !== undefined) return inflight
  busy = true
  error = undefined
  publish()
  inflight = (async () => {
    try {
      const result = await remote.getDailyUsage()
      if (result.ok === false) {
        error = 'chart.error'
        cache = undefined
      } else if (result.value.ok === false) {
        error = 'chart.error'
        cache = undefined
      } else {
        cache = { at: Date.now(), days: result.value.days }
        error = undefined
      }
    } catch {
      error = 'chart.error'
      cache = undefined
    } finally {
      busy = false
      inflight = undefined
      publish()
    }
  })()
  return inflight
}

/**
 * Subscribe a seat to the shared 30-day usage cache and fetch when active.
 * @param remote - the injected Remote face, or undefined before mount.
 * @param enabled - whether this seat currently displays the chart.
 * @returns the current days, loading flag, error key and a manual refresh action.
 */
export function useDailyUsage(remote: BalanceRemote | undefined, enabled: boolean): DailyUsageState {
  const [state, setState] = useState(snapshot)

  useEffect(() => {
    const receive = (): void => { setState(snapshot()) }
    listeners.add(receive)
    receive()
    return () => { listeners.delete(receive) }
  }, [])

  useEffect(() => {
    if (!enabled) return
    void load(remote, false)
  }, [remote, enabled])

  const refresh = useCallback(async (): Promise<void> => {
    await load(remote, true)
  }, [remote])

  return { ...state, refresh }
}
