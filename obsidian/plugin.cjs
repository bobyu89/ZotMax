/*
 * ZotMax for Obsidian: evidence notes, claims and the next step, in a panel beside the note being read.
 *
 * scripts/build.mjs puts content/records.js in front of this file as `Records`; the file format lives there and is
 * the same one ZotMax in Zotero reads and writes. No network, no AI, no dependency besides Obsidian's own API.
 *
 *   Texts      both languages; the panel follows Obsidian's language, or the one chosen in the settings
 *   Store      what the vault holds: records, literature notes, projects (rebuilt from the files, never written)
 *   Local      what belongs to this computer: the last project and unsaved drafts (Obsidian's local storage, not the vault)
 *   Selection  the passage selected in a note: reading view, live preview (also inside a callout) and source mode
 *   Panel      the pages: home, a form for each kind of record, a name, a link to a Zotero collection
 *
 * Obsidian's own classes keep their state in fields with common names (selection, scope, containerEl …), so nothing
 * of ours lives on them: the view only holds a Panel.
 */
const obsidian = require("obsidian");
const { Plugin, ItemView, Modal, Menu, Scope, Notice, MarkdownView, PluginSettingTab, Setting, TFile, Keymap, Platform, setIcon, normalizePath } = obsidian;

const VIEW = "zotmax-evidence";
const ICON = "quote";
/** How many rows a section lists before 「還有 n 筆」. */
const LIMIT = { next: 3, claim: 6, evidence: 20, idea: 3, pick: 40 };

// ── Texts ───────────────────────────────────────────────────────────────

// "one|many": the first number decides. {0}, {1} are filled in by t().
const TEXT = {
	"zh-TW": {
		title: "證據與主張",
		openPanel: "打開證據與主張", capture: "把選取的文字存成證據摘記", addClaim: "寫主張", addNext: "寫下我的下一步", addIdea: "寫下想法",
		menuCapture: "存成證據摘記",
		loading: "正在讀取筆記…",
		project: "研究專案", pickProject: "選一個研究專案", projectMenu: "研究專案的選項",
		noProjectYet: "在上面選一個研究專案，就會看到它的下一步、主張、證據摘記和想法。",
		selfMade: "{0}（自建）", inZotero: "{0}（Zotero）", inGroup: "{0}（群組 {1}）", gone: "{0}（Zotero 裡已沒有）",
		captureHint: "在文獻筆記裡選一段文字，再按這裡。",
		selected: "選到：{0}",
		noNote: "先打開一篇文獻筆記，選一段文字，再按一次。",
		noSelection: "還沒選到原文。在文獻筆記裡用滑鼠選一段，再按一次。",
		next: "我的下一步", claims: "主張", evidence: "證據摘記", ideas: "想法",
		done: "做完了：{0}",
		more: "還有 {0} 筆",
		noEvidenceYet: "一段原文，加上自己的一句話。",
		noClaimYet: "先存幾段證據摘記，再用它們寫主張。",
		search: "搜尋證據摘記", notFound: "沒有符合的證據摘記。",
		noPaper: "沒有連到文獻",
		page: "第\u00a0{0}\u00a0頁", pdf: "PDF", item: "Zotero", toPdf: "回到 PDF", toItem: "在 Zotero 開啟",
		retracted: "已撤稿", check: "要回查",
		checkRetracted: "引用的文獻已撤稿：{0}", checkMissing: "引用的證據摘記找不到了", handled: "我處理好了", handledDone: "記下了。「已撤稿」的標示會留著。",
		checkElsewhere: "其他研究專案有主張要回查：",
		missing: "找不到的證據摘記",
		copies: "同一則有 {0} 個檔案", openCopy: "打開另一份：{0}",
		newer: "有 {0} 則筆記是比較新的 ZotMax 寫的，這裡讀不到。請更新外掛：在 Zotero 的 設定 → ZotMax → 同步 → 筆記資料夾 按「更新 Obsidian 外掛」。",
		table: "用表格看", tableName: "證據摘記與主張",
		tableType: "類型", tableText: "我的一句話", tablePaper: "文獻", tablePage: "頁碼", tableNote: "筆記", tableAll: "全部",
		tableOff: "表格要用 Obsidian 1.9 以後的「資料庫」核心外掛。到 設定 → 核心外掛程式 打開它，再按一次。",
		options: "選項", edit: "修改", openNote: "打開筆記", openPaper: "打開文獻筆記", trash: "移到垃圾桶…",
		back: "返回", save: "儲存", discard: "丟掉草稿", cancel: "取消", undo: "復原",
		saved: "已存到「{0}」", changed: "改好了", trashed: "已移到垃圾桶", discarded: "草稿丟掉了",
		draft: "還沒存：{0}", draftBack: "上次沒存完的內容還在。",
		newPassage: "原文換成新選的這一段了，你寫的字還在。", already: "這一段存過了，下面是你當時寫的。",
		saveKey: "{0} + Enter",
		saveEvidence: "存成證據摘記", editEvidence: "修改證據摘記", editClaim: "修改主張", editNext: "修改下一步", editIdea: "修改想法",
		evidenceLabel: "這段能支持什麼？有什麼限制？", claimLabel: "我敢寫的一句話", nextLabel: "下次打開，第一件能動手做的事", ideaLabel: "想到什麼就寫什麼",
		claimHint: "寫到證據撐得住的範圍，也寫出還不能推論什麼。",
		noSource: "這段不是從文獻筆記選的，存好後沒有回到 PDF 的連結。",
		notHighlight: "這段不是你在 PDF 上的劃線。如果是 AI 寫的，不能當原文：先回 PDF 找到那一段，再存。",
		retractedPaper: "這篇已撤稿。先讀撤稿說明，再決定要不要用。",
		saveTo: "存到哪個研究專案",
		severalProjects: "這篇在好幾個研究專案裡，先選要存到哪一個。",
		unknownProject: "這篇在 Zotero 的分類「{0}」，這裡還沒有。先選要存到哪一個；在 Zotero 重新同步一次，這裡就會列出來。",
		chooseEvidence: "用到的證據摘記", others: "也找其他研究專案", role: "和主張的關係", notUsed: "沒用到",
		roles: "支持：結果同方向。反駁：結果相反。間接：對象或測量不同，只能參考。不能比較：不能放在一起看。",
		noEvidence: "這個研究專案還沒有證據摘記。先在文獻筆記裡選一段文字，存成證據摘記。",
		dropped: "有 {0} 筆引用的證據摘記找不到了，儲存後會從這句主張拿掉。",
		needText: "先寫一句自己的話，再儲存。", needProject: "先選一個研究專案，再儲存。", needEvidence: "至少選一筆證據摘記，標出它和主張的關係。",
		stepIn: "寫在這則筆記裡：{0}", stepGone: "這一步在別的地方做完或改過了，這次沒有存。要留下這句話，複製後寫成新的下一步。",
		editedElsewhere: "這則筆記在別的地方改過，現在寫的是「{0}」。再按一次「儲存」，就換成你這裡寫的。",
		failed: "還沒存：{0}。你寫的字還在，確認筆記資料夾可以寫入後再按一次。",
		failedAction: "沒有完成：{0}",
		trashTitle: "移到垃圾桶？", quoted: "「{0}」", trashCited: "有 {0} 句主張引用這筆證據摘記，移走後會標「要回查」：", trashCopy: "只會移走這一個檔案，同一則的另一個檔案會留著。", trashOk: "移到垃圾桶",
		nameTitle: "先幫研究取個名字", nameLabel: "研究專案的名稱", nameHint: "之後可以改，也可以接到 Zotero 分類。", create: "建立",
		connectFirst: "這裡還沒有 Zotero 的分類清單。在 Zotero 用 ZotMax 把一篇文獻同步到這個資料夾，你的分類就會列出來。",
		orName: "也可以先自己取一個名字，之後再接到 Zotero 分類。",
		addProject: "新增研究專案…", newProject: "新增研究專案", rename: "改名…", renameTitle: "改名", nameTaken: "已經有同名的研究專案了。",
		connect: "接到 Zotero 分類…", connectTitle: "接到 Zotero 分類", connectTo: "Zotero 分類", pickCollection: "選一個分類",
		connectText: "「{0}」的 {1} 筆筆記會改放到 Zotero 分類「{2}」。你寫的內容不變。", connectOk: "改放過去", connected: "{0} 筆筆記改放到「{1}」了",
		connectPart: "{0} 筆改好了，{1} 筆沒改成，還在原來的研究專案。再按一次就會繼續。",
		settingLanguage: "語言", settingLanguageHint: "面板和新筆記用的語言。已經存好的筆記不會變。",
		languageAuto: "跟著 Obsidian", languageZh: "中文", languageEn: "English",
	},
	"en-US": {
		title: "Evidence and claims",
		openPanel: "Open evidence and claims", capture: "Save selected text as evidence note", addClaim: "Write a claim", addNext: "Write my next step", addIdea: "Write an idea",
		menuCapture: "Save as evidence note",
		loading: "Reading your notes…",
		project: "Research project", pickProject: "Choose a research project", projectMenu: "Research project options",
		noProjectYet: "Choose a research project above to see its next steps, claims, evidence notes and ideas.",
		selfMade: "{0} (made here)", inZotero: "{0} (Zotero)", inGroup: "{0} (group {1})", gone: "{0} (no longer in Zotero)",
		captureHint: "Select a passage in a literature note first.",
		selected: "Selected: {0}",
		noNote: "Open a literature note, select a passage, then try again.",
		noSelection: "No passage selected yet. Select the paper's own words in a literature note with the mouse, then try again.",
		next: "My next step", claims: "Claims", evidence: "Evidence notes", ideas: "Ideas",
		done: "Done: {0}",
		more: "{0} more",
		noEvidenceYet: "A passage of a paper, and a sentence of your own.",
		noClaimYet: "Save a few evidence notes first, then build a claim on them.",
		search: "Search evidence notes", notFound: "No evidence note matches.",
		noPaper: "No paper attached",
		page: "p.\u00a0{0}", pdf: "PDF", item: "Zotero", toPdf: "Back to the PDF", toItem: "Open in Zotero",
		retracted: "Retracted", check: "To check",
		checkRetracted: "It cites a retracted paper: {0}", checkMissing: "An evidence note it cites can't be found", handled: "I've dealt with it", handledDone: "Noted. The “Retracted” label stays.",
		checkElsewhere: "Claims to check in other research projects:",
		missing: "Evidence note not found",
		copies: "{0} files of this note", openCopy: "Open the other copy: {0}",
		newer: "{0} note was written by a newer ZotMax and can't be read here. Update the plugin: in Zotero, Settings → ZotMax → Sync → Notes folder, press “Update the Obsidian plugin”.|{0} notes were written by a newer ZotMax and can't be read here. Update the plugin: in Zotero, Settings → ZotMax → Sync → Notes folder, press “Update the Obsidian plugin”.",
		table: "View as a table", tableName: "Evidence and claims",
		tableType: "Type", tableText: "My sentence", tablePaper: "Paper", tablePage: "Page", tableNote: "Note", tableAll: "All",
		tableOff: "The table needs the core plugin “Bases” of Obsidian 1.9 or later. Turn it on in Settings → Core plugins, then try again.",
		options: "Options", edit: "Edit", openNote: "Open the note", openPaper: "Open the literature note", trash: "Move to trash…",
		back: "Back", save: "Save", discard: "Discard draft", cancel: "Cancel", undo: "Undo",
		saved: "Saved to “{0}”", changed: "Changes saved", trashed: "Moved to trash", discarded: "Draft discarded",
		draft: "Not saved yet: {0}", draftBack: "Your unsaved text is still here.",
		newPassage: "The passage is now the one you just selected. Your own text is still here.", already: "You saved this passage before. This is what you wrote.",
		saveKey: "{0} + Enter",
		saveEvidence: "Save as evidence note", editEvidence: "Edit evidence note", editClaim: "Edit claim", editNext: "Edit next step", editIdea: "Edit idea",
		evidenceLabel: "What does this passage support? What are its limits?", claimLabel: "A sentence I can stand behind", nextLabel: "The first thing to do next time", ideaLabel: "Whatever comes to mind",
		claimHint: "Go only as far as the evidence does, and say what can't be concluded yet.",
		noSource: "This passage isn't from a literature note, so there will be no link back to a PDF.",
		notHighlight: "This passage isn't one of your highlights in the PDF. If AI wrote it, it isn't the paper's own words: find the passage in the PDF first, then save that.",
		retractedPaper: "This paper has been retracted. Read the notice before you decide to use it.",
		saveTo: "Which research project is it for?",
		severalProjects: "This paper is in several research projects. Choose where to save.",
		unknownProject: "In Zotero this paper is in the collection “{0}”, which isn't listed here yet. Choose where to save; syncing again in Zotero will add it to the list.",
		chooseEvidence: "Evidence notes behind it", others: "Also search other research projects", role: "How it bears on the claim", notUsed: "Not used",
		roles: "Supports: same direction. Contradicts: opposite result. Indirect: different population or measure, use with care. Not comparable: can't be read together.",
		noEvidence: "This research project has no evidence notes yet. Select a passage in a literature note and save it as an evidence note first.",
		dropped: "{0} evidence note it cites can't be found and will be removed from this claim when you save.|{0} evidence notes it cites can't be found and will be removed from this claim when you save.",
		needText: "Write a sentence of your own first, then save.", needProject: "Choose a research project first, then save.", needEvidence: "Choose at least one evidence note and say how it bears on the claim.",
		stepIn: "Written in this note: {0}", stepGone: "This step was finished or changed somewhere else, so nothing was saved. To keep your sentence, copy it into a new next step.",
		editedElsewhere: "This note was edited somewhere else and now says “{0}”. Press “Save” again to replace that with what you wrote here.",
		failed: "Not saved yet: {0}. Your text is still here; check that the notes folder can be written to, then try again.",
		failedAction: "That didn't work: {0}",
		trashTitle: "Move to trash?", quoted: "“{0}”", trashCited: "{0} claim cites this evidence note and will be marked “To check”:|{0} claims cite this evidence note and will be marked “To check”:", trashCopy: "Only this file goes; the other file of this note stays.", trashOk: "Move to trash",
		nameTitle: "Give your research a name", nameLabel: "Name of the research project", nameHint: "You can rename it later, or link it to a Zotero collection.", create: "Create",
		connectFirst: "The list of your Zotero collections isn't here yet. In Zotero, sync any paper to this folder with ZotMax, and your collections will be listed.",
		orName: "Or give it a name of your own now, and link it to a Zotero collection later.",
		addProject: "New research project…", newProject: "New research project", rename: "Rename…", renameTitle: "Rename", nameTaken: "There is already a research project with this name.",
		connect: "Link to a Zotero collection…", connectTitle: "Link to a Zotero collection", connectTo: "Zotero collection", pickCollection: "Choose a collection",
		connectText: "{1} note in “{0}” will move to the Zotero collection “{2}”. What you wrote does not change.|{1} notes in “{0}” will move to the Zotero collection “{2}”. What you wrote does not change.", connectOk: "Move them", connected: "{0} note moved to “{1}”|{0} notes moved to “{1}”",
		connectPart: "{0} moved, {1} could not be changed and are still in the old research project. Try again to continue.",
		settingLanguage: "Language", settingLanguageHint: "For the panel and for new notes. Notes you already saved don't change.",
		languageAuto: "Same as Obsidian", languageZh: "中文", languageEn: "English",
	},
};

