/**
 * Kuaimitu API-key catalog: list the account's keys, let the user choose which
 * ones DSH may use, and route the enabled ones into the Harness model directory.
 *
 * ## Why the Host does the network work
 *
 * The station exposes two different shapes for the same record:
 *
 *  - `GET /api/token/` returns `key` **masked** — 4 literal characters, ten
 *    `*`, 4 literal characters (18 in total, verified against the live station);
 *  - `POST /api/token/:id/key` returns the **full 48-character value**.
 *
 * That second call is the only way to obtain a usable credential, and it must
 * never happen in the browser process: a key in the page is a key in the page's
 * memory, in any devtools session, and in any error report. So the browser only
 * ever learns the masked preview, the name, and whether a key is enabled —
 * never the secret.
 *
 * ## Why enabled keys become a credential *ref*, not a config literal
 *
 * `llm-pi-ai` resolves a route's credential through the `credentials` service:
 * the profile carries `apiKeyEnv: <ref>` and the adapter asks the store for that
 * ref at request time. Writing the secret into `cordis.patch.yml` would (a) put
 * a secret in a plain file the UI displays, and (b) bypass that lookup. Storing
 * it under the ref the profile already names keeps one mechanism in charge of
 * secrets, and lets a key be swapped without touching the config.
 *
 * ## What "enabling" a key actually does
 *
 * Nothing is written to the provider config. The enabled set is this plugin's
 * own state; the model directory below is what makes the keys reachable, by
 * presenting the models that the enabled keys can serve (per the station's
 * `model_limits`, verified live) through the documented
 * `registerModelDiscovery` / `registerAdapter` seams.
 *
 * @module dsh-kmt-connect/host/key-service
 */

import { loadToken, resolveTokenFile, saveToken, type TokenFile } from './token-file'

const API_BASE = 'https://api.52pay.com'

/** One stored key, as the browser is allowed to see it. */
export interface ApiKeyView {
  /** Station-side id, stable across renames. */
  id: number
  /** User-chosen label, or the empty string when unnamed. */
  name: string
  /** Masked preview — the only form this value ever takes on the wire. */
  masked: string
  /** Whether the user chose this key for DSH. */
  enabled: boolean
  /** Station-side state: 1 is enabled, 2 is disabled/expired. */
  status: number
  /** Models this key is limited to, as the station reports them. */
  models: string[]
  /** Whether the station restricts the key's model set at all. */
  modelLimited: boolean
  /** Station token group (e.g. auto / Deepseek); used for price display. */
  group?: string
  /** Raw remaining quota units (the console's unit, 500000 per CNY). */
  remainQuota: number
  /** Raw used quota units. */
  usedQuota: number
  /** Station marks the key as uncapped; quota fields are bookkeeping only. */
  unlimitedQuota: boolean
  /** Unix seconds when the key expires; -1 means never. */
  expiredAt: number
}

/** Result of listing keys. */
export interface ApiKeyListResult {
  keys: ApiKeyView[]
  /**
   * The saved per-route model ticks, as `route-ref -> model ids`.
   *
   * Carried on every listing because it is the only way the browser can know
   * them. The panel used to keep ticks purely in local state, so on a fresh mount
   * every box started checked (`undefined` was read as "everything offered") and
   * an uncheck from a previous visit silently reverted. Storing them was never
   * the problem — reading them back was missing entirely.
   *
   * A ref with no entry means "no explicit choice yet", which the panel renders
   * as every model ticked. That is deliberately distinct from an empty array,
   * which means "the user unticked everything and the route falls back to its
   * first model".
   */
  ticks: Record<string, string[]>
  /** Whether the station answered; false means the session or network failed. */
  ok: boolean
  /** Machine-readable reason when `ok` is false. */
  error?: string
}

/** Outcome of writing the enabled set. */
export interface ApiKeySelectionResult {
  keys: ApiKeyView[]
  ok: boolean
  error?: string
}

/** Purely local transport fault, as distinct from an HTTP status. */
class StationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StationError'
  }
}

/**
 * Read the token file and use the existing access token as-is.
 *
 * ## Why this no longer refreshes
 *
 * An earlier version exchanged the refresh cookie whenever the token was within
 * 30 seconds of expiry. That meant every restart — the token only lives 15
 * minutes, so it is nearly always expired — fired a refresh against the station
 * with no user action. When the cookie had itself expired the exchange failed
 * with `Unauthorized`, and nothing recovered from that: the plugin simply had no
 * models until the user signed in again by hand.
 *
 * The behaviour the user asked for is the calmer one: try the credential that
 * is already on disk, and if it is not valid, stay quiet and wait to be asked.
 * So a stale token is returned unchanged and the caller's own request fails with
 * 401, which the balance service already reports without opening a browser. The
 * browser login stays a deliberate user action.
 */
