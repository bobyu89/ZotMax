// 指導教授會議 (content/advisor.js), the pure parts: the 想問老師 candidate questions (order, caps, unticked, why and
// links, the 「不清楚」 rule), the ⚠️ sentences and their flags, PRISMA warnings, GRADE gaps, the 【決定】 carry-over,
// and the append-only decision log.
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../content/advisor.js");
const core = require("../content/core.js");
const screening = require("../content/screening.js");
const P = require("../content/progress-report.js");

const BANNED = ["你不懂", "不懂", "錯誤", "答錯", "做錯", "不及格", "不合格", "分數", "老師意見：", "已確認"];

function noBanned(text, where) {
	for (let w of BANNED) assert.ok(!String(text).includes(w), `${where}: ${w}`);
}

// A saved appraisal form as candidateFacts() passes it
function appraisal(n, extra = {}) {
	return Object.assign({
		ref: `library/PAPER${n}`, link: `Zotero/10 文獻/p${n}`, label: `Author${n} 202${n}`, tool: "casp-rct", verified: false,
		answers: {}, answersB: {}, dual: false, reviewer: "", reviewerB: "", askAdvisor: [], coachPending: [],
	}, extra);
}

const user = answer => ({ answer, note: "", source: "human" });

test("paperLabel, hash and tagOf", () => {
	assert.equal(A.paperLabel({ authors: ["Smith, John", "Lee, Ann"], year: "2022", title: "X" }), "Smith 2022");
	assert.equal(A.paperLabel({ authors: ["王小明"], year: "2021" }), "王小明 2021");
	assert.equal(A.paperLabel({ authors: [], year: "2021", title: "Effects of a very long title on everything" }), "Effects of a very lo…");
	assert.equal(A.paperLabel({ authors: [], title: "短標題" }), "短標題");
	assert.match(A.hash("a  b"), /^[0-9a-f]{8}$/);
	assert.equal(A.hash("a  b"), A.hash(" a b "), "white space collapsed");
	assert.equal(A.hash("ＡＢ"), A.hash("AB"), "NFKC");
	assert.notEqual(A.hash("a"), A.hash("b"));
	assert.equal(A.tagOf("【決定】只收 2015 年後"), "決定");
	assert.equal(A.tagOf("2. [ ] 【決定】只收 2015 年後"), "決定");
	assert.equal(A.tagOf("- [x] 【卡關】樣本數"), "卡關");
	assert.equal(A.tagOf("樣本數【決定】"), "");
	assert.equal(A.tagOf(""), "");
});

