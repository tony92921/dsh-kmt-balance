/**
 * Host half of `dsh-kmt-connect`.
 *
 * Two jobs, both confined to the Host:
 *
 *  1. register the Kuaimitu balance Remote service — the session, the refresh
 *     cookie and the access token stay on this side, so the Client only ever
 *     renders snapshots;
 *  2. register the Kuaimitu model routes as **runtime** providers, the way
 *     WorkBuddy does, so they exist exactly while this plugin is enabled and
 *     never appear in the Models page as editable profiles.
 *
 * @module dsh-kmt-connect
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-typert-registry'
import z from '@deepseek-ai/schemastery'
import { BALANCE_DESCRIPTORS } from './shared/balance-rpc'
import { BalanceService } from './host/balance-service'
import { registerRuntimeRoutes, type CredentialsPort, type LlmPort } from './host/runtime-registration'
import { routeSpecs } from './host/runtime-provider'
import { catalogOf, modelsToWrite } from './host/model-catalog'

/** Package name, Client factory id and root Loader row id. */
export const name = 'dsh-kmt-connect'
/**
 * Cordis services required before this plugin may activate.
 *
 * `llm` is required because the routes are registered through it; `typert` for
 * the Remote boundary; `settings` because the Models page only renders a
 * provider whose `settingsNs` exists in the settings service's namespace list —
 * declaring it here is what makes `ctx.settings` reachable at all (WorkBuddy
 * declares `['llm', 'settings']` for the same reason).
 */
export const inject = ['typert', 'llm', 'settings']

/**
 * The plugin's settings schema.
 *
 * ## Why a field is REQUIRED, not optional
 *
 * The Models page only renders a provider whose `settingsNs` appears in
 * `settings.describe()`. That method builds its list with
 *
 * ```js
 * const form = volatileForm(schema)
 * if (form === void 0) return []        // this entry contributes NO namespace
 * ...
 * ns: entry.options.id
 * ```
 *
 * and `volatileForm` returns `undefined` for an object whose projected field set
 * is empty:
 *
 * ```js
 * return Object.keys(dict).length === 0 ? void 0 : z.object(dict)
 * ```
 *
 * So `z.object({})` — the schema an earlier attempt shipped — produced NO
 * namespace at all, the models page found `namespaces.get('dsh-kmt-connect')`
 * undefined, marked every route "not configured", and dropped them from the list.
 * The trace confirmed it: `settingsNs-present=false count=33`.
 *
 * A field must ALSO be `.volatile()`; `volatileForm` only projects volatile
 * nodes, so a plain field would be invisible to the form in the same way.
 *
 * ## The field is real
 *
 * `showComposerDock` toggles the balance readout under the composer — a genuine
 * preference this plugin already owned implicitly, now surfaced where every other
 * plugin's settings live.
 */
export const Config = z.object({
  showComposerDock: z.boolean()
    .default(true)
    .volatile()
    .description('在输入框下方显示快米兔余额条'),
})

/**
 * Test seams: re-exported so `scripts/` can exercise the sign-out → re-login
 * policy, the browser-login waiting view and the console launch without booting
 * DSH. The Loader only reads `name`, `inject` and `apply`.
 */
export { decideAuthRecovery } from './host/auth-recovery-policy'
export { openKuaimituConsole } from './host/login-recovery'
export { MODEL_SPECS, ROUTE_LABELS, routeSpecs, toPiModel } from './host/runtime-provider'
export {
  ENTRY_NOTE_KEYS,
  INITIAL_ENTRY_VIEW,
  RECOVERY_POLL_MS,
  RECOVERY_WAIT_MS,
  reduceEntry,
} from './shared/entry-view'

/**
 * `ctx.llm` read through the proxy, the way WorkBuddy reads it.
 *
 * `ctx.get('llm')` is NOT equivalent: `_getImpl` returns the service only while
 * the PROVIDING fiber's state is `ACTIVE`, and `registerAdapter` internally runs
 * `this.ctx.effect(...)` on that provider's own context. The property read
 * (`ctx.llm`) instead walks the fiber store chain through `internal/get`, so it
 * binds to THIS plugin's fiber — which is the binding the registration's effect
 * must land on, or it is silently disposed the moment `apply` returns.
 */
