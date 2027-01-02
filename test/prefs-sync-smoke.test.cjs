// 設定 → 同步 → 筆記資料夾 → 在兩台電腦用同一個筆記資料夾 (design 1.1.0 §4) through the real preferences.xhtml and
// preferences.js, with the real plugin booted in a mocked Zotero (as features-smoke) and a real temp folder.
// Every case runs against a stub of ZB.autoWriter that implements the §2.3 API (so this file does not depend on when
// content/auto-writer.js lands), and again against the real auto-writer.js once bootstrap.js loads it.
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
const XUL_NS = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";
const HTML_NS = "http://www.w3.org/1999/xhtml";
const GUIDE_URL = "https://github.com/bobyu89/ZotMax/blob/main/docs/guide/sync-github.md";

// The .gitignore of §4.3, exactly
const GITIGNORE_BLOCK = `# ZotMax：用 GitHub 同步筆記（Zotero 設定 → ZotMax → 同步 → 筆記資料夾 →「建立 .gitignore」）
# 每台電腦自己的 Obsidian 視窗配置
.obsidian/workspace.json
.obsidian/workspace-mobile.json
# Obsidian 的垃圾桶
.trash/
# 系統和暫存檔
.DS_Store
Thumbs.db
desktop.ini
*.tmp
# PDF 留在 Zotero：GitHub 不收超過 100 MB 的檔案
*.pdf
# 這兩個一定要同步：哪台電腦負責自動更新、ZotMax 產生的 citation key
!.zotmax/
!.zotero-bridge-citekeys.json
`;
const RULES = GITIGNORE_BLOCK.split("\n").filter(l => l.trim() && !l.startsWith("#"));

// ---------- a stub of ZB.autoWriter: the §2.3 API over the real file system, read literally ----------

function makeStub(Zotero) {
	const MARKER_DIR = ".zotmax";
	const MARKER_FILE = "auto-writer.json";
	const GITIGNORE_LINES = GITIGNORE_BLOCK.trimEnd().split("\n");
	const isRule = l => !!l.trim() && !l.trim().startsWith("#");
	let runtime = { hostName: () => "laptop-host", now: () => new Date("2026-12-11T02:15:00.000Z"), notify: () => {}, isWin: false };
	let exists = async p => fs.existsSync(p);
	let pref = k => Zotero.Prefs.get(P + k, true);
	let markerPath = vault => path.join(vault, MARKER_DIR, MARKER_FILE);

	function parseMarker(text) {
		if (text == null || !String(text).trim()) return null;
		let o;
		try {
			o = JSON.parse(text);
		}
		catch (e) {
			return { invalid: true };
		}
		if (!o || typeof o !== "object" || !(o.v >= 1) || !o.deviceId) return { invalid: true };
		return { v: o.v, deviceId: String(o.deviceId), name: String(o.name || ""), claimedAt: String(o.claimedAt || "") };
	}
	function buildMarker({ deviceId, name, claimedAt }) {
		return JSON.stringify({ about: "ZotMax：哪台電腦負責自動更新這個筆記資料夾（自動同步、撤稿提醒、定時搜尋）。", v: 1, deviceId, name, claimedAt }, null, "\t") + "\n";
	}
	function decide(marker, myId) {
		if (!marker) return "claim";
		if (marker.invalid) return "unreadable";
		return marker.deviceId === myId ? "mine" : "other";
	}
	function mergeGitignore(existing) {
		if (existing == null || existing === "") return { text: GITIGNORE_LINES.join("\n") + "\n", added: GITIGNORE_LINES.filter(isRule), complete: false };
		let have = new Set(existing.split(/\r?\n/).map(l => l.trim()).filter(isRule));
		let missing = GITIGNORE_LINES.filter(l => isRule(l) && !have.has(l.trim()));
		if (!missing.length) return { text: existing, added: [], complete: true };
		let out = [GITIGNORE_LINES[0]];
		let comment = null;
		for (let l of GITIGNORE_LINES.slice(1)) {
			if (!isRule(l)) comment = l;
			else if (missing.includes(l)) {
				if (comment) out.push(comment);
				comment = null;
				out.push(l);
			}
		}
		return { text: (existing.endsWith("\n") ? existing : existing + "\n") + "\n" + out.join("\n") + "\n", added: missing, complete: false };
	}
	function deviceId() {
		let id = pref("autoWriter.deviceId");
		if (!id) {
			id = "stub" + Math.random().toString(36).slice(2, 10);
			Zotero.Prefs.set(P + "autoWriter.deviceId", id, true);
		}
		return id;
	}
	function hostName() {
		try {
			return runtime.hostName() || "";
		}
		catch (e) {
			return "";
		}
	}
	function deviceName() {
		return String(pref("autoWriter.deviceName") || "").trim() || hostName() || "Linux 電腦";
	}
	async function gitRoot(vault) {
		let dir = vault;
		for (let i = 0; i <= 8 && dir; i++) {
			if (await exists(path.join(dir, ".git"))) return dir;
			let up = path.dirname(dir);
			if (up === dir) break;
			dir = up;
		}
		return "";
	}
	async function state(vault) {
		let p = markerPath(vault);
		if (pref("autoWriter.enabled") === false) return { decision: "off", marker: null, path: p, git: "" };
		let marker = null;
		try {
			marker = parseMarker(await fsp.readFile(p, "utf8"));
		}
		catch (e) {
			marker = null;
		}
		let d = decide(marker, deviceId());
		return { decision: d === "claim" ? "none" : d, marker, path: p, git: await gitRoot(vault) };
	}
	async function claim(vault, { force = false } = {}) {
		let s = await state(vault);
		if (s.decision === "mine" || ((s.decision === "other" || s.decision === "unreadable") && !force)) return s;
		await fsp.mkdir(path.join(vault, MARKER_DIR), { recursive: true });
		await fsp.writeFile(markerPath(vault), buildMarker({ deviceId: deviceId(), name: deviceName(), claimedAt: runtime.now().toISOString() }));
		return state(vault);
	}
	async function rename(vault) {
		let s = await state(vault);
		if (s.decision !== "mine" || s.marker.name === deviceName()) return s;
		await fsp.writeFile(markerPath(vault), buildMarker({ deviceId: s.marker.deviceId, name: deviceName(), claimedAt: s.marker.claimedAt }));
		return state(vault);
	}
	async function readGitignore(vault) {
		try {
			return await fsp.readFile(path.join(vault, ".gitignore"), "utf8");
		}
		catch (e) {
			return null;
		}
	}
	async function gitignoreStatus(vault) {
		let text = await readGitignore(vault);
		let r = mergeGitignore(text);
		return { exists: text !== null, complete: r.complete, missing: r.added };
	}
	async function writeGitignore(vault) {
		let text = await readGitignore(vault);
		let r = mergeGitignore(text);
		if (r.complete) return { status: "complete", added: 0 };
		await fsp.writeFile(path.join(vault, ".gitignore"), r.text);
		return { status: text === null ? "created" : "appended", added: r.added.length };
	}
	return {
		MARKER_DIR, MARKER_FILE, GITIGNORE_LINES, parseMarker, buildMarker, decide, mergeGitignore,
		runtime, deviceId, deviceName, hostName, state, allow: async () => true, claim, rename, gitRoot, gitignoreStatus, writeGitignore,
	};
}

