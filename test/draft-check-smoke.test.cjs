// 草稿綜整健檢 (content/draft-check.js) through the real plugin in a mocked Zotero: the drafts in 40 寫作 (ZotMax's own
// notes and folders left out), only the user's paragraphs, the draft never written, the note under 40 寫作/草稿健檢 (and
// 寫作/草稿健檢 when flat), 忽略這一項 kept across runs, pasted text without a vault (copied, no file), the included list of
// a chosen review, the dialog, and the feature switch.
// The mock environment is copied from test/search-validation-smoke.test.cjs and test/progress-report-smoke.test.cjs.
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

function makeEnv({ prefs, dataDir }) {
	let items = new Map();
	let nextID = 100;
	let descriptions = [];
	let errors = [];
	let clipboard = [];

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
		getCollections() { return []; }
		getAttachments() { return []; }
		getNotes() { return []; }
		async saveTx() { return this.id; }
	}

	let collections = new Map();
	let prefStore = Object.assign({ [P + "obsidian.structure"]: "organized", [P + "obsidian.layout"]: "classic" }, prefs);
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
		launchURL: () => {},
		Utilities: { Internal: { copyTextToClipboard: (t) => { clipboard.push(t); } } },
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			exists: id => items.has(id),
			getByLibraryAndKey: (libraryID, key) => [...items.values()].find(i => i.libraryID === libraryID && i.key === key) || false,
			getAll: async () => [...items.values()],
		},
		Libraries: { userLibraryID: 1, get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null, getLibraryIDFromGroupID: () => null },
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
		read: async (p, opts = {}) => {
			let buf = await fsp.readFile(p);
			return new Uint8Array(opts.maxBytes == null ? buf : buf.subarray(0, opts.maxBytes));
		},
		getChildren: async p => (await fsp.readdir(p)).map(name => path.join(p, name)),
		stat: async (p) => {
			let st = await fsp.stat(p);
			return { type: st.isDirectory() ? "directory" : "regular", size: st.size, lastModified: st.mtimeMs };
		},
	};
	let PathUtils = { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) };
	let context = vm.createContext({
		Zotero, IOUtils, PathUtils, console, TextDecoder, TextEncoder, URL, URLSearchParams,
		fetch: async () => { throw new Error("no network expected"); },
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
	return { context, Zotero, MockItem, items, descriptions, errors, clipboard, prefStore, window, addCollection };
}

async function setup(opts = {}) {
	let vault = opts.noVault ? "" : await fsp.mkdtemp(path.join(os.tmpdir(), "zb-draftcheck-"));
	let dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-draftcheck-data-"));
	// The topic bot's background runs stay off (a saved bot would start one)
	let env = makeEnv({ dataDir, prefs: Object.assign({ [P + "topicBot.autoRun"]: false }, vault ? { [P + "obsidian.vaultPath"]: vault, [P + "obsidian.folder"]: "Zotero" } : {}, opts.prefs) });
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	let ZB = env.context.ZB;
	// Loaded by bootstrap.js once its SCRIPTS list has it; load it here otherwise
	if (!ZB.draftCheck) env.context.Services.scriptloader.loadSubScript(ROOT_URI + "content/draft-check.js");
	ZB.draftCheck.runtime.now = () => new Date(2026, 11, 2, 9, 30);
	// The question after a check from the form: 「打開結果」 with opts.openResult, else 「關閉」
	let offers = [];
	ZB.draftCheck.runtime.offerOpen = message => offers.push(message) && !!opts.openResult;
	let write = (rel, text, mtime) => {
		let file = path.join(vault, ...rel.split("/"));
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text);
		if (mtime) fs.utimesSync(file, mtime, mtime);
		return file;
	};
	return Object.assign(env, { vault, ZB, dc: ZB.draftCheck, write, offers });
}

