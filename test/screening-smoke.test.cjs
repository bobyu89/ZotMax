// Review screening through the real plugin in a mocked Zotero: decisions from the item menu and
// the item pane, duplicate tagging, and the PRISMA note + CSV + Notion page for a collection.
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
const PARENT_PAGE = "https://www.notion.so/ws/Reviews-22222222222222222222222222222222";

// The parts of Zotero, Gecko and the plugin scope that screening touches
function makeEnv({ prefs, fetch, confirm = () => true, confirmEx = () => 0 }) {
	let items = new Map();
	let nextID = 100;
	let menus = [];
	let panes = [];
	let progressLines = [];
	let descriptions = [];
	let errors = [];
	let saves = [];
	let confirms = [];
	let asked = [];
	let knownTags = new Set();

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
		addTag(t) {
			if (this.tags.includes(t)) return false;
			this.tags.push(t);
			return true;
		}
		removeTag(t) {
			let had = this.tags.includes(t);
			this.tags = this.tags.filter(x => x !== t);
			return had;
		}
		getCollections() { return []; }
		getAttachments() { return this.children.filter(id => items.get(id).itemType === "attachment"); }
		getNotes() { return this.children.filter(id => items.get(id).itemType === "note"); }
		getNote() { return this.noteHTML; }
		setNote(h) { this.noteHTML = h; }
		getItemTypeIconName() { return this.itemType; }
		async saveTx() {
			saves.push(this.id);
			for (let t of this.tags) knownTags.add(t);
			return this.id;
		}
	}

	let collections = new Map();
	// The suites below were written for the flat vault layout; vault-layout-smoke covers the organized one
	let prefStore = Object.assign({ "extensions.zotero-bridge.obsidian.structure": "flat", "extensions.zotero-bridge.obsidian.layout": "classic" }, prefs);
	let activeCollection = null;
	let Zotero = {
		Prefs: { get: k => prefStore[k], set: (k, v) => { prefStore[k] = v; }, clear: (k) => { delete prefStore[k]; } },
		MenuManager: { registerMenu: (o) => { menus.push(o); return o.menuID; }, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: (o) => { panes.push(o); return o.paneID; }, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [],
		getMainWindow: () => ({}),
		// zoteroPane.js: getSelectedCollections()
		getActiveZoteroPane: () => ({ getSelectedCollections: () => (activeCollection ? [activeCollection] : []) }),
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			exists: id => items.has(id),
			getByLibraryAndKey: (libraryID, key) => [...items.values()].find(i => i.libraryID === libraryID && i.key === key) || false,
			getAll: async () => [],
		},
		Libraries: { get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: {
			get: ids => (Array.isArray(ids) ? ids.map(id => collections.get(id)) : collections.get(ids)),
			getByParent: id => [...collections.values()].filter(c => c.parentID === id),
		},
		// tags.js: getID(name) → tagID, or false when no item has ever had the tag
		// Zotero.Tags.getID() is not here on purpose: a call while a new tag is being saved makes Zotero 10 and 11 forget it
		DB: { valueQueryAsync: async (sql, names) => (/^SELECT 1 FROM tags WHERE name IN \(\?(, \?)*\) LIMIT 1$/.test(sql) && names.some(n => knownTags.has(n)) ? 1 : false) },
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

	function addCollection(id, name, members, parentID = null) {
		let c = {
			id, key: `COLL${id}`, name, libraryID: 1, parentID,
			getChildItems: () => members.map(i => items.get(i.id)).filter(i => !i.deleted),
		};
		collections.set(id, c);
		return c;
	}

	let IOUtils = {
		exists: async p => fs.existsSync(p),
		// As Gecko's: refuses bytes that aren't UTF-8 (without dropping the BOM)
		readUTF8: async p => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await fsp.readFile(p)),
		writeUTF8: async (p, t) => fsp.writeFile(p, t, "utf8"),
		makeDirectory: async p => fsp.mkdir(p, { recursive: true }),
		remove: async p => fsp.rm(p, { force: true }),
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
		// Notion's rate limiting waits for real; keep the test fast
		setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)),
		clearTimeout,
		Services: {
			scriptloader: {
				loadSubScript: (url) => {
					let file = url.replace("file://", "");
					vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
				},
			},
			prompt: {
				confirm: (win, title, text) => { confirms.push(text); return confirm(text); },
				BUTTON_POS_0: 1, BUTTON_POS_1: 256, BUTTON_POS_2: 65536, BUTTON_TITLE_IS_STRING: 127, BUTTON_POS_0_DEFAULT: 0, BUTTON_POS_1_DEFAULT: 16777216,
				confirmEx: (win, title, text, flags, b0, b1) => {
					asked.push({ title, text, flags, buttons: [b0, b1] });
					return confirmEx(text);
				},
			},
			logins: {
				searchLoginsAsync: async m => logins.filter(l => Object.entries(m).every(([k, v]) => l[k] === v)),
				addLoginAsync: async (l) => { logins.push(l); return l; },
				modifyLoginAsync: async (old, l) => { logins[logins.indexOf(old)] = l; },
				removeLoginAsync: async (old) => { logins.splice(logins.indexOf(old), 1); },
			},
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return {
		context, MockItem, items, menus, panes, progressLines, descriptions, errors, saves, confirms, asked, prefStore, addCollection,
		setActiveCollection: (c) => { activeCollection = c; },
	};
}

// A Notion workspace with pages made of blocks: create, list, insert after a block, delete, rename
function notionMock(log) {
	let pages = new Map();
	let blockID = 0;
	let ok = json => ({ status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(json) });
	let withText = (b) => {
		let rich = b[b.type] && b[b.type].rich_text;
		if (rich) rich.forEach((r) => { r.plain_text = r.text.content; });
		return b;
	};
	let fetch = async (url, init) => {
		let p = url.replace("https://api.notion.com/v1/", "");
		let body = init.body ? JSON.parse(init.body) : undefined;
		log.push({ method: init.method, path: p, body });
		if (p === "pages" && init.method === "POST") {
			let id = `rev-${pages.size + 1}`;
			let page = { id, url: `https://www.notion.so/${id}`, parent: body.parent, title: body.properties.title.title[0].text.content, icon: body.icon, children: [] };
			pages.set(id, page);
			return ok({ id, url: page.url });
		}
		let m;
		if ((m = /^pages\/([^/]+)$/.exec(p))) {
			let page = pages.get(m[1]);
			if (!page) return { status: 404, ok: false, headers: { get: () => null }, text: async () => JSON.stringify({ code: "object_not_found", message: "gone" }) };
			if (init.method === "PATCH") page.title = body.properties.title.title[0].text.content;
			return ok({ id: page.id, url: page.url, in_trash: !!page.in_trash });
		}
		if ((m = /^blocks\/([^/]+)\/children(\?.*)?$/.exec(p))) {
			let page = pages.get(m[1]);
			if (init.method === "GET") return ok({ results: page.children, has_more: false });
			let added = body.children.map(b => withText(Object.assign({ id: `b${++blockID}` }, b)));
			let at = body.after ? page.children.findIndex(b => b.id === body.after) + 1 : page.children.length;
			page.children.splice(at, 0, ...added);
			return ok({ results: added });
		}
		if ((m = /^blocks\/([^/]+)$/.exec(p)) && init.method === "PATCH") {
			for (let page of pages.values()) {
				let block = page.children.find(b => b.id === m[1]);
				if (block) Object.assign(block, withText(Object.assign({ type: block.type }, body)));
			}
			return ok({ id: m[1] });
		}
		if ((m = /^blocks\/([^/]+)$/.exec(p)) && init.method === "DELETE") {
			for (let page of pages.values()) page.children = page.children.filter(b => b.id !== m[1]);
			return ok({ id: m[1], in_trash: true });
		}
		return { status: 404, ok: false, headers: { get: () => null }, text: async () => JSON.stringify({ message: p }) };
	};
	return { fetch, pages };
}

