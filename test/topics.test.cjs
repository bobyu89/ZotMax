// 首頁 and 主題頁 (content/topics.js), the pure parts: topics from the notes' collections, the numbers of a topic
// (directions, trend, next steps), the Markdown of a topic page and the home page, rewriting only the managed block;
// and the AI note's effect_direction (llm.js) that 證據說什麼 counts. At the end, writeAll over a temp vault: the
// planet split (群島地圖, 每週任務, the outline) against what 0.43.0 wrote.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const core = require("../content/core.js");
const d = require("../content/dashboard.js");
const llm = require("../content/llm.js");
const T = require("../content/topics.js");
const P = require("../content/planet.js");

const NOW = new Date("2026-10-14T09:00:00");
const AI = { aiModel: "test-model", aiGeneratedAt: "2026-10-01T00:00:00Z" };
let nextKey = 1;

function note(title, { design, level, i, o, dir, year = "2024", collections = ["碩論/跌倒"], size, status = "待讀", ai = true, verified } = {}) {
	let full = { title, creators: [{ lastName: "Chen", firstName: "Mei", creatorType: "author" }], year, libraryPath: "library", key: `K${nextKey++}`,
		collections, itemType: "journalArticle", dateAdded: "2026-09-01T00:00:00Z", fullTextStatus: "ok", doi: "10.1/x" };
	let opts = ai ? Object.assign({ study: { study_design: design, evidence_level: level, intervention: i, outcomes: o, effect_direction: dir, sample_size: size } }, AI,
		verified ? { appraisal: { verified: true, tool: "CASP", overall: "納入" } } : {}) : {};
	let fm = Object.assign(core.managedFrontmatter(full, opts), status ? { status } : {});
	return d.noteRecord(core.splitFrontmatter(core.buildFrontmatter(fm, null)).frontmatter, `Zotero/${title}.md`);
}

function falls() {
	return [
		note("A", { design: "RCT", level: "2", i: "運動訓練", o: "跌倒發生率", dir: "有效", year: "2023", size: 120, status: "已讀" }),
		note("B", { design: "RCT", level: "2", i: "運動訓練、衛教", o: "跌倒發生率、跌倒自我效能", dir: "有效", year: "2021", size: 80 }),
		note("C", { design: "RCT", level: "2", i: "衛教", o: "跌倒自我效能", dir: "無差異", year: "2019", size: 40, status: "已引用" }),
		note("D", { design: "RCT", level: "1", i: "多因子介入", o: "跌倒發生率", dir: "有效", year: "2024", size: 30, collections: ["碩論/跌倒", "EBP 報告"] }),
		note("E", { design: "cohort", level: "3", i: "環境改造", o: "跌倒發生率", year: "2016", size: 300 }),
	];
}

test("effect_direction: asked for in the JSON block, normalized to 有效／無差異／有害／不一致, written to the frontmatter", () => {
	assert.deepEqual(llm.EFFECT_DIRECTIONS, ["有效", "無差異", "有害", "不一致"]);
	assert.match(llm.STUDY_DATA_PROMPT, /"effect_direction": "有效"\n\}/);
	assert.match(llm.STUDY_DATA_PROMPT, /- effect_direction：.*"有效"、"無差異"、"有害"、"不一致"/);
	let norm = v => llm.normalizeStudyData({ study_design: "RCT", effect_direction: v }).effect_direction;
	assert.equal(norm("有效"), "有效");
	assert.equal(norm("favours intervention"), "有效");
	assert.equal(norm("No significant difference"), "無差異");
	assert.equal(norm("harm"), "有害");
	assert.equal(norm("mixed"), "不一致");
	assert.equal(norm(null), "");
	assert.equal(norm("whatever"), "");
	assert.equal(llm.STUDY_FIELDS.at(-1), "effect_direction");
	assert.ok(core.STUDY_KEYS.includes("effect_direction"));
	let r = note("X", { design: "RCT", dir: "無差異", size: 64 });
	assert.equal(r.direction, "無差異");
	assert.equal(r.sampleSize, 64);
});

test("groupTopics and topicFileName: one topic per collection with notes (a note in two collections is in both), most notes first; trashed and unfiled notes left out", () => {
	let records = [...falls(), note("F", { collections: [] }), note("G", { collections: ["碩論/照顧者"] })];
	records.push(Object.assign(note("Gone"), { deleted: true }));
	let topics = T.groupTopics(records);
	assert.deepEqual(topics.map(t => [t.path, t.name, t.parent, t.records.length]), [
		["碩論/跌倒", "跌倒", "碩論", 5], ["碩論/照顧者", "照顧者", "碩論", 1], ["EBP 報告", "EBP 報告", "", 1],
	]);
	assert.equal(T.topicFileName("碩論/跌倒"), "碩論／跌倒");
	assert.equal(T.topicFileName("a: b?"), "a b");
	let files = T.assignFiles([{ path: "x/y" }, { path: "x／y" }, { path: "首頁" }]).map(f => f.file);
	assert.deepEqual(files, ["x／y", "x／y (2)", "首頁 (2)"], "unique names; 首頁 is taken");
});

test("topicStats: reading, evidence, what the evidence says (by intervention), the trend and the next steps", () => {
	let topic = T.groupTopics(falls())[0];
	let s = T.topicStats(topic, { now: NOW });
	assert.equal(s.total, 5);
	assert.equal(s.read, 2);
	assert.equal(s.readPercent, 40);
	assert.equal(s.best, "1");
	assert.equal(s.rct, 4);
	assert.equal(s.reviews, 0);
	assert.deepEqual([s.directions["有效"], s.directions["無差異"], s.directions["未判定"], s.directions.judged], [3, 1, 1, 4]);
	assert.equal(s.verdict.label, "多數有效");
	assert.equal(s.verdict.text, "4 篇可判斷方向的研究：有效 3、無差異 1；另有 1 篇未判定。");
	let byI = Object.fromEntries(s.interventions.map(g => [g.name, [g.records.length, g.tally["有效"], g.tally["無差異"], g.best]]));
	assert.deepEqual(byI, { "運動訓練": [2, 2, 0, "2"], "衛教": [2, 1, 1, "2"], "多因子介入": [1, 1, 0, "1"], "環境改造": [1, 0, 0, "3"] });
	assert.deepEqual([s.trend.recent, s.trend.before, s.trend.from, s.trend.newest, s.trend.oldest, s.trend.arrow], [2, 2, 2022, 2024, 2016, "→"]);
	assert.equal(s.medianSample, 80);
	let shorts = s.steps.map(x => x.short);
	assert.deepEqual(shorts, ["4 篇 RCT，還沒有系統性回顧", "缺口：多因子介入 × 跌倒自我效能", "3 篇待讀"]);
	assert.match(s.steps[0].text, /Cochrane Library 和 PROSPERO/);
	// Aliases merge the terms
	let aliases = new Map([["衛教", { key: "衛教", name: "衛教" }], ["多因子介入", { key: "衛教", name: "衛教" }]]);
	assert.equal(T.topicStats(topic, { now: NOW, aliases }).interventions.find(g => g.name === "衛教").records.length, 3);
});

test("verdict and nextSteps: split results, nothing judged yet, one study, old and small studies, missing AI notes, unverified appraisals, all done", () => {
	assert.equal(T.verdict(T.tally([])).label, "尚無判斷");
	assert.equal(T.verdict(T.tally([{ direction: "有效" }])).label, "僅 1 篇：有效");
	assert.equal(T.verdict(T.tally([{ direction: "有效" }, { direction: "無差異" }])).label, "結論分歧");
	// 無差異 is only 「未達統計顯著」 as a conclusion; the stored value and the counts keep their word
	assert.equal(T.verdict(T.tally([{ direction: "無差異" }])).label, "僅 1 篇：未達統計顯著");
	let none = T.verdict(T.tally([{ direction: "無差異" }, { direction: "無差異" }, { direction: "無差異" }, { direction: "有效" }]));
	assert.deepEqual([none.label, none.text], ["多數未達統計顯著", "4 篇可判斷方向的研究：有效 1、無差異 3。"]);
	assert.equal(T.verdict(T.tally([{ direction: "不一致" }, { direction: "不一致" }, { direction: "有效" }])).label, "多數結果不一致");
	let mixed = T.topicStats(T.groupTopics([
		note("M1", { design: "cohort", level: "3", i: "按摩", o: "疼痛", dir: "有效", year: "2012", size: 20, status: "已讀" }),
		note("M2", { design: "cohort", level: "3", i: "按摩", o: "疼痛", dir: "無差異", year: "2014", size: 30, status: "已讀" }),
		note("M3", { design: "cohort", level: "3", i: "按摩", o: "疼痛", year: "2010", size: 10, status: "已讀", verified: true }),
		note("M4", { ai: false, year: "2011", status: "已讀" }),
	])[0], { now: NOW });
	assert.deepEqual(mixed.steps.map(x => x.short), ["1 篇還沒有 AI 筆記", "還沒有 RCT 或系統性回顧", "結論分歧，值得比較", "最新一篇是 2014 年", "樣本數中位數 20 人"]);
	assert.match(mixed.steps[2].text, /GRADE 的 inconsistency/);
	assert.equal(mixed.trend.arrow, "→", "nothing in either window");
	let done = T.topicStats(T.groupTopics([note("Z", { design: "RCT", level: "2", i: "運動", o: "跌倒", dir: "有效", year: "2025", size: 200, status: "已讀", verified: true })])[0], { now: NOW });
	assert.deepEqual(done.steps.map(x => x.short), ["資料都齊了"]);
});

