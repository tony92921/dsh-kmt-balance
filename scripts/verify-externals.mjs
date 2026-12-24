/**
 * Guard the built artifacts against the failures that actually matter here.
 *
 * 1. The pi-ai packages must be STATIC imports. A Cordis plugin's bare
 *    specifiers are resolved by the Loader through
 *    `internal.import(specifier, bareModuleBaseUrl)`; a dynamic `import()` does
 *    NOT go through it and fails against the profile, which does not contain
 *    these packages. That is not a style preference — it is the difference
 *    between the routes registering and silently not existing at all.
 * 2. They must not be BUNDLED: a second copy of the library would make its
 *    `instanceof LlmError` checks fail against the Host's copy.
 * 3. The registration must carry an empty `settingsPath` (no 删除 button) and
 *    `declared: false` (no 自定义 tag).
 *
 * Usage: node scripts/verify-externals.mjs
 */

import fs from 'node:fs'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

const host = fs.readFileSync('lib/index.js', 'utf8')

// --- 1 & 2. static, unbundled imports -------------------------------------
const topLevel = host.split('\n').filter((line) => /^import\s/.test(line))

check(
  topLevel.some((line) => line.includes('@deepseek-ai/dsh-llm-pi-ai')),
  'dsh-llm-pi-ai is a STATIC import — a dynamic import() bypasses the Loader',
)
check(
  topLevel.some((line) => line.includes('@earendil-works/pi-ai')),
  'pi-ai is a static import for the same reason',
)
check(
  topLevel.some((line) => line.includes('openai-completions.lazy')),
  'the OpenAI-completions protocol is a static import',
)
check(
  !/import\(\s*["']@deepseek-ai\/dsh-llm-pi-ai["']\s*\)/.test(host),
  'no dynamic import of dsh-llm-pi-ai anywhere in the bundle',
)
check(
  !/import\(\s*["']@earendil-works\/pi-ai/.test(host),
  'no dynamic import of pi-ai anywhere in the bundle',
)

// A bundled copy would inline the library's own source: these strings come from
// pi-ai internals and must not appear unless the package was inlined.
check(
  !host.includes('No API key for provider'),
  'pi-ai internals are not inlined into the bundle',
)
check(
  !host.includes('clampThinkingLevel'),
  'the thinking-level clamp is not inlined',
)

// --- 3. the registration facts --------------------------------------------
check(
  /settingsPath:\s*\[\]/.test(host),
  'the shipped bundle declares an empty settingsPath — this is what removes 删除',
)
check(
  /declared:\s*!1|declared:\s*false/.test(host),
  'the shipped bundle declares the route undeclared — no 自定义 tag',
)
check(
  host.includes('registerConfigurableProviders'),
  'the bundle registers a configurable-provider entry',
)
check(
  host.includes('registerAdapter'),
  'the bundle registers an adapter',
)

// --- 4. the client bundle is still a loader factory -----------------------
const client = fs.readFileSync('lib/client.js', 'utf8')
check(
  client.startsWith('window.__ModuleLoader__.load({'),
  'the client bundle still registers through the shell module loader',
)

console.log(failures.length === 0
  ? '\nverify:externals — all checks passed'
  : `\nverify:externals — ${failures.length} failing`)
process.exit(failures.length === 0 ? 0 : 1)
