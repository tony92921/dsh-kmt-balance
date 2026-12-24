/**
 * Persistent results of the live model probes (`kmt-model-info.json`, beside
 * the token file). The file holds descriptive capability facts only — no keys
 * or tokens — and survives restarts so the model picker does not wait for a
 * new probe before exposing the last verified efforts/image support.
 *
 * @module dsh-kmt-balance/host/model-capability-store
 */

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ModelCapabilityView } from '../shared/balance-rpc'

type CapabilityMap = Record<string, ModelCapabilityView>

function sanitize(value: unknown): ModelCapabilityView | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const row = value as Record<string, unknown>
  if (typeof row.model !== 'string' || row.model === '') return undefined
  const result: ModelCapabilityView = { model: row.model }
  if (Array.isArray(row.efforts)) {
    result.efforts = row.efforts.filter((id): id is string => typeof id === 'string')
  }
  if (typeof row.image === 'boolean') result.image = row.image
  if (typeof row.tokens === 'number' && Number.isFinite(row.tokens) && row.tokens >= 0) result.tokens = row.tokens
  if (typeof row.testedAt === 'string') result.testedAt = row.testedAt
  if (typeof row.error === 'string') result.error = row.error
  return result
}

/** File-backed capability map keyed by upstream model id. */
export class ModelCapabilityStore {
  private readonly path: string

  constructor(tokenFile: string) {
    this.path = join(dirname(tokenFile), 'kmt-model-info.json')
  }

  /** Read every stored record; a missing or damaged file reads as empty. */
  read(): CapabilityMap {
    try {
      if (!existsSync(this.path)) return {}
      const parsed = JSON.parse(readFileSync(this.path, 'utf8')) as unknown
      if (typeof parsed !== 'object' || parsed === null) return {}
      const models = (parsed as { models?: unknown }).models
      if (typeof models !== 'object' || models === null || Array.isArray(models)) return {}
      const out: CapabilityMap = {}
      for (const [id, value] of Object.entries(models as Record<string, unknown>)) {
        const clean = sanitize(value)
        if (clean !== undefined) out[id] = clean
      }
      return out
    } catch {
      return {}
    }
  }

  /** Merge one probe result into the file, preserving other models. */
  set(result: ModelCapabilityView): void {
    const current = this.read()
    current[result.model] = result
    this.write(current)
  }

  private write(models: CapabilityMap): void {
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, `${JSON.stringify({ version: 1, models }, null, 2)}\n`)
    renameSync(tmp, this.path)
  }
}
