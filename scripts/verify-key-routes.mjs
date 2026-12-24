/**
 * Unit tests for the route/credential decision.
 *
 * The point of `planCredentialWrites` is that exactly one place answers "which
 * routes should hold a credential", so the cases worth pinning are the ones that
 * would silently leak a key or drop a working route:
 *
 *  - an unticked key must produce a clear, not a stale write;
 *  - a renamed key must still be recognised by its model set;
 *  - a key no route serves must not be written anywhere.
 *
 * Usage: node scripts/verify-key-routes.mjs
 */

import fs from 'node:fs'
import ts from 'typescript'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

const compiled = ts.transpileModule(fs.readFileSync('src/host/key-routes.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const mod = {}
new Function('require', 'exports', 'module', compiled)(() => ({}), mod, { exports: mod })
const { routeOf, planCredentialWrites, MANAGED_REFS, KEY_ROUTES } = mod

const qianwen = { id: 1, name: 'qianwen', models: ['qwen3.8-flash'], enabled: true }
const all = { id: 2, name: 'DSH-ALL', models: ['gpt-6-astra', 'deepseek-v4-pro'], enabled: true }

// --- route matching -------------------------------------------------------
check(routeOf(qianwen)?.ref === 'KUAIMITU_QIANWEN_API_KEY', 'a key named qianwen owns the qianwen route')
check(routeOf(all)?.ref === 'KUAIMITU_API_KEY', 'a key named DSH-ALL owns the main route')
check(
  routeOf({ name: 'renamed-anything', models: ['qwen3.8-flash'] })?.ref === 'KUAIMITU_QIANWEN_API_KEY',
  'a renamed key is still recognised by the models it serves',
)
check(
  routeOf({ name: 'mystery', models: ['some-other-model'] }) === undefined,
  'a key no route serves matches nothing',
)
check(
  routeOf({ name: '  QIA...  ', models: [] }) === undefined,
  'name matching neither matches nor crashes on whitespace',
)
check(routeOf(qianwen)?.ref === routeOf({ name: 'QIANWEN', models: [] })?.ref, 'name matching ignores case')

// --- planning -------------------------------------------------------------
let plan = planCredentialWrites([qianwen, all])
check(plan.write.length === 2, 'two enabled keys fill two routes')
check(plan.clear.length === 0, 'nothing is cleared while every route is filled')
check(
  plan.write.every((entry) => MANAGED_REFS.includes(entry.ref)),
  'every planned write targets a managed ref',
)

plan = planCredentialWrites([{ ...qianwen, enabled: false }, all])
check(plan.write.length === 1 && plan.write[0].ref === 'KUAIMITU_API_KEY', 'the remaining enabled key keeps its route')
check(plan.clear.join(',') === 'KUAIMITU_QIANWEN_API_KEY', 'the unticked key\'s ref is cleared')

plan = planCredentialWrites([{ ...qianwen, enabled: false }, { ...all, enabled: false }])
check(plan.write.length === 0, 'nothing is written when no key is enabled')
check(
  plan.clear.length === MANAGED_REFS.length,
  'every managed ref is cleared when no key is enabled',
)

plan = planCredentialWrites([{ ...qianwen, id: 9, name: 'unknown', models: ['not-a-model'] }])
check(plan.write.length === 0, 'an enabled key with no route is never written')
check(plan.clear.length === MANAGED_REFS.length, 'its routes therefore stay clear')

plan = planCredentialWrites([qianwen, { ...qianwen, id: 7 }])
check(plan.write.length === 1, 'two keys claiming one route produce one write')
check(plan.write[0].keyId === 1, 'the first claimant wins, stably')

// --- removal is not this plugin's job ------------------------------------
// An earlier version cleared every ref without an enabled key. Against stale
// state after a restart that deleted a working credential, so the invariant is
// pinned here: the service has no way to delete one.
const service = fs.readFileSync('src/host/balance-service.ts', 'utf8')
check(!service.includes('clearCredential'), 'the service has no credential-clearing routine')
check(!service.includes('.unset('), 'the service never calls unset on the credential store')
check(service.includes('plan.write'), 'it acts only on the write half of the plan')
// --- the table itself -----------------------------------------------------
check(new Set(KEY_ROUTES.map((route) => route.ref)).size === KEY_ROUTES.length, 'no two routes share a ref')
check(KEY_ROUTES.every((route) => route.ref === route.ref.toUpperCase()), 'refs are environment-style names')

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('all key route checks passed')
