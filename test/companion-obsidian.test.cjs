// obsidian/plugin.cjs: the panel 「證據與主張」 as Obsidian runs it, main.js of the build in a vault with real
// literature notes. The fake Obsidian does what tripped earlier versions in the real program: its classes own their
// field names (writing one of ours over them throws), the cache learns of a new file only later, a create on an
// existing path or in a missing folder fails, and a callout in live preview is a widget the editor knows nothing about.
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const Records = require("../content/records.js");
const core = require("../content/core.js");
const fulltext = require("../content/fulltext-md.js");
const { sampleItem, AI_MD } = require("./fixtures.cjs");

let files;
test.before(async () => {
	files = Object.fromEntries((await import("../scripts/build.mjs")).companionFiles().map(f => [f.name, f.data.toString("utf8")]));
});

// ── Obsidian ────────────────────────────────────────────────────────────

/** The part of YAML our notes use: "key: value", JSON strings, numbers, block lists. */
function frontmatter(text) {
	let block = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
	// Git's conflict marks: YAML that can't be read, so Obsidian's cache has no frontmatter
	if (!block || /^(<<<<<<<|=======|>>>>>>>)/m.test(block[1])) return undefined;
	let value = s => (/^"/.test(s) ? JSON.parse(s) : /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s === "[]" ? [] : s);
	let out = {}, key = "";
	for (let line of block[1].split("\n")) {
		let pair = /^([\w-]+):(?: (.*))?$/.exec(line), item = /^\s+- (.*)$/.exec(line);
		if (pair) out[key = pair[1]] = pair[2] === undefined ? null : value(pair[2].trim());
		else if (item) out[key] = [...(out[key] || []), value(item[1].trim())];
	}
	return out;
}

/** Fields that belong to Obsidian's class: a subclass may read them, and may set only those in `ours`. */
function own(object, fields, ours = []) {
	for (let [key, start] of Object.entries(fields)) {
		let current = start;
		Object.defineProperty(object, key, {
			configurable: true, enumerable: true, get: () => current,
			set(v) {
				if (!ours.includes(key)) throw new Error(`"${key}" belongs to Obsidian`);
				current = v;
			},
		});
	}
}

function events() {
	let handlers = {};
	return {
		on: (name, run) => ((handlers[name] = handlers[name] || []).push(run), { name, run }),
		trigger: (name, ...args) => (handlers[name] || []).forEach(run => run(...args)),
	};
}

function createObsidian(notes, { language = "zh", local = {}, data = null } = {}) {
	let dom = new JSDOM("<!DOCTYPE html><body><div id='main'></div><div id='side'></div></body>", { url: "app://obsidian.md/", pretendToBeVisual: true });
	let { window } = dom, { document } = window;
	let host = { dom, window, document, notices: [], menus: [], modals: [], commands: {}, opened: [], saves: [], data, local, writes: [], trashed: [], errors: [], splits: [], pickers: [] };

	// Obsidian's additions to the DOM
	Object.assign(window.HTMLElement.prototype, {
		createEl(tag, { cls, text, attr } = {}) {
			let node = document.createElement(tag);
			if (cls) node.className = cls;
			if (text) node.textContent = text;
			for (let [k, v] of Object.entries(attr || {})) node.setAttribute(k, v);
			return this.appendChild(node);
		},
		createDiv(o) { return this.createEl("div", o); },
		addClass(...c) { this.classList.add(...c); },
		toggleClass(c, on) { this.classList.toggle(c, on); },
	});
	Object.defineProperty(window.Node.prototype, "win", { get: () => window });

	class TFile {
		constructor(path, text) {
			this.path = path;
			this.name = path.split("/").pop();
			this.extension = this.name.split(".").pop();
			this.basename = this.name.slice(0, -this.extension.length - 1);
			this.stat = { mtime: ++clock };
			this.text = text;
		}
	}
	let clock = 1, tree = new Map(), folders = new Set(), cache = new Map();
	let bus = events(), meta = events(), desk = events();
	let folderOf = path => path.split("/").slice(0, -1).join("/");
	let mkdir = (path) => { for (let p = path; p; p = folderOf(p)) folders.add(p); };
	let index = (file, quiet) => {
		cache.set(file, { frontmatter: frontmatter(file.text) });
		if (!quiet) meta.trigger("changed", file);
	};
	let write = (file, text) => {
		host.writes.push(file.path);
		file.text = text;
		file.stat = { mtime: ++clock };
		bus.trigger("modify", file);
		// Later, as in the real program: until then the cache has the old version, or nothing
		if (file.extension === "md") setTimeout(() => index(file), 30);
	};
	let vault = Object.assign(bus, {
		getMarkdownFiles: () => [...tree.values()].filter(f => f.extension === "md"),
		getAbstractFileByPath: path => tree.get(path) || (folders.has(path) ? { path } : null),
		read: async f => f.text,
		cachedRead: async f => f.text,
		create: async (path, text) => {
			if (host.readOnly) throw new Error("EROFS: read-only file system");
			if (tree.has(path)) throw new Error("File already exists.");
			if (folderOf(path) && !folders.has(folderOf(path))) throw new Error(`ENOENT: no such file or directory, open '${path}'`);
			let file = new TFile(path, "");
			tree.set(path, file);
			write(file, text);
			return file;
		},
		createFolder: async (path) => {
			if (folders.has(path)) throw new Error("Folder already exists.");
			mkdir(path);
		},
		process: async (file, change) => {
			if (host.readOnly) throw new Error("EROFS: read-only file system");
			if (tree.get(file.path) !== file) throw new Error("ENOENT: no such file or directory");
			write(file, change(file.text));
			return file.text;
		},
		adapter: { exists: async path => tree.has(path) || folders.has(path) },
		readBinary: async f => f.data,
		createBinary: async (path, data) => {
			assert.ok(data instanceof ArrayBuffer || Object.prototype.toString.call(data) === "[object ArrayBuffer]");
			if (tree.has(path)) throw new Error("File already exists.");
			let file = new TFile(path, "");
			file.data = data;
			tree.set(path, file);
			return file;
		},
	});

	class MarkdownView { getViewType() { return "markdown"; } }
	let leaves = [];
	/** As in Obsidian: the text of the note, with a cursor. */
	let editorOf = (file) => {
		let selected = "", at = 0;
		let offset = ({ line, ch }) => file.text.split("\n").slice(0, line).reduce((n, l) => n + l.length + 1, 0) + ch;
		let position = (n) => { let before = file.text.slice(0, n).split("\n"); return { line: before.length - 1, ch: before.at(-1).length }; };
		return {
			select(text) { assert.ok(file.text.includes(text), text); selected = text; },
			getValue: () => file.text, getSelection: () => selected, getLine: n => file.text.split("\n")[n],
			getCursor: () => position(selected ? file.text.indexOf(selected) : at),
			setCursor(p) { at = offset(p); },
			posToOffset: offset, offsetToPos: position,
			replaceRange(text, from, to = from) { write(file, file.text.slice(0, offset(from)) + text + file.text.slice(offset(to))); },
			scrollIntoView() {}, focus() { host.focused = file.path; },
		};
	};
	/** A tab of the main area. */
	let main = {}, sides = { left: { collapsed: false, collapse() { this.collapsed = true; } }, right: {} };
	let pane = (parent = {}) => {
		let leaf = {
			parent, getRoot: () => leaf.window || main, box: document.getElementById("main").createDiv(),
			show(file, mode) {
				if (!leaves.includes(leaf)) leaves.unshift(leaf);
				if (!leaf.view || leaf.view.file !== file) leaf.view = Object.assign(new MarkdownView(), { leaf, file, containerEl: leaf.box, contentEl: leaf.box, editor: editorOf(file), getViewData: () => file.text });
				leaf.view.getMode = () => mode;
				leaf.mode = mode;
			},
			getViewState: () => ({ type: leaf.view ? "markdown" : "empty", state: leaf.view ? { file: leaf.view.file.path, mode: leaf.mode, source: !!leaf.source } : {} }),
			getEphemeralState: () => ({ scroll: leaf.scroll || 0 }),
			async setViewState({ state }, { scroll = 0 } = {}) { leaf.show(tree.get(state.file), state.mode); Object.assign(leaf, { source: state.source, scroll }); },
			async openFile(file, { active = true } = {}) {
				host.opened.push([leaf.how === undefined ? "here" : leaf.how, file.path]);
				leaf.show(file, "preview");
				if (active) activate(leaf);
			},
			detach() { leaves.splice(leaves.indexOf(leaf), 1); leaf.box.remove(); },
		};
		return leaf;
	};
	let activate = (leaf) => {
		host.recent = leaf;
		desk.trigger("active-leaf-change", leaf);
	};
	let workspace = Object.assign(desk, {
		iterateAllLeaves: run => leaves.forEach(run),
		getMostRecentLeaf: () => (leaves.includes(host.recent) ? host.recent : leaves.find(l => l.view instanceof MarkdownView) || null),
		createLeafBySplit: (leaf, direction, before) => { assert.ok(leaves.includes(leaf)); let made = pane(); host.splits.push([leaf.view.file.path, direction, before ? "before" : "after"]); return made; },
		setActiveLeaf: activate,
		leftSplit: sides.left, rightSplit: sides.right,
		getLeavesOfType: type => leaves.filter(l => l.view && l.view.getViewType && l.view.getViewType() === type),
		getRightLeaf: () => host.leaf("side"),
		revealLeaf: async () => {},
		getLeaf: how => Object.assign(how === false && leaves.includes(host.recent) ? host.recent : pane(), { how }),
		onLayoutReady: run => (host.layoutReady ? run() : (host.whenReady = run)),
	});
	let app = {
		vault, workspace, scope: {}, fileManager: { processFrontMatter: async (file, change) => {
			let fm = frontmatter(file.text) || {}, before = Object.keys(fm);
			change(fm);
			let text = before.length ? file.text : `---\n---\n${file.text}`;
			for (let [k, v] of Object.entries(fm)) {
				if (!before.includes(k)) text = text.replace(/^---\n/, `---\n${k}: ${v}\n`);
				else if (typeof v === "string") text = text.replace(new RegExp(`^${k}: .*$`, "m"), `${k}: ${JSON.stringify(v)}`);
			}
			write(file, text);
		}, trashFile: async (f) => { tree.delete(f.path); cache.delete(f); host.trashed.push(f.path); bus.trigger("delete", f); } },
		metadataCache: Object.assign(meta, { getFileCache: f => cache.get(f) || null, getFirstLinkpathDest: name => [...tree.values()].find(f => f.path === name || f.name === name) || null }),
		openWithDefaultApp: async path => host.opened.push(["outside", path]),
		loadLocalStorage: key => (host.local[key] ? JSON.parse(host.local[key]) : null),
		saveLocalStorage: (key, value) => { host.local[key] = JSON.stringify(value); },
		viewRegistry: { getTypeByExtension: () => host.bases === false ? undefined : "bases" },
	};
	workspace.app = app;

	host.leaf = (where) => {
		let box = document.getElementById(where).createDiv();
		let leaf = {
			box, updateHeader() {}, getRoot: () => sides.right,
			async setViewState({ type }) {
				leaf.view = host.views[type](leaf);
				if (!leaves.includes(leaf)) leaves.push(leaf);
				await leaf.view.onOpen();
			},
			async detach() {
				await leaf.view.onClose();
				leaves.splice(leaves.indexOf(leaf), 1);
				box.remove();
			},
		};
		return leaf;
	};

	class ItemView {
		constructor(leaf) {
			let containerEl = leaf.box.createDiv(), contentEl = containerEl.createDiv({ cls: "view-content" });
			own(this, { leaf, app, containerEl, contentEl, headerEl: null, titleEl: null, actionsEl: null, icon: "", closeable: true, navigation: true, scope: null, _loaded: true, _events: [], _children: [] }, ["navigation", "scope"]);
		}
	}
	class Modal {
		constructor() {
			let containerEl = document.body.createDiv({ cls: "modal-container" });
			own(this, { app, containerEl, modalEl: containerEl, titleEl: containerEl.createDiv(), contentEl: containerEl.createDiv(), scope: {}, selection: null, shouldRestoreSelection: true });
			host.modals.push(this);
		}
		open() {}
		close() { this.containerEl.remove(); this.onClose(); }
	}
	class Plugin {
		constructor() { own(this, { app, manifest: { id: "zotmax" }, _loaded: true, _events: [], _children: [], _userDisabled: false }); }
		async loadData() { return host.data && JSON.parse(JSON.stringify(host.data)); }
		async saveData(d) { host.saves.push(host.data = JSON.parse(JSON.stringify(d))); }
		registerEditorSuggest(s) { host.suggest = s; }
		registerView(type, make) { (host.views = host.views || {})[type] = make; }
		addSettingTab(tab) { host.settings = tab; }
		addRibbonIcon(icon, title, run) { let b = document.body.createDiv(); b.addEventListener("click", run); return b; }
		addCommand(c) { host.commands[c.id] = c; }
		registerEvent(e) { assert.ok(e && e.name); }
		registerDomEvent(target, name, run) { target.addEventListener(name, run); }
		registerInterval(id) { (host.timers = host.timers || []).push(id); }
	}
	class Menu {
		constructor() { this.items = []; host.menus.push(this); }
		addItem(build) {
			let item = { setTitle(v) { item.title = v; return item; }, setIcon() { return item; }, setWarning() { return item; }, onClick(run) { item.run = run; return item; } };
			build(item);
			this.items.push(item);
		}
		addSeparator() {}
		showAtMouseEvent() {}
		showAtPosition() {}
	}
	class Setting {
		constructor(el) { this.el = el; }
		setName(t) { this.el.createEl("p", { text: t }); return this; }
		setDesc(t) { return this.setName(t); }
		addDropdown(build) {
			let s = this.el.createEl("select");
			let d = { addOptions(o) { for (let [value, text] of Object.entries(o)) s.createEl("option", { text, attr: { value } }); return d; }, setValue(v) { s.value = v; return d; }, onChange(run) { s.addEventListener("change", () => run(s.value)); return d; } };
			build(d);
		}
		addToggle(build) {
			let box = this.el.createEl("input", { attr: { type: "checkbox" } });
			let d = { setValue(v) { box.checked = v; return d; }, onChange(run) { box.addEventListener("change", () => run(box.checked)); return d; } };
			build(d);
		}
	}
	class FuzzySuggestModal extends Modal {
		setPlaceholder(text) { this.containerEl.title = text; }
		open() { host.pickers.push(this); }
	}
	class EditorSuggest { constructor() { own(this, { app, context: null, limit: 100, scope: {} }, ["context"]); } close() { this.context = null; } }
	let obsidian = {
		FuzzySuggestModal, EditorSuggest,
		Plugin, ItemView, Modal, Menu, MarkdownView, TFile, Setting,
		PluginSettingTab: class { constructor() { own(this, { app, containerEl: document.body.createDiv(), icon: "", id: "zotmax", name: "" }); } },
		Scope: class { constructor() { this.keys = []; } register(mods, key, run) { this.keys.push({ mods, key, run }); } },
		Notice: class { constructor(text) { host.notices.push(text); } },
		Keymap: { isModEvent: () => false }, Platform: { isMacOS: false }, setIcon() {},
		normalizePath: p => p.replace(/\u00a0/g, " ").replace(/\/+/g, "/"), getLanguage: () => language,
	};

	for (let [path, text] of Object.entries(notes)) {
		mkdir(folderOf(path));
		let file = new TFile(path, text);
		tree.set(path, file);
		if (file.extension === "md") index(file, true);
	}
	let sandbox = {
		module: { exports: {} }, window, document, navigator: window.navigator, TextEncoder, TextDecoder,
		console: { error: (...a) => host.errors.push(a.map(String).join(" ")) },
		require: (name) => { assert.equal(name, "obsidian", "only Obsidian's own API"); return obsidian; },
	};
	if (!window.crypto.randomUUID) window.crypto.randomUUID = require("node:crypto").randomUUID;
	vm.runInNewContext(files["main.js"], sandbox);
	host.exports = sandbox.module.exports;
	Object.assign(host, { app, tree, MarkdownView, folders, index, TFile, leaves });

	/** The program starts: the plugin loads, then the workspace is ready. */
	host.start = async (options = {}) => {
		host.plugin = new host.exports();
		await host.plugin.onload();
		host.layoutReady = true;
		if (host.whenReady) host.whenReady();
		if (options.byHand) host.plugin.onUserEnable();
		if (options.open !== false) await host.run("open");
		await tick();
	};
	host.run = async (id) => { let c = host.commands[id]; await (c.callback ? c.callback() : c.checkCallback(false)); await tick(); };
	host.stop = () => { host.plugin.onunload(); (host.timers || []).forEach(t => window.clearTimeout(t)); window.close(); };

	/** Opens a note in one of the three modes; `html` is what is rendered of it. */
	/** A PDF in a tab of its own. */
	host.pdf = () => {
		let leaf = pane();
		leaf.view = { pdf: true, leaf, file: null, getViewType: () => "pdf" };
		leaves.unshift(leaf);
		activate(leaf);
		return leaf;
	};
	host.note = (path, mode, html) => {
		for (let l of leaves.filter(l => l.view instanceof MarkdownView)) { l.box.remove(); leaves.splice(leaves.indexOf(l), 1); }
		let box = document.getElementById("main").createDiv(), file = tree.get(path), editor = editorOf(file);
		assert.ok(file, path);
		box.innerHTML = mode === "source" ? `<div class="cm-line">…</div>` : mode === "live" ? `<div class="cm-embed-block"><div class="markdown-rendered">${html}</div></div>` : `<div class="markdown-rendered">${html}</div>`;
		let view = Object.assign(new MarkdownView(), {
			file, containerEl: box, contentEl: box, getMode: () => (mode === "preview" ? "preview" : "source"),
			editor, getViewData: () => file.text,
		});
		let leaf = Object.assign(pane(), { view, box, mode: view.getMode() });
		view.leaf = leaf;
		leaves.unshift(leaf);
		activate(leaf);
		return {
			box, leaf, editor, select: editor.select,
			/** With the mouse, from the start of one text to the end of another. */
			drag: (from, to) => {
				let find = (t) => { let w = document.createTreeWalker(box, 4); for (let n; (n = w.nextNode());) if (n.data.includes(t)) return [n, n.data.indexOf(t)]; throw new Error(t); };
				let range = document.createRange(), [a, i] = find(from), [b, j] = find(to);
				range.setStart(a, i);
				range.setEnd(b, j + to.length);
				document.getSelection().removeAllRanges();
				document.getSelection().addRange(range);
			},
		};
	};
	host.close = async () => { for (let l of leaves.filter(l => l.view.zotmaxPanel)) await l.detach(); };
	host.put = (path, text) => {
		mkdir(folderOf(path));
		let file = tree.get(path) || new TFile(path, "");
		tree.set(path, file);
		write(file, text);
	};
	/** Renamed or moved in the list of files: the same file, with another path. */
	host.rename = (old, path) => {
		let file = tree.get(old);
		tree.delete(old);
		mkdir(folderOf(path));
		Object.assign(file, { path, name: path.split("/").pop(), basename: path.split("/").pop().replace(/\.md$/, "") });
		tree.set(path, file);
		bus.trigger("rename", file, old);
	};
	/** One more tab, beside those that are open. */
	host.tab = (path, parent, mode = "source") => {
		let leaf = pane(parent);
		leaf.show(tree.get(path), mode);
		activate(leaf);
		return leaf;
	};

	// What a student does in the panel
	let panel = () => document.querySelector(".zotmax-panel");
	let ui = host.ui = {
		get text() { return [...(panel() ? panel().querySelectorAll("p,h4,button,a,span,blockquote,label,.zotmax-label,.zotmax-quote,.zotmax-text") : [])].map(n => n.textContent).join("\n").replace(/\u00a0/g, " "); },
		all: selector => [...panel().querySelectorAll(selector)],
		at: name => panel().querySelector(`[data-zotmax="${name}"]`),
		button: text => ui.all("button").find(b => b.textContent === text || b.getAttribute("aria-label") === text),
		async click(text) { let b = typeof text === "string" ? ui.button(text) : text; assert.ok(b, `no button ${text} in:\n${ui.text}`); b.click(); await tick(); },
		async type(text, name = "text") { let i = ui.at(name); i.value = text; i.dispatchEvent(new window.Event("input", { bubbles: true })); await tick(); },
		async choose(name, value) { let s = ui.at(name); assert.ok([...s.options].some(o => o.value === value), `${name}: ${value}`); s.value = value; s.dispatchEvent(new window.Event("change", { bubbles: true })); await tick(); },
		async key(key) { ui.at("text").dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); await tick(); },
		/** Ctrl + Enter reaches a view only through its own scope. */
		async ctrlEnter() { let { keys } = leaves.find(l => l.view.zotmaxPanel).view.scope; keys.find(k => k.key === "Enter" && k.mods[0] === "Mod").run({}); await tick(); },
		row: text => ui.all(".zotmax-row").find(r => r.textContent.includes(text)),
		async menu(text, item) {
			await ui.click(text === "project" ? ui.at("project-menu") : ui.row(text).querySelector('[data-zotmax^="options:"]'));
			let found = host.menus.at(-1).items.find(i => i.title === item);
			assert.ok(found, `${item} in ${host.menus.at(-1).items.map(i => i.title)}`);
			found.run();
			await tick();
		},
		get message() { return ui.all('[role="alert"]').map(n => n.textContent).filter(Boolean).join("\n"); },
		get status() { return ui.all(".zotmax-status").map(n => n.textContent).join(""); },
		get hint() { return ui.all(".zotmax-hint")[0].textContent; },
	};
	return host;
}

