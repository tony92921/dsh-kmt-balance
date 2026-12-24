/**
 * Compatibility guard for a DSH upgrade.
 *
 * DSH refuses a plugin whose declared requirements reject the running version,
 * and it skips the bundle silently enough that the plugin simply disappears. This
 * asserts the three things that broke on the 0.2.x → 0.3.0-rc.1 upgrade, so the
 * next upgrade fails here instead of in the running application:
 *
 *  1. `engines.dsh` accepts the running installation and does not claim the next
 *     major;
 *  2. the shared client packages are externalised under BOTH the package root and
 *     the `/client` specifier — the 0.3 packages are `immediately` dynamic plugin
 *     packages whose `lib/client.js` has no ESM exports, so bundling one fails
 *     with MISSING_EXPORT;
 *  3. the stylesheet tag uses the current `data-plugin` + `data-path` pair and
 *     not the retired `data-plugin-css`.
 *
 * Usage: node scripts/verify-dsh-compat.mjs [--runtime <version>]
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

let semver
try {
  semver = (await import('semver')).default
} catch {
  semver = undefined
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

// --- 1. declared requirements ---------------------------------------------
console.log('\nengines')

const dshRange = pkg.engines?.dsh
check(typeof dshRange === 'string' && dshRange !== '', 'declares engines.dsh')

if (semver === undefined) {
  console.log('  (semver unavailable — version ranges not evaluated)')
} else {
  // The running installation this plugin targets. Kept as a constant because the
  // point is to pin the contract, not to track the user's install: bump it when
  // the plugin is ported to a new DSH line.
  const TARGET = '0.3.0-rc.1'
  console.log(`  (target runtime ${TARGET})`)
  check(semver.satisfies(TARGET, dshRange), `engines.dsh accepts ${TARGET}`)
  check(
    !semver.satisfies('0.4.0', dshRange),
    'engines.dsh does not claim the next major (0.4.0)',
  )
  check(
    !semver.satisfies('0.2.0-rc.2', dshRange),
    'engines.dsh no longer claims the pre-upgrade line',
  )
}

// --- 2. shared client packages must stay external in both spellings -------
console.log('\nclient externals')

const config = fs.readFileSync(path.join(root, 'build/config.ts'), 'utf8')
for (const name of ['ui-slots', 'ui-primitives', 'ui-dockkit']) {
  const rootSpec = `'@deepseek-ai/dsh-client-${name}'`
  const clientSpec = `'@deepseek-ai/dsh-client-${name}/client'`
  check(config.includes(rootSpec), `${name} externalised at the package root`)
  check(config.includes(clientSpec), `${name} externalised at /client`)
}

// --- 3. stylesheet tag attributes ----------------------------------------
console.log('\nstylesheet identity')

const styles = fs.readFileSync(path.join(root, 'src/client/styles.ts'), 'utf8')
// Strip line comments first: the file documents the retired attribute by name on
// purpose (so the reason for the change is discoverable), and a raw substring
// test would flag that explanation as a regression.
const stylesCode = styles
  .split(/\r?\n/)
  .map((line) => line.replace(/\/\/.*$/, ''))
  .join('\n')
check(!/pluginCss/.test(stylesCode), 'src no longer sets the retired data-plugin-css')
check(!/data-plugin-css/.test(stylesCode), 'src no longer selects on data-plugin-css (comments excluded)')
check(/dataset\.plugin\s*=/.test(stylesCode), 'stylesheet sets data-plugin')
check(/dataset\.path\s*=/.test(stylesCode), 'stylesheet sets data-path')

// A built bundle must agree with the source, or the check above passes while the
// shipped artifact still carries the old attribute.
const built = path.join(root, 'lib/client.js')
if (fs.existsSync(built)) {
  const bundle = fs.readFileSync(built, 'utf8')
  check(!bundle.includes('pluginCss'), 'built client.js carries no data-plugin-css')
  check(bundle.includes('dataset.plugin'), 'built client.js sets data-plugin')
  check(bundle.includes('dataset.path'), 'built client.js sets data-path')
} else {
  console.log('  (lib/client.js absent — build first to check the artifact)')
}

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed:`)
  for (const failure of failures) console.error(` - ${failure}`)
  process.exit(1)
}
console.log('verify:dsh-compat — all checks passed')
