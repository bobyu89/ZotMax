// 研究專案頁 (content/project.js), the pure model and the read-only gather: the six stages against stages.js and the
// command catalog, every state of every stage from fixture facts, `current` (never stage 3, never a switched-off or
// unreadable stage), next steps that never name a switched-off command, the fact lines word for word, the vault
// block (看板 and classic) and its plain text; then gather() over a mocked Zotero with the real modules: the facts,
// no pref or file written, a throwing or missing module leaving only its stage 「讀不到」, collectionForPath, blockFor.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../content/project.js");
const S = require("../content/stages.js");
const C = require("../content/commands.js");
const core = require("../content/core.js");

const NOW = "2026-12-03T09:00:00.000Z";
const ALL_ON = () => true;

/** Facts of a project in the middle of screening (gather()'s shape). */
function facts(over = {}) {
	let base = {
		name: "跌倒", path: "碩論/跌倒", now: NOW,
		question: { card: true, question: true, pico: true, terms: 6 },
		search: { formal: 1, exploratory: 2, databases: ["PubMed", "CINAHL"], link: "Zotero/Reviews/檢索日誌/跌倒", chase: null, validation: false, validationLink: "", dedupe: 0 },
		inbox: { bot: true, pending: 3, high: 1, at: "2026-12-02T01:00:00Z", link: "Zotero/50 新文獻/跌倒 搜尋機器人" },
		screen: { total: 5, decided: 3, waitingTA: [11, 12], waitingFT: [], included: 1, excluded: 2, retracted: 0, dedupeChecked: false, prismaLink: "" },
		read: { total: 1, aiMissing: [], read: 0, status: 0, appraised: 0, verified: 0, unread: [13], unappraised: [13], unverified: [], grade: 0, gradeLink: "" },
		write: { report: null, gapCards: 0, subcollections: 0, outlinePref: true, synthesis: [], topicLink: "" },
	};
	for (let [k, v] of Object.entries(over)) base[k] = v && typeof v === "object" && !Array.isArray(v) && base[k] ? Object.assign({}, base[k], v) : v;
	return base;
}

function stage(m, id) {
	return m.stages.find(s => s.id === id);
}

/** isOn with these feature ids and command ids switched off. */
function offs(...list) {
	let off = new Set(list);
	return id => !off.has(id);
}

test("STAGES and captions: the six stages of stages.js with commands.GROUPS' captions; the state labels", () => {
	assert.deepEqual(P.STAGES, S.STAGES);
	assert.deepEqual(P.STAGES.map((id, k) => `${k + 1} ${P.CAPTIONS[id]}`), C.GROUPS.map(g => g.label));
	assert.deepEqual(C.GROUPS.map(g => g.id), P.STAGES);
	assert.deepEqual(P.STATE_LABELS, { todo: "還沒開始", doing: "進行中", done: "完成", ongoing: "持續中", off: "已關閉" });
	let m = P.model(facts(), { isOn: ALL_ON });
	assert.deepEqual(m.stages.map(s => [s.id, s.n, s.label]), [
		["question", 1, "1 研究問題"], ["search", 2, "2 檢索"], ["inbox", 3, "3 每日新文獻"], ["screen", 4, "4 篩選"], ["read", 5, "5 閱讀與評讀"], ["write", 6, "6 寫作"],
	]);
	assert.equal(m.name, "跌倒");
	assert.equal(m.inbox, stage(m, "inbox"));
	// Every command a next step or a link names is in the catalog, every switch a stage names is a feature
	let ids = new Set(C.COMMANDS.map(c => c.id));
	for (let s of m.stages) {
		if (s.next && s.next.command) assert.ok(ids.has(s.next.command), s.next.command);
		for (let l of s.links.filter(l => l.kind === "command")) assert.ok(ids.has(l.target), l.target);
	}
	const F = require("../content/features.js");
	for (let list of Object.values(P.SWITCHES)) for (let id of list) assert.ok(F.FEATURES.some(f => f.id === id), id);
});

test("model(null) is null and its block empty; markdownBlock and plainText of null are \"\"", () => {
	assert.equal(P.model(null), null);
	assert.equal(P.markdownBlock(P.model(null), { layout: "board" }), "");
	assert.equal(P.markdownBlock(null, { layout: "classic" }), "");
	assert.equal(P.plainText(null), "");
	assert.equal(P.currentStage(null), null);
});

test("1 研究問題: no card → todo (研究主題精靈, else the PICO card); no question sentence → doing; question + P/I/O → done", () => {
	let q = over => stage(P.model(facts({ question: over }), { isOn: ALL_ON }), "question");
	let todo = q({ card: false, question: false, pico: false, terms: 0 });
	assert.deepEqual([todo.state, todo.lines, todo.next], ["todo", ["還沒有 PICO 問題卡"], { command: "topic-wizard", label: "用研究主題精靈開始" }]);
	let noWizard = stage(P.model(facts({ question: { card: false, question: false, pico: false, terms: 0 } }), { isOn: offs("topic-wizard") }), "question");
	assert.deepEqual(noWizard.next, { command: "pico-card", label: "寫 PICO 問題卡" });
	let doing = q({ question: false, pico: true, terms: 0 });
	assert.deepEqual([doing.state, doing.lines, doing.next], ["doing", ["PICO 問題卡：還沒寫問題句"], { command: "pico-card", label: "寫下 PICO 問題句" }]);
	assert.equal(q({ question: true, pico: false }).state, "doing", "a question without P, I and O");
	let done = q({});
	assert.deepEqual([done.state, done.lines, done.next], ["done", ["PICO 問題卡：已寫問題句", "檢索詞表：勾選 6 個詞"], null]);
	assert.deepEqual(done.links, [{ label: "PICO 問題卡", kind: "command", target: "pico-card" }]);
	assert.deepEqual(stage(P.model(facts(), { isOn: offs("pico-card") }), "question").links, [], "a switched-off command is not a link");
	let off = stage(P.model(facts(), { isOn: offs("topicWizard", "pico") }), "question");
	assert.deepEqual([off.state, off.lines, off.next, off.links], ["off", ["已關閉：到 設定 → ZotMax → 功能 打開"], null, []]);
});