test("topicSection (classic): info with links, one summary line, 證據說什麼, 趨勢, 研究缺口與下一步 with the gap map, 文獻", () => {
	let topic = T.groupTopics(falls())[0];
	let s = T.topicStats(topic, { now: NOW });
	let md = T.topicSection(topic, s, { now: NOW, layout: "classic", homeLink: "Zotero/首頁", dashboardLink: "Zotero/研究儀表板" });
	assert.ok(md.startsWith("> [!info] 由 ZotMax 依 Zotero 分類「碩論/跌倒」的 5 篇文獻筆記於 2026-10-14 09:00 產生；只讀筆記的 frontmatter，不連網、不呼叫 AI。\n"));
	assert.match(md, /\n> ← \[\[Zotero\/首頁\|首頁\]\] · \[\[Zotero\/研究儀表板\|研究儀表板\]\]\n/);
	assert.doesNotMatch(md, /zm-board|zm-kpi/);
	assert.match(md, /\*\*5 篇\*\*｜已讀 40%｜最強證據 CEBM 1｜證據：多數有效（3／4）（AI 初判）｜近 5 年 2 篇 →/);
	let order = ["## 🧭 證據說什麼", "### 依介入", "## 📈 趨勢", "## 🕳️ 研究缺口與下一步", "### 🗺️ 證據缺口地圖", "#### 證據最多的組合", "## 📚 文獻（5 篇）"].map(h => md.indexOf(h));
	assert.ok(order.every((at, k) => at > 0 && (!k || at > order[k - 1])), JSON.stringify(order));
	assert.match(md, /\| 運動訓練 \| 2 \| 2 \| {2}\| {2}\| {2}\| {2}\| L2 \|/);
	assert.match(md, /> \[!warning\] 結論方向是 AI 初判，不是 GRADE\n> .*「無差異」是未達統計顯著，不等於證明沒有效；篇數多寡也不是結論。/);
	assert.match(md, /近 5 年（2022–2026）\*\*2 篇\*\*，再往前 5 年 2 篇：研究量持平 →。最早 2016 年，最新 2024 年。/);
	assert.match(md, /`2016` ▰▰▰▰▰▰▰▰▰▰ 1 {2}\n`2019`/);
	assert.match(md, /\*\*常見的介入\*\*：運動訓練（2）、衛教（2）/);
	assert.match(md, /\| \[\[Zotero\/D\\\|D\]\] \| 2024 \| RCT \| L1 \| 有效 \| 待讀 \|\n\| \[\[Zotero\/A\\\|A\]\] \| 2023 \|/, "strongest evidence first, then newest");
	assert.match(md, /\| \[\[Zotero\/E\\\|E\]\] \| 2016 \| 世代研究 \| L3 \| {2}\| 待讀 \|/);
});

