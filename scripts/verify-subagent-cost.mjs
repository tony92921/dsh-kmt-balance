/**
 * Regression tests for subagent Kuaimitu spend attribution and split display.
 *
 * Covers: main Kuaimitu + subagent multi-model, non-Kuaimitu main + Kuaimitu
 * subagent, unpriced subagent calls, Host `llm/stream` capture via
 * `parentSession`, and client attribution to the parent Turn.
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

function load(file, stubs = {}, options = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      ...options,
    },
  }).outputText
  const mod = {}
  const require = (spec) => spec in stubs ? stubs[spec] : realRequire(spec)
  new Function('require', 'exports', 'module', compiled)(require, mod, { exports: mod })
  return mod
}

const pricing = load('src/host/model-pricing.ts', {
  './runtime-provider': { familyOf: () => undefined },
})
const cost = load('src/shared/turn-cost.ts')
const locales = load('src/client/locales.ts')
const React = realRequire('react')
const { renderToStaticMarkup } = realRequire('react-dom/server')
const t = (key, vars = {}) => String(locales.zh[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`))

const peakExpr = '(weekday("Asia/Shanghai") >= 1 && weekday("Asia/Shanghai") <= 5 && ((hour("Asia/Shanghai") >= 9 && hour("Asia/Shanghai") < 12) || (hour("Asia/Shanghai") >= 14 && hour("Asia/Shanghai") < 18)) && !((month("Asia/Shanghai") == 9 && day("Asia/Shanghai") >= 25 && day("Asia/Shanghai") <= 27) || (month("Asia/Shanghai") == 10 && day("Asia/Shanghai") >= 1 && day("Asia/Shanghai") <= 7))) ? tier("peak", p * 0.289855072464 + c * 1.15942028986 + cr * 0.0115942028985) : tier("off_peak", p * 0.144927536232 + c * 0.579710144928 + cr * 0.00579710144928)'
const catalog = {
  group_ratio: { auto: 1, Deepseek: 0.5 },
  data: [
    { model_name: 'deepseek-v4.1-flash', billing_expr: peakExpr, enable_groups: ['auto', 'Deepseek'] },
    { model_name: 'gpt-6.1-sol', billing_expr: 'tier("standard", p * 2 + c * 10)', enable_groups: ['auto'] },
  ],
}
const prices = await pricing.refreshModelPrices([
  { model: 'deepseek-v4.1-flash', keyGroup: 'auto' },
  { model: 'gpt-6.1-sol', keyGroup: 'auto' },
], async () => ({ ok: true, status: 200, json: async () => catalog }))

const at = new Date(2026, 11, 24, 9, 30, 0).getTime()
const mainUsage = {
  uncachedInputTokens: 10_000,
  outputTokens: 100,
  routes: [{ provider: 'kuaimitu', model: 'deepseek-v4.1-flash' }],
}
const subFlash = {
  purpose: 'subagent',
  at,
  usage: {
    uncachedInputTokens: 1_000,
    outputTokens: 50,
    routes: [{ provider: 'kuaimitu', model: 'deepseek-v4.1-flash' }],
  },
}
const subGpt = {
  purpose: 'subagent',
  at,
  usage: {
    uncachedInputTokens: 2_000,
    outputTokens: 30,
    routes: [{ provider: 'kuaimitu', model: 'gpt-6.1-sol' }],
  },
}

// --- 1. main Kuaimitu + subagents on different models -----------------------
const split = cost.estimateTurnCost({ usage: mainUsage, at, auxiliary: [subFlash, subGpt] }, prices)
check(split.ok === true, 'main Kuaimitu plus subagent calls on different models is priceable')
check(split.value?.mainPriced === true && split.value?.mainCny > 0, 'main spend is reported on its own')
check(split.value?.auxiliary.length === 2 && split.value?.auxiliaryCny > 0, 'every subagent call is priced and summed')
check(Math.abs(split.value.totalCny - (split.value.mainCny + split.value.auxiliaryCny)) < 1e-9, 'the total equals main plus subagent')

const componentMod = load('src/client/components/KmtTurnCost.tsx', {
  '../../shared/turn-cost': cost,
  '../aux-usage-cache': { ensureAuxiliaryUsage: async () => {} },
  '../model-price-cache': { ensureModelPrices: async () => {} },
})
const props = { messageId: 'm1', useModelPrices: () => prices, t }
const splitHtml = renderToStaticMarkup(React.createElement(componentMod.KmtTurnCost, {
  ...props,
  useTurnSpend: () => ({ usage: mainUsage, at, auxiliary: [subFlash, subGpt] }),
}))
check(splitHtml.includes('快米兔 · 本轮消耗 主 ¥') && splitHtml.includes('，子 ¥'), 'the reply shows main and subagent spend separately')
check(splitHtml.includes('data-main-cny=') && splitHtml.includes('data-aux-cny='), 'main and subagent raw amounts are exposed as attributes')

// --- 2. non-Kuaimitu main + Kuaimitu subagent ------------------------------
const foreignMain = { ...mainUsage, routes: [{ provider: 'openai', model: 'gpt-6.1-sol' }] }
const subOnly = cost.estimateTurnCost({ usage: foreignMain, at, auxiliary: [subFlash] }, prices)
check(subOnly.ok === true && subOnly.value?.mainPriced === false && subOnly.value?.mainCny === 0, 'a non-Kuaimitu main route no longer hides Kuaimitu subagent spend')
check(subOnly.value?.auxiliary.length === 1 && subOnly.value?.auxiliaryCny > 0, 'the subagent share is the whole Kuaimitu amount')
const subOnlyHtml = renderToStaticMarkup(React.createElement(componentMod.KmtTurnCost, {
  ...props,
  useTurnSpend: () => ({ usage: foreignMain, at, auxiliary: [subFlash] }),
}))
check(subOnlyHtml.includes('快米兔 · 本轮消耗 子 ¥') && !subOnlyHtml.includes('主 '), 'the reply shows only the subagent share')
check(subOnlyHtml.includes('估算：子 agent 调用 deepseek-v4.1-flash'), 'the subagent-only tooltip names the model used')
const noKmtAtAll = renderToStaticMarkup(React.createElement(componentMod.KmtTurnCost, {
  ...props,
  useTurnSpend: () => ({ usage: foreignMain, at }),
}))
check(noKmtAtAll === '', 'a non-Kuaimitu turn with no subagent Kuaimitu calls still renders no pill')

// --- 3. unpriced subagent call does not break the main estimate -------------
const unpricedSub = { purpose: 'subagent', at, usage: { ...subFlash.usage, routes: [{ provider: 'kuaimitu', model: 'no-such-model' }] } }
const partial = cost.estimateTurnCost({ usage: mainUsage, at, auxiliary: [subFlash, unpricedSub] }, prices)
check(partial.ok === true && partial.value?.skippedAuxiliary === 1 && partial.value?.auxiliary.length === 1, 'an unpriced subagent call is skipped without failing the main estimate')
const mainOnlyHtml = renderToStaticMarkup(React.createElement(componentMod.KmtTurnCost, {
  ...props,
  useTurnSpend: () => ({ usage: mainUsage, at }),
}))
check(mainOnlyHtml.includes('快米兔 · 本轮消耗 ¥') && !mainOnlyHtml.includes('主 '), 'a main-only turn keeps the original wording')

// --- 4. Host auxiliary store round-trip with parentSession ------------------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmt-subagent-cost-'))
const storeMod = load('src/host/aux-usage-store.ts')
const store = new storeMod.AuxiliaryUsageStore(path.join(dir, 'kmt-token.json'))
store.add({
  sessionId: 'child-1', parentSession: 'parent-1', purpose: 'subagent',
  provider: 'kuaimitu', model: 'deepseek-v4.1-flash',
  startedAt: at, finishedAt: at + 1000, inputTokens: 1000, outputTokens: 50,
})
const reloaded = new storeMod.AuxiliaryUsageStore(path.join(dir, 'kmt-token.json')).read()
check(reloaded.length === 1 && reloaded[0]?.parentSession === 'parent-1' && reloaded[0]?.purpose === 'subagent', 'parentSession and purpose survive persistence')

// --- 5. Host llm/stream interception of subagent calls ----------------------
const listeners = new Map()
const ctx = {
  effect: (fn) => { fn(); return () => {} },
  on: (name, listener) => { listeners.set(name, listener); return () => {} },
  get: (name) => name === 'sessions'
    ? { get: (id) => id === 'child-2' ? { header: { id: 'child-2', origin: 'subagent', parentSession: 'parent-2' } } : undefined }
    : undefined,
}
const serviceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmt-subagent-host-'))
const balanceMod = load('src/host/balance-service.ts', {
  '../shared/balance-rpc': { BALANCE_NAMESPACE: 'dshKmtBalance', BALANCE_SERVICE: 'dshKmtBalance' },
  '@deepseek-ai/dsh-typert-protocol': { TypertRemoteService: class { constructor(c) { this.ctx = c } } },
  '@deepseek-ai/dsh-typert-registry': {},
  './token-file': { loadToken: () => ({}), resolveTokenFile: () => path.join(serviceDir, 'kmt-token.json'), saveToken: () => {} },
  './token-refresh': { createGuardedRefresh: () => Object.assign(async () => {}, { stats: () => ({ failures: 0 }) }) },
  './login-recovery': {
    HttpError: class extends Error {},
    openKuaimituConsole: async () => ({ opened: false }),
    recoverKuaimituSession: async () => ({ ok: false }),
  },
  './auth-recovery-policy': { decideAuthRecovery: () => ({ kind: 'wait' }) },
  './session-renewal': { allowExpiredRevival: () => false, decideRenewal: () => ({ renew: false, reason: 'ok' }) },
  './key-service': { KeyService: class {} },
  './key-routes': { planCredentialWrites: () => ({ write: [], clear: [] }) },
  './model-catalog': { catalogOf: () => [], modelsToWrite: () => [] },
  './model-probe': { probeModelCapabilities: async () => ({}) },
  './model-capability-store': { ModelCapabilityStore: class { read() { return {} } } },
  './model-price-store': { ModelPriceStore: class { read() { return {} } } },
  './model-pricing': { priceRequestsOf: () => [], refreshModelPrices: async () => {} },
  './aux-usage-store': storeMod,
  './aux-usage-capture': load('src/host/aux-usage-capture.ts', { './aux-usage-store': storeMod }),
  './today-stats': { fetchTodayStats: async () => ({}) },
  './daily-usage': { fetchDailyUsage: async () => ({ ok: true, days: [] }) },
  '../shared/turn-cost': { KUAIMITU_PROVIDERS: new Set(['kuaimitu', 'kuaimitu-qianwen']) },
  './runtime-provider': { modelSpecOf: () => ({}) },
})
const service = new balanceMod.BalanceService(ctx)
const created = listeners.get('session/created')
created({ header: { id: 'child-1', origin: 'subagent', parentSession: 'parent-1' } })
const stream = listeners.get('llm/stream')
const chunks = [{ type: 'usage', usage: { inputTokens: 500, outputTokens: 25 } }]
const runStream = async (options) => {
  for await (const _chunk of stream(options, async function* () { yield* chunks })) { /* drain */ }
}
await runStream({ provider: 'kuaimitu', model: 'deepseek-v4.1-flash', sessionId: 'child-1' })
await runStream({ provider: 'kuaimitu', model: 'deepseek-v4.1-flash', sessionId: 'child-2' })
await runStream({ provider: 'kuaimitu', model: 'deepseek-v4.1-flash', sessionId: 'parent-1' })
const captured = service.getAuxiliaryUsage()
check(captured.length === 2, 'the Host captures subagent streams with no purpose but ignores ordinary calls')
check(captured.every((r) => r.purpose === 'subagent' && r.parentSession?.startsWith('parent-')), 'captured subagent records carry parentSession and the subagent purpose')

