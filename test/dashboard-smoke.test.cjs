// Research dashboard through the real plugin in a mocked Zotero: rebuilt after a manual sync and
// from the toolbar button or 快速指令, user content and .base files kept, never failing a sync.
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

// The parts of Zotero, Gecko and the plugin scope that a sync and the dashboard touch (copied from screening-smoke)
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
			// collection.js: the top-level collections of a library
			getByLibrary: libraryID => [...collections.values()].filter(c => c.libraryID === libraryID && !c.parentID),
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
			// The members given, and the items whose collectionIDs name it
			getChildItems: () => [...new Set([...members.map(i => items.get(i.id)), ...[...items.values()].filter(i => (i.fields.collectionIDs || []).includes(id))])].filter(i => !i.deleted),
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
			prompt: { confirm: (win, title, text) => { confirms.push(text); return confirm(text); } },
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

async function setup(opts = {}) {
	let vault = opts.vault === null ? "" : await fsp.mkdtemp(path.join(os.tmpdir(), "zb-dashboard-"));
	// The dashboard never goes online; any request is a failure
	let requests = [];
	let fetch = async (url) => {
		requests.push(url);
		throw new Error(`unexpected request ${url}`);
	};
	let env = makeEnv({
		fetch,
		prefs: Object.assign({
			"extensions.zotero-bridge.obsidian.vaultPath": vault,
			"extensions.zotero-bridge.obsidian.folder": "Zotero",
		}, opts.prefs),
	});
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	return Object.assign(env, { vault, requests });
}

// "YYYY-MM-DD HH:MM:SS" in UTC, as Zotero stores dateAdded
function zoteroDate(daysAgo) {
	return new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 19).replace("T", " ");
}

