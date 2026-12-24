window.__ModuleLoader__.load({
	id: "dsh-kmt-balance",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		let react_dom = require("react-dom");
		let _deepseek_ai_dsh_client_ui_primitives_client = require("@deepseek-ai/dsh-client-ui-primitives/client");
		// src/shared/balance-rpc.ts
		/** Cordis service key owning the method. */
		const BALANCE_SERVICE = "dshKmtBalance";
		/** Wire namespace for the Remote method. */
		const BALANCE_NAMESPACE = "dshKmtBalance";
		/**
		* A hand-written codec that satisfies BOTH validators on the parameter path.
		*
		* Two independent gates check a parameter, and a codec must clear both:
		*
		*  1. the Client bundle's `requireStrictInputs` — `codec.mode === 'strict'`;
		*  2. the Host registry's `validateCodec` — a **non-empty `typeSymbol`**, plus a
		*     `create()` factory returning something with `parse()`.
		*
		* Missing the second is what produced `web boot: 1 entry did not activate /
		* dsh-kmt-balance: failed`: the bundle mounted, the Host refused the
		* registration, and the entry aborted. The `typeSymbol` is a string brand, so a
		* codec written by hand can declare one; the gateway only compares it against a
		* provider for `lookup`/`context` parameters, which this plugin never declares.
		*
		* `parse` runs per call, so a malformed list is refused at the boundary instead
		* of reaching the Host's network code.
		*
		* @param typeSymbol - stable brand for this wire type.
		* @param parse - validates one wire value and returns it narrowed.
		* @returns a codec accepted by the client mount and the Host registry.
		*/
		function strictCodec(typeSymbol, parse) {
			return {
				mode: "strict",
				typeSymbol,
				create: () => ({ parse })
			};
		}
		/** Accept a list of finite, non-negative integers (station key ids). */
		function parseKeyIds(value) {
			if (!Array.isArray(value)) throw new TypeError("expected an array of key ids");
			return value.map((entry) => {
				if (typeof entry !== "number" || !Number.isInteger(entry) || entry < 0) throw new TypeError("each key id must be a non-negative integer");
				return entry;
			});
		}
		/**
		* Accept a `route-ref -> model ids` map.
		*
		* A tick is only ever a model id: the ref must look like an environment-style
		* name, and every listed id must be a non-empty string. Refusing anything else
		* here keeps a malformed map from reaching the config writer.
		*/
		function parseModelTicks(value) {
			if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError("expected a map of route refs to model ids");
			const ticks = {};
			for (const [ref, ids] of Object.entries(value)) {
				if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(ref)) throw new TypeError(`invalid route ref ${JSON.stringify(ref)}`);
				if (!Array.isArray(ids)) throw new TypeError(`model ticks for ${ref} must be an array`);
				ticks[ref] = ids.map((id) => {
					if (typeof id !== "string" || id === "") throw new TypeError("each model id must be a non-empty string");
					return id;
				});
			}
			return ticks;
		}
		const BALANCE_REMOTE = {
			package: "dsh-kmt-balance",
			descriptors: [
				{
					id: "dsh-kmt-balance#getBalance.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "getBalance",
					invocation: { kind: "direct" },
					parameters: [],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#refreshBalance.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "refreshBalance",
					invocation: { kind: "direct" },
					parameters: [],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#openConsole.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "openConsole",
					invocation: { kind: "direct" },
					parameters: [],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#logout.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "logout",
					invocation: { kind: "direct" },
					parameters: [],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#listApiKeys.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "listApiKeys",
					invocation: { kind: "direct" },
					parameters: [],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#getDailyUsage.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "getDailyUsage",
					invocation: { kind: "direct" },
					parameters: [],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#getModelPrices.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "getModelPrices",
					invocation: { kind: "direct" },
					parameters: [],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#getAuxiliaryUsage.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "getAuxiliaryUsage",
					invocation: { kind: "direct" },
					parameters: [],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#selectApiKeys.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "selectApiKeys",
					invocation: { kind: "direct" },
					parameters: [{
						name: "ids",
						wire: "ids",
						source: "json",
						codec: strictCodec("dsh-kmt-balance/ApiKeyIdList", parseKeyIds)
					}],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#syncApiKeys.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "syncApiKeys",
					invocation: { kind: "direct" },
					parameters: [],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#applyModelTicks.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "applyModelTicks",
					invocation: { kind: "direct" },
					parameters: [{
						name: "ticks",
						wire: "ticks",
						source: "json",
						codec: strictCodec("dsh-kmt-balance/ModelTicks", parseModelTicks)
					}],
					result: { mode: "src-json" }
				},
				{
					id: "dsh-kmt-balance#probeModelCapabilities.v1",
					service: BALANCE_SERVICE,
					namespace: BALANCE_NAMESPACE,
					method: "probeModelCapabilities",
					invocation: { kind: "direct" },
					parameters: [],
					result: { mode: "src-json" }
				}
			]
		};
		// src/shared/entry-view.ts
		/** How often the card re-checks while a browser login is pending. */
		const RECOVERY_POLL_MS = 2500;
		/**
		* Notes the card renders through `t()`. Anything else is shown verbatim, so a
		* raw host message can never be mistaken for a locale key.
		*/
		const ENTRY_NOTE_KEYS = [
			"state.error",
			"state.signedOut",
			"state.recovering",
			"state.recoveringTimeout"
		];
		/** Card state before the first fetch resolves. */
		const INITIAL_ENTRY_VIEW = {
			phase: "loading",
			note: void 0,
			sessionValid: false,
			awaitingSince: void 0
		};
		/**
		* Fold one Remote outcome into the card view.
		*
		* @param view - the current view.
		* @param outcome - the business outcome returned by the Remote call.
		* @param now - current `Date.now()`, injected so the wait is testable.
		* @returns the next view plus the snapshot to render.
		*/
		function reduceEntry(view, outcome, now) {
			if (outcome.ok) return {
				ok: true,
				snapshot: outcome.value,
				view: {
					phase: "ready",
					note: void 0,
					sessionValid: outcome.value.sessionValid,
					awaitingSince: void 0
				}
			};
			if (view.awaitingSince !== void 0 && now - view.awaitingSince >= 3e5) return {
				ok: false,
				snapshot: void 0,
				view: {
					phase: "error",
					note: "state.recoveringTimeout",
					sessionValid: false,
					awaitingSince: void 0
				}
			};
			if (outcome.recovering) return {
				ok: false,
				snapshot: void 0,
				view: {
					phase: "error",
					note: "state.recovering",
					sessionValid: false,
					awaitingSince: view.awaitingSince ?? now
				}
			};
			if (view.awaitingSince !== void 0) return {
				ok: false,
				snapshot: void 0,
				view: {
					phase: "error",
					note: "state.recoveringTimeout",
					sessionValid: outcome.sessionValid,
					awaitingSince: void 0
				}
			};
			return {
				ok: false,
				snapshot: void 0,
				view: {
					phase: "error",
					note: outcome.error,
					sessionValid: outcome.sessionValid,
					awaitingSince: void 0
				}
			};
		}
		// src/client/useDailyUsage.ts
		/**
		* Shared 30-day usage data loop for the composer popover and the settings page.
		*
		* Both seats show the same chart and share one module-level cache and one
		* in-flight request, so mounting the settings page while the popover is open
		* never doubles the ~11 upstream log pages. The RPC is only issued while a seat
		* that actually displays the chart is active (`enabled`), keeping the 60-second
		* balance poll free of log paging.
		*
		* @module dsh-kmt-balance/client/useDailyUsage
		*/
		/** How long the client trusts a successful daily-usage read without refetching. */
		const CLIENT_STALE_MS = 3e5;
		let cache;
		let busy = false;
		let error;
		let inflight;
		const listeners$2 = /* @__PURE__ */ new Set();
		function snapshot() {
			return {
				days: cache?.days,
				busy,
				error
			};
		}
		function publish() {
			for (const listener of listeners$2) listener();
		}
		/** Drop the cached chart (e.g. after sign-out or an explicit balance refresh). */
		function invalidateDailyUsage() {
			cache = void 0;
			error = void 0;
			publish();
		}
		async function load(remote, force) {
			if (remote === void 0) return;
			if (!force && cache !== void 0 && Date.now() - cache.at < CLIENT_STALE_MS) return;
			if (inflight !== void 0) return inflight;
			busy = true;
			error = void 0;
			publish();
			inflight = (async () => {
				try {
					const result = await remote.getDailyUsage();
					if (result.ok === false) {
						error = "chart.error";
						cache = void 0;
					} else if (result.value.ok === false) {
						error = "chart.error";
						cache = void 0;
					} else {
						cache = {
							at: Date.now(),
							days: result.value.days
						};
						error = void 0;
					}
				} catch {
					error = "chart.error";
					cache = void 0;
				} finally {
					busy = false;
					inflight = void 0;
					publish();
				}
			})();
			return inflight;
		}
		/**
		* Subscribe a seat to the shared 30-day usage cache and fetch when active.
		* @param remote - the injected Remote face, or undefined before mount.
		* @param enabled - whether this seat currently displays the chart.
		* @returns the current days, loading flag, error key and a manual refresh action.
		*/
		function useDailyUsage(remote, enabled) {
			const [state, setState] = (0, react.useState)(snapshot);
			(0, react.useEffect)(() => {
				const receive = () => {
					setState(snapshot());
				};
				listeners$2.add(receive);
				receive();
				return () => {
					listeners$2.delete(receive);
				};
			}, []);
			(0, react.useEffect)(() => {
				if (!enabled) return;
				load(remote, false);
			}, [remote, enabled]);
			const refresh = (0, react.useCallback)(async () => {
				await load(remote, true);
			}, [remote]);
			return {
				...state,
				refresh
			};
		}
		// src/client/useBalanceCard.ts
		/**
		* The balance data loop, shared by both seats of this plugin: the plugin
		* settings page and the composer-dock readout.
		*
		* Both seats must show the same numbers from the same session, so the fetching,
		* recovery polling, 60-second timer and sign-out live here once. A seat only
		* decides how to draw the result.
		*
		* The Kuaimitu session never reaches the browser: `remote` is the only door and
		* the Host owns the token. This hook therefore only folds Host outcomes into a
		* view, exactly as the original single-seat component did.
		*
		* @module dsh-kmt-balance/client/useBalanceCard
		*/
		const AUTO_REFRESH_MS = 6e4;
		const accountListeners = /* @__PURE__ */ new Set();
		let accountRevision = 0;
		function publishAccount(outcome) {
			for (const listener of accountListeners) listener(outcome);
		}
		/**
		* Run the balance loop for one mounted seat.
		*
		* Every instance owns its own poll and timer. Two seats mounted at once (the
		* settings page and the composer pill) therefore keep independent 60-second
		* timers, which is intentional: either may be unmounted at any time and the
		* other must not inherit a dangling interval. The Host owns the session. Account outcomes are shared between mounted
		* views so a login or logout on the settings page updates the composer.
		*
		* @param remote - the injected Remote face, or undefined before the mount
		*   registry has bound the namespace.
		* @returns state and actions for one seat.
		*/
		function useBalanceCard(remote) {
			const [view, setView] = (0, react.useState)(INITIAL_ENTRY_VIEW);
			const [snapshot, setSnapshot] = (0, react.useState)(void 0);
			const [busy, setBusy] = (0, react.useState)(false);
			const [signingOut, setSigningOut] = (0, react.useState)(false);
			const [armed, setArmed] = (0, react.useState)(false);
			const busyRef = (0, react.useRef)(false);
			const signOutRef = (0, react.useRef)(false);
			const viewRef = (0, react.useRef)(INITIAL_ENTRY_VIEW);
			/** Publish a view to React and to the ref the async paths read. */
			const commitView = (0, react.useCallback)((next) => {
				viewRef.current = next;
				setView(next);
			}, []);
			/** Fold one business outcome into the card view. */
			const applyOutcome = (0, react.useCallback)((outcome, now) => {
				const transition = reduceEntry(viewRef.current, outcome, now);
				commitView(transition.view);
				setSnapshot(transition.ok ? transition.snapshot : void 0);
				return transition.ok;
			}, [commitView]);
			const run = (0, react.useCallback)(async (mode) => {
				if (busyRef.current || remote === void 0) return false;
				busyRef.current = true;
				const revision = accountRevision;
				setBusy(true);
				if (mode !== "poll") commitView({
					...viewRef.current,
					phase: "loading"
				});
				try {
					const result = mode === "manual" ? await remote.refreshBalance() : await remote.getBalance();
					const outcome = result.ok === false ? {
						ok: false,
						error: "state.error",
						sessionValid: false,
						recovering: false
					} : result.value;
					if (revision !== accountRevision) return false;
					const ok = applyOutcome(outcome, Date.now());
					publishAccount(outcome);
					if (ok) setArmed(true);
					return ok;
				} catch {
					if (revision !== accountRevision) return false;
					return applyOutcome({
						ok: false,
						error: "state.error",
						sessionValid: false,
						recovering: false
					}, Date.now());
				} finally {
					busyRef.current = false;
					setBusy(false);
				}
			}, [
				applyOutcome,
				commitView,
				remote
			]);
			const refresh = (0, react.useCallback)(async () => {
				const ok = await run("manual");
				if (!ok) setArmed(false);
				return ok;
			}, [run]);
			const refreshQuietly = (0, react.useCallback)(async () => {
				await run("quiet");
			}, [run]);
			const signOut = (0, react.useCallback)(async () => {
				if (remote === void 0 || signOutRef.current) return;
				signOutRef.current = true;
				setSigningOut(true);
				try {
					if ((await remote.logout()).ok === false) {
						commitView({
							phase: "error",
							note: "state.error",
							sessionValid: false,
							awaitingSince: void 0
						});
						return;
					}
					accountRevision++;
					publishAccount({
						ok: false,
						error: "state.signedOut",
						sessionValid: false,
						recovering: false
					});
					invalidateDailyUsage();
					setSnapshot(void 0);
					setArmed(false);
					commitView({
						phase: "error",
						note: "state.signedOut",
						sessionValid: false,
						awaitingSince: void 0
					});
				} catch {
					commitView({
						phase: "error",
						note: "state.error",
						sessionValid: false,
						awaitingSince: void 0
					});
				} finally {
					signOutRef.current = false;
					setSigningOut(false);
				}
			}, [commitView, remote]);
			(0, react.useEffect)(() => {
				if (remote === void 0) return;
				const receive = (outcome) => {
					setArmed(applyOutcome(outcome, Date.now()));
				};
				accountListeners.add(receive);
				return () => {
					accountListeners.delete(receive);
				};
			}, [remote, applyOutcome]);
			(0, react.useEffect)(() => {
				run("quiet");
			}, [run]);
			(0, react.useEffect)(() => {
				if (remote === void 0 || view.awaitingSince === void 0) return;
				const timer = window.setInterval(() => {
					run("poll");
				}, RECOVERY_POLL_MS);
				return () => window.clearInterval(timer);
			}, [
				remote,
				view.awaitingSince,
				run
			]);
			(0, react.useEffect)(() => {
				if (!armed || remote === void 0) return;
				const timer = window.setInterval(() => {
					run("quiet");
				}, AUTO_REFRESH_MS);
				return () => window.clearInterval(timer);
			}, [
				armed,
				remote,
				run
			]);
			return {
				view,
				snapshot,
				busy,
				signingOut,
				fmt: (0, react.useCallback)((value) => value === void 0 ? "—" : `¥${value.toFixed(2)}`, []),
				refresh,
				refreshQuietly,
				signOut
			};
		}
		// src/client/useOpenConsole.ts
		/**
		* Open the Kuaimitu console, shared by both seats.
		*
		* A browser that refuses to launch is never worth replacing numbers with an
		* error card, so the failure is swallowed and the refresh button stays the
		* retry path — the same policy the sidebar card always had.
		*
		* @module dsh-kmt-balance/client/useOpenConsole
		*/
		/**
		* Bind the console-opening action to one Remote face.
		* @param remote - the injected Remote face, or undefined before binding.
		* @returns a zero-argument callback that asks the Host to open the console.
		*/
		function useOpenConsole(remote) {
			return (0, react.useCallback)(async () => {
				if (remote === void 0) return;
				try {
					await remote.openConsole();
				} catch {}
			}, [remote]);
		}
		// src/client/components/KmtUsageChart.tsx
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
		const W = 280;
		const H = 112;
		const LEFT = 32;
		const TOP = 10;
		const PLOT_W = 210;
		const PLOT_H = 80;
		const SPEND_COLOR = "var(--dsh-color-accent, #5686fe)";
		const TOKEN_COLOR = "#e5a13b";
		/** Round an axis maximum up to a readable 1/2/5 × 10^n step. */
		function niceMax(value) {
			if (value <= 0) return 1;
			const pow = 10 ** Math.floor(Math.log10(value));
			const mantissa = value / pow;
			return (mantissa <= 1 ? 1 : mantissa <= 2 ? 2 : mantissa <= 5 ? 5 : 10) * pow;
		}
		/** Short axis label for large token counts. */
		function compactTokens(value) {
			if (value >= 1e6) return `${Number((value / 1e6).toFixed(1))}M`;
			if (value >= 1e3) return `${Math.round(value / 1e3)}K`;
			return String(Math.round(value));
		}
		function shortDate(date) {
			return date.slice(5);
		}
		/** Build an SVG polyline `points` string for one series. */
		function pointsOf(days, pick, max) {
			const step = days.length > 1 ? PLOT_W / (days.length - 1) : 0;
			return days.map((day, i) => {
				const x = LEFT + i * step;
				const y = 90 - Math.min(1, Math.max(0, pick(day) / max)) * PLOT_H;
				return `${x.toFixed(1)},${y.toFixed(1)}`;
			}).join(" ");
		}
		/**
		* Render the 30-day trend chart, or a one-line note when there is no data.
		* @param props - the daily points plus the translator.
		* @returns the chart block, or a status note.
		*/
		function KmtUsageChart({ days, t }) {
			const [active, setActive] = (0, react.useState)(void 0);
			if (days.length === 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				className: "dshkmt-settings-note dshkmt-chart-note",
				children: t("chart.empty")
			});
			const maxCny = niceMax(Math.max(...days.map((d) => d.cny), 0));
			const maxTokens = niceMax(Math.max(...days.map((d) => d.tokens), 0));
			const spendPoints = pointsOf(days, (d) => d.cny, maxCny);
			const tokenPoints = pointsOf(days, (d) => d.tokens, maxTokens);
			const step = days.length > 1 ? PLOT_W / (days.length - 1) : 0;
			const hasUsage = days.some((d) => d.cny > 0 || d.tokens > 0);
			const selected = active === void 0 ? void 0 : days[active];
			const tipLeft = active === void 0 ? 0 : Math.min(76, Math.max(24, (LEFT + active * step) / W * 100));
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dshkmt-chart",
				onMouseLeave: () => setActive(void 0),
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dshkmt-chart-head",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dshkmt-chart-title",
						children: t("chart.title")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
						className: "dshkmt-chart-legend",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "dshkmt-chart-key",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("i", { style: { background: SPEND_COLOR } }), t("chart.spend")]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "dshkmt-chart-key",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("i", { style: { background: TOKEN_COLOR } }), t("chart.tokens")]
						})]
					})]
				}), hasUsage ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "dshkmt-chart-plot",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
						viewBox: `0 0 ${W} ${H}`,
						role: "img",
						"aria-label": t("chart.title"),
						preserveAspectRatio: "none",
						children: [
							[
								0,
								.5,
								1
							].map((ratio) => {
								const y = TOP + PLOT_H * (1 - ratio);
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("g", { children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("line", {
										x1: LEFT,
										y1: y,
										x2: 242,
										y2: y,
										stroke: "currentColor",
										strokeOpacity: "0.12",
										strokeWidth: "0.7"
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("text", {
										x: 28,
										y: y + 3,
										textAnchor: "end",
										fontSize: "7.5",
										fill: "currentColor",
										fillOpacity: "0.55",
										children: (maxCny * ratio).toFixed(maxCny < 10 ? 1 : 0)
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("text", {
										x: 246,
										y: y + 3,
										textAnchor: "start",
										fontSize: "7.5",
										fill: "currentColor",
										fillOpacity: "0.55",
										children: compactTokens(maxTokens * ratio)
									})
								] }, ratio);
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("polyline", {
								points: tokenPoints,
								fill: "none",
								stroke: TOKEN_COLOR,
								strokeWidth: "1.5",
								strokeLinejoin: "round",
								strokeLinecap: "round"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("polyline", {
								points: spendPoints,
								fill: "none",
								stroke: SPEND_COLOR,
								strokeWidth: "1.8",
								strokeLinejoin: "round",
								strokeLinecap: "round"
							}),
							active !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("line", {
								x1: LEFT + active * step,
								y1: TOP,
								x2: LEFT + active * step,
								y2: 90,
								stroke: "currentColor",
								strokeOpacity: "0.3",
								strokeWidth: "0.8"
							}) : null,
							[
								0,
								Math.floor((days.length - 1) / 2),
								days.length - 1
							].map((i) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("text", {
								x: LEFT + i * step,
								y: 107,
								textAnchor: i === 0 ? "start" : i === days.length - 1 ? "end" : "middle",
								fontSize: "7.5",
								fill: "currentColor",
								fillOpacity: "0.55",
								children: shortDate(days[i]?.date ?? "")
							}, i)),
							days.map((day, i) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
								x: LEFT + i * step - step / 2,
								y: TOP,
								width: Math.max(step, 2),
								height: PLOT_H,
								fill: "transparent",
								tabIndex: 0,
								"aria-label": t("chart.tooltip", {
									date: day.date,
									cny: day.cny.toFixed(2),
									tokens: day.tokens,
									requests: day.requests
								}),
								onMouseEnter: () => setActive(i),
								onFocus: () => setActive(i)
							}, day.date))
						]
					}), selected === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dshkmt-chart-tip",
						style: { left: `${tipLeft}%` },
						children: t("chart.tooltip", {
							date: selected.date,
							cny: selected.cny.toFixed(2),
							tokens: selected.tokens,
							requests: selected.requests
						})
					})]
				}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: "dshkmt-settings-note dshkmt-chart-note",
					children: t("chart.empty")
				})]
			});
		}
		// src/client/components/KmtAccountDetail.tsx
		/**
		* Render the usage rows.
		*
		* Rows are omitted rather than shown as em dashes before the first read: an
		* empty grid reads as "zero", which is a different claim from "not known yet".
		*
		* @param props - the snapshot plus the translator.
		* @returns the rows, or a status note when nothing is known yet.
		*/
		function KmtAccountDetail({ view, snapshot, fmt, t, dailyUsage }) {
			if (snapshot === void 0) {
				const key = view.phase === "loading" ? "state.loading" : view.note === "state.recovering" ? "state.recovering" : "state.error";
				return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
					className: "dshkmt-settings-note",
					role: "status",
					children: t(key)
				});
			}
			const rows = [
				{
					key: "detail.balance",
					value: fmt(snapshot.balanceCny),
					strong: true
				},
				{
					key: "detail.used",
					value: fmt(snapshot.usedCny)
				},
				{
					key: "detail.today",
					value: fmt(snapshot.todayUsedCny)
				},
				{
					key: "detail.requests",
					value: snapshot.todayRequestCount === void 0 ? "—" : String(snapshot.todayRequestCount)
				}
			];
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dshkmt-detail",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dshkmt-detail-grid",
						children: rows.map((row) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dshkmt-detail-cell",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dshkmt-detail-label",
								children: t(row.key)
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: `dshkmt-detail-value${row.strong === true ? " dshkmt-detail-strong" : ""}`,
								children: row.value
							})]
						}, row.key))
					}),
					dailyUsage?.days === void 0 && dailyUsage?.busy === true ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshkmt-settings-note dshkmt-chart-note",
						children: t("chart.loading")
					}) : null,
					dailyUsage?.error !== void 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshkmt-settings-note dshkmt-chart-note",
						children: t("chart.error")
					}) : null,
					dailyUsage?.days === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(KmtUsageChart, {
						days: dailyUsage.days,
						t
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshkmt-settings-note",
						children: t("detail.updated", { time: new Date(snapshot.fetchedAt).toLocaleTimeString() })
					})
				]
			});
		}
		// src/client/model-price-cache.ts
		let remote$1;
		let prices;
		let loading$1;
		let lastAttemptAt$1 = 0;
		let version$1 = 0;
		let retryTimer;
		let retryCount = 0;
		const listeners$1 = /* @__PURE__ */ new Set();
		function emit$1() {
			for (const listener of [...listeners$1]) listener();
		}
		/** Observable source consumed through slot injection as `useModelPrices`. */
		const modelPriceSource = {
			getSnapshot() {
				return prices;
			},
			subscribe(listener) {
				listeners$1.add(listener);
				return () => {
					listeners$1.delete(listener);
				};
			}
		};
		/**
		* Replace the page's price map (e.g. from a settings listing response).
		* @param next - model id -> price view from the Host.
		*/
		function publishModelPrices(next) {
			version$1 += 1;
			prices = next;
			emit$1();
		}
		/**
		* Read the Host's persisted prices once at activation.
		* @param nextRemote - mounted balance Remote, or undefined when unavailable.
		*/
		function initModelPriceCache(nextRemote) {
			remote$1 = nextRemote;
			retryCount = 0;
			if (retryTimer !== void 0) {
				clearTimeout(retryTimer);
				retryTimer = void 0;
			}
			ensureModelPrices();
		}
		/**
		* Empty means the Host has not produced prices yet. A legacy persisted
		* conditional price lacks `billingExpr`; it is still usable for display, but
		* turn costs need the refreshed catalog that carries the expression.
		*/
		function needsRefresh() {
			if (prices === void 0) return true;
			const views = Object.values(prices);
			if (views.length === 0) return true;
			return views.some((view) => (view.tiers?.length ?? 0) > 1 && view.billingExpr === void 0);
		}
		function scheduleRetry() {
			if (retryTimer !== void 0 || retryCount >= 6) return;
			retryCount += 1;
			retryTimer = setTimeout(() => {
				retryTimer = void 0;
				ensureModelPrices();
			}, 5200 * retryCount);
		}
		/**
		* Lazily fetch persisted prices when none are loaded, retrying an empty result
		* after a short gap so a boot-time race cannot leave chat costs permanently
		* blank. Concurrent callers share one request.
		*/
		async function ensureModelPrices() {
			if (remote$1 === void 0 || loading$1 !== void 0 || typeof remote$1.getModelPrices !== "function") return;
			if (!needsRefresh()) return;
			const now = Date.now();
			if (now - lastAttemptAt$1 < 5e3) return;
			lastAttemptAt$1 = now;
			const startedVersion = version$1;
			loading$1 = remote$1.getModelPrices().then((result) => {
				if (result.ok && result.value !== void 0 && version$1 === startedVersion) publishModelPrices(result.value);
			}).catch(() => {}).finally(() => {
				loading$1 = void 0;
				if (needsRefresh()) scheduleRetry();
			});
			await loading$1;
		}
		// src/client/components/KmtApiKeys.tsx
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
		/** Display CNY for a raw quota amount, matching the console (500000 per CNY, ×6.9). */
		function cny(units) {
			if (!Number.isFinite(units)) return "—";
			return `¥${(units / 5e5 * 6.9).toFixed(2)}`;
		}
		/** The station's status code: 1 enabled, 2 disabled/expired. */
		function statusLabel(key) {
			return key.status === 1 ? "enabled" : "disabled";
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
		function refOf(key) {
			const name = key.name.trim().toLowerCase();
			if (name === "qianwen") return "KUAIMITU_QIANWEN_API_KEY";
			if (name === "dsh-all") return "KUAIMITU_API_KEY";
			if (key.models.includes("qwen3.8-flash")) return "KUAIMITU_QIANWEN_API_KEY";
			return [
				"gpt-5.6-sol",
				"gpt-6-astra",
				"gpt-6.1-sol",
				"deepseek-v4-pro",
				"deepseek-v4.1-flash",
				"glm-5.3-flash"
			].some((model) => key.models.includes(model)) ? "KUAIMITU_API_KEY" : void 0;
		}
		/**
		* Render the key + model panel.
		* @param props - the injected remote plus locale strings.
		* @returns the panel.
		*/
		function KmtApiKeys({ remote, t }) {
			const [tab, setTab] = (0, react.useState)("keys");
			const [state, setState] = (0, react.useState)({
				keys: [],
				loading: true,
				error: void 0,
				busy: false
			});
			/** Locally mirrored ticks, so a click flips the box before the Host answers. */
			const [ticks, setTicks] = (0, react.useState)({});
			/** Last stored live-probe results, keyed by model id. */
			const [capabilities, setCapabilities] = (0, react.useState)({});
			const [prices, setPrices] = (0, react.useState)({});
			const [probing, setProbing] = (0, react.useState)(false);
			const [runTokens, setRunTokens] = (0, react.useState)(void 0);
			const applyResult = (0, react.useCallback)((result) => {
				if (result === void 0) {
					setState((prev) => ({
						...prev,
						loading: false,
						busy: false,
						error: t("keys.error.remote")
					}));
					return;
				}
				if (result.capabilities !== void 0) setCapabilities(result.capabilities);
				if (result.prices !== void 0) {
					setPrices(result.prices);
					publishModelPrices(result.prices);
				}
				if (result.ok === false) {
					if (result.ticks !== void 0) setTicks(result.ticks);
					setState((prev) => ({
						...prev,
						loading: false,
						busy: false,
						error: result.error ?? t("keys.error.station")
					}));
					return;
				}
				setTicks(result.ticks ?? {});
				setState({
					keys: result.keys ?? [],
					loading: false,
					error: void 0,
					busy: false
				});
			}, [t]);
			/** Read the account's keys. */
			const reload = (0, react.useCallback)(async () => {
				if (remote === void 0) return;
				setState((prev) => ({
					...prev,
					loading: true,
					error: void 0
				}));
				try {
					const result = await remote.listApiKeys();
					applyResult(result.ok === false ? void 0 : result.value);
				} catch {
					setState((prev) => ({
						...prev,
						loading: false,
						busy: false,
						error: t("keys.error.remote")
					}));
				}
			}, [
				applyResult,
				remote,
				t
			]);
			(0, react.useEffect)(() => {
				reload();
			}, [reload]);
			const enabled = (0, react.useMemo)(() => state.keys.filter((key) => key.enabled), [state.keys]);
			/** Models each enabled route offers, grouped by the key that serves it. */
			const groups = (0, react.useMemo)(() => {
				const byRef = /* @__PURE__ */ new Map();
				for (const key of enabled) {
					const ref = refOf(key);
					if (ref === void 0 || byRef.has(ref)) continue;
					byRef.set(ref, {
						ref,
						label: key.name.trim() === "" ? `#${String(key.id)}` : key.name,
						models: [...new Set(key.models)].sort((a, b) => a.localeCompare(b))
					});
				}
				return [...byRef.values()];
			}, [enabled]);
			/** Whether a model is ticked; an unset route means "everything it offers". */
			const isTicked = (0, react.useCallback)((ref, model) => {
				const chosen = ticks[ref];
				return chosen === void 0 ? true : chosen.includes(model);
			}, [ticks]);
			/** Persist a new tick map and write it into the provider config. */
			const applyTicks = (0, react.useCallback)(async (next) => {
				if (remote === void 0) return;
				setTicks(next);
				setState((prev) => ({
					...prev,
					busy: true,
					error: void 0
				}));
				try {
					const applied = await remote.applyModelTicks(next);
					if (applied.ok === false || applied.value.ok === false) {
						setState((prev) => ({
							...prev,
							busy: false,
							error: applied.ok === false ? t("keys.error.remote") : applied.value.error ?? t("keys.error.station")
						}));
						return;
					}
					setTicks(applied.value.ticks ?? next);
					if (applied.value.capabilities !== void 0) setCapabilities(applied.value.capabilities);
					if (applied.value.prices !== void 0) {
						setPrices(applied.value.prices);
						publishModelPrices(applied.value.prices);
					}
					setState({
						keys: applied.value.keys,
						loading: false,
						busy: false,
						error: void 0
					});
				} catch {
					setState((prev) => ({
						...prev,
						busy: false,
						error: t("keys.error.remote")
					}));
				}
			}, [remote, t]);
			/** Flip one model's tick. */
			const toggleModel = (0, react.useCallback)((ref, model, next, offered) => {
				const current = ticks[ref] ?? offered;
				const merged = next ? [.../* @__PURE__ */ new Set([...current, model])] : current.filter((id) => id !== model);
				applyTicks({
					...ticks,
					[ref]: merged
				});
			}, [applyTicks, ticks]);
			/**
			* Persist a new enabled set.
			*
			* The checkbox flips locally first so the tick follows the click, then the
			* Host's answer replaces the whole list — including the case where the station
			* no longer has that key, which would otherwise leave a phantom tick.
			*/
			const toggleKey = (0, react.useCallback)(async (id, next) => {
				if (remote === void 0) return;
				const optimistic = state.keys.map((key) => key.id === id ? {
					...key,
					enabled: next
				} : key);
				setState((prev) => ({
					...prev,
					keys: optimistic,
					busy: true,
					error: void 0
				}));
				const ids = optimistic.filter((key) => key.enabled).map((key) => key.id);
				try {
					const selected = await remote.selectApiKeys(ids);
					if (selected.ok === false || selected.value.ok === false) {
						applyResult(void 0);
						return;
					}
					if (selected.value.prices !== void 0) {
						setPrices(selected.value.prices);
						publishModelPrices(selected.value.prices);
					}
					setState({
						keys: selected.value.keys,
						loading: false,
						busy: false,
						error: void 0
					});
					if (next) {
						const synced = await remote.syncApiKeys();
						if (synced.ok !== false && synced.value.ok) {
							if (synced.value.capabilities !== void 0) setCapabilities(synced.value.capabilities);
							if (synced.value.prices !== void 0) {
								setPrices(synced.value.prices);
								publishModelPrices(synced.value.prices);
							}
							setState({
								keys: synced.value.keys,
								loading: false,
								busy: false,
								error: void 0
							});
						}
					}
				} catch {
					setState((prev) => ({
						...prev,
						busy: false,
						error: t("keys.error.remote")
					}));
				}
			}, [
				applyResult,
				remote,
				state.keys,
				t
			]);
			/** Run the tiny live capability probes for every ticked model. */
			const probeCapabilities = (0, react.useCallback)(async () => {
				if (remote === void 0 || probing) return;
				setProbing(true);
				setRunTokens(void 0);
				setState((prev) => ({
					...prev,
					error: void 0
				}));
				try {
					const outcome = await remote.probeModelCapabilities();
					if (outcome.ok === false) {
						setState((prev) => ({
							...prev,
							error: t("keys.error.remote")
						}));
						return;
					}
					if (outcome.value.capabilities !== void 0) setCapabilities(outcome.value.capabilities);
					if (outcome.value.prices !== void 0) {
						setPrices(outcome.value.prices);
						publishModelPrices(outcome.value.prices);
					}
					if (outcome.value.tokens !== void 0) setRunTokens(outcome.value.tokens);
					if (outcome.value.ok === false) setState((prev) => ({
						...prev,
						error: outcome.value.error ?? t("keys.error.station")
					}));
				} catch {
					setState((prev) => ({
						...prev,
						error: t("keys.error.remote")
					}));
				} finally {
					setProbing(false);
				}
			}, [
				probing,
				remote,
				t
			]);
			if (remote === void 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
				className: "dshkmt-settings-note",
				children: t("keys.error.remote")
			});
			const tabButton = (id, label) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				className: `dshkmt-tab${tab === id ? " dshkmt-tab-active" : ""}`,
				"aria-selected": tab === id,
				role: "tab",
				onClick: () => {
					setTab(id);
				},
				children: label
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: "dshkmt-keys",
				"aria-label": t("keys.title"),
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dshkmt-keys-head",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h4", { children: t("keys.title") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "dshkmt-keys-reload",
							disabled: state.busy || state.loading,
							"aria-busy": state.loading || void 0,
							onClick: () => {
								reload();
							},
							children: t("keys.reload")
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshkmt-settings-note",
						children: t("keys.hint")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dshkmt-tabs",
						role: "tablist",
						children: [tabButton("keys", t("keys.tab.keys")), tabButton("models", t("keys.tab.models"))]
					}),
					state.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshkmt-settings-note dshkmt-entry-error",
						role: "status",
						children: state.error
					}),
					state.loading ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshkmt-settings-note",
						role: "status",
						children: t("keys.loading")
					}) : state.error !== void 0 ? null : tab === "keys" ? state.keys.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshkmt-settings-note",
						children: t("keys.empty")
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
						className: "dshkmt-keylist",
						children: state.keys.map((key) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
							className: "dshkmt-keyrow",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: "dshkmt-keycheck",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										type: "checkbox",
										checked: key.enabled,
										disabled: state.busy || key.status !== 1,
										onChange: (event) => {
											toggleKey(key.id, event.target.checked);
										}
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "dshkmt-keyname",
										children: key.name.trim() === "" ? `#${String(key.id)}` : key.name
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", {
									className: "dshkmt-keyvalue",
									title: t("keys.maskedHint"),
									children: key.masked
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: "dshkmt-keymeta",
									children: [
										statusLabel(key),
										" · ",
										key.unlimitedQuota ? `${t("keys.used")} ${cny(key.usedQuota)}` : `${cny(key.remainQuota)} ${t("keys.remain")}`,
										" · ",
										key.models.length,
										" ",
										t("keys.models")
									]
								})
							]
						}, key.id))
					}) : groups.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshkmt-settings-note",
						children: t("keys.models.none")
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dshkmt-model-toolbar",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
								className: "dshkmt-settings-note",
								children: t("keys.models.intro")
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dshkmt-model-toolbar-actions",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "dshkmt-keys-reload",
									disabled: state.busy || state.loading || probing,
									"aria-busy": probing || void 0,
									onClick: () => {
										probeCapabilities();
									},
									children: probing ? t("keys.models.probing") : t("keys.models.refresh")
								})
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: "dshkmt-settings-note",
							children: t("keys.models.testHint")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: "dshkmt-settings-note",
							children: t("keys.models.priceHint")
						}),
						runTokens === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: "dshkmt-settings-note",
							role: "status",
							children: t("keys.models.runTokens", { tokens: String(runTokens) })
						}),
						groups.map((group) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dshkmt-modelgroup",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshkmt-modelgroup-head",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "dshkmt-keyname",
									children: group.label
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", {
									className: "dshkmt-keyvalue",
									children: group.ref
								})]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
								className: "dshkmt-modellist",
								children: group.models.map((model) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
									className: "dshkmt-modelrow",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
										className: "dshkmt-keycheck",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											type: "checkbox",
											checked: isTicked(group.ref, model),
											disabled: state.busy || probing,
											onChange: (event) => {
												toggleModel(group.ref, model, event.target.checked, group.models);
											}
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: model })]
									}), (() => {
										const caps = capabilities[model];
										const efforts = caps?.efforts === void 0 ? t("keys.models.untested") : ["off", ...caps.efforts].join(" / ");
										const image = caps?.image === true ? t("keys.models.imageSupported") : caps?.image === false ? t("keys.models.imageUnsupported") : t("keys.models.untested");
										return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
											className: "dshkmt-modelcaps",
											"aria-live": "polite",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dshkmt-modelcap",
													children: t("keys.models.capsEfforts", { value: efforts })
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dshkmt-modelcap",
													children: t("keys.models.capsImage", { value: image })
												}),
												caps?.tokens === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dshkmt-modelcap",
													children: t("keys.models.capsTokens", { tokens: String(caps.tokens) })
												}),
												(() => {
													const price = prices[model];
													const value = price?.summary !== void 0 && price.summary !== "" ? price.summary : price?.error ?? t("keys.models.priceNotRefreshed");
													return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
														className: "dshkmt-modelcap dshkmt-modelcap-price",
														children: t("keys.models.capsPrice", { value })
													});
												})(),
												caps?.error === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "dshkmt-modelcap-error",
													children: caps.error
												})
											]
										});
									})()]
								}, model))
							})]
						}, group.ref)),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
							className: "dshkmt-settings-note",
							children: t("keys.models.writeHint")
						})
					] })
				]
			});
		}
		// src/client/components/KmtSettings.tsx
		/**
		* Render the configuration page.
		* @param props - slot-composed props plus the injected remote.
		* @returns the page, or a one-line summary for the row view.
		*/
		function KmtSettings({ t, remote, view: pageView }) {
			if (pageView === "summary") return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("settings.description") });
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(KmtAccountSettings, {
				t,
				remote
			});
		}
		/**
		* The page body.
		* @param props - the translator and the injected remote.
		* @returns the account card and the key panel.
		*/
		function KmtAccountSettings({ t, remote }) {
			const { view, snapshot, busy, signingOut, fmt, refresh, refreshQuietly, signOut } = useBalanceCard(remote);
			const dailyUsage = useDailyUsage(remote, true);
			const openConsole = useOpenConsole(remote);
			const status = view.awaitingSince !== void 0 ? "settings.waiting" : view.sessionValid ? "settings.signedIn" : view.phase === "loading" ? "settings.checking" : view.note === "state.error" ? "settings.unknown" : "settings.signedOut";
			const note = view.note === void 0 ? void 0 : ENTRY_NOTE_KEYS.includes(view.note) ? t(view.note) : view.note;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: "dshkmt-settings",
				"aria-label": t("settings.title"),
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
						className: "dshkmt-settings-head",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: t("settings.title") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("settings.description") })] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							role: "status",
							className: `dshkmt-status${view.sessionValid ? " dshkmt-status-ok" : ""}`,
							children: t(status)
						})]
					}),
					note === void 0 ? null : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshkmt-settings-note",
						role: "status",
						children: note
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(KmtAccountDetail, {
						view,
						snapshot,
						fmt,
						t,
						dailyUsage
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dshkmt-settings-actions",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								disabled: remote === void 0 || busy || signingOut,
								onClick: () => {
									view.sessionValid ? refreshQuietly() : refresh();
									dailyUsage.refresh();
								},
								children: t(view.sessionValid ? "settings.check" : "settings.login")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								disabled: remote === void 0 || signingOut,
								onClick: () => {
									openConsole();
								},
								children: t("entry.openConsole")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "dshkmt-settings-danger",
								disabled: !view.sessionValid || busy || signingOut,
								"aria-busy": signingOut || void 0,
								onClick: () => {
									signOut();
								},
								children: t("logout")
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(KmtApiKeys, {
						remote,
						t
					})
				]
			});
		}
		// src/client/components/KmtComposerDock.tsx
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
		/**
		* Provider keys whose sessions this readout serves.
		*
		* Both routes bill the same Kuaimitu account, so the balance is meaningful for
		* either. The keys are the `llm-pi-ai` provider ids from the profile's
		* `cordis.patch.yml` — the same strings `modelSelection.provider` carries.
		*/
		const KUAIMITU_PROVIDERS$1 = /* @__PURE__ */ new Set(["kuaimitu", "kuaimitu-qianwen"]);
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
		function selectedProviderOf(projection) {
			const provider = (projection?.next ?? projection?.lastUsed)?.provider;
			return typeof provider === "string" && provider !== "" ? provider : void 0;
		}
		/**
		* Render the composer-dock readout, or nothing when another provider is active.
		* @param props - slot-composed props plus the injected remote.
		* @returns the pill and its panel, or null.
		*/
		function KmtComposerDock({ t, remote, openSettings, useProjection }) {
			const provider = selectedProviderOf(typeof useProjection === "function" ? useProjection("modelSelection") : void 0);
			const owned = provider !== void 0 && KUAIMITU_PROVIDERS$1.has(provider);
			const { view, snapshot, busy, fmt, refreshQuietly } = useBalanceCard(owned ? remote : void 0);
			const [open, setOpen] = (0, react.useState)(false);
			const dailyUsage = useDailyUsage(owned ? remote : void 0, open);
			const [settingsFailed, setSettingsFailed] = (0, react.useState)(false);
			const rootRef = (0, react.useRef)(null);
			const panelRef = (0, react.useRef)(null);
			const [position, setPosition] = (0, react.useState)(void 0);
			(0, react.useEffect)(() => {
				if (!owned && open) setOpen(false);
			}, [owned, open]);
			(0, react.useEffect)(() => {
				if (!open) return;
				const place = () => {
					const anchor = rootRef.current;
					if (anchor === null) return;
					const rect = anchor.getBoundingClientRect();
					const panel = panelRef.current;
					const width = panel?.offsetWidth ?? 260;
					const height = panel?.offsetHeight ?? 220;
					const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
					const top = Math.max(8, rect.top - height - 8);
					setPosition({
						left,
						top
					});
				};
				place();
				window.addEventListener("resize", place);
				return () => {
					window.removeEventListener("resize", place);
				};
			}, [open]);
			(0, react.useEffect)(() => {
				if (!open) return;
				const onPointer = (event) => {
					const target = event.target;
					if (target === null) return;
					if (rootRef.current?.contains(target) === true) return;
					if (panelRef.current?.contains(target) === true) return;
					setOpen(false);
				};
				const onKey = (event) => {
					if (event.key === "Escape") setOpen(false);
				};
				window.addEventListener("pointerdown", onPointer, true);
				window.addEventListener("keydown", onKey);
				return () => {
					window.removeEventListener("pointerdown", onPointer, true);
					window.removeEventListener("keydown", onKey);
				};
			}, [open]);
			const toggle = (0, react.useCallback)(() => {
				setOpen((value) => !value);
			}, []);
			const jumpToSettings = (0, react.useCallback)(() => {
				let opened = false;
				try {
					opened = openSettings();
				} catch {
					opened = false;
				}
				if (!opened) {
					setSettingsFailed(true);
					return;
				}
				setSettingsFailed(false);
				setOpen(false);
			}, [openSettings]);
			if (!owned) return null;
			const value = snapshot === void 0 ? "—" : fmt(snapshot.balanceCny);
			const panel = open ? (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				ref: panelRef,
				className: "dshkmt-dock-panel",
				role: "dialog",
				"aria-label": t("entry.label"),
				style: position === void 0 ? {
					visibility: "hidden",
					left: 0,
					top: 0
				} : {
					left: position.left,
					top: position.top
				},
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dshkmt-dock-panel-head",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dshkmt-icon",
								"aria-hidden": "true",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconGaugeOutlineRegular, { size: 14 })
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "dshkmt-dock-panel-title",
								children: t("entry.label")
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshkmt-dock-panel-actions",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "dshkmt-entry-action dshkmt-entry-refresh",
									title: t("refresh"),
									"aria-label": t("refresh"),
									"aria-busy": busy || void 0,
									onClick: () => {
										refreshQuietly();
										dailyUsage.refresh();
									},
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconRefreshOutlineRegular, { size: 12 })
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: "dshkmt-dock-panel-settings",
									title: t("dock.openSettingsHint"),
									"aria-label": t("dock.openSettings"),
									onClick: jumpToSettings,
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconSettingsOutlineRegular, { size: 12 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: t("dock.openSettings") })]
								})]
							})
						]
					}),
					settingsFailed ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshkmt-settings-note dshkmt-entry-error",
						role: "status",
						children: t("dock.openSettingsFailed")
					}) : null,
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(KmtAccountDetail, {
						view,
						snapshot,
						fmt,
						t,
						dailyUsage
					})
				]
			}), document.body) : null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				ref: rootRef,
				className: "dshkmt-dock",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					className: "dshkmt-dock-pill",
					"aria-haspopup": "dialog",
					"aria-expanded": open,
					"aria-label": t("dock.ariaLabel", { balance: value }),
					title: t("entry.label"),
					"aria-busy": busy || void 0,
					onClick: toggle,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dshkmt-dock-icon",
						"aria-hidden": "true",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives_client.IconGaugeOutlineRegular, { size: 12 })
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "dshkmt-dock-value",
						children: value
					})]
				}), panel]
			});
		}
		// src/shared/turn-cost.ts
		/** Providers whose usage is billed to the Kuaimitu account. */
		const KUAIMITU_PROVIDERS = /* @__PURE__ */ new Set(["kuaimitu", "kuaimitu-qianwen"]);
		const WEEKDAYS = {
			Mon: 1,
			Tue: 2,
			Wed: 3,
			Thu: 4,
			Fri: 5,
			Sat: 6,
			Sun: 7
		};
		function tokenize(source) {
			const tokens = [];
			let i = 0;
			while (i < source.length) {
				const ch = source[i];
				if (/\s/.test(ch)) {
					i += 1;
					continue;
				}
				const two = source.slice(i, i + 2);
				if ([
					">=",
					"<=",
					"==",
					"!=",
					"&&",
					"||"
				].includes(two)) {
					tokens.push({
						kind: "op",
						value: two
					});
					i += 2;
					continue;
				}
				if ("+-*/%<>()?:,!".includes(ch)) {
					tokens.push({
						kind: "op",
						value: ch
					});
					i += 1;
					continue;
				}
				if (ch === "\"" || ch === "'") {
					const quote = ch;
					let text = "";
					i += 1;
					while (i < source.length && source[i] !== quote) {
						if (source[i] === "\\" && i + 1 < source.length) {
							i += 1;
							text += source[i];
						} else text += source[i];
						i += 1;
					}
					if (source[i] !== quote) throw new Error("unterminated price expression string");
					i += 1;
					tokens.push({
						kind: "string",
						value: text
					});
					continue;
				}
				if (/[0-9]/.test(ch) || ch === "." && /[0-9]/.test(source[i + 1] ?? "")) {
					const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i));
					if (match === null) throw new Error("invalid number in price expression");
					tokens.push({
						kind: "number",
						value: Number(match[0])
					});
					i += match[0].length;
					continue;
				}
				if (/[A-Za-z_]/.test(ch)) {
					const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
					if (match === null) throw new Error("invalid identifier in price expression");
					tokens.push({
						kind: "ident",
						value: match[0]
					});
					i += match[0].length;
					continue;
				}
				throw new Error(`unexpected character in price expression: ${ch}`);
			}
			return tokens;
		}
		function numberValue(value) {
			if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("expected a number in price expression");
			return value;
		}
		function truthy(value) {
			return typeof value === "boolean" ? value : typeof value === "number" ? value !== 0 : value !== "";
		}
		/** A small recursive-descent evaluator for the station's billing expressions. */
		var ExpressionParser = class {
			tokens;
			usage;
			at;
			position = 0;
			timeCache = /* @__PURE__ */ new Map();
			constructor(tokens, usage, at) {
				this.tokens = tokens;
				this.usage = usage;
				this.at = at;
			}
			parse() {
				const result = this.parseConditional();
				if (this.position !== this.tokens.length) throw new Error("trailing tokens in price expression");
				return result;
			}
			peek() {
				return this.tokens[this.position];
			}
			isOp(value) {
				const token = this.peek();
				return token?.kind === "op" && token.value === value;
			}
			take() {
				const token = this.tokens[this.position];
				if (token === void 0) throw new Error("unexpected end of price expression");
				this.position += 1;
				return token;
			}
			expectOp(value) {
				const token = this.take();
				if (token.kind !== "op" || token.value !== value) throw new Error(`expected ${value} in price expression`);
			}
			parseConditional() {
				const test = this.parseOr();
				if (!this.isOp("?")) return test;
				this.take();
				const yes = this.parseConditional();
				this.expectOp(":");
				const no = this.parseConditional();
				return truthy(test) ? yes : no;
			}
			parseOr() {
				let left = this.parseAnd();
				while (this.isOp("||")) {
					this.take();
					const right = this.parseAnd();
					left = truthy(left) ? left : right;
				}
				return left;
			}
			parseAnd() {
				let left = this.parseEquality();
				while (this.isOp("&&")) {
					this.take();
					const right = this.parseEquality();
					left = truthy(left) ? right : left;
				}
				return left;
			}
			parseEquality() {
				let left = this.parseRelational();
				for (;;) if (this.isOp("==")) {
					this.take();
					left = numberValue(left) === numberValue(this.parseRelational());
				} else if (this.isOp("!=")) {
					this.take();
					left = numberValue(left) !== numberValue(this.parseRelational());
				} else return left;
			}
			parseRelational() {
				let left = this.parseAdditive();
				for (;;) {
					const op = this.peek();
					if (op?.kind !== "op" || ![
						"<",
						"<=",
						">",
						">="
					].includes(op.value)) return left;
					this.take();
					const right = numberValue(this.parseAdditive());
					const value = numberValue(left);
					left = op.value === "<" ? value < right : op.value === "<=" ? value <= right : op.value === ">" ? value > right : value >= right;
				}
			}
			parseAdditive() {
				let left = this.parseMultiplicative();
				for (;;) if (this.isOp("+")) {
					this.take();
					left = numberValue(left) + numberValue(this.parseMultiplicative());
				} else if (this.isOp("-")) {
					this.take();
					left = numberValue(left) - numberValue(this.parseMultiplicative());
				} else return left;
			}
			parseMultiplicative() {
				let left = this.parseUnary();
				for (;;) if (this.isOp("*")) {
					this.take();
					left = numberValue(left) * numberValue(this.parseUnary());
				} else if (this.isOp("/")) {
					this.take();
					left = numberValue(left) / numberValue(this.parseUnary());
				} else if (this.isOp("%")) {
					this.take();
					left = numberValue(left) % numberValue(this.parseUnary());
				} else return left;
			}
			parseUnary() {
				if (this.isOp("!")) {
					this.take();
					return !truthy(this.parseUnary());
				}
				if (this.isOp("-")) {
					this.take();
					return -numberValue(this.parseUnary());
				}
				if (this.isOp("+")) {
					this.take();
					return numberValue(this.parseUnary());
				}
				return this.parsePrimary();
			}
			parsePrimary() {
				const token = this.take();
				if (token.kind === "number" || token.kind === "string") return token.value;
				if (token.kind === "op") {
					if (token.value !== "(") throw new Error(`unexpected operator ${token.value} in price expression`);
					const value = this.parseConditional();
					this.expectOp(")");
					return value;
				}
				if (token.value === "true") return true;
				if (token.value === "false") return false;
				if (this.isOp("(")) {
					this.take();
					const args = [];
					if (!this.isOp(")")) for (;;) {
						args.push(this.parseConditional());
						if (!this.isOp(",")) break;
						this.take();
					}
					this.expectOp(")");
					return this.call(token.value, args);
				}
				return this.variable(token.value);
			}
			variable(name) {
				switch (name) {
					case "len": return (this.usage.cacheReadTokens ?? 0) + (this.usage.cacheWriteTokens ?? 0) + this.usage.uncachedInputTokens;
					case "p": return this.usage.uncachedInputTokens;
					case "c": return this.usage.outputTokens;
					case "cr": return this.usage.cacheReadTokens ?? 0;
					case "cc": return this.usage.cacheWriteTokens ?? 0;
					default: throw new Error(`unknown price variable: ${name}`);
				}
			}
			call(name, args) {
				if (name === "tier") {
					const tier = args[0];
					if (args.length < 1 || typeof tier !== "string") throw new Error("tier() needs a name");
					return tier;
				}
				if (![
					"weekday",
					"hour",
					"month",
					"day"
				].includes(name)) throw new Error(`unknown price function: ${name}`);
				const zone = args[0];
				if (typeof zone !== "string") throw new Error(`${name}() needs a time zone`);
				const parts = this.zonedParts(zone);
				if (name === "weekday") return parts.weekday;
				if (name === "hour") return parts.hour;
				if (name === "month") return parts.month;
				return parts.day;
			}
			zonedParts(timeZone) {
				const cached = this.timeCache.get(timeZone);
				if (cached !== void 0) return cached;
				if (!Number.isFinite(this.at)) throw new Error("invalid timestamp for price expression");
				const formatter = new Intl.DateTimeFormat("en-US", {
					timeZone,
					weekday: "short",
					year: "numeric",
					month: "numeric",
					day: "numeric",
					hour: "numeric",
					hourCycle: "h23"
				});
				const fields = {};
				for (const part of formatter.formatToParts(new Date(this.at))) fields[part.type] = part.value;
				const weekday = WEEKDAYS[fields.weekday ?? ""];
				const hour = Number(fields.hour);
				const month = Number(fields.month);
				const day = Number(fields.day);
				if (weekday === void 0 || !Number.isFinite(hour) || !Number.isFinite(month) || !Number.isFinite(day)) throw new Error("could not resolve zoned time parts");
				const parts = {
					weekday,
					hour: (hour % 24 + 24) % 24,
					month,
					day
				};
				this.timeCache.set(timeZone, parts);
				return parts;
			}
		};
		function selectTier(view, usage, at) {
			const tiers = view.tiers;
			if (tiers === void 0 || tiers.length === 0) return void 0;
			if (tiers.length === 1) return tiers[0];
			if (view.billingExpr === void 0 || view.billingExpr === "") return void 0;
			try {
				const value = new ExpressionParser(tokenize(view.billingExpr), usage, at).parse();
				if (typeof value !== "string") return void 0;
				return tiers.find((tier) => tier.name === value);
			} catch {
				return;
			}
		}
		function isValidCount(value) {
			return value === void 0 || typeof value === "number" && Number.isFinite(value) && value >= 0;
		}
		/**
		* Estimate one Turn's cost in CNY using the model's applicable catalog tier.
		* @param facts - provider-reported token buckets, route attribution, and time.
		* @param prices - stored price views keyed by model id.
		* @returns a detailed estimate, or a reason it could not be priced.
		*/
		function estimateCall(usage, at, prices) {
			if (!isValidCount(usage.uncachedInputTokens) || !isValidCount(usage.outputTokens) || !isValidCount(usage.cacheReadTokens) || !isValidCount(usage.cacheWriteTokens) || !Number.isFinite(at)) return {
				ok: false,
				reason: "invalid-usage"
			};
			const routes = usage.routes;
			if (routes === void 0 || routes.length === 0) return {
				ok: false,
				reason: "no-route"
			};
			if (routes.some((route) => !KUAIMITU_PROVIDERS.has(route.provider))) return {
				ok: false,
				reason: "non-kuaimitu"
			};
			const models = [...new Set(routes.map((route) => route.model))];
			if (models.length !== 1) return {
				ok: false,
				reason: "multiple-models"
			};
			const model = models[0];
			const view = prices[model];
			if (view === void 0) return {
				ok: false,
				reason: "no-price"
			};
			const tier = selectTier(view, usage, at);
			if (tier === void 0) return {
				ok: false,
				reason: "no-tier"
			};
			const inputTokens = usage.uncachedInputTokens;
			const outputTokens = usage.outputTokens;
			const cacheReadTokens = usage.cacheReadTokens ?? 0;
			const cacheWriteTokens = usage.cacheWriteTokens ?? 0;
			const rate = (tokens, perMillion) => {
				if (tokens === 0) return 0;
				if (perMillion === void 0 || !Number.isFinite(perMillion)) return void 0;
				return tokens * perMillion / 1e6;
			};
			const inputCny = rate(inputTokens, tier.inputPerMillion);
			const outputCny = rate(outputTokens, tier.outputPerMillion);
			const cacheReadCny = rate(cacheReadTokens, tier.cacheReadPerMillion);
			const cacheWriteCny = rate(cacheWriteTokens, tier.cacheWritePerMillion);
			if (inputCny === void 0 || outputCny === void 0 || cacheReadCny === void 0 || cacheWriteCny === void 0) return {
				ok: false,
				reason: "unpriced-bucket"
			};
			const totalCny = inputCny + outputCny + cacheReadCny + cacheWriteCny;
			return {
				ok: true,
				value: {
					provider: routes[0]?.provider ?? "",
					model,
					tier: tier.name,
					inputTokens,
					cacheReadTokens,
					cacheWriteTokens,
					outputTokens,
					inputCny,
					outputCny,
					cacheReadCny,
					cacheWriteCny,
					totalCny
				}
			};
		}
		/**
		* Estimate one Turn's total CNY cost: the main conversation usage plus any
		* auxiliary calls (such as automatic title generation) attributed to it.
		* @param facts - main usage, route/time, and optional auxiliary calls.
		* @param prices - stored price views keyed by model id.
		* @returns combined estimate, or a reason pricing was incomplete.
		*/
		function estimateTurnCost(facts, prices) {
			const main = estimateCall(facts.usage, facts.at, prices);
			const auxiliary = [];
			let auxiliaryCny = 0;
			let skippedAuxiliary = 0;
			for (const call of facts.auxiliary ?? []) {
				const priced = estimateCall(call.usage, call.at, prices);
				if (!priced.ok) {
					skippedAuxiliary++;
					continue;
				}
				auxiliary.push({
					purpose: call.purpose,
					...priced.value
				});
				auxiliaryCny += priced.value.totalCny;
			}
			if (!main.ok) {
				if (main.reason !== "non-kuaimitu" && main.reason !== "no-route") return main;
				if (auxiliary.length === 0) return main;
				const first = auxiliary[0];
				return {
					ok: true,
					value: {
						provider: first.provider,
						model: first.model,
						tier: "",
						inputTokens: 0,
						cacheReadTokens: 0,
						cacheWriteTokens: 0,
						outputTokens: 0,
						inputCny: 0,
						outputCny: 0,
						cacheReadCny: 0,
						cacheWriteCny: 0,
						totalCny: auxiliaryCny,
						mainCny: 0,
						mainPriced: false,
						auxiliaryCny,
						auxiliary,
						skippedAuxiliary
					}
				};
			}
			return {
				ok: true,
				value: {
					...main.value,
					mainCny: main.value.totalCny,
					mainPriced: true,
					auxiliaryCny,
					totalCny: main.value.totalCny + auxiliaryCny,
					auxiliary,
					skippedAuxiliary
				}
			};
		}
		/**
		* Compact CNY display: keep more precision for sub-yuan turn costs.
		* @param value - CNY amount.
		* @returns display string beginning with the yuan sign.
		*/
		function formatCnyCost(value) {
			if (!Number.isFinite(value) || value < 0) return "—";
			if (value === 0) return "¥0.00";
			if (value < 1e-4) return "<¥0.0001";
			if (value >= 1) return `¥${value.toFixed(2)}`;
			let text = value.toFixed(4).replace(/0+$/, "");
			const dot = text.indexOf(".");
			const decimals = dot < 0 ? 0 : text.length - dot - 1;
			if (decimals === 0) text += ".00";
			else if (decimals === 1) text += "0";
			return `¥${text}`;
		}
		// src/client/aux-usage-cache.ts
		let remote;
		let records;
		let loading;
		let lastAttemptAt = 0;
		let version = 0;
		const listeners = /* @__PURE__ */ new Set();
		function emit() {
			for (const listener of [...listeners]) listener();
		}
		/** Observable source consumed through slot injection. */
		const auxiliaryUsageSource = {
			getSnapshot() {
				return records;
			},
			subscribe(listener) {
				listeners.add(listener);
				return () => {
					listeners.delete(listener);
				};
			}
		};
		/** Replace page-side auxiliary usage records. */
		function publishAuxiliaryUsage(next) {
			version += 1;
			records = next;
			emit();
		}
		/** Bind the remote and warm the cache at plugin activation. */
		function initAuxiliaryUsageCache(nextRemote) {
			remote = nextRemote;
			ensureAuxiliaryUsage();
		}
		/**
		* Refresh auxiliary usage. Calls are coalesced; `force` bypasses the short
		* cadence throttle (used once after a new reply in case a slow title call had
		* not settled when the row first rendered).
		*/
		async function ensureAuxiliaryUsage(force = false) {
			if (remote === void 0 || loading !== void 0 || typeof remote.getAuxiliaryUsage !== "function") return;
			const now = Date.now();
			if (!force && records !== void 0 && now - lastAttemptAt < 1e3) return;
			lastAttemptAt = now;
			const startedVersion = version;
			loading = remote.getAuxiliaryUsage().then((result) => {
				if (result.ok && result.value !== void 0 && version === startedVersion) publishAuxiliaryUsage(result.value);
			}).catch(() => {}).finally(() => {
				loading = void 0;
			});
			await loading;
		}
		// src/client/components/KmtTurnCost.tsx
		/**
		* Per-turn Kuaimitu cost pill in the finalized assistant action row.
		*
		* DSH already records provider-reported token buckets and routes on each
		* completed Turn. This component joins that Turn fact with the persisted
		* Kuaimitu price catalog and renders `快米兔 · 本轮消耗 ¥x` beside the native
		* copy/branch/usage actions. Estimation details are available as a tooltip.
		*
		* @module dsh-kmt-balance/client/components/KmtTurnCost
		*/
		function countText(value) {
			return value.toLocaleString("en-US");
		}
		/**
		* Render one Turn's estimated cost, when the Turn belongs to Kuaimitu.
		* @param props - message id, injected usage/price hooks, and translator.
		* @returns a plain metadata text span, or null when not applicable.
		*/
		function KmtTurnCost({ messageId, useTurnSpend, useModelPrices, t }) {
			const facts = useTurnSpend(messageId, (value) => value);
			const prices = useModelPrices((value) => value);
			(0, react.useEffect)(() => {
				ensureAuxiliaryUsage();
				ensureModelPrices();
				const retry = setTimeout(() => {
					ensureAuxiliaryUsage(true);
				}, 2500);
				return () => {
					clearTimeout(retry);
				};
			}, [messageId]);
			if (facts === void 0 || prices === void 0) return null;
			const result = estimateTurnCost(facts, prices);
			if (!result.ok) {
				if (result.reason === "no-route" || result.reason === "non-kuaimitu") return null;
				const unavailable = t("cost.unavailable");
				return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "dshkmt-turn-cost",
					"data-turn-cost": "unavailable",
					title: unavailable,
					children: unavailable
				});
			}
			const { value } = result;
			const hasAux = value.auxiliary.length > 0;
			const mainText = formatCnyCost(value.mainCny);
			const auxText = formatCnyCost(value.auxiliaryCny);
			const label = value.mainPriced && hasAux ? t("cost.turnSpendSplit", {
				main: mainText,
				sub: auxText
			}) : !value.mainPriced && hasAux ? t("cost.turnSpendSubOnly", { sub: auxText }) : t("cost.turnSpend", { cost: formatCnyCost(value.totalCny) });
			const auxiliary = hasAux ? t("cost.auxiliary", { cost: auxText }) : "";
			const title = value.mainPriced ? t("cost.tip", {
				model: value.model,
				tier: value.tier,
				input: countText(value.inputTokens),
				cacheRead: countText(value.cacheReadTokens),
				cacheWrite: countText(value.cacheWriteTokens),
				output: countText(value.outputTokens),
				aux: auxiliary
			}) : t("cost.tipSubOnly", {
				models: [...new Set(value.auxiliary.map((call) => call.model))].join(", "),
				sub: auxText
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: "dshkmt-turn-cost",
				"data-turn-cost": "estimated",
				"data-cost-cny": String(Number(value.totalCny.toFixed(8))),
				"data-main-cny": String(Number(value.mainCny.toFixed(8))),
				"data-aux-cny": String(Number(value.auxiliaryCny.toFixed(8))),
				title,
				children: label
			});
		}
		// src/client/locales.ts
		/**
		* Locale wiring for the plugin's single namespace.
		*
		* The English object is the key authority: `DshKmtBalanceLocaleKey` is derived
		* from it, the Chinese dictionary is typed as a complete `Record` of those
		* keys, and the `LocaleNamespaceMap` augmentation makes the framework-injected
		* `t` seat reject an unknown key at compile time.
		*
		* @module dsh-kmt-balance/client/locales
		*/
		/** Namespace this plugin owns. */
		const NS = "dshKmtBalance";
		/** One dictionary for every built-in locale (both are required by the typed registration). */
		const DICTIONARIES = {
			zh: {
				"entry.label": "快米兔余额",
				"entry.ariaLabel": "快米兔余额（点击刷新）",
				"entry.openConsole": "打开快米兔工作台",
				"refresh": "刷新余额",
				"logout": "退出登录",
				"logout.disabled": "退出登录（需要有效会话）",
				"row.balance": "剩余",
				"row.used": "已用",
				"row.todayUsed": "今日已用",
				"row.total": "总计",
				"row.requests": "今日请求",
				"state.loading": "查询中…",
				"state.error": "获取失败",
				"state.signedOut": "已退出登录，点击刷新可重新登录",
				"state.recovering": "已打开浏览器登录页，登录成功后余额会自动出现",
				"state.recoveringTimeout": "仍未检测到登录，完成登录后请点「刷新」",
				"state.fetchedAt": "更新于 {time}",
				"dock.ariaLabel": "快米兔余额 {balance}，点击查看详情",
				"dock.openSettings": "设置",
				"dock.openSettingsHint": "打开快米兔设置",
				"dock.openSettingsFailed": "当前界面没有可打开的设置面板",
				"settings.title": "快米兔账户",
				"settings.description": "管理登录状态和工作台。使用快米兔模型时，余额显示在输入框下方。",
				"settings.signedIn": "已登录",
				"settings.signedOut": "未登录",
				"settings.checking": "正在检查登录状态…",
				"settings.waiting": "等待浏览器登录",
				"settings.unknown": "暂时无法确认登录状态",
				"settings.check": "重新检查状态",
				"settings.login": "登录 / 重新检查",
				"keys.title": "API Keys",
				"keys.hint": "打钩即可让 DSH 使用该 Key。Key 的完整值由 Host 保存，这里只显示快米兔返回的打码预览。",
				"keys.reload": "重新读取",
				"keys.loading": "正在读取 Key…",
				"keys.empty": "这个账号还没有 API Key。",
				"keys.remain": "剩余",
				"keys.used": "已用",
				"keys.models": "个模型",
				"keys.maskedHint": "这是快米兔打的码：完整 Key 不会进入浏览器。",
				"keys.tab.keys": "Key 列表",
				"keys.tab.models": "模型",
				"keys.models.intro": "已启用的 Key 能提供的模型（按快米兔的 model_limits 显示）。",
				"keys.models.none": "先启用一个 Key，这里会列出它能用的模型。",
				"keys.models.refresh": "刷新模型信息",
				"keys.models.probing": "正在测试模型…",
				"keys.models.testHint": "只测试已勾选的模型：每个思考档位最多 1 个输出 token，再用一张 24×24 小图测图片能力（最多 24 tokens）。",
				"keys.models.priceHint": "价格按当前 Key 分组折算为人民币/百万 tokens，仅作估算；实际扣费以请求日志的 quota 为准。",
				"keys.models.capsEfforts": "档位：{value}",
				"keys.models.capsImage": "图片：{value}",
				"keys.models.capsTokens": "测试花费：{tokens} tokens",
				"keys.models.capsPrice": "价格：{value}",
				"keys.models.priceNotRefreshed": "暂无价格",
				"keys.models.runTokens": "本次刷新共花费 {tokens} tokens",
				"keys.models.untested": "未测试",
				"keys.models.imageSupported": "支持",
				"keys.models.imageUnsupported": "不支持",
				"keys.error.remote": "Host 那一半没有响应——通常是因为它还在跑旧版本。请重启 DSH，再刷新本页。",
				"keys.error.station": "快米兔拒绝了这个请求。",
				"keys.models.writeHint": "打钩的模型会写进 provider 配置，模型选择器里就只出现这些。",
				"keys.models.group": "路由",
				"cost.turnSpend": "快米兔 · 本轮消耗 {cost}",
				"cost.turnSpendSplit": "快米兔 · 本轮消耗 主 {main}，子 {sub}",
				"cost.turnSpendSubOnly": "快米兔 · 本轮消耗 子 {sub}",
				"cost.tipSubOnly": "估算：子 agent 调用 {models} · 子 {sub}",
				"cost.unavailable": "快米兔 · 本轮消耗暂不可估",
				"cost.auxiliary": " · 含辅助调用 {cost}",
				"cost.tip": "估算：{model}（{tier}）· 输入 {input} · 缓存读 {cacheRead} · 缓存写 {cacheWrite} · 输出 {output}{aux} · 实际扣费以快米兔为准",
				"detail.title": "账户概览",
				"detail.balance": "剩余",
				"detail.used": "已用",
				"detail.today": "今日已用",
				"detail.requests": "今日请求",
				"detail.updated": "更新于 {time}",
				"detail.keys": "Key",
				"detail.enabled": "{total} 个里启用 {enabled} 个",
				"chart.title": "近 30 天用量",
				"chart.spend": "消费 ¥",
				"chart.tokens": "Tokens",
				"chart.loading": "正在读取近 30 天用量…",
				"chart.error": "近 30 天用量暂时不可用",
				"chart.empty": "近 30 天暂无消费记录",
				"chart.tooltip": "{date} · ¥{cny} · {tokens} tokens · {requests} 次请求"
			},
			en: {
				"entry.label": "Kuaimitu balance",
				"entry.ariaLabel": "Kuaimitu balance (click to refresh)",
				"entry.openConsole": "Open the Kuaimitu console",
				"refresh": "Refresh balance",
				"logout": "Sign out",
				"logout.disabled": "Sign out (requires a session)",
				"row.balance": "Remaining",
				"row.used": "Used",
				"row.todayUsed": "Today",
				"row.total": "Total",
				"row.requests": "Today's requests",
				"state.loading": "Loading…",
				"state.error": "Unavailable",
				"state.signedOut": "Signed out — refresh to sign in again",
				"state.recovering": "Sign-in window open — the balance appears by itself once you sign in",
				"state.recoveringTimeout": "No sign-in detected — click Refresh after signing in",
				"state.fetchedAt": "Updated {time}",
				"dock.ariaLabel": "Kuaimitu balance {balance} — click for details",
				"dock.openSettings": "Settings",
				"dock.openSettingsHint": "Open Kuaimitu settings",
				"dock.openSettingsFailed": "This host did not provide a settings panel to open.",
				"settings.title": "Kuaimitu account",
				"settings.description": "Manage login and open the Kuaimitu console. Balance appears below the composer for Kuaimitu models.",
				"settings.signedIn": "Signed in",
				"settings.signedOut": "Not signed in",
				"settings.checking": "Checking login…",
				"settings.waiting": "Waiting for browser sign-in",
				"settings.unknown": "Unable to verify login",
				"settings.check": "Check status",
				"settings.login": "Sign in / check again",
				"keys.title": "API keys",
				"keys.hint": "Tick a key to let DSH use it. The Host stores its value; this page only ever shows the masked preview the station returns.",
				"keys.reload": "Reload keys",
				"keys.loading": "Reading keys…",
				"keys.empty": "This account has no API keys yet.",
				"keys.remain": "left",
				"keys.used": "used",
				"keys.models": "models",
				"keys.maskedHint": "Masked by the station: the full value is never sent to the browser.",
				"keys.tab.keys": "Keys",
				"keys.tab.models": "Models",
				"keys.models.intro": "Models the enabled keys can serve, as the station reports them.",
				"keys.models.none": "Enable a key to see the models it can serve.",
				"keys.models.refresh": "Refresh model info",
				"keys.models.probing": "Testing models…",
				"keys.models.testHint": "Tests ticked models only: each thinking level uses at most 1 output token, then a tiny 24×24 image uses at most 24 tokens.",
				"keys.models.priceHint": "Prices are estimates in CNY per million tokens for your key group; actual charges follow the request log quota.",
				"keys.models.capsEfforts": "Efforts: {value}",
				"keys.models.capsImage": "Image: {value}",
				"keys.models.capsTokens": "Probe cost: {tokens} tokens",
				"keys.models.capsPrice": "Price: {value}",
				"keys.models.priceNotRefreshed": "no price available",
				"keys.models.runTokens": "This refresh spent {tokens} tokens in total",
				"keys.models.untested": "not tested",
				"keys.models.imageSupported": "supported",
				"keys.models.imageUnsupported": "not supported",
				"keys.error.remote": "The Host half is not answering — it is usually still running the previous version. Restart DSH, then reload this page.",
				"keys.error.station": "The station refused the request.",
				"keys.models.writeHint": "A ticked model is written into the provider configuration, so the model picker serves exactly these.",
				"keys.models.group": "Route",
				"cost.turnSpend": "Kuaimitu · this turn {cost}",
				"cost.turnSpendSplit": "Kuaimitu · this turn main {main}, subagents {sub}",
				"cost.turnSpendSubOnly": "Kuaimitu · this turn subagents {sub}",
				"cost.tipSubOnly": "Estimate: subagent calls {models} · subagents {sub}",
				"cost.unavailable": "Kuaimitu · cost unavailable",
				"cost.auxiliary": " · auxiliary calls {cost}",
				"cost.tip": "Estimate for {model} ({tier}) · input {input} · cache read {cacheRead} · cache write {cacheWrite} · output {output}{aux} · actual billing may differ",
				"detail.title": "Account at a glance",
				"detail.balance": "Remaining",
				"detail.used": "Used",
				"detail.today": "Today",
				"detail.requests": "Today's requests",
				"detail.updated": "Updated {time}",
				"detail.keys": "Keys",
				"detail.enabled": "{enabled} of {total} enabled",
				"chart.title": "Last 30 days",
				"chart.spend": "Spend ¥",
				"chart.tokens": "Tokens",
				"chart.loading": "Loading 30-day usage…",
				"chart.error": "30-day usage is temporarily unavailable",
				"chart.empty": "No usage in the last 30 days",
				"chart.tooltip": "{date} · ¥{cny} · {tokens} tokens · {requests} requests"
			}
		};
		// src/client/styles.ts
		/**
		* Plugin stylesheet as a plain CSS string, installed by `installStyles`.
		* All selectors are prefixed with `.dshkmt-` so nothing leaks outside the
		* plugin's own tree. Colors follow the shell's theme tokens where available,
		* otherwise currentColor / CSS variables.
		*
		* @module dsh-kmt-balance/client/styles
		*/
		/** Unique id stamped on the injected <style> element. */
		const STYLE_TAG_ID = "dsh-kmt-balance";
		const PLUGIN_STYLES = `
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
`;
		/**
		* Inject the plugin stylesheet once.
		* @param doc - document to install into; injectable for tests.
		* @returns an idempotent disposer removing the injected element.
		*/
		function installStyles(doc = document) {
			const selector = `style[data-plugin="${STYLE_TAG_ID}"]`;
			if (doc.querySelector(selector) !== null) return () => {};
			const tag = doc.createElement("style");
			tag.dataset.plugin = STYLE_TAG_ID;
			tag.dataset.path = "src/client/styles.ts";
			tag.textContent = PLUGIN_STYLES;
			doc.head.appendChild(tag);
			let removed = false;
			return () => {
				if (removed) return;
				removed = true;
				tag.remove();
			};
		}
		// src/client/settings-jump.ts
		/**
		* Jump from the balance popover to this plugin's settings section.
		*
		* First choice is the settings shell's own store seat
		* (`slots.entries('sidebar.settings')[0].store.create().actions.openSection`).
		* On shells without that seat, fall back to opening the settings dialog and
		* clicking this plugin's labelled nav row.
		*
		* @module dsh-kmt-balance/client/settings-jump
		*/
		const SETTINGS_PANEL_SELECTOR = "[data-shortcut-modal=\"settings\"]";
		const TRIGGER_SELECTOR = "button[aria-haspopup=\"dialog\"][aria-expanded]";
		const SETTINGS_SLOT = "sidebar.settings";
		const RETRY_DELAYS_MS = [
			0,
			60,
			70,
			80,
			90
		];
		function defaultSchedule(run, ms) {
			try {
				window.setTimeout(run, ms);
			} catch {
				run();
			}
		}
		function callGiveUp(options) {
			try {
				options.onGiveUp?.();
			} catch {}
		}
		function openThroughStoreSeat(options, sectionId) {
			let slots;
			try {
				slots = options.get("slots");
			} catch {
				return false;
			}
			if (typeof slots !== "object" || slots === null) return false;
			const entries = slots.entries;
			if (typeof entries !== "function") return false;
			let list;
			try {
				list = entries.call(slots, SETTINGS_SLOT);
			} catch {
				return false;
			}
			if (!Array.isArray(list)) return false;
			const seat = list[0]?.store;
			if (typeof seat !== "object" || seat === null) return false;
			const handle = seat;
			if (typeof handle.create !== "function") return false;
			try {
				const openSection = handle.create()?.actions?.openSection;
				if (typeof openSection === "function") {
					openSection(sectionId);
					return true;
				}
			} catch {}
			return false;
		}
		function findSectionRow(scope, label) {
			const want = label.trim();
			if (want === "") return void 0;
			return Array.from(scope.querySelectorAll("button")).find((button) => (button.textContent ?? "").trim() === want);
		}
		/**
		* Open the settings panel on this plugin's section.
		* @param options - label, service getter, document, scheduler, fallback.
		* @returns whether a route was attempted; false after the fallback ran.
		*/
		function openSettingsSection(options) {
			if (openThroughStoreSeat(options, options.sectionId ?? "dsh-kmt-balance")) return true;
			const schedule = options.schedule ?? defaultSchedule;
			const doc = options.doc ?? (typeof document === "undefined" ? void 0 : document);
			if (doc === void 0) {
				callGiveUp(options);
				return false;
			}
			try {
				if (doc.querySelector(SETTINGS_PANEL_SELECTOR) === null) {
					const collapsed = Array.from(doc.querySelectorAll(TRIGGER_SELECTOR)).find((button) => button.getAttribute("aria-expanded") !== "true");
					if (collapsed === void 0) {
						callGiveUp(options);
						return false;
					}
					collapsed.click();
				}
				let clicked = false;
				let remaining = RETRY_DELAYS_MS.length;
				for (const delay of RETRY_DELAYS_MS) schedule(() => {
					if (clicked) return;
					remaining -= 1;
					try {
						const row = findSectionRow(doc.querySelector(SETTINGS_PANEL_SELECTOR) ?? doc, options.label());
						if (row !== void 0) {
							clicked = true;
							row.click();
							return;
						}
					} catch {}
					if (remaining === 0) callGiveUp(options);
				}, delay);
				return true;
			} catch {
				callGiveUp(options);
				return false;
			}
		}
		// src/client/turn-cost-wiring.ts
		const boundariesBySnapshot = /* @__PURE__ */ new WeakMap();
		/** All completed Turn end times in the snapshot, ascending. */
		function turnBoundaries(snapshot) {
			const cached = boundariesBySnapshot.get(snapshot);
			if (cached !== void 0) return cached;
			const byTurn = /* @__PURE__ */ new Map();
			for (const node of snapshot.nodes.values()) {
				if (node.kind !== "turn-tail") continue;
				const data = node.data;
				if (typeof data.turn !== "number" || typeof data.time !== "number") continue;
				byTurn.set(data.turn, {
					turn: data.turn,
					end: data.time
				});
			}
			const sorted = [...byTurn.values()].sort((a, b) => a.end - b.end);
			boundariesBySnapshot.set(snapshot, sorted);
			return sorted;
		}
		/**
		* Attribute each auxiliary call to the earliest completed Turn whose end is at
		* or after the call start. A title call starts inside its triggering Turn, so
		* this keeps it on that Turn even if it settles after the reply does.
		*/
		function auxiliaryCallsForTurn(records, snapshot, sessionId, turn) {
			if (records === void 0 || records.length === 0) return [];
			const boundaries = turnBoundaries(snapshot);
			const calls = [];
			for (const record of records) {
				if (record.sessionId !== sessionId && record.parentSession !== sessionId) continue;
				if (boundaries.find((boundary) => boundary.end >= record.startedAt)?.turn !== turn) continue;
				calls.push({
					purpose: record.purpose,
					at: record.startedAt,
					usage: {
						uncachedInputTokens: record.inputTokens,
						outputTokens: record.outputTokens,
						...record.cacheReadTokens === void 0 ? {} : { cacheReadTokens: record.cacheReadTokens },
						...record.cacheWriteTokens === void 0 ? {} : { cacheWriteTokens: record.cacheWriteTokens },
						routes: [{
							provider: record.provider,
							model: record.model
						}]
					}
				});
			}
			return calls;
		}
		function resolveChatTarget(ctx, sessionId) {
			try {
				const getter = ctx;
				const sessions = getter.get("sessions");
				const conversations = getter.get("uiConversation");
				const binding = sessions?.binding(sessionId);
				if (binding === void 0 || conversations === void 0) return void 0;
				return conversations.binding(binding)?.target("chat");
			} catch {
				return;
			}
		}
		function createMessageSource(chat, messageId, sessionId) {
			let foundTurn;
			let cachedUsage;
			let cachedAt;
			let cached;
			let combined;
			let combinedBase;
			let combinedTurn;
			let combinedAuxRecords;
			const compute = () => {
				try {
					const snapshot = chat.getSnapshot();
					if (snapshot === void 0) return void 0;
					let data;
					if (foundTurn !== void 0) data = snapshot.nodes.turnDataSource(foundTurn, "turn-tail").getSnapshot().find((item) => item.closing?.finalNode?.messageId === messageId);
					if (data === void 0) for (const node of snapshot.nodes.values()) {
						if (node.kind !== "turn-tail") continue;
						const candidate = node.data;
						if (candidate.closing?.finalNode?.messageId !== messageId) continue;
						data = candidate;
						foundTurn = candidate.turn ?? node.location?.turn?.turn;
						break;
					}
					const usage = data?.tokenUsage;
					if (usage === void 0 || data === void 0) {
						cachedUsage = void 0;
						cachedAt = void 0;
						cached = void 0;
						return;
					}
					if (cached !== void 0 && cachedUsage === usage && cachedAt === data.time) return cached;
					cachedUsage = usage;
					cachedAt = data.time;
					cached = {
						usage,
						at: data.time
					};
					return cached;
				} catch {
					return;
				}
			};
			const resolve = () => {
				const base = compute();
				if (base === void 0 || foundTurn === void 0) return void 0;
				const auxRecords = auxiliaryUsageSource.getSnapshot();
				if (combined !== void 0 && combinedBase === base && combinedTurn === foundTurn && combinedAuxRecords === auxRecords) return combined;
				const snapshot = chat.getSnapshot();
				const calls = snapshot === void 0 ? [] : auxiliaryCallsForTurn(auxRecords, snapshot, sessionId, foundTurn);
				combined = calls.length === 0 ? base : {
					...base,
					auxiliary: calls
				};
				combinedBase = base;
				combinedTurn = foundTurn;
				combinedAuxRecords = auxRecords;
				return combined;
			};
			return {
				getSnapshot: resolve,
				subscribe: (listener) => {
					const stopChat = chat.subscribe(listener);
					const stopAux = auxiliaryUsageSource.subscribe(listener);
					return () => {
						stopChat();
						stopAux();
					};
				}
			};
		}
		/**
		* Build the business face for one Session's assistant action entries.
		* @param ctx - Client plugin context.
		* @param sessionId - Session owning the rendered action row.
		* @returns hooks for prices and per-message usage facts.
		*/
		function createTurnCostInjected(ctx, sessionId) {
			const chat = resolveChatTarget(ctx, sessionId);
			const sources = /* @__PURE__ */ new Map();
			return {
				hooks: { modelPrices: modelPriceSource },
				keyedHooks: { turnSpend: (messageId) => {
					const existing = sources.get(messageId);
					if (existing !== void 0) return existing;
					const source = chat === void 0 ? {
						getSnapshot: () => void 0,
						subscribe: () => () => {}
					} : createMessageSource(chat, messageId, sessionId);
					sources.set(messageId, source);
					return source;
				} }
			};
		}
		// src/client/index.ts
		/** Cordis services required before this plugin may activate. */
		const inject = [
			"slots",
			"locale",
			"remote"
		];
		/**
		* Client plugin body.
		* @param ctx - the browser plugin context.
		*/
		async function apply(ctx) {
			await ctx.remote.$mount(BALANCE_REMOTE);
			const remote = ctx.get(`remote.${BALANCE_NAMESPACE}`);
			initModelPriceCache(remote);
			initAuxiliaryUsageCache(remote);
			const openSettings = () => openSettingsSection({
				sectionId: "dsh-kmt-balance",
				label: () => "快米兔",
				get: (name) => ctx.get(name),
				onGiveUp: () => {
					const navigation = ctx.get("pluginNavigation");
					if (typeof navigation?.openBundle === "function") navigation.openBundle("dsh-kmt-balance");
				}
			});
			ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), "dsh-kmt-balance: dictionaries");
			ctx.effect(() => installStyles(), "dsh-kmt-balance: stylesheet");
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "dsh-kmt-balance",
				order: 20,
				locale: NS,
				label: () => "快米兔",
				inject: () => ({ remote })
			}, KmtSettings));
			ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
				name: "conversation.composer.dock",
				id: "dsh-kmt-balance-composer",
				order: 20,
				locale: NS,
				inject: () => ({
					remote,
					openSettings
				})
			}, KmtComposerDock));
			ctx.slots.inject("conversation.chat.assistant-actions", () => ctx.slots.register({
				name: "conversation.chat.assistant-actions",
				id: "dsh-kmt-balance-turn-cost",
				order: 15,
				locale: NS,
				inject: (sessionId) => createTurnCostInjected(ctx, sessionId)
			}, KmtTurnCost));
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map