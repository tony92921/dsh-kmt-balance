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

// Which asar files mention "declared" at all?
const hits = []
for (const [p, e] of files) {
  if (!p.endsWith('.js')) continue
  const t = read(e)
  const c = (t.match(/declared/g) ?? []).length
  if (c > 0) hits.push([p.replace('/dsh/node_modules/@deepseek-ai/', ''), c])
}
hits.sort((a, b) => b[1] - a[1])
console.log('=== files containing "declared" ===')
for (const [p, c] of hits.slice(0, 25)) console.log(`  ${c.toString().padStart(4)}  ${p}`)