// ---------- the plugin in a mocked Zotero (trimmed from features-smoke) ----------

function makeEnv(prefs) {
	let errors = [];
	let launched = [];
	let prefStore = Object.assign({ [P + "obsidian.structure"]: "flat", [P + "autoWriter.deviceName"]: "筆電" }, prefs);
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
		getMainWindows: () => [],
		getMainWindow: () => ({}),
		getActiveZoteroPane: () => ({ getSelectedCollections: () => [] }),
		Items: { get: ids => (Array.isArray(ids) ? [] : undefined), exists: () => false, getByLibraryAndKey: () => false, getAll: async () => [] },
		Libraries: { get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: { get: ids => (Array.isArray(ids) ? [] : null), getByParent: () => [] },
		Tags: { getID: () => false },
		Styles: { get: () => null },
		Utilities: { randomString: (n = 8) => Array.from({ length: n }, () => "abcdefghijkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 32)]).join("") },
		ProgressWindow: class {
			constructor() {
				this.ItemProgress = class {
					setText() {}
					setProgress() {}
					setError() {}
				};
			}
			changeHeadline() {}
			addDescription() {}
			show() {}
			startCloseTimer() {}
		},
		isWin: false,
		// Files of the add-on: the companion's are made by the build (scripts/build.mjs)
		File: {
			getContentsFromURLAsync: async (url) => {
				let { companionFiles } = await import("../scripts/build.mjs");
				let f = companionFiles().find(c => url === `${ROOT_URI}content/companion/${c.name}`);
				if (!f) throw new Error(`no file ${url}`);
				return f.data.toString("utf8");
			},
		},
		launchURL: (u) => { launched.push(u); },
		logError: (e) => { errors.push(e); },
		debug: () => {},
	};
	let IOUtils = {
		exists: async p => fs.existsSync(p),
		readUTF8: async p => fsp.readFile(p, "utf8"),
		writeUTF8: async (p, t) => fsp.writeFile(p, t, "utf8"),
		write: async (p, data) => fsp.writeFile(p, data),
		makeDirectory: async p => fsp.mkdir(p, { recursive: true }),
		read: async p => new Uint8Array(await fsp.readFile(p)),
		getChildren: async p => (await fsp.readdir(p)).map(name => path.join(p, name)),
		stat: async (p) => {
			let st = await fsp.stat(p);
			return { type: st.isDirectory() ? "directory" : "regular", size: st.size, lastModified: st.mtimeMs };
		},
		move: async (from, to) => fsp.rename(from, to),
		remove: async p => fsp.rm(p, { force: true, recursive: true }),
		setWindowsAttributes: async () => {},
	};
	let PathUtils = { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => (path.dirname(p) === p ? null : path.dirname(p)), normalize: p => path.normalize(p) };
	let context = vm.createContext({
		Zotero, IOUtils, PathUtils, console, TextDecoder, TextEncoder,
		fetch: async (url) => { throw new Error(`unexpected request ${url}`); },
		Components: {
			Constructor: function () {
				return function () {};
			},
			interfaces: { nsILoginInfo: {} },
		},
		DOMParser: new JSDOM("").window.DOMParser,
		// Long timers (background work of the booted plugin) are dropped, short ones run
		setTimeout: (fn, ms) => (ms >= 1000 ? 0 : setTimeout(fn, ms)),
		clearTimeout: id => (id ? clearTimeout(id) : undefined),
		Services: {
			scriptloader: {
				loadSubScript: (url) => {
					let file = url.replace("file://", "");
					vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
				},
			},
			dns: { myHostName: "laptop-host" },
			prompt: { confirm: () => true },
			logins: { searchLoginsAsync: async () => [], addLoginAsync: async l => l, modifyLoginAsync: async () => {}, removeLoginAsync: async () => {} },
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return { context, Zotero, IOUtils, prefStore, errors, launched };
}

async function boot(kind, prefs = {}) {
	let env = makeEnv(prefs);
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	let ZB = env.context.ZB;
	if (kind === "stub") ZB.autoWriter = makeStub(env.Zotero);
	else if (kind === "missing") delete ZB.autoWriter;
	else if (ZB.autoWriter.runtime) ZB.autoWriter.runtime.hostName = () => "laptop-host";
	env.A = ZB.autoWriter;
	return env;
}

/** The real preferences.xhtml as Zotero parses a plugin pane, with Zotero's settings search field. */
function openPane(env) {
	let xhtml = fs.readFileSync(path.join(ROOT, "content", "preferences.xhtml"), "utf8");
	let { window } = new JSDOM(`<box xmlns="${XUL_NS}" xmlns:html="${HTML_NS}">${xhtml}</box>`, { contentType: "application/xml" });
	// IOUtils: a settings window has it (the pane checks the folder is there)
	let paneScope = vm.createContext({ Zotero: env.Zotero, IOUtils: env.IOUtils, window, document: window.document, Event: window.Event, setTimeout, clearTimeout });
	vm.runInContext(fs.readFileSync(path.join(ROOT, "content", "preferences.js"), "utf8"), paneScope);
	window.Element.prototype.scrollIntoView = function () {};
	let field = window.document.createElementNS(HTML_NS, "input");
	field.id = "prefs-search";
	window.document.documentElement.prepend(field);
	window.ZoteroBridgePrefs.init();
	let doc = window.document;
	let $ = sel => doc.querySelector(sel);
	return {
		window, doc, $,
		api: window.ZoteroBridgePrefs,
		hidden: sel => $(sel).hasAttribute("hidden"),
		shown: sel => !$(sel).closest("[hidden]"),
		command: sel => $(sel).dispatchEvent(new window.Event("command")),
		unload: () => doc.getElementById("zotero-bridge-prefs").dispatchEvent(new window.Event("unload")),
	};
}

/** Wait for what a click started (file reads and writes on a temp folder). */
async function until(check, what) {
	for (let i = 0; i < 200; i++) {
		if (check()) return;
		await new Promise(r => setTimeout(r, 10));
	}
	assert.fail(`timed out: ${what}`);
}

async function tempVault(t) {
	let dir = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-prefs-sync-"));
	t.after(() => fsp.rm(dir, { recursive: true, force: true }));
	let vault = path.join(dir, "論文筆記");
	await fsp.mkdir(vault);
	return vault;
}

async function writeMarker(vault, text) {
	await fsp.mkdir(path.join(vault, ".zotmax"), { recursive: true });
	await fsp.writeFile(path.join(vault, ".zotmax", "auto-writer.json"), text);
}

const readMarker = async vault => JSON.parse(await fsp.readFile(path.join(vault, ".zotmax", "auto-writer.json"), "utf8"));

const FOREIGN = JSON.stringify({ v: 1, deviceId: "deskTop12345", name: "研究室桌機", claimedAt: "2026-09-01T12:00:00.000Z" }, null, "\t") + "\n";

// ---------- the cases, for the stub and the real module ----------

const REAL = fs.existsSync(path.join(ROOT, "content", "auto-writer.js"))
	&& fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8").includes('"auto-writer.js"');

for (let kind of ["stub", "real"]) {
	let opts = kind === "real" && !REAL ? { skip: "content/auto-writer.js is not loaded by bootstrap.js yet" } : {};
	let name = s => `${kind}: ${s}`;

	test(name("no folder: the sub-area and the 自動同步 line stay hidden; the search finds the section by GitHub and 兩台電腦"), opts, async () => {
		let env = await boot(kind);
		let p = openPane(env);
		assert.equal(await p.api.refreshMultiComputer(), null);
		assert.ok(p.hidden("#zb-multi"));
		assert.ok(p.hidden("#zb-autosync-writer"));
		// The sub-area sits in 筆記資料夾 (同步 tab), right after the vault status line
		let section = p.$('[data-zb-section="obsidian"]');
		assert.ok(section.contains(p.$("#zb-multi")));
		assert.equal(p.$("#zb-multi").previousElementSibling, p.$("#zb-vault-status"));
		assert.ok(p.$('[data-zb-section="autosync"]').contains(p.$("#zb-autosync-writer")));
		// The settings search
		for (let words of ["GitHub", "兩台電腦", "Obsidian Git", ".gitignore"]) {
			p.api.search(words);
			assert.ok(!section.classList.contains("zb-search-miss"), words);
		}
		p.api.search("");
		p.unload();
		assert.deepEqual(env.errors, []);
	});

	test(name("a folder without Git or marker: 建立 .gitignore and the guide; no auto-writer box; the hint says ZotMax never connects to GitHub"), opts, async (t) => {
		let vault = await tempVault(t);
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: vault });
		let p = openPane(env);
		let shown = await p.api.refreshMultiComputer();
		assert.equal(shown.decision, "none");
		assert.equal(p.hidden("#zb-multi"), false);
		assert.ok(p.hidden("#zb-sync-box"));
		let heading = p.$("#zb-multi").getElementsByTagNameNS(HTML_NS, "h3")[0];
		assert.equal(heading.textContent, "在兩台電腦用同一個筆記資料夾");
		assert.equal(heading.getAttribute("data-l10n-id"), "zotero-bridge-prefs-multi-heading");
		let hint = p.$("#zb-multi-hint");
		assert.equal(hint.getAttribute("data-l10n-id"), "zotero-bridge-prefs-multi-hint");
		assert.match(hint.textContent, /^要用 GitHub 在兩台電腦同步這個資料夾/);
		assert.match(hint.textContent, /ZotMax 不會連到 GitHub，也不會存你的 GitHub 密碼。$/);
		let button = p.$("#zb-gitignore");
		assert.equal(button.hasAttribute("hidden"), false);
		assert.equal(button.getAttribute("label"), "建立 .gitignore");
		assert.equal(button.getAttribute("data-l10n-id"), "zotero-bridge-prefs-gitignore-create");
		assert.equal(p.$("#zb-git-guide").getAttribute("label"), "教學：用 GitHub 同步筆記");
		p.command("#zb-git-guide");
		assert.deepEqual(env.launched, [GUIDE_URL]);
		env.context.Zotero.ZoteroBridge.languages.init({ language: "en-US", chosen: true });
		p.command("#zb-git-guide");
		assert.equal(env.launched[1], GUIDE_URL.replace("/guide/", "/guide/en/"));
		env.context.Zotero.ZoteroBridge.languages.init({ language: "zh-TW", chosen: true });
		assert.ok(p.hidden("#zb-autosync-writer"));
		// Nothing written just by looking
		assert.deepEqual(await fsp.readdir(vault), []);
		p.unload();
		assert.deepEqual(env.errors, []);
	});

	test(name("a Git folder (.git in a parent): the Git hint, 「還沒指定」 and 「由這台電腦負責」, which claims"), opts, async (t) => {
		let vault = await tempVault(t);
		await fsp.mkdir(path.join(path.dirname(vault), ".git"));
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: vault });
		let p = openPane(env);
		await p.api.refreshMultiComputer();
		assert.equal(p.shown("#zb-sync-box"), true);
		assert.equal(p.shown("#zb-git-hint"), true);
		assert.match(p.$("#zb-git-hint").textContent, /^這個資料夾用 Git 同步。/);
		let line = p.$("#zb-auto-writer");
		assert.equal(line.getAttribute("role"), "status");
		assert.equal(line.getAttribute("data-l10n-id"), "zotero-bridge-prefs-auto-writer-none");
		assert.equal(line.textContent, "還沒指定哪台電腦負責自動更新：第一台做自動更新的電腦會接手。");
		let claim = p.$("#zb-auto-writer-claim");
		assert.equal(claim.hasAttribute("hidden"), false);
		assert.equal(claim.getAttribute("label"), "由這台電腦負責");
		assert.equal(claim.getAttribute("data-l10n-id"), "zotero-bridge-prefs-auto-writer-take");
		// 這台電腦的名稱: bound to the pref, the host name as placeholder
		let input = p.$("#zb-device-name");
		assert.equal(input.getAttribute("preference"), P + "autoWriter.deviceName");
		assert.equal(input.getAttribute("placeholder"), env.A.hostName());
		// An HTML label (text, for=): labels the HTML input for assistive tech and has text, as the e2e pane check wants
		let label = p.$('[for="zb-device-name"]');
		assert.equal(label.namespaceURI, HTML_NS);
		assert.equal(label.textContent, "這台電腦的名稱：");
		assert.equal(label.getAttribute("data-l10n-id"), "zotero-bridge-prefs-device-name");
		assert.equal(input.getAttribute("aria-describedby"), "zb-device-name-hint");
		assert.ok(p.$("#zb-device-name-hint"));
		// Every localized element of the sub-area shows text before Fluent runs (the e2e 「untranslated」 check)
		let empty = [...p.$("#zb-multi").querySelectorAll("[data-l10n-id]")].filter(e => !e.textContent.trim() && !e.getAttribute("label"));
		assert.deepEqual(empty.map(e => e.getAttribute("data-l10n-id")), []);
		p.command("#zb-auto-writer-claim");
		await until(() => line.getAttribute("data-l10n-id") === "zotero-bridge-prefs-auto-writer-mine", "mine");
		assert.equal((await readMarker(vault)).deviceId, env.A.deviceId());
		assert.equal(line.textContent, "自動更新由這台電腦（筆電）負責。");
		assert.deepEqual(JSON.parse(line.getAttribute("data-l10n-args")), { name: "筆電" });
		assert.ok(p.hidden("#zb-auto-writer-claim"));
		p.unload();
		assert.deepEqual(env.errors, []);
	});

	test(name("another computer's marker: its name and date here and under 自動同步; 「改由這台電腦負責」 takes over"), opts, async (t) => {
		let vault = await tempVault(t);
		await writeMarker(vault, FOREIGN);
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: vault });
		let p = openPane(env);
		await until(() => p.$("#zb-auto-writer").hasAttribute("data-l10n-id"), "pane load reads the marker");
		assert.equal(p.shown("#zb-sync-box"), true, "shown without Git: the marker names another computer");
		assert.ok(p.hidden("#zb-git-hint"));
		let line = p.$("#zb-auto-writer");
		assert.equal(line.getAttribute("data-l10n-id"), "zotero-bridge-prefs-auto-writer-other");
		assert.equal(line.textContent, "自動更新由「研究室桌機」負責（2026-09-01 起）。這台電腦的自動同步、撤稿提醒和定時搜尋不會寫進這個資料夾；你按的指令照常可用。");
		assert.deepEqual(JSON.parse(line.getAttribute("data-l10n-args")), { name: "研究室桌機", date: "2026-09-01" });
		let writer = p.$("#zb-autosync-writer");
		assert.equal(writer.hasAttribute("hidden"), false);
		assert.equal(writer.getAttribute("data-l10n-id"), "zotero-bridge-prefs-autosync-not-writer");
		assert.equal(writer.textContent, "這台電腦不負責自動更新：自動同步只更新 Notion，筆記資料夾由「研究室桌機」更新。");
		let claim = p.$("#zb-auto-writer-claim");
		assert.equal(claim.getAttribute("label"), "改由這台電腦負責");
		assert.equal(claim.getAttribute("data-l10n-id"), "zotero-bridge-prefs-auto-writer-claim");

		p.command("#zb-auto-writer-claim");
		await until(() => line.getAttribute("data-l10n-id") === "zotero-bridge-prefs-auto-writer-mine", "mine");
		let marker = await readMarker(vault);
		assert.equal(marker.deviceId, env.A.deviceId());
		assert.equal(marker.name, "筆電");
		assert.equal(line.textContent, "自動更新由這台電腦（筆電）負責。");
		assert.equal(p.$("#zb-git-status").textContent, "已改由這台電腦負責。另一台電腦收到這個變更（下次 Git 同步）就會停止自動更新。");
		assert.equal(p.$("#zb-git-status span").getAttribute("data-l10n-id"), "zotero-bridge-prefs-auto-writer-claimed");
		assert.ok(p.hidden("#zb-autosync-writer"), "the 自動同步 line goes again");
		assert.ok(p.hidden("#zb-auto-writer-claim"));
		// Mine and no Git: the box goes too
		assert.ok(p.hidden("#zb-sync-box"));
		p.unload();
		assert.deepEqual(env.errors, []);
	});

	test(name("an unreadable marker (a Git conflict): the unreadable line; 「改由這台電腦負責」 fixes it"), opts, async (t) => {
		let vault = await tempVault(t);
		await fsp.mkdir(path.join(vault, ".git"));
		await writeMarker(vault, `<<<<<<< HEAD\n${FOREIGN}=======\n{"v":1,"deviceId":"x"}\n>>>>>>> origin/main\n`);
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: vault });
		let p = openPane(env);
		let shown = await p.api.refreshMultiComputer();
		assert.equal(shown.decision, "unreadable");
		let line = p.$("#zb-auto-writer");
		assert.equal(line.getAttribute("data-l10n-id"), "zotero-bridge-prefs-auto-writer-unreadable");
		assert.equal(line.textContent, "讀不懂 .zotmax/auto-writer.json（多半是同步衝突），兩台電腦都先暫停自動更新。按「改由這台電腦負責」就會修好。");
		assert.equal(p.$("#zb-auto-writer-claim").getAttribute("label"), "改由這台電腦負責");
		assert.ok(p.hidden("#zb-autosync-writer"), "only when another computer is named");
		shown = await p.api.claimAutoWriter();
		assert.equal(shown.decision, "mine");
		assert.equal((await readMarker(vault)).deviceId, env.A.deviceId());
		assert.equal(p.shown("#zb-sync-box"), true, "Git: the box stays");
		p.unload();
		assert.deepEqual(env.errors, []);
	});

	test(name("建立 .gitignore: the §4.3 block, then this computer also takes the automatic updates; the button goes"), opts, async (t) => {
		let vault = await tempVault(t);
		await fsp.mkdir(path.join(vault, ".git"));
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: vault });
		let p = openPane(env);
		await p.api.refreshMultiComputer();
		p.command("#zb-gitignore");
		let status = p.$("#zb-git-status");
		await until(() => p.hidden("#zb-gitignore"), "button hidden");
		assert.equal(await fsp.readFile(path.join(vault, ".gitignore"), "utf8"), GITIGNORE_BLOCK);
		assert.deepEqual([...status.querySelectorAll("span")].map(s => s.getAttribute("data-l10n-id")),
			["zotero-bridge-prefs-gitignore-created", "zotero-bridge-prefs-gitignore-claimed"]);
		assert.equal(status.textContent, "已建立 .gitignore：Obsidian 的視窗配置、垃圾桶、系統暫存檔和 PDF 不會上傳。這台電腦也接下了自動更新。");
		assert.equal(status.getAttribute("role"), "status");
		assert.equal((await readMarker(vault)).deviceId, env.A.deviceId());
		assert.equal(p.$("#zb-auto-writer").textContent, "自動更新由這台電腦（筆電）負責。");
		// Already complete (the API, since the button is gone): said so, nothing claimed again
		await p.api.writeGitignore();
		assert.equal(status.textContent, ".gitignore 已經設定好了。");
		assert.equal(await fsp.readFile(path.join(vault, ".gitignore"), "utf8"), GITIGNORE_BLOCK);
		p.unload();
		assert.deepEqual(env.errors, []);
	});

	test(name("補齊 .gitignore: a partial one keeps the user's lines and gets the missing rules; another computer's marker stays"), opts, async (t) => {
		let vault = await tempVault(t);
		await writeMarker(vault, FOREIGN);
		await fsp.writeFile(path.join(vault, ".gitignore"), "node_modules/\n*.pdf\n.DS_Store\n");
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: vault });
		let added = [];
		let write = env.A.writeGitignore;
		env.A.writeGitignore = async (...args) => {
			let r = await write.apply(env.A, args);
			added.push(r.added);
			return r;
		};
		let p = openPane(env);
		await p.api.refreshMultiComputer();
		let button = p.$("#zb-gitignore");
		assert.equal(button.getAttribute("label"), "補齊 .gitignore");
		assert.equal(button.getAttribute("data-l10n-id"), "zotero-bridge-prefs-gitignore-fill");
		await p.api.writeGitignore();
		let text = await fsp.readFile(path.join(vault, ".gitignore"), "utf8");
		assert.ok(text.startsWith("node_modules/\n*.pdf\n.DS_Store\n"), text);
		for (let rule of RULES) assert.equal(text.split("\n").filter(l => l.trim() === rule).length, 1, rule);
		let count = Array.isArray(added[0]) ? added[0].length : added[0];
		assert.ok(count > 0);
		let status = p.$("#zb-git-status");
		assert.equal(status.textContent, `已在 .gitignore 補上 ${count} 行，你原本寫的都保留。`);
		assert.deepEqual(JSON.parse(status.querySelector("span").getAttribute("data-l10n-args")), { count });
		if (kind === "stub") assert.equal(count, RULES.length - 2, "the rule lines that were missing");
		assert.ok(p.hidden("#zb-gitignore"));
		assert.equal((await readMarker(vault)).deviceId, "deskTop12345", "only a folder no computer looks after is claimed");
		p.unload();
		assert.deepEqual(env.errors, []);
	});

	test(name("這台電腦的名稱: a new name renames this computer's marker (same claimedAt) and the line follows"), opts, async (t) => {
		let vault = await tempVault(t);
		await fsp.mkdir(path.join(vault, ".git"));
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: vault });
		await env.A.claim(vault);
		let before = await readMarker(vault);
		let p = openPane(env);
		await p.api.refreshMultiComputer();
		assert.equal(p.$("#zb-auto-writer").textContent, "自動更新由這台電腦（筆電）負責。");
		let input = p.$("#zb-device-name");
		input.value = "小林的筆電";
		input.dispatchEvent(new p.window.Event("change"));
		await until(() => p.$("#zb-auto-writer").textContent === "自動更新由這台電腦（小林的筆電）負責。", "renamed line");
		assert.equal(env.prefStore[P + "autoWriter.deviceName"], "小林的筆電");
		let after = await readMarker(vault);
		assert.equal(after.name, "小林的筆電");
		assert.equal(after.claimedAt, before.claimedAt);
		assert.equal(after.deviceId, before.deviceId);
		p.unload();
		assert.deepEqual(env.errors, []);
	});

	test(name("the folder changes while the pane is open: the sub-area follows; turned off with autoWriter.enabled: hidden"), opts, async (t) => {
		let vault = await tempVault(t);
		let other = await tempVault(t);
		await writeMarker(other, FOREIGN);
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: vault });
		let p = openPane(env);
		await p.api.refreshMultiComputer();
		assert.ok(p.hidden("#zb-sync-box"));
		// The path typed elsewhere (the pref binding or the folder picker): debounced
		env.Zotero.Prefs.set(P + "obsidian.vaultPath", other);
		await until(() => p.shown("#zb-sync-box") && p.$("#zb-auto-writer").getAttribute("data-l10n-id") === "zotero-bridge-prefs-auto-writer-other", "the other folder's marker");
		assert.equal(p.hidden("#zb-autosync-writer"), false);
		env.Zotero.Prefs.set(P + "obsidian.vaultPath", "");
		await until(() => p.hidden("#zb-multi"), "no folder");
		assert.ok(p.hidden("#zb-autosync-writer"));
		env.Zotero.Prefs.set(P + "obsidian.vaultPath", other);
		env.Zotero.Prefs.set(P + "autoWriter.enabled", false);
		assert.equal(await p.api.refreshMultiComputer(), null);
		assert.ok(p.hidden("#zb-multi"));
		assert.ok(p.hidden("#zb-autosync-writer"));
		p.unload();
		assert.deepEqual(env.errors, []);
	});
}

