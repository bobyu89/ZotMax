/*
 * ZotMax — 指導教授會議 (feature advisorMeeting): what to ask the advisor, what was decided, what the committee may
 * ask. No AI and no network anywhere: rules over the user's own records.
 *
 *   候選問題   candidateQuestions() lists questions about the papers for the 進度報告 dialog (progress-report.js):
 *              the appraisal items the user flagged 想問老師, the ⚠️ sentences the user flagged in the ZotMax panel,
 *              評讀陪練 disagreements not yet decided, 雙人評讀 A/B disagreements, one item judged 「不清楚」 in
 *              several papers (a single 「不清楚」 is often the right answer and is never listed), GRADE domains
 *              rated down without a reason and PRISMA consistency warnings. Caps per kind (flag 3, coach 2, dual 2,
 *              unclear 2, grade 2, prisma 2; 6 in all). Every candidate comes back unticked: the user picks, edits
 *              the wording and tags it 【決定】 or 【卡關】; only what they tick goes into the report.
 *   ⚠️ 句子    the AI note's unverified quotes are the user's own to-do (先自己核對, shown in the dialog, never
 *              written to the report). Only a sentence the user flagged 想問老師 in the panel (quoteFlagsBlock)
 *              becomes a candidate. The flags are the pref advisor.quoteFlags (≤ 100, newest kept);
 *              想問老師 on an appraisal item is record.askAdvisor in the appraisal child note (appraisal-tools.js).
 *   決策紀錄   <writing>/決策紀錄.md (core.js LAYOUTS: 40 寫作, flat 寫作): append-only. ZotMax only adds a block at
 *              the end of the file (from the report dialog's 上次已決定的事 or the command 決策紀錄：新增一筆…) and
 *              rebuilds the managed summary for the methods chapter; it never edits or deletes an entry. Ticked
 *              【決定】 questions of the previous report are offered once (the q-hash line marks them logged);
 *              unticked ones are carried into this period's questions.
 *   口試問題庫 <writing>/口試準備.md from defense-questions.js: the rules' questions and sources in the managed
 *              region, the user's answers under stub headings ZotMax appends once and never rewrites.
 *
 * The functions down to "Zotero" are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), require("./appraisal-tools.js"), require("./verify.js"), require("./defense-questions.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).advisor = factory(root.ZB.core, root.ZB.appraisalTools, root.ZB.verify, root.ZB.defenseQuestions, root);
	}
})(this, function (core, tools, verify, defense, scope) {
	const PREF = "extensions.zotero-bridge.";
	const FEATURE = "advisorMeeting";
	const TITLE = "ZotMax：指導教授會議";
	const QUOTE_FLAGS_PREF = "advisor.quoteFlags";
	const MAX_QUOTE_FLAGS = 100;
	const MAX_FLAG_TEXT = 160;
	const MAX_APPRAISALS = 400;
	const MAX_TODO_PAPERS = 200;
	const MAX_UNCLEAR_LINKS = 5;
	const CAPS = { flag: 3, coach: 2, dual: 2, unclear: 2, grade: 2, prisma: 2 };
	const KINDS = ["flag", "coach", "dual", "unclear", "grade", "prisma"];
	const DEFAULTS = { max: 6, unclearMin: 2 };
	const TAGS = ["【決定】", "【卡關】"];
	const DECISION_BY = ["我", "指導教授", "共同決定", "口試委員"];
	const DECISION_CATEGORIES = ["年份限制", "語言限制", "納入與排除", "資料庫與檢索", "計畫偏離", "其他"];
	const DECISIONS_FILE = "決策紀錄.md";
	const DEFENSE_FILE = "口試準備.md";
	const READING_STATUSES = ["閱讀中", "已讀", "已引用"];
	const NOT_WRITTEN = "（沒寫）";
	const MARK_START = defense.MARK_START;
	const MARK_END = "%% zotero-bridge:end %%";
	const MARK_START_RE = /^%% zotero-bridge:start.*%%[ \t]*$/m;
	const MARK_END_RE = /^%% zotero-bridge:end %%[ \t]*$/m;
	const DECISIONS_INFO = "> [!info] 決策紀錄只增不改：ZotMax 只會在最後加一筆，不會修改或刪除下面的紀錄。也可以照同樣的格式自己加一筆（標題「### 日期｜決定」，下面寫決定、理由、誰提出、類別）。";
	const WHY = {
		flag: "你在評讀表標了「想問老師」",
		quote: "你在 ZotMax 面板標了「想問老師」",
		coach: "評讀陪練：和 AI 不同，還沒決定",
		dual: "雙人評讀 A、B 不一致",
		grade: "GRADE 降級沒寫理由",
		prisma: "PRISMA 一致性檢查的提醒",
	};
	const HTML_NS = "http://www.w3.org/1999/xhtml";

	const hash = defense.hash;

	// ---------- helpers (pure) ----------

	function oneLine(s) {
		return String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim();
	}

	function cut(s, n) {
		let t = oneLine(s);
		let chars = [...t];
		return chars.length > n ? chars.slice(0, n).join("") + "…" : t;
	}

	function clampInt(v, lo, hi, dflt) {
		let n = Number.parseInt(v, 10);
		return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
	}

	const HAN_RE = /\p{Script=Han}/u;

	/** 「Smith 2022」: the first author's surname (Latin: before the first comma; Han: the full name) and the year; else the title cut to 20 characters. */
	function paperLabel(record) {
		let r = record || {};
		let first = oneLine((Array.isArray(r.authors) ? r.authors : [r.authors])[0]);
		let name = HAN_RE.test(first) ? first.replace(/[,，\s]+/g, "") : oneLine(first.split(",")[0]);
		let year = oneLine(r.year).slice(0, 4);
		if (name) return [name, year].filter(Boolean).join(" ");
		return cut(r.title || r.name || "", core.languages.wide(20)) || "（無標題）";
	}

	/** 「決定」, 「卡關」 or "" for a question line's leading tag (after list markers and a checkbox). */
	function tagOf(line) {
		let s = String(line || "").replace(/^\s*(?:[-*+•]\s+|\d+[.)、]\s*)?(?:\[[ xX]\]\s+)?/, "");
		let tag = TAGS.find(t => s.startsWith(t));
		return tag ? tag.slice(1, -1) : "";
	}

	function itemText(toolId, id) {
		let tool = tools.getTool(toolId);
		let item = tool && tool.items.find(i => i.id === String(id));
		return item ? item.text : "";
	}

	// ---------- ⚠️ sentences and the 想問老師 flags (pure) ----------

	/** The AI note's 「可引用的句子」 marked ⚠️: [{ text, mark: "notFound" | "noFullText", hash }]. */
	function unverifiedLines(aiMd) {
		let lines = String(aiMd || "").split("\n");
		let section = verify.findQuotesSection(lines);
		if (!section) return [];
		let out = [];
		for (let i = section.start; i < section.end; i++) {
			let line = lines[i].replace(/\s+$/, "");
			let mark = line.endsWith(verify.MARK_NOT_FOUND) ? "notFound" : line.endsWith(verify.MARK_NO_FULLTEXT) ? "noFullText" : "";
			if (!mark) continue;
			let bare = verify.stripMark(line);
			let text = oneLine(verify.extractQuote(bare) || bare.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""));
			if (text && !out.some(x => x.text === text)) out.push({ text, mark, hash: hash(text) });
		}
		return out;
	}

	/** The pref's flags: [{ ref, hash, text, at }] (bad JSON or entries dropped). */
	function parseQuoteFlags(json) {
		let list;
		try {
			list = JSON.parse(json || "[]");
		}
		catch (e) {
			return [];
		}
		if (!Array.isArray(list)) return [];
		return list.filter(f => f && typeof f === "object" && oneLine(f.ref) && /^[0-9a-f]{8}$/.test(String(f.hash || "")))
			.map(f => ({ ref: oneLine(f.ref), hash: String(f.hash), text: cut(f.text, MAX_FLAG_TEXT), at: oneLine(f.at) }))
			.slice(-MAX_QUOTE_FLAGS);
	}

	/** A new list with the flag on or off (one per ref + hash; the newest MAX_QUOTE_FLAGS kept; text cut to 160). */
	function toggleQuoteFlag(list, flag, on) {
		let rest = (list || []).filter(f => !(f.ref === flag.ref && f.hash === flag.hash));
		if (on) rest.push({ ref: oneLine(flag.ref), hash: String(flag.hash), text: cut(flag.text, MAX_FLAG_TEXT), at: oneLine(flag.at) });
		return rest.slice(-MAX_QUOTE_FLAGS);
	}

	// ---------- PRISMA warnings and GRADE gaps (pure) ----------

	function managedPart(text) {
		let body = String(text || "");
		let start = MARK_START_RE.exec(body);
		let end = MARK_END_RE.exec(body);
		return start && end && end.index > start.index ? body.slice(start.index + start[0].length, end.index) : body;
	}

	function warningOf(line) {
		let m = /^\s*[-*]\s+⚠️\s*(.+)$/.exec(line);
		if (!m) return null;
		let s = m[1];
		let count = /（(\d+) 筆）/.exec(s);
		let stops = [count ? count.index : -1, s.indexOf("：")].filter(i => i >= 0);
		let message = oneLine(stops.length ? s.slice(0, Math.min(...stops)) : s);
		return message ? { message, count: count ? Number(count[1]) : 0 } : null;
	}

	/**
	 * The ⚠️ lines of a review note's 一致性檢查 (screening.js): classic, the lines under `## 一致性檢查` up to the next
	 * heading; 看板, the lines of the callout titled 「一致性檢查（n）」 at any depth. [{ message, count }]; ℹ️ lines ignored.
	 */
	function prismaWarnings(noteText) {
		try {
			let lines = managedPart(noteText).split(/\r?\n/);
			let picked = [];
			let h = lines.findIndex(l => /^##\s+一致性檢查\s*$/.test(l));
			if (h >= 0) {
				for (let i = h + 1; i < lines.length && !/^#{1,6}\s/.test(lines[i]); i++) picked.push(lines[i]);
			}
			else {
				let depthOf = l => (/^((?:>\s*)*)/.exec(l)[1].match(/>/g) || []).length;
				let t = lines.findIndex(l => /^(?:>\s*)+\[![^\]]+\][+-]?\s*一致性檢查（/.test(l));
				if (t >= 0) {
					let d = depthOf(lines[t]);
					for (let i = t + 1; i < lines.length; i++) {
						let depth = depthOf(lines[i]);
						let content = lines[i].replace(/^(?:>\s?)+/, "");
						if (depth < d || (depth === d && /^\s*\[!/.test(content))) break;
						picked.push(content);
					}
				}
			}
			return picked.map(warningOf).filter(Boolean);
		}
		catch (e) {
			return [];
		}
	}

	function gradeModule() {
		if (scope.ZB && scope.ZB.grade) return scope.ZB.grade;
		try {
			return typeof require === "function" ? require("./grade.js") : null;
		}
		catch (e) {
			return null;
		}
	}

	/**
	 * GRADE domains rated down without a reason (grade.checkOutcome's check), per table in order: [{ key, collection, link,
	 * outcome, outcomeId, domainId, domainLabel, level }]. tables: the pref grade.tables (parsed); names: { key → { collection, link } }.
	 */
	function gradeGaps(tables, names = {}) {
		let G = gradeModule();
		if (!G || !tables || typeof tables !== "object") return [];
		let out = [];
		for (let [key, raw] of Object.entries(tables)) {
			let t = G.normalizeTable(raw);
			let n = names[key] || {};
			for (let o of t.outcomes) {
				if (!o.name) continue;
				for (let d of G.DOMAINS) {
					let v = o.domains[d.id];
					if (v.level > 0 && !v.reason) {
						out.push({ key, collection: n.collection || "", link: n.link || "", outcome: o.name, outcomeId: o.id, domainId: d.id, domainLabel: d.label, level: v.level });
					}
				}
			}
		}
		return out;
	}

	// ---------- candidate questions (pure) ----------

	function paperLink(a) {
		return [{ target: a.link, label: a.label }];
	}

	function answerOf(answers, id) {
		let a = (answers || {})[id];
		return a && typeof a === "object" ? a : { answer: typeof a === "string" ? a : "", note: "" };
	}

	/** 《Smith 2022》3 句沒查到、1 句沒有全文可查 */
	function todoLine(t) {
		return `《${t.title}》` + [t.notFound ? `${t.notFound} 句沒查到` : "", t.noFullText ? `${t.noFullText} 句沒有全文可查` : ""].filter(Boolean).join("、");
	}

	/** The goal 「加到下次目標」 adds. */
	function todoGoal(t) {
		return `回原文核對《${t.title}》AI 筆記裡 ${(t.notFound || 0) + (t.noFullText || 0)} 句沒查到的句子`;
	}

	/**
	 * Candidate questions for the report dialog: { candidates (≤ max, flag → coach → dual → unclear → grade → prisma, each
	 * kind capped), more (what did not fit), todos (先自己核對, never a candidate) }. Every candidate is unticked: there is
	 * no checked state; the dialog starts every box empty. facts: candidateFacts(). opts: { max, unclearMin }
	 */
	function candidateQuestions(facts, opts = {}) {
		let f = facts || {};
		let max = clampInt(opts.max, 1, 50, DEFAULTS.max);
		let unclearMin = clampInt(opts.unclearMin, 2, 10, DEFAULTS.unclearMin);
		let appraisals = (f.appraisals || []).filter(a => a && a.link && tools.getTool(a.tool));
		let byKind = Object.fromEntries(KINDS.map(k => [k, []]));

		// 想問老師: the ⚠️ sentences (newest first), then the appraisal items
		let quotes = (f.quoteFlags || []).filter(q => q && q.link && q.text).slice()
			.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
		for (let q of quotes) {
			byKind.flag.push({
				id: `quote:${q.ref}:${q.hash}`, kind: "flag",
				text: `《${q.label}》AI 筆記引用的這句在全文裡沒找到：「${cut(q.text, 60)}」。原文有沒有這個意思？可以引用嗎？`,
				why: WHY.quote, links: paperLink(q),
			});
		}
		for (let a of appraisals) {
			for (let id of a.askAdvisor || []) {
				let text = itemText(a.tool, id);
				if (!text) continue;
				let ans = answerOf(a.answers, id);
				let note = cut(ans.note, 80);
				byKind.flag.push({
					id: `flag:${a.ref}:${id}`, kind: "flag",
					text: `《${a.label}》第 ${id} 題「${text}」：原文的寫法要怎麼判讀？（我的答案：${ans.answer || "還沒作答"}${note ? `；我的備註：${note}` : ""}）`,
					why: WHY.flag, links: paperLink(a),
				});
			}
		}
		// 評讀陪練: disagreements the user has not decided
		for (let a of appraisals) {
			for (let c of a.coachPending || []) {
				let text = itemText(a.tool, c.id);
				if (!text || !c.user || !c.ai) continue;
				byKind.coach.push({
					id: `coach:${a.ref}:${c.id}`, kind: "coach",
					text: `《${a.label}》第 ${c.id} 題「${text}」：我判「${c.user}」，評讀陪練的 AI 對照判「${c.ai}」。原文的寫法夠不夠判「${c.user}」？`,
					why: WHY.coach, links: paperLink(a),
				});
			}
		}
		// 雙人評讀: A and B answered differently
		for (let a of appraisals.filter(x => x.dual)) {
			for (let d of tools.disagreements(a.tool, a.answers, a.answersB)) {
				byKind.dual.push({
					id: `dual:${a.ref}:${d.id}`, kind: "dual",
					text: `《${a.label}》第 ${d.id} 題「${d.text}」：評讀者 A${a.reviewer ? `（${oneLine(a.reviewer)}）` : ""}判「${d.a}」、B${a.reviewerB ? `（${oneLine(a.reviewerB)}）` : ""}判「${d.b}」。以哪個判讀為準？`,
					why: WHY.dual, links: paperLink(a),
				});
			}
		}
		// The same item judged 「不清楚」 (by the user, not an unchecked AI prefill) in several papers
		let unclear = new Map();
		for (let a of appraisals) {
			let tool = tools.getTool(a.tool);
			for (let item of tool.items.filter(i => !i.open)) {
				let ans = answerOf(a.answers, item.id);
				if (tools.normalizeAnswer(ans.answer) !== "不清楚" || (ans.source === "ai" && !a.verified)) continue;
				let k = `${tool.id}:${item.id}`;
				if (!unclear.has(k)) unclear.set(k, { tool, item, papers: [] });
				let u = unclear.get(k);
				if (!u.papers.some(p => p.ref === a.ref)) u.papers.push(a);
			}
		}
		[...unclear.values()].filter(u => u.papers.length >= unclearMin)
			.map((u, i) => ({ u, i })).sort((x, y) => y.u.papers.length - x.u.papers.length || x.i - y.i)
			.forEach(({ u }) => {
				let n = u.papers.length;
				byKind.unclear.push({
					id: `unclear:${u.tool.id}:${u.item.id}`, kind: "unclear",
					text: `${u.tool.nameZh} 第 ${u.item.id} 題「${u.item.text}」在 ${n} 篇都判「不清楚」：原文沒寫清楚時，這題的判讀標準要怎麼定？`,
					why: `同一題在 ${n} 篇判「不清楚」（「不清楚」常常是正確答案；重複出現才列出）`,
					links: u.papers.slice(0, MAX_UNCLEAR_LINKS).map(p => ({ target: p.link, label: p.label })),
				});
			});
		// GRADE: rated down without a reason
		for (let g of f.grade || []) {
			if (!g || !g.link) continue;
			byKind.grade.push({
				id: `grade:${g.key}:${g.outcomeId}:${g.domainId}`, kind: "grade",
				text: `GRADE「${oneLine(g.outcome)}」的${g.domainLabel}降了${g.level === 2 ? "兩" : "一"}級，還沒寫理由：降級的依據要怎麼寫？`,
				why: WHY.grade, links: [{ target: g.link, label: g.collection ? `${g.collection} GRADE` : "GRADE" }],
			});
		}
		// PRISMA consistency warnings, one candidate per review note
		for (let p of f.prisma || []) {
			let warnings = (p && p.warnings) || [];
			if (!p || !p.link || !warnings.length) continue;
			let title = oneLine(p.title) || p.link.split("/").pop();
			byKind.prisma.push({
				id: `prisma:${p.link}`, kind: "prisma",
				text: `「${title}」的 PRISMA 一致性檢查有 ${warnings.length} 項提醒（${warnings.slice(0, 2).map(w => w.message).join("；")}）：這些要怎麼處理？`,
				why: WHY.prisma, links: [{ target: p.link, label: title }],
			});
		}

		let seen = new Set();
		let all = 0;
		let candidates = [];
		for (let kind of KINDS) {
			let list = byKind[kind].filter((c) => {
				if (seen.has(c.id) || !c.links.length) return false;
				seen.add(c.id);
				return true;
			});
			all += list.length;
			for (let c of list.slice(0, CAPS[kind])) {
				if (candidates.length < max) candidates.push(c);
			}
		}
		let todos = (f.todos || []).filter(t => t && (t.notFound || t.noFullText)).slice()
			.sort((a, b) => (b.notFound + b.noFullText) - (a.notFound + a.noFullText));
		return { candidates, more: all - candidates.length, todos };
	}

	// ---------- the report's 【決定】 questions (pure) ----------

	function progressReport() {
		if (scope.ZB && scope.ZB.progressReport) return scope.ZB.progressReport;
		return typeof require === "function" ? require("./progress-report.js") : null;
	}

	const LINKS_TAIL_RE = /（((?:\[\[[^\]]*\]\](?:、)?)+)）\s*$/;

	/** A question line → { text (no tag, no links), links: [{ target, label }] }. */
	function splitQuestion(line) {
		let s = oneLine(line);
		let links = [];
		let m = LINKS_TAIL_RE.exec(s);
		if (m) {
			for (let l of m[1].matchAll(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g)) links.push({ target: l[1], label: l[2] || l[1].split("/").pop() });
			s = s.slice(0, m.index).trim();
		}
		let tag = TAGS.find(t => s.startsWith(t));
		if (tag) s = s.slice(tag.length).trim();
		return { text: s, links };
	}

	/**
	 * From the previous report: carry = its 【決定】 and 【卡關】 questions not ticked (the line as written: tag, text and
	 * links); none on a same-day rebuild, where today's list already has them, without the ones the user deleted. A
	 * 【卡關】 only when it has a checkbox, as reports up to 1.3.1 gave it none and nobody could mark it solved. decided = the ticked 【決定】 not yet in the
	 * decision log (`%% q:<hash> %%`): [{ text, links, qhash, date }]. Reports without tags give nothing.
	 */
	function decisionCarry(previousNote, currentNote, logText) {
		let P = progressReport();
		let heading = "本次想討論的問題";
		let items = P.parseChecklist(P.extractSection(previousNote || "", heading));
		// Empty when today's report was made without that section
		let listed = !!P.extractSection(currentNote || "", heading);
		let fm = core.splitFrontmatter(String(previousNote || "")).frontmatter || "";
		let date = core.frontmatterScalar(fm, "date");
		let log = String(logText || "");
		let carry = [];
		let decided = [];
		for (let q of items) {
			let tag = tagOf(q.text);
			if (tag !== "決定" && !(tag === "卡關" && q.box)) continue;
			if (!q.done) {
				if (!listed) carry.push(q.text);
				continue;
			}
			if (tag !== "決定") continue;
			let qhash = hash(q.text);
			if (log.includes(`%% q:${qhash} %%`)) continue;
			decided.push(Object.assign(splitQuestion(q.text), { qhash, date }));
		}
		return { carry, decided };
	}

	// ---------- the decision log (pure) ----------

	function normDate(s) {
		return String(s || "").replace(/\//g, "-");
	}

	function parseLink(s) {
		let t = oneLine(s);
		if (!t) return null;
		let m = /\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/.exec(t);
		if (m) return { target: m[1], label: m[2] || m[1].split("/").pop() };
		return { target: t, label: t };
	}

	function withoutRegion(body) {
		let start = MARK_START_RE.exec(body);
		let end = MARK_END_RE.exec(body);
		return start && end && end.index > start.index ? body.slice(0, start.index) + body.slice(end.index + end[0].length) : body;
	}

	const FIELDS = { 決定: "decision", 理由: "reason", 誰提出: "by", 類別: "category", 出處: "source" };

	/**
	 * The entries in file order: every `### YYYY-MM-DD｜<title>` heading (also `YYYY-MM-DD <title>` and `YYYY/MM/DD`)
	 * outside the managed region, with its bullets 決定／理由／誰提出／類別／出處 (full- or half-width colon) and the
	 * `%% q:<hash> %%` line. decision defaults to the heading's title.
	 */
	function parseDecisions(text) {
		let lines = withoutRegion(core.splitFrontmatter(String(text || "").replace(/^﻿/, "")).body).split(/\r?\n/);
		let out = [];
		let cur = null;
		for (let line of lines) {
			let h = /^###\s+(\d{4}[-/]\d{1,2}[-/]\d{1,2})\s*(?:[｜|]\s*)?(.*?)\s*$/.exec(line);
			if (h) {
				cur = { date: normDate(h[1]), decision: oneLine(h[2]), reason: "", by: "", category: "其他", source: null, qhash: "" };
				out.push(cur);
				continue;
			}
			if (/^#{1,6}\s/.test(line)) {
				cur = null;
				continue;
			}
			if (!cur) continue;
			let q = /^%% q:([0-9a-f]{8}) %%\s*$/.exec(line.trim());
			if (q) {
				cur.qhash = q[1];
				continue;
			}
			let m = /^\s*[-*+]\s*(決定|理由|誰提出|類別|出處)\s*[：:]\s*(.*)$/.exec(line);
			if (!m) continue;
			let key = FIELDS[m[1]];
			let value = oneLine(m[2]);
			if (key === "source") cur.source = parseLink(value);
			else if (key === "category") cur.category = value || "其他";
			// 「（沒寫）」 is what decisionBlock writes for an empty reason
			else if (value && value !== NOT_WRITTEN) cur[key] = value;
		}
		return out;
	}

	/** One entry as Markdown (what ZotMax appends). */
	function decisionBlock(entry) {
		let e = entry || {};
		let decision = oneLine(e.decision);
		let lines = [
			`### ${normDate(e.date)}｜${cut(decision, 40)}`,
			`- 決定：${decision}`,
			`- 理由：${oneLine(e.reason) || NOT_WRITTEN}`,
			`- 誰提出：${oneLine(e.by) || "我"}`,
			`- 類別：${oneLine(e.category) || "其他"}`,
		];
		if (e.source && e.source.target) {
			let label = oneLine(e.source.label);
			lines.push(`- 出處：[[${e.source.target}${label && label !== e.source.target ? `|${label}` : ""}]]`);
		}
		if (e.qhash) lines.push(`%% q:${e.qhash} %%`);
		return lines.join("\n");
	}

	/** The managed region's body: the info line, then the decisions by category for the methods chapter. */
	function decisionSummary(entries) {
		let list = (entries || []).filter(e => e && oneLine(e.decision));
		if (!list.length) return `${DECISIONS_INFO}\n\n還沒有紀錄。`;
		let parts = [DECISIONS_INFO, "## 方法章可以用"];
		let categories = [...DECISION_CATEGORIES, ...new Set(list.map(e => e.category).filter(c => !DECISION_CATEGORIES.includes(c)))];
		for (let c of categories) {
			let es = list.filter(e => (DECISION_CATEGORIES.includes(e.category) ? e.category : e.category || "其他") === c);
			if (!es.length) continue;
			parts.push(`### ${c}`);
			parts.push(es.map((e) => {
				// 「指導教授提出」, but 「共同決定」 as it is
				let bits = [e.reason ? `理由：${oneLine(e.reason)}` : "", e.by ? (/決定$/.test(oneLine(e.by)) ? oneLine(e.by) : `${oneLine(e.by)}提出`) : ""].filter(Boolean);
				return `- ${e.date}：${oneLine(e.decision)}${bits.length ? `（${bits.join("；")}）` : ""}`;
			}).join("\n"));
		}
		parts.push(`共 ${list.length} 筆紀錄。`);
		return parts.join("\n\n");
	}

	function regionOf(body) {
		return `${MARK_START}\n\n${body}\n\n${MARK_END}`;
	}

	function replaceRegion(body, block) {
		let start = MARK_START_RE.exec(body);
		let end = MARK_END_RE.exec(body);
		if (start && end && end.index > start.index) return body.slice(0, start.index) + block + body.slice(end.index + end[0].length);
		// Markers removed by the user: a fresh region after the first heading
		let h1 = /^# .*$/m.exec(body);
		let at = h1 ? h1.index + h1[0].length : 0;
		return body.slice(0, at) + "\n\n" + block + "\n" + body.slice(at);
	}

	/**
	 * 決策紀錄.md with the entries appended. existing: null → a new note. Otherwise each new block (skipped when its
	 * qhash is in the file already) goes at the end of the file after a blank line, and the managed summary is rebuilt;
	 * nothing else outside the region changes (the frontmatter's `updated` aside). meta: { now }
	 */
	function appendDecision(existing, entries, meta = {}) {
		let now = meta.now || new Date().toISOString();
		let fresh = [];
		let have = existing ? parseDecisions(existing) : [];
		let known = new Set(have.map(e => e.qhash).filter(Boolean));
		for (let e of entries || []) {
			if (!e || !oneLine(e.decision)) continue;
			if (e.qhash && known.has(e.qhash)) continue;
			if (e.qhash) known.add(e.qhash);
			fresh.push(Object.assign({ reason: "", by: "", category: "其他", source: null, qhash: "" }, e, { date: normDate(e.date) }));
		}
		// No file yet, or an empty one: a new note
		if (existing === null || existing === undefined || !String(existing).trim()) {
			return `---\ntype: "advisor-decisions"\nupdated: ${JSON.stringify(now)}\n---\n\n# 決策紀錄\n\n${regionOf(decisionSummary(fresh))}\n\n## 紀錄\n\n`
				+ (fresh.length ? fresh.map(decisionBlock).join("\n\n") + "\n" : "");
		}
		let { frontmatter, body } = core.splitFrontmatter(existing);
		if (fresh.length) {
			let sep = /\n\n$/.test(body) ? "" : /\n$/.test(body) ? "\n" : body ? "\n\n" : "";
			body = body + sep + fresh.map(decisionBlock).join("\n\n") + "\n";
		}
		body = replaceRegion(body, regionOf(decisionSummary([...have, ...fresh])));
		if (frontmatter === null) return body;
		let make = u => `---\n${core.setFrontmatterValue(frontmatter, "updated", u)}\n---\n` + body;
		let kept = core.frontmatterScalar(frontmatter, "updated");
		if (kept && make(kept) === existing) return existing;
		return make(now);
	}

	// ---------- Zotero ----------

	// Test hooks: { dialog(info) → entry | null, now() }
	const runtime = {};

	function ZB() {
		return scope.ZB;
	}

	function now() {
		return runtime.now ? runtime.now() : new Date();
	}

	function pref(key) {
		return Zotero.Prefs.get(PREF + key, true);
	}

	function setPref(key, value) {
		Zotero.Prefs.set(PREF + key, value, true);
	}

	function featureOn(id = FEATURE) {
		let f = ZB() && ZB().features;
		return !f || f.isEnabled(id);
	}

	function log(e) {
		Zotero.logError(e);
	}

	function notify(text) {
		ZB().main.notify(TITLE, text);
	}

	function localDate(d) {
		let p = n => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
	}

	/** The Zotero item of "library/KEY" or "groups/ID/KEY" (null if gone). */
	function itemForKey(key) {
		let m = /^(?:library|groups\/(\d+))\/([A-Z0-9]+)$/i.exec(String(key || ""));
		if (!m) return null;
		let libraryID = m[1] ? Zotero.Groups.getLibraryIDFromGroupID(Number(m[1])) : Zotero.Libraries.userLibraryID;
		if (!libraryID) return null;
		return Zotero.Items.getByLibraryAndKey(libraryID, m[2]) || null;
	}

	/** The collection of a "library/collections/KEY" or "groups/ID/collections/KEY" key, or of a `zotero://select/…` URI. */
	function collectionFor(ref) {
		let m = /(?:^|\/\/select\/)(library|groups\/(\d+))\/collections\/([A-Z0-9]+)/i.exec(String(ref || ""));
		if (!m) return null;
		let libraryID = m[2] ? Zotero.Groups.getLibraryIDFromGroupID(Number(m[2])) : Zotero.Libraries.userLibraryID;
		if (!libraryID) return null;
		try {
			return Zotero.Collections.getByLibraryAndKey(libraryID, m[3]) || null;
		}
		catch (e) {
			return null;
		}
	}

	async function readText(path) {
		try {
			return (await IOUtils.exists(path)) ? (await IOUtils.readUTF8(path)).replace(/^﻿/, "") : null;
		}
		catch (e) {
			log(e);
			return null;
		}
	}

	/** The notes of a vault folder with their frontmatter: [{ path, relPath, link, name, text, fm (parsed) }]. */
	async function folderNotes(settings, kind) {
		let dirParts = core.vaultFolder(settings, kind);
		if (!dirParts || !settings.vaultPath) return [];
		let children = [];
		try {
			children = await IOUtils.getChildren(PathUtils.join(settings.vaultPath, ...dirParts));
		}
		catch (e) {
			return [];
		}
		let out = [];
		for (let path of children) {
			let name = PathUtils.filename(path);
			if (name.startsWith(".") || !/\.md$/i.test(name)) continue;
			let text = await readText(path);
			if (text === null) continue;
			let relPath = [...dirParts, name].join("/");
			out.push({ path, relPath, link: relPath.replace(/\.md$/i, ""), name: name.replace(/\.md$/i, ""), text,
				fm: ZB().dashboard.parseFrontmatter(core.splitFrontmatter(text).frontmatter || "") });
		}
		return out;
	}

	function fmText(v) {
		return Array.isArray(v) ? v.join(", ") : String(v === undefined || v === null ? "" : v).trim();
	}

	/** The saved appraisal forms of the literature notes (≤ MAX_APPRAISALS): [{ r (noteRecord), record }]. */
	function appraisalRecords(records) {
		let z = ZB();
		let out = [];
		if (!z.appraisalForm) return out;
		for (let r of records) {
			if (out.length >= MAX_APPRAISALS) break;
			try {
				let item = itemForKey(r.zoteroKey);
				let record = item ? z.appraisalForm.loadRecord(item) : null;
				if (record) out.push({ r, record });
			}
			catch (e) {
				log(e);
			}
		}
		return out;
	}

	function gradeTables() {
		try {
			let all = JSON.parse(pref("grade.tables") || "{}");
			return all && typeof all === "object" && !Array.isArray(all) ? all : {};
		}
		catch (e) {
			return {};
		}
	}

	/** { key → { collection, link } } for the GRADE tables: the GRADE note, else the PRISMA note, else the topic page. */
	function gradeNames(settings, tables, reviewNotes) {
		let out = {};
		for (let key of Object.keys(tables)) {
			try {
				let coll = collectionFor(key);
				let collKey = coll ? coll.key : (/\/collections\/([A-Z0-9]+)$/i.exec(key) || [])[1] || "";
				// The GRADE and review notes' zotero_collection is the table's own key ("library/collections/KEY")
				let mine = (n) => {
					let k = fmText(n.fm.zotero_collection);
					return !!collKey && (k === key || k === collKey);
				};
				let note = reviewNotes.find(n => mine(n) && fmText(n.fm.type) === "grade") || reviewNotes.find(n => mine(n) && fmText(n.fm.type) === "review-screening");
				let name = coll ? coll.name : collKey ? collKey : "我的文獻庫";
				let link = note ? note.link : "";
				if (!link && coll) {
					let page = core.topicPage(settings, ZB().adapter.collectionPath(coll));
					link = [...page.dirParts, page.name].join("/");
				}
				if (!link) link = [...core.splitFolder(settings.defaults && settings.defaults.obsidianFolder), core.vaultPage(settings, "dashboard")].join("/");
				out[key] = { collection: name, link };
			}
			catch (e) {
				log(e);
			}
		}
		return out;
	}

	/**
	 * Everything candidateQuestions() reads, from the vault, the prefs and Zotero. Every source in its own try: a
	 * failure leaves that kind empty. period: { start, end } (the report's).
	 */
	async function candidateFacts(settings, period) {
		let z = ZB();
		let facts = { appraisals: [], quoteFlags: [], prisma: [], grade: [], todos: [] };
		let records = [];
		try {
			records = (await z.dashboard.literatureRecords(settings)).filter(r => !r.deleted && r.zoteroKey);
		}
		catch (e) {
			log(e);
		}
		let byKey = new Map(records.map(r => [r.zoteroKey, r]));
		let coach = featureOn("appraisalCoach") ? z.appraisalCoach : null;
		try {
			for (let { r, record } of appraisalRecords(records)) {
				let run = coach ? coach.latestRun(record) : null;
				let pending = run && run.tool === record.tool ? coach.disagreements(run).filter(i => !i.decision).map(i => ({ id: i.id, user: i.user, ai: i.ai })) : [];
				facts.appraisals.push({
					ref: r.zoteroKey, link: r.link, label: paperLabel(r), tool: record.tool, verified: record.verified,
					answers: record.answers, answersB: record.answersB, dual: record.dual, reviewer: record.reviewer, reviewerB: record.reviewerB,
					askAdvisor: record.askAdvisor || [], coachPending: pending,
				});
			}
		}
		catch (e) {
			log(e);
		}
		// The AI note's ⚠️ sentences of a paper (read once): [] without a note
		let unverified = new Map();
		let unverifiedOf = (ref) => {
			if (!unverified.has(ref)) {
				let lines = [];
				try {
					let item = itemForKey(ref);
					let note = item ? z.adapter.getAINote(item) : null;
					lines = note ? unverifiedLines(z.main.readAINote(note.getNote()).md) : [];
				}
				catch (e) {
					log(e);
				}
				unverified.set(ref, lines);
			}
			return unverified.get(ref);
		};
		try {
			for (let q of parseQuoteFlags(pref(QUOTE_FLAGS_PREF))) {
				let r = byKey.get(q.ref);
				// Only a sentence that is still ⚠️ (a later check may have found it; the panel no longer offers that box)
				if (r && unverifiedOf(q.ref).some(l => l.hash === q.hash)) facts.quoteFlags.push(Object.assign({}, q, { link: r.link, label: paperLabel(r) }));
			}
		}
		catch (e) {
			log(e);
		}
		let reviewNotes = [];
		try {
			reviewNotes = await folderNotes(settings, "reviews");
			for (let n of reviewNotes.filter(x => fmText(x.fm.type) === "review-screening")) {
				let warnings = prismaWarnings(n.text);
				if (warnings.length) facts.prisma.push({ link: n.link, title: fmText(n.fm.title) || n.name, warnings });
			}
		}
		catch (e) {
			log(e);
		}
		try {
			let tables = gradeTables();
			facts.grade = gradeGaps(tables, gradeNames(settings, tables, reviewNotes));
		}
		catch (e) {
			log(e);
		}
		try {
			let P = z.progressReport;
			let reading = records.filter(r => (period && P.inPeriod(r.aiGenerated, period)) || READING_STATUSES.includes(r.status)).slice(0, MAX_TODO_PAPERS);
			for (let r of reading) {
				let lines = unverifiedOf(r.zoteroKey);
				let notFound = lines.filter(l => l.mark === "notFound").length;
				let noFullText = lines.length - notFound;
				if (lines.length) facts.todos.push({ ref: r.zoteroKey, link: r.link, title: paperLabel(r), notFound, noFullText });
			}
		}
		catch (e) {
			log(e);
		}
		return facts;
	}

	// ---------- the ⚠️ block in the ZotMax panel (sidepanel.js) ----------

	// The refs whose block the user opened, so a re-render after a tick keeps it open
	let openBlocks = new Set();

	function h(doc, tag, attrs = {}, ...children) {
		let el = doc.createElementNS(HTML_NS, tag);
		for (let [k, v] of Object.entries(attrs)) {
			if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? "" : String(v));
		}
		for (let c of children) {
			if (c !== null && c !== undefined) el.append(c);
		}
		return el;
	}

	/**
	 * 「⚠️ 還沒查證的句子（n）」 for the panel's 重點: each unverified sentence with a 「想問老師」 box (the pref
	 * advisor.quoteFlags). Null when the AI note has no ⚠️ line.
	 */
	function quoteFlagsBlock(doc, item, aiMd) {
		let lines = unverifiedLines(aiMd);
		if (!lines.length || !item) return null;
		let ref = ZB().adapter.zoteroKeyFor(item.libraryID, item.key);
		if (!ref) return null;
		let flags = parseQuoteFlags(pref(QUOTE_FLAGS_PREF));
		let details = h(doc, "details", { class: "zb-sp-more", "data-zb-quote-flags": "", open: openBlocks.has(ref) });
		details.addEventListener("toggle", () => {
			if (details.open) openBlocks.add(ref);
			else openBlocks.delete(ref);
		});
		details.append(h(doc, "summary", {}, `⚠️ 還沒查證的句子（${lines.length}）`));
		details.append(h(doc, "p", { class: "zb-sp-hint" }, "這些句子在全文裡沒找到（或沒有全文可查）。先自己回原文核對；核對後還是不確定，再勾「想問老師」，進度報告會列成候選問題（預設不勾）。"));
		let list = h(doc, "ul", { class: "zb-sp-list" });
		for (let l of lines) {
			let box = h(doc, "input", { type: "checkbox", "data-zb-quote-flag": l.hash });
			box.checked = flags.some(f => f.ref === ref && f.hash === l.hash);
			box.addEventListener("change", () => {
				try {
					let next = toggleQuoteFlag(parseQuoteFlags(pref(QUOTE_FLAGS_PREF)), { ref, hash: l.hash, text: l.text, at: now().toISOString() }, box.checked);
					setPref(QUOTE_FLAGS_PREF, JSON.stringify(next));
				}
				catch (e) {
					log(e);
				}
			});
			list.append(h(doc, "li", {}, h(doc, "span", {}, cut(l.text, 120)), " ", h(doc, "label", { style: "white-space: nowrap;" }, box, " 想問老師")));
		}
		details.append(list);
		return details;
	}

	// ---------- the decision log and the defense bank (Zotero) ----------

	function writingParts(settings) {
		return core.vaultFolder(settings, "writing");
	}

	/**
	 * A note ZotMax adds to (決策紀錄, 口試準備): null only when there is no file. A read error throws, so the user's
	 * entries and answers are never replaced by a fresh note.
	 */
	async function readExisting(path) {
		if (!(await IOUtils.exists(path))) return null;
		return (await IOUtils.readUTF8(path)).replace(/^\uFEFF/, "");
	}

	// The writes to 決策紀錄.md, one after the other (the report dialog and the command may append at the same time)
	let decisionWrites = Promise.resolve();

	/** Append entries to 決策紀錄.md (the folder is created); resolves the vault-relative path. */
	function appendDecisions(settings, entries) {
		let write = async () => {
			let parts = writingParts(settings);
			let dir = PathUtils.join(settings.vaultPath, ...parts);
			await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
			let path = PathUtils.join(dir, DECISIONS_FILE);
			let existing = await readExisting(path);
			let text = appendDecision(existing, entries, { now: now().toISOString() });
			if (text !== existing) await IOUtils.writeUTF8(path, text);
			return [...parts, DECISIONS_FILE].join("/");
		};
		let done = decisionWrites.then(write, write);
		decisionWrites = done.catch(() => {});
		return done;
	}

	/**
	 * Settings for a command, or null after telling the user why not (feature or option). Without a notes folder
	 * it asks once for a plain folder (main.notesPlace, design 1.0.0 §2.2); cancelled, null without a message.
	 */
	async function gate(option, label, win) {
		let z = ZB();
		if (!featureOn()) {
			z.main.notifyFeatureOff(FEATURE);
			return null;
		}
		if (pref(option) === false) {
			notify(`${label}已在設定關閉：設定 → AI → 指導教授會議。`);
			return null;
		}
		try {
			return await z.main.notesPlace(`ZotMax：${label}`, { purpose: label, win });
		}
		catch (e) {
			notify(`設定有誤：${e.message || e}`);
			return null;
		}
	}

	/** The 新增一筆決策紀錄 dialog: resolves { date, decision, reason, by, category } or null. */
	function askDecision(win, info) {
		let doc = win && win.document;
		let dialog = null;
		try {
			dialog = doc.createElementNS(HTML_NS, "dialog");
		}
		catch (e) {}
		if (!dialog || typeof dialog.showModal !== "function") return Promise.resolve(askDecisionPrompts(win, info));
		return new Promise((resolve) => {
			let el = (tag, style, text) => {
				let e = doc.createElementNS(HTML_NS, tag);
				if (style) e.setAttribute("style", style);
				if (text !== undefined) e.textContent = text;
				return e;
			};
			let field = (label, input) => {
				let wrap = el("label", "display: block; margin: 8px 0 0;");
				wrap.append(el("div", "font-weight: 600;", label), input);
				return wrap;
			};
			let input = (type, value, placeholder) => {
				let i = el("input", "width: 100%; box-sizing: border-box; font: inherit;");
				i.setAttribute("type", type);
				if (placeholder) i.setAttribute("placeholder", placeholder);
				i.value = value || "";
				return i;
			};
			let select = (options, value) => {
				let s = el("select", "font: inherit;");
				for (let o of options) {
					let opt = el("option", "", o);
					opt.value = o;
					s.append(opt);
				}
				s.value = value;
				return s;
			};
			dialog.setAttribute("style", "width: min(560px, 92vw); padding: 16px 18px; border: 1px solid rgba(128,128,128,0.5); border-radius: 8px; background: Canvas; color: CanvasText; font: message-box;");
			let date = input("date", info.date);
			let decision = input("text", "", "例如：只納入 2015 年以後的研究");
			let reason = input("text", "", "例如：指引在 2015 年改版");
			let by = select(DECISION_BY, "指導教授");
			let category = select(DECISION_CATEGORIES, "其他");
			let buttons = el("div", "display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px;");
			let cancel = el("button", "", "取消");
			let ok = el("button", "font-weight: 600;", "加到決策紀錄");
			for (let b of [cancel, ok]) b.setAttribute("type", "button");
			ok.disabled = true;
			decision.addEventListener("input", () => {
				ok.disabled = !decision.value.trim();
			});
			buttons.append(cancel, ok);
			dialog.append(el("div", "font-size: 1.15em; font-weight: 600;", "新增一筆決策紀錄"),
				el("div", "opacity: 0.75; font-size: 0.92em; margin: 4px 0;", "只增不改：寫進去之後 ZotMax 不會再改它。要更正，就再加一筆新的決定。"),
				field("日期", date), field("決定", decision), field("理由", reason), field("誰提出", by), field("類別", category), buttons);
			cancel.addEventListener("click", () => dialog.close("cancel"));
			ok.addEventListener("click", () => dialog.close("ok"));
			dialog.addEventListener("close", () => {
				let result = dialog.returnValue === "ok" && decision.value.trim()
					? { date: /^\d{4}-\d{2}-\d{2}$/.test(date.value) ? date.value : info.date, decision: oneLine(decision.value), reason: oneLine(reason.value), by: by.value, category: category.value }
					: null;
				dialog.remove();
				resolve(result);
			}, { once: true });
			(doc.body || doc.documentElement).append(dialog);
			try {
				dialog.showModal();
			}
			catch (e) {
				log(e);
			}
			if (!dialog.open) {
				dialog.remove();
				resolve(askDecisionPrompts(win, info));
			}
		});
	}

	function askDecisionPrompts(win, info) {
		let ask = (label, value) => {
			let v = { value: value || "" };
			return Services.prompt.prompt(win, "新增一筆決策紀錄", label, v, null, {}) ? oneLine(v.value) : null;
		};
		let decision = ask("決定（只增不改：寫進去之後 ZotMax 不會再改它）", "");
		if (!decision) return null;
		let reason = ask("理由", "");
		if (reason === null) return null;
		let by = ask(`誰提出（${DECISION_BY.join("／")}）`, "指導教授");
		if (by === null) return null;
		return { date: info.date, decision, reason, by: by || "我", category: "其他" };
	}

	/** Command 決策紀錄：新增一筆…: the dialog, then one block at the end of 決策紀錄.md. */
	async function addDecision(win) {
		let settings = await gate("advisor.decisionLog", "決策紀錄", win);
		if (!settings) return null;
		let w = win || Zotero.getMainWindow();
		let info = { date: localDate(now()) };
		let entry = await (runtime.dialog ? runtime.dialog(info) : askDecision(w, info));
		if (!entry || !oneLine(entry.decision)) return null;
		try {
			let relPath = await appendDecisions(settings, [Object.assign({ date: info.date, category: "其他", by: "我" }, entry)]);
			notify(`已加到 ${relPath}`);
			return relPath;
		}
		catch (e) {
			log(e);
			notify(`無法寫入決策紀錄：${e.message || e}`);
			return null;
		}
	}

	/** The 來源/ values on a collection's items (screening tags), when there is no search log. */
	function sourceNames(collection) {
		let z = ZB();
		let cfg = z.screening.config();
		let names = [];
		for (let item of z.adapter.itemsInCollection(collection, true)) {
			try {
				for (let s of z.screening.readState(item.getTags().map(t => t.tag), cfg).sources) if (!names.includes(s)) names.push(s);
			}
			catch (e) {
				log(e);
			}
		}
		return names;
	}

	/** The facts defense-questions.js asks from. */
	async function defenseFacts(settings) {
		let z = ZB();
		let facts = { reviews: [], appraisals: { total: 0, verified: 0, tools: [], dual: 0, kappa: null }, grade: [], decisions: [], gapCards: 0, picoCard: false };
		let notes = await folderNotes(settings, "reviews");
		for (let n of notes.filter(x => fmText(x.fm.type) === "review-screening")) {
			try {
				let key = fmText(n.fm.zotero_collection);
				let chase = notes.find(x => fmText(x.fm.type) === "citation-chase" && key && fmText(x.fm.zotero_collection) === key);
				let round = chase ? Number(fmText(chase.fm.chase_round)) : NaN;
				let review = { title: fmText(n.fm.title) || n.name, link: n.link, databases: [], duplicates: Number(fmText(n.fm.prisma_duplicates)) || 0,
					chaseRound: Number.isFinite(round) && round > 0 ? round : null, limits: [] };
				let coll = collectionFor(fmText(n.fm.zotero));
				if (coll) {
					// An unreadable log costs only its own facts
					let log0 = z.searchLog && featureOn("searchLog") ? await z.searchLog.summaryFor(coll).catch(e => log(e)) : null;
					if (log0 && log0.hasLog) {
						review.databases = log0.databases.map(d => d.name);
						review.limits = log0.entries.filter(e => e.kind === "search" && e.limits).map(e => ({ database: e.database, limits: e.limits, reason: e.limitsReason || "" }));
					}
					else {
						review.databases = sourceNames(coll);
					}
					if (z.pico && z.pico.cardFor(coll)) facts.picoCard = true;
				}
				facts.reviews.push(review);
			}
			catch (e) {
				log(e);
			}
		}
		try {
			let records = (await z.dashboard.literatureRecords(settings)).filter(r => !r.deleted && r.zoteroKey);
			let forms = appraisalRecords(records).map(x => x.record);
			let pairs = [];
			for (let r of forms.filter(x => x.dual)) pairs.push(...tools.answerPairs(r.tool, r.answers, r.answersB));
			facts.appraisals = {
				total: forms.length,
				verified: forms.filter(r => r.verified).length,
				tools: [...new Set(forms.map(r => (tools.getTool(r.tool) || {}).nameZh).filter(Boolean))],
				dual: forms.filter(r => r.dual).length,
				kappa: pairs.length ? tools.cohenKappa(pairs).kappa : null,
			};
		}
		catch (e) {
			log(e);
		}
		try {
			let G = gradeModule();
			for (let raw of Object.values(gradeTables())) {
				for (let o of G.normalizeTable(raw).outcomes.filter(x => x.name)) {
					facts.grade.push({ outcome: o.name, rating: G.certainty(o).level.label,
						downs: G.DOMAINS.filter(d => o.domains[d.id].level > 0).map(d => ({ label: d.label, en: d.en })) });
				}
			}
		}
		catch (e) {
			log(e);
		}
		let logText = await readText(PathUtils.join(settings.vaultPath, ...writingParts(settings), DECISIONS_FILE));
		if (logText) facts.decisions = parseDecisions(logText);
		try {
			facts.gapCards = (await folderNotes(settings, "gapCards")).filter(n => fmText(n.fm.type) === "gap-card").length;
		}
		catch (e) {
			log(e);
		}
		return facts;
	}

	/** Command 口試問題庫：更新「口試準備」: the questions into 口試準備.md (answers kept). */
	async function updateDefense() {
		let settings = await gate("advisor.defenseBank", "口試問題庫");
		if (!settings) return null;
		try {
			let questions = defense.defenseQuestions(await defenseFacts(settings));
			let parts = writingParts(settings);
			let dir = PathUtils.join(settings.vaultPath, ...parts);
			await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
			let path = PathUtils.join(dir, DEFENSE_FILE);
			let existing = await readExisting(path);
			let text = defense.defenseNote(existing, questions, { now: now().toISOString() });
			if (text !== existing) await IOUtils.writeUTF8(path, text);
			let count = defense.answeredCount(text, questions);
			let relPath = [...parts, DEFENSE_FILE].join("/");
			notify(`口試準備：${count.total} 題，已回答 ${count.answered} 題（${relPath}）`);
			return { relPath, questions, text };
		}
		catch (e) {
			log(e);
			notify(`無法更新口試準備：${e.message || e}`);
			return null;
		}
	}

	return {
		FEATURE, TAGS, CAPS, DECISION_BY, DECISION_CATEGORIES, DECISIONS_FILE, DEFENSE_FILE, MAX_QUOTE_FLAGS, MARK_START, runtime,
		// pure
		hash, paperLabel, tagOf, unverifiedLines, parseQuoteFlags, toggleQuoteFlag, prismaWarnings, gradeGaps,
		candidateQuestions, todoLine, todoGoal, splitQuestion, decisionCarry,
		parseDecisions, decisionBlock, decisionSummary, appendDecision,
		// Zotero
		candidateFacts, quoteFlagsBlock, appendDecisions, addDecision, updateDefense, defenseFacts,
	};
});
