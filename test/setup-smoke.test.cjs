// 設定精靈, the first-run setup wizard (content/setup.js), through the real plugin in a mocked Zotero with
// jsdom windows: when it opens by itself (fresh install, upgrade with a configured profile, already
// done), the one identity question (開始使用 straight to 完成, or 套用，再接上… into the other steps), each
// step writing its settings only when confirmed (identity, Obsidian vault, Notion token in the login
// manager, AI key in the login manager), the skip paths writing nothing, setup.done on finish and on
// close, 試一次 through the catalog's sync-no-ai command, 沒有 Obsidian：一般資料夾 (notes.app "folder": the folder
// created on 下一步, 試一次's 「開啟筆記檔」, 完成's summary), the command in the catalog, the toolbar menu,
// 快速指令 and the settings pane, the one-time upgrade window (features.identityNotice), and a shutdown
// that closes the window and leaves nothing behind.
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
const IDENTITY = P + "features.identity";
const NOTICE = P + "features.identityNotice";
const CLAUDE_KEY = "sk-ant-api03-e2eTESTkey_0123456789abcdef";
const NOTION_TOKEN = "ntn_smoke_token_0123456789";
const NOTION_DB = "https://www.notion.so/me/Literature-0123456789abcdef0123456789abcdef?v=1";
// Services.dirsvc "Docs" in these tests: main.defaultNotesFolder() is 文件／ZotMax 筆記 under it
const DOCS = "/home/me/Documents";
const NOTES_FOLDER = DOCS + "/ZotMax 筆記";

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
	let descriptions = [];
	let errors = [];
	let debug = [];
	let prefsOpened = [];
	let dialogs = [];
	let launched = [];
	let launchedFiles = [];
	let made = [];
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
		d.window.focus = () => {};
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
		},
		Libraries: { userLibraryID: 1, get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Collections: { get: () => null, getByParent: () => [] },
		Utilities: {
			Internal: {
				openPreferences: (...args) => {
					prefsOpened.push(args);
					return { closed: false };
				},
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
			addDescription(t) { descriptions.push(t); }
			show() {}
			startCloseTimer() {}
		},
		launchURL: (url) => { launched.push(url); },
		launchFile: (file) => { launchedFiles.push(file); },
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
			makeDirectory: async (p, opts) => {
				made.push([p, Object.assign({}, opts)]);
				files[p] = "directory";
			},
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
		ChromeUtils: { importESModule: () => ({ AddonManager: { getAddonByID: async id => ({ reload: async () => { reloads.push(id); } }) } }) },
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
	return { reloads, asked, defaults, context, Zotero, MockItem, prefStore, descriptions, errors, debug, prefsOpened, dialogs, launched, launchedFiles, made, selection, win, logins, files };
}

async function setup(opts = {}) {
	let env = makeEnv(opts);
	if (opts.resume) env.Zotero.ZoteroBridgeResume = opts.resume;
	let reason = opts.reason === undefined ? "" : `, ${opts.reason}`;
	await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(opts.root ? `file://${opts.root}/` : ROOT_URI)} }${reason})`, env.context);
	env.ZB = env.context.ZB;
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

/** Open the wizard as the command does; resolves with the dialog, its view and document. */
async function openWizard(env) {
	let view = null;
	let dialog = await env.ZB.setup.open(env.win, { onOpen: (w, v) => { view = v; } });
	assert.ok(dialog, "the wizard opened");
	await view.ready();
	return { dialog, view, doc: dialog.document };
}

function choose(doc, id) {
	let radio = doc.getElementById(id);
	assert.ok(radio, `no ${id}`);
	radio.checked = true;
	radio.dispatchEvent(new doc.defaultView.Event("change"));
}

function type(doc, id, value) {
	let input = doc.getElementById(id);
	assert.ok(input, `no ${id}`);
	input.value = value;
	input.dispatchEvent(new doc.defaultView.Event("input"));
	input.dispatchEvent(new doc.defaultView.Event("change"));
}

/** Prefs that hold a value like this (secrets must never be among them). */
function prefsHolding(env, text) {
	return Object.entries(env.prefStore).filter(([, v]) => String(v).includes(text)).map(([k]) => k);
}

function stored(env, name) {
	return env.logins.filter(l => l.username === name).map(l => l.password);
}

function ftl(lang) {
	return fs.readFileSync(path.join(ROOT, "locale", lang, "zotero-bridge.ftl"), "utf8");
}

function ftlText(text, id) {
	let m = new RegExp(`^${id} =\\n {4}\\.label = (.+)$`, "m").exec(text) || new RegExp(`^${id} = (.+)$`, "m").exec(text);
	return m ? m[1] : null;
}

// ---------- when it opens by itself ----------

test("decide(): fresh install opens; configured profiles are marked done silently; done or no reason never opens", async () => {
	let env = await setup();
	let S = env.ZB.setup;
	assert.equal(S.ADDON_INSTALL, 5);
	assert.equal(S.decide({ reason: 5, done: false, evidence: [] }), "open");
	// An earlier install that never set anything up (APP_STARTUP, ADDON_UPGRADE)
	assert.equal(S.decide({ reason: 1, done: false, evidence: [] }), "open");
	assert.equal(S.decide({ reason: 7, done: false, evidence: [] }), "open");
	// Upgrade (or reinstall) of a configured profile: never pops up
	assert.equal(S.decide({ reason: 7, done: false, evidence: ["obsidian.vaultPath"] }), "mark-done");
	assert.equal(S.decide({ reason: 5, done: false, evidence: ["anthropicKey"] }), "mark-done");
	assert.equal(S.decide({ reason: 5, done: true, evidence: [] }), "skip");
	assert.equal(S.decide({ reason: undefined, done: false, evidence: [] }), "skip");
	assert.deepEqual(env.errors, []);
});

test("auto-open: a fresh install opens the wizard once, after the main window is ready", async () => {
	let ready;
	let env = makeEnv();
	env.Zotero.uiReadyPromise = new Promise((resolve) => {
		ready = resolve;
	});
	await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} }, 5)`, env.context);
	await tick(50);
	assert.equal(env.dialogs.length, 0, "nothing before the main window is ready");
	ready();
	// AUTO_OPEN_DELAY_MS after uiReadyPromise
	await waitFor(() => env.dialogs.length, "the wizard to open", 4000);
	let dialog = env.dialogs[0];
	assert.equal(dialog.zbURL, "chrome://zotero-bridge/content/setup.xhtml");
	assert.match(dialog.zbName, /^zotero-bridge-setup-\d+$/);
	await waitFor(() => dialog.document.querySelector(".zb-su-step"), "the first step");
	assert.equal(dialog.document.querySelector(".zb-su-step").getAttribute("data-zb-step"), "identity");
	assert.equal(dialog.document.getElementById("zb-su-identity-graduate").checked, true, "🎓 preselected");
	// Only once per session: another init does not open a second window
	await env.context.ZB.setup.init({ reason: 5, delayMs: 0 });
	assert.equal(env.dialogs.length, 1);
	assert.equal(env.prefStore[DONE], undefined, "opening alone does not mark it done");
	assert.deepEqual(env.errors, []);
	env.context.ZB.setup.close();
	assert.equal(env.prefStore[DONE], true);
});

