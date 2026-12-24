/**
 * The Kuaimitu readout in the composer dock — the row under the input card the
 * shell already uses for its own round/step/token pills.
 *
 * Two behaviours, both borrowed from the shape `dsh-connect-workbuddy` proved
 * out for this exact seat:
 *
 * 1. **Provider gate.** The seat is registered unconditionally at load time,
 *    but renders nothing unless the session's selected model belongs to this
 *    plugin. Registration is one-shot (the slot registry has no cheap way to
 *    unregister and re-register on every model change), so the *gate* lives in
 *    the component and reads the Host's `modelSelection` projection. While
 *    another provider is selected the component returns null: no DOM, no fetch
 *    loop, no timer.
 *
 * 2. **Pill opens a panel.** The dock row stays one short line — the remaining
 *    balance and nothing else. Clicking it opens a portalled panel holding the
 *    usage details (remaining / used / today and refresh),
 *    positioned above the pill. A panel rather than permanent rows keeps the
 *    composer from growing a second sidebar.
 *
 * @module dsh-kmt-balance/client/components/KmtComposerDock
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconGaugeOutlineRegular, IconRefreshOutlineRegular, IconSettingsOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { BalanceRemote } from '../../shared/balance-rpc'
import type { ModelSelectionProjection } from '../composer-seat.types'
import { useBalanceCard } from '../useBalanceCard'
import { useDailyUsage } from '../useDailyUsage'
import { KmtAccountDetail } from './KmtAccountDetail'

/**
 * Provider keys whose sessions this readout serves.
 *
 * Both routes bill the same Kuaimitu account, so the balance is meaningful for
 * either. The keys are the `llm-pi-ai` provider ids from the profile's
 * `cordis.patch.yml` — the same strings `modelSelection.provider` carries.
 */
const KUAIMITU_PROVIDERS: ReadonlySet<string> = new Set(['kuaimitu', 'kuaimitu-qianwen'])

/** Business face injected into the composer-dock registration. */
export interface KmtComposerDockFace {
  remote: BalanceRemote | undefined
  /** Open Settings → Kuaimitu; false means no route was available. */
  openSettings: () => boolean
}

/**
 * Props assembled by the `conversation.composer.dock` list renderer.
 *
 * `useProjection` arrives through the slot's session standard kit; it is
 * optional here because a host without that adapter still mounts the seat (the
 * readout then simply stays hidden rather than throwing).
 */
export type KmtComposerDockProps =
  PropsRuntime<'conversation.composer.dock'>
  & PropsLocale<'dshKmtBalance'>
  & InjectFace<KmtComposerDockFace>

/**
 * The provider the session is currently pointed at.
 *
 * `next` wins over `lastUsed`: a switch that has landed but not yet been sent
 * is still the selection the composer displays. Mirrors the rule
 * `dsh-connect-workbuddy` uses for the same seat.
 *
 * @param projection - the `modelSelection` projection value, or undefined.
 * @returns the provider id, or undefined when nothing is selected yet.
 */
function selectedProviderOf(projection: ModelSelectionProjection | null | undefined): string | undefined {
  const provider = (projection?.next ?? projection?.lastUsed)?.provider
  return typeof provider === 'string' && provider !== '' ? provider : undefined
}

/**
 * Render the composer-dock readout, or nothing when another provider is active.
 * @param props - slot-composed props plus the injected remote.
 * @returns the pill and its panel, or null.
 */
