/**
 * Handwritten public Typert boundary, shared by the Host and Client halves of
 * `dsh-kmt-balance`.
 *
 * The Host owns the Kuaimitu session (refresh cookie + access token live only
 * in the local token file, never in the browser). The Client only ever sees
 * the computed snapshot.
 *
 * @module dsh-kmt-balance/shared/balance-rpc
 */

import type { InvocationDescriptor, RemoteResult, TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'

/** Cordis service key owning the method. */
export const BALANCE_SERVICE = 'dshKmtBalance'
/** Wire namespace for the Remote method. */
export const BALANCE_NAMESPACE = 'dshKmtBalance'

/**
 * Computed balance snapshot, in the same display currency as the console:
 * CNY = quota / quota_per_unit × usd_exchange_rate, with quota_per_unit =
 * 500000 and usd_exchange_rate = 6.9 for this station.
 */
export interface BalanceSnapshot {
  /** Remaining quota in CNY. */
  balanceCny: number
  /** Cumulative used quota in CNY. */
  usedCny: number
  /** Total (remaining + used) in CNY. */
  totalCny: number
  /** Raw remaining quota units. */
  quota: number
  /** Raw used quota units. */
  usedQuota: number
  /** Quota consumed since local midnight, in CNY. */
  todayUsedCny: number
  /** Consumption request count since local midnight, from `/api/log/self` `data.total`. */
  todayRequestCount?: number
  /** Total inference request count for the account. */
  requestCount: number
  /** Unix seconds when the access token expires. */
  tokenExpiresAt: number
  /** ISO timestamp of this fetch. */
  fetchedAt: string
  /** Whether a usable Kuaimitu session is present right now. */
  sessionValid: boolean
}

/** One local calendar day's usage in the trailing 30-day window. */
export interface DailyUsagePoint {
  /** Local date, `YYYY-MM-DD`. */
  date: string
  /** Raw quota units consumed (billing unit). */
  quota: number
  /** Consumption in CNY, derived from `quota / 500000 × 6.9`. */
  cny: number
  /** Prompt tokens from the consumption log. */
  promptTokens: number
  /** Completion tokens from the consumption log. */
  completionTokens: number
  /** `promptTokens + completionTokens`. */
  tokens: number
  /** Consumption requests in this day (`type=2` log rows). */
  requests: number
}

/** Result of the trailing-30-days daily usage read. */
export interface DailyUsageResult {
  ok: boolean
  /** Exactly 30 ascending points (including today) on success; empty on failure. */
  days: DailyUsagePoint[]
  /** Number of log rows that fell inside the 30-day window. */
  matched?: number
  error?: string
}

/** Outcome of an explicit logout. */
export interface LogoutResult {
  /** Whether the server confirmed the session revoke. */
  revoked: boolean
}

/** Outcome of opening the dashboard console in a browser. */
export interface OpenConsoleResult {
  /** Whether a browser window was launched (or handed the URL). */
  opened: boolean
}

/**
 * Client-visible Remote face for the balance namespace. Every method is
 * zero-argument on purpose — see {@link BALANCE_DESCRIPTORS}.
 */
export interface BalanceRemote {
  /** Quiet read: reports a dead session without opening the login browser. */
  getBalance(): Promise<RemoteResult<BalanceOutcome>>
  /** Explicit user refresh: a dead session may open the login browser. */
  refreshBalance(): Promise<RemoteResult<BalanceOutcome>>
  /** Open the Kuaimitu console (the dashboard "workbench") in a browser. */
  openConsole(): Promise<RemoteResult<OpenConsoleResult>>
  logout(): Promise<RemoteResult<LogoutResult>>
  /** List the account's API keys (masked preview only; never the secret). */
  listApiKeys(): Promise<RemoteResult<ApiKeyListResult>>
  /** Read the last 30 days of daily token usage and CNY consumption. */
  getDailyUsage(): Promise<RemoteResult<DailyUsageResult>>
  /** Read the persisted per-model price views for client-side turn estimates. */
  getModelPrices(): Promise<RemoteResult<Record<string, ModelPriceView>>>
  /** Read auxiliary model-call usage (e.g. automatic session titles) attributed to sessions. */
  getAuxiliaryUsage(): Promise<RemoteResult<readonly AuxiliaryUsageRecord[]>>
  /** Persist which keys DSH may use. */
  selectApiKeys(ids: number[]): Promise<RemoteResult<ApiKeySelectionResult>>
  /**
   * Pull the enabled keys' full values into the credentials store under the
   * refs their provider profiles name, then report the resulting catalog.
   */
  syncApiKeys(): Promise<RemoteResult<ApiKeyListResult>>
  /**
   * Persist the per-model ticks and write them into `llm-pi-ai`'s config, so
   * the model picker serves exactly the ticked models.
   */
  applyModelTicks(ticks: Record<string, string[]>): Promise<RemoteResult<ApiKeyListResult>>
  /**
   * Run tiny live capability probes for every currently ticked model and
   * persist the discovered thinking levels / image support.
   */
  probeModelCapabilities(): Promise<RemoteResult<ModelProbeResult>>
}

/** One stored API key as the browser is allowed to see it. */
export interface ApiKeyView {
  id: number
  name: string
  /** Masked preview — the only form this value takes on the wire. */
  masked: string
  enabled: boolean
  status: number
  models: string[]
  modelLimited: boolean
  /** Station token group (e.g. auto / Deepseek); used for price display. */
  group?: string
  remainQuota: number
  usedQuota: number
  /** Station marks the key as uncapped; show used amount instead of remaining. */
  unlimitedQuota: boolean
  expiredAt: number
}

/** Result of listing keys. */
export interface ApiKeyListResult {
  keys: ApiKeyView[]
  /**
   * The saved per-route model ticks, as `route-ref -> model ids`.
   *
   * Present on every listing, including a failed one, because it is the only way
   * the browser can learn them: they live in `kmt-keys.json`, which the Client
   * cannot read. A missing ref means "no explicit choice yet" (render every model
   * ticked); an empty array means the user unticked everything.
   */
  ticks: Record<string, string[]>
  ok: boolean
  error?: string
  /** Last persisted live-probe results, keyed by model id. */
  capabilities?: Record<string, ModelCapabilityView>
  /** Model price views refreshed from the public catalog for the listed keys. */
  prices?: Record<string, ModelPriceView>
}

/** One model's verified live capabilities. */
export interface ModelCapabilityView {
  model: string
  /** DSH effort ids accepted by the station besides `off` (e.g. low/high). */
  efforts?: string[]
  /** Whether the image probe got the correct colour answer. */
  image?: boolean
  /** Total prompt + completion tokens spent by the latest probe of this model. */
  tokens?: number
  /** ISO timestamp of the last probe. */
  testedAt?: string
  /** Non-fatal probe errors (a failed network call must not erase a verdict). */
  error?: string
}

/** Outcome of the explicit "refresh model information" action. */
export interface ModelProbeResult {
  ok: boolean
  /** All stored records after the run, keyed by model id. */
  capabilities: Record<string, ModelCapabilityView>
  /** Total tokens spent by this run across all probed models. */
  tokens?: number
  /** Model price views refreshed while reading the key catalog for this run. */
  prices?: Record<string, ModelPriceView>
  error?: string
}

/** One price tier (standard/peak/off_peak/long_context/...) in CNY per million tokens. */
export interface ModelPriceTier {
  name: string
  inputPerMillion?: number
  outputPerMillion?: number
  cacheReadPerMillion?: number
  cacheWritePerMillion?: number
}

/** Display-ready price view for one model. */
export interface ModelPriceView {
  model: string
  /** Short human-readable CNY summary (empty when no price is known). */
  summary?: string
  /** Structured tiers for later per-turn estimation. */
  tiers?: ModelPriceTier[]
  /** Group whose discount was applied (e.g. Deepseek, auto). */
  group?: string
  /** Station billing expression; selects the applicable tier for a request. */
  billingExpr?: string
  fetchedAt?: string
  error?: string
}

/** Provider-reported token buckets for one auxiliary model call. */
export interface AuxiliaryTokenUsage {
  /** Uncached prompt input. */
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
}

/** One auxiliary model call recorded outside the main Turn token accounting. */
export interface AuxiliaryUsageRecord extends AuxiliaryTokenUsage {
  /** Session whose request triggered this call. */
  sessionId: string
  /**
   * Parent session for a subagent model call. The subagent runs in its own
   * Session, so the parent's reply can only attribute the spend through this.
   */
  parentSession?: string
  /** DSH request purpose, e.g. `session-title` or `subagent`. */
  purpose: string
  provider: string
  model: string
  /** Unix epoch ms when the stream started. */
  startedAt: number
  /** Unix epoch ms when usage was received / the stream settled. */
  finishedAt: number
}

/** Result of changing the enabled set. */
export interface ApiKeySelectionResult {
  keys: ApiKeyView[]
  ok: boolean
  /** Model price views refreshed from the catalog read behind the selection. */
  prices?: Record<string, ModelPriceView>
  error?: string
}

/**
 * Business outcome carried across the Remote boundary. The error branch also
 * reports whether a session is present so the client can enable/disable the
 * sign-out affordance without an extra round trip, and whether a browser login
 * recovery is in flight so the card can wait for it instead of repeating
 * "login expired" at a user who is already typing their password.
 */
export type BalanceOutcome =
  | { ok: true; value: BalanceSnapshot }
  | {
    ok: false
    error: string
    sessionValid: boolean
    /** A Kuaimitu login window is open and the recovered session is expected. */
    recovering: boolean
  }

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteNamespaceMap {
    dshKmtBalance: BalanceRemote
  }
}

