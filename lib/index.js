import z from "@deepseek-ai/schemastery";
import { spawn } from "node:child_process";
import { TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";
import fs, { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path, { dirname, join } from "node:path";
import { PiAiAdapter } from "@deepseek-ai/dsh-llm-pi-ai";
import { createProvider } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
// src/shared/balance-rpc.ts
/** Cordis service key owning the method. */
const BALANCE_SERVICE = "dshKmtConnect";
/** Wire namespace for the Remote method. */
const BALANCE_NAMESPACE = "dshKmtConnect";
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
* dsh-kmt-connect: failed`: the bundle mounted, the Host refused the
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
/**
* Hand-written descriptors for the source-launch path (this package has no
* Typert build pipeline, so no generated descriptors exist).
*
* The balance methods stay zero-argument. `selectApiKeys` carries the chosen ids
* through {@link strictCodec} — see that factory for the two rules a parameter
* codec has to satisfy, and the boot failure that taught us the second one.
*/
const BALANCE_DESCRIPTORS = [
	{
		id: "dsh-kmt-connect#getBalance.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "getBalance",
		invocation: { kind: "direct" },
		parameters: [],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#refreshBalance.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "refreshBalance",
		invocation: { kind: "direct" },
		parameters: [],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#openConsole.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "openConsole",
		invocation: { kind: "direct" },
		parameters: [],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#logout.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "logout",
		invocation: { kind: "direct" },
		parameters: [],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#listApiKeys.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "listApiKeys",
		invocation: { kind: "direct" },
		parameters: [],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#getDailyUsage.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "getDailyUsage",
		invocation: { kind: "direct" },
		parameters: [],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#getModelPrices.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "getModelPrices",
		invocation: { kind: "direct" },
		parameters: [],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#getAuxiliaryUsage.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "getAuxiliaryUsage",
		invocation: { kind: "direct" },
		parameters: [],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#selectApiKeys.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "selectApiKeys",
		invocation: { kind: "direct" },
		parameters: [{
			name: "ids",
			wire: "ids",
			source: "json",
			codec: strictCodec("dsh-kmt-connect/ApiKeyIdList", parseKeyIds)
		}],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#syncApiKeys.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "syncApiKeys",
		invocation: { kind: "direct" },
		parameters: [],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#applyModelTicks.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "applyModelTicks",
		invocation: { kind: "direct" },
		parameters: [{
			name: "ticks",
			wire: "ticks",
			source: "json",
			codec: strictCodec("dsh-kmt-connect/ModelTicks", parseModelTicks)
		}],
		result: { mode: "src-json" }
	},
	{
		id: "dsh-kmt-connect#probeModelCapabilities.v1",
		service: BALANCE_SERVICE,
		namespace: BALANCE_NAMESPACE,
		method: "probeModelCapabilities",
		invocation: { kind: "direct" },
		parameters: [],
		result: { mode: "src-json" }
	}
];
// src/host/token-file.ts
/**
* Kuaimitu session persistence shared by the balance service and the browser
* login recovery. The token file is the single source of truth for the
* dashboard session: the refresh cookie and access token live here and never
* enter the browser process.
*
* @module dsh-kmt-connect/host/token-file
*/
/**
* Locate the Kuaimitu token file. Search order:
*  1. `KMT_TOKEN_FILE` env var (explicit override);
*  2. `$DSH_HOME/kmt-token.json`;
*  3. `~/.dsh/kmt-token.json`;
*  4. `./kmt-token.json` (cwd fallback for standalone development).
*/
function resolveTokenFile() {
	const explicit = process.env.KMT_TOKEN_FILE;
	if (explicit) return explicit;
	const dshHome = process.env.DSH_HOME;
	if (dshHome) return path.join(dshHome, "kmt-token.json");
	const home = os.homedir();
	if (home) return path.join(home, ".dsh", "kmt-token.json");
	return path.join(process.cwd(), "kmt-token.json");
}
/** Read and parse the token file. Throws when the file is missing or malformed. */
function loadToken(file) {
	let raw = fs.readFileSync(file, "utf8");
	if (raw.charCodeAt(0) === 65279) raw = raw.slice(1);
	const parsed = JSON.parse(raw);
	if (typeof parsed !== "object" || parsed === null) throw new Error("token file is not a JSON object");
	return parsed;
}
/** Atomically persist the token file. */
function saveToken(file, token) {
	const tmp = `${file}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(token, null, 2));
	fs.renameSync(tmp, file);
}
// src/host/token-refresh.ts
const DEFAULTS = {
	minIntervalMs: 5e3,
	baseBackoffMs: 1e4,
	maxBackoffMs: 12e4
};
/**
* Wrap `raw` in a single-flight, rate-limited, failure-backed-off refresh.
*
* One instance must be shared by every caller of a given token file — that is
* what makes the coalescing effective across balance reads and key listings.
*
* @param raw - the real network refresh.
* @param options - tunables (see {@link GuardOptions}).
* @returns the guarded refresh function.
*/
function createGuardedRefresh(raw, options = {}) {
	const minInterval = options.minIntervalMs ?? DEFAULTS.minIntervalMs;
	const baseBackoff = options.baseBackoffMs ?? DEFAULTS.baseBackoffMs;
	const maxBackoff = options.maxBackoffMs ?? DEFAULTS.maxBackoffMs;
	const now = options.now ?? (() => Date.now());
	let inFlight;
	let failures = 0;
	let nextAllowedAt = 0;
	let lastSuccessAt = 0;
	const guarded = ((file, token) => {
		if (inFlight !== void 0) return inFlight;
		if (now() < nextAllowedAt) return Promise.resolve();
		const task = (async () => {
			try {
				await raw(file, token);
				failures = 0;
				lastSuccessAt = now();
				nextAllowedAt = lastSuccessAt + minInterval;
			} catch (error) {
				failures += 1;
				const backoff = Math.min(baseBackoff * 2 ** (failures - 1), maxBackoff);
				nextAllowedAt = now() + backoff;
				throw error;
			}
		})();
		inFlight = task;
		task.then(() => {
			if (inFlight === task) inFlight = void 0;
		}, () => {
			if (inFlight === task) inFlight = void 0;
		});
		return task;
	});
	guarded.stats = () => ({
		inFlight: inFlight !== void 0,
		failures,
		nextAllowedAt,
		lastSuccessAt
	});
	return guarded;
}
// src/host/login-recovery.ts
/**
* Automatic browser re-login for a dead Kuaimitu session.
*
* When both the access token and the refresh cookie are exhausted, the only
* way forward is a fresh login in a real browser. This module launches the
* dedicated `kmt-browser` Edge profile on the Kuaimitu console over the CDP
* debug port, watches the page for the freshly issued credentials, and writes
* them back to the token file. The user does the actual login; this side only
* waits, extracts and persists.
*
* Reuse, never hijack: if an Edge debug instance (recognised by its browser
* version string) is already answering on the probe range, we attach to it
* and leave it open afterwards. A browser we spawn ourselves is closed once the
* session is recovered; on a plain timeout it is left open, so a login that
* needs an SMS code is never interrupted by the window disappearing.
*
* @module dsh-kmt-connect/host/login-recovery
*/
/** Dashboard entry the recovery opens in the browser. */
const CONSOLE_URL$1 = "https://api.52pay.com/console";
/** API base used for the post-login sanity check. */
const API_BASE$4 = "https://api.52pay.com";
/** How long to wait between two page polls. */
const POLL_MS = 1500;
/** Sanity-check timeout for a freshly extracted access token. */
const VALIDATE_TIMEOUT_MS = 8e3;
/** HTTP error with the status code preserved for auth classification. */
var HttpError = class extends Error {
	status;
	constructor(message, status) {
		super(message);
		this.status = status;
	}
};
let cdpSeq = 0;
/** Resolve the Edge executable, honoring `KMT_EDGE_PATH`. */
function resolveEdgePath() {
	const explicit = process.env.KMT_EDGE_PATH;
	if (explicit && fs.existsSync(explicit)) return explicit;
	return ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find((p) => fs.existsSync(p));
}
/** Resolve the dedicated browser profile directory. */
function resolveBrowserProfile() {
	const explicit = process.env.KMT_BROWSER_PROFILE;
	if (explicit) return explicit;
	const dshHome = process.env.DSH_HOME;
	if (dshHome) return path.join(dshHome, "kmt-browser");
	const home = os.homedir();
	if (home) return path.join(home, ".dsh", "kmt-browser");
	return path.join(process.cwd(), "kmt-browser");
}
/**
* Default recovery timeout in ms.
*
* Five minutes is deliberate: the card polls along with this window
* (`RECOVERY_WAIT_MS` in `shared/entry-view`), and a login that needs an SMS
* code must not have its browser window yanked halfway through.
*/
function defaultTimeoutMs() {
	const env = Number(process.env.KMT_LOGIN_TIMEOUT_MS);
	return Number.isFinite(env) && env > 0 ? env : 3e5;
}
/** Probe the CDP HTTP endpoint; throws when nothing answers. */
async function fetchJson(url) {
	const res = await fetch(url);
	if (!res.ok) throw new HttpError(`HTTP ${res.status}`, res.status);
	return await res.json();
}
/** Sleep that aborts early when `signal` fires. */
function sleep(ms, signal) {
	return new Promise((resolve) => {
		if (signal?.aborted) return resolve();
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			resolve();
		};
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}
/** Open a `WebSocket` CDP session, rejecting on error or abort. */
function connectWs(url, signal) {
	return new Promise((resolve, reject) => {
		const ws = new WebSocket(url);
		const onOpen = () => {
			cleanup();
			resolve(ws);
		};
		const onError = () => {
			cleanup();
			reject(/* @__PURE__ */ new Error("CDP WebSocket connection failed"));
		};
		const onAbort = () => {
			cleanup();
			reject(/* @__PURE__ */ new Error("aborted"));
		};
		const cleanup = () => {
			ws.removeEventListener("open", onOpen);
			ws.removeEventListener("error", onError);
			signal?.removeEventListener("abort", onAbort);
		};
		ws.addEventListener("open", onOpen);
		ws.addEventListener("error", onError);
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}
/** Issue one CDP method and resolve with its result object. */
function cdpCall(ws, method, params = {}) {
	return new Promise((resolve, reject) => {
		const id = ++cdpSeq;
		const onMessage = (event) => {
			const data = event.data;
			if (typeof data !== "string") return;
			let msg;
			try {
				msg = JSON.parse(data);
			} catch {
				return;
			}
			if (msg.id !== id) return;
			ws.removeEventListener("message", onMessage);
			if (msg.error) reject(new Error(msg.error.message ?? "CDP error"));
			else resolve(msg.result);
		};
		ws.addEventListener("message", onMessage);
		try {
			ws.send(JSON.stringify({
				id,
				method,
				params
			}));
		} catch (error) {
			ws.removeEventListener("message", onMessage);
			reject(error instanceof Error ? error : /* @__PURE__ */ new Error("CDP send failed"));
		}
	});
}
/** Locate the open Kuaimitu console page among the CDP targets. */
async function findConsoleTab(port) {
	try {
		return (await fetchJson(`http://127.0.0.1:${port}/json/list`)).find((t) => t.type === "page" && (t.url?.includes("52pay.com") ?? false));
	} catch {
		return;
	}
}
/** Open the console in a fresh tab of an already attached browser. */
async function openConsoleTab(port) {
	await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(CONSOLE_URL$1)}`, { method: "PUT" });
}
/** Poll `probe` until it yields a truthy value, the deadline passes, or abort. */
async function waitFor(probe, deadline, signal, stepMs = 1e3) {
	while (Date.now() < deadline) {
		if (signal?.aborted) return void 0;
		const value = await probe().catch(() => void 0);
		if (value) return value;
		await sleep(stepMs, signal);
	}
}
/** Read the login state straight from the console page's localStorage. */
async function evalLoginState(ws) {
	const raw = (await cdpCall(ws, "Runtime.evaluate", {
		expression: `JSON.stringify({
    sid: localStorage.getItem('kuaimitu_auth_sid'),
    access_token: localStorage.getItem('kuaimitu_access_token'),
    expires_at: localStorage.getItem('kuaimitu_access_expires_at'),
    user: localStorage.getItem('kuaimitu_user')
  })`,
		returnByValue: true
	}))?.result?.value;
	if (typeof raw !== "string") return void 0;
	try {
		const parsed = JSON.parse(raw);
		const access = typeof parsed.access_token === "string" && parsed.access_token !== "" ? parsed.access_token : void 0;
		const sid = typeof parsed.sid === "string" && parsed.sid !== "" ? parsed.sid : void 0;
		if (access === void 0 || sid === void 0) return void 0;
		let expires;
		if (typeof parsed.expires_at === "number") expires = parsed.expires_at;
		else if (typeof parsed.expires_at === "string" && parsed.expires_at !== "") expires = Number(parsed.expires_at);
		if (expires !== void 0 && !Number.isFinite(expires)) expires = void 0;
		let user;
		if (typeof parsed.user === "string" && parsed.user !== "") try {
			user = JSON.parse(parsed.user);
		} catch {
			user = parsed.user;
		}
		else user = parsed.user;
		return {
			sid,
			access_token: access,
			expires_at: expires,
			user
		};
	} catch {
		return;
	}
}
/** Extract the current `new_api_refresh` cookie for the Kuaimitu API domain. */
async function getRefreshCookie(ws) {
	const result = await cdpCall(ws, "Network.getAllCookies", {});
	return (Array.isArray(result?.cookies) ? result.cookies : []).find((c) => c.domain === "api.52pay.com" && c.name === "new_api_refresh")?.value;
}
/** Confirm the freshly extracted access token actually works. */
async function validateAccessToken(accessToken) {
	try {
		const res = await fetch(`${API_BASE$4}/api/user/self`, {
			headers: { Authorization: `Bearer ${accessToken}` },
			signal: AbortSignal.timeout(VALIDATE_TIMEOUT_MS)
		});
		if (!res.ok) return false;
		return (await res.json()).success === true;
	} catch {
		return false;
	}
}
/** Gracefully close a browser we spawned ourselves. */
async function closeOwnedBrowser(child, port) {
	try {
		const version = await fetchJson(`http://127.0.0.1:${port}/json/version`);
		if (version?.webSocketDebuggerUrl) {
			const ws = await connectWs(version.webSocketDebuggerUrl);
			try {
				await cdpCall(ws, "Browser.close", {});
			} finally {
				ws.close();
			}
			return;
		}
	} catch {}
	try {
		child.kill();
	} catch {}
}
/**
* Open the Kuaimitu console on demand, reusing the dedicated browser profile so
* the page lands on the already signed-in console instead of a login form.
*
* A running Edge debug instance gets a new tab; otherwise the `kmt-browser`
* profile is spawned on the console URL and left open for the user. Returns
* false only when no browser could be reached at all, so the caller can fall
* back to the operating system's default browser.
*/
async function openKuaimituConsole() {
	const basePort = Number(process.env.KMT_CDP_PORT) || 9222;
	const probePorts = Array.from({ length: 6 }, (_, i) => basePort + i);
	for (const port of probePorts) try {
		const version = await fetchJson(`http://127.0.0.1:${port}/json/version`);
		if (!/Edg/i.test(version.Browser ?? "")) continue;
		try {
			await openConsoleTab(port);
			return true;
		} catch {}
		break;
	} catch {}
	const edge = resolveEdgePath();
	if (!edge) return false;
	const profile = resolveBrowserProfile();
	try {
		fs.mkdirSync(profile, { recursive: true });
	} catch {}
	try {
		spawn(edge, [
			`--remote-debugging-port=${probePorts[0]}`,
			`--user-data-dir=${profile}`,
			"--no-first-run",
			"--no-default-browser-check",
			"--remote-allow-origins=*",
			CONSOLE_URL$1
		], {
			stdio: "ignore",
			windowsHide: true,
			detached: true
		}).unref();
		return true;
	} catch {
		return false;
	}
}
/**
* Run the browser login recovery for a dead Kuaimitu session.
*
* Attaches to an existing Edge debug instance when one answers on the probe
* range (leaving it open), otherwise spawns the dedicated `kmt-browser`
* profile on the console URL. A spawned browser is closed once the session is
* recovered, and left open when the wait times out.
*/
async function recoverKuaimituSession(options) {
	const signal = options.signal;
	const timeoutMs = options.timeoutMs ?? defaultTimeoutMs();
	const deadline = Date.now() + timeoutMs;
	const basePort = Number(process.env.KMT_CDP_PORT) || 9222;
	const probePorts = Array.from({ length: 6 }, (_, i) => basePort + i);
	let attachPort;
	const busyPorts = /* @__PURE__ */ new Set();
	for (const port of probePorts) try {
		const version = await fetchJson(`http://127.0.0.1:${port}/json/version`);
		busyPorts.add(port);
		if (attachPort === void 0 && /Edg/i.test(version.Browser ?? "")) attachPort = port;
	} catch {}
	let cdpPort = attachPort ?? 0;
	let owned;
	if (cdpPort === 0) {
		const edge = resolveEdgePath();
		if (!edge) return {
			ok: false,
			error: "Microsoft Edge not found (set KMT_EDGE_PATH)"
		};
		cdpPort = probePorts.find((p) => !busyPorts.has(p)) ?? basePort;
		const profile = resolveBrowserProfile();
		try {
			fs.mkdirSync(profile, { recursive: true });
		} catch {}
		owned = spawn(edge, [
			`--remote-debugging-port=${cdpPort}`,
			`--user-data-dir=${profile}`,
			"--no-first-run",
			"--no-default-browser-check",
			"--remote-allow-origins=*",
			CONSOLE_URL$1
		], {
			stdio: "ignore",
			windowsHide: true
		});
		if (!await waitFor(async () => {
			try {
				await fetchJson(`http://127.0.0.1:${cdpPort}/json/version`);
				return true;
			} catch {
				return false;
			}
		}, deadline, signal, 500)) {
			await closeOwnedBrowser(owned, cdpPort);
			return {
				ok: false,
				error: "browser did not start its debug port in time"
			};
		}
	}
	let ws;
	let keepBrowser = false;
	try {
		let tab = await waitFor(() => findConsoleTab(cdpPort), deadline, signal, POLL_MS);
		if (!tab && attachPort !== void 0) {
			try {
				await openConsoleTab(cdpPort);
			} catch {}
			tab = await waitFor(() => findConsoleTab(cdpPort), deadline, signal, POLL_MS);
		}
		if (!tab?.webSocketDebuggerUrl) return {
			ok: false,
			error: "Kuaimitu console tab never appeared"
		};
		const VALIDATE_RETRY_MS = 1e4;
		let seenToken;
		let validatedAt = 0;
		let validatedOk = false;
		const wsUrl = tab.webSocketDebuggerUrl;
		while (Date.now() < deadline) {
			if (signal?.aborted) return {
				ok: false,
				error: "login recovery aborted"
			};
			if (ws === void 0 || ws.readyState !== WebSocket.OPEN) {
				try {
					ws?.close();
				} catch {}
				try {
					ws = await connectWs(wsUrl, signal);
				} catch {
					ws = void 0;
					await sleep(POLL_MS, signal);
					continue;
				}
			}
			const state = await evalLoginState(ws).catch(() => void 0);
			if (state !== void 0) {
				const refreshCookie = await getRefreshCookie(ws).catch(() => void 0);
				if (refreshCookie !== void 0) {
					if (state.access_token !== seenToken || !validatedOk && Date.now() - validatedAt >= VALIDATE_RETRY_MS) {
						validatedOk = await validateAccessToken(state.access_token);
						seenToken = state.access_token;
						validatedAt = Date.now();
					}
					if (validatedOk) {
						const token = {
							sid: state.sid,
							access_token: state.access_token,
							expires_at: state.expires_at,
							access_expires_at: state.expires_at,
							user: state.user,
							refresh_cookie: refreshCookie
						};
						saveToken(options.tokenFile, token);
						return {
							ok: true,
							token
						};
					}
				}
			}
			await sleep(POLL_MS, signal);
		}
		keepBrowser = true;
		return {
			ok: false,
			error: "timed out waiting for the Kuaimitu re-login"
		};
	} finally {
		try {
			ws?.close();
		} catch {}
		if (owned !== void 0 && !keepBrowser) await closeOwnedBrowser(owned, cdpPort);
	}
}
// src/host/auth-recovery-policy.ts
/**
* Decide how to answer a request that failed authentication.
* @param state - the current recovery state.
* @returns the decision plus the message the card should show.
*/
function decideAuthRecovery(state) {
	if (!state.allowRecovery) return {
		kind: "quiet",
		error: state.signedOut ? "已退出登录，点击刷新可重新登录快米兔" : "尚未登录，请点击刷新以登录快米兔"
	};
	if (state.recoveryActive) return {
		kind: "wait",
		error: "登录已失效，正在等待浏览器登录…"
	};
	if (state.now < state.nextRecoveryAt) return {
		kind: "wait",
		error: "登录已失效，浏览器登录未完成，请稍后点击刷新重试"
	};
	return {
		kind: "recover",
		error: "登录已失效，已自动打开浏览器，请在浏览器中登录快米兔，登录成功后余额会自动更新"
	};
}
// src/host/session-renewal.ts
/**
* How often a lapsed session may be revived in the background.
*
* An expired ACCESS TOKEN does not mean a dead session: the refresh cookie
* outlives it by days, which is why the settings page's refresh button recovers
* a session without any browser login. So the background may make the same
* exchange — but slowly, because the failure mode when the cookie IS dead is the
* station's "登录太频繁".
*
* Ten minutes is chosen against the observed burst: the old code retried on every
* 2.5s poll (≈1400 attempts an hour) and was throttled. This permits six.
*/
const REVIVAL_INTERVAL_MS = 6e5;
/**
* Interval between revival attempts once failures past
* {@link REVIVAL_SLOWDOWN_AFTER} have accumulated.
*/
const REVIVAL_SLOW_INTERVAL_MS = 36e5;
/**
* May a lapsed session be revived in the background right now?
*
* Separate from {@link decideRenewal} because it answers a different question:
* that one asks *whether renewal is due*, this one asks *whether trying is still
* worthwhile*.
*
* @param state - failure count and the time of the previous attempt.
* @returns whether one more exchange should be attempted.
*/
function allowExpiredRevival(state) {
	if (state.lastAttemptAt === 0) return true;
	const interval = state.failures >= 3 ? REVIVAL_SLOW_INTERVAL_MS : REVIVAL_INTERVAL_MS;
	return state.now - state.lastAttemptAt >= interval;
}
/**
* Decide whether to renew the session now.
*
* @param state - the current session facts.
* @returns the decision plus the reason, so callers and tests can tell the
*   "nothing to do" cases apart.
*/
function decideRenewal(state) {
	if (state.accessToken === void 0 || state.accessToken === "") return {
		renew: false,
		reason: "no-token"
	};
	if (state.recoveryActive) return {
		renew: false,
		reason: "recovering"
	};
	if (state.expiresAt <= 0) return {
		renew: false,
		reason: "not-due"
	};
	const dueFrom = state.expiresAt - state.leadSeconds;
	if (state.now < dueFrom) return {
		renew: false,
		reason: "not-due"
	};
	if (state.now >= state.expiresAt) return state.allowRecovery ? {
		renew: true,
		reason: "explicit"
	} : {
		renew: false,
		reason: "expired"
	};
	return {
		renew: true,
		reason: "valid"
	};
}
// src/host/key-service.ts
/**
* Kuaimitu API-key catalog: list the account's keys, let the user choose which
* ones DSH may use, and route the enabled ones into the Harness model directory.
*
* ## Why the Host does the network work
*
* The station exposes two different shapes for the same record:
*
*  - `GET /api/token/` returns `key` **masked** — 4 literal characters, ten
*    `*`, 4 literal characters (18 in total, verified against the live station);
*  - `POST /api/token/:id/key` returns the **full 48-character value**.
*
* That second call is the only way to obtain a usable credential, and it must
* never happen in the browser process: a key in the page is a key in the page's
* memory, in any devtools session, and in any error report. So the browser only
* ever learns the masked preview, the name, and whether a key is enabled —
* never the secret.
*
* ## Why enabled keys become a credential *ref*, not a config literal
*
* `llm-pi-ai` resolves a route's credential through the `credentials` service:
* the profile carries `apiKeyEnv: <ref>` and the adapter asks the store for that
* ref at request time. Writing the secret into `cordis.patch.yml` would (a) put
* a secret in a plain file the UI displays, and (b) bypass that lookup. Storing
* it under the ref the profile already names keeps one mechanism in charge of
* secrets, and lets a key be swapped without touching the config.
*
* ## What "enabling" a key actually does
*
* Nothing is written to the provider config. The enabled set is this plugin's
* own state; the model directory below is what makes the keys reachable, by
* presenting the models that the enabled keys can serve (per the station's
* `model_limits`, verified live) through the documented
* `registerModelDiscovery` / `registerAdapter` seams.
*
* @module dsh-kmt-connect/host/key-service
*/
const API_BASE$3 = "https://api.52pay.com";
/** Purely local transport fault, as distinct from an HTTP status. */
var StationError = class extends Error {
	constructor(message) {
		super(message);
		this.name = "StationError";
	}
};
/**
* Read the token file and use the existing access token as-is.
*
* ## Why this no longer refreshes
*
* An earlier version exchanged the refresh cookie whenever the token was within
* 30 seconds of expiry. That meant every restart — the token only lives 15
* minutes, so it is nearly always expired — fired a refresh against the station
* with no user action. When the cookie had itself expired the exchange failed
* with `Unauthorized`, and nothing recovered from that: the plugin simply had no
* models until the user signed in again by hand.
*
* The behaviour the user asked for is the calmer one: try the credential that
* is already on disk, and if it is not valid, stay quiet and wait to be asked.
* So a stale token is returned unchanged and the caller's own request fails with
* 401, which the balance service already reports without opening a browser. The
* browser login stays a deliberate user action.
*/
async function ensureToken(tokenFile) {
	return loadToken(tokenFile);
}
/** GET a station endpoint with the session bearer and unwrap `data`. */
async function stationGet(path, accessToken) {
	const res = await fetch(`${API_BASE$3}${path}`, { headers: {
		Authorization: `Bearer ${accessToken}`,
		Accept: "application/json"
	} });
	let body;
	try {
		body = await res.json();
	} catch {
		throw new StationError(`station returned no JSON (HTTP ${String(res.status)})`);
	}
	if (body.success !== true || body.data === void 0) throw new StationError(body.message ?? `station rejected the request (HTTP ${String(res.status)})`);
	return body.data;
}
/** Parse the station's comma-separated `model_limits` string. */
function modelsOf(value) {
	if (typeof value !== "string" || value.trim() === "") return [];
	return value.split(",").map((part) => part.trim()).filter((part) => part !== "");
}
/** Default store: `<token file dir>/kmt-keys.json`. */
function fileSelectionStore(tokenFile) {
	const path = join(dirname(tokenFile), "kmt-keys.json");
	/** Read the whole document, tolerating a missing or damaged file. */
	const readDoc = () => {
		try {
			const parsed = JSON.parse(loadTextFile(path));
			return typeof parsed === "object" && parsed !== null ? parsed : {};
		} catch {
			return {};
		}
	};
	/** Merge one field into the document so the two writers never fight. */
	const writeDoc = (patch) => {
		const next = {
			...readDoc(),
			...patch
		};
		saveTextFile(path, `${JSON.stringify(next, null, 2)}\n`);
	};
	return {
		read() {
			const ids = readDoc().enabled;
			return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === "number") : []);
		},
		write(ids) {
			writeDoc({ enabled: [...ids] });
		},
		readModelTicks() {
			const models = readDoc().models;
			if (typeof models !== "object" || models === null) return {};
			const ticks = {};
			for (const [ref, value] of Object.entries(models)) if (Array.isArray(value)) ticks[ref] = value.filter((id) => typeof id === "string");
			return ticks;
		},
		writeModelTicks(ticks) {
			writeDoc({ models: ticks });
		},
		readCatalog() {
			const raw = readDoc().catalog;
			if (!Array.isArray(raw) || raw.length === 0) return void 0;
			const keys = [];
			for (const item of raw) {
				if (typeof item !== "object" || item === null) continue;
				const row = item;
				const models = Array.isArray(row.models) ? row.models.filter((id) => typeof id === "string") : [];
				if (models.length === 0) continue;
				keys.push({
					id: Number(row.id ?? 0),
					name: typeof row.name === "string" ? row.name : "",
					masked: typeof row.masked === "string" ? row.masked : "",
					enabled: false,
					status: Number(row.status ?? 0),
					models,
					modelLimited: row.modelLimited === true,
					...typeof row.group === "string" ? { group: row.group } : {},
					remainQuota: Number(row.remainQuota ?? 0),
					usedQuota: Number(row.usedQuota ?? 0),
					unlimitedQuota: row.unlimitedQuota === true,
					expiredAt: Number(row.expiredAt ?? -1)
				});
			}
			return keys.length === 0 ? void 0 : keys;
		},
		writeCatalog(keys) {
			writeDoc({ catalog: keys.map((key) => ({ ...key })) });
		}
	};
}
function loadTextFile(path) {
	return readFileSync(path, "utf8");
}
function saveTextFile(path, body) {
	writeFileSync(path, body);
}
/**
* Owns the key catalog for one plugin lifetime.
*
* Constructed by the Host entry; the Remote methods above are thin wrappers so
* every rule lives here and can be tested without a running DSH.
*/
var KeyService = class {
	tokenFile;
	store;
	/** The most recent successful listing, so a caller can re-derive routes. */
	lastKeys = [];
	constructor(options) {
		this.tokenFile = options.tokenFile ?? resolveTokenFile();
		this.store = options.store ?? fileSelectionStore(this.tokenFile);
	}
	/**
	* The keys from the most recent successful listing.
	*
	* Empty until {@link list} has succeeded once. Route registration uses this
	* rather than triggering its own network call, so the boot path never waits on
	* the station.
	*
	* @returns the cached views, or an empty array.
	*/
	knownKeys() {
		return this.lastKeys;
	}
	/**
	* The ticks the user last saved.
	*
	* @returns `route-ref -> model ids`; a missing ref means "all available".
	*/
	knownTicks() {
		return this.store.readModelTicks();
	}
	/**
	* Routes derived from the saved ticks alone — no network, no key catalog.
	*
	* ## Why this is the dependable fallback
	*
	* `kmt-keys.json` records the user's model choice as `route-ref -> model ids`,
	* and that is *exactly* the shape route registration needs. So the models a
	* restart should serve do not actually depend on a successful key listing: they
	* were already decided and written down the last time the user ticked a box.
	*
	* The key-catalog snapshot ({@link offlineKeys}) is the richer fallback, but it
	* only exists once a listing has succeeded *since that snapshot was introduced*
	* — an account whose last good listing predates it has no snapshot at all, and
	* used to fall through to an empty picker even though its ticks were on disk.
	* This path closes that gap, which is the ordinary case right after a restart:
	* the access token has expired, the listing fails, but the encrypted API keys
	* are already in the credentials store and the chat request itself does not
	* need the dashboard session at all.
	*
	* A ref with an empty tick list is skipped: `routeSpecs` refuses a route with
	* no models, and an empty list means "all available", which cannot be known
	* offline.
	*
	* @returns `route-ref -> model ids`, for every ref with a non-empty saved tick.
	*/
	ticksAsAssignment() {
		const ticks = this.store.readModelTicks();
		const assigned = {};
		for (const [ref, models] of Object.entries(ticks)) {
			const ids = models.filter((id) => typeof id === "string" && id !== "");
			if (ids.length > 0) assigned[ref] = [...new Set(ids)];
		}
		return assigned;
	}
	/**
	* List the account's keys with their masked preview and enabled state.
	*
	* The saved ticks ride along on success AND on failure. On failure they are the
	* only correct source: the panel can still show the user's previous choice
	* instead of falling back to "everything ticked", which is what made an
	* uncheck look like it never persisted.
	*
	* @returns the keys and ticks, or a failure reason the browser can show.
	*/
	async list() {
		const ticks = this.store.readModelTicks();
		try {
			const data = await stationGet("/api/token/?p=1&size=100", (await ensureToken(this.tokenFile)).access_token ?? "");
			const enabled = this.store.read();
			const keys = (Array.isArray(data.items) ? data.items : []).map((item) => toView(item, enabled));
			this.lastKeys = keys;
			try {
				this.store.writeCatalog(keys);
			} catch {}
			return {
				ok: true,
				keys,
				ticks
			};
		} catch (error) {
			return {
				ok: false,
				keys: [],
				ticks,
				error: messageOf(error)
			};
		}
	}
	/**
	* Serve the routes from the last good listing, without touching the network.
	*
	* Called when {@link list} fails at start-up — almost always because the
	* 15-minute access token has expired while DSH was closed. The stored catalog
	* is the same data the last successful listing produced, so the model picker
	* is populated immediately and a restart no longer looks like "you must pick a
	* model again". `enabled` is re-read from the live selection, and only keys
	* still enabled are returned, so turning a key off in the console keeps taking
	* effect offline too.
	*
	* @returns the stored keys, or an empty array when nothing was ever listed.
	*/
	offlineKeys() {
		const stored = this.store.readCatalog();
		if (stored === void 0) return [];
		const enabled = this.store.read();
		const keys = stored.map((key) => ({
			...key,
			enabled: enabled.has(key.id)
		}));
		this.lastKeys = keys;
		return keys;
	}
	/**
	* Persist the per-model ticks.
	*
	* Split from {@link select} because the two choices are independent: a tick is
	* about which models a route serves, and a key choice is about which routes
	* exist at all.
	*
	* @param ticks - `route-ref -> model ids`.
	*/
	storeTicks(ticks) {
		this.store.writeModelTicks(ticks);
	}
	/**
	* Persist which keys DSH may use.
	*
	* Enabled ids are filtered against the account's live key list, so a key
	* deleted on the station cannot linger in the choice and quietly keep a
	* credential alive.
	*
	* @param ids - the keys the user ticked.
	* @returns the refreshed list with the new selection applied.
	*/
	async select(ids) {
		try {
			const data = await stationGet("/api/token/?p=1&size=100", (await ensureToken(this.tokenFile)).access_token ?? "");
			const items = Array.isArray(data.items) ? data.items : [];
			const known = new Set(items.map((item) => Number(item.id)));
			const requested = new Set(ids.filter((id) => known.has(id)));
			this.store.write(requested);
			return {
				ok: true,
				keys: items.map((item) => toView(item, requested))
			};
		} catch (error) {
			return {
				ok: false,
				keys: [],
				error: messageOf(error)
			};
		}
	}
	/**
	* Fetch one key's full value and hand it to the credentials store under the
	* ref a provider profile names.
	*
	* The value is returned to the caller so the Host entry can write it; it is
	* never logged and never crosses the Remote boundary.
	*
	* @param id - station key id.
	* @returns the secret plus the ref it was stored under.
	*/
	async materialize(id, ref, put) {
		try {
			const token = await ensureToken(this.tokenFile);
			const res = await fetch(`${API_BASE$3}/api/token/${String(id)}/key`, {
				method: "POST",
				headers: {
					Authorization: `Bearer ${token.access_token ?? ""}`,
					Accept: "application/json"
				}
			});
			let body;
			try {
				body = await res.json();
			} catch {
				return {
					ok: false,
					error: `station returned no JSON (HTTP ${String(res.status)})`
				};
			}
			const secret = body.data?.key;
			if (body.success !== true || typeof secret !== "string" || secret === "") return {
				ok: false,
				error: body.message ?? "the station returned no key value"
			};
			await put(ref, secret);
			return { ok: true };
		} catch (error) {
			return {
				ok: false,
				error: messageOf(error)
			};
		}
	}
};
/** Narrow one raw station record into the browser-safe view. */
function toView(item, enabled) {
	const row = item ?? {};
	const id = Number(row.id ?? 0);
	const limits = modelsOf(row.model_limits);
	return {
		id,
		name: typeof row.name === "string" ? row.name : "",
		masked: typeof row.key === "string" ? row.key : "",
		enabled: enabled.has(id),
		status: Number(row.status ?? 0),
		models: limits,
		modelLimited: row.model_limits_enabled === true,
		group: typeof row.group === "string" ? row.group : "",
		remainQuota: Number(row.remain_quota ?? 0),
		usedQuota: Number(row.used_quota ?? 0),
		unlimitedQuota: row.unlimited_quota === true,
		expiredAt: Number(row.expired_time ?? -1)
	};
}
/** Collapse an unknown throw into a sentence the UI can render. */
function messageOf(error) {
	if (error instanceof Error) return error.message;
	return String(error);
}
// src/host/key-routes.ts
/**
* The routes in the desktop profile that point at this station.
*
* Order matters only for readability: a key is matched against `names` first,
* then against `models`, and the first route that answers owns it.
*/
const KEY_ROUTES = [{
	ref: "KUAIMITU_QIANWEN_API_KEY",
	names: ["qianwen"],
	models: ["qwen3.8-flash"]
}, {
	ref: "KUAIMITU_API_KEY",
	names: ["dsh-all"],
	models: [
		"gpt-5.6-sol",
		"gpt-6-astra",
		"gpt-6.1-sol",
		"deepseek-v4-pro",
		"deepseek-v4.1-flash",
		"glm-5.3-flash"
	]
}];
/**
* Find the route that a given station key belongs to.
*
* A name match wins, because that is the user's own labelling. Only when the
* name is unknown does the model set decide — that keeps a renamed key working
* instead of silently dropping it.
*
* @param key - the key's name and the models the station reports for it.
* @returns the matching route, or undefined when no route serves this key.
*/
function routeOf(key) {
	const name = key.name.trim().toLowerCase();
	const byName = KEY_ROUTES.find((route) => route.names.includes(name));
	if (byName !== void 0) return byName;
	const models = new Set(key.models);
	return KEY_ROUTES.find((route) => route.models.some((model) => models.has(model)));
}
/** Every ref this plugin may write. */
const MANAGED_REFS = KEY_ROUTES.map((route) => route.ref);
/**
* Decide what to do with each route given the enabled keys.
*
* Pure on purpose: the Host can log or test this decision without touching a
* credential store, and there is exactly one place that answers "which refs
* should hold a value".
*
* @param keys - every key the account holds, with its enabled flag.
* @returns the ref to write for each enabled route, and the refs left alone because
* no enabled key claims them.
*/
function planCredentialWrites(keys) {
	const write = [];
	const claimed = /* @__PURE__ */ new Set();
	for (const key of keys) {
		if (!key.enabled) continue;
		const route = routeOf(key);
		if (route === void 0 || claimed.has(route.ref)) continue;
		claimed.add(route.ref);
		write.push({
			ref: route.ref,
			keyId: key.id
		});
	}
	return {
		write,
		clear: MANAGED_REFS.filter((ref) => !claimed.has(ref))
	};
}
// src/host/model-catalog.ts
/**
* Known shapes for the models this station serves.
*
* Only facts that cannot be discovered from the station are here: the station
* reports ids and a model-limit string, not context windows or modalities. A
* model absent from this table is still offered — it simply carries no declared
* window and defaults to text-only, which is the adapter's own default.
*/
const KNOWN_SHAPES = {
	"deepseek-v4-pro": { contextWindow: 1e6 },
	"deepseek-v4.1-flash": { contextWindow: 1e6 },
	"qwen3.8-flash": { contextWindow: 6e5 },
	"gpt-5.6-sol": { input: ["text", "image"] },
	"gpt-6-astra": { input: ["text", "image"] },
	"gpt-6.1-sol": { input: ["text", "image"] },
	"glm-5.3-flash": { input: ["text", "image"] }
};
/**
* Build one provider `models` entry from a station model id.
* @param id - the id the station advertises.
* @returns the entry, carrying whatever shape is known for it.
*/
function modelEntryOf(id) {
	const shape = KNOWN_SHAPES[id];
	return {
		id,
		name: id,
		...shape?.contextWindow === void 0 ? {} : { contextWindow: shape.contextWindow },
		...shape?.input === void 0 ? {} : { input: [...shape.input] }
	};
}
/**
* Compute each route's available and selected models.
*
* @param keys - the account's keys with their enabled flag.
* @param ticks - the user's per-model choice, as `route-ref -> model ids`.
* @returns one catalog per route that has an enabled key.
*/
function catalogOf(keys, ticks) {
	const catalogs = [];
	const claimed = /* @__PURE__ */ new Set();
	for (const key of keys) {
		if (!key.enabled) continue;
		const ref = refOf(key);
		if (ref === void 0 || claimed.has(ref)) continue;
		claimed.add(ref);
		const available = [...new Set(key.models)].sort((a, b) => a.localeCompare(b));
		const wanted = new Set(ticks[ref] ?? available);
		const selected = available.filter((model) => wanted.has(model));
		catalogs.push({
			ref,
			available,
			selected
		});
	}
	return catalogs;
}
/**
* The route a key belongs to.
*
* Duplicated from `key-routes` on purpose: that module answers the credential
* question and this one the catalog question, and they must be able to disagree
* loudly rather than share a mutable table.
*
* @param key - the key's name and the models the station reports.
* @returns the route's `apiKeyEnv`, or undefined when no route serves this key.
*/
function refOf(key) {
	const name = key.name.trim().toLowerCase();
	if (name === "qianwen") return "KUAIMITU_QIANWEN_API_KEY";
	if (name === "dsh-all") return "KUAIMITU_API_KEY";
	const models = new Set(key.models);
	if (models.has("qwen3.8-flash")) return "KUAIMITU_QIANWEN_API_KEY";
	return [
		"gpt-5.6-sol",
		"gpt-6-astra",
		"gpt-6.1-sol",
		"deepseek-v4-pro",
		"deepseek-v4.1-flash",
		"glm-5.3-flash"
	].some((model) => models.has(model)) ? "KUAIMITU_API_KEY" : void 0;
}
/**
* Turn a catalog into the `models` array a route's config should carry.
*
* The adapter rejects an empty list, so when nothing is ticked the first
* available model is served instead of none. That is a deliberate floor: the
* alternative is a config the adapter refuses, which would take the route — and
* every other route in the same section — down with it.
*
* @param catalog - the route's available/selected models.
* @returns the `models` list to write.
*/
function modelsToWrite(catalog) {
	return (catalog.selected.length > 0 ? catalog.selected : catalog.available.slice(0, 1)).map((id) => modelEntryOf(id));
}
// src/host/model-probe.ts
const PROBE_BASE_URL = "https://api.52pay.com/v1";
/** Levels DSH can expose besides `off`. */
const EFFORT_CANDIDATES = [
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
	"max"
];
const TEXT_PROBE_MAX_TOKENS = 1;
const IMAGE_PROBE_MAX_TOKENS = 24;
const PROBE_TIMEOUT_MS = 2e4;
/** 24x24 PNG: three horizontal bands — green, red, blue (top to bottom). */
const IMAGE_DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAIAAABvFaqvAAAAI0lEQVR4nGNgOMFAHTRq0Ig26D+V0KhBI9ugweimUYOGnEEAeBgUn3M2w9QAAAAASUVORK5CYII=";
const IMAGE_PROMPT = "This image has three horizontal bands. Reply with their colors top to bottom, comma separated.";
/** Pull a useful short message out of an upstream error body. */
function errorTextOf(body) {
	try {
		const parsed = JSON.parse(body);
		const error = parsed.error;
		if (typeof error === "string") return error;
		if (typeof error === "object" && error !== null) {
			const record = error;
			const message = typeof record.message === "string" ? record.message : "";
			if (message !== "") return message;
		}
		if (typeof parsed.message === "string" && parsed.message !== "") return parsed.message;
		if (typeof parsed.msg === "string" && parsed.msg !== "") return parsed.msg;
	} catch {}
	return body.replace(/\s+/g, " ").slice(0, 300);
}
function contentOf(parsed) {
	if (typeof parsed !== "object" || parsed === null) return "";
	const choices = parsed.choices;
	if (!Array.isArray(choices) || choices.length === 0) return "";
	const content = choices[0]?.message?.content;
	if (typeof content === "string") return content;
	if (Array.isArray(content)) return content.map((part) => {
		if (typeof part === "string") return part;
		if (typeof part === "object" && part !== null && typeof part.text === "string") return part.text;
		return "";
	}).join(" ");
	return "";
}
/** Total prompt + completion tokens reported by a successful response. */
function totalTokensOf(parsed) {
	if (typeof parsed !== "object" || parsed === null) return void 0;
	const usage = parsed.usage;
	if (typeof usage !== "object" || usage === null) return void 0;
	const record = usage;
	const total = record.total_tokens;
	if (typeof total === "number" && Number.isFinite(total) && total >= 0) return total;
	const prompt = record.prompt_tokens;
	const completion = record.completion_tokens;
	if (typeof prompt === "number" && Number.isFinite(prompt) && prompt >= 0 && typeof completion === "number" && Number.isFinite(completion) && completion >= 0) return prompt + completion;
}
/** Send one small non-streaming request and classify its answer. */
async function postProbe(options, body) {
	const doFetch = options.fetchImpl ?? fetch;
	const timeout = options.timeoutMs ?? PROBE_TIMEOUT_MS;
	let res;
	try {
		res = await doFetch(`${options.baseUrl ?? PROBE_BASE_URL}/chat/completions`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${options.apiKey}`
			},
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(timeout)
		});
	} catch (error) {
		return {
			kind: "error",
			message: `${error instanceof Error ? error.name : "Error"}: ${error instanceof Error ? error.message : String(error)}`
		};
	}
	let text;
	try {
		text = await res.text();
	} catch (error) {
		return {
			kind: "error",
			message: error instanceof Error ? error.message : String(error)
		};
	}
	if (res.status >= 200 && res.status < 300) try {
		const parsed = JSON.parse(text);
		if (parsed.error !== void 0 && parsed.error !== null) return {
			kind: "rejected",
			message: errorTextOf(text)
		};
		const tokens = totalTokensOf(parsed);
		return {
			kind: "accepted",
			content: contentOf(parsed),
			...tokens === void 0 ? {} : { tokens }
		};
	} catch {
		return {
			kind: "accepted",
			content: ""
		};
	}
	if (res.status === 400 || res.status === 422) return {
		kind: "rejected",
		message: errorTextOf(text)
	};
	return {
		kind: "error",
		message: `HTTP ${String(res.status)}: ${errorTextOf(text)}`
	};
}
/** True when the reply names the three bands in the correct order. */
function colorAnswerMatches(content) {
	const text = content.toLowerCase();
	const at = (words) => {
		let best = Infinity;
		for (const word of words) {
			const index = text.indexOf(word);
			if (index >= 0 && index < best) best = index;
		}
		return best;
	};
	const green = at(["green", "绿"]);
	const red = at(["red", "红"]);
	const blue = at(["blue", "蓝"]);
	return green !== Infinity && red !== Infinity && blue !== Infinity && green < red && red < blue;
}
/** Ask the model about a tiny three-colour PNG; true only on a correct answer. */
async function probeImage(options, acceptedEfforts, canDisableThinking) {
	const body = {
		model: options.model,
		stream: false,
		max_tokens: IMAGE_PROBE_MAX_TOKENS,
		messages: [{
			role: "user",
			content: [{
				type: "text",
				text: IMAGE_PROMPT
			}, {
				type: "image_url",
				image_url: {
					url: IMAGE_DATA_URL,
					detail: "low"
				}
			}]
		}]
	};
	if (options.thinkingFormat === "qwen") body.enable_thinking = false;
	else if (canDisableThinking) body.reasoning_effort = "none";
	else if (acceptedEfforts.includes("low")) body.reasoning_effort = "low";
	else if (acceptedEfforts.includes("minimal")) body.reasoning_effort = "minimal";
	const reply = await postProbe(options, body);
	if (reply.kind === "accepted") return {
		image: colorAnswerMatches(reply.content),
		...reply.tokens === void 0 ? {} : { tokens: reply.tokens }
	};
	if (reply.kind === "rejected") return {
		image: false,
		error: `image rejected: ${reply.message}`
	};
	return { error: `image probe failed: ${reply.message}` };
}
/**
* Probe one model. Never throws for a network failure: per-capability errors
* are returned in the result so the UI can show them without discarding a
* successful half of the probe.
*/
async function probeModelCapabilities(options) {
	const errors = [];
	const accepted = [];
	let definitive = 0;
	let canDisableThinking = false;
	let totalTokens = 0;
	let sawTokens = false;
	const countTokens = (reply) => {
		if (reply.kind === "accepted" && reply.tokens !== void 0) {
			totalTokens += reply.tokens;
			sawTokens = true;
		}
	};
	const textBody = (extra) => ({
		model: options.model,
		stream: false,
		max_tokens: TEXT_PROBE_MAX_TOKENS,
		messages: [{
			role: "user",
			content: "1"
		}],
		...extra
	});
	if (options.thinkingFormat === "qwen") {
		const reply = await postProbe(options, textBody({ enable_thinking: true }));
		countTokens(reply);
		if (reply.kind === "accepted") {
			accepted.push("low", "high");
			definitive += 1;
		} else if (reply.kind === "rejected") definitive += 1;
		else errors.push(`thinking: ${reply.message}`);
	} else {
		const offReply = await postProbe(options, textBody({ reasoning_effort: "none" }));
		countTokens(offReply);
		if (offReply.kind === "accepted") canDisableThinking = true;
		else if (offReply.kind === "error") errors.push(`none: ${offReply.message}`);
		for (const level of EFFORT_CANDIDATES) {
			const reply = await postProbe(options, textBody({ reasoning_effort: level }));
			countTokens(reply);
			if (reply.kind === "accepted") {
				accepted.push(level);
				definitive += 1;
			} else if (reply.kind === "rejected") definitive += 1;
			else errors.push(`${level}: ${reply.message}`);
		}
	}
	const result = {
		model: options.model,
		testedAt: (/* @__PURE__ */ new Date()).toISOString()
	};
	if (definitive > 0) result.efforts = accepted;
	const image = await probeImage(options, accepted, canDisableThinking);
	if (image.image !== void 0) result.image = image.image;
	if (image.tokens !== void 0) {
		totalTokens += image.tokens;
		sawTokens = true;
	}
	if (image.error !== void 0) errors.push(image.error);
	if (sawTokens) result.tokens = totalTokens;
	if (errors.length > 0) result.error = errors.join("; ").slice(0, 600);
	return result;
}
// src/host/model-capability-store.ts
/**
* Persistent results of the live model probes (`kmt-model-info.json`, beside
* the token file). The file holds descriptive capability facts only — no keys
* or tokens — and survives restarts so the model picker does not wait for a
* new probe before exposing the last verified efforts/image support.
*
* @module dsh-kmt-connect/host/model-capability-store
*/
function sanitize$2(value) {
	if (typeof value !== "object" || value === null) return void 0;
	const row = value;
	if (typeof row.model !== "string" || row.model === "") return void 0;
	const result = { model: row.model };
	if (Array.isArray(row.efforts)) result.efforts = row.efforts.filter((id) => typeof id === "string");
	if (typeof row.image === "boolean") result.image = row.image;
	if (typeof row.tokens === "number" && Number.isFinite(row.tokens) && row.tokens >= 0) result.tokens = row.tokens;
	if (typeof row.testedAt === "string") result.testedAt = row.testedAt;
	if (typeof row.error === "string") result.error = row.error;
	return result;
}
/** File-backed capability map keyed by upstream model id. */
var ModelCapabilityStore = class {
	path;
	constructor(tokenFile) {
		this.path = join(dirname(tokenFile), "kmt-model-info.json");
	}
	/** Read every stored record; a missing or damaged file reads as empty. */
	read() {
		try {
			if (!existsSync(this.path)) return {};
			const parsed = JSON.parse(readFileSync(this.path, "utf8"));
			if (typeof parsed !== "object" || parsed === null) return {};
			const models = parsed.models;
			if (typeof models !== "object" || models === null || Array.isArray(models)) return {};
			const out = {};
			for (const [id, value] of Object.entries(models)) {
				const clean = sanitize$2(value);
				if (clean !== void 0) out[id] = clean;
			}
			return out;
		} catch {
			return {};
		}
	}
	/** Merge one probe result into the file, preserving other models. */
	set(result) {
		const current = this.read();
		current[result.model] = result;
		this.write(current);
	}
	write(models) {
		const tmp = `${this.path}.tmp`;
		writeFileSync(tmp, `${JSON.stringify({
			version: 1,
			models
		}, null, 2)}\n`);
		renameSync(tmp, this.path);
	}
};
// src/host/model-price-store.ts
/**
* Persisted model-price views (`kmt-model-prices.json`, beside the token file).
*
* @module dsh-kmt-connect/host/model-price-store
*/
function finite(value) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : void 0;
}
function sanitizeTier(value) {
	if (typeof value !== "object" || value === null) return void 0;
	const row = value;
	if (typeof row.name !== "string") return void 0;
	const tier = { name: row.name };
	const input = finite(row.inputPerMillion);
	const output = finite(row.outputPerMillion);
	const cacheRead = finite(row.cacheReadPerMillion);
	const cacheWrite = finite(row.cacheWritePerMillion);
	if (input !== void 0) tier.inputPerMillion = input;
	if (output !== void 0) tier.outputPerMillion = output;
	if (cacheRead !== void 0) tier.cacheReadPerMillion = cacheRead;
	if (cacheWrite !== void 0) tier.cacheWritePerMillion = cacheWrite;
	return tier;
}
function sanitize$1(value) {
	if (typeof value !== "object" || value === null) return void 0;
	const row = value;
	if (typeof row.model !== "string" || row.model === "") return void 0;
	const result = { model: row.model };
	if (typeof row.summary === "string") result.summary = row.summary;
	if (typeof row.group === "string") result.group = row.group;
	if (typeof row.billingExpr === "string" && row.billingExpr !== "") result.billingExpr = row.billingExpr;
	if (typeof row.fetchedAt === "string") result.fetchedAt = row.fetchedAt;
	if (typeof row.error === "string") result.error = row.error;
	if (Array.isArray(row.tiers)) {
		const tiers = row.tiers.map(sanitizeTier).filter((tier) => tier !== void 0);
		if (tiers.length > 0) result.tiers = tiers;
	}
	return result;
}
/** File-backed price-view map keyed by model id. */
var ModelPriceStore = class {
	path;
	constructor(tokenFile) {
		this.path = join(dirname(tokenFile), "kmt-model-prices.json");
	}
	read() {
		try {
			if (!existsSync(this.path)) return {};
			const parsed = JSON.parse(readFileSync(this.path, "utf8"));
			if (typeof parsed !== "object" || parsed === null) return {};
			const models = parsed.models;
			if (typeof models !== "object" || models === null || Array.isArray(models)) return {};
			const out = {};
			for (const [id, value] of Object.entries(models)) {
				const clean = sanitize$1(value);
				if (clean !== void 0) out[id] = clean;
			}
			return out;
		} catch {
			return {};
		}
	}
	/** Replace the whole map so removed/unlisted models do not linger. */
	replace(models) {
		const tmp = `${this.path}.tmp`;
		writeFileSync(tmp, `${JSON.stringify({
			version: 1,
			models
		}, null, 2)}\n`);
		renameSync(tmp, this.path);
	}
};
// src/host/runtime-provider.ts
/** The upstream's OpenAI-compatible base URL. */
const BASE_URL = "https://api.52pay.com/v1";
/** Wire protocol every route here speaks. */
const API = "openai-completions";
/** Text-only models omit the image modality entirely. */
const TEXT = ["text"];
/** Both modalities, for a model the station tags `Vision`. */
const VISION = ["text", "image"];
/**
* Reasoning levels verified against the station for `deepseek-v4.1-flash`.
*
* The station's public pricing catalog only carries a coarse `Reasoning` tag;
* it does not list the accepted effort spellings. These were measured with
* tiny text requests against `https://api.52pay.com/v1/chat/completions`:
* every level below returned HTTP 200, and `reasoning_tokens` grew from 7
* (unparameterised/low) through 10 (medium), 15 (high) to 16 (xhigh/max).
*
* `off` is deliberately absent. DSH's documented `off` means "do not send a
* reasoning-effort parameter", which keeps the model's own default thinking
* behaviour and the pre-existing wire request. (The station also accepts the
* literal `"none"` and reports zero reasoning tokens, but binding `off` to it
* would silently change the default for every existing conversation.)
*
* A dated snapshot such as `deepseek-v4.1-flash-1017` inherits this map via
* {@link familyOf}, just as it inherits the family's input modalities and
* context window.
*/
const DEEPSEEK_FLASH_THINKING = {
	minimal: "minimal",
	low: "low",
	medium: "medium",
	high: "high",
	xhigh: "xhigh",
	max: "max"
};
/**
* Reasoning levels documented for `gpt-6.1-sol` by the station's DSH guide
* (`/clients/dsh`): off, low, medium, high, xhigh, max. The guide explicitly
* says not to offer `minimal` and that an empty `off` omits the parameter.
* Leaving `off` out of the map gives exactly that: pi-ai treats an absent
* `off` as supported and sends no `reasoning_effort` for it.
*/
const GPT_6_1_SOL_THINKING = {
	minimal: null,
	low: "low",
	medium: "medium",
	high: "high",
	xhigh: "xhigh",
	max: "max"
};
/** DSH effort ids that can be advertised besides `off`. */
const EFFORT_LEVELS = [
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
	"max"
];
/**
* Turn a probed list of accepted effort ids into pi-ai's explicit map.
*
* Every candidate is pinned: accepted levels carry their own wire spelling,
* the rest are `null` (not offered). `off` stays absent, which pi-ai reads as
* "supported, send no reasoning_effort". An empty accepted list yields no map
* at all, so a model that accepts no effort does not advertise reasoning.
*/
function thinkingMapOfEfforts(efforts) {
	const accepted = new Set(efforts);
	if (!EFFORT_LEVELS.some((level) => accepted.has(level))) return void 0;
	const map = {};
	for (const level of EFFORT_LEVELS) map[level] = accepted.has(level) ? level : null;
	return map;
}
/**
* Every model this station serves, with the shape the adapter needs.
*
* ## Where these numbers come from
*
* The station publishes capabilities as `tags` on its own catalog, via
* `GET /api/pricing` (authenticated with the site session, not the API key):
* `Vision`, `Reasoning`, `Tools`, `Files`, and a context marker such as `1M` or
* `128K`. Those tags — not the model name — are the authority here, because this
* file's earlier values were guessed from the name and several were wrong: three
* 1M models were declared at 262K, and `deepseek-v4.1-flash` was declared
* text-only although the station tags it `Vision` and the route was verified to
* accept an image (its `prompt_tokens` rose by the image's cost and the reply
* described the colour).
*
* Absent a tag, a model that the station lists but does not annotate keeps the
* conservative default from {@link modelSpecOf}. `qwen3.8-flash` is one such: the
* station tags it nothing, so its 600K window is this plugin's own measurement,
* not the station's word.
*
* `qwen3.8-flash` also carries an explicit thinking map because the station
* dispatches its thinking as `enable_thinking:false` rather than a
* reasoning-effort field. Without it an unparameterised request thinks by
* default and the summary budget is spent on hidden tokens.
*/
const MODEL_SPECS = {
	"gpt-5.6-sol": {
		input: VISION,
		contextWindow: 262144,
		maxTokens: 32768
	},
	"gpt-6-astra": {
		input: VISION,
		contextWindow: 1e6,
		maxTokens: 32768
	},
	"deepseek-v4-pro": {
		input: TEXT,
		contextWindow: 1e6,
		maxTokens: 32768
	},
	"deepseek-v4.1-flash": {
		input: VISION,
		contextWindow: 1e6,
		maxTokens: 32768,
		thinkingLevelMap: DEEPSEEK_FLASH_THINKING
	},
	"gpt-6.1-sol": {
		input: VISION,
		contextWindow: 1e6,
		maxTokens: 32768,
		thinkingLevelMap: GPT_6_1_SOL_THINKING
	},
	"glm-5.3-flash": {
		input: VISION,
		contextWindow: 1e6,
		maxTokens: 32768
	},
	"qwen3.8-flash": {
		input: TEXT,
		contextWindow: 6e5,
		maxTokens: 32768,
		thinkingLevelMap: {
			off: null,
			low: "low",
			high: "high"
		},
		compat: {
			thinkingFormat: "qwen",
			supportsReasoningEffort: false
		}
	}
};
/** Route identity per credential ref. */
const ROUTE_LABELS = {
	KUAIMITU_API_KEY: {
		provider: "kuaimitu",
		displayName: "kuaimitu"
	},
	KUAIMITU_QIANWEN_API_KEY: {
		provider: "kuaimitu-qianwen",
		displayName: "kuaimitu-qianwen"
	}
};
/**
* The declared family a station model id belongs to.
*
* The station ships dated snapshots of the same model — `deepseek-v4.1-flash`
* is served alongside `deepseek-v4.1-flash-1017` — and annotates only the base
* name in its catalog. Matching the longest declared key that this id extends
* with a `-` suffix lets a snapshot inherit the family's real window and
* modalities instead of dropping to the conservative default, which is what the
* `-1017` suffix used to cause: the model reported 262K and text-only while the
* family is tagged `Vision,1M` and the route was measured accepting an image.
*
* A prefix must end at a `-` boundary so `deepseek-v4` cannot claim
* `deepseek-v40`.
*
* @param id - the upstream model id.
* @returns the family key, or `undefined` when the id is unrelated.
*/
function familyOf(id) {
	let best;
	for (const key of Object.keys(MODEL_SPECS)) {
		if (!id.startsWith(`${key}-`)) continue;
		if (best === void 0 || key.length > best.length) best = key;
	}
	return best;
}
/**
* Build one model's full spec, tolerating a station model this table omits.
* @param id - the upstream model id.
* @returns the spec, inheriting a matching family's numbers before defaulting.
*/
function modelSpecOf(id, capabilities) {
	const known = MODEL_SPECS[id] ?? MODEL_SPECS[familyOf(id) ?? ""];
	const override = capabilities?.[id] ?? capabilities?.[familyOf(id) ?? ""];
	const input = override?.image === true ? [...VISION] : override?.image === false ? [...TEXT] : [...known?.input ?? TEXT];
	const thinkingLevelMap = override?.efforts !== void 0 ? thinkingMapOfEfforts(override.efforts) : known?.thinkingLevelMap;
	return {
		id,
		name: id,
		input,
		contextWindow: known?.contextWindow ?? 262144,
		maxTokens: known?.maxTokens ?? 32768,
		...thinkingLevelMap === void 0 ? {} : { thinkingLevelMap: { ...thinkingLevelMap } },
		...known?.compat === void 0 ? {} : { compat: { ...known.compat } }
	};
}
/**
* The routes to serve, given the models each enabled key may use.
*
* A route appears only when its ref is present and at least one model is
* assigned: the adapter refuses a route with no models, and offering models a
* key cannot call would fail at request time instead.
*
* @param assigned - `route ref -> model ids` to serve.
* @returns the route specs, in stable order.
*/
function routeSpecs(assigned, capabilities) {
	const specs = [];
	for (const ref of Object.keys(ROUTE_LABELS)) {
		const label = ROUTE_LABELS[ref];
		const models = assigned[ref];
		if (label === void 0 || models === void 0 || models.length === 0) continue;
		specs.push({
			provider: label.provider,
			displayName: label.displayName,
			ref,
			models: models.map((id) => modelSpecOf(id, capabilities))
		});
	}
	return specs;
}
/** No per-token pricing is knowable here; report zero like WorkBuddy does. */
const NO_COST = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0
};
/**
* Build the pi-ai model descriptor for one runtime model.
*
* @param model - the spec.
* @param route - the route id this model is reached by.
* @returns a descriptor `createProvider` can serve.
*/
function toPiModel(model, route) {
	return {
		id: model.id,
		name: model.name,
		api: API,
		provider: route,
		baseUrl: BASE_URL,
		input: [...model.input],
		cost: { ...NO_COST },
		contextWindow: model.contextWindow,
		maxTokens: model.maxTokens,
		reasoning: model.thinkingLevelMap !== void 0,
		...model.thinkingLevelMap === void 0 ? {} : { thinkingLevelMap: { ...model.thinkingLevelMap } },
		compat: {
			...model.compat ?? {},
			supportsReasoningEffort: model.compat?.supportsReasoningEffort ?? model.thinkingLevelMap !== void 0
		}
	};
}
/**
* The `auth` block a pi-ai provider needs.
*
* pi-ai requires `auth` to exist so it can describe where a credential would
* come from, but the key itself arrives per request through the adapter's
* `resolveApiKey` — pi-ai's `getClientApiKey` returns `options.apiKey` before
* consulting anything else. So this describe-only shape is what WorkBuddy uses
* too, and `resolve` is never the path that supplies a real key.
*/
function providerAuth() {
	return { apiKey: {
		name: "Kuaimitu API key",
		async resolve({ credential }) {
			const key = credential?.key;
			return key === void 0 || key.length === 0 ? void 0 : {
				auth: { apiKey: key },
				source: "kuaimitu"
			};
		}
	} };
}
// src/host/model-pricing.ts
const PRICING_URL = "https://api.52pay.com/api/pricing";
const EXCHANGE_RATE$2 = 6.9;
const TIER_NAMES = {
	peak: "峰时",
	off_peak: "谷时",
	standard: "标准",
	long_context: "长上下文"
};
/**
* Build price lookup requests for every model listed in any key's
* `model_limits`, whether or not that key is ticked for DSH use.
* The first key listing a model decides the group used for display.
*/
function priceRequestsOf(keys) {
	const requests = [];
	const seen = /* @__PURE__ */ new Set();
	for (const key of keys) for (const model of key.models) {
		if (seen.has(model)) continue;
		seen.add(model);
		requests.push({
			model,
			keyGroup: key.group
		});
	}
	return requests;
}
function finiteNumber(value) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : void 0;
}
/** Pick the effective group and its discount for one key. */
function resolveGroup(keyGroup, enableGroups, ratios) {
	const requested = (keyGroup ?? "").trim();
	if (requested !== "" && requested !== "auto" && ratios[requested] !== void 0) return {
		group: requested,
		ratio: ratios[requested]
	};
	let bestGroup;
	let bestRatio;
	for (const name of enableGroups) {
		if (name === "auto") continue;
		const ratio = ratios[name];
		if (ratio === void 0) continue;
		if (bestRatio === void 0 || ratio < bestRatio) {
			bestGroup = name;
			bestRatio = ratio;
		}
	}
	if (bestGroup !== void 0 && bestRatio !== void 0) return {
		group: bestGroup,
		ratio: bestRatio
	};
	if (ratios.auto !== void 0) return {
		group: "auto",
		ratio: ratios.auto
	};
	return {
		group: requested === "" ? "auto" : requested,
		ratio: 1
	};
}
function coefficientOf(formula, variable) {
	const match = new RegExp(`\\b${variable}\\s*\\*\\s*([0-9]+(?:\\.[0-9]+)?(?:[eE][+-]?\\d+)?)`).exec(formula);
	if (match === null) return void 0;
	const value = Number(match[1]);
	return Number.isFinite(value) ? value : void 0;
}
function cnyPerMillion(usdPerMillion, groupRatio) {
	if (usdPerMillion === void 0) return void 0;
	return Number((usdPerMillion * groupRatio * EXCHANGE_RATE$2).toFixed(4));
}
function tierOfFormula(name, formula, groupRatio) {
	const input = cnyPerMillion(coefficientOf(formula, "p"), groupRatio);
	const output = cnyPerMillion(coefficientOf(formula, "c"), groupRatio);
	const cacheRead = cnyPerMillion(coefficientOf(formula, "cr"), groupRatio);
	const cacheWrite = cnyPerMillion(coefficientOf(formula, "cc"), groupRatio);
	return {
		name,
		...input === void 0 ? {} : { inputPerMillion: input },
		...output === void 0 ? {} : { outputPerMillion: output },
		...cacheRead === void 0 || cacheRead === 0 ? {} : { cacheReadPerMillion: cacheRead },
		...cacheWrite === void 0 || cacheWrite === 0 ? {} : { cacheWritePerMillion: cacheWrite }
	};
}
/** Parse every `tier("name", linear_formula)` in a billing expression. */
function parseTiers(expression, groupRatio) {
	if (expression === void 0 || expression === "") return [];
	const tiers = [];
	const pattern = /tier\(\s*"([^"]+)"\s*,\s*([^()]*)\)/g;
	let match;
	while ((match = pattern.exec(expression)) !== null) {
		const name = match[1];
		const formula = match[2];
		if (name === void 0 || formula === void 0) continue;
		const tier = tierOfFormula(name, formula, groupRatio);
		if (tier.inputPerMillion !== void 0 || tier.outputPerMillion !== void 0) tiers.push(tier);
	}
	return tiers;
}
function fallbackTiers(raw, groupRatio) {
	const modelPrice = finiteNumber(raw.model_price);
	if (modelPrice !== void 0 && modelPrice > 0) return [{
		name: "按次",
		inputPerMillion: Number((modelPrice * groupRatio * EXCHANGE_RATE$2).toFixed(4))
	}];
	const modelRatio = finiteNumber(raw.model_ratio);
	if (modelRatio === void 0) return [];
	const input = cnyPerMillion(modelRatio * 2, groupRatio);
	const outputRatio = finiteNumber(raw.completion_ratio);
	const cacheRatio = finiteNumber(raw.cache_ratio);
	const cacheWriteRatio = finiteNumber(raw.create_cache_ratio);
	return [{
		name: "",
		...input === void 0 ? {} : { inputPerMillion: input },
		...input === void 0 || outputRatio === void 0 ? {} : { outputPerMillion: Number((input * outputRatio).toFixed(4)) },
		...input === void 0 || cacheRatio === void 0 || cacheRatio === 0 ? {} : { cacheReadPerMillion: Number((input * cacheRatio).toFixed(4)) },
		...input === void 0 || cacheWriteRatio === void 0 || cacheWriteRatio === 0 ? {} : { cacheWritePerMillion: Number((input * cacheWriteRatio).toFixed(4)) }
	}];
}
function formatNumber(value) {
	return value.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
}
function formatTier(tier) {
	const parts = [];
	if (tier.name === "按次") {
		if (tier.inputPerMillion !== void 0) return `按次 ¥${formatNumber(tier.inputPerMillion)}/次`;
	}
	if (tier.inputPerMillion !== void 0) parts.push(`输入 ¥${formatNumber(tier.inputPerMillion)}/M`);
	if (tier.outputPerMillion !== void 0) parts.push(`输出 ¥${formatNumber(tier.outputPerMillion)}/M`);
	if (tier.cacheReadPerMillion !== void 0) parts.push(`缓存读 ¥${formatNumber(tier.cacheReadPerMillion)}/M`);
	if (tier.cacheWritePerMillion !== void 0) parts.push(`缓存写 ¥${formatNumber(tier.cacheWritePerMillion)}/M`);
	if (parts.length === 0) return "";
	const name = TIER_NAMES[tier.name] ?? tier.name;
	return name === "" ? parts.join(" · ") : `${name}：${parts.join(" · ")}`;
}
/** Build one model's display view from one pricing-catalog entry. */
function buildView(model, raw, keyGroup, ratios, fetchedAt) {
	if (raw === void 0) return {
		model,
		fetchedAt,
		error: "未在定价目录中找到"
	};
	const group = resolveGroup(keyGroup, Array.isArray(raw.enable_groups) ? raw.enable_groups.filter((name) => typeof name === "string") : [], ratios);
	const expression = typeof raw.billing_expr === "string" ? raw.billing_expr : void 0;
	let tiers = parseTiers(expression, group.ratio);
	if (tiers.length === 0) tiers = fallbackTiers(raw, group.ratio);
	const summaryParts = tiers.map(formatTier).filter((part) => part !== "");
	if (summaryParts.length === 0) return {
		model,
		fetchedAt,
		group: group.group,
		error: "价格字段为空"
	};
	return {
		model,
		summary: `（${group.group} 分组）${summaryParts.join("；")}`,
		tiers,
		group: group.group,
		...expression === void 0 || expression === "" ? {} : { billingExpr: expression },
		fetchedAt
	};
}
/**
* Fetch the catalog once and build a display view for every requested model.
* A dated snapshot without its own catalog row falls back to its base family.
*/
async function refreshModelPrices(requests, fetchImpl = fetch) {
	const res = await fetchImpl(PRICING_URL, { signal: AbortSignal.timeout(2e4) });
	if (!res.ok) throw new Error(`pricing request failed: HTTP ${String(res.status)}`);
	const parsed = await res.json();
	if (!Array.isArray(parsed.data)) throw new Error("pricing response has no data array");
	const byName = /* @__PURE__ */ new Map();
	for (const entry of parsed.data) {
		if (typeof entry !== "object" || entry === null) continue;
		const raw = entry;
		if (typeof raw.model_name === "string") byName.set(raw.model_name, raw);
	}
	const ratios = {};
	if (typeof parsed.group_ratio === "object" && parsed.group_ratio !== null) for (const [name, value] of Object.entries(parsed.group_ratio)) {
		const ratio = finiteNumber(value);
		if (ratio !== void 0) ratios[name] = ratio;
	}
	const fetchedAt = (/* @__PURE__ */ new Date()).toISOString();
	const views = {};
	for (const request of requests) {
		if (views[request.model] !== void 0) continue;
		const raw = byName.get(request.model) ?? byName.get(familyOf(request.model) ?? "");
		views[request.model] = buildView(request.model, raw, request.keyGroup, ratios, fetchedAt);
	}
	return views;
}
// src/host/aux-usage-store.ts
/**
* Persisted auxiliary model-call usage (`kmt-aux-usage.json`, beside the token
* file). DSH records title-generation requests in the session log, and reports
* their token usage on the `llm/stream` chunk stream, but those calls are not
* part of `TurnTokenUsage`. This store remembers them so the browser can fold
* them into the causing turn's estimated cost.
*
* @module dsh-kmt-connect/host/aux-usage-store
*/
/** Bound the durable history so the file cannot grow without limit. */
const MAX_RECORDS = 2e3;
function count(value) {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : void 0;
}
function finiteTime(value) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : void 0;
}
function sanitize(value) {
	if (typeof value !== "object" || value === null) return void 0;
	const row = value;
	if (typeof row.sessionId !== "string" || row.sessionId === "") return void 0;
	if (typeof row.purpose !== "string" || row.purpose === "") return void 0;
	const parentSession = row.parentSession === void 0 ? void 0 : typeof row.parentSession === "string" && row.parentSession !== "" ? row.parentSession : void 0;
	if (row.parentSession !== void 0 && parentSession === void 0) return void 0;
	if (typeof row.provider !== "string" || row.provider === "") return void 0;
	if (typeof row.model !== "string" || row.model === "") return void 0;
	const startedAt = finiteTime(row.startedAt);
	const finishedAt = finiteTime(row.finishedAt);
	const inputTokens = count(row.inputTokens);
	const outputTokens = count(row.outputTokens);
	if (startedAt === void 0 || finishedAt === void 0 || inputTokens === void 0 || outputTokens === void 0) return void 0;
	const cacheReadTokens = row.cacheReadTokens === void 0 ? void 0 : count(row.cacheReadTokens);
	const cacheWriteTokens = row.cacheWriteTokens === void 0 ? void 0 : count(row.cacheWriteTokens);
	if (row.cacheReadTokens !== void 0 && cacheReadTokens === void 0) return void 0;
	if (row.cacheWriteTokens !== void 0 && cacheWriteTokens === void 0) return void 0;
	return {
		sessionId: row.sessionId,
		...parentSession === void 0 ? {} : { parentSession },
		purpose: row.purpose,
		provider: row.provider,
		model: row.model,
		startedAt,
		finishedAt,
		inputTokens,
		outputTokens,
		...cacheReadTokens === void 0 ? {} : { cacheReadTokens },
		...cacheWriteTokens === void 0 ? {} : { cacheWriteTokens }
	};
}
/** File-backed bounded list of auxiliary usage records. */
var AuxiliaryUsageStore = class {
	path;
	records = [];
	constructor(tokenFile) {
		this.path = join(dirname(tokenFile), "kmt-aux-usage.json");
		this.load();
	}
	/** All retained records, oldest first. */
	read() {
		return this.records;
	}
	/** Append one usage record and persist the bounded list. */
	add(record) {
		const clean = sanitize(record);
		if (clean === void 0) return;
		this.records.push(clean);
		if (this.records.length > MAX_RECORDS) this.records = this.records.slice(-2e3);
		const tmp = `${this.path}.tmp`;
		writeFileSync(tmp, `${JSON.stringify({
			version: 1,
			records: this.records
		}, null, 2)}\n`);
		renameSync(tmp, this.path);
	}
	load() {
		try {
			if (!existsSync(this.path)) return;
			const parsed = JSON.parse(readFileSync(this.path, "utf8"));
			if (typeof parsed !== "object" || parsed === null) return;
			const list = parsed.records;
			if (!Array.isArray(list)) return;
			const clean = [];
			for (const item of list) {
				const record = sanitize(item);
				if (record !== void 0) clean.push(record);
			}
			this.records = clean.slice(-2e3);
		} catch {
			this.records = [];
		}
	}
};
/** Normalize a provider usage sample into the auxiliary record buckets. */
function auxiliaryUsageOf(usage) {
	if (typeof usage !== "object" || usage === null) return void 0;
	const row = usage;
	const inputTokens = count(row.inputTokens);
	const outputTokens = count(row.outputTokens);
	if (inputTokens === void 0 || outputTokens === void 0) return void 0;
	const cacheReadTokens = row.cacheReadTokens === void 0 ? void 0 : count(row.cacheReadTokens);
	const cacheWriteTokens = row.cacheWriteTokens === void 0 ? void 0 : count(row.cacheWriteTokens);
	if (row.cacheReadTokens !== void 0 && cacheReadTokens === void 0) return void 0;
	if (row.cacheWriteTokens !== void 0 && cacheWriteTokens === void 0) return void 0;
	return {
		inputTokens,
		outputTokens,
		...cacheReadTokens === void 0 ? {} : { cacheReadTokens },
		...cacheWriteTokens === void 0 ? {} : { cacheWriteTokens }
	};
}
// src/host/aux-usage-capture.ts
/**
* Yield every chunk unchanged and invoke `onUsage` once with the last valid
* usage sample when the stream settles (normally, by error, or by early return).
* @param stream - wrapped model stream.
* @param onUsage - observer for the last provider usage sample.
* @returns the transparent chunk generator.
*/
async function* observeAuxiliaryStream(stream, onUsage) {
	let last;
	try {
		for await (const chunk of stream) {
			if (chunk.type === "usage") {
				const usage = auxiliaryUsageOf(chunk.usage);
				if (usage !== void 0) last = usage;
			}
			yield chunk;
		}
	} finally {
		if (last !== void 0) try {
			onUsage(last);
		} catch {}
	}
}
// src/shared/turn-cost.ts
/** Providers whose usage is billed to the Kuaimitu account. */
const KUAIMITU_PROVIDERS = /* @__PURE__ */ new Set(["kuaimitu", "kuaimitu-qianwen"]);
// src/host/today-stats.ts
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
const API_BASE$2 = "https://api.52pay.com";
const API_TIMEOUT_MS$2 = 15e3;
function todayWindow(now) {
	const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
	return {
		start: Math.floor(startOfDay.getTime() / 1e3),
		end: Math.floor(now.getTime() / 1e3)
	};
}
async function fetchQuota(accessToken, start, end, fetchImpl, timeoutMs) {
	try {
		const res = await fetchImpl(`${API_BASE$2}/api/log/self/stat?start_timestamp=${start}&end_timestamp=${end}`, {
			headers: { Authorization: `Bearer ${accessToken}` },
			signal: AbortSignal.timeout(timeoutMs)
		});
		let body;
		try {
			body = await res.json();
		} catch {
			body = {};
		}
		if (!body.success || body.data === void 0) return void 0;
		const quota = Number(body.data.quota ?? 0);
		return Number.isFinite(quota) && quota >= 0 ? quota : void 0;
	} catch {
		return;
	}
}
async function fetchRequestCount(accessToken, start, end, fetchImpl, timeoutMs) {
	try {
		const res = await fetchImpl(`${API_BASE$2}/api/log/self?p=1&page_size=1&type=2&start_timestamp=${start}&end_timestamp=${end}`, {
			headers: { Authorization: `Bearer ${accessToken}` },
			signal: AbortSignal.timeout(timeoutMs)
		});
		let body;
		try {
			body = await res.json();
		} catch {
			body = {};
		}
		if (!body.success || body.data === void 0) return void 0;
		const total = Number(body.data.total);
		return Number.isFinite(total) && total >= 0 ? Math.trunc(total) : void 0;
	} catch {
		return;
	}
}
/**
* Read today's consumed quota and consumption request count in parallel.
* @param accessToken - dashboard bearer token.
* @param options - test seams.
* @returns the available fields; failures stay undefined.
*/
async function fetchTodayStats(accessToken, options = {}) {
	const { start, end } = todayWindow(options.now ?? /* @__PURE__ */ new Date());
	const fetchImpl = options.fetchImpl ?? fetch;
	const timeoutMs = options.timeoutMs ?? API_TIMEOUT_MS$2;
	const [quota, requestCount] = await Promise.all([fetchQuota(accessToken, start, end, fetchImpl, timeoutMs), fetchRequestCount(accessToken, start, end, fetchImpl, timeoutMs)]);
	return {
		...quota === void 0 ? {} : { quota },
		...requestCount === void 0 ? {} : { requestCount }
	};
}
// src/host/daily-usage.ts
const API_BASE$1 = "https://api.52pay.com";
const API_TIMEOUT_MS$1 = 15e3;
const PAGE_SIZE = 100;
/** Run at most this many page requests at once, to stay gentle on the station. */
const CONCURRENCY = 4;
/** Safety cap: 60 pages × 100 rows = 6000 consumption rows. */
const MAX_PAGES = 60;
/** Same display conversion as `/api/user/self`: CNY = quota / 500000 × 6.9. */
const QUOTA_PER_UNIT$1 = 5e5;
const EXCHANGE_RATE$1 = 6.9;
function numberOrZero(value) {
	const n = Number(value ?? 0);
	return Number.isFinite(n) && n > 0 ? n : 0;
}
/** Local calendar date key (`YYYY-MM-DD`) for a Unix-seconds timestamp. */
function dayKeyOf(epochSeconds) {
	const d = /* @__PURE__ */ new Date(epochSeconds * 1e3);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** Local midnight of the day `daysAgo` calendar days before `now`. */
function midnightDaysAgo(now, daysAgo) {
	return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 0, 0, 0, 0);
}
/** Build the 30-day skeleton (oldest first, including today). */
function skeleton(now) {
	const start = Math.floor(midnightDaysAgo(now, 29).getTime() / 1e3);
	const end = Math.floor(now.getTime() / 1e3);
	const keys = [];
	const days = /* @__PURE__ */ new Map();
	for (let i = 29; i >= 0; i--) {
		const date = midnightDaysAgo(now, i);
		const key = dayKeyOf(Math.floor(date.getTime() / 1e3));
		keys.push(key);
		days.set(key, {
			date: key,
			quota: 0,
			cny: 0,
			promptTokens: 0,
			completionTokens: 0,
			tokens: 0,
			requests: 0
		});
	}
	return {
		start,
		end,
		keys,
		days
	};
}
function urlOf(page, start, end) {
	return `${API_BASE$1}/api/log/self?p=${page}&page_size=${PAGE_SIZE}&type=2&start_timestamp=${start}&end_timestamp=${end}`;
}
async function fetchPage(page, start, end, accessToken, fetchImpl, timeoutMs) {
	const res = await fetchImpl(urlOf(page, start, end), {
		headers: { Authorization: `Bearer ${accessToken}` },
		signal: AbortSignal.timeout(timeoutMs)
	});
	let body;
	try {
		body = await res.json();
	} catch {
		body = {};
	}
	if (!res.ok || body.success !== true || body.data === void 0) {
		const error = new Error(body.message || `daily usage failed: HTTP ${res.status}`);
		error.status = res.status;
		throw error;
	}
	const total = Number(body.data.total ?? 0);
	const items = Array.isArray(body.data.items) ? body.data.items : [];
	return {
		total: Number.isFinite(total) && total >= 0 ? Math.trunc(total) : 0,
		items
	};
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
async function fetchDailyUsage(accessToken, options = {}) {
	const now = options.now ?? /* @__PURE__ */ new Date();
	const fetchImpl = options.fetchImpl ?? fetch;
	const timeoutMs = options.timeoutMs ?? API_TIMEOUT_MS$1;
	const { start, end, keys, days } = skeleton(now);
	try {
		const first = await fetchPage(1, start, end, accessToken, fetchImpl, timeoutMs);
		const pageCount = Math.min(Math.ceil(first.total / PAGE_SIZE), MAX_PAGES);
		const items = [...first.items];
		let nextPage = 2;
		const workers = Array.from({ length: Math.min(CONCURRENCY, Math.max(0, pageCount - 1)) }, async () => {
			while (nextPage <= pageCount) {
				const result = await fetchPage(nextPage++, start, end, accessToken, fetchImpl, timeoutMs);
				items.push(...result.items);
			}
		});
		await Promise.all(workers);
		let matched = 0;
		for (const item of items) {
			const createdAt = Number(item.created_at);
			if (!Number.isFinite(createdAt) || createdAt < start || createdAt > end) continue;
			const point = days.get(dayKeyOf(createdAt));
			if (point === void 0) continue;
			matched++;
			const quota = numberOrZero(item.quota);
			const prompt = numberOrZero(item.prompt_tokens);
			const completion = numberOrZero(item.completion_tokens);
			point.quota += quota;
			point.promptTokens += prompt;
			point.completionTokens += completion;
			point.tokens += prompt + completion;
			point.requests += 1;
		}
		return {
			ok: true,
			days: keys.map((key) => {
				const point = days.get(key);
				return {
					...point,
					cny: Number((point.quota / QUOTA_PER_UNIT$1 * EXCHANGE_RATE$1).toFixed(2))
				};
			}),
			matched
		};
	} catch (error) {
		return {
			ok: false,
			error: error instanceof Error ? error.message : String(error),
			days: []
		};
	}
}
// src/host/balance-service.ts
const API_BASE = "https://api.52pay.com";
/** Public dashboard the sidebar card links to. */
const CONSOLE_URL = "https://api.52pay.com/console";
/** /api/status: quota per display unit. */
const QUOTA_PER_UNIT = 5e5;
/** /api/status: USD→CNY multiplier used by the console display. */
const EXCHANGE_RATE = 6.9;
/** Successful snapshots are cached briefly to avoid hammering the API. */
const CACHE_MS = 3e4;
/** The 30-day log is ~11 pages, so cache it longer than the balance snapshot. */
const DAILY_CACHE_MS = 6e5;
/** Minimum delay before a failed browser recovery may be retried. */
const RECOVERY_COOLDOWN_MS = 6e4;
/** Upper bound on one token exchange, so a stalled request frees the shared slot. */
const REFRESH_TIMEOUT_MS = 15e3;
/** Upper bound on a dashboard read, so a stall does not wedge the keep-alive path. */
const API_TIMEOUT_MS = 15e3;
/**
* How long before expiry a proactive renewal starts.
*
* Three minutes, not thirty seconds: the card polls every 60s, so a short window
* can be stepped over between two polls and the token then lapses unrefreshed.
* Three minutes guarantees several polls land inside it and the renewal completes
* while the session is still valid.
*/
const REFRESH_LEAD_MS = 18e4;
/**
* How often the Host checks whether a renewal is due.
*
* Only a token-file read happens on most ticks; the network call runs at most
* once per token lifetime (the guard adds a minimum interval and a failure
* backoff on top). This is what keeps the session alive when no plugin UI is
* mounted — the browser side only polls while the card or the composer readout is
* on screen, which is exactly when the user is least likely to be waiting.
*/
const KEEP_ALIVE_TICK_MS = 6e4;
/**
* Refresh the access token through the refresh cookie; save any rotated cookie.
* Throws an {@link HttpError} carrying the HTTP status when the server
* rejects the request, so auth failures can be told apart from outages.
*/
async function refreshToken(file, token) {
	if (!token.refresh_cookie) throw new Error("no refresh_cookie in token file — re-export the session from the browser");
	const res = await fetch(`${API_BASE}/api/user/auth/refresh`, {
		method: "POST",
		headers: { Cookie: `new_api_refresh=${token.refresh_cookie}` },
		signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS)
	});
	let body;
	try {
		body = await res.json();
	} catch {
		body = {};
	}
	if (!body.success) throw new HttpError(`refresh failed: ${body.message ?? String(res.status)}`, res.status);
	if (body.data) {
		token.access_token = body.data.access_token;
		token.expires_at = body.data.access_expires_at ?? body.data.expires_at;
		token.user = body.data.user;
	}
	const setCookie = res.headers.get("set-cookie");
	if (setCookie) {
		const match = /new_api_refresh=([^;]+)/.exec(setCookie);
		if (match?.[1]) token.refresh_cookie = match[1];
	}
	saveToken(file, token);
}
/**
* The one guarded refresher shared by balance reads and key listings.
*
* Both `load()` and `KeyService.ensureToken()` rotate the SAME single-use cookie.
* They must therefore go through ONE guard, otherwise their independent checks
* race each other with a stale cookie — the exact burst that produced the
* station's "登录太频繁" and a lost session. Built at module scope because there
* is one BalanceService (and one token file) per plugin instance.
*/
const guardedRefresh = createGuardedRefresh(refreshToken);
/** Query the dashboard user object with the given bearer token. */
async function fetchSelf(accessToken) {
	const res = await fetch(`${API_BASE}/api/user/self`, {
		headers: { Authorization: `Bearer ${accessToken}` },
		signal: AbortSignal.timeout(API_TIMEOUT_MS)
	});
	let body;
	try {
		body = await res.json();
	} catch {
		body = {};
	}
	if (!body.success || !body.data) throw new HttpError(`self failed: ${body.message ?? String(res.status)}`, res.status);
	const u = body.data;
	return {
		quota: Number(u.quota ?? 0),
		used_quota: Number(u.used_quota ?? 0),
		request_count: Number(u.request_count ?? 0)
	};
}
/**
* Revoke the dashboard session server-side. The revoke must be attempted with
* the current access token; failures are swallowed so local sign-out still
* proceeds on flaky networks.
*/
async function revokeSessionServerSide(accessToken) {
	if (!accessToken) return false;
	try {
		const res = await fetch(`${API_BASE}/api/user/auth/logout`, {
			method: "POST",
			headers: { Authorization: `Bearer ${accessToken}` },
			signal: AbortSignal.timeout(API_TIMEOUT_MS)
		});
		let body;
		try {
			body = await res.json();
		} catch {
			body = {};
		}
		return body.success === true;
	} catch {
		return false;
	}
}
/**
* Hand a URL to the operating system's default browser. Used only when the
* dedicated Kuaimitu browser profile cannot be reached at all.
* @param url - the absolute URL to open.
* @returns whether a launcher process was started.
*/
function openWithSystemBrowser(url) {
	const command = process.platform === "win32" ? {
		file: "cmd",
		args: [
			"/c",
			"start",
			"",
			url
		]
	} : process.platform === "darwin" ? {
		file: "open",
		args: [url]
	} : {
		file: "xdg-open",
		args: [url]
	};
	try {
		spawn(command.file, command.args, {
			stdio: "ignore",
			windowsHide: true,
			detached: true
		}).unref();
		return true;
	} catch {
		return false;
	}
}
/** Whether an error means the session itself is rejected (vs. a server outage). */ function isAuthFailure(error) {
	if (error instanceof HttpError) return error.status === 401 || error.status === 403;
	if (error instanceof Error) {
		if (/unauthorized|no refresh_cookie/i.test(error.message)) return true;
		if (error.code === "ENOENT") return true;
	}
	return false;
}
/**
* Remote service implementing `dshKmtConnect.getBalance()`,
* `refreshBalance()` and `logout()`. Registered under the Cordis key
* `dshKmtConnect`; the Host Loader resolves it by that name.
*/
var BalanceService = class extends TypertRemoteService {
	tokenFile;
	cache;
	dailyCache;
	lifetime = new AbortController();
	/** A browser login recovery is currently in flight. */
	recoveryActive = false;
	/** Aborts the in-flight recovery, e.g. when the user signs out mid-wait. */
	recoveryAbort;
	/** Earliest timestamp at which a failed recovery may be retried. */
	nextRecoveryAt = 0;
	/**
	* `Date.now()` of the last background revival attempt of a lapsed session.
	*
	* Throttles the exchange to one per {@link REVIVAL_INTERVAL_MS}; `0` means no
	* attempt has run yet, which allows the first one immediately.
	*/
	lastRevivalAt = 0;
	/** The user signed out; suppress the automatic browser popup until a manual refresh. */
	signedOut = false;
	/** API-key catalog and its enabled set; shares this service's token file. */
	keys;
	/** Persisted results of the live model capability probes. */
	capabilitiesStore;
	/** Persisted display views of the station's model price catalog. */
	pricesStore;
	/** Auxiliary model calls (title generation etc.) not in TurnTokenUsage. */
	auxUsageStore;
	/** child Session id -> parent Session id, captured when subagents are created. */
	subagentParents = /* @__PURE__ */ new Map();
	/**
	* Rebuilds the runtime routes from `ref -> model ids`.
	*
	* Installed by the registration module once the routes exist. Absent when the
	* Host serves no `llm` service, in which case a tick is still stored but no
	* route can reflect it.
	*/
	rebind;
	/**
	* Called after a key listing succeeds.
	*
	* Route registration needs the account's keys, which arrive over the network
	* and may fail the first time (an expired token at boot is ordinary). Without
	* this hook a single failed listing at startup would leave the routes
	* unregistered for the rest of the session, because nothing else would try
	* again. Installed by the entry point together with `rebind`.
	*/
	onKeysChanged;
	/** Called after a probe writes new model capabilities, so routes re-mount. */
	onCapabilitiesChanged;
	constructor(ctx) {
		super(ctx, BALANCE_SERVICE, { namespace: BALANCE_NAMESPACE });
		this.tokenFile = resolveTokenFile();
		this.keys = new KeyService({ tokenFile: this.tokenFile });
		this.capabilitiesStore = new ModelCapabilityStore(this.tokenFile);
		this.pricesStore = new ModelPriceStore(this.tokenFile);
		this.auxUsageStore = new AuxiliaryUsageStore(this.tokenFile);
		const onSessionCreated = ctx.on;
		ctx.effect(() => onSessionCreated("session/created", (session) => {
			const header = session?.header;
			if (header?.origin === "subagent" && typeof header.id === "string" && typeof header.parentSession === "string") {
				this.subagentParents.set(header.id, header.parentSession);
				if (this.subagentParents.size > 2e3) {
					const oldest = this.subagentParents.keys().next().value;
					if (oldest !== void 0) this.subagentParents.delete(oldest);
				}
			}
		}, { global: true }), "dsh-kmt-connect: subagent parent map");
		ctx.effect(() => ctx.on("llm/stream", (options, next) => {
			return this.interceptAuxiliaryStream(options, next);
		}, { global: true }), "dsh-kmt-connect: auxiliary usage");
		ctx.effect(() => () => {
			this.lifetime.abort();
		}, "dsh-kmt-connect: balance lifetime");
		ctx.effect(() => {
			const timer = setInterval(() => {
				this.keepAlive();
			}, KEEP_ALIVE_TICK_MS);
			timer.unref?.();
			return () => {
				clearInterval(timer);
			};
		}, "dsh-kmt-connect: session keep-alive");
		this.keepAlive();
	}
	/**
	* Renew the session and refresh the account snapshot, in the background.
	*
	* Runs on the keep-alive timer. Two guards keep it from becoming the burst the
	* station throttles:
	*
	*  - **only while the token is still valid** — a valid token proves the session
	*    works, so the exchange succeeds; an expired one would be refused and
	*    retrying it is what produced "登录太频繁". A dead session is left for the
	*    user to renew by hand;
	*  - **only when the renewal is due** — most ticks find a fresh token and stop
	*    after a file read.
	*
	* A successful renewal rewrites the token file, which also refreshes the stored
	* account object; the snapshot read afterwards brings `quota`/`requestCount`
	* up to date so the card is current without the user opening it.
	*/
	async keepAlive() {
		try {
			const token = loadToken(this.tokenFile);
			const renewal = decideRenewal({
				accessToken: token.access_token,
				expiresAt: token.expires_at ?? 0,
				now: Date.now() / 1e3,
				leadSeconds: REFRESH_LEAD_MS / 1e3,
				allowRecovery: false,
				recoveryActive: this.recoveryActive
			});
			if (renewal.renew) {
				await guardedRefresh(this.tokenFile, token);
				await this.load(false, true);
				return;
			}
			if (renewal.reason !== "expired") return;
			if (!allowExpiredRevival({
				failures: guardedRefresh.stats().failures,
				lastAttemptAt: this.lastRevivalAt,
				now: Date.now()
			})) return;
			this.lastRevivalAt = Date.now();
			await guardedRefresh(this.tokenFile, token);
			this.lastRevivalAt = 0;
			await this.load(false, true);
		} catch {}
	}
	/** The keys from the most recent successful listing (empty before the first). */
	lastKnownKeys() {
		return this.keys.knownKeys();
	}
	/**
	* Load the last good key catalog without any network access.
	*
	* Used by the boot path when the start-up listing fails — the ordinary case,
	* because the access token expires after 15 minutes and DSH is usually closed
	* longer than that. It makes the model picker survive a restart instead of
	* requiring the user to re-pick a model to trigger a retry.
	*
	* @returns the stored keys, or an empty array when nothing was ever listed.
	*/
	offlineKeys() {
		return this.keys.offlineKeys();
	}
	/**
	* Routes recoverable from the saved model ticks, without any network call.
	*
	* The first fallback the boot path tries when the listing fails, because it
	* needs nothing but `kmt-keys.json`. It is also the reason a restart can serve
	* models while the dashboard session is expired: the chat request authenticates
	* with the API key already in the credentials store, so it never needs the
	* balance session at all. Only the balance readout is unavailable.
	*
	* @returns `route-ref -> model ids` from the saved ticks.
	*/
	ticksAsAssignment() {
		return this.keys.ticksAsAssignment();
	}
	/** The per-model ticks the user last saved, as `route-ref -> model ids`. */
	lastKnownTicks() {
		return this.keys.knownTicks();
	}
	/** List the account's API keys (masked previews only). */
	async listApiKeys() {
		return this.withCapabilities(await this.readKeysAndPrices());
	}
	/** Last persisted price views, read by the Client to estimate turn costs. */
	getModelPrices() {
		return this.modelPrices();
	}
	/** Auxiliary model-call usage retained for client-side turn cost sums. */
	getAuxiliaryUsage() {
		return this.auxUsageStore.read();
	}
	/**
	* Observe auxiliary model calls (not ordinary conversation steps) so their
	* Kuaimitu usage can be folded into the triggering Turn's displayed cost.
	*/
	/** Resolve the parent Session of a subagent session, if any. */
	parentSessionOf(sessionId) {
		const cached = this.subagentParents.get(sessionId);
		if (cached !== void 0) return cached;
		try {
			const header = this.ctx.get("sessions")?.get(sessionId)?.header;
			if (header?.origin === "subagent" && typeof header.parentSession === "string") {
				this.subagentParents.set(sessionId, header.parentSession);
				return header.parentSession;
			}
		} catch {}
	}
	interceptAuxiliaryStream(options, next) {
		const purpose = typeof options.purpose === "string" ? options.purpose : void 0;
		const sessionId = typeof options.sessionId === "string" ? options.sessionId : void 0;
		const parentSession = sessionId === void 0 ? void 0 : this.parentSessionOf(sessionId);
		const isSubagent = parentSession !== void 0;
		if (sessionId === void 0 || !KUAIMITU_PROVIDERS.has(options.provider)) return next();
		if (!isSubagent && purpose === void 0) return next();
		const startedAt = Date.now();
		return observeAuxiliaryStream(next(), (usage) => {
			try {
				this.auxUsageStore.add({
					sessionId,
					...parentSession === void 0 ? {} : { parentSession },
					purpose: purpose ?? "subagent",
					provider: options.provider,
					model: options.model,
					startedAt,
					finishedAt: Date.now(),
					...usage
				});
			} catch {}
		});
	}
	/** Last persisted probe results, keyed by model id. */
	modelCapabilities() {
		return this.capabilitiesStore.read();
	}
	/** Last persisted model price views, keyed by model id. */
	modelPrices() {
		return this.pricesStore.read();
	}
	/** Attach the stored capability map to a listing result. */
	withCapabilities(result) {
		return {
			...result,
			capabilities: this.modelCapabilities(),
			prices: this.modelPrices()
		};
	}
	/**
	* Refresh the stored prices for every model just read from any key's
	* `model_limits`, including keys that are not ticked for DSH use.
	*
	* Pricing is display-only, so a failure here must not fail the key listing:
	* keep the previous catalog and let the listing succeed with its fresh key
	* and model data. With no listed models there is nothing to price, so clear
	* the stale catalog without calling the station.
	*/
	async refreshPricesForKeys(keys) {
		const requests = priceRequestsOf(keys);
		try {
			if (requests.length === 0) {
				this.pricesStore.replace({});
				return;
			}
			const prices = await refreshModelPrices(requests);
			this.pricesStore.replace(prices);
		} catch {}
	}
	/** Read the live key catalog, then refresh prices for all its model_limits members. */
	async readKeysAndPrices() {
		const listed = await this.keys.list();
		if (listed.ok) await this.refreshPricesForKeys(listed.keys);
		return listed;
	}
	/**
	* Run the tiny live probes for every currently ticked model, persist each
	* verdict as soon as it arrives, then let the route registration re-mount
	* with the refreshed metadata.
	*/
	async probeModelCapabilities() {
		const listed = await this.readKeysAndPrices();
		if (!listed.ok) return {
			ok: false,
			capabilities: this.modelCapabilities(),
			prices: this.modelPrices(),
			error: listed.error ?? "failed to list API keys"
		};
		const catalogs = catalogOf(listed.keys, listed.ticks);
		const credentials = this.credentials();
		let runTokens = 0;
		let sawRunTokens = false;
		for (const catalog of catalogs) {
			let apiKey;
			try {
				apiKey = (await credentials?.resolve(catalog.ref))?.value;
			} catch {
				apiKey = void 0;
			}
			for (const model of catalog.selected) {
				if (apiKey === void 0 || apiKey.length === 0) {
					const failed = {
						...this.modelCapabilities()[model] ?? { model },
						model,
						error: "API key is not synced to DSH; re-tick the key or run sync first"
					};
					this.capabilitiesStore.set(failed);
					continue;
				}
				const thinkingFormat = modelSpecOf(model).compat?.thinkingFormat === "qwen" ? "qwen" : "openai";
				try {
					const result = await probeModelCapabilities({
						model,
						apiKey,
						thinkingFormat
					});
					const merged = {
						...this.modelCapabilities()[model] ?? { model },
						...result,
						model
					};
					if (result.tokens === void 0) delete merged.tokens;
					this.capabilitiesStore.set(merged);
					if (result.tokens !== void 0) {
						runTokens += result.tokens;
						sawRunTokens = true;
					}
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					const failed = {
						...this.modelCapabilities()[model] ?? { model },
						model,
						error: message.slice(0, 600)
					};
					delete failed.tokens;
					this.capabilitiesStore.set(failed);
				}
			}
		}
		this.onCapabilitiesChanged?.();
		return {
			ok: true,
			capabilities: this.modelCapabilities(),
			prices: this.modelPrices(),
			...sawRunTokens ? { tokens: runTokens } : {}
		};
	}
	/**
	* Persist which keys DSH may use.
	*
	* The wire carries these as plain JSON (`source: 'json'` is passed through
	* undecoded), so the shape is validated here rather than by a codec.
	*
	* @param ids - the keys the user ticked.
	*/
	async selectApiKeys(ids) {
		if (!Array.isArray(ids) || ids.some((id) => typeof id !== "number" || !Number.isInteger(id) || id < 0)) return {
			keys: [],
			ok: false,
			error: "the key selection was not a list of key ids"
		};
		const selected = await this.keys.select(ids);
		if (selected.ok) await this.refreshPricesForKeys(selected.keys);
		return {
			...selected,
			prices: this.modelPrices()
		};
	}
	/**
	* Write each enabled key's value under the ref its route names.
	*
	* **Additive only.** An earlier version also cleared the refs of routes with no
	* enabled key, and that was wrong twice over: it deleted secrets the user had
	* put there (this plugin is not the only writer of `.credentials.yaml`), and it
	* ran against stale state after a restart, so a valid key could vanish between
	* two page loads. Removing a credential is now something the user does in the
	* station's console, not a side effect of opening a settings page.
	*
	* A route with no enabled key therefore keeps whatever credential it had, and
	* its models stay listed. That is the honest reading of "I did not ask for
	* this key to be removed".
	*/
	async syncApiKeys() {
		const listed = await this.readKeysAndPrices();
		if (!listed.ok) return this.withCapabilities(listed);
		const plan = planCredentialWrites(listed.keys);
		for (const target of plan.write) {
			const written = await this.keys.materialize(target.keyId, target.ref, (ref, value) => this.putCredential(ref, value));
			if (!written.ok) return this.withCapabilities({
				keys: listed.keys,
				ticks: listed.ticks,
				ok: false,
				error: written.error
			});
		}
		this.onKeysChanged?.();
		return this.withCapabilities(listed);
	}
	/**
	* Persist the per-model ticks and hand them to the runtime registration.
	*
	* A tick list is the user's choice of models. It is stored locally and then
	* pushed to whatever exposes `rebind`, which rebuilds the served catalog in
	* place — no configuration document is touched, so the Models page never
	* grows an editable profile for these routes.
	*
	* @param ticks - `route-ref -> model ids`; a missing ref means "all available".
	*/
	async applyModelTicks(ticks) {
		this.keys.storeTicks(ticks);
		const offline = this.keys.ticksAsAssignment();
		this.rebind?.(offline);
		const listed = await this.readKeysAndPrices();
		if (!listed.ok) return this.withCapabilities(listed);
		const catalogs = catalogOf(listed.keys, ticks);
		if (catalogs.length > 0) {
			const assigned = {};
			for (const catalog of catalogs) assigned[catalog.ref] = modelsToWrite(catalog).map((model) => model.id);
			this.rebind?.(assigned);
		}
		return this.withCapabilities(listed);
	}
	/**
	* Write one credential through the `credentials` service.
	*
	* Going through the service (rather than editing `.credentials.yaml`) keeps
	* its change notifications, so `llm-pi-ai` re-resolves the key for the next
	* request and the model list refreshes without a restart.
	*
	* @param ref - the reference name a provider profile names.
	* @param value - the secret.
	*/
	async putCredential(ref, value) {
		const credentials = this.credentials();
		if (credentials === void 0) throw new Error("the credentials service is unavailable; cannot store a key");
		await credentials.set(ref, value);
	}
	/**
	* The `credentials` service, as this plugin uses it.
	*
	* Deliberately exposes only `set` for writing and `resolve` for reading back:
	* this plugin writes credentials so its keys can serve models, and it never
	* removes one. `unset` was removed together with the reconciliation sweep that
	* used it — deleting a secret is the user's decision in the station's console,
	* not a side effect of a page load.
	*/
	credentials() {
		return this.ctx.get("credentials");
	}
	async getBalance() {
		return this.load(false, false);
	}
	/**
	* Explicit user refresh: bypasses the short read cache so the button always
	* re-reads the live session, and lets a dead session open the login browser.
	*/
	async refreshBalance() {
		this.dailyCache = void 0;
		return this.load(true, true);
	}
	/**
	* Read the last 30 days of daily token usage and CNY consumption.
	*
	* Kept separate from `getBalance` so the 60-second balance poll never pages
	* through the consumption log. The Client asks for it only while the chart is
	* visible; a short Host-side cache deduplicates the two mounted seats.
	*/
	async getDailyUsage() {
		const cached = this.dailyCache;
		if (cached !== void 0 && Date.now() - cached.at < DAILY_CACHE_MS) return cached.value;
		try {
			const result = await fetchDailyUsage(loadToken(this.tokenFile).access_token ?? "");
			if (result.ok) this.dailyCache = {
				at: Date.now(),
				value: result
			};
			return result;
		} catch (error) {
			if (isAuthFailure(error)) {
				const outcome = this.handleAuthFailure(false);
				return {
					ok: false,
					error: "error" in outcome ? outcome.error : "登录已失效",
					days: []
				};
			}
			return {
				ok: false,
				error: error instanceof Error ? error.message : String(error),
				days: []
			};
		}
	}
	/**
	* Open the Kuaimitu console in a browser. The dedicated `kmt-browser` profile
	* is used first so the page lands on the signed-in console; when neither that
	* browser nor its Edge binary is available the URL goes to the operating
	* system's default browser instead.
	*/
	async openConsole() {
		if (await openKuaimituConsole()) return { opened: true };
		return { opened: openWithSystemBrowser(CONSOLE_URL) };
	}
	/**
	* Read the dashboard through the local session.
	* @param allowRecovery - whether a dead session may open the login browser.
	* @param force - whether to bypass the short-lived snapshot cache.
	*/
	async load(allowRecovery, force) {
		const now = Date.now();
		if (!force && this.cache && now - this.cache.at < CACHE_MS) return {
			ok: true,
			value: this.cache.snapshot
		};
		if (this.recoveryActive) return {
			ok: false,
			error: "登录已失效，正在等待浏览器登录…",
			sessionValid: false,
			recovering: true
		};
		try {
			const token = loadToken(this.tokenFile);
			const expiresAt = token.expires_at ?? 0;
			if (decideRenewal({
				accessToken: token.access_token,
				expiresAt,
				now: now / 1e3,
				leadSeconds: REFRESH_LEAD_MS / 1e3,
				allowRecovery,
				recoveryActive: this.recoveryActive
			}).renew) {
				await guardedRefresh(this.tokenFile, token);
				Object.assign(token, loadToken(this.tokenFile));
			}
			const u = await fetchSelf(token.access_token ?? "");
			const todayStats = await fetchTodayStats(token.access_token ?? "");
			const cny = (units) => Number((units / QUOTA_PER_UNIT * EXCHANGE_RATE).toFixed(2));
			const snapshot = {
				balanceCny: cny(u.quota),
				usedCny: cny(u.used_quota),
				totalCny: cny(u.quota + u.used_quota),
				quota: u.quota,
				usedQuota: u.used_quota,
				todayUsedCny: todayStats.quota === void 0 ? 0 : cny(todayStats.quota),
				...todayStats.requestCount === void 0 ? {} : { todayRequestCount: todayStats.requestCount },
				requestCount: u.request_count,
				tokenExpiresAt: token.expires_at ?? 0,
				fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
				sessionValid: true
			};
			this.cache = {
				at: Date.now(),
				snapshot
			};
			this.signedOut = false;
			return {
				ok: true,
				value: snapshot
			};
		} catch (error) {
			if (isAuthFailure(error)) return this.handleAuthFailure(allowRecovery);
			const message = error instanceof Error ? error.message : String(error);
			if (/access_token|cookie|Bearer/i.test(message)) return {
				ok: false,
				error: "登录凭证已过期，点击刷新以重新登录快米兔",
				sessionValid: false,
				recovering: this.recoveryActive
			};
			if (error instanceof HttpError && error.status !== void 0) return {
				ok: false,
				error: `快米兔接口暂时不可用（HTTP ${error.status}），请稍后重试`,
				sessionValid: this.sessionPresent(),
				recovering: this.recoveryActive
			};
			return {
				ok: false,
				error: message,
				sessionValid: this.sessionPresent(),
				recovering: this.recoveryActive
			};
		}
	}
	/**
	* Sign out locally and revoke the server session. The token file is removed
	* so the next mount poll reports "no session" instead of a stale credential;
	* the `signedOut` flag keeps that mount poll from opening a browser.
	*/
	async logout() {
		this.recoveryAbort?.abort();
		let revoked = false;
		try {
			revoked = await revokeSessionServerSide(loadToken(this.tokenFile).access_token);
		} catch {
			revoked = false;
		}
		try {
			await import("node:fs").then((fs) => fs.promises.rm(this.tokenFile, { force: true }));
		} catch {}
		this.cache = void 0;
		this.dailyCache = void 0;
		this.nextRecoveryAt = 0;
		this.signedOut = true;
		return { revoked };
	}
	/** Whether a token file with a bearer token currently exists on disk. */
	sessionPresent() {
		try {
			const token = loadToken(this.tokenFile);
			return Boolean(token.access_token);
		} catch {
			return false;
		}
	}
	/** Route a dead session through the browser login recovery. */
	handleAuthFailure(allowRecovery) {
		const decision = decideAuthRecovery({
			allowRecovery,
			signedOut: this.signedOut,
			recoveryActive: this.recoveryActive,
			nextRecoveryAt: this.nextRecoveryAt,
			now: Date.now()
		});
		if (decision.kind === "recover") {
			this.signedOut = false;
			this.recoveryActive = true;
			this.nextRecoveryAt = Date.now() + RECOVERY_COOLDOWN_MS;
			this.runRecovery();
		}
		return {
			ok: false,
			error: decision.error,
			sessionValid: false,
			recovering: decision.kind === "recover" || this.recoveryActive
		};
	}
	/** Run the recovery in the background; never blocks the caller. */
	async runRecovery() {
		this.recoveryAbort?.abort();
		const controller = new AbortController();
		this.recoveryAbort = controller;
		try {
			if ((await recoverKuaimituSession({
				tokenFile: this.tokenFile,
				signal: AbortSignal.any([this.lifetime.signal, controller.signal])
			})).ok) {
				this.cache = void 0;
				this.nextRecoveryAt = 0;
				this.signedOut = false;
				this.readKeysAndPrices().then((listing) => {
					if (listing.ok) this.onKeysChanged?.();
				}).catch(() => {});
			}
		} catch {} finally {
			if (this.recoveryAbort === controller) this.recoveryAbort = void 0;
			this.recoveryActive = false;
		}
	}
};
// src/host/runtime-profile.ts
/**
* The request-image budgets the adapter reads off a resolved profile.
*
* ## Field names are the INTERNAL ones, not the config names
*
* `llm-pi-ai`'s `resolveProfiles()` reads a user configuration entry and renames
* two fields on the way out:
*
* ```js
* const { requestImageMaxBytes, ...rest } = source
* resolved.set(provider, { ...rest, ...requestImageMaxBytes === void 0 ? {} : { maxImageBytes: requestImageMaxBytes } })
* ```
*
* This plugin builds the profile map by hand and never goes through that
* function, so it must supply the *resolved* names. Supplying the config names
* silently leaves the internal field undefined, and `resolveImageRequestBudget`
* then computes `Math.floor(20MB / undefined / 4) * 3` → `NaN` → the image
* request dies with:
*
* > Image request maxImageBytes must be a positive integer.
*
* ## Why every field is listed
*
* `resolveImageRequestBudget` divides `maxRequestImageBytes` by
* `requestImageBudgetCount`, so a missing divisor poisons the result with `NaN`
* just as a missing cap does. Both are required for an image turn to work at all,
* which is what makes this a whole set rather than independent knobs.
*/
const REQUEST_IMAGE_BUDGETS = {
	/** Total bytes one request's images may occupy, before per-image allocation. */
	maxRequestImageBytes: 20971520,
	/**
	* How many images that total is split across.
	*
	* The config schema defaults this to 20; the hand-built profile must state it,
	* because a missing value is `undefined`, not 20.
	*/
	requestImageBudgetCount: 20,
	/** Pixel budget for one request's images. */
	requestImagePixelBudget: 4194304,
	/**
	* Per-image byte cap — the INTERNAL name (the config spelling
	* `requestImageMaxBytes` is renamed to this by `resolveProfiles`).
	*/
	maxImageBytes: 1048576
};
/** Default idle timeout, matching the adapter's own fallback. */
const STREAM_IDLE_TIMEOUT_MS = 3e5;
/**
* Build the profile map for one route.
*
* @param route - the route spec.
* @param provider - the assembled pi-ai provider serving it.
* @returns a one-entry map keyed by the route id.
*/
function toProfile(route, provider) {
	return /* @__PURE__ */ new Map([[route.provider, {
		provider: route.provider,
		displayName: route.displayName,
		streamIdleTimeoutMs: STREAM_IDLE_TIMEOUT_MS,
		...REQUEST_IMAGE_BUDGETS,
		configuredMaxTokens: /* @__PURE__ */ new Map(),
		modelErrors: /* @__PURE__ */ new Map(),
		piProvider: provider
	}]]);
}
// src/host/runtime-registration.ts
/**
* Register the Kuaimitu routes as runtime providers, WorkBuddy-style.
*
* ## The lifecycle this gives
*
* Everything here runs inside `ctx.effect()`, so the routes exist exactly while
* the plugin is enabled:
*
*  - enabling the plugin mounts an adapter for each route it can serve;
*  - disabling it runs the dispose functions, which withdraw both the adapter
*    and the directory entry, and the models leave the picker.
*
* Nothing is written to `cordis.patch.yml`, and nothing appears in the Models
* page as an editable profile — `settingsPath: []` makes the shell compute
* `removable: false`, so there is no 删除 button to press.
*
* ## Why a directory entry is still needed
*
* `registerAdapter` alone makes a route *callable* but not *listed*: the Models
* page renders what the configurable-provider directory holds. The entry
* supplies the label and, through its empty `settingsPath`, the fact that no
* user-editable document backs this route. `declared: false` keeps the 自定义
* tag off the row, which is what WorkBuddy shows.
*
* ## Why one adapter serves every route
*
* `PiAiAdapter` resolves a profile by provider id, so a single instance with all
* routes in its profile map is enough — and it must keep that map *by identity*,
* because `PiAiAdapter.current()` compares `config.profiles()` by reference to
* decide whether its memoized snapshot is stale. A fresh Map per call would
* rebuild the model collection on every request.
*
* @module dsh-kmt-connect/host/runtime-registration
*/
/** An inert pi-ai credential store: these routes own no on-disk lifecycle. */
const INERT_AUTH = {
	credentials: {
		async read() {},
		async list() {
			return [];
		},
		async modify() {
			throw new Error("dsh-kmt-connect: the kuaimitu routes have no pi-ai credential lifecycle");
		},
		async delete() {}
	},
	authContext: {
		async env() {},
		async fileExists() {
			return false;
		}
	}
};
/**
* Build the adapter covering every route, plus its held profile map.
*
* @param routes - the routes to serve.
* @param credentials - the service holding each route's key.
* @returns the adapter and the profile map it reads.
*/
function buildAdapter(routes, credentials, attachments) {
	const refOfRoute = new Map(routes.map((route) => [route.provider, route.ref]));
	const profiles = /* @__PURE__ */ new Map();
	for (const route of routes) {
		const provider = createProvider({
			id: route.provider,
			name: route.displayName,
			baseUrl: BASE_URL,
			auth: providerAuth(),
			models: route.models.map((model) => toPiModel(model, route.provider)),
			api: openAICompletionsApi()
		});
		for (const [key, value] of toProfile(route, provider)) profiles.set(key, value);
	}
	const resolveApiKey = async (provider) => {
		const ref = refOfRoute.get(provider);
		if (ref === void 0) return void 0;
		const value = (await credentials.resolve(ref))?.value;
		return value !== void 0 && value.length > 0 ? value : void 0;
	};
	return {
		adapter: new PiAiAdapter({
			profiles: () => profiles,
			resolveApiKey,
			auth: INERT_AUTH,
			resolveAttachments: attachments,
			resolveImageAccess: () => void 0,
			onReplayDegrade: () => void 0
		}),
		profiles
	};
}
/**
* Register the routes and return their disposer.
*
* Returning the disposer rather than installing it here is deliberate: a rebind
* must release the *previous* registration before mounting the next one, and the
* Host refuses a duplicate provider id (`DUPLICATE_DIRECTORY`). If the caller
* forgets, ticking a model would fail silently behind a caught rejection — so the
* ownership is handed over instead of being hidden.
*
* @param llm - the `llm` service.
* @param credentials - the service holding each route's key.
* @param routes - the routes to serve right now.
* @param settingsNs - the namespace the shell serves this plugin under.
* @param attachments - supplies the Host's durable store for image input.
* @returns a disposer that withdraws the adapter and the directory entries.
*/
function registerRuntimeRoutes(llm, credentials, routes, settingsNs, attachments = () => void 0) {
	if (routes.length === 0) return () => {};
	const { adapter } = buildAdapter(routes, credentials, attachments);
	const providers = routes.map((route) => route.provider);
	const releaseAdapter = llm.registerAdapter(providers, adapter);
	const releaseDirectory = llm.registerConfigurableProviders(routes.map((route) => ({
		provider: route.provider,
		displayName: route.displayName,
		settingsNs,
		settingsPath: [],
		declared: false
	})));
	return () => {
		releaseAdapter();
		if (typeof releaseDirectory === "function") releaseDirectory();
	};
}
// src/shared/entry-view.ts
/** How often the card re-checks while a browser login is pending. */
const RECOVERY_POLL_MS = 2500;
/**
* Hard cap on the waiting mode, aligned with the host's login timeout
* (`KMT_LOGIN_TIMEOUT_MS`). Past it the card stops polling and asks for a
* manual refresh instead of hammering the API forever.
*/
const RECOVERY_WAIT_MS = 3e5;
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
// src/index.ts
/** Package name, Client factory id and root Loader row id. */
const name = "dsh-kmt-connect";
/**
* Cordis services required before this plugin may activate.
*
* `llm` is required because the routes are registered through it; `typert` for
* the Remote boundary; `settings` because the Models page only renders a
* provider whose `settingsNs` exists in the settings service's namespace list —
* declaring it here is what makes `ctx.settings` reachable at all (WorkBuddy
* declares `['llm', 'settings']` for the same reason).
*/
const inject = [
	"typert",
	"llm",
	"settings"
];
/**
* The plugin's settings schema.
*
* ## Why a field is REQUIRED, not optional
*
* The Models page only renders a provider whose `settingsNs` appears in
* `settings.describe()`. That method builds its list with
*
* ```js
* const form = volatileForm(schema)
* if (form === void 0) return []        // this entry contributes NO namespace
* ...
* ns: entry.options.id
* ```
*
* and `volatileForm` returns `undefined` for an object whose projected field set
* is empty:
*
* ```js
* return Object.keys(dict).length === 0 ? void 0 : z.object(dict)
* ```
*
* So `z.object({})` — the schema an earlier attempt shipped — produced NO
* namespace at all, the models page found `namespaces.get('dsh-kmt-connect')`
* undefined, marked every route "not configured", and dropped them from the list.
* The trace confirmed it: `settingsNs-present=false count=33`.
*
* A field must ALSO be `.volatile()`; `volatileForm` only projects volatile
* nodes, so a plain field would be invisible to the form in the same way.
*
* ## The field is real
*
* `showComposerDock` toggles the balance readout under the composer — a genuine
* preference this plugin already owned implicitly, now surfaced where every other
* plugin's settings live.
*/
const Config = z.object({ showComposerDock: z.boolean().default(true).volatile().description("在输入框下方显示快米兔余额条") });
/**
* Append one line to `~/.dsh/kmt-trace.log`.
*
* This is TEMPORARY diagnostics, not part of the design: the registration's
* failure mode is silence, and neither the GUI nor the Host's stderr exposes
* where it stops. A line-per-step file is the only way to see it from outside.
* Remove this once the routes register reliably.
*
* @param step - what just happened.
*/
function trace(step) {
	try {
		const home = globalThis.process?.env?.USERPROFILE;
		if (home === void 0) return;
		import("node:fs").then((fs) => {
			fs.appendFileSync(`${home}/.dsh/kmt-trace.log`, `${(/* @__PURE__ */ new Date()).toISOString()} ${step}\n`);
		}).catch(() => void 0);
	} catch {}
}
/**
* The namespace the Host serves this plugin under.
*
* `ctx.fiber.entry` is added by the Loader, not by Cordis, so it is not in the
* public types and is absent when a plugin is mounted without a Loader row. The
* probe plus the documented fallback is the same pattern the first-party plugins
* use. The Models page looks the namespace up by **exact match**
* (`namespaces.get(entry.settingsNs)`), so a wrong value here would silently
* mark the route unconfigured.
*
* @param ctx - the plugin context.
* @returns the Loader row id, or the package name as a fallback.
*/
function settingsNamespaceOf(ctx) {
	const id = ctx.fiber?.entry?.options?.id;
	return typeof id === "string" && id !== "" ? id : name;
}
/**
* Mount the model routes, if the Host can serve them.
*
* A route is registered only when its key is enabled and the station reports at
* least one model for it: an empty catalog is one the adapter refuses, and
* offering models a key cannot call would fail at request time instead.
*
* Rebinding releases the previous registration first. The Host refuses a
* duplicate provider id, so mounting twice without releasing would throw
* `DUPLICATE_DIRECTORY` and leave the new ticks — and therefore the new model
* list — silently unapplied.
*
* @param ctx - the plugin context.
* @param balance - the service that owns the key catalog.
*/
async function mountRoutes(ctx, balance) {
	trace("mountRoutes:enter");
	const llm = ctx.llm;
	trace(`llm=${llm === void 0 ? "ABSENT" : "present"}`);
	if (llm === void 0) return;
	const settingsNs = settingsNamespaceOf(ctx);
	trace(`settingsNs=${settingsNs}`);
	/** The current registration's disposer, owned here so a rebind can replace it. */
	let disposeRoutes;
	ctx.effect(() => () => {
		disposeRoutes?.();
	}, "dsh-kmt-connect: kuaimitu routes");
	trace("effect installed");
	/**
	* The `credentials` service, resolved AT REQUEST TIME rather than now.
	*
	* This is the difference that matters. `credentials` is not always present when
	* a plugin activates — a trace showed `llm=present creds=ABSENT`, and treating
	* that as fatal meant the routes were never registered at all.
	*
	* Crucially it must NEVER throw. `PiAiAdapter.listModels` swallows only a
	* `LlmError` with code `MISSING_CREDENTIAL`; any other rejection is rethrown,
	* which fails the model listing and hides the provider from the settings page.
	* So an absent service here resolves to `undefined` — the same shape as "no key
	* yet" — and the adapter simply lists no models until the service appears.
	*/
	const credentials = { async resolve(ref) {
		const service = balance.credentials();
		if (service === void 0) return void 0;
		try {
			return await service.resolve(ref);
		} catch {
			return;
		}
	} };
	const mount = (assigned) => {
		const routes = routeSpecs(assigned, balance.modelCapabilities());
		trace(`mount routes=${routes.map((route) => route.provider).join(",")}`);
		disposeRoutes?.();
		disposeRoutes = void 0;
		if (routes.length === 0) return;
		try {
			disposeRoutes = registerRuntimeRoutes(llm, credentials, routes, settingsNs, () => {
				return ctx.get?.("attachments");
			});
		} catch (error) {
			trace(`register-threw ${error instanceof Error ? `${error.name}:${error.message}` : String(error)}`);
			return;
		}
		const probe = llm;
		trace(`directory=${(probe.listConfigurableProviders?.() ?? []).map((e) => e.provider).join(",") || "(empty)"}`);
		trace(`adapters=${(probe.listProviders?.() ?? []).map((e) => e.id).join(",") || "(empty)"}`);
		const viaProperty = ctx.settings;
		const viaGetter = ctx.get?.("settings");
		trace(`settings-access prop=${viaProperty === void 0 ? "ABSENT" : "present"} get=${viaGetter === void 0 ? "ABSENT" : "present"}`);
		const settings = viaProperty ?? viaGetter;
		try {
			const described = settings?.describe?.({ redactSecrets: true });
			const nsList = (Array.isArray(described) ? described : []).map((row) => String(row?.ns ?? "?"));
			trace(`settingsNs-present=${String(nsList.includes(settingsNs))} count=${nsList.length}`);
			trace(`namespaces=${nsList.join(",") || "(empty)"}`);
		} catch (error) {
			trace(`describe-threw ${String(error)}`);
		}
		const store = ctx.get?.("attachments");
		trace(`attachments=${store === void 0 ? "ABSENT" : "present"}`);
		trace("registered");
	};
	/** Compute `ref -> model ids` from whatever the key service currently holds. */
	const assignment = () => {
		const assigned = {};
		for (const catalog of catalogOf(balance.lastKnownKeys(), balance.lastKnownTicks())) assigned[catalog.ref] = modelsToWrite(catalog).map((model) => model.id);
		return assigned;
	};
	const listed = await balance.listApiKeys();
	trace(`listed ok=${String(listed.ok)} keys=${listed.keys?.length ?? 0} err=${listed.error ?? ""}`);
	if (listed.ok) mount(assignment());
	else {
		const fromTicks = balance.ticksAsAssignment();
		const tickCount = Object.keys(fromTicks).length;
		trace(`offline-ticks refs=${tickCount} ${Object.keys(fromTicks).join(",")}`);
		if (tickCount > 0) mount(fromTicks);
		else {
			const offline = balance.offlineKeys();
			trace(`offline-fallback keys=${offline.length}`);
			if (offline.length > 0) mount(assignment());
		}
	}
	balance.rebind = (next) => {
		mount(next);
	};
	balance.onKeysChanged = () => {
		mount(assignment());
	};
	balance.onCapabilitiesChanged = () => {
		mount(assignment());
	};
}
function apply(ctx) {
	ctx.typert.register({
		package: "dsh-kmt-connect",
		face: "host",
		schemas: [],
		model: {
			services: [],
			events: [],
			objects: []
		},
		invocations: BALANCE_DESCRIPTORS
	});
	mountRoutes(ctx, new BalanceService(ctx)).catch((error) => {
		ctx.logger?.warn?.("dsh-kmt-connect: route mount failed: %s", String(error));
	});
}
export { Config, ENTRY_NOTE_KEYS, INITIAL_ENTRY_VIEW, MODEL_SPECS, RECOVERY_POLL_MS, RECOVERY_WAIT_MS, ROUTE_LABELS, apply, decideAuthRecovery, inject, name, openKuaimituConsole, reduceEntry, routeSpecs, toPiModel };
