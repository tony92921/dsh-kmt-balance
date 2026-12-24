/**
 * Reproduce `resolveImageRequestBudget` against the plugin's profile.
 *
 * The failure this guards against is silent: a profile missing one field makes
 * the adapter compute `NaN`, and the user only sees
 *
 * > Image request maxImageBytes must be a positive integer.
 *
 * The formula below is copied verbatim from `dsh-llm-pi-ai` so the assertions run
 * the Host's own arithmetic instead of a paraphrase. Any profile field the
 * resolver reads must be present and positive, or an image turn cannot start.
 *
 * Usage: node scripts/verify-image-budget.mjs
 */

import fs from 'node:fs'
import ts from 'typescript'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

// --- load the plugin's profile builder ------------------------------------
const source = fs.readFileSync('src/host/runtime-profile.ts', 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const mod = {}
new Function('require', 'exports', 'module', compiled)(() => ({}), mod, { exports: mod })
const { toProfile } = mod

const route = { provider: 'kuaimitu', displayName: 'kuaimitu', ref: 'KUAIMITU_API_KEY', models: [] }
const profiles = toProfile(route, { __provider: true })
const profile = profiles.get('kuaimitu')

check(profile !== undefined, 'toProfile() returns the route entry')

// --- the Host's own resolver, verbatim -----------------------------------
function resolveImageRequestBudget(model, profile) {
  const resize = model.inputLimits?.images?.resize
  const maxWidth = profile.requestImageMaxDimension ?? resize?.maxWidth
  const maxHeight = profile.requestImageMaxDimension ?? resize?.maxHeight
  const catalogBytes = resize?.maxBytes === undefined ? undefined : Math.floor(resize.maxBytes / 4) * 3
  const allocatedBytes = Math.floor(profile.maxRequestImageBytes / profile.requestImageBudgetCount / 4) * 3
  const maxImageBytes = Math.min(allocatedBytes, profile.maxImageBytes ?? catalogBytes ?? 1048576)
  if (maxImageBytes < 1) throw new Error('pi-ai image byte budget cannot encode a nonempty base64 image')
  return {
    maxPixels: profile.requestImagePixelBudget,
    maxImageBytes,
    ...maxWidth === undefined ? {} : { maxWidth },
    ...maxHeight === undefined ? {} : { maxHeight },
  }
}

/** `checkedInteger` from dsh-attachment-local, verbatim. */
function checkedInteger(value, name) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`)
  }
  return value
}

// --- the budget must survive the resolver and the attachment validator ----
let budget
try {
  budget = resolveImageRequestBudget({}, profile)
  check(true, 'resolveImageRequestBudget() does not throw')
} catch (error) {
  check(false, `resolveImageRequestBudget() does not throw — ${error.message}`)
}

if (budget !== undefined) {
  check(Number.isSafeInteger(budget.maxImageBytes), 'maxImageBytes is a safe integer')
  check(budget.maxImageBytes > 0, 'maxImageBytes is positive')
  check(Number.isSafeInteger(budget.maxPixels) && budget.maxPixels > 0, 'maxPixels is a positive integer')

  // The exact validator that produced the user-visible error.
  try {
    checkedInteger(budget.maxImageBytes, 'Image request maxImageBytes')
    checkedInteger(budget.maxImageBytes, 'Image request imageTargetBytes')
    check(true, 'the attachment validator accepts the resolved budget')
  } catch (error) {
    check(false, `the attachment validator accepts the resolved budget — ${error.message}`)
  }

  // The resolver must not silently fall back to the built-in default: a profile
  // that supplies nothing would still "work" here while ignoring the plugin.
  check(
    budget.maxImageBytes !== 1048576 || profile.maxImageBytes === 1048576,
    'the byte cap comes from the profile, not only from the fallback',
  )
}

// --- every field the resolver reads must be present ----------------------
console.log('\nprofile fields the resolver reads')
for (const field of ['maxRequestImageBytes', 'requestImageBudgetCount', 'requestImagePixelBudget', 'maxImageBytes']) {
  const value = profile[field]
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0,
    `${field} is a positive integer (${String(value)})`,
  )
}

// A config-style name here would be invisible to the adapter. This is the exact
// mistake that produced the error, so it is asserted rather than documented.
check(
  !('requestImageMaxBytes' in profile),
  'the profile does not carry the config name requestImageMaxBytes',
)

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed:`)
  for (const failure of failures) console.error(` - ${failure}`)
  process.exit(1)
}
console.log('verify:image-budget — all checks passed')
