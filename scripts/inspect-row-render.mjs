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

// The row renderer: badge + edit + delete
const i = t.indexOf('row.removable ?')
console.log('=== row render (badge/edit/delete) ===')
console.log(t.slice(Math.max(0, i - 2600), i + 400))
