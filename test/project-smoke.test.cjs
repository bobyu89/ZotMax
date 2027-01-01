// 研究專案頁 (content/project.js window part, project.xhtml) through the real plugin in a mocked Zotero with jsdom
// windows: opened from the toolbar, 快速指令 and the collection menu with the selected collection (one window per main
// window, re-focused), the library root → the last project or the picker; the six cards of a fixture library with their
// states, the banner 「你現在在：4 篩選」, a select step selecting exactly its papers in the main window, next steps and
// links running catalog commands on the window's collection (stage 3's import in review mode), re-reading after a step
// settles and on focus, a switched-off stage as one line, the footer buttons following their switches, 「複製成 Markdown」
// = plainText, Esc, switched off → no window, shutdown; and never a network request or an AI call while it is open.
// 證據摘記與下一步: off → the window, 「複製成 Markdown」 and the topic page's block are 1.3.1's to the byte; on →
// 我的下一步 under the banner (write, reword, finish; real files), the evidence notes and claims in stages 5 and 6.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const records = require("../content/records.js");

const ROOT = path.join(__dirname, "..");
const ROOT_URI = "file://" + ROOT + "/";
const P = "extensions.zotero-bridge.";
const PLUGIN_ID = "zotero-bridge@bobyu89.github.io";
const NOW = "2026-12-03T09:00:00.000Z";

const MAIN_WINDOW = `<!DOCTYPE html><html><body>
<toolbar id="zotero-toolbar-item-tree">
	<hbox id="zotero-items-toolbar">
		<toolbarbutton id="zotero-tb-note-add" class="zotero-tb-button" tabindex="-1" type="menu"></toolbarbutton>
		<input id="zotero-tb-search">
	</hbox>
</toolbar>
</body></html>`;

const XHTML = {
	"chrome://zotero-bridge/content/project.xhtml": "project.xhtml",
	"chrome://zotero-bridge/content/palette.xhtml": "palette.xhtml",
};

/** The parts of IOUtils ZotMax uses, on real files; writes: the files written. */
function realFiles(writes) {
	return {
		exists: async p => fs.existsSync(p),
		readUTF8: async p => fsp.readFile(p, "utf8"),
		read: async p => new Uint8Array(await fsp.readFile(p)),
		writeUTF8: async (p, t) => {
			writes.push(p);
			await fsp.writeFile(p, t, "utf8");
		},
		makeDirectory: async p => fsp.mkdir(p, { recursive: true }),
		getChildren: async p => (await fsp.readdir(p)).map(name => path.join(p, name)),
		stat: async (p) => {
			let st = await fsp.stat(p);
			return { type: st.isDirectory() ? "directory" : "regular", size: st.size, lastModified: st.mtimeMs };
		},
	};
}

