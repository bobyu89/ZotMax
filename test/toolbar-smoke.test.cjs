// The ZotMax toolbar button (content/toolbar.js) through the real plugin in a mocked Zotero and a
// jsdom main window: added on load and for windows open at startup, removed on unload and shutdown
// (no element, stylesheet, key handler or pref observer left), the menu by research stage for each
// identity (stages.js: the 🎓 and 🩺 layouts with bundles and 更多…, ⚙️ flat; 研究專案頁… right under 快速指令… with its
// switch, 更新研究儀表板 and 開啟群島地圖 out of 更多… since they are in the project window), rebuilt on each open so
// identity and switch changes show without a restart, the conditional entries, the commands (top-level,
// in a bundle, in 更多…) calling the existing functions on the current selection, the messages when
// nothing suitable is selected, and keyboard focus within Zotero's toolbar row.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const ROOT_URI = "file://" + ROOT + "/";
const P = "extensions.zotero-bridge.";

// Zotero's items toolbar as zoteroPane.xhtml lays it out (the parts the button touches)
const MAIN_WINDOW = `<!DOCTYPE html><html><body>
<toolbar id="zotero-toolbar-item-tree">
	<hbox id="zotero-items-toolbar">
		<toolbarbutton id="zotero-tb-add" class="zotero-tb-button" tabindex="-1" type="menu"></toolbarbutton>
		<toolbarbutton id="zotero-tb-lookup" class="zotero-tb-button" tabindex="-1"></toolbarbutton>
		<toolbarbutton id="zotero-tb-attachment-add" class="zotero-tb-button" tabindex="-1" type="menu"></toolbarbutton>
		<toolbarbutton id="zotero-tb-note-add" class="zotero-tb-button" tabindex="-1" type="menu"></toolbarbutton>
		<spacer flex="1"></spacer>
		<input id="zotero-tb-search">
		<toolbarbutton id="zotero-tb-toggle-item-pane-stacked" class="zotero-tb-button" tabindex="-1"></toolbarbutton>
	</hbox>
</toolbar>
<button id="zotero-tb-collections-search"></button>
</body></html>`;

function makeWindow(selection) {
	let dom = new JSDOM(MAIN_WINDOW);
	let win = dom.window;
	win.document.createXULElement = tag => win.document.createElement(tag);
	win.MozXULElement = { insertFTLIfNeeded: () => {} };
	win.ZoteroPane = {
		getSelectedItems: () => selection.items,
		getSelectedCollections: () => (selection.collection ? [selection.collection] : []),
	};
	return win;
}