const tick = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
/** Until the cache has caught up and the panel has read it (30 + 250 ms). */
const settle = () => tick(330);

// ── The vault ───────────────────────────────────────────────────────────

const THESIS = "library/collections/THESIS01", FALLS = "library/collections/FALLS001", TEACH = "library/collections/TEACH001", TERM = "library/collections/TERM0001";
const PROJECTS = Records.projectsText([{ key: THESIS, name: "碩論" }, { key: FALLS, name: "碩論/跌倒", parent: THESIS }, { key: TEACH, name: "碩論/跌倒/衛教", parent: FALLS }, { key: TERM, name: "期末報告" }]);
const CHEN = "Zotero/10 文獻/chen2024.md", WANG = "Zotero/10 文獻/wang2023.md", LEE = "Zotero/10 文獻/lee2022.md", KUO = "Zotero/10 文獻/kuo2021.md";
const QUOTE = "Falls decreased by 30% in the exercise group";
const PDF = "zotero://open-pdf/library/items/PDFCHEN2?page=5&annotation=ANNCH001";

function paper(key, name, year, collections, highlight, extra = {}) {
	return core.buildObsidianNote(null, sampleItem(Object.assign({
		key, citationKey: `${name[0]}${year}`, creators: name.map(lastName => ({ lastName, firstName: "", creatorType: "author" })), year, collections,
		attachments: [{ key: `PDF${key.slice(0, 5)}`, title: "PDF", contentType: "application/pdf", annotations: [{ type: "highlight", color: "#ffd400", tags: [], ...highlight }] }],
	}, extra)), { aiMarkdown: AI_MD, layout: "board" });
}
const PAPERS = () => ({
	[CHEN]: paper("CHEN2024", ["Chen", "Smith"], "2024", ["碩論/跌倒"], { key: "ANNCH001", text: QUOTE, comment: "我自己的留言", pageLabel: "5" }),
	[WANG]: paper("WANG2023", ["王"], "2023", ["碩論/跌倒/衛教", "期末報告"], { key: "ANNWA001", text: "通報件數沒有明顯改變", comment: "", pageLabel: "12" }),
	[LEE]: paper("LEE02022", ["Lee"], "2022", ["碩論/跌倒"], { key: "ANNLE001", text: "Alarms cut falls by half", comment: "", pageLabel: "2" }, { retraction: { date: "2025-03-01", reasons: [] } }),
	[KUO]: paper("KUO02021", ["Kuo"], "2021", ["睡眠"], { key: "ANNKU001", text: "Sleep was shorter", comment: "", pageLabel: "4" }),
	"我的草稿.md": "# 第二章\n\n這裡是我自己寫的一段話。\n",
});
const VAULT = () => ({ ...PAPERS(), [Records.PROJECTS]: PROJECTS });