test("2 檢索: no search → todo; < 2 databases or no formal entry → doing; formal and ≥ 2 databases → done (引文追蹤, then 檢索驗證)", () => {
	let s = (over, isOn = ALL_ON, more = {}) => stage(P.model(facts(Object.assign({ search: over }, more)), { isOn }), "search");
	let todo = s({ formal: 0, exploratory: 0, databases: [], link: "" });
	assert.deepEqual([todo.state, todo.lines, todo.next], ["todo", ["檢索日誌：正式 0 筆、探索 0 筆，查過 0 個資料庫"], { command: "quick-search", label: "查第一個資料庫，記進檢索日誌" }]);
	assert.deepEqual(todo.links, [{ label: "檢索日誌", kind: "command", target: "search-log" }], "no note yet: the command");
	let one = s({ formal: 1, databases: ["PubMed"] });
	assert.deepEqual([one.state, one.lines, one.next], ["doing", ["檢索日誌：正式 1 筆、探索 2 筆，查過 1 個資料庫（PubMed）"], { command: "quick-search", label: "再查一個資料庫（目前 1 個）" }]);
	let exploratory = s({ formal: 0, exploratory: 3, databases: [] });
	assert.deepEqual([exploratory.state, exploratory.next], ["doing", { command: "search-log", label: "在檢索日誌記下一次正式檢索" }]);
	assert.deepEqual(s({ formal: 0, exploratory: 3, databases: [] }, offs("search-log")).next, { command: "quick-search", label: "再查一個資料庫（目前 0 個）" });
	// Done: 引文追蹤 once stage 4 has an included study and there is no chase note; then 檢索驗證
	let done = s({});
	assert.deepEqual([done.state, done.lines], ["done", ["檢索日誌：正式 1 筆、探索 2 筆，查過 2 個資料庫（PubMed、CINAHL）"]]);
	assert.deepEqual(done.next, { command: "chase-included", label: "引文追蹤：從納入的研究往前往後找" });
	assert.deepEqual(done.links, [{ label: "檢索日誌", kind: "note", target: "Zotero/Reviews/檢索日誌/跌倒" }]);
	let chased = s({ chase: { rounds: 2, link: "Zotero/Reviews/跌倒 引文追蹤" } });
	assert.deepEqual(chased.lines, ["檢索日誌：正式 1 筆、探索 2 筆，查過 2 個資料庫（PubMed、CINAHL）", "引文追蹤：2 輪"]);
	assert.deepEqual(chased.next, { command: "search-validation", label: "檢索驗證：用已知的關鍵文獻檢查有沒有漏找" });
	assert.deepEqual(chased.links[1], { label: "引文追蹤清單", kind: "note", target: "Zotero/Reviews/跌倒 引文追蹤" });
	assert.deepEqual(s({}, ALL_ON, { screen: { included: 0, waitingTA: [], decided: 0 } }).next.command, "search-validation", "nothing included: no chase");
	assert.equal(s({ chase: { rounds: 1, link: "" }, validation: true }).next, null);
	assert.equal(s({ chase: { rounds: 1, link: "" } }, offs("searchValidation", "search-validation")).next, null, "validation switched off");
	assert.equal(s({}, offs("searchLinks", "searchLog", "searchValidation", "citationChase")).state, "off");
});

test("3 每日新文獻: no bot → todo; a bot → 持續中 (待看 first, then a stale run); off only with both 主題搜尋機器人 and PubMed 追蹤 off", () => {
	let b = (over, isOn = ALL_ON) => stage(P.model(facts({ inbox: over }), { isOn }), "inbox");
	let none = b({ bot: false, pending: 0, high: 0, at: "", link: "" });
	assert.deepEqual([none.state, none.lines, none.next, none.links], ["todo", ["還沒有每日機器人"], { command: "topic-bot-setup", label: "建立每日 PubMed 機器人" }, []]);
	let waiting = b({});
	assert.deepEqual([waiting.state, waiting.lines, waiting.next], ["ongoing", ["每日機器人：待看 3 篇（⭐⭐⭐ 1），上次 2026-12-02"], { command: "topic-bot-import", label: "勾選待看的 3 篇（⭐⭐⭐ 1）" }]);
	assert.deepEqual(waiting.links, [{ label: "機器人清單", kind: "note", target: "Zotero/50 新文獻/跌倒 搜尋機器人" }]);
	let stale = b({ pending: 0, high: 0, at: "2026-11-28T01:00:00Z" });
	assert.deepEqual(stale.next, { command: "topic-bot-run", label: "機器人 5 天沒跑了：現在跑一次", vaultLabel: "機器人上次跑是 2026-11-28：現在跑一次" });
	assert.equal(b({ pending: 0, at: "2026-12-02T01:00:00Z" }).next, null, "ran yesterday, nothing waiting");
	assert.deepEqual(b({ pending: 0, high: 0, at: "" }).lines, ["每日機器人：待看 0 篇（⭐⭐⭐ 0），還沒跑過"]);
	assert.deepEqual(b({ pending: 0, high: 0, at: "" }).next, { command: "topic-bot-run", label: "讓機器人跑第一次" });
	// PubMed 追蹤 alone keeps the stage; its bot commands are off, so there is no next step
	let watchOnly = b({}, offs("topicBot", "topic-bot-import", "topic-bot-setup", "topic-bot-run"));
	assert.deepEqual([watchOnly.state, watchOnly.next], ["ongoing", null]);
	assert.equal(b({}, offs("topicBot", "pubmedWatch")).state, "off", "zhMeta and autoClassify don't keep it on");
});

test("3 每日新文獻, a stale bot: the vault block says the day it last ran (the same bytes +1 d and +5 d); the window keeps the day count", () => {
	let at = "2026-11-28T01:00:00Z";
	// The day it ran, in this computer's time zone
	let ran = new Date(at);
	let ranDay = `${ran.getFullYear()}-${String(ran.getMonth() + 1).padStart(2, "0")}-${String(ran.getDate()).padStart(2, "0")}`;
	let at3 = new Date(Date.parse(at) + 3 * 86400000);
	let later = days => new Date(at3.getTime() + days * 86400000).toISOString();
	let m = now => P.model(facts({ now, inbox: { pending: 0, high: 0, at } }), { isOn: ALL_ON });
	for (let layout of ["board", "classic"]) {
		let blocks = [0, 1, 5].map(d => P.markdownBlock(m(later(d)), { layout }));
		assert.ok(blocks[0].includes(`➡️ 機器人上次跑是 ${ranDay}：現在跑一次`), layout);
		assert.doesNotMatch(blocks[0], /天沒跑了/, layout);
		assert.equal(blocks[1], blocks[0], `${layout}: +1 d`);
		assert.equal(blocks[2], blocks[0], `${layout}: +5 d`);
	}
	// The window (and its 下一步 button) reads label: still the day count
	assert.equal(stage(m(later(0)), "inbox").next.label, "機器人 3 天沒跑了：現在跑一次");
	assert.equal(stage(m(later(5)), "inbox").next.label, "機器人 8 天沒跑了：現在跑一次");
	// A bot that never ran has no date: one label for both
	let first = stage(P.model(facts({ inbox: { pending: 0, high: 0, at: "" } }), { isOn: ALL_ON }), "inbox");
	assert.deepEqual(first.next, { command: "topic-bot-run", label: "讓機器人跑第一次" });
	assert.match(P.markdownBlock(P.model(facts({ inbox: { pending: 0, high: 0, at: "" } }), { isOn: ALL_ON }), { layout: "classic" }), /➡️ 讓機器人跑第一次/);
});

test("3 每日新文獻 without a notes folder: a bot says its list needs one and 立即搜尋 (which asks for a folder) comes first", () => {
	let b = (over, top = {}, isOn = ALL_ON) => stage(P.model(facts(Object.assign({ inbox: over }, top)), { isOn }), "inbox");
	let bare = b({}, { vault: false });
	assert.equal(P.NO_FOLDER_LINE, "機器人的清單需要筆記資料夾");
	assert.deepEqual(bare.lines, ["每日機器人：待看 3 篇（⭐⭐⭐ 1），上次 2026-12-02", "機器人的清單需要筆記資料夾"]);
	assert.deepEqual(bare.next, { command: "topic-bot-run", label: "選筆記資料夾，讓機器人開始列清單" });
	// 立即搜尋 off: the next rule (待看)
	assert.equal(b({}, { vault: false }, offs("topic-bot-run")).next.command, "topic-bot-import");
	// No bot, or a notes folder (or facts without the vault flag): as before
	assert.deepEqual(b({ bot: false, pending: 0, high: 0, at: "", link: "" }, { vault: false }).lines, ["還沒有每日機器人"]);
	for (let vault of [true, undefined]) assert.deepEqual(b({}, { vault }).next, { command: "topic-bot-import", label: "勾選待看的 3 篇（⭐⭐⭐ 1）" });
	// The vault block never has it: it exists only with a notes folder
	assert.doesNotMatch(P.markdownBlock(P.model(facts(), { isOn: ALL_ON }), { layout: "classic" }), /筆記資料夾/);
});