function paper(env, n, fields = {}) {
	return new env.MockItem("journalArticle", Object.assign({
		key: `PAPER${String(n).padStart(3, "0")}`,
		title: `Study ${n} of fall prevention in hospitals`,
		year: "2024",
		DOI: `10.1000/${n}`,
		creators: [{ firstName: "Mei", lastName: `Author${n}`, creatorType: "author" }],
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

function library(env) {
	env.addCollection(1, "碩論", []);
	env.addCollection(2, "跌倒", [], 1);
	let a = paper(env, 1, { collectionIDs: [2], dateAdded: zoteroDate(2) });
	addAINote(env, a, { study_design: "RCT", sample_size: 120, evidence_level: "2", appraisal_overall: "納入" });
	let b = paper(env, 2, {
		title: "長期照護機構住民跌倒預防之成效", DOI: "", collectionIDs: [2], dateAdded: "2024-01-05 00:00:00",
		creators: [{ name: "王", creatorType: "author" }, { lastName: "陳", firstName: "美玲", creatorType: "author" }],
	});
	let c = paper(env, 3, { DOI: "", dateAdded: "2025-02-01 00:00:00" });
	return [a, b, c];
}

function dashboardPath(env) {
	return path.join(env.vault, "Zotero", "研究儀表板.md");
}

/** 更新研究儀表板 as the toolbar button and 快速指令 run it (commands.js). */
function toolsEntry(env) {
	let C = env.context.ZB.commands;
	assert.equal(C.get("dashboard").l10n, "zotero-bridge-menu-dashboard");
	assert.equal(C.get("dashboard").group, "write");
	return { onCommand: () => C.execute("dashboard") };
}

/** A page without 研究專案頁's 「🧭 研究專案：六個階段」 block (看板 layout). */
function withoutProject(text) {
	return text.replace(/> \[!zm-project\][^\n]*\n(?:>[^\n]*\n)*\n/, "");
}

/** 研究專案頁 switched on or off whatever features.js knows (stage A: before its id exists). */
function setProjectPage(env, on) {
	let F = env.context.ZB.features;
	if (!F._isEnabled) F._isEnabled = F.isEnabled;
	F.isEnabled = (id, ...rest) => (id === "projectPage" ? on : F._isEnabled(id, ...rest));
}

async function settle(check) {
	for (let i = 0; i < 400 && !check(); i++) await new Promise(r => setTimeout(r, 5));
	assert.ok(check(), "timed out");
}

test("a manual sync writes the dashboard and its .base; 快速指令 or the toolbar rebuilds it keeping the user's content", async () => {
	let env = await setup();
	let ZB = env.context.ZB;
	let items = library(env);
	await ZB.main.run(items, { targets: ["obsidian"], ai: "reuse" });
	assert.deepEqual(env.errors, []);

	let text = fs.readFileSync(dashboardPath(env), "utf8");
	assert.match(text, /^---\ntype: "research-dashboard"\nupdated: "[^"]+"\n---\n\n# 研究儀表板\n\n%% zotero-bridge:start/);
	assert.match(text, /共 \*\*3\*\* 篇文獻，已讀完成率 \*\*0%\*\*/);
	assert.match(text, /> > \[!zm-chart\] 閱讀進度\n> > \*\*0%\*\* 已讀完成 {2}\n> > ⬜⬜⬜ {2}\n> > ⚪ 待讀 3\n/);
	assert.match(text, /\| 碩論\/跌倒 \| 2 \| 2 \| 0 \| 0 \| 0 \| 0% \|/);
	assert.match(text, /\| （未分類） \| 1 \|/);
	assert.match(text, /\| RCT \| 1 \|/);
	assert.match(text, /有 AI 文獻筆記：\*\*1\*\* 篇；沒有：\*\*2\*\* 篇/);
	// The 圖表 board (看板 layout, the default) and the gap map, which needs two AI notes with I and O
	assert.match(text, /\n> \[!zm-board\] 圖表\n> > \[!zm-chart\] 閱讀進度\n(?:> .*\n|>\n)*> > \[!zm-chart\] 研究設計\n/);
	assert.match(text, /> > \[!zm-chart\] 出版年份\n> > 2024 ▰▰▰▰▰▰▰▰▰▰ 3/);
	assert.match(text, /## 🗺️ 證據缺口地圖\n\n還畫不出來/);
	// Oldest unread first, with links to the notes
	let unread = text.slice(text.indexOf("### 待讀最久"), text.indexOf("### ⚠️ 資料品質"));
	assert.deepEqual([...unread.matchAll(/\[\[([^|\]]+)\|/g)].map(m => m[1]), [
		"Zotero/王 2024 - 長期照護機構住民跌倒預防之成效",
		"Zotero/Author3 2024 - Study 3 of fall prevention in hospitals",
		"Zotero/Author1 2024 - Study 1 of fall prevention in hospitals",
	]);
	assert.match(text, /中文作者姓名可疑（王）/);
	assert.match(text, /無 AI 筆記 2 · 掃描檔待 OCR 0 · 期刊文章缺 DOI 2 · 中文作者姓名可疑 1/);
	assert.match(text, /> > \[!zm-inbox\] 本週新增（1）\n> > - \[\[Zotero\/Author1 2024 - Study 1 of fall prevention in hospitals\|Study 1 of fall prevention in hospitals\]\]/);
	assert.match(text, /近 3 個月沒有 AI 呼叫紀錄/);
	assert.match(text, /還沒有回顧專案/);
	// Every linked note exists
	for (let [, target] of text.matchAll(/\[\[([^|\]]+)[|\]]/g)) {
		assert.ok(fs.existsSync(path.join(env.vault, /\.(base|canvas)$/.test(target) ? target : target + ".md")), target);
	}
	let basePath = path.join(env.vault, "Zotero", "研究儀表板.base");
	assert.equal(fs.readFileSync(basePath, "utf8"), ZB.dashboard.buildDashboardBase());
	assert.ok(fs.existsSync(path.join(env.vault, "Zotero", "Zotero 文獻庫.base")));

	// 首頁 and one 主題頁 per collection with notes; the notes stay where they are
	let home = fs.readFileSync(path.join(env.vault, "Zotero", "首頁.md"), "utf8");
	assert.match(home, /^---\ntype: "home"\nupdated: "[^"]+"\n---\n\n# 首頁\n\n%% zotero-bridge:start/);
	assert.match(home, /> \[!zm-board\] 總覽\n/);
	assert.match(home, /> \[!zm-board\] 主題（1）\n> > \[!zm-topic\] \[\[Zotero\/主題\/碩論／跌倒\|跌倒\]\]\n> > \*\*2 篇\*\* · 已讀 0%/);
	assert.match(home, /另有 1 篇沒有放進任何 Zotero 分類/);
	assert.match(home, /^> \[!zm-links\] 快速入口\n> \[\[Zotero\/研究儀表板\|📊 研究儀表板\]\] · /m);
	assert.match(home, / · \[\[Zotero\/Zotero 文獻庫\.base\|📚 文獻總表\]\]$/m);
	let topicPath = path.join(env.vault, "Zotero", "主題", "碩論／跌倒.md");
	let topic = fs.readFileSync(topicPath, "utf8");
	assert.match(topic, /^---\ntype: "topic"\nzotero_collection: "碩論\/跌倒"\nstudies: 2\n/);
	assert.match(topic, /\n# 跌倒\n\n%% zotero-bridge:start/);
	assert.match(topic, /依 Zotero 分類「碩論\/跌倒」的 2 篇文獻筆記/);
	assert.match(topic, /> \[!zm-board\] 主題總覽\n/);
	for (let h of ["> [!zm-board] 證據", "> [!zm-board] 研究缺口與下一步", "## 🗺️ 證據缺口地圖", "> [!zm-ref]- 結論方向與介入", "> [!zm-ref]- 趨勢與常見詞", "> [!zm-ref]- 文獻（2 篇）"]) assert.ok(topic.includes(h), h);
	assert.match(topic, /\| \[\[Zotero\/Author1 2024 - Study 1 of fall prevention in hospitals\\\|Study 1 of fall prevention in hospitals\]\] \| 2024 \| RCT \| L2 \|/);
	assert.match(topic, /\*\*1 篇還沒有 AI 筆記\*\*/);
	// 缺口論證卡 is on (guided), but one AI note has no gap to argue: no card lines, no card (研究專案頁's block only
	// counts them)
	assert.equal(ZB.features.isEnabled("gapCards"), true);
	assert.doesNotMatch(withoutProject(topic), /缺口論證卡|還沒有卡片/);
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "Reviews", "缺口論證")));
	for (let [, target] of (home + topic).matchAll(/\[\[([^|\]\\]+)(?:\\?\||\]\])/g)) {
		assert.ok(fs.existsSync(path.join(env.vault, /\.(base|canvas)$/.test(target) ? target : target + ".md")), target);
	}
	fs.writeFileSync(topicPath, topic + "主題心得。\n");

	// The user writes in the note and edits the .base; a review, a draft and AI usage appear
	fs.writeFileSync(dashboardPath(env), text.replace("# 研究儀表板\n", "# 研究儀表板\n\n我的目標：12 月前讀完。\n") + "今天的心得。\n");
	fs.writeFileSync(basePath, "views:\n  - type: table\n    name: 我改過的\n");
	fs.mkdirSync(path.join(env.vault, "Zotero", "Reviews"));
	fs.writeFileSync(path.join(env.vault, "Zotero", "Reviews", "跌倒.md"), ZB.screening.buildReviewNote(null, {
		title: "跌倒：篩選與 PRISMA 2020", type: "review-screening", prisma_identified: 40, prisma_screened: 35,
		prisma_assessed: 10, prisma_included: 6, prisma_awaiting_screening: 0, prisma_awaiting_fulltext: 0, last_generated: "2026-10-01T00:00:00Z",
	}, "跌倒：篩選與 PRISMA 2020", "section"));
	fs.mkdirSync(path.join(env.vault, "Zotero", "Drafts"));
	fs.writeFileSync(path.join(env.vault, "Zotero", "Drafts", "文獻探討-跌倒.md"),
		"---\ntype: \"lit-review-draft\"\nsources:\n  - \"library/PAPER001\"\n  - \"library/PAPER002\"\ngenerated_at: \"2026-10-02T00:00:00Z\"\n---\n\n# 文獻探討：跌倒\n");
	let ledger = ZB.usage.recordUsage({}, { model: "test-model", usage: { input: 1000000, output: 0 } });
	env.prefStore["extensions.zotero-bridge.usage.ledger"] = JSON.stringify(ledger);
	env.prefStore["extensions.zotero-bridge.usage.prices"] = JSON.stringify({ "test-model": { input: 1, output: 5 } });
	// Reading progress changed in Obsidian
	let notePath = path.join(env.vault, "Zotero", "Author1 2024 - Study 1 of fall prevention in hospitals.md");
	fs.writeFileSync(notePath, fs.readFileSync(notePath, "utf8").replace("status: \"待讀\"", "status: \"已讀\""));

	let before = env.descriptions.length;
	toolsEntry(env).onCommand();
	await settle(() => env.descriptions.length > before);
	assert.match(env.descriptions.at(-1), /^已更新 Zotero\/研究儀表板\.md：3 篇文獻，已讀完成率 33%，待讀 2 篇，2 篇有資料品質問題。也更新了 Zotero\/首頁\.md 和 1 個主題頁。$/);
	let topicAgain = fs.readFileSync(topicPath, "utf8");
	assert.match(topicAgain, /## ✍️ 我的筆記\n\n主題心得。\n$/, "the user's part of a topic page stays");
	assert.match(topicAgain, /\*\*2 篇\*\* {2}\n/);
	assert.match(fs.readFileSync(path.join(env.vault, "Zotero", "首頁.md"), "utf8"), /\[\[Zotero\/Reviews\/跌倒\|🗂️ 跌倒：篩選與 PRISMA 2020\]\]/);
	let again = fs.readFileSync(dashboardPath(env), "utf8");
	assert.match(again, /# 研究儀表板\n\n我的目標：12 月前讀完。\n/);
	assert.match(again, /## ✍️ 我的筆記\n\n今天的心得。\n$/);
	assert.equal(again.split("%% zotero-bridge:start").length, 2);
	assert.match(again, /> > ⚪ 待讀 2 · 🟢 已讀 1\n/);
	assert.match(again, /- \[\[Zotero\/Reviews\/跌倒\|跌倒：篩選與 PRISMA 2020\]\]：納入 \*\*6\*\* 篇（辨識 40 → 篩選 35 → 全文評估 10） · 更新於 2026-10-01/);
	assert.match(again, /- \[\[Zotero\/Drafts\/文獻探討-跌倒\|文獻探討-跌倒\]\]：2 篇文獻 · 產生於 2026-10-02/);
	assert.match(again, /（本月） \| 1 \| 1,000,000 \| US\$1\.00 \|/);
	// The user's .base is never overwritten
	assert.equal(fs.readFileSync(basePath, "utf8"), "views:\n  - type: table\n    name: 我改過的\n");
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});

test("only manual runs with the setting on rebuild it, and a failing dashboard never fails the sync", async () => {
	let env = await setup();
	let ZB = env.context.ZB;
	let [a, b] = library(env);
	// Auto-sync is silent: no dashboard
	await ZB.main.run([a], { targets: ["obsidian"], ai: "reuse", silent: true });
	assert.ok(fs.existsSync(path.join(env.vault, "Zotero", "Author1 2024 - Study 1 of fall prevention in hospitals.md")));
	assert.ok(!fs.existsSync(dashboardPath(env)));
	// Setting off
	env.prefStore["extensions.zotero-bridge.dashboard.autoUpdate"] = false;
	await ZB.main.run([a], { targets: ["obsidian"], ai: "reuse" });
	assert.ok(!fs.existsSync(dashboardPath(env)));
	// The Bases setting off: the note but no .base files
	env.prefStore["extensions.zotero-bridge.dashboard.autoUpdate"] = true;
	env.prefStore["extensions.zotero-bridge.obsidian.createBase"] = false;
	// 首頁 and 主題頁 off: the dashboard only
	env.prefStore["extensions.zotero-bridge.dashboard.topicPages"] = false;
	await ZB.main.run([a], { targets: ["obsidian"], ai: "reuse" });
	assert.ok(fs.existsSync(dashboardPath(env)));
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "首頁.md")));
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "主題")));
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "研究儀表板.base")));
	assert.ok(!/Bases 檢視/.test(fs.readFileSync(dashboardPath(env), "utf8")));
	assert.deepEqual(env.errors, []);

	// The dashboard can't be written (a folder in its place): logged, the sync still succeeds
	fs.rmSync(dashboardPath(env));
	fs.mkdirSync(dashboardPath(env));
	await ZB.main.run([b], { targets: ["obsidian"], ai: "reuse" });
	assert.ok(fs.existsSync(path.join(env.vault, "Zotero", "王 2024 - 長期照護機構住民跌倒預防之成效.md")));
	assert.equal(env.errors.length, 1);
	assert.match(env.descriptions.at(-1), /^完成 1 筆$/);
	// Even if the dashboard module itself throws, main.js catches it
	ZB.dashboard.afterSync = async () => { throw new Error("boom"); };
	await ZB.main.run([b], { targets: ["obsidian"], ai: "reuse" });
	assert.equal(env.errors.length, 2);
	assert.equal(env.errors[1].message, "boom");
	assert.match(env.descriptions.at(-1), /^完成 1 筆$/);
	assert.deepEqual(env.requests, []);
});

