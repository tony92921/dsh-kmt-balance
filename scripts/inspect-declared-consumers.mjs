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

console.log('=== who reads entry.declared / .declared ? ===')
for (const [p, e] of files) {
  if (!p.endsWith('.js')) continue
  const t = read(e)
  if (!/\.declared\b/.test(t)) continue
  const short = p.replace('/dsh/node_modules/@deepseek-ai/', '').replace('/dsh/node_modules/', '')
  let pos = -1, n = 0
  while ((pos = t.indexOf('.declared', pos + 1)) >= 0 && n < 3) {
    console.log(`-- ${short} @${pos}`)
    console.log('   ' + t.slice(Math.max(0, pos - 260), pos + 200).replace(/\s+/g, ' '))
    n++
  }
}

console.log('\n=== PiAiAdapter: apiKey flow ===')
const pi = files.find(([p]) => /dsh-llm-pi-ai\/lib\/index\.js$/.test(p))
const a = read(pi[1])
const i = a.indexOf('const apiKey = await this.config.resolveApiKey(options.provider, profile)')
console.log(a.slice(i, i + 1500))
