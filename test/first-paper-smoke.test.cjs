// What the start window needs from a sync (main.js): PDFs without a reference are named with the words of Zotero's own
// menu, a sync that wrote a note says so (setup.noteWritten), a quiet sync hands its errors back without a window, and
// a plain notes folder that became an Obsidian vault is asked about once; Notion that is only half connected or refuses
// never costs the student the note; the note of a spare becomes the found paper's (main.handOver()). Loads bootstrap.js into a mocked Zotero.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const RECORDS = require("../content/records.js");

const ROOT = path.join(__dirname, "..");
const P = "extensions.zotero-bridge.";

async function setup({ menu = "取得屬性資料" } = {}) {
	let notes = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-first-smoke-"));
	let items = new Map();
	let lines = [];
	let asked = [];
	let written = 0;
	let prefs = {
		[P + "obsidian.vaultPath"]: notes, [P + "notes.app"]: "folder", [P + "obsidian.structure"]: "flat", [P + "obsidian.folder"]: "",
		[P + "obsidian.filenameFormat"]: "authorYearTitle", [P + "routing.rules"]: "[]", [P + "dashboard.autoUpdate"]: false,
	};
	class Item {
		constructor(itemType, fields = {}) {
			Object.assign(this, { id: items.size + 1, itemType, fields, libraryID: 1, deleted: false, tags: [], version: 0, dateAdded: "2024-05-01 08:00:00", dateModified: "2024-05-02 08:00:00" });
			this.key = `KEY${this.id}`;
			items.set(this.id, this);
		}
		isRegularItem() { return this.itemType === "journalArticle"; }
		isNote() { return false; }
		isPDFAttachment() { return this.itemType === "attachment"; }
		isFileAttachment() { return this.itemType === "attachment"; }
		getField(f) { return this.fields[f] || ""; }
		getCreatorsJSON() { return [{ lastName: "Smith", creatorType: "author" }]; }
		getTags() { return this.tags.map(tag => ({ tag })); }
		addTag(t) { this.tags.push(t); }
		removeTag() {}
		getCollections() { return []; }
		getAttachments() { return []; }
		getNotes() { return []; }
		getAnnotations() { return []; }
		getItemTypeIconName() { return this.itemType; }
		async saveTx() { return this.id; }
	}
	let context = vm.createContext({
		console, TextDecoder, clearTimeout, setTimeout: (fn, ms, ...args) => { let t = setTimeout(fn, ms, ...args); if (ms >= 1000) t.unref(); return t; },
		fetch: async () => { throw new Error("no network"); },
		DOMParser: new JSDOM("").window.DOMParser,
		Components: { interfaces: { nsIFile: {}, nsILoginInfo: {} }, Constructor: function () { return function () {}; } },
		PathUtils: { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) },
		IOUtils: {
			exists: async p => fs.existsSync(p), read: p => fsp.readFile(p), readUTF8: p => fsp.readFile(p, "utf8"), writeUTF8: (p, t) => fsp.writeFile(p, t),
			move: (from, to) => fsp.rename(from, to), remove: p => fsp.rm(p, { force: true }),
			makeDirectory: p => fsp.mkdir(p, { recursive: true }), getChildren: async p => (await fsp.readdir(p)).map(n => path.join(p, n)),
			stat: async (p) => { let st = await fsp.stat(p); return { path: p, type: st.isDirectory() ? "directory" : "regular", size: st.size }; },
		},
		Services: {
			scriptloader: { loadSubScript: (url) => { let f = url.replace("file://", ""); vm.runInContext(fs.readFileSync(f, "utf8"), context, { filename: f }); } },
			prompt: { confirm: () => true, alert() {} }, dirsvc: { get: () => { throw new Error("none"); } }, logins: { searchLoginsAsync: async () => [] },
		},
		Zotero: {
			Item, logError() {}, debug() {}, getString: key => (key === "pane.items.menu.recognizeDocument" ? menu : key),
			Prefs: { get: k => prefs[k], set: (k, v) => { prefs[k] = v; }, clear: (k) => { delete prefs[k]; } },
			MenuManager: { registerMenu: o => o.menuID, unregisterMenu() {} }, Notifier: { registerObserver: () => "o", unregisterObserver() {} },
			ItemPaneManager: { registerSection: o => o.paneID, unregisterSection() {} }, PreferencePanes: { register: async () => "p" },
			getMainWindows: () => [], getMainWindow: () => ({}), Styles: { get: () => null }, Groups: { getGroupIDFromLibraryID: () => null },
			Collections: { get: ids => (Array.isArray(ids) ? [] : null), getByParent: () => [] },
			Libraries: { get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [{ libraryID: 1, libraryType: "user", name: "My Library" }] },
			Items: { get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)), exists: id => items.has(id), getByLibraryAndKey: () => false, getAll: async () => [...items.values()] },
			ProgressWindow: class {
				constructor() { this.ItemProgress = class { setText() {} setProgress() {} setError() {} }; lines.push("window"); }
				changeHeadline() {}
				addDescription(t) { lines.push(t); }
				show() {}
				startCloseTimer() {}
			},
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	await vm.runInContext(`startup({ id: "zb", version: "0", rootURI: ${JSON.stringify("file://" + ROOT + "/")} })`, context);
	let { ZB } = context;
	ZB.setup.noteWritten = () => written++;
	ZB.main.runtime.askObsidian = (text) => { asked.push(text); return ZB.main.runtime.answer; };
	return {
		ZB, notes, prefs, asked, context, Item, paper: () => new Item("journalArticle", { title: "Falls", year: "2020" }), pdf: () => new Item("attachment"),
		// The question about Obsidian comes after the run
		sync: async (list, action = {}) => {
			let result = await ZB.main.run(list, Object.assign({ targets: ["obsidian"], ai: "reuse" }, action));
			await new Promise(resolve => setTimeout(resolve, 20));
			return result;
		},
		lines: () => lines.splice(0), written: () => written,
	};
}