// Literature notes as a sync writes them (only the keys the check reads)
function literature(env, folder) {
	let note = (name, fm) => env.write(`${folder}/${name}.md`, `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n")}\n---\n\n# ${name}\n`);
	note("wang2020", { title: "Exercise and falls", authors: ["Wang, Xiaoming"], year: 2020, citekey: "wang2020", zotero_key: "library/WANG2020", evidence_level: "3" });
	note("chen2019", { title: "Education for families", authors: ["Chen, Mei"], year: 2019, citekey: "chen2019", zotero_key: "library/CHEN2019", evidence_level: "2", appraisal_verified: true });
	note("lin2021", { title: "Ward environment", authors: ["Lin, Da"], year: 2021, citekey: "lin2021", zotero_key: "library/LIN2021", evidence_level: "1", appraisal_verified: true });
	note("wxm2021", { title: "長者運動介入", authors: ["王小明"], year: 2021, zotero_key: "library/WXM2021", evidence_level: "4" });
}

const CHAPTER = [
	"---", "title: 第二章", "---", "",
	"# 第二章 文獻探討", "",
	"運動介入可以降低住院老人的跌倒次數 [@wang2020]。", "",
	"家屬衛教可以提升照顧知識 [@chen2019]。", "",
	"病房環境改善也有幫助 [@lin2021]。", "",
	"## 小結", "",
	"三篇研究都已證實介入有效 [@wang2020; @chen2019; @lin2021]，然而族群不同。", "",
].join("\n");

const AI_DRAFT = [
	"---", "type: review-draft", "---", "",
	"# 文獻探討草稿", "",
	"%% zotero-bridge:start — 此區塊由 ZotMax 自動產生，重新產生會覆寫 %%",
	"AI 寫的第一段 [@wang2020]。", "",
	"AI 寫的第二段 [@chen2019]。",
	"%% zotero-bridge:end %%", "",
	"我自己寫的段落，引用王小明（2021）。", "",
	"%% 備註：還要補 %%", "",
	"我自己寫的第二段。", "",
].join("\n");

