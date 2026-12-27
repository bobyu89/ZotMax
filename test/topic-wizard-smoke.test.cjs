// 研究主題精靈 through the real plugin in a mocked Zotero: typed words make no request until the user asks; a pasted
// answer lists every word unticked; MeSH comes from a mocked NLM (a fake MeSH flagged, an Entry Term named) through one
// throttle; the PubMed count (retmax=0, all and 30 days) with the 檢索式體檢; a new daily bot, or an existing bot whose
// settings stay; the PICO card (vocab, topic) and a 探索 entry in the 檢索日誌; the configured AI asked only on its button
// with the topic alone; the switch off hides the command; the HTML dialog's steps, labels and unticked boxes.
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
const same = (actual, expected, message) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, message);

// The parts of Zotero, Gecko and the plugin scope the wizard touches (from topic-bot-smoke)
function makeEnv({ prefs, fetch }) {
	let items = new Map();
	let nextID = 100;
	let menus = [];
	let descriptions = [];
	let errors = [];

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
		getAttachments() { return []; }
		getNotes() { return []; }
		getNote() { return ""; }
		async saveTx() { return this.id; }
	}

	let collections = new Map();
	let prefStore = Object.assign({ [P + "obsidian.structure"]: "flat" }, prefs);
	let Zotero = {
		Prefs: { get: k => prefStore[k], set: (k, v) => { prefStore[k] = v; }, clear: (k) => { delete prefStore[k]; } },
		MenuManager: { registerMenu: (o) => { menus.push(o); return o.menuID; }, unregisterMenu: () => true },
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
			getAll: async (libraryID, onlyTopLevel) => [...items.values()].filter(i => i.libraryID === libraryID && (!onlyTopLevel || !i.parentID)),
		},
		Libraries: { userLibraryID: 1, get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: {
			get: ids => (Array.isArray(ids) ? ids.map(id => collections.get(id)) : collections.get(ids)),
			getByParent: id => [...collections.values()].filter(c => c.parentID === id),
			getByLibraryAndKey: (libraryID, key) => [...collections.values()].find(c => c.libraryID === libraryID && c.key === key) || false,
		},
		Tags: { getID: () => false },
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
			changeHeadline(h) { descriptions.push(h); }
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
			id, key: `COLL${id}`, name, libraryID: 1, parentID, members: members.slice(),
			getChildItems() { return this.members.map(i => items.get(i.id)).filter(i => !i.deleted); },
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
		getChildren: async p => (await fsp.readdir(p)).map(name => path.join(p, name)),
		stat: async (p) => {
			let st = await fsp.stat(p);
			return { type: st.isDirectory() ? "directory" : "regular", size: st.size };
		},
		read: async p => new Uint8Array(await fsp.readFile(p)),
		move: async (from, to) => fsp.rename(from, to),
	};
	let PathUtils = { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) };
	let context = vm.createContext({
		Zotero, IOUtils, PathUtils, fetch, console, TextDecoder, TextEncoder, URL, URLSearchParams,
		Components: {
			Constructor: function () {
				return function (origin, formActionOrigin, httpRealm, username, password) {
					Object.assign(this, { origin, httpRealm, username, password });
				};
			},
			interfaces: { nsILoginInfo: {} },
		},
		DOMParser: new JSDOM("").window.DOMParser,
		setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 2)),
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
	return { context, MockItem, items, menus, descriptions, errors, prefStore, addCollection };
}

// NLM MeSH: Aged (Entry Term Elderly), Exercise, Accidental Falls; PubMed counts 120 (all) and 6 (30 days)
const MESH = {
	68000368: { ds_meshui: "D000368", ds_meshterms: ["Aged", "Elderly"], ds_scopenote: "A person 65 through 79 years of age." },
	68015444: { ds_meshui: "D015444", ds_meshterms: ["Exercise", "Exercises", "Physical Exercise"] },
	68000058: { ds_meshui: "D000058", ds_meshterms: ["Accidental Falls", "Falls", "Falls, Accidental", "Slip and Fall"] },
};
const MESH_SEARCH = { aged: ["68000368"], elderly: ["68000368"], "older adults": ["68000368"], exercise: ["68015444"], "accidental falls": ["68000058"],
	falls: ["68000058"], "fall risk index": ["68000058"] };

function ncbi() {
	let log = [];
	let fetch = async (url) => {
		let u = new URL(url);
		log.push(u);
		let p = u.searchParams;
		let json = data => ({ status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(data) });
		if (u.hostname !== "eutils.ncbi.nlm.nih.gov") throw new Error(`unexpected request ${url}`);
		if (u.pathname.endsWith("/esearch.fcgi") && p.get("db") === "mesh") {
			// "<word>"[MeSH Terms] finds the heading whose name or Entry Term the word is; a plain word, the text hits
			let exact = [...p.get("term").matchAll(/"([^"]+)"\[MeSH Terms\]/g)].map(m => m[1].toLowerCase());
			let ids = exact.length
				? [...new Set(exact.flatMap(w => Object.keys(MESH).filter(id => MESH[id].ds_meshterms.some(t => t.toLowerCase() === w))))]
				: MESH_SEARCH[p.get("term").toLowerCase()] || [];
			return json({ esearchresult: { count: String(ids.length), idlist: ids } });
		}
		if (u.pathname.endsWith("/esummary.fcgi") && p.get("db") === "mesh") {
			let uids = p.get("id").split(",");
			return json({ result: Object.assign({ uids }, Object.fromEntries(uids.map(id => [id, MESH[id]]))) });
		}
		if (u.pathname.endsWith("/esearch.fcgi") && p.get("db") === "pubmed") {
			if (p.get("term").includes("bad((")) return json({ esearchresult: { ERROR: "Unbalanced parentheses" } });
			return json({ esearchresult: { count: p.get("reldate") ? "6" : "120", retmax: "0", idlist: [], querytranslation: "translated" } });
		}
		throw new Error(`unexpected request ${url}`);
	};
	return { fetch, log, mesh: () => log.filter(u => u.searchParams.get("db") === "mesh"), pubmed: () => log.filter(u => u.searchParams.get("db") === "pubmed") };
}

