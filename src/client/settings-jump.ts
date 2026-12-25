/**
 * Jump from the balance popover to this plugin's settings section.
 *
 * First choice is the settings shell's own store seat
 * (`slots.entries('sidebar.settings')[0].store.create().actions.openSection`).
 * On shells without that seat, fall back to opening the settings dialog and
 * clicking this plugin's labelled nav row.
 *
 * @module dsh-kmt-connect/client/settings-jump
 */

const SETTINGS_PANEL_SELECTOR = '[data-shortcut-modal="settings"]'
const TRIGGER_SELECTOR = 'button[aria-haspopup="dialog"][aria-expanded]'
const SETTINGS_SLOT = 'sidebar.settings'
const RETRY_DELAYS_MS = [0, 60, 70, 80, 90] as const

/** Options for opening the settings section (test seams included). */
export interface SettingsJumpOptions {
  readonly sectionId?: string
  readonly label: () => string
  readonly get: (name: string) => unknown
  readonly doc?: Document
  readonly schedule?: (run: () => void, ms: number) => void
  readonly onGiveUp?: () => void
}

interface SettingsActions {
  readonly openSection?: unknown
}

interface SettingsSeat {
  readonly create?: () => { readonly actions?: SettingsActions } | undefined
}

function defaultSchedule(run: () => void, ms: number): void {
  try {
    window.setTimeout(run, ms)
  } catch {
    run()
  }
}

function callGiveUp(options: SettingsJumpOptions): void {
  try {
    options.onGiveUp?.()
  } catch {
    // A fallback must not throw from a render click handler.
  }
}

function openThroughStoreSeat(options: SettingsJumpOptions, sectionId: string): boolean {
  let slots: unknown
  try {
    slots = options.get('slots')
  } catch {
    return false
  }
  if (typeof slots !== 'object' || slots === null) return false
  const entries = (slots as { entries?: unknown }).entries
  if (typeof entries !== 'function') return false
  let list: unknown
  try {
    list = (entries as (key: string) => unknown).call(slots, SETTINGS_SLOT)
  } catch {
    return false
  }
  if (!Array.isArray(list)) return false
  const seat = (list[0] as { readonly store?: unknown } | undefined)?.store
  if (typeof seat !== 'object' || seat === null) return false
  const handle = seat as SettingsSeat
  if (typeof handle.create !== 'function') return false
  try {
    const instance = handle.create()
    const openSection = instance?.actions?.openSection
    if (typeof openSection === 'function') {
      openSection(sectionId)
      return true
    }
  } catch {
    // Fall through to the DOM route.
  }
  return false
}

function findSectionRow(scope: ParentNode, label: string): HTMLButtonElement | undefined {
  const want = label.trim()
  if (want === '') return undefined
  return Array.from(scope.querySelectorAll<HTMLButtonElement>('button'))
    .find((button) => (button.textContent ?? '').trim() === want)
}

/**
 * Open the settings panel on this plugin's section.
 * @param options - label, service getter, document, scheduler, fallback.
 * @returns whether a route was attempted; false after the fallback ran.
 */
export function openSettingsSection(options: SettingsJumpOptions): boolean {
  const sectionId = options.sectionId ?? 'dsh-kmt-connect'
  if (openThroughStoreSeat(options, sectionId)) return true
  const schedule = options.schedule ?? defaultSchedule
  const doc = options.doc ?? (typeof document === 'undefined' ? undefined : document)
  if (doc === undefined) {
    callGiveUp(options)
    return false
  }
  try {
    if (doc.querySelector(SETTINGS_PANEL_SELECTOR) === null) {
      const collapsed = Array.from(doc.querySelectorAll<HTMLButtonElement>(TRIGGER_SELECTOR))
        .find((button) => button.getAttribute('aria-expanded') !== 'true')
      if (collapsed === undefined) {
        callGiveUp(options)
        return false
      }
      collapsed.click()
    }
    let clicked = false
    let remaining = RETRY_DELAYS_MS.length
    for (const delay of RETRY_DELAYS_MS) {
      schedule(() => {
        if (clicked) return
        remaining -= 1
        try {
          const row = findSectionRow(doc.querySelector(SETTINGS_PANEL_SELECTOR) ?? doc, options.label())
          if (row !== undefined) {
            clicked = true
            row.click()
            return
          }
        } catch {
          // Keep trying the remaining slots, then report the give-up path.
        }
        if (remaining === 0) callGiveUp(options)
      }, delay)
    }
    return true
  } catch {
    callGiveUp(options)
    return false
  }
}
