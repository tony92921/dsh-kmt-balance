/**
 * Persisted auxiliary model-call usage (`kmt-aux-usage.json`, beside the token
 * file). DSH records title-generation requests in the session log, and reports
 * their token usage on the `llm/stream` chunk stream, but those calls are not
 * part of `TurnTokenUsage`. This store remembers them so the browser can fold
 * them into the causing turn's estimated cost.
 *
 * @module dsh-kmt-balance/host/aux-usage-store
 */

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AuxiliaryTokenUsage, AuxiliaryUsageRecord } from '../shared/balance-rpc'

/** Bound the durable history so the file cannot grow without limit. */
const MAX_RECORDS = 2_000

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function finiteTime(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function sanitize(value: unknown): AuxiliaryUsageRecord | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const row = value as Record<string, unknown>
  if (typeof row.sessionId !== 'string' || row.sessionId === '') return undefined
  if (typeof row.purpose !== 'string' || row.purpose === '') return undefined
  const parentSession = row.parentSession === undefined ? undefined
    : typeof row.parentSession === 'string' && row.parentSession !== '' ? row.parentSession : undefined
  if (row.parentSession !== undefined && parentSession === undefined) return undefined
  if (typeof row.provider !== 'string' || row.provider === '') return undefined
  if (typeof row.model !== 'string' || row.model === '') return undefined
  const startedAt = finiteTime(row.startedAt)
  const finishedAt = finiteTime(row.finishedAt)
  const inputTokens = count(row.inputTokens)
  const outputTokens = count(row.outputTokens)
  if (startedAt === undefined || finishedAt === undefined
    || inputTokens === undefined || outputTokens === undefined) return undefined
  const cacheReadTokens = row.cacheReadTokens === undefined ? undefined : count(row.cacheReadTokens)
  const cacheWriteTokens = row.cacheWriteTokens === undefined ? undefined : count(row.cacheWriteTokens)
  if (row.cacheReadTokens !== undefined && cacheReadTokens === undefined) return undefined
  if (row.cacheWriteTokens !== undefined && cacheWriteTokens === undefined) return undefined
  return {
    sessionId: row.sessionId,
    ...parentSession === undefined ? {} : { parentSession },
    purpose: row.purpose,
    provider: row.provider,
    model: row.model,
    startedAt,
    finishedAt,
    inputTokens,
    outputTokens,
    ...cacheReadTokens === undefined ? {} : { cacheReadTokens },
    ...cacheWriteTokens === undefined ? {} : { cacheWriteTokens },
  }
}

/** File-backed bounded list of auxiliary usage records. */
export class AuxiliaryUsageStore {
  private readonly path: string
  private records: AuxiliaryUsageRecord[] = []

  constructor(tokenFile: string) {
    this.path = join(dirname(tokenFile), 'kmt-aux-usage.json')
    this.load()
  }

  /** All retained records, oldest first. */
  read(): readonly AuxiliaryUsageRecord[] {
    return this.records
  }

  /** Append one usage record and persist the bounded list. */
  add(record: AuxiliaryUsageRecord): void {
    const clean = sanitize(record)
    if (clean === undefined) return
    this.records.push(clean)
    if (this.records.length > MAX_RECORDS) {
      this.records = this.records.slice(-MAX_RECORDS)
    }
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, `${JSON.stringify({ version: 1, records: this.records }, null, 2)}\n`)
    renameSync(tmp, this.path)
  }

  private load(): void {
    try {
      if (!existsSync(this.path)) return
      const parsed = JSON.parse(readFileSync(this.path, 'utf8')) as unknown
      if (typeof parsed !== 'object' || parsed === null) return
      const list = (parsed as { records?: unknown }).records
      if (!Array.isArray(list)) return
      const clean: AuxiliaryUsageRecord[] = []
      for (const item of list) {
        const record = sanitize(item)
        if (record !== undefined) clean.push(record)
      }
      this.records = clean.slice(-MAX_RECORDS)
    } catch {
      this.records = []
    }
  }
}

/** Normalize a provider usage sample into the auxiliary record buckets. */
export function auxiliaryUsageOf(usage: unknown): AuxiliaryTokenUsage | undefined {
  if (typeof usage !== 'object' || usage === null) return undefined
  const row = usage as Record<string, unknown>
  const inputTokens = count(row.inputTokens)
  const outputTokens = count(row.outputTokens)
  if (inputTokens === undefined || outputTokens === undefined) return undefined
  const cacheReadTokens = row.cacheReadTokens === undefined ? undefined : count(row.cacheReadTokens)
  const cacheWriteTokens = row.cacheWriteTokens === undefined ? undefined : count(row.cacheWriteTokens)
  if (row.cacheReadTokens !== undefined && cacheReadTokens === undefined) return undefined
  if (row.cacheWriteTokens !== undefined && cacheWriteTokens === undefined) return undefined
  return {
    inputTokens,
    outputTokens,
    ...cacheReadTokens === undefined ? {} : { cacheReadTokens },
    ...cacheWriteTokens === undefined ? {} : { cacheWriteTokens },
  }
}