test("4 篩選: no decision → todo (重複 first with ≥ 20 items); waiting → doing (select them); none waiting and ≥ 1 included → done (PRISMA)", () => {
	let sc = (over, isOn = ALL_ON) => stage(P.model(facts({ screen: over }), { isOn }), "screen");
	let todo = sc({ total: 4, decided: 0, waitingTA: [1, 2, 3, 4], waitingFT: [], included: 0, excluded: 0 });
	assert.deepEqual([todo.state, todo.lines, todo.next], ["todo", ["4 篇：待標題摘要篩選 4、待全文篩選 0、全文納入 0、排除 0"], { command: null, label: "選出待篩的 4 篇", select: [1, 2, 3, 4] }]);
	let many = Array.from({ length: 25 }, (_, k) => k + 1);
	assert.deepEqual(sc({ total: 25, decided: 0, waitingTA: many, included: 0, excluded: 0 }).next, { command: "dedup", label: "先找出可能重複的文獻" });
	assert.equal(sc({ total: 25, decided: 0, waitingTA: many, included: 0, excluded: 0, dedupeChecked: true }).next.label, "選出待篩的 25 篇");
	let doing = sc({ waitingFT: [13], retracted: 1 });
	assert.deepEqual([doing.state, doing.lines, doing.next], ["doing", ["5 篇：待標題摘要篩選 2、待全文篩選 1、全文納入 1、排除 2", "⛔ 已撤稿 1 篇（已納入）"], { command: null, label: "選出待篩的 3 篇", select: [11, 12, 13] }]);
	assert.deepEqual(sc({ waitingFT: [13] }, offs("screening", "dedup")).next, { command: "prisma", label: "產生 PRISMA 流程圖" }, "selecting needs 文獻篩選 on");
	let done = sc({ waitingTA: [], decided: 5, prismaLink: "Zotero/Reviews/跌倒" });
	assert.deepEqual([done.state, done.next, done.links], ["done", { command: "prisma", label: "產生 PRISMA 流程圖" }, [{ label: "PRISMA 流程圖", kind: "note", target: "Zotero/Reviews/跌倒" }]]);
	assert.equal(sc({ waitingTA: [], decided: 5, included: 0, excluded: 5 }).state, "doing", "everything excluded is not done");
	assert.equal(sc({}, offs("screening", "retraction")).state, "off");
});

test("5 閱讀與評讀: nothing started → todo; all read, verified and (GRADE on) a rated outcome → done; else doing: AI notes, unread, not appraised, unverified, GRADE", () => {
	let r = (over, isOn = ALL_ON) => stage(P.model(facts({ read: Object.assign({ unread: [], unappraised: [] }, over) }), { isOn }), "read");
	let todo = r({ total: 3, aiMissing: [1, 2, 3] });
	assert.deepEqual([todo.state, todo.lines], ["todo", ["3 篇要讀：AI 筆記 0/3、已讀 0/3、評讀已核對 0/3", "還沒有 GRADE"]]);
	assert.deepEqual(todo.next, { command: "sync", label: "替 3 篇產生 AI 筆記", select: [1, 2, 3] });
	assert.deepEqual(r({ total: 3, aiMissing: [1, 2, 3], unread: [1, 2, 3], unappraised: [1, 2, 3] }, offs("aiNotes")).next, { command: null, label: "選出還沒讀的 3 篇", select: [1, 2, 3] }, "AI 筆記 off: no sync step");
	// No AI connected: nothing to make the notes with, so the papers to read come first; notes made before still count
	let without = r({ total: 3, aiMissing: [1, 2, 3], read: 1, ai: false, unread: [2, 3] });
	assert.deepEqual([without.lines[0], without.next], ["3 篇要讀：已讀 1/3、評讀已核對 0/3", { command: null, label: "選出還沒讀的 2 篇", select: [2, 3] }]);
	assert.equal(r({ total: 3, aiMissing: [3], ai: false, unread: [] }).lines[0], "3 篇要讀：AI 筆記 2/3、已讀 0/3、評讀已核對 0/3");
	let doing = r({ total: 3, aiMissing: [3], read: 1, status: 2, appraised: 2, verified: 1, unverified: [2], grade: 2 });
	assert.deepEqual([doing.state, doing.lines], ["doing", ["3 篇要讀：AI 筆記 2/3、已讀 1/3、評讀已核對 1/3", "GRADE：2 個結果指標"]]);
	assert.deepEqual(r({ total: 3, aiMissing: [], read: 1, appraised: 2, verified: 1, unverified: [2], grade: 2 }).next, { command: null, label: "選出評讀還沒核對的 1 篇", select: [2] });
	// With AI too: read, then appraise, then check the appraisals; GRADE only then
	let next = (over, isOn) => r(Object.assign({ total: 14 }, over), isOn).next;
	assert.deepEqual(next({ read: 2, unread: [3, 4], unappraised: [1, 2, 3, 4] }), { command: null, label: "選出還沒讀的 2 篇", select: [3, 4] });
	assert.deepEqual(next({ read: 14, appraised: 11, verified: 10, unverified: [9], unappraised: [5, 6, 7] }), { command: null, label: "選出還沒評讀的 3 篇", select: [5, 6, 7] });
	let GRADE = { command: "grade", label: "為主要結果指標評 GRADE 證據確定性" };
	assert.deepEqual(next({ read: 14, appraised: 14, verified: 14 }), GRADE);
	assert.equal(next({ read: 14, appraised: 0, verified: 0 }), null, "no checked appraisal yet: no GRADE");
	assert.equal(next({ read: 13, verified: 14 }), null, "a paper not read: no GRADE");
	assert.deepEqual(next({ read: 14, unappraised: [1, 2] }, offs("appraisalForm")), GRADE, "評讀表 off: reading is enough");
	assert.deepEqual(next({ read: 0, unread: [1, 2], appraised: 14, verified: 14 }, offs("status")), GRADE, "閱讀狀態 off: a paper can't be marked read, so it never blocks");
	assert.deepEqual(next({ read: 14, appraised: 14, verified: 14 }, offs("grade")), null);
	// 閱讀狀態 off, with AI: papers without an appraisal are offered with 先讀, since nothing else says to read them
	assert.deepEqual(next({ read: 0, unread: [1, 2], unappraised: [1, 2] }, offs("status")), { command: null, label: "選出還沒評讀的 2 篇，先讀再評讀", select: [1, 2] });
	// Without AI: 1.5.1's steps (unread, also while 閱讀狀態 is off; unverified; GRADE), never an AI step
	let noAI = (over, isOn) => next(Object.assign({ ai: false, aiMissing: [1, 2, 3] }, over), isOn);
	assert.deepEqual(noAI({ read: 14, unappraised: [1, 2, 3] }), GRADE);
	assert.deepEqual(noAI({ read: 0, unread: [1, 2, 3], unappraised: [1, 2, 3] }, offs("status")), { command: null, label: "選出還沒讀的 3 篇", select: [1, 2, 3] });
	assert.equal(noAI({ read: 0, unread: [1], unverified: [2] }, offs("sync")).label, "選出評讀還沒核對的 1 篇");
	// An outcome nobody rated is not done: said apart, and GRADE stays the next step
	let all = { total: 3, read: 3, status: 3, appraised: 3, verified: 3 };
	let open = r(Object.assign({ grade: 0, gradeUnrated: 1 }, all));
	assert.deepEqual([open.state, open.lines[1], open.next], ["doing", "GRADE：1 個結果指標還沒評", GRADE]);
	open = r(Object.assign({ grade: 2, gradeUnrated: 1 }, all));
	assert.deepEqual([open.state, open.lines[1], open.next], ["doing", "GRADE：評好 2 個結果指標，還有 1 個沒評", GRADE]);
	assert.equal(r(Object.assign({ grade: 3, gradeUnrated: 0 }, all)).state, "done");
	let done = r({ total: 2, read: 2, status: 2, appraised: 2, verified: 2, grade: 1, gradeLink: "Zotero/Reviews/跌倒 GRADE 證據摘要" });
	assert.deepEqual([done.state, done.next], ["done", null]);
	assert.deepEqual(done.links, [{ label: "評讀總表", kind: "command", target: "appraisal-summary" }, { label: "GRADE 證據摘要", kind: "note", target: "Zotero/Reviews/跌倒 GRADE 證據摘要" }]);
	assert.equal(r({ total: 2, read: 2, status: 2, appraised: 2, verified: 2, grade: 0 }).state, "doing", "GRADE on: a rated outcome is needed");
	let noGrade = r({ total: 2, read: 2, status: 2, appraised: 2, verified: 2, grade: 0 }, offs("grade"));
	assert.deepEqual([noGrade.state, noGrade.lines], ["done", ["2 篇要讀：AI 筆記 2/2、已讀 2/2、評讀已核對 2/2"]]);
	assert.equal(r({ total: 2, read: 2, status: 2, appraised: 0, verified: 0, grade: 1 }, offs("appraisalForm")).state, "done", "評讀表 off: reading is enough");
	assert.equal(r({ total: 0 }).state, "todo");
	assert.equal(r({}, offs("sync", "aiNotes", "appraisalForm", "appraisalCoach", "grade", "evidenceNotes")).state, "off");
});