test("更新研究儀表板 without a notes folder asks for a plain folder; 取消 → nothing; in the folder: the pages, no .base, no .canvas", async () => {
	let env = await setup({ vault: null, prefs: { "extensions.zotero-bridge.obsidian.createBase": true } });
	let ZB = env.context.ZB;
	let asked = [];
	let answers = ["cancel", "pick"];
	ZB.main.runtime.prompt = (win, title, text) => {
		asked.push({ title, text });
		return answers.shift() || "cancel";
	};
	let folder = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-dashboard-folder-"));
	ZB.main.runtime.pickFolder = async () => folder;
	let before = env.descriptions.length;
	assert.equal(await ZB.dashboard.runFromMenu(), null);
	assert.equal(asked.length, 1);
	assert.equal(asked[0].title, "ZotMax：研究儀表板");
	assert.match(asked[0].text, /^首頁、主題頁和研究儀表板要存成 Markdown 檔，放在電腦裡的一個資料夾。/);
	assert.match(asked[0].text, /\n\n首頁、主題頁和研究儀表板讀的是資料夾裡的文獻筆記：先同步這個分類（同步但不呼叫 AI）再回來。$/);
	assert.equal(env.descriptions.length, before, "cancelled quietly");
	assert.deepEqual(fs.readdirSync(folder), []);

	// 選別的資料夾…: a plain folder; the literature notes synced there, then the pages
	let result = await ZB.dashboard.runFromMenu();
	assert.ok(result, "written");
	assert.equal(env.prefStore["extensions.zotero-bridge.notes.app"], "folder");
	await ZB.main.run(library(env), { targets: ["obsidian"], ai: "reuse" });
	result = await ZB.dashboard.runFromMenu();
	assert.equal(asked.length, 2, "asked once");
	assert.ok(fs.existsSync(path.join(folder, result.relPath)), result.relPath);
	// The sync just wrote the pages: nothing new, nothing rewritten (design 1.1.0 §3.2)
	assert.match(env.descriptions.at(-1), /^研究儀表板、首頁和主題頁都沒有變化，沒有改寫檔案：\d+ 篇文獻/);
	let files = fs.readdirSync(folder, { recursive: true }).map(String);
	assert.ok(files.some(f => /主題/.test(f)), files.join(", "));
	assert.deepEqual(files.filter(f => /\.(base|canvas)$/.test(f)), [], "Obsidian-only files are not written in a plain folder");
	assert.doesNotMatch(fs.readFileSync(path.join(folder, result.relPath), "utf8"), /Bases 檢視/);
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});

