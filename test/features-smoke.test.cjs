// Feature switches through the real plugin in a mocked Zotero: the one-time migration at startup,
// menus hidden live through onShowing, the item pane rows, background work and network calls of
// switched-off features, and the settings pane's 功能 section built from the real preferences.xhtml.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const ROOT_URI = "file://" + ROOT + "/";
const P = "extensions.zotero-bridge.";

// The parts of Zotero, Gecko and the plugin scope these paths touch (copied from dashboard-smoke), with
// pref observers that fire like Zotero's, and timers collected instead of run
function makeEnv({ prefs, fetch }) {
	let items = new Map();
	let nextID = 100;
	let menus = [];
	let panes = [];
	let progressLines = [];
	let descriptions = [];
	let errors = [];
	let timers = [];

	class MockItem {
		constructor(type, fields = {}) {
			this.id = nextID++;
			this.key = fields.key || `KEY${this.id}`;
			this.itemType = type;
			this.libraryID = 1;
			this.deleted = false;
			this.parentID = null;
			this.fields = fields;
			this.tags = (fields.tags || []).slice();
			this.children = [];
			this.noteHTML = "";
			this.dateAdded = fields.dateAdded || "2024-05-01 08:00:00";
			items.set(this.id, this);
		}
		get parentItem() { return this.parentID ? items.get(this.parentID) : undefined; }
		isRegularItem() { return !["note", "attachment", "annotation"].includes(this.itemType); }
		isNote() { return this.itemType === "note"; }
		getField(f) { return this.fields[f] || ""; }
		getCreatorsJSON() { return this.fields.creators || []; }
		getTags() { return this.tags.map(tag => ({ tag })); }
		addTag(t) { this.tags.push(t); return true; }
		removeTag(t) { this.tags = this.tags.filter(x => x !== t); return true; }
		getCollections() { return []; }
		getAttachments() { return []; }
		getNotes() { return this.children.filter(id => items.get(id).itemType === "note"); }
		getNote() { return this.noteHTML; }
		setNote(h) { this.noteHTML = h; }
		getItemTypeIconName() { return this.itemType; }
		async saveTx() { return this.id; }
	}

	// The suites below were written for the flat vault layout; vault-layout-smoke covers the organized one
	let prefStore = Object.assign({ "extensions.zotero-bridge.obsidian.structure": "flat" }, prefs);
	let observers = new Map();
	let observerCount = () => [...observers.values()].reduce((n, list) => n + list.length, 0);
	let Zotero = {
		Prefs: {
			get: k => prefStore[k],
			set: (k, v) => {
				prefStore[k] = v;
				for (let o of observers.get(k) || []) o.fn();
			},
			clear: (k) => {
				delete prefStore[k];
				for (let o of observers.get(k) || []) o.fn();
			},
			registerObserver: (name, fn) => {
				let o = { fn, symbol: Symbol(name) };
				observers.set(name, [...(observers.get(name) || []), o]);
				return o.symbol;
			},
			unregisterObserver: (symbol) => {
				for (let [name, list] of observers) observers.set(name, list.filter(o => o.symbol !== symbol));
			},
		},
		MenuManager: { registerMenu: (o) => { menus.push(o); return o.menuID; }, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: (o) => { panes.push(o); return o.paneID; }, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [],
		getMainWindow: () => ({}),
		getActiveZoteroPane: () => ({ getSelectedCollections: () => [] }),
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			exists: id => items.has(id),
			getByLibraryAndKey: () => false,
			getAll: async () => [],
		},
		Libraries: { get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: { get: ids => (Array.isArray(ids) ? [] : null), getByParent: () => [] },
		Tags: { getID: () => false },
		Styles: { get: () => null },
		ProgressWindow: class {
			constructor() {
				this.ItemProgress = class {
					constructor(icon, text) { this.text = text; progressLines.push(this); }
					setText(t) { this.text = t; }
					setProgress(p) { this.progress = p; }
					setError() { this.error = true; }
				};
			}
			changeHeadline() {}
			addDescription(t) { descriptions.push(t); }
			show() {}
			startCloseTimer() {}
		},
		logError: (e) => { errors.push(e); },
		debug: () => {},
	};
	Zotero.Item = MockItem;

	let IOUtils = {
		exists: async p => fs.existsSync(p),
		readUTF8: async p => fsp.readFile(p, "utf8"),
		writeUTF8: async (p, t) => fsp.writeFile(p, t, "utf8"),
		makeDirectory: async p => fsp.mkdir(p, { recursive: true }),
		read: async (p, opts = {}) => {
			let buf = await fsp.readFile(p);
			return new Uint8Array(opts.maxBytes == null ? buf : buf.subarray(0, opts.maxBytes));
		},
		getChildren: async p => (await fsp.readdir(p)).map(name => path.join(p, name)),
		stat: async (p) => {
			let st = await fsp.stat(p);
			return { type: st.isDirectory() ? "directory" : "regular", size: st.size };
		},
		move: async (from, to) => fsp.rename(from, to),
	};
	let PathUtils = { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) };
	let logins = [];
	let context = vm.createContext({
		Zotero, IOUtils, PathUtils, fetch, console, TextDecoder, TextEncoder,
		Components: {
			Constructor: function () {
				return function (origin, formActionOrigin, httpRealm, username, password) {
					Object.assign(this, { origin, httpRealm, username, password });
				};
			},
			interfaces: { nsILoginInfo: {} },
		},
		DOMParser: new JSDOM("").window.DOMParser,
		// Long timers (PubMed checks, AI batch polling, auto-sync) are collected, short ones run
		setTimeout: (fn, ms) => {
			if (ms >= 1000) {
				timers.push({ fn, ms, cleared: false });
				return timers.length;
			}
			return setTimeout(fn, ms);
		},
		clearTimeout: (id) => {
			if (typeof id === "number" && timers[id - 1]) timers[id - 1].cleared = true;
			else clearTimeout(id);
		},
		Services: {
			scriptloader: {
				loadSubScript: (url) => {
					let file = url.replace("file://", "");
					vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
				},
			},
			prompt: { confirm: () => true },
			logins: {
				searchLoginsAsync: async m => logins.filter(l => Object.entries(m).every(([k, v]) => l[k] === v)),
				addLoginAsync: async (l) => { logins.push(l); return l; },
				modifyLoginAsync: async (old, l) => { logins[logins.indexOf(old)] = l; },
				removeLoginAsync: async (old) => { logins.splice(logins.indexOf(old), 1); },
			},
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return { context, Zotero, MockItem, items, menus, panes, progressLines, descriptions, errors, prefStore, timers, observerCount };
}

// Every network request is recorded and fails: a switched-off feature must make none
async function setup(prefs = {}) {
	let requests = [];
	let fetch = async (url) => {
		requests.push(String(url));
		throw new Error(`unexpected request ${url}`);
	};
	let env = makeEnv({ fetch, prefs });
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	return Object.assign(env, { requests, ZB: env.context.ZB });
}

/** The registered menu entry with this l10n ID (first match, any depth). */
function visible(menu, context = {}) {
	let v = null;
	menu.onShowing({}, Object.assign({ items: [], collectionTreeRows: [], setVisible: (x) => { v = x; }, setL10nArgs() {}, setEnabled() {} }, context));
	return v;
}

/** The 「ZotMax ▸」 submenu of the item or collection menu (commands.js, menus.js). */
function zbMenu(env, menuID) {
	return env.menus.find(o => o.menuID === menuID).menus[0];
}

/**
 * Where a catalog command shows right now: the toolbar button and 快速指令 (the catalog), and the
 * item and collection submenus it belongs to. Returns one boolean per surface.
 */
function shownOn(env, id, context) {
	let C = env.ZB.commands;
	let cmd = C.get(id);
	let out = { toolbar: C.isVisible(cmd) };
	for (let [surface, menuID] of [["item", "zotero-bridge-item"], ["collection", "zotero-bridge-collection"]]) {
		if (!cmd.menus.includes(surface)) continue;
		let entry = zbMenu(env, menuID).menus.find(m => m.l10nID === cmd.l10n);
		assert.ok(entry, `${id} in ${menuID}`);
		out[surface] = visible(entry, context);
	}
	return out;
}

function allShown(env, id, context) {
	return Object.values(shownOn(env, id, context)).every(Boolean);
}

function noneShown(env, id, context) {
	return Object.values(shownOn(env, id, context)).every(v => !v);
}

// Off in 🎓 研究生論文 (the optional ones), on in ⚙️ 完整: command → its switch
const GATED_IN_GUIDED = {
	"review-draft": "reviewDraft",
	"pubmed-watch": "pubmedWatch",
	"classify": "autoClassify",
	"explain-stats": "statsExplainer",
	"planet-map": "planetMap",
};

// On in both (0.44.0: the topic bot, citation chasing, the progress report and the comparison table are on in 🎓 too)
const ON_IN_GUIDED = ["sync", "sync-no-ai", "regenerate", "quick-search", "search-item", "dedup", "prisma", "dashboard", "concepts", "bibliography",
	"export-collection", "appraisal-summary", "status", "screen", "zh-meta", "synthesis", "chase-items", "chase-included", "chase-import",
	"topic-bot-setup", "topic-bot-run", "topic-bot-import", "progress-report"];

test("a fresh profile starts as 🎓 研究生論文: the optional commands hide everywhere, and come back with ⚙️ 完整 without a restart", async () => {
	let env = await setup();
	let F = env.ZB.features;
	assert.equal(env.prefStore[P + "features.version"], F.MIGRATION_VERSION, "the migrations ran once at startup");
	assert.equal(F.identity(), "graduate");
	assert.ok(F.matchesIdentity("graduate"));
	// Nothing written but the marker: the first-run wizard asks; no upgrade notice
	assert.deepEqual(Object.keys(env.prefStore).filter(k => k.startsWith(P) && k !== P + "obsidian.structure").sort(), [P + "features.version"]);
	// The topic bot is on but has no bots: no network at startup
	assert.deepEqual(env.requests, []);
	assert.equal(env.timers.filter(t => !t.cleared && t.ms >= 60000 && /topicBot|pubmed/i.test(String(t.fn))).length, 0);
	let registered = env.menus.map(o => o.menuID);
	let paper = new env.MockItem("journalArticle", { title: "A" });
	let ctx = { items: [paper], collectionTreeRows: [{ isCollection: () => true, ref: {} }] };
	for (let [id, feature] of Object.entries(GATED_IN_GUIDED)) assert.ok(noneShown(env, id, ctx), `${id} (${feature}) in guided`);
	for (let id of ON_IN_GUIDED) assert.ok(allShown(env, id, ctx), `${id} in guided`);
	// The item submenu shows; the collection submenu needs a selected collection
	let itemMenu = zbMenu(env, "zotero-bridge-item");
	let collMenu = zbMenu(env, "zotero-bridge-collection");
	assert.equal(visible(itemMenu, ctx), true);
	assert.equal(visible(collMenu), false);
	assert.equal(visible(collMenu, ctx), true);

	F.applyIdentity("complete");
	for (let id of Object.keys(GATED_IN_GUIDED)) assert.ok(allShown(env, id, ctx), `${id} in advanced`);
	for (let id of ON_IN_GUIDED) assert.ok(allShown(env, id, ctx), `${id} in advanced`);

	// Everything the item submenu offers switched off: the submenu itself hides
	F.applyIdentity("graduate");
	for (let id of ["sync", "zhMeta", "searchLinks", "citationChase", "screening", "pico", "synthesis"]) F.setEnabled(id, false);
	assert.equal(visible(itemMenu, ctx), false);
	assert.ok(noneShown(env, "regenerate", ctx), "AI notes need the sync");
	assert.ok(noneShown(env, "appraisal-coach", ctx), "and the coach needs AI notes");
	F.setEnabled("reviewDraft", true);
	assert.equal(visible(itemMenu, ctx), true);
	// The collection submenu still has 評讀總表, GRADE, 參考文獻, 缺口論證卡, 主題搜尋機器人…
	assert.equal(visible(collMenu, ctx), true);
	for (let id of ["appraisalForm", "bibliography", "reviewDraft", "grade", "dashboard", "topicBot", "searchLog"]) {
		assert.equal(visible(collMenu, ctx), true, `before ${id}`);
		F.setEnabled(id, false);
	}
	// …and 檢索驗證 (on in 🎓) last
	assert.equal(visible(collMenu, ctx), true);
	F.setEnabled("searchValidation", false);
	assert.equal(visible(collMenu, ctx), false);
	// Registration never changed
	assert.deepEqual(env.menus.map(o => o.menuID), registered);
	assert.deepEqual(env.errors, []);
});

test("an install used before the switches keeps everything: migrated to 進階 for the new switches, once", async () => {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-features-"));
	let env = await setup({ [P + "obsidian.vaultPath"]: vault, [P + "llm.batchAPI"]: true });
	let F = env.ZB.features;
	assert.deepEqual(JSON.parse(JSON.stringify(F.identityDiff("complete"))), { on: ["evidenceNotes"], off: [] }, "every switch as in ⚙️ but the one that came with 1.4.0");
	for (let id of Object.keys(GATED_IN_GUIDED)) assert.ok(allShown(env, id, { items: [new env.MockItem("journalArticle")], collectionTreeRows: [{ isCollection: () => true, ref: {} }] }), id);
	// The user goes back to 研究生引導; the next start keeps it
	F.applyIdentity("graduate");
	let next = await setup(env.prefStore);
	assert.equal(next.ZB.features.identity(), "graduate");
	assert.ok(next.ZB.features.matchesIdentity("graduate"));
});

test("switched-off features do no background work and make no network calls", async () => {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-features-"));
	let env = await setup({
		[P + "obsidian.vaultPath"]: vault,
		[P + "obsidian.folder"]: "Zotero",
		[P + "features.version"]: 1,
		[P + "export.autoUpdate"]: true,
		[P + "pubmedWatch.autoCheck"]: true,
		[P + "pubmedWatch.watches"]: JSON.stringify([{ id: "w1", name: "falls", query: "falls", enabled: true }]),
		[P + "pubmedWatch.email"]: "nurse@example.com",
	});
	let { ZB } = env;
	let F = ZB.features;
	// Migrated before (version 1, 研究生引導): 0.44.0 keeps every switch as it was, under 🎓
	assert.equal(F.identity(), "graduate");
	// (what applying 🎓 would change)
	assert.deepEqual(JSON.parse(JSON.stringify(F.identityDiff("graduate"))), {
		on: ["citationChase", "topicBot", "aiBatch", "appraisalCoach", "evidenceNotes", "progressReport", "synthesis"],
		off: ["autoClassify", "planetMap", "weeklyQuests"],
	});
	assert.equal(env.prefStore[P + F.NOTICE_PREF], "pending", "the one-time upgrade notice is asked for");
	// PubMed automatic checks: no timer while the feature is off…
	assert.equal(ZB.pubmedWatch.timerActive, false);
	assert.equal(await ZB.pubmedWatch.runAll({ auto: true }), null);
	// …and turning it on starts one without a restart (pref observer); off stops it
	F.setEnabled("pubmedWatch", true);
	assert.equal(ZB.pubmedWatch.timerActive, true);
	F.setEnabled("pubmedWatch", false);
	assert.equal(ZB.pubmedWatch.timerActive, false);

	// Writing features reached anyway (an old shortcut): a message, no AI call
	let a = new env.MockItem("journalArticle", { title: "A" });
	let b = new env.MockItem("journalArticle", { title: "B" });
	await ZB.main.runSynthesis([a, b], { label: "x" });
	await ZB.reviewDraft.run([a, b], { label: "x" }, {});
	await ZB.progressReport.run();
	await ZB.citationChase.chaseItems([a]);
	await ZB.pubmedWatch.runAll();
	assert.equal(env.descriptions.length, 5);
	for (let text of env.descriptions.slice(0, 4)) {
		assert.match(text, /目前關閉。要使用的話：設定 → ZotMax → 功能 → 進階：逐項開關，把它打開（或選 ⚙️ 完整）。$/);
	}
	// A folded feature names the row it sits under
	assert.equal(env.descriptions[4], "「PubMed 新文獻追蹤」目前關閉。要使用的話：設定 → ZotMax → 功能 → 進階：逐項開關 →「主題搜尋機器人」底下，把它打開。");

	// After a manual sync: the dashboard, concept cards and references.json are skipped when off
	F.setEnabled("dashboard", false);
	F.setEnabled("concepts", false);
	F.setEnabled("bibliography", false);
	F.setEnabled("searchLinks", false);
	await ZB.main.run([a], { targets: ["obsidian"], ai: "none" });
	let files = await fsp.readdir(path.join(vault, "Zotero"));
	assert.ok(files.some(f => f.endsWith(".md")), "the note itself is written");
	assert.ok(!files.includes("研究儀表板.md"), files.join(", "));
	assert.ok(!files.includes("references.json"), files.join(", "));
	assert.ok(!files.includes("概念"), files.join(", "));
	let note = fs.readFileSync(path.join(vault, "Zotero", files.find(f => f.endsWith(".md") && f !== "研究儀表板.md")), "utf8");
	assert.doesNotMatch(note, /延伸搜尋/, "no search callout with the search links off");

	// With the sync off nothing is written or sent, and auto-sync has nothing to do
	F.setEnabled("sync", false);
	let before = env.descriptions.length;
	await ZB.main.run([b], { targets: ["obsidian", "notion"], ai: "missing" });
	assert.match(env.descriptions[before], /「同步到 Obsidian／Notion」目前關閉/);
	assert.equal((await fsp.readdir(path.join(vault, "Zotero"))).filter(f => f.endsWith(".md")).length, 1);
	await ZB.main.run([b], { targets: ["obsidian"], ai: "none", silent: true });
	assert.equal(env.descriptions.length, before + 1, "silent runs stay silent");
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});

test("item pane: rows and actions follow the switches; the note stays readable", async () => {
	let env = await setup({ [P + "features.version"]: 1 });
	let { ZB } = env;
	let F = ZB.features;
	let item = new env.MockItem("journalArticle", { title: "Falls", DOI: "10.1/x" });
	let note = new env.MockItem("note");
	note.parentID = item.id;
	note.tags = ["zotero-bridge-ai"];
	note.noteHTML = "<h1>🤖 AI 文獻筆記</h1><p><em>由 m 於 2026-10-01T00:00:00Z 產生（ZotMax）</em></p><h2>一句話摘要</h2><p>衛教降低跌倒。</p>";
	item.children.push(note.id);
	let doc = new JSDOM("<div id=b></div>").window.document;
	let body = doc.getElementById("b");
	let summary = null;
	let render = (it = item) => env.panes[0].onRender({ doc, body, item: it, setSectionSummary: (s) => { summary = s; } });

	let sub = id => body.querySelector(`[data-zb-sub="${id}"]`);
	// The 動作 part: catalog commands run on this item, switched-off ones hidden; 快速指令… always last
	let commands = () => [...sub("actions").querySelectorAll("button[data-zb-command]")].map(b => b.dataset.zbCommand);
	let keyPointCommands = () => [...sub("keyPoints").querySelectorAll("button[data-zb-command]")].map(b => b.dataset.zbCommand);

	render();
	assert.ok(sub("status").querySelector("section[data-zb-pane=tools]"), "tool rows grouped under 狀態");
	assert.ok(body.querySelector("[data-zb-appraisal]"));
	assert.match(sub("status").textContent, /閱讀狀態：/);
	assert.match(sub("keyPoints").textContent, /衛教降低跌倒。/);
	// 研究生引導: 引文追蹤 is off
	assert.deepEqual(commands(), ["sync", "sync-no-ai", "regenerate", "classify", "search-item", "palette"]);
	assert.ok(sub("search"), "延伸搜尋 with the search links");

	F.setEnabled("appraisalForm", false);
	F.setEnabled("status", false);
	F.setEnabled("searchLinks", false);
	F.setEnabled("screening", false);
	F.setEnabled("aiNotes", false);
	render();
	assert.equal(body.querySelector("[data-zb-appraisal]"), null);
	assert.equal(body.querySelector("section[data-zb-pane=tools]"), null, "no empty tools block");
	assert.equal(sub("status").hidden, true, "狀態 has nothing to show");
	assert.equal(sub("search"), null);
	assert.doesNotMatch(body.textContent, /閱讀狀態：/);
	assert.match(sub("keyPoints").textContent, /衛教降低跌倒。/, "an existing AI note is still shown");
	assert.deepEqual(commands(), ["sync", "sync-no-ai", "classify", "palette"]);

	let fresh = new env.MockItem("journalArticle", { title: "New" });
	render(fresh);
	assert.equal(summary, "AI 筆記已關閉");
	assert.match(sub("keyPoints").textContent, /AI 文獻筆記目前關閉/);
	assert.ok(sub("keyPoints").querySelector("[data-zb-action=open-features]"), "a way to the switch");
	assert.deepEqual(keyPointCommands(), []);
	assert.deepEqual(commands(), ["sync", "sync-no-ai", "classify", "palette"]);
	F.setEnabled("sync", false);
	render(fresh);
	assert.deepEqual(commands(), ["classify", "palette"]);
	F.setEnabled("sync", true);
	F.setEnabled("aiNotes", true);
	render(fresh);
	assert.equal(summary, "尚未產生");
	assert.match(sub("keyPoints").textContent, /這篇還沒有 AI 文獻筆記。/);
	assert.deepEqual(keyPointCommands(), ["sync"], "「產生 AI 筆記」 is the catalog's 同步");
	assert.equal(sub("keyPoints").querySelector("button[data-zb-command]").textContent, "產生 AI 筆記");
	// Nothing to regenerate yet
	assert.deepEqual(commands(), ["sync", "sync-no-ai", "classify", "palette"]);
	assert.deepEqual(env.errors, []);
});

// ---------- settings pane ----------

const XUL_NS = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";

/** The real preferences.xhtml, wrapped the way Zotero parses a plugin pane (XUL default namespace). */
function paneDOM() {
	let xhtml = fs.readFileSync(path.join(ROOT, "content", "preferences.xhtml"), "utf8");
	return new JSDOM(`<box xmlns="${XUL_NS}" xmlns:html="http://www.w3.org/1999/xhtml">${xhtml}</box>`, { contentType: "application/xml" });
}

/** prepare(window) runs before init(): Zotero's settings search field, scroll and highlight stubs. */
function openPane(env, prepare) {
	let { window } = paneDOM();
	let paneScope = vm.createContext({ Zotero: env.Zotero, window, document: window.document, Event: window.Event, setTimeout, clearTimeout });
	vm.runInContext(fs.readFileSync(path.join(ROOT, "content", "preferences.js"), "utf8"), paneScope);
	if (prepare) prepare(window);
	window.ZoteroBridgePrefs.init();
	return window;
}

// What choosing 🩺 臨床 EBP 報告 turns off on a fresh (🎓) profile: design §1.2, G on and C off
const CLINICAL_OFF = ["topicWizard", "searchValidation", "citationChase", "topicBot", "evidenceNotes", "grade", "draftCheck", "progressReport", "advisorMeeting",
	"synthesis", "gapCards", "dashboard", "concepts"];

test("settings pane: identity cards, the diff line, 復原, and every switch under 進階 by stage with folded ones nested", async () => {
	let env = await setup();
	let F = env.ZB.features;
	let pluginObservers = env.observerCount();
	let window = openPane(env);
	let doc = window.document;
	let $ = sel => doc.querySelector(sel);
	let hidden = sel => $(sel).hasAttribute("hidden");
	let current = () => $(".zb-identity-current");
	let offLine = () => $(".zb-identity-off");
	let advanced = $("#zb-features-advanced");
	let stageLines = () => [...doc.querySelectorAll(".zb-identity-stages > li")]
		.map(li => [li.querySelector(".zb-identity-stage").textContent, li.querySelector(".zb-identity-list").textContent]);
	// (arrays built from the plugin's realm, copied into this one for deepEqual)
	let expectedLines = name => [...F.GROUPS].filter(g => g.id !== "base")
		.map(g => [g.label, F.FEATURES.filter(f => f.group === g.id && !f.folded && f.identities[name]).map(f => f.label).join("、")])
		.filter(([, list]) => list);

	// Three identity cards in a labelled radio group: 🎓 (預設) checked on a fresh profile
	let group = $(".zb-identities");
	assert.equal(group.getAttribute("role"), "radiogroup");
	assert.equal(group.getAttribute("aria-label"), "身分");
	assert.equal(group.getAttribute("data-l10n-id"), "zotero-bridge-identity-group");
	let radios = [...group.querySelectorAll("input[type=radio]")];
	assert.deepEqual(radios.map(r => r.value), ["graduate", "clinical", "complete"]);
	assert.ok(radios.every(r => r.name === "zb-identity"));
	for (let name of F.IDENTITY_ORDER) {
		let card = $(`label.zb-identity[for="zb-identity-${name}"]`);
		let i = F.IDENTITIES[name];
		assert.equal(card.querySelector(".zb-identity-name").textContent, `${i.icon} ${i.label}`);
		assert.equal(card.querySelector(".zb-identity-name").getAttribute("data-l10n-id"), `zotero-bridge-identity-${name}`);
		assert.equal($(`#zb-identity-${name}-desc`).textContent, i.desc);
		assert.equal($(`#zb-identity-${name}-desc`).getAttribute("data-l10n-id"), `zotero-bridge-identity-${name}-desc`);
		assert.equal($(`#zb-identity-${name}`).getAttribute("aria-describedby"), `zb-identity-${name}-desc`);
		assert.equal(!!card.querySelector(".zb-tag-default"), name === "graduate", name);
	}
	assert.equal($(".zb-tag-default").textContent, "預設");
	assert.deepEqual(radios.map(r => r.checked), [true, false, false]);
	assert.equal(current().textContent, "目前：🎓 研究生論文");
	assert.equal(current().getAttribute("data-l10n-id"), "zotero-bridge-identity-current");
	assert.deepEqual(JSON.parse(current().getAttribute("data-l10n-args")), { identity: "graduate" });
	assert.equal(current().closest("[role=status]").classList.length, 0);
	assert.ok(hidden(".zb-undo"));
	assert.ok(hidden(".zb-identity-reset"));
	assert.ok(hidden(".zb-identity-off"));

	// 這個身分打開的功能: one line per stage, the host features 🎓 turns on
	assert.equal(hidden(".zb-identity-summary"), false);
	assert.equal($("#zb-identity-summary-title").textContent, "這個身分打開的功能");
	assert.deepEqual(stageLines(), expectedLines("graduate"));
	assert.deepEqual(stageLines()[0], ["1 研究問題", "研究主題精靈、PICO 問題卡與 PICO 表"]);
	assert.doesNotMatch($(".zb-identity-stages").textContent, /檢索日誌|群島地圖|文獻自動分類/, "folded and switched-off features are not listed");

	// 進階：逐項開關 (39 項): closed for 🎓, a <summary> first, every switch inside
	assert.equal(advanced.localName, "details");
	assert.ok(advanced.classList.contains("zb-more"));
	assert.equal(advanced.open, false);
	let summary = advanced.firstElementChild;
	assert.equal(summary.localName, "summary");
	assert.equal(summary.textContent, `進階：逐項開關（${F.FEATURES.length} 項）`);
	assert.equal(summary.getAttribute("data-l10n-id"), "zotero-bridge-features-advanced");
	assert.deepEqual(JSON.parse(summary.getAttribute("data-l10n-args")), { count: 39 });
	let switches = [...doc.querySelectorAll("#zb-features input[type=checkbox]")];
	assert.equal(switches.length, 39);
	assert.ok(switches.every(s => advanced.contains(s)));
	// By stage (six, then 介面)
	assert.deepEqual([...advanced.querySelectorAll(".zb-feature-group h3")].map(h => h.textContent), [...F.GROUPS.map(g => g.label)]);
	assert.deepEqual([...F.GROUPS.map(g => g.label)], ["1 研究問題", "2 檢索", "3 每日新文獻", "4 篩選", "5 閱讀與評讀", "6 寫作", "介面"]);
	for (let f of F.FEATURES) {
		let input = $(`#zb-feature-${f.id}`);
		let label = $(`label[for="zb-feature-${f.id}"]`);
		assert.equal(label.textContent, f.label);
		assert.equal(label.getAttribute("data-l10n-id"), f.l10n.name);
		assert.equal($(`#zb-feature-${f.id}-desc`).textContent, f.desc);
		assert.match(input.getAttribute("aria-describedby"), new RegExp(`zb-feature-${f.id}-desc`));
		let row = input.closest(".zb-feature");
		assert.equal(row.getAttribute("data-feature"), f.id);
		assert.equal(row.closest(".zb-feature-group").getAttribute("aria-labelledby"), `zb-feature-group-${f.group}`, f.id);
		assert.equal(!!row.querySelector(".zb-tag-ai"), !!f.usesAI, f.id);
		assert.equal(!!row.querySelector(".zb-tag-network"), !!f.usesNetwork, f.id);
		assert.equal(!!row.querySelector(".zb-tag-optional"), f.optional, f.id);
		assert.equal(input.checked, f.identities.graduate, f.id);
		// A folded feature sits right under its host, indented, in a group named by the host
		assert.equal(row.classList.contains("zb-feature-sub"), !!f.folded, f.id);
		if (f.folded) {
			let box = row.parentNode;
			assert.ok(box.classList.contains("zb-feature-subs"), f.id);
			assert.equal(box.getAttribute("role"), "group");
			assert.equal(box.getAttribute("aria-labelledby"), `zb-feature-${f.folded}-name`);
			assert.equal(box.previousElementSibling, $(`.zb-feature[data-feature="${f.folded}"]`), f.id);
		}
	}
	assert.equal(advanced.querySelectorAll(".zb-feature:not(.zb-feature-sub)").length, 26, "26 rows, 13 options under them");
	assert.deepEqual([...advanced.querySelectorAll(".zb-feature-sub")].map(r => r.getAttribute("data-feature")),
		[...F.FEATURES.filter(f => !f.folded).flatMap(f => [...F.foldedUnder(f.id).map(s => s.id)])]);
	assert.deepEqual([...advanced.querySelectorAll('.zb-feature[data-feature="sync"] + .zb-feature-subs .zb-feature')].map(r => r.getAttribute("data-feature")),
		["status", "annotationImages", "fullTextMarkdown"]);
	assert.deepEqual([...doc.querySelectorAll(".zb-tag-optional")].map(t => t.closest(".zb-feature").getAttribute("data-feature")),
		["autoClassify", "classifyAI", "aiHighlights", "statsExplainer", "reviewDraft", "planetMap", "weeklyQuests"]);
	assert.ok([...doc.querySelectorAll(".zb-tag-optional")].every(t => t.textContent === "選用" && t.getAttribute("data-l10n-id") === "zotero-bridge-feature-tag-optional"));

	// Sections of switched-off features are folded away
	let sectionHidden = feature => doc.querySelector(`[data-zb-feature="${feature}"]`).hasAttribute("hidden");
	assert.equal(sectionHidden("autoClassify"), true);
	assert.equal(sectionHidden("pubmedWatch"), true);
	assert.equal(sectionHidden("pubmedWatch searchLinks"), false, "NCBI settings serve the search links too");
	assert.equal(sectionHidden("statsExplainer"), true);
	assert.equal(sectionHidden("citationChase"), false, "on in 🎓 since 0.44.0");
	assert.equal(sectionHidden("aiBatch"), false);
	assert.equal(sectionHidden("synthesis"), false);
	assert.equal(sectionHidden("screening"), false);
	let headings = [...doc.getElementsByTagNameNS(HTML_NS, "h2")];
	let visibleHeadings = () => headings.filter(h => !h.closest("[hidden]")).length;
	let guidedHeadings = visibleHeadings();
	let allHeadings = headings.length;
	assert.ok(guidedHeadings <= allHeadings - 2, `${guidedHeadings} of ${allHeadings}`);
	// Expert options (and 進階) start folded
	let more = [...doc.getElementsByTagNameNS(HTML_NS, "details")];
	assert.ok(more.length >= 5);
	assert.ok(more.every(d => !d.hasAttribute("open") && d.firstElementChild.localName === "summary"));

	// 🩺: the identity and its switches at once; what went off is listed, 復原 offered
	let graduateValues = F.snapshot();
	$("#zb-identity-clinical").click();
	assert.equal(F.identity(), "clinical");
	assert.equal(env.prefStore[P + "features.identity"], "clinical");
	assert.deepEqual(F.snapshot(), F.identityValues("clinical"));
	assert.deepEqual([...F.FEATURES.filter(f => graduateValues[f.id] !== F.rawValue(f.id)).map(f => f.id)], CLINICAL_OFF, "exactly the §1.2 differences, all off");
	assert.deepEqual(switches.map(s => s.checked), [...F.FEATURES.map(f => f.identities.clinical)]);
	assert.deepEqual(radios.map(r => r.checked), [false, true, false]);
	assert.equal(current().textContent, "已切換到「🩺 臨床 EBP 報告」。");
	assert.equal(current().getAttribute("data-l10n-id"), "zotero-bridge-identity-applied");
	assert.deepEqual(JSON.parse(current().getAttribute("data-l10n-args")), { identity: "clinical" });
	let offList = CLINICAL_OFF.map(id => F.get(id).label).join("、");
	assert.equal(offLine().textContent, `關掉了：${offList}（筆記和資料都保留，隨時能再打開）。`);
	assert.equal(offLine().getAttribute("data-l10n-id"), "zotero-bridge-identity-applied-off");
	assert.deepEqual(JSON.parse(offLine().getAttribute("data-l10n-args")), { list: offList });
	assert.equal(hidden(".zb-identity-off"), false);
	assert.equal(hidden(".zb-undo"), false);
	assert.equal($(".zb-undo").textContent, "復原");
	assert.ok(hidden(".zb-identity-reset"));
	assert.equal(advanced.open, false, "進階 stays closed for 🩺");
	assert.deepEqual(stageLines(), expectedLines("clinical"));
	assert.deepEqual(stageLines().at(-1), ["6 寫作", "參考文獻檔、中文 APA"]);
	assert.equal(sectionHidden("citationChase"), true);
	assert.ok(visibleHeadings() < guidedHeadings);

	// 復原: the identity and every switch as they were; focus stays in the group
	$(".zb-undo").click();
	assert.equal(F.identity(), "graduate");
	assert.deepEqual(F.snapshot(), graduateValues);
	assert.deepEqual(radios.map(r => r.checked), [true, false, false]);
	assert.equal(current().textContent, "目前：🎓 研究生論文");
	assert.ok(hidden(".zb-undo"));
	assert.ok(hidden(".zb-identity-off"));
	assert.equal(doc.activeElement, $("#zb-identity-graduate"), "focus back in the identity group");
	assert.deepEqual(stageLines(), expectedLines("graduate"));

	// A switch by hand: the identity stays, the line says how the switches differ, and offers the way back
	$("#zb-feature-autoClassify").click();
	assert.equal(env.prefStore[P + "feature.autoClassify"], true);
	assert.equal(F.identity(), "graduate");
	assert.equal($("#zb-identity-graduate").checked, true);
	assert.equal(current().textContent, "目前：🎓 研究生論文（另外打開 1 項、關掉 0 項）");
	assert.equal(current().getAttribute("data-l10n-id"), "zotero-bridge-identity-current-diff");
	assert.deepEqual(JSON.parse(current().getAttribute("data-l10n-args")), { identity: "graduate", on: 1, off: 0 });
	assert.equal(hidden(".zb-identity-reset"), false);
	assert.equal($(".zb-identity-reset").textContent, "回到這個身分的預設");
	assert.equal($(".zb-identity-reset").getAttribute("data-l10n-id"), "zotero-bridge-identity-reset");
	assert.equal(sectionHidden("autoClassify"), false);
	$("#zb-feature-searchLog").click();
	assert.equal(current().textContent, "目前：🎓 研究生論文（另外打開 1 項、關掉 1 項）");
	// 回到這個身分的預設: its switches, with 復原
	$(".zb-identity-reset").click();
	assert.ok(F.matchesIdentity("graduate"));
	assert.equal(current().textContent, "已切換到「🎓 研究生論文」。");
	assert.equal(offLine().textContent, "關掉了：文獻自動分類（筆記和資料都保留，隨時能再打開）。");
	assert.equal(hidden(".zb-undo"), false);
	assert.ok(hidden(".zb-identity-reset"));
	assert.equal(doc.activeElement, $("#zb-identity-graduate"));
	$(".zb-undo").click();
	assert.equal(F.rawValue("autoClassify"), true);
	assert.equal(F.rawValue("searchLog"), false);
	assert.equal(current().textContent, "目前：🎓 研究生論文（另外打開 1 項、關掉 1 項）");

	// A switch changed elsewhere (another window, the setup wizard) shows up through the pref observers
	env.Zotero.Prefs.set(P + "feature.autoClassify", false);
	env.Zotero.Prefs.set(P + "feature.searchLog", true);
	assert.equal($("#zb-feature-autoClassify").checked, false);
	assert.equal(current().textContent, "目前：🎓 研究生論文");
	assert.ok(hidden(".zb-identity-reset"));

	// ⚙️ 完整: everything on, 進階 opens, no summary; a manual change ends the chance to undo
	$("#zb-identity-complete").click();
	assert.ok(switches.every(s => s.checked));
	assert.equal(env.prefStore[P + "dashboard.planet"], true, "reused prefs are written too");
	assert.equal(current().textContent, "已切換到「⚙️ 完整」。");
	assert.ok(hidden(".zb-identity-off"), "nothing went off");
	assert.equal(advanced.open, true, "進階 opens for ⚙️");
	assert.ok(hidden(".zb-identity-summary"));
	assert.equal(visibleHeadings(), allHeadings);
	$("#zb-feature-reviewDraft").click();
	assert.ok(hidden(".zb-undo"));
	assert.equal(current().textContent, "目前：⚙️ 完整（另外打開 0 項、關掉 1 項）");
	// The user's own toggle stands until the identity changes
	advanced.open = false;
	$("#zb-feature-reviewDraft").click();
	assert.equal(advanced.open, false);
	assert.equal(current().textContent, "目前：⚙️ 完整");
	// The identity changed elsewhere (the setup wizard): the cards, the line and 進階 follow
	env.Zotero.Prefs.set(P + "features.identity", "graduate");
	assert.deepEqual(radios.map(r => r.checked), [true, false, false]);
	assert.equal(current().textContent, `目前：🎓 研究生論文（另外打開 ${F.identityDiff("graduate").off.length} 項、關掉 0 項）`);
	assert.equal(advanced.open, false);
	assert.equal(hidden(".zb-identity-summary"), false);
	advanced.open = true;
	env.Zotero.Prefs.set(P + "features.identity", "clinical");
	assert.equal(advanced.open, false, "closed again for 🩺");
	env.Zotero.Prefs.set(P + "features.identity", "complete");
	assert.equal(advanced.open, true);
	$("#zb-identity-graduate").click();
	assert.ok(F.matchesIdentity("graduate"));
	assert.equal(advanced.open, false);

	// Requirements: with the sync off, AI notes (and the batch API) can't work; the switch says why
	$("#zb-feature-sync").click();
	let ai = $("#zb-feature-aiNotes");
	assert.equal(ai.disabled, true);
	assert.equal(ai.checked, true, "its own setting is kept");
	assert.equal($("#zb-feature-aiNotes-req").textContent, "要先打開「同步到 Obsidian／Notion」才會生效。");
	assert.equal($("#zb-feature-aiNotes-req").getAttribute("data-l10n-id"), "zotero-bridge-feature-requires");
	assert.equal(JSON.parse($("#zb-feature-aiNotes-req").getAttribute("data-l10n-args")).req, "sync");
	assert.equal(hidden("#zb-feature-aiNotes-req"), false);
	// A folded option follows the same rule (全文筆記 needs the sync)
	assert.equal($("#zb-feature-fullTextMarkdown").disabled, true);
	assert.equal(hidden("#zb-feature-fullTextMarkdown-req"), false);
	assert.equal(sectionHidden("sync"), true);
	$("#zb-feature-sync").click();
	assert.equal(ai.disabled, false);
	assert.ok(hidden("#zb-feature-aiNotes-req"));

	// Every pref binding of the old pane is still there (minus the switches that moved to 功能)
	for (let pref of ["llm.provider", "obsidian.vaultPath", "notion.database", "autoSync", "status.tagPrefix", "apaZh.style", "export.autoUpdate",
		"concepts.autoUpdate", "searchLinks.proxyPrefix", "pubmedWatch.email", "pubmedWatch.autoCheck", "citationChase.email", "screening.reasons",
		"llm.batchThreshold", "llm.synthesisPrompt", "usage.prices", "dashboard.autoUpdate", "images.sendToAI"]) {
		assert.ok(doc.querySelector(`[preference="${P}${pref}"]`), pref);
	}
	// 群島地圖, 每週任務 (the dashboard options) and the concept cards (同義詞表) have a checkbox where their options are, too
	let alsoInPlace = ["planetMap", "weeklyQuests", "concepts"];
	for (let f of F.FEATURES.filter(x => !alsoInPlace.includes(x.id))) {
		assert.equal(doc.querySelector(`[preference="${P}${f.pref}"]`), null, `${f.pref}: only the 功能 switch binds it`);
	}
	for (let id of alsoInPlace) assert.equal(doc.querySelectorAll(`[preference="${P}${F.get(id).pref}"]`).length, 1, id);
	// No Gemini Notebook folder picker left
	assert.equal(window.ZoteroBridgePrefs.pickGeminiFolder, undefined);

	// Observers: the pane's own (provider, usage, search sources, the notes place, one per switch, the identity,
	// the pending section) go with the pane root's unload
	assert.equal(env.observerCount() - pluginObservers, 11 + F.FEATURES.length);
	doc.getElementById("zotero-bridge-prefs").dispatchEvent(new window.Event("unload"));
	assert.equal(env.observerCount(), pluginObservers);
	env.Zotero.Prefs.set(P + "feature.synthesis", true);
	env.Zotero.Prefs.set(P + "features.identity", "clinical");
	assert.deepEqual(env.errors, []);
});

test("settings pane: cards chosen one after another (arrow keys choose each card they reach) undo to where the user started", async () => {
	let env = await setup();
	let F = env.ZB.features;
	let window = openPane(env);
	let doc = window.document;
	let $ = sel => doc.querySelector(sel);
	let start = F.snapshot();
	// ↓ from 🎓 to 🩺, ↓ again to ⚙️: Gecko checks each radio and fires "change" on each
	for (let name of ["clinical", "complete"]) {
		let radio = $(`#zb-identity-${name}`);
		radio.checked = true;
		radio.dispatchEvent(new window.Event("change"));
	}
	assert.equal(F.identity(), "complete");
	assert.ok(F.matchesIdentity("complete"));
	// Nothing went off since 🎓 (🩺's offs came back on with ⚙️)
	assert.equal($(".zb-identity-off").hasAttribute("hidden"), true);
	assert.equal($(".zb-undo").hasAttribute("hidden"), false);
	$(".zb-undo").click();
	assert.equal(F.identity(), "graduate", "back to 🎓, not to 🩺 passed on the way");
	assert.deepEqual(F.snapshot(), start);
	assert.equal($("#zb-identity-graduate").checked, true);
	assert.equal($(".zb-identity-current").textContent, "目前：🎓 研究生論文");
	// A manual change in between starts afresh: 復原 then goes back to the state after that change
	$("#zb-identity-clinical").click();
	$("#zb-feature-pico").click();
	let afterManual = F.snapshot();
	$("#zb-identity-complete").click();
	$(".zb-undo").click();
	assert.equal(F.identity(), "clinical");
	assert.deepEqual(F.snapshot(), afterManual);
	doc.getElementById("zotero-bridge-prefs").dispatchEvent(new window.Event("unload"));
	assert.deepEqual(env.errors, []);
});

test("0.44.0: the removed features' prefs (true) boot cleanly; 同義詞表 shows with the concept cards off; no Gemini section", async () => {
	let env = await setup({
		[P + "features.version"]: 12,
		[P + "obsidian.vaultPath"]: "/vault",
		[P + "feature.conceptsAI"]: true,
		[P + "feature.geminiExport"]: true,
		[P + "geminiExport.folder"]: "/tmp/gemini",
		[P + "concepts.aiPrompt"]: "x",
	});
	let F = env.ZB.features;
	assert.equal(env.prefStore[P + "features.version"], F.MIGRATION_VERSION);
	assert.equal(env.ZB.geminiExport, undefined);
	for (let gone of ["conceptsAI", "geminiExport"]) assert.throws(() => F.get(gone), /Unknown feature/);
	// Left as they were: nothing reads them
	assert.equal(env.prefStore[P + "feature.conceptsAI"], true);
	assert.equal(env.prefStore[P + "geminiExport.folder"], "/tmp/gemini");
	assert.ok(!env.menus.some(o => JSON.stringify(o.menus, (k, v) => (typeof v === "function" ? undefined : v)).match(/gemini|concepts-ai/)));
	F.setEnabled("concepts", false);
	let window = openPane(env);
	let doc = window.document;
	assert.equal(doc.querySelector('[data-zb-section="geminiNotebook"]'), null);
	assert.doesNotMatch(doc.documentElement.textContent, /Gemini Notebook|概念卡片 AI 綜整/);
	let synonyms = doc.querySelector('[data-zb-section="concepts"]');
	assert.equal(synonyms.hasAttribute("hidden"), false, "同義詞表 is always there");
	assert.equal(synonyms.hasAttribute("data-zb-feature"), false);
	assert.equal(synonyms.getElementsByTagNameNS(HTML_NS, "h2")[0].textContent, "同義詞表");
	assert.ok(synonyms.querySelector(`[preference="${P}concepts.aliases"]`), "the aliases are right there");
	assert.equal(synonyms.querySelector('[data-zb-feature="concepts"]').hasAttribute("hidden"), true, "the concept-card options follow the switch");
	F.setEnabled("concepts", true);
	assert.equal(synonyms.querySelector('[data-zb-feature="concepts"]').hasAttribute("hidden"), false);
	doc.getElementById("zotero-bridge-prefs").dispatchEvent(new window.Event("unload"));
	assert.deepEqual(env.errors, []);
});

test("settings pane: 劃線顏色與意義 rows edit, reorder and reset the colour meanings; 全文筆記 shows with its switch", async () => {
	let env = await setup();
	let window = openPane(env);
	let doc = window.document;
	let rows = () => [...doc.querySelectorAll("#zb-colors > li")];
	let meanings = () => [...env.ZB.core.colorMeanings(env.prefStore[P + "annotations.colorMeanings"] || "")].map(m => `${m.color} ${m.meaning}`);
	assert.equal(rows().length, 8);
	let first = rows()[0];
	assert.equal(first.querySelector(".zb-color-name").textContent, "黃色");
	assert.equal(first.querySelector(".zb-color-name").getAttribute("data-l10n-id"), "zotero-bridge-color-name");
	assert.equal(first.querySelector("input").value, "重要發現");
	assert.equal(first.querySelector("input").getAttribute("aria-labelledby"), first.querySelector(".zb-color-name").id);
	assert.equal(first.querySelector(".zb-color-swatch").style.backgroundColor, "rgb(255, 212, 0)");
	assert.equal(first.querySelectorAll("button")[0].disabled, true, "the first row can't move up");
	assert.equal(rows()[7].querySelectorAll("button")[1].disabled, true, "the last row can't move down");

	// Rename red, then move it to the top
	let red = rows()[1].querySelector("input");
	red.value = "研究缺口";
	red.dispatchEvent(new window.Event("input"));
	assert.equal(meanings()[1], "#ff6666 研究缺口");
	rows()[1].querySelectorAll("button")[0].click();
	assert.deepEqual(meanings().slice(0, 2), ["#ff6666 研究缺口", "#ffd400 重要發現"]);
	assert.equal(rows()[0].querySelector("input").value, "研究缺口");
	assert.equal(doc.activeElement && doc.activeElement.id, "zb-color-down-0", "focus stays on the moved row (up is disabled at the top)");
	// Restore defaults
	window.ZoteroBridgePrefs.resetColorMeanings();
	assert.equal(env.prefStore[P + "annotations.colorMeanings"], "");
	assert.equal(rows()[0].querySelector("input").value, "重要發現");

	// 全文筆記: on in 研究生引導, its section follows the switch
	let section = doc.querySelector('[data-zb-feature="fullTextMarkdown"]');
	assert.equal(section.hasAttribute("hidden"), false);
	let input = doc.querySelector("#zb-feature-fullTextMarkdown");
	input.checked = false;
	input.dispatchEvent(new window.Event("change"));
	assert.equal(section.hasAttribute("hidden"), true);
	assert.ok(doc.querySelector('[data-l10n-id="zotero-bridge-notion-rename"]'), "the rename button is in the Notion section");
	await vm.runInContext("shutdown()", env.context);
});

// ---------- settings pane: workflow tabs, search and showSection ----------

const HTML_NS = "http://www.w3.org/1999/xhtml";
// The section IDs other code links to (the toolbar's command palette); "sync" is the 同步 tab itself
const SECTION_IDS = ["features", "sync", "obsidian", "notion", "routing", "autosync", "status", "apaZh", "bibliography", "concepts",
	"fulltext", "colors", "classify", "topicWizard", "searchLinks", "ncbi", "pubmedWatch", "citationChase", "topicBot", "searchLog", "searchValidation", "screening", "retraction", "pico", "ai", "usage",
	"advisor", "draftCheck", "gapCards"];
const TAB_SECTIONS = {
	features: ["features"],
	sync: ["obsidian", "notion", "routing", "autosync", "status", "apaZh", "bibliography"],
	organize: ["fulltext", "colors", "concepts", "classify"],
	search: ["topicWizard", "searchLinks", "ncbi", "pubmedWatch", "citationChase", "topicBot", "searchLog", "searchValidation"],
	appraise: ["screening", "retraction", "pico"],
	ai: ["ai", "usage", "advisor", "draftCheck", "gapCards"],
};
const tick = () => new Promise(r => setTimeout(r, 0));

/** The pane with stubs for what jsdom lacks: scrolling, CSS highlights and Zotero's settings search field. */
function openNavPane(env) {
	let scrolled = [];
	let highlights = new Map();
	let window = openPane(env, (w) => {
		w.Element.prototype.scrollIntoView = function (opts) {
			scrolled.push({ node: this, opts });
		};
		w.CSS = { highlights };
		w.Highlight = class {
			constructor(...ranges) {
				this.ranges = ranges;
			}
		};
		let field = w.document.createElementNS(HTML_NS, "input");
		field.id = "prefs-search";
		w.document.documentElement.prepend(field);
	});
	let doc = window.document;
	let $ = sel => doc.querySelector(sel);
	let section = id => $(`[data-zb-section="${id}"]`);
	let panel = tab => $(`#zb-panel-${tab}`);
	let selectedTab = () => $("[role=tab][aria-selected=true]").getAttribute("data-zb-tab");
	let selectedPanels = () => [...doc.querySelectorAll("[role=tabpanel].is-selected")].map(p => p.getAttribute("data-zb-tab"));
	let key = (target, k) => target.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
	let type = (text) => {
		let input = $("#zb-search");
		input.value = text;
		input.dispatchEvent(new window.Event("input"));
	};
	// Sections the search shows: not switched off, not filtered out, in a panel that isn't filtered out
	let found = () => [...doc.querySelectorAll("[data-zb-section]")]
		.filter(s => !s.hasAttribute("hidden") && !s.classList.contains("zb-search-miss") && !s.closest("[role=tabpanel]").classList.contains("zb-search-miss"))
		.map(s => s.getAttribute("data-zb-section"));
	return { window, doc, $, section, panel, selectedTab, selectedPanels, key, type, found, scrolled, highlights };
}

test("settings pane: every section has a known ID in exactly one workflow tab; ARIA tabs work by keyboard and the last tab is remembered", async () => {
	let env = await setup();
	let pluginObservers = env.observerCount();
	let p = openNavPane(env);
	let { doc, $ } = p;

	// Every groupbox is a section with a known, unique ID, in exactly one tab panel
	let groupboxes = [...doc.getElementsByTagNameNS(XUL_NS, "groupbox")];
	assert.equal(groupboxes.length, 28);
	let ids = groupboxes.map(g => g.getAttribute("data-zb-section"));
	assert.deepEqual([...new Set(ids)].length, ids.length, "section IDs are unique");
	for (let g of groupboxes) {
		let id = g.getAttribute("data-zb-section");
		assert.ok(SECTION_IDS.includes(id), `unknown section ID ${id}`);
		let panel = g.closest("[role=tabpanel]");
		assert.ok(panel, `${id} is in no tab`);
		assert.equal(panel.parentNode.closest("[role=tabpanel]"), null, `${id} is in nested tabs`);
		assert.ok(TAB_SECTIONS[panel.getAttribute("data-zb-tab")].includes(id), `${id} is in the ${panel.getAttribute("data-zb-tab")} tab`);
		// Keywords for both searches (ours and Zotero's own), English and Chinese
		let keywords = g.querySelector("[data-search-strings-raw]").getAttribute("data-search-strings-raw");
		assert.match(keywords, /[A-Za-z]/, id);
		assert.match(keywords, /[一-鿿]/, id);
	}
	for (let [tab, sections] of Object.entries(TAB_SECTIONS)) {
		assert.deepEqual([...p.panel(tab).querySelectorAll("[data-zb-section]")].map(s => s.getAttribute("data-zb-section")), sections, tab);
	}
	assert.deepEqual(SECTION_IDS.filter(id => !p.section(id)), ["sync"], "only the 同步 tab ID is not a section");
	assert.deepEqual(window_sections(p), ids);

	// The tablist: 功能 first, ARIA wiring, one tab in the tab order
	let tabs = [...doc.querySelectorAll("[role=tablist] [role=tab]")];
	assert.deepEqual(tabs.map(t => t.textContent), ["功能", "同步", "整理", "找文獻", "篩選與評讀", "AI"]);
	assert.equal($("[role=tablist]").getAttribute("data-l10n-id"), "zotero-bridge-prefs-tabs");
	for (let t of tabs) {
		let panel = doc.getElementById(t.getAttribute("aria-controls"));
		assert.equal(panel.getAttribute("role"), "tabpanel");
		assert.equal(panel.getAttribute("aria-labelledby"), t.id);
		assert.equal(t.getAttribute("data-l10n-id"), `zotero-bridge-prefs-tab-${t.getAttribute("data-zb-tab")}`);
	}
	assert.equal(p.selectedTab(), "features", "a fresh profile opens on 功能");
	assert.deepEqual(p.selectedPanels(), ["features"]);
	assert.deepEqual(tabs.map(t => t.getAttribute("tabindex")), ["0", "-1", "-1", "-1", "-1", "-1"]);
	// Inactive panels are hidden by a class, never [hidden]: Zotero's own settings search skips [hidden] text
	assert.ok([...doc.querySelectorAll("[role=tabpanel]")].every(panel => !panel.hasAttribute("hidden")));

	// Click, then the arrow keys (selection follows focus), Home and End
	$("#zb-tab-sync").click();
	assert.equal(p.selectedTab(), "sync");
	assert.deepEqual(p.selectedPanels(), ["sync"]);
	assert.equal(env.prefStore[P + "prefs.lastTab"], "sync");
	assert.equal(doc.activeElement, $("#zb-tab-sync"));
	p.key($("#zb-tab-sync"), "ArrowRight");
	assert.equal(p.selectedTab(), "organize");
	assert.equal(doc.activeElement, $("#zb-tab-organize"));
	assert.deepEqual(tabs.map(t => t.getAttribute("tabindex")), ["-1", "-1", "0", "-1", "-1", "-1"]);
	p.key(doc.activeElement, "ArrowLeft");
	p.key(doc.activeElement, "ArrowLeft");
	assert.equal(p.selectedTab(), "features");
	p.key(doc.activeElement, "ArrowLeft");
	assert.equal(p.selectedTab(), "ai", "← on the first tab wraps to the last");
	p.key(doc.activeElement, "Home");
	assert.equal(p.selectedTab(), "features");
	p.key(doc.activeElement, "End");
	assert.equal(p.selectedTab(), "ai");
	assert.equal(env.prefStore[P + "prefs.lastTab"], "ai");
	p.key(doc.activeElement, "a");
	assert.equal(p.selectedTab(), "ai", "other keys leave the tabs alone");
	window_unload(p);
	assert.equal(env.observerCount(), pluginObservers, "pref observers left after unload");

	// The next time the pane opens, on the tab chosen last; an unknown tab falls back to 功能
	env.Zotero.Prefs.set(P + "prefs.lastTab", "organize");
	let again = openNavPane(env);
	assert.equal(again.selectedTab(), "organize");
	assert.deepEqual(again.selectedPanels(), ["organize"]);
	window_unload(again);
	env.Zotero.Prefs.set(P + "prefs.lastTab", "gone");
	let fallback = openNavPane(env);
	assert.equal(fallback.selectedTab(), "features");
	window_unload(fallback);
	assert.equal(env.observerCount(), pluginObservers);
	assert.deepEqual(env.errors, []);
});

function window_sections(p) {
	return Array.from(p.window.ZoteroBridgePrefs.sections(), s => s.id);
}

function window_unload(p) {
	p.doc.getElementById("zotero-bridge-prefs").dispatchEvent(new p.window.Event("unload"));
}

test("settings pane: a tab whose features are all off says which and leads to 功能", async () => {
	let env = await setup();
	let F = env.ZB.features;
	let p = openNavPane(env);
	let empty = tab => p.panel(tab).querySelector(".zb-panel-empty");
	// 🎓: every tab has something (AI 文獻筆記 is on)
	for (let tab of Object.keys(TAB_SECTIONS)) assert.equal(empty(tab).hasAttribute("hidden"), true, tab);
	F.setEnabled("aiNotes", false);
	// 文獻比較表, 進度報告, 指導教授會議, 草稿綜整健檢 and 缺口論證卡 are on in 🎓 too
	assert.equal(empty("ai").hasAttribute("hidden"), true);
	for (let id of ["synthesis", "progressReport", "advisorMeeting", "draftCheck", "gapCards"]) F.setEnabled(id, false);
	let box = empty("ai");
	assert.equal(box.hasAttribute("hidden"), false);
	assert.equal(box.getAttribute("no-highlight"), "true");
	let text = box.querySelector("p");
	assert.equal(text.getAttribute("data-l10n-id"), "zotero-bridge-prefs-tab-empty");
	assert.match(text.textContent, /^這一頁的功能都關著：AI 文獻筆記、批次 API、文獻比較表、文獻探討草稿、進度報告、指導教授會議、草稿綜整健檢、缺口論證卡。/);
	assert.equal(JSON.parse(text.getAttribute("data-l10n-args")).features.split("、")[0], "AI 文獻筆記");
	p.window.ZoteroBridgePrefs.selectTab("ai");
	let go = box.querySelector("button");
	assert.equal(go.textContent, "前往「功能」");
	go.click();
	assert.equal(p.selectedTab(), "features");
	assert.equal(p.doc.activeElement, p.$("#zb-tab-features"));
	F.setEnabled("synthesis", true);
	assert.equal(box.hasAttribute("hidden"), true, "one AI feature on: the tab shows its settings again");
	window_unload(p);
	assert.deepEqual(env.errors, []);
});

test("settings pane: showSection opens a section's tab, scrolls to it, highlights and focuses it; a switched-off one leads to its switch", async () => {
	let env = await setup();
	let F = env.ZB.features;
	let p = openNavPane(env);
	let { doc, $ } = p;
	let api = p.window.ZoteroBridgePrefs;

	assert.equal(api.showSection("notion"), true);
	assert.equal(p.selectedTab(), "sync");
	assert.equal(p.scrolled.at(-1).node, p.section("notion"));
	assert.equal(p.scrolled.at(-1).opts.block, "start");
	assert.ok(p.section("notion").classList.contains("zb-flash"));
	let heading = p.section("notion").getElementsByTagNameNS(HTML_NS, "h2")[0];
	assert.equal(doc.activeElement, heading, "focus on the section's heading");
	assert.equal(heading.getAttribute("tabindex"), "-1");
	assert.equal(env.prefStore[P + "prefs.lastTab"], "sync");
	// The next one takes the highlight
	api.showSection("fulltext");
	assert.equal(p.selectedTab(), "organize");
	assert.ok(p.section("fulltext").classList.contains("zb-flash"));
	assert.ok(!p.section("notion").classList.contains("zb-flash"));
	// A tab ID opens the tab; unknown IDs do nothing
	assert.equal(api.showSection("sync"), true);
	assert.equal(p.selectedTab(), "sync");
	assert.equal(doc.activeElement, $("#zb-tab-sync"));
	assert.equal(api.showSection("nope"), false);
	assert.equal(p.selectedTab(), "sync");

	// 文獻自動分類 is off in 🎓 (選用): 功能 with 進階 opened, its switch highlighted and focused, one line on where its settings go
	let advanced = $("#zb-features-advanced");
	assert.equal(advanced.open, false, "進階 is closed in 🎓");
	assert.equal(p.section("classify").hasAttribute("hidden"), true);
	assert.equal(api.showSection("classify"), true);
	assert.equal(p.selectedTab(), "features");
	assert.equal(advanced.open, true);
	let row = $('.zb-feature[data-feature="autoClassify"]');
	let input = $("#zb-feature-autoClassify");
	assert.ok(row.classList.contains("zb-flash"));
	assert.equal(p.scrolled.at(-1).node, row);
	assert.equal(doc.activeElement, input);
	let note = $("#zb-section-notice");
	assert.ok(row.contains(note));
	assert.equal(note.querySelector("span").textContent, "「文獻自動分類」的設定在「整理」分頁，打開這個功能後才會出現。");
	assert.equal(note.querySelector("span").getAttribute("data-l10n-id"), "zotero-bridge-prefs-section-off");
	assert.deepEqual(JSON.parse(note.querySelector("span").getAttribute("data-l10n-args")), { section: "文獻自動分類", tab: "整理" });
	assert.match(input.getAttribute("aria-describedby"), /zb-section-notice/);
	let go = note.querySelector("button");
	assert.equal(go.hasAttribute("hidden"), true, "no way there until the feature is on");
	// Turning it on: the line says so and offers the way to its settings
	input.click();
	assert.equal(F.rawValue("autoClassify"), true);
	assert.equal(note.querySelector("span").textContent, "已打開。「文獻自動分類」的設定在「整理」分頁。");
	assert.equal(go.hasAttribute("hidden"), false);
	assert.equal(go.textContent, "前往設定");
	go.click();
	assert.equal(p.selectedTab(), "organize");
	assert.ok(p.section("classify").classList.contains("zb-flash"));
	assert.equal($("#zb-section-notice"), null, "the line goes once it was used");
	assert.equal(input.getAttribute("aria-describedby"), "zb-feature-autoClassify-desc zb-feature-autoClassify-req");

	// 全文筆記 is on but needs the sync: the sync switch is the one to turn on
	F.setEnabled("sync", false);
	assert.equal(p.section("fulltext").hasAttribute("hidden"), true);
	api.showSection("fulltext");
	assert.equal(doc.activeElement, $("#zb-feature-sync"));
	assert.ok($('.zb-feature[data-feature="sync"]').classList.contains("zb-flash"));
	assert.match($("#zb-section-notice span").textContent, /「全文筆記」的設定在「整理」分頁/);
	// …and a section with several features points at the first that is off
	F.setEnabled("sync", true);
	for (let id of ["aiNotes", "synthesis", "progressReport"]) F.setEnabled(id, false);
	api.showSection("usage");
	assert.equal(doc.activeElement, $("#zb-feature-aiNotes"));
	assert.equal(doc.querySelectorAll("#zb-section-notice").length, 1, "one line at a time");

	// A folded feature that is off (PubMed 新文獻追蹤, under 主題搜尋機器人): 進階 opens at its own row
	advanced.open = false;
	api.showSection("notion");
	assert.equal(api.showSection("pubmedWatch"), true);
	assert.equal(p.selectedTab(), "features");
	assert.equal(advanced.open, true);
	let sub = $('.zb-feature[data-feature="pubmedWatch"]');
	assert.ok(sub.classList.contains("zb-feature-sub"));
	assert.ok(sub.classList.contains("zb-flash"));
	assert.equal(p.scrolled.at(-1).node, sub);
	assert.equal(doc.activeElement, $("#zb-feature-pubmedWatch"));
	assert.ok(sub.contains($("#zb-section-notice")));
	assert.equal($("#zb-section-notice span").textContent, "「PubMed 新文獻追蹤」的設定在「找文獻」分頁，打開這個功能後才會出現。");
	// 「feature:<ID>」: any switch, host or folded, for an opener that knows the feature (快速指令)
	advanced.open = false;
	assert.equal(api.showSection("feature:annotationImages"), true);
	assert.equal(advanced.open, true);
	assert.equal($("#zb-section-notice"), null, "no settings line for a plain switch");
	assert.ok($('.zb-feature[data-feature="annotationImages"]').classList.contains("zb-flash"));
	assert.equal(doc.activeElement, $("#zb-feature-annotationImages"));
	// An ID the catalog doesn't know: still the 功能 tab (the opener asked about a switch), and false
	api.showSection("notion");
	assert.equal(api.showSection("feature:nope"), false);
	assert.equal(p.selectedTab(), "features");
	window_unload(p);
	assert.deepEqual(env.errors, []);
});

test("settings pane: prefs.pendingSection opens a section once the pane is on screen, then clears", async () => {
	let env = await setup();
	// Asked for before the pane loaded
	env.Zotero.Prefs.set(P + "prefs.pendingSection", "screening");
	let p = openNavPane(env);
	await tick();
	assert.equal(p.selectedTab(), "appraise");
	assert.ok(p.section("screening").classList.contains("zb-flash"));
	assert.equal(env.prefStore[P + "prefs.pendingSection"], "");
	// Asked for while the pane is open
	env.Zotero.Prefs.set(P + "prefs.pendingSection", "bibliography");
	await tick();
	assert.equal(p.selectedTab(), "sync");
	assert.equal(env.prefStore[P + "prefs.pendingSection"], "");
	// While Zotero shows another pane, ours is in a hidden container: it waits for "showing"
	let root = p.$("#zotero-bridge-prefs");
	root.parentNode.setAttribute("hidden", "true");
	env.Zotero.Prefs.set(P + "prefs.pendingSection", "ncbi");
	await tick();
	assert.equal(p.selectedTab(), "sync");
	assert.equal(env.prefStore[P + "prefs.pendingSection"], "ncbi");
	root.parentNode.removeAttribute("hidden");
	root.dispatchEvent(new p.window.Event("showing"));
	await tick();
	assert.equal(p.selectedTab(), "search");
	assert.equal(env.prefStore[P + "prefs.pendingSection"], "");
	// 快速指令's 打開設定 for a switched-off command: feature:<ID>, a folded one too, under a closed 進階
	let advanced = p.$("#zb-features-advanced");
	assert.equal(advanced.open, false);
	env.Zotero.Prefs.set(P + "prefs.pendingSection", "feature:pubmedWatch");
	await tick();
	assert.equal(p.selectedTab(), "features");
	assert.equal(advanced.open, true);
	assert.ok(p.$('.zb-feature[data-feature="pubmedWatch"]').classList.contains("zb-flash"));
	assert.equal(p.doc.activeElement, p.$("#zb-feature-pubmedWatch"));
	assert.equal(env.prefStore[P + "prefs.pendingSection"], "");
	window_unload(p);
	// After unload the observer is gone: nothing happens, nothing throws
	env.Zotero.Prefs.set(P + "prefs.pendingSection", "ai");
	await tick();
	assert.equal(env.prefStore[P + "prefs.pendingSection"], "ai");
	assert.deepEqual(env.errors, []);
});

test("settings pane: search filters every tab in Chinese and English, highlights matches, and Esc brings the tabs back", async () => {
	let env = await setup();
	let F = env.ZB.features;
	// 文獻自動分類 is optional (off in 🎓): on for this test
	F.setEnabled("autoClassify", true);
	let p = openNavPane(env);
	let { doc, $ } = p;
	let root = $("#zotero-bridge-prefs");
	let status = $("#zb-search-status");
	assert.equal(status.getAttribute("role"), "status");
	assert.equal($("#zb-search").getAttribute("type"), "search");
	assert.equal($(`[for="zb-search"]`).textContent, "找設定");
	assert.equal($(".zb-nav").getAttribute("no-highlight"), "true", "Zotero's own search skips our search box and tabs");
	assert.equal(p.selectedTab(), "features");

	// English, any case or width, finds sections in other tabs
	p.type("Notion");
	assert.ok(root.classList.contains("zb-searching"));
	let notion = p.found();
	assert.ok(notion.includes("notion") && notion.includes("fulltext") && notion.includes("features"), notion.join(", "));
	assert.ok(!notion.includes("concepts") && !notion.includes("usage"), notion.join(", "));
	assert.equal(p.panel("sync").classList.contains("zb-search-miss"), false);
	assert.equal(p.section("ncbi").classList.contains("zb-search-miss"), true);
	assert.equal(status.textContent, `找到 ${notion.length} 個設定區塊。按 Esc 回到分頁。`);
	assert.equal(status.getAttribute("data-l10n-id"), "zotero-bridge-prefs-search-found");
	// Each text match is a CSS highlight range over exactly the matched words
	let ranges = p.highlights.get("zb-search").ranges;
	assert.ok(ranges.length >= 5);
	assert.ok(ranges.every(r => r.toString().toLowerCase() === "notion"), ranges.map(r => r.toString()).join("|"));
	assert.ok(ranges.some(r => p.section("notion").contains(r.startContainer)));
	p.type("ｎｏｔｉｏｎ");
	assert.deepEqual(p.found(), notion, "full-width and lower case find the same");
	assert.equal(p.selectedTab(), "features", "searching doesn't change the tab");

	// Chinese
	p.type("分類");
	let classify = p.found();
	assert.ok(classify.includes("classify") && classify.includes("routing"), classify.join(", "));
	assert.ok(!classify.includes("autosync") && !classify.includes("usage"), classify.join(", "));
	// Several words: every one must be in the section
	p.type("PubMed email");
	assert.ok(p.found().includes("ncbi"));
	assert.ok(!p.found().includes("obsidian"));
	// A label kept in an attribute (XUL checkbox): the element is marked
	p.type("bibtex");
	assert.deepEqual(p.found(), ["features", "bibliography"]);
	let checkbox = [...p.section("bibliography").getElementsByTagNameNS(XUL_NS, "checkbox")].find(c => /BibTeX/.test(c.getAttribute("label")));
	assert.ok(checkbox.classList.contains("zb-hit"));
	// English keywords only: the section shows without a highlight
	p.type("deduplication");
	assert.deepEqual(p.found(), ["screening"]);
	// A match inside folded options opens them for the search, and Esc folds them again
	p.type("不套用代理");
	assert.deepEqual(p.found(), ["searchLinks"]);
	let details = p.section("searchLinks").getElementsByTagNameNS(HTML_NS, "details")[0];
	assert.equal(details.open, true);
	// Nothing
	p.type("zzzz");
	assert.deepEqual(p.found(), []);
	assert.equal(status.textContent, "沒有符合「zzzz」的設定。換個說法試試，例如英文名稱：Notion、PubMed、API key。");
	assert.equal(status.getAttribute("data-l10n-id"), "zotero-bridge-prefs-search-none");
	assert.equal($("#zb-search-off").hasAttribute("hidden"), true);

	// A match in a switched-off feature: named, and a button to its switch
	p.type("saved searches");
	assert.deepEqual(p.found(), []);
	let off = $("#zb-search-off");
	assert.equal(off.hasAttribute("hidden"), false);
	assert.equal(off.querySelector("span").textContent, "關著的功能裡也有：");
	assert.deepEqual([...off.querySelectorAll("button")].map(b => b.textContent), ["PubMed 新文獻追蹤"]);
	// The switch turned on elsewhere: the open search updates
	F.setEnabled("pubmedWatch", true);
	assert.deepEqual(p.found(), ["pubmedWatch"]);
	F.setEnabled("pubmedWatch", false);
	off.querySelector("button").click();
	assert.equal($("#zb-search").value, "", "following a result ends the search");
	assert.ok(!root.classList.contains("zb-searching"));
	assert.equal(p.selectedTab(), "features");
	assert.equal(doc.activeElement, $("#zb-feature-pubmedWatch"));
	assert.equal($("#zb-features-advanced").open, true, "folded under 主題搜尋機器人 in 進階, opened");
	$("#zb-features-advanced").open = false;

	// Esc: back to the tab that was open, nothing left marked
	$("#zb-tab-organize").click();
	p.type("不套用代理");
	assert.equal(details.open, true);
	p.type("bibtex");
	let esc = new p.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
	$("#zb-search").dispatchEvent(esc);
	assert.equal(esc.defaultPrevented, true);
	assert.equal($("#zb-search").value, "");
	assert.ok(!root.classList.contains("zb-searching"));
	assert.equal(p.selectedTab(), "organize");
	assert.deepEqual(p.selectedPanels(), ["organize"]);
	assert.equal(doc.querySelectorAll(".zb-search-miss, .zb-hit").length, 0);
	assert.equal(details.open, false, "options the search unfolded are folded again");
	assert.equal(p.highlights.has("zb-search"), false);
	assert.equal(status.textContent, "");
	assert.equal(status.hasAttribute("data-l10n-id"), false);
	// Esc in an empty box is left to the window
	let esc2 = new p.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
	$("#zb-search").dispatchEvent(esc2);
	assert.equal(esc2.defaultPrevented, false);
	// Clearing the box by hand is the same as Esc; the API does the same
	p.type("notion");
	p.type("");
	assert.ok(!root.classList.contains("zb-searching"));
	p.window.ZoteroBridgePrefs.search("分類");
	assert.ok(p.found().includes("classify"));
	p.window.ZoteroBridgePrefs.search("");
	assert.equal(doc.querySelectorAll(".zb-search-miss").length, 0);
	window_unload(p);
	assert.deepEqual(env.errors, []);
});

test("settings pane: 筆記資料夾 — the Obsidian / 一般資料夾 radio hides the Obsidian-only rows live; the search finds the section by its new words, not the preset ones", async () => {
	let env = await setup();
	let p = openNavPane(env);
	let { doc, $ } = p;
	let group = $("#zb-notes-app");
	let radios = [...group.getElementsByTagNameNS(XUL_NS, "radio")];
	let obsidianOnly = () => [...doc.querySelectorAll("[data-zb-notes-app]")];
	let shown = () => obsidianOnly().filter(n => !n.hasAttribute("hidden")).length;
	assert.equal(group.getAttribute("preference"), P + "notes.app");
	assert.deepEqual(radios.map(r => r.getAttribute("value")), ["obsidian", "folder"]);
	assert.ok(obsidianOnly().length >= 6, "vault name, the board rows, the .base and Canvas options");
	assert.ok(obsidianOnly().every(n => n.getAttribute("data-zb-notes-app") === "obsidian" && p.section("obsidian").contains(n)));
	assert.equal(p.section("obsidian").getElementsByTagNameNS(HTML_NS, "h2")[0].textContent, "筆記資料夾（Obsidian 或一般資料夾）");
	// A fresh profile: Obsidian (the default), no path yet, so the hint about Zotero-only notes shows
	assert.equal(radios[0].getAttribute("selected"), "true");
	assert.equal(shown(), obsidianOnly().length);
	assert.equal($("#zb-vault-empty").hasAttribute("hidden"), false);
	assert.equal($("#zb-vault-path").getAttribute("preference"), P + "obsidian.vaultPath", "the same path pref either way");

	// 一般資料夾 chosen: stored at once, the Obsidian-only rows go
	radios[1].dispatchEvent(new p.window.Event("command", { bubbles: true }));
	assert.equal(env.prefStore[P + "notes.app"], "folder");
	assert.equal(radios[1].getAttribute("selected"), "true");
	assert.equal(radios[0].hasAttribute("selected"), false);
	assert.equal(shown(), 0);
	// A path set elsewhere (the first-use question): the hint goes
	env.Zotero.Prefs.set(P + "obsidian.vaultPath", "/tmp/ZotMax 筆記");
	assert.equal($("#zb-vault-empty").hasAttribute("hidden"), true);
	// Back to Obsidian from elsewhere (the setup wizard): the pane follows
	env.Zotero.Prefs.set(P + "notes.app", "obsidian");
	assert.equal(radios[0].getAttribute("selected"), "true");
	assert.equal(shown(), obsidianOnly().length);

	// The search: 一般資料夾 and "notes folder" find the section; the preset words of 0.44.0 find nothing in 功能
	p.type("一般資料夾");
	assert.ok(p.found().includes("obsidian"), p.found().join(", "));
	p.type("notes folder");
	assert.ok(p.found().includes("obsidian"), p.found().join(", "));
	// 1.1.0: 在兩台電腦用同一個筆記資料夾 (design §4.1), even while the sub-area is hidden (no folder)
	for (let words of ["GitHub", "GitHub Desktop", "Obsidian Git", ".gitignore", "two computers", "兩台電腦", "同步筆記", "自動更新", "負責"]) {
		p.type(words);
		assert.ok(p.found().includes("obsidian"), `${words}: ${p.found().join(", ")}`);
	}
	p.type("研究專案頁");
	assert.ok(p.found().includes("features"), p.found().join(", "));
	for (let gone of ["研究生引導", "preset", "自訂模式"]) {
		p.type(gone);
		assert.ok(!p.found().includes("features"), `${gone}: ${p.found().join(", ")}`);
	}
	p.type("");
	window_unload(p);
	assert.deepEqual(env.errors, []);
});

test("settings pane: while Zotero's own settings search has text, every tab shows and ours steps aside", async () => {
	let env = await setup();
	let p = openNavPane(env);
	let { $ } = p;
	let root = $("#zotero-bridge-prefs");
	let field = $("#prefs-search");
	let removed = [];
	let remove = field.removeEventListener.bind(field);
	field.removeEventListener = (type, fn, opts) => {
		removed.push(type);
		return remove(type, fn, opts);
	};
	p.type("notion");
	// Zotero's search field fires "command" after typing
	field.value = "notion";
	field.dispatchEvent(new p.window.Event("command"));
	assert.ok(root.classList.contains("zb-global-search"));
	assert.ok(!root.classList.contains("zb-searching"), "our own search ends");
	assert.equal($("#zb-search").value, "");
	assert.equal(p.doc.querySelectorAll(".zb-search-miss").length, 0);
	// Zotero's search walks the text and skips [hidden]: text in tabs that aren't selected must not be hidden by us
	let heading = p.section("fulltext").getElementsByTagNameNS(HTML_NS, "h2")[0];
	assert.equal(heading.closest("[hidden]"), null);
	assert.equal(p.selectedTab(), "features");
	field.value = "";
	field.dispatchEvent(new p.window.Event("command"));
	assert.ok(!root.classList.contains("zb-global-search"));
	// Zotero clears the field without an event when another pane is chosen, and sends "showing" when ours comes back
	field.value = "PubMed";
	root.dispatchEvent(new p.window.Event("showing"));
	assert.ok(root.classList.contains("zb-global-search"));
	field.value = "";
	root.dispatchEvent(new p.window.Event("showing"));
	assert.ok(!root.classList.contains("zb-global-search"));
	window_unload(p);
	assert.deepEqual(removed.sort(), ["command", "input"], "the listeners on Zotero's field go with the pane");
	assert.deepEqual(env.errors, []);
});