test("topicSection (看板): folded update note, links as buttons, 主題總覽, 證據 cards, 下一步, the gap map, the tables folded", () => {
	let topic = T.groupTopics(falls())[0];
	let s = T.topicStats(topic, { now: NOW });
	let md = T.topicSection(topic, s, { now: NOW, layout: "board", homeLink: "Zotero/首頁", dashboardLink: "Zotero/研究儀表板", organized: true,
		canvasLink: "Zotero/10 文獻/碩論/跌倒/00 跌倒 證據地圖.canvas" });
	assert.ok(md.startsWith("> [!zm-meta]- 🧭 碩論/跌倒 · 5 篇 · 2026-10-14 09:00 更新\n> 由 ZotMax 依 Zotero 分類「碩論/跌倒」的 5 篇文獻筆記產生；"), md.slice(0, 120));
	assert.match(md, /\n> \[!zm-links\] 前往\n> \[\[Zotero\/首頁\|🏠 首頁\]\] · \[\[Zotero\/研究儀表板\|📊 研究儀表板\]\] · \[\[Zotero\/10 文獻\/碩論\/跌倒\/00 跌倒 證據地圖\.canvas\|🗺️ 證據地圖\]\]\n/);
	assert.deepEqual([...md.matchAll(/^> > \[!zm-kpi\] (.+)$/gm)].map(m => m[1]), ["文獻", "已讀", "最強證據", "證據說什麼"]);
	assert.match(md, /> > \[!zm-kpi\] 證據說什麼\n> > \*\*多數有效\*\* {2}\n> > 有效 3／4 篇（AI 初判）/);
	assert.match(md, /> > \[!zm-kpi\] 最強證據\n> > \*\*CEBM 1\*\* {2}\n> > RCT 4/);
	// 證據: one square per paper by direction, the same per intervention, papers per year, the strongest papers
	let cards = [...md.matchAll(/^> > \[!(zm-[a-z]+)(?:\|wide)?\] (.+)$/gm)].map(m => `${m[1]} ${m[2]}`).filter(c => !c.startsWith("zm-kpi"));
	assert.deepEqual(cards, ["zm-chart 結論方向", "zm-chart 依介入", "zm-chart 研究量", "zm-reading 證據等級最高的文獻（5）", "zm-next 下一步（" + s.steps.length + "）"]);
	assert.match(md, /> > \[!zm-chart\] 結論方向\n> > 🟩🟩🟩🟦⬜ {2}\n> > 🟢 有效 3 · 🔵 無差異 1 · ⚪ 未判定 1 {2}\n> > AI 初判，不是 GRADE {2}\n> > 未達統計顯著，不等於證明沒有效；篇數多寡也不是結論\n/, "in the open card, not only in the fold");
	assert.match(md, /> > 運動訓練 🟩🟩 2 · L2 {2}\n/);
	assert.match(md, /> > \[!zm-chart\] 研究量\n> > 最早 2016 · 最新 2024 {2}\n> > 2016 ▰+▱* 1/);
	assert.match(md, /> > - \[\[Zotero\/D\|D\]\] · 2024 · RCT · CEBM 1 · 有效\n/, "strongest first");
	assert.match(md, /> > \[!zm-next\|wide\] 下一步（\d）\n> > - \*\*已有 4 篇 RCT/);
	// Then the gap map, and the full tables folded (no emoji in their titles: the snippet adds the icon)
	let order = ["> [!zm-board] 主題總覽", "> [!zm-board] 證據", "> [!zm-board] 研究缺口與下一步", "## 🗺️ 證據缺口地圖", "> [!zm-ref]- 結論方向與介入", "> [!zm-ref]- 趨勢與常見詞", "> [!zm-ref]- 文獻（5 篇）"].map(h => md.indexOf(h));
	assert.ok(order.every((at, k) => at > 0 && (!k || at > order[k - 1])), JSON.stringify(order));
	assert.match(md, /> > \[!warning\] 結論方向是 AI 初判，不是 GRADE/, "the caveat stays with the table");
	assert.match(md, /> \| \[\[Zotero\/D\\\|D\]\] \| 2024 \| RCT \| L1 \| 有效 \| 待讀 \|/);
	assert.doesNotMatch(md, /^## (?!🗺️)/m, "no open section but the gap map");
});

test("directionSquares: one square per paper, scaled, every direction at least one", () => {
	assert.equal(T.directionSquares({ "有效": 2, "無差異": 1, "有害": 0, "不一致": 0, "未判定": 1 }), "🟩🟩🟦⬜");
	assert.equal(T.directionSquares({ "有效": 18, "有害": 1, "未判定": 1 }, 0.5), "🟩🟩🟩🟩🟩🟩🟩🟩🟩🟥⬜");
});

test("homeSection: the folded update note, four number cards, a card per topic linking to its page (or a table with classic), the unfiled count, quick links as buttons", () => {
	let records = [...falls(), note("F", { collections: [] })];
	let entries = T.assignFiles(T.groupTopics(records)).map(({ topic, file }) => {
		topic.link = `Zotero/主題/${file}`;
		return { topic, stats: T.topicStats(topic, { now: NOW }) };
	});
	let meta = { now: NOW, layout: "board", stats: d.aggregate(records, { now: NOW }), entries, unfiled: 1, dashboardLink: "Zotero/研究儀表板",
		reviews: [{ link: "Zotero/Reviews/跌倒", title: "跌倒：PRISMA" }], conceptIndex: "Zotero/概念/概念索引", latestReport: { date: "2026-10-13", link: "Zotero/進度報告/2026-10-13" },
		baseLink: "Zotero/Zotero 文獻庫.base" };
	let md = T.homeSection(meta);
	assert.ok(md.startsWith("> [!zm-meta]- 🏠 6 篇文獻筆記 · 2026-10-14 09:00 更新\n> ZotMax 依 Zotero 分類整理 vault 裡的文獻筆記。"), md.slice(0, 120));
	assert.match(md, /Bookmarks/);
	assert.ok(md.indexOf("> [!zm-board] 總覽") < md.indexOf("> [!zm-board] 主題（2）"));
	assert.deepEqual([...md.matchAll(/^> > \[!zm-kpi\] (.+)$/gm)].map(m => m[1]), ["文獻", "已讀完成率", "AI 筆記", "評讀已核對"], "the dashboard has the rest");
	assert.match(md, /> > \[!zm-topic\] \[\[Zotero\/主題\/碩論／跌倒\|跌倒\]\]\n> > \*\*5 篇\*\* · 已讀 40% {2}\n> > ▰▰▰▰▱▱▱▱▱▱ {2}\n> > 🧭 多數有效（3／4） · CEBM 1 {2}\n> > 📈 近 5 年 2 篇 → {2}\n> > ➡️ 4 篇 RCT，還沒有系統性回顧 {2}\n> > 📁 碩論\n/);
	assert.match(md, /> > \[!zm-topic\] \[\[Zotero\/主題\/EBP 報告\|EBP 報告\]\]\n> > \*\*1 篇\*\* · 已讀 0%  \n> > ▱+ {2}\n> > 🧭 僅 1 篇：有效 · CEBM 1/);
	assert.match(md, /另有 1 篇沒有放進任何 Zotero 分類/);
	assert.match(md, /\n> \[!zm-links\] 快速入口\n> \[\[Zotero\/研究儀表板\|📊 研究儀表板\]\] · \[\[Zotero\/Reviews\/跌倒\|🗂️ 跌倒：PRISMA\]\] · \[\[Zotero\/概念\/概念索引\|🧠 概念索引\]\] · \[\[Zotero\/進度報告\/2026-10-13\|📝 進度報告 2026-10-13\]\] · \[\[Zotero\/Zotero 文獻庫\.base\|📚 文獻總表\]\]$/);
	// More than MAX_CARDS topics: the rest in one line
	let many = Array.from({ length: T.MAX_CARDS + 2 }, (_, k) => ({ topic: { link: `Zotero/主題/t${k}`, name: `t${k}`, parent: "" }, stats: entries[1].stats }));
	let block = T.topicsBlock(many, "board", 0);
	assert.equal((block.match(/\[!zm-topic\]/g) || []).length, T.MAX_CARDS);
	assert.match(block, /其他主題：\[\[Zotero\/主題\/t12\|t12\]\]（1）、\[\[Zotero\/主題\/t13\|t13\]\]（1）/);
	// Classic: a table, no boards
	let classic = T.homeSection(Object.assign({}, meta, { layout: "classic" }));
	assert.doesNotMatch(classic, /zm-board|zm-meta|zm-links/);
	assert.ok(classic.startsWith("> [!info] ZotMax 首頁：依 Zotero 分類整理 vault 裡的 6 篇文獻筆記（2026-10-14 09:00 更新）。"));
	assert.match(classic, /## 🚀 快速入口\n\n- 📊 \[\[Zotero\/研究儀表板\|研究儀表板\]\]：/);
	assert.match(classic, /## 🗂️ 主題（2）\n\n\| 主題 \| 篇數 \|.*\n.*\n\| \[\[Zotero\/主題\/碩論／跌倒\\\|碩論／跌倒\]\] \| 5 \| ▰▰▱▱▱▱ 40% \| CEBM 1 \| 多數有效（3／4） \| 近 5 年 2 篇 → \| 4 篇 RCT，還沒有系統性回顧 \|/);
	assert.match(T.topicsBlock([], "board", 0), /還沒有主題：在 Zotero 把文獻放進分類/);
	assert.match(T.quickLinks({}), /回顧專案：還沒有/);
});

test("buildPage: a new page; later only the managed block and the given keys change; a stale topic says so and keeps the user's part", () => {
	let fresh = T.buildPage(null, "BLOCK 1", "跌倒", { type: "topic", zotero_collection: "碩論/跌倒", studies: 5, updated: "2026-10-14T01:00:00.000Z" });
	assert.match(fresh, /^---\ntype: "topic"\nzotero_collection: "碩論\/跌倒"\nstudies: 5\nupdated: "2026-10-14T01:00:00.000Z"\n---\n\n# 跌倒\n\n%% zotero-bridge:start[^\n]*%%\n\nBLOCK 1\n\n%% zotero-bridge:end %%\n\n## ✍️ 我的筆記\n\n$/);
	let edited = fresh.replace("---\n\n# 跌倒", "my_key: \"x\"\n---\n\n# 跌倒\n\n我的研究問題。") + "心得。\n";
	let again = T.buildPage(edited, "BLOCK 2", "ignored", { studies: 6 });
	assert.match(again, /\nstudies: 6\n/);
	assert.match(again, /\nmy_key: "x"\n/);
	assert.match(again, /# 跌倒\n\n我的研究問題。\n\n%% zotero-bridge:start[^\n]*%%\n\nBLOCK 2\n\n%% zotero-bridge:end %%/);
	assert.match(again, /心得。\n$/);
	assert.doesNotMatch(again, /BLOCK 1/);
	let stale = T.buildPage(again, T.staleSection("碩論/跌倒", { now: NOW }), "", { studies: 0 });
	assert.match(stale, /> \[!warning\] Zotero 分類「碩論\/跌倒」目前沒有文獻筆記（2026-10-14 09:00 檢查）/);
	assert.match(stale, /心得。\n$/);
});

test("首頁「從這裡開始」: 閱讀中 first (else the newest 待讀), unverified AI appraisals, the last 14 days", () => {
	let rs = [
		note("Reading", { status: "閱讀中", design: "RCT" }), note("Waiting", { status: "待讀" }),
		note("Checked", { status: "已讀", verified: true }), note("Unchecked", { status: "已讀" }),
	];
	rs[1].dateAdded = "2026-10-10T00:00:00Z";
	// The AI's appraisal, not yet checked (the reading one too)
	rs[0].appraisal = rs[3].appraisal = "納入";
	let md = T.startHere(rs, { now: NOW, layout: "board" });
	assert.match(md, /^> \[!zm-board\] ▶️ 從這裡開始\n>\n> > \[!zm-reading\] 繼續閱讀（1）\n> > - \[\[Zotero\/Reading\|Reading\]\] · 2024 · RCT\n>\n> > \[!zm-appraisal\] 待核對的評讀（2）\n/);
	assert.match(md, /> > \[!zm-inbox\] 最近 14 天加入（1）\n> > - \[\[Zotero\/Waiting\|Waiting\]\]/);
	assert.doesNotMatch(md, /Checked\]\]/, "a verified appraisal isn't listed");
	// Nothing 閱讀中: the newest 待讀 instead; classic: headings and lists
	let classic = T.startHere([rs[1]], { now: NOW, layout: "classic" });
	assert.match(classic, /^## ▶️ 從這裡開始\n\n\*\*下一篇讀這個（1）\*\*\n- \[\[Zotero\/Waiting\|Waiting\]\]/);
	assert.equal(T.startHere([], { now: NOW }), "");
});

test("證據地圖 canvas: the topic page on top, a coloured group per direction, a card per paper; the user's canvas stays", () => {
	let topic = T.groupTopics(falls())[0];
	let json = T.evidenceCanvas(topic, { now: NOW, topicFile: "Zotero/主題/碩論／跌倒.md" });
	let c = JSON.parse(json);
	assert.equal(c.nodes[0].file, "Zotero/主題/碩論／跌倒.md");
	let groups = c.nodes.filter(n => n.type === "group");
	assert.deepEqual(groups.map(g => [g.label, g.color]), [["有效（3）", "4"], ["無差異（1）", "5"], ["未判定（1）", undefined]]);
	assert.equal(c.edges.length, 3);
	let cards = c.nodes.filter(n => n.id.startsWith("zm-paper-"));
	assert.equal(cards.length, 5);
	assert.match(cards[0].text, /^\*\*\[\[Zotero\/D\|D\]\]\*\* \(2024\)\nRCT · N = 30 · CEBM 1 · 待讀\nI：多因子介入\nO：跌倒發生率$/, "best evidence first");
	assert.ok(c.nodes.every(n => n.id.startsWith("zm-")));
	assert.equal(T.canvasIsOurs(json), true);
	assert.equal(T.canvasIsOurs(null), true);
	assert.equal(T.canvasIsOurs(JSON.stringify({ nodes: [...c.nodes, { id: "a1b2", type: "text" }] })), false);
	assert.equal(T.canvasIsOurs("{ broken"), false);
});

test("主題搜尋機器人 on the topic page (a button with what waits) and on the home page (從這裡開始)", () => {
	let topic = T.groupTopics(falls())[0];
	let s = T.topicStats(topic, { now: NOW });
	let bot = { path: "碩論/跌倒", name: "跌倒", link: "Zotero/50 新文獻/跌倒 搜尋機器人", pending: 12, high: 3, imported: 0 };
	let board = T.topicSection(topic, s, { now: NOW, layout: "board", homeLink: "Zotero/首頁", bot });
	assert.match(board, /\n> \[!zm-links\] 前往\n> \[\[Zotero\/首頁\|🏠 首頁\]\] · \[\[Zotero\/50 新文獻\/跌倒 搜尋機器人\|🤖 搜尋機器人（待看 12 · ⭐⭐⭐ 3）\]\]\n/);
	let classic = T.topicSection(topic, s, { now: NOW, layout: "classic", homeLink: "Zotero/首頁", bot: Object.assign({}, bot, { high: 0 }) });
	assert.match(classic, /\n> ← \[\[Zotero\/首頁\|首頁\]\] · \[\[Zotero\/50 新文獻\/跌倒 搜尋機器人\|🤖 搜尋機器人（待看 12）\]\]\n/);
	// Home: bots with papers waiting, the most high-scoring first; none waiting → no card
	let bots = [Object.assign({}, bot, { high: 1 }), { path: "壓傷", name: "壓傷", link: "Zotero/50 新文獻/壓傷 搜尋機器人", pending: 4, high: 2 },
		{ path: "睡眠", name: "睡眠", link: "x", pending: 0, high: 0 }];
	let md = T.startHere([], { now: NOW, layout: "board", bots });
	assert.equal(md, "> [!zm-board] ▶️ 從這裡開始\n>\n> > [!zm-inbox] 🤖 搜尋機器人的新候選（16 篇）\n"
		+ "> > - [[Zotero/50 新文獻/壓傷 搜尋機器人|壓傷]] · 待看 4 篇 · ⭐⭐⭐ 2\n> > - [[Zotero/50 新文獻/跌倒 搜尋機器人|碩論/跌倒]] · 待看 12 篇 · ⭐⭐⭐ 1");
	assert.equal(T.startHere([], { now: NOW, layout: "board", bots: [bots[2]] }), "");
	assert.match(T.homeSection({ now: NOW, layout: "board", stats: null, entries: [], bots }), /🤖 搜尋機器人的新候選（16 篇）/);
});

test("缺口論證卡 on the topic page: 研究缺口與下一步 lists the arguable gaps with each card's status (both layouts); without them the page is as before", () => {
	const G = require("../content/gap-cards.js");
	let topic = T.groupTopics(falls())[0];
	let s = T.topicStats(topic, { now: NOW });
	let gaps = G.arguableGaps(s, topic, { maxPairs: 3 });
	let index = new Map([["碩論/跌倒\u0000pair:多因子介入×跌倒自我效能", { link: "Zotero/Reviews/缺口論證/跌倒 — 多因子介入 × 跌倒自我效能", label: "已確認不是漏找", gapLabel: "多因子介入 × 跌倒自我效能" }]]);
	let meta = { now: NOW, homeLink: "Zotero/首頁" };
	let classicLines = G.gapLines(gaps, index, { layout: "classic", collection: topic.path });
	let classic = T.topicSection(topic, s, Object.assign({ layout: "classic", gapCards: classicLines }, meta));
	let steps = classic.indexOf("## 🕳️ 研究缺口與下一步");
	let cards = classic.indexOf("**🧭 缺口論證卡**（只列可以論證的缺口：還沒有研究的「介入 × 結果」組合、有 RCT 卻沒有系統性回顧）");
	assert.ok(steps > 0 && cards > steps && cards < classic.indexOf("### 🗺️ 證據缺口地圖"), "after the steps, before the gap map");
	assert.ok(classic.includes("\n- 多因子介入 × 跌倒自我效能：[[Zotero/Reviews/缺口論證/跌倒 — 多因子介入 × 跌倒自我效能|已確認不是漏找]]\n"));
	assert.ok(classic.includes("\n- 有 RCT 但沒有系統性回顧：還沒有卡片\n"));
	assert.ok(classic.includes("\n\n建立卡片：在 Zotero 分類「跌倒」上按右鍵 → ZotMax ▸ 缺口論證卡（目前分類）…\n\n### 🗺️ 證據缺口地圖"));
	let board = T.topicSection(topic, s, Object.assign({ layout: "board", gapCards: G.gapLines(gaps, index, { layout: "board", collection: topic.path }) }, meta));
	assert.match(board, /> > - \*\*\d+ 篇待讀\*\*。\n>\n> > \[!zm-next\|wide\] 🧭 缺口論證卡（3）\n> > 只列可以論證的缺口：/);
	assert.ok(board.includes("\n> > - 多因子介入 × 跌倒自我效能：[[Zotero/Reviews/缺口論證/跌倒 — 多因子介入 × 跌倒自我效能|已確認不是漏找]]\n"));
	assert.ok(board.includes("\n> >\n> > 建立卡片：在 Zotero 分類「跌倒」上按右鍵"));
	assert.ok(board.indexOf("🧭 缺口論證卡（3）") < board.indexOf("## 🗺️ 證據缺口地圖"));
	// Off (no lines): exactly the page without them
	for (let layout of ["classic", "board"]) {
		let off = T.topicSection(topic, s, Object.assign({ layout }, meta));
		assert.equal(T.topicSection(topic, s, Object.assign({ layout, gapCards: "" }, meta)), off);
		assert.doesNotMatch(off, /缺口論證卡/);
	}
	assert.equal(T.gapCardsOn(), false, "no ZB.gapCards in Node: off");
});

// ---------- 0.44.0: 群島地圖 (planetMap), 每週任務 (weeklyQuests) and the outline (planet.outline) apart ----------
// writeAll over a temp vault; test/fixtures/planet-0.43.0.json is what 0.43.0 wrote for the same notes (planet on,
// 指導教授會議 on), made with this harness from the 0.43.0 sources.

const PLANET_TEMPLATE = "<html><script>\nwindow.PLANET = /*ZOTMAX_DATA*/null;\n</script></html>";
let splitKey = 1;

function splitNote(title, { col, status = "待讀", level, design = "RCT", i = "", o = "", dir = "", ai = true, verified, added = "2026-09-01T00:00:00Z" } = {}) {
	let full = { title, creators: [{ lastName: "Wu", firstName: "Li", creatorType: "author" }], year: "2023", libraryPath: "library", key: `S${splitKey++}`,
		collections: [].concat(col), itemType: "journalArticle", dateAdded: added, fullTextStatus: "ok", doi: "10.5555/s" };
	let opts = ai ? Object.assign({ study: Object.assign({ study_design: design, evidence_level: level, intervention: i, outcomes: o, sample_size: 60 }, dir ? { effect_direction: dir } : {}), aiModel: "m", aiGeneratedAt: "2026-09-02T00:00:00Z" },
		verified ? { appraisal: { verified: true, tool: "CASP", overall: "納入" } } : {}) : {};
	let fm = Object.assign(core.managedFrontmatter(full, opts), { status });
	return d.noteRecord(core.splitFrontmatter(core.buildFrontmatter(fm, null)).frontmatter, `Zotero/${title}.md`);
}

// 碩論 is a planet (跌倒, 衛教; 跌倒/居家 is a collection inside an island), EBP 報告 a plain topic
function splitRecords() {
	splitKey = 1;
	return [
		splitNote("A", { col: "碩論/跌倒", status: "已讀", level: "1", i: "運動訓練", o: "跌倒發生率、平衡能力", dir: "有效", verified: true }),
		splitNote("B", { col: "碩論/跌倒", level: "2", i: "運動訓練", o: "平衡能力", dir: "有效" }),
		splitNote("C", { col: "碩論/跌倒/居家", status: "閱讀中", level: "2", i: "居家運動", o: "跌倒發生率", dir: "無差異" }),
		splitNote("D", { col: "碩論/衛教", status: "已引用", level: "2", i: "衛教", o: "跌倒自我效能", dir: "有效", added: "2026-10-20T08:00:00Z" }),
		splitNote("E", { col: "碩論/衛教", level: "3", design: "cohort", i: "衛教", o: "跌倒自我效能" }),
		splitNote("F", { col: "碩論/衛教", ai: false }),
		splitNote("G", { col: "EBP 報告", status: "已讀", level: "3", i: "多因子介入", o: "跌倒發生率", dir: "有效" }),
	];
}

/**
 * Since 1.1.0 a page (.md) whose second run changed only its times keeps the first run's bytes (design 1.1.0 §3.2);
 * the fixtures were written when every page was rewritten (Canvas files already kept theirs). Read the first run's times as the second's, so the rest of a
 * kept page still has to match the fixture byte for byte (a page that really changed has the second run's times anyway).
 */
function dayTwo(text) {
	return text.split("2026-10-21T09:00:00.000Z").join("2026-10-22T09:00:00.000Z").split("2026-10-21 09:00").join("2026-10-22 09:00");
}

/**
 * Since 1.1.0 the map's island log holds dates ({"day":"2026-10-20"}) and the page labels them when it opens (今天／昨天／
 * M/D, planet.js dayLabel); the fixtures hold the labels of the day they were built. The map as it shows on the day of
 * the last run (lastRun: its ISO time, UTC like the fixtures). With dates in it the map no longer changes at midnight, so
 * like a page it keeps the first run's time (generated, note): read through dayTwo too.
 */
function mapAsShown(text, lastRun) {
	return text.replace(/\{"day":"(\d{4}-\d{2}-\d{2})"\}/g, (all, day) => JSON.stringify({ day: P.dayLabel(day, lastRun.slice(0, 10)) }));
}

/**
 * Run writeAll twice (a day apart) over a fresh vault with these prefs and switches; every file written (vault path
 * replaced) and the planet prefs. switches: feature id → on; an id not listed throws like an unknown feature.
 */
async function runSplit({ prefs = {}, switches = {}, structure = "organized", layout = "board", zb = {}, app, seed,
	days = ["2026-10-21T09:00:00Z", "2026-10-22T09:00:00Z"], recordsFor = () => splitRecords(), after = () => {} } = {}) {
	let vault = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-split-"));
	if (seed) seed(vault);
	// The fixture was written in UTC (the pages show local times)
	let tz = process.env.TZ;
	process.env.TZ = "UTC";
	let store = Object.assign({}, prefs);
	let errors = [];
	let saved = { Zotero: globalThis.Zotero, IOUtils: globalThis.IOUtils, PathUtils: globalThis.PathUtils, ZB: globalThis.ZB };
	globalThis.Zotero = {
		Prefs: { get: k => store[k.replace("extensions.zotero-bridge.", "")], set: (k, v) => { store[k.replace("extensions.zotero-bridge.", "")] = v; } },
		logError: e => errors.push(e), debug: () => {},
	};
	globalThis.IOUtils = {
		exists: async p => fs.existsSync(p),
		readUTF8: async p => fsp.readFile(p, "utf8"),
		writeUTF8: async (p, t) => fsp.writeFile(p, t, "utf8"),
		makeDirectory: async p => fsp.mkdir(p, { recursive: true }),
		getChildren: async p => (await fsp.readdir(p)).map(n => path.join(p, n)),
		stat: async p => ({ type: (await fsp.stat(p)).isDirectory() ? "directory" : "regular" }),
	};
	globalThis.PathUtils = { join: (...p) => path.join(...p), filename: p => path.basename(p), parent: p => path.dirname(p) };
	globalThis.ZB = Object.assign({
		main: { makeNotesDir: dir => IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true }) },
		planet: P,
		features: {
			isEnabled: (id) => {
				if (!(id in switches)) throw new Error(`Unknown feature: ${id}`);
				return switches[id];
			},
		},
	}, zb);
	P.runtime.template = () => PLANET_TEMPLATE;
	let settings = Object.assign({ vaultPath: vault, structure, defaults: { obsidianFolder: "Zotero" } }, app ? { app } : {});
	let results = [];
	try {
		for (let [k, day] of days.entries()) {
			let records = recordsFor(k);
			let now = new Date(day);
			results.push(await T.writeAll(settings, { records, stats: d.aggregate(records, now), reviews: [], latestReport: "", layout, aliases: new Map(), now }));
			after(vault, k);
		}
	}
	finally {
		Object.assign(globalThis, saved);
		delete P.runtime.template;
		if (tz === undefined) delete process.env.TZ;
		else process.env.TZ = tz;
	}
	let files = {};
	let walk = (dir) => {
		for (let name of fs.readdirSync(dir).sort()) {
			let p = path.join(dir, name);
			if (fs.statSync(p).isDirectory()) walk(p);
			else {
				let text = fs.readFileSync(p, "utf8").split(vault).join("<VAULT>").split(path.basename(vault)).join("<VAULT_NAME>");
				files[path.relative(vault, p)] = /\.md$/.test(p) ? dayTwo(text) : /\.html$/.test(p) ? mapAsShown(dayTwo(text), days[days.length - 1]) : text;
			}
		}
	};
	walk(vault);
	let planetPrefs = Object.fromEntries(Object.entries(store).filter(([k]) => k.startsWith("planet.")));
	return { files, prefs: planetPrefs, errors, results: JSON.parse(JSON.stringify(results).split(vault).join("<VAULT>")) };
}
/** The fixtures' pages with the texts 1.5.2 changed on purpose: 無差異 as a conclusion, and what a count of papers doesn't say. */
function since152(fixture) {
	let change = text => text.split("僅 1 篇：無差異").join("僅 1 篇：未達統計顯著")
		.split("也不代表證據確定性高。寫進").join("也不代表證據確定性高。「無差異」是未達統計顯著，不等於證明沒有效；篇數多寡也不是結論。寫進")
		.split("\n> > AI 初判，不是 GRADE\n").join("\n> > AI 初判，不是 GRADE  \n> > 未達統計顯著，不等於證明沒有效；篇數多寡也不是結論\n");
	return Object.fromEntries(Object.entries(fixture).map(([name, c]) => [name, Object.assign({}, c,
		{ files: Object.fromEntries(Object.entries(c.files).map(([f, text]) => [f, change(text)])) })]));
}

const FIXTURE = since152(require("./fixtures/planet-0.43.0.json"));
// Switches every run shares (0.43.0's run had them so)
const BASE = { advisorMeeting: true, gapCards: false, topicBot: false, pico: false, grade: false };
const SPLIT_CASES = [
	{ name: "organized-board", structure: "organized", layout: "board", home: "Zotero/00 首頁.md", planet: "Zotero/10 文獻/碩論/00 碩論 總覽.md",
		island: "Zotero/10 文獻/碩論/跌倒/00 跌倒 總覽.md", inner: "Zotero/10 文獻/碩論/跌倒/居家/00 居家 總覽.md",
		cards: "> [!zm-board] 🪐 星球：", outline: "> [!zm-ref]- 文獻探討大綱（依島）", afterOutline: "> [!zm-board] 證據\n",
		mine: "> [!zm-board] 🪐 我的星球", afterMine: "> [!zm-board] 主題（",
		quests: /> > \[!zm-next\|wide\] 🎯 本週任務[^\n]*\n(?:> > [^\n]*\n)*>\n/ },
	{ name: "flat-classic", structure: "flat", layout: "classic", home: "Zotero/首頁.md", planet: "Zotero/主題/碩論.md",
		island: "Zotero/主題/碩論／跌倒.md", inner: "Zotero/主題/碩論／跌倒／居家.md",
		cards: "## 🪐 星球：", outline: "### 📝 文獻探討大綱（依島）", afterOutline: "## 🧭 證據說什麼\n",
		mine: "## 🪐 我的星球", afterMine: "## 🗂️ 主題（",
		quests: /### 🎯 本週任務[^\n]*\n\n(?:- [^\n]*\n)+\n每週一換一批[^\n]*\n\n/ },
];
const MAP_FILE = /星球地圖\.html$|星球\.canvas$/;

/** text without the part from `from` up to (not including) `to`; both must be there. */
function without(text, from, to) {
	let i = text.indexOf(from);
	let j = text.indexOf(to, i);
	assert.ok(i >= 0 && j > i, `${from} … ${to}`);
	return text.slice(0, i) + text.slice(j);
}

test("群島地圖 and 每週任務 both on: every page, map, Canvas and pref byte-identical to 0.43.0 (also through the prefs while features.js lacks the ids)", async () => {
	for (let c of SPLIT_CASES) {
		let old = FIXTURE[c.name];
		for (let switches of [Object.assign({ planetMap: true, weeklyQuests: true }, BASE), BASE]) {
			let r = await runSplit({ switches, structure: c.structure, layout: c.layout });
			assert.deepEqual(r.errors, []);
			assert.deepEqual(Object.keys(r.files), Object.keys(old.files), c.name);
			for (let f of Object.keys(old.files)) assert.equal(r.files[f], old.files[f], `${c.name}: ${f}`);
			assert.deepEqual(r.prefs, old.prefs, c.name);
			assert.deepEqual(r.results[1].planets.map(p => p.path), ["碩論"]);
		}
	}
});

test("群島地圖 off: the planet's page keeps 0.43.0's 「📝 文獻探討大綱（依島）」 and loses the 🪐 cards; no map, Canvas, history or quests; 首頁 without 🪐 我的星球; 回到星球 without 開發度", async () => {
	for (let c of SPLIT_CASES) {
		let old = FIXTURE[c.name].files;
		// What an earlier run left in the prefs stays as it is
		let kept = { "planet.history": "{\"islands\":{\"碩論/跌倒\":10}}", "planet.quests": "{\"碩論\":{\"week\":\"2026-10-12\",\"items\":[]}}" };
		for (let r of [
			await runSplit({ prefs: Object.assign({}, kept), switches: Object.assign({ planetMap: false, weeklyQuests: true }, BASE), structure: c.structure, layout: c.layout }),
			await runSplit({ prefs: Object.assign({ "dashboard.planet": false }, kept), switches: BASE, structure: c.structure, layout: c.layout }),
		]) {
			assert.deepEqual(r.errors, []);
			assert.deepEqual(Object.keys(r.files), Object.keys(old).filter(f => !MAP_FILE.test(f)), `${c.name}: the same pages and evidence maps, no planet map or Canvas`);
			assert.deepEqual(Object.fromEntries(Object.entries(r.prefs).filter(([k]) => k in kept)), kept, "planet.history and planet.quests neither written nor cleared");
			assert.deepEqual(r.results[1].planets, []);
			let page = r.files[c.planet];
			assert.equal(page, without(old[c.planet], c.cards, c.outline), `${c.name}: the outline exactly as before, the rest of the page too`);
			assert.ok(page.includes(c.outline) && !page.includes("🪐") && !page.includes("🎯"), page);
			assert.equal(r.files[c.home], without(old[c.home], c.mine, c.afterMine), `${c.name}: 首頁 without 🪐 我的星球 (and its ☀️)`);
			assert.ok(!r.files[c.home].includes("☀️"));
			assert.match(old[c.island], /🪐 回到星球「碩論」（這座島 LV3 🏘️ 聚落）\]\]/);
			assert.equal(r.files[c.island], old[c.island].replace("（這座島 LV3 🏘️ 聚落）", ""), `${c.name}: the island links back, without 開發度`);
			assert.equal(r.files[c.inner], old[c.inner]);
			// Every other island page loses only its 開發度 too; the rest is as before
			for (let f of Object.keys(r.files).filter(f => ![c.planet, c.home].includes(f))) assert.equal(r.files[f], old[f].replace(/（這座島 LV\d [^）]+）\]\]/, "]]"), f);
		}
	}
});

