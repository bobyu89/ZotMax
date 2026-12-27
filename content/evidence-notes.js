/*
 * ZotMax — 證據摘記與下一步 (switch evidenceNotes): the Zotero side of the notes that records.js describes. One
 * Markdown file per note in ZotMax/Records of the notes folder; ZotMax in Zotero and the ZotMax plugin in Obsidian read
 * and write the same files, and a student can edit them in any app.
 *
 *   the ZotMax panel (sidepanel.js)  saves a highlight as an evidence note: the student's sentence, the quote, the link
 *                                    back to the PDF. It belongs to a research project: the paper's own collection.
 *   研究專案頁 (project.js)           shows a collection's notes (its sub-collections' too): 我的下一步, the evidence notes
 *                                    by paper, the claims; and writes, rewords and finishes 我的下一步.
 *
 * A file is always read again before it is changed, and only the changed lines are replaced (records.js), so what was
 * edited in between stays. Nothing here deletes a file, goes online or calls an AI.
 *
 * Without a notes folder (Zotero or Notion only) 我的下一步 lives in the pref evidenceNotes.steps. Both places are read,
 * so a folder chosen later hides nothing; a step is finished where it is.
 *
 * The functions down to "Zotero" are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), require("./records.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).evidenceNotes = factory(root.ZB.core, root.ZB.records, root);
	}
})(this, function (core, records, scope) {
	const FEATURE = "evidenceNotes";
	const PREF = "extensions.zotero-bridge.";
	const STEPS_PREF = "evidenceNotes.steps";
	const MAX_DEPTH = 30;

	/** A message for the student: shown as it is, the form stays open with what they typed. record: the note as it is now, when that is the problem. */
	class Problem extends Error {
		constructor(message, record = null) {
			super(message);
			this.record = record;
		}
	}

	const MESSAGES = {
		noFolder: path => `還沒存：找不到筆記資料夾「${path}」。資料夾在 OneDrive 或隨身碟的話，先接上，再按一次「儲存」；換了位置就到 設定 → ZotMax → 同步 → 筆記資料夾 重選。`,
		noFolderDone: path => `找不到筆記資料夾「${path}」。資料夾在 OneDrive 或隨身碟的話，先接上，再按一次「做完了」；換了位置就到 設定 → ZotMax → 同步 → 筆記資料夾 重選。`,
		notWritten: e => `還沒存：寫不進筆記資料夾（${e}）。再按一次「儲存」試試。`,
		empty: "先寫一句自己的話，再按「儲存」。",
		emptyStep: "先寫下一步要做什麼，再按「儲存」。",
		noProject: "這篇文獻還沒放進研究專案（「自動分類」底下的不算）。先在 Zotero 把它拖進左邊的一個分類，再按「儲存」。",
		gone: "還沒存：找不到這則證據摘記的檔案，可能移走或刪掉了。再按一次「儲存」，會存成新的一則。",
		changed: text => `還沒存：這段已經有一則證據摘記，現在寫的是「${text}」。要換成你這裡寫的，再按一次「儲存」；要留著那一句，按「取消」。`,
		newer: "還沒存：這則證據摘記是較新版的 ZotMax 寫的。先更新這台電腦的 ZotMax，再來改。",
	};

	// ---------- pure ----------

	/** A record's ID: when it was made and ten random letters. */
	function newID(now = Date.now(), random = Math.random) {
		let tail = "";
		while (tail.length < 10) tail += Math.floor(random() * 36).toString(36);
		return `${now.toString(36)}-${tail}`;
	}

	/** 「12/20」 / "Dec 20"; with the year when it isn't this year. "" for no time. */
	function dayLabel(time, now = new Date(), lang = "zh-TW") {
		if (!time) return "";
		let d = new Date(time);
		let old = d.getFullYear() !== now.getFullYear();
		// 3/4 is April in some countries: English names the month
		if (!/^zh/.test(lang)) return d.toLocaleDateString("en-US", Object.assign({ month: "short", day: "numeric" }, old ? { year: "numeric" } : {}));
		return `${old ? `${d.getFullYear()}/` : ""}${d.getMonth() + 1}/${d.getDate()}`;
	}

	/** Without every collection that holds another one of the list: a paper in 碩論 and 碩論/跌倒 belongs to 跌倒. rows: [{ key, above: [keys] }] */
	function deepest(rows) {
		return rows.filter(r => !rows.some(other => other.above.includes(r.key)));
	}

	/** The project offered first: the one open in the main window, then the last project page, each itself or one below it; then the deepest. */
	function preferred(rows, wanted = []) {
		let byDepth = rows.slice().sort((a, b) => b.above.length - a.above.length);
		for (let key of wanted.filter(Boolean)) {
			let hit = rows.find(r => r.key === key) || byDepth.find(r => r.above.includes(key));
			if (hit) return hit.key;
		}
		return byDepth.length ? byDepth[0].key : "";
	}

	/** The annotation a record is about, "library/ANNKEY"; an Obsidian record may have it in its link only. "" for none. */
	function annotationRef(r) {
		let key = r.annotation || (/[?&]annotation=([A-Z0-9]+)/.exec(r.uri || "") || [])[1];
		let lib = /^(library|groups\/\d+)\//.exec(r.source || (r.uri || "").replace(/^zotero:\/\/[a-z-]+\//, ""));
		return key && lib ? `${lib[1]}/${key}` : "";
	}

	/**
	 * What a project page shows of a project's records. records: records.js records (all of them, a claim can cite
	 * another project's evidence note); inProject(key); retracted(source). → { steps, evidence, claims }, newest first:
	 *   steps     [{ record, text, time }]
	 *   evidence  [the record with retracted]
	 *   claims    [the record with check: it cites a retracted paper or an evidence note that is gone, and the student
	 *             hasn't said (in Obsidian) that they dealt with it]
	 */
	function select(all, inProject, retracted = () => false) {
		let known = all.filter(r => !r.newer);
		let byID = new Map(known.map(r => [r.id, r]));
		let mine = known.filter(r => inProject(r.project)).sort((a, b) => b.time - a.time || (a.id < b.id ? 1 : -1));
		return {
			steps: records.openSteps(mine),
			evidence: mine.filter(r => r.type === "evidence").map(r => Object.assign({}, r, { retracted: !!r.source && !!retracted(r.source) })),
			claims: mine.filter(r => r.type === "claim").map(r => Object.assign({}, r, {
				check: !r.reviewed && r.refs.some(({ id }) => {
					let e = byID.get(id);
					return !e || (!!e.source && !!retracted(e.source));
				}),
			})),
		};
	}

	// ---------- Zotero ----------

	function ZB() {
		return scope.ZB || {};
	}

	function enabled() {
		try {
			return !!ZB().features.isEnabled(FEATURE);
		}
		catch (e) {
			return false;
		}
	}

	function language() {
		let L = ZB().languages;
		return (L && L.language) || "zh-TW";
	}

	function getPref(key) {
		return Zotero.Prefs.get(PREF + key, true);
	}

	function keyOf(collection) {
		return `${ZB().adapter.libraryInfo(collection.libraryID).path}/collections/${collection.key}`;
	}

	/** The collection and everything above it, itself first. */
	function lineage(collection) {
		let out = [];
		for (let c = collection; c && out.length < MAX_DEPTH; c = c.parentID ? Zotero.Collections.get(c.parentID) : null) out.push(c);
		return out;
	}

	/**
	 * The research projects a paper can be filed under: its collections, without trashed ones and the 自動分類 tree
	 * (classify.js sorts papers there, nobody works in it), and only the deepest of a branch. [{ key, name, above }]
	 */
	function projectsFor(item) {
		let auto = ZB().classify.readOptions().parentName;
		let rows = [];
		for (let c of Zotero.Collections.get(item.getCollections()) || []) {
			if (!c) continue;
			let line = lineage(c);
			if (line.some(x => x.deleted || ZB().classify.sameName(x.name, auto))) continue;
			rows.push({ key: keyOf(c), name: ZB().adapter.collectionPath(c), above: line.slice(1).map(keyOf) });
		}
		return deepest(rows);
	}

	/** The project to offer first for these (projectsFor). */
	function preferredProject(rows) {
		let open = [];
		try {
			open = Zotero.getActiveZoteroPane().getSelectedCollections().map(keyOf);
		}
		catch (e) {}
		return preferred(rows, [...open, getPref("project.last")]);
	}

	/** "library/ABCD1234" → its item, or null. */
	function itemFor(ref) {
		let m = /^(library|groups\/(\d+))\/([A-Z0-9]+)$/.exec(ref || "");
		if (!m) return null;
		try {
			let libraryID = m[2] ? Zotero.Groups.getLibraryIDFromGroupID(Number(m[2])) : Zotero.Libraries.userLibraryID;
			return (libraryID && Zotero.Items.getByLibraryAndKey(libraryID, m[3])) || null;
		}
		catch (e) {
			return null;
		}
	}

	// ---------- reading ----------

	// path → { stamp, record }: a page or a panel is drawn often, the files change rarely
	let cache = new Map();

	async function markdownFiles(dir, depth = 0) {
		let out = [];
		for (let path of await IOUtils.getChildren(dir)) {
			let stat = null;
			try {
				stat = await IOUtils.stat(path);
			}
			catch (e) {
				continue;
			}
			if (stat.type === "directory") {
				if (depth < MAX_DEPTH) out.push(...await markdownFiles(path, depth + 1));
			}
			else if (/\.md$/i.test(path)) out.push({ path, stat });
		}
		return out;
	}

	/** A file's path in the notes folder, with "/" on every system. */
	function inFolder(base, path) {
		return path.slice(base.length).split(/[\\/]+/).filter(Boolean).join("/");
	}

	/**
	 * Every record in ZotMax/Records, sub-folders too: { records (each with file: its path, rel: the path in the notes
	 * folder), newer: how many a later ZotMax wrote, missing: the notes folder is set and not there }. A file that can't be
	 * read is left out; of two files with one zm_id (a sync conflict) the one changed last counts.
	 */
	async function readAll(settings) {
		let out = { records: [], newer: 0, missing: false };
		let base = settings && settings.vaultPath;
		if (!base) return out;
		if (!(await IOUtils.exists(base))) return Object.assign(out, { missing: true });
		let dir = PathUtils.join(base, ...records.FOLDER.split("/"));
		if (!(await IOUtils.exists(dir))) return out;
		let rows = (await Promise.all((await markdownFiles(dir)).map(async ({ path, stat }) => {
			let stamp = stat.lastModified === undefined ? null : `${stat.lastModified}:${stat.size}`;
			let known = cache.get(path);
			let record = null;
			if (known && stamp !== null && known.stamp === stamp) record = known.record;
			else {
				try {
					record = records.parse(await IOUtils.readUTF8(path));
				}
				catch (e) {
					Zotero.debug(`ZotMax: evidence note not read: ${path}: ${e}`);
					return null;
				}
				cache.set(path, { stamp, record });
			}
			if (!record) return null;
			return Object.assign({}, record, { file: path, rel: inFolder(base, path), changed: stat.lastModified || 0 });
		}))).filter(Boolean);
		out.newer = new Set(rows.filter(r => r.newer).map(r => r.id)).size;
		out.records = records.unique(rows.filter(r => !r.newer), (a, b) => b.changed - a.changed || (a.file < b.file ? -1 : 1));
		return out;
	}

	function storedSteps() {
		try {
			let v = JSON.parse(getPref(STEPS_PREF) || "{}");
			return v && typeof v === "object" && !Array.isArray(v) ? v : {};
		}
		catch (e) {
			return {};
		}
	}

	function storeSteps(all) {
		Zotero.Prefs.set(PREF + STEPS_PREF, JSON.stringify(all), true);
	}

	/**
	 * A project's notes, its sub-collections' included: { steps, evidence, claims, newer, missing } (see select()). Every
	 * row has sub: the current name of the sub-collection it is from, "" for the project itself. A step is { id, text,
	 * time, sub, file?, rel? }: with a file it is a line of that note, without one it is in the pref.
	 */
	async function read(settings, key) {
		let collection = ZB().project.collectionForKey(key);
		let names = new Map([[key, ""]]);
		if (collection) {
			for (let c of Zotero.Collections.getByParent(collection.id, true) || []) {
				if (c && !c.deleted) names.set(keyOf(c), c.name);
			}
		}
		let all = await readAll(settings);
		let withdrawn = new Map();
		let retracted = (source) => {
			if (!withdrawn.has(source)) {
				let item = itemFor(source);
				withdrawn.set(source, !!item && !!ZB().retraction && !!ZB().retraction.isRetracted(item));
			}
			return withdrawn.get(source);
		};
		let mine = select(all.records, k => names.has(k), retracted);
		let named = r => Object.assign(r, { sub: names.get(r.project) || "" });
		let steps = mine.steps.map(({ record, text, time }) => ({ id: record.id, text, time, sub: names.get(record.project) || "", file: record.file, rel: record.rel }));
		for (let [project, rows] of Object.entries(storedSteps())) {
			if (!names.has(project) || !Array.isArray(rows)) continue;
			for (let s of rows) if (s && s.id && s.text) steps.push({ id: String(s.id), text: String(s.text), time: Number(s.time) || 0, sub: names.get(project), project });
		}
		return {
			steps: steps.sort((a, b) => b.time - a.time), evidence: mine.evidence.map(named), claims: mine.claims.map(named),
			newer: all.newer, missing: all.missing,
		};
	}

	/** The evidence notes made from annotations: Map "library/ANNKEY" → the newest record. */
	async function savedAnnotations(settings) {
		let out = new Map();
		for (let r of (await readAll(settings)).records.sort((a, b) => a.time - b.time)) {
			let ref = r.type === "evidence" ? annotationRef(r) : "";
			if (ref) out.set(ref, r);
		}
		return out;
	}

	// ---------- writing ----------

	/** The folder is checked first: a missing one (a USB stick, OneDrive not running) is never made anew somewhere. */
	async function needFolder(settings, message = MESSAGES.noFolder) {
		let there = false;
		try {
			there = await IOUtils.exists(settings.vaultPath);
		}
		catch (e) {}
		if (!there) throw new Problem(message(settings.vaultPath));
	}

	async function write(path, text) {
		try {
			await IOUtils.writeUTF8(path, text, { tmpPath: path + ".tmp" });
		}
		catch (e) {
			Zotero.logError(e);
			throw new Problem(MESSAGES.notWritten(e.message || e));
		}
		cache.delete(path);
	}

	/** The collections for the Obsidian plugin (companion.js); a missing or failing module never matters here. */
	function shareProjects(settings) {
		try {
			let C = ZB().companion;
			if (C && C.shareProjects) Promise.resolve(C.shareProjects(settings)).catch(e => Zotero.logError(e));
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	// One write after the other: two at once could pick the same new name, or undo each other's change of a file
	let writing = Promise.resolve();
	const inTurn = fn => (...args) => {
		let done = writing.then(() => fn(...args));
		writing = done.catch(() => {});
		return done;
	};

	/** A new record as its own file: { file, rel } added to the record. */
	const create = inTurn(async (settings, fields, opts = {}) => {
		let now = new Date();
		let r = Object.assign({ id: newID(now.getTime()), time: now.getTime() }, fields);
		let text = records.note(r, Object.assign({ lang: language() }, opts));
		await needFolder(settings);
		let parts = records.FOLDER.split("/");
		let dir = PathUtils.join(settings.vaultPath, ...parts);
		let name = records.fileName(r);
		let file = "";
		try {
			await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
			for (let n = 1; ; n++) {
				file = PathUtils.join(dir, `${name}${n > 1 ? ` (${n})` : ""}.md`);
				if (!(await IOUtils.exists(file))) break;
			}
		}
		catch (e) {
			Zotero.logError(e);
			throw new Problem(MESSAGES.notWritten(e.message || e));
		}
		await write(file, text);
		shareProjects(settings);
		return Object.assign(r, { file, rel: [...parts, PathUtils.filename(file)].join("/") });
	});

	/** The file of a record as it is now, also when it was renamed or moved inside ZotMax/Records: { file, text }, or null. */
	async function current(settings, record) {
		for (let file of [record.file, null]) {
			if (!file) file = ((await readAll(settings)).records.find(r => r.id === record.id) || {}).file;
			if (!file) return null;
			try {
				let text = await IOUtils.readUTF8(file);
				let r = records.parse(text);
				if (r && r.id === record.id) return { file, text, newer: !!r.newer };
			}
			catch (e) {
				// Moved or deleted since it was read
			}
		}
		return null;
	}

	/** A paper as the notes name it: its authors and year, else its title. */
	const paperName = data => records.cite(core.authorNames(data), data.year, language()) || records.short(data.title, 60);

	/**
	 * Save a highlight as an evidence note. what: { data: adapter.paneData(item), item, att, ann, text, project: { key,
	 * name } }. The quote is the annotation's own text only: a comment is the student's, and an image, an ink drawing or a
	 * sticky note has no words of the paper. Without a notes folder main.notesPlace asks for one, once; null when the
	 * student said no. Throws a Problem with what to tell them; with its record when the highlight has a note already
	 * (saved in Obsidian, or while the notes folder couldn't be reached).
	 */
	async function save(settings, what) {
		let { data, item, att, ann, project } = what;
		if (!records.flat(what.text)) throw new Problem(MESSAGES.empty);
		if (!project) throw new Problem(MESSAGES.noProject);
		if (!settings.vaultPath) {
			settings = await ZB().main.notesPlace("ZotMax：證據摘記", { purpose: "證據摘記" });
			if (!settings) return null;
		}
		await needFolder(settings);
		let there = (await savedAnnotations(settings)).get(`${data.libraryPath}/${ann.key}`);
		if (there) throw new Problem(MESSAGES.changed(records.short(there.text, 60)), there);
		let literature = null;
		try {
			literature = await ZB().main.literatureNote(item);
		}
		catch (e) {
			Zotero.logError(e);
		}
		return create(settings, {
			type: "evidence", project: project.key, name: project.name, text: what.text,
			source: `${data.libraryPath}/${data.key}`, paper: paperName(data),
			page: ann.pageLabel, uri: core.annotationURI(data, att, ann), annotation: ann.key,
			quote: ann.type === "highlight" || ann.type === "underline" ? ann.text : "",
		}, { literature: literature ? literature.relPath : "" });
	}

	/**
	 * Change an evidence note in its own file. record: the note as the student had it before them; changes: { text,
	 * project: { key, name } }. Only what they changed is written, so what was edited in the file meanwhile stays.
	 * Resolves with the record as it is now. Throws a Problem; with its record when the sentence was edited on both sides.
	 */
	async function update(settings, record, changes) {
		let text = records.lines(changes.text);
		if (!text) throw new Problem(MESSAGES.empty);
		await needFolder(settings);
		let now = await current(settings, record);
		if (!now) throw new Problem(MESSAGES.gone);
		if (now.newer) throw new Problem(MESSAGES.newer);
		let there = body => Object.assign(records.parse(body), { file: now.file, rel: inFolder(settings.vaultPath, now.file) });
		let old = records.lines(there(now.text).text);
		let edits = {};
		if (text !== records.lines(record.text) && text !== old) {
			if (old !== records.lines(record.text)) throw new Problem(MESSAGES.changed(records.short(old, 60)), there(now.text));
			edits.text = changes.text;
		}
		if (changes.project && changes.project.key !== record.project) Object.assign(edits, { project: changes.project.key, name: changes.project.name });
		let fresh = Object.keys(edits).length ? records.revise(now.text, edits, { lang: language() }) : now.text;
		if (fresh !== now.text) await write(now.file, fresh);
		shareProjects(settings);
		return there(fresh);
	}

	/** The evidence notes of one paper become another's ("library/KEY"), as its literature note does (main.handOver()). */
	async function moveToPaper(settings, from, to) {
		let item = itemFor(to);
		let paper = item ? paperName(ZB().adapter.paneData(item)) : undefined;
		for (let record of (await readAll(settings)).records.filter(r => r.source === from)) {
			await write(record.file, records.revise(await IOUtils.readUTF8(record.file), { source: to, paper }, { lang: language() }));
		}
	}

	/** 「寫下我的下一步」: a note of its own, or the pref when there is no notes folder. project: { key, name }. */
	async function addStep(settings, project, text) {
		text = records.flat(text);
		if (!text) throw new Problem(MESSAGES.emptyStep);
		if (settings.vaultPath) return create(settings, { type: "next", project: project.key, name: project.name, text });
		let all = storedSteps();
		let now = Date.now();
		all[project.key] = [...(Array.isArray(all[project.key]) ? all[project.key] : []), { id: newID(now), text, time: now, name: project.name }];
		storeSteps(all);
		return all[project.key].slice(-1)[0];
	}

	/**
	 * Change a step (from read()) where it lives. inPref(row) → the row, or null to drop it; edit(file text) → the file
	 * text. Resolves to false when the step isn't there any more: finished, reworded or deleted somewhere else meanwhile.
	 */
	const changeStep = inTurn(async (settings, step, inPref, edit, message) => {
		if (!step.file) {
			let all = storedSteps();
			let rows = Array.isArray(all[step.project]) ? all[step.project] : [];
			if (!rows.some(s => s && s.id === step.id && s.text === step.text)) return false;
			rows = rows.map(s => (s && s.id === step.id ? inPref(s) : s)).filter(Boolean);
			if (rows.length) all[step.project] = rows;
			else delete all[step.project];
			storeSteps(all);
			return true;
		}
		await needFolder(settings, message);
		let now = await current(settings, step);
		if (!now || now.newer) return false;
		let fresh = edit(now.text);
		if (fresh === now.text) return false;
		await write(now.file, fresh);
		return true;
	});

	/** 「做完了」: the box is ticked in the note; a step in the pref goes. */
	function finishStep(settings, step) {
		return changeStep(settings, step, () => null, text => records.tick(text, step.text), MESSAGES.noFolderDone);
	}

	/** 「修改」 */
	async function rewordStep(settings, step, fresh) {
		fresh = records.flat(fresh);
		if (!fresh) throw new Problem(MESSAGES.emptyStep);
		if (fresh === step.text) return true;
		return changeStep(settings, step, s => Object.assign({}, s, { text: fresh }), text => records.reword(text, step.text, fresh));
	}

	// ---------- opening ----------

	function openNote(settings, record) {
		return ZB().main.openNote(settings, record.rel);
	}

	/** Back to the passage in Zotero's reader (a record without a passage: its paper in the library). False when it is gone. */
	async function openSource(record, win) {
		let m = /^zotero:\/\/[a-z-]+\/((?:library|groups\/\d+)\/)items\/([A-Z0-9]+)/.exec(record.uri || "");
		let item = m ? itemFor(m[1] + m[2]) : itemFor(record.source);
		if (!item || item.deleted) return false;
		win = win || Zotero.getMainWindow();
		if (item.isFileAttachment && item.isFileAttachment()) {
			let page = parseInt(records.pageOf(record.uri), 10);
			let annotation = annotationRef(record).split("/").pop();
			await Zotero.Reader.open(item.id, Object.assign({}, page > 0 ? { pageIndex: page - 1 } : {}, annotation ? { annotationID: annotation } : {}));
		}
		else await win.ZoteroPane.selectItem(item.id);
		if (win && win.focus) win.focus();
		return true;
	}

	return {
		FEATURE, STEPS_PREF, Problem, MESSAGES,
		// pure
		newID, dayLabel, deepest, preferred, annotationRef, select,
		// Zotero
		enabled, language, keyOf, projectsFor, preferredProject, itemFor,
		readAll, read, savedAnnotations, save, update, moveToPaper, addStep, finishStep, rewordStep, openNote, openSource,
	};
});