test("a PDF without a reference: named with Zotero's own menu words, alone or next to papers that did sync", async () => {
	let env = await setup();
	await env.sync([env.pdf()]);
	assert.deepEqual(env.lines(), ["window", "這個 PDF 還沒有書目。按右鍵 →「取得屬性資料」，再同步一次。"]);
	assert.equal(env.written(), 0);
	await env.sync([env.pdf(), env.pdf(), env.paper()]);
	let lines = env.lines();
	assert.equal(lines.filter(l => l === "window").length, 1);
	assert.equal(lines.at(-1), "有 2 個 PDF 還沒有書目。選取它們，按右鍵 →「取得屬性資料」，再同步一次。");
	await env.sync([env.pdf()], { silent: true });
	await env.sync([env.pdf()], { quiet: true });
	assert.deepEqual(env.lines(), [], "automatic work and the start window say nothing here");
	env = await setup({ menu: "Another name" });
	await env.sync([env.pdf()]);
	assert.match(env.lines()[1], /「Another name」/);
});

test("quiet: the note without any window, and the start window hears of it; a failure comes back as its reason", async () => {
	let env = await setup();
	let item = env.paper();
	let result = await env.sync([item], { quiet: true });
	assert.equal(result.ok, 1);
	assert.ok(fs.existsSync(path.join(env.notes, "Smith 2020 - Falls.md")));
	assert.equal(env.written(), 1);
	env.context.IOUtils.writeUTF8 = async () => { throw new Error("disk full"); };
	item.fields.abstractNote = "changed";
	result = await env.sync([item], { quiet: true });
	assert.equal(result.ok, 0);
	assert.match(result.errors[0], /disk full/);
	assert.equal(env.written(), 1, "nothing written, nothing reported");
	assert.deepEqual(env.lines(), []);
});

test("a Notion token without a database: the file is written and nothing is wrong; a database that refuses: written, with the reason", async () => {
	let env = await setup();
	env.ZB.secrets.get = async name => (name === "notionToken" ? "ntn_test" : "");
	let both = { targets: ["notion", "obsidian"], quiet: true };
	let result = await env.sync([env.paper()], both);
	assert.deepEqual([result.ok, result.errors.length, env.written()], [1, 0, 1]);
	env.prefs[P + "notion.database"] = "0123456789abcdef0123456789abcdef";
	let other = env.paper();
	other.fields.title = "Balance";
	result = await env.sync([other], both);
	assert.deepEqual([result.ok, result.written, env.written()], [0, 1, 2], "the student has a note");
	assert.match(result.errors[0], /Notion/);
	assert.ok(fs.existsSync(path.join(env.notes, "Smith 2020 - Balance.md")));
});

test("two computers share the notes, one has an AI key: neither rewrites what the other wrote", async () => {
	let env = await setup();
	let item = env.paper();
	await env.sync([item]);
	let file = path.join(env.notes, "Smith 2020 - Falls.md");
	let text = fs.readFileSync(file, "utf8");
	assert.match(text, /產生 AI 筆記：/);
	env.ZB.secrets.get = async name => (name === "anthropicKey" ? "key" : "");
	await env.sync([item]);
	assert.equal(fs.readFileSync(file, "utf8"), text);
});