/** Obsidian's interface language, as one of ours. */
function hostLanguage() {
	let code = typeof obsidian.getLanguage === "function" ? obsidian.getLanguage() : window.localStorage.getItem("language") || navigator.language;
	return /^zh/i.test(code || "") ? "zh-TW" : "en-US";
}

function translate(lang, key, values) {
	let forms = TEXT[lang][key].split("|");
	let count = values.find(v => typeof v === "number");
	return Records.fill(forms.length > 1 && count !== 1 ? forms[1] : forms[0], ...values);
}

// ── Store: what the vault holds ─────────────────────────────────────────

/** "groups/12/ABCD" → "groups/12" */
const libraryOf = key => key.replace(/\/(?:collections\/)?[^/]+$/, "");
const itemLink = source => `zotero://select/${libraryOf(source)}/items/${source.slice(source.lastIndexOf("/") + 1)}`;
const isPdf = uri => /^zotero:\/\/open/.test(uri);
const list = value => (Array.isArray(value) ? value : value ? [value] : []).map(String);

class Store {
	constructor(plugin) {
		this.plugin = plugin;
		this.app = plugin.app;
		this.ready = false;
		/** path → { file, mtime, record } of every note that is a record, also one the cache doesn't know yet */
		this.files = new Map();
		this.papers = new Map();
		this.records = [];
		this.newer = [];
		this.zotero = [];
		this.projects = new Map();
		this.running = null;
	}

	/** Has Obsidian read every note once? Until then a record or a paper could still be missing. */
	indexed() {
		return this.app.vault.getMarkdownFiles().every(f => this.app.metadataCache.getFileCache(f));
	}

	/** Reads what changed. Calls while one is running share the next run. */
	refresh() {
		if (this.running) {
			this.again = this.again || this.running.then(() => {
				this.again = null;
				return this.refresh();
			});
			return this.again;
		}
		this.running = this.scan().finally(() => {
			this.running = null;
		});
		return this.running;
	}

	async scan() {
		let { vault, metadataCache } = this.app;
		let papers = new Map();
		let seen = new Set();
		for (let file of vault.getMarkdownFiles()) {
			let cache = metadataCache.getFileCache(file);
			let fm = cache && cache.frontmatter;
			if (fm && Records.PAPER.test(fm.zotero_key || "") && !papers.has(fm.zotero_key)) {
				papers.set(fm.zotero_key, {
					key: fm.zotero_key, file, authors: list(fm.authors), year: fm.year, collections: list(fm.collections),
					retracted: fm.retraction === "retracted",
				});
			}
			// Properties Obsidian can't read (Git's conflict marks in them, a stray colon): records.js still can
			let unread = cache && !fm && file.path.startsWith(`${Records.FOLDER}/`);
			if (!unread && (cache ? !(fm && fm.zm_version) : !this.files.has(file.path))) continue;
			seen.add(file.path);
			let known = this.files.get(file.path);
			if (known && known.file === file && known.mtime === file.stat.mtime) continue;
			try {
				this.put(file, await vault.cachedRead(file));
			}
			catch (e) {
				// Gone or unreadable meanwhile: the next change brings it back
				console.error("ZotMax", file.path, e);
			}
		}
		for (let [path, { file }] of [...this.files]) {
			// Not one that was saved while this scan was reading: it is in the vault, and the cache doesn't know it yet
			if (!seen.has(path) && (!vault.getAbstractFileByPath(path) || metadataCache.getFileCache(file))) this.files.delete(path);
		}
		this.papers = papers;
		let source = vault.getAbstractFileByPath(Records.PROJECTS);
		this.zotero = source instanceof TFile ? Records.parseProjects(await vault.cachedRead(source).catch(() => "")) : [];
		this.link();
	}

	/** A file as just read or written. */
	put(file, text) {
		let record = Records.parse(text);
		if (record) this.files.set(file.path, { file, mtime: file.stat.mtime, record });
		else this.files.delete(file.path);
	}

	/** The lists the panel shows, from the files read so far. */
	link() {
		let all = [...this.files.values()].map(({ file, record }) => Object.assign({}, record, { file }));
		this.newer = all.filter(r => r.newer);
		this.records = Records.unique(all.filter(r => !r.newer), (a, b) => b.time - a.time || b.file.stat.mtime - a.file.stat.mtime)
			.sort((a, b) => b.time - a.time || (a.id < b.id ? 1 : -1));
		this.byId = new Map(this.records.map(r => [r.id, r]));
		let projects = new Map(this.zotero.map(p => [p.key, Object.assign({ kind: "zotero" }, p)]));
		for (let p of this.plugin.data.projects) projects.set(p.key, { key: p.key, name: p.name, parent: "", kind: "local" });
		for (let r of this.records) {
			if (projects.has(r.project)) continue;
			let kind = r.project.startsWith("local-") ? "local" : this.zotero.length ? "gone" : "zotero";
			projects.set(r.project, { key: r.project, name: r.name || r.project, parent: "", kind });
		}
		this.projects = projects;
	}