test("candidateQuestions: order flag → coach → dual → unclear → grade → prisma; caps per kind and 6 in all; nothing ticked", () => {
	let papers = [1, 2, 3, 4].map(n => appraisal(n, {
		askAdvisor: ["3", "5"],
		answers: { 3: user("不清楚"), 5: user("是"), 2: user("不清楚") },
		coachPending: [{ id: "5", user: "是", ai: "否" }],
		dual: true, answersB: { 7: user("否") }, reviewer: "我", reviewerB: "指導教授",
	}));
	for (let p of papers) p.answers[7] = user("是");
	let facts = {
		appraisals: papers,
		quoteFlags: [{ ref: "library/PAPER1", link: "Zotero/10 文獻/p1", label: "Author1 2021", text: "Falls dropped by half.", hash: A.hash("Falls dropped by half."), at: "2026-10-01T00:00:00Z" }],
		prisma: [{ link: "Zotero/Reviews/跌倒", title: "跌倒：篩選與 PRISMA 2020", warnings: [{ message: "全文納入但沒有評讀", count: 3 }, { message: "排除原因沒寫", count: 0 }, { message: "第三項", count: 1 }] }],
		grade: [{ key: "library/collections/C1", collection: "跌倒", link: "Zotero/Reviews/跌倒 GRADE 證據摘要", outcome: "跌倒率", outcomeId: "o1", domainId: "imprecision", domainLabel: "不精確性", level: 1 }],
		todos: [{ ref: "library/PAPER9", link: "x", title: "Wang 2020", notFound: 2, noFullText: 1 }],
	};
	let r = A.candidateQuestions(facts);
	assert.equal(r.candidates.length, 6);
	assert.deepEqual(r.candidates.map(c => c.kind), ["flag", "flag", "flag", "coach", "coach", "dual"]);
	// flag 3 (of 1 quote + 8 items) + coach 2 (of 4) + dual 2 (of 4) + unclear 2 (two items in 4 papers) + grade 1 + prisma 1 = 11 fit the caps
	let all = 1 + 8 + 4 + 4 + 2 + 1 + 1;
	assert.equal(r.more, all - 6);
	for (let c of r.candidates) {
		assert.ok(c.why, c.id);
		assert.ok(c.links.length >= 1 && c.links.every(l => l.target && l.label), c.id);
		assert.ok(!("checked" in c) && !("picked" in c), "nothing comes back ticked");
		noBanned(c.text + c.why, c.id);
	}
	// The ⚠️ sentence first (it has a date), then the items in the appraisals' order
	assert.equal(r.candidates[0].id, `quote:library/PAPER1:${A.hash("Falls dropped by half.")}`);
	assert.equal(r.candidates[0].text, "《Author1 2021》AI 筆記引用的這句在全文裡沒找到：「Falls dropped by half.」。原文有沒有這個意思？可以引用嗎？");
	assert.equal(r.candidates[0].why, "你在 ZotMax 面板標了「想問老師」");
	assert.equal(r.candidates[1].text, "《Author1 2021》第 3 題「所有進入研究的受試者在研究結束時是否都有交代？」：原文的寫法要怎麼判讀？（我的答案：不清楚）");
	assert.equal(r.candidates[1].why, "你在評讀表標了「想問老師」");
	assert.equal(r.candidates[3].text, "《Author1 2021》第 5 題「研究開始時各組是否相似？」：我判「是」，評讀陪練的 AI 對照判「否」。原文的寫法夠不夠判「是」？");
	assert.equal(r.candidates[3].why, "評讀陪練：和 AI 不同，還沒決定");
	assert.equal(r.candidates[5].text, "《Author1 2021》第 7 題「介入成效是否完整報告？」：評讀者 A（我）判「是」、B（指導教授）判「否」。以哪個判讀為準？");
	assert.equal(r.candidates[5].why, "雙人評讀 A、B 不一致");
	// The to-dos never become candidates
	assert.deepEqual(r.todos.map(t => t.title), ["Wang 2020"]);
	assert.ok(!r.candidates.some(c => c.text.includes("Wang 2020")));

	// A bigger max shows the later kinds, each capped
	let wide = A.candidateQuestions(facts, { max: 50 });
	let kinds = wide.candidates.map(c => c.kind);
	assert.deepEqual(Object.fromEntries(A.CAPS && Object.keys(A.CAPS).map(k => [k, kinds.filter(x => x === k).length])),
		{ flag: 3, coach: 2, dual: 2, unclear: 2, grade: 1, prisma: 1 });
	let grade = wide.candidates.find(c => c.kind === "grade");
	assert.equal(grade.text, "GRADE「跌倒率」的不精確性降了一級，還沒寫理由：降級的依據要怎麼寫？");
	assert.deepEqual(grade.links, [{ target: "Zotero/Reviews/跌倒 GRADE 證據摘要", label: "跌倒 GRADE" }]);
	let prisma = wide.candidates.find(c => c.kind === "prisma");
	assert.equal(prisma.text, "「跌倒：篩選與 PRISMA 2020」的 PRISMA 一致性檢查有 3 項提醒（全文納入但沒有評讀；排除原因沒寫）：這些要怎麼處理？");
	assert.equal(prisma.why, "PRISMA 一致性檢查的提醒");
	for (let c of wide.candidates) noBanned(c.text + c.why, c.id);
});