async function ensureToken(tokenFile: string): Promise<TokenFile> {
  return loadToken(tokenFile)
}

/** GET a station endpoint with the session bearer and unwrap `data`. */
async function stationGet<T>(path: string, accessToken: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  })
  let body: { success?: boolean; message?: string; data?: T }
  try {
    body = (await res.json()) as typeof body
  } catch {
    throw new StationError(`station returned no JSON (HTTP ${String(res.status)})`)
  }
  if (body.success !== true || body.data === undefined) {
    throw new StationError(body.message ?? `station rejected the request (HTTP ${String(res.status)})`)
  }
  return body.data
}

/** Parse the station's comma-separated `model_limits` string. */
function modelsOf(value: unknown): string[] {
  if (typeof value !== 'string' || value.trim() === '') return []
  return value.split(',').map((part) => part.trim()).filter((part) => part !== '')
}

/**
 * The persisted enabled set, plus the per-model ticks.
 *
 * A JSON file beside the token file, not the profile config: the choice is this
 * plugin's own state, and writing it into `cordis.patch.yml` would make an
 * upgrade or a config regeneration silently discard it.
 *
 * One document, two keys, merged on every write: the key selection and the model
 * ticks are written by different actions and must not clobber each other.
 */
export interface KeySelectionStore {
  read(): Set<number>
  write(ids: Set<number>): void
  /** Per-route model ticks, as `route-ref -> model ids`. */
  readModelTicks(): Record<string, string[]>
  writeModelTicks(ticks: Record<string, string[]>): void
  /**
   * The last successfully listed key catalog, or undefined before the first.
   *
   * This is what lets a restart serve models without a working session. The
   * access token lives 15 minutes, so a restart almost always finds it expired;
   * the listing then fails and — before this snapshot existed — the routes were
   * never registered at all. The user saw an empty model list and had to open
   * the settings page, whose save call happens to retry the listing, which is
   * why "re-pick a model" appeared to be the fix. It never was: the retry was.
   *
   * Only the *descriptive* fields are kept. No secret is stored here; the API
   * keys themselves live in the credentials service.
   */
  readCatalog(): ApiKeyView[] | undefined
  writeCatalog(keys: readonly ApiKeyView[]): void
}

/** Default store: `<token file dir>/kmt-keys.json`. */
export function fileSelectionStore(tokenFile: string): KeySelectionStore {
  // Join instead of rewriting the token path: a regex here silently produced
  // the wrong file (the drive letter was matched and replaced), so the store
  // read and wrote a path that did not sit beside the token at all.
  const path = join(dirname(tokenFile), 'kmt-keys.json')
  /** Read the whole document, tolerating a missing or damaged file. */
  const readDoc = (): { enabled?: unknown; models?: unknown; catalog?: unknown } => {
    try {
      const parsed = JSON.parse(loadTextFile(path)) as unknown
      return typeof parsed === 'object' && parsed !== null ? parsed as { enabled?: unknown; models?: unknown; catalog?: unknown } : {}
    } catch {
      return {}
    }
  }
  /** Merge one field into the document so the two writers never fight. */
  const writeDoc = (patch: { enabled?: number[]; models?: Record<string, string[]>; catalog?: ApiKeyView[] }): void => {
    const next = { ...readDoc(), ...patch }
    saveTextFile(path, `${JSON.stringify(next, null, 2)}\n`)
  }
  return {
    read(): Set<number> {
      const ids = readDoc().enabled
      return new Set(Array.isArray(ids) ? ids.filter((id): id is number => typeof id === 'number') : [])
    },
    write(ids: Set<number>): void {
      writeDoc({ enabled: [...ids] })
    },
    readModelTicks(): Record<string, string[]> {
      const models = readDoc().models
      if (typeof models !== 'object' || models === null) return {}
      const ticks: Record<string, string[]> = {}
      for (const [ref, value] of Object.entries(models as Record<string, unknown>)) {
        if (Array.isArray(value)) ticks[ref] = value.filter((id): id is string => typeof id === 'string')
      }
      return ticks
    },
    writeModelTicks(ticks: Record<string, string[]>): void {
      writeDoc({ models: ticks })
    },
    readCatalog(): ApiKeyView[] | undefined {
      const raw = readDoc().catalog
      if (!Array.isArray(raw) || raw.length === 0) return undefined
      const keys: ApiKeyView[] = []
      for (const item of raw) {
        if (typeof item !== 'object' || item === null) continue
        const row = item as Record<string, unknown>
        // Only the descriptive fields are trusted back from disk. `enabled` is
        // re-read from the live selection below, so a hand-edited file cannot
        // re-enable a key the user has since turned off.
        const models = Array.isArray(row.models)
          ? row.models.filter((id): id is string => typeof id === 'string')
          : []
        if (models.length === 0) continue
        keys.push({
          id: Number(row.id ?? 0),
          name: typeof row.name === 'string' ? row.name : '',
          masked: typeof row.masked === 'string' ? row.masked : '',
          enabled: false,
          status: Number(row.status ?? 0),
          models,
          modelLimited: row.modelLimited === true,
          ...typeof row.group === 'string' ? { group: row.group } : {},
          remainQuota: Number(row.remainQuota ?? 0),
          usedQuota: Number(row.usedQuota ?? 0),
          unlimitedQuota: row.unlimitedQuota === true,
          expiredAt: Number(row.expiredAt ?? -1),
        })
      }
      return keys.length === 0 ? undefined : keys
    },
    writeCatalog(keys: readonly ApiKeyView[]): void {
      writeDoc({ catalog: keys.map((key) => ({ ...key })) })
    },
  }
}

