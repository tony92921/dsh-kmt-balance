/**
 * Regression test for where the selection file lives.
 *
 * A real bug shipped because the path was built by rewriting the token file's
 * name with a regex whose character class had lost its escape: `[^\\/]` became
 * `[^\/]`, which matches everything that is not a slash — including the drive
 * letter — so the whole path was replaced and the store read and wrote a file
 * that was not beside the token at all. Ticking a key then never persisted.
 *
 * The assertions below pin the property that broke: the store's file must sit in
 * the token file's own directory, and a value written must read back.
 *
 * Usage: node scripts/verify-store-path.mjs
 */

import fs from 'node:fs'
import * as nodePath from 'node:path'
import os from 'node:os'
import ts from 'typescript'

const failures = []
const check = (ok, label) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

const compiled = ts.transpileModule(fs.readFileSync('src/host/key-service.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const mod = {}
const tokenStub = {
  loadToken: (file) => JSON.parse(fs.readFileSync(file, 'utf8')),
  resolveTokenFile: () => nodePath.join(os.tmpdir(), 'unused', 'kmt-token.json'),
  saveToken: (file, value) => fs.writeFileSync(file, JSON.stringify(value)),
}
new Function('require', 'exports', 'module', compiled)(
  (id) => {
    if (id === './token-file') return tokenStub
    if (id === 'node:fs') return fs
    if (id === 'node:path') return nodePath
    throw new Error(`unexpected import ${id}`)
  },
  mod,
  { exports: mod },
)

const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kmt-store-'))
const tokenFile = nodePath.join(dir, 'kmt-token.json')
fs.writeFileSync(tokenFile, JSON.stringify({ access_token: 't', expires_at: 9e9, refresh_cookie: 'c' }))

console.log('store file location')
const store = mod.fileSelectionStore(tokenFile)
check([...store.read()].length === 0, 'a fresh store reports no selection')

store.write(new Set([42]))
const siblings = fs.readdirSync(dir)
check(siblings.includes('kmt-keys.json'), 'the selection file is created beside the token file')
check(
  !siblings.some((name) => name !== 'kmt-token.json' && name !== 'kmt-keys.json'),
  'no stray file is created outside that directory',
)
check([...store.read()].join(',') === '42', 'a written selection reads back')
check(
  JSON.parse(fs.readFileSync(nodePath.join(dir, 'kmt-keys.json'), 'utf8')).enabled.join(',') === '42',
  'the on-disk document parses as JSON with the expected key',
)

console.log('\nticks share the same document without clobbering the selection')
store.writeModelTicks({ KUAIMITU_API_KEY: ['a', 'b'] })
check([...store.read()].join(',') === '42', 'writing ticks leaves the key selection intact')
check(store.readModelTicks().KUAIMITU_API_KEY.join(',') === 'a,b', 'the ticks read back')
store.write(new Set([7]))
check(store.readModelTicks().KUAIMITU_API_KEY.join(',') === 'a,b', 'writing the selection leaves the ticks intact')

console.log('\ndamaged file is tolerated')
fs.writeFileSync(nodePath.join(dir, 'kmt-keys.json'), 'not json at all')
check([...store.read()].length === 0, 'a damaged document reads as an empty selection instead of throwing')
check(Object.keys(store.readModelTicks()).length === 0, 'and as no ticks')

fs.rmSync(dir, { recursive: true, force: true })

console.log('')
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('all store path checks passed')
