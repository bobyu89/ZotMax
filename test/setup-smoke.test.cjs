// 開始使用 ZotMax, the start window (content/setup.js), through the real plugin in a mocked Zotero with jsdom windows:
// when it opens by itself, the way from a paper to the first note (first-paper.js is a stand-in), where notes go, and
// AI: the pasted key, signing in at a pretend OpenRouter, the chat website, the first draft and its press of its own.
// Also here: the settings pane's 「建立新的資料庫…」, the command in every menu, and the language of the whole add-on.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const { builtRoot } = require("./edition.cjs");

const ROOT = path.join(__dirname, "..");
const ROOT_URI = "file://" + ROOT + "/";
const P = "extensions.zotero-bridge.";
const PLUGIN_ID = "zotero-bridge@bobyu89.github.io";
const DONE = P + "setup.done";
const FIRST = P + "setup.firstNote";
const NOTICE = P + "features.identityNotice";
const CLAUDE_KEY = "sk-ant-api03-e2eTESTkey_0123456789abcdef";
const NOTION_TOKEN = "ntn_smoke_token_0123456789";
const NOTION_DB = "https://www.notion.so/me/Literature-0123456789abcdef0123456789abcdef?v=1";
const ROUTER_KEY = "sk-or-v1-" + "0123456789abcdef".repeat(4);
const OPENAI_KEY = "sk-proj-e2eTESTkey_0123456789abcdef";
const DOCS = "/home/me/Documents";
const NOTES_FOLDER = DOCS + "/ZotMax 筆記";
const PAPER = "Sleep and learning in nursing students";

const MAIN_WINDOW = `<!DOCTYPE html><html><body>
<toolbar id="zotero-toolbar-item-tree">
	<hbox id="zotero-items-toolbar">
		<toolbarbutton id="zotero-tb-note-add" class="zotero-tb-button" tabindex="-1" type="menu"></toolbarbutton>
		<input id="zotero-tb-search">
	</hbox>
</toolbar>
</body></html>`;

const XUL_FILES = {
	"chrome://zotero-bridge/content/setup.xhtml": "setup.xhtml",
	"chrome://zotero-bridge/content/palette.xhtml": "palette.xhtml",
};

/**
 * files: path → "directory" | "regular" (IOUtils.stat); logins: the login manager's entries;
 * prefs: initial prefs (full names); locale: Zotero's interface language; root: the add-on's folder.
 */
function makeEnv({ prefs = {}, files = {}, logins = [], locale, root = ROOT } = {}) {
	let items = new Map();
	let nextID = 100;
	let errors = [];
	let debug = [];
	let prefsOpened = [];
	let dialogs = [];
	// Zotero's own windows with a page in them (Zotero.openInViewer)
	let viewers = [];
	let launched = [];
	let copied = [];
	let notices = [];
	// The folder window: what it gives back (null: cancelled)
	let picker = { file: null };
	let selection = { items: [], sorted: [] };

	class MockItem {
		constructor(type, fields = {}) {
			this.id = nextID++;
			this.key = `KEY${this.id}`;
			this.itemType = type;
			this.libraryID = 1;
			this.deleted = false;
			this.parentID = null;
			this.fields = fields;
			items.set(this.id, this);
		}
		get parentItem() { return this.parentID ? items.get(this.parentID) : undefined; }
		isRegularItem() { return !["note", "attachment", "annotation"].includes(this.itemType); }
		getField(f) { return this.fields[f] || ""; }
		getTags() { return []; }
		getNotes() { return []; }
		getAttachments() { return []; }
		getDisplayTitle() { return this.fields.title || ""; }
	}

	// The suites below were written for the flat vault layout; vault-layout-smoke covers the organized one
	let prefStore = Object.assign({ "extensions.zotero-bridge.obsidian.structure": "flat" }, prefs);
	let dom = new JSDOM(MAIN_WINDOW);
	let win = dom.window;
	win.document.createXULElement = tag => win.document.createElement(tag);
	win.MozXULElement = { insertFTLIfNeeded: () => {} };
	win.ZoteroPane = {
		getSelectedItems: () => selection.items,
		getSelectedCollections: () => [],
		getSortedItems: () => selection.sorted,
		getSelectedLibraryID: () => 1,
	};
	win.openDialog = (url, name, features) => {
		let page = url.replace("chrome://zotero-bridge/content/", "");
		assert.ok(XUL_FILES[url.replace("/content/en/", "/content/")], `unexpected window ${url}`);
		assert.match(features, /chrome/);
		let d = new JSDOM(fs.readFileSync(path.join(root, "content", page), "utf8"), { contentType: "application/xml" });
		let closed = false;
		d.window.close = () => {
			closed = true;
		};
		Object.defineProperty(d.window, "closed", { get: () => closed });
		d.window.zbFocused = 0;
		d.window.focus = () => { d.window.zbFocused++; };
		d.window.zbName = name;
		d.window.zbURL = url;
		dialogs.push(d.window);
		return d.window;
	};

	let defaults = {};
	let reloads = [];
	let asked = [];
	let Zotero = {
		isMac: false,
		locale,
		Prefs: {
			get: k => (k in prefStore ? prefStore[k] : defaults[k]),
			set: (k, v) => {
				prefStore[k] = v;
			},
			clear: (k) => {
				delete prefStore[k];
			},
			registerObserver: () => Symbol("o"),
			unregisterObserver: () => {},
		},
		MenuManager: { registerMenu: o => o.menuID, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: o => o.paneID, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [win],
		getMainWindow: () => win,
		getActiveZoteroPane: () => win.ZoteroPane,
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			exists: id => items.has(id),
			getByLibraryAndKey: () => false,
			getAll: async () => [...items.values()],
			getAsync: async id => items.get(id) || false,
		},
		Libraries: { userLibraryID: 1, get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Collections: { get: () => null, getByParent: () => [] },
		Utilities: {
			Internal: {
				openPreferences: (...args) => {
					prefsOpened.push(args);
					return { closed: false };
				},
				copyTextToClipboard: t => copied.push(t),
			},
		},
		ProgressWindow: class {
			constructor() {
				this.ItemProgress = class {
					setText() {}
					setProgress() {}
					setError() {}
				};
			}
			changeHeadline() {}
			addDescription(t) { notices.push(t); }
			show() {}
			startCloseTimer() {}
		},
		launchURL: (url) => { launched.push(url); },
		File: {
			getResourceAsync: async url => fs.promises.readFile(url.replace("file://", ""), "utf8"),
		},
		logError: (e) => { errors.push(e); },
		debug: (t) => { debug.push(String(t)); },
	};
	Zotero.Item = MockItem;

	let context = vm.createContext({
		Zotero, console, TextDecoder, TextEncoder, setTimeout, clearTimeout,
		IOUtils: {
			exists: async p => p in files,
			stat: async (p) => {
				if (!(p in files)) throw new Error(`NotFoundError: ${p}`);
				return { type: files[p], path: p };
			},
			makeDirectory: async (p) => {
				if (files[p] === "locked") throw new Error("Access denied");
				files[p] = "directory";
			},
			writeUTF8: async (p) => { files[p] = "regular"; },
			remove: async (p) => { delete files[p]; },
		},
		PathUtils: { join: (...parts) => path.posix.join(...parts), filename: p => path.basename(p) },
		fetch: async (url) => { throw new Error(`unexpected request ${url}`); },
		Components: {
			Constructor: function () {
				return function (origin, formActionOrigin, httpRealm, username, password) {
					Object.assign(this, { origin, httpRealm, username, password });
				};
			},
			interfaces: { nsILoginInfo: {} },
		},
		DOMParser: new JSDOM("").window.DOMParser,
		ChromeUtils: {
			importESModule: () => ({
				AddonManager: { getAddonByID: async id => ({ reload: async () => { reloads.push(id); } }) },
				FilePicker: class {
					constructor() { Object.assign(this, { modeGetFolder: 2, returnOK: 0 }); }
					init(w, title, mode) { assert.equal(mode, 2); }
					async show() {
						this.file = picker.file;
						return picker.file ? 0 : 1;
					}
				},
			}),
		},
		crypto: require("node:crypto").webcrypto, btoa, URL, URLSearchParams,
		Services: {
			scriptloader: {
				loadSubScript: (url) => {
					let file = url.replace("file://", "");
					vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
				},
				loadSubScriptWithOptions: (url, { target }) => {
					vm.runInNewContext(fs.readFileSync(url.replace("file://", ""), "utf8"), target);
				},
			},
			// confirmEx: the language questions; the first button unless a test answers otherwise
			prompt: {
				BUTTON_POS_0: 1, BUTTON_POS_1: 256, BUTTON_TITLE_IS_STRING: 127,
				confirm: () => true,
				confirmEx: (w, title, text) => { asked.push(text); return asked.answer || 0; },
			},
			dirsvc: {
				get: (key) => {
					if (key === "Docs") return { path: DOCS };
					throw new Error(`no ${key}`);
				},
			},
			wm: { getEnumerator: type => (type === "zotero:basicViewer" ? viewers : []) },
			prefs: {
				prefHasUserValue: k => k in prefStore,
				getBranch: prefix => ({ getChildList: () => Object.keys({ ...defaults, ...prefStore }).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length)) }),
				getDefaultBranch: () => Object.fromEntries(["setStringPref", "setBoolPref", "setIntPref"].map(f => [f, (k, v) => { defaults[k] = v; }])),
			},
			// An in-memory login manager, so secrets.js stores and finds what the wizard saves
			logins: {
				searchLoginsAsync: async ({ origin, httpRealm }) => logins.filter(l => l.origin === origin && l.httpRealm === httpRealm),
				addLoginAsync: async (l) => {
					logins.push(l);
					return l;
				},
				modifyLoginAsync: async (old, l) => {
					logins.splice(logins.indexOf(old), 1, l);
				},
				removeLoginAsync: async (l) => {
					logins.splice(logins.indexOf(l), 1);
				},
			},
		},
	});
	vm.runInContext(fs.readFileSync(path.join(root, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return { reloads, asked, defaults, context, Zotero, MockItem, prefStore, notices, errors, debug, prefsOpened, dialogs, viewers, launched, copied, picker, selection, win, logins, files };
}

async function setup(opts = {}) {
	let env = makeEnv(opts);
	if (opts.resume) env.Zotero.ZoteroBridgeResume = opts.resume;
	let reason = opts.reason === undefined ? "" : `, ${opts.reason}`;
	await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(opts.root ? `file://${opts.root}/` : ROOT_URI)} }${reason})`, env.context);
	env.ZB = env.context.ZB;
	if (env.ZB) firstPaper(env);
	return env;
}

const tick = (ms = 10) => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(fn, what, ms = 3000) {
	let end = Date.now() + ms;
	while (Date.now() < end) {
		let v = fn();
		if (v) return v;
		await tick(10);
	}
	throw new Error(`timed out waiting for ${what}`);
}

/**
 * What first-paper.js does, without Zotero (its own tests cover it): one paper, notes in 文件／ZotMax 筆記 unless the
 * settings say otherwise. env.paper: the item; env.fp: what was asked of it, and what to answer.
 */
function firstPaper(env) {
	let ZB = env.ZB;
	let paper = env.paper = new env.MockItem("journalArticle", { title: PAPER });
	let fp = env.fp = { candidate: null, pdf: "/pdf/paper.pdf", made: [], opened: [], lookups: 0, fail: null, noMetadata: false, found: false, hold: null, fellBack: "", remark: "", scanned: false, now: null };
	ZB.firstPaper = {
		candidate: async () => fp.candidate,
		// fp.now: a reference that arrived late has replaced env.paper
		current: item => (item === paper && fp.now) || item,
		pickPDF: async () => fp.pdf,
		place: async () => {
			let path = env.prefStore[P + "obsidian.vaultPath"];
			if (path) {
				let name = path.split("/").pop();
				return env.prefStore[P + "notes.app"] === "folder" ? { kind: "folder", path, name, label: path, stored: true }
					: { kind: "vault", path, name, label: `Obsidian「${name}」裡的「Zotero」資料夾`, stored: true };
			}
			if (ZB.main.notionTargets(ZB.main.vaultSettings()).size && stored(env, "notionToken").length) return { kind: "notion", path: "", name: "Notion", label: "Notion", stored: true };
			return { kind: "folder", path: NOTES_FOLDER, name: "ZotMax 筆記", label: "文件／ZotMax 筆記", stored: false };
		},
		preparePlace: async () => {
			if (fp.fail && fp.fail.code === "place" && env.prefStore[P + "obsidian.vaultPath"] === undefined) throw fp.fail;
			if (!env.prefStore[P + "obsidian.vaultPath"]) {
				env.prefStore[P + "obsidian.vaultPath"] = NOTES_FOLDER;
				env.prefStore[P + "notes.app"] = "folder";
			}
			return { path: NOTES_FOLDER, fellBack: fp.fellBack };
		},
		make: async (win, source, { onStep }) => {
			assert.equal(win, env.win, "the main window, not the dialog");
			fp.made.push(source);
			for (let step of ["import", "lookup", "write"]) {
				onStep(step, "now");
				if (fp.hold) await fp.hold;
				if (fp.fail && fp.fail.code === step) throw fp.fail;
				onStep(step, step === "lookup" && source.practice ? "skipped" : "done");
			}
			ZB.setup.noteWritten();
			return { item: paper, noMetadata: fp.noMetadata, remark: fp.remark, note: {} };
		},
		lookUpAgain: async () => {
			fp.lookups++;
			return { item: paper, found: fp.found, kept: fp.kept, remark: fp.remark };
		},
		preview: async item => ({ title: item.getDisplayTitle(), byline: "Lin et al., 2026", abstract: "Sixty students took part.", highlights: 0, noMetadata: fp.noMetadata, scanned: fp.scanned }),
		openPDF: async (win, item) => {
			fp.opened.push(item);
			return fp.noPDF !== true;
		},
		shutdown() {},
	};
}

/** Open the window as the command does (opts: setup.open()); $: an element by its ID without zb-su-. */
async function openStart(env, opts = {}) {
	let view = null;
	let dialog = await env.ZB.setup.open(env.win, Object.assign({ onOpen: (w, v) => { view = v; } }, opts));
	assert.ok(dialog, "the window opened");
	return hands(env, dialog, view);
}

function hands(env, dialog, view) {
	let doc = dialog.document;
	let $ = id => doc.getElementById(`zb-su-${id}`);
	return {
		dialog, view, doc, $,
		screen: () => doc.querySelector("[data-zb-screen]").getAttribute("data-zb-screen"),
		heading: () => $("heading").textContent,
		text: () => doc.getElementById("zb-setup").textContent,
		until: screen => waitFor(() => doc.querySelector(`[data-zb-screen="${screen}"]`) && !(view && view.busy()), `screen ${screen}`),
		click(id) {
			let b = $(id);
			assert.ok(b, `no button ${id}`);
			b.click();
		},
		// The one filled button
		main: () => [...doc.querySelectorAll(".zb-su-primary")].filter(b => !b.closest("[hidden]")).map(b => b.id.replace("zb-su-", "")),
		type(id, value) {
			let input = $(id);
			assert.ok(input, `no ${id}`);
			input.value = value;
			input.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
		},
		key(el, key) {
			el.dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", { key, bubbles: true }));
		},
	};
}

/** Prefs that hold a value like this (secrets must never be among them). */
function prefsHolding(env, text) {
	return Object.entries(env.prefStore).filter(([, v]) => String(v).includes(text)).map(([k]) => k);
}

function stored(env, name) {
	return env.logins.filter(l => l.username === name).map(l => l.password);
}

const titleOf = doc => doc.documentElement.getAttribute("title");

const saved = (username, password) => ({ origin: "chrome://zotero-bridge", httpRealm: "Zotero Bridge", username, password });

function ftl(lang) {
	return fs.readFileSync(path.join(ROOT, "locale", lang, "zotero-bridge.ftl"), "utf8");
}

function ftlText(text, id) {
	let m = new RegExp(`^${id} =\\n {4}\\.label = (.+)$`, "m").exec(text) || new RegExp(`^${id} = (.+)$`, "m").exec(text);
	return m ? m[1] : null;
}

// ---------- when it opens by itself ----------

test("decide(): a profile with nothing set up opens it; one in use is marked done silently; done or no reason never opens", async () => {
	let S = (await setup()).ZB.setup;
	for (let reason of [5, 1, 7]) assert.equal(S.decide({ reason, done: false, evidence: [] }), "open");
	assert.equal(S.decide({ reason: 7, done: false, evidence: ["obsidian.vaultPath"] }), "mark-done");
	assert.equal(S.decide({ reason: 5, done: false, evidence: ["anthropicKey"] }), "mark-done");
	assert.equal(S.decide({ reason: 5, done: true, evidence: [] }), "skip");
	assert.equal(S.decide({ reason: undefined, done: false, evidence: [] }), "skip");
});

test("auto-open: a fresh install opens it once, after the main window is ready, and waits for the first note", async () => {
	let ready;
	let env = makeEnv();
	env.Zotero.uiReadyPromise = new Promise((resolve) => {
		ready = resolve;
	});
	await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} }, 5)`, env.context);
	env.ZB = env.context.ZB;
	firstPaper(env);
	let viewer = viewerOriginalURI => ({ viewerOriginalURI, close() { env.viewers.splice(env.viewers.indexOf(this), 1); } });
	let page = viewer("https://example.org/");
	env.viewers.push(page, viewer("chrome://mozapps/content/extensions/aboutaddons.html"));
	await tick(50);
	assert.equal(env.dialogs.length, 0, "nothing before the main window is ready");
	ready();
	let dialog = await waitFor(() => env.dialogs[0], "the window", 4000);
	assert.equal(dialog.zbURL, "chrome://zotero-bridge/content/setup.xhtml");
	assert.match(dialog.zbName, /^zotero-bridge-setup-\d+$/);
	let w = hands(env, dialog);
	await w.until("start");
	assert.equal(w.heading(), "選一篇論文，做成第一份筆記");
	assert.deepEqual(env.viewers, [page], "the window with the plugins would lie on top of this one (Linux)");
	assert.equal(env.prefStore[FIRST], "waiting");
	assert.equal(env.prefStore[DONE], undefined, "opening alone does not mark it done");
	// Only once per session
	await env.ZB.setup.init({ reason: 5, delayMs: 0 });
	assert.equal(env.dialogs.length, 1);
	env.ZB.setup.close();
	assert.equal(env.prefStore[DONE], true);
	assert.equal(env.ZB.setup.waiting(), true, "closed without a note: the command stays first in the menu");
	assert.deepEqual(env.notices, ["要開始時，按 Zotero 上方的 ZotMax 圖示 → 開始使用 ZotMax…"], "and the way back is said");
	env.ZB.setup.noteWritten();
	assert.equal(env.ZB.setup.waiting(), false);
	assert.deepEqual(env.errors, []);
});