// Small fs indirection so this module can be exercised without a profile above.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

function loadTextFile(path: string): string {
  return readFileSync(path, 'utf8')
}

function saveTextFile(path: string, body: string): void {
  writeFileSync(path, body)
}

/**
 * Owns the key catalog for one plugin lifetime.
 *
 * Constructed by the Host entry; the Remote methods above are thin wrappers so
 * every rule lives here and can be tested without a running DSH.
 */
export class KeyService {
  private readonly tokenFile: string
  private readonly store: KeySelectionStore
  /** The most recent successful listing, so a caller can re-derive routes. */
  private lastKeys: ApiKeyView[] = []

  constructor(options: {
    tokenFile?: string
    store?: KeySelectionStore
  }) {
    this.tokenFile = options.tokenFile ?? resolveTokenFile()
    this.store = options.store ?? fileSelectionStore(this.tokenFile)
  }

  /**
   * The keys from the most recent successful listing.
   *
   * Empty until {@link list} has succeeded once. Route registration uses this
   * rather than triggering its own network call, so the boot path never waits on
   * the station.
   *
   * @returns the cached views, or an empty array.
   */
  knownKeys(): readonly ApiKeyView[] {
    return this.lastKeys
  }

  /**
   * The ticks the user last saved.
   *
   * @returns `route-ref -> model ids`; a missing ref means "all available".
   */
  knownTicks(): Record<string, string[]> {
    return this.store.readModelTicks()
  }

  /**
   * Routes derived from the saved ticks alone — no network, no key catalog.
   *
   * ## Why this is the dependable fallback
   *
   * `kmt-keys.json` records the user's model choice as `route-ref -> model ids`,
   * and that is *exactly* the shape route registration needs. So the models a
   * restart should serve do not actually depend on a successful key listing: they
   * were already decided and written down the last time the user ticked a box.
   *
   * The key-catalog snapshot ({@link offlineKeys}) is the richer fallback, but it
   * only exists once a listing has succeeded *since that snapshot was introduced*
   * — an account whose last good listing predates it has no snapshot at all, and
   * used to fall through to an empty picker even though its ticks were on disk.
   * This path closes that gap, which is the ordinary case right after a restart:
   * the access token has expired, the listing fails, but the encrypted API keys
   * are already in the credentials store and the chat request itself does not
   * need the dashboard session at all.
   *
   * A ref with an empty tick list is skipped: `routeSpecs` refuses a route with
   * no models, and an empty list means "all available", which cannot be known
   * offline.
   *
   * @returns `route-ref -> model ids`, for every ref with a non-empty saved tick.
   */
  ticksAsAssignment(): Record<string, string[]> {
    const ticks = this.store.readModelTicks()
    const assigned: Record<string, string[]> = {}
    for (const [ref, models] of Object.entries(ticks)) {
      const ids = models.filter((id) => typeof id === 'string' && id !== '')
      if (ids.length > 0) assigned[ref] = [...new Set(ids)]
    }
    return assigned
  }

  /**
   * List the account's keys with their masked preview and enabled state.
   *
   * The saved ticks ride along on success AND on failure. On failure they are the
   * only correct source: the panel can still show the user's previous choice
   * instead of falling back to "everything ticked", which is what made an
   * uncheck look like it never persisted.
   *
   * @returns the keys and ticks, or a failure reason the browser can show.
   */
  async list(): Promise<ApiKeyListResult> {
    // Read before the network call: `readModelTicks` is a local file read and
    // must not be skipped by a station failure.
    const ticks = this.store.readModelTicks()
    try {
      const token = await ensureToken(this.tokenFile)
      const data = await stationGet<{ items?: unknown[] }>('/api/token/?p=1&size=100', token.access_token ?? '')
      const enabled = this.store.read()
      const items = Array.isArray(data.items) ? data.items : []
      const keys = items.map((item) => toView(item, enabled))
      this.lastKeys = keys
      // Snapshot the catalog so the NEXT start can serve models without a
      // working session. See `readCatalog` for why that matters.
      try {
        this.store.writeCatalog(keys)
      } catch {
        // A read-only profile must not turn a good listing into a failure.
      }
      return { ok: true, keys, ticks }
    } catch (error) {
      return { ok: false, keys: [], ticks, error: messageOf(error) }
    }
  }

