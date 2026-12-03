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
 * The window (project.xhtml) is built on the same model; see DESIGN.md › 研究專案頁.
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

		inbox(f, { now }) {
			let pending = num(f.pending);
			let high = num(f.high);
			let last = localDay(f.at);
			let lines = [f.bot ? `每日機器人：待看 ${pending} 篇（⭐⭐⭐ ${high}），${last ? `上次 ${last}` : "還沒跑過"}` : "還沒有每日機器人"];
			let steps = [];
			if (f.bot && pending) steps.push({ command: "topic-bot-import", label: `勾選待看的 ${pending} 篇（⭐⭐⭐ ${high}）` });
			if (!f.bot) steps.push({ command: "topic-bot-setup", label: "建立每日 PubMed 機器人" });
			else if (daysSince(f.at, now) > BOT_STALE_DAYS) {
				steps.push({ command: "topic-bot-run", label: last ? `機器人 ${Math.floor(daysSince(f.at, now))} 天沒跑了：現在跑一次` : "讓機器人跑第一次" });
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
	 * { name, path, stages: [{ id, n, caption, label, state, lines, next: { command, label, select? } | null, links,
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
			let next = step ? Object.assign({ command: step.command || null, label: step.label }, step.select ? { select: step.select.slice() } : {}) : null;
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
		if (s.id === "inbox" && s.next) parts.push(`➡️ ${s.next.label}`);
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
		let banner = cur ? `你現在在：**${cur.label}**${cur.next ? ` · 下一步：${cur.next.label}` : ""}` : "";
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

	// Test hooks
	let runtime = {
		now: () => new Date(),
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
			let included = facts.screen ? facts.screen.includedIDs : [];
			let papers = included.length ? items.filter(i => included.includes(i.id)) : items;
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
				if (Z.progressReport) out.report = await attempt("the progress report", () => Z.progressReport.latestReport(settings), null);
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

	return {
		FEATURE, STAGES, CAPTIONS, STATE_LABELS, STATE_ICONS, SWITCHES, TITLE, OFF_LINE, UNREADABLE, TAIL, runtime,
		// pure
		model, currentStage, markdownBlock, plainText, vocabTerms,
		// Zotero (read-only)
		enabled, collectionForPath, gather, modelFor, blockFor,
	};
});
