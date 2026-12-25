/**
 * Decision-table test for the dead-session policy.
 *
 * The regression this locks down: after 退出登录 the token file is deleted, so
 * every later call fails authentication. If an explicit refresh is also
 * suppressed, the card can never open the login browser again and the user is
 * stuck. `decideAuthRecovery` must therefore return `recover` for any explicit
 * refresh, `signedOut` or not, while background polls stay quiet.
 *
 * Usage: `node scripts/verify-host-recovery-policy.mjs`
 *
 * @module dsh-kmt-connect/scripts/verify-host-recovery-policy
 */

// Loaded from SOURCE, not `lib/index.js`: the bundle holds static imports of
// the pi-ai packages (required in production, absent from this checkout), and
// this test only exercises the pure recovery policy.
import { loadModule } from './_loader.mjs'

const { decideAuthRecovery } = loadModule('src/host/auth-recovery-policy.ts')

const failures = []
/** Record one assertion. @param ok - whether it held. @param label - description. */
function check(ok, label) {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

/** Build one policy input with sensible defaults. */
function state(overrides = {}) {
  return {
    allowRecovery: false,
    signedOut: false,
    recoveryActive: false,
    nextRecoveryAt: 0,
    now: 1_000_000,
    ...overrides,
  }
}

console.log('auth recovery policy')

// The bug the user hit: sign out, then press refresh.
check(decideAuthRecovery(state({ allowRecovery: true, signedOut: true })).kind === 'recover',
  'explicit refresh after sign-out starts the login browser (regression)')
check(decideAuthRecovery(state({ allowRecovery: true })).kind === 'recover',
  'explicit refresh with no session starts the login browser')
check(decideAuthRecovery(state({ allowRecovery: false })).kind === 'quiet',
  'quiet poll with no session never opens a browser')
check(decideAuthRecovery(state({ allowRecovery: false, signedOut: true })).kind === 'quiet',
  'quiet poll after sign-out never opens a browser')
check(decideAuthRecovery(state({ allowRecovery: true, recoveryActive: true })).kind === 'wait',
  'a refresh during an active recovery waits instead of spawning a second browser')
check(decideAuthRecovery(state({ allowRecovery: true, nextRecoveryAt: 2_000_000 })).kind === 'wait',
  'a refresh inside the cooldown waits')
check(decideAuthRecovery(state({ allowRecovery: true, nextRecoveryAt: 999_999 })).kind === 'recover',
  'a refresh after the cooldown recovers again')

// The card renders `error` verbatim, so it must always be user-facing copy.
for (const input of [
  state(), state({ allowRecovery: true }), state({ signedOut: true }),
  state({ allowRecovery: true, recoveryActive: true }), state({ allowRecovery: true, nextRecoveryAt: 2_000_000 }),
]) {
  const { error } = decideAuthRecovery(input)
  if (typeof error !== 'string' || error.length === 0) { check(false, 'every decision carries a message'); break }
}
check(true, 'every decision carries a message')

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed:`)
  for (const failure of failures) console.error(` - ${failure}`)
  process.exit(1)
}
console.log('all checks passed')