test("群島地圖 on, 每週任務 off: the cards, map and Canvas without 🎯; no ☀️ 今天先做這件; planet.quests untouched, the island history kept", async () => {
	for (let c of SPLIT_CASES) {
		let old = FIXTURE[c.name].files;
		for (let r of [
			await runSplit({ switches: Object.assign({ planetMap: true, weeklyQuests: false }, BASE), structure: c.structure, layout: c.layout }),
			await runSplit({ prefs: { "feature.weeklyQuests": false }, switches: BASE, structure: c.structure, layout: c.layout }),
		]) {
			assert.deepEqual(r.errors, []);
			assert.deepEqual(Object.keys(r.files), Object.keys(old), c.name);
			assert.match(old[c.planet], c.quests);
			assert.equal(r.files[c.planet], old[c.planet].replace(c.quests, ""), `${c.name}: the planet's page without 🎯 本週任務`);
			let home = r.files[c.home];
			assert.ok(home.includes(c.mine) && !home.includes("☀️") && !home.includes("🎯"), home);
			assert.equal(r.files[c.island], old[c.island], "回到星球 with 開發度");
			let map = Object.keys(r.files).find(f => f.endsWith("星球地圖.html"));
			let data = JSON.parse(/window\.PLANET = (.*);\n<\/script>/.exec(r.files[map])[1]);
			assert.equal(data.quests, null);
			assert.ok(!data.tour.some(t => t.text.includes("本週任務")));
			assert.equal(r.prefs["planet.quests"], undefined, "no quests written");
			assert.ok(JSON.parse(r.prefs["planet.history"]).islands["碩論/跌倒"] >= 0, "the island history goes on");
		}
	}
});

