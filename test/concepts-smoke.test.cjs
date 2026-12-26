// Concept hub notes (概念卡片) through the real plugin in a mocked Zotero: built after a manual sync and
// from the toolbar button or 快速指令, user content kept, cards never deleted, never failing a sync, the dashboard's
// 熱門概念 section; an 「AI 綜整（草稿）」 block left by 0.43.0's AI synthesis (removed in 0.44.0) is kept as it is.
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

// The parts of Zotero, Gecko and the plugin scope that a sync and the dashboard touch (copied from dashboard-smoke)
function makeEnv({ prefs, fetch, confirm = () => true }) {
	let items = new Map();
	let nextID = 100;
	let menus = [];
	let panes = [];
	let progressLines = [];
	let descriptions = [];
	let errors = [];
	let saves = [];
	let confirms = [];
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
		getCollections() { return (this.fields.collectionIDs || []).slice(); }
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
	let prefStore = Object.assign({ "extensions.zotero-bridge.obsidian.structure": "flat" }, prefs);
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
		Libraries: { userLibraryID: 1, get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: {
			get: ids => (Array.isArray(ids) ? ids.map(id => collections.get(id)) : collections.get(ids)),
			getByParent: id => [...collections.values()].filter(c => c.parentID === id),
		},
		// tags.js: getID(name) → tagID, or false when no item has ever had the tag
		Tags: { getID: name => (knownTags.has(name) ? 1 : false) },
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
		readUTF8: async p => fsp.readFile(p, "utf8"),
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
		context, MockItem, items, menus, panes, progressLines, descriptions, errors, saves, confirms, prefStore, addCollection,
		setActiveCollection: (c) => { activeCollection = c; },
	};
}

// Building concept cards never goes online; any request is a failure
function offline(log) {
	return async (url) => {
		log.push({ url });
		throw new Error(`unexpected request ${url}`);
	};
}

async function setup(opts = {}) {
	let vault = opts.vault === null ? "" : await fsp.mkdtemp(path.join(os.tmpdir(), "zb-concepts-"));
	let requests = [];
	let env = makeEnv({
		fetch: offline(requests),
		confirm: opts.confirm,
		prefs: Object.assign({
			"extensions.zotero-bridge.obsidian.vaultPath": vault,
			"extensions.zotero-bridge.obsidian.folder": "Zotero",
			"extensions.zotero-bridge.obsidian.createBase": false,
		}, opts.prefs),
	});
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	return Object.assign(env, { vault, requests });
}

function paper(env, n, fields = {}) {
	return new env.MockItem("journalArticle", Object.assign({
		key: `PAPER${String(n).padStart(3, "0")}`,
		title: `Study ${n} of fall prevention`,
		year: String(2020 + n),
		citationKey: `author${n}`,
		creators: [{ firstName: "Mei", lastName: `Author${n}`, creatorType: "author" }],
	}, fields));
}

// The AI note as main.js stores it, with 關鍵概念 links and the structured-data block
function addAINote(env, item, concepts, study, extra = "") {
	let ZB = env.context.ZB;
	let note = new env.MockItem("note", { tags: ["zotero-bridge-ai"] });
	note.parentID = item.id;
	item.children.push(note.id);
	note.setNote(`<h1>🤖 AI 文獻筆記</h1>\n<p><em>由 test-model 於 2026-10-01T00:00:00Z 產生（ZotMax）</em></p>\n`
		+ ZB.markdown.mdToHtml(`## 一句話摘要\n\n${item.fields.title} 的摘要。\n\n## 主要結果\n\n${extra || "沒有差異。"}\n\n## 關鍵概念\n\n`
			+ concepts.map(c => `- [[${c}]]：說明`).join("\n")
			+ `\n\n${ZB.llm.studyDataBlock(ZB.llm.normalizeStudyData(study))}`));
	return note;
}

function library(env) {
	let a = paper(env, 1);
	addAINote(env, a, ["Self-efficacy", "Fall prevention", "跌倒"], { study_design: "RCT", evidence_level: "2", measures: ["Morse Fall Scale"] }, "自我效能分數提升 12.5 分。");
	let b = paper(env, 2, { title: "長期照護機構住民跌倒預防" });
	addAINote(env, b, ["self efficacy", "Accidental Falls"], { study_design: "cohort", measures: ["Morse Fall Scale"] });
	let c = paper(env, 3);
	addAINote(env, c, ["自我效能"], {});
	let d = paper(env, 4);
	return [a, b, c, d];
}

function conceptDir(env) {
	return path.join(env.vault, "Zotero", "概念");
}

function read(env, name) {
	return fs.readFileSync(path.join(conceptDir(env), name), "utf8");
}

