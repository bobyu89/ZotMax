// The Obsidian plugin from Zotero's side (companion.js): what the settings offer, what 安裝 writes, ZotMax/projects.json
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const Records = require("../content/records.js");
const classify = require("../content/classify.js");
const companion = require("../content/companion.js");

const SOURCE = fs.readFileSync(path.join(__dirname, "..", "content", "companion.js"), "utf8");

/** The module over a real temporary folder, with the plugin's files as the build makes them. */
async function setup(t, { libraries = [], version, obsidian = true, parentName = "自動分類" } = {}) {
	let { companionFiles } = await import("../scripts/build.mjs");
	let bundle = new Map(companionFiles().map(f => [f.name, f.data.toString("utf8")]));
	if (version) bundle.set("manifest.json", JSON.stringify({ id: "zotmax", version }));
	let vault = fs.mkdtempSync(path.join(os.tmpdir(), "zb-companion-"));
	t.after(() => fs.rmSync(vault, { recursive: true, force: true }));
	if (obsidian) fs.mkdirSync(path.join(vault, ".obsidian"));
	let writes = [];
	let errors = [];
	let fail = new Set();
	let children = new Map();
	let env = {
		vault, writes, errors, fail, bundle,
		settings: { vaultPath: vault, app: "obsidian" },
		dir: path.join(vault, ".obsidian", "plugins", "zotmax"),
		projectsFile: path.join(vault, "ZotMax", "projects.json"),
		put(name, text) {
			let file = path.join(vault, name);
			fs.mkdirSync(path.dirname(file), { recursive: true });
			fs.writeFileSync(file, text);
			return file;
		},
	};
	let index = (list) => {
		for (let c of list) {
			children.set(c.id, c.children || []);
			index(c.children || []);
		}
	};
	for (let lib of libraries) index(lib.collections);
	let scope = {
		console, TextEncoder,
		Zotero: {
			logError: e => errors.push(e),
			File: {
				getContentsFromURLAsync: async (url) => {
					let m = /^chrome:\/\/zotero-bridge\/content\/companion\/([\w.]+)$/.exec(url);
					if (!m || !bundle.has(m[1])) throw new Error(`no file ${url}`);
					return bundle.get(m[1]);
				},
			},
			Libraries: { getAll: () => libraries },
			Collections: {
				getByLibrary: id => libraries.find(l => l.libraryID === id).collections,
				getByParent: id => children.get(id),
			},
		},
		IOUtils: {
			exists: async p => fs.existsSync(p),
			readUTF8: async p => fs.readFileSync(p, "utf8"),
			makeDirectory: async p => fs.mkdirSync(p, { recursive: true }),
			writeUTF8: async (p, text) => {
				if (fail.has(path.basename(p))) throw new Error(`disk full: ${path.basename(p)}`);
				writes.push(path.relative(vault, p));
				fs.writeFileSync(p, text);
			},
		},
		PathUtils: { join: (...parts) => path.join(...parts), parent: p => path.dirname(p) },
		ZB: {
			records: Records,
			adapter: { libraryInfo: id => ({ path: id === 1 ? "library" : `groups/${id}` }) },
			main: { makeNotesDir: async p => fs.mkdirSync(p, { recursive: true }) },
			classify: { readOptions: () => ({ parentName }), sameName: classify.sameName },
		},
	};
	vm.createContext(scope);
	vm.runInContext(SOURCE, scope);
	env.C = scope.ZB.companion;
	env.C.init({ rootURI: "jar:file:///zotmax.xpi!/", chrome: true });
	return env;
}

const LIBRARIES = () => [
	{ libraryID: 1, libraryType: "user", collections: [
		{ id: 1, key: "NP1", name: "碩論", children: [
			{ id: 2, key: "FALL", name: "跌倒", children: [{ id: 3, key: "RISK", name: "風險\n評估" }] },
			{ id: 4, key: "TRASH", name: "舊的", deleted: true, children: [{ id: 5, key: "INTRASH", name: "裡面" }] },
		] },
		{ id: 6, key: "AUTO", name: "自動分類", children: [{ id: 7, key: "TOPIC", name: "系統性回顧" }] },
	] },
	{ libraryID: 7, libraryType: "group", collections: [{ id: 8, key: "NP1", name: "讀書會" }] },
	{ libraryID: 9, libraryType: "feed", collections: [{ id: 9, key: "FEED", name: "期刊" }] },
];

const plain = v => JSON.parse(JSON.stringify(v));

