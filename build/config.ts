/**
 * Self-contained tsdown adapter that emits the DSH host and client bundles.
 *
 * Host (`lib/index.js`): plain Node ESM — the balance service runs here so the
 * refresh cookie and access token never enter the browser process.
 *
 * Client (`lib/client.js`): a plain browser script that registers exactly one
 * lazy CJS factory:
 *
 * ```js
 * window.__ModuleLoader__.load({ id: 'dsh-kmt-balance', factory: (require) => {
 *   var module = { exports: {} }; var exports = module.exports
 *   ...bundle body...
 *   return module.exports
 * } })
 * ```
 *
 * Shared-identity dependencies (React, Cordis, slot registry, primitives) stay
 * external and resolve through the shell's frozen module table; everything
 * else is inlined.
 *
 * @module dsh-kmt-balance/build
 */

import { isBuiltin } from 'node:module'
import type { UserConfig } from 'tsdown'

/** Package name stamped into the loader registration and used as the bundle id. */
export const CLIENT_BUNDLE_ID = 'dsh-kmt-balance'

/** Registration prefix for the single entry chunk. */
function registrationBanner(): string {
  return `window.__ModuleLoader__.load({ id: ${JSON.stringify(CLIENT_BUNDLE_ID)}, factory: (require) => {`
}

/** Closing line of the factory closure. */
const REGISTRATION_FOOTER = 'return module.exports; } });'

/** Pre-bundle shim that gives the CJS payload its `module`/`exports` bindings. */
const REGISTRATION_INTRO = 'var module = { exports: {} }; var exports = module.exports;'

/** Browser defines the CJS output needs. */
function clientDefines(nodeEnv = 'production'): Record<string, string> {
  return {
    'process.env.NODE_ENV': JSON.stringify(nodeEnv),
    'import.meta.env.MODE': JSON.stringify(nodeEnv),
    'import.meta.env': JSON.stringify({ MODE: nodeEnv }),
  }
}

/**
 * Module-table specifiers the DSH web shell shares into its frozen module
 * table. Kept external as runtime `require()` calls; everything else inlined.
 *
 * From DSH 0.2.3-alpha.2, `ui-slots`, `ui-primitives` and `ui-dockkit` are
 * `immediately: true` dynamic plugin packages: their `lib/client.js` is a
 * `window.__ModuleLoader__.load({...})` registration with NO ESM export block,
 * while the package root is an empty Host entry exporting only `apply`. Two
 * consequences for this list:
 *
 *  - the `/client` specifiers must be listed, because a bare root specifier no
 *    longer resolves to anything usable at build time;
 *  - listing only one spelling would make the other one get bundled, and the
 *    bundler then fails with `MISSING_EXPORT` — it sees a file with no exports,
 *    which is exactly how this broke after the upgrade.
 *
 * The shell guarantees both spellings resolve to the same module table entry, so
 * keeping every form here is safe and future-proof.
 */
const CLIENT_EXTERNALS = [
  'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-slots/client',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-primitives/client',
  '@deepseek-ai/dsh-client-ui-dockkit',
  '@deepseek-ai/dsh-client-ui-dockkit/client',
] as const

function isClientExternal(specifier: string): boolean {
  return CLIENT_EXTERNALS.includes(specifier as (typeof CLIENT_EXTERNALS)[number])
}

/** The client-half tsdown config: one browser CJS artifact at `lib/client.js`. */
export function clientBundleConfig(nodeEnv = 'production'): UserConfig {
  return {
    name: `${CLIENT_BUNDLE_ID}/client`,
    entry: { client: 'src/client/index.ts' },
    outDir: 'lib',
    format: ['cjs'],
    platform: 'browser',
    target: 'es2024',
    dts: false,
    clean: false,
    sourcemap: true,
    fixedExtension: false,
    deps: {
      neverBundle: (specifier: string) => isClientExternal(specifier),
      alwaysBundle: (specifier: string) => !isClientExternal(specifier) && !isBuiltin(specifier),
    },
    define: clientDefines(nodeEnv),
    outputOptions: {
      entryFileNames: 'client.js',
      banner: registrationBanner(),
      footer: REGISTRATION_FOOTER,
      intro: REGISTRATION_INTRO,
    },
  }
}

/** The host-half tsdown config: plain Node ESM at `lib/index.js`. */
export function hostLibraryConfig(): UserConfig {
  return {
    name: CLIENT_BUNDLE_ID,
    entry: ['src/index.ts'],
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    dts: false,
    clean: false,
    fixedExtension: false,
    deps: {
      // Every harness-internal package stays a runtime import: the Host already
      // has these modules loaded, and bundling one would create a second copy
      // whose identity checks (`instanceof LlmError`) fail against the Host's.
      // `@earendil-works/pi-ai` is named explicitly because its scope is not
      // `@deepseek-ai/`, so the prefix test alone would inline it.
      neverBundle: (specifier: string) =>
        specifier.startsWith('@deepseek-ai/') || specifier.startsWith('@earendil-works/'),
      alwaysBundle: (specifier: string) =>
        !specifier.startsWith('@deepseek-ai/')
        && !specifier.startsWith('@earendil-works/')
        && !isBuiltin(specifier),
    },
  }
}
