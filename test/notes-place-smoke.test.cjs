// The notes place (design 1.0.0 §2.2, §2.3): with nothing set, 同步 keeps the AI note under the Zotero item and
// writes no file; a command that needs a folder asks once (main.notesPlace) and, accepted, uses a plain folder
// (notes.app "folder", the path in obsidian.vaultPath); in folder mode there is no .base file, notes open as files
// (main.openNote) and the item pane gets file paths (main.noteLinks). Loads bootstrap.js into a mocked Zotero.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const { AI_MD } = require("./fixtures.cjs");

const ROOT = path.join(__dirname, "..");
const ROOT_URI = "file://" + ROOT + "/";
const P = "extensions.zotero-bridge.";
const ZOTERO_ONLY = "還沒設定筆記位置：AI 筆記存在 Zotero 條目底下（右側 ZotMax 面板 →「重點」）。要存成 Markdown 檔：設定 → ZotMax → 同步。";

// The AI provider (Anthropic's Messages API shape); every request is logged
function aiFetch(log) {
	return async (url, init) => {
		let body = init && init.body ? JSON.parse(init.body) : undefined;
		log.push({ url, body });
		let ok = json => ({ status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(json) });
		if (url.startsWith("https://api.anthropic.com/")) {
			return ok({
				stop_reason: "end_turn", content: [{ type: "text", text: AI_MD }],
				usage: { input_tokens: 1000, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
			});
		}
		return { status: 404, ok: false, headers: { get: () => null }, text: async () => "{}" };
	};
}

function makeEnv({ prefs = {}, home }) {
	let items = new Map();
	let nextID = 100;
	let descriptions = [];
	let progressLines = [];
	let errors = [];
	let launched = [];
	let alerts = [];

	class MockItem {
		constructor(type, fields = {}) {
			this.id = nextID++;
			this.key = fields.key || `KEY${this.id}`;
			this.itemType = type;
			this.libraryID = 1;
			this.deleted = false;
			this.parentID = null;
			this.fields = fields;
			this.tags = [];
			this.children = [];
			this.annotations = [];
			this.noteHTML = "";
			this.dateAdded = "2024-05-01 08:00:00";
			this.dateModified = "2024-05-02 08:00:00";
			this.version = 0;
			items.set(this.id, this);
		}
		get parentItem() { return this.parentID ? items.get(this.parentID) : undefined; }
		isRegularItem() { return !["note", "attachment", "annotation"].includes(this.itemType); }
		isNote() { return this.itemType === "note"; }
		isFileAttachment() { return this.itemType === "attachment"; }
		isPDFAttachment() { return this.itemType === "attachment"; }
		get attachmentContentType() { return "application/pdf"; }
		get attachmentText() { return Promise.resolve(this.fields.fulltext || ""); }
		getField(f) { return this.fields[f] || ""; }
		getCreatorsJSON() { return this.fields.creators || []; }
		getTags() { return this.tags.map(tag => ({ tag })); }
		addTag(t) { this.tags.push(t); }
		removeTag(t) { this.tags = this.tags.filter(x => x !== t); }
		getCollections() { return []; }
		getAttachments() { return this.children.filter(id => items.get(id).itemType === "attachment"); }
		getNotes() { return this.children.filter(id => items.get(id).itemType === "note"); }
		getAnnotations() { return this.annotations; }
		getNote() { return this.noteHTML; }
		setNote(h) { this.noteHTML = h; }
		getNoteTitle() { return "note"; }
		getItemTypeIconName() { return this.itemType; }
		async saveTx() {
			if (this.parentID && !items.get(this.parentID).children.includes(this.id)) items.get(this.parentID).children.push(this.id);
			return this.id;
		}
	}

	let prefStore = Object.assign({ [P + "obsidian.structure"]: "flat" }, prefs);
	let Zotero = {
		Prefs: { get: k => prefStore[k], set: (k, v) => { prefStore[k] = v; }, clear: (k) => { delete prefStore[k]; } },
		MenuManager: { registerMenu: o => o.menuID, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: o => o.paneID, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [],
		getMainWindow: () => ({}),
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			exists: id => items.has(id),
			getByLibraryAndKey: (libraryID, key) => [...items.values()].find(i => i.libraryID === libraryID && i.key === key) || false,
			getAll: async (libraryID, onlyTopLevel) => [...items.values()].filter(i => !i.deleted && (!onlyTopLevel || !i.parentID)),
		},
		Libraries: {
			get: () => ({ libraryType: "user", name: "My Library", waitForDataLoad: async () => {} }),
			getAll: () => [{ libraryID: 1, libraryType: "user", name: "My Library", waitForDataLoad: async () => {} }],
		},
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: { get: ids => (Array.isArray(ids) ? [] : null), getByParent: () => [] },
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
			startCloseTimer(ms) { this.closeMs = ms; }
		},
		launchFile: p => launched.push({ file: p }),
		launchURL: u => launched.push({ url: u }),
		logError: e => errors.push(e),
		debug: () => {},
	};
	Zotero.Item = MockItem;

	let IOUtils = {
		exists: async p => fs.existsSync(p),
		readUTF8: async p => fsp.readFile(p, "utf8"),
		writeUTF8: async (p, t) => fsp.writeFile(p, t, "utf8"),
		makeDirectory: async p => fsp.mkdir(p, { recursive: true }),
		remove: async p => fsp.rm(p, { force: true }),
		read: async p => new Uint8Array(await fsp.readFile(p)),
		getChildren: async p => (await fsp.readdir(p)).map(name => path.join(p, name)),
		stat: async (p) => {
			let st = await fsp.stat(p);
			return { path: p, type: st.isDirectory() ? "directory" : "regular", size: st.size };
		},
		move: async (from, to) => fsp.rename(from, to),
	};
	let PathUtils = { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) };

	let context = vm.createContext({
		Zotero, IOUtils, PathUtils, fetch: aiFetch([]), console, TextDecoder,
		Components: { interfaces: { nsIFile: {}, nsILoginInfo: {} }, Constructor: function () { return function () {}; } },
		DOMParser: new JSDOM("").window.DOMParser,
		// Long timers (startup checks, debounces) never keep the test process alive
		setTimeout: (fn, ms, ...args) => {
			let t = setTimeout(fn, ms, ...args);
			if (ms >= 1000 && t.unref) t.unref();
			return t;
		},
		clearTimeout,
		Services: {
			scriptloader: {
				loadSubScript: (url) => {
					let file = url.replace("file://", "");
					vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
				},
			},
			prompt: {
				confirm: () => true,
				alert: (win, title, text) => alerts.push({ title, text }),
			},
			// Windows 文件 / macOS ~/Documents: the test's temp folder
			dirsvc: {
				get: (key) => {
					if (key === "Docs") return { path: home };
					throw new Error(`no ${key}`);
				},
			},
			logins: {
				searchLoginsAsync: async () => [],
				addLoginAsync: async l => l,
				modifyLoginAsync: async () => {},
				removeLoginAsync: async () => {},
			},
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return { context, Zotero, MockItem, items, prefStore, descriptions, progressLines, errors, launched, alerts };
}

/** Started with the AI on (Claude, a key) and nothing else set; `log` gets every network request. */
async function setup({ prefs = {}, log = [] } = {}) {
	let home = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-home-"));
	let env = makeEnv({
		home,
		prefs: Object.assign({
			[P + "llm.enabled"]: true,
			[P + "llm.provider"]: "anthropic",
			[P + "llm.anthropicKey"]: "sk-ant-test",
			[P + "llm.fullTextLimit"]: "0",
			[P + "routing.rules"]: "[]",
			[P + "obsidian.folder"]: "",
			[P + "obsidian.filenameFormat"]: "authorYearTitle",
			[P + "dashboard.autoUpdate"]: false,
		}, prefs),
	});
	env.context.fetch = aiFetch(log);
	await vm.runInContext(`startup({ id: "zb", version: "0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	let ZB = env.context.ZB;
	// The dialog: answered by the test, every question recorded
	env.prompts = [];
	env.answers = [];
	env.picked = null;
	ZB.main.runtime.prompt = (win, title, text) => {
		env.prompts.push({ title, text });
		return env.answers.length ? env.answers.shift() : "cancel";
	};
	ZB.main.runtime.pickFolder = async () => env.picked;
	env.home = home;
	env.log = log;
	env.ZB = ZB;
	return env;
}

function paper(env, fields = {}) {
	return new env.MockItem("journalArticle", Object.assign({
		title: "Falls in elders", year: "2020", abstractNote: "Abstract", creators: [{ lastName: "Smith", creatorType: "author" }],
	}, fields));
}

const aiNotes = (env, item) => item.getNotes().map(id => env.items.get(id).getNote()).filter(h => /AI 文獻筆記|zotero-bridge/i.test(h));
const filesIn = dir => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).sort() : []);
const DEFAULT_FOLDER = env => path.join(env.home, "ZotMax 筆記");

test("nothing set: 同步 keeps the AI note under the Zotero item, writes no file and says where it went; no question", async () => {
	let env = await setup();
	let { ZB } = env;
	assert.equal(ZB.main.defaultNotesFolder(), DEFAULT_FOLDER(env));
	let item = paper(env);
	await ZB.commands.get("sync").run({ surface: "item", items: [item] });
	assert.equal(env.log.filter(r => r.url.startsWith("https://api.anthropic.com/")).length, 1, "one AI call");
	assert.equal(aiNotes(env, item).length, 1, "the AI child note is saved");
	assert.deepEqual(env.prompts, [], "the AI-notes 同步 never asks for a folder");
	assert.equal(env.descriptions.at(-1), ZOTERO_ONLY);
	assert.deepEqual(filesIn(env.home), [], "no file anywhere");
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], undefined);
	assert.equal(env.prefStore[P + "notes.app"], undefined);
	assert.deepEqual(env.alerts, []);
	assert.deepEqual(env.errors, []);
});

test("no AI key: 同步 still writes the note and says the AI is missing; only 重新產生 opens the window to connect it; with a key the next 同步 adds the AI note", async () => {
	let env = await setup({ prefs: { [P + "llm.anthropicKey"]: "" } });
	let { ZB } = env;
	let item = paper(env);
	// Nowhere to write yet: the folder question, not an API-key message
	env.answers = ["use"];
	await ZB.commands.get("sync").run({ surface: "item", items: [item] });
	assert.equal(env.prompts.length, 1);
	assert.ok(filesIn(DEFAULT_FOLDER(env)).some(f => /Falls in elders\.md$/.test(f)), String(filesIn(DEFAULT_FOLDER(env))));
	assert.equal(env.descriptions.at(-1), "AI 還沒接上，這次先整理書目、摘要和你的劃線。");
	assert.deepEqual(env.log, [], "no AI call");
	let n = env.descriptions.length;
	await ZB.main.run([item], { targets: ["obsidian"], ai: "missing", silent: true, background: true });
	assert.equal(env.descriptions.length, n, "auto-sync doesn't nag about the key");
	let asked = [];
	ZB.setup.needAI = (win, opts) => { asked.push([opts.purpose, opts.item === item]); };
	await ZB.main.run([item], { targets: ["obsidian"], ai: "missing" });
	await ZB.main.run([item], { targets: ["obsidian"], ai: "regenerate", silent: true });
	assert.deepEqual(asked, [], "a sync and work nobody asked for never open a window");
	n = env.descriptions.length;
	await ZB.main.run([item], { targets: ["obsidian"], ai: "regenerate" });
	assert.deepEqual(asked, [["note", true]]);
	assert.equal(env.descriptions.length, n, "the window says it, no notification on top");
	await ZB.secrets.set("anthropicKey", "sk-ant-test");
	await ZB.main.run([item], { targets: ["obsidian"], ai: "missing" });
	assert.equal(aiNotes(env, item).length, 1);
	assert.deepEqual(env.errors, []);
});

test("nothing set: a silent run (auto-sync, refresh, batch callback) makes no AI call; an empty target list returns quietly", async () => {
	let env = await setup();
	let { ZB } = env;
	let item = paper(env);
	await ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "missing", silent: true });
	await ZB.main.run([item], { targets: [], ai: "reuse" });
	assert.deepEqual(env.log, [], "no network");
	assert.deepEqual(aiNotes(env, item), []);
	assert.deepEqual(env.prompts, []);
	assert.deepEqual(env.descriptions, []);
	assert.deepEqual(env.alerts, []);
	assert.deepEqual(env.errors, []);
});

test("nothing set: 同步但不呼叫 AI asks once; 用這個資料夾 creates it, sets the prefs and writes the note there", async () => {
	let env = await setup();
	let { ZB } = env;
	let item = paper(env);
	env.answers.push("use");
	await ZB.commands.get("sync-no-ai").run({ surface: "item", items: [item] });
	assert.equal(env.prompts.length, 1);
	let [prompt] = env.prompts;
	assert.equal(prompt.text, `文獻筆記要存成 Markdown 檔，放在電腦裡的一個資料夾。你還沒有設定筆記位置：要用一般資料夾「${DEFAULT_FOLDER(env)}」嗎？`
		+ "之後裝了 Obsidian，用「開啟資料夾為儲存庫」打開這個資料夾就好（設定 → ZotMax → 同步）。");
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], DEFAULT_FOLDER(env));
	assert.equal(env.prefStore[P + "notes.app"], "folder");
	assert.ok(fs.statSync(DEFAULT_FOLDER(env)).isDirectory());
	let files = filesIn(DEFAULT_FOLDER(env));
	assert.ok(files.includes("Smith 2020 - Falls in elders.md"), files.join(", "));
	// Folder mode: no Obsidian Base file
	assert.ok(!files.some(f => f.endsWith(".base")), files.join(", "));
	assert.deepEqual(env.log, [], "no AI call");
	assert.notEqual(env.descriptions.at(-1), ZOTERO_ONLY);

	// The next run doesn't ask again
	await ZB.commands.get("sync-no-ai").run({ surface: "item", items: [item] });
	assert.equal(env.prompts.length, 1);
	assert.deepEqual(env.errors, []);
});

test("nothing set: 選別的資料夾… uses the picked folder; 取消 (or no folder picked) changes nothing", async () => {
	let env = await setup();
	let { ZB } = env;
	let item = paper(env);
	// Cancelled
	env.answers.push("cancel");
	await ZB.commands.get("sync-no-ai").run({ surface: "item", items: [item] });
	assert.equal(env.prompts.length, 1);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], undefined);
	assert.equal(env.prefStore[P + "notes.app"], undefined);
	assert.deepEqual(filesIn(env.home), []);
	// The picker closed without a folder
	env.answers.push("pick");
	env.picked = null;
	await ZB.commands.get("sync-no-ai").run({ surface: "item", items: [item] });
	assert.equal(env.prompts.length, 2);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], undefined);
	assert.deepEqual(filesIn(env.home), []);
	// A folder picked
	let picked = path.join(env.home, "論文筆記");
	env.answers.push("pick");
	env.picked = picked;
	await ZB.commands.get("sync-no-ai").run({ surface: "item", items: [item] });
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], picked);
	assert.equal(env.prefStore[P + "notes.app"], "folder");
	assert.ok(filesIn(picked).includes("Smith 2020 - Falls in elders.md"));
	assert.equal(fs.existsSync(DEFAULT_FOLDER(env)), false);
	assert.deepEqual(env.alerts, []);
	assert.deepEqual(env.errors, []);
});

test("notesPlace: a folder set never asks; ask: false never asks; Notion and readsNotes add their sentences", async () => {
	let env = await setup({ prefs: { [P + "notion.token"]: "ntn_test" } });
	let { ZB } = env;
	// Nothing set and ask: false → null, no question
	assert.equal(await ZB.main.notesPlace("進度報告", { purpose: "進度報告", ask: false }), null);
	assert.deepEqual(env.prompts, []);
	// Notion configured, a feature that reads the notes: both sentences; cancelled → null
	env.answers.push("cancel");
	assert.equal(await ZB.main.notesPlace("進度報告", { purpose: "進度報告", readsNotes: true }), null);
	let [prompt] = env.prompts;
	assert.equal(prompt.title, "進度報告");
	assert.ok(prompt.text.startsWith("進度報告要存成 Markdown 檔"), prompt.text);
	assert.match(prompt.text, /之後同步時，文獻筆記也會在這裡存一份 Markdown。/);
	assert.match(prompt.text, /進度報告讀的是資料夾裡的文獻筆記：先同步這個分類（同步但不呼叫 AI）再回來。/);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], undefined);
	// Accepted → the settings, in folder mode
	env.answers.push("use");
	let settings = await ZB.main.notesPlace("進度報告", { purpose: "進度報告" });
	assert.equal(settings.vaultPath, DEFAULT_FOLDER(env));
	assert.equal(settings.app, "folder");
	// A folder set: the settings at once, no question, whatever ask says
	let before = env.prompts.length;
	assert.equal((await ZB.main.notesPlace("PRISMA", { purpose: "PRISMA 流程圖" })).vaultPath, DEFAULT_FOLDER(env));
	assert.equal((await ZB.main.notesPlace("PRISMA", { ask: false })).vaultPath, DEFAULT_FOLDER(env));
	assert.equal(env.prompts.length, before);

	// An Obsidian vault set: never asks either, and app stays obsidian
	let vaultEnv = await setup({ prefs: { [P + "obsidian.vaultPath"]: env.home } });
	let s = await vaultEnv.ZB.main.notesPlace("PRISMA", { purpose: "PRISMA 流程圖" });
	assert.equal(s.vaultPath, env.home);
	assert.equal(s.app, "obsidian");
	assert.deepEqual(vaultEnv.prompts, []);
	// Without Notion the Notion sentence is not there
	let plain = await setup();
	plain.answers.push("cancel");
	await plain.ZB.main.notesPlace("PRISMA", { purpose: "PRISMA 流程圖" });
	assert.doesNotMatch(plain.prompts[0].text, /也會在這裡存一份/);
	assert.doesNotMatch(plain.prompts[0].text, /先同步這個分類/);
	assert.deepEqual(env.errors, []);
});

test("folder mode: no .base file even when asked for, openNote launches the file, noteLinks returns the file path", async () => {
	let home = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-folder-"));
	let env = await setup({ prefs: {
		[P + "obsidian.vaultPath"]: home, [P + "notes.app"]: "folder", [P + "obsidian.createBase"]: true,
		[P + "obsidian.vaultName"]: "Notes",
	} });
	let { ZB } = env;
	let item = paper(env);
	await ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "missing" });
	let files = filesIn(home);
	assert.ok(files.includes("Smith 2020 - Falls in elders.md"), files.join(", "));
	assert.ok(!files.some(f => f.endsWith(".base")), files.join(", "));
	assert.equal(aiNotes(env, item).length, 1);
	assert.notEqual(env.descriptions.at(-1), ZOTERO_ONLY);
	assert.deepEqual(env.prompts, []);

	// openNote: the file itself (.md added when missing, kept when there)
	let settings = await ZB.main.readSettings();
	assert.equal(settings.app, "folder");
	assert.equal(ZB.main.openNote(settings, "40 寫作/進度報告"), path.join(home, "40 寫作", "進度報告.md"));
	assert.equal(ZB.main.openNote(settings, "Smith 2020 - Falls in elders.md"), path.join(home, "Smith 2020 - Falls in elders.md"));
	assert.equal(ZB.main.openNote(settings, "地圖.canvas"), path.join(home, "地圖.canvas"));
	assert.equal(ZB.main.openNote(settings, ""), "");
	assert.deepEqual(env.launched, [
		{ file: path.join(home, "40 寫作", "進度報告.md") },
		{ file: path.join(home, "Smith 2020 - Falls in elders.md") },
		{ file: path.join(home, "地圖.canvas") },
	]);

	// noteLinks: the file path instead of an obsidian:// link
	let links = await ZB.main.noteLinks(item);
	assert.equal(links.app, "folder");
	assert.equal(links.found, true);
	assert.equal(links.file, path.join(home, "Smith 2020 - Falls in elders.md"));
	assert.equal(links.obsidian, "");

	// Back to Obsidian: the obsidian:// link, and openNote launches the URL
	env.prefStore[P + "notes.app"] = "obsidian";
	let obsidian = await ZB.main.noteLinks(item);
	assert.equal(obsidian.app, "obsidian");
	assert.equal(obsidian.file, "");
	assert.match(obsidian.obsidian, /^obsidian:\/\/open\?vault=Notes&file=/);
	let url = ZB.main.openNote(await ZB.main.readSettings(), "40 寫作/進度報告");
	assert.match(url, /^obsidian:\/\/open\?vault=Notes&file=40/);
	assert.deepEqual(env.launched.at(-1), { url });
	assert.deepEqual(env.errors, []);
});

test("an Obsidian vault (the 0.44.0 profile): the .base file is still written and nothing asks", async () => {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-vault-"));
	let env = await setup({ prefs: { [P + "obsidian.vaultPath"]: vault, [P + "obsidian.createBase"]: true } });
	let item = paper(env);
	await env.ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "none" });
	let files = filesIn(vault);
	assert.ok(files.includes("Smith 2020 - Falls in elders.md"), files.join(", "));
	assert.ok(files.some(f => f.endsWith("Zotero 文獻庫.base")), files.join(", "));
	assert.deepEqual(env.prompts, []);
	assert.deepEqual(env.errors, []);
});

// Notion's API as the sync uses it (a database with one data source, pages created by POST); pages are logged
function notionFetch(pages) {
	return async (url, init) => {
		let body = init && init.body ? JSON.parse(init.body) : undefined;
		let ok = json => ({ status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(json) });
		let p = url.replace("https://api.notion.com/v1/", "");
		if (p.startsWith("databases/")) return ok({ data_sources: [{ id: "ds-1" }] });
		if (p === "data_sources/ds-1" && init.method === "GET") {
			let props = { Name: { type: "title" } };
			for (let [k, v] of Object.entries(require("../content/notion.js").PROPERTY_SCHEMA)) props[k] = { type: Object.keys(v)[0] };
			return ok({ properties: props });
		}
		if (p === "data_sources/ds-1") return ok({});
		if (p === "data_sources/ds-1/query") return ok({ results: [], has_more: false });
		if (p === "pages" && init.method === "POST") {
			let page = { id: `page-${pages.length + 1}`, url: `https://www.notion.so/page-${pages.length + 1}`, properties: body.properties };
			pages.push(page);
			return ok(page);
		}
		if (/^pages\/[^/?]+$/.test(p)) return ok(pages.find(pg => p.endsWith(pg.id)) || {});
		if (/^blocks\/[\w-]+\/children\?/.test(p)) return ok({ results: [], has_more: false });
		if (/^blocks\/[\w-]+\/children$/.test(p)) return ok({ results: (body && body.children || [{}]).map((c, i) => ({ id: `block-${i + 1}` })) });
		return { status: 404, ok: false, headers: { get: () => null }, text: async () => JSON.stringify({ message: p }) };
	};
}

test("folder mode with Notion: the Notion page gets no obsidian:// link (Obsidian doesn't know the folder); a vault still gets one", async () => {
	for (let app of ["folder", "obsidian"]) {
		let home = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-notion-"));
		let env = await setup({ prefs: {
			[P + "obsidian.vaultPath"]: home, [P + "notes.app"]: app,
			[P + "notion.token"]: "ntn_test", [P + "notion.database"]: "https://www.notion.so/ws/Default-11111111111111111111111111111111",
		} });
		let pages = [];
		env.context.fetch = notionFetch(pages);
		let item = paper(env);
		await env.ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "none" });
		assert.ok(filesIn(home).includes("Smith 2020 - Falls in elders.md"), `${app}: ${filesIn(home).join(", ")}`);
		assert.equal(pages.length, 1, `${app}: one Notion page`);
		let link = pages[0].properties.Obsidian && pages[0].properties.Obsidian.url;
		if (app === "folder") assert.equal(link || null, null, "folder: no obsidian:// link");
		else assert.match(link, /^obsidian:\/\/open\?vault=zb-notion-/);
		assert.deepEqual(env.errors, [], app);
	}
});