/** realIO: the notes folder is a real one (a temporary folder). */
function makeEnv({ prefs = {}, realIO = false } = {}) {
	let items = new Map();
	let collections = new Map();
	let nextID = 100;
	let descriptions = [];
	let errors = [];
	let menus = [];
	let dialogs = [];
	let launched = [];
	let requests = [];
	let selected = [];
	let selection = { items: [], collection: null };

	class MockItem {
		constructor(type, fields = {}, tags = []) {
			this.id = nextID++;
			this.key = `KEY${this.id}`;
			this.itemType = type;
			this.libraryID = 1;
			this.deleted = false;
			this.parentID = null;
			this.fields = fields;
			this.tags = tags.slice();
			this.notes = [];
			this.note = "";
			items.set(this.id, this);
		}
		get parentItem() { return this.parentID ? items.get(this.parentID) : undefined; }
		isRegularItem() { return !["note", "attachment", "annotation"].includes(this.itemType); }
		isNote() { return this.itemType === "note"; }
		getField(f) { return this.fields[f] || ""; }
		getCreators() { return []; }
		getCreatorsJSON() { return []; }
		getTags() { return this.tags.map(tag => ({ tag, type: 0 })); }
		getNotes() { return this.notes.slice(); }
		getNote() { return this.note; }
		getAttachments() { return []; }
	}

	function addCollection(id, name, parentID, members = []) {
		let c = {
			id, key: `COLL${id}`, name, parentID, libraryID: 1, deleted: false, members,
			getChildItems: () => c.members.slice(),
		};
		collections.set(id, c);
		return c;
	}

	let prefStore = Object.assign({ [P + "obsidian.structure"]: "flat", [P + "llm.provider"]: "manual" }, prefs);
	let observers = new Map();
	let dom = new JSDOM(MAIN_WINDOW);
	let win = dom.window;
	win.document.createXULElement = tag => win.document.createElement(tag);
	win.MozXULElement = { insertFTLIfNeeded: () => {} };
	win.ZoteroPane = {
		getSelectedItems: () => selection.items,
		getSelectedCollections: () => (selection.collection ? [selection.collection] : []),
		getSelectedCollection: () => selection.collection,
		selectItems: async (ids, inLibraryRoot) => {
			selected.push({ ids: ids.slice(), root: !!inLibraryRoot, collection: selection.collection && selection.collection.id });
			return ids.length;
		},
		collectionsView: {
			selectCollection: async (id) => {
				selection.collection = collections.get(id) || null;
			},
		},
	};
	let mainFocus = 0;
	win.focus = () => mainFocus++;
	win.openDialog = (url, name, features) => {
		assert.ok(XHTML[url], `a window of the plugin: ${url}`);
		assert.match(features, /chrome/);
		let d = new JSDOM(fs.readFileSync(path.join(ROOT, "content", XHTML[url]), "utf8"), { contentType: "application/xml" });
		let closed = false;
		d.window.close = () => {
			closed = true;
		};
		Object.defineProperty(d.window, "closed", { get: () => closed });
		d.window.focused = 0;
		d.window.focus = () => d.window.focused++;
		dialogs.push({ url, name, window: d.window });
		return d.window;
	};

	let Zotero = {
		isMac: false,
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
		ItemPaneManager: { registerSection: o => o.paneID, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [win],
		getMainWindow: () => win,
		getActiveZoteroPane: () => win.ZoteroPane,
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			exists: id => items.has(id),
			getByLibraryAndKey: (lib, key) => [...items.values()].find(i => i.libraryID === lib && i.key === key) || false,
			getAll: async () => [...items.values()],
		},
		Libraries: {
			userLibraryID: 1,
			get: () => ({ libraryType: "user", name: "My Library" }),
			getAll: () => [{ libraryID: 1, libraryType: "user", name: "My Library" }],
		},
		Groups: { getLibraryIDFromGroupID: () => false, getGroupIDFromLibraryID: () => 0 },
		Collections: {
			get: id => collections.get(id),
			getByLibrary: lib => [...collections.values()].filter(c => c.libraryID === lib && !c.parentID && !c.deleted),
			getByParent: (id, recursive) => {
				let direct = [...collections.values()].filter(c => c.parentID === id && !c.deleted);
				return recursive ? direct.flatMap(c => [c, ...Zotero.Collections.getByParent(c.id, true)]) : direct;
			},
			getByLibraryAndKey: (lib, key) => [...collections.values()].find(c => c.libraryID === lib && c.key === key) || false,
		},
		Utilities: {
			Internal: {
				openPreferences: () => ({ closed: false }),
				copyTextToClipboard: () => { throw new Error("the test sets project.runtime.copy"); },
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
		launchFile: p => launched.push(["file", p]),
		launchURL: u => launched.push(["url", u]),
		logError: (e) => { errors.push(e); },
		debug: () => {},
	};
	Zotero.Item = MockItem;

	// Files of the notes folder that exist (paths); nothing is ever written
	let files = new Map();
	let writes = [];
	let context = vm.createContext({
		Zotero, console, TextDecoder, TextEncoder,
		IOUtils: realIO ? realFiles(writes) : {
			exists: async p => files.has(p),
			readUTF8: async (p) => {
				if (!files.has(p)) throw new Error(`no file ${p}`);
				return files.get(p);
			},
			getChildren: async p => [...files.keys()].filter(f => f.startsWith(p + "/")),
			writeUTF8: async p => writes.push(p),
			write: async p => writes.push(p),
			makeDirectory: async p => writes.push(p),
			remove: async p => writes.push(p),
		},
		PathUtils: { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) },
		fetch: async (url) => {
			requests.push(String(url));
			throw new Error(`unexpected request ${url}`);
		},
		Components: {
			Constructor: function () {
				return function (origin, formActionOrigin, httpRealm, username, password) {
					Object.assign(this, { origin, httpRealm, username, password });
				};
			},
			interfaces: { nsILoginInfo: {} },
		},
		DOMParser: new JSDOM("").window.DOMParser,
		setTimeout: (fn, ms) => (ms >= 1000 ? 0 : setTimeout(fn, ms)),
		clearTimeout: (id) => {
			if (id) clearTimeout(id);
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
				searchLoginsAsync: async () => [],
				addLoginAsync: async l => l,
				modifyLoginAsync: async () => {},
				removeLoginAsync: async () => {},
			},
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return {
		context, Zotero, MockItem, prefStore, descriptions, errors, menus, dialogs, launched, requests, selected, selection, win, files, writes,
		addCollection, mainFocus: () => mainFocus,
	};
}

async function setup(opts) {
	let env = makeEnv(opts);
	await vm.runInContext(`startup({ id: ${JSON.stringify(PLUGIN_ID)}, version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	env.ZB = env.context.ZB;
	env.ZB.project.runtime.now = () => new Date(NOW);
	env.ZB.project.runtime.refocusMs = 0;
	env.copied = [];
	env.ZB.project.runtime.copy = text => env.copied.push(text);
	return env;
}

const tick = (ms = 10) => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(fn, what) {
	for (let i = 0; i < 200; i++) {
		let v = fn();
		if (v) return v;
		await tick(5);
	}
	assert.fail(`timed out: ${what}`);
}

/**
 * The fixture library: 跌倒回顧 (two empty sub-collections: a planet) with five papers — one included at full text with
 * an AI note, two excluded at title/abstract, two waiting for it — a PICO card with its question, a search log with a
 * formal and an exploratory entry in two databases, a topic bot with three papers waiting; and 睡眠 (one paper).
 */
function library(env) {
	let S = env.ZB.screening;
	let cfg = S.config();
	let tag = (stage, d) => S.stageTag(cfg, stage, d);
	let paper = (n, tags) => new env.MockItem("journalArticle", { title: `Falls ${n}`, date: "2024" }, tags);
	let p1 = paper(1, [tag("ta", "include"), tag("ft", "include")]);
	let p2 = paper(2, [tag("ta", "exclude")]);
	let p3 = paper(3, [tag("ta", "exclude")]);
	let p4 = paper(4, []);
	let p5 = paper(5, []);
	let ai = new env.MockItem("note", {}, ["zotero-bridge-ai"]);
	ai.parentID = p1.id;
	p1.notes.push(ai.id);
	let falls = env.addCollection(7, "跌倒回顧", null, [p1, p2, p3, p4, p5]);
	env.addCollection(71, "居家", 7, []);
	env.addCollection(72, "社區", 7, []);
	let sleep = env.addCollection(8, "睡眠", null, [paper(6, [])]);
	env.prefStore[P + "pico.cards"] = JSON.stringify({
		"library/collections/COLL7": { question: "長者運動能減少跌倒嗎？", p: "長者", i: "運動", o: "跌倒" },
	});
	env.prefStore[P + "topicBot.bots"] = JSON.stringify({
		"library/collections/COLL7": { name: "跌倒回顧", path: "跌倒回顧", query: "falls", stats: { pending: 3, high: 1, at: "2026-12-02T00:00:00Z" } },
	});
	// The search log keeps its entries as JSON in the Zotero data folder; its summary is what the page reads
	env.ZB.searchLog.summaryFor = async c => (c === falls
		? { entries: [{}, {}], formal: 1, exploratory: 1, dedupe: 0, databases: [{ name: "PubMed" }, { name: "CINAHL" }], link: "", hasLog: true }
		: null);
	return { falls, sleep, p1, p2, p3, p4, p5 };
}

/** Open the window directly (as commands.PROJECT does) and wait until it shows its project. */
async function openProject(env, collection) {
	let view = null;
	let dialog = await env.ZB.project.open(collection, env.win, { onOpen: (d, v) => { view = v; } });
	assert.ok(dialog, "the window opened");
	return { dialog, view, doc: dialog.document, root: dialog.document.getElementById("zb-project") };
}

function cards(root) {
	return [...root.querySelectorAll("section.zb-pj-stage")].map(s => ({
		id: s.getAttribute("data-zb-stage"),
		state: s.getAttribute("data-zb-state"),
		chip: s.querySelector(".zb-pj-chip").textContent,
		title: s.querySelector(".zb-pj-stage-title").textContent,
		lines: [...s.querySelectorAll(".zb-pj-lines > li")].map(li => li.textContent),
		next: (s.querySelector(".zb-pj-step") || {}).textContent || null,
		links: [...s.querySelectorAll(".zb-pj-link")].map(b => b.textContent),
		current: s.classList.contains("is-current"),
		off: (s.querySelector(".zb-pj-off") || {}).textContent || null,
	}));
}

function footer(root) {
	return [...root.querySelectorAll(".zb-pj-buttons > button")].map(b => b.getAttribute("data-zb-foot"));
}

function click(el) {
	el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent("click", { bubbles: true, cancelable: true }));
}

function press(doc, target, key) {
	let ev = new doc.defaultView.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
	target.dispatchEvent(ev);
	return ev;
}

function spies(env, names) {
	let calls = [];
	for (let name of names) {
		let [mod, fn] = name.split(".");
		env.ZB[mod][fn] = (...args) => {
			calls.push([name, ...args]);
			return Promise.resolve(null);
		};
	}
	return calls;
}

/** The records' own clock: noon, days before NOW. */
const daysAgo = n => new Date(2026, 11, 3 - n, 12).getTime();
const FALLS = "library/collections/COLL7";

/** A notes folder with records (records.js), as ZotMax or its Obsidian plugin left them: { vault, dir, add(fields, opts) → its path }. */
async function notesFolder() {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-project-"));
	let dir = path.join(vault, "ZotMax", "Records");
	await fsp.mkdir(dir, { recursive: true });
	let n = 0;
	let add = async (fields, opts) => {
		let r = Object.assign({ id: `record-${++n}`, project: FALLS, name: "跌倒回顧", time: daysAgo(n) }, fields);
		let file = path.join(dir, `${records.fileName(r)}.md`);
		await fsp.writeFile(file, records.note(r, Object.assign({ lang: "zh-TW" }, opts)));
		return file;
	};
	return {
		vault, dir, add,
		// Someone who had ZotMax before 1.4.0 switches it on themselves
		open: () => setup({ realIO: true, prefs: { [P + "feature.evidenceNotes"]: true, [P + "obsidian.vaultPath"]: vault, [P + "obsidian.vaultName"]: "論文" } }),
	};
}

test("the six cards of the fixture library: states, fact lines, next steps, links; banner 「你現在在：4 篩選」; nothing written, no network", async () => {
	let env = await setup({ prefs: { [P + "feature.evidenceNotes"]: false } });
	let { falls } = library(env);
	let { dialog, view, doc, root } = await openProject(env, falls);
	assert.equal(env.dialogs[0].url, "chrome://zotero-bridge/content/project.xhtml");
	assert.match(env.dialogs[0].name, /^zotero-bridge-project-\d+$/);
	assert.equal(doc.documentElement.getAttribute("title"), "研究專案：跌倒回顧");
	assert.equal(root.querySelector("#zb-pj-title").textContent, "研究專案：跌倒回顧");
	assert.ok(root.classList.contains("zb-classify"), "the review window's frame and tokens");
	let got = cards(root);
	assert.deepEqual(got.map(c => [c.title, c.state, c.chip]), [
		["1 研究問題", "done", "完成"], ["2 檢索", "done", "完成"], ["3 每日新文獻", "ongoing", "持續中"],
		["4 篩選", "doing", "進行中"], ["5 閱讀與評讀", "doing", "進行中"], ["6 寫作", "todo", "還沒開始"],
	]);
	assert.deepEqual(got[0].lines, ["PICO 問題卡：已寫問題句"]);
	assert.deepEqual(got[1].lines, ["檢索日誌：正式 1 筆、探索 1 筆，查過 2 個資料庫（PubMed、CINAHL）"]);
	assert.deepEqual(got[2].lines, ["每日機器人：待看 3 篇（⭐⭐⭐ 1），上次 2026-12-02", "機器人的清單需要筆記資料夾"]);
	assert.deepEqual(got[3].lines, ["5 篇：待標題摘要篩選 2、待全文篩選 0、全文納入 1、排除 2"]);
	assert.deepEqual(got[4].lines, ["1 篇要讀：AI 筆記 1/1、已讀 0/1、評讀已核對 0/1", "還沒有 GRADE"]);
	assert.deepEqual(got[5].lines, ["還沒有進度報告", "缺口論證卡 0 張", "依島文獻探討大綱：在主題頁"], "two sub-collections: the outline");
	assert.deepEqual(got.map(c => c.next), [null, "引文追蹤：從納入的研究往前往後找", "選筆記資料夾，讓機器人開始列清單",
		"選出待篩的 2 篇", "選出還沒讀的 1 篇", "寫這兩週的進度報告"]);
	assert.deepEqual(got[0].links, ["PICO 問題卡"]);
	assert.deepEqual(got.map(c => c.current), [false, false, false, true, false, false]);
	// Each card is a section named by its caption; an ordered list of six
	let sections = [...root.querySelectorAll("ol#zb-pj-stages > li > section")];
	assert.equal(sections.length, 6);
	for (let s of sections) assert.equal(doc.getElementById(s.getAttribute("aria-labelledby")).localName, "h2");
	assert.equal(sections[3].getAttribute("aria-current"), "step");
	// The banner: where you are and the current stage's next step (primary, focused)
	let banner = root.querySelector("#zb-pj-banner");
	assert.equal(banner.getAttribute("role"), "status");
	assert.equal(banner.querySelector(".zb-pj-where").textContent, "你現在在：4 篩選");
	let primary = banner.querySelector(".zb-pj-primary");
	assert.equal(primary.textContent, "選出待篩的 2 篇");
	assert.equal(doc.activeElement, primary);
	assert.equal(root.querySelector(".zb-pj-fine").textContent, "只讀 Zotero 和你的筆記，不連網、不呼叫 AI。下一步只是建議，做不做由你決定。");
	// The picker: the library's collections, top-level then sub-collections indented, with counts; this one selected
	let select = root.querySelector("#zb-pj-collection");
	assert.equal(root.querySelector('label[for="zb-pj-collection"]').textContent, "研究專案（Zotero 分類）");
	assert.deepEqual([...select.options].map(o => o.textContent), ["跌倒回顧（5）", "　居家（0）", "　社區（0）", "睡眠（1）"]);
	assert.equal(select.value, "7");
	// The model is project.js' own
	assert.deepEqual([...view.model().stages.map(s => s.state)], got.map(c => c.state));
	// Read only: the one pref it keeps, no file, no request, no AI
	assert.equal(env.prefStore[P + "project.last"], "library/collections/COLL7");
	assert.deepEqual(env.writes, []);
	assert.deepEqual(env.requests, []);
	assert.equal(dialog.closed, false);
	assert.deepEqual(env.errors, []);
});

test("entry points: the toolbar, 快速指令 and the collection menu open it with the selected collection; one window per main window", async () => {
	let env = await setup();
	let { falls, sleep } = library(env);
	let C = env.ZB.commands;
	// The toolbar: 研究專案頁… right under 快速指令…
	env.selection.collection = falls;
	let popup = env.win.document.getElementById("zotero-bridge-tb-popup");
	popup.dispatchEvent(new env.win.Event("popupshowing"));
	popup.querySelector('[data-zb-entry="project"]').dispatchEvent(new env.win.Event("command"));
	let dialog = await waitFor(() => env.dialogs[0] && env.dialogs[0].window, "the toolbar opens it");
	let root = await waitFor(() => {
		let r = dialog.document.getElementById("zb-project");
		return r && r.querySelector("section.zb-pj-stage") && r;
	}, "cards drawn");
	assert.equal(root.querySelector("#zb-pj-title").textContent, "研究專案：跌倒回顧");
	// 快速指令 with 睡眠 selected: the same window comes to the front and shows 睡眠
	env.selection.collection = sleep;
	let entry = C.paletteEntries(C.fromWindow(env.win, "palette")).find(e => e.id === "project");
	await env.ZB.palette.runEntry(env.win, entry);
	await waitFor(() => root.querySelector("#zb-pj-title").textContent === "研究專案：睡眠", "the palette switches it");
	assert.equal(env.dialogs.length, 1, "no second window");
	assert.ok(dialog.focused >= 1);
	// The collection menu: the right-clicked collection
	let collMenu = env.menus.find(o => o.menuID === "zotero-bridge-collection").menus[0];
	let item = collMenu.menus.find(m => m.l10nID === "zotero-bridge-cmd-project");
	await item.onCommand({}, { collectionTreeRows: [{ isCollection: () => true, ref: falls }] });
	await waitFor(() => root.querySelector("#zb-pj-title").textContent === "研究專案：跌倒回顧", "the collection menu switches it");
	assert.equal(env.dialogs.length, 1);
	// Closed: the next open is a new window
	press(dialog.document, root, "Escape");
	assert.equal(dialog.closed, true);
	assert.equal(env.ZB.project.isOpen, false);
	await env.ZB.project.open(falls, env.win);
	assert.equal(env.dialogs.length, 2);
	env.ZB.project.close();
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});

test("opened again while the window is still being drawn: one window, showing the collection asked for last", async () => {
	let env = await setup();
	let { falls, sleep } = library(env);
	let view = null;
	let first = env.ZB.project.open(falls, env.win, { onOpen: (d, v) => { view = v; } });
	let second = await env.ZB.project.open(sleep, env.win);
	let dialog = await first;
	assert.equal(second, dialog, "the same window");
	assert.equal(env.dialogs.length, 1, "no second window");
	assert.equal(view.collection(), sleep, "the later request wins");
	assert.equal(dialog.document.getElementById("zb-pj-title").textContent, "研究專案：睡眠");
	env.ZB.project.close();
	assert.deepEqual(env.errors, []);
});

test("library root: the last project (pref project.last); none or a stale one → the picker, which opens what is chosen", async () => {
	let env = await setup();
	let { falls } = library(env);
	// Nothing remembered: the picker
	let { dialog, view, doc, root } = await openProject(env, null);
	assert.equal(view.collection(), null);
	assert.equal(doc.documentElement.getAttribute("title"), "研究專案頁");
	assert.equal(root.querySelectorAll("section.zb-pj-stage").length, 0);
	assert.match(root.querySelector("#zb-pj-banner").textContent, /^選一個 Zotero 分類當研究專案/);
	let select = root.querySelector("#zb-pj-collection");
	assert.equal(select.options[0].textContent, "選一個分類…");
	assert.equal(select.value, "");
	assert.equal(doc.activeElement, select);
	assert.deepEqual(footer(root), ["close"]);
	assert.equal(env.prefStore[P + "project.last"], undefined, "nothing remembered yet");
	// Choosing a collection opens its project and remembers it
	select.value = "7";
	select.dispatchEvent(new doc.defaultView.Event("change"));
	await waitFor(() => root.querySelectorAll("section.zb-pj-stage").length === 6, "the chosen project");
	assert.equal(view.collection(), falls);
	assert.equal(select.options[0].textContent, "跌倒回顧（5）", "no empty choice once a project shows");
	assert.equal(env.prefStore[P + "project.last"], "library/collections/COLL7");
	env.ZB.project.close();
	assert.equal(dialog.closed, true);
	// Opened again with nothing selected (palette or toolbar at the library root): the last project
	({ view, root } = await openProject(env, null));
	assert.equal(view.collection(), falls);
	assert.equal(root.querySelectorAll("section.zb-pj-stage").length, 6);
	env.ZB.project.close();
	// The toolbar at the library root goes through the same
	env.selection.collection = null;
	env.ZB.commands.execute("project", env.ZB.commands.fromWindow(env.win, "toolbar"));
	await waitFor(() => env.dialogs.length === 3 && env.dialogs[2].window.document.querySelector("section.zb-pj-stage"), "toolbar → last project");
	env.ZB.project.close();
	// A stale value (the collection was deleted) or garbage: the picker
	for (let stale of ["library/collections/GONE1", "nonsense"]) {
		env.prefStore[P + "project.last"] = stale;
		({ view, root } = await openProject(env, null));
		assert.equal(view.collection(), null, stale);
		assert.equal(root.querySelectorAll("section.zb-pj-stage").length, 0);
		env.ZB.project.close();
	}
	falls.deleted = true;
	assert.equal(env.ZB.project.collectionForKey("library/collections/COLL7"), null);
	// A library without collections says what to do
	env.Zotero.Collections.getByLibrary = () => [];
	({ root } = await openProject(env, null));
	assert.match(root.querySelector("#zb-pj-banner").textContent, /^文獻庫裡還沒有分類/);
	assert.equal(root.querySelector("#zb-pj-collection").disabled, true);
	env.ZB.project.close();
	assert.deepEqual(env.errors, []);
});

test("next steps: 「選出待篩的 2 篇」 selects exactly those papers in the main window; commands run on the window's collection, then it reads again", async () => {
	let env = await setup();
	let { falls, p1, p4, p5 } = library(env);
	let calls = spies(env, ["topicBot.run", "pico.openCard", "progressReport.run", "main.run"]);
	env.selection.collection = null;
	let { view, root } = await openProject(env, falls);
	// The banner's step: select in the main window (its collection first), focus it; no command runs
	click(root.querySelector(".zb-pj-primary"));
	await waitFor(() => env.selected.length === 1, "items selected");
	assert.deepEqual(JSON.parse(JSON.stringify(env.selected[0])), { ids: [p4.id, p5.id], root: false, collection: 7 });
	assert.equal(env.selection.collection, falls, "the project's collection shown in the main window");
	assert.ok(env.mainFocus() >= 1, "the main window comes to the front");
	let told = "已在主視窗選出 2 篇。接下來一篇一篇看：點其中一篇，讀右邊的摘要（待全文篩選的讀全文），再按右鍵，選「ZotMax → 篩選所選文獻」。";
	assert.equal(root.querySelector("#zb-pj-message").textContent, told);
	assert.equal(env.descriptions.at(-1), told, "also in the main window, which now covers this page");
	assert.deepEqual(calls, []);
	// Stage 3 without a notes folder: 立即搜尋 (it asks for a folder) on this collection, then the page reads again
	let inboxStep = root.querySelector('[data-zb-step="inbox"]');
	assert.equal(inboxStep.getAttribute("data-zb-command"), "topic-bot-run");
	env.prefStore[P + "topicBot.bots"] = JSON.stringify({
		"library/collections/COLL7": { name: "跌倒回顧", path: "跌倒回顧", query: "falls", stats: { pending: 4, high: 2, at: "2026-12-03T00:00:00Z" } },
	});
	click(inboxStep);
	await waitFor(() => /待看 4 篇/.test(root.querySelector('[data-zb-stage="inbox"]').textContent), "read again after the step settled");
	let [name, collection, opts] = calls.shift();
	assert.equal(name, "topicBot.run");
	assert.equal(collection, falls);
	assert.deepEqual(JSON.parse(JSON.stringify(opts)), { manual: true });
	// A link that is a command: PICO 問題卡 opens the card of this collection
	click(root.querySelector('[data-zb-stage="question"] .zb-pj-link'));
	await tick();
	assert.equal(calls[0][0], "pico.openCard");
	assert.equal(calls.shift()[1], falls);
	// Stage 6: the progress report
	click(root.querySelector('[data-zb-step="write"]'));
	await tick();
	assert.deepEqual(calls.shift(), ["progressReport.run"]);
	// No AI connected: the papers not read yet are selected instead (AI 筆記 would only stop at the missing key)
	p1.notes = [];
	env.prefStore[P + "llm.provider"] = "anthropic";
	await view.refresh();
	let readStep = root.querySelector('[data-zb-step="read"]');
	assert.equal(readStep.textContent, "選出還沒讀的 1 篇");
	click(readStep);
	await waitFor(() => env.selected.length === 2, "the unread paper selected");
	assert.deepEqual(JSON.parse(JSON.stringify(env.selected.pop().ids)), [p1.id]);
	assert.deepEqual(calls, []);
	// 替 n 篇產生 AI 筆記: select them, then 同步 on exactly them
	env.prefStore[P + "llm.provider"] = "manual";
	await view.refresh();
	readStep = root.querySelector('[data-zb-step="read"]');
	assert.equal(readStep.textContent, "替 1 篇產生 AI 筆記");
	click(readStep);
	await waitFor(() => calls.length, "sync ran");
	let [runName, items, action] = calls.shift();
	assert.equal(runName, "main.run");
	assert.deepEqual([...items.map(i => i.id)], [p1.id]);
	assert.deepEqual(JSON.parse(JSON.stringify(action)), { targets: ["notion", "obsidian"], ai: "missing" });
	assert.deepEqual([...env.selected.at(-1).ids], [p1.id]);
	assert.deepEqual(env.requests, []);
	env.ZB.project.close();
	assert.deepEqual(env.errors, []);
});

test("stage 3 with a notes folder: 勾選待看的 3 篇 opens the bot's import in review mode for this collection", async () => {
	let env = await setup({ prefs: { [P + "obsidian.vaultPath"]: "/vault" } });
	let { falls } = library(env);
	let calls = spies(env, ["topicBot.importChecked"]);
	let { root } = await openProject(env, falls);
	let step = root.querySelector('[data-zb-step="inbox"]');
	assert.equal(step.textContent, "勾選待看的 3 篇（⭐⭐⭐ 1）");
	assert.ok(!root.querySelector('[data-zb-stage="inbox"]').textContent.includes("需要筆記資料夾"));
	click(step);
	await tick();
	let [name, collection, opts] = calls.pop();
	assert.equal(name, "topicBot.importChecked");
	assert.equal(collection, falls);
	assert.deepEqual(JSON.parse(JSON.stringify(opts)), { review: true });
	env.ZB.project.close();
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});

test("a switched-off stage is one line; switches and changes show when the window comes back to the front", async () => {
	let env = await setup();
	let { falls } = library(env);
	let F = env.ZB.features;
	let { dialog, root } = await openProject(env, falls);
	F.setEnabled("screening", false);
	F.setEnabled("retraction", false);
	// Not yet: the window reads again on focus (the delay is 0 in this test)
	assert.equal(root.querySelector('[data-zb-stage="screen"]').getAttribute("data-zb-state"), "doing");
	dialog.dispatchEvent(new dialog.Event("focus"));
	await waitFor(() => root.querySelector('[data-zb-stage="screen"]').getAttribute("data-zb-state") === "off", "read again on focus");
	let screen = cards(root).find(c => c.id === "screen");
	assert.deepEqual([screen.chip, screen.off, screen.lines, screen.next, screen.links], ["已關閉", "已關閉：到 設定 → ZotMax → 功能 打開", [], null, []]);
	assert.ok(root.querySelector('[data-zb-stage="screen"]').classList.contains("is-off"));
	// Where you are moves on: 5 閱讀與評讀
	assert.equal(root.querySelector(".zb-pj-where").textContent, "你現在在：5 閱讀與評讀");
	// A focus on an element inside does not count as the window coming to the front
	F.setEnabled("screening", true);
	let select = root.querySelector("#zb-pj-collection");
	select.dispatchEvent(new dialog.FocusEvent("focus"));
	await tick(20);
	assert.equal(root.querySelector('[data-zb-stage="screen"]').getAttribute("data-zb-state"), "off");
	// 重新整理 reads again
	click(root.querySelector("#zb-pj-refresh"));
	await waitFor(() => root.querySelector('[data-zb-stage="screen"]').getAttribute("data-zb-state") === "doing", "重新整理");
	env.ZB.project.close();
	assert.deepEqual(env.errors, []);
});

test("the project's collection deleted while the window is open: on focus (or 重新整理) it shows the picker without it, not the gone project", async () => {
	let env = await setup();
	let { falls, sleep } = library(env);
	let calls = spies(env, ["screening.generateReport"]);
	let { dialog, view, root } = await openProject(env, falls);
	assert.equal(view.collection(), falls);
	// Moved to the trash in the main window
	falls.deleted = true;
	dialog.dispatchEvent(new dialog.Event("focus"));
	await waitFor(() => view.collection() === null, "the picker after the collection went");
	assert.equal(root.querySelectorAll("section.zb-pj-stage").length, 0, "no cards of a deleted collection");
	let select = root.querySelector("#zb-pj-collection");
	assert.deepEqual([...select.options].map(o => o.textContent), ["選一個分類…", "睡眠（1）"]);
	assert.deepEqual(footer(root), ["close"], "no step or footer button runs on it");
	// Erased for good (Zotero.Collections.get no longer knows it): the same, through 重新整理
	select.value = String(sleep.id);
	select.dispatchEvent(new dialog.Event("change"));
	await waitFor(() => root.querySelectorAll("section.zb-pj-stage").length === 6, "睡眠");
	let get = env.Zotero.Collections.get;
	env.Zotero.Collections.get = id => (id === sleep.id ? false : get(id));
	click(root.querySelector("#zb-pj-refresh"));
	await waitFor(() => view.collection() === null, "the picker after 睡眠 was erased");
	assert.deepEqual(calls, []);
	env.ZB.project.close();
	assert.deepEqual(env.errors, []);
});

test("footer: 更新首頁與主題頁, 開啟主題頁, 開啟群島地圖 follow their switches and the notes folder; 複製成 Markdown = plainText; 關閉; Esc", async () => {
	// No notes folder, 🎓 (群島地圖 off): copy and close only
	let env = await setup();
	let { falls, sleep } = library(env);
	let { dialog, view, doc, root } = await openProject(env, falls);
	assert.deepEqual(footer(root), ["copy", "close"]);
	click(root.querySelector('[data-zb-foot="copy"]'));
	assert.deepEqual(env.copied, [env.ZB.project.plainText(view.model())]);
	assert.match(env.copied[0], /^## 🧭 研究專案：六個階段\n\n你現在在：\*\*4 篩選\*\* · 下一步：選出待篩的 2 篇\n/);
	assert.doesNotMatch(env.copied[0], /\[\[/);
	assert.equal(root.querySelector("#zb-pj-message").textContent, "已複製成 Markdown。");
	// 群島地圖 on: only for a planet (two or more sub-collections) or an island
	env.ZB.features.setEnabled("planetMap", true);
	await view.refresh();
	assert.deepEqual(footer(root), ["planet", "copy", "close"]);
	let calls = spies(env, ["planet.openForCollection", "dashboard.runFromMenu"]);
	click(root.querySelector('[data-zb-foot="planet"]'));
	await tick();
	assert.deepEqual(calls.shift(), ["planet.openForCollection", falls]);
	await view.show(sleep);
	assert.deepEqual(footer(root), ["copy", "close"], "睡眠 is no planet");
	// 關閉 and Esc close
	click(root.querySelector('[data-zb-foot="close"]'));
	assert.equal(dialog.closed, true);
	({ dialog, doc, root } = await openProject(env, falls));
	let ev = press(doc, root.querySelector("#zb-pj-collection"), "Escape");
	assert.equal(ev.defaultPrevented, true);
	assert.equal(dialog.closed, true);
	assert.equal(env.ZB.project.windowCount, 0);

	// A notes folder (Obsidian) with the topic page: 更新首頁與主題頁 (研究儀表板 on), 開啟主題頁 through main.openNote
	let vault = await setup({ prefs: { [P + "obsidian.vaultPath"]: "/vault", [P + "obsidian.vaultName"]: "論文" } });
	let lib = library(vault);
	vault.ZB.features.setEnabled("planetMap", false);
	let settings = await vault.ZB.main.readSettings();
	let page = vault.ZB.core.topicPage(settings, "跌倒回顧", vault.ZB.topics.topicFileName("跌倒回顧"));
	let rel = [...page.dirParts, page.name].join("/");
	vault.files.set(path.join("/vault", ...rel.split("/")) + ".md", "---\ntype: topic\n---\n");
	({ root } = await openProject(vault, lib.falls));
	assert.deepEqual(footer(root), ["dashboard", "topic", "copy", "close"]);
	let vcalls = spies(vault, ["dashboard.runFromMenu"]);
	click(root.querySelector('[data-zb-foot="dashboard"]'));
	await tick();
	assert.deepEqual(vcalls.shift(), ["dashboard.runFromMenu"]);
	click(root.querySelector('[data-zb-foot="topic"]'));
	assert.equal(vault.launched.length, 1);
	assert.equal(vault.launched[0][0], "url");
	assert.match(vault.launched[0][1], /^obsidian:\/\/open\?vault=/);
	// 研究儀表板 off: no 更新 button; the topic page that exists still opens
	vault.ZB.features.setEnabled("dashboard", false);
	await root.ownerDocument.defaultView.dispatchEvent(new root.ownerDocument.defaultView.Event("focus"));
	await waitFor(() => !footer(root).includes("dashboard"), "dashboard off");
	assert.deepEqual(footer(root), ["topic", "copy", "close"]);
	vault.ZB.project.close();
	// A plain folder: the topic page opens as a file
	vault.prefStore[P + "notes.app"] = "folder";
	vault.ZB.features.setEnabled("dashboard", true);
	({ root } = await openProject(vault, lib.falls));
	click(root.querySelector('[data-zb-foot="topic"]'));
	assert.deepEqual(vault.launched.at(-1), ["file", path.join("/vault", ...rel.split("/")) + ".md"]);
	vault.ZB.project.close();
	assert.deepEqual([...env.requests, ...vault.requests], []);
	assert.deepEqual(vault.writes, []);
	assert.deepEqual([...env.errors, ...vault.errors], []);
});

test("switched off: no window (the usual notice); shutdown closes it and leaves no listener", async () => {
	let env = await setup();
	let { falls } = library(env);
	env.ZB.features.setEnabled("projectPage", false);
	assert.equal(await env.ZB.project.open(falls, env.win), null);
	assert.equal(env.dialogs.length, 0);
	assert.match(env.descriptions.pop(), /研究專案頁/);
	env.ZB.features.setEnabled("projectPage", true);
	let { dialog } = await openProject(env, falls);
	assert.equal(env.ZB.project.windowCount, 1);
	let project = env.ZB.project;
	await vm.runInContext("shutdown()", env.context);
	assert.equal(dialog.closed, true);
	assert.equal(project.windowCount, 0);
	assert.equal(project.isOpen, false);
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});

test("closed while it is still loading (shutdown, the main window closing): no 「沒有開啟」 notice, nothing logged", async () => {
	let env = await setup();
	let { falls } = library(env);
	let open = env.win.openDialog;
	// A window whose document takes its time
	let slow = () => {
		let closed = false;
		return { document: { readyState: "loading", getElementById: () => null }, get closed() { return closed; }, close() { closed = true; }, focus() {} };
	};
	env.win.openDialog = slow;
	let pending = env.ZB.project.open(falls, env.win);
	await tick(20);
	env.ZB.project.shutdown();
	assert.equal(await pending, null);
	pending = env.ZB.project.open(falls, env.win);
	await tick(20);
	env.win.dispatchEvent(new env.win.Event("unload"));
	assert.equal(await pending, null);
	assert.deepEqual(env.descriptions, [], "no notice for a window closed on purpose");
	assert.deepEqual(env.errors, []);
	assert.equal(env.ZB.project.windowCount, 0);
	env.win.openDialog = open;
});

test("a window that can't open is reported in words; the main window closing closes it", async () => {
	let env = await setup();
	let { falls } = library(env);
	let { dialog } = await openProject(env, falls);
	env.win.dispatchEvent(new env.win.Event("unload"));
	assert.equal(dialog.closed, true);
	assert.equal(env.ZB.project.windowCount, 0);
	let open = env.win.openDialog;
	env.win.openDialog = () => { throw new Error("no chrome package"); };
	assert.equal(await env.ZB.project.open(falls, env.win), null);
	assert.equal(env.descriptions.pop(), "研究專案頁沒有開啟（no chrome package）。可以改用工具列的 ZotMax 按鈕或右鍵選單。");
	assert.equal(env.errors.length, 1, "logged for the debug output");
	env.win.openDialog = open;
	assert.equal(env.ZB.project.windowCount, 0);
});

// ---------- 證據摘記與下一步 ----------

test("證據摘記與下一步 off: the window, 「複製成 Markdown」 and the topic page's 🧭 block are 1.3.1's to the byte, whatever notes there are", async () => {
	// fixtures/project-1.3.1.json: this function run on ZotMax 1.3.1
	let folder = await notesFolder();
	await folder.add({ type: "next", text: "寫信問圖書館" });
	await folder.add({ type: "evidence", text: "運動組跌倒少三成", source: "library/KEY100", paper: "Chen（2024）" });
	let env = await setup({ realIO: true, prefs: {
		[P + "feature.evidenceNotes"]: false, [P + "obsidian.vaultPath"]: folder.vault, [P + "obsidian.vaultName"]: "論文",
		[P + "evidenceNotes.steps"]: JSON.stringify({ [FALLS]: [{ id: "step-1", text: "約老師討論", time: daysAgo(1), name: "跌倒回顧" }] }),
	} });
	let { falls } = library(env);
	let { root } = await openProject(env, falls);
	click(root.querySelector('[data-zb-foot="copy"]'));
	let settings = await env.ZB.main.readSettings();
	let got = {
		window: root.outerHTML, copied: env.copied[0],
		board: await env.ZB.project.blockFor(falls, { settings, layout: "board" }),
		classic: await env.ZB.project.blockFor(falls, { settings, layout: "classic" }),
	};
	let old = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "project-1.3.1.json"), "utf8"));
	// 1.5.2: reading comes before GRADE, with AI too
	old.window = old.window.replace('data-zb-step="read" data-zb-command="grade" data-zb-focus="step:read">為主要結果指標評 GRADE 證據確定性<', 'data-zb-step="read" data-zb-focus="step:read">選出還沒讀的 1 篇<');
	assert.deepEqual(got, old);
	assert.deepEqual(env.writes, []);
	env.ZB.project.close();
	assert.deepEqual(env.errors, []);
});

/** The window's 我的下一步 block as text: { heading, steps: [the lines], buttons: [every button's words] }. */
function mine(root) {
	let el = root.querySelector("#zb-pj-mine");
	return el && {
		heading: (el.querySelector("h2") || {}).textContent || null,
		steps: [...el.querySelectorAll(".zb-pj-step-text")].map(s => s.textContent),
		buttons: [...el.querySelectorAll("button")].map(b => b.textContent),
	};
}

const byText = (el, text) => [...el.querySelectorAll("button")].find(b => b.textContent === text);

test("on: 我的下一步 under the banner, evidence notes by paper in stage 5, claims in stage 6; the Markdown has the steps", async () => {
	let folder = await notesFolder();
	let evidence = (id, over) => Object.assign({ id, type: "evidence", source: "library/KEY100", paper: "Chen（2024）", annotation: "ANN1", page: "5",
		uri: "zotero://open-pdf/library/items/KEY900?page=5&annotation=ANN1" }, over);
	await folder.add(evidence("evidence-1", { text: "運動組跌倒少三成", next: "查分組方法" }));
	await folder.add(evidence("evidence-2", { text: "只收一家醫院", page: "7" }));
	await folder.add(evidence("evidence-3", { text: "跌倒多半在夜間", source: "library/KEY101", paper: "Lin（2023）", uri: "zotero://select/library/items/KEY900", project: "library/collections/COLL71", name: "跌倒回顧/居家" }));
	let link = (role, id) => ({ role, id, path: `ZotMax/Records/${id}`, text: id });
	await folder.add({ id: "claim-1", type: "claim", text: "運動能減少跌倒" }, { links: [link("support", "evidence-1")] });
	await folder.add({ id: "claim-2", type: "claim", text: "夜間要加強巡房" }, { links: [link("support", "evidence-3")] });
	await folder.add({ id: "claim-3", type: "claim", text: "成本不高" }, { links: [link("support", "evidence-9")] });
	await folder.add({ id: "next-1", type: "next", text: "寫信問圖書館" });
	await folder.add({ id: "next-2", type: "next", text: "約老師討論", project: "library/collections/COLL71", time: new Date(2025, 11, 20, 12).getTime() });
	await folder.add({ id: "next-3", type: "next", text: "別的研究的事", project: "library/collections/COLL8" });
	await folder.add({ id: "next-4", type: "next", text: "重跑檢索", time: daysAgo(30) });

	let env = await folder.open();
	let { falls, p1, p2 } = library(env);
	assert.deepEqual([p1.key, p2.key], ["KEY100", "KEY101"]);
	env.ZB.retraction.isRetracted = item => item === p2;
	let pdf = new env.MockItem("attachment");
	pdf.key = "KEY900";
	pdf.isFileAttachment = () => true;
	let opened = [];
	env.Zotero.Reader = { open: async (id, at) => opened.push([id, JSON.parse(JSON.stringify(at))]) };
	let { view, doc, root } = await openProject(env, falls);

	// The banner comes first and is as before; the student's steps are not in the live region
	let banner = root.querySelector("#zb-pj-banner");
	assert.equal(banner.querySelector(".zb-pj-where").textContent, "你現在在：4 篩選");
	assert.equal(banner.nextElementSibling.id, "zb-pj-mine");
	assert.equal(banner.querySelector("#zb-pj-mine"), null);
	// Newest first, three at most, a sub-collection's with its name, another project's not at all
	assert.deepEqual(mine(root), {
		heading: "我的下一步",
		steps: ["（12/2）查分組方法", "（11/26）寫信問圖書館", "（11/3）重跑檢索"],
		buttons: ["做完了", "修改", "做完了", "修改", "做完了", "修改", "還有 1 個", "＋ 寫下我的下一步"],
	});
	byText(root, "還有 1 個").focus();
	click(byText(root, "還有 1 個"));
	assert.deepEqual(mine(root).steps.slice(3), ["居家：（2025/12/20）約老師討論"]);
	assert.equal(doc.activeElement.textContent, "收起", "the focus stays");
	click(byText(root, "收起"));
	assert.equal(mine(root).steps.length, 3);
	assert.equal(root.querySelector('#zb-pj-mine [data-zb-focus^="mine:done"]').getAttribute("aria-label"), "做完了：查分組方法");

	// Stage 5: the count opens the list, by paper
	let read = root.querySelector('[data-zb-stage="read"]');
	assert.deepEqual(cards(root)[4].lines.slice(0, 2), ["1 篇要讀：AI 筆記 1/1、已讀 0/1、評讀已核對 0/1", "還沒有 GRADE"]);
	let notes = read.querySelector("details");
	assert.equal(notes.open, false);
	assert.equal(notes.querySelector("summary").textContent, "證據摘記：3 筆");
	assert.deepEqual([...notes.querySelectorAll(".zb-pj-paper")].map(p => p.textContent), ["Chen（2024）", "Lin（2023）已撤稿"]);
	assert.deepEqual([...notes.querySelectorAll("li")].map(li => [...li.children].map(c => c.textContent)), [
		["運動組跌倒少三成", "p. 5", "回到 PDF"], ["只收一家醫院", "p. 7", "回到 PDF"], ["跌倒多半在夜間", "p. 5", "居家", "在 Zotero 開啟"],
	]);
	// Open stays open when the window reads again
	notes.open = true;
	notes.dispatchEvent(new doc.defaultView.Event("toggle"));
	await view.refresh();
	notes = root.querySelector('[data-zb-stage="read"] details');
	assert.equal(notes.open, true);
	click(byText(notes, "運動組跌倒少三成"));
	await tick();
	assert.match(env.launched.at(-1)[1], /^obsidian:\/\/open\?vault=.*Records.*2026-12-02/);
	click(byText(notes, "回到 PDF"));
	await tick();
	assert.deepEqual(opened, [[pdf.id, { pageIndex: 4, annotationID: "ANN1" }]]);
	pdf.deleted = true;
	click(byText(notes, "回到 PDF"));
	await tick();
	assert.equal(root.querySelector("#zb-pj-message").textContent, "在 Zotero 找不到這段原文，可能已經刪掉了。");

	// Stage 6: a claim that cites a retracted paper or a missing note is marked
	let write = root.querySelector('[data-zb-stage="write"] details');
	assert.equal(write.querySelector("summary").textContent, "主張：3 句（2 句要回查）");
	assert.deepEqual([...write.querySelectorAll("li")].map(li => li.textContent), ["運動能減少跌倒", "夜間要加強巡房要回查", "成本不高要回查"]);
	assert.equal(root.querySelector(".zb-pj-fine").textContent, "只讀 Zotero 和你的筆記，不連網、不呼叫 AI；你按按鈕時才會寫筆記。下一步只是建議，做不做由你決定。");

	// The copy and the topic page's block
	click(root.querySelector('[data-zb-foot="copy"]'));
	let line = "我的下一步：查分組方法（12/2）；寫信問圖書館（11/26）；重跑檢索（11/3）；還有 1 個";
	assert.ok(env.copied[0].startsWith(`## 🧭 研究專案：六個階段\n\n你現在在：**4 篩選** · 下一步：選出待篩的 2 篇\n\n${line}\n\n- `), env.copied[0]);
	assert.match(env.copied[0], /還沒有 GRADE；證據摘記：3 筆\n/);
	assert.match(env.copied[0], /；主張：3 句（2 句要回查）\n/);
	let settings = await env.ZB.main.readSettings();
	let board = (await env.ZB.project.blockFor(falls, { settings, layout: "board" })).split("\n");
	assert.match(board[1], /^> 你現在在：.* {2}$/);
	assert.deepEqual(board.slice(2, 4), [`> ${line}`, ">"]);

	// Opening and reading wrote no note; the collections' names for the Obsidian plugin at most
	assert.deepEqual(env.writes.filter(p => !p.includes("projects.json")), []);
	env.ZB.project.close();
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});

function type(input, text) {
	input.focus();
	input.value = text;
	input.dispatchEvent(new input.ownerDocument.defaultView.Event("input", { bubbles: true }));
}

test("我的下一步: written, reworded and finished in place; what is being typed survives a redraw, another project and closing", async () => {
	let folder = await notesFolder();
	let kept = await folder.add({ id: "evidence-1", type: "evidence", text: "運動組跌倒少三成", next: "查分組方法" });
	await fsp.appendFile(kept, "\n學生自己加的一段。\n");
	let env = await folder.open();
	let { falls, sleep } = library(env);
	let { dialog, view, doc, root } = await openProject(env, falls);
	let notes = () => fs.readdirSync(folder.dir).length;

	// Esc puts the form away, not the window
	click(byText(root, "＋ 寫下我的下一步"));
	let input = root.querySelector("#zb-pj-mine-new");
	assert.equal(doc.activeElement, input);
	assert.equal(root.querySelector('label[for="zb-pj-mine-new"]').textContent, "寫下我的下一步");
	type(input, "不要了");
	press(doc, input, "Escape");
	assert.equal(dialog.closed, false);
	assert.equal(root.querySelector("#zb-pj-mine input"), null);
	assert.equal(doc.activeElement.textContent, "＋ 寫下我的下一步");
	assert.equal(notes(), 1);

	// Typed, not saved: read again, another project and back, closed and opened again
	click(byText(root, "＋ 寫下我的下一步"));
	type(root.querySelector("#zb-pj-mine-new"), "寫信問圖書館");
	let before = root.querySelector("#zb-pj-mine-new");
	await view.refresh();
	assert.equal(root.querySelector("#zb-pj-mine-new"), before, "the field being typed in is not replaced");
	await view.show(sleep);
	assert.equal(root.querySelector("#zb-pj-mine-new"), null, "睡眠 has its own");
	assert.deepEqual(mine(root).buttons, ["＋ 寫下我的下一步"], "no step: only the quiet line");
	assert.equal(mine(root).heading, null);
	env.ZB.project.close();
	({ dialog, view, doc, root } = await openProject(env, falls));
	input = root.querySelector("#zb-pj-mine-new");
	assert.equal(input.value, "寫信問圖書館");

	// Enter of an input method picks a word; the next one saves, as a note of its own
	input.focus();
	input.dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true }));
	await tick();
	assert.equal(notes(), 1);
	press(doc, input, "Enter");
	await waitFor(() => mine(root).steps.length === 2, "the new step");
	assert.equal(root.querySelector("#zb-pj-mine input"), null);
	assert.match(mine(root).steps[0], /^（(?:\d{4}\/)?\d+\/\d+）寫信問圖書館$/);
	let file = fs.readdirSync(folder.dir).find(f => f.includes("寫信問圖書館"));
	let text = fs.readFileSync(path.join(folder.dir, file), "utf8");
	assert.match(text, /\n- \[ \] 寫信問圖書館\n$/);
	assert.equal(records.parse(text).project, FALLS);

	// 修改: the step of an evidence note, in its own file; nothing else in it moves
	let was = fs.readFileSync(kept, "utf8");
	let li = [...root.querySelectorAll("#zb-pj-mine li")].find(l => l.textContent.includes("查分組方法"));
	click(byText(li, "修改"));
	input = root.querySelector("#zb-pj-mine li input");
	assert.equal(input.value, "查分組方法");
	type(input, "查分組與盲性");
	click(byText(input.closest("div"), "儲存"));
	await waitFor(() => mine(root).steps.some(s => s.endsWith("查分組與盲性")), "reworded");
	assert.equal(fs.readFileSync(kept, "utf8"), was.replace("- [ ] 查分組方法", "- [ ] 查分組與盲性"));

	// 做完了: ticked in the note, the note stays
	li = [...root.querySelectorAll("#zb-pj-mine li")].find(l => l.textContent.includes("查分組與盲性"));
	click(byText(li, "做完了"));
	await waitFor(() => mine(root).steps.length === 1, "finished");
	assert.equal(fs.readFileSync(kept, "utf8"), was.replace("- [ ] 查分組方法", "- [x] 查分組與盲性"));
	assert.equal(root.querySelector("#zb-pj-message").textContent, "「查分組與盲性」做完了。");

	// Nothing written: said next to the field, the text stays
	click(byText(root, "＋ 寫下我的下一步"));
	press(doc, root.querySelector("#zb-pj-mine-new"), "Enter");
	await waitFor(() => root.querySelector("#zb-pj-mine-new-error").textContent, "empty");
	assert.equal(root.querySelector("#zb-pj-mine-new-error").textContent, "先寫下一步要做什麼，再按「儲存」。");
	type(root.querySelector("#zb-pj-mine-new"), "約老師討論");
	fs.renameSync(folder.vault, folder.vault + "-gone");
	press(doc, root.querySelector("#zb-pj-mine-new"), "Enter");
	await waitFor(() => root.querySelector("#zb-pj-mine-new-error").textContent.includes("找不到筆記資料夾"), "the folder is gone");
	assert.equal(root.querySelector("#zb-pj-mine-new").value, "約老師討論");
	assert.equal(fs.existsSync(folder.vault), false, "no new folder in its place");
	await view.refresh();
	assert.ok(root.querySelector('#zb-pj-mine-new'));
	fs.renameSync(folder.vault + "-gone", folder.vault);
	press(doc, root.querySelector("#zb-pj-mine-new"), "Enter");
	await waitFor(() => mine(root).steps.length === 2, "saved after all");
	env.ZB.project.close();
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});

