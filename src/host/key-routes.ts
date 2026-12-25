/**
 * How a Kuaimitu key becomes (or stops being) a usable model route.
 *
 * ## The mechanism, and why it is this one
 *
 * `llm-pi-ai` resolves a route's credential through the `credentials` service,
 * keyed by the profile's `apiKeyEnv`. Two consequences follow, and both are
 * verified in the installed adapter:
 *
 *  - `listModels(provider)` calls `resolveApiKey` first and returns an **empty
 *    list** when the ref resolves nothing (`MISSING_CREDENTIAL`). So a route
 *    with no stored credential advertises no models — it does not error, and it
 *    does not fall back.
 *  - The credential is read per operation, so writing it changes what the model
 *    picker offers on the next refresh, with no restart. Removal is the user's
 *    act in the station's console — this plugin only ever writes.
 *
 * That gives exactly the behaviour the settings page needs, without this plugin
 * editing the user's `cordis.patch.yml`: ticking a key stores its value under
 * the ref its route names, and the models appear. Unticking a key stops this
 * plugin writing it; it does not remove a credential that may already be there.
 *
 * ## Why the mapping is a table, not a guess
 *
 * A key's *name* is free text the user can change on the station, so deriving a
 * ref from it would someday write a secret to a ref no provider reads. The
 * table below is the fixed correspondence between the routes present in the
 * profile and the station keys that serve them, matched by the model sets the
 * station reports (`model_limits`) rather than by name alone.
 *
 * @module dsh-kmt-connect/host/key-routes
 */

/** One route this plugin can fill, and how to recognise its key. */
export interface KeyRoute {
  /** `apiKeyEnv` the profile's provider block declares. */
  ref: string
  /** Station key names that serve this route (compared case-insensitively). */
  names: readonly string[]
  /** Models the route serves, used to recognise a key whose name was changed. */
  models: readonly string[]
}

/**
 * The routes in the desktop profile that point at this station.
 *
 * Order matters only for readability: a key is matched against `names` first,
 * then against `models`, and the first route that answers owns it.
 */
export const KEY_ROUTES: readonly KeyRoute[] = [
  {
    ref: 'KUAIMITU_QIANWEN_API_KEY',
    names: ['qianwen'],
    models: ['qwen3.8-flash'],
  },
  {
    ref: 'KUAIMITU_API_KEY',
    names: ['dsh-all'],
    models: [
      'gpt-5.6-sol',
      'gpt-6-astra',
      'gpt-6.1-sol',
      'deepseek-v4-pro',
      'deepseek-v4.1-flash',
      'glm-5.3-flash',
    ],
  },
]

/**
 * Find the route that a given station key belongs to.
 *
 * A name match wins, because that is the user's own labelling. Only when the
 * name is unknown does the model set decide — that keeps a renamed key working
 * instead of silently dropping it.
 *
 * @param key - the key's name and the models the station reports for it.
 * @returns the matching route, or undefined when no route serves this key.
 */
export function routeOf(key: { name: string; models: readonly string[] }): KeyRoute | undefined {
  const name = key.name.trim().toLowerCase()
  const byName = KEY_ROUTES.find((route) => route.names.includes(name))
  if (byName !== undefined) return byName
  const models = new Set(key.models)
  return KEY_ROUTES.find((route) => route.models.some((model) => models.has(model)))
}

/** Every ref this plugin may write. */
export const MANAGED_REFS: readonly string[] = KEY_ROUTES.map((route) => route.ref)

/**
 * Decide what to do with each route given the enabled keys.
 *
 * Pure on purpose: the Host can log or test this decision without touching a
 * credential store, and there is exactly one place that answers "which refs
 * should hold a value".
 *
 * @param keys - every key the account holds, with its enabled flag.
 * @returns the ref to write for each enabled route, and the refs left alone because
 * no enabled key claims them.
 */
export function planCredentialWrites(keys: readonly {
  id: number
  name: string
  models: readonly string[]
  enabled: boolean
}[]): { write: { ref: string; keyId: number }[]; clear: string[] } {
  // `clear` is informational only: the caller does NOT delete these refs. It is
  // kept so a caller can report which routes have no key driving them.
  const write: { ref: string; keyId: number }[] = []
  const claimed = new Set<string>()
  for (const key of keys) {
    if (!key.enabled) continue
    const route = routeOf(key)
    // An enabled key that no route serves is skipped, not written: there is no
    // profile that would ever read it, so storing it would only leak a secret
    // into a place nothing uses.
    if (route === undefined || claimed.has(route.ref)) continue
    claimed.add(route.ref)
    write.push({ ref: route.ref, keyId: key.id })
  }
  const clear = MANAGED_REFS.filter((ref) => !claimed.has(ref))
  return { write, clear }
}
