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

// 1) pi-ai package.json exports
const pj = files.find(([p]) => p === '/dsh/node_modules/@earendil-works/pi-ai/package.json')
if (pj) {
  const j = JSON.parse(read(pj[1]))
  console.log('=== pi-ai exports keys ===')
  console.log(Object.keys(j.exports ?? {}).join('\n'))
}

// 2) pi-ai index exports: createProvider / openAICompletionsApi
const idx = files.find(([p]) => p === '/dsh/node_modules/@earendil-works/pi-ai/dist/index.js')
if (idx) {
  const t = read(idx[1])
  const at = t.lastIndexOf('export {')
  console.log('\n=== pi-ai index export list (tail) ===')
  console.log(t.slice(at, at + 900))
}