test("planet.outline off: no 「📝 文獻探討大綱（依島）」 — with 群島地圖 the cards alone, without it no planet block at all", async () => {
	for (let c of SPLIT_CASES) {
		let old = FIXTURE[c.name].files;
		let on = Object.assign({ planetMap: true, weeklyQuests: true }, BASE);
		let r = await runSplit({ prefs: { "planet.outline": false }, switches: on, structure: c.structure, layout: c.layout });
		assert.deepEqual(r.errors, []);
		assert.equal(r.files[c.planet], without(old[c.planet], c.outline, c.afterOutline), c.name);
		for (let f of Object.keys(old).filter(f => f !== c.planet)) assert.equal(r.files[f], old[f], f);
		let bare = await runSplit({ prefs: { "planet.outline": false }, switches: Object.assign({}, on, { planetMap: false }), structure: c.structure, layout: c.layout });
		assert.deepEqual(bare.errors, []);
		assert.equal(bare.files[c.planet], without(old[c.planet], c.cards, c.afterOutline), `${c.name}: neither cards nor outline`);
	}
});

// ---------- 1.0.0: 研究專案頁 (project.js, feature projectPage) on the topic pages and 首頁 ----------
// test/fixtures/topics-0.44.0.json is what 0.44.0 wrote for the two layouts planet-0.43.0.json lacks (made with this
// harness from the 0.44.0 sources); with the two, every structure × layout.