test("PRISMA for several collections with no notes folder and no Notion: 取消 once stops them all (no second question)", async () => {
	let env = await setup({ prefs: { [P + "feature.screening"]: true } });
	let { ZB } = env;
	let item = paper(env);
	let cols = [1, 2, 3].map(i => ({ id: 80 + i, key: `PRISMA0${i}`, name: `回顧${i}`, libraryID: 1, getChildItems: () => [item], getChildCollections: () => [] }));
	await ZB.commands.get("prisma").run({ surface: "collection", collections: cols });
	assert.equal(env.prompts.length, 1, "one question for the three collections");
	assert.deepEqual(filesIn(DEFAULT_FOLDER(env)), [], "nothing written");
	assert.deepEqual(env.errors, []);
	await vm.runInContext("shutdown()", env.context);
});

test("nothing set: 選別的資料夾… on a folder that is already an Obsidian vault (.obsidian) keeps Obsidian mode", async () => {
	let env = await setup();
	let { ZB } = env;
	let vault = path.join(env.home, "我的 Vault");
	fs.mkdirSync(path.join(vault, ".obsidian"), { recursive: true });
	env.answers.push("pick");
	env.picked = vault;
	let settings = await ZB.main.notesPlace("ZotMax", { purpose: "測試" });
	assert.equal(settings.vaultPath, vault);
	assert.equal(env.prefStore[P + "notes.app"], "obsidian");
	// A plain folder is still folder mode
	let plain = path.join(env.home, "論文筆記");
	env.context.Zotero.Prefs.clear(P + "obsidian.vaultPath", true);
	env.answers.push("pick");
	env.picked = plain;
	await ZB.main.notesPlace("ZotMax", { purpose: "測試" });
	assert.equal(env.prefStore[P + "notes.app"], "folder");
	assert.deepEqual(env.errors, []);
	await vm.runInContext("shutdown()", env.context);
});

