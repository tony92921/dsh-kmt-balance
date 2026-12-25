/**
 * The routes this plugin serves at runtime, and the pi-ai shapes they need.
 *
 * ## Why runtime registration replaces configuration
 *
 * The earlier version wrote `providers.<route>` into `llm-pi-ai`'s settings
 * document. That works, but it makes each route an *editable user profile*: the
 * Models page renders it with `编辑` and `删除` buttons, because it computes
 *
 * ```js
 * removable = settingsPath.length > 0
 *          && user-has-path && !base-has-path
 * ```
 *
 * WorkBuddy never touches configuration. It builds a `PiAiAdapter`, registers it
 * with `ctx.llm.registerAdapter()`, and declares the route through
 * `ctx.llm.registerConfigurableProviders([{ settingsPath: [] }])` — an empty
 * path, so no delete button is offered; and because the registration is an
 * effect, disabling the plugin withdraws the route and its models leave the
 * picker.
 *
 * ## Why the model table is local
 *
 * The station reports ids and a model-limit string, not context windows,
 * modalities or thinking behaviour. Those are declared here — the same facts the
 * previous provider templates carried; only the delivery changed.
 *
 * @module dsh-kmt-connect/host/runtime-provider
 */

import type { ModelCapabilityView } from '../shared/balance-rpc'

/** One model a route serves at runtime. */
export interface RuntimeModelSpec {
  /** Upstream model id, which is also what the wire sends. */
  id: string
  /** Human label in the picker. */
  name: string
  /** Input modalities; images only when the station takes them. */
  input: ('text' | 'image')[]
  /** Context window in tokens. */
  contextWindow: number
  /** Max output tokens. */
  maxTokens: number
  /**
   * Thinking-level map, or undefined for a model with no thinking control.
   * A `null` value means "this level is refused for this model".
   */
  thinkingLevelMap?: Record<string, string | null>
  /**
   * How thinking is dispatched on the wire.
   *
   * `'qwen'` sends `enable_thinking: <bool>` and, only when
   * `supportsReasoningEffort` is set, an additional `reasoning_effort`. The
   * station's Qwen route takes the boolean and refuses the effort field, so it
   * needs both facts stated.
   */
  compat?: { thinkingFormat?: string; supportsReasoningEffort?: boolean }
}

/** One route this plugin serves at runtime. */
export interface RuntimeRouteSpec {
  /** Route id — the provider key the picker shows. */
  provider: string
  /** Label rendered in the Models page row. */
  displayName: string
  /** The `credentials` ref holding this route's key. */
  ref: string
  /** Models to serve. Must be non-empty: the adapter refuses an empty catalog. */
  models: RuntimeModelSpec[]
}

/** The upstream's OpenAI-compatible base URL. */
export const BASE_URL = 'https://api.52pay.com/v1'

/** Wire protocol every route here speaks. */
export const API = 'openai-completions'

/** Text-only models omit the image modality entirely. */
const TEXT: ('text' | 'image')[] = ['text']

/** Both modalities, for a model the station tags `Vision`. */
const VISION: ('text' | 'image')[] = ['text', 'image']

/**
 * Reasoning levels verified against the station for `deepseek-v4.1-flash`.
 *
 * The station's public pricing catalog only carries a coarse `Reasoning` tag;
 * it does not list the accepted effort spellings. These were measured with
 * tiny text requests against `https://api.52pay.com/v1/chat/completions`:
 * every level below returned HTTP 200, and `reasoning_tokens` grew from 7
 * (unparameterised/low) through 10 (medium), 15 (high) to 16 (xhigh/max).
 *
 * `off` is deliberately absent. DSH's documented `off` means "do not send a
 * reasoning-effort parameter", which keeps the model's own default thinking
 * behaviour and the pre-existing wire request. (The station also accepts the
 * literal `"none"` and reports zero reasoning tokens, but binding `off` to it
 * would silently change the default for every existing conversation.)
 *
 * A dated snapshot such as `deepseek-v4.1-flash-1017` inherits this map via
 * {@link familyOf}, just as it inherits the family's input modalities and
 * context window.
 */
const DEEPSEEK_FLASH_THINKING: Readonly<Record<string, string | null>> = {
  minimal: 'minimal',
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'xhigh',
  max: 'max',
}

/**
 * Reasoning levels documented for `gpt-6.1-sol` by the station's DSH guide
 * (`/clients/dsh`): off, low, medium, high, xhigh, max. The guide explicitly
 * says not to offer `minimal` and that an empty `off` omits the parameter.
 * Leaving `off` out of the map gives exactly that: pi-ai treats an absent
 * `off` as supported and sends no `reasoning_effort` for it.
 */
const GPT_6_1_SOL_THINKING: Readonly<Record<string, string | null>> = {
  minimal: null,
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'xhigh',
  max: 'max',
}

