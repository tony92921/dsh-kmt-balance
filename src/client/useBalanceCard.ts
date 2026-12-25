/**
 * The balance data loop, shared by both seats of this plugin: the plugin
 * settings page and the composer-dock readout.
 *
 * Both seats must show the same numbers from the same session, so the fetching,
 * recovery polling, 60-second timer and sign-out live here once. A seat only
 * decides how to draw the result.
 *
 * The Kuaimitu session never reaches the browser: `remote` is the only door and
 * the Host owns the token. This hook therefore only folds Host outcomes into a
 * view, exactly as the original single-seat component did.
 *
 * @module dsh-kmt-connect/client/useBalanceCard
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { BalanceOutcome, BalanceRemote, BalanceSnapshot } from '../shared/balance-rpc'
import { invalidateDailyUsage } from './useDailyUsage'
import {
  INITIAL_ENTRY_VIEW,
  RECOVERY_POLL_MS,
  reduceEntry,
  type EntryView,
} from '../shared/entry-view'

/**
 * Why a fetch is running. Only `manual` may open the login browser; `poll` is
 * the short re-check while a login window is open and must stay quiet.
 */
export type RefreshMode = 'manual' | 'quiet' | 'poll'

const AUTO_REFRESH_MS = 60_000
// Share outcomes, not credentials, between settings and the composer. A logout
// invalidates older in-flight reads so they cannot restore a stale balance.
const accountListeners = new Set<(outcome: BalanceOutcome) => void>()
let accountRevision = 0
function publishAccount(outcome: BalanceOutcome): void {
  for (const listener of accountListeners) listener(outcome)
}

/** What a seat gets to render from one balance loop. */
export interface BalanceCard {
  /** Folded view: phase, note, session validity and the login-window marker. */
  view: EntryView
  /** Last successful snapshot, or undefined before the first healthy read. */
  snapshot: BalanceSnapshot | undefined
  /** A fetch is in flight (drives spinners and `aria-busy`). */
  busy: boolean
  /** An explicit sign-out is in flight. */
  signingOut: boolean
  /** Format a CNY amount for display, or an em dash when absent. */
  fmt: (value: number | undefined) => string
  /** Explicit user refresh; a dead session may open the login browser. */
  refresh: () => Promise<boolean>
  /** Quiet read, used on mount and by the timer. */
  refreshQuietly: () => Promise<void>
  /** Revoke the session and stop the timer. */
  signOut: () => Promise<void>
}

/**
 * Run the balance loop for one mounted seat.
 *
 * Every instance owns its own poll and timer. Two seats mounted at once (the
 * settings page and the composer pill) therefore keep independent 60-second
 * timers, which is intentional: either may be unmounted at any time and the
 * other must not inherit a dangling interval. The Host owns the session. Account outcomes are shared between mounted
 * views so a login or logout on the settings page updates the composer.
 *
 * @param remote - the injected Remote face, or undefined before the mount
 *   registry has bound the namespace.
 * @returns state and actions for one seat.
 */