	/** Every project as [key, label], by name; two with the same name say which is which. */
	options(language) {
		let t = (key, ...values) => translate(language, key, values);
		let names = new Map();
		for (let p of this.projects.values()) names.set(p.name, (names.get(p.name) || 0) + 1);
		return [...this.projects.values()].sort((a, b) => a.name.localeCompare(b.name, language)).map((p) => {
			let group = /^groups\/(\d+)/.exec(p.key);
			if (p.kind === "gone") return [p.key, t("gone", p.name)];
			if (names.get(p.name) < 2) return [p.key, p.name];
			return [p.key, p.kind === "local" ? t("selfMade", p.name) : group ? t("inGroup", p.name, group[1]) : t("inZotero", p.name)];
		});
	}

	name(key) {
		let p = this.projects.get(key);
		return p ? p.name : "";
	}

	/** The project's records with those of its sub-collections. */
	of(key) {
		let keys = Records.family(key, [...this.projects.values()]);
		return this.records.filter(r => keys.has(r.project));
	}

	/** What a record of a sub-collection says about where it is: the part of the name below the project shown. */
	below(record, key) {
		let name = this.name(record.project);
		let top = `${this.name(key)}/`;
		return name.startsWith(top) ? name.slice(top.length) : name;
	}

	retracted(record) {
		let paper = record && this.papers.get(record.source);
		return !!paper && paper.retracted;
	}

	cite(record) {
		let paper = this.papers.get(record.source);
		return (paper && Records.cite(paper.authors, paper.year, this.plugin.language)) || record.paper;
	}

	/** Why a claim has to be checked again: { retracted: [paper …], missing: true }, or null. */
	trouble(claim) {
		let found = claim.refs.map(ref => this.source(ref.id));
		let retracted = [...new Set(found.filter(r => this.retracted(r)).map(r => this.cite(r)))];
		let missing = found.includes(undefined);
		return retracted.length || missing ? { retracted, missing } : null;
	}

	/** An evidence note behind a claim, also one a newer ZotMax wrote: that one is there, but all we know is its name. */
	source(id) {
		let newer = this.newer.find(r => r.id === id);
		return this.byId.get(id) || (newer && Object.assign({ text: newer.file.basename, paper: "", source: "", page: "" }, newer));
	}

	citing(id) {
		return this.records.filter(r => r.type === "claim" && r.refs.some(ref => ref.id === id));
	}

	/**
	 * Where evidence from a paper goes: { key } when that is clear, else { ask: "several" | "unknown", name }. Its
	 * collections are matched by library and path; of nested ones only the deepest counts, as in Zotero.
	 */
	place(paper, last) {
		let current = this.projects.has(last) ? last : "";
		if (!paper) return { key: current };
		let library = libraryOf(paper.key);
		let known = [...this.projects.values()];
		let hits = known.filter(p => paper.collections.includes(p.name) && libraryOf(p.key) === library);
		hits = hits.filter(p => !hits.some(q => q !== p && Records.family(p.key, known).has(q.key)));
		// Another of its collections isn't in the list (renamed since the last sync): the one that is may be the wrong one
		let unknown = this.zotero.length && paper.collections.some(name => !known.some(p => p.name === name && libraryOf(p.key) === library));
		if (hits.length === 1 && !(unknown && current && !Records.family(current, known).has(hits[0].key))) return { key: hits[0].key };
		if (hits.length) {
			let near = Records.family(current, known);
			let inside = hits.filter(p => near.has(p.key));
			return inside.length === 1 ? { key: inside[0].key } : { ask: "several" };
		}
		if (paper.collections.length && this.zotero.length) return { ask: "unknown", name: paper.collections[0] };
		return { key: current };
	}

	// Writing. Every change reads the file again first (vault.process) and touches only its own lines.

	async folder(path) {
		let { vault } = this.app;
		let folder = "";
		for (let part of path.split("/")) {
			folder = folder ? `${folder}/${part}` : part;
			if (!vault.getAbstractFileByPath(folder)) {
				await vault.createFolder(folder).catch(async (e) => {
					// Made by another program meanwhile
					if (!(await vault.adapter.exists(folder))) throw e;
				});
			}
		}
	}

	async create(record, options) {
		let { vault } = this.app;
		await this.folder(Records.FOLDER);
		let text = Records.note(record, options);
		let base = `${Records.FOLDER}/${Records.fileName(record)}`;
		let path = normalizePath(`${base}.md`);
		for (let n = 2; await vault.adapter.exists(path); n++) path = normalizePath(`${base} (${n}).md`);
		let file = await vault.create(path, text);
		this.put(file, text);
		this.link();
		return file;
	}

	async change(record, rewrite) {
		let text = await this.app.vault.process(record.file, rewrite);
		this.put(record.file, text);
		this.link();
	}

	async trash(record) {
		await this.app.fileManager.trashFile(record.file);
		this.files.delete(record.file.path);
		this.link();
	}
}

// ── Selection ───────────────────────────────────────────────────────────

const LINKS = 'a[href^="zotero://open-pdf/"], a[href^="zotero://open/"]';
const elementOf = node => (node && node.nodeType === 1 ? node : node && node.parentElement);

/** The marked words of ZotMax's highlights in a rendered selection; everything selected when there are none. */
function renderedText(selection, range) {
	let item = elementOf(range.startContainer).closest("li");
	if (item && item.querySelector(LINKS)) {
		let marks = [...range.cloneContents().querySelectorAll("mark, .cm-highlight")].map(m => m.textContent).filter(s => s.trim());
		if (marks.length) return marks.join("\n");
	}
	return selection.toString();
}

/**
 * The passage selected in the note last used: { quote, uri, page, file }; quote is "" when nothing is selected, and
 * null comes back without any note. In live preview a callout is a rendered widget the editor knows nothing about, so
 * the page's own selection counts there, as in reading view.
 */
function readSelection(app, last) {
	let views = [];
	app.workspace.iterateAllLeaves((leaf) => {
		if (leaf.view instanceof MarkdownView && leaf.view.file) views.push(leaf.view);
	});
	for (let view of views) {
		let selection = view.containerEl.ownerDocument.getSelection();
		if (!selection || selection.isCollapsed || !selection.rangeCount) continue;
		let range = selection.getRangeAt(0);
		if (!view.contentEl.contains(range.commonAncestorContainer)) continue;
		let start = elementOf(range.startContainer);
		if (view.getMode() === "source" && !start.closest(".markdown-rendered, .cm-embed-block")) continue;
		let found = Records.passage(renderedText(selection, range));
		if (!found.quote) continue;
		// The link of the same item, so that the page number need not be selected with it
		let item = start.closest("li");
		let link = [...range.cloneContents().querySelectorAll(LINKS)][0] || (item && item.querySelector(LINKS));
		let href = link ? link.getAttribute("href") : "";
		let linked = link ? Records.passage(`[${link.textContent}](${href})`) : { uri: "", page: "" };
		return { quote: found.quote, uri: linked.uri, page: linked.page || found.page, file: view.file };
	}
	let view = views.find(v => v.leaf === last) || views.find(v => v.leaf === app.workspace.getMostRecentLeaf());
	if (!view) return null;
	let editor = view.getMode() === "source" ? view.editor : null;
	let found = Records.passage(editor ? editor.getSelection() : "");
	if (found.quote && !found.uri) {
		let line = Records.passage(editor.getLine(editor.getCursor("from").line));
		if (line.uri) Object.assign(found, { uri: line.uri, page: line.page });
	}
	return Object.assign(found, { file: view.file });
}

// ── Panel ───────────────────────────────────────────────────────────────

const TITLES = { evidence: ["saveEvidence", "editEvidence"], claim: ["addClaim", "editClaim"], next: ["addNext", "editNext"], idea: ["addIdea", "editIdea"] };

/** A record, or one of its steps (see Records.openSteps): the same note can be listed under both. */
const rowKey = item => (item.record ? `${item.record.id}:${item.text}` : item.id);
/** Under which name an unsaved text is kept: one for each kind, evidence notes per paper, and one per note being edited. */
const draftKey = d => (d.edit ? `edit:${d.edit}${d.step ? `:${d.step}` : ""}` : d.type === "evidence" ? `evidence:${d.source || d.paper || ""}` : d.type);
const sameRoles = d => JSON.stringify(Object.entries(d.roles || {}).sort()) === JSON.stringify(Object.entries(d.baseRoles || {}).sort());
const isDirty = d => !!d && ((d.text || "").trim() !== (d.base || "").trim() || !sameRoles(d));

class Panel {
	constructor(plugin, root) {
		this.plugin = plugin;
		this.app = plugin.app;
		this.store = plugin.store;
		this.root = root;
		/** The project shown; chosen by draw() once the notes are read */
		this.view = "";
		this.query = "";
		this.open = {};
		this.ids = 0;
		this.status = null;
		this.page = null;
		root.addClass("zotmax-panel");
		root.addEventListener("keydown", (e) => {
			if (e.key !== "Escape" || e.isComposing || !this.page) return;
			e.preventDefault();
			this.goHome();
		});
		// A form that was open with something in it comes back as it was
		let { drafts, form } = plugin.local;
		if (form && isDirty(drafts[form])) this.page = { name: "form", draft: drafts[form], back: true };
	}

	t(key, ...values) {
		return translate(this.plugin.language, key, values);
	}

	// Building blocks. data-zotmax names a control, so that a redraw can give the focus back.

	el(parent, tag, cls, text, attr) {
		let node = parent.createEl(tag, { cls: cls || "", attr: attr || {} });
		if (text) node.textContent = text;
		return node;
	}

	button(parent, cls, text, run, attr) {
		let b = this.el(parent, "button", cls, text, Object.assign({ type: "button" }, attr));
		// Not b.disabled: a disabled button loses the keyboard focus
		let busy = false;
		b.addEventListener("click", async (event) => {
			if (busy) return;
			busy = true;
			try {
				await run(event);
			}
			catch (e) {
				console.error("ZotMax", e);
				new Notice(this.t("failedAction", e.message));
			}
			finally {
				busy = false;
			}
		});
		return b;
	}

	icon(parent, icon, label, run, name) {
		let b = this.button(parent, "clickable-icon zotmax-icon", "", run, { "aria-label": label, "data-zotmax": name || icon });
		setIcon(b, icon);
		return b;
	}

