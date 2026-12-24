/**
 * Refresh the Kuaimitu dashboard session in the token file.
 *
 * The access token lives about half an hour; the refresh cookie is what makes a
 * new one without a browser. A rotated cookie is written back, because the
 * station invalidates the old one on every refresh.
 *
 * Usage: node scripts/refresh-token.mjs
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const API = 'https://api.52pay.com'
const tokenPath = join(homedir(), '.dsh', 'kmt-token.json')
const token = JSON.parse(readFileSync(tokenPath, 'utf8'))

const probe = await fetch(`${API}/api/user/self`, {
  headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json' },
})
console.log('current access token:', probe.status === 200 ? 'valid' : `rejected (HTTP ${String(probe.status)})`)
if (probe.status === 200) process.exit(0)

const res = await fetch(`${API}/api/user/auth/refresh`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Cookie: `new_api_refresh=${token.refresh_cookie}` },
})
const rotated = /new_api_refresh=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')?.[1]
const body = await res.json().catch(() => undefined)
if (body?.success !== true) {
  console.error(`refresh failed (HTTP ${String(res.status)}): ${body?.message ?? 'no body'}`)
  process.exit(1)
}
token.access_token = body.data?.access_token ?? token.access_token
token.expires_at = body.data?.access_expires_at ?? body.data?.expires_at ?? token.expires_at
if (rotated) token.refresh_cookie = rotated
writeFileSync(tokenPath, JSON.stringify(token, null, 2))
console.log(`refreshed; new token length ${String(token.access_token.length)}; cookie rotated: ${String(rotated !== undefined)}`)
