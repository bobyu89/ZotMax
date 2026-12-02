// 口試問題庫 (content/defense-questions.js): which rule fires on which project fact, the sources, stable ids, and the
// 口試準備 note — stubs appended once, the user's answers never rewritten, questions no longer asked kept under 目前不適用.
const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../content/defense-questions.js");

const BANNED = ["你不懂", "不懂", "錯誤", "答錯", "做錯", "不及格", "不合格", "分數"];

function project(extra = {}) {
	return Object.assign({
		reviews: [{ title: "跌倒回顧", link: "Zotero/30 評讀與綜整/跌倒", databases: ["PubMed", "CINAHL"], duplicates: 12, chaseRound: 2,
			limits: [{ database: "PubMed", limits: "2015 年以後", reason: "指引改版" }] }],
		appraisals: { total: 5, verified: 4, tools: ["CASP 隨機對照試驗評讀表（2024 版）"], dual: 2, kappa: 0.4567 },
		grade: [{ outcome: "跌倒率", rating: "低", downs: [{ label: "偏誤風險", en: "Risk of bias" }, { label: "不精確性", en: "Imprecision" }] }],
		decisions: [],
		gapCards: 1,
		picoCard: false,
	}, extra);
}

test("each rule fires on its fact; an empty project asks nothing; every question has a source and a why", () => {
	assert.deepEqual(D.defenseQuestions({}), []);
	assert.deepEqual(D.defenseQuestions(null), []);
	let qs = D.defenseQuestions(project());
	let byId = Object.fromEntries(qs.map(q => [q.id.split(":")[0], q]));
	assert.deepEqual(qs.map(q => q.id.split(":")[0]), ["databases", "limits", "language", "chase", "registries", "peer-review", "dedup", "tool", "dual",
		"weakest", "certainty", "downgrade", "applicability", "gap"]);
	assert.deepEqual([...new Set(qs.map(q => q.group))], ["檢索", "評讀", "證據確定性", "缺口與適用性"]);
	for (let q of qs) {
		assert.ok(q.source && q.why, q.id);
		assert.ok(q.question.endsWith("？"), q.id);
		for (let w of BANNED) assert.ok(!(q.question + q.why + q.source).includes(w), `${q.id}: ${w}`);
	}
	assert.equal(byId.databases.question, "「跌倒回顧」只查了 PubMed、CINAHL：為什麼是這幾個資料庫？有沒有考慮 CINAHL、Embase 或華藝？");
	assert.equal(byId.databases.source, "PRISMA-S 第 1 項（資料庫）");
	assert.equal(byId.databases.why, "「跌倒回顧」的檢索紀錄只有 2 個資料庫");
	assert.equal(byId.limits.question, "為什麼限定 2015 年以後？這個限制會不會漏掉重要的研究？");
	assert.equal(byId.limits.source, "PRISMA-S 第 9 項（限制條件與理由）");
	assert.equal(byId.chase.question, "引文追蹤做了 2 輪，為什麼停在這裡？");
	assert.equal(byId.dedup.question, "重複的 12 筆怎麼找出來、怎麼去除的？");
	assert.equal(byId.tool.question, "為什麼用 CASP 隨機對照試驗評讀表（2024 版） 評讀？這個工具適合你納入的研究設計嗎？");
	assert.equal(byId.dual.question, "兩位評讀者不一致時怎麼處理？κ = 0.46 代表什麼？");
	assert.equal(byId.dual.source, "CASP；Cohen's κ（Landis & Koch, 1977）");
	assert.equal(byId.certainty.question, "「跌倒率」的證據確定性是「低」：結論怎麼寫才不會說得比證據多？");
	assert.equal(byId.certainty.why, "GRADE 表：跌倒率 低");
	assert.equal(byId.downgrade.question, "「跌倒率」在偏誤風險、不精確性降級的理由是什麼？");
	assert.equal(byId.downgrade.source, "GRADE Risk of bias／Imprecision");
	assert.equal(byId.applicability.source, "CASP RCT 第 10 題（結果能否應用於本地族群）");
	assert.equal(byId.gap.source, "缺口論證卡；Sandberg & Alvesson (2011)");
});