async function setup(opts = {}) {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-screening-"));
	let log = [];
	let notion = notionMock(log);
	let env = makeEnv({
		fetch: notion.fetch,
		confirm: opts.confirm,
		confirmEx: opts.confirmEx,
		prefs: Object.assign({
			"extensions.zotero-bridge.obsidian.vaultPath": vault,
			"extensions.zotero-bridge.obsidian.folder": "Zotero",
			"extensions.zotero-bridge.notion.token": "ntn_test",
			"extensions.zotero-bridge.screening.notionParent": PARENT_PAGE,
		}, opts.prefs),
	});
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	return Object.assign(env, { vault, log, notion });
}

function paper(env, n, fields = {}) {
	return new env.MockItem("journalArticle", Object.assign({
		key: `PAPER${String(n).padStart(3, "0")}`,
		title: `Study ${n} of fall prevention in hospitals`,
		year: "2024",
		creators: [{ firstName: "Mei", lastName: `Author${n}`, creatorType: "author" }],
		libraryCatalog: "PubMed",
	}, fields));
}

// The AI note as main.js stores it: heading, byline, the note, then the structured-data block
function addAINote(env, item, study) {
	let ZB = env.context.ZB;
	let note = new env.MockItem("note", { tags: ["zotero-bridge-ai"] });
	note.parentID = item.id;
	item.children.push(note.id);
	note.setNote(`<h1>🤖 AI 文獻筆記</h1>\n<p><em>由 test-model 於 2026-10-01T00:00:00Z 產生（ZotMax）</em></p>\n`
		+ ZB.markdown.mdToHtml(`## 一句話摘要\n\nA summary.\n\n${ZB.llm.studyDataBlock(ZB.llm.normalizeStudyData(study))}`));
	return note;
}

/** The 「ZotMax ▸」 submenu of the item or collection menu (commands.js, menus.js). */
function zbMenu(env, menuID) {
	return env.menus.find(m => m.menuID === menuID).menus[0];
}

/** Item menu → ZotMax ▸ 篩選所選文獻 ▸ */
function itemMenu(env) {
	return entry(zbMenu(env, "zotero-bridge-item"), "zotero-bridge-toolbar-screen");
}

function entry(menu, l10nID) {
	return menu.menus.find(m => m.l10nID === l10nID);
}

// Menu commands don't return their promise; wait for the saves to land
async function settle(check) {
	for (let i = 0; i < 200 && !check(); i++) await new Promise(r => setTimeout(r, 5));
	assert.ok(check(), "timed out");
}

test("item menu and item pane set screening decisions as tags; batch selections notify", async () => {
	let env = await setup();
	let [a, b, c] = [1, 2, 3].map(n => paper(env, n));
	let menu = itemMenu(env);
	assert.equal(menu.menuType, "submenu");
	assert.equal(menu.l10nID, "zotero-bridge-toolbar-screen");
	assert.ok(zbMenu(env, "zotero-bridge-item").icon.endsWith("content/icons/bridge.svg"));

	// Batch: three items → title/abstract include
	entry(menu, "zotero-bridge-screen-ta-include").onCommand({}, { items: [a, b, c] });
	await settle(() => c.tags.includes("篩選/標題摘要/納入"));
	assert.deepEqual([a, b, c].map(i => i.tags), [["篩選/標題摘要/納入"], ["篩選/標題摘要/納入"], ["篩選/標題摘要/納入"]]);
	assert.match(env.descriptions.at(-1), /標題摘要：納入：已更新 3 篇/);

	// Full-text exclusion: one slot per reason in the same submenu (two levels below the right-click
	// entry); the slots follow the settings
	env.prefStore["extensions.zotero-bridge.screening.reasons"] = "族群不符\n研究設計不符";
	let reasons = menu.menus.filter(m => m.l10nID === "zotero-bridge-cmd-screen-ft-exclude-reason");
	assert.ok(menu.menus.every(m => m.menuType !== "submenu"), "no third level");
	assert.equal(reasons.length, env.context.ZB.screening.MAX_MENU_REASONS);
	let shown = Array.from(reasons, (r) => {
		let state = {};
		r.onShowing({}, { setVisible: v => (state.visible = v), setL10nArgs: a => (state.args = a) });
		return state;
	});
	assert.deepEqual(shown.slice(0, 3), [
		{ visible: true, args: JSON.stringify({ reason: "族群不符" }) },
		{ visible: true, args: JSON.stringify({ reason: "研究設計不符" }) },
		{ visible: false },
	]);
	reasons[1].onCommand({}, { items: [b] });
	await settle(() => b.tags.includes("篩選/全文/排除"));
	assert.deepEqual(b.tags.slice().sort(), ["篩選/全文/排除", "篩選/標題摘要/納入", "排除原因/研究設計不符"].sort());
	// Changing the decision replaces the reason
	entry(menu, "zotero-bridge-screen-ft-include").onCommand({}, { items: [b] });
	await settle(() => b.tags.includes("篩選/全文/納入"));
	assert.deepEqual(b.tags.slice().sort(), ["篩選/全文/納入", "篩選/標題摘要/納入"].sort());
	entry(menu, "zotero-bridge-screen-clear").onCommand({}, { items: [b] });
	await settle(() => !b.tags.length);
	assert.deepEqual(env.errors, []);

	// Item pane: the AI-note section shows a 篩選 row with title/abstract buttons
	let dom = new JSDOM("<div id='body'></div>");
	let doc = dom.window.document;
	let body = doc.getElementById("body");
	let section = env.panes.find(p => p.paneID === "zotero-bridge-ai-note");
	section.onRender({ doc, body, item: a, setSectionSummary: () => {} });
	let row = [...body.querySelectorAll("div")].find(d => /^篩選：/.test(d.textContent));
	assert.ok(row, "screening row");
	assert.match(row.querySelector("span").textContent, /^篩選：標題摘要：納入$/);
	let exclude = [...row.querySelectorAll("button")].find(btn => btn.textContent === "排除");
	exclude.dispatchEvent(new dom.window.Event("click"));
	await settle(() => a.tags.includes("篩選/標題摘要/排除"));
	assert.deepEqual(a.tags, ["篩選/標題摘要/排除"]);
	await settle(() => row.querySelector("span").textContent === "篩選：標題摘要：排除");
	// An undecided item still gets the row once screening is in use (the tag exists in Zotero)
	let fresh = paper(env, 9);
	let body2 = doc.createElement("div");
	section.onRender({ doc, body: body2, item: fresh, setSectionSummary: () => {} });
	let undecided = [...body2.querySelectorAll("span")].find(s => s.textContent === "篩選：尚未篩選").parentNode;
	await settle(() => undecided.style.display === "flex");
	assert.deepEqual(env.errors, []);
});

