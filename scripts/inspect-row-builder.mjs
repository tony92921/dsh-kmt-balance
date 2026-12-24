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

// Full row builder around `removable`.
const i = t.indexOf('removable:')
console.log('=== row builder (full) ===')
console.log(t.slice(i - 200, i + 1500))
console.log('\n\n=== detachDirectoryEntry: what shape a directory entry has ===')