test("another folder: the old vault's name goes; one that refuses files is not taken and nothing is stored", async () => {
	let env = await setup({ prefs: { [P + "obsidian.vaultPath"]: "/old", [P + "obsidian.vaultName"]: "My Vault" } });
	let { ZB } = env;
	let folder = path.join(env.home, "唯讀");
	let { writeUTF8 } = env.context.IOUtils;
	env.context.IOUtils.writeUTF8 = async () => { throw new Error("read-only"); };
	await assert.rejects(ZB.main.useNotesFolder(folder), /不能寫入檔案/);
	assert.equal(ZB.main.vaultSettings().vaultPath, "/old");
	assert.equal(ZB.main.vaultSettings().vaultName, "My Vault");
	env.context.IOUtils.writeUTF8 = writeUTF8;
	folder = path.join(env.home, "New Vault");
	fs.mkdirSync(path.join(folder, ".obsidian"), { recursive: true });
	await ZB.main.useNotesFolder(folder);
	assert.deepEqual(fs.readdirSync(folder), [".obsidian"], "the trial file is gone");
	assert.equal(ZB.main.vaultSettings().vaultName, "New Vault", "links into Obsidian open the new vault");
	// The same folder again: a name given in the settings stays
	env.prefStore[P + "obsidian.vaultName"] = "Named by me";
	await ZB.main.useNotesFolder(folder);
	assert.equal(ZB.main.vaultSettings().vaultName, "Named by me");
	await vm.runInContext("shutdown()", env.context);
});

