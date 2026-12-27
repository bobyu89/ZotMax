// The ZotMax panel (content/sidepanel.js) through the real plugin in a mocked Zotero: the section it
// registers, its five parts for an item with an AI note, highlights, status, screening, appraisal and
// 自動分類 sub-collections, the empty states, live gating, the catalog commands run on [this item],
// an attachment shown as its parent, remembered open parts, refreshes on Notifier events, the links
// read from the literature note, and a shutdown that leaves nothing registered. 證據摘記: switched off the panel is
// 1.3.1's to the byte; on, 「存證據」 writes the student's sentence to a real file and opens it again to change it.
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

// Copied from features-smoke (pref observers that fire like Zotero's, long timers collected), plus
// attachments with annotations, collections with parents, a Notifier that keeps its observers, the
// reader and launchURL recorded, and one main window for the stylesheet
// `logins`: the keys in the login manager (a list the test may change)
function makeEnv({ prefs, fetch, logins }) {
	let items = new Map();
	let collections = new Map();
	let nextID = 100;
	let menus = [];
	let panes = [];
	let unregistered = [];
	let notifiers = new Map();
	let errors = [];
	let timers = [];
	let opened = [];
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
			this.children = [];
			this.collections = [];
			this.noteHTML = "";
			this.dateAdded = "2024-05-01 08:00:00";
			items.set(this.id, this);
		}
		get parentItem() { return this.parentID ? items.get(this.parentID) : undefined; }
		get parentItemID() { return this.parentID; }
		isRegularItem() { return !["note", "attachment", "annotation"].includes(this.itemType); }
		isNote() { return this.itemType === "note"; }
		isAttachment() { return this.itemType === "attachment"; }
		isFileAttachment() { return this.itemType === "attachment"; }
		isPDFAttachment() { return this.itemType === "attachment" && !this.fields.epub; }
		isEditable() { return Zotero.Libraries.get(this.libraryID).editable; }
		get attachmentContentType() { return "application/pdf"; }
		get attachmentFilename() { return "paper.pdf"; }
		get annotationType() { return this.fields.type; }
		get annotationText() { return this.fields.text || ""; }
		get annotationComment() { return this.fields.comment || ""; }
		get annotationColor() { return this.fields.color || ""; }
		get annotationPageLabel() { return this.fields.page || ""; }
		get annotationSortIndex() { return this.fields.sort || "0"; }
		getField(f) { return this.fields[f] || ""; }
		getCreatorsJSON() { return this.fields.creators || []; }
		getTags() { return this.tags.map(tag => ({ tag })); }
		addTag(t) { this.tags.push(t); return true; }
		removeTag(t) { this.tags = this.tags.filter(x => x !== t); return true; }
		getCollections() { return this.collections.slice(); }
		getAttachments() { return this.children.filter(id => items.get(id).itemType === "attachment"); }
		getNotes() { return this.children.filter(id => items.get(id).itemType === "note"); }
		getAnnotations() { return this.children.map(id => items.get(id)).filter(i => i.itemType === "annotation"); }
		getNote() { return this.noteHTML; }
		setNote(h) { this.noteHTML = h; }
		getNoteTitle() { return ""; }
		getItemTypeIconName() { return this.itemType; }
		async saveTx() { return this.id; }
	}
	let addChild = (parent, child) => {
		child.parentID = parent.id;
		parent.children.push(child.id);
		return child;
	};
	let addCollection = (id, name, parentID = null) => {
		let c = { id, key: `COL${id}`, name, parentID, libraryID: 1, deleted: false, getChildItems: () => [] };
		collections.set(id, c);
		return c;
	};

	// The suites below were written for the flat vault layout; vault-layout-smoke covers the organized one
	let prefStore = Object.assign({ "extensions.zotero-bridge.obsidian.structure": "flat" }, prefs);
	let observers = new Map();
	let observerCount = () => [...observers.values()].reduce((n, list) => n + list.length, 0);
	let Zotero = {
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
		Notifier: {
			registerObserver: (ref, types, name) => {
				let id = `obs-${name}`;
				notifiers.set(id, { ref, types, name });
				return id;
			},
			unregisterObserver: (id) => { notifiers.delete(id); },
		},
		ItemPaneManager: {
			registerSection: (o) => { panes.push(o); return o.paneID; },
			unregisterSection: (id) => { unregistered.push(id); return true; },
		},
		PreferencePanes: { register: async () => "pane" },
		Reader: { open: async (id, location) => { opened.push({ id, location: location || null }); } },
		launchURL: (url) => { launched.push(url); },
		launchFile: (file) => { launched.push({ file }); },
		getMainWindows: () => [],
		getMainWindow: () => ({}),
		getActiveZoteroPane: () => ({ getSelectedCollections: () => [] }),
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(Number(ids)) || false),
			exists: id => items.has(id),
			getByLibraryAndKey: () => false,
			getAll: async () => [],
		},
		Libraries: { get: id => ({ libraryType: id === 1 ? "user" : "group", name: "My Library", editable: id === 1 }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: {
			get: ids => (Array.isArray(ids) ? ids.map(id => collections.get(id)).filter(Boolean) : collections.get(ids) || false),
			getByParent: id => [...collections.values()].filter(c => c.parentID === id),
			getByLibrary: () => [...collections.values()].filter(c => !c.parentID),
		},
		Tags: { getID: () => false },
		Styles: { get: () => null },
		ProgressWindow: class {
			constructor() {
				this.ItemProgress = class {
					constructor(icon, text) { this.text = text; }
					setText(t) { this.text = t; }
					setProgress() {}
					setError() {}
				};
			}
			changeHeadline() {}
			addDescription() {}
			show() {}
			startCloseTimer() {}
		},
		logError: (e) => { errors.push(e); },
		debug: () => {},
	};
	Zotero.Item = MockItem;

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
			return { type: st.isDirectory() ? "directory" : "regular", size: st.size, lastModified: st.mtimeMs };
		},
		move: async (from, to) => fsp.rename(from, to),
	};
	let PathUtils = { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) };
	let context = vm.createContext({
		Zotero, IOUtils, PathUtils, fetch, console, TextDecoder, TextEncoder,
		Components: {
			Constructor: function () {
				return function () {};
			},
			interfaces: { nsILoginInfo: {} },
		},
		DOMParser: new JSDOM("").window.DOMParser,
		setTimeout: (fn, ms) => {
			if (ms >= 1000) {
				timers.push({ fn, ms, cleared: false });
				return timers.length;
			}
			return setTimeout(fn, ms);
		},
		clearTimeout: (id) => {
			if (typeof id === "number" && timers[id - 1]) timers[id - 1].cleared = true;
			else clearTimeout(id);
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
				searchLoginsAsync: async () => logins,
				addLoginAsync: async l => l,
				modifyLoginAsync: async () => {},
				removeLoginAsync: async () => {},
			},
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return { context, Zotero, MockItem, items, addChild, addCollection, menus, panes, unregistered, notifiers, errors, prefStore, timers, observerCount, opened, launched };
}

// With a key for the AI service, unless opts.logins says otherwise ([]: a new installation)
async function setup(prefs = {}, opts = {}) {
	let logins = opts.logins || [{ username: "anthropicKey", password: "test-key" }];
	let env = makeEnv({ fetch: async (url) => { throw new Error(`unexpected request ${url}`); }, prefs, logins });
	if (opts.window) {
		let dom = new JSDOM("<!doctype html><html><body></body></html>");
		dom.window.MozXULElement = { insertFTLIfNeeded: () => {} };
		env.window = dom.window;
		env.Zotero.getMainWindows = () => [dom.window];
	}
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	return Object.assign(env, { ZB: env.context.ZB, section: env.panes.find(p => p.paneID === "zotero-bridge-ai-note") });
}

const AI_HTML = "<h1>🤖 AI 文獻筆記</h1><p><em>由 test-model 於 2026-10-01T00:00:00Z 產生（ZotMax）</em></p>"
	+ "<h2>一句話摘要</h2><p>護理師主導的衛教讓住院跌倒少了三成。</p>"
	+ "<h2>主要結果</h2><ul><li>跌倒率 RR 0.70</li><li>受傷跌倒減少</li><li>住院天數無差異</li><li>第四點不顯示</li></ul>"
	+ "<h2>研究限制</h2><p>單一醫院。</p>"
	+ "<h2>📋 結構化資料（ZotMax）</h2><pre>" + JSON.stringify({ study_design: "RCT", sample_size: 120, evidence_level: "2", appraisal_overall: "納入" }, null, 2) + "</pre>";

/** A paper with an AI note, a PDF with highlights in three colours, status and screening tags, and 自動分類 sub-collections. */
function richPaper(env) {
	let item = new env.MockItem("journalArticle", {
		title: "Nurse-led fall prevention", year: "2024", citationKey: "chen2024",
		creators: [{ lastName: "Chen", creatorType: "author" }],
		tags: ["狀態/已讀", "篩選/標題摘要/納入"],
	});
	let note = new env.MockItem("note");
	note.noteHTML = AI_HTML;
	note.tags = ["zotero-bridge-ai"];
	env.addChild(item, note);
	let pdf = env.addChild(item, new env.MockItem("attachment", { title: "Full Text PDF" }));
	let ann = (fields) => env.addChild(pdf, new env.MockItem("annotation", fields));
	let yellow = ["First finding", "Second finding", "Third finding", "Fourth finding"].map((text, i) => ann({ type: "highlight", text, color: "#ffd400", page: String(i + 1), sort: `0000${i}` }));
	let red = ann({ type: "highlight", text: "Single site only", color: "#ff6666", page: "7", sort: "00010" });
	let image = ann({ type: "image", color: "#2ea8e5", page: "3", sort: "00005", comment: "Figure 2: forest plot" });
	let root = env.addCollection(1, "自動分類");
	let design = env.addCollection(2, "研究設計", 1);
	env.addCollection(3, "RCT", 2);
	let level = env.addCollection(4, "證據等級", 1);
	env.addCollection(5, "CEBM 2", 4);
	env.addCollection(9, "碩論");
	item.collections = [5, 3, 9];
	return { item, note, pdf, yellow, red, image, root, design, level };
}

function dom() {
	let doc = new JSDOM("<div id=b></div>").window.document;
	return { doc, body: doc.getElementById("b") };
}

async function until(fn, what, ms = 2000) {
	let end = Date.now() + ms;
	while (Date.now() < end) {
		if (fn()) return;
		await new Promise(r => setTimeout(r, 10));
	}
	assert.fail(`timed out waiting for ${what}`);
}

// Values from the plugin's realm (vm context), compared as plain data
const plain = v => JSON.parse(JSON.stringify(v));
const sub = (body, id) => body.querySelector(`[data-zb-sub="${id}"]`);
const commands = body => [...sub(body, "actions").querySelectorAll("button[data-zb-command]")].map(b => b.dataset.zbCommand);

test("registers one ZotMax section: icon in the side navigation, header ⋯ button, enabled for items, attachments and notes", async () => {
	let env = await setup();
	let { section } = env;
	assert.equal(env.panes.length, 1);
	assert.equal(section.pluginID, "zotero-bridge@bobyu89.github.io");
	assert.equal(section.header.l10nID, "zotero-bridge-pane-header");
	assert.equal(section.sidenav.l10nID, "zotero-bridge-pane-sidenav");
	assert.match(section.sidenav.icon, /content\/icons\/bridge\.svg$/);
	assert.equal(section.sidenav.darkIcon, section.sidenav.icon);
	assert.equal(section.sectionButtons.length, 1);
	assert.match(section.sectionButtons[0].icon, /content\/icons\/more\.svg$/);
	assert.ok(fs.existsSync(path.join(ROOT, "content", "icons", "more.svg")));
	let { item, pdf, note } = richPaper(env);
	let enabled = (it) => {
		let v = null;
		section.onItemChange({ item: it, setEnabled: (x) => { v = x; }, tabType: "reader" });
		return v;
	};
	assert.equal(enabled(item), true);
	assert.equal(enabled(pdf), true, "the PDF in the reader: its parent item");
	assert.equal(enabled(note), true);
	let standalone = new env.MockItem("attachment", { title: "Loose PDF" });
	assert.equal(enabled(standalone), true, "a PDF without a reference: the panel offers to make its note");
	standalone.libraryID = 5;
	assert.equal(enabled(standalone), false, "not in a library that can only be read");
	// The header and side navigation say ZotMax in both languages
	for (let lang of ["zh-TW", "en-US"]) {
		let ftl = fs.readFileSync(path.join(ROOT, "locale", lang, "zotero-bridge.ftl"), "utf8");
		assert.match(ftl, /^zotero-bridge-pane-header =\n {4}\.label = ZotMax$/m, lang);
		assert.match(ftl, /^zotero-bridge-pane-sidenav =\n {4}\.tooltiptext = ZotMax$/m, lang);
		assert.match(ftl, /^zotero-bridge-pane-more =\n {4}\.tooltiptext = .+$/m, lang);
	}
	assert.deepEqual(env.errors, []);
});

test("every panel string is in both FTL files, zh-TW identical to the fallback text", async () => {
	let env = await setup();
	let text = lang => fs.readFileSync(path.join(ROOT, "locale", lang, "zotero-bridge.ftl"), "utf8");
	let zh = text("zh-TW");
	let en = text("en-US");
	for (let [name, [id, value]] of Object.entries(env.ZB.sidepanel.STRINGS)) {
		let m = new RegExp(`^${id} = (.+)$`, "m").exec(zh);
		assert.ok(m, `zh-TW ${id}`);
		assert.equal(m[1], value, `zh-TW ${name}`);
		assert.match(en, new RegExp(`^${id} = \\S`, "m"), `en-US ${id}`);
	}
});

test("an item with everything: 重點, 我的劃線, 狀態, 動作 and 延伸搜尋, from the same data as the note's 重點", async () => {
	let env = await setup({ [P + "features.version"]: 1 });
	let { ZB } = env;
	ZB.features.applyIdentity("complete");
	let { item, yellow, red } = richPaper(env);
	let { doc, body } = dom();
	let summary = null;
	env.section.onRender({ doc, body, item, setSectionSummary: (s) => { summary = s; } });

	assert.deepEqual([...body.querySelectorAll("[data-zb-sub]")].map(d => d.dataset.zbSub), ["keyPoints", "highlights", "status", "actions", "search"]);
	assert.deepEqual([...body.querySelectorAll("[data-zb-sub]")].map(d => d.open), [true, false, false, true, false], "重點 and 動作 open by default");
	assert.equal(summary, "護理師主導的衛教讓住院跌倒少了三成。");

	// 重點: the note's own parts (core.keyPoints)
	let kp = sub(body, "keyPoints");
	assert.equal(kp.querySelector("summary .zb-sp-title").textContent, "重點");
	assert.equal(kp.querySelector(".zb-sp-lead").textContent, "護理師主導的衛教讓住院跌倒少了三成。");
	assert.equal(kp.querySelector(".zb-sp-facts").textContent, "RCT · N = 120 · CEBM 2 · 評讀：納入（AI 初評）");
	assert.deepEqual([...kp.querySelectorAll(".zb-sp-findings li")].map(li => li.textContent), ["跌倒率 RR 0.70", "受傷跌倒減少", "住院天數無差異"]);
	let data = ZB.adapter.paneData(item);
	let ai = ZB.main.readAINote(data.aiNote.html);
	let parts = ZB.core.keyPoints(data, { aiMarkdown: ai.md, study: ai.data, appraisal: null });
	assert.equal(kp.querySelector(".zb-sp-facts").textContent, parts.facts);
	assert.match(ZB.core.buildNoteSections(data, { aiMarkdown: ai.md, study: ai.data }).keyPoints, /\*\*一句話\*\*：護理師主導的衛教讓住院跌倒少了三成。/);
	let full = kp.querySelector("[data-zb-full-note]");
	assert.equal(full.open, false, "the whole AI note is folded");
	assert.equal(full.querySelector("summary").textContent, "完整 AI 筆記（test-model · 2026-10-01）");
	assert.match(full.textContent, /單一醫院/);
	assert.doesNotMatch(full.textContent, /護理師主導/, "the take-away is said once");

	// 我的劃線: by colour meaning, in the meanings' order, three per meaning
	let hl = sub(body, "highlights");
	assert.equal(hl.dataset.zbCount, "6");
	assert.equal(hl.querySelector("summary .zb-sp-peek").textContent, "6 則");
	let groups = [...hl.querySelectorAll(".zb-sp-group")];
	assert.deepEqual(groups.map(g => g.querySelector(".zb-sp-meaning").textContent), ["重要發現", "限制／疑問", "可引用句"]);
	assert.deepEqual(groups.map(g => g.querySelector(".zb-sp-count").textContent), ["4 則", "1 則", "1 則"]);
	assert.equal(groups[0].querySelector(".zb-sp-swatch").style.getPropertyValue("--zb-swatch"), "#ffd400");
	assert.deepEqual([...groups[0].querySelectorAll(".zb-sp-ann")].map(b => b.textContent), ["First findingp. 1", "Second findingp. 2", "Third findingp. 3"]);
	assert.equal(groups[2].querySelector(".zb-sp-ann").textContent, "圖片註記 Figure 2: forest plotp. 3");
	// A click opens the PDF at that annotation
	groups[1].querySelector(".zb-sp-ann").click();
	assert.deepEqual(plain(env.opened), [{ id: red.parentID, location: { annotationID: red.key } }]);
	// 「全部顯示」 shows the fourth yellow one
	let more = groups[0].querySelector("[data-zb-action=show-all]");
	assert.equal(more.textContent, "全部顯示（4 則）");
	more.click();
	let yellowNow = [...sub(body, "highlights").querySelector('[data-zb-color="#ffd400"]').querySelectorAll(".zb-sp-ann")];
	assert.equal(yellowNow.length, 4);
	assert.equal(yellowNow[3].dataset.zbAnnotation, yellow[3].key);

	// 狀態: the modules' rows, 自動分類 chips, a peek while closed
	let st = sub(body, "status");
	// The AI note's appraisal prefills the form (appraisal-form.js), not yet checked by the user
	assert.equal(st.querySelector("summary .zb-sp-peek").textContent, "已讀 · 標題摘要：納入 · AI 初評，尚未核對 · 納入");
	assert.match(st.textContent, /閱讀狀態：/);
	assert.ok([...st.querySelectorAll("span")].some(s => s.textContent === "篩選：標題摘要：納入"), "screening row");
	assert.match(st.querySelector("[data-zb-appraisal]").textContent, /文獻評讀表：AI 初評，尚未核對/);
	assert.deepEqual([...st.querySelectorAll(".zb-sp-chip")].map(c => c.textContent), ["研究設計：RCT", "證據等級：CEBM 2"]);
	assert.doesNotMatch(st.textContent, /碩論/, "only the 自動分類 sub-collections");

	// 動作: the catalog's item commands (進階: all on), then 快速指令…
	assert.deepEqual(commands(body), ["sync", "sync-no-ai", "regenerate", "classify", "search-item", "chase-items", "appraisal-coach", "palette"]);
	assert.deepEqual([...sub(body, "actions").querySelectorAll("button")].map(b => b.textContent),
		["同步", "同步，不呼叫 AI", "重新產生 AI 筆記", "自動分類…", "搜尋資料庫…", "引文追蹤", "對照 AI", "快速指令…"]);
	// 評讀陪練 waits for the user's own answers (here only the AI's 初評): disabled, the reason as its tooltip
	let coach = sub(body, "actions").querySelector("button[data-zb-command=appraisal-coach]");
	assert.equal(coach.disabled, true);
	assert.match(coach.title, /^先自己答完每一題，才能對照 AI：/);
	assert.equal(coach.getAttribute("data-l10n-id"), "zotero-bridge-pane-cmd-appraisal-coach-blocked");
	assert.equal(JSON.parse(coach.getAttribute("data-l10n-args")).reason, coach.title);
	for (let b of sub(body, "actions").querySelectorAll("button")) assert.ok(b.getAttribute("data-l10n-id").startsWith("zotero-bridge-pane-cmd-"));

	// 延伸搜尋: the search links row
	assert.ok(sub(body, "search").querySelector("a[data-source=pubmed]"));
	assert.deepEqual(env.errors, []);
});

test("empty states: no AI note (switch on or off), no highlights, nothing in 狀態", async () => {
	let env = await setup({ [P + "features.version"]: 1 });
	let F = env.ZB.features;
	let item = new env.MockItem("journalArticle", { title: "Bare" });
	let pdf = env.addChild(item, new env.MockItem("attachment", { title: "PDF" }));
	let { doc, body } = dom();
	let summary;
	let render = () => env.section.onRender({ doc, body, item, setSectionSummary: (s) => { summary = s; } });

	render();
	let kp = sub(body, "keyPoints");
	assert.equal(summary, "尚未產生");
	assert.deepEqual([...kp.querySelectorAll("p")].map(p => p.textContent).slice(0, 2),
		["這篇還沒有 AI 文獻筆記。", "產生時會把這篇的內容送到你設定的 AI 服務。免費模型不用錢，其他依用量計費。"]);
	let generate = kp.querySelector("button[data-zb-command=sync]");
	assert.equal(generate.textContent, "產生 AI 筆記");
	assert.equal(kp.querySelector(".zb-sp-facts"), null);
	assert.equal(kp.querySelector("[data-zb-full-note]"), null);
	let hl = sub(body, "highlights");
	assert.equal(hl.dataset.zbCount, "0");
	assert.equal(hl.querySelector(".zb-sp-peek"), null);
	assert.match(hl.textContent, /還沒有劃線。在 PDF 上劃線，這裡會依顏色的意義分組。/);
	assert.ok(hl.querySelector('[data-zb-settings="colors"]'), "a way to the colour meanings");
	hl.querySelector("[data-zb-action=open-pdf]").click();
	assert.deepEqual(plain(env.opened), [{ id: pdf.id, location: null }]);

	F.setEnabled("aiNotes", false);
	render();
	assert.equal(summary, "AI 筆記已關閉");
	assert.match(sub(body, "keyPoints").textContent, /AI 文獻筆記目前關閉，同步時只整理書目、劃線和你的筆記。要打開：設定 → 功能。/);
	assert.equal(sub(body, "keyPoints").querySelector("button[data-zb-command]"), null);
	let opened = [];
	env.ZB.commands.openSettings = (id) => { opened.push(id); };
	sub(body, "keyPoints").querySelector("[data-zb-action=open-features]").click();
	assert.deepEqual(opened, ["ai"]);

	// 狀態 with nothing to show hides
	for (let id of ["status", "screening", "appraisalForm", "autoClassify"]) F.setEnabled(id, false);
	render();
	assert.equal(sub(body, "status").hidden, true);
	assert.deepEqual(env.errors, []);
});

test("no AI connected: 重點 says it works without one and has 同步 and 接上 AI…; a key brings back what people with AI have", async () => {
	let logins = [];
	let env = await setup({ [P + "features.version"]: 1 }, { logins });
	let item = new env.MockItem("journalArticle", { title: "Bare" });
	let { doc, body } = dom();
	let summary;
	let render = () => env.section.onRender({ doc, body, item, setSectionSummary: (s) => { summary = s; } });
	env.section.onInit({ body, refresh: render });
	let asked = [];
	env.ZB.setup.needAI = (win, opts) => { asked.push({ win, opts }); };
	render();
	await until(() => !commands(body).includes("sync-no-ai"), "the panel without AI");

	let kp = sub(body, "keyPoints");
	assert.equal(kp.querySelector(".zb-sp-lead").textContent, "還沒接上 AI，不接也能用。劃線以後按「同步」，劃線就會進筆記。");
	assert.deepEqual([...kp.querySelectorAll(".zb-sp-actions button")].map(b => b.textContent), ["同步", "接上 AI…"], "同步 next to the line that speaks of it");
	assert.equal(kp.querySelector(".zb-sp-actions button").dataset.zbCommand, "sync");
	assert.equal(summary, "", "nothing is missing");
	assert.deepEqual(commands(body).slice(0, 2), ["sync", "classify"]);
	let below = sub(body, "actions").querySelector("[data-zb-command=sync]");
	assert.equal(below.hidden, true, "one 同步 to be seen");
	kp.open = false;
	kp.dispatchEvent(new doc.defaultView.Event("toggle"));
	assert.equal(below.hidden, false, "重點 folded: the one under 動作");
	kp.open = true;
	kp.dispatchEvent(new doc.defaultView.Event("toggle"));
	kp.querySelector("[data-zb-action=connect-ai]").click();
	assert.equal(asked.length, 1);
	assert.equal(asked[0].win, doc.defaultView);
	assert.equal(asked[0].opts.purpose, "note");
	assert.equal(asked[0].opts.item, item);

	// A paper that has an AI note keeps it, and regenerating stays offered (it asks for the connection)
	let rich = richPaper(env).item;
	env.section.onRender({ doc, body, item: rich, setSectionSummary: () => {} });
	assert.ok(sub(body, "keyPoints").querySelector("[data-zb-full-note]"));
	assert.deepEqual(commands(body).slice(0, 3), ["sync", "regenerate", "classify"]);

	// A key saved in the settings or the start window
	await env.ZB.secrets.set("anthropicKey", "test-key");
	render();
	await until(() => commands(body).includes("sync-no-ai"), "the panel with AI");
	assert.equal(sub(body, "keyPoints").querySelector("button[data-zb-command=sync]").textContent, "產生 AI 筆記");
	assert.equal(summary, "尚未產生");

	// Another service without a key, chosen in the settings: the panel follows the pref by itself
	env.Zotero.Prefs.set(P + "llm.provider", "openai", true);
	await until(() => !commands(body).includes("sync-no-ai"), "the panel after the service changed");
	// 網頁版 AI needs no key: connected, and no word about sending or paying
	env.Zotero.Prefs.set(P + "llm.provider", "manual", true);
	await until(() => commands(body).includes("sync-no-ai"), "網頁版 AI");
	assert.ok(sub(body, "keyPoints").querySelector("button[data-zb-command=manual-ai]"));
	assert.doesNotMatch(sub(body, "keyPoints").textContent, /依用量計費/);
	assert.deepEqual(env.errors, []);
});

test("a key that can't be read now still counts: the panel of someone with AI doesn't change", async () => {
	let env = await setup({ [P + "features.version"]: 1 });
	env.ZB.secrets.get = async () => { throw new Error("keychain locked"); };
	let { doc, body } = dom();
	env.section.onRender({ doc, body, item: new env.MockItem("journalArticle", { title: "Bare" }), setSectionSummary: () => {} });
	await new Promise(r => setTimeout(r, 20));
	env.section.onRender({ doc, body, item: new env.MockItem("journalArticle", { title: "Bare" }), setSectionSummary: () => {} });
	assert.ok(commands(body).includes("sync-no-ai"));
});

test("reveal(): opens the side pane of the tab on show, the ZotMax section and 我的劃線, and scrolls there; false when it never comes", async () => {
	let env = await setup({}, { window: true });
	let win = env.window;
	let doc = win.document;
	let scrolled = [];
	// Zotero's elements, as far as reveal() uses them
	let details = (id) => {
		let el = doc.createElement("item-details");
		el.id = id;
		el.scrollToPane = async (key, how) => { scrolled.push([id, key, how]); };
		let section = doc.createElement("item-pane-custom-section");
		section.dataset.pane = env.ZB.sidepanel.paneKey;
		section.open = false;
		let body = doc.createElement("div");
		section.append(body);
		el.append(section);
		return { el, section, body };
	};
	let { item, pdf } = richPaper(env);
	let reader = details("tab-reader-context");
	doc.body.append(reader.el);
	win.Zotero_Tabs = { selectedID: "tab-reader", selectedType: "reader" };
	win.ZoteroContextPane = { collapsed: true, context: { mode: "notes" } };
	let library = details("library-details");
	let pane = doc.createElement("div");
	pane.collapsed = true;
	pane.append(library.el);
	win.ZoteroPane = { itemPane: pane };
	doc.body.append(pane);

	// The reader: Zotero draws the section a moment later
	setTimeout(() => env.section.onRender({ doc, body: reader.body, item: pdf, setSectionSummary: () => {} }), 150);
	assert.equal(await env.ZB.sidepanel.reveal(win), true);
	assert.equal(win.ZoteroContextPane.collapsed, false);
	assert.equal(win.ZoteroContextPane.context.mode, "item");
	assert.equal(reader.section.open, true);
	assert.equal(sub(reader.body, "highlights").open, true);
	assert.equal(sub(reader.body, "keyPoints").open, true);
	assert.deepEqual(scrolled.splice(0)[0], ["tab-reader-context", env.ZB.sidepanel.paneKey, "instant"]);
	assert.equal(pane.collapsed, true, "the library behind it is left alone");

	// The library (Zotero 11 names its tabs differently: selectedIsLibrary)
	win.Zotero_Tabs = { selectedID: "tab-library-2", selectedType: "library-2", selectedIsLibrary: true };
	env.section.onRender({ doc, body: library.body, item, setSectionSummary: () => {} });
	assert.equal(await env.ZB.sidepanel.reveal(win), true);
	assert.equal(pane.collapsed, false);
	assert.equal(scrolled[0][0], "library-details");

	// What is above it shrinks while Zotero scrolls: it scrolls again, until the section stays
	win.Zotero_Tabs = { selectedID: "tab-reader", selectedType: "reader" };
	let tops = [-100, 300, 300];
	reader.section.getBoundingClientRect = () => ({ top: tops.length > 1 ? tops.shift() : tops[0] });
	scrolled.length = 0;
	assert.equal(await env.ZB.sidepanel.reveal(win), true);
	assert.equal(scrolled.length, 3);

	// 做成筆記: Zotero shows the new item from its top, so the panel is brought back; not when another tab is on show
	let loose = new env.MockItem("attachment", { title: "Loose PDF" });
	env.section.onRender({ doc, body: reader.body, item: loose, setSectionSummary: () => {} });
	env.ZB.firstPaper.place = async () => ({ stored: true });
	env.ZB.firstPaper.make = async () => ({ item, remark: "已經做好" });
	let make = reader.body.querySelector("[data-zb-action=make-note]");
	scrolled.length = 0;
	make.click();
	await until(() => scrolled.length === 2, "the panel in view again");
	env.ZB.firstPaper.make = async () => { win.Zotero_Tabs.selectedID = "tab-other"; return { item, remark: "已經做好" }; };
	scrolled.length = 0;
	make.disabled = false;
	make.click();
	await new Promise(r => setTimeout(r, 400));
	assert.deepEqual(scrolled, []);

	// A file whose section never comes: folded again by the student it stays folded, and another tab ends the wait
	reader.section.remove();
	win.Zotero_Tabs.selectedID = "tab-reader";
	win.ZoteroContextPane.collapsed = true;
	let waiting = env.ZB.sidepanel.reveal(win);
	assert.equal(win.ZoteroContextPane.collapsed, false);
	win.ZoteroContextPane.collapsed = true;
	await new Promise(r => setTimeout(r, 250));
	assert.equal(win.ZoteroContextPane.collapsed, true);
	win.Zotero_Tabs = { selectedID: "tab-library-2", selectedType: "library-2", selectedIsLibrary: true };
	pane.collapsed = true;
	assert.equal(await Promise.race([waiting, new Promise(r => setTimeout(r, 1000, "still waiting"))]), false);
	assert.equal(pane.collapsed, true, "the library's pane is left alone");

	// Remembered like a part the user opened
	assert.equal(JSON.parse(env.prefStore[P + "pane.open"]).highlights, true);
	// Gone with the plugin: no waiting, no error
	env.ZB.sidepanel.shutdown();
	assert.equal(await env.ZB.sidepanel.reveal(win), false);
	assert.deepEqual(env.errors, []);
});

test("switches hide rows and commands live: the panel renders again when a switch changes", async () => {
	let env = await setup({ [P + "features.version"]: 1 });
	let F = env.ZB.features;
	F.applyIdentity("complete");
	let { item } = richPaper(env);
	let { doc, body } = dom();
	let props = { doc, body, item, setSectionSummary: () => {} };
	let refreshes = 0;
	env.section.onInit({ body, refresh: () => { refreshes++; env.section.onRender(props); } });
	env.section.onRender(props);
	assert.ok([...sub(body, "status").querySelectorAll("span")].some(s => /^篩選：/.test(s.textContent)));
	assert.ok(commands(body).includes("chase-items"));

	F.setEnabled("screening", false);
	F.setEnabled("citationChase", false);
	F.setEnabled("searchLinks", false);
	await until(() => refreshes > 0, "a refresh after the switches changed");
	assert.equal(refreshes, 1, "one refresh for several switches");
	assert.ok(![...sub(body, "status").querySelectorAll("span")].some(s => /^篩選：/.test(s.textContent)), "screening row gone");
	assert.doesNotMatch(sub(body, "status").querySelector(".zb-sp-peek").textContent, /標題摘要/);
	assert.deepEqual(commands(body), ["sync", "sync-no-ai", "regenerate", "classify", "appraisal-coach", "palette"]);
	assert.equal(sub(body, "search"), null);

	F.setEnabled("autoClassify", false);
	await until(() => refreshes > 1, "a refresh after 文獻自動分類 went off");
	assert.equal(sub(body, "status").querySelector(".zb-sp-chip"), null);
	assert.ok(!commands(body).includes("classify"));
	assert.deepEqual(env.errors, []);
});

test("動作 runs the catalog command with [this item]; an attachment acts for its parent; variants open as a list", async () => {
	let env = await setup({ [P + "features.version"]: 1 });
	let C = env.ZB.commands;
	let { item, pdf } = richPaper(env);
	let { doc, body } = dom();
	let refreshed = 0;
	let calls = [];
	C.get("sync-no-ai").run = (sel) => {
		calls.push(sel);
		return Promise.resolve("done");
	};
	// The reader's side pane hands the PDF; the panel is about its parent
	let props = { doc, body, item: pdf, setSectionSummary: () => {} };
	env.section.onInit({ body, refresh: () => { refreshed++; } });
	env.section.onRender(props);
	let button = sub(body, "actions").querySelector("button[data-zb-command=sync-no-ai]");
	button.click();
	assert.equal(button.disabled, true, "busy while it runs");
	assert.equal(button.getAttribute("aria-busy"), "true");
	await until(() => refreshed > 0, "the panel to refresh after the command");
	assert.equal(calls.length, 1);
	assert.equal(calls[0].surface, "item");
	assert.deepEqual(plain(calls[0].items.map(i => i.id)), [item.id]);
	assert.equal(button.disabled, false);

	// 搜尋資料庫…: the catalog's variants (the item's databases) as buttons where there is no XUL menu
	let search = sub(body, "actions").querySelector("button[data-zb-command=search-item]");
	assert.equal(search.getAttribute("aria-haspopup"), "menu");
	search.click();
	let list = sub(body, "actions").querySelector("[data-zb-variants=search-item]");
	assert.ok(list, "variants shown");
	let entries = C.variantEntries(C.get("search-item"), C.fromContext("item", { items: [item], collectionTreeRows: [] })).filter(v => !v.separator);
	assert.deepEqual([...list.querySelectorAll("button")].map(b => b.textContent), plain(entries.map(v => v.label)));
	assert.ok(entries.length > 3);
	list.querySelector("button").click();
	assert.equal(env.launched.length, 1, "the first database opened");
	search.click();
	assert.equal(sub(body, "actions").querySelector("[data-zb-variants]"), null, "a second click closes the list");

	// 快速指令… opens the palette (C.PALETTE)
	let paletteCalls = 0;
	env.ZB.palette.open = async () => { paletteCalls++; };
	sub(body, "actions").querySelector("button[data-zb-command=palette]").click();
	await until(() => paletteCalls === 1, "the palette");
	// The header's ⋯ button without a XUL menu falls back to 快速指令
	env.section.sectionButtons[0].onClick({ doc, body, item });
	await until(() => paletteCalls === 2, "the palette from ⋯");
	assert.deepEqual(env.errors, []);
});

test("open and closed parts are remembered in a pref", async () => {
	let env = await setup();
	let { item } = richPaper(env);
	let { doc, body } = dom();
	let render = () => env.section.onRender({ doc, body, item, setSectionSummary: () => {} });
	render();
	assert.equal(env.prefStore[P + "pane.open"], undefined, "rendering writes nothing");
	let hl = sub(body, "highlights");
	hl.open = true;
	await until(() => env.prefStore[P + "pane.open"], "the toggle to be saved");
	sub(body, "actions").open = false;
	await until(() => JSON.parse(env.prefStore[P + "pane.open"]).actions === false, "動作 closed saved");
	assert.deepEqual(JSON.parse(env.prefStore[P + "pane.open"]), { highlights: true, actions: false });
	render();
	assert.deepEqual([...body.querySelectorAll("[data-zb-sub]")].map(d => d.open), [true, true, false, false, false]);
	// Declared with the other defaults
	assert.match(fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8"), /^pref\("extensions\.zotero-bridge\.pane\.open", "\{\}"\);$/m);
	assert.deepEqual(env.errors, []);
});

test("Notifier: the panel refreshes when its item, notes, annotations, tags or collections change, not for other items", async () => {
	let env = await setup();
	let { item, note, yellow } = richPaper(env);
	let other = new env.MockItem("journalArticle", { title: "Other" });
	let { doc, body } = dom();
	let refreshed = 0;
	assert.equal([...env.notifiers.values()].filter(n => n.name === "zotero-bridge-panel").length, 0, "nothing observed before a pane exists");
	env.section.onInit({ body, refresh: () => { refreshed++; } });
	env.section.onRender({ doc, body, item, setSectionSummary: () => {} });
	let panel = env.notifiers.get("obs-zotero-bridge-panel");
	assert.ok(panel, "observer registered with the first pane");
	assert.deepEqual(plain(panel.types), ["item", "item-tag", "collection-item", "collection", "tab"]);
	let fire = async (event, type, ids) => {
		let before = refreshed;
		panel.ref.notify(event, type, ids, {});
		await new Promise(r => setTimeout(r, 400));
		return refreshed - before;
	};
	assert.equal(await fire("modify", "item", [other.id]), 0, "another item");
	assert.equal(await fire("modify", "item", [yellow[0].id]), 1, "an annotation of its PDF");
	assert.equal(await fire("modify", "item", [note.id, item.id]), 1, "its AI note and itself: one refresh");
	assert.equal(await fire("add", "item-tag", [`${item.id}-7`]), 1, "a tag");
	assert.equal(await fire("add", "collection-item", [`3-${item.id}`]), 1, "a collection");
	assert.equal(await fire("add", "collection-item", [`3-${other.id}`]), 0);
	assert.equal(await fire("delete", "item", [99999]), 1, "an item that is gone: refresh to be safe");
	// After any sync (main.run) every panel refreshes
	await env.ZB.main.run([], {});
	await until(() => refreshed > 5, "a refresh after a run");
	// A body Zotero destroyed is left alone
	env.section.onDestroy({ body });
	let n = refreshed;
	panel.ref.notify("modify", "item", [item.id], {});
	await new Promise(r => setTimeout(r, 400));
	assert.equal(refreshed, n);
	assert.deepEqual(env.errors, []);
});

test("a PDF without a reference: one button makes its note, said while it runs; without a notes folder the start window opens for it", async () => {
	let env = await setup();
	let pdf = new env.MockItem("attachment", { title: "Loose PDF" });
	let { doc, body } = dom();
	let render = () => env.section.onRender({ doc, body, item: pdf, setSectionSummary: () => {} });
	env.section.onInit({ body, refresh: render });
	render();
	let button = () => body.querySelector("[data-zb-action=make-note]");
	assert.equal(body.textContent, "這個 PDF 還沒有書目。ZotMax 可以查書目，做成一份筆記。做成筆記");
	let made = [];
	let opened = [];
	let said = [];
	let place = { stored: false };
	let result;
	env.ZB.firstPaper.place = async () => place;
	env.ZB.firstPaper.make = async (win, source) => { made.push(source.item); return result(); };
	env.ZB.setup.open = async (win, opts) => { opened.push(opts); };
	env.ZB.main.notify = (title, text) => said.push(text);
	button().click();
	await until(() => opened.length, "the start window");
	assert.equal(button().disabled, false);
	assert.equal(opened[0].screen, "start");
	assert.equal(opened[0].item, pdf);
	assert.deepEqual(made, [], "nothing is written before the place was shown");
	place.stored = true;
	let answer;
	result = () => new Promise((resolve, reject) => { answer = { resolve, reject }; });
	button().click();
	button().click();
	await until(() => made.length, "make()");
	await new Promise(r => setTimeout(r, 20));
	assert.equal(made.length, 1, "two fast presses are one");
	assert.equal(made[0], pdf);
	assert.equal(button().disabled, true);
	render();
	assert.equal(button().disabled, true, "still busy when the panel is drawn again");
	assert.match(body.querySelector("[role=status]").textContent, /最多 30 秒/);
	answer.reject(new Error("磁碟滿了"));
	await until(() => said.length, "the reason");
	assert.equal(said[0], "筆記沒有寫成：磁碟滿了");
	assert.equal(env.errors.splice(0).length, 1);
	await until(() => !button().disabled, "another try");
	button().click();
	await until(() => made.length === 2, "the second try");
	answer.resolve({ item: { getDisplayTitle: () => "Found" }, remark: "" });
	await until(() => said.length === 2, "the good news");
	assert.equal(said[1], "筆記做好了：Found");
	assert.deepEqual(env.errors, []);
});

test("new users: the first five readers opened after the first note have ZotMax in view; nobody else's do", async () => {
	let env = await setup();
	let { doc, body } = dom();
	env.section.onInit({ body, refresh: () => {} });
	let panel = env.notifiers.get("obs-zotero-bridge-panel");
	let looks = 0;
	Object.defineProperty(env.Zotero, "getMainWindow", { value: () => { looks++; return null; } });
	let paper = new env.MockItem("attachment", { title: "Loose PDF" });
	let epub = new env.MockItem("attachment", { title: "Loose EPUB", epub: true });
	let open = (id, type = "reader", item = paper) => {
		panel.ref.notify("add", "tab", [id], { [id]: { type, itemID: item.id } });
		panel.ref.notify("select", "tab", [id], { [id]: { type } });
		panel.ref.notify("select", "tab", [id], { [id]: { type } });
		return looks;
	};
	assert.equal(open("a"), 0, "a profile the start window never opened on");
	env.prefStore[P + "setup.firstNote"] = "waiting";
	assert.equal(open("b"), 0);
	env.ZB.setup.noteWritten();
	env.ZB.setup.noteWritten();
	assert.equal(open("note", "note"), 0, "a note's tab is not a reader");
	assert.equal(open("epub", "reader", epub), 0, "ZotMax has nothing to show beside an EPUB without a reference");
	for (let i = 1; i <= 5; i++) assert.equal(open(`tab-${i}`), i, "once per reader, not at every look at its tab");
	assert.equal(env.prefStore[P + "setup.firstNote"], "");
	assert.equal(open("tab-6"), 5);
	assert.ok(doc);
	assert.deepEqual(env.errors, []);
});

test("links and the last sync time come from the literature note in the vault", async () => {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-panel-vault-"));
	let env = await setup({ [P + "obsidian.vaultPath"]: vault, [P + "obsidian.folder"]: "Zotero", [P + "obsidian.filenameFormat"]: "citekey" });
	let { item } = richPaper(env);
	let { doc, body } = dom();
	let render = () => env.section.onRender({ doc, body, item, setSectionSummary: () => {} });

	// Not synced yet
	render();
	await until(() => !sub(body, "status").querySelector("[data-zb-synced]").hidden, "the sync line");
	assert.equal(sub(body, "status").querySelector("[data-zb-synced]").textContent, "還沒有同步到 Obsidian。");
	assert.equal(body.querySelector("[data-zb-links]").hidden, true);

	await fsp.mkdir(path.join(vault, "Zotero", "全文"), { recursive: true });
	await fsp.writeFile(path.join(vault, "Zotero", "chen2024.md"), `---\nzotero_key: "library/${item.key}"\nnotion: "https://www.notion.so/page-1"\nfulltext: "[[Zotero/全文/chen2024]]"\nlast_synced: "2026-10-01T08:00:00Z"\n---\n`);
	await fsp.writeFile(path.join(vault, "Zotero", "全文", "chen2024.md"), "---\nfulltext_of: x\n---\n");
	render();
	await until(() => !body.querySelector("[data-zb-links]").hidden, "the links");
	let links = [...body.querySelectorAll("[data-zb-link]")];
	assert.deepEqual(links.map(l => [l.dataset.zbLink, l.textContent]), [["obsidian", "在 Obsidian 開啟筆記"], ["fulltext", "開啟全文筆記"], ["notion", "在 Notion 開啟"]]);
	assert.ok(sub(body, "keyPoints").contains(links[0]), "in 重點, like the note's links line");
	let local = new Date("2026-10-01T08:00:00Z");
	let p = n => String(n).padStart(2, "0");
	assert.equal(sub(body, "status").querySelector("[data-zb-synced]").textContent,
		`上次同步：${local.getFullYear()}-${p(local.getMonth() + 1)}-${p(local.getDate())} ${p(local.getHours())}:${p(local.getMinutes())}`);
	links[0].click();
	links[2].click();
	assert.deepEqual(env.launched, [`obsidian://open?vault=${encodeURIComponent(path.basename(vault))}&file=${encodeURIComponent("Zotero/chen2024")}`, "https://www.notion.so/page-1"]);
	// A stale render's links never land in a newer one
	render();
	render();
	await until(() => !body.querySelector("[data-zb-links]").hidden, "the links again");
	assert.equal(body.querySelectorAll("[data-zb-link]").length, 3);
	// 1.1.0: last_synced is a local date; shown as it is (no time, no shift to UTC)
	for (let line of ["last_synced: 2026-12-11", "last_synced: \"2026-12-11\""]) {
		await fsp.writeFile(path.join(vault, "Zotero", "chen2024.md"), `---\nzotero_key: "library/${item.key}"\nnotion: "https://www.notion.so/page-1"\nfulltext: "[[Zotero/全文/chen2024]]"\n${line}\n---\n`);
		render();
		await until(() => sub(body, "status").querySelector("[data-zb-synced]").textContent.includes("2026-12-11"), `the date of ${line}`);
		assert.equal(sub(body, "status").querySelector("[data-zb-synced]").textContent, "上次同步：2026-12-11", line);
	}
	assert.deepEqual(env.errors, []);
});

test("a plain notes folder: 「開啟筆記檔」 and 開啟全文筆記 open the Markdown files; not synced yet says 筆記資料夾", async () => {
	let folder = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-panel-folder-"));
	let env = await setup({ [P + "obsidian.vaultPath"]: folder, [P + "notes.app"]: "folder", [P + "obsidian.folder"]: "Zotero", [P + "obsidian.filenameFormat"]: "citekey" });
	let { item } = richPaper(env);
	let { doc, body } = dom();
	let render = () => env.section.onRender({ doc, body, item, setSectionSummary: () => {} });

	render();
	await until(() => !sub(body, "status").querySelector("[data-zb-synced]").hidden, "the sync line");
	let synced = sub(body, "status").querySelector("[data-zb-synced]");
	assert.equal(synced.textContent, "還沒有同步到筆記資料夾。");
	assert.equal(synced.firstElementChild.getAttribute("data-l10n-id"), "zotero-bridge-pane-not-synced-folder");
	assert.equal(body.querySelector("[data-zb-links]").hidden, true);

	await fsp.mkdir(path.join(folder, "Zotero", "全文"), { recursive: true });
	await fsp.writeFile(path.join(folder, "Zotero", "chen2024.md"), `---\nzotero_key: "library/${item.key}"\nfulltext: "[[Zotero/全文/chen2024]]"\nlast_synced: "2026-10-01T08:00:00Z"\n---\n`);
	await fsp.writeFile(path.join(folder, "Zotero", "全文", "chen2024.md"), "---\nfulltext_of: x\n---\n");
	render();
	await until(() => !body.querySelector("[data-zb-links]").hidden, "the links");
	let links = [...body.querySelectorAll("[data-zb-link]")];
	assert.deepEqual(links.map(l => [l.dataset.zbLink, l.textContent, l.getAttribute("data-l10n-id")]), [
		["file", "開啟筆記檔", "zotero-bridge-pane-link-file"], ["fulltext", "開啟全文筆記", "zotero-bridge-pane-link-fulltext"],
	]);
	assert.ok(!body.textContent.includes("Obsidian"), body.textContent);
	links[0].click();
	links[1].click();
	assert.deepEqual(env.launched, [{ file: path.join(folder, "Zotero", "chen2024.md") }, { file: path.join(folder, "Zotero", "全文", "chen2024.md") }]);
	assert.deepEqual(env.errors, []);
});

test("switching 筆記位置 between Obsidian vault and 一般資料夾 (same path) renders the panel again: no stale obsidian:// link", async () => {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-panel-app-"));
	let env = await setup({ [P + "obsidian.vaultPath"]: vault, [P + "obsidian.folder"]: "Zotero", [P + "obsidian.filenameFormat"]: "citekey" });
	let { item } = richPaper(env);
	let { doc, body } = dom();
	let props = { doc, body, item, setSectionSummary: () => {} };
	let refreshes = 0;
	env.section.onInit({ body, refresh: () => { refreshes++; env.section.onRender(props); } });
	await fsp.mkdir(path.join(vault, "Zotero"), { recursive: true });
	await fsp.writeFile(path.join(vault, "Zotero", "chen2024.md"), `---\nzotero_key: "library/${item.key}"\nlast_synced: "2026-10-01T08:00:00Z"\n---\n`);
	env.section.onRender(props);
	await until(() => !body.querySelector("[data-zb-links]").hidden, "the links");
	assert.equal(body.querySelector("[data-zb-link]").dataset.zbLink, "obsidian");
	env.Zotero.Prefs.set(P + "notes.app", "folder");
	await until(() => refreshes > 0, "a refresh after notes.app changed");
	await until(() => body.querySelector("[data-zb-link]") && body.querySelector("[data-zb-link]").dataset.zbLink === "file", "the file link");
	assert.equal(body.querySelector("[data-zb-link=obsidian]"), null);
	assert.deepEqual(env.errors, []);
});

test("shutdown: the section, the Notifier and pref observers and the stylesheet are gone", async () => {
	let env = await setup({}, { window: true });
	let link = env.window.document.getElementById("zotero-bridge-sidepanel-css");
	assert.ok(link, "stylesheet added to the main window");
	assert.match(link.getAttribute("href"), /content\/sidepanel\.css$/);
	assert.ok(fs.existsSync(path.join(ROOT, "content", "sidepanel.css")));
	let { item } = richPaper(env);
	let { doc, body } = dom();
	let before = env.observerCount();
	env.section.onInit({ body, refresh: () => {} });
	env.section.onRender({ doc, body, item, setSectionSummary: () => {} });
	assert.ok(env.observerCount() > before, "pref observers for the switches");
	assert.ok(env.notifiers.has("obs-zotero-bridge-panel"));
	await vm.runInContext("shutdown()", env.context);
	assert.deepEqual(env.unregistered, ["zotero-bridge-ai-note"]);
	assert.equal(env.notifiers.has("obs-zotero-bridge-panel"), false);
	assert.equal(env.observerCount(), 0, "no pref observer left");
	assert.equal(env.window.document.getElementById("zotero-bridge-sidepanel-css"), null);
	assert.deepEqual(env.errors, []);
});

test("狀態: a Chinese item whose data needs a look gets one line and a button that opens 中文文獻補強; quiet otherwise", async () => {
	let env = await setup({ [P + "features.version"]: 1 });
	let F = env.ZB.features;
	let messy = new env.MockItem("journalArticle", {
		title: "護理人員跌倒預防衛教之成效", date: "民國112年", publicationTitle: "護理雜誌", volume: "70(2)", pages: "４５－５６頁", language: "",
		creators: [{ name: "陳美玲、林小華", creatorType: "author" }],
	});
	let { doc, body } = dom();
	let render = item => env.section.onRender({ doc, body, item, setSectionSummary: () => {} });
	render(messy);
	let status = sub(body, "status");
	assert.equal(status.hidden, false);
	let line = status.querySelector("[data-zb-zhmeta]");
	assert.ok(line, "the 中文資料 line");
	assert.equal(line.dataset.zbZhmeta, "5");
	let label = line.querySelector("span");
	assert.equal(label.textContent, "中文資料：5 個地方要檢查");
	assert.equal(label.getAttribute("data-l10n-id"), "zotero-bridge-pane-zh-meta");
	assert.deepEqual(JSON.parse(label.getAttribute("data-l10n-args")), { count: 5 });
	assert.match(status.querySelector(".zb-sp-peek").textContent, /中文資料：5 個地方要檢查/, "visible while 狀態 is closed");
	let calls = [];
	env.ZB.zhMeta.run = async (items) => {
		calls.push(items.map(i => i.id));
		return { cancelled: true };
	};
	let button = line.querySelector("button[data-zb-action=zh-meta]");
	assert.equal(button.textContent, "檢查並修正…");
	button.click();
	assert.deepEqual(plain(calls), [[messy.id]]);
	assert.equal(button.getAttribute("aria-busy"), "true");
	await until(() => !button.hasAttribute("aria-busy"), "the button to come back");

	// Quiet: a clean Chinese item, an English item, the switch off
	for (let item of [
		new env.MockItem("journalArticle", { title: "加護病房護理人員之睡眠品質", date: "2020", publicationTitle: "長庚護理", volume: "31", issue: "1", pages: "1-12", language: "zh-TW",
			creators: [{ lastName: "王", firstName: "大明", creatorType: "author" }] }),
		new env.MockItem("journalArticle", { title: "Exercise and falls", date: "民國112年", pages: "45~56", creators: [{ name: "陳美玲、林小華", creatorType: "author" }] }),
	]) {
		render(item);
		assert.equal(body.querySelector("[data-zb-zhmeta]"), null);
		assert.doesNotMatch(body.textContent, /中文資料/);
	}
	F.setEnabled("zhMeta", false);
	render(messy);
	assert.equal(body.querySelector("[data-zb-zhmeta]"), null);
	assert.deepEqual(env.errors, []);
});

test("指導教授會議: the AI note's ⚠️ sentences with 想問老師 in 重點; ticking writes advisor.quoteFlags, unticking removes it", async () => {
	let env = await setup();
	let { ZB } = env;
	let { item, note } = richPaper(env);
	let { doc, body } = dom();
	let props = { doc, body, item, setSectionSummary: () => {} };
	let render = () => env.section.onRender(props);
	render();
	assert.equal(body.querySelector("[data-zb-quote-flags]"), null, "no ⚠️ line: no block");

	note.noteHTML = AI_HTML + "<h2>可引用的句子</h2><ul>"
		+ "<li>\"Falls decreased by 30%\" (p. 5) ✅</li>"
		+ "<li>\"Nurses led every session\" (p. 3) — 介入 ⚠️ 未在全文中找到</li>"
		+ `<li>"${"Adherence was high in both groups and stayed high. ".repeat(4).trim()}" ⚠️ 無全文可查證</li></ul>`;
	render();
	let block = body.querySelector("[data-zb-quote-flags]");
	assert.ok(block, "the block");
	assert.ok(block.closest('[data-zb-sub="keyPoints"]'), "inside 重點");
	assert.ok(block.compareDocumentPosition(body.querySelector("[data-zb-full-note]")) & 4, "before the full note");
	assert.equal(block.tagName.toLowerCase(), "details");
	assert.equal(block.open, false);
	assert.equal(block.querySelector("summary").textContent, "⚠️ 還沒查證的句子（2）");
	assert.match(block.textContent, /先自己回原文核對；核對後還是不確定，再勾「想問老師」，進度報告會列成候選問題（預設不勾）。/);
	let rows = [...block.querySelectorAll("li")];
	assert.equal(rows[0].querySelector("span").textContent, "Nurses led every session");
	assert.equal([...rows[1].querySelector("span").textContent].length, 121, "120 characters and an ellipsis");
	let boxes = [...block.querySelectorAll("input[type=checkbox]")];
	assert.ok(boxes.every(b => !b.checked), "nothing ticked");
	assert.equal(boxes[0].closest("label").textContent.trim(), "想問老師");

	boxes[0].checked = true;
	boxes[0].dispatchEvent(new doc.defaultView.Event("change"));
	let flags = JSON.parse(env.prefStore[P + "advisor.quoteFlags"]);
	assert.deepEqual(flags.map(f => [f.ref, f.hash, f.text]), [[`library/${item.key}`, ZB.advisor.hash("Nurses led every session"), "Nurses led every session"]]);
	assert.match(flags[0].at, /^\d{4}-\d{2}-\d{2}T/);
	render();
	assert.equal(body.querySelector("[data-zb-quote-flags] input[type=checkbox]").checked, true, "the pref is shown");
	let box = body.querySelector("[data-zb-quote-flags] input[type=checkbox]");
	box.checked = false;
	box.dispatchEvent(new doc.defaultView.Event("change"));
	assert.deepEqual(JSON.parse(env.prefStore[P + "advisor.quoteFlags"]), []);

	ZB.features.setEnabled("advisorMeeting", false);
	render();
	assert.equal(body.querySelector("[data-zb-quote-flags]"), null, "switched off: no block");
	assert.deepEqual(env.errors, []);
});

// ---------- 證據摘記 ----------

test("證據摘記 off: the panel's HTML is 1.3.1's to the byte", async () => {
	// fixtures/panel-1.3.1.html: this function run on ZotMax 1.3.1
	let env = await setup({ [P + "features.version"]: 1 });
	env.ZB.features.applyIdentity("complete");
	env.Zotero.Prefs.set(P + "feature.evidenceNotes", false);
	let { item } = richPaper(env);
	let { doc, body } = dom();
	env.section.onRender({ doc, body, item, setSectionSummary: () => {} });
	// 1.5.1: the 評讀表's row is as wide as the pane (appraisal-form.js); the rest is the same
	let width = " contain: inline-size;";
	assert.equal(body.innerHTML.split(width).length, 2);
	assert.equal(body.innerHTML.replace(width, "") + "\n", fs.readFileSync(path.join(__dirname, "fixtures", "panel-1.3.1.html"), "utf8"));
	assert.deepEqual(env.errors, []);
});

/** A panel of richPaper with 證據摘記 on and a real notes folder (vault: false for none). */
async function evidencePanel({ vault = true } = {}) {
	let folder = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-panel-"));
	let env = await setup(Object.assign({ [P + "feature.evidenceNotes"]: true }, vault ? { [P + "obsidian.vaultPath"]: folder } : {}));
	let paper = richPaper(env);
	let { doc, body } = dom();
	let refresh = () => {};
	env.section.onInit({ doc, body, item: paper.item, paneID: env.section.paneID, refresh: () => refresh() });
	let render = (item = paper.item) => env.section.onRender({ doc, body, item, setSectionSummary: () => {} });
	refresh = async () => render();
	render();
	let row = ann => body.querySelector(`[data-zb-evidence="library/${ann.key}"]`);
	return {
		env, folder, doc, body, render, row, ...paper,
		save: ann => row(ann).querySelector(".zb-sp-save"),
		form: ann => row(ann).querySelector(".zb-sp-evidence"),
		button: (ann, text) => [...row(ann).querySelectorAll(".zb-sp-evidence button")].find(b => b.textContent === text),
		notes: () => { try { return fs.readdirSync(path.join(folder, "ZotMax", "Records")).map(f => path.join(folder, "ZotMax", "Records", f)); } catch (e) { return []; } },
	};
}

function write(area, text) {
	area.focus();
	area.value = text;
	area.dispatchEvent(new area.ownerDocument.defaultView.Event("input", { bubbles: true }));
}

function key(target, name, over = {}) {
	let ev = new target.ownerDocument.defaultView.KeyboardEvent("keydown", Object.assign({ key: name, bubbles: true, cancelable: true }, over));
	target.dispatchEvent(ev);
	return ev;
}

test("存證據: a highlight becomes a note with the student's sentence, the quote and the way back; opened again it is changed in place", async () => {
	let p = await evidencePanel();
	let { doc, red } = p;
	let save = p.save(red);
	assert.equal(save.textContent, "存證據");
	assert.equal(save.getAttribute("aria-label"), "存成證據摘記：Single site only");
	assert.equal(p.row(red).querySelector(".zb-sp-ann").textContent, "Single site onlyp. 7", "the highlight itself is as before");
	save.click();
	let area = p.form(red).querySelector("textarea");
	assert.equal(doc.activeElement, area);
	assert.equal(doc.querySelector(`label[for="${area.id}"]`).textContent, "這段能支持什麼？有什麼限制？");
	assert.equal(p.form(red).querySelector("select"), null, "one project: nothing to choose (自動分類 is none)");
	assert.equal(p.save(red).getAttribute("aria-expanded"), "true");

	// Nothing written yet: said in the form
	p.button(red, "儲存").click();
	await until(() => p.form(red).querySelector("[role=alert]").textContent, "the message");
	assert.equal(p.form(red).querySelector("[role=alert]").textContent, "先寫一句自己的話，再按「儲存」。");
	assert.deepEqual(p.notes(), []);

	area = p.form(red).querySelector("textarea");
	write(area, "只有一家醫院，不能推到社區");
	key(area, "Enter", { ctrlKey: true });
	await until(() => !p.form(red), "saved");
	assert.equal(p.save(red).textContent, "✓ 已存");
	assert.equal(p.save(red).getAttribute("aria-label"), "已存成證據摘記，可以修改：Single site only");
	assert.equal(doc.activeElement, p.save(red));
	assert.equal(p.notes().length, 1);
	let [file] = p.notes();
	let r = records.parse(fs.readFileSync(file, "utf8"));
	assert.deepEqual([r.type, r.project, r.name, r.text, r.quote, r.page, r.source, r.paper, r.annotation, r.uri], ["evidence", "library/collections/COL9", "碩論",
		"只有一家醫院，不能推到社區", "Single site only", "7", `library/${p.item.key}`, "Chen（2024）", red.key,
		`zotero://open-pdf/library/items/${p.pdf.key}?page=7&annotation=${red.key}`]);

	// The student adds to the note in another app; the panel, drawn anew, knows it and changes the sentence only
	fs.appendFileSync(file, "\n自己加的一段。\n");
	p.render();
	await until(() => p.save(red).textContent === "✓ 已存", "known after a redraw");
	p.save(red).click();
	assert.equal(p.form(red).querySelector("textarea").value, "只有一家醫院，不能推到社區");
	assert.ok(p.button(red, "打開筆記"));
	write(p.form(red).querySelector("textarea"), "只有一家醫院");
	p.button(red, "儲存").click();
	await until(() => !p.form(red), "changed");
	assert.deepEqual(p.notes(), [file], "the same note");
	let text = fs.readFileSync(file, "utf8");
	assert.equal(records.parse(text).text, "只有一家醫院");
	assert.match(text, /自己加的一段。\n$/);

	// Deleted by hand meanwhile: said, and the next 「儲存」 makes a new note
	p.save(red).click();
	fs.unlinkSync(file);
	p.button(red, "儲存").click();
	await until(() => p.form(red).querySelector("[role=alert]").textContent, "gone");
	assert.match(p.form(red).querySelector("[role=alert]").textContent, /^還沒存：找不到這則證據摘記的檔案/);
	p.button(red, "儲存").click();
	await until(() => !p.form(red), "saved anew");
	assert.equal(p.notes().length, 1);
	assert.deepEqual(p.env.errors, []);
});

test("存證據: a note edited in Obsidian meanwhile is shown as it is now, never overwritten unseen; its own project there stays", async () => {
	let p = await evidencePanel();
	let { red } = p;
	p.save(red).click();
	write(p.form(red).querySelector("textarea"), "第一版");
	p.button(red, "儲存").click();
	await until(() => !p.form(red), "saved");
	let [file] = p.notes();
	let edit = (from, to) => fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(from, to));
	// Edited there, and filed under a project made there; the panel isn't drawn again
	edit("\n第一版\n", "\n在 Obsidian 改的第二版\n");
	edit(/zm_project: .*/, 'zm_project: "local-abcd"');
	edit(/zm_name: .*/, 'zm_name: "期末報告"');
	p.save(red).click();
	await until(() => p.form(red).querySelector("textarea").value === "在 Obsidian 改的第二版", "the sentence of the note");
	assert.equal(p.form(red).querySelector("textarea").selectionStart, "在 Obsidian 改的第二版".length, "the caret at its end");
	let select = p.form(red).querySelector("select");
	assert.deepEqual([select.selectedOptions[0].textContent, select.value], ["期末報告", "local-abcd"]);
	// Edited again while the form is open: said, then the student decides
	edit("\n在 Obsidian 改的第二版\n", "\n第三版\n");
	write(p.form(red).querySelector("textarea"), "這裡寫的");
	p.button(red, "儲存").click();
	await until(() => p.form(red).querySelector("[role=alert]").textContent, "the message");
	assert.match(p.form(red).querySelector("[role=alert]").textContent, /^還沒存：這段已經有一則證據摘記，現在寫的是「第三版」。/);
	assert.equal(p.form(red).querySelector("textarea").value, "這裡寫的");
	assert.equal(records.parse(fs.readFileSync(file, "utf8")).text, "第三版");
	p.button(red, "儲存").click();
	await until(() => !p.form(red), "replaced");
	let r = records.parse(fs.readFileSync(file, "utf8"));
	assert.deepEqual([r.text, r.project, r.name, p.notes().length], ["這裡寫的", "local-abcd", "期末報告", 1]);
	assert.deepEqual(p.env.errors, []);
});

test("存證據: an image has no quote and starts from the student's comment; a paper in two projects asks which one; one in none says what to do", async () => {
	let p = await evidencePanel();
	let { env, image, item } = p;
	env.addCollection(10, "跌倒", 9);
	env.addCollection(11, "計畫案");
	item.collections = [5, 3, 9, 10, 11];
	p.save(image).click();
	assert.equal(p.form(image).querySelector("textarea").value, "Figure 2: forest plot", "the comment is the student's own words");
	let select = p.form(image).querySelector("select");
	assert.deepEqual([...select.options].map(o => o.textContent), ["碩論/跌倒", "計畫案"], "not 碩論, which holds 跌倒, nor 自動分類");
	assert.equal(select.value, "library/collections/COL10", "the deepest first");
	// The collection open in the main window comes first
	p.button(image, "取消").click();
	env.Zotero.getActiveZoteroPane = () => ({ getSelectedCollections: () => [env.Zotero.Collections.get(11)] });
	p.save(image).click();
	select = p.form(image).querySelector("select");
	assert.equal(select.value, "library/collections/COL11");
	select.value = "library/collections/COL10";
	select.dispatchEvent(new (p.doc.defaultView.Event)("change"));
	p.button(image, "儲存").click();
	await until(() => !p.form(image), "saved");
	let r = records.parse(fs.readFileSync(p.notes()[0], "utf8"));
	assert.deepEqual([r.project, r.quote, r.text], ["library/collections/COL10", "", "Figure 2: forest plot"]);

	item.collections = [5];
	p.save(p.red).click();
	write(p.form(p.red).querySelector("textarea"), "單一醫院");
	p.button(p.red, "儲存").click();
	await until(() => p.form(p.red).querySelector("[role=alert]").textContent, "no project");
	assert.match(p.form(p.red).querySelector("[role=alert]").textContent, /^這篇文獻還沒放進研究專案/);
	// Put into one now: the same form saves
	item.collections = [5, 9];
	p.button(p.red, "儲存").click();
	await until(() => !p.form(p.red), "saved after all");
	assert.equal(p.notes().length, 2);
	assert.deepEqual(env.errors, []);
});

test("存證據: what is being typed survives the panel being drawn again; Esc and 取消 put it away; no notes folder and 「否」 keep the form", async () => {
	let p = await evidencePanel();
	let { doc, red, yellow } = p;
	p.save(red).click();
	let area = p.form(red).querySelector("textarea");
	write(area, "單一醫");
	area.setSelectionRange(1, 1);
	p.render();
	assert.equal(p.form(red).querySelector("textarea"), area, "not replaced under the student's hands");
	assert.equal(doc.activeElement, area);
	// The focus somewhere else: drawn again, the text is still there. Another paper and back, too
	area.blur();
	p.render();
	assert.equal(p.form(red).querySelector("textarea").value, "單一醫");
	let other = new p.env.MockItem("journalArticle", { title: "Other" });
	p.render(other);
	assert.equal(p.body.querySelector(".zb-sp-evidence"), null);
	p.render();
	area = p.form(red).querySelector("textarea");
	assert.equal(area.value, "單一醫");
	// Keys of an input method are not ours
	area.focus();
	assert.equal(key(area, "Escape", { isComposing: true }).defaultPrevented, false);
	assert.ok(p.form(red));
	assert.equal(key(area, "Escape").defaultPrevented, true);
	assert.equal(p.form(red), null);
	assert.equal(doc.activeElement, p.save(red));
	p.save(yellow[0]).click();
	p.button(yellow[0], "取消").click();
	assert.equal(p.form(yellow[0]), null);
	assert.deepEqual(p.notes(), []);

	// Zotero only: asks for a place once; 「否」 leaves the text where it is
	let z = await evidencePanel({ vault: false });
	let asked = 0;
	z.env.ZB.main.notesPlace = async () => { asked++; return null; };
	z.save(z.red).click();
	write(z.form(z.red).querySelector("textarea"), "單一醫院");
	z.button(z.red, "儲存").click();
	await until(() => asked === 1 && !z.form(z.red).hasAttribute("aria-busy"), "asked");
	assert.equal(z.form(z.red).querySelector("textarea").value, "單一醫院");
	assert.equal(z.form(z.red).querySelector("[role=alert]").textContent, "");
	assert.deepEqual([...p.env.errors, ...z.env.errors], []);
});