test("the variants: no databases known, three databases, no chase round, κ not computable, one reviewer, a 語言限制 decision, no GRADE", () => {
	let qs = D.defenseQuestions(project({
		reviews: [
			{ title: "A", link: "a", databases: [], duplicates: 0, chaseRound: null, limits: [] },
			{ title: "B", link: "b", databases: ["PubMed", "CINAHL", "Embase"], duplicates: 0, chaseRound: null, limits: [] },
		],
		appraisals: { total: 2, verified: 2, tools: [], dual: 1, kappa: null },
		grade: [],
		decisions: [{ date: "2026-10-01", decision: "只收中英文", category: "語言限制" }, { date: "2026-10-02", decision: "2010 年以後", category: "年份限制" }],
		gapCards: 0, picoCard: false,
	}));
	let ids = qs.map(q => q.id.split(":")[0]);
	assert.equal(ids.filter(i => i === "databases").length, 1, "three databases: no question");
	assert.equal(qs.find(q => q.id.startsWith("databases")).question, "「A」查了哪些資料庫？為什麼選這些？");
	assert.equal(qs.find(q => q.id === "limits").question, "為什麼限定 2010 年以後？這個限制會不會漏掉重要的研究？", "from the decision log");
	assert.ok(!ids.includes("language"), "a 語言限制 decision answers it");
	assert.equal(qs.find(q => q.id === "chase").question, "除了資料庫，有沒有做引文追蹤（參考文獻與被引用）？");
	assert.ok(!ids.includes("dedup") && !ids.includes("weakest") && !ids.includes("gap") && !ids.includes("certainty"));
	assert.ok(ids.includes("no-grade"));
	assert.match(qs.find(q => q.id === "dual").question, /κ 還算不出來/);
	assert.equal(D.defenseQuestions(project({ appraisals: { total: 1, verified: 1, tools: ["x"], dual: 0, kappa: null } })).find(q => q.id === "dual").question,
		"評讀是一個人做的嗎？怎麼確保判讀一致？");
	// The PICO card alone asks about the gap
	assert.ok(D.defenseQuestions(project({ gapCards: 0, picoCard: true })).some(q => q.id === "gap"));
});

test("ids are stable across runs and follow the review or outcome, not the wording", () => {
	let a = D.defenseQuestions(project()).map(q => q.id);
	let b = D.defenseQuestions(project({ reviews: [Object.assign({}, project().reviews[0], { databases: ["PubMed"] })] })).map(q => q.id);
	assert.deepEqual(a, D.defenseQuestions(project()).map(q => q.id));
	assert.equal(a[0], b[0], "the databases question keeps its id when the list changes");
	assert.match(a[0], /^databases:[0-9a-f]{8}$/);
	assert.equal(a.find(x => x.startsWith("certainty")), `certainty:${D.hash("跌倒率")}`);
});