test("auto-open: a profile in use never sees it, and nothing of it changes but setup.done; the old notice counts as seen", async () => {
	let start = async (opts, reason) => {
		let env = await setup(opts);
		await env.ZB.setup.init({ reason, delayMs: 0 });
		assert.equal(env.dialogs.length, 0);
		assert.equal(env.prefStore[FIRST], undefined);
		assert.deepEqual(env.errors, []);
		return env;
	};
	let vault = await start({ prefs: { [P + "obsidian.vaultPath"]: "/vault", [P + "features.version"]: 15, [NOTICE]: "pending" } }, 7);
	assert.equal(vault.prefStore[DONE], true, "set silently");
	assert.equal(vault.prefStore[NOTICE], "done");
	assert.ok(vault.debug.some(t => /start window mark-done; configured: obsidian\.vaultPath/.test(t)));
	// Only a key; only 網頁版 AI
	let keyed = await start({ logins: [saved("anthropicKey", CLAUDE_KEY)] }, 5);
	assert.equal(keyed.prefStore[DONE], true);
	assert.ok(!keyed.debug.some(t => t.includes(CLAUDE_KEY)), "the key is never in the debug output");
	assert.equal((await start({ prefs: { [P + "llm.provider"]: "manual" } }, 5)).prefStore[DONE], true);
	assert.equal((await start({ prefs: { [DONE]: true } }, 5)).prefStore[DONE], true);
	// Started without a reason (loaded by hand)
	assert.equal((await start({}, undefined)).prefStore[DONE], undefined);
	for (let line of [/^pref\("extensions\.zotero-bridge\.setup\.done", false\);$/m, /^pref\("extensions\.zotero-bridge\.setup\.firstNote", ""\);$/m]) {
		assert.match(fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8"), line);
	}
});

test("auto-open: Zotero closed before the first note was done: the next start opens it again, though the folder is stored already", async () => {
	let env = await setup({ prefs: { [FIRST]: "waiting", [P + "obsidian.vaultPath"]: NOTES_FOLDER, [P + "notes.app"]: "folder" } });
	await env.ZB.setup.init({ reason: 1, delayMs: 0 });
	let w = hands(env, env.dialogs[0]);
	assert.equal(w.heading(), "選一篇論文，做成第一份筆記");
	env.ZB.setup.close();
	let next = await setup({ prefs: { ...env.prefStore } });
	await next.ZB.setup.init({ reason: 1, delayMs: 0 });
	assert.equal(next.dialogs.length, 0, "closed by the student: never again");
});

test("open(): 「auto」 is the first paper until something is set up, then what is set up; an open window comes to the front", async () => {
	let env = await setup();
	let w = await openStart(env);
	assert.equal(w.screen(), "start");
	assert.equal(w.heading(), "選一篇論文，做成筆記", "not opened by itself: not called the first note");
	let front = w.dialog.zbFocused;
	assert.equal(await env.ZB.setup.open(env.win, { screen: "auto" }), w.dialog);
	assert.ok(w.dialog.zbFocused > front);
	assert.equal(w.screen(), "start");
	await env.ZB.setup.needAI(env.win, { purpose: "note", item: env.paper });
	assert.deepEqual([env.dialogs.length, w.screen()], [1, "ai"], "the same window, on the screen asked for");
	env.ZB.setup.close();

	let used = await setup({ prefs: { [P + "obsidian.vaultPath"]: "/vaults/Thesis" }, logins: [saved("openaiKey", OPENAI_KEY)] });
	let m = await openStart(used);
	assert.equal(m.heading(), "ZotMax 目前的設定");
	assert.equal(m.$("place").textContent, "Obsidian「Thesis」");
	assert.equal(m.$("ai").textContent, "還沒接上，不接也能用", "a key of a service that is not the chosen one");
	assert.deepEqual(m.main(), ["done"]);
	m.click("another");
	await m.until("start");
	assert.match(m.text(), /筆記放在：Obsidian「Thesis」裡的「Zotero」資料夾/);
	assert.deepEqual([...env.errors, ...used.errors], []);
});

test("the film: the first window has its button, and it opens the film in the window's language", async () => {
	for (const [language, words, lang] of [["zh-TW", "看 75 秒影片", "zh"], ["en-US", "Watch the 75-second video", "en"]]) {
		let env = await setup(language === "en-US" ? { root: await builtRoot(), locale: "en-US", prefs: { [LANGUAGE]: "en-US" } } : {});
		let w = await openStart(env);
		assert.equal(w.$("video").textContent, words);
		w.click("video");
		await tick(20);
		assert.deepEqual(env.launched, [`https://bobyu89.github.io/ZotMax/?lang=${lang}#video`]);
		assert.deepEqual(env.errors, []);
	}
});

test("connect AI: a link to the page that shows how to get a key, in the window's language; not when signing in needs no key", async () => {
	for (const [language, words, lang] of [["zh-TW", "申請 key，一步一步看", "zh"], ["en-US", "Get a key, step by step", "en"]]) {
		let env = await setup(language === "en-US" ? { root: await builtRoot(), locale: "en-US", prefs: { [LANGUAGE]: "en-US" } } : {});
		let w = await openStart(env);
		await w.view.go("ai");
		assert.equal(w.$("key-steps").textContent, words);
		w.click("key-steps");
		await tick(20);
		assert.deepEqual(env.launched, [`https://bobyu89.github.io/ZotMax/start.html?lang=${lang}#key`]);
		assert.ok(w.$("key"), "the box for the key is still there");
		env.ZB.setup.SIGN_IN_READY = true;
		await w.view.go("ai");
		assert.equal(w.$("key-steps"), null);
		assert.deepEqual(env.errors, []);
	}
});

// ---------- A and B: from a paper to its note ----------

test("a PDF becomes the first note: two presses, each step shown, then the PDF opens and the window is gone", async () => {
	let env = await setup({ prefs: { [FIRST]: "waiting" } });
	// The first note brings the colours to an Obsidian vault without a window of its own (main.js)
	env.prefStore[P + "obsidian.styleNews"] = true;
	let w = await openStart(env);
	assert.equal(titleOf(w.doc), "開始使用 ZotMax");
	assert.deepEqual(w.main(), ["pick"]);
	assert.match(w.text(), /筆記放在：文件／ZotMax 筆記/);
	assert.deepEqual(prefsHolding(env, NOTES_FOLDER), [], "nothing is written before the press");
	let go;
	env.fp.hold = new Promise((resolve) => { go = resolve; });
	w.click("pick");
	await waitFor(() => env.fp.made.length, "make()");
	w.click("change-place");
	w.click("later");
	await tick(20);
	let step = name => w.doc.querySelector(`[data-zb-step="${name}"]`);
	assert.equal(step("import").getAttribute("data-zb-state"), "now");
	assert.equal(step("import").parentNode.getAttribute("aria-live"), "polite");
	assert.equal(env.fp.made.length, 1, "nothing else starts meanwhile");
	assert.equal(w.dialog.closed, false);
	env.fp.hold = null;
	go();
	await w.until("ready");
	assert.deepEqual(env.fp.made.map(s => ({ ...s })), [{ path: "/pdf/paper.pdf" }]);
	assert.equal(w.heading(), "✓ 第一份筆記做好了");
	assert.match(w.text(), /筆記的顏色和版面裝好了。Obsidian 開著的話，請關掉再打開，一次就好。/);
	assert.equal(env.prefStore[P + "obsidian.styleNews"], false, "said once");
	assert.equal(w.doc.activeElement, w.$("heading"));
	assert.match(w.$("note").textContent, new RegExp(`${PAPER}.*Lin et al., 2026.*摘要 Sixty students.*你的劃線 還沒有`));
	assert.equal(env.prefStore[FIRST], "5", "the next readers open with the panel in view");
	assert.match(w.text(), /下一篇：把 PDF 拖進 Zotero/);
	assert.equal(w.$("pick"), null);
	assert.deepEqual(w.main(), ["open-pdf"]);
	w.click("open-pdf");
	w.click("open-pdf");
	await waitFor(() => w.dialog.closed, "the window to close");
	assert.deepEqual(env.fp.opened, [env.paper], "opened once");
	assert.equal(env.prefStore[DONE], true);
	assert.deepEqual(env.errors, []);
});

test("the paper at hand is offered, follows Zotero's list when the window is used again, and the practice paper needs no file", async () => {
	let env = await setup();
	env.fp.candidate = env.paper;
	let w = await openStart(env);
	assert.equal(w.$("paper").textContent, PAPER);
	assert.deepEqual(w.main(), ["make"]);
	assert.ok(w.$("pick"));
	let other = env.fp.candidate = new env.MockItem("journalArticle", { title: "Another paper" });
	w.dialog.dispatchEvent(new w.dialog.Event("focus"));
	await waitFor(() => w.$("paper").textContent === "Another paper", "the new selection");
	w.click("make");
	await w.until("ready");
	assert.equal(env.fp.made[0].item, other);
	assert.equal(w.heading(), "✓ 筆記做好了");
	assert.doesNotMatch(w.text(), /關掉再打開/);
	await w.view.go("start");
	// Cancelled in the file window: still here
	env.fp.pdf = null;
	w.click("pick");
	await tick(20);
	assert.equal(w.screen(), "start");
	// Nothing selected any more
	env.fp.candidate = null;
	w.dialog.dispatchEvent(new w.dialog.Event("focus"));
	await waitFor(() => !w.$("paper"), "no paper to offer");
	assert.deepEqual(w.main(), ["pick"]);
	w.click("practice");
	await w.until("ready");
	assert.equal(env.fp.made[1].practice, true);
	assert.deepEqual(env.errors, []);
});

test("what goes wrong is said next to a button that helps: the folder, the PDF, the note", async () => {
	let env = await setup();
	let w = await openStart(env);
	let failed = (code, message, item) => Object.assign(new Error(message), { code, item });
	env.fp.fail = failed("place", "沒有權限");
	w.click("pick");
	await waitFor(() => w.$("folder"), "another folder");
	assert.equal(w.$("start-error").textContent, "這個資料夾不能寫入：沒有權限");
	assert.deepEqual(w.main(), ["folder"]);
	// One that was chosen before and is gone: the sentence about it, with nothing before it
	env.fp.fail = Object.assign(failed("place", "找不到筆記資料夾：/E/notes。可能搬走、改名，或隨身碟、雲端硬碟還沒接上。"), { missing: true });
	await w.view.go("start");
	w.click("pick");
	await waitFor(() => /找不到/.test((w.$("start-error") || {}).textContent), "the missing folder");
	assert.match(w.$("start-error").textContent, /^找不到筆記資料夾：\/E\/notes。/);
	assert.deepEqual(w.main(), ["folder"]);
	// Another folder that can't be used either; then one that can: the same paper goes on
	env.files["/locked"] = "locked";
	env.picker.file = "/locked";
	w.click("folder");
	await waitFor(() => /「\/locked」不能寫入檔案/.test(w.$("start-error").textContent), "the second folder's error");
	env.picker.file = "/notes";
	env.fp.fail = failed("import", "檔案不是 PDF");
	w.click("folder");
	await waitFor(() => w.$("again"), "try again");
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], "/notes");
	assert.deepEqual({ ...env.fp.made.at(-1) }, { path: "/pdf/paper.pdf" });
	assert.equal(w.$("start-error").textContent, "PDF 沒有放進 Zotero：檔案不是 PDF");
	assert.ok(w.$("pick"), "or another PDF");
	// A file that will never do: another one is the only way on
	env.fp.fail = Object.assign(failed("import", "檔案不是 PDF"), { useless: true });
	w.click("again");
	await waitFor(() => w.$("pick") && !w.$("again"), "another PDF only");
	assert.deepEqual(w.main(), ["pick"]);
	assert.equal(w.$("pick").textContent, "選別的 PDF…");
	env.fp.fail = failed("write", "磁碟滿了", env.paper);
	w.click("pick");
	await waitFor(() => /沒有寫成/.test((w.$("start-error") || {}).textContent), "the note's error");
	env.fp.fail = null;
	w.click("again");
	await w.until("ready");
	assert.equal(env.fp.made.at(-1).item, env.paper, "not imported a second time");
	assert.equal(env.errors.length, 7);
	// Documents can't be written: said, and still said with the note
	await w.view.go("start");
	env.fp.fellBack = "文件／ZotMax 筆記";
	w.click("pick");
	await w.until("ready");
	assert.match(w.text(), /不能寫入文件／ZotMax 筆記，筆記改放在：/);
});

