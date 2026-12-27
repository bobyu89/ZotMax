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
			get: () => ({ libraryType: "user", name: "My Library" }),
			getAll: () => [{ libraryID: 1, libraryType: "user", name: "My Library" }],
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
