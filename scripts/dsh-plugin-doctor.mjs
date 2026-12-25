/**
 * dsh-plugin-doctor — inspect / disable / remove plugins, with backups.
 *
 * WHY THIS EXISTS
 * ---------------
 * When a plugin crashes DSH at load time, the host may no longer boot, and
 * hand-editing config under pressure is how a bad evening gets worse. This
 * script does one narrow job safely and idempotently.
 *
 * IMPORTANT — WHERE PLUGINS ACTUALLY LIVE
 * ---------------------------------------
 * For plugins installed via `dsh plugin add`, the authoritative registration is
 * the profile's `package.json` `"dsh"."profile"."bundles"` array, NOT
 * `cordis.patch.yml`. The patch file only holds id-targeted *overrides*
 * (`- id: ... config: ...`), which is why a freshly installed plugin often
 * shows no patch row at all.
 *
 * So `--list` reports BOTH: bundles (the real list) and patch rows (overrides).
 * `--disable`/`--remove` operate on bundles by default, since removing a patch
 * override does not stop the bundled plugin from loading — operating on the
 * wrong one is precisely how a "remove" fails to fix a crash.
 *
 * USAGE
 * -----
 *   node scripts/dsh-plugin-doctor.mjs --profile desktop --list
 *   node scripts/dsh-plugin-doctor.mjs --profile desktop --backups
 *   node scripts/dsh-plugin-doctor.mjs --profile desktop --disable <id-or-bundle>
 *   node scripts/dsh-plugin-doctor.mjs --profile desktop --remove  <id-or-bundle>
 *   node scripts/dsh-plugin-doctor.mjs --profile desktop --restore <backup-file>
 *
 * --disable  removes the bundle entry (keeping its dependency + patch config,
 *            so re-adding is one step); the plugin stops loading.
 * --remove   drops the bundle entry AND deletes node_modules/<pkg>.
 * --restore  copies a `.bak-*` snapshot back over the live package.json.
 *
 * Every mutation writes `<file>.bak-<timestamp>` first. Node built-ins only —
 * see the note on the YAML scanner below; nothing leaves the profile dir.
 *
 * @module dsh-kmt-connect/scripts/dsh-plugin-doctor
 */

import { readFile, writeFile, copyFile, readdir, rm, access } from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'
import os from 'node:os'

/** Parse `--key value` / `--flag` pairs into a plain object. */
function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) out[key] = true
    else { out[key] = next; i += 1 }
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const profile = typeof args.profile === 'string' ? args.profile : 'desktop'
/**
 * Profile root resolution.
 *
 * Normally `<home>/.dsh/profiles/<profile>`. `DSH_PROFILE_ROOT` overrides the
 * `<home>/.dsh/profiles` prefix, which exists so the suite under `scripts/`
 * can exercise disable/remove against a fixture without touching the real
 * profile. Recovery tooling that cannot be tested is not recovery tooling.
 */
const PROFILES_ROOT = process.env.DSH_PROFILE_ROOT ?? path.join(os.homedir(), '.dsh', 'profiles')
const PROFILE_DIR = path.join(PROFILES_ROOT, profile)
const PATCH_PATH = path.join(PROFILE_DIR, 'cordis.patch.yml')
const PKG_PATH = path.join(PROFILE_DIR, 'package.json')
const PATCH_DIR = path.dirname(PATCH_PATH)
const PATCH_NAME = path.basename(PATCH_PATH)

const exists = async (p) => {
  try { await access(p, constants.F_OK); return true } catch { return false }
}

/** Stable local timestamp for backup suffixes (`20261010-104233`). */
function stampNow() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

/**
 * Write `<file>.bak-<stamp>` next to the live file and return the new path.
 * Works for both package.json and cordis.patch.yml.
 * @param {string} target - Absolute path of the file being mutated.
 */
async function backup(target) {
  const dir = path.dirname(target)
  const base = path.basename(target)
  const out = path.join(dir, `${base}.bak-${stampNow()}`)
  await copyFile(target, out)
  return out
}