test("organized vault: the drafts in 40 寫作, only the user's paragraphs, the draft unchanged, the note in 40 寫作/草稿健檢, 忽略 kept across runs", async () => {
	let env = await setup({});
	literature(env, "Zotero/10 文獻");
	let chapter = env.write("Zotero/40 寫作/第二章.md", CHAPTER, new Date(2026, 10, 30));
	env.write("Zotero/40 寫作/文獻探討/草稿.md", AI_DRAFT, new Date(2026, 10, 20));
	// ZotMax's own notes and folders are not drafts
	env.write("Zotero/40 寫作/進度報告/2026-11-01.md", "# 進度報告\n\n本期 [@wang2020]。\n");
	env.write("Zotero/40 寫作/決策紀錄.md", "---\ntype: advisor-decisions\n---\n\n# 決策紀錄\n");
	env.write("Zotero/40 寫作/.hidden.md", "x");
	env.write("Zotero/40 寫作/圖.png", "png");
	let infos = [];
	let choose = null;
	env.dc.runtime.dialog = (info) => {
		infos.push(info);
		return choose(info);
	};
	choose = info => ({ source: "vault", draft: info.drafts[0], review: null });
	let before = fs.readFileSync(chapter);
	let out = await env.dc.open(env.window);
	let info = infos[0];
	assert.deepEqual(plain(info.drafts.map(d => d.relPath)), ["Zotero/40 寫作/第二章.md", "Zotero/40 寫作/文獻探討/草稿.md"], "newest first");
	assert.deepEqual(plain(info.reviews), []);
	assert.equal(info.runLength, 3);
	assert.equal(info.vault, true);
	assert.equal(info.folder, "40 寫作");

	assert.deepEqual(fs.readFileSync(chapter), before, "the draft's bytes are unchanged");
	assert.equal(out.relPath, "Zotero/40 寫作/草稿健檢/第二章 健檢.md");
	let notePath = path.join(env.vault, "Zotero", "40 寫作", "草稿健檢", "第二章 健檢.md");
	let note = fs.readFileSync(notePath, "utf8");
	assert.match(note, /^type: "draft-check"$/m);
	assert.match(note, /^draft_link: "\[\[Zotero\/40 寫作\/第二章\]\]"$/m);
	assert.match(note, /^checked_at: "2026-12-0\dT\d\d:30:00\.000Z"$/m);
	assert.ok(note.includes("2026-12-02 09:30"), "the local time in the info line");
	assert.match(note, /^paragraphs: 4$/m);
	assert.match(note, /^citations: 6$/m);
	assert.ok(note.includes("### 第 1–3 段 · 連續單篇引用"));
	assert.ok(!note.includes("用語可能比證據強"), "證實 in 4: Lin 2021 is CEBM 1 and verified; 然而 there too");
	assert.equal(env.offers.at(-1), "草稿健檢：4 段、6 個引用，待看 1 項（已忽略 0 項）。\n已存到 Zotero/40 寫作/草稿健檢/第二章 健檢.md");
	assert.deepEqual(env.errors, []);

	// The user ticks 忽略 on the run and reruns: it stays ignored, the user's notes stay
	let id = out.result.findings.find(f => f.kind === "single").id;
	fs.writeFileSync(notePath, note.replace(`- [ ] 忽略這一項 %%dc:${id}%%`, `- [x] 忽略這一項 %%dc:${id}%%`).replace("## ✍️ 我的筆記\n", "## ✍️ 我的筆記\n下週問老師\n"));
	let again = await env.dc.open(env.window);
	assert.equal(again.ignored, 1);
	let note2 = fs.readFileSync(notePath, "utf8");
	assert.match(note2, /^findings_ignored: 1$/m);
	assert.ok(note2.includes("> [!note]- 已忽略（1）"));
	assert.ok(note2.includes("下週問老師"));
	assert.deepEqual(fs.readFileSync(chapter), before);
	assert.match(env.offers.at(-1), /待看 \d+ 項（已忽略 1 項）/);

	// The draft with an AI region: only the user's two paragraphs are numbered
	choose = info2 => ({ source: "vault", draft: info2.drafts.find(d => d.name === "草稿"), review: null });
	let ai = await env.dc.open(env.window);
	assert.deepEqual(plain(ai.result.paragraphs.map(p => [p.n, p.text])), [[1, "我自己寫的段落，引用王小明（2021）。"], [2, "我自己寫的第二段。"]]);
	assert.equal(ai.result.matched, 1, "王小明（2021） is matched by first author + year");
	assert.equal(ai.relPath, "Zotero/40 寫作/草稿健檢/草稿 健檢.md");
	assert.ok(fs.existsSync(path.join(env.vault, "Zotero", "40 寫作", "草稿健檢", "草稿 健檢.md")));
	assert.deepEqual(env.errors, []);
});

test("a health note of another draft with the same name keeps its file", async () => {
	let env = await setup({});
	literature(env, "Zotero/10 文獻");
	env.write("Zotero/40 寫作/第二章.md", CHAPTER, new Date(2026, 10, 30));
	env.write("Zotero/40 寫作/文獻探討/第二章.md", "另一份第二章 [@wang2020]。\n", new Date(2026, 10, 1));
	env.dc.runtime.dialog = info => ({ source: "vault", draft: info.drafts[0], review: null });
	await env.dc.open(env.window);
	env.dc.runtime.dialog = info => ({ source: "vault", draft: info.drafts[1], review: null });
	let out = await env.dc.open(env.window);
	assert.equal(out.relPath, "Zotero/40 寫作/草稿健檢/文獻探討－第二章 健檢.md");
	let first = fs.readFileSync(path.join(env.vault, "Zotero", "40 寫作", "草稿健檢", "第二章 健檢.md"), "utf8");
	assert.match(first, /^draft_link: "\[\[Zotero\/40 寫作\/第二章\]\]"$/m, "untouched");
});