	/** A quiet line that does something: 「＋ 寫主張」. */
	line(parent, icon, text, run, name) {
		let b = this.button(parent, "zotmax-plain zotmax-line", "", run, { "data-zotmax": name || text });
		setIcon(this.el(b, "span", "zotmax-line-icon", "", { "aria-hidden": "true" }), icon);
		this.el(b, "span", "", text);
		return b;
	}

	select(parent, label, options, value, name, placeholder) {
		let s = this.el(parent, "select", "dropdown", "", { "aria-label": label, "data-zotmax": name });
		if (placeholder && !value) this.el(s, "option", "", placeholder, { value: "", disabled: "", selected: "" });
		for (let [key, text] of options) this.el(s, "option", "", text, { value: key });
		s.value = value || "";
		return s;
	}

	link(parent, uri, text) {
		return this.el(parent, "a", "zotmax-link", text, { href: uri, "aria-label": this.t(isPdf(uri) ? "toPdf" : "toItem") });
	}

	/** A link to a note inside a line of text (a button would not wrap with it). */
	noteLink(parent, text, file, name) {
		let a = this.el(parent, "a", "zotmax-note-link", text, { href: "#", "data-zotmax": name });
		a.addEventListener("click", (event) => {
			event.preventDefault();
			this.openFile(file, event);
		});
		return a;
	}

	pageLink(parent, r) {
		if (!r.uri) return;
		let page = r.page || Records.pageOf(r.uri);
		this.link(parent, r.uri, isPdf(r.uri) ? (page ? this.t("page", page) : this.t("pdf")) : this.t("item"));
	}

	tag(parent, text) {
		return this.el(parent, "span", "zotmax-tag", text);
	}

	menu(event, build) {
		let menu = new Menu();
		build((title, icon, run, warning) => menu.addItem((item) => {
			item.setTitle(title).setIcon(icon).onClick(() => Promise.resolve(run()).catch((e) => {
				console.error("ZotMax", e);
				new Notice(this.t("failedAction", e.message));
			}));
			if (warning && item.setWarning) item.setWarning(true);
		}), menu);
		// From the keyboard a click has no position: open at the button
		if (event.type === "contextmenu" || event.detail) menu.showAtMouseEvent(event);
		else {
			let box = event.currentTarget.getBoundingClientRect();
			menu.showAtPosition({ x: box.left, y: box.bottom }, event.currentTarget.ownerDocument);
		}
	}

