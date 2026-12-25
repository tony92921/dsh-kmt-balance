/**
 * Automatic browser re-login for a dead Kuaimitu session.
 *
 * When both the access token and the refresh cookie are exhausted, the only
 * way forward is a fresh login in a real browser. This module launches the
 * dedicated `kmt-browser` Edge profile on the Kuaimitu console over the CDP
 * debug port, watches the page for the freshly issued credentials, and writes
 * them back to the token file. The user does the actual login; this side only
 * waits, extracts and persists.
 *
 * Reuse, never hijack: if an Edge debug instance (recognised by its browser
 * version string) is already answering on the probe range, we attach to it
 * and leave it open afterwards. A browser we spawn ourselves is closed once the
 * session is recovered; on a plain timeout it is left open, so a login that
 * needs an SMS code is never interrupted by the window disappearing.
 *
 * @module dsh-kmt-connect/host/login-recovery
 */

import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { saveToken, type TokenFile } from './token-file'

/** Dashboard entry the recovery opens in the browser. */
const CONSOLE_URL = 'https://api.52pay.com/console'
/** API base used for the post-login sanity check. */
const API_BASE = 'https://api.52pay.com'
/** How long to wait between two page polls. */
const POLL_MS = 1_500
/** Sanity-check timeout for a freshly extracted access token. */
const VALIDATE_TIMEOUT_MS = 8_000

/** Options accepted by `recoverKuaimituSession`. */
export interface LoginRecoveryOptions {
  /** Token file the recovered session is written to. */
  tokenFile: string
  /** Abort the wait (plugin teardown); the browser we own is closed. */
  signal?: AbortSignal
  /** Hard deadline for the whole recovery, overrides `KMT_LOGIN_TIMEOUT_MS`. */
  timeoutMs?: number
}

/** Outcome of a browser login recovery. */
export type LoginRecoveryResult =
  | { ok: true; token: TokenFile }
  | { ok: false; error: string }

/** HTTP error with the status code preserved for auth classification. */
export class HttpError extends Error {
  constructor(message: string, readonly status: number | undefined) {
    super(message)
  }
}

/** Minimal CDP page target descriptor from `/json/list`. */
interface CdpTarget {
  type?: string
  url?: string
  webSocketDebuggerUrl?: string
}

interface CdpMessage {
  id?: number
  error?: { message?: string }
  result?: CdpResult
}

/** Result object returned by a CDP method (fields depend on the method). */
interface CdpResult {
  result?: { value?: unknown }
  cookies?: Array<{ domain?: string; name?: string; value?: string }>
}

let cdpSeq = 0

/** Resolve the Edge executable, honoring `KMT_EDGE_PATH`. */
function resolveEdgePath(): string | undefined {
  const explicit = process.env.KMT_EDGE_PATH
  if (explicit && fs.existsSync(explicit)) return explicit
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ]
  return candidates.find((p) => fs.existsSync(p))
}

/** Resolve the dedicated browser profile directory. */
function resolveBrowserProfile(): string {
  const explicit = process.env.KMT_BROWSER_PROFILE
  if (explicit) return explicit
  const dshHome = process.env.DSH_HOME
  if (dshHome) return path.join(dshHome, 'kmt-browser')
  const home = os.homedir()
  if (home) return path.join(home, '.dsh', 'kmt-browser')
  return path.join(process.cwd(), 'kmt-browser')
}

/**
 * Default recovery timeout in ms.
 *
 * Five minutes is deliberate: the card polls along with this window
 * (`RECOVERY_WAIT_MS` in `shared/entry-view`), and a login that needs an SMS
 * code must not have its browser window yanked halfway through.
 */
function defaultTimeoutMs(): number {
  const env = Number(process.env.KMT_LOGIN_TIMEOUT_MS)
  return Number.isFinite(env) && env > 0 ? env : 300_000
}

/** Probe the CDP HTTP endpoint; throws when nothing answers. */
async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new HttpError(`HTTP ${res.status}`, res.status)
  return await res.json() as T
}