/** Read the patch as UTF-8 text; null when absent (nothing loaded, nothing to fix). */
async function readPatch() {
  if (!(await exists(PATCH_PATH))) return null
  return readFile(PATCH_PATH, 'utf8')
}

/**
 * Strip surrounding quotes and collapse a YAML scalar into a JS value.
 * Handles `true`/`false`/numbers/`null` plus quoted strings; everything else
 * stays a trimmed string. Deliberately small: patch files are scalar-shaped.
 */
function scalar(raw) {
  const text = String(raw).trim()
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    return text.slice(1, -1)
  }
  if (text === 'true') return true
  if (text === 'false') return false
  if (text === 'null' || text === '~' || text === '') return null
  if (/^-?\d+$/.test(text)) return Number(text)
  if (/^-?\d*\.\d+$/.test(text)) return Number(text)
  return text
}

/**
 * Recognise a line that opens an insert row, returning its key or undefined.
 * Accepts both `        - id: foo` (under an `insert:` block) and the
 * two-key form `    - id: foo` at the top level. `key` is the field being set.
 */
function keyLine(line, indent) {
  const match = new RegExp(`^\\s{${indent},${indent + 8}}-\\s+([A-Za-z_][\\w.-]*):\\s*(.*)$`).exec(line)
  return match === null ? undefined : { key: match[1], value: match[2] }
}

/**
 * Extract `insert` rows from patch text via line scanning.
 *
 * We avoid a general YAML parser on purpose. See module docblock: during
 * recovery, the tool must never fail on an unresolvable import. The trade-off
 * is that this understands the flat block style DSH writes (`- id:` rows with
 * `name:`/`config:`/flags beneath), not every YAML construct (anchors, flow
 * maps). Anything it cannot classify it reports as unknown rather than
 * silently rewriting.
 *
 * @param {string} text - Raw patch file content.
 * @returns {{ rows: object[], lines: string[], unknown: number[] }} Rows carry
 *   `id`, optional `name`, `disabled`, plus the source line span so edits can
 *   be surgical.
 */
