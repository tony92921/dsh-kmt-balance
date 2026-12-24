/**
 * Activation-level regression test for the client half of `dsh-kmt-balance`.
 *
 * Why this exists: a client entry whose `apply()` throws takes the whole DSH web
 * boot down — the desktop shell reports
 * `web boot: 1 entry did not activate / dsh-kmt-balance: failed` and refuses to
 * start until the plugin is disabled. The observed cause was the Client Remote
 * mount rejecting a declaration: every parameter codec must be a *generated*
 * strict codec (`requireStrictInputs` in `@deepseek-ai/dsh-api-gateway`), and a
 * handwritten plugin can only ever emit `mode: 'src-json'`. Modelling the
 * recovery permission as a second zero-argument method removes that hazard.
 *
 * This script loads the built `lib/client.js`, replays the mount validator
 * (copied verbatim from the installed gateway) against the real contribution,
 * and drives `apply()` through a mock client context, so a regression fails here
 * instead of at DSH startup.
 *
 * Usage: `node scripts/verify-client-activation.mjs`
 *
 * @module dsh-kmt-balance/scripts/verify-client-activation
 */

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { Service } from '@deepseek-ai/cordis'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const failures = []
/** Record one assertion. @param ok - whether it held. @param label - description. */
function check(ok, label) {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

// ---------------------------------------------------------------------------
// 1. Capture the client bundle factory exactly as the DSH web shell does.
// ---------------------------------------------------------------------------
let entry
const windowStub = { __ModuleLoader__: { load: (value) => { entry = value } } }
new Function('window', fs.readFileSync(path.join(root, 'lib/client.js'), 'utf8'))(windowStub)
if (entry === undefined || typeof entry.factory !== 'function') throw new Error('client bundle registered no factory')
if (entry.id !== 'dsh-kmt-balance') throw new Error(`unexpected loader id ${String(entry.id)}`)

// The primitives package is a browser bundle; only render-time values are read
// from it, so a stub keeps this harness DOM-free.
//
// The specifier is matched with the `/client` suffix as well as the bare root:
// from DSH 0.2.3-alpha.2 these packages became `immediately` dynamic plugin
// packages, the `/client` spelling is the recommended one, and this bundle now
// emits `require("@deepseek-ai/dsh-client-ui-primitives/client")`. Matching only
// the root silently fell through to `require(id)`, which tried to evaluate the
// real browser bundle in Node and failed on `window`.
const primitivesStub = new Proxy({}, {
  get: (_target, key) => (typeof key === 'string' ? function IconStub() { return null } : undefined),
})
const isPrimitives = (id) =>
  id === '@deepseek-ai/dsh-client-ui-primitives' || id === '@deepseek-ai/dsh-client-ui-primitives/client'
const moduleExports = entry.factory((id) => (isPrimitives(id) ? primitivesStub : require(id)))

// ---------------------------------------------------------------------------
// 2. The Client Remote mount validator, copied from the installed gateway.
// ---------------------------------------------------------------------------
const REMOTE_NAMESPACE_FIELDS = new Set(['ctx', 'empty', 'invokeRemote', 'methods', 'name', 'namespace'])
const NAMESPACE_SERVICE_MEMBERS = new Set([
  'constructor', 'invokeRemote', 'methods', 'namespace', 'assertMethodAvailable',
  'empty', 'has', 'install', 'installDirect', 'installScoped',
])
for (let proto = Service.prototype; proto !== null; proto = Object.getPrototypeOf(proto)) {
  for (const key of Object.getOwnPropertyNames(proto)) NAMESPACE_SERVICE_MEMBERS.add(key)
}

function assertMethodAvailable(namespace, method) {
  if (REMOTE_NAMESPACE_FIELDS.has(method) || NAMESPACE_SERVICE_MEMBERS.has(method)) {
    throw new Error(`client api: method ${JSON.stringify(`${namespace}/${method}`)} conflicts with its namespace service`)
  }
}
function requireStrictCodec(codec, endpoint, field) {
  if (codec.mode !== 'strict') throw new Error(`client api: generated Remote ${endpoint} field ${JSON.stringify(field)} has no strict codec`)
}
function requireStrictInputs(descriptor) {
  const endpoint = `${descriptor.namespace}/${descriptor.method}`
  for (const parameter of descriptor.parameters) requireStrictCodec(parameter.codec, endpoint, parameter.wire)
  if (descriptor.uplink !== undefined) requireStrictCodec(descriptor.uplink.codec, endpoint, 'uplink')
  if (descriptor.invocation.kind === 'context') requireStrictCodec(descriptor.invocation.codec, endpoint, descriptor.invocation.wire)
}
// ---------------------------------------------------------------------------
// Registry validation, copied from @deepseek-ai/dsh-typert-registry.
//
// These are the rules the CLIENT bundle never sees but the HOST enforces when
// `typert.register()` runs: a strict codec without a nonempty typeSymbol, or a
// strict codec with no create() factory, aborts registration. Omitting them is
// what let a real boot failure pass this harness.
// ---------------------------------------------------------------------------
const WIRE_NAME = /^[A-Za-z0-9_$.-]+$/
function validateWireName(subject, value) {
  if (value === '.' || value === '..' || !WIRE_NAME.test(value)) {
    throw new Error(`typert: invalid ${subject} "${value}"`)
  }
}
function validateSegment(subject, value) {
  if (value.length === 0 || value.includes('#')) throw new Error(`typert: invalid ${subject} "${value}"`)
}
function validateNonempty(subject, value) {
  if (value.length === 0) throw new Error(`typert: invalid ${subject} — must be nonempty`)
}
function validateCodec(codec, subject) {
  if (codec.mode === 'src-json') return
  validateNonempty(`${subject} type symbol`, codec.typeSymbol)
  if (typeof codec.create !== 'function') throw new Error(`typert: ${subject} strict codec has no create() factory`)
}
function validateInvocation(descriptor) {
  validateNonempty('invocation id', descriptor.id)
  validateSegment('invocation service key', descriptor.service)
  validateWireName('invocation namespace', descriptor.namespace)
  validateWireName('invocation method', descriptor.method)
  validateCodec(descriptor.result, `${descriptor.id} result`)
  for (const parameter of descriptor.parameters) {
    validateWireName('parameter name', parameter.name)
    validateWireName('parameter wire field', parameter.wire)
    if (parameter.source === 'lookup' && parameter.lookup === undefined) {
      throw new Error(`typert: invocation "${descriptor.id}" lookup parameter "${parameter.name}" has no lookup key`)
    }
    validateCodec(parameter.codec, `${descriptor.id} parameter ${parameter.name}`)
  }
}

function validateContribution(contribution) {
  const direct = new Map()
  const add = (table, descriptor) => {
    const methods = table.get(descriptor.namespace) ?? new Set()
    if (methods.has(descriptor.method)) throw new Error(`client api: contribution repeats direct method ${descriptor.namespace}/${descriptor.method}`)
    methods.add(descriptor.method)
    table.set(descriptor.namespace, methods)
  }
  for (const descriptor of contribution.descriptors ?? []) {
    requireStrictInputs(descriptor)
    validateInvocation(descriptor)
    if (descriptor.invocation.kind === 'direct') add(direct, descriptor)
  }
  for (const [namespace, methods] of direct) {
    for (const method of methods) assertMethodAvailable(namespace, method)
  }
}

// 3. Self-test: the copied validator must still reject the original defect.
console.log('validator self-test')
try {
  validateContribution({
    package: 'dsh-kmt-balance',
    descriptors: [{
      id: 'x', service: 'x', namespace: 'dshKmtBalance', method: 'getBalance',
      invocation: { kind: 'direct' },
      parameters: [{ name: 'options', wire: 'options', source: 'json', codec: { mode: 'src-json' } }],
      result: { mode: 'src-json' },
    }],
  })
  check(false, 'rejects a src-json parameter codec (the defect that broke boot)')
} catch (error) {
  check(/has no strict codec/.test(error.message), 'rejects a src-json parameter codec (the defect that broke boot)')
}

// ---------------------------------------------------------------------------
// 4. Drive the real apply() through a mock client context.
// ---------------------------------------------------------------------------
const styleTags = []
globalThis.document = {
  querySelector: () => null,
  createElement: () => ({ dataset: {}, remove: () => {} }),
  head: { appendChild: (tag) => { styleTags.push(tag) } },
}

const calls = { effects: [], locales: [], slots: [], mounted: undefined }
const face = {
  getBalance: async () => ({ ok: false, error: 'stub', sessionValid: false }),
  refreshBalance: async () => ({ ok: false, error: 'stub', sessionValid: false }),
  openConsole: async () => ({ ok: true, value: { opened: true } }),
  logout: async () => ({ ok: true, value: { revoked: false } }),
  listApiKeys: async () => ({ ok: true, value: { ok: true, keys: [] } }),
  getDailyUsage: async () => ({ ok: true, value: { ok: true, days: [] } }),
  getModelPrices: async () => ({ ok: true, value: {} }),
  getAuxiliaryUsage: async () => ({ ok: true, value: [] }),
  selectApiKeys: async () => ({ ok: true, value: { ok: true, keys: [] } }),
  syncApiKeys: async () => ({ ok: true, value: { ok: true, keys: [] } }),
  applyModelTicks: async () => ({ ok: true, value: { ok: true, keys: [] } }),
  probeModelCapabilities: async () => ({ ok: true, value: { ok: true, capabilities: {} } }),
}
const ctx = {
  effect: (fn, label) => { calls.effects.push(label); return fn() },
  locale: { register: (ns, dictionaries) => { calls.locales.push({ ns, dictionaries }); return () => {} } },
  slots: {
    inject: (name, register) => { calls.slots.push({ kind: 'inject', name }); register(); return () => {} },
    register: (options, component) => { calls.slots.push({ kind: 'register', options, component }); return () => {} },
  },
  remote: {
    $mount: async (contribution) => { validateContribution(contribution); calls.mounted = contribution; return async () => {} },
  },
  get: (key) => (key === 'remote.dshKmtBalance' ? face : undefined),
}

console.log('client activation')
let activationError
try {
  await moduleExports.apply(ctx)
} catch (error) {
  activationError = error
}
check(activationError === undefined, `apply() completes (${activationError?.message ?? 'no throw'})`)

const mounted = calls.mounted
const descriptors = mounted?.descriptors ?? []
check(descriptors.length === 12, `mounts ${descriptors.length} descriptors`)
// The balance methods stay zero-argument; the one value-carrying method must
// advertise a strict codec, which is the only form the mount validator accepts.
const zeroArg = descriptors.filter((descriptor) => descriptor.parameters.length === 0)
const carrying = descriptors.filter((descriptor) => descriptor.parameters.length > 0)
check(zeroArg.length === 10, `${zeroArg.length} descriptors are zero-argument`)
check(carrying.length === 2, `${carrying.length} descriptors carry a parameter`)
check(
  carrying.every((descriptor) => descriptor.parameters[0].codec.mode === 'strict'),
  'every parameter uses a strict codec',
)
check(
  descriptors.map((descriptor) => descriptor.method).join(',') === 'getBalance,refreshBalance,openConsole,logout,listApiKeys,getDailyUsage,getModelPrices,getAuxiliaryUsage,selectApiKeys,syncApiKeys,applyModelTicks,probeModelCapabilities',
  `methods: ${descriptors.map((descriptor) => descriptor.method).join(', ')}`,
)
check(descriptors.every((descriptor) => descriptor.result.mode === 'src-json'), 'results stay on the src-json path')

const registrations = calls.slots.filter((call) => call.kind === 'register')
// The account panel lives in the DSH settings page, not the Plugin Manager.
//
// It used to register `plugins.bundle.config` and `plugins.row.config`, which
// placed an account/key panel where one inspects plugins. `settings.section` is
// the shell's own extension point for a settings page — `ui-settings-plugins`
// registers `{id:'plugins', order:15}` and `ui-settings-models`
// `{id:'models', order:10}` exactly this way.
const registration = registrations.find((call) => call.options?.name === 'settings.section')
check(registration !== undefined, 'registers a settings.section entry')
check(
  !registrations.some((call) => call.options?.name === 'plugins.bundle.config'),
  'no longer registers into the Plugin Manager (bundle)',
)
check(
  !registrations.some((call) => call.options?.name === 'plugins.row.config'),
  'no longer registers into the Plugin Manager (row)',
)
check(!registrations.some((call) => call.options?.name === 'sidebar.footer.action'), 'does not register a sidebar widget')
check(registration?.options?.id === 'dsh-kmt-balance', 'the section id is the plugin name')
check(registration?.options?.order === 20, `section order: ${String(registration?.options?.order)}`)
check(typeof registration?.options?.label === 'function', 'the nav label is a thunk so it follows the locale')
check(registration?.options?.label?.() === '快米兔', 'the nav label names the account')
check(typeof registration?.component === 'function', 'settings component is a function')

// The composer-dock seat is registered unconditionally, with the provider gate
// living inside the component. A slot name the shell does not declare throws
// during activation and takes the whole web boot down, so it is asserted here.
const dock = registrations.find((call) => call.options?.name === 'conversation.composer.dock')
check(dock !== undefined, 'registers into conversation.composer.dock')
check(dock?.options?.id === 'dsh-kmt-balance-composer', `dock id: ${String(dock?.options?.id)}`)
check(dock?.options?.order === 20, `dock order: ${String(dock?.options?.order)}`)
check(typeof dock?.component === 'function', 'dock component is a function')
check(
  typeof dock?.options?.inject === 'function' && dock.options.inject().remote === face,
  'dock injects the mounted remote face',
)
const dockFace = typeof dock?.options?.inject === 'function' ? dock.options.inject() : undefined
check(typeof dockFace?.openSettings === 'function', 'dock injects the settings opener')
check(dockFace?.openSettings() === false, 'the settings opener returns false without throwing when the shell has no route')

// The completed assistant action row contributes the per-turn Kuaimitu cost.
const turnCost = registrations.find((call) => call.options?.name === 'conversation.chat.assistant-actions')
check(turnCost !== undefined, 'registers into conversation.chat.assistant-actions')
check(turnCost?.options?.id === 'dsh-kmt-balance-turn-cost', `turn-cost id: ${String(turnCost?.options?.id)}`)
check(turnCost?.options?.order === 15, `turn-cost order: ${String(turnCost?.options?.order)}`)
check(typeof turnCost?.component === 'function', 'turn-cost component is a function')
check(
  typeof turnCost?.options?.inject === 'function'
    && typeof turnCost.options.inject('session-test')?.keyedHooks?.turnSpend === 'function',
  'turn-cost injects the per-message spend hook',
)
check(registrations.length === 3, `registers ${registrations.length} slots (settings section + composer dock + assistant actions)`)
check(calls.locales.length === 1 && calls.locales[0].ns === 'dshKmtBalance', 'registers the dshKmtBalance dictionary')

// The waiting-mode copy must ship in every dictionary: `reduceEntry` emits the
// keys `state.recovering` / `state.recoveringTimeout` and the card renders them
// through `t()`, so a missing entry would surface as a raw key in the sidebar.
const dictionaries = calls.locales[0]?.dictionaries ?? {}
for (const [locale, dictionary] of Object.entries(dictionaries)) {
  const hasWaitingCopy = typeof dictionary?.['state.recovering'] === 'string' && dictionary['state.recovering'] !== ''
  const hasTimeoutCopy = typeof dictionary?.['state.recoveringTimeout'] === 'string' && dictionary['state.recoveringTimeout'] !== ''
  check(hasWaitingCopy && hasTimeoutCopy, `${locale} carries the browser-login waiting copy`)
}
check(styleTags.length === 1, 'installs exactly one stylesheet')

// DSH 0.2.2-rc.2 retired `data-plugin-css`; a 0.3.0 installation contains no
// reference to it at all. The stylesheet is now identified by `data-plugin`
// plus `data-path`, and the idempotence check must key on that pair — otherwise
// a re-mount appends a duplicate <style> while the old selector still matches
// nothing.
{
  // The harness stubs `createElement` with a `dataset` bag, matching how the
  // injector writes the attributes (`tag.dataset.plugin = …`).
  const data = styleTags[0]?.dataset ?? {}
  check(data.plugin === 'dsh-kmt-balance', 'stylesheet carries data-plugin')
  check(typeof data.path === 'string' && data.path !== '', 'stylesheet carries data-path')
  check(data.pluginCss === undefined, 'stylesheet does not carry the retired data-plugin-css attribute')
}
check(
  typeof registration?.options?.inject === 'function' && registration.options.inject().remote === face,
  'injects the mounted remote face',
)
check(moduleExports.inject?.join(',') === 'slots,locale,remote', `inject: ${String(moduleExports.inject?.join(', '))}`)

// Auto-refresh must not require a click first. The bundle is minified, so this
// asserts on the shipped timer constant plus the arm-on-success shape rather
// than on source identifiers: a build that regressed to "only a manual refresh
// arms the timer" would drop the 60s interval entirely.
const clientSource = fs.readFileSync(path.join(root, 'lib', 'client.js'), 'utf8')
check(/6e4|60_?000/.test(clientSource), 'ships a 60s auto-refresh interval')
// The bundler may or may not minify `true` to `!0`, so accept either spelling.
check(/setArmed\((?:true|!0)\)/.test(clientSource), 'arms the auto-refresh timer on a healthy read')
check(!/wasWaiting/.test(clientSource), 'no longer gates arming on a recovery-in-progress flag')

// Provider gating for the dock: it must key off the session's selection
// projection and serve only the Kuaimitu routes. Read from the shipped bundle so
// a regression that dropped the gate (drawing the readout for every provider)
// fails here rather than in the UI.
const { renderToStaticMarkup } = require('react-dom/server')
const React = require('react')
const t = (key) => dictionaries.zh[key] ?? key
const settingsHtml = renderToStaticMarkup(React.createElement(registration.component, { t, remote: face, view: 'page' }))
check(settingsHtml.includes('正在检查登录状态'), 'settings shows a truthful initial checking state')
check(settingsHtml.includes('打开快米兔工作台') && settingsHtml.includes('退出登录'), 'account actions are rendered in settings')
check(settingsHtml.includes('登录 / 重新检查'), 'settings offers explicit login recovery')
// The Plugin Manager summary seat is gone with the move to `settings.section`:
// a settings section is a whole page, so there is no collapsed row to render.
// The dock is the only other seat, and it is asserted below to carry no account
// actions.
const dockCode = fs.readFileSync(path.join(root, 'src/client/components/KmtComposerDock.tsx'), 'utf8')
check(!dockCode.includes('openConsole') && !dockCode.includes('signOut'), 'dock contains no account actions')
check(!clientSource.includes('footerActions'), 'stylesheet no longer modifies the sidebar layout')
check(/modelSelection/.test(clientSource), 'reads the modelSelection projection')
check(/kuaimitu-qianwen/.test(clientSource), 'gates on the kuaimitu-qianwen route as well')
check(/dshkmt-dock-panel/.test(clientSource), 'ships the dock panel it opens on click')

// The tick panel must hydrate from the Host's listing.
//
// Effects do not run under `renderToStaticMarkup`, so the boxes cannot be
// asserted from HTML here. What can be pinned is the rule that broke: the saved
// ticks arrive on the listing result and must replace local state. Deleting that
// call restores the reported bug — every model ticked on every visit — so it is
// asserted rather than left to review.
const apiKeysCode = fs.readFileSync(path.join(root, 'src/client/components/KmtApiKeys.tsx'), 'utf8')
check(
  /setTicks\(\s*result\.ticks/.test(apiKeysCode),
  'the tick panel hydrates from the listing result',
)
check(
  /result\.ticks\s*!==\s*undefined/.test(apiKeysCode),
  'a failed listing still hydrates the saved ticks',
)
check(
  /setTicks\(\s*applied\.value\.ticks/.test(apiKeysCode),
  'a successful save mirrors the Host echo back into the boxes',
)

// ---------------------------------------------------------------------------
console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed:`)
  for (const failure of failures) console.error(` - ${failure}`)
  process.exit(1)
}
console.log('all checks passed')
