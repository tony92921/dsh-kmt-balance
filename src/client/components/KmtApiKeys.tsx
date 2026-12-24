/**
 * API-key and model panel on the plugin's configuration page.
 *
 * Two tabs:
 *
 *  - **Keys** — every key the account holds with a checkbox that decides whether
 *    DSH may use it;
 *  - **Models** — every model the enabled keys can serve, each with its own
 *    checkbox. A tick is written into `llm-pi-ai`'s provider config, which is
 *    what actually decides what the model picker offers.
 *
 * ## Why the browser never sees a secret
 *
 * The Host returns a masked preview (four literal characters, ten stars, four
 * literal characters) and moves the real value into the credentials store on its
 * own side. There is nothing here to leak, so there is nothing here to hide.
 *
 * @module dsh-kmt-balance/client/components/KmtApiKeys
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { ApiKeyView, BalanceRemote, ModelCapabilityView, ModelPriceView } from '../../shared/balance-rpc'
import type { DshKmtBalanceLocaleKey } from '../locales'
import { publishModelPrices } from '../model-price-cache'

/** The typed translator this plugin's namespace provides. */
type Translate = (key: DshKmtBalanceLocaleKey, vars?: Record<string, unknown>) => string

/** One tab of the panel. */
type Tab = 'keys' | 'models'

/** What the panel knows about the account. */
interface PanelState {
  keys: ApiKeyView[]
  loading: boolean
  error: string | undefined
  /** A write is in flight; every control is disabled while it is. */
  busy: boolean
}

/** Display CNY for a raw quota amount, matching the console (500000 per CNY, ×6.9). */
function cny(units: number): string {
  if (!Number.isFinite(units)) return '—'
  return `¥${(units / 500000 * 6.9).toFixed(2)}`
}

/** The station's status code: 1 enabled, 2 disabled/expired. */
function statusLabel(key: ApiKeyView): string {
  return key.status === 1 ? 'enabled' : 'disabled'
}

/**
 * Which route a key belongs to, mirroring the Host's own table.
 *
 * Duplicated rather than fetched: the grouping is presentation, and a wrong
 * answer here only mislabels a group, while a round trip would delay the panel.
 *
 * @param key - the key's name and the models the station reports.
 * @returns the route's ref, or undefined when no route serves this key.
 */
function refOf(key: ApiKeyView): string | undefined {
  const name = key.name.trim().toLowerCase()
  if (name === 'qianwen') return 'KUAIMITU_QIANWEN_API_KEY'
  if (name === 'dsh-all') return 'KUAIMITU_API_KEY'
  if (key.models.includes('qwen3.8-flash')) return 'KUAIMITU_QIANWEN_API_KEY'
  const main = ['gpt-5.6-sol', 'gpt-6-astra', 'gpt-6.1-sol', 'deepseek-v4-pro', 'deepseek-v4.1-flash', 'glm-5.3-flash']
  return main.some((model) => key.models.includes(model)) ? 'KUAIMITU_API_KEY' : undefined
}

/**
 * Render the key + model panel.
 * @param props - the injected remote plus locale strings.
 * @returns the panel.
 */
