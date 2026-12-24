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

// How does the Loader import a plugin package? Find createRequire or import() with profile dir.
const f = files.find(([p]) => /dsh-app-boot\/lib\/index\.js$/.test(p))
const t = read(f[1])
for (const n of ['createRequire', 'import(specifier', 'await import(', 'pathToFileURL']) {
  let pos = -1, c = 0
  while ((pos = t.indexOf(n, pos + 1)) >= 0 && c < 3) {
    console.log(`--- ${n} @${pos} ---`)
    console.log('  ' + t.slice(Math.max(0, pos - 280), pos + 320).replace(/\s+/g, ' '))
    c++
  }
  console.log()
}
