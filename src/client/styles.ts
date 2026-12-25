/**
 * Plugin stylesheet as a plain CSS string, installed by `installStyles`.
 * All selectors are prefixed with `.dshkmt-` so nothing leaks outside the
 * plugin's own tree. Colors follow the shell's theme tokens where available,
 * otherwise currentColor / CSS variables.
 *
 * @module dsh-kmt-connect/client/styles
 */

/** Unique id stamped on the injected <style> element. */
export const STYLE_TAG_ID = 'dsh-kmt-connect'

export const PLUGIN_STYLES = `
.dshkmt-entry-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.6;
  cursor: pointer;
  border-radius: 4px;
}
.dshkmt-entry-action:hover:not(:disabled) { opacity: 1; }
.dshkmt-entry-refresh[aria-busy='true'] svg { animation: dshkmt-spin 0.9s linear infinite; }
@keyframes dshkmt-spin { to { transform: rotate(360deg); } }
.dshkmt-entry-rows {
  display: grid;
  grid-template-columns: 1fr;
  gap: 2px;
  width: 100%;
}
.dshkmt-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  line-height: 1.4;
}
.dshkmt-row-label { opacity: 0.6; }
.dshkmt-row-value { font-variant-numeric: tabular-nums; font-weight: 600; }
.dshkmt-row-strong { color: var(--dsh-color-accent, currentColor); }
.dshkmt-entry-note {
  width: 100%;
  font-size: 11px;
  line-height: 1.3;
  opacity: 0.7;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshkmt-entry-error { color: var(--dsh-color-danger, #e5484d); opacity: 1; }
/* Waiting for the browser login: informational, and allowed to wrap because the
 * sentence is longer than the numeric notes. */
.dshkmt-entry-waiting {
  color: var(--dsh-color-accent, currentColor);
  opacity: 0.9;
  white-space: normal;
}
/* ---------------------------------------------------------------------------
 * Composer-dock readout: one short pill under the input card, plus a portalled
 * panel carrying the full card. Kept visually quieter than the composer itself
 * so it reads as a status line rather than a second input row.
 * ------------------------------------------------------------------------ */
.dshkmt-dock { display: inline-flex; align-items: center; }
.dshkmt-dock-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: inherit;
  font-size: 11px;
  line-height: 1.6;
  opacity: 0.7;
  cursor: pointer;
  white-space: nowrap;
}
.dshkmt-dock-pill:hover { opacity: 1; background: color-mix(in srgb, currentColor 8%, transparent); }
.dshkmt-dock-pill:focus-visible {
  outline: 2px solid var(--dsh-color-accent, currentColor);
  outline-offset: 1px;
}
.dshkmt-dock-icon { display: inline-flex; opacity: 0.8; }
.dshkmt-dock-value { font-variant-numeric: tabular-nums; font-weight: 600; }
.dshkmt-dock-panel {
  position: fixed;
  z-index: 60;
  min-width: 300px;
  max-width: 360px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
  background: var(--dsh-color-surface, Canvas);
  color: var(--dsh-color-text, CanvasText);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.24);
}
.dshkmt-dock-panel-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  line-height: 1;
  opacity: 0.85;
}
.dshkmt-dock-panel-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshkmt-dock-panel-actions { flex: none; display: inline-flex; align-items: center; gap: 4px; }
.dshkmt-dock-panel-settings {
  appearance: none;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px 3px 6px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5686fe) 10%, transparent);
  color: var(--dsw-alias-brand-primary, #5686fe);
  font: inherit;
  font-size: 11px;
  line-height: 16px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color .12s ease, border-color .12s ease, color .12s ease;
}
.dshkmt-dock-panel-settings:hover {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5686fe) 18%, transparent);
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #5686fe) 34%, transparent);
}
.dshkmt-dock-panel-settings:active {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #5686fe) 26%, transparent);
}
.dshkmt-dock-panel-settings:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #5686fe);
  outline-offset: 1px;
}
.dshkmt-dock-panel-settings svg { flex: none; width: 12px; height: 12px; }
/* Account controls are confined to the plugin configuration card. */
.dshkmt-settings { padding: 18px; border: 1px solid var(--dsw-alias-border-l2, #5555); border-radius: 12px; color: inherit; }
.dshkmt-settings-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.dshkmt-settings h3 { margin: 0 0 6px; font-size: 15px; }
.dshkmt-settings p { margin: 6px 0; line-height: 1.6; font-size: 12px; opacity: .75; }
.dshkmt-status { border-radius: 999px; padding: 4px 10px; font-size: 12px; background: color-mix(in srgb, currentColor 8%, transparent); }
.dshkmt-status-ok { color: var(--dsw-alias-success-primary, #34a873); }
.dshkmt-settings-note { white-space: normal; overflow-wrap: anywhere; }
.dshkmt-settings-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
.dshkmt-settings-actions button { padding: 6px 12px; border: 1px solid var(--dsw-alias-border-l2, #5555); border-radius: 7px; background: transparent; color: inherit; cursor: pointer; font: inherit; font-size: 12px; }
.dshkmt-settings-actions button:hover:not(:disabled) { background: color-mix(in srgb, currentColor 8%, transparent); }
.dshkmt-settings-actions button:disabled { opacity: .4; cursor: default; }
.dshkmt-settings-actions .dshkmt-settings-danger { color: var(--dsh-color-danger, #e5484d); }
/* API-key panel: a checkbox per key plus a model tab. Rows are single-line so a
 * long masked value cannot push the enabled state out of view. */
.dshkmt-keys { margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--dsw-alias-border-l2, #5555); }
.dshkmt-keys-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.dshkmt-keys h4 { margin: 0; font-size: 13px; }
.dshkmt-keys-reload { padding: 4px 10px; border: 1px solid var(--dsw-alias-border-l2, #5555); border-radius: 6px; background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }
.dshkmt-keys-reload:hover:not(:disabled) { background: color-mix(in srgb, currentColor 8%, transparent); }
.dshkmt-keys-reload:disabled { opacity: .45; cursor: default; }
.dshkmt-tabs { display: flex; gap: 6px; margin: 12px 0 10px; }
.dshkmt-tab { padding: 5px 12px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: inherit; font: inherit; font-size: 12px; opacity: .65; cursor: pointer; }
.dshkmt-tab:hover { opacity: 1; }
.dshkmt-tab-active { opacity: 1; border-color: var(--dsw-alias-border-l2, #5555); background: color-mix(in srgb, currentColor 8%, transparent); }
.dshkmt-keylist, .dshkmt-modellist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.dshkmt-keyrow, .dshkmt-modelrow { display: grid; grid-template-columns: minmax(120px, 1fr) auto auto; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2, #5555); border-radius: 8px; }
.dshkmt-modelrow { grid-template-columns: minmax(120px, 1fr) auto; }
.dshkmt-keycheck { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
.dshkmt-keycheck input { margin: 0; cursor: inherit; }
.dshkmt-keycheck input:disabled { cursor: default; }
.dshkmt-keyname { font-size: 13px; }
.dshkmt-keyvalue, .dshkmt-modelrow code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; opacity: .8; white-space: nowrap; }
.dshkmt-keymeta { font-size: 11px; opacity: .6; white-space: nowrap; }
/* Account detail: the block the dock popover and this page share. */
.dshkmt-detail { margin: 12px 0 4px; }
.dshkmt-detail-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 8px;
}
.dshkmt-detail-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l2, #5555);
  border-radius: 8px;
}
.dshkmt-detail-label { font-size: 11px; opacity: .6; }
.dshkmt-detail-value { font-size: 14px; font-variant-numeric: tabular-nums; font-weight: 600; }
.dshkmt-detail-strong { color: var(--dsh-color-accent, currentColor); }
/* 30-day usage line chart: dual-axis spend (CNY) and tokens, compact enough for
 * the composer popover and legible on the settings page. */
.dshkmt-chart { margin-top: 12px; padding: 8px 10px 6px; border: 1px solid var(--dsw-alias-border-l2, #5555); border-radius: 8px; }
.dshkmt-chart-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
.dshkmt-chart-title { font-size: 11px; font-weight: 600; opacity: .85; }
.dshkmt-chart-legend { display: inline-flex; align-items: center; gap: 10px; font-size: 10px; opacity: .75; }
.dshkmt-chart-key { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.dshkmt-chart-key i { display: inline-block; width: 7px; height: 7px; border-radius: 2px; }
.dshkmt-chart-plot { position: relative; }
.dshkmt-chart-plot svg { display: block; width: 100%; height: auto; overflow: visible; }
.dshkmt-chart-plot rect:focus-visible { outline: 1px solid var(--dsh-color-accent, currentColor); }
.dshkmt-chart-tip {
  position: absolute;
  top: -2px;
  transform: translateX(-50%);
  padding: 3px 6px;
  border-radius: 5px;
  background: var(--dsh-color-surface-elevated, color-mix(in srgb, currentColor 10%, var(--dsh-color-surface, Canvas)));
  color: inherit;
  font-size: 10px;
  line-height: 1.3;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: 0 2px 8px rgba(0, 0, 0, .2);
}
.dshkmt-chart-note { margin: 10px 0 0; font-size: 11px; opacity: .65; }
.dshkmt-modelgroup { margin: 10px 0; }
.dshkmt-modelgroup-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 6px;
}
.dshkmt-modellist .dshkmt-modelrow { grid-template-columns: 1fr; }
.dshkmt-model-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.dshkmt-model-toolbar .dshkmt-settings-note { margin: 0; }
.dshkmt-model-toolbar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.dshkmt-modelcaps { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding-left: 22px; font-size: 11px; opacity: .78; }
.dshkmt-modelcap { white-space: nowrap; }
.dshkmt-modelcap-price { white-space: normal; flex-basis: 100%; }
.dshkmt-modelcap-error { flex-basis: 100%; color: var(--dsh-color-danger, #e5484d); opacity: .95; word-break: break-word; }
/* Per-turn cost metadata in the finalized assistant action row. Plain text,
 * matching the row's tertiary information size rather than a button/chip. */
.dshkmt-turn-cost {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  height: calc(28px + var(--dsh-content-font-delta, 0px));
  padding: 0 2px;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
  font-variant-numeric: tabular-nums;
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshkmt-turn-cost[data-turn-cost='unavailable'] { opacity: .72; }
`