test("candidateQuestions: one 「不清楚」 is never listed; two are merged naming both papers; unclearMin raises the bar; AI prefill not counted", () => {
	let one = A.candidateQuestions({ appraisals: [appraisal(1, { answers: { 2: user("不清楚") } }), appraisal(2, { answers: { 2: user("是") } })] });
	assert.deepEqual(one.candidates, []);
	assert.equal(one.more, 0);

	let two = A.candidateQuestions({ appraisals: [appraisal(1, { answers: { 2: user("不清楚") } }), appraisal(2, { answers: { 2: user("不清楚") } })] });
	assert.equal(two.candidates.length, 1);
	let c = two.candidates[0];
	assert.equal(c.kind, "unclear");
	assert.equal(c.id, "unclear:casp-rct:2");
	assert.equal(c.text, "CASP 隨機對照試驗評讀表（2024 版） 第 2 題「受試者是否被隨機分派到各介入組？」在 2 篇都判「不清楚」：原文沒寫清楚時，這題的判讀標準要怎麼定？");
	assert.equal(c.why, "同一題在 2 篇判「不清楚」（「不清楚」常常是正確答案；重複出現才列出）");
	assert.deepEqual(c.links.map(l => l.label), ["Author1 2021", "Author2 2022"]);

	assert.deepEqual(A.candidateQuestions({ appraisals: [appraisal(1, { answers: { 2: user("不清楚") } }), appraisal(2, { answers: { 2: user("不清楚") } })] }, { unclearMin: 3 }).candidates, []);
	// An AI prefill (source ai, form not verified) is not the user's answer; once verified it is
	let ai = { answer: "不清楚", note: "", source: "ai" };
	assert.deepEqual(A.candidateQuestions({ appraisals: [appraisal(1, { answers: { 2: ai } }), appraisal(2, { answers: { 2: user("不清楚") } })] }).candidates, []);
	assert.equal(A.candidateQuestions({ appraisals: [appraisal(1, { answers: { 2: ai }, verified: true }), appraisal(2, { answers: { 2: user("不清楚") } })] }).candidates.length, 1);
	// Open items (the results) and unknown tools are left out
	assert.deepEqual(A.candidateQuestions({ appraisals: [appraisal(1, { tool: "nope", askAdvisor: ["1"] })] }).candidates, []);
});

test("candidateQuestions: decided coach items are not passed; an unanswered flagged item; grade without a link is dropped; duplicates once", () => {
	let r = A.candidateQuestions({
		appraisals: [appraisal(1, { askAdvisor: ["4a", "4a"], answers: { "4a": { answer: "", note: "原文只寫雙盲" } } })],
		grade: [{ key: "k", collection: "", link: "", outcome: "x", outcomeId: "o1", domainId: "rob", domainLabel: "偏誤風險", level: 2 }],
	});
	assert.equal(r.candidates.length, 1);
	assert.equal(r.candidates[0].text, "《Author1 2021》第 4a 題「受試者是否不知道自己接受的介入（設盲）？」：原文的寫法要怎麼判讀？（我的答案：還沒作答；我的備註：原文只寫雙盲）");
	let g = A.candidateQuestions({ grade: [{ key: "k", collection: "", link: "Zotero/首頁", outcome: "x", outcomeId: "o1", domainId: "rob", domainLabel: "偏誤風險", level: 2 }] });
	assert.match(g.candidates[0].text, /偏誤風險降了兩級/);
});