	async openFile(file, event) {
		let { workspace } = this.app;
		let there = null;
		workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView && leaf.view.file === file) there = there || leaf;
		});
		let mod = event && Keymap.isModEvent(event);
		if (there && !mod) return workspace.revealLeaf(there);
		return workspace.getLeaf(mod || false).openFile(file, { active: true });
	}

	// ── Pages

	/** Draws the current page. Everything the student has typed is in this.page.draft and in this.query, not in the DOM. */
	draw(focus) {
		let active = this.root.ownerDocument.activeElement;
		let held = focus || this.focused();
		let caret = active && !focus && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
		let scroll = this.page === this.drawn ? this.root.scrollTop : 0;
		this.drawn = this.page;
		this.shown = this.signature();
		this.root.replaceChildren();
		this.root.lang = this.plugin.language;
		let { store } = this;
		if (store.ready && !store.projects.has(this.view)) this.view = this.plugin.startProject();
		if (!store.ready) this.el(this.root, "p", "zotmax-muted", this.t("loading"), { role: "status" });
		else if (this.page) this[`${this.page.name}Page`](this.page);
		else if (!store.projects.size) this.namePage({ first: true });
		else this.home();
		this.root.scrollTop = scroll;
		let controls = [...this.root.querySelectorAll("[data-zotmax]")];
		// The control may be gone (a finished step): then the first one, so that the keyboard stays in the panel
		let target = held && (controls.find(n => n.getAttribute("data-zotmax") === held) || controls[0]);
		if (target) {
			target.focus();
			if (caret && target.setSelectionRange && target.type !== "checkbox") target.setSelectionRange(...caret);
		}
	}

	/** Everything on the home page that comes from the vault: only a change of it is worth a redraw. */
	signature() {
		let { store } = this;
		return JSON.stringify([store.ready, this.plugin.language, [...store.projects.values()], store.newer.length,
			store.records.map(r => [r.id, r.file.path, r.project, r.time, r.text, r.steps, r.refs, r.reviewed, r.quote, r.page, this.store.cite(r), store.retracted(r), (r.copies || []).length])]);
	}

	/** After the vault changed. A form is left alone: it is being written in. */
	update() {
		if (this.page) return;
		if (this.signature() !== this.shown) this.draw();
	}

	go(page, focus) {
		if (page && !this.page) this.left = { scroll: this.root.scrollTop, focus: this.focused() };
		this.page = page;
		let draft = page && page.name === "form" ? page.draft : null;
		this.plugin.setLocal({ form: draft && isDirty(draft) ? draftKey(draft) : "" });
		this.draw(focus);
	}

	/** With a message at the top, where it is seen; without one, back to where the student was in the list. */
	goHome(status) {
		this.status = status || null;
		let { scroll, focus } = (!status && this.left) || { scroll: 0, focus: "" };
		this.go(null, focus || "capture");
		this.root.scrollTop = scroll;
	}

	/** The name of the control with the keyboard focus, or "". */
	focused() {
		let active = this.root.ownerDocument.activeElement;
		return (this.root.contains(active) && active.getAttribute("data-zotmax")) || "";
	}

	/** Ctrl/⌘ + Enter. */
	press() {
		if (this.page && this.submit && !this.submit.hidden) this.submit.click();
	}

	// ── Home

	projectRow(root) {
		let row = this.el(root, "div", "zotmax-project");
		let select = this.select(row, this.t("project"), this.store.options(this.plugin.language), this.view, "project", this.t("pickProject"));
		select.addEventListener("change", () => {
			this.view = select.value;
			this.plugin.remember(this.view);
			this.query = "";
			this.open = {};
			this.status = null;
			this.draw("project");
		});
		this.icon(row, "more-horizontal", this.t("projectMenu"), event => this.menu(event, (add) => {
			let p = this.store.projects.get(this.view);
			add(this.t("addProject"), "plus", () => this.go({ name: "name" }, "name"));
			if (p && p.kind === "local") add(this.t("rename"), "pencil", () => this.go({ name: "name", key: p.key }, "name"));
			if (p && p.kind !== "zotero") add(this.t("connect"), "link", () => this.go({ name: "connect", key: p.key }, "connect"));
		}), "project-menu");
	}

	home() {
		let { root, store } = this;
		this.submit = null;
		this.projectRow(root);

		let top = this.el(root, "div", "zotmax-top");
		let capture = this.button(top, "mod-cta zotmax-wide", this.t("capture"), () => this.capture(), { "data-zotmax": "capture", "aria-describedby": "zotmax-hint" });
		// The click must not take the selection out of the note
		capture.addEventListener("mousedown", e => e.preventDefault());
		this.asking = "";
		this.hint = this.el(top, "p", "zotmax-muted zotmax-hint", "", { id: "zotmax-hint", role: "status" });
		this.showSelection();

		if (this.status) {
			let bar = this.el(root, "div", "zotmax-status", "", { role: "status" });
			this.el(bar, "span", "", this.status.text);
			if (this.status.action) this.button(bar, "zotmax-plain zotmax-link", this.status.action, this.status.run);
		}
		for (let [key, draft] of Object.entries(this.plugin.local.drafts)) {
			let what = Records.short(draft.text || this.t(TITLES[draft.type][draft.edit ? 1 : 0]), 40);
			this.line(root, "pencil", this.t("draft", what), () => this.form(draft, true), `draft:${key}`);
		}
		if (store.newer.length) this.el(root, "p", "zotmax-note", this.t("newer", store.newer.length));
		if (!this.view) {
			this.el(root, "p", "zotmax-note", this.t("noProjectYet"));
			return;
		}

		let records = store.of(this.view);
		this.steps(records);
		this.claims(records);
		this.evidence(records);
		this.ideas(records);
		if (records.length) this.line(this.el(root, "div", "zotmax-foot"), "table", this.t("table"), () => this.plugin.openTable(), "table");
	}

	/** Under the button: what is selected right now, so nobody has to guess whether it was noticed. */
	showSelection(message) {
		if (!this.hint || !this.hint.isConnected) return;
		let found = readSelection(this.app, this.plugin.lastLeaf);
		let quote = found && found.quote;
		// 「還沒選到文字…」 stays until something is selected
		this.asking = quote ? "" : message || this.asking;
		this.hint.textContent = quote ? this.t("selected", Records.short(quote, 60)) : this.asking || this.t("captureHint");
		this.hint.toggleClass("is-asking", !!this.asking);
	}

	section(title, count) {
		// Labelled by its heading: Obsidian shows a tooltip for every aria-label
		let id = `zotmax-heading-${++this.ids}`;
		let box = this.el(this.root, "section", "zotmax-section", "", { "aria-labelledby": id });
		let head = this.el(box, "h4", "zotmax-heading", title, { id });
		if (count) this.el(head, "span", "zotmax-count", String(count));
		return box;
	}

	/** The first rows of a list, then 「還有 n 筆」. */
	rows(box, name, items, limit, draw) {
		let shown = this.open[name] ? items : items.slice(0, limit);
		for (let item of shown) draw(item);
		if (items.length > shown.length) {
			this.line(box, "chevron-down", this.t("more", items.length - shown.length), () => {
				this.open[name] = true;
				this.draw(`open:${rowKey(items[shown.length])}`);
			}, `more:${name}`);
		}
	}

	/** A row: the student's words (a click opens the note), what belongs under them, and the options at the right. */
	record(box, r, text) {
		let key = rowKey(text === undefined ? r : { record: r, text });
		let row = this.el(box, "div", "zotmax-row");
		let main = this.el(row, "div", "zotmax-main");
		this.button(main, "zotmax-plain zotmax-text", text || r.text, event => this.openFile(r.file, event), { "data-zotmax": `open:${key}` });
		let options = event => this.menu(event, (add, menu) => this.options(r, add, menu, text));
		this.icon(row, "more-horizontal", this.t("options"), options, `options:${key}`);
		row.addEventListener("contextmenu", options);
		return main;
	}

	options(r, add, menu, step) {
		let paper = this.store.papers.get(r.source);
		// A step written in an idea or an evidence note, or a second one: only that line is meant, not the note
		let inside = step !== undefined && (r.type !== "next" || step !== r.text);
		add(this.t("edit"), "pencil", () => (inside ? this.editStep(r, step) : this.edit(r)));
		add(this.t("openNote"), "file-text", () => this.openFile(r.file));
		if (r.uri) add(this.t(isPdf(r.uri) ? "toPdf" : "toItem"), "external-link", () => window.open(r.uri));
		if (paper) add(this.t("openPaper"), "book-open", () => this.openFile(paper.file));
		for (let copy of r.copies || []) add(this.t("openCopy", copy.file.basename), "files", () => this.openFile(copy.file));
		if (inside) return;
		menu.addSeparator();
		add(this.t("trash"), "trash-2", () => this.trash(r), true);
	}

	/** The small line under a record: the page, the sub-collection, what is wrong with it. */
	meta(main, r, { page } = {}) {
		let copies = (r.copies || []).length;
		if (r.project === this.view && !copies && !(page && r.uri)) return;
		let line = this.el(main, "div", "zotmax-meta");
		if (page) this.pageLink(line, r);
		this.where(line, r);
		if (copies) this.el(line, "span", "", this.t("copies", copies + 1));
	}

	/** The sub-collection a record is in, with a folder in front: a bare 「跌倒」 says nothing. */
	where(line, r) {
		if (r.project === this.view) return;
		let place = this.el(line, "span", "zotmax-where");
		setIcon(this.el(place, "span", "zotmax-line-icon", "", { "aria-hidden": "true" }), "folder");
		this.el(place, "span", "", this.store.below(r, this.view));
	}

	steps(records) {
		let steps = Records.openSteps(records);
		let box = this.section(this.t("next"), steps.length > 1 ? steps.length : 0);
		this.rows(box, "next", steps, LIMIT.next, ({ record: r, text, time }) => {
			let main = this.record(box, r, text);
			let check = this.el(main.parentElement, "input", "task-list-item-checkbox zotmax-check", "", { type: "checkbox", "aria-label": this.t("done", text), "data-zotmax": `done:${rowKey({ record: r, text })}` });
			main.before(check);
			check.addEventListener("change", () => this.finish(r, text, check));
			let line = this.el(main, "div", "zotmax-meta");
			this.el(line, "span", "", this.date(time));
			this.where(line, r);
		});
		this.line(box, "plus", this.t("addNext"), () => this.form({ type: "next" }), "add:next");
	}

	date(time) {
		if (!time) return "";
		let d = new Date(time);
		let year = d.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
		// 3/4 is April in some countries: English names the month
		return d.toLocaleDateString(this.plugin.language, { year, month: this.plugin.language === "zh-TW" ? "numeric" : "short", day: "numeric" });
	}

	async finish(r, text, check) {
		check.disabled = true;
		let set = async (done) => {
			await this.store.change(r, file => Records.tick(file, text, done));
			this.status = done ? { text: this.t("done", Records.short(text, 40)), action: this.t("undo"), run: () => set(false) } : null;
			this.draw("add:next");
		};
		try {
			await set(true);
		}
		catch (e) {
			check.disabled = false;
			check.checked = false;
			new Notice(this.t("failedAction", e.message));
		}
	}

	claims(records) {
		let { store } = this;
		let waiting = r => (store.trouble(r) && !r.reviewed ? 1 : 0);
		let claims = records.filter(r => r.type === "claim").sort((a, b) => waiting(b) - waiting(a));
		let box = this.section(this.t("claims"), claims.length);
		this.rows(box, "claim", claims, LIMIT.claim, (r) => {
			let main = this.record(box, r);
			let refs = this.el(main, "ul", "zotmax-refs");
			for (let ref of r.refs) {
				let source = store.source(ref.id);
				let item = this.el(refs, "li");
				this.el(item, "span", "zotmax-role", Records.words(this.plugin.language)[ref.role]);
				if (!source) {
					this.el(item, "span", "", this.t("missing"));
					continue;
				}
				// The paper says at a glance how many studies stand behind the sentence; what I wrote about it is in the tooltip
				let page = source.page && this.t("page", source.page);
				let where = [store.cite(source), page].filter(Boolean).join(Records.words(this.plugin.language).comma);
				let link = this.noteLink(item, where || Records.short(source.text, 40), source.file, `ref:${r.id}:${ref.id}`);
				if (where) link.setAttribute("aria-label", `${where}: ${source.text}`);
				if (store.retracted(source)) this.tag(item, this.t("retracted"));
			}
			this.meta(main, r);
			if (waiting(r)) this.checking(main, r);
		});
		if (store.records.some(r => r.type === "evidence")) this.line(box, "plus", this.t("addClaim"), () => this.form({ type: "claim" }), "add:claim");
		else this.el(box, "p", "zotmax-muted", this.t("noClaimYet"));

		let here = new Set(records.map(r => r.project));
		let elsewhere = [...new Set(store.records.filter(r => r.type === "claim" && !here.has(r.project) && waiting(r)).map(r => r.project))];
		if (elsewhere.length) {
			let line = this.el(box, "p", "zotmax-muted zotmax-elsewhere", this.t("checkElsewhere"));
			for (let key of elsewhere) this.button(line, "zotmax-plain zotmax-link", store.name(key), () => this.show(key), { "data-zotmax": `check:${key}` });
		}
	}

	checking(main, r) {
		let { retracted, missing } = this.store.trouble(r);
		let box = this.el(main, "div", "zotmax-checking");
		this.tag(box, this.t("check"));
		if (retracted.length) this.el(box, "span", "", this.t("checkRetracted", retracted.join(this.plugin.language === "zh-TW" ? "、" : ", ")));
		if (missing) this.el(box, "span", "", this.t("checkMissing"));
		this.button(box, "zotmax-plain zotmax-link", this.t("handled"), async () => {
			let now = new Date();
			let day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, "0")).join("-");
			await this.store.change(r, file => Records.revise(file, { reviewed: day }, { lang: this.plugin.language }));
			this.status = retracted.length ? { text: this.t("handledDone") } : null;
			this.draw("add:claim");
		}, { "data-zotmax": `handled:${r.id}` });
	}

	show(key) {
		this.view = key;
		this.plugin.remember(key);
		this.status = null;
		this.open = {};
		this.draw("project");
	}

	evidence(records) {
		let all = records.filter(r => r.type === "evidence");
		let box = this.section(this.t("evidence"), all.length);
		if (!all.length) {
			this.el(box, "p", "zotmax-muted", this.t("noEvidenceYet"));
			return;
		}
		if (all.length > 5) {
			let search = this.search(box, (value) => {
				this.query = value;
				fill();
			}, "search");
			search.value = this.query;
		}
		let results = this.el(box, "div");
		let fill = () => {
			results.replaceChildren();
			let hits = all.filter(r => this.matches(r, this.query));
			if (this.query.trim() && !hits.length) this.el(results, "p", "zotmax-muted", this.t("notFound"));
			let shown = this.open.evidence ? hits : hits.slice(0, LIMIT.evidence);
			for (let [paper, notes] of this.byPaper(shown)) {
				let group = this.el(results, "div", "zotmax-paper");
				this.paperName(group, paper, notes[0]);
				for (let r of notes) {
					let main = this.record(group, r);
					if (r.quote) this.el(main, "div", "zotmax-quote", this.t("quoted", r.quote));
					this.meta(main, r, { page: true });
				}
			}
			if (hits.length > shown.length) {
				this.line(results, "chevron-down", this.t("more", hits.length - shown.length), () => {
					this.open.evidence = true;
					this.draw(`open:${rowKey(hits[shown.length])}`);
				}, "more:evidence");
			}
		};
		fill();
	}

	search(box, changed, name) {
		let wrap = this.el(box, "div", "search-input-container zotmax-search");
		let input = this.el(wrap, "input", "", "", { type: "search", enterkeyhint: "search", spellcheck: "false", placeholder: this.t("search"), "aria-label": this.t("search"), "data-zotmax": name });
		input.addEventListener("input", () => changed(input.value));
		return input;
	}

	matches(r, query) {
		let text = [r.text, r.quote, this.store.cite(r), r.page].join("\n").toLowerCase();
		return query.toLowerCase().split(/\s+/).every(word => text.includes(word));
	}

	/** [paper, notes] in the order of the newest note of each. */
	byPaper(records) {
		let groups = new Map();
		for (let r of records) {
			let paper = r.source || this.store.cite(r);
			groups.set(paper, [...(groups.get(paper) || []), r]);
		}
		return groups;
	}

	paperName(group, key, r) {
		let paper = this.store.papers.get(key);
		let name = this.store.cite(r) || (paper && paper.file.basename) || this.t("noPaper");
		let line = this.el(group, "div", "zotmax-paper-name");
		if (paper) this.button(line, "zotmax-plain", name, event => this.openFile(paper.file, event), { "aria-label": `${this.t("openPaper")}: ${name}`, "data-zotmax": `paper:${key}` });
		else this.el(line, "span", "", name);
		if (this.store.retracted(r)) this.tag(line, this.t("retracted"));
	}

	ideas(records) {
		let ideas = records.filter(r => r.type === "idea");
		let box = this.section(this.t("ideas"), ideas.length);
		this.rows(box, "idea", ideas, LIMIT.idea, r => this.meta(this.record(box, r), r));
		this.line(box, "plus", this.t("addIdea"), () => this.form({ type: "idea" }), "add:idea");
	}

	async trash(r) {
		// Another file of this note takes its place: no claim loses its evidence
		let more = (r.copies || []).length;
		let claims = r.type === "evidence" && !more ? this.store.citing(r.id) : [];
		let sure = await ask(this.app, {
			title: this.t("trashTitle"), text: [this.t("quoted", Records.short(r.text, 60)), more ? this.t("trashCopy") : claims.length ? this.t("trashCited", claims.length) : ""],
			items: claims.map(c => Records.short(c.text, 60)), ok: this.t("trashOk"), cancel: this.t("cancel"),
		});
		if (!sure) return;
		await this.store.trash(r);
		this.plugin.dropDraft(`edit:${r.id}`);
		this.goHome({ text: this.t("trashed") });
	}

	// ── Forms

	/** 「把選取的文字存成證據摘記」, from the button, the command or the note's menu. */
	async capture() {
		let { store } = this;
		if (!store.ready) return;
		let found = readSelection(this.app, this.plugin.lastLeaf);
		if (!found || !found.quote) {
			let message = this.t(found ? "noSelection" : "noNote");
			if (this.page) new Notice(message);
			else this.showSelection(message);
			return;
		}
		// 重點 shows a long highlight cut off with 「…」; the same note has it whole further down
		if (found.quote.endsWith("…") && /[?&]annotation=/.test(found.uri)) {
			let whole = (await this.app.vault.cachedRead(found.file)).split("\n").filter(l => l.includes(`(${found.uri})`)).map(l => Records.passage(l).quote)
				.sort((a, b) => b.length - a.length)[0];
			if (whole) found.quote = whole;
		}
		let fm = (this.app.metadataCache.getFileCache(found.file) || {}).frontmatter || {};
		// A full-text note belongs to the paper of its literature note
		let source = [fm.zotero_key, fm.fulltext_of].find(k => Records.PAPER.test(k || "")) || "";
		let paper = store.papers.get(source);
		let place = !paper && store.projects.has(fm.zm_project) ? { key: fm.zm_project } : store.place(paper, this.view || this.plugin.local.last);
		let uri = found.uri || (source ? itemLink(source) : "");
		let annotation = (/[?&]annotation=([A-Z0-9]+)/.exec(uri) || [])[1] || "";
		// Letters and digits only: rendered, a passage has lost the * and _ that the PDF's text (saved in Zotero) still has
		let bare = text => text.replace(/[^\p{L}\p{N}]/gu, "");
		let old = store.records.find(r => r.type === "evidence" && r.source === source && r.uri === uri && bare(r.quote) === bare(found.quote));
		if (old) return this.edit(old, this.t("already"));
		let draft = {
			type: "evidence", project: place.key || "", text: "", quote: found.quote, uri, page: found.page, annotation, source,
			paper: (paper && Records.cite(paper.authors, paper.year, this.plugin.language)) || (paper || !source ? found.file.basename : ""),
			unsure: !!paper && !found.uri && found.file === paper.file, ask: place.ask || "", askName: place.name || "",
		};
		// The same paper with something typed already: the student is choosing a better passage
		let kept = this.page && this.page.name === "form" && draftKey(this.page.draft) === draftKey(draft) ? this.page.draft : this.plugin.local.drafts[draftKey(draft)];
		if (kept && isDirty(kept)) {
			let same = kept.quote === draft.quote;
			return this.form(Object.assign(draft, { text: kept.text, project: kept.project || draft.project, ask: kept.project ? "" : draft.ask }), same, same ? "" : this.t("newPassage"));
		}
		this.form(draft);
	}

	edit(r, message) {
		let kept = this.plugin.local.drafts[`edit:${r.id}`];
		if (kept) return this.form(kept, true);
		let roles = Object.fromEntries(r.refs.map(ref => [ref.id, ref.role]));
		this.form({
			type: r.type, edit: r.id, project: r.project, text: r.text, base: r.text, quote: r.quote, uri: r.uri, page: r.page, source: r.source,
			annotation: r.annotation, paper: this.store.cite(r), roles, baseRoles: Object.assign({}, roles),
		}, false, message);
	}

	editStep(r, step) {
		let draft = { type: "next", edit: r.id, step, project: r.project, text: step, base: step };
		let kept = this.plugin.local.drafts[draftKey(draft)];
		this.form(kept || draft, !!kept);
	}

	/** Opens a form: a new one continues the unsaved text of its kind. */
	form(draft, back, message) {
		if (!draft.edit && !draft.quote) {
			let kept = this.plugin.local.drafts[draftKey(draft)];
			if (kept && isDirty(kept)) [draft, back] = [kept, true];
		}
		// The note it was changing is gone: what was typed can still become a new one
		if (draft.edit && !this.store.byId.has(draft.edit)) {
			this.plugin.dropDraft(draftKey(draft));
			draft = Object.assign({}, draft, { edit: "", step: "", base: "", baseRoles: {} });
		}
		if (!this.store.projects.has(draft.project)) draft.project = draft.ask ? "" : this.view;
		if (draft.type === "claim" && !draft.roles) draft.roles = {};
		let page = { name: "form", draft, back, message };
		if (this.store.projects.size) this.go(page, "text");
		else this.go({ name: "name", first: true, then: page }, "name");
	}

	header(title) {
		let head = this.el(this.root, "div", "zotmax-header");
		this.icon(head, "arrow-left", this.t("back"), () => this.goHome(), "back");
		this.el(head, "h4", "zotmax-heading", title);
	}

	field(label, id) {
		let box = this.el(this.root, "div", "zotmax-field");
		this.el(box, "label", "", label, { for: id });
		return box;
	}

	formPage(page) {
		let { root, store } = this;
		let { draft } = page;
		let message = null;
		let keep = () => {
			this.plugin.keepDraft(draft);
			message.textContent = "";
		};
		this.header(this.t(TITLES[draft.type][draft.edit ? 1 : 0]));
		if (page.message || page.back) this.el(root, "p", "zotmax-note", page.message || this.t("draftBack"), { role: "status" });

		if (draft.type === "evidence") {
			if (store.retracted(draft)) this.el(root, "p", "zotmax-warning", this.t("retractedPaper"), { role: "alert" });
			let box = this.el(root, "div", "zotmax-passage");
			if (draft.quote) this.el(box, "blockquote", "", draft.quote);
			let line = this.el(box, "div", "zotmax-meta");
			if (draft.paper) this.el(line, "span", "", draft.paper);
			this.pageLink(line, draft);
			if (!draft.source) this.el(box, "p", "zotmax-muted", this.t("noSource"));
			// A literature note also holds what AI wrote about the paper
			if (draft.unsure) this.el(root, "p", "zotmax-note", this.t("notHighlight"));
		}

		let words = this.field(this.t(`${draft.type}Label`), "zotmax-text");
		let input = this.el(words, "textarea", "", "", { id: "zotmax-text", rows: draft.type === "next" ? "2" : "4", "data-zotmax": "text", dir: "auto" });
		input.value = draft.text || "";
		let grow = () => {
			input.style.height = "auto";
			input.style.height = `${input.scrollHeight + 2}px`;
		};
		input.addEventListener("input", () => {
			draft.text = input.value;
			keep();
			grow();
		});
		input.win && input.win.setTimeout(grow);
		if (draft.type === "claim") {
			this.el(words, "p", "zotmax-muted", this.t("claimHint"), { id: "zotmax-claim-hint" });
			input.setAttribute("aria-describedby", "zotmax-claim-hint");
		}

		let picker = null;
		let project = null;
		let host = draft.step && store.byId.get(draft.edit);
		if (host) this.el(words, "p", "zotmax-muted", this.t("stepIn", Records.short(host.text, 60)));
		else if (store.projects.size > 1 || !draft.project) project = this.placeField(draft, keep, () => picker && picker());
		if (draft.type === "claim") picker = this.picker(draft, keep);

		let foot = this.el(root, "div", `zotmax-actions${picker ? " is-sticky" : ""}`);
		message = this.el(foot, "p", "zotmax-warning", "", { role: "alert" });
		let say = (text, target) => {
			message.textContent = text;
			if (target) target.focus();
		};
		this.submit = this.button(foot, "mod-cta", this.t("save"), () => {
			if (!(draft.text || "").trim()) return say(this.t("needText"), input);
			if (!store.projects.has(draft.project)) return say(this.t("needProject"), project);
			if (draft.type === "claim" && !this.cited(draft).length) return say(this.t("needEvidence"));
			say("");
			return this.save(draft).then((warning) => {
				if (warning) say(warning);
			}, (e) => {
				console.error("ZotMax", e);
				say(this.t("failed", e.message));
			});
		}, { "data-zotmax": "save" });
		this.button(foot, "", this.t(isDirty(draft) || page.back ? "discard" : "cancel"), () => this.discard(draft), { "data-zotmax": "discard" });
		this.el(foot, "span", "zotmax-muted", this.t("saveKey", Platform.isMacOS ? "⌘" : "Ctrl"), { "aria-hidden": "true" });
		input.addEventListener("input", () => {
			foot.querySelector('[data-zotmax="discard"]').textContent = this.t(isDirty(draft) ? "discard" : "cancel");
		});
	}

	/** 「存到哪個研究專案」. */
	placeField(draft, keep, changed) {
		let place = this.field(this.t("saveTo"), "zotmax-project");
		if (draft.ask) this.el(place, "p", "zotmax-note", draft.ask === "several" ? this.t("severalProjects") : this.t("unknownProject", draft.askName));
		let project = this.select(place, this.t("saveTo"), this.store.options(this.plugin.language), draft.project, "project", this.t("pickProject"));
		project.id = "zotmax-project";
		project.addEventListener("change", () => {
			draft.project = project.value;
			keep();
			changed();
		});
		return project;
	}

	discard(draft) {
		let had = isDirty(draft);
		this.plugin.dropDraft(draftKey(draft));
		this.goHome(had ? { text: this.t("discarded"), action: this.t("undo"), run: () => {
			this.plugin.keepDraft(draft);
			this.form(draft, true);
		} } : null);
	}

	/** The evidence behind a claim, as records.js writes it. Evidence that no longer exists drops out. */
	cited(draft) {
		return Object.entries(draft.roles || {}).filter(([id]) => this.store.source(id)).map(([id, role]) => {
			let r = this.store.source(id);
			return { role, id, path: r.file.path, text: r.text, paper: this.store.cite(r) };
		});
	}

	/** The evidence notes to build a claim on, a role for each. Those already chosen stay in sight. */
	picker(draft, keep) {
		let { root, store } = this;
		let language = this.plugin.language;
		let box = this.el(root, "div", "zotmax-field", "", { role: "group", "aria-labelledby": "zotmax-pick-label" });
		this.el(box, "div", "zotmax-label", this.t("chooseEvidence"), { id: "zotmax-pick-label" });
		let gone = Object.keys(draft.roles).filter(id => !store.source(id)).length;
		if (gone) this.el(box, "p", "zotmax-note", this.t("dropped", gone));
		let query = "";
		let others = false;
		let limit = LIMIT.pick;
		if (store.records.filter(r => r.type === "evidence").length > 5) {
			this.search(box, (value) => {
				query = value;
				draw();
			}, "pick-search");
		}
		let results = this.el(box, "div");
		let toggle = null;
		let draw = () => {
			let all = store.records.filter(r => r.type === "evidence");
			let family = Records.family(draft.project, [...store.projects.values()]);
			let near = all.filter(r => family.has(r.project));
			if (toggle) toggle.hidden = near.length === all.length;
			let hits = (others ? all : near).filter(r => !draft.roles[r.id] && this.matches(r, query));
			let list = [...all.filter(r => draft.roles[r.id]), ...hits];
			let shown = list.slice(0, limit);
			results.replaceChildren();
			if (!list.length) this.el(results, "p", "zotmax-muted", query.trim() && near.length ? this.t("notFound") : this.t("noEvidence"));
			for (let [paper, notes] of this.byPaper(shown)) {
				let group = this.el(results, "div", "zotmax-paper");
				this.paperName(group, paper, notes[0]);
				for (let r of notes) {
					let row = this.el(group, "div", "zotmax-pick");
					let id = `zotmax-pick-${r.id}`;
					this.el(row, "div", "zotmax-text", r.text, { id });
					if (r.quote) this.el(row, "div", "zotmax-quote", this.t("quoted", r.quote));
					let line = this.el(row, "div", "zotmax-meta");
					this.pageLink(line, r);
					if (!family.has(r.project)) this.el(line, "span", "", store.name(r.project));
					let role = this.select(line, this.t("role"), [["", this.t("notUsed")], ...Records.ROLES.map(k => [k, Records.words(language)[k]])], draft.roles[r.id], `role:${r.id}`);
					role.setAttribute("aria-describedby", id);
					role.toggleClass("is-chosen", !!role.value);
					// A retracted paper can't start to carry a claim; one that already does can be taken out
					role.disabled = store.retracted(r) && !draft.roles[r.id];
					role.addEventListener("change", () => {
						if (role.value) draft.roles[r.id] = role.value;
						else delete draft.roles[r.id];
						role.toggleClass("is-chosen", !!role.value);
						keep();
					});
				}
			}
			if (list.length > shown.length) {
				this.line(results, "chevron-down", this.t("more", list.length - shown.length), () => {
					limit = Infinity;
					draw();
				}, "more:pick");
			}
		};
		toggle = this.el(box, "label", "zotmax-toggle");
		let check = this.el(toggle, "input", "", "", { type: "checkbox", "data-zotmax": "others" });
		this.el(toggle, "span", "", this.t("others"));
		check.addEventListener("change", () => {
			others = check.checked;
			draw();
		});
		this.el(box, "p", "zotmax-muted", this.t("roles"));
		draw();
		return draw;
	}

	/** Writes the form. Returns a message when it has to be pressed again; throws when the file can't be written. */
	async save(draft) {
		let { store, plugin } = this;
		let name = store.name(draft.project);
		let paper = draft.type === "evidence" && store.papers.get(draft.source);
		let options = { lang: plugin.language, links: draft.type === "claim" ? this.cited(draft) : [], literature: paper ? paper.file.path : "" };
		let file;
		let old = draft.edit && store.byId.get(draft.edit);
		if (old && draft.step) {
			// Finished or changed somewhere else meanwhile: then the note stays as it is
			let found = false;
			await store.change(old, (text) => {
				found = (Records.parse(text).steps || []).some(s => s.text === draft.step && !s.done);
				return found ? Records.reword(text, draft.step, draft.text) : text;
			});
			if (!found) return this.t("stepGone");
			file = old.file;
		}
		else if (old) {
			let now = Records.parse(await this.app.vault.read(old.file));
			if (now && !now.newer && now.text !== draft.base) {
				draft.base = now.text;
				return this.t("editedElsewhere", Records.short(now.text, 60));
			}
			let changes = { project: draft.project, name };
			if (draft.text.trim() !== (draft.base || "").trim()) changes.text = draft.text;
			if (draft.type === "claim" && (!sameRoles(draft) || options.links.length < Object.keys(draft.roles).length)) {
				changes.links = options.links;
				// Built on other evidence now: an old 「我處理好了」 says nothing about it
				changes.reviewed = "";
			}
			await store.change(old, text => Records.revise(text, changes, options));
			file = old.file;
		}
		else {
			file = await store.create({
				id: window.crypto.randomUUID(), type: draft.type, project: draft.project, name, time: Date.now(), text: draft.text,
				quote: draft.quote, uri: draft.uri, page: draft.page, annotation: draft.annotation, source: draft.source, paper: draft.paper,
			}, options);
		}
		plugin.dropDraft(draftKey(draft));
		// Stay in the project shown when it includes the one saved to
		if (!this.view || !Records.family(this.view, [...store.projects.values()]).has(draft.project)) this.view = draft.project;
		plugin.remember(this.view);
		this.query = "";
		this.goHome({ text: old && old.project === draft.project ? this.t("changed") : this.t("saved", name), action: this.t("openNote"), run: () => this.openFile(file) });
	}

	// ── Projects

	/** A name: for the first project, a new one, or one made here. */
	namePage(page) {
		let { root, store, plugin } = this;
		let first = !store.projects.size;
		if (first && store.papers.size) this.el(root, "p", "zotmax-note", this.t("connectFirst"));
		if (first) this.el(root, "h4", "zotmax-heading", this.t("nameTitle"));
		else this.header(this.t(page.key ? "renameTitle" : "newProject"));
		let box = this.field(this.t("nameLabel"), "zotmax-name");
		let input = this.el(box, "input", "", "", { type: "text", id: "zotmax-name", "data-zotmax": "name" });
		input.value = page.key ? store.name(page.key) : "";
		if (!page.key) this.el(box, "p", "zotmax-muted", this.t(first && store.papers.size ? "orName" : "nameHint"));
		let foot = this.el(root, "div", "zotmax-actions");
		let message = this.el(foot, "p", "zotmax-warning", "", { role: "alert" });
		this.submit = this.button(foot, "mod-cta", this.t(page.key ? "save" : "create"), async () => {
			let name = Records.flat(input.value);
			if (!name) return input.focus();
			if ([...store.projects.values()].some(p => p.name === name && p.key !== page.key)) {
				message.textContent = this.t("nameTaken");
				return input.focus();
			}
			let key = page.key || `local-${window.crypto.randomUUID()}`;
			await plugin.saveProject(key, name);
			// The name in the files is a copy for tables and for people without this plugin
			if (page.key) for (let r of store.records.filter(r => r.project === key)) await store.change(r, text => Records.revise(text, { name }));
			this.view = key;
			plugin.remember(key);
			if (page.then) this.go(Object.assign(page.then, { draft: Object.assign(page.then.draft, { project: key }) }), "text");
			else this.goHome();
		}, { "data-zotmax": "create" });
		input.addEventListener("keydown", (e) => {
			if (e.key !== "Enter" || e.isComposing) return;
			e.preventDefault();
			this.submit.click();
		});
		if (!first) this.button(foot, "", this.t("cancel"), () => this.goHome());
	}

	/** Moves the notes of a project made here (or of a collection deleted in Zotero) to a Zotero collection. */
	connectPage(page) {
		let { root, store, plugin } = this;
		this.header(this.t("connectTitle"));
		let options = store.options(plugin.language).filter(([key]) => store.zotero.some(p => p.key === key));
		if (!options.length) {
			this.submit = null;
			this.el(root, "p", "zotmax-note", this.t("connectFirst"));
			return;
		}
		let mine = () => store.records.filter(r => r.project === page.key);
		let box = this.field(this.t("connectTo"), "zotmax-connect");
		let select = this.select(box, this.t("connectTo"), options, "", "connect", this.t("pickCollection"));
		select.id = "zotmax-connect";
		let text = this.el(box, "p", "zotmax-note", "", { role: "status" });
		let foot = this.el(root, "div", "zotmax-actions");
		this.submit = this.button(foot, "mod-cta", this.t("connectOk"), async () => {
			let name = store.name(select.value);
			let rows = mine();
			let failed = 0;
			for (let r of rows) {
				try {
					await store.change(r, file => Records.revise(file, { project: select.value, name }));
				}
				catch (e) {
					console.error("ZotMax", r.file.path, e);
					failed++;
				}
			}
			if (failed) {
				text.textContent = this.t("connectPart", rows.length - failed, failed);
				return;
			}
			await plugin.saveProject(page.key, "");
			plugin.moveDrafts(page.key, select.value);
			this.view = select.value;
			plugin.remember(this.view);
			this.goHome({ text: this.t("connected", rows.length, name) });
		});
		this.submit.hidden = true;
		this.button(foot, "", this.t("cancel"), () => this.goHome());
		select.addEventListener("change", () => {
			text.textContent = this.t("connectText", store.name(page.key), mine().length, store.name(select.value));
			this.submit.hidden = false;
		});
	}
}