test("a note the user wrote with the health note's name is not taken over; a third same-named draft gets its full path", async () => {
	let env = await setup({});
	literature(env, "Zotero/10 文獻");
	env.write("Zotero/40 寫作/第二章.md", CHAPTER, new Date(2026, 10, 30));
	let mine = "# 第二章 健檢\n\n我自己的檢查清單。\n";
	env.write("Zotero/40 寫作/草稿健檢/第二章 健檢.md", mine);
	env.write("Zotero/40 寫作/草稿健檢/40 寫作－第二章 健檢.md", "---\ntype: draft-check\ndraft_link: \"[[Zotero/別處/40 寫作/第二章]]\"\n---\n");
	env.dc.runtime.dialog = info => ({ source: "vault", draft: info.drafts[0], review: null });
	let out = await env.dc.open(env.window);
	assert.equal(out.relPath, "Zotero/40 寫作/草稿健檢/Zotero－40 寫作－第二章 健檢.md");
	assert.equal(fs.readFileSync(path.join(env.vault, "Zotero", "40 寫作", "草稿健檢", "第二章 健檢.md"), "utf8"), mine, "untouched");
	assert.deepEqual(env.errors, []);
});

test("pasted APA text without a vault: the note is copied, no file; evidence checks skipped", async () => {
	let env = await setup({ noVault: true });
	let infos = [];
	env.dc.runtime.dialog = (info) => {
		infos.push(info);
		return { source: "paste", text: "Wang 等人（2020）指出運動有效。\n陳美玲（2019）發現衛教有用。\n另一研究 (Lin, 2021) 證實環境改善。\n\n", review: null, runLength: 3 };
	};
	let out = await env.dc.open(env.window);
	assert.deepEqual(plain(infos[0].drafts), []);
	assert.equal(infos[0].vault, false);
	assert.equal(out.relPath, "");
	assert.equal(env.clipboard.length, 1);
	assert.match(env.clipboard[0], /^---\ntype: "draft-check"\ndraft_name: "貼上的文字 2026-12-02"\ndraft_link: ""/);
	assert.ok(env.clipboard[0].includes("沒有筆記資料夾，無法對照文獻的證據等級和納入清單。"));
	assert.ok(env.clipboard[0].includes("### 第 1–3 段 · 連續單篇引用"));
	assert.ok(env.clipboard[0].includes("### 第 1–2 段 · 段落以作者開頭"));
	assert.ok(!env.clipboard[0].includes("用語可能比證據強"));
	assert.equal(env.descriptions.at(-1), "草稿健檢：3 段、3 個引用，待看 2 項（已忽略 0 項）。\n沒有筆記資料夾：健檢結果已複製成 Markdown。");
	assert.deepEqual(env.errors, []);
});

test("flat layout: 寫作 and Drafts are read, the note goes to 寫作/草稿健檢; pasted text with a vault is matched and saved", async () => {
	let env = await setup({ prefs: { [P + "obsidian.structure"]: "flat" } });
	literature(env, "Zotero");
	env.write("Zotero/寫作/章節.md", CHAPTER, new Date(2026, 10, 30));
	env.write("Zotero/Drafts/舊草稿.md", "舊的段落 [@wang2020]。\n", new Date(2026, 9, 1));
	env.write("Zotero/寫作/草稿健檢/舊 健檢.md", "---\ntype: draft-check\n---\n");
	let infos = [];
	env.dc.runtime.dialog = (info) => {
		infos.push(info);
		return { source: "vault", draft: info.drafts[0], review: null };
	};
	let out = await env.dc.open(env.window);
	assert.deepEqual(plain(infos[0].drafts.map(d => d.relPath)), ["Zotero/寫作/章節.md", "Zotero/Drafts/舊草稿.md"]);
	assert.equal(infos[0].folder, "寫作");
	assert.equal(out.relPath, "Zotero/寫作/草稿健檢/章節 健檢.md");
	assert.ok(fs.existsSync(path.join(env.vault, "Zotero", "寫作", "草稿健檢", "章節 健檢.md")));
	env.dc.runtime.dialog = () => ({ source: "paste", text: "王小明（2021）證實運動有效。", review: null });
	let pasted = await env.dc.open(env.window);
	assert.equal(pasted.relPath, "Zotero/寫作/草稿健檢/貼上的文字 2026-12-02 健檢.md");
	assert.equal(pasted.result.matched, 1);
	assert.equal(pasted.result.findings[0].kind, "overclaim");
	assert.deepEqual(env.clipboard, []);
});