test("unverifiedLines on a verify-marked note; toggleQuoteFlag dedupes, caps at 100 and cuts the text", () => {
	let md = [
		"## 可引用的句子",
		"- \"Falls decreased by 30%\" (p. 5) — 主要結果 ✅",
		"- \"Nurses led every session\" (p. 3) — 介入 ⚠️ 未在全文中找到",
		"- \"Adherence was high\" (p. 7) ⚠️ 無全文可查證",
		"",
		"## 研究限制",
		"- \"Not a quote\" ⚠️ 未在全文中找到",
	].join("\n");
	let lines = A.unverifiedLines(md);
	assert.deepEqual(lines.map(l => [l.text, l.mark]), [["Nurses led every session", "notFound"], ["Adherence was high", "noFullText"]]);
	assert.equal(lines[0].hash, A.hash("Nurses led every session"));
	assert.deepEqual(A.unverifiedLines("## 可引用的句子\n- \"x\" ✅"), []);
	assert.deepEqual(A.unverifiedLines(""), []);

	let flag = { ref: "library/A", hash: "1a2b3c4d", text: "x".repeat(300), at: "2026-10-01" };
	let list = A.toggleQuoteFlag([], flag, true);
	assert.equal(list.length, 1);
	assert.equal([...list[0].text].length, 161, "160 characters and an ellipsis");
	assert.equal(A.toggleQuoteFlag(list, flag, true).length, 1, "one per ref and hash");
	assert.deepEqual(A.toggleQuoteFlag(list, flag, false), []);
	let many = [];
	for (let i = 0; i < 120; i++) many = A.toggleQuoteFlag(many, { ref: "library/A", hash: i.toString(16).padStart(8, "0"), text: `t${i}`, at: "" }, true);
	assert.equal(many.length, 100);
	assert.equal(many[0].text, "t20", "the oldest dropped");
	assert.deepEqual(A.parseQuoteFlags("not json"), []);
	assert.deepEqual(A.parseQuoteFlags('[{"ref":"library/A","hash":"zz"},{"ref":"library/A","hash":"0000000a","text":"ok"}]').map(f => f.hash), ["0000000a"]);
});

test("prismaWarnings: classic and 看板 review notes; ℹ️ lines ignored; never throws", () => {
	let issues = [
		{ level: "warn", message: "全文納入但沒有評讀", records: [{ title: "A", uri: "zotero://a" }, { title: "B" }, { title: "C" }] },
		{ level: "info", message: "有 2 筆沒有標示來源", records: [{ title: "D" }, { title: "E" }] },
		{ level: "warn", message: "排除原因沒寫", records: [] },
	];
	let classic = ["%% zotero-bridge:start — x %%", "> [!info] y", "## PRISMA 2020 計數", "| a |", "## 一致性檢查", "", screening.issuesMarkdown(issues), "", "## 證據表（納入研究 0 篇）", "- ⚠️ not this", "%% zotero-bridge:end %%"].join("\n");
	assert.deepEqual(A.prismaWarnings(classic), [{ message: "全文納入但沒有評讀", count: 3 }, { message: "排除原因沒寫", count: 0 }]);
	let board = ["%% zotero-bridge:start — x %%",
		core.boardBlock("篩選進度", [core.chartCard("篩選進度", ["標題摘要 ▰▰ 100%", "⚠️ 有 2 項要檢查"]), core.plainCard("zm-next|wide", "一致性檢查（3）", screening.issuesMarkdown(issues))]),
		"", "## PRISMA 2020 流程圖", "%% zotero-bridge:end %%"].join("\n");
	assert.deepEqual(A.prismaWarnings(board), [{ message: "全文納入但沒有評讀", count: 3 }, { message: "排除原因沒寫", count: 0 }]);
	assert.deepEqual(A.prismaWarnings("## 一致性檢查\n\n- ✅ 計數一致，沒有發現問題。"), []);
	assert.deepEqual(A.prismaWarnings(null), []);
	assert.deepEqual(A.prismaWarnings({ toString: () => { throw new Error("x"); } }), []);
});

test("gradeGaps: a domain rated down without a reason, per table", () => {
	let tables = {
		"library/collections/C1": { outcomes: [
			{ id: "o1", name: "跌倒率", domains: { imprecision: { level: 1, reason: "" }, rob: { level: 1, reason: "未盲化" } } },
			{ id: "o2", name: "", domains: { rob: { level: 2 } } },
		] },
	};
	assert.deepEqual(A.gradeGaps(tables, { "library/collections/C1": { collection: "跌倒", link: "Zotero/Reviews/跌倒 GRADE 證據摘要" } }), [
		{ key: "library/collections/C1", collection: "跌倒", link: "Zotero/Reviews/跌倒 GRADE 證據摘要", outcome: "跌倒率", outcomeId: "o1", domainId: "imprecision", domainLabel: "不精確性", level: 1 },
	]);
	assert.deepEqual(A.gradeGaps(null), []);
});

