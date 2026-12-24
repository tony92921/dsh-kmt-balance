/**
 * Verifies the "open the console" action against a stub CDP endpoint.
 *
 * Why a stub: the confined DSH sandbox cannot run Edge at all (the spawned
 * process dies before writing its profile or binding a port), so the browser
 * itself cannot be observed here. This test instead stands up a minimal
 * Edge-shaped debug endpoint and drives the real `openKuaimituConsole()`, which
 * proves the parts that belong to this plugin:
 *
 *   - the debug-port probe range and the `Edg` browser-string check;
 *   - that the console URL is the one handed to the browser;
 *   - that an existing instance is reused with `PUT /json/new` (a tab) rather
 *     than spawning a second profile.
 *
 * Usage: `node scripts/verify-open-console-attach.mjs`
 *
 * @module dsh-kmt-balance/scripts/verify-open-console-attach
 */

import http from 'node:http'

const failures = []
/** Record one assertion. @param ok - whether it held. @param label - description. */
function check(ok, label) {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

// The plugin probes KMT_CDP_PORT..+5; park the stub on the first port.
const PORT = 9240
process.env.KMT_CDP_PORT = String(PORT)

const newTabRequests = []
const server = http.createServer((req, res) => {
  const url = req.url ?? ''
  if (url === '/json/version') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ Browser: 'Edg/154.0.4258.62', webSocketDebuggerUrl: `ws://127.0.0.1:${PORT}/devtools/browser/stub` }))
    return
  }
  if (url.startsWith('/json/new')) {
    newTabRequests.push({ method: req.method, url })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{}')
    return
  }
  res.writeHead(404)
  res.end()
})

await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve))
console.log(`stub CDP endpoint on 127.0.0.1:${PORT}`)

try {
  // Loaded from SOURCE: the Host bundle holds static imports of the pi-ai
  // packages (required in production, absent from this checkout).
  const { loadModule } = await import('./_loader.mjs')
  const { openKuaimituConsole } = loadModule('src/host/login-recovery.ts', {
    './token-file': loadModule('src/host/token-file.ts'),
  })

  console.log('open console (attach branch)')
  const opened = await openKuaimituConsole()
  check(opened, 'reports the browser was reached')
  check(newTabRequests.length === 1, `issued exactly one new-tab request (${newTabRequests.length})`)
  const request = newTabRequests[0]
  check(request?.method === 'PUT', `used PUT /json/new (${String(request?.method)})`)
  const target = decodeURIComponent(request?.url ?? '')
  check(target.includes('https://api.52pay.com/console'), `opened the console URL (${target})`)
} finally {
  await new Promise((resolve) => server.close(resolve))
}

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed:`)
  for (const failure of failures) console.error(` - ${failure}`)
  process.exit(1)
}
console.log('all checks passed')
