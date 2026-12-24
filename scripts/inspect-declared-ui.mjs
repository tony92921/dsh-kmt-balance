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

// Which files mention `declared` in a provider-directory context?
for (const [p, e] of files) {
  if (!p.endsWith('.js')) continue
  const t = read(e)
  if (!t.includes('declared')) continue
  if (!/configurable|directoryEntry|provider/i.test(t)) continue
  const name = p.replace('/dsh/node_modules/@deepseek-ai/', '')
  // For the client UI, look for the one that renders the provider list.
  if (/client/.test(name) && /models|settings/.test(name)) {
    const i = t.indexOf('declared')
    console.log(`=== ${name} @${i} ===`)
    console.log('  ' + t.slice(Math.max(0, i - 400), i + 400).replace(/\n/g, ' ').slice(0, 700))
    console.log()
  }
}
