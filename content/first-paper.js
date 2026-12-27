/*
 * ZotMax — the way from a PDF to a first literature note. The start window (setup.js) shows it; this does it.
 *
 *   make()  1 the notes place: the settings, else the only Obsidian vault on this computer, else 文件／ZotMax 筆記
 *             (home when Documents can't be written). Stored now, not when the window opens
 *           2 the PDF into the current collection, or My Library when that can't take files
 *           3 Zotero looks up its reference, at most LIMIT_MS. Offline: not asked (Zotero would wait for the network
 *             without end)
 *           4 nothing found: an article named after the file (the spare), so there is a note either way
 *           5 the note, without AI
 *
 * A reference that arrives after step 4: Zotero moves the PDF to a new item and leaves the spare empty. The new item
 * wins (adopt()): an untouched spare goes to the trash and hands its note over, with what the student wrote in it; one
 * the student changed in Zotero stays. The note is written again.
 * Callers may keep the item they got: current() leads from a replaced spare to its new item.
 *
 * What has started is finished, also when the window closes; shutdown() only ends the wait for late references.
 */
(function (root, factory) {
	const api = factory(root);
	if (typeof module === "object" && module.exports) module.exports = api;
	else (root.ZB = root.ZB || {}).firstPaper = api;
})(this, function (root) {
	const ZB = root.ZB;
	const LIMIT_MS = 30 * 1000;
	// While 「再查一次」 has a PDF taken off its paper: [library, the PDF's key, the paper's key]; init() reads what a crash left
	const LOOKUP_PREF = "extensions.zotero-bridge.setup.lookup";
	// Test hook: the time a lookup may take
	const runtime = { limit: LIMIT_MS };

	let live = true;
	// Files this session has put into Zotero: path, size and date → promise of the attachment
	let imported = new Map();
	// Spare item ID → the title it was given
	let spares = new Map();
	// Spare item ID → the item Zotero made for its PDF
	let replaced = new Map();
	// Spare item ID → adopt() at work on it
	let adopting = new Map();

	function failure(code, reason, item) {
		return Object.assign(new Error(reason), { code, item });
	}

	// ---------- where notes go ----------

	/** Obsidian's own folders on this computer: [[start folder, ...parts]]. Its list of vaults is obsidian.json in there. */
	function obsidianFolders({ win, mac, home, appData, configHome }) {
		if (win) return appData ? [[appData, "obsidian"]] : [];
		if (mac) return [[home, "Library", "Application Support", "obsidian"]];
		return [
			configHome ? [configHome, "obsidian"] : [home, ".config", "obsidian"],
			[home, ".var", "app", "md.obsidian.Obsidian", "config", "obsidian"],
			[home, "snap", "obsidian", "current", ".config", "obsidian"],
		];
	}

	/** The vault folders in the text of an obsidian.json; anything unexpected reads as none. */
	function vaultPaths(text) {
		try {
			return Object.values(JSON.parse(text).vaults).map(v => v.path).filter(p => p && typeof p === "string");
		}
		catch (e) {
			return [];
		}
	}

	function systemFolder(key) {
		try {
			return Services.dirsvc.get(key, Components.interfaces.nsIFile).path;
		}
		catch (e) {
			return "";
		}
	}

	/** The Obsidian vaults that are really there. Only reads, and never throws. */
	async function vaults() {
		let folders = obsidianFolders({
			win: Zotero.isWin, mac: Zotero.isMac, home: systemFolder("Home"), appData: systemFolder("AppData"),
			configHome: Zotero.isLinux && Services.env ? Services.env.get("XDG_CONFIG_HOME") : "",
		});
		let found = new Set();
		for (let parts of folders) {
			try {
				let own = PathUtils.join(...parts);
				let file = PathUtils.join(own, "obsidian.json");
				if (!(await IOUtils.exists(file))) continue;
				for (let path of vaultPaths(await IOUtils.readUTF8(file))) {
					// Obsidian's practice vault is inside its own folder
					if (!path.startsWith(own) && await IOUtils.exists(PathUtils.join(path, ".obsidian"))) found.add(path);
				}
			}
			catch (e) {
				// No list, no vault
			}
		}
		return [...found];
	}

	/** A folder in words: 文件／ZotMax 筆記, 家目錄／…, else its path. */
	function folderLabel(path) {
		try {
			let [parent, name] = [PathUtils.parent(path), PathUtils.filename(path)];
			if (["Docs", "XDGDocs"].some(key => systemFolder(key) === parent)) return `文件／${name}`;
			if (systemFolder("Home") === parent) return `家目錄／${name}`;
		}
		catch (e) {}
		return path;
	}

	/**
	 * Where notes go now, or would go (stored: false): { kind: "folder" | "vault" | "notion", path, name, label, stored }.
	 * Writes nothing.
	 */
	async function place() {
		let settings = ZB.main.vaultSettings();
		let known = (path, vault, stored) => {
			let name = (stored && settings.vaultName) || PathUtils.filename(path);
			let inside = settings.defaults.obsidianFolder;
			let label = !vault ? folderLabel(path) : inside ? `Obsidian「${name}」裡的「${inside}」資料夾` : `Obsidian「${name}」`;
			return { kind: vault ? "vault" : "folder", path, name, label, stored };
		};
		if (settings.vaultPath) return known(settings.vaultPath, settings.app !== "folder", true);
		if (ZB.main.notionTargets(settings).size && await ZB.secrets.get("notionToken").catch(() => "")) {
			return { kind: "notion", path: "", name: "Notion", label: "Notion", stored: true };
		}
		let there = await vaults();
		// With two or more, a guess could write into the wrong one
		return there.length === 1 ? known(there[0], true, false) : known(ZB.main.defaultNotesFolder(), false, false);
	}

	/**
	 * Make the notes place ready before the first note: { path, fellBack: the label of the place that was meant and can't
	 * be written, else "" }.
	 * A place in the settings stays as it is; a folder that is gone throws "place" with .missing.
	 */
	async function preparePlace() {
		let now = await place();
		if (now.stored) {
			// Moved, renamed, or a drive that isn't connected: said before anything is imported, and not created again
			if (await ZB.main.folderMissing(now.path)) throw Object.assign(failure("place", ZB.main.folderMissingText(now.path)), { missing: true });
			return { path: now.path, fellBack: "" };
		}
		let documents = ZB.main.defaultNotesFolder();
		let home = ZB.main.defaultNotesFolder(["Home"]);
		let reason = "";
		for (let path of new Set([now.path, documents, home])) {
			try {
				await ZB.main.useNotesFolder(path);
				return { path, fellBack: path === now.path ? "" : now.label };
			}
			catch (e) {
				reason = e.message;
			}
		}
		throw failure("place", reason);
	}

	// ---------- the paper ----------

	/** The item a spare was replaced by, else the item itself. */
	function current(item) {
		let next = item && item.deleted && replaced.has(item.id) && Zotero.Items.get(replaced.get(item.id));
		return next || item;
	}

	const isPDF = item => item.isFileAttachment() && item.isPDFAttachment();

	/**
	 * The literature item an item belongs to, or a PDF that has no reference yet and can get one; else null. In a group
	 * whose members can't edit files, Zotero makes the reference and then can't move the PDF to it (isEditable()).
	 */
	function paperOf(item) {
		while (item && item.parentItem) item = item.parentItem;
		if (!item || item.deleted || item.isFeedItem) return null;
		return item.isRegularItem() || (isPDF(item) && item.isEditable()) ? item : null;
	}

	/** The first paper of a query's item IDs. */
	async function firstOf(sql) {
		let libraryID = Zotero.Libraries.userLibraryID;
		await Zotero.Libraries.get(libraryID).waitForDataLoad("item");
		for (let id of await Zotero.DB.columnQueryAsync(sql, [libraryID])) {
			let paper = paperOf(await Zotero.Items.getAsync(id));
			if (paper) return paper;
		}
		return null;
	}

	/** The paper to offer: the selected one, else the last one highlighted, else the last PDF added. Null in an empty library. */
	async function candidate(win) {
		for (let item of ZB.commands.fromWindow(win).items) {
			let paper = paperOf(item);
			if (paper) return paper;
		}
		const THERE = "JOIN items I USING (itemID) WHERE I.libraryID=? AND I.itemID NOT IN (SELECT itemID FROM deletedItems)";
		try {
			return await firstOf(`SELECT A.parentItemID FROM itemAnnotations A ${THERE} AND A.type IN (1, 5) AND A.isExternal=0
					GROUP BY A.parentItemID ORDER BY MAX(I.clientDateModified) DESC LIMIT 20`)
				|| await firstOf(`SELECT A.itemID FROM itemAttachments A ${THERE} AND A.contentType='application/pdf'
					ORDER BY I.dateAdded DESC LIMIT 20`);
		}
		catch (e) {
			Zotero.logError(e);
			return null;
		}
	}

	async function pickPDF(win) {
		const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
		let fp = new FilePicker();
		fp.init(win, "選一篇 PDF", fp.modeOpen);
		fp.appendFilter("PDF", "*.pdf");
		return await fp.show() === fp.returnOK ? fp.file : null;
	}

	/** Where a new PDF goes: the current collection or library, or My Library when that can't take files. */
	function target(win) {
		let mine = { libraryID: Zotero.Libraries.userLibraryID, collections: [] };
		try {
			let { collection } = ZB.commands.fromWindow(win);
			let libraryID = collection ? collection.libraryID : win.ZoteroPane.getSelectedLibraryIDs()[0];
			let library = Zotero.Libraries.get(libraryID);
			if (library.editable && library.filesEditable) return { libraryID, collections: collection ? [collection.id] : [] };
		}
		catch (e) {
			// No library on show
		}
		return mine;
	}

	/** The file as an attachment without a parent; the one this session already made for it when it is still there. */
	async function importPDF(win, path) {
		let key;
		let start;
		try {
			let { size, lastModified } = await IOUtils.stat(path);
			key = [path, size, lastModified].join("|");
			start = new TextDecoder("latin1").decode(await IOUtils.read(path, { maxBytes: 1024 }));
		}
		catch (e) {
			Zotero.logError(e);
			throw failure("import", "讀不到這個檔案。它可能搬走了，或還在雲端沒有下載到這台電腦。");
		}
		if (!start.includes("%PDF-")) {
			// The same file will never do
			throw Object.assign(failure("import", "這個檔案不是 PDF，可能是下載到網頁。請重新下載，或選別的檔案。"), { useless: true });
		}
		return once(key, async () => {
			let where = target(win);
			try {
				return await Zotero.Attachments.importFromFile({ file: path, libraryID: where.libraryID, collections: where.collections });
			}
			catch (e) {
				if (where.libraryID === Zotero.Libraries.userLibraryID) throw e;
				Zotero.logError(e);
				return Zotero.Attachments.importFromFile({ file: path, libraryID: Zotero.Libraries.userLibraryID });
			}
		});
	}

	/** make() once per key and session, as long as its attachment is still in the library. */
	async function once(key, make) {
		let before = await (imported.get(key) || Promise.resolve(null)).catch(() => null);
		if (before && Zotero.Items.exists(before.id) && !before.deleted && !(before.parentItem && before.parentItem.deleted)) return before;
		let promise = make();
		imported.set(key, promise);
		try {
			return await promise;
		}
		catch (e) {
			Zotero.logError(e);
			throw failure("import", e.message || String(e));
		}
	}

	/** The practice paper (content/practice/, made by scripts/practice.mjs) with its reference; no network. */
	async function importPractice() {
		let pdf = await once("practice", async () => {
			let item = new Zotero.Item("journalArticle");
			item.libraryID = Zotero.Libraries.userLibraryID;
			let fields = {
				title: "（練習用，虛構）AI 提示對護理系學生評估模擬病人的影響：隨機分組研究",
				abstractNote: "60 位護理系學生隨機分成兩組，評估同一個模擬病人。看得到 AI 提示的一組，20 項評估平均完成 18 項；沒有提示的一組完成 14 項（相差 4 項，95% 信賴區間 3 到 5）。研究當天就結束。",
				publicationTitle: "ZotMax 練習期刊（虛構）",
				date: "2026",
				volume: "1",
				issue: "1",
				pages: "1",
				language: ZB.languages.language,
			};
			for (let [field, value] of Object.entries(fields)) item.setField(field, value);
			item.setCreators(["虛構作者甲", "虛構作者乙"].map(name => Zotero.Utilities.cleanAuthor(name, "author")));
			item.addTag("ZotMax 練習");
			let file = PathUtils.join(Zotero.getTempDirectory().path, "ZotMax 練習論文.pdf");
			let name = ZB.languages.language === ZB.languages.ZH ? "practice-zh.pdf" : "practice-en.pdf";
			let bytes = await (await fetch(`chrome://zotero-bridge/content/practice/${name}`)).arrayBuffer();
			await IOUtils.write(file, new Uint8Array(bytes));
			await item.saveTx();
			try {
				return await Zotero.Attachments.importFromFile({ file, parentItemID: item.id });
			}
			catch (e) {
				await item.eraseTx();
				throw e;
			}
			finally {
				await IOUtils.remove(file, { ignoreAbsent: true });
			}
		});
		return pdf.parentItem;
	}

	// ---------- its reference ----------

	/**
	 * Zotero's own lookup of a PDF without a parent; found, the PDF has a parent. Resolves when Zotero is done, which
	 * can be long after the limit, or at once offline. Zotero selects what it has found, as every new item; not when
	 * the student has gone on (away()).
	 */
	async function recognize(pdf, away) {
		if (Zotero.HTTP.browserIsOffline()) return;
		let observer = Zotero.Notifier.registerObserver({
			notify(event, type, ids, extraData) {
				if (event !== "add" || !away()) return;
				for (let id of ids) extraData[id] = Object.assign(extraData[id] || {}, { skipSelect: true });
			}
		// Before the item list, which selects
		}, ["item"], "zotero-bridge-first-paper", 1);
		try {
			await Zotero.RecognizeDocument.recognizeItems([pdf]);
			// As Zotero does after a single file: a row that stays opens its progress window at the next PDF
			let queue = Zotero.ProgressQueues.get("recognize");
			if (!queue.getDialog().isOpen()) queue.cancel();
		}
		catch (e) {
			Zotero.logError(e);
		}
		finally {
			Zotero.Notifier.unregisterObserver(observer);
		}
	}

	async function atMost(promise) {
		let timer;
		await Promise.race([promise, new Promise((resolve) => { timer = setTimeout(resolve, runtime.limit); })]);
		clearTimeout(timer);
	}

	/** The title of a spare: its file's name, as Zotero stores a title. */
	function titleFor(pdf) {
		return pdf.attachmentFilename.replace(/\.pdf$/i, "").trim().normalize();
	}

	const aiNotes = item => Zotero.Items.get(item.getNotes()).filter(n => ZB.adapter.isAINote(n) || ZB.adapter.isAIHistoryNote(n));

	/**
	 * Nothing in it but the title a spare gets, what a sync adds (the first reading status) and AI notes, which move
	 * with the PDF: no work of the student's.
	 */
	function untouched(spare, title) {
		if (spare.deleted || spare.getNotes().length > aiNotes(spare).length || spare.getAttachments().length) return false;
		let { key, version, itemType, dateAdded, dateModified, collections, tags = [], relations = {}, ...rest } = spare.toJSON();
		let { status } = ZB;
		return itemType === "journalArticle"
			&& Object.entries(rest).every(([field, value]) => (field === "title" ? value === title : !value || !value.length))
			&& tags.every(({ tag }) => status.tagStatus(tag, status.config().prefix) === ZB.core.STATUSES[0])
			&& !Object.keys(relations).length;
	}

	/** Give a PDF without a parent an article named after its file. Returns its parent, also when Zotero was faster. */
	async function makeSpare(pdf, away) {
		await Zotero.DB.executeTransaction(async () => {
			if (pdf.parentItemID) return;
			let spare = new Zotero.Item("journalArticle");
			spare.libraryID = pdf.libraryID;
			spare.setField("title", titleFor(pdf));
			spare.setCollections(pdf.getCollections());
			await spare.save({ skipSelect: away() });
			pdf.parentItemID = spare.id;
			await pdf.save();
			spares.set(spare.id, titleFor(pdf));
		});
		return pdf.parentItem;
	}

	/** Zotero has moved the PDF from the spare to an item with a reference: that one is the paper now. Resolves as write() does. */
	function adopt(pdf, spare) {
		let found = pdf.parentItem;
		if (!found || found.id === spare.id || replaced.has(spare.id)) return Promise.resolve("");
		replaced.set(spare.id, found.id);
		// After a sync that is running: it may be writing the spare's note, or an AI note
		let done = ZB.main.enqueue(async () => {
			let empty = untouched(spare, spares.get(spare.id));
			await Zotero.DB.executeTransaction(async () => {
				for (let id of spare.getCollections()) found.addToCollection(id);
				await found.save();
				if (!empty) return;
				for (let note of aiNotes(spare)) {
					note.parentItemID = found.id;
					await note.save();
				}
				spare.deleted = true;
				await spare.save();
			});
			if (!empty) return;
			await ZB.main.handOver(...[spare, found].map(i => ZB.adapter.zoteroKeyFor(i.libraryID, i.key))).catch(e => Zotero.logError(e));
		}).then(() => write(found));
		adopting.set(spare.id, done.catch(() => {}));
		return done;
	}

	/** Wait for a lookup that is still running after the limit. */
	function watch(done, pdf, spare) {
		done.then(() => live && adopt(pdf, spare)).catch(e => Zotero.logError(e));
	}

	/** An article that only has its file's name: no author and no year. */
	function noMetadata(item) {
		return !item.isRegularItem() || (!item.getCreatorsJSON().length && !item.getField("date"));
	}

	/** The literature item of a PDF: its parent, the one Zotero finds, or a spare. */
	async function referenceOf(pdf, tell, away) {
		if (pdf.parentItem) {
			tell("lookup", "skipped");
			return pdf.parentItem;
		}
		tell("lookup", "now");
		let done = recognize(pdf, away);
		await atMost(done);
		let item = await makeSpare(pdf, away);
		let spare = spares.has(item.id);
		if (spare) watch(done, pdf, item);
		tell("lookup", spare ? "failed" : "done");
		return item;
	}

	/**
	 * 「再查一次」 for an item without a reference: { item, found, kept (the student had added something to the item, so it
	 * is still there), remark (write()) }. Not found, everything is as before.
	 */
	async function lookUpAgain(win, item) {
		item = current(item);
		let pdf = attachmentOf(item);
		if (!pdf || !noMetadata(item) || Zotero.HTTP.browserIsOffline()) return { item, found: !noMetadata(item) };
		// Whatever its title is now: the window says to correct it by hand, and asked for here is the one that replaces it
		spares.set(item.id, item.getField("title"));
		// Zotero only looks up a PDF without a parent
		Zotero.Prefs.set(LOOKUP_PREF, JSON.stringify([pdf.libraryID, pdf.key, item.key]), true);
		await Zotero.DB.executeTransaction(async () => {
			pdf.parentItemID = null;
			pdf.setCollections(item.getCollections());
			await pdf.save();
		});
		let own = [item.id, pdf.id];
		let done = recognize(pdf, () => goneOn(win, own));
		await atMost(done);
		await Zotero.DB.executeTransaction(async () => {
			if (pdf.parentItemID) return;
			pdf.parentItemID = item.id;
			await pdf.save();
		});
		Zotero.Prefs.set(LOOKUP_PREF, "", true);
		if (pdf.parentItemID === item.id) {
			watch(done, pdf, item);
			return { item, found: false };
		}
		// Before the old item goes to the trash: Zotero selects its neighbour then
		select(win, pdf.parentItem, own);
		let remark = await adopt(pdf, item);
		return { item: pdf.parentItem, found: true, kept: !item.deleted, remark };
	}

	/** At startup: Zotero was closed in the middle of 「再查一次」, so the PDF goes back to its paper. */
	async function init() {
		let left = Zotero.Prefs.get(LOOKUP_PREF, true);
		if (!left) return;
		try {
			let [libraryID, ...keys] = JSON.parse(left);
			// Add-ons start before Zotero has read the items: until then a PDF in a collection can't be moved
			await Zotero.Libraries.get(libraryID).waitForDataLoad("item");
			let [pdf, item] = await Promise.all(keys.map(key => Zotero.Items.getByLibraryAndKeyAsync(libraryID, key)));
			if (pdf && item && !pdf.deleted && !item.deleted && !pdf.parentItemID) {
				pdf.parentItemID = item.id;
				await pdf.saveTx();
			}
			// Only now, so that the next start tries again after an error; not one that has begun meanwhile
			if (Zotero.Prefs.get(LOOKUP_PREF, true) === left) Zotero.Prefs.set(LOOKUP_PREF, "", true);
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	// ---------- the note ----------

	/**
	 * Sync without AI and without windows. Resolves to "", or to what went wrong beside a note that was written (Notion
	 * can't be reached, the file is there); throws with the reason when there is no note.
	 */
	async function write(item) {
		let result = await ZB.main.run([item], { targets: ["notion", "obsidian"], ai: "reuse", quiet: true });
		if (result && (result.ok || result.written)) return result.ok ? "" : result.errors[0];
		let reason = result ? result.errors[0] : `「${ZB.features.get("sync").label}」目前關閉。到 設定 → ZotMax → 功能 打開它。`;
		throw failure("write", reason, item);
	}

	/** The IDs selected in the library. */
	function selected(win) {
		try {
			return win.ZoteroPane.getSelectedItems(true);
		}
		catch (e) {
			// The main window is gone
			return [];
		}
	}

	/** The student has selected another paper in the half minute a lookup takes: none of the IDs in from. */
	function goneOn(win, from) {
		let now = selected(win);
		return !!now.length && !now.some(id => from.includes(id));
	}

	/** Show the item in the library behind the start window; a PDF being read stays on screen, and so does a paper the student has gone on to. */
	function select(win, item, from) {
		try {
			if (goneOn(win, [item.id, ...from])) return;
			if (win.Zotero_Tabs.selectedType === "library") Promise.resolve(win.ZoteroPane.selectItem(item.id)).catch(e => Zotero.logError(e));
		}
		catch (e) {
			// The main window is gone
		}
	}

	/**
	 * One paper, one note: { path } | { item } | { practice: true }. onStep(step, state, detail): "import" | "lookup" |
	 * "write", each "now" | "done" | "skipped" | "failed"; the first call has preparePlace()'s result as its detail.
	 * Resolves to { item, noMetadata, remark (write()), note (main.noteLinks), place }. Throws with .code "place" | "import" | "write",
	 * and .item when the paper is in Zotero already (make({ item }) tries the rest again).
	 */
	async function make(win, source, { onStep } = {}) {
		let tell = (step, state, detail) => {
			try {
				if (onStep) onStep(step, state, detail);
			}
			catch (e) {
				// The window closed; the note is still made
			}
		};
		let before = selected(win);
		let where = await preparePlace();
		let step = "import";
		let item = null;
		try {
			tell("import", source.item ? "skipped" : "now", where);
			if (source.practice) {
				item = await importPractice();
				tell("import", "done");
				tell("lookup", "done");
			}
			else {
				item = source.item ? current(source.item) : await importPDF(win, source.path);
				before.push(item.id);
				if (!source.item) tell("import", "done");
				step = "lookup";
				if (item.isRegularItem()) tell("lookup", "skipped");
				else item = await referenceOf(item, tell, () => goneOn(win, before));
				before.push(item.id);
			}
			select(win, item, before);
			step = "write";
			tell("write", "now");
			let remark = await write(item);
			await adopting.get(item.id);
			tell("write", "done");
			item = current(item);
			return { item, noMetadata: noMetadata(item), remark, note: await ZB.main.noteLinks(item), place: where };
		}
		catch (e) {
			tell(step, "failed", e);
			// A DOMException has a code too, a number
			throw typeof e.code === "string" ? e : failure(step === "write" ? "write" : "import", e.message || String(e), item);
		}
	}

	// ---------- afterwards ----------

	function attachmentOf(item) {
		return item.isRegularItem() ? Zotero.Items.get(item.getAttachments()).find(isPDF) || null : item;
	}

	/** What the start window shows of a paper: { title, byline, abstract, highlights, noMetadata, scanned (no text to highlight) }. */
	async function preview(item) {
		item = current(item);
		let title = item.getField("title");
		if (!item.isRegularItem()) return { title, byline: "", abstract: "", highlights: item.getAnnotations().length, noMetadata: true, scanned: false };
		let data = await ZB.adapter.extractItemData(item, { checkFullText: true });
		return {
			title,
			// core.byline() is Markdown: the journal is in italics
			byline: ZB.core.byline(data).replace(/\*/g, ""),
			abstract: data.abstract,
			highlights: data.attachments.flatMap(a => a.annotations).filter(a => ["highlight", "underline"].includes(a.type)).length,
			noMetadata: noMetadata(item),
			scanned: data.fullTextStatus === "none",
		};
	}

	/**
	 * Open the paper's PDF in Zotero's reader, with the side pane open at ZotMax: the window that asks for this
	 * says to press 「同步」 there (sidepanel.reveal()).
	 * Resolves to false when there is no PDF to open.
	 */
	async function openPDF(win, item) {
		let pdf = attachmentOf(current(item));
		if (!pdf) return false;
		win = win && !win.closed ? win : Zotero.getMainWindow();
		if (!(await pdf.getFilePathAsync())) {
			// Not on this computer: Zotero downloads it, or says why it can't
			await win.ZoteroPane.viewAttachment(pdf.id);
			return !!(await pdf.getFilePathAsync());
		}
		await Zotero.Reader.open(pdf.id, null, { window: win });
		win.focus();
		await ZB.sidepanel.reveal(win);
		return true;
	}

	function shutdown() {
		live = false;
	}

	return { init, candidate, paperOf, pickPDF, place, preparePlace, make, lookUpAgain, preview, openPDF, current, shutdown, runtime, obsidianFolders, vaultPaths };
});