interface LlmContext {
  readonly llm?: LlmPort
}

/**
 * Append one line to `~/.dsh/kmt-trace.log`.
 *
 * This is TEMPORARY diagnostics, not part of the design: the registration's
 * failure mode is silence, and neither the GUI nor the Host's stderr exposes
 * where it stops. A line-per-step file is the only way to see it from outside.
 * Remove this once the routes register reliably.
 *
 * @param step - what just happened.
 */
function trace(step: string): void {
  try {
    const home = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } })
      .process?.env?.USERPROFILE
    if (home === undefined) return
    // Dynamic import so the Host bundle keeps `node:fs` out of its load-time graph.
    void import('node:fs').then((fs) => {
      fs.appendFileSync(`${home}/.dsh/kmt-trace.log`, `${new Date().toISOString()} ${step}\n`)
    }).catch(() => undefined)
  } catch {
    // Tracing must never break the plugin.
  }
}

/**
 * The namespace the Host serves this plugin under.
 *
 * `ctx.fiber.entry` is added by the Loader, not by Cordis, so it is not in the
 * public types and is absent when a plugin is mounted without a Loader row. The
 * probe plus the documented fallback is the same pattern the first-party plugins
 * use. The Models page looks the namespace up by **exact match**
 * (`namespaces.get(entry.settingsNs)`), so a wrong value here would silently
 * mark the route unconfigured.
 *
 * @param ctx - the plugin context.
 * @returns the Loader row id, or the package name as a fallback.
 */
function settingsNamespaceOf(ctx: Context): string {
  const id = (ctx as unknown as {
    fiber?: { entry?: { options?: { id?: unknown } } }
  }).fiber?.entry?.options?.id
  return typeof id === 'string' && id !== '' ? id : name
}

/**
 * Mount the model routes, if the Host can serve them.
 *
 * A route is registered only when its key is enabled and the station reports at
 * least one model for it: an empty catalog is one the adapter refuses, and
 * offering models a key cannot call would fail at request time instead.
 *
 * Rebinding releases the previous registration first. The Host refuses a
 * duplicate provider id, so mounting twice without releasing would throw
 * `DUPLICATE_DIRECTORY` and leave the new ticks — and therefore the new model
 * list — silently unapplied.
 *
 * @param ctx - the plugin context.
 * @param balance - the service that owns the key catalog.
 */
