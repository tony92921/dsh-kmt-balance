/**
 * Unit tests for the Host's key catalog.
 *
 * The station is stubbed, so this exercises the rules that must hold no matter
 * what the network does:
 *
 *  - the browser only ever receives the masked preview;
 *  - a selection is persisted and filtered against the live key list;
 *  - a key deleted on the station cannot linger in the saved choice;
 *  - a failed station call reports a reason instead of throwing.
 *
 * Usage: node scripts/verify-key-service.mjs
 */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as nodePath from 'node:path'
import os from 'node:os'
import path from 'node:path'
import ts from 'typescript'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

// --- load the TypeScript module under test --------------------------------
const source = fs.readFileSync('src/host/key-service.ts', 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const tokenStub = {
  loadToken: (file) => JSON.parse(fs.readFileSync(file, 'utf8')),
  resolveTokenFile: () => path.join(os.tmpdir(), 'kmt-keys-test', 'kmt-token.json'),
  saveToken: (file, value) => fs.writeFileSync(file, JSON.stringify(value)),
}
const moduleExports = {}
new Function('require', 'exports', 'module', compiled)(
  (id) => {
    if (id === './token-file') return tokenStub
    if (id === 'node:fs') return fs
    if (id === 'node:path') return nodePath
    throw new Error(`unexpected import ${id}`)
  },
  moduleExports,
  { exports: moduleExports },
)
const { KeyService, fileSelectionStore } = moduleExports

// --- fixture: a token file and a stubbed station --------------------------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmt-keys-'))
const tokenFile = path.join(dir, 'kmt-token.json')
fs.writeFileSync(tokenFile, JSON.stringify({
  access_token: 'test-token',
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_cookie: 'cookie',
}))

const station = {
  items: [
    { id: 1, name: 'qianwen', key: 'ABCD**********WXYZ', status: 1, model_limits: 'qwen3.8-flash', model_limits_enabled: true, remain_quota: 100, used_quota: 20, expired_time: -1 },
    { id: 2, name: 'DSH-ALL', key: 'EFGH**********IJKL', status: 1, model_limits: 'a,b', model_limits_enabled: true, remain_quota: -103140, used_quota: 2741224, unlimited_quota: true, expired_time: -1 },
    { id: 3, name: 'disabled-key', key: 'MNOP**********QRST', status: 2, model_limits: '', model_limits_enabled: false, remain_quota: 0, used_quota: 0, expired_time: -1 },
  ],
  fail: false,
  secret: 'sk-the-real-secret-value-0123456789abcdefghij',
  calls: [],
}

globalThis.fetch = async (url, init = {}) => {
  station.calls.push({ url: String(url), method: init.method ?? 'GET' })
  if (station.fail) {
    return { status: 500, json: async () => ({ success: false, message: 'station exploded' }), headers: new Map() }
  }
  const text = String(url)
  if (text.endsWith('/key')) {
    return { status: 200, json: async () => ({ success: true, data: { key: station.secret } }), headers: new Map() }
  }
  return {
    status: 200,
    json: async () => ({ success: true, data: { items: station.items.map((item) => ({ ...item })) } }),
    headers: new Map(),
  }
}

// A previous run leaves kmt-keys.json behind; start from nothing.
fs.rmSync(tokenFile.replace(/[^\\/]+$/, 'kmt-keys.json'), { force: true })
const store = fileSelectionStore(tokenFile)
const service = new KeyService({ tokenFile, store })

// --- list: masked previews only ------------------------------------------
let listed = await service.list()
check(listed.ok, 'list() succeeds against a healthy station')
check(listed.keys.length === 3, `list() returns ${listed.keys.length} keys`)
check(
  listed.keys.every((key) => /\*{3,}/.test(key.masked)),
  'every listed key carries a masked preview',
)
check(
  !JSON.stringify(listed).includes(station.secret),
  'the list payload never contains a secret value',
)
check(
  listed.keys.find((key) => key.id === 1)?.models.join(',') === 'qwen3.8-flash',
  'model_limits is split into the model list',
)
check(
  listed.keys.find((key) => key.id === 1)?.enabled === false,
  'a key starts disabled before any selection',
)
check(
  listed.keys.find((key) => key.id === 1)?.unlimitedQuota === false,
  'a normal key is not marked unlimited',
)
check(
  listed.keys.find((key) => key.id === 2)?.unlimitedQuota === true,
  'unlimited_quota is carried to the view alongside its used quota',
)
check(
  listed.keys.find((key) => key.id === 2)?.usedQuota === 2741224,
  'the unlimited key still reports the raw used_quota for the UI',
)

// --- select: persists and reflects back ----------------------------------
let selected = await service.select([1, 2])
check(selected.ok, 'select() succeeds')
check(
  selected.keys.filter((key) => key.enabled).map((key) => key.id).join(',') === '1,2',
  'the returned list reflects the saved selection',
)
check(
  [...store.read()].sort().join(',') === '1,2',
  'the selection is persisted to disk',
)

// --- select: a station-side deletion is dropped from the saved choice ----
station.items = station.items.filter((item) => item.id !== 2)
selected = await service.select([1, 2])
check(
  selected.keys.filter((key) => key.enabled).map((key) => key.id).join(',') === '1',
  'a key the station deleted is dropped from the saved selection',
)
station.items.push({ id: 2, name: 'DSH-ALL', key: 'EFGH**********IJKL', status: 1, model_limits: 'a,b', model_limits_enabled: true, remain_quota: -103140, used_quota: 2741224, unlimited_quota: true, expired_time: -1 })

// --- materialize: writes through the supplied sink -----------------------
let written
const materialized = await service.materialize(1, 'KUAIMITU_QIANWEN_API_KEY', async (ref, value) => { written = { ref, value } })
check(materialized.ok, 'materialize() succeeds')
check(written?.ref === 'KUAIMITU_QIANWEN_API_KEY', 'materialize() writes under the ref it was given')
check(written?.value === station.secret, 'materialize() retrieves the full value from the station')
check(
  station.calls.some((call) => call.method === 'POST' && call.url.endsWith('/api/token/1/key')),
  'materialize() uses the reveal endpoint',
)

// --- station failure is reported, never thrown ---------------------------
station.fail = true
listed = await service.list()
check(listed.ok === false, 'a station failure reports ok:false')
check(typeof listed.error === 'string' && listed.error.length > 0, 'a station failure carries a reason')
station.fail = false

// --- the offline snapshot survives a restart ------------------------------
//
// The access token lives 15 minutes, so a restart almost always finds it
// expired and `list()` fails. Before the snapshot existed that left the model
// picker empty until the settings page happened to retry the listing — the
// "I must re-pick a model" symptom. These checks pin the fallback.
{
  // A fresh service over the same store: what a restart looks like.
  const restarted = new KeyService({ tokenFile, store })
  const offline = restarted.offlineKeys()
  // Two, not three: the third fixture key advertises no models at all, and a
  // key that serves nothing cannot contribute a route. Storing it would only
  // add entries the catalog builder immediately discards.
  check(offline.length === 2, `offlineKeys() serves the stored catalog (${offline.length} keys)`)
  check(
    offline.every((key) => key.models.length > 0),
    'only keys that actually serve a model are stored',
  )
  check(
    offline.find((key) => key.id === 1)?.models.join(',') === 'qwen3.8-flash',
    'the offline catalog keeps each key\'s model list',
  )
  check(
    offline.every((key) => /\*{3,}/.test(key.masked)),
    'the offline catalog still carries only masked previews',
  )
  check(
    !JSON.stringify(offline).includes(station.secret),
    'the on-disk snapshot never stores a secret',
  )
  check(
    offline.find((key) => key.id === 2)?.unlimitedQuota === true,
    'the offline snapshot preserves unlimitedQuota',
  )
}

// Enabled state is re-read from the live selection, not trusted from the file:
// turning a key off must still take effect while offline.
{
  const before = store.read()
  const onlyOne = new Set([1])
  store.write(onlyOne)
  const offline = new KeyService({ tokenFile, store }).offlineKeys()
  check(
    offline.filter((key) => key.enabled).length === 1,
    'the offline catalog re-derives enabled from the saved selection',
  )
  check(
    offline.find((key) => key.id === 1)?.enabled === true,
    'the enabled key is the one that was selected',
  )
  store.write(before)
}

// No session at all: the fallback must be empty, not invented.
{
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmt-keys-empty-'))
  const emptyToken = path.join(emptyDir, 'kmt-token.json')
  fs.writeFileSync(emptyToken, JSON.stringify({ access_token: 't' }))
  const fresh = new KeyService({ tokenFile: emptyToken, store: fileSelectionStore(emptyToken) })
  check(fresh.offlineKeys().length === 0, 'a never-listed account falls back to nothing')
  fs.rmSync(emptyDir, { recursive: true, force: true })
}

// --- the saved ticks ride along with a listing ---------------------------
//
// Without this the panel cannot know the user's choice: ticks live in a local
// file the browser never reads, so an uncheck appeared to revert on every visit.
{
  const tickDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmt-keys-roundtrip-'))
  const tickToken = path.join(tickDir, 'kmt-token.json')
  fs.writeFileSync(tickToken, JSON.stringify({ access_token: 'test-token', expires_at: 9_999_999_999 }))
  const tickStore = fileSelectionStore(tickToken)
  const svc = new KeyService({ tokenFile: tickToken, store: tickStore })

  // Start from "no explicit choice".
  let listed = await svc.list()
  check(listed.ok, 'listing succeeds before any tick is saved')
  check(
    Object.keys(listed.ticks).length === 0,
    'an untouched account reports no ticks (the panel renders all ticked)',
  )

  // Save a choice that EXCLUDES some offered models.
  tickStore.writeModelTicks({ KUAIMITU_API_KEY: ['deepseek-v4-pro'] })
  listed = await svc.list()
  check(
    listed.ticks.KUAIMITU_API_KEY?.join(',') === 'deepseek-v4-pro',
    'list() returns the saved ticks',
  )
  check(
    !listed.ticks.KUAIMITU_API_KEY.includes('gpt-6-astra'),
    'an unticked model is absent from the returned ticks',
  )

  // An unticked-everything route must stay distinguishable from "no choice".
  tickStore.writeModelTicks({ KUAIMITU_API_KEY: [] })
  listed = await svc.list()
  check(
    Array.isArray(listed.ticks.KUAIMITU_API_KEY) && listed.ticks.KUAIMITU_API_KEY.length === 0,
    'an empty tick list is preserved as empty, not dropped',
  )

  // A station failure must still carry them: that is the case where the panel
  // has no key list to fall back on and would otherwise show everything.
  tickStore.writeModelTicks({ KUAIMITU_API_KEY: ['deepseek-v4-pro'] })
  station.fail = true
  listed = await svc.list()
  check(listed.ok === false, 'a station failure is still reported as a failure')
  check(
    listed.ticks.KUAIMITU_API_KEY?.join(',') === 'deepseek-v4-pro',
    'a failed listing still returns the saved ticks',
  )
  station.fail = false

  fs.rmSync(tickDir, { recursive: true, force: true })
}

// --- routes recover from ticks alone --------------------------------------
//
// This is the fallback that makes a restart usable with an expired session: the
// saved ticks are already `route-ref -> model ids`, the exact shape route
// registration needs. It must work with NO network call and NO key catalog —
// the API key in the credentials store is what authenticates a chat request, and
// it is entirely independent of the dashboard session.
{
  const tickDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmt-keys-ticks-'))
  const tickToken = path.join(tickDir, 'kmt-token.json')
  fs.writeFileSync(tickToken, JSON.stringify({ access_token: 'expired', expires_at: 0 }))
  const tickStore = fileSelectionStore(tickToken)
  tickStore.writeModelTicks({
    KUAIMITU_API_KEY: ['deepseek-v4-pro', 'deepseek-v4.1-flash-1017'],
    KUAIMITU_QIANWEN_API_KEY: [],
  })

  const restarted = new KeyService({ tokenFile: tickToken, store: tickStore })
  const assigned = restarted.ticksAsAssignment()
  check(
    assigned.KUAIMITU_API_KEY?.join(',') === 'deepseek-v4-pro,deepseek-v4.1-flash-1017',
    'ticksAsAssignment() returns the saved models per ref',
  )
  check(
    assigned.KUAIMITU_QIANWEN_API_KEY === undefined,
    'a ref with an empty tick list is skipped — an empty route is invalid',
  )
  check(
    restarted.offlineKeys().length === 0,
    'no catalog snapshot exists for this account, so ticks are the only fallback',
  )

  // Duplicates and blanks are normalised away rather than served.
  tickStore.writeModelTicks({ KUAIMITU_API_KEY: ['a', 'a', '', 'b'] })
  const normalised = new KeyService({ tokenFile: tickToken, store: tickStore }).ticksAsAssignment()
  check(normalised.KUAIMITU_API_KEY?.join(',') === 'a,b', 'blank and duplicate ticks are dropped')

  // And the whole point: it never touches the network.
  station.fail = true
  const callsBefore = station.calls.length
  const offline = new KeyService({ tokenFile: tickToken, store: tickStore }).ticksAsAssignment()
  check(Object.keys(offline).length === 1, 'ticksAsAssignment() works with the station down')
  check(station.calls.length === callsBefore, 'ticksAsAssignment() makes no network call')
  station.fail = false

  fs.rmSync(tickDir, { recursive: true, force: true })
}

// --- a stale token is used as-is, never refreshed implicitly --------------
//
// The user's rule: try what is on disk; if it is stale, stay quiet and wait to
// be asked. A refresh attempt here is what turned every restart into a failed
// exchange against the station.
{
  const staleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kmt-keys-stale-'))
  const staleToken = path.join(staleDir, 'kmt-token.json')
  fs.writeFileSync(staleToken, JSON.stringify({
    access_token: 'expired-token',
    expires_at: Math.floor(Date.now() / 1000) - 3600,
    refresh_cookie: 'stale-cookie',
  }))
  const callsBefore = station.calls.length
  const stale = new KeyService({ tokenFile: staleToken, store: fileSelectionStore(staleToken) })
  await stale.list()
  const refreshCalls = station.calls.slice(callsBefore).filter((call) => call.url.includes('/auth/refresh'))
  check(refreshCalls.length === 0, 'an expired token is NOT refreshed implicitly by a listing')
  const tokenAfter = JSON.parse(fs.readFileSync(staleToken, 'utf8'))
  check(tokenAfter.access_token === 'expired-token', 'the stored token is left untouched')
  fs.rmSync(staleDir, { recursive: true, force: true })
}

fs.rmSync(dir, { recursive: true, force: true })

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('all key service checks passed')
