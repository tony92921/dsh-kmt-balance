/**
 * Register the Kuaimitu routes as runtime providers, WorkBuddy-style.
 *
 * ## The lifecycle this gives
 *
 * Everything here runs inside `ctx.effect()`, so the routes exist exactly while
 * the plugin is enabled:
 *
 *  - enabling the plugin mounts an adapter for each route it can serve;
 *  - disabling it runs the dispose functions, which withdraw both the adapter
 *    and the directory entry, and the models leave the picker.
 *
 * Nothing is written to `cordis.patch.yml`, and nothing appears in the Models
 * page as an editable profile — `settingsPath: []` makes the shell compute
 * `removable: false`, so there is no 删除 button to press.
 *
 * ## Why a directory entry is still needed
 *
 * `registerAdapter` alone makes a route *callable* but not *listed*: the Models
 * page renders what the configurable-provider directory holds. The entry
 * supplies the label and, through its empty `settingsPath`, the fact that no
 * user-editable document backs this route. `declared: false` keeps the 自定义
 * tag off the row, which is what WorkBuddy shows.
 *
 * ## Why one adapter serves every route
 *
 * `PiAiAdapter` resolves a profile by provider id, so a single instance with all
 * routes in its profile map is enough — and it must keep that map *by identity*,
 * because `PiAiAdapter.current()` compares `config.profiles()` by reference to
 * decide whether its memoized snapshot is stale. A fresh Map per call would
 * rebuild the model collection on every request.
 *
 * @module dsh-kmt-balance/host/runtime-registration
 */

import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import { createProvider } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import type { RuntimeRouteSpec } from './runtime-provider'
import { BASE_URL, providerAuth, toPiModel } from './runtime-provider'
import { toProfile } from './runtime-profile'

/**
 * Why these are STATIC imports, against the usual instinct.
 *
 * A Cordis plugin's bare specifiers are resolved by the Loader through
 * `internal.import(specifier, bareModuleBaseUrl)` — the Host's own module graph.
 * None of these packages exists in the profile's `node_modules`, so that Loader
 * is the only thing that can resolve them.
 *
 * A dynamic `import()` does NOT go through it: it falls back to Node's native
 * resolution against the importing file, finds nothing, and rejects with
 * `MODULE_NOT_FOUND`. An earlier version used dynamic imports to keep this
 * module loadable in tests, and the rejection was swallowed by a `.catch()` — so
 * the routes silently never registered and simply did not appear anywhere. A
 * static import fails loudly at load time instead, which is the behaviour that
 * surfaces a real problem.
 *
 * The test seam lives in `scripts/`, which transpiles the module and substitutes
 * these specifiers itself; production takes the static path.
 */

/** The slice of the `credentials` service this module reads. */
export interface CredentialsPort {
  resolve(ref: string): Promise<{ value?: string } | undefined> | { value?: string } | undefined
}

/**
 * The durable attachment store, as pi-ai consumes it.
 *
 * Typed as an opaque supplier rather than a structural interface on purpose: the
 * adapter calls `readImage`/`imageHostPath` on whatever it is given, and this
 * plugin never touches those methods itself. Narrowing it here would mean
 * re-declaring a Host contract that can drift; passing the service straight
 * through keeps one owner of that shape.
 *
 * @returns the store, or undefined when this Host has none — in which case image
 *   requests fail with pi-ai's own unsupported-content error and text is fine.
 */
export type AttachmentsPort = () => unknown

/** One entry `registerConfigurableProviders` accepts. */
export interface DirectoryEntry {
  provider: string
  displayName: string
  settingsNs: string
  /** Empty for a runtime route: no settings document backs it, so no delete. */
  settingsPath: (string | number)[]
  declared?: boolean
}

/** The slice of `ctx.llm` this module registers into. */
export interface LlmPort {
  registerAdapter(providers: readonly string[], adapter: unknown): () => void
  registerConfigurableProviders(entries: readonly DirectoryEntry[]): ConfigurableHandle
}

/** The handle `registerConfigurableProviders` returns: callable, and replaceable. */
export interface ConfigurableHandle {
  (): void
  replace?(next: readonly DirectoryEntry[]): void
}