const Pj = require("../content/project.js");
const FIXTURE_044 = since152(require("./fixtures/topics-0.44.0.json"));
const ALL_CASES = [
	{ name: "organized-board", structure: "organized", layout: "board", fixture: FIXTURE },
	{ name: "flat-classic", structure: "flat", layout: "classic", fixture: FIXTURE },
	{ name: "organized-classic", structure: "organized", layout: "classic", fixture: FIXTURE_044 },
	{ name: "flat-board", structure: "flat", layout: "board", fixture: FIXTURE_044 },
];
const ON = Object.assign({ planetMap: true, weeklyQuests: true }, BASE);

/** The facts a project page gets from gather() in Zotero (project.test covers gather): 跌倒 is screening, the rest writing. */
function stubFacts(path) {
	return {
		name: path.split("/").pop(), path, now: "2026-10-22T09:00:00.000Z",
		question: { card: true, question: true, pico: true, terms: 2 },
		search: { formal: 1, exploratory: 0, databases: ["PubMed", "CINAHL"], link: "", chase: null, validation: true },
		inbox: { bot: false },
		screen: path === "碩論/跌倒" ? { total: 3, decided: 1, waitingTA: [2, 3], waitingFT: [], included: 1, excluded: 0, prismaLink: "" } : { total: 1, decided: 1, waitingTA: [], included: 1 },
		read: { total: 1, aiMissing: [], read: 1, status: 1, appraised: 1, verified: 1, grade: 1 },
		write: { report: null, topicLink: "" },
	};
}

/** project.js with stubFacts for every collection path but 碩論/衛教 (no Zotero collection there: no block). */
function projectStub(calls) {
	return Object.assign({}, Pj, {
		enabled: () => true,
		collectionForPath: path => (path === "碩論/衛教" ? null : { path }),
		modelFor: async (c, ctx) => {
			calls.push([c.path, Object.keys(ctx).sort().join(",")]);
			return Pj.model(stubFacts(c.path), { isOn: () => true });
		},
	});
}