test("我的下一步 changed in Obsidian meanwhile: 「做完了」 doesn't claim it, a rewording is kept for a new step; a double click finishes one step", async () => {
	let folder = await notesFolder();
	let file = await folder.add({ type: "next", text: "寫信問圖書館" });
	await folder.add({ type: "next", text: "約老師討論" });
	let env = await folder.open();
	let { falls } = library(env);
	let { doc, root } = await openProject(env, falls);
	let edit = (from, to) => fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(from, to));
	let line = text => [...root.querySelectorAll("#zb-pj-mine li")].find(l => l.textContent.includes(text));
	let message = () => root.querySelector("#zb-pj-message").textContent;

	edit("- [ ] 寫信問圖書館", "- [ ] 寫信問館員");
	click(byText(line("寫信問圖書館"), "做完了"));
	await waitFor(() => line("寫信問館員"), "read again");
	assert.equal(message(), "這個下一步在別的地方改過、做完或刪掉了，這裡已經重新讀取。");
	assert.match(fs.readFileSync(file, "utf8"), /- \[ \] 寫信問館員/);

	click(byText(line("寫信問館員"), "修改"));
	type(root.querySelector("#zb-pj-mine li input"), "星期五以前寫信問館員");
	edit("- [ ] 寫信問館員", "- [x] 寫信問館員");
	press(doc, root.querySelector("#zb-pj-mine li input"), "Enter");
	await waitFor(() => root.querySelector("#zb-pj-mine > div input"), "the form that keeps the words");
	let input = root.querySelector("#zb-pj-mine > div input");
	assert.equal(input.value, "星期五以前寫信問館員");
	assert.equal(doc.activeElement, input);
	assert.match(root.querySelector("#zb-pj-mine [role=alert]").textContent, /^還沒存：原來的下一步在別的地方改過、做完或刪掉了。/);
	press(doc, input, "Enter");
	await waitFor(() => mine(root).steps.length === 2, "a step of its own");
	assert.equal(root.querySelector("#zb-pj-mine input"), null);
	assert.match(mine(root).steps[0], /星期五以前寫信問館員$/);

	// The second click of a double click lands on the step that moved up
	let second = new doc.defaultView.MouseEvent("click", { bubbles: true, cancelable: true, detail: 2 });
	byText(line("約老師討論"), "做完了").dispatchEvent(second);
	await tick(20);
	assert.equal(mine(root).steps.length, 2);
	env.ZB.project.close();
	assert.deepEqual(env.errors, []);
});

