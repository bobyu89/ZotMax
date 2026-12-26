/*
 * ZotMax — 研究專案頁 (feature projectPage): one research project = one Zotero collection (its sub-collections'
 * items included), followed through the six stages of commands.GROUPS: where the student is, the next step of each
 * stage (a catalog command, never a switched-off one) and links to what already exists.
 *
 *   gather(collection, { settings })   the facts, read-only: Zotero items, tags and child notes, the prefs the modules
 *                                      keep (PICO cards, topic bots, GRADE tables), the search log, and a few files in
 *                                      the notes folder. No network, no AI, no writes; a module that is missing or
 *                                      throws leaves its stage's facts null (the stage says 「讀不到」).
 *   model(facts, { isOn })             the stages (pure): state, fact lines, next step, links; `current` = where the
 *                                      student is (stage 3 runs alongside and never is).
 *   markdownBlock(model, { layout })   the 「🧭 研究專案：六個階段」 block on a topic page (topics.js writeAll); plainText
 *                                      the same for 「複製成 Markdown」.
 *
 *   open(collection, win)              the window (project.xhtml, project.css; DESIGN.md › 研究專案頁): commands.PROJECT
 *                                      opens it for the selected collection, else the last project (pref project.last),
 *                                      else a picker. One window per main window. It shows the same model: where you are
 *                                      with the next step, the six stage cards, the links, and footer buttons (更新首頁與
 *                                      主題頁, 開啟主題頁, 開啟群島地圖, 複製成 Markdown). A next step runs only through
 *                                      commands.execute (or selects papers in the main window); the window reads again on
 *                                      focus and after a step it started settles. It writes nothing but project.last.
 *
 * The functions down to "Zotero" are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).project = factory(root.ZB.core, root);
	}
})(this, function (core, scope) {
	const FEATURE = "projectPage";
	const PREF = "extensions.zotero-bridge.";

	/** The six stages (= stages.STAGES) and their captions (= commands.GROUPS without the number). */
	const STAGES = ["question", "search", "inbox", "screen", "read", "write"];
	const CAPTIONS = { question: "研究問題", search: "檢索", inbox: "每日新文獻", screen: "篩選", read: "閱讀與評讀", write: "寫作" };
	const STATE_LABELS = { todo: "還沒開始", doing: "進行中", done: "完成", ongoing: "持續中", off: "已關閉" };
	const STATE_ICONS = { todo: "⚪", doing: "🟡", done: "✅", ongoing: "🔄", off: "⏸️" };
	const UNREADABLE_ICON = "❔";

	/** A stage is off when every one of its switches is off (stage 3: 主題搜尋機器人 and PubMed 新文獻追蹤). */
	const SWITCHES = {
		question: ["topicWizard", "pico"],
		search: ["searchLinks", "searchLog", "searchValidation", "citationChase"],
		inbox: ["topicBot", "pubmedWatch", "zhMeta", "autoClassify"],
		screen: ["screening", "retraction"],
		read: ["sync", "aiNotes", "appraisalForm", "appraisalCoach", "grade"],
		write: ["draftCheck", "gapCards", "progressReport", "advisorMeeting", "synthesis", "reviewDraft", "bibliography", "apaZh", "dashboard"],
	};
	const OFF_SWITCHES = Object.assign({}, SWITCHES, { inbox: ["topicBot", "pubmedWatch"] });
	// "Where you are": never stage 3
	const WHERE = ["question", "search", "screen", "read", "write"];

	const TITLE = "🧭 研究專案：六個階段";
	const OFF_LINE = "已關閉：到 設定 → ZotMax → 功能 打開";
	const UNREADABLE = "讀不到";
	const TAIL = "在 Zotero 打開「研究專案頁…」可以直接按下一步。";
	const NO_FOLDER_LINE = "機器人的清單需要筆記資料夾";
	const READ_STATUSES = ["已讀", "已引用"];
	const REPORT_DAYS = 14;
	const BOT_STALE_DAYS = 2;
	const DEDUP_MIN_ITEMS = 20;
	const SYNTHESIS_TAG = "zotero-bridge-synthesis";

	// ---------- the model (pure) ----------

	function toDate(v) {
		if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
		if (typeof v !== "string" || !v) return null;
		let d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v);
		return Number.isNaN(d.getTime()) ? null : d;
	}

	/** YYYY-MM-DD (local) of an ISO time; "" when there is none. */
	function localDay(v) {
		let d = toDate(v);
		if (!d) return "";
		let p = n => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
	}

	function daysSince(v, now) {
		let d = toDate(v);
		return d ? (now.getTime() - d.getTime()) / 86400000 : Infinity;
	}

	function ids(list) {
		return Array.isArray(list) ? list.slice() : [];
	}

	function num(v) {
		let n = Number(v);
		return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
	}

	// Each rule: (stage facts, { facts, on, now }) → { state, lines, steps: candidate next steps in order, links }.
	// A step: { command, label, select?, feature? } — command null for a step that only selects items in the main window;
	// it is taken when its command is switched on and its `feature` (if any) is on.
	const RULES = {
		question(f) {
			let lines = [!f.card ? "還沒有 PICO 問題卡" : f.question ? "PICO 問題卡：已寫問題句" : "PICO 問題卡：還沒寫問題句"];
			if (num(f.terms)) lines.push(`檢索詞表：勾選 ${num(f.terms)} 個詞`);
			let state = !f.card ? "todo" : f.question && f.pico ? "done" : "doing";
			let steps = [];
			if (state === "todo") {
				steps.push({ command: "topic-wizard", label: "用研究主題精靈開始" }, { command: "pico-card", label: "寫 PICO 問題卡" });
			}
			else if (state === "doing") {
				steps.push({ command: "pico-card", label: f.question ? "把 PICO 問題卡的 P、I、O 寫完整" : "寫下 PICO 問題句" });
			}
			return { state, lines, steps, links: [{ label: "PICO 問題卡", kind: "command", target: "pico-card" }] };
		},

		search(f, { facts }) {
			let dbs = ids(f.databases);
			let formal = num(f.formal);
			let exploratory = num(f.exploratory);
			let lines = [`檢索日誌：正式 ${formal} 筆、探索 ${exploratory} 筆，查過 ${dbs.length} 個資料庫${dbs.length ? `（${dbs.join("、")}）` : ""}`];
			if (f.chase) lines.push(`引文追蹤：${num(f.chase.rounds)} 輪`);
			let state = !(formal + exploratory) ? "todo" : formal >= 1 && dbs.length >= 2 ? "done" : "doing";
			let steps = [];
			if (state === "todo") steps.push({ command: "quick-search", label: "查第一個資料庫，記進檢索日誌" });
			else if (state === "doing") {
				if (!formal) steps.push({ command: "search-log", label: "在檢索日誌記下一次正式檢索" });
				steps.push({ command: "quick-search", label: `再查一個資料庫（目前 ${dbs.length} 個）` });
			}
			else {
				let included = facts.screen ? num(facts.screen.included) : 0;
				if (included && !f.chase) steps.push({ command: "chase-included", label: "引文追蹤：從納入的研究往前往後找" });
				if (!f.validation) steps.push({ command: "search-validation", label: "檢索驗證：用已知的關鍵文獻檢查有沒有漏找" });
			}
			let links = [f.link ? { label: "檢索日誌", kind: "note", target: f.link } : { label: "檢索日誌", kind: "command", target: "search-log" }];
			if (f.chase && f.chase.link) links.push({ label: "引文追蹤清單", kind: "note", target: f.chase.link });
			if (f.validationLink) links.push({ label: "檢索驗證", kind: "note", target: f.validationLink });
			return { state, lines, steps, links };
		},

		inbox(f, { facts, now }) {
			let pending = num(f.pending);
			let high = num(f.high);
			let last = localDay(f.at);
			let lines = [f.bot ? `每日機器人：待看 ${pending} 篇（⭐⭐⭐ ${high}），${last ? `上次 ${last}` : "還沒跑過"}` : "還沒有每日機器人"];
			// A bot lists its papers in a note: without a notes folder it cannot run (topic-bot-run asks for one)
			let noFolder = !!f.bot && facts.vault === false;
			if (noFolder) lines.push(NO_FOLDER_LINE);
			let steps = [];
			if (noFolder) steps.push({ command: "topic-bot-run", label: "選筆記資料夾，讓機器人開始列清單" });
			if (f.bot && pending) steps.push({ command: "topic-bot-import", label: `勾選待看的 ${pending} 篇（⭐⭐⭐ ${high}）` });
			if (!f.bot) steps.push({ command: "topic-bot-setup", label: "建立每日 PubMed 機器人" });
			else if (daysSince(f.at, now) > BOT_STALE_DAYS) {
				// The vault block says the day it last ran, not how many days ago: the topic page does not change every day
				steps.push(last
					? { command: "topic-bot-run", label: `機器人 ${Math.floor(daysSince(f.at, now))} 天沒跑了：現在跑一次`, vaultLabel: `機器人上次跑是 ${last}：現在跑一次` }
					: { command: "topic-bot-run", label: "讓機器人跑第一次" });
			}
			let links = f.link ? [{ label: "機器人清單", kind: "note", target: f.link }] : [];
			return { state: f.bot ? "ongoing" : "todo", lines, steps, links };
		},

		screen(f) {
			let ta = ids(f.waitingTA);
			let ft = ids(f.waitingFT);
			let waiting = [...ta, ...ft];
			let total = num(f.total);
			let included = num(f.included);
			let lines = [`${total} 篇：待標題摘要篩選 ${ta.length}、待全文篩選 ${ft.length}、全文納入 ${included}、排除 ${num(f.excluded)}`];
			if (num(f.retracted)) lines.push(`⛔ 已撤稿 ${num(f.retracted)} 篇（已納入）`);
			let state = !num(f.decided) ? "todo" : waiting.length ? "doing" : included ? "done" : "doing";
			let dedup = !f.dedupeChecked && total >= DEDUP_MIN_ITEMS ? { command: "dedup", label: "先找出可能重複的文獻" } : null;
			let select = waiting.length ? { command: null, feature: "screening", label: `選出待篩的 ${waiting.length} 篇`, select: waiting } : null;
			let prisma = { command: "prisma", label: "產生 PRISMA 流程圖" };
			// Before the first decision duplicates come first (PRISMA counts them before screening)
			let steps = state === "todo" ? [dedup, select] : state === "doing" ? [select, dedup, prisma] : [prisma];
			let links = f.prismaLink ? [{ label: "PRISMA 流程圖", kind: "note", target: f.prismaLink }] : [];
			return { state, lines, steps: steps.filter(Boolean), links };
		},

		read(f, { on }) {
			let n = num(f.total);
			let missing = ids(f.aiMissing);
			let unverified = ids(f.unverified);
			let read = num(f.read);
			let verified = num(f.verified);
			let grade = num(f.grade);
			let lines = [`${n} 篇要讀：AI 筆記 ${Math.max(0, n - missing.length)}/${n}、已讀 ${read}/${n}、評讀已核對 ${verified}/${n}`];
			if (on("grade")) lines.push(grade ? `GRADE：${grade} 個結果指標` : "還沒有 GRADE");
			let started = n - missing.length > 0 || num(f.status) > 0 || num(f.appraised) > 0;
			let state = !n || !started ? "todo"
				: read === n && (!on("appraisalForm") || verified === n) && (!on("grade") || grade > 0) ? "done" : "doing";
			let steps = [];
			if (missing.length) steps.push({ command: "sync", feature: "aiNotes", label: `替 ${missing.length} 篇產生 AI 筆記`, select: missing });
			if (unverified.length) steps.push({ command: null, feature: "appraisalForm", label: `選出評讀還沒核對的 ${unverified.length} 篇`, select: unverified });
			if (!grade && n) steps.push({ command: "grade", label: "為主要結果指標評 GRADE 證據確定性" });
			let links = [{ label: "評讀總表", kind: "command", target: "appraisal-summary" }];
			if (f.gradeLink) links.push({ label: "GRADE 證據摘要", kind: "note", target: f.gradeLink });
			return { state, lines, steps: state === "done" ? [] : steps, links };
		},

		write(f, { on, now }) {
			let gap = num(f.gapCards);
			let synthesis = ids(f.synthesis);
			let outline = num(f.subcollections) > 0 && on("dashboard") && f.outlinePref !== false;
			let lines = [f.report ? `最新進度報告：${f.report.date}` : "還沒有進度報告"];
			if (on("gapCards")) lines.push(`缺口論證卡 ${gap} 張`);
			if (outline) lines.push("依島文獻探討大綱：在主題頁");
			if (synthesis.length) lines.push(`文獻比較表 ${synthesis.length} 份`);
			// Writing never shows 完成
			let state = f.report || gap || synthesis.length ? "doing" : "todo";
			let steps = [];
			if (!f.report || daysSince(f.report.date, now) > REPORT_DAYS) steps.push({ command: "progress-report", label: "寫這兩週的進度報告" });
			if (on("gapCards") && !gap) steps.push({ command: "gap-card", label: "寫第一張缺口論證卡" });
			steps.push({ command: "draft-check", label: "檢查我的草稿" });
			let links = [];
			if (f.topicLink) links.push({ label: outline ? "主題頁／依島大綱" : "主題頁", kind: "note", target: f.topicLink });
			if (f.report && f.report.link) links.push({ label: "最新進度報告", kind: "note", target: f.report.link });
			if (synthesis.length) links.push({ label: "文獻比較表", kind: "zotero", target: synthesis });
			return { state, lines, steps, links };
		},
	};

	/** The live switches (features.js, commands.js); everything on without them (Node). */
	function liveIsOn(id, kind) {
		let Z = scope.ZB;
		try {
			if (kind === "command") {
				let C = Z && Z.commands;
				if (!C) return true;
				let c = C.get(id);
				return !!c && C.featureOn(c);
			}
			let F = Z && Z.features;
			return !F || !!F.isEnabled(id);
		}
		catch (e) {
			return false;
		}
	}

	/**
	 * The project's stages from gather()'s facts. opts: { isOn(id, kind) — kind "feature" (a switch) or "command" (a
	 * catalog command switched on); default the live switches; now }. Returns null for null facts, else
	 * { name, path, stages: [{ id, n, caption, label, state, lines, next: { command, label, vaultLabel? (the vault block's wording, no day count), select? } | null, links,
	 * unreadable? }], current: a stage id (where the student is) | null, inbox: stage 3 }.
	 */
	function model(facts, opts = {}) {
		if (!facts) return null;
		let isOn = typeof opts.isOn === "function" ? opts.isOn : liveIsOn;
		let ask = (id, kind) => {
			try {
				return !!isOn(id, kind);
			}
			catch (e) {
				return false;
			}
		};
		let on = id => ask(id, "feature");
		let commandOn = id => ask(id, "command");
		let now = toDate(opts.now) || toDate(facts.now) || new Date();
		let stepOn = s => !!(s.command || s.feature) && (!s.command || commandOn(s.command)) && (!s.feature || on(s.feature));
		let stages = STAGES.map((id, k) => {
			let stage = { id, n: k + 1, caption: CAPTIONS[id], label: `${k + 1} ${CAPTIONS[id]}` };
			if (!OFF_SWITCHES[id].some(on)) return Object.assign(stage, { state: "off", lines: [OFF_LINE], next: null, links: [] });
			let f = facts[id];
			if (!f || typeof f !== "object") return Object.assign(stage, { state: "todo", unreadable: true, lines: [UNREADABLE], next: null, links: [] });
			let r = RULES[id](f, { facts, on, now });
			let step = r.steps.find(stepOn) || null;
			let next = step ? Object.assign({ command: step.command || null, label: step.label }, step.vaultLabel ? { vaultLabel: step.vaultLabel } : {},
				step.select ? { select: step.select.slice() } : {}) : null;
			let links = (r.links || []).filter(l => l.kind !== "command" || commandOn(l.target));
			return Object.assign(stage, { state: r.state, lines: r.lines, next, links });
		});
		let byID = id => stages.find(s => s.id === id);
		let current = WHERE.map(byID).find(s => !s.unreadable && (s.state === "todo" || s.state === "doing"));
		if (!current) current = [...WHERE].reverse().map(byID).find(s => s.state !== "off") || null;
		return { name: String(facts.name || ""), path: String(facts.path || ""), stages, current: current ? current.id : null, inbox: byID("inbox") };
	}

	/** The stage the student is in (model.current), or null. */
	function currentStage(m) {
		return (m && m.current && m.stages.find(s => s.id === m.current)) || null;
	}

	function wikilink(target, label) {
		let text = String(label || "").replace(/\s+/g, " ").trim().replace(/\|/g, "｜").replace(/\[/g, "(").replace(/\]/g, ")");
		return text && text !== target ? `[[${target}|${text}]]` : `[[${target}]]`;
	}

	/** One stage as one line: icon, caption, state, its facts, its notes (wikilinks), stage 3's next step. */
	function stageLine(s, opts) {
		let head = `**${s.label}**`;
		if (s.state === "off") return `${STATE_ICONS.off} ${head} · ${s.lines.join("；")}`;
		if (s.unreadable) return `${UNREADABLE_ICON} ${head} · ${UNREADABLE}`;
		let parts = [`${STATE_ICONS[s.state] || ""} ${head}`, STATE_LABELS[s.state], s.lines.join("；")];
		if (opts.links) {
			let notes = s.links.filter(l => l.kind === "note" && l.target && l.target !== opts.self).map(l => wikilink(l.target, l.label));
			if (notes.length) parts.push(notes.join(" · "));
		}
		if (s.id === "inbox" && s.next) parts.push(`➡️ ${s.next.vaultLabel || s.next.label}`);
		return parts.filter(Boolean).join(" · ");
	}

	/**
	 * The vault block (topic pages): 看板 a `> [!zm-project]` callout, classic a `## 🧭` section; "" when the model is
	 * null. opts: { layout, links: false (no wikilinks), self: the page's own link (not linked to) }.
	 */
	function markdownBlock(m, opts = {}) {
		if (!m || !Array.isArray(m.stages)) return "";
		let links = opts.links !== false;
		let cur = currentStage(m);
		let banner = cur ? `你現在在：**${cur.label}**${cur.next ? ` · 下一步：${cur.next.vaultLabel || cur.next.label}` : ""}` : "";
		let rows = m.stages.map(s => stageLine(s, { links, self: opts.self }));
		if (opts.layout === "board") {
			let body = [...(banner ? [banner, ""] : []), ...rows.map((r, k) => `${r}${k < rows.length - 1 ? "  " : ""}`), "", TAIL];
			return [`> [!zm-project] ${TITLE}`, ...body.map(l => (l ? `> ${l}` : ">"))].join("\n");
		}
		return [`## ${TITLE}`, ...(banner ? [banner] : []), rows.map(r => `- ${r}`).join("\n"), TAIL].join("\n\n");
	}

	/** 「複製成 Markdown」: the classic block without wikilinks. */
	function plainText(m) {
		return markdownBlock(m, { layout: "classic", links: false });
	}

	/** How many words the 檢索詞表 (vocab.js) has ticked. */
	function vocabTerms(vocab) {
		let n = 0;
		for (let [k, e] of Object.entries(vocab && typeof vocab === "object" ? vocab : {})) {
			if (k === "updatedAt" || !e || typeof e !== "object") continue;
			for (let list of [e.zh, e.en, e.cinahl]) n += (Array.isArray(list) ? list : []).filter(t => t && t.on !== false).length;
			for (let h of Array.isArray(e.mesh) ? e.mesh : []) {
				if (h && h.on) n++;
				n += (h && Array.isArray(h.entry) ? h.entry : []).filter(t => t && t.on !== false).length;
			}
		}
		return n;
	}

	// ---------- Zotero (read-only) ----------

	// Test hooks: the clock; selecting items in the main window (ids, main window, collection); the clipboard; how long
	// after a reading a focus of the window does not read again (it gets focus right after it opens)
	let runtime = {
		now: () => new Date(),
		refocusMs: 1500,
		selectItems: (ids, win, collection) => selectInMain(ids, win, collection),
		copy: text => Zotero.Utilities.Internal.copyTextToClipboard(String(text || "")),
	};

	function ZB() {
		return scope.ZB || {};
	}

	function debug(msg) {
		try {
			Zotero.debug(`ZotMax: 研究專案頁 ${msg}`);
		}
		catch (e) {}
	}

	/** 研究專案頁 switched on; off when features.js (or the id) is missing. */
	function enabled() {
		try {
			let F = ZB().features;
			return !!(F && F.isEnabled(FEATURE));
		}
		catch (e) {
			return false;
		}
	}

	/** fn's value, or `fallback` when it throws (logged to the debug output only). */
	async function attempt(what, fn, fallback) {
		try {
			return await fn();
		}
		catch (e) {
			debug(`could not read ${what}: ${e}`);
			return fallback;
		}
	}

	function libraryIDs() {
		let out = [];
		try {
			if (Zotero.Libraries.userLibraryID !== undefined) out.push(Zotero.Libraries.userLibraryID);
		}
		catch (e) {}
		try {
			for (let lib of Zotero.Libraries.getAll() || []) {
				if (lib && lib.libraryType === "group" && !out.includes(lib.libraryID)) out.push(lib.libraryID);
			}
		}
		catch (e) {}
		return out;
	}

	/** "碩論/跌倒" → its Zotero.Collection (the user library first, then the groups); null when there is none. */
	function collectionForPath(path) {
		let parts = String(path || "").split("/").map(s => s.trim()).filter(Boolean);
		if (!parts.length) return null;
		for (let libraryID of libraryIDs()) {
			try {
				let level = Zotero.Collections.getByLibrary(libraryID) || [];
				let hit = null;
				for (let k = 0; k < parts.length; k++) {
					hit = level.find(c => c && !c.deleted && String(c.name || "").trim() === parts[k]) || null;
					if (!hit) break;
					if (k < parts.length - 1) level = Zotero.Collections.getByParent(hit.id) || [];
				}
				if (hit) return hit;
			}
			catch (e) {
				debug(`no collection for ${path}: ${e}`);
			}
		}
		return null;
	}

	/** A vault-relative note (no .md) that exists. */
	async function noteExists(settings, rel) {
		try {
			return !!rel && !!settings.vaultPath && await IOUtils.exists(PathUtils.join(settings.vaultPath, ...String(rel).split("/")) + ".md");
		}
		catch (e) {
			return false;
		}
	}

	function scopeKey(Z, collection) {
		return `${Z.adapter.libraryInfo(collection.libraryID).path}/collections/${collection.key}`;
	}

	/** The PRISMA note of the collection (Reviews/<name>.md or <name> (<KEY>).md, its zotero_collection this one); "" otherwise. */
	async function prismaLink(Z, settings, collection) {
		let dirParts = core.vaultFolder(settings, "reviews");
		let base = core.sanitizeFilename(collection.name);
		let key = scopeKey(Z, collection);
		for (let name of [base, `${base} (${collection.key})`]) {
			let path = PathUtils.join(settings.vaultPath, ...dirParts, name + ".md");
			if (!(await IOUtils.exists(path))) continue;
			let fm = core.splitFrontmatter(await IOUtils.readUTF8(path)).frontmatter || "";
			if (core.frontmatterScalar(fm, "zotero_collection") === key && core.frontmatterScalar(fm, "type") === "review-screening") return [...dirParts, name].join("/");
		}
		return "";
	}

	/** The 缺口論證卡 of the collection (files under gapCards.folderOf whose zotero_collection is its path). */
	async function gapCardCount(Z, settings, path) {
		let dir = PathUtils.join(settings.vaultPath, ...Z.gapCards.folderOf(settings));
		if (!(await IOUtils.exists(dir))) return 0;
		let n = 0;
		for (let child of await IOUtils.getChildren(dir)) {
			if (!/\.md$/i.test(child)) continue;
			try {
				let fm = core.splitFrontmatter(await IOUtils.readUTF8(child)).frontmatter || "";
				if (core.frontmatterScalar(fm, "type") === Z.gapCards.TYPE && core.frontmatterScalar(fm, "zotero_collection") === path) n++;
			}
			catch (e) {}
		}
		return n;
	}

	function tagsOf(item) {
		return item.getTags().map(t => t.tag);
	}

	function subcollections(collection, recursive) {
		try {
			return Zotero.Collections.getByParent(collection.id, recursive) || [];
		}
		catch (e) {
			return [];
		}
	}

	/** The collection's notes (its sub-collections' too) tagged as a 文獻比較表 (main.runSynthesisNow): their ids. */
	function synthesisNotes(collection) {
		let out = new Set();
		for (let c of [collection, ...subcollections(collection, true)]) {
			for (let item of c.getChildItems(false) || []) {
				if (item && !item.deleted && item.isNote && item.isNote() && tagsOf(item).includes(SYNTHESIS_TAG)) out.add(item.id);
			}
		}
		return [...out];
	}

	/**
	 * The facts model() reads, from Zotero, the prefs and the notes folder; never writes, never throws. null without a
	 * collection. { name, path, key, libraryID, collectionID, vault, app, now, items, question, search, inbox, screen,
	 * read, write } — a stage's facts null when its module is missing or throws.
	 */
	async function gather(collection, opts = {}) {
		if (!collection) return null;
		let Z = ZB();
		let settings = opts.settings || {};
		let vault = !!settings.vaultPath;
		let facts = {
			name: String(collection.name || ""), path: String(collection.name || ""), key: "", libraryID: collection.libraryID, collectionID: collection.id,
			vault, app: settings.app === "folder" ? "folder" : "obsidian", now: runtime.now().toISOString(), items: 0,
			question: null, search: null, inbox: null, screen: null, read: null, write: null,
		};
		facts.path = await attempt("the collection path", () => Z.adapter.collectionPath(collection) || facts.name, facts.name);
		facts.key = await attempt("the collection key", () => scopeKey(Z, collection), "");
		let items = await attempt("the items", () => Z.adapter.itemsInCollection(collection, true), null);
		if (!items) return facts;
		facts.items = items.length;

		// 1 研究問題: the PICO card and its 檢索詞表
		facts.question = await attempt("the PICO card", () => {
			let card = Z.pico.cardFor(collection);
			if (!card || !Z.pico.cardHasContent(card)) return { card: false, question: false, pico: false, terms: 0 };
			let filled = k => !!String(card[k] || "").trim();
			return { card: true, question: filled("question"), pico: ["p", "i", "o"].every(filled), terms: vocabTerms(card.vocab) };
		}, null);

		// 2 檢索: the search log (JSON, and its note in the vault), the citation-chase and validation notes (vault only)
		facts.search = await attempt("the search log", async () => {
			let s = await Z.searchLog.summaryFor(collection);
			let out = {
				log: !!s, formal: s ? s.formal : 0, exploratory: s ? s.exploratory : 0, databases: s ? s.databases.map(d => d.name) : [],
				dedupe: s ? s.dedupe : 0, link: s && await noteExists(settings, s.link) ? s.link : "", chase: null, validation: false, validationLink: "",
			};
			if (vault && Z.citationChase) {
				await attempt("the citation-chase note", async () => {
					let t = await Z.citationChase.notePath(settings, collection);
					if (t && t.existing && t.existing.trim()) out.chase = { rounds: Z.citationChase.decodeRounds(t.existing).length, link: [...t.dirParts, t.name].join("/") };
				});
			}
			if (vault && Z.searchValidation) {
				await attempt("the validation note", async () => {
					let t = await Z.searchValidation.notePath(settings, collection);
					if (t && t.existing && t.existing.trim()) {
						out.validation = true;
						out.validationLink = t.rel;
					}
				});
			}
			return out;
		}, null);

		// 3 每日新文獻: the collection's topic bot
		facts.inbox = await attempt("the topic bot", async () => {
			let b = Z.topicBot.botFor(collection);
			if (!b) return { bot: false, pending: 0, high: 0, at: "", link: "" };
			return { bot: true, pending: b.stats.pending, high: b.stats.high, at: b.stats.at || b.lastPubmed || "", link: await noteExists(settings, b.notePath) ? b.notePath : "" };
		}, null);

		// 4 篩選: the screening tags of every item
		facts.screen = await attempt("the screening tags", async () => {
			let S = Z.screening;
			let cfg = S.config();
			let records = items.map(i => S.itemRecord(i));
			let states = records.map(r => S.readState(r.tags, cfg));
			let p = S.computePrisma(records, cfg);
			let issue = code => ((p.issues.find(i => i.code === code) || {}).records || []).map(r => r.id);
			let excluded = c => (c ? c.taExcluded + c.ftExcluded : 0);
			let duplicates = states.filter(s => s.duplicate).length;
			return {
				total: records.length, decided: states.filter(s => S.hasDecision(s)).length,
				waitingTA: issue("taPending"), waitingFT: issue("ftPending"),
				included: p.totalIncluded, includedIDs: p.included.map(r => r.id), excluded: excluded(p.counts) + excluded(p.other && p.other.counts),
				retracted: issue("retractedIncluded").length, duplicates,
				dedupeChecked: duplicates > 0 || !!(facts.search && facts.search.dedupe > 0),
				prismaLink: vault ? await attempt("the PRISMA note", () => prismaLink(Z, settings, collection), "") : "",
			};
		}, null);

		// 5 閱讀與評讀: the full-text included papers once screening has started, else every item
		facts.read = await attempt("the reading", async () => {
			let A = Z.adapter;
			// Screening in use (any decision): the full-text included papers only, none while none is included yet —
			// never an excluded or unscreened paper
			let screened = !!(facts.screen && facts.screen.decided > 0);
			let included = facts.screen ? facts.screen.includedIDs : [];
			let papers = screened || included.length ? items.filter(i => included.includes(i.id)) : items;
			let statusCfg = Z.status ? Z.status.config() : null;
			let out = { total: papers.length, aiMissing: [], read: 0, status: 0, appraised: 0, verified: 0, unverified: [], grade: 0, gradeLink: "" };
			for (let item of papers) {
				if (!(await attempt("an AI note", () => !!A.getAINote(item), false))) out.aiMissing.push(item.id);
				let status = statusCfg ? await attempt("a reading status", () => Z.status.zoteroStatus(tagsOf(item), statusCfg), "") : "";
				if (READ_STATUSES.includes(status)) out.read++;
				if (status && status !== "待讀") out.status++;
				let record = Z.appraisalForm ? await attempt("an appraisal", () => Z.appraisalForm.loadRecord(item), null) : null;
				if (record) {
					out.appraised++;
					if (Z.appraisalForm.statusOf(record) === "verified") out.verified++;
					else out.unverified.push(item.id);
				}
			}
			if (Z.grade) {
				let table = await attempt("the GRADE table", () => Z.grade.tableFor(collection), null);
				out.grade = table && Z.grade.hasContent(table) ? table.outcomes.filter(o => o.name).length : 0;
				if (vault) {
					let rel = [...core.vaultFolder(settings, "reviews"), Z.grade.fileNames(collection.name).base].join("/");
					if (await noteExists(settings, rel)) out.gradeLink = rel;
				}
			}
			return out;
		}, null);

		// 6 寫作: the latest progress report, the gap cards, the outline, the 文獻比較表 notes, the topic page
		facts.write = await attempt("the writing", async () => {
			let out = { report: null, gapCards: 0, subcollections: subcollections(collection, false).length, outlinePref: true, synthesis: [], topicLink: "" };
			out.outlinePref = await attempt("the outline pref", () => (Z.planet ? Z.planet.outlineOn() : Zotero.Prefs.get(PREF + "planet.outline", true) !== false), true);
			out.synthesis = await attempt("the 文獻比較表 notes", () => synthesisNotes(collection), []);
			if (vault) {
				if (Z.progressReport) out.report = await attempt("the progress report", () => Z.progressReport.latestReport(settings, scopeKey(Z, collection)), null);
				if (Z.gapCards) out.gapCards = await attempt("the gap cards", () => gapCardCount(Z, settings, facts.path), 0);
				if (Z.topics) {
					await attempt("the topic page", async () => {
						let page = core.topicPage(settings, facts.path, Z.topics.topicFileName(facts.path));
						let rel = [...page.dirParts, page.name].join("/");
						if (await noteExists(settings, rel)) out.topicLink = rel;
					});
				}
			}
			return out;
		}, null);
		return facts;
	}

	/** gather() then model(): the project of a collection; null without one. ctx: { settings, isOn, now }. */
	async function modelFor(collection, ctx = {}) {
		if (!collection) return null;
		return model(await gather(collection, ctx), ctx);
	}

	/** The topic page's block: 研究專案頁 on ? markdownBlock(model(gather(…)), ctx) : "". ctx: { layout, settings, self }. Never throws. */
	async function blockFor(collection, ctx = {}) {
		try {
			if (!collection || !enabled()) return "";
			return markdownBlock(await modelFor(collection, ctx), ctx);
		}
		catch (e) {
			debug(`no block: ${e}`);
			return "";
		}
	}

	// ---------- the window (project.xhtml) ----------

	const WINDOW_URL = "chrome://zotero-bridge/content/project.xhtml";
	const WINDOW_ROOT = "zb-project";
	const WINDOW_NAME = "zotero-bridge-project";
	const LAST_PREF = "project.last";
	const HEADLINE = "ZotMax：研究專案頁";
	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const PLANET_MIN_ISLANDS = 2;

	/** The window's text (zh-TW, hard-coded like the other windows; DESIGN.md › 研究專案頁). */
	const TEXT = {
		windowTitle: "研究專案頁",
		title: name => `研究專案：${name}`,
		pick: "研究專案（Zotero 分類）",
		pickNone: "選一個分類…",
		refresh: "重新整理",
		loading: "讀取中…",
		where: label => `你現在在：${label}`,
		allOff: "六個階段都關閉了：到 設定 → ZotMax → 功能 打開",
		stages: "六個階段",
		next: "下一步：",
		links: "做好的東西：",
		picker: "選一個 Zotero 分類當研究專案：一個研究（例如你的論文主題）放在一個分類裡，子分類的文獻也算進來。",
		noCollections: "文獻庫裡還沒有分類：先在 Zotero 左側建一個分類，把這個研究的文獻放進去，再回來選它。",
		dashboard: "更新首頁與主題頁",
		topic: "開啟主題頁",
		planet: "開啟群島地圖",
		copy: "複製成 Markdown",
		close: "關閉",
		copied: "已複製成 Markdown。",
		selected: n => `已在主視窗選出 ${n} 篇。`,
		started: label => `「${label}」已開始；做完回到這裡會自動更新。`,
		off: "這一步的功能已關閉：到 設定 → ZotMax → 功能 打開。",
		needs: "這一步需要先在主視窗選取文獻。",
		fine: "只讀 Zotero 和你的筆記，不連網、不呼叫 AI。下一步只是建議，做不做由你決定。",
		failed: e => `研究專案頁沒有開啟（${e}）。可以改用工具列的 ZotMax 按鈕或右鍵選單。`,
		readFailed: e => `讀不到這個研究專案（${e}）。`,
	};

	let openCount = 0;
	// main window → { dialog, view, onUnload }
	let windows = new Map();

	/**
	 * The picker's rows (pure): collections { id, name, parentID, count } as a tree, each top-level collection followed by
	 * its sub-collections (indented), siblings by name. → [{ id, depth, name, count, label }]
	 */
	function pickerRows(nodes) {
		let list = (Array.isArray(nodes) ? nodes : []).filter(n => n && n.id !== undefined && n.id !== null);
		let known = new Set(list.map(n => n.id));
		let kids = new Map();
		for (let n of list) {
			let parent = n.parentID && known.has(n.parentID) ? n.parentID : null;
			kids.set(parent, [...(kids.get(parent) || []), n]);
		}
		let byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), "zh-Hant") || (a.id > b.id ? 1 : a.id < b.id ? -1 : 0);
		let out = [];
		let seen = new Set();
		let walk = (parent, depth) => {
			for (let n of (kids.get(parent) || []).slice().sort(byName)) {
				if (seen.has(n.id)) continue;
				seen.add(n.id);
				let name = String(n.name || "");
				let count = num(n.count);
				out.push({ id: n.id, depth, name, count, label: `${"　".repeat(depth)}${name}（${count}）` });
				walk(n.id, depth + 1);
			}
		};
		walk(null, 0);
		return out;
	}

	/** The selection a next step runs on (commands.execute): the project's collection, the given items, the main window. */
	function selectionFor(win, collection, items) {
		let list = Array.isArray(items) ? items : [];
		let rows = collection ? [{ isCollection: () => true, ref: collection }] : [];
		return {
			surface: "project", window: win || null, items: list, collections: collection ? [collection] : [], collection: collection || null,
			collectionTreeRows: rows, context: { items: list, collectionTreeRows: rows },
		};
	}

	/** "<libraryPath>/collections/<key>" (pref project.last) → the collection; null when it is gone or the value is not one. */
	function collectionForKey(value) {
		let m = /^(library|groups\/(\d+))\/collections\/([A-Za-z0-9]+)$/.exec(String(value || "").trim());
		if (!m) return null;
		try {
			let libraryID = m[2] ? Zotero.Groups.getLibraryIDFromGroupID(Number(m[2])) : Zotero.Libraries.userLibraryID;
			if (libraryID === undefined || libraryID === null || libraryID === false) return null;
			let c = Zotero.Collections.getByLibraryAndKey(libraryID, m[3]);
			return c && !c.deleted ? c : null;
		}
		catch (e) {
			return null;
		}
	}

	/** The last project opened (pref project.last); null when empty or stale. */
	function lastProject() {
		try {
			return collectionForKey(Zotero.Prefs.get(PREF + LAST_PREF, true));
		}
		catch (e) {
			return null;
		}
	}

	/** Remember the project for opening with no collection selected (the window's only write). */
	function remember(collection) {
		try {
			let value = scopeKey(ZB(), collection);
			if (Zotero.Prefs.get(PREF + LAST_PREF, true) !== value) Zotero.Prefs.set(PREF + LAST_PREF, value, true);
		}
		catch (e) {
			debug(`project.last not saved: ${e}`);
		}
	}

	function childCollections(id) {
		try {
			return (Zotero.Collections.getByParent(id) || []).filter(c => c && !c.deleted);
		}
		catch (e) {
			return [];
		}
	}

	/** The picker's collections of a library (every level), with their item counts (sub-collections included). */
	function libraryNodes(libraryID) {
		let A = ZB().adapter;
		let out = [];
		let seen = new Set();
		let add = (c) => {
			if (!c || c.deleted || seen.has(c.id)) return;
			seen.add(c.id);
			let count = 0;
			try {
				count = A.itemsInCollection(c, true).length;
			}
			catch (e) {}
			out.push({ id: c.id, name: c.name, parentID: c.parentID || null, count });
			for (let child of childCollections(c.id)) add(child);
		};
		try {
			for (let c of Zotero.Collections.getByLibrary(libraryID) || []) {
				if (!c.parentID) add(c);
			}
		}
		catch (e) {
			debug(`no collections: ${e}`);
		}
		return out;
	}

	/** The collection was deleted (in the trash) or erased since it was read. */
	function collectionGone(collection) {
		try {
			if (!collection || collection.deleted) return true;
			let again = Zotero.Collections.get(collection.id);
			return !again || !!again.deleted;
		}
		catch (e) {
			return false;
		}
	}

	/** A planet (two or more sub-collections) or an island of one: 開啟群島地圖 can show it. */
	function planetOrIsland(collection) {
		if (!collection) return false;
		if (childCollections(collection.id).length >= PLANET_MIN_ISLANDS) return true;
		return !!collection.parentID && childCollections(collection.parentID).length >= PLANET_MIN_ISLANDS;
	}

	/** Select items in the main window: the project's collection first, else the library root when they are not in view. */
	async function selectInMain(ids, win, collection) {
		let pane = null;
		try {
			pane = (win && win.ZoteroPane) || Zotero.getActiveZoteroPane();
		}
		catch (e) {}
		if (!pane || !pane.selectItems || !ids.length) return 0;
		try {
			let current = pane.getSelectedCollection ? pane.getSelectedCollection() : null;
			if (collection && (!current || current.id !== collection.id) && pane.collectionsView && pane.collectionsView.selectCollection) {
				await pane.collectionsView.selectCollection(collection.id);
			}
		}
		catch (e) {
			debug(`collection not selected: ${e}`);
		}
		let found = await pane.selectItems(ids);
		if (typeof found === "number" && found < ids.length) found = await pane.selectItems(ids, true);
		try {
			if (win && win.focus) win.focus();
		}
		catch (e) {}
		return typeof found === "number" ? found : ids.length;
	}

	function commandsAPI() {
		return ZB().commands;
	}

	/** A catalog command shows right now (its switch, its condition). */
	function commandShown(id) {
		try {
			let C = commandsAPI();
			let c = C.get(id);
			return !!c && C.isVisible(c);
		}
		catch (e) {
			return false;
		}
	}

	async function settingsNow() {
		return attempt("the settings", async () => {
			let M = ZB().main;
			return (M && M.readSettings ? await M.readSettings() : null) || {};
		}, {});
	}

	/**
	 * Draw the window into rootEl and keep it up to date. ctx: { mainWin, onClose }. Returns the view:
	 * { show(collection), refresh(), collection(), model(), facts(), settings(), busy() } (tests use it too).
	 */
	function renderWindow(doc, rootEl, ctx) {
		let win = doc.defaultView;
		let h = (tag, attrs = {}, ...children) => {
			let el = doc.createElementNS(HTML_NS, tag);
			for (let [k, v] of Object.entries(attrs)) {
				if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? "true" : v);
			}
			for (let c of children) {
				if (c !== null && c !== undefined && c !== false) el.append(c);
			}
			return el;
		};
		let state = { collection: null, facts: null, model: null, settings: {}, json: "", token: 0, loading: null, loadedAt: 0, first: true };

		let title = h("h1", { id: "zb-pj-title", class: "zb-cl-title zb-pj-title" });
		let select = h("select", { id: "zb-pj-collection", class: "zb-pj-select", "data-zb-focus": "collection" });
		let refreshButton = h("button", { type: "button", id: "zb-pj-refresh", class: "zb-pj-refresh", "data-zb-focus": "refresh" }, TEXT.refresh);
		let head = h("header", { class: "zb-cl-head zb-pj-head" }, title,
			h("div", { class: "zb-pj-pick" }, h("label", { for: "zb-pj-collection", class: "zb-pj-pick-label" }, TEXT.pick), select, refreshButton));
		let banner = h("div", { id: "zb-pj-banner", class: "zb-pj-banner", role: "status", "aria-live": "polite" });
		let list = h("ol", { id: "zb-pj-stages", class: "zb-pj-stages", "aria-label": TEXT.stages });
		let body = h("div", { class: "zb-cl-list zb-pj-body" }, banner, list, h("p", { class: "zb-pj-fine" }, TEXT.fine));
		let message = h("p", { id: "zb-pj-message", class: "zb-cl-summary zb-pj-message", role: "status", "aria-live": "polite" });
		let buttons = h("div", { class: "zb-cl-buttons zb-pj-buttons" });
		rootEl.replaceChildren(head, body, h("footer", { class: "zb-cl-foot zb-pj-foot" }, message, buttons));

		let say = (text) => {
			message.textContent = text || "";
		};

		let setTitle = () => {
			let text = state.collection ? TEXT.title(state.collection.name || "") : TEXT.windowTitle;
			title.textContent = text;
			try {
				doc.title = text;
				if (doc.documentElement) doc.documentElement.setAttribute("title", text);
			}
			catch (e) {}
		};

		// ---------- the picker ----------

		let fillPicker = () => {
			let libraryID = state.collection ? state.collection.libraryID : Zotero.Libraries.userLibraryID;
			let rows = pickerRows(libraryNodes(libraryID));
			let options = [];
			if (!state.collection) options.push(h("option", { value: "" }, TEXT.pickNone));
			for (let r of rows) options.push(h("option", { value: String(r.id), "data-zb-depth": String(r.depth) }, r.label));
			select.replaceChildren(...options);
			select.value = state.collection ? String(state.collection.id) : "";
			select.disabled = !rows.length;
			return rows;
		};

		select.addEventListener("change", () => {
			let id = Number(select.value);
			if (!id) return;
			let c = null;
			try {
				c = Zotero.Collections.get(id);
			}
			catch (e) {}
			if (c) show(c);
		});
		refreshButton.addEventListener("click", () => {
			if (state.collection) load();
			else fillPicker();
		});

		// ---------- running steps and links ----------

		let settle = (p) => {
			Promise.resolve(p).catch(() => null).then(() => {
				if (!win.closed && state.collection) load();
			});
			return p;
		};

		/** Run a catalog command (or an entry standing for one) on the project's collection and these items. */
		let runCommand = (id, items = [], entry = null) => {
			let C = commandsAPI();
			let cmd = C.get(id);
			if (!cmd) return Promise.resolve(null);
			let sel = selectionFor(ctx.mainWin, state.collection, items);
			let a = C.availability(cmd, sel);
			if (!a.ok) {
				say(a.reason === "off" ? TEXT.off : TEXT.needs);
				return Promise.resolve(null);
			}
			return settle(C.execute(entry || cmd, sel));
		};

		let selectPapers = async (ids) => {
			let n = 0;
			try {
				n = await runtime.selectItems(ids.slice(), ctx.mainWin, state.collection);
			}
			catch (e) {
				Zotero.logError(e);
			}
			say(TEXT.selected(typeof n === "number" ? n : ids.length));
			return n;
		};

		/** A next step: select its papers in the main window, run its command (stage 3's import in review mode). */
		let runStep = async (next) => {
			if (!next) return null;
			let ids = Array.isArray(next.select) ? next.select : [];
			if (ids.length) await selectPapers(ids);
			if (!next.command) return null;
			let items = [];
			if (ids.length) {
				try {
					items = (Zotero.Items.get(ids) || []).filter(Boolean);
				}
				catch (e) {
					items = [];
				}
			}
			let entry = null;
			if (next.command === "topic-bot-import") {
				// 勾選清單 for review (topic-bot.js, B2a); without that option the module imports what is ticked as before
				entry = {
					id: "topic-bot-import",
					run: (sel) => {
						let T = ZB().topicBot;
						return T && typeof T.importChecked === "function" ? T.importChecked(sel.collection, { review: true }) : null;
					},
				};
			}
			say(TEXT.started(next.label));
			return runCommand(next.command, items, entry);
		};

		let openLink = (link) => {
			if (!link) return null;
			try {
				if (link.kind === "note") return ZB().main.openNote(state.settings, link.target);
				if (link.kind === "file") return Zotero.launchFile(link.target);
				if (link.kind === "zotero") return selectPapers(Array.isArray(link.target) ? link.target : [link.target]);
				if (link.kind === "command") return runCommand(link.target);
			}
			catch (e) {
				Zotero.logError(e);
			}
			return null;
		};

		let copy = () => {
			try {
				runtime.copy(plainText(state.model));
				say(TEXT.copied);
			}
			catch (e) {
				Zotero.logError(e);
			}
		};

		// ---------- drawing ----------

		let button = (attrs, text, onClick) => {
			let b = h("button", Object.assign({ type: "button" }, attrs), text);
			b.addEventListener("click", (ev) => {
				ev.preventDefault();
				onClick();
			});
			return b;
		};

		let card = (s, current) => {
			let titleID = `zb-pj-stage-${s.id}-title`;
			let look = s.unreadable ? "unreadable" : s.state;
			let section = h("section", {
				class: `zb-pj-stage is-${look}${current ? " is-current" : ""}`, "aria-labelledby": titleID,
				"aria-current": current ? "step" : null, "data-zb-stage": s.id, "data-zb-state": s.state,
			});
			let chip = h("span", { class: `zb-pj-chip is-${look}`, "data-zb-chip": s.id }, s.unreadable ? UNREADABLE : STATE_LABELS[s.state]);
			let headRow = h("div", { class: "zb-pj-stage-head" }, h("h2", { id: titleID, class: "zb-pj-stage-title" }, s.label), chip);
			section.append(headRow);
			if (s.state === "off") {
				// One line: the caption, 已關閉 and where to turn it on
				headRow.append(h("span", { class: "zb-pj-off" }, s.lines.join("；")));
				return h("li", { class: "zb-pj-item" }, section);
			}
			if (!s.unreadable && s.lines.length) section.append(h("ul", { class: "zb-pj-lines" }, ...s.lines.map(l => h("li", {}, l))));
			if (s.next) {
				section.append(h("div", { class: "zb-pj-next" }, h("span", { class: "zb-pj-label" }, TEXT.next),
					button({ class: "zb-pj-step", "data-zb-step": s.id, "data-zb-command": s.next.command || null, "data-zb-focus": `step:${s.id}` },
						s.next.label, () => runStep(s.next))));
			}
			if (s.links.length) {
				section.append(h("div", { class: "zb-pj-links" }, h("span", { class: "zb-pj-label" }, TEXT.links),
					...s.links.map((l, k) => button({ class: "zb-pj-link", "data-zb-link": l.kind, "data-zb-focus": `link:${s.id}:${k}` }, l.label, () => openLink(l)))));
			}
			return h("li", { class: "zb-pj-item" }, section);
		};

		let footer = () => {
			let out = [];
			let c = state.collection;
			if (c && commandShown("dashboard") && state.settings && state.settings.vaultPath) {
				out.push(button({ "data-zb-foot": "dashboard", "data-zb-focus": "foot:dashboard" }, TEXT.dashboard, () => runCommand("dashboard")));
			}
			let topic = state.facts && state.facts.write && state.facts.write.topicLink;
			if (c && topic) out.push(button({ "data-zb-foot": "topic", "data-zb-focus": "foot:topic" }, TEXT.topic, () => openLink({ kind: "note", target: topic })));
			if (c && commandShown("planet-map") && planetOrIsland(c)) {
				out.push(button({ "data-zb-foot": "planet", "data-zb-focus": "foot:planet" }, TEXT.planet, () => runCommand("planet-map")));
			}
			if (state.model) out.push(button({ "data-zb-foot": "copy", "data-zb-focus": "foot:copy" }, TEXT.copy, copy));
			out.push(button({ "data-zb-foot": "close", "data-zb-focus": "foot:close" }, TEXT.close, () => ctx.onClose()));
			buttons.replaceChildren(...out);
		};

		/** Redraw keeping keyboard focus on the same control (by its data-zb-focus). */
		let keepFocus = (fn) => {
			let active = doc.activeElement;
			let key = active && active.getAttribute ? active.getAttribute("data-zb-focus") : null;
			fn();
			if (!key) return;
			let again = rootEl.querySelector(`[data-zb-focus="${key}"]`);
			if (again && again !== doc.activeElement) {
				try {
					again.focus();
				}
				catch (e) {}
			}
		};

		let draw = () => keepFocus(() => {
			let m = state.model;
			banner.replaceChildren();
			list.replaceChildren();
			if (!m) {
				footer();
				return;
			}
			let cur = currentStage(m);
			let desk = ZB().workspace;
			if (desk && state.settings.vaultPath && state.facts.key) {
				if (m.resume) {
					banner.append(h("span", { class: "zb-pj-where" }, m.resume.text),
						button({ class: "zb-pj-primary" }, desk.openLabel, () => ZB().main.openNote(state.settings, m.resume.rel)));
				}
				banner.append(button({}, desk.nextLabel, async () => {
					try {
						if (await desk.next(doc.defaultView, state.settings, state.facts.key, state.collection.name)) await load();
					}
					catch (e) { Services.prompt.alert(doc.defaultView, "ZotMax", String(e.message || e)); }
				}));
			}
			if (!m.resume && cur) {
				banner.append(h("span", { class: "zb-pj-where" }, TEXT.where(cur.label)));
				if (cur.next) {
					banner.append(button({ class: "zb-pj-primary", "data-zb-step": `current:${cur.id}`, "data-zb-command": cur.next.command || null, "data-zb-focus": "primary" },
						cur.next.label, () => runStep(cur.next)));
				}
			}
			else if (!m.resume) {
				banner.append(h("span", { class: "zb-pj-where" }, TEXT.allOff));
			}
			list.append(...m.stages.map(s => card(s, cur && cur.id === s.id)));
			footer();
		});

		let drawPicker = (rows) => {
			banner.replaceChildren(h("span", { class: "zb-pj-where" }, rows.length ? TEXT.picker : TEXT.noCollections));
			list.replaceChildren();
			footer();
		};

		// ---------- reading ----------

		let load = () => {
			let collection = state.collection;
			if (!collection) return Promise.resolve(null);
			// Deleted (trash) or erased since it was chosen: the picker, never the gone project's cards and steps
			if (collectionGone(collection)) return show(null);
			let token = ++state.token;
			rootEl.setAttribute("aria-busy", "true");
			let run = (async () => {
				try {
					let settings = await settingsNow();
					let facts = await gather(collection, { settings });
					let m = model(facts);
					if (ZB().workspace && settings.vaultPath) {
						m.resume = await attempt("personal next step", () => ZB().workspace.resume(settings, facts.key), null);
					}
					if (token !== state.token) return null;
					state.settings = settings;
					state.facts = facts;
					let json = JSON.stringify(m);
					if (json !== state.json) {
						state.model = m;
						state.json = json;
						draw();
					}
					else {
						keepFocus(footer);
					}
					return m;
				}
				catch (e) {
					Zotero.logError(e);
					if (token === state.token) say(TEXT.readFailed(e.message || e));
					return null;
				}
				finally {
					if (token === state.token) {
						rootEl.removeAttribute("aria-busy");
						state.loading = null;
						state.loadedAt = Date.now();
					}
				}
			})();
			state.loading = run;
			return run;
		};

		/** Show a project (a collection), or the picker for null. Resolves with its model. */
		let show = async (collection) => {
			state.collection = collection && !collection.deleted ? collection : null;
			state.facts = null;
			state.model = null;
			state.json = "";
			state.token++;
			say("");
			setTitle();
			let rows = fillPicker();
			if (!state.collection) {
				drawPicker(rows);
				if (state.first) {
					state.first = false;
					try {
						select.focus();
					}
					catch (e) {}
				}
				return null;
			}
			remember(state.collection);
			banner.replaceChildren(h("span", { class: "zb-pj-where" }, TEXT.loading));
			list.replaceChildren();
			footer();
			let m = await load();
			if (state.first && m) {
				state.first = false;
				let target = rootEl.querySelector(".zb-pj-primary") || select;
				try {
					target.focus();
				}
				catch (e) {}
			}
			return m;
		};

		// Esc closes; the window reads again when it comes back to the front
		doc.addEventListener("keydown", (ev) => {
			if (ev.key !== "Escape" || ev.defaultPrevented) return;
			ev.preventDefault();
			ev.stopPropagation();
			ctx.onClose();
		});
		win.addEventListener("focus", (ev) => {
			if (ev.target !== win && ev.target !== doc) return;
			if (!state.collection || state.loading || Date.now() - state.loadedAt < runtime.refocusMs) return;
			load();
		});

		setTitle();
		return {
			show, refresh: load, runStep, openLink,
			collection: () => state.collection, model: () => state.model, facts: () => state.facts, settings: () => state.settings,
			busy: () => state.loading,
		};
	}

	function closeDialog(dialog) {
		try {
			if (dialog && !dialog.closed) dialog.close();
		}
		catch (e) {}
	}

	function forget(win, entry) {
		if (windows.get(win) !== entry) return;
		windows.delete(win);
		try {
			if (entry.onUnload) win.removeEventListener("unload", entry.onUnload);
		}
		catch (e) {}
	}

	/**
	 * 研究專案頁… (commands.PROJECT): the window for a collection; null → the last project (pref project.last), else the
	 * picker. One window per main window: an open one comes to the front (showing `collection` when one is given).
	 * opts.onOpen(dialog, view) once it is drawn (tests). Resolves with the dialog window, or null.
	 */
	async function open(collection, win, opts = {}) {
		let Z = ZB();
		if (!enabled()) {
			try {
				if (Z.main && Z.main.notifyFeatureOff) Z.main.notifyFeatureOff(FEATURE);
			}
			catch (e) {
				Zotero.logError(e);
			}
			return null;
		}
		win = win || Zotero.getMainWindow();
		let target = collection && !collection.deleted ? collection : null;
		let entry = windows.get(win);
		if (entry && entry.dialog && !entry.dialog.closed) {
			try {
				entry.dialog.focus();
			}
			catch (e) {}
			// Still being drawn: it shows this collection once it is
			if (!entry.view) {
				if (target) entry.target = target;
				return entry.dialog;
			}
			let shown = entry.view.collection();
			if (target && (!shown || shown.id !== target.id)) await entry.view.show(target);
			return entry.dialog;
		}
		if (entry) forget(win, entry);
		if (!target) target = lastProject();
		entry = { dialog: null, view: null, onUnload: null, target };
		try {
			entry.dialog = win.openDialog(WINDOW_URL, `${WINDOW_NAME}-${++openCount}`, "chrome,dialog=no,resizable,centerscreen");
			windows.set(win, entry);
			entry.onUnload = () => {
				closeDialog(entry.dialog);
				forget(win, entry);
			};
			try {
				win.addEventListener("unload", entry.onUnload);
			}
			catch (e) {}
			let rootEl = await Z.palette.waitForDialog(entry.dialog, { root: WINDOW_ROOT, what: "研究專案頁沒有開啟" });
			if (windows.get(win) !== entry) return null;
			entry.view = renderWindow(entry.dialog.document, rootEl, {
				mainWin: win,
				onClose: () => {
					closeDialog(entry.dialog);
					forget(win, entry);
				},
			});
			let shown = entry.view.show(entry.target);
			if (opts.onOpen) opts.onOpen(entry.dialog, entry.view);
			await shown;
			return entry.dialog;
		}
		catch (e) {
			// Closed on purpose while it was loading (shutdown, the main window closing): nothing to report
			let dropped = !!entry.dialog && windows.get(win) !== entry;
			closeDialog(entry.dialog);
			forget(win, entry);
			if (dropped) return null;
			Zotero.logError(e);
			try {
				Z.main.notify(HEADLINE, TEXT.failed(e.message || e));
			}
			catch (x) {}
			return null;
		}
	}

	/** Close the window of a main window (default: every one). */
	function close(win) {
		for (let [w, entry] of [...windows]) {
			if (win && w !== win) continue;
			closeDialog(entry.dialog);
			forget(w, entry);
		}
	}

	/** At shutdown (palette.shutdown): every window closes, no listener stays on a main window. */
	function shutdown() {
		close();
	}

	return {
		FEATURE, STAGES, CAPTIONS, STATE_LABELS, STATE_ICONS, SWITCHES, TITLE, OFF_LINE, UNREADABLE, TAIL, NO_FOLDER_LINE, runtime,
		WINDOW_URL, WINDOW_ROOT, LAST_PREF, TEXT,
		// pure
		model, currentStage, markdownBlock, plainText, vocabTerms, pickerRows, selectionFor,
		// Zotero (read-only)
		enabled, collectionForPath, gather, modelFor, blockFor,
		// the window
		open, close, shutdown, renderWindow, collectionForKey, lastProject, planetOrIsland,
		get isOpen() { return [...windows.values()].some(e => e.dialog && !e.dialog.closed); },
		get windowCount() { return windows.size; },
	};
});
