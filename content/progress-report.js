/*
 * ZotMax — advisor progress report (指導教授會議進度報告).
 *
 * Tools menu → a dialog (period, sections, questions to discuss, next goals) → an Obsidian note
 * `<folder>/進度報告/<YYYY-MM-DD>.md` built from data only, no AI needed:
 *   - 本期閱讀: papers whose reading status moved to 已讀/已引用 in the period (from the status log
 *     below), papers added, AI notes generated, appraisal forms verified;
 *   - 系統性回顧進度: each Reviews/*.md PRISMA count now and its change since the previous report
 *     (a snapshot is kept per report), with what still awaits screening;
 *   - 寫作進度: Drafts/*.md updated in the period and the words of the user's own text in them
 *     (outside the plugin's %% zotero-bridge %% regions), with the change since the last report; with
 *     草稿綜整健檢 on, one line on its health notes (draft-check.js frontmatter);
 *   - 新文獻追蹤: the PubMed watch's daily digests (新文獻/<date>.md) in the period;
 *   - 問題與下次目標: from the dialog, and the previous report's 下次目標 as a 上次目標回顧 checklist.
 *     指導教授會議 (advisor.js, while its switch is on): the dialog lists rule-based 想問老師 candidates, all
 *     unticked; the ticked ones join the questions. A question tagged 【決定】 gets a checkbox (`2. [ ] 【決定】…`);
 *     the previous report's unticked ones are carried into the questions, the ticked ones offered for the decision
 *     log. A report without tags is exactly what it was before (numbered questions, no checkbox).
 * Optionally (off by default) one LLM call writes a short 本期摘要 from those facts only; numbers it
 * uses that are not in the facts are flagged. Exports: a Lua filter + Pandoc command for Word, plain
 * text on the clipboard for LINE/Email, and a Notion child page of the synthesis parent.
 *
 * Status log: status.js calls logStatusChange() when a sync, the status pass or the item pane changes
 * an item's status. The log is the `progressReport.statusLog` pref, { "library/KEY": [{ date, from, to }] },
 * capped per item, by age and in total, so it works without a vault and never grows without bound.
 *
 * The helpers at the top are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), require("./dashboard.js"), require("./usage.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).progressReport = factory(root.ZB.core, root.ZB.dashboard, root.ZB.usage, root);
	}
})(this, function (core, dashboard, usage, scope) {
	const PREF = "extensions.zotero-bridge.";
	const STATUS_LOG_PREF = "progressReport.statusLog";
	// The day status changes started to be logged (this version's first status change or report)
	const LOG_SINCE_PREF = "progressReport.statusLogSince";
	const HISTORY_PREF = "progressReport.history";
	const OPTIONS_PREF = "progressReport.options";
	const REPORT_FOLDER = "進度報告";
	const DRAFTS_FOLDER = "Drafts";
	const FILTER_FILE = "zotero-bridge-report.lua";
	const DIALOG_TITLE = "ZotMax：進度報告";
	const DEFAULT_DAYS = 14;
	const READ_STATUSES = ["已讀", "已引用"];
	const LOG_LIMITS = { maxPerItem: 20, maxEntries: 3000, maxAgeDays: 730 };
	const HISTORY_MAX = 24;
	const MAX_LIST = 40;
	const HEAD_BYTES = 16384;
	const EXPECTED_OUTPUT_TOKENS = 1500;
	const MAX_OUTPUT_TOKENS = 16000;
	const PLACEHOLDER = "（未填寫）";
	const QUESTIONS_HEADING = "本次想討論的問題";
	const GOALS_HEADING = "下次目標";
	const REVIEW_GOALS_HEADING = "上次目標回顧";
	// A question to settle with the advisor: numbered with a checkbox (advisor.js TAGS)
	const DECIDE_TAG = "【決定】";
	const STUCK_TAG = "【卡關】";
	const MAX_QUESTIONS = 100;
	const SUMMARY_HEADING = "本期摘要（AI 整理）";
	const PANDOC_HEADING = "Pandoc 指令";
	const USER_SECTION = "## ✍️ 我的筆記\n\n";
	const NOTION_CONTAINER_TITLE = "進度報告（重新產生會覆寫，修改請寫在此區塊外）";
	const MARK_START = "%% zotero-bridge:start — 此區塊由 ZotMax 自動產生；同一天重新產生報告時會覆寫（「上次目標回顧」的勾選會保留，問題與目標會帶回對話框）%%";
	const MARK_START_RE = /^%% zotero-bridge:start.*%%[ \t]*$/m;
	const MARK_END_RE = /^%% zotero-bridge:end %%[ \t]*$/m;
	const SECTIONS = [
		["reading", "本期閱讀"],
		["reviews", "系統性回顧進度"],
		["writing", "寫作進度"],
		["pubmed", "新文獻追蹤"],
		["goals", "問題與下次目標"],
	];

	// ---------- dates (pure) ----------

	const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

	function pad(n) {
		return String(n).padStart(2, "0");
	}

	/** "YYYY-MM-DD" in local time. */
	function localDate(d = new Date()) {
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	}

	function isDay(s) {
		return DAY_RE.test(String(s || "")) && Number.isFinite(Date.parse(s));
	}

	function addDays(day, n) {
		let [y, m, d] = String(day).split("-").map(Number);
		return localDate(new Date(y, m - 1, d + n));
	}

	/** The local day of a date value: "2026-10-01" as is, ISO times and Zotero's UTC "YYYY-MM-DD HH:MM:SS" converted; "" if unreadable. */
	function toLocalDay(v) {
		let s = String(v === undefined || v === null ? "" : v).trim();
		if (!s) return "";
		if (DAY_RE.test(s)) return isDay(s) ? s : "";
		if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/.test(s)) s = s.replace(" ", "T") + "Z";
		let t = Date.parse(s);
		return Number.isFinite(t) ? localDate(new Date(t)) : "";
	}

	function inPeriod(v, period) {
		let d = toLocalDay(v);
		return !!d && d >= period.start && d <= period.end;
	}

	/**
	 * The dialog's default period: from the previous report (when it is before today, inclusive) or
	 * else the last DEFAULT_DAYS days, to today.
	 */
	function defaultPeriod(now = new Date(), lastReportDate = "", days = DEFAULT_DAYS) {
		let end = localDate(now);
		if (isDay(lastReportDate) && lastReportDate < end) return { start: lastReportDate, end, fromLastReport: true };
		return { start: addDays(end, -(days - 1)), end, fromLastReport: false };
	}

	/** A period from the dialog's fields: invalid dates fall back to the default, reversed ones are swapped. */
	function normalizePeriod(start, end, now = new Date()) {
		let e = isDay(end) ? end : localDate(now);
		let s = isDay(start) ? start : addDays(e, -(DEFAULT_DAYS - 1));
		if (s > e) [s, e] = [e, s];
		return { start: s, end: e };
	}

	/** The latest report date before `date` ("" if none). */
	function previousReportDate(dates, date) {
		return [...new Set(dates || [])].filter(d => isDay(d) && d < date).sort().pop() || "";
	}

	// ---------- status log (pure) ----------

	function cleanStatus(v) {
		return core.languages.own(String(v === undefined || v === null ? "" : v).trim());
	}

	/** The log from its pref text: { key: [{ date, from, to }] }, anything malformed dropped. */
	function parseStatusLog(text) {
		let obj;
		try {
			obj = JSON.parse(text || "{}");
		}
		catch (e) {
			return {};
		}
		if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
		let out = {};
		for (let [key, list] of Object.entries(obj)) {
			if (!Array.isArray(list)) continue;
			let entries = list.filter(e => e && typeof e === "object" && isDay(e.date) && cleanStatus(e.to))
				.map(e => ({ date: e.date, from: cleanStatus(e.from), to: cleanStatus(e.to) }));
			if (entries.length) out[key] = entries;
		}
		return out;
	}

	/** Entries older than maxAgeDays dropped, then only the newest maxEntries kept (per-item order unchanged). */
	function capStatusLog(log, today, limits = LOG_LIMITS) {
		let cutoff = addDays(today, -(limits.maxAgeDays || LOG_LIMITS.maxAgeDays));
		let all = [];
		for (let [key, list] of Object.entries(log)) {
			list.forEach((e, i) => {
				if (e.date >= cutoff) all.push({ key, i, e });
			});
		}
		let max = limits.maxEntries || LOG_LIMITS.maxEntries;
		if (all.length > max) {
			all.sort((a, b) => b.e.date.localeCompare(a.e.date) || b.i - a.i);
			all = all.slice(0, max);
		}
		let out = {};
		for (let { key, i, e } of all.sort((a, b) => a.i - b.i)) (out[key] = out[key] || []).push(e);
		return out;
	}

	/**
	 * The log with one more change. Nothing is added for an empty or unchanged status, or when the
	 * item's last logged change already went to `to` (the item pane, then the next sync, see the same change).
	 * @returns {{ log, changed: boolean }}
	 */
	function appendStatusLog(log, key, from, to, date, limits = LOG_LIMITS) {
		from = cleanStatus(from);
		to = cleanStatus(to);
		if (!key || !to || from === to || !isDay(date)) return { log, changed: false };
		let list = (log[key] || []).slice();
		let last = list[list.length - 1];
		if (last && last.to === to) return { log, changed: false };
		list.push({ date, from, to });
		let out = Object.assign({}, log, { [key]: list.slice(-(limits.maxPerItem || LOG_LIMITS.maxPerItem)) });
		return { log: capStatusLog(out, date, limits), changed: true };
	}

	/**
	 * Items whose last change in the period went to 已讀/已引用: [{ key, date, from, to }], newest first.
	 * `from` is the status before the period's first change (待讀 → 閱讀中 → 已讀 reads 待讀 → 已讀).
	 */
	function readingChanges(log, period) {
		let out = [];
		for (let [key, list] of Object.entries(log || {})) {
			let within = list.filter(e => e.date >= period.start && e.date <= period.end);
			if (!within.length) continue;
			let last = within[within.length - 1];
			if (!READ_STATUSES.includes(last.to)) continue;
			out.push({ key, date: last.date, from: within[0].from, to: last.to });
		}
		return out.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
	}

	// ---------- report history and PRISMA snapshots (pure) ----------

	function parseHistory(text) {
		let list;
		try {
			list = JSON.parse(text || "[]");
		}
		catch (e) {
			return [];
		}
		if (!Array.isArray(list)) return [];
		return list.filter(h => h && typeof h === "object" && isDay(h.date))
			.map(h => Object.assign({}, h, {
				prisma: h.prisma && typeof h.prisma === "object" && !Array.isArray(h.prisma) ? h.prisma : {},
				drafts: h.drafts && typeof h.drafts === "object" && !Array.isArray(h.drafts) ? h.drafts : {},
			}))
			.sort((a, b) => a.date.localeCompare(b.date));
	}

	/** History with `entry` (replacing one of the same date), oldest dropped beyond `max`. */
	function updateHistory(history, entry, max = HISTORY_MAX) {
		let out = history.filter(h => h.date !== entry.date);
		out.push(entry);
		out.sort((a, b) => a.date.localeCompare(b.date));
		return out.slice(-max);
	}

	/** The report before `date` (null if none). */
	function previousEntry(history, date) {
		let before = history.filter(h => h.date < date);
		return before.length ? before[before.length - 1] : null;
	}

	const PRISMA_FIELDS = [["identified", "辨識"], ["screened", "篩選"], ["assessed", "全文評估"], ["included", "納入"]];
	const AWAITING_FIELDS = [["awaitingScreening", "標題摘要"], ["awaitingFulltext", "全文"]];

	function num(v) {
		let s = Array.isArray(v) ? "" : String(v === undefined || v === null ? "" : v).trim();
		let n = Number(s);
		return s !== "" && Number.isFinite(n) ? n : null;
	}

	// screening.js (loaded earlier in Zotero; required in Node) reads search_stop_reason for the PRISMA note's card
	function screening() {
		if (scope.ZB && scope.ZB.screening) return scope.ZB.screening;
		try {
			return typeof require === "function" ? require("./screening.js") : null;
		}
		catch (e) {
			return null;
		}
	}

	/**
	 * The user's search_stop_reason as one line, read by screening.js's frontmatterText from the raw text so the
	 * report and the PRISMA note's card show the same words (the parsed object keeps only a value's first line).
	 */
	function stopReasonText(fm, f) {
		let S = screening();
		let s = typeof fm === "string" && S && S.frontmatterText ? S.frontmatterText(fm, "search_stop_reason")
			: Array.isArray(f.search_stop_reason) ? f.search_stop_reason.join("；")
				: String(f.search_stop_reason === undefined || f.search_stop_reason === null ? "" : f.search_stop_reason);
		return s.replace(/\s+/g, " ").trim();
	}

	/** A Reviews/*.md note (screening.js) from its frontmatter. */
	function reviewRecord(fm, relPath) {
		let f = typeof fm === "string" ? dashboard.parseFrontmatter(fm) : (fm || {});
		let name = String(relPath).split("/").pop().replace(/\.md$/i, "");
		let text = v => (Array.isArray(v) ? v.join(", ") : String(v === undefined || v === null ? "" : v).trim());
		return {
			relPath,
			link: String(relPath).replace(/\.md$/i, ""),
			name,
			title: text(f.title) || name,
			identified: num(f.prisma_identified),
			screened: num(f.prisma_screened),
			assessed: num(f.prisma_assessed),
			included: num(f.prisma_included),
			awaitingScreening: num(f.prisma_awaiting_screening),
			awaitingFulltext: num(f.prisma_awaiting_fulltext),
			generatedAt: text(f.last_generated) || text(f.generated_at),
			// 🩺 檢索健康檢查 (screening.js): the user's stop reason and the plugin's flag count (null when not checked)
			stopReason: stopReasonText(fm, f),
			healthFlags: num(f.search_health_flags),
		};
	}

	/** { relPath: counts } for the history. */
	function prismaSnapshot(reviews) {
		let out = {};
		for (let r of reviews) {
			out[r.relPath] = {};
			for (let [k] of [...PRISMA_FIELDS, ...AWAITING_FIELDS]) out[r.relPath][k] = r[k];
		}
		return out;
	}

	/**
	 * Each review now and its change since the snapshot: [{ review, previous (counts | null), delta: { field: n | null } }].
	 * delta is null where either side has no count, or when there is no previous snapshot of the review.
	 */
	function diffPrisma(reviews, snapshot) {
		return reviews.map((review) => {
			let previous = snapshot && snapshot[review.relPath] ? snapshot[review.relPath] : null;
			let delta = {};
			for (let [k] of [...PRISMA_FIELDS, ...AWAITING_FIELDS]) {
				let a = review[k];
				let b = previous ? num(previous[k]) : null;
				delta[k] = a !== null && b !== null ? a - b : null;
			}
			return { review, previous, delta };
		});
	}

	// ---------- drafts: the user's own words (pure) ----------

	/** A note's text without frontmatter, plugin regions, comments, code, headings and link syntax. */
	function userText(text) {
		let { body } = core.splitFrontmatter(String(text || "").replace(/^\uFEFF/, ""));
		return body
			.replace(/^%% zotero-bridge:start.*%%[ \t]*$[\s\S]*?^%% zotero-bridge:end %%[ \t]*$/gm, "")
			.replace(/^```[\s\S]*?^```[ \t]*$/gm, "")
			.replace(/%%[\s\S]*?%%/g, "")
			.replace(/<!--[\s\S]*?-->/g, "")
			.replace(/^#{1,6}\s.*$/gm, "")
			.replace(/!\[\[[^\]]*\]\]/g, "")
			.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
			.replace(/\[\[([^\]]*)\]\]/g, "$1")
			.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
			// Pandoc citations are references, not words
			.replace(/\[(?:-?@[^\]]*)\]/g, "")
			.replace(/^>\s*\[![^\]]*\][+-]?/gm, "");
	}

	/** Words as a Chinese thesis counts them: each Han character, plus each Latin word or number. */
	function countWords(text) {
		let s = String(text || "");
		let han = (s.match(/\p{Script=Han}/gu) || []).length;
		let latin = (s.replace(/\p{Script=Han}/gu, " ").match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu) || []).length;
		return han + latin;
	}

	/** A Drafts/*.md note: { relPath, link, name, type, generatedAt, modified (local day), words }. */
	function draftRecord(text, relPath, mtime) {
		let { frontmatter } = core.splitFrontmatter(String(text || "").replace(/^\uFEFF/, ""));
		let f = dashboard.parseFrontmatter(frontmatter || "");
		let name = String(relPath).split("/").pop().replace(/\.md$/i, "");
		let str = v => (Array.isArray(v) ? "" : String(v === undefined || v === null ? "" : v).trim());
		return {
			relPath,
			link: String(relPath).replace(/\.md$/i, ""),
			name,
			type: str(f.type),
			generatedAt: str(f.generated_at) || str(f.last_generated),
			modified: mtime ? toLocalDay(new Date(mtime).toISOString()) : "",
			words: countWords(userText(text)),
		};
	}

	function draftUpdated(d, period) {
		return inPeriod(d.generatedAt, period) || inPeriod(d.modified, period);
	}

	// ---------- PubMed digests (pure) ----------

	/** A 新文獻/<date>.md note (pubmed-watch.js): [{ name, total, checked }] per watch. */
	function digestSummary(text) {
		let body = String(text || "");
		let start = MARK_START_RE.exec(body);
		let end = MARK_END_RE.exec(body);
		if (start && end && end.index > start.index) body = body.slice(start.index + start[0].length, end.index);
		let groups = [];
		for (let line of body.split(/\r?\n/)) {
			let h = /^##\s+(.+?)\s*$/.exec(line);
			if (h) {
				groups.push({ name: h[1], total: 0, checked: 0 });
				continue;
			}
			let item = /^\s*[-*]\s+\[( |x|X)\]\s/.exec(line);
			if (item && groups.length) {
				groups[groups.length - 1].total++;
				if (item[1] !== " ") groups[groups.length - 1].checked++;
			}
		}
		return groups.filter(g => g.total);
	}

	// ---------- questions and goals (pure) ----------

	/** Lines of a free-text field or a Markdown list: bullets, numbers and checkboxes removed. */
	function parseLines(text, max = 30) {
		return String(text || "").split(/\r?\n/)
			.map(l => l.replace(/^\s*(?:[-*+•]\s+|\d+[.)、]\s*)?(?:\[[ xX]\]\s+)?/, "").trim())
			.filter(l => l && l !== PLACEHOLDER)
			.slice(0, max);
	}

	/** parseLines for 本次想討論的問題: unsolved ones come back every time, so there can be many. */
	function parseQuestions(text) {
		return parseLines(text, MAX_QUESTIONS);
	}

	/** The text under a heading with exactly this text (any level), up to the next heading of the same or a higher level. */
	function extractSection(md, heading) {
		let lines = String(md || "").split(/\r?\n/);
		let out = null;
		let level = 0;
		for (let line of lines) {
			let h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
			if (out !== null) {
				if ((h && h[1].length <= level) || MARK_END_RE.test(line)) break;
				out.push(line);
			}
			else if (h && h[2] === heading) {
				out = [];
				level = h[1].length;
			}
		}
		return out === null ? "" : out.join("\n").trim();
	}

	/** Checklist items of a section: [{ text, done, box }]; plain list items (box: false) count as not done. */
	function parseChecklist(text) {
		let out = [];
		for (let line of String(text || "").split(/\r?\n/)) {
			let m = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*\S)\s*$/.exec(line);
			if (!m || m[2] === PLACEHOLDER) continue;
			if (!out.some(g => g.text === m[2])) out.push({ text: m[2], done: !!m[1] && m[1] !== " ", box: !!m[1] });
		}
		return out;
	}

	/**
	 * 上次目標回顧: the previous report's 下次目標, with the check marks the user has set (in the
	 * current day's note when it is rebuilt, else in the previous report).
	 */
	function carryOverGoals(previousNote, currentNote) {
		let goals = parseChecklist(extractSection(previousNote, GOALS_HEADING));
		let states = new Map(parseChecklist(extractSection(currentNote, REVIEW_GOALS_HEADING)).map(g => [g.text, g.done]));
		return goals.map(g => ({ text: g.text, done: states.has(g.text) ? states.get(g.text) : g.done }));
	}

	/**
	 * 本次想討論的問題: the textarea's lines, then the candidates the user ticked in the dialog (advisor.js) with their
	 * tag and links, a picked text already inside a textarea line skipped. picked: [{ text, tag, links: [{ target, label }] }]
	 */
	function questionLines(textLines, picked) {
		let out = (textLines || []).slice();
		for (let p of picked || []) {
			let text = String(p.text || "").replace(/\s+/g, " ").trim();
			if (!text || out.some(l => l.includes(text))) continue;
			let links = (p.links || []).filter(l => l && l.target).map(l => link(l.target, l.label));
			out.push(`${p.tag ? `【${p.tag}】` : ""}${text}${links.length ? `（${links.join("、")}）` : ""}`);
		}
		return out;
	}

	// ---------- Markdown (pure) ----------

	function link(target, text) {
		let label = String(text || "").replace(/\s+/g, " ").trim();
		if (label.length > 80) label = label.slice(0, 79) + "…";
		label = label.replace(/\|/g, "｜").replace(/\[/g, "(").replace(/\]/g, ")");
		return label && label !== target ? `[[${target}|${label}]]` : `[[${target}]]`;
	}

	function signed(n) {
		return n > 0 ? `+${n}` : String(n);
	}

	function fmtNumber(n) {
		return Number(n).toLocaleString("en-US");
	}

	function capped(lines, total) {
		return lines.slice(0, MAX_LIST).join("\n") + (total > MAX_LIST ? `\n- ……另有 ${total - MAX_LIST} 篇未列出` : "");
	}

	function paperLine(p, extra) {
		return `- ${p.link ? link(p.link, p.title) : p.title}${extra ? ` — ${extra}` : ""}`;
	}

	function readingSection(r) {
		let parts = ["## 本期閱讀"];
		parts.push(`讀完 **${r.finished.length}** 篇 · 新加入 **${r.added.length}** 篇 · AI 文獻筆記 **${r.aiNotes.length}** 篇 · 完成核對的嚴格評讀 **${r.appraisals.length}** 篇`);
		parts.push(`### 讀完（狀態改為${READ_STATUSES.join("／")}）`);
		parts.push(r.finished.length
			? capped(r.finished.map(p => paperLine(p, `${p.from || "（未設定）"} → ${p.to}（${p.date}）`)), r.finished.length)
			: "本期沒有狀態改為已讀或已引用的文獻。");
		if (!r.logSince) {
			parts.push("> [!note] 閱讀狀態的變更從安裝這一版之後才開始記錄；更早的變更不會出現在報告中。");
		}
		parts.push("### 新加入的文獻");
		parts.push(r.added.length ? capped(r.added.map(p => paperLine(p, `${p.date} 加入${p.status ? `（${p.status}）` : ""}`)), r.added.length) : "本期沒有新加入的文獻。");
		parts.push("### AI 文獻筆記");
		parts.push(r.aiNotes.length ? capped(r.aiNotes.map(p => paperLine(p, `${p.date} 產生`)), r.aiNotes.length) : "本期沒有產生 AI 文獻筆記。");
		parts.push("### 完成核對的嚴格評讀");
		parts.push(r.appraisals.length
			? capped(r.appraisals.map(p => paperLine(p, [p.tool, p.overall ? `整體：${p.overall}` : "", `${p.date} 核對`].filter(Boolean).join("，"))), r.appraisals.length)
			: "本期沒有完成核對的文獻評讀表。");
		let isl = r.islands;
		let quests = (isl && isl.quests) || [];
		if (isl && (isl.rows.length || isl.unchanged || quests.length)) {
			parts.push("### 🪐 島嶼開發度");
			parts.push(isl.rows.length
				? capped(isl.rows.map(x => `- ${x.planet ? `${x.planet.split("/").pop()} › ` : ""}${progressText(x)}`), isl.rows.length)
				: "本期各島的開發度沒有變化。");
			if (isl.rows.length && isl.unchanged) parts.push(`另有 ${isl.unchanged} 座島沒有變化。開發度 = 已讀 40% ＋ 評讀已核對 30% ＋ 有 AI 筆記 30%，在更新研究儀表板時記錄。`);
			if (quests.length) {
				parts.push(`#### 🎯 完成的島嶼任務（${quests.length} 項）`);
				parts.push(capped(quests.map(q => `- ${questLabel(q)}（${q.island}，${toLocalDay(q.at)}）`), quests.length));
			}
		}
		return parts.join("\n\n");
	}

	function questLabel(q) {
		let P = scope.ZB && scope.ZB.planet;
		return P ? P.questText(q) : q.title;
	}

	function progressText(row) {
		let P = scope.ZB && scope.ZB.planet;
		return P ? P.progressLine(row) : `${row.name}：${row.from === null ? "新的島" : row.from} → ${row.to}`;
	}

	function prismaLine(row, hasSnapshot) {
		let r = row.review;
		let flow = PRISMA_FIELDS.filter(([k]) => r[k] !== null).map(([k, label]) => {
			let d = row.delta[k];
			return `${label} ${fmtNumber(r[k])}${d ? `（${signed(d)}）` : ""}`;
		}).join(" → ");
		let awaiting = AWAITING_FIELDS.filter(([k]) => r[k]).map(([k, label]) => `${label} ${fmtNumber(r[k])}`);
		let bits = [flow || "尚無 PRISMA 計數"];
		bits.push(awaiting.length ? `尚待篩選：${awaiting.join("、")}` : "沒有待篩選的文獻");
		// One line from the PRISMA note's search health check; the full list stays in the note
		let flags = r.healthFlags === undefined ? null : r.healthFlags;
		if (flags > 0) bits.push(`檢索健康檢查 ${fmtNumber(flags)} 項提醒`);
		if (r.stopReason) bits.push(`停止搜尋的理由：${r.stopReason}`);
		else if (flags !== null) bits.push("還沒寫停止搜尋的理由");
		let note = hasSnapshot && !row.previous ? "（上次報告後新增的回顧）" : "";
		return `- ${link(r.link, r.title)}：${bits.join("；")}${note}`;
	}

	function reviewsSection(rows, hasSnapshot) {
		let parts = ["## 系統性回顧進度"];
		if (!rows.length) {
			parts.push("還沒有回顧專案（Zotero 分類右鍵 → ZotMax → 產生 PRISMA 流程圖與證據表（目前分類））。");
			return parts.join("\n\n");
		}
		parts.push(rows.map(r => prismaLine(r, hasSnapshot)).join("\n"));
		parts.push(hasSnapshot
			? "括號內是和上次報告相比的變化；計數取自 Reviews 筆記最近一次產生的 PRISMA（要最新數字請先重新產生 PRISMA）。"
			: "這是第一份報告，沒有上次的數字可以比較；計數取自 Reviews 筆記最近一次產生的 PRISMA。");
		return parts.join("\n\n");
	}

	function writingSection(w) {
		let parts = ["## 寫作進度"];
		if (!w.total) {
			parts.push("Drafts 資料夾還沒有草稿。");
			if (w.checks && w.checks.length) parts.push(draftCheckLine(w.checks));
			return parts.join("\n\n");
		}
		parts.push(`Drafts 共 ${w.total} 份，本期更新 **${w.updated.length}** 份。`);
		if (w.updated.length) {
			parts.push(w.updated.map((d) => {
				let when = [d.modified ? `修改於 ${d.modified}` : "", d.generatedInPeriod ? `草稿產生於 ${toLocalDay(d.generatedAt)}` : ""].filter(Boolean).join("，");
				let words = `我的文字約 ${fmtNumber(d.words)} 字${d.wordsDelta ? `（${signed(d.wordsDelta)}）` : ""}`;
				return `- ${link(d.link, d.name)}：${[when, words].filter(Boolean).join(" · ")}`;
			}).join("\n"));
		}
		parts.push("字數只算插件自動產生區塊以外、你自己寫的文字（不含標題；中文每字算 1，英文每個單字算 1）；括號內是和上次報告相比的變化。");
		if (w.checks && w.checks.length) parts.push(draftCheckLine(w.checks));
		return parts.join("\n\n");
	}

	/** 草稿綜整健檢 (draft-check.js): 「草稿健檢：2 份，待看 5 項（最近：[[…|…]]）」. checks: [{ link, name, open, checkedAt }] */
	function draftCheckLine(checks) {
		let latest = checks.slice().sort((a, b) => String(b.checkedAt || "").localeCompare(String(a.checkedAt || "")))[0];
		let open = checks.reduce((n, c) => n + (Number(c.open) || 0), 0);
		return `草稿健檢：${checks.length} 份，待看 ${open} 項（最近：${link(latest.link, latest.name)}）`;
	}

	function pubmedSection(p) {
		let parts = ["## 新文獻追蹤"];
		let bots = p.bots || [];
		if (!p.days.length) {
			if (!bots.length) parts.push("本期 PubMed 追蹤沒有匯入新文獻。");
		}
		else {
			parts.push(`PubMed 追蹤本期匯入 **${p.total}** 篇（勾選看過 ${p.checked} 篇）：`);
			parts.push(p.days.map(d => `- ${link(d.link, d.date)}：${d.groups.map(g => `${g.name} ${g.total} 篇`).join("、")}`).join("\n"));
		}
		if (bots.length) {
			parts.push(`主題搜尋機器人：本期匯入 **${bots.reduce((n, b) => n + b.imported, 0)}** 篇，清單上還有 ${bots.reduce((n, b) => n + b.pending, 0)} 篇待看：`);
			parts.push(bots.map(b => `- ${link(b.link, b.path)}：匯入 ${b.imported} 篇，待看 ${b.pending} 篇${b.high ? `（⭐⭐⭐ ${b.high}）` : ""}`).join("\n"));
		}
		return parts.join("\n\n");
	}

	function goalsSection(g) {
		let parts = ["## 問題與下次目標"];
		parts.push(`### ${REVIEW_GOALS_HEADING}`);
		parts.push(g.previous.length
			? g.previous.map(x => `- [${x.done ? "x" : " "}] ${x.text}`).join("\n")
			: (g.hasPrevious ? "上次報告沒有列出下次目標。" : "這是第一份報告。"));
		parts.push(`### ${QUESTIONS_HEADING}`);
		// 【決定】 and 【卡關】 questions get a checkbox, ticked when the user ticked it in today's note (a same-day rebuild)
		let states = g.questionStates || new Map();
		parts.push(g.questions.length
			? g.questions.map((q, i) => (q.startsWith(DECIDE_TAG) || q.startsWith(STUCK_TAG) ? `${i + 1}. [${states.get(q) ? "x" : " "}] ${q}` : `${i + 1}. ${q}`)).join("\n")
			: PLACEHOLDER);
		parts.push(`### ${GOALS_HEADING}`);
		parts.push(g.next.length ? g.next.map(x => `- [${x.done ? "x" : " "}] ${x.text}`).join("\n") : PLACEHOLDER);
		return parts.join("\n\n");
	}

	/** The report's sections (only those selected) as Markdown with wikilinks. */
	function buildSections(facts, sections = {}) {
		let on = k => sections[k] !== false;
		let parts = [];
		if (on("reading")) parts.push(readingSection(facts.reading));
		if (on("reviews")) parts.push(reviewsSection(facts.reviews, facts.hasSnapshot));
		if (on("writing")) parts.push(writingSection(facts.writing));
		if (on("pubmed")) parts.push(pubmedSection(facts.pubmed));
		if (on("goals")) parts.push(goalsSection(facts.goals));
		return parts.join("\n\n");
	}

	/** Markdown → plain text for LINE/Email: no link syntax, callouts or bold; 【section】 headings and ・ bullets. */
	function toPlainText(md) {
		let out = [];
		let inCallout = false;
		for (let line of String(md || "").split(/\r?\n/)) {
			if (/^%%.*%%\s*$/.test(line)) continue;
			if (/^>\s*\[!/.test(line)) {
				inCallout = true;
				continue;
			}
			if (inCallout && /^>/.test(line)) continue;
			inCallout = false;
			let s = line
				.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
				.replace(/\[\[([^\]]*)\]\]/g, (m, t) => t.split("/").pop())
				.replace(/\*\*([^*]+)\*\*/g, "$1")
				.replace(/^##\s+(.*)$/, "【$1】")
				.replace(/^#{3,6}\s+(.*)$/, "■ $1")
				.replace(/^#\s+(.*)$/, "$1")
				.replace(/^(\s*)[-*]\s+\[[xX]\]\s+/, "$1☑ ")
				.replace(/^(\s*)[-*]\s+\[ \]\s+/, "$1☐ ")
				// 【決定】 questions keep their number
				.replace(/^(\s*\d+[.)]\s+)\[[xX]\]\s+/, "$1☑ ")
				.replace(/^(\s*\d+[.)]\s+)\[ \]\s+/, "$1☐ ")
				.replace(/^(\s*)[-*]\s+/, "$1・")
				.replace(/^>\s?/, "");
			out.push(s);
		}
		return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
	}

	/** Wikilinks as their text (Notion has no vault to link to). */
	function stripWikilinks(md) {
		return String(md || "")
			.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
			.replace(/\[\[([^\]]*)\]\]/g, (m, t) => t.split("/").pop());
	}

	// ---------- the optional AI paragraph (pure) ----------

	const SUMMARY_PROMPT = `你是護理研究所碩士生的研究助理。請根據 <facts> 中的進度資料，用臺灣學術繁體中文寫一段給指導教授看的「本期摘要」。

規則：
- 只能使用 <facts> 裡的事實與數字，不得加入新的研究發現、文獻內容、評價、推測或承諾；沒有資料的部分不要提。
- 數字照抄，不要換算、加總或四捨五入；文獻名稱可省略，不要自行翻譯標題。
- 依序簡述：閱讀與評讀、系統性回顧進度、寫作進度、新文獻追蹤；有「本次想討論的問題」時，最後一句點出要討論的事。
- 一段 120–220 字，語氣客觀精簡；不要標題、條列、粗體或引號，不要前言或結語說明。`;

	/** { system, user } for llm.generateText: the report's facts as plain text. */
	function buildSummaryPrompt(factsText, period) {
		return {
			system: SUMMARY_PROMPT,
			user: `<period>${period.start} 至 ${period.end}</period>\n<facts>\n${String(factsText || "").trim()}\n</facts>\n\n請依照系統指示撰寫本期摘要。`,
		};
	}

	/** Rough token count (CJK ≈ 1 token per character, other text ≈ 4 characters per token). */
	function estimateTokens(text) {
		let s = String(text || "");
		let cjk = (s.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []).length;
		return Math.ceil(cjk + (s.length - cjk) / 4);
	}

	/** { inputTokens, expected, max } in USD (null when the model is unpriced). */
	function estimateSummaryCost(prompt, model, prices) {
		let price = usage.priceFor(model, prices);
		let inputTokens = estimateTokens(prompt.system) + estimateTokens(prompt.user);
		if (!price) return { inputTokens, expected: null, max: null };
		return {
			inputTokens,
			expected: usage.costOf({ input: inputTokens, output: EXPECTED_OUTPUT_TOKENS }, price),
			max: usage.costOf({ input: inputTokens, output: MAX_OUTPUT_TOKENS }, price),
		};
	}

	function numbersIn(text) {
		return (String(text || "").normalize("NFKC").replace(/(\d),(\d{3})/g, "$1$2").match(/\d+(?:\.\d+)?/g) || [])
			.map(n => String(Number(n)));
	}

	/** The model's paragraph: one paragraph, no fence/heading/list; `unsupported` lists numbers that are not in the facts. */
	function processSummary(text, factsText) {
		let s = String(text || "").replace(/\r\n?/g, "\n").trim();
		let fence = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i.exec(s);
		if (fence) s = fence[1];
		let truncated = /^>\s*⚠️\s*輸出(?:達到長度上限|未完成).*$/m.test(s);
		s = s.replace(/^>\s*⚠️\s*輸出(?:達到長度上限|未完成).*$/gm, "")
			.split("\n")
			.filter(l => !/^#{1,6}\s/.test(l) && !/^\s*本期摘要[:：]?\s*$/.test(l))
			.map(l => l.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, "").replace(/\*\*([^*]+)\*\*/g, "$1").trim())
			.filter(Boolean)
			.reduce((a, l) => a + (/[A-Za-z0-9.,;:]$/.test(a) ? " " : "") + l, "");
		let known = new Set(numbersIn(factsText));
		let unsupported = [...new Set(numbersIn(s).filter(n => !known.has(n)))];
		return { text: s, unsupported, truncated };
	}

	function summarySection(summary) {
		let lines = [`## ${SUMMARY_HEADING}`, "", summary.text];
		let notes = [`> [!note] 由 ${summary.model || "AI"} 依本報告列出的事實整理，沒有提供其他資料；送出前請確認內容與下列各節一致。`];
		if (summary.unsupported.length) notes.push(`> ⚠️ 摘要中的數字 ${summary.unsupported.join("、")} 在報告資料中找不到，請確認或刪除。`);
		if (summary.truncated) notes.push("> ⚠️ AI 輸出不完整，可能被截斷。");
		return lines.join("\n") + "\n\n" + notes.join("\n");
	}

	// ---------- the note and Pandoc (pure) ----------

	/** Relative path from a folder (parts) to a file (parts), with "/" separators. */
	function relativePath(fromDirParts, toParts) {
		let i = 0;
		while (i < fromDirParts.length && i < toParts.length - 1 && fromDirParts[i] === toParts[i]) i++;
		return [...Array(fromDirParts.length - i).fill(".."), ...toParts.slice(i)].join("/");
	}

	function shellQuote(s) {
		return /^[\p{L}\p{N}._\/@+-]+$/u.test(s) ? s : `"${String(s).replace(/(["\\$`])/g, "\\$1")}"`;
	}

	/**
	 * Where the report goes and the Pandoc command (with a reference .docx from the drafts folder when there is
	 * one). layout: { dirParts, draftsParts } of the vault layout (core.js); without it, 進度報告/ and Drafts/ under
	 * folderParts (the flat layout).
	 */
	function reportPaths(folderParts, date, referenceDoc, layout = {}) {
		let dirParts = layout.dirParts || [...folderParts, REPORT_FOLDER];
		let draftsParts = layout.draftsParts || [...folderParts, DRAFTS_FOLDER];
		let fileName = `${date}.md`;
		let docx = `進度報告-${date}.docx`;
		let ref = referenceDoc ? ` --reference-doc ${shellQuote(relativePath(dirParts, [...draftsParts, referenceDoc]))}` : "";
		return {
			dirParts,
			// The drafts folder as the notes name it (under the default folder)
			draftsLabel: draftsParts.slice(folderParts.length).join("/") || DRAFTS_FOLDER,
			fileName,
			relPath: [...dirParts, fileName].join("/"),
			link: [...dirParts, date].join("/"),
			docx,
			referenceDoc: referenceDoc || "",
			command: `pandoc ${shellQuote(fileName)} -f markdown+wikilinks_title_after_pipe --lua-filter ${FILTER_FILE}${ref} -o ${shellQuote(docx)}`,
		};
	}

	/** A reference .docx for Word styles among the Drafts files (e.g. a thesis template), "" if none. */
	function pickReferenceDoc(names) {
		let docx = (names || []).filter(n => /\.docx$/i.test(n) && !n.startsWith("~$")).sort();
		return docx.find(n => /^reference\.docx$/i.test(n)) || docx.find(n => /reference|範本|樣板|template/i.test(n)) || "";
	}

	const PANDOC_FILTER = `-- ZotMax：把進度報告轉成 Word 時，略過 Obsidian 註解（%% … %%）、提示框（> [!info] …）、
-- 「${PANDOC_HEADING}」「我的筆記」兩節，並把連到 vault 筆記的連結換成文字。這個檔案由插件產生，重新產生報告時會覆寫。
local SKIP = { "${PANDOC_HEADING}", "我的筆記" }

local function skipped(text)
  for _, word in ipairs(SKIP) do
    if text:find(word, 1, true) then return true end
  end
  return false
end

function Link(el)
  if not el.target:match("^%a[%w+.-]*:") then return el.content end
end

function Pandoc(doc)
  local out = {}
  local skipLevel = nil
  for _, b in ipairs(doc.blocks) do
    if b.t == "Header" then
      if skipLevel and b.level <= skipLevel then skipLevel = nil end
      if not skipLevel and skipped(pandoc.utils.stringify(b)) then skipLevel = b.level end
    end
    if not skipLevel then
      local text = pandoc.utils.stringify(b)
      local comment = (b.t == "Para" or b.t == "Plain") and text:sub(1, 2) == "%%"
      local callout = b.t == "BlockQuote" and text:sub(1, 2) == "[!"
      if not comment and not callout then table.insert(out, b) end
    end
  end
  doc.blocks = out
  return doc
end
`;

	function pandocSection(paths) {
		return [
			`## ${PANDOC_HEADING}`,
			"",
			`在這份筆記所在的資料夾（\`${paths.dirParts.join("/")}\`）開啟終端機執行：`,
			"",
			"```bash",
			paths.command,
			"```",
			"",
			`- \`${FILTER_FILE}\`：插件放在同一資料夾，轉檔時略過 %% 標記、提示框、本節與「我的筆記」，並把筆記連結換成文字。`,
			paths.referenceDoc
				? `- \`--reference-doc\`：沿用 \`${paths.draftsLabel || DRAFTS_FOLDER}/${paths.referenceDoc}\` 的 Word 樣式；不需要可以拿掉。`
				: `- 想套用論文的 Word 樣式：把範本存成 \`${paths.draftsLabel || DRAFTS_FOLDER}/reference.docx\`，下次產生報告時指令會自動加上 \`--reference-doc\`。`,
		].join("\n");
	}

	/**
	 * The 看板 layout's head of the report: the period's numbers as cards (papers read and added, AI notes, verified
	 * appraisals), then how the last goals went, the reviews' included counts and the writing. Callouts only, so the
	 * Pandoc filter leaves them out of the Word file; the sections below stay as they were. facts: collectFacts().
	 */
	function reportBoard(facts, sections = {}) {
		let on = k => sections[k] !== false;
		let parts = [];
		let r = facts.reading;
		if (on("reading") && r) {
			parts.push(core.boardBlock("本期進度", [
				core.kpiCard("讀完", `${r.finished.length} 篇`, `狀態改為${READ_STATUSES.join("／")}`),
				core.kpiCard("新加入", `${r.added.length} 篇`, ""),
				core.kpiCard("AI 文獻筆記", `${r.aiNotes.length} 篇`, ""),
				core.kpiCard("評讀已核對", `${r.appraisals.length} 篇`, ""),
			]));
		}
		let cards = [];
		let isl = on("reading") && r && r.islands;
		let doneQuests = (isl && isl.quests) || [];
		if (isl && (isl.rows.length || doneQuests.length)) {
			let ups = isl.rows.filter(x => x.up).length;
			cards.push(core.chartCard("島嶼開發", [
				ups ? `⬆️ **${ups}** 座島升級` : isl.rows.length ? `**${isl.rows.length}** 座島有進展` : "",
				doneQuests.length ? `🎯 完成任務 **${doneQuests.length}** 項` : "",
				...isl.rows.slice(0, 4).map(x => progressText(x)),
			].filter(Boolean)));
		}
		let g = facts.goals;
		if (on("goals") && g && g.previous.length) {
			let done = g.previous.filter(x => x.done).length;
			cards.push(core.chartCard("上次目標", [`${core.bar(done, g.previous.length)} ${done}／${g.previous.length} 完成`, ...g.previous.filter(x => !x.done).slice(0, 3).map(x => `⬜ ${x.text}`)]));
		}
		let rows = on("reviews") ? (facts.reviews || []) : [];
		if (rows.length) {
			cards.push(core.chartCard("系統性回顧（納入）", rows.slice(0, 5).map(row => {
				let n = row.review.included;
				let d = row.delta && row.delta.included;
				return `${row.review.title} · ${n === null || n === undefined ? "—" : fmtNumber(n)} 篇${d ? `（${signed(d)}）` : ""}`;
			})));
		}
		let w = facts.writing;
		if (on("writing") && w && w.total) {
			let delta = w.updated.reduce((t, d) => t + (d.wordsDelta || 0), 0);
			cards.push(core.chartCard("寫作", [`本期更新 **${w.updated.length}**／${w.total} 份草稿`, delta ? `我的文字 ${signed(delta)} 字` : ""]));
		}
		let bots = (facts.pubmed && facts.pubmed.bots) || [];
		if (on("pubmed") && facts.pubmed && (facts.pubmed.total || bots.length)) {
			cards.push(core.chartCard("新文獻追蹤", [
				facts.pubmed.total ? `PubMed 匯入 **${facts.pubmed.total}** 篇` : "",
				facts.pubmed.total ? `看過 ${facts.pubmed.checked} 篇` : "",
				bots.length ? `🤖 機器人匯入 **${bots.reduce((n, b) => n + b.imported, 0)}** 篇，待看 ${bots.reduce((n, b) => n + b.pending, 0)} 篇` : "",
			].filter(Boolean)));
		}
		if (cards.length) parts.push(core.boardBlock("本期重點", cards));
		return parts.join("\n\n");
	}

	/**
	 * The managed region. meta: { period, previous: { date, link } | null, paths, generatedAt, layout, facts, sections }
	 */
	function buildRegion(sectionsMd, summary, meta) {
		let p = meta.period;
		if (meta.layout === "board") {
			return [
				MARK_START,
				core.metaFold(`📝 進度報告 · ${p.start} 至 ${p.end}`, [
					(meta.previous ? `上次報告：${link(meta.previous.link, meta.previous.date)}` : "第一份報告")
						+ `。由 ZotMax 於 ${String(meta.generatedAt || "").slice(0, 10)} 依 Zotero 與 vault 的資料產生${summary ? "，「本期摘要」由 AI 依這些資料整理" : "，沒有使用 AI"}。`,
					"要修改內容請寫在「✍️ 我的筆記」或另存；同一天重新產生時，這個區塊會被覆寫。",
				]),
				meta.facts ? reportBoard(meta.facts, meta.sections) : "",
				summary ? summarySection(summary) : "",
				sectionsMd,
				core.foldBlock("轉成 Word（Pandoc）", pandocSection(meta.paths).replace(/^## [^\n]+\n\n/, "")),
				core.MARK_END,
			].filter(Boolean).join("\n\n");
		}
		let info = [`> [!info] 報告期間 ${p.start} 至 ${p.end}`
			+ (meta.previous ? `（上次報告：${link(meta.previous.link, meta.previous.date)}）` : "（第一份報告）")
			+ `。由 ZotMax 於 ${String(meta.generatedAt || "").slice(0, 10)} 依 Zotero 與 vault 的資料產生${summary ? "，「本期摘要」由 AI 依這些資料整理" : "，沒有使用 AI"}。`,
		"> 要修改內容請寫在「✍️ 我的筆記」或另存；同一天重新產生時，這個區塊會被覆寫。"];
		return [
			MARK_START,
			info.join("\n"),
			summary ? summarySection(summary) : "",
			sectionsMd,
			pandocSection(meta.paths),
			core.MARK_END,
		].filter(Boolean).join("\n\n");
	}

	/**
	 * The report note. With `existing`, only the plugin's frontmatter keys and the managed region
	 * change; the user's text and keys stay.
	 * meta: { date, period, previous, generatedAt, model, notionUrl }
	 */
	function buildReportNote(existing, region, meta) {
		let managed = [
			["type", "advisor-progress-report"],
			["date", meta.date],
			["period_start", meta.period.start],
			["period_end", meta.period.end],
			["previous_report", meta.previous ? meta.previous.date : ""],
			["generated_at", meta.generatedAt || ""],
			["ai_model", meta.model || ""],
		];
		if (meta.notionUrl) managed.push(["notion", meta.notionUrl]);
		let split = existing ? core.splitFrontmatter(existing) : { frontmatter: null, body: null };
		// 看板: the snippet's classes with the user's own (switching back drops ours)
		if (meta.layout) {
			let classes = core.pageClasses(split.frontmatter, meta.layout === "board" ? [core.NOTE_CLASS, core.REVIEW_CLASS] : []);
			if (classes || core.frontmatterList(split.frontmatter, "cssclasses").length) managed.push(["cssclasses", classes || []]);
		}
		// An empty value is written only to clear a key an earlier build set
		let has = k => core.parseFrontmatterBlocks(split.frontmatter || "").some(b => b.key === k);
		let fm = managed.filter(([k, v]) => v !== "" || has(k))
			.reduce((acc, [k, v]) => core.setFrontmatterValue(acc, k, v), split.frontmatter || "");
		let body = split.body;
		if (body === null) {
			body = `\n# 進度報告 ${meta.date}\n\n${region}\n\n${USER_SECTION}`;
		}
		else {
			let start = MARK_START_RE.exec(body);
			let end = MARK_END_RE.exec(body);
			if (start && end && end.index > start.index) {
				body = body.slice(0, start.index) + region + body.slice(end.index + end[0].length);
			}
			else {
				// Markers removed by the user: a fresh region after the first heading
				let h1 = /^# .*$/m.exec(body);
				let at = h1 ? h1.index + h1[0].length : 0;
				body = body.slice(0, at) + "\n\n" + region + "\n" + body.slice(at);
			}
			if (!body.startsWith("\n")) body = "\n" + body;
		}
		return `---\n${fm}\n---\n${body}`;
	}

	/** Clipboard text: title, period, the AI paragraph and the sections in plain text. */
	function buildPlainReport(sectionsMd, summary, meta) {
		let head = [`進度報告 ${meta.date}`, `報告期間：${meta.period.start} 至 ${meta.period.end}`];
		let parts = [head.join("\n")];
		if (summary) parts.push(`【本期摘要】\n${summary.text}`);
		parts.push(toPlainText(sectionsMd));
		return parts.join("\n\n");
	}

	/** Markdown for the Notion page (wikilinks as text, no Obsidian markers). */
	function buildNotionMarkdown(sectionsMd, summary, meta) {
		let parts = [`> 報告期間 ${meta.period.start} 至 ${meta.period.end}${meta.previous ? `（上次報告 ${meta.previous.date}）` : ""}。由 ZotMax 依 Zotero 與 Obsidian 的資料產生。`];
		if (summary) parts.push(`## ${SUMMARY_HEADING}\n\n${summary.text}`);
		// 【決定】 questions keep their number; Notion has no numbered to-do, so the box is a ☐／☑ character
		parts.push(stripWikilinks(sectionsMd).replace(/^(\s*\d+[.)]\s+)\[([ xX])\]\s+/gm, (all, num, mark) => `${num}${mark === " " ? "☐" : "☑"} `));
		return parts.join("\n\n");
	}

	// ---------- options (pure) ----------

	function parseOptions(text) {
		try {
			let o = JSON.parse(text || "{}");
			return o && typeof o === "object" && !Array.isArray(o) ? o : {};
		}
		catch (e) {
			return {};
		}
	}

	function sectionFlags(saved) {
		let out = {};
		for (let [k] of SECTIONS) out[k] = !(saved && saved[k] === false);
		return out;
	}

	// ---------- Zotero side ----------

	// Test hooks: { ask, now, copy }
	let runtime = {};

	function now() {
		return runtime.now ? runtime.now() : new Date();
	}

	function pref(key) {
		return Zotero.Prefs.get(PREF + key, true);
	}

	function setPref(key, value) {
		Zotero.Prefs.set(PREF + key, value, true);
	}

	function readStatusLog() {
		return parseStatusLog(pref(STATUS_LOG_PREF));
	}

	/** The day logging started ("" before); set to `today` the first time. */
	function logSince(today) {
		let since = String(pref(LOG_SINCE_PREF) || "");
		if (isDay(since)) return since;
		try {
			setPref(LOG_SINCE_PREF, today);
		}
		catch (e) {
			Zotero.logError(e);
		}
		return today;
	}

	/**
	 * status.js: an item's reading status changed from `from` to `to` (key "library/KEY"). Never throws;
	 * returns whether the log changed.
	 */
	function logStatusChange(key, from, to) {
		try {
			let today = localDate(now());
			logSince(today);
			let { log, changed } = appendStatusLog(readStatusLog(), key, from, to, today);
			if (changed) setPref(STATUS_LOG_PREF, JSON.stringify(log));
			return changed;
		}
		catch (e) {
			Zotero.logError(e);
			return false;
		}
	}

	function readHistory() {
		return parseHistory(pref(HISTORY_PREF));
	}

	async function children(dir) {
		try {
			return await IOUtils.getChildren(dir);
		}
		catch (e) {
			return [];
		}
	}

	/** The frontmatter text of a note (null if none), reading only its head when that suffices. */
	async function readFrontmatter(path) {
		let bytes = await IOUtils.read(path, { maxBytes: HEAD_BYTES });
		let text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, "");
		let { frontmatter } = core.splitFrontmatter(text);
		if (frontmatter === null && bytes.length >= HEAD_BYTES && /^---\r?\n/.test(text)) {
			frontmatter = core.splitFrontmatter((await IOUtils.readUTF8(path)).replace(/^\uFEFF/, "")).frontmatter;
		}
		return frontmatter;
	}

	function folderParts(settings) {
		return core.splitFolder(settings.defaults.obsidianFolder);
	}

	/** <F>/進度報告 or <F>/40 寫作/進度報告 (core.js layout). */
	function reportParts(settings) {
		return core.vaultFolder(settings, "reports");
	}

	/** Report notes in <folder>/進度報告: [{ date, path }] (files named YYYY-MM-DD.md), oldest first. */
	async function reportFiles(settings) {
		let dir = PathUtils.join(settings.vaultPath, ...reportParts(settings));
		let out = [];
		for (let child of await children(dir)) {
			let m = /^(\d{4}-\d{2}-\d{2})\.md$/i.exec(PathUtils.filename(child));
			if (m && isDay(m[1])) out.push({ date: m[1], path: child });
		}
		return out.sort((a, b) => a.date.localeCompare(b.date));
	}

	/** Dashboard hook: the newest report { date, link } (null without a vault or a report). Never throws. */
	async function latestReport(settings) {
		try {
			if (!settings || !settings.vaultPath) return null;
			let files = await reportFiles(settings);
			let last = files[files.length - 1];
			return last ? { date: last.date, link: [...reportParts(settings), last.date].join("/") } : null;
		}
		catch (e) {
			Zotero.logError(e);
			return null;
		}
	}

	/** Literature notes by zotero key: { key, link, title, status, dateAdded, aiGenerated, appraisalVerified }. */
	async function literature(settings) {
		let index = await scope.ZB.main.buildObsidianIndex(settings);
		let out = new Map();
		for (let [key, entries] of index) {
			let entry = entries[0];
			try {
				let fm = await readFrontmatter(entry.path);
				if (fm === null) continue;
				let f = dashboard.parseFrontmatter(fm);
				let text = v => (Array.isArray(v) ? v.join(", ") : String(v === undefined || v === null ? "" : v).trim());
				let relPath = entry.relParts.join("/");
				out.set(key, {
					key,
					link: relPath.replace(/\.md$/i, ""),
					title: text(f.title) || relPath.split("/").pop().replace(/\.md$/i, ""),
					status: cleanStatus(text(f.status)),
					deleted: cleanStatus(text(f.status)) === core.DELETED_STATUS || !!f.zotero_deleted,
					dateAdded: text(f.date_added),
					aiGenerated: text(f.ai_generated),
					appraisalVerified: text(f.appraisal_verified) === "true",
				});
			}
			catch (e) {
				Zotero.debug(`ZotMax: progress report skipped ${entry.path}: ${e}`);
			}
		}
		return out;
	}

	/** The Zotero item of "library/KEY" or "groups/ID/KEY" (null if gone). */
	function itemForKey(key) {
		let m = /^(?:library|groups\/(\d+))\/([A-Z0-9]+)$/i.exec(String(key || ""));
		if (!m) return null;
		let libraryID = m[1] ? Zotero.Groups.getLibraryIDFromGroupID(Number(m[1])) : Zotero.Libraries.userLibraryID;
		if (!libraryID) return null;
		return Zotero.Items.getByLibraryAndKey(libraryID, m[2]) || null;
	}

	/** Appraisal forms (appraisal-form.js) marked verified in the period, among notes with appraisal_verified. */
	function verifiedAppraisals(records, period) {
		let ZB = scope.ZB;
		let out = [];
		if (!ZB.appraisalForm) return out;
		for (let r of records) {
			if (!r.appraisalVerified) continue;
			try {
				let item = itemForKey(r.key);
				let record = item ? ZB.appraisalForm.loadRecord(item) : null;
				if (!record || !record.verified || !inPeriod(record.verifiedAt, period)) continue;
				let tool = ZB.appraisalTools && ZB.appraisalTools.getTool(record.tool);
				out.push(Object.assign({}, r, { date: toLocalDay(record.verifiedAt), tool: tool ? tool.name : "", overall: record.overall || "" }));
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		return out.sort((a, b) => b.date.localeCompare(a.date));
	}

	/** The files in the reviews or drafts folder (kind, core.js layout). */
	async function projectNotes(settings, kind) {
		let dirParts = core.vaultFolder(settings, kind);
		let out = [];
		for (let child of await children(PathUtils.join(settings.vaultPath, ...dirParts))) {
			let name = PathUtils.filename(child);
			if (name.startsWith(".")) continue;
			out.push({ path: child, name, relPath: [...dirParts, name].join("/") });
		}
		return out;
	}

	async function reviewRecords(settings) {
		let out = [];
		for (let f of await projectNotes(settings, "reviews")) {
			if (!/\.md$/i.test(f.name)) continue;
			try {
				let r = reviewRecord((await readFrontmatter(f.path)) || "", f.relPath);
				// 檢索健康檢查 switched off: its last count is stale (the user's stop reason still shows)
				if (pref("screening.healthCheck") === false) r.healthFlags = null;
				if (PRISMA_FIELDS.some(([k]) => r[k] !== null)) out.push(r);
			}
			catch (e) {
				Zotero.debug(`ZotMax: progress report skipped ${f.path}: ${e}`);
			}
		}
		return out.sort((a, b) => a.title.localeCompare(b.title, "zh-Hant"));
	}

	/** { drafts: draftRecord()[], referenceDoc } */
	async function draftRecords(settings) {
		let drafts = [];
		let names = [];
		for (let f of await projectNotes(settings, "drafts")) {
			names.push(f.name);
			if (!/\.md$/i.test(f.name)) continue;
			try {
				let stat = await IOUtils.stat(f.path);
				drafts.push(draftRecord(await IOUtils.readUTF8(f.path), f.relPath, stat && stat.lastModified));
			}
			catch (e) {
				Zotero.debug(`ZotMax: progress report skipped ${f.path}: ${e}`);
			}
		}
		drafts.sort((a, b) => (b.modified || "").localeCompare(a.modified || "") || a.name.localeCompare(b.name, "zh-Hant"));
		return { drafts, referenceDoc: pickReferenceDoc(names) };
	}

	async function digests(settings, period) {
		let dirParts = core.vaultFolder(settings, "digest");
		let out = [];
		for (let child of await children(PathUtils.join(settings.vaultPath, ...dirParts))) {
			let m = /^(\d{4}-\d{2}-\d{2})\.md$/i.exec(PathUtils.filename(child));
			if (!m || !inPeriod(m[1], period)) continue;
			try {
				let groups = digestSummary(await IOUtils.readUTF8(child));
				if (groups.length) out.push({ date: m[1], link: [...dirParts, m[1]].join("/"), groups });
			}
			catch (e) {
				Zotero.debug(`ZotMax: progress report skipped ${child}: ${e}`);
			}
		}
		return out.sort((a, b) => a.date.localeCompare(b.date));
	}

	/**
	 * 草稿綜整健檢 (draft-check.js, while its switch is on): the health notes in the draftChecks folder, from their
	 * frontmatter (type draft-check): [{ link, name, open, checkedAt }]; [] otherwise.
	 */
	async function draftChecks(settings) {
		if (!featureOn("draftCheck")) return [];
		let dirParts = core.vaultFolder(settings, "draftChecks");
		if (!dirParts) return [];
		let out = [];
		for (let child of await children(PathUtils.join(settings.vaultPath, ...dirParts))) {
			let name = PathUtils.filename(child);
			if (name.startsWith(".") || !/\.md$/i.test(name)) continue;
			try {
				let f = dashboard.parseFrontmatter((await readFrontmatter(child)) || "");
				let text = v => (Array.isArray(v) ? v.join(", ") : String(v === undefined || v === null ? "" : v).trim());
				if (text(f.type) !== "draft-check") continue;
				let relPath = [...dirParts, name].join("/");
				out.push({ link: relPath.replace(/\.md$/i, ""), name: text(f.draft_name) || name.replace(/\.md$/i, ""), open: Number(text(f.findings_open)) || 0, checkedAt: text(f.checked_at) });
			}
			catch (e) {
				Zotero.debug(`ZotMax: progress report skipped ${child}: ${e}`);
			}
		}
		return out;
	}

	/** Each island's 開發度 change in the period (planet.js, while its switch is on); null otherwise. */
	function islandChanges(period) {
		let P = scope.ZB && scope.ZB.planet;
		try {
			if (!P || !P.enabled()) return null;
			let h = P.readHistory();
			return Object.assign(P.islandProgress(h, period.start, period.end), { quests: P.questsIn(h, period.start, period.end) });
		}
		catch (e) {
			Zotero.logError(e);
			return null;
		}
	}

	/** The topic bots (topic-bot.js) with their imports in the period, while the switch is on; [] otherwise. */
	function topicBots(period) {
		let ZB = scope.ZB;
		try {
			if (!ZB || !ZB.topicBot || (ZB.features && !ZB.features.isEnabled("topicBot"))) return [];
			return ZB.topicBot.botSummaries(ZB.topicBot.readBots(), at => inPeriod(at, period))
				.filter(b => b.imported || b.pending);
		}
		catch (e) {
			Zotero.logError(e);
			return [];
		}
	}

	/**
	 * Everything the report shows, read from the vault, the prefs and Zotero.
	 * ctx: { period, previous: { date, link, path } | null, previousEntry, answer, currentNote }
	 */
	async function collectFacts(settings, ctx) {
		let { period, answer } = ctx;
		let records = [...(await literature(settings)).values()].filter(r => !r.deleted);
		let byKey = new Map(records.map(r => [r.key, r]));
		let log = readStatusLog();
		let finished = readingChanges(log, period).map((c) => {
			let r = byKey.get(c.key);
			let item = r ? null : itemForKey(c.key);
			return Object.assign({}, c, {
				link: r ? r.link : "",
				title: r ? r.title : (item && item.getField("title")) || c.key,
			});
		});
		let byDay = field => records.filter(r => inPeriod(r[field], period))
			.map(r => Object.assign({}, r, { date: toLocalDay(r[field]) }))
			.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
		let since = logSince(ctx.date || localDate(now()));

		let reviews = await reviewRecords(settings);
		let prev = ctx.previousEntry;
		let { drafts, referenceDoc } = await draftRecords(settings);
		let updated = drafts.filter(d => draftUpdated(d, period)).map(d => Object.assign({}, d, {
			generatedInPeriod: inPeriod(d.generatedAt, period),
			wordsDelta: prev && prev.drafts && Number.isFinite(prev.drafts[d.relPath]) ? d.words - prev.drafts[d.relPath] : null,
		}));
		let days = await digests(settings, period);

		let previousNote = "";
		if (ctx.previous && ctx.previous.path) {
			try {
				previousNote = await IOUtils.readUTF8(ctx.previous.path);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		let nextStates = new Map(parseChecklist(extractSection(ctx.currentNote || "", GOALS_HEADING)).map(g => [g.text, g.done]));
		let questionStates = new Map(parseChecklist(extractSection(ctx.currentNote || "", QUESTIONS_HEADING)).map(g => [g.text, g.done]));
		let checks = [];
		try {
			checks = await draftChecks(settings);
		}
		catch (e) {
			Zotero.logError(e);
		}
		return {
			reading: {
				finished,
				added: byDay("dateAdded"),
				aiNotes: byDay("aiGenerated"),
				appraisals: verifiedAppraisals(records, period),
				logSince: since <= period.start,
				islands: islandChanges(period),
			},
			reviews: diffPrisma(reviews, prev ? prev.prisma : null),
			hasSnapshot: !!prev,
			reviewSnapshot: prismaSnapshot(reviews),
			writing: { total: drafts.length, updated, checks },
			draftWords: Object.fromEntries(drafts.map(d => [d.relPath, d.words])),
			referenceDoc,
			pubmed: {
				days,
				total: days.reduce((n, d) => n + d.groups.reduce((m, g) => m + g.total, 0), 0),
				checked: days.reduce((n, d) => n + d.groups.reduce((m, g) => m + g.checked, 0), 0),
				bots: topicBots(period),
			},
			goals: {
				hasPrevious: !!ctx.previous,
				previous: carryOverGoals(previousNote, ctx.currentNote || ""),
				questions: questionLines(parseQuestions(answer.questions), answer.picked),
				questionStates,
				next: parseLines(answer.goals).map(text => ({ text, done: nextStates.get(text) || false })),
			},
		};
	}

	function notify(text) {
		scope.ZB.main.notify(DIALOG_TITLE, text);
	}

	const HTML_NS = "http://www.w3.org/1999/xhtml";

	/**
	 * The dialog: period, sections, 想問老師 candidates, questions, 上次已決定的事, next goals, 先自己核對, the optional
	 * AI paragraph and outputs. Resolves { period, sections, questions, goals, ai, copy, notion, picked, decisions,
	 * candidatesOpen } or null (cancelled). Every candidate and every decided item starts unticked. Falls back to two
	 * Services.prompt fields (questions and goals, separated by 「；」) where a modal <dialog> can't be shown.
	 */
	function askOptions(win, init) {
		let doc = win && win.document;
		let dialog = null;
		try {
			dialog = doc.createElementNS(HTML_NS, "dialog");
		}
		catch (e) {}
		if (!dialog || typeof dialog.showModal !== "function") return Promise.resolve(askWithPrompts(win, init));
		return new Promise((resolve) => {
			let el = (tag, style, text) => {
				let e = doc.createElementNS(HTML_NS, tag);
				if (style) e.setAttribute("style", style);
				if (text !== undefined) e.textContent = text;
				return e;
			};
			let checkbox = (label, checked, disabled) => {
				let wrap = el("label", "display: block; margin: 3px 0;");
				let box = el("input");
				box.setAttribute("type", "checkbox");
				box.checked = !!checked;
				if (disabled) box.disabled = true;
				wrap.append(box, " " + label);
				return { wrap, box };
			};
			let area = (label, hint, value, placeholder) => {
				let wrap = el("label", "display: block; margin: 10px 0 0;");
				wrap.append(el("div", "font-weight: 600;", label), el("div", "opacity: 0.75; font-size: 0.92em; margin: 2px 0 4px;", hint));
				let a = el("textarea", "width: 100%; box-sizing: border-box; font: inherit; resize: vertical;");
				a.setAttribute("rows", "4");
				if (placeholder) a.setAttribute("placeholder", placeholder);
				a.value = value || "";
				wrap.append(a);
				return { wrap, area: a };
			};
			let date = (value) => {
				let input = el("input", "font: inherit;");
				input.setAttribute("type", "date");
				input.value = value;
				return input;
			};
			dialog.setAttribute("style", "width: min(640px, 92vw); padding: 16px 18px; border: 1px solid rgba(128,128,128,0.5); border-radius: 8px; background: Canvas; color: CanvasText; font: message-box;");
			let start = date(init.period.start);
			let end = date(init.period.end);
			let periodRow = el("div", "display: flex; align-items: center; gap: 6px; margin: 10px 0 2px;");
			periodRow.append(el("span", "font-weight: 600;", "報告期間"), start, el("span", "", "至"), end);
			let periodHint = el("div", "opacity: 0.75; font-size: 0.92em;", init.previousDate
				? `預設從上次報告（${init.previousDate}）開始。`
				: `還沒有報告，預設為近 ${DEFAULT_DAYS} 天。`);
			let sectionBoxes = SECTIONS.map(([k, label]) => [k, checkbox(label, init.sections[k] !== false)]);
			let sectionWrap = el("div", "margin: 10px 0 0;");
			sectionWrap.append(el("div", "font-weight: 600;", "包含的段落"), ...sectionBoxes.map(([, c]) => c.wrap));
			let small = "opacity: 0.75; font-size: 0.92em; margin: 2px 0 4px;";
			let A = scope.ZB && scope.ZB.advisor;
			let select = (options, value, label) => {
				let sel = el("select", "font: inherit;");
				if (label) {
					sel.setAttribute("title", label);
					sel.setAttribute("aria-label", label);
				}
				for (let [v, text] of options) {
					let o = el("option", "", text);
					o.value = v;
					sel.append(o);
				}
				sel.value = value;
				return sel;
			};
			// 想問老師的候選問題 (advisor.js): rules over the user's records, every box unticked
			let candidates = init.candidates || [];
			let candRows = [];
			let candWrap = null;
			if (candidates.length) {
				candWrap = el("details", "margin: 10px 0 0;");
				candWrap.setAttribute("data-zb-candidates", "");
				if (init.candidatesOpen !== false) candWrap.setAttribute("open", "");
				candWrap.append(el("summary", "font-weight: 600; cursor: pointer;", `想問老師的候選問題（${candidates.length} 條，預設不勾）`),
					el("div", small, "從你的評讀、評讀陪練、雙人評讀、PRISMA 和 GRADE 紀錄用規則整理出來的，不是 AI。要問什麼、要不要問，由你決定：勾選的才會放進「本次想討論的問題」，文字可以改。"));
				for (let c of candidates) {
					let row = el("div", "margin: 6px 0;");
					row.setAttribute("data-zb-candidate", c.id);
					let line = el("div", "display: flex; align-items: center; gap: 6px;");
					let box = el("input");
					box.setAttribute("type", "checkbox");
					box.checked = false;
					let text = el("input", "flex: 1; min-width: 0; font: inherit;");
					text.setAttribute("type", "text");
					text.value = c.text;
					text.disabled = true;
					box.addEventListener("change", () => {
						text.disabled = !box.checked;
					});
					let tag = select([["", "（無）"], ["決定", "【決定】"], ["卡關", "【卡關】"]], "", "標籤");
					line.append(box, text, tag);
					row.append(line, el("div", "opacity: 0.75; font-size: 0.85em; margin: 1px 0 0 1.6em;",
						`為什麼列出來：${c.why} · ${(c.links || []).map(l => l.label).join("、")}`));
					candWrap.append(row);
					candRows.push({ c, box, text, tag });
				}
				if (init.more > 0) candWrap.append(el("div", small, `另有 ${init.more} 條沒有列出（每類最多幾條）。`));
				candWrap.append(el("div", small, "【決定】是要請老師拍板的事，【卡關】是卡住、想請老師幫忙的事。下次產生報告時，還沒打勾的會自動帶過來；打勾的【決定】可以記進決策紀錄。"));
			}
			let tagged = Array.isArray(init.carry);
			let questions = area(QUESTIONS_HEADING, tagged
				? "每行一個問題，會列在報告中。開頭加【決定】或【卡關】可以標記。上次有標記、還沒打勾的已經帶過來；解決了就把那一行刪掉。"
				: "每行一個問題，會列在報告中。", init.questions, "例如：研究對象的納入條件要不要排除失智症病人？");
			// 上次已決定的事: the previous report's ticked 【決定】 questions, offered (unticked) for the decision log
			let decided = init.decided || [];
			let decRows = [];
			let decWrap = null;
			if (decided.length && A) {
				decWrap = el("div", "margin: 10px 0 0;");
				decWrap.setAttribute("data-zb-decided", "");
				decWrap.append(el("div", "font-weight: 600;", "上次已決定的事：要記進決策紀錄嗎？"),
					el("div", small, `這些是上次報告裡標【決定】、而且你打勾的問題。勾選的會加到 ${init.decisionLogPath || "40 寫作/決策紀錄.md"}（只增不改），日期是上次報告的日期。`));
				for (let d of decided) {
					let row = el("div", "margin: 6px 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px;");
					row.setAttribute("data-zb-decided-item", d.qhash);
					let box = el("input");
					box.setAttribute("type", "checkbox");
					box.checked = false;
					let input = (value, placeholder, label) => {
						let i = el("input", "flex: 1; min-width: 10em; font: inherit;");
						i.setAttribute("type", "text");
						i.setAttribute("placeholder", placeholder);
						i.setAttribute("aria-label", label);
						i.value = value;
						return i;
					};
					let decision = input(d.text, "例如：只納入 2015 年以後的研究", "決定");
					let reason = input("", "例如：指引在 2015 年改版", "理由");
					let by = select(A.DECISION_BY.map(v => [v, v]), "指導教授", "誰提出");
					let category = select(A.DECISION_CATEGORIES.map(v => [v, v]), "其他", "類別");
					row.append(box, el("span", "", "決定"), decision, el("span", "", "理由"), reason, el("span", "", "誰提出"), by, el("span", "", "類別"), category);
					decWrap.append(row);
					decRows.push({ d, box, decision, reason, by, category });
				}
			}
			let goals = area(GOALS_HEADING, "每行一個目標；下次產生報告時會變成「上次目標回顧」勾選清單。", init.goals, "例如：完成第二章文獻探討初稿\n標題摘要篩選完 50 篇");
			// 先自己核對: the AI notes' unverified sentences, the user's own to-do (never in the report)
			let todos = init.todos || [];
			let todoWrap = null;
			if (todos.length && A) {
				todoWrap = el("details", "margin: 10px 0 0;");
				todoWrap.setAttribute("data-zb-todos", "");
				todoWrap.append(el("summary", "font-weight: 600; cursor: pointer;", `先自己核對（${todos.length} 篇，不會放進報告）`),
					el("div", small, "AI 筆記裡這些句子在全文裡沒找到。先自己回原文核對；核對後還是不確定，可以在 ZotMax 面板把那一句標「想問老師」。"));
				for (let t of todos) {
					let row = el("div", "display: flex; align-items: center; gap: 6px; margin: 3px 0;");
					let add = el("button", "", "加到下次目標");
					add.setAttribute("type", "button");
					add.setAttribute("data-zb-todo-goal", t.ref || "");
					add.addEventListener("click", () => {
						let goal = A.todoGoal(t);
						let value = goals.area.value.replace(/\s+$/, "");
						if (!value.split("\n").includes(goal)) goals.area.value = value ? `${value}\n${goal}` : goal;
						add.disabled = true;
					});
					row.append(el("span", "flex: 1;", A.todoLine(t)), add);
					todoWrap.append(row);
				}
			}
			let ai = checkbox("加上 AI 寫的「本期摘要」（只依報告中的資料；會產生少量 API 費用，產生前會先確認）", false, !init.aiAvailable);
			let copy = checkbox("完成後複製純文字（貼到 LINE／Email）", init.copy !== false);
			let notion = checkbox("同時寫入 Notion 頁面（文獻比較表的 Notion 父頁面底下）", init.notion && init.notionAvailable, !init.notionAvailable);
			let outWrap = el("div", "margin: 10px 0 0;");
			outWrap.append(el("div", "font-weight: 600;", "其他"), ai.wrap, copy.wrap, notion.wrap);
			let buttons = el("div", "display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px;");
			let cancel = el("button", "", "取消");
			let ok = el("button", "font-weight: 600;", "產生報告");
			for (let b of [cancel, ok]) b.setAttribute("type", "button");
			buttons.append(cancel, ok);
			dialog.append(...[el("div", "font-size: 1.15em; font-weight: 600;", "產生進度報告（給指導教授）"),
				periodRow, periodHint, sectionWrap, candWrap, questions.wrap, decWrap, goals.wrap, todoWrap, outWrap, buttons].filter(Boolean));
			cancel.addEventListener("click", () => dialog.close("cancel"));
			ok.addEventListener("click", () => dialog.close("ok"));
			dialog.addEventListener("close", () => {
				let result = dialog.returnValue === "ok"
					? {
						period: normalizePeriod(start.value, end.value),
						sections: Object.fromEntries(sectionBoxes.map(([k, c]) => [k, c.box.checked])),
						questions: questions.area.value.replace(/\r\n?/g, "\n").trim(),
						goals: goals.area.value.replace(/\r\n?/g, "\n").trim(),
						ai: ai.box.checked && !ai.box.disabled,
						copy: copy.box.checked,
						notion: notion.box.checked && !notion.box.disabled,
						picked: candRows.filter(r => r.box.checked)
							.map(r => ({ id: r.c.id, text: r.text.value.replace(/\s+/g, " ").trim(), tag: r.tag.value, links: r.c.links || [] }))
							.filter(p => p.text),
						decisions: decRows.filter(r => r.box.checked && r.decision.value.trim()).map(r => ({
							date: r.d.date, decision: r.decision.value.replace(/\s+/g, " ").trim(), reason: r.reason.value.replace(/\s+/g, " ").trim(),
							by: r.by.value, category: r.category.value, source: r.d.source || null, qhash: r.d.qhash,
						})),
						candidatesOpen: candWrap ? candWrap.open : init.candidatesOpen,
					}
					: null;
				dialog.remove();
				resolve(result);
			}, { once: true });
			(doc.body || doc.documentElement).append(dialog);
			try {
				dialog.showModal();
			}
			catch (e) {
				Zotero.logError(e);
			}
			if (!dialog.open) {
				dialog.remove();
				resolve(askWithPrompts(win, init));
			}
		});
	}

	function askWithPrompts(win, init) {
		let questions = { value: parseQuestions(init.questions).join("；") };
		if (!Services.prompt.prompt(win, DIALOG_TITLE, `${QUESTIONS_HEADING}（以「；」分隔，可留空）`, questions, null, {})) return null;
		let goals = { value: parseLines(init.goals).join("；") };
		if (!Services.prompt.prompt(win, DIALOG_TITLE, `${GOALS_HEADING}（以「；」分隔，可留空）`, goals, null, {})) return null;
		let split = v => v.split(/[；;]/).map(s => s.trim()).filter(Boolean).join("\n");
		return {
			period: init.period, sections: init.sections, questions: split(questions.value), goals: split(goals.value),
			ai: false, copy: init.copy !== false, notion: !!(init.notion && init.notionAvailable),
		};
	}

	/** Tools menu: the dialog, then the report after any sync in progress. */
	async function run() {
		let ZB = scope.ZB;
		// 「進度報告」 switched off
		if (!featureOn("progressReport")) {
			ZB.main.notifyFeatureOff("progressReport");
			return null;
		}
		let settings;
		try {
			// Without a notes folder: asks once for a plain folder (design 1.0.0 §2.2); the report reads the notes
			settings = await ZB.main.notesPlace("ZotMax：進度報告", { purpose: "進度報告", readsNotes: true });
		}
		catch (e) {
			notify(`設定有誤：${e.message || e}`);
			return null;
		}
		if (!settings) return null;
		let at = now();
		let today = localDate(at);
		let files = await reportFiles(settings);
		let history = readHistory();
		let prevDate = previousReportDate([...files.map(f => f.date), ...history.map(h => h.date)], today);
		let current = files.find(f => f.date === today);
		let currentNote = current ? await IOUtils.readUTF8(current.path) : "";
		let period = defaultPeriod(at, prevDate);
		if (currentNote) {
			let fm = core.splitFrontmatter(currentNote).frontmatter || "";
			let s = core.frontmatterScalar(fm, "period_start");
			if (isDay(s)) period = normalizePeriod(s, core.frontmatterScalar(fm, "period_end") || today, at);
		}
		let saved = parseOptions(pref(OPTIONS_PREF));
		let notionAvailable = !!(settings.notionToken && settings.notionSynthesisParent);
		let prevFile = files.filter(f => f.date === prevDate)[0];
		let previous = prevDate ? { date: prevDate, link: [...reportParts(settings), prevDate].join("/"), path: prevFile ? prevFile.path : "" } : null;
		let init = {
			period: { start: period.start, end: period.end },
			previousDate: prevDate,
			sections: sectionFlags(saved.sections),
			questions: currentNote ? parseQuestions(extractSection(currentNote, QUESTIONS_HEADING)).join("\n") : "",
			goals: currentNote ? parseChecklist(extractSection(currentNote, GOALS_HEADING)).map(g => g.text).join("\n") : "",
			aiAvailable: !!settings.llm.apiKey,
			copy: saved.copy !== false,
			notion: saved.notion === true,
			notionAvailable,
		};
		if (featureOn("advisorMeeting") && ZB.advisor) await advisorInit(settings, init, previous, currentNote, saved);
		let answer = await (runtime.ask || askOptions)(Zotero.getMainWindow(), init);
		if (!answer) return null;
		answer.period = normalizePeriod(answer.period && answer.period.start, answer.period && answer.period.end, at);
		answer.sections = sectionFlags(answer.sections);
		try {
			let options = { sections: answer.sections, copy: !!answer.copy, notion: !!answer.notion };
			// The 候選問題 list's open state; kept as it was when the list was not shown this time
			let open = typeof answer.candidatesOpen === "boolean" ? answer.candidatesOpen : saved.candidatesOpen;
			if (typeof open === "boolean") options.candidatesOpen = open;
			setPref(OPTIONS_PREF, JSON.stringify(options));
		}
		catch (e) {
			Zotero.logError(e);
		}
		return ZB.main.enqueue(() => generate(settings, answer, { date: today, previous, previousEntry: previousEntry(history, today), currentNote }));
	}

	/**
	 * 指導教授會議 (advisor.js): the dialog's 想問老師 candidates, 先自己核對 and 上次已決定的事, and the previous report's
	 * unticked 【決定】 and 【卡關】 questions added to init.questions. Each part in its own try: a failure leaves it out.
	 */
	async function advisorInit(settings, init, previous, currentNote, saved) {
		let A = scope.ZB.advisor;
		Object.assign(init, { candidates: [], more: 0, todos: [], carry: [], decided: [], candidatesOpen: saved.candidatesOpen !== false });
		try {
			let unclearMin = Math.min(10, Math.max(2, Number.parseInt(pref("advisor.unclearMin"), 10) || 2));
			let found = A.candidateQuestions(await A.candidateFacts(settings, init.period), { unclearMin });
			if (pref("advisor.candidates") !== false) Object.assign(init, { candidates: found.candidates, more: found.more });
			init.todos = found.todos;
		}
		catch (e) {
			Zotero.logError(e);
		}
		try {
			let previousNote = previous && previous.path ? await IOUtils.readUTF8(previous.path) : "";
			let logParts = core.vaultFolder(settings, "writing");
			let logPath = PathUtils.join(settings.vaultPath, ...logParts, A.DECISIONS_FILE);
			let logText = (await IOUtils.exists(logPath)) ? await IOUtils.readUTF8(logPath) : "";
			let { carry, decided } = A.decisionCarry(previousNote, currentNote, logText);
			init.carry = carry;
			let have = parseQuestions(init.questions);
			let added = carry.filter(l => !have.includes(l));
			if (added.length) init.questions = [...have, ...added].join("\n");
			if (pref("advisor.decisionLog") !== false && previous) {
				let source = { target: previous.link, label: `進度報告 ${previous.date}` };
				init.decided = decided.map(d => Object.assign({}, d, { date: d.date || previous.date, source }));
				init.decisionLogPath = [...core.LAYOUTS[core.structureOf(settings)].writing, A.DECISIONS_FILE].join("/");
			}
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	function confirmText(settings, prompt) {
		let lines = [`將用 ${settings.llm.model} 依報告中的資料寫一段「本期摘要」，會產生一次 API 費用。`];
		try {
			let est = estimateSummaryCost(prompt, settings.llm.model, usage.parsePrices(pref("usage.prices")).prices);
			lines.push(est.expected === null
				? `輸入約 ${usage.formatTokens(est.inputTokens)} tokens（這個模型沒有價格資料，無法估算費用）。`
				: `預估費用：約 ${usage.formatUSD(est.expected)}（輸入約 ${usage.formatTokens(est.inputTokens)} tokens、輸出以約 ${usage.formatTokens(EXPECTED_OUTPUT_TOKENS)} tokens 估算；最多約 ${usage.formatUSD(est.max)}）。`);
		}
		catch (e) {
			Zotero.logError(e);
		}
		lines.push("", "要繼續嗎？（取消：報告照常產生，只是沒有 AI 摘要）");
		return lines.join("\n");
	}

	async function aiSummary(settings, factsText, period, line, runTotals, notes) {
		let ZB = scope.ZB;
		if (!settings.llm.apiKey) {
			notes.push("沒有設定 LLM API key，報告不含 AI 摘要。");
			return null;
		}
		let prompt = buildSummaryPrompt(factsText, period);
		if (!Services.prompt.confirm(Zotero.getMainWindow(), "ZotMax", confirmText(settings, prompt))) {
			notes.push("已取消 AI 摘要，報告不含「本期摘要」。");
			return null;
		}
		line.setText("AI 整理本期摘要中…");
		try {
			let result = await ZB.llm.generateText(settings.llm, prompt.system, prompt.user, (u, i) => fetch(u, i),
				Object.assign({ onRetry: ZB.main.retryStatus(s => line.setText(s)) }, ZB.main.runtime.retry));
			ZB.main.recordAIUsage(result, runTotals);
			let summary = Object.assign(processSummary(result.text, factsText), { model: result.model || settings.llm.model });
			if (!summary.text) {
				notes.push("⚠️ AI 沒有回傳摘要內容，報告不含「本期摘要」。");
				return null;
			}
			if (summary.unsupported.length) notes.push(`⚠️ AI 摘要中有報告資料裡找不到的數字（${summary.unsupported.join("、")}），請確認。`);
			return summary;
		}
		catch (e) {
			Zotero.logError(e);
			notes.push(`⚠️ AI 摘要失敗：${e.message || e}；報告其他部分照常產生。`);
			return null;
		}
	}

	async function writeNotion(settings, title, markdown, pageId) {
		let ZB = scope.ZB;
		let client = new ZB.notion.NotionClient({ token: settings.notionToken, fetch: (u, i) => fetch(u, i) });
		let page = null;
		if (pageId) {
			try {
				let p = await client.request("GET", `pages/${pageId}`);
				if (p && !p.in_trash && !p.archived) page = p;
			}
			catch (e) {
				if (!(e.status === 404 || e.status === 400)) throw e;
			}
		}
		if (!page) page = await client.createChildPage(settings.notionSynthesisParent, title, [], "📋");
		await client.replaceManagedContainer(page.id, NOTION_CONTAINER_TITLE, ZB.markdown.mdToNotionBlocks(markdown));
		return { id: page.id, url: page.url || "" };
	}

	function copyText(text) {
		if (runtime.copy) return runtime.copy(text);
		Zotero.Utilities.Internal.copyTextToClipboard(text);
		return true;
	}

	async function writeIfChanged(path, text) {
		if (await IOUtils.exists(path) && await IOUtils.readUTF8(path) === text) return false;
		await IOUtils.writeUTF8(path, text);
		return true;
	}

	/** Build and write the report; returns { relPath, text, plain, facts, summary } or null on failure. */
	async function generate(settings, answer, ctx) {
		let ZB = scope.ZB;
		let title = `進度報告 ${ctx.date}`;
		let pw = new Zotero.ProgressWindow({ closeOnClick: true });
		pw.changeHeadline(DIALOG_TITLE);
		pw.show();
		let line = new pw.ItemProgress("note", "整理本期資料…");
		let notes = [];
		let errors = [];
		try {
			let period = answer.period;
			let facts = await collectFacts(settings, Object.assign({ period, answer }, ctx));
			let sectionsMd = buildSections(facts, answer.sections);
			let runTotals = { ledger: {} };
			let summary = answer.ai ? await aiSummary(settings, toPlainText(sectionsMd), period, line, runTotals, notes) : null;

			let paths = reportPaths(folderParts(settings), ctx.date, facts.referenceDoc,
				{ dirParts: reportParts(settings), draftsParts: core.vaultFolder(settings, "drafts") });
			let generatedAt = new Date().toISOString();
			let meta = { date: ctx.date, period, previous: ctx.previous, generatedAt, paths, model: summary ? summary.model : "" };
			let history = readHistory();
			let saved = history.find(h => h.date === ctx.date) || {};
			let outputs = [];

			if (answer.notion && settings.notionToken && settings.notionSynthesisParent) {
				line.setText("寫入 Notion…");
				try {
					let page = await writeNotion(settings, title, buildNotionMarkdown(sectionsMd, summary, meta), saved.notionPageId);
					meta.notionUrl = page.url;
					saved.notionPageId = page.id;
					outputs.push("Notion");
				}
				catch (e) {
					errors.push(`Notion：${e.message || e}`);
				}
			}

			let place = settings.app === "folder" ? "筆記資料夾" : "Obsidian";
			line.setText(settings.app === "folder" ? "寫入筆記資料夾…" : "寫入 Obsidian…");
			let dir = PathUtils.join(settings.vaultPath, ...paths.dirParts);
			await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
			let path = PathUtils.join(dir, paths.fileName);
			let existing = (await IOUtils.exists(path)) ? await IOUtils.readUTF8(path) : null;
			let layout = core.layoutPref();
			let text = buildReportNote(existing, buildRegion(sectionsMd, summary, Object.assign({}, meta, { layout, facts, sections: answer.sections })), Object.assign({}, meta, { layout }));
			await IOUtils.writeUTF8(path, text);
			await writeIfChanged(PathUtils.join(dir, FILTER_FILE), PANDOC_FILTER);
			outputs.unshift(`${place}（${paths.relPath}）`);

			// 上次已決定的事 the user ticked: appended to the decision log (advisor.js); a failure never fails the report
			let decisions = Array.isArray(answer.decisions) ? answer.decisions : [];
			if (decisions.length && ZB.advisor) {
				try {
					let rel = await ZB.advisor.appendDecisions(settings, decisions);
					notes.push(`已記進決策紀錄 ${decisions.length} 筆（${rel}）`);
				}
				catch (e) {
					Zotero.logError(e);
					notes.push(`⚠️ 無法記進決策紀錄：${e.message || e}`);
				}
			}

			try {
				setPref(HISTORY_PREF, JSON.stringify(updateHistory(history, {
					date: ctx.date, relPath: paths.relPath, periodStart: period.start, periodEnd: period.end,
					prisma: facts.reviewSnapshot, drafts: facts.draftWords, notionPageId: saved.notionPageId || "",
				})));
			}
			catch (e) {
				Zotero.logError(e);
				notes.push(`⚠️ 無法記錄這次的 PRISMA 與字數快照：${e.message || e}`);
			}

			let plain = buildPlainReport(sectionsMd, summary, meta);
			if (answer.copy) {
				try {
					copyText(plain);
					notes.push("已複製純文字版，可以直接貼到 LINE 或 Email。");
				}
				catch (e) {
					Zotero.logError(e);
					notes.push(`⚠️ 無法複製到剪貼簿：${e.message || e}`);
				}
			}

			line.setText(`${title} — 已寫入${/^[A-Za-z]/.test(outputs[0] || "") ? " " : ""}${outputs.join("、")}`);
			if (errors.length) {
				line.setError();
				errors.forEach(e => Zotero.logError(new Error(e)));
				pw.addDescription(errors.join("\n"));
			}
			else {
				line.setProgress(100);
			}
			let r = facts.reading;
			pw.addDescription(`期間 ${period.start} 至 ${period.end}：讀完 ${r.finished.length} 篇、新加入 ${r.added.length} 篇、核對評讀 ${r.appraisals.length} 篇、更新草稿 ${facts.writing.updated.length} 份。`);
			for (let n of notes) pw.addDescription(n);
			let usageLine = ZB.main.runUsageLine(runTotals);
			if (usageLine) pw.addDescription(usageLine);
			pw.startCloseTimer(errors.length ? 20000 : 10000);
			// The dashboard links to the newest report (afterSync never throws)
			await ZB.dashboard.afterSync(settings);
			return { relPath: paths.relPath, text, plain, facts, summary, errors };
		}
		catch (e) {
			Zotero.logError(e);
			line.setText(`失敗：${e.message || e}`);
			line.setError();
			pw.startCloseTimer(20000);
			return null;
		}
	}

	// Feature switches (features.js): checked live; always on when this file runs without them (Node tests)
	function featureOn(id) {
		let f = scope.ZB && scope.ZB.features;
		return !f || f.isEnabled(id);
	}

	const api = {
		STATUS_LOG_PREF, HISTORY_PREF, OPTIONS_PREF, REPORT_FOLDER, FILTER_FILE, PANDOC_FILTER, SECTIONS, LOG_LIMITS, SUMMARY_PROMPT,
		// pure
		localDate, addDays, toLocalDay, inPeriod, defaultPeriod, normalizePeriod, previousReportDate,
		parseStatusLog, capStatusLog, appendStatusLog, readingChanges,
		parseHistory, updateHistory, previousEntry, reviewRecord, prismaSnapshot, diffPrisma,
		userText, countWords, draftRecord, digestSummary,
		parseLines, parseQuestions, extractSection, parseChecklist, carryOverGoals, questionLines,
		buildSections, toPlainText, stripWikilinks, buildSummaryPrompt, estimateSummaryCost, processSummary,
		reportPaths, pickReferenceDoc, buildRegion, reportBoard, buildReportNote, buildPlainReport, buildNotionMarkdown,
		// Zotero
		runtime, logStatusChange, latestReport, collectFacts, askOptions, askWithPrompts, run,
	};
	return api;
});