test("6 寫作: nothing → todo; any output → doing, never 完成; a report older than 14 days, the first gap card, then 草稿健檢", () => {
	let w = (over, isOn = ALL_ON) => stage(P.model(facts({ write: over }), { isOn }), "write");
	let todo = w({});
	assert.deepEqual([todo.state, todo.lines, todo.next], ["todo", ["還沒有進度報告", "缺口論證卡 0 張"], { command: "progress-report", label: "寫這兩週的進度報告" }]);
	let doing = w({ report: { date: "2026-11-30", link: "Zotero/進度報告/2026-11-30" }, gapCards: 2, subcollections: 2, synthesis: [91, 92], topicLink: "Zotero/主題/碩論／跌倒" });
	assert.deepEqual([doing.state, doing.lines], ["doing", ["最新進度報告：2026-11-30", "缺口論證卡 2 張", "依島文獻探討大綱：在主題頁", "文獻比較表 2 份"]]);
	assert.deepEqual(doing.next, { command: "draft-check", label: "檢查我的草稿" });
	assert.deepEqual(doing.links, [
		{ label: "主題頁／依島大綱", kind: "note", target: "Zotero/主題/碩論／跌倒" },
		{ label: "最新進度報告", kind: "note", target: "Zotero/進度報告/2026-11-30" },
		{ label: "文獻比較表", kind: "zotero", target: [91, 92] },
	]);
	assert.deepEqual(w({ report: { date: "2026-11-01", link: "x" } }).next.command, "progress-report", "older than 14 days");
	assert.deepEqual(w({ report: { date: "2026-11-30", link: "x" } }).next, { command: "gap-card", label: "寫第一張缺口論證卡" });
	assert.deepEqual(w({ report: { date: "2026-11-30", link: "x" } }, offs("gapCards")).lines, ["最新進度報告：2026-11-30"]);
	assert.equal(w({ subcollections: 2 }, offs("dashboard")).lines.includes("依島文獻探討大綱：在主題頁"), false, "the outline needs 主題頁");
	assert.equal(w({ subcollections: 2, outlinePref: false }).lines.includes("依島文獻探討大綱：在主題頁"), false, "planet.outline off");
	assert.equal(w({ gapCards: 1 }).state, "doing");
	assert.equal(w({ report: { date: "2026-12-01", link: "x" }, gapCards: 3, synthesis: [1] }).state, "doing", "writing never shows 完成");
	let six = ["draftCheck", "gapCards", "progressReport", "advisorMeeting", "synthesis", "reviewDraft", "bibliography", "apaZh", "dashboard"];
	assert.equal(w({}, offs(...six)).state, "off");
});

test("current: the first of stages 1, 2, 4, 5, 6 still to do — never stage 3, an off or an unreadable stage; all done → 6", () => {
	let doneAll = { question: {}, search: { chase: { rounds: 1, link: "" }, validation: true }, screen: { waitingTA: [], decided: 5 }, read: { total: 1, read: 1, status: 1, appraised: 1, verified: 1, grade: 1 } };
	let m = P.model(facts(Object.assign({}, doneAll, { inbox: { bot: false } })), { isOn: ALL_ON });
	assert.deepEqual(m.stages.map(s => s.state), ["done", "done", "todo", "done", "done", "todo"]);
	assert.equal(m.current, "write", "stage 3 to do is never where you are");
	m = P.model(facts(Object.assign({}, doneAll, { write: { report: { date: "2026-12-01", link: "" } } })), { isOn: ALL_ON });
	assert.equal(m.stages[5].state, "doing");
	assert.equal(m.current, "write");
	assert.equal(P.model(facts(), { isOn: ALL_ON }).current, "screen");
	assert.equal(P.currentStage(P.model(facts(), { isOn: ALL_ON })).label, "4 篩選");
	// 4 off: 5 is next
	assert.equal(P.model(facts(), { isOn: offs("screening", "retraction") }).current, "read");
	// Unreadable facts: 「讀不到」, no next step, not "where you are"
	m = P.model(facts({ screen: null }), { isOn: ALL_ON });
	assert.deepEqual([stage(m, "screen").state, stage(m, "screen").unreadable, stage(m, "screen").lines, stage(m, "screen").next], ["todo", true, ["讀不到"], null]);
	assert.equal(m.current, "read");
	// Everything off but 寫作 → 寫作; everything off → null
	let all = Object.values(P.SWITCHES).flat();
	assert.equal(P.model(facts(), { isOn: () => false }).current, null);
	assert.equal(P.model(facts({ write: { report: { date: "2026-12-01" } } }), { isOn: offs(...all.filter(id => id !== "draftCheck")) }).current, "write");
});