test("a scan: said on the screen of the note, with another PDF one press away; what failed beside the note is said, too", async () => {
	let env = await setup();
	Object.assign(env.fp, { scanned: true, remark: "Notion：沒有權限" });
	let w = await openStart(env);
	w.click("pick");
	await w.until("ready");
	assert.match(w.text(), /掃描檔，沒有文字可以劃線/);
	assert.doesNotMatch(w.text(), /打開 PDF 劃一句/);
	assert.equal(w.doc.querySelector(".zb-su-warning").textContent, "筆記檔寫好了，但有一件事沒做成：Notion：沒有權限");
	Object.assign(env.fp, { scanned: false, remark: "", pdf: "/pdf/with-text.pdf" });
	w.click("pick");
	await waitFor(() => /打開 PDF 劃一句/.test(w.text()), "the note of the other PDF");
	assert.equal(env.fp.made.at(-1).path, "/pdf/with-text.pdf");
	assert.deepEqual(env.errors, []);
});

test("a PDF dropped on the window is the paper, as if it was picked; not while something runs or on another screen", async () => {
	let env = await setup();
	let w = await openStart(env);
	let drag = (type, files = [{ mozFullPath: "/pdf/dropped.pdf" }], types = ["Files"]) => {
		let ev = new w.dialog.Event(type, { bubbles: true, cancelable: true });
		ev.dataTransfer = { types, files };
		w.$("heading").dispatchEvent(ev);
		return ev.defaultPrevented;
	};
	assert.equal(drag("dragover"), true, "Zotero shows that it can be dropped");
	assert.equal(drag("dragover", [], ["text/plain"]), false);
	let go;
	env.fp.hold = new Promise((resolve) => { go = resolve; });
	drag("drop");
	await waitFor(() => env.fp.made.length, "make()");
	drag("drop");
	env.fp.hold = null;
	go();
	await w.until("ready");
	assert.deepEqual(env.fp.made.map(s => s.path), ["/pdf/dropped.pdf"]);
	drag("drop", [{ mozFullPath: "/pdf/next.pdf" }]);
	await waitFor(() => env.fp.made.length === 2, "the next paper");
	await w.until("ready");
	await w.view.go("ai");
	drag("drop");
	await tick(20);
	assert.equal(env.fp.made.length, 2);
	assert.deepEqual(env.errors, []);
});

