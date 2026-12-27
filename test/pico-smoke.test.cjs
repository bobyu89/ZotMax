// PICO 問題卡 and PICO 表 through the real plugin (bootstrap.js and every content script) in a mocked Zotero with an
// in-memory IOUtils: the card window (the real pico-card.xhtml in jsdom) with its coaching hints, the composed
// sentence, the live 聚焦檢查, the search string and database links, 儲存 into the pref and 刪除; the table window
// (pico-table.xhtml) showing the card, the collection's screened studies and the destination; 匯出 writing the
// note, the CSV and the HTML into Downloads or the vault's Reviews folder (the note's managed block rewritten, the
// user's part kept), the dialog after it with 複製成表格 putting the table on the clipboard; the PRISMA note carrying
// 本題 PICO; the switch hiding both commands; and the GRADE 證據確定性 window (grade.xhtml, grade.js) built on the
// same collection, its rating, and the Summary of Findings files. 0.41.0: the card window's 檢索詞表 (vocab.js: ticks,
// the three strings, 查 MeSH and Entry Terms through stubs, CINAHL 未核對, the alias dialog writing only ticked words,
// the option and 醫學資料庫搜尋連結 off) and ⛔ for retracted items in the exported table.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const ROOT_URI = "file://" + ROOT + "/";
const P = "extensions.zotero-bridge.";
const DOWNLOADS = "/home/student/Downloads";
const VAULT = "/home/student/vault";

const STUDY = {
	study_design: "RCT", sample_size: 120, setting: "內科病房", country: "Taiwan",
	population: "65 歲以上住院病人", intervention: "護理師主導跌倒預防運動", comparison: "常規照護",
	outcomes: "跌倒發生率、跌倒自我效能", measures: ["Morse Fall Scale"],
	evidence_level: "2", jbi_level: "1.c", appraisal_tool: "CASP Checklist: For Randomised Controlled Trials (RCTs) (2024)", appraisal_overall: "納入",
};
const AI_MD = "## 一句話摘要\n\n運動減少跌倒。\n\n## 主要結果\n\n- 跌倒率下降 30%（RR 0.70）\n- 自我效能提升\n\n## 嚴格評讀\n\n整體評價：納入";

/** An in-memory file system shaped like IOUtils (only what the export uses). */
function memoryFS(initial = {}) {
	let files = new Map(Object.entries(initial));
	let dirs = new Set(["/"]);
	let addDirs = (p) => {
		for (let d = path.dirname(p); !dirs.has(d); d = path.dirname(d)) dirs.add(d);
	};
	for (let p of files.keys()) addDirs(p);
	return {
		files, dirs,
		IOUtils: {
			exists: async p => files.has(p) || dirs.has(p),
			makeDirectory: async (p) => {
				dirs.add(p);
				addDirs(p + "/x");
			},
			writeUTF8: async (p, text) => {
				assert.ok(dirs.has(path.dirname(p)), `write into an existing folder: ${p}`);
				files.set(p, String(text));
			},
			readUTF8: async (p) => {
				if (!files.has(p)) throw new Error(`NotFoundError: ${p}`);
				return files.get(p);
			},
			getChildren: async p => [...files.keys(), ...dirs].filter(f => path.dirname(f) === p && f !== p),
			read: async (p, opts = {}) => {
				if (!files.has(p)) throw new Error(`NotFoundError: ${p}`);
				let bytes = new TextEncoder().encode(files.get(p));
				return opts.maxBytes ? bytes.subarray(0, opts.maxBytes) : bytes;
			},
			stat: async p => ({ path: p, type: dirs.has(p) ? "directory" : "regular", size: (files.get(p) || "").length, lastModified: 1 }),
		},
	};
}