export function KmtApiKeys({ remote, t }: {
  remote: BalanceRemote | undefined
  t: Translate
}): ReactNode {
  const [tab, setTab] = useState<Tab>('keys')
  const [state, setState] = useState<PanelState>({ keys: [], loading: true, error: undefined, busy: false })
  /** Locally mirrored ticks, so a click flips the box before the Host answers. */
  const [ticks, setTicks] = useState<Record<string, string[]>>({})
  /** Last stored live-probe results, keyed by model id. */
  const [capabilities, setCapabilities] = useState<Record<string, ModelCapabilityView>>({})
  const [prices, setPrices] = useState<Record<string, ModelPriceView>>({})
  const [probing, setProbing] = useState(false)
  const [runTokens, setRunTokens] = useState<number | undefined>(undefined)

  const applyResult = useCallback((result: { ok?: boolean; keys?: ApiKeyView[]; ticks?: Record<string, string[]>; capabilities?: Record<string, ModelCapabilityView>; prices?: Record<string, ModelPriceView>; error?: string } | undefined): void => {
    if (result === undefined) {
      setState((prev) => ({ ...prev, loading: false, busy: false, error: t('keys.error.remote') }))
      return
    }
    if (result.capabilities !== undefined) setCapabilities(result.capabilities)
    if (result.prices !== undefined) {
      setPrices(result.prices)
      publishModelPrices(result.prices)
    }
    if (result.ok === false) {
      // Even a failed listing carries the saved ticks, so the boxes still show
      // the user's previous choice instead of all-checked.
      if (result.ticks !== undefined) setTicks(result.ticks)
      setState((prev) => ({ ...prev, loading: false, busy: false, error: result.error ?? t('keys.error.station') }))
      return
    }
    // Hydrate from the Host. Without this the panel starts from `{}`, where
    // `isTicked` reads `undefined` as "everything offered" — which is why an
    // uncheck from a previous visit silently came back ticked.
    setTicks(result.ticks ?? {})
    setState({ keys: result.keys ?? [], loading: false, error: undefined, busy: false })
  }, [t])

  /** Read the account's keys. */
  const reload = useCallback(async (): Promise<void> => {
    if (remote === undefined) return
    setState((prev) => ({ ...prev, loading: true, error: undefined }))
    try {
      const result = await remote.listApiKeys()
      applyResult(result.ok === false ? undefined : result.value)
    } catch {
      setState((prev) => ({ ...prev, loading: false, busy: false, error: t('keys.error.remote') }))
    }
  }, [applyResult, remote, t])

  useEffect(() => { void reload() }, [reload])

  const enabled = useMemo(() => state.keys.filter((key) => key.enabled), [state.keys])

  /** Models each enabled route offers, grouped by the key that serves it. */
  const groups = useMemo(() => {
    const byRef = new Map<string, { ref: string; label: string; models: string[] }>()
    for (const key of enabled) {
      const ref = refOf(key)
      if (ref === undefined || byRef.has(ref)) continue
      byRef.set(ref, {
        ref,
        label: key.name.trim() === '' ? `#${String(key.id)}` : key.name,
        models: [...new Set(key.models)].sort((a, b) => a.localeCompare(b)),
      })
    }
    return [...byRef.values()]
  }, [enabled])

  /** Whether a model is ticked; an unset route means "everything it offers". */
  const isTicked = useCallback((ref: string, model: string): boolean => {
    const chosen = ticks[ref]
    return chosen === undefined ? true : chosen.includes(model)
  }, [ticks])

  /** Persist a new tick map and write it into the provider config. */
  const applyTicks = useCallback(async (next: Record<string, string[]>): Promise<void> => {
    if (remote === undefined) return
    setTicks(next)
    setState((prev) => ({ ...prev, busy: true, error: undefined }))
    try {
      const applied = await remote.applyModelTicks(next)
      if (applied.ok === false || applied.value.ok === false) {
        // Surface the reason but keep the boxes as the user left them: a write
        // that failed does not mean the want was wrong.
        setState((prev) => ({
          ...prev,
          busy: false,
          error: applied.ok === false ? t('keys.error.remote') : (applied.value.error ?? t('keys.error.station')),
        }))
        return
      }
      // Trust the Host's echo: it normalises the map (drops blanks, de-dupes),
      // so mirroring its answer keeps the boxes equal to what was persisted.
      setTicks(applied.value.ticks ?? next)
      if (applied.value.capabilities !== undefined) setCapabilities(applied.value.capabilities)
      if (applied.value.prices !== undefined) {
        setPrices(applied.value.prices)
        publishModelPrices(applied.value.prices)
      }
      setState({ keys: applied.value.keys, loading: false, busy: false, error: undefined })
    } catch {
      setState((prev) => ({ ...prev, busy: false, error: t('keys.error.remote') }))
    }
  }, [remote, t])

  /** Flip one model's tick. */
  const toggleModel = useCallback((ref: string, model: string, next: boolean, offered: string[]): void => {
    const current = ticks[ref] ?? offered
    const merged = next ? [...new Set([...current, model])] : current.filter((id) => id !== model)
    void applyTicks({ ...ticks, [ref]: merged })
  }, [applyTicks, ticks])

  /**
   * Persist a new enabled set.
   *
   * The checkbox flips locally first so the tick follows the click, then the
   * Host's answer replaces the whole list — including the case where the station
   * no longer has that key, which would otherwise leave a phantom tick.
   */
  const toggleKey = useCallback(async (id: number, next: boolean): Promise<void> => {
    if (remote === undefined) return
    const optimistic = state.keys.map((key) => (key.id === id ? { ...key, enabled: next } : key))
    setState((prev) => ({ ...prev, keys: optimistic, busy: true, error: undefined }))
    const ids = optimistic.filter((key) => key.enabled).map((key) => key.id)
    try {
      const selected = await remote.selectApiKeys(ids)
      if (selected.ok === false || selected.value.ok === false) {
        applyResult(undefined)
        return
      }
      if (selected.value.prices !== undefined) {
        setPrices(selected.value.prices)
        publishModelPrices(selected.value.prices)
      }
      setState({ keys: selected.value.keys, loading: false, busy: false, error: undefined })
      // Pulling the values is separate from choosing them: the choice is already
      // saved, and a failed fetch must not undo it.
      if (next) {
        const synced = await remote.syncApiKeys()
        if (synced.ok !== false && synced.value.ok) {
          if (synced.value.capabilities !== undefined) setCapabilities(synced.value.capabilities)
          if (synced.value.prices !== undefined) {
            setPrices(synced.value.prices)
            publishModelPrices(synced.value.prices)
          }
          setState({ keys: synced.value.keys, loading: false, busy: false, error: undefined })
        }
      }
    } catch {
      setState((prev) => ({ ...prev, busy: false, error: t('keys.error.remote') }))
    }
  }, [applyResult, remote, state.keys, t])

  /** Run the tiny live capability probes for every ticked model. */
  const probeCapabilities = useCallback(async (): Promise<void> => {
    if (remote === undefined || probing) return
    setProbing(true)
    setRunTokens(undefined)
    setState((prev) => ({ ...prev, error: undefined }))
    try {
      const outcome = await remote.probeModelCapabilities()
      if (outcome.ok === false) {
        setState((prev) => ({ ...prev, error: t('keys.error.remote') }))
        return
      }
      if (outcome.value.capabilities !== undefined) setCapabilities(outcome.value.capabilities)
      if (outcome.value.prices !== undefined) {
        setPrices(outcome.value.prices)
        publishModelPrices(outcome.value.prices)
      }
      if (outcome.value.tokens !== undefined) setRunTokens(outcome.value.tokens)
      if (outcome.value.ok === false) {
        setState((prev) => ({ ...prev, error: outcome.value.error ?? t('keys.error.station') }))
      }
    } catch {
      setState((prev) => ({ ...prev, error: t('keys.error.remote') }))
    } finally {
      setProbing(false)
    }
  }, [probing, remote, t])

  if (remote === undefined) {
    return <p className="dshkmt-settings-note">{t('keys.error.remote')}</p>
  }

  const tabButton = (id: Tab, label: string): ReactNode => (
    <button
      type="button"
      className={`dshkmt-tab${tab === id ? ' dshkmt-tab-active' : ''}`}
      aria-selected={tab === id}
      role="tab"
      onClick={() => { setTab(id) }}>
      {label}
    </button>
  )

  return (
    <section className="dshkmt-keys" aria-label={t('keys.title')}>
      <div className="dshkmt-keys-head">
        <h4>{t('keys.title')}</h4>
        <button type="button" className="dshkmt-keys-reload" disabled={state.busy || state.loading}
          aria-busy={state.loading || undefined} onClick={() => { void reload() }}>
          {t('keys.reload')}
        </button>
      </div>
      <p className="dshkmt-settings-note">{t('keys.hint')}</p>

      <div className="dshkmt-tabs" role="tablist">
        {tabButton('keys', t('keys.tab.keys'))}
        {tabButton('models', t('keys.tab.models'))}
      </div>

      {state.error === undefined ? null : (
        <p className="dshkmt-settings-note dshkmt-entry-error" role="status">{state.error}</p>
      )}

      {state.loading ? (
        <p className="dshkmt-settings-note" role="status">{t('keys.loading')}</p>
      ) : state.error !== undefined ? (
        // A failed read is not an empty account. Saying "no keys" beside a
        // transport error is a claim we cannot support, so the list is omitted
        // and the error above stands alone.
        null
      ) : tab === 'keys' ? (
        state.keys.length === 0 ? (
          <p className="dshkmt-settings-note">{t('keys.empty')}</p>
        ) : (
          <ul className="dshkmt-keylist">
            {state.keys.map((key) => (
              <li key={key.id} className="dshkmt-keyrow">
                <label className="dshkmt-keycheck">
                  <input
                    type="checkbox"
                    checked={key.enabled}
                    disabled={state.busy || key.status !== 1}
                    onChange={(event) => { void toggleKey(key.id, event.target.checked) }} />
                  <span className="dshkmt-keyname">{key.name.trim() === '' ? `#${String(key.id)}` : key.name}</span>
                </label>
                <code className="dshkmt-keyvalue" title={t('keys.maskedHint')}>{key.masked}</code>
                <span className="dshkmt-keymeta">
                  {statusLabel(key)} · {key.unlimitedQuota
                    ? `${t('keys.used')} ${cny(key.usedQuota)}`
                    : `${cny(key.remainQuota)} ${t('keys.remain')}`} · {key.models.length} {t('keys.models')}
                </span>
              </li>
            ))}
          </ul>
        )
      ) : groups.length === 0 ? (
        <p className="dshkmt-settings-note">{t('keys.models.none')}</p>
      ) : (
        <>
          <div className="dshkmt-model-toolbar">
            <p className="dshkmt-settings-note">{t('keys.models.intro')}</p>
            <div className="dshkmt-model-toolbar-actions">
              <button
                type="button"
                className="dshkmt-keys-reload"
                disabled={state.busy || state.loading || probing}
                aria-busy={probing || undefined}
                onClick={() => { void probeCapabilities() }}>
                {probing ? t('keys.models.probing') : t('keys.models.refresh')}
              </button>
            </div>
          </div>
          <p className="dshkmt-settings-note">{t('keys.models.testHint')}</p>
          <p className="dshkmt-settings-note">{t('keys.models.priceHint')}</p>
          {runTokens === undefined ? null : (
            <p className="dshkmt-settings-note" role="status">{t('keys.models.runTokens', { tokens: String(runTokens) })}</p>
          )}
          {groups.map((group) => (
            <div key={group.ref} className="dshkmt-modelgroup">
              <div className="dshkmt-modelgroup-head">
                <span className="dshkmt-keyname">{group.label}</span>
                <code className="dshkmt-keyvalue">{group.ref}</code>
              </div>
              <ul className="dshkmt-modellist">
                {group.models.map((model) => (
                  <li key={model} className="dshkmt-modelrow">
                    <label className="dshkmt-keycheck">
                      <input
                        type="checkbox"
                        checked={isTicked(group.ref, model)}
                        disabled={state.busy || probing}
                        onChange={(event) => { toggleModel(group.ref, model, event.target.checked, group.models) }} />
                      <code>{model}</code>
                    </label>
                    {(() => {
                      const caps = capabilities[model]
                      const efforts = caps?.efforts === undefined
                        ? t('keys.models.untested')
                        : ['off', ...caps.efforts].join(' / ')
                      const image = caps?.image === true
                        ? t('keys.models.imageSupported')
                        : caps?.image === false
                          ? t('keys.models.imageUnsupported')
                          : t('keys.models.untested')
                      return (
                        <div className="dshkmt-modelcaps" aria-live="polite">
                          <span className="dshkmt-modelcap">{t('keys.models.capsEfforts', { value: efforts })}</span>
                          <span className="dshkmt-modelcap">{t('keys.models.capsImage', { value: image })}</span>
                          {caps?.tokens === undefined ? null : (
                            <span className="dshkmt-modelcap">{t('keys.models.capsTokens', { tokens: String(caps.tokens) })}</span>
                          )}
                          {(() => {
                            const price = prices[model]
                            const value = price?.summary !== undefined && price.summary !== ''
                              ? price.summary
                              : price?.error ?? t('keys.models.priceNotRefreshed')
                            return (
                              <span className="dshkmt-modelcap dshkmt-modelcap-price">
                                {t('keys.models.capsPrice', { value })}
                              </span>
                            )
                          })()}
                          {caps?.error === undefined ? null : (
                            <span className="dshkmt-modelcap-error">{caps.error}</span>
                          )}
                        </div>
                      )
                    })()}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="dshkmt-settings-note">{t('keys.models.writeHint')}</p>
        </>
      )}
    </section>
  )
}
