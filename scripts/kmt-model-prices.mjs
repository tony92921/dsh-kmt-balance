/**
 * Print the exact Kuaimitu unit prices for the models this profile routes.
 *
 * Reads the model list from the live profile patch (single source of truth) so
 * the table can never drift from what `llm-pi-ai` actually exposes, then maps
 * each id onto the station's `/api/pricing` payload.
 *
 * Price derivation (validated against the station's own advertised price):
 *   CNY per 1M tokens = model_ratio * 1e6 / quota_per_unit * price * groupRatio
 * Peak/off-peak: only the DeepSeek entries carry a `billing_expr`; everything
 * else is flat. Peak = off-peak x 2 on weekdays 09-12 / 14-18 Beijing time.
 *
 * Usage: node scripts/kmt-model-prices.mjs [profilePatchPath]
 */

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const PATCH = process.argv[2] ?? path.join(homedir(), '.dsh', 'profiles', 'desktop', 'cordis.patch.yml')
const TOKEN_FILE = path.join(homedir(), '.dsh', 'kmt-token.json')
const API = 'https://api.52pay.com'

/** Read the model ids routed through the kuaimitu provider. */
function routedModels() {
  const text = readFileSync(PATCH, 'utf8')
  const lines = text.split(/\r?\n/)
  const ids = []
  let inModels = false
  let modelsIndent = -1
  for (const line of lines) {
    const indent = (line.match(/^(\s*)/) ?? ['', ''])[1].length
    if (/^\s*models:\s*$/.test(line)) { inModels = true; modelsIndent = indent; continue }
    if (inModels && line.trim() !== '' && indent <= modelsIndent) inModels = false
    if (!inModels) continue
    const m = /^\s*-\s*id:\s*(\S+)\s*$/.exec(line)
    if (m !== null) ids.push(m[1])
  }
  return ids
}

const token = JSON.parse(readFileSync(TOKEN_FILE, 'utf8'))
const auth = { Authorization: `Bearer ${token.access_token}` }
const get = async (p) => {
  const res = await fetch(API + p, { headers: auth, signal: AbortSignal.timeout(20_000) })
  return { status: res.status, body: await res.json().catch(() => ({})) }
}

const status = await get('/api/status')
if (status.status === 401) {
  console.error('access token expired — run: node scripts/smoke-session.mjs (it refreshes and writes back)')
  process.exit(1)
}
const st = status.body?.data ?? {}
const PER_UNIT = Number(st.quota_per_unit ?? 500000)
const PRICE = Number(st.price ?? 6.9)

const pricing = await get('/api/pricing')
const rows = pricing.body?.data ?? []
const groups = await get('/api/user/self/groups')
const gr = groups.body?.data ?? {}

const unit = 1e6 / PER_UNIT * PRICE
const groupOf = (row) => {
  const cand = (row.enable_groups ?? []).map((n) => gr[n]?.ratio).filter((v) => typeof v === 'number')
  return cand.length > 0 ? Math.min(...cand) : 1
}
const r2 = (n) => Number(n.toFixed(2))
const r3 = (n) => Number(n.toFixed(3))

const ids = routedModels()
if (ids.length === 0) {
  console.error(`no models ids found in ${PATCH}`)
  process.exit(1)
}

console.log(`station: quota_per_unit=${PER_UNIT} price=${PRICE} CNY  (1M tokens = ${unit.toFixed(4)} CNY per ratio unit)`)
console.log(`routed models: ${ids.join(', ')}\n`)

const out = []
for (const id of ids) {
  const row = rows.find((r) => r.model_name === id)
  if (row === undefined) { console.log(`${id.padEnd(22)} NOT FOUND in /api/pricing`); continue }
  const g = groupOf(row)
  const base = row.model_ratio * unit * g
  const completion = row.completion_ratio ?? 1
  const cache = (row.cache_ratio ?? 0) * row.model_ratio * unit * g
  const tiered = typeof row.billing_expr === 'string' && row.billing_expr.includes('tier(')
  out.push({
    id,
    group: g,
    inputOff: r2(base),
    outputOff: r2(base * completion),
    cacheOff: r3(cache),
    inputPeak: r2(base * 2),
    outputPeak: r2(base * completion * 2),
    cachePeak: r3(cache * 2),
    tiered,
    tags: row.tags ?? '',
  })
}

console.log('id'.padEnd(22) + '分组  标准价(峰) 输入/缓存/输出'.padEnd(34) + '低谷价(闲) 输入/缓存/输出')
for (const m of out) {
  const peak = `${m.inputPeak} / ${m.cachePeak} / ${m.outputPeak}`
  const off = m.tiered ? `${m.inputOff} / ${m.cacheOff} / ${m.outputOff}` : '(平档 — 留空)'
  console.log(`${m.id.padEnd(22)}${String(m.group).padEnd(6)}${peak.padEnd(34)}${off}`)
}

console.log('\n--- 填表用（模型 / 来源 / 标准价 / 低谷价）---')
console.log(`来源统一填: ${API}`)
for (const m of out) {
  console.log(`${m.id}`)
  console.log(`  标准价: 输入 ${m.inputPeak}  缓存 ${m.cachePeak}  输出 ${m.outputPeak}`)
  console.log(`  低谷价: ${m.tiered ? `输入 ${m.inputOff}  缓存 ${m.cacheOff}  输出 ${m.outputOff}` : '留空（该模型为平档）'}`)
}