async function setup(prefs = {}) {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-wizard-"));
	let dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-wizard-log-"));
	let net = ncbi();
	let env = makeEnv({
		fetch: net.fetch,
		prefs: Object.assign({
			[P + "obsidian.vaultPath"]: vault,
			[P + "obsidian.folder"]: "Zotero",
			// Past every migration: the switches are what each test sets
			[P + "features.version"]: 99,
			[P + "feature.topicBot"]: true,
			[P + "feature.pico"]: true,
			[P + "feature.searchLog"]: true,
			[P + "topicBot.autoRun"]: false,
			[P + "llm.provider"]: "manual",
		}, prefs),
	});
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	let ZB = env.context.ZB;
	// Loaded by bootstrap.js once its SCRIPTS list has it; load it here otherwise
	if (!ZB.topicWizard) env.context.Services.scriptloader.loadSubScript(ROOT_URI + "content/topic-wizard.js");
	ZB.pubmedWatch.runtime.fetch = net.fetch;
	ZB.pubmedWatch.runtime.sleep = async () => {};
	ZB.topicWizard.runtime.now = () => new Date("2026-12-02T10:00:00");
	ZB.topicBot.runtime.now = () => new Date("2026-12-02T10:00:00");
	ZB.searchLog.runtime.now = () => new Date("2026-12-02T10:00:00");
	ZB.searchLog.runtime.dataDir = dataDir;
	// One throttle per wizard: count them
	let throttles = 0;
	let createThrottle = ZB.pubmedWatch.createThrottle;
	ZB.pubmedWatch.createThrottle = (...args) => {
		throttles++;
		return createThrottle(...args);
	};
	let collection = env.addCollection(1, "跌倒", []);
	return Object.assign(env, { vault, dataDir, net, ZB, collection, throttles: () => throttles });
}

/** The dialog as a script: per view a list of answers (or functions of the model), used in order. */
function script(env, answers) {
	let seen = [];
	let used = {};
	env.ZB.topicWizard.runtime.dialog = (view, model) => {
		seen.push({ view, model: JSON.parse(JSON.stringify(model)) });
		if (seen.length > 40) throw new Error(`dialog loop: ${seen.map(x => x.view).join(" ")}`);
		if (view === "busy") return { action: "busy" };
		let list = [].concat(answers[view] || []);
		let i = used[view] = (used[view] || 0) + 1;
		let a = list[Math.min(i, list.length) - 1];
		return typeof a === "function" ? a(model, seen) : (a || { action: "cancel" });
	};
	return seen;
}

function views(seen, view) {
	return seen.filter(s => s.view === view).map(s => s.model);
}

async function logEntries(env) {
	let file = path.join(env.dataDir, "library_collections_COLL1.json");
	return JSON.parse(fs.readFileSync(file, "utf8")).entries;
}

const TOPIC = "運動介入對社區長者跌倒的成效";