test("handOver(): the spare's file, evidence note and Notion page become the found paper's, with what the student wrote; a sync that waited follows, too", async () => {
	let env = await setup();
	let spare = env.paper();
	await env.sync([spare]);
	let [name] = fs.readdirSync(env.notes).filter(f => f.endsWith(".md"));
	fs.appendFileSync(path.join(env.notes, name), "\n我的想法：樣本太小。\n");
	let records = path.join(env.notes, "ZotMax", "Records");
	fs.mkdirSync(records, { recursive: true });
	fs.writeFileSync(path.join(records, "one.md"), RECORDS.note({ id: "evidence-one", type: "evidence", project: "library/collections/A", name: "碩論", time: 1, text: "我的一句", source: `library/${spare.key}`, paper: "scan 01" }));
	let calls = [];
	let pages = [{ id: "page-1", key: `library/${spare.key}` }];
	let down = false;
	let json = body => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(body) });
	env.context.fetch = async (url, init) => {
		let p = url.replace("https://api.notion.com/v1/", "");
		calls.push({ method: init.method, path: p, body: init.body && JSON.parse(init.body) });
		if (p.startsWith("databases/")) return json({ object: "database", data_sources: [{ id: "ds" }] });
		if (p === "data_sources/ds") return json({ properties: { Name: { id: "t", type: "title" }, "Zotero Key": { id: "k", type: "rich_text" } } });
		if (p === "data_sources/ds/query") {
			let { filter } = JSON.parse(init.body);
			let keys = (filter.or || [filter]).map(f => f.rich_text.equals);
			return json({ results: pages.filter(page => keys.includes(page.key)), has_more: false });
		}
		if (p === "pages") pages.push({ id: `page-${pages.length + 1}` });
		if (/^pages/.test(p) && init.body) {
			let page = p === "pages" ? pages.at(-1) : pages.find(x => p === `pages/${x.id}`);
			let { properties, in_trash: trashed } = JSON.parse(init.body);
			if (trashed) page.trashed = true;
			if (properties && properties["Zotero Key"]) page.key = properties["Zotero Key"].rich_text[0].text.content;
			return json({ id: page.id, url: "https://notion.example/1" });
		}
		return json({ id: "x", results: [], has_more: false });
	};
	let answer = env.context.fetch;
	env.context.fetch = (...args) => (down ? Promise.reject(new Error("offline")) : answer(...args));
	env.ZB.secrets.get = async key => (key === "notionToken" ? "ntn_test" : "");
	env.prefs[P + "notion.database"] = "0123456789abcdef0123456789abcdef";
	let found = new env.Item("journalArticle", { title: "Falls in elders", year: "2021" });
	env.context.Zotero.Items.getByLibraryAndKey = (libraryID, key) => (key === found.key ? found : false);
	env.context.Zotero.Libraries.userLibraryID = 1;
	// Notion can't be reached while the note changes hands, and the spare is in the trash
	down = true;
	await env.ZB.main.handOver(`library/${spare.key}`, `library/${found.key}`);
	spare.deleted = true;
	let both = { targets: ["notion", "obsidian"], quiet: true };
	assert.equal((await env.sync([found], both)).ok, 0);
	down = false;
	await env.ZB.main.archiveItems([`library/${spare.key}`]);
	assert.ok(!pages[0].trashed, "what the student wrote on that page is not thrown away");
	// Asked for the spare; its reference arrived meanwhile
	env.ZB.firstPaper.current = item => (item === spare ? found : item);
	await env.sync([spare], both);
	assert.deepEqual(pages.map(p => [p.id, p.key]), [["page-1", `library/${found.key}`]], "the same page, not a second one");
	assert.equal(env.prefs[P + "notion.handOver"], "{}", "done");
	let record = RECORDS.parse(fs.readFileSync(path.join(records, "one.md"), "utf8"));
	assert.deepEqual([record.source, record.paper, record.text], [`library/${found.key}`, "Smith（2021）", "我的一句"]);
	let files = fs.readdirSync(env.notes).filter(f => f.endsWith(".md"));
	assert.deepEqual(files, ["Smith 2021 - Falls in elders.md"], "one note, under its new name");
	assert.match(fs.readFileSync(path.join(env.notes, files[0]), "utf8"), /我的想法：樣本太小。/);
});

test("the plain notes folder became an Obsidian vault: asked once after a sync, changed only with a yes", async () => {
	let env = await setup();
	let item = env.paper();
	await env.sync([item]);
	assert.deepEqual(env.asked, [], "not a vault");
	fs.mkdirSync(path.join(env.notes, ".obsidian"));
	await env.sync([item], { silent: true });
	await env.sync([item], { quiet: true });
	assert.deepEqual(env.asked, [], "automatic work never asks");
	await env.sync([item]);
	await env.sync([item]);
	assert.deepEqual(env.asked, ["這個資料夾已經在用 Obsidian。以後直接用 Obsidian 打開筆記嗎？"]);
	assert.equal(env.prefs[P + "notes.app"], "folder", "no stays no");
	env.prefs[P + "notes.vaultAsked"] = "";
	env.ZB.main.runtime.answer = true;
	await env.sync([item]);
	assert.equal(env.prefs[P + "notes.app"], "obsidian");
});