test("1.1.0 auto-writer: a background run without a notes place creates nothing (no folder, no marker); a plain folder is claimed like a vault", async () => {
	let env = await setup();
	let { ZB } = env;
	let item = paper(env);
	await ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "reuse", silent: true, background: true });
	assert.deepEqual(filesIn(env.home), [], "nothing anywhere");
	assert.equal(env.prefStore[P + "autoWriter.deviceId"], undefined, "no device id needed");
	// A plain notes folder: the first background run claims it and writes the note
	let folder = DEFAULT_FOLDER(env);
	fs.mkdirSync(folder, { recursive: true });
	env.prefStore[P + "obsidian.vaultPath"] = folder;
	env.prefStore[P + "notes.app"] = "folder";
	await ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "reuse", silent: true, background: true });
	let files = filesIn(folder);
	assert.ok(files.includes(path.join(".zotmax", "auto-writer.json")), files.join("\n"));
	assert.ok(files.some(f => f.endsWith(".md")), "the literature note");
	assert.equal((await ZB.autoWriter.state(folder)).decision, "mine");
	assert.deepEqual(env.errors, []);
});

// ---------- 1.5.2: a notes folder that is gone, an AI that fails ----------

const AI_CALLS = env => env.log.filter(r => r.url.startsWith("https://api.anthropic.com/")).length;
const GONE = dir => `找不到筆記資料夾：${dir}。可能搬走、改名，或隨身碟、雲端硬碟還沒接上。`;

/** Started with a notes folder that is set but gone; every question about it is in env.folderAsked. */
async function goneFolder({ prefs = {}, ai } = {}) {
	let gone = path.join(await fsp.mkdtemp(path.join(os.tmpdir(), "zb-gone-")), "USB", "notes");
	let env = await setup({ prefs: Object.assign({ [P + "obsidian.vaultPath"]: gone, [P + "notes.app"]: "folder" }, prefs) });
	env.gone = gone;
	env.folderAsked = [];
	env.again = false;
	env.results = [];
	env.ZB.main.runtime.askFolder = (win, title, text, decline) => {
		env.folderAsked.push({ title, text, decline });
		return env.again;
	};
	env.ZB.main.runtime.showResult = async (info) => { env.results.push(info); };
	if (ai) env.context.fetch = ai;
	return env;
}

const NOTION = { [P + "notion.token"]: "ntn_test", [P + "notion.database"]: "https://www.notion.so/ws/Default-11111111111111111111111111111111" };
/** Notion and the AI together. */
function bothFetch(env, pages) {
	let ai = aiFetch(env.log);
	let n = notionFetch(pages);
	env.context.fetch = (url, init) => (url.startsWith("https://api.anthropic.com/") ? ai : n)(url, init);
}

test("notes folder gone, 同步: asked before the AI is called; 先不同步 writes nothing, 重新選資料夾 goes on in the new one", async () => {
	let env = await goneFolder();
	let { ZB } = env;
	let item = paper(env);
	let out = await ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "missing" });
	assert.deepEqual(env.folderAsked.map(q => ({ ...q })), [{ title: "ZotMax", text: GONE(env.gone), decline: "先不同步" }]);
	assert.deepEqual([out.ok, out.failed.length, out.folderMissing, [...out.errors]], [0, 1, true, [GONE(env.gone)]]);
	assert.equal(AI_CALLS(env), 0, "no AI is paid for a note that can't be kept");
	assert.equal(fs.existsSync(env.gone), false, "nothing creates it");
	// Pick again, then no folder in the folder window: the same as 先不同步
	env.again = true;
	assert.equal((await ZB.main.run([item], { targets: ["obsidian"], ai: "missing" })).folderMissing, true);
	env.picked = path.join(env.home, "moved");
	out = await ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "missing" });
	assert.deepEqual([out.ok, out.aiMissing.length], [1, 0]);
	assert.equal(env.prefStore[P + "obsidian.vaultPath"], env.picked);
	assert.ok(filesIn(env.picked).includes("Smith 2020 - Falls in elders.md"), filesIn(env.picked).join("\n"));
	assert.equal(AI_CALLS(env), 1);
	assert.equal(fs.existsSync(env.gone), false);
	assert.deepEqual(env.results, []);
	assert.deepEqual(env.errors, []);
	// There again: no more questions
	await ZB.main.run([item], { targets: ["obsidian"], ai: "missing" });
	assert.equal(env.folderAsked.length, 3);
});

test("notes folder gone, the question itself: 重新選資料夾 and the other button; closing it declines", async () => {
	let env = await setup();
	let seen = [];
	let answer = 0;
	Object.assign(env.context.Services.prompt, {
		BUTTON_POS_0: 1, BUTTON_POS_1: 256, BUTTON_TITLE_IS_STRING: 127, BUTTON_POS_0_DEFAULT: 0,
		confirmEx: (...args) => { seen.push(args); return answer; },
	});
	let gone = path.join(env.home, "gone");
	env.picked = path.join(env.home, "new");
	env.prefStore[P + "obsidian.vaultPath"] = gone;
	let settings = await env.ZB.main.readSettings();
	assert.equal((await env.ZB.main.findFolder(settings)).vaultPath, env.picked);
	assert.deepEqual(seen[0].slice(1, 6), ["ZotMax", GONE(gone), 127 + 256 * 127, "重新選資料夾", "先不同步"]);
	answer = 1;
	env.prefStore[P + "obsidian.vaultPath"] = gone;
	assert.equal(await env.ZB.main.findFolder(settings, { decline: "先不用" }), null);
	assert.equal(seen[1][5], "先不用");
	assert.equal(await env.ZB.main.folderMissing(""), false, "none set is not a missing one");
});

test("notes folder gone, Notion set: 先不同步 still updates Notion, keeps its Obsidian link and creates no folder, whatever is written after a sync", async () => {
	let env = await goneFolder({ prefs: Object.assign({ [P + "dashboard.autoUpdate"]: true, [P + "concepts.autoUpdate"]: true, [P + "export.autoUpdate"]: true, [P + "obsidian.structure"]: "" }, NOTION) });
	let pages = [];
	bothFetch(env, pages);
	let item = paper(env);
	let out = await env.ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "missing" });
	assert.match(env.folderAsked[0].text, /按「先不同步」的話，這次只同步到 Notion。$/);
	assert.deepEqual([out.ok, out.folderMissing], [1, true]);
	assert.equal(env.ZB.main.readPendingBatch(), null, "the user chose Notion only");
	assert.equal(pages.length, 1);
	assert.equal("Obsidian" in pages[0].properties, false, "the link of an earlier sync stays");
	assert.ok(env.descriptions.some(d => d.includes(GONE(env.gone)) && d.includes("這次只同步到 Notion。")), env.descriptions.join("\n"));
	assert.equal(fs.existsSync(env.gone), false);
	assert.equal(env.prefStore[P + "obsidian.structure"], "", "the layout is not decided from a folder that isn't there");
	assert.deepEqual(env.errors, []);
});