async function mountRoutes(ctx: Context, balance: BalanceService): Promise<void> {
  trace('mountRoutes:enter')
  const llm = (ctx as unknown as LlmContext).llm
  trace(`llm=${llm === undefined ? 'ABSENT' : 'present'}`)
  if (llm === undefined) return

  const settingsNs = settingsNamespaceOf(ctx)
  trace(`settingsNs=${settingsNs}`)
  /** The current registration's disposer, owned here so a rebind can replace it. */
  let disposeRoutes: (() => void) | undefined

  // Installed before anything else: this disposer must exist even if the first
  // mount finds nothing to register.
  ctx.effect(() => () => { disposeRoutes?.() }, 'dsh-kmt-connect: kuaimitu routes')
  trace('effect installed')

  /**
   * The `credentials` service, resolved AT REQUEST TIME rather than now.
   *
   * This is the difference that matters. `credentials` is not always present when
   * a plugin activates — a trace showed `llm=present creds=ABSENT`, and treating
   * that as fatal meant the routes were never registered at all.
   *
   * Crucially it must NEVER throw. `PiAiAdapter.listModels` swallows only a
   * `LlmError` with code `MISSING_CREDENTIAL`; any other rejection is rethrown,
   * which fails the model listing and hides the provider from the settings page.
   * So an absent service here resolves to `undefined` — the same shape as "no key
   * yet" — and the adapter simply lists no models until the service appears.
   */
  const credentials: CredentialsPort = {
    async resolve(ref: string) {
      const service = balance.credentials()
      if (service === undefined) return undefined
      try {
        return await service.resolve(ref)
      } catch {
        return undefined
      }
    },
  }

  const mount = (assigned: Readonly<Record<string, readonly string[]>>): void => {
    const routes = routeSpecs(assigned, balance.modelCapabilities())
    trace(`mount routes=${routes.map((route) => route.provider).join(',')}`)
    // RELEASE FIRST. `registerConfigurableProviders` throws DUPLICATE_DIRECTORY
    // for a provider id it already holds, so re-registering the same routes
    // would fail unless the previous registration is withdrawn beforehand. An
    // earlier version registered first and released after, which meant every
    // re-mount threw and the routes silently kept their stale model list.
    disposeRoutes?.()
    disposeRoutes = undefined
    if (routes.length === 0) return
    try {
      disposeRoutes = registerRuntimeRoutes(llm, credentials, routes, settingsNs, () => {
        // Read the store lazily, per request, exactly as the Host's own pi-ai
        // wiring does (`resolveAttachments: () => ctx.get('attachments')`).
        // Lazy matters: the attachment plugin need not have loaded before this
        // plugin mounts, and a route with no image in play never asks at all.
        //
        // `ctx.get` rather than `ctx.attachments` because `attachments` is not in
        // this plugin's `inject` — pi-ai's own `inject` is `['llm']` and it reads
        // the store the same way, so an absent store degrades to "images
        // unsupported" instead of preventing activation.
        return (ctx as unknown as { get?: (n: string) => unknown }).get?.('attachments')
      })
    } catch (error) {
      trace(`register-threw ${error instanceof Error ? `${error.name}:${error.message}` : String(error)}`)
      return
    }
    // Read back what the Host now holds. The disposer only proves the calls did
    // not throw; it does not prove the directory accepted the entries.
    const probe = llm as unknown as {
      listConfigurableProviders?: () => { provider: string }[]
      listProviders?: () => { id: string }[]
    }
    trace(`directory=${(probe.listConfigurableProviders?.() ?? []).map((e) => e.provider).join(',') || '(empty)'}`)
    trace(`adapters=${(probe.listProviders?.() ?? []).map((e) => e.id).join(',') || '(empty)'}`)
    // THE DECIDING QUESTION. The models page only renders a provider whose
    // `settingsNs` exists in `settings.describe()`, so list what the service
    // actually serves. If `dsh-kmt-connect` is absent here, no Config export is
    // reaching it and the row is dropped as "not configured" regardless of how
    // well the adapter registered.
    //
    // Both accessors are probed: the plugin's `inject` list does NOT name
    // `settings`, and `ctx.get(name)` is strict about the providing fiber's
    // state, so "which one works" is itself a finding worth recording.
    const viaProperty = (ctx as unknown as { settings?: unknown }).settings as
      | { describe?: (o?: unknown) => unknown }
      | undefined
    const viaGetter = (ctx as unknown as { get?: (n: string) => unknown }).get?.('settings') as
      | { describe?: (o?: unknown) => unknown }
      | undefined
    trace(`settings-access prop=${viaProperty === undefined ? 'ABSENT' : 'present'} get=${viaGetter === undefined ? 'ABSENT' : 'present'}`)
    const settings = viaProperty ?? viaGetter
    try {
      const described = settings?.describe?.({ redactSecrets: true })
      const rows = Array.isArray(described) ? described : []
      const nsList = rows.map((row) => String((row as { ns?: unknown })?.ns ?? '?'))
      trace(`settingsNs-present=${String(nsList.includes(settingsNs))} count=${nsList.length}`)
      trace(`namespaces=${nsList.join(',') || '(empty)'}`)
    } catch (error) {
      trace(`describe-threw ${String(error)}`)
    }
    // Whether image input can work at all: pi-ai refuses an image part when this
    // port yields nothing, so the answer belongs in the trace rather than in a
    // user's failed attachment.
    const store = (ctx as unknown as { get?: (n: string) => unknown }).get?.('attachments')
    trace(`attachments=${store === undefined ? 'ABSENT' : 'present'}`)
    trace('registered')
  }

  /** Compute `ref -> model ids` from whatever the key service currently holds. */
  const assignment = (): Record<string, string[]> => {
    const assigned: Record<string, string[]> = {}
    for (const catalog of catalogOf(balance.lastKnownKeys(), balance.lastKnownTicks())) {
      assigned[catalog.ref] = modelsToWrite(catalog).map((model) => model.id)
    }
    return assigned
  }

  // THE LISTING COMES FIRST. `lastKnownKeys()` is only populated by a completed
  // `list()`, so mounting before one returns an empty assignment and the early
  // return below fires — which is why an earlier version registered nothing at
  // all while looking perfectly healthy.
  //
  // When the listing fails — the ordinary outcome after a restart, because the
  // access token lives 15 minutes — two fallbacks keep the models usable:
  //
  //  1. the saved model ticks, which are `route-ref -> model ids` and therefore
  //     exactly what registration needs;
  //  2. the stored key catalog, when one has been captured.
  //
  // Both are offline. The point is that a chat request authenticates with the API
  // key already in the credentials store, not with the dashboard session, so an
  // expired session should cost the balance readout — nothing more. Before this,
  // an expired session left the picker empty until the settings page happened to
  // retry the listing, which is the "I must re-pick a model" symptom.
  const listed = await balance.listApiKeys()
  trace(`listed ok=${String(listed.ok)} keys=${listed.keys?.length ?? 0} err=${listed.error ?? ''}`)
  if (listed.ok) {
    mount(assignment())
  } else {
    // Ticks first: they exist even on an account whose last successful listing
    // predates the catalog snapshot.
    const fromTicks = balance.ticksAsAssignment()
    const tickCount = Object.keys(fromTicks).length
    trace(`offline-ticks refs=${tickCount} ${Object.keys(fromTicks).join(',')}`)
    if (tickCount > 0) {
      mount(fromTicks)
    } else {
      const offline = balance.offlineKeys()
      trace(`offline-fallback keys=${offline.length}`)
      if (offline.length > 0) mount(assignment())
    }
  }

  // A tick from the settings page rebuilds the served catalog in place; nothing
  // is written to configuration, so the Models page never gains a profile here.
  balance.rebind = (next) => {
    mount(next)
  }
  // A listing that succeeds later (the first one may fail on an expired token)
  // is the other moment the assigned set can change, so it re-mounts too.
  balance.onKeysChanged = () => {
    mount(assignment())
  }
  // A capability probe changes the model descriptors (efforts/image), not the
  // ticked set; re-mounting applies the new metadata without a restart.
  balance.onCapabilitiesChanged = () => {
    mount(assignment())
  }
}

export function apply(ctx: Context): void {
  // Declare the Remote boundary, then bind the implementing service to the
  // same key. Order matters: descriptors must be registered before the
  // service's `typertRemote` binding is discovered by the Gateway.
  ctx.typert.register({
    package: 'dsh-kmt-connect',
    face: 'host',
    schemas: [],
    model: { services: [], events: [], objects: [] },
    invocations: BALANCE_DESCRIPTORS,
  })
  const balance = new BalanceService(ctx)

  // Route registration needs the models each enabled key may serve, and that
  // fact exists only in the station's answer — so it waits for one network round
  // trip.
  //
  // `inject` above names `llm`, so Cordis guarantees that service exists before
  // this function runs; mounting here needs no second fiber. `mountRoutes`
  // installs its `ctx.effect` FIRST, synchronously, so the plugin's lifetime owns
  // the release even though the key listing itself is awaited.
  void mountRoutes(ctx, balance).catch((error) => {
    ctx.logger?.warn?.('dsh-kmt-connect: route mount failed: %s', String(error))
  })
}