function scanRows(text) {
  const lines = text.split(/\r?\n/)
  const rows = []
  const unknown = []
  let inInsert = false
  let current = undefined
  let lastKey = undefined

  /**
   * Where does `- ` sit on this line? Used to tell a genuine list item apart
   * from a continuation of a parent key (`models:` followed by `- id: x`).
   * @returns {number} column of the dash, or -1 when the line has none.
   */
  const dashCol = (line) => {
    const match = /^(\s*)- /.exec(line)
    return match === null ? -1 : match[1].length
  }

  /** Column at which the given key/value line starts. */
  const keyCol = (line) => (line.match(/^(\s*)/) ?? ['', ''])[1].length

  // Track nesting under container keys whose `- id:` children are data, not
  // plugins (`providers:` → `kuaimitu:` → `models:`). `- id:` below this indent
  // belongs to that data and must never be treated as an insert row. This is
  // the whole reason the real desktop profile has six model entries and zero
  // plugin-looking rows until this guard exists.
  const CONTAINER_KEYS = new Set(['providers', 'models', 'config', 'properties', 'env', 'headers', 'windows', 'fields'])
  // Subset that, when it appears INSIDE an insert row, still opens a data
  // subtree whose `- id:` children are models/params rather than plugins.
  const NESTED_ONLY_KEYS = new Set(['providers', 'models'])
  let nestIndent = -1
  // Dash column of the `- insert:` opener; child rows sit deeper than this.
  let insertDashCol = -1

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue

    const itemMatch = /^(\s*)([A-Za-z_][\w.-]*):\s*(.*)$/.exec(line)

    // Container keys whose `- id:` children are data rather than plugins
    // (`providers:` → `kuaimitu:` → `models:`). Only act on these when they sit
    // OUTSIDE an insert block: inside one, `config:`/`fields:` belong to the row
    // itself, and treating them as containers would end row detection at the
    // first row that carries config — dropping every subsequent plugin row.
    if (itemMatch !== null && CONTAINER_KEYS.has(itemMatch[2]) && itemMatch[3].trim() === '' && !inInsert) {
      nestIndent = keyCol(line)
      inInsert = false
      continue
    }
    // Inside an insert block, only genuinely nested collections
    // (`providers:`/`models:` under a provider's config) mask child rows.
    if (itemMatch !== null && NESTED_ONLY_KEYS.has(itemMatch[2]) && itemMatch[3].trim() === '' && inInsert) {
      nestIndent = keyCol(line)
      continue
    }
    // Any key shallower than the enclosing nesting exits that subtree.
    if (nestIndent >= 0 && itemMatch !== null && keyCol(line) <= nestIndent) nestIndent = -1

    // A `- insert:` line is itself a list item: its dash column tells us where
    // child rows begin. Checking this BEFORE the generic key handling matters —
    // otherwise the "line starts at column 0 → end insert block" rule fires on
    // the very line that opens it, and every row is missed.
    if (/^\s*-\s*insert:\s*$/.test(line)) {
      inInsert = true
      insertDashCol = dashCol(line)
      continue
    }
    if (/^\s*insert:\s*$/.test(line)) { inInsert = true; insertDashCol = -1; continue }
    if (/^\S/.test(line) && itemMatch !== null && nestIndent < 0) { inInsert = false; continue }

    const item = keyLine(line, 4)
    if (item !== undefined) {
      const col = dashCol(line)
      // Inside a nested subtree (`providers:`/`models:`) → never an insert row.
      if (nestIndent >= 0 && col > nestIndent) continue
      // A dash deeper than the `- insert:` opener means a new row in its list.
      // Deriving the threshold from the opener (rather than hard-coding 8)
      // keeps this correct for both the nested (`insert:` at 2) and the
      // top-level (`- insert:` at 0, rows at 4) layouts DSH emits.
      if (item.key === 'id' && inInsert && col > insertDashCol) {
        if (current !== undefined) rows.push(current)
        // Start each row clean: the previous row's `name` must not leak in,
        // and any nesting we were tracking ended at this dedent.
        current = { id: String(scalar(item.value ?? '')), lineStart: i, lineEnd: i, disabled: false }
        nestIndent = -1
        lastKey = 'id'
        continue
      }
      if (nestIndent < 0) unknown.push(i + 1)
      continue
    }

    if (current === undefined) continue
    const field = new RegExp('^\\s+([A-Za-z_][\\w.-]*):\\s*(.*)$').exec(line)
    if (field !== null) {
      const [, key, value] = field
      if (key === 'name' && /^\S/.test(line) === false) current.name = String(scalar(value))
      if (key === 'disabled') current.disabled = scalar(value) === true
      lastKey = key
      current.lineEnd = i
      continue
    }
    // Continuation of the previous key (multi-line scalar): extend the span.
    if (lastKey !== undefined && /^\s+\S/.test(line)) current.lineEnd = i
  }
  if (current !== undefined) rows.push(current)
  return { rows: rows.filter((r) => r.id !== '' && r.id !== 'undefined'), lines, unknown }
}

/** Render a row for terminal display. */
function describe(row) {
  const bits = []
  if (row.disabled) bits.push('disabled')
  if (row.name !== undefined) bits.push(row.name)
  return `${row.id}${bits.length > 0 ? `  [${bits.join(', ')}]` : ''}`
}

/**
 * Read and parse the profile's package.json.
 * @returns {Promise<object|null>} Parsed doc, or null when absent.
 */
async function readPkg() {
  if (!(await exists(PKG_PATH))) return null
  return JSON.parse(await readFile(PKG_PATH, 'utf8'))
}

