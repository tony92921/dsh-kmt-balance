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
console.log('=== createProvider exported from pi-ai root? ===')
for (const m of t.matchAll(/export \{[^}]*\}/gs)) {
  if (m[0].includes('createProvider')) console.log(m[0])
}
console.log('\nraw search:')
let pos = -1, n = 0
while ((pos = t.indexOf('createProvider', pos + 1)) >= 0 && n < 4) {
  console.log('  ' + t.slice(Math.max(0, pos - 120), pos + 160).replace(/\s+/g, ' '))
  n++
}

console.log('\n=== openai-completions.lazy exports ===')
const lazy = files.find(([p]) => p === '/dsh/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.lazy.js')
if (lazy) {
  const lt = read(lazy[1])
  console.log(lt.slice(0, 700))
}