test("a next step never names a switched-off command (each command of each step switched off in turn)", () => {
	let scenarios = [
		facts(), facts({ question: { card: false, question: false, pico: false } }), facts({ question: { question: false } }),
		facts({ search: { formal: 0, exploratory: 0, databases: [] } }), facts({ search: { formal: 0 } }),
		facts({ inbox: { bot: false } }), facts({ inbox: { pending: 0, at: "2026-11-01T00:00:00Z" } }),
		facts({ screen: { total: 30, decided: 0, waitingTA: Array.from({ length: 30 }, (_, k) => k) } }), facts({ screen: { waitingTA: [], decided: 5 } }),
		facts({ read: { total: 2, aiMissing: [1], appraised: 1, unverified: [2] } }), facts({ read: { read: 1, appraised: 1, verified: 1, unread: [], unappraised: [] } }), facts({ write: { report: { date: "2026-12-01" } } }),
	];
	let commands = new Set();
	for (let f of scenarios) for (let s of P.model(f, { isOn: ALL_ON }).stages) if (s.next && s.next.command) commands.add(s.next.command);
	assert.ok(commands.size >= 14, [...commands].join(", "));
	for (let f of scenarios) {
		for (let cmd of commands) {
			let m = P.model(f, { isOn: (id, kind) => !(kind === "command" && id === cmd) });
			for (let s of m.stages) assert.notEqual(s.next && s.next.command, cmd, `${s.id}: ${cmd}`);
		}
	}
	// Without isOn, the live switches: features.isEnabled, and commands.featureOn of the catalog entry (an unknown
	// command never)
	let saved = globalThis.ZB;
	let F = { isEnabled: id => id !== "topicWizard" };
	globalThis.ZB = { commands: { get: id => C.get(id), featureOn: c => c.features.some(id => F.isEnabled(id)) }, features: F };
	try {
		let m = P.model(facts({ question: { card: false, question: false, pico: false } }));
		assert.equal(stage(m, "question").next.command, "pico-card", "研究主題精靈 off");
		globalThis.ZB.commands.get = () => null;
		assert.equal(stage(P.model(facts({ question: { card: false, question: false, pico: false } })), "question").next, null);
	}
	finally {
		globalThis.ZB = saved;
	}
});

const BLOCK_FACTS = facts({
	search: { formal: 1, databases: ["PubMed"], link: "Zotero/Reviews/檢索日誌/跌倒" },
	write: { topicLink: "Zotero/主題/碩論／跌倒" },
});

test("markdownBlock (看板): one compact callout — where you are with the next step, a line per stage with its notes, stage 3's next step", () => {
	let m = P.model(BLOCK_FACTS, { isOn: offs("appraisalForm") });
	let md = P.markdownBlock(m, { layout: "board", self: "Zotero/主題/碩論／跌倒" });
	assert.equal(md, [
		"> [!zm-project] 🧭 研究專案：六個階段",
		"> 你現在在：**2 檢索** · 下一步：再查一個資料庫（目前 1 個）",
		">",
		"> ✅ **1 研究問題** · 完成 · PICO 問題卡：已寫問題句；檢索詞表：勾選 6 個詞  ",
		"> 🟡 **2 檢索** · 進行中 · 檢索日誌：正式 1 筆、探索 2 筆，查過 1 個資料庫（PubMed） · [[Zotero/Reviews/檢索日誌/跌倒|檢索日誌]]  ",
		"> 🔄 **3 每日新文獻** · 持續中 · 每日機器人：待看 3 篇（⭐⭐⭐ 1），上次 2026-12-02 · [[Zotero/50 新文獻/跌倒 搜尋機器人|機器人清單]] · ➡️ 勾選待看的 3 篇（⭐⭐⭐ 1）  ",
		"> 🟡 **4 篩選** · 進行中 · 5 篇：待標題摘要篩選 2、待全文篩選 0、全文納入 1、排除 2  ",
		"> 🟡 **5 閱讀與評讀** · 進行中 · 1 篇要讀：AI 筆記 1/1、已讀 0/1、評讀已核對 0/1；還沒有 GRADE  ",
		"> ⚪ **6 寫作** · 還沒開始 · 還沒有進度報告；缺口論證卡 0 張",
		">",
		"> 在 Zotero 打開「研究專案頁…」可以直接按下一步。",
	].join("\n"), "the page itself is not linked");
	assert.ok(md.split("\n").length <= 12, "compact");
	// A stage switched off, and one that could not be read
	let off = P.markdownBlock(P.model(facts({ screen: null }), { isOn: offs("topicBot", "pubmedWatch") }), { layout: "board" });
	assert.match(off, /\n> ⏸️ \*\*3 每日新文獻\*\* · 已關閉：到 設定 → ZotMax → 功能 打開 {2}\n> ❔ \*\*4 篩選\*\* · 讀不到 {2}\n/);
	assert.match(off, /\n> 你現在在：\*\*5 閱讀與評讀\*\* · 下一步：選出還沒讀的 1 篇\n/);
});

