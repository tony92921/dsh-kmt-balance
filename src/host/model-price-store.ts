/**
 * Persisted model-price views (`kmt-model-prices.json`, beside the token file).
 *
 * @module dsh-kmt-balance/host/model-price-store
 */

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ModelPriceTier, ModelPriceView } from '../shared/balance-rpc'

type PriceMap = Record<string, ModelPriceView>

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function sanitizeTier(value: unknown): ModelPriceTier | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const row = value as Record<string, unknown>
  if (typeof row.name !== 'string') return undefined
  const tier: ModelPriceTier = { name: row.name }
  const input = finite(row.inputPerMillion)
  const output = finite(row.outputPerMillion)
  const cacheRead = finite(row.cacheReadPerMillion)
  const cacheWrite = finite(row.cacheWritePerMillion)
  if (input !== undefined) tier.inputPerMillion = input
  if (output !== undefined) tier.outputPerMillion = output
  if (cacheRead !== undefined) tier.cacheReadPerMillion = cacheRead
  if (cacheWrite !== undefined) tier.cacheWritePerMillion = cacheWrite
  return tier
}

function sanitize(value: unknown): ModelPriceView | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const row = value as Record<string, unknown>
  if (typeof row.model !== 'string' || row.model === '') return undefined
  const result: ModelPriceView = { model: row.model }
  if (typeof row.summary === 'string') result.summary = row.summary
  if (typeof row.group === 'string') result.group = row.group
  if (typeof row.billingExpr === 'string' && row.billingExpr !== '') result.billingExpr = row.billingExpr
  if (typeof row.fetchedAt === 'string') result.fetchedAt = row.fetchedAt
  if (typeof row.error === 'string') result.error = row.error
  if (Array.isArray(row.tiers)) {
    const tiers = row.tiers.map(sanitizeTier).filter((tier): tier is ModelPriceTier => tier !== undefined)
    if (tiers.length > 0) result.tiers = tiers
  }
  return result
}

/** File-backed price-view map keyed by model id. */
export class ModelPriceStore {
  private readonly path: string

  constructor(tokenFile: string) {
    this.path = join(dirname(tokenFile), 'kmt-model-prices.json')
  }

  read(): PriceMap {
    try {
      if (!existsSync(this.path)) return {}
      const parsed = JSON.parse(readFileSync(this.path, 'utf8')) as unknown
      if (typeof parsed !== 'object' || parsed === null) return {}
      const models = (parsed as { models?: unknown }).models
      if (typeof models !== 'object' || models === null || Array.isArray(models)) return {}
      const out: PriceMap = {}
      for (const [id, value] of Object.entries(models as Record<string, unknown>)) {
        const clean = sanitize(value)
        if (clean !== undefined) out[id] = clean
      }
      return out
    } catch {
      return {}
    }
  }

  /** Replace the whole map so removed/unlisted models do not linger. */
  replace(models: PriceMap): void {
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, `${JSON.stringify({ version: 1, models }, null, 2)}\n`)
    renameSync(tmp, this.path)
  }
}
