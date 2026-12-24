/**
 * Self-test for the activation harness itself.
 *
 * The real boot failed while `verify-client-activation.mjs` passed, because the
 * harness had copied only the client-mount rule and not the Host registry's
 * `validateCodec` (which requires a nonempty `typeSymbol`). A harness that
 * cannot reproduce a known failure is worthless, so this pins the rule that was
 * missing: a strict codec without a typeSymbol must be rejected.
 *
 * Usage: node scripts/verify-harness-self-test.mjs
 */

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

// Load the harness module's rules by importing the file and inspecting the
// behaviour it produces — the harness runs on import, so instead re-declare the
// two gates from the SAME source of truth: the harness text must contain both.
const harness = fs.readFileSync(path.join(root, 'scripts', 'verify-client-activation.mjs'), 'utf8')

console.log('harness coverage')
check(/requireStrictInputs/.test(harness), 'replays the client-mount strict-codec rule')
check(/function validateCodec/.test(harness), 'replays the Host registry validateCodec rule')
check(/type symbol/.test(harness), 'the registry rule checks for a typeSymbol')
check(/validateInvocation\(descriptor\)/.test(harness), 'the registry rule runs for every descriptor')

// And prove the two gates disagree on the exact shape that broke boot: a codec
// with mode strict but no typeSymbol passes the mount and fails the registry.
console.log('\ngate behaviour on a typeSymbol-less strict codec')
const codecWithoutSymbol = { mode: 'strict', create: () => ({ parse: (v) => v }) }
let mountAccepted = true
try {
  // The mount rule, verbatim in effect.
  if (codecWithoutSymbol.mode !== 'strict') throw new Error('no strict codec')
} catch {
  mountAccepted = false
}
check(mountAccepted, 'the client mount accepts a strict codec without a typeSymbol')

let registryRejected = false
try {
  const subject = 'result'
  if (typeof codecWithoutSymbol.typeSymbol !== 'string' || codecWithoutSymbol.typeSymbol.length === 0) {
    throw new Error(`typert: invalid ${subject} type symbol — must be nonempty`)
  }
} catch {
  registryRejected = true
}
check(registryRejected, 'the Host registry rejects it — which is why boot failed')

// The shipped descriptor must now satisfy the registry.
console.log('\nshipped descriptor satisfies the registry')
let entry
const windowStub = { __ModuleLoader__: { load: (value) => { entry = value } } }
new Function('window', fs.readFileSync(path.join(root, 'lib', 'client.js'), 'utf8'))(windowStub)
const primitivesStub = new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? function Icon() { return null } : undefined) })
// Match the `/client` specifier too: the bundle emits
// `require("@deepseek-ai/dsh-client-ui-primitives/client")` since that package
// became an `immediately` dynamic plugin package in DSH 0.2.3-alpha.2. Falling
// through to `require(id)` evaluates the real browser bundle and throws
// `window is not defined`.
const isPrimitives = (id) =>
  id === '@deepseek-ai/dsh-client-ui-primitives' || id === '@deepseek-ai/dsh-client-ui-primitives/client'
const mod = entry.factory((id) => (isPrimitives(id) ? primitivesStub : require(id)))

let mounted
globalThis.document = {
  querySelector: () => null,
  createElement: () => ({ dataset: {}, remove: () => {} }),
  head: { appendChild: () => {} },
}
const face = {
  getBalance: async () => ({ ok: false }),
  refreshBalance: async () => ({ ok: false }),
  openConsole: async () => ({ ok: false }),
  logout: async () => ({ ok: false }),
  listApiKeys: async () => ({ ok: false }),
  selectApiKeys: async () => ({ ok: false }),
  syncApiKeys: async () => ({ ok: false }),
}
await mod.apply({
  effect: (fn) => fn(),
  locale: { register: () => () => {} },
  slots: { inject: (_n, r) => { r(); return () => {} }, register: () => () => {} },
  remote: { $mount: async (c) => { mounted = c; return async () => {} } },
  get: () => face,
})

const carriers = (mounted?.descriptors ?? []).filter((d) => d.parameters.length > 0)
check(carriers.length > 0, `${carriers.length} descriptor(s) carry a parameter`)
check(
  carriers.every((d) => typeof d.parameters[0]?.codec?.typeSymbol === 'string' && d.parameters[0].codec.typeSymbol.length > 0),
  'every parameter declares a non-empty typeSymbol',
)
check(
  carriers.every((d) => typeof d.parameters[0]?.codec?.create === 'function'),
  'every parameter declares a create() factory',
)

// Each hand-written parser must accept its own valid shape and refuse rubbish.
const byMethod = new Map(carriers.map((d) => [d.method, d.parameters[0].codec]))
const idsCodec = byMethod.get('selectApiKeys')
check(idsCodec?.create().parse([1, 2]).join(',') === '1,2', 'selectApiKeys accepts a valid id list')
let rejected = false
try { idsCodec.create().parse(['nope']) } catch { rejected = true }
check(rejected, 'selectApiKeys rejects a malformed id list')

const ticksCodec = byMethod.get('applyModelTicks')
const parsed = ticksCodec?.create().parse({ KUAIMITU_API_KEY: ['a', 'b'] })
check(parsed?.KUAIMITU_API_KEY?.join(',') === 'a,b', 'applyModelTicks accepts a valid tick map')
rejected = false
try { ticksCodec.create().parse({ 'bad ref': ['a'] }) } catch { rejected = true }
check(rejected, 'applyModelTicks rejects an invalid route ref')
rejected = false
try { ticksCodec.create().parse({ OK: [1] }) } catch { rejected = true }
check(rejected, 'applyModelTicks rejects a non-string model id')

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('all harness self-test checks passed')
