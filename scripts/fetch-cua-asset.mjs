/**
 * Download a GitHub release asset with HTTP Range resume.
 *
 * WHY: this network path drops large transfers part-way (observed: stalls
 * around 21 MB of a 26 MB asset). Restarting from scratch each time never
 * finishes, so the script resumes using `Range: bytes=<have>-` and verifies the
 * final SHA-256 against the value published by the release.
 *
 * Usage: node scripts/fetch-cua-asset.mjs <assetId> <outFile> [expectedSha256]
 *        node scripts/fetch-cua-asset.mjs --proxy http://127.0.0.1:7897 <assetId> <out> [sha]
 */

import { createWriteStream } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'

const argv = process.argv.slice(2)
const proxyArg = argv.includes('--proxy') ? argv[argv.indexOf('--proxy') + 1] : undefined
const rest = argv.filter((a) => a !== '--proxy' && a !== proxyArg)
if (proxyArg !== undefined) {
  process.env.NODE_USE_ENV_PROXY = '1'
  process.env.HTTPS_PROXY = proxyArg
  process.env.HTTP_PROXY = proxyArg
  process.env.https_proxy = proxyArg
  process.env.http_proxy = proxyArg
}

const [assetId, outFile, expected] = rest
if (assetId === undefined || outFile === undefined) {
  console.log('usage: node scripts/fetch-cua-asset.mjs [--proxy url] <assetId> <outFile> [expectedSha256]')
  process.exit(1)
}

const have = async () => {
  try { return (await stat(outFile)).size } catch { return 0 }
}

/** One resumable attempt; returns bytes written this pass. */
async function attempt() {
  const start = await have()
  const res = await fetch(`https://api.github.com/repos/trycua/cua/releases/assets/${assetId}`, {
    headers: {
      'User-Agent': 'node',
      Accept: 'application/octet-stream',
      ...(start > 0 ? { Range: `bytes=${start}-` } : {}),
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(60_000),
  })
  if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`)
  const handle = await open(outFile, start > 0 ? 'r+' : 'w')
  const stream = handle.createWriteStream({ start })
  let got = 0
  const t0 = Date.now()
  const src = Readable.fromWeb(res.body)
  src.on('data', (c) => { got += c.length })
  await pipeline(src, stream)
  await handle.close()
  return { got, ms: Date.now() - t0 }
}

let total = await have()
console.log(`start: ${(total / 1048576).toFixed(1)} MB already present`)

// Retry/resume until no progress is made or the file stops growing.
for (let i = 0; i < 15; i += 1) {
  const before = await have()
  try {
    const { got, ms } = await attempt()
    const after = await have()
    console.log(`  pass ${i + 1}: +${(got / 1048576).toFixed(1)} MB in ${(ms / 1000).toFixed(1)}s -> total ${(after / 1048576).toFixed(1)} MB`)
    if (after === before) { console.log('  no progress; stopping'); break }
    total = after
  } catch (e) {
    const after = await have()
    console.log(`  pass ${i + 1}: interrupted (${e.message}) at ${(after / 1048576).toFixed(1)} MB; resuming`)
    if (after === before) {
      console.log('  no progress during interrupted pass; stopping')
      break
    }
    total = after
  }
}

const finalSize = await have()
console.log(`\nfinal size: ${(finalSize / 1048576).toFixed(1)} MB`)

if (expected !== undefined) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(outFile)) hash.update(chunk)
  const actual = hash.digest('hex')
  console.log(`expected sha256: ${expected}`)
  console.log(`actual   sha256: ${actual}`)
  console.log(actual === expected ? '=> MATCH' : '=> MISMATCH (incomplete or corrupt)')
}