test("notes folder gone, in the background: no question, no AI, no file, said once; the start window's and an ended batch's syncs", async () => {
	let env = await goneFolder();
	let { ZB } = env;
	let item = paper(env);
	for (let i = 0; i < 3; i++) {
		let out = await ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "missing", silent: true, background: true, job: "autoSync" });
		assert.deepEqual([out.ok, [...out.failed]], [0, [`1/${item.key}`]]);
	}
	assert.equal(await ZB.autoWriter.allow(await ZB.main.readSettings(), "topicBot"), false);
	assert.deepEqual(env.descriptions, [GONE(env.gone) + "接上以後會自己繼續。要換資料夾：設定 → ZotMax → 同步 → 筆記資料夾。"]);
	// quiet: its caller says it
	let out = await ZB.main.run([item], { targets: ["obsidian"], ai: "missing", quiet: true });
	assert.deepEqual([...out.errors], [GONE(env.gone)]);
	// Nobody pressed anything: kept for 「繼續未完成的同步」
	assert.equal(ZB.main.readPendingBatch(), null);
	await ZB.main.run([item], { targets: ["obsidian"], ai: "reuse", unasked: true });
	assert.deepEqual([...ZB.main.readPendingBatch().failed], [`1/${item.key}`]);
	assert.deepEqual(env.descriptions.slice(1), [GONE(env.gone) + "AI 筆記已經存在 Zotero。資料夾接上以後：工具 → 繼續未完成的 ZotMax 同步。"], "it doesn't go on by itself");
	assert.deepEqual(env.folderAsked, []);
	assert.equal(AI_CALLS(env), 0);
	assert.equal(fs.existsSync(env.gone), false);
	assert.deepEqual(env.results, []);
});

test("notes folder gone during the sync (a drive pulled out while the AI writes): said, not created again, still on the list to resume", async () => {
	let env = await goneFolder({ prefs: { [P + "dashboard.autoUpdate"]: true, [P + "export.autoUpdate"]: true } });
	fs.mkdirSync(env.gone, { recursive: true });
	let ai = aiFetch(env.log);
	env.context.fetch = async (url, init) => {
		fs.rmSync(env.gone, { recursive: true, force: true });
		return ai(url, init);
	};
	let items = [paper(env), paper(env, { title: "B" })];
	let out = await env.ZB.main.run(items, { targets: ["obsidian"], ai: "missing" });
	assert.equal(out.ok, 0);
	assert.ok(out.errors.every(e => e.includes(GONE(env.gone))), out.errors.join("\n"));
	assert.equal(fs.existsSync(env.gone), false);
	assert.equal(aiNotes(env, items[0]).length, 1, "the AI note is safe in Zotero");
	assert.equal(env.ZB.main.readPendingBatch().failed.length, 2);
	assert.equal(env.results[0].failed, 2);
});

test("notes folder gone, commands that write into it: asked, or left; the reading status keeps its three-way sync for later", async () => {
	let env = await goneFolder({ prefs: { [P + "status.enabled"]: true } });
	let { ZB } = env;
	assert.equal(await ZB.main.notesPlace("ZotMax：進度報告", { purpose: "進度報告" }), null);
	assert.deepEqual(env.folderAsked.map(q => [q.title, q.decline]), [["ZotMax：進度報告", "先不用"]]);
	assert.equal(await ZB.main.notesPlace("x", { ask: false }), null);
	assert.equal(env.folderAsked.length, 1);
	assert.equal(await ZB.status.runPass(), null);
	assert.equal(env.folderAsked.length, 2);
	await ZB.main.runSynthesis([paper(env), paper(env, { title: "B" })]);
	assert.equal(env.folderAsked.length, 3);
	assert.equal(AI_CALLS(env), 0);
	env.again = true;
	env.picked = path.join(env.home, "moved");
	assert.equal((await ZB.main.notesPlace("x")).vaultPath, env.picked);
	assert.deepEqual(env.prompts, [], "never the question of someone who has no folder yet");
	assert.equal(fs.existsSync(env.gone), false);
});

/** Notes in a folder that is there; the AI answers as `ai` says ((n) → a response, or throws). */
async function failingAI(ai, prefs) {
	let env = await goneFolder({ prefs });
	fs.mkdirSync(env.gone, { recursive: true });
	env.calls = 0;
	env.context.fetch = async url => ai(++env.calls, url);
	env.ZB.main.runtime.retry = { sleep: async () => {} };
	return env;
}
const reply = (status, json) => ({ status, ok: status < 300, headers: { get: () => null }, text: async () => (typeof json === "string" ? json : JSON.stringify(json)) });
const papers = (env, n) => Array.from({ length: n }, (_, i) => paper(env, { title: `Paper ${i + 1}`, year: "2020" }));

test("the AI fails and the note is written: done, still on the list to resume; the network is asked for once, not for every paper", async () => {
	let env = await failingAI(() => { throw new TypeError("NetworkError when attempting to fetch resource."); });
	let { ZB } = env;
	let items = papers(env, 4);
	let out = await ZB.main.run(items, { targets: ["obsidian"], ai: "missing" });
	assert.deepEqual([out.ok, out.failed.length, out.written, out.aiMissing.length], [4, 0, 0, 4]);
	assert.equal(env.calls, 5, "one try and its four retries, then no more");
	assert.equal(filesIn(env.gone).filter(f => /^Smith 2020 - Paper \d\.md$/.test(f)).length, 4);
	assert.deepEqual([...out.errors], ["連不上 Claude。看電腦有沒有連上網路，再試一次。學校或醫院的網路可能擋掉了，換一個網路試試"]);
	let first = env.progressLines.find(l => /初稿沒寫成/.test(l.text));
	assert.match(first.text, /畫線和筆記存好了。AI 初稿沒寫成：連不上 Claude。.*換一個網路試試。之後再同步一次就會補上/);
	assert.notEqual(first.error, true);
	assert.equal(env.progressLines.filter(l => /AI 這次用不了，這篇先不產生 AI 筆記/.test(l.text)).length, 3);
	assert.equal(env.descriptions.filter(d => /後面 3 篇就沒有再呼叫 AI/.test(d)).length, 1, "said once");
	assert.ok(env.descriptions.some(d => d === "完成 4 筆，4 筆還沒有 AI 初稿"), env.descriptions.join("\n"));
	assert.doesNotMatch(env.descriptions.join("\n"), /除錯|含失敗/);
	assert.equal(ZB.main.readPendingBatch().failed.length, 4);

	// The window that stays: told what happened; 再試一次 goes on with those papers
	assert.equal(env.results.length, 1);
	let { retry, trouble, ...info } = env.results[0];
	assert.deepEqual(info, { ok: 4, failed: 0, aiMissing: 4, aiKept: 0, aiSkipped: 3, left: 0, resumable: true });
	assert.equal(trouble.map(t => `${t.title} ${t.written} ${t.ai}`).join(), "Paper 1 true true");
	env.context.fetch = aiFetch(env.log);
	await retry();
	assert.equal(AI_CALLS(env), 4);
	assert.ok(items.every(i => aiNotes(env, i).length === 1));
	assert.equal(ZB.main.readPendingBatch(), null);
	assert.equal(env.results.length, 1, "no window when all went well");
});

test("what ends the AI for the rest of the run: the key, the credit, a blocking network, two timeouts; one busy answer doesn't", async () => {
	for (let [name, ai, calls] of [
		["key", () => reply(401, { error: { message: "invalid x-api-key" } }), 1],
		["credit", () => reply(400, { error: { message: "Your credit balance is too low" } }), 1],
		["blocked", () => reply(403, "<html>Access denied</html>"), 1],
		["timeouts", () => new Promise(() => {}), 2],
		["refusal", () => reply(400, { error: { message: "prompt is too long" } }), 3],
	]) {
		let env = await failingAI(ai);
		env.ZB.main.runtime.retry = { sleep: async () => {}, timeout: 30 };
		let out = await env.ZB.main.run(papers(env, 3), { targets: ["obsidian"], ai: "missing" });
		assert.deepEqual([out.ok, out.aiMissing.length, env.calls], [3, 3, calls], name);
		assert.doesNotMatch(env.descriptions.join() + env.progressLines.map(l => l.text).join() + out.errors.join(), /<html|過期/, name);
	}
});

test("the AI fails: no window for a background, a quiet or the start window's sync; notes only in Zotero stay a failure; an old AI note stays", async () => {
	let env = await failingAI(() => reply(401, {}));
	let { ZB } = env;
	let [item] = papers(env, 1);
	let retries = [];
	for (let how of [{ silent: true }, { quiet: true }, { ownResult: true, onRetry: t => retries.push(t) }]) {
		let out = await ZB.main.run([item], Object.assign({ targets: ["obsidian"], ai: "missing" }, how));
		assert.deepEqual([out.ok, out.aiMissing.length, out.errors.length], [1, 1, 1], JSON.stringify(how));
	}
	assert.equal(env.results.length, 0);
	// onRetry: a second place for the retry line (the start window)
	let n = 0;
	env.context.fetch = async () => (++n === 1 ? reply(529, {}) : reply(401, {}));
	await ZB.main.run([item], { targets: ["obsidian"], ai: "missing", ownResult: true, onRetry: t => retries.push(t) });
	assert.equal(retries.length, 1);
	assert.match(retries[0], /^AI 服務暫時無法使用（529），\d+ 秒後重試（1\/4）…$/);

	// 重新產生 with a note from before: it is still there, and that is said
	env.context.fetch = aiFetch(env.log);
	await ZB.main.run([item], { targets: ["obsidian"], ai: "missing" });
	let before = aiNotes(env, item);
	assert.equal(before.length, 1);
	env.context.fetch = async () => reply(401, {});
	await ZB.main.run([item], { targets: ["obsidian"], ai: "regenerate" });
	assert.deepEqual(aiNotes(env, item), before);
	assert.ok(env.progressLines.some(l => /AI 筆記沒有重寫，原本的還在：Claude 不接受這組 key/.test(l.text)));
	assert.equal(env.results.length, 1);
	let retried = null;
	env.context.fetch = async (url) => { retried = url; return aiFetch(env.log)(url, { body: "{}" }); };
	await env.results[0].retry();
	assert.ok(retried, "再試一次 writes it again, though there is one");

	// Nowhere to write but the AI note
	let bare = await setup();
	bare.context.fetch = async () => reply(401, {});
	bare.ZB.main.runtime.showResult = async () => {};
	let out = await bare.ZB.main.run([paper(bare)], { targets: ["obsidian"], ai: "missing" });
	assert.deepEqual([out.ok, out.failed.length, out.aiMissing.length], [0, 1, 0]);
	assert.match(out.errors[0], /^AI 筆記：Claude 不接受這組 key/);
});