test("我的下一步 without a notes folder is kept in Zotero; with the folder gone the page says what is missing", async () => {
	let env = await setup();
	let { falls } = library(env);
	let { doc, root } = await openProject(env, falls);
	click(byText(root, "＋ 寫下我的下一步"));
	type(root.querySelector("#zb-pj-mine-new"), "寫信問圖書館");
	press(doc, root.querySelector("#zb-pj-mine-new"), "Enter");
	await waitFor(() => mine(root).steps.length === 1, "saved");
	assert.equal(JSON.parse(env.prefStore[P + "evidenceNotes.steps"])[FALLS][0].text, "寫信問圖書館");
	click(byText(root, "修改"));
	type(root.querySelector("#zb-pj-mine li input"), "打電話問圖書館");
	press(doc, root.querySelector("#zb-pj-mine li input"), "Enter");
	await waitFor(() => mine(root).steps[0] && mine(root).steps[0].endsWith("打電話問圖書館"), "reworded");
	click(byText(root, "做完了"));
	await waitFor(() => mine(root).steps.length === 0, "finished");
	assert.deepEqual(JSON.parse(env.prefStore[P + "evidenceNotes.steps"]), {});
	assert.deepEqual(env.writes, []);
	env.ZB.project.close();
	assert.deepEqual(env.errors, []);

	env = await setup({ prefs: { [P + "feature.evidenceNotes"]: true, [P + "obsidian.vaultPath"]: "/vault" } });
	({ root } = await openProject(env, library(env).falls));
	assert.equal(root.querySelector("#zb-pj-mine .zb-pj-hint").textContent, "找不到筆記資料夾「/vault」，存在裡面的下一步、證據摘記和主張現在讀不到。");
	assert.equal(root.querySelectorAll("section.zb-pj-stage").length, 6, "the rest of the page is there");
	env.ZB.project.close();
	assert.deepEqual(env.errors, []);
});