// --- 6. Client attributes subagent records to the parent Turn --------------
const wiring = load('src/client/turn-cost-wiring.ts', {
  './aux-usage-cache': { auxiliaryUsageSource: { getSnapshot: () => captured, subscribe: () => () => {} } },
  './model-price-cache': { modelPriceSource: { getSnapshot: () => prices, subscribe: () => () => {} } },
})
const turnEnd = Date.now() + 5_000
const turnTail = {
  kind: 'turn-tail',
  data: {
    turn: 3,
    time: turnEnd,
    closing: { finalNode: { messageId: 'parent-msg' } },
    tokenUsage: mainUsage,
  },
}
const chat = {
  getSnapshot: () => ({ nodes: new Map([['tail', turnTail]]) }),
  subscribe: () => () => {},
}
const clientCtx = {
  get: (name) => name === 'sessions'
    ? { binding: (id) => ({ id }) }
    : name === 'uiConversation'
      ? { binding: () => ({ target: (n) => n === 'chat' ? chat : undefined }) }
      : undefined,
}
const injected = wiring.createTurnCostInjected(clientCtx, 'parent-1')
const facts = injected.keyedHooks.turnSpend('parent-msg').getSnapshot()
check(facts?.auxiliary?.length === 1 && facts.auxiliary[0]?.purpose === 'subagent', 'the parent Turn receives only its own subagent call, not other sessions')
const pricedFacts = cost.estimateTurnCost(facts, prices)
check(pricedFacts.ok === true && pricedFacts.value?.mainPriced === true && pricedFacts.value?.auxiliaryCny > 0, 'the parent reply can display main and subagent amounts together')
check(Object.keys(locales.en).filter((k) => k.startsWith('cost.')).length === Object.keys(locales.zh).filter((k) => k.startsWith('cost.')).length, 'all split-display copy has both locales')

console.log(failures.length === 0
  ? '\nverify:subagent-cost — all checks passed'
  : `\nverify:subagent-cost — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
