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

// Find which FILE actually defines createProvider, then how index re-exports it.
for (const [p, e] of files) {
  if (!p.includes('/pi-ai/dist/')) continue
  const t = read(e)
  if (/export (function|const) createProvider/.test(t)) {
    console.log('DEFINES createProvider: ' + p)
  }
}

const idx = files.find(([p]) => p === '/dsh/node_modules/@earendil-works/pi-ai/dist/index.js')
const t = read(idx[1])
// show re-export lines mentioning provider
for (const line of t.split('\n')) {
  if (line.includes('export') && /provider/i.test(line)) console.log('\nINDEX: ' + line.slice(0, 300))
}
