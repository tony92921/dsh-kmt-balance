/**
 * Unit tests for the runtime route shapes.
 *
 * The properties worth pinning are the ones that decide what the Models page
 * shows and whether the routes still work:
 *
 *  - an empty `settingsPath` — the shell computes
 *    `removable = settingsPath.length > 0 && …`, so this is *the* fact that
 *    removes the 删除 button;
 *  - `declared: false`, which keeps the 自定义 tag off the row;
 *  - a route with no models is never built, because the adapter refuses an
 *    empty catalog and would fail the whole registration;
 *  - `qwen3.8-flash` keeps its thinking map, without which the station thinks
 *    by default and spends the summary budget on hidden tokens.
 *
 * Usage: node scripts/verify-runtime-provider.mjs
 */

import fs from 'node:fs'
import ts from 'typescript'
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

/** Load one TS module, stubbing its imports. */
function load(path, stubs = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = {}
  const require = (spec) => {
    if (spec in stubs) return stubs[spec]
    throw new Error(`unexpected import "${spec}" from ${path}`)
  }
  new Function('require', 'exports', 'module', compiled)(require, mod, { exports: mod })
  return mod
}

// `runtime-provider` imports the pi-ai packages only for the *registration*
// half; the pure shape helpers must not need them. Stub both so a missing stub
// surfaces as a loud error rather than a silent skip.
const stubPiAi = {
  createProvider: (input) => ({ ...input, __provider: true }),
}
const spec = load('src/host/runtime-provider.ts', {
  '@earendil-works/pi-ai': stubPiAi,
  '@earendil-works/pi-ai/api/openai-completions.lazy': { openAICompletionsApi: () => ({ __api: true }) },
})

const { MODEL_SPECS, ROUTE_LABELS, routeSpecs, modelSpecOf, familyOf, toPiModel, BASE_URL } = spec

// --- an untickable route ---------------------------------------------------
check(Object.keys(ROUTE_LABELS).length === 2, 'exactly two routes are known')
check(
  ROUTE_LABELS.KUAIMITU_API_KEY.provider === 'kuaimitu',
  'the main ref maps to the kuaimitu route',
)
check(
  ROUTE_LABELS.KUAIMITU_QIANWEN_API_KEY.provider === 'kuaimitu-qianwen',
  'the qianwen ref maps to its own route',
)

// --- routes are built from what is assigned --------------------------------
const both = routeSpecs({
  KUAIMITU_API_KEY: ['gpt-6-astra', 'deepseek-v4-pro'],
  KUAIMITU_QIANWEN_API_KEY: ['qwen3.8-flash'],
})
check(both.length === 2, 'two assigned refs yield two routes')
check(both[0].provider === 'kuaimitu', 'route order follows the label table')
check(both[1].models[0].id === 'qwen3.8-flash', 'models are carried in the assigned order')

const mainOnly = routeSpecs({ KUAIMITU_API_KEY: ['gpt-6-astra'] })
check(mainOnly.length === 1, 'an absent ref yields no route')
check(
  routeSpecs({ KUAIMITU_API_KEY: [] }).length === 0,
  'an empty model list yields no route — the adapter refuses an empty catalog',
)
check(routeSpecs({}).length === 0, 'nothing assigned yields nothing')
check(
  routeSpecs({ SOME_OTHER_REF: ['x'] }).length === 0,
  'an unknown ref is ignored rather than given a made-up route id',
)

// --- model shapes ----------------------------------------------------------
check(MODEL_SPECS['qwen3.8-flash'].thinkingLevelMap?.off === null, 'qwen keeps its thinking map (off → null)')
check(modelSpecOf('never-heard-of-it').input.join() === 'text', 'an unknown model defaults to text-only')
check(modelSpecOf('never-heard-of-it').contextWindow === 262144, 'an unknown model gets the adapter default window')
check(
  modelSpecOf('qwen3.8-flash').contextWindow === 600_000,
  'qwen keeps its declared 600k window',
)
check(
  modelSpecOf('gpt-6-astra').input.includes('image'),
  'a vision route keeps the image modality',
)

// --- dated snapshots inherit their family ---------------------------------
//
// The station serves `deepseek-v4.1-flash-1017` beside `deepseek-v4.1-flash` and
// tags only the base name (Vision,1M). An exact-id-only lookup dropped the
// snapshot to the conservative default, so the picker advertised 262K and no
// image on a model measured accepting one. These assertions pin the fix.
check(familyOf('deepseek-v4.1-flash-1017') === 'deepseek-v4.1-flash', 'a dated snapshot resolves to its family')
check(familyOf('deepseek-v4.1-flash') === undefined, 'an exact id is not its own family')
check(familyOf('deepseek-v40-something') === undefined, 'a prefix must end at a dash boundary')
check(familyOf('never-heard-of-it') === undefined, 'an unrelated id has no family')

