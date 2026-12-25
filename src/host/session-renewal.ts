/**
 * When may the Kuaimitu session be renewed, and when must it be left alone?
 *
 * Extracted from the service because this single decision is the difference
 * between a session that stays alive and a station that throttles the account.
 * The history matters:
 *
 *  - renewing an **expired** token fails `Unauthorized`, and repeating it on
 *    every poll is what produced "登录太频繁，请稍后再试";
 *  - renewing a **valid** token succeeds, because a credential the station still
 *    honours proves the refresh cookie is good too — and it stops the session
 *    from ever lapsing.
 *
 * So the rule is: renew shortly before expiry, while the token still works, or
 * when the user explicitly asks. Never merely because a quiet read found the
 * token dead.
 *
 * @module dsh-kmt-connect/host/session-renewal
 */

/** Why a renewal is or is not allowed. */
export type RenewalDecision =
  /** Renew now: due, and the credential still authenticates (or the user asked). */
  | { renew: true; reason: 'valid' | 'explicit' }
  /** Nothing to renew with. */
  | { renew: false; reason: 'no-token' }
  /** A browser recovery owns the session; do not race it. */
  | { renew: false; reason: 'recovering' }
  /** Too early; the token has plenty of life left. */
  | { renew: false; reason: 'not-due' }
  /** Expired, and nobody asked: a quiet read must not exchange it in a loop. */
  | { renew: false; reason: 'expired' }

/**
 * How often a lapsed session may be revived in the background.
 *
 * An expired ACCESS TOKEN does not mean a dead session: the refresh cookie
 * outlives it by days, which is why the settings page's refresh button recovers
 * a session without any browser login. So the background may make the same
 * exchange — but slowly, because the failure mode when the cookie IS dead is the
 * station's "登录太频繁".
 *
 * Ten minutes is chosen against the observed burst: the old code retried on every
 * 2.5s poll (≈1400 attempts an hour) and was throttled. This permits six.
 */
export const REVIVAL_INTERVAL_MS = 10 * 60_000

/**
 * Number of consecutive failures after which the revival interval slows down.
 *
 * This is NOT a stop condition. An earlier version stopped background revival
 * permanently once three attempts had failed — and because the failure count
 * only resets on success, and a lapsed token by definition cannot succeed, a
 * brief network blip or a station hiccup killed the keep-alive for the rest of
 * the process. The token then sat expired until the user clicked refresh by
 * hand. That is exactly the "it lapsed overnight for no reason" failure.
 *
 * Instead the attempts slow down: after this many failures they run once an
 * hour instead of once per {@link REVIVAL_INTERVAL_MS}. A genuinely dead cookie
 * is still tried at most ~24 times a day — far below the burst that produced
 * "登录太频繁" — and a session that becomes revivable again (network back, or a
 * cookie that was merely stale) recovers on its own.
 */
export const REVIVAL_SLOWDOWN_AFTER = 3

/**
 * Interval between revival attempts once failures past
 * {@link REVIVAL_SLOWDOWN_AFTER} have accumulated.
 */
export const REVIVAL_SLOW_INTERVAL_MS = 60 * 60_000

/**
 * May a lapsed session be revived in the background right now?
 *
 * Separate from {@link decideRenewal} because it answers a different question:
 * that one asks *whether renewal is due*, this one asks *whether trying is still
 * worthwhile*.
 *
 * @param state - failure count and the time of the previous attempt.
 * @returns whether one more exchange should be attempted.
 */
export function allowExpiredRevival(state: {
  /** Consecutive refresh failures recorded by the guard. */
  failures: number
  /** `Date.now()` of the previous revival attempt; 0 when none has run. */
  lastAttemptAt: number
  /** Current `Date.now()`. */
  now: number
}): boolean {
  if (state.lastAttemptAt === 0) return true
  const interval = state.failures >= REVIVAL_SLOWDOWN_AFTER
    ? REVIVAL_SLOW_INTERVAL_MS
    : REVIVAL_INTERVAL_MS
  return state.now - state.lastAttemptAt >= interval
}

/** Inputs the decision table reads. */
export interface RenewalState {
  /** The stored access token, when there is one. */
  accessToken: string | undefined
  /** Token expiry as Unix seconds; 0 or negative means "unknown". */
  expiresAt: number
  /** Current time in Unix seconds. */
  now: number
  /** How long before expiry a renewal should start, in seconds. */
  leadSeconds: number
  /** The call came from an explicit user refresh. */
  allowRecovery: boolean
  /** A browser login recovery is in flight. */
  recoveryActive: boolean
}

/**
 * Decide whether to renew the session now.
 *
 * @param state - the current session facts.
 * @returns the decision plus the reason, so callers and tests can tell the
 *   "nothing to do" cases apart.
 */
export function decideRenewal(state: RenewalState): RenewalDecision {
  if (state.accessToken === undefined || state.accessToken === '') {
    return { renew: false, reason: 'no-token' }
  }
  // A recovery is opening the login browser and will write a fresh session
  // itself. A second exchange here would race it and can invalidate the very
  // cookie it is waiting on.
  if (state.recoveryActive) return { renew: false, reason: 'recovering' }
  if (state.expiresAt <= 0) {
    // No expiry recorded: treat as not due rather than guessing. The station
    // still answers, so a request with this token is the honest probe.
    return { renew: false, reason: 'not-due' }
  }
  const dueFrom = state.expiresAt - state.leadSeconds
  if (state.now < dueFrom) return { renew: false, reason: 'not-due' }
  if (state.now >= state.expiresAt) {
    // Lapsed. Only an explicit ask may try — and that ask may open the browser.
    return state.allowRecovery
      ? { renew: true, reason: 'explicit' }
      : { renew: false, reason: 'expired' }
  }
  return { renew: true, reason: 'valid' }
}