test("opened for one paper: that one is offered, whatever is selected in Zotero", async () => {
	let env = await setup();
	env.fp.candidate = new env.MockItem("journalArticle", { title: "Selected" });
	let w = await openStart(env, { screen: "start", item: env.paper });
	assert.equal(w.$("paper").textContent, PAPER);
	w.dialog.dispatchEvent(new w.dialog.Event("focus"));
	await tick(20);
	assert.equal(w.$("paper").textContent, PAPER);
	w.click("make");
	await w.until("ready");
	assert.equal(env.fp.made[0].item, env.paper);
	await w.view.go("start");
	assert.equal(w.$("paper").textContent, "Selected", "afterwards the next one");
});

test("a reference that arrived late: every screen goes on with the found paper", async () => {
	let env = await setup({ logins: [saved("openrouterKey", ROUTER_KEY)], prefs: { [P + "llm.provider"]: "openrouter" } });
	env.fp.noMetadata = true;
	let w = await openStart(env, { screen: "start" });
	w.click("pick");
	await w.until("ready");
	let found = env.fp.now = new env.MockItem("journalArticle", { title: "Found" });
	env.fp.noMetadata = false;
	await w.view.go("connected", { provider: "openrouter", known: null });
	assert.match(w.text(), /Found/);
	let ran = [];
	env.ZB.main.run = async (items) => { ran.push(...items); return { ok: 0, errors: ["busy"] }; };
	w.click("draft");
	await waitFor(() => ran.length, "the draft");
	assert.equal(ran[0], found);
	await waitFor(() => !w.view.busy(), "the end");
	await w.view.go("ready");
	assert.match(w.$("note").textContent, /Found/);
	assert.equal(w.doc.querySelector(".zb-su-warning"), null, "its reference is there");
});

test("no reference found: said in a line with a second try; a paper without a PDF says what to do", async () => {
	let env = await setup();
	env.fp.noMetadata = true;
	env.fp.noPDF = true;
	let w = await openStart(env);
	w.click("pick");
	await w.until("ready");
	assert.match(w.doc.querySelector(".zb-su-warning").textContent, /查不到這篇的書目/);
	w.click("look-up");
	await waitFor(() => /還是查不到/.test(w.$("ready-error").textContent), "still nothing");
	w.click("open-pdf");
	await waitFor(() => /沒有可以打開的 PDF/.test(w.$("ready-error").textContent), "no PDF");
	assert.equal(w.dialog.closed, false);
	env.fp.found = true;
	env.fp.noMetadata = false;
	w.click("look-up");
	await waitFor(() => !w.doc.querySelector(".zb-su-warning"), "found");
	assert.equal(env.fp.lookups, 2);
	assert.doesNotMatch(w.text(), /原來那一筆/);
	// The student had added something to the first item: it is still there, and the window says so
	env.fp.kept = true;
	env.fp.remark = "Notion：offline";
	await w.view.go("ready", { noMetadata: true });
	w.click("look-up");
	await waitFor(() => /原來那一筆.*都還在/.test(w.text()), "what is still there");
	assert.match(w.doc.querySelector(".zb-su-warning").textContent, /Notion：offline/);
	await w.view.go("start");
	w.click("pick");
	await w.until("ready");
	assert.doesNotMatch(w.text(), /原來那一筆/, "not said of the next paper");
	assert.deepEqual(env.errors, []);
});

test("closed half way: the note is finished and Zotero's corner says so", async () => {
	let env = await setup();
	let w = await openStart(env);
	let go;
	env.fp.hold = new Promise((resolve) => { go = resolve; });
	w.click("pick");
	await waitFor(() => env.fp.made.length, "make()");
	w.key(w.doc, "Escape");
	await waitFor(() => w.dialog.closed, "closed");
	assert.equal(env.prefStore[DONE], true);
	env.fp.hold = null;
	go();
	await waitFor(() => env.notices.length, "the notice");
	assert.deepEqual(env.notices, [`筆記做好了：${PAPER}`]);
	assert.deepEqual(env.errors, []);
});

// ---------- D: where notes go ----------

test("筆記放在哪裡: another folder (one with .obsidian is a vault) says what happens to the notes; 好 goes back", async () => {
	let env = await setup({ prefs: { [P + "obsidian.vaultPath"]: "/old", [P + "notes.app"]: "folder" } });
	let w = await openStart(env, { screen: "ready" });
	w.click("change-place");
	await w.until("place");
	assert.equal(w.$("place").textContent, "/old");
	assert.match(w.$("obsidian").textContent, /選「old」就好/);
	assert.doesNotMatch(w.$("obsidian").textContent, /先做第一份筆記/);
	assert.equal(w.$("no-files"), null, "files are the only place there is");
	// Cancelled: nothing
	w.click("folder");
	await tick(20);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], "/old");
	Object.assign(env.files, { "/vault": "directory", "/vault/.obsidian": "directory" });
	env.picker.file = "/vault";
	w.click("folder");
	await waitFor(() => w.$("place").textContent === "「vault」", "the vault");
	assert.equal(env.prefStore[P + "notes.app"], "obsidian");
	assert.match(w.$("place-status").textContent, /^做好的筆記留在原來的資料夾/);
	assert.equal(w.$("obsidian"), null);
	w.click("ok");
	await w.until("ready");
	assert.equal(w.$("place").textContent, "Obsidian「vault」");
	assert.deepEqual(env.errors, []);
});

test("筆記放在哪裡 before the first note: Obsidian can't open a folder that isn't there yet, and the window says so", async () => {
	let env = await setup({ prefs: { [FIRST]: "waiting" } });
	let w = await openStart(env, { screen: "place" });
	assert.match(w.$("obsidian").textContent, /先做第一份筆記，資料夾就會出現。在 Obsidian 的「開啟資料夾為儲存庫」按「開啟」，選/);
	// A Notion database that only a rule names is connected, too
	let ruled = await setup({ prefs: { [P + "routing.rules"]: JSON.stringify([{ name: "碩論", notionDatabase: NOTION_DB }]) }, logins: [saved("notionToken", NOTION_TOKEN)] });
	let r = await openStart(ruled, { screen: "ready" });
	assert.equal(r.$("place").textContent, "Notion");
});

test("不存成檔案 only with AI or Notion connected; then notes stay in Zotero", async () => {
	let env = await setup({ prefs: { [P + "obsidian.vaultPath"]: "/old", [P + "notes.app"]: "folder" }, logins: [saved("anthropicKey", CLAUDE_KEY)] });
	let w = await openStart(env, { screen: "place" });
	w.click("no-files");
	await waitFor(() => /目前不存檔案/.test(w.$("place").textContent), "no files");
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], "");
	await w.view.go("ready");
	assert.equal(w.$("place").textContent, "只在 Zotero");
	assert.equal(w.$("ai").textContent, "Claude");
	assert.deepEqual(env.errors, []);
});

/**
 * A fake Notion API for the plugin's own fetch (main.notionClient → notion.js): search lists `pages`,
 * POST /v1/databases creates a database from the request's columns, GET reads it back, PATCH adds columns.
 * opts.fail: { [method path]: [status, code] }.
 */
function fakeNotion(pages, opts = {}) {
	let calls = [];
	let databases = new Map();
	let json = (status, body) => ({ status, ok: status < 300, headers: { get: () => null }, text: async () => JSON.stringify(body) });
	let fetch = async (url, init) => {
		let p = String(url).replace("https://api.notion.com/v1/", "");
		assert.ok(String(url).startsWith("https://api.notion.com/v1/"), `unexpected request ${url}`);
		let body = init.body ? JSON.parse(init.body) : undefined;
		calls.push({ method: init.method, path: p, body, auth: init.headers.Authorization });
		let fail = opts.fail && opts.fail[`${init.method} ${p}`];
		if (fail) return json(fail[0], { object: "error", code: fail[1], message: "Could not find page." });
		if (p === "search") return json(200, { object: "list", has_more: false, next_cursor: null, results: pages() });
		if (p === "databases" && init.method === "POST") {
			let id = "fedcba98-7654-3210-fedc-ba98765432" + String(10 + databases.size);
			let props = {};
			let i = 0;
			for (let [name, def] of Object.entries(body.initial_data_source.properties)) props[name] = { id: `p${i++}`, type: Object.keys(def)[0] };
			databases.set(id, props);
			return json(200, { object: "database", id, url: `https://www.notion.so/${id.replace(/-/g, "")}`, data_sources: [{ id: `ds-${id}` }] });
		}
		let m = /^databases\/(.+)$/.exec(p);
		if (m && databases.has(m[1])) return json(200, { object: "database", id: m[1], data_sources: [{ id: `ds-${m[1]}` }] });
		m = /^data_sources\/ds-(.+)$/.exec(p);
		if (m && databases.has(m[1]) && init.method === "GET") return json(200, { object: "data_source", properties: databases.get(m[1]) });
		if (m && databases.has(m[1]) && init.method === "PATCH") return json(200, {});
		return json(404, { object: "error", code: "object_not_found", message: `Could not find ${p}` });
	};
	return { fetch, calls, databases };
}

const SHARED_PAGE = {
	object: "page", id: "aaaaaaaa-0000-0000-0000-000000000001", url: "https://www.notion.so/aaaaaaaa000000000000000000000001",
	parent: { type: "workspace", workspace: true }, icon: { type: "emoji", emoji: "🎓" },
	properties: { title: { type: "title", title: [{ plain_text: "碩論" }] } },
};
const OTHER_PAGE = {
	object: "page", id: "aaaaaaaa-0000-0000-0000-000000000002", url: "https://www.notion.so/aaaaaaaa000000000000000000000002",
	parent: { type: "page_id", page_id: "x" }, properties: { title: { type: "title", title: [{ plain_text: "Class notes" }] } },
};