test("typed words only: no request until 查證; MeSH from NLM through one throttle; the count and the check; a new daily bot, the PICO card and a 探索 log entry", async () => {
	let env = await setup();
	let { ZB, collection } = env;
	let tickByText = (model, texts) => Object.fromEntries(model.targets.flatMap(t => t.offer.flatMap(h => Object.entries(h.keys).map(([el, k]) => [k, texts.includes(h.heading)]))));
	let seen = script(env, {
		topic: [{ action: "next", topic: TOPIC, answer: "" }],
		terms: [
			{ action: "add", text: "older adults; 社區長者", el: "p" },
			{ action: "add", text: "exercise", el: "i" },
			{ action: "add", text: "accidental falls", el: "o" },
			{ action: "next" },
		],
		mesh: [
			(m) => {
				assert.equal(env.net.log.length, 0, "typing words makes no request");
				assert.equal(m.looked, false);
				return { action: "lookup" };
			},
			m => ({ action: "next", picks: { headings: tickByText(m, ["Aged", "Accidental Falls"]), entries: {} } }),
		],
		query: [m => ({ action: "test", query: m.query }), { action: "next" }],
		bot: [{ action: "create", aiNotes: true }],
		done: [{ action: "close" }],
	});
	let out = await ZB.topicWizard.open(collection);
	same(env.errors, []);
	assert.deepEqual(seen.filter(s => s.view !== "busy").map(s => s.view), ["topic", "terms", "terms", "terms", "terms", "mesh", "mesh", "query", "query", "bot", "done"]);
	// The typed words are the user's: ticked, source 我加的
	let terms = views(seen, "terms").at(-1).terms;
	same(terms.map(t => [t.el, t.t, t.on, t.sourceLabels]), [["p", "older adults", true, ["我加的"]], ["p", "社區長者", true, ["我加的"]], ["i", "exercise", true, ["我加的"]], ["o", "accidental falls", true, ["我加的"]]]);
	// MeSH: one esearch + one esummary per English word, through one throttle for the whole wizard
	let mesh = views(seen, "mesh")[1];
	same(mesh.targets.map(t => [t.t, t.result.status, t.result.text]), [
		["older adults", "related", "MeSH 沒有這個詞；NLM 回傳的主題詞：Aged（是不是同一個概念，由你判斷）"],
		["exercise", "heading", "✅ NLM MeSH 主題詞：Exercise（D015444）"],
		["accidental falls", "heading", "✅ NLM MeSH 主題詞：Accidental Falls（D000058）"],
	]);
	assert.equal(mesh.targets[0].offer[0].scopeNote, "A person 65 through 79 years of age.");
	// "<word>"[MeSH Terms] first (Exercise, Accidental Falls: found, then their esummary); older adults is no heading or
	// Entry Term, so the plain search's headings are offered as related
	same(env.net.mesh().map(u => u.searchParams.get("term") || `esummary ${u.searchParams.get("id")}`), [
		'"older adults"[MeSH Terms]', "older adults", "esummary 68000368",
		'"exercise"[MeSH Terms]', "esummary 68015444",
		'"accidental falls"[MeSH Terms]', "esummary 68000058",
	]);
	assert.ok(env.net.mesh().every(u => u.searchParams.get("tool") === "zotero-bridge"));
	// The query from the ticked words and the ticked headings (Exercise left unticked: no [Mesh] for it)
	let query = views(seen, "query")[0];
	assert.equal(query.query, '("Aged"[Mesh] OR "older adults"[tiab]) AND (exercise[tiab]) AND ("Accidental Falls"[Mesh] OR "accidental falls"[tiab])');
	assert.equal(query.edited, false);
	// 測試筆數: retmax=0, all and the last 30 days; the neutral sentence; ZotMax's own query is not checked
	same(env.net.pubmed().map(u => [u.searchParams.get("retmax"), u.searchParams.get("reldate")]), [["0", null], ["0", "30"]]);
	let tested = views(seen, "query")[1];
	assert.match(tested.lines[0], /^PubMed 找到 120 篇。/);
	assert.equal(tested.lines[1], "最近 30 天 PubMed 新收錄 6 篇：每日機器人每天查一次新收錄的文獻。");
	same(tested.check.lines, ["這是 ZotMax 產生的檢索式，不做體檢；你改過之後再測，就會檢查。"]);
	assert.equal(env.throttles(), 1, "one throttle for every NCBI request of the wizard");
	// The bot: new, daily PubMed, aiNotes, the query as ZotMax's own
	let botView = views(seen, "bot")[0];
	same([botView.exists, botView.botOn, botView.aiNotes], [false, true, true]);
	let bot = ZB.topicBot.botFor(collection);
	same([bot.query, bot.generated, bot.aiNotes, bot.sources, bot.createdAt], [query.query, query.query, true, { pubmed: true, citations: true }, "2026-12-02T10:00:00.000Z"]);
	assert.match(ZB.topicBot.scheduleText(bot), /PubMed/);
	// The PICO card: the ticked words (src mine) and the ticked headings, the topic
	let card = ZB.pico.cardFor(collection);
	same(card.vocab.p.en, [{ t: "older adults", src: "mine", on: true }]);
	same(card.vocab.p.zh, [{ t: "社區長者", src: "mine", on: true }]);
	same(card.vocab.p.mesh.map(h => [h.heading, h.ui, h.on]), [["Aged", "D000368", true]]);
	same(card.vocab.o.mesh.map(h => h.heading), ["Accidental Falls"]);
	assert.equal(card.vocab.i.mesh.length, 0);
	same(card.topic, { text: TOPIC, sources: ["我加的"], query: query.query, edited: false, count: 120, bot: "created", at: "2026-12-02" });
	assert.equal(card.p, "", "the card's own fields are not written");
	// The 檢索日誌: one 探索 entry with the count, the translation and where the words came from
	let [entry] = await logEntries(env);
	same([entry.status, entry.origin, entry.database, entry.hits, entry.translation, entry.query, entry.date],
		["exploratory", "topic-wizard", "PubMed", 120, "translated", query.query, "2026-12-02"]);
	assert.equal(entry.notes, `研究主題精靈：${TOPIC}｜關鍵字來源：我加的｜MeSH（NLM 查證）：Aged、Accidental Falls｜檢索式：ZotMax 依勾選的詞組成｜每日 PubMed 機器人：已建立`);
	// The done view says what was written
	let done = views(seen, "done")[0];
	assert.equal(done.bot, "created");
	assert.match(done.lines.join("\n"), /已建立「跌倒」的每日 PubMed 機器人/);
	assert.match(done.lines.join("\n"), /已寫進「跌倒」的 PICO 問題卡：研究主題、4 個勾選的詞、2 個 MeSH 主題詞/);
	assert.match(done.lines.join("\n"), /已記到「跌倒」的檢索日誌（探索）/);
	same(out, { bot: "created", lines: done.lines });
	// The card window shows the topic (read-only) and keeps it through a save
	let doc = new JSDOM("<!doctype html><body><div id='root'></div></body>").window.document;
	let saved = null;
	ZB.pico.renderCard(doc, doc.getElementById("root"), { scopeName: "跌倒", card, search: false }, { onSave: (c) => { saved = c; } });
	assert.match(doc.querySelector('[data-zb="pico-topic"]').textContent, /^研究主題（研究主題精靈 2026-12-02）：運動介入對社區長者跌倒的成效｜關鍵字來源：我加的｜PubMed 120 篇$/);
});

const FIXED = `ZOTMAX-KEYWORDS
P 中文: 社區長者
P English: older adults; elderly
P MeSH: Aged; Community Elderly Index
I 中文: 運動訓練
I English: exercise
I MeSH: Exercise
O 中文: 跌倒
O English: falls
O MeSH: Fall Risk Index
END`;