test("a chosen review flags a cited paper outside its full-text included list", async () => {
	let env = await setup({});
	literature(env, "Zotero/10 文獻");
	env.write("Zotero/40 寫作/第二章.md", CHAPTER, new Date(2026, 10, 30));
	env.write("Zotero/30 評讀與綜整/跌倒預防 SR.md", "---\ntitle: \"跌倒預防 SR\"\ntype: \"review-screening\"\nzotero_collection: \"library/collections/COLL1\"\n---\n\n# 跌倒預防 SR\n");
	env.write("Zotero/30 評讀與綜整/別的筆記.md", "---\ntype: note\n---\n");
	let papers = [
		new env.MockItem("journalArticle", { key: "WANG2020", tags: ["篩選/全文/納入"] }),
		new env.MockItem("journalArticle", { key: "CHEN2019", tags: ["篩選/全文/排除"] }),
		new env.MockItem("journalArticle", { key: "LIN2021", tags: ["篩選/全文/納入"] }),
	];
	env.addCollection(1, "跌倒預防 SR", papers);
	let infos = [];
	env.dc.runtime.dialog = (info) => {
		infos.push(info);
		return { source: "vault", draft: info.drafts[0], review: info.reviews[0] };
	};
	let out = await env.dc.open(env.window);
	assert.deepEqual(plain(infos[0].reviews), [{ title: "跌倒預防 SR", collectionKey: "library/collections/COLL1", relPath: "Zotero/30 評讀與綜整/跌倒預防 SR.md" }]);
	let off = out.result.findings.filter(f => f.kind === "offList");
	assert.deepEqual(plain(off.map(f => f.paras[0])), [2, 4]);
	assert.equal(off[0].question, "第 2 段引用的 @chen2019 不在「跌倒預防 SR」的納入清單裡：它在這段是背景，還是當作證據？");
	let note = fs.readFileSync(path.join(env.vault, "Zotero", "40 寫作", "草稿健檢", "第二章 健檢.md"), "utf8");
	assert.match(note, /^included_review: "跌倒預防 SR"$/m);
	assert.deepEqual(env.errors, []);
});