test("auto-open: an upgrade with a configured profile never sees it and is marked done; done or no reason opens nothing", async () => {
	// A vault (features.js PRIOR_USE), already on 0.44.0 with the upgrade notice answered
	let vault = await setup({ prefs: { [P + "obsidian.vaultPath"]: "/vault", [P + "features.version"]: 13, [NOTICE]: "done" } });
	await vault.ZB.setup.init({ reason: 7, delayMs: 0 });
	assert.equal(vault.dialogs.length, 0);
	assert.equal(vault.prefStore[DONE], true, "set silently");
	assert.ok(vault.debug.some(t => /setup wizard mark-done; configured: obsidian\.vaultPath/.test(t)));
	// Only a stored key (the login manager)
	let keyed = await setup({ logins: [{ origin: "chrome://zotero-bridge", httpRealm: "Zotero Bridge", username: "anthropicKey", password: CLAUDE_KEY }] });
	await keyed.ZB.setup.init({ reason: 5, delayMs: 0 });
	assert.equal(keyed.dialogs.length, 0);
	assert.equal(keyed.prefStore[DONE], true);
	assert.ok(!keyed.debug.some(t => t.includes(CLAUDE_KEY)), "the key is never in the debug output");
	// Already done: nothing opens, nothing is written
	let done = await setup({ prefs: { [DONE]: true } });
	let before = JSON.stringify(done.prefStore);
	await done.ZB.setup.init({ reason: 5, delayMs: 0 });
	assert.equal(done.dialogs.length, 0);
	assert.equal(JSON.stringify(done.prefStore), before);
	// Started without a reason (loaded by hand): never on its own
	let bare = await setup();
	assert.equal(await bare.ZB.setup.init({ delayMs: 0 }), null);
	await tick(30);
	assert.equal(bare.dialogs.length, 0);
	assert.equal(bare.prefStore[DONE], undefined);
	// The default is declared with the others
	assert.match(fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8"), /^pref\("extensions\.zotero-bridge\.setup\.done", false\);$/m);
	assert.deepEqual([...vault.errors, ...keyed.errors, ...done.errors, ...bare.errors], []);
});

// ---------- the steps ----------

test("the whole way: ⚙️ 完整 with 「套用，再接上…」, Obsidian vault, Claude key, 試一次 with sync-no-ai, 完成 marks it done and closes", async () => {
	let env = await setup({ files: { "/home/me/Vault": "directory", "/home/me/Vault/.obsidian": "directory" } });
	let paper = new env.MockItem("journalArticle", { title: "Exercise and falls" });
	env.selection.items = [paper];
	let runs = [];
	env.ZB.main.run = (items, action) => {
		runs.push([items.map(i => i.id), action]);
		return Promise.resolve();
	};
	env.ZB.main.literatureNote = async item => (item === paper ? { path: "/home/me/Vault/Zotero/lee2021exercise.md", relPath: "Zotero/lee2021exercise.md" } : null);
	env.ZB.main.noteLinks = async () => ({ obsidian: "obsidian://open?vault=Vault&file=Zotero%2Flee2021exercise", notion: "", found: true, vault: true });
	let F = env.ZB.features;
	let { dialog, view, doc } = await openWizard(env);
	let $ = id => doc.getElementById(id);

	// 1 身分: title, the five steps, the three identities (🎓 preselected, tagged 預設), no 上一步
	assert.equal(doc.documentElement.getAttribute("title"), "ZotMax 設定精靈");
	assert.equal(doc.querySelector(".zb-su-count").textContent, "第 1 步，共 5 步");
	assert.deepEqual([...doc.querySelectorAll(".zb-su-steps-item")].map(li => li.textContent), ["1 身分", "2 筆記放哪裡", "3 AI（選填）", "4 試一次", "5 完成"]);
	assert.equal(doc.querySelector('[aria-current="step"]').getAttribute("data-zb-step"), "identity");
	assert.equal($("zb-su-h-identity").textContent, "歡迎使用 ZotMax：你主要用它做什麼？");
	let stepText = doc.querySelector(".zb-su-step").textContent;
	assert.match(stepText, /陪你從研究問題走到寫作；沒有 Obsidian 也可以。/);
	assert.match(stepText, /AI 只在你自己設定之後才會用；每個功能都能關。/);
	assert.deepEqual([...doc.querySelectorAll('input[name="zb-su-identity"]')].map(r => r.value), ["graduate", "clinical", "complete"]);
	assert.equal($("zb-su-identity-graduate").checked, true);
	assert.equal(doc.querySelector('label[for="zb-su-identity-graduate"] .zb-su-option-name').textContent, "🎓 研究生論文預設");
	assert.equal(doc.querySelector('label[for="zb-su-identity-clinical"] .zb-su-option-name').textContent, "🩺 臨床 EBP 報告");
	assert.equal(doc.querySelector('label[for="zb-su-identity-complete"] .zb-su-option-name').textContent, "⚙️ 完整");
	assert.equal($("zb-su-identity-complete-desc").textContent, F.IDENTITIES.complete.desc);
	assert.equal($("zb-su-identity-diff").hidden, true, "a fresh profile already has the 🎓 switches");
	assert.equal($("zb-su-back").hidden, true);
	assert.equal($("zb-su-skip").hidden, false);
	assert.equal($("zb-su-skip").textContent, "略過");
	assert.equal($("zb-su-alt").hidden, false);
	assert.equal($("zb-su-alt").textContent, "套用，再接上筆記工具和 AI");
	assert.equal($("zb-su-next").textContent, "開始使用");
	assert.equal(doc.activeElement, $("zb-su-h-identity"), "focus on the step's heading");
	// ⚙️: the line says what would turn on (nothing is written before a button)
	choose(doc, "zb-su-identity-complete");
	let on = F.identityDiff("complete").on;
	assert.ok(on.length > 0);
	assert.equal($("zb-su-identity-diff").hidden, false);
	assert.equal($("zb-su-identity-diff").textContent, `會打開：${on.map(id => F.get(id).label).join("、")}`);
	assert.equal(env.prefStore[IDENTITY], undefined, "nothing is written before a button");
	assert.equal(F.isEnabled("reviewDraft"), false);
	$("zb-su-alt").click();
	await waitFor(() => view.step() === "notes", "step 2 after 套用，再接上…");
	assert.equal(env.prefStore[IDENTITY], "complete");
	assert.ok(F.matchesIdentity("complete"), "the switches of ⚙️");
	assert.equal(view.status(), "已選「⚙️ 完整」。");
	assert.equal(doc.querySelector(".zb-su-count").textContent, "第 2 步，共 5 步");
	assert.equal($("zb-su-alt").hidden, true, "only the identity step has a second button");
	assert.equal($("zb-su-back").hidden, false);

	// 3 筆記放哪裡: five options in order; Obsidian; the folder picker; the vault check; 下一步 stores the path
	assert.equal(view.step(), "notes");
	assert.deepEqual([...doc.querySelectorAll('input[name="zb-su-notes"]')].map(r => r.value), ["obsidian", "folder", "notion", "both", "none"]);
	assert.deepEqual([...doc.querySelectorAll('input[name="zb-su-notes"]')].map(r => doc.querySelector(`label[for="${r.id}"] .zb-su-option-name`).textContent),
		["Obsidian", "沒有 Obsidian：一般資料夾", "Notion", "兩個都要", "先不用"]);
	assert.equal($("zb-su-notes-none-desc").textContent, "AI 筆記先存在 Zotero 條目底下；PRISMA、進度報告這類要存成檔案的，第一次用時會問你放在哪個資料夾。");
	assert.ok(![...doc.querySelectorAll('input[name="zb-su-notes"]')].some(r => r.checked), "nothing preselected on a fresh profile");
	assert.equal(doc.querySelector('[data-zb-box="obsidian"]').hidden, true, "no fields before a choice");
	assert.equal(doc.querySelector('[data-zb-box="folder"]').hidden, true);
	assert.equal(await view.next(), false, "a choice is needed");
	assert.equal(view.status(), "先選一個，或按「略過」。");
	choose(doc, "zb-su-notes-obsidian");
	assert.equal(doc.querySelector('[data-zb-box="obsidian"]').hidden, false);
	assert.equal(doc.querySelector('[data-zb-box="folder"]').hidden, true);
	assert.equal(doc.querySelector('[data-zb-box="notion"]').hidden, true);
	// A folder that doesn't exist: said, and 下一步 stays
	type(doc, "zb-su-vault", "/nope");
	await waitFor(() => $("zb-su-vault-check").textContent, "the vault check");
	assert.equal($("zb-su-vault-check").textContent, "找不到這個資料夾，請再選一次。");
	assert.equal($("zb-su-vault").getAttribute("aria-invalid"), "true");
	assert.equal(await view.next(), false);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], undefined);
	// Typed (or picked with 選擇資料夾…, see the next test): a vault
	assert.ok($("zb-su-vault-pick"), "a 選擇資料夾… button");
	type(doc, "zb-su-vault", "/home/me/Vault");
	await waitFor(() => /Obsidian vault/.test($("zb-su-vault-check").textContent), "the vault check");
	assert.equal($("zb-su-vault-check").textContent, "是 Obsidian vault（裡面有 .obsidian 設定資料夾）。");
	assert.equal($("zb-su-vault").hasAttribute("aria-invalid"), false);
	assert.equal(await view.next(), true);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], "/home/me/Vault");
	assert.equal(env.prefStore[P + "notes.app"], "obsidian");
	assert.equal(env.prefStore[P + "notion.database"], undefined, "Notion untouched");
	assert.deepEqual(env.made, [], "a vault is never created");

	// 3 AI: 略過 is the prominent way; 儲存並繼續 waits for a key; a malformed key is refused
	assert.equal(view.step(), "ai");
	assert.equal($("zb-su-skip").textContent, "先不用 AI");
	assert.ok($("zb-su-skip").classList.contains("zb-su-primary"));
	assert.equal($("zb-su-next").textContent, "儲存並繼續");
	assert.equal($("zb-su-next").disabled, true);
	assert.match(doc.querySelector(".zb-su-step").textContent, /依用量付費/);
	assert.equal($("zb-su-ai-key").getAttribute("type"), "password");
	assert.match(doc.querySelector(".zb-su-step").textContent, /也可以完全不用 key/);
	// 網頁版 AI: no key field, the main button says so; OpenRouter: its key format; back to Claude for the rest
	$("zb-su-provider-manual").click();
	assert.equal($("zb-su-ai-key").hidden, true);
	assert.equal($("zb-su-next").disabled, false);
	assert.equal($("zb-su-next").textContent, "用網頁版 AI");
	assert.match($("zb-su-ai-where").textContent, /AI 筆記（複製貼上，免 API key）/);
	$("zb-su-provider-openrouter").click();
	assert.equal($("zb-su-ai-key").hidden, false);
	assert.equal($("zb-su-ai-key").getAttribute("placeholder"), "sk-or-…");
	assert.match($("zb-su-ai-where").textContent, /openrouter\.ai/);
	assert.equal($("zb-su-router-keys").hidden, false);
	$("zb-su-ai-key").value = "dummy";
	$("zb-su-provider-manual").click();
	assert.equal($("zb-su-router-keys").hidden, true);
	assert.equal($("zb-su-ai-key").value, "");
	$("zb-su-provider-openrouter").click();
	assert.equal($("zb-su-next").textContent, "儲存並繼續");
	assert.equal($("zb-su-next").disabled, true);
	$("zb-su-provider-anthropic").click();
	type(doc, "zb-su-ai-key", "hello");
	assert.equal($("zb-su-next").disabled, false);
	assert.equal(await view.next(), false);
	assert.equal(view.status(), "這不像 Claude 的 API key（應該是 sk-ant- 開頭）。請整段複製再貼一次。");
	assert.deepEqual(stored(env, "anthropicKey"), []);
	type(doc, "zb-su-ai-key", CLAUDE_KEY);
	assert.equal(await view.next(), true);
	assert.deepEqual(stored(env, "anthropicKey"), [CLAUDE_KEY], "the key is in the login manager");
	assert.deepEqual(prefsHolding(env, CLAUDE_KEY), [], "and in no pref");
	assert.equal(env.prefStore[P + "llm.provider"], "anthropic");
	assert.match(view.status(), /^已存好。/);

	// 4 試一次: the selected item, synced with the catalog's sync-no-ai (ai: reuse), the note shown
	assert.equal(view.step(), "try");
	assert.equal($("zb-su-try-item").textContent, "你選取的：Exercise and falls");
	assert.equal($("zb-su-try-no-target").hidden, true);
	assert.equal($("zb-su-try-run").disabled, false);
	$("zb-su-try-run").click();
	await waitFor(() => $("zb-su-try-result").getAttribute("data-zb-result"), "the sync result");
	assert.deepEqual(JSON.parse(JSON.stringify(runs)), [[[paper.id], { targets: ["notion", "obsidian"], ai: "reuse" }]]);
	assert.equal($("zb-su-try-result").textContent, "已寫入 Obsidian：Zotero/lee2021exercise.md");
	$("zb-su-try-open-obsidian").click();
	assert.deepEqual(env.launched, ["obsidian://open?vault=Vault&file=Zotero%2Flee2021exercise"]);
	assert.equal(await view.next(), true);

	// 5 完成: where things are, what is set up; 完成 marks it done and closes
	assert.equal(view.step(), "done");
	let text = doc.querySelector(".zb-su-step").textContent;
	assert.match(text, /工具列的 ZotMax 按鈕（文獻清單上方，「新增筆記」右邊）：指令依研究的六個階段排好，不常用的在「更多…」。/);
	assert.match(text, /ZotMax 面板（橋形圖示）/);
	assert.equal($("zb-su-done-project").textContent, "研究專案頁：在左側分類上按右鍵 → ZotMax →「研究專案頁…」（或工具列 ZotMax 按鈕的「研究專案頁…」），看六個階段走到哪裡、下一步做什麼。");
	assert.match(text, /快速指令 Ctrl\+Shift\+P/);
	assert.match(text, /設定 → ZotMax/);
	assert.match(text, /搜「設定精靈」/);
	await waitFor(() => doc.querySelectorAll("#zb-su-summary li").length === 3, "the summary");
	assert.deepEqual([...doc.querySelectorAll("#zb-su-summary li")].map(li => li.textContent), ["身分：⚙️ 完整", "筆記：Obsidian", "AI：Claude"]);
	assert.equal($("zb-su-done-no-notes").hidden, true, "a vault is set up");
	assert.equal($("zb-su-done-connect").hidden, true);
	assert.equal($("zb-su-skip").hidden, true);
	assert.equal($("zb-su-next").textContent, "完成");
	assert.equal(env.prefStore[DONE], undefined);
	$("zb-su-next").click();
	await waitFor(() => dialog.closed, "the window to close");
	assert.equal(env.prefStore[DONE], true);
	assert.equal(env.ZB.setup.isOpen, false);
	assert.deepEqual(env.errors, []);
});