// ---------- without auto-writer.js, and when writing fails ----------

test("without ZB.autoWriter the pane opens as before: the sub-area hidden, no error", async (t) => {
	let vault = await tempVault(t);
	let env = await boot("missing", { [P + "obsidian.vaultPath"]: vault });
	let p = openPane(env);
	assert.equal(await p.api.refreshMultiComputer(), null);
	assert.ok(p.hidden("#zb-multi"));
	assert.ok(p.hidden("#zb-autosync-writer"));
	assert.equal(await p.api.claimAutoWriter(), null);
	assert.equal(await p.api.writeGitignore(), null);
	assert.equal(await p.api.renameDevice(), null);
	assert.deepEqual(await fsp.readdir(vault), []);
	p.unload();
	assert.deepEqual(env.errors, []);
});

test("建立 .gitignore that fails: 寫入 .gitignore 失敗 with the reason, nothing claimed", async (t) => {
	let vault = await tempVault(t);
	let env = await boot("stub", { [P + "obsidian.vaultPath"]: vault });
	let claims = 0;
	env.A.writeGitignore = async () => { throw new Error("唯讀的資料夾"); };
	let claim = env.A.claim;
	env.A.claim = async (...args) => {
		claims++;
		return claim(...args);
	};
	let p = openPane(env);
	await p.api.refreshMultiComputer();
	await p.api.writeGitignore();
	let status = p.$("#zb-git-status");
	assert.equal(status.textContent, "寫入 .gitignore 失敗：唯讀的資料夾");
	assert.equal(status.querySelector("span").getAttribute("data-l10n-id"), "zotero-bridge-prefs-gitignore-failed");
	assert.equal(claims, 0);
	assert.equal(p.$("#zb-gitignore").getAttribute("label"), "建立 .gitignore");
	assert.equal(env.errors.length, 1);
	p.unload();
});

