/**
 * Unit tests for the runtime *registration*, with a fake `llm` service.
 *
 * These pin the two guarantees the change exists for:
 *
 *  1. every route is declared with an EMPTY `settingsPath`, which is the exact
 *     input the shell's Models page turns into `removable: false` — i.e. no
 *     删除 button;
 *  2. `declared: false`, so no 自定义 tag;
 *  3. the registration is an effect, so disabling the plugin withdraws both the
 *     adapter and the directory entry.
 *
 * The pi-ai packages are stubbed: this test is about the registration
 * contract, not about pi-ai internals, and the real packages are not installed
 * in this workspace (they ship inside the Host).
 *
 * Usage: node scripts/verify-runtime-registration.mjs
 */

import fs from 'node:fs'
import ts from 'typescript'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

/** Load `runtime-registration` with the pi-ai packages stubbed. */
function loadRegistration() {
  const source = fs.readFileSync('src/host/runtime-registration.ts', 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText

  const stubAdapter = class { constructor(config) { this.config = config } }
  const stubs = {
    '@deepseek-ai/dsh-llm-pi-ai': { PiAiAdapter: stubAdapter },
    '@earendil-works/pi-ai': { createProvider: (input) => ({ ...input, __provider: true }) },
    '@earendil-works/pi-ai/api/openai-completions.lazy': { openAICompletionsApi: () => ({ __api: true }) },
    './runtime-provider': runtimeProvider,
    './runtime-profile': runtimeProfile,
  }
  const mod = {}
  new Function('require', 'exports', 'module', compiled)(
    (spec) => {
      if (spec in stubs) return stubs[spec]
      throw new Error(`unexpected import "${spec}"`)
    },
    mod,
    { exports: mod },
  )
  return mod
}

/** Load a sibling TS module with no imports to stub. */
function loadPlain(path, stubs = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = {}
  new Function('require', 'exports', 'module', compiled)(
    (spec) => {
      if (spec in stubs) return stubs[spec]
      throw new Error(`unexpected import "${spec}" from ${path}`)
    },
    mod, { exports: mod },
  )
  return mod
}

const runtimeProvider = loadPlain('src/host/runtime-provider.ts', {
  '@earendil-works/pi-ai': { createProvider: (input) => ({ ...input, __provider: true }) },
  '@earendil-works/pi-ai/api/openai-completions.lazy': { openAICompletionsApi: () => ({ __api: true }) },
})
const runtimeProfile = loadPlain('src/host/runtime-profile.ts')

const registration = loadRegistration()
const { registerRuntimeRoutes } = registration

// --- a fake llm service that records what it was handed --------------------
function fakeLlm() {
  const calls = { adapters: [], directories: [], disposed: 0 }
  return {
    calls,
    registerAdapter(providers, adapter) {
      calls.adapters.push({ providers, adapter })
      return () => { calls.disposed += 1 }
    },
    registerConfigurableProviders(entries) {
      calls.directories.push(entries)
      return () => { calls.disposed += 1 }
    },
  }
}

/** A credentials service that answers one ref. */
const credentials = {
  async resolve(ref) {
    return ref === 'KUAIMITU_API_KEY' ? { value: 'secret-value' } : undefined
  },
}

const routes = runtimeProvider.routeSpecs({
  KUAIMITU_API_KEY: ['gpt-6-astra', 'deepseek-v4-pro'],
  KUAIMITU_QIANWEN_API_KEY: ['qwen3.8-flash'],
})

const llm = fakeLlm()
const dispose = await registerRuntimeRoutes(llm, credentials, routes, 'dsh-kmt-balance')

// --- image input is wired, not merely advertised ---------------------------
//
// `PiAiAdapter` asks this exact port for the durable store the moment a message
// carries an image part, and refuses the request with
// `pi-ai image input requires the durable attachment service` when it gets
// undefined. The routes declared a Vision model, so a stubbed port that returned
// undefined made every image turn fail while the picker advertised images.
const attachmentsConfig = llm.calls.adapters[0].adapter.config
check(typeof attachmentsConfig.resolveAttachments === 'function', 'the adapter is given an attachments port')

const store = { readImage: () => {}, imageHostPath: () => undefined }
const wired = fakeLlm()
await registerRuntimeRoutes(wired, credentials, routes, 'dsh-kmt-balance', () => store)
check(
  wired.calls.adapters[0].adapter.config.resolveAttachments() === store,
  'the port hands pi-ai the Host store it was given — this is what stops the image refusal',
)

// A Host without the service must degrade to "images unsupported", never to a
// broken plugin: the port answers undefined and text turns keep working.
const bare = fakeLlm()
await registerRuntimeRoutes(bare, credentials, routes, 'dsh-kmt-balance')
check(
  bare.calls.adapters[0].adapter.config.resolveAttachments() === undefined,
  'no store yields undefined, which pi-ai reports as unsupported content',
)
check(
  typeof attachmentsConfig.resolveImageAccess === 'function',
  'resolveImageAccess stays a function — pi-ai calls it without optional chaining',
)

// --- what was registered ---------------------------------------------------
check(llm.calls.adapters.length === 1, 'one adapter serves every route')
check(
  llm.calls.adapters[0].providers.length === 2,
  'that adapter is registered for both route ids',
)
check(
  llm.calls.adapters[0].providers.join() === 'kuaimitu,kuaimitu-qianwen',
  'the registered route ids are the provider keys the picker shows',
)

const entries = llm.calls.directories[0]
check(entries.length === 2, 'both routes are declared in the directory')
check(
  entries.every((entry) => Array.isArray(entry.settingsPath) && entry.settingsPath.length === 0),
  'every entry has an EMPTY settingsPath — this is what removes the 删除 button',
)
check(
  entries.every((entry) => entry.declared === false),
  'declared:false keeps the 自定义 tag off the row',
)
check(
  entries.every((entry) => entry.settingsNs === 'dsh-kmt-balance'),
  'every entry names the namespace the shell serves this plugin under',
)
check(
  entries.map((entry) => entry.displayName).join() === 'kuaimitu,kuaimitu-qianwen',
  'display names are carried through',
)

// --- the adapter resolves keys from credentials ---------------------------
const adapterConfig = llm.calls.adapters[0].adapter.config
check(
  (await adapterConfig.resolveApiKey('kuaimitu')) === 'secret-value',
  'the adapter resolves a route key from the credentials service',
)
check(
  (await adapterConfig.resolveApiKey('kuaimitu-qianwen')) === undefined,
  'a route with no stored key resolves nothing rather than inventing one',
)
check(
  (await adapterConfig.resolveApiKey('not-a-route')) === undefined,
  'an unknown route resolves nothing',
)

// --- the activation-order regression --------------------------------------
// A real trace showed `llm=present creds=ABSENT` at mount time, and treating
// that as fatal meant NOTHING was registered. Registration must therefore not
// depend on the credentials service being ready; only a request may.
const lateLlm = fakeLlm()
const notYet = {
  async resolve() {
    throw new Error('credentials service is not available yet')
  },
}
const lateDispose = await registerRuntimeRoutes(lateLlm, notYet, routes, 'dsh-kmt-balance')
check(
  lateLlm.calls.adapters.length === 1 && lateLlm.calls.directories.length === 1,
  'routes register even when the credentials service is not ready yet',
)
check(typeof lateDispose === 'function', 'that registration still returns a disposer')

const profileMap = adapterConfig.profiles()
check(profileMap instanceof Map && profileMap.size === 2, 'the profile map holds every route')
check(
  adapterConfig.profiles() === adapterConfig.profiles(),
  'profiles() returns a stable reference — the adapter memoizes on identity',
)

// --- disposal --------------------------------------------------------------
// The registration RETURNS its disposer rather than installing it, so the
// caller can release the previous one before a rebind. The Host refuses a
// duplicate provider id, so getting this ownership wrong makes a tick fail
// silently.
check(typeof dispose === 'function', 'registration returns a disposer')
dispose()
check(llm.calls.disposed === 2, 'disposing releases both the adapter and the directory entry')

// --- nothing to register ---------------------------------------------------
const empty = fakeLlm()
const noop = await registerRuntimeRoutes(empty, credentials, [], 'dsh-kmt-balance')
check(empty.calls.adapters.length === 0, 'no routes registers nothing at all')
check(empty.calls.directories.length === 0, 'no routes declares no directory entry')
check(typeof noop === 'function', 'the empty case still returns a callable disposer')
noop()

// --- rebinding releases the previous registration --------------------------
// The Host keeps TWO registries: the adapter registry, and the configurable-
// provider directory. A duplicate id is refused by each one separately, so a
// rebind must release before re-registering. This fake mirrors that split —
// sharing one set between the two would fail on the FIRST registration too,
// which is not what the Host does.
function strictLlm() {
  const adapterIds = new Set()
  const directoryIds = new Set()
  const calls = { adapters: [], directories: [], disposed: 0, duplicates: 0 }
  return {
    calls,
    registerAdapter(providers) {
      for (const id of providers) if (adapterIds.has(id)) { calls.duplicates += 1; throw new Error('DUPLICATE_ADAPTER') }
      for (const id of providers) adapterIds.add(id)
      calls.adapters.push([...providers])
      return () => { calls.disposed += 1; for (const id of providers) adapterIds.delete(id) }
    },
    registerConfigurableProviders(entries) {
      for (const entry of entries) if (directoryIds.has(entry.provider)) { calls.duplicates += 1; throw new Error('DUPLICATE_DIRECTORY') }
      for (const entry of entries) directoryIds.add(entry.provider)
      calls.directories.push(entries.map((entry) => entry.provider))
      return () => { calls.disposed += 1; for (const entry of entries) directoryIds.delete(entry.provider) }
    },
  }
}

const strict = strictLlm()
const strictFirst = await registerRuntimeRoutes(strict, credentials, routes, 'dsh-kmt-balance')
strictFirst()
let strictThrew = null
let strictSecond
try {
  strictSecond = await registerRuntimeRoutes(strict, credentials, routes, 'dsh-kmt-balance')
} catch (error) {
  strictThrew = String(error.message)
}
check(strictThrew === null, 're-registering after release does not throw DUPLICATE_DIRECTORY')
check(strict.calls.duplicates === 0, 'no duplicate registration was ever attempted')
strictSecond?.()

const rebindLlm = fakeLlm()
const rebindFirst = await registerRuntimeRoutes(rebindLlm, credentials, routes, 'dsh-kmt-balance')
const fewer = runtimeProvider.routeSpecs({ KUAIMITU_API_KEY: ['gpt-6-astra'] })
const second = await registerRuntimeRoutes(rebindLlm, credentials, fewer, 'dsh-kmt-balance')
rebindFirst()
check(rebindLlm.calls.adapters.length === 2, 'a rebind registers a second adapter')
check(
  rebindLlm.calls.adapters[1].providers.join() === 'kuaimitu',
  'the rebind serves only the routes still assigned',
)
check(
  rebindLlm.calls.disposed === 2,
  'releasing the first registration frees exactly its two handles',
)
second()
check(rebindLlm.calls.disposed === 4, 'releasing the second frees its two handles too')

console.log(failures.length === 0
  ? '\nverify:runtime-registration — all checks passed'
  : `\nverify:runtime-registration — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
