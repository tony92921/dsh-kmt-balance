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

// Find the profile type definition by its distinctive field apiKeyEnv.
let pos = -1
let n = 0
while ((pos = t.indexOf('apiKeyEnv', pos + 1)) >= 0 && n < 6) {
  console.log(`--- @${pos} ---`)
  console.log('  ' + t.slice(Math.max(0, pos - 700), pos + 500).replace(/\s+/g, ' ').slice(0, 1100))
  console.log()
  n++
}
