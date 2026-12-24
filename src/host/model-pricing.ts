/**
 * Fetch the public Kuaimitu pricing catalog and turn each model's pricing
 * metadata into a small CNY / million-token display view.
 *
 * The station's `billing_expr` is the authority for tiered models (peak /
 * off-peak, standard / long_context, cache read/write). Its coefficients are
 * USD per million tokens before the token group's discount; multiplying by
 * `group_ratio` and the 6.9 CNY/USD display rate gives the same per-million
 * price that the console shows. Actual settled charges still come from the
 * per-request log `quota`.
 *
 * @module dsh-kmt-balance/host/model-pricing
 */

import type { ModelPriceTier, ModelPriceView } from '../shared/balance-rpc'
import { familyOf } from './runtime-provider'

const PRICING_URL = 'https://api.52pay.com/api/pricing'
const EXCHANGE_RATE = 6.9
const TIER_NAMES: Readonly<Record<string, string>> = {
  peak: '峰时',
  off_peak: '谷时',
  standard: '标准',
  long_context: '长上下文',
}

interface RawModelPrice {
  model_name?: unknown
  model_ratio?: unknown
  model_price?: unknown
  completion_ratio?: unknown
  cache_ratio?: unknown
  create_cache_ratio?: unknown
  billing_mode?: unknown
  billing_expr?: unknown
  enable_groups?: unknown
}

interface RawPricingCatalog {
  data?: unknown
  group_ratio?: unknown
}

/** One enabled model/key pair to price. */
export interface PriceRequest {
  model: string
  /** Station token group (`auto`, `Deepseek`, ...); undefined behaves like auto. */
  keyGroup?: string | undefined
}

/** One listed key's pricing-relevant fields. */
export interface PriceKey {
  models: readonly string[]
  group?: string | undefined
}

/**
 * Build price lookup requests for every model listed in any key's
 * `model_limits`, whether or not that key is ticked for DSH use.
 * The first key listing a model decides the group used for display.
 */
export function priceRequestsOf(keys: readonly PriceKey[]): PriceRequest[] {
  const requests: PriceRequest[] = []
  const seen = new Set<string>()
  for (const key of keys) {
    for (const model of key.models) {
      if (seen.has(model)) continue
      seen.add(model)
      requests.push({ model, keyGroup: key.group })
    }
  }
  return requests
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/** Pick the effective group and its discount for one key. */
function resolveGroup(
  keyGroup: string | undefined,
  enableGroups: readonly string[],
  ratios: Readonly<Record<string, number>>,
): { group: string; ratio: number } {
  const requested = (keyGroup ?? '').trim()
  if (requested !== '' && requested !== 'auto' && ratios[requested] !== undefined) {
    return { group: requested, ratio: ratios[requested] }
  }
  // `auto` picks the cheapest dedicated group the model is enabled for.
  let bestGroup: string | undefined
  let bestRatio: number | undefined
  for (const name of enableGroups) {
    if (name === 'auto') continue
    const ratio = ratios[name]
    if (ratio === undefined) continue
    if (bestRatio === undefined || ratio < bestRatio) {
      bestGroup = name
      bestRatio = ratio
    }
  }
  if (bestGroup !== undefined && bestRatio !== undefined) return { group: bestGroup, ratio: bestRatio }
  if (ratios.auto !== undefined) return { group: 'auto', ratio: ratios.auto }
  return { group: requested === '' ? 'auto' : requested, ratio: 1 }
}

function coefficientOf(formula: string, variable: string): number | undefined {
  const match = new RegExp(`\\b${variable}\\s*\\*\\s*([0-9]+(?:\\.[0-9]+)?(?:[eE][+-]?\\d+)?)`).exec(formula)
  if (match === null) return undefined
  const value = Number(match[1])
  return Number.isFinite(value) ? value : undefined
}

function cnyPerMillion(usdPerMillion: number | undefined, groupRatio: number): number | undefined {
  if (usdPerMillion === undefined) return undefined
  return Number((usdPerMillion * groupRatio * EXCHANGE_RATE).toFixed(4))
}

function tierOfFormula(name: string, formula: string, groupRatio: number): ModelPriceTier {
  const input = cnyPerMillion(coefficientOf(formula, 'p'), groupRatio)
  const output = cnyPerMillion(coefficientOf(formula, 'c'), groupRatio)
  const cacheRead = cnyPerMillion(coefficientOf(formula, 'cr'), groupRatio)
  const cacheWrite = cnyPerMillion(coefficientOf(formula, 'cc'), groupRatio)
  return {
    name,
    ...input === undefined ? {} : { inputPerMillion: input },
    ...output === undefined ? {} : { outputPerMillion: output },
    ...cacheRead === undefined || cacheRead === 0 ? {} : { cacheReadPerMillion: cacheRead },
    ...cacheWrite === undefined || cacheWrite === 0 ? {} : { cacheWritePerMillion: cacheWrite },
  }
}

/** Parse every `tier("name", linear_formula)` in a billing expression. */
function parseTiers(expression: string | undefined, groupRatio: number): ModelPriceTier[] {
  if (expression === undefined || expression === '') return []
  const tiers: ModelPriceTier[] = []
  const pattern = /tier\(\s*"([^"]+)"\s*,\s*([^()]*)\)/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(expression)) !== null) {
    const name = match[1]
    const formula = match[2]
    if (name === undefined || formula === undefined) continue
    const tier = tierOfFormula(name, formula, groupRatio)
    if (tier.inputPerMillion !== undefined || tier.outputPerMillion !== undefined) tiers.push(tier)
  }
  return tiers
}