/**
 * A hand-written codec that satisfies BOTH validators on the parameter path.
 *
 * Two independent gates check a parameter, and a codec must clear both:
 *
 *  1. the Client bundle's `requireStrictInputs` — `codec.mode === 'strict'`;
 *  2. the Host registry's `validateCodec` — a **non-empty `typeSymbol`**, plus a
 *     `create()` factory returning something with `parse()`.
 *
 * Missing the second is what produced `web boot: 1 entry did not activate /
 * dsh-kmt-balance: failed`: the bundle mounted, the Host refused the
 * registration, and the entry aborted. The `typeSymbol` is a string brand, so a
 * codec written by hand can declare one; the gateway only compares it against a
 * provider for `lookup`/`context` parameters, which this plugin never declares.
 *
 * `parse` runs per call, so a malformed list is refused at the boundary instead
 * of reaching the Host's network code.
 *
 * @param typeSymbol - stable brand for this wire type.
 * @param parse - validates one wire value and returns it narrowed.
 * @returns a codec accepted by the client mount and the Host registry.
 */
export function strictCodec<T>(
  typeSymbol: string,
  parse: (value: unknown) => T,
): {
  mode: 'strict'
  typeSymbol: string
  create: () => { parse: (value: unknown) => T }
} {
  return { mode: 'strict', typeSymbol, create: () => ({ parse }) }
}