// The parts of Zotero, Gecko and the plugin scope startup touches (as in features-smoke)
function makeEnv({ prefs = {}, windows = [] } = {}) {
	let items = new Map();
	let nextID = 100;
	let descriptions = [];
	let errors = [];
	let timers = [];
	let opened = [];

	class MockItem {
		constructor(type, fields = {}) {
			this.id = nextID++;
			this.key = `KEY${this.id}`;
			this.itemType = type;
			this.libraryID = 1;
			this.deleted = false;
			this.parentID = null;
			this.fields = fields;
			items.set(this.id, this);
		}
		get parentItem() { return this.parentID ? items.get(this.parentID) : undefined; }
		isRegularItem() { return !["note", "attachment", "annotation"].includes(this.itemType); }
		getField(f) { return this.fields[f] || ""; }
		getTags() { return []; }
		getNotes() { return []; }
		getAttachments() { return []; }
	}

	// The suites below were written for the flat vault layout; vault-layout-smoke covers the organized one
	let prefStore = Object.assign({ "extensions.zotero-bridge.obsidian.structure": "flat" }, prefs);
	let observers = new Map();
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
		MenuManager: { registerMenu: o => o.menuID, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: o => o.paneID, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => windows,
		getMainWindow: () => windows[0] || {},
		getActiveZoteroPane: () => (windows[0] && windows[0].ZoteroPane) || { getSelectedCollections: () => [] },
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			exists: id => items.has(id),
			getByLibraryAndKey: () => false,
			getAll: async () => [],
		},
		Libraries: { get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Collections: { get: () => null, getByParent: () => [] },
		Utilities: { Internal: { openPreferences: (id) => { opened.push(id); } } },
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
		logError: (e) => { errors.push(e); },
		debug: () => {},
	};
	Zotero.Item = MockItem;

	let logins = [];
	let context = vm.createContext({
		Zotero, console, TextDecoder, TextEncoder,
		IOUtils: { exists: async () => false },
		PathUtils: { join: (...parts) => path.join(...parts), filename: p => path.basename(p) },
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
		// Long timers (PubMed checks, AI batch polling) are collected, short ones run
		setTimeout: (fn, ms) => {
			if (ms >= 1000) {
				timers.push({ fn, ms });
				return timers.length;
			}
			return setTimeout(fn, ms);
		},
		clearTimeout: (id) => {
			if (typeof id !== "number") clearTimeout(id);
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
				searchLoginsAsync: async m => logins.filter(l => Object.entries(m).every(([k, v]) => l[k] === v)),
				addLoginAsync: async (l) => { logins.push(l); return l; },
				modifyLoginAsync: async (old, l) => { logins[logins.indexOf(old)] = l; },
				removeLoginAsync: async (old) => { logins.splice(logins.indexOf(old), 1); },
			},
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	let observersOf = name => (observers.get(name) || []).length;
	return { context, Zotero, MockItem, prefStore, descriptions, errors, opened, observersOf };
}

async function setup(opts = {}) {
	let selection = { items: [], collection: null };
	let win = makeWindow(selection);
	let env = makeEnv({ prefs: opts.prefs, windows: [win] });
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	return Object.assign(env, { win, doc: win.document, selection, ZB: env.context.ZB });
}


/**
 * Open the button's menu (what Gecko does when the button is clicked) and read what it shows: the stage
 * captions, per stage the top-level entries (bundles as "bundle:<id>"), what each bundle holds, and 更多… by stage.
 */
function openMenu(env) {
	let popup = env.doc.getElementById("zotero-bridge-tb-popup");
	popup.dispatchEvent(new env.win.Event("popupshowing"));
	let shown = el => !el.hidden;
	let groups = [...popup.querySelectorAll("[data-zb-group]")].filter(shown).map(el => el.getAttribute("data-zb-group"));
	let entries = {};
	let bundles = {};
	for (let el of popup.children) {
		if (!el.hasAttribute("data-zb-group-entry") || el.hidden) continue;
		let g = el.getAttribute("data-zb-group-entry");
		let bundle = el.getAttribute("data-zb-bundle");
		(entries[g] = entries[g] || []).push(bundle ? `bundle:${bundle}` : el.getAttribute("data-zb-entry"));
		if (bundle) bundles[bundle] = [...el.querySelector("menupopup").children].map(i => i.getAttribute("data-zb-entry"));
	}
	let more = null;
	let moreMenu = popup.querySelector("[data-zb-more]");
	if (moreMenu) {
		more = {};
		let stage = null;
		for (let el of moreMenu.querySelector("menupopup").children) {
			if (el.hasAttribute("data-zb-more-group")) stage = el.getAttribute("data-zb-more-group");
			else if (el.hasAttribute("data-zb-entry")) (more[stage] = more[stage] || []).push(el.getAttribute("data-zb-entry"));
		}
	}
	let separators = [...popup.querySelectorAll(":scope > menuseparator[data-zb-group-separator]")].filter(shown)
		.map(el => el.getAttribute("data-zb-group-separator"));
	return { popup, groups, entries, bundles, more, separators, moreMenu };
}

/** Choose an entry wherever it sits (top-level, in a bundle, in 更多…), in the menu as it opens now. */
function command(env, entryID) {
	let popup = env.doc.getElementById("zotero-bridge-tb-popup");
	popup.dispatchEvent(new env.win.Event("popupshowing"));
	let el = popup.querySelector(`[data-zb-entry="${entryID}"]`);
	assert.ok(el, `no entry ${entryID}`);
	el.dispatchEvent(new env.win.Event("command"));
	// Commands run on the next microtask
	return new Promise(resolve => setTimeout(resolve, 10));
}

// Values made in the plugin's vm context: compared by content (items as their IDs)
function plain(v) {
	return JSON.parse(JSON.stringify(v, (k, x) => (x && typeof x === "object" && "itemType" in x ? `item:${x.id}` : x)));
}

function same(actual, expected) {
	assert.deepEqual(plain(actual), plain(expected));
}

function key(env, target, keyName, opts = {}) {
	let ev = new env.win.KeyboardEvent("keydown", Object.assign({ key: keyName, bubbles: true, cancelable: true }, opts));
	target.dispatchEvent(ev);
	return ev;
}

const STAGE_IDS = ["question", "search", "inbox", "screen", "read", "write"];

// 🎓 研究生論文 (a fresh profile): the 15 top-level entries, the bundles, 更多…
const GRADUATE = {
	question: ["topic-wizard", "pico-card"],
	search: ["bundle:search", "bundle:chase"],
	inbox: ["bundle:inbox", "zh-meta"],
	screen: ["screen", "dedup", "prisma"],
	read: ["sync", "bundle:ai-notes", "bundle:appraise"],
	write: ["draft-check", "gap-card", "bundle:progress"],
};
const GRADUATE_BUNDLES = {
	"search": ["quick-search", "search-log", "search-validation"],
	"chase": ["chase-items", "chase-included", "chase-import"],
	"inbox": ["topic-bot-run", "topic-bot-import", "topic-bot-setup"],
	"ai-notes": ["manual-ai", "regenerate", "sync-no-ai"],
	"appraise": ["appraisal-coach", "appraisal-summary", "grade"],
	"progress": ["progress-report", "decision-log", "defense-bank"],
};
const GRADUATE_MORE = {
	read: ["sync-obsidian", "sync-notion", "status", "vault-layout"],
	// 更新研究儀表板 and 開啟群島地圖 are in the 研究專案頁 window (stages.VIA_PROJECT), not here
	write: ["synthesis", "pico-table", "bibliography", "export-collection", "word-style", "planet-build", "concepts"],
};
// 🩺 臨床 EBP 報告 (its switches applied)
const CLINICAL = {
	question: ["pico-card"],
	search: ["quick-search", "search-log"],
	inbox: ["zh-meta"],
	screen: ["screen", "prisma"],
	read: ["sync", "bundle:ai-notes", "bundle:appraise"],
	write: ["pico-table", "word-style"],
};
// ⚙️ 完整: every command flat, by stage, catalog order
const COMPLETE = {
	question: ["topic-wizard", "pico-card"],
	search: ["quick-search", "search-item", "search-log", "search-validation", "chase-items", "chase-included", "chase-import"],
	inbox: ["topic-bot-setup", "topic-bot-run", "topic-bot-import", "pubmed-watch", "zh-meta", "classify"],
	screen: ["screen", "dedup", "prisma"],
	read: ["sync", "sync-no-ai", "sync-obsidian", "sync-notion", "status", "regenerate", "manual-ai", "appraisal-coach", "appraisal-summary", "grade",
		"explain-stats", "vault-layout"],
	write: ["draft-check", "gap-card", "progress-report", "decision-log", "defense-bank", "synthesis", "review-draft", "pico-table", "bibliography",
		"export-collection", "word-style", "dashboard", "planet-map", "planet-build", "concepts"],
};

const count = entries => Object.values(entries).reduce((n, list) => n + list.length, 0);

// ---------- Zotero 11: library views (tabs), each with its own toolbar ----------

/** A library view as Zotero 11 builds it: the window's first keeps the plain IDs, others append their tab's ID; the plain ID is also a class. */
function addLibraryView(win, tabID) {
	let doc = win.document;
	let suffix = win.ZoteroPane.libraryViews.length ? "-" + tabID : "";
	let view = doc.createElement("library-view");
	view.innerHTML = new JSDOM(MAIN_WINDOW).window.document.body.innerHTML;
	for (let el of view.querySelectorAll("[id]")) {
		el.classList.add(el.id);
		el.id += suffix;
	}
	view.getElement = id => view.querySelector("#" + id + suffix);
	doc.body.append(view);
	win.ZoteroPane.libraryViews.push(view);
	return view;
}

test("Zotero 11: a window without a library view yet, then one button per library view; closing a tab takes its button's observers", async () => {
	let env = await setup();
	let { context } = env;
	let hook = (name, params) => {
		context.__params = params;
		vm.runInContext(`${name}(this.__params)`, context);
	};
	let base = env.observersOf(P + "feature.toolbarButton");
	let win = makeWindow({ items: [], collection: null });
	let doc = win.document;
	doc.body.innerHTML = "";
	win.ZoteroPane.libraryViews = [];
	let buttons = () => [...doc.querySelectorAll(".zotero-bridge-tb-button")];

	// Zotero 11 calls onMainWindowLoad before any view exists
	hook("onMainWindowLoad", { window: win });
	assert.equal(buttons().length, 0);
	let first = addLibraryView(win, "tab-a");
	hook("onLibraryViewLoad", { window: win, libraryView: first });
	let second = addLibraryView(win, "tab-b");
	hook("onLibraryViewLoad", { window: win, libraryView: second });
	hook("onLibraryViewLoad", { window: win, libraryView: second });
	assert.deepEqual(buttons().map(b => b.id), ["zotero-bridge-tb-button", "zotero-bridge-tb-button-zotero-items-toolbar-tab-b"]);
	for (let view of [first, second]) {
		let button = view.querySelector(".zotero-bridge-tb-button");
		assert.equal(button.parentNode, view.getElement("zotero-items-toolbar"));
		assert.equal(button.previousElementSibling, view.getElement("zotero-tb-note-add"), "right after 新增筆記 in its own toolbar");
	}
	let ids = [...doc.querySelectorAll("[id]")].map(el => el.id);
	assert.equal(new Set(ids).size, ids.length, "no duplicate ID in the window");
	assert.equal(doc.querySelectorAll("#zotero-bridge-toolbar-css").length, 1);
	assert.equal(env.observersOf(P + "feature.toolbarButton"), base + 2);

	// Keyboard: the second view's row stays in the second view
	let press = (el, key) => el.dispatchEvent(new win.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	let note = second.getElement("zotero-tb-note-add");
	note.focus();
	press(note, "ArrowRight");
	assert.equal(doc.activeElement, buttons()[1]);
	press(buttons()[1], "ArrowLeft");
	assert.equal(doc.activeElement, note);
	buttons()[1].focus();
	press(buttons()[1], "Tab");
	assert.equal(doc.activeElement, second.getElement("zotero-tb-search"));

	// The plugin enabled while two tabs are open: both get it
	env.ZB.toolbar.remove(win);
	assert.equal(buttons().length, 0);
	assert.equal(env.observersOf(P + "feature.toolbarButton"), base);
	hook("onMainWindowLoad", { window: win });
	assert.equal(buttons().length, 2);

	// A tab closed: only its button goes, with its observers
	hook("onLibraryViewUnload", { window: win, libraryView: second });
	second.remove();
	win.ZoteroPane.libraryViews.pop();
	assert.deepEqual(buttons().map(b => b.id), ["zotero-bridge-tb-button"]);
	assert.equal(env.observersOf(P + "feature.toolbarButton"), base + 1);
	hook("onLibraryViewUnload", { window: win, libraryView: first });
	hook("onMainWindowUnload", { window: win });
	assert.equal(env.observersOf(P + "feature.toolbarButton"), base);
	assert.equal(doc.getElementById("zotero-bridge-toolbar-css"), null);
	// After the shutdown a late hook does nothing
	await vm.runInContext("shutdown()", context);
	assert.doesNotThrow(() => hook("onLibraryViewLoad", { window: win, libraryView: first }));
	assert.equal(buttons().length, 0);
});

test("the button is added to the items toolbar at startup, removed on unload and shutdown, leaving nothing behind", async () => {
	let env = await setup();
	let { doc, win } = env;
	let button = doc.getElementById("zotero-bridge-tb-button");
	assert.ok(button, "button added for the window open at startup");
	assert.equal(button.parentNode.id, "zotero-items-toolbar");
	assert.equal(button.previousElementSibling.id, "zotero-tb-note-add", "right after Zotero's 新增筆記, before the search box");
	assert.equal(button.className, "zotero-tb-button zotero-bridge-tb-button", "Zotero's own toolbar button class: same size and states; ours for toolbar.css");
	assert.equal(button.getAttribute("type"), "menu");
	assert.equal(button.getAttribute("wantdropmarker"), "true");
	assert.equal(button.getAttribute("tabindex"), "-1", "in Zotero's arrow-key row like its neighbours");
	assert.equal(button.getAttribute("tooltiptext"), "ZotMax");
	assert.equal(button.getAttribute("aria-label"), "ZotMax");
	assert.equal(button.hidden, false);
	let css = doc.getElementById("zotero-bridge-toolbar-css");
	assert.equal(css.getAttribute("rel"), "stylesheet");
	assert.equal(css.getAttribute("href"), ROOT_URI + "content/toolbar.css", "no chrome registration in this mock: the add-on's own URI");
	assert.ok(fs.existsSync(path.join(ROOT, "content", "toolbar.css")));
	assert.match(fs.readFileSync(path.join(ROOT, "content", "toolbar.css"), "utf8"), /url\("icons\/bridge\.svg"\)/);
	assert.equal(env.ZB.toolbar.windowCount, 1);
	assert.equal(env.observersOf(P + "feature.toolbarButton"), 1);
	assert.equal(env.observersOf(P + "features.identity"), 1);
	assert.equal(env.ZB.toolbar.identityPref(), P + "features.identity");

	// Unload, load again: one button, one stylesheet, one observer each
	vm.runInContext("onMainWindowUnload({ window: this.__win })", Object.assign(env.context, { __win: win }));
	assert.equal(doc.getElementById("zotero-bridge-tb-button"), null);
	assert.equal(doc.getElementById("zotero-bridge-toolbar-css"), null);
	assert.equal(env.ZB.toolbar.windowCount, 0);
	assert.equal(env.observersOf(P + "feature.toolbarButton"), 0);
	assert.equal(env.observersOf(P + "features.identity"), 0);
	vm.runInContext("onMainWindowLoad({ window: this.__win })", env.context);
	vm.runInContext("onMainWindowLoad({ window: this.__win })", env.context);
	assert.equal(doc.querySelectorAll("#zotero-bridge-tb-button").length, 1);
	assert.equal(doc.querySelectorAll("#zotero-bridge-toolbar-css").length, 1);
	assert.equal(env.observersOf(P + "feature.toolbarButton"), 1);
	assert.equal(env.observersOf(P + "features.identity"), 1);

	// A main window opened later gets its own
	let second = makeWindow({ items: [], collection: null });
	env.context.__win2 = second;
	vm.runInContext("onMainWindowLoad({ window: this.__win2 })", env.context);
	assert.ok(second.document.getElementById("zotero-bridge-tb-button"));
	assert.equal(env.ZB.toolbar.windowCount, 2);

	// Shutdown (disable, update, quit): gone from every window, including one Zotero no longer lists
	let toolbarZB = env.ZB.toolbar;
	await vm.runInContext("shutdown()", env.context);
	for (let d of [doc, second.document]) {
		assert.equal(d.getElementById("zotero-bridge-tb-button"), null);
		assert.equal(d.getElementById("zotero-bridge-tb-popup"), null);
		assert.equal(d.getElementById("zotero-bridge-toolbar-css"), null);
	}
	assert.equal(toolbarZB.windowCount, 0);
	assert.equal(env.observersOf(P + "feature.toolbarButton"), 0);
	assert.equal(env.observersOf(P + "features.identity"), 0);
	// The key handler went with it: ArrowRight on 新增筆記 is Zotero's again
	let note = doc.getElementById("zotero-tb-note-add");
	note.focus();
	let ev = key(env, note, "ArrowRight");
	assert.equal(ev.defaultPrevented, false);
	assert.equal(doc.activeElement, note);
	assert.deepEqual(env.errors, []);
});

test("a window without Zotero's items toolbar gets no button and no error", async () => {
	let env = await setup();
	let bare = new JSDOM("<!DOCTYPE html><html><body></body></html>").window;
	bare.MozXULElement = { insertFTLIfNeeded: () => {} };
	env.context.__bare = bare;
	vm.runInContext("onMainWindowLoad({ window: this.__bare })", env.context);
	assert.equal(bare.document.getElementById("zotero-bridge-tb-button"), null);
	vm.runInContext("onMainWindowUnload({ window: this.__bare })", env.context);
	assert.deepEqual(env.errors, []);
});

test("menu, fresh profile (🎓): 快速指令… first, captions 1–6, exactly the 15 🎓 entries, bundles, 更多…, settings last", async () => {
	let env = await setup();
	let F = env.ZB.features;
	assert.equal(F.identity(), "graduate");
	let { popup, groups, entries, bundles, more, separators, moreMenu } = openMenu(env);
	assert.deepEqual(groups, STAGE_IDS);
	assert.deepEqual(entries, GRADUATE);
	assert.equal(count(entries), 15, "≤ 18 top-level entries");
	assert.deepEqual(bundles, GRADUATE_BUNDLES, "PubMed 追蹤 is off in 🎓");
	assert.deepEqual(more, GRADUATE_MORE);
	assert.deepEqual(separators, ["search", "inbox", "screen", "read", "write", "more", "settings"], "no stage separator above the first stage");
	// 快速指令… first, with its shortcut, then 研究專案頁…, then their separator
	let first = popup.firstElementChild;
	assert.equal(first.getAttribute("data-zb-entry"), "palette");
	assert.equal(first.getAttribute("data-l10n-id"), "zotero-bridge-cmd-palette");
	assert.equal(first.getAttribute("acceltext"), "Ctrl+Shift+P");
	let project = first.nextElementSibling;
	assert.equal(project.getAttribute("data-zb-entry"), "project");
	assert.equal(project.localName, "menuitem");
	assert.equal(project.getAttribute("data-l10n-id"), "zotero-bridge-cmd-project");
	assert.equal(project.hidden, false);
	assert.equal(project.nextElementSibling.localName, "menuseparator");
	assert.equal(project.nextElementSibling.hidden, false);
	assert.equal(popup.querySelectorAll('[data-zb-entry="project"]').length, 1, "outside the stages: once");
	// Stage captions come from Fluent (both locales)
	let captions = [...popup.querySelectorAll(":scope > .zotero-bridge-tb-caption")];
	assert.deepEqual(captions.map(c => c.getAttribute("data-l10n-id")), STAGE_IDS.map(id => `zotero-bridge-stage-${id}`));
	// Without a menucaption element (jsdom) the label is a disabled item: never a command
	assert.ok(captions.every(c => c.getAttribute("disabled") === "true"));
	// Bundles: a submenu with its own label, two levels at most, each leaf with its own label and entry ID
	let search = popup.querySelector('[data-zb-bundle="search"]');
	assert.equal(search.localName, "menu");
	assert.equal(search.getAttribute("data-l10n-id"), "zotero-bridge-bundle-search");
	assert.equal(search.querySelector('[data-zb-entry="quick-search"]').getAttribute("data-l10n-id"), "zotero-bridge-search-tools");
	for (let b of popup.querySelectorAll("[data-zb-bundle]")) assert.equal(b.querySelectorAll("menu").length, 0, "no third level");
	assert.equal(popup.querySelector('[data-zb-bundle="progress"]').getAttribute("data-l10n-id"), "zotero-bridge-bundle-progress");
	// 篩選所選文獻 keeps its decisions submenu
	assert.equal(popup.querySelector(':scope > [data-zb-entry="screen"]').localName, "menu");
	// 更多…: after stage 6, one submenu, its stages under captions, plain commands only
	assert.equal(moreMenu.localName, "menu");
	assert.equal(moreMenu.parentNode, popup);
	assert.equal(moreMenu.getAttribute("data-zb-more"), "true");
	assert.equal(moreMenu.getAttribute("data-l10n-id"), "zotero-bridge-toolbar-more");
	assert.equal(moreMenu.nextElementSibling.getAttribute("data-zb-group-separator"), "settings");
	let moreCaptions = [...moreMenu.querySelectorAll("[data-zb-more-group]")];
	assert.deepEqual(moreCaptions.map(c => c.getAttribute("data-l10n-id")), ["zotero-bridge-stage-read", "zotero-bridge-stage-write"]);
	assert.ok(moreCaptions.every(c => c.classList.contains("zotero-bridge-caption")));
	assert.equal(moreMenu.querySelectorAll("menu").length, 0, "nothing three levels deep");
	assert.equal(moreMenu.querySelector('[data-zb-entry="sync-obsidian"]').getAttribute("data-l10n-id"), "zotero-bridge-menu-obsidian");
	assert.equal(moreMenu.querySelector('[data-zb-entry="synthesis"]').getAttribute("data-l10n-id"), "zotero-bridge-menu-synthesis");
	// Variant commands not placed by the layout stay out of the toolbar (right-click menus, 快速指令)
	assert.equal(popup.querySelector('[data-zb-entry="search-item"]'), null);
	let last = popup.lastElementChild;
	assert.equal(last.getAttribute("data-zb-entry"), "settings");
	assert.equal(last.getAttribute("data-l10n-id"), "zotero-bridge-toolbar-settings");
	// No icons in the menu: the button carries the plugin's icon
	assert.equal(popup.querySelectorAll("[image], [icon]").length, 0);
	// Built from the model each time: opening again gives the same menu, nothing doubled
	openMenu(env);
	assert.equal(popup.querySelectorAll('[data-zb-entry="sync"]').length, 1);
	assert.equal(popup.querySelectorAll("[data-zb-more]").length, 1);
	assert.deepEqual(env.errors, []);
});

test("開始使用 ZotMax…: next to 設定… for everyone; the first entry only while a new user has no note yet", async () => {
	let env = await setup();
	let { ZB } = env;
	let top = () => [...openMenu(env).popup.children].map(el => el.getAttribute("data-zb-entry") || (el.localName === "menuseparator" ? "—" : "…"));
	// Someone who had ZotMax before 1.5.0 never gets the pref: the old place
	assert.equal(ZB.setup.waiting(), false);
	let before = top();
	same(before.slice(0, 3), ["palette", "project", "—"]);
	same(before.slice(-6), ["—", "report-issue", "trial-feedback", "—", "setup-wizard", "settings"]);
	// A new user: first, and everything else where it was
	env.prefStore[P + "setup.firstNote"] = "waiting";
	let waiting = top();
	assert.equal(waiting[0], "setup-wizard");
	same(waiting.slice(1), before.filter(id => id !== "setup-wizard"));
	// It opens the window at the screen that fits
	let opened = [];
	ZB.setup.open = (win, opts) => { opened.push([win === env.win, opts.screen]); };
	openMenu(env).popup.querySelector('[data-zb-entry="setup-wizard"]').dispatchEvent(new env.win.Event("command", { bubbles: true }));
	same(opened, [[true, "auto"]]);
	// The first note is there: back to its place, the same menu, without a restart
	ZB.setup.noteWritten();
	same(top(), before);
	assert.deepEqual(env.errors, []);
});

test("switches: turning on 文獻探討草稿 puts it in 更多… without a restart; hidden entries, one-item and empty bundles, empty stages", async () => {
	let env = await setup();
	let F = env.ZB.features;
	F.setEnabled("reviewDraft", true);
	let { more, popup } = openMenu(env);
	assert.deepEqual(more.write, ["synthesis", "review-draft", "pico-table", "bibliography", "export-collection", "word-style", "planet-build", "concepts"]);
	let draft = popup.querySelector('[data-zb-more] [data-zb-entry="review-draft"]');
	assert.equal(draft.getAttribute("data-l10n-id"), "zotero-bridge-menu-review-draft");
	assert.equal(env.ZB.commands.get("review-draft").label, "產生文獻探討草稿（AI）");
	// Only 快速搜尋 left of 檢索: no submenu; nothing left of 引文追蹤: gone; nothing left in stage 1: no caption
	for (let id of ["searchLog", "searchValidation", "citationChase", "topicWizard", "pico"]) F.setEnabled(id, false);
	let groups;
	let entries;
	let separators;
	({ groups, entries, separators, popup } = openMenu(env));
	assert.deepEqual(entries.search, ["quick-search"]);
	assert.equal(popup.querySelector(':scope > [data-zb-entry="quick-search"]').localName, "menuitem");
	assert.equal(popup.querySelector('[data-zb-bundle="chase"]'), null);
	assert.deepEqual(groups, ["search", "inbox", "screen", "read", "write"]);
	assert.equal(popup.querySelector('[data-zb-group="question"]'), null);
	assert.deepEqual(separators, ["inbox", "screen", "read", "write", "more", "settings"], "the first visible stage has no separator above it");
	// 更多… hides when nothing is left for it (整理 Obsidian 資料夾結構, which has no switch, taken out for this check)
	for (let id of ["sync", "status", "synthesis", "reviewDraft", "pico", "bibliography", "apaZh", "dashboard", "concepts"]) F.setEnabled(id, false);
	env.ZB.commands.get("vault-layout").when = () => false;
	let more2;
	({ more: more2, separators } = openMenu(env));
	assert.equal(more2, null);
	assert.equal(separators.at(-1), "settings");
	assert.ok(!separators.includes("more"));
	assert.deepEqual(env.errors, []);
});

test("identity: 🩺 and ⚙️ change the next opened menu without a restart (the identity alone, or with its switches)", async () => {
	let env = await setup();
	let F = env.ZB.features;
	// The identity alone (switches as they are): the 🩺 layout, everything else that is on in 更多…
	F.setIdentity("clinical");
	// Rebuilt as soon as the identity changes, before the menu opens
	let popup = env.doc.getElementById("zotero-bridge-tb-popup");
	assert.equal(popup.querySelector('[data-zb-bundle="search"]'), null);
	assert.ok(popup.querySelector(':scope > [data-zb-entry="search-log"]'));
	let { entries, bundles, more } = openMenu(env);
	assert.deepEqual(entries, CLINICAL);
	assert.deepEqual(bundles, { "ai-notes": GRADUATE_BUNDLES["ai-notes"], "appraise": GRADUATE_BUNDLES.appraise }, "GRADE is still on");
	assert.deepEqual(more.question, ["topic-wizard"]);
	assert.deepEqual(more.inbox, ["topic-bot-setup", "topic-bot-run", "topic-bot-import"]);
	// With its switches: GRADE, the bot and the writing tools go
	F.applyIdentity("clinical");
	({ entries, bundles, more } = openMenu(env));
	assert.deepEqual(entries, CLINICAL);
	assert.equal(count(entries), 11);
	assert.deepEqual(bundles, { "ai-notes": GRADUATE_BUNDLES["ai-notes"], "appraise": ["appraisal-coach", "appraisal-summary"] });
	assert.deepEqual(more, { screen: ["dedup"], read: ["sync-obsidian", "sync-notion", "status", "vault-layout"], write: ["bibliography", "export-collection"] });

	// ⚙️ 完整: every command top-level in its stage, no bundles, no 更多…
	F.applyIdentity("complete");
	let groups;
	let popup2;
	({ groups, entries, bundles, more, popup: popup2 } = openMenu(env));
	assert.deepEqual(groups, STAGE_IDS);
	assert.deepEqual(entries, COMPLETE, "resume, stop, discard, the AI batch entries and undo only while they apply");
	assert.deepEqual(bundles, {});
	assert.equal(more, null);
	assert.equal(popup2.querySelector(':scope > [data-zb-entry="search-item"]').localName, "menu", "variant commands as submenus, as before");
	// A stage whose entries are all off hides with its caption and separator
	for (let id of ["topicWizard", "pico", "screening", "sync", "status"]) F.setEnabled(id, false);
	let separators;
	({ groups, entries, separators } = openMenu(env));
	assert.deepEqual(groups, ["search", "inbox", "read", "write"]);
	assert.equal(entries.screen, undefined);
	assert.deepEqual(entries.read, ["appraisal-summary", "grade", "vault-layout"], "AI notes (and 讀懂統計) need the sync");
	assert.deepEqual(separators, ["inbox", "read", "write", "settings"]);

	// Back to 🎓 (identity only): the layout again, the extra switches in 更多…
	F.setIdentity("graduate");
	({ entries, more } = openMenu(env));
	assert.deepEqual(entries.inbox, ["bundle:inbox", "zh-meta"]);
	assert.deepEqual(more.inbox, ["classify"]);
	assert.deepEqual(env.errors, []);
});

test("conditional entries follow the state: batches at the end of stage 5, undo entries after their command or in 更多…", async () => {
	let env = await setup();
	let { ZB, Zotero } = env;
	let { entries } = openMenu(env);
	assert.deepEqual(entries.read, GRADUATE.read);
	// A stopped batch with items left: resume, with the count, and discard, top-level at the end of stage 5
	Zotero.Prefs.set(P + "batch.pending", JSON.stringify({ action: { targets: ["obsidian"], ai: "reuse" }, remaining: ["1/A", "1/B"], failed: ["1/C"], total: 3, running: false }));
	({ entries } = openMenu(env));
	assert.deepEqual(entries.read, [...GRADUATE.read, "resume", "discard"]);
	let resume = env.doc.querySelector('[data-zb-entry="resume"]');
	assert.equal(resume.getAttribute("data-l10n-id"), "zotero-bridge-menu-resume");
	assert.deepEqual(JSON.parse(resume.getAttribute("data-l10n-args")), { count: 3 });
	// Resuming syncs: hidden with the sync switched off, as in the Tools menu (discarding stays possible)
	ZB.features.setEnabled("sync", false);
	({ entries } = openMenu(env));
	assert.deepEqual(entries.read, ["bundle:appraise", "discard"]);
	ZB.features.setEnabled("sync", true);
	// A batch that is running in this session: stop, and neither resume nor discard (like the Tools menu)
	let realStatus = ZB.main.batchStatus;
	ZB.main.batchStatus = () => ({ running: true, active: true, pending: { remaining: ["1/A"], failed: [] }, count: 1 });
	({ entries } = openMenu(env));
	assert.deepEqual(entries.read, [...GRADUATE.read, "stop"]);
	ZB.main.batchStatus = realStatus;
	// A batch record still marked running, but nothing runs (Zotero quit mid-batch): resume it
	Zotero.Prefs.set(P + "batch.pending", JSON.stringify({ action: { targets: ["obsidian"], ai: "reuse" }, remaining: ["1/A"], failed: [], total: 1, running: true }));
	({ entries } = openMenu(env));
	assert.deepEqual(entries.read, [...GRADUATE.read, "resume", "discard"]);
	Zotero.Prefs.set(P + "batch.pending", "");
	// A classification to undo, 文獻自動分類 off (🎓): in 更多…, as in the Tools menu
	Zotero.Prefs.set(P + "classify.lastRun", JSON.stringify({ at: "2026-10-01", libraries: [] }));
	let more;
	({ entries, more } = openMenu(env));
	assert.deepEqual(more.inbox, ["classify-undo"]);
	// On: next to it
	ZB.features.setEnabled("autoClassify", true);
	({ more } = openMenu(env));
	assert.deepEqual(more.inbox, ["classify", "classify-undo"]);
	// A 中文文獻補強 run to undo: right after it, top-level; with the switch off, in 更多…
	Zotero.Prefs.set(P + "zhMeta.lastRun", JSON.stringify({ at: "2026-10-01", items: [{ libraryID: 1, key: "K", fields: {} }] }));
	({ entries } = openMenu(env));
	assert.deepEqual(entries.inbox, ["bundle:inbox", "zh-meta", "zh-meta-undo"]);
	ZB.features.setEnabled("zhMeta", false);
	({ entries, more } = openMenu(env));
	assert.deepEqual(entries.inbox, ["bundle:inbox"]);
	assert.deepEqual(more.inbox, ["zh-meta-undo", "classify", "classify-undo"]);
	ZB.features.setEnabled("zhMeta", true);
	Zotero.Prefs.set(P + "zhMeta.lastRun", "");
	// AI batches pending: 檢查 AI 批次進度, and 取消 AI 批次 while one has not ended
	ZB.aiBatch.readState = () => ({ batches: [{ id: "b1", status: "in_progress" }] });
	({ entries } = openMenu(env));
	assert.deepEqual(entries.read, [...GRADUATE.read, "ai-batch-check", "ai-batch-cancel"]);
	ZB.aiBatch.readState = () => ({ batches: [{ id: "b1", status: "ended" }] });
	({ entries } = openMenu(env));
	assert.deepEqual(entries.read, [...GRADUATE.read, "ai-batch-check"]);
	// ⚙️ 完整: where the catalog puts them, as before
	ZB.features.applyIdentity("complete");
	({ entries } = openMenu(env));
	assert.deepEqual(entries.read.slice(-3), ["explain-stats", "ai-batch-check", "vault-layout"]);
	assert.deepEqual(entries.inbox.slice(-2), ["classify", "classify-undo"]);
	assert.deepEqual(env.errors, []);
});

test("the 工具列按鈕 switch hides and shows the button live", async () => {
	let env = await setup();
	let button = env.doc.getElementById("zotero-bridge-tb-button");
	assert.equal(button.hidden, false);
	env.ZB.features.setEnabled("toolbarButton", false);
	assert.equal(button.hidden, true);
	// Hidden: the arrow keys skip it
	let note = env.doc.getElementById("zotero-tb-note-add");
	note.focus();
	key(env, note, "ArrowRight");
	assert.equal(env.doc.activeElement, note);
	env.ZB.features.applyIdentity("complete");
	assert.equal(button.hidden, false);
	// Switched off before the window opens: added hidden
	let env2 = await setup({ prefs: { [P + "feature.toolbarButton"]: false, [P + "features.version"]: 2 } });
	assert.equal(env2.doc.getElementById("zotero-bridge-tb-button").hidden, true);
});

test("commands call the existing functions with the main window's selection (top-level, bundle leaves, 更多…)", async () => {
	let env = await setup();
	let { ZB, MockItem, selection } = env;
	let calls = [];
	let spy = name => (...args) => {
		calls.push([name, ...args]);
		return Promise.resolve();
	};
	ZB.main.run = spy("run");
	ZB.main.runSynthesis = spy("runSynthesis");
	ZB.classify.run = spy("classify.run");
	ZB.screening.dedupCollection = spy("dedupCollection");
	ZB.screening.setDecision = spy("setDecision");
	ZB.citationChase.chaseItems = spy("chaseItems");
	ZB.reviewDraft.run = spy("reviewDraft.run");
	ZB.status.runPass = spy("status.runPass");
	let a = new MockItem("journalArticle", { title: "A" });
	let b = new MockItem("journalArticle", { title: "B" });
	let pdf = new MockItem("attachment");
	pdf.parentID = a.id;
	let collection = { id: 7, name: "跌倒回顧", libraryID: 1 };
	ZB.adapter.itemsInCollection = (c, sub) => (c === collection && sub ? [a, b] : []);
	let where = id => {
		let el = env.doc.querySelector(`#zotero-bridge-tb-popup [data-zb-entry="${id}"]`);
		if (el.closest("[data-zb-more]")) return "more";
		let bundle = el.closest("[data-zb-bundle]");
		return bundle ? `bundle:${bundle.getAttribute("data-zb-bundle")}` : "top";
	};

	// 🎓: top-level, in a bundle, in 更多…
	selection.items = [a, pdf, b];
	selection.collection = collection;
	await command(env, "sync");
	assert.equal(where("sync"), "top");
	same(calls.pop(), ["run", [a, b], { targets: ["notion", "obsidian"], ai: "missing" }]);
	await command(env, "sync-no-ai");
	assert.equal(where("sync-no-ai"), "bundle:ai-notes");
	same(calls.pop(), ["run", [a, b], { targets: ["notion", "obsidian"], ai: "reuse" }]);
	await command(env, "regenerate");
	same(calls.pop(), ["run", [a, b], { targets: ["notion", "obsidian"], ai: "regenerate" }]);
	await command(env, "chase-items");
	assert.equal(where("chase-items"), "bundle:chase");
	same(calls.pop(), ["chaseItems", [a, pdf, b], collection]);
	await command(env, "sync-obsidian");
	assert.equal(where("sync-obsidian"), "more");
	same(calls.pop(), ["run", [a, b], { targets: ["obsidian"], ai: "reuse" }]);
	await command(env, "status");
	assert.equal(where("status"), "more");
	same(calls.pop(), ["status.runPass"]);
	await command(env, "dedup");
	same(calls.pop(), ["dedupCollection", collection]);
	// Selected items: the item menu's scope (the collection only names where they were picked)
	await command(env, "synthesis");
	assert.equal(where("synthesis"), "more");
	same(calls.pop(), ["runSynthesis", [a, pdf, b], { label: "跌倒回顧（選取）", collection: null }]);
	await command(env, "screen-ta-include");
	same(calls.pop(), ["setDecision", [a, b], { stage: "ta", decision: "include" }]);

	// 篩選所選文獻 › 全文：排除（原因）: one entry per reason from the screening settings, in the same
	// submenu (two levels below the button), filled each time it opens
	let screenPopup = env.doc.querySelector('[data-zb-entry="screen"] > menupopup');
	screenPopup.dispatchEvent(new env.win.Event("popupshowing"));
	let reasons = [...screenPopup.querySelectorAll('[data-zb-variant="screen-ft-exclude"]')];
	assert.equal(reasons.length, Math.min(ZB.screening.config().reasons.length, ZB.screening.MAX_MENU_REASONS));
	assert.equal(screenPopup.querySelectorAll("menupopup").length, 0, "no third level");
	let first = reasons[0];
	let reason = ZB.screening.config().reasons[0];
	assert.equal(first.getAttribute("data-zb-entry"), `screen-ft-exclude:${reason}`);
	assert.equal(first.getAttribute("data-l10n-id"), "zotero-bridge-cmd-screen-ft-exclude-reason");
	assert.deepEqual(JSON.parse(first.getAttribute("data-l10n-args")), { reason });
	first.dispatchEvent(new env.win.Event("command"));
	await new Promise(resolve => setTimeout(resolve, 10));
	same(calls.pop(), ["setDecision", [a, b], { stage: "ft", decision: "exclude", reason }]);

	// ⚙️ 完整: the optional commands, top-level
	ZB.features.applyIdentity("complete");
	await command(env, "classify");
	assert.equal(where("classify"), "top");
	same(calls.pop(), ["classify.run", [a, pdf, b]]);
	// Only a collection selected: the collection commands' items and scope
	selection.items = [];
	await command(env, "classify");
	same(calls.pop(), ["classify.run", [a, b]]);
	await command(env, "synthesis");
	same(calls.pop(), ["runSynthesis", [a, b], { label: "跌倒回顧", collection }]);
	await command(env, "review-draft");
	let [name, items, scope, context] = calls.pop();
	assert.equal(name, "reviewDraft.run");
	same(items, [a, b]);
	assert.equal(scope.collection, collection);
	assert.equal(context.collectionTreeRows[0].ref, collection);
	assert.equal(context.collectionTreeRows[0].isCollection(), true);

	await command(env, "settings");
	assert.deepEqual(env.opened, ["zotero-bridge-prefs"]);
	assert.deepEqual(env.errors, []);
});

test("nothing suitable selected: the plugin's usual message, and nothing runs", async () => {
	let env = await setup();
	let { ZB, descriptions } = env;
	let calls = [];
	ZB.main.run = (...args) => { calls.push(args); return Promise.resolve(); };
	ZB.screening.setDecision = (...args) => { calls.push(args); return Promise.resolve(); };
	ZB.screening.generateReport = (...args) => { calls.push(args); return Promise.resolve(); };
	ZB.appraisalForm.exportSummary = (...args) => { calls.push(args); return Promise.resolve(); };
	// An attachment without a parent is no literature item
	let loose = new env.MockItem("attachment");
	env.selection.items = [loose];
	await command(env, "sync");
	assert.equal(descriptions.pop(), "請先選取文獻。");
	await command(env, "screen-clear");
	assert.equal(descriptions.pop(), "請先選取文獻。");
	await command(env, "prisma");
	assert.equal(descriptions.pop(), "請先在左側選取系統性回顧的分類（回顧專案）。");
	// In the 評讀 bundle
	await command(env, "appraisal-summary");
	assert.equal(descriptions.pop(), "請先在左側選取分類。");
	// The existing functions' own messages where they already have one (文獻自動分類 is optional: on for this, in 更多…)
	ZB.features.setEnabled("autoClassify", true);
	env.selection.items = [];
	await command(env, "classify");
	assert.equal(descriptions.pop(), "請先選取文獻，或在分類上按右鍵。");
	assert.deepEqual(calls, []);
	assert.deepEqual(env.errors, []);
});

test("研究專案頁…: right after 快速指令…, hidden with its switch (live), opens the project window for the selected collection", async () => {
	let env = await setup();
	let { ZB, selection } = env;
	let F = ZB.features;
	let calls = [];
	ZB.project.open = (...args) => {
		calls.push(args);
		return Promise.resolve(null);
	};
	let collection = { id: 7, name: "跌倒回顧", libraryID: 1 };
	selection.collection = collection;
	let { popup } = openMenu(env);
	let project = popup.querySelector('[data-zb-entry="project"]');
	assert.equal(project.previousElementSibling.getAttribute("data-zb-entry"), "palette");
	await command(env, "project");
	assert.equal(calls.length, 1);
	assert.equal(calls[0][0], collection, "the selected collection");
	assert.equal(calls[0][1], env.win, "the button's main window");
	// No collection selected (the library root): the window decides (last project, else the picker)
	selection.collection = null;
	await command(env, "project");
	assert.equal(calls[1][0], null);
	// Switched off: hidden on the next open; the separator stays for 快速指令…; on again: back
	F.setEnabled("projectPage", false);
	({ popup } = openMenu(env));
	assert.equal(popup.querySelector('[data-zb-entry="project"]').hidden, true);
	assert.equal(popup.querySelector("[data-zb-palette-separator]").hidden, false);
	F.setEnabled("projectPage", true);
	({ popup } = openMenu(env));
	assert.equal(popup.querySelector('[data-zb-entry="project"]').hidden, false);
	// An identity change rebuilds the menu right away; the entry keeps its place in every identity
	for (let identity of ["clinical", "complete", "graduate"]) {
		F.applyIdentity(identity);
		({ popup } = openMenu(env));
		let el = popup.querySelector('[data-zb-entry="project"]');
		assert.equal(el.previousElementSibling.getAttribute("data-zb-entry"), "palette", identity);
		assert.equal(el.hidden, false, `${identity}: on in every identity`);
	}
	assert.deepEqual(env.errors, []);
});

test("更新研究儀表板 and 開啟群島地圖: never in 🎓/🩺 更多… even when on (they are in the 研究專案頁 window); ⚙️ 完整 keeps them", async () => {
	let env = await setup();
	let F = env.ZB.features;
	F.setEnabled("dashboard", true);
	F.setEnabled("planetMap", true);
	let { popup, more } = openMenu(env);
	for (let id of ["dashboard", "planet-map"]) assert.equal(popup.querySelector(`[data-zb-entry="${id}"]`), null, `🎓: ${id}`);
	assert.ok(!more.write.includes("dashboard"));
	F.applyIdentity("clinical");
	for (let id of ["dashboard", "planetMap"]) F.setEnabled(id, true);
	({ popup } = openMenu(env));
	for (let id of ["dashboard", "planet-map"]) assert.equal(popup.querySelector(`[data-zb-entry="${id}"]`), null, `🩺: ${id}`);
	F.applyIdentity("complete");
	({ popup } = openMenu(env));
	for (let id of ["dashboard", "planet-map"]) assert.ok(popup.querySelector(`:scope > [data-zb-entry="${id}"]`), `⚙️: ${id} top-level`);
	assert.deepEqual(env.errors, []);
});

test("研究專案頁 switched off: 更新研究儀表板 and 開啟群島地圖 are back in 🎓/🩺 更多… (no window to reach them through), live", async () => {
	let env = await setup();
	let F = env.ZB.features;
	F.setEnabled("dashboard", true);
	F.setEnabled("planetMap", true);
	F.setEnabled("projectPage", false);
	let { more } = openMenu(env);
	assert.deepEqual(more.write.filter(id => ["dashboard", "planet-map"].includes(id)), ["dashboard", "planet-map"], "🎓");
	F.applyIdentity("clinical");
	for (let id of ["dashboard", "planetMap"]) F.setEnabled(id, true);
	F.setEnabled("projectPage", false);
	({ more } = openMenu(env));
	assert.deepEqual(more.write.filter(id => ["dashboard", "planet-map"].includes(id)), ["dashboard", "planet-map"], "🩺");
	// On again: in the window only
	F.setEnabled("projectPage", true);
	({ more } = openMenu(env));
	assert.ok(!(more.write || []).some(id => ["dashboard", "planet-map"].includes(id)));
	assert.deepEqual(env.errors, []);
});

test("keyboard: the arrow keys reach the button from 新增筆記 and back; Tab goes on to the search box", async () => {
	let env = await setup();
	let { doc } = env;
	let note = doc.getElementById("zotero-tb-note-add");
	let button = doc.getElementById("zotero-bridge-tb-button");
	let search = doc.getElementById("zotero-tb-search");
	note.focus();
	let ev = key(env, note, "ArrowRight");
	assert.equal(doc.activeElement, button);
	assert.equal(ev.defaultPrevented, true);
	// The last button in the row
	key(env, button, "ArrowRight");
	assert.equal(doc.activeElement, button);
	key(env, button, "ArrowLeft");
	assert.equal(doc.activeElement, note);
	key(env, note, "ArrowRight");
	key(env, button, "Tab");
	assert.equal(doc.activeElement, search);
	// Shift+Tab: like Zotero's own buttons in this row, to the collection search
	let clicked = 0;
	doc.getElementById("zotero-tb-collections-search").addEventListener("click", () => clicked++);
	button.focus();
	key(env, button, "Tab", { shiftKey: true });
	assert.equal(clicked, 1);
	// Keys that open the menu stay the button's own
	for (let k of ["Enter", " ", "ArrowDown"]) assert.equal(key(env, button, k).defaultPrevented, false, k);
	// Other buttons in the row are left to Zotero
	assert.equal(key(env, doc.getElementById("zotero-tb-add"), "ArrowRight").defaultPrevented, false);
});