function fallbackTiers(raw: RawModelPrice, groupRatio: number): ModelPriceTier[] {
  const modelPrice = finiteNumber(raw.model_price)
  if (modelPrice !== undefined && modelPrice > 0) {
    return [{
      name: '按次',
      inputPerMillion: Number((modelPrice * groupRatio * EXCHANGE_RATE).toFixed(4)),
    }]
  }
  const modelRatio = finiteNumber(raw.model_ratio)
  if (modelRatio === undefined) return []
  // Standard new-api ratios: model_ratio × 2 = USD per million input tokens.
  const input = cnyPerMillion(modelRatio * 2, groupRatio)
  const outputRatio = finiteNumber(raw.completion_ratio)
  const cacheRatio = finiteNumber(raw.cache_ratio)
  const cacheWriteRatio = finiteNumber(raw.create_cache_ratio)
  return [{
    name: '',
    ...input === undefined ? {} : { inputPerMillion: input },
    ...input === undefined || outputRatio === undefined ? {} : { outputPerMillion: Number((input * outputRatio).toFixed(4)) },
    ...input === undefined || cacheRatio === undefined || cacheRatio === 0 ? {} : { cacheReadPerMillion: Number((input * cacheRatio).toFixed(4)) },
    ...input === undefined || cacheWriteRatio === undefined || cacheWriteRatio === 0 ? {} : { cacheWritePerMillion: Number((input * cacheWriteRatio).toFixed(4)) },
  }]
}

function formatNumber(value: number): string {
  return value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')
}

function formatTier(tier: ModelPriceTier): string {
  const parts: string[] = []
  if (tier.name === '按次') {
    if (tier.inputPerMillion !== undefined) return `按次 ¥${formatNumber(tier.inputPerMillion)}/次`
  }
  if (tier.inputPerMillion !== undefined) parts.push(`输入 ¥${formatNumber(tier.inputPerMillion)}/M`)
  if (tier.outputPerMillion !== undefined) parts.push(`输出 ¥${formatNumber(tier.outputPerMillion)}/M`)
  if (tier.cacheReadPerMillion !== undefined) parts.push(`缓存读 ¥${formatNumber(tier.cacheReadPerMillion)}/M`)
  if (tier.cacheWritePerMillion !== undefined) parts.push(`缓存写 ¥${formatNumber(tier.cacheWritePerMillion)}/M`)
  if (parts.length === 0) return ''
  const name = TIER_NAMES[tier.name] ?? tier.name
  return name === '' ? parts.join(' · ') : `${name}：${parts.join(' · ')}`
}

/** Build one model's display view from one pricing-catalog entry. */
function buildView(
  model: string,
  raw: RawModelPrice | undefined,
  keyGroup: string | undefined,
  ratios: Readonly<Record<string, number>>,
  fetchedAt: string,
): ModelPriceView {
  if (raw === undefined) return { model, fetchedAt, error: '未在定价目录中找到' }
  const enableGroups = Array.isArray(raw.enable_groups)
    ? raw.enable_groups.filter((name): name is string => typeof name === 'string')
    : []
  const group = resolveGroup(keyGroup, enableGroups, ratios)
  const expression = typeof raw.billing_expr === 'string' ? raw.billing_expr : undefined
  let tiers = parseTiers(expression, group.ratio)
  if (tiers.length === 0) tiers = fallbackTiers(raw, group.ratio)
  const summaryParts = tiers.map(formatTier).filter((part) => part !== '')
  if (summaryParts.length === 0) return { model, fetchedAt, group: group.group, error: '价格字段为空' }
  return {
    model,
    summary: `（${group.group} 分组）${summaryParts.join('；')}`,
    tiers,
    group: group.group,
    ...expression === undefined || expression === '' ? {} : { billingExpr: expression },
    fetchedAt,
  }
}

/**
 * Fetch the catalog once and build a display view for every requested model.
 * A dated snapshot without its own catalog row falls back to its base family.
 */
export async function refreshModelPrices(
  requests: readonly PriceRequest[],
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, ModelPriceView>> {
  const res = await fetchImpl(PRICING_URL, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`pricing request failed: HTTP ${String(res.status)}`)
  const parsed = await res.json() as RawPricingCatalog
  if (!Array.isArray(parsed.data)) throw new Error('pricing response has no data array')
  const byName = new Map<string, RawModelPrice>()
  for (const entry of parsed.data) {
    if (typeof entry !== 'object' || entry === null) continue
    const raw = entry as RawModelPrice
    if (typeof raw.model_name === 'string') byName.set(raw.model_name, raw)
  }
  const ratios: Record<string, number> = {}
  if (typeof parsed.group_ratio === 'object' && parsed.group_ratio !== null) {
    for (const [name, value] of Object.entries(parsed.group_ratio as Record<string, unknown>)) {
      const ratio = finiteNumber(value)
      if (ratio !== undefined) ratios[name] = ratio
    }
  }
  const fetchedAt = new Date().toISOString()
  const views: Record<string, ModelPriceView> = {}
  for (const request of requests) {
    if (views[request.model] !== undefined) continue
    const raw = byName.get(request.model) ?? byName.get(familyOf(request.model) ?? '')
    views[request.model] = buildView(request.model, raw, request.keyGroup, ratios, fetchedAt)
  }
  return views
}
