/**
 * The account summary the composer dock's popover shows, reused on the settings
 * page.
 *
 * The requirement is that the configuration page reports the same state the
 * popover does — balance, usage, request count and freshness. Keeping one
 * component for both is what stops the two drifting: the numbers come from the
 * same `useBalanceCard` loop, and the layout is decided here rather than in each
 * host.
 *
 * @module dsh-kmt-balance/client/components/KmtAccountDetail
 */

import type { ReactNode } from 'react'
import type { BalanceSnapshot } from '../../shared/balance-rpc'
import type { EntryView } from '../../shared/entry-view'
import type { DshKmtBalanceLocaleKey } from '../locales'
import type { DailyUsageState } from '../useDailyUsage'
import { KmtUsageChart } from './KmtUsageChart'

/** The typed translator this plugin's namespace provides. */
type Translate = (key: DshKmtBalanceLocaleKey, vars?: Record<string, unknown>) => string

/**
 * Render the usage rows.
 *
 * Rows are omitted rather than shown as em dashes before the first read: an
 * empty grid reads as "zero", which is a different claim from "not known yet".
 *
 * @param props - the snapshot plus the translator.
 * @returns the rows, or a status note when nothing is known yet.
 */
export function KmtAccountDetail({ view, snapshot, fmt, t, dailyUsage }: {
  view: EntryView
  snapshot: BalanceSnapshot | undefined
  fmt: (value: number | undefined) => string
  t: Translate
  dailyUsage?: DailyUsageState
}): ReactNode {
  if (snapshot === undefined) {
    const key: DshKmtBalanceLocaleKey = view.phase === 'loading'
      ? 'state.loading'
      : (view.note === 'state.recovering' ? 'state.recovering' : 'state.error')
    return <p className="dshkmt-settings-note" role="status">{t(key)}</p>
  }
  const rows: { key: DshKmtBalanceLocaleKey; value: string; strong?: boolean }[] = [
    { key: 'detail.balance', value: fmt(snapshot.balanceCny), strong: true },
    { key: 'detail.used', value: fmt(snapshot.usedCny) },
    { key: 'detail.today', value: fmt(snapshot.todayUsedCny) },
    { key: 'detail.requests', value: snapshot.todayRequestCount === undefined ? '—' : String(snapshot.todayRequestCount) },
  ]
  return (
    <div className="dshkmt-detail">
      <div className="dshkmt-detail-grid">
        {rows.map((row) => (
          <div key={row.key} className="dshkmt-detail-cell">
            <span className="dshkmt-detail-label">{t(row.key)}</span>
            <span className={`dshkmt-detail-value${row.strong === true ? ' dshkmt-detail-strong' : ''}`}>{row.value}</span>
          </div>
        ))}
      </div>
      {dailyUsage?.days === undefined && dailyUsage?.busy === true
        ? <p className="dshkmt-settings-note dshkmt-chart-note">{t('chart.loading')}</p>
        : null}
      {dailyUsage?.error !== undefined
        ? <p className="dshkmt-settings-note dshkmt-chart-note">{t('chart.error')}</p>
        : null}
      {dailyUsage?.days === undefined
        ? null
        : <KmtUsageChart days={dailyUsage.days} t={t} />}
      <p className="dshkmt-settings-note">
        {t('detail.updated', { time: new Date(snapshot.fetchedAt).toLocaleTimeString() })}
      </p>
    </div>
  )
}
