// The companion consumes these Markdown files. No dependency on Obsidian or its plugin.
(function (scope, factory) {
	if (typeof module === "object" && module.exports) module.exports = factory(globalThis, require("./records.js"), require("./core.js"));
	else scope.ZB.workspace = factory(scope, scope.ZB.records, scope.ZB.core);
})(this, function (scope, records, core) {
	const title = "ZotMax";
	const saveLabel = "存成證據";
	const openLabel = "接著做";
	const nextLabel = "留下一步";
	const savedLabel = "已存到研究專案";
	function enabled() {
		return !!scope.ZB.main.vaultSettings().vaultPath;
	}
	async function save(win, settings, data) {
		let row = Object.assign({ zm_id: win.crypto.randomUUID(), zm_time: Date.now() }, data);
		let rel = records.path(row);
		let dir = PathUtils.join(settings.vaultPath, ...records.dir(row.zm_project).split("/"));
		let text = records.note(row, row.zm_name);
		if (!(await IOUtils.exists(settings.vaultPath))) throw Error("找不到筆記資料夾，請確認路徑。");
		await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
		await IOUtils.writeUTF8(PathUtils.join(settings.vaultPath, ...rel.split("/")), text, { mode: "create" });
		return rel;
	}
	async function capture(win, item, data, att, ann) {
		const settings = scope.ZB.main.vaultSettings();
		const adapter = scope.ZB.adapter;
		const list = Zotero.Collections.get(item.getCollections()).filter(c => c && !c.deleted);
		const idx = { value: 0 };
		if (!list.length) {
			Services.prompt.alert(win, title, "請先將這篇文獻加入一個 Zotero 分類，再存成研究證據。");
			return false;
		}
		if (list.length > 1 && !Services.prompt.select(win, title, "這筆證據放在哪個專案？", list.map(c => adapter.collectionPath(c)), idx)) return false;
		const c = list[idx.value];
		const input = { value: "" };
		if (!Services.prompt.prompt(win, title, "寫一句這段劃線能支持什麼，或它的限制。", input, null, {})) return false;
		if (!input.value.trim()) return false;
		const uri = core.annotationURI(data, att, ann);
		await save(win, settings, {
			zm_project: adapter.libraryInfo(c.libraryID).path + "/collections/" + c.key,
			zm_name: adapter.collectionPath(c), zm_type: "evidence", zm_text: input.value,
			zm_source: data.libraryPath + "/" + data.key, zm_quote: ann.text || ann.comment,
			zm_uri: records.uri.test(uri) ? uri : core.zoteroSelectURI(data),
		});
		return true;
	}
	async function next(win, settings, key, name) {
		const input = { value: "" };
		if (!Services.prompt.prompt(win, title, "下次開啟這個專案，要先做哪件事？", input, null, {}) || !input.value.trim()) return;
		return save(win, settings, { zm_project: key, zm_name: name, zm_type: "next", zm_text: input.value });
	}
	// Read only this collection's directory. Personal intent precedes stage inference.
	async function resume(settings, key) {
		if (!settings.vaultPath || !records.project.test(key)) return null;
		const folder = records.dir(key);
		const dir = PathUtils.join(settings.vaultPath, ...folder.split("/"));
		if (!(await IOUtils.exists(dir))) return null;
		let tasks = [], done = new Set();
		for (let child of await IOUtils.getChildren(dir)) {
			const name = PathUtils.filename(child);
			if (!/^[a-z0-9-]+\.md$/.test(name)) continue;
			let fm = core.splitFrontmatter(await IOUtils.readUTF8(child)).frontmatter || "";
			const value = k => core.frontmatterScalar(fm, "zm_" + k);
			if (value("project") !== key || value("version") !== "1" || name !== value("id") + ".md") continue;
			const time = Number(value("time"));
			const text = value("next") || (value("type") === "next" && value("text"));
			if (value("type") === "done") done.add(value("parent"));
			if (text && Number.isSafeInteger(time)) tasks.push({ time, text, id: value("id"), rel: folder + "/" + name });
		}
		return tasks.filter(t => !done.has(t.id)).sort((a, b) => b.time - a.time)[0] || null;
	}
	return { enabled, capture, resume, next, saveLabel, savedLabel, nextLabel, openLabel };
});
