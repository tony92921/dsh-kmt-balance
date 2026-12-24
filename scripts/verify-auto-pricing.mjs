/**
 * Regression test: reading the live key catalog (model_limits) automatically
 * refreshes model prices. No real network or DSH Host is used; the public
 * pricing fetch and the KeyService are stubbed.
 *
 * Loads the real BalanceService class through a tiny CommonJS/stub loader so the
 * orchestration under test is the shipped one, not a copy.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import ts from 'typescript'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}
const realRequire = createRequire(import.meta.url)
function load(file, stubs = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = {}
  const require = (spec) => spec in stubs ? stubs[spec] : realRequire(spec)
  new Function('require', 'exports', 'module', compiled)(require, mod, { exports: mod })
  return mod
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmt-auto-pricing-'))
const tokenFile = path.join(dir, 'kmt-token.json')
fs.writeFileSync(tokenFile, '{}')

const pricing = load('src/host/model-pricing.ts', {
  './runtime-provider': { familyOf: () => undefined },
})
const storeMod = load('src/host/model-price-store.ts')
const plan = { write: [], clear: [] }

const balanceMod = load('src/host/balance-service.ts', {
  '../shared/balance-rpc': { BALANCE_NAMESPACE: 'dshKmtBalance', BALANCE_SERVICE: 'dshKmtBalance' },
  '@deepseek-ai/dsh-typert-protocol': { TypertRemoteService: class {} },
  './token-file': { loadToken: () => ({}), resolveTokenFile: () => tokenFile, saveToken: () => {} },
  './token-refresh': { createGuardedRefresh: () => Object.assign(async () => {}, { stats: () => ({ failures: 0 }) }) },
  './login-recovery': {
    HttpError: class extends Error {},
    openKuaimituConsole: async () => ({ opened: false }),
    recoverKuaimituSession: async () => ({ ok: false }),
  },
  './auth-recovery-policy': { decideAuthRecovery: () => ({ kind: 'wait' }) },
  './session-renewal': { allowExpiredRevival: () => false, decideRenewal: () => ({ renew: false, reason: 'ok' }) },
  './key-service': { KeyService: class {} },
  './key-routes': { planCredentialWrites: () => plan },
  './model-catalog': { catalogOf: () => [], modelsToWrite: () => [] },
  './model-probe': { probeModelCapabilities: async () => ({}) },
  './model-capability-store': { ModelCapabilityStore: class { read() { return {} } } },
  './model-price-store': storeMod,
  './model-pricing': pricing,
  './aux-usage-store': { AuxiliaryUsageStore: class { read() { return [] } add() {} } },
  './aux-usage-capture': { observeAuxiliaryStream: async function* (stream) { yield* stream } },
  './today-stats': { fetchTodayStats: async () => ({}) },
  './daily-usage': { fetchDailyUsage: async () => ({ ok: true, days: [] }) },
  '../shared/turn-cost': { KUAIMITU_PROVIDERS: new Set(['kuaimitu', 'kuaimitu-qianwen']) },
  './runtime-provider': { modelSpecOf: () => ({}) },
})

const catalog = {
  group_ratio: { auto: 1, Deepseek: 0.5 },
  data: [
    {
      model_name: 'deepseek-v4.1-flash',
      billing_expr: 'tier("peak", p * 0.289855072464 + c * 1.15942028986)',
      enable_groups: ['auto', 'Deepseek'],
    },
    {
      model_name: 'gpt-6.1-sol',
      billing_expr: 'tier("standard", p * 2 + c * 10)',
      enable_groups: ['auto'],
    },
  ],
}

let fetchCalls = []
let failPricing = false
globalThis.fetch = async (input) => {
  fetchCalls.push(String(input))
  if (failPricing) throw new Error('pricing is down')
  return { ok: true, status: 200, json: async () => catalog }
}

const flashKey = {
  id: 1, name: 'DSH-ALL', masked: 'ABCD**********WXYZ', enabled: true, status: 1,
  models: ['deepseek-v4.1-flash'], modelLimited: true, group: 'Deepseek',
  remainQuota: 0, usedQuota: 0, expiredAt: -1,
}
const gptKey = {
  id: 2, name: 'other', masked: 'EFGH**********IJKL', enabled: false, status: 1,
  models: ['gpt-6.1-sol'], modelLimited: true, group: 'auto',
  remainQuota: 0, usedQuota: 0, expiredAt: -1,
}

let listResult = { ok: true, keys: [flashKey, gptKey], ticks: {} }
let selectResult = { ok: true, keys: [flashKey] }
const keyCalls = { list: 0, select: 0, materialize: 0 }
const fakeKeys = {
  async list() { keyCalls.list += 1; return listResult },
  async select() { keyCalls.select += 1; return selectResult },
  async materialize() { keyCalls.materialize += 1; return { ok: true } },
}

const service = Object.create(balanceMod.BalanceService.prototype)
service.keys = fakeKeys
service.capabilitiesStore = { read: () => ({}) }
service.pricesStore = new storeMod.ModelPriceStore(tokenFile)
service.ctx = { get: (name) => (name === 'credentials' ? { set: async () => {} } : undefined) }
const events = []
service.onKeysChanged = () => { events.push('keys-changed') }

// --- listing reads every key's model_limits and refreshes all prices --------
let listed = await service.listApiKeys()
check(listed.ok, 'listApiKeys() still succeeds')
check(listed.prices?.['deepseek-v4.1-flash']?.group === 'Deepseek', 'listing prices a ticked key\'s model with its group')
check(listed.prices?.['deepseek-v4.1-flash']?.summary?.includes('Deepseek'), 'the ticked key\'s model carries a CNY summary')
check(listed.prices?.['gpt-6.1-sol']?.group === 'auto', 'an unticked key\'s model_limits members are priced too')
check(listed.prices?.['gpt-6.1-sol']?.summary?.includes('auto'), 'the unticked key\'s model carries a CNY summary')
check(fetchCalls.filter((url) => url.endsWith('/api/pricing')).length === 1, 'the listing triggers one public pricing fetch')
check(new storeMod.ModelPriceStore(tokenFile).read()['deepseek-v4.1-flash'] !== undefined, 'the refreshed price is persisted')
check(new storeMod.ModelPriceStore(tokenFile).read()['gpt-6.1-sol'] !== undefined, 'the unticked key\'s price is persisted too')

// --- re-reading a changed model_limits replaces stale rows -----------------
listResult = { ok: true, keys: [{ ...gptKey, enabled: true }], ticks: {} }
listed = await service.listApiKeys()
check(listed.ok && listed.prices?.['gpt-6.1-sol'] !== undefined, 'a new enabled model is priced on the next read')
check(listed.prices?.['deepseek-v4.1-flash'] === undefined, 'model_limits that no longer offers a model drops its stale price')
check(fetchCalls.length === 2, 'the second catalog read triggers another pricing fetch')

// --- no models clears prices without a pointless fetch ---------------------
listResult = { ok: true, keys: [], ticks: {} }
listed = await service.listApiKeys()
check(listed.ok && Object.keys(listed.prices ?? {}).length === 0, 'no model_limits leaves no stale prices')
check(fetchCalls.length === 2, 'no model_limits skips the pricing endpoint')

// --- pricing outage never fails the listing and preserves the last catalog -
listResult = { ok: true, keys: [flashKey, gptKey], ticks: {} }
listed = await service.listApiKeys()
check(listed.prices?.['deepseek-v4.1-flash'] !== undefined, 'baseline price loaded before outage')
failPricing = true
listed = await service.listApiKeys()
check(listed.ok && listed.keys.length === 2, 'a pricing outage does not fail the key listing')
check(listed.prices?.['deepseek-v4.1-flash'] !== undefined, 'a pricing outage keeps the previous known price')
failPricing = false

// --- selecting a key also reads model_limits, so it refreshes prices too ---
selectResult = { ok: true, keys: [{ ...gptKey, enabled: true }, { ...flashKey, enabled: false }] }
listed = await service.selectApiKeys([2])
check(listed.ok && listed.prices?.['gpt-6.1-sol'] !== undefined, 'selectApiKeys() returns prices refreshed from its model_limits read')
check(listed.prices?.['deepseek-v4.1-flash'] !== undefined, 'selectApiKeys() still prices an unticked key\'s model_limits')

// --- syncing uses the same catalog read and refreshes prices ---------------
plan.write = [{ keyId: 2, ref: 'KUAIMITU_API_KEY' }]
plan.clear = []
listResult = { ok: true, keys: [{ ...gptKey, enabled: true }], ticks: {} }
const beforeSync = keyCalls.list
const beforeFetch = fetchCalls.length
const synced = await service.syncApiKeys()
check(synced.ok && synced.prices?.['gpt-6.1-sol'] !== undefined, 'syncApiKeys() returns refreshed prices')
check(keyCalls.materialize === 1, 'syncApiKeys() still materialises the enabled key')
check(keyCalls.list === beforeSync + 1, 'syncApiKeys() reuses its single catalog read')
check(fetchCalls.length === beforeFetch + 1, 'syncApiKeys() refreshes prices once from that read')
check(events.length === 1, 'syncApiKeys() still notifies the route rebind')

fs.rmSync(dir, { recursive: true, force: true })
console.log(failures.length === 0
  ? '\nverify:auto-pricing — all checks passed'
  : `\nverify:auto-pricing — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
