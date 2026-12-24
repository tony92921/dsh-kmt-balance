/**
 * Estimate one completed Turn's Kuaimitu cost from DSH's provider-reported
 * token buckets and the station's parsed price catalog.
 *
 * Prices are CNY per million tokens; the catalog's `billing_expr` chooses the
 * applicable tier (peak/off_peak, standard/long_context, or the single base
 * tier). Conditions are evaluated with a small safe expression interpreter:
 * never `eval` or `Function`, because the expression comes from a remote
 * pricing catalog.
 *
 * @module dsh-kmt-balance/shared/turn-cost
 */

import type { ModelPriceTier, ModelPriceView } from './balance-rpc'

/** Providers whose usage is billed to the Kuaimitu account. */
export const KUAIMITU_PROVIDERS: ReadonlySet<string> = new Set(['kuaimitu', 'kuaimitu-qianwen'])

/** One billed route that contributed to a Turn. */
export interface TurnCostRoute {
  readonly provider: string
  readonly model: string
}

/** Token buckets DSH reports for a completed Turn. */
export interface TurnCostUsage {
  readonly uncachedInputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens?: number | undefined
  readonly cacheWriteTokens?: number | undefined
  readonly routes?: readonly TurnCostRoute[] | undefined
}

/** Facts required to price one Turn. */
export interface TurnCostFacts {
  readonly usage: TurnCostUsage
  /** Unix epoch ms used to select time-dependent pricing tiers. */
  readonly at: number
  /** Auxiliary model calls (title generation etc.) attributed to this Turn. */
  readonly auxiliary?: readonly TurnCostAuxiliaryCall[]
}

/** One auxiliary model call attributed to the Turn. */
export interface TurnCostAuxiliaryCall {
  readonly purpose: string
  readonly usage: TurnCostUsage
  /** Unix epoch ms when the auxiliary call started. */
  readonly at: number
}

/** Per-bucket CNY breakdown of one model call. */
export interface TurnCostLine {
  readonly provider: string
  readonly model: string
  readonly tier: string
  readonly inputTokens: number
  readonly cacheReadTokens: number
  readonly cacheWriteTokens: number
  readonly outputTokens: number
  readonly inputCny: number
  readonly outputCny: number
  readonly cacheReadCny: number
  readonly cacheWriteCny: number
  readonly totalCny: number
}

/** One auxiliary call's priced line. */
export interface AuxiliaryTurnCostLine extends TurnCostLine {
  readonly purpose: string
}

/** Combined main plus auxiliary CNY breakdown for one Turn. */
export interface TurnCostBreakdown extends TurnCostLine {
  /** Main conversation call subtotal (0 when the main route is not Kuaimitu). */
  readonly mainCny: number
  /** Whether the main conversation call itself was priced as Kuaimitu. */
  readonly mainPriced: boolean
  /** Sum of auxiliary / subagent calls folded into this Turn. */
  readonly auxiliaryCny: number
  /** Priced auxiliary / subagent calls in the order they were observed. */
  readonly auxiliary: readonly AuxiliaryTurnCostLine[]
  /** Auxiliary calls skipped because no matching price or tier was available. */
  readonly skippedAuxiliary: number
}

/** Why a Turn could not be priced. */
export type TurnCostFailureReason =
  | 'invalid-usage'
  | 'no-route'
  | 'non-kuaimitu'
  | 'multiple-models'
  | 'no-price'
  | 'no-tier'
  | 'unpriced-bucket'

/** Result of pricing one Turn. */
export type TurnCostResult =
  | { readonly ok: true; readonly value: TurnCostBreakdown }
  | { readonly ok: false; readonly reason: TurnCostFailureReason }

type TurnCostLineResult =
  | { readonly ok: true; readonly value: TurnCostLine }
  | { readonly ok: false; readonly reason: TurnCostFailureReason }

type ExpressionValue = number | string | boolean
type Token =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'string'; readonly value: string }
  | { readonly kind: 'ident'; readonly value: string }
  | { readonly kind: 'op'; readonly value: string }

interface ZonedParts {
  readonly weekday: number
  readonly hour: number
  readonly month: number
  readonly day: number
}

