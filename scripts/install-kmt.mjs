/**
 * Install a packed tarball into the desktop profile without shelling out to
 * tar (Git Bash's tar reads `D:\` as a remote host).
 *
 * Usage: node install-kmt.mjs <tarball> [--dry]
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tarball = process.argv[2]
const dry = process.argv.includes('--dry')
if (!tarball || !existsSync(tarball)) {
  console.error('usage: node install-kmt.mjs <tarball.tgz> [--dry]')
  process.exit(2)
}

const profile = join(process.env.USERPROFILE, '.dsh', 'profiles', 'desktop', 'node_modules', 'dsh-kmt-balance')
const stage = mkdtempSync(join(tmpdir(), 'kmt-install-'))

/** Extract with an explicit -C so no path is ever read as a remote host. */
execFileSync('tar', ['-xzf', tarball, '-C', stage], { stdio: 'inherit' })

const src = join(stage, 'package')
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex').toUpperCase()

const files = ['package.json', 'lib/index.js', 'lib/client.js', 'cordis.patch.yml', 'README.md', 'LICENSE']
let bad = 0
for (const rel of files) {
  const from = join(src, rel)
  const to = join(profile, rel)
  if (!existsSync(from)) { console.log(`  skip ${rel} (absent in tarball)`); continue }
  if (dry) { console.log(`  would write ${rel}`); continue }
  copyFileSync(from, to)
  const ok = sha(from) === sha(to)
  if (!ok) bad++
  console.log(`  ${rel.padEnd(20)} ${ok ? 'MATCH' : 'MISMATCH'}`)
}

if (!dry) {
  const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'))
  console.log('')
  console.log('  installed version :', manifest.version)
  console.log('  engines.dsh       :', manifest.engines?.dsh)
  console.log('  engines.node      :', manifest.engines?.node)
}

rmSync(stage, { recursive: true, force: true })
process.exit(bad === 0 ? 0 : 1)