test("Notion fails and the AI, too: both reasons; the sync after it doesn't wait for the window", async () => {
	let env = await failingAI((n, url) => { throw new TypeError("NetworkError"); }, NOTION);
	env.ZB.main.runtime.showResult = info => new Promise(() => { env.results.push(info); });
	let [item] = papers(env, 1);
	let out = await env.ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "missing" });
	assert.deepEqual([out.ok, out.failed.length, out.written], [0, 1, 1]);
	assert.match(out.errors[0], /AI 筆記：連不上 Claude/);
	assert.match(out.errors[0], /Notion：連不上 Notion/);
	assert.equal(env.results.length, 1);
	assert.equal((await env.ZB.main.run([item], { targets: ["obsidian"], ai: "none" })).ok, 1);
});

test("網頁版 AI: an answer saved while the notes folder is gone is kept in Zotero, and not called synced", async () => {
	let env = await goneFolder();
	let item = paper(env);
	let out = await env.ZB.main.saveManualNote(item, AI_MD);
	assert.equal(out.synced, false);
	assert.equal(aiNotes(env, item).length, 1);
	env.again = true;
	env.picked = path.join(env.home, "moved");
	assert.equal((await env.ZB.main.saveManualNote(item, AI_MD)).synced, true);
	assert.equal(fs.existsSync(env.gone), false);
});

// ---------- 1.5.2, after the review ----------

test("makeNotesDir: throws only inside the notes folder that is gone, whatever the slashes and capitals; a sibling with a longer name is another folder", async () => {
	let env = await goneFolder();
	let { main } = env.ZB;
	await assert.rejects(main.makeNotesDir(path.join(env.gone, "40 寫作")), e => e.code === "folder-missing" && e.message === GONE(env.gone));
	assert.equal(fs.existsSync(path.dirname(env.gone)), false);
	await main.makeNotesDir(env.gone + " 2");
	assert.ok(fs.existsSync(env.gone + " 2"));
	fs.mkdirSync(env.gone, { recursive: true });
	await main.makeNotesDir(path.join(env.gone, "a", "b"));
	assert.ok(fs.existsSync(path.join(env.gone, "a", "b")));

	let inside = main.insideFolder;
	assert.equal(inside("/n/Notes", "/n/notes/a"), false, "Linux");
	assert.equal(inside("", "/n/notes/a"), false);
	assert.equal(inside("/n/notes/", "/n/notes"), true);
	env.Zotero.isWin = true;
	assert.equal(inside("C:\\Notes", "c:/notes/Reviews"), true);
	assert.equal(inside("C:\\Notes", "C:\\Notes 2\\Reviews"), false);
	assert.equal(inside("E:\\", "E:\\Reviews"), true);
	env.Zotero.isWin = false;
	env.Zotero.isMac = true;
	assert.equal(inside("/Volumes/USB/筆記", "/volumes/usb/筆記/a"), true);
	assert.equal(inside("/Users/a/Caf\u00e9", "/Users/a/Cafe\u0301/x"), true);
});

