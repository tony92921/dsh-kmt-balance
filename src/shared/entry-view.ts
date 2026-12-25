/**
 * Pure view logic for the sidebar balance card.
 *
 * Kept out of the React component so the awkward part — what the card shows
 * while a browser login is pending — is testable in plain Node.
 *
 * The behaviour this encodes: when the Host reports `recovering`, a Kuaimitu
 * login window is open and the user is signing in by hand. The card must then
 * (a) say so instead of repeating "login expired", and (b) keep re-checking
 * quickly, so the balance appears by itself the moment the Host persists the
 * recovered session — no second click required.
 *
 * @module dsh-kmt-connect/shared/entry-view
 */

import type { BalanceOutcome, BalanceSnapshot } from './balance-rpc'

/** How often the card re-checks while a browser login is pending. */
export const RECOVERY_POLL_MS = 2_500

/**
 * Hard cap on the waiting mode, aligned with the host's login timeout
 * (`KMT_LOGIN_TIMEOUT_MS`). Past it the card stops polling and asks for a
 * manual refresh instead of hammering the API forever.
 */
export const RECOVERY_WAIT_MS = 300_000

/** Coarse render phase of the card. */
export type EntryPhase = 'loading' | 'ready' | 'error'

/**
 * Notes the card renders through `t()`. Anything else is shown verbatim, so a
 * raw host message can never be mistaken for a locale key.
 */
export const ENTRY_NOTE_KEYS = [
  'state.error',
  'state.signedOut',
  'state.recovering',
  'state.recoveringTimeout',
] as const

/** Locale key understood by {@link ENTRY_NOTE_KEYS}. */
export type EntryNoteKey = typeof ENTRY_NOTE_KEYS[number]

/** Everything the card renders apart from the numeric snapshot. */
export interface EntryView {
  /** Which of the three card bodies to render. */
  phase: EntryPhase
  /** Locale key or raw host message shown under the header. */
  note: string | undefined
  /** Whether a usable session exists right now (enables sign-out). */
  sessionValid: boolean
  /** `Date.now()` when the wait for a browser login began, if it is running. */
  awaitingSince: number | undefined
}

/** Card state before the first fetch resolves. */
export const INITIAL_ENTRY_VIEW: EntryView = {
  phase: 'loading',
  note: undefined,
  sessionValid: false,
  awaitingSince: undefined,
}

/** Result of folding one Remote outcome into the card view. */
export interface EntryTransition {
  /** The view to render next. */
  view: EntryView
  /** Healthy snapshot to show, when the call produced one. */
  snapshot: BalanceSnapshot | undefined
  /** Whether the call succeeded, i.e. whether the 60s timer may be armed. */
  ok: boolean
}

/**
 * Fold one Remote outcome into the card view.
 *
 * @param view - the current view.
 * @param outcome - the business outcome returned by the Remote call.
 * @param now - current `Date.now()`, injected so the wait is testable.
 * @returns the next view plus the snapshot to render.
 */
export function reduceEntry(view: EntryView, outcome: BalanceOutcome, now: number): EntryTransition {
  if (outcome.ok) {
    return {
      ok: true,
      snapshot: outcome.value,
      view: { phase: 'ready', note: undefined, sessionValid: outcome.value.sessionValid, awaitingSince: undefined },
    }
  }

  // A wait that has outlived the host timeout: stop polling and say so.
  if (view.awaitingSince !== undefined && now - view.awaitingSince >= RECOVERY_WAIT_MS) {
    return {
      ok: false,
      snapshot: undefined,
      view: { phase: 'error', note: 'state.recoveringTimeout', sessionValid: false, awaitingSince: undefined },
    }
  }

  if (outcome.recovering) {
    // The Host has a login window open: keep the waiting note and start (or
    // extend) the fast poll that will pick the recovered session up.
    return {
      ok: false,
      snapshot: undefined,
      view: {
        phase: 'error',
        note: 'state.recovering',
        sessionValid: false,
        awaitingSince: view.awaitingSince ?? now,
      },
    }
  }

  if (view.awaitingSince !== undefined) {
    // We were waiting and the Host is no longer recovering: the attempt ended
    // without a session, so hand the retry back to the user.
    return {
      ok: false,
      snapshot: undefined,
      view: { phase: 'error', note: 'state.recoveringTimeout', sessionValid: outcome.sessionValid, awaitingSince: undefined },
    }
  }

  return {
    ok: false,
    snapshot: undefined,
    view: { phase: 'error', note: outcome.error, sessionValid: outcome.sessionValid, awaitingSince: undefined },
  }
}
