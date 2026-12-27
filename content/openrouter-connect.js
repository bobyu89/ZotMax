/*
 * ZotMax — 「連接 OpenRouter」: an OpenRouter API key by signing in, without copying one.
 *
 * OAuth PKCE as in https://openrouter.ai/docs/guides/overview/auth/oauth: the browser opens
 * openrouter.ai/auth with a SHA-256 challenge, the student signs in and presses Authorize, the browser comes
 * back to http://localhost:<free port>/openrouter?code=…&state=…, and ZotMax exchanges the code (plus the
 * verifier, which never left this process) for a key. When the browser can't come back, the student pastes the
 * code, the address or a key (paste()).
 *
 * createConnector(deps) is one connection: at most one pending request, all of it in memory.
 *   states  idle → waiting → exchanging → connected;  back to waiting (with a reason) after a failure that a new
 *           try can fix; idle after cancel(), the 10 minutes, or shutdown.
 * A request that is not ours (wrong state, no code, a refusal, which OpenRouter sends without the state) never
 * ends or changes the pending one: it only gets an answer page and, for a refusal, a notice.
 * Nothing here logs: addresses, codes, the verifier and the key must not reach Zotero's debug output.
 */
(function (root, factory) {
	const api = factory();
	if (typeof module === "object" && module.exports) module.exports = api;
	else (root.ZB = root.ZB || {}).openrouterConnect = api;
})(this, function () {
	const SITE = "https://openrouter.ai";
	const API = "https://openrouter.ai/api/v1";
	const PATH = "/openrouter";
	const LABEL = "ZotMax";
	const WAIT_MS = 10 * 60 * 1000;
	const FETCH_MS = 30 * 1000;
	const SAVE_MS = 60 * 1000;
	const PRIVACY_URL = "https://openrouter.ai/settings/privacy";

	const TEXT = {
		okTitle: "連上了",
		ok: "OpenRouter 已經接到你的 Zotero。這個分頁可以關掉，回到 Zotero 繼續。",
		noTitle: "還沒連上",
		denied: "你在 OpenRouter 沒有同意連接，所以什麼都沒有改。要連接的話，在 Zotero 按「再打開一次」。",
		foreign: "這個網址不是你剛剛在 Zotero 開始的連接。回到 Zotero，再按一次「連接 OpenRouter」。",
		notFound: "這裡沒有網頁。",
		// Reasons: shown in the browser and in the start window
		codeExpired: "授權碼過期了（10 分鐘內有效）。在 Zotero 按「再打開一次」就好。",
		codeRefused: "OpenRouter 不接受這組授權碼：它可能已經用過，或不是這次連接的。在 Zotero 按「再打開一次」。",
		network: "ZotMax 連不到 OpenRouter。確認電腦有上網，再到 Zotero 按「重試」。",
		busy: "OpenRouter 現在很忙。等一分鐘，再到 Zotero 按「重試」。",
		answer: "OpenRouter 的回覆看不懂，沒有拿到 key。在 Zotero 按「再打開一次」。",
		save: "key 拿到了，但存不進 Zotero。到 Zotero 按「重試」；還是不行就重開 Zotero。",
		timeout: "等了 10 分鐘還沒完成，先停下來了。再按一次「連接 OpenRouter」。",
		cancelled: "已取消，什麼都沒有改。",
		listen: "這台電腦不讓 ZotMax 接收瀏覽器的回覆。請改用「顯示授權碼」，再把授權碼貼回來。",
		launch: "瀏覽器沒有打開。按「複製網址」，自己貼到瀏覽器。",
		pasteEmpty: "還沒貼上內容。",
		pasteUnknown: "這看起來不是授權碼。請把 OpenRouter 畫面上的授權碼整段複製，再貼一次。",
		pasteForeign: "這個網址是之前那一次的。請用最新打開的 OpenRouter 分頁。",
		pasteLate: "這次連接已經結束。先按「連接 OpenRouter」，再貼新的授權碼。",
	};

	function text(key) {
		return TEXT[key] || TEXT.answer;
	}

	// ---------- PKCE ----------

	function base64url(bytes) {
		let s = "";
		for (let b of new Uint8Array(bytes)) s += String.fromCharCode(b);
		return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
	}

	const randomToken = crypto => base64url(crypto.getRandomValues(new Uint8Array(32)));

	/** base64url(SHA-256(verifier)), method S256. */
	async function challengeOf(crypto, verifier) {
		return base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
	}

	/**
	 * The page the student signs in on. Without `callback` OpenRouter shows the code on the screen instead.
	 * limit (US$) and expiration ("180-days"…) only prefill the form; left out: no limit, no expiry.
	 */
	function authURL({ site = SITE, callback, challenge, state, label = LABEL, limit, expiration }) {
		let q = new URLSearchParams();
		if (callback) q.set("callback_url", callback);
		q.set("code_challenge", challenge);
		q.set("code_challenge_method", "S256");
		q.set("key_label", label);
		if (callback) q.set("state", state);
		if (limit) q.set("limit", String(limit));
		if (expiration) q.set("expiration", expiration);
		return `${site}/auth?${q}`;
	}

	// ---------- What came back ----------

	function sameText(a, b) {
		a = String(a || "");
		b = String(b || "");
		let diff = a.length ^ b.length;
		for (let i = 0; i < b.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
		return diff === 0;
	}

	/** A code is an opaque word; anything with spaces or odd characters is not one. */
	const CODE = /^[\w.~+/=-]{8,512}$/;
	const KEY = /^sk-or-[\w-]{16,}$/;

	/** The callback's query → { kind: "code", code } | { kind: "denied" } | { kind: "foreign" }. */
	function readCallback(params, state) {
		let code = params.get("code") || "";
		// OpenRouter sends no state with a refusal: it can come from anybody, so it must not end anything
		if (!code) return { kind: params.get("error") ? "denied" : "foreign" };
		if (!sameText(params.get("state"), state) || !CODE.test(code)) return { kind: "foreign" };
		return { kind: "code", code };
	}

	/** What the student pasted: a key, the code from the screen, or the address the browser could not open. */
	function readPasted(pasted, state) {
		let s = String(pasted || "").trim().replace(/^["'\u300c\u300e]+|["'\u300d\u300f]+$/g, "").trim();
		if (!s) return { kind: "bad", reason: "pasteEmpty" };
		if (KEY.test(s)) return { kind: "key", key: s };
		if (/^(https?:\/\/)?(localhost|127\.0\.0\.1)[:/]/i.test(s)) {
			let q = s.indexOf("?");
			let got = readCallback(new URLSearchParams(q < 0 ? "" : s.slice(q + 1).split("#")[0]), state);
			return got.kind === "code" ? got : { kind: "bad", reason: "pasteForeign" };
		}
		return /^sk-/.test(s) || !CODE.test(s) ? { kind: "bad", reason: "pasteUnknown" } : { kind: "code", code: s };
	}

	// ---------- OpenRouter ----------

	function fail(reason, retry) {
		let e = new Error(reason);
		e.reason = reason;
		e.retry = !!retry;
		return e;
	}

	async function request(deps, url, init) {
		let timer;
		let late = new Promise((_, reject) => {
			timer = deps.setTimeout(() => reject(fail("network", true)), deps.fetchMs || FETCH_MS);
		});
		let go = (async () => {
			let res = await deps.fetch(url, Object.assign({ credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" }, init));
			let json = null;
			try {
				json = JSON.parse(await res.text());
			}
			catch (e) {}
			return { res, json };
		})();
		go.catch(() => {});
		try {
			return await Promise.race([go, late]);
		}
		catch (e) {
			// fetch's own message can hold the address: only our reason goes on
			throw e && e.reason ? e : fail("network", true);
		}
		finally {
			deps.clearTimeout(timer);
		}
	}

	/** Code + verifier → key. Throws { reason, retry }. */
	async function exchange(deps, code, verifier) {
		let { res, json } = await request(deps, `${deps.api || API}/auth/keys`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
		});
		if (res.ok) {
			let key = String((json && json.key) || "").trim();
			if (!KEY.test(key)) throw fail("answer");
			return key;
		}
		if (res.status === 429 || res.status >= 500) throw fail("busy", true);
		// A web page: the network answered, not OpenRouter; the code is still good
		if (!json) throw fail("network", true);
		let msg = String((json.error && json.error.message) || "");
		throw fail(/expired/i.test(msg) ? "codeExpired" : "codeRefused");
	}

	/**
	 * Does the key work, and what will stop a free model? GET /key costs nothing and uses none of the 50 daily
	 * free requests. { ok: true|false|null, message?, free: { used, limit, remaining }|null, noFreeTraining,
	 * zdr, expiresAt }; ok null = OpenRouter did not say: reason "network" (offline), "busy" (too many asked from one
	 * classroom network) or "blocked" (the school's or hospital's network answered instead).
	 */
	async function inspectKey(deps, key) {
		let got;
		try {
			got = await request(deps, `${deps.api || API}/key`, { headers: { Authorization: `Bearer ${key}` } });
		}
		catch (e) {
			return { ok: null, reason: e.reason };
		}
		let { res, json } = got;
		// Not OpenRouter's own answer (it is always JSON): a web page of the school's or hospital's network
		if (!json && res.status < 500 && res.status !== 429) return { ok: null, reason: "blocked" };
		if (json && (res.status === 401 || res.status === 403)) return { ok: false, reason: /expired/i.test(JSON.stringify(json)) ? "keyExpired" : "keyRefused" };
		let d = json && json.data;
		if (!res.ok || !d) return { ok: null, reason: "busy" };
		let policy = d.data_policy || {};
		return {
			ok: true,
			free: d.free_model_daily_requests || null,
			// The account's privacy setting that leaves openrouter/free few or no models (see PRIVACY_URL)
			noFreeTraining: policy.free_model_training_disabled === true,
			zdr: !!(policy.zdr_required && policy.zdr_required.other),
			expiresAt: d.expires_at || null,
		};
	}

	// ---------- The answer page ----------

	const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

	function page({ ok, body, lang, nonce }) {
		let zh = /^zh/i.test(lang || "");
		let title = text(ok ? "okTitle" : "noTitle");
		// The script takes the code out of the address bar; by then it is used up anyway
		return `<!DOCTYPE html>
<html lang="${zh ? "zh-Hant-TW" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><title>${esc(title)} · ZotMax</title>
<style nonce="${nonce}">body{margin:0;min-height:100vh;display:grid;place-items:center;font:18px/1.7 system-ui,"PingFang TC","Microsoft JhengHei","Noto Sans TC",sans-serif;background:Canvas;color:CanvasText}
main{max-width:32em;padding:2em}h1{font-size:1.6em;line-height:1.3;margin:0 0 .5em}p{margin:0}small{display:block;margin-top:2em;opacity:.7}</style></head>
<body><main><h1>${ok ? "✓ " : ""}${esc(title)}</h1><p role="status">${esc(body)}</p><small>ZotMax · Zotero</small></main>
<script nonce="${nonce}">history.replaceState(null,"",location.pathname)</script></body></html>`;
	}

	function answer(crypto, status, { ok, body, lang }) {
		let nonce = randomToken(crypto).slice(0, 22);
		return {
			status,
			headers: {
				"Content-Type": "text/html; charset=utf-8",
				"Cache-Control": "no-store",
				"Referrer-Policy": "no-referrer",
				"X-Content-Type-Options": "nosniff",
				"Cross-Origin-Resource-Policy": "same-origin",
				"Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
			},
			body: page({ ok, body, lang, nonce }),
		};
	}

	// ---------- One connection ----------

	/**
	 * deps:
	 *   listen(handler)   → { port, close() }; handler({ method, target, host }) → Promise<answer()>
	 *   fetch, crypto, setTimeout, clearTimeout
	 *   launch(url)       opens the browser (Zotero.launchURL)
	 *   saveKey(key)      async: login manager + llm.provider; called once, only when there is a key
	 *   language()        "zh-TW" | "en-US"
	 *   onChange({ state, reason })
	 *   focus()           bring the start window back in front (optional)
	 *   site, api, waitMs, fetchMs   for tests
	 */
	function createConnector(deps) {
		let pending = null;
		let state = "idle";
		let reason = "";

		function set(next, why = "") {
			state = next;
			reason = why;
			if (deps.onChange) {
				try {
					deps.onChange({ state, reason, canRetry: next === "waiting" && !!(pending && (pending.key || pending.code)) });
				}
				catch (e) {}
			}
		}

		function end(next, why) {
			let p = pending;
			pending = null;
			if (p) {
				deps.clearTimeout(p.timer);
				if (p.server) p.server.close();
				p.verifier = p.code = p.key = null;
			}
			set(next, why);
		}

		function arm(p) {
			deps.clearTimeout(p.timer);
			p.timer = deps.setTimeout(() => {
				if (pending !== p) return;
				if (p.busy) p.late = true;
				else end("idle", "timeout");
			}, deps.waitMs || WAIT_MS);
		}

		/**
		 * The button. A second click while waiting opens the same address again and starts the 10 minutes anew, so
		 * whichever tab is finished counts. Returns { state, reason }.
		 */
		async function start(opts = {}) {
			if (!pending) {
				let p = pending = { verifier: randomToken(deps.crypto), state: randomToken(deps.crypto), opts, timer: null, server: null, busy: null };
				p.ready = (async () => {
					p.challenge = await challengeOf(deps.crypto, p.verifier);
					try {
						p.server = await deps.listen(req => handle(p, req));
					}
					catch (e) {
						p.server = null;
					}
				})();
			}
			let p = pending;
			await p.ready;
			if (pending !== p) {
				// Cancelled while the socket opened
				if (p.server) p.server.close();
				return { state, reason };
			}
			arm(p);
			if (state === "exchanging") return { state, reason };
			// No local port: the code page works without one
			set("waiting", p.server ? "" : "listen");
			try {
				await deps.launch(p.server ? url() : codeURL());
			}
			catch (e) {
				if (pending === p && state === "waiting") set("waiting", "launch");
			}
			return { state, reason };
		}

		/** The address the button opens, for 「複製網址」. "" when nothing is pending. */
		function url() {
			let p = pending;
			if (!p || !p.challenge || !p.server) return "";
			return authURL(Object.assign({}, p.opts, { site: deps.site, callback: `http://localhost:${p.server.port}${PATH}`, challenge: p.challenge, state: p.state }));
		}

		/** The same connection with the code shown on OpenRouter's page, to paste. */
		function codeURL() {
			let p = pending;
			return p && p.challenge ? authURL(Object.assign({}, p.opts, { site: deps.site, challenge: p.challenge })) : "";
		}

		/** The login manager can wait for the system's keychain; say so instead of waiting for ever. */
		function save(key) {
			let timer;
			let late = new Promise((_, reject) => {
				timer = deps.setTimeout(() => reject(fail("save", true)), deps.saveMs || SAVE_MS);
			});
			return Promise.race([deps.saveKey(key), late]).finally(() => deps.clearTimeout(timer));
		}

		async function finish(p) {
			set("exchanging");
			try {
				if (!p.key) p.key = await exchange(deps, p.code, p.verifier);
				if (pending !== p) return { ok: false, reason: "cancelled" };
				try {
					await save(p.key);
				}
				catch (e) {
					throw fail("save", true);
				}
				return { ok: true };
			}
			catch (e) {
				let why = e.reason || "answer";
				if (pending !== p) return { ok: false, reason: "cancelled" };
				if (!e.retry) p.code = null;
				if (p.late) end("idle", "timeout");
				else set("waiting", why);
				return { ok: false, reason: why };
			}
		}

		/** One exchange at a time; the same callback arriving twice waits for the first. */
		function take(p, got) {
			if (p.busy) return p.busy;
			if (got.code) p.code = got.code;
			if (got.key) p.key = got.key;
			return p.busy = finish(p).finally(() => {
				p.busy = null;
			});
		}

		async function handle(p, req) {
			let lang = deps.language();
			let say = (status, key) => answer(deps.crypto, status, { ok: key === "ok", body: text(key), lang });
			let at = req.target.indexOf("?");
			let path = at < 0 ? req.target : req.target.slice(0, at);
			let hosts = ["localhost", "127.0.0.1", "[::1]"].map(h => `${h}:${p.server.port}`);
			if (req.method !== "GET" || path !== PATH || !hosts.includes(String(req.host || "").toLowerCase())) return say(404, "notFound");
			if (pending !== p) return say(410, "foreign");
			let got = readCallback(new URLSearchParams(at < 0 ? "" : req.target.slice(at + 1)), p.state);
			if (got.kind === "denied") {
				if (state === "waiting") set("waiting", "denied");
				return say(200, "denied");
			}
			if (got.kind !== "code") return say(400, "foreign");
			let r = await take(p, got);
			if (!r.ok) return say(200, r.reason === "cancelled" ? "cancelled" : r.reason);
			let out = say(200, "ok");
			// Closed only after this page is written
			out.done = () => connected(p);
			return out;
		}

		function connected(p) {
			if (pending !== p) return;
			end("connected");
			if (deps.focus) {
				try {
					deps.focus();
				}
				catch (e) {}
			}
		}

		/** The paste box: a code, the whole localhost address, or a key. { ok, reason }. */
		async function paste(pasted) {
			let p = pending;
			let got = readPasted(pasted, p ? p.state : "");
			if (got.kind === "bad") return { ok: false, reason: got.reason };
			if (!p) {
				if (got.kind !== "key") return { ok: false, reason: "pasteLate" };
				// A key needs no pending connection
				try {
					await save(got.key);
				}
				catch (e) {
					return { ok: false, reason: "save" };
				}
				set("connected");
				return { ok: true };
			}
			let r = await take(p, got);
			if (r.ok) connected(p);
			return r;
		}

		/** 「重試」 after network, busy or save: the same code (or key) again. */
		async function retry() {
			let p = pending;
			if (!p || !(p.code || p.key)) return { ok: false, reason: "pasteLate" };
			let r = await take(p, {});
			if (r.ok) connected(p);
			return r;
		}

		function cancel() {
			if (pending) end("idle", "cancelled");
		}

		return { start, url, codeURL, paste, retry, cancel, get state() { return state; }, get reason() { return reason; }, get port() { return pending && pending.server ? pending.server.port : 0; } };
	}

	// ---------- Zotero: a socket of our own ----------

	const MAX_REQUEST = 16 * 1024;
	const IDLE_MS = 15 * 1000;
	const MAX_OPEN = 32;
	const REASONS = { 200: "OK", 400: "Bad Request", 404: "Not Found", 410: "Gone" };

	/** "GET /x?y HTTP/1.1\r\nHost: …" → { method, target, host }, or null. */
	function parseHead(head) {
		let lines = head.split("\r\n");
		let m = /^([A-Z]{1,10}) (\/[\x21-\x7e]*) HTTP\/1\.[01]$/.exec(lines[0]);
		if (!m) return null;
		let host = lines.slice(1).map(l => /^host:\s*(\S+)\s*$/i.exec(l)).filter(Boolean);
		return host.length === 1 ? { method: m[1], target: m[2], host: host[0][1] } : null;
	}

	/**
	 * A tiny HTTP server on a free port, for this computer only (127.0.0.1, and ::1 when it can be had, because
	 * browsers may try either for "localhost"). GET only; one answer per connection.
	 */
	function geckoListen(handler, env) {
		/* global Components, Services */
		let { setTimeout, clearTimeout } = env;
		const Cc = Components.classes;
		const Ci = Components.interfaces;
		let sockets = [];
		let open = new Set();
		let closed = false;

		let listener = {
			onSocketAccepted(server, transport) {
				if (closed || open.size >= MAX_OPEN) {
					transport.close(Components.results.NS_BINDING_ABORTED);
					return;
				}
				serve(transport);
			},
			onStopListening() {},
		};

		function serve(transport) {
			let input = transport.openInputStream(0, 0, 0).QueryInterface(Ci.nsIAsyncInputStream);
			let reader = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
			reader.setInputStream(input);
			let head = "";
			let answered = false;
			let conn = {
				drop() {
					clearTimeout(conn.timer);
					open.delete(conn);
					transport.close(Components.results.NS_BINDING_ABORTED);
				},
				get idle() { return !answered; },
			};
			open.add(conn);
			// Browsers open connections ahead of time and say nothing on them
			conn.timer = setTimeout(conn.drop, IDLE_MS);
			let wait = () => input.asyncWait({
				onInputStreamReady() {
					try {
						let n = input.available();
						if (n) head += reader.readBytes(Math.min(n, MAX_REQUEST + 1 - head.length));
					}
					catch (e) {
						conn.drop();
						return;
					}
					let end = head.indexOf("\r\n\r\n");
					if (end < 0) {
						if (head.length > MAX_REQUEST) conn.drop();
						else wait();
						return;
					}
					clearTimeout(conn.timer);
					answered = true;
					reply(parseHead(head.slice(0, end)));
				},
			}, 0, 0, Services.tm.mainThread);
			let reply = async (req) => {
				let out;
				try {
					out = req ? await handler(req) : null;
				}
				catch (e) {
					out = null;
				}
				try {
					if (!out) {
						conn.drop();
						return;
					}
					let body = new TextEncoder().encode(out.body);
					let lines = [`HTTP/1.1 ${out.status} ${REASONS[out.status] || "OK"}`, "Connection: close", `Content-Length: ${body.length}`,
						...Object.entries(out.headers).map(([k, v]) => `${k}: ${v}`)];
					let stream = transport.openOutputStream(Ci.nsITransport.OPEN_BLOCKING, 0, 0);
					let writer = Cc["@mozilla.org/binaryoutputstream;1"].createInstance(Ci.nsIBinaryOutputStream);
					writer.setOutputStream(stream);
					let top = new TextEncoder().encode(lines.join("\r\n") + "\r\n\r\n");
					let all = new Uint8Array(top.length + body.length);
					all.set(top);
					all.set(body, top.length);
					writer.writeByteArray(all);
					writer.close();
					input.close();
				}
				catch (e) {
					// The tab was closed before the answer
				}
				finally {
					open.delete(conn);
					if (out && out.done) out.done();
				}
			};
			wait();
		}

		function make(init) {
			let s = Cc["@mozilla.org/network/server-socket;1"].createInstance(Ci.nsIServerSocket);
			init(s);
			s.asyncListen(listener);
			sockets.push(s);
			return s;
		}

		let port = make(s => s.init(-1, true, 16)).port;
		try {
			make(s => s.initIPv6(port, true, 16));
		}
		catch (e) {
			// No IPv6 here: 127.0.0.1 is enough
		}
		return {
			port,
			close() {
				closed = true;
				for (let s of sockets) s.close();
				for (let c of [...open]) if (c.idle) c.drop();
			},
		};
	}

	return {
		SITE, API, PATH, WAIT_MS, PRIVACY_URL, TEXT, text, base64url, challengeOf, authURL, readCallback, readPasted, exchange, inspectKey,
		page, answer, createConnector, parseHead, geckoListen,
	};
});