test("a decision for more than one paper asks once: how many, what, how many decided ones change; 取消 is the default and changes nothing", async () => {
	let answer = 1;
	let env = await setup({ confirmEx: () => answer });
	let ZB = env.context.ZB;
	let [a, b, c] = [paper(env, 1), paper(env, 2, { tags: ["篩選/標題摘要/納入", "篩選/全文/納入", "keep"] }), paper(env, 3, { tags: ["篩選/標題摘要/排除"] })];
	let tags = () => [a, b, c].map(i => i.tags.slice());
	let before = tags();
	let exclude = { stage: "ta", decision: "exclude" };
	// Cancelled (also Enter and closing the window): nothing changes, nothing is reported
	let notes = env.descriptions.length;
	assert.equal(await ZB.screening.setDecision([a, b, c], exclude), 0);
	assert.deepEqual(tags(), before);
	assert.equal(env.descriptions.length, notes);
	assert.equal(env.asked.length, 1);
	assert.deepEqual([...env.asked[0].buttons], ["全部套用", "取消"]);
	assert.ok(env.asked[0].flags & 16777216, "取消 is the default button");
	assert.equal(env.asked[0].text, "選了 3 篇。要一次全部「標題摘要：排除」嗎？\n\n其中 1 篇已經有決定，會被改掉。\n\n想一篇一篇決定，請按「取消」，再點其中一篇。");
	// The reason is named; clearing says so; no decided paper, no line about them
	await ZB.screening.setDecision([a, c], { stage: "ft", decision: "exclude", reason: "族群不符" });
	assert.match(env.asked.at(-1).text, /「全文：排除（族群不符）」嗎？\n\n其中 1 篇已經有決定，會被改掉。/);
	await ZB.screening.setDecision([a, b, c], { clear: true });
	assert.match(env.asked.at(-1).text, /^選了 3 篇。要一次全部「清除篩選決定」嗎？\n\n其中 2 篇已經有決定，會被清掉。/);
	await ZB.screening.setDecision([a, paper(env, 4)], { duplicate: true });
	assert.equal(env.asked.at(-1).text, "選了 2 篇。要一次全部「標記為重複」嗎？\n\n想一篇一篇決定，請按「取消」，再點其中一篇。");
	// 重複 overrides a decision without removing its tag: the decided ones are counted, one already marked is not
	await ZB.screening.setDecision([a, b, c, paper(env, 5, { tags: ["篩選/標題摘要/納入", "篩選/重複"] })], { duplicate: true });
	assert.equal(env.asked.at(-1).text, "選了 4 篇。要一次全部「標記為重複」嗎？\n\n其中 2 篇已經有決定，標記後會算成重複，不再算納入或排除。\n\n想一篇一篇決定，請按「取消」，再點其中一篇。");
	assert.deepEqual(tags(), before);
	// Yes: all of them, once
	answer = 0;
	assert.equal(await ZB.screening.setDecision([a, b, c], exclude), 2);
	assert.deepEqual(tags(), [["篩選/標題摘要/排除"], ["keep", "篩選/標題摘要/排除"], ["篩選/標題摘要/排除"]]);
	assert.match(env.descriptions.at(-1), /標題摘要：排除：已更新 2 篇（1 篇原本就是）/);
	// Never for one paper, for nothing to change, or for the plugin's own calls
	let asked = env.asked.length;
	answer = 1;
	await ZB.screening.setDecision([a, b, c], exclude);
	await ZB.screening.setDecision([a], { clear: true });
	assert.deepEqual(a.tags, []);
	await ZB.screening.setDecision([a, b], { duplicate: true }, { silent: true });
	assert.ok(a.tags.includes("篩選/重複"));
	assert.equal(env.asked.length, asked);
	assert.deepEqual(env.errors, []);
});

test("item pane has no screening row before any screening", async () => {
	let env = await setup();
	let item = paper(env, 1);
	let doc = new JSDOM("").window.document;
	let body = doc.createElement("div");
	env.panes[0].onRender({ doc, body, item, setSectionSummary: () => {} });
	await new Promise(ok => setTimeout(ok, 20));
	assert.ok(![...body.querySelectorAll("span")].some(s => /^篩選：/.test(s.textContent) && s.parentNode.style.display !== "none"));
});

test("duplicates: grouped by DOI and title + year, tagged after confirmation, never merged", async () => {
	let env = await setup();
	let a = paper(env, 1, { DOI: "10.1000/ABC", abstractNote: "Abstract", dateAdded: "2024-05-02 08:00:00" });
	let b = paper(env, 2, { extra: "PMID: 1\nDOI: https://doi.org/10.1000/abc", dateAdded: "2024-05-01 08:00:00" });
	let c = paper(env, 3, { title: "Study 1 of fall prevention in hospitals.", year: "2024" });
	let d = paper(env, 4, { title: "Unrelated", year: "2020" });
	let sub = paper(env, 5, { title: "Delirium in the ICU: a cohort", year: "2022" });
	let subDup = paper(env, 6, { title: "Delirium in the ICU — a cohort", year: "2022", tags: ["篩選/標題摘要/納入"] });
	let collection = env.addCollection(1, "跌倒 SR", [a, b, c, d]);
	env.addCollection(2, "子分類", [sub, subDup], 1);
	let result = await env.context.ZB.screening.dedupCollection(collection);
	assert.deepEqual({ ...result }, { groups: 2, tagged: 3 });
	assert.equal(env.confirms.length, 1);
	assert.match(env.confirms[0], /「跌倒 SR」中找到 2 組可能重複的文獻/);
	assert.match(env.confirms[0], /「Study 1 of fall prevention in hospitals」（2024） ← 2 筆（DOI 相同、標題與年份相同）/);
	assert.match(env.confirms[0], /重覆的項目」（Duplicate Items）/);
	// The record with an abstract (a) and the screened one (subDup) are kept
	assert.deepEqual([a, b, c, d, sub, subDup].map(i => i.tags.includes("篩選/重複")), [false, true, true, false, true, false]);
	assert.equal(env.items.size, 6, "nothing merged or deleted");
	// Running again finds the same groups already tagged
	let again = await env.context.ZB.screening.dedupCollection(collection);
	assert.deepEqual({ ...again }, { groups: 2, tagged: 0 });
	assert.equal(env.confirms.length, 1);
	// Declining the confirmation tags nothing
	let env2 = await setup({ confirm: () => false });
	let x = paper(env2, 1, { DOI: "10.1000/x" });
	let y = paper(env2, 2, { DOI: "10.1000/x" });
	assert.deepEqual({ ...await env2.context.ZB.screening.dedupCollection(env2.addCollection(1, "R", [x, y])) }, { groups: 1, tagged: 0 });
	assert.deepEqual([x.tags, y.tags], [[], []]);
});

