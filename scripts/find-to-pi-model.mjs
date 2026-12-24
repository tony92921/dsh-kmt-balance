import fs from 'node:fs'
const p = process.env.USERPROFILE + '/.dsh/profiles/desktop/node_modules/dsh-connect-workbuddy/lib/index.js'
const t = fs.readFileSync(p, 'utf8')

for (const needle of ['toPiModel', 'createProvider(']) {
  let pos = -1, n = 0
  while ((pos = t.indexOf(needle, pos + 1)) >= 0 && n < 4) {
    const line = t.slice(0, pos).split('\n').length
    console.log(`${needle} @${pos} (line ${line})`)
    n++
  }
  console.log()
}
console.log('=== around first toPiModel def ===')
const i = t.indexOf('toPiModel =')
console.log(t.slice(i - 100, i + 1600))