test("a pasted answer: every word unticked; the AI's MeSH checked (a fake one flagged, an Entry Term named); an existing bot keeps its settings; the configured AI only on its button, with the topic alone", async () => {
	let env = await setup();
	let { ZB, collection } = env;
	// A bot made earlier by hand
	ZB.topicBot.saveBot(collection, {
		query: "old query", exclude: ["children"], core: [{ key: "K1", label: "Lee 2020", doi: "10.5555/core1" }], sources: { pubmed: false, citations: true },
		days: 60, seen: ["pmid:1"], lastCitations: "2026-11-20T00:00:00Z", createdAt: "2026-01-01T00:00:00Z", aiNotes: true,
	});
	let before = ZB.topicBot.botFor(collection);
	// A configured provider (the key never leaves llm.js)
	let readSettings = ZB.main.readSettings;
	ZB.main.readSettings = async () => {
		let s = await readSettings();
		s.llm = Object.assign({}, s.llm, { enabled: true, manual: false, provider: "anthropic", model: "claude-test", apiKey: "sk-secret" });
		return s;
	};
	let calls = [];
	ZB.llm.generateText = async (settings, system, user) => {
		calls.push({ system, user });
		return { text: "I 中文: 太極拳\nI English: tai chi; exercise", model: "claude-test", usage: {} };
	};
	ZB.main.recordAIUsage = () => {};
	let seen = script(env, {
		topic: [{ action: "next", topic: TOPIC, answer: FIXED, site: "grok" }],
		terms: [
			(m) => {
				assert.equal(calls.length, 0, "no AI call before its button");
				return { action: "provider" };
			},
			(m) => {
				let ticks = Object.fromEntries(m.terms.filter(t => ["older adults", "elderly", "Community Elderly Index", "exercise", "falls", "Fall Risk Index", "tai chi"].includes(t.t)).map(t => [t.id, true]));
				return { action: "next", ticks };
			},
		],
		mesh: [{ action: "lookup" }, { action: "next", picks: { headings: {}, entries: {} } }],
		query: [{ action: "next" }],
		bot: [{ action: "create", aiNotes: false }],
		done: [{ action: "close" }],
	});
	await ZB.topicWizard.open(collection);
	same(env.errors, []);
	let first = views(seen, "terms")[0];
	assert.match(first.message, /^從 Grok（貼上回答）讀到 10 個新詞（固定格式），全部預設不勾/);
	assert.ok(first.terms.length === 10 && first.terms.every(t => t.on === false), "every word from the AI unticked");
	same(first.terms.filter(t => t.meshClaim).map(t => t.t), ["Aged", "Community Elderly Index", "exercise", "Fall Risk Index"]);
	assert.equal(first.provider, "Claude（claude-test，直接建議）");
	// The provider: once, the fixed prompt with the topic, nothing else (no key, no email)
	assert.equal(calls.length, 1);
	assert.equal(calls[0].user, ZB.topicWizard.promptText(TOPIC));
	assert.doesNotMatch(calls[0].system + calls[0].user, /sk-secret|@/);
	let second = views(seen, "terms")[1];
	assert.match(second.message, /^從 Claude（claude-test，直接建議）讀到 2 個新詞/);
	same(second.terms.filter(t => t.t === "exercise").map(t => t.sourceLabels), [["Grok（貼上回答）", "Claude（claude-test，直接建議）"]]);
	assert.equal(second.terms.find(t => t.t === "太極拳").on, false);
	// MeSH: the AI's claims checked
	let mesh = views(seen, "mesh")[1];
	let byTerm = Object.fromEntries(mesh.targets.map(t => [t.t, t.result]));
	assert.equal(byTerm.elderly.status, "entry");
	assert.equal(byTerm["Community Elderly Index"].flag, "⚠️ AI 說「Community Elderly Index」是 MeSH，但 NLM 沒有這個主題詞。");
	assert.equal(byTerm["Fall Risk Index"].flag, "⚠️ AI 說「Fall Risk Index」是 MeSH，但 NLM 沒有這個主題詞。");
	assert.equal(byTerm.exercise.flag, "");
	// No heading ticked: no [Mesh] in the query, whatever the AI said
	let q = views(seen, "query")[0].query;
	assert.doesNotMatch(q, /\[Mesh\]/);
	assert.equal(q, '("older adults"[tiab] OR elderly[tiab] OR "Community Elderly Index"[tiab]) AND (exercise[tiab] OR "tai chi"[tiab]) AND (falls[tiab] OR "Fall Risk Index"[tiab])');
	// The existing bot: only the query, generated, aiNotes and PubMed on change
	let botView = views(seen, "bot")[0];
	same([botView.exists, botView.current, botView.pubmedOff], [true, "old query", true]);
	let after = ZB.topicBot.botFor(collection);
	same([after.query, after.generated, after.aiNotes, after.sources], [q, q, false, { pubmed: true, citations: true }]);
	for (let k of ["exclude", "core", "days", "seen", "lastCitations", "createdAt", "lastPubmed", "notePath"]) same(after[k], JSON.parse(JSON.stringify(before[k])), `${k} kept`);
	assert.match(views(seen, "done")[0].lines.join("\n"), /已更新「跌倒」機器人的檢索式；核心文獻、排除詞和其他設定都保留/);
	// The card says where the words came from; the log has no count (not tested)
	let card = ZB.pico.cardFor(collection);
	same(card.topic.sources, ["Grok（貼上回答）", "Claude（claude-test，直接建議）"]);
	same(card.vocab.p.en.map(t => [t.t, t.src]), [["older adults", "ai"], ["elderly", "ai"], ["Community Elderly Index", "ai"]]);
	let [entry] = await logEntries(env);
	assert.equal(entry.hits, null);
	assert.match(entry.notes, /關鍵字來源：Grok（貼上回答）、Claude（claude-test，直接建議）｜MeSH（NLM 查證）：沒有勾選｜檢索式：ZotMax 依勾選的詞組成｜每日 PubMed 機器人：已更新檢索式$/);
});