function report(questions, date = "2026-10-01") {
	return `---\ntype: "advisor-progress-report"\ndate: "${date}"\n---\n\n# 進度報告 ${date}\n\n%% zotero-bridge:start — x %%\n\n## 問題與下次目標\n\n### 上次目標回顧\n\n這是第一份報告。\n\n### 本次想討論的問題\n\n${questions}\n\n### 下次目標\n\n- [ ] 寫第二章\n\n%% zotero-bridge:end %%\n\n## ✍️ 我的筆記\n\n`;
}

test("decisionCarry: unticked 【決定】 carried with links, ticked → decided, already logged → skipped, untagged and old reports → nothing", () => {
	let prev = report([
		"1. 樣本數怎麼估？",
		"2. [ ] 【決定】只收 2015 年以後的研究？（[[Zotero/Reviews/跌倒|跌倒]]）",
		"3. [x] 【決定】排除失智症病人？（[[Zotero/10 文獻/p1|Smith 2022]]、[[Zotero/10 文獻/p2|Lee 2021]]）",
		"4. [x] 【決定】已經記過的事",
		"5. 【卡關】收案太慢",
		"6. [x] 【卡關】已排除的問題",
		"7. [ ] 【卡關】CINAHL 帳號打不開",
	].join("\n"));
	let logged = `### 2026-10-01｜已經記過的事\n- 決定：已經記過的事\n%% q:${A.hash("【決定】已經記過的事")} %%\n`;
	let r = A.decisionCarry(prev, "", logged);
	assert.deepEqual(r.carry, ["【決定】只收 2015 年以後的研究？（[[Zotero/Reviews/跌倒|跌倒]]）", "【卡關】CINAHL 帳號打不開"], "the 【卡關】 without a checkbox is from 1.3.1 or earlier");
	assert.deepEqual(r.decided, [{
		text: "排除失智症病人？", links: [{ target: "Zotero/10 文獻/p1", label: "Smith 2022" }, { target: "Zotero/10 文獻/p2", label: "Lee 2021" }],
		qhash: A.hash("【決定】排除失智症病人？（[[Zotero/10 文獻/p1|Smith 2022]]、[[Zotero/10 文獻/p2|Lee 2021]]）"), date: "2026-10-01",
	}]);
	// A same-day rebuild: today's list stands, a line the user deleted as solved doesn't come back
	let current = report("1. [ ] 【決定】只收 2015 年以後的研究？（[[Zotero/Reviews/跌倒|跌倒]]）", "2026-10-15");
	assert.deepEqual(A.decisionCarry(prev, current, "").carry, []);
	assert.deepEqual(A.decisionCarry(prev, report("（未填寫）", "2026-10-15"), "").carry, []);
	// … unless today's report was made without the questions
	assert.equal(A.decisionCarry(prev, "---\ndate: 2026-10-15\n---\n## 本期閱讀\n", "").carry.length, 2);
	// Old numbered reports and reports without tags: nothing
	assert.deepEqual(A.decisionCarry(report("1. 樣本數怎麼估？\n2. 收案場域？"), "", ""), { carry: [], decided: [] });
	assert.deepEqual(A.decisionCarry("", "", ""), { carry: [], decided: [] });
});

