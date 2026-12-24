/**
 * Remove the two kuaimitu provider blocks from the desktop profile.
 *
 * They are now registered at runtime by the plugin, so leaving them in the
 * config would keep the Models page showing editable "custom providers" with
 * 编辑/删除 buttons — the exact outcome this change removes.
 *
 * The script edits by LINE RANGE delimited by markers it verifies first, and it
 * refuses to write anything unless the ranges match what it expects. A YAML
 * re-serialization was deliberately avoided: it would reflow the whole file and
 * destroy the hand-written comments this profile depends on.
 */

import fs from 'node:fs'
import path from 'node:path'

const file = path.join(process.env.USERPROFILE, '.dsh', 'profiles', 'desktop', 'cordis.patch.yml')
const lines = fs.readFileSync(file, 'utf8').split('\n')

/** 0-based find of the first line equal to `text`, from `from`. */
function find(text, from = 0) {
  for (let i = from; i < lines.length; i += 1) if (lines[i] === text) return i
  return -1
}

const providersAt = find('    providers:')
if (providersAt < 0) throw new Error('no `providers:` line found')

const mainAt = find('      kuaimitu:', providersAt)
const qianwenAt = find('      kuaimitu-qianwen:', providersAt)
const zaiAt = find('      zai-coding-cn:', providersAt)

if (mainAt < 0 || qianwenAt < 0 || zaiAt < 0) {
  throw new Error(`markers not found: main=${mainAt} qianwen=${qianwenAt} zai=${zaiAt}`)
}
if (!(providersAt < mainAt && mainAt < qianwenAt && qianwenAt < zaiAt)) {
  throw new Error(`unexpected order: providers=${providersAt} main=${mainAt} qianwen=${qianwenAt} zai=${zaiAt}`)
}
// Both kuaimitu blocks must be contiguous (main → qianwen → zai).
if (!(lines[mainAt].includes('kuaimitu') && lines[zaiAt].trimStart().startsWith('zai-coding-cn:'))) {
  throw new Error('the kuaimitu blocks are not the contiguous run before zai-coding-cn')
}

const removed = lines.slice(mainAt, zaiAt)
console.log(`removing lines ${mainAt + 1}..${zaiAt} (${removed.length} lines):`)
for (const line of removed) console.log('  - ' + line)
console.log(`keeping \`zai-coding-cn\` at line ${zaiAt + 1}`)

const next = [...lines.slice(0, mainAt), ...lines.slice(zaiAt)]
fs.writeFileSync(file, next.join('\n'), 'utf8')
console.log(`\nwrote ${file} (${lines.length} -> ${next.length} lines)`)