test("Notion: a pasted token reads the pages by itself; one page is picked already; one press makes the database there", async () => {
	let env = await setup();
	let shared = [];
	let api = fakeNotion(() => shared);
	env.context.fetch = api.fetch;
	let w = await openStart(env, { screen: "place" });
	assert.equal(w.$("notion").hidden, true);
	w.click("notion-open");
	await waitFor(() => w.$("notion-token"), "the steps");
	assert.equal(w.$("notion").querySelectorAll("li").length, 3);
	w.click("notion-read");
	await waitFor(() => /先貼上 token/.test(w.$("notion-status").textContent), "no token yet");
	w.type("notion-token", "my token");
	w.click("notion-read");
	await waitFor(() => /不是 Notion 的 token/.test(w.$("notion-status").textContent), "not a token");
	assert.deepEqual([stored(env, "notionToken"), api.calls.length], [[], 0]);
	w.type("notion-token", NOTION_TOKEN);
	await waitFor(() => /還看不到任何頁面/.test(w.$("notion-status").textContent), "nothing shared");
	assert.deepEqual(stored(env, "notionToken"), [NOTION_TOKEN]);
	assert.deepEqual(prefsHolding(env, NOTION_TOKEN), []);
	assert.equal(w.$("notion-create").hidden, true);
	shared = [SHARED_PAGE, OTHER_PAGE];
	w.click("notion-read");
	await waitFor(() => w.$("notion-pages").children.length === 2, "two pages");
	assert.equal(w.$("notion-pages").querySelector("input:checked"), null, "two: the student picks");
	w.click("notion-create");
	await waitFor(() => /先選一個頁面/.test(w.$("notion-status").textContent), "pick one");
	shared = [SHARED_PAGE];
	w.click("notion-read");
	await waitFor(() => w.$("notion-pages").querySelector("input:checked"), "the only page is picked");
	assert.equal(api.databases.size, 0);
	w.click("notion-create");
	w.click("notion-create");
	await waitFor(() => w.$("notion-state").textContent === "已經接上", "connected");
	assert.equal(api.databases.size, 1);
	assert.equal(env.prefStore[P + "notion.database"], `https://www.notion.so/${[...api.databases.keys()][0].replace(/-/g, "")}`);
	assert.match(w.$("place-status").textContent, /在 Notion 的「碩論」裡面/);
	assert.deepEqual(env.errors, []);
});

test("Notion: a database of one's own is tested before it is kept", async () => {
	let env = await setup({ prefs: { [P + "notion.database"]: "" }, logins: [saved("notionToken", NOTION_TOKEN)] });
	let api = fakeNotion(() => [SHARED_PAGE]);
	env.context.fetch = api.fetch;
	let w = await openStart(env, { screen: "place" });
	w.click("notion-open");
	await waitFor(() => w.$("notion-pages") && w.$("notion-pages").children.length && !w.view.busy(), "a stored token is enough");
	w.type("notion-database", "my database");
	w.click("notion-use");
	await waitFor(() => /不是 Notion 資料庫的連結/.test(w.$("notion-status").textContent), "no link");
	w.type("notion-database", NOTION_DB);
	w.key(w.$("notion-database"), "Enter");
	await waitFor(() => /找不到這個 Notion 資料庫/.test(w.$("notion-status").textContent), "Notion's answer");
	assert.equal(env.prefStore[P + "notion.database"], "", "a link that doesn't work is not kept");
	await waitFor(() => !w.view.busy(), "the end");
	api.databases.set("01234567-89ab-cdef-0123-456789abcdef", {});
	w.click("notion-use");
	await waitFor(() => w.$("notion-state").textContent === "已經接上", "connected");
	assert.equal(env.prefStore[P + "notion.database"], NOTION_DB);
});

test("settings pane 「建立新的資料庫…」: next to the database link; cancel or no shared page creates nothing; a pick creates one, stores the link and tests", async () => {
	let env = await setup({ logins: [{ origin: "chrome://zotero-bridge", httpRealm: "Zotero Bridge", username: "notionToken", password: NOTION_TOKEN }] });
	let shared = [];
	let notionApi = fakeNotion(() => shared);
	env.context.fetch = notionApi.fetch;
	let asked = [];
	let pick = null;
	env.context.Services.prompt.select = (win, title, text, labels, out) => {
		asked.push({ title, text, labels: [...labels] });
		if (pick === null) return false;
		out.value = pick;
		return true;
	};
	let xhtml = fs.readFileSync(path.join(ROOT, "content", "preferences.xhtml"), "utf8");
	let pane = new JSDOM(`<box xmlns="http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul" xmlns:html="http://www.w3.org/1999/xhtml">${xhtml}</box>`, { contentType: "application/xml" }).window;
	let button = pane.document.getElementById("zb-notion-create");
	assert.ok(button, "the button in preferences.xhtml");
	assert.equal(button.closest("[data-zb-section]").getAttribute("data-zb-section"), "notion");
	assert.equal(button.getAttribute("data-l10n-id"), "zotero-bridge-notion-create");
	assert.equal(button.getAttribute("label"), ftlText(ftl("zh-TW"), "zotero-bridge-notion-create"));
	assert.ok(ftlText(ftl("en-US"), "zotero-bridge-notion-create"));
	let field = pane.document.getElementById("zb-notion-database");
	assert.equal(field.getAttribute("preference"), "extensions.zotero-bridge.notion.database");
	assert.equal(button.parentNode, field.parentNode, "next to the database field");
	let hint = pane.document.querySelector('[data-l10n-id="zotero-bridge-notion-create-hint"]');
	assert.equal(hint.textContent, ftlText(ftl("zh-TW"), "zotero-bridge-notion-create-hint"));
	assert.ok(ftlText(ftl("en-US"), "zotero-bridge-notion-create-hint"));
	env.Zotero.ZoteroBridge = env.ZB;
	let paneScope = vm.createContext({ Zotero: env.Zotero, window: pane, document: pane.document, Event: pane.Event, setTimeout, clearTimeout });
	vm.runInContext(fs.readFileSync(path.join(ROOT, "content", "preferences.js"), "utf8"), paneScope);
	let status = () => pane.document.getElementById("zb-notion-status").textContent;
	// Nothing shared: how to share, no prompt
	await pane.ZoteroBridgePrefs.createNotionDatabase();
	assert.match(status(), /還看不到任何 Notion 頁面/);
	assert.match(status(), /⋯ → Connections（連結）→ 選你的 integration/);
	assert.equal(asked.length, 0);
	// Cancel: nothing created
	shared = [SHARED_PAGE, OTHER_PAGE];
	await pane.ZoteroBridgePrefs.createNotionDatabase();
	assert.equal(status(), "已取消，沒有建立資料庫。");
	assert.deepEqual(asked[0].labels, ["🎓 碩論", "Class notes"]);
	assert.equal(asked[0].title, "建立新的 Notion 資料庫");
	assert.match(asked[0].text, /「ZotMax 文獻」資料庫/);
	assert.equal(notionApi.databases.size, 0);
	assert.equal(env.prefStore[P + "notion.database"], undefined);
	// Pick Class notes
	pick = 1;
	await pane.ZoteroBridgePrefs.createNotionDatabase();
	assert.equal(notionApi.databases.size, 1);
	let create = notionApi.calls.find(c => c.method === "POST" && c.path === "databases");
	assert.deepEqual(create.body.parent, { type: "page_id", page_id: OTHER_PAGE.id });
	let [dbId] = [...notionApi.databases.keys()];
	let url = `https://www.notion.so/${dbId.replace(/-/g, "")}`;
	assert.equal(env.prefStore[P + "notion.database"], url);
	assert.equal(field.value, url);
	assert.deepEqual(status().split("\n"), [`✅ 已在「Class notes」底下建立資料庫，連結已填入預設資料庫：${url}`, "✅ 預設：連線成功，欄位齊全"]);
	// A database configured already: the prompt says it will be replaced (the old one is kept)
	pick = null;
	await pane.ZoteroBridgePrefs.createNotionDatabase();
	assert.match(asked.at(-1).text, /目前的資料庫連結會被換掉（舊資料庫不會被刪除）/);
	assert.equal(notionApi.databases.size, 1);
	assert.deepEqual(env.errors, []);
});

test("測試連線 and sync on a database that is gone or not shared: the words suggest 重新建立, nothing is created", async () => {
	let env = await setup({
		prefs: { [P + "notion.database"]: NOTION_DB },
		logins: [{ origin: "chrome://zotero-bridge", httpRealm: "Zotero Bridge", username: "notionToken", password: NOTION_TOKEN }],
	});
	let notionApi = fakeNotion(() => []);
	env.context.fetch = notionApi.fetch;
	let lines = await env.ZB.main.testNotion();
	assert.equal(lines.length, 1);
	assert.match(lines[0], /^❌ 預設：找不到這個 Notion 資料庫：可能被刪除、移到垃圾桶，或沒有分享給 integration/);
	assert.match(lines[0], /按「建立新的資料庫…」重新建立/);
	assert.ok(notionApi.calls.every(c => c.method === "GET"), "only reads");
	assert.deepEqual(env.errors, []);
});

// ---------- C: AI ----------

/** A pretend OpenRouter for the plugin's fetch: GET /key (data: its answer, null: 429) and the code for a key. */
function fakeRouter(env, data = { free_model_daily_requests: { used: 2, limit: 50, remaining: 48 } }) {
	let router = { data, calls: [], closed: 0, status: 200 };
	let json = (status, body) => ({ status, ok: status < 300, headers: { get: () => null }, text: async () => JSON.stringify(body) });
	env.context.fetch = async (url, init) => {
		router.calls.push([url, init]);
		if (url === "https://openrouter.ai/api/v1/key") return router.data ? json(router.status, { data: router.data }) : json(429, {});
		if (url === "https://openrouter.ai/api/v1/auth/keys") return json(200, { key: ROUTER_KEY });
		throw new Error(`unexpected request ${url}`);
	};
	env.ZB.openrouterConnect.geckoListen = (handler) => {
		router.back = (query) => handler({ method: "GET", target: `/openrouter?${new URLSearchParams(query)}`, host: "localhost:51423" }).then(a => a.done && a.done());
		return { port: 51423, close: () => { router.closed++; } };
	};
	return router;
}

/** The commands' sync: ai "" writes the note, else the reason it fails. */
function fakeSync(env, ai = "") {
	let runs = [];
	let notes = new Set();
	env.ZB.main.run = async (items, action) => {
		runs.push([items, { ...action, targets: [...action.targets] }]);
		if (ai) return { ok: 0, failed: ["1/K"], errors: [ai] };
		notes.add(items[0].id);
		return { ok: 1, failed: [], errors: [] };
	};
	env.ZB.adapter.getAINote = item => (notes.has(item.id) ? {} : null);
	return { runs, notes };
}

test("readKey(): the service is read from the key; anything else is refused with what to do", async () => {
	let env = await setup();
	let read = env.ZB.setup.readKey;
	assert.deepEqual({ ...read(` "${ROUTER_KEY}"\n`) }, { provider: "openrouter", key: ROUTER_KEY });
	assert.deepEqual({ ...read(`「${CLAUDE_KEY}」`) }, { provider: "anthropic", key: CLAUDE_KEY });
	assert.deepEqual({ ...read(OPENAI_KEY) }, { provider: "openai", key: OPENAI_KEY });
	assert.match(read("  ").error, /還沒有貼上/);
	assert.match(read("me@example.com").error, /這不是 API key.*再貼一次/);
	assert.match(read("sk-or-v1-0123…cdef").error, /沒有複製完整/);
	env.prefStore[P + "llm.openaiBaseURL"] = "https://llm.example.edu/v1";
	assert.match(read(OPENAI_KEY).error, /設定 → ZotMax → AI/, "a compatible service's key is not OpenAI's");
	assert.equal(read(ROUTER_KEY).provider, "openrouter");
});