/** Accept a list of finite, non-negative integers (station key ids). */
function parseKeyIds(value: unknown): number[] {
  if (!Array.isArray(value)) throw new TypeError('expected an array of key ids')
  return value.map((entry) => {
    if (typeof entry !== 'number' || !Number.isInteger(entry) || entry < 0) {
      throw new TypeError('each key id must be a non-negative integer')
    }
    return entry
  })
}

/**
 * Accept a `route-ref -> model ids` map.
 *
 * A tick is only ever a model id: the ref must look like an environment-style
 * name, and every listed id must be a non-empty string. Refusing anything else
 * here keeps a malformed map from reaching the config writer.
 */
function parseModelTicks(value: unknown): Record<string, string[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('expected a map of route refs to model ids')
  }
  const ticks: Record<string, string[]> = {}
  for (const [ref, ids] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(ref)) throw new TypeError(`invalid route ref ${JSON.stringify(ref)}`)
    if (!Array.isArray(ids)) throw new TypeError(`model ticks for ${ref} must be an array`)
    ticks[ref] = ids.map((id) => {
      if (typeof id !== 'string' || id === '') throw new TypeError('each model id must be a non-empty string')
      return id
    })
  }
  return ticks
}

/**
 * Hand-written descriptors for the source-launch path (this package has no
 * Typert build pipeline, so no generated descriptors exist).
 *
 * The balance methods stay zero-argument. `selectApiKeys` carries the chosen ids
 * through {@link strictCodec} — see that factory for the two rules a parameter
 * codec has to satisfy, and the boot failure that taught us the second one.
 */
export const BALANCE_DESCRIPTORS: readonly InvocationDescriptor[] = [{
  id: 'dsh-kmt-balance#getBalance.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'getBalance',
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#refreshBalance.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'refreshBalance',
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#openConsole.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'openConsole',
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#logout.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'logout',
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#listApiKeys.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'listApiKeys',
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#getDailyUsage.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'getDailyUsage',
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#getModelPrices.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'getModelPrices',
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#getAuxiliaryUsage.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'getAuxiliaryUsage',
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#selectApiKeys.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'selectApiKeys',
  invocation: { kind: 'direct' },
  parameters: [{
    name: 'ids',
    wire: 'ids',
    source: 'json',
    codec: strictCodec('dsh-kmt-balance/ApiKeyIdList', parseKeyIds) as unknown as InvocationDescriptor['parameters'][number]['codec'],
  }],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#syncApiKeys.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'syncApiKeys',
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#applyModelTicks.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'applyModelTicks',
  invocation: { kind: 'direct' },
  parameters: [{
    name: 'ticks',
    wire: 'ticks',
    source: 'json',
    codec: strictCodec('dsh-kmt-balance/ModelTicks', parseModelTicks) as unknown as InvocationDescriptor['parameters'][number]['codec'],
  }],
  result: { mode: 'src-json' },
}, {
  id: 'dsh-kmt-balance#probeModelCapabilities.v1',
  service: BALANCE_SERVICE,
  namespace: BALANCE_NAMESPACE,
  method: 'probeModelCapabilities',
  invocation: { kind: 'direct' },
  parameters: [],
  result: { mode: 'src-json' },
}]

export const BALANCE_REMOTE: TypertRemoteContribution = {
  package: 'dsh-kmt-balance',
  descriptors: BALANCE_DESCRIPTORS,
}