test("an edited query is the user's: checked, recorded as edited, no `generated`; 只記錄 makes no bot; topicBot off is turned on only by 建立", async () => {
	let env = await setup({ [P + "feature.topicBot"]: false });
	let { ZB, collection } = env;
	let seen = script(env, {
		topic: [{ action: "next", topic: TOPIC }],
		terms: [{ action: "add", text: "falls", el: "o" }, { action: "next" }],
		mesh: [{ action: "next", picks: { headings: {}, entries: {} } }],
		query: [{ action: "test", query: "(falls[tiab]) AND hospital*[tiab]" }, { action: "next" }],
		bot: [(m) => {
			assert.equal(m.botOn, false);
			return { action: "skip" };
		}],
		done: [{ action: "close" }],
	});
	await ZB.topicWizard.open(collection);
	assert.equal(views(seen, "query")[0].message, "沒有查證 MeSH：檢索式只用你勾選的自由詞。");
	assert.equal(env.net.mesh().length, 0, "no MeSH lookup unless asked");
	let tested = views(seen, "query")[1];
	assert.equal(tested.edited, true);
	assert.equal(tested.check.user, true, "the user's query gets the 檢索式體檢");
	assert.equal(ZB.topicBot.botFor(collection), null, "只記錄: no bot");
	assert.equal(ZB.features.isEnabled("topicBot"), false);
	let card = ZB.pico.cardFor(collection);
	same([card.topic.edited, card.topic.bot, card.topic.query], [true, "", "(falls[tiab]) AND hospital*[tiab]"]);
	let [entry] = await logEntries(env);
	assert.match(entry.notes, /檢索式：我改過｜每日 PubMed 機器人：沒有建立$/);

	// Again, 建立: the switch is turned on by the click, and the user's query has no `generated`
	seen = script(env, {
		topic: [{ action: "next", topic: TOPIC }],
		terms: [{ action: "add", text: "falls", el: "o" }, { action: "next" }],
		mesh: [{ action: "next" }],
		query: [{ action: "next", query: "falls[tiab] AND hospital*[tiab]" }],
		bot: [{ action: "create" }],
		done: [{ action: "close" }],
	});
	await ZB.topicWizard.open(collection);
	assert.equal(views(seen, "topic")[0].topic, TOPIC, "the card's topic comes back");
	assert.equal(ZB.features.isEnabled("topicBot"), true);
	let bot = ZB.topicBot.botFor(collection);
	same([bot.query, bot.generated, bot.aiNotes], ["falls[tiab] AND hospital*[tiab]", "", true]);
	assert.match(views(seen, "done")[0].lines[0], /^已打開「主題搜尋機器人」。$/);
	assert.equal((await logEntries(env)).length, 2);
});

test("the switch: off → 「研究主題精靈」目前關閉, no dialog, the command hidden in the collection menu (the palette names the switch); no collection → a message", async () => {
	let env = await setup();
	let { ZB, collection } = env;
	let C = ZB.commands;
	let cmd = C.get("topic-wizard");
	same([cmd.group, cmd.menus, cmd.features], ["question", ["collection"], ["topicWizard"]]);
	assert.equal(C.COMMANDS.filter(c => c.group === "question")[0].id, "topic-wizard", "first in 1 研究問題");
	assert.equal(C.isVisible(cmd), true);
	let coll = env.menus.find(o => o.menuID === "zotero-bridge-collection").menus[0];
	let entry = coll.menus.find(m => m.l10nID === "zotero-bridge-cmd-topic-wizard");
	assert.ok(entry, "in the collection menu");
	let visible = () => {
		let v = null;
		entry.onShowing({}, { items: [], collectionTreeRows: [{ isCollection: () => true, ref: collection }], setVisible: (x) => { v = x; }, setEnabled() {}, setL10nArgs() {}, setIcon() {}, menuElem: { classList: { add() {} }, setAttribute() {}, removeAttribute() {} } });
		return v;
	};
	assert.equal(visible(), true);
	let dialogs = 0;
	ZB.topicWizard.runtime.dialog = () => {
		dialogs++;
		return { action: "cancel" };
	};
	ZB.features.setEnabled("topicWizard", false);
	assert.equal(C.isVisible(cmd), false);
	assert.equal(visible(), false);
	// The palette lists a switched-off command with the reason, so it can be found and turned on
	same(C.paletteEntries(C.fromWindow(null)).find(e => e.id === "topic-wizard").availability, { ok: false, reason: "off", feature: "topicWizard" });
	assert.equal(await ZB.topicWizard.open(collection), null);
	assert.equal(dialogs, 0);
	assert.ok(env.descriptions.some(d => /「研究主題精靈」目前關閉/.test(d)));
	// PICO off: the wizard needs it
	ZB.features.setEnabled("topicWizard", true);
	ZB.features.setEnabled("pico", false);
	assert.equal(ZB.features.isEnabled("topicWizard"), false);
	ZB.features.setEnabled("pico", true);
	assert.equal(await ZB.topicWizard.open(null), null);
	assert.ok(env.descriptions.includes(ZB.topicWizard.NEED_COLLECTION));
	assert.equal(dialogs, 0);
	same(env.net.log, []);
});

// A main window whose <dialog> works like Zotero's (jsdom has the element, not the modal methods)
function dialogWindow() {
	let { window } = new JSDOM("<!doctype html><body></body>");
	window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
	window.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
	return window;
}

const flush = () => new Promise(r => setTimeout(r, 5));

