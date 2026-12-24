import { defineConfig } from 'tsdown'
import { clientBundleConfig, hostLibraryConfig } from './build/config.ts'

/**
 * Two artifacts, no code splitting:
 *   - `lib/index.js`  — Host half (ESM, Node): balance service, token refresh.
 *   - `lib/client.js` — Client half (browser CJS, lazy module-loader factory).
 */
export default defineConfig([
  hostLibraryConfig(),
  clientBundleConfig(process.env.NODE_ENV ?? 'production'),
])