test("without signing in (SIGN_IN_READY false): the button opens the keys page, the box is open, the key is asked about and kept; the draft needs its own press", async () => {
	let env = await setup();
	assert.equal(env.ZB.setup.SIGN_IN_READY, false);
	let router = fakeRouter(env);
	let sync = fakeSync(env);
	let w = await openStart(env, { screen: "ai", item: env.paper });
	assert.match(w.doc.querySelector(".zb-su-privacy").textContent, /不要放病人資料/, "before anything can be sent");
	assert.equal(w.$("video"), null, "no link to a video that isn't there");
	w.click("connect");
	w.click("connect");
	await tick(20);
	assert.deepEqual(env.launched, ["https://openrouter.ai/keys"], "one page for a double click");
	assert.equal(w.doc.activeElement, w.$("key"));
	assert.equal(w.$("key").type, "password");
	w.type("key", "hello");
	await waitFor(() => w.main().join() === "key-save", "the box's own button is the main one now");
	w.click("key-save");
	await waitFor(() => /這不是 API key/.test(w.$("ai-error").textContent), "no key");
	assert.equal(w.$("key").getAttribute("aria-invalid"), "true");
	assert.equal(router.calls.length, 0);
	// OpenRouter says no: not kept
	router.status = 401;
	w.type("key", ROUTER_KEY);
	w.key(w.$("key"), "Enter");
	await waitFor(() => /不接受這組 key/.test(w.$("ai-error").textContent), "refused");
	assert.deepEqual(stored(env, "openrouterKey"), []);
	await waitFor(() => !w.view.busy(), "the end");
	router.status = 200;
	w.click("key-save");
	await w.until("connected");
	assert.deepEqual(stored(env, "openrouterKey"), [ROUTER_KEY]);
	assert.equal(env.prefStore[P + "llm.provider"], "openrouter");
	assert.deepEqual(prefsHolding(env, ROUTER_KEY), []);
	assert.match(w.text(), /今天還能用 48 次免費模型/);
	assert.ok(!w.doc.getElementById("zb-setup").innerHTML.includes(ROUTER_KEY));
	await tick(20);
	assert.equal(sync.runs.length, 0, "connecting sends no paper");
	assert.deepEqual(w.main(), ["draft"]);
	w.click("draft");
	w.click("draft");
	await w.until("drafted");
	assert.equal(sync.runs.length, 1);
	assert.deepEqual([sync.runs[0][0][0], sync.runs[0][1].ai], [env.paper, "missing"]);
	assert.match(w.text(), /這是初稿，不是答案/);
	assert.deepEqual(w.main(), ["open-pdf"]);
	assert.ok(![...env.debug, ...env.errors.map(String)].some(t => t.includes(ROUTER_KEY)));
	assert.deepEqual(env.errors, []);
});

test("a key of Claude or OpenAI is kept beside the others; OpenRouter unreachable doesn't stop its key", async () => {
	let env = await setup({ logins: [saved("openrouterKey", ROUTER_KEY)], prefs: { [P + "llm.provider"]: "openrouter" } });
	let router = fakeRouter(env, null);
	let w = await openStart(env, { screen: "ai" });
	assert.equal(w.$("connect").textContent, "重新連接 OpenRouter");
	w.type("key", CLAUDE_KEY);
	w.click("key-save");
	await w.until("connected");
	assert.deepEqual([stored(env, "anthropicKey"), stored(env, "openrouterKey"), env.prefStore[P + "llm.provider"]], [[CLAUDE_KEY], [ROUTER_KEY], "anthropic"]);
	assert.equal(router.calls.length, 0);
	assert.match(w.text(), /用的是 Claude/);
	assert.equal(w.$("draft"), null, "no paper at hand");
	await w.view.go("ai");
	assert.match(w.text(), /目前用 Claude。連接後改用 OpenRouter，Claude 的 key 會留著/);
	w.type("key", ROUTER_KEY);
	w.click("key-save");
	await w.until("connected");
	assert.doesNotMatch(w.text(), /今天還能用|undefined|null/);
	assert.deepEqual(env.errors, []);
});

test("OpenRouter unreachable: the key is kept, but the window doesn't say it is connected; a draft without a connection says so in plain words", async () => {
	for (const [language, saved_, unknown, offline, connected] of [
		["zh-TW", "key 存好了", /還不知道這組 key 能不能用/, /初稿沒有寫成：連不上 AI 公司。看電腦有沒有連上網路/, "✓ 接好了"],
		["en-US", "Key saved", /this key hasn't been checked yet/, /can't be reached\. Check that this computer is online/, "✓ Connected"],
	]) {
		let env = await setup(language === "en-US" ? { root: await builtRoot(), locale: "en-US", prefs: { [LANGUAGE]: "en-US" } } : {});
		let router = fakeRouter(env, null);
		fakeSync(env, "AI 筆記：NetworkError when attempting to fetch resource.");
		let w = await openStart(env, { screen: "ai", item: env.paper });
		w.type("key", ROUTER_KEY);
		w.click("key-save");
		await w.until("connected");
		assert.deepEqual(stored(env, "openrouterKey"), [ROUTER_KEY]);
		assert.equal(w.heading(), saved_, "no tick, no 接好了");
		assert.match(w.text(), unknown);
		w.click("draft");
		await waitFor(() => offline.test(w.$("draft-error").textContent), "in plain words");
		assert.doesNotMatch(w.$("draft-error").textContent, /NetworkError/);
		await waitFor(() => !w.view.busy(), "the end");
		// Back online: asked again, and connected
		router.data = { free_model_daily_requests: { used: 2, limit: 50, remaining: 48 } };
		await w.view.go("ai");
		w.type("key", ROUTER_KEY);
		w.click("key-save");
		await waitFor(() => w.heading() === connected, "connected");
		assert.doesNotMatch(w.text(), unknown);
		assert.deepEqual(env.errors, []);
	}
});

test("signing in (SIGN_IN_READY true): the browser comes back, the key is kept, the window says how many requests are left", async () => {
	let env = await setup();
	env.ZB.setup.SIGN_IN_READY = true;
	let router = fakeRouter(env);
	let sync = fakeSync(env);
	let w = await openStart(env, { screen: "ai", item: env.paper });
	assert.equal(w.$("own-key").open, false, "the box is folded away");
	w.click("connect");
	w.click("connect");
	await waitFor(() => env.launched.length, "the browser");
	await tick(20);
	assert.equal(env.launched.length, 1);
	assert.equal(w.heading(), "到瀏覽器按 Authorize");
	let address = new URL(env.launched[0]);
	assert.equal(address.origin + address.pathname, "https://openrouter.ai/auth");
	assert.deepEqual(["limit", "expiration"].map(k => address.searchParams.has(k)), [false, false]);
	assert.equal(w.$("reopen").getAttribute("aria-disabled"), "true", "a moment's pause after a press");
	w.$("help").open = true;
	w.click("copy-address");
	await waitFor(() => env.copied.length, "the address");
	assert.equal(env.copied[0], env.launched[0]);
	w.type("key", "no code");
	w.click("key-save");
	await waitFor(() => /不是授權碼/.test(w.$("connect-status").textContent), "not a code");
	// Refused in the browser: said here, and still waiting
	await router.back({ error: "access_denied" });
	assert.match(w.$("connect-status").textContent, /沒有同意連接/);
	let front = w.dialog.zbFocused;
	await router.back({ code: "auth_code_1", state: address.searchParams.get("state") });
	await w.until("connected");
	assert.ok(w.dialog.zbFocused > front);
	assert.deepEqual(stored(env, "openrouterKey"), [ROUTER_KEY]);
	assert.match(w.text(), /今天還能用 48 次/);
	assert.equal(router.closed, 1);
	assert.equal(sync.runs.length, 0);
	assert.ok(!env.debug.some(t => /auth_code_1|sk-or-|code_challenge/.test(t)));
	assert.deepEqual(env.errors, []);
});

test("the hidden pref setup.openrouterSignIn: off by default and nowhere in the settings; on, the button signs in", async () => {
	assert.match(fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8"), /^pref\("extensions\.zotero-bridge\.setup\.openrouterSignIn", false\);$/m);
	assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "content/preferences.xhtml"), "utf8"), /openrouterSignIn/);
	let env = await setup({ prefs: { [P + "setup.openrouterSignIn"]: true } });
	assert.equal(env.ZB.setup.SIGN_IN_READY, false);
	fakeRouter(env);
	let w = await openStart(env, { screen: "ai" });
	assert.equal(w.$("own-key").open, false);
	w.click("connect");
	await waitFor(() => env.launched.length, "the browser");
	assert.match(env.launched[0], /^https:\/\/openrouter\.ai\/auth\?/);
	assert.equal(w.heading(), "到瀏覽器按 Authorize");
	w.click("cancel");
	await w.until("ai");
	assert.deepEqual(env.errors, []);
});

test("while the draft is written: a retry is said, 「先不用」 works, and how it ended is said where the student is", async () => {
	for (let ending of ["another screen", "closed", "failed"]) {
		let env = await setup();
		fakeRouter(env);
		let w = await openStart(env, { screen: "ready", item: env.paper });
		await w.view.go("ai", { back: ending === "closed" ? "" : "ready" });
		w.type("key", ROUTER_KEY);
		w.click("key-save");
		await w.until("connected");
		let finish;
		let action;
		let notes = new Set();
		env.ZB.adapter.getAINote = item => (notes.has(item.id) ? {} : null);
		env.ZB.main.run = (items, a) => new Promise((resolve) => {
			action = a;
			finish = resolve;
		});
		w.click("draft");
		await waitFor(() => finish, "the sync");
		assert.equal(action.ownResult, true, "the window itself says what went wrong");
		action.onRetry("AI 服務暫時無法使用（503），4 秒後重試（1/4）…");
		assert.equal(w.$("draft-error").textContent, "寫初稿中。AI 服務暫時無法使用（503），4 秒後重試（1/4）…");
		assert.equal(w.$("draft").getAttribute("aria-disabled"), "true");
		assert.notEqual(w.$("not-now").getAttribute("aria-disabled"), "true");
		w.click("not-now");
		await tick(30);
		if (ending === "closed") {
			assert.equal(w.dialog.closed, true);
		}
		else {
			assert.equal(w.screen(), "ready");
			assert.match(w.text(), /初稿還在寫，寫好會存進筆記。Zotero 角落看得到進度。/);
			assert.equal(w.view.busy(), false);
		}
		if (ending !== "failed") notes.add(env.paper.id);
		// A note without its AI draft is a sync that went well (main.js), not a draft
		finish(ending === "failed" ? { ok: 1, failed: [], errors: ["連不上 OpenRouter"], aiMissing: ["1/K"] } : { ok: 1, failed: [], errors: [], aiMissing: [] });
		let said = () => (ending === "closed" ? env.notices.join("\n") : w.text());
		await waitFor(() => (ending === "failed" ? /初稿沒有寫成：連不上 OpenRouter。/ : new RegExp(`AI 初稿寫好了：${PAPER}`)).test(said()), ending);
		assert.deepEqual(env.errors, []);
	}
});