test("研究專案頁 off (or project.js loaded with the switch off or unknown): every page, map, Canvas and pref byte-identical to 0.44.0", async () => {
	for (let c of ALL_CASES) {
		let old = c.fixture[c.name];
		for (let switches of [Object.assign({ projectPage: false }, ON), ON]) {
			let r = await runSplit({ switches, structure: c.structure, layout: c.layout, zb: { project: Pj } });
			assert.deepEqual(r.errors, []);
			assert.deepEqual(Object.keys(r.files), Object.keys(old.files), c.name);
			for (let f of Object.keys(old.files)) assert.equal(r.files[f], old.files[f], `${c.name}: ${f}`);
		}
	}
	// A project.js that would give a block is never asked while the switch is off
	let calls = [];
	let r = await runSplit({ switches: Object.assign({ projectPage: false }, ON), zb: { project: Object.assign(projectStub(calls), { enabled: () => false }) } });
	assert.deepEqual(calls, []);
	assert.equal(r.files["Zotero/00 首頁.md"], FIXTURE["organized-board"].files["Zotero/00 首頁.md"]);
});

/** 首頁 without the 研究專案頁 parts: the 「🧭 目前：」 card lines (看板) or the 階段 column (classic). */
function homeWithoutProject(home, layout) {
	if (layout === "board") return home.replace(/ {2}\n> > 🧭 目前：[^\n]*?( {2})?\n/g, (m, br) => (br ? "  \n" : "\n"));
	let lines = home.split("\n");
	let at = lines.findIndex(l => l.startsWith("| 主題 | 篇數 |"));
	for (let k = at; k < lines.length && lines[k].startsWith("|"); k++) lines[k] = lines[k].replace(/\| [^|]*\|$|---\|$/, m => (m === "---|" ? "" : "|"));
	return lines.join("\n");
}

test("研究專案頁 on: 「🧭 研究專案：六個階段」 right after a topic page's links (classic: after the info) and before 主題總覽; 首頁 cards say 「🧭 目前：」 (classic: a 階段 column); nothing else changes", async () => {
	for (let c of ALL_CASES) {
		let old = c.fixture[c.name].files;
		let calls = [];
		let r = await runSplit({ switches: Object.assign({ projectPage: true }, ON), structure: c.structure, layout: c.layout, zb: { project: projectStub(calls) } });
		assert.deepEqual(r.errors, []);
		assert.deepEqual(Object.keys(r.files), Object.keys(old), c.name);
		assert.ok(calls.length && calls.every(([, keys]) => keys === "settings"), "gather gets the settings");
		for (let f of Object.keys(old).filter(f => f.endsWith(".md") && !/首頁\.md$/.test(f))) {
			let page = r.files[f];
			let topic = /^zotero_collection: "([^"]+)"$/m.exec(page)[1];
			if (topic === "碩論/衛教") {
				assert.equal(page, old[f], "no Zotero collection: no block");
				continue;
			}
			let block = Pj.markdownBlock(Pj.model(stubFacts(topic), { isOn: () => true }), { layout: c.layout });
			let at = page.indexOf(block);
			assert.ok(at > 0, `${c.name}: ${f}`);
			if (c.layout === "board") {
				assert.ok(block.startsWith("> [!zm-project] 🧭 研究專案：六個階段\n> 你現在在："), block);
				assert.ok(at > page.indexOf("> [!zm-links] 前往") && at < page.indexOf("> [!zm-board] 主題總覽"), f);
				assert.ok(page.slice(0, at).endsWith("\n\n") && page.slice(0, at - 2).split("\n").pop().startsWith("> [["), "right after the links");
			}
			else {
				assert.ok(block.startsWith("## 🧭 研究專案：六個階段\n\n你現在在："), block);
				assert.ok(at > page.indexOf("> [!info]") && at < page.indexOf("## 🧭 證據說什麼"), f);
				assert.ok(page.slice(at + block.length).startsWith("\n\n**"), "then the summary line");
			}
			assert.equal(page.replace(block + "\n\n", ""), old[f], `${c.name}: ${f} is the 0.44.0 page with the block`);
		}
		let homeFile = Object.keys(old).find(f => /首頁\.md$/.test(f));
		let home = r.files[homeFile];
		if (c.layout === "board") {
			assert.match(home, /> > \[!zm-topic\] \[\[[^\]]*\|跌倒\]\]\n(?:> > [^\n]*\n)*> > ➡️ [^\n]* {2}\n> > 🧭 目前：4 篩選 {2}\n> > 📁 碩論\n/);
			assert.match(home, /> > \[!zm-topic\] \[\[[^\]]*\|EBP 報告\]\]\n(?:> > [^\n]*\n)*> > ➡️ [^\n]* {2}\n> > 🧭 目前：6 寫作\n/);
			assert.doesNotMatch(home, /\|衛教\]\]\n(?:> > [^\n]*\n)*> > 🧭 目前/, "衛教 has no project");
		}
		else {
			assert.match(home, /\| 主題 \| 篇數 \| 已讀 \| 最強證據 \| 證據說什麼（AI 初判） \| 趨勢 \| 下一步 \| 階段 \|\n\|---\|:---:\|---\|:---:\|---\|---\|---\|---\|\n/);
			assert.match(home, /碩論／跌倒\]\] \| 2 \|[^\n]* \| 4 篩選 \|\n/);
			assert.match(home, /碩論／衛教\]\] \| 3 \|[^\n]* \| {2}\|\n/, "no project: an empty cell");
		}
		assert.equal(homeWithoutProject(home, c.layout), old[homeFile], `${c.name}: only the 研究專案頁 parts are new on 首頁`);
	}
});

test("a plain notes folder (settings.app \"folder\"): no 證據地圖 or 星球 Canvas written, one already there left alone; the pages without their Canvas links", async () => {
	for (let c of ALL_CASES) {
		let old = c.fixture[c.name].files;
		let canvases = Object.keys(old).filter(f => f.endsWith(".canvas"));
		let mine = canvases[0];
		let r = await runSplit({ switches: ON, structure: c.structure, layout: c.layout, app: "folder",
			seed: (vault) => {
				fs.mkdirSync(path.dirname(path.join(vault, mine)), { recursive: true });
				fs.writeFileSync(path.join(vault, mine), "{\"nodes\":[{\"id\":\"zm-info\"}]}");
			} });
		assert.deepEqual(r.errors, []);
		assert.deepEqual(Object.keys(r.files).filter(f => f.endsWith(".canvas")), [mine], `${c.name}: only the one that was there`);
		assert.equal(r.files[mine], "{\"nodes\":[{\"id\":\"zm-info\"}]}", "left alone (even one of ours)");
		assert.deepEqual(Object.keys(r.files).filter(f => !f.endsWith(".canvas")), Object.keys(old).filter(f => !f.endsWith(".canvas")), "the pages and the map");
		for (let f of Object.keys(r.files).filter(f => f.endsWith(".md"))) assert.doesNotMatch(r.files[f], /\.canvas[|\]]/, `${c.name}: ${f} links no Canvas`);
	}
});