test("the dialog: strings, defaults, the run length saved to the pref, 開始檢查 with pasted text", async () => {
	let env = await setup({});
	literature(env, "Zotero/10 文獻");
	env.write("Zotero/30 評讀與綜整/跌倒預防 SR.md", "---\ntitle: \"跌倒預防 SR\"\ntype: \"review-screening\"\nzotero_collection: \"library/collections/COLL9\"\n---\n");
	let doc = env.window.document;
	let done = env.dc.open(env.window);
	let dialog = null;
	for (let i = 0; i < 200 && !(dialog = doc.querySelector("dialog")); i++) await new Promise(r => setTimeout(r, 2));
	assert.ok(dialog, "the dialog opened");
	let text = dialog.textContent;
	assert.ok(text.startsWith("草稿綜整健檢"));
	assert.ok(text.includes("ZotMax 只看寫法的形狀：連續幾段各只引用一篇、多篇引用卻沒有比較、用語比證據強、引用不在納入清單。每一項只問一個問題，不改你的草稿，也不判斷內容對錯。不呼叫 AI，也不連網。"));
	assert.ok(text.includes("筆記資料夾裡的草稿"));
	assert.ok(text.includes("「40 寫作」裡還沒有草稿。"));
	assert.ok(text.includes("貼上文字（例如從 Word 複製）"));
	assert.ok(text.includes("對照的納入清單"));
	assert.ok(text.includes("選了回顧專案，會列出引用了、但不在它全文納入清單裡的文獻。"));
	assert.ok(text.includes("連續段每段只引用一篇時提醒"));
	let [vaultRadio, pasteRadio] = [...dialog.querySelectorAll("input[type=radio]")];
	assert.equal(vaultRadio.disabled, true);
	assert.equal(pasteRadio.checked, true, "paste is the default without a draft");
	assert.equal(dialog.querySelector("textarea").getAttribute("placeholder"), "貼上要檢查的段落；每一行算一段。");
	let selects = [...dialog.querySelectorAll("select")];
	assert.deepEqual([...selects[1].options].map(o => o.textContent), ["不對照", "跌倒預防 SR"]);
	assert.equal(selects[1].value, "0", "the only review is chosen");
	let button = label => [...dialog.querySelectorAll("button")].find(b => b.textContent === label);
	assert.equal(button("開始檢查").disabled, true, "nothing pasted yet");
	let run = dialog.querySelector("input[type=number]");
	assert.equal(run.value, "3");
	run.value = "15";
	run.dispatchEvent(new env.window.Event("change"));
	assert.equal(run.value, "10");
	assert.equal(env.prefStore[P + "draftCheck.runLength"], "10");
	run.value = "2";
	run.dispatchEvent(new env.window.Event("change"));
	assert.equal(env.prefStore[P + "draftCheck.runLength"], "2");
	let area = dialog.querySelector("textarea");
	area.value = "第一段 [@wang2020]\n第二段 [@chen2019]";
	area.dispatchEvent(new env.window.Event("input"));
	assert.equal(button("開始檢查").disabled, false);
	button("開始檢查").click();
	let out = await done;
	assert.equal(doc.querySelector("dialog"), null, "removed");
	assert.equal(out.result.runLength, 2);
	assert.deepEqual(plain(out.result.findings.map(f => f.kind)), ["single"]);
	assert.match(out.relPath, /^Zotero\/40 寫作\/草稿健檢\/貼上的文字 2026-12-02 健檢\.md$/);
	assert.deepEqual(env.errors, [], "the review's collection is gone: the included list is skipped, not an error");

	// Cancel resolves null and writes nothing
	let again = env.dc.open(env.window);
	for (let i = 0; i < 200 && !(dialog = doc.querySelector("dialog")); i++) await new Promise(r => setTimeout(r, 2));
	[...dialog.querySelectorAll("button")].find(b => b.textContent === "取消").click();
	assert.equal(await again, null);
});

test("feature off: notifyFeatureOff, no dialog", async () => {
	let env = await setup({});
	let off = [];
	let isEnabled = env.ZB.features.isEnabled;
	env.ZB.features.isEnabled = id => (id === "draftCheck" ? false : isEnabled(id));
	env.ZB.main.notifyFeatureOff = id => off.push(id);
	env.dc.runtime.dialog = () => { throw new Error("no dialog"); };
	assert.equal(await env.dc.open(env.window), null);
	assert.deepEqual(off, ["draftCheck"]);
	assert.equal(env.window.document.querySelector("dialog"), null);
});

test("after a check from the form: 「打開結果」 opens the saved note; 「關閉」 and pasted text without a folder don't", async () => {
	for (let openResult of [true, false]) {
		let env = await setup({ openResult });
		literature(env, "Zotero/10 文獻");
		env.write("Zotero/40 寫作/第二章.md", CHAPTER, new Date(2026, 10, 30));
		let opened = [];
		env.ZB.main.openNote = (settings, relPath) => opened.push(relPath);
		env.dc.runtime.dialog = info => ({ source: "vault", draft: info.drafts[0], review: null });
		let out = await env.dc.open(env.window);
		assert.equal(env.offers.length, 1);
		assert.match(env.offers[0], /^草稿健檢：4 段.*\n已存到 /);
		assert.deepEqual(plain(opened), openResult ? [out.relPath] : []);
	}
	let env = await setup({ noVault: true, openResult: true });
	env.dc.runtime.dialog = () => ({ source: "paste", text: "王小明（2021）證實運動有效。", review: null });
	await env.dc.open(env.window);
	assert.deepEqual(plain(env.offers), []);
});