let count = 0;
/** A record already in the vault: [path, text]. */
function record(r, options = {}) {
	let id = `aaaaaaaa-0000-4000-8000-${String(++count).padStart(12, "0")}`;
	r = { id, project: FALLS, name: "碩論/跌倒", time: Date.UTC(2026, 10, 1) + count * 6e4, ...r };
	return { ...r, path: `${Records.FOLDER}/${Records.fileName(r)}.md`, note: Records.note(r, { lang: "zh-TW", ...options }) };
}
const EVIDENCE = { type: "evidence", source: "library/CHEN2024", paper: "Chen 與 Smith（2024）", page: "5", annotation: "ANNCH001", uri: PDF, quote: QUOTE, text: "運動組跌倒少三成。" };
const claimOn = (text, ...evidence) => record({ type: "claim", text }, { links: evidence.map(e => ({ role: "support", id: e.id, path: e.path, text: e.text, paper: e.paper })) });
const inVault = (...rows) => Object.fromEntries(rows.map(r => [r.path, r.note]));

/** The records now in the vault, as ZotMax in Zotero would read them. */
const saved = host => [...host.tree.values()].filter(f => f.path.startsWith(`${Records.FOLDER}/`)).map(f => ({ ...Records.parse(f.text), file: f }));
/** What Obsidian renders of the highlight in the callout 「我的劃線」. */
const CALLOUT = `<div class="callout"><ul><li><mark><span>🟡</span>${QUOTE}</mark> · <a class="external-link" href="${PDF.replace(/&/g, "&amp;")}">p. 5</a><p>💬 我自己的留言</p></li></ul></div><p>別的段落</p>`;

async function open(t, notes, options) {
	let host = createObsidian(notes, options);
	t.after(() => host.stop());
	await host.start(options);
	return host;
}

// ── Tests ───────────────────────────────────────────────────────────────