test("every writer into the notes folder uses makeNotesDir: a plain makeDirectory with ancestors only where the folder is ZotMax's own or was just picked", () => {
	let found = [];
	for (let f of fs.readdirSync(path.join(ROOT, "content")).filter(f => f.endsWith(".js"))) {
		for (let line of fs.readFileSync(path.join(ROOT, "content", f), "utf8").split("\n")) {
			if (/makeDirectory\(/.test(line) && !/createAncestors: false/.test(line)) found.push(`${f}: ${line.trim()}`);
		}
	}
	assert.deepEqual(found.sort(), [
		"fulltext.js: await IOUtils.makeDirectory(cacheDir(), { createAncestors: true, ignoreExisting: true });",
		"main.js: await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });",
		"main.js: await IOUtils.makeDirectory(folder, { createAncestors: true, ignoreExisting: true });",
		"search-log.js: await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });",
	]);
});

test("the notes folder goes while the AI writes, with pictures of annotations: nothing is copied, nothing creates it", async () => {
	let env = await goneFolder();
	fs.mkdirSync(env.gone, { recursive: true });
	let png = path.join(env.home, "a.png");
	fs.writeFileSync(png, "png");
	env.ZB.images.collect = async () => ({ export: true, entries: [{ name: "IMG.png", path: png, annotation: { key: "ANN1" } }], messages: [] });
	let ai = aiFetch(env.log);
	env.context.fetch = async (url, init) => {
		fs.rmSync(env.gone, { recursive: true, force: true });
		return ai(url, init);
	};
	let out = await env.ZB.main.run([paper(env)], { targets: ["obsidian"], ai: "missing" });
	assert.equal(out.ok, 0);
	assert.match(out.errors[0], /找不到筆記資料夾/);
	assert.equal(fs.existsSync(env.gone), false);
});

test("notes folder gone, what is written beside a sync: the search log keeps its entry in the Zotero data folder, 首頁 and 概念卡片 wait", async () => {
	let env = await goneFolder();
	env.Zotero.DataDirectory = { dir: env.home };
	env.Zotero.Libraries.userLibraryID = 1;
	await env.ZB.searchLog.autoDraft(null, { origin: "pubmed-watch", database: "PubMed", query: "x", sentQuery: "x", hits: 3, date: "2026-01-01" });
	assert.equal((await env.ZB.searchLog.read(null)).entries.length, 1);
	assert.deepEqual(env.descriptions, [], "no word about it in the background");
	let settings = await env.ZB.main.readSettings();
	assert.equal(await env.ZB.dashboard.update(settings), null);
	assert.equal(await env.ZB.concepts.update(settings), null);
	assert.equal(fs.existsSync(env.gone), false);
	// A press on 匯出 asks
	assert.equal(await env.ZB.searchLog.exportPrismaS(null), null);
	assert.deepEqual(env.folderAsked.map(q => [q.title, q.decline]), [["ZotMax：匯出 PRISMA-S 草稿", "先不用"]]);
	assert.equal(fs.existsSync(env.gone), false);
	assert.deepEqual(env.errors, []);
});

test("notes folder gone, commands with an AI call or long work: asked first, once for several collections; 先不用 stops there", async () => {
	let env = await goneFolder();
	let { ZB } = env;
	let items = papers(env, 2);
	let col = (id, name) => ({ id, key: `COLL${id}`, name, libraryID: 1, getChildItems: () => items, getChildCollections: () => [] });
	let [a, b] = [col(1, "A"), col(2, "B")];
	ZB.adapter.itemsInCollection = () => items;
	ZB.adapter.collectionPath = c => c.name;
	let titles = () => env.folderAsked.splice(0).map(q => q.title);
	ZB.reviewDraft.runtime.ask = () => assert.fail("no options before the question about the folder");
	await ZB.reviewDraft.run(items, null, {});
	assert.deepEqual(titles(), ["ZotMax：文獻探討草稿"]);
	assert.equal(await ZB.screening.generateReport(a), null);
	assert.deepEqual(titles(), ["ZotMax：PRISMA 與證據表"]);
	ZB.screening.generateReport = () => assert.fail("declined for all of them");
	let prisma = ZB.commands.get("prisma");
	assert.equal(await prisma.run({ surface: "collection", collections: [a, b] }), null);
	assert.deepEqual(titles(), ["ZotMax：PRISMA 與證據表"]);
	assert.equal(await ZB.pico.exportTable(items, {}, { dialog: () => assert.fail("no window") }), null);
	assert.deepEqual(titles(), ["PICO 表"]);
	ZB.searchValidation.runtime.dialog = () => assert.fail("no window");
	assert.equal(await ZB.searchValidation.open(a), null);
	assert.deepEqual(titles(), ["ZotMax：檢索驗證"]);
	ZB.draftCheck.runtime.dialog = () => assert.fail("no window");
	assert.equal(await ZB.draftCheck.open(), null);
	assert.deepEqual(titles(), ["ZotMax：草稿綜整健檢"]);
	assert.equal(AI_CALLS(env), 0);
	assert.equal(fs.existsSync(env.gone), false);

	// GRADE: rating goes on; the export says why it can't
	let table = ZB.grade.emptyTable();
	let rated = 0;
	let dialog = () => (rated++, { table, exportNow: rated > 1 });
	assert.ok((await ZB.grade.open(null, { dialog })).saved);
	assert.match(env.folderAsked[0].text, /按「先不用」也能評等和儲存，找到資料夾以後再匯出表格。$/);
	assert.deepEqual(titles(), ["ZotMax：GRADE"]);
	assert.equal((await ZB.grade.open(null, { dialog })).result, undefined);
	assert.equal(env.descriptions.at(-1), `匯出失敗：${GONE(env.gone)}`);
	assert.equal(fs.existsSync(env.gone), false);
});

test("notes folder gone, Notion set, an ended AI batch and a resumed list: Notion now, the files stay on the list and are written when the folder is back", async () => {
	let env = await goneFolder({ prefs: NOTION });
	let { main } = env.ZB;
	let pages = [];
	bothFetch(env, pages);
	let old = paper(env, { title: "Old" });
	let items = papers(env, 2);
	let ref = i => `1/${i.key}`;
	main.addPendingFailures([ref(old)], { targets: ["obsidian"], ai: "reuse" });
	let out = await main.run(items, { targets: ["notion", "obsidian"], ai: "reuse", unasked: true });
	assert.deepEqual([out.ok, out.folderMissing, pages.length], [2, true, 2]);
	assert.deepEqual(env.folderAsked, []);
	assert.deepEqual([...main.readPendingBatch().failed].sort(), [old, ...items].map(ref).sort(), "with the older one");
	assert.ok(env.descriptions.some(d => /這次只同步到 Notion。$/.test(d)));
	assert.ok(env.descriptions.some(d => /要接續：工具 → 繼續未完成的 ZotMax 同步（3 筆）/.test(d)), env.descriptions.join("\n"));
	assert.doesNotMatch(env.descriptions.join(), /接上以後會自己繼續/);

	await main.resumeBatch();
	assert.equal(env.folderAsked.length, 1);
	assert.equal(main.readPendingBatch().failed.length, 3, "先不同步: still owed");
	assert.equal(fs.existsSync(env.gone), false);

	fs.mkdirSync(env.gone, { recursive: true });
	await main.resumeBatch();
	assert.equal(main.readPendingBatch(), null);
	assert.equal(filesIn(env.gone).filter(f => /^Smith 2020 - .*\.md$/.test(f)).length, 3, filesIn(env.gone).join("\n"));
	assert.equal(AI_CALLS(env), 0);
});

test("notes folder gone, 建造星球: the islands are built in Zotero; the message says the topic page waits, and nothing creates the folder", async () => {
	let env = await goneFolder();
	let { ZB } = env;
	let items = papers(env, 4);
	for (let [i, item] of items.entries()) {
		item.tags = [i < 2 ? "exercise" : "education"];
		item.inCollection = () => false;
		item.addToCollection = () => {};
	}
	let n = 0;
	env.Zotero.Collection = class { async saveTx() { this.id = ++n; this.key = `ISLAND${n}`; } };
	let said = [];
	Object.assign(ZB.planetBuild.runtime, { ask: init => init.islands, notify: t => said.push(t) });
	let out = await ZB.planetBuild.run({ id: 9, key: "TOPIC", name: "跌倒", libraryID: 1, getChildItems: () => items });
	assert.equal(out.created, 2);
	assert.equal(said.length, 1);
	assert.ok(said[0].endsWith(`${GONE(env.gone)}找到資料夾、再同步一次，主題頁才會更新。`), said[0]);
	assert.equal(fs.existsSync(env.gone), false);
	assert.deepEqual(env.errors, []);
});

/** The one-minute look for a folder that is back, called by hand. */
function polls(env) {
	let real = env.context.setTimeout;
	env.context.setTimeout = (fn, ms, ...args) => {
		if (ms !== 60000) return real(fn, ms, ...args);
		env.poll = fn;
		return null;
	};
	return async () => {
		let fn = env.poll;
		env.poll = null;
		fn();
		for (let i = 0; i < 40; i++) await new Promise(r => setTimeout(r, 5));
	};
}

test("auto-sync while the notes folder is gone: the changed papers are remembered, over a restart too, and written once it is back", async () => {
	let env = await goneFolder({ prefs: { [P + "autoSync"]: true } });
	let poll = polls(env);
	fs.mkdirSync(env.gone, { recursive: true });
	let item = paper(env);
	let AUTO = { targets: ["notion", "obsidian"], ai: "reuse", silent: true, background: true };
	await env.ZB.main.run([item], { targets: ["obsidian"], ai: "none" });
	let note = () => fs.readFileSync(path.join(env.gone, "Smith 2020 - Falls in elders.md"), "utf8");
	fs.renameSync(env.gone, env.gone + "-off");
	item.fields.abstractNote = "CHANGED";
	await env.ZB.main.run([item], AUTO);
	assert.deepEqual(JSON.parse(env.prefStore[P + "autoSync.missed"]), { items: [`1/${item.key}`], deleted: [] });
	await poll();
	assert.equal(typeof env.poll, "function", "not back: looked at again");
	assert.equal(fs.existsSync(env.gone), false);
	fs.renameSync(env.gone + "-off", env.gone);
	await poll();
	assert.match(note(), /CHANGED/);
	assert.equal(env.prefStore[P + "autoSync.missed"], "");
	assert.equal(env.poll, null);
	assert.equal(AI_CALLS(env), 0);

	// Deleted meanwhile: the note gets its mark then
	fs.renameSync(env.gone, env.gone + "-off");
	await env.ZB.main.archiveItems([`library/${item.key}`], { background: true });
	fs.renameSync(env.gone + "-off", env.gone);
	item.deleted = true;
	await poll();
	item.deleted = false;
	assert.notEqual(note().indexOf("deleted"), -1);
	assert.equal(env.prefStore[P + "autoSync.missed"], "");
	// 撤稿提醒 has a list of its own
	fs.renameSync(env.gone, env.gone + "-off");
	await env.ZB.main.refreshNotes([item]);
	assert.equal(env.prefStore[P + "autoSync.missed"], "");
	assert.deepEqual(env.errors, []);

	// Zotero was closed in between: the next start looks again
	let next = await setup({ prefs: { [P + "autoSync.missed"]: JSON.stringify({ items: ["1/A"], deleted: [] }) } });
	assert.equal(next.prefStore[P + "autoSync.missed"], JSON.stringify({ items: ["1/A"], deleted: [] }));
});

test("trashed and restored while the notes folder is gone: neither the Notion page nor the note is marked deleted", async () => {
	let env = await goneFolder({ prefs: { ...NOTION, [P + "autoSync"]: true } });
	let poll = polls(env);
	fs.mkdirSync(env.gone, { recursive: true });
	let pages = [];
	let trashed = [];
	bothFetch(env, pages);
	let answer = env.context.fetch;
	env.context.fetch = (url, init) => {
		if (init && init.body && JSON.parse(init.body).in_trash === true) trashed.push(url);
		return answer(url, init);
	};
	env.Zotero.Libraries.userLibraryID = 1;
	let item = paper(env);
	await env.ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "none" });
	let note = () => fs.readFileSync(path.join(env.gone, filesIn(env.gone).find(f => /Falls in elders\.md$/.test(f))), "utf8");
	let key = env.ZB.adapter.zoteroKeyFor(item.libraryID, item.key);

	fs.renameSync(env.gone, env.gone + "-off");
	item.deleted = true;
	await env.ZB.main.archiveItems([key], { background: true });
	let told = trashed.length;
	item.deleted = false;
	fs.renameSync(env.gone + "-off", env.gone);
	await poll();
	assert.equal(trashed.length, told);
	assert.doesNotMatch(note(), /已刪除|zotero_deleted/);
	assert.equal(env.prefStore[P + "autoSync.missed"], "");

	// Still in the trash: the note is marked, Notion was told before
	fs.renameSync(env.gone, env.gone + "-off");
	item.deleted = true;
	await env.ZB.main.archiveItems([key], { background: true });
	told = trashed.length;
	fs.renameSync(env.gone + "-off", env.gone);
	await poll();
	assert.equal(trashed.length, told);
	assert.match(note(), /已刪除/);
});