test("the short way: 開始使用 applies the identity and lands on 完成 (one question, one click); no notes yet: AI notes in Zotero, 「選筆記位置…」", async () => {
	let env = await setup();
	let F = env.ZB.features;
	let before = F.snapshot();
	let { dialog, view, doc } = await openWizard(env);
	let $ = id => doc.getElementById(id);
	assert.equal(view.step(), "identity");
	$("zb-su-next").click();
	await waitFor(() => view.step() === "done", "完成 right after 開始使用");
	assert.equal(env.prefStore[IDENTITY], "graduate");
	assert.deepEqual(F.snapshot(), before, "🎓 on a fresh profile: no switch changes");
	assert.equal(view.status(), "已選「🎓 研究生論文」。");
	assert.equal(doc.querySelector(".zb-su-count").textContent, "第 5 步，共 5 步");
	await waitFor(() => doc.querySelectorAll("#zb-su-summary li").length === 3, "the summary");
	assert.deepEqual([...doc.querySelectorAll("#zb-su-summary li")].map(li => li.textContent), ["身分：🎓 研究生論文", "筆記：只在 Zotero（AI 筆記是條目底下的子筆記）", "AI：不使用（不花錢）"]);
	// Nowhere for notes yet: where AI notes go meanwhile (not an error), with a way back to 筆記放哪裡
	assert.equal($("zb-su-done-no-notes").hidden, false);
	assert.equal($("zb-su-done-no-notes").textContent,
		"還沒設定筆記位置：AI 筆記會存在 Zotero 條目底下（右側 ZotMax 面板看得到）；PRISMA、進度報告這類要存成檔案的，第一次用時會問你放在哪個資料夾。");
	assert.ok($("zb-su-done-no-notes").classList.contains("zb-su-check"));
	assert.equal($("zb-su-done-no-notes").classList.contains("is-error"), false, "not styled as an error");
	assert.equal($("zb-su-done-connect").hidden, false);
	assert.equal($("zb-su-done-connect").textContent, "選筆記位置…");
	// The project page point (projectPage is on in every identity)
	assert.equal($("zb-su-done-project").hidden, false);
	$("zb-su-done-connect").click();
	await waitFor(() => view.step() === "notes", "筆記放哪裡 from 完成");
	assert.equal(env.prefStore[DONE], undefined);
	// 🩺 the short way on a second profile: its switches, and its name in the summary
	env.ZB.setup.close();
	assert.equal(dialog.closed, true);
	assert.equal(env.prefStore[DONE], true);
	let clinical = await setup();
	let w = await openWizard(clinical);
	choose(w.doc, "zb-su-identity-clinical");
	let off = clinical.ZB.features.identityDiff("clinical").off;
	assert.equal(w.doc.getElementById("zb-su-identity-diff").textContent,
		`會關掉：${off.map(id => clinical.ZB.features.get(id).label).join("、")}（筆記和資料都保留，之後可以再打開）`);
	assert.match(w.doc.getElementById("zb-su-identity-diff").textContent, /^會關掉：研究主題精靈、/);
	assert.equal(await w.view.next(), true);
	assert.equal(w.view.step(), "done");
	assert.ok(clinical.ZB.features.matchesIdentity("clinical"));
	assert.equal(clinical.prefStore[IDENTITY], "clinical");
	await waitFor(() => w.doc.querySelectorAll("#zb-su-summary li").length === 3, "the summary");
	assert.equal(w.doc.querySelector("#zb-su-summary li").textContent, "身分：🩺 臨床 EBP 報告");
	clinical.ZB.setup.close();
	assert.deepEqual([...env.errors, ...clinical.errors], []);
});

test("上一步 goes back the way the user came: from 完成 after 開始使用 to 身分, from 筆記放哪裡 (via 選筆記位置…) to 完成", async () => {
	let env = await setup();
	let { view, doc } = await openWizard(env);
	let $ = id => doc.getElementById(id);
	assert.equal(await view.next(), true);
	assert.equal(view.step(), "done");
	assert.equal($("zb-su-back").hidden, false);
	// Not 試一次 (never seen, and it would say 「按上一步接上…」): the identity question again
	assert.equal(await view.back(), true);
	assert.equal(view.step(), "identity");
	assert.equal($("zb-su-back").hidden, true);
	// 開始使用 again, then 選筆記位置… from 完成: 上一步 returns to 完成, then to 身分
	assert.equal(await view.next(), true);
	await waitFor(() => !$("zb-su-done-connect").hidden, "the connect button");
	$("zb-su-done-connect").click();
	await waitFor(() => view.step() === "notes", "筆記放哪裡 from 完成");
	assert.equal(await view.back(), true);
	assert.equal(view.step(), "done");
	assert.equal(await view.back(), true);
	assert.equal(view.step(), "identity");
	// The long way still steps back one at a time
	assert.equal(await view.alt(), true);
	assert.equal(view.step(), "notes");
	assert.equal(await view.skip(), true);
	assert.equal(view.step(), "ai");
	assert.equal(await view.back(), true);
	assert.equal(view.step(), "notes");
	assert.equal(await view.back(), true);
	assert.equal(view.step(), "identity");
	assert.equal(env.prefStore[DONE], undefined, "上一步 writes nothing");
	env.ZB.setup.close();
	assert.deepEqual(env.errors, []);
});

test("reopened wizard: the stored identity preselected, the line says what 開始使用 would change; 略過 changes nothing, 開始使用 applies the switches", async () => {
	let env = await setup({ prefs: { [DONE]: true, [P + "feature.reviewDraft"]: true, [IDENTITY]: "graduate" } });
	let F = env.ZB.features;
	let draft = F.get("reviewDraft").label;
	let { view, doc } = await openWizard(env);
	let $ = id => doc.getElementById(id);
	assert.equal($("zb-su-identity-graduate").checked, true);
	assert.equal($("zb-su-identity-diff").hidden, false);
	assert.equal($("zb-su-identity-diff").textContent, `會關掉：${draft}（筆記和資料都保留，之後可以再打開）`);
	// Another choice: its own line; back to 🎓
	choose(doc, "zb-su-identity-complete");
	assert.match($("zb-su-identity-diff").textContent, /^會打開：/);
	assert.ok(!$("zb-su-identity-diff").textContent.includes(draft), "already on");
	choose(doc, "zb-su-identity-graduate");
	// 略過: nothing written
	let before = JSON.stringify(env.prefStore);
	assert.equal(await view.skip(), true);
	assert.equal(view.step(), "notes");
	assert.equal(JSON.stringify(env.prefStore), before);
	assert.equal(F.isEnabled("reviewDraft"), true);
	// 上一步, then 開始使用: the identity with its switches
	assert.equal(await view.back(), true);
	assert.equal(view.step(), "identity");
	assert.equal($("zb-su-identity-diff").hidden, false);
	assert.equal(await view.next(), true);
	assert.equal(view.step(), "done");
	assert.equal(F.isEnabled("reviewDraft"), false);
	assert.ok(F.matchesIdentity("graduate"));
	env.ZB.setup.close();
	assert.deepEqual(env.errors, []);
});

test("Obsidian: 選擇資料夾… uses the native picker; a plain folder is accepted with a note, a file is refused", async () => {
	let env = await setup({ files: { "/notes": "directory", "/notes.txt": "regular" } });
	let titles = [];
	let view = null;
	let dialog = await env.ZB.setup.open(env.win, {
		deps: { pickFolder: async (w, title) => { titles.push(title); return "/notes"; } },
		onOpen: (w, v) => { view = v; },
	});
	let doc = dialog.document;
	await view.go("notes");
	choose(doc, "zb-su-notes-obsidian");
	doc.getElementById("zb-su-vault-pick").click();
	await waitFor(() => doc.getElementById("zb-su-vault-check").textContent, "the check");
	assert.deepEqual(titles, ["選擇 Obsidian vault 資料夾"]);
	assert.equal(doc.getElementById("zb-su-vault").value, "/notes");
	assert.match(doc.getElementById("zb-su-vault-check").textContent, /^是資料夾，但裡面沒有 \.obsidian/);
	// A file instead
	type(doc, "zb-su-vault", "/notes.txt");
	await waitFor(() => /檔案/.test(doc.getElementById("zb-su-vault-check").textContent), "the file check");
	assert.equal(await view.next(), false);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], undefined);
	type(doc, "zb-su-vault", "/notes");
	assert.equal(await view.next(), true);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], "/notes");
	env.ZB.setup.close();
	assert.deepEqual(env.errors, []);
});