test("defenseNote: a new note has one stub per question; a rerun keeps an answered stub byte-identical and appends only new stubs", () => {
	let qs = D.defenseQuestions(project());
	let note = D.defenseNote(null, qs, { now: "2026-12-01T00:00:00Z" });
	assert.match(note, /^---\ntype: "defense-prep"\nupdated: "2026-12-01T00:00:00Z"\nquestions: 14\nanswered: 0\n---\n\n# 口試準備\n\n%% zotero-bridge:start — 此區塊由 ZotMax 自動產生；更新時只覆寫這個區塊，下面你寫的內容不會被改 %%\n\n> \[!info\] 依你目前的專案狀態/);
	assert.match(note, /已回答 0／14 題。/);
	assert.match(note, /### 檢索\n\n- ⬜ \[\[#「跌倒回顧」只查了 PubMed、CINAHL：為什麼是這幾個資料庫？有沒有考慮 CINAHL、Embase 或華藝？\|「跌倒回顧」只查了/);
	assert.match(note, / — PRISMA-S 第 1 項（資料庫）\n/);
	assert.match(note, /%% zotero-bridge:end %%\n\n## ✍️ 我的回答\n\n### /);
	for (let q of qs) assert.equal(note.split(`%% dq:${q.id} %%`).length, 2, q.id);
	assert.equal(D.parseAnswers(note).size, qs.length);
	assert.deepEqual(D.answeredCount(note, qs), { answered: 0, total: 14 });

	// The user answers one, writes a comment-only stub, and their own notes at the end
	let limits = qs.find(q => q.id === "limits");
	let tool = qs.find(q => q.id === "tool");
	let answered = note
		.replace(`%% dq:limits %%\n${D.PLACEHOLDER}`, "%% dq:limits %%\n2015 年 AGS 指引改版，之前的介入定義不同。")
		.replace(`%% dq:tool %%\n${D.PLACEHOLDER}`, "%% dq:tool %%\n<!-- 之後再寫 -->\n%% 草稿 %%")
		+ "\n## 其他\n\n我的口試筆記。\n";
	assert.deepEqual(D.answeredCount(answered, qs), { answered: 1, total: 14 });
	assert.equal(D.parseAnswers(answered).get("tool").answered, false, "comments and the placeholder do not count");
	assert.equal(D.parseAnswers(answered).get("limits").heading, limits.question);

	// A rerun: more databases, one fewer question type, a new one
	let next = D.defenseQuestions(project({ gapCards: 0, grade: [{ outcome: "住院天數", rating: "極低", downs: [] }] }));
	let again = D.defenseNote(answered, next, { now: "2026-12-02T00:00:00Z" });
	let userPart = t => t.slice(t.indexOf("%% zotero-bridge:end %%"));
	assert.ok(userPart(again).startsWith(userPart(answered)), "every byte after the region kept, new stubs after it");
	let added = userPart(again).slice(userPart(answered).length);
	assert.match(added, /^\n### 「住院天數」的證據確定性是「極低」/);
	assert.equal(added.split("%% dq:").length - 1, 1, "only the new id gets a stub");
	assert.match(again, /updated: "2026-12-02T00:00:00Z"/);
	assert.match(again, /\nanswered: 1\n/);
	assert.match(again, /- ✅ \[\[#為什麼限定 2015 年以後？這個限制會不會漏掉重要的研究？\|/);
	// No longer produced: listed under 目前不適用, its stub kept
	let gone = again.slice(again.indexOf("### 目前不適用（你的回答保留著）"), again.indexOf("%% zotero-bridge:end %%"));
	assert.match(gone, /- ⬜ \[\[#你的研究缺口為什麼重要？怎麼確定不是還沒找到？\|/);
	assert.match(gone, /- ⬜ \[\[#「跌倒率」的證據確定性是「低」/);
	assert.equal(gone.split("\n- ").length - 1, 3, "certainty and downgrade of 跌倒率, and the gap");
	assert.ok(again.includes("%% dq:gap %%"));
	assert.equal(tool.id, "tool");
	// The same questions again: the note is returned unchanged
	assert.equal(D.defenseNote(again, next, { now: "2026-12-03T00:00:00Z" }), again);
	for (let w of BANNED) assert.ok(!again.includes(w), w);
	assert.ok(!again.includes("老師意見："));
});

test("defenseNote: markers removed → a fresh region after the title, the answers kept", () => {
	let qs = D.defenseQuestions(project());
	let note = D.defenseNote(null, qs, { now: "2026-12-01T00:00:00Z" }).replace(`%% dq:dedup %%\n${D.PLACEHOLDER}`, "%% dq:dedup %%\n用 Zotero 合併。");
	let stripped = note.replace(/%% zotero-bridge:start[\s\S]*?%% zotero-bridge:end %%\n\n/, "");
	let again = D.defenseNote(stripped, qs, { now: "2026-12-02T00:00:00Z" });
	assert.equal(again.split("%% zotero-bridge:start").length, 2);
	assert.match(again, /# 口試準備\n\n%% zotero-bridge:start/);
	assert.match(again, /%% dq:dedup %%\n用 Zotero 合併。/);
	assert.equal(D.parseAnswers(again).size, qs.length, "no duplicate stubs");
	assert.match(again, /已回答 1／14 題。/);
});

test("defenseNote: an empty file is a new note with its title and 「✍️ 我的回答」", () => {
	let qs = D.defenseQuestions(project());
	let fresh = D.defenseNote(null, qs, { now: "2026-12-01T00:00:00Z" });
	assert.equal(D.defenseNote("", qs, { now: "2026-12-01T00:00:00Z" }), fresh);
	assert.match(fresh, /\n# 口試準備\n/);
	assert.match(fresh, /\n## ✍️ 我的回答\n/);
});
