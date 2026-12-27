// PICO 問題卡 and PICO 表 (content/pico.js), the pure parts: cards (normalizing, question types, the composed
// sentence, the 聚焦檢查 rules, the search string through search-links.js, the card as Markdown), the word match of a
// paper against the card, table rows from AI-note data and a verified form, the Markdown, CSV, HTML and clipboard
// versions, the managed note with its frontmatter, file names and the dialog text; the 檢索詞表 (vocab.js) on the card
// and in the note; ⛔ for retracted items (retraction.js) in every version of the table.
const test = require("node:test");
const assert = require("node:assert/strict");

const P = require("../content/pico.js");

const CARD = {
	type: "treatment",
	p: "65 歲以上住院病人 older inpatients",
	i: "護理師主導運動 nurse-led exercise",
	c: "常規照護 usual care",
	o: "跌倒發生率 falls",
	t: "12 週",
	setting: "區域醫院內科病房",
	question: "在 65 歲以上住院病人中，護理師主導運動相較於常規照護，對跌倒發生率的效果如何？",
	notes: "次要結果：跌倒自我效能",
	updatedAt: "2026-10-13T01:02:03.000Z",
};

const STUDY = {
	study_design: "RCT", sample_size: 120, setting: "內科病房", country: "Taiwan",
	population: "65 歲以上住院病人", intervention: "護理師主導跌倒預防運動", comparison: "常規照護",
	outcomes: "跌倒發生率、跌倒自我效能", measures: ["Morse Fall Scale"],
	evidence_level: "2", jbi_level: "1.c", appraisal_tool: "CASP RCT", appraisal_overall: "納入",
};

const RECORD = {
	creators: [{ lastName: "Lee", firstName: "Anna", creatorType: "author" }, { lastName: "Chen", firstName: "Mei", creatorType: "author" }],
	title: "Exercise and falls: a randomized trial", year: "2021", publication: "Geriatric Nursing", doi: "10.1016/j.gerinurse.2021.01.001",
	uri: "zotero://select/library/items/ABCD1234",
};

const MD = "## 一句話摘要\n\n運動減少跌倒。\n\n## 主要結果\n\n- 跌倒率下降 30%（RR 0.70, 95% CI 0.55–0.89）\n- 自我效能提升\n\n## 結論\n\n有效。";

test("cards: normalized to trimmed strings and a known type; an empty card has no content", () => {
	let c = P.normalizeCard({ type: "bogus", p: "  老人  ", i: null, question: 12, extra: "x" });
	assert.equal(c.type, "treatment");
	assert.equal(c.p, "老人");
	assert.equal(c.i, "");
	assert.equal(c.question, "12");
	assert.equal("extra" in c, false);
	assert.equal(P.cardHasContent(c), true);
	assert.equal(P.cardHasContent(P.emptyCard()), false);
	assert.equal(P.cardHasContent(null), false);
	assert.deepEqual(P.TYPES.map(t => t.id), ["treatment", "diagnosis", "prognosis", "etiology", "meaning"]);
	assert.equal(P.fieldLabels({ type: "meaning" }).c, "情境（Co）");
	assert.equal(P.fieldLabels({ type: "diagnosis" }).i, "檢測／工具（I）");
	for (let t of P.TYPES) {
		for (let k of ["p", "i", "c", "o"]) {
			assert.ok(t.labels[k] && t.hints[k], `${t.id}.${k} has a label and a hint`);
		}
	}
});

test("terms: split at commas, slashes and and/or; brackets removed; placeholders and one-character bits dropped", () => {
	assert.deepEqual(P.terms("跌倒 falls, 自我效能／self-efficacy; （N/A）"), ["跌倒 falls", "自我效能", "self-efficacy"]);
	assert.deepEqual(P.terms("exercise and usual care or nothing"), ["exercise", "usual care", "nothing"]);
	assert.deepEqual(P.terms("未報告"), []);
	assert.deepEqual(P.terms(null), []);
});

test("composeQuestion: one sentence per question type from the elements; nothing without P and I", () => {
	assert.equal(P.composeQuestion(CARD), "在65 歲以上住院病人 older inpatients中，護理師主導運動 nurse-led exercise相較於常規照護 usual care，對跌倒發生率 falls的效果（12 週）如何？");
	assert.equal(P.composeQuestion({ type: "treatment", p: "老人", i: "運動" }), "在老人中，運動，對結果的效果如何？");
	assert.equal(P.composeQuestion({ type: "diagnosis", p: "急診病人", i: "Morse 量表", c: "實際跌倒紀錄", o: "跌倒高風險" }), "在急診病人中，Morse 量表相較於實際跌倒紀錄，診斷跌倒高風險的準確度如何？");
	assert.equal(P.composeQuestion({ type: "prognosis", p: "髖部骨折病人", i: "譫妄", o: "一年死亡率", t: "一年" }), "在髖部骨折病人中，有譫妄者，一年死亡率（一年）有何不同？");
	assert.equal(P.composeQuestion({ type: "etiology", p: "護理師", i: "輪班", c: "固定班", o: "睡眠障礙" }), "護理師暴露於輪班（相較於固定班），睡眠障礙的風險是否增加？");
	assert.equal(P.composeQuestion({ type: "meaning", p: "家屬", i: "末期照護決策", c: "加護病房" }), "家屬在加護病房中，對末期照護決策的經驗與感受為何？");
	assert.equal(P.composeQuestion({ type: "treatment", p: "老人" }), "");
});

test("checkCard: warns about missing elements and the sentence, hints about focus, English words and the setting; nothing on a full card", () => {
	let empty = P.checkCard(P.emptyCard());
	assert.deepEqual(empty.filter(f => f.level === "warn").map(f => f.field), ["p", "i", "o", "question"]);
	assert.ok(empty.some(f => f.field === "c" && f.level === "info"), "no comparison is a hint, not a warning");
	assert.ok(!empty.some(f => f.field === "search"), "no English hint while nothing is written");
	assert.deepEqual(P.checkCard(CARD), [], "a full card with English words passes");
	let zh = P.checkCard(Object.assign({}, CARD, { p: "老人", i: "運動", c: "運動", o: "跌倒、疼痛、睡眠、焦慮" }));
	assert.ok(zh.some(f => f.field === "p" && /只有幾個字/.test(f.text)));
	assert.ok(zh.some(f => f.field === "c" && f.level === "warn" && /一樣/.test(f.text)));
	assert.ok(zh.some(f => f.field === "o" && /有 4 個/.test(f.text)));
	assert.ok(zh.some(f => f.field === "search" && /沒有英文詞/.test(f.text)));
	let two = P.checkCard(Object.assign({}, CARD, { i: "運動 exercise, 衛教 education" }));
	assert.ok(two.some(f => f.field === "i" && /有 2 個/.test(f.text)), "two interventions on one card");
	let meaning = P.checkCard({ type: "meaning", p: "家屬", i: "決策經驗", c: "加護病房", question: "x" });
	assert.ok(!meaning.some(f => f.field === "o"), "a qualitative question needs no outcome");
	assert.ok(!meaning.some(f => f.field === "setting"));
	let noSetting = P.checkCard(Object.assign({}, CARD, { setting: "" }));
	assert.ok(noSetting.some(f => f.field === "setting" && f.level === "info"));
});

