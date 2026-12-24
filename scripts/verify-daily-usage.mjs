/**
 * Regression tests for the trailing-30-days daily usage aggregation and chart.
 *
 * Covers the real Host paging/aggregation module, the chart component, the
 * shared client hook wiring, and the Remote descriptor.
 */

import fs from 'node:fs'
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
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText
  const mod = {}
  const require = (spec) => spec in stubs ? stubs[spec] : realRequire(spec)
  new Function('require', 'exports', 'module', compiled)(require, mod, { exports: mod })
  return mod
}

// --- host aggregation --------------------------------------------------------
const dailyMod = load('src/host/daily-usage.ts')
const now = new Date(2026, 11, 24, 19, 0, 0)
const midnight29 = new Date(2026, 10, 25, 0, 0, 0, 0) // Dec 24 minus 29 days = Nov 25
const start = Math.floor(midnight29.getTime() / 1000)
const end = Math.floor(now.getTime() / 1000)

// Build 250 consumption rows across 3 pages: 100 on Dec 24, 100 on Dec 23, 50 on Dec 15.
const rows = []
for (let i = 0; i < 250; i++) {
  const epoch = i < 100
    ? Math.floor(new Date(2026, 11, 24, 12, 0, 0).getTime() / 1000)
    : i < 200
      ? Math.floor(new Date(2026, 11, 23, 12, 0, 0).getTime() / 1000)
      : Math.floor(new Date(2026, 11, 15, 12, 0, 0).getTime() / 1000)
  rows.push({
    id: i + 1,
    created_at: epoch,
    quota: 5000,
    prompt_tokens: 100,
    completion_tokens: 20,
  })
}
// An out-of-window row must be ignored even if the station returns it.
const allRows = [...rows, { id: 999, created_at: start - 3600, quota: 500000, prompt_tokens: 9, completion_tokens: 9 }]

const calls = []
let inFlight = 0
let maxInFlight = 0
const fakeFetch = async (url, init) => {
  calls.push({ url: String(url), init })
  inFlight++
  maxInFlight = Math.max(maxInFlight, inFlight)
  await Promise.resolve()
  inFlight--
  const u = new URL(String(url))
  const p = Number(u.searchParams.get('p'))
  return {
    ok: true,
    status: 200,
    json: async () => ({
      success: true,
      data: { page: p, page_size: 100, total: allRows.length, items: allRows.slice((p - 1) * 100, p * 100) },
    }),
  }
}
const result = await dailyMod.fetchDailyUsage('test-token', { fetchImpl: fakeFetch, now })
check(result.ok === true, 'fetchDailyUsage succeeds on paged upstream logs')
check(result.days.length === 30, 'returns exactly 30 ascending calendar days')
check(result.days[0].date === '2026-11-25' && result.days[29].date === '2026-12-24', 'the window covers 29 days ago through today')
check(result.matched === 250, 'out-of-window log rows are excluded')
check(calls.length === 3, 'fetches exactly 3 pages for 250 rows')
check(maxInFlight <= 4, 'page requests stay within the concurrency cap')
check(calls.every((c) => c.init?.headers?.Authorization === 'Bearer test-token' && c.init?.signal !== undefined), 'every page carries the bearer token and timeout')
check(calls.every((c) => c.url.includes('type=2') && c.url.includes(`start_timestamp=${start}`) && c.url.includes(`end_timestamp=${end}`)), 'every page filters type=2 logs inside the 30-day window')
const dec24 = result.days.find((d) => d.date === '2026-12-24')
const dec23 = result.days.find((d) => d.date === '2026-12-23')
const dec15 = result.days.find((d) => d.date === '2026-12-15')
check(dec24.requests === 100 && dec24.quota === 500000 && dec24.cny === 6.9, 'daily quota converts to CNY with the console rate')
check(dec24.tokens === 12000 && dec24.promptTokens === 10000 && dec24.completionTokens === 2000, 'daily prompt and completion tokens are summed')
check(dec23.requests === 100 && dec15.requests === 50, 'multiple pages aggregate into the right days')
check(result.days.filter((d) => d.requests === 0).length === 27, 'days without logs are present as zeros')

const empty = await dailyMod.fetchDailyUsage('t', {
  now,
  fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: { total: 0, items: [] } }) }),
})
check(empty.ok === true && empty.days.length === 30 && empty.matched === 0, 'an empty log yields 30 zero days')

const brokenFetch = async (url) => {
  const p = Number(new URL(String(url)).searchParams.get('p'))
  if (p > 1) return { ok: false, status: 500, json: async () => ({ success: false, message: 'down' }) }
  return { ok: true, status: 200, json: async () => ({ success: true, data: { total: 250, items: rows.slice(0, 100) } }) }
}
const broken = await dailyMod.fetchDailyUsage('t', { now, fetchImpl: brokenFetch })
check(broken.ok === false && broken.days.length === 0, 'a failed page returns an error instead of a misleading partial chart')

