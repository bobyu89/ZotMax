// 檢索驗證 (content/search-validation.js) through the real plugin in a mocked Zotero: the PubMed requests (the query alone,
// DOI lookups, the benchmark ESearch with [uid], EFetch of the missed papers), a PubMed error shown and not thrown, the note
// under 檢索日誌/ (organized and flat), no vault, the saved queries with the 檢索日誌 off, the dialog and the feature switch.
// The mock environment is copied from test/citation-chase-smoke.test.cjs and test/search-log-smoke.test.cjs.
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
// Values from the plugin's sandbox are other-realm objects: compare their JSON
const plain = v => JSON.parse(JSON.stringify(v));

const QUERY = '("Accidental Falls"[Mesh] OR fall*[tiab]) AND hospital*[tiab]';
const TRANSLATION = '("accidental falls"[MeSH Terms] OR "fall*"[Title/Abstract]) AND "hospital*"[Title/Abstract]';
// What the query finds among the benchmark PMIDs
const FOUND = new Set(["10", "700"]);
const DOIS = { "10.5555/doi-found": "700" };
const EFETCH = `<?xml version="1.0" ?><PubmedArticleSet>
<PubmedArticle><MedlineCitation><PMID Version="1">300</PMID><Article><Journal><JournalIssue><PubDate><Year>2021</Year></PubDate></JournalIssue><Title>J Adv Nurs</Title></Journal>
<ArticleTitle>Balance exercise in wards</ArticleTitle></Article><MeshHeadingList>
<MeshHeading><DescriptorName>Accidental Falls</DescriptorName></MeshHeading><MeshHeading><DescriptorName>Exercise Therapy</DescriptorName></MeshHeading>
</MeshHeadingList></MedlineCitation></PubmedArticle></PubmedArticleSet>`;

/** NCBI E-utilities stand-in: ESearch (the query alone, [aid] DOI lookups, [uid] benchmark batches) and EFetch. */
function pubmedMock() {
	let log = [];
	let json = body => ({ status: 200, ok: true, text: async () => JSON.stringify(body) });
	let fetch = async (url) => {
		log.push(url);
		let u = new URL(url);
		if (u.pathname.endsWith("/efetch.fcgi")) return { status: 200, ok: true, text: async () => EFETCH };
		let term = u.searchParams.get("term") || "";
		if (/^bad/.test(term)) return json({ esearchresult: { ERROR: "Unmatched parentheses in the query" } });
		// PubMed drops words it can't find: alone nothing, with the PMIDs every benchmark paper
		if (/^zzz/.test(term)) return json({ esearchresult: { count: "0", idlist: [], errorlist: { phrasesnotfound: [term] } } });
		if (/^offline/.test(term)) throw new TypeError("NetworkError when attempting to fetch resource.");
		let aid = /^"([^"]+)"\[aid\]$/.exec(term);
		if (aid) {
			let pmid = DOIS[aid[1]];
			return json({ esearchresult: { count: pmid ? "1" : "0", idlist: pmid ? [pmid] : [] } });
		}
		let uids = [...term.matchAll(/(\d+)\[uid\]/g)].map(m => m[1]);
		if (uids.length) {
			let ids = uids.filter(id => FOUND.has(id));
			return json({ esearchresult: { count: String(ids.length), idlist: ids, querytranslation: TRANSLATION } });
		}
		return json({ esearchresult: { count: "412", idlist: [], querytranslation: TRANSLATION } });
	};
	return { fetch, log };
}

