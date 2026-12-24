/**
 * The session-renewal decision table.
 *
 * This rule decides when the Kuaimitu session is exchanged for a new token. It
 * has been wrong in both directions before — renewing an expired token produced
 * the station's "登录太频繁", while never renewing let the session lapse — so
 * every branch is pinned here rather than left to the service's integration.
 *
 * Usage: node scripts/verify-session-renewal.mjs
 */

import fs from 'node:fs'
import ts from 'typescript'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

const compiled = ts.transpileModule(fs.readFileSync('src/host/session-renewal.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const mod = {}
new Function('require', 'exports', 'module', compiled)(() => ({}), mod, { exports: mod })
const { decideRenewal, allowExpiredRevival, REVIVAL_INTERVAL_MS, REVIVAL_SLOWDOWN_AFTER, REVIVAL_SLOW_INTERVAL_MS } = mod

/** The token lifetime the station issues. */
const LIFETIME = 15 * 60
/** Lead time the service uses. */
const LEAD = 3 * 60

/** Build a state with `secondsLeft` before expiry. */
const at = (secondsLeft, overrides = {}) => decideRenewal({
  accessToken: 'token',
  expiresAt: 1_000_000 + secondsLeft,
  now: 1_000_000,
  leadSeconds: LEAD,
  allowRecovery: false,
  recoveryActive: false,
  ...overrides,
})

// --- not due --------------------------------------------------------------
console.log('not due')
check(at(LIFETIME).reason === 'not-due', 'a fresh token is left alone')
check(at(LEAD + 1).reason === 'not-due', 'one second outside the lead window is still early')
check(at(LIFETIME, { allowRecovery: true }).reason === 'not-due', 'an explicit refresh does not renew early either')

// --- due, while still valid ----------------------------------------------
console.log('\ndue and valid')
check(at(LEAD).renew === true, 'the lead window opens the renewal')
check(at(LEAD).reason === 'valid', 'the reason names the valid-token case')
check(at(1).renew === true, 'a token one second from expiry renews')
check(at(1).reason === 'valid', 'a nearly-expired token is still the valid case')

// --- expired --------------------------------------------------------------
console.log('\nexpired')
check(at(0).renew === false, 'a lapsed token is NOT renewed by a quiet read')
check(at(0).reason === 'expired', 'the reason names the expired case')
check(at(-60).reason === 'expired', 'long-expired is the same decision')
check(at(0, { allowRecovery: true }).renew === true, 'an explicit refresh may try an expired token')
check(at(0, { allowRecovery: true }).reason === 'explicit', 'the explicit reason is distinct')

// --- nothing to renew with ------------------------------------------------
console.log('\nno credential')
check(at(LIFETIME, { accessToken: undefined }).reason === 'no-token', 'a missing token is not renewed')
check(at(LIFETIME, { accessToken: '' }).reason === 'no-token', 'an empty token is not renewed')
check(at(0, { accessToken: '' }).reason === 'no-token', 'no-token outranks expired')

// --- recovery in flight ---------------------------------------------------
console.log('\nrecovery in flight')
check(
  at(LEAD, { recoveryActive: true }).renew === false,
  'a browser recovery owns the session; a quiet renewal stands down',
)
check(
  at(LEAD, { recoveryActive: true }).reason === 'recovering',
  'the reason names the recovery case',
)
check(
  at(0, { recoveryActive: true, allowRecovery: true }).renew === false,
  'recovery outranks an explicit refresh — racing it can invalidate its cookie',
)

// --- unknown expiry -------------------------------------------------------
console.log('\nunknown expiry')
check(at(0, { expiresAt: 0 }).reason === 'not-due', 'an unrecorded expiry is not guessed at')
check(at(0, { expiresAt: -1 }).reason === 'not-due', 'a negative expiry is not guessed at')

// --- the property that matters most --------------------------------------
console.log('\ninvariants')
{
  // A quiet renewal must never fire on an expired token, at any lead time.
  let quietExpiredRenewals = 0
  for (let lead = 1; lead <= LIFETIME; lead += 15) {
    for (const left of [-120, -1, 0]) {
      if (at(left, { leadSeconds: lead }).renew) quietExpiredRenewals += 1
    }
  }
  check(quietExpiredRenewals === 0, 'no lead time can make a quiet read renew an expired token')
}

{
  // Every valid token must renew at some point, or the session lapses.
  let renewed = 0
  for (let left = LIFETIME; left > 0; left -= 15) {
    if (at(left).renew) renewed += 1
  }
  check(renewed > 0, 'a valid token in the lead window does renew')
}

// --- reviving a lapsed session ------------------------------------------
//
// An expired access token is not a dead session: the refresh cookie outlives it
// by days, so one exchange recovers the session with no browser login. This is
// the path the settings page's refresh button exercises. Background revival
// makes the same exchange, slowing after repeated failures — but never stopping
// permanently: a temporary outage must not kill the keep-alive for good.
console.log('\nreviving a lapsed session')
{
  const may = (failures, sinceMs) => allowExpiredRevival({
    failures,
    lastAttemptAt: sinceMs === undefined ? 0 : 1_000_000,
    now: sinceMs === undefined ? 1_000_000 : 1_000_000 + sinceMs,
  })

  check(may(0) === true, 'the first attempt runs immediately')
  check(may(0, 0) === false, 'a second attempt in the same instant is throttled')
  check(may(0, REVIVAL_INTERVAL_MS - 1) === false, 'one millisecond early is still throttled')
  check(may(0, REVIVAL_INTERVAL_MS) === true, 'the interval opens the next attempt')

  check(may(REVIVAL_SLOWDOWN_AFTER - 1) === true, 'before the slowdown, the normal interval still applies')
  check(may(REVIVAL_SLOWDOWN_AFTER, REVIVAL_INTERVAL_MS) === false, 'past the slowdown, the normal interval is no longer enough')
  check(may(REVIVAL_SLOWDOWN_AFTER, REVIVAL_SLOW_INTERVAL_MS - 1) === false, 'the slow interval is honoured (one ms early)')
  check(may(REVIVAL_SLOWDOWN_AFTER, REVIVAL_SLOW_INTERVAL_MS) === true, 'past the slowdown, the hour interval re-opens revival')
  check(may(REVIVAL_SLOWDOWN_AFTER + 10, REVIVAL_SLOW_INTERVAL_MS) === true, 'a long failure streak never stops outright')

  // The bound that matters: attempts in a day against a dead cookie.
  let attempts = 0
  let last = 0
  let fails = 0
  for (let t = 0; t <= 24 * 60 * 60_000 && attempts < 1000; t += 60_000) {
    if (allowExpiredRevival({ failures: fails, lastAttemptAt: last, now: t })) {
      attempts += 1
      last = t
      fails += 1
    }
  }
  check(attempts <= 30, `a dead cookie is tried at most ~30 times in a day, not thousands (got ${attempts})`)
  check(attempts >= 3, `a dead cookie is still retried after occasional failures (${attempts})`)

  // A success resets the guard's failure count, so revival is available again.
  check(may(0, REVIVAL_INTERVAL_MS) === true, 'a later successful renewal re-arms revival')
}

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed:`)
  for (const failure of failures) console.error(` - ${failure}`)
  process.exit(1)
}
console.log('verify:session-renewal — all checks passed')