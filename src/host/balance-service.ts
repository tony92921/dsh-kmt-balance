/**
 * Host half of the balance service: owns the Kuaimitu dashboard session and
 * performs the HTTP calls with Node `fetch`. The refresh cookie and access
 * token stay in the local token file; the browser process never sees them.
 *
 * Mirrors the verified behavior of `kmt-balance.mjs`:
 *  - refresh cookie rotates on every refresh and must be saved back;
 *  - `/api/user/self` returns raw quota units;
 *  - display CNY = quota / 500000 × 6.9.
 *
 * When the session is dead (refresh cookie exhausted or access token
 * rejected), the service hands over to the browser login recovery: the
 * dedicated Edge profile opens on the Kuaimitu console, the user logs in, and
 * the recovered session is written back to the token file. While a recovery
 * is in flight every call reports a "waiting" status instead of spawning a
 * second browser, and a short cooldown prevents endless re-popups after a
 * failed attempt.
 *
 * @module dsh-kmt-balance/host/balance-service
 */

import type { Context } from '@deepseek-ai/cordis'
import { spawn } from 'node:child_process'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-typert-registry'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import {
  BALANCE_NAMESPACE,
  BALANCE_SERVICE,
  type ApiKeyListResult,
  type ApiKeySelectionResult,
  type ApiKeyView,
  type AuxiliaryUsageRecord,
  type BalanceOutcome,
  type BalanceSnapshot,
  type DailyUsageResult,
  type LogoutResult,
  type ModelCapabilityView,
  type ModelPriceView,
  type ModelProbeResult,
  type OpenConsoleResult,
} from '../shared/balance-rpc'
import { loadToken, resolveTokenFile, saveToken, type TokenFile } from './token-file'
import { createGuardedRefresh, type GuardedRefresh } from './token-refresh'
import { HttpError, openKuaimituConsole, recoverKuaimituSession } from './login-recovery'
import { decideAuthRecovery } from './auth-recovery-policy'
import { allowExpiredRevival, decideRenewal } from './session-renewal'
import { KeyService } from './key-service'
import { planCredentialWrites } from './key-routes'
import { catalogOf, modelsToWrite } from './model-catalog'
import { probeModelCapabilities } from './model-probe'
import { ModelCapabilityStore } from './model-capability-store'
import { ModelPriceStore } from './model-price-store'
import {
  priceRequestsOf,
  refreshModelPrices as refreshUpstreamModelPrices,
} from './model-pricing'
import { AuxiliaryUsageStore } from './aux-usage-store'
import { observeAuxiliaryStream } from './aux-usage-capture'
import { modelSpecOf } from './runtime-provider'
import { KUAIMITU_PROVIDERS } from '../shared/turn-cost'
import { fetchTodayStats } from './today-stats'
import { fetchDailyUsage } from './daily-usage'

const API_BASE = 'https://api.52pay.com'
/** Public dashboard the sidebar card links to. */
const CONSOLE_URL = 'https://api.52pay.com/console'
/** /api/status: quota per display unit. */
const QUOTA_PER_UNIT = 500000
/** /api/status: USD→CNY multiplier used by the console display. */
const EXCHANGE_RATE = 6.9
/** Successful snapshots are cached briefly to avoid hammering the API. */
const CACHE_MS = 30_000
/** The 30-day log is ~11 pages, so cache it longer than the balance snapshot. */
const DAILY_CACHE_MS = 10 * 60_000
/** Minimum delay before a failed browser recovery may be retried. */
const RECOVERY_COOLDOWN_MS = 60_000
/** Upper bound on one token exchange, so a stalled request frees the shared slot. */
const REFRESH_TIMEOUT_MS = 15_000
/** Upper bound on a dashboard read, so a stall does not wedge the keep-alive path. */
const API_TIMEOUT_MS = 15_000
/**
 * How long before expiry a proactive renewal starts.
 *
 * Three minutes, not thirty seconds: the card polls every 60s, so a short window
 * can be stepped over between two polls and the token then lapses unrefreshed.
 * Three minutes guarantees several polls land inside it and the renewal completes
 * while the session is still valid.
 */
const REFRESH_LEAD_MS = 3 * 60_000
/**
 * How often the Host checks whether a renewal is due.
 *
 * Only a token-file read happens on most ticks; the network call runs at most
 * once per token lifetime (the guard adds a minimum interval and a failure
 * backoff on top). This is what keeps the session alive when no plugin UI is
 * mounted — the browser side only polls while the card or the composer readout is
 * on screen, which is exactly when the user is least likely to be waiting.
 */
const KEEP_ALIVE_TICK_MS = 60_000

/**
 * The `credentials` service, as this plugin uses it.
 *
 * `set` stores a key; `resolve` reads one back for the runtime adapter. There is
 * no delete: this plugin never removes a secret.
 */
export interface CredentialsAccess {
  set(ref: string, value: string): Promise<unknown> | unknown
  resolve(ref: string): Promise<{ value?: string } | undefined> | { value?: string } | undefined
}

/**
 * Refresh the access token through the refresh cookie; save any rotated cookie.
 * Throws an {@link HttpError} carrying the HTTP status when the server
 * rejects the request, so auth failures can be told apart from outages.
 */
async function refreshToken(file: string, token: TokenFile): Promise<void> {
  if (!token.refresh_cookie) throw new Error('no refresh_cookie in token file — re-export the session from the browser')
  // A TIMEOUT IS REQUIRED, not a nicety.
  //
  // This promise is the single-flight slot body: while it is pending every
  // other caller is handed it instead of starting its own exchange. A request
  // that never settles (half-open TCP after sleep, a station that stops
  // answering) pins that slot forever, no keep-alive tick can recover, and the
  // session sits expired until the user clicks refresh by hand.
  // AbortSignal.timeout turns a stall into an ordinary failure the guard can
  // count and back off from.
  const res = await fetch(`${API_BASE}/api/user/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: `new_api_refresh=${token.refresh_cookie}` },
    signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
  })
  let body: { success?: boolean; message?: string; data?: TokenFile }
  try {
    body = (await res.json()) as typeof body
  } catch {
    body = {}
  }
  if (!body.success) throw new HttpError(`refresh failed: ${body.message ?? String(res.status)}`, res.status)
  if (body.data) {
    token.access_token = body.data.access_token
    token.expires_at = body.data.access_expires_at ?? body.data.expires_at
    token.user = body.data.user
  }
  // The server may rotate the refresh cookie in Set-Cookie; the old one is
  // then invalidated, so the new value must be saved back immediately.
  const setCookie = res.headers.get('set-cookie')
  if (setCookie) {
    const match = /new_api_refresh=([^;]+)/.exec(setCookie)
    if (match?.[1]) token.refresh_cookie = match[1]
  }
  saveToken(file, token)
}

/**
 * The one guarded refresher shared by balance reads and key listings.
 *
 * Both `load()` and `KeyService.ensureToken()` rotate the SAME single-use cookie.
 * They must therefore go through ONE guard, otherwise their independent checks
 * race each other with a stale cookie — the exact burst that produced the
 * station's "登录太频繁" and a lost session. Built at module scope because there
 * is one BalanceService (and one token file) per plugin instance.
 */
const guardedRefresh: GuardedRefresh = createGuardedRefresh(refreshToken)

/** Query the dashboard user object with the given bearer token. */
async function fetchSelf(accessToken: string): Promise<{
  quota: number
  used_quota: number
  request_count: number
}> {
  const res = await fetch(`${API_BASE}/api/user/self`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  })
  let body: { success?: boolean; message?: string; data?: { quota?: number; used_quota?: number; request_count?: number } }
  try {
    body = (await res.json()) as typeof body
  } catch {
    body = {}
  }
  if (!body.success || !body.data) throw new HttpError(`self failed: ${body.message ?? String(res.status)}`, res.status)
  const u = body.data
  return {
    quota: Number(u.quota ?? 0),
    used_quota: Number(u.used_quota ?? 0),
    request_count: Number(u.request_count ?? 0),
  }
}

/**
 * Revoke the dashboard session server-side. The revoke must be attempted with
 * the current access token; failures are swallowed so local sign-out still
 * proceeds on flaky networks.
 */
async function revokeSessionServerSide(accessToken: string | undefined): Promise<boolean> {
  if (!accessToken) return false
  try {
    const res = await fetch(`${API_BASE}/api/user/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    })
    let body: { success?: boolean; data?: { revoked_sid?: string } }
    try {
      body = (await res.json()) as typeof body
    } catch {
      body = {}
    }
    return body.success === true
  } catch {
    return false
  }
}

/**
 * Hand a URL to the operating system's default browser. Used only when the
 * dedicated Kuaimitu browser profile cannot be reached at all.
 * @param url - the absolute URL to open.
 * @returns whether a launcher process was started.
 */
function openWithSystemBrowser(url: string): boolean {
  const command = process.platform === 'win32'
    ? { file: 'cmd', args: ['/c', 'start', '', url] }
    : process.platform === 'darwin'
      ? { file: 'open', args: [url] }
      : { file: 'xdg-open', args: [url] }
  try {
    spawn(command.file, command.args, { stdio: 'ignore', windowsHide: true, detached: true }).unref()
    return true
  } catch {
    return false
  }
}

/** Whether an error means the session itself is rejected (vs. a server outage). */function isAuthFailure(error: unknown): boolean {
  if (error instanceof HttpError) return error.status === 401 || error.status === 403
  if (error instanceof Error) {
    if (/unauthorized|no refresh_cookie/i.test(error.message)) return true
    // A missing token file is also "no session" — the recovery flow lets the
    // user log in for the first time through the same browser popup.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true
  }
  return false
}

/**
 * Remote service implementing `dshKmtBalance.getBalance()`,
 * `refreshBalance()` and `logout()`. Registered under the Cordis key
 * `dshKmtBalance`; the Host Loader resolves it by that name.
 */
export class BalanceService extends TypertRemoteService {
  private readonly tokenFile: string
  private cache: { at: number; snapshot: BalanceSnapshot } | undefined
  private dailyCache: { at: number; value: DailyUsageResult } | undefined
  private readonly lifetime = new AbortController()
  /** A browser login recovery is currently in flight. */
  private recoveryActive = false
  /** Aborts the in-flight recovery, e.g. when the user signs out mid-wait. */
  private recoveryAbort: AbortController | undefined
  /** Earliest timestamp at which a failed recovery may be retried. */
  private nextRecoveryAt = 0
  /**
   * `Date.now()` of the last background revival attempt of a lapsed session.
   *
   * Throttles the exchange to one per {@link REVIVAL_INTERVAL_MS}; `0` means no
   * attempt has run yet, which allows the first one immediately.
   */
  private lastRevivalAt = 0
  /** The user signed out; suppress the automatic browser popup until a manual refresh. */
  private signedOut = false
  /** API-key catalog and its enabled set; shares this service's token file. */
  private readonly keys: KeyService
  /** Persisted results of the live model capability probes. */
  private readonly capabilitiesStore: ModelCapabilityStore
  /** Persisted display views of the station's model price catalog. */
  private readonly pricesStore: ModelPriceStore
  /** Auxiliary model calls (title generation etc.) not in TurnTokenUsage. */
  private readonly auxUsageStore: AuxiliaryUsageStore
  /** child Session id -> parent Session id, captured when subagents are created. */
  private readonly subagentParents = new Map<string, string>()
  /**
   * Rebuilds the runtime routes from `ref -> model ids`.
   *
   * Installed by the registration module once the routes exist. Absent when the
   * Host serves no `llm` service, in which case a tick is still stored but no
   * route can reflect it.
   */
  rebind: ((assigned: Readonly<Record<string, readonly string[]>>) => void) | undefined
  /**
   * Called after a key listing succeeds.
   *
   * Route registration needs the account's keys, which arrive over the network
   * and may fail the first time (an expired token at boot is ordinary). Without
   * this hook a single failed listing at startup would leave the routes
   * unregistered for the rest of the session, because nothing else would try
   * again. Installed by the entry point together with `rebind`.
   */
  onKeysChanged: (() => void) | undefined
  /** Called after a probe writes new model capabilities, so routes re-mount. */
  onCapabilitiesChanged: (() => void) | undefined

  constructor(ctx: Context) {
    super(ctx, BALANCE_SERVICE, { namespace: BALANCE_NAMESPACE })
    this.tokenFile = resolveTokenFile()
    // Reuse the same refresh routine the balance reads use, so a key listing
    // and a balance read can never disagree about a rotated cookie.
    this.keys = new KeyService({ tokenFile: this.tokenFile })
    this.capabilitiesStore = new ModelCapabilityStore(this.tokenFile)
    this.pricesStore = new ModelPriceStore(this.tokenFile)
    this.auxUsageStore = new AuxiliaryUsageStore(this.tokenFile)
    // `session/created` is contributed by the session store plugin, so it is
    // not in this package's static Events type; dispatch through a narrow cast.
    const onSessionCreated = ctx.on as unknown as (
      event: 'session/created',
      listener: (session: { header?: { id?: string; origin?: string; parentSession?: string } }) => void,
      options?: { global?: boolean },
    ) => () => void
    ctx.effect(() => onSessionCreated('session/created', (session) => {
      const header = session?.header
      if (header?.origin === 'subagent' && typeof header.id === 'string' && typeof header.parentSession === 'string') {
        this.subagentParents.set(header.id, header.parentSession)
        if (this.subagentParents.size > 2_000) {
          const oldest = this.subagentParents.keys().next().value
          if (oldest !== undefined) this.subagentParents.delete(oldest)
        }
      }
    }, { global: true }), 'dsh-kmt-balance: subagent parent map')
    ctx.effect(() => ctx.on('llm/stream', (options, next) => {
      return this.interceptAuxiliaryStream(options, next)
    }, { global: true }), 'dsh-kmt-balance: auxiliary usage')
    ctx.effect(() => () => { this.lifetime.abort() }, 'dsh-kmt-balance: balance lifetime')
    // Keep the session warm for as long as the plugin is loaded.
    //
    // Without this the session only ever renews while a plugin surface is on
    // screen (the settings card, or the composer readout when a kuaimitu model is
    // selected). Closed settings plus another provider means no poll at all, so
    // the token lapses and the next visit greets the user with "登录凭证已过期".
    // The timer is unref'd so it never holds the Host process open, and it is
    // disposed with the plugin.
    ctx.effect(() => {
      const timer = setInterval(() => { void this.keepAlive() }, KEEP_ALIVE_TICK_MS)
      timer.unref?.()
      return () => { clearInterval(timer) }
    }, 'dsh-kmt-balance: session keep-alive')
    // One immediate attempt, so a session that lapsed while DSH was closed is
    // revived at start-up instead of greeting the user with "已过期" for a minute.
    // Its own guards keep it to a single exchange.
    void this.keepAlive()
  }