test("the plugin is three files with the add-on's version, without network and without other programs", () => {
	assert.deepEqual(Object.keys(files).sort(), ["main.js", "manifest.json", "styles.css"]);
	let manifest = JSON.parse(files["manifest.json"]);
	assert.equal(manifest.version, require("../manifest.json").version);
	assert.equal(manifest.id, "zotmax");
	assert.doesNotMatch(files["main.js"], /\bfetch\(|XMLHttpRequest|requestUrl|WebSocket|sendBeacon|child_process|\beval\(|innerHTML/);
	assert.doesNotMatch(files["styles.css"], /url\(|@import|#[0-9a-f]{3,8}\b/i, "only Obsidian's own colours");
});

test("both languages have the same texts, with the same blanks, and the English has no Chinese left", (t) => {
	let host = createObsidian({});
	t.after(() => host.window.close());
	let { "zh-TW": zh, "en-US": en } = host.exports.TEXT;
	assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
	let blanks = s => [...new Set(s.match(/\{\d\}/g) || [])].sort().join();
	for (let key of Object.keys(zh)) {
		for (let form of en[key].split("|")) assert.equal(blanks(form), blanks(zh[key]), key);
		if (key !== "languageZh") assert.doesNotMatch(en[key], /[\u3000-\u9fff\uff00-\uffef]/, key);
		assert.doesNotMatch(zh[key] + en[key], /[!！]/, key);
	}
});

test("a highlight is saved from reading view, from the callout in live preview and from source mode, with its page and PDF", async (t) => {
	for (let mode of ["preview", "live", "source"]) {
		await t.test(mode, async (t) => {
			let host = await open(t, VAULT());
			let { ui } = host;
			let note = host.note(CHEN, mode, CALLOUT);
			if (mode === "source") note.select(`==🟡${QUOTE}==`);
			// Past the highlight, over its page and the student's own comment: only the marked words count
			else note.drag("Falls", "留言");
			await ui.click("把選取的文字存成證據摘記");
			assert.match(ui.text, new RegExp(QUOTE));
			assert.equal(ui.at("project").value, FALLS, "the paper's collection");
			await ui.type("運動組跌倒少三成，但只看住院病人。");
			await ui.ctrlEnter();
			let [r] = saved(host);
			assert.deepEqual([r.type, r.quote, r.uri, r.page, r.source, r.annotation, r.project, r.name, r.paper, r.text],
				["evidence", QUOTE, PDF, "5", "library/CHEN2024", "ANNCH001", FALLS, "碩論/跌倒", "Chen 與 Smith（2024）", "運動組跌倒少三成，但只看住院病人。"]);
			assert.match(r.file.text, /\[\[Zotero\/10 文獻\/chen2024\|文獻筆記\]\]/);
			// Shown at once, before Obsidian's cache knows the file, and still after it does
			for (let i = 0; i < 2; i++) {
				assert.match(ui.status, /^已存到「碩論\/跌倒」/);
				assert.match(ui.row("運動組跌倒少三成").textContent, /Falls decreased/);
				await settle();
			}
			assert.deepEqual(host.errors, []);
		});
	}
});

test("the first time the panel opens by itself, once; closed it stays closed, and the switch in the settings opens it", async (t) => {
	let host = await open(t, VAULT(), { open: false });
	await settle();
	assert.equal(host.leaves.filter(l => l.view.zotmaxPanel).length, 1);
	let again = await open(t, VAULT(), { open: false, local: host.local });
	await settle();
	assert.equal(again.leaves.filter(l => l.view.zotmaxPanel).length, 0);
	again.plugin.onUserEnable();
	await settle();
	assert.equal(again.leaves.filter(l => l.view.zotmaxPanel).length, 1);

	// Installed from the website and switched on by hand: Obsidian calls both, and there is one panel
	let hand = await open(t, VAULT(), { open: false, byHand: true });
	await settle();
	assert.equal(hand.leaves.filter(l => l.view.zotmaxPanel).length, 1);
});

test("nothing selected: the command opens the panel and says what to do until something is selected", async (t) => {
	let host = await open(t, VAULT(), { open: false });
	await host.run("capture");
	assert.match(host.ui.hint, /^先打開一篇文獻筆記/);
	let note = host.note(CHEN, "preview", CALLOUT);
	await host.ui.click("把選取的文字存成證據摘記");
	await tick(150);
	assert.match(host.ui.hint, /^還沒選到原文/);
	note.drag("Falls", "group");
	host.document.dispatchEvent(new host.window.Event("selectionchange"));
	await tick(150);
	assert.match(host.ui.hint, /^選到：Falls decreased/);
	assert.deepEqual(saved(host), []);
});

test("where a passage goes: the paper's collection, the last project among several, else the student chooses", async (t) => {
	let host = await open(t, VAULT());
	let { ui } = host;
	let from = async (path, text) => { host.note(path, "source").select(text); await host.run("capture"); };
	await from(WANG, "通報件數沒有明顯改變");
	assert.equal(ui.at("project").value, "");
	assert.match(ui.text, /這篇在好幾個研究專案裡/);
	await ui.type("通報意願可能同時提高了。");
	await ui.click("儲存");
	assert.match(ui.message, /先選一個研究專案/);
	assert.equal(saved(host).length, 0);
	await ui.key("Escape");
	await ui.choose("project", THESIS);
	await from(WANG, "通報件數沒有明顯改變");
	assert.equal(ui.at("text").value, "通報意願可能同時提高了。");
	await ui.click("不存了");
	await from(WANG, "通報件數沒有明顯改變");
	assert.equal(ui.at("project").value, TEACH, "the one below the project last used");
	await ui.key("Escape");
	await from(KUO, "Sleep was shorter");
	assert.equal(ui.at("project").value, "");
	assert.match(ui.text, /這篇在 Zotero 的分類「睡眠」，這裡還沒有/);
	await ui.key("Escape");
	await from(LEE, "Alarms cut falls by half");
	assert.match(ui.message, /這篇已撤稿/);
	await ui.key("Escape");
	await from("我的草稿.md", "這裡是我自己寫的一段話。");
	assert.match(ui.text, /這段不是從文獻筆記選的/);
	assert.equal(ui.at("project").value, THESIS);
});

test("a full-text note belongs to the paper of its literature note", async (t) => {
	let path = "Zotero/11 全文/chen2024.md";
	let host = await open(t, { ...VAULT(), [path]: fulltext.buildFullTextNote({ zoteroKey: "library/CHEN2024", title: "T", noteLink: "Zotero/10 文獻/chen2024", md: "## Results\n\nThe programme lasted twelve weeks." }) });
	host.note(path, "source").select("The programme lasted twelve weeks.");
	await host.run("capture");
	await host.ui.type("只有十二週。");
	await host.ui.click("儲存");
	let [r] = saved(host);
	assert.deepEqual([r.source, r.uri, r.project, r.quote], ["library/CHEN2024", "zotero://select/library/items/CHEN2024", FALLS, "The programme lasted twelve weeks."]);
});

test("unsaved text survives another project, Escape, a closed panel and a restart; discarding can be undone", async (t) => {
	let host = await open(t, VAULT());
	let { ui } = host;
	host.note(CHEN, "source").select(QUOTE);
	await host.run("capture");
	await ui.type("還沒寫完");
	await ui.choose("project", TERM);
	assert.equal(ui.at("text").value, "還沒寫完");
	await ui.key("Escape");
	assert.match(ui.text, /還沒存：還沒寫完/);
	await ui.choose("project", FALLS);
	await ui.click("寫下想法");
	assert.equal(ui.at("text").value, "", "each kind has its own draft");
	await ui.type("一個想法");
	await host.close();
	await host.run("open");
	assert.equal(ui.at("text").value, "一個想法");
	assert.match(ui.text, /上次沒存完的內容還在/);

	let later = await open(t, VAULT(), { local: { ...host.local } });
	assert.equal(later.ui.at("text").value, "一個想法");
	await later.ui.click("不存了");
	await later.ui.click("復原");
	assert.equal(later.ui.at("text").value, "一個想法");
	await later.ui.key("Escape");
	await later.ui.click("還沒存：還沒寫完");
	assert.equal(later.ui.at("project").value, TERM);
	await later.ui.click("儲存");
	assert.equal(saved(later)[0].quote, QUOTE);
	assert.doesNotMatch(later.ui.text, /還沒存：還沒寫完/);
	// Drafts and the last project belong to this computer: a synced vault has nothing to fight over
	assert.deepEqual([host.saves, later.saves], [[], []]);
});

test("another passage of the same paper keeps the text; the same passage again opens the note already saved", async (t) => {
	let old = record(EVIDENCE);
	let host = await open(t, { ...VAULT(), ...inVault(old) });
	let { ui } = host;
	let note = host.note(CHEN, "source");
	note.select(QUOTE);
	await host.run("capture");
	assert.match(ui.text, /修改證據摘記[\s\S]*這一段存過了/);
	assert.equal(ui.at("text").value, old.text);
	await ui.key("Escape");
	note.select("Falls decreased by 30%");
	await host.run("capture");
	await ui.type("我的字");
	note.select("in the exercise group");
	await host.run("capture");
	assert.equal(ui.at("text").value, "我的字");
	assert.match(ui.text, /原文換成新選的這一段了/);
});

test("a claim names its evidence: none is refused, a retracted paper can't carry a new one, and the links are in the file", async (t) => {
	let good = record(EVIDENCE), bad = record({ ...EVIDENCE, source: "library/LEE02022", annotation: "ANNLE001", quote: "Alarms cut falls by half", text: "警示器減半。" });
	let other = record({ ...EVIDENCE, project: TERM, name: "期末報告", quote: "x", text: "別的專案的摘記。" });
	let host = await open(t, { ...VAULT(), ...inVault(good, bad, other) });
	let { ui } = host;
	await ui.choose("project", FALLS);
	await ui.click("寫主張");
	await ui.type("運動可能減少跌倒。");
	await ui.click("儲存");
	assert.equal(saved(host).length, 3);
	assert.match(ui.message, /證據摘記/);
	assert.ok(ui.at(`role:${bad.id}`).disabled);
	assert.ok(!ui.at(`role:${other.id}`));
	let others = ui.at("others");
	others.checked = true;
	others.dispatchEvent(new host.window.Event("change"));
	assert.ok(ui.at(`role:${other.id}`));
	await ui.choose(`role:${good.id}`, "support");
	await ui.choose(`role:${other.id}`, "different");
	assert.equal(ui.message, "");
	await ui.click("儲存");
	let claim = saved(host).find(r => r.type === "claim");
	assert.deepEqual(claim.refs.map(r => [r.role, r.id]), [["support", good.id], ["different", other.id]]);
	assert.match(claim.file.text, /^- 支持：\[\[.*\|運動組跌倒少三成。\]\]/m);
	assert.match(ui.row("運動可能減少跌倒").textContent.replace(/\u00a0/g, " "), /支持.*Chen 與 Smith（2024），第 5 頁/);

	await ui.menu("運動可能減少跌倒", "修改");
	await ui.choose(`role:${other.id}`, "");
	await ui.type("運動可能減少住院病人的跌倒。");
	await ui.click("儲存");
	claim = saved(host).find(r => r.type === "claim");
	assert.deepEqual([claim.text, claim.refs.length], ["運動可能減少住院病人的跌倒。", 1]);
});

test("a step is ticked in the file and can be taken back; what the student added to the note stays", async (t) => {
	let step = record({ type: "next", text: "找社區的研究" });
	step.note = step.note.replace("zm_type:", 'tags: "我的"\nzm_type:') + "\n我在 Obsidian 補的一段。\n";
	let host = await open(t, { ...VAULT(), ...inVault(step) });
	let { ui } = host;
	let text = () => host.tree.get(step.path).text;
	let check = ui.all("input[type=checkbox]")[0];
	check.checked = true;
	check.dispatchEvent(new host.window.Event("change"));
	await tick();
	assert.match(text(), /- \[x\] 找社區的研究/);
	assert.ok(!ui.row("找社區的研究"));
	await ui.click("復原");
	assert.equal(text(), step.note);
	await ui.menu("找社區的研究", "修改");
	await ui.type("找台灣社區的研究");
	await ui.ctrlEnter();
	assert.match(text(), /- \[ \] 找台灣社區的研究/);
	assert.match(text(), /tags: "我的"[\s\S]*我在 Obsidian 補的一段。/);
});

test("a step written in an evidence note is changed there, and the note itself stays", async (t) => {
	let e = record({ ...EVIDENCE, next: "找社區的研究" });
	let host = await open(t, { ...VAULT(), ...inVault(e) });
	let { ui } = host;
	await ui.menu("找社區的研究", "修改");
	assert.equal(ui.at("text").value, "找社區的研究");
	assert.match(ui.text, /寫在這則筆記裡：運動組跌倒少三成/);
	assert.ok(!host.menus.at(-1).items.some(i => i.title.startsWith("移到垃圾桶")));
	await ui.type("找台灣社區的研究");
	await ui.click("儲存");
	assert.equal(host.tree.get(e.path).text, e.note.replace("找社區的研究", "找台灣社區的研究"));
	await ui.menu("找台灣社區的研究", "修改");
	await ui.type("來不及了");
	let done = e.note.replace("- [ ] 找社區的研究", "- [x] 找台灣社區的研究");
	host.put(e.path, done);
	await ui.click("儲存");
	assert.match(ui.message, /做完或改過了/);
	assert.equal(ui.at("text").value, "來不及了");
	assert.equal(host.tree.get(e.path).text, done);
});

test("text from a literature note that is no highlight comes with a warning, as AI may have written it; the paper's own full text doesn't", async (t) => {
	let full = "Zotero/11 全文/chen2024.md";
	let host = await open(t, { ...VAULT(), [full]: fulltext.buildFullTextNote({ zoteroKey: "library/CHEN2024", title: "T", noteLink: "Zotero/10 文獻/chen2024", md: "The programme lasted twelve weeks." }) });
	let { ui } = host;
	let from = async (path, text) => { host.note(path, "source").select(text); await host.run("capture"); return ui.text; };
	assert.match(await from(CHEN, "護理師主導衛教可降低住院病人跌倒率 30%"), /不是你在 PDF 上的劃線[\s\S]*AI/);
	assert.doesNotMatch(await from(CHEN, QUOTE), /AI/);
	assert.doesNotMatch(await from(full, "The programme lasted"), /AI/);
	assert.doesNotMatch(await from("我的草稿.md", "這裡是我自己寫的"), /AI/);
});

test("a highlight saved in Zotero is recognised in the rendered note, where its * and _ have become formatting", async (t) => {
	let old = record({ ...EVIDENCE, quote: "The *odds* ratio_a was 1.2" });
	let host = await open(t, { ...VAULT(), ...inVault(old) });
	host.note(CHEN, "preview", `<ul><li><mark>🟡The <em>odds</em> ratioa was 1.2</mark> · <a href="${PDF.replace(/&/g, "&amp;")}">p. 5</a></li></ul>`).drag("The", "was 1.2");
	await host.run("capture");
	assert.match(host.ui.text, /這一段存過了/);
	assert.equal(host.ui.at("text").value, old.text);
});

test("a claim keeps what the student wrote behind its evidence, and evidence this version can't read", async (t) => {
	let e = record(EVIDENCE), future = record({ ...EVIDENCE, text: "新版寫的" }), c = claimOn("運動能減少跌倒。", e, future);
	future.note = future.note.replace("zm_version: 1", "zm_version: 99");
	c.note = c.note.replace(/(- 支持：.*Smith（2024）)/, "$1，只有十二週");
	let host = await open(t, { ...VAULT(), ...inVault(e, future, c) });
	let { ui } = host;
	assert.doesNotMatch(ui.row(c.text).textContent, /要回查|找不到/);
	await ui.menu(c.text, "修改");
	assert.doesNotMatch(ui.text, /找不到了/);
	// To and fro is no change: the form has nothing to discard
	await ui.choose(`role:${e.id}`, "");
	await ui.choose(`role:${e.id}`, "support");
	await ui.type(`${c.text} `);
	assert.ok(ui.button("取消"));
	await ui.type("運動能減少住院病人的跌倒。");
	await ui.click("儲存");
	assert.equal(host.tree.get(c.path).text, c.note.replaceAll(c.text, "運動能減少住院病人的跌倒。"));
});

test("with the keyboard: more rows, a form and back keep the place in the list", async (t) => {
	let rows = Array.from({ length: 30 }, (_, i) => record({ ...EVIDENCE, quote: `q${i}`, text: `第 ${i} 筆` }));
	let host = await open(t, { ...VAULT(), ...inVault(...rows) });
	let { ui } = host;
	let focus = () => host.document.activeElement.getAttribute("data-zotmax");
	ui.at("more:evidence").focus();
	await ui.click("還有 10 筆");
	assert.equal(ui.all(".zotmax-row:not(.zotmax-reading)").length, 30);
	assert.equal(focus(), `open:${rows[9].id}`, "the first of the new rows");
	ui.at(`options:${rows[5].id}`).focus();
	await ui.menu("第 5 筆", "修改");
	assert.equal(focus(), "text");
	await ui.key("Escape");
	assert.equal(focus(), `options:${rows[5].id}`);
	await ui.click("寫下想法");
	await ui.type("一個想法");
	let save = ui.button("儲存");
	save.click();
	save.click();
	await tick();
	assert.equal(saved(host).filter(r => r.type === "idea").length, 1, "pressed twice, saved once");
});

test("a long highlight cut off in 重點 is saved whole, and recognised when it was saved before", async (t) => {
	let whole = "The trial was run in twelve wards of one hospital, and the intervention reduced falls among older inpatients over six months";
	let old = record({ ...EVIDENCE, quote: whole });
	let vault = VAULT();
	vault[CHEN] += `\n- ==🟡${whole}== · [p. 5](${PDF})\n`;
	let host = await open(t, { ...vault, ...inVault(old) });
	host.note(CHEN, "preview", `<ul><li><mark>${whole.slice(0, 89)}…</mark> · <a href="${PDF.replace(/&/g, "&amp;")}">p. 5</a></li></ul>`).drag("The trial", "…");
	await host.run("capture");
	assert.match(host.ui.text, /這一段存過了/);
	assert.ok(host.ui.text.includes(whole));
});

test("trash says which claims use the evidence; those then have to be checked until the student has dealt with it", async (t) => {
	let e = record(EVIDENCE), c = claimOn("運動能減少跌倒。", e);
	let host = await open(t, { ...VAULT(), ...inVault(e, c) });
	let { ui } = host;
	await ui.menu(e.text, "移到垃圾桶…");
	let modal = host.modals.at(-1);
	assert.match(modal.contentEl.textContent, /運動能減少跌倒/);
	modal.contentEl.querySelector(".mod-cancel").click();
	await tick();
	assert.deepEqual(host.trashed, []);
	await ui.menu(e.text, "移到垃圾桶…");
	host.modals.at(-1).contentEl.querySelector(".mod-warning").click();
	await tick();
	assert.deepEqual(host.trashed, [e.path]);
	assert.match(ui.row(c.text).textContent, /要回查.*找不到了/);
	await ui.click("我處理好了");
	assert.doesNotMatch(ui.row(c.text).textContent, /要回查/);
	assert.match(host.tree.get(c.path).text, /^zm_reviewed: "?\d{4}-\d\d-\d\d"?$/m);
});

test("a retraction that arrives with the next sync marks the evidence and the claims built on it, also in other projects", async (t) => {
	let e = record(EVIDENCE), c = claimOn("運動能減少跌倒。", e);
	let host = await open(t, { ...VAULT(), ...inVault(e, c) });
	let { ui } = host;
	assert.doesNotMatch(ui.row(c.text).textContent, /已撤稿|要回查/);
	host.put(CHEN, paper("CHEN2024", ["Chen", "Smith"], "2024", ["碩論/跌倒"], { key: "ANNCH001", text: QUOTE, comment: "", pageLabel: "5" }, { retraction: { date: "2026-12-01", reasons: [] } }));
	await settle();
	assert.match(ui.row(c.text).textContent, /已撤稿.*要回查.*Chen 與 Smith（2024）/);
	await ui.choose("project", TERM);
	assert.match(ui.text, /其他研究專案有主張要回查：碩論\/跌倒/);
	await ui.click("碩論/跌倒");
	await ui.click("我處理好了");
	assert.match(ui.row(c.text).textContent, /已撤稿/);
	assert.doesNotMatch(ui.row(c.text).textContent, /要回查/);
});

test("a note with Git's conflict marks in its properties stays in the list, and its claim keeps it", async (t) => {
	let e = record(EVIDENCE), c = claimOn("運動能減少跌倒。", e);
	let files = { ...VAULT(), ...inVault(e, c) };
	files[e.path] = files[e.path].replace(/^(zm_text: .*)$/m, "<<<<<<< HEAD\n$1\n=======\n$1\n>>>>>>> other");
	let host = await open(t, files);
	assert.ok(host.ui.row(c.text));
	assert.doesNotMatch(host.ui.row(c.text).textContent, /找不到了/);
});

test("a collection shows the records of its sub-collections and says where they are", async (t) => {
	let below = record({ type: "idea", project: TEACH, name: "碩論/跌倒/衛教", text: "衛教的想法" }), beside = record({ type: "idea", project: TERM, name: "期末報告", text: "期末的想法" });
	let host = await open(t, { ...VAULT(), ...inVault(below, beside) });
	await host.ui.choose("project", THESIS);
	assert.match(host.ui.row("衛教的想法").textContent, /跌倒\/衛教/);
	assert.ok(!host.ui.row("期末的想法"));
});

test("without Zotero's list: a name of one's own first, renamed later, then linked to the collection with all its notes", async (t) => {
	let host = await open(t, PAPERS());
	let { ui } = host;
	assert.match(ui.text, /還沒有 Zotero 的分類清單/);
	await host.run("next");
	await ui.type("我的碩論", "name");
	await ui.click("建立");
	// The command goes on where the name interrupted it
	await ui.type("寫信問圖書館");
	await ui.click("儲存");
	assert.match(saved(host)[0].project, /^local-/);
	await ui.menu("project", "改名…");
	await ui.type("碩論草稿", "name");
	await ui.click("儲存");
	assert.equal(saved(host)[0].name, "碩論草稿");
	assert.deepEqual(host.data.projects.map(p => p.name), ["碩論草稿"]);

	host.put(Records.PROJECTS, PROJECTS);
	await settle();
	await ui.menu("project", "接到 Zotero 分類…");
	await ui.choose("connect", FALLS);
	assert.match(ui.text, /「碩論草稿」的 1 筆筆記會改放到 Zotero 分類「碩論\/跌倒」/);
	await ui.click("改放過去");
	let [r] = saved(host);
	assert.deepEqual([r.project, r.name, r.text || r.steps[0].text], [FALLS, "碩論/跌倒", "寫信問圖書館"]);
	assert.deepEqual(host.data.projects, []);
	assert.equal(ui.at("project").value, FALLS);
});

test("an empty vault needs nothing but a name", async (t) => {
	let host = await open(t, {});
	assert.match(host.ui.text, /先幫研究取個名字/);
	assert.doesNotMatch(host.ui.text, /Zotero 的分類清單/);
	await host.ui.type("期末報告", "name");
	await host.ui.click("建立");
	await host.ui.click("寫下想法");
	assert.ok(!host.ui.at("project"), "one research project: nothing to choose");
	await host.ui.type("想法");
	await host.ui.click("儲存");
	assert.equal(saved(host)[0].name, "期末報告");
	assert.deepEqual(host.errors, []);
});

test("nothing is lost when the folder can't be written to, or when the note was changed somewhere else", async (t) => {
	let idea = record({ type: "idea", text: "原來的想法" });
	let host = await open(t, { ...VAULT(), ...inVault(idea) });
	let { ui } = host;
	host.readOnly = true;
	await ui.click("寫下想法");
	await ui.type("要留著的字");
	await ui.click("儲存");
	assert.match(ui.message, /read-only file system.*你寫的字還在/);
	assert.equal(ui.at("text").value, "要留著的字");
	host.readOnly = false;
	await ui.click("儲存");
	assert.ok(ui.row("要留著的字"));

	await ui.menu("原來的想法", "修改");
	await ui.type("我在這裡寫的");
	host.put(idea.path, idea.note.replaceAll("原來的想法", "另一台電腦寫的"));
	await ui.click("儲存");
	assert.match(ui.message, /另一台電腦寫的/);
	assert.match(host.tree.get(idea.path).text, /另一台電腦寫的/);
	await ui.click("儲存");
	assert.match(host.tree.get(idea.path).text, /我在這裡寫的/);
});

test("a note of a newer ZotMax is counted and never touched; a conflict copy is shown once", async (t) => {
	let e = record(EVIDENCE), future = record({ type: "idea", text: "未來的格式" });
	future.note = future.note.replace("zm_version: 1", "zm_version: 99");
	let host = await open(t, { ...VAULT(), ...inVault(e, future), [e.path.replace(".md", " (conflict).md")]: e.note });
	assert.match(host.ui.text, /有 1 則筆記是比較新的 ZotMax 寫的/);
	assert.ok(!host.ui.row("未來的格式"));
	assert.equal(host.ui.all(".zotmax-row:not(.zotmax-reading)").length, 1);
	assert.match(host.ui.row(e.text).textContent, /同一則有 2 個檔案/);
	await settle();
	assert.deepEqual(host.writes, [], "reading writes nothing");
	await host.ui.menu(e.text, "移到垃圾桶…");
	assert.match(host.modals.at(-1).contentEl.textContent, /另一個檔案會留著/);
});

test("the table is made when asked for, names its columns, and is the student's from then on", async (t) => {
	for (let [language, path, column] of [["zh", "ZotMax/證據摘記與主張.base", "文獻"], ["en", "ZotMax/Evidence and claims.base", "Paper"]]) {
		// The record was moved out of ZotMax/, so that folder isn't there
		let host = await open(t, { ...PAPERS(), "Mine/a.md": record(EVIDENCE).note }, { language });
		assert.ok(!host.tree.has(path));
		await host.ui.click(host.ui.at("table"));
		let base = host.tree.get(path);
		assert.match(base.text, new RegExp(`  note\\.zm_paper:\\n    displayName: "${column}"`), "a display name needs the prefix note.");
		assert.deepEqual(host.opened, [["tab", path]]);
		base.text = "mine";
		await host.ui.click(host.ui.at("table"));
		assert.equal(base.text, "mine");
		host.bases = false;
		await host.ui.click(host.ui.at("table"));
		assert.equal(host.notices.length, 1);
		assert.equal(host.opened.length, 2);
	}
});

test("the panel follows Obsidian's language, or the one chosen; notes already saved keep theirs", async (t) => {
	let e = record(EVIDENCE);
	let host = await open(t, { ...VAULT(), ...inVault(e, record({ type: "next", text: "寫信" })) }, { language: "en-GB" });
	assert.deepEqual(Object.values(host.commands).map(c => c.name), ["Open evidence and claims", "Save selected text as evidence note", "Write a claim", "Write my next step", "Open the workbench", "Export my draft to Word"]);
	assert.match(host.ui.text, /Chen & Smith \(2024\)[\s\S]*p\. 5/);
	assert.match(host.ui.row("寫信").textContent, /Nov 1/, "no 11/1, which is January in some countries");
	host.settings.display();
	let select = host.settings.containerEl.querySelector("select");
	select.value = "zh-TW";
	select.dispatchEvent(new host.window.Event("change"));
	await tick();
	assert.deepEqual(Object.values(host.commands).map(c => c.name), ["打開證據與主張", "把選取的文字存成證據摘記", "寫主張", "寫下我的下一步", "打開工作台", "把草稿匯出成 Word"]);
	assert.match(host.ui.text, /證據摘記/);
	assert.equal(host.data.language, "zh-TW");
	assert.equal(host.tree.get(e.path).text, e.note);
});

test("the note's right-click menu offers it only for a selection", async (t) => {
	let host = await open(t, VAULT());
	let note = host.note(CHEN, "source");
	let menu = () => { let items = []; host.app.workspace.trigger("editor-menu", { addItem: (build) => { let i = { setTitle: s => (items.push(s), i), setIcon: () => i, onClick: run => (i.run = run, i) }; build(i); items.run = i.run; } }); return items; };
	assert.equal(menu().length, 0);
	note.select(QUOTE);
	let items = menu();
	assert.deepEqual([...items], ["存成證據摘記"]);
	items.run();
	await tick();
	assert.ok(host.ui.at("text"));
});

// ── Writing

const DRAFT = "Zotero/40 寫作/碩論 草稿.md";
const draftOf = (project, body = "") => `---\nzotmax_draft: "${project}"\n---\n${body}`;
/** The vault after a sync by this version: it names the folder for drafts and has the references. */
const WRITING = (body, project = FALLS) => ({
	...VAULT(), [Records.PROJECTS]: Records.projectsText(Records.parseProjects(PROJECTS), { writing: "Zotero/40 寫作" }),
	[Records.REFERENCES]: Records.referencesText({ style: "http://www.zotero.org/styles/apa-7-zh-tw", made: "1", items: [
		{ key: "library/CHEN2024", at: "1", uri: "http://zotero.org/users/1/items/CHEN2024", citekey: "chen2024falls", pdf: "PDFCHEN2", text: "Chen, A., & Smith, B. (2024). Exercise. *Journal of Nursing*, *12*(3), 4–9.", csl: { type: "article-journal", title: "Exercise", author: [{ family: "Chen", given: "Ann" }, { family: "Smith", given: "Bo" }], issued: { "date-parts": [[2024]] } } },
	] }),
	...(body === undefined ? {} : { [DRAFT]: draftOf(project, body) }),
});
const body = host => host.tree.get(DRAFT).text.replace(/^---\n[\s\S]*?\n---\n/, "");
const into = (host, text) => host.ui.click(host.ui.row(text).querySelector('[data-zotmax^="into:"]'));

test("a new draft is an empty note in the folder for writing; the same name twice gets a number", async (t) => {
	let host = await open(t, WRITING());
	let { ui } = host;
	await ui.choose("project", FALLS);
	await ui.click("開新草稿");
	let path = "Zotero/40 寫作/跌倒 草稿.md";
	assert.equal(host.tree.get(path).text, draftOf(FALLS, "\n"), "nothing written for the student");
	assert.equal(host.focused, undefined);
	assert.equal(host.recent.view.file.path, path);
	assert.equal(host.recent.mode, "source", "ready to be written in");
	assert.match(ui.text, /我的草稿\n跌倒 草稿/);
	await settle();
	ui.at("draft:options").click();
	await tick();
	host.menus.at(-1).items.find(i => i.title === "開新草稿").run();
	await settle();
	assert.ok(host.tree.get("Zotero/40 寫作/跌倒 草稿 (2).md"));
	assert.match(ui.text, /我的草稿\n跌倒 草稿 \(2\)/, "the one opened last");
	assert.deepEqual(host.errors, []);
});

test("without a folder from Zotero a new draft goes where the vault has one for writing, else into ZotMax/Drafts", async (t) => {
	for (let [name, notes, folder] of [["found", { "Zotero/40 寫作/大綱.md": "大綱" }, "Zotero/40 寫作"], ["none", {}, "ZotMax/Drafts"]]) {
		await t.test(name, async (t) => {
			let host = await open(t, { ...VAULT(), ...notes });
			await host.ui.choose("project", THESIS);
			await host.ui.click("開新草稿");
			assert.ok(host.tree.get(`${folder}/碩論 草稿.md`), [...host.tree.keys()].join("\n"));
		});
	}
});

test("a note the student has already becomes the draft; papers and records aren't offered", async (t) => {
	let e = record(EVIDENCE);
	let host = await open(t, { ...WRITING(), ...inVault(e) });
	await host.ui.click("用現有的筆記當草稿");
	let [picker] = host.pickers;
	assert.deepEqual([...picker.getItems()].map(f => picker.getItemText(f)), ["我的草稿"]);
	picker.onChooseItem(picker.getItems()[0]);
	await settle();
	assert.equal(host.tree.get("我的草稿.md").text, `---\nzotmax_draft: ${FALLS}\n---\n# 第二章\n\n這裡是我自己寫的一段話。\n`);
	assert.match(host.ui.text, /我的草稿\n我的草稿\n/);
});

test("放進草稿: the student's sentence, with the evidence that carries it cited before the full stop", async (t) => {
	let a = record(EVIDENCE), b = record({ ...EVIDENCE, page: "9", quote: "q9", text: "第九頁。" }), w = record({ type: "evidence", source: "library/WANG2023", paper: "王（2023）", page: "12", text: "臺灣也一樣。" });
	let against = record({ type: "evidence", source: "library/LEE02022", paper: "Lee（2022）", page: "2", text: "警報沒有用。" });
	let claim = record({ type: "claim", text: "運動課可以減少跌倒。" }, { links: [["support", a], ["indirect", w], ["support", b], ["challenge", against]].map(([role, e]) => ({ role, id: e.id, path: e.path, text: e.text, paper: e.paper })) });
	let host = await open(t, { ...WRITING("\n# 第二章\n\n前一段。\n"), ...inVault(a, b, w, against, claim) });
	await into(host, claim.text);
	assert.equal(body(host), "\n# 第二章\n\n前一段。\n\n運動課可以減少跌倒[@chen2024falls, pp. 5, 9; @王2023, p. 12]。\n", "at the end: the cursor was never in the text");
	assert.deepEqual(host.notices, ["「反駁」和「不能比較」的證據沒有放進引用：Lee（2022）"]);
	assert.equal(host.focused, DRAFT, "and the student can go on writing");
	await settle();
	// At the cursor from then on
	let { editor } = host.recent.view;
	assert.deepEqual(editor.offsetToPos(editor.posToOffset(editor.getCursor())), editor.getCursor());
	await into(host, a.text);
	assert.ok(body(host).endsWith("p. 12]。運動組跌倒少三成[@chen2024falls, p. 5]。\n"), body(host));
	await settle();
	await host.ui.menu(a.text, "把原文放進草稿");
	assert.ok(body(host).endsWith(`p. 5]。“${QUOTE}” [@chen2024falls, p. 5]\n`), body(host));
	assert.deepEqual(host.errors, []);
});

test("where it goes: never into the properties or a heading, above an empty list of references, with a space only where one belongs", async (t) => {
	let e = record({ ...EVIDENCE, text: "Falls dropped." });
	let cite = "[@chen2024falls, p. 5]";
	for (let [name, before, cursor, after] of [
		["empty", "", null, `Falls dropped ${cite}.`],
		["references", "\n前文。\n\n## 參考文獻\n", null, `\n前文。\n\nFalls dropped ${cite}.\n\n## 參考文獻\n`],
		["heading", "\n# 結果\n\n下一段", "# 結果", `\n# 結果\n\nFalls dropped ${cite}.\n\n下一段`],
		["latin", "\nOne.\n\nTwo.", "One.", `\nOne. Falls dropped ${cite}.\n\nTwo.`],
		["middle", "\nOne. Two.", "One.", `\nOne. Falls dropped ${cite}. Two.`],
		["han", "\n前文。後文", "前文。", `\n前文。Falls dropped ${cite}.後文`],
		["list", "\n前文\n\n- one\n- two", "- one\n", `\n前文\n\n- one\n- Falls dropped ${cite}. two`],
		["quote", "\n前文\n\n> 引文", "前文\n\n", `\n前文\n\n> Falls dropped ${cite}.引文`],
		["table", "\n前文\n\n| a | b |\n|---|---|\n| c | d |", "|---|---|\n", `\n前文\n\nFalls dropped ${cite}.\n\n| a | b |\n|---|---|\n| c | d |`],
		["in a citation", "\n前文[@Lee2022]。後文", "@Lee2022", `\n前文[@Lee2022]。Falls dropped ${cite}.後文`],
	]) {
		await t.test(name, async (t) => {
			let host = await open(t, { ...WRITING(before), ...inVault(e) });
			let note = host.note(DRAFT, "source");
			if (cursor) note.editor.setCursor(note.editor.offsetToPos(host.tree.get(DRAFT).text.indexOf(cursor) + cursor.length));
			await into(host, e.text);
			assert.equal(body(host), after);
		});
	}
});

test("without a draft the student says which note it is, and the sentence goes there", async (t) => {
	let e = record(EVIDENCE);
	let host = await open(t, { ...WRITING(), ...inVault(e) });
	await into(host, e.text);
	assert.match(host.ui.text, /要寫在哪一則筆記？/);
	assert.equal(host.document.activeElement.getAttribute("data-zotmax"), "draft:new");
	await host.ui.click("開新草稿");
	assert.equal(host.tree.get("Zotero/40 寫作/跌倒 草稿.md").text, draftOf(FALLS, "\n運動組跌倒少三成[@chen2024falls, p. 5]。"));
	assert.match(host.ui.text, /下一步/, "back on the home page");
});

test("what can't be cited is said: a retracted paper, a paper without a citekey", async (t) => {
	let lee = record({ type: "evidence", source: "library/LEE02022", paper: "Lee（2022）", text: "警報有用。" }), lost = record({ type: "evidence", paper: "某篇（2019）", text: "沒有連到文獻。" });
	let host = await open(t, { ...WRITING("\n"), ...inVault(lee, lost) });
	await into(host, lee.text);
	assert.match(body(host), /警報有用\[@Lee2022\]。/);
	assert.match(host.notices.at(-1), /引用的文獻已撤稿：Lee（2022）/);
	await settle();
	await into(host, lost.text);
	assert.match(body(host), /沒有連到文獻。/);
	assert.match(host.notices.at(-1), /沒有連到文獻，所以沒有引用：某篇（2019）$/);
});

test("文獻: the papers of the project with their PDF; one press cites", async (t) => {
	let host = await open(t, WRITING("\n前文"));
	let { ui } = host;
	await ui.choose("project", THESIS);
	assert.deepEqual(ui.all(".zotmax-reading").map(r => r.querySelector("button").textContent).sort(), ["Chen 與 Smith（2024）", "Lee（2022）", "王（2023）"].sort(), "also of sub-collections, not of others");
	assert.equal(ui.row("Journal") || ui.all(".zotmax-reading a")[0].getAttribute("href").slice(0, 9), "zotero://");
	let chen = ui.all(".zotmax-reading").find(r => /Chen/.test(r.textContent));
	assert.equal(chen.querySelector("a").getAttribute("href"), "zotero://open-pdf/library/items/PDFCHEN2");
	let note = host.note(DRAFT, "source");
	note.editor.setCursor(note.editor.offsetToPos(host.tree.get(DRAFT).text.length));
	await ui.choose("project", FALLS);
	await ui.click(ui.all(".zotmax-reading").find(r => /Chen/.test(r.textContent)).querySelector(".zotmax-icon"));
	assert.equal(body(host), "\n前文[@chen2024falls]");
	// A second paper joins the first in its brackets
	note.editor.setCursor(note.editor.offsetToPos(host.tree.get(DRAFT).text.length - 1));
	await ui.click(ui.at("cite:library/WANG2023") || ui.at("cite:library/CHEN2024"));
	assert.match(body(host), /^\n前文\[@chen2024falls; @[^[\]]+\]$/);
	// … also where its separator is there already, and into brackets that are still empty
	for (let [text, want] of [["前[@lee2022;|]", "前[@lee2022; @chen2024falls]"], ["前[@lee2022； | ]", "前[@lee2022；  @chen2024falls]"], ["前[@lee2022 |]。", "前[@lee2022; @chen2024falls ]。"], ["前[|]後", "前[@chen2024falls]後"]]) {
		let file = host.tree.get(DRAFT);
		let start = file.text.length - body(host).length;
		file.text = `${file.text.slice(0, start)}\n字\n\n${text.replace("|", "")}`;
		note.editor.setCursor(note.editor.offsetToPos(start + 4 + text.indexOf("|")));
		await ui.click(ui.at("cite:library/CHEN2024"));
		assert.equal(body(host), `\n字\n\n${want}`);
	}
	// Behind the last bar of a table, or behind a code block: below it
	for (let [text, want] of [["| a |\n|---|\n| c ||", "| a |\n|---|\n| c |\n\n[@chen2024falls]"], ["| a ||\n|---|\n| c |\n\n後", "| a |\n|---|\n| c |\n\n[@chen2024falls]\n\n後"], ["```\nx\n```|\n後", "```\nx\n```\n\n[@chen2024falls]\n\n後"]]) {
		let file = host.tree.get(DRAFT);
		let start = file.text.length - body(host).length;
		let at = text.includes("||") ? text.indexOf("||") + 1 : text.indexOf("|");
		file.text = `${file.text.slice(0, start)}\n字\n\n${text.slice(0, at)}${text.slice(at + 1)}`;
		note.editor.setCursor(note.editor.offsetToPos(start + 4 + at));
		await ui.click(ui.at("cite:library/CHEN2024"));
		assert.equal(body(host), `\n字\n\n${want}`);
	}
	// A paper opened from the panel never takes the draft's place
	await ui.click(ui.at("read:library/CHEN2024"));
	assert.deepEqual(host.splits, [[DRAFT, "vertical", "before"]]);
	assert.ok(host.leaves.some(l => l.view.file && l.view.file.path === DRAFT));
	assert.ok(host.leaves.some(l => l.view.file && l.view.file.path === CHEN));
});

test("with ZotLit the links to a PDF are the ones it opens in Obsidian", async (t) => {
	let host = await open(t, { ...WRITING("\n"), ...inVault(record(EVIDENCE)) });
	assert.ok(host.ui.all("a").every(a => !/^zotero:\/\/open\//.test(a.getAttribute("href"))));
	host.app.plugins = { enabledPlugins: new Set(["zotlit"]) };
	await host.ui.choose("project", FALLS);
	let link = () => host.ui.all("a").find(a => a.getAttribute("href") === PDF.replace("open-pdf", "open"));
	assert.ok(link());

	// ZotLit looks at window.open and opens the PDF in the active tab: that must not be the draft's
	let asked = [];
	host.window.open = (uri, target) => asked.push([uri, target, host.recent && host.recent.view.file && host.recent.view.file.path]);
	let click = () => { let event = new host.window.MouseEvent("click", { bubbles: true, cancelable: true }); link().dispatchEvent(event); return event.defaultPrevented; };
	let uri = link().getAttribute("href");
	let draft = host.note(DRAFT).leaf;
	assert.equal(click(), true);
	assert.deepEqual(asked.pop(), [uri, "split", DRAFT], "only the draft: beside it");
	await host.app.workspace.getLeaf("tab").openFile(host.tree.get(CHEN), { active: false });
	click();
	assert.deepEqual(asked.pop(), [uri, "tab", CHEN], "a new tab where the paper's note is");
	let pdf = host.pdf();
	host.app.workspace.setActiveLeaf(draft);
	click();
	assert.equal(asked.pop()[1], "", "the PDF that is open makes room");
	assert.equal(host.recent, pdf);

	// Without ZotLit, or with the switch off, the link goes to Zotero as it always did
	host.app.plugins = { enabledPlugins: new Set() };
	assert.equal(click(), false);
	assert.deepEqual(asked, []);
});

test("打開工作台: a paper, the draft and the panel side by side, from any starting point", async (t) => {
	let e = record(EVIDENCE);
	let shown = host => host.leaves.filter(l => l.view.file).map(l => l.view.file.path).sort();
	await t.test("nothing open", async (t) => {
		let host = await open(t, { ...WRITING("\n"), ...inVault(e) });
		await host.run("workbench");
		assert.deepEqual(shown(host), [CHEN, DRAFT].sort());
		assert.deepEqual(host.splits, [[CHEN, "vertical", "after"]]);
		assert.equal(host.recent.view.file.path, DRAFT);
		assert.equal(host.app.workspace.leftSplit.collapsed, true);
		await host.run("workbench");
		assert.equal(host.splits.length, 1, "a second time changes nothing");
	});
	await t.test("the paper open", async (t) => {
		let host = await open(t, { ...WRITING("\n"), ...inVault(e) });
		host.note(WANG, "preview");
		await host.run("workbench");
		assert.deepEqual(shown(host), [WANG, DRAFT].sort());
	});
	await t.test("the draft open", async (t) => {
		let host = await open(t, { ...WRITING("\n"), ...inVault(e) });
		host.note(DRAFT, "preview");
		await host.run("workbench");
		assert.deepEqual(host.splits, [[DRAFT, "vertical", "before"]]);
		assert.equal(host.recent.mode, "source");
	});
	await t.test("no draft yet", async (t) => {
		let host = await open(t, { ...WRITING(), ...inVault(e) });
		await host.run("workbench");
		assert.match(host.ui.text, /要寫在哪一則筆記？/);
		await host.ui.click("開新草稿");
		assert.deepEqual(shown(host), [CHEN, "Zotero/40 寫作/跌倒 草稿.md"].sort());
		assert.deepEqual(host.errors, []);
	});
});

test("the draft written in last is the one used: after a rename, in a sub-collection, in another window, in two tabs", async (t) => {
	let e = record(EVIDENCE);
	let sentence = "運動組跌倒少三成[@chen2024falls, p. 5]。";
	let second = "Zotero/40 寫作/第二份.md";
	let at = (host, leaf, text) => leaf.view.editor.setCursor(leaf.view.editor.offsetToPos(leaf.view.file.text.indexOf(text) + text.length));
	await t.test("renamed, then its folder moved", async (t) => {
		let host = await open(t, { ...WRITING("\n甲。"), [second]: draftOf(FALLS, "\n乙。"), ...inVault(e) });
		host.tab(second);
		let leaf = host.tab(DRAFT);
		await host.ui.choose("project", FALLS);
		host.rename(DRAFT, "Zotero/40 寫作/第一章.md");
		await settle();
		assert.equal(host.ui.at("draft:open").textContent, "第一章");
		host.rename("Zotero/40 寫作/第一章.md", "論文/第一章.md");
		await settle();
		at(host, leaf, "甲。");
		await into(host, e.text);
		assert.ok(leaf.view.file.text.endsWith(`甲。${sentence}`), leaf.view.file.text);
		assert.doesNotMatch(host.tree.get(second).text, /運動組/);
		assert.equal(host.leaves.filter(l => l.view.file).length, 2);
	});
	await t.test("of a sub-collection", async (t) => {
		let host = await open(t, { ...WRITING("\n甲。", THESIS), [second]: draftOf(FALLS, "\n乙。"), ...inVault(e) });
		await host.ui.choose("project", THESIS);
		let leaf = host.tab(second);
		await settle();
		at(host, leaf, "乙。");
		await into(host, e.text);
		assert.ok(host.tree.get(second).text.endsWith(`乙。${sentence}`));
		await host.run("workbench");
		assert.ok(host.leaves.includes(leaf));
		assert.equal(leaf.view.file.path, second);
	});
	await t.test("in a window of its own", async (t) => {
		let host = await open(t, { ...WRITING("\n一。\n\n二。\n\n三。"), ...inVault(e) });
		let leaf = host.tab(DRAFT);
		leaf.window = {};
		at(host, leaf, "二。");
		await into(host, e.text);
		assert.equal(body(host), `\n一。\n\n二。${sentence}\n\n三。`);
		assert.equal(host.leaves.filter(l => l.view.file).length, 1, "no second copy");
	});
	await t.test("in two tabs", async (t) => {
		let host = await open(t, { ...WRITING("\n一。\n\n二。\n\n三。"), ...inVault(e) });
		let used = host.tab(DRAFT);
		let other = host.tab(DRAFT);
		at(host, other, "一。");
		host.app.workspace.setActiveLeaf(used);
		at(host, used, "二。");
		await into(host, e.text);
		assert.equal(body(host), `\n一。\n\n二。${sentence}\n\n三。`);
	});
	await t.test("in one pane with a paper: the paper moves, the draft keeps its cursor", async (t) => {
		let host = await open(t, { ...WRITING("\n一。\n\n二。\n\n三。"), ...inVault(e) });
		let group = {};
		let paper = host.tab(CHEN, group, "preview");
		let leaf = host.tab(DRAFT, group);
		at(host, leaf, "二。");
		await host.run("workbench");
		assert.ok(host.leaves.includes(leaf));
		assert.ok(!host.leaves.includes(paper));
		assert.deepEqual(host.splits, [[DRAFT, "vertical", "before"]]);
		assert.deepEqual(host.leaves.filter(l => l.view.file).map(l => [l.view.file.path, l.mode]).sort(), [[CHEN, "preview"], [DRAFT, "source"]].sort());
		await into(host, e.text);
		assert.equal(body(host), `\n一。\n\n二。${sentence}\n\n三。`);
	});
});

test("文獻: found by the key of the collection after a rename, and when there are none it says why", async (t) => {
	let rows = host => host.ui.all(".zotmax-reading").length;
	let notes = WRITING("\n");
	let renamed = PROJECTS.replaceAll("碩論/跌倒", "碩論/跌倒預防");
	assert.notEqual(renamed, PROJECTS);
	let refs = Records.parseReferences(notes[Records.REFERENCES]);
	refs.items[0].collections = [FALLS.split("/").pop()];
	let host = await open(t, { ...notes, [Records.PROJECTS]: renamed, [Records.REFERENCES]: Records.referencesText(refs) });
	await host.ui.choose("project", FALLS);
	assert.equal(rows(host), 1);
	assert.match(host.ui.all(".zotmax-reading")[0].textContent, /Chen/);

	let mine = "local-11111111-1111-4111-8111-111111111111";
	let data = { projects: [{ key: mine, name: "自建" }] };
	host = await open(t, WRITING("\n"), { data });
	await host.ui.choose("project", mine);
	assert.match(host.ui.text, /還沒有接到 Zotero 分類。按上面的「⋯」/);
	let without = WRITING("\n");
	delete without[Records.PROJECTS];
	host = await open(t, without, { data });
	await host.ui.choose("project", mine);
	assert.match(host.ui.text, /這裡還沒有 Zotero 的分類清單/);
});

test("a search for papers ends with the project it was made in", async (t) => {
	let more = Object.fromEntries([1, 2, 3, 4, 5].map(n => [`Zotero/10/More${n}.md`, VAULT()[CHEN].replaceAll("CHEN2024", `MORE000${n}`)]));
	let host = await open(t, { ...WRITING("\n"), ...more });
	await host.ui.choose("project", FALLS);
	let search = host.ui.at("paper-search");
	assert.ok(search);
	search.value = "nobody";
	search.dispatchEvent(new host.window.Event("input"));
	assert.match(host.ui.text, /沒有符合的文獻/);
	await host.ui.choose("project", TEACH);
	assert.doesNotMatch(host.ui.text, /沒有符合的文獻/);
	await host.ui.choose("project", FALLS);
	assert.doesNotMatch(host.ui.text, /沒有符合的文獻/);
});

test("before the first project has a name, the commands for writing ask for one", async (t) => {
	let host = await open(t, { "a.md": "x" });
	await host.run("workbench");
	await host.run("word");
	assert.deepEqual(host.notices, ["先幫研究取個名字", "先幫研究取個名字"]);
});

test("「@」 in a draft lists the papers, the project's first; elsewhere it is left alone", async (t) => {
	let host = await open(t, WRITING("\n前文@"));
	let { suggest } = host;
	let ask = (text, path = DRAFT) => {
		let note = host.note(path, "source");
		note.editor.getLine = () => text;
		let found = suggest.onTrigger({ line: 4, ch: text.length }, note.editor, host.tree.get(path));
		if (!found) return null;
		suggest.context = { ...found, editor: note.editor, file: host.tree.get(path) };
		return [...suggest.getSuggestions(suggest.context)];
	};
	let all = ask("前文@").map(p => p.citekey);
	assert.deepEqual([all.at(-1), ...all.slice(0, 3).sort()], ["Kuo2021", "Lee2022", "chen2024falls", "王2023"]);
	assert.deepEqual(ask("see [@smith").map(p => p.citekey), ["chen2024falls"]);
	assert.deepEqual(ask("@王").map(p => p.citekey), ["王2023"]);
	assert.equal(ask("me@example"), null, "an address");
	assert.equal(ask("前文"), null);
	assert.equal(ask("@", "我的草稿.md"), null, "not a draft");
	let el = host.document.body.createDiv();
	suggest.renderSuggestion(ask("@lee")[0], el);
	assert.match(el.textContent, /^Lee（2022）已撤稿Effects/);
	let written = (text) => {
		let done, rows = ask(text);
		suggest.context.editor.replaceRange = (s, from, to) => (done = text.slice(0, from.ch) + s + text.slice(to.ch));
		suggest.context.editor.setCursor = () => {};
		suggest.selectSuggestion(rows[0]);
		return done;
	};
	assert.equal(written("前文@chen"), "前文[@chen2024falls]");
	assert.equal(suggest.context, null, "the list closes");
	assert.equal(written("[見 @chen"), "[見 @chen2024falls");
});

test("匯出 Word: beside the draft, never over an old one, and what is incomplete is said", async (t) => {
	let host = await open(t, WRITING("\n# 結果\n\n跌倒少三成[@chen2024falls, p. 5]，臺灣也一樣[@王2023]，還有[@nobody2020]，撤稿的[@Lee2022]。\n\n![[圖.png]]\n"));
	await host.run("word");
	let made = () => [...host.tree.keys()].filter(p => p.endsWith(".docx"));
	await tick(300);
	assert.equal(made().length, 1, [...host.errors, ...host.notices].join("\n"));
	assert.match(made()[0], /^Zotero\/40 寫作\/碩論 草稿 \d{4}-\d\d-\d\d\.docx$/);
	assert.match(host.ui.status, /已匯出「碩論 草稿 .*\.docx」打開/);
	assert.match(host.ui.status, /Word 裡標成黃色：@nobody2020。在草稿改好/);
	assert.match(host.ui.status, /沒有放進 Word：圖\.png/);
	assert.match(host.ui.status, /2 篇的書目只有基本資料/);
	assert.match(host.ui.status, /已撤稿：Lee（2022）/);
	let text = Buffer.from(host.tree.get(made()[0]).data).toString("utf8");
	assert.match(text, /\(Chen &amp; Smith, 2024, p\. 5\)/);
	assert.match(text, /（王，2023）|\(王, 2023\)/);
	assert.match(text, /apa-7-zh-tw/);
	await host.ui.click("打開");
	assert.deepEqual(host.opened.at(-1), ["outside", made()[0]]);
	await host.ui.click("匯出 Word");
	assert.equal(host.window.document.activeElement.textContent, "打開");
	await tick(300);
	assert.match(made()[1], / \(2\)\.docx$/);
	assert.deepEqual(host.errors, []);
});

test("an empty draft is not exported", async (t) => {
	let host = await open(t, WRITING("\n"));
	await host.ui.choose("project", FALLS);
	await host.ui.click("匯出 Word");
	assert.match(host.ui.status, /草稿還是空的/);
	assert.ok(![...host.tree.keys()].some(p => p.endsWith(".docx")));
});

test("switched off, the panel is the one it was", async (t) => {
	let e = record(EVIDENCE);
	let host = await open(t, { ...WRITING("\n"), ...inVault(e) });
	host.settings.display();
	let box = host.settings.containerEl.querySelector("input");
	assert.equal(box.checked, true);
	box.checked = false;
	box.dispatchEvent(new host.window.Event("change"));
	await tick();
	assert.equal(host.data.writing, false);
	assert.doesNotMatch(host.ui.text, /我的草稿|匯出 Word|\n文獻/);
	assert.equal(host.ui.all('[data-zotmax^="into:"]').length, 0);
	assert.equal(host.commands.workbench.checkCallback(true), false);
	assert.equal(host.suggest.onTrigger({ line: 4, ch: 1 }, { getLine: () => "@" }, host.tree.get(DRAFT)), null);
	let again = await open(t, { ...WRITING("\n"), ...inVault(e) }, { data: host.data });
	assert.doesNotMatch(again.ui.text, /匯出 Word/);
});

test("of drafts never opened, the one nearest to the project comes first; connecting a project takes its draft along", async (t) => {
	let host = await open(t, { ...WRITING("\n", THESIS), "a/跌倒.md": draftOf(FALLS), "a/自建.md": draftOf("local-11111111-1111-4111-8111-111111111111") }, { data: { projects: [{ key: "local-11111111-1111-4111-8111-111111111111", name: "自建" }] } });
	let { ui } = host;
	let first = () => ui.at("draft:open").textContent;
	await ui.choose("project", FALLS);
	assert.equal(first(), "跌倒");
	await ui.choose("project", TEACH);
	assert.ok(["跌倒", "碩論 草稿"].includes(first()), "of the collections above");
	await ui.choose("project", "local-11111111-1111-4111-8111-111111111111");
	await ui.menu("project", "接到 Zotero 分類…");
	await ui.choose("connect", TERM);
	await ui.click("改放過去");
	await settle();
	assert.equal(first(), "自建");
	assert.match(host.tree.get("a/自建.md").text, new RegExp(TERM));
});