/** An inert pi-ai credential store: these routes own no on-disk lifecycle. */
const INERT_AUTH = {
  credentials: {
    async read() {},
    async list(): Promise<never[]> {
      return []
    },
    async modify(): Promise<never> {
      throw new Error('dsh-kmt-balance: the kuaimitu routes have no pi-ai credential lifecycle')
    },
    async delete() {},
  },
  authContext: {
    async env() {},
    async fileExists(): Promise<boolean> {
      return false
    },
  },
}

/**
 * Build the adapter covering every route, plus its held profile map.
 *
 * @param routes - the routes to serve.
 * @param credentials - the service holding each route's key.
 * @returns the adapter and the profile map it reads.
 */
export function buildAdapter(
  routes: readonly RuntimeRouteSpec[],
  credentials: CredentialsPort,
  attachments: AttachmentsPort,
): { adapter: unknown; profiles: Map<string, Record<string, unknown>> } {
  const refOfRoute = new Map(routes.map((route) => [route.provider, route.ref]))

  // One entry per route, assembled once. The map is mutated only by `rebind`,
  // which replaces the *reference* the adapter reads.
  const profiles = new Map<string, Record<string, unknown>>()
  for (const route of routes) {
    const provider = createProvider({
      id: route.provider,
      name: route.displayName,
      baseUrl: BASE_URL,
      auth: providerAuth(),
      models: route.models.map((model) => toPiModel(model, route.provider)),
      api: openAICompletionsApi(),
    })
    for (const [key, value] of toProfile(route, provider)) profiles.set(key, value)
  }

  const resolveApiKey = async (provider: string): Promise<string | undefined> => {
    const ref = refOfRoute.get(provider)
    if (ref === undefined) return undefined
    const hit = await credentials.resolve(ref)
    const value = hit?.value
    return value !== undefined && value.length > 0 ? value : undefined
  }

  const adapter = new PiAiAdapter({
    profiles: () => profiles,
    resolveApiKey,
    auth: INERT_AUTH,
    // Without this the adapter refuses EVERY image request, with
    // `pi-ai image input requires the durable attachment service`. The check is
    // not about the model: `PiAiAdapter` only asks for the store once a message
    // actually carries an image part, and treats a missing store as unsupported
    // content. So declaring a model `Vision` without wiring this port produces a
    // model that advertises images and then rejects them.
    //
    // The port hands back the Host's own durable store rather than a private
    // one: the bytes live there already (the attachment is persisted before the
    // turn runs), and pi-ai needs `readImage` to project them into the request.
    // Absent a store the port yields undefined and the adapter reports the same
    // unsupported-content error — an image problem never breaks text turns.
    resolveAttachments: attachments,
    // Optional in the adapter (`this.config.resolveImageAccess?.(...)`), and it
    // only annotates an offloaded image's normalized on-disk copy. This route
    // ships images as base64, so it has nothing to say.
    resolveImageAccess: () => undefined,
    onReplayDegrade: () => undefined,
  })

  return { adapter, profiles }
}

/**
 * Register the routes and return their disposer.
 *
 * Returning the disposer rather than installing it here is deliberate: a rebind
 * must release the *previous* registration before mounting the next one, and the
 * Host refuses a duplicate provider id (`DUPLICATE_DIRECTORY`). If the caller
 * forgets, ticking a model would fail silently behind a caught rejection — so the
 * ownership is handed over instead of being hidden.
 *
 * @param llm - the `llm` service.
 * @param credentials - the service holding each route's key.
 * @param routes - the routes to serve right now.
 * @param settingsNs - the namespace the shell serves this plugin under.
 * @param attachments - supplies the Host's durable store for image input.
 * @returns a disposer that withdraws the adapter and the directory entries.
 */
export function registerRuntimeRoutes(
  llm: LlmPort,
  credentials: CredentialsPort,
  routes: readonly RuntimeRouteSpec[],
  settingsNs: string,
  attachments: AttachmentsPort = () => undefined,
): () => void {
  if (routes.length === 0) return () => {}

  const { adapter } = buildAdapter(routes, credentials, attachments)
  const providers = routes.map((route) => route.provider)

  const releaseAdapter = llm.registerAdapter(providers, adapter)
  const releaseDirectory = llm.registerConfigurableProviders(routes.map((route) => ({
    provider: route.provider,
    displayName: route.displayName,
    settingsNs,
    // The empty path is the whole point: it is what removes 编辑/删除.
    settingsPath: [],
    declared: false,
  })))

  return () => {
    releaseAdapter()
    if (typeof releaseDirectory === 'function') releaseDirectory()
  }
}
