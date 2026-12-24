/**
 * Type seams this plugin needs but cannot import.
 *
 * The `conversation.composer.dock` slot and the `modelSelection` projection are
 * declared by `@deepseek-ai/dsh-client-ui-conversation` and
 * `@deepseek-ai/dsh-client-ui-session`, neither of which ships type
 * declarations in a packaged DSH install (the runtime packages carry only
 * `lib/client.js`). The sidebar package does ship `.d.ts`, which is why the
 * footer seat type-checks without this file.
 *
 * Rather than inventing a private shadow of those packages, this module merges
 * into the shared tables exactly the way a first-party owner would: one
 * `SlotMap` entry for the dock, and the session standard kit that supplies
 * `useProjection`. Both declarations mirror the shapes the running shell
 * actually passes (see `dsh-client-ui-conversation/lib/client.js`:
 * `renderSlot("conversation.composer.dock", {})` under a `session`-scoped list,
 * and `dsh-api-session-controller`'s `modelSelection` projection).
 *
 * Keeping it in one file makes the assumption auditable: if a future DSH ships
 * real typings for these packages, delete this file and the imports in
 * `client/index.ts` will resolve against them instead.
 *
 * @module dsh-kmt-balance/client/composer-seat.types
 */

import type { ReactNode } from 'react'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    /** Runtime plugin-manager keyed configuration slots (verified in packaged shell). */
    'plugins.bundle.config': { kind: 'keyed'; scope: 'root'; owner: { view: 'page' | 'summary' } }
    'plugins.row.config': { kind: 'keyed'; scope: 'root'; owner: { view: 'page' | 'summary' } }
    /**
     * A settings-page section — one page per list entry.
     *
     * Declared by `@deepseek-ai/dsh-client-ui-settings`; the packaged shell ships
     * no `.d.ts` for it, so the shape is mirrored here the way the other seams in
     * this file are. Taken verbatim from the runner's slot contract for
     * `settings.section`:
     *
     * > One settings page per list entry. Registrant options carry the nav
     * > identity: `id` (section key, drives `only` filtering), `order` (nav
     * > position), `label` (registrant-localized display text — the registrant
     * > re-registers with fresh text on locale change, so the shell never
     * > subscribes locale state). Sections render inside the panel content
     * > column.
     *
     * `kind: 'list'` and `scope: 'root'` match that entry; the owner receives
     * `close`, the one shell affordance a section is given.
     */
    'settings.section': {
      kind: 'list'
      scope: 'root'
      owner: { close: () => void }
    }
    /**
     * The ambient row under the composer card. Declared `list` + `session`
     * scope by ui-conversation; the shell renders its own round/step/token
     * pills here before handing the row to plugins.
     */
    'conversation.composer.dock': {
      kind: 'list'
      scope: 'session'
      owner: ComposerDockOwnerProps
    }
  }

  /**
   * Session-scoped standard kit. The real definition is merged by
   * `@deepseek-ai/dsh-client-ui-session`; only the one hook this plugin reads
   * is declared, so nothing else pretends to exist.
   */
  interface SessionStandardProps {
    /**
     * Subscribe to one Host projection for the current session.
     *
     * Returns the projection's current value and re-renders the component when
     * it changes. `'modelSelection'` carries the durable selection intent
     * (`lastUsed`) and the pending one (`next`).
     */
    useProjection: UseProjection
  }
}

/** Projection value for `modelSelection`: what the session is pointed at. */
export interface ModelSelectionProjection {
  /** Selection consumed by the latest recorded model request. */
  lastUsed: ModelSelectionRef | null
  /** Selection the next request should use, falling back to `lastUsed`. */
  next: ModelSelectionRef | null
}

/** One provider/model pair in the selection projection. */
export interface ModelSelectionRef {
  /** Provider route id, e.g. `kuaimitu`. */
  provider: string
  /** Model id within that provider. */
  model: string
  /** Reasoning effort when the model takes one. */
  reasoningEffort?: string
}

/**
 * The `useProjection` call shape as this plugin uses it.
 *
 * Narrow on purpose: the hook is generic over the projection name in the real
 * package, but this plugin reads exactly one projection, so declaring only
 * that overload keeps the call site honest without importing a type that is
 * not installed.
 */
export interface UseProjection {
  (name: 'modelSelection'): ModelSelectionProjection | null | undefined
}

/**
 * Owner share for the composer dock.
 *
 * The shell calls `renderSlot('conversation.composer.dock', {})`, so the owner
 * contributes no fields of its own; the session standard kit above supplies
 * everything the seat can read.
 */
export interface ComposerDockOwnerProps {
  /** Marker field: the occupant owns its own content. */
  children?: ReactNode
}
