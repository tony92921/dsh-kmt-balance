import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const prof = join(process.env.USERPROFILE, '.dsh', 'profiles', 'desktop', 'node_modules', 'dsh-kmt-balance')
const client = join(prof, 'lib', 'client.js')
const index = join(prof, 'lib', 'index.js')

console.log('=== installed artifacts ===')
for (const p of [client, index]) {
  console.log(`  ${existsSync(p) ? 'ok  ' : 'MISS'} ${p.replace(prof, '<profile>')}  ${existsSync(p) ? readFileSync(p).length + ' B' : ''}`)
}

const s = readFileSync(client, 'utf8')
console.log('')
console.log('=== client bundle markers ===')
for (const k of [
  'conversation.composer.dock',
  'sidebar.footer.action',
  'modelSelection',
  'kuaimitu-qianwen',
  'dshkmt-dock-panel',
  'dshkmt-dock-pill',
]) {
  console.log(`  ${k.padEnd(28)} ${s.includes(k) ? 'present' : '**MISSING**'}`)
}

const i = readFileSync(index, 'utf8')
console.log('')
console.log('=== host bundle (must not carry client slot names) ===')
console.log(`  conversation.composer.dock  ${i.includes('conversation.composer.dock') ? 'present' : 'absent (correct)'}`)
