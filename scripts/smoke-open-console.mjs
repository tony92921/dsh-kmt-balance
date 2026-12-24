/**
 * Smoke test for the card's "open the console" action.
 *
 * It drives the real `openKuaimituConsole()` and then asserts, over CDP, that a
 * page on the Kuaimitu console exists — so it proves the action rather than the
 * return value. Because it launches a browser window, it is not part of the
 * automated verify runs.
 *
 * Point `KMT_CDP_PORT` at a debug instance started outside this script to
 * exercise the attach branch:
 *
 *   node scripts/smoke-open-console.mjs
 *
 * @module dsh-kmt-balance/scripts/smoke-open-console
 */

// Loaded from SOURCE: the bundle holds static imports of the pi-ai packages
// (required in production, absent from this checkout), and this smoke test only
// drives the console launcher.
import { loadModule } from './_loader.mjs'

const { openKuaimituConsole } = loadModule('src/host/login-recovery.ts', {
  './token-file': loadModule('src/host/token-file.ts'),
  './auth-recovery-policy': loadModule('src/host/auth-recovery-policy.ts'),
})

const BASE_PORT = Number(process.env.KMT_CDP_PORT) || 9222
const PORTS = Array.from({ length: 6 }, (_, i) => BASE_PORT + i)
const CONSOLE_FRAGMENT = '52pay.com/console'

/** Find the first port answering with an Edge debug server. */
async function findEdgePort() {
  for (const port of PORTS) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`)
      const body = await res.json()
      if (/Edg/i.test(body.Browser ?? '')) return { port, browser: body.Browser }
    } catch { /* keep probing */ }
  }
  return undefined
}

/** List page targets of one debug port. */
async function listPages(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`)
  const targets = await res.json()
  return targets.filter((target) => target.type === 'page')
}

const failures = []
/** Record one assertion. @param ok - whether it held. @param label - description. */
function check(ok, label) {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

const before = await findEdgePort()
if (before) console.log(`attached instance: ${before.browser} on port ${before.port}`)
else console.log('no debug instance running; the spawn branch will be used')

const opened = await openKuaimituConsole()
check(opened, 'openKuaimituConsole() reports a browser was reached')

// Wait for the console page to appear (spawned browsers need a moment).
const deadline = Date.now() + 25_000
let consolePage
let edge
while (Date.now() < deadline) {
  edge = await findEdgePort()
  if (edge) {
    const pages = await listPages(edge.port).catch(() => [])
    consolePage = pages.find((page) => (page.url ?? '').includes(CONSOLE_FRAGMENT))
    if (consolePage) break
  }
  await new Promise((resolve) => setTimeout(resolve, 1_000))
}

if (edge) {
  const pages = await listPages(edge.port).catch(() => [])
  for (const page of pages) console.log(`  tab: ${page.url}`)
}
check(consolePage !== undefined, `a browser shows ${CONSOLE_FRAGMENT}`)

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed:`)
  for (const failure of failures) console.error(` - ${failure}`)
  process.exit(1)
}
console.log('all checks passed')