// ---------- review fixes (1.1.0): a folder that isn't there; the folder changing during a click ----------

for (let kind of ["stub", "real"]) {
	let opts = kind === "real" && !REAL ? { skip: "content/auto-writer.js is not loaded by bootstrap.js yet" } : {};
	let name = s => `${kind}: ${s}`;

	test(name("a folder that isn't there (typed half-way, moved): no Git hint from a parent's .git, no buttons, one line why; nothing created"), opts, async (t) => {
		let vault = await tempVault(t);
		await fsp.mkdir(path.join(path.dirname(vault), ".git"));
		let gone = path.join(vault, "還沒建立");
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: gone });
		let p = openPane(env);
		let shown = await p.api.refreshMultiComputer();
		assert.equal(shown.decision, "missing");
		assert.equal(p.hidden("#zb-multi"), false);
		assert.ok(p.hidden("#zb-sync-box"), "a parent's .git must not read as 「這個資料夾用 Git 同步」");
		assert.ok(p.hidden("#zb-gitignore"));
		assert.equal(p.hidden("#zb-git-guide"), false);
		assert.ok(p.hidden("#zb-autosync-writer"));
		let status = p.$("#zb-git-status");
		assert.equal(status.querySelector("span").getAttribute("data-l10n-id"), "zotero-bridge-prefs-multi-missing");
		assert.equal(status.textContent, "找不到這個資料夾：先選一個存在的筆記資料夾，才能建立 .gitignore 或指定負責自動更新的電腦。");
		// The API behind the buttons writes nothing either
		await p.api.writeGitignore();
		await p.api.claimAutoWriter();
		assert.equal(fs.existsSync(gone), false);
		assert.equal(status.querySelector("span").getAttribute("data-l10n-id"), "zotero-bridge-prefs-multi-missing");
		// The folder appears (created in Explorer, the path finished): the sub-area follows on the next refresh
		await fsp.mkdir(gone);
		shown = await p.api.refreshMultiComputer();
		assert.equal(shown.decision, "none");
		assert.equal(p.shown("#zb-sync-box"), true, "now the parent's Git applies");
		assert.equal(p.hidden("#zb-gitignore"), false);
		assert.equal(status.textContent, "");
		p.unload();
		assert.deepEqual(env.errors, []);
	});

	test(name("the folder changes while 「改由這台電腦負責」 or 「建立 .gitignore」 runs: the new folder shows without the old folder's result"), opts, async (t) => {
		let vault = await tempVault(t);
		let other = await tempVault(t);
		await writeMarker(vault, FOREIGN);
		await writeMarker(other, FOREIGN);
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: vault });
		let claim = env.A.claim;
		env.A.claim = async (...args) => {
			let r = await claim.apply(env.A, args);
			env.Zotero.Prefs.set(P + "obsidian.vaultPath", other);
			return r;
		};
		let p = openPane(env);
		await p.api.refreshMultiComputer();
		let shown = await p.api.claimAutoWriter();
		assert.equal((await readMarker(vault)).deviceId, env.A.deviceId(), "the click was for the first folder");
		assert.equal(shown.vault, other);
		assert.equal(shown.decision, "other");
		assert.equal(p.$("#zb-git-status").textContent, "", "「已改由這台電腦負責」 belongs to the other folder");
		assert.equal(p.$("#zb-auto-writer").getAttribute("data-l10n-id"), "zotero-bridge-prefs-auto-writer-other");
		// 建立 .gitignore the same way
		env.A.claim = claim;
		let write = env.A.writeGitignore;
		env.A.writeGitignore = async (...args) => {
			let r = await write.apply(env.A, args);
			env.Zotero.Prefs.set(P + "obsidian.vaultPath", vault);
			return r;
		};
		shown = await p.api.writeGitignore();
		assert.ok(fs.existsSync(path.join(other, ".gitignore")));
		assert.equal(shown.vault, vault);
		assert.equal(p.$("#zb-git-status").textContent, "");
		p.unload();
		assert.deepEqual(env.errors, []);
	});
}

