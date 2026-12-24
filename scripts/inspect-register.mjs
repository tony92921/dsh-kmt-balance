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

const llm = files.find(([p]) => /dsh-llm\/lib\/index\.js$/.test(p))
const t = read(llm[1])

// registerAdapter + registerConfigurableProviders implementation
let i = t.indexOf('registerAdapter(')
console.log('=== registerAdapter impl ===')
console.log(t.slice(i, i + 1200))

i = t.indexOf('registerConfigurableProviders(')
console.log('\n=== registerConfigurableProviders impl ===')
console.log(t.slice(i, i + 1000))
