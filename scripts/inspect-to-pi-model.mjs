import fs from 'node:fs'
const p = process.env.USERPROFILE + '/.dsh/profiles/desktop/node_modules/dsh-connect-workbuddy/lib/index.js'
const t = fs.readFileSync(p, 'utf8')

// toPiModel definition
const i = t.indexOf('const toPiModel')
console.log('=== toPiModel ===')
console.log(t.slice(i, i + 1800))
