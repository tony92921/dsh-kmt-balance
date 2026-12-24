import fs from 'node:fs'

// What does PiAiAdapter need from its `config` argument?
const b = fs.readFileSync('C:/Users/liangzicong/AppData/Local/Programs/DeepSeek Harness/resources/app.asar')
const jsonLen = b.readUInt32LE(12)
const header = JSON.parse(b.subarray(16, 16 + jsonLen).toString())
const base = 8 + b.readUInt32LE(4)
const files = []
function walk(node, prefix = '') {
  for (const [key, value] of Object.entries(node.files ?? {})) {
    const path = `${prefix}/${key}`
    if (value.files) walk(value, path)
    else files.push([path, value])
  }
}
walk(header)
const read = (e) => b.subarray(base + Number(e.offset), base + Number(e.offset) + e.size).toString('utf8')

const pi = files.find(([p]) => /dsh-llm-pi-ai\/lib\/index\.js$/.test(p))
const t = read(pi[1])

// Every `this.config.<field>` the adapter touches.
const used = new Set()
for (const m of t.matchAll(/this\.config\.([A-Za-z_$][\w$]*)/g)) used.add(m[1])
console.log('=== PiAiAdapter config fields actually used ===')
for (const name of [...used].sort()) console.log('  ' + name)

// And how the built-in apply() constructs one, field by field.
const i = t.indexOf('const adapter = new PiAiAdapter({')
console.log('\n=== how apply() builds the config ===')
console.log(t.slice(i, i + 900))