function makeEnv({ prefs, dataDir }) {
	let items = new Map();
	let nextID = 100;
	let descriptions = [];
	let errors = [];
	let clipboard = [];
	let launched = [];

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
			this.dateAdded = "2026-05-01 08:00:00";
			items.set(this.id, this);
		}
		get parentItem() { return this.parentID ? items.get(this.parentID) : undefined; }
		isRegularItem() { return !["note", "attachment", "annotation"].includes(this.itemType); }
		isNote() { return this.itemType === "note"; }
		getField(f) { return this.fields[f] || ""; }
		getCreatorsJSON() { return this.fields.creators || []; }
		getTags() { return this.tags.map(tag => ({ tag })); }
		addTag(t) { this.tags.push(t); return true; }
		removeTag(t) { this.tags = this.tags.filter(x => x !== t); }
		getCollections() { return []; }
		getAttachments() { return []; }
		getNotes() { return []; }
		async saveTx() { return this.id; }
	}

	let collections = new Map();
	let prefStore = Object.assign({ [P + "obsidian.structure"]: "flat", [P + "obsidian.layout"]: "classic" }, prefs);
	// A main window whose <dialog> works like Zotero's (jsdom has the element, not the modal methods)
	let { window } = new JSDOM("<!doctype html><body></body>");
	window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
	window.HTMLDialogElement.prototype.close = function (rv) {
		this.removeAttribute("open");
		this.returnValue = rv || "";
		this.dispatchEvent(new window.Event("close"));
	};
	let Zotero = {
		Prefs: { get: k => prefStore[k], set: (k, v) => { prefStore[k] = v; }, clear: (k) => { delete prefStore[k]; } },
		MenuManager: { registerMenu: o => o.menuID, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: o => o.paneID, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [],
		getMainWindow: () => window,
		getActiveZoteroPane: () => ({ getSelectedCollections: () => [] }),
		launchURL: (u) => { launched.push(u); },
		Utilities: { Internal: { copyTextToClipboard: (t) => { clipboard.push(t); } } },
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			exists: id => items.has(id),
			getByLibraryAndKey: (libraryID, key) => [...items.values()].find(i => i.libraryID === libraryID && i.key === key) || false,
			getAll: async () => [...items.values()],
		},
		Libraries: { userLibraryID: 1, get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: {
			get: ids => (Array.isArray(ids) ? ids.map(id => collections.get(id)) : collections.get(ids)),
			getByParent: id => [...collections.values()].filter(c => c.parentID === id),
			getByLibrary: libraryID => [...collections.values()].filter(c => c.libraryID === libraryID),
			getByLibraryAndKey: (libraryID, key) => [...collections.values()].find(c => c.libraryID === libraryID && c.key === key) || false,
		},
		Tags: { getID: () => false, getName: () => false },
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
		DataDirectory: { dir: dataDir },
	};
	Zotero.Item = MockItem;

	function addCollection(id, name, members, parentID = null) {
		let c = { id, key: `COLL${id}`, name, libraryID: 1, parentID, deleted: false, members, getChildItems() { return this.members.filter(i => !i.deleted); } };
		collections.set(id, c);
		return c;
	}

	let IOUtils = {
		exists: async p => fs.existsSync(p),
		readUTF8: async p => fsp.readFile(p, "utf8"),
		writeUTF8: async (p, t) => fsp.writeFile(p, t, "utf8"),
		makeDirectory: async p => fsp.mkdir(p, { recursive: true }),
		getChildren: async p => (await fsp.readdir(p)).map(name => path.join(p, name)),
		stat: async (p) => {
			let st = await fsp.stat(p);
			return { type: st.isDirectory() ? "directory" : "regular", size: st.size };
		},
	};
	let PathUtils = { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) };
	let context = vm.createContext({
		Zotero, IOUtils, PathUtils, console, TextDecoder, TextEncoder, URL, URLSearchParams,
		fetch: async () => { throw new Error("no direct fetch expected"); },
		Components: { Constructor: function () { return function () {}; }, interfaces: { nsILoginInfo: {} } },
		DOMParser: window.DOMParser,
		setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 2)),
		clearTimeout,
		Services: {
			scriptloader: {
				loadSubScript: (url) => {
					let file = url.replace("file://", "");
					vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
				},
			},
			prompt: { confirm: () => true, prompt: () => false },
			logins: { searchLoginsAsync: async () => [], addLoginAsync: async l => l, modifyLoginAsync: async () => {}, removeLoginAsync: async () => {} },
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return { context, Zotero, MockItem, items, descriptions, errors, clipboard, launched, prefStore, window, addCollection };
}