  /**
   * Renew the session and refresh the account snapshot, in the background.
   *
   * Runs on the keep-alive timer. Two guards keep it from becoming the burst the
   * station throttles:
   *
   *  - **only while the token is still valid** — a valid token proves the session
   *    works, so the exchange succeeds; an expired one would be refused and
   *    retrying it is what produced "登录太频繁". A dead session is left for the
   *    user to renew by hand;
   *  - **only when the renewal is due** — most ticks find a fresh token and stop
   *    after a file read.
   *
   * A successful renewal rewrites the token file, which also refreshes the stored
   * account object; the snapshot read afterwards brings `quota`/`requestCount`
   * up to date so the card is current without the user opening it.
   */
  private async keepAlive(): Promise<void> {
    try {
      const token = loadToken(this.tokenFile)
      // `allowRecovery: false` — background work never opens a login browser.
      const renewal = decideRenewal({
        accessToken: token.access_token,
        expiresAt: token.expires_at ?? 0,
        now: Date.now() / 1000,
        leadSeconds: REFRESH_LEAD_MS / 1000,
        allowRecovery: false,
        recoveryActive: this.recoveryActive,
      })

      if (renewal.renew) {
        await guardedRefresh(this.tokenFile, token)
        // Renewed. Re-read the account so the snapshot reflects the new session.
        await this.load(false, true)
        return
      }

      if (renewal.reason !== 'expired') return

      // LAPSED, but possibly still revivable.
      //
      // An expired access token is not a dead session: the refresh cookie lives
      // for days, which is why the settings page's refresh button recovers a
      // session without any browser login. Making the same exchange in the
      // background means the user never has to press it.
      //
      // The bound that keeps this from becoming the station's "登录太频繁": a
      // failed attempt is followed by a growing gap — ten minutes apart at first,
      // then one an hour after repeated failures — and no attempt at all while a
      // browser recovery owns the session. It deliberately NEVER stops outright:
      // an earlier version did, and a brief network blip then killed the
      // keep-alive for the rest of the process, leaving the token expired all
      // night until someone clicked refresh.
      if (!allowExpiredRevival({
        failures: guardedRefresh.stats().failures,
        lastAttemptAt: this.lastRevivalAt,
        now: Date.now(),
      })) {
        return
      }
      this.lastRevivalAt = Date.now()
      await guardedRefresh(this.tokenFile, token)
      // Success: the next tick finds a valid token and refreshes the snapshot.
      this.lastRevivalAt = 0
      await this.load(false, true)
    } catch {
      // Background work never surfaces an error: the card's own read reports the
      // state, and `guardedRefresh` has already applied its backoff.
    }
  }

  /** The keys from the most recent successful listing (empty before the first). */
  lastKnownKeys(): readonly ApiKeyView[] {
    return this.keys.knownKeys()
  }

  /**
   * Load the last good key catalog without any network access.
   *
   * Used by the boot path when the start-up listing fails — the ordinary case,
   * because the access token expires after 15 minutes and DSH is usually closed
   * longer than that. It makes the model picker survive a restart instead of
   * requiring the user to re-pick a model to trigger a retry.
   *
   * @returns the stored keys, or an empty array when nothing was ever listed.
   */
  offlineKeys(): readonly ApiKeyView[] {
    return this.keys.offlineKeys()
  }

  /**
   * Routes recoverable from the saved model ticks, without any network call.
   *
   * The first fallback the boot path tries when the listing fails, because it
   * needs nothing but `kmt-keys.json`. It is also the reason a restart can serve
   * models while the dashboard session is expired: the chat request authenticates
   * with the API key already in the credentials store, so it never needs the
   * balance session at all. Only the balance readout is unavailable.
   *
   * @returns `route-ref -> model ids` from the saved ticks.
   */
  ticksAsAssignment(): Record<string, string[]> {
    return this.keys.ticksAsAssignment()
  }

  /** The per-model ticks the user last saved, as `route-ref -> model ids`. */
  lastKnownTicks(): Record<string, string[]> {
    return this.keys.knownTicks()
  }

  /** List the account's API keys (masked previews only). */
  async listApiKeys(): Promise<ApiKeyListResult> {
    return this.withCapabilities(await this.readKeysAndPrices())
  }

  /** Last persisted price views, read by the Client to estimate turn costs. */
  getModelPrices(): Record<string, ModelPriceView> {
    return this.modelPrices()
  }

  /** Auxiliary model-call usage retained for client-side turn cost sums. */
  getAuxiliaryUsage(): readonly AuxiliaryUsageRecord[] {
    return this.auxUsageStore.read()
  }

  /**
   * Observe auxiliary model calls (not ordinary conversation steps) so their
   * Kuaimitu usage can be folded into the triggering Turn's displayed cost.
   */
  /** Resolve the parent Session of a subagent session, if any. */
  private parentSessionOf(sessionId: string): string | undefined {
    const cached = this.subagentParents.get(sessionId)
    if (cached !== undefined) return cached
    try {
      const sessions = (this.ctx as unknown as { get(name: string): unknown }).get('sessions') as
        | { get(id: string): { header?: { origin?: string; parentSession?: string } } | undefined }
        | undefined
      const header = sessions?.get(sessionId)?.header
      if (header?.origin === 'subagent' && typeof header.parentSession === 'string') {
        this.subagentParents.set(sessionId, header.parentSession)
        return header.parentSession
      }
    } catch {
      // A missing sessions service just means subagent attribution is unavailable.
    }
    return undefined
  }