/** DSH effort ids that can be advertised besides `off`. */
export const EFFORT_LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

/**
 * Turn a probed list of accepted effort ids into pi-ai's explicit map.
 *
 * Every candidate is pinned: accepted levels carry their own wire spelling,
 * the rest are `null` (not offered). `off` stays absent, which pi-ai reads as
 * "supported, send no reasoning_effort". An empty accepted list yields no map
 * at all, so a model that accepts no effort does not advertise reasoning.
 */
function thinkingMapOfEfforts(efforts: readonly string[]): Record<string, string | null> | undefined {
  const accepted = new Set(efforts)
  if (!EFFORT_LEVELS.some((level) => accepted.has(level))) return undefined
  const map: Record<string, string | null> = {}
  for (const level of EFFORT_LEVELS) map[level] = accepted.has(level) ? level : null
  return map
}

/**
 * Every model this station serves, with the shape the adapter needs.
 *
 * ## Where these numbers come from
 *
 * The station publishes capabilities as `tags` on its own catalog, via
 * `GET /api/pricing` (authenticated with the site session, not the API key):
 * `Vision`, `Reasoning`, `Tools`, `Files`, and a context marker such as `1M` or
 * `128K`. Those tags — not the model name — are the authority here, because this
 * file's earlier values were guessed from the name and several were wrong: three
 * 1M models were declared at 262K, and `deepseek-v4.1-flash` was declared
 * text-only although the station tags it `Vision` and the route was verified to
 * accept an image (its `prompt_tokens` rose by the image's cost and the reply
 * described the colour).
 *
 * Absent a tag, a model that the station lists but does not annotate keeps the
 * conservative default from {@link modelSpecOf}. `qwen3.8-flash` is one such: the
 * station tags it nothing, so its 600K window is this plugin's own measurement,
 * not the station's word.
 *
 * `qwen3.8-flash` also carries an explicit thinking map because the station
 * dispatches its thinking as `enable_thinking:false` rather than a
 * reasoning-effort field. Without it an unparameterised request thinks by
 * default and the summary budget is spent on hidden tokens.
 */
export const MODEL_SPECS: Readonly<Record<string, Omit<RuntimeModelSpec, 'id' | 'name'>>> = {
  // Untagged by the station; left at the conservative default deliberately.
  'gpt-5.6-sol': { input: VISION, contextWindow: 262_144, maxTokens: 32_768 },
  // Station: Reasoning,Tools,Files,Vision,1M
  'gpt-6-astra': { input: VISION, contextWindow: 1_000_000, maxTokens: 32_768 },
  // Station: Reasoning,Tools,Open Weights,1M — no `Vision`, so text-only stands.
  'deepseek-v4-pro': { input: TEXT, contextWindow: 1_000_000, maxTokens: 32_768 },
  // Station: Reasoning,Tools,Vision,1M. Thinking levels measured on the
  // station; snapshots inherit this entry through familyOf.
  'deepseek-v4.1-flash': {
    input: VISION,
    contextWindow: 1_000_000,
    maxTokens: 32_768,
    thinkingLevelMap: DEEPSEEK_FLASH_THINKING,
  },
  // The station's DSH guide documents this exact set of efforts.
  'gpt-6.1-sol': {
    input: VISION,
    contextWindow: 1_000_000,
    maxTokens: 32_768,
    thinkingLevelMap: GPT_6_1_SOL_THINKING,
  },
  // Station: 智谱,1M,Tools,Vision
  'glm-5.3-flash': { input: VISION, contextWindow: 1_000_000, maxTokens: 32_768 },
  'qwen3.8-flash': {
    input: TEXT,
    contextWindow: 600_000,
    maxTokens: 32_768,
    thinkingLevelMap: { off: null, low: 'low', high: 'high' },
    // The station's Qwen route dispatches thinking as `enable_thinking:false`
    // and does NOT take a `reasoning_effort` field. Without `thinkingFormat`
    // pi-ai sends the effort field instead and the request is rejected; with it
    // but `supportsReasoningEffort` left true, the effort is *also* sent.
    compat: { thinkingFormat: 'qwen', supportsReasoningEffort: false },
  },
}

/** Route identity per credential ref. */
export const ROUTE_LABELS: Readonly<Record<string, { provider: string; displayName: string }>> = {
  KUAIMITU_API_KEY: { provider: 'kuaimitu', displayName: 'kuaimitu' },
  KUAIMITU_QIANWEN_API_KEY: { provider: 'kuaimitu-qianwen', displayName: 'kuaimitu-qianwen' },
}