test("研究專案頁 on: the topic page starts with 「🧭 研究專案：六個階段」 after its links, 首頁's card says where the project is; off: the same pages without them; read-only", async () => {
	let env = await setup();
	let ZB = env.context.ZB;
	let items = library(env);
	assert.ok(ZB.project && typeof ZB.project.blockFor === "function", "project.js is loaded (bootstrap.js SCRIPTS)");
	let topicPath = path.join(env.vault, "Zotero", "主題", "碩論／跌倒.md");
	let homePath = path.join(env.vault, "Zotero", "首頁.md");
	// Off: no block, no 目前 line
	setProjectPage(env, false);
	await ZB.main.run(items, { targets: ["obsidian"], ai: "reuse" });
	let offTopic = fs.readFileSync(topicPath, "utf8");
	let offHome = fs.readFileSync(homePath, "utf8");
	assert.doesNotMatch(offTopic + offHome, /zm-project|研究專案|🧭 目前/);
	fs.writeFileSync(topicPath, offTopic + "主題心得。\n");

	// On: the next 更新研究儀表板
	setProjectPage(env, true);
	let prefsBefore = JSON.stringify(Object.keys(env.prefStore).sort());
	let before = env.descriptions.length;
	toolsEntry(env).onCommand();
	await settle(() => env.descriptions.length > before);
	let topic = fs.readFileSync(topicPath, "utf8");
	let home = fs.readFileSync(homePath, "utf8");
	let at = topic.indexOf("> [!zm-project] 🧭 研究專案：六個階段\n");
	assert.ok(at > topic.indexOf("> [!zm-links] 前往\n") && at < topic.indexOf("> [!zm-board] 主題總覽\n"), "right after the links, before 主題總覽");
	let block = topic.slice(at, topic.indexOf("\n\n", at));
	assert.match(block, /\n> 你現在在：\*\*1 研究問題\*\*/, "no PICO card yet");
	assert.match(block, /\n> ⚪ \*\*1 研究問題\*\* · 還沒開始 · 還沒有 PICO 問題卡 {2}\n/);
	assert.match(block, /\n> ⚪ \*\*2 檢索\*\* · 還沒開始 · 檢索日誌：正式 0 筆、探索 0 筆，查過 0 個資料庫 {2}\n/);
	assert.match(block, /\n> ⚪ \*\*4 篩選\*\* · 還沒開始 · 2 篇：待標題摘要篩選 2、待全文篩選 0、全文納入 0、排除 0 {2}\n/);
	assert.match(block, /\n> 🟡 \*\*5 閱讀與評讀\*\* · 進行中 · 2 篇要讀：AI 筆記 1\/2、已讀 0\/2、評讀已核對 0\/2/);
	assert.match(block, /\n> 在 Zotero 打開「研究專案頁…」可以直接按下一步。$/);
	assert.ok(block.split("\n").length <= 12, block);
	assert.match(topic, /## ✍️ 我的筆記\n\n主題心得。\n$/, "the user's part stays");
	assert.match(home, /> > \[!zm-topic\] \[\[Zotero\/主題\/碩論／跌倒\|跌倒\]\]\n(?:> > [^\n]*\n)*> > 🧭 目前：1 研究問題 {2}\n> > 📁 碩論\n/);
	// Every note the block links to exists
	for (let [, target] of (home + topic).matchAll(/\[\[([^|\]\\]+)(?:\\?\||\]\])/g)) {
		assert.ok(fs.existsSync(path.join(env.vault, /\.(base|canvas)$/.test(target) ? target : target + ".md")), target);
	}
	// Apart from the block and the line, the pages are what the switch off wrote (times aside)
	let stamp = t => t.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, "T").replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/g, "T");
	assert.equal(stamp(withoutProject(topic)), stamp(offTopic + "主題心得。\n"));
	assert.equal(stamp(home.replace(/ {2}\n> > 🧭 目前：[^\n]*?( {2})?\n/g, (m, br) => (br ? "  \n" : "\n"))), stamp(offHome));
	// Read-only: no pref written that wasn't there; nothing online, nothing failed
	assert.equal(JSON.stringify(Object.keys(env.prefStore).sort()), prefsBefore);
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);

	// Off again: the block and the line go
	setProjectPage(env, false);
	before = env.descriptions.length;
	toolsEntry(env).onCommand();
	await settle(() => env.descriptions.length > before);
	assert.equal(stamp(fs.readFileSync(topicPath, "utf8")), stamp(offTopic + "主題心得。\n"));
	assert.equal(stamp(fs.readFileSync(homePath, "utf8")), stamp(offHome));
});