  private interceptAuxiliaryStream(
    options: Pick<GenerateOptions, 'provider' | 'model'> & { readonly sessionId?: unknown; readonly purpose?: unknown },
    next: () => AsyncIterable<StreamChunk>,
  ): AsyncIterable<StreamChunk> {
    const purpose = typeof options.purpose === 'string' ? options.purpose : undefined
    const sessionId = typeof options.sessionId === 'string' ? options.sessionId : undefined
    const parentSession = sessionId === undefined ? undefined : this.parentSessionOf(sessionId)
    const isSubagent = parentSession !== undefined
    if (sessionId === undefined || !KUAIMITU_PROVIDERS.has(options.provider)) return next()
    // Ordinary auxiliary calls carry a `purpose`; subagent model calls do not,
    // but their Session has a parentSession linking them to the triggering Turn.
    if (!isSubagent && purpose === undefined) return next()
    const startedAt = Date.now()
    const stream = next()
    return observeAuxiliaryStream(stream, (usage) => {
      try {
        this.auxUsageStore.add({
          sessionId,
          ...parentSession === undefined ? {} : { parentSession },
          purpose: purpose ?? 'subagent',
          provider: options.provider,
          model: options.model,
          startedAt,
          finishedAt: Date.now(),
          ...usage,
        })
      } catch {
        // Auxiliary accounting must never interrupt the model stream.
      }
    })
  }

  /** Last persisted probe results, keyed by model id. */
  modelCapabilities(): Record<string, ModelCapabilityView> {
    return this.capabilitiesStore.read()
  }

  /** Last persisted model price views, keyed by model id. */
  modelPrices(): Record<string, ModelPriceView> {
    return this.pricesStore.read()
  }

  /** Attach the stored capability map to a listing result. */
  private withCapabilities(result: ApiKeyListResult): ApiKeyListResult {
    return {
      ...result,
      capabilities: this.modelCapabilities(),
      prices: this.modelPrices(),
    }
  }

  /**
   * Refresh the stored prices for every model just read from any key's
   * `model_limits`, including keys that are not ticked for DSH use.
   *
   * Pricing is display-only, so a failure here must not fail the key listing:
   * keep the previous catalog and let the listing succeed with its fresh key
   * and model data. With no listed models there is nothing to price, so clear
   * the stale catalog without calling the station.
   */
  private async refreshPricesForKeys(keys: readonly ApiKeyView[]): Promise<void> {
    const requests = priceRequestsOf(keys)
    try {
      if (requests.length === 0) {
        this.pricesStore.replace({})
        return
      }
      const prices = await refreshUpstreamModelPrices(requests)
      this.pricesStore.replace(prices)
    } catch {
      // Keep the last good catalog when the public pricing endpoint is down.
    }
  }

  /** Read the live key catalog, then refresh prices for all its model_limits members. */
  private async readKeysAndPrices(): Promise<ApiKeyListResult> {
    const listed = await this.keys.list()
    if (listed.ok) await this.refreshPricesForKeys(listed.keys)
    return listed
  }

