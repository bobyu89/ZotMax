// Citation searching through the real plugin in a mocked Zotero: OpenAlex lookups for the included
// studies of a review, the Obsidian candidate note + CSV, importing the checked candidates with
// Zotero's identifier lookup (Zotero.Translate.Search), and the PRISMA "other methods" column.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const { work, openAlexMock } = require("./openalex-mock.cjs");

const ROOT = path.join(__dirname, "..");
const ROOT_URI = "file://" + ROOT + "/";
// Objects from the plugin's vm context compare by value
const same = (actual, expected, message) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, message);

// The parts of Zotero, Gecko and the plugin scope that citation searching touches (from screening-smoke)
function makeEnv({ prefs, fetch, confirm = () => true, lookup = {}, confirmEx = () => 1 }) {
	let items = new Map();
	let nextID = 100;
	let menus = [];
	let progressLines = [];
	let descriptions = [];
	let errors = [];
	let confirms = [];
	let translations = [];
	let confirmExCalls = [];
	// 勾選清單 windows (checklist.xhtml in a DOM) and what was opened (main.openNote)
	let dialogs = [];
	let launched = [];
	let mainWindow = {
		openDialog(url, name, features) {
			assert.equal(url, "chrome://zotero-bridge/content/checklist.xhtml");
			let dom = new JSDOM(fs.readFileSync(path.join(ROOT, "content", "checklist.xhtml"), "utf8"), { contentType: "application/xml" });
			dialogs.push(dom.window);
			return dom.window;
		},
	};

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
	// The suites below were written for the flat vault layout; vault-layout-smoke covers the organized one
	let prefStore = Object.assign({ "extensions.zotero-bridge.obsidian.structure": "flat" }, prefs);
	let activeCollection = null;
	let Zotero = {
		Prefs: { get: k => prefStore[k], set: (k, v) => { prefStore[k] = v; }, clear: (k) => { delete prefStore[k]; } },
		MenuManager: { registerMenu: (o) => { menus.push(o); return o.menuID; }, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: o => o.paneID, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [],
		getMainWindow: () => mainWindow,
		launchURL: (u) => { launched.push(u); },
		launchFile: (p) => { launched.push(p); },
		getActiveZoteroPane: () => ({ getSelectedCollections: () => (activeCollection ? [activeCollection] : []) }),
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			exists: id => items.has(id),
			getByLibraryAndKey: (libraryID, key) => [...items.values()].find(i => i.libraryID === libraryID && i.key === key) || false,
			// items.js: getAll(libraryID, onlyTopLevel, includeDeleted, asIDs)
			getAll: async (libraryID, onlyTopLevel) => [...items.values()].filter(i => i.libraryID === libraryID && (!onlyTopLevel || !i.parentID)),
		},
		Libraries: { userLibraryID: 1, get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: {
			get: ids => (Array.isArray(ids) ? ids.map(id => collections.get(id)) : collections.get(ids)),
			getByParent: id => [...collections.values()].filter(c => c.parentID === id),
		},
		Tags: { getID: () => false },
		Styles: { get: () => null },
		// translate.js: Zotero.Translate.Search — setIdentifier({ DOI | PMID }), getTranslators(),
		// setTranslator(translators), translate({ libraryID, collections, saveAttachments }) → saved items
		Translate: {
			Search: class {
				setIdentifier(identifier) { this.identifier = identifier; }
				async getTranslators() { return [{ label: "DOI Content Negotiation" }, { label: "Crossref REST" }]; }
				setTranslator(t) { this.translators = t; }
				async translate(opts) {
					translations.push({ identifier: this.identifier, opts, translators: this.translators.length });
					let id = this.identifier.DOI || this.identifier.PMID;
					let found = lookup[id];
					if (!found) throw new Error("No items returned from any translator");
					let item = new MockItem("journalArticle", Object.assign({}, found));
					item.libraryID = opts.libraryID;
					for (let cid of opts.collections || []) collections.get(cid).members.push(item);
					return [item];
				}
			},
		},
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
		Zotero, IOUtils, PathUtils, fetch, console, TextDecoder, TextEncoder, URL,
		Components: {
			Constructor: function () {
				return function (origin, formActionOrigin, httpRealm, username, password) {
					Object.assign(this, { origin, httpRealm, username, password });
				};
			},
			interfaces: { nsILoginInfo: {} },
		},
		DOMParser: new JSDOM("").window.DOMParser,
		// The 200 ms throttle and retry backoff wait for real; keep the test fast
		setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 2)),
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
				// nsIPromptService constants and confirmEx (引文追蹤輪次: which seeds the next round uses)
				BUTTON_POS_0: 1, BUTTON_POS_1: 256, BUTTON_POS_2: 65536, BUTTON_TITLE_IS_STRING: 127, BUTTON_POS_0_DEFAULT: 0,
				confirmEx: (win, title, text, flags, b0, b1, b2) => {
					confirmExCalls.push({ title, text, buttons: [b0, b1, b2] });
					return confirmEx(text, [b0, b1, b2]);
				},
			},
			logins: { searchLoginsAsync: async () => [], addLoginAsync: async l => l, modifyLoginAsync: async () => {}, removeLoginAsync: async () => {} },
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return {
		context, MockItem, items, menus, progressLines, descriptions, errors, confirms, confirmExCalls, translations, prefStore, addCollection, dialogs, launched,
		setActiveCollection: (c) => { activeCollection = c; },
	};
}