test("parseDecisions: ZotMax blocks, a hand-written minimal block, half-width colons, YYYY/MM/DD; the managed region is skipped", () => {
	let text = A.appendDecision(null, [
		{ date: "2026-10-03", decision: "只納入 2015 年以後的研究", reason: "指引在 2015 年改版", by: "指導教授", category: "年份限制",
			source: { target: "Zotero/40 寫作/進度報告/2026-10-03", label: "進度報告 2026-10-03" }, qhash: "1a2b3c4d" },
	], { now: "2026-10-04T00:00:00Z" })
		+ "\n### 2026/11/02 加入華藝\n- 理由: 中文研究也要\n- 誰提出:我\n\n### 2026-11-05｜手寫\n";
	let entries = A.parseDecisions(text);
	assert.deepEqual(entries, [
		{ date: "2026-10-03", decision: "只納入 2015 年以後的研究", reason: "指引在 2015 年改版", by: "指導教授", category: "年份限制",
			source: { target: "Zotero/40 寫作/進度報告/2026-10-03", label: "進度報告 2026-10-03" }, qhash: "1a2b3c4d" },
		{ date: "2026-11-02", decision: "加入華藝", reason: "中文研究也要", by: "我", category: "其他", source: null, qhash: "" },
		{ date: "2026-11-05", decision: "手寫", reason: "", by: "", category: "其他", source: null, qhash: "" },
	]);
	assert.equal(A.decisionBlock(entries[0]), [
		"### 2026-10-03｜只納入 2015 年以後的研究",
		"- 決定：只納入 2015 年以後的研究",
		"- 理由：指引在 2015 年改版",
		"- 誰提出：指導教授",
		"- 類別：年份限制",
		"- 出處：[[Zotero/40 寫作/進度報告/2026-10-03|進度報告 2026-10-03]]",
		"%% q:1a2b3c4d %%",
	].join("\n"));
	assert.equal(A.decisionBlock({ date: "2026-10-03", decision: "x".repeat(50) }).split("\n")[0], `### 2026-10-03｜${"x".repeat(40)}…`);
	assert.match(A.decisionBlock({ date: "2026-10-03", decision: "x" }), /- 理由：（沒寫）\n- 誰提出：我\n- 類別：其他$/);
});

