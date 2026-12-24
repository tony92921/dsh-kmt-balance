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

// Who resolves bare specifiers for plugin modules?
const needles = ['registerHooks', 'module.registerHooks', 'resolve(', 'importMap', 'conditions', 'asarPath']
for (const [p, e] of files) {
  if (!p.endsWith('.js')) continue
  if (!/cordis-host-runner|plugin-runner|loader/.test(p)) continue
  const t = read(e)
  for (const n of ['registerHooks', 'importMap', 'packageImports', 'resolveBare']) {
    if (t.includes(n)) console.log(`== ${p.replace('/dsh/node_modules/@deepseek-ai/', '')} :: ${n}`)
  }
}
