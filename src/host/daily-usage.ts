/**
 * Last-30-days daily token usage and consumption, aggregated from the
 * Kuaimitu consumption log.
 *
 * `/api/log/self` accepts `type=2` (consumption) plus a timestamp window and
 * returns at most 100 rows per page. Each row carries `created_at`, `quota`,
 * `prompt_tokens` and `completion_tokens`, so paging through the window gives
 * exact per-day token totals and CNY spend — unlike `/api/log/self/stat`, which
 * only returns a single `quota` sum for the whole window and no token fields.
 *
 * The 30-day sum of `quota` from these pages matches `/api/log/self/stat` for
 * the same window (verified against the live account), so the chart agrees with
 * the "Used" figure in the account card.
 *
 * @module dsh-kmt-connect/host/daily-usage
 */

import type { DailyUsagePoint, DailyUsageResult } from '../shared/balance-rpc'

const API_BASE = 'https://api.52pay.com'
const API_TIMEOUT_MS = 15_000
const PAGE_SIZE = 100
/** Run at most this many page requests at once, to stay gentle on the station. */
const CONCURRENCY = 4
/** Safety cap: 60 pages × 100 rows = 6000 consumption rows. */
const MAX_PAGES = 60
const DAYS = 30
/** Same display conversion as `/api/user/self`: CNY = quota / 500000 × 6.9. */
const QUOTA_PER_UNIT = 500000
const EXCHANGE_RATE = 6.9

/** One consumption log row, narrowed to the fields this aggregation reads. */
interface LogItem {
  created_at?: unknown
  quota?: unknown
  prompt_tokens?: unknown
  completion_tokens?: unknown
}

/** Options for deterministic tests; production uses the defaults. */
export interface DailyUsageOptions {
  readonly fetchImpl?: typeof fetch
  readonly now?: Date
  readonly timeoutMs?: number
}

function numberOrZero(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Local calendar date key (`YYYY-MM-DD`) for a Unix-seconds timestamp. */
function dayKeyOf(epochSeconds: number): string {
  const d = new Date(epochSeconds * 1000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Local midnight of the day `daysAgo` calendar days before `now`. */
function midnightDaysAgo(now: Date, daysAgo: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 0, 0, 0, 0)
}

/** Build the 30-day skeleton (oldest first, including today). */
function skeleton(now: Date): { start: number; end: number; keys: string[]; days: Map<string, DailyUsagePoint> } {
  const start = Math.floor(midnightDaysAgo(now, DAYS - 1).getTime() / 1000)
  const end = Math.floor(now.getTime() / 1000)
  const keys: string[] = []
  const days = new Map<string, DailyUsagePoint>()
  for (let i = DAYS - 1; i >= 0; i--) {
    const date = midnightDaysAgo(now, i)
    const key = dayKeyOf(Math.floor(date.getTime() / 1000))
    keys.push(key)
    days.set(key, {
      date: key,
      quota: 0,
      cny: 0,
      promptTokens: 0,
      completionTokens: 0,
      tokens: 0,
      requests: 0,
    })
  }
  return { start, end, keys, days }
}

function urlOf(page: number, start: number, end: number): string {
  return `${API_BASE}/api/log/self?p=${page}&page_size=${PAGE_SIZE}&type=2&start_timestamp=${start}&end_timestamp=${end}`
}

async function fetchPage(
  page: number,
  start: number,
  end: number,
  accessToken: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ total: number; items: LogItem[] }> {
  const res = await fetchImpl(urlOf(page, start, end), {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(timeoutMs),
  })
  let body: { success?: boolean; message?: string; data?: { total?: unknown; items?: unknown } }
  try {
    body = (await res.json()) as typeof body
  } catch {
    body = {}
  }
  if (!res.ok || body.success !== true || body.data === undefined) {
    const error = new Error(body.message || `daily usage failed: HTTP ${res.status}`) as Error & { status?: number }
    error.status = res.status
    throw error
  }
  const total = Number(body.data.total ?? 0)
  const items = Array.isArray(body.data.items) ? body.data.items as LogItem[] : []
  return {
    total: Number.isFinite(total) && total >= 0 ? Math.trunc(total) : 0,
    items,
  }
}

/**
 * Read the last 30 local calendar days of consumption logs and aggregate by day.
 *
 * @param accessToken - dashboard bearer token (Host only).
 * @param options - test seams.
 * @returns 30 ascending points, or `{ ok: false, error, days: [] }` when upstream
 *   failed. A failed page never produces a partial chart: wrong numbers are worse
 *   than an explicit error note.
 */
export async function fetchDailyUsage(
  accessToken: string,
  options: DailyUsageOptions = {},
): Promise<DailyUsageResult> {
  const now = options.now ?? new Date()
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? API_TIMEOUT_MS
  const { start, end, keys, days } = skeleton(now)
  try {
    const first = await fetchPage(1, start, end, accessToken, fetchImpl, timeoutMs)
    const pageCount = Math.min(Math.ceil(first.total / PAGE_SIZE), MAX_PAGES)
    const items: LogItem[] = [...first.items]
    // Pages 2..N are independent; run a small fixed-size worker pool.
    let nextPage = 2
    const workers = Array.from({ length: Math.min(CONCURRENCY, Math.max(0, pageCount - 1)) }, async () => {
      while (nextPage <= pageCount) {
        const page = nextPage++
        const result = await fetchPage(page, start, end, accessToken, fetchImpl, timeoutMs)
        items.push(...result.items)
      }
    })
    await Promise.all(workers)

    let matched = 0
    for (const item of items) {
      const createdAt = Number(item.created_at)
      if (!Number.isFinite(createdAt) || createdAt < start || createdAt > end) continue
      const point = days.get(dayKeyOf(createdAt))
      if (point === undefined) continue
      matched++
      const quota = numberOrZero(item.quota)
      const prompt = numberOrZero(item.prompt_tokens)
      const completion = numberOrZero(item.completion_tokens)
      point.quota += quota
      point.promptTokens += prompt
      point.completionTokens += completion
      point.tokens += prompt + completion
      point.requests += 1
    }
    const series = keys.map((key) => {
      const point = days.get(key)!
      return { ...point, cny: Number((point.quota / QUOTA_PER_UNIT * EXCHANGE_RATE).toFixed(2)) }
    })
    return { ok: true, days: series, matched }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, error: message, days: [] }
  }
}
