/**
 * Compact dual-axis line chart for the trailing 30 days of Kuaimitu usage.
 *
 * Spend (CNY, left axis) and total tokens (right axis) differ by orders of
 * magnitude, so both lines share the x axis but use independent y scales. A
 * pure inline SVG keeps the plugin free of charting dependencies and works in
 * both the narrow composer popover and the wider settings page.
 *
 * @module dsh-kmt-balance/client/components/KmtUsageChart
 */

import { useState, type ReactNode } from 'react'
import type { DailyUsagePoint } from '../../shared/balance-rpc'
import type { DshKmtBalanceLocaleKey } from '../locales'

type Translate = (key: DshKmtBalanceLocaleKey, vars?: Record<string, unknown>) => string

const W = 280
const H = 112
const LEFT = 32
const RIGHT = 38
const TOP = 10
const BOTTOM = 22
const PLOT_W = W - LEFT - RIGHT
const PLOT_H = H - TOP - BOTTOM
const SPEND_COLOR = 'var(--dsh-color-accent, #5686fe)'
const TOKEN_COLOR = '#e5a13b'

/** Round an axis maximum up to a readable 1/2/5 × 10^n step. */
function niceMax(value: number): number {
  if (value <= 0) return 1
  const exp = Math.floor(Math.log10(value))
  const pow = 10 ** exp
  const mantissa = value / pow
  const step = mantissa <= 1 ? 1 : mantissa <= 2 ? 2 : mantissa <= 5 ? 5 : 10
  return step * pow
}

/** Short axis label for large token counts. */
function compactTokens(value: number): string {
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(1))}M`
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`
  return String(Math.round(value))
}

function shortDate(date: string): string {
  return date.slice(5)
}

/** Build an SVG polyline `points` string for one series. */
function pointsOf(days: readonly DailyUsagePoint[], pick: (day: DailyUsagePoint) => number, max: number): string {
  const step = days.length > 1 ? PLOT_W / (days.length - 1) : 0
  return days.map((day, i) => {
    const x = LEFT + i * step
    const y = TOP + PLOT_H - Math.min(1, Math.max(0, pick(day) / max)) * PLOT_H
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
}

/**
 * Render the 30-day trend chart, or a one-line note when there is no data.
 * @param props - the daily points plus the translator.
 * @returns the chart block, or a status note.
 */
export function KmtUsageChart({ days, t }: { days: readonly DailyUsagePoint[]; t: Translate }): ReactNode {
  const [active, setActive] = useState<number | undefined>(undefined)
  if (days.length === 0) {
    return <p className="dshkmt-settings-note dshkmt-chart-note">{t('chart.empty')}</p>
  }
  const maxCny = niceMax(Math.max(...days.map((d) => d.cny), 0))
  const maxTokens = niceMax(Math.max(...days.map((d) => d.tokens), 0))
  const spendPoints = pointsOf(days, (d) => d.cny, maxCny)
  const tokenPoints = pointsOf(days, (d) => d.tokens, maxTokens)
  const step = days.length > 1 ? PLOT_W / (days.length - 1) : 0
  const hasUsage = days.some((d) => d.cny > 0 || d.tokens > 0)
  const selected = active === undefined ? undefined : days[active]
  const tipLeft = active === undefined ? 0 : Math.min(76, Math.max(24, (LEFT + active * step) / W * 100))

  return (
    <div className="dshkmt-chart" onMouseLeave={() => setActive(undefined)}>
      <div className="dshkmt-chart-head">
        <span className="dshkmt-chart-title">{t('chart.title')}</span>
        <span className="dshkmt-chart-legend">
          <span className="dshkmt-chart-key"><i style={{ background: SPEND_COLOR }} />{t('chart.spend')}</span>
          <span className="dshkmt-chart-key"><i style={{ background: TOKEN_COLOR }} />{t('chart.tokens')}</span>
        </span>
      </div>
      {hasUsage
        ? <div className="dshkmt-chart-plot">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('chart.title')} preserveAspectRatio="none">
            {[0, 0.5, 1].map((ratio) => {
              const y = TOP + PLOT_H * (1 - ratio)
              return <g key={ratio}>
                <line x1={LEFT} y1={y} x2={W - RIGHT} y2={y} stroke="currentColor" strokeOpacity="0.12" strokeWidth="0.7" />
                <text x={LEFT - 4} y={y + 3} textAnchor="end" fontSize="7.5" fill="currentColor" fillOpacity="0.55">
                  {(maxCny * ratio).toFixed(maxCny < 10 ? 1 : 0)}
                </text>
                <text x={W - RIGHT + 4} y={y + 3} textAnchor="start" fontSize="7.5" fill="currentColor" fillOpacity="0.55">
                  {compactTokens(maxTokens * ratio)}
                </text>
              </g>
            })}
            <polyline points={tokenPoints} fill="none" stroke={TOKEN_COLOR} strokeWidth="1.5"
              strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={spendPoints} fill="none" stroke={SPEND_COLOR} strokeWidth="1.8"
              strokeLinejoin="round" strokeLinecap="round" />
            {active !== undefined
              ? <line x1={LEFT + active * step} y1={TOP} x2={LEFT + active * step} y2={TOP + PLOT_H}
                stroke="currentColor" strokeOpacity="0.3" strokeWidth="0.8" />
              : null}
            {[0, Math.floor((days.length - 1) / 2), days.length - 1].map((i) => (
              <text key={i} x={LEFT + i * step} y={H - 5}
                textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'}
                fontSize="7.5" fill="currentColor" fillOpacity="0.55">{shortDate(days[i]?.date ?? '')}</text>
            ))}
            {days.map((day, i) => (
              <rect key={day.date} x={LEFT + i * step - step / 2} y={TOP} width={Math.max(step, 2)} height={PLOT_H}
                fill="transparent" tabIndex={0} aria-label={t('chart.tooltip', {
                  date: day.date, cny: day.cny.toFixed(2), tokens: day.tokens, requests: day.requests,
                })}
                onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} />
            ))}
          </svg>
          {selected === undefined
            ? null
            : <div className="dshkmt-chart-tip" style={{ left: `${tipLeft}%` }}>
              {t('chart.tooltip', {
                date: selected.date,
                cny: selected.cny.toFixed(2),
                tokens: selected.tokens,
                requests: selected.requests,
              })}
            </div>}
        </div>
        : <p className="dshkmt-settings-note dshkmt-chart-note">{t('chart.empty')}</p>}
    </div>
  )
}