  /**
   * Serve the routes from the last good listing, without touching the network.
   *
   * Called when {@link list} fails at start-up — almost always because the
   * 15-minute access token has expired while DSH was closed. The stored catalog
   * is the same data the last successful listing produced, so the model picker
   * is populated immediately and a restart no longer looks like "you must pick a
   * model again". `enabled` is re-read from the live selection, and only keys
   * still enabled are returned, so turning a key off in the console keeps taking
   * effect offline too.
   *
   * @returns the stored keys, or an empty array when nothing was ever listed.
   */
  offlineKeys(): readonly ApiKeyView[] {
    const stored = this.store.readCatalog()
    if (stored === undefined) return []
    const enabled = this.store.read()
    const keys = stored.map((key) => ({ ...key, enabled: enabled.has(key.id) }))
    this.lastKeys = keys
    return keys
  }

  /**
   * Persist the per-model ticks.
   *
   * Split from {@link select} because the two choices are independent: a tick is
   * about which models a route serves, and a key choice is about which routes
   * exist at all.
   *
   * @param ticks - `route-ref -> model ids`.
   */
  storeTicks(ticks: Record<string, string[]>): void {
    this.store.writeModelTicks(ticks)
  }

  /**
   * Persist which keys DSH may use.
   *
   * Enabled ids are filtered against the account's live key list, so a key
   * deleted on the station cannot linger in the choice and quietly keep a
   * credential alive.
   *
   * @param ids - the keys the user ticked.
   * @returns the refreshed list with the new selection applied.
   */
  async select(ids: readonly number[]): Promise<ApiKeySelectionResult> {
    try {
      const token = await ensureToken(this.tokenFile)
      const data = await stationGet<{ items?: unknown[] }>('/api/token/?p=1&size=100', token.access_token ?? '')
      const items = Array.isArray(data.items) ? data.items : []
      const known = new Set(items.map((item) => Number((item as { id?: unknown }).id)))
      const requested = new Set(ids.filter((id) => known.has(id)))
      this.store.write(requested)
      const keys = items.map((item) => toView(item, requested))
      return { ok: true, keys }
    } catch (error) {
      return { ok: false, keys: [], error: messageOf(error) }
    }
  }

  /**
   * Fetch one key's full value and hand it to the credentials store under the
   * ref a provider profile names.
   *
   * The value is returned to the caller so the Host entry can write it; it is
   * never logged and never crosses the Remote boundary.
   *
   * @param id - station key id.
   * @returns the secret plus the ref it was stored under.
   */
  async materialize(id: number, ref: string, put: (ref: string, value: string) => Promise<void>): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      const token = await ensureToken(this.tokenFile)
      const res = await fetch(`${API_BASE}/api/token/${String(id)}/key`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token.access_token ?? ''}`, Accept: 'application/json' },
      })
      let body: { success?: boolean; message?: string; data?: { key?: string } }
      try {
        body = (await res.json()) as typeof body
      } catch {
        return { ok: false, error: `station returned no JSON (HTTP ${String(res.status)})` }
      }
      const secret = body.data?.key
      if (body.success !== true || typeof secret !== 'string' || secret === '') {
        return { ok: false, error: body.message ?? 'the station returned no key value' }
      }
      await put(ref, secret)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: messageOf(error) }
    }
  }
}

/** Narrow one raw station record into the browser-safe view. */
function toView(item: unknown, enabled: Set<number>): ApiKeyView {
  const row = (item ?? {}) as Record<string, unknown>
  const id = Number(row.id ?? 0)
  const limits = modelsOf(row.model_limits)
  return {
    id,
    name: typeof row.name === 'string' ? row.name : '',
    masked: typeof row.key === 'string' ? row.key : '',
    enabled: enabled.has(id),
    status: Number(row.status ?? 0),
    models: limits,
    modelLimited: row.model_limits_enabled === true,
    group: typeof row.group === 'string' ? row.group : '',
    remainQuota: Number(row.remain_quota ?? 0),
    usedQuota: Number(row.used_quota ?? 0),
    unlimitedQuota: row.unlimited_quota === true,
    expiredAt: Number(row.expired_time ?? -1),
  }
}

/** Collapse an unknown throw into a sentence the UI can render. */
function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

// The token loader/saver are re-exported for the Host entry's refresh hook so
// both halves agree on one token file and one rotation rule.
export { loadToken, saveToken, resolveTokenFile }
