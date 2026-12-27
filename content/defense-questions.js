/*
 * ZotMax — 口試問題庫 (指導教授會議, feature advisorMeeting): the questions a committee is likely to ask about this
 * project, picked by rules from the project's own state, each with where the question comes from.
 *
 *   rules      rule-based only, no AI and no network: one row of RULES per question type, fired by a fact of the
 *              project (the search log's databases and limits, the duplicates removed, the citation-chase round,
 *              the appraisal tools, dual appraisal and κ, the GRADE table, the decision log, the gap cards and the
 *              PICO card). Each question names its source (PRISMA-S item, GRADE domain, CASP item, …) and why it
 *              was asked (`why`, the project fact). Ids are stable (a hash of the review or outcome), so a rerun
 *              finds the same question again.
 *   answers    the user's, in 40 寫作/口試準備.md under 「✍️ 我的回答」: one stub heading per question, followed by a
 *              `%% dq:<id> %%` line. ZotMax appends a stub once, for a question it has not asked before, and never
 *              touches a stub again: a rerun rewrites only the managed region (the list with ✅/⬜ and the sources)
 *              and adds the new stubs at the end of the file. A question no longer produced is listed under
 *              「目前不適用」; its stub and the user's answer stay. ZotMax never writes an answer.
 *
 * Pure (Node tests); advisor.js gathers the facts and writes the note.
 */
