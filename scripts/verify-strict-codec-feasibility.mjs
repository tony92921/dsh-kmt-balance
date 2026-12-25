/**
 * Can a hand-written plugin declare a Remote method WITH parameters?
 *
 * The gateway's `requireStrictInputs` rejects any parameter whose codec is not
 * `mode: 'strict'`, and a generated (zod-backed) codec is not available to a
 * hand-written plugin. The question this answers: is a codec that merely
 * *announces* `mode: 'strict'` and provides `create().parse()` accepted, or does
 * the gateway demand more (a `typeSymbol`, a registered schema)?
 *
 * Run against the real validator copied from the installed gateway.
 *
 * Usage: node scripts/verify-strict-codec-feasibility.mjs
 */

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { Service } from '@deepseek-ai/cordis'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// --- validator copied from dsh-api-gateway -----------------------------------
const REMOTE_NAMESPACE_FIELDS = new Set(['ctx', 'empty', 'invokeRemote', 'methods', 'name', 'namespace'])
const NAMESPACE_SERVICE_MEMBERS = new Set([
  'constructor', 'invokeRemote', 'methods', 'namespace', 'assertMethodAvailable',
  'empty', 'has', 'install', 'installDirect', 'installScoped',
])
for (let proto = Service.prototype; proto !== null; proto = Object.getPrototypeOf(proto)) {
  for (const key of Object.getOwnPropertyNames(proto)) NAMESPACE_SERVICE_MEMBERS.add(key)
}
const requireStrictCodec = (codec, endpoint, field) => {
  if (codec.mode !== 'strict') {
    throw new Error(`client api: generated Remote ${endpoint} field ${JSON.stringify(field)} has no strict codec`)
  }
}
const requireStrictInputs = (descriptor) => {
  const endpoint = `${descriptor.namespace}/${descriptor.method}`
  for (const parameter of descriptor.parameters) requireStrictCodec(parameter.codec, endpoint, parameter.wire)
  if (descriptor.uplink !== undefined) requireStrictCodec(descriptor.uplink.codec, endpoint, 'uplink')
  if (descriptor.invocation.kind === 'context') requireStrictCodec(descriptor.invocation.codec, endpoint, descriptor.invocation.wire)
}

/** The hand-written codec under test: announces strict, validates nothing. */
const handWrittenStrict = (parse) => ({
  mode: 'strict',
  create: () => ({ parse }),
})

// --- experiment 1: does the mount validator accept it? -----------------------
console.log('=== experiment 1: mount validator ===')
const descriptor = {
  id: 'dshKmtConnect.setKeyEnabled',
  service: 'dshKmtConnect',
  namespace: 'dshKmtConnect',
  method: 'setKeyEnabled',
  invocation: { kind: 'direct' },
  parameters: [{ name: 'id', wire: 'id', source: 'json', codec: handWrittenStrict((v) => v) }],
  result: { mode: 'src-json' },
}
try {
  requireStrictInputs(descriptor)
  console.log('  ACCEPTED by requireStrictInputs')
} catch (error) {
  console.log('  REJECTED:', error.message)
}

// --- experiment 2: does the decode path run it? ------------------------------
// `decode` in the gateway is: strict -> codec.create().parse(value); then
// assertJsonValue. Replay that shape.
console.log('\n=== experiment 2: decode path ===')
const assertJsonValue = (value) => {
  const walk = (node, depth) => {
    if (depth > 64) throw new Error('json: too deep')
    if (node === null || typeof node === 'string' || typeof node === 'boolean') return
    if (typeof node === 'number') { if (!Number.isFinite(node)) throw new Error('json: non-finite number'); return }
    if (Array.isArray(node)) { for (const item of node) walk(item, depth + 1); return }
    if (typeof node === 'object') { for (const value of Object.values(node)) walk(value, depth + 1); return }
    throw new Error(`json: ${typeof node} is not a JSON value`)
  }
  walk(value, 0)
}
const decode = (codec, value) => {
  if (codec.mode === 'strict') {
    value = codec.create().parse(value)
    if (value === undefined) return value
  }
  assertJsonValue(value)
  return value
}
try {
  const out = decode(handWrittenStrict((v) => {
    if (typeof v !== 'number') throw new Error('expected a number')
    return v
  }), 42)
  console.log('  accepted 42 ->', out)
  try {
    decode(handWrittenStrict((v) => {
      if (typeof v !== 'number') throw new Error('expected a number')
      return v
    }), 'not-a-number')
    console.log('  FAIL: bad input was not rejected by parse()')
  } catch (error) {
    console.log('  rejected bad input:', error.message)
  }
} catch (error) {
  console.log('  decode path rejected the codec:', error.message)
}

// --- experiment 3: is the shipped plugin's own descriptor set still valid? ---
console.log('\n=== experiment 3: shipped zero-arg descriptors still mount ===')
let entry
const windowStub = { __ModuleLoader__: { load: (value) => { entry = value } } }
new Function('window', fs.readFileSync(path.join(root, 'lib/client.js'), 'utf8'))(windowStub)
const primitivesStub = new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? function Icon() { return null } : undefined) })
const mod = entry.factory((id) => (id === '@deepseek-ai/dsh-client-ui-primitives' ? primitivesStub : require(id)))
let mounted
globalThis.document = { querySelector: () => null, createElement: () => ({ dataset: {}, remove: () => {} }), head: { appendChild: () => {} } }
await mod.apply({
  effect: (fn) => fn(),
  locale: { register: () => () => {} },
  slots: { inject: (_n, r) => { r(); return () => {} }, register: () => () => {} },
  remote: { $mount: async (c) => { for (const d of c.descriptors ?? []) requireStrictInputs(d); mounted = c; return async () => {} } },
  get: () => ({ getBalance: async () => ({ ok: false }), refreshBalance: async () => ({ ok: false }), openConsole: async () => ({ ok: false }), logout: async () => ({ ok: false }) }),
})
console.log(`  mounted ${mounted.descriptors.length} descriptors, all zero-arg`)
