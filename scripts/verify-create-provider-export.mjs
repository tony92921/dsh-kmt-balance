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

const idx = files.find(([p]) => p === '/dsh/node_modules/@earendil-works/pi-ai/dist/index.js')
const t = read(idx[1])
console.log('=== all exports mentioning models.js ===')
for (const line of t.split('\n')) {
  if (line.includes('models.js') || line.includes('export *')) console.log(line.slice(0, 200))
}
console.log('\n=== models.js exports createProvider? ===')
const m = files.find(([p]) => p === '/dsh/node_modules/@earendil-works/pi-ai/dist/models.js')
const mt = read(m[1])
for (const line of mt.split('\n')) {
  if (/^export /.test(line) && line.includes('createProvider')) console.log(line.slice(0, 300))
}