test("versions compare as numbers; a manifest that can't be read has none", () => {
	assert.ok(companion.compareVersions("1.4.0", "1.10.0") < 0);
	assert.ok(companion.compareVersions("2.0", "1.99.9") > 0);
	assert.equal(companion.compareVersions("1.4", "1.4.0"), 0);
	assert.equal(companion.versionOf("\ufeff{\"version\":\"1.4.0\"}"), "1.4.0");
	for (let bad of ["", "{", "{}", "{\"version\":14}", "{\"version\":\"new\"}", "null"]) assert.equal(companion.versionOf(bad), "", bad);
});

test("only an Obsidian vault gets the button: no row for a plain folder, a line for a folder Obsidian has not opened", async (t) => {
	let env = await setup(t);
	assert.equal(await env.C.status(null), null);
	assert.equal(await env.C.status({ vaultPath: "", app: "obsidian" }), null);
	assert.equal(await env.C.status({ vaultPath: env.vault, app: "folder" }), null);
	let bare = await setup(t, { obsidian: false });
	let unopened = await bare.C.status(bare.settings);
	assert.equal(unopened.state, "unopened");
	assert.equal(bare.C.describe(unopened).button, "");
	assert.match(bare.C.describe(unopened).line, /先用 Obsidian 打開這個資料夾一次/);
	assert.equal((await bare.C.install(bare.settings)).state, "unopened");
	assert.equal(await bare.C.status({ vaultPath: path.join(bare.vault, "gone"), app: "obsidian" }), null);
	assert.deepEqual(fs.readdirSync(bare.vault), []);
	assert.deepEqual(plain(env.C.describe(null)), { button: "", line: "" });
});

test("install: the three files, nothing else of Obsidian's; then up to date; a second press writes nothing", async (t) => {
	let env = await setup(t, { libraries: LIBRARIES() });
	let enabled = env.put(".obsidian/community-plugins.json", "[\"other\"]");
	let data = env.put(".obsidian/plugins/zotmax/data.json", "{\"language\":\"en\"}");
	let version = JSON.parse(env.bundle.get("manifest.json")).version;
	assert.deepEqual(plain(await env.C.status(env.settings)), { state: "install", installed: "", version });
	assert.equal(env.C.describe(await env.C.status(env.settings)).button, "安裝 Obsidian 外掛");
	let before = await env.C.install(env.settings);
	assert.equal(before.state, "install");
	assert.deepEqual(env.writes, [
		".obsidian/plugins/zotmax/main.js", ".obsidian/plugins/zotmax/styles.css", ".obsidian/plugins/zotmax/manifest.json", "ZotMax/projects.json",
	]);
	for (let [name, text] of env.bundle) assert.equal(fs.readFileSync(path.join(env.dir, name), "utf8"), text);
	assert.equal(fs.readFileSync(enabled, "utf8"), "[\"other\"]");
	assert.equal(fs.readFileSync(data, "utf8"), "{\"language\":\"en\"}");
	assert.match(env.C.describeDone(before), /^已放進 Obsidian。關掉 Obsidian 再打開，到 設定 → 第三方外掛程式 打開「ZotMax」/);
	let now = await env.C.status(env.settings);
	assert.equal(now.state, "current");
	assert.deepEqual(plain(env.C.describe(now)), { button: "", line: `Obsidian 外掛已是最新版（${version}）` });
	env.writes.length = 0;
	assert.equal((await env.C.install(env.settings)).state, "current");
	assert.deepEqual(env.writes, []);
	assert.deepEqual(env.errors, []);
});

test("an older copy (say, from the class folder) is offered as an update; a newer one is left alone", async (t) => {
	let env = await setup(t, { version: "1.10.0" });
	env.put(".obsidian/plugins/zotmax/main.js", "old");
	env.put(".obsidian/plugins/zotmax/manifest.json", "{\"version\":\"1.4.0\"}");
	let s = await env.C.status(env.settings);
	assert.equal(s.state, "update");
	assert.equal(env.C.describe(s).button, "更新 Obsidian 外掛（1.4.0 → 1.10.0）");
	assert.match(env.C.describeDone(await env.C.install(env.settings)), /^已更新成 1\.10\.0。/);
	assert.notEqual(fs.readFileSync(path.join(env.dir, "main.js"), "utf8"), "old");

	env.put(".obsidian/plugins/zotmax/manifest.json", "{\"version\":\"1.11.0\"}");
	env.put(".obsidian/plugins/zotmax/main.js", "newer");
	s = await env.C.install(env.settings);
	assert.equal(s.state, "newer");
	assert.equal(fs.readFileSync(path.join(env.dir, "main.js"), "utf8"), "newer");
	assert.equal(env.C.describe(s).button, "");
	assert.match(env.C.describe(s).line, /（1\.11\.0）比這台電腦的 ZotMax（1\.10\.0）新。請先更新這台的 ZotMax/);
});

