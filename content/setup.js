/*
 * ZotMax — 開始使用 ZotMax: the window that takes a student from "just installed" to the first note.
 *
 * A small window (content/setup.xhtml) with four screens. The student decides one thing, which paper:
 *
 *   start   A  選一篇論文，做成第一份筆記: a PDF, the paper at hand, or the practice paper (first-paper.js make())
 *   ready   B  第一份筆記做好了: what is in the note, 「打開 PDF」, where notes go, AI. Opened from the menu later:
 *              「ZotMax 目前的設定」, the two rows and 「用另一篇做筆記」
 *   ai      C  接上 AI（可以不接）: OpenRouter, a chat website (manual-ai.js), or a key of one's own; then, with a
 *              press of its own because the paper leaves the computer, the first draft
 *   place   D  筆記放在哪裡: a folder (one with .obsidian is an Obsidian vault) and Notion
 *
 * Opening the window writes nothing. Each button writes only what it says, and never a feature switch.
 *
 * It opens by itself once, after the main window is ready, on a profile that has nothing set up yet (decide()); again
 * when Zotero was closed before the first note.
 * A profile in use never sees it pop up: setup.done is set silently. Without a start reason (tests that load the
 * plugin by hand) it never opens on its own. Closing it sets setup.done; Zotero quitting does not.
 *   setup.firstNote   "waiting" from that first opening until a sync has written a note (noteWritten(), main.js);
 *                     meanwhile 「開始使用 ZotMax…」 is the first entry of the ZotMax menu (toolbar.js). Then "5" … "1":
 *                     so many more readers open with ZotMax in view (readerOpened(), sidepanel.js); else ""
 *
 * One thing runs at a time (work()): meanwhile every other button says so and does nothing. Closing the window ends
 * a connection that waits for the browser; a note that is being written is finished.
 *
 * 中文｜English changes the language of all of ZotMax (languages.js): the add-on starts again and the window opens on
 * the same screen with the same paper (Zotero.ZoteroBridgeResume, in memory only; never a key or a token).
 */
