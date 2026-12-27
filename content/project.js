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
 * With 證據摘記與下一步 on (evidence-notes.js), facts.notes and model.notes hold the student's own notes of the project:
 * 我的下一步 in a block under the banner (written, reworded and finished in place), the evidence notes folded into stage 5
 * and the claims into stage 6, 「我的下一步：…」 in the Markdown. 「儲存」 and 「做完了」 there are the window's only writes to
 * the notes. With the switch off facts.notes is not there, and everything above is as it was before 1.4.0.
 *
 * The functions down to "Zotero" are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), require("./records.js"), require("./evidence-notes.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).project = factory(root.ZB.core, root.ZB.records, root.ZB.evidenceNotes, root);
	}
})(this, function (core, records, evidenceNotes, scope) {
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
		read: ["sync", "aiNotes", "appraisalForm", "appraisalCoach", "grade", "evidenceNotes"],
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
	// 我的下一步: this many at first, the others behind 「還有 n 個」
	const STEPS_SHOWN = 3;
	const SENTENCE = 90;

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
			let unread = ids(f.unread);
			let unappraised = ids(f.unappraised);
			let read = num(f.read);
			let verified = num(f.verified);
			let grade = num(f.grade);
			let unrated = num(f.gradeUnrated);
			let withAI = Math.max(0, n - missing.length);
			let lines = [f.ai === false && !withAI ? `${n} 篇要讀：已讀 ${read}/${n}、評讀已核對 ${verified}/${n}`
				: `${n} 篇要讀：AI 筆記 ${withAI}/${n}、已讀 ${read}/${n}、評讀已核對 ${verified}/${n}`];
			if (on("grade")) {
				lines.push(!unrated ? (grade ? `GRADE：${grade} 個結果指標` : "還沒有 GRADE")
					: grade ? `GRADE：評好 ${grade} 個結果指標，還有 ${unrated} 個沒評` : `GRADE：${unrated} 個結果指標還沒評`);
			}
			let started = n - missing.length > 0 || num(f.status) > 0 || num(f.appraised) > 0;
			let state = !n || !started ? "todo"
				: read === n && (!on("appraisalForm") || verified === n) && (!on("grade") || (grade > 0 && !unrated)) ? "done" : "doing";
			let steps = [];
			let toGrade = n && (!grade || unrated) ? { command: "grade", label: "為主要結果指標評 GRADE 證據確定性" } : null;
			let toVerify = unverified.length ? { command: null, feature: "appraisalForm", label: `選出評讀還沒核對的 ${unverified.length} 篇`, select: unverified } : null;
			let unreadLabel = `選出還沒讀的 ${unread.length} 篇`;
			// Without AI there is nothing to make AI notes with, and the steps are 1.5.1's (f.ai undefined: not looked up)
			if (f.ai === false) {
				if (unread.length) steps.push({ command: null, feature: "sync", label: unreadLabel, select: unread });
				steps.push(toVerify, toGrade);
			}
			else {
				if (missing.length) steps.push({ command: "sync", feature: "aiNotes", label: `替 ${missing.length} 篇產生 AI 筆記`, select: missing });
				if (unread.length) steps.push({ command: null, feature: "status", label: unreadLabel, select: unread });
				// Without 閱讀狀態 nothing says 已讀 and the step above never shows, so this one says to read first
				if (unappraised.length) steps.push({ command: null, feature: "appraisalForm", select: unappraised,
					label: on("status") ? `選出還沒評讀的 ${unappraised.length} 篇` : `選出還沒評讀的 ${unappraised.length} 篇，先讀再評讀` });
				steps.push(toVerify);
				// GRADE's risk of bias needs the papers read and the student's own appraisals
				if ((read >= n || !on("status")) && (!on("appraisalForm") || verified)) steps.push(toGrade);
			}
			let links = [{ label: "評讀總表", kind: "command", target: "appraisal-summary" }];
			if (f.gradeLink) links.push({ label: "GRADE 證據摘要", kind: "note", target: f.gradeLink });
			return { state, lines, steps: state === "done" ? [] : steps.filter(Boolean), links };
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

	/**
	 * facts.notes (evidenceNotes.read) as the page shows it: { steps: [… day], papers: [{ paper, retracted, items }] (the
	 * evidence notes by paper, the paper with the newest note first), claims, newer, missing, failed, lines: { read, write } — the fact
	 * line of stages 5 and 6, "" without any }.
	 */
	function projectNotes(notes, now) {
		let lang = evidenceNotes.language();
		let papers = new Map();
		for (let r of notes.evidence) {
			let key = r.source || r.paper;
			if (!papers.has(key)) papers.set(key, { paper: r.paper || "沒有寫是哪一篇", retracted: false, items: [] });
			let p = papers.get(key);
			p.retracted = p.retracted || r.retracted;
			p.items.push({ id: r.id, text: records.short(r.text, SENTENCE), page: r.page, sub: r.sub, rel: r.rel, uri: r.uri, annotation: r.annotation, source: r.source });
		}
		let claims = notes.claims.map(r => ({ id: r.id, text: records.short(r.text, SENTENCE), sub: r.sub, rel: r.rel, check: r.check }));
		let check = claims.filter(c => c.check).length;
		return {
			steps: notes.steps.map(s => Object.assign({}, s, { day: evidenceNotes.dayLabel(s.time, now, lang) })),
			papers: [...papers.values()], claims, newer: notes.newer, missing: notes.missing, failed: !!notes.failed,
			lines: {
				read: notes.evidence.length ? `證據摘記：${notes.evidence.length} 筆` : "",
				write: claims.length ? `主張：${claims.length} 句${check ? `（${check} 句要回查）` : ""}` : "",
			},
		};
	}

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
	 * unreadable?, fold? (its line about the student's own notes, listed in the window) }], current: a stage id (where the
	 * student is) | null, inbox: stage 3, notes? (projectNotes, when facts.notes is there) }.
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
		let notes = facts.notes ? projectNotes(facts.notes, now) : null;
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
			let fold = (notes && notes.lines[id]) || "";
			return Object.assign(stage, { state: r.state, lines: fold ? [...r.lines, fold] : r.lines, next, links }, fold ? { fold } : {});
		});
		let byID = id => stages.find(s => s.id === id);
		let current = WHERE.map(byID).find(s => !s.unreadable && (s.state === "todo" || s.state === "doing"));
		if (!current) current = [...WHERE].reverse().map(byID).find(s => s.state !== "off") || null;
		return Object.assign({ name: String(facts.name || ""), path: String(facts.path || ""), stages, current: current ? current.id : null, inbox: byID("inbox") },
			notes ? { notes } : {});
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

	/** 「我的下一步：寫信問圖書館（12/20）」, "" without one. The words are the student's: nothing in them may end the page's block. */
	function stepsLine(m) {
		let steps = m.notes ? m.notes.steps : [];
		if (!steps.length) return "";
		let safe = s => records.flat(s).replace(/%%/g, "％％").replace(/<(?=[a-z/!?])/gi, "\\<");
		let words = steps.slice(0, STEPS_SHOWN).map(s => `${s.sub ? `${safe(s.sub)}：` : ""}${safe(s.text)}${s.day ? `（${s.day}）` : ""}`);
		if (steps.length > STEPS_SHOWN) words.push(`還有 ${steps.length - STEPS_SHOWN} 個`);
		return `我的下一步：${words.join("；")}`;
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
		let top = [banner, stepsLine(m)].filter(Boolean);
		let rows = m.stages.map(s => stageLine(s, { links, self: opts.self }));
		if (opts.layout === "board") {
			let body = [...top.map((l, k) => `${l}${k < top.length - 1 ? "  " : ""}`), ...(top.length ? [""] : []), ...rows.map((r, k) => `${r}${k < rows.length - 1 ? "  " : ""}`), "", TAIL];
			return [`> [!zm-project] ${TITLE}`, ...body.map(l => (l ? `> ${l}` : ">"))].join("\n");
		}
		return [`## ${TITLE}`, ...top, rows.map(r => `- ${r}`).join("\n"), TAIL].join("\n\n");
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
	 * read, write } — a stage's facts null when its module is missing or throws; notes (evidenceNotes.read) only while
	 * 證據摘記與下一步 is on.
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
		if (evidenceNotes.enabled() && facts.key) {
			facts.notes = await attempt("the evidence notes", () => evidenceNotes.read(settings, facts.key), { steps: [], evidence: [], claims: [], newer: 0, missing: false, failed: true });
		}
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
			let out = { total: papers.length, aiMissing: [], read: 0, status: 0, appraised: 0, verified: 0, unread: [], unappraised: [], unverified: [], grade: 0, gradeUnrated: 0, gradeLink: "" };
			if (Z.setup && Z.setup.connectedAI) out.ai = await attempt("the AI service", async () => !!(await Z.setup.connectedAI()), true);
			for (let item of papers) {
				if (!(await attempt("an AI note", () => !!A.getAINote(item), false))) out.aiMissing.push(item.id);
				let status = statusCfg ? await attempt("a reading status", () => Z.status.zoteroStatus(tagsOf(item), statusCfg), "") : "";
				if (READ_STATUSES.includes(status)) out.read++;
				else out.unread.push(item.id);
				if (status && status !== "待讀") out.status++;
				let record = Z.appraisalForm ? await attempt("an appraisal", () => Z.appraisalForm.loadRecord(item), null) : null;
				if (record) {
					out.appraised++;
					if (Z.appraisalForm.statusOf(record) === "verified") out.verified++;
					else out.unverified.push(item.id);
				}
				else {
					out.unappraised.push(item.id);
				}
			}
			if (Z.grade) {
				let table = await attempt("the GRADE table", () => Z.grade.tableFor(collection), null);
				let named = table && Z.grade.hasContent(table) ? table.outcomes.filter(o => o.name) : [];
				out.grade = named.filter(o => Z.grade.certainty(o).judged).length;
				out.gradeUnrated = named.length - out.grade;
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
		screenNext: "接下來一篇一篇看：點其中一篇，讀右邊的摘要（待全文篩選的讀全文），再按右鍵，選「ZotMax → 篩選所選文獻」。",
		started: label => `「${label}」已開始；做完回到這裡會自動更新。`,
		off: "這一步的功能已關閉：到 設定 → ZotMax → 功能 打開。",
		needs: "這一步需要先在主視窗選取文獻。",
		fine: "只讀 Zotero 和你的筆記，不連網、不呼叫 AI。下一步只是建議，做不做由你決定。",
		fineNotes: "只讀 Zotero 和你的筆記，不連網、不呼叫 AI；你按按鈕時才會寫筆記。下一步只是建議，做不做由你決定。",
		mine: "我的下一步",
		addStep: "＋ 寫下我的下一步",
		writeStep: "寫下我的下一步",
		stepExample: "例如：寫信問圖書館有沒有全文",
		day: d => `（${d}）`,
		from: name => `${name}：`,
		finish: "做完了",
		reword: "修改",
		save: "儲存",
		cancel: "取消",
		moreSteps: n => `還有 ${n} 個`,
		fewerSteps: "收起",
		finished: text => `「${text}」做完了。`,
		stepChanged: "這個下一步在別的地方改過、做完或刪掉了，這裡已經重新讀取。",
		stepLost: "還沒存：原來的下一步在別的地方改過、做完或刪掉了。按「儲存」會另外存成一個新的下一步，按「取消」就不存。",
		notesMissing: path => `找不到筆記資料夾「${path}」，存在裡面的下一步、證據摘記和主張現在讀不到。`,
		notesFailed: "你存的下一步、證據摘記和主張現在讀不到。按「重新整理」再試一次。",
		notesNewer: n => `有 ${n} 則是較新版的 ZotMax 寫的，這裡沒有列出來。請先更新這台電腦的 ZotMax。`,
		retracted: "已撤稿",
		check: "要回查",
		checkWhy: "要回查：引用的文獻已撤稿，或引用的證據摘記找不到了。打開主張，看看還能不能這樣寫。",
		openPDF: "回到 PDF",
		openInZotero: "在 Zotero 開啟",
		noSource: "在 Zotero 找不到這段原文，可能已經刪掉了。",
		failed: e => `研究專案頁沒有開啟（${e}）。可以改用工具列的 ZotMax 按鈕或右鍵選單。`,
		readFailed: e => `讀不到這個研究專案（${e}）。`,
	};

	let openCount = 0;
	// 我的下一步 being typed: "<project key>|<step>" → { value, error, busy, step, lost }. Kept until saved or cancelled,
	// also when the window is drawn again, shows another project or closes. lost: the step it rewords is gone
	let stepDrafts = new Map();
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
			// Zotero 11 can have several selected
			let selected = pane.getSelectedCollections ? pane.getSelectedCollections() : [];
			if (collection && (selected.length !== 1 || selected[0].id !== collection.id) && pane.collectionsView && pane.collectionsView.selectCollection) {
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
		let state = { collection: null, facts: null, model: null, settings: {}, json: "", token: 0, loading: null, loadedAt: 0, first: true,
			// The notes lists the student opened, and whether every step is listed
			open: new Set(), allSteps: false, stale: false };

		let title = h("h1", { id: "zb-pj-title", class: "zb-cl-title zb-pj-title" });
		let select = h("select", { id: "zb-pj-collection", class: "zb-pj-select", "data-zb-focus": "collection" });
		let refreshButton = h("button", { type: "button", id: "zb-pj-refresh", class: "zb-pj-refresh", "data-zb-focus": "refresh" }, TEXT.refresh);
		let head = h("header", { class: "zb-cl-head zb-pj-head" }, title,
			h("div", { class: "zb-pj-pick" }, h("label", { for: "zb-pj-collection", class: "zb-pj-pick-label" }, TEXT.pick), select, refreshButton));
		let banner = h("div", { id: "zb-pj-banner", class: "zb-pj-banner", role: "status", "aria-live": "polite" });
		let list = h("ol", { id: "zb-pj-stages", class: "zb-pj-stages", "aria-label": TEXT.stages });
		// 我的下一步: in the window only while its switch is on, and outside the banner, which is read out when it changes
		let mine = h("section", { id: "zb-pj-mine", class: "zb-pj-mine", "aria-label": TEXT.mine });
		let fine = h("p", { class: "zb-pj-fine" }, TEXT.fine);
		let body = h("div", { class: "zb-cl-list zb-pj-body" }, banner, list, fine);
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
			let running = C.execute(entry || cmd, sel);
			bringForward(running);
			return settle(running);
		};

		/** A command's dialog opens in the main window, which this page can cover: the main window comes to the front. */
		let bringForward = (running) => {
			let main = ctx.mainWin;
			let open = () => (main.document.querySelectorAll ? [...main.document.querySelectorAll("dialog")].filter(d => d.open).length : 0);
			let done = false;
			Promise.resolve(running).catch(() => null).then(() => {
				done = true;
			});
			let look = (left) => {
				try {
					if (main.closed || win.closed) return;
					if (open()) main.focus();
					else if (left && !done) win.setTimeout(look, 100, left - 1);
				}
				catch (e) {
					debug(`main window not brought forward: ${e}`);
				}
			};
			look(50);
		};

		/** screen: papers to screen; what to do with them is said here and in the main window, which now covers this page. */
		let selectPapers = async (ids, screen = false) => {
			let n = 0;
			try {
				n = await runtime.selectItems(ids.slice(), ctx.mainWin, state.collection);
			}
			catch (e) {
				Zotero.logError(e);
			}
			let text = TEXT.selected(typeof n === "number" ? n : ids.length) + (screen && n ? TEXT.screenNext : "");
			say(text);
			if (screen && n) ZB().main.notify(HEADLINE, text);
			return n;
		};

		/** A next step: select its papers in the main window, run its command (stage 3's import in review mode). */
		let runStep = async (next, stageID) => {
			if (!next) return null;
			let ids = Array.isArray(next.select) ? next.select : [];
			if (ids.length) await selectPapers(ids, stageID === "screen");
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
				onClick(ev);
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
			// The line about the student's own notes is the heading of their list
			let lines = s.fold ? s.lines.filter(l => l !== s.fold) : s.lines;
			if (!s.unreadable && lines.length) section.append(h("ul", { class: "zb-pj-lines" }, ...lines.map(l => h("li", {}, l))));
			if (s.fold) section.append(notesList(s));
			if (s.next) {
				section.append(h("div", { class: "zb-pj-next" }, h("span", { class: "zb-pj-label" }, TEXT.next),
					button({ class: "zb-pj-step", "data-zb-step": s.id, "data-zb-command": s.next.command || null, "data-zb-focus": `step:${s.id}` },
						s.next.label, () => runStep(s.next, s.id))));
			}
			if (s.links.length) {
				section.append(h("div", { class: "zb-pj-links" }, h("span", { class: "zb-pj-label" }, TEXT.links),
					...s.links.map((l, k) => button({ class: "zb-pj-link", "data-zb-link": l.kind, "data-zb-focus": `link:${s.id}:${k}` }, l.label, () => openLink(l)))));
			}
			return h("li", { class: "zb-pj-item" }, section);
		};

		/** The evidence notes by paper (stage 5) or the claims (stage 6), folded under their count. */
		let notesList = (s) => {
			let notes = state.model.notes;
			let details = h("details", { class: "zb-pj-notes", "data-zb-notes": s.id }, h("summary", { "data-zb-focus": `notes:${s.id}` }, s.fold));
			details.open = state.open.has(s.id);
			details.addEventListener("toggle", () => {
				if (details.open) state.open.add(s.id);
				else state.open.delete(s.id);
			});
			let tag = text => h("span", { class: "zb-pj-tag" }, text);
			let sentence = r => button({ class: "zb-pj-link", "data-zb-note": r.id, "data-zb-focus": `note:${r.id}` }, r.text, () => openLink({ kind: "note", target: r.rel }));
			let from = r => (r.sub ? h("span", { class: "zb-pj-sub" }, r.sub) : null);
			if (s.id === "write") {
				details.append(h("ul", { class: "zb-pj-lines" }, ...notes.claims.map(c => h("li", {}, sentence(c), from(c), c.check ? tag(TEXT.check) : null))));
				if (notes.claims.some(c => c.check)) details.append(h("p", { class: "zb-pj-hint" }, TEXT.checkWhy));
				return details;
			}
			for (let p of notes.papers) {
				details.append(h("p", { class: "zb-pj-paper" }, p.paper, p.retracted ? tag(TEXT.retracted) : null),
					h("ul", { class: "zb-pj-lines" }, ...p.items.map(r => h("li", {}, sentence(r),
						r.page ? h("span", { class: "zb-pj-page" }, `p. ${r.page}`) : null, from(r),
						r.uri || r.source ? button({ class: "zb-pj-link zb-pj-quiet", "data-zb-source": r.id, "data-zb-focus": `source:${r.id}` },
							/^zotero:\/\/open-pdf\//.test(r.uri) ? TEXT.openPDF : TEXT.openInZotero, () => openSource(r)) : null))));
			}
			return details;
		};

		let openSource = async (r) => {
			let found = false;
			try {
				found = await evidenceNotes.openSource(r, ctx.mainWin);
			}
			catch (e) {
				Zotero.logError(e);
			}
			if (!found) say(TEXT.noSource);
		};

		// ---------- 我的下一步 ----------

		let draftKey = step => `${state.facts.key}|${step ? `${step.id}|${step.text}` : ""}`;

		/** The line to type a step in: a new one, or one worded anew. Enter saves, Esc cancels. */
		let stepForm = (key, name) => {
			let draft = stepDrafts.get(key);
			let step = draft.lost ? null : draft.step;
			let input = h("input", { type: "text", id: `zb-pj-mine-${name}`, "data-zb-focus": `mine:input:${name}`, placeholder: step ? null : TEXT.stepExample, "aria-describedby": `zb-pj-mine-${name}-error` });
			input.value = draft.value;
			input.readOnly = !!draft.busy;
			input.addEventListener("input", () => {
				draft.value = input.value;
			});
			let done = () => {
				stepDrafts.delete(key);
				drawMine(true);
				let to = mine.querySelector(`[data-zb-focus="${step ? `mine:reword:${name}` : "mine:add"}"]`) || mine.querySelector('[data-zb-focus="mine:add"]');
				if (to) to.focus();
			};
			let save = async () => {
				if (draft.busy) return;
				draft.busy = true;
				draft.error = "";
				let project = { key: state.facts.key, name: state.facts.path };
				try {
					let settings = await settingsNow();
					if (!step) await evidenceNotes.addStep(settings, project, draft.value);
					else if (!await evidenceNotes.rewordStep(settings, step, draft.value)) {
						// Not in its note any more: read again, the form says so and keeps the words (see drawMine)
						draft.busy = false;
						if (win.closed || !state.facts || state.facts.key !== project.key) return;
						await load();
						drawMine(true);
						focusStep(draft.lost ? lostName(key) : name);
						return;
					}
				}
				catch (e) {
					let known = e instanceof evidenceNotes.Problem;
					if (!known) Zotero.logError(e);
					draft.busy = false;
					draft.error = known ? e.message : evidenceNotes.MESSAGES.notWritten(e.message || e);
					if (win.closed) return;
					drawMine(true);
					focusStep(name);
					return;
				}
				stepDrafts.delete(key);
				if (win.closed || !state.facts || state.facts.key !== project.key) return;
				await load();
				done();
			};
			let form = h("div", { class: "zb-pj-form" },
				h("label", { for: `zb-pj-mine-${name}` }, step ? TEXT.reword : TEXT.writeStep), input,
				button({ "data-zb-focus": `mine:save:${name}` }, TEXT.save, save),
				button({ "data-zb-focus": `mine:cancel:${name}` }, TEXT.cancel, done),
				h("p", { id: `zb-pj-mine-${name}-error`, class: "zb-pj-error", role: "alert" }, draft.error || null));
			form.addEventListener("keydown", (ev) => {
				if (ev.isComposing || (ev.key !== "Escape" && !(ev.key === "Enter" && ev.target === input))) return;
				// Esc closes the window only when nothing is being typed
				ev.preventDefault();
				ev.stopPropagation();
				if (ev.key === "Enter") save();
				else if (!draft.busy) done();
			});
			return form;
		};

		let lostName = key => `lost-${stepDrafts.get(key).step.id}`;

		let focusStep = (name) => {
			let input = mine.querySelector(`[data-zb-focus="mine:input:${name}"]`);
			if (!input) return;
			input.focus();
			input.setSelectionRange(input.value.length, input.value.length);
		};

		let openStep = (step, name) => {
			let key = draftKey(step);
			if (!stepDrafts.has(key)) stepDrafts.set(key, { value: step ? step.text : "", error: "", busy: false, step });
			drawMine(true);
			focusStep(name);
		};

		/** Drafts of this project whose step was reworded, finished or deleted elsewhere: what was typed is not lost with it. */
		let lostDrafts = (notes) => {
			// Not when the notes just can't be read now
			if (notes.missing || notes.failed) return [];
			let there = new Set(notes.steps.map(draftKey));
			let keys = [];
			for (let [key, d] of stepDrafts) {
				if (!d.step || d.busy || there.has(key) || !key.startsWith(`${state.facts.key}|`)) continue;
				if (records.flat(d.value) === d.step.text) {
					stepDrafts.delete(key);
					continue;
				}
				if (!d.lost) Object.assign(d, { lost: true, error: TEXT.stepLost });
				keys.push(key);
			}
			return keys;
		};

		let finishStep = async (step, ev) => {
			// The second click of a double click: the step below has moved up under the mouse
			if (ev.detail > 1) return;
			let done = false;
			try {
				done = await evidenceNotes.finishStep(await settingsNow(), step);
			}
			catch (e) {
				if (!(e instanceof evidenceNotes.Problem)) Zotero.logError(e);
				say(e.message || String(e));
				return;
			}
			if (win.closed) return;
			say(done ? TEXT.finished(records.short(step.text, SENTENCE)) : TEXT.stepChanged);
			await load();
			let add = mine.querySelector('[data-zb-focus="mine:add"]');
			if (add && !mine.contains(doc.activeElement)) add.focus();
		};

		/** The student's own next steps under the banner. Not while they are typing one (an input method would lose its place), unless force. */
		let drawMine = (force) => {
			let notes = state.model && state.model.notes;
			if (!notes) {
				mine.remove();
				return;
			}
			if (!mine.isConnected) banner.after(mine);
			let active = doc.activeElement;
			state.stale = !force && mine.contains(active) && active.localName === "input";
			if (state.stale) return;
			let shown = notes.steps.map((step, k) => ({ step, name: `${step.id}-${k}` }))
				.filter(({ step }, k) => state.allSteps || k < STEPS_SHOWN || stepDrafts.has(draftKey(step)));
			let hidden = notes.steps.length - shown.length;
			let lost = lostDrafts(notes);
			let hint = text => h("p", { class: "zb-pj-hint" }, text);
			mine.replaceChildren(...[
				notes.steps.length || lost.length || stepDrafts.has(draftKey(null)) ? h("h2", { class: "zb-pj-mine-title" }, TEXT.mine) : null,
				shown.length ? h("ul", { class: "zb-pj-steps" }, ...shown.map(({ step, name }) => h("li", { "data-zb-step-id": step.id }, ...(stepDrafts.has(draftKey(step))
					? [stepForm(draftKey(step), name)]
					: [
						h("span", { class: "zb-pj-step-text" }, step.sub ? h("span", { class: "zb-pj-sub" }, TEXT.from(step.sub)) : null,
							step.day ? h("span", { class: "zb-pj-day" }, TEXT.day(step.day)) : null,
							// （） carry their own space, () don't
							step.day && !/^zh/.test(evidenceNotes.language()) ? " " : null, step.text),
						button({ class: "zb-pj-link zb-pj-quiet", "data-zb-focus": `mine:done:${name}`, "aria-label": `${TEXT.finish}：${step.text}` }, TEXT.finish, ev => finishStep(step, ev)),
						button({ class: "zb-pj-link zb-pj-quiet", "data-zb-focus": `mine:reword:${name}`, "aria-label": `${TEXT.reword}：${step.text}` }, TEXT.reword, () => openStep(step, name)),
					])))) : null,
				hidden || (state.allSteps && notes.steps.length > STEPS_SHOWN)
					? button({ class: "zb-pj-link zb-pj-quiet zb-pj-more", "data-zb-focus": "mine:more", "aria-expanded": state.allSteps ? "true" : "false" },
						state.allSteps ? TEXT.fewerSteps : TEXT.moreSteps(hidden), () => {
							state.allSteps = !state.allSteps;
							keepFocus(() => drawMine(true));
						})
					: null,
				...lost.map(key => stepForm(key, lostName(key))),
				stepDrafts.has(draftKey(null)) ? stepForm(draftKey(null), "new")
					: button({ class: "zb-pj-link zb-pj-quiet zb-pj-add", "data-zb-focus": "mine:add" }, TEXT.addStep, () => openStep(null, "new")),
				notes.missing ? hint(TEXT.notesMissing(state.settings.vaultPath)) : null,
				notes.failed ? hint(TEXT.notesFailed) : null,
				notes.newer ? hint(TEXT.notesNewer(notes.newer)) : null,
			].filter(Boolean));
		};
		mine.addEventListener("focusout", () => {
			// What was held back while they typed; not at once, a button of the block may just be being pressed
			setTimeout(() => {
				if (state.stale && !win.closed) keepFocus(() => drawMine());
			}, 400);
		});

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
			let caret = active && active.localName === "input" ? [active.selectionStart, active.selectionEnd] : null;
			fn();
			if (!key) return;
			let again = rootEl.querySelector(`[data-zb-focus="${key}"]`);
			if (again && again !== doc.activeElement) {
				try {
					again.focus();
					if (caret) again.setSelectionRange(...caret);
				}
				catch (e) {}
			}
		};

		let draw = () => keepFocus(() => {
			let m = state.model;
			banner.replaceChildren();
			list.replaceChildren();
			drawMine();
			fine.textContent = m && m.notes ? TEXT.fineNotes : TEXT.fine;
			if (!m) {
				footer();
				return;
			}
			let cur = currentStage(m);
			if (cur) {
				banner.append(h("span", { class: "zb-pj-where" }, TEXT.where(cur.label)));
				if (cur.next) {
					banner.append(button({ class: "zb-pj-primary", "data-zb-step": `current:${cur.id}`, "data-zb-command": cur.next.command || null, "data-zb-focus": "primary" },
						cur.next.label, () => runStep(cur.next, cur.id)));
				}
			}
			else {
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
			state.open.clear();
			state.allSteps = false;
			state.token++;
			drawMine(true);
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
			// The collections for the Obsidian plugin (companion.js decides whether anyone needs them; it never throws)
			if (m && ZB().companion) ZB().companion.shareProjects(state.settings);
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
		stepDrafts.clear();
	}

	return {
		FEATURE, STAGES, CAPTIONS, STATE_LABELS, STATE_ICONS, SWITCHES, TITLE, OFF_LINE, UNREADABLE, TAIL, NO_FOLDER_LINE, runtime,
		WINDOW_URL, WINDOW_ROOT, LAST_PREF, TEXT,
		// pure
		model, projectNotes, currentStage, markdownBlock, plainText, vocabTerms, pickerRows, selectionFor,
		// Zotero (read-only)
		enabled, collectionForPath, gather, modelFor, blockFor,
		// the window
		open, close, shutdown, renderWindow, collectionForKey, lastProject, planetOrIsland,
		get isOpen() { return [...windows.values()].some(e => e.dialog && !e.dialog.closed); },
		get windowCount() { return windows.size; },
	};
});