/** The `dsh.profile.bundles` array, or [] when unregistered. */
function bundlesOf(doc) {
  const list = doc?.dsh?.profile?.bundles
  return Array.isArray(list) ? list : []
}

/** All bundle names plus patch-row ids — i.e. everything the user could target. */
async function allTargets() {
  const names = []
  const doc = await readPkg()
  for (const bundle of bundlesOf(doc)) if (typeof bundle === 'string') names.push(bundle)
  const text = await readPatch()
  if (text !== null) for (const row of scanRows(text).rows) names.push(row.id)
  return [...new Set(names)]
}

async function cmdList() {
  console.log(`profile: ${profile}`)
  console.log(`dir:     ${PROFILE_DIR}`)

  const doc = await readPkg()
  if (doc === null) console.log(`\nno package.json at ${PKG_PATH}`)
  else {
    const bundles = bundlesOf(doc)
    const deps = doc.dependencies ?? {}
    console.log(`\n${bundles.length} bundle(s) -- the authoritative plugin list:`)
    if (bundles.length === 0) console.log('  (none)')
    for (const bundle of bundles) {
      const version = typeof deps[bundle] === 'string' ? deps[bundle] : '(version not in dependencies)'
      const present = await exists(path.join(PROFILE_DIR, 'node_modules', ...String(bundle).split('/')))
      console.log(`  - ${bundle}`)
      console.log(`      version: ${version}`)
      console.log(`      installed: ${present ? 'yes' : 'NO (directory missing!)'}`)
    }
  }

  const text = await readPatch()
  const { rows, unknown } = text === null
    ? { rows: [], unknown: [] }
    : scanRows(text)
  console.log(`\n${rows.length} patch override row(s) in cordis.patch.yml:`)
  if (rows.length === 0) console.log('  (none)')
  else for (const row of rows) console.log(`  - ${describe(row)}`)
  if (unknown.length > 0) console.log(`\n${unknown.length} unrecognised patch line(s) left untouched: ${unknown.join(', ')}`)

  console.log('\nTip: bundles are what actually load. Use --disable/--remove with a BUNDLE name.')
}

async function cmdBackups() {
  const files = await readdir(PROFILE_DIR).catch(() => [])
  const backups = files.filter((f) => f.startsWith(`${PATCH_NAME}.bak-`) || f.startsWith('package.json.bak-')).sort().reverse()
  if (backups.length === 0) { console.log(`no backups in ${PROFILE_DIR}`); return }
  console.log(`backups (newest first) in ${PROFILE_DIR}:`)
  for (const f of backups) console.log(`  ${f}`)
}

/**
 * Look up a target: prefer a bundle entry, fall back to a patch row id.
 * @returns {Promise<{ kind: 'bundle'|'patch', name: string, doc: object, row?: object }>}
 */
async function requireTarget(targetId) {
  const doc = await readPkg()
  if (doc !== null && bundlesOf(doc).includes(targetId)) {
    return { kind: 'bundle', name: targetId, doc }
  }
  const text = await readPatch()
  if (text !== null) {
    const row = scanRows(text).rows.find((r) => r.id === targetId)
    if (row !== undefined) return { kind: 'patch', name: targetId, doc, row }
  }
  console.error(`no bundle or patch row named "${targetId}".`)
  const options = await allTargets()
  if (options.length > 0) console.error(`available targets:\n  ${options.join('\n  ')}`)
  process.exit(1)
}