(function (root) {
	const DIALOG_URL = "chrome://zotero-bridge/content/setup.xhtml";
	const DIALOG_ROOT = "zb-setup";
	const DIALOG_NAME = "zotero-bridge-setup";
	const PREF = "extensions.zotero-bridge.";
	const DONE_PREF = "setup.done";
	const FIRST_NOTE_PREF = "setup.firstNote";
	// 0.44.0 asked existing users for an identity once ("pending"); nothing asks any more
	const OLD_NOTICE_PREF = "features.identityNotice";
	// Bootstrap reason (Firefox's BOOTSTRAP_REASONS)
	const ADDON_INSTALL = 5;
	const ADDONS_URL = "chrome://mozapps/content/extensions/aboutaddons.html";
	// After the main window is ready: let Zotero finish drawing before a window of ours appears
	const AUTO_OPEN_DELAY_MS = 1500;
	// A second press this soon would open a second browser tab
	const BROWSER_PAUSE_MS = 3000;
	// How long a screen waits for something it can do without (the paper to offer; what OpenRouter says about a key)
	const PAPER_MS = 1500;
	// After the first note, so many readers open with the ZotMax panel in view: this is where the next papers go on
	const GUIDED_READERS = 5;
	const INSPECT_MS = 5000;
	const EXPIRES_SOON_MS = 30 * 24 * 60 * 60 * 1000;
	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const KEYS_URL = "https://openrouter.ai/keys";
	const NOTION_URL = "https://www.notion.so/profile/integrations";
	const GUIDE = "https://github.com/bobyu89/ZotMax/blob/main/docs/guide/";
	// Secrets whose presence means the profile is already set up (secrets.js names)
	const CONFIG_SECRETS = ["notionToken", "anthropicKey", "openaiKey", "openrouterKey"];
	const BOTH = ["notion", "obsidian"];

	let live = false;
	// { win, view } of the open window
	let current = null;
	let openCount = 0;
	let autoTried = false;
	let autoTimer = null;

	const ZB = () => root.ZB;
	// False after shutdown(): a late promise, timer or window event must not reach a missing ZB
	const alive = () => live && !!root.ZB;
	const log = e => Zotero.logError(e);
	const english = () => ZB().languages.language === ZB().languages.EN;
	const because = e => String((e && e.message) || e);

	function pref(key) {
		try {
			return Zotero.Prefs.get(PREF + key, true);
		}
		catch (e) {
			return undefined;
		}
	}

	function setPref(key, value) {
		Zotero.Prefs.set(PREF + key, value, true);
	}

	const textPref = key => String(pref(key) || "").trim();
	const isDone = () => pref(DONE_PREF) === true;

	/** Is the first note still to come (this window opened by itself, and no sync has written one)? */
	function waiting() {
		return pref(FIRST_NOTE_PREF) === "waiting";
	}

	/** A sync wrote a note (main.js). */
	function noteWritten() {
		if (waiting()) setPref(FIRST_NOTE_PREF, String(GUIDED_READERS));
	}

	/** A PDF was opened (sidepanel.js): should the panel come into view? Never for a profile this window did not open on. */
	function readerOpened() {
		let left = Number(pref(FIRST_NOTE_PREF)) || 0;
		if (left > 0) setPref(FIRST_NOTE_PREF, left > 1 ? String(left - 1) : "");
		return left > 0;
	}

	/** Zotero closes every window when it quits, before the add-on's shutdown(): that is not the user closing ours. */
	function quitting() {
		try {
			return !!(typeof Services !== "undefined" && Services.startup && Services.startup.shuttingDown);
		}
		catch (e) {
			return false;
		}
	}

	/** promise's value, or `instead` after ms or when it fails. */
	function soon(promise, ms, instead = null) {
		return new Promise((resolve) => {
			let timer = setTimeout(() => resolve(instead), ms);
			promise.then(resolve, (e) => {
				if (alive()) log(e);
				resolve(instead);
			}).finally(() => clearTimeout(timer));
		});
	}

	// ---------- what is set up ----------

	/**
	 * What shows this profile is already set up: the prefs of features.js PRIOR_USE (a notes folder, a Notion
	 * database, AI usage, …), 網頁版 AI, and stored secrets. A secret that can't be read (the OS key store refuses)
	 * still counts: something was stored.
	 */
	async function evidence() {
		let found = ZB().features.priorUse(pref);
		if (pref("llm.provider") === "manual") found.push("llm.provider");
		for (let name of CONFIG_SECRETS) {
			try {
				if (String((await ZB().secrets.get(name)) || "").trim()) found.push(name);
			}
			catch (e) {
				found.push(name);
			}
		}
		return found;
	}

	/** "open" | "mark-done" | "skip": not started by the add-on manager, or done once: skip; set up already: mark-done. */
	function decide({ reason, done, evidence: found }) {
		if (typeof reason !== "number") return "skip";
		if (done) return "skip";
		if (found && found.length) return "mark-done";
		return "open";
	}

	async function hasSecret(name) {
		try {
			return !!String((await ZB().secrets.get(name)) || "").trim();
		}
		catch (e) {
			return false;
		}
	}

	/** The AI in use: { id, name }, or null. */
	async function connectedAI() {
		let service = ZB().llm.providerInfo(pref("llm.provider"));
		if (service.id === "manual") return { id: "manual", name: "網頁版 AI（複製貼上）" };
		return await hasSecret(service.secret) ? { id: service.id, name: service.short } : null;
	}

	async function hasNotion() {
		return !!ZB().main.notionTargets(ZB().main.vaultSettings()).size && hasSecret("notionToken");
	}

	// ---------- a pasted key ----------

	/**
	 * A key by how it begins: { provider, key }, or { error } in words. Services that copy OpenAI's API have keys that
	 * look like OpenAI's: with such an address in the settings, the key belongs there too, not to a guess here.
	 */
	function readKey(pasted) {
		let key = String(pasted || "").trim().replace(/^["'\u300c]+|["'\u300d]+$/g, "").trim();
		if (!key) return { error: "還沒有貼上 key。" };
		if (!/^sk-/.test(key)) return { error: "這不是 API key。key 是 sk- 開頭的一長串字。回到網頁，按複製，再貼一次。" };
		if (!/^sk-[\w-]{20,}$/.test(key)) return { error: "這組 key 沒有複製完整。回到網頁，整段複製，再貼一次。" };
		let provider = /^sk-or-/.test(key) ? "openrouter" : /^sk-ant-/.test(key) ? "anthropic" : "openai";
		if (provider === "openai" && textPref("llm.openaiBaseURL")) {
			return { error: "你用的是相容 OpenAI 的服務。請到 設定 → ZotMax → AI 貼上這組 key。" };
		}
		return { provider, key };
	}

	/** The key into the login manager (secrets.js), never into prefs or the debug output; other keys stay. */
	async function saveKey(provider, key) {
		await ZB().secrets.set(ZB().llm.providerInfo(provider).secret, key);
		setPref("llm.provider", provider);
		// The panel has another 重點 and 動作 while no AI is connected
		ZB().sidepanel.refreshAll();
	}

	// ---------- the automatic first opening ----------

	/** What setLanguage() left before the add-on started again, once. */
	function takeResume() {
		let text = Zotero.ZoteroBridgeResume;
		delete Zotero.ZoteroBridgeResume;
		try {
			return text ? JSON.parse(text) : null;
		}
		catch (e) {
			return null;
		}
	}

	/**
	 * Zotero's window with the plugins, where ZotMax was installed a moment ago. It is a dialog, and on Linux those stay
	 * above other windows: ours would open behind it, and nothing would seem to have happened.
	 */
	function closeAddons() {
		try {
			for (let win of Services.wm.getEnumerator("zotero:basicViewer")) {
				if (win.viewerOriginalURI === ADDONS_URL) win.close();
			}
		}
		catch (e) {
			log(e);
		}
	}

	async function autoOpen(reason, resume) {
		if (!alive() || autoTried) return null;
		autoTried = true;
		if (pref(OLD_NOTICE_PREF) === "pending") setPref(OLD_NOTICE_PREF, "done");
		let win = Zotero.getMainWindow();
		if (resume) return open(win, { resume });
		if (ZB().languages.offer(win)) {
			await ZB().languages.change(ZB().languages.EN);
			return null;
		}
		// Closed before the first note: what was stored on the way doesn't make this profile one in use
		let found = waiting() ? [] : await evidence();
		if (!alive()) return null;
		let decision = decide({ reason, done: isDone(), evidence: found });
		Zotero.debug(`ZotMax: start window ${decision}${reason === ADDON_INSTALL ? " (new install)" : ""}${found.length ? `; configured: ${found.join(", ")}` : ""}`);
		if (decision === "mark-done") setPref(DONE_PREF, true);
		if (decision !== "open" || !win) return null;
		setPref(FIRST_NOTE_PREF, "waiting");
		if (reason === ADDON_INSTALL) closeAddons();
		return open(win, { screen: "start" });
	}

	/** At startup (main.init): after the main window is ready, opens the window once when decide() says so. */
	function init(opts = {}) {
		live = true;
		autoTried = false;
		let reason = opts.reason;
		if (typeof reason !== "number") return null;
		let resume = takeResume();
		let ready = Zotero.uiReadyPromise || Promise.resolve();
		return ready.then(() => new Promise((resolve) => {
			if (!alive()) {
				resolve(null);
				return;
			}
			autoTimer = setTimeout(() => {
				autoTimer = null;
				resolve(autoOpen(reason, resume));
			}, resume ? 0 : opts.delayMs === undefined ? AUTO_OPEN_DELAY_MS : opts.delayMs);
		})).catch((e) => {
			if (alive()) log(e);
			return null;
		});
	}

	// ---------- the screens ----------

	/**
	 * Draw the window into `rootEl`. opts: win (the main window), onClose(), onLanguage(id, resume).
	 * Returns { go(screen, patch), busy(), setLanguage(id), stop() }.
	 *
	 * state: screen; item (the paper at hand); first (it became the first note); made (its note was made here);
	 * noMetadata; remark (what went wrong beside the note); kept (lookUpAgain()); asked (needAI(): a command wants AI) and purpose; back (the screen 換地方 and 接上 AI… came from).
	 */
	function render(doc, rootEl, opts) {
		let { win } = opts;
		let dialog = doc.defaultView;
		let state = { screen: "", item: null };
		let busy = false;
		let closed = false;
		// Counts work(): a job that was left to itself must not end the one after it
		let job = 0;
		// Goes up with every screen: what a slow answer wanted to draw is dropped when the user has moved on
		let turn = 0;
		let connector = null;

		const FP = () => ZB().firstPaper;
		const L = ZB().languages;
		let here = () => alive() && !closed;

		// ---------- elements ----------

		function h(tag, attrs, ...children) {
			let el = doc.createElementNS(HTML_NS, tag);
			for (let [k, v] of Object.entries(attrs || {})) {
				if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? "" : v);
			}
			el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
			return el;
		}

		let p = (cls, ...children) => h("p", { class: `zb-su-${cls}` }, ...children);
		let row = (...children) => h("div", { class: "zb-su-row" }, ...children);

		function listen(el, type, fn) {
			el.addEventListener(type, (ev) => {
				if (!here()) return;
				Promise.resolve().then(() => fn(ev)).catch(log);
			});
		}

		/** kind: "" | "primary" | "link". free: works while something runs (取消). */
		function button(id, text, fn, kind = "", free = false) {
			let b = h("button", { type: "button", id: `zb-su-${id}`, class: kind && `zb-su-${kind}`, "data-zb-free": free }, text);
			listen(b, "click", ev => (b.getAttribute("aria-disabled") === "true" || !b.isConnected ? null : fn(ev)));
			return b;
		}

		/** An error or a result next to the button it belongs to; empty until say(). */
		function message(id) {
			let el = h("p", { id: `zb-su-${id}`, class: "zb-su-message", role: "status", "aria-live": "polite" });
			return {
				el,
				say(text, error = false) {
					el.textContent = text || "";
					el.classList.toggle("is-error", !!text && error);
				},
			};
		}

		function more(id, summary, ...children) {
			return h("details", { id: `zb-su-${id}`, class: "zb-su-more" }, h("summary", {}, summary), ...children);
		}

		// aria-disabled, not disabled: the focus stays on the button that was pressed
		function dim() {
			for (let b of rootEl.querySelectorAll("button")) {
				let off = (busy && !b.hasAttribute("data-zb-free")) || b.hasAttribute("data-zb-paused");
				if (off) b.setAttribute("aria-disabled", "true");
				else b.removeAttribute("aria-disabled");
			}
			body.setAttribute("aria-busy", String(busy));
		}

		/** Run fn alone: while it runs, the other buttons (and a second click) do nothing. */
		async function work(fn) {
			if (busy || !here()) return null;
			busy = true;
			let mine = ++job;
			dim();
			try {
				return await fn();
			}
			finally {
				if (mine === job) {
					busy = false;
					if (here()) dim();
				}
			}
		}

		/** What runs goes on by itself; the window can be used again. */
		function release() {
			job++;
			busy = false;
			dim();
		}

		/** b does nothing for a moment: a browser takes a while to show that it heard the first press. */
		function pause(b) {
			b.setAttribute("data-zb-paused", "");
			dim();
			setTimeout(() => {
				b.removeAttribute("data-zb-paused");
				if (here()) dim();
			}, BROWSER_PAUSE_MS);
		}

		function openPage(url, b) {
			pause(b);
			Zotero.launchURL(url);
		}

		let website = (id, text, url) => url && button(id, text, ev => openPage(url.replace("{lang}", english() ? "en" : "zh"), ev.target), "link");

		// ---------- the frame ----------

		let languageButtons = L.LANGUAGES.map(([id, name]) => {
			let b = button(`language-${id}`, name, () => setLanguage(id), "language");
			b.setAttribute("lang", id);
			b.setAttribute("title", "整個 ZotMax 用這個語言，包括筆記和 AI 回答。");
			b.setAttribute("aria-pressed", String(id === L.language));
			return b;
		});
		let status = message("status");
		let head = h("div", { class: "zb-su-head" }, status.el,
			h("div", { id: "zb-su-languages", class: "zb-su-languages", role: "group", "aria-label": "ZotMax 的語言" }, languageButtons));
		let body = h("div", { class: "zb-su-body" });
		let foot = h("div", { class: "zb-su-foot" });
		rootEl.setAttribute("lang", L.language);
		rootEl.replaceChildren(head, body, foot);
		doc.documentElement.setAttribute("title", "開始使用 ZotMax");

		/** Put a screen into the frame; its heading gets the focus, so a screen reader says where we are. */
		function draw(name, title, content, footer, done = false) {
			let heading = h("h1", { id: "zb-su-heading", class: "zb-su-heading", tabindex: "-1" },
				done && h("span", { class: "zb-su-tick" }, "✓"), done && " ", title);
			body.replaceChildren(h("section", { class: "zb-su-screen", "data-zb-screen": name, "aria-labelledby": "zb-su-heading" }, heading, ...content));
			foot.replaceChildren(...footer.filter(Boolean));
			dim();
			body.scrollTop = 0;
			heading.focus();
		}

		let space = () => h("span", { class: "zb-su-space" });

		/** The paper at hand. A reference that arrived late has put another item in its place (first-paper.js). */
		function paper() {
			let item = FP().current(state.item);
			if (item !== state.item) Object.assign(state, { item, noMetadata: false });
			return item;
		}

		/** All of ZotMax in the other language; the add-on starts again and opens this window here (onLanguage). */
		async function setLanguage(id) {
			if (id === L.language) return false;
			return work(async () => {
				try {
					paper();
					let { item, ...rest } = state;
					return await opts.onLanguage(id, Object.assign(rest, { item: item ? item.id : null, language: id }));
				}
				catch (e) {
					log(e);
					if (here()) status.say(`沒有換成功：${because(e)}`, true);
					return false;
				}
			});
		}

		const SCREENS = { start, ready, ai, connected, drafted, place };

		function go(screen, patch = {}) {
			if (!here()) return Promise.resolve();
			endConnection();
			status.say("");
			Object.assign(state, patch, { screen });
			paper();
			return SCREENS[screen](++turn);
		}

		/** Back to where 換地方 or 接上 AI… was pressed; without one, the window has done its job. */
		function leave() {
			let to = state.back;
			state.back = "";
			return to ? go(to) : opts.onClose();
		}

		// ---------- where notes go ----------

		/**
		 * Will notes be files? With no place stored, the next note made here (screen A) gets the default folder; an
		 * existing user's syncs stay in Zotero.
		 */
		let filesIn = where => where.kind !== "notion" && (where.stored || waiting() || state.screen === "start" || state.back === "start");

		/** 「文件／ZotMax 筆記」, an Obsidian vault, Notion: where notes go now, or will. */
		async function placeText(where) {
			let file = !filesIn(where) ? "" : where.kind === "vault" && state.screen !== "start" ? `Obsidian「${where.name}」` : where.label;
			return [file, await hasNotion() && "Notion"].filter(Boolean).join(" + ") || "只在 Zotero";
		}

		/** A folder from the system's window; one with .obsidian in it is an Obsidian vault. Resolves to whether one was picked. */
		async function pickFolder() {
			let folder = await ZB().main.runtime.pickFolder(dialog, textPref("obsidian.vaultPath"));
			if (folder) await ZB().main.useNotesFolder(folder);
			return !!folder;
		}

		// ---------- A: which paper ----------

		/** A PDF from the disk, whatever screen we are on: the work is shown on screen A. */
		async function makeFrom(path) {
			if (!path) return;
			if (state.screen !== "start") await go("start");
			await make({ path });
		}

		let pickPDF = (text, primary = false) => button("pick", text, async () => makeFrom(await work(() => FP().pickPDF(dialog))), primary ? "primary" : "");

		// Dropping it on the window does the same as picking it
		for (let type of ["dragover", "drop"]) {
			dialog.addEventListener(type, (ev) => {
				if (!here() || ![...ev.dataTransfer.types].includes("Files")) return;
				ev.preventDefault();
				let [file] = type === "drop" && !busy && ["start", "ready"].includes(state.screen) ? ev.dataTransfer.files : [];
				if (file) makeFrom(file.mozFullPath).catch(log);
			});
		}

		/** failed: { text, source, folder, useless (this file will never do) } of a try that did not end in a note. */
		async function start(mine, failed = null) {
			// Opened for one paper (the panel of a PDF being read): that one, whatever is selected in the library
			let given = !failed && !state.made && state.item;
			let [item, where] = await Promise.all([
				failed ? failed.item : given || soon(FP().candidate(win), PAPER_MS),
				FP().place(),
			]);
			let whereText = await placeText(where);
			if (mine !== turn || !here()) return;
			let first = waiting();
			let error = message("start-error");
			if (failed) error.say(failed.text, true);
			let main = failed && failed.folder ? [
				button("folder", "換資料夾…", async () => {
					let picked = await work(() => pickFolder().catch((e) => {
						log(e);
						error.say(`這個資料夾不能寫入：${because(e)}`, true);
					}));
					if (picked) await make(failed.source);
				}, "primary"),
			] : failed && failed.useless ? [pickPDF("選別的 PDF…", true)]
				: failed ? [button("again", "再試一次", () => make(failed.source), "primary"), pickPDF("選別的 PDF…")]
					: item ? [button("make", "做成筆記", () => make({ item: shown }), "primary"), pickPDF("選別的 PDF…")]
						: [pickPDF("選一篇 PDF…", true)];
			// Another paper chosen in Zotero meanwhile: the line follows it when this window is used again (refocus)
			let shown = item;
			let which = item && !failed ? p("paper", "用這一篇：", h("strong", { id: "zb-su-paper" }, item.getDisplayTitle())) : null;
			state.offer = failed || given ? null : (other) => {
				if (!!other !== !!shown) return go("start");
				if (other && other.id !== shown.id) {
					shown = other;
					which.lastChild.textContent = other.getDisplayTitle();
				}
				return null;
			};
			draw("start", first ? "選一篇論文，做成第一份筆記" : "選一篇論文，做成筆記", [
				p("lead", "ZotMax 會查書目，把摘要和你的劃線整理成一份筆記。不用帳號，不用 AI，不花錢。"),
				which,
				h("div", { id: "zb-su-do", class: "zb-su-do" },
					h("div", { class: "zb-su-row" }, main),
					error.el,
					row(button("practice", "手邊沒有？用練習論文", () => make({ practice: true }), "link"))),
				p("where", `筆記放在：${whereText}`, " ", button("change-place", "換地方", () => go("place", { back: "start" }), "link")),
				Zotero.isMac && !where.stored && where.kind === "folder" && p("hint", "Mac 問能不能使用「文件」時，請按「允許」。"),
			], [
				website("video", "看 75 秒影片", api.VIDEO_URL),
				space(),
				button("later", "以後再說", () => opts.onClose()),
			]);
		}

		// Zotero's own window was used and ours is back in front: the paper chosen there
		listen(dialog, "focus", async (ev) => {
			if (ev.target !== dialog && ev.target !== doc) return;
			let { offer } = state;
			if (state.screen !== "start" || busy || !offer) return;
			let mine = turn;
			let item = await FP().candidate(win);
			if (here() && mine === turn && !busy) await offer(item);
		});

		/** The one job of screen A: the paper into Zotero, its reference, the note (first-paper.js). */
		function make(source) {
			return work(async () => {
				let first = waiting();
				let names = { import: "放進 Zotero", lookup: "查書目（最多 30 秒）", write: "寫筆記" };
				let steps = h("ol", { class: "zb-su-steps", "aria-live": "polite", "aria-label": "進度" });
				let lines = {};
				for (let [step, name] of Object.entries(names)) {
					lines[step] = h("li", { "data-zb-step": step, "data-zb-state": "next" }, h("span", { class: "zb-su-mark" }, "○"), " ", name);
					steps.append(lines[step]);
				}
				let note = message("start-note");
				doc.getElementById("zb-su-do").replaceChildren(steps, note.el);
				// The button that was pressed is gone; the line names the paper only when it is this one
				doc.getElementById("zb-su-heading").focus();
				let offered = rootEl.querySelector(".zb-su-paper");
				if (offered && !source.item) offered.remove();
				let moved = "";
				try {
					let { path, fellBack } = await FP().preparePlace();
					if (fellBack) {
						moved = `不能寫入${fellBack}，筆記改放在：${path}`;
						note.say(moved);
						rootEl.querySelector(".zb-su-where").remove();
					}
					let made = await FP().make(win, source, {
						onStep(step, now) {
							let li = lines[step];
							if (!li || !here()) return;
							li.setAttribute("data-zb-state", now);
							li.hidden = now === "skipped";
							li.firstChild.textContent = { now: "…", done: "✓", failed: "–" }[now] || "○";
						},
					});
					if (!here()) {
						// Closed while it ran: Zotero's corner says that the note is there
						if (alive()) ZB().main.notify("ZotMax", `筆記做好了：${made.item.getDisplayTitle()}`);
						return;
					}
					await go("ready", { item: made.item, first, made: true, noMetadata: made.noMetadata, remark: made.remark, kept: false, moved, back: "" });
				}
				catch (e) {
					log(e);
					let reason = because(e);
					let text = e.missing ? reason : e.code === "place" ? `這個資料夾不能寫入：${reason}`
						: e.code === "import" ? `PDF 沒有放進 Zotero：${reason}` : `筆記沒有寫成：${reason}`;
					if (!here()) {
						if (alive()) ZB().main.notify("ZotMax", text);
						return;
					}
					await start(++turn, { text, folder: e.code === "place", useless: e.useless, source: e.item ? { item: e.item } : source });
				}
			});
		}

		// ---------- B: the note, and what is set up ----------

		// 「請關掉再打開 Obsidian」 after the first note there: said here, and kept while this window is open
		let styleLine = "";

		async function ready(mine) {
			let { item, made } = state;
			let [where, service, seen] = await Promise.all([FP().place(), connectedAI(), item && made ? FP().preview(item) : null]);
			let whereText = await placeText(where);
			if (mine !== turn || !here()) return;
			let error = message("ready-error");
			let content = [];
			if (seen) {
				content.push(h("div", { id: "zb-su-note", class: "zb-su-note" },
					p("note-title", seen.title),
					seen.byline && p("hint", seen.byline),
					seen.abstract && h("p", { class: "zb-su-abstract" }, h("strong", {}, "摘要"), " ", seen.abstract),
					p("note-highlights", h("strong", {}, "你的劃線"), " ", seen.highlights ? `${seen.highlights} 句` : "還沒有")));
				if (state.moved) content.push(p("hint", state.moved));
				if (state.remark) content.push(p("warning", `筆記檔寫好了，但有一件事沒做成：${state.remark}`));
				if (state.kept) content.push(p("hint", "你在原來那一筆加了東西，所以它和它的筆記都還在 Zotero 和筆記資料夾。PDF 和劃線移到這一筆了。"));
				if (state.noMetadata) {
					content.push(p("warning", "查不到這篇的書目，題名先用檔名。可以在 Zotero 右邊改，改完再同步一次。", " ",
						button("look-up", "再查一次", () => work(async () => {
							error.say("查書目中（最多 30 秒）…");
							let again = await FP().lookUpAgain(win, item);
							if (again.found) await go("ready", { item: again.item, noMetadata: false, kept: again.kept, remark: again.remark });
							else if (here()) error.say("還是查不到。題名可以自己改，筆記照樣能用。");
						}).catch(e => here() && error.say(`沒有查成：${because(e)}`, true)), "link")));
				}
				content.push(p("lead", seen.scanned
					? "這份 PDF 是掃描檔，沒有文字可以劃線。可以找有文字的版本；或打開 PDF 用「選擇區域」框一塊，再按右邊 ZotMax 的「同步」。"
					: "接下來，放進你自己的重點：打開 PDF 劃一句，再按右邊 ZotMax 的「同步」。"),
				row(openPDF(error), seen.scanned && pickPDF("選別的 PDF…")), error.el,
				p("hint", "下一篇：把 PDF 拖進 Zotero，點兩下打開，右邊就有 ZotMax。"));
			}
			if (seen) styleLine = ZB().main.takeStyleNews() || styleLine;
			if (seen && styleLine) content.push(p("hint", styleLine));
			content.push(
				h("div", { class: "zb-su-rows" },
					h("div", { class: "zb-su-set" }, h("span", { class: "zb-su-set-name" }, "筆記放在"), h("span", { id: "zb-su-place", class: "zb-su-set-value" }, whereText),
						button("change-place", "換地方", () => go("place", { back: "ready" }), "link")),
					h("div", { class: "zb-su-set" }, h("span", { class: "zb-su-set-name" }, "AI"),
						h("span", { id: "zb-su-ai", class: "zb-su-set-value" }, service ? service.name : "還沒接上，不接也能用"),
						button("connect-ai", service ? "更改…" : "接上 AI…", () => go("ai", { back: "ready", asked: false, purpose: "note" }), "link"))),
				!seen && row(button("another", "用另一篇做筆記", () => go("start"))));
			draw("ready", !seen ? "ZotMax 目前的設定" : state.first ? "第一份筆記做好了" : "筆記做好了", content,
				[space(), button("done", "完成", () => opts.onClose(), seen ? "" : "primary")], !!seen);
		}

		/** 打開 PDF: the reader with the ZotMax panel next to it takes over from this window. */
		function openPDF(error) {
			return button("open-pdf", "打開 PDF", () => work(async () => {
				try {
					if (!(await FP().openPDF(win, state.item))) {
						if (here()) error.say("這篇沒有可以打開的 PDF。在 Zotero 把 PDF 拖到這篇上面，再按一次。", true);
						return;
					}
					if (here()) opts.onClose();
				}
				catch (e) {
					log(e);
					if (here()) error.say(`PDF 沒有打開：${because(e)}`, true);
				}
			}), "primary");
		}

		// ---------- C: AI ----------

		let privacy = () => p("privacy", "論文內容會送給 AI 公司，免費模型可能留下或拿去訓練。不要放病人資料，也不要放還不能公開的稿子。");

		function endConnection() {
			// Forgotten first: its last word (cancelled) must not draw anything
			let c = connector;
			connector = null;
			if (c) c.cancel();
		}

		/**
		 * The box for a key (or, while a connection waits, OpenRouter's code or address). main: the screen's main button;
		 * once something is in the box, the box's own button is.
		 */
		function pasteBox(label, act, say, main = null) {
			let input = h("input", { type: "password", id: "zb-su-key", class: "zb-su-input", autocomplete: "off", spellcheck: "false" });
			let save = () => work(() => act(input));
			let b = button("key-save", "接上", save);
			listen(input, "input", () => {
				say("");
				input.removeAttribute("aria-invalid");
				b.classList.toggle("zb-su-primary", !!input.value);
				if (main) main.classList.toggle("zb-su-primary", !input.value);
			});
			onEnter(input, save);
			return [h("label", { class: "zb-su-label", for: "zb-su-key" }, label), row(input, b)];
		}

		function onEnter(input, fn) {
			listen(input, "keydown", ev => (ev.key === "Enter" && !ev.isComposing ? fn() : null));
		}

		function refuse(input, say, text) {
			say(text, true);
			input.setAttribute("aria-invalid", "true");
			input.focus();
		}

		/** A key somebody has already. OpenRouter is asked first whether it works (free of charge); the others can't be. */
		async function pasteKey(input, say) {
			let got = readKey(input.value);
			if (got.error) return refuse(input, say, got.error);
			let known = null;
			try {
				if (got.provider === "openrouter") {
					say("問 OpenRouter 這組 key 能不能用…");
					known = await soon(inspect(got.key), INSPECT_MS);
					if (!here()) return null;
					if (known && known.ok === false) return refuse(input, say, "OpenRouter 不接受這組 key：它可能過期了，或被刪掉了。到 OpenRouter 建立一組新的，再貼上。");
				}
				await saveKey(got.provider, got.key);
			}
			catch (e) {
				log(e);
				return here() ? refuse(input, say, `key 沒有存成：${because(e)}`) : null;
			}
			// Offline, or a network that blocks it: the key is kept, but nobody has said that it works
			return go("connected", { provider: got.provider, known, unasked: got.provider === "openrouter" && !(known && known.ok) });
		}

		const net = () => ({ fetch: (url, init) => fetch(url, init), setTimeout, clearTimeout });
		let inspect = key => ZB().openrouterConnect.inspectKey(net(), key);

		async function ai(mine) {
			let service = await connectedAI();
			if (mine !== turn || !here()) return;
			// The hidden switch is for trying the sign-in on a real account (docs/developer.md)
			let signIn = api.SIGN_IN_READY || pref("setup.openrouterSignIn") === true;
			let error = message("ai-error");
			let again = service && service.id === "openrouter";
			let other = service && service.id !== "openrouter" && service.id !== "manual" ? service.name : "";
			let connect = button("connect", again ? "重新連接 OpenRouter" : "連接 OpenRouter（免費）", (ev) => {
				if (signIn) return signInAtOpenRouter();
				openPage(KEYS_URL, ev.target);
				return key[1].firstChild.focus();
			}, "primary");
			let key = pasteBox("把 key 貼在這裡（OpenRouter、Claude、OpenAI 的都可以）", input => pasteKey(input, error.say), error.say, connect);
			if (state.failed) error.say(state.failed, true);
			state.failed = "";
			draw("ai", "接上 AI（可以不接）", [
				p("lead", "AI 先讀一遍，寫出研究設計、PICO 和結果的初稿，你回原文核對。判斷和寫作還是你來。"),
				row(connect),
				p("hint", signIn ? "瀏覽器會打開。登入，按 Authorize，就會回到這裡。不用信用卡，每天約 50 次。"
					: "瀏覽器會打開。登入，建立一組 key，把它複製回來。不用信用卡，每天約 50 次。"),
				other && p("hint", `目前用 ${other}。連接後改用 OpenRouter，${other} 的 key 會留著。`),
				!signIn && h("div", { class: "zb-su-key" }, key, error.el),
				state.purpose !== "other" && row(button("web", "用 ChatGPT、Claude 或 Gemini 的網頁", () => work(() => useWebsite(error.say)))),
				state.purpose !== "other" && p("hint", "不用另外註冊。複製提示詞貼過去，再把回答貼回來。"),
				signIn && error.el,
				privacy(),
				signIn && more("own-key", "我已經有 API key", ...key),
			], [
				!signIn && website("key-steps", "申請 key，一步一步看", api.KEY_STEPS_URL),
				space(),
				button("not-now", "先不接", () => leave()),
			]);
		}

		/** The copy-and-paste way (manual-ai.js) for the paper at hand, in a window of its own. */
		async function useWebsite(say) {
			let item = paper() || await soon(FP().candidate(win), PAPER_MS);
			if (!here()) return;
			if (!item) {
				say("先在 Zotero 的清單選一篇文獻，再按一次。", true);
				return;
			}
			say("照另一個視窗的三步做。做完會回到這裡。");
			let out = await ZB().manualAI.run([item]);
			// It worked: 網頁版 AI is what this student uses from now on. A key in use stays in use
			if (out && out.saved && alive() && !(await connectedAI())) setPref("llm.provider", "manual");
			if (!here()) return;
			dialog.focus();
			if (out && out.saved) await go("drafted", { item });
			else say("還沒有存下 AI 的回答。要繼續的話，再按一次。");
		}

		async function signInAtOpenRouter() {
			let OC = ZB().openrouterConnect;
			let mine = turn;
			endConnection();
			let known = null;
			let c = connector = OC.createConnector(Object.assign(net(), {
				listen: handler => OC.geckoListen(handler, { setTimeout, clearTimeout }),
				crypto,
				launch: url => Zotero.launchURL(url),
				saveKey: async (key) => {
					await saveKey("openrouter", key);
					known = soon(inspect(key), INSPECT_MS);
				},
				language: () => L.language,
				focus: () => dialog.focus(),
				onChange: change => connector === c && mine === turn && here() && changed(change),
			}));
			let news = message("connect-status");
			let retry = button("retry", "重試", () => work(() => c.retry()));
			retry.hidden = true;
			let reopen = button("reopen", "再打開一次", () => {
				pause(reopen);
				return c.start();
			});
			let help = more("help", "沒有成功？",
				row(button("copy-address", "複製網址", () => {
					Zotero.Utilities.Internal.copyTextToClipboard(c.url() || c.codeURL());
					news.say("複製好了。貼到瀏覽器的網址列。");
				}), button("show-code", "顯示授權碼", ev => openPage(c.codeURL(), ev.target))),
				...pasteBox("把授權碼、網址或 key 貼在這裡", async (input) => {
					if (/^\s*sk-/.test(input.value)) return pasteKey(input, news.say);
					let r = await c.paste(input.value);
					return !r.ok && here() && connector === c ? refuse(input, news.say, OC.text(r.reason)) : null;
				}, news.say));

			async function changed({ state: now, reason, canRetry }) {
				if (now === "connected") {
					connector = null;
					let said = await known;
					if (mine === turn) await go("connected", { provider: "openrouter", known: said, unasked: false });
					return;
				}
				if (now === "idle") {
					await go("ai", { failed: reason === "cancelled" ? "" : OC.text(reason) });
					return;
				}
				news.say(now === "exchanging" ? "連接中…" : reason ? OC.text(reason) : "", !!reason);
				retry.hidden = !canRetry;
				if (reason === "listen" || reason === "launch") help.open = true;
			}

			draw("waiting", "到瀏覽器按 Authorize", [
				p("lead", "那一頁寫的「localhost」加一串數字，就是你電腦上的 Zotero。"),
				row(reopen, retry, button("cancel", "取消", () => go("ai"), "", true)),
				news.el,
				help,
				privacy(),
			], []);
			pause(reopen);
			await c.start();
		}

		/** Connected. The first draft needs a press of its own: the paper leaves the computer then. */
		async function connected() {
			let { item, provider, known, unasked } = state;
			let error = message("draft-error");
			let why = unasked && known ? known.reason : "";
			let free = known && known.ok && known.free ? known.free.remaining : null;
			let blocked = !!(known && known.ok && (known.noFreeTraining || known.zdr));
			let until = known && known.expiresAt ? new Date(known.expiresAt) : null;
			let ends = until && until - Date.now() < EXPIRES_SOON_MS ? until.toLocaleDateString(L.language) : "";
			let canDraft = !!item && state.purpose !== "other";
			let website = button("web", "用 ChatGPT、Claude 或 Gemini 的網頁", () => work(() => useWebsite(error.say)));
			website.hidden = !blocked || !canDraft;
			// While the draft is written: leaves it to Zotero's corner, and says here how it ended
			let notNow = button("not-now", canDraft ? "先不用" : "完成", async () => {
				let writing = busy;
				if (writing) release();
				await leave();
				if (writing && here()) status.say("初稿還在寫，寫好會存進筆記。Zotero 角落看得到進度。");
			}, canDraft || blocked ? "" : "primary");
			draw("connected", unasked ? "key 存好了" : "接好了", [
				unasked && p("lead", why === "blocked" ? "收到的是一個網頁，多半是學校或醫院的網路擋住了 OpenRouter，還不知道這組 key 能不能用。換一個網路（例如手機熱點）再用。"
					: why === "busy" ? "OpenRouter 現在很忙，還不知道這組 key 能不能用。等幾分鐘再用。"
						: "沒有問到 OpenRouter，還不知道這組 key 能不能用。先看電腦有沒有連上網路。"),
				typeof free === "number" && p("lead", `今天還能用 ${free} 次免費模型。`),
				!known && provider !== "openrouter" && p("lead", `用的是 ${ZB().llm.providerInfo(provider).short}。key 能不能用，第一次用的時候才知道。`),
				ends && p("hint", `這個連接到 ${ends}，到時按一次「重新連接」就好。`),
				blocked && h("div", { class: "zb-su-warning", id: "zb-su-blocked" }, p("lead", ZB().llm.PRIVACY_MESSAGE),
					row(button("privacy", "打開 OpenRouter 的隱私設定", ev => openPage(ZB().openrouterConnect.PRIVACY_URL, ev.target), "primary"))),
				state.asked && !canDraft && p("lead", "回到 Zotero，再按一次剛才的指令。"),
				canDraft && p("paper", h("strong", {}, item.getDisplayTitle())),
				canDraft && row(button("draft", "幫剛才那篇寫初稿", () => work(async () => {
					let mine = turn;
					let still = () => here() && mine === turn;
					notNow.setAttribute("data-zb-free", "");
					dim();
					error.say("寫初稿中。免費模型有時要等幾分鐘…");
					let reason = await draft(text => still() && error.say(`寫初稿中。${text}`));
					notNow.removeAttribute("data-zb-free");
					// The browser engine's own words for no connection, in English on every computer
					if (/NetworkError/.test(reason)) reason = "連不上 AI 公司。看電腦有沒有連上網路，再按一次。學校網路可能擋掉了，換一個網路試試。";
					let failed = reason ? `初稿沒有寫成：${reason.trim().replace(/。$/, "")}。` : "";
					if (!still()) {
						let text = failed || `AI 初稿寫好了：${item.getDisplayTitle()}`;
						if (here()) status.say(text, !!failed);
						else if (alive() && !quitting()) ZB().main.notify("ZotMax", text);
						return;
					}
					if (!failed) {
						await go("drafted");
						return;
					}
					error.say(failed, true);
					website.hidden = false;
				}), blocked ? "" : "primary"), website),
				error.el,
				canDraft && !blocked && privacy(),
			], [space(), notNow], !unasked);
		}

		/** The AI note for the paper at hand, through the normal sync. Resolves to "" or the reason there is none. */
		async function draft(onRetry) {
			let item = paper();
			let before = ZB().adapter.getAINote(item);
			try {
				// 「重新產生」 brought the student here, or the paper has no draft yet
				let out = await ZB().main.run([item], { targets: BOTH, ai: before && state.asked ? "regenerate" : "missing", ownResult: true, onRetry });
				// Written again or not: a note from before is no answer to 「重新產生」
				if (out && out.ok && !(out.aiMissing || []).length && (ZB().adapter.getAINote(item) || ZB().adapter.getAINote(paper()))) return "";
				let why = (out && out.errors && out.errors[0]) || "看 Zotero 角落的同步視窗寫了什麼，再試一次。";
				// 「重新產生」 failed (with nowhere to write but Zotero, main.js says the same in the error)
				return before && out && out.ok ? `${why.trim().replace(/。$/, "")}。原本的 AI 筆記還在。` : why;
			}
			catch (e) {
				log(e);
				return because(e);
			}
		}

		async function drafted() {
			let error = message("ready-error");
			draw("drafted", "AI 初稿寫好了", [
				p("lead", "這是初稿，不是答案。挑一句，回原文看它對不對。"),
				row(openPDF(error)), error.el,
			], [space(), button("done", "完成", () => opts.onClose())], true);
		}

		// ---------- D: where ----------

		async function place(mine, said = "") {
			let [where, notion, service] = await Promise.all([FP().place(), hasNotion(), connectedAI()]);
			if (mine !== turn || !here()) return;
			let files = filesIn(where);
			let news = message("place-status");
			news.say(said);
			let change = button("folder", "換資料夾…", () => work(async () => {
				try {
					if (!(await pickFolder())) return;
					await place(++turn, where.stored && files && textPref("obsidian.vaultPath") !== where.path
						? "做好的筆記留在原來的資料夾。下次同步會在新資料夾另寫一份，你在筆記裡自己打的字不會跟過去。" : "");
				}
				catch (e) {
					log(e);
					if (here()) news.say(`沒有換成：${because(e)}`, true);
				}
			}));
			let box = h("div", { id: "zb-su-notion", class: "zb-su-notion" });
			box.hidden = true;
			let connect = button("notion-open", notion ? "更改…" : "接上 Notion…", () => {
				connect.hidden = true;
				box.hidden = false;
				return notionBox(box);
			});
			draw("place", "筆記放在哪裡", [
				h("div", { class: "zb-su-rows" },
					h("div", { class: "zb-su-set" }, h("span", { class: "zb-su-set-name" }, files && where.kind === "vault" ? "Obsidian" : "電腦資料夾"),
						h("span", { id: "zb-su-place", class: "zb-su-set-value" }, !files ? "目前不存檔案" : where.kind === "vault" ? `「${where.name}」` : where.label), change),
					h("div", { class: "zb-su-set" }, h("span", { class: "zb-su-set-name" }, "Notion"),
						h("span", { id: "zb-su-notion-state", class: "zb-su-set-value" }, notion ? "已經接上" : "還沒接上"), connect)),
				news.el,
				box,
				files && where.kind === "folder" && more("obsidian", "想用 Obsidian 看這些筆記",
					p("hint", !where.stored && "先做第一份筆記，資料夾就會出現。", `在 Obsidian 的「開啟資料夾為儲存庫」按「開啟」，選「${where.name}」就好，不用搬檔案。`)),
				where.stored && files && (notion || (service && state.back !== "start")) && row(button("no-files", "不存成檔案", () => {
					setPref("obsidian.vaultPath", "");
					return place(++turn, "之後不再寫檔案。做好的檔案都還在。");
				}, "link")),
			], [space(), button("ok", "好", () => leave(), "primary")]);
		}

		/** Three steps to a Notion database: a token, a page shared with it, the database there. */
		async function notionBox(box) {
			let news = message("notion-status");
			let hasToken = await hasSecret("notionToken");
			if (!here()) return;
			let token = h("input", { type: "password", id: "zb-su-notion-token", class: "zb-su-input", autocomplete: "off",
				placeholder: hasToken ? "已經存了一組，不用再貼" : "ntn_…", "aria-label": "Notion 的 token" });
			let pages = h("div", { id: "zb-su-notion-pages", class: "zb-su-pages", role: "radiogroup", "aria-label": "放資料庫的頁面" });
			let found = [];
			let create = button("notion-create", "在這裡建立文獻資料庫", () => attempt(async () => {
				let page = found.find((_, i) => pages.querySelectorAll("input")[i].checked);
				if (!page) return news.say("先選一個頁面。", true);
				news.say("建立中…");
				let db = await ZB().main.createNotionDatabase({ parentPageId: page.id });
				setPref("notion.database", db.url);
				return here() && place(++turn, `✓ 資料庫建好了，在 Notion 的「${page.title || "沒有標題的頁面"}」裡面。`);
			}), "primary");
			create.hidden = true;

			/** One Notion call: its error in words (notion.js), next to the buttons. */
			let attempt = fn => work(async () => {
				try {
					await fn();
				}
				catch (e) {
					log(e);
					if (here()) news.say(because(e), true);
				}
			});

			/** The token into the login manager (never prefs); false when there is none. */
			async function useToken() {
				let typed = token.value.trim();
				if (typed && !/^(ntn|secret)_\w{20,}$/.test(typed)) {
					refuse(token, news.say, "這不是 Notion 的 token，或沒有複製完整。token 是 ntn_ 開頭的一長串字。回到 Notion，整段複製，再貼一次。");
					return false;
				}
				if (typed) {
					await ZB().secrets.set("notionToken", typed);
					hasToken = true;
					token.value = "";
					token.setAttribute("placeholder", "已經存了一組，不用再貼");
				}
				if (!hasToken) refuse(token, news.say, "先貼上 token。");
				return hasToken;
			}

			let read = () => attempt(async () => {
				if (!(await useToken())) return;
				token.removeAttribute("aria-invalid");
				news.say("讀取頁面中…");
				found = await ZB().main.listNotionPages();
				if (!here()) return;
				pages.replaceChildren(...found.map((page, i) => h("label", {},
					h("input", { type: "radio", name: "zb-su-notion-page", value: page.id, checked: found.length === 1 }), " ",
					`${page.icon ? `${page.icon} ` : ""}${page.title || "沒有標題的頁面"}`)));
				create.hidden = !found.length;
				doc.getElementById("zb-su-ok").classList.toggle("zb-su-primary", create.hidden);
				news.say(found.length ? "資料庫要放在哪一頁？" : "還看不到任何頁面。照第 3 步分享一個，再按「讀取頁面」。", !found.length);
			});

			let link = h("input", { type: "text", id: "zb-su-notion-database", class: "zb-su-input", autocomplete: "off", spellcheck: "false",
				placeholder: "https://www.notion.so/…", "aria-label": "資料庫的連結" });
			link.value = textPref("notion.database");
			let useDatabase = () => attempt(async () => {
				let url = link.value.trim();
				if (!ZB().notion.parseNotionId(url)) return refuse(link, news.say, "這不是 Notion 資料庫的連結。在 Notion 打開資料庫，複製網址，再貼一次。");
				if (!(await useToken())) return null;
				news.say("測試中…");
				let before = textPref("notion.database");
				let failed = null;
				setPref("notion.database", url);
				try {
					// Only the default database is of interest here; routing rules may name others
					await ZB().main.testNotion({ defaultName: "", ok: () => "", failed: (name, e) => {
						if (!name) failed = e;
						return "";
					} });
					if (failed) throw failed;
				}
				catch (e) {
					setPref("notion.database", before);
					throw e;
				}
				return here() && place(++turn, "✓ Notion 接好了。");
			});

			listen(token, "input", () => (/^(ntn|secret)_\w{20,}$/.test(token.value.trim()) ? read() : null));
			onEnter(token, read);
			onEnter(link, useDatabase);
			box.replaceChildren(
				h("ol", { class: "zb-su-howto" },
					h("li", {}, button("notion-integration", "在 Notion 建立一個 integration", ev => openPage(NOTION_URL, ev.target), "link")),
					h("li", {}, "把 token 貼在這裡", row(token, button("notion-read", "讀取頁面", read))),
					h("li", {}, "把一個頁面分享給它：在那一頁按 ⋯ → Connections，選你的 integration")),
				news.el, pages, row(create),
				more("notion-own", "我已經有資料庫", row(link, button("notion-use", "用這個資料庫", useDatabase))),
				row(button("notion-guide", "看詳細步驟", ev => openPage(`${GUIDE}${english() ? "en/" : ""}setup.md${english() ? "#notion" : "#%E7%94%A8-notion"}`, ev.target), "link")));
			dim();
			token.focus();
			if (hasToken) await read();
		}

		// ---------- keys ----------

		listen(doc, "keydown", (ev) => {
			if (ev.key === "Escape" && !ev.isComposing) opts.onClose();
		});

		return {
			go,
			busy: () => busy,
			setLanguage,
			stop() {
				closed = true;
				endConnection();
			},
		};
	}

	// ---------- the window ----------

	/** Closed by the user: the window has done its job, whatever screen it was on. */
	function finish(it) {
		it.view.stop();
		if (!alive() || quitting()) return;
		setPref(DONE_PREF, true);
		if (waiting() && !it.view.busy()) ZB().main.notify("ZotMax", "要開始時，按 Zotero 上方的 ZotMax 圖示 → 開始使用 ZotMax…");
	}

	function close({ done = true } = {}) {
		let it = current;
		current = null;
		if (!it) return;
		if (it.view) {
			if (done) finish(it);
			else it.view.stop();
		}
		try {
			if (!it.win.closed) it.win.close();
		}
		catch (e) {}
	}

	const isOpen = () => !!(current && !current.win.closed);

	/** The screen to begin with and what it is about. "auto": which paper, until this profile is set up; then what is set up. */
	async function firstScreen(opts) {
		if (opts.resume) {
			let { screen, item, ...rest } = opts.resume;
			let found = item ? await Zotero.Items.getAsync(item) : null;
			return [screen, Object.assign(rest, { item: found || null, made: !!(rest.made && found) })];
		}
		let screen = opts.screen || "auto";
		if (screen === "auto") screen = waiting() || !(await evidence()).length ? "start" : "ready";
		return [screen, { item: opts.item || null, made: false, first: false, back: "", asked: !!opts.asked, purpose: opts.purpose || "note" }];
	}

	/**
	 * Open the window for a main window (default: the most recent one). An open one comes to the front, on the screen
	 * asked for unless something is running in it. opts: screen, item, purpose; resume: takeResume(); onOpen(dialogWindow,
	 * view) once it shows its first screen (tests). Resolves with the dialog window, or null.
	 */
	async function open(win, opts = {}) {
		if (!alive()) return null;
		win = win || Zotero.getMainWindow();
		if (isOpen()) {
			let { win: dialog, view } = current;
			dialog.focus();
			if (view && !view.busy() && opts.screen && opts.screen !== "auto") await view.go(...await firstScreen(opts));
			return dialog;
		}
		let it = null;
		try {
			// A fresh window name each time, so reopening right after closing never gets the closing window
			let dialog = win.openDialog(DIALOG_URL, `${DIALOG_NAME}-${++openCount}`, "chrome,dialog=no,resizable,centerscreen");
			it = current = { win: dialog, view: null };
			let [rootEl, first] = await Promise.all([
				ZB().palette.waitForDialog(dialog, { root: DIALOG_ROOT, what: "視窗沒有打開" }), firstScreen(opts)]);
			if (current !== it || !alive()) return null;
			it.view = render(dialog.document, rootEl, {
				win,
				onLanguage: async (id, resume) => {
					let L = ZB().languages;
					if ((isDone() || textPref("obsidian.vaultPath")) && !L.confirmChange(dialog, id)) return false;
					Zotero.ZoteroBridgeResume = JSON.stringify(resume);
					await L.change(id);
					return true;
				},
				onClose: () => close(),
			});
			// The window's own close button. Closed by Zotero quitting: nothing is written, as in shutdown()
			dialog.addEventListener("unload", () => {
				if (current !== it) return;
				current = null;
				finish(it);
			});
			await it.view.go(...first);
			if (opts.onOpen) opts.onOpen(dialog, it.view);
			return dialog;
		}
		catch (e) {
			log(e);
			if (it && current === it) close({ done: false });
			if (alive()) ZB().main.notify("ZotMax", `「開始使用 ZotMax」沒有打開：${because(e)}`);
			return null;
		}
	}

	/** A command wants AI and there is none: screen C, for that paper. purpose "other": not a note, so 網頁版 AI can't do it. */
	function needAI(win, { purpose = "note", item = null } = {}) {
		return open(win, { screen: "ai", purpose, item, asked: true });
	}

	/** Closes the window without marking anything (Zotero quitting is not the user closing it). */
	function shutdown() {
		if (autoTimer) clearTimeout(autoTimer);
		autoTimer = null;
		close({ done: false });
		live = false;
	}

	const api = (root.ZB = root.ZB || {}).setup = {
		DIALOG_URL,
		// Signing in at OpenRouter instead of copying a key (openrouter-connect.js). True once that has been tried with
		// a real account; until then the same button opens the page with the keys, and the box for the key is open
		SIGN_IN_READY: false,
		// Pages of the website ({lang}: zh or en): the film, and how to get a key (site/start.html; pictures and a film).
		// The second one is for pasting a key: with SIGN_IN_READY its link is not shown
		VIDEO_URL: "https://bobyu89.github.io/ZotMax/?lang={lang}#video",
		KEY_STEPS_URL: "https://bobyu89.github.io/ZotMax/start.html?lang={lang}#key",
		init, shutdown, open, close, needAI, waiting, noteWritten, readerOpened, connectedAI, decide, evidence, readKey,
		get isOpen() { return isOpen(); },
	};
})(this);