/** Sleep that aborts early when `signal` fires. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Open a `WebSocket` CDP session, rejecting on error or abort. */
function connectWs(url: string, signal?: AbortSignal): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const onOpen = (): void => {
      cleanup()
      resolve(ws)
    }
    const onError = (): void => {
      cleanup()
      reject(new Error('CDP WebSocket connection failed'))
    }
    const onAbort = (): void => {
      cleanup()
      reject(new Error('aborted'))
    }
    const cleanup = (): void => {
      ws.removeEventListener('open', onOpen)
      ws.removeEventListener('error', onError)
      signal?.removeEventListener('abort', onAbort)
    }
    ws.addEventListener('open', onOpen)
    ws.addEventListener('error', onError)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Issue one CDP method and resolve with its result object. */
function cdpCall(ws: WebSocket, method: string, params: Record<string, unknown> = {}): Promise<CdpResult | undefined> {
  return new Promise((resolve, reject) => {
    const id = ++cdpSeq
    const onMessage = (event: MessageEvent): void => {
      const data = event.data
      if (typeof data !== 'string') return
      let msg: CdpMessage
      try { msg = JSON.parse(data) as CdpMessage } catch { return }
      if (msg.id !== id) return
      ws.removeEventListener('message', onMessage)
      if (msg.error) reject(new Error(msg.error.message ?? 'CDP error'))
      else resolve(msg.result)
    }
    ws.addEventListener('message', onMessage)
    try {
      ws.send(JSON.stringify({ id, method, params }))
    } catch (error) {
      ws.removeEventListener('message', onMessage)
      reject(error instanceof Error ? error : new Error('CDP send failed'))
    }
  })
}
/** Locate the open Kuaimitu console page among the CDP targets. */
async function findConsoleTab(port: number): Promise<CdpTarget | undefined> {
  try {
    const list = await fetchJson<CdpTarget[]>(`http://127.0.0.1:${port}/json/list`)
    return list.find((t) => t.type === 'page' && (t.url?.includes('52pay.com') ?? false))
  } catch {
    return undefined
  }
}

/** Open the console in a fresh tab of an already attached browser. */
async function openConsoleTab(port: number): Promise<void> {
  await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(CONSOLE_URL)}`, { method: 'PUT' })
}

/** Poll `probe` until it yields a truthy value, the deadline passes, or abort. */
async function waitFor<T>(probe: () => Promise<T | undefined>, deadline: number, signal?: AbortSignal, stepMs = 1_000): Promise<T | undefined> {
  while (Date.now() < deadline) {
    if (signal?.aborted) return undefined
    const value = await probe().catch(() => undefined)
    if (value) return value
    await sleep(stepMs, signal)
  }
  return undefined
}

/** Read the login state straight from the console page's localStorage. */
async function evalLoginState(ws: WebSocket): Promise<{ sid: string; access_token: string; expires_at: number | undefined; user: unknown } | undefined> {
  const expression = `JSON.stringify({
    sid: localStorage.getItem('kuaimitu_auth_sid'),
    access_token: localStorage.getItem('kuaimitu_access_token'),
    expires_at: localStorage.getItem('kuaimitu_access_expires_at'),
    user: localStorage.getItem('kuaimitu_user')
  })`
  const result = await cdpCall(ws, 'Runtime.evaluate', { expression, returnByValue: true })
  const raw = result?.result?.value
  if (typeof raw !== 'string') return undefined
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const access = typeof parsed.access_token === 'string' && parsed.access_token !== '' ? parsed.access_token : undefined
    const sid = typeof parsed.sid === 'string' && parsed.sid !== '' ? parsed.sid : undefined
    if (access === undefined || sid === undefined) return undefined
    let expires: number | undefined
    if (typeof parsed.expires_at === 'number') expires = parsed.expires_at
    else if (typeof parsed.expires_at === 'string' && parsed.expires_at !== '') expires = Number(parsed.expires_at)
    if (expires !== undefined && !Number.isFinite(expires)) expires = undefined
    let user: unknown
    if (typeof parsed.user === 'string' && parsed.user !== '') {
      try { user = JSON.parse(parsed.user) as unknown } catch { user = parsed.user }
    } else {
      user = parsed.user
    }
    return { sid, access_token: access, expires_at: expires, user }
  } catch {
    return undefined
  }
}

/** Extract the current `new_api_refresh` cookie for the Kuaimitu API domain. */
async function getRefreshCookie(ws: WebSocket): Promise<string | undefined> {
  const result = await cdpCall(ws, 'Network.getAllCookies', {})
  const cookies = Array.isArray(result?.cookies) ? result.cookies as Array<{ domain?: string; name?: string; value?: string }> : []
  const hit = cookies.find((c) => c.domain === 'api.52pay.com' && c.name === 'new_api_refresh')
  return hit?.value
}

/** Confirm the freshly extracted access token actually works. */
async function validateAccessToken(accessToken: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/user/self`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(VALIDATE_TIMEOUT_MS),
    })
    if (!res.ok) return false
    const body = await res.json() as { success?: boolean }
    return body.success === true
  } catch {
    return false
  }
}