test("duplicates: the same PMID (from Extra) and the same journal, year, volume and first page; a Chinese and an English copy get a note", async () => {
	let env = await setup();
	let pubmed = paper(env, 1, { title: "[Effects of a nurse-led fall prevention program].", extra: "PMID: 37000000", abstractNote: "Abstract",
		publicationTitle: "Hu li za zhi The journal of nursing", journalAbbreviation: "Hu Li Za Zhi", volume: "70", pages: "45-56", year: "2023" });
	let airiti = paper(env, 2, { title: "護理人員跌倒預防衛教之成效", extra: "PMID: 37000000", publicationTitle: "護理雜誌", year: "2023" });
	let a = paper(env, 3, { title: "Delirium screening by nurses", publicationTitle: "Journal of Critical Care Nursing", volume: "12", pages: "101-110" });
	let b = paper(env, 4, { title: "ICU delirium screening by nursing staff", publicationTitle: "Journal of Critical-Care Nursing", volume: "12", pages: "101–110" });
	// No volume: never matched on the journal, year and page alone
	let c = paper(env, 5, { title: "Oral care and pneumonia", publicationTitle: "Nursing Times", pages: "5-9" });
	let d = paper(env, 6, { title: "Pneumonia and oral care", publicationTitle: "Nursing Times", pages: "5-9" });
	let collection = env.addCollection(1, "跌倒 SR", [pubmed, airiti, a, b, c, d]);
	let result = await env.context.ZB.screening.dedupCollection(collection);
	assert.deepEqual({ ...result }, { groups: 2, tagged: 2 });
	assert.match(env.confirms[0], /「\[Effects of a nurse-led fall prevention program\]\.」（2023） ← 1 筆（PMID 相同）：可能是中英文版本，請確認/);
	assert.match(env.confirms[0], /「Delirium screening by nurses」（2024） ← 1 筆（期刊、年、卷、起始頁相同）\n/);
	assert.match(env.confirms[0], /不會合併或刪除任何條目/);
	assert.deepEqual([c, d].map(i => i.tags.includes("篩選/重複")), [false, false]);
	assert.equal(env.items.size, 6, "nothing merged or deleted");
	// Nothing found: the message lists every way records are compared
	let env2 = await setup();
	await env2.context.ZB.screening.dedupCollection(env2.addCollection(1, "R", [paper(env2, 1), paper(env2, 2)]));
	assert.match(env2.descriptions.at(-1), /比對 DOI、PMID、標題＋年份，以及期刊＋年＋卷＋起始頁/);
});

