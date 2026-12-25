/**
 * Client half of `dsh-kmt-connect`: the plugin body the DSH web shell loads
 * lazily from `lib/client.js`.
 *
 * It contributes a provider-gated composer readout and plugin account settings.
 * The Host owns tokens and network access; the Client only renders snapshots.
 *
 * Everything registered here is owned by this fiber: `slots.inject`,
 * dictionaries, stylesheet and subscriptions are all released by `ctx.effect`,
 * so disabling the plugin leaves no residue.
 *
 * @module dsh-kmt-connect/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: `ctx.locale` (the augmentation lives on the locale client half).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: `ctx.remote` (the Client Gateway installs `remote.<namespace>` services).
import type {} from '@deepseek-ai/dsh-api-gateway/client'
// Type-only: `ctx.slots` and the slot component prop types.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: this plugin's own merge of the `conversation.composer.dock` slot
// and the `useProjection` session standard kit, which the packaged shell
// declares only at runtime.
import type {} from './composer-seat.types'
import { BALANCE_NAMESPACE, BALANCE_REMOTE, type BalanceRemote } from '../shared/balance-rpc'
import { KmtSettings, type KmtSettingsFace } from './components/KmtSettings'
import { KmtComposerDock, type KmtComposerDockFace } from './components/KmtComposerDock'
import { KmtTurnCost } from './components/KmtTurnCost'
import { initAuxiliaryUsageCache } from './aux-usage-cache'
import { initModelPriceCache } from './model-price-cache'
import { DICTIONARIES, NS } from './locales'
import { installStyles } from './styles'
import { openSettingsSection } from './settings-jump'
import { createTurnCostInjected } from './turn-cost-wiring'

/** Cordis services required before this plugin may activate. */
export const inject = ['slots', 'locale', 'remote']

/**
 * Client plugin body.
 * @param ctx - the browser plugin context.
 */
export async function apply(ctx: ClientContext): Promise<void> {
  // Register the Remote descriptor *and* bind it to the mount registry; the
  // namespace becomes addressable as `remote.dshKmtConnect` on this fiber.
  await ctx.remote.$mount(BALANCE_REMOTE)
  const remote = ctx.get(`remote.${BALANCE_NAMESPACE}`) as BalanceRemote | undefined
  initModelPriceCache(remote)
  initAuxiliaryUsageCache(remote)
  const openSettings = (): boolean => openSettingsSection({
    sectionId: 'dsh-kmt-connect',
    label: () => '快米兔',
    get: (name) => ctx.get(name),
    onGiveUp: () => {
      const navigation = ctx.get('pluginNavigation') as { openBundle?: (name: string) => void } | undefined
      if (typeof navigation?.openBundle === 'function') navigation.openBundle('dsh-kmt-connect')
    },
  })

  ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'dsh-kmt-connect: dictionaries')
  ctx.effect(() => installStyles(), 'dsh-kmt-connect: stylesheet')

  // The settings page section.
  //
  // This replaces the two `plugins.*.config` rows the plugin used to register.
  // Those put the account and key panel inside the Plugin Manager, which is
  // where one inspects plugins — not where one expects to manage an account. The
  // DSH settings page is the right home, and `settings.section` is the official
  // extension point for it: `ui-settings-plugins` registers `{id:'plugins',
  // order:15}` and `ui-settings-models` `{id:'models', order:10}` exactly this
  // way, so a plugin-supplied section is a supported shape rather than a
  // workaround.
  //
  // `order: 20` places it after Plugins (15), keeping account settings below
  // plugin administration. `label` is a function so the nav text is resolved
  // through this plugin's dictionary at render time and follows the locale.
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'dsh-kmt-connect',
    order: 20,
    locale: NS,
    label: () => '快米兔',
    inject: (): KmtSettingsFace => ({ remote }),
  }, KmtSettings))

  // order 20 keeps it right of the shell's own pills (`activity` 0, `usage` 1)
  // and of dsh-connect-workbuddy's stats readout (10): the session's own
  // numbers stay leftmost and this reads as an addition.
  ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock',
    id: 'dsh-kmt-connect-composer',
    order: 20,
    locale: NS,
    inject: (): KmtComposerDockFace => ({ remote, openSettings }),
  }, KmtComposerDock))

  // Per-turn cost sits in the assistant action row right after the native
  // copy/feedback controls, before branch/usage/time. The entry is owned by
  // this plugin fiber and disappears with it.
  ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
    name: 'conversation.chat.assistant-actions',
    id: 'dsh-kmt-connect-turn-cost',
    order: 15,
    locale: NS,
    inject: (sessionId: string) => createTurnCostInjected(ctx, sessionId),
  }, KmtTurnCost))
}