test("the HTML dialog: steps with aria-current, labelled fields, the copy button, every pasted word an unticked labelled checkbox, Esc cancels", async () => {
	let env = await setup();
	let { ZB, collection } = env;
	let copied = [];
	ZB.topicWizard.runtime.copy = t => copied.push(t);
	let win = dialogWindow();
	let doc = win.document;
	let done = ZB.topicWizard.open(collection, win);
	await flush();
	let dialog = doc.querySelector('dialog[data-zb="topic-wizard"]');
	assert.ok(dialog.hasAttribute("open"));
	assert.equal(dialog.getAttribute("aria-labelledby"), "zb-tw-title");
	assert.equal(doc.querySelector('[aria-current="step"]').textContent, "1 主題");
	assert.equal(doc.querySelectorAll('ol[aria-label="步驟"] li').length, 6);
	let topic = doc.getElementById("zb-tw-topic");
	assert.equal(doc.activeElement, topic, "focus on the topic field");
	assert.equal(doc.querySelector('label[for="zb-tw-topic"]').textContent, "研究主題（一句話）");
	topic.value = TOPIC;
	// Enter that commits a 注音／倉頡 composition does not move on
	topic.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
	topic.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true }));
	await flush();
	assert.equal(doc.querySelector('[aria-current="step"]').textContent, "1 主題");
	doc.getElementById("zb-tw-answer").value = FIXED;
	[...dialog.querySelectorAll("button")].find(b => b.textContent === "下一步：關鍵字").click();
	await flush();
	assert.equal(doc.querySelector('[aria-current="step"]').textContent, "2 關鍵字");
	assert.equal(doc.activeElement, doc.getElementById("zb-tw-step"), "focus on the step heading");
	let boxes = [...dialog.querySelectorAll("input[type=checkbox][data-term]")];
	assert.equal(boxes.length, 10);
	assert.ok(boxes.every(b => !b.checked && doc.querySelector(`label[for="${b.id}"]`)), "unticked, each with its label");
	assert.ok([...dialog.querySelectorAll("select[aria-label]")].some(s => /^「older adults」放在哪個要素$/.test(s.getAttribute("aria-label"))));
	assert.match(doc.getElementById("zb-tw-status").textContent, /全部預設不勾/);
	assert.match(dialog.textContent, /還沒接上能直接問的 AI。不接也可以/);
	[...dialog.querySelectorAll("button")].find(b => b.textContent === "複製提示詞").click();
	same(copied, [ZB.topicWizard.promptText(TOPIC)]);
	// Ticking and moving survive a re-render (加入)
	boxes[0].checked = true;
	doc.getElementById("zb-tw-typed").value = "長者";
	[...dialog.querySelectorAll("button")].find(b => b.textContent === "加入").click();
	await flush();
	assert.equal(dialog.querySelector(`input[data-term="${boxes[0].getAttribute("data-term")}"]`).checked, true);
	assert.equal(dialog.querySelectorAll("input[type=checkbox][data-term]:checked").length, 2);
	dialog.dispatchEvent(new win.Event("cancel", { cancelable: true }));
	assert.equal(await done, null);
	assert.equal(doc.querySelector("dialog"), null, "closed and removed");
	same(env.net.log, [], "no request at all");
});

test("no AI connected: 「接上 AI…」 opens the start window and sends nothing; with AI connected since, it becomes the button that asks", async () => {
	let env = await setup({ [P + "llm.provider"]: "anthropic" });
	let { ZB, collection } = env;
	let win = dialogWindow();
	let asked = [];
	ZB.setup.needAI = (w, opts) => { asked.push([w === win, opts.purpose]); };
	let done = ZB.topicWizard.open(collection, win);
	await flush();
	let dialog = win.document.querySelector('dialog[data-zb="topic-wizard"]');
	let press = async (text) => {
		[...dialog.querySelectorAll("button")].find(b => b.textContent === text).click();
		await flush();
		await flush();
	};
	win.document.getElementById("zb-tw-topic").value = TOPIC;
	await press("下一步：關鍵字");
	await press("接上 AI…");
	same(asked, [[true, "other"]]);
	await ZB.secrets.set("anthropicKey", "test-key");
	await press("接上 AI…");
	assert.equal(asked.length, 1, "connected now: the window stays closed");
	let buttons = [...dialog.querySelectorAll("button")].map(b => b.textContent);
	assert.ok(!buttons.includes("接上 AI…"), buttons.join(" | "));
	assert.doesNotMatch(dialog.textContent, /還沒接上/);
	same(env.net.log, [], "asking the AI takes a press of its own");
	dialog.dispatchEvent(new win.Event("cancel", { cancelable: true }));
	assert.equal(await done, null);
	same(env.errors || [], []);
});

test("MeSH can be checked again: words ticked after a lookup and lookups that failed get the button; only they are asked, earlier answers and picks stay, one throttle", async () => {
	let env = await setup();
	let { ZB, collection } = env;
	// NLM fails once for "accidental falls"
	let failOnce = true;
	let failed = [];
	ZB.pubmedWatch.runtime.fetch = async (url) => {
		let term = new URL(url).searchParams.get("term") || "";
		if (failOnce && term === '"accidental falls"[MeSH Terms]') {
			failOnce = false;
			failed.push(term);
			return { status: 500, ok: false, headers: { get: () => null }, text: async () => "" };
		}
		return env.net.fetch(url);
	};
	let agedKey = m => m.targets.find(t => t.t === "older adults").offer.find(h => h.heading === "Aged").keys.p;
	let seen = script(env, {
		topic: [{ action: "next", topic: TOPIC, answer: "" }],
		terms: [
			{ action: "add", text: "older adults", el: "p" },
			{ action: "add", text: "accidental falls", el: "o" },
			{ action: "next" },
			// Back from MeSH: one more word
			{ action: "add", text: "exercise", el: "i" },
			{ action: "next" },
		],
		mesh: [
			(m) => {
				assert.equal(m.lookup, "到 NLM 查證 2 個英文詞（連到 NCBI）");
				return { action: "lookup" };
			},
			(m) => {
				// One answered, one failed: the button stays, for the failed word only
				same(m.targets.map(t => [t.t, t.result.status]), [["older adults", "related"], ["accidental falls", "error"]]);
				assert.match(m.targets[1].result.text, /^這次沒有查成（PubMed 連線失敗（HTTP 500））：按上面的按鈕再查一次。$/);
				assert.equal(m.lookup, "再查一次沒查成的 1 個英文詞（連到 NCBI）");
				return { action: "back", picks: { headings: { [agedKey(m)]: true }, entries: {} } };
			},
			(m) => {
				// The word ticked since and the failed one; the earlier answer and the pick stay
				assert.equal(m.lookup, "查證新勾的詞：2 個英文詞（含 1 個上次沒查成的）（連到 NCBI）");
				assert.equal(m.pending, 2);
				same(m.targets.map(t => [t.t, t.result ? t.result.status : null]), [["older adults", "related"], ["accidental falls", "error"], ["exercise", null]]);
				assert.equal(m.picks.headings[agedKey(m)], true);
				return { action: "lookup", picks: m.picks };
			},
			(m) => {
				same(m.targets.map(t => [t.t, t.result.status]), [["older adults", "related"], ["accidental falls", "heading"], ["exercise", "heading"]]);
				assert.equal(m.lookup, "", "every word answered: no button");
				assert.equal(m.pending, 0);
				return { action: "next", picks: m.picks };
			},
		],
		query: [{ action: "cancel" }],
	});
	await ZB.topicWizard.open(collection);
	same(env.errors, []);
	same(failed, ['"accidental falls"[MeSH Terms]']);
	// The second lookup asked only the new and the failed word; "older adults" was asked once
	same(env.net.mesh().map(u => u.searchParams.get("term") || `esummary ${u.searchParams.get("id")}`), [
		'"older adults"[MeSH Terms]', "older adults", "esummary 68000368",
		'"accidental falls"[MeSH Terms]', "esummary 68000058",
		'"exercise"[MeSH Terms]', "esummary 68015444",
	]);
	assert.equal(env.throttles(), 1, "one throttle for both lookups");
	assert.equal(views(seen, "query")[0].query, '("Aged"[Mesh] OR "older adults"[tiab]) AND (exercise[tiab]) AND ("accidental falls"[tiab])');
	assert.equal(views(seen, "query")[0].message, "");
});

