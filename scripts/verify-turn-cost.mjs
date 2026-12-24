/**
 * Unit tests for per-turn cost estimation and its assistant-action rendering.
 * No network or running DSH: pricing catalog and React runtime are local.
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

const peakExpr = '(weekday("Asia/Shanghai") >= 1 && weekday("Asia/Shanghai") <= 5 && ((hour("Asia/Shanghai") >= 9 && hour("Asia/Shanghai") < 12) || (hour("Asia/Shanghai") >= 14 && hour("Asia/Shanghai") < 18)) && !((month("Asia/Shanghai") == 9 && day("Asia/Shanghai") >= 25 && day("Asia/Shanghai") <= 27) || (month("Asia/Shanghai") == 10 && day("Asia/Shanghai") >= 1 && day("Asia/Shanghai") <= 7))) ? tier("peak", p * 0.289855072464 + c * 1.15942028986 + cr * 0.0115942028985) : tier("off_peak", p * 0.144927536232 + c * 0.579710144928 + cr * 0.00579710144928)'
const catalog = {
  group_ratio: { auto: 1, Deepseek: 0.5, 'Openai企业线路高性价比': 0.08 },
  data: [
    {
      model_name: 'deepseek-v4.1-flash',
      billing_expr: peakExpr,
      enable_groups: ['auto', 'Deepseek'],
    },
    {
      model_name: 'gpt-6.1-sol',
      billing_expr: 'len <= 272000 ? tier("standard", p * 2 + c * 10 + cr * 0.2 + cc * 2.5) : tier("long_context", p * 4 + c * 15 + cr * 0.4 + cc * 5)',
      enable_groups: ['auto', 'Openai企业线路高性价比'],
    },
  ],
}
const prices = await pricing.refreshModelPrices([
  { model: 'deepseek-v4.1-flash', keyGroup: 'auto' },
  { model: 'gpt-6.1-sol', keyGroup: 'auto' },
], async () => ({ ok: true, status: 200, json: async () => catalog }))

check(prices['deepseek-v4.1-flash'].billingExpr === peakExpr, 'the price view retains the station billing expression')
check(prices['deepseek-v4.1-flash'].tiers?.length === 2, 'flash carries both time-based tiers')

const at = (iso) => Date.parse(iso)
const flashRoute = [{ provider: 'kuaimitu', model: 'deepseek-v4.1-flash' }]
const flashUsage = {
  uncachedInputTokens: 1000,
  cacheReadTokens: 2000,
  outputTokens: 300,
  routes: flashRoute,
}

const peak = cost.estimateTurnCost({ usage: flashUsage, at: at('2026-12-24T10:00:00+08:00') }, prices)
check(peak.ok && peak.value.tier === 'peak', 'a weekday morning uses the peak tier')
check(peak.ok && Math.abs(peak.value.totalCny - 0.00228) < 1e-12, 'peak cost bills uncached input, cache read, and output at their own rates')
check(peak.ok && Math.abs(peak.value.inputCny - 0.001) < 1e-12
  && Math.abs(peak.value.cacheReadCny - 0.00008) < 1e-12
  && Math.abs(peak.value.outputCny - 0.0012) < 1e-12, 'the breakdown splits input/cache/output CNY amounts')
check(peak.ok && cost.formatCnyCost(peak.value.totalCny) === '¥0.0023', 'sub-yuan costs keep four meaningful decimals')

const lunch = cost.estimateTurnCost({ usage: flashUsage, at: at('2026-12-24T13:00:00+08:00') }, prices)
check(lunch.ok && lunch.value.tier === 'off_peak', 'weekday lunch time uses off_peak')
check(lunch.ok && Math.abs(lunch.value.totalCny - 0.00114) < 1e-12, 'off_peak is half of peak for flash')
const weekend = cost.estimateTurnCost({ usage: flashUsage, at: at('2026-12-26T10:00:00+08:00') }, prices)
check(weekend.ok && weekend.value.tier === 'off_peak', 'weekend morning uses off_peak')
const holiday = cost.estimateTurnCost({ usage: flashUsage, at: at('2026-10-01T10:00:00+08:00') }, prices)
check(holiday.ok && holiday.value.tier === 'off_peak', 'the expression holiday exclusion overrides peak hours')
const closingHour = cost.estimateTurnCost({ usage: flashUsage, at: at('2026-12-24T12:00:00+08:00') }, prices)
check(closingHour.ok && closingHour.value.tier === 'off_peak', 'the 12:00 boundary is outside peak')

const gptRoute = [{ provider: 'kuaimitu', model: 'gpt-6.1-sol' }]
const gptStandard = cost.estimateTurnCost({
  usage: {
    uncachedInputTokens: 1000,
    cacheReadTokens: 2000,
    cacheWriteTokens: 500,
    outputTokens: 300,
    routes: gptRoute,
  },
  at: at('2026-12-24T10:00:00+08:00'),
}, prices)
check(gptStandard.ok && gptStandard.value.tier === 'standard', 'short prompts use the standard tier')
check(gptStandard.ok && Math.abs(gptStandard.value.totalCny - 0.0036708) < 1e-12, 'standard cost includes cache write')

const gptLong = cost.estimateTurnCost({
  usage: {
    uncachedInputTokens: 300000,
    outputTokens: 100,
    routes: gptRoute,
  },
  at: at('2026-12-24T10:00:00+08:00'),
}, prices)
check(gptLong.ok && gptLong.value.tier === 'long_context', 'prompt length above the threshold uses long_context')
check(gptLong.ok && Math.abs(gptLong.value.totalCny - 0.663228) < 1e-12, 'long_context double rates are applied')

const boundary = cost.estimateTurnCost({
  usage: { uncachedInputTokens: 272000, outputTokens: 0, routes: gptRoute },
  at: at('2026-12-24T10:00:00+08:00'),
}, prices)
check(boundary.ok && boundary.value.tier === 'standard', 'the threshold is inclusive (len <= 272000)')

const qwen = cost.estimateTurnCost({
  usage: { uncachedInputTokens: 1000, outputTokens: 10, routes: [{ provider: 'kuaimitu-qianwen', model: 'deepseek-v4.1-flash' }] },
  at: at('2026-12-24T10:00:00+08:00'),
}, prices)
check(qwen.ok, 'the qianwen route is also priced as Kuaimitu')

const other = cost.estimateTurnCost({
  usage: { uncachedInputTokens: 10, outputTokens: 10, routes: [{ provider: 'openai', model: 'gpt-6.1-sol' }] },
  at: at('2026-12-24T10:00:00+08:00'),
}, prices)
check(!other.ok && other.reason === 'non-kuaimitu', 'non-Kuaimitu routes are ignored')

const noRoute = cost.estimateTurnCost({ usage: { uncachedInputTokens: 10, outputTokens: 10 }, at: at('2026-12-24T10:00:00+08:00') }, prices)
check(!noRoute.ok && noRoute.reason === 'no-route', 'missing route attribution hides instead of guessing')
const mixed = cost.estimateTurnCost({
  usage: { uncachedInputTokens: 10, outputTokens: 10, routes: [
    { provider: 'kuaimitu', model: 'deepseek-v4.1-flash' },
    { provider: 'kuaimitu', model: 'gpt-6.1-sol' },
  ] },
  at: at('2026-12-24T10:00:00+08:00'),
}, prices)
check(!mixed.ok && mixed.reason === 'multiple-models', 'multi-model turns report that one-rate estimation is unavailable')
const noPrice = cost.estimateTurnCost({
  usage: { ...flashUsage, routes: [{ provider: 'kuaimitu', model: 'unknown-model' }] },
  at: at('2026-12-24T10:00:00+08:00'),
}, prices)
check(!noPrice.ok && noPrice.reason === 'no-price', 'a model absent from the price map is not invented')

const noTier = cost.estimateTurnCost(
  { usage: { uncachedInputTokens: 10, outputTokens: 0, routes: flashRoute }, at: 0 },
  { 'deepseek-v4.1-flash': { model: 'deepseek-v4.1-flash', tiers: [
    { name: 'a', inputPerMillion: 1 }, { name: 'b', inputPerMillion: 2 },
  ] } },
)
check(!noTier.ok && noTier.reason === 'no-tier', 'conditional tiers without a billing expression are not guessed')
const unpriced = cost.estimateTurnCost(
  { usage: { uncachedInputTokens: 10, outputTokens: 5, routes: flashRoute }, at: 0 },
  { 'deepseek-v4.1-flash': { model: 'deepseek-v4.1-flash', tiers: [{ name: 'only', inputPerMillion: 1 }] } },
)
check(!unpriced.ok && unpriced.reason === 'unpriced-bucket', 'a missing rate for a used bucket is reported')

check(cost.formatCnyCost(0) === '¥0.00', 'zero formats as ¥0.00')
check(cost.formatCnyCost(0.00004) === '<¥0.0001', 'tiny positive costs do not display as zero')
check(cost.formatCnyCost(0.5) === '¥0.50', 'half-yuan keeps two decimals')
check(cost.formatCnyCost(1.2345) === '¥1.23', 'yuan-scale costs use two decimals')

// --- client wiring: resolve per-message facts from the Chat snapshot --------
const priceCacheMod = load('src/client/model-price-cache.ts')
const auxCacheMod = load('src/client/aux-usage-cache.ts')
const wiring = load('src/client/turn-cost-wiring.ts', {
  './model-price-cache': priceCacheMod,
  './aux-usage-cache': auxCacheMod,
})
const chatListeners = new Set()
const usageOne = { uncachedInputTokens: 100, outputTokens: 20, routes: flashRoute }
const usageTwo = { uncachedInputTokens: 200, outputTokens: 40, routes: flashRoute }
let chatTime = 1000
let chatUsage = usageOne
let tailMessageId = 'msg-1'
const chatTarget = {
  getSnapshot: () => ({
    nodes: {
      values: () => [{
        kind: 'turn-tail',
        data: {
          turn: 7,
          time: chatTime,
          closing: { finalNode: { messageId: tailMessageId } },
          tokenUsage: chatUsage,
        },
        location: { kind: 'turn', turn: { turn: 7 } },
      }],
      turnDataSource: (turn) => ({
        getSnapshot: () => turn === 7
          ? [{ turn: 7, time: chatTime, closing: { finalNode: { messageId: tailMessageId } }, tokenUsage: chatUsage }]
          : [],
        subscribe: () => () => {},
      }),
    },
  }),
  subscribe: (listener) => { chatListeners.add(listener); return () => { chatListeners.delete(listener) } },
}
const fakeCtx = {
  get: (name) => name === 'sessions'
    ? { binding: (id) => id === 'session-1' ? { sessionId: id } : undefined }
    : name === 'uiConversation'
      ? { binding: () => ({ target: (area) => area === 'chat' ? chatTarget : undefined }) }
      : undefined,
}
const injected = wiring.createTurnCostInjected(fakeCtx, 'session-1')
check(injected.hooks.modelPrices === priceCacheMod.modelPriceSource, 'the action row receives the shared price observable')
const spendSource = injected.keyedHooks.turnSpend('msg-1')
check(spendSource.getSnapshot()?.usage === usageOne && spendSource.getSnapshot()?.at === 1000, 'the keyed hook resolves token usage and time for its message')
let notified = 0
const stopWiring = spendSource.subscribe(() => { notified += 1 })
chatUsage = usageTwo
chatTime = 2000
for (const listener of chatListeners) listener()
check(spendSource.getSnapshot()?.usage === usageTwo && spendSource.getSnapshot()?.at === 2000, 'chat updates refresh the message usage snapshot')
check(notified === 1 && chatListeners.size === 1, 'the source forwards Chat notifications')
auxCacheMod.publishAuxiliaryUsage([
  { sessionId: 'session-other', purpose: 'session-title', provider: 'kuaimitu', model: 'deepseek-v4.1-flash', startedAt: 1500, finishedAt: 1800, inputTokens: 10, outputTokens: 5 },
  { sessionId: 'session-1', purpose: 'session-title', provider: 'kuaimitu', model: 'deepseek-v4.1-flash', startedAt: 1600, finishedAt: 1900, inputTokens: 161, outputTokens: 143 },
])
check(notified === 2, 'auxiliary usage updates notify mounted turn rows')
const auxFact = spendSource.getSnapshot()
check(auxFact?.auxiliary?.length === 1 && auxFact.auxiliary[0]?.purpose === 'session-title', 'an auxiliary call is attributed to its triggering turn and session')
check(auxFact?.auxiliary?.[0]?.usage.uncachedInputTokens === 161 && auxFact.auxiliary[0].usage.outputTokens === 143, 'auxiliary buckets are converted to the cost model')
stopWiring()
check(chatListeners.size === 0, 'unsubscribing releases the Chat listener')
const notifiedBeforePublish = notified
auxCacheMod.publishAuxiliaryUsage([])
check(notified === notifiedBeforePublish, 'unsubscribing releases the auxiliary-usage listener')
const otherSource = injected.keyedHooks.turnSpend('msg-2')
check(otherSource.getSnapshot() === undefined, 'a missing message yields no facts instead of borrowing another turn')
const noChatCtx = { get: () => undefined }
const noChat = wiring.createTurnCostInjected(noChatCtx, 'missing-session')
check(noChat.keyedHooks.turnSpend('msg-1').getSnapshot() === undefined, 'an unresolvable session hides cost safely')

// --- Host auxiliary usage store and stream capture -------------------------
const auxStoreMod = load('src/host/aux-usage-store.ts')
const captureMod = load('src/host/aux-usage-capture.ts', {
  './aux-usage-store': auxStoreMod,
})
const auxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmt-aux-usage-'))
const auxToken = path.join(auxDir, 'kmt-token.json')
fs.writeFileSync(auxToken, '{}')
const auxStore = new auxStoreMod.AuxiliaryUsageStore(auxToken)
const titleRecord = {
  sessionId: 'session-1',
  purpose: 'session-title',
  provider: 'kuaimitu',
  model: 'deepseek-v4.1-flash',
  startedAt: at('2026-12-24T09:30:41.632+08:00'),
  finishedAt: at('2026-12-24T09:30:42.759+08:00'),
  inputTokens: 161,
  outputTokens: 143,
}
auxStore.add(titleRecord)
auxStore.add({ ...titleRecord, outputTokens: -1 })
const auxReloaded = new auxStoreMod.AuxiliaryUsageStore(auxToken).read()
check(auxReloaded.length === 1 && auxReloaded[0]?.outputTokens === 143, 'auxiliary usage persists and ignores invalid counts')
fs.rmSync(auxDir, { recursive: true, force: true })

const streamChunks = [
  { type: 'text-delta', index: 0, text: '测试' },
  { type: 'usage', usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0 } },
  { type: 'usage', usage: { inputTokens: 161, outputTokens: 143, cacheReadTokens: 12, cacheWriteTokens: 3 } },
  { type: 'finish', reason: { kind: 'stop' } },
]
async function* chunkSource() {
  for (const chunk of streamChunks) yield chunk
}
const passed = []
let captured
for await (const chunk of captureMod.observeAuxiliaryStream(chunkSource(), (usage) => { captured = usage })) {
  passed.push(chunk)
}
check(passed.length === streamChunks.length && passed.every((chunk, index) => chunk === streamChunks[index]), 'auxiliary stream capture passes every chunk through unchanged')
check(captured?.inputTokens === 161 && captured.outputTokens === 143 && captured.cacheReadTokens === 12 && captured.cacheWriteTokens === 3, 'auxiliary stream capture reports the last valid provider usage')

let capturedOnError
let streamError
async function* failingSource() {
  yield { type: 'usage', usage: { inputTokens: 7, outputTokens: 3 } }
  throw new Error('stream failed after usage')
}
try {
  for await (const _chunk of captureMod.observeAuxiliaryStream(failingSource(), (usage) => { capturedOnError = usage })) {
    // drain until the stream error
  }
} catch (error) {
  streamError = error
}
check(streamError?.message === 'stream failed after usage', 'auxiliary capture preserves stream errors')
check(capturedOnError?.inputTokens === 7 && capturedOnError.outputTokens === 3, 'auxiliary usage is still recorded when the stream fails after a usage chunk')

// --- component rendering ---------------------------------------------------
const componentMod = load('src/client/components/KmtTurnCost.tsx', {
  '../../shared/turn-cost': cost,
  '../model-price-cache': { ensureModelPrices: async () => {} },
  '../aux-usage-cache': { ensureAuxiliaryUsage: async () => {} },
})
const { renderToStaticMarkup } = realRequire('react-dom/server')
const React = realRequire('react')
const dict = locales.zh
const t = (key, vars = {}) => String(dict[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`))
const props = {
  messageId: 'msg-1',
  t,
  useTurnSpend: () => ({ usage: flashUsage, at: at('2026-12-24T10:00:00+08:00') }),
  useModelPrices: () => prices,
}
const html = renderToStaticMarkup(React.createElement(componentMod.KmtTurnCost, props))
check(html.includes('快米兔 · 本轮消耗 ¥0.0023'), 'the action row renders the Chinese turn cost text')
check(html.includes('data-turn-cost="estimated"') && html.includes('data-cost-cny="0.00228"'), 'the render carries stable cost attributes')
check(html.includes('deepseek-v4.1-flash') && html.includes('peak'), 'the tooltip names the model and selected tier')

// Screenshot regression: a first turn with a main reply and automatic title
// generation must total both upstream charges: ¥0.0306 + ¥0.0007 = ¥0.0313.
const titleAt = at('2026-12-24T09:30:41.632+08:00')
const combined = renderToStaticMarkup(React.createElement(componentMod.KmtTurnCost, {
  ...props,
  useTurnSpend: () => ({
    usage: {
      uncachedInputTokens: 30331,
      outputTokens: 56,
      routes: [{ provider: 'kuaimitu', model: 'deepseek-v4.1-flash' }],
    },
    at: at('2026-12-24T09:30:42.975+08:00'),
    auxiliary: [{
      purpose: 'session-title',
      at: titleAt,
      usage: {
        uncachedInputTokens: 161,
        outputTokens: 143,
        routes: [{ provider: 'kuaimitu', model: 'deepseek-v4.1-flash' }],
      },
    }],
  }),
}))
check(combined.includes('快米兔 · 本轮消耗 主 ¥0.0306，子 ¥0.0007'), 'title-generation usage is shown separately from the main spend')
check(combined.includes('data-cost-cny="0.031288"') && combined.includes('data-main-cny="0.030555"') && combined.includes('data-aux-cny="0.000733"'), 'combined, main and auxiliary raw CNY totals are exposed')
check(combined.includes('含辅助调用 ¥0.0007'), 'the tooltip discloses the auxiliary title-generation cost')

const foreign = renderToStaticMarkup(React.createElement(componentMod.KmtTurnCost, {
  ...props,
  useTurnSpend: () => ({ usage: { ...flashUsage, routes: [{ provider: 'openai', model: 'gpt-6.1-sol' }] }, at: 0 }),
}))
check(foreign === '', 'non-Kuaimitu replies render no pill')

const missing = renderToStaticMarkup(React.createElement(componentMod.KmtTurnCost, {
  ...props,
  useTurnSpend: () => ({ usage: { ...flashUsage, routes: [{ provider: 'kuaimitu', model: 'unknown-model' }] }, at: 0 }),
}))
check(missing.includes('暂不可估'), 'an unpriced Kuaimitu turn shows an explicit unavailable label')

console.log(failures.length === 0
  ? '\nverify:turn-cost — all checks passed'
  : `\nverify:turn-cost — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
