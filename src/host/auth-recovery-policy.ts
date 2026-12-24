/**
 * Policy for a dead Kuaimitu session: what the next call should do.
 *
 * Kept as a pure function so the decision table is testable outside the Cordis
 * runtime. The rule that matters most: an **explicit** refresh (`allowRecovery`)
 * may always open the login browser, even right after the user signed out —
 * otherwise the sign-out button becomes a dead end and the only way back in is
 * deleting the plugin.
 *
 * @module dsh-kmt-balance/host/auth-recovery-policy
 */

/** What a dead session should do next. */
export type AuthRecoveryDecision =
  /** Report "not signed in" without touching the browser. */
  | { kind: 'quiet'; error: string }
  /** A recovery is already running, or the cooldown has not elapsed. */
  | { kind: 'wait'; error: string }
  /** Start the browser login recovery now. */
  | { kind: 'recover'; error: string }

/** Inputs the decision table reads. */
export interface AuthRecoveryState {
  /** The call came from an explicit user refresh rather than a background poll. */
  allowRecovery: boolean
  /** The user signed out earlier in this session. */
  signedOut: boolean
  /** A browser login recovery is currently in flight. */
  recoveryActive: boolean
  /** Earliest timestamp at which a failed recovery may be retried. */
  nextRecoveryAt: number
  /** Current `Date.now()`. */
  now: number
}

/**
 * Decide how to answer a request that failed authentication.
 * @param state - the current recovery state.
 * @returns the decision plus the message the card should show.
 */
export function decideAuthRecovery(state: AuthRecoveryState): AuthRecoveryDecision {
  if (!state.allowRecovery) {
    // Mount poll and the 60s timer: never pop a surprise browser.
    return {
      kind: 'quiet',
      error: state.signedOut ? '已退出登录，点击刷新可重新登录快米兔' : '尚未登录，请点击刷新以登录快米兔',
    }
  }
  if (state.recoveryActive) {
    return { kind: 'wait', error: '登录已失效，正在等待浏览器登录…' }
  }
  if (state.now < state.nextRecoveryAt) {
    return { kind: 'wait', error: '登录已失效，浏览器登录未完成，请稍后点击刷新重试' }
  }
  return { kind: 'recover', error: '登录已失效，已自动打开浏览器，请在浏览器中登录快米兔，登录成功后余额会自动更新' }
}
