import fs from 'node:fs'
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

console.log('=== builtinModels ===')
let i = t.indexOf('function builtinModels')
console.log(t.slice(i, i + 700))

console.log('\n=== profileOptions ===')
i = t.indexOf('function profileOptions')
console.log(t.slice(i, i + 900))

console.log('\n=== imports at top of dsh-llm-pi-ai ===')
console.log(t.slice(0, 1400))