test("沒有 Obsidian：一般資料夾: prefilled with 文件／ZotMax 筆記, 下一步 creates it and sets notes.app; 試一次 writes there and 「開啟筆記檔」 opens the file; 完成 names the folder", async () => {
	let env = await setup();
	let paper = new env.MockItem("journalArticle", { title: "Exercise and falls" });
	env.selection.items = [paper];
	let runs = [];
	env.ZB.main.run = (items, action) => {
		runs.push([items.map(i => i.id), action]);
		return Promise.resolve();
	};
	let notePath = `${NOTES_FOLDER}/10 文獻/lee2021exercise.md`;
	env.ZB.main.literatureNote = async item => (item === paper ? { path: notePath, relPath: "10 文獻/lee2021exercise.md" } : null);
	env.ZB.main.noteLinks = async () => ({ obsidian: "", file: notePath, notion: "", found: true, vault: true, app: "folder" });
	let { dialog, view, doc } = await openWizard(env);
	let $ = id => doc.getElementById(id);
	assert.equal(await view.alt(), true);
	assert.equal(view.step(), "notes");
	// The box: label, the default path, 選擇…, the hint
	choose(doc, "zb-su-notes-folder");
	let box = doc.querySelector('[data-zb-box="folder"]');
	assert.equal(box.hidden, false);
	assert.equal(doc.querySelector('[data-zb-box="obsidian"]').hidden, true);
	assert.equal(doc.querySelector('[data-zb-box="notion"]').hidden, true);
	assert.equal($("zb-su-notes-folder-desc").textContent, "筆記存成 Markdown 檔，放在電腦裡的一個資料夾。之後裝了 Obsidian，把這個資料夾當 vault 開啟就好。");
	assert.equal(box.querySelector("legend").textContent, "沒有 Obsidian：一般資料夾");
	assert.equal(doc.querySelector('label[for="zb-su-folder"]').textContent, "資料夾");
	assert.equal($("zb-su-folder").value, NOTES_FOLDER, "main.defaultNotesFolder()");
	assert.equal($("zb-su-folder").value, env.ZB.main.defaultNotesFolder());
	assert.equal($("zb-su-folder-pick").textContent, "選擇…");
	assert.equal($("zb-su-folder-hint").textContent, "預設放在「文件」裡的「ZotMax 筆記」；資料夾不存在會自動建立。");
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], undefined, "nothing written before 下一步");
	assert.deepEqual(env.made, []);
	// Empty: refused; a file: refused; nothing created or written
	type(doc, "zb-su-folder", "  ");
	assert.equal(await view.next(), false);
	assert.equal(view.status(), "還沒選資料夾。");
	assert.equal($("zb-su-folder").getAttribute("aria-invalid"), "true");
	env.files["/home/me/notes.txt"] = "regular";
	type(doc, "zb-su-folder", "/home/me/notes.txt");
	assert.equal($("zb-su-folder").hasAttribute("aria-invalid"), false, "typing clears the mark");
	assert.equal(await view.next(), false);
	assert.equal(view.status(), "這是檔案，不是資料夾。請選一個資料夾。", "no vault wording for a plain folder");
	assert.deepEqual(env.made, []);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], undefined);
	assert.equal(env.prefStore[P + "notes.app"], undefined);
	// Back to the default (it does not exist yet): 下一步 creates it, then the two prefs
	type(doc, "zb-su-folder", NOTES_FOLDER);
	assert.equal(await view.next(), true);
	assert.deepEqual(env.made, [[NOTES_FOLDER, { createAncestors: true, ignoreExisting: true }]]);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], NOTES_FOLDER);
	assert.equal(env.prefStore[P + "notes.app"], "folder");
	assert.equal(env.ZB.main.vaultSettings().app, "folder", "main reads it as a plain folder");
	assert.equal(env.prefStore[P + "notion.database"], undefined, "Notion untouched");
	assert.equal(view.status(), "筆記位置已儲存。");
	assert.equal(view.step(), "ai");
	assert.equal(await view.skip(), true);

	// 試一次: the folder counts as a target; the note's folder-relative path; 「開啟筆記檔」 (main.openNote)
	assert.equal(view.step(), "try");
	assert.equal($("zb-su-try-no-target").hidden, true);
	assert.equal($("zb-su-try-run").disabled, false);
	$("zb-su-try-run").click();
	await waitFor(() => $("zb-su-try-result").getAttribute("data-zb-result"), "the sync result");
	assert.deepEqual(JSON.parse(JSON.stringify(runs)), [[[paper.id], { targets: ["notion", "obsidian"], ai: "reuse" }]]);
	assert.equal($("zb-su-try-result").textContent, "已寫入：10 文獻/lee2021exercise.md");
	assert.equal($("zb-su-try-open-obsidian"), null, "no obsidian:// link for a plain folder");
	assert.equal($("zb-su-try-open-file").textContent, "開啟筆記檔");
	$("zb-su-try-open-file").click();
	assert.deepEqual(env.launchedFiles, [notePath]);
	assert.deepEqual(env.launched, [], "no URL opened");
	assert.equal(await view.next(), true);

	// 完成: 「筆記：一般資料夾（…）」, no 「還沒設定筆記位置」, the project page point
	assert.equal(view.step(), "done");
	await waitFor(() => doc.querySelectorAll("#zb-su-summary li").length === 3, "the summary");
	assert.deepEqual([...doc.querySelectorAll("#zb-su-summary li")].map(li => li.textContent),
		["身分：🎓 研究生論文", `筆記：一般資料夾（${NOTES_FOLDER}）`, "AI：不使用（不花錢）"]);
	assert.equal($("zb-su-done-no-notes").hidden, true);
	assert.equal($("zb-su-done-connect").hidden, true);
	assert.ok($("zb-su-done-project"));
	$("zb-su-next").click();
	await waitFor(() => dialog.closed, "the window to close");
	assert.equal(env.prefStore[DONE], true);

	// Reopened: 一般資料夾 preselected with its path; switching to Obsidian keeps the path and sets notes.app back
	let again = await openWizard(env);
	await again.view.go("notes");
	assert.equal(again.doc.getElementById("zb-su-notes-folder").checked, true);
	assert.equal(again.doc.querySelector('[data-zb-box="folder"]').hidden, false);
	assert.equal(again.doc.getElementById("zb-su-folder").value, NOTES_FOLDER);
	choose(again.doc, "zb-su-notes-obsidian");
	assert.equal(again.doc.getElementById("zb-su-vault").value, NOTES_FOLDER, "open the folder as a vault: nothing moves");
	assert.equal(await again.view.next(), true);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], NOTES_FOLDER);
	assert.equal(env.prefStore[P + "notes.app"], "obsidian");
	env.ZB.setup.close();
	assert.deepEqual(env.errors, []);
});

test("一般資料夾: 選擇… uses the native picker; a folder set in the settings pane is preselected; with Notion too the summary says both", async () => {
	let env = await setup({
		prefs: { [P + "obsidian.vaultPath"]: "/data/notes", [P + "notes.app"]: "folder", [P + "notion.database"]: NOTION_DB },
		logins: [{ origin: "chrome://zotero-bridge", httpRealm: "Zotero Bridge", username: "notionToken", password: NOTION_TOKEN }],
	});
	let titles = [];
	let view = null;
	let dialog = await env.ZB.setup.open(env.win, {
		deps: { pickFolder: async (w, title) => { titles.push(title); return "/picked"; } },
		onOpen: (w, v) => { view = v; },
	});
	let doc = dialog.document;
	await view.go("notes");
	assert.equal(doc.getElementById("zb-su-notes-folder").checked, true, "a plain folder wins over 兩個都要");
	assert.equal(doc.getElementById("zb-su-folder").value, "/data/notes");
	doc.getElementById("zb-su-folder-pick").click();
	await waitFor(() => doc.getElementById("zb-su-folder").value === "/picked", "the picked folder");
	assert.deepEqual(titles, ["沒有 Obsidian：一般資料夾"]);
	assert.equal(await view.next(), true);
	assert.deepEqual(env.made.map(m => m[0]), ["/picked"]);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], "/picked");
	assert.equal(env.prefStore[P + "notion.database"], NOTION_DB, "Notion kept");
	await view.go("done");
	await waitFor(() => doc.querySelectorAll("#zb-su-summary li").length === 3, "the summary");
	assert.equal(doc.getElementById("zb-su-summary-notes").textContent, "筆記：一般資料夾（/picked） + Notion");
	env.ZB.setup.close();
	// Obsidian + Notion as before; projectPage off: no project point
	let both = await setup({
		prefs: { [P + "obsidian.vaultPath"]: "/vault", [P + "notion.database"]: NOTION_DB, [P + "feature.projectPage"]: false },
		logins: [{ origin: "chrome://zotero-bridge", httpRealm: "Zotero Bridge", username: "notionToken", password: NOTION_TOKEN }],
	});
	let w = await openWizard(both);
	await w.view.go("notes");
	assert.equal(w.doc.getElementById("zb-su-notes-both").checked, true);
	assert.equal(w.doc.getElementById("zb-su-folder").value, NOTES_FOLDER, "the default, not the vault");
	await w.view.go("done");
	await waitFor(() => w.doc.querySelectorAll("#zb-su-summary li").length === 3, "the summary");
	assert.equal(w.doc.getElementById("zb-su-summary-notes").textContent, "筆記：Obsidian + Notion");
	assert.equal(w.doc.getElementById("zb-su-done-project"), null);
	both.ZB.setup.close();
	assert.deepEqual([...env.errors, ...both.errors], []);
});

