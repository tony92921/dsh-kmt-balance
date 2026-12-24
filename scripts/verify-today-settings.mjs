/**
 * Tests for today's upstream request count, the popover settings jump, and
 * the account-detail labels.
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

// --- today's upstream stats -------------------------------------------------
const statsMod = load('src/host/today-stats.ts')
const now = new Date(2026, 11, 24, 18, 58, 30)
const expectedStart = Math.floor(new Date(2026, 11, 24, 0, 0, 0, 0).getTime() / 1000)
const expectedEnd = Math.floor(now.getTime() / 1000)
const calls = []
const fakeFetch = async (url, init) => {
  calls.push({ url: String(url), init })
  if (String(url).includes('/api/log/self/stat?')) {
    return { json: async () => ({ success: true, data: { quota: 5371, rpm: 0, tpm: 0 } }) }
  }
  return { json: async () => ({ success: true, data: { page: 1, page_size: 1, total: 5, items: [] } }) }
}
const today = await statsMod.fetchTodayStats('test-token', { fetchImpl: fakeFetch, now })
const statCall = calls.find((call) => call.url.includes('/api/log/self/stat?'))
const countCall = calls.find((call) => call.url.includes('/api/log/self?'))
check(calls.length === 2, 'today stats queries the stat and consumption-log endpoints once each')
check(statCall?.url === `https://api.52pay.com/api/log/self/stat?start_timestamp=${expectedStart}&end_timestamp=${expectedEnd}`, 'the quota request uses local midnight to now')
check(countCall?.url === `https://api.52pay.com/api/log/self?p=1&page_size=1&type=2&start_timestamp=${expectedStart}&end_timestamp=${expectedEnd}`, 'the count request filters type=2 consumption logs for today')
check(statCall?.init?.headers?.Authorization === 'Bearer test-token' && countCall?.init?.headers?.Authorization === 'Bearer test-token', 'both requests carry the dashboard bearer token')
check(statCall?.init?.signal !== undefined && countCall?.init?.signal !== undefined, 'both requests have an abort timeout')
check(today.quota === 5371 && today.requestCount === 5, 'quota and today request count are read from the upstream responses')

const quotaDown = await statsMod.fetchTodayStats('t', {
  now,
  fetchImpl: async (url) => String(url).includes('/stat?')
    ? { json: async () => ({ success: false, message: 'down' }) }
    : { json: async () => ({ success: true, data: { total: 9 } }) },
})
check(quotaDown.quota === undefined && quotaDown.requestCount === 9, 'a quota outage does not discard today request count')
const countDown = await statsMod.fetchTodayStats('t', {
  now,
  fetchImpl: async (url) => String(url).includes('/stat?')
    ? { json: async () => ({ success: true, data: { quota: 12 } }) }
    : { json: async () => ({ success: true, data: { total: -1 } }) },
})
check(countDown.quota === 12 && countDown.requestCount === undefined, 'an invalid or unavailable count degrades to undefined')
const bothDown = await statsMod.fetchTodayStats('t', {
  now,
  fetchImpl: async () => { throw new Error('offline') },
})
check(bothDown.quota === undefined && bothDown.requestCount === undefined, 'network failures leave both fields unavailable')

// --- account detail copy ----------------------------------------------------
const locales = load('src/client/locales.ts')
const accountDetail = load('src/client/components/KmtAccountDetail.tsx', {
  './KmtUsageChart': { KmtUsageChart: () => null },
})
const React = realRequire('react')
const { renderToStaticMarkup } = realRequire('react-dom/server')
const dict = locales.zh
const t = (key, vars = {}) => String(dict[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`))
const snapshot = {
  balanceCny: 36.12,
  usedCny: 37.88,
  totalCny: 74,
  quota: 2617380,
  usedQuota: 2741224,
  todayUsedCny: 0.05,
  todayRequestCount: 5,
  requestCount: 1082,
  tokenExpiresAt: 0,
  fetchedAt: new Date(2026, 11, 24, 14, 4, 51).toISOString(),
  sessionValid: true,
}
const html = renderToStaticMarkup(React.createElement(accountDetail.KmtAccountDetail, {
  view: { phase: 'ready' },
  snapshot,
  fmt: (value) => `¥${Number(value).toFixed(2)}`,
  t,
}))
check(html.includes('今日请求') && html.includes('>5<'), 'the account detail shows today request count from upstream')
check(!html.includes('请求次数') && !html.includes('>1082<'), 'the cumulative account request count is no longer shown in this row')
check(locales.en['detail.requests'] === "Today's requests" && locales.en['row.requests'] === "Today's requests", 'English copy says Today\'s requests')
const withoutCount = renderToStaticMarkup(React.createElement(accountDetail.KmtAccountDetail, {
  view: { phase: 'ready' },
  snapshot: { ...snapshot, todayRequestCount: undefined },
  fmt: (value) => `¥${Number(value).toFixed(2)}`,
  t,
}))
check(withoutCount.includes('今日请求') && withoutCount.includes('>—<'), 'a missing upstream count renders an em dash instead of the cumulative count')

// --- popover settings jump --------------------------------------------------
const jump = load('src/client/settings-jump.ts')
let openedId
let entriesKey
const slots = {
  entries(key) {
    entriesKey = key
    return [{ store: { create: () => ({ actions: { openSection: (id) => { openedId = id } } }) } }]
  },
}
check(
  jump.openSettingsSection({ label: () => '快米兔', get: (name) => name === 'slots' ? slots : undefined }) === true
    && entriesKey === 'sidebar.settings'
    && openedId === 'dsh-kmt-balance',
  'the primary route opens Settings on this plugin section through the shell store seat',
)

const clicks = []
let panelMounted = false
const rowButton = { textContent: ' 快米兔 ', click: () => { clicks.push('row') } }
const otherButton = { textContent: 'Models', click: () => { clicks.push('wrong') } }
const panel = { querySelectorAll: (selector) => selector === 'button' ? [otherButton, rowButton] : [] }
const trigger = {
  getAttribute: () => 'false',
  click: () => { panelMounted = true; clicks.push('trigger') },
}
const expandedTrigger = { getAttribute: () => 'true', click: () => { clicks.push('expanded') } }
const doc = {
  querySelector: (selector) => selector === '[data-shortcut-modal="settings"]' && panelMounted ? panel : null,
  querySelectorAll: (selector) => selector === 'button[aria-haspopup="dialog"][aria-expanded]' ? [expandedTrigger, trigger] : [],
}
let scheduled = 0
const fallbackOpened = jump.openSettingsSection({
  label: () => '快米兔',
  get: () => undefined,
  doc,
  schedule: (run) => { scheduled += 1; run() },
})
check(fallbackOpened === true && scheduled === 5, 'the DOM fallback opens the Settings dialog and schedules nav-row retries')
check(clicks.join(',') === 'trigger,row', 'the fallback clicks the settings trigger then the matching 快米兔 row only')

let gaveUp = 0
const bare = { querySelector: () => null, querySelectorAll: () => [] }
const impossible = jump.openSettingsSection({
  label: () => '快米兔',
  get: () => undefined,
  doc: bare,
  schedule: (run) => run(),
  onGiveUp: () => { gaveUp += 1 },
})
check(impossible === false && gaveUp === 1, 'no settings route calls onGiveUp exactly once and reports failure')

const dockSource = fs.readFileSync('src/client/components/KmtComposerDock.tsx', 'utf8')
const styles = fs.readFileSync('src/client/styles.ts', 'utf8')
const indexSource = fs.readFileSync('src/client/index.ts', 'utf8')
check(
  dockSource.includes('IconSettingsOutlineRegular') && dockSource.includes('dshkmt-dock-panel-settings')
    && dockSource.includes('onClick={jumpToSettings}') && dockSource.includes("t('dock.openSettings')"),
  'the popover header renders the gear Settings pill wired to the jump',
)
check(dockSource.includes('setOpen(false)') && dockSource.includes("t('dock.openSettingsFailed')"), 'a successful jump closes the popover and a failed one shows an inline error')
check(styles.includes('.dshkmt-dock-panel-settings') && styles.includes('.dshkmt-dock-panel-actions'), 'the gear pill and header action group have dedicated styles')
check(indexSource.includes("sectionId: 'dsh-kmt-balance'") && indexSource.includes('openBundle(\'dsh-kmt-balance\')'), 'the injected settings opener targets this plugin section with plugin-manager fallback')

console.log(failures.length === 0
  ? '\nverify:today-settings — all checks passed'
  : `\nverify:today-settings — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