/** Every .md file in the vault: relative path → { text, mtime }. */
function snapshot(vault) {
	let out = {};
	for (let f of fs.readdirSync(vault, { recursive: true }).map(String).filter(f => f.endsWith(".md")).sort()) {
		let p = path.join(vault, f);
		out[f] = { text: fs.readFileSync(p, "utf8"), mtime: fs.statSync(p).mtimeMs };
	}
	return out;
}

/** Back-date every .md file, so a write shows in its mtime. */
function ageFiles(vault) {
	let old = new Date("2000-01-01T00:00:00Z");
	for (let f of Object.keys(snapshot(vault))) fs.utimesSync(path.join(vault, f), old, old);
	return old.getTime();
}

test("1.1.0: 更新研究儀表板 again an hour and a day later with no change rewrites nothing (dashboard, 首頁, 主題頁; 看板 and classic); a changed note → those pages with the new time; the menu says nothing changed", async () => {
	let env = await setup();
	let ZB = env.context.ZB;
	await ZB.main.run(library(env), { targets: ["obsidian"], ai: "reuse" });
	let settings = await ZB.main.readSettings();
	// 10:00 today, or three days earlier when tomorrow is another month (the charts count by month)
	let t0 = new Date();
	t0.setHours(10, 0, 0, 0);
	if (new Date(t0.getTime() + 2 * 86400000).getMonth() !== t0.getMonth()) t0 = new Date(t0.getTime() - 3 * 86400000);
	let at = h => new Date(t0.getTime() + h * 3600000);
	let topicFile = path.join("Zotero", "主題", "碩論／跌倒.md");
	let homeFile = path.join("Zotero", "首頁.md");
	let dashFile = path.join("Zotero", "研究儀表板.md");
	for (let layout of ["board", "classic"]) {
		env.prefStore["extensions.zotero-bridge.obsidian.layout"] = layout;
		await ZB.dashboard.update(settings, { now: at(0) });
		let one = snapshot(env.vault);
		// 待讀最久 shows each paper's age in days: it grows by itself and is not a change either
		assert.match(one[dashFile].text, layout === "board" ? / · 已 \d+ 天\n/ : /加入（已 \d+ 天）/, layout);
		let old = ageFiles(env.vault);
		for (let h of [1, 25]) {
			let again = await ZB.dashboard.update(settings, { now: at(h) });
			assert.equal(again.written, false, `${layout} +${h} h: the dashboard is not rewritten`);
			assert.equal(again.topics.written, 0, `${layout} +${h} h: no 首頁 or 主題頁 rewritten`);
			let two = snapshot(env.vault);
			assert.deepEqual(Object.keys(two), Object.keys(one));
			for (let f of Object.keys(one)) {
				assert.equal(two[f].text, one[f].text, `${layout} +${h} h: ${f} keeps its bytes`);
				assert.equal(two[f].mtime, old, `${layout} +${h} h: ${f} not written`);
			}
		}
	}
	// A real change (read in Obsidian): the dashboard, 首頁 and that topic page are written, with the new time
	let notePath = path.join(env.vault, "Zotero", "Author1 2024 - Study 1 of fall prevention in hospitals.md");
	fs.writeFileSync(notePath, fs.readFileSync(notePath, "utf8").replace("status: \"待讀\"", "status: \"已讀\""));
	let old = ageFiles(env.vault);
	let third = await ZB.dashboard.update(settings, { now: at(26) });
	assert.equal(third.written, true);
	assert.ok(third.topics.written >= 2, String(third.topics.written));
	let three = snapshot(env.vault);
	let stamp = `${at(26).getFullYear()}-${String(at(26).getMonth() + 1).padStart(2, "0")}-${String(at(26).getDate()).padStart(2, "0")} 12:00`;
	for (let f of [dashFile, homeFile, topicFile]) {
		assert.notEqual(three[f].mtime, old, `${f} written`);
		assert.ok(three[f].text.includes(stamp), `${f}: the new time ${stamp}`);
		assert.ok(three[f].text.includes(`\nupdated: "${at(26).toISOString()}"\n`), `${f}: updated`);
	}
	assert.match(three[dashFile].text, /由 ZotMax 於 [^\n]* 12:00 依/, "classic");
	// 快速指令 right after: nothing new, and the notice says so
	let before = env.descriptions.length;
	toolsEntry(env).onCommand();
	await settle(() => env.descriptions.length > before);
	assert.match(env.descriptions.at(-1), /^研究儀表板、首頁和主題頁都沒有變化，沒有改寫檔案：3 篇文獻，已讀完成率 33%，待讀 2 篇，2 篇有資料品質問題。$/);
	for (let [f, v] of Object.entries(snapshot(env.vault))) assert.equal(v.text, three[f].text, `${f} kept`);
	assert.deepEqual(env.requests, []);
	assert.deepEqual(env.errors, []);
});