test("markdownBlock (classic) and plainText: a ## 🧭 section with a list; plainText the same without wikilinks", () => {
	let m = P.model(BLOCK_FACTS, { isOn: ALL_ON });
	let md = P.markdownBlock(m, { layout: "classic" });
	assert.equal(md, [
		"## 🧭 研究專案：六個階段",
		"",
		"你現在在：**2 檢索** · 下一步：再查一個資料庫（目前 1 個）",
		"",
		"- ✅ **1 研究問題** · 完成 · PICO 問題卡：已寫問題句；檢索詞表：勾選 6 個詞",
		"- 🟡 **2 檢索** · 進行中 · 檢索日誌：正式 1 筆、探索 2 筆，查過 1 個資料庫（PubMed） · [[Zotero/Reviews/檢索日誌/跌倒|檢索日誌]]",
		"- 🔄 **3 每日新文獻** · 持續中 · 每日機器人：待看 3 篇（⭐⭐⭐ 1），上次 2026-12-02 · [[Zotero/50 新文獻/跌倒 搜尋機器人|機器人清單]] · ➡️ 勾選待看的 3 篇（⭐⭐⭐ 1）",
		"- 🟡 **4 篩選** · 進行中 · 5 篇：待標題摘要篩選 2、待全文篩選 0、全文納入 1、排除 2",
		"- 🟡 **5 閱讀與評讀** · 進行中 · 1 篇要讀：AI 筆記 1/1、已讀 0/1、評讀已核對 0/1；還沒有 GRADE",
		"- ⚪ **6 寫作** · 還沒開始 · 還沒有進度報告；缺口論證卡 0 張 · [[Zotero/主題/碩論／跌倒|主題頁]]",
		"",
		"在 Zotero 打開「研究專案頁…」可以直接按下一步。",
	].join("\n"));
	let plain = P.plainText(m);
	assert.equal(plain, md.replace(/ · \[\[[^\]]+\]\]/g, ""));
	assert.doesNotMatch(plain, /\[\[/);
	// Nothing to suggest for the current stage: the banner without 下一步
	let quiet = P.model(facts({ search: { formal: 0, exploratory: 0, databases: [] } }), { isOn: offs("quick-search") });
	assert.match(P.plainText(quiet), /\n\n你現在在：\*\*2 檢索\*\*\n\n/);
});

test("vocabTerms: the ticked words of the 檢索詞表 (中文、英文、MeSH and its Entry Terms, CINAHL)", () => {
	const V = require("../content/vocab.js");
	let vocab = V.normalizeVocab({
		p: { zh: [{ t: "老人", src: "card" }, { t: "長者", src: "alias" }], en: [{ t: "older adults", src: "mine" }],
			mesh: [{ heading: "Aged", on: true, entry: [{ t: "Elderly", on: true }] }, { heading: "Frail Elderly", on: false }] },
		o: { cinahl: [{ t: "Accidental Falls", on: true }, { t: "Falls", on: false }] },
	});
	assert.equal(P.vocabTerms(vocab), 5);
	assert.equal(P.vocabTerms(null), 0);
});

test("pickerRows: the library's collections as a tree (each top-level one followed by its sub-collections, indented), by name, with counts", () => {
	let rows = P.pickerRows([
		{ id: 3, name: "跌倒", parentID: 1, count: 6 },
		{ id: 1, name: "碩論", parentID: null, count: 9 },
		{ id: 4, name: "居家", parentID: 3, count: 1 },
		{ id: 2, name: "EBP 報告", parentID: null, count: 0 },
		{ id: 5, name: "壓傷", parentID: 1, count: 3 },
		{ id: 6, name: "孤兒", parentID: 99, count: 2 },
	]);
	// Siblings in zh-Hant order (孤兒 · 碩論 · EBP 報告; 跌倒 · 壓傷), a child right after its parent, a lost parent → top level
	assert.deepEqual(rows.map(r => [r.id, r.depth]), [[6, 0], [1, 0], [3, 1], [4, 2], [5, 1], [2, 0]]);
	let ids = rows.map(r => r.id);
	assert.deepEqual(rows.find(r => r.id === 4), { id: 4, depth: 2, name: "居家", count: 1, label: "\u3000\u3000居家（1）" });
	assert.equal(rows.find(r => r.id === 2).label, "EBP 報告（0）");
	assert.equal(new Set(ids).size, 6);
	assert.deepEqual(P.pickerRows(null), []);
	assert.deepEqual(P.pickerRows([{ name: "no id" }]), []);
});

test("selectionFor: the selection a next step runs on — surface project, the collection (as a collection row), the items, the main window", () => {
	let c = { id: 11, name: "跌倒" };
	let win = { name: "main" };
	let sel = P.selectionFor(win, c, [{ id: 1 }]);
	assert.equal(sel.surface, "project");
	assert.equal(sel.window, win);
	assert.equal(sel.collection, c);
	assert.deepEqual(sel.collections, [c]);
	assert.deepEqual(sel.items, [{ id: 1 }]);
	assert.equal(sel.collectionTreeRows[0].ref, c);
	assert.equal(sel.collectionTreeRows[0].isCollection(), true);
	assert.equal(sel.context.items, sel.items);
	assert.equal(C.availability(C.get("prisma"), sel).ok, true, "a collection command has its collection");
	let none = P.selectionFor(null, null);
	assert.deepEqual([none.window, none.collection, none.collections, none.items, none.collectionTreeRows], [null, null, [], [], []]);
});

// ---------- gather over a mocked Zotero, the real modules ----------

const VAULT = "/vault";
const SETTINGS = { vaultPath: VAULT, structure: "flat", defaults: { obsidianFolder: "Zotero" } };

function mockZotero() {
	let prefs = {};
	let prefWrites = [];
	let fileWrites = [];
	let files = new Map();
	let items = new Map();
	let collections = new Map();
	let errors = [];
	class Item {
		constructor(id, fields = {}) {
			Object.assign(this, { id, key: `ITEM${id}`, libraryID: 1, itemType: fields.itemType || "journalArticle", deleted: false, tags: fields.tags || [], notes: [], note: fields.note || "" });
			this.fields = Object.assign({ title: `Paper ${id}` }, fields);
			items.set(id, this);
		}
		isRegularItem() { return !["note", "attachment"].includes(this.itemType); }
		isNote() { return this.itemType === "note"; }
		getField(f) { return this.fields[f] || ""; }
		getCreatorsJSON() { return []; }
		getTags() { return this.tags.map(tag => ({ tag })); }
		getNotes() { return this.notes.slice(); }
		getAttachments() { return []; }
		getNote() { return this.note; }
	}
	function addCollection(id, name, parentID, members, libraryID = 1) {
		let c = { id, key: `COLL${id}`, name, parentID, libraryID, deleted: false, getChildItems: () => members.map(i => items.get(i.id)) };
		collections.set(id, c);
		return c;
	}
	globalThis.Zotero = {
		Prefs: { get: k => prefs[k], set: (k, v) => prefWrites.push([k, v]), clear: k => prefWrites.push([k]) },
		Libraries: {
			userLibraryID: 1,
			getAll: () => [{ libraryID: 1, libraryType: "user" }, { libraryID: 2, libraryType: "group", name: "實驗室" }],
			get: id => (id === 2 ? { libraryType: "group", name: "實驗室" } : { libraryType: "user", name: "My Library" }),
		},
		Groups: { getGroupIDFromLibraryID: () => 77 },
		Collections: {
			get: id => collections.get(id),
			getByLibrary: lib => [...collections.values()].filter(c => c.libraryID === lib && !c.parentID),
			getByParent: (id, recursive) => {
				let direct = [...collections.values()].filter(c => c.parentID === id);
				return recursive ? direct.flatMap(c => [c, ...Zotero.Collections.getByParent(c.id, true)]) : direct;
			},
		},
		Items: { get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)) },
		debug: () => {},
		logError: e => errors.push(e),
	};
	globalThis.IOUtils = {
		exists: async p => files.has(p) || [...files.keys()].some(f => f.startsWith(p + "/")),
		readUTF8: async (p) => {
			if (!files.has(p)) throw new Error(`no file ${p}`);
			return files.get(p);
		},
		getChildren: async p => [...files.keys()].filter(f => f.startsWith(p + "/") && !f.slice(p.length + 1).includes("/")),
		writeUTF8: async (p, t) => fileWrites.push(p),
		write: async p => fileWrites.push(p),
		makeDirectory: async p => fileWrites.push(p),
		remove: async p => fileWrites.push(p),
		move: async p => fileWrites.push(p),
		copy: async p => fileWrites.push(p),
	};
	globalThis.PathUtils = { join: (...parts) => parts.join("/").replace(/\/+/g, "/"), filename: p => p.split("/").pop(), parent: p => p.split("/").slice(0, -1).join("/") };
	return { prefs, prefWrites, fileWrites, files, items, Item, addCollection, errors };
}

function adapter() {
	return {
		libraryInfo: id => (id === 2 ? { path: "groups/77", name: "實驗室" } : { path: "library", name: "My Library" }),
		collectionPath: (c) => {
			let parts = [];
			for (let x = c; x; x = x.parentID ? Zotero.Collections.get(x.parentID) : null) parts.unshift(x.name);
			return parts.join("/");
		},
		itemsInCollection: (c, sub) => {
			let all = [c, ...(sub ? Zotero.Collections.getByParent(c.id, true) : [])].flatMap(x => x.getChildItems(false));
			return [...new Map(all.filter(i => i.isRegularItem()).map(i => [i.id, i])).values()];
		},
		getAINote: item => Zotero.Items.get(item.getNotes()).find(n => n.tags.includes("zotero-bridge-ai")) || null,
	};
}