export function useBalanceCard(remote: BalanceRemote | undefined): BalanceCard {
  const [view, setView] = useState<EntryView>(INITIAL_ENTRY_VIEW)
  const [snapshot, setSnapshot] = useState<BalanceSnapshot | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [armed, setArmed] = useState(false)
  const busyRef = useRef(false)
  const signOutRef = useRef(false)
  // Mirrors `view` so the async fetch paths fold into the latest state instead
  // of a stale render closure.
  const viewRef = useRef<EntryView>(INITIAL_ENTRY_VIEW)

  /** Publish a view to React and to the ref the async paths read. */
  const commitView = useCallback((next: EntryView): void => {
    viewRef.current = next
    setView(next)
  }, [])

  /** Fold one business outcome into the card view. */
  const applyOutcome = useCallback((outcome: BalanceOutcome, now: number): boolean => {
    const transition = reduceEntry(viewRef.current, outcome, now)
    commitView(transition.view)
    setSnapshot(transition.ok ? transition.snapshot : undefined)
    return transition.ok
  }, [commitView])

  const run = useCallback(async (mode: RefreshMode): Promise<boolean> => {
    if (busyRef.current || remote === undefined) return false
    busyRef.current = true
    const revision = accountRevision
    setBusy(true)
    // A short poll must not flash the card back to "loading" every 2.5s.
    if (mode !== 'poll') commitView({ ...viewRef.current, phase: 'loading' })
    try {
      // Two zero-argument endpoints instead of an options bag: the Client
      // Remote mount rejects a parameter unless it carries a generated strict
      // codec, which a handwritten plugin cannot provide. `refreshBalance` is
      // the explicit user action and may open the login browser; `getBalance`
      // is the quiet read used by the mount poll, the recovery poll and the
      // auto-refresh timer.
      const result = mode === 'manual' ? await remote.refreshBalance() : await remote.getBalance()
      // A broken Remote call must not keep a wait alive forever.
      const outcome: BalanceOutcome = result.ok === false
        ? { ok: false, error: 'state.error', sessionValid: false, recovering: false }
        : result.value
      if (revision !== accountRevision) return false
      const ok = applyOutcome(outcome, Date.now())
      publishAccount(outcome)
      // Healthy reads arm the timer; shared failures disarm every subscriber.
      if (ok) setArmed(true)
      return ok
    } catch {
      if (revision !== accountRevision) return false
      return applyOutcome({ ok: false, error: 'state.error', sessionValid: false, recovering: false }, Date.now())
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [applyOutcome, commitView, remote])

  const refresh = useCallback(async (): Promise<boolean> => {
    const ok = await run('manual')
    // A failed explicit refresh means the session is dead: stop the timer
    // instead of hammering a broken endpoint every minute.
    if (!ok) setArmed(false)
    return ok
  }, [run])

  const refreshQuietly = useCallback(async (): Promise<void> => {
    await run('quiet')
  }, [run])

  const signOut = useCallback(async (): Promise<void> => {
    if (remote === undefined || signOutRef.current) return
    signOutRef.current = true
    setSigningOut(true)
    try {
      const result = await remote.logout()
      if (result.ok === false) {
        commitView({ phase: 'error', note: 'state.error', sessionValid: false, awaitingSince: undefined })
        return
      }
      accountRevision++
      publishAccount({ ok: false, error: 'state.signedOut', sessionValid: false, recovering: false })
      invalidateDailyUsage()
      setSnapshot(undefined)
      setArmed(false)
      commitView({ phase: 'error', note: 'state.signedOut', sessionValid: false, awaitingSince: undefined })
    } catch {
      commitView({ phase: 'error', note: 'state.error', sessionValid: false, awaitingSince: undefined })
    } finally {
      signOutRef.current = false
      setSigningOut(false)
    }
  }, [commitView, remote])

  // Account operations on the settings page update every mounted readout.
  useEffect(() => {
    if (remote === undefined) return
    const receive = (outcome: BalanceOutcome): void => {
      setArmed(applyOutcome(outcome, Date.now()))
    }
    accountListeners.add(receive)
    return () => { accountListeners.delete(receive) }
  }, [remote, applyOutcome])

  // Mount read: hydrate the card, and arm the timer from that same result.
  // Recovery is deliberately off — if the user signed out earlier, no browser
  // should pop up on its own.
  useEffect(() => {
    void run('quiet')
  }, [run])

  // While a login window is open, re-check quickly so the recovered session is
  // picked up without a second click.
  useEffect(() => {
    if (remote === undefined || view.awaitingSince === undefined) return
    const timer = window.setInterval(() => { void run('poll') }, RECOVERY_POLL_MS)
    return () => window.clearInterval(timer)
  }, [remote, view.awaitingSince, run])

  // Armed by any healthy read (mount read included), so the card keeps itself
  // current without the user clicking refresh first.
  useEffect(() => {
    if (!armed || remote === undefined) return
    const timer = window.setInterval(() => { void run('quiet') }, AUTO_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [armed, remote, run])

  const fmt = useCallback((value: number | undefined): string =>
    value === undefined ? '—' : `¥${value.toFixed(2)}`, [])

  return { view, snapshot, busy, signingOut, fmt, refresh, refreshQuietly, signOut }
}