const WEEKDAYS: Readonly<Record<string, number>> = {
  Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7,
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < source.length) {
    const ch = source[i] as string
    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    const two = source.slice(i, i + 2)
    if (['>=', '<=', '==', '!=', '&&', '||'].includes(two)) {
      tokens.push({ kind: 'op', value: two })
      i += 2
      continue
    }
    if ('+-*/%<>()?:,!'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch })
      i += 1
      continue
    }
    if (ch === '"' || ch === "'") {
      const quote = ch
      let text = ''
      i += 1
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < source.length) {
          i += 1
          text += source[i] as string
        } else {
          text += source[i] as string
        }
        i += 1
      }
      if (source[i] !== quote) throw new Error('unterminated price expression string')
      i += 1
      tokens.push({ kind: 'string', value: text })
      continue
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i))
      if (match === null) throw new Error('invalid number in price expression')
      tokens.push({ kind: 'number', value: Number(match[0]) })
      i += match[0].length
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i))
      if (match === null) throw new Error('invalid identifier in price expression')
      tokens.push({ kind: 'ident', value: match[0] })
      i += match[0].length
      continue
    }
    throw new Error(`unexpected character in price expression: ${ch}`)
  }
  return tokens
}

function numberValue(value: ExpressionValue): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('expected a number in price expression')
  return value
}

function truthy(value: ExpressionValue): boolean {
  return typeof value === 'boolean' ? value : typeof value === 'number' ? value !== 0 : value !== ''
}

/** A small recursive-descent evaluator for the station's billing expressions. */
class ExpressionParser {
  private position = 0
  private readonly timeCache = new Map<string, ZonedParts>()

  constructor(
    private readonly tokens: readonly Token[],
    private readonly usage: TurnCostUsage,
    private readonly at: number,
  ) {}

  parse(): ExpressionValue {
    const result = this.parseConditional()
    if (this.position !== this.tokens.length) throw new Error('trailing tokens in price expression')
    return result
  }

  private peek(): Token | undefined {
    return this.tokens[this.position]
  }

  private isOp(value: string): boolean {
    const token = this.peek()
    return token?.kind === 'op' && token.value === value
  }

  private take(): Token {
    const token = this.tokens[this.position]
    if (token === undefined) throw new Error('unexpected end of price expression')
    this.position += 1
    return token
  }

  private expectOp(value: string): void {
    const token = this.take()
    if (token.kind !== 'op' || token.value !== value) throw new Error(`expected ${value} in price expression`)
  }

  private parseConditional(): ExpressionValue {
    const test = this.parseOr()
    if (!this.isOp('?')) return test
    this.take()
    const yes = this.parseConditional()
    this.expectOp(':')
    const no = this.parseConditional()
    return truthy(test) ? yes : no
  }

  private parseOr(): ExpressionValue {
    let left = this.parseAnd()
    while (this.isOp('||')) {
      this.take()
      const right = this.parseAnd()
      left = truthy(left) ? left : right
    }
    return left
  }

  private parseAnd(): ExpressionValue {
    let left = this.parseEquality()
    while (this.isOp('&&')) {
      this.take()
      const right = this.parseEquality()
      left = truthy(left) ? right : left
    }
    return left
  }

  private parseEquality(): ExpressionValue {
    let left = this.parseRelational()
    for (;;) {
      if (this.isOp('==')) {
        this.take()
        left = numberValue(left) === numberValue(this.parseRelational())
      } else if (this.isOp('!=')) {
        this.take()
        left = numberValue(left) !== numberValue(this.parseRelational())
      } else {
        return left
      }
    }
  }

  private parseRelational(): ExpressionValue {
    let left = this.parseAdditive()
    for (;;) {
      const op = this.peek()
      if (op?.kind !== 'op' || !['<', '<=', '>', '>='].includes(op.value)) return left
      this.take()
      const right = numberValue(this.parseAdditive())
      const value = numberValue(left)
      left = op.value === '<' ? value < right
        : op.value === '<=' ? value <= right
          : op.value === '>' ? value > right
            : value >= right
    }
  }

  private parseAdditive(): ExpressionValue {
    let left = this.parseMultiplicative()
    for (;;) {
      if (this.isOp('+')) {
        this.take()
        left = numberValue(left) + numberValue(this.parseMultiplicative())
      } else if (this.isOp('-')) {
        this.take()
        left = numberValue(left) - numberValue(this.parseMultiplicative())
      } else {
        return left
      }
    }
  }

  private parseMultiplicative(): ExpressionValue {
    let left = this.parseUnary()
    for (;;) {
      if (this.isOp('*')) {
        this.take()
        left = numberValue(left) * numberValue(this.parseUnary())
      } else if (this.isOp('/')) {
        this.take()
        left = numberValue(left) / numberValue(this.parseUnary())
      } else if (this.isOp('%')) {
        this.take()
        left = numberValue(left) % numberValue(this.parseUnary())
      } else {
        return left
      }
    }
  }

  private parseUnary(): ExpressionValue {
    if (this.isOp('!')) {
      this.take()
      return !truthy(this.parseUnary())
    }
    if (this.isOp('-')) {
      this.take()
      return -numberValue(this.parseUnary())
    }
    if (this.isOp('+')) {
      this.take()
      return numberValue(this.parseUnary())
    }
    return this.parsePrimary()
  }