test("1.1.0: writeAll a day and an hour later with no change rewrites no page (topic pages, 首頁, a stale page keep their bytes and mtime); a changed note → its page and 首頁 with the new time", async () => {
	let OLD = new Date("2000-01-01T00:00:00Z");
	for (let c of SPLIT_CASES) {
		let stalePage = c.structure === "flat" ? "Zotero/主題/舊分類.md" : "Zotero/10 文獻/舊分類/00 舊分類 總覽.md";
		let snaps = [];
		let r = await runSplit({
			switches: ON, structure: c.structure, layout: c.layout,
			days: ["2026-10-21T09:00:00Z", "2026-10-22T10:30:00Z", "2026-10-23T11:00:00Z"],
			seed: (vault) => {
				fs.mkdirSync(path.dirname(path.join(vault, stalePage)), { recursive: true });
				fs.writeFileSync(path.join(vault, stalePage), "---\ntype: \"topic\"\nzotero_collection: \"舊分類\"\nstudies: 3\n---\n\n# 舊分類\n\n%% zotero-bridge:start %%\n\nold\n\n%% zotero-bridge:end %%\n\n## ✍️ 我的筆記\n\n心得。\n");
			},
			// The third run: B in 碩論/跌倒 is read now
			recordsFor: k => (k < 2 ? splitRecords() : splitRecords().map(r => (r.title === "B" ? Object.assign({}, r, { status: "已讀" }) : r))),
			after: (vault, k) => {
				let snap = {};
				for (let f of fs.readdirSync(vault, { recursive: true }).map(String).filter(f => f.endsWith(".md")).sort()) {
					let p = path.join(vault, f);
					snap[f.split(path.sep).join("/")] = { text: fs.readFileSync(p, "utf8"), mtime: fs.statSync(p).mtimeMs };
					// Old enough that any write shows
					if (k === 0) fs.utimesSync(p, OLD, OLD);
				}
				snaps.push(snap);
			},
		});
		assert.deepEqual(r.errors, []);
		let [one, two, three] = snaps;
		assert.match(one[stalePage].text, /目前沒有文獻筆記（2026-10-21 09:00 檢查）/, `${c.name}: the stale page`);
		assert.match(one[c.island].text, /\nupdated: "2026-10-21T09:00:00.000Z"\n/);
		// +1 day +1.5 h, nothing new: every page as it was, not even touched
		assert.deepEqual(Object.keys(two), Object.keys(one), c.name);
		for (let f of Object.keys(one)) {
			assert.equal(two[f].text, one[f].text, `${c.name}: ${f} keeps its bytes`);
			assert.equal(two[f].mtime, OLD.getTime(), `${c.name}: ${f} not written`);
		}
		assert.equal(r.results[1].written, 0, `${c.name}: nothing counted as written`);
		// A real change: the island's page and 首頁 written with the new time; the other topic and the stale page kept
		assert.notEqual(three[c.island].text, one[c.island].text, `${c.name}: 跌倒 changed`);
		assert.match(three[c.island].text, /\nupdated: "2026-10-23T11:00:00.000Z"\n/);
		assert.match(three[c.island].text, /2026-10-23 11:00/);
		assert.notEqual(three[c.home].mtime, OLD.getTime(), `${c.name}: 首頁 written`);
		assert.match(three[c.home].text, /\nupdated: "2026-10-23T11:00:00.000Z"\n/);
		let ebp = Object.keys(one).find(f => /EBP 報告/.test(f) && !/證據地圖/.test(f));
		assert.ok(ebp, c.name);
		assert.equal(three[ebp].text, one[ebp].text, `${c.name}: ${ebp} kept`);
		assert.equal(three[ebp].mtime, OLD.getTime());
		assert.equal(three[stalePage].text, one[stalePage].text, `${c.name}: the stale page kept`);
		assert.ok(r.results[2].written >= 2, `${c.name}: ${r.results[2].written}`);
	}
});

test("1.1.0: writeAll says what it really rewrote — pages (topic pages, stale ones too) and homeWritten — for 更新研究儀表板's notice", async () => {
	let r = await runSplit({
		switches: ON, days: ["2026-10-21T09:00:00Z", "2026-10-22T10:30:00Z", "2026-10-23T11:00:00Z"],
		seed: (vault) => {
			let stale = path.join(vault, "Zotero/10 文獻/舊分類/00 舊分類 總覽.md");
			fs.mkdirSync(path.dirname(stale), { recursive: true });
			fs.writeFileSync(stale, "---\ntype: \"topic\"\nzotero_collection: \"舊分類\"\nstudies: 3\n---\n\n# 舊分類\n\n%% zotero-bridge:start %%\n\nold\n\n%% zotero-bridge:end %%\n");
		},
		recordsFor: k => (k < 2 ? splitRecords() : splitRecords().map(x => (x.title === "B" ? Object.assign({}, x, { status: "已讀" }) : x))),
	});
	assert.deepEqual(r.errors, []);
	let [one, two, three] = r.results;
	assert.equal(one.pages, one.topics + 1, "every topic page and the stale one");
	assert.equal(one.homeWritten, true);
	assert.deepEqual([two.pages, two.homeWritten, two.written], [0, false, 0]);
	// B (碩論/跌倒) read: its page, its planet's page (the island cards) and 首頁
	assert.ok(three.pages >= 2 && three.pages < three.topics, String(three.pages));
	assert.equal(three.homeWritten, true);
	assert.ok(three.written >= three.pages + 1);
});

/** Every file in the vault: { relative path: text }. */
function vaultFiles(vault) {
	let out = {};
	for (let f of fs.readdirSync(vault, { recursive: true }).map(String).sort()) {
		let p = path.join(vault, f);
		if (fs.statSync(p).isFile()) out[f.split(path.sep).join("/")] = fs.readFileSync(p, "utf8");
	}
	return out;
}

test("1.1.0: built at 23:50 and again at 00:10 the next day with the same notes, the 群島地圖 keeps its bytes (its log holds dates) and nothing is written", async () => {
	for (let c of SPLIT_CASES) {
		let snaps = [];
		let r = await runSplit({
			switches: ON, structure: c.structure, layout: c.layout, days: ["2026-10-21T23:50:00Z", "2026-10-22T00:10:00Z"],
			after: vault => snaps.push(vaultFiles(vault)),
		});
		assert.deepEqual(r.errors, []);
		let map = Object.keys(snaps[0]).find(f => f.endsWith("星球地圖.html"));
		assert.ok(map, c.name);
		assert.match(snaps[0][map], /"log":\[\{"day":"2026-10-20"\}/, `${c.name}: the date, not 「昨天」`);
		assert.deepEqual(Object.keys(snaps[1]), Object.keys(snaps[0]));
		for (let f of Object.keys(snaps[0])) assert.equal(snaps[1][f], snaps[0][f], `${c.name}: ${f} keeps its bytes`);
		assert.deepEqual([r.results[1].written, r.results[1].maps, r.results[1].pages], [0, 0, 0], c.name);
	}
});

test("1.1.0: a 群島地圖 or 星球 Canvas rewritten counts in written (and maps), not as a page — 更新研究儀表板's notice says something changed", async () => {
	for (let c of SPLIT_CASES) {
		let gone = [];
		let r = await runSplit({
			switches: ON, structure: c.structure, layout: c.layout, days: ["2026-10-21T09:00:00Z", "2026-10-22T10:30:00Z", "2026-10-23T11:00:00Z"],
			after: (vault, k) => {
				// After the first run the map is deleted, after the second the Canvas: each comes back, nothing else changes
				let files = Object.keys(vaultFiles(vault));
				let f = k === 0 ? files.find(x => x.endsWith("星球地圖.html")) : k === 1 ? files.find(x => x.endsWith(" 星球.canvas")) : null;
				if (f) {
					fs.rmSync(path.join(vault, f));
					gone.push(f);
				}
			},
		});
		assert.deepEqual(r.errors, []);
		assert.equal(gone.length, 2, c.name);
		let [, two, three] = r.results;
		assert.deepEqual([two.written, two.maps, two.pages, two.homeWritten], [1, 1, 0, false], `${c.name}: the map`);
		assert.deepEqual([three.written, three.maps, three.pages, three.homeWritten], [1, 0, 0, false], `${c.name}: the Canvas`);
	}
});

test("1.1.0: the stamp patterns match only the header's stamp — a paper title with 「 · <time> 更新」 or 「於 <time> 產生」 in it is content (its change rewrites the page)", async () => {
	// Short enough that no list cuts them: the time-like words are the only difference
	let titles = { A: s => `Falls 3 篇 · ${s} 更新`, B: s => `Falls 於 ${s} 產生` };
	for (let c of SPLIT_CASES) {
		let snaps = [];
		let r = await runSplit({
			switches: ON, structure: c.structure, layout: c.layout, days: ["2026-10-21T09:00:00Z", "2026-10-22T10:30:00Z"],
			// A's title (the same note, the same link) changes only in its time-like words
			recordsFor: k => splitRecords().map(x => (titles[x.title] ? Object.assign({}, x, { title: titles[x.title](k ? "2025-01-02 11:00" : "2025-01-01 10:00") }) : x)),
			after: vault => snaps.push(vaultFiles(vault)),
		});
		assert.deepEqual(r.errors, []);
		let pages = [];
		for (let t of Object.values(titles)) {
			let on = Object.keys(snaps[0]).filter(f => f.endsWith(".md") && snaps[0][f].includes(t("2025-01-01 10:00")));
			assert.ok(on.length >= 1, c.name);
			for (let f of on) {
				// (本週任務 keeps the title it was picked with all week)
				assert.ok(snaps[1][f].includes(t("2025-01-02 11:00")), `${c.name}: ${f} shows the new title`);
			}
			pages.push(...on);
		}
		assert.ok(r.results[1].pages >= 1, `${c.name}: ${r.results[1].pages}`);
		// The pages the titles are not on keep their bytes (only their header stamps differ)
		for (let f of Object.keys(snaps[0]).filter(x => x.endsWith(".md") && !pages.includes(x) && !snaps[0][x].includes("Falls "))) {
			assert.equal(snaps[1][f], snaps[0][f], `${c.name}: ${f} kept`);
		}
	}
});
