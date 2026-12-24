/**
 * Build the profile map `PiAiAdapter` reads, from runtime route specs.
 *
 * ## Where this shape comes from
 *
 * `llm-pi-ai` materializes a profile from a configuration entry inside
 * `resolveProfiles()` and stores it as one map value. That function is not
 * exported, so the shape below is reconstructed from two places that are
 * authoritative:
 *
 *  - the literal `resolveProfiles` stores, which names every field it sets;
 *  - the fields `PiAiAdapter` actually reads, found by enumerating its
 *    `this.config` / `profile.` accesses.
 *
 * The overlap is the contract: `provider`, `displayName`, `piProvider`,
 * `modelErrors`, `configuredMaxTokens`, `streamIdleTimeoutMs`, `retryPolicy`,
 * `reasoning`, and the four image/stream budgets. Anything else the adapter
 * never touches.
 *
 * ## Why the Maps are empty
 *
 * `modelErrors` and `configuredMaxTokens` exist so a *user-authored* provider
 * document can carry per-model failures and per-model output caps. This plugin
 * owns its table and validates nothing at runtime, so both are empty; the
 * adapter reads them with `.get()` and tolerates an empty map, which is exactly
 * the behaviour wanted here.
 *
 * @module dsh-kmt-balance/host/runtime-profile
 */

import type { RuntimeRouteSpec } from './runtime-provider'

/**
 * The request-image budgets the adapter reads off a resolved profile.
 *
 * ## Field names are the INTERNAL ones, not the config names
 *
 * `llm-pi-ai`'s `resolveProfiles()` reads a user configuration entry and renames
 * two fields on the way out:
 *
 * ```js
 * const { requestImageMaxBytes, ...rest } = source
 * resolved.set(provider, { ...rest, ...requestImageMaxBytes === void 0 ? {} : { maxImageBytes: requestImageMaxBytes } })
 * ```
 *
 * This plugin builds the profile map by hand and never goes through that
 * function, so it must supply the *resolved* names. Supplying the config names
 * silently leaves the internal field undefined, and `resolveImageRequestBudget`
 * then computes `Math.floor(20MB / undefined / 4) * 3` → `NaN` → the image
 * request dies with:
 *
 * > Image request maxImageBytes must be a positive integer.
 *
 * ## Why every field is listed
 *
 * `resolveImageRequestBudget` divides `maxRequestImageBytes` by
 * `requestImageBudgetCount`, so a missing divisor poisons the result with `NaN`
 * just as a missing cap does. Both are required for an image turn to work at all,
 * which is what makes this a whole set rather than independent knobs.
 */
const REQUEST_IMAGE_BUDGETS = {
  /** Total bytes one request's images may occupy, before per-image allocation. */
  maxRequestImageBytes: 20 * 1024 * 1024,
  /**
   * How many images that total is split across.
   *
   * The config schema defaults this to 20; the hand-built profile must state it,
   * because a missing value is `undefined`, not 20.
   */
  requestImageBudgetCount: 20,
  /** Pixel budget for one request's images. */
  requestImagePixelBudget: 4 * 1024 * 1024,
  /**
   * Per-image byte cap — the INTERNAL name (the config spelling
   * `requestImageMaxBytes` is renamed to this by `resolveProfiles`).
   */
  maxImageBytes: 1024 * 1024,
} as const

/** Default idle timeout, matching the adapter's own fallback. */
const STREAM_IDLE_TIMEOUT_MS = 300_000

/**
 * Build the profile map for one route.
 *
 * @param route - the route spec.
 * @param provider - the assembled pi-ai provider serving it.
 * @returns a one-entry map keyed by the route id.
 */
export function toProfile(
  route: RuntimeRouteSpec,
  provider: unknown,
): Map<string, Record<string, unknown>> {
  return new Map([[route.provider, {
    provider: route.provider,
    displayName: route.displayName,
    streamIdleTimeoutMs: STREAM_IDLE_TIMEOUT_MS,
    ...REQUEST_IMAGE_BUDGETS,
    // `undefined` is intentional for both: the adapter reads
    // `profile.retryPolicy` and falls back to its own defaults, and
    // `profile.reasoning` is the route-wide effort default, which this plugin
    // does not impose — each model carries its own `thinkingLevelMap`.
    configuredMaxTokens: new Map<string, number>(),
    modelErrors: new Map<string, string>(),
    piProvider: provider,
  }]])
}