/** 碩論/跌倒 (with 跌倒/居家) and the real modules behind globalThis.ZB. */
function library(env) {
	const screening = require("../content/screening.js");
	const status = require("../content/status.js");
	const cfg = screening.normalizeConfig({});
	let tag = (stage, d) => screening.stageTag(cfg, stage, d);
	let I = (id, tags = []) => new env.Item(id, { tags });
	let p1 = I(1, [tag("ta", "include"), tag("ft", "include"), status.tagFor("已讀")]);
	let p2 = I(2, [tag("ta", "exclude")]);
	let p3 = I(3);
	let p4 = I(4, [status.tagFor("待讀")]);
	let p5 = I(5, [tag("ta", "include")]);
	let p6 = I(6, [tag("ta", "include"), tag("ft", "include")]);
	// p1's AI note; a 文獻比較表 note in the collection
	let ai = new env.Item(50, { itemType: "note", tags: ["zotero-bridge-ai"] });
	p1.notes.push(ai.id);
	let synth = new env.Item(60, { itemType: "note", tags: ["zotero-bridge-synthesis"] });
	let thesis = env.addCollection(10, "碩論", null, []);
	let falls = env.addCollection(11, "跌倒", 10, [p1, p2, p3, p4, p5, synth]);
	let home = env.addCollection(12, "居家", 11, [p6]);
	env.addCollection(20, "碩論", null, [], 2);
	const pico = require("../content/pico.js");
	const topicBot = require("../content/topic-bot.js");
	const grade = require("../content/grade.js");
	const gapCards = require("../content/gap-cards.js");
	const citationChase = require("../content/citation-chase.js");
	const topics = require("../content/topics.js");
	let appraisals = new Map([[1, { tool: "CASP", verified: true }], [6, { tool: "CASP", verified: false, answers: { q1: { source: "ai" } } }]]);
	globalThis.ZB = {
		core, adapter: adapter(), pico, topicBot, screening, status, grade, gapCards, citationChase, topics,
		appraisalForm: { loadRecord: item => appraisals.get(item.id) || null, statusOf: r => (r.verified ? "verified" : "ai") },
		searchLog: { summaryFor: async () => ({ formal: 1, exploratory: 1, dedupe: 0, databases: [{ name: "PubMed" }, { name: "CINAHL" }], link: "Zotero/Reviews/檢索日誌/跌倒" }) },
		searchValidation: { notePath: async () => ({ existing: null, rel: "x" }) },
		progressReport: { latestReport: async () => ({ date: "2026-11-30", link: "Zotero/進度報告/2026-11-30" }) },
		planet: { outlineOn: () => true },
		retraction: { isRetracted: () => false },
		features: { isEnabled: () => true },
	};
	const PREF = "extensions.zotero-bridge.";
	env.prefs[PREF + "pico.cards"] = JSON.stringify({ "library/collections/COLL11": { question: "長者運動能減少跌倒嗎？", p: "長者", i: "運動", o: "跌倒", vocab: { p: { zh: [{ t: "老人", src: "card" }] } } } });
	env.prefs[PREF + "topicBot.bots"] = JSON.stringify({ "library/collections/COLL11": { name: "跌倒", path: "碩論/跌倒", notePath: "Zotero/50 新文獻/跌倒 搜尋機器人", stats: { pending: 4, high: 2, at: "2026-12-02T00:00:00Z" } } });
	env.prefs[PREF + "grade.tables"] = JSON.stringify({ "library/collections/COLL11": { outcomes: [{ name: "跌倒發生率", domains: { rob: { level: 1, reason: "" } } }, { name: "住院天數" }, { name: "" }] } });
	// The notes folder: the search log note, the bot's list, the PRISMA note, a gap card (and another topic's), the
	// GRADE note, the topic page, the citation-chase note with two rounds
	let fm = (o, body = "") => core.buildFrontmatter(o, null) + `\n# x\n${body}`;
	let put = (rel, text) => env.files.set(`${VAULT}/${rel}`, text);
	put("Zotero/Reviews/檢索日誌/跌倒.md", fm({ type: "search-log" }));
	put("Zotero/50 新文獻/跌倒 搜尋機器人.md", fm({ type: "topic-bot" }));
	put("Zotero/Reviews/跌倒.md", fm({ type: "review-screening", zotero_collection: "library/collections/COLL11" }));
	let gapDir = gapCards.folderOf(SETTINGS).join("/");
	put(`${gapDir}/跌倒 — 運動 × 跌倒.md`, fm({ type: "gap-card", zotero_collection: "碩論/跌倒" }));
	put(`${gapDir}/壓傷 — 翻身 × 壓傷.md`, fm({ type: "gap-card", zotero_collection: "壓傷" }));
	put(`Zotero/Reviews/${grade.fileNames("跌倒").note}`, fm({ type: "grade" }));
	put("Zotero/主題/碩論／跌倒.md", fm({ type: "topic" }));
	let rounds = citationChase.encodeRounds([{ n: 1, date: "2026-11-01" }, { n: 2, date: "2026-11-15" }]);
	put("Zotero/Reviews/跌倒 引文追蹤.md", fm({ type: "citation-chase", zotero_collection: "library/collections/COLL11" }, `\n${rounds}\n`));
	return { thesis, falls, home };
}

function restore(saved) {
	for (let [k, v] of Object.entries(saved)) {
		if (v === undefined) delete globalThis[k];
		else globalThis[k] = v;
	}
}

test("gather: the facts of 碩論/跌倒 (its sub-collection's items too) from the real modules; nothing written, no pref set", async () => {
	let saved = { Zotero: globalThis.Zotero, IOUtils: globalThis.IOUtils, PathUtils: globalThis.PathUtils, ZB: globalThis.ZB };
	try {
		let env = mockZotero();
		let { falls } = library(env);
		P.runtime.now = () => new Date(NOW);
		let f = await P.gather(falls, { settings: SETTINGS });
		assert.equal(f.name, "跌倒");
		assert.equal(f.path, "碩論/跌倒");
		assert.equal(f.key, "library/collections/COLL11");
		assert.equal(f.items, 6, "居家's paper counts");
		assert.equal(f.now, NOW);
		assert.deepEqual(f.question, { card: true, question: true, pico: true, terms: 1 });
		assert.deepEqual(f.search, {
			log: true, formal: 1, exploratory: 1, databases: ["PubMed", "CINAHL"], dedupe: 0, link: "Zotero/Reviews/檢索日誌/跌倒",
			chase: { rounds: 2, link: "Zotero/Reviews/跌倒 引文追蹤" }, validation: false, validationLink: "",
		});
		assert.deepEqual(f.inbox, { bot: true, pending: 4, high: 2, at: "2026-12-02T00:00:00Z", link: "Zotero/50 新文獻/跌倒 搜尋機器人" });
		assert.deepEqual(f.screen, {
			total: 6, decided: 4, waitingTA: [3, 4], waitingFT: [5], included: 2, includedIDs: [1, 6], excluded: 1, retracted: 0, duplicates: 0,
			dedupeChecked: false, prismaLink: "Zotero/Reviews/跌倒",
		});
		assert.deepEqual(f.read, { total: 2, aiMissing: [6], read: 1, status: 1, appraised: 2, verified: 1, unread: [6], unappraised: [], unverified: [6], grade: 1, gradeUnrated: 1, gradeLink: "Zotero/Reviews/跌倒 GRADE 證據摘要" });
		assert.deepEqual(f.write, { report: { date: "2026-11-30", link: "Zotero/進度報告/2026-11-30" }, gapCards: 1, subcollections: 1, outlinePref: true, synthesis: [60], topicLink: "Zotero/主題/碩論／跌倒" });
		let m = P.model(f, { isOn: ALL_ON });
		assert.deepEqual(m.stages.map(s => s.state), ["done", "done", "ongoing", "doing", "doing", "doing"]);
		assert.equal(m.current, "screen");
		assert.deepEqual(P.currentStage(m).next, { command: null, label: "選出待篩的 3 篇", select: [3, 4, 5] });
		assert.deepEqual(stage(m, "read").next, { command: "sync", label: "替 1 篇產生 AI 筆記", select: [6] });
		assert.deepEqual(stage(m, "inbox").next, { command: "topic-bot-import", label: "勾選待看的 4 篇（⭐⭐⭐ 2）" });
		assert.deepEqual(env.prefWrites, [], "no pref written");
		assert.deepEqual(env.fileWrites, [], "no file written");
		assert.deepEqual(env.errors, []);
		// Without a notes folder: the same from Zotero, no note links
		let bare = await P.gather(falls, { settings: {} });
		assert.equal(bare.vault, false);
		assert.deepEqual([bare.search.link, bare.search.chase, bare.inbox.link, bare.screen.prismaLink, bare.read.gradeLink, bare.write.report, bare.write.gapCards, bare.write.topicLink], ["", null, "", "", "", null, 0, ""]);
		assert.deepEqual(env.prefWrites, []);
		assert.deepEqual(env.fileWrites, []);
		assert.equal(await P.gather(null, { settings: SETTINGS }), null);
	}
	finally {
		P.runtime.now = () => new Date();
		restore(saved);
	}
});

