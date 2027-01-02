/*
 * ZotMax — the ZotMax plugin for Obsidian, seen from Zotero (design 1.4.0 §B).
 *
 * The plugin's three files travel in the .xpi (content/companion/, made by scripts/build.mjs from obsidian/ and
 * records.js) and go into <vault>/.obsidian/plugins/zotmax/ only when the user presses 「安裝 Obsidian 外掛」 in
 * 設定 → 同步 → 筆記資料夾. An outdated copy is offered as an update, never replaced on its own (it is a program, not
 * a style), and never downgraded: a vault can be shared with a computer that has a newer ZotMax. A first install also
 * adds "zotmax" to Obsidian's list of enabled plugins (community-plugins.json), so that nobody has to look for the
 * switch; Obsidian still asks whether the folder is trusted before it runs any plugin. An update or a repair leaves the
 * list alone: a plugin the student turned off stays off. The plugin's own data.json is never written.
 *
 * ZotMax/projects.json lists the Zotero collections for the plugin, ZotMax/references.json what the citations of a draft
 * need (records.js). They are written only where the plugin is, and only when they changed.
 *
 * The helpers at the top are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(globalThis, require("./records.js"));
	}
	else {
		(root.ZB = root.ZB || {}).companion = factory(root, root.ZB.records);
	}
})(this, function (scope, records) {
	const PLUGIN_ID = "zotmax";
	const CONFIG = ".obsidian";
	const ENABLED = "community-plugins.json";
	// manifest.json last: it has the version, so a copy cut off half-way still reads as the old one
	const FILES = ["main.js", "styles.css", "manifest.json"];
	const MAX_DEPTH = 30;
	let rootURI = "";
	let chrome = false;

	// ---------- pure ----------

	/** "1.4.0" < "1.10.0": negative, 0 or positive. */
	function compareVersions(a, b) {
		let parts = v => String(v || "").split(".").map(n => parseInt(n, 10) || 0);
		let [x, y] = [parts(a), parts(b)];
		for (let i = 0; i < Math.max(x.length, y.length); i++) {
			let d = (x[i] || 0) - (y[i] || 0);
			if (d) return d;
		}
		return 0;
	}

	/** The version in a manifest.json, or "" when it isn't a readable manifest. */
	function versionOf(text) {
		try {
			let v = JSON.parse(String(text || "").replace(/^\ufeff/, "")).version;
			return typeof v === "string" && /^\d+(\.\d+)*/.test(v) ? v : "";
		}
		catch (e) {
			return "";
		}
	}

	/**
	 * Obsidian's list of enabled plugins with this one added: the new text, "" when it is in there already, or null
	 * when the list can't be read as one (then it is left to the student). text: null without a list.
	 */
	function enabledText(text) {
		let list = [];
		if (text !== null) {
			try {
				list = JSON.parse(text.replace(/^\ufeff/, ""));
			}
			catch (e) {
				return null;
			}
			if (!Array.isArray(list) || list.some(id => typeof id !== "string")) return null;
		}
		return list.includes(PLUGIN_ID) ? "" : JSON.stringify([...list, PLUGIN_ID], null, 2);
	}

	/** What the settings show for a status(): { button, line }; "" for the part that isn't there. */
	function describe(s) {
		let what = "在 Obsidian 裡也能存證據摘記、寫主張。選用的，不裝也能用 ZotMax。";
		if (!s) return { button: "", line: "" };
		if (s.state === "unopened") return { button: "", line: "想在 Obsidian 裡存證據摘記、寫主張，先用 Obsidian 打開這個資料夾一次，再回到這裡安裝外掛。選用的，不裝也能用 ZotMax。" };
		if (s.state === "install") return { button: "安裝 Obsidian 外掛", line: what };
		if (s.state === "update") return { button: `更新 Obsidian 外掛（${s.installed} → ${s.version}）`, line: what };
		if (s.state === "newer") {
			return { button: "", line: `這個 vault 裡的 Obsidian 外掛（${s.installed}）比這台電腦的 ZotMax（${s.version}）新。請先更新這台的 ZotMax：工具 → 附加元件。` };
		}
		return { button: "", line: `Obsidian 外掛已是最新版（${s.version}）` };
	}

	/** The line after an install() that wrote the files. before: what it returned. */
	function describeDone(before) {
		if (before && before.state === "update") return `已更新成 ${before.version}。關掉 Obsidian 再打開，就會用新版。`;
		return before && before.enabled
			? "已放進 Obsidian。關掉 Obsidian 再打開。它問信不信任作者時，按「信任作者並啟用外掛程式」，再關掉它多開的設定視窗，右邊就會出現「證據與主張」。沒出現的話，到 設定 → 第三方外掛程式：有「離開受限模式」按鈕就先按，「ZotMax」的開關沒打開就打開它。"
			: "已放進 Obsidian。關掉 Obsidian 再打開，到 設定 → 第三方外掛程式 打開「ZotMax」（那一頁有「離開受限模式」按鈕的話，先按它）。";
	}

	// ---------- Zotero ----------

	function init(opts = {}) {
		rootURI = opts.rootURI || rootURI;
		chrome = !!opts.chrome;
	}

	function bundled(file) {
		return Zotero.File.getContentsFromURLAsync(`${chrome ? "chrome://zotero-bridge/" : rootURI}content/companion/${file}`);
	}

	function pluginDir(vaultPath) {
		return PathUtils.join(vaultPath, CONFIG, "plugins", PLUGIN_ID);
	}

	/**
	 * The plugin in the vault against the one in this ZotMax: { state: "install" | "update" | "current" | "newer" |
	 * "unopened" (Obsidian has not opened the folder yet), installed, version }, or null without an Obsidian folder. It goes by the files, so
	 * a copy from the class folder or the website's zip counts too.
	 */
	async function status(settings) {
		if (!settings || !settings.vaultPath || settings.app === "folder") return null;
		if (!(await IOUtils.exists(settings.vaultPath))) return null;
		if (!(await IOUtils.exists(PathUtils.join(settings.vaultPath, CONFIG)))) return { state: "unopened", installed: "", version: "" };
		let version = versionOf(await bundled("manifest.json"));
		if (!version) throw new Error("ZotMax 裡沒有 Obsidian 外掛的檔案，請重新安裝 ZotMax。");
		let dir = pluginDir(settings.vaultPath);
		let paths = FILES.map(f => PathUtils.join(dir, f));
		let there = await Promise.all(paths.map(p => IOUtils.exists(p)));
		let installed = there[2] ? versionOf(await IOUtils.readUTF8(paths[2]).catch(() => "")) : "";
		let d = compareVersions(installed, version);
		// Without its program or a readable manifest Obsidian can't load it: as good as not installed
		let state = !installed || !there[0] ? "install" : d < 0 ? "update" : d > 0 ? "newer" : "current";
		return { state, installed, version };
	}

	/** Turn the plugin on in Obsidian's list. True when it is on; a list that can't be read or written is no reason to fail. */
	async function enable(vaultPath) {
		let path = PathUtils.join(vaultPath, CONFIG, ENABLED);
		try {
			let text = enabledText((await IOUtils.exists(path)) ? await IOUtils.readUTF8(path) : null);
			if (text) await IOUtils.writeUTF8(path, text, { tmpPath: path + ".tmp" });
			return text !== null;
		}
		catch (e) {
			Zotero.logError(e);
			return false;
		}
	}

	/**
	 * 「安裝 Obsidian 外掛」／「更新 Obsidian 外掛」: the three files into the vault, on the first time switched on, then the
	 * project list. Returns the status() it started from, with enabled: whether Obsidian's list has it now (any state other
	 * than "install" and "update": nothing was written), or null without an Obsidian vault.
	 */
	async function install(settings) {
		let before = await status(settings);
		if (!before || !["install", "update"].includes(before.state)) return before;
		// All three read before the first is written
		let texts = await Promise.all(FILES.map(bundled));
		let dir = pluginDir(settings.vaultPath);
		await scope.ZB.main.makeNotesDir(dir);
		for (let [i, file] of FILES.entries()) {
			let path = PathUtils.join(dir, file);
			await IOUtils.writeUTF8(path, texts[i], { tmpPath: path + ".tmp" });
		}
		// A version that was there: an update or a repair. Whether it is on is the student's choice by now
		let enabled = !before.installed && await enable(settings.vaultPath);
		await shareProjects(settings);
		// Not waited for: the first time takes some seconds with many papers
		shareReferences(settings);
		return Object.assign(before, { enabled });
	}

	/**
	 * Every collection a student can use as a research project, as records.js wants them: [{ key, name, parent }], in all
	 * libraries. Left out: trashed ones and the 自動分類 tree (classify.js), which sorts papers and holds no project.
	 * name is the path as the literature notes' `collections` have it ("碩論/跌倒").
	 */
	function projects() {
		let { adapter, classify } = scope.ZB;
		let auto = classify.readOptions().parentName;
		let out = [];
		for (let lib of Zotero.Libraries.getAll()) {
			if (lib.libraryType !== "user" && lib.libraryType !== "group") continue;
			let prefix = `${adapter.libraryInfo(lib.libraryID).path}/collections/`;
			let walk = (list, parent, depth) => {
				for (let c of list || []) {
					if (!c || c.deleted || classify.sameName(c.name, auto)) continue;
					let name = parent ? `${parent.name}/${c.name}` : c.name;
					let row = { key: prefix + c.key, name, parent: parent ? parent.key : "" };
					out.push(row);
					if (depth < MAX_DEPTH) walk(Zotero.Collections.getByParent(c.id), row, depth + 1);
				}
			};
			walk(Zotero.Collections.getByLibrary(lib.libraryID), null, 0);
		}
		return out;
	}

	/** Put a file that only the plugin reads into the vault. make(old) gives its text, or null for none. True when it wrote. */
	async function refresh(settings, name, make) {
		if (!settings || !settings.vaultPath) return false;
		// Only the plugin reads it. (So nothing is made anew either for a folder on a drive that isn't connected)
		if (!(await IOUtils.exists(PathUtils.join(pluginDir(settings.vaultPath), "manifest.json")))) return false;
		let path = PathUtils.join(settings.vaultPath, ...name.split("/"));
		let old = (await IOUtils.exists(path)) ? await IOUtils.readUTF8(path) : null;
		if (old !== null) {
			let version = 0;
			try {
				version = Number(JSON.parse(old).version);
			}
			catch (e) {}
			// Another computer's later ZotMax wrote it
			if (version > records.VERSION) return false;
		}
		let text = await make(old);
		// Git may have given the file Windows line ends
		if (text === null || (old !== null && text === old.replace(/\r\n/g, "\n"))) return false;
		await scope.ZB.main.makeNotesDir(PathUtils.parent(path));
		await IOUtils.writeUTF8(path, text, { tmpPath: path + ".tmp" });
		return true;
	}

	let writing = Promise.resolve();

	function queued(work) {
		writing = writing.then(work).catch((e) => {
			Zotero.logError(e);
			return false;
		});
		return writing;
	}

	/** Refresh ZotMax/projects.json when it is of use to someone. One at a time; never throws. Resolves true when it wrote. */
	function shareProjects(settings) {
		return queued(() => refresh(settings, records.PROJECTS, () => records.projectsText(projects(), { writing: scope.ZB.core.vaultFolder(settings, "writing").join("/") })));
	}

	/** The same for ZotMax/references.json: the papers with a note, for the citations of a draft (export.js). */
	function shareReferences(settings) {
		return queued(() => refresh(settings, records.REFERENCES, old => scope.ZB.bibliography.forCompanion(settings, old)));
	}

	return { PLUGIN_ID, FILES, compareVersions, versionOf, enabledText, describe, describeDone, init, status, install, projects, shareProjects, shareReferences };
});
