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

const f = files.find(([p]) => /dsh-client-ui-settings-models\/lib\/client\.js$/.test(p))
const t = read(f[1])

// The delete affordance: look for the localized remove/delete label conditions.
for (const needle of ['canRemove', 'removable', 'onRemove', 'deleteProvider', 'removeProvider', '"删除"', '删除']) {
  let pos = -1, n = 0
  while ((pos = t.indexOf(needle, pos + 1)) >= 0 && n < 3) {
    console.log(`--- ${needle} @${pos} ---`)
    console.log('  ' + t.slice(Math.max(0, pos - 320), pos + 320).replace(/\s+/g, ' ').slice(0, 600))
    console.log()
    n++
  }
}