test("PRISMA note, CSV and Notion page for a collection; a rerun keeps the user's content", async () => {
	let env = await setup();
	let ZB = env.context.ZB;
	let inc1 = paper(env, 1, { tags: ["篩選/標題摘要/納入", "篩選/全文/納入", "來源/CINAHL"], DOI: "10.1000/one" });
	let inc2 = paper(env, 2, { tags: ["篩選/標題摘要/納入", "篩選/全文/納入"], libraryCatalog: "" });
	let exc = paper(env, 3, { tags: ["篩選/標題摘要/納入", "篩選/全文/排除", "排除原因/族群不符（wrong population）"] });
	let taEx = paper(env, 4, { tags: ["篩選/標題摘要/排除"] });
	let dup = paper(env, 5, { tags: ["篩選/重複"] });
	let pending = paper(env, 6, { tags: [] });
	let noReason = paper(env, 7, { tags: ["篩選/全文/排除"] });
	addAINote(env, inc1, {
		study_design: "RCT", sample_size: 120, setting: "內科病房", country: "Taiwan", population: "65 歲以上住院病人",
		intervention: "Tai chi, balance", comparison: "常規照護", outcomes: "跌倒發生率", measures: ["Morse Fall Scale"],
		evidence_level: "2", jbi_level: "1.c", appraisal_tool: "JBI Checklist for RCTs", appraisal_overall: "納入",
	});
	// inc1's appraisal form, verified by the student (the same verdict)
	let form = new env.MockItem("note", { tags: [ZB.appraisalForm.NOTE_TAG] });
	form.parentID = inc1.id;
	inc1.children.push(form.id);
	form.setNote(ZB.appraisalForm.noteHTML({ tool: "casp-rct", answers: { 1: { answer: "是" } }, overall: "納入", verified: true, verifiedAt: "2026-10-02" }));
	// inc1 already has a literature note in the vault: the evidence table links to it
	let litDir = path.join(env.vault, "Zotero", "碩論");
	fs.mkdirSync(litDir, { recursive: true });
	fs.writeFileSync(path.join(litDir, "author12024.md"), `---\ntitle: "x"\nzotero_key: "library/${inc1.key}"\n---\n# x\n`);
	let collection = env.addCollection(1, "跌倒預防 SR", [inc1, inc2, exc, taEx, dup, pending, noReason]);

	// Collection menu → ZotMax ▸ 產生 PRISMA 流程圖與證據表（目前分類）
	let collMenu = zbMenu(env, "zotero-bridge-collection");
	let visible;
	collMenu.onShowing({}, { collectionTreeRows: [], setVisible: v => (visible = v) });
	assert.equal(visible, false);
	entry(collMenu, "zotero-bridge-screen-tools-prisma").onCommand({}, { collectionTreeRows: [{ isCollection: () => true, ref: collection }] });
	await ZB.main.enqueue(() => {});
	assert.deepEqual(env.errors, []);
	let line = env.progressLines.at(-1);
	assert.equal(line.error, undefined, line.text);
	assert.equal(line.text, "辨識 7 → 重複 1 → 篩選 6 → 全文評估 4 → 納入 2");
	assert.ok(env.descriptions.some(d => /⚠️ 一致性檢查有 2 項問題/.test(d)), env.descriptions.join("\n"));

	let notePath = path.join(env.vault, "Zotero", "Reviews", "跌倒預防 SR.md");
	let note = fs.readFileSync(notePath, "utf8");
	assert.match(note, /^---\ntitle: "跌倒預防 SR：篩選與 PRISMA 2020"\ntype: "review-screening"\nzotero_collection: "library\/collections\/COLL1"\n/);
	assert.match(note, /prisma_identified: 7\n/);
	assert.match(note, /prisma_included: 2\n/);
	assert.match(note, /evidence_csv: "Zotero\/Reviews\/跌倒預防 SR 證據表\.csv"\n/);
	assert.match(note, /notion: "https:\/\/www\.notion\.so\/rev-1"\n/);
	assert.match(note, /Records identified from databases and registers<br\/>\(n = 7\)<br\/>PubMed \(n = 5\)<br\/>CINAHL \(n = 1\)<br\/>未標示來源 \(n = 1\)/);
	assert.ok(note.includes("| [[Zotero/碩論/author12024\\|Author1, 2024]] | RCT | 120 | 內科病房；Taiwan | 65 歲以上住院病人 | Tai chi, balance；對照：常規照護 | 跌倒發生率 | CEBM 2；JBI 1.c | 納入（CASP Checklist: For Randomised Controlled Trials (RCTs) (2024)） ［已核對］ |"));
	assert.ok(note.includes(ZB.pico.SOURCE_NOTE));
	assert.ok(note.includes("| Author2, 2024 | （無結構化資料） |"));
	assert.match(note, /⚠️ 有全文決定，但標題摘要不是「納入」.*（1 筆）：\[Study 7 of fall prevention in hospitals\]\(zotero:\/\/select\/library\/items\/PAPER007\)/);
	assert.match(note, /ℹ️ 納入研究還沒有 AI 筆記的結構化資料.*（1 筆）：\[Study 2/);
	assert.ok(note.endsWith("%% zotero-bridge:end %%\n\n## ✍️ 我的筆記\n\n"));

	let csv = fs.readFileSync(path.join(env.vault, "Zotero", "Reviews", "跌倒預防 SR 證據表.csv"));
	assert.deepEqual([...csv.subarray(0, 3)], [0xef, 0xbb, 0xbf], "UTF-8 BOM for Excel");
	let csvLines = csv.toString("utf8").slice(1).split("\r\n");
	assert.equal(csvLines.length, 4);
	assert.ok(csvLines[1].startsWith("\"Author1, 2024\",\"Author1, Mei\",2024,Study 1 of fall prevention in hospitals,,10.1000/one,RCT,120,"), csvLines[1]);

	// Notion: a child page of the configured parent with real tables and a Mermaid diagram
	let page = env.notion.pages.get("rev-1");
	assert.deepEqual(page.parent, { type: "page_id", page_id: "22222222-2222-2222-2222-222222222222" });
	assert.equal(page.title, "PRISMA 2020：跌倒預防 SR");
	assert.equal(page.children[0].paragraph.rich_text[0].text.content, ZB.screening.NOTION_ANCHOR);
	assert.equal(page.children.at(-1).heading_2.rich_text[0].text.content, "✍️ 我的筆記");
	assert.equal(page.children.find(b => b.type === "code").code.language, "mermaid");
	assert.equal(page.children.filter(b => b.type === "table").length, 2);
	assert.doesNotMatch(JSON.stringify(page.children), /\[\[Zotero\//, "no wikilinks in Notion");
	assert.equal(env.prefStore["extensions.zotero-bridge.screening.notionPages"], JSON.stringify({ "library/collections/COLL1": "rev-1" }));

	// The user adds notes in Obsidian and Notion, then screens more and regenerates (Tools menu)
	let editedCSV = path.join(path.dirname(notePath), "跌倒預防 SR 證據表.csv");
	fs.writeFileSync(editedCSV, "reviewer edits");
	fs.writeFileSync(notePath, note.replace("type: \"review-screening\"", "type: \"review-screening\"\nreviewer2: \"Lin\"")
		.replace("## ✍️ 我的筆記\n\n", "## ✍️ 我的筆記\n\n與第二位審查者討論\n"));
	page.children.push({ id: "user-1", type: "paragraph", paragraph: { rich_text: [{ plain_text: "我的 Notion 筆記", text: { content: "我的 Notion 筆記" } }] } });
	// As if the page was made by Zotero Bridge (≤ 0.10): its anchor carries the old name
	let oldAnchor = ZB.screening.NOTION_ANCHOR.replace("ZotMax", "Zotero Bridge");
	assert.notEqual(oldAnchor, ZB.screening.NOTION_ANCHOR);
	assert.ok(ZB.screening.isNotionAnchor(oldAnchor));
	assert.ok(!ZB.screening.isNotionAnchor("我的 Notion 筆記"));
	page.children[0].paragraph.rich_text = [{ plain_text: oldAnchor, text: { content: oldAnchor } }];
	pending.tags.push("篩選/標題摘要/排除");
	noReason.tags.push("篩選/標題摘要/納入", "排除原因/語言不符（language）");
	env.setActiveCollection(collection);
	// Again from the toolbar button or 快速指令: the selected collection
	ZB.commands.execute("prisma");
	await ZB.main.enqueue(() => {});
	assert.deepEqual(env.errors, []);
	let note2 = fs.readFileSync(notePath, "utf8");
	let keptCSVs = () => fs.readdirSync(path.dirname(notePath)).filter(f => /保留/.test(f));
	assert.equal(keptCSVs().length, 1);
	assert.match(keptCSVs()[0], /^跌倒預防 SR 證據表（保留 \d{4}-\d{2}-\d{2}）\.csv$/);
	assert.equal(fs.readFileSync(path.join(path.dirname(notePath), keptCSVs()[0]), "utf8"), "reviewer edits");
	assert.ok(env.descriptions.includes(`原來的證據表可能有你改過的內容，已另存成「${keptCSVs()[0]}」；新的表寫在原來的檔名。`));
	assert.match(note2, /evidence_csv: "Zotero\/Reviews\/跌倒預防 SR 證據表\.csv"\n/);
	assert.match(fs.readFileSync(editedCSV, "utf8"), /^\ufeff.*\r\n"Author1, 2024"/);
	assert.match(note2, /reviewer2: "Lin"/);
	assert.match(note2, /與第二位審查者討論\n$/);
	assert.match(note2, /prisma_excluded_screening: 2\n/);
	assert.match(note2, /- ✅ 計數一致，沒有發現問題。|ℹ️/);
	assert.doesNotMatch(note2, /⚠️/);
	assert.equal(note2.match(/zotero-bridge:start/g).length, 1);
	assert.equal(env.notion.pages.size, 1, "the same Notion page is updated (an old-name anchor is recognised)");
	assert.equal(page.children.filter(b => b.type === "paragraph" && ZB.screening.isNotionAnchor(b.paragraph.rich_text[0].text.content)).length, 1, "one anchor");
	assert.equal(page.children[0].paragraph.rich_text[0].text.content, ZB.screening.NOTION_ANCHOR);
	assert.deepEqual(page.children.slice(-2).map(b => b.id === "user-1" ? "user" : b.type), ["heading_2", "user"]);
	assert.equal(page.children.filter(b => b.type === "code").length, 1, "old blocks were replaced");
	assert.match(JSON.stringify(page.children), /語言不符（language） \(n = 1\)/);
	// Blocks went in right after the anchor (no position API needed)
	assert.ok(env.log.filter(l => l.method === "PATCH" && /^blocks\/rev-1\/children$/.test(l.path)).slice(-1)[0].body.after);

	// ZotMax's own table is replaced, nothing is kept
	let table = fs.readFileSync(editedCSV, "utf8");
	inc2.fields.title = "A corrected title";
	await ZB.screening.generateReport(collection);
	assert.notEqual(fs.readFileSync(editedCSV, "utf8"), table);
	assert.equal(keptCSVs().length, 1);

	// The Notion page was deleted: a new one is made
	env.notion.pages.get("rev-1").in_trash = true;
	await ZB.screening.generateReport(collection);
	assert.equal(env.notion.pages.size, 2);
	assert.match(fs.readFileSync(notePath, "utf8"), /notion: "https:\/\/www\.notion\.so\/rev-2"\n/);
	assert.deepEqual(env.errors, []);

	// The user deleted the 「✍️ 我的筆記」 heading: nothing is guessed away, a new page is made
	let rev2 = env.notion.pages.get("rev-2");
	rev2.children = rev2.children.filter(b => b.type !== "heading_2" || !/我的筆記/.test(b.heading_2.rich_text[0].text.content));
	let before = rev2.children.length;
	await ZB.screening.generateReport(collection);
	assert.equal(env.notion.pages.size, 3);
	assert.equal(rev2.children.length, before);
	assert.deepEqual(env.errors, []);

	// The 看板 layout: the Obsidian note becomes cards (the user's part kept); Notion keeps its sections
	env.prefStore["extensions.zotero-bridge.obsidian.layout"] = "board";
	await ZB.screening.generateReport(collection);
	let board = fs.readFileSync(notePath, "utf8");
	assert.match(board, /\ncssclasses:\n {2}- "zotmax-note"\n {2}- "zm-review"\n/);
	assert.match(board, /%%\n\n> \[!zm-meta\]- 🧭 PRISMA 2020 · 跌倒預防 SR · 7 筆 · /);
	assert.match(board, /> \[!zm-board\] PRISMA 2020\n> > \[!zm-kpi\] 辨識\n> > \*\*7 筆\*\*/);
	assert.match(board, /> \[!zm-ref\]- 證據表（納入研究 2 篇）\n/);
	assert.match(board, /與第二位審查者討論\n$/);
	let latest = [...env.notion.pages.values()].at(-1);
	assert.equal(latest.children.filter(b => b.type === "table").length, 2, "Notion: the tables as before");
	assert.deepEqual(env.errors, []);
});

test("the evidence table saved again by Excel in Big5, or held open by it, never stops the PRISMA note", async () => {
	let env = await setup({ prefs: { "extensions.zotero-bridge.screening.notionParent": "" } });
	let { ZB } = env.context;
	let one = paper(env, 1, { tags: ["篩選/標題摘要/納入", "篩選/全文/納入"] });
	let collection = env.addCollection(1, "跌倒預防 SR", [one]);
	let dir = path.join(env.vault, "Zotero", "Reviews");
	let csv = path.join(dir, "跌倒預防 SR 證據表.csv");
	let run = () => ZB.screening.generateReport(collection);
	let count = () => /prisma_included: (\d+)/.exec(fs.readFileSync(path.join(dir, "跌倒預防 SR.md"), "utf8"))[1];
	let first = await run();
	assert.deepEqual([...first.errors], []);
	assert.equal(count(), "1");
	// 「跌倒」 in Big5: Gecko's readUTF8 refuses it
	let big5 = Buffer.from([0xb6, 0x5e, 0xad, 0xcb, 0x0d, 0x0a]);
	fs.writeFileSync(csv, big5);
	one.tags = ["篩選/標題摘要/排除"];
	assert.deepEqual([...(await run()).errors], []);
	assert.equal(count(), "0");
	let kept = fs.readdirSync(dir).filter(f => /保留/.test(f));
	assert.equal(kept.length, 1);
	assert.equal(Buffer.compare(fs.readFileSync(path.join(dir, kept[0])), big5), 0);
	// Git on the next computer changed only the line ends: not the user's change
	fs.writeFileSync(csv, fs.readFileSync(csv, "utf8").replace(/\r\n/g, "\n"));
	one.tags = ["篩選/標題摘要/納入", "篩選/全文/納入"];
	await run();
	assert.match(fs.readFileSync(csv, "utf8"), /\r\n"Author1, 2024"/);
	assert.equal(fs.readdirSync(dir).filter(f => /保留/.test(f)).length, 1);
	one.tags = ["篩選/標題摘要/排除"];
	// Changed again the same day: a second kept file
	fs.appendFileSync(csv, "x");
	await run();
	assert.equal(fs.readdirSync(dir).filter(f => /保留 .* \(2\)）\.csv$/.test(f)).length, 1);
	// Open in Excel: the note is written, and the message says what to do
	one.tags = ["篩選/標題摘要/納入", "篩選/全文/納入"];
	let write = env.context.IOUtils.writeUTF8;
	env.context.IOUtils.writeUTF8 = async (p, ...rest) => {
		if (p.endsWith(".csv")) throw new Error("NS_ERROR_FILE_IS_LOCKED");
		return write(p, ...rest);
	};
	let out = await run();
	assert.deepEqual([...out.errors], ["證據表 CSV 沒有寫入，檔案可能正在 Excel 裡開著；關掉 Excel 再產生一次。筆記已經更新。"]);
	assert.equal(count(), "1");
	assert.ok(![...out.outputs].includes("CSV"));
});

test("the PRISMA note has two possible names: an empty note is taken over, one without its property stays this collection's", async () => {
	let env = await setup({ prefs: { "extensions.zotero-bridge.screening.notionParent": "" } });
	let { ZB } = env.context;
	let dir = path.join(env.vault, "Zotero", "Reviews");
	fs.mkdirSync(dir, { recursive: true });
	let notes = () => fs.readdirSync(dir).filter(f => f.endsWith(".md")).sort();
	fs.writeFileSync(path.join(dir, "A.md"), "\n");
	await ZB.screening.generateReport(env.addCollection(1, "A", [paper(env, 1)]));
	assert.deepEqual(notes(), ["A.md"]);
	assert.match(fs.readFileSync(path.join(dir, "A.md"), "utf8"), /^---\ntitle: "A：篩選與 PRISMA 2020"/);
	// Another collection called A; then the student removes the property from its note
	let second = env.addCollection(2, "A", [paper(env, 2)]);
	await ZB.screening.generateReport(second);
	let file = path.join(dir, "A (COLL2).md");
	fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/^zotero_collection: .*\n/m, "") + "停止搜尋的理由\n");
	await ZB.screening.generateReport(second);
	assert.deepEqual(notes(), ["A (COLL2).md", "A.md"]);
	assert.match(fs.readFileSync(file, "utf8"), /zotero_collection: "library\/collections\/COLL2"[^]*停止搜尋的理由/);
	// The second name really is another collection's: said, not numbered on
	fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/^(zotero_collection: ".*)COLL2"/m, "$1COLL9\""));
	let before = fs.readFileSync(file, "utf8");
	// … and the Notion page is still updated
	env.prefStore["extensions.zotero-bridge.screening.notionParent"] = "https://www.notion.so/Reviews-22222222222222222222222222222222";
	let out = await ZB.screening.generateReport(second);
	assert.equal(out.errors.length, 1);
	assert.match(out.errors[0], /^Obsidian：「A \(COLL2\)\.md」是另一個分類的筆記，所以沒有寫入/);
	assert.ok(env.descriptions.some(d => d.includes("「A (COLL2).md」是另一個分類的筆記")));
	assert.deepEqual([...out.outputs], ["Notion"]);
	assert.equal(fs.readFileSync(file, "utf8"), before);
	assert.equal(fs.existsSync(path.join(dir, "A (COLL2) 證據表.csv")), true, "the earlier table stays");
});

test("the PRISMA note of a collection is found under its second name before an empty first one is taken over", async () => {
	let env = await setup({ prefs: { "extensions.zotero-bridge.screening.notionParent": "" } });
	let { ZB } = env.context;
	let dir = path.join(env.vault, "Zotero", "Reviews");
	let c = env.addCollection(3, "A", [paper(env, 1)]);
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, "A.md"), "---\nzotero_collection: \"library/collections/OTHER\"\n---\n");
	await ZB.screening.generateReport(c);
	let file = path.join(dir, "A (COLL3).md");
	fs.writeFileSync(file, fs.readFileSync(file, "utf8") + "寫了三天的討論\n");
	fs.writeFileSync(path.join(dir, "A.md"), "");
	await ZB.screening.generateReport(c);
	assert.match(fs.readFileSync(file, "utf8"), /寫了三天的討論/);
	assert.equal(fs.readFileSync(path.join(dir, "A.md"), "utf8"), "");
});