// Two included studies: W1 (by DOI) cites W11, W12 and is cited by W21; W2 (by PMID) cites W11
function openAlexDB() {
	return {
		works: [
			work(1, { doi: "https://doi.org/10.5555/w1", cited_by_count: 1, referenced_works: ["https://openalex.org/W11", "https://openalex.org/W12"] }),
			work(2, { doi: null, ids: { openalex: "https://openalex.org/W2", pmid: "https://pubmed.ncbi.nlm.nih.gov/222" }, cited_by_count: 0, referenced_works: ["https://openalex.org/W11"] }),
		],
		refs: {
			W1: [work(11, { display_name: "Exercise for preventing falls in older people", cited_by_count: 800 }), work(12, { doi: "https://doi.org/10.5555/KNOWN" })],
			W2: [work(11, { display_name: "Exercise for preventing falls in older people", cited_by_count: 800 })],
		},
		citing: { W1: [work(21, { display_name: "Nurse-led bundles: a follow-up", publication_year: 2025, doi: "https://doi.org/10.5555/w21(a)" })] },
	};
}

async function setup(opts = {}) {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-chase-"));
	let api = openAlexMock(opts.db || openAlexDB(), { fail: opts.fail });
	let env = makeEnv({
		fetch: api.fetch,
		confirm: opts.confirm,
		confirmEx: opts.confirmEx,
		lookup: opts.lookup || {},
		prefs: Object.assign({
			"extensions.zotero-bridge.obsidian.vaultPath": vault,
			"extensions.zotero-bridge.obsidian.folder": "Zotero",
			"extensions.zotero-bridge.citationChase.email": "nurse@example.com",
			// On here (🎓 and ⚙️ have it on; features.js), also for a profile without a vault
			"extensions.zotero-bridge.feature.citationChase": true,
		}, opts.prefs),
	});
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	return Object.assign(env, { vault, api });
}

function paper(env, n, fields = {}) {
	return new env.MockItem("journalArticle", Object.assign({
		key: `PAPER${String(n).padStart(3, "0")}`,
		title: `Study ${n} of fall prevention in hospitals`,
		year: "2024",
		creators: [{ firstName: "Mei", lastName: `Author${n}`, creatorType: "author" }],
	}, fields));
}

function review(env) {
	let inc1 = paper(env, 1, { DOI: "10.5555/W1", tags: ["篩選/標題摘要/納入", "篩選/全文/納入"] });
	let inc2 = paper(env, 2, { extra: "PMID: 222", tags: ["篩選/全文/納入"] });
	let exc = paper(env, 3, { DOI: "10.5555/w3", tags: ["篩選/標題摘要/排除"] });
	// Elsewhere in the library already
	let known = paper(env, 4, { DOI: "10.5555/known", title: "Known paper" });
	let collection = env.addCollection(1, "跌倒預防 SR", [inc1, inc2, exc]);
	return { inc1, inc2, exc, known, collection };
}

/** The 「ZotMax ▸」 submenu of the item or collection menu (commands.js, menus.js). */
function zbMenu(env, menuID) {
	return env.menus.find(m => m.menuID === menuID).menus[0];
}

function entry(submenu, l10nID) {
	let found = submenu.menus.find(m => m.l10nID === l10nID);
	assert.ok(found, l10nID);
	return found;
}