test("gather: screening started but nothing included at full text yet → no paper to read (never AI notes for excluded or unscreened papers)", async () => {
	let saved = { Zotero: globalThis.Zotero, IOUtils: globalThis.IOUtils, PathUtils: globalThis.PathUtils, ZB: globalThis.ZB };
	try {
		let env = mockZotero();
		let { falls } = library(env);
		P.runtime.now = () => new Date(NOW);
		const screening = require("../content/screening.js");
		let cfg = screening.normalizeConfig({});
		// No full-text decision yet: p1 and p6 only included at title/abstract, p2 excluded
		for (let id of [1, 6]) env.items.get(id).tags = [screening.stageTag(cfg, "ta", "include")];
		let f = await P.gather(falls, { settings: SETTINGS });
		assert.equal(f.screen.included, 0);
		assert.ok(f.screen.decided > 0, "screening is in use");
		assert.equal(f.read.total, 0, "the papers to read are the full-text included ones: none yet");
		assert.deepEqual(f.read.aiMissing, []);
		let m = P.model(f, { isOn: ALL_ON });
		assert.equal(stage(m, "read").state, "todo");
		assert.equal(stage(m, "read").next, null, "no 替 N 篇產生 AI 筆記 for papers that may be excluded");
		assert.equal(m.current, "screen");
		assert.deepEqual(env.prefWrites, []);
		assert.deepEqual(env.fileWrites, []);
	}
	finally {
		P.runtime.now = () => new Date();
		restore(saved);
	}
});

test("gather survives a throwing or missing module: only that stage is 「讀不到」; the rest as before", async () => {
	let saved = { Zotero: globalThis.Zotero, IOUtils: globalThis.IOUtils, PathUtils: globalThis.PathUtils, ZB: globalThis.ZB };
	try {
		let env = mockZotero();
		let { falls } = library(env);
		P.runtime.now = () => new Date(NOW);
		globalThis.ZB.screening = Object.assign({}, globalThis.ZB.screening, { config: () => { throw new Error("boom"); } });
		delete globalThis.ZB.pico;
		globalThis.ZB.searchLog = { summaryFor: async () => { throw new Error("broken log"); } };
		let f = await P.gather(falls, { settings: SETTINGS });
		assert.equal(f.question, null);
		assert.equal(f.search, null);
		assert.equal(f.screen, null);
		assert.equal(f.read.total, 6, "without screening facts every item is a paper");
		let m = P.model(f, { isOn: ALL_ON });
		assert.deepEqual(m.stages.map(s => (s.unreadable ? "讀不到" : s.state)), ["讀不到", "讀不到", "ongoing", "讀不到", "doing", "doing"]);
		assert.equal(m.current, "read");
		assert.match(P.markdownBlock(m, { layout: "classic" }), /- ❔ \*\*4 篩選\*\* · 讀不到\n/);
		// The adapter itself throws: the facts of the collection only
		globalThis.ZB.adapter = Object.assign({}, globalThis.ZB.adapter, { itemsInCollection: () => { throw new Error("gone"); } });
		let none = await P.gather(falls, { settings: SETTINGS });
		assert.deepEqual([none.name, none.items, none.question, none.read, none.write], ["跌倒", 0, null, null, null]);
		assert.deepEqual(env.prefWrites, []);
		assert.deepEqual(env.fileWrites, []);
		assert.deepEqual(env.errors, [], "debug output only");
	}
	finally {
		P.runtime.now = () => new Date();
		restore(saved);
	}
});

test("collectionForPath: the user library first, then the groups; null when a part is missing; blockFor only with 研究專案頁 on", async () => {
	let saved = { Zotero: globalThis.Zotero, IOUtils: globalThis.IOUtils, PathUtils: globalThis.PathUtils, ZB: globalThis.ZB };
	try {
		let env = mockZotero();
		let { falls, home } = library(env);
		assert.equal(P.collectionForPath("碩論/跌倒"), falls);
		assert.equal(P.collectionForPath(" 碩論 / 跌倒 / 居家 "), home);
		assert.equal(P.collectionForPath("碩論").libraryID, 1, "the user library's 碩論, not the group's");
		env.addCollection(21, "EBP", null, [], 2);
		assert.equal(P.collectionForPath("EBP").id, 21, "a group's collection");
		assert.equal(P.collectionForPath("碩論/壓傷"), null);
		assert.equal(P.collectionForPath(""), null);
		// blockFor: off without features.js, with the id unknown (throws) or off; on: the block
		P.runtime.now = () => new Date(NOW);
		let ctx = { settings: SETTINGS, layout: "board", isOn: ALL_ON };
		for (let features of [undefined, { isEnabled: () => { throw new Error("Unknown feature: projectPage"); } }, { isEnabled: id => id !== "projectPage" }]) {
			globalThis.ZB.features = features;
			assert.equal(P.enabled(), false);
			assert.equal(await P.blockFor(falls, ctx), "");
		}
		globalThis.ZB.features = { isEnabled: () => true };
		assert.equal(P.enabled(), true);
		let block = await P.blockFor(falls, ctx);
		assert.ok(block.startsWith("> [!zm-project] 🧭 研究專案：六個階段\n> 你現在在：**4 篩選** · 下一步：選出待篩的 3 篇\n"), block);
		assert.equal(await P.blockFor(null, ctx), "");
		assert.deepEqual(env.prefWrites, []);
		assert.deepEqual(env.fileWrites, []);
	}
	finally {
		P.runtime.now = () => new Date();
		restore(saved);
	}
});