test("Notion: the token goes to the login manager, never to prefs; the link is checked; 測試連線 reuses main.testNotion", async () => {
	let env = await setup();
	let tests = 0;
	env.ZB.main.testNotion = async () => {
		tests++;
		// What testNotion reads: the stored token and the database pref, saved before the test
		assert.equal(await env.ZB.secrets.get("notionToken"), NOTION_TOKEN);
		assert.equal(env.prefStore[P + "notion.database"], NOTION_DB);
		return ["✅ 預設：連線成功，欄位齊全"];
	};
	let { view, doc } = await openWizard(env);
	await view.go("notes");
	choose(doc, "zb-su-notes-notion");
	assert.equal(doc.querySelector('[data-zb-box="notion"]').hidden, false);
	assert.equal(doc.getElementById("zb-su-notion-token").getAttribute("type"), "password");
	// The how-to link opens the site wizard's steps
	doc.getElementById("zb-su-notion-howto").click();
	assert.deepEqual(env.launched, ["https://bobyu89.github.io/ZotMax/#install"]);
	// The site is in Chinese: the English edition opens the English guide
	env.ZB.languages.init({ language: "en-US", chosen: true });
	doc.getElementById("zb-su-notion-howto").click();
	assert.equal(env.launched[1], "https://github.com/bobyu89/ZotMax/blob/main/docs/guide/en/setup.md#notion");
	env.ZB.languages.init({ language: "zh-TW", chosen: true });
	// No token
	type(doc, "zb-su-notion-database", NOTION_DB);
	assert.equal(await view.next(), false);
	assert.equal(view.status(), "請貼上 Notion integration token。");
	assert.equal(doc.getElementById("zb-su-notion-token").getAttribute("aria-invalid"), "true");
	// A link without an ID
	type(doc, "zb-su-notion-token", NOTION_TOKEN);
	type(doc, "zb-su-notion-database", "https://www.notion.so/my-page");
	assert.equal(await view.next(), false);
	assert.match(view.status(), /^這不像 Notion 資料庫連結/);
	assert.deepEqual(stored(env, "notionToken"), [], "nothing stored while the step is refused");
	assert.equal(env.prefStore[P + "notion.database"], undefined);
	// 測試連線: saves both, then shows what testNotion reports
	type(doc, "zb-su-notion-database", NOTION_DB);
	doc.getElementById("zb-su-notion-test").click();
	await waitFor(() => /連線成功/.test(doc.getElementById("zb-su-notion-result").textContent), "the test result");
	assert.equal(tests, 1);
	assert.deepEqual(stored(env, "notionToken"), [NOTION_TOKEN]);
	assert.deepEqual(prefsHolding(env, NOTION_TOKEN), [], "the token is in no pref");
	assert.equal(doc.getElementById("zb-su-notion-token").value, "", "never shown back");
	assert.equal(doc.getElementById("zb-su-notion-token-saved").textContent, "已經存了一組 token；留空就沿用。");
	// A failing test says so in words
	env.ZB.main.testNotion = async () => { throw new Error("請先填入 Notion integration token"); };
	doc.getElementById("zb-su-notion-test").click();
	await waitFor(() => /^連線失敗/.test(doc.getElementById("zb-su-notion-result").textContent), "the failure");
	// 下一步 with the stored token: the field may stay empty
	assert.equal(await view.next(), true);
	assert.equal(view.step(), "ai");
	env.ZB.setup.close();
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

test("Notion 「幫我建立」: shown with a token and an empty link; lists the shared pages; the click creates one database, fills the link, saves it and tests", async () => {
	let env = await setup();
	let notionApi = fakeNotion(() => [SHARED_PAGE, OTHER_PAGE]);
	env.context.fetch = notionApi.fetch;
	let { view, doc } = await openWizard(env);
	await view.go("notes");
	choose(doc, "zb-su-notes-notion");
	let $ = id => doc.getElementById(id);
	// No token yet: nothing to offer
	assert.equal($("zb-su-notion-create").hidden, true);
	type(doc, "zb-su-notion-token", NOTION_TOKEN);
	assert.equal($("zb-su-notion-create").hidden, false);
	assert.match($("zb-su-notion-create").textContent, /還沒有資料庫？讓 ZotMax 幫你建立/);
	// A link typed in: the offer goes away; emptied again: back
	type(doc, "zb-su-notion-database", NOTION_DB);
	assert.equal($("zb-su-notion-create").hidden, true);
	type(doc, "zb-su-notion-database", "");
	assert.equal($("zb-su-notion-create").hidden, false);
	assert.equal(notionApi.calls.length, 0, "nothing is sent before a click");
	// 找可以放資料庫的頁面: stores the token, lists the pages (radios), nothing created
	$("zb-su-notion-find").click();
	await waitFor(() => doc.querySelectorAll('input[name="zb-su-notion-page"]').length === 2, "the page list");
	assert.deepEqual(stored(env, "notionToken"), [NOTION_TOKEN]);
	assert.deepEqual(prefsHolding(env, NOTION_TOKEN), []);
	assert.deepEqual(notionApi.calls.map(c => `${c.method} ${c.path}`), ["POST search"]);
	assert.equal(notionApi.calls[0].auth, `Bearer ${NOTION_TOKEN}`);
	let labels = [...doc.querySelectorAll(".zb-su-page")].map(l => l.textContent);
	assert.deepEqual(labels, ["🎓 碩論", "Class notes"]);
	assert.ok(![...doc.querySelectorAll('input[name="zb-su-notion-page"]')].some(r => r.checked), "two pages: none picked for the user");
	assert.equal($("zb-su-notion-create-run").hidden, false);
	assert.equal($("zb-su-notion-no-pages").hidden, true);
	// The button without a page picked asks for one
	$("zb-su-notion-create-run").click();
	await tick();
	assert.equal($("zb-su-notion-create-status").textContent, "先選一個頁面。");
	assert.equal(notionApi.databases.size, 0);
	// Pick 碩論 and create
	choose(doc, "zb-su-notion-page-0");
	$("zb-su-notion-create-run").click();
	await waitFor(() => /連線成功/.test($("zb-su-notion-result").textContent), "the automatic 測試連線");
	assert.equal(notionApi.databases.size, 1, "one database per click");
	let create = notionApi.calls.find(c => c.method === "POST" && c.path === "databases");
	assert.deepEqual(create.body.parent, { type: "page_id", page_id: SHARED_PAGE.id });
	assert.equal(create.body.title[0].text.content, "ZotMax 文獻");
	let N = env.ZB.notion;
	assert.deepEqual(Object.keys(create.body.initial_data_source.properties).sort(), [N.TITLE_NAME_ZH, ...Object.keys(N.PROPERTY_SCHEMA).map(k => N.PROPERTY_NAMES_ZH[k])].sort());
	let [dbId] = [...notionApi.databases.keys()];
	let url = `https://www.notion.so/${dbId.replace(/-/g, "")}`;
	assert.equal($("zb-su-notion-database").value, url, "the link is in the field");
	assert.equal(env.prefStore[P + "notion.database"], url, "and in notion.database, as a pasted link");
	assert.equal(env.ZB.notion.parseNotionId(env.prefStore[P + "notion.database"]), dbId);
	assert.equal($("zb-su-notion-result").textContent, "✅ 預設：連線成功，欄位齊全");
	assert.equal($("zb-su-notion-created").textContent, "已在「碩論」底下建立資料庫，連結已填好。");
	assert.equal($("zb-su-notion-create").hidden, true, "the offer is gone after it worked");
	// Emptying the field again doesn't bring it back for a second database
	type(doc, "zb-su-notion-database", "");
	assert.equal($("zb-su-notion-create").hidden, true);
	type(doc, "zb-su-notion-database", url);
	assert.equal(notionApi.calls.filter(c => c.method === "POST" && c.path === "databases").length, 1);
	// 下一步 keeps it
	assert.equal(await view.next(), true);
	assert.equal(env.prefStore[P + "notion.database"], url);
	env.ZB.setup.close();
	assert.deepEqual(env.errors, []);
});

test("Notion 「幫我建立」: no page shared shows how to share and 重新整理; a stored token is enough; errors say what to do and create nothing", async () => {
	let env = await setup({ logins: [{ origin: "chrome://zotero-bridge", httpRealm: "Zotero Bridge", username: "notionToken", password: NOTION_TOKEN }] });
	let shared = [];
	let notionApi = fakeNotion(() => shared, { fail: {} });
	env.context.fetch = notionApi.fetch;
	let { view, doc } = await openWizard(env);
	await view.go("notes");
	choose(doc, "zb-su-notes-notion");
	let $ = id => doc.getElementById(id);
	await waitFor(() => !$("zb-su-notion-create").hidden, "the offer with the stored token");
	$("zb-su-notion-find").click();
	await waitFor(() => !$("zb-su-notion-no-pages").hidden, "the how-to-share steps");
	let steps = $("zb-su-notion-no-pages").textContent;
	assert.match(steps, /還看不到任何頁面/);
	assert.match(steps, /⋯ → Connections → 選你的 integration/);
	assert.equal($("zb-su-notion-create-run").hidden, true);
	assert.equal($("zb-su-notion-pages").hidden, true);
	// Shared now: 重新整理 lists it; one page is picked already, still nothing created
	shared = [SHARED_PAGE];
	$("zb-su-notion-refresh").click();
	await waitFor(() => doc.querySelectorAll('input[name="zb-su-notion-page"]').length === 1, "the page after 重新整理");
	assert.equal($("zb-su-notion-no-pages").hidden, true);
	assert.equal(doc.getElementById("zb-su-notion-page-0").checked, true);
	assert.equal(notionApi.databases.size, 0);
	// The page was unshared meanwhile: the words say so, nothing is written
	notionApi.calls.length = 0;
	let failing = fakeNotion(() => shared, { fail: { "POST databases": [404, "object_not_found"] } });
	env.context.fetch = failing.fetch;
	$("zb-su-notion-create-run").click();
	await waitFor(() => /^沒有建立成功/.test($("zb-su-notion-create-status").textContent), "the failure");
	assert.match($("zb-su-notion-create-status").textContent, /這個頁面還沒分享給 integration/);
	assert.equal(env.prefStore[P + "notion.database"], undefined);
	assert.equal($("zb-su-notion-database").value, "");
	assert.equal($("zb-su-notion-create").hidden, false, "it can be tried again");
	assert.equal($("zb-su-notion-result").textContent, "", "no test after a failed create");
	// A refused token while listing
	env.context.fetch = fakeNotion(() => shared, { fail: { "POST search": [401, "unauthorized"] } }).fetch;
	$("zb-su-notion-find").click();
	await waitFor(() => /^讀不到頁面/.test($("zb-su-notion-create-status").textContent), "the token error");
	assert.match($("zb-su-notion-create-status").textContent, /Notion 不接受這個 token/);
	assert.equal($("zb-su-notion-no-pages").hidden, true, "not the how-to-share steps");
	env.ZB.setup.close();
	assert.deepEqual(env.errors, []);
});

test("Notion 「幫我建立」 without any token asks for one first; after shutdown a late answer touches nothing", async () => {
	let env = await setup();
	let { view, doc } = await openWizard(env);
	await view.go("notes");
	choose(doc, "zb-su-notes-notion");
	let $ = id => doc.getElementById(id);
	// The offer is hidden without a token; its button still refuses if reached
	$("zb-su-notion-find").click();
	await tick();
	assert.equal(view.status(), "請貼上 Notion integration token。");
	// A slow listing, then shutdown before it answers
	let answer;
	env.ZB.main.listNotionPages = () => new Promise((resolve) => {
		answer = resolve;
	});
	type(doc, "zb-su-notion-token", NOTION_TOKEN);
	$("zb-su-notion-find").click();
	await waitFor(() => answer, "the listing to start");
	await vm.runInContext("shutdown()", env.context);
	answer([{ id: SHARED_PAGE.id, title: "碩論", url: SHARED_PAGE.url, icon: "" }]);
	await tick(30);
	assert.equal(doc.querySelectorAll('input[name="zb-su-notion-page"]').length, 0);
	assert.deepEqual(env.errors, []);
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
	assert.match(lines[0], /按「建立新的資料庫…」，或打開設定精靈讓 ZotMax 重新建立/);
	assert.ok(notionApi.calls.every(c => c.method === "GET"), "only reads");
	assert.deepEqual(env.errors, []);
});

test("略過 everywhere writes nothing but setup.done at the end; a reopened wizard starts fresh in a new window", async () => {
	let env = await setup();
	let before = JSON.stringify(env.prefStore);
	let { dialog, view, doc } = await openWizard(env);
	let names = [dialog.zbName];
	// identity → notes → ai → try → done, each skipped (the identity step even with another one chosen,
	// the AI step even with a key typed)
	for (let step of ["identity", "notes", "ai", "try"]) {
		assert.equal(view.step(), step);
		if (step === "notes") choose(doc, "zb-su-notes-obsidian");
		if (step === "identity") choose(doc, "zb-su-identity-clinical");
		if (step === "ai") type(doc, "zb-su-ai-key", CLAUDE_KEY);
		if (step === "try") {
			assert.equal(doc.getElementById("zb-su-try-no-target").hidden, false, "nowhere to sync yet");
			assert.equal(doc.getElementById("zb-su-try-run").disabled, true);
		}
		doc.getElementById("zb-su-skip").click();
		await waitFor(() => view.step() !== step, `${step} skipped`);
	}
	assert.equal(view.step(), "done");
	assert.equal(JSON.stringify(env.prefStore), before, "no pref written by skipping");
	assert.equal(env.logins.length, 0, "no secret stored by skipping");
	assert.ok(env.ZB.features.matchesIdentity("graduate"), "the switches untouched");
	assert.equal(env.ZB.features.identity(), "graduate");
	await waitFor(() => doc.querySelectorAll("#zb-su-summary li").length === 3, "the summary");
	assert.deepEqual([...doc.querySelectorAll("#zb-su-summary li")].map(li => li.textContent), ["身分：🎓 研究生論文", "筆記：只在 Zotero（AI 筆記是條目底下的子筆記）", "AI：不使用（不花錢）"]);
	assert.deepEqual(env.made, [], "no folder created by skipping");
	// 上一步 goes back without writing either
	await view.back();
	assert.equal(view.step(), "try");
	await view.next();
	await view.next();
	assert.equal(dialog.closed, true);
	assert.equal(env.prefStore[DONE], true);
	// Reopened right away: a fresh window name, step 1
	({ dialog, view, doc } = await openWizard(env));
	names.push(dialog.zbName);
	assert.notEqual(names[0], names[1]);
	assert.equal(view.step(), "identity");
	// A second open brings the open one to the front instead of a new window
	let count = env.dialogs.length;
	assert.equal(await env.ZB.setup.open(env.win), dialog);
	assert.equal(env.dialogs.length, count);
	env.ZB.setup.close();
	assert.deepEqual(env.errors, []);
});

test("完成 summary names the provider actually saved: OpenRouter, OpenAI, 網頁版 AI (not always Claude)", async () => {
	const cases = [
		["openrouter", "openrouterKey", "AI：OpenRouter"],
		["openai", "openaiKey", "AI：OpenAI"],
		["manual", null, "AI：不用 key：網頁版 AI（複製貼上）"],
		["openrouter", null, "AI：不使用（不花錢）"],
	];
	for (let [provider, secret, line] of cases) {
		let env = await setup({
			prefs: { [P + "llm.provider"]: provider },
			logins: secret ? [{ origin: "chrome://zotero-bridge", httpRealm: "Zotero Bridge", username: secret, password: "sk-or-v1-0123456789abcdef0123456789abcdef" }] : [],
		});
		let { view, doc } = await openWizard(env);
		for (let step of ["identity", "notes", "ai", "try"]) {
			doc.getElementById("zb-su-skip").click();
			await waitFor(() => view.step() !== step, `${step} skipped`);
		}
		assert.equal(view.step(), "done");
		await waitFor(() => doc.querySelectorAll("#zb-su-summary li").length === 3, "the summary");
		assert.equal(doc.querySelectorAll("#zb-su-summary li")[2].textContent, line, `${provider} ${secret || "no key"}`);
		assert.deepEqual(env.errors, []);
	}
});

test("closing half way (Esc, or the window's close button) keeps what was confirmed and marks it done", async () => {
	let env = await setup();
	let { dialog, view, doc } = await openWizard(env);
	choose(doc, "zb-su-identity-complete");
	await view.alt();
	assert.equal(view.step(), "notes");
	doc.dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
	assert.equal(dialog.closed, true);
	assert.equal(env.prefStore[DONE], true);
	assert.equal(env.ZB.features.identity(), "complete", "the confirmed step stays");
	assert.ok(env.ZB.features.matchesIdentity("complete"));
	// The window's own close button: its unload marks it done too
	delete env.prefStore[DONE];
	({ dialog, view, doc } = await openWizard(env));
	dialog.dispatchEvent(new dialog.Event("unload"));
	assert.equal(env.prefStore[DONE], true);
	assert.equal(env.ZB.setup.isOpen, false);
	assert.deepEqual(env.errors, []);
});

test("試一次: the first item in the list when nothing is selected; no items says how to add one; a failure says so", async () => {
	let env = await setup({ prefs: { [P + "obsidian.vaultPath"]: "/v" } });
	let a = new env.MockItem("journalArticle", { title: "First paper" });
	let note = new env.MockItem("note");
	env.selection.sorted = [note, a];
	env.ZB.main.run = () => Promise.reject(new Error("disk full"));
	env.ZB.main.literatureNote = async () => null;
	env.ZB.main.noteLinks = async () => ({});
	let { view, doc } = await openWizard(env);
	await view.go("try");
	assert.equal(doc.getElementById("zb-su-try-item").textContent, "清單裡的第一篇：First paper");
	// execute() logs a failed command and resolves; the wizard says nothing was written
	doc.getElementById("zb-su-try-run").click();
	await waitFor(() => doc.getElementById("zb-su-try-result").getAttribute("data-zb-result"), "the result");
	assert.equal(doc.getElementById("zb-su-try-result").textContent, "沒有寫出筆記。看看 Zotero 角落的同步視窗說了什麼，或到 設定 → 同步 檢查。");
	assert.equal(env.errors.length, 1, "the failure is logged for the debug output");
	env.errors.length = 0;
	// Select an item now and use it
	let b = new env.MockItem("journalArticle", { title: "Chosen paper" });
	env.selection.items = [b];
	doc.getElementById("zb-su-try-refresh").click();
	await waitFor(() => /Chosen paper/.test(doc.getElementById("zb-su-try-item").textContent), "the selected item");
	assert.equal(doc.getElementById("zb-su-try-item").textContent, "你選取的：Chosen paper");
	env.ZB.setup.close();
	// An empty library
	let empty = await setup({ prefs: { [P + "obsidian.vaultPath"]: "/v" } });
	let w = await openWizard(empty);
	await w.view.go("try");
	await waitFor(() => w.doc.getElementById("zb-su-try-item").textContent, "the item line");
	assert.match(w.doc.getElementById("zb-su-try-item").textContent, /^文獻庫裡還沒有文獻/);
	assert.equal(w.doc.getElementById("zb-su-try-run").disabled, true);
	empty.ZB.setup.close();
	assert.deepEqual([...env.errors, ...empty.errors], []);
});

/**
 * Classes that setup.css gives a display of their own (a plain `.x { display: … }` rule): an element with
 * one of them and the hidden attribute shows anyway unless setup.css also has `.x[hidden]`.
 */
function displayedDespiteHidden(doc) {
	let css = fs.readFileSync(path.join(ROOT, "content", "setup.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
	let shown = new Set();
	for (let m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		if (!/display:\s*(?!none)[a-z]/.test(m[2])) continue;
		for (let sel of m[1].split(",").map(x => x.trim())) if (/^\.[\w-]+$/.test(sel)) shown.add(sel.slice(1));
	}
	return [...doc.querySelectorAll("[hidden]")]
		.flatMap(node => [...node.classList].filter(c => shown.has(c) && !css.includes(`.${c}[hidden]`)).map(c => `${node.id || node.localName}.${c}`));
}

test("hidden parts of the wizard stay hidden: no class of setup.css overrides the hidden attribute (網頁版 AI: no 「API key」 label)", async () => {
	let env = await setup();
	let { view, doc } = await openWizard(env);
	let seen = [];
	for (let step of ["identity", "notes", "ai", "try", "done"]) {
		await view.go(step);
		if (step === "ai") {
			choose(doc, "zb-su-provider-manual");
			assert.equal(doc.querySelector('label[for="zb-su-ai-key"]').hidden, true);
		}
		seen.push(...displayedDespiteHidden(doc));
	}
	env.ZB.setup.close();
	let { env: up, doc: upDoc } = await upgraded();
	seen.push(...displayedDespiteHidden(upDoc));
	up.ZB.setup.close();
	assert.deepEqual(seen, []);
	assert.deepEqual([...env.errors, ...up.errors], []);
});

test("checks: vault, Notion link, key format (no network)", async () => {
	let env = await setup({ files: { "/v": "directory", "/v/.obsidian": "directory", "/f": "regular", "/plain": "directory" } });
	let S = env.ZB.setup;
	let state = async p => (await S.checkVault(p)).state;
	assert.equal(await state(""), "empty");
	assert.equal(await state("/missing"), "missing");
	assert.equal(await state("/f"), "file");
	assert.equal(await state("/v"), "vault");
	assert.equal(await state("/plain"), "folder");
	assert.equal((await S.checkVault("/plain")).ok, true);
	assert.equal((await S.checkVault("/f")).ok, false);
	assert.equal(S.checkNotion({ token: "", hasToken: false, database: NOTION_DB }).error, "notionNeedToken");
	assert.equal(S.checkNotion({ token: "", hasToken: true, database: NOTION_DB }).ok, true);
	assert.equal(S.checkNotion({ token: "x", database: "https://www.notion.so/page" }).error, "notionBadDatabase");
	assert.equal(S.checkNotion({ token: " x ", database: "0123456789abcdef0123456789abcdef" }).token, "x");
	assert.equal(S.checkKey("anthropic", CLAUDE_KEY).ok, true);
	assert.equal(S.checkKey("anthropic", ` ${CLAUDE_KEY} `).key, CLAUDE_KEY, "trimmed");
	assert.equal(S.checkKey("anthropic", "sk-proj-abcdefghijklmnopqrstuvwxyz").error, "aiKeyBadClaude");
	assert.equal(S.checkKey("openai", "sk-proj-abcdefghijklmnopqrstuvwxyz").ok, true);
	assert.equal(S.checkKey("openai", CLAUDE_KEY).error, "aiKeyWrongProvider");
	assert.equal(S.checkKey("openai", "token-of-a-compatible-service", { baseURL: "http://localhost:8080/v1" }).ok, true);
	assert.equal(S.checkKey("openai", "nope").error, "aiKeyBadOpenAI");
	assert.equal(S.checkKey("anthropic", "  ").error, "empty");
	assert.equal(S.checkKey("openrouter", "sk-or-v1-0123456789abcdef0123").ok, true);
	assert.equal(S.checkKey("openrouter", "sk-proj-abcdefghijklmnopqrstuvwxyz").error, "aiKeyBadOpenRouter");
	assert.equal(S.checkKey("openrouter", CLAUDE_KEY).error, "aiKeyWrongProvider");
	assert.deepEqual(env.errors, []);
});

// ---------- the upgrade window (0.44.0's six stages) ----------

/**
 * An existing profile as 0.44.0 starts it: migration step 13 maps it to the closest identity and leaves
 * the notice pending. opts.prefs on top of a vault and setup.done; then the startup's automatic opening.
 */
// A 0.43.0 profile on 進階: every switch of 0.43.0 on but the two removed ones
const ADVANCED_043 = Object.fromEntries([[P + "features.version", 12],
	...require("../content/features.js").V12_SWITCHES.map(sw => [P + sw.pref, !["feature.conceptsAI", "feature.geminiExport"].includes(sw.pref)])]);

async function upgraded(prefs = {}) {
	let env = await setup({ prefs: Object.assign({ [P + "obsidian.vaultPath"]: "/vault", [DONE]: true }, prefs) });
	assert.equal(env.prefStore[NOTICE], "pending", "migration step 13 asked for the notice");
	await env.ZB.setup.init({ reason: 7, delayMs: 0 });
	let dialog = env.dialogs[0];
	assert.ok(dialog, "the upgrade window opened");
	let doc = dialog.document;
	await waitFor(() => doc.querySelector(".zb-su-step"), "the upgrade screen");
	return { env, dialog, doc, $: id => doc.getElementById(id) };
}

test("upgrade: a configured profile with the notice pending gets the one-screen window once (not the wizard), the mapped identity preselected, the box unticked", async () => {
	// 進階 in 0.43.0 (every switch on, the two removed ones off) → ⚙️ 完整
	let { env, dialog, doc, $ } = await upgraded(ADVANCED_043);
	let F = env.ZB.features;
	assert.equal(env.dialogs.length, 1);
	assert.equal(env.ZB.setup.openMode, "upgrade");
	assert.equal(dialog.zbURL, "chrome://zotero-bridge/content/setup.xhtml");
	assert.equal(doc.querySelector(".zb-su-step").getAttribute("data-zb-step"), "upgrade");
	// Version-free: the window title and the heading
	assert.equal(doc.documentElement.getAttribute("title"), "ZotMax：選單改成研究的六個階段");
	assert.equal($("zb-su-h-upgrade").textContent, "ZotMax：選單改成研究的六個階段");
	assert.doesNotMatch(env.ZB.setup.STRINGS.upgradeTitle[1], /\d+\.\d+/);
	assert.equal(doc.querySelector(".zb-su-lead").textContent,
		"你的功能開關一個都沒有改。依你現在打開的功能，最接近的是「⚙️ 完整」。選一個身分，工具列選單只排出這個身分常用的指令，其他放在「更多…」；快速指令照樣找得到全部。");
	// One screen: no step list, no 上一步, no second button
	assert.equal(doc.querySelector(".zb-su-head").hidden, true);
	assert.equal($("zb-su-back").hidden, true);
	assert.equal($("zb-su-alt").hidden, true);
	assert.equal($("zb-su-skip").textContent, "維持現在的樣子");
	assert.equal($("zb-su-next").textContent, "套用");
	assert.equal($("zb-su-identity-complete").checked, true);
	assert.equal($("zb-su-upgrade-switches").checked, false);
	assert.equal(doc.querySelector('label[for="zb-su-upgrade-switches"]').textContent, "同時把功能開關換成這個身分的預設");
	assert.equal($("zb-su-upgrade-diff").hidden, true, "no lines while unticked");
	assert.equal($("zb-su-upgrade-removed"), null, "the removed features were never the user's");
	assert.ok(env.debug.some(t => /setup wizard skip.*; upgrade notice/.test(t)));
	// Ticked: the lines, or 「開關已經跟這個身分一樣。」
	$("zb-su-upgrade-switches").click();
	assert.equal($("zb-su-upgrade-diff").hidden, false);
	assert.equal($("zb-su-upgrade-diff").textContent, "開關已經跟這個身分一樣。");
	choose(doc, "zb-su-identity-clinical");
	let off = F.identityDiff("clinical").off;
	assert.equal($("zb-su-upgrade-diff").textContent, `會關掉：${off.map(id => F.get(id).label).join("、")}（筆記和資料都保留，之後可以再打開）`);
	$("zb-su-upgrade-switches").click();
	assert.equal($("zb-su-upgrade-diff").hidden, true);
	// 維持現在的樣子: only the notice
	let before = Object.assign({}, env.prefStore);
	$("zb-su-skip").click();
	await waitFor(() => dialog.closed, "the window to close");
	let changed = Object.keys(Object.assign({}, before, env.prefStore)).filter(k => before[k] !== env.prefStore[k]);
	assert.deepEqual(changed, [NOTICE]);
	assert.equal(env.prefStore[NOTICE], "done");
	assert.equal(env.prefStore[IDENTITY], "complete");
	// Once: the next startup check opens nothing
	await env.ZB.setup.init({ reason: 1, delayMs: 0 });
	assert.equal(env.dialogs.length, 1);
	assert.deepEqual(env.errors, []);
});

test("upgrade: 套用 without the box changes only features.identity; with it the switches too; the saved line shows in Zotero's corner", async () => {
	// 0.43.0 on 研究生引導 at its defaults → 🎓
	let { env, dialog, doc, $ } = await upgraded({ [P + "features.version"]: 12 });
	let F = env.ZB.features;
	assert.equal($("zb-su-identity-graduate").checked, true);
	assert.match(doc.querySelector(".zb-su-lead").textContent, /最接近的是「🎓 研究生論文」/);
	let switches = F.snapshot();
	let before = Object.assign({}, env.prefStore);
	choose(doc, "zb-su-identity-clinical");
	$("zb-su-next").click();
	await waitFor(() => dialog.closed, "the window to close after 套用");
	let changed = Object.keys(Object.assign({}, before, env.prefStore)).filter(k => before[k] !== env.prefStore[k]).sort();
	assert.deepEqual(changed, [IDENTITY, NOTICE].sort());
	assert.equal(env.prefStore[IDENTITY], "clinical");
	assert.equal(env.prefStore[NOTICE], "done");
	assert.deepEqual(F.snapshot(), switches, "no switch changed");
	assert.ok(env.descriptions.includes("已選「🩺 臨床 EBP 報告」。之後在 設定 → ZotMax → 功能 隨時換。"));
	assert.equal(env.ZB.setup.isOpen, false);

	// With the box: the identity's switches
	let second = await upgraded({ [P + "features.version"]: 12 });
	assert.equal(second.env.ZB.features.matchesIdentity("clinical"), false);
	choose(second.doc, "zb-su-identity-clinical");
	second.$("zb-su-upgrade-switches").click();
	assert.match(second.$("zb-su-upgrade-diff").textContent, /會關掉：/);
	second.$("zb-su-next").click();
	await waitFor(() => second.dialog.closed, "the window to close after 套用");
	assert.ok(second.env.ZB.features.matchesIdentity("clinical"));
	assert.equal(second.env.prefStore[IDENTITY], "clinical");
	assert.equal(second.env.prefStore[NOTICE], "done");
	assert.equal(second.env.prefStore[DONE], true);
	assert.deepEqual([...env.errors, ...second.env.errors], []);
});

test("upgrade: Esc and the window's close button answer only the notice; shutdown writes nothing, so it shows again next time", async () => {
	for (let how of ["escape", "unload"]) {
		let { env, dialog, doc } = await upgraded();
		let before = Object.assign({}, env.prefStore);
		if (how === "escape") doc.dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
		else dialog.dispatchEvent(new dialog.Event("unload"));
		let changed = Object.keys(Object.assign({}, before, env.prefStore)).filter(k => before[k] !== env.prefStore[k]);
		assert.deepEqual(changed, [NOTICE], how);
		assert.equal(env.prefStore[NOTICE], "done", how);
		assert.equal(env.ZB.setup.isOpen, false, how);
		assert.deepEqual(env.errors, [], how);
	}
	// Zotero quitting while it is open
	let { env, dialog } = await upgraded();
	let before = JSON.stringify(env.prefStore);
	await vm.runInContext("shutdown()", env.context);
	assert.equal(dialog.closed, true);
	assert.equal(JSON.stringify(env.prefStore), before);
	assert.equal(env.prefStore[NOTICE], "pending");
	dialog.dispatchEvent(new dialog.Event("unload"));
	assert.equal(env.prefStore[NOTICE], "pending", "a late unload touches nothing");
	assert.deepEqual(env.errors, []);
	// Zotero quitting closes its windows itself, before the add-on's shutdown(): that unload is not the
	// user's answer either (the upgrade window shows again; the wizard is not marked done)
	let quit = await upgraded();
	quit.env.context.Services.startup = { shuttingDown: true };
	quit.dialog.dispatchEvent(new quit.dialog.Event("unload"));
	assert.equal(quit.env.ZB.setup.isOpen, false);
	assert.equal(quit.env.prefStore[NOTICE], "pending");
	let wizard = await setup();
	let w = await openWizard(wizard);
	wizard.context.Services.startup = { shuttingDown: true };
	w.dialog.dispatchEvent(new w.dialog.Event("unload"));
	assert.equal(wizard.ZB.setup.isOpen, false);
	assert.equal(wizard.prefStore[DONE], undefined);
	// Not quitting: the close button still answers
	wizard.context.Services.startup = { shuttingDown: false };
	w = await openWizard(wizard);
	w.dialog.dispatchEvent(new w.dialog.Event("unload"));
	assert.equal(wizard.prefStore[DONE], true);
	assert.deepEqual([...quit.env.errors, ...wizard.errors], []);
});

test("upgrade: 「已經移除」 only when the user had turned one of the two removed features on", async () => {
	const V12 = { [P + "features.version"]: 12 };
	for (let [prefs, shown] of [
		[{ ...V12, [P + "feature.conceptsAI"]: true }, true],
		[{ ...V12, [P + "feature.geminiExport"]: true }, true],
		[{ ...V12, [P + "feature.conceptsAI"]: false, [P + "feature.geminiExport"]: false }, false],
		[V12, false],
		// Used before the switches existed: 0.43.0's step 1 turned everything on, these two included
		[{}, true],
	]) {
		let { env, $ } = await upgraded(prefs);
		let line = $("zb-su-upgrade-removed");
		assert.equal(!!line, shown, JSON.stringify(prefs));
		if (shown) assert.match(line.textContent, /^「概念卡片 AI 綜整」和「匯出給 Gemini Notebook」已經移除：之前產生的概念綜整和匯出的資料夾都還在。/);
		env.ZB.setup.close();
		assert.deepEqual(env.errors, []);
	}
});

test("upgrade: a profile that gets the full wizard never gets the upgrade window (the notice is answered when the wizard opens)", async () => {
	// Upgraded from 0.43.0 but never set anything up: decide() says open
	let env = await setup({ prefs: { [P + "features.version"]: 12 } });
	assert.equal(env.prefStore[NOTICE], "pending");
	await env.ZB.setup.init({ reason: 7, delayMs: 0 });
	assert.equal(env.dialogs.length, 1);
	let doc = env.dialogs[0].document;
	await waitFor(() => doc.querySelector(".zb-su-step"), "the wizard");
	assert.equal(doc.querySelector(".zb-su-step").getAttribute("data-zb-step"), "identity");
	assert.equal(env.ZB.setup.openMode, "wizard");
	assert.equal(env.prefStore[NOTICE], "done", "answered when the wizard opens");
	env.ZB.setup.close();
	assert.equal(env.prefStore[DONE], true);
	// Next startup: neither window
	await env.ZB.setup.init({ reason: 1, delayMs: 0 });
	assert.equal(env.dialogs.length, 1);
	// A fresh install has no notice at all
	let fresh = await setup();
	assert.equal(fresh.prefStore[NOTICE], undefined);
	assert.deepEqual([...env.errors, ...fresh.errors], []);
});

// ---------- where it is offered ----------

test("設定精靈… is in the catalog (never switched off), the toolbar menu before 設定…, 快速指令's 設定 group and the settings pane", async () => {
	let env = await setup();
	let C = env.ZB.commands;
	let cmd = C.get("setup-wizard");
	assert.equal(cmd, C.SETUP);
	assert.deepEqual([...cmd.features], []);
	assert.equal(cmd.needs, null);
	assert.equal(cmd.label, "設定精靈…");
	assert.equal(ftlText(ftl("zh-TW"), cmd.l10n), cmd.label);
	assert.equal(ftlText(ftl("en-US"), cmd.l10n), "Setup Wizard…");
	// Every wizard string in both locales, zh-TW identical to the module's text
	for (let [name, [id, text]] of Object.entries(env.ZB.setup.STRINGS)) {
		assert.equal(ftlText(ftl("zh-TW"), id), text, `zh-TW ${name}`);
		assert.ok(ftlText(ftl("en-US"), id), `en-US ${name}`);
	}
	// Toolbar menu: … 設定精靈…, 設定… last
	let popup = env.win.document.getElementById("zotero-bridge-tb-popup");
	let last = popup.lastElementChild;
	assert.equal(last.getAttribute("data-zb-entry"), "settings");
	assert.equal(last.previousElementSibling.getAttribute("data-zb-entry"), "setup-wizard");
	assert.equal(last.previousElementSibling.getAttribute("data-l10n-id"), "zotero-bridge-cmd-setup-wizard");
	last.previousElementSibling.dispatchEvent(new env.win.Event("command"));
	await waitFor(() => env.dialogs.length === 1, "the wizard from the toolbar");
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
	await waitFor(() => env.dialogs.filter(d => d.zbURL.endsWith("setup.xhtml")).length === 2, "the wizard from 快速指令");
	await waitFor(() => env.ZB.setup.isOpen, "open");
	env.ZB.setup.close();
	// The settings pane: 「開啟設定精靈」 at the top of 功能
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

test("shutdown: the wizard window closes, nothing is marked, late callbacks touch nothing", async () => {
	let env = await setup();
	let { dialog, view, doc } = await openWizard(env);
	await view.go("notes");
	let wizard = env.ZB.setup;
	await vm.runInContext("shutdown()", env.context);
	assert.equal(dialog.closed, true);
	assert.equal(wizard.isOpen, false);
	assert.equal(env.prefStore[DONE], undefined, "Zotero quitting is not the user closing it");
	assert.equal(env.context.ZB, undefined);
	// Events after shutdown are ignored
	dialog.dispatchEvent(new dialog.Event("unload"));
	choose(doc, "zb-su-notes-obsidian");
	doc.dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
	assert.equal(env.prefStore[DONE], undefined);
	assert.equal(await wizard.open(env.win), null, "a stale reference opens nothing");
	// A pending automatic opening is cancelled
	let late = makeEnv();
	await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} }, 5)`, late.context);
	await vm.runInContext("shutdown()", late.context);
	await tick(1800);
	assert.equal(late.dialogs.length, 0);
	assert.deepEqual([...env.errors, ...late.errors], []);
});

// ---------- the language ----------

const LANGUAGE = P + "language";
const SWITCHED = P + "language.switched";
const LANGUAGE_NOTICE = P + "language.notice";
const HAN = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;
const ADDON_ENABLE = 3;

const titleOf = doc => doc.documentElement.getAttribute("title");

/** What the window says, without the 中文 button. */
function said(doc) {
	let root = doc.getElementById("zb-setup").cloneNode(true);
	root.querySelector("#zb-su-languages").remove();
	let attrs = [...root.querySelectorAll("*")].flatMap(el => ["aria-label", "placeholder", "title"].map(a => el.getAttribute(a) || ""));
	return `${titleOf(doc)} ${root.textContent} ${attrs.join(" ")}`;
}

test("language: every wizard message has a one-line English text, and Notion's errors are notion.js's words", async () => {
	let env = await setup();
	let S = env.ZB.setup;
	let zh = ftl("zh-TW");
	let en = ftl("en-US");
	let all = Object.entries(S.STRINGS).concat(env.ZB.features.FEATURES.map(f => [`feature_${f.id}`, [f.l10n.name, f.label]]));
	let args = text => [...text.matchAll(/\{([^}]*)\}/g)].map(m => m[1]).sort();
	for (let [name, [id, text]] of all) {
		let one = lang => (new RegExp(`^${id} = (.+)\\n(?! )`, "m").exec(lang) || [])[1];
		assert.equal(one(zh), text, `${name}: zh-TW`);
		assert.ok(one(en), `${name}: no single-line English text`);
		assert.deepEqual(args(one(en)), args(text), `${name}: the same arguments`);
		assert.ok(args(text).every(a => /^ \$\w+ $/.test(a)), `${name}: only { $name } arguments`);
	}
	for (let [reason, words] of Object.entries(env.ZB.notion.ERROR_WORDS)) {
		assert.equal(S.STRINGS[`notionError_${reason}`][1], words, reason);
	}
});

test("language: which ZotMax starts — a new profile as Zotero's language, a used one stays Chinese, a choice wins", async () => {
	let root = await builtRoot();
	let started = async (opts) => {
		let env = await setup(Object.assign({ root }, opts));
		return { env, language: env.ZB.languages.language, menu: env.ZB.setup.STRINGS.title[1] };
	};
	// makeEnv sets one pref (the flat layout), so a "new" profile has it taken out
	let fresh = async (locale) => {
		let env = makeEnv({ root, locale });
		delete env.prefStore[P + "obsidian.structure"];
		await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(`file://${root}/`)} })`, env.context);
		return { env, language: env.context.ZB.languages.language, menu: env.context.ZB.setup.STRINGS.title[1] };
	};
	let zh = await fresh("zh-TW");
	assert.deepEqual([zh.language, zh.menu], ["zh-TW", "ZotMax 設定精靈"]);
	assert.equal(zh.env.prefStore[LANGUAGE], undefined);
	let en = await fresh("de");
	assert.deepEqual([en.language, en.menu], ["en-US", "ZotMax Setup"]);
	assert.equal(en.env.prefStore[LANGUAGE], "en-US", "kept, because the profile counts as used from now on");
	assert.equal(en.env.defaults[P + "status.tagPrefix"], "Status/");
	assert.ok(Object.values(en.env.defaults).every(v => !HAN.test(String(v)) || /博碩士|華藝|國圖/.test(v)), "English defaults");
	let used = await started({ locale: "en-US" });
	assert.equal(used.language, "zh-TW", "an existing user keeps what they had");
	assert.equal(used.env.prefStore[LANGUAGE], undefined);
	assert.equal((await started({ locale: "zh-TW", prefs: { [LANGUAGE]: "en-US" } })).language, "en-US");
	assert.equal((await started({ locale: "en-US", prefs: { [LANGUAGE]: "zh-TW" } })).language, "zh-TW");
});

test("language: the wizard in English, every step without Chinese", async () => {
	let env = await setup({ root: await builtRoot(), locale: "en-US", prefs: { [LANGUAGE]: "en-US" } });
	let { view, doc } = await openWizard(env);
	let $ = id => doc.getElementById(id);
	assert.equal(view.language(), "en-US");
	assert.equal(titleOf(doc), "ZotMax Setup");
	assert.equal(doc.getElementById("zb-setup").getAttribute("lang"), "en-US");
	assert.equal($("zb-su-language-en-US").getAttribute("aria-pressed"), "true");
	assert.equal($("zb-su-count").textContent, "Step 1 of 5");
	assert.equal($("zb-su-next").textContent, "Start using ZotMax");
	choose(doc, "zb-su-identity-clinical");
	assert.match($("zb-su-identity-diff").textContent, /Turns off: [^、]+, [^、]+ \(notes and data are kept/);
	for (let step of env.ZB.setup.STEPS) {
		await view.go(step);
		await view.view().ready;
		assert.doesNotMatch(said(doc), HAN, `${step} in English`);
		assert.doesNotMatch(said(doc), /\{ ?\$|undefined/, step);
	}
	// Notion's errors too
	let api = fakeNotion(() => [SHARED_PAGE]);
	env.context.fetch = api.fetch;
	await view.go("notes");
	choose(doc, "zb-su-notes-notion");
	type(doc, "zb-su-notion-token", NOTION_TOKEN);
	type(doc, "zb-su-notion-database", NOTION_DB);
	$("zb-su-notion-test").click();
	await waitFor(() => /^❌/.test($("zb-su-notion-result").textContent), "the failed test");
	assert.match($("zb-su-notion-result").textContent, /^❌ Default: This Notion database was not found/);
	assert.doesNotMatch($("zb-su-notion-result").textContent, HAN);
	await waitFor(() => !view.busy(), "the test to finish");
	env.ZB.setup.close();
	assert.deepEqual(env.errors, []);
});

test("language: 中文／English starts ZotMax again in it, on the same step with what was typed; nothing else is saved", async () => {
	let root = await builtRoot();
	let env = await setup({ root, locale: "zh-TW" });
	Object.assign(env.files, { "/vault": "directory", "/vault/.obsidian": "directory" });
	let { view, doc } = await openWizard(env);
	choose(doc, "zb-su-identity-complete");
	await view.skip();
	choose(doc, "zb-su-notes-both");
	type(doc, "zb-su-vault", "/vault");
	type(doc, "zb-su-notion-token", NOTION_TOKEN);
	let before = Object.assign({}, env.prefStore);
	doc.getElementById("zb-su-language-en-US").click();
	await waitFor(() => env.reloads.length, "the add-on to start again");
	assert.deepEqual(env.reloads, [PLUGIN_ID]);
	assert.deepEqual(env.asked, [], "the first time, there is nothing to ask");
	assert.deepEqual(env.prefStore, Object.assign(before, { [LANGUAGE]: "en-US", [SWITCHED]: true }));
	assert.deepEqual(stored(env, "notionToken"), []);
	let resume = env.Zotero.ZoteroBridgeResume;
	assert.equal(typeof resume, "string");

	let next = makeEnv({ root, locale: "zh-TW", prefs: env.prefStore, files: env.files });
	next.Zotero.ZoteroBridgeResume = resume;
	next.Zotero.uiReadyPromise = Promise.resolve();
	await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(`file://${root}/`)} }, ${ADDON_ENABLE})`, next.context);
	await waitFor(() => next.dialogs.length && next.dialogs[0].document.getElementById("zb-su-vault"), "the wizard again");
	let again = next.dialogs[0].document;
	let $ = id => again.getElementById(id);
	assert.equal(next.Zotero.ZoteroBridgeResume, undefined, "used once");
	assert.equal(titleOf(again), "ZotMax Setup");
	assert.equal($("zb-su-count").textContent, "Step 2 of 5");
	assert.equal($("zb-su-notes-both").checked, true);
	assert.equal(again.querySelector('[data-zb-box="obsidian"]').hidden, false);
	assert.equal(again.querySelector('[data-zb-box="folder"]').hidden, true);
	assert.equal($("zb-su-vault").value, "/vault");
	assert.equal($("zb-su-notion-token").value, NOTION_TOKEN);
	assert.equal(again.activeElement, $("zb-su-language-en-US"), "the focus stays on the switch");
	assert.deepEqual(prefsHolding(next, "/vault"), [], "nothing saved by switching");
	next.context.ZB.setup.close();
	assert.deepEqual(next.errors, []);
});

test("language: with the wizard finished before, ZotMax asks first; Cancel changes nothing", async () => {
	let env = await setup({ locale: "zh-TW", prefs: { [DONE]: true } });
	let { view } = await openWizard(env);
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

test("classroom shortcut rejects plain folders, then runs Obsidian-only without an AI key", async () => {
	let env = await setup({ files: { "/plain": "directory", "/V": "directory", "/V/.obsidian": "directory" } });
	env.selection.items = [new env.MockItem("journalArticle", { title: "Sample" })];
	let runs = [], view, choices = [null, "/plain", "/V"];
	env.ZB.main.run = async (items, action) => { runs.push(JSON.parse(JSON.stringify(action))); return { ok: 1 }; };
	env.ZB.main.literatureNote = async () => ({ relPath: "Paper.md" });
	env.ZB.main.noteLinks = async () => ({ obsidian: "obsidian://open?vault=V", notion: "old" });
	let dialog = await env.ZB.setup.open(env.win, {
		deps: { pickFolder: async () => choices.shift() },
		onOpen: (w, v) => { view = v; },
	});
	let doc = dialog.document;
	let quick = doc.getElementById("zb-su-quick");
	quick.click();
	await waitFor(() => !quick.disabled, "picker cancelled");
	quick.click();
	await waitFor(() => !quick.disabled, "picker wrong folder");
	assert.match(view.status(), /\.obsidian/);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], undefined);
	quick.click();
	await waitFor(() => view.step() === "try" && !doc.getElementById("zb-su-try-run").disabled, "ready");
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], "/V");
	doc.getElementById("zb-su-try-run").click();
	await waitFor(() => doc.getElementById("zb-su-try-open-obsidian"), "result");
	assert.equal(doc.getElementById("zb-su-try-open-notion"), null);
	assert.deepEqual(runs, [{ targets: ["obsidian"], ai: "reuse" }]);
	assert.equal(env.prefStore[P + "llm.provider"], undefined);
	env.ZB.setup.close();
	assert.deepEqual(env.errors, []);
});