async function setup(opts = {}) {
	let vault = opts.noVault ? "" : await fsp.mkdtemp(path.join(os.tmpdir(), "zb-validation-"));
	// The 檢索日誌's working copy lives in the data folder: a fresh one per test
	let dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-validation-data-"));
	// The topic bot's background runs stay off (a saved bot would start one)
	let env = makeEnv({ dataDir, prefs: Object.assign({ [P + "topicBot.autoRun"]: false }, vault ? { [P + "obsidian.vaultPath"]: vault, [P + "obsidian.folder"]: "Zotero" } : {}, opts.prefs) });
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	let ZB = env.context.ZB;
	// Loaded by bootstrap.js once its SCRIPTS list has it; load it here otherwise
	if (!ZB.searchValidation) env.context.Services.scriptloader.loadSubScript(ROOT_URI + "content/search-validation.js");
	let api = pubmedMock();
	ZB.pubmedWatch.runtime.fetch = api.fetch;
	ZB.pubmedWatch.runtime.sleep = async () => {};
	ZB.searchValidation.runtime.now = () => new Date("2026-11-20T08:00:00Z");
	return Object.assign(env, { vault, ZB, sv: ZB.searchValidation, api });
}

function paper(env, n, fields = {}) {
	return new env.MockItem("journalArticle", Object.assign({
		key: `PAPER${String(n).padStart(3, "0")}`,
		title: `Study ${n} of fall prevention in hospitals`,
		year: "2022",
		creators: [{ lastName: `Lin${n}`, creatorType: "author" }],
	}, fields));
}

// Included: 300 (from citation searching, missed), 10 (CINAHL, found; its PubMed copy is tagged 重複, so it was imported from
// PubMed too and is not a default), 222 (from PubMed: not a default), a DOI that PubMed knows (found by DOI), a 華藝 paper
// without PMID or a DOI PubMed knows (a default: listed under 無法自動驗證)
function review(env) {
	let papers = [
		paper(env, 1, { extra: "PMID: 300", tags: ["篩選/全文/納入", "來源/引文追蹤"] }),
		paper(env, 2, { extra: "PMID: 10", DOI: "10.5555/two", tags: ["篩選/全文/納入", "來源/CINAHL"] }),
		paper(env, 3, { extra: "PMID: 222", tags: ["篩選/全文/納入", "來源/PubMed"] }),
		paper(env, 4, { DOI: "10.5555/doi-found", tags: ["篩選/全文/納入", "來源/華藝"] }),
		paper(env, 5, { DOI: "10.5555/zh", title: "居家長者跌倒預防介入之成效", tags: ["篩選/全文/納入", "來源/華藝"] }),
		paper(env, 6, { extra: "PMID: 10", DOI: "10.5555/TWO", tags: ["來源/PubMed", "篩選/重複"] }),
		paper(env, 7, { extra: "PMID: 777", tags: ["篩選/標題摘要/排除", "來源/PubMed"] }),
	];
	return { papers, collection: env.addCollection(1, "跌倒預防 SR", papers) };
}

// The benchmark the user ticks: the defaults and the two papers without a PMID
function choose(info, fields = {}) {
	return Object.assign({
		query: QUERY, source: { kind: "pasted", label: "自己貼上" },
		rows: info.rows.filter(r => r.checked || (r.included && !r.pmid)), lookupDOI: true,
	}, fields);
}