test("cardQuery: the card's P AND I AND O (and C) through search-links.js, English words and the fields as written", () => {
	let q = P.cardQuery(CARD);
	assert.equal(q.en, '"older inpatients" AND "nurse-led exercise" AND "usual care" AND falls');
	assert.match(q.all, /^65 歲以上住院病人 older inpatients AND 護理師主導運動 nurse-led exercise AND 常規照護 usual care AND 跌倒發生率 falls$/);
	assert.deepEqual(q.skipped, []);
	assert.equal(P.cardQuery(CARD, { includeC: false }).en, '"older inpatients" AND "nurse-led exercise" AND falls');
	assert.equal(P.cardQuery(P.emptyCard()), null);
	let zh = P.cardQuery({ p: "老人", i: "運動 exercise", o: "跌倒" });
	assert.equal(zh.en, "exercise");
	assert.deepEqual(zh.skipped, ["P（族群）", "O（結果）"]);
});

test("cardMarkdown: the question, a two-column table (labels by type), T and the setting when written, the search strings, the notes and the date", () => {
	let md = P.cardMarkdown(CARD, { heading: "## 本題 PICO", query: P.cardQuery(CARD) });
	assert.match(md, /^## 本題 PICO\n\n\*\*研究問題\*\*：在 65 歲以上住院病人中/);
	assert.match(md, /\| 要素 \| 內容 \|\n\|---\|---\|\n\| 問題類型 \| 治療／預防 \|\n\| 族群（P） \| 65 歲以上住院病人 older inpatients \|/);
	assert.match(md, /\| 時間（T） \| 12 週 \|\n\| 我的情境 \| 區域醫院內科病房 \|/);
	assert.match(md, /檢索式（英文詞）：`"older inpatients" AND "nurse-led exercise" AND "usual care" AND falls`  \n檢索式（原文詞彙）/);
	assert.match(md, /檢索式（原文詞彙）：`65 歲以上住院病人/);
	assert.match(md, /備註：次要結果：跌倒自我效能/);
	assert.match(md, /\*問題卡更新於 2026-10-13\*$/);
	let bare = P.cardMarkdown({ type: "meaning", p: "家屬" });
	assert.match(bare, /\*\*研究問題\*\*：（還沒寫問題句）/);
	assert.match(bare, /\| 情境（Co） \| （空白） \|/);
	assert.doesNotMatch(bare, /時間（T）|我的情境|檢索式|備註/);
	let piped = P.cardMarkdown({ p: "a | b", question: "x | y" });
	assert.match(piped, /a \\\| b/);
});

test("matchCard: a word match per element (terms, English words, Chinese bigrams); — without data; null without a card or data", () => {
	let m = P.matchCard(CARD, STUDY);
	assert.equal(m.p, "yes", "the Chinese term is contained");
	assert.equal(m.i, "yes", "護理師主導 shares bigrams");
	assert.equal(m.c, "yes");
	assert.equal(m.o, "yes", "跌倒發生率 is contained");
	assert.equal(m.text, "P✓ I✓ C✓ O✓");
	assert.equal(m.matched, 4);
	assert.equal(m.checked, 4);
	let other = P.matchCard(CARD, { population: "新生兒", intervention: "袋鼠式護理", comparison: null, outcomes: "體重" });
	assert.equal(other.text, "P？ I？ C— O？");
	assert.equal(other.matched, 0);
	let en = P.matchCard({ p: "older adults", i: "exercise programme", o: "falls" }, { population: "community-dwelling adults aged 65+", intervention: "a 12-week exercise class", outcomes: "rate of falls" });
	assert.equal(en.text, "P？ I✓ O✓", "stop words (adults) never match; exercise and falls do");
	assert.equal(P.matchField("住院病人", "65 歲以上住院病人"), "yes");
	assert.equal(P.matchField("跌倒", "跌倒發生率"), "yes", "a single bigram that is the whole term");
	assert.equal(P.matchField("老年人", "住院病人"), "no");
	assert.equal(P.matchField("老年人", "未報告"), "none");
	assert.equal(P.matchField("", "x"), "none");
	assert.equal(P.matchCard(null, STUDY), null);
	assert.equal(P.matchCard(CARD, null), null);
	assert.equal(P.matchCard(P.emptyCard(), STUDY), null);
});

test("tableRow: citation and fields from the record, the AI data and 主要結果; the appraisal status from a form; no data marked", () => {
	let r = P.tableRow({ record: RECORD, study: STUDY, md: MD, appraisal: { verified: true, status: "verified" }, link: "Zotero/Lee 2021", card: CARD });
	assert.equal(r.citation, "Lee & Chen, 2021");
	assert.equal(r.authors, "Lee, Anna; Chen, Mei");
	assert.equal(r.design, "RCT");
	assert.equal(r.sampleSize, "120");
	assert.equal(r.population, "65 歲以上住院病人");
	assert.equal(r.measures, "Morse Fall Scale");
	assert.equal(r.findings, "跌倒率下降 30%（RR 0.70, 95% CI 0.55–0.89）；自我效能提升");
	assert.equal(r.evidenceLevel, "2");
	assert.equal(r.jbiLevel, "1.c");
	assert.equal(r.appraisalStatus, "已核對");
	assert.equal(r.match.text, "P✓ I✓ C✓ O✓");
	assert.equal(r.link, "Zotero/Lee 2021");
	assert.equal(P.tableRow({ record: RECORD, study: STUDY, md: "", appraisal: null }).appraisalStatus, "AI 初評");
	assert.equal(P.tableRow({ record: RECORD, study: STUDY, md: "", appraisal: { verified: false, status: "human" } }).appraisalStatus, "評讀中");
	assert.equal(P.tableRow({ record: RECORD, study: Object.assign({}, STUDY, { appraisal_overall: null }), md: "", appraisal: { verified: false, status: "ai" } }).appraisalStatus, "");
	let none = P.tableRow({ record: { creators: [], title: "Untitled thing", year: "" }, study: null, md: "", card: CARD });
	assert.equal(none.hasData, false);
	assert.equal(none.citation, "Untitled thing, n.d.");
	assert.equal(none.match, null);
	assert.equal(none.findings, "");
});

function rows() {
	return P.sortRows([
		P.tableRow({ record: { creators: [{ lastName: "Wong", creatorType: "author" }], title: "No data yet", year: "2020", uri: "zotero://select/library/items/W" }, study: null, md: "", card: CARD }),
		P.tableRow({ record: RECORD, study: STUDY, md: MD, appraisal: { verified: true, status: "verified" }, link: "Zotero/Lee 2021", card: CARD }),
	]);
}

test("tableMarkdown: one row per study, wikilinks when asked, the 對照本題 column with a card, the no-data row marked", () => {
	let md = P.tableMarkdown(rows(), { links: true, match: true });
	let lines = md.split("\n");
	assert.equal(lines[0], "| 文獻 | 研究設計 | P 族群 | I 介入 | C 對照 | O 結果 | 主要結果 | 證據等級 | 評讀 | 對照本題 |");
	assert.equal(lines[2], "| [[Zotero/Lee 2021\\|Lee & Chen, 2021]] | RCT，N = 120 | 65 歲以上住院病人 | 護理師主導跌倒預防運動 | 常規照護 | 跌倒發生率、跌倒自我效能 | 跌倒率下降 30%（RR 0.70, 95% CI 0.55–0.89）；自我效能提升 | CEBM 2；JBI 1.c | 納入（CASP RCT） ［已核對］ | P✓ I✓ C✓ O✓ |");
	assert.equal(lines[3], "| Wong, 2020 | （沒有 AI 筆記的結構化資料） |  |  |  |  |  |  |  | — |");
	let plain = P.tableMarkdown(rows(), {});
	assert.doesNotMatch(plain, /對照本題|\[\[/);
	assert.equal(P.tableMarkdown([]), "（沒有可以列的文獻）");
});

test("tableCSV: a UTF-8 BOM, CRLF, every column, formulas defused", () => {
	let csv = P.tableCSV(rows().concat([P.tableRow({ record: { creators: [], title: "=SUM(A1)", year: "2001" }, study: null, md: "" })]));
	assert.ok(csv.startsWith("﻿文獻,作者,年份,標題,期刊,DOI,研究設計,樣本數,場域,國家,P 族群,I 介入,C 對照,O 結果,測量工具,主要結果,CEBM 證據等級,JBI 證據等級,評讀工具,評讀結果,評讀狀態,對照本題,撤稿,Zotero\r\n"));
	assert.match(csv, /\r\n"Lee & Chen, 2021","Lee, Anna; Chen, Mei",2021,Exercise and falls: a randomized trial,Geriatric Nursing,10\.1016\/j\.gerinurse\.2021\.01\.001,RCT,120,內科病房,Taiwan,65 歲以上住院病人,護理師主導跌倒預防運動,常規照護,跌倒發生率、跌倒自我效能,Morse Fall Scale,"跌倒率下降 30%（RR 0\.70, 95% CI 0\.55–0\.89）；自我效能提升",2,1\.c,CASP RCT,納入,已核對,P✓ I✓ C✓ O✓,,zotero:\/\/select\/library\/items\/ABCD1234\r\n/);
	assert.match(csv, /\r\n"'=SUM\(A1\), 2001",,2001,'=SUM\(A1\),/, "a cell starting with = gets a leading apostrophe (quoted when it also holds a comma)");
	assert.ok(csv.endsWith("\r\n"));
});

test("tableFragment and tableTSV: the card and the table as HTML for the clipboard (escaped), the legend, and tab-separated text", () => {
	let html = P.tableFragment(rows(), CARD);
	assert.match(html, /^<p><b>研究問題<\/b>：在 65 歲以上住院病人中/);
	assert.match(html, /<tr><td>族群（P）<\/td><td>65 歲以上住院病人 older inpatients<\/td><\/tr>/);
	assert.match(html, /<th>文獻<\/th><th>研究設計<\/th>.*<th>對照本題<\/th><\/tr>/);
	assert.match(html, /<td>Lee &amp; Chen, 2021<\/td><td>RCT，N = 120<\/td>/);
	assert.match(html, /<td>P✓ I✓ C✓ O✓<\/td>/);
	assert.match(html, /只是字詞比對/);
	let noCard = P.tableFragment(rows(), null);
	assert.doesNotMatch(noCard, /研究問題|對照本題|字詞比對/);
	assert.match(noCard, /AI 初填/);
	let tsv = P.tableTSV(rows(), CARD);
	assert.equal(tsv.split("\n")[0], "文獻\t研究設計\tP 族群\tI 介入\tC 對照\tO 結果\t主要結果\t證據等級\t評讀\t對照本題");
	assert.match(tsv, /\nLee & Chen, 2021\tRCT，N = 120\t65 歲以上住院病人/);
	let doc = P.tableHTML(rows(), CARD, { title: "跌倒：PICO 表", scopeName: "跌倒", date: "2026-10-13" });
	assert.match(doc, /^<!DOCTYPE html>\n<html lang="zh-TW">\n<head>\n<meta charset="utf-8">\n<title>跌倒：PICO 表<\/title>/);
	assert.match(doc, /<h1>跌倒：PICO 表<\/h1>\n<p>ZotMax 依「跌倒」的 2 篇文獻於 2026-10-13 產生/);
	assert.match(doc, /另存成 \.docx/);
});

test("noteSection (看板): the card as PICO cards with word matches and the search string, 文獻 cards, the table open, the rest folded", () => {
	let list = P.keywordSuggestions([["*Accidental Falls/prevention & control", "Exercise"], ["Accidental Falls", "Aged"]], CARD);
	let meta = { scopeName: "跌倒回顧", generatedAt: "2026-10-13T01:00:00.000Z", links: true, query: P.cardQuery(CARD), screened: null, layout: "board", keywords: list };
	let md = P.noteSection(rows(), CARD, meta);
	assert.ok(md.startsWith("> [!zm-meta]- 🧭 PICO 表 · 跌倒回顧 · 2 篇 · 2026-10-13 產生\n"), md.slice(0, 80));
	assert.match(md, /\n> \[!zm-board\] 本題 PICO\n> 研究問題：[^\n]+\n>\n> > \[!zm-pico\] 治療／預防\n> > - \*\*P\*\* /);
	assert.match(md, /> > \[!zm-chart\] 和問題卡有共同字詞（1 篇有資料）\n> > P 族群 [▰▱]{10} \d/);
	assert.match(md, /> > \[!zm-reading\|wide\] 檢索式\n> > - 英文詞：`/);
	assert.match(md, /\n> \[!zm-board\] 文獻\n> > \[!zm-kpi\] 文獻\n> > \*\*2 篇\*\* {2}\n> > 有 AI 研讀資料 1 篇\n/);
	assert.match(md, /> > \[!zm-chart\] 檢索詞建議（從這些文獻反推）\n> > Accidental Falls [▰▱]{6} 2/);
	assert.match(md, /\n\n## PICO 表（2 篇）\n\n\| 文獻 \| 研究設計 \|/, "the table open: the page's point");
	assert.match(md, /\n> \[!zm-meta\]- 怎麼讀「對照本題」\n> 「對照本題」只是字詞比對/);
	assert.match(md, /\n> \[!zm-ref\]- 檢索詞建議（完整）\n> 這些詞取自/);
	assert.match(md, /\n> \[!zm-ref\]- 沒有結構化資料的文獻（1）\n> - Wong, 2020\n/);
	assert.doesNotMatch(P.noteSection(rows(), null, meta), /本題 PICO|對照本題/, "no card: no card board");
});

test("noteSection and noteFrontmatter: the info callout, the card, the table, the legend, the no-data list; the frontmatter keys", () => {
	let meta = { scopeName: "跌倒回顧", generatedAt: "2026-10-13T01:00:00.000Z", uri: "zotero://select/library/collections/C1", csvPath: "Zotero/Reviews/跌倒回顧 PICO 表.csv",
		htmlPath: "Zotero/Reviews/跌倒回顧 PICO 表.html", links: true, query: P.cardQuery(CARD), screened: { included: 2, total: 5 }, title: "跌倒回顧：PICO 表", collectionKey: "library/collections/C1", path: "跌倒回顧" };
	let section = P.noteSection(rows(), CARD, meta);
	assert.match(section, /^> \[!info\] 由 ZotMax 依「跌倒回顧」的 2 篇文獻於 2026-10-13 產生；重新產生只會覆寫這個區塊。\n> 篩選已開始，所以只列全文納入的 2 篇（分類共 5 篇）。\n> Zotero：\[開啟\]\(zotero:\/\/select\/library\/collections\/C1\) · CSV：`Zotero\/Reviews\/跌倒回顧 PICO 表\.csv` · Word 版：`Zotero\/Reviews\/跌倒回顧 PICO 表\.html`\n> 欄位取自各篇 AI 筆記/);
	assert.match(section, /\n\n## 本題 PICO\n\n\*\*研究問題\*\*/);
	assert.match(section, /\n\n## PICO 表（2 篇）\n\n\| 文獻 \| 研究設計 \|/);
	assert.match(section, /\[\[Zotero\/Lee 2021\\\|Lee & Chen, 2021\]\]/);
	assert.match(section, /\n\n「對照本題」只是字詞比對/);
	assert.match(section, /\n\n## 沒有結構化資料的文獻\n\n- Wong, 2020\n\n這幾篇還沒有 AI 筆記/);
	let noCard = P.noteSection(rows(), null, Object.assign({}, meta, { screened: null, links: false }));
	assert.doesNotMatch(noCard, /本題 PICO|對照本題|篩選已開始|\[\[/);
	let fm = P.noteFrontmatter(rows(), CARD, meta);
	assert.equal(fm.type, "pico-table");
	assert.equal(fm.zotero_collection, "library/collections/C1");
	assert.equal(fm.pico_question, CARD.question);
	assert.equal(fm.pico_p, CARD.p);
	assert.equal(fm.studies, 2);
	assert.equal(fm.studies_without_data, 1);
	assert.equal(fm.pico_csv, meta.csvPath);
	assert.equal(fm.notion, "");
	assert.equal(P.noteFrontmatter(rows(), null, meta).pico_question, "");
	// The whole note: new, then rewritten with the user's part kept (screening.js buildReviewNote)
	let note = P.buildNote(null, fm, meta.title, section);
	assert.match(note, /^---\ntitle: "跌倒回顧：PICO 表"\ntype: "pico-table"\n/);
	assert.match(note, /\ntags:\n {2}- "PICO"\n---\n/);
	assert.match(note, /\n# 跌倒回顧：PICO 表\n\n%% zotero-bridge:start[^\n]*%%\n\n> \[!info\]/);
	assert.match(note, /\n%% zotero-bridge:end %%\n\n## ✍️ 我的筆記\n\n$/);
	let edited = note + "我自己的想法。\n";
	let again = P.buildNote(edited, Object.assign({}, fm, { studies: 3 }), meta.title, section.replace("2 篇文獻", "3 篇文獻"));
	assert.match(again, /\nstudies: 3\n/);
	assert.match(again, /3 篇文獻/);
	assert.match(again, /我自己的想法。\n$/);
});

test("fileNames and doneText", () => {
	assert.deepEqual(P.fileNames("跌倒回顧"), { base: "跌倒回顧 PICO 表", note: "跌倒回顧 PICO 表.md", csv: "跌倒回顧 PICO 表.csv", html: "跌倒回顧 PICO 表.html" });
	assert.equal(P.fileNames("").note, "選取的文獻 PICO 表.md");
	assert.equal(P.fileNames('A/B: "C"?').base, "A B C PICO 表");
	let t = P.doneText({ dir: "/vault/Zotero/Reviews", files: ["x.md", "x.csv"], items: 5, noData: 2, notionUrl: "https://notion.so/p", notionError: "", card: false });
	assert.match(t, /^已把 5 篇文獻整理成 PICO 表，寫到：\n\/vault\/Zotero\/Reviews\n\n檔案：x\.md、x\.csv\nNotion 頁面也更新了：https:\/\/notion\.so\/p\n⚠ 2 篇沒有 AI 筆記的結構化資料/);
	assert.match(t, /還沒有 PICO 問題卡/);
	assert.match(t, /「複製成表格」/);
	let err = P.doneText({ dir: "/d", files: ["x.md"], items: 1, noData: 0, notionUrl: "", notionError: "401", card: true });
	assert.match(err, /⚠ Notion 沒有寫入：401/);
	assert.doesNotMatch(err, /問題卡|沒有 AI 筆記/);
});

test("tagTerm and keywordSuggestions: subject terms from Zotero tags (MeSH qualifiers and stars dropped, workflow tags skipped), counted by paper, marked when the card has them", () => {
	assert.equal(P.tagTerm("*Accidental Falls/prevention & control"), "Accidental Falls");
	assert.equal(P.tagTerm("狀態/已讀"), "");
	assert.equal(P.tagTerm("篩選/納入"), "");
	assert.equal(P.tagTerm("zotero-bridge"), "");
	assert.equal(P.tagTerm("_todo"), "");
	assert.equal(P.tagTerm("Humans"), "", "MeSH check tags are not search terms");
	assert.equal(P.tagTerm("2021"), "");
	let tags = [
		["*Accidental Falls/prevention & control", "Exercise Therapy", "Humans", "狀態/已讀"],
		["Accidental Falls", "Exercise Therapy/methods", "Hospitalization"],
		["accidental falls", "Hospitalization", "Aged"],
		["Accidental Falls/statistics & numerical data", "Exercise Therapy", "Rare Term", "Accidental Falls"],
	];
	let list = P.keywordSuggestions(tags, CARD);
	assert.deepEqual(list.map(k => [k.term, k.papers]), [["Accidental Falls", 4], ["Exercise Therapy", 3], ["Hospitalization", 2]],
		"one count per paper, case folded; with four papers a term needs two");
	assert.ok(list.every(k => !k.inSearch));
	let withFalls = P.keywordSuggestions(tags, Object.assign({}, CARD, { o: "跌倒 accidental falls" }));
	assert.equal(withFalls.find(k => k.term === "Accidental Falls").inSearch, true);
	assert.equal(P.keywordSuggestions(tags.slice(0, 2), null).some(k => k.term === "Hospitalization"), true, "one paper is enough with fewer than four");
	assert.equal(P.keywordSuggestions(tags, CARD, { max: 1 }).length, 1);
	assert.deepEqual(P.keywordSuggestions([], CARD), []);
	// The PICO 表 note's section
	let md = P.keywordSection(list, 4, true);
	assert.match(md, /^## 🔎 檢索詞建議（從這些文獻反推）\n\n這些詞取自上面 4 篇文獻/);
	assert.match(md, /沒有打勾的 3 個/);
	assert.match(md, /\| 詞 \| 篇數 \| 已在問題卡 \|\n\|---\|:---:\|:---:\|\n\| Accidental Falls \| ▰▰▰▰▰▰ 4 \| {2}\|/);
	assert.doesNotMatch(P.keywordSection(list, 4, false), /已在問題卡 \|/);
	assert.equal(P.keywordSection([], 4, true), "");
	let section = P.noteSection(rows(), CARD, { scopeName: "跌倒回顧", generatedAt: "2026-10-13T01:00:00.000Z", keywords: list });
	assert.ok(section.indexOf("## 🔎 檢索詞建議") > section.indexOf("「對照本題」只是字詞比對"));
	assert.ok(section.indexOf("## 🔎 檢索詞建議") < section.indexOf("## 沒有結構化資料的文獻"));
	assert.doesNotMatch(P.noteSection(rows(), CARD, { scopeName: "跌倒回顧", generatedAt: "2026-10-13T01:00:00.000Z" }), /檢索詞建議/);
});

test("card mode: 臨床問題 by default (also for cards saved before modes), 論文／系統性回顧 when the card says so, kept once chosen", () => {
	assert.deepEqual(P.MODES.map(m => m.id), ["clinical", "review"]);
	assert.equal(P.emptyCard().mode, "clinical");
	assert.equal(P.normalizeCard(null).mode, "clinical");
	let old = Object.assign({}, CARD);
	delete old.mode;
	assert.equal(P.normalizeCard(old).mode, "clinical", "an old card without a mode");
	assert.equal(P.normalizeCard(Object.assign({}, old, { notes: "碩士論文：系統性文獻回顧與統合分析" })).mode, "review");
	assert.equal(P.normalizeCard(Object.assign({}, old, { question: "A scoping review of fall prevention" })).mode, "review");
	for (let question of ["運動介入對老人跌倒的後設分析", "出院準備服務的範疇回顧", "範圍界定回顧：照顧者需求"]) {
		assert.equal(P.normalizeCard(Object.assign({}, old, { question })).mode, "review", question);
	}
	// A clinical card's notes often mention finding a review; that alone does not make it a review card
	for (let notes of ["臨床：先查有沒有 Cochrane 的 systematic review", "先找 systematic review 再看 RCT", "碩士論文"]) {
		assert.equal(P.normalizeCard(Object.assign({}, old, { notes })).mode, "clinical", notes);
	}
	assert.equal(P.normalizeCard(Object.assign({}, old, { question: "這是非系統性回顧的臨床問題" })).mode, "clinical", "a negation is not a review");
	assert.equal(P.normalizeCard(Object.assign({}, old, { question: "not a systematic review" })).mode, "clinical");
	assert.equal(P.normalizeCard(Object.assign({}, old, { notes: "系統性回顧", mode: "clinical" })).mode, "clinical", "the user's choice wins");
	assert.equal(P.normalizeCard(Object.assign({}, old, { mode: "review" })).mode, "review");
	assert.equal(P.normalizeCard(Object.assign({}, old, { mode: "bogus" })).mode, "clinical");
	// Round trip through JSON (the pref) keeps it; the mode alone is not content
	assert.equal(P.normalizeCard(JSON.parse(JSON.stringify(P.normalizeCard({ mode: "review", p: "老人" })))).mode, "review");
	assert.equal(P.cardHasContent({ mode: "review" }), false);
	assert.equal(P.modeOf({ mode: "review" }).layerNote, "每一層都要查，並記下查了什麼");
	assert.equal(P.modeOf({}).layerNote, "這層找到可用的就可以停");
	assert.doesNotMatch(P.modeOf({ mode: "review" }).lead + P.modeOf({ mode: "review" }).layerNote, /停/, "a review never stops at a layer");
});

test("typeHelper: five yes/no questions, one per real question type, in the treatment → meaning order; text only", () => {
	let h = P.typeHelper();
	assert.equal(h.length, 5);
	assert.deepEqual(h.map(x => x.type), ["treatment", "diagnosis", "etiology", "prognosis", "meaning"]);
	let ids = new Set(P.TYPES.map(t => t.id));
	for (let x of h) {
		assert.ok(ids.has(x.type), x.type);
		assert.equal(x.label, P.TYPES.find(t => t.id === x.type).label);
		assert.match(x.ask, /？$/, "a yes/no question");
		assert.ok(x.why);
	}
});

test("parseGuidelineLinks: 「名稱|URL」 per line, http(s) only; malformed, duplicate and comment lines skipped", () => {
	let r = P.parseGuidelineLinks([
		"臺灣護理學會 | https://www.twna.org.tw/",
		"臺灣實證護理學會｜https://www.tebna.org.tw/search?q={q}",
		"# 我的註解",
		"",
		"壞的|ftp://x.org/",
		"腳本|javascript:alert(1)",
		"|https://noname.org/",
		"沒有分隔線 https://x.org/",
		"有空白|https://x.org/a b",
		"重複|https://www.twna.org.tw/",
	].join("\r\n"));
	assert.deepEqual(r.links, [
		{ name: "臺灣護理學會", url: "https://www.twna.org.tw/" },
		{ name: "臺灣實證護理學會", url: "https://www.tebna.org.tw/search?q={q}" },
	]);
	assert.equal(r.skipped, 6);
	assert.deepEqual(P.parseGuidelineLinks(undefined), { links: [], skipped: 0 });
	assert.deepEqual(P.parseGuidelineLinks(null).links, []);
	let many = Array.from({ length: 12 }, (_, k) => `站${k}|https://s${k}.org/`).join("\n");
	assert.equal(P.parseGuidelineLinks(many).links.length, 10, "at most ten");
});

test("searchLayers: 指引 → 摘要型資源 → 系統性回顧 → 單篇研究; P and I only for the top two; custom guideline pages; empty layers left out", () => {
	const sl = require("../content/search-links.js");
	let cfg = sl.normalizeConfig({});
	let build = (s, query) => sl.buildTarget(s, query, cfg);
	let q = P.cardQuery(CARD);
	assert.deepEqual(P.broadQuery(q), {
		en: '"older inpatients" AND "nurse-led exercise"',
		all: "65 歲以上住院病人 older inpatients AND 護理師主導運動 nurse-led exercise",
	});
	let links = P.parseGuidelineLinks("臺灣護理學會|https://www.twna.org.tw/\n實證護理|https://ebn.example.tw/s?kw={q}").links;
	let layers = P.searchLayers(q, cfg.sources, { build, guidelineLinks: links });
	assert.deepEqual(layers.map(l => l.id), ["guideline", "summary", "review", "study"]);
	assert.deepEqual(layers.map(l => l.label), ["指引", "摘要型資源", "系統性回顧", "單篇研究"]);
	let ids = l => layers.find(x => x.id === l).targets.map(t => t.id);
	assert.deepEqual(ids("guideline"), ["nice", "rnao", "gin", "tw-gov", "guideline-pdf", "pico-guideline-1", "pico-guideline-2"]);
	assert.deepEqual(ids("summary"), ["trip", "jbi", "uptodate"], "only summaries search-links already lists");
	assert.deepEqual(ids("review"), ["cochrane", "pubmed-sr"]);
	assert.deepEqual(ids("study"), ["pubmed", "cinahl", "scholar", "airiti", "ndltd"]);
	let t = (l, id) => layers.find(x => x.id === l).targets.find(x => x.id === id);
	assert.equal(t("guideline", "gin").url, "https://guidelines.ebmportal.com/?q=%22older%20inpatients%22%20AND%20%22nurse-led%20exercise%22", "guidelines: P and I only");
	assert.equal(layers[0].broad, true);
	assert.equal(layers[0].query, '"older inpatients" AND "nurse-led exercise"');
	assert.equal(layers[0].queryAll, P.broadQuery(q).all, "臺灣政府 and the user's pages get the words as written");
	assert.equal(layers[1].queryAll, "", "the summary sites take the English words only");
	assert.ok(layers.every(l => l.note === ""));
	assert.equal(t("review", "pubmed-sr").query, `(${q.en}) AND systematic[sb]`, "reviews: the full string");
	assert.equal(t("study", "pubmed").url, sl.buildTarget(sl.findSource(cfg, "pubmed"), q.en, cfg).url);
	assert.equal(t("study", "airiti").query, q.all, "Chinese sources get the words as written");
	// The user's pages: without {q} the page opens and the words are copied; with {q} they go into the URL
	let twna = t("guideline", "pico-guideline-1");
	assert.deepEqual([twna.name, twna.url, twna.copy, twna.query], ["臺灣護理學會", "https://www.twna.org.tw/", true, P.broadQuery(q).all]);
	assert.equal(t("guideline", "pico-guideline-2").url, `https://ebn.example.tw/s?kw=${sl.encodeQuery(P.broadQuery(q).all)}`);
	// English only: no Chinese sources; turned-off sources leave their layer out
	let en = P.cardQuery({ p: "older adults", i: "exercise", o: "falls" });
	let off = sl.normalizeConfig({ disabled: "trip jbi uptodate" });
	let enLayers = P.searchLayers(en, off.sources, { build: (s, x) => sl.buildTarget(s, x, off) });
	assert.deepEqual(enLayers.map(l => l.id), ["guideline", "review", "study"], "no summary layer without its sources");
	assert.deepEqual(enLayers[0].targets.map(x => x.id), ["nice", "rnao", "gin", "guideline-pdf"]);
	assert.deepEqual(enLayers[2].targets.map(x => x.id), ["pubmed", "cinahl", "scholar"]);
	assert.ok(enLayers.every(l => l.queryAll === "" && l.note === ""), "English only: one set of words, nothing missing");
	// P and I in Chinese only: the English guideline and summary sites have nothing to search; the layers stay, with a note
	let zh = P.cardQuery({ p: "老人", i: "運動", o: "falls" });
	let zhLayers = P.searchLayers(zh, cfg.sources, { build, guidelineLinks: links });
	assert.deepEqual(zhLayers.map(l => l.id), ["guideline", "summary", "review", "study"], "the top-down order stays visible");
	assert.deepEqual(zhLayers[0].targets.map(x => x.id), ["tw-gov", "guideline-pdf", "pico-guideline-1", "pico-guideline-2"]);
	assert.equal(zhLayers[0].note, "P、I 沒有英文詞，這層的英文資料庫未列出。");
	assert.deepEqual(zhLayers[1].targets, []);
	assert.equal(zhLayers[1].note, "P、I 沒有英文詞，這層的英文資料庫未列出。");
	assert.equal(zhLayers[2].note, "", "the full string has falls");
	// Only O written: the top layers fall back to the full string; nothing at all → no layers
	let onlyO = P.cardQuery({ o: "falls" });
	assert.equal(P.searchLayers(onlyO, cfg.sources, { build })[0].query, "falls");
	assert.deepEqual(P.searchLayers(null, cfg.sources), []);
	assert.deepEqual(P.LAYERS.map(l => l.id), ["guideline", "summary", "review", "study"]);
});

test("checkCard: qualitative questions get the qualitative terms and CINAHL; diagnosis questions hear that accuracy words usually stay out of the string", () => {
	let meaning = P.checkCard({ type: "meaning", p: "家屬 family caregivers", i: "末期照護決策 end-of-life decisions", c: "加護病房 ICU", question: "x" });
	let qual = meaning.find(f => /質性問題/.test(f.text));
	assert.ok(qual, JSON.stringify(meaning));
	assert.equal(qual.level, "info");
	assert.match(qual.text, /qualitative、interview\*、phenomenolog\*、grounded theory、focus group\*/);
	assert.match(qual.text, /CINAHL/);
	assert.match(qual.text, /Booth, 2016；Methley et al\., 2014/);
	let withTerms = P.checkCard({ type: "meaning", p: "family caregivers", i: "end-of-life decisions qualitative interview", c: "ICU", question: "x" });
	assert.ok(!withTerms.some(f => /質性問題/.test(f.text)), "already has qualitative words");
	let inNotes = P.checkCard({ type: "meaning", p: "stroke caregivers 照顧者", i: "caregiving experience", c: "home care", notes: "qualitative", question: "x" });
	assert.ok(inNotes.some(f => /質性問題/.test(f.text)), "the notes never reach the search string");
	assert.ok(!P.checkCard({ type: "meaning" }).some(f => /質性問題/.test(f.text)), "nothing written yet");
	assert.ok(!P.checkCard(CARD).some(f => /質性問題/.test(f.text)), "only for 意義／經驗");
	// Diagnosis: the test and the target condition are searched; accuracy words usually stay out
	let dxCard = { type: "diagnosis", p: "急診老人 older ED patients", i: "Morse Fall Scale", c: "實際跌倒 observed falls", o: "跌倒高風險 fall risk", setting: "急診", question: "x" };
	assert.deepEqual(P.checkCard(dxCard), [], "a complete diagnosis card can be all clear");
	let dx = P.checkCard(Object.assign({}, dxCard, { o: "跌倒高風險 fall risk, sensitivity, specificity" }));
	let o = dx.find(f => /診斷準確度/.test(f.text));
	assert.equal(o.level, "info");
	assert.equal(o.field, "o");
	assert.equal(o.text, "診斷準確度的問題：sensitivity、specificity 這類準確度的詞通常不放進檢索式，很多研究的標題和摘要不會寫，放進去容易漏掉研究；用檢測／工具（I）和要診斷的狀況（O）去找就好。");
	assert.equal(P.checkCard(Object.assign({}, dxCard, { c: "金標準的敏感度" })).find(f => /診斷準確度/.test(f.text)).field, "c");
	assert.ok(!P.checkCard({ type: "treatment", p: "x", o: "sensitivity" }).some(f => /診斷準確度/.test(f.text)), "only for diagnosis questions");
	assert.ok(!P.checkCard(CARD).some(f => /診斷準確度/.test(f.text)));
});

// ---------- 0.41.0: the 檢索詞表 (vocab.js) on the card, and ⛔ for retracted items ----------

const V = require("../content/vocab.js");

/** CARD with a 檢索詞表: the card's words, the MeSH heading for O ticked, a typed CINAHL heading. */
function vocabCard() {
	let v = V.seedVocab(CARD);
	v = V.applyMesh(v, "o", [{ concept: "falls", headings: [{ uid: "68000058", ui: "D000058", heading: "Accidental Falls", entryTerms: ["Falls, Accidental"] }] }]);
	v = V.toggle(v, "o", "mesh", 0, true);
	v = V.withTerm(v, "o", "cinahl", "Accidental Falls");
	return Object.assign({}, CARD, { vocab: v });
}

test("normalizeCard: keeps the 檢索詞表, drops an empty one; a card without one normalizes exactly as in 0.40.0; cardHasContent ignores it", () => {
	let old = P.normalizeCard(CARD);
	assert.deepEqual(Object.keys(old), ["type", "mode", "p", "i", "c", "o", "t", "setting", "question", "notes", "updatedAt"], "the 0.40.0 shape");
	assert.equal("vocab" in old, false);
	assert.equal("vocab" in P.normalizeCard(Object.assign({}, CARD, { vocab: { p: { zh: [], en: [] } } })), false, "an empty one is dropped");
	assert.equal("vocab" in P.normalizeCard(Object.assign({}, CARD, { vocab: "junk" })), false);
	let c = P.normalizeCard(vocabCard());
	assert.deepEqual(c.vocab.o.mesh.map(h => [h.heading, h.on]), [["Accidental Falls", true]]);
	assert.deepEqual(c.vocab.o.cinahl, [{ t: "Accidental Falls", on: true, verified: false }]);
	assert.deepEqual(P.normalizeCard(c), c, "stable");
	assert.equal(P.cardHasContent({ vocab: vocabCard().vocab }), false, "words in the 檢索詞表 alone are not a card");
	assert.ok(JSON.stringify(c).length < 2048, "small enough for pico.cards");
});

test("cardMarkdown: the keyword table only with opts.vocab and a ticked word, after the search strings; the PRISMA version (no opts.vocab) unchanged", () => {
	let card = vocabCard();
	let withTable = P.cardMarkdown(card, { heading: "## 本題 PICO", query: P.cardQuery(card), vocab: true });
	assert.match(withTable, /檢索式（原文詞彙）：`[^`]+`\n\n## 檢索詞表（方法章用）\n\n\| 要素 \| 中文關鍵字 \|/);
	assert.match(withTable, /\| O 結果 \| 跌倒發生率 \| falls \| Accidental Falls \| Accidental Falls（未核對） \| \[樂詞網\]\(https:\/\/terms\.naer\.edu\.tw\/search\/\?query_term=/);
	assert.match(withTable, /查證。\n\n備註：次要結果/, "the notes after the table");
	// What prismaSection writes (no opts.vocab): byte-identical to the card without a 檢索詞表
	assert.equal(P.cardMarkdown(card, { query: P.cardQuery(card) }), P.cardMarkdown(CARD, { query: P.cardQuery(CARD) }));
	assert.equal(P.cardMarkdown(CARD, { vocab: true }), P.cardMarkdown(CARD, {}), "no 檢索詞表: nothing added");
	let unticked = Object.assign({}, CARD, { vocab: V.toggle(V.toggle(V.seedVocab({ p: "老人 elderly" }), "p", "zh", 0, false), "p", "en", 0, false) });
	assert.doesNotMatch(P.cardMarkdown(unticked, { vocab: true }), /檢索詞表/, "nothing ticked: no table");
	// 意義／經驗: Co, with pico.js's labels
	let meaning = { type: "meaning", p: "家屬", i: "照顧經驗 caregiving", c: "加護病房" };
	meaning.vocab = V.seedVocab(meaning);
	assert.match(P.cardMarkdown(meaning, { vocab: true }), /\n\| Co 情境 \| 加護病房 \| — \|/);
});

test("noteSection: the keyword table under 本題 PICO (plain) and as a folded block after the 本題 PICO board (看板)", () => {
	let card = vocabCard();
	let meta = { scopeName: "跌倒回顧", generatedAt: "2026-12-02T01:00:00.000Z", links: false, query: P.cardQuery(card), screened: null };
	let plain = P.noteSection(rows(), card, meta);
	assert.match(plain, /\n\n## 本題 PICO\n\n[\s\S]*\n\n## 檢索詞表（方法章用）\n\n[\s\S]*\n\n## PICO 表（2 篇）/);
	let board = P.noteSection(rows(), card, Object.assign({}, meta, { layout: "board" }));
	assert.match(board, /\n> \[!zm-board\] 本題 PICO\n[\s\S]*\n\n> \[!zm-ref\]- 檢索詞表（方法章用）\n> \| 要素 \| 中文關鍵字 \|[\s\S]*\n\n> \[!zm-board\] 文獻\n/);
	assert.doesNotMatch(board, /## 檢索詞表/, "the fold has no heading of its own");
	assert.doesNotMatch(P.noteSection(rows(), CARD, meta), /檢索詞表/);
	assert.doesNotMatch(P.noteSection(rows(), CARD, Object.assign({}, meta, { layout: "board" })), /檢索詞表/);
});

function retractedRows() {
	return P.sortRows([
		P.tableRow({ record: Object.assign({}, RECORD, { retracted: true }), study: STUDY, md: MD, link: "Zotero/Lee 2021", card: CARD }),
		P.tableRow({ record: { creators: [{ lastName: "Wong", creatorType: "author" }], title: "No data yet", year: "2020", retracted: true }, study: null, md: "" }),
		P.tableRow({ record: { creators: [{ lastName: "Yu", creatorType: "author" }], title: "Fine", year: "2022" }, study: STUDY, md: "" }),
	]);
}

test("retracted items (retraction.js): tableRow carries it; ⛔ before the citation in Markdown (link text too), HTML and TSV and the no-data list; a 撤稿 CSV column", () => {
	assert.equal(P.tableRow({ record: RECORD, study: STUDY, md: "" }).retracted, false);
	let list = retractedRows();
	assert.deepEqual(list.map(r => [r.citation, r.retracted]), [["Lee & Chen, 2021", true], ["Wong, 2020", true], ["Yu, 2022", false]]);
	assert.equal(P.citeCell(list[0]), "⛔ Lee & Chen, 2021");
	assert.equal(P.citeCell(list[2]), "Yu, 2022");
	let md = P.tableMarkdown(list, { links: true }).split("\n");
	assert.match(md[2], /^\| \[\[Zotero\/Lee 2021\\\|⛔ Lee & Chen, 2021\]\] \| RCT/);
	assert.match(md[3], /^\| ⛔ Wong, 2020 \| （沒有 AI 筆記的結構化資料） \|/);
	assert.match(md[4], /^\| Yu, 2022 \|/);
	let html = P.tableFragment(list, null);
	assert.match(html, /<td>⛔ Lee &amp; Chen, 2021<\/td>/);
	assert.match(html, /<td>Yu, 2022<\/td>/);
	let tsv = P.tableTSV(list, null).split("\n");
	assert.match(tsv[1], /^⛔ Lee & Chen, 2021\t/);
	let csv = P.tableCSV(list).split("\r\n");
	let head = csv[0].replace(/^﻿/, "").split(",");
	assert.deepEqual(head.slice(-3), ["對照本題", "撤稿", "Zotero"]);
	assert.match(csv[1], /^"Lee & Chen, 2021",.*,已撤稿,zotero:\/\/select\/library\/items\/ABCD1234$/, "the citation itself stays plain in the CSV");
	assert.match(csv[3], /^"Yu, 2022",.*,,$/);
	assert.ok(P.CSV_COLUMNS.findIndex(([h]) => h === "撤稿") === P.CSV_COLUMNS.length - 2);
});

test("retracted items: the legend once, right after the table (看板: in the update fold), only when a row is retracted", () => {
	let meta = { scopeName: "跌倒回顧", generatedAt: "2026-12-02T01:00:00.000Z", links: false, query: null, screened: null };
	let legend = "⛔ 已撤稿：Zotero 的撤稿資料（Retraction Watch）標示這篇已撤稿。這篇在你的回顧裡要怎麼處理？";
	assert.equal(P.RETRACTION_LEGEND, legend);
	let plain = P.noteSection(retractedRows(), CARD, meta);
	assert.match(plain, /\n\| Yu, 2022 \|[^\n]*\n\n⛔ 已撤稿：Zotero 的撤稿資料（Retraction Watch）標示這篇已撤稿。這篇在你的回顧裡要怎麼處理？\n\n「對照本題」只是字詞比對/);
	assert.equal(plain.split(legend).length, 2, "once");
	assert.match(plain, /\n## 沒有結構化資料的文獻\n\n- ⛔ Wong, 2020\n/);
	assert.doesNotMatch(P.noteSection(rows(), CARD, meta), /⛔|已撤稿/);
	let board = P.noteSection(retractedRows(), CARD, Object.assign({}, meta, { layout: "board" }));
	assert.match(board, /^> \[!zm-meta\]- 🧭 PICO 表[^\n]*\n(?:> [^\n]*\n)*> ⛔ 已撤稿：Zotero 的撤稿資料/);
	assert.equal(board.split(legend).length, 2);
	assert.match(board, /\n> \[!zm-ref\]- 沒有結構化資料的文獻（1）\n> - ⛔ Wong, 2020\n/);
	assert.doesNotMatch(P.noteSection(rows(), CARD, Object.assign({}, meta, { layout: "board" })), /⛔|已撤稿/);
	// The module's own LEGEND when it is loaded
	globalThis.ZB = { retraction: { LEGEND: "LEGEND FROM retraction.js" } };
	try {
		assert.match(P.noteSection(retractedRows(), null, meta), /\n\nLEGEND FROM retraction\.js/);
	}
	finally {
		delete globalThis.ZB;
	}
});

test("mergeStored: the window's edits stay, the stored card's topic, words, ticks and Entry Terms come in; words without room are named", () => {
	let mesh = (on, entry) => ({ heading: "Accidental Falls", ui: "D000058", uid: "68000058", on, entryCount: 3, entry });
	let word = (t, on = true) => ({ t, src: "mine", on });
	let vocab = (en, m) => ({ o: { zh: [], en, mesh: m, cinahl: [] } });
	let opened = P.normalizeCard({ p: "病人", o: "跌倒", vocab: vocab([word("falls"), word("slip", false), word("trip")], [mesh(false, [])]) });
	let mine = P.normalizeCard({ p: "住院病人", o: "跌倒", vocab: vocab([word("falls", false), word("slip", false), word("own")], [mesh(false, [])]) });
	let stored = P.normalizeCard({ p: "病人", o: "跌倒率", topic: { text: "主題" }, vocab: vocab([word("falls"), word("slip"), word("trip"), word("new")], [mesh(true, [word("Slip and Fall")])]) });
	let { card, left } = P.mergeStored(mine, opened, stored);
	assert.deepEqual([card.p, card.o, card.topic.text, left], ["住院病人", "跌倒率", "主題", []]);
	assert.deepEqual(card.vocab.o.en.map(t => [t.t, t.on]), [["falls", false], ["slip", true], ["own", true], ["new", true]], "unticked or removed in the window stays so");
	assert.deepEqual([card.vocab.o.mesh[0].on, card.vocab.o.mesh[0].entry.map(t => t.t)], [true, ["Slip and Fall"]]);
	let full = P.normalizeCard({ vocab: vocab(Array.from({ length: 20 }, (_, k) => word(`w${k}`)), []) });
	assert.deepEqual(P.mergeStored(full, {}, stored).left, ["falls", "slip", "trip", "new"]);
	assert.deepEqual(P.mergeStored(P.emptyCard(), P.emptyCard(), stored).card, stored);
});