test("a key that could not be asked about: the reason it was not, and what to do", async () => {
	for (let [status, body, said] of [
		[403, "<html>blocked</html>", /收到的是一個網頁，多半是學校或醫院的網路擋住了 OpenRouter.*換一個網路/],
		[503, "{}", /OpenRouter 現在很忙，還不知道這組 key 能不能用。等幾分鐘再用。/],
	]) {
		let env = await setup();
		env.context.fetch = async () => ({ status, ok: false, headers: { get: () => null }, text: async () => body });
		let w = await openStart(env, { screen: "ai" });
		w.type("key", ROUTER_KEY);
		w.click("key-save");
		await w.until("connected");
		assert.equal(w.heading(), "key 存好了");
		assert.match(w.text(), said);
		assert.deepEqual(stored(env, "openrouterKey"), [ROUTER_KEY]);
	}
});

test("signing in: a pasted code or key works too; 取消, Esc and shutdown end the wait and keep nothing", async () => {
	let begin = async () => {
		let env = await setup();
		env.ZB.setup.SIGN_IN_READY = true;
		let router = fakeRouter(env);
		let w = await openStart(env, { screen: "ai" });
		w.click("connect");
		await waitFor(() => env.launched.length, "the browser");
		return { env, router, w };
	};
	for (let pasted of ["auth_code_7", CLAUDE_KEY]) {
		let { env, router, w } = await begin();
		w.type("key", pasted);
		w.click("key-save");
		await w.until("connected");
		assert.equal(router.closed, 1);
		assert.deepEqual([stored(env, "openrouterKey"), stored(env, "anthropicKey")], pasted === CLAUDE_KEY ? [[], [CLAUDE_KEY]] : [[ROUTER_KEY], []]);
		assert.deepEqual(env.errors, []);
	}
	let ends = {
		cancel: ({ w }) => w.click("cancel"),
		escape: ({ w }) => w.key(w.doc, "Escape"),
		shutdown: ({ env }) => vm.runInContext("shutdown()", env.context),
	};
	for (let [name, end] of Object.entries(ends)) {
		let run = await begin();
		await end(run);
		await waitFor(() => run.router.closed === 1, name);
		await run.router.back({ code: "auth_code_1", state: new URL(run.env.launched[0]).searchParams.get("state") });
		assert.deepEqual([run.router.calls.length, stored(run.env, "openrouterKey")], [0, []], name);
		if (name === "cancel") {
			await run.w.until("ai");
			assert.equal(run.w.$("ai-error").textContent, "");
		}
		assert.deepEqual(run.env.errors, []);
	}
});

test("free models blocked by the account: said before the first draft, with the page to open and the website instead; an end within 30 days is said", async () => {
	let env = await setup();
	fakeRouter(env, { data_policy: { free_model_training_disabled: true }, expires_at: new Date(Date.now() + 864e6).toISOString() });
	fakeSync(env, "免費模型現在太多人在用");
	let w = await openStart(env, { screen: "ai", item: env.paper });
	w.type("key", ROUTER_KEY);
	w.click("key-save");
	await w.until("connected");
	assert.match(w.$("blocked").textContent, /隱私設定擋掉了免費模型/);
	assert.match(w.text(), /這個連接到 .+，到時按一次「重新連接」就好/);
	assert.equal(w.$("web").hidden, false);
	w.click("privacy");
	await waitFor(() => env.launched.includes("https://openrouter.ai/settings/privacy"), "the page");
	w.click("draft");
	await waitFor(() => /初稿沒有寫成：免費模型現在太多人在用/.test(w.$("draft-error").textContent), "the reason, in the window");
	await waitFor(() => !w.view.busy(), "the end");
	assert.equal(w.screen(), "connected");
	assert.deepEqual(env.errors, []);
});

test("the chat website: the copy-and-paste window for the paper at hand; it becomes the AI in use only when there is none", async () => {
	let start = async (opts, out) => {
		let env = await setup(opts);
		let asked = [];
		env.ZB.manualAI.run = async (items) => {
			asked.push(items);
			return out;
		};
		return { env, asked, w: await openStart(env, { screen: "ai", item: opts && opts.none ? null : env.paper }) };
	};
	let { env, asked, w } = await start({}, { saved: 1, skipped: 0, messages: [] });
	w.click("web");
	await w.until("drafted");
	assert.deepEqual([asked.length, asked[0].length, asked[0][0]], [1, 1, env.paper]);
	assert.equal(env.prefStore[P + "llm.provider"], "manual");
	let keyed = await start({ logins: [saved("anthropicKey", CLAUDE_KEY)], prefs: { [P + "llm.provider"]: "anthropic" } }, null);
	keyed.w.click("web");
	await waitFor(() => /還沒有存下/.test(keyed.w.$("ai-error").textContent), "nothing saved");
	assert.equal(keyed.env.prefStore[P + "llm.provider"], "anthropic");
	let gaveUp = await start({}, null);
	gaveUp.w.click("web");
	await waitFor(() => /還沒有存下/.test(gaveUp.w.$("ai-error").textContent), "nothing saved");
	assert.equal(gaveUp.env.prefStore[P + "llm.provider"], undefined, "a try that was given up connects nothing");
	let none = await start({ none: true }, null);
	none.w.click("web");
	await waitFor(() => /先在 Zotero 的清單選一篇/.test(none.w.$("ai-error").textContent), "no paper");
	assert.equal(none.asked.length, 0);
	assert.equal(none.env.prefStore[P + "llm.provider"], undefined);
	assert.deepEqual([...env.errors, ...keyed.env.errors, ...none.env.errors], []);
});

test("needAI(): for a note the draft is one press away (again, when there is one); for another command the website is not offered", async () => {
	let env = await setup();
	fakeRouter(env);
	let sync = fakeSync(env);
	sync.notes.add(env.paper.id);
	await env.ZB.setup.needAI(env.win, { purpose: "note", item: env.paper });
	let w = hands(env, env.dialogs[0]);
	assert.equal(w.screen(), "ai");
	w.type("key", ROUTER_KEY);
	w.click("key-save");
	await w.until("connected");
	await waitFor(() => !w.$("draft").hasAttribute("aria-disabled"), "ready");
	// It fails: the note from before is still there, and that is said
	let { main } = env.ZB;
	let works = main.run;
	main.run = async () => ({ ok: 1, failed: [], errors: ["AI 服務沒有回答。"], aiMissing: ["1/K"] });
	w.click("draft");
	await waitFor(() => w.$("draft-error").textContent === "初稿沒有寫成：AI 服務沒有回答。原本的 AI 筆記還在。", "the reason and what is left");
	main.run = works;
	await waitFor(() => !w.$("draft").hasAttribute("aria-disabled"), "ready again");
	w.click("draft");
	await w.until("drafted");
	assert.equal(sync.runs[0][1].ai, "regenerate");
	env.ZB.setup.close();

	await env.ZB.setup.needAI(env.win, { purpose: "other", item: env.paper });
	w = hands(env, env.dialogs[1]);
	assert.equal(w.$("web"), null);
	w.type("key", ROUTER_KEY);
	w.click("key-save");
	await w.until("connected");
	assert.equal(w.$("draft"), null);
	assert.match(w.text(), /再按一次剛才的指令/);
	await waitFor(() => !w.$("not-now").hasAttribute("aria-disabled"), "ready");
	w.click("not-now");
	await waitFor(() => w.dialog.closed, "closed");
	assert.deepEqual(env.errors, []);
});

// ---------- the window ----------

test("closing it (完成, Esc, the window's own button) marks it done; Zotero quitting and shutdown don't", async () => {
	let ends = {
		later: ({ w }) => w.click("later"),
		escape: ({ w }) => w.key(w.doc, "Escape"),
		window: ({ w }) => w.dialog.dispatchEvent(new w.dialog.Event("unload")),
	};
	for (let [name, end] of Object.entries(ends)) {
		let env = await setup();
		let run = { env, w: await openStart(env) };
		let before = JSON.stringify(env.prefStore);
		assert.equal(env.prefStore[DONE], undefined);
		end(run);
		await waitFor(() => env.prefStore[DONE] === true, name);
		assert.equal(env.ZB.setup.isOpen, false);
		delete env.prefStore[DONE];
		assert.equal(JSON.stringify(env.prefStore), before, "and nothing else");
	}
	let quit = await setup();
	let w = await openStart(quit);
	quit.context.Services.startup = { shuttingDown: true };
	w.dialog.dispatchEvent(new w.dialog.Event("unload"));
	assert.equal(quit.prefStore[DONE], undefined);

	let env = await setup();
	w = await openStart(env);
	let start = env.ZB.setup;
	await vm.runInContext("shutdown()", env.context);
	assert.equal(w.dialog.closed, true);
	w.dialog.dispatchEvent(new w.dialog.Event("unload"));
	w.click("pick");
	w.key(w.doc, "Escape");
	await tick(20);
	assert.deepEqual([env.prefStore[DONE], env.fp.made.length], [undefined, 0]);
	assert.equal(await start.open(env.win), null, "a stale reference opens nothing");
	// A pending automatic opening is cancelled
	let late = await setup({ reason: 5 });
	await vm.runInContext("shutdown()", late.context);
	await tick(1800);
	assert.equal(late.dialogs.length, 0);
	assert.deepEqual([...quit.errors, ...env.errors, ...late.errors], []);
});