/**
 * Inject the plugin stylesheet once.
 * @param doc - document to install into; injectable for tests.
 * @returns an idempotent disposer removing the injected element.
 */
export function installStyles(doc: Document = document): () => void {
  // `data-plugin-css` was REMOVED in DSH 0.2.2-rc.2 and does not appear anywhere
  // in a 0.3.0 installation (verified by scanning the whole app.asar). The
  // convention is now `data-plugin` (owning package id) plus `data-path` (the
  // stylesheet's path within that package).
  //
  // This matters in both directions:
  //  - the idempotence check must key on attributes that actually exist, or a
  //    second mount appends a duplicate <style> and the CSS is applied twice;
  //  - DSH's module system installs its own generated styles with that pair and
  //    only removes elements it recognises. A hand-injected tag carrying the
  //    retired attribute is no longer matched, so nothing but this disposer can
  //    clean it up.
  const selector = `style[data-plugin="${STYLE_TAG_ID}"]`
  if (doc.querySelector(selector) !== null) {
    return () => {}
  }
  const tag = doc.createElement('style')
  tag.dataset.plugin = STYLE_TAG_ID
  // A synthetic path: this plugin ships one stylesheet, so it never collides
  // with a module-generated entry, and the pair keeps the tag self-describing.
  tag.dataset.path = 'src/client/styles.ts'
  tag.textContent = PLUGIN_STYLES
  doc.head.appendChild(tag)
  let removed = false
  return () => {
    if (removed) return
    removed = true
    tag.remove()
  }
}