async function cmdDisable(targetId) {
  const target = await requireTarget(targetId)

  if (target.kind === 'bundle') {
    // Removing from `bundles` stops it loading; dependency entry is kept so
    // re-enabling later does not require a reinstall.
    const backupPath = await backup(PKG_PATH)
    const list = bundlesOf(target.doc)
    target.doc.dsh.profile.bundles = list.filter((b) => b !== targetId)
    await writeFile(PKG_PATH, `${JSON.stringify(target.doc, null, 2)}\n`, 'utf8')
    console.log(`backup:   ${backupPath}`)
    console.log(`disabled: ${targetId}  (removed from dsh.profile.bundles)`)
    console.log('Its dependency entry is kept, so you can re-add it without reinstalling.')
    console.log('Restart DSH to apply.')
    return
  }

  if (target.row.disabled) { console.log(`"${targetId}" already disabled. Nothing to do.`); return }
  const backupPath = await backup(PATCH_PATH)
  const text = await readPatch()
  const lines = text.split(/\r?\n/)
  const pad = ' '.repeat(indentOf(lines, target.row.lineStart) + 2)
  lines.splice(target.row.lineEnd + 1, 0, `${pad}disabled: true`)
  await writeFile(PATCH_PATH, lines.join('\n'), 'utf8')
  console.log(`backup:   ${backupPath}`)
  console.log(`disabled: ${targetId}`)
  console.log('Restart DSH to apply.')
}

/** Delete the package directory under node_modules, tolerating scoped names. */
async function removePackageDir(name) {
  if (typeof name !== 'string' || name === '') { console.log('  (no package name to delete)'); return }
  const dir = path.join(PROFILE_DIR, 'node_modules', ...name.split('/'))
  if (await exists(dir)) {
    await rm(dir, { recursive: true, force: true })
    console.log(`  deleted node_modules/${name}`)
    return
  }
  console.log(`  node_modules/${name} already absent`)
}

async function cmdRemove(targetId) {
  const target = await requireTarget(targetId)

  if (target.kind === 'bundle') {
    const backupPath = await backup(PKG_PATH)
    // Drop from bundles AND dependencies, then delete the extracted package.
    const list = bundlesOf(target.doc)
    target.doc.dsh.profile.bundles = list.filter((b) => b !== targetId)
    if (target.doc.dependencies !== undefined && target.doc.dependencies !== null) {
      delete target.doc.dependencies[targetId]
    }
    await writeFile(PKG_PATH, `${JSON.stringify(target.doc, null, 2)}\n`, 'utf8')
    console.log(`backup:  ${backupPath}`)
    console.log(`removed bundle "${targetId}" (bundles + dependencies)`)
    await removePackageDir(targetId)
    console.log('Restart DSH to apply.')
    return
  }

  const backupPath = await backup(PATCH_PATH)
  const text = await readPatch()
  const lines = text.split(/\r?\n/)
  lines.splice(target.row.lineStart, target.row.lineEnd - target.row.lineStart + 1)
  await writeFile(PATCH_PATH, lines.join('\n'), 'utf8')
  console.log(`backup:  ${backupPath}`)
  console.log(`removed patch row "${targetId}"`)
  if (target.row.name !== undefined) await removePackageDir(target.row.name)
  console.log('Restart DSH to apply.')
}

async function cmdRestore(backupName) {
  // Decide which live file a backup belongs to by its prefix, so restoring a
  // package.json backup never overwrites cordis.patch.yml (and vice versa).
  const isPkg = backupName.startsWith('package.json.bak-')
  const live = isPkg ? PKG_PATH : PATCH_PATH
  const source = path.isAbsolute(backupName) ? backupName : path.join(PROFILE_DIR, backupName)
  if (!(await exists(source))) { console.error(`backup not found: ${source}`); process.exit(1) }
  const safety = await backup(live)
  await copyFile(source, live)
  console.log(`pre-restore safety backup: ${safety}`)
  console.log(`restored ${source} -> ${path.basename(live)}`)
  console.log('Restart DSH to apply.')
}

const main = async () => {
  if (args.list) return cmdList()
  if (args.backups) return cmdBackups()
  if (args.disable) return cmdDisable(String(args.disable))
  if (args.remove) return cmdRemove(String(args.remove))
  if (args.restore) return cmdRestore(String(args.restore))
  console.log('usage: node scripts/dsh-plugin-doctor.mjs --profile desktop')
  console.log('         --list | --backups | --disable <id> | --remove <id> | --restore <backup>')
}

await main()