  /**
   * Run the tiny live probes for every currently ticked model, persist each
   * verdict as soon as it arrives, then let the route registration re-mount
   * with the refreshed metadata.
   */
  async probeModelCapabilities(): Promise<ModelProbeResult> {
    const listed = await this.readKeysAndPrices()
    if (!listed.ok) {
      return {
        ok: false,
        capabilities: this.modelCapabilities(),
        prices: this.modelPrices(),
        error: listed.error ?? 'failed to list API keys',
      }
    }
    const catalogs = catalogOf(listed.keys, listed.ticks)
    const credentials = this.credentials()
    let runTokens = 0
    let sawRunTokens = false
    for (const catalog of catalogs) {
      let apiKey: string | undefined
      try {
        apiKey = (await credentials?.resolve(catalog.ref))?.value
      } catch {
        apiKey = undefined
      }
      for (const model of catalog.selected) {
        if (apiKey === undefined || apiKey.length === 0) {
          const failed: ModelCapabilityView = {
            ...(this.modelCapabilities()[model] ?? { model }),
            model,
            error: 'API key is not synced to DSH; re-tick the key or run sync first',
          }
          this.capabilitiesStore.set(failed)
          continue
        }
        const spec = modelSpecOf(model)
        const thinkingFormat = spec.compat?.thinkingFormat === 'qwen' ? 'qwen' : 'openai'
        try {
          const result = await probeModelCapabilities({ model, apiKey, thinkingFormat })
          // Keep the last definite verdict for a capability the new probe
          // could not decide (e.g. one request hit a network error). Token
          // cost always belongs to the latest run, so clear it when unknown.
          const merged: ModelCapabilityView = {
            ...(this.modelCapabilities()[model] ?? { model }),
            ...result,
            model,
          }
          if (result.tokens === undefined) delete merged.tokens
          this.capabilitiesStore.set(merged)
          if (result.tokens !== undefined) {
            runTokens += result.tokens
            sawRunTokens = true
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          const failed: ModelCapabilityView = {
            ...(this.modelCapabilities()[model] ?? { model }),
            model,
            error: message.slice(0, 600),
          }
          delete failed.tokens
          this.capabilitiesStore.set(failed)
        }
      }
    }
    this.onCapabilitiesChanged?.()
    return {
      ok: true,
      capabilities: this.modelCapabilities(),
      prices: this.modelPrices(),
      ...sawRunTokens ? { tokens: runTokens } : {},
    }
  }

  /**
   * Persist which keys DSH may use.
   *
   * The wire carries these as plain JSON (`source: 'json'` is passed through
   * undecoded), so the shape is validated here rather than by a codec.
   *
   * @param ids - the keys the user ticked.
   */
  async selectApiKeys(ids: number[]): Promise<ApiKeySelectionResult> {
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'number' || !Number.isInteger(id) || id < 0)) {
      return { keys: [], ok: false, error: 'the key selection was not a list of key ids' }
    }
    const selected = await this.keys.select(ids)
    if (selected.ok) await this.refreshPricesForKeys(selected.keys)
    return { ...selected, prices: this.modelPrices() }
  }

  /**
   * Write each enabled key's value under the ref its route names.
   *
   * **Additive only.** An earlier version also cleared the refs of routes with no
   * enabled key, and that was wrong twice over: it deleted secrets the user had
   * put there (this plugin is not the only writer of `.credentials.yaml`), and it
   * ran against stale state after a restart, so a valid key could vanish between
   * two page loads. Removing a credential is now something the user does in the
   * station's console, not a side effect of opening a settings page.
   *
   * A route with no enabled key therefore keeps whatever credential it had, and
   * its models stay listed. That is the honest reading of "I did not ask for
   * this key to be removed".
   */
  async syncApiKeys(): Promise<ApiKeyListResult> {
    const listed = await this.readKeysAndPrices()
    if (!listed.ok) return this.withCapabilities(listed)
    const plan = planCredentialWrites(listed.keys)
    for (const target of plan.write) {
      const written = await this.keys.materialize(target.keyId, target.ref, (ref, value) => this.putCredential(ref, value))
      if (!written.ok) return this.withCapabilities({ keys: listed.keys, ticks: listed.ticks, ok: false, error: written.error })
    }
    // `materialize` only writes credentials; it does not change the catalog.
    // Reuse the listing that already refreshed prices instead of reading the
    // station (and its model_limits) a second time.
    this.onKeysChanged?.()
    return this.withCapabilities(listed)
  }

  /**
   * Persist the per-model ticks and hand them to the runtime registration.
   *
   * A tick list is the user's choice of models. It is stored locally and then
   * pushed to whatever exposes `rebind`, which rebuilds the served catalog in
   * place — no configuration document is touched, so the Models page never
   * grows an editable profile for these routes.
   *
   * @param ticks - `route-ref -> model ids`; a missing ref means "all available".
   */
  async applyModelTicks(ticks: Record<string, string[]>): Promise<ApiKeyListResult> {
    // PERSIST FIRST. The choice itself is local and must never depend on the
    // dashboard session: an earlier ordering returned early when the listing
    // failed, so a tick made while the session was expired was discarded — the
    // user saw their selection rejected and had to sign in before it could be
    // remembered. Writing first also means the ticks fallback on the next start
    // reflects the newest choice.
    this.keys.storeTicks(ticks)
    // Whatever is on disk right now is a valid catalog to rebuild from, so the
    // routes reflect the new ticks even if the network is unavailable.
    const offline = this.keys.ticksAsAssignment()
    this.rebind?.(offline)

    const listed = await this.readKeysAndPrices()
    if (!listed.ok) return this.withCapabilities(listed)
    const catalogs = catalogOf(listed.keys, ticks)
    if (catalogs.length > 0) {
      const assigned: Record<string, string[]> = {}
      for (const catalog of catalogs) assigned[catalog.ref] = modelsToWrite(catalog).map((model) => model.id)
      this.rebind?.(assigned)
    }
    return this.withCapabilities(listed)
  }

  /**
   * Write one credential through the `credentials` service.
   *
   * Going through the service (rather than editing `.credentials.yaml`) keeps
   * its change notifications, so `llm-pi-ai` re-resolves the key for the next
   * request and the model list refreshes without a restart.
   *
   * @param ref - the reference name a provider profile names.
   * @param value - the secret.
   */
  private async putCredential(ref: string, value: string): Promise<void> {
    const credentials = this.credentials()
    if (credentials === undefined) throw new Error('the credentials service is unavailable; cannot store a key')
    await credentials.set(ref, value)
  }

  /**
   * The `credentials` service, as this plugin uses it.
   *
   * Deliberately exposes only `set` for writing and `resolve` for reading back:
   * this plugin writes credentials so its keys can serve models, and it never
   * removes one. `unset` was removed together with the reconciliation sweep that
   * used it — deleting a secret is the user's decision in the station's console,
   * not a side effect of a page load.
   */
  credentials(): CredentialsAccess | undefined {
    return (this.ctx as unknown as { get(name: string): unknown }).get('credentials') as
      | CredentialsAccess
      | undefined
  }


  async getBalance(): Promise<BalanceOutcome> {
    return this.load(false, false)
  }

  /**
   * Explicit user refresh: bypasses the short read cache so the button always
   * re-reads the live session, and lets a dead session open the login browser.
   */
  async refreshBalance(): Promise<BalanceOutcome> {
    // An explicit refresh discards the 30-day chart cache too, so the user's
    // refresh action updates every number on the page.
    this.dailyCache = undefined
    return this.load(true, true)
  }

  /**
   * Read the last 30 days of daily token usage and CNY consumption.
   *
   * Kept separate from `getBalance` so the 60-second balance poll never pages
   * through the consumption log. The Client asks for it only while the chart is
   * visible; a short Host-side cache deduplicates the two mounted seats.
   */
  async getDailyUsage(): Promise<DailyUsageResult> {
    const cached = this.dailyCache
    if (cached !== undefined && Date.now() - cached.at < DAILY_CACHE_MS) return cached.value
    try {
      const token = loadToken(this.tokenFile)
      const result = await fetchDailyUsage(token.access_token ?? '')
      if (result.ok) this.dailyCache = { at: Date.now(), value: result }
      return result
    } catch (error) {
      if (isAuthFailure(error)) {
        const outcome = this.handleAuthFailure(false)
        return { ok: false, error: 'error' in outcome ? outcome.error : '登录已失效', days: [] }
      }
      return { ok: false, error: error instanceof Error ? error.message : String(error), days: [] }
    }
  }

  /**
   * Open the Kuaimitu console in a browser. The dedicated `kmt-browser` profile
   * is used first so the page lands on the signed-in console; when neither that
   * browser nor its Edge binary is available the URL goes to the operating
   * system's default browser instead.
   */
  async openConsole(): Promise<OpenConsoleResult> {
    if (await openKuaimituConsole()) return { opened: true }
    return { opened: openWithSystemBrowser(CONSOLE_URL) }
  }

  /**
   * Read the dashboard through the local session.
   * @param allowRecovery - whether a dead session may open the login browser.
   * @param force - whether to bypass the short-lived snapshot cache.
   */
  private async load(allowRecovery: boolean, force: boolean): Promise<BalanceOutcome> {
    const now = Date.now()
    if (!force && this.cache && now - this.cache.at < CACHE_MS) return { ok: true, value: this.cache.snapshot }
    // While a browser login is in flight, the recovery module is already
    // watching for the new session. The card's 2.5s poll would otherwise call
    // straight through to refreshToken + fetchSelf with the known-dead token,
    // retrying the refresh endpoint and re-detecting "not logged in" several
    // times a second across both mounted seats — the burst the station answers
    // with "登录太频繁". Return a quiet waiting result and let the recovery own
    // this window; it clears `recoveryActive` the moment a fresh token lands,
    // so the very next poll picks the balance up normally.
    if (this.recoveryActive) {
      return {
        ok: false,
        error: '登录已失效，正在等待浏览器登录…',
        sessionValid: false,
        recovering: true,
      }
    }
    try {
      const token = loadToken(this.tokenFile)
      const expiresAt = token.expires_at ?? 0
      // Renewal is the one decision that keeps a session alive without becoming
      // the burst the station throttles, so it lives in a pure rule that both
      // this read and the keep-alive timer consult. See `session-renewal`.
      const renewal = decideRenewal({
        accessToken: token.access_token,
        expiresAt,
        now: now / 1000,
        leadSeconds: REFRESH_LEAD_MS / 1000,
        allowRecovery,
        recoveryActive: this.recoveryActive,
      })
      if (renewal.renew) {
        await guardedRefresh(this.tokenFile, token)
        // The refresh rewrote the token file; re-read it so the request below
        // uses the credential that was just issued.
        Object.assign(token, loadToken(this.tokenFile))
      }
      const u = await fetchSelf(token.access_token ?? '')
      const todayStats = await fetchTodayStats(token.access_token ?? '')
      const cny = (units: number): number => Number((units / QUOTA_PER_UNIT * EXCHANGE_RATE).toFixed(2))
      const snapshot: BalanceSnapshot = {
        balanceCny: cny(u.quota),
        usedCny: cny(u.used_quota),
        totalCny: cny(u.quota + u.used_quota),
        quota: u.quota,
        usedQuota: u.used_quota,
        todayUsedCny: todayStats.quota === undefined ? 0 : cny(todayStats.quota),
        ...todayStats.requestCount === undefined ? {} : { todayRequestCount: todayStats.requestCount },
        requestCount: u.request_count,
        tokenExpiresAt: token.expires_at ?? 0,
        fetchedAt: new Date().toISOString(),
        sessionValid: true,
      }
      this.cache = { at: Date.now(), snapshot }
      // A successful fetch proves the session is alive again.
      this.signedOut = false
      return { ok: true, value: snapshot }
    } catch (error) {
      if (isAuthFailure(error)) return this.handleAuthFailure(allowRecovery)
      // Never leak raw credentials; surface only a safe user-facing reason.
      const message = error instanceof Error ? error.message : String(error)
      if (/access_token|cookie|Bearer/i.test(message)) {
        return {
          ok: false,
          error: '登录凭证已过期，点击刷新以重新登录快米兔',
          sessionValid: false,
          recovering: this.recoveryActive,
        }
      }
      // A throttled or failing upstream is not an auth problem, so the login
      // browser stays shut; report a short reason the card can render.
      if (error instanceof HttpError && error.status !== undefined) {
        return {
          ok: false,
          error: `快米兔接口暂时不可用（HTTP ${error.status}），请稍后重试`,
          sessionValid: this.sessionPresent(),
          recovering: this.recoveryActive,
        }
      }
      return { ok: false, error: message, sessionValid: this.sessionPresent(), recovering: this.recoveryActive }
    }
  }

  /**
   * Sign out locally and revoke the server session. The token file is removed
   * so the next mount poll reports "no session" instead of a stale credential;
   * the `signedOut` flag keeps that mount poll from opening a browser.
   */
  async logout(): Promise<LogoutResult> {
    // A recovery started earlier must not quietly write a session back after
    // the user asked to be signed out; aborting also closes a browser we own.
    this.recoveryAbort?.abort()
    let revoked = false
    try {
      const token = loadToken(this.tokenFile)
      revoked = await revokeSessionServerSide(token.access_token)
    } catch {
      revoked = false
    }
    try {
      await import('node:fs').then((fs) => fs.promises.rm(this.tokenFile, { force: true }))
    } catch {
      // Best effort; an undeletable file only leaves a stale token behind.
    }
    this.cache = undefined
    this.dailyCache = undefined
    this.nextRecoveryAt = 0
    this.signedOut = true
    return { revoked }
  }

  /** Whether a token file with a bearer token currently exists on disk. */
  private sessionPresent(): boolean {
    try {
      const token = loadToken(this.tokenFile)
      return Boolean(token.access_token)
    } catch {
      return false
    }
  }

  /** Route a dead session through the browser login recovery. */
  private handleAuthFailure(allowRecovery: boolean): BalanceOutcome {
    const decision = decideAuthRecovery({
      allowRecovery,
      signedOut: this.signedOut,
      recoveryActive: this.recoveryActive,
      nextRecoveryAt: this.nextRecoveryAt,
      now: Date.now(),
    })
    if (decision.kind === 'recover') {
      // An explicit refresh is the user asking to sign in again, so a previous
      // sign-out must not keep the login browser suppressed.
      this.signedOut = false
      this.recoveryActive = true
      this.nextRecoveryAt = Date.now() + RECOVERY_COOLDOWN_MS
      void this.runRecovery()
    }
    // `recovering` tells the card a login window is open, so it can keep
    // re-checking quietly and swap in the balance the moment it lands.
    return {
      ok: false,
      error: decision.error,
      sessionValid: false,
      recovering: decision.kind === 'recover' || this.recoveryActive,
    }
  }

  /** Run the recovery in the background; never blocks the caller. */
  private async runRecovery(): Promise<void> {
    this.recoveryAbort?.abort()
    const controller = new AbortController()
    this.recoveryAbort = controller
    try {
      const result = await recoverKuaimituSession({
        tokenFile: this.tokenFile,
        signal: AbortSignal.any([this.lifetime.signal, controller.signal]),
      })
      if (result.ok) {
        // Fresh session persisted — drop the stale cache and allow the next
        // poll to retry immediately.
        this.cache = undefined
        this.nextRecoveryAt = 0
        this.signedOut = false
        // THE POINT OF THIS BLOCK. A recovered session is the first moment the
        // key listing can succeed, and `onKeysChanged` is what rebuilds the
        // model routes. Without this the routes stayed empty after a successful
        // login, so the picker only refilled once the user opened the settings
        // page — whose save retried the listing. That is exactly the "I have to
        // re-pick a model" symptom; the login succeeded, nothing re-mounted.
        //
        // The user's saved ticks are already on disk, so this re-mount serves
        // the same models they chose last time. It never blocks the login flow:
        // a failure here leaves the offline snapshot in place.
        void this.readKeysAndPrices().then((listing) => {
          if (listing.ok) this.onKeysChanged?.()
        }).catch(() => {
          // Routes keep whatever the offline snapshot mounted.
        })
      }
    } catch {
      // Unexpected failure: keep the cooldown so we do not re-pop instantly.
    } finally {
      if (this.recoveryAbort === controller) this.recoveryAbort = undefined
      this.recoveryActive = false
    }
  }
}