test("an unreadable search log is named in the PRISMA note's checks", async () => {
	let env = await setup({ prefs: { "extensions.zotero-bridge.screening.notionParent": "" } });
	let { ZB } = env.context;
	let collection = env.addCollection(1, "A", [paper(env, 1)]);
	ZB.searchLog.summaryFor = async () => {
		throw new Error("broken");
	};
	await ZB.screening.generateReport(collection);
	assert.match(fs.readFileSync(path.join(env.vault, "Zotero", "Reviews", "A.md"), "utf8"), /⚠️ 檢索日誌的檔案讀不到，所以這次沒有「檢索紀錄對帳」/);
});

test("PRISMA without a selected collection or settings explains what is missing", async () => {
	let env = await setup({ prefs: { "extensions.zotero-bridge.obsidian.vaultPath": "", "extensions.zotero-bridge.screening.notionParent": "" } });
	await env.context.ZB.commands.execute("prisma");
	assert.match(env.descriptions.at(-1), /請先在左側選取系統性回顧的分類/);
	let collection = env.addCollection(1, "R", [paper(env, 1)]);
	// Neither a notes folder nor a Notion parent page: asks for a plain folder (main.notesPlace); cancelled, nothing said
	let ZB = env.context.ZB;
	let folder = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-screening-folder-"));
	let prompts = [];
	let answers = ["cancel", "pick"];
	ZB.main.runtime.prompt = (win, title, text) => {
		prompts.push({ title, text });
		return answers.shift();
	};
	ZB.main.runtime.pickFolder = async () => folder;
	let said = env.descriptions.length;
	assert.equal(await ZB.screening.generateReport(collection), null);
	assert.equal(env.descriptions.length, said, "cancelled: nothing said");
	assert.equal(prompts[0].title, "ZotMax：PRISMA 與證據表");
	assert.match(prompts[0].text, /^PRISMA 流程圖與證據表要存成 Markdown 檔，放在電腦裡的一個資料夾。/);
	assert.deepEqual(fs.readdirSync(folder), []);
	// Accepted: the note and the CSV go into the folder
	let report = await ZB.screening.generateReport(collection);
	assert.ok(report);
	assert.equal(prompts.length, 2);
	assert.equal(env.prefStore["extensions.zotero-bridge.notes.app"], "folder");
	assert.ok(fs.existsSync(path.join(folder, "Zotero", "Reviews", "R.md")));
	assert.ok(fs.existsSync(path.join(folder, "Zotero", "Reviews", "R 證據表.csv")));
	assert.ok(env.descriptions.some(d => d.startsWith("已寫入：筆記資料夾（Zotero/Reviews/R.md）、CSV")), env.descriptions.join("\n"));
});

