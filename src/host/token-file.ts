/**
 * Kuaimitu session persistence shared by the balance service and the browser
 * login recovery. The token file is the single source of truth for the
 * dashboard session: the refresh cookie and access token live here and never
 * enter the browser process.
 *
 * @module dsh-kmt-connect/host/token-file
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** On-disk shape of `kmt-token.json`. */
export interface TokenFile {
  sid: string | undefined
  access_token: string | undefined
  expires_at: number | undefined
  access_expires_at: number | undefined
  user: unknown
  refresh_cookie: string | undefined
}

/**
 * Locate the Kuaimitu token file. Search order:
 *  1. `KMT_TOKEN_FILE` env var (explicit override);
 *  2. `$DSH_HOME/kmt-token.json`;
 *  3. `~/.dsh/kmt-token.json`;
 *  4. `./kmt-token.json` (cwd fallback for standalone development).
 */
export function resolveTokenFile(): string {
  const explicit = process.env.KMT_TOKEN_FILE
  if (explicit) return explicit
  const dshHome = process.env.DSH_HOME
  if (dshHome) return path.join(dshHome, 'kmt-token.json')
  const home = os.homedir()
  if (home) return path.join(home, '.dsh', 'kmt-token.json')
  return path.join(process.cwd(), 'kmt-token.json')
}

/** Read and parse the token file. Throws when the file is missing or malformed. */
export function loadToken(file: string): TokenFile {
  let raw = fs.readFileSync(file, 'utf8')
  if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1) // strip UTF-8 BOM
  const parsed = JSON.parse(raw) as unknown
  if (typeof parsed !== 'object' || parsed === null) throw new Error('token file is not a JSON object')
  return parsed as TokenFile
}

/** Atomically persist the token file. */
export function saveToken(file: string, token: TokenFile): void {
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(token, null, 2))
  fs.renameSync(tmp, file)
}