for (let kind of ["stub", "real"]) {
	let opts = kind === "real" && !REAL ? { skip: "content/auto-writer.js is not loaded by bootstrap.js yet" } : {};
	test(`${kind}: 建立 .gitignore while another computer's marker arrives (Git pull): no 「也接下了自動更新」, that marker stays`, opts, async (t) => {
		let vault = await tempVault(t);
		let env = await boot(kind, { [P + "obsidian.vaultPath"]: vault });
		let write = env.A.writeGitignore;
		env.A.writeGitignore = async (...args) => {
			let r = await write.apply(env.A, args);
			await writeMarker(vault, FOREIGN);
			return r;
		};
		let p = openPane(env);
		await p.api.refreshMultiComputer();
		let shown = await p.api.writeGitignore();
		assert.deepEqual([...p.$("#zb-git-status").querySelectorAll("span")].map(s => s.getAttribute("data-l10n-id")), ["zotero-bridge-prefs-gitignore-created"]);
		assert.equal((await readMarker(vault)).deviceId, "deskTop12345");
		assert.equal(shown.decision, "other");
		p.unload();
		assert.deepEqual(env.errors, []);
	});
}

// ---------- the Obsidian plugin (companion.js) ----------

test("安裝 Obsidian 外掛: a button for an Obsidian vault only; one press installs, says what to do next, then 已是最新版", async (t) => {
	let vault = await tempVault(t);
	let plugin = path.join(vault, ".obsidian", "plugins", "zotmax");
	let version = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).version;
	let env = await boot("real", { [P + "obsidian.vaultPath"]: vault });
	let p = openPane(env);
	await p.api.refreshCompanion();
	// Obsidian hasn't opened the folder: what to do first, no button
	assert.ok(!p.shown("#zb-companion-install"));
	assert.match(p.$("#zb-companion-line").textContent, /先用 Obsidian 打開這個資料夾一次/);
	await fsp.mkdir(path.join(vault, ".obsidian"));
	await p.api.refreshCompanion();
	assert.ok(p.shown("#zb-companion-install"));
	let button = p.$("#zb-companion-install");
	let line = p.$("#zb-companion-line");
	assert.equal(button.getAttribute("label"), "安裝 Obsidian 外掛");
	assert.equal(line.textContent, "在 Obsidian 裡也能存證據摘記、寫主張。選用的，不裝也能用 ZotMax。");
	assert.equal(button.getAttribute("aria-describedby"), line.id);
	assert.equal(fs.existsSync(plugin), false, "looking writes nothing");
	for (let words of ["安裝 Obsidian 外掛", "community plugin", "證據摘記"]) {
		p.api.search(words);
		assert.ok(!p.$('[data-zb-section="obsidian"]').classList.contains("zb-search-miss"), words);
	}
	p.api.search("");

	// Pressed with the keyboard (jsdom can't focus a XUL button)
	let doc = button.ownerDocument;
	Object.defineProperty(doc, "activeElement", { value: button, configurable: true });
	p.command("#zb-companion-install");
	delete doc.activeElement;
	await until(() => p.hidden("#zb-companion-line"), "installed");
	assert.equal(doc.activeElement, p.$("#zb-companion-status"), "the button is gone; the keyboard goes on from the message");
	assert.deepEqual((await fsp.readdir(plugin)).sort(), ["main.js", "manifest.json", "styles.css"]);
	assert.deepEqual(JSON.parse(await fsp.readFile(path.join(vault, ".obsidian", "community-plugins.json"), "utf8")), ["zotmax"]);
	assert.ok(fs.existsSync(path.join(vault, "ZotMax", "projects.json")));
	let status = p.$("#zb-companion-status");
	assert.equal(status.getAttribute("role"), "status");
	assert.match(status.textContent, /^已放進 Obsidian。關掉 Obsidian 再打開/);
	assert.match(status.textContent, /「離開受限模式」/, "a new vault starts in Obsidian's restricted mode");
	assert.equal(p.shown("#zb-companion-install"), false);

	// The next time the pane opens
	await p.api.refreshCompanion();
	assert.equal(status.textContent, "");
	assert.equal(line.textContent, `Obsidian 外掛已是最新版（${version}）`);
	assert.ok(p.shown("#zb-companion-line"));
	// An older copy
	await fsp.writeFile(path.join(plugin, "manifest.json"), "{\"version\":\"0.9.0\"}");
	await p.api.refreshCompanion();
	assert.equal(button.getAttribute("label"), `更新 Obsidian 外掛（0.9.0 → ${version}）`);
	await p.api.installCompanion();
	assert.equal(status.textContent, `已更新成 ${version}。關掉 Obsidian 再打開，就會用新版。`);
	// A plain folder: gone
	env.Zotero.Prefs.set(P + "notes.app", "folder");
	await until(() => p.hidden("#zb-companion"), "a plain folder has no Obsidian plugin");
	p.unload();
	assert.deepEqual(env.errors, []);
});

