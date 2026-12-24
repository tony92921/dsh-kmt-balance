/**
 * The plugin's configuration page: account state, usage, and the key/model panel.
 *
 * The account half deliberately shows **the same numbers the composer dock's
 * popover shows**, through the same `useBalanceCard` loop and the same
 * `KmtAccountDetail` component. One page, one popover, one source of truth: a
 * user who opens either can compare them and never find a discrepancy.
 *
 * @module dsh-kmt-balance/client/components/KmtSettings
 */

import type { ReactNode } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { BalanceRemote } from '../../shared/balance-rpc'
import { ENTRY_NOTE_KEYS } from '../../shared/entry-view'
import { useBalanceCard } from '../useBalanceCard'
import { useDailyUsage } from '../useDailyUsage'
import { useOpenConsole } from '../useOpenConsole'
import { KmtAccountDetail } from './KmtAccountDetail'
import { KmtApiKeys } from './KmtApiKeys'
import type { DshKmtBalanceLocaleKey } from '../locales'

/** Business face injected into the configuration registration. */
export interface KmtSettingsFace { remote: BalanceRemote | undefined }

/** Props assembled by the `plugins.bundle.config` / `plugins.row.config` renderer. */
export type KmtSettingsProps =
  PropsRuntime<'plugins.bundle.config'>
  & PropsLocale<'dshKmtBalance'>
  & InjectFace<KmtSettingsFace>

/**
 * Render the configuration page.
 * @param props - slot-composed props plus the injected remote.
 * @returns the page, or a one-line summary for the row view.
 */
export function KmtSettings({ t, remote, view: pageView }: KmtSettingsProps): ReactNode {
  // Row summaries must not mount a polling loop.
  if (pageView === 'summary') return <span>{t('settings.description')}</span>
  return <KmtAccountSettings t={t} remote={remote} />
}

/**
 * The page body.
 * @param props - the translator and the injected remote.
 * @returns the account card and the key panel.
 */
function KmtAccountSettings({ t, remote }: PropsLocale<'dshKmtBalance'> & KmtSettingsFace): ReactNode {
  const { view, snapshot, busy, signingOut, fmt, refresh, refreshQuietly, signOut } = useBalanceCard(remote)
  const dailyUsage = useDailyUsage(remote, true)
  const openConsole = useOpenConsole(remote)
  const waiting = view.awaitingSince !== undefined
  // Five states, in the order a reader needs them: actively waiting for a
  // browser login beats "signed in", which beats "still checking".
  const status: DshKmtBalanceLocaleKey = waiting
    ? 'settings.waiting'
    : view.sessionValid
      ? 'settings.signedIn'
      : view.phase === 'loading'
        ? 'settings.checking'
        : view.note === 'state.error'
          ? 'settings.unknown'
          : 'settings.signedOut'
  const note = view.note === undefined
    ? undefined
    : (ENTRY_NOTE_KEYS as readonly string[]).includes(view.note)
      ? t(view.note as DshKmtBalanceLocaleKey)
      : view.note

  return (
    <section className="dshkmt-settings" aria-label={t('settings.title')}>
      <header className="dshkmt-settings-head">
        <div>
          <h3>{t('settings.title')}</h3>
          <p>{t('settings.description')}</p>
        </div>
        <span role="status" className={`dshkmt-status${view.sessionValid ? ' dshkmt-status-ok' : ''}`}>{t(status)}</span>
      </header>

      {note === undefined ? null : <p className="dshkmt-settings-note" role="status">{note}</p>}

      {/* The same block the dock popover renders. */}
      <KmtAccountDetail view={view} snapshot={snapshot} fmt={fmt} t={t} dailyUsage={dailyUsage} />

      <div className="dshkmt-settings-actions">
        <button type="button" disabled={remote === undefined || busy || signingOut}
          onClick={() => { void (view.sessionValid ? refreshQuietly() : refresh()); void dailyUsage.refresh() }}>
          {t(view.sessionValid ? 'settings.check' : 'settings.login')}
        </button>
        <button type="button" disabled={remote === undefined || signingOut}
          onClick={() => { void openConsole() }}>{t('entry.openConsole')}</button>
        <button type="button" className="dshkmt-settings-danger" disabled={!view.sessionValid || busy || signingOut}
          aria-busy={signingOut || undefined} onClick={() => { void signOut() }}>{t('logout')}</button>
      </div>

      <KmtApiKeys remote={remote} t={t} />
    </section>
  )
}
