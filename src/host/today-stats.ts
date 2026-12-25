/**
 * Today's Kuaimitu statistics queried from the account's dashboard session.
 *
 * `/api/log/self/stat` supplies today's consumed quota but no request count;
 * `/api/log/self` with `type=2` supplies the consumption log total. Both are
 * best-effort: an upstream outage returns `undefined` for that field instead
 * of blocking the account snapshot.
 *
 * @module dsh-kmt-connect/host/today-stats
 */

const API_BASE = 'https://api.52pay.com'
const API_TIMEOUT_MS = 15_000

/** Today's upstream statistics. Missing fields mean that endpoint failed. */
export interface TodayStats {
  /** Raw quota units consumed since local midnight. */
  readonly quota?: number
  /** Consumption request count since local midnight (`data.total`). */
  readonly requestCount?: number
}

/** Options for deterministic tests; production uses the defaults. */
export interface TodayStatsOptions {
  readonly fetchImpl?: typeof fetch
  readonly now?: Date
  readonly timeoutMs?: number
}

function todayWindow(now: Date): { start: number; end: number } {
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
  return {
    start: Math.floor(startOfDay.getTime() / 1000),
    end: Math.floor(now.getTime() / 1000),
  }
}

async function fetchQuota(
  accessToken: string,
  start: number,
  end: number,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<number | undefined> {
  try {
    const res = await fetchImpl(
      `${API_BASE}/api/log/self/stat?start_timestamp=${start}&end_timestamp=${end}`,
      { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(timeoutMs) },
    )
    let body: { success?: boolean; data?: { quota?: unknown } }
    try {
      body = (await res.json()) as typeof body
    } catch {
      body = {}
    }
    if (!body.success || body.data === undefined) return undefined
    const quota = Number(body.data.quota ?? 0)
    return Number.isFinite(quota) && quota >= 0 ? quota : undefined
  } catch {
    return undefined
  }
}

async function fetchRequestCount(
  accessToken: string,
  start: number,
  end: number,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<number | undefined> {
  try {
    const res = await fetchImpl(
      `${API_BASE}/api/log/self?p=1&page_size=1&type=2&start_timestamp=${start}&end_timestamp=${end}`,
      { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(timeoutMs) },
    )
    let body: { success?: boolean; data?: { total?: unknown } }
    try {
      body = (await res.json()) as typeof body
    } catch {
      body = {}
    }
    if (!body.success || body.data === undefined) return undefined
    const total = Number(body.data.total)
    return Number.isFinite(total) && total >= 0 ? Math.trunc(total) : undefined
  } catch {
    return undefined
  }
}

/**
 * Read today's consumed quota and consumption request count in parallel.
 * @param accessToken - dashboard bearer token.
 * @param options - test seams.
 * @returns the available fields; failures stay undefined.
 */
export async function fetchTodayStats(
  accessToken: string,
  options: TodayStatsOptions = {},
): Promise<TodayStats> {
  const now = options.now ?? new Date()
  const { start, end } = todayWindow(now)
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? API_TIMEOUT_MS
  const [quota, requestCount] = await Promise.all([
    fetchQuota(accessToken, start, end, fetchImpl, timeoutMs),
    fetchRequestCount(accessToken, start, end, fetchImpl, timeoutMs),
  ])
  return {
    ...quota === undefined ? {} : { quota },
    ...requestCount === undefined ? {} : { requestCount },
  }
}