test("1.1.0: the notice names only what was rewritten — the dashboard alone (AI 用量), a topic page alone (its block edited by hand)", async () => {
	let env = await setup();
	let ZB = env.context.ZB;
	await ZB.main.run(library(env), { targets: ["obsidian"], ai: "reuse" });
	let run = async () => {
		let before = env.descriptions.length;
		toolsEntry(env).onCommand();
		await settle(() => env.descriptions.length > before);
		return env.descriptions.at(-1);
	};
	assert.match(await run(), /^研究儀表板、首頁和主題頁都沒有變化，沒有改寫檔案：3 篇文獻/);
	// AI usage is on the dashboard only: 首頁 and the topic page keep their bytes, the notice does not say they were updated
	let topicPath = path.join(env.vault, "Zotero", "主題", "碩論／跌倒.md");
	let homePath = path.join(env.vault, "Zotero", "首頁.md");
	let topic = fs.readFileSync(topicPath, "utf8");
	let home = fs.readFileSync(homePath, "utf8");
	env.prefStore["extensions.zotero-bridge.usage.ledger"] = JSON.stringify(ZB.usage.recordUsage({}, { model: "test-model", usage: { input: 1000, output: 0 } }));
	assert.match(await run(), /^已更新 Zotero\/研究儀表板\.md：3 篇文獻，已讀完成率 0%，待讀 3 篇，2 篇有資料品質問題。$/);
	assert.equal(fs.readFileSync(topicPath, "utf8"), topic);
	assert.equal(fs.readFileSync(homePath, "utf8"), home);
	// A hand edit inside the topic page's block is put back: that page only
	fs.writeFileSync(topicPath, topic.replace("%% zotero-bridge:end %%", "我寫錯地方了\n\n%% zotero-bridge:end %%"));
	let dash = fs.readFileSync(dashboardPath(env), "utf8");
	assert.match(await run(), /^研究儀表板沒有變化：3 篇文獻，已讀完成率 0%，待讀 3 篇，2 篇有資料品質問題。也更新了 1 個主題頁。$/);
	assert.equal(fs.readFileSync(dashboardPath(env), "utf8"), dash);
	assert.doesNotMatch(fs.readFileSync(topicPath, "utf8"), /我寫錯地方了/);
	assert.deepEqual(env.errors, []);
});