test("a copy cut off half-way: the version is written last, so the button stays; the error is the caller's", async (t) => {
	let env = await setup(t);
	env.fail.add("styles.css");
	await assert.rejects(env.C.install(env.settings), /disk full: styles\.css/);
	assert.equal(fs.existsSync(path.join(env.dir, "manifest.json")), false);
	assert.equal((await env.C.status(env.settings)).state, "install");
	env.fail.clear();
	await env.C.install(env.settings);
	assert.equal((await env.C.status(env.settings)).state, "current");
	// The program is gone (a sync tool, a virus scanner): offered again although the version matches
	fs.rmSync(path.join(env.dir, "main.js"));
	assert.equal((await env.C.status(env.settings)).state, "install");
});

test("projects: every library's collections with their paths; no trash, no 自動分類 tree, no feeds", async (t) => {
	let env = await setup(t, { libraries: LIBRARIES() });
	env.put(".obsidian/plugins/zotmax/manifest.json", "{\"version\":\"1.0.0\"}");
	assert.equal(await env.C.shareProjects(env.settings), true);
	let text = fs.readFileSync(env.projectsFile, "utf8");
	assert.deepEqual(Records.parseProjects(text), [
		{ key: "groups/7/collections/NP1", name: "讀書會", parent: "" },
		{ key: "library/collections/FALL", name: "碩論/跌倒", parent: "library/collections/NP1" },
		{ key: "library/collections/NP1", name: "碩論", parent: "" },
		{ key: "library/collections/RISK", name: "碩論/跌倒/風險 評估", parent: "library/collections/FALL" },
	]);
	// Only keys and names go out of Zotero
	assert.deepEqual([...new Set(JSON.parse(text).projects.flatMap(Object.keys))].sort(), ["key", "name", "parent"]);
});

test("projects.json: only where the plugin is; rewritten only when it changed", async (t) => {
	let libraries = LIBRARIES();
	let env = await setup(t, { libraries });
	assert.equal(await env.C.shareProjects(env.settings), false);
	assert.deepEqual(fs.readdirSync(env.vault), [".obsidian"], "nobody uses it: nothing new in the folder");
	env.put(".obsidian/plugins/zotmax/manifest.json", "{\"version\":\"1.4.0\"}");
	assert.equal(await env.C.shareProjects(env.settings), true, "the plugin is there");
	assert.equal(await env.C.shareProjects(env.settings), false);
	let crlf = fs.readFileSync(env.projectsFile, "utf8").replace(/\n/g, "\r\n");
	fs.writeFileSync(env.projectsFile, crlf);
	assert.equal(await env.C.shareProjects(env.settings), false, "Git's line ends are no change");
	assert.deepEqual(env.writes, ["ZotMax/projects.json"]);
	libraries[0].collections[0].name = "碩士論文";
	assert.equal(await env.C.shareProjects(env.settings), true);
	assert.match(fs.readFileSync(env.projectsFile, "utf8"), /碩士論文\/跌倒/);
	// Damaged: made again. From a later ZotMax: left alone
	fs.writeFileSync(env.projectsFile, "<<<<<<< HEAD");
	assert.equal(await env.C.shareProjects(env.settings), true);
	let later = `{ "version": ${Records.VERSION + 1}, "projects": [] }`;
	fs.writeFileSync(env.projectsFile, later);
	assert.equal(await env.C.shareProjects(env.settings), false);
	assert.equal(fs.readFileSync(env.projectsFile, "utf8"), later);
	assert.deepEqual(env.errors, []);
});

test("shareProjects never throws: a full disk is logged, a missing folder is not made, and the next one works", async (t) => {
	let env = await setup(t, { libraries: LIBRARIES() });
	env.put(".obsidian/plugins/zotmax/manifest.json", "{\"version\":\"1.0.0\"}");
	env.fail.add("projects.json");
	assert.equal(await env.C.shareProjects(env.settings), false);
	assert.equal(env.errors.length, 1);
	env.fail.clear();
	let gone = path.join(env.vault, "usb", "notes");
	assert.equal(await env.C.shareProjects({ vaultPath: gone, app: "obsidian" }), false);
	assert.equal(fs.existsSync(gone), false);
	assert.equal(await env.C.shareProjects(null), false);
	// Two at once: one file, written once
	let both = await Promise.all([env.C.shareProjects(env.settings), env.C.shareProjects(env.settings)]);
	assert.deepEqual(both, [true, false]);
	// The install itself doesn't fail over the list
	env.fail.add("projects.json");
	fs.rmSync(env.projectsFile);
	assert.equal((await env.C.install(env.settings)).state, "install", "a manifest without the program");
	assert.equal((await env.C.status(env.settings)).state, "current");
});