/** Gracefully close a browser we spawned ourselves. */
async function closeOwnedBrowser(child: ChildProcess, port: number): Promise<void> {
  try {
    const version = await fetchJson<{ webSocketDebuggerUrl?: string }>(`http://127.0.0.1:${port}/json/version`)
    if (version?.webSocketDebuggerUrl) {
      const ws = await connectWs(version.webSocketDebuggerUrl)
      try { await cdpCall(ws, 'Browser.close', {}) } finally { ws.close() }
      return
    }
  } catch { /* fall through to kill */ }
  try { child.kill() } catch { /* already gone */ }
}

/**
 * Open the Kuaimitu console on demand, reusing the dedicated browser profile so
 * the page lands on the already signed-in console instead of a login form.
 *
 * A running Edge debug instance gets a new tab; otherwise the `kmt-browser`
 * profile is spawned on the console URL and left open for the user. Returns
 * false only when no browser could be reached at all, so the caller can fall
 * back to the operating system's default browser.
 */
export async function openKuaimituConsole(): Promise<boolean> {
  const basePort = Number(process.env.KMT_CDP_PORT) || 9222
  const probePorts = Array.from({ length: 6 }, (_, i) => basePort + i)

  for (const port of probePorts) {
    try {
      const version = await fetchJson<{ Browser?: string }>(`http://127.0.0.1:${port}/json/version`)
      if (!/Edg/i.test(version.Browser ?? '')) continue
      try {
        await openConsoleTab(port)
        return true
      } catch {
        // Older builds disable /json/new; fall through to a direct spawn.
      }
      break
    } catch { /* port free or not a debug server */ }
  }

  const edge = resolveEdgePath()
  if (!edge) return false
  const profile = resolveBrowserProfile()
  try { fs.mkdirSync(profile, { recursive: true }) } catch { /* profile dir creation is best-effort */ }
  try {
    spawn(edge, [
      `--remote-debugging-port=${probePorts[0]}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-allow-origins=*',
      CONSOLE_URL,
    ], { stdio: 'ignore', windowsHide: true, detached: true }).unref()
    return true
  } catch {
    return false
  }
}

/**
 * Run the browser login recovery for a dead Kuaimitu session.
 *
 * Attaches to an existing Edge debug instance when one answers on the probe
 * range (leaving it open), otherwise spawns the dedicated `kmt-browser`
 * profile on the console URL. A spawned browser is closed once the session is
 * recovered, and left open when the wait times out.
 */
export async function recoverKuaimituSession(options: LoginRecoveryOptions): Promise<LoginRecoveryResult> {
  const signal = options.signal
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs()
  const deadline = Date.now() + timeoutMs
  const basePort = Number(process.env.KMT_CDP_PORT) || 9222
  const probePorts = Array.from({ length: 6 }, (_, i) => basePort + i)

  // 1. Find an Edge debug instance to attach to; remember busy ports so a
  //    freshly spawned browser never collides with an unrelated server.
  let attachPort: number | undefined
  const busyPorts = new Set<number>()
  for (const port of probePorts) {
    try {
      const version = await fetchJson<{ Browser?: string }>(`http://127.0.0.1:${port}/json/version`)
      busyPorts.add(port)
      if (attachPort === undefined && /Edg/i.test(version.Browser ?? '')) attachPort = port
    } catch { /* port free or not a debug server */ }
  }

  let cdpPort = attachPort ?? 0
  let owned: ChildProcess | undefined

  // 2. No usable instance → launch the dedicated profile on a free port.
  if (cdpPort === 0) {
    const edge = resolveEdgePath()
    if (!edge) return { ok: false, error: 'Microsoft Edge not found (set KMT_EDGE_PATH)' }
    cdpPort = probePorts.find((p) => !busyPorts.has(p)) ?? basePort
    const profile = resolveBrowserProfile()
    try { fs.mkdirSync(profile, { recursive: true }) } catch { /* profile dir creation is best-effort */ }
    owned = spawn(edge, [
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-allow-origins=*',
      CONSOLE_URL,
    ], { stdio: 'ignore', windowsHide: true })

    // Wait for the debug port to come up.
    const up = await waitFor(async () => {
      try { await fetchJson(`http://127.0.0.1:${cdpPort}/json/version`); return true } catch { return false }
    }, deadline, signal, 500)
    if (!up) {
      await closeOwnedBrowser(owned, cdpPort)
      return { ok: false, error: 'browser did not start its debug port in time' }
    }
  }

  let ws: WebSocket | undefined
  // A browser we spawned is closed once the session lands, but *not* when the
  // wait merely times out: the user may still be typing an SMS code, and the
  // window is worth keeping — the next refresh attaches to it and adopts the
  // session as soon as it appears.
  let keepBrowser = false
  try {
    // 3. Find the console tab; open one in the attached browser if missing.
    let tab = await waitFor(() => findConsoleTab(cdpPort), deadline, signal, POLL_MS)
    if (!tab && attachPort !== undefined) {
      try { await openConsoleTab(cdpPort) } catch { /* user may open it themselves */ }
      tab = await waitFor(() => findConsoleTab(cdpPort), deadline, signal, POLL_MS)
    }
    if (!tab?.webSocketDebuggerUrl) return { ok: false, error: 'Kuaimitu console tab never appeared' }

    // 4. Watch the page until a fresh, working session appears.
    //
    // `evalLoginState` only reads localStorage (cheap, local), and can run every
    // POLL_MS. But `validateAccessToken` hits `/api/user/self`, and the refresh
    // cookie may lag behind the token by a second or two. Without a throttle the
    // same just-written token is re-validated every 1.5s for up to five minutes
    // — another route to the station's "登录太频繁". Cache validation results
    // per token value: a token already proven bad is only retried after a
    // cooldown, and a given token is validated at most once while we wait for
    // its cookie.
    const VALIDATE_RETRY_MS = 10_000
    let seenToken: string | undefined
    let validatedAt = 0
    let validatedOk = false
    const wsUrl = tab.webSocketDebuggerUrl
    while (Date.now() < deadline) {
      if (signal?.aborted) return { ok: false, error: 'login recovery aborted' }
      if (ws === undefined || ws.readyState !== WebSocket.OPEN) {
        try { ws?.close() } catch { /* not open */ }
        try { ws = await connectWs(wsUrl, signal) } catch {
          ws = undefined
          await sleep(POLL_MS, signal)
          continue
        }
      }
      const state = await evalLoginState(ws).catch(() => undefined)
      if (state !== undefined) {
        const refreshCookie = await getRefreshCookie(ws).catch(() => undefined)
        if (refreshCookie !== undefined) {
          // Re-run validation only when the token actually changed, or when the
          // retry cooldown for this same token has elapsed.
          const changed = state.access_token !== seenToken
          if (changed || (!validatedOk && Date.now() - validatedAt >= VALIDATE_RETRY_MS)) {
            validatedOk = await validateAccessToken(state.access_token)
            seenToken = state.access_token
            validatedAt = Date.now()
          }
          if (validatedOk) {
            const token: TokenFile = {
              sid: state.sid,
              access_token: state.access_token,
              expires_at: state.expires_at,
              access_expires_at: state.expires_at,
              user: state.user,
              refresh_cookie: refreshCookie,
            }
            saveToken(options.tokenFile, token)
            return { ok: true, token }
          }
        }
      }
      await sleep(POLL_MS, signal)
    }
    keepBrowser = true
    return { ok: false, error: 'timed out waiting for the Kuaimitu re-login' }
  } finally {
    try { ws?.close() } catch { /* ignore */ }
    if (owned !== undefined && !keepBrowser) await closeOwnedBrowser(owned, cdpPort)
  }
}