/** Obsidian's side of the panel. Nothing of ours is kept here except the Panel itself. */
class PanelView extends ItemView {
	constructor(leaf, plugin) {
		super(leaf);
		this.zotmaxPlugin = plugin;
		this.navigation = false;
		// Obsidian has a use for Ctrl/⌘ + Enter itself; a view's own scope comes first
		this.scope = new Scope(this.app.scope);
		this.scope.register(["Mod"], "Enter", (event) => {
			if (event.isComposing || !this.zotmaxPanel) return;
			this.zotmaxPanel.press();
			return false;
		});
	}

	getViewType() {
		return VIEW;
	}

	getDisplayText() {
		return translate(this.zotmaxPlugin.language, "title", []);
	}

	getIcon() {
		return ICON;
	}

	async onOpen() {
		this.zotmaxPanel = new Panel(this.zotmaxPlugin, this.contentEl);
		this.zotmaxPanel.draw();
	}

	async onClose() {
		this.contentEl.replaceChildren();
	}
}

/** Obsidian's own kind of question: resolves to true only for the button. */
function ask(app, { title, text, items, ok, cancel }) {
	return new Promise((resolve) => {
		let modal = new Modal(app);
		let answer = false;
		modal.titleEl.textContent = title;
		for (let line of text.filter(Boolean)) modal.contentEl.createEl("p", { text: line });
		if (items.length) {
			let ul = modal.contentEl.createEl("ul");
			for (let item of items) ul.createEl("li", { text: item });
		}
		let foot = modal.contentEl.createDiv({ cls: "modal-button-container" });
		let yes = foot.createEl("button", { text: ok, cls: "mod-warning" });
		yes.addEventListener("click", () => {
			answer = true;
			modal.close();
		});
		foot.createEl("button", { text: cancel, cls: "mod-cancel" }).addEventListener("click", () => modal.close());
		modal.onClose = () => resolve(answer);
		modal.open();
	});
}