export function KmtComposerDock({ t, remote, openSettings, useProjection }: KmtComposerDockProps): ReactNode {
  // Subscribe to the selection projection so a model switch re-renders this
  // seat. Hooks must run unconditionally, so this stays above every early
  // return; the projection is simply unused when the adapter is absent.
  const projection = typeof useProjection === 'function'
    ? useProjection('modelSelection')
    : undefined
  const provider = selectedProviderOf(projection)
  const owned = provider !== undefined && KUAIMITU_PROVIDERS.has(provider)

  const { view, snapshot, busy, fmt, refreshQuietly } = useBalanceCard(
    owned ? remote : undefined,
  )
  // The 30-day chart is fetched only while the panel is open; closing it stops
  // asking for log pages without cancelling a shared in-flight read.
  const dailyUsage = useDailyUsage(owned ? remote : undefined, open)

  const [open, setOpen] = useState(false)
  const [settingsFailed, setSettingsFailed] = useState(false)
  const rootRef = useRef<HTMLSpanElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | undefined>(undefined)

  // Close when the seat loses ownership (the user switched provider): a panel
  // left open over the composer after the number stopped applying is a lie.
  useEffect(() => {
    if (!owned && open) setOpen(false)
  }, [owned, open])

  // Measure, then place the panel above the pill. Measured on open and on any
  // resize because the composer floats and the sidebar can be collapsed while
  // the panel is up.
  useEffect(() => {
    if (!open) return
    const place = (): void => {
      const anchor = rootRef.current
      if (anchor === null) return
      const rect = anchor.getBoundingClientRect()
      const panel = panelRef.current
      const width = panel?.offsetWidth ?? 260
      const height = panel?.offsetHeight ?? 220
      // Anchor the panel's bottom edge a little above the pill, and keep it
      // inside the viewport on both axes.
      const left = Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - width - 8),
      )
      const top = Math.max(8, rect.top - height - 8)
      setPosition({ left, top })
    }
    place()
    window.addEventListener('resize', place)
    return () => { window.removeEventListener('resize', place) }
  }, [open])

  // Outside pointer and Escape both dismiss, matching the panel behaviour the
  // workbuddy readout established in this seat.
  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (target === null) return
      if (rootRef.current?.contains(target) === true) return
      if (panelRef.current?.contains(target) === true) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = useCallback((): void => {
    setOpen((value) => !value)
  }, [])

  const jumpToSettings = useCallback((): void => {
    let opened = false
    try {
      opened = openSettings()
    } catch {
      opened = false
    }
    if (!opened) {
      setSettingsFailed(true)
      return
    }
    setSettingsFailed(false)
    setOpen(false)
  }, [openSettings])

  // The provider gate. Returning null after the hooks keeps the hook order
  // stable while drawing nothing at all for another provider.
  if (!owned) return null

  const value = snapshot === undefined ? '—' : fmt(snapshot.balanceCny)

  const panel = open ? createPortal(
    <div
      ref={panelRef}
      className="dshkmt-dock-panel"
      role="dialog"
      aria-label={t('entry.label')}
      style={position === undefined
        ? { visibility: 'hidden', left: 0, top: 0 }
        : { left: position.left, top: position.top }}>
      <div className="dshkmt-dock-panel-head">
        <span className="dshkmt-icon" aria-hidden="true"><IconGaugeOutlineRegular size={14} /></span>
        <span className="dshkmt-dock-panel-title">{t('entry.label')}</span>
        <div className="dshkmt-dock-panel-actions">
          <button type="button" className="dshkmt-entry-action dshkmt-entry-refresh"
            title={t('refresh')}
            aria-label={t('refresh')}
            aria-busy={busy || undefined}
            onClick={() => { void refreshQuietly(); void dailyUsage.refresh() }}>
            <IconRefreshOutlineRegular size={12} />
          </button>
          <button type="button" className="dshkmt-dock-panel-settings"
            title={t('dock.openSettingsHint')}
            aria-label={t('dock.openSettings')}
            onClick={jumpToSettings}>
            <IconSettingsOutlineRegular size={12} />
            <span>{t('dock.openSettings')}</span>
          </button>
        </div>
      </div>
      {settingsFailed
        ? <p className="dshkmt-settings-note dshkmt-entry-error" role="status">{t('dock.openSettingsFailed')}</p>
        : null}
      <KmtAccountDetail view={view} snapshot={snapshot} fmt={fmt} t={t} dailyUsage={dailyUsage} />
    </div>,
    document.body,
  ) : null

  return (
    <span ref={rootRef} className="dshkmt-dock">
      <button type="button" className="dshkmt-dock-pill"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('dock.ariaLabel', { balance: value })}
        title={t('entry.label')}
        aria-busy={busy || undefined}
        onClick={toggle}>
        <span className="dshkmt-dock-icon" aria-hidden="true"><IconGaugeOutlineRegular size={12} /></span>
        <span className="dshkmt-dock-value">{value}</span>
      </button>
      {panel}
    </span>
  )
}
