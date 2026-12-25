/**
 * Which models each Kuaimitu route should serve, and how a tick becomes a
 * provider `models` list.
 *
 * ## Why the provider config is the only mechanism that works
 *
 * `llm-pi-ai` resolves a route's catalog as `configured.length > 0 ? configured
 * : installedCatalog`. Two consequences, both verified in the adapter:
 *
 *  - `models: []` is **invalid** — the route "resolves no models" and the whole
 *    profile is rejected, so a route can never be emptied by writing an empty
 *    list;
 *  - a non-empty `models` list **replaces** the served catalog, which is the
 *    only way to hide a model that the station advertises.
 *
 * So "use exactly these models" is expressed by writing the complete list, not
 * by adding or removing entries. Every write therefore rebuilds the whole list
 * from the ticked set, which also makes it idempotent.
 *
 * ## Why the source list is the station's, not a hardcoded table
 *
 * The models a key may serve come back from `GET /api/token/` as `model_limits`.
 * Using that instead of a literal list means a model added on the station shows
 * up in the picker without a plugin release.
 *
 * @module dsh-kmt-connect/host/model-catalog
 */

import type { ApiKeyView } from '../shared/balance-rpc'

/** One entry in a provider route's `models` list. */
export interface ProviderModelEntry {
  id: string
  name: string
  /** Context window in tokens, when known. */
  contextWindow?: number
  /** Whether the model accepts images as well as text. */
  input?: readonly ('text' | 'image')[]
}

/**
 * Known shapes for the models this station serves.
 *
 * Only facts that cannot be discovered from the station are here: the station
 * reports ids and a model-limit string, not context windows or modalities. A
 * model absent from this table is still offered — it simply carries no declared
 * window and defaults to text-only, which is the adapter's own default.
 */
const KNOWN_SHAPES: Readonly<Record<string, { contextWindow?: number; input?: readonly ('text' | 'image')[] }>> = {
  // The four million-token DeepSeek routes the profile already declared.
  'deepseek-v4-pro': { contextWindow: 1_000_000 },
  'deepseek-v4.1-flash': { contextWindow: 1_000_000 },
  'qwen3.8-flash': { contextWindow: 600_000 },
  // The vision-capable routes.
  'gpt-5.6-sol': { input: ['text', 'image'] },
  'gpt-6-astra': { input: ['text', 'image'] },
  'gpt-6.1-sol': { input: ['text', 'image'] },
  'glm-5.3-flash': { input: ['text', 'image'] },
}

/**
 * Build one provider `models` entry from a station model id.
 * @param id - the id the station advertises.
 * @returns the entry, carrying whatever shape is known for it.
 */
export function modelEntryOf(id: string): ProviderModelEntry {
  const shape = KNOWN_SHAPES[id]
  return {
    id,
    name: id,
    ...shape?.contextWindow === undefined ? {} : { contextWindow: shape.contextWindow },
    ...shape?.input === undefined ? {} : { input: [...shape.input] },
  }
}

/** Which models a route should serve right now. */
export interface RouteCatalog {
  /** `apiKeyEnv` of the route. */
  ref: string
  /** Models the route's enabled key may serve, in stable order. */
  available: string[]
  /** The subset the user ticked. */
  selected: string[]
}

/**
 * Compute each route's available and selected models.
 *
 * @param keys - the account's keys with their enabled flag.
 * @param ticks - the user's per-model choice, as `route-ref -> model ids`.
 * @returns one catalog per route that has an enabled key.
 */
export function catalogOf(
  keys: readonly ApiKeyView[],
  ticks: Readonly<Record<string, readonly string[]>>,
): RouteCatalog[] {
  const catalogs: RouteCatalog[] = []
  const claimed = new Set<string>()
  for (const key of keys) {
    if (!key.enabled) continue
    const ref = refOf(key)
    if (ref === undefined || claimed.has(ref)) continue
    claimed.add(ref)
    const available = [...new Set(key.models)].sort((a, b) => a.localeCompare(b))
    const wanted = new Set(ticks[ref] ?? available)
    // A tick may name a model the key no longer serves; intersect rather than
    // trusting the stored choice, so a station-side removal cannot resurrect it.
    const selected = available.filter((model) => wanted.has(model))
    catalogs.push({ ref, available, selected })
  }
  return catalogs
}

/**
 * The route a key belongs to.
 *
 * Duplicated from `key-routes` on purpose: that module answers the credential
 * question and this one the catalog question, and they must be able to disagree
 * loudly rather than share a mutable table.
 *
 * @param key - the key's name and the models the station reports.
 * @returns the route's `apiKeyEnv`, or undefined when no route serves this key.
 */
function refOf(key: { name: string; models: readonly string[] }): string | undefined {
  const name = key.name.trim().toLowerCase()
  if (name === 'qianwen') return 'KUAIMITU_QIANWEN_API_KEY'
  if (name === 'dsh-all') return 'KUAIMITU_API_KEY'
  const models = new Set(key.models)
  if (models.has('qwen3.8-flash')) return 'KUAIMITU_QIANWEN_API_KEY'
  const main = ['gpt-5.6-sol', 'gpt-6-astra', 'gpt-6.1-sol', 'deepseek-v4-pro', 'deepseek-v4.1-flash', 'glm-5.3-flash']
  return main.some((model) => models.has(model)) ? 'KUAIMITU_API_KEY' : undefined
}

/**
 * Turn a catalog into the `models` array a route's config should carry.
 *
 * The adapter rejects an empty list, so when nothing is ticked the first
 * available model is served instead of none. That is a deliberate floor: the
 * alternative is a config the adapter refuses, which would take the route — and
 * every other route in the same section — down with it.
 *
 * @param catalog - the route's available/selected models.
 * @returns the `models` list to write.
 */
export function modelsToWrite(catalog: RouteCatalog): ProviderModelEntry[] {
  const chosen = catalog.selected.length > 0 ? catalog.selected : catalog.available.slice(0, 1)
  return chosen.map((id) => modelEntryOf(id))
}