class Settings extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.zotmaxPlugin = plugin;
	}

	display() {
		let plugin = this.zotmaxPlugin;
		let t = key => translate(plugin.language, key, []);
		this.containerEl.replaceChildren();
		new Setting(this.containerEl).setName(t("settingLanguage")).setDesc(t("settingLanguageHint")).addDropdown((d) => {
			d.addOptions({ auto: t("languageAuto"), "zh-TW": t("languageZh"), "en-US": t("languageEn") });
			d.setValue(plugin.data.language).onChange(async (value) => {
				await plugin.saveSettings({ language: value });
				plugin.speak();
				this.display();
			});
		});
	}
}

// ── Plugin ──────────────────────────────────────────────────────────────

module.exports = class ZotMaxPlugin extends Plugin {
	async onload() {
		this.setData(await this.loadData());
		let local = this.app.loadLocalStorage("zotmax");
		this.local = Object.assign({ last: "", form: "", drafts: {} }, local && typeof local === "object" ? local : {});
		this.store = new Store(this);
		this.registerView(VIEW, leaf => new PanelView(leaf, this));
		this.addSettingTab(new Settings(this.app, this));
		this.ribbon = this.addRibbonIcon(ICON, "", () => this.openPanel());
		this.speak();

		let { workspace, vault, metadataCache } = this.app;
		this.registerEvent(workspace.on("active-leaf-change", (leaf) => {
			if (leaf && leaf.view instanceof MarkdownView) this.lastLeaf = leaf;
			this.look();
		}));
		this.registerEvent(workspace.on("editor-menu", (menu) => {
			let found = readSelection(this.app, this.lastLeaf);
			if (!found || !found.quote) return;
			menu.addItem(item => item.setTitle(translate(this.language, "menuCapture", [])).setIcon(ICON).onClick(() => this.openPanel(panel => panel.capture())));
		}));
		this.registerDomEvent(document, "selectionchange", () => this.look());
		this.registerEvent(workspace.on("window-open", (_, win) => this.registerDomEvent(win.document, "selectionchange", () => this.look())));
		workspace.onLayoutReady(() => {
			let changed = () => this.refreshSoon();
			this.registerEvent(metadataCache.on("changed", changed));
			this.registerEvent(metadataCache.on("resolved", () => {
				this.indexed = true;
				changed();
			}));
			for (let name of ["rename", "delete"]) this.registerEvent(vault.on(name, changed));
			for (let name of ["create", "modify"]) this.registerEvent(vault.on(name, file => file.path === Records.PROJECTS && changed()));
			// A note Obsidian can't index must not keep the panel waiting for ever
			this.registerInterval(window.setTimeout(() => {
				this.indexed = true;
				changed();
			}, 10000));
			this.refresh();
		});
	}

	/** Turned on by hand just now: show where it is. */
	onUserEnable() {
		this.app.workspace.onLayoutReady(() => this.openPanel());
	}

	onunload() {
		window.clearTimeout(this.timer);
		window.clearTimeout(this.lookTimer);
	}

	// Reading

	refreshSoon() {
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => this.refresh(), 250);
	}

	async refresh() {
		await this.store.refresh();
		if (!this.store.ready && (this.indexed || this.store.indexed())) {
			this.store.ready = true;
			for (let panel of this.panels()) panel.draw();
			for (let run of this.waiting || []) run();
			this.waiting = null;
		}
		for (let panel of this.panels()) panel.update();
	}

	look() {
		window.clearTimeout(this.lookTimer);
		this.lookTimer = window.setTimeout(() => this.panels().forEach(p => !p.page && p.showSelection()), 120);
	}

	// Settings that belong to the vault: the language and the projects made here

	setData(data) {
		data = data && typeof data === "object" ? data : {};
		this.data = {
			language: TEXT[data.language] ? data.language : "auto",
			projects: (Array.isArray(data.projects) ? data.projects : []).filter(p => p && Records.PROJECT.test(p.key || "") && p.name)
				.map(p => ({ key: p.key, name: Records.flat(p.name) })),
		};
		this.language = this.data.language === "auto" ? hostLanguage() : this.data.language;
	}

	async saveSettings(changes) {
		this.setData(Object.assign({}, this.data, changes));
		await this.saveData(this.data);
	}

	/** Another computer changed them (synced vault). */
	async onExternalSettingsChange() {
		this.setData(await this.loadData());
		this.speak();
		this.refreshSoon();
	}

	/** Adds, renames or (with no name) removes a project made here. */
	async saveProject(key, name) {
		await this.saveSettings({ projects: [...this.data.projects.filter(p => p.key !== key), ...(name ? [{ key, name }] : [])] });
		this.store.link();
	}

	// What belongs to this computer: never in the vault, so two computers don't fight over it

	setLocal(changes) {
		Object.assign(this.local, changes);
		this.app.saveLocalStorage("zotmax", this.local);
	}

	remember(key) {
		this.setLocal({ last: key });
	}

	/** The project to begin with: the last one, the newest record's, or the only one. Otherwise the student chooses. */
	startProject() {
		let { projects, records } = this.store;
		if (projects.has(this.local.last)) return this.local.last;
		if (records.length) return records[0].project;
		return projects.size === 1 ? [...projects.keys()][0] : "";
	}

	keepDraft(draft) {
		let drafts = Object.assign({}, this.local.drafts);
		let key = draftKey(draft);
		if (isDirty(draft)) drafts[key] = draft;
		else delete drafts[key];
		this.setLocal({ drafts, form: isDirty(draft) ? key : "" });
	}

	dropDraft(key) {
		let drafts = Object.assign({}, this.local.drafts);
		delete drafts[key];
		this.setLocal({ drafts, form: this.local.form === key ? "" : this.local.form });
	}

	moveDrafts(from, to) {
		for (let draft of Object.values(this.local.drafts)) if (draft.project === from) draft.project = to;
		this.setLocal({});
	}

	// The panel

	/** Commands, the ribbon and open panels in the language now chosen. */
	speak() {
		let t = key => translate(this.language, key, []);
		this.addCommand({ id: "open", name: t("openPanel"), callback: () => this.openPanel() });
		// Always listed, also in reading view and with nothing selected: the panel then says what to do
		this.addCommand({ id: "capture", name: t("capture"), callback: () => this.openPanel(panel => panel.capture()) });
		this.addCommand({ id: "claim", name: t("addClaim"), callback: () => this.openPanel(panel => panel.form({ type: "claim" })) });
		this.addCommand({ id: "next", name: t("addNext"), callback: () => this.openPanel(panel => panel.form({ type: "next" })) });
		this.ribbon.setAttribute("aria-label", t("openPanel"));
		for (let leaf of this.app.workspace.getLeavesOfType(VIEW)) if (leaf.updateHeader) leaf.updateHeader();
		for (let panel of this.panels()) panel.draw();
	}

	panels() {
		return this.app.workspace.getLeavesOfType(VIEW).map(leaf => leaf.view && leaf.view.zotmaxPanel).filter(Boolean);
	}

	/** Shows the panel in the right sidebar, then runs something in it once the notes are read. */
	async openPanel(run) {
		let { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW)[0];
		if (!leaf) {
			leaf = workspace.getRightLeaf(false);
			await leaf.setViewState({ type: VIEW, active: true });
		}
		await workspace.revealLeaf(leaf);
		let panel = leaf.view && leaf.view.zotmaxPanel;
		if (!panel || !run) return;
		if (this.store.ready) run(panel);
		else (this.waiting = this.waiting || []).push(() => run(panel));
	}

	/** The table over all evidence notes and claims: made when first asked for, then the student's to change. */
	async openTable() {
		let { vault, workspace, viewRegistry } = this.app;
		let t = key => translate(this.language, key, []);
		if (viewRegistry && !viewRegistry.getTypeByExtension("base")) {
			new Notice(t("tableOff"), 10000);
			return;
		}
		let path = normalizePath(`ZotMax/${t("tableName")}.base`);
		let file = vault.getAbstractFileByPath(path);
		if (!file) {
			let words = Records.words(this.language);
			let columns = { "note.zm_label": t("tableType"), "note.zm_text": t("tableText"), "note.zm_paper": t("tablePaper"), "note.zm_page": t("tablePage"), "note.zm_name": t("project"), "file.name": t("tableNote") };
			let view = (name, type, order) => [
				"  - type: table", `    name: ${JSON.stringify(name)}`,
				...(type ? ["    filters:", "      and:", `        - zm_type == "${type}"`] : []),
				"    order:", ...order.map(c => `      - ${c}`),
				"    sort:", "      - property: note.zm_time", "        direction: DESC",
			];
			await this.store.folder("ZotMax");
			file = await vault.create(path, [
				"filters:", "  and:", "    - zm_version > 0", "properties:",
				...Object.entries(columns).flatMap(([key, name]) => [`  ${key}:`, `    displayName: ${JSON.stringify(name)}`]),
				"views:",
				...view(words.evidence, "evidence", ["file.name", "note.zm_paper", "note.zm_page", "note.zm_name"]),
				...view(words.claim, "claim", ["file.name", "note.zm_name"]),
				...view(t("tableAll"), "", ["file.name", "note.zm_label", "note.zm_paper", "note.zm_name"]),
				"",
			].join("\n"));
		}
		await workspace.getLeaf("tab").openFile(file, { active: true });
	}
};

// For the tests (test/companion-obsidian.test.cjs)
module.exports.TEXT = TEXT;