test("1.1.0: with 首頁 and 主題頁 off the no-change notice names the dashboard alone; a 群島地圖 rewritten alone is named", async () => {
	let run = async (env) => {
		let before = env.descriptions.length;
		toolsEntry(env).onCommand();
		await settle(() => env.descriptions.length > before);
		return env.descriptions.at(-1);
	};
	let env = await setup({ prefs: { "extensions.zotero-bridge.dashboard.topicPages": false } });
	await env.context.ZB.main.run(library(env), { targets: ["obsidian"], ai: "reuse" });
	assert.match(await run(env), /^研究儀表板沒有變化，沒有改寫檔案：3 篇文獻，已讀完成率 0%，待讀 3 篇，2 篇有資料品質問題。$/);
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "首頁.md")));
	assert.deepEqual(env.errors, []);

	// A planet (碩論: 跌倒 and 衛教): only its map rewritten (deleted by hand) → the notice says so
	let planet = await setup({ prefs: { "extensions.zotero-bridge.dashboard.planet": true } });
	planet.addCollection(1, "碩論", []);
	planet.addCollection(2, "跌倒", [], 1);
	planet.addCollection(3, "衛教", [], 1);
	let a = paper(planet, 1, { collectionIDs: [2], dateAdded: zoteroDate(2) });
	addAINote(planet, a, { study_design: "RCT", sample_size: 120, evidence_level: "2", appraisal_overall: "納入" });
	let papers = [a, paper(planet, 2, { collectionIDs: [2], dateAdded: "2024-01-05 00:00:00" }), paper(planet, 3, { collectionIDs: [3], dateAdded: "2025-02-01 00:00:00" })];
	// The map's template, as the add-on loads it
	planet.context.ZB.planet.runtime.template = () => fs.readFileSync(path.join(__dirname, "../content/planet/planet.html"), "utf8");
	await planet.context.ZB.main.run(papers, { targets: ["obsidian"], ai: "reuse" });
	assert.match(await run(planet), /^研究儀表板、首頁和主題頁都沒有變化，沒有改寫檔案：/);
	let map = path.join(planet.vault, "Zotero", "主題", "碩論 星球地圖.html");
	assert.ok(fs.existsSync(map), fs.readdirSync(path.join(planet.vault, "Zotero", "主題")).join(", "));
	fs.rmSync(map);
	assert.match(await run(planet), /^研究儀表板沒有變化：3 篇文獻，[^\n]*也更新了 1 張群島地圖。$/);
	assert.ok(fs.existsSync(map));
	assert.deepEqual(planet.errors, []);
});
