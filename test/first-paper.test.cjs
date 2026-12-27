// From a PDF to a first note (first-paper.js): where notes go, the import, Zotero's lookup with its time limit, the spare
// item and the reference that arrives later, the note. first-paper.js runs in a mocked Zotero with a temp folder as the
// computer; core.js, status.js and languages.js are the real ones, main.run() is a small sync like the real one.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const P = "extensions.zotero-bridge.";
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** opts: linux (the default) | win | mac; recognize(pdf, env): what Zotero's lookup does; noWrite: folders that refuse files. */
async function setup(opts = {}) {
	let home = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-first-"));
	let docs = path.join(home, "Documents");
	fs.mkdirSync(docs);
	let items = new Map();
	let nextID = 1;
	let env = {
		home, docs, items, prefs: {}, errors: [], syncs: [], handed: [], asked: [], selected: [], opened: [], revealed: 0,
		offline: false, syncError: "", duringSync: null, observers: new Map(), onAdd() {},
	};

	class Item {
		constructor(itemType) {
			Object.assign(this, { itemType, key: "", libraryID: 1, deleted: false, parentID: null, fields: {}, creators: [], tags: [], collections: [], relations: {} });
		}
		get parentItem() { return this.parentID ? items.get(this.parentID) : undefined; }
		get parentItemID() { return this.parentID || false; }
		set parentItemID(id) { this.parentID = id || null; if (id) this.collections = []; }
		isRegularItem() { return !["note", "attachment", "annotation"].includes(this.itemType); }
		isFileAttachment() { return this.itemType === "attachment"; }
		isPDFAttachment() { return this.itemType === "attachment"; }
		isEditable() { let { editable, filesEditable } = env.libraries[this.libraryID]; return editable && (this.isRegularItem() || filesEditable); }
		get attachmentFilename() { return path.basename(this.file); }
		async getFilePathAsync() { return fs.existsSync(this.file) && this.file; }
		getField(f) { return this.fields[f] || ""; }
		setField(f, v) { this.fields[f] = v; }
		getCreatorsJSON() { return this.creators; }
		setCreators(c) { this.creators = c; }
		addTag(tag) { this.tags.push({ tag }); }
		getCollections() { return [...this.collections]; }
		setCollections(ids) { this.collections = [...ids]; }
		addToCollection(id) { if (!this.collections.includes(id)) this.collections.push(id); }
		children(type) { return [...items.values()].filter(i => i.parentID === this.id && !i.deleted && i.itemType === type); }
		getAttachments() { return this.children("attachment").map(i => i.id); }
		getNotes() { return this.children("note").map(i => i.id); }
		getAnnotations() { return this.children("annotation"); }
		async save(options = {}) {
			if (!this.id) {
				this.id = nextID++;
				this.key = `KEY${this.id}`;
				items.set(this.id, this);
				// Like Zotero: the observers by priority, then the item list, which selects a new item
				let data = { [this.id]: { skipSelect: options.skipSelect } };
				for (let { notify, priority } of env.observers.values()) if (priority < 50) notify("add", "item", [this.id], data);
				if (!data[this.id].skipSelect) env.onAdd(this);
			}
			return this.id;
		}
		saveTx(options) { return this.save(options); }
		async eraseTx() { items.delete(this.id); }
		toJSON() {
			return Object.assign({ key: this.key, version: 0, itemType: this.itemType, dateAdded: "a", dateModified: "b", collections: this.collections, relations: this.relations },
				{ tags: this.tags, creators: this.creators }, this.fields);
		}
	}
	env.Item = Item;
	env.libraries = { 1: { editable: true, filesEditable: true, waitForDataLoad: async () => {} } };
	env.window = {
		closed: false, focus() {}, Zotero_Tabs: { selectedType: "library" },
		ZoteroPane: { getSelectedLibraryIDs: () => [env.libraryID || 1], selectItem: async id => env.selected.push(id), viewAttachment: async () => {} },
	};

	/** The literature item Zotero makes for a PDF. */
	env.find = async (pdf, title = "Found") => {
		let item = new Item("journalArticle");
		Object.assign(item, { libraryID: pdf.libraryID, fields: { title, date: "2021" }, creators: [{ lastName: "Late", creatorType: "author" }], collections: pdf.getCollections() });
		await item.save();
		pdf.parentItemID = item.id;
		return item;
	};

	let dirs = { Home: home, Docs: docs, AppData: path.join(home, "AppData") };
	let refuses = p => (opts.noWrite || []).some(dir => p.startsWith(path.join(home, dir)));
	let refuse = () => { throw Object.assign(new Error("denied"), { name: "NotAllowedError", code: 0 }); };
	let context = vm.createContext({
		console, TextDecoder, setTimeout, clearTimeout,
		fetch: async url => ({ arrayBuffer: async () => fs.readFileSync(url.replace("chrome://zotero-bridge", ROOT)) }),
		Components: { interfaces: { nsIFile: {} } },
		Services: {
			dirsvc: { get: (key) => { if (!dirs[key]) throw new Error(`no ${key}`); return { path: dirs[key] }; } },
			env: { get: key => (opts.env || {})[key] || "" },
		},
		PathUtils: { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) },
		IOUtils: {
			exists: async p => fs.existsSync(p),
			readUTF8: async p => fsp.readFile(p, "utf8"),
			read: async (p, { maxBytes } = {}) => new Uint8Array((await fsp.readFile(p)).subarray(0, maxBytes)),
			write: async (p, b) => fsp.writeFile(p, b),
			writeUTF8: async (p, t) => { if (refuses(p)) refuse(); return fsp.writeFile(p, t); },
			makeDirectory: async (p) => { if (refuses(p)) refuse(); return fsp.mkdir(p, { recursive: true }); },
			remove: async p => fsp.rm(p, { force: true }),
			stat: async (p) => { let st = await fsp.stat(p); return { size: st.size, lastModified: st.mtimeMs }; },
		},
		Zotero: {
			isWin: !!opts.win, isMac: !!opts.mac, isLinux: !opts.win && !opts.mac, Item,
			Prefs: { get: k => env.prefs[k], set: (k, v) => { env.prefs[k] = v; } },
			logError: e => env.errors.push(e),
			getTempDirectory: () => ({ path: home }),
			getMainWindow: () => env.window,
			HTTP: { browserIsOffline: () => env.offline },
			Libraries: { userLibraryID: 1, get: id => env.libraries[id] },
			Items: { get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)), getAsync: async id => items.get(id), exists: id => items.has(id), getByLibraryAndKeyAsync: async (libraryID, key) => [...items.values()].find(i => i.libraryID === libraryID && i.key === key) || false },
			DB: { executeTransaction: fn => fn(), columnQueryAsync: async sql => (env.query ? env.query(sql) : []) },
			Utilities: { cleanAuthor: name => ({ lastName: name, creatorType: "author" }) },
			Attachments: {
				importFromFile: async ({ file, libraryID = 1, parentItemID, collections = [] }) => {
					if (env.importError) throw env.importError;
					let pdf = new Item("attachment");
					pdf.file = path.join(home, "storage", path.basename(file));
					fs.mkdirSync(path.dirname(pdf.file), { recursive: true });
					fs.copyFileSync(file, pdf.file);
					Object.assign(pdf, { libraryID, collections });
					if (parentItemID) pdf.parentItemID = parentItemID;
					await pdf.save();
					return pdf;
				},
			},
			RecognizeDocument: {
				recognizeItems: async ([pdf]) => {
					assert.equal(pdf.parentID, null, "Zotero refuses a PDF that has a parent");
					env.asked.push(pdf.id);
					if (env.recognize) await env.recognize(pdf);
				},
			},
			Notifier: {
				registerObserver: ({ notify }, types, id, priority) => { env.observers.set(id, { notify, priority }); return id; },
				unregisterObserver: id => env.observers.delete(id),
			},
			ProgressQueues: { get: () => ({ getDialog: () => ({ isOpen: () => false }), cancel() {} }) },
			Reader: { open: async id => env.opened.push(id) },
		},
	});
	env.recognize = opts.recognize && (pdf => opts.recognize(pdf, env));
	for (let file of ["languages.js", "core.js", "status.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, "content", file), "utf8"), context, { filename: file });
	let ZB = context.ZB;
	let pref = key => env.prefs[P + key] || "";
	ZB.commands = { fromWindow: () => ({ items: env.selection || [], collection: env.collection || null }) };
	ZB.features = { get: () => ({ label: "同步" }) };
	ZB.secrets = { get: async () => env.notionToken || "" };
	ZB.sidepanel = { reveal: async () => { env.revealed++; } };
	ZB.adapter = {
		zoteroKeyFor: (libraryID, key) => `${libraryID}/${key}`,
		isAINote: note => note.fields.kind === "ai", isAIHistoryNote: note => note.fields.kind === "history",
		extractItemData: async item => ({
			title: item.getField("title"), year: item.getField("date"), abstract: item.getField("abstractNote"), creators: item.creators, fullTextStatus: env.fullText || "ok",
			attachments: item.getAttachments().map(id => ({ annotations: items.get(id).getAnnotations() })),
		}),
	};
	// One thing at a time, like the real one
	let running = Promise.resolve();
	let enqueue = (fn) => {
		let p = running.then(fn);
		running = p.catch(() => {});
		return p;
	};
	ZB.main = {
		vaultSettings: () => ({ vaultPath: pref("obsidian.vaultPath"), vaultName: "", app: pref("notes.app") || "obsidian", defaults: { obsidianFolder: "Zotero", notionDatabase: pref("notion.databaseID") } }),
		defaultNotesFolder: (keys = ["Docs", "Home"]) => path.join(dirs[keys[0]], "ZotMax 筆記"),
		notionTargets: settings => new Map([settings.defaults.notionDatabase, pref("rule")].filter(Boolean).map(db => [db, db])),
		useNotesFolder: async (folder) => {
			if (refuses(folder)) throw new Error(`「${folder}」不能寫入檔案。`);
			env.prefs[P + "obsidian.vaultPath"] = folder;
			env.prefs[P + "notes.app"] = fs.existsSync(path.join(folder, ".obsidian")) ? "obsidian" : "folder";
		},
		folderMissing: async folder => !!folder && folder === env.gone,
		folderMissingText: folder => `找不到筆記資料夾：${folder}。`,
		handOver: async (from, to) => { env.handed.push([from, to]); },
		enqueue,
		noteLinks: async item => ({ file: item.getField("title") }),
		run: ([item], action) => enqueue(async () => {
			item = env.F.current(item);
			env.syncs.push({ title: item.getField("title"), ...action });
			if (env.duringSync) await env.duringSync(item);
			// Like the real one: items in the trash are left out, the first reading status is a tag
			if (item.deleted) return undefined;
			if (env.syncError) return { ok: 0, errors: [env.syncError], written: env.syncWritten ? 1 : 0 };
			if (!item.tags.some(t => ZB.status.isStatusTag(t.tag))) item.addTag(ZB.status.tagFor(ZB.core.STATUSES[0]));
			return { ok: 1, errors: [] };
		}),
	};
	vm.runInContext(fs.readFileSync(path.join(ROOT, "content/first-paper.js"), "utf8"), context, { filename: "first-paper.js" });
	env.F = ZB.firstPaper;
	env.context = context;
	env.F.runtime.limit = opts.limit || 60;
	env.pdf = (name, text = "%PDF-1.7 paper") => {
		let file = path.join(home, name);
		fs.writeFileSync(file, text);
		return file;
	};
	env.make = async (source) => {
		let steps = [];
		let out = await env.F.make(env.window, source, { onStep: (step, state) => steps.push(`${step} ${state}`) }).catch(error => ({ error }));
		return Object.assign(out, { steps: steps.join(", ") });
	};
	env.vault = (dir, listed = true) => {
		let folder = path.join(home, dir);
		fs.mkdirSync(path.join(folder, ".obsidian"), { recursive: true });
		if (listed) (env.vaults = env.vaults || []).push(folder);
		let own = path.join(home, ".config/obsidian");
		fs.mkdirSync(own, { recursive: true });
		fs.writeFileSync(path.join(own, "obsidian.json"), JSON.stringify({ vaults: Object.fromEntries(env.vaults.map((p, i) => [i, { path: p, ts: i }])) }));
		return folder;
	};
	env.top = () => [...items.values()].filter(i => !i.parentID && !i.deleted);
	return env;
}

const pure = require("../content/first-paper.js");

// ---------- where notes go ----------

test("Obsidian's list of vaults: its place on each system, and only well-formed entries", () => {
	assert.deepEqual(pure.obsidianFolders({ win: true, home: "C:\\Users\\a", appData: "R" }), [["R", "obsidian"]]);
	assert.deepEqual(pure.obsidianFolders({ mac: true, home: "/Users/a" }), [["/Users/a", "Library", "Application Support", "obsidian"]]);
	let linux = o => pure.obsidianFolders({ home: "/h", ...o }).map(p => p.join("/"));
	assert.deepEqual(linux(), ["/h/.config/obsidian", "/h/.var/app/md.obsidian.Obsidian/config/obsidian", "/h/snap/obsidian/current/.config/obsidian"]);
	assert.equal(linux({ configHome: "/x" })[0], "/x/obsidian");
	assert.deepEqual(pure.vaultPaths('{"vaults":{"a":{"path":"/v1","ts":1,"open":true},"b":{"path":"/v2"},"c":{},"d":{"path":7}}}'), ["/v1", "/v2"]);
	for (let bad of ["", "{", "null", "[]", '{"vaults":null}', '{"vaults":{"a":null}}']) assert.deepEqual(pure.vaultPaths(bad), [], bad);
});

test("place(): Documents by default; the only vault that is really there; two vaults are not guessed; settings win; nothing is written", async () => {
	let env = await setup();
	let show = async () => {
		let { kind, path: p, label, stored } = await env.F.place();
		return [kind, p && path.relative(env.home, p), label, stored];
	};
	assert.deepEqual(await show(), ["folder", "Documents/ZotMax 筆記", "文件／ZotMax 筆記", false]);
	env.vault("V1");
	env.vaults.push(path.join(env.home, "gone"));
	env.vault("V1", false);
	assert.deepEqual(await show(), ["vault", "V1", "Obsidian「V1」裡的「Zotero」資料夾", false]);
	env.vault("V2");
	assert.deepEqual(await show(), ["folder", "Documents/ZotMax 筆記", "文件／ZotMax 筆記", false]);
	fs.writeFileSync(path.join(env.home, ".config/obsidian/obsidian.json"), "{ not json");
	assert.equal((await show())[0], "folder");
	assert.deepEqual(env.prefs, {});
	assert.ok(!fs.existsSync(path.join(env.docs, "ZotMax 筆記")));
	env.prefs[P + "notion.databaseID"] = "db";
	assert.equal((await show())[0], "folder", "Notion without its key is not connected");
	env.notionToken = "t";
	assert.deepEqual(await show(), ["notion", "", "Notion", true]);
	assert.deepEqual({ ...await env.F.preparePlace() }, { path: "", fellBack: "" });
	delete env.prefs[P + "notion.databaseID"];
	env.prefs[P + "rule"] = "db of a rule";
	assert.equal((await show())[0], "notion", "a database that only a rule names counts");
	Object.assign(env.prefs, { [P + "obsidian.vaultPath"]: path.join(env.home, "x", "mine"), [P + "notes.app"]: "folder" });
	assert.deepEqual(await show(), ["folder", "x/mine", path.join(env.home, "x", "mine"), true]);
	await env.F.preparePlace();
	assert.ok(!fs.existsSync(path.join(env.home, "x", "mine")), "a place in the settings is left alone");
	// Moved, or its drive isn't connected: said, and nothing takes its place
	env.gone = path.join(env.home, "x", "mine");
	await assert.rejects(env.F.preparePlace(), (e) => {
		assert.equal(e.code, "place");
		assert.equal(e.missing, true);
		assert.match(e.message, /^找不到筆記資料夾：.*mine。$/);
		return true;
	});
	assert.equal(env.prefs[P + "obsidian.vaultPath"], env.gone);
	assert.ok(!fs.existsSync(env.gone));
});

test("preparePlace(): stores the folder it could write to; Documents refused: home; both refused: an error and nothing stored", async () => {
	let env = await setup();
	let notes = path.join(env.docs, "ZotMax 筆記");
	assert.deepEqual({ ...await env.F.preparePlace() }, { path: notes, fellBack: "" });
	assert.equal(env.prefs[P + "obsidian.vaultPath"], notes);
	assert.equal(env.prefs[P + "notes.app"], "folder");

	env = await setup();
	let vault = env.vault("V1");
	assert.equal((await env.F.preparePlace()).path, vault);
	assert.equal(env.prefs[P + "notes.app"], "obsidian");

	env = await setup({ noWrite: ["Documents"] });
	assert.deepEqual({ ...await env.F.preparePlace() }, { path: path.join(env.home, "ZotMax 筆記"), fellBack: "文件／ZotMax 筆記" });
	assert.equal((await env.F.place()).label, "家目錄／ZotMax 筆記");

	// The window had named the vault
	env = await setup({ noWrite: ["V1"] });
	env.vault("V1");
	let { label } = await env.F.place();
	assert.deepEqual({ ...await env.F.preparePlace() }, { path: path.join(env.docs, "ZotMax 筆記"), fellBack: label });

	env = await setup({ noWrite: ["Documents", "ZotMax 筆記"] });
	let { error, steps } = await env.make({ path: env.pdf("a.pdf") });
	assert.equal(error.code, "place");
	assert.match(error.message, /不能寫入/);
	assert.equal(steps, "");
	assert.deepEqual(env.prefs, {});
	assert.equal(env.items.size, 0, "no PDF goes into Zotero when its note can't be written");
});

// ---------- a PDF becomes a paper with a note ----------

test("a PDF Zotero knows: its reference, one note without AI and without windows", async () => {
	let env = await setup({ recognize: (pdf, e) => e.find(pdf) });
	env.collection = { id: 9, libraryID: 1 };
	let { item, noMetadata, note, steps } = await env.make({ path: env.pdf("a.pdf") });
	assert.equal(steps, "import now, import done, lookup now, lookup done, write now, write done");
	assert.equal(item.getField("title"), "Found");
	assert.deepEqual(item.collections, [9]);
	assert.equal(noMetadata, false);
	assert.equal(note.file, "Found");
	assert.deepEqual(env.syncs.map(s => [s.title, s.ai, s.quiet]), [["Found", "reuse", true]]);
	assert.deepEqual(env.selected, [item.id]);
	assert.deepEqual(env.errors, []);
});

test("not found: an article named after the file, with a note", async () => {
	let env = await setup();
	let { item, noMetadata, steps } = await env.make({ path: env.pdf("Smith 2020.PDF") });
	assert.match(steps, /lookup failed, write now, write done$/);
	assert.equal(item.getField("title"), "Smith 2020");
	assert.equal(noMetadata, true);
	assert.equal(item.getAttachments().length, 1);
	assert.equal(env.top().length, 1);
});

test("the lookup never takes longer than its limit, which is 30 s; offline Zotero is not asked (it would wait for the network)", async () => {
	assert.equal(pure.runtime.limit, 30000);
	let env = await setup({ recognize: () => new Promise(() => {}) });
	let start = Date.now();
	let out = await env.make({ path: env.pdf("a.pdf") });
	assert.ok(Date.now() - start < 1000);
	assert.match(out.steps, /lookup failed, write now, write done$/);
	env.offline = true;
	env.asked = [];
	assert.match((await env.make({ path: env.pdf("b.pdf") })).steps, /lookup failed, write now, write done$/);
	assert.deepEqual(env.asked, []);
});

test("the reference arrives later: it replaces the untouched spare, in its collections, with a new note", async () => {
	let env = await setup({ recognize: async (pdf, e) => { await wait(150); await e.find(pdf); } });
	env.collection = { id: 9, libraryID: 1 };
	let { item: spare, noMetadata } = await env.make({ path: env.pdf("a.pdf") });
	assert.equal(noMetadata, true);
	await wait(200);
	assert.equal(spare.deleted, true);
	let found = env.F.current(spare);
	assert.equal(found.getField("title"), "Found");
	assert.deepEqual(found.collections, [9]);
	assert.deepEqual(env.handed, [[`1/${spare.key}`, `1/${found.key}`]], "what the student wrote in its note goes along");
	assert.deepEqual(env.syncs.map(s => s.title), ["a", "Found"]);
	assert.equal((await env.F.preview(spare)).title, "Found", "a window that still holds the spare shows the real paper");
});

for (let [what, touch] of Object.entries({
	"a new title": item => item.setField("title", "Mine"),
	"an author": item => item.setCreators([{ lastName: "Me", creatorType: "author" }]),
	"a tag": item => item.addTag("thesis"),
	"a reading status": item => { item.tags = [{ tag: "狀態/已讀 ✅" }]; },
	"a related item": (item) => { item.relations = { "dc:relation": ["x"] }; },
	"a child note": async (item, env) => { let note = new env.Item("note"); note.parentItemID = item.id; await note.save(); },
})) {
	test(`the reference arrives later and the student gave the spare ${what}: nothing of theirs is deleted`, async () => {
		let env = await setup({ recognize: async (pdf, e) => { await wait(150); await e.find(pdf); } });
		let { item } = await env.make({ path: env.pdf("a.pdf") });
		await touch(item, env);
		await wait(200);
		assert.equal(item.deleted, false);
		assert.deepEqual(env.handed, []);
		assert.equal(env.syncs.at(-1).title, "Found", "the found paper still gets its note");
	});
}

test("a file name with spaces at its ends: the spare is still known as one, though Zotero trims titles", async () => {
	let env = await setup({ recognize: async (pdf, e) => { await wait(150); await e.find(pdf); } });
	let { item } = await env.make({ path: env.pdf(" Smith 2020 .pdf") });
	assert.equal(item.getField("title"), "Smith 2020");
	await wait(200);
	assert.equal(item.deleted, true);
});

test("the reference arrives while AI writes a draft: after that, and the draft moves to the found paper", async () => {
	let env = await setup({ recognize: async (pdf, e) => { await wait(120); await e.find(pdf); } });
	let { item: spare } = await env.make({ path: env.pdf("a.pdf") });
	env.duringSync = async (item) => {
		if (item !== spare) return;
		await wait(150);
		assert.equal(spare.deleted, false, "not under the hands of a sync");
		for (let kind of ["ai", "history"]) {
			let note = new env.Item("note");
			Object.assign(note, { fields: { kind }, parentID: spare.id });
			await note.save();
		}
	};
	await env.context.ZB.main.run([spare], { ai: "missing" });
	await wait(50);
	assert.equal(spare.deleted, true, "the draft is ZotMax's, not the student's");
	assert.equal(env.F.current(spare).getNotes().length, 2);
	assert.equal(env.syncs.at(-1).title, "Found");
});

test("the reference arrives while the spare's note is being written: the result is the found paper", async () => {
	let env = await setup({ recognize: async (pdf, e) => { await wait(120); await e.find(pdf); } });
	env.duringSync = item => (item.getField("title") === "a" ? wait(200) : null);
	let { item, noMetadata, steps } = await env.make({ path: env.pdf("a.pdf") });
	assert.equal(item.getField("title"), "Found");
	assert.equal(env.syncs.at(-1).title, "Found");
	assert.equal(noMetadata, false);
	assert.match(steps, /write done$/);
});

test("shutdown(): a reference that arrives afterwards changes nothing", async () => {
	let env = await setup({ recognize: async (pdf, e) => { await wait(150); await e.find(pdf); } });
	let { item } = await env.make({ path: env.pdf("a.pdf") });
	env.F.shutdown();
	await wait(200);
	assert.equal(item.deleted, false);
	assert.equal(env.syncs.length, 1);
});

// ---------- files and libraries ----------

test("a web page saved as .pdf and a missing file: said in plain words, nothing imported", async () => {
	let env = await setup();
	let out = await env.make({ path: env.pdf("web.pdf", "<!DOCTYPE html>login") });
	assert.equal(out.error.code, "import");
	assert.match(out.error.message, /不是 PDF/);
	assert.equal(out.error.useless, true, "the same file again would not help");
	assert.equal(out.steps, "import now, import failed");
	out = await env.make({ path: path.join(env.home, "gone.pdf") });
	assert.equal(out.error.code, "import");
	assert.match(out.error.message, /讀不到這個檔案/);
	assert.ok(!out.error.useless);
	assert.equal(env.items.size, 0);
	// A broken file is still a PDF to Zotero; a failed import can be tried again
	env.importError = new Error("disk full");
	let file = env.pdf("a.pdf");
	assert.equal((await env.make({ path: file })).error.message, "disk full");
	env.importError = null;
	assert.ok((await env.make({ path: file })).item);
});

test("the same file twice is one paper; once in the trash or changed, it is imported again", async () => {
	let env = await setup();
	let file = env.pdf("a.pdf");
	let [one, two] = await Promise.all([env.make({ path: file }), env.make({ path: file })]);
	assert.equal(one.item.id, two.item.id);
	assert.equal((await env.make({ path: file })).item.id, one.item.id);
	assert.equal(env.top().length, 1);
	one.item.deleted = true;
	let three = await env.make({ path: file });
	assert.notEqual(three.item.id, one.item.id);
	fs.writeFileSync(file, "%PDF-1.7 another paper");
	assert.notEqual((await env.make({ path: file })).item.id, three.item.id);
});

test("a library that can't take files: the PDF goes to My Library; a group that can keeps it", async () => {
	let env = await setup();
	env.libraryID = 5;
	env.libraries[5] = { editable: false, filesEditable: false };
	assert.equal((await env.make({ path: env.pdf("a.pdf") })).item.libraryID, 1);
	env.libraries[5] = { editable: true, filesEditable: false };
	assert.equal((await env.make({ path: env.pdf("b.pdf") })).item.libraryID, 1);
	env.libraries[5] = { editable: true, filesEditable: true };
	assert.equal((await env.make({ path: env.pdf("c.pdf") })).item.libraryID, 5);
});

test("a paper in Zotero: no import and no lookup; a PDF in Zotero without a reference is looked up", async () => {
	let env = await setup({ recognize: (pdf, e) => e.find(pdf) });
	let { item } = await env.make({ path: env.pdf("a.pdf") });
	assert.equal((await env.make({ item })).steps, "import skipped, lookup skipped, write now, write done");
	let pdf = new env.Item("attachment");
	pdf.file = env.pdf("b.pdf");
	await pdf.save();
	let out = await env.make({ item: pdf });
	assert.equal(out.steps, "import skipped, lookup now, lookup done, write now, write done");
	assert.equal(out.item.id, pdf.parentID);
});

test("the note can't be written: the reason and the paper, so the caller can try only that again", async () => {
	let env = await setup();
	env.syncError = "檔案被鎖住";
	let { error, steps } = await env.make({ path: env.pdf("a.pdf") });
	assert.equal(error.code, "write");
	assert.equal(error.message, "檔案被鎖住");
	assert.match(steps, /write failed$/);
	// A DOMException has a numeric code of its own
	env.duringSync = () => { throw Object.assign(new Error("no access"), { code: 18 }); };
	assert.equal((await env.make({ item: error.item })).error.code, "write");
	env.duringSync = null;
	env.syncError = "";
	assert.equal((await env.make({ item: error.item })).item, error.item);
});

test("the file is written and Notion is not: there is a note, and what went wrong beside it", async () => {
	let env = await setup();
	Object.assign(env, { syncError: "Notion：沒有權限", syncWritten: true });
	let { item, remark, steps } = await env.make({ path: env.pdf("a.pdf") });
	assert.match(steps, /write done$/);
	assert.equal(item.getField("title"), "a");
	assert.equal(remark, "Notion：沒有權限");
	env.syncError = "";
	assert.equal((await env.make({ item })).remark, "");
});

test("the window closes midway: the note is still made", async () => {
	let env = await setup();
	let out = await env.F.make(env.window, { path: env.pdf("a.pdf") }, { onStep: () => { throw new Error("can't access dead object"); } });
	assert.equal(env.syncs.length, 1);
	assert.equal(out.item.getField("title"), "a");
	delete env.window.Zotero_Tabs;
	await env.F.make(env.window, { path: env.pdf("b.pdf") });
	assert.equal(env.syncs.length, 2);
});

// ---------- the practice paper ----------

test("the practice paper: complete reference, no lookup, once per session; its PDF has a full page of text in both editions", async () => {
	let env = await setup();
	let { item, noMetadata, steps } = await env.make({ practice: true });
	assert.equal(steps, "import now, import done, lookup done, write now, write done");
	assert.equal(noMetadata, false);
	assert.deepEqual(env.asked, []);
	for (let field of ["title", "abstractNote", "date", "publicationTitle", "volume", "pages", "language"]) assert.ok(item.getField(field), field);
	let pdf = env.items.get(item.getAttachments()[0]);
	assert.deepEqual(fs.readFileSync(pdf.file), fs.readFileSync(path.join(ROOT, "content/practice/practice-zh.pdf")));
	assert.deepEqual(fs.readdirSync(env.home).filter(f => f.endsWith(".pdf")), [], "the temporary copy is gone");
	assert.equal((await env.make({ practice: true })).item, item);
	let { PARTIAL_PER_PAGE, countChars } = require("../content/scanned.js");
	for (let lang of ["zh", "en"]) {
		assert.ok(fs.readFileSync(path.join(ROOT, `content/practice/practice-${lang}.pdf`)).subarray(0, 5).equals(Buffer.from("%PDF-")));
		// One page: with less text its note would call it a scan
		let text = fs.readFileSync(path.join(ROOT, `scripts/practice/practice-${lang}.html`), "utf8").replace(/[^]*<body>/, "").replace(/<[^>]+>/g, "");
		assert.ok(countChars(text) > PARTIAL_PER_PAGE * 1.05, `${lang}: ${countChars(text)}`);
	}
	// The paper and the reference ZotMax fills in say the same
	let html = lang => fs.readFileSync(path.join(ROOT, `scripts/practice/practice-${lang}.html`), "utf8");
	let english = JSON.parse(fs.readFileSync(path.join(ROOT, "locale/en-US/catalog/first-paper.js.json"), "utf8"));
	for (let field of ["title", "abstractNote", "publicationTitle"]) {
		assert.ok(html("zh").includes(item.getField(field)), field);
		assert.ok(html("en").includes(english[item.getField(field)]), field);
	}
	let { packageFiles } = await import("../scripts/build.mjs");
	let names = packageFiles().map(f => f.name);
	for (let lang of ["zh", "en"]) assert.ok(names.includes(`content/practice/practice-${lang}.pdf`), `practice-${lang}.pdf is in the add-on`);
});

// ---------- afterwards ----------

test("再查一次: found, the paper replaces the spare; not found or offline, everything stays", async () => {
	let env = await setup();
	let { item } = await env.make({ path: env.pdf("a.pdf") });
	let pdf = env.items.get(item.getAttachments()[0]);
	assert.deepEqual({ ...(await env.F.lookUpAgain(env.window, item)) }, { item, found: false });
	assert.equal(pdf.parentID, item.id);
	env.offline = true;
	env.asked = [];
	assert.equal((await env.F.lookUpAgain(env.window, item)).found, false);
	assert.deepEqual(env.asked, []);
	env.offline = false;
	env.recognize = p => env.find(p);
	let again = await env.F.lookUpAgain(env.window, item);
	assert.equal(again.found, true);
	assert.equal(again.item.getField("title"), "Found");
	assert.equal(again.kept, false);
	assert.equal(item.deleted, true);
	assert.equal(env.syncs.at(-1).title, "Found");
	assert.equal((await env.F.lookUpAgain(env.window, item)).item, again.item, "the replaced spare leads to it");
	assert.equal(env.asked.length, 1);
});

test("再查一次 for a paper whose title the student corrected, as the window says: one paper and one note; with a tag of theirs it stays, and that is said", async () => {
	for (let [touch, kept] of [[item => item.setField("title", "My own title"), false], [item => item.addTag("thesis"), true]]) {
		let env = await setup();
		let { item } = await env.make({ path: env.pdf("a.pdf") });
		touch(item);
		env.recognize = p => env.find(p);
		env.syncError = "Notion：offline";
		env.syncWritten = true;
		let again = await env.F.lookUpAgain(env.window, item);
		assert.deepEqual([again.found, again.kept, item.deleted, again.remark], [true, kept, !kept, "Notion：offline"]);
		assert.equal(env.handed.length, kept ? 0 : 1, "its note goes along, or stays with it");
	}
});

test("the student goes on to another paper while Zotero looks one up: that one stays selected", async () => {
	let selected = [];
	let env = await setup({ recognize: async (pdf, e) => { await e.during(pdf); await e.find(pdf); } });
	env.window.ZoteroPane.getSelectedItems = () => selected;
	env.onAdd = (item) => { selected = [item.id]; };
	env.during = () => { selected = [99]; };
	await env.make({ path: env.pdf("a.pdf") });
	assert.deepEqual([env.selected, selected], [[], [99]]);
	// Nothing found: the spare doesn't take the selection either
	selected = [];
	env.recognize = env.during;
	await env.make({ path: env.pdf("none.pdf") });
	assert.deepEqual([env.selected, selected], [[], [99]]);
	env.recognize = async (pdf) => { await env.during(pdf); await env.find(pdf); };
	// Still at the PDF, or at what was selected when it began
	env.during = (pdf) => { selected = [pdf.id]; };
	let { item } = await env.make({ path: env.pdf("b.pdf") });
	selected = [99];
	env.during = () => {};
	let { item: other } = await env.make({ path: env.pdf("c.pdf") });
	assert.deepEqual(env.selected, [item.id, other.id]);
	assert.deepEqual(selected, [other.id]);
	assert.equal(env.observers.size, 0);
	// 再查一次
	env.recognize = null;
	let { item: spare } = await env.make({ path: env.pdf("d.pdf") });
	env.selected.length = 0;
	selected = [spare.id];
	env.recognize = p => env.find(p);
	let again = await env.F.lookUpAgain(env.window, spare);
	assert.deepEqual(env.selected, [again.item.id]);
});

test("再查一次, and Zotero closes in the middle: at the next start the PDF is back under its paper", async () => {
	let env = await setup();
	let { item } = await env.make({ path: env.pdf("a.pdf") });
	let pdf = env.items.get(item.getAttachments()[0]);
	let halfway;
	env.recognize = () => { halfway = { ...env.prefs }; };
	await env.F.lookUpAgain(env.window, item);
	assert.equal(env.prefs[P + "setup.lookup"], "", "nothing is left over");
	await env.F.init();
	// What the next start finds; Zotero has not read the items yet, and a PDF in a collection can't be moved before
	pdf.parentID = null;
	env.prefs = halfway;
	let loaded = false;
	env.libraries[1].waitForDataLoad = async () => { await wait(20); loaded = true; };
	let saveTx = pdf.saveTx;
	pdf.saveTx = async () => {
		if (loaded) return saveTx.call(pdf);
		pdf.parentID = null;
		throw new Error("'collections' not loaded for item");
	};
	await env.F.init();
	assert.deepEqual(env.errors, []);
	assert.equal(pdf.parentID, item.id);
	assert.equal(env.prefs[P + "setup.lookup"], "");
	// An error leaves it to the start after that
	Object.assign(env.prefs, { [P + "setup.lookup"]: JSON.stringify([1, pdf.key, item.key]) });
	pdf.parentID = null;
	pdf.saveTx = async () => { pdf.parentID = null; throw new Error("disk full"); };
	await env.F.init();
	assert.equal(env.errors.splice(0).length, 1);
	pdf.saveTx = saveTx;
	await env.F.init();
	assert.equal(pdf.parentID, item.id);
	assert.equal(env.prefs[P + "setup.lookup"], "");
	pdf.parentID = null;
	await env.F.init();
	assert.equal(pdf.parentID, null, "a PDF the student took off its paper later stays off");
});

test("candidate(): the selected paper, else the last highlighted one, else the last PDF; the trash and an empty library give none", async () => {
	let env = await setup();
	assert.equal(await env.F.candidate(env.window), null);
	let { item } = await env.make({ path: env.pdf("a.pdf") });
	let { item: other } = await env.make({ path: env.pdf("b.pdf") });
	let pdf = env.items.get(item.getAttachments()[0]);
	env.selection = [pdf];
	assert.equal(await env.F.candidate(env.window), item, "a selected PDF means its paper");
	env.selection = [];
	env.query = sql => (/itemAnnotations/.test(sql) ? [pdf.id] : other.getAttachments());
	assert.equal(await env.F.candidate(env.window), item);
	item.deleted = true;
	assert.equal(await env.F.candidate(env.window), other);
	let loose = new env.Item("attachment");
	loose.file = env.pdf("c.pdf");
	await loose.save();
	env.selection = [loose];
	assert.equal(await env.F.candidate(env.window), loose);
	loose.libraryID = 5;
	env.libraries[5] = { editable: false };
	assert.equal(await env.F.candidate(env.window), other, "a PDF without a reference can't get one in a library that can only be read");
	env.libraries[5] = { editable: true, filesEditable: false };
	assert.equal(await env.F.candidate(env.window), other, "nor in a group whose members can't edit files: Zotero could not move it to its reference");
	env.selection = [];
	env.query = () => { throw new Error("no such column"); };
	assert.equal(await env.F.candidate(env.window), null);
});

test("preview() and openPDF(): highlights are counted; the first time the side pane opens; no PDF, no reader", async () => {
	let env = await setup({ recognize: (pdf, e) => e.find(pdf) });
	let { item } = await env.make({ path: env.pdf("a.pdf") });
	let pdf = env.items.get(item.getAttachments()[0]);
	for (let type of ["highlight", "underline", "ink"]) {
		let a = new env.Item("annotation");
		Object.assign(a, { parentID: pdf.id, type });
		await a.save();
	}
	assert.deepEqual({ ...(await env.F.preview(item)) }, { title: "Found", byline: "Late · 2021", abstract: "", highlights: 2, noMetadata: false, scanned: false });
	env.fullText = "none";
	assert.equal((await env.F.preview(item)).scanned, true);
	assert.equal(await env.F.openPDF(env.window, item), true);
	assert.equal(env.revealed, 1, "the side pane opens at ZotMax: the window said to press 同步 there");
	assert.deepEqual(env.opened, [pdf.id]);
	pdf.deleted = true;
	assert.equal(await env.F.openPDF(env.window, item), false);
	assert.equal(env.revealed, 1);
});
