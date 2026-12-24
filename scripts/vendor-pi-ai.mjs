/**
 * Vendor the pi-ai packages this plugin imports at runtime, at the EXACT
 * versions the installed Host carries.
 *
 * ## Why vendoring is necessary here
 *
 * A Cordis plugin's bare specifiers are NOT resolved by Node against the profile
 * — they resolve from the plugin's own location. The installed profile's
 * `node_modules` contains neither `@deepseek-ai/dsh-llm-pi-ai` nor
 * `@earendil-works/pi-ai`, so a static `import` of either fails with
 * `MODULE_NOT_FOUND` and the plugin never registers anything.
 *
 * `dsh-qwen-connect` solves this by shipping its own `dist/node_modules`, which
 * is why a plugin can import these packages at all. This script does the same,
 * but takes the files from the Host archive so the versions are guaranteed to
 * match the Host's:
 *
 * | package                | Host      | qwen-connect's copy |
 * |------------------------|-----------|---------------------|
 * | @deepseek-ai/dsh-llm-pi-ai | 0.2.1-rc.5 | 0.1.5-rc.2 (stale) |
 * | @earendil-works/pi-ai      | 1.1.0      | 0.85.1 (stale)      |
 *
 * Copying the stale pair would trade a load failure for a protocol mismatch that
 * only shows up as a malformed request, so the Host archive is the only source.
 *
 * Usage: node scripts/vendor-pi-ai.mjs
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const ASAR = 'C:/Users/liangzicong/AppData/Local/Programs/DeepSeek Harness/resources/app.asar'

/** Where the vendored tree lands, inside the published `lib/`. */
const OUT = path.join(ROOT, 'lib', 'node_modules')

/** The packages to copy, with the prefixes that make up their dependency closure. */
const PACKAGES = [
  { dir: '/dsh/node_modules/@deepseek-ai/dsh-llm-pi-ai', target: '@deepseek-ai/dsh-llm-pi-ai' },
  { dir: '/dsh/node_modules/@earendil-works/pi-ai', target: '@earendil-works/pi-ai' },
]

const archive = fs.readFileSync(ASAR)
const headerLen = archive.readUInt32LE(12)
const header = JSON.parse(archive.subarray(16, 16 + headerLen).toString())
const base = 8 + archive.readUInt32LE(4)

/** Every file entry in the archive, as (path, node). */
const entries = []
function walk(node, prefix = '') {
  for (const [key, value] of Object.entries(node.files ?? {})) {
    const full = `${prefix}/${key}`
    if (value.files) walk(value, full)
    else entries.push([full, value])
  }
}
walk(header)

const written = { files: 0, bytes: 0 }
const versions = {}

for (const { dir, target } of PACKAGES) {
  const prefix = `${dir}/`
  const picked = entries.filter(([full]) => full.startsWith(prefix))
  if (picked.length === 0) throw new Error(`no files under ${dir} in the archive`)

  for (const [full, node] of picked) {
    const relative = full.slice(prefix.length)
    const destination = path.join(OUT, target, relative)
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    const body = archive.subarray(base + Number(node.offset), base + Number(node.offset) + node.size)
    fs.writeFileSync(destination, body)
    written.files += 1
    written.bytes += body.length
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(OUT, target, 'package.json'), 'utf8'))
  versions[target] = manifest.version
  console.log(`${target} @ ${manifest.version} — ${picked.length} files`)
}

// pi-ai declares its own runtime deps; report any this copy does not carry so a
// missing import shows up here rather than at request time.
const piAiManifest = JSON.parse(
  fs.readFileSync(path.join(OUT, '@earendil-works/pi-ai/package.json'), 'utf8'),
)
const declared = Object.keys(piAiManifest.dependencies ?? {})
const missing = declared.filter((name) => {
  const candidate = path.join(OUT, '@earendil-works/pi-ai/node_modules', name)
  const hoisted = path.join(OUT, name)
  return !fs.existsSync(candidate) && !fs.existsSync(hoisted)
})
if (missing.length > 0) {
  console.log(`\npi-ai declares ${declared.length} dependencies; not vendored: ${missing.join(', ')}`)
  console.log('These must resolve from the Host at run time; verify them if a request fails.')
}

console.log(`\nvendored ${written.files} files, ${(written.bytes / 1024 / 1024).toFixed(2)} MiB -> ${OUT}`)
console.log(JSON.stringify(versions, null, 2))
