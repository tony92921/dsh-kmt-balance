/**
 * Prove the settings-namespace precondition against the REAL schemastery.
 *
 * The Models page renders a provider only when its `settingsNs` exists in
 * `settings.describe()`. That list is built from `volatileForm(schema)`, and a
 * schema whose projected field set is empty contributes NOTHING — which is
 * exactly how an earlier `z.object({})` Config made the routes invisible:
 * `settingsNs-present=false` in the trace.
 *
 * The predicate is copied verbatim from `dsh-settings/lib/index.js` so what is
 * tested here is the Host's own rule, not a paraphrase.
 *
 * Usage: node scripts/verify-volatile-form.mjs
 */

import z from '@deepseek-ai/schemastery'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

/** The Host's filter, verbatim. */
function volatileForm(schema) {
  if (schema.meta.volatile) return z.any()
  if (schema.type === 'object') {
    const dict = Object.fromEntries(Object.entries(schema.dict ?? {}).flatMap(([key, child]) => {
      const field = volatileForm(child)
      return field === void 0 ? [] : [[key, field]]
    }))
    return Object.keys(dict).length === 0 ? void 0 : z.object(dict)
  }
}

// --- what the Host refuses ------------------------------------------------
check(
  volatileForm(z.object({})) === undefined,
  'z.object({}) projects to undefined — that Config contributes NO namespace',
)
check(
  volatileForm(z.object({ flag: z.boolean().default(true) })) === undefined,
  'a NON-volatile field is invisible too — volatile() is required',
)

// --- what the shipped Config must do -------------------------------------
const shipped = z.object({
  showComposerDock: z.boolean().default(true).volatile().description('x'),
})
check(volatileForm(shipped) !== undefined, 'the shipped Config projects to a form — it earns a namespace')

const resolved = shipped({})
check(typeof resolved.showComposerDock?.get === 'function', 'the volatile field resolves to a live reference')
check(resolved.showComposerDock.get() === true, 'that reference returns the declared default')

console.log(failures.length === 0
  ? '\nverify:volatile — all checks passed'
  : `\nverify:volatile — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
