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

for (const n of ['resolveReasoningLevel', 'describableReasoningLevel']) {
  const i = t.indexOf(`function ${n}`)
  console.log(`=== ${n} ===`)
  console.log(t.slice(i, i + 900))
  console.log()
}

// retryPolicy consumption outside the profile builder
console.log('=== profile.retryPolicy reads ===')
let pos = -1
while ((pos = t.indexOf('retryPolicy', pos + 1)) >= 0) {
  console.log('  ' + t.slice(Math.max(0, pos - 120), pos + 120).replace(/\s+/g, ' '))
}
