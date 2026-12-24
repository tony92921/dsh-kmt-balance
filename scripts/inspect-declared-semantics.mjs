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

// Every mention of `declared` with enough context to see what it gates.
let pos = -1
let n = 0
while ((pos = t.indexOf('declared', pos + 1)) >= 0 && n < 20) {
  const seg = t.slice(Math.max(0, pos - 200), pos + 260).replace(/\s+/g, ' ')
  if (/declared\s*[:=]|\.declared|entry\.declared/.test(seg)) {
    console.log(`--- @${pos} ---`)
    console.log('  ' + seg.slice(0, 420))
    n++
  }
}
console.log(`\ntotal matches inspected: ${n}`)