test("appendDecision: creates the note; appends at the end; every byte outside the managed region kept in order; duplicate qhash skipped", () => {
	let first = A.appendDecision(null, [{ date: "2026-10-03", decision: "只納入 2015 年以後的研究", reason: "指引改版", by: "指導教授", category: "年份限制", qhash: "1a2b3c4d" }], { now: "2026-10-04T00:00:00Z" });
	assert.match(first, /^---\ntype: "advisor-decisions"\nupdated: "2026-10-04T00:00:00Z"\n---\n\n# 決策紀錄\n\n%% zotero-bridge:start — 此區塊由 ZotMax 自動產生；更新時只覆寫這個區塊，下面你寫的內容不會被改 %%\n\n> \[!info\] 決策紀錄只增不改/);
	assert.match(first, /## 方法章可以用\n\n### 年份限制\n\n- 2026-10-03：只納入 2015 年以後的研究（理由：指引改版；指導教授提出）\n\n共 1 筆紀錄。\n\n%% zotero-bridge:end %%\n\n## 紀錄\n\n### 2026-10-03｜只納入/);
	assert.ok(first.endsWith("%% q:1a2b3c4d %%\n"));

	// The user edits their part (and even an entry ZotMax wrote); the next append keeps every byte of it
	let edited = first.replace("- 理由：指引改版", "- 理由：指引改版（我補充：2015 年 AGS 指引）") + "\n我的想法：之後再問一次。";
	let second = A.appendDecision(edited, [
		{ date: "2026-10-17", decision: "排除失智症病人", by: "共同決定", category: "納入與排除", qhash: "5e6f7a8b" },
		{ date: "2026-10-17", decision: "重複", qhash: "1a2b3c4d" },
	], { now: "2026-10-18T00:00:00Z" });
	let outside = t => {
		let body = core.splitFrontmatter(t).body;
		let s = body.indexOf("%% zotero-bridge:start");
		let e = body.indexOf("%% zotero-bridge:end %%") + "%% zotero-bridge:end %%".length;
		return [body.slice(0, s), body.slice(e)];
	};
	let [before, after] = outside(edited);
	let [before2, after2] = outside(second);
	assert.equal(before2, before);
	assert.ok(after2.startsWith(after), "everything after the region kept, the new block after it");
	assert.equal(after2.slice(after.length), "\n\n### 2026-10-17｜排除失智症病人\n- 決定：排除失智症病人\n- 理由：（沒寫）\n- 誰提出：共同決定\n- 類別：納入與排除\n%% q:5e6f7a8b %%\n");
	assert.doesNotMatch(second, /### 2026-10-17｜重複/, "a qhash already logged is skipped");
	assert.match(second, /updated: "2026-10-18T00:00:00Z"/);
	assert.match(second, /### 納入與排除\n\n- 2026-10-17：排除失智症病人（共同決定）/);
	assert.match(second, /共 2 筆紀錄。/);
	// Nothing new: the file is returned as it was
	assert.equal(A.appendDecision(second, [{ date: "2026-10-17", decision: "重複", qhash: "1a2b3c4d" }], { now: "2026-12-01T00:00:00Z" }), second);

	// Markers removed by the user: a fresh region after the title, entries kept
	let noMarkers = second.replace(/%% zotero-bridge:start[\s\S]*?%% zotero-bridge:end %%\n\n/, "");
	let third = A.appendDecision(noMarkers, [{ date: "2026-11-01", decision: "加查 CINAHL", category: "資料庫與檢索" }], { now: "2026-11-02T00:00:00Z" });
	assert.equal(third.split("%% zotero-bridge:start").length, 2);
	assert.match(third, /# 決策紀錄\n\n%% zotero-bridge:start/);
	assert.equal(A.parseDecisions(third).length, 3);
	assert.match(third, /共 3 筆紀錄。/);
	noBanned(third.replace(/指導教授/g, ""), "decision log");
});

test("decisionSummary: groups in category order, the user's words, 「共 n 筆」; empty → 還沒有紀錄", () => {
	let s = A.decisionSummary([
		{ date: "2026-11-01", decision: "加查 CINAHL", reason: "", by: "我", category: "資料庫與檢索" },
		{ date: "2026-10-01", decision: "只收英文和中文", reason: "能讀的語言", by: "指導教授", category: "語言限制" },
		{ date: "2026-10-02", decision: "自己的分類", reason: "x", by: "", category: "我的類別" },
	]);
	assert.deepEqual([...s.matchAll(/^### (.+)$/gm)].map(m => m[1]), ["語言限制", "資料庫與檢索", "我的類別"]);
	assert.match(s, /- 2026-11-01：加查 CINAHL（我提出）/);
	assert.match(s, /- 2026-10-02：自己的分類（理由：x）/);
	assert.match(s, /共 3 筆紀錄。$/);
	assert.match(A.decisionSummary([]), /還沒有紀錄。$/);
	assert.deepEqual(A.DECISION_CATEGORIES, ["年份限制", "語言限制", "納入與排除", "資料庫與檢索", "計畫偏離", "其他"]);
	assert.deepEqual(A.DECISION_BY, ["我", "指導教授", "共同決定", "口試委員"]);
});

test("todoLine and todoGoal; the progress report's helpers it relies on", () => {
	let t = { title: "Smith 2022", notFound: 3, noFullText: 1 };
	assert.equal(A.todoLine(t), "《Smith 2022》3 句沒查到、1 句沒有全文可查");
	assert.equal(A.todoGoal(t), "回原文核對《Smith 2022》AI 筆記裡 4 句沒查到的句子");
	assert.equal(A.todoLine({ title: "X", notFound: 0, noFullText: 2 }), "《X》2 句沒有全文可查");
	assert.equal(typeof P.parseChecklist, "function");
	assert.deepEqual(A.splitQuestion("【決定】排除失智症？（[[a/b|B]]、[[c]]）"), { text: "排除失智症？", links: [{ target: "a/b", label: "B" }, { target: "c", label: "c" }] });
});

test("appendDecision: an empty file (or only white space) is a new note, not a region without a title", () => {
	let entry = { date: "2026-10-03", decision: "只收 RCT", category: "其他" };
	let fresh = A.appendDecision(null, [entry], { now: "2026-10-03T00:00:00Z" });
	assert.equal(A.appendDecision("", [entry], { now: "2026-10-03T00:00:00Z" }), fresh);
	assert.equal(A.appendDecision("\n\n", [entry], { now: "2026-10-03T00:00:00Z" }), fresh);
});