function makeEnv(prefs = {}) {
	let items = new Map();
	let nextID = 100;
	let errors = [];
	let descriptions = [];
	let dialogs = [];
	let confirms = [];
	let revealed = [];
	let launched = [];
	let copied = [];
	let mem = memoryFS();
	mem.dirs.add(VAULT);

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
			this.noteHTML = fields.html || "";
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
		getField(f) { return this.fields[f] || ""; }
		getCreatorsJSON() { return this.fields.creators || []; }
		getTags() { return this.tags.map(tag => ({ tag })); }
		addTag(t) { this.tags.push(t); return true; }
		removeTag(t) { this.tags = this.tags.filter(x => x !== t); return true; }
		getCollections() { return []; }
		getAttachments() { return this.children.filter(id => items.get(id).itemType === "attachment"); }
		getNotes() { return this.children.filter(id => items.get(id).itemType === "note"); }
		getAnnotations() { return []; }
		getNote() { return this.noteHTML; }
		setNote(h) { this.noteHTML = h; }
		async saveTx() { return this.id; }
	}

	function addNote(parent, html, tags) {
		let note = new MockItem("note", { html, tags });
		note.parentID = parent.id;
		parent.children.push(note.id);
		return note;
	}

	// The suites below were written for the flat vault layout; vault-layout-smoke covers the organized one
	let prefStore = Object.assign({ "extensions.zotero-bridge.obsidian.structure": "flat", "extensions.zotero-bridge.obsidian.layout": "classic" }, prefs);
	let mainWindow = {
		openDialog(url, name, features) {
			assert.match(url, /^chrome:\/\/zotero-bridge\/content\/(pico-(card|table)|grade)\.xhtml$/);
			assert.match(features, /chrome/);
			let dom = new JSDOM(fs.readFileSync(path.join(ROOT, "content", path.basename(url)), "utf8"), { contentType: "application/xml" });
			let closed = false;
			dom.window.close = () => { closed = true; };
			Object.defineProperty(dom.window, "closed", { get: () => closed });
			dialogs.push(dom.window);
			return dom.window;
		},
	};
	let selection = { items: [], collection: null };
	let Zotero = {
		Prefs: {
			get: k => prefStore[k],
			set: (k, v) => { prefStore[k] = v; },
			clear: (k) => { delete prefStore[k]; },
			registerObserver: () => Symbol("observer"),
			unregisterObserver: () => {},
		},
		MenuManager: { registerMenu: o => o.menuID, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: o => o.paneID, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [],
		getMainWindow: () => mainWindow,
		getActiveZoteroPane: () => ({ getSelectedCollections: () => (selection.collection ? [selection.collection] : []), getSelectedItems: () => selection.items }),
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			getByLibraryAndKey: () => false,
			getAll: async () => [...items.values()].filter(i => !i.parentID),
		},
		Libraries: { userLibraryID: 1, get: () => ({ libraryType: "user", name: "我的文獻庫" }), getAll: () => [{ libraryID: 1, libraryType: "user", name: "我的文獻庫" }] },
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: { get: ids => (Array.isArray(ids) ? [] : null), getByParent: () => [] },
		Tags: { getID: () => false },
		Styles: { get: () => null },
		File: { reveal: async (p) => { revealed.push(p); } },
		launchFile: (p) => { revealed.push(p); },
		launchURL: (u) => { launched.push(u); },
		Utilities: { Internal: { copyTextToClipboard: (s) => { copied.push({ text: s }); } } },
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
			close() {}
			startCloseTimer() {}
		},
		logError: (e) => { errors.push(e); },
		debug: () => {},
	};
	Zotero.Item = MockItem;
	let PathUtils = { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) };
	let context = vm.createContext({
		Zotero, PathUtils, IOUtils: mem.IOUtils, console, TextDecoder, TextEncoder,
		fetch: async (url) => { throw new Error(`unexpected request ${url}`); },
		ChromeUtils: {
			importESModule: (url) => {
				if (url === "resource://gre/modules/Downloads.sys.mjs") return { Downloads: { getPreferredDownloadsDirectory: async () => DOWNLOADS } };
				throw new Error(`unexpected module ${url}`);
			},
		},
		Components: { Constructor: function () { return function () {}; }, interfaces: { nsILoginInfo: {} } },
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
			prompt: {
				BUTTON_POS_0: 1, BUTTON_POS_1: 256, BUTTON_POS_2: 65536, BUTTON_TITLE_IS_STRING: 127, BUTTON_TITLE_CANCEL: 2, BUTTON_POS_0_DEFAULT: 0,
				confirm: (win, title, text) => { confirms.push({ title, text }); return true; },
				confirmEx: (win, title, text, flags, b0, b1, b2) => {
					confirms.push({ title, text, buttons: [b0, b1, b2].filter(Boolean) });
					return env.answer;
				},
			},
			logins: { searchLoginsAsync: async () => [], addLoginAsync: async l => l, modifyLoginAsync: async () => {}, removeLoginAsync: async () => {} },
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	let env = { context, Zotero, MockItem, addNote, items, errors, descriptions, dialogs, confirms, revealed, launched, copied, mem, prefStore, selection, answer: 2 };
	return env;
}

async function setup(prefs = {}) {
	let env = makeEnv(Object.assign({ [P + "features.version"]: 6 }, prefs));
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	let ZB = env.context.ZB;
	ZB.pico.runtime.now = () => new Date(2026, 9, 13, 9, 0);
	ZB.pico.runtime.copy = (html, text) => { env.copied.push({ html, text }); };
	ZB.searchLinks.runtime.launch = u => env.launched.push(u);
	ZB.searchLinks.runtime.copy = s => env.copied.push({ text: s });
	// An RCT with an AI note (structured data) and a verified 文獻評讀表; a Chinese paper without an AI note; a book
	let lee = new env.MockItem("journalArticle", {
		title: "Nurse-led exercise and falls in hospital", shortTitle: "Nurse-led exercise and falls", year: "2021", date: "2021",
		creators: [{ lastName: "Lee", firstName: "Anna", creatorType: "author" }], publicationTitle: "Journal of Fall Research", DOI: "10.1000/jfr.2021.1", language: "en",
	});
	env.addNote(lee, "<h1>🤖 AI 文獻筆記</h1>\n<p><em>由 test-model 於 2026-10-01 產生（ZotMax）</em></p>\n"
		+ ZB.markdown.mdToHtml(`${AI_MD}\n\n${ZB.llm.studyDataBlock(ZB.llm.normalizeStudyData(STUDY))}`), [ZB.adapter.AI_NOTE_TAG]);
	let form = { tool: "casp-rct", answers: { 1: { answer: "是" }, 2: { answer: "是" } }, overall: "納入", verified: true, verifiedAt: "2026-10-02" };
	env.addNote(lee, ZB.appraisalForm.noteHTML(form), [ZB.appraisalForm.NOTE_TAG]);
	let chen = new env.MockItem("journalArticle", {
		title: "護理人員跌倒預防衛教之成效", year: "2023", date: "2023", language: "zh",
		creators: [{ lastName: "陳", firstName: "美玲", creatorType: "author" }], publicationTitle: "護理雜誌",
	});
	let book = new env.MockItem("book", { title: "Nursing research methods", year: "2019", date: "2019", creators: [{ lastName: "Smith", firstName: "John", creatorType: "author" }] });
	let collection = { id: 7, key: "COLL1", name: "跌倒預防", libraryID: 1 };
	ZB.adapter.itemsInCollection = c => (c === collection ? [lee, chen, book] : []);
	ZB.adapter.collectionPath = c => c.name;
	return Object.assign(env, { ZB, lee, chen, book, collection });
}

/** A window once it is drawn. */
async function openedDialog(env, rootID, count = 1) {
	for (let i = 0; i < 400; i++) {
		let win = env.dialogs[count - 1];
		if (win && win.document.querySelector(".zb-cl-apply")) return win.document.getElementById(rootID);
		await new Promise(r => setTimeout(r, 5));
	}
	throw new Error(`the ${rootID} window never opened`);
}

function type(el, value) {
	el.value = value;
	el.dispatchEvent(new el.ownerDocument.defaultView.Event("input", { bubbles: true }));
}

function filesIn(env, dir) {
	return [...env.mem.files.keys()].filter(p => path.dirname(p) === dir).map(p => path.basename(p)).sort();
}

const CARD_KEY = "library/collections/COLL1";

test("card window: labels and hints by type, the composed sentence, the live 聚焦檢查, the search string with database links; 儲存 keeps the card in the pref", async () => {
	let env = await setup();
	let { ZB } = env;
	let C = ZB.commands;
	assert.equal(C.isVisible(C.get("pico-card")), true, "on in 研究生引導");
	assert.equal(C.isVisible(C.get("pico-table")), true);
	env.selection.collection = env.collection;
	let running = C.execute("pico-card", C.fromWindow(null, "toolbar"));
	let root = await openedDialog(env, "zb-pico-card");
	let doc = root.ownerDocument;
	assert.equal(doc.documentElement.getAttribute("title"), "PICO 問題卡");
	assert.ok(root.classList.contains("zb-classify") && root.classList.contains("zb-pico"), "borrows the review window's stylesheet");
	assert.equal(root.querySelector(".zb-cl-title").textContent, "PICO 問題卡：跌倒預防");
	assert.match(root.querySelector(".zb-cl-lead").textContent, /問題由你寫/);
	assert.equal(doc.querySelector('label[for="zb-pc-p"]').textContent, "族群（P）");
	assert.match(doc.getElementById("zb-pc-p-hint").textContent, /誰？年齡、疾病/);
	assert.equal(doc.querySelector(".zb-pc-delete").hidden, true, "no card yet: nothing to delete");
	let save = root.querySelector(".zb-cl-apply");
	assert.equal(save.disabled, true, "an empty card can't be saved");
	let checks = () => [...root.querySelectorAll(".zb-pc-checks li")].map(li => [li.className, li.textContent]);
	assert.ok(checks().some(([cls, t]) => cls === "zb-pc-warn" && /還沒寫族群/.test(t)), JSON.stringify(checks()));
	// The type changes the labels and hints
	let typeSelect = doc.getElementById("zb-pc-type");
	typeSelect.value = "meaning";
	typeSelect.dispatchEvent(new doc.defaultView.Event("change"));
	assert.equal(doc.querySelector('label[for="zb-pc-c"]').textContent, "情境（Co）");
	assert.ok(!checks().some(([, t]) => /結果/.test(t) && /還沒寫/.test(t)), "a qualitative question needs no outcome");
	typeSelect.value = "treatment";
	typeSelect.dispatchEvent(new doc.defaultView.Event("change"));
	// Fill the elements; the checks follow and the sentence can be composed
	type(doc.getElementById("zb-pc-p"), "65 歲以上住院病人 older inpatients");
	type(doc.getElementById("zb-pc-i"), "護理師主導運動 nurse-led exercise");
	type(doc.getElementById("zb-pc-c"), "常規照護 usual care");
	type(doc.getElementById("zb-pc-o"), "跌倒發生率 falls");
	type(doc.getElementById("zb-pc-setting"), "區域醫院內科病房");
	assert.equal(save.disabled, false);
	assert.ok(checks().some(([cls, t]) => cls === "zb-pc-warn" && /還沒有完整的問題句/.test(t)));
	assert.match(doc.getElementById("zb-pc-question-hint").textContent, /^建議起點：在65 歲以上住院病人 older inpatients中/);
	root.querySelector(".zb-pc-compose").click();
	let question = doc.getElementById("zb-pc-question");
	assert.match(question.value, /^在65 歲以上住院病人 older inpatients中，護理師主導運動 nurse-led exercise相較於常規照護 usual care，對跌倒發生率 falls的效果如何？$/);
	type(question, "在 65 歲以上住院病人中，護理師主導運動相較於常規照護，對跌倒發生率的效果如何？");
	assert.deepEqual(checks(), [["zb-pc-ok", "看起來聚焦了：每個要素都有，問題句也寫好了。"]]);
	assert.equal(root.querySelector(".zb-cl-summary").textContent, "可以儲存了；之後隨時回來改。");
	// The search string and the databases (search links are on in 研究生引導)
	assert.equal(root.querySelector('[data-zb-query="en"]').textContent, '英文詞："older inpatients" AND "nurse-led exercise" AND falls', "the comparison follows the search-links setting (off by default)");
	assert.match(root.querySelector('[data-zb-query="all"]').textContent, /^原文詞彙：65 歲以上住院病人 older inpatients AND/);
	let links = [...root.querySelectorAll(".zb-pc-link")].map(b => b.textContent);
	assert.deepEqual(links.slice(0, 2), ["複製英文檢索式", "複製原文檢索式"]);
	assert.ok(links.includes("PubMed") && links.includes("CINAHL") && links.includes("Google Scholar"), JSON.stringify(links));
	assert.ok(links.some(l => /^華藝.*（複製）$/.test(l)), "華藝 has no search URL: its start page opens and the string is copied");
	root.querySelectorAll(".zb-pc-link")[0].click();
	assert.equal(env.copied.pop().text, '"older inpatients" AND "nurse-led exercise" AND falls');
	[...root.querySelectorAll(".zb-pc-link")].find(b => b.textContent === "PubMed").click();
	assert.equal(env.launched.pop(), "https://pubmed.ncbi.nlm.nih.gov/?term=%22older%20inpatients%22%20AND%20%22nurse-led%20exercise%22%20AND%20falls");
	// 檢索日誌: no 「📝 記一筆」 after PubMed; one right after 華藝 (once), opening the form for this card's collection
	assert.equal(root.querySelectorAll(".zb-pc-log").length, 0);
	let forms = [];
	ZB.searchLog.runtime.form = (prefill, opts) => {
		forms.push([prefill, opts.collection]);
		return null;
	};
	let airiti = [...root.querySelectorAll(".zb-pc-link")].find(b => /^華藝/.test(b.textContent));
	airiti.click();
	airiti.click();
	assert.equal(root.querySelectorAll(".zb-pc-log").length, 1, "once per target");
	assert.equal(airiti.nextSibling.className, "zb-pc-log");
	assert.equal(airiti.nextSibling.textContent, "📝 記一筆");
	airiti.nextSibling.click();
	for (let i = 0; i < 50 && !forms.length; i++) await new Promise(r => setTimeout(r, 2));
	assert.equal(forms.length, 1);
	assert.equal(forms[0][0].database, "華藝線上圖書館");
	assert.equal(forms[0][0].query, '65 歲以上住院病人 older inpatients AND 護理師主導運動 nurse-led exercise AND 跌倒發生率 falls');
	assert.equal(forms[0][1], env.collection, "the card's collection");
	env.copied.length = 0;
	save.click();
	let result = await running;
	assert.equal(result.saved.p, "65 歲以上住院病人 older inpatients");
	assert.equal(result.saved.updatedAt, new Date(2026, 9, 13, 9, 0).toISOString());
	let stored = JSON.parse(env.prefStore[P + "pico.cards"]);
	assert.deepEqual(Object.keys(stored), [CARD_KEY], "keyed by the collection");
	assert.equal(stored[CARD_KEY].question, "在 65 歲以上住院病人中，護理師主導運動相較於常規照護，對跌倒發生率的效果如何？");
	assert.equal(stored[CARD_KEY].type, "treatment");
	assert.match(env.descriptions.pop(), /已儲存「跌倒預防」的問題卡/);
	assert.ok(env.dialogs[0].closed, "the window closes after 儲存");
	assert.deepEqual(env.errors, []);

	// Reopened: the card is there, 刪除這張卡 shows; Esc writes nothing; 刪除 removes it
	running = C.execute("pico-card", C.fromWindow(null, "toolbar"));
	root = await openedDialog(env, "zb-pico-card", 2);
	doc = root.ownerDocument;
	assert.equal(doc.getElementById("zb-pc-o").value, "跌倒發生率 falls");
	assert.equal(doc.querySelector(".zb-pc-delete").hidden, false);
	root.dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
	assert.equal(JSON.stringify(await running), '{"cancelled":true}');
	assert.equal(JSON.parse(env.prefStore[P + "pico.cards"])[CARD_KEY].o, "跌倒發生率 falls", "Esc changed nothing");
	running = C.execute("pico-card", C.fromWindow(null, "toolbar"));
	root = await openedDialog(env, "zb-pico-card", 3);
	root.querySelector(".zb-pc-delete").click();
	assert.equal(JSON.stringify(await running), '{"deleted":true}');
	assert.deepEqual(JSON.parse(env.prefStore[P + "pico.cards"]), {});

	// Without a collection: the library's card
	env.selection.collection = null;
	running = C.execute("pico-card", C.fromWindow(null, "toolbar"));
	root = await openedDialog(env, "zb-pico-card", 4);
	assert.equal(root.querySelector(".zb-cl-title").textContent, "PICO 問題卡：我的文獻庫");
	type(root.ownerDocument.getElementById("zb-pc-p"), "老人");
	root.querySelector(".zb-cl-apply").click();
	await running;
	assert.deepEqual(Object.keys(JSON.parse(env.prefStore[P + "pico.cards"])), ["library"]);
	assert.deepEqual(env.errors, []);
});

test("card window: the search targets top-down in the 6S layers, the two modes, the user's guideline pages, the type helper as text only", async () => {
	let env = await setup({ [P + "pico.guidelineLinks"]: "臺灣護理學會|https://www.twna.org.tw/\n壞的|ftp://x.org/\n實證護理|https://ebn.example.tw/s?kw={q}" });
	let { ZB } = env;
	// A card saved before the modes existed, whose notes say it is for a systematic review
	env.prefStore[P + "pico.cards"] = JSON.stringify({ [CARD_KEY]: { type: "treatment", p: "older adults", i: "exercise", o: "falls", notes: "碩士論文：系統性回顧" } });
	env.selection.collection = env.collection;
	let running = ZB.commands.execute("pico-card", ZB.commands.fromWindow(null, "toolbar"));
	let root = await openedDialog(env, "zb-pico-card");
	let doc = root.ownerDocument;
	assert.equal(root.querySelector("#zb-pc-search-h").textContent, "帶到資料庫搜尋：先上層");
	let review = doc.getElementById("zb-pc-mode-review");
	let clinical = doc.getElementById("zb-pc-mode-clinical");
	assert.equal(review.checked, true, "the old card's notes mention a review");
	assert.equal(doc.querySelector('label[for="zb-pc-mode-review"]').textContent, "論文／系統性回顧");
	assert.equal(doc.querySelector('label[for="zb-pc-mode-clinical"]').textContent, "臨床問題");
	assert.equal(review.type, "radio");
	assert.equal(review.name, clinical.name, "one radio group");
	let layers = () => [...root.querySelectorAll(".zb-pc-layer")];
	assert.deepEqual(layers().map(li => li.dataset.zbLayer), ["guideline", "summary", "review", "study"]);
	assert.equal(root.querySelector(".zb-pc-layers").tagName.toLowerCase(), "ol", "numbered top-down");
	assert.deepEqual(layers().map(li => li.querySelector(".zb-pc-label").textContent), ["指引", "摘要型資源", "系統性回顧", "單篇研究"]);
	let notes = () => layers().map(li => li.querySelector(".zb-pc-layer-note").textContent);
	assert.deepEqual(notes(), Array(4).fill("每一層都要查，並記下查了什麼"));
	assert.match(root.querySelector(".zb-pc-mode-lead").textContent, /^論文／系統性回顧：每一層都要查/);
	assert.doesNotMatch(root.querySelector("#zb-pc-search-h").parentNode.textContent, /可以停/, "a review never hears it can stop");
	let names = li => [...li.querySelectorAll(".zb-pc-link")].map(b => b.textContent);
	assert.deepEqual(names(layers()[0]), ["NICE", "RNAO 最佳實務指引", "G-I-N 國際指引圖書館", "Google 指引 PDF", "臺灣護理學會（複製）", "實證護理"], "the malformed line is ignored");
	assert.deepEqual(names(layers()[2]), ["Cochrane Library", "PubMed 系統性回顧"]);
	assert.deepEqual(names(layers()[3]), ["PubMed", "CINAHL", "Google Scholar"]);
	assert.match(layers()[0].textContent, /這層只用 P、I 的詞（不放 C、O）："older adults" AND exercise/);
	// The links: P AND I for guidelines, the whole string AND systematic[sb] for reviews; the user's page copies the words
	[...layers()[0].querySelectorAll(".zb-pc-link")].find(b => b.textContent === "G-I-N 國際指引圖書館").click();
	assert.equal(env.launched.pop(), "https://guidelines.ebmportal.com/?q=%22older%20adults%22%20AND%20exercise");
	[...layers()[2].querySelectorAll(".zb-pc-link")].find(b => b.textContent === "PubMed 系統性回顧").click();
	assert.equal(env.launched.pop(), "https://pubmed.ncbi.nlm.nih.gov/?term=%28%22older%20adults%22%20AND%20exercise%20AND%20falls%29%20AND%20systematic%5Bsb%5D");
	[...layers()[0].querySelectorAll(".zb-pc-link")].find(b => b.textContent === "臺灣護理學會（複製）").click();
	assert.equal(env.launched.pop(), "https://www.twna.org.tw/");
	assert.equal(env.copied.pop().text, '"older adults" AND exercise');
	[...layers()[0].querySelectorAll(".zb-pc-link")].find(b => b.textContent === "實證護理").click();
	assert.equal(env.launched.pop(), "https://ebn.example.tw/s?kw=%22older%20adults%22%20AND%20exercise");
	// 檢索日誌: the user's own guideline pages (grey literature) get 「📝 記一筆」 too, prefilled as a website
	let own = [...layers()[0].querySelectorAll(".zb-pc-link")].find(b => b.textContent === "實證護理");
	assert.equal(own.nextSibling && own.nextSibling.className, "zb-pc-log", "a custom guideline page offers 記一筆");
	assert.equal([...layers()[0].querySelectorAll(".zb-pc-link")].find(b => b.textContent === "臺灣護理學會（複製）").nextSibling.className, "zb-pc-log");
	let forms = [];
	ZB.searchLog.runtime.form = (prefill) => {
		forms.push(prefill);
		return null;
	};
	own.nextSibling.click();
	for (let i = 0; i < 50 && !forms.length; i++) await new Promise(r => setTimeout(r, 2));
	assert.equal(forms.length, 1);
	assert.equal(forms[0].database, "實證護理");
	assert.equal(forms[0].method, "website");
	ZB.searchLog.runtime.form = null;
	// Switching to 臨床問題: every layer says this layer may be enough
	clinical.checked = true;
	clinical.dispatchEvent(new doc.defaultView.Event("change", { bubbles: true }));
	assert.deepEqual(notes(), Array(4).fill("這層找到可用的就可以停"));
	assert.match(root.querySelector(".zb-pc-mode-lead").textContent, /^臨床問題：從上層往下找/);
	// The type helper explains; it never changes the type or a field
	let helper = root.querySelector(".zb-pc-helper");
	assert.equal(helper.querySelector("summary").textContent, "不確定是哪一種？看這幾個問題");
	assert.deepEqual([...helper.querySelectorAll("li")].map(li => li.dataset.zbType), ["treatment", "diagnosis", "etiology", "prognosis", "meaning"]);
	assert.match(helper.querySelector('[data-zb-type="meaning"]').textContent, /是 → 意義／經驗（質性）/);
	assert.equal(helper.querySelectorAll("button, input, select").length, 0, "text only");
	helper.querySelector('[data-zb-type="meaning"]').click();
	assert.equal(doc.getElementById("zb-pc-type").value, "treatment");
	// Saved with the mode
	root.querySelector(".zb-cl-apply").click();
	let result = await running;
	assert.equal(result.saved.mode, "clinical");
	assert.equal(JSON.parse(env.prefStore[P + "pico.cards"])[CARD_KEY].mode, "clinical", "the choice is kept even though the notes mention a review");
	running = ZB.commands.execute("pico-card", ZB.commands.fromWindow(null, "toolbar"));
	root = await openedDialog(env, "zb-pico-card", 2);
	assert.equal(root.ownerDocument.getElementById("zb-pc-mode-clinical").checked, true);
	root.querySelector(".zb-cl-cancel").click();
	await running;
	assert.deepEqual(env.errors, []);
});

test("card window: a new card starts as 臨床問題; meaning and diagnosis questions get their search hints", async () => {
	let env = await setup();
	let { ZB } = env;
	env.selection.collection = env.collection;
	let running = ZB.commands.execute("pico-card", ZB.commands.fromWindow(null, "toolbar"));
	let root = await openedDialog(env, "zb-pico-card");
	let doc = root.ownerDocument;
	assert.equal(doc.getElementById("zb-pc-mode-clinical").checked, true);
	assert.equal(root.querySelector(".zb-pc-layers").hidden, true, "no layers before anything is written");
	let typeSelect = doc.getElementById("zb-pc-type");
	typeSelect.value = "meaning";
	typeSelect.dispatchEvent(new doc.defaultView.Event("change"));
	type(doc.getElementById("zb-pc-p"), "家屬 family caregivers");
	type(doc.getElementById("zb-pc-i"), "照顧經驗 caregiving experience");
	let checks = () => [...root.querySelectorAll(".zb-pc-checks li")].map(li => li.textContent);
	assert.ok(checks().some(t => /^質性問題：.*CINAHL/.test(t)), JSON.stringify(checks()));
	assert.equal(root.querySelector(".zb-pc-layers").hidden, false);
	assert.equal(root.querySelector(".zb-pc-mode-lead").hidden, false, "the lead shows with the layers");
	// The guideline layer names both sets of words: the English sites get one, 臺灣政府 the other
	let guideline = root.querySelector('[data-zb-layer="guideline"]').textContent;
	assert.match(guideline, /英文資料庫："family caregivers" AND "caregiving experience"；中文網站和自訂指引網址：家屬 family caregivers AND 照顧經驗 caregiving experience/);
	// A complete diagnosis card is all clear; accuracy words in a field bring the hint
	typeSelect.value = "diagnosis";
	typeSelect.dispatchEvent(new doc.defaultView.Event("change"));
	type(doc.getElementById("zb-pc-p"), "社區老人 older adults");
	type(doc.getElementById("zb-pc-i"), "PHQ-9");
	type(doc.getElementById("zb-pc-c"), "精神科醫師診斷 psychiatric interview");
	type(doc.getElementById("zb-pc-o"), "憂鬱 depression");
	type(doc.getElementById("zb-pc-setting"), "社區");
	type(doc.getElementById("zb-pc-question"), "社區老人用 PHQ-9 篩檢憂鬱準不準？");
	assert.deepEqual(checks(), ["看起來聚焦了：每個要素都有，問題句也寫好了。"]);
	type(doc.getElementById("zb-pc-o"), "憂鬱 depression, sensitivity");
	assert.ok(checks().some(t => /^診斷準確度的問題：sensitivity、specificity 這類準確度的詞通常不放進檢索式/.test(t)), JSON.stringify(checks()));
	assert.ok(!checks().some(t => /質性問題|看起來聚焦了/.test(t)));
	// P and I in Chinese only: the summary layer stays in the order, with a note instead of links
	type(doc.getElementById("zb-pc-p"), "社區老人");
	type(doc.getElementById("zb-pc-i"), "憂鬱量表");
	let summaryLayer = root.querySelector('[data-zb-layer="summary"]');
	assert.match(summaryLayer.textContent, /P、I 沒有英文詞，這層的英文資料庫未列出。/);
	assert.equal(summaryLayer.querySelectorAll(".zb-pc-link").length, 0);
	root.querySelector(".zb-cl-apply").click();
	assert.equal((await running).saved.mode, "clinical");
	assert.deepEqual(env.errors, []);
});

test("card window without 醫學資料庫搜尋連結: no links, a hint where they would be", async () => {
	let env = await setup({ [P + "feature.searchLinks"]: false });
	let { ZB } = env;
	env.selection.collection = env.collection;
	let running = ZB.commands.execute("pico-card", ZB.commands.fromWindow(null, "toolbar"));
	let root = await openedDialog(env, "zb-pico-card");
	type(root.ownerDocument.getElementById("zb-pc-p"), "older adults");
	type(root.ownerDocument.getElementById("zb-pc-i"), "exercise");
	assert.equal(root.querySelectorAll(".zb-pc-link").length, 0);
	assert.match(root.querySelector("#zb-pc-search-h").parentNode.textContent, /「醫學資料庫搜尋連結」關著/);
	// No layers: neither the mode's radios nor its lead about layers
	assert.equal(root.querySelector(".zb-pc-mode").hidden, true);
	assert.equal(root.querySelector(".zb-pc-mode-lead").hidden, true);
	assert.equal(root.querySelector(".zb-pc-layers").hidden, true);
	root.querySelector(".zb-cl-cancel").click();
	assert.equal(JSON.stringify(await running), '{"cancelled":true}');
	assert.deepEqual(env.errors, []);
});

test("card window: the collection's common subject terms the card lacks, as copy buttons (from the papers' Zotero tags)", async () => {
	let env = await setup();
	let { ZB } = env;
	env.lee.tags = ["*Accidental Falls/prevention & control", "Exercise Therapy", "Humans", "狀態/已讀"];
	env.chen.tags = ["Accidental Falls", "Patient Education as Topic"];
	env.selection.collection = env.collection;
	let running = ZB.commands.execute("pico-card", ZB.commands.fromWindow(null, "toolbar"));
	let root = await openedDialog(env, "zb-pico-card");
	let doc = root.ownerDocument;
	let terms = () => [...root.querySelectorAll("[data-zb-keywords] button")].map(b => b.textContent);
	assert.deepEqual(terms(), ["Accidental Falls（2）", "Exercise Therapy（1）", "Patient Education as Topic（1）"], "workflow and check tags are not terms");
	assert.equal(doc.getElementById("zb-pc-kw-h").textContent, "這個分類的文獻常用、但問題卡還沒有的詞（3）");
	// A term written into the card leaves the list
	type(doc.getElementById("zb-pc-o"), "跌倒 accidental falls");
	assert.deepEqual(terms(), ["Exercise Therapy（1）", "Patient Education as Topic（1）"]);
	root.querySelector("[data-zb-keywords] button").click();
	assert.equal(env.copied.pop().text, "Exercise Therapy");
	type(doc.getElementById("zb-pc-i"), "exercise therapy, patient education as topic");
	assert.deepEqual(terms(), []);
	assert.equal(doc.getElementById("zb-pc-kw-h").hidden, true, "nothing left to suggest: the list hides");
	root.querySelector(".zb-cl-cancel").click();
	assert.equal(JSON.stringify(await running), '{"cancelled":true}');
	assert.deepEqual(env.errors, []);
});

const DL_NOTE = path.join(DOWNLOADS, "跌倒預防 PICO 表.md");

test("table window and export: the collection, its card, Downloads without a vault; 匯出 writes the note, the CSV and the HTML; 複製成表格 puts the table on the clipboard", async () => {
	let env = await setup();
	let { ZB } = env;
	let C = ZB.commands;
	ZB.pico.saveCard(env.collection, { type: "treatment", p: "65 歲以上住院病人 older inpatients", i: "護理師主導運動 nurse-led exercise", c: "常規照護 usual care", o: "跌倒發生率 falls", question: "Q?" });
	env.selection.collection = env.collection;
	let running = C.execute("pico-table", C.fromWindow(null, "toolbar"));
	let root = await openedDialog(env, "zb-pico-table");
	let doc = root.ownerDocument;
	assert.equal(doc.documentElement.getAttribute("title"), "匯出 PICO 表");
	assert.equal(root.querySelector(".zb-cl-title").textContent, "匯出 PICO 表");
	assert.match(root.querySelector(".zb-cl-lead").textContent, /核對由你做。不呼叫 AI/);
	assert.equal(root.querySelector("#zb-pt-what").textContent, "跌倒預防：3 篇文獻");
	assert.match(root.querySelector("#zb-pt-what + p").textContent, /^2 篇還沒有 AI 筆記的結構化資料/);
	assert.equal(root.querySelector(".zb-pt-question").textContent, "Q?");
	assert.deepEqual([...root.querySelectorAll(".zb-pt-card dt")].map(d => d.textContent), ["族群（P）", "介入（I）", "對照（C）", "結果（O）"]);
	assert.equal(root.querySelector(".zb-ge-path").textContent, DOWNLOADS, "Downloads without a vault or a folder in the settings");
	assert.match(root.textContent, /會寫入「跌倒預防 PICO 表\.md」；下載資料夾/);
	assert.equal(doc.getElementById("zb-pt-csv").checked, true);
	assert.equal(doc.getElementById("zb-pt-html").checked, true);
	assert.equal(doc.getElementById("zb-pt-notion").closest(".zb-ge-option").hidden, true, "no Notion configured");
	assert.equal(root.querySelector(".zb-cl-summary").textContent, "只寫入你電腦上的檔案。");
	env.answer = 1; // 複製成表格
	root.querySelector(".zb-cl-apply").click();
	let result = await running;
	assert.equal(result.dir, DOWNLOADS);
	assert.equal(result.items, 3);
	assert.equal(result.noData, 2);
	assert.equal(result.card, true);
	assert.deepEqual(filesIn(env, DOWNLOADS), ["跌倒預防 PICO 表.csv", "跌倒預防 PICO 表.html", "跌倒預防 PICO 表.md"]);
	let note = env.mem.files.get(DL_NOTE);
	assert.match(note, /^---\ntitle: "跌倒預防：PICO 表"\ntype: "pico-table"\nzotero_collection: "library\/collections\/COLL1"\n/);
	assert.match(note, /\npico_question: "Q\?"\n/);
	assert.match(note, /\nstudies: 3\nstudies_without_data: 2\n/);
	assert.match(note, /\ntags:\n {2}- "PICO"\n---\n\n# 跌倒預防：PICO 表\n\n%% zotero-bridge:start/);
	assert.match(note, /## 本題 PICO\n\n\*\*研究問題\*\*：Q\?/);
	assert.match(note, /檢索式（英文詞）：`"older inpatients" AND "nurse-led exercise" AND falls`/, "the comparison follows the search-links setting (off by default)");
	assert.match(note, /\| Lee, 2021 \| RCT，N = 120 \| 65 歲以上住院病人 \| 護理師主導跌倒預防運動 \| 常規照護 \| 跌倒發生率、跌倒自我效能 \| 跌倒率下降 30%（RR 0\.70）；自我效能提升 \| CEBM 2；JBI 1\.c \| 納入（CASP Checklist: For Randomised Controlled Trials \(RCTs\) \(2024\)） ［已核對］ \| P✓ I✓ C✓ O✓ \|/, "the verified form overrides the appraisal; 主要結果 from the AI note");
	assert.match(note, /\| 陳美玲，2023 \| （沒有 AI 筆記的結構化資料） \|/, "Chinese items cite the Chinese way (apa-zh.js)");
	assert.match(note, /## 沒有結構化資料的文獻\n\n- Smith, 2019\n- 陳美玲，2023\n/);
	assert.doesNotMatch(note, /\[\[/, "no wikilinks outside a vault");
	assert.match(note, /\n## ✍️ 我的筆記\n\n$/);
	let csv = env.mem.files.get(path.join(DOWNLOADS, "跌倒預防 PICO 表.csv"));
	assert.ok(csv.startsWith("﻿文獻,作者,年份"));
	assert.match(csv, /\r\n"Lee, 2021","Lee, Anna",2021,Nurse-led exercise and falls in hospital,Journal of Fall Research,10\.1000\/jfr\.2021\.1,RCT,120,內科病房,Taiwan,65 歲以上住院病人,/);
	assert.match(csv, /,納入,已核對,P✓ I✓ C✓ O✓,,zotero:\/\/select\/library\/items\/KEY100\r\n/);
	let html = env.mem.files.get(path.join(DOWNLOADS, "跌倒預防 PICO 表.html"));
	assert.match(html, /^<!DOCTYPE html>\n<html lang="zh-TW">/);
	assert.match(html, /<td>Lee, 2021<\/td><td>RCT，N = 120<\/td>/);
	// The dialog after it: 打開資料夾 · 複製成表格 · 關閉; 複製成表格 copies the table as HTML and text
	let shown = env.confirms.pop();
	assert.equal(shown.title, "PICO 表");
	assert.deepEqual(shown.buttons, ["打開資料夾", "複製成表格", "關閉"]);
	assert.match(shown.text, /^已把 3 篇文獻整理成 PICO 表，寫到：\n\/home\/student\/Downloads\n/);
	assert.match(shown.text, /⚠ 2 篇沒有 AI 筆記的結構化資料/);
	assert.doesNotMatch(shown.text, /還沒有 PICO 問題卡/);
	let clip = env.copied.pop();
	assert.match(clip.html, /<p><b>研究問題<\/b>：Q\?<\/p>/);
	assert.match(clip.html, /<table[^>]*><tr><th>文獻<\/th>/);
	assert.match(clip.html, /<td>P✓ I✓ C✓ O✓<\/td>/);
	assert.match(clip.text, /^文獻\t研究設計\tP 族群/);
	assert.deepEqual(env.revealed, []);
	assert.equal(env.prefStore[P + "pico.folder"], undefined, "the default folder is not remembered");
	assert.deepEqual(env.errors, []);

	// Selected items (no collection name): 選取的文獻, the active collection's card still applies; 打開資料夾
	env.selection.items = [env.lee];
	env.answer = 0;
	running = C.execute("pico-table", C.fromWindow(null, "toolbar"));
	root = await openedDialog(env, "zb-pico-table", 2);
	assert.equal(root.querySelector("#zb-pt-what").textContent, "選取的文獻：1 篇文獻");
	assert.equal(root.querySelector(".zb-pt-question").textContent, "Q?", "the selected collection's card");
	root.querySelector(".zb-cl-apply").click();
	result = await running;
	assert.equal(result.action, "open");
	assert.deepEqual(env.revealed, [DOWNLOADS]);
	assert.ok(env.mem.files.has(path.join(DOWNLOADS, "選取的文獻 PICO 表.md")));
	assert.deepEqual(env.errors, []);
});

test("export into the vault: the Reviews folder, wikilinks to the notes, the managed block rewritten and the user's part kept; screened collections list the included studies; 取消 writes nothing", async () => {
	let env = await setup({ [P + "obsidian.vaultPath"]: VAULT, [P + "obsidian.folder"]: "Zotero" });
	let { ZB } = env;
	let C = ZB.commands;
	// A literature note in the vault for Lee, so the table links to it
	await env.mem.IOUtils.makeDirectory(path.join(VAULT, "Zotero"));
	env.mem.files.set(path.join(VAULT, "Zotero", "Lee 2021.md"), `---\nzotero_key: "library/${env.lee.key}"\n---\n# Lee\n`);
	// Screening started: Lee included at full text, 陳 excluded, the book not screened
	await ZB.screening.setDecision([env.lee], { stage: "ft", decision: "include" }, { silent: true });
	await ZB.screening.setDecision([env.chen], { stage: "ta", decision: "exclude" }, { silent: true });
	env.selection.collection = env.collection;
	let running = C.execute("pico-table", C.fromWindow(null, "toolbar"));
	let root = await openedDialog(env, "zb-pico-table");
	assert.equal(root.querySelector("#zb-pt-what").textContent, "跌倒預防：1 篇文獻");
	assert.match(root.querySelector("#zb-pt-what + p").textContent, /^篩選已開始，所以只列全文納入的 1 篇（分類共 3 篇）。 每篇都有 AI 筆記的結構化資料。$/);
	assert.ok(root.querySelector("[data-zb-no-card]"), "no card: says so");
	let reviews = path.join(VAULT, "Zotero", "Reviews");
	assert.equal(root.querySelector(".zb-ge-path").textContent, reviews);
	assert.match(root.textContent, /Obsidian vault 的 Reviews 資料夾/);
	root.querySelector(".zb-cl-apply").click();
	let result = await running;
	assert.equal(result.dir, reviews);
	assert.equal(result.card, false);
	let notePath = path.join(reviews, "跌倒預防 PICO 表.md");
	let note = env.mem.files.get(notePath);
	assert.match(note, /> 篩選已開始，所以只列全文納入的 1 篇（分類共 3 篇）。\n/);
	assert.match(note, /· CSV：`Zotero\/Reviews\/跌倒預防 PICO 表\.csv` · Word 版：`Zotero\/Reviews\/跌倒預防 PICO 表\.html`/);
	assert.match(note, /\| \[\[Zotero\/Lee 2021\\\|Lee, 2021\]\] \| RCT，N = 120 \|/, "a wikilink to the literature note");
	assert.doesNotMatch(note, /本題 PICO|對照本題/);
	assert.match(env.confirms.pop().text, /還沒有 PICO 問題卡/);
	// The user writes under 我的筆記; a card is made; the next export rewrites only the managed block
	env.mem.files.set(notePath, note + "我的想法：先讀 Lee。\n");
	ZB.pico.saveCard(env.collection, { p: "住院老人", i: "運動", o: "跌倒" });
	running = C.execute("pico-table", C.fromWindow(null, "toolbar"));
	root = await openedDialog(env, "zb-pico-table", 2);
	root.querySelector(".zb-cl-apply").click();
	await running;
	let again = env.mem.files.get(notePath);
	assert.match(again, /## 本題 PICO/);
	assert.match(again, /\npico_p: "住院老人"\n/);
	assert.match(again, /\| P？ I✓ O✓ \|/, "住院老人 shares one bigram of three with 65 歲以上住院病人 (not enough); 運動 and 跌倒 are contained");
	assert.match(again, /我的想法：先讀 Lee。\n$/);
	assert.equal((again.match(/%% zotero-bridge:start/g) || []).length, 1);
	// 取消 writes nothing
	let before = new Map(env.mem.files);
	running = C.execute("pico-table", C.fromWindow(null, "toolbar"));
	root = await openedDialog(env, "zb-pico-table", 3);
	root.querySelector(".zb-cl-cancel").click();
	assert.equal(JSON.stringify(await running), '{"cancelled":true}');
	assert.deepEqual([...env.mem.files.entries()], [...before.entries()]);
	assert.deepEqual(env.errors, []);
});

test("the PRISMA note carries 本題 PICO while the collection has a card and the feature is on", async () => {
	let env = await setup({ [P + "obsidian.vaultPath"]: VAULT, [P + "obsidian.folder"]: "Zotero" });
	let { ZB } = env;
	ZB.pico.saveCard(env.collection, { p: "住院老人 older inpatients", i: "運動 exercise", o: "跌倒 falls", question: "在住院老人中運動能減少跌倒嗎？" });
	let out = await ZB.screening.generateReport(env.collection);
	assert.ok(out && !out.errors.length, JSON.stringify(out && out.errors));
	let note = env.mem.files.get(path.join(VAULT, "Zotero", "Reviews", "跌倒預防.md"));
	assert.match(note, /\n## 本題 PICO\n\n\*\*研究問題\*\*：在住院老人中運動能減少跌倒嗎？\n/);
	assert.match(note, /\n## PRISMA 2020 計數\n/);
	assert.ok(note.indexOf("## 本題 PICO") < note.indexOf("## PRISMA 2020 計數"));
	ZB.features.setEnabled("pico", false);
	out = await ZB.screening.generateReport(env.collection);
	assert.ok(out && !out.errors.length);
	assert.doesNotMatch(env.mem.files.get(path.join(VAULT, "Zotero", "Reviews", "跌倒預防.md")), /本題 PICO/, "off: the card stays out of the PRISMA note");
	assert.deepEqual(env.errors, []);
});

test("the switch hides both commands; running them while off says so", async () => {
	let env = await setup({ [P + "feature.pico"]: false });
	let { ZB } = env;
	let C = ZB.commands;
	assert.equal(C.isVisible(C.get("pico-card")), false);
	assert.equal(C.isVisible(C.get("pico-table")), false);
	assert.equal(await ZB.pico.openCard(env.collection), null);
	assert.equal(await ZB.pico.exportTable([env.lee], { name: "x" }), null);
	assert.match(env.descriptions.join("\n"), /「PICO 問題卡與 PICO 表」目前關閉/);
	assert.equal(env.dialogs.length, 0);
	// Settings: the section follows the switch; its folder picker is wired
	let xhtml = fs.readFileSync(path.join(ROOT, "content", "preferences.xhtml"), "utf8");
	assert.match(xhtml, /<groupbox data-zb-section="pico" data-zb-feature="pico">/);
	assert.match(xhtml, /preference="extensions\.zotero-bridge\.pico\.folder"/);
	assert.match(fs.readFileSync(path.join(ROOT, "content", "preferences.js"), "utf8"), /async pickPicoFolder\(\)/);
	assert.deepEqual(env.errors, []);
});

test("GRADE window: suggested outcomes, the studies that measured one pre-ticked, hints, the live rating; 儲存並匯出 writes the note, CSV and HTML and copies the table", async () => {
	let env = await setup();
	let { ZB } = env;
	let C = ZB.commands;
	ZB.grade.runtime.now = () => new Date(2026, 9, 14, 9, 0);
	let notices = [];
	ZB.grade.runtime.notice = (info) => { notices.push(info); return "copy"; };
	ZB.grade.runtime.copy = (html, text) => env.copied.push({ html, text });
	assert.equal(C.isVisible(C.get("grade")), true, "on in 研究生引導");
	env.selection.collection = env.collection;
	let running = C.execute("grade", C.fromWindow(null, "toolbar"));
	let root = await openedDialog(env, "zb-grade");
	let doc = root.ownerDocument;
	assert.equal(doc.documentElement.getAttribute("title"), "GRADE 證據確定性");
	assert.ok(root.classList.contains("zb-classify") && root.classList.contains("zb-pico") && root.classList.contains("zb-grade"));
	assert.equal(root.querySelector(".zb-cl-title").textContent, "GRADE 證據確定性：跌倒預防");
	assert.match(root.textContent, /這個分類有 3 篇文獻/);
	assert.equal(root.querySelector(".zb-cl-apply").disabled, true, "nothing to export without an outcome");
	let chips = [...root.querySelectorAll("[data-zb-suggestions] button")].map(b => b.textContent);
	assert.deepEqual(chips, ["跌倒自我效能（1）", "跌倒發生率（1）"], "from the AI note's outcomes (ties by stroke count)");
	[...root.querySelectorAll("[data-zb-suggestions] button")].find(b => b.textContent.startsWith("跌倒發生率")).click();
	let sec = root.querySelector("[data-zb-outcome]");
	assert.ok(sec, "the outcome appears");
	let id = sec.getAttribute("data-zb-outcome");
	let ticked = [...sec.querySelectorAll("[data-zb-study]")].filter(b => b.checked).map(b => b.value);
	assert.deepEqual(ticked, [env.lee.key], "only the paper whose AI note measured it");
	let rating = () => sec.querySelector("[data-zb-rating]").textContent;
	assert.equal(rating(), "尚未評升降級（起始：高）");
	assert.equal(root.querySelector(".zb-cl-summary").textContent, "1 個結果指標，還有 1 個沒評升降級；也可以先存，之後再改。", "never 都評好了 for an untouched outcome");
	assert.equal(root.querySelector(".zb-gr-save").disabled, false, "saving is not blocked");
	assert.match(sec.querySelector("[data-zb-checks]").textContent, /確定都不降級，也寫一句理由/);
	type(doc.getElementById(`zb-gr-${id}-rob-reason`), "看過了，沒有問題");
	assert.equal(rating(), "⊕⊕⊕⊕ 高（從「高」開始（隨機對照試驗），沒有升降級）");
	assert.equal(root.querySelector(".zb-cl-summary").textContent, "1 個結果指標都評好了。");
	type(doc.getElementById(`zb-gr-${id}-rob-reason`), "");
	assert.match(sec.querySelector('[data-zb-hint="imprecision"]').textContent, /^提示：總樣本數約 120 人，少於 GRADE 的經驗法則/);
	assert.match(sec.querySelector('[data-zb-hint="rob"]').textContent, /1／1 篇有評讀結果/);
	assert.match(sec.querySelector('[data-zb-hint="inconsistency"]').textContent, /只有 1 篇研究/);
	assert.equal(sec.querySelector(".zb-gr-upgrades").hidden, true, "rating up only for observational evidence");
	// Rate down for imprecision: the rating follows, a reason is asked for
	let imp = doc.getElementById(`zb-gr-${id}-imprecision`);
	imp.value = "1";
	imp.dispatchEvent(new doc.defaultView.Event("change"));
	assert.equal(rating(), "⊕⊕⊕◯ 中（從「高」開始（隨機對照試驗）；不精確性 −1）");
	let checks = () => [...sec.querySelectorAll("[data-zb-checks] li")].map(li => li.textContent);
	assert.ok(checks().includes("不精確性降級了，寫一句理由（會成為表下的註腳）。"), JSON.stringify(checks()));
	type(doc.getElementById(`zb-gr-${id}-imprecision-reason`), "只有 1 篇、120 人");
	type(doc.getElementById(`zb-gr-${id}-effect`), "RR 0.70（95% CI 0.55–0.89）");
	assert.deepEqual(checks(), []);
	assert.equal(root.querySelector(".zb-cl-summary").textContent, "1 個結果指標都評好了。");
	// Observational start shows rating up
	let design = doc.getElementById(`zb-gr-${id}-design`);
	design.value = "obs";
	design.dispatchEvent(new doc.defaultView.Event("change"));
	assert.equal(sec.querySelector(".zb-gr-upgrades").hidden, false);
	assert.match(rating(), /^⊕◯◯◯ 極低/);
	design.value = "rct";
	design.dispatchEvent(new doc.defaultView.Event("change"));
	assert.deepEqual([...root.querySelectorAll("[data-zb-suggestions] button")].map(b => b.textContent), ["跌倒自我效能（1）"], "the added one leaves the suggestions");
	root.querySelector(".zb-cl-apply").click();
	let result = await running;
	assert.equal(result.action, "copy");
	assert.equal(result.saved.outcomes.length, 1);
	let stored = JSON.parse(env.prefStore[P + "grade.tables"]);
	assert.deepEqual(Object.keys(stored), [CARD_KEY], "kept per collection, like the PICO card");
	assert.equal(stored[CARD_KEY].outcomes[0].domains.imprecision.level, 1);
	assert.equal(stored[CARD_KEY].outcomes[0].updatedAt, undefined);
	let base = path.join(DOWNLOADS, "跌倒預防 GRADE 證據摘要");
	let note = env.mem.files.get(base + ".md");
	assert.match(note, /^---\ntitle: "跌倒預防：GRADE 證據摘要"\ntype: "grade"\n/);
	assert.match(note, /\| 跌倒發生率 \| 關鍵 \| 1 篇（1 RCT） \| 120 \| RR 0\.70（95% CI 0\.55–0\.89） \| ⊕⊕⊕◯ 中 a \|/);
	assert.match(note, /a\. 跌倒發生率：不精確性降 1 級。只有 1 篇、120 人/);
	assert.match(note, /## 納入研究的評讀/);
	assert.ok(env.mem.files.get(base + ".csv").startsWith("\ufeff結果指標,"));
	assert.match(env.mem.files.get(base + ".html"), /<h2>證據摘要表（Summary of Findings）<\/h2>/);
	assert.match(notices[0].text, /^已把 1 個結果指標的 GRADE 評等整理成證據摘要表，寫到：\n\/home\/student\/Downloads/);
	assert.match(env.copied.at(-1).html, /<td>⊕⊕⊕◯ 中 a<\/td>/);
	assert.match(env.copied.at(-1).text, /^結果指標\t重要性/);
	assert.ok(env.dialogs[0].closed);

	// Reopened: the saved outcome is there; 儲存 alone keeps changes without files; Esc changes nothing
	running = C.execute("grade", C.fromWindow(null, "toolbar"));
	root = await openedDialog(env, "zb-grade", 2);
	doc = root.ownerDocument;
	sec = root.querySelector("[data-zb-outcome]");
	assert.equal(doc.getElementById(`zb-gr-${id}-effect`).value, "RR 0.70（95% CI 0.55–0.89）");
	let imp2 = doc.getElementById(`zb-gr-${id}-imprecision`);
	assert.equal(imp2.value, "1");
	let importance = doc.getElementById(`zb-gr-${id}-importance`);
	importance.value = "important";
	importance.dispatchEvent(new doc.defaultView.Event("change"));
	root.querySelector(".zb-gr-save").click();
	result = await running;
	assert.equal(result.result, undefined, "儲存 writes no files");
	assert.equal(JSON.parse(env.prefStore[P + "grade.tables"])[CARD_KEY].outcomes[0].importance, "important");
	assert.match(env.descriptions.at(-1), /已儲存「跌倒預防」的 GRADE 評等/);
	running = C.execute("grade", C.fromWindow(null, "toolbar"));
	root = await openedDialog(env, "zb-grade", 3);
	root.querySelector(".zb-gr-remove").click();
	assert.equal(root.querySelector("[data-zb-outcome]"), null);
	root.dispatchEvent(new root.ownerDocument.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
	assert.equal(JSON.stringify(await running), '{"cancelled":true}');
	assert.equal(JSON.parse(env.prefStore[P + "grade.tables"])[CARD_KEY].outcomes.length, 1, "Esc changed nothing");
	assert.deepEqual(env.errors, []);
});

test("GRADE into the vault: the Reviews folder; switched off it says so", async () => {
	let env = await setup({ [P + "obsidian.vaultPath"]: VAULT, [P + "obsidian.layout"]: "board" });
	let { ZB } = env;
	ZB.grade.runtime.notice = () => "close";
	let out = await ZB.grade.open(env.collection, {
		dialog: async (info) => {
			assert.equal(info.scopeName, "跌倒預防");
			assert.equal(info.studies.length, 3);
			assert.equal(info.studies.find(s => s.key === env.lee.key).design, "RCT");
			let o = ZB.grade.newOutcome("跌倒發生率", info.studies);
			return { table: { outcomes: [o] }, exportNow: true };
		},
	});
	assert.equal(out.action, "close");
	let note = env.mem.files.get(path.join(VAULT, "Reviews", "跌倒預防 GRADE 證據摘要.md"));
	assert.ok(note, [...env.mem.files.keys()].join("\n"));
	assert.match(note, /CSV：`Reviews\/跌倒預防 GRADE 證據摘要\.csv`/);
	// The 看板 layout: one card per outcome, the tables folded, the snippet's classes
	assert.match(note, /\ncssclasses:\n {2}- "zotmax-note"\n {2}- "zm-review"\n/);
	assert.match(note, /> \[!zm-board\] 證據確定性\n(?:>.*\n)*> > \[!zm-kpi\] 跌倒發生率\n> > \*\*尚未評升降級（起始：高）\*\*/);
	assert.match(note, /> \[!zm-ref\]- 證據摘要表（Summary of Findings，可複製到報告）\n/);
	ZB.features.setEnabled("grade", false);
	assert.equal(ZB.commands.isVisible(ZB.commands.get("grade")), false);
	assert.equal(await ZB.grade.open(env.collection), null);
	assert.match(env.descriptions.join("\n"), /「GRADE 證據確定性」目前關閉/);
	assert.deepEqual(env.errors, []);
});

// ---------- 1.5.2: closing with unsaved changes ----------

const ASK = { text: "這次改的內容還沒儲存。要儲存嗎？", buttons: ["儲存", "繼續編輯", "不儲存"] };

function escape(root, init = {}) {
	root.dispatchEvent(new root.ownerDocument.defaultView.KeyboardEvent("keydown", Object.assign({ key: "Escape", bubbles: true, cancelable: true }, init)));
}

/** The window's own X: true when the window may close by itself. */
function pressX(win) {
	return win.dispatchEvent(new win.Event("close", { cancelable: true }));
}

const CLOSERS = {
	grade: {
		id: "zb-grade", title: "GRADE 證據確定性", pref: P + "grade.tables",
		open: env => env.ZB.grade.open(env.collection),
		edit: (doc, value) => type(doc.getElementById("zb-gr-question"), value),
		stored: entry => entry.question,
	},
	pico: {
		id: "zb-pico-card", title: "PICO 問題卡", pref: P + "pico.cards",
		open: env => env.ZB.pico.openCard(env.collection),
		edit: (doc, value) => type(doc.getElementById("zb-pc-p"), value),
		stored: entry => entry.p,
	},
};

for (let [name, W] of Object.entries(CLOSERS)) {
	test(`${name} window: unchanged, Esc, 取消 and the X close at once; with changes each asks 儲存／繼續編輯／不儲存`, async () => {
		let env = await setup();
		let count = 0;
		let stored = () => (env.prefStore[W.pref] ? W.stored(JSON.parse(env.prefStore[W.pref])[CARD_KEY]) : undefined);
		let begin = async () => {
			let running = W.open(env);
			let root = await openedDialog(env, W.id, ++count);
			return { running, root, doc: root.ownerDocument, win: env.dialogs[count - 1] };
		};
		let ways = {
			esc: w => escape(w.root),
			cancel: w => w.root.querySelector(".zb-cl-cancel").click(),
			x: w => pressX(w.win),
		};
		for (let [way, close] of Object.entries(ways)) {
			let w = await begin();
			close(w);
			assert.equal(JSON.stringify(await w.running), '{"cancelled":true}', way);
			assert.ok(w.win.closed);
			assert.equal(env.confirms.length, 0, `${way}: nothing changed, nothing asked`);

			w = await begin();
			W.edit(w.doc, "x");
			W.edit(w.doc, stored() || "");
			close(w);
			await w.running;
			assert.equal(env.confirms.length, 0, `${way}: typed and taken back is not a change`);

			w = await begin();
			let before = stored();
			W.edit(w.doc, `改過 ${way}`);
			env.answer = 1;
			close(w);
			assert.deepEqual(env.confirms.pop(), Object.assign({ title: W.title }, ASK));
			assert.equal(w.win.closed, false, `${way}: 繼續編輯 keeps the window`);
			assert.equal(w.root.querySelector(".zb-cl-cancel").disabled, false);
			env.answer = 2;
			close(w);
			assert.equal(JSON.stringify(await w.running), '{"cancelled":true}');
			assert.equal(stored(), before, `${way}: 不儲存`);

			w = await begin();
			W.edit(w.doc, `改過 ${way}`);
			env.answer = 0;
			close(w);
			assert.ok((await w.running).saved);
			assert.equal(stored(), `改過 ${way}`, `${way}: 儲存`);
			assert.ok(w.win.closed);
			env.confirms.length = 0;
		}
		assert.deepEqual(env.errors, []);
	});

	test(`${name} window: the X is held back while the user keeps editing; an Esc of the input method is left alone; a window that goes away keeps its changes without a question`, async () => {
		let env = await setup();
		let running = W.open(env);
		let root = await openedDialog(env, W.id);
		let win = env.dialogs[0];
		W.edit(root.ownerDocument, "護理師");
		escape(root, { isComposing: true });
		escape(root, { keyCode: 229 });
		assert.equal(env.confirms.length, 0);
		env.answer = 1;
		assert.equal(pressX(win), false, "the close is cancelled");
		assert.equal(env.confirms.length, 1);
		let shown = env.descriptions.length;
		win.dispatchEvent(new win.Event("unload"));
		assert.ok((await running).saved);
		assert.equal(W.stored(JSON.parse(env.prefStore[W.pref])[CARD_KEY]), "護理師");
		assert.equal(env.confirms.length, 1, "no question while Zotero quits");
		assert.equal(env.descriptions.length, shown, "and no message window");

		running = W.open(env);
		await openedDialog(env, W.id, 2);
		let prefBefore = env.prefStore[W.pref];
		env.dialogs[1].dispatchEvent(new env.dialogs[1].Event("unload"));
		assert.equal(JSON.stringify(await running), '{"cancelled":true}');
		assert.equal(env.prefStore[W.pref], prefBefore, "unchanged: nothing is written");
		assert.deepEqual(env.errors, []);
	});
}

test("PICO card: a second command while the window is open goes back to it instead of loading over the edits", async () => {
	let env = await setup();
	let running = env.ZB.pico.openCard(env.collection);
	let root = await openedDialog(env, "zb-pico-card");
	let focused = 0;
	env.dialogs[0].focus = () => { focused++; };
	type(root.ownerDocument.getElementById("zb-pc-p"), "住院病人");
	assert.equal(await env.ZB.pico.openCard(env.collection), null);
	assert.deepEqual([env.dialogs.length, focused], [1, 1]);
	assert.match(env.descriptions.at(-1), /上一張問題卡還開著/);
	root.querySelector(".zb-cl-apply").click();
	assert.equal((await running).saved.p, "住院病人");
	running = env.ZB.pico.openCard(env.collection);
	root = await openedDialog(env, "zb-pico-card", 2);
	root.querySelector(".zb-pc-delete").click();
	assert.equal(JSON.stringify(await running), '{"deleted":true}');
	assert.equal(env.confirms.length, 0);
	assert.deepEqual(env.errors, []);
});

// ---------- 0.41.0: PICO 檢索詞表 (vocab.js) ----------

const VOCAB_CARD = { type: "treatment", p: "65 歲以上住院病人 older inpatients", i: "護理師主導運動 nurse-led exercise", o: "跌倒發生率 falls", question: "Q?" };
const FALLS_MESH = { uid: "68000058", ui: "D000058", heading: "Accidental Falls", scopeNote: "Falls due to slipping or tripping which may result in injury.", entryTerms: ["Falls, Accidental", "Falls", "Slip and Fall"] };

/** The card window opened on the collection, with 查 MeSH and Entry Terms stubbed (search-links.js, NCBI). */
async function openVocab(env, count = 1) {
	let { ZB } = env;
	env.meshCalls = env.meshCalls || [];
	env.entryCalls = env.entryCalls || [];
	ZB.searchLinks.suggestMesh = async (q) => {
		env.meshCalls.push(q);
		return { blocks: [{ concept: "falls", headings: [FALLS_MESH] }], query: "", requests: [] };
	};
	ZB.searchLinks.meshEntryTerms = async (uid) => {
		env.entryCalls.push(uid);
		return FALLS_MESH.entryTerms;
	};
	env.selection.collection = env.collection;
	let running = ZB.commands.execute("pico-card", ZB.commands.fromWindow(null, "toolbar"));
	let root = await openedDialog(env, "zb-pico-card", count);
	return { running, root, doc: root.ownerDocument };
}

const vocabBlock = (root, key) => root.querySelector(`.zb-vc-element[data-zb-vocab="${key}"]`);
const chips = (block, kind) => [...block.querySelectorAll(`.zb-vc-row[data-zb-kind="${kind}"] .zb-vc-chip`)];
const chip = (block, kind, text) => chips(block, kind).find(li => li.querySelector("label").textContent === text);
const vocabQuery = (root, name) => root.querySelector(`[data-zb-vocab-query="${name}"] .zb-pc-query`).textContent;

function addWord(block, kind, text) {
	let input = block.querySelector(`.zb-vc-row[data-zb-kind="${kind}"] input[data-zb-add]`);
	input.value = text;
	input.dispatchEvent(new input.ownerDocument.defaultView.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
}

async function until(fn, what) {
	for (let i = 0; i < 200; i++) {
		if (fn()) return;
		await new Promise(r => setTimeout(r, 5));
	}
	throw new Error(`never happened: ${what}`);
}

// I's banned words: 「翻譯」 only in 「ZotMax 不翻譯」, never 「自動加入」
function assertCleanText(text) {
	assert.doesNotMatch(String(text).replace(/ZotMax 不翻譯/g, ""), /翻譯/);
	assert.doesNotMatch(String(text), /自動加入|查完了|已完整|足夠|合格|紅燈|綠燈/);
}

test("檢索詞表: between 聚焦檢查 and the database search; the card's words ticked; a tick changes the strings; 查 MeSH adds headings unticked; Entry Terms; CINAHL 未核對; 儲存 keeps it; the 6S layers unchanged", async () => {
	let env = await setup();
	let { ZB } = env;
	ZB.pico.saveCard(env.collection, VOCAB_CARD);
	let { running, root, doc } = await openVocab(env);
	let section = root.querySelector(".zb-vc");
	assert.ok(section, "the option is on by default");
	assert.equal(section.querySelector("h2").textContent, "檢索詞表");
	assert.equal(section.getAttribute("aria-labelledby"), section.querySelector("h2").id);
	assert.ok(section.previousElementSibling.querySelector("#zb-pc-check-h"), "after 聚焦檢查");
	assert.ok(section.nextElementSibling.querySelector("#zb-pc-search-h"), "before 帶到資料庫搜尋：先上層");
	assert.match(section.querySelector(".zb-vc-lead").textContent, /ZotMax 不翻譯，也不從 MeSH 猜 CINAHL 主題詞。$/);
	assert.equal(section.querySelector(".zb-vc-usage").textContent, "還沒有存下的檢索式（檢索日誌、主題搜尋機器人或 PubMed 追蹤），先拿問題卡的檢索式對照。");
	assert.deepEqual([...section.querySelectorAll(".zb-vc-element > summary")].map(s => s.textContent),
		["P 族群：65 歲以上住院病人 older inpatients", "I 介入：護理師主導運動 nurse-led exercise", "O 結果：跌倒發生率 falls"]);
	assert.ok([...section.querySelectorAll(".zb-vc-element")].every(d => d.open), "open by default");
	let P_ = vocabBlock(root, "p");
	let O = vocabBlock(root, "o");
	let zh = chip(P_, "zh", "65 歲以上住院病人");
	assert.equal(zh.querySelector("input").checked, true);
	assert.equal(zh.querySelector(".zb-vc-src").textContent, "問題卡");
	assert.equal(zh.querySelector(".zb-vc-mark").textContent, "已在檢索式", "against the card's own string");
	assert.equal(zh.querySelector(".zb-vc-naer").textContent, "樂詞網");
	assert.equal(chip(P_, "en", "older inpatients").querySelector(".zb-vc-naer"), null, "樂詞網 only for Chinese words");
	let layersBefore = root.querySelector('[data-zb-query="en"]').textContent;
	assert.equal(vocabQuery(root, "pubmed"), '("older inpatients"[tiab]) AND ("nurse-led exercise"[tiab]) AND (falls[tiab])');
	assert.equal(vocabQuery(root, "zh"), '(65 歲以上住院病人 OR "older inpatients") AND (護理師主導運動 OR "nurse-led exercise") AND (跌倒發生率 OR "falls")');
	// A word of the user's own (Enter adds it), then a tick off: the PubMed string follows
	addWord(O, "en", "fall*");
	let mine = chip(O, "en", "fall*");
	assert.equal(mine.querySelector(".zb-vc-src").textContent, "我加的");
	assert.equal(mine.querySelector(".zb-vc-mark").textContent, "還沒用到");
	assert.equal(vocabQuery(root, "pubmed"), '("older inpatients"[tiab]) AND ("nurse-led exercise"[tiab]) AND (falls[tiab] OR fall*[tiab])');
	chip(O, "en", "falls").querySelector("input").click();
	assert.equal(vocabQuery(root, "pubmed"), '("older inpatients"[tiab]) AND ("nurse-led exercise"[tiab]) AND (fall*[tiab])');
	chip(O, "en", "falls").querySelector("input").click();
	// 查 MeSH: the ticked English words of O go to NCBI; the heading comes back unticked, the string is unchanged
	let lookup = O.querySelector(".zb-vc-mesh-lookup");
	assert.equal(lookup.textContent, "查 MeSH（連到 NCBI）");
	lookup.click();
	assert.equal(O.querySelector(".zb-vc-mesh-status").textContent, "查詢 MeSH 中…");
	await until(() => O.querySelector(".zb-vc-heading"), "the heading");
	assert.deepEqual(env.meshCalls, ["falls, fall*"]);
	let heading = O.querySelector(".zb-vc-heading");
	assert.equal(heading.querySelector("label").textContent, "Accidental Falls [Mesh]");
	assert.equal(heading.querySelector("input").checked, false, "suggested, not ticked");
	assert.match(heading.querySelector(".zb-vc-scope").textContent, /^Falls due to slipping/);
	assert.match(O.querySelector(".zb-vc-mesh-status").textContent, /^找到 1 個 MeSH 主題詞（還沒勾選）/);
	assert.equal(vocabQuery(root, "pubmed"), '("older inpatients"[tiab]) AND ("nurse-led exercise"[tiab]) AND (falls[tiab] OR fall*[tiab])');
	heading.querySelector("input").click();
	assert.equal(vocabQuery(root, "pubmed"), '("older inpatients"[tiab]) AND ("nurse-led exercise"[tiab]) AND ("Accidental Falls"[Mesh] OR falls[tiab] OR fall*[tiab])');
	// Entry Terms: folded; the list came with 查 MeSH, so opening asks NCBI nothing
	let entry = heading.querySelector(".zb-vc-entry");
	assert.equal(entry.open, false);
	assert.equal(entry.querySelector("summary").textContent, "Entry Terms（已勾 0／共 3）");
	entry.open = true;
	await new Promise(r => setTimeout(r, 20));
	assert.deepEqual(env.entryCalls, []);
	let slip = [...entry.querySelectorAll("li")].find(li => li.textContent === "Slip and Fall");
	assert.equal(slip.querySelector("input").checked, false);
	slip.querySelector("input").click();
	assert.equal(entry.querySelector("summary").textContent, "Entry Terms（已勾 1／共 3）");
	assert.match(vocabQuery(root, "pubmed"), /OR "Slip and Fall"\[tiab\]\)$/);
	// CINAHL: typed by the user, 未核對 until checked; never derived from the MeSH heading
	assert.equal(vocabQuery(root, "cinahl"), '(TI ("older inpatients") OR AB ("older inpatients")) AND (TI ("nurse-led exercise") OR AB ("nurse-led exercise")) AND (TI (falls OR fall* OR "Slip and Fall") OR AB (falls OR fall* OR "Slip and Fall"))');
	addWord(O, "cinahl", "Accidental Falls");
	let ci = O.querySelector('[data-zb-cinahl="Accidental Falls"]');
	assert.equal(ci.querySelector(".zb-vc-unchecked").textContent, "未核對");
	assert.equal(ci.querySelector(".zb-vc-verified + label").textContent, "已在 CINAHL Headings 核對");
	assert.match(vocabQuery(root, "cinahl"), /AND \(MH "Accidental Falls\+" OR TI \(falls/);
	assert.equal(root.querySelector(".zb-vc-unverified").textContent, "有 1 個 CINAHL 主題詞還沒核對：Accidental Falls");
	// The buttons: copy, PubMed, 華藝 (opens its start page and copies), 樂詞網
	root.querySelector('[data-zb-vocab-query="pubmed"] .zb-vc-copy').click();
	assert.equal(env.copied.pop().text, vocabQuery(root, "pubmed"));
	root.querySelector('[data-zb-open="pubmed"]').click();
	assert.equal(env.launched.pop(), "https://pubmed.ncbi.nlm.nih.gov/?term=" + ZB.searchLinks.encodeQuery(vocabQuery(root, "pubmed")));
	root.querySelector('[data-zb-open="airiti"]').click();
	assert.equal(env.launched.pop(), "https://www.airitilibrary.com/");
	assert.equal(env.copied.pop().text, vocabQuery(root, "zh"));
	assert.equal(root.querySelector('[data-zb-open="ndltd"]').textContent, "開啟臺灣博碩士論文（複製檢索式）");
	assert.match(root.querySelector('[data-zb-vocab-query="zh"]').textContent, /華藝和臺灣博碩士論文的欄位與布林語法和 PubMed 不同/);
	zh.querySelector(".zb-vc-naer").click();
	assert.equal(env.launched.pop(), "https://terms.naer.edu.tw/search/?query_term=65%20%E6%AD%B2%E4%BB%A5%E4%B8%8A%E4%BD%8F%E9%99%A2%E7%97%85%E4%BA%BA&query_field=title&query_op=and");
	// 方法章關鍵字表: Word (HTML + text) and Markdown
	env.copied.length = 0;
	root.querySelector(".zb-vc-table-word").click();
	assert.match(env.copied[0].html, /<td>O 結果<\/td><td>跌倒發生率<\/td><td>falls、fall\*、Slip and Fall<\/td><td>Accidental Falls<\/td><td>Accidental Falls（未核對）<\/td>/);
	assert.match(env.copied[0].text, /^要素\t中文關鍵字/);
	root.querySelector(".zb-vc-table-md").click();
	assert.match(env.copied[1].text, /^## 檢索詞表（方法章用）\n/);
	// A P/I/O edit: the card's words follow once the field is left
	let o = doc.getElementById("zb-pc-o");
	type(o, "跌倒傷害 fall injury");
	o.dispatchEvent(new doc.defaultView.Event("change", { bubbles: true }));
	assert.deepEqual(chips(O, "zh").map(li => li.querySelector("label").textContent), ["跌倒傷害"]);
	assert.deepEqual(chips(O, "en").map(li => li.querySelector("label").textContent), ["fall*", "fall injury"], "the user's own word stays");
	assert.equal(O.querySelector("summary").textContent, "O 結果：跌倒傷害 fall injury");
	// The 6S layers still use the card's fields
	type(o, "跌倒發生率 falls");
	o.dispatchEvent(new doc.defaultView.Event("change", { bubbles: true }));
	assert.equal(root.querySelector('[data-zb-query="en"]').textContent, layersBefore, "the 檢索詞表 does not feed the layers");
	assertCleanText(section.textContent);
	root.querySelector(".zb-cl-apply").click();
	let saved = (await running).saved;
	let stored = JSON.parse(env.prefStore[P + "pico.cards"])[CARD_KEY];
	assert.deepEqual(stored.vocab, JSON.parse(JSON.stringify(saved.vocab)));
	assert.deepEqual(stored.vocab.o.mesh, [{ heading: "Accidental Falls", ui: "D000058", uid: "68000058", on: true, entryCount: 3, entry: [{ t: "Slip and Fall", src: "entry", on: true }] }]);
	assert.deepEqual(stored.vocab.o.cinahl, [{ t: "Accidental Falls", on: true, verified: false }]);
	assert.deepEqual(stored.vocab.o.en.map(t => [t.t, t.src, t.on]), [["fall*", "mine", true], ["falls", "card", true]]);
	assert.equal(stored.vocab.updatedAt, new Date(2026, 9, 13, 9, 0).toISOString());
	assert.deepEqual(Object.keys(stored).slice(0, 11), ["type", "mode", "p", "i", "c", "o", "t", "setting", "question", "notes", "updatedAt"]);
	assert.deepEqual(env.errors, []);
});

test("檢索詞表: a stored heading fetches its Entry Terms once on first open; the saved queries mark the words; off switches and options", async () => {
	let env = await setup();
	let { ZB } = env;
	let vocab = { o: { zh: [{ t: "跌倒發生率", src: "card", on: true }], en: [{ t: "falls", src: "card", on: true }],
		mesh: [{ heading: "Accidental Falls", ui: "D000058", uid: "68000058", on: true, entryCount: 3, entry: [{ t: "Slip and Fall", src: "entry", on: true }] }], cinahl: [] } };
	ZB.pico.saveCard(env.collection, Object.assign({}, VOCAB_CARD, { vocab }));
	// 檢索驗證 (search-validation.js) gives the saved queries the marks compare with
	ZB.searchValidation = Object.assign({}, ZB.searchValidation, {
		savedQueries: async c => (c === env.collection ? [{ id: "bot", kind: "bot", label: "主題搜尋機器人的檢索式", query: '"Accidental Falls"[Mesh] AND exercise[tiab]', database: "PubMed", date: "" }] : []),
	});
	let { running, root } = await openVocab(env);
	assert.equal(root.querySelector(".zb-vc-usage").textContent, "「已在檢索式」對照的是：主題搜尋機器人的檢索式");
	let O = vocabBlock(root, "o");
	assert.equal(chip(O, "en", "falls").querySelector(".zb-vc-mark").textContent, "已在檢索式", "inside 「Accidental Falls」");
	assert.equal(chip(vocabBlock(root, "p"), "en", "older inpatients").querySelector(".zb-vc-mark").textContent, "還沒用到");
	assert.equal(O.querySelector(".zb-vc-heading .zb-vc-mark").textContent, "已在檢索式");
	assert.equal(O.querySelector(".zb-vc-heading input").checked, true, "the stored tick");
	let entry = O.querySelector(".zb-vc-entry");
	assert.equal(entry.querySelector("summary").textContent, "Entry Terms（已勾 1／共 3）");
	assert.deepEqual([...entry.querySelectorAll("li label")].map(l => l.textContent), ["Slip and Fall"], "only the ticked one is stored");
	entry.open = true;
	entry.dispatchEvent(new root.ownerDocument.defaultView.Event("toggle"));
	await until(() => entry.querySelectorAll("li").length === 3, "the full list");
	assert.deepEqual(env.entryCalls, ["68000058"]);
	assert.deepEqual([...entry.querySelectorAll("li")].map(li => [li.textContent, li.querySelector("input").checked]), [["Slip and Fall", true], ["Falls, Accidental", false], ["Falls", false]]);
	entry.open = false;
	entry.open = true;
	entry.dispatchEvent(new root.ownerDocument.defaultView.Event("toggle"));
	await new Promise(r => setTimeout(r, 20));
	assert.deepEqual(env.entryCalls, ["68000058"], "asked once");
	assert.equal(env.meshCalls.length, 0);
	root.querySelector(".zb-cl-cancel").click();
	await running;
	assert.deepEqual(env.errors, []);

	// 醫學資料庫搜尋連結 off: no 查 MeSH, no database buttons; the table still works offline
	let off = await setup({ [P + "feature.searchLinks"]: false });
	off.ZB.pico.saveCard(off.collection, VOCAB_CARD);
	let o2 = await openVocab(off);
	let block = vocabBlock(o2.root, "o");
	assert.equal(block.querySelector(".zb-vc-mesh-lookup"), null);
	assert.equal(block.querySelector(".zb-vc-mesh-off").textContent, "要查 MeSH，請在 設定 → 功能 打開「醫學資料庫搜尋連結」。");
	assert.ok([...o2.root.querySelectorAll(".zb-vc-open")].every(b => b.hidden));
	assert.equal(vocabQuery(o2.root, "pubmed"), '("older inpatients"[tiab]) AND ("nurse-led exercise"[tiab]) AND (falls[tiab])');
	o2.root.querySelector(".zb-cl-cancel").click();
	await o2.running;
	assert.deepEqual(off.meshCalls, []);
	assert.deepEqual(off.errors, []);
	// …and a stored heading's Entry Terms say why they can't be fetched instead of staying silent
	let offStored = await setup({ [P + "feature.searchLinks"]: false });
	offStored.ZB.pico.saveCard(offStored.collection, Object.assign({}, VOCAB_CARD, { vocab }));
	let o4 = await openVocab(offStored);
	let entryOff = vocabBlock(o4.root, "o").querySelector(".zb-vc-entry");
	entryOff.open = true;
	entryOff.dispatchEvent(new o4.root.ownerDocument.defaultView.Event("toggle"));
	assert.equal(entryOff.querySelector("p[role=status]").textContent, "要看完整的 Entry Terms，請在 設定 → 功能 打開「醫學資料庫搜尋連結」。");
	assert.deepEqual(offStored.entryCalls, []);
	o4.root.querySelector(".zb-cl-cancel").click();
	await o4.running;

	// A new card: words typed into a field and saved without leaving it still reach the stored 檢索詞表
	let fresh = await setup();
	let o5 = await openVocab(fresh);
	type(o5.doc.getElementById("zb-pc-p"), "長者 older adults");
	o5.root.querySelector(".zb-cl-apply").click();
	await o5.running;
	let saved = JSON.parse(fresh.prefStore[P + "pico.cards"])[CARD_KEY];
	assert.deepEqual(saved.vocab.p.zh.map(t => [t.t, t.src, t.on]), [["長者", "card", true]]);
	assert.deepEqual(saved.vocab.p.en.map(t => t.t), ["older adults"]);
	assert.deepEqual(fresh.errors, []);

	// The option off: no 檢索詞表, and 儲存 keeps the stored one as it was
	let noVocab = await setup({ [P + "pico.vocab"]: false });
	noVocab.ZB.pico.saveCard(noVocab.collection, Object.assign({}, VOCAB_CARD, { vocab }));
	let before = JSON.parse(noVocab.prefStore[P + "pico.cards"])[CARD_KEY].vocab;
	let o3 = await openVocab(noVocab);
	assert.equal(o3.root.querySelector(".zb-vc"), null);
	type(o3.doc.getElementById("zb-pc-question"), "改過的問題？");
	o3.root.querySelector(".zb-cl-apply").click();
	await o3.running;
	let after = JSON.parse(noVocab.prefStore[P + "pico.cards"])[CARD_KEY];
	assert.equal(after.question, "改過的問題？");
	assert.deepEqual(after.vocab, before);
	assert.deepEqual(noVocab.errors, []);
});

test("檢索詞表: only looking at a heading's Entry Terms is not a change; unticking the heading is", async () => {
	let env = await setup();
	env.ZB.pico.saveCard(env.collection, Object.assign({}, VOCAB_CARD, { vocab: { o: { zh: [], en: [], cinahl: [],
		mesh: [{ heading: "Accidental Falls", ui: "D000058", uid: "68000058", on: true, entryCount: 1, entry: [] }] } } }));
	let { running, root } = await openVocab(env);
	let entry = vocabBlock(root, "o").querySelector(".zb-vc-entry");
	entry.open = true;
	entry.dispatchEvent(new root.ownerDocument.defaultView.Event("toggle"));
	await until(() => entry.querySelectorAll("li").length === 3, "the full list");
	escape(root);
	assert.equal(JSON.stringify(await running), '{"cancelled":true}');
	assert.equal(env.confirms.length, 0);

	let again = await openVocab(env, 2);
	let box = vocabBlock(again.root, "o").querySelector(".zb-vc-heading input");
	box.checked = false;
	box.dispatchEvent(new again.root.ownerDocument.defaultView.Event("change"));
	escape(again.root);
	await again.running;
	assert.equal(env.confirms.length, 1);
	assert.deepEqual(env.errors, []);
});

/** What the 研究主題精靈 does to a card: words and a topic, no field. */
function wizardWrites(env, key, words) {
	let { ZB } = env;
	let card = ZB.pico.cardFor(env.collection) || ZB.pico.emptyCard();
	card.vocab = words.reduce((v, w) => ZB.vocab.withTerm(v, key, "en", w, "ai"), card.vocab);
	card.topic = { text: "跌倒預防", at: "2026-12-01" };
	return ZB.pico.saveCard(env.collection, card);
}

const enWords = (card, key) => card.vocab[key].en.filter(t => t.on).map(t => t.t);

test("PICO card of the 研究主題精靈 (words and a topic, no field): can be saved, and closing it with changes asks", async () => {
	let env = await setup();
	wizardWrites(env, "o", ["falls"]);
	let { running, root } = await openVocab(env);
	assert.equal(root.querySelector(".zb-cl-apply").disabled, false);
	pressX(env.dialogs[0]);
	await running;
	assert.equal(env.confirms.length, 0, "unchanged: no question");

	({ running, root } = await openVocab(env, 2));
	addWord(vocabBlock(root, "o"), "en", "slip*");
	addWord(vocabBlock(root, "p"), "en", "inpatients");
	env.answer = 0;
	pressX(env.dialogs[1]);
	let { saved } = await running;
	assert.deepEqual(env.confirms.pop(), Object.assign({ title: "PICO 問題卡" }, ASK));
	assert.deepEqual([[...enWords(saved, "o")], [...enWords(saved, "p")], saved.topic.text], [["falls", "slip*"], ["inpatients"], "跌倒預防"]);
	assert.deepEqual(env.errors, []);
});

test("PICO card: every field of a stored card cleared asks 不儲存／繼續編輯, and the stored card stays; a new card left empty just closes", async () => {
	let env = await setup();
	let running = env.ZB.pico.openCard(env.collection);
	let root = await openedDialog(env, "zb-pico-card");
	assert.equal(root.querySelector(".zb-cl-summary").textContent, "還有 4 項要補；寫了內容就能儲存。");
	escape(root);
	await running;
	assert.equal(env.confirms.length, 0);

	env.ZB.pico.saveCard(env.collection, { p: "住院病人" });
	running = env.ZB.pico.openCard(env.collection);
	root = await openedDialog(env, "zb-pico-card", 2);
	type(root.ownerDocument.getElementById("zb-pc-p"), "");
	assert.equal(root.querySelector(".zb-cl-apply").disabled, true);
	env.answer = 1;
	escape(root);
	assert.deepEqual([...env.confirms.at(-1).buttons], ["不儲存", "繼續編輯"]);
	assert.match(env.confirms.at(-1).text, /空白的卡不能儲存/);
	assert.equal(env.dialogs[1].closed, false);
	env.answer = 0;
	escape(root);
	assert.equal(JSON.stringify(await running), '{"cancelled":true}');
	assert.equal(env.ZB.pico.cardFor(env.collection).p, "住院病人");
	assert.deepEqual(env.errors, []);
});

test("PICO card written by the 研究主題精靈 while its window is open: opening it again shows the new card; with edits, 儲存 keeps both", async () => {
	let env = await setup();
	let { ZB } = env;
	ZB.pico.saveCard(env.collection, VOCAB_CARD);
	// No edits: the same window, with the stored card
	let { running, root } = await openVocab(env);
	env.dialogs[0].focus = () => {};
	wizardWrites(env, "o", ["slip*"]);
	let shown = env.descriptions.length;
	assert.equal(await ZB.pico.openCard(env.collection), null);
	assert.equal(env.descriptions.length, shown, "nothing to say: the card is there");
	assert.equal(env.dialogs.length, 1);
	assert.match(root.querySelector('[data-zb="pico-topic"]').textContent, /跌倒預防/);
	assert.ok(chip(vocabBlock(root, "o"), "en", "slip*"));
	// Esc once, one close: the drawing before it no longer answers
	escape(root);
	assert.equal(JSON.stringify(await running), '{"cancelled":true}');
	assert.equal(env.confirms.length, 0);

	// Both changed: said so, and saving keeps the wizard's topic and words next to the edits
	ZB.pico.saveCard(env.collection, VOCAB_CARD);
	({ running, root } = await openVocab(env, 2));
	env.dialogs[1].focus = () => {};
	type(root.ownerDocument.getElementById("zb-pc-setting"), "區域醫院");
	addWord(vocabBlock(root, "o"), "en", "fall rate");
	wizardWrites(env, "o", ["slip*"]);
	assert.equal(await ZB.pico.openCard(env.collection), null);
	assert.match(env.descriptions.at(-1), /你改的還沒儲存。按「儲存」時，研究主題精靈剛寫進去的主題和詞也會留著。/);
	root.querySelector(".zb-cl-apply").click();
	let { saved } = await running;
	assert.deepEqual([saved.setting, saved.topic.text, [...enWords(saved, "o")]], ["區域醫院", "跌倒預防", ["falls", "fall rate", "slip*"]]);

	// Also without opening it again
	ZB.pico.saveCard(env.collection, VOCAB_CARD);
	({ running, root } = await openVocab(env, 3));
	wizardWrites(env, "o", ["slip*"]);
	root.querySelector(".zb-cl-apply").click();
	({ saved } = await running);
	assert.deepEqual([saved.topic.text, [...enWords(saved, "o")]], ["跌倒預防", ["falls", "slip*"]]);
	assert.deepEqual(env.errors, []);
});

test("檢索詞表: 「把勾選的詞加進概念卡別名…」 opens with nothing checked and writes only the checked words to 同義詞合併; Esc closes only the dialog", async () => {
	let env = await setup({ [P + "concepts.aliases"]: "# 我的同義詞\n跌倒傷害 = 墜床\n" });
	let { ZB } = env;
	ZB.pico.saveCard(env.collection, Object.assign({}, VOCAB_CARD, { o: "跌倒 falls" }));
	let { running, root, doc } = await openVocab(env);
	let O = vocabBlock(root, "o");
	addWord(O, "zh", "墜床");
	addWord(O, "en", "fall*");
	let button = O.querySelector(".zb-vc-alias");
	assert.equal(button.textContent, "把勾選的詞加進概念卡別名…");
	button.click();
	let dialog = root.querySelector(".zb-vc-dialog");
	assert.ok(dialog && dialog.hasAttribute("open"));
	assert.equal(dialog.querySelector("h3").textContent, "把勾選的詞加進概念卡別名");
	let select = dialog.querySelector("select");
	assert.equal(dialog.querySelector(`label[for="${select.id}"]`).textContent, "加到哪一組");
	assert.deepEqual([...select.options].map(o => o.value), ["跌倒", "墜床"]);
	assert.equal(select.value, "跌倒", "the first Chinese word");
	let boxes = () => [...dialog.querySelectorAll(".zb-vc-alias-list input")];
	assert.deepEqual(boxes().map(b => b.value), ["墜床", "falls", "fall*"], "the ticked words other than the group's");
	assert.ok(boxes().every(b => !b.checked), "nothing checked");
	let ok = dialog.querySelector(".zb-vc-alias-ok");
	assert.equal(ok.disabled, true);
	assertCleanText(dialog.textContent);
	boxes().find(b => b.value === "fall*").click();
	boxes().find(b => b.value === "墜床").click();
	assert.equal(ok.disabled, false);
	ok.click();
	await until(() => !root.querySelector(".zb-vc-dialog"), "the dialog closes");
	assert.equal(env.prefStore[P + "concepts.aliases"], "# 我的同義詞\n跌倒傷害 = 墜床\n跌倒 = fall*", "falls was not checked: not written; 墜床 belongs to another group");
	assert.equal(root.querySelector(".zb-vc-status").textContent, "已把 1 個詞加到「跌倒」那一組；墜床 已經在「跌倒傷害」那一組，沒有加。概念卡片下次更新時會用到。");
	// Esc in the dialog: the dialog closes, the card window stays
	button.click();
	let again = root.querySelector(".zb-vc-dialog");
	again.dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
	assert.equal(root.querySelector(".zb-vc-dialog"), null);
	assert.equal(env.dialogs[0].closed, false, "the card window is still open");
	assert.equal(env.prefStore[P + "concepts.aliases"], "# 我的同義詞\n跌倒傷害 = 墜床\n跌倒 = fall*");
	root.querySelector(".zb-cl-cancel").click();
	await running;
	assert.deepEqual(env.errors, []);
	// 概念卡片 off: no alias button
	let off = await setup({ [P + "feature.concepts"]: false });
	off.ZB.pico.saveCard(off.collection, VOCAB_CARD);
	let o2 = await openVocab(off);
	assert.ok(o2.root.querySelector(".zb-vc"));
	assert.equal(o2.root.querySelector(".zb-vc-alias"), null);
	o2.root.querySelector(".zb-cl-cancel").click();
	await o2.running;
});

test("PICO 表 export: entryFor reads Zotero's retraction flag (retraction.js); ⛔ in the note and the HTML, 已撤稿 in the CSV, the question once", async () => {
	let env = await setup();
	let { ZB } = env;
	ZB.retraction = Object.assign({}, ZB.retraction, { isRetracted: item => item === env.lee });
	ZB.pico.saveCard(env.collection, Object.assign({}, VOCAB_CARD, { vocab: ZB.vocab.seedVocab(VOCAB_CARD) }));
	let result = await ZB.pico.exportTable([env.lee, env.chen], { name: "跌倒預防", collection: env.collection }, {
		dialog: async info => ({ folder: info.folder, csv: true, html: true, notion: false }),
		notice: () => "close",
	});
	assert.equal(result.items, 2);
	let note = env.mem.files.get(DL_NOTE);
	assert.match(note, /\n\| ⛔ Lee, 2021 \| RCT/);
	assert.match(note, /\n\| 陳美玲，2023 \|/, "not retracted: no mark");
	assert.equal(note.split("這篇在你的回顧裡要怎麼處理？").length, 2, "the question once");
	assert.match(note, /\n## 檢索詞表（方法章用）\n/, "the keyword table under 本題 PICO");
	let csv = env.mem.files.get(path.join(DOWNLOADS, "跌倒預防 PICO 表.csv"));
	assert.match(csv, /,已撤稿,zotero:\/\/select\/library\/items\/KEY100\r\n/);
	assert.match(env.mem.files.get(path.join(DOWNLOADS, "跌倒預防 PICO 表.html")), /<td>⛔ Lee, 2021<\/td>/);
	assert.deepEqual(env.errors, []);
});