const snapshot = modelSpecOf('deepseek-v4.1-flash-1017')
check(snapshot.id === 'deepseek-v4.1-flash-1017', 'the snapshot keeps its own upstream id')
check(snapshot.contextWindow === 1_000_000, 'the snapshot inherits the family 1M window, not the 262K default')
check(snapshot.input.includes('image'), 'the snapshot inherits the family image modality')

// The three 1M models the station tags, and the one it tags text-only.
for (const id of ['gpt-6-astra', 'gpt-6.1-sol', 'glm-5.3-flash', 'deepseek-v4.1-flash', 'deepseek-v4-pro']) {
  check(modelSpecOf(id).contextWindow === 1_000_000, `${id} is served with its station-tagged 1M window`)
}
check(modelSpecOf('deepseek-v4-pro').input.join() === 'text', 'deepseek-v4-pro is text-only — the station does not tag it Vision')
check(modelSpecOf('glm-5.3-flash').input.includes('image'), 'glm-5.3-flash keeps image input — station tags it Vision')

// --- the pi-ai descriptor --------------------------------------------------
const descriptor = toPiModel(modelSpecOf('qwen3.8-flash'), 'kuaimitu-qianwen')
check(descriptor.id === 'qwen3.8-flash', 'the descriptor carries the upstream id')
check(descriptor.provider === 'kuaimitu-qianwen', 'the descriptor is stamped with its route, not its id')
check(descriptor.baseUrl === BASE_URL, 'the descriptor targets the station base URL')
check(descriptor.api === 'openai-completions', 'the descriptor speaks the OpenAI-completions protocol')
check(descriptor.reasoning === true, 'a model with a thinking map advertises reasoning')
check(
  descriptor.compat.supportsReasoningEffort === false,
  'qwen does not claim an effort field — it dispatches thinking as enable_thinking',
)
const plain = toPiModel(modelSpecOf('deepseek-v4-pro'), 'kuaimitu')
check(plain.reasoning === false, 'a model with no thinking map does not advertise reasoning')
check('thinkingLevelMap' in plain === false, 'a model with no thinking map carries no level map')
check(plain.cost.input === 0, 'cost is reported as zero rather than invented')

// --- reasoning efforts ------------------------------------------------------
//
// The station's DSH guide only documents gpt-6.1-sol's efforts; the flash
// family's levels were measured with tiny requests. `off` must remain offered
// as "send no reasoning_effort" (an absent map entry), not mapped to a wire
// value that would change the default request.
const flashDescriptor = toPiModel(modelSpecOf('deepseek-v4.1-flash'), 'kuaimitu')
check(flashDescriptor.reasoning === true, 'deepseek-v4.1-flash advertises reasoning')
check(
  JSON.stringify(getSupportedThinkingLevels(flashDescriptor))
    === JSON.stringify(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']),
  'deepseek-v4.1-flash offers off plus every measured effort level',
)
check(
  flashDescriptor.thinkingLevelMap.off === undefined,
  'deepseek-v4.1-flash off stays absent so no reasoning_effort is sent',
)
check(
  flashDescriptor.compat.supportsReasoningEffort === true,
  'deepseek-v4.1-flash dispatches efforts through reasoning_effort',
)
const flashSnapshot = toPiModel(modelSpecOf('deepseek-v4.1-flash-1017'), 'kuaimitu')
check(
  JSON.stringify(getSupportedThinkingLevels(flashSnapshot)) === JSON.stringify(getSupportedThinkingLevels(flashDescriptor)),
  'the dated flash snapshot inherits the thinking map',
)
const solDescriptor = toPiModel(modelSpecOf('gpt-6.1-sol'), 'kuaimitu')
check(solDescriptor.reasoning === true, 'gpt-6.1-sol advertises reasoning')
check(
  JSON.stringify(getSupportedThinkingLevels(solDescriptor))
    === JSON.stringify(['off', 'low', 'medium', 'high', 'xhigh', 'max']),
  'gpt-6.1-sol follows the documented efforts and withholds minimal',
)

// --- the profile shape the adapter reads ----------------------------------
const profileMod = load('src/host/runtime-profile.ts')
const profiles = profileMod.toProfile(both[0], { __provider: true })
check(profiles instanceof Map && profiles.size === 1, 'a profile map holds exactly one route')
const profile = profiles.get('kuaimitu')
check(profile.provider === 'kuaimitu', 'the profile names its route')
check(profile.piProvider !== undefined, 'the profile carries the assembled provider')
check(profile.modelErrors instanceof Map, 'modelErrors is a Map — the adapter calls .get on it')
check(profile.configuredMaxTokens instanceof Map, 'configuredMaxTokens is a Map')
check(
  typeof profile.streamIdleTimeoutMs === 'number' && profile.streamIdleTimeoutMs > 0,
  'the profile declares a positive idle timeout',
)
check(
  typeof profile.requestImagePixelBudget === 'number',
  'the profile declares an image pixel budget',
)

console.log(failures.length === 0
  ? '\nverify:runtime — all checks passed'
  : `\nverify:runtime — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