test("安裝 Obsidian 外掛: a failed write says so and the button stays; choosing another folder meanwhile leaves no message there", async (t) => {
	let vault = await tempVault(t);
	let other = await tempVault(t);
	for (let v of [vault, other]) await fsp.mkdir(path.join(v, ".obsidian"));
	let env = await boot("real", { [P + "obsidian.vaultPath"]: vault });
	let p = openPane(env);
	let write = env.IOUtils.writeUTF8;
	env.IOUtils.writeUTF8 = async () => {
		throw new Error("磁碟滿了");
	};
	await p.api.installCompanion();
	assert.equal(p.$("#zb-companion-status").textContent, "沒有裝好：磁碟滿了");
	assert.ok(p.shown("#zb-companion-install"));
	assert.equal(p.$("#zb-companion-install").hasAttribute("disabled"), false);
	assert.equal(env.errors.splice(0).length, 1);
	env.IOUtils.writeUTF8 = async (file, text) => {
		await write(file, text);
		if (file.endsWith("manifest.json")) env.Zotero.Prefs.set(P + "obsidian.vaultPath", other);
	};
	await p.api.installCompanion();
	assert.ok(fs.existsSync(path.join(vault, ".obsidian", "plugins", "zotmax", "manifest.json")));
	assert.equal(fs.existsSync(path.join(other, ".obsidian", "plugins")), false);
	assert.equal(p.$("#zb-companion-status").textContent, "");
	assert.ok(p.shown("#zb-companion-install"), "the other vault has no copy");
	p.unload();
});
