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

// Print every top-level module dir name so we know what is bundled.
const names = new Set()
for (const [p] of files) {
  const m = p.match(/^\/dsh\/node_modules\/(@[^/]+\/[^/]+|[^/]+)/)
  if (m) names.add(m[1])
}
console.log('=== bundled top-level ===')
console.log([...names].sort().join('\n'))

console.log('\n=== does asar contain dsh-llm-pi-ai? ===')
console.log([...names].filter((n) => n.includes('pi-ai') || n.includes('earendil')))
