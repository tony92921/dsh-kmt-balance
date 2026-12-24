/**
 * Unit tests for pricing-catalog parsing and CNY/million-token formatting.
 * No network: a fake fetch returns a trimmed copy of the station catalog.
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

const pricing = load('src/host/model-pricing.ts', {
  './runtime-provider': { familyOf: (id) => id === 'deepseek-v4.1-flash-1017' ? 'deepseek-v4.1-flash' : undefined },
})
const storeMod = load('src/host/model-price-store.ts')

const catalog = {
  group_ratio: {
    auto: 1,
    Deepseek: 0.5,
    'Openai企业线路高性价比': 0.08,
  },
  data: [
    {
      model_name: 'deepseek-v4.1-flash',
      model_ratio: 0.0724637681159,
      model_price: 0,
      completion_ratio: 4,
      cache_ratio: 0.03333333333333333,
      enable_groups: ['auto', 'Deepseek'],
      billing_expr: '(weekday("Asia/Shanghai") >= 1 && weekday("Asia/Shanghai") <= 5 && ((hour("Asia/Shanghai") >= 9 && hour("Asia/Shanghai") < 12) || (hour("Asia/Shanghai") >= 14 && hour("Asia/Shanghai") < 18))) ? tier("peak", p * 0.289855072464 + c * 1.15942028986 + cr * 0.0115942028985) : tier("off_peak", p * 0.144927536232 + c * 0.579710144928 + cr * 0.00579710144928)',
    },
    {
      model_name: 'deepseek-v4-pro',
      model_ratio: 0.652173913043,
      model_price: 0,
      completion_ratio: 2.9999999999999996,
      cache_ratio: 0.05555555555555555,
      enable_groups: ['auto', 'Deepseek'],
      billing_expr: 'tier("第1档", p * 1.30434782609 + c * 3.91304347826 + cr * 0.0724637681159)',
    },
    {
      model_name: 'gpt-6.1-sol',
      model_ratio: 1,
      model_price: 0,
      completion_ratio: 5,
      cache_ratio: 0.1,
      create_cache_ratio: 1.25,
      enable_groups: ['auto', 'Openai企业线路高性价比'],
      billing_expr: 'len <= 272000 ? tier("standard", p * 2 + c * 10 + cr * 0.2 + cc * 2.5) : tier("long_context", p * 4 + c * 15 + cr * 0.4 + cc * 5)',
    },
  ],
}

const fakeFetch = async () => new Response(JSON.stringify(catalog), { status: 200, headers: { 'content-type': 'application/json' } })
const views = await pricing.refreshModelPrices([
  { model: 'deepseek-v4.1-flash', keyGroup: 'auto' },
  { model: 'deepseek-v4-pro', keyGroup: 'auto' },
  { model: 'gpt-6.1-sol', keyGroup: 'auto' },
  { model: 'deepseek-v4.1-flash-1017', keyGroup: 'auto' },
  { model: 'qwen3.8-flash', keyGroup: 'auto' },
], fakeFetch)

const flash = views['deepseek-v4.1-flash']
check(flash.billingExpr?.includes('tier("peak"') === true, 'flash keeps its raw billing expression for cost tier selection')
check(flash.group === 'Deepseek', 'auto group picks the cheapest dedicated group')
check(flash.tiers?.length === 2 && flash.tiers[0].name === 'peak' && flash.tiers[1].name === 'off_peak', 'flash exposes peak and off_peak tiers')
check(flash.tiers[0].inputPerMillion === 1 && flash.tiers[0].outputPerMillion === 4 && flash.tiers[0].cacheReadPerMillion === 0.04, 'flash peak price is CNY 1 / 4 / 0.04 per million')
check(flash.tiers[1].inputPerMillion === 0.5 && flash.tiers[1].outputPerMillion === 2 && flash.tiers[1].cacheReadPerMillion === 0.02, 'flash off-peak price is CNY 0.5 / 2 / 0.02 per million')
check(flash.summary?.includes('峰时') && flash.summary.includes('¥1/M') && flash.summary.includes('¥4/M'), 'flash summary is human-readable')

const pro = views['deepseek-v4-pro']
check(pro.tiers?.length === 1 && pro.tiers[0].inputPerMillion === 4.5 && pro.tiers[0].outputPerMillion === 13.5 && pro.tiers[0].cacheReadPerMillion === 0.25, 'pro single tier is CNY 4.5 / 13.5 / 0.25 per million')

const gpt = views['gpt-6.1-sol']
check(gpt.group === 'Openai企业线路高性价比', 'gpt auto picks its dedicated group')
check(gpt.tiers?.length === 2 && gpt.tiers[0].name === 'standard' && gpt.tiers[1].name === 'long_context', 'gpt exposes standard and long_context tiers')
check(gpt.tiers[0].inputPerMillion === 1.104 && gpt.tiers[0].outputPerMillion === 5.52 && gpt.tiers[0].cacheReadPerMillion === 0.1104 && gpt.tiers[0].cacheWritePerMillion === 1.38, 'gpt standard tier includes cache read and write prices')
check(gpt.tiers[1].inputPerMillion === 2.208 && gpt.tiers[1].outputPerMillion === 8.28, 'gpt long_context tier doubles the coefficients')

const snapshot = views['deepseek-v4.1-flash-1017']
check(snapshot.model === 'deepseek-v4.1-flash-1017' && snapshot.tiers?.[0].inputPerMillion === 1, 'dated snapshot inherits its family price row')
const missing = views['qwen3.8-flash']
check(missing.summary === undefined && typeof missing.error === 'string', 'missing catalog row reports an error instead of inventing a price')

// Pricing requests cover every key's model_limits regardless of tick state,
// with the first key deciding the group and duplicates collapsed.
const requests = pricing.priceRequestsOf([
  { enabled: false, models: ['deepseek-v4-pro', 'qwen3.8-flash'], group: 'Disabled' },
  { enabled: true, models: ['deepseek-v4-pro', 'deepseek-v4.1-flash'], group: 'Deepseek' },
  { enabled: true, models: ['deepseek-v4-pro', 'qwen3.8-flash'], group: 'Openai企业线路高性价比' },
])
check(requests.length === 3, 'priceRequestsOf() collapses duplicate models across all keys')
check(requests[0].model === 'deepseek-v4-pro' && requests[0].keyGroup === 'Disabled', 'the first listed key supplies the model group')
check(requests[1].model === 'qwen3.8-flash' && requests[2].model === 'deepseek-v4.1-flash', 'every model in every key\'s model_limits is requested once')
check(pricing.priceRequestsOf([{ enabled: false, models: ['deepseek-v4-pro'], group: 'Deepseek' }]).length === 1, 'unticked keys still request prices for their model_limits')

// Explicit non-auto group uses that group's ratio, not the cheapest.
const explicit = await pricing.refreshModelPrices([{ model: 'deepseek-v4.1-flash', keyGroup: 'auto' }], fakeFetch)
check(explicit['deepseek-v4.1-flash'].group === 'Deepseek', 'auto remains stable for repeated refreshes')

// Persistent price store round-trips tiers and replaces stale rows.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmt-model-prices-'))
const store = new storeMod.ModelPriceStore(path.join(dir, 'kmt-token.json'))
store.replace({ 'deepseek-v4.1-flash': flash })
const reread = new storeMod.ModelPriceStore(path.join(dir, 'kmt-token.json')).read()
check(reread['deepseek-v4.1-flash']?.tiers?.[0].inputPerMillion === 1, 'price store round-trips structured tiers')
check(reread['deepseek-v4.1-flash']?.billingExpr === flash.billingExpr, 'price store round-trips the billing expression')
store.replace({})
check(Object.keys(new storeMod.ModelPriceStore(path.join(dir, 'kmt-token.json')).read()).length === 0, 'price store replace clears removed rows')
fs.rmSync(dir, { recursive: true, force: true })

console.log(failures.length === 0
  ? '\nverify:model-pricing — all checks passed'
  : `\nverify:model-pricing — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
