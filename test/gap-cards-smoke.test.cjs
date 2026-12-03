// 缺口論證卡 through the real plugin in a mocked Zotero: the command dialog lists the collection's arguable gaps, a card
// is written only after a click, the PubMed count runs on the (edited) query with retmax=0, the dashboard update
// refreshes the card's facts and the topic page's status while the user's answers and tick stay byte for byte.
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

// The parts of Zotero, Gecko and the plugin scope a sync, the dashboard and the command touch (from dashboard-smoke)
function makeEnv({ prefs }) {
	let items = new Map();
	let nextID = 100;
	let descriptions = [];
	let errors = [];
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
			for (let t of this.tags) knownTags.add(t);
			return this.id;
		}
	}

	let collections = new Map();
	let prefStore = Object.assign({}, prefs);
	let Zotero = {
		Prefs: { get: k => prefStore[k], set: (k, v) => { prefStore[k] = v; }, clear: (k) => { delete prefStore[k]; } },
		MenuManager: { registerMenu: o => o.menuID, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: o => o.paneID, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [],
		getMainWindow: () => ({}),
		getActiveZoteroPane: () => ({ getSelectedCollections: () => [] }),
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
			getByLibrary: libraryID => [...collections.values()].filter(c => c.libraryID === libraryID),
		},
		Tags: { getID: name => (knownTags.has(name) ? 1 : false) },
		Styles: { get: () => null },
		ProgressWindow: class {
			constructor() {
				this.ItemProgress = class {
					constructor(icon, text) { this.text = text; }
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

	function addCollection(id, name, parentID = null) {
		let c = { id, key: `COLL${id}`, name, libraryID: 1, parentID, getChildItems: () => [...items.values()].filter(i => (i.fields.collectionIDs || []).includes(id)) };
		collections.set(id, c);
		return c;
	}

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
	let context = vm.createContext({
		Zotero, IOUtils, PathUtils, console, TextDecoder, TextEncoder, URL, URLSearchParams,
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
		setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)),
		clearTimeout,
		Services: {
			scriptloader: {
				loadSubScript: (url) => {
					let file = url.replace("file://", "");
					vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
				},
			},
			prompt: { confirm: () => true },
			logins: { searchLoginsAsync: async () => [], addLoginAsync: async l => l, modifyLoginAsync: async () => {}, removeLoginAsync: async () => {} },
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return { context, MockItem, items, descriptions, errors, prefStore, addCollection };
}

// NCBI: MeSH for "fall self-efficacy" only; PubMed counts; ERROR for an unbalanced query
function ncbi() {
	let log = [];
	let fetch = async (url) => {
		let u = new URL(url);
		log.push(u);
		let p = u.searchParams;
		let json = (data) => ({ status: 200, ok: true, text: async () => JSON.stringify(data) });
		if (u.pathname.endsWith("/esearch.fcgi") && p.get("db") === "mesh") {
			return json({ esearchresult: { count: "1", idlist: p.get("term") === "fall self-efficacy" ? ["68012649"] : [] } });
		}
		if (u.pathname.endsWith("/esummary.fcgi") && p.get("db") === "mesh") {
			return json({ result: { uids: ["68012649"], 68012649: { ds_meshui: "D020377", ds_meshterms: ["Self Efficacy", "Efficacy, Self"] } } });
		}
		if (u.pathname.endsWith("/esearch.fcgi") && p.get("db") === "pubmed") {
			if (/\(\($/.test(p.get("term")) || p.get("term").includes("bad((")) return json({ esearchresult: { ERROR: "Unbalanced parentheses" } });
			if (p.get("term").includes("offline")) throw new TypeError("NetworkError when attempting to fetch resource.");
			return json({ esearchresult: { count: "12", retmax: "0", idlist: [] } });
		}
		throw new Error(`unexpected request ${url}`);
	};
	return { fetch, log, pubmed: () => log.filter(u => u.searchParams.get("db") === "pubmed") };
}

async function setup(structure = "organized", extra = {}) {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-gapcards-"));
	let env = makeEnv({
		prefs: Object.assign({
			"extensions.zotero-bridge.obsidian.vaultPath": vault,
			"extensions.zotero-bridge.obsidian.folder": "Zotero",
			"extensions.zotero-bridge.obsidian.structure": structure,
			"extensions.zotero-bridge.concepts.aliases": "運動訓練 = exercise training\n多因子介入 = multifactorial intervention\n跌倒自我效能 = fall self-efficacy = falls efficacy",
		}, extra),
	});
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	let ZB = env.context.ZB;
	// Loaded by bootstrap.js once its SCRIPTS list has it; load it here otherwise
	if (!ZB.gapCards) env.context.Services.scriptloader.loadSubScript(ROOT_URI + "content/gap-cards.js");
	let api = ncbi();
	ZB.pubmedWatch.runtime.fetch = api.fetch;
	ZB.pubmedWatch.runtime.sleep = async () => {};
	ZB.gapCards.runtime.now = () => new Date("2026-12-02T10:00:00");
	let launched = [];
	ZB.gapCards.runtime.launch = url => launched.push(url);
	return Object.assign(env, { vault, ZB, api, launched });
}

function addAINote(env, item, study) {
	let ZB = env.context.ZB;
	let note = new env.MockItem("note", { tags: ["zotero-bridge-ai"] });
	note.parentID = item.id;
	item.children.push(note.id);
	note.setNote(`<h1>🤖 AI 文獻筆記</h1>\n<p><em>由 test-model 於 2026-10-01T00:00:00Z 產生（ZotMax）</em></p>\n`
		+ ZB.markdown.mdToHtml(`## 一句話摘要\n\nA summary.\n\n${ZB.llm.studyDataBlock(ZB.llm.normalizeStudyData(study))}`));
}

/** 碩論/跌倒: four RCTs and a cohort; 多因子介入 and 環境改造 were never studied with 跌倒自我效能. */
async function library(env) {
	env.addCollection(1, "碩論");
	let falls = env.addCollection(2, "跌倒", 1);
	let rows = [
		["運動訓練", "跌倒發生率", "RCT", "2023"], ["運動訓練、衛教", "跌倒發生率、跌倒自我效能", "RCT", "2021"], ["衛教", "跌倒自我效能", "RCT", "2019"],
		["多因子介入", "跌倒發生率", "RCT", "2024"], ["環境改造", "跌倒發生率", "cohort", "2016"],
	];
	let items = rows.map(([i, o, design, year], k) => {
		let item = new env.MockItem("journalArticle", {
			key: `PAPER00${k + 1}`, title: `Study ${k + 1} of falls`, year, date: year, DOI: `10.1000/${k + 1}`, collectionIDs: [2],
			creators: [{ firstName: "Mei", lastName: `Author${k + 1}`, creatorType: "author" }],
		});
		addAINote(env, item, { study_design: design, evidence_level: design === "RCT" ? "2" : "3", intervention: i, outcomes: o });
		return item;
	});
	await env.ZB.main.run(items, { targets: ["obsidian"], ai: "reuse" });
	return falls;
}

const PAIR_ID = "pair:多因子介入×跌倒自我效能";

/** The dialog as a script: what each view shows, and the answers given. */
function script(env, answers) {
	let seen = [];
	env.ZB.gapCards.runtime.dialog = (view, model) => {
		seen.push({ view, model: JSON.parse(JSON.stringify(model)) });
		// A dialog that keeps coming back is a failure, not a hang
		if (seen.length > 20) throw new Error(`dialog loop: ${seen.map(x => x.view).join(" ")}`);
		let a = answers[view];
		return typeof a === "function" ? a(model, seen) : (a || { action: "cancel" });
	};
	return seen;
}

function read(env, ...parts) {
	return fs.readFileSync(path.join(env.vault, ...parts), "utf8");
}

test("the dialog lists the gaps; 查 PubMed 筆數並建立卡片 counts the edited query (retmax=0) and writes the card; a dashboard update refreshes it and keeps the user's part", async () => {
	let env = await setup("organized");
	let falls = await library(env);
	let ZB = env.ZB;
	assert.equal(ZB.features.isEnabled("gapCards"), true, "on in the guided preset");
	assert.deepEqual(env.api.log.map(String), [], "the dashboard never goes online");
	// The topic page after the sync: the gaps, no card yet
	let topicRel = ["Zotero", "10 文獻", "碩論", "跌倒", "00 跌倒 總覽.md"];
	let page = read(env, ...topicRel);
	assert.match(page, /> > \[!zm-next\|wide\] 🧭 缺口論證卡（3）\n/);
	assert.ok(page.includes("> > - 有 RCT 但沒有系統性回顧：還沒有卡片\n"));
	assert.ok(page.includes("> > - 多因子介入 × 跌倒自我效能：還沒有卡片\n"));
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "30 評讀與綜整", "缺口論證")), "no card until the user clicks");

	let edited = "(\"multifactorial intervention\"[tiab] OR multifactorial[tiab]) AND (\"Self Efficacy\"[Mesh] OR \"fall self-efficacy\"[tiab] OR \"falls efficacy\"[tiab])";
	let seen = script(env, {
		list: (m, s) => (s.filter(x => x.view === "list").length === 1 ? { action: "create", id: PAIR_ID } : { action: "cancel" }),
		query: () => ({ action: "count", query: edited }),
		busy: () => ({}),
		done: () => ({ action: "back" }),
	});
	let result = await ZB.gapCards.open(falls);
	let list = seen[0].model;
	assert.equal(list.title, "缺口論證卡：跌倒");
	assert.match(list.lead, /^只列可以論證的缺口：.*不是系統性檢索；建立卡片後先確認不是漏找，理由由你寫。ZotMax 不判斷這個缺口值不值得研究。$/);
	assert.deepEqual(list.rows.map(r => [r.gap.label, r.status]), [
		["有 RCT 但沒有系統性回顧", "還沒有卡片"], ["多因子介入 × 跌倒自我效能", "還沒有卡片"], ["環境改造 × 跌倒自我效能", "還沒有卡片"],
	]);
	let q = seen.find(x => x.view === "query").model;
	assert.equal(q.query, "(\"multifactorial intervention\"[tiab]) AND (\"Self Efficacy\"[Mesh] OR \"fall self-efficacy\"[tiab] OR \"falls efficacy\"[tiab])", "aliases and MeSH, before anything is counted");
	assert.deepEqual(q.lines, ["介入的英文詞：multifactorial intervention（來自 同義詞）", "結果的英文詞：fall self-efficacy、falls efficacy、Self Efficacy [MeSH]（來自 同義詞、MeSH）"]);
	assert.equal(q.countOff, false);
	assert.deepEqual(seen.map(x => x.view), ["list", "query", "busy", "done", "list"]);
	assert.equal(seen[2].model.message, "查詢 PubMed 中…");
	let rel = "Zotero/30 評讀與綜整/缺口論證/跌倒 — 多因子介入 × 跌倒自我效能.md";
	assert.equal(seen[3].model.message, `已建立：${rel}`);
	assert.equal(seen[4].model.rows[1].status, "可能不是缺口（PubMed 12 筆）", "back in the list with its status");
	assert.equal(result.rel, rel);
	let counts = env.api.pubmed();
	assert.equal(counts.length, 1);
	assert.equal(counts[0].searchParams.get("retmax"), "0");
	assert.equal(counts[0].searchParams.get("term"), edited, "the edited query");

	let card = read(env, ...rel.split("/"));
	assert.match(card, /\ntype: "gap-card"\nzotero_collection: "碩論\/跌倒"\ngap_id: "pair:多因子介入×跌倒自我效能"\n/);
	assert.match(card, /\npubmed_count: 12\npubmed_date: "2026-12-02"\n/);
	assert.ok(card.includes("> [!caution] 可能不是缺口，先看這 12 筆"));
	assert.ok(card.includes("- 主題：[[Zotero/10 文獻/碩論/跌倒/00 跌倒 總覽|跌倒]]"));
	assert.ok(card.includes("- 研究「多因子介入」的文獻（其他結果指標）：1 篇，最新 2024 年：[[Zotero/10 文獻/碩論/跌倒/"));
	assert.ok(card.includes("- [ ] 已確認不是漏找"));
	assert.doesNotMatch(card, /- \[x\] 已確認不是漏找/);

	// The user looks, ticks and answers; a dashboard update refreshes the facts and the topic page's badge
	let mine = card.replace("- [ ] 已確認不是漏找", "- [x] 已確認不是漏找")
		.replace(/(### 缺口類型\n<!--[^\n]*-->)/, "$1\n族群缺口")
		.replace(/(### 為什麼重要\n<!--[^\n]*-->)/, "$1\n臺灣沒人做過。") + "\n我的備忘。\n";
	fs.writeFileSync(path.join(env.vault, ...rel.split("/")), mine);
	let userPart = t => t.slice(t.indexOf("%% zotero-bridge:end %%"));
	await ZB.dashboard.update(await ZB.main.readSettings());
	let after = read(env, ...rel.split("/"));
	assert.equal(userPart(after), userPart(mine), "the user's answers and tick, byte for byte");
	assert.match(after, /\ngap_status: "argued"\n/);
	assert.ok(after.includes("## ❓ 追問\n\n臺灣的什麼條件讓國外結果不能直接套用？"), "a Taiwan-only reason asks back");
	assert.match(after, /\npubmed_count: 12\n/, "no network on refresh: the stored fact");
	assert.equal(env.api.pubmed().length, 1);
	page = read(env, ...topicRel);
	assert.ok(page.includes("> > - 多因子介入 × 跌倒自我效能：[[Zotero/30 評讀與綜整/缺口論證/跌倒 — 多因子介入 × 跌倒自我效能|已寫理由]]\n"));
	assert.ok(page.includes("> > - 環境改造 × 跌倒自我效能：還沒有卡片\n"));
	// 重新查筆數… from the list changes the PubMed keys and the region only
	script(env, {
		list: (m, s) => (s.filter(x => x.view === "list").length === 1 ? { action: "recount", id: PAIR_ID } : { action: "cancel" }),
		query: () => ({ action: "count", query: "(\"multifactorial intervention\"[tiab])" }),
		done: () => ({ action: "open" }),
	});
	await ZB.gapCards.open(falls);
	let recount = read(env, ...rel.split("/"));
	assert.equal(userPart(recount), userPart(mine));
	assert.match(recount, /\npubmed_query: "\(\\"multifactorial intervention\\"\[tiab\]\)"\n/);
	assert.equal(env.launched.length, 1);
	assert.match(env.launched[0], /^obsidian:\/\/open\?vault=[^&]+&file=Zotero%2F30%20%E8%A9%95/);
	assert.deepEqual(env.errors, []);
});

test("查筆數 off: no request and the not-queried line; a PubMed ERROR is shown and nothing is written; 有 RCT 卻沒有 SR gets links, no count", async () => {
	let env = await setup("flat", { "extensions.zotero-bridge.gapCards.pubmedCount": false });
	let falls = await library(env);
	let ZB = env.ZB;
	let seen = script(env, {
		list: (m, s) => (s.filter(x => x.view === "list").length === 1 ? { action: "create", id: "pair:環境改造×跌倒自我效能" } : { action: "cancel" }),
		query: () => ({ action: "only" }),
		done: () => ({ action: "cancel" }),
	});
	await ZB.gapCards.open(falls);
	let q = seen.find(x => x.view === "query").model;
	assert.equal(q.countOff, true);
	assert.equal(q.query, "(\"fall self-efficacy\"[tiab] OR \"falls efficacy\"[tiab])", "no MeSH lookup while counting is off");
	assert.deepEqual(q.skipped, ["環境改造"]);
	assert.deepEqual(env.api.log, [], "no request at all");
	let card = read(env, "Zotero", "Reviews", "缺口論證", "跌倒 — 環境改造 × 跌倒自我效能.md");
	assert.match(card, /\npubmed_count: ""\n/);
	assert.ok(card.includes("- 還沒查 PubMed 筆數：複製下面的檢索式自己查，或在 設定 → 缺口論證卡 打開「查 PubMed 筆數」後重新建立。"));
	assert.ok(card.includes("「環境改造」沒有英文詞，檢索式沒有放這個要素"));

	// Counting on again; a query PubMed refuses: the message, the view again, no file
	env.prefStore["extensions.zotero-bridge.gapCards.pubmedCount"] = true;
	let tries = 0;
	seen = script(env, {
		list: (m, s) => (s.filter(x => x.view === "list").length === 1 ? { action: "create", id: PAIR_ID } : { action: "cancel" }),
		query: () => (++tries === 1 ? { action: "count", query: "bad((" } : { action: "cancel" }),
		busy: () => ({}),
	});
	await ZB.gapCards.open(falls);
	let again = seen.filter(x => x.view === "query");
	assert.equal(again.length, 2);
	assert.equal(again[1].model.error, "PubMed 不接受這個檢索式：PubMed 檢索式有誤：Unbalanced parentheses");
	assert.equal(again[1].model.query, "bad((", "the user's query kept to fix");
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "Reviews", "缺口論證", "跌倒 — 多因子介入 × 跌倒自我效能.md")));

	// 有 RCT 但沒有系統性回顧: no count button, Cochrane / PubMed 系統性回顧 / PROSPERO
	let before = env.api.pubmed().length;
	seen = script(env, {
		list: (m, s) => (s.filter(x => x.view === "list").length === 1 ? { action: "create", id: "rct-no-sr" } : { action: "cancel" }),
		query: () => ({ action: "count" }),
		done: () => ({ action: "cancel" }),
	});
	await ZB.gapCards.open(falls);
	assert.equal(seen.find(x => x.view === "query").model.noCount, true);
	assert.equal(env.api.pubmed().length, before, "never counted");
	let rct = read(env, "Zotero", "Reviews", "缺口論證", "跌倒 — 有 RCT 沒有 SR.md");
	assert.match(rct, /\ngap_kind: "rct-no-sr"\n/);
	assert.ok(rct.includes("- 這個主題有 4 篇 RCT（最新 2024 年）："));
	assert.match(rct, /\npubmed_query: "\(\\"exercise training\\"\[tiab\]\)"\n/, "the top intervention's words");
	assert.match(rct, /\[Cochrane Library\]\(https:\/\/www\.cochranelibrary\.com\/search[^)]*\)、\[PubMed 系統性回顧\]\([^)]+\)、\[PROSPERO\]\(https:\/\/www\.crd\.york\.ac\.uk\/prospero\/\)/);
	assert.doesNotMatch(rct, /PubMed「介入 AND 結果」/);
	// The flat topic page shows both cards after the next update
	await ZB.dashboard.update(await ZB.main.readSettings());
	let page = read(env, "Zotero", "主題", "碩論／跌倒.md");
	assert.ok(page.includes("> > - 有 RCT 但沒有系統性回顧：[[Zotero/Reviews/缺口論證/跌倒 — 有 RCT 沒有 SR|還沒確認不是漏找]]\n"));
	assert.ok(page.includes("> > - 環境改造 × 跌倒自我效能：[[Zotero/Reviews/缺口論證/跌倒 — 環境改造 × 跌倒自我效能|還沒確認不是漏找]]\n"));
	assert.deepEqual(env.errors, []);
});

test("feature off: notifyFeatureOff, no dialog, no card, and the topic page has no 缺口論證卡; no collection or no gap: a message", async () => {
	let env = await setup("organized");
	// After startup: its switch migration turns new switches on
	env.prefStore["extensions.zotero-bridge.feature.gapCards"] = false;
	let falls = await library(env);
	let ZB = env.ZB;
	assert.equal(ZB.features.isEnabled("gapCards"), false);
	ZB.gapCards.runtime.dialog = () => { throw new Error("no dialog"); };
	assert.equal(await ZB.gapCards.open(falls), null);
	assert.match(env.descriptions.at(-1), /「缺口論證卡」目前關閉/);
	assert.doesNotMatch(read(env, "Zotero", "10 文獻", "碩論", "跌倒", "00 跌倒 總覽.md"), /缺口論證卡/);
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "30 評讀與綜整", "缺口論證")));

	env.prefStore["extensions.zotero-bridge.feature.gapCards"] = true;
	assert.equal(await ZB.gapCards.open(null), null);
	assert.equal(env.descriptions.at(-1), "請先在左側選取分類。");
	let empty = env.addCollection(9, "空的");
	assert.equal(await ZB.gapCards.open(empty), null);
	assert.match(env.descriptions.at(-1), /^這個分類目前沒有可以論證的缺口：至少要兩篇文獻的 AI 筆記有「介入」和「結果指標」/);
	// No notes folder: asks for a plain folder (with the 「先同步」 sentence); 取消 → nothing, no message
	env.prefStore["extensions.zotero-bridge.obsidian.vaultPath"] = "";
	let asked = [];
	ZB.main.runtime.prompt = (win, title, text) => {
		asked.push({ title, text });
		return "cancel";
	};
	let before = env.descriptions.length;
	assert.equal(await ZB.gapCards.open(falls), null);
	assert.equal(asked.length, 1);
	assert.equal(asked[0].title, "ZotMax：缺口論證卡");
	assert.match(asked[0].text, /^缺口論證卡要存成 Markdown 檔，放在電腦裡的一個資料夾。/);
	assert.match(asked[0].text, /\n\n缺口論證卡讀的是資料夾裡的文獻筆記：先同步這個分類（同步但不呼叫 AI）再回來。$/);
	assert.equal(env.descriptions.length, before, "cancelled quietly");
	assert.notEqual(env.prefStore["extensions.zotero-bridge.notes.app"], "folder");
	assert.deepEqual(env.errors, []);
});

