/**
 * A tiny TypeScript module loader for the test scripts.
 *
 * The verify scripts exercise Host and shared modules straight from `src/`,
 * which are TypeScript and import `node:` built-ins. Node cannot run those
 * directly, so this transpiles with the TypeScript compiler and evaluates the
 * result with a `require` that understands three kinds of specifier:
 *
 *  1. a `./stub` override the caller supplies, so a network or DOM boundary can
 *     be replaced without touching the module under test;
 *  2. a `node:` built-in, passed through to the real implementation;
 *  3. anything else is a mistake, and throws — a silently stubbed framework
 *     import would make a test pass while the real code could not run.
 *
 * Modules are compiled per call; nothing is cached, so a test that mutates a
 * module's inputs still starts from a clean instance.
 *
 * **This file is a permanent dependency** of `verify-view`, `verify-host`,
 * `verify-console` and `smoke-open-console`. Its leading underscore marks it as
 * an internal helper, NOT as a scratch file: never delete it with a `_*.mjs`
 * cleanup wildcard.
 *
 * @module dsh-kmt-balance/scripts/_loader
 */

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Load one TypeScript source file as a CommonJS module object.
 *
 * @param specifier - path relative to the package root, e.g. `src/host/x.ts`.
 * @param stubs - optional `specifier -> module` replacements, keyed by the
 *   specifier exactly as the source writes it (`'./token-file'`).
 * @returns the module's exports.
 */
export function loadModule(specifier, stubs = {}) {
  const file = path.isAbsolute(specifier) ? specifier : path.join(root, specifier)
  const source = fs.readFileSync(file, 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: file,
  }).outputText

  const mod = { exports: {} }
  const localRequire = (id) => {
    if (id in stubs) return stubs[id]
    if (id.startsWith('node:')) return require(id)
    throw new Error(`unexpected import "${id}" from ${specifier}`)
  }
  new Function('require', 'exports', 'module', '__filename', '__dirname', compiled)(
    localRequire,
    mod.exports,
    mod,
    file,
    path.dirname(file),
  )
  return mod.exports
}

export default loadModule