  private parsePrimary(): ExpressionValue {
    const token = this.take()
    if (token.kind === 'number' || token.kind === 'string') return token.value
    if (token.kind === 'op') {
      if (token.value !== '(') throw new Error(`unexpected operator ${token.value} in price expression`)
      const value = this.parseConditional()
      this.expectOp(')')
      return value
    }
    if (token.value === 'true') return true
    if (token.value === 'false') return false
    if (this.isOp('(')) {
      this.take()
      const args: ExpressionValue[] = []
      if (!this.isOp(')')) {
        for (;;) {
          args.push(this.parseConditional())
          if (!this.isOp(',')) break
          this.take()
        }
      }
      this.expectOp(')')
      return this.call(token.value, args)
    }
    return this.variable(token.value)
  }

  private variable(name: string): number {
    switch (name) {
      case 'len': return (this.usage.cacheReadTokens ?? 0)
        + (this.usage.cacheWriteTokens ?? 0) + this.usage.uncachedInputTokens
      case 'p': return this.usage.uncachedInputTokens
      case 'c': return this.usage.outputTokens
      case 'cr': return this.usage.cacheReadTokens ?? 0
      case 'cc': return this.usage.cacheWriteTokens ?? 0
      default: throw new Error(`unknown price variable: ${name}`)
    }
  }

  private call(name: string, args: readonly ExpressionValue[]): ExpressionValue {
    if (name === 'tier') {
      const tier = args[0]
      if (args.length < 1 || typeof tier !== 'string') throw new Error('tier() needs a name')
      return tier
    }
    if (!['weekday', 'hour', 'month', 'day'].includes(name)) throw new Error(`unknown price function: ${name}`)
    const zone = args[0]
    if (typeof zone !== 'string') throw new Error(`${name}() needs a time zone`)
    const parts = this.zonedParts(zone)
    if (name === 'weekday') return parts.weekday
    if (name === 'hour') return parts.hour
    if (name === 'month') return parts.month
    return parts.day
  }

  private zonedParts(timeZone: string): ZonedParts {
    const cached = this.timeCache.get(timeZone)
    if (cached !== undefined) return cached
    if (!Number.isFinite(this.at)) throw new Error('invalid timestamp for price expression')
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      hourCycle: 'h23',
    })
    const fields: Record<string, string> = {}
    for (const part of formatter.formatToParts(new Date(this.at))) fields[part.type] = part.value
    const weekday = WEEKDAYS[fields.weekday ?? '']
    const hour = Number(fields.hour)
    const month = Number(fields.month)
    const day = Number(fields.day)
    if (weekday === undefined || !Number.isFinite(hour) || !Number.isFinite(month) || !Number.isFinite(day)) {
      throw new Error('could not resolve zoned time parts')
    }
    const parts: ZonedParts = { weekday, hour: ((hour % 24) + 24) % 24, month, day }
    this.timeCache.set(timeZone, parts)
    return parts
  }
}

function selectTier(
  view: ModelPriceView,
  usage: TurnCostUsage,
  at: number,
): ModelPriceTier | undefined {
  const tiers = view.tiers
  if (tiers === undefined || tiers.length === 0) return undefined
  if (tiers.length === 1) return tiers[0]
  if (view.billingExpr === undefined || view.billingExpr === '') return undefined
  try {
    const value = new ExpressionParser(tokenize(view.billingExpr), usage, at).parse()
    if (typeof value !== 'string') return undefined
    return tiers.find((tier) => tier.name === value)
  } catch {
    return undefined
  }
}

function isValidCount(value: number | undefined): boolean {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0)
}

/**
 * Estimate one Turn's cost in CNY using the model's applicable catalog tier.
 * @param facts - provider-reported token buckets, route attribution, and time.
 * @param prices - stored price views keyed by model id.
 * @returns a detailed estimate, or a reason it could not be priced.
 */