test("auto-sync turned off while the notes folder is gone: nothing is written later", async () => {
	let env = await goneFolder({ prefs: { [P + "autoSync"]: true } });
	let poll = polls(env);
	await env.ZB.main.run([paper(env)], { targets: ["obsidian"], ai: "reuse", silent: true, background: true });
	assert.notEqual(env.prefStore[P + "autoSync.missed"], "");
	env.prefStore[P + "autoSync"] = false;
	fs.mkdirSync(env.gone, { recursive: true });
	await poll();
	assert.deepEqual(filesIn(env.gone), []);
	assert.equal(env.prefStore[P + "autoSync.missed"], "");
	assert.equal(env.poll, null);
});

test("a new Zotero that is still getting its citation styles: the sync waits once, not for ever, and a later one has the reference", async () => {
	let env = await goneFolder();
	fs.mkdirSync(env.gone, { recursive: true });
	env.ZB.adapter.stylesWait.ms = 30;
	let loaded;
	let asked = 0;
	env.Zotero.Styles.init = () => { asked++; return new Promise(resolve => loaded = resolve); };
	env.Zotero.Styles.get = () => ({ getCiteProc: () => ({}) });
	env.Zotero.Cite = { makeFormattedBibliographyOrCitationList: () => "Smith (2020). THE REFERENCE." };
	let items = papers(env, 2);
	let text = () => filesIn(env.gone).filter(f => /Paper \d\.md$/.test(f)).map(f => fs.readFileSync(path.join(env.gone, f), "utf8"));
	assert.equal((await env.ZB.main.run(items, { targets: ["obsidian"], ai: "none" })).ok, 2);
	assert.equal(asked, 1);
	assert.equal(text().filter(t => t.includes("THE REFERENCE")).length, 0);
	loaded();
	await new Promise(r => setTimeout(r, 5));
	await env.ZB.main.run(items, { targets: ["obsidian"], ai: "none" });
	assert.equal(text().filter(t => t.includes("THE REFERENCE")).length, 2);
});

test("文獻探討草稿 whose folder goes away while the AI writes is kept as a Zotero note", async () => {
	let env = await goneFolder();
	fs.mkdirSync(env.gone, { recursive: true });
	let items = papers(env, 2);
	let related = [];
	env.Zotero.Item.prototype.addRelatedItem = item => related.push(item);
	env.ZB.reviewDraft.runtime.ask = () => ({ outline: "a", question: "q" });
	env.context.fetch = async () => {
		fs.rmSync(env.gone, { recursive: true, force: true });
		return reply(200, { stop_reason: "end_turn", content: [{ type: "text", text: "# x\n\nThe paid draft." }], usage: { input_tokens: 1, output_tokens: 1 } });
	};
	let out = await env.ZB.reviewDraft.run(items, null, {});
	assert.deepEqual([...out.outputs], ["Zotero 筆記"]);
	assert.equal(out.errors.length, 1);
	assert.equal(fs.existsSync(env.gone), false);
	let notes = [...env.items.values()].filter(i => i.itemType === "note" && /The paid draft/.test(i.getNote()));
	assert.equal(notes.length, 1);
	assert.deepEqual(related, items);
});

test("auto-sync, Notion set or the folder gone in the middle: the file half is remembered as well", async () => {
	let env = await goneFolder({ prefs: NOTION });
	polls(env);
	bothFetch(env, []);
	let AUTO = { targets: ["notion", "obsidian"], ai: "reuse", silent: true, background: true };
	let items = papers(env, 2);
	assert.equal((await env.ZB.main.run([items[0]], AUTO)).ok, 1);
	fs.mkdirSync(env.gone, { recursive: true });
	let collect = env.ZB.images.collect;
	env.ZB.images.collect = async (...args) => {
		fs.rmSync(env.gone, { recursive: true, force: true });
		return collect(...args);
	};
	await env.ZB.main.run([items[1]], AUTO);
	assert.deepEqual(JSON.parse(env.prefStore[P + "autoSync.missed"]).items, items.map(i => `1/${i.key}`));
});

test("再試一次 does the papers of its own window; the rest of an older list stays listed", async () => {
	let env = await failingAI(() => reply(401, {}));
	let { main } = env.ZB;
	let items = papers(env, 4);
	await main.run(items, { targets: ["obsidian"], ai: "missing" });
	await main.run([items[0]], { targets: ["obsidian"], ai: "missing" });
	assert.equal(main.readPendingBatch().failed.length, 4);
	env.context.fetch = aiFetch(env.log);
	await env.results.at(-1).retry();
	assert.equal(AI_CALLS(env), 1);
	assert.deepEqual([...main.readPendingBatch().failed], items.slice(1).map(i => `1/${i.key}`));
});

test("重新產生, the AI note is written and Notion fails: 再試一次 and 繼續未完成的同步 never pay for it again", async () => {
	let env = await failingAI(() => null, NOTION);
	let calls = 0;
	let ai = aiFetch(env.log);
	let down = async (url, init) => {
		if (!url.includes("anthropic")) return reply(401, {});
		// The third paper's AI note fails
		if (++calls % 3 === 0) return reply(400, { error: { message: "prompt is too long" } });
		return ai(url, init);
	};
	env.context.fetch = down;
	let items = papers(env, 3);
	await env.ZB.main.run(items, { targets: ["notion", "obsidian"], ai: "regenerate" });
	assert.equal(calls, 3);
	let { action } = env.ZB.main.readPendingBatch();
	assert.deepEqual([action.ai, { ...action.aiOf }], ["regenerate", { [`1/${items[0].key}`]: "missing", [`1/${items[1].key}`]: "missing" }]);
	calls = 0;
	await env.results[0].retry();
	assert.equal(calls, 1, "only the one whose AI note failed");
	await env.ZB.main.resumeBatch();
	assert.equal(calls, 1, "written by now");
});

test("a later sync of the same papers closes the result window, so its 再試一次 can't pay again", async () => {
	let env = await failingAI(() => reply(401, {}));
	let closed = 0;
	env.ZB.report.closeResult = () => closed++;
	let items = papers(env, 3);
	await env.ZB.main.run(items.slice(0, 2), { targets: ["obsidian"], ai: "regenerate" });
	assert.equal(closed, 0);
	env.context.fetch = aiFetch(env.log);
	await env.ZB.main.run([items[2]], { targets: ["obsidian"], ai: "missing" });
	assert.equal(closed, 0, "about other papers: stays open");
	await env.ZB.main.resumeBatch();
	assert.equal(closed, 1);
});

test("a failed 重新產生 with notes from before: every text says they are still there, none promises that a sync adds them", async () => {
	let env = await failingAI(() => null);
	let items = papers(env, 2);
	env.context.fetch = aiFetch(env.log);
	await env.ZB.main.run(items, { targets: ["obsidian"], ai: "missing" });
	env.context.fetch = async () => reply(401, {});
	env.descriptions.length = 0;
	await env.ZB.main.run(items, { targets: ["obsidian"], ai: "regenerate" });
	assert.ok(env.descriptions.includes("完成 2 筆，2 筆的 AI 筆記沒有重寫，原本的還在"), env.descriptions.join("\n"));
	assert.doesNotMatch(env.descriptions.join(), /就會補上|還沒有 AI 初稿/);
	let text = env.ZB.report.resultText(env.results[0]);
	assert.equal(text.heading, "筆記存好了，2 篇的 AI 筆記沒有重寫");
	assert.deepEqual([...text.groups].map(g => g.title), ["畫線和筆記存好了，AI 筆記沒有重寫，原本的還在（2 篇）"]);
	assert.equal(env.results[0].aiKept, 2);
});

test("one paper whose AI draft fails joins 繼續未完成的同步; an older list keeps its own AI choice; a sync that works takes it off", async () => {
	let env = await failingAI(() => reply(401, {}));
	let { main } = env.ZB;
	let [one, other] = papers(env, 2);
	main.addPendingFailures([`1/${other.key}`], { targets: ["obsidian"], ai: "reuse" });
	await main.run([one], { targets: ["obsidian"], ai: "missing" });
	let list = main.readPendingBatch();
	assert.deepEqual([...list.failed], [`1/${other.key}`, `1/${one.key}`]);
	assert.deepEqual([list.action.ai, { ...list.action.aiOf }], ["reuse", { [`1/${one.key}`]: "missing" }]);
	assert.equal(env.results[0].resumable, true);
	// 同步但不呼叫 AI: the draft is still owed
	await main.run([one], { targets: ["obsidian"], ai: "reuse" });
	assert.equal(main.readPendingBatch().failed.length, 2);
	env.context.fetch = aiFetch(env.log);
	await main.run([one], { targets: ["obsidian"], ai: "missing" });
	assert.deepEqual([...main.readPendingBatch().failed], [`1/${other.key}`]);
	await main.resumeBatch();
	assert.equal(AI_CALLS(env), 1, "no AI for the paper that was synced without");
	assert.equal(main.readPendingBatch(), null);
	// The start window says it itself
	env.context.fetch = async () => reply(401, {});
	await main.run([other], { targets: ["obsidian"], ai: "missing", ownResult: true });
	assert.equal(main.readPendingBatch(), null);
});
