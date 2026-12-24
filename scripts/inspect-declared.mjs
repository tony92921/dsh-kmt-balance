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

// What does `declared` mean in a configurable-provider entry?
const i = t.indexOf('declared:')
console.log('=== configurable provider entry: declared ===')
console.log(t.slice(Math.max(0, i - 900), i + 700))

// And how the settings/model page decides to show an editable row.
console.log('\n=== what consumes `declared` ===')
let pos = -1, n = 0
while ((pos = t.indexOf('declared', pos + 1)) >= 0 && n < 5) {
  const seg = t.slice(Math.max(0, pos - 250), pos + 250).replace(/\n/g, ' ')
  if (!seg.includes('declared:') || n === 0) {
    console.log(`--- @${pos} ---`)
    console.log('  ' + seg.slice(0, 480))
  }
  n++
}
