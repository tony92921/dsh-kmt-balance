import fs from 'node:fs'
const WB = process.env.USERPROFILE + '/.dsh/profiles/desktop/node_modules/dsh-connect-workbuddy/lib/index.js'
const t = fs.readFileSync(WB, 'utf8')

console.log('=== workbuddy settingsNs origin ===')
for (const m of t.matchAll(/settingsNs\s*[:=][^,;\n]{0,120}/g)) {
  console.log('  ' + m[0].trim())
}

console.log('\n=== ctx.settings / extend around it ===')
const i = t.indexOf('settingsNs =')
if (i > 0) console.log(t.slice(Math.max(0, i - 700), i + 300))