test("開始使用 ZotMax… is in the catalog (never switched off), the toolbar menu before 設定…, 快速指令's 設定 group and the settings pane", async () => {
	let env = await setup();
	let C = env.ZB.commands;
	let cmd = C.get("setup-wizard");
	assert.equal(cmd, C.SETUP);
	assert.deepEqual([...cmd.features], []);
	assert.equal(cmd.needs, null);
	assert.equal(cmd.label, "開始使用 ZotMax…");
	assert.equal(ftlText(ftl("zh-TW"), cmd.l10n), cmd.label);
	assert.equal(ftlText(ftl("en-US"), cmd.l10n), "Get started with ZotMax…");
	// Toolbar menu: … 開始使用 ZotMax…, 設定… last
	let popup = env.win.document.getElementById("zotero-bridge-tb-popup");
	let last = popup.lastElementChild;
	assert.equal(last.getAttribute("data-zb-entry"), "settings");
	assert.equal(last.previousElementSibling.getAttribute("data-zb-entry"), "setup-wizard");
	assert.equal(last.previousElementSibling.getAttribute("data-l10n-id"), "zotero-bridge-cmd-setup-wizard");
	last.previousElementSibling.dispatchEvent(new env.win.Event("command"));
	await waitFor(() => env.dialogs.length === 1, "the window from the toolbar");
	assert.equal(env.dialogs[0].zbURL, "chrome://zotero-bridge/content/setup.xhtml");
	await waitFor(() => env.ZB.setup.isOpen, "open");
	env.ZB.setup.close();
	// 快速指令: first in 設定, runnable with every switch off
	for (let f of env.ZB.features.FEATURES) env.ZB.features.setEnabled(f.id, false);
	let entries = C.paletteEntries(C.fromWindow(env.win, "palette"));
	let settingsGroup = entries.filter(e => e.group === "settings");
	assert.equal(settingsGroup[0].id, "setup-wizard");
	assert.deepEqual({ ...settingsGroup[0].availability }, { ok: true });
	assert.equal(C.search(entries, "設定精靈")[0].id, "setup-wizard");
	assert.equal(C.search(entries, "setup")[0].id, "setup-wizard");
	assert.equal(C.search(entries, "wizard")[0].id, "setup-wizard");
	let view = null;
	let palette = await env.ZB.palette.open(env.win, { onOpen: (w, v) => { view = v; } });
	let groups = [...palette.document.querySelectorAll(".zb-pal-group-title")].map(t => t.textContent);
	assert.equal(groups.at(-1), "設定");
	view.query("設定精靈");
	assert.equal(view.active().id, "setup-wizard");
	assert.equal(palette.document.querySelector('[data-zb-entry="setup-wizard"] .zb-pal-group-tag').textContent, "設定");
	assert.equal(view.choose(), "run");
	await waitFor(() => env.dialogs.filter(d => d.zbURL.endsWith("setup.xhtml")).length === 2, "the window from 快速指令");
	await waitFor(() => env.ZB.setup.isOpen, "open");
	env.ZB.setup.close();
	// The settings pane: at the top of 功能
	let xhtml = fs.readFileSync(path.join(ROOT, "content", "preferences.xhtml"), "utf8");
	let pane = new JSDOM(`<box xmlns="http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul" xmlns:html="http://www.w3.org/1999/xhtml">${xhtml}</box>`, { contentType: "application/xml" }).window;
	let button = pane.document.getElementById("zb-open-setup");
	assert.ok(button, "the button in preferences.xhtml");
	assert.equal(button.closest("[data-zb-section]").getAttribute("data-zb-section"), "features");
	assert.equal(button.getAttribute("data-l10n-id"), "zotero-bridge-prefs-open-setup");
	assert.equal(button.textContent, ftlText(ftl("zh-TW"), "zotero-bridge-prefs-open-setup"));
	env.Zotero.ZoteroBridge = env.ZB;
	let paneScope = vm.createContext({ Zotero: env.Zotero, window: pane, document: pane.document, Event: pane.Event, setTimeout, clearTimeout });
	vm.runInContext(fs.readFileSync(path.join(ROOT, "content", "preferences.js"), "utf8"), paneScope);
	await pane.ZoteroBridgePrefs.openSetup();
	assert.equal(env.ZB.setup.isOpen, true);
	env.ZB.setup.close();
	assert.deepEqual(env.errors, []);
});

// ---------- the language ----------

const LANGUAGE = P + "language";
const SWITCHED = P + "language.switched";
const LANGUAGE_NOTICE = P + "language.notice";
const HAN = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;
const ADDON_ENABLE = 3;

/** What the window says, without the 中文 button. */
function said(doc) {
	let root = doc.getElementById("zb-setup").cloneNode(true);
	root.querySelector("#zb-su-languages").remove();
	let attrs = [...root.querySelectorAll("*")].flatMap(el => ["aria-label", "placeholder", "title"].map(a => el.getAttribute(a) || ""));
	return `${titleOf(doc)} ${root.textContent} ${attrs.join(" ")}`;
}

test("language: which ZotMax starts — a new profile as Zotero's language, a used one stays Chinese, a choice wins", async () => {
	let root = await builtRoot();
	let titled = async (env) => {
		firstPaper(env);
		let w = await openStart(env);
		return [env.ZB.languages.language, titleOf(w.doc)];
	};
	let started = async opts => titled(await setup(Object.assign({ root }, opts)));
	// makeEnv sets one pref (the flat layout), so a "new" profile has it taken out
	let fresh = async (locale) => {
		let env = makeEnv({ root, locale });
		delete env.prefStore[P + "obsidian.structure"];
		await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(`file://${root}/`)} })`, env.context);
		env.ZB = env.context.ZB;
		return env;
	};
	let zh = await fresh("zh-TW");
	assert.deepEqual(await titled(zh), ["zh-TW", "開始使用 ZotMax"]);
	assert.equal(zh.prefStore[LANGUAGE], undefined);
	let en = await fresh("de");
	assert.deepEqual(await titled(en), ["en-US", "Get started with ZotMax"]);
	assert.equal(en.prefStore[LANGUAGE], "en-US", "kept, because the profile counts as used from now on");
	assert.equal(en.defaults[P + "status.tagPrefix"], "Status/");
	assert.ok(Object.values(en.defaults).every(v => !HAN.test(String(v)) || /博碩士|華藝|國圖/.test(v)), "English defaults");
	assert.equal((await started({ locale: "en-US" }))[0], "zh-TW", "an existing user keeps what they had");
	assert.equal((await started({ locale: "zh-TW", prefs: { [LANGUAGE]: "en-US" } }))[0], "en-US");
	assert.equal((await started({ locale: "en-US", prefs: { [LANGUAGE]: "zh-TW" } }))[0], "zh-TW");
});

test("language: every screen in English without Chinese", async () => {
	let env = await setup({ root: await builtRoot(), locale: "en-US", prefs: { [LANGUAGE]: "en-US", [FIRST]: "waiting" }, logins: [saved("anthropicKey", CLAUDE_KEY)] });
	let place = env.ZB.firstPaper.place;
	env.ZB.firstPaper.place = async () => Object.assign(await place(), { name: "ZotMax notes", label: "Documents/ZotMax notes" });
	let api = fakeNotion(() => [SHARED_PAGE].map(p => Object.assign({}, p, { properties: OTHER_PAGE.properties })));
	let w = await openStart(env);
	let look = async (name) => {
		await tick(30);
		assert.doesNotMatch(said(w.doc), HAN, name);
		assert.doesNotMatch(said(w.doc), /undefined|null|\{\d/, name);
	};
	assert.equal(w.doc.getElementById("zb-setup").getAttribute("lang"), "en-US");
	assert.equal(w.$("language-en-US").getAttribute("aria-pressed"), "true");
	assert.equal(w.$("pick").textContent, "Choose a PDF…");
	await look("start");
	env.fp.noMetadata = true;
	await w.view.go("ready", { item: env.paper, made: true, first: true, noMetadata: true, kept: true });
	assert.equal(w.heading(), "✓ Your first note is ready");
	await look("ready");
	for (let ready of [false, true]) {
		env.ZB.setup.SIGN_IN_READY = ready;
		await w.view.go("ai");
		await look("ai");
	}
	fakeRouter(env);
	w.click("connect");
	await waitFor(() => env.launched.length, "the browser");
	await look("waiting");
	await w.view.go("connected", { provider: "openrouter", known: { ok: true, free: { remaining: 1 }, noFreeTraining: true, expiresAt: new Date().toISOString() } });
	assert.match(w.text(), /1 free request left today\./);
	assert.equal(w.$("not-now").textContent, "Not now");
	await look("connected");
	await w.view.go("connected", { provider: "anthropic", known: null, purpose: "other", asked: true });
	await look("connected, for a command");
	for (let reason of ["network", "busy", "blocked"]) {
		await w.view.go("connected", { provider: "openrouter", unasked: true, known: { ok: null, reason } });
		await look(`connected, not asked: ${reason}`);
	}
	await w.view.go("drafted");
	await look("drafted");
	env.context.fetch = api.fetch;
	await w.view.go("place");
	w.click("notion-open");
	await waitFor(() => w.$("notion-token"), "the steps");
	w.type("notion-token", NOTION_TOKEN);
	await waitFor(() => w.$("notion-pages").children.length, "the pages");
	await look("place");
	w.type("notion-database", NOTION_DB);
	await waitFor(() => !w.view.busy(), "ready");
	w.click("notion-use");
	await waitFor(() => /wasn't found/.test(w.$("notion-status").textContent), "Notion's error");
	await look("place, after an error");
});

test("language: 中文｜English starts ZotMax again on the same screen with the same paper; no key or token goes along", async () => {
	let root = await builtRoot();
	let env = await setup({ root, locale: "zh-TW", prefs: { [FIRST]: "waiting" } });
	let w = await openStart(env, { screen: "ai", item: env.paper });
	w.type("key", CLAUDE_KEY);
	let before = Object.assign({}, env.prefStore);
	w.click("language-en-US");
	await waitFor(() => env.reloads.length, "the add-on to start again");
	assert.deepEqual(env.reloads, [PLUGIN_ID]);
	assert.deepEqual(env.asked, [], "the first time, there is nothing to ask");
	assert.deepEqual(env.prefStore, Object.assign(before, { [LANGUAGE]: "en-US", [SWITCHED]: true }));
	let resume = env.Zotero.ZoteroBridgeResume;
	assert.equal(typeof resume, "string");
	assert.ok(!resume.includes(CLAUDE_KEY));

	let next = makeEnv({ root, locale: "zh-TW", prefs: env.prefStore, files: env.files });
	next.Zotero.ZoteroBridgeResume = resume;
	next.Zotero.uiReadyPromise = Promise.resolve();
	await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(`file://${root}/`)} }, ${ADDON_ENABLE})`, next.context);
	next.ZB = next.context.ZB;
	firstPaper(next);
	assert.equal(next.paper.id, env.paper.id, "the same library");
	let again = hands(next, await waitFor(() => next.dialogs[0], "the window again"));
	await again.until("ai");
	assert.equal(next.Zotero.ZoteroBridgeResume, undefined, "used once");
	assert.equal(again.heading(), "Connect AI (optional)");
	assert.ok(again.$("web"));
	fakeRouter(next);
	again.type("key", ROUTER_KEY);
	again.click("key-save");
	await again.until("connected");
	assert.match(again.text(), new RegExp(PAPER));
	assert.deepEqual([...env.errors, ...next.errors], []);
});

test("language: with ZotMax in use, it asks first; Cancel changes nothing", async () => {
	let env = await setup({ locale: "zh-TW", prefs: { [DONE]: true } });
	let { view } = await openStart(env);
	let before = Object.assign({}, env.prefStore);
	env.asked.answer = 1;
	assert.equal(await view.setLanguage("en-US"), false);
	assert.equal(env.asked.length, 1);
	assert.match(env.asked[0], /^ZotMax will be in English/);
	assert.deepEqual(env.prefStore, before);
	assert.deepEqual(env.reloads, []);
	env.asked.answer = 0;
	await view.setLanguage("en-US");
	assert.equal(env.prefStore[LANGUAGE], "en-US");
	assert.deepEqual(env.reloads, [PLUGIN_ID]);
});

test("language: an existing profile in a Zotero that isn't Chinese is offered English once", async () => {
	let start = async (answer) => {
		let env = makeEnv({ locale: "en-US", prefs: { [DONE]: true, [NOTICE]: "done" } });
		env.Zotero.uiReadyPromise = Promise.resolve();
		env.asked.answer = answer;
		await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} }, 7)`, env.context);
		await waitFor(() => env.asked.length, "the offer", 6000);
		await tick(30);
		return env;
	};
	let yes = await start(0);
	assert.match(yes.asked[0], /^ZotMax now speaks English/);
	assert.equal(yes.prefStore[LANGUAGE], "en-US");
	assert.deepEqual(yes.reloads, [PLUGIN_ID]);
	let no = await start(1);
	assert.equal(no.prefStore[LANGUAGE], undefined);
	assert.equal(no.prefStore[LANGUAGE_NOTICE], "done", "not asked again");
	assert.deepEqual(no.reloads, []);
});
