/**
 * Download and verify the Cua Driver Windows release asset.
 *
 * Node's own TLS stack is used because this machine's PowerShell/schannel path
 * fails against GitHub (SEC_E_NO_CREDENTIALS), while Node succeeds. When Clash
 * is up, CONNECT-tunnelling through its mixed port also works, so the script
 * accepts an optional proxy and reports which path it used.
 *
 * Usage: node scripts/fetch-cua-driver.mjs [--proxy http://127.0.0.1:7897]
 */

import { mkdir, writeFile, readdir, stat } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'

const args = process.argv.slice(2)
const proxyArg = args.includes('--proxy') ? args[args.indexOf('--proxy') + 1] : undefined
const OUT_DIR = process.env.CUA_DL_DIR ?? 'D:\\AI\\DeepSeek Harness\\.cua-download'

// Proxy must be configured before any request is issued. Node 24 honours
// NODE_USE_ENV_PROXY + HTTPS_PROXY natively for global fetch.
if (proxyArg !== undefined) {
  process.env.NODE_USE_ENV_PROXY = '1'
  process.env.HTTPS_PROXY = proxyArg
  process.env.HTTP_PROXY = proxyArg
  process.env.https_proxy = proxyArg
  process.env.http_proxy = proxyArg
}

// 0.4.1 win32-x64 asset, confirmed present in the release listing.
const RELEASE = 'https://github.com/trycua/cua/releases/download/cua-sdk-v0.4.1'
const ASSET = 'trycua-cua-win32-x64-msvc-0.4.1.tgz'

/**
 * fetch wrapper with a longer timeout; the proxy (when configured above) is
 * applied by Node's built-in env-proxy support, so no dispatcher is needed.
 * @param {string} url - Absolute URL to retrieve.
 * @returns {Promise<Response>}
 */
async function get(url) {
  return fetch(url, { headers: { 'User-Agent': 'node' }, signal: AbortSignal.timeout(120_000) })
}

await mkdir(OUT_DIR, { recursive: true })

// 1. Resolve the asset's expected size + sha256 from checksums.txt.
console.log('fetching checksums.txt ...')
const sumsRes = await get(`${RELEASE}/checksums.txt`)
if (!sumsRes.ok) throw new Error(`checksums.txt -> HTTP ${sumsRes.status}`)
const sums = await sumsRes.text()
console.log(`  via ${proxyArg ?? 'direct connection'}`)
const line = sums.split(/\r?\n/).find((l) => l.includes(ASSET))
console.log(`  checksum line: ${line ?? '(not found)'}`)

const dest = path.join(OUT_DIR, ASSET)
console.log(`\ndownloading ${ASSET} ...`)
const res = await get(`${RELEASE}/${ASSET}`)
if (!res.ok) throw new Error(`${ASSET} -> HTTP ${res.status}`)
const total = Number(res.headers.get('content-length') ?? 0)
console.log(`  content-length: ${(total / 1048576).toFixed(1)} MB`)

// Stream to disk, reporting progress so a stalled transfer is visible.
let seen = 0
let lastPrint = 0
const body = Readable.fromWeb(res.body)
body.on('data', (chunk) => {
  seen += chunk.length
  const now = Date.now()
  if (now - lastPrint > 3000) {
    lastPrint = now
    const pct = total > 0 ? ((seen / total) * 100).toFixed(1) : '?'
    console.log(`  ${(seen / 1048576).toFixed(1)} MB (${pct}%)`)
  }
})
await pipeline(body, createWriteStream(dest))

const info = await stat(dest)
console.log(`\nsaved: ${dest}`)
console.log(`size : ${(info.size / 1048576).toFixed(1)} MB`)

// 2. Verify sha256 against the published checksum.
const { createHash } = await import('node:crypto')
const { readFile } = await import('node:fs/promises')
const buf = await readFile(dest)
const actual = createHash('sha256').update(buf).digest('hex')
const expected = line?.trim().split(/\s+/)[0]
console.log(`\nsha256 expected: ${expected ?? '(none published)'}`)
console.log(`sha256 actual  : ${actual}`)
console.log(expected === undefined ? '=> no published checksum to compare' : (actual === expected ? '=> MATCH' : '=> MISMATCH (do not install)'))