test("plain notes folder: the buttons read 「開啟卡片檔」 and open the card file itself", async () => {
	let env = await setup("organized", { "extensions.zotero-bridge.notes.app": "folder" });
	let falls = await library(env);
	let ZB = env.ZB;
	let seen = script(env, {
		list: (m, s) => (s.filter(x => x.view === "list").length === 1 ? { action: "create", id: PAIR_ID } : { action: "cancel" }),
		query: () => ({ action: "only" }),
		done: () => ({ action: "open" }),
	});
	let result = await ZB.gapCards.open(falls);
	assert.ok(result, "the card is written");
	assert.equal(seen[0].model.openLabel, "開啟卡片檔");
	assert.equal(seen.find(x => x.view === "done").model.openLabel, "開啟卡片檔");
	assert.deepEqual(env.launched, [path.join(env.vault, ...result.rel.split("/"))]);
	assert.ok(fs.existsSync(env.launched[0]));
	// Without the test hook it goes through main.openNote: Zotero.launchFile with the same path
	let files = [];
	env.context.Zotero.launchFile = p => files.push(p);
	env.context.Zotero.launchURL = u => { throw new Error(`no obsidian:// link in a plain folder: ${u}`); };
	delete ZB.gapCards.runtime.launch;
	script(env, {
		list: (m, s) => (s.filter(x => x.view === "list").length === 1 ? { action: "open", id: PAIR_ID } : { action: "cancel" }),
	});
	await ZB.gapCards.open(falls);
	assert.deepEqual(files, [path.join(env.vault, ...result.rel.split("/"))]);
	assert.deepEqual(env.errors, []);
});