async function settle(check) {
	for (let i = 0; i < 400 && !check(); i++) await new Promise(r => setTimeout(r, 5));
	assert.ok(check(), "timed out");
}

const NOTE = ["Zotero", "Reviews", "跌倒預防 SR 引文追蹤.md"];
const LOOKUP = {
	"10.5555/w11": { title: "Exercise for preventing falls in older people", DOI: "10.5555/w11", year: "2019" },
	"10.5555/w21(a)": { title: "Nurse-led bundles: a follow-up", DOI: "10.5555/w21(a)", year: "2025" },
};

test("chase from the collection menu, tick candidates, import them, then PRISMA counts them as other methods", async () => {
	let answer = true;
	let env = await setup({ lookup: LOOKUP, confirm: () => answer });
	let ZB = env.context.ZB;
	let { inc1, collection } = review(env);

	// Collection menu → ZotMax ▸ 引文追蹤：目前分類全文納入的研究
	let coll = zbMenu(env, "zotero-bridge-collection");
	let visible;
	coll.onShowing({}, { collectionTreeRows: [], setVisible: v => (visible = v) });
	assert.equal(visible, false, "no collection right-clicked");
	let row = { collectionTreeRows: [{ isCollection: () => true, ref: collection }] };
	let included = entry(coll, "zotero-bridge-chase-tools-included");
	included.onShowing({}, Object.assign({ setVisible: v => (visible = v) }, row));
	assert.equal(visible, true);
	let notePath = path.join(env.vault, ...NOTE);
	included.onCommand({}, row);
	await settle(() => fs.existsSync(notePath) && env.progressLines.at(-1).progress === 100);
	assert.deepEqual(env.errors, []);
	assert.equal(env.progressLines.at(-1).text, "找到 3 篇，其中 2 篇不在文獻庫（5 次請求）");
	// W1: lookup + references + citing; W2 by PMID: lookup + references (no citing works)
	assert.deepEqual(env.api.log.map(u => new URL(u).pathname + " " + (new URL(u).searchParams.get("filter") || "")), [
		"/works/doi:10.5555/w1 ", "/works cited_by:W1", "/works cites:W1", "/works/pmid:222 ", "/works cited_by:W2",
	]);
	assert.ok(env.api.log.every(u => new URL(u).searchParams.get("mailto") === "nurse@example.com"));

	let note = fs.readFileSync(notePath, "utf8");
	assert.match(note, /^---\ntitle: "跌倒預防 SR：引文追蹤"\ntype: "citation-chase"\nzotero_collection: "library\/collections\/COLL1"\n/);
	assert.match(note, /chase_new: 2\n/);
	assert.match(note, /candidates_csv: "Zotero\/Reviews\/跌倒預防 SR 引文追蹤\.csv"\n/);
	assert.ok(note.includes("- [ ] **Exercise for preventing falls in older people** (2020)｜*Journal of Nursing*｜被引 800｜← Author1, 2024；Author2, 2024｜[10.5555/w11](https://doi.org/10.5555/w11)"), note);
	assert.ok(note.includes("- [ ] **Nurse-led bundles: a follow-up** (2025)｜*Journal of Nursing*｜被引 21｜→ Author1, 2024｜[10.5555/w21(a)](https://doi.org/10.5555/w21%28a%29)"));
	assert.ok(note.includes("| Work 12 on nurse-led fall prevention | 2020 | Journal of Nursing | 12 | ← 參考文獻 | Author1, 2024 | [10.5555/known](https://doi.org/10.5555/known) | [已在文獻庫](zotero://select/library/items/PAPER004) |"));
	assert.ok(note.endsWith("%% zotero-bridge:end %%\n\n## ✍️ 我的筆記\n\n"));
	let csv = fs.readFileSync(path.join(env.vault, "Zotero", "Reviews", "跌倒預防 SR 引文追蹤.csv"), "utf8");
	assert.equal(csv.split("\r\n").length, 5, "header + 3 rows + trailing newline");

	// The user ticks two candidates (and a DOI Zotero can't resolve) and imports from the Tools menu
	fs.writeFileSync(notePath, note.replace(/- \[ \] (\*\*Exercise|\*\*Nurse-led)/g, "- [x] $1")
		.replace("## ✍️ 我的筆記\n\n", "## ✍️ 我的筆記\n\n跟指導教授討論\n")
		.replace("%% zotero-bridge:end %%", "- [x] **Ghost**｜[x](https://doi.org/10.5555/ghost)\n%% zotero-bridge:end %%"));
	env.setActiveCollection(collection);
	// …from the toolbar button or 快速指令: the selected collection
	assert.ok(coll.menus.some(m => m.l10nID === "zotero-bridge-chase-tools-import"), "also in the collection menu");
	ZB.commands.execute("chase-import");
	await settle(() => env.translations.length === 3 && /失敗/.test(env.progressLines.at(-1).text));
	assert.match(env.confirms[0], /要用 DOI／PMID 查詢並匯入 3 篇勾選的文獻到分類「跌倒預防 SR」嗎？/);
	assert.match(env.confirms[0], /標籤「來源\/引文追蹤」，篩選標籤不會變動；不會下載 PDF/);
	assert.deepEqual(JSON.parse(JSON.stringify(env.translations.map(t => [t.identifier, t.opts, t.translators]))), [
		[{ DOI: "10.5555/w11" }, { libraryID: 1, collections: [1], saveAttachments: false }, 2],
		[{ DOI: "10.5555/w21(a)" }, { libraryID: 1, collections: [1], saveAttachments: false }, 2],
		[{ DOI: "10.5555/ghost" }, { libraryID: 1, collections: [1], saveAttachments: false }, 2],
	]);
	let line = env.progressLines.at(-1);
	assert.equal(line.text, "已匯入 2 篇，1 篇失敗");
	assert.equal(line.error, true);
	assert.match(env.descriptions.join("\n"), /失敗：10\.5555\/ghost：No items returned from any translator/);
	let imported = collection.members.slice(3);
	assert.deepEqual(imported.map(i => [i.fields.title, i.tags]), [
		["Exercise for preventing falls in older people", ["來源/引文追蹤"]],
		["Nurse-led bundles: a follow-up", ["來源/引文追蹤"]],
	]);
	let after = fs.readFileSync(notePath, "utf8");
	assert.match(after, /^- \[x\] ✅ 已匯入 \*\*Exercise/m);
	assert.match(after, /^- \[x\] ✅ 已匯入 \*\*Nurse-led/m);
	assert.match(after, /^- \[x\] \*\*Ghost/m);
	assert.match(after, /跟指導教授討論/);
	env.errors.length = 0;

	// Importing again: the imported ones are skipped; declining the confirmation does nothing
	answer = false;
	let again = await ZB.citationChase.importChecked(collection);
	assert.equal(again.cancelled, true);
	assert.match(env.confirms.at(-1), /匯入 1 篇勾選的文獻/);
	assert.equal(env.translations.length, 3);

	// Screen the imports: one included at full text, one excluded at title/abstract
	imported[0].tags.push("篩選/全文/納入");
	imported[1].tags.push("篩選/標題摘要/排除");
	let report = await ZB.screening.generateReport(collection);
	assert.deepEqual({ ...report.result.other.counts }, {
		identified: 2, duplicates: 0, screened: 2, taExcluded: 1, taPending: 0,
		sought: 1, notRetrieved: 0, assessed: 1, ftExcluded: 0, ftPending: 0, included: 1,
	});
	let prisma = fs.readFileSync(path.join(env.vault, "Zotero", "Reviews", "跌倒預防 SR.md"), "utf8");
	assert.match(prisma, /otherIdentified\["Records identified from:<br\/>Citation searching \(n = 2\)"\]/);
	assert.match(prisma, /included\["Studies included in review<br\/>\(n = 3\)/);
	assert.match(prisma, /prisma_included: 3\n/);
	assert.match(prisma, /prisma_other_identified: 2\n/);
	assert.match(env.progressLines.at(-1).text, /｜其他方法：辨識 2 → 全文評估 1 → 納入 1（共納入 3）$/);
	assert.ok(fs.readFileSync(path.join(env.vault, "Zotero", "Reviews", "跌倒預防 SR.md"), "utf8").includes("Exercise for preventing falls"), "evidence table lists the new study");

	// Chasing again (toolbar or 快速指令, the selected collection): the imports are now in the review; ticks and notes stay.
	// Round 2 asks which seeds to use: all of them again here (the rounds have their own test)
	ZB.citationChase.runtime.confirmRound = () => "all";
	ZB.commands.execute("chase-included");
	await settle(() => /chase_new: 0/.test(fs.readFileSync(notePath, "utf8")));
	let rerun = fs.readFileSync(notePath, "utf8");
	assert.ok(rerun.includes("| [已在本回顧](zotero://select/library/items/"), "imported candidates are flagged");
	assert.match(rerun, /（沒有新的候選文獻：找到的文獻都已在文獻庫中）/);
	assert.match(rerun, /跟指導教授討論/);
	assert.equal(rerun.match(/zotero-bridge:start/g).length, 1);
	assert.deepEqual(env.errors, []);
	assert.ok(inc1.tags.length === 2, "seeds untouched");
});

test("selected items without a collection, OpenAlex failures, the request cap and missing settings", async () => {
	// OpenAlex down for one study: the others still produce a note
	let env = await setup({
		prefs: { "extensions.zotero-bridge.citationChase.direction": "backward", "extensions.zotero-bridge.citationChase.email": "" },
		fail: url => (url.includes("pmid:222") ? new TypeError("NetworkError") : undefined),
	});
	let { inc1, inc2 } = review(env);
	// Item menu → ZotMax ▸ 引文追蹤所選文獻（OpenAlex）
	let itemMenu = entry(zbMenu(env, "zotero-bridge-item"), "zotero-bridge-toolbar-chase-items");
	assert.equal(itemMenu.menuType, "menuitem");
	assert.ok(zbMenu(env, "zotero-bridge-item").icon.endsWith("content/icons/bridge.svg"));
	itemMenu.onCommand({}, { items: [inc1, inc2] });
	let notePath = path.join(env.vault, "Zotero", "Reviews", "所選文獻 引文追蹤.md");
	await settle(() => fs.existsSync(notePath) && env.progressLines.at(-1).progress === 100);
	let note = fs.readFileSync(notePath, "utf8");
	assert.match(note, /zotero_collection: "selection"/);
	assert.ok(note.includes("| [Author2, 2024](zotero://select/library/items/PAPER002) |  | — | — | 失敗：無法連線到 OpenAlex：NetworkError |"));
	assert.match(note, /建議在 設定 → 引文追蹤 填入 email/);
	assert.ok(env.api.log.every(u => !u.includes("cites:")), "backward only");
	assert.ok(env.api.log.every(u => !u.includes("mailto=")));
	assert.match(env.descriptions.join("\n"), /1 篇沒有完整查詢：Author2, 2024（失敗：無法連線到 OpenAlex：NetworkError）/);
	// Import with no collection selected reads the same note: nothing ticked yet, so the 勾選清單 opens (closed here)
	let shown = null;
	env.context.ZB.checklist.runtime.onOpen = (win, view) => {
		shown = [win.document.querySelector(".zb-ck-path").textContent, view.boxes.length];
		win.document.querySelector(".zb-cl-cancel").click();
	};
	assert.equal((await env.context.ZB.citationChase.importChecked(null)).cancelled, true);
	same(shown, ["清單筆記：Zotero/Reviews/所選文獻 引文追蹤.md", 1]);

	// The request cap
	let capped = await setup({ prefs: { "extensions.zotero-bridge.citationChase.maxRequests": "2" } });
	let r = review(capped);
	let run = await capped.context.ZB.citationChase.chaseCollection(r.collection);
	assert.equal(capped.api.log.length, 2);
	assert.match(run.stopped, /已達本次 OpenAlex 請求上限（2 次）/);
	assert.match(capped.descriptions.join("\n"), /⚠️ 已達本次 OpenAlex 請求上限（2 次）/);
	let cappedNote = fs.readFileSync(path.join(capped.vault, ...NOTE), "utf8");
	assert.match(cappedNote, /> \[!warning\] 已達本次 OpenAlex 請求上限（2 次）：部分研究沒有查完/);

	// No included studies; no vault; no collection selected
	let bare = await setup({});
	let c = bare.addCollection(1, "空的回顧", [paper(bare, 1)]);
	assert.equal(await bare.context.ZB.citationChase.chaseCollection(c), null);
	assert.match(bare.descriptions.at(-1), /「空的回顧」還沒有全文納入的研究（標籤「篩選\/全文\/納入」）/);
	bare.context.ZB.commands.execute("chase-included");
	await settle(() => /請先在左側選取系統性回顧的分類/.test(bare.descriptions.at(-1)));
	// No notes folder: asks for one (main.notesPlace); cancelled, nothing is said, asked or written
	let noVault = await setup({ prefs: { "extensions.zotero-bridge.obsidian.vaultPath": "" } });
	let nv = review(noVault);
	let prompts = [];
	noVault.context.ZB.main.runtime.prompt = (win, title, text) => {
		prompts.push({ title, text });
		return "cancel";
	};
	let said = noVault.descriptions.length;
	assert.equal(await noVault.context.ZB.citationChase.chaseCollection(nv.collection), null);
	assert.equal(await noVault.context.ZB.citationChase.importChecked(nv.collection), null);
	same(prompts.map(p => p.title), ["ZotMax：引文追蹤", "ZotMax：匯入引文追蹤"]);
	assert.match(prompts[0].text, /^引文追蹤的候選清單要存成 Markdown 檔，放在電腦裡的一個資料夾。/);
	assert.equal(noVault.descriptions.length, said, "cancelled: nothing said");
	assert.equal(noVault.api.log.length, 0);
	// Import before any chase
	let fresh = await setup({});
	assert.equal(await fresh.context.ZB.citationChase.importChecked(review(fresh).collection), null);
	assert.match(fresh.descriptions.at(-1), /找不到 Zotero\/Reviews\/跌倒預防 SR 引文追蹤\.md：請先執行「引文追蹤」/);
});

// 引文追蹤輪次: W11 (imported after round 1) cites W30
function roundsDB() {
	let db = openAlexDB();
	db.works.push(work(11, { display_name: "Exercise for preventing falls in older people", cited_by_count: 0, referenced_works: ["https://openalex.org/W30"] }));
	db.refs.W11 = [work(30, { display_name: "A trial found in round two", doi: "https://doi.org/10.5555/w30" })];
	return db;
}

test("rounds: round 1 without a question, imports recorded in the latest round, round 2 offers only the newly included, the signal, the round CSVs", async () => {
	let answer = "new";
	let infos = [];
	let env = await setup({ db: roundsDB(), lookup: LOOKUP, confirmEx: () => 0 });
	let ZB = env.context.ZB;
	let cc = ZB.citationChase;
	cc.runtime.confirmRound = (info) => {
		infos.push(info);
		return answer;
	};
	let { inc1, inc2, collection } = review(env);
	let notePath = path.join(env.vault, ...NOTE);
	let dir = path.dirname(notePath);

	// Round 1: every included study, no question
	await cc.chaseCollection(collection);
	assert.equal(infos.length, 0);
	let note = fs.readFileSync(notePath, "utf8");
	assert.match(note, /^chase_round: 1$/m);
	assert.match(note, /^chase_rounds_no_new: 0$/m, "the round just run has candidates nobody has looked at yet");
	let rounds = cc.decodeRounds(note);
	assert.equal(rounds.length, 1);
	assert.deepEqual(JSON.parse(JSON.stringify([rounds[0].n, rounds[0].mode, rounds[0].direction, rounds[0].seeds, rounds[0].candidates, rounds[0].imported])),
		[1, "all", "both", [`1/${inc1.key}`, `1/${inc2.key}`], 2, []]);
	assert.match(note, /> > 第 1 輪 · \d{4}-\d{2}-\d{2} · 雙向 · 種子 2 · 候選 2 · 匯入 0 · 新納入 0 · 待篩 0/, "看板: the chart card");
	assert.ok(fs.existsSync(path.join(dir, "跌倒預防 SR 引文追蹤 第 1 輪.csv")));
	assert.ok(fs.existsSync(path.join(dir, "跌倒預防 SR 引文追蹤.csv")));

	// Import a ticked candidate: its ref goes into round 1's imported, in the same write as ✅ 已匯入
	fs.writeFileSync(notePath, note.replace(/- \[ \] \*\*Exercise/, "- [x] **Exercise"));
	await cc.importChecked(collection);
	let imported = collection.members.at(-1);
	note = fs.readFileSync(notePath, "utf8");
	assert.match(note, /^- \[x\] ✅ 已匯入 \*\*Exercise/m);
	assert.deepEqual(JSON.parse(JSON.stringify(cc.decodeRounds(note)[0].imported)), [`1/${imported.key}`]);

	// Screened and included: round 2 offers only that one
	imported.tags.push("篩選/全文/納入");
	env.api.log.length = 0;
	await cc.chaseCollection(collection);
	assert.equal(infos.length, 1);
	assert.equal(infos[0].text, "第 2 輪引文追蹤：上一輪之後新納入 1 篇（全文納入共 3 篇，前幾輪已用 2 篇當種子）。");
	assert.deepEqual([infos[0].n, infos[0].fresh, infos[0].total], [2, 1, 3]);
	assert.ok(env.api.log.every(u => !/doi:10\.5555\/w1\?|pmid:222/.test(u)), "the old seeds are not asked again");
	assert.ok(env.api.log.some(u => u.includes("/works/doi:10.5555/w11")));
	note = fs.readFileSync(notePath, "utf8");
	assert.match(note, /^chase_round: 2$/m);
	assert.match(note, /^chase_rounds_no_new: 0$/m);
	rounds = cc.decodeRounds(note);
	assert.deepEqual(JSON.parse(JSON.stringify(rounds.map(r => [r.n, r.mode, r.seeds.length, r.candidates]))), [[1, "all", 2, 2], [2, "new", 1, 1]]);
	assert.match(note, /種子 1（只用新納入）/);
	assert.match(note, /新納入 1/, "round 1's import is now included");
	assert.ok(fs.existsSync(path.join(dir, "跌倒預防 SR 引文追蹤 第 2 輪.csv")));
	assert.match(note, /- \[ \] \*\*A trial found in round two\*\*/);

	// Round 3: nothing new to seed; the signal; a ticked line not imported yet. 取消 makes no request.
	fs.writeFileSync(notePath, note.replace("- [ ] **A trial found", "- [x] **A trial found"));
	answer = null;
	env.api.log.length = 0;
	assert.equal(await cc.chaseCollection(collection), null);
	assert.equal(env.api.log.length, 0);
	let text = infos[1].text;
	assert.equal(infos[1].fresh, 0);
	assert.match(text, /^第 3 輪引文追蹤：上一輪之後新納入 0 篇（全文納入共 3 篇，前幾輪已用 3 篇當種子）。\n\n沒有新納入的研究可以當種子。\n\n/);
	assert.match(text, /訊號：最近 1 輪引文追蹤沒有新納入的研究（第 2 輪：候選 1 篇、匯入 0 篇）。可能已飽和——這只是訊號/);
	assert.match(text, /上一輪清單還有 1 篇勾選了但還沒匯入：查詢後清單會換成這一輪的（上一輪的 CSV 會保留）。$/);
	for (let w of ["可以停", "停止搜尋", "不用再查", "查完了", "已完整"]) assert.ok(!text.includes(w));

	// The real dialog (Services.prompt.confirmEx): with k = 0 only 全部重查／取消
	cc.runtime.confirmRound = null;
	await cc.chaseCollection(collection);
	let call = env.confirmExCalls.at(-1);
	assert.deepEqual(call.buttons, ["全部 3 篇重查", "取消", null]);
	assert.equal(call.title, "ZotMax：引文追蹤");
	note = fs.readFileSync(notePath, "utf8");
	assert.match(note, /^chase_round: 3$/m);
	assert.deepEqual(JSON.parse(JSON.stringify(cc.decodeRounds(note).map(r => [r.n, r.mode, r.seeds.length]))), [[1, "all", 2], [2, "new", 1], [3, "all", 3]]);
	// Round 3 found new candidates nobody has looked at: still open, so no signal (round 2's streak is not 「最近 1 輪」)
	assert.equal(cc.decodeRounds(note).at(-1).candidates, 2);
	assert.ok(!note.includes("可能已飽和"));
	assert.match(note, /^chase_rounds_no_new: 0$/m);

	// Selected items of the collection: a round of their own, no question
	let before = env.confirmExCalls.length;
	await cc.chaseItems([inc1], collection);
	assert.equal(env.confirmExCalls.length, before);
	note = fs.readFileSync(notePath, "utf8");
	assert.deepEqual(JSON.parse(JSON.stringify(cc.decodeRounds(note).at(-1))).mode, "items");
	assert.match(note, /^chase_round: 4$/m);
	assert.deepEqual(env.errors, []);
});

test("rounds: k > 0 offers 用新納入的／全部重查／取消; the option off writes exactly 0.40.0's note", async () => {
	let env = await setup({ db: roundsDB(), lookup: LOOKUP, confirmEx: () => 1 });
	let cc = env.context.ZB.citationChase;
	let { collection } = review(env);
	await cc.chaseCollection(collection);
	let notePath = path.join(env.vault, ...NOTE);
	let fresh = paper(env, 9, { DOI: "10.5555/w11", tags: ["篩選/全文/納入"] });
	collection.members.push(fresh);
	env.api.log.length = 0;
	assert.equal(await cc.chaseCollection(collection), null, "取消 (the button Esc lands on)");
	assert.deepEqual(env.confirmExCalls.at(-1).buttons, ["用新納入的 1 篇", "取消", "全部 3 篇重查"]);
	assert.equal(env.api.log.length, 0);
	assert.equal(cc.decodeRounds(fs.readFileSync(notePath, "utf8")).length, 1);

	let off = await setup({ db: roundsDB(), prefs: { "extensions.zotero-bridge.citationChase.rounds": false }, confirmEx: () => { throw new Error("no question"); } });
	let r = review(off);
	await off.context.ZB.citationChase.chaseCollection(r.collection);
	await off.context.ZB.citationChase.chaseCollection(r.collection);
	let plain = fs.readFileSync(path.join(off.vault, ...NOTE), "utf8");
	assert.ok(!plain.includes("zotmax-chase-rounds"));
	assert.ok(!/chase_round/.test(plain));
	assert.ok(!plain.includes("追蹤輪次"));
	assert.ok(!fs.readdirSync(path.join(off.vault, "Zotero", "Reviews")).some(f => /第 \d+ 輪/.test(f)));
	assert.deepEqual(off.confirmExCalls, []);
});

test("no notes folder: 引文追蹤 asks once; accepted, a plain folder gets the note; 匯入 opens the 勾選清單 there, ticking two imports exactly those", async () => {
	let folder = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-chase-folder-"));
	let env = await setup({ lookup: LOOKUP, prefs: { "extensions.zotero-bridge.obsidian.vaultPath": "" } });
	let ZB = env.context.ZB;
	let { collection } = review(env);
	let prompts = [];
	ZB.main.runtime.prompt = (win, title, text) => {
		prompts.push(text);
		return "pick";
	};
	ZB.main.runtime.pickFolder = async () => folder;
	await ZB.citationChase.chaseCollection(collection);
	assert.equal(prompts.length, 1, "asked once (the round check and the chase share the answer)");
	assert.equal(env.prefStore["extensions.zotero-bridge.notes.app"], "folder");
	let notePath = path.join(folder, ...NOTE);
	assert.ok(fs.existsSync(notePath));
	assert.ok(env.descriptions.includes("候選清單：Zotero/Reviews/跌倒預防 SR 引文追蹤.md。用「匯入引文追蹤勾選的文獻」打開勾選清單，勾選的才加入 Zotero。"));
	let note = fs.readFileSync(notePath, "utf8");

	let shown = null;
	ZB.checklist.runtime.onOpen = (win, view) => {
		shown = view.boxes.map(b => [b.row.title, b.box.checked]);
		for (let b of view.boxes) b.box.click();
		win.document.querySelector(".zb-cl-apply").click();
	};
	let confirms = env.confirms.length;
	let r = await ZB.citationChase.importChecked(collection);
	same(shown, [["Exercise for preventing falls in older people (2020)", false], ["Nurse-led bundles: a follow-up (2025)", false]]);
	same([r.imported, r.skipped, r.failed], [2, 0, []]);
	same(env.translations.map(t => t.identifier), [{ DOI: "10.5555/w11" }, { DOI: "10.5555/w21(a)" }]);
	assert.equal(env.confirms.length, confirms, "the window's button was the question");
	let after = fs.readFileSync(notePath, "utf8");
	assert.match(after, /^- \[x\] ✅ 已匯入 \*\*Exercise/m);
	assert.match(after, /^- \[x\] ✅ 已匯入 \*\*Nurse-led/m);
	assert.equal(after.replace(/✅ 已匯入 /g, "").replace(/%% zotmax-chase-rounds\n[^\n]*\n%%/, ""), note.replace(/- \[ \] \*\*(Exercise|Nurse-led)/g, "- [x] **$1").replace(/%% zotmax-chase-rounds\n[^\n]*\n%%/, ""),
		"only the ticks, the 已匯入 marks and the rounds block changed");
	assert.equal(prompts.length, 1);
	assert.equal(env.dialogs.length, 1);
	assert.deepEqual(env.errors, []);
});