test("the card's caps: a tick past 20 English words is undone and named (the step stays), the query keeps every ticked word; a full card names what it has no room for", async () => {
	let env = await setup();
	let { ZB, collection } = env;
	// The card already holds 19 English words in P
	let card = ZB.pico.emptyCard();
	card.vocab = { p: { zh: [], en: Array.from({ length: 19 }, (_, i) => ({ t: `card word ${i + 1}`, src: "mine", on: false })), mesh: [], cinahl: [] } };
	ZB.pico.saveCard(collection, card);
	let words = Array.from({ length: 21 }, (_, i) => `word ${i + 1}`);
	let seen = script(env, {
		topic: [{ action: "next", topic: TOPIC, answer: "" }],
		terms: [
			{ action: "add", text: words.join("; "), el: "p" },
			// The 21st ticked again in the dialog and 下一步
			m => ({ action: "next", ticks: { [m.terms.find(t => t.t === "word 21").id]: true } }),
			{ action: "next" },
		],
		mesh: [{ action: "next" }],
		query: [{ action: "next" }],
		bot: [{ action: "skip" }],
		done: [{ action: "close" }],
	});
	await ZB.topicWizard.open(collection);
	same(env.errors, []);
	let terms = views(seen, "terms");
	const OVER = "P 族群最多勾 20 個英文詞（PICO 問題卡的檢索詞表也只放 20 個）：「word 21」沒有勾上；要用的話，先取消勾選同一要素的另一個英文詞。";
	// Typed: 20 ticked, the 21st listed unticked and named
	assert.equal(terms[1].message, "加入 21 個詞（你自己輸入的，已勾選）。");
	assert.equal(terms[1].error, OVER);
	assert.equal(terms[1].terms.filter(t => t.on).length, 20);
	same(terms[1].caps, { zh: 10, en: 20, mesh: 5 });
	// Ticked in the dialog anyway: undone, said, and the step stays
	assert.equal(terms[2].error, OVER);
	assert.equal(terms[2].terms.find(t => t.t === "word 21").on, false);
	assert.deepEqual(seen.filter(s => s.view !== "busy").map(s => s.view), ["topic", "terms", "terms", "terms", "mesh", "query", "bot", "done"]);
	// The query has every ticked word: nothing dropped on the way
	let query = views(seen, "query")[0].query;
	for (let w of words.slice(0, 20)) assert.ok(query.includes(`"${w}"[tiab]`), `${w} in the query`);
	assert.doesNotMatch(query, /word 21/);
	// The card had room for one more: step 5 says which words will not fit, the done view repeats it
	let bot = views(seen, "bot")[0];
	assert.equal(bot.cardLeft, `PICO 問題卡的檢索詞表每個要素最多放 10 個中文詞、20 個英文詞、5 個 MeSH 主題詞，卡片原本的詞已經佔滿：P 族群的英文詞${words.slice(1, 20).map(w => `「${w}」`).join("")}不會加進卡片（檢索式和機器人照樣用它們）。`);
	let done = views(seen, "done")[0].lines;
	assert.ok(done.includes("已寫進「跌倒」的 PICO 問題卡：研究主題、1 個勾選的詞（檢索詞表）。"), done.join("\n"));
	assert.ok(done.includes(bot.cardLeft.replace("不會加進卡片", "沒有加進卡片")));
	let saved = ZB.pico.cardFor(collection);
	assert.equal(saved.vocab.p.en.length, 20);
	same(saved.vocab.p.en.at(-1), { t: "word 1", src: "mine", on: true });
});

