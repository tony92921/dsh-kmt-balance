/**
 * Regression tests for the guarded refresh.
 *
 * These pin the fix for the "检测不到登录状态 / 登录太频繁" burst:
 *
 *  1. concurrent callers share one refresh (no two refreshes with the same
 *     single-use cookie);
 *  2. two successful rotations cannot happen within the minimum interval;
 *  3. a failed refresh enters an escalating backoff, so a dead cookie is not
 *     retried every 2.5s;
 *  4. a throttled call is a NO-OP (never rejects), so the caller falls back to
 *     its normal auth handling with whatever token it has.
 *
 * Usage: node scripts/verify-token-refresh.mjs
 */

import fs from 'node:fs'
import ts from 'typescript'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

/** Load token-refresh.ts straight from TS, with only a type-only import. */
const source = fs.readFileSync('src/host/token-refresh.ts', 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const mod = {}
new Function('require', 'exports', 'module', compiled)(
  () => ({}), mod, { exports: mod },
)
const { createGuardedRefresh } = mod

const token = { sid: 's', access_token: 'a', refresh_cookie: 'c' }

// --- 1. single flight -------------------------------------------------------
{
  let calls = 0
  let release
  const gate = new Promise((r) => { release = r })
  const guard = createGuardedRefresh(async () => { calls += 1; await gate }, { now: () => 0 })
  const a = guard('f', token)
  const b = guard('f', token)
  const c = guard('f', token)
  check(calls === 1, 'three concurrent callers trigger exactly ONE network refresh')
  release()
  await Promise.all([a, b, c])
  check(calls === 1, 'the coalesced callers never start a second refresh')
}

// --- 2. minimum interval between successes ---------------------------------
{
  let calls = 0
  let clock = 1_000
  const guard = createGuardedRefresh(async () => { calls += 1 }, {
    now: () => clock, minIntervalMs: 5_000,
  })
  await guard('f', token)                 // t=1000, success
  clock = 2_000
  await guard('f', token)                 // throttled -> no-op
  clock = 6_000
  await guard('f', token)                 // t=6000, 5s passed -> success
  check(calls === 2, 'a second rotation is skipped until the minimum interval passes')
  check(guard.stats().failures === 0, 'successful rotations leave the failure count at zero')
}

// --- 3. failure backoff -----------------------------------------------------
{
  let calls = 0
  let clock = 0
  const guard = createGuardedRefresh(async () => { calls += 1; throw new Error('429 too frequent') }, {
    now: () => clock, baseBackoffMs: 10_000, maxBackoffMs: 40_000,
  })
  await guard('f', token).catch(() => {})  // t=0, fail -> backoff to 10000
  clock = 5_000
  await guard('f', token).catch(() => {})  // throttled -> no-op (resolves)
  check(calls === 1, 'a throttled call after failure does not touch the network')
  clock = 10_000
  await guard('f', token).catch(() => {})  // t=10000 -> fail -> backoff to 20000
  check(calls === 2, 'after the backoff the refresh is retried exactly once')
  check(guard.stats().failures === 2, 'each real failure increments the counter')
  clock = 15_000
  await guard('f', token).catch(() => {})  // throttled (next allowed 30000)
  check(calls === 2, 'the backoff doubles after the second failure')
  clock = 30_000
  await guard('f', token).catch(() => {})  // fail #3 -> backoff 40000 -> next 70000
  clock = 70_000
  await guard('f', token).catch(() => {})  // fail #4 -> would double to 80000, capped at 40000
  check(
    guard.stats().nextAllowedAt - 70_000 === 40_000,
    'the backoff is capped at maxBackoffMs, not unbounded',
  )
}

// --- 4. throttled is a no-op, never a reject --------------------------------
{
  let calls = 0
  let clock = 0
  const guard = createGuardedRefresh(async () => { calls += 1; throw new Error('dead cookie') }, {
    now: () => clock, baseBackoffMs: 10_000,
  })
  await guard('f', token).catch(() => {})
  clock = 1_000
  let rejected = false
  await guard('f', token).catch(() => { rejected = true })
  check(!rejected, 'a throttled call resolves instead of rejecting')
  check(calls === 1, 'the throttled call returns without refreshing')
}

console.log(failures.length === 0
  ? '\nverify:token-refresh — all checks passed'
  : `\nverify:token-refresh — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