// --- chart and account detail rendering --------------------------------------
const locales = load('src/client/locales.ts')
const chartMod = load('src/client/components/KmtUsageChart.tsx')
const detailMod = load('src/client/components/KmtAccountDetail.tsx', { './KmtUsageChart': chartMod })
const React = realRequire('react')
const { renderToStaticMarkup } = realRequire('react-dom/server')
const t = (key, vars = {}) => String(locales.zh[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`))

const chartHtml = renderToStaticMarkup(React.createElement(chartMod.KmtUsageChart, { days: result.days, t }))
check((chartHtml.match(/<polyline/g) ?? []).length === 2, 'the chart draws two polylines (spend and tokens)')
check(chartHtml.includes('近 30 天用量') && chartHtml.includes('消费 ¥') && chartHtml.includes('Tokens'), 'the chart has a title and legend for both series')
check(chartHtml.includes('11-25') && chartHtml.includes('12-24'), 'the chart labels the first and last day')
check(chartHtml.includes('tabindex="0"') && chartHtml.includes('aria-label="2026-12-24'), 'each day is keyboard focusable with an accessible tooltip label')

const emptyChartHtml = renderToStaticMarkup(React.createElement(chartMod.KmtUsageChart, { days: [], t }))
check(emptyChartHtml.includes('近 30 天暂无消费记录') && !emptyChartHtml.includes('<polyline'), 'empty chart shows a note instead of a bogus flat line')

const snapshot = {
  balanceCny: 36.10, usedCny: 37.90, totalCny: 74, quota: 2617380, usedQuota: 2741224,
  todayUsedCny: 0.07, todayRequestCount: 5, requestCount: 1085, tokenExpiresAt: 0,
  fetchedAt: new Date(2026, 11, 24, 19, 0, 0).toISOString(), sessionValid: true,
}
const detailHtml = renderToStaticMarkup(React.createElement(detailMod.KmtAccountDetail, {
  view: { phase: 'ready' }, snapshot, fmt: (v) => `¥${Number(v).toFixed(2)}`, t,
  dailyUsage: { days: result.days, busy: false, error: undefined, refresh: async () => {} },
}))
check(detailHtml.includes('dshkmt-chart') && detailHtml.includes('¥6.90'), 'the account detail embeds the chart with real daily values')
const loadingHtml = renderToStaticMarkup(React.createElement(detailMod.KmtAccountDetail, {
  view: { phase: 'ready' }, snapshot, fmt: (v) => `¥${Number(v).toFixed(2)}`, t,
  dailyUsage: { days: undefined, busy: true, error: undefined, refresh: async () => {} },
}))
check(loadingHtml.includes('正在读取近 30 天用量'), 'a loading state shows a quiet note')
const errorHtml = renderToStaticMarkup(React.createElement(detailMod.KmtAccountDetail, {
  view: { phase: 'ready' }, snapshot, fmt: (v) => `¥${Number(v).toFixed(2)}`, t,
  dailyUsage: { days: undefined, busy: false, error: 'chart.error', refresh: async () => {} },
}))
check(errorHtml.includes('近 30 天用量暂时不可用'), 'an upstream failure shows a quiet note')

// --- wiring -------------------------------------------------------------------
const dock = fs.readFileSync('src/client/components/KmtComposerDock.tsx', 'utf8')
const settings = fs.readFileSync('src/client/components/KmtSettings.tsx', 'utf8')
const rpc = fs.readFileSync('src/shared/balance-rpc.ts', 'utf8')
const service = fs.readFileSync('src/host/balance-service.ts', 'utf8')
check(dock.includes("useDailyUsage(owned ? remote : undefined, open)") && dock.includes('dailyUsage={dailyUsage}'), 'the popover fetches the chart only while open and renders it')
check(settings.includes('useDailyUsage(remote, true)') && settings.includes('dailyUsage={dailyUsage}'), 'the settings page renders the same chart')
check(rpc.includes('getDailyUsage(): Promise<RemoteResult<DailyUsageResult>>') && rpc.includes("method: 'getDailyUsage'"), 'the Remote boundary exposes getDailyUsage')
check(service.includes('async getDailyUsage()') && service.includes('this.dailyCache = undefined'), 'the Host caches daily usage and clears it on refresh/logout')
check(Object.keys(locales.en).filter((k) => k.startsWith('chart.')).length === Object.keys(locales.zh).filter((k) => k.startsWith('chart.')).length, 'all chart copy has both English and Chinese')

console.log(failures.length === 0
  ? '\nverify:daily-usage — all checks passed'
  : `\nverify:daily-usage — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