test("檢索日誌: 找重複 leaves a 去重紀錄 every run (none found, tagged, already tagged, cancelled); the PRISMA note gets 檢索紀錄對帳", async () => {
	let env = await setup({ prefs: { "extensions.zotero-bridge.obsidian.layout": "classic" } });
	let ZB = env.context.ZB;
	let dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-screening-log-"));
	ZB.searchLog.runtime.dataDir = dataDir;
	let file = path.join(dataDir, "library_collections_COLL1.json");
	let entries = () => JSON.parse(fs.readFileSync(file, "utf8")).entries.filter(e => !e.deleted);
	let a = paper(env, 1, { DOI: "10.1000/ABC", tags: ["來源/PubMed"] });
	let b = paper(env, 2, { DOI: "10.1000/abc", tags: ["來源/PubMed"] });
	let c = paper(env, 3, { title: "Another study", tags: ["來源/華藝", "篩選/標題摘要/納入", "篩選/全文/納入"] });
	let collection = env.addCollection(1, "跌倒預防 SR", [a, b, c]);
	assert.deepEqual({ ...await ZB.screening.dedupCollection(collection) }, { groups: 1, tagged: 1 });
	await ZB.screening.dedupCollection(collection);
	let dedupes = entries().filter(e => e.kind === "dedupe");
	assert.deepEqual(dedupes.map(e => [e.records, e.groups, e.marked, e.alreadyMarked, e.cancelled, e.status]), [[3, 1, 1, 0, false, "formal"], [3, 1, 0, 1, false, "formal"]]);
	assert.equal(dedupes[0].rule, "DOI、PMID、標題＋年份、期刊＋年＋卷＋起始頁（ZotMax 找重複）");
	// Cancelled, and nothing found
	let env2 = await setup({ confirm: () => false });
	env2.context.ZB.searchLog.runtime.dataDir = dataDir;
	let x = paper(env2, 1, { DOI: "10.1000/x" });
	let y = paper(env2, 2, { DOI: "10.1000/x" });
	await env2.context.ZB.screening.dedupCollection(env2.addCollection(2, "R", [x, y]));
	await env2.context.ZB.screening.dedupCollection(env2.addCollection(3, "R2", [paper(env2, 3)]));
	let other = n => JSON.parse(fs.readFileSync(path.join(dataDir, `library_collections_COLL${n}.json`), "utf8")).entries;
	assert.deepEqual(other(2).map(e => [e.groups, e.marked, e.cancelled]), [[1, 0, true]]);
	assert.deepEqual(other(3).map(e => [e.records, e.groups, e.marked]), [[1, 0, 0]]);
	assert.deepEqual([x.tags, y.tags], [[], []], "cancelled: nothing tagged");

	// The log: 華藝 42 imported, but only 1 record tagged 來源/華藝; PubMed 2 imported, 2 tagged
	await ZB.searchLog.append(collection, { database: "華藝線上圖書館", sourceTag: "華藝", query: "跌倒 AND 長者", hits: 50, imported: 42, date: "2026-10-01" });
	await ZB.searchLog.append(collection, { database: "PubMed", query: "falls[tiab]", hits: 2, imported: 2, date: "2026-10-01" });
	await ZB.searchLog.append(collection, { database: "Embase", status: "exploratory", query: "x", hits: 9, date: "2026-10-01" });
	let out = await ZB.screening.generateReport(collection);
	assert.deepEqual(env.errors, []);
	assert.equal(out.result.counts.identified, 3, "identified is the tag count");
	assert.ok(out.result.issues.some(i => i.code === "logMismatch"));
	let codes = out.result.issues.map(i => i.code);
	let firstInfo = out.result.issues.findIndex(i => i.level === "info");
	assert.ok(firstInfo < 0 || codes.indexOf("logMismatch") < firstInfo, `a warning before the info-level issues: ${codes.join(",")}`);
	let note = fs.readFileSync(path.join(env.vault, "Zotero", "Reviews", "跌倒預防 SR.md"), "utf8");
	assert.match(note, /^prisma_identified: 3$/m);
	assert.match(note, /- ⚠️ 檢索日誌和「來源\/」標籤的筆數對不上：華藝線上圖書館：日誌記匯入 42 筆，Zotero 有 1 筆標了 來源\/華藝/);
	assert.match(note, /## 檢索紀錄對帳\n\n並列檢索日誌和 Zotero 的數字；ZotMax 不會改 PRISMA 的辨識數。/);
	assert.match(note, /\| 華藝線上圖書館 \| 50 \| 42 \| 1 \| ⚠️ 匯入和標籤對不上 \|/);
	assert.match(note, /\| PubMed \| 2 \| 2 \| 2 \| ✓ 匯入和標籤相同 \|/);
	assert.doesNotMatch(note, /\| Embase \|/, "exploratory searches stay out");
	assert.match(note, /檢索日誌：\[\[Zotero\/Reviews\/檢索日誌\/跌倒預防 SR\\\|跌倒預防 SR 檢索日誌\]\]/);
	// The log note sits below Reviews, so it is not a review project of its own
	let logNote = fs.readFileSync(path.join(env.vault, "Zotero", "Reviews", "檢索日誌", "跌倒預防 SR.md"), "utf8");
	assert.match(logNote, /^type: "search-log"$/m);
	assert.match(logNote, /去重紀錄（2 次）/);
	assert.doesNotMatch(logNote, /^prisma_/m);
	assert.deepEqual(fs.readdirSync(path.join(env.vault, "Zotero", "Reviews")).filter(f => f.endsWith(".md")), ["跌倒預防 SR.md"]);

	// Off: no section, no dedupe entry
	ZB.features.setEnabled("searchLog", false);
	await ZB.screening.generateReport(collection);
	note = fs.readFileSync(path.join(env.vault, "Zotero", "Reviews", "跌倒預防 SR.md"), "utf8");
	assert.doesNotMatch(note, /檢索紀錄對帳/);
	await ZB.screening.dedupCollection(collection);
	assert.equal(entries().filter(e => e.kind === "dedupe").length, 2);
	assert.deepEqual(env.errors, []);
});

test("🩺 檢索健康檢查: the card in the PRISMA note, search_health_flags, and the user's search_stop_reason kept on regeneration; off in the settings", async () => {
	let env = await setup({ prefs: { "extensions.zotero-bridge.obsidian.layout": "classic" } });
	let ZB = env.context.ZB;
	ZB.searchLog.runtime.dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-screening-health-"));
	// 引文追蹤 switched off: the card says how to turn it on
	env.prefStore["extensions.zotero-bridge.feature.citationChase"] = false;
	let inc = [1, 2, 3].map(n => paper(env, n, { tags: ["篩選/標題摘要/納入", "篩選/全文/納入", "來源/PubMed"] }));
	addAINote(env, inc[0], { study_design: "Randomized controlled trial" });
	let scholar = paper(env, 4, { tags: ["篩選/標題摘要/排除", "來源/Google Scholar"], libraryCatalog: "Google Scholar" });
	let collection = env.addCollection(1, "照護經驗", [...inc, scholar]);
	// A qualitative (意義／經驗) PICO card for the collection
	ZB.pico.saveCard(collection, { type: "meaning", question: "住院長者跌倒後的經驗" });

	let out = await ZB.screening.generateReport(collection);
	assert.deepEqual(env.errors, []);
	let notePath = path.join(env.vault, "Zotero", "Reviews", "照護經驗.md");
	let note = fs.readFileSync(notePath, "utf8");
	assert.match(note, /^search_health_flags: 4$/m);
	assert.match(note, /^search_stop_reason: ""$/m);
	assert.match(note, /\n## 🩺 檢索健康檢查\n\n只列客觀訊號和問題，不評等；要不要補查由你決定。\n\n- 目前只看到一個資料庫：PubMed。/);
	assert.match(note, /- Google Scholar 算在「資料庫」欄（1 筆）。/);
	assert.match(note, /- 這是質性（意義／經驗）問題，但來源和檢索日誌都沒有 CINAHL。/);
	assert.match(note, /- 還沒有引文追蹤的紀錄.*（這個功能目前關著，要先到 設定 → 功能 打開「引文追蹤」），也可以自己翻納入研究的參考文獻。/);
	assert.match(note, /判斷 RCT 和系統性回顧時，只算看得出研究設計的納入研究（2 篇納入研究沒有 AI 筆記，看不出研究設計，沒有算進去）。/);
	assert.match(note, /還沒有檢索日誌：資料庫清單只看「來源\/」標籤/);
	assert.match(note, /停止搜尋的理由：還沒寫。/);
	assert.match(note, /### 帶去給館員或指導教授看的 3 件事\n\n1\. 檢索式：/);
	assert.ok(note.indexOf("## 檢索紀錄對帳") < note.indexOf("## 🩺 檢索健康檢查"));
	// Nothing moved: Scholar stays in the database column, identified is the tag count, no issue raised
	assert.match(note, /PubMed \(n = 3\)<br\/>Google Scholar \(n = 1\)/);
	assert.equal(out.result.other, null);
	assert.equal(out.result.counts.identified, 4);
	assert.ok(!out.result.issues.some(i => /^(singleDatabase|scholarAsDatabase)$/.test(i.code)));
	// Notion (vault set): the same card, the stop-reason line from the vault
	let page = [...env.notion.pages.values()].at(-1);
	assert.match(JSON.stringify(page.children), /🩺 檢索健康檢查/);
	assert.match(JSON.stringify(page.children), /停止搜尋的理由：還沒寫。請在 Obsidian 的 PRISMA 筆記屬性 search_stop_reason 寫下來。/);
	assert.doesNotMatch(JSON.stringify(page.children), /這份筆記的屬性/);

	// The user writes the stop reason in Obsidian, then chases citations (a 「… 引文追蹤」 note) and regenerates
	let reason = "search_stop_reason: \"兩次更新檢索都沒有新的納入研究：與指導教授討論後停止\"";
	fs.writeFileSync(notePath, note.replace("search_stop_reason: \"\"", reason));
	fs.writeFileSync(path.join(env.vault, "Zotero", "Reviews", "照護經驗 引文追蹤.md"), "---\ntitle: \"x\"\nzotero_collection: \"library/collections/COLL1\"\n---\n# x\n");
	await ZB.screening.generateReport(collection);
	let note2 = fs.readFileSync(notePath, "utf8");
	assert.equal(note2.match(/^search_stop_reason: .*$/gm).join("\n"), reason, "kept byte for byte, not duplicated");
	assert.match(note2, /^search_health_flags: 3$/m);
	assert.doesNotMatch(note2, /還沒有引文追蹤的紀錄/);
	assert.match(note2, /\n停止搜尋的理由（你寫的）：兩次更新檢索都沒有新的納入研究：與指導教授討論後停止\n/);
	await ZB.screening.generateReport(collection);
	assert.equal(fs.readFileSync(notePath, "utf8").match(/^search_stop_reason: .*$/gm).join("\n"), reason);
	// The progress report's line reads both keys
	let r = ZB.progressReport.reviewRecord(ZB.core.splitFrontmatter(note2).frontmatter, "Zotero/Reviews/照護經驗.md");
	assert.deepEqual([r.healthFlags, r.stopReason], [3, "兩次更新檢索都沒有新的納入研究：與指導教授討論後停止"]);

	// Off (設定 → 篩選): no card, the flags key left as it was
	env.prefStore["extensions.zotero-bridge.screening.healthCheck"] = false;
	await ZB.screening.generateReport(collection);
	let note3 = fs.readFileSync(notePath, "utf8");
	assert.doesNotMatch(note3, /檢索健康檢查/);
	assert.match(note3, /^search_health_flags: 3$/m);
	assert.equal(note3.match(/^search_stop_reason: .*$/gm).join("\n"), reason);
	// A new note with the check off gets neither key
	let other = env.addCollection(2, "另一個回顧", [paper(env, 9, { tags: ["來源/PubMed"] })]);
	await ZB.screening.generateReport(other);
	let fresh = fs.readFileSync(path.join(env.vault, "Zotero", "Reviews", "另一個回顧.md"), "utf8");
	assert.doesNotMatch(fresh, /search_stop_reason|search_health_flags|檢索健康檢查/);
	assert.deepEqual(env.errors, []);
});