(function (root, factory) {
	const api = factory(root);
	if (typeof module === "object" && module.exports) {
		module.exports = api;
	}
	else {
		(root.ZB = root.ZB || {}).defenseQuestions = api;
	}
})(this, function (scope) {
	const GROUPS = ["檢索", "評讀", "證據確定性", "缺口與適用性"];
	const PLACEHOLDER = "（在這裡寫你的回答：先一句結論，再說依據）";
	const ANSWERS_HEADING = "## ✍️ 我的回答";
	const MARK_START = "%% zotero-bridge:start — 此區塊由 ZotMax 自動產生；更新時只覆寫這個區塊，下面你寫的內容不會被改 %%";
	const MARK_END = "%% zotero-bridge:end %%";
	const MARK_START_RE = /^%% zotero-bridge:start.*%%[ \t]*$/m;
	const MARK_END_RE = /^%% zotero-bridge:end %%[ \t]*$/m;
	const INFO = "> [!info] 依你目前的專案狀態，用規則列出口試委員可能會問的問題，每題附出處。答案寫在下面「✍️ 我的回答」對應的標題底下：更新只會改這個區塊、在最後補上新問題的標題，不會改你寫的回答。ZotMax 不會替你寫答案。";
	const OTHER_DATABASES = "CINAHL、Embase 或華藝";
	const MAX_REVIEWS = 2;
	const MAX_OUTCOMES = 2;

	// ---------- helpers ----------

	function oneLine(s) {
		return String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim();
	}

	/** FNV-1a 32-bit, 8 hex characters, of the NFKC text with its white space collapsed (the same hash as advisor.js). */
	function hash(text) {
		let s = oneLine(String(text === undefined || text === null ? "" : text).normalize("NFKC"));
		let h = 0x811c9dc5;
		for (let i = 0; i < s.length; i++) {
			h ^= s.charCodeAt(i);
			h = Math.imul(h, 0x01000193) >>> 0;
		}
		return h.toString(16).padStart(8, "0");
	}

	function uniq(list) {
		return [...new Set(list.map(oneLine).filter(Boolean))];
	}

	function list(v) {
		return Array.isArray(v) ? v : [];
	}

	// ---------- the questions ----------

	/**
	 * The questions for a project, in GROUPS order and the rule order within a group: [{ id, group, question, source, why }].
	 * facts: { reviews: [{ title, link, databases: [name], duplicates, chaseRound, limits: [{ database, limits, reason }] }],
	 *   appraisals: { total, verified, tools: [nameZh], dual, kappa }, grade: [{ outcome, rating ("" while unrated), downs: [{ label, en }] }],
	 *   decisions: [DecisionEntry], gapCards: n, picoCard }
	 */
	function defenseQuestions(facts) {
		let f = facts || {};
		let reviews = list(f.reviews).filter(r => r && oneLine(r.title || r.link));
		let a = Object.assign({ total: 0, verified: 0, tools: [], dual: 0, kappa: null }, f.appraisals || {});
		let grade = list(f.grade).filter(g => g && oneLine(g.outcome));
		let decisions = list(f.decisions);
		let out = [];
		let add = (id, group, question, source, why) => out.push({ id, group, question, source, why });
		let title = r => oneLine(r.title || r.link);

		// 檢索
		for (let r of reviews.slice(0, MAX_REVIEWS)) {
			let dbs = uniq(list(r.databases));
			if (dbs.length > 2) continue;
			let id = `databases:${hash(r.link || r.title)}`;
			if (dbs.length) {
				add(id, "檢索", `「${title(r)}」只查了 ${dbs.join("、")}：為什麼是這幾個資料庫？有沒有考慮 ${OTHER_DATABASES}？`,
					"PRISMA-S 第 1 項（資料庫）", `「${title(r)}」的檢索紀錄只有 ${dbs.length} 個資料庫`);
			}
			else {
				add(id, "檢索", `「${title(r)}」查了哪些資料庫？為什麼選這些？`, "PRISMA-S 第 1 項（資料庫）", `「${title(r)}」還沒有記下查了哪些資料庫`);
			}
		}
		let limits = uniq(reviews.flatMap(r => list(r.limits).map(l => l && l.limits)));
		let yearDecisions = uniq(decisions.filter(d => d && d.category === "年份限制").map(d => d.decision));
		if (limits.length || yearDecisions.length) {
			let what = limits.length ? limits : yearDecisions;
			add("limits", "檢索", `為什麼限定 ${what.join("、")}？這個限制會不會漏掉重要的研究？`, "PRISMA-S 第 9 項（限制條件與理由）",
				limits.length ? `檢索日誌記了限制條件：${limits.join("、")}` : `決策紀錄有年份限制：${yearDecisions.join("、")}`);
		}
		if (reviews.length && !decisions.some(d => d && d.category === "語言限制")) {
			add("language", "檢索", "中文和其他非英文的研究怎麼處理？納入或排除的理由是什麼？", "PRISMA-S 第 9 項（限制條件與理由）", "決策紀錄還沒有語言限制的紀錄");
		}
		if (reviews.length) {
			let rounds = reviews.map(r => Number(r.chaseRound)).filter(n => Number.isFinite(n) && n > 0);
			let round = rounds.length ? Math.max(...rounds) : null;
			add("chase", "檢索", round === null ? "除了資料庫，有沒有做引文追蹤（參考文獻與被引用）？" : `引文追蹤做了 ${round} 輪，為什麼停在這裡？`,
				"PRISMA-S 第 5 項（引文追蹤）", round === null ? "還沒有引文追蹤的紀錄" : `引文追蹤筆記記到第 ${round} 輪`);
			add("registries", "檢索", "有沒有查試驗登錄（ClinicalTrials.gov、WHO ICTRP）或灰色文獻？", "PRISMA-S 第 3 項（試驗登錄）", `有 ${reviews.length} 個回顧專案`);
			add("peer-review", "檢索", "檢索式有沒有請館員或其他人審查（例如 PRESS）？", "PRISMA-S 第 14 項（檢索式同儕審查）", `有 ${reviews.length} 個回顧專案`);
		}
		let dup = reviews.find(r => Number(r.duplicates) > 0);
		if (dup) {
			add("dedup", "檢索", `重複的 ${Number(dup.duplicates)} 筆怎麼找出來、怎麼去除的？`, "PRISMA-S 第 16 項（去除重複）",
				`「${title(dup)}」的 PRISMA 有 ${Number(dup.duplicates)} 筆重複`);
		}

		// 評讀
		if (a.total > 0) {
			let names = uniq(list(a.tools));
			add("tool", "評讀", `為什麼用 ${names.length ? names.join("、") : "這個評讀工具"} 評讀？這個工具適合你納入的研究設計嗎？`, "CASP／JBI 評讀工具",
				`${a.total} 篇有評讀表`);
		}
		if (a.verified > 0) {
			let k = Number.isFinite(a.kappa) ? a.kappa : null;
			add("dual", "評讀", a.dual > 0
				? (k === null ? "兩位評讀者不一致時怎麼處理？κ 還算不出來：兩人判讀的一致性要怎麼說明？" : `兩位評讀者不一致時怎麼處理？κ = ${k.toFixed(2)} 代表什麼？`)
				: "評讀是一個人做的嗎？怎麼確保判讀一致？",
			"CASP；Cohen's κ（Landis & Koch, 1977）", a.dual > 0 ? `${a.dual} 篇是雙人評讀` : `${a.verified} 篇評讀已核對，沒有雙人評讀`);
		}

		// 證據確定性
		if (a.verified >= 3) {
			add("weakest", "證據確定性", "把品質最弱的研究拿掉，結論會改變嗎？", "GRADE 偏誤風險（risk of bias）", `${a.verified} 篇評讀已核對`);
		}
		for (let g of grade.filter(x => x.rating === "低" || x.rating === "極低").slice(0, MAX_OUTCOMES)) {
			add(`certainty:${hash(g.outcome)}`, "證據確定性", `「${oneLine(g.outcome)}」的證據確定性是「${g.rating}」：結論怎麼寫才不會說得比證據多？`, "GRADE 證據確定性",
				`GRADE 表：${oneLine(g.outcome)} ${g.rating}`);
		}
		if (reviews.length && !grade.length) {
			add("no-grade", "證據確定性", "每個結果的證據確定性是多少？用什麼方法判斷？", "GRADE 證據確定性", "還沒有 GRADE 表");
		}
		for (let g of grade.filter(x => list(x.downs).length).slice(0, MAX_OUTCOMES)) {
			let downs = list(g.downs);
			add(`downgrade:${hash(g.outcome)}`, "證據確定性", `「${oneLine(g.outcome)}」在${downs.map(d => d.label).join("、")}降級的理由是什麼？`,
				`GRADE ${downs.map(d => d.en).join("／")}`, `GRADE 表：${oneLine(g.outcome)} 在${downs.map(d => d.label).join("、")}降級`);
		}

		// 缺口與適用性
		if (a.total > 0) {
			add("applicability", "缺口與適用性", "國外的研究結果能套用到臺灣的病人嗎？哪些條件不同？", "CASP RCT 第 10 題（結果能否應用於本地族群）", `${a.total} 篇有評讀表`);
		}
		if (Number(f.gapCards) > 0 || f.picoCard) {
			add("gap", "缺口與適用性", "你的研究缺口為什麼重要？怎麼確定不是還沒找到？", "缺口論證卡；Sandberg & Alvesson (2011)",
				Number(f.gapCards) > 0 ? `有 ${Number(f.gapCards)} 張缺口論證卡` : "有 PICO 問題卡");
		}
		return out.sort((x, y) => GROUPS.indexOf(x.group) - GROUPS.indexOf(y.group));
	}

	// ---------- the note ----------

	function splitFrontmatter(text) {
		let m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
		if (!m) return { frontmatter: null, head: "", body: text };
		return { frontmatter: m[1], head: m[0], body: text.slice(m[0].length) };
	}

	/** The part of the note after the managed region (the whole body when the markers are gone). */
	function userPart(text) {
		let body = splitFrontmatter(String(text || "")).body;
		let start = MARK_START_RE.exec(body);
		let end = MARK_END_RE.exec(body);
		return start && end && end.index > start.index ? body.slice(end.index + end[0].length) : body;
	}

	/**
	 * The stubs in the user's part: Map<id, { heading, answered }>. A stub is a `### ` heading whose next non-blank line
	 * is `%% dq:<id> %%`; answered when the lines up to the next heading, without that line, comments and the
	 * placeholder, have any text.
	 */
	function parseAnswers(text) {
		let lines = userPart(text).split(/\r?\n/);
		let out = new Map();
		for (let i = 0; i < lines.length; i++) {
			let h = /^###\s+(.*?)\s*$/.exec(lines[i]);
			if (!h) continue;
			let j = i + 1;
			while (j < lines.length && !lines[j].trim()) j++;
			let m = j < lines.length ? /^%% dq:(\S+) %%\s*$/.exec(lines[j]) : null;
			if (!m || out.has(m[1])) continue;
			let body = [];
			for (let k = j + 1; k < lines.length && !/^#{1,6}\s/.test(lines[k]); k++) body.push(lines[k]);
			let rest = body.join("\n").replace(/<!--[\s\S]*?-->/g, "").replace(/%%[\s\S]*?%%/g, "").split(PLACEHOLDER).join("");
			out.set(m[1], { heading: h[1], answered: /\S/.test(rest) });
		}
		return out;
	}

	/** { answered, total } of these questions in a note. */
	function answeredCount(text, questions) {
		let answers = parseAnswers(text || "");
		let qs = list(questions);
		return { answered: qs.filter(q => (answers.get(q.id) || {}).answered).length, total: qs.length };
	}

	function stub(q) {
		return `### ${oneLine(q.question)}\n%% dq:${q.id} %%\n${PLACEHOLDER}`;
	}

	// A heading link: Obsidian drops these characters from heading anchors
	function headingLink(heading, label) {
		let target = String(heading).replace(/[[\]|#^]/g, " ").replace(/\s+/g, " ").trim();
		let text = oneLine(label).replace(/\|/g, "｜").replace(/\[/g, "(").replace(/\]/g, ")");
		return `[[#${target}|${text}]]`;
	}

	/** The managed region's body: the info line, the count, the questions per group, the ones no longer asked. */
	function regionBody(questions, answers) {
		let parts = [INFO];
		let a = questions.filter(q => (answers.get(q.id) || {}).answered).length;
		parts.push(`已回答 ${a}／${questions.length} 題。`);
		for (let g of GROUPS) {
			let qs = questions.filter(q => q.group === g);
			if (!qs.length) continue;
			parts.push(`### ${g}`);
			parts.push(qs.map((q) => {
				let ans = answers.get(q.id);
				let heading = ans ? ans.heading : oneLine(q.question);
				return `- ${ans && ans.answered ? "✅" : "⬜"} ${headingLink(heading, q.question)} — ${q.source}`;
			}).join("\n"));
		}
		let ids = new Set(questions.map(q => q.id));
		let gone = [...answers].filter(([id]) => !ids.has(id));
		if (gone.length) {
			parts.push("### 目前不適用（你的回答保留著）");
			parts.push(gone.map(([, v]) => `- ${v.answered ? "✅" : "⬜"} ${headingLink(v.heading, v.heading)}`).join("\n"));
		}
		return parts.join("\n\n");
	}

	function setScalar(fm, key, value) {
		let line = `${key}: ${typeof value === "number" ? value : JSON.stringify(String(value))}`;
		let lines = fm ? String(fm).split(/\r?\n/) : [];
		let i = lines.findIndex(l => l.startsWith(`${key}:`));
		if (i >= 0) lines[i] = line;
		else lines.push(line);
		return lines.join("\n");
	}

	/**
	 * The 口試準備 note. existing: null for a new note. Otherwise only the managed region is rebuilt, the frontmatter keys
	 * (updated, questions, answered) set, and stubs appended at the end for questions not asked before; every other byte
	 * stays as it was. meta: { now }
	 */
	function defenseNote(existing, questions, meta = {}) {
		let qs = list(questions);
		let now = meta.now || new Date().toISOString();
		// No file yet, or an empty one: a new note
		if (existing === null || existing === undefined || !String(existing).trim()) {
			let text = `\n# 口試準備\n\n${MARK_START}\n\n${regionBody(qs, new Map())}\n\n${MARK_END}\n\n${ANSWERS_HEADING}\n\n${qs.map(stub).join("\n\n")}\n`;
			let count = answeredCount(text, qs);
			return `---\ntype: "defense-prep"\nupdated: ${JSON.stringify(now)}\nquestions: ${count.total}\nanswered: ${count.answered}\n---\n` + text;
		}
		let { frontmatter, body } = splitFrontmatter(existing);
		let answers = parseAnswers(existing);
		let fresh = qs.filter(q => !answers.has(q.id));
		if (fresh.length) {
			let sep = /\n\n$/.test(body) ? "" : /\n$/.test(body) ? "\n" : body ? "\n\n" : "";
			body = body + sep + fresh.map(stub).join("\n\n") + "\n";
			answers = parseAnswers(body);
		}
		let block = `${MARK_START}\n\n${regionBody(qs, answers)}\n\n${MARK_END}`;
		let start = MARK_START_RE.exec(body);
		let end = MARK_END_RE.exec(body);
		if (start && end && end.index > start.index) {
			body = body.slice(0, start.index) + block + body.slice(end.index + end[0].length);
		}
		else {
			// Markers removed: a fresh region after the first heading
			let h1 = /^# .*$/m.exec(body);
			let at = h1 ? h1.index + h1[0].length : 0;
			body = body.slice(0, at) + "\n\n" + block + "\n" + body.slice(at);
		}
		let count = answeredCount(body, qs);
		let fm = frontmatter === null ? 'type: "defense-prep"' : frontmatter;
		let make = u => `---\n${setScalar(setScalar(setScalar(fm, "updated", u), "questions", count.total), "answered", count.answered)}\n---\n` + (frontmatter === null && !body.startsWith("\n") ? "\n" : "") + body;
		// An unchanged note keeps its date, so it is not rewritten
		let kept = frontmatter === null ? "" : ((/^updated:\s*"?([^"\n]*)"?\s*$/m.exec(frontmatter) || [])[1] || "");
		if (kept && make(kept) === existing) return existing;
		return make(now);
	}

	return {
		GROUPS, PLACEHOLDER, MARK_START, INFO,
		hash, defenseQuestions, parseAnswers, answeredCount, defenseNote,
	};
});