test("a validation: the query alone, DOI lookups only for rows without a PMID, the benchmark ESearch with [uid], EFetch of the missed; the note under 檢索日誌/", async () => {
	for (let [structure, folder] of [["flat", ["Zotero", "Reviews", "檢索日誌"]], ["organized", ["Zotero", "30 評讀與綜整", "檢索日誌"]]]) {
		let env = await setup({ prefs: { [P + "obsidian.structure"]: structure } });
		let { collection } = review(env);
		let infos = [];
		env.sv.runtime.dialog = (info) => {
			infos.push(info);
			return choose(info);
		};
		let result = await env.sv.open(collection);
		let info = infos[0];
		assert.equal(info.name, "跌倒預防 SR");
		assert.deepEqual(plain(info.rows.map(r => [r.citation, r.pmid, r.checked])), [
			["Lin1, 2022", "300", true], ["Lin2, 2022", "10", false], ["Lin3, 2022", "222", false], ["Lin4, 2022", "", true], ["Lin5，2022", "", true],
			["Lin7, 2022", "777", false],
		], "the 重複 copy is left out; its CINAHL twin came from PubMed too; papers without a PMID are ticked");
		assert.deepEqual(plain(info.rows[1].sources), ["CINAHL", "PubMed"]);
		assert.equal(info.warning, "");
		assert.equal(info.lookupDOI, true, "the option's default");

		let urls = env.api.log.map(u => new URL(u));
		let terms = urls.map(u => u.searchParams.get("term"));
		assert.equal(terms[0], QUERY);
		assert.equal(urls[0].searchParams.get("retmax"), "0");
		assert.deepEqual(terms.slice(1, 3), ['"10.5555/doi-found"[aid]', '"10.5555/zh"[aid]'], "only the rows without a PMID");
		assert.equal(terms[3], `(${QUERY}) AND (300[uid] OR 700[uid])`);
		assert.ok(env.api.log[3].includes("%5Buid%5D"));
		assert.ok(urls[4].pathname.endsWith("/efetch.fcgi"));
		assert.equal(urls[4].searchParams.get("id"), "300");
		assert.equal(urls.length, 5);
		assert.ok(urls.every(u => u.searchParams.get("tool") === "zotero-bridge"));

		let run = result.run;
		assert.deepEqual([run.found, run.total, run.unverifiable, run.count], [1, 2, 1, 412]);
		assert.deepEqual(plain(run.missed.map(m => [m.pmid, m.mesh])), [["300", [{ term: "Accidental Falls", inQuery: true }, { term: "Exercise Therapy", inQuery: false }]]]);
		assert.equal(run.benchmark.find(b => b.pmid === "700").viaDOI, true);
		assert.equal(run.translation, TRANSLATION);
		assert.match(result.markdown, /\*\*找回 1\/2\*\*（PubMed）/);

		assert.equal(result.path, [...folder, "跌倒預防 SR 檢索驗證"].join("/"));
		let note = fs.readFileSync(path.join(env.vault, ...folder, "跌倒預防 SR 檢索驗證.md"), "utf8");
		assert.match(note, /^type: "search-validation"$/m, structure);
		assert.match(note, /^zotero_collection: "library\/collections\/COLL1"$/m);
		assert.match(note, /^benchmark_found: 1$/m);
		assert.match(note, /^benchmark_total: 2$/m);
		assert.match(note, /^benchmark_unverifiable: 1$/m);
		assert.ok(!/prisma_/.test(note));
		assert.match(note, /- \[Lin1, 2022（PMID 300）\]\(https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/300\/\)：Accidental Falls（檢索式裡有）、Exercise Therapy（檢索式裡沒有）/);
		assert.match(note, /### 無法自動驗證\n\n請自己在 PubMed 或原資料庫確認這幾篇找不找得到。\n- Lin5，2022/);
		assert.match(note, /> \[!zm-ref\]- 資料庫重疊（原始數字）/);
		assert.ok(note.includes("> | PubMed | CINAHL | 1 |"), "the duplicate group counts as one study found by both");
		assert.equal(env.sv.decodeRuns(note).length, 1);

		// A second run is prepended; the user's notes stay
		fs.writeFileSync(path.join(env.vault, ...folder, "跌倒預防 SR 檢索驗證.md"), note.replace("## ✍️ 我的筆記\n\n", "## ✍️ 我的筆記\n\n要問老師\n"));
		env.sv.runtime.dialog = info2 => choose(info2, { lookupDOI: false });
		await env.sv.open(collection);
		let again = fs.readFileSync(path.join(env.vault, ...folder, "跌倒預防 SR 檢索驗證.md"), "utf8");
		assert.match(again, /要問老師/);
		let runs = env.sv.decodeRuns(again);
		assert.equal(runs.length, 2);
		assert.deepEqual([runs[0].found, runs[0].total, runs[0].unverifiable], [0, 1, 2], "without the DOI lookup the paper with a DOI is not checkable");
		assert.ok(!runs[1].benchmark, "the older run keeps only its numbers");
		assert.deepEqual(env.errors, []);
	}
});

test("DOI lookups only when enabled; a PubMed error is shown, not thrown; no vault: no file, copy works", async () => {
	let env = await setup({ noVault: true, prefs: { [P + "searchValidation.lookupDOI"]: false } });
	let { collection } = review(env);
	let seen = null;
	env.sv.runtime.dialog = (info) => {
		seen = info;
		return choose(info, { lookupDOI: info.lookupDOI });
	};
	let result = await env.sv.open(collection);
	assert.equal(seen.lookupDOI, false);
	assert.ok(env.api.log.every(u => !decodeURIComponent(u).includes("[aid]")));
	assert.equal(result.path, "");
	let copied = [];
	env.sv.runtime.copy = t => copied.push(t);
	env.sv.copyMarkdown(result.run);
	assert.match(copied[0], /^## 基準文獻回收率（2026-11-20）\n\n\*\*找回 0\/1\*\*（PubMed）/);
	assert.ok(copied[0].includes("回收率是相對的"));

	// PubMed refuses the query
	env.api.log.length = 0;
	env.sv.runtime.dialog = info => choose(info, { query: "bad((query" });
	let refused = await env.sv.open(collection);
	assert.equal(refused.error, "PubMed 不接受這個檢索式：Unmatched parentheses in the query");
	assert.equal(env.api.log.length, 1, "nothing after the refused query");

	// A query PubMed finds nothing for alone finds no benchmark paper (it would be dropped from the [uid] search)
	env.api.log.length = 0;
	env.sv.runtime.dialog = info => choose(info, { query: "zzzqqq", lookupDOI: false });
	let nothing = await env.sv.open(collection);
	assert.deepEqual([nothing.run.count, nothing.run.found, nothing.run.total], [0, 0, 1]);
	assert.ok(env.api.log.every(u => !decodeURIComponent(u).includes("[uid]")), "no benchmark ESearch");

	// A network error is not a refused query
	env.sv.runtime.dialog = info => choose(info, { query: "offline" });
	assert.equal((await env.sv.open(collection)).error, "PubMed 連線失敗：NetworkError when attempting to fetch resource.");

	// No collection
	assert.equal(await env.sv.open(null), null);
	assert.match(env.descriptions.at(-1), /請先在左側選取回顧專案的分類。/);
});

test("savedQueries with the 檢索日誌 off still returns the bot's and the watches' queries; never throws", async () => {
	let env = await setup({ prefs: {
		[P + "feature.searchLog"]: false,
		[P + "topicBot.bots"]: JSON.stringify({ "library/collections/COLL1": { name: "跌倒預防 SR", query: "falls AND hospital", core: [] } }),
		[P + "pubmedWatch.watches"]: JSON.stringify([
			{ id: "w1", name: "跌倒新文獻", query: "falls[ti]", collection: "跌倒預防 SR" },
			{ id: "w2", name: "別的", query: "pressure ulcer", collection: "壓傷" },
		]),
	} });
	let { collection } = review(env);
	let list = await env.sv.savedQueries(collection);
	assert.deepEqual(plain(list.map(c => [c.kind, c.label, c.query, c.database])), [
		["bot", "主題搜尋機器人的檢索式", "falls AND hospital", "PubMed"],
		["watch", "PubMed 追蹤：跌倒新文獻", "falls[ti]", "PubMed"],
	]);
	// With the log on, its formal PubMed searches come first
	env.prefStore[P + "feature.searchLog"] = true;
	await env.ZB.searchLog.append(collection, { kind: "search", status: "formal", database: "PubMed", date: "2026-11-02", query: QUERY, hits: 412 });
	let withLog = await env.sv.savedQueries(collection);
	assert.equal(withLog[0].label, "檢索日誌 2026-11-02 PubMed（命中 412）");
	assert.equal(withLog.length, 3);
	// Broken prefs: still a list
	env.prefStore[P + "topicBot.bots"] = "{nope";
	env.prefStore[P + "pubmedWatch.watches"] = "[nope";
	env.prefStore[P + "feature.searchLog"] = false;
	assert.deepEqual(plain(await env.sv.savedQueries(collection)), []);
	assert.deepEqual(plain(await env.sv.savedQueries(null)), []);
});

test("the dialog: the form's strings and defaults, 開始驗證, the result view, copy, 再驗證一次 and 關閉", async () => {
	let env = await setup({ prefs: {
		[P + "topicBot.bots"]: JSON.stringify({ "library/collections/COLL1": { name: "跌倒預防 SR", query: QUERY, core: [] } }),
	} });
	let { collection } = review(env);
	let doc = env.window.document;
	let done = env.sv.open(collection);
	let dialog = null;
	for (let i = 0; i < 200 && !(dialog = doc.querySelector("dialog")); i++) await new Promise(r => setTimeout(r, 2));
	assert.ok(dialog, "the dialog opened");
	let text = () => dialog.textContent;
	assert.match(text(), /檢索驗證：跌倒預防 SR/);
	assert.ok(text().includes("用你確定該被找到的「基準文獻」檢查 PubMed 檢索式找回了幾篇。回收率是相對的"));
	assert.ok(text().includes("這裡改的只用在這次驗證，不會改你存的檢索式。"));
	assert.ok(text().includes("預設勾選：全文納入，而且不是從這個資料庫匯入的"));
	assert.ok(text().includes("「找重複」配成一組的，只要其中一筆是從這個資料庫匯入就不勾）。沒有 PMID 的會列在「無法自動驗證」，不算進分母。"));
	assert.ok(text().includes("沒有 PMID 的，先用 DOI 到 PubMed 找一次"));
	let select = dialog.querySelector("select");
	assert.deepEqual([...select.options].map(o => o.textContent), ["主題搜尋機器人的檢索式", "自己貼上…"]);
	assert.equal(dialog.querySelector("textarea").value, QUERY);
	let boxes = [...dialog.querySelectorAll("input[type=checkbox]")];
	assert.deepEqual(boxes.map(b => b.checked), [true, false, false, true, true, false, true], "the six rows' defaults, then the DOI option");
	let button = label => [...dialog.querySelectorAll("button")].find(b => b.textContent === label);
	button("全部取消").click();
	assert.equal(button("開始驗證").disabled, true, "no paper ticked");
	button("勾選全部全文納入").click();
	assert.equal(button("開始驗證").disabled, false);
	// 自己貼上 empties the query: disabled again
	select.value = "pasted";
	select.dispatchEvent(new env.window.Event("change"));
	assert.equal(button("開始驗證").disabled, true);
	select.value = "0";
	select.dispatchEvent(new env.window.Event("change"));
	button("開始驗證").click();
	for (let i = 0; i < 300 && !/找回 \d/.test(text()); i++) await new Promise(r => setTimeout(r, 2));
	// All five included: 300 and 222 missed, 10 and 700 (by DOI) found, the 華藝 paper has no PMID
	assert.match(text(), /找回 2\/4/);
	assert.ok(text().includes("基準文獻 5 篇：找回 2、漏掉 2；1 篇沒有 PMID，無法自動驗證（列在下面，沒有算進 /4）。"));
	assert.ok(text().includes("這個檢索式在 PubMed 目前有 412 筆。"));
	assert.ok(text().includes("Lin1, 2022（PMID 300）"));
	assert.ok(text().includes("Exercise Therapy（檢索式裡沒有）"));
	assert.ok(text().includes("要不要把這些詞加進檢索式的哪個概念區塊？這由你決定，ZotMax 不會改你的檢索式。"));
	assert.ok(text().includes("請自己在 PubMed 或原資料庫確認這幾篇找不找得到。"));
	assert.ok(text().includes("PubMed 怎麼解讀這個檢索式"));
	assert.ok(text().includes("已存到 Zotero/Reviews/檢索日誌/跌倒預防 SR 檢索驗證.md"));
	[...dialog.querySelectorAll("a")][0].click();
	assert.deepEqual(env.launched, ["https://pubmed.ncbi.nlm.nih.gov/300/"]);
	button("複製結果（Markdown）").click();
	assert.match(env.clipboard[0], /^## 基準文獻回收率/);
	// 再驗證一次: back to the form with the same choices
	button("再驗證一次").click();
	assert.equal(dialog.querySelector("textarea").value, QUERY);
	assert.deepEqual([...dialog.querySelectorAll("input[type=checkbox]")].map(b => b.checked), [true, true, true, true, true, false, true]);
	button("取消").click();
	let outcome = await done;
	assert.equal(outcome.run.total, 4);
	assert.equal(doc.querySelector("dialog"), null, "removed");
	assert.deepEqual(env.errors, []);
});

test("feature off: notifyFeatureOff, no request", async () => {
	let env = await setup({});
	let { collection } = review(env);
	let off = [];
	let isEnabled = env.ZB.features.isEnabled;
	env.ZB.features.isEnabled = id => (id === "searchValidation" ? false : isEnabled(id));
	env.ZB.main.notifyFeatureOff = id => off.push(id);
	env.sv.runtime.dialog = () => { throw new Error("no dialog"); };
	assert.equal(await env.sv.open(collection), null);
	assert.deepEqual(off, ["searchValidation"]);
	assert.equal(env.api.log.length, 0);
});