/** 更新概念卡片 as the toolbar button and 快速指令 run it (commands.js). */
function tools(env) {
	let C = env.context.ZB.commands;
	assert.equal(C.get("concepts").l10n, "zotero-bridge-menu-concepts-update");
	return {
		update: { onCommand: () => C.execute("concepts") },
	};
}

async function settle(check) {
	for (let i = 0; i < 400 && !check(); i++) await new Promise(r => setTimeout(r, 5));
	assert.ok(check(), "timed out");
}

test("a manual sync writes the cards and the index; the dashboard links them; 快速指令 or the toolbar rebuilds keeping the user's text", async () => {
	let env = await setup();
	let ZB = env.context.ZB;
	let items = library(env);
	await ZB.main.run(items, { targets: ["obsidian"], ai: "reuse" });
	assert.deepEqual(env.errors, []);

	assert.deepEqual(fs.readdirSync(conceptDir(env)).sort(), [
		"Accidental Falls.md", "Fall prevention.md", "Morse Fall Scale.md", "Self-efficacy.md", "概念索引.md", "自我效能.md", "跌倒.md",
	]);
	let se = read(env, "Self-efficacy.md");
	assert.match(se, /^---\ntype: "concept"\nconcept: "Self-efficacy"\nconcept_types:\n {2}- "概念"\npapers: 2\naliases:\n {2}- "self efficacy"\ncssclasses:\n {2}- "zotmax-note"\n {2}- "zm-concept"\nupdated: "[^"]+"\n---\n\n# Self-efficacy\n\n## 📖 我的定義\n/);
	assert.match(se, /> \[!zm-board\] 概念總覽\n/, "the 看板 card (the default layout)");
	assert.match(se, /> \| \[\[Zotero\/author2\\\|長期照護機構住民跌倒預防\]\] \| 2022 \| cohort \| {2}\| 長期照護機構住民跌倒預防 的摘要。 \|\n> \| \[\[Zotero\/author1\\\|Study 1 of fall prevention\]\] \| 2021 \| RCT \| 2 \| Study 1 of fall prevention 的摘要。 \|/);
	assert.match(se, /\[MeSH：Self-efficacy\]\(https:\/\/www\.ncbi\.nlm\.nih\.gov\/mesh\/\?term=Self-efficacy\)/);
	assert.match(se, /> > \[!zm-chart\] 常一起出現\n> > \[\[Zotero\/概念\/Morse Fall Scale\|Morse Fall Scale\]\] ▰{6} 2/);
	assert.match(read(env, "Morse Fall Scale.md"), /concept_types:\n {2}- "測量工具"\npapers: 2/);
	let index = read(env, "概念索引.md");
	assert.match(index, /> \[!zm-meta\]- 🧠 6 個概念 · 來自 3 篇文獻筆記\n/);
	// Measures are drawn as stadiums; equal counts by name
	assert.match(index, /```mermaid\ngraph LR\n {4}c1\(\["Morse Fall Scale（2）"\]\)\n {4}c2\["Self-efficacy（2）"\]\n/);
	assert.match(index, /\n {4}c1 ---\|2\| c2\n/);
	// Every link in the cards and the index points to an existing note
	for (let name of fs.readdirSync(conceptDir(env))) {
		for (let [, target] of read(env, name).matchAll(/\[\[([^|\]\\]+)[\\|\]]/g)) {
			assert.ok(fs.existsSync(path.join(env.vault, target + ".md")), `${name} → ${target}`);
		}
	}
	// The dashboard (written after the cards) lists the top concepts and links the index
	let dashboard = fs.readFileSync(path.join(env.vault, "Zotero", "研究儀表板.md"), "utf8");
	assert.match(dashboard, /> \[!zm-ref\]- 熱門概念\n> \[\[Zotero\/概念\/概念索引\|概念索引\]\]：共 6 個概念；文獻數最多的 6 個：\n>\n> \[\[Zotero\/概念\/Morse Fall Scale\|Morse Fall Scale\]\]（2） · \[\[Zotero\/概念\/Self-efficacy\|Self-efficacy\]\]（2）/);

	// The user writes a definition and notes; aliases merge 自我效能 into Self-efficacy and the falls together
	let sePath = path.join(conceptDir(env), "Self-efficacy.md");
	fs.writeFileSync(sePath, se.replace(/> \[!note\] 用自己的話.*\n/, "Bandura 的定義。\n") + "我的想法。\n");
	let mine = path.join(conceptDir(env), "我的概念.md");
	fs.writeFileSync(mine, "# 我的概念\n\n自己寫的。\n");
	env.prefStore["extensions.zotero-bridge.concepts.aliases"] = "Self-efficacy = 自我效能\n跌倒 = Accidental Falls = falls";
	let before = env.descriptions.length;
	tools(env).update.onCommand();
	await settle(() => env.descriptions.length > before);
	assert.match(env.descriptions.at(-1), /^已更新 4 張概念卡片（\d+ 個檔案有變更），索引：Zotero\/概念\/概念索引\.md。最常見：Self-efficacy（3）、/);
	let again = fs.readFileSync(sePath, "utf8");
	assert.match(again, /papers: 3\naliases:\n {2}- "self efficacy"\n {2}- "自我效能"\n/);
	assert.match(again, /Bandura 的定義。\n/);
	assert.match(again, /我的想法。\n$/);
	assert.match(again, /\[\[Zotero\/author3\\\|Study 3 of fall prevention\]\] \| 2023/);
	assert.match(read(env, "跌倒.md"), /aliases:\n {2}- "Accidental Falls"\n {2}- "falls"\n/);
	// Cards no paper uses any more are kept and say so; the user's own note is untouched
	for (let gone of ["自我效能.md", "Accidental Falls.md"]) {
		let text = read(env, gone);
		assert.match(text, /papers: 0\n/);
		assert.match(text, /目前沒有文獻筆記提到這個概念/);
	}
	assert.equal(fs.readFileSync(mine, "utf8"), "# 我的概念\n\n自己寫的。\n");
	// Nothing changed: nothing is rewritten
	let stamp = fs.statSync(sePath).mtimeMs;
	before = env.descriptions.length;
	tools(env).update.onCommand();
	await settle(() => env.descriptions.length > before);
	assert.match(env.descriptions.at(-1), /（0 個檔案有變更）/);
	assert.equal(fs.statSync(sePath).mtimeMs, stamp);
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});

test("only manual runs with the setting on build cards, and a failing concept update never fails the sync", async () => {
	let env = await setup({ prefs: { "extensions.zotero-bridge.dashboard.autoUpdate": false } });
	let ZB = env.context.ZB;
	let [a, b] = library(env);
	// Auto-sync is silent: no cards
	await ZB.main.run([a], { targets: ["obsidian"], ai: "reuse", silent: true });
	assert.ok(!fs.existsSync(conceptDir(env)));
	// Setting off
	env.prefStore["extensions.zotero-bridge.concepts.autoUpdate"] = false;
	await ZB.main.run([a], { targets: ["obsidian"], ai: "reuse" });
	assert.ok(!fs.existsSync(conceptDir(env)));
	// Other folder; no measures
	env.prefStore["extensions.zotero-bridge.concepts.autoUpdate"] = true;
	env.prefStore["extensions.zotero-bridge.concepts.folder"] = "Concepts/卡片";
	env.prefStore["extensions.zotero-bridge.concepts.measures"] = false;
	await ZB.main.run([a], { targets: ["obsidian"], ai: "reuse" });
	assert.deepEqual(fs.readdirSync(path.join(env.vault, "Zotero", "Concepts", "卡片")).sort(),
		["Fall prevention.md", "Self-efficacy.md", "概念索引.md", "跌倒.md"]);
	assert.deepEqual(env.errors, []);

	// The folder can't be written (a file in its place): logged, the sync still succeeds
	env.prefStore["extensions.zotero-bridge.concepts.folder"] = "blocked";
	fs.writeFileSync(path.join(env.vault, "Zotero", "blocked"), "not a folder");
	await ZB.main.run([b], { targets: ["obsidian"], ai: "reuse" });
	assert.ok(fs.existsSync(path.join(env.vault, "Zotero", "author2.md")));
	assert.equal(env.errors.length, 1);
	assert.match(env.descriptions.at(-1), /^完成 1 筆$/);
	// Even if the module itself throws, main.js catches it
	ZB.concepts.afterSync = async () => { throw new Error("boom"); };
	await ZB.main.run([b], { targets: ["obsidian"], ai: "reuse" });
	assert.equal(env.errors.length, 2);
	assert.equal(env.errors[1].message, "boom");
	assert.match(env.descriptions.at(-1), /^完成 1 筆$/);
	assert.deepEqual(env.requests, []);
});

test("no concepts yet: nothing is written; the command says so; without a notes folder it asks for one", async () => {
	let env = await setup({ prefs: { "extensions.zotero-bridge.concepts.measures": false } });
	let ZB = env.context.ZB;
	let d = paper(env, 4);
	await ZB.main.run([d], { targets: ["obsidian"], ai: "reuse" });
	assert.ok(!fs.existsSync(conceptDir(env)));
	let dashboard = fs.readFileSync(path.join(env.vault, "Zotero", "研究儀表板.md"), "utf8");
	assert.match(dashboard, /> \[!zm-ref\]- 熱門概念\n> 還沒有概念卡片：ZotMax 按鈕或快速指令 → 更新概念卡片/);
	let before = env.descriptions.length;
	tools(env).update.onCommand();
	await settle(() => env.descriptions.length > before);
	assert.match(env.descriptions.at(-1), /文獻筆記中還沒有概念/);
	assert.ok(!fs.existsSync(conceptDir(env)));

	// No notes folder: asks for a plain folder (the cards read the notes: 「先同步」); 取消 → nothing, no message
	let none = await setup({ vault: null });
	let asked = [];
	let answers = ["cancel", "pick"];
	none.context.ZB.main.runtime.prompt = (win, title, text) => {
		asked.push({ title, text });
		return answers.shift() || "cancel";
	};
	let folder = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-concepts-folder-"));
	none.context.ZB.main.runtime.pickFolder = async () => folder;
	before = none.descriptions.length;
	assert.equal(await none.context.ZB.concepts.runFromMenu(), null);
	assert.equal(asked.length, 1);
	assert.equal(asked[0].title, "ZotMax：概念卡片");
	assert.match(asked[0].text, /^概念卡片要存成 Markdown 檔，放在電腦裡的一個資料夾。/);
	assert.match(asked[0].text, /\n\n概念卡片讀的是資料夾裡的文獻筆記：先同步這個分類（同步但不呼叫 AI）再回來。$/);
	assert.equal(none.descriptions.length, before, "cancelled quietly");
	// 選別的資料夾…: the folder is set; no literature notes there yet, so no concepts
	tools(none).update.onCommand();
	await settle(() => none.descriptions.length > before);
	assert.equal(asked.length, 2);
	assert.equal(none.prefStore["extensions.zotero-bridge.notes.app"], "folder");
	assert.match(none.descriptions.at(-1), /文獻筆記中還沒有概念/);
	assert.deepEqual(env.errors, []);
	assert.deepEqual(none.errors, []);
});

test("a card's 「AI 綜整（草稿）」 block from 0.43.0 stays byte-for-byte through a sync and a rebuild; nothing asks an AI", async () => {
	let env = await setup();
	let ZB = env.context.ZB;
	await ZB.main.run(library(env), { targets: ["obsidian"], ai: "reuse" });
	let sePath = path.join(conceptDir(env), "Self-efficacy.md");
	let card = fs.readFileSync(sePath, "utf8");
	// What 0.43.0's 「為概念卡片產生 AI 綜整…」 left: the block after the managed region, ai_synthesis in the frontmatter
	let block = "%% zotero-bridge:concept-ai:start — AI 綜整由 ZotMax 產生，重新產生時會覆寫；要保留修改請複製到區塊外 %%\n\n## 🤖 AI 綜整（草稿）\n\n"
		+ "> [!warning] AI 草稿：由 test-model 於 2026-10-08 依 2 篇文獻的 AI 筆記產生；引用已轉為筆記連結，使用前請回原文確認。重新產生會覆寫這個區塊。\n\n"
		+ "### 定義與內涵\n自我效能是信念 [[Zotero/author1|Author1, 2021]]。 \t\n\n### 參考文獻\n\n- Author1, M. (2021). Study 1 of fall prevention.\n\n%% zotero-bridge:concept-ai:end %%";
	let end = "%% zotero-bridge:end %%";
	let { frontmatter, body } = ZB.core.splitFrontmatter(card);
	let at = body.indexOf(end) + end.length;
	let withAI = `---\n${ZB.core.setFrontmatterValue(frontmatter, "ai_synthesis", "2026-10-08T12:00:00.000Z")}\n---\n` + body.slice(0, at) + "\n\n" + block + body.slice(at) + "我的想法。\n";
	fs.writeFileSync(sePath, withAI);
	let tail = withAI.slice(withAI.indexOf(end));

	// A manual sync brings a third paper on the concept: only the managed region and the counts change
	let e = paper(env, 5);
	addAINote(env, e, ["Self-efficacy"], {});
	await ZB.main.run([e], { targets: ["obsidian"], ai: "reuse" });
	let synced = fs.readFileSync(sePath, "utf8");
	assert.match(synced, /papers: 3\n/);
	assert.match(synced, /ai_synthesis: "2026-10-08T12:00:00\.000Z"\n/);
	assert.equal(synced.slice(synced.indexOf(end)), tail);
	assert.ok(synced.includes(end + "\n\n" + block + "\n\n## ✍️ 我的筆記\n\n我的想法。\n"));
	// 更新概念卡片 from the toolbar or 快速指令: nothing to change, the card is left alone
	let before = env.descriptions.length;
	tools(env).update.onCommand();
	await settle(() => env.descriptions.length > before);
	assert.equal(fs.readFileSync(sePath, "utf8"), synced);
	// The synthesis itself is gone
	assert.equal(ZB.concepts.synthesizeFromMenu, undefined);
	assert.equal(ZB.concepts.buildAIBlock, undefined);
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});
