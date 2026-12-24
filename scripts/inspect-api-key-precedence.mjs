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

const f = files.find(([p]) => p === '/dsh/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js')
if (!f) { console.log('not found; listing api dir'); 
  for (const [p] of files) if (p.includes('pi-ai/dist/api/')) console.log(p)
} else {
  const t = read(f[1])
  console.log('=== apiKey resolution in openai-completions ===')
  let pos = -1, n = 0
  while ((pos = t.indexOf('apiKey', pos + 1)) >= 0 && n < 8) {
    console.log(`-- @${pos}`)
    console.log('   ' + t.slice(Math.max(0, pos - 200), pos + 220).replace(/\s+/g, ' '))
    n++
  }
}
