// The auto-writer in a booted plugin (design 1.1.0 §2): who does the background writes into a notes folder. Two
// "computers" are one temp folder and two profiles (autoWriter.deviceId swapped, or a second boot with its own prefs).
// Loads bootstrap.js into a mocked Zotero. The sync pipeline's gates are in zotero-smoke, the topic bot's in
// topic-bot-smoke, the PubMed watch's in pubmed-watch-smoke.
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
const plain = v => JSON.parse(JSON.stringify(v));

function makeEnv({ prefStore = {}, host = "lab-desktop", isWin = false } = {}) {
	let debug = [];
	let errors = [];
	let notices = [];
	let writes = [];
	let hidden = [];
	let Zotero = {
		Prefs: { get: k => prefStore[k], set: (k, v) => { prefStore[k] = v; }, clear: (k) => { delete prefStore[k]; } },
		MenuManager: { registerMenu: o => o.menuID, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: o => o.paneID, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [],
		getMainWindow: () => ({}),
		Items: { get: () => null, exists: () => false, getAll: async () => [] },
		Libraries: { get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null },
		Collections: { get: ids => (Array.isArray(ids) ? [] : null), getByParent: () => [] },
		Styles: { get: () => null },
		Utilities: { randomString: n => "R".repeat(n) },
		ProgressWindow: class {
			constructor() { this.ItemProgress = class { setText() {} setProgress() {} setError() {} }; }
			changeHeadline(h) { this.h = h; }
			addDescription(t) { notices.push({ headline: this.h, text: t, via: "progress" }); }
			show() {}
			startCloseTimer() {}
		},
		logError: e => errors.push(e),
		debug: m => debug.push(String(m)),
		isWin,
	};
	let IOUtils = {
		exists: async p => fs.existsSync(p),
		readUTF8: async p => fsp.readFile(p, "utf8"),
		writeUTF8: async (p, t, opts) => {
			writes.push({ path: p, opts });
			await fsp.writeFile(p, t, "utf8");
		},
		makeDirectory: async (p, opts = {}) => {
			if (opts.createAncestors === false && !fs.existsSync(path.dirname(p))) throw new Error("no parent: " + p);
			await fsp.mkdir(p, { recursive: true });
		},
		setWindowsAttributes: async (p, attrs) => { hidden.push({ path: p, attrs }); },
		getChildren: async p => (await fsp.readdir(p)).map(name => path.join(p, name)),
		stat: async (p) => {
			let st = await fsp.stat(p);
			return { path: p, type: st.isDirectory() ? "directory" : "regular", size: st.size };
		},
	};
	let PathUtils = { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => (path.dirname(p) === p ? null : path.dirname(p)) };
	let context = vm.createContext({
		Zotero, IOUtils, PathUtils, console, TextDecoder,
		Components: { interfaces: { nsIFile: {}, nsILoginInfo: {} }, Constructor: function () { return function () {}; } },
		DOMParser: new JSDOM("").window.DOMParser,
		setTimeout: (fn, ms, ...args) => {
			let t = setTimeout(fn, ms, ...args);
			if (ms >= 1000 && t.unref) t.unref();
			return t;
		},
		clearTimeout,
		Services: {
			scriptloader: {
				loadSubScript: (url) => {
					let file = url.replace("file://", "");
					vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
				},
			},
			prompt: { confirm: () => true, alert: () => {} },
			dns: { get myHostName() { if (host instanceof Error) throw host; return host; } },
			logins: { searchLoginsAsync: async () => [], addLoginAsync: async l => l, modifyLoginAsync: async () => {}, removeLoginAsync: async () => {} },
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return { context, Zotero, prefStore, debug, errors, notices, writes, hidden };
}

/** One boot = one session of one profile; `prefStore` is the profile (shared by passing the same object). */
async function boot(opts = {}) {
	let env = makeEnv(opts);
	await vm.runInContext(`startup({ id: "zb", version: "0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	let AW = env.context.ZB.autoWriter;
	AW.runtime.now = () => new Date(opts.now || "2026-12-11T02:15:00.000Z");
	return Object.assign(env, { ZB: env.context.ZB, AW });
}

const tmp = prefix => fsp.mkdtemp(path.join(os.tmpdir(), prefix));
const markerOf = vault => path.join(vault, ".zotmax", "auto-writer.json");
const skipped = (env, job) => env.debug.filter(m => m.startsWith(`ZotMax: ${job} skipped:`));
const foreign = (id = "DESKTOP00001", name = "研究室桌機", claimedAt = "2026-09-01T00:00:00.000Z") => ({ deviceId: id, name, claimedAt });

async function writeForeign(env, vault, marker = foreign()) {
	await fsp.mkdir(path.join(vault, ".zotmax"), { recursive: true });
	await fsp.writeFile(markerOf(vault), env.AW.buildMarker(marker));
}

test("SCRIPTS: auto-writer.js loads right after secrets.js; ZB.autoWriter has the §2.3 API", async () => {
	let src = fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8");
	let list = JSON.parse(/const SCRIPTS = (\[[^\]]*\])/.exec(src)[1]);
	assert.equal(list.indexOf("auto-writer.js"), list.indexOf("secrets.js") + 1);
	assert.ok(list.indexOf("auto-writer.js") < list.indexOf("main.js"));
	let env = await boot();
	for (let name of ["parseMarker", "buildMarker", "decide", "mergeGitignore", "deviceId", "deviceName", "hostName", "state", "allow", "claim", "rename",
		"gitRoot", "gitignoreStatus", "writeGitignore"]) {
		assert.equal(typeof env.AW[name], "function", name);
	}
	assert.equal(env.AW.MARKER_DIR, ".zotmax");
	assert.equal(env.AW.MARKER_FILE, "auto-writer.json");
	assert.ok(Array.isArray(env.AW.GITIGNORE_LINES));
	for (let k of ["hostName", "now", "notify", "canNotify", "isWin"]) assert.equal(typeof env.AW.runtime[k], "function", k);
	// Startup creates no device id and no marker
	assert.equal(env.prefStore[P + "autoWriter.deviceId"], undefined);
	assert.deepEqual(env.errors, []);
	await vm.runInContext("shutdown()", env.context);
});

test("no folder set → true; a missing folder → false, nothing is created and it is said once", async () => {
	let env = await boot();
	assert.equal(await env.AW.allow({ vaultPath: "" }, "autoSync"), true);
	assert.equal(await env.AW.allow({}, "autoSync"), true);
	assert.equal(await env.AW.allow(null, "autoSync"), true);
	let gone = path.join(await tmp("zb-aw-"), "not-there");
	assert.equal(await env.AW.allow({ vaultPath: gone }, "autoSync"), false);
	assert.equal(await env.AW.allow({ vaultPath: gone }, "topicBot"), false);
	// Also with 「只由一台電腦自動更新」 switched off
	env.prefStore[P + "autoWriter.enabled"] = false;
	assert.equal(await env.AW.allow({ vaultPath: gone }, "retraction"), false);
	delete env.prefStore[P + "autoWriter.enabled"];
	assert.equal(fs.existsSync(gone), false, "the folder is never created");
	assert.equal((await env.AW.state(gone)).decision, "none");
	assert.equal((await env.AW.state("")).decision, "none");
	assert.deepEqual(env.writes, []);
	assert.deepEqual(plain(env.notices).map(n => ({ headline: n.headline, text: n.text })), [{
		headline: "ZotMax：自動更新暫停",
		text: `找不到筆記資料夾：${gone}。可能搬走、改名，或隨身碟、雲端硬碟還沒接上。接上以後會自己繼續。要換資料夾：設定 → ZotMax → 同步 → 筆記資料夾。`,
	}]);
	assert.deepEqual(env.errors, []);
});

test("no marker: the first background write claims it (file text, hidden on Windows) → mine; nothing is shown", async () => {
	let vault = await tmp("zb-aw-");
	let env = await boot({ isWin: true, host: "LAB-PC" });
	assert.deepEqual(plain(await env.AW.state(vault)), { decision: "none", marker: null, path: markerOf(vault), git: "" });
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), true);
	let id = env.prefStore[P + "autoWriter.deviceId"];
	assert.equal(id, "RRRRRRRRRRRR", "Zotero.Utilities.randomString(12), created on first need");
	assert.equal(fs.readFileSync(markerOf(vault), "utf8"), env.AW.buildMarker({ deviceId: id, name: "LAB-PC", claimedAt: "2026-12-11T02:15:00.000Z" }));
	assert.deepEqual(env.writes.map(w => [w.path, w.opts && w.opts.tmpPath]), [[markerOf(vault), markerOf(vault) + ".tmp"]], "atomic write");
	assert.deepEqual(plain(env.hidden), [{ path: path.join(vault, ".zotmax"), attrs: { hidden: true } }]);
	let s = await env.AW.state(vault);
	assert.equal(s.decision, "mine");
	assert.equal(s.marker.name, "LAB-PC");
	// Mine: no second write, no notice
	assert.equal(await env.AW.allow({ vaultPath: vault }, "retraction"), true);
	assert.equal(env.writes.length, 1);
	assert.deepEqual(env.notices, []);
	assert.deepEqual(env.errors, []);
	// Not Windows: no hidden attribute call
	let mac = await boot();
	let vault2 = await tmp("zb-aw-");
	assert.equal(await mac.AW.allow({ vaultPath: vault2 }, "autoSync"), true);
	assert.deepEqual(mac.hidden, []);
	assert.ok(fs.existsSync(markerOf(vault2)));
});

test("concurrent gates on an unclaimed folder share one read and one claim", async () => {
	let vault = await tmp("zb-aw-");
	let env = await boot();
	let results = await Promise.all(["autoSync", "retraction", "topicBot", "pubmedWatch"].map(job => env.AW.allow({ vaultPath: vault }, job)));
	assert.deepEqual(results, [true, true, true, true]);
	assert.equal(env.writes.length, 1, "one marker write");
});

test("another computer's marker → false; debug once per job and folder; one notice per writer across sessions, again for a new writer", async () => {
	let vault = await tmp("zb-aw-");
	let profile = { [P + "autoWriter.deviceId"]: "LAPTOP000001" };
	let env = await boot({ prefStore: profile });
	await writeForeign(env, vault);
	let before = fs.readFileSync(markerOf(vault), "utf8");
	for (let job of ["autoSync", "autoSync", "retraction", "topicBot", "pubmedWatch", "pubmedWatch"]) {
		assert.equal(await env.AW.allow({ vaultPath: vault }, job), false, job);
	}
	for (let job of ["autoSync", "retraction", "topicBot", "pubmedWatch"]) {
		assert.deepEqual(skipped(env, job), [`ZotMax: ${job} skipped: background writes to the notes folder belong to another computer`], job);
	}
	assert.equal(fs.readFileSync(markerOf(vault), "utf8"), before, "the marker is never touched");
	assert.deepEqual(env.writes, []);
	assert.equal(env.notices.length, 1);
	assert.deepEqual(env.notices[0], {
		headline: "ZotMax：這台電腦不做自動更新",
		text: "筆記資料夾的自動更新（自動同步、撤稿提醒、搜尋機器人和 PubMed 追蹤的定時搜尋）由「研究室桌機」負責；你在這台電腦按的指令照常可用。要改由這台電腦負責：設定 → ZotMax → 同步 → 筆記資料夾。",
		via: "progress",
	});
	assert.equal(profile[P + "autoWriter.notified"], "DESKTOP00001|2026-09-01T00:00:00.000Z");
	let s = await env.AW.state(vault);
	assert.equal(s.decision, "other");
	assert.deepEqual(plain(s.marker), { v: 1, deviceId: "DESKTOP00001", name: "研究室桌機", claimedAt: "2026-09-01T00:00:00.000Z" });

	// Next session of the same profile: skipped (logged again, once), no notice
	let next = await boot({ prefStore: profile });
	assert.equal(await next.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal(skipped(next, "autoSync").length, 1);
	assert.deepEqual(next.notices, []);

	// A third computer takes over: told once more
	await writeForeign(env, vault, foreign("OFFICE000001", "辦公室", "2026-12-01T00:00:00.000Z"));
	assert.equal(await next.AW.allow({ vaultPath: vault }, "retraction"), false);
	assert.equal(next.notices.length, 1);
	assert.match(next.notices[0].text, /由「辦公室」負責/);
	assert.equal(profile[P + "autoWriter.notified"], "OFFICE000001|2026-12-01T00:00:00.000Z");
	assert.deepEqual(next.errors, []);
});

test("unreadable marker (a merge conflict) → false on every computer; notice once per session and folder", async () => {
	let vault = await tmp("zb-aw-");
	let profile = { [P + "autoWriter.deviceId"]: "LAPTOP000001" };
	let env = await boot({ prefStore: profile });
	await fsp.mkdir(path.join(vault, ".zotmax"));
	let conflict = "<<<<<<< HEAD\n" + env.AW.buildMarker(foreign()) + "=======\n" + env.AW.buildMarker(foreign("LAPTOP000001", "筆電")) + ">>>>>>> origin/main\n";
	fs.writeFileSync(markerOf(vault), conflict);
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal(await env.AW.allow({ vaultPath: vault }, "topicBot"), false);
	assert.equal(env.notices.length, 1);
	assert.equal(env.notices[0].headline, "ZotMax：自動更新暫停");
	assert.equal(env.notices[0].text, "筆記資料夾裡的 .zotmax/auto-writer.json 讀不懂（多半是兩台電腦同時寫入造成的同步衝突），所以先不做自動更新。到 設定 → ZotMax → 同步 → 筆記資料夾 按「改由這台電腦負責」就會修好。");
	assert.deepEqual(skipped(env, "autoSync"), ["ZotMax: autoSync skipped: the notes folder's .zotmax/auto-writer.json is unreadable"]);
	assert.equal(fs.readFileSync(markerOf(vault), "utf8"), conflict, "left for the user to fix");
	assert.equal((await env.AW.state(vault)).decision, "unreadable");
	// The other computer (and this one's next session) pauses too and is told again
	let other = await boot({ prefStore: { [P + "autoWriter.deviceId"]: "DESKTOP00001" } });
	assert.equal(await other.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal(other.notices.length, 1);
	let next = await boot({ prefStore: profile });
	assert.equal(await next.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal(next.notices.length, 1);
});

test("claim: without force only an unclaimed folder; with force over another's or an unreadable marker → mine", async () => {
	let vault = await tmp("zb-aw-");
	let profile = { [P + "autoWriter.deviceId"]: "LAPTOP000001", [P + "autoWriter.deviceName"]: " 筆電 " };
	let env = await boot({ prefStore: profile, now: "2026-12-12T03:00:00.000Z" });
	await writeForeign(env, vault);
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal((await env.AW.claim(vault)).decision, "other", "never taken over without force");
	let s = await env.AW.claim(vault, { force: true });
	assert.equal(s.decision, "mine");
	assert.deepEqual(plain(s.marker), { v: 1, deviceId: "LAPTOP000001", name: "筆電", claimedAt: "2026-12-12T03:00:00.000Z" });
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), true);
	// The other computer now reads "other" and is told once
	let desk = await boot({ prefStore: { [P + "autoWriter.deviceId"]: "DESKTOP00001" } });
	assert.equal(await desk.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.match(desk.notices[0].text, /由「筆電」負責/);
	// Over an unreadable marker
	fs.writeFileSync(markerOf(vault), "{ broken");
	assert.equal((await desk.AW.claim(vault)).decision, "unreadable");
	assert.equal((await desk.AW.claim(vault, { force: true })).decision, "mine");
	assert.equal(await desk.AW.allow({ vaultPath: vault }, "autoSync"), true);
	// Already mine: force writes nothing
	let n = desk.writes.length;
	assert.equal((await desk.AW.claim(vault, { force: true })).decision, "mine");
	assert.equal(desk.writes.length, n);
	// No folder: rejects
	await assert.rejects(env.AW.claim(""));
	await assert.rejects(env.AW.claim(path.join(vault, "nope")));
});

test("rename: the writer's new name, same claimedAt; not the writer: nothing written", async () => {
	let vault = await tmp("zb-aw-");
	let profile = {};
	let env = await boot({ prefStore: profile, host: "lab-desktop" });
	await env.AW.claim(vault);
	assert.equal((await env.AW.state(vault)).marker.name, "lab-desktop");
	let n = env.writes.length;
	assert.equal((await env.AW.rename(vault)).marker.name, "lab-desktop");
	assert.equal(env.writes.length, n, "unchanged name: no write");
	profile[P + "autoWriter.deviceName"] = "研究室桌機";
	env.AW.runtime.now = () => new Date("2027-01-01T00:00:00.000Z");
	let s = await env.AW.rename(vault);
	assert.deepEqual(plain(s.marker), { v: 1, deviceId: profile[P + "autoWriter.deviceId"], name: "研究室桌機", claimedAt: "2026-12-11T02:15:00.000Z" });
	// Another computer's rename leaves the marker alone
	let other = await boot({ prefStore: { [P + "autoWriter.deviceName"]: "筆電" } });
	let before = fs.readFileSync(markerOf(vault), "utf8");
	assert.equal((await other.AW.rename(vault)).decision, "other");
	assert.equal(fs.readFileSync(markerOf(vault), "utf8"), before);
});

test("deviceName: the pref, else the host name, else the platform", async () => {
	let env = await boot({ host: "" });
	assert.equal(env.AW.hostName(), "");
	assert.equal(env.AW.deviceName(), "Linux 電腦");
	env.AW.runtime.isMac = () => true;
	assert.equal(env.AW.deviceName(), "Mac");
	env.AW.runtime.isWin = () => true;
	assert.equal(env.AW.deviceName(), "Windows 電腦");
	let broken = await boot({ host: new Error("no dns") });
	assert.equal(broken.AW.hostName(), "", "an error reads as no host name");
	let named = await boot({ host: "lab", prefStore: { [P + "autoWriter.deviceName"]: "  " } });
	assert.equal(named.AW.deviceName(), "lab");
	named.prefStore[P + "autoWriter.deviceName"] = "研究室桌機";
	assert.equal(named.AW.deviceName(), "研究室桌機");
	// The id is created once and kept
	let id = named.AW.deviceId();
	assert.equal(named.AW.deviceId(), id);
	assert.equal(id.length, 12);
});

test("autoWriter.enabled false: no gate, no marker, state off", async () => {
	let vault = await tmp("zb-aw-");
	let env = await boot({ prefStore: { [P + "autoWriter.enabled"]: false } });
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), true);
	assert.equal(fs.existsSync(path.join(vault, ".zotmax")), false);
	await writeForeign(env, vault);
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), true, "even with another computer's marker");
	assert.equal((await env.AW.state(vault)).decision, "off");
	assert.deepEqual(env.notices, []);
	assert.equal(env.prefStore[P + "autoWriter.deviceId"], undefined);
});

test("gitRoot: the folder itself, a `.git` file (worktree), a parent; none → empty; state carries it", async () => {
	let base = await tmp("zb-aw-");
	let vault = path.join(base, "repo", "notes", "vault");
	await fsp.mkdir(vault, { recursive: true });
	let env = await boot();
	assert.equal(await env.AW.gitRoot(vault), "");
	assert.equal(await env.AW.gitRoot(""), "");
	await fsp.mkdir(path.join(base, "repo", ".git"));
	assert.equal(await env.AW.gitRoot(vault), path.join(base, "repo"), "two levels up");
	assert.equal((await env.AW.state(vault)).git, path.join(base, "repo"));
	fs.writeFileSync(path.join(vault, ".git"), "gitdir: ../../.git/worktrees/vault\n");
	assert.equal(await env.AW.gitRoot(vault), vault, "the nearest; a file counts");
	// More than 8 parents up: not found
	let deep = path.join(base, "repo", ...Array.from({ length: 9 }, (_, i) => `d${i}`));
	await fsp.mkdir(deep, { recursive: true });
	assert.equal(await env.AW.gitRoot(deep), "");
	assert.equal(await env.AW.gitRoot(path.join(base, "repo", "d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7")), path.join(base, "repo"));
});

test("writeGitignore and gitignoreStatus: created, appended (the user's lines kept), complete", async () => {
	let vault = await tmp("zb-aw-");
	let env = await boot();
	let file = path.join(vault, ".gitignore");
	let st = plain(await env.AW.gitignoreStatus(vault));
	assert.deepEqual(st, { exists: false, complete: false, missing: plain(env.AW.GITIGNORE_RULES) });
	assert.deepEqual(plain(await env.AW.writeGitignore(vault)), { status: "created", added: env.AW.GITIGNORE_RULES.length });
	assert.equal(fs.readFileSync(file, "utf8"), env.AW.GITIGNORE_LINES.join("\n") + "\n");
	assert.deepEqual(plain(await env.AW.gitignoreStatus(vault)), { exists: true, complete: true, missing: [] });
	assert.deepEqual(plain(await env.AW.writeGitignore(vault)), { status: "complete", added: 0 });
	// A user's own file missing two lines
	let mine = env.AW.GITIGNORE_LINES.filter(l => l !== "*.pdf" && l !== "Thumbs.db").join("\n") + "\nnode_modules/\n";
	fs.writeFileSync(file, mine);
	assert.deepEqual(plain(await env.AW.gitignoreStatus(vault)), { exists: true, complete: false, missing: ["Thumbs.db", "*.pdf"] });
	assert.deepEqual(plain(await env.AW.writeGitignore(vault)), { status: "appended", added: 2 });
	let text = fs.readFileSync(file, "utf8");
	assert.ok(text.startsWith(mine));
	assert.ok(text.endsWith("\n# 系統和暫存檔\nThumbs.db\n# PDF 留在 Zotero：GitHub 不收超過 100 MB 的檔案\n*.pdf\n"));
	assert.deepEqual(plain(await env.AW.writeGitignore(vault)), { status: "complete", added: 0 });
	// The .gitignore never touches the marker (writeGitignore claims nothing by itself)
	assert.equal(fs.existsSync(markerOf(vault)), false);
	await assert.rejects(env.AW.writeGitignore(""));
});

test("a notice nobody can see (no Zotero window, or it is minimized) is kept for a later skip, not marked as told", async () => {
	let vault = await tmp("zb-aw-");
	let profile = { [P + "autoWriter.deviceId"]: "LAPTOP000001" };
	let env = await boot({ prefStore: profile });
	await writeForeign(env, vault);
	// macOS: Zotero running with every window closed (the hourly topic-bot tick)
	env.Zotero.getMainWindow = () => null;
	assert.equal(await env.AW.allow({ vaultPath: vault }, "topicBot"), false);
	assert.deepEqual(env.notices, []);
	assert.equal(profile[P + "autoWriter.notified"], undefined, "not marked as told");
	// Minimized: Zotero's progress window shows nothing either
	env.Zotero.getMainWindow = () => ({ STATE_MINIMIZED: 2, windowState: 2 });
	assert.equal(await env.AW.allow({ vaultPath: vault }, "topicBot"), false);
	assert.deepEqual(env.notices, []);
	// A window again: told once
	env.Zotero.getMainWindow = () => ({ STATE_MINIMIZED: 2, windowState: 1 });
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal(env.notices.length, 1);
	assert.match(env.notices[0].text, /由「研究室桌機」負責/);
	assert.equal(profile[P + "autoWriter.notified"], "DESKTOP00001|2026-09-01T00:00:00.000Z");
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal(env.notices.length, 1);
	// The unreadable notice (once per session) waits for a window the same way
	fs.writeFileSync(markerOf(vault), "<<<<<<< HEAD\n{\n=======\n}\n>>>>>>> origin/main\n");
	env.Zotero.getMainWindow = () => null;
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal(env.notices.length, 1);
	env.Zotero.getMainWindow = () => ({});
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal(env.notices.length, 2);
	assert.equal(env.notices[1].headline, "ZotMax：自動更新暫停");
	assert.deepEqual(env.errors, []);
});

test("a writer this computer was told about comes back after this computer had taken over (a Git revert, a conflict resolved to the old marker): told again", async () => {
	let vault = await tmp("zb-aw-");
	let profile = { [P + "autoWriter.deviceId"]: "LAPTOP000001" };
	let env = await boot({ prefStore: profile });
	await writeForeign(env, vault);
	let desktop = fs.readFileSync(markerOf(vault), "utf8");
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal(env.notices.length, 1);
	// 改由這台電腦負責, then the desktop's old marker comes back with the next pull
	assert.equal((await env.AW.claim(vault, { force: true })).decision, "mine");
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), true);
	fs.writeFileSync(markerOf(vault), desktop);
	assert.equal(await env.AW.allow({ vaultPath: vault }, "autoSync"), false);
	assert.equal(env.notices.length, 2, "background writes stopped here again: the user is told");
	assert.match(env.notices[1].text, /由「研究室桌機」負責/);
	// Once
	assert.equal(await env.AW.allow({ vaultPath: vault }, "retraction"), false);
	assert.equal(env.notices.length, 2);
	assert.deepEqual(env.errors, []);
});

test("a folder that isn't there: writeGitignore rejects and creates nothing; gitRoot and state().git ignore a parent's .git", async () => {
	let repo = await tmp("zb-aw-");
	await fsp.mkdir(path.join(repo, ".git"));
	let gone = path.join(repo, "notes", "vault");
	let env = await boot();
	await assert.rejects(env.AW.writeGitignore(gone), /找不到筆記資料夾/);
	assert.equal(fs.existsSync(path.join(repo, "notes")), false, "nothing created");
	assert.deepEqual(env.writes, []);
	assert.equal(await env.AW.gitRoot(gone), "");
	let s = await env.AW.state(gone);
	assert.equal(s.git, "");
	assert.equal(s.decision, "none");
	// Once the folder is there, the parent's repository counts
	await fsp.mkdir(gone, { recursive: true });
	assert.equal(await env.AW.gitRoot(gone), repo);
	assert.equal((await env.AW.writeGitignore(gone)).status, "created");
	assert.deepEqual(env.errors, []);
});
