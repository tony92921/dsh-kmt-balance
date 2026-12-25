/**
 * Manual session smoke test — no DSH required.
 *
 * Exercises exactly what the Host plugin does, in order:
 *   1. `POST /api/user/auth/refresh` with the stored refresh cookie, which
 *      rotates the cookie (the old one is invalidated server-side, so the new
 *      value is written back to the token file);
 *   2. `GET /api/user/self` for the raw quota;
 *   3. `GET /api/log/self/stat` for today's consumption.
 *
 * Useful after a log to answer "is the stored session still good, or does the
 * card need a fresh browser login?".
 *
 * Side effect: step 1 rotates the credential, and the rotated cookie plus the
 * fresh access token are persisted. That is the same thing the plugin does on
 * every silent renewal, so it is safe while DSH is running.
 *
 * Usage: `node scripts/smoke-session.mjs [token-file]`
 *
 * @module dsh-kmt-connect/scripts/smoke-session
 */

import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

/** Token file candidates, in the same order as the Host's `resolveTokenFile`. */
function resolveTokenFile() {
  const explicit = process.argv[2]
  if (explicit) return explicit
  const candidates = [
    process.env.KMT_TOKEN_FILE,
    process.env.DSH_HOME === undefined ? undefined : path.join(process.env.DSH_HOME, 'kmt-token.json'),
    path.join(os.homedir(), '.dsh', 'kmt-token.json'),
    path.join(process.cwd(), 'kmt-token.json'),
  ].filter((candidate) => typeof candidate === 'string')
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[candidates.length - 1]
}

/** Shorten a secret so it can be printed for identification only. */
const brief = (value) => (typeof value === 'string' && value.length > 12 ? `${value.slice(0, 8)}…${value.slice(-4)}` : '(none)')

/** Display CNY for raw quota units, with the console's station parameters. */
const cny = (units) => Number((Number(units ?? 0) / 500000 * 6.9).toFixed(2))

const API_BASE = 'https://api.52pay.com'
const file = resolveTokenFile()
console.log(`token file: ${file}`)
if (!existsSync(file)) {
  console.error('no token file — sign in through the sidebar card first (or pass a path)')
  process.exit(1)
}

const token = JSON.parse(await readFile(file, 'utf8'))
console.log(`stored cookie: ${brief(token.refresh_cookie)}`)

// 1. Silent renewal through the refresh cookie.
const refreshed = await fetch(`${API_BASE}/api/user/auth/refresh`, {
  method: 'POST',
  headers: { Cookie: `new_api_refresh=${token.refresh_cookie}`, Accept: 'application/json' },
  signal: AbortSignal.timeout(15_000),
})
const refreshBody = await refreshed.json().catch(() => ({}))
if (refreshBody?.data?.access_token) token.access_token = refreshBody.data.access_token
const expiresAt = refreshBody?.data?.access_expires_at ?? refreshBody?.data?.expires_at
if (expiresAt !== undefined) {
  token.expires_at = expiresAt
  token.access_expires_at = expiresAt
}
if (refreshBody?.data?.user !== undefined) token.user = refreshBody.data.user

const rotated = /new_api_refresh=([^;]+)/.exec(refreshed.headers.get('set-cookie') ?? '')?.[1]
if (rotated !== undefined) token.refresh_cookie = rotated
await writeFile(file, `${JSON.stringify(token, null, 2)}\n`, 'utf8')

console.log(`\nPOST /api/user/auth/refresh -> HTTP ${refreshed.status} success=${refreshBody?.success === true}`)
console.log(`  message:        ${String(refreshBody?.message ?? '').slice(0, 120) || '(none)'}`)
console.log(`  access token:   ${refreshBody?.data?.access_token ? 'renewed' : 'unchanged'}`)
console.log(`  cookie rotation: ${rotated === undefined ? 'none (stored cookie kept)' : `${brief(token.refresh_cookie)} saved back`}`)

// 2. Balance.
const self = await fetch(`${API_BASE}/api/user/self`, {
  headers: { Authorization: `Bearer ${token.access_token}` },
  signal: AbortSignal.timeout(15_000),
})
const selfBody = await self.json().catch(() => ({}))
console.log(`\nGET  /api/user/self -> HTTP ${self.status} success=${selfBody?.success === true}`)
console.log(`  剩余 ¥${cny(selfBody?.data?.quota)}   已用 ¥${cny(selfBody?.data?.used_quota)}   请求数 ${selfBody?.data?.request_count ?? '—'}`)

// 3. Today's consumption (local midnight → now).
const now = Math.floor(Date.now() / 1000)
const startOfDay = Math.floor(new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime() / 1000)
const stat = await fetch(`${API_BASE}/api/log/self/stat?start_timestamp=${startOfDay}&end_timestamp=${now}`, {
  headers: { Authorization: `Bearer ${token.access_token}` },
  signal: AbortSignal.timeout(15_000),
})
const statBody = await stat.json().catch(() => ({}))
console.log(`\nGET  /api/log/self/stat -> HTTP ${stat.status} success=${statBody?.success === true}`)
console.log(`  今日已用 ¥${cny(statBody?.data?.quota)}${statBody?.success === true ? '' : '  (stats outage degrades to ¥0.00 in the card)'}`)

const healthy = refreshBody?.success === true && selfBody?.success === true
console.log(`\n${healthy ? 'session healthy' : 'session needs a browser login (click 刷新 in the card)'}`)
process.exit(healthy ? 0 : 1)
