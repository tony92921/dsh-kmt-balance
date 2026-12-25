/**
 * A guarded wrapper around the station's rotating refresh cookie.
 *
 * ## Why this exists
 *
 * `new_api_refresh` is single-use: a successful refresh returns a new cookie in
 * `Set-Cookie` and invalidates the old one. Two refreshes carrying the same old
 * cookie cannot both succeed — the loser is rejected, and a rejected refresh can
 * invalidate the session itself. That is the observed "检测不到登录状态" after a
 * burst of requests.
 *
 * The burst comes from the callers, not from any one of them:
 *
 *  - `BalanceService.load()` refreshes whenever the token is within 30s of
 *    expiry, and it runs on mount, on a 60s timer (twice — the settings card and
 *    the composer dock mount separately), and on a 2.5s recovery poll;
 *  - `KeyService.ensureToken()` does the same check on every key listing;
 *  - while a login is pending, that 2.5s poll can fire for five minutes.
 *
 * With a dead cookie every one of those polls retries `/api/user/auth/refresh`,
 * which is what produces the station's "登录太频繁，请稍后再试".
 *
 * ## What the guard guarantees
 *
 *  1. **Single flight** — concurrent callers share one network rotation instead
 *     of each sending the same stale cookie.
 *  2. **Minimum interval** — two successful rotations cannot happen back to
 *     back, even from sequential callers.
 *  3. **Failure backoff** — after a failed refresh, no attempt is made until a
 *     escalating cooldown (capped) has elapsed.
 *
 * When throttled the guard is a *no-op*, not a rejector: the caller re-reads the
 * token file and proceeds with whatever it has. A still-valid token works; an
 * expired one fails its own `fetchSelf` with 401 and takes the normal quiet-auth
 * path. Either way the refresh endpoint is not hammered.
 *
 * @module dsh-kmt-connect/host/token-refresh
 */

import type { TokenFile } from './token-file'

/** The raw network refresh — the existing `refreshToken` routine. */
export type RefreshFn = (file: string, token: TokenFile) => Promise<void>

/** Tunables, injectable so the policy is testable without real timers. */
export interface GuardOptions {
  /** Shortest gap between two *successful* rotations. */
  minIntervalMs?: number
  /** Backoff after the first failure; doubles each subsequent failure. */
  baseBackoffMs?: number
  /** Upper bound for the failure backoff. */
  maxBackoffMs?: number
  /** Clock, injected for deterministic tests. */
  now?: () => number
}

/** Diagnostics, exposed only for tests and trace — never for user display. */
export interface GuardStats {
  inFlight: boolean
  failures: number
  nextAllowedAt: number
  lastSuccessAt: number
}

/** A refresh function with the three guarantees above. */
export interface GuardedRefresh {
  (file: string, token: TokenFile): Promise<void>
  stats(): GuardStats
}

const DEFAULTS = {
  minIntervalMs: 5_000,
  baseBackoffMs: 10_000,
  maxBackoffMs: 120_000,
}

/**
 * Wrap `raw` in a single-flight, rate-limited, failure-backed-off refresh.
 *
 * One instance must be shared by every caller of a given token file — that is
 * what makes the coalescing effective across balance reads and key listings.
 *
 * @param raw - the real network refresh.
 * @param options - tunables (see {@link GuardOptions}).
 * @returns the guarded refresh function.
 */
export function createGuardedRefresh(raw: RefreshFn, options: GuardOptions = {}): GuardedRefresh {
  const minInterval = options.minIntervalMs ?? DEFAULTS.minIntervalMs
  const baseBackoff = options.baseBackoffMs ?? DEFAULTS.baseBackoffMs
  const maxBackoff = options.maxBackoffMs ?? DEFAULTS.maxBackoffMs
  const now = options.now ?? (() => Date.now())

  let inFlight: Promise<void> | undefined
  let failures = 0
  let nextAllowedAt = 0
  let lastSuccessAt = 0

  const guarded = ((file: string, token: TokenFile): Promise<void> => {
    // 1. Coalesce every concurrent caller onto the one rotation already running.
    if (inFlight !== undefined) return inFlight

    // 2. Throttled: skip the network entirely. The caller re-reads the file and
    //    carries on with its current token; a dead one fails its own auth check.
    if (now() < nextAllowedAt) return Promise.resolve()

    const task = (async (): Promise<void> => {
      try {
        await raw(file, token)
        failures = 0
        lastSuccessAt = now()
        nextAllowedAt = lastSuccessAt + minInterval
      } catch (error) {
        failures += 1
        const backoff = Math.min(baseBackoff * 2 ** (failures - 1), maxBackoff)
        nextAllowedAt = now() + backoff
        throw error
      }
    })()

    inFlight = task
    // Settle the internal state on both outcomes. Using both branches of `then`
    // (rather than `finally`) keeps the derived promise resolved, so a failed
    // refresh never becomes an unhandled rejection just because we observe it.
    void task.then(
      () => { if (inFlight === task) inFlight = undefined },
      () => { if (inFlight === task) inFlight = undefined },
    )
    return task
  }) as GuardedRefresh

  guarded.stats = (): GuardStats => ({
    inFlight: inFlight !== undefined,
    failures,
    nextAllowedAt,
    lastSuccessAt,
  })

  return guarded
}