test("the HTML dialog: the 查證 button comes back for a word ticked after the lookup; a tick past the cap is undone at once and said; no colours of its own", async () => {
	let env = await setup();
	let { ZB, collection } = env;
	let win = dialogWindow();
	let doc = win.document;
	let done = ZB.topicWizard.open(collection, win);
	await flush();
	let dialog = doc.querySelector('dialog[data-zb="topic-wizard"]');
	let click = async (text) => {
		let b = [...dialog.querySelectorAll("button")].find(x => (text instanceof RegExp ? text.test(x.textContent) : x.textContent === text));
		assert.ok(b, `button ${text}`);
		b.click();
		await flush();
	};
	let type = async (text, el) => {
		doc.getElementById("zb-tw-typed").value = text;
		dialog.querySelector('select[aria-label="放在哪個要素"]').value = el;
		await click("加入");
	};
	let buttons = () => [...dialog.querySelectorAll("button")].map(b => b.textContent);
	doc.getElementById("zb-tw-topic").value = TOPIC;
	await click("下一步：關鍵字");
	// 21 English words typed into P: 20 ticked, the alert names the 21st
	await type(Array.from({ length: 21 }, (_, i) => `word ${i + 1}`).join("; "), "p");
	assert.match(doc.getElementById("zb-tw-error").textContent, /^P 族群最多勾 20 個英文詞.*「word 21」沒有勾上/);
	assert.equal(dialog.querySelectorAll("input[type=checkbox][data-term]:checked").length, 20);
	assert.match(dialog.textContent, /（已勾英文 20／20、中文 0／10）/);
	assert.match(dialog.textContent, /每個要素最多勾 20 個英文詞、10 個中文詞，和 PICO 問題卡的檢索詞表一樣/);
	// At the moment of ticking: the 21st box is unticked again and said; after unticking another it can be ticked
	let box = label => [...dialog.querySelectorAll("input[type=checkbox][data-term]")].find(b => doc.querySelector(`label[for="${b.id}"]`).textContent === label);
	doc.getElementById("zb-tw-error").textContent = "";
	box("word 21").checked = true;
	box("word 21").dispatchEvent(new win.Event("change"));
	assert.equal(box("word 21").checked, false);
	assert.match(doc.getElementById("zb-tw-error").textContent, /「word 21」沒有勾上/);
	box("word 2").checked = false;
	box("word 2").dispatchEvent(new win.Event("change"));
	box("word 21").checked = true;
	box("word 21").dispatchEvent(new win.Event("change"));
	assert.equal(box("word 21").checked, true);
	assert.match(dialog.textContent, /（已勾英文 20／20、中文 0／10）/);
	// Leave two English words for MeSH
	for (let b of dialog.querySelectorAll("input[type=checkbox][data-term]")) b.checked = ["older adults"].includes(doc.querySelector(`label[for="${b.id}"]`).textContent);
	await type("older adults", "p");
	await type("accidental falls", "o");
	await click("下一步：查證 MeSH");
	assert.ok(buttons().includes("到 NLM 查證 2 個英文詞（連到 NCBI）"), buttons().join(" | "));
	await click("到 NLM 查證 2 個英文詞（連到 NCBI）");
	await flush();
	assert.equal(doc.querySelector('[aria-current="step"]').textContent, "3 MeSH");
	assert.ok(!buttons().some(t => /查證|再查一次/.test(t)), "everything answered: no button");
	assert.match(dialog.textContent, /✅ NLM MeSH 主題詞：Accidental Falls（D000058）/);
	// Back, one more word: the button is back for it alone
	await click("上一步");
	await type("exercise", "i");
	await click("下一步：查證 MeSH");
	assert.ok(buttons().includes("查證新勾的詞：1 個英文詞（連到 NCBI）"), buttons().join(" | "));
	let before = env.net.mesh().length;
	await click("查證新勾的詞：1 個英文詞（連到 NCBI）");
	await flush();
	same(env.net.mesh().slice(before).map(u => u.searchParams.get("term") || "esummary"), ['"exercise"[MeSH Terms]', "esummary"]);
	assert.match(dialog.textContent, /✅ NLM MeSH 主題詞：Exercise（D015444）/);
	assert.match(dialog.textContent, /✅ NLM MeSH 主題詞：Accidental Falls（D000058）/, "the earlier answer stays");
	assert.equal(env.throttles(), 1);
	// No colour of its own: the words carry errors and flags (DESIGN.md)
	assert.doesNotMatch(dialog.outerHTML, /#[0-9a-f]{3,8}\b/i, "no hex colour");
	assert.doesNotMatch(doc.getElementById("zb-tw-error").getAttribute("style"), /color/);
	assert.match(doc.getElementById("zb-tw-error").getAttribute("style"), /font-weight: 600/);
	dialog.dispatchEvent(new win.Event("cancel", { cancelable: true }));
	assert.equal(await done, null);
});

test("no notes folder: 建立 asks for one before the bot is saved; cancelled, the step stays with a message and no bot; accepted, a plain folder and the bot", async () => {
	let env = await setup({ [P + "obsidian.vaultPath"]: "" });
	let { ZB, collection } = env;
	let folder = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-wizard-folder-"));
	let prompts = [];
	let answers = ["cancel", "pick"];
	ZB.main.runtime.prompt = (win, title, text) => {
		prompts.push({ title, text });
		return answers.shift();
	};
	ZB.main.runtime.pickFolder = async () => folder;
	let seen = script(env, {
		topic: [{ action: "next", topic: TOPIC }],
		terms: [{ action: "add", text: "falls", el: "o" }, { action: "next" }],
		mesh: [{ action: "next", picks: { headings: {}, entries: {} } }],
		query: [{ action: "next" }],
		bot: [
			(m) => {
				assert.equal(m.needsFolder, true);
				return { action: "create" };
			},
			(m) => {
				assert.match(m.error, /^機器人的待看清單要存在筆記資料夾，沒有資料夾就沒辦法建立。/);
				assert.equal(ZB.topicBot.botFor(collection), null, "cancelled: no bot");
				return { action: "create" };
			},
		],
		done: [{ action: "close" }],
	});
	let out = await ZB.topicWizard.open(collection);
	same(seen.filter(s => s.view !== "busy").map(s => s.view), ["topic", "terms", "terms", "mesh", "query", "bot", "bot", "done"]);
	same(prompts.map(p => p.title), ["ZotMax：研究主題精靈", "ZotMax：研究主題精靈"]);
	assert.match(prompts[0].text, /^主題搜尋機器人的待看清單要存成 Markdown 檔/);
	assert.equal(out.bot, "created");
	same([env.prefStore[P + "obsidian.vaultPath"], env.prefStore[P + "notes.app"]], [folder, "folder"]);
	assert.ok(ZB.topicBot.botFor(collection));
	assert.equal(views(seen, "bot")[1].error.length > 0, true);
	same(env.errors, []);
});