/**
 * The declared family a station model id belongs to.
 *
 * The station ships dated snapshots of the same model — `deepseek-v4.1-flash`
 * is served alongside `deepseek-v4.1-flash-1017` — and annotates only the base
 * name in its catalog. Matching the longest declared key that this id extends
 * with a `-` suffix lets a snapshot inherit the family's real window and
 * modalities instead of dropping to the conservative default, which is what the
 * `-1017` suffix used to cause: the model reported 262K and text-only while the
 * family is tagged `Vision,1M` and the route was measured accepting an image.
 *
 * A prefix must end at a `-` boundary so `deepseek-v4` cannot claim
 * `deepseek-v40`.
 *
 * @param id - the upstream model id.
 * @returns the family key, or `undefined` when the id is unrelated.
 */
export function familyOf(id: string): string | undefined {
  let best: string | undefined
  for (const key of Object.keys(MODEL_SPECS)) {
    if (!id.startsWith(`${key}-`)) continue
    if (best === undefined || key.length > best.length) best = key
  }
  return best
}

/**
 * Build one model's full spec, tolerating a station model this table omits.
 * @param id - the upstream model id.
 * @returns the spec, inheriting a matching family's numbers before defaulting.
 */
export function modelSpecOf(
  id: string,
  capabilities?: Readonly<Record<string, ModelCapabilityView>>,
): RuntimeModelSpec {
  const known = MODEL_SPECS[id] ?? MODEL_SPECS[familyOf(id) ?? '']
  const override = capabilities?.[id] ?? capabilities?.[familyOf(id) ?? '']
  const input = override?.image === true
    ? [...VISION]
    : override?.image === false
      ? [...TEXT]
      : [...(known?.input ?? TEXT)]
  const thinkingLevelMap = override?.efforts !== undefined
    ? thinkingMapOfEfforts(override.efforts)
    : known?.thinkingLevelMap
  return {
    id,
    name: id,
    input,
    contextWindow: known?.contextWindow ?? 262_144,
    maxTokens: known?.maxTokens ?? 32_768,
    ...thinkingLevelMap === undefined ? {} : { thinkingLevelMap: { ...thinkingLevelMap } },
    ...known?.compat === undefined ? {} : { compat: { ...known.compat } },
  }
}

/**
 * The routes to serve, given the models each enabled key may use.
 *
 * A route appears only when its ref is present and at least one model is
 * assigned: the adapter refuses a route with no models, and offering models a
 * key cannot call would fail at request time instead.
 *
 * @param assigned - `route ref -> model ids` to serve.
 * @returns the route specs, in stable order.
 */
export function routeSpecs(
  assigned: Readonly<Record<string, readonly string[]>>,
  capabilities?: Readonly<Record<string, ModelCapabilityView>>,
): RuntimeRouteSpec[] {
  const specs: RuntimeRouteSpec[] = []
  for (const ref of Object.keys(ROUTE_LABELS)) {
    const label = ROUTE_LABELS[ref]
    const models = assigned[ref]
    if (label === undefined || models === undefined || models.length === 0) continue
    specs.push({
      provider: label.provider,
      displayName: label.displayName,
      ref,
      models: models.map((id) => modelSpecOf(id, capabilities)),
    })
  }
  return specs
}

/** No per-token pricing is knowable here; report zero like WorkBuddy does. */
const NO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/**
 * Build the pi-ai model descriptor for one runtime model.
 *
 * @param model - the spec.
 * @param route - the route id this model is reached by.
 * @returns a descriptor `createProvider` can serve.
 */
export function toPiModel(model: RuntimeModelSpec, route: string): Record<string, unknown> {
  return {
    id: model.id,
    name: model.name,
    api: API,
    provider: route,
    baseUrl: BASE_URL,
    input: [...model.input],
    cost: { ...NO_COST },
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
    reasoning: model.thinkingLevelMap !== undefined,
    ...model.thinkingLevelMap === undefined ? {} : { thinkingLevelMap: { ...model.thinkingLevelMap } },
    compat: {
      ...model.compat ?? {},
      // A model with no thinking map has nothing to dispatch, so it must not
      // claim an effort field. One that declares `compat` says so itself.
      supportsReasoningEffort: model.compat?.supportsReasoningEffort
        ?? model.thinkingLevelMap !== undefined,
    },
  }
}

/**
 * The `auth` block a pi-ai provider needs.
 *
 * pi-ai requires `auth` to exist so it can describe where a credential would
 * come from, but the key itself arrives per request through the adapter's
 * `resolveApiKey` — pi-ai's `getClientApiKey` returns `options.apiKey` before
 * consulting anything else. So this describe-only shape is what WorkBuddy uses
 * too, and `resolve` is never the path that supplies a real key.
 */
export function providerAuth(): Record<string, unknown> {
  return {
    apiKey: {
      name: 'Kuaimitu API key',
      async resolve({ credential }: { credential?: { key?: string } }) {
        const key = credential?.key
        return key === undefined || key.length === 0
          ? undefined
          : { auth: { apiKey: key }, source: 'kuaimitu' }
      },
    },
  }
}