function estimateCall(
  usage: TurnCostUsage,
  at: number,
  prices: Readonly<Record<string, ModelPriceView>>,
): TurnCostLineResult {
  if (!isValidCount(usage.uncachedInputTokens) || !isValidCount(usage.outputTokens)
    || !isValidCount(usage.cacheReadTokens) || !isValidCount(usage.cacheWriteTokens)
    || !Number.isFinite(at)) {
    return { ok: false, reason: 'invalid-usage' }
  }
  const routes = usage.routes
  if (routes === undefined || routes.length === 0) return { ok: false, reason: 'no-route' }
  if (routes.some((route) => !KUAIMITU_PROVIDERS.has(route.provider))) {
    return { ok: false, reason: 'non-kuaimitu' }
  }
  const models = [...new Set(routes.map((route) => route.model))]
  if (models.length !== 1) return { ok: false, reason: 'multiple-models' }
  const model = models[0] as string
  const view = prices[model]
  if (view === undefined) return { ok: false, reason: 'no-price' }
  const tier = selectTier(view, usage, at)
  if (tier === undefined) return { ok: false, reason: 'no-tier' }

  const inputTokens = usage.uncachedInputTokens
  const outputTokens = usage.outputTokens
  const cacheReadTokens = usage.cacheReadTokens ?? 0
  const cacheWriteTokens = usage.cacheWriteTokens ?? 0

  const rate = (tokens: number, perMillion: number | undefined): number | undefined => {
    if (tokens === 0) return 0
    if (perMillion === undefined || !Number.isFinite(perMillion)) return undefined
    return tokens * perMillion / 1_000_000
  }
  const inputCny = rate(inputTokens, tier.inputPerMillion)
  const outputCny = rate(outputTokens, tier.outputPerMillion)
  const cacheReadCny = rate(cacheReadTokens, tier.cacheReadPerMillion)
  const cacheWriteCny = rate(cacheWriteTokens, tier.cacheWritePerMillion)
  if (inputCny === undefined || outputCny === undefined
    || cacheReadCny === undefined || cacheWriteCny === undefined) {
    return { ok: false, reason: 'unpriced-bucket' }
  }
  const totalCny = inputCny + outputCny + cacheReadCny + cacheWriteCny
  return {
    ok: true,
    value: {
      provider: routes[0]?.provider ?? '',
      model,
      tier: tier.name,
      inputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      outputTokens,
      inputCny,
      outputCny,
      cacheReadCny,
      cacheWriteCny,
      totalCny,
    },
  }
}

/**
 * Estimate one Turn's total CNY cost: the main conversation usage plus any
 * auxiliary calls (such as automatic title generation) attributed to it.
 * @param facts - main usage, route/time, and optional auxiliary calls.
 * @param prices - stored price views keyed by model id.
 * @returns combined estimate, or a reason pricing was incomplete.
 */
export function estimateTurnCost(
  facts: TurnCostFacts,
  prices: Readonly<Record<string, ModelPriceView>>,
): TurnCostResult {
  const main = estimateCall(facts.usage, facts.at, prices)
  const auxiliary: AuxiliaryTurnCostLine[] = []
  let auxiliaryCny = 0
  let skippedAuxiliary = 0
  // Every auxiliary / subagent call is priced on its own route, so several
  // different models inside one Turn are summed rather than rejected as
  // `multiple-models` (which only applies within a single call's routes).
  for (const call of facts.auxiliary ?? []) {
    const priced = estimateCall(call.usage, call.at, prices)
    if (!priced.ok) {
      skippedAuxiliary++
      continue
    }
    auxiliary.push({ purpose: call.purpose, ...priced.value })
    auxiliaryCny += priced.value.totalCny
  }
  if (!main.ok) {
    // A non-Kuaimitu main route is fine when a subagent on this Turn spent
    // Kuaimitu credits — the UI can show the subagent share on its own.
    if (main.reason !== 'non-kuaimitu' && main.reason !== 'no-route') return main
    if (auxiliary.length === 0) return main
    const first = auxiliary[0] as AuxiliaryTurnCostLine
    return {
      ok: true,
      value: {
        provider: first.provider,
        model: first.model,
        tier: '',
        inputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 0,
        inputCny: 0,
        outputCny: 0,
        cacheReadCny: 0,
        cacheWriteCny: 0,
        totalCny: auxiliaryCny,
        mainCny: 0,
        mainPriced: false,
        auxiliaryCny,
        auxiliary,
        skippedAuxiliary,
      },
    }
  }
  return {
    ok: true,
    value: {
      ...main.value,
      mainCny: main.value.totalCny,
      mainPriced: true,
      auxiliaryCny,
      totalCny: main.value.totalCny + auxiliaryCny,
      auxiliary,
      skippedAuxiliary,
    },
  }
}

/**
 * Compact CNY display: keep more precision for sub-yuan turn costs.
 * @param value - CNY amount.
 * @returns display string beginning with the yuan sign.
 */
export function formatCnyCost(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '—'
  if (value === 0) return '¥0.00'
  if (value < 0.0001) return '<¥0.0001'
  if (value >= 1) return `¥${value.toFixed(2)}`
  let text = value.toFixed(4).replace(/0+$/, '')
  const dot = text.indexOf('.')
  const decimals = dot < 0 ? 0 : text.length - dot - 1
  if (decimals === 0) text += '.00'
  else if (decimals === 1) text += '0'
  return `¥${text}`
}
