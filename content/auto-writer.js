/*
 * ZotMax — the auto-writer: which computer does the background writes into a notes folder (design 1.1.0 §2).
 *
 * Two computers can share one notes folder (an Obsidian vault or a plain folder synced with Git, Dropbox, OneDrive…).
 * Writes nobody clicked for (auto-sync, the retraction sweep, the topic bots' and PubMed watches' scheduled runs) would
 * then happen on both and fight over the same files, so exactly one computer per folder does them: the one named in
 * the marker <vaultPath>/.zotmax/auto-writer.json ({ deviceId, name, claimedAt }), which travels with the folder.
 * No marker: the first background write claims it (a single-computer user notices nothing but a hidden folder).
 * A marker naming another device: background writes into the folder are skipped (one notice per new writer).
 * A marker that can't be read (a sync conflict): nobody writes in the background until 「改由這台電腦負責」.
 * Every command the user runs keeps working on every computer; Notion writes are never gated.
 * Also the .gitignore that 設定 → 同步 → 筆記資料夾 →「建立 .gitignore」 creates or completes (§4.3).
 *
 *   extensions.zotero-bridge.autoWriter.enabled      hidden escape hatch: false = no gate, no marker (default true)
 *   extensions.zotero-bridge.autoWriter.deviceId     this profile's id, created on first need
 *   extensions.zotero-bridge.autoWriter.deviceName   the name shown to the other computer ("" = the host name)
 *   extensions.zotero-bridge.autoWriter.notified     "<deviceId>|<claimedAt>" of the writer the one-time notice was shown for
 *
 * The helpers at the top are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).autoWriter = factory(root);
	}
})(this, function (scope) {
	const PREF = "extensions.zotero-bridge.";
	const MARKER_DIR = ".zotmax";
	const MARKER_FILE = "auto-writer.json";
	const ABOUT = "ZotMax：哪台電腦負責自動更新這個筆記資料夾（自動同步、撤稿提醒、定時搜尋）。要換電腦：Zotero 設定 → ZotMax → 同步 → 筆記資料夾 →「改由這台電腦負責」。";
	// gitRoot looks at the folder itself and up to this many parents
	const GIT_PARENTS = 8;
	const JOBS = ["autoSync", "retraction", "topicBot", "pubmedWatch"];

	// ---------- .gitignore (§4.3) ----------

	const GITIGNORE_HEADER = "# ZotMax：用 GitHub 同步筆記（Zotero 設定 → ZotMax → 同步 → 筆記資料夾 →「建立 .gitignore」）";
	// The `!` group last, so it wins over a user's `.*` or `.zotmax/` above it
	const GITIGNORE_GROUPS = [
		{ comment: "# 每台電腦自己的 Obsidian 視窗配置", rules: [".obsidian/workspace.json", ".obsidian/workspace-mobile.json"] },
		{ comment: "# Obsidian 的垃圾桶", rules: [".trash/"] },
		{ comment: "# 系統和暫存檔", rules: [".DS_Store", "Thumbs.db", "desktop.ini", "*.tmp"] },
		{ comment: "# PDF 留在 Zotero：GitHub 不收超過 100 MB 的檔案", rules: ["*.pdf"] },
		{ comment: "# 這兩個一定要同步：哪台電腦負責自動更新、ZotMax 產生的 citation key", rules: ["!.zotmax/", "!.zotero-bridge-citekeys.json"] },
	];
	/** The whole block a new .gitignore gets, line by line (comments included). */
	const GITIGNORE_LINES = [GITIGNORE_HEADER, ...GITIGNORE_GROUPS.flatMap(g => [g.comment, ...g.rules])];
	/** Only the rule lines (what mergeGitignore checks for). */
	const GITIGNORE_RULES = GITIGNORE_GROUPS.flatMap(g => g.rules);

	/**
	 * A .gitignore's text (null/"" = none) → { text, added: [rule lines], complete }. None: the whole block (LF, trailing
	 * newline). Otherwise the missing rule lines (compared trimmed; comments ignored) are appended after one blank line,
	 * under the header comment and the comment line of each group they belong to; nothing is reordered or removed, the
	 * file's line ending (CRLF or LF) is kept. complete: no rule line was missing (text is then `existing` unchanged).
	 */
	function mergeGitignore(existing) {
		if (existing === null || existing === undefined || !String(existing).trim()) {
			return { text: GITIGNORE_LINES.join("\n") + "\n", added: GITIGNORE_RULES.slice(), complete: false };
		}
		existing = String(existing);
		let have = new Set(existing.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#")));
		let added = GITIGNORE_RULES.filter(r => !have.has(r));
		if (!added.length) return { text: existing, added: [], complete: true };
		let eol = /\r\n/.test(existing) ? "\r\n" : "\n";
		let lines = [GITIGNORE_HEADER];
		for (let g of GITIGNORE_GROUPS) {
			let missing = g.rules.filter(r => added.includes(r));
			if (missing.length) lines.push(g.comment, ...missing);
		}
		let text = existing;
		if (!/\r?\n$/.test(text)) text += eol;
		// One blank line before the block (none added when the file already ends with one)
		if (!/(\r?\n)\s*\r?\n$/.test(text) && !/^\s*\r?\n$/.test(text)) text += eol;
		text += lines.join(eol) + eol;
		return { text, added, complete: false };
	}

	// ---------- marker (§2.1) ----------

	/**
	 * The marker's text → null when there is none (null, "", whitespace), { invalid: true } when it can't be read (bad JSON,
	 * not an object, v < 1, no deviceId: a merge conflict looks like this), else { v, deviceId, name, claimedAt }.
	 */
	function parseMarker(text) {
		if (text === null || text === undefined) return null;
		let s = String(text).replace(/^﻿/, "");
		if (!s.trim()) return null;
		let obj;
		try {
			obj = JSON.parse(s);
		}
		catch (e) {
			return { invalid: true };
		}
		if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { invalid: true };
		let v = Number(obj.v);
		if (!Number.isFinite(v) || v < 1) return { invalid: true };
		let deviceId = typeof obj.deviceId === "string" || typeof obj.deviceId === "number" ? String(obj.deviceId).trim() : "";
		if (!deviceId) return { invalid: true };
		return {
			v,
			deviceId,
			name: typeof obj.name === "string" ? obj.name.trim() : "",
			claimedAt: typeof obj.claimedAt === "string" ? obj.claimedAt.trim() : "",
		};
	}

	/** The marker file's text: UTF-8 JSON, tab-indented, trailing newline. */
	function buildMarker({ deviceId, name, claimedAt } = {}) {
		return JSON.stringify({
			about: ABOUT,
			v: 1,
			deviceId: String(deviceId || ""),
			name: String(name || ""),
			claimedAt: String(claimedAt || ""),
		}, null, "\t") + "\n";
	}

	/** parseMarker's result and this profile's device id → "claim" (no marker) | "unreadable" | "mine" | "other". */
	function decide(marker, myId) {
		if (!marker) return "claim";
		if (marker.invalid) return "unreadable";
		return myId && marker.deviceId === String(myId) ? "mine" : "other";
	}

	// ---------- Zotero ----------

	// Test hooks: the host name, the clock, the notice (main.notify), whether a notice can be seen now, the platform
	let runtime = {
		hostName: () => scope.Services.dns.myHostName,
		now: () => new Date(),
		notify: (headline, text) => scope.ZB.main.notify(headline, text),
		// Zotero's progress window shows nothing without a main window or while it is minimized (on macOS Zotero keeps
		// running with every window closed; the topic bots tick hourly): a notice is kept for a later skip then
		canNotify: () => {
			if (typeof Zotero === "undefined" || typeof Zotero.getMainWindow !== "function") return true;
			let win = Zotero.getMainWindow();
			if (!win) return false;
			return !(win.STATE_MINIMIZED !== undefined && win.windowState === win.STATE_MINIMIZED);
		},
		isWin: () => !!(typeof Zotero !== "undefined" && Zotero.isWin),
		isMac: () => !!(typeof Zotero !== "undefined" && Zotero.isMac),
	};

	function pref(key) {
		return Zotero.Prefs.get(PREF + key, true);
	}

	function setPref(key, value) {
		Zotero.Prefs.set(PREF + key, value, true);
	}

	function enabled() {
		return pref("autoWriter.enabled") !== false;
	}

	function randomID(len) {
		try {
			if (Zotero.Utilities && typeof Zotero.Utilities.randomString === "function") {
				let s = String(Zotero.Utilities.randomString(len) || "");
				if (s.length >= len) return s;
			}
		}
		catch (e) {}
		const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
		let out = "";
		for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
		return out;
	}

	/** This profile's device id (pref autoWriter.deviceId), created once. */
	function deviceId() {
		let id = String(pref("autoWriter.deviceId") || "").trim();
		if (!id) {
			id = randomID(12);
			setPref("autoWriter.deviceId", id);
		}
		return id;
	}

	/** The computer's host name, "" when it can't be read. */
	function hostName() {
		try {
			return String(runtime.hostName() || "").trim();
		}
		catch (e) {
			return "";
		}
	}

	/** The name the other computer sees: the pref, else the host name, else 「Windows 電腦」/「Mac」/「Linux 電腦」. */
	function deviceName() {
		let name = String(pref("autoWriter.deviceName") || "").trim();
		if (name) return name;
		name = hostName();
		if (name) return name;
		try {
			if (runtime.isWin()) return "Windows 電腦";
			if (runtime.isMac()) return "Mac";
		}
		catch (e) {}
		return "Linux 電腦";
	}

	function markerPath(vaultPath) {
		return PathUtils.join(vaultPath, MARKER_DIR, MARKER_FILE);
	}

	async function exists(path) {
		try {
			return !!(await IOUtils.exists(path));
		}
		catch (e) {
			return false;
		}
	}

	/** The marker of a folder: parseMarker's result; a file that can't be read counts as unreadable. */
	async function readMarker(vaultPath) {
		let path = markerPath(vaultPath);
		if (!(await exists(path))) return null;
		try {
			return parseMarker(await IOUtils.readUTF8(path));
		}
		catch (e) {
			Zotero.debug(`ZotMax: could not read ${MARKER_DIR}/${MARKER_FILE}: ${e}`);
			return { invalid: true };
		}
	}

	/**
	 * The nearest of vaultPath and up to 8 parents holding `.git` (a folder, or a file in a worktree); "" when none, and
	 * when the folder itself is missing (a parent's repository says nothing about a folder that isn't there).
	 */
	async function gitRoot(vaultPath) {
		let dir = String(vaultPath || "").trim();
		if (!dir) return "";
		try {
			if (!(await exists(dir))) return "";
			for (let i = 0; i <= GIT_PARENTS && dir; i++) {
				if (await exists(PathUtils.join(dir, ".git"))) return dir;
				let parent = PathUtils.parent(dir);
				if (!parent || parent === dir) break;
				dir = parent;
			}
		}
		catch (e) {
			Zotero.debug(`ZotMax: gitRoot: ${e}`);
		}
		return "";
	}

	/**
	 * Who does the background writes into the folder: { decision, marker, path, git }. decision: "off" (autoWriter.enabled
	 * false), "none" (no marker yet, no folder set or the folder is missing), "mine", "other", "unreadable"; marker:
	 * parseMarker's result (null when none); path: the marker's path; git: gitRoot(). Never throws.
	 */
	async function state(vaultPath) {
		vaultPath = String(vaultPath || "").trim();
		let out = { decision: "none", marker: null, path: "", git: "" };
		if (!vaultPath) {
			if (!enabled()) out.decision = "off";
			return out;
		}
		try {
			out.path = markerPath(vaultPath);
			out.git = await gitRoot(vaultPath);
			if (!enabled()) {
				out.decision = "off";
				return out;
			}
			if (!(await exists(vaultPath))) return out;
			out.marker = await readMarker(vaultPath);
			let d = decide(out.marker, String(pref("autoWriter.deviceId") || "").trim());
			out.decision = d === "claim" ? "none" : d;
		}
		catch (e) {
			Zotero.debug(`ZotMax: auto-writer state: ${e}`);
		}
		return out;
	}

	// Session memory: what was already logged or shown (keyed by vaultPath)
	let logged = new Set();
	let unreadableShown = new Set();
	// One marker read (and claim) at a time per folder; concurrent gates share it
	let inflight = new Map();

	function forget(vaultPath) {
		for (let k of [...logged]) {
			if (k.endsWith("\u0000" + vaultPath)) logged.delete(k);
		}
		unreadableShown.delete(vaultPath);
	}

	async function writeMarker(vaultPath, marker) {
		let dir = PathUtils.join(vaultPath, MARKER_DIR);
		await IOUtils.makeDirectory(dir, { createAncestors: false, ignoreExisting: true });
		if (runtime.isWin()) {
			try {
				await IOUtils.setWindowsAttributes(dir, { hidden: true });
			}
			catch (e) {
				Zotero.debug(`ZotMax: could not hide ${MARKER_DIR}: ${e}`);
			}
		}
		let path = markerPath(vaultPath);
		await IOUtils.writeUTF8(path, buildMarker(marker), { tmpPath: path + ".tmp" });
	}

	/**
	 * This computer takes the background writes of the folder: writes the marker for this device. Without force only
	 * when there is no marker yet (another computer's or an unreadable one is left alone); with force over those too
	 * (「改由這台電腦負責」). Already this computer's: nothing is written. Resolves to state(); a missing folder or a
	 * failed write rejects.
	 */
	async function claim(vaultPath, opts = {}) {
		vaultPath = String(vaultPath || "").trim();
		if (!vaultPath) throw new Error("還沒有設定筆記資料夾");
		if (!(await exists(vaultPath))) throw new Error("找不到筆記資料夾");
		let id = deviceId();
		let d = decide(await readMarker(vaultPath), id);
		if (d === "claim" || (opts.force && d !== "mine")) {
			await writeMarker(vaultPath, { deviceId: id, name: deviceName(), claimedAt: runtime.now().toISOString() });
			forget(vaultPath);
			// This computer is the writer now: a later writer is news again, even one it was told about before (a Git
			// revert or a conflict resolved to the older marker brings that marker back)
			setPref("autoWriter.notified", "");
			Zotero.debug(`ZotMax: this computer now does the background writes to the notes folder${d === "claim" ? "" : ` (was: ${d})`}`);
		}
		return state(vaultPath);
	}

	/** When this computer is the writer and its name changed: the marker rewritten with the same claimedAt. → state(). */
	async function rename(vaultPath) {
		vaultPath = String(vaultPath || "").trim();
		let s = await state(vaultPath);
		if (s.decision !== "mine" || !s.marker) return s;
		let name = deviceName();
		if (s.marker.name === name) return s;
		await writeMarker(vaultPath, { deviceId: s.marker.deviceId, name, claimedAt: s.marker.claimedAt });
		return state(vaultPath);
	}

	/** The marker read (and claimed when there is none) once for all gates waiting on this folder → { decision, marker }. */
	function resolve(vaultPath) {
		let p = inflight.get(vaultPath);
		if (p) return p;
		p = (async () => {
			let marker = await readMarker(vaultPath);
			let decision = decide(marker, String(pref("autoWriter.deviceId") || "").trim());
			if (decision === "claim") {
				try {
					let s = await claim(vaultPath);
					// Another computer's marker arrived in between: that one decides
					decision = s.decision === "none" ? "mine" : s.decision;
					marker = s.marker;
				}
				catch (e) {
					Zotero.logError(e);
					decision = "mine";
				}
			}
			return { decision, marker };
		})().finally(() => inflight.delete(vaultPath));
		inflight.set(vaultPath, p);
		return p;
	}

	function canNotify() {
		try {
			return runtime.canNotify() !== false;
		}
		catch (e) {
			return true;
		}
	}

	function noticeOther(marker) {
		let key = `${marker.deviceId}|${marker.claimedAt}`;
		if (String(pref("autoWriter.notified") || "") === key) return;
		// Not seen now (no window): not marked as told, so the next skip shows it
		if (!canNotify()) return;
		setPref("autoWriter.notified", key);
		runtime.notify("ZotMax：這台電腦不做自動更新",
			`筆記資料夾的自動更新（自動同步、撤稿提醒、搜尋機器人和 PubMed 追蹤的定時搜尋）由「${marker.name || "另一台電腦"}」負責；你在這台電腦按的指令照常可用。`
			+ "要改由這台電腦負責：設定 → ZotMax → 同步 → 筆記資料夾。");
	}

	function noticeUnreadable(vaultPath) {
		if (unreadableShown.has(vaultPath) || !canNotify()) return;
		unreadableShown.add(vaultPath);
		runtime.notify("ZotMax：自動更新暫停",
			"筆記資料夾裡的 .zotmax/auto-writer.json 讀不懂（多半是兩台電腦同時寫入造成的同步衝突），所以先不做自動更新。"
			+ "到 設定 → ZotMax → 同步 → 筆記資料夾 按「改由這台電腦負責」就會修好。");
	}

	let missingShown = false;

	/** The notes folder is set but gone: said once per session, however many background jobs meet it. */
	function noticeMissing(vaultPath) {
		if (missingShown || !canNotify()) return;
		missingShown = true;
		runtime.notify("ZotMax：自動更新暫停",
			scope.ZB.main.folderMissingText(vaultPath) + "接上以後會自己繼續。要換資料夾：設定 → ZotMax → 同步 → 筆記資料夾。");
	}

	/**
	 * The gate (§2.4): may this background job write into settings.vaultPath? true when no folder is set, the escape hatch
	 * is off, the marker is this computer's, or there is none (then it is claimed; a failed claim still lets the job
	 * write). false for another computer's or an unreadable marker: logged once per job and folder per session, and the
	 * notice of §2.5. false, too, while the folder is gone (moved, a drive not connected): a job would create it again and
	 * start from nothing. job: "autoSync" | "retraction" | "topicBot" |
	 * "pubmedWatch" (logging only). Never throws.
	 */
	async function allow(settings, job) {
		try {
			let vaultPath = String((settings && settings.vaultPath) || "").trim();
			if (!vaultPath) return true;
			if (!(await exists(vaultPath))) {
				noticeMissing(vaultPath);
				return false;
			}
			if (!enabled()) return true;
			let { decision, marker } = await resolve(vaultPath);
			if (decision === "mine") return true;
			job = JOBS.includes(job) ? job : String(job || "background");
			let key = job + "\u0000" + vaultPath;
			if (!logged.has(key)) {
				logged.add(key);
				Zotero.debug(decision === "other"
					? `ZotMax: ${job} skipped: background writes to the notes folder belong to another computer`
					: `ZotMax: ${job} skipped: the notes folder's ${MARKER_DIR}/${MARKER_FILE} is unreadable`);
			}
			try {
				if (decision === "other") noticeOther(marker);
				else noticeUnreadable(vaultPath);
			}
			catch (e) {
				Zotero.logError(e);
			}
			return false;
		}
		catch (e) {
			Zotero.logError(e);
			return true;
		}
	}

	// ---------- .gitignore on disk ----------

	/** <vaultPath>/.gitignore → { exists, complete, missing: [rule lines] }. */
	async function gitignoreStatus(vaultPath) {
		let path = PathUtils.join(String(vaultPath || "").trim(), ".gitignore");
		let has = await exists(path);
		let m = mergeGitignore(has ? await IOUtils.readUTF8(path) : null);
		return { exists: has, complete: m.complete, missing: m.added };
	}

	/** Create <vaultPath>/.gitignore or append what it lacks → { status: "created"|"appended"|"complete", added: n }. Rejects on a missing folder or a failed write. */
	async function writeGitignore(vaultPath) {
		vaultPath = String(vaultPath || "").trim();
		if (!vaultPath) throw new Error("還沒有設定筆記資料夾");
		// Never into a folder that isn't there (nothing is created)
		if (!(await exists(vaultPath))) throw new Error("找不到筆記資料夾");
		let path = PathUtils.join(vaultPath, ".gitignore");
		let has = await exists(path);
		let existing = has ? await IOUtils.readUTF8(path) : null;
		let m = mergeGitignore(existing);
		if (m.complete) return { status: "complete", added: 0 };
		await IOUtils.writeUTF8(path, m.text, { tmpPath: path + ".tmp" });
		return { status: existing !== null && String(existing).trim() ? "appended" : "created", added: m.added.length };
	}

	return {
		MARKER_DIR, MARKER_FILE, GITIGNORE_LINES, GITIGNORE_RULES, ABOUT,
		// pure
		parseMarker, buildMarker, decide, mergeGitignore,
		// Zotero
		runtime, deviceId, deviceName, hostName, state, allow, noticeMissing, claim, rename, gitRoot, gitignoreStatus, writeGitignore,
	};
});
