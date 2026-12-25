/**
 * View-reducer test for the card's browser-login waiting mode.
 *
 * The regression this locks down: the Host recovered the session perfectly (the
 * token file was written and valid), but the card kept showing "登录已失效，已自动
 * 打开浏览器，请在浏览器中登录" because nothing told it the login had landed. The
 * user had to guess that a second refresh click was needed.
 *
 * `reduceEntry` must therefore switch to the waiting note as soon as the Host
 * reports `recovering`, settle on the first healthy snapshot, and stop polling
 * (asking for a manual retry instead) once the Host gives up.
 *
 * Usage: `node scripts/verify-entry-view.mjs`
 *
 * @module dsh-kmt-connect/scripts/verify-entry-view
 */

// Loaded from SOURCE, not `lib/index.js`: the bundle holds static imports of
// the pi-ai packages (required in production, absent from this checkout), and
// this test only exercises the pure entry-view reducer.
import { loadModule } from './_loader.mjs'

const {
  ENTRY_NOTE_KEYS,
  INITIAL_ENTRY_VIEW,
  RECOVERY_POLL_MS,
  RECOVERY_WAIT_MS,
  reduceEntry,
} = loadModule('src/shared/entry-view.ts')

const failures = []
/** Record one assertion. @param ok - whether it held. @param label - description. */
function check(ok, label) {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

const T0 = 1_000_000
const SNAPSHOT = {
  balanceCny: 121.82,
  usedCny: 41.18,
  totalCny: 163,
  quota: 8827536,
  usedQuota: 2984058,
  todayUsedCny: 9.12,
  requestCount: 42,
  tokenExpiresAt: T0 / 1000 + 900,
  fetchedAt: '2026-10-09T11:37:00.000Z',
  sessionValid: true,
}
/** A quiet "no session yet" failure (mount poll / 60s timer). */
const DEAD = { ok: false, error: '尚未登录，请点击刷新以登录快米兔', sessionValid: false, recovering: false }
/** The explicit refresh that just opened the login window. */
const PENDING = { ok: false, error: '登录已失效，已自动打开浏览器，请在浏览器中登录快米兔，登录成功后余额会自动更新', sessionValid: false, recovering: true }

console.log('entry view reducer')

// 1. Quiet failure: the host message, nothing about waiting.
const quiet = reduceEntry(INITIAL_ENTRY_VIEW, DEAD, T0)
check(quiet.ok === false, 'a quiet failure is not a success')
check(quiet.view.note === DEAD.error, 'a quiet failure renders the host message')
check(quiet.view.awaitingSince === undefined, 'a quiet failure does not start the wait')
check(quiet.view.sessionValid === false, 'a quiet failure leaves sign-out disabled')

// 2. Explicit refresh that opened the browser → waiting mode.
const waiting = reduceEntry(INITIAL_ENTRY_VIEW, PENDING, T0)
check(waiting.view.note === 'state.recovering', 'a pending recovery switches the card to the waiting note')
check(waiting.view.awaitingSince === T0, 'the wait starts when the recovery is first reported')
check(waiting.view.sessionValid === false, 'waiting keeps sign-out disabled')
check(waiting.ok === false, 'waiting is not reported as success')

// 3. Polls keep running while the user types their password.
const polled = reduceEntry(waiting.view, PENDING, T0 + RECOVERY_POLL_MS * 4)
check(polled.view.awaitingSince === T0, 'repeated polls keep the original wait deadline')
check(polled.view.note === 'state.recovering', 'repeated polls keep waiting quietly')

// 4. The recovery lands: balance appears with no extra click.
const settled = reduceEntry(polled.view, { ok: true, value: SNAPSHOT }, T0 + 10_000)
check(settled.ok === true, 'the recovered session reports success')
check(settled.snapshot === SNAPSHOT, 'the recovered session yields the snapshot')
check(settled.view.phase === 'ready' && settled.view.awaitingSince === undefined, 'settling clears the waiting mode')
check(settled.view.note === undefined, 'settling clears the note')

// 5. Host finished without a session → hand the retry back to the user.
const gaveUp = reduceEntry(waiting.view, DEAD, T0 + 120_000)
check(gaveUp.view.note === 'state.recoveringTimeout', 'a finished recovery asks for a manual refresh')
check(gaveUp.view.awaitingSince === undefined, 'a finished recovery stops the fast poll')

// 6. Absolute cap: the wait cannot outlive RECOVERY_WAIT_MS.
const capped = reduceEntry(waiting.view, PENDING, T0 + RECOVERY_WAIT_MS)
check(capped.view.note === 'state.recoveringTimeout', 'the wait is capped at RECOVERY_WAIT_MS')
check(capped.view.awaitingSince === undefined, 'the cap stops the fast poll')
const justInside = reduceEntry(waiting.view, PENDING, T0 + RECOVERY_WAIT_MS - 1)
check(justInside.view.note === 'state.recovering', 'the wait survives right up to the cap')

// 7. Contract sanity for the card's note rendering and poll cadence.
check(ENTRY_NOTE_KEYS.includes('state.recovering'), 'the waiting note is a translatable key')
check(ENTRY_NOTE_KEYS.includes('state.recoveringTimeout'), 'the give-up note is a translatable key')
check(ENTRY_NOTE_KEYS.includes('state.error'), 'the transport-failure note is a translatable key')
check(RECOVERY_POLL_MS > 0 && RECOVERY_POLL_MS <= 5_000, 'the recovery poll is a short interval')
check(RECOVERY_WAIT_MS >= 120_000, 'the wait is long enough for an SMS-code login')

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed:`)
  for (const failure of failures) console.error(` - ${failure}`)
  process.exit(1)
}
console.log('all checks passed')