test("aliases merged or renamed after a card was made: the card still points at its gap; a count needs both elements; offline is not the query's fault", async () => {
	let env = await setup("organized");
	let falls = await library(env);
	let ZB = env.ZB;
	script(env, {
		list: (m, s) => (s.filter(x => x.view === "list").length === 1 ? { action: "create", id: PAIR_ID } : { action: "cancel" }),
		query: () => ({ action: "count" }),
		busy: () => ({}),
		done: () => ({ action: "cancel" }),
	});
	await ZB.gapCards.open(falls);
	let rel = ["Zotero", "30 評讀與綜整", "缺口論證", "跌倒 — 多因子介入 × 跌倒自我效能.md"];
	let card = read(env, ...rel);
	assert.match(card, /\npubmed_count: 12\n/);

	// The user puts an English name first: the gap map's key for 多因子介入 becomes "multifactorial"
	env.prefStore["extensions.zotero-bridge.concepts.aliases"] = "運動訓練 = exercise training\nmultifactorial = 多因子介入\n跌倒自我效能 = fall self-efficacy = falls efficacy";
	await ZB.dashboard.update(await ZB.main.readSettings());
	let page = read(env, "Zotero", "10 文獻", "碩論", "跌倒", "00 跌倒 總覽.md");
	assert.ok(page.includes("> > - multifactorial × 跌倒自我效能：[[Zotero/30 評讀與綜整/缺口論證/跌倒 — 多因子介入 × 跌倒自我效能|可能不是缺口（PubMed 12 筆）]]\n"), "the card's status on its renamed gap");
	assert.ok(!page.includes("multifactorial × 跌倒自我效能：還沒有卡片"));
	let after = read(env, ...rel);
	assert.ok(after.includes("- 研究「多因子介入」的文獻（其他結果指標）：1 篇，最新 2024 年："), "the studies are still found");
	assert.match(after, /\ngap_id: "pair:多因子介入×跌倒自我效能"\n/, "the card's own id is kept");
	let seen = script(env, { list: () => ({ action: "cancel" }) });
	await ZB.gapCards.open(falls);
	assert.equal(seen[0].model.rows.find(r => r.gap.id === "pair:multifactorial×跌倒自我效能").status, "可能不是缺口（PubMed 12 筆）");

	// 環境改造 has no English: the proposal is the outcome alone, which is not 「介入 AND 結果」
	let before = env.api.pubmed().length;
	let tries = 0;
	seen = script(env, {
		list: (m, s) => (s.filter(x => x.view === "list").length === 1 ? { action: "create", id: "pair:環境改造×跌倒自我效能" } : { action: "cancel" }),
		query: () => (++tries === 1 ? { action: "count" } : tries === 2 ? { action: "count", query: "offline[tiab] AND falls[tiab]" } : { action: "cancel" }),
		busy: () => ({}),
	});
	await ZB.gapCards.open(falls);
	let views = seen.filter(x => x.view === "query");
	assert.equal(views[1].model.error, "檢索式裡還沒有「環境改造」：先在檢索式加上它的英文詞再查筆數，或選「只建立卡片（不查筆數）」。");
	assert.equal(views[2].model.error, "連不上 PubMed（NetworkError when attempting to fetch resource.）：檢查網路後再試一次，或選「只建立卡片（不查筆數）」。");
	assert.equal(env.api.pubmed().length, before + 1, "only the edited query went out");
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "30 評讀與綜整", "缺口論證", "跌倒 — 環境改造 × 跌倒自我效能.md")));

	// 重新查筆數 shows the card's own query; 只更新事實 with it unchanged keeps the count
	seen = script(env, {
		list: (m, s) => (s.filter(x => x.view === "list").length === 1 ? { action: "recount", id: "pair:multifactorial×跌倒自我效能" } : { action: "cancel" }),
		query: () => ({ action: "only" }),
		done: () => ({ action: "cancel" }),
	});
	await ZB.gapCards.open(falls);
	let stored = JSON.parse(/\npubmed_query: (.*)\n/.exec(read(env, ...rel))[1]);
	assert.ok(stored.startsWith("(\"multifactorial intervention\"[tiab]) AND "));
	assert.equal(seen.find(x => x.view === "query").model.query, stored);
	assert.match(read(env, ...rel), /\npubmed_count: 12\n/);
	assert.deepEqual(env.errors, []);
});
