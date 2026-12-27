// 草稿綜整健檢 (content/draft-check.js): paragraphs, Pandoc and plain-text APA citations, matching by citekey and first
// author + year, the five rules, finding ids, 忽略這一項 and the health note (pure)
const test = require("node:test");
const assert = require("node:assert/strict");
const dc = require("../content/draft-check.js");
const dashboard = require("../content/dashboard.js");

// Words that never appear in a 0.42.0 output (all parts, and L's own)
const BANNED = ["你不懂", "不懂", "錯誤", "答錯", "做錯", "不及格", "不合格", "分數", "改寫成", "建議改為", "應該寫成", "正確寫法"];

function clean(text) {
	for (let w of BANNED) assert.ok(!text.includes(w), `banned word ${w}`);
}

const keys = list => list.map(c => c.key);

// Literature notes as dashboard.noteRecord() reads them
function rec(name, f) {
	return dashboard.noteRecord(Object.assign({ title: name, zotero_key: `library/${name.toUpperCase()}` }, f), `Zotero/${name}.md`);
}

const RECORDS = [
	rec("wang2020", { authors: ["Wang, Xiaoming", "Li, Hua"], year: "2020", citekey: "wang2020", evidence_level: "3" }),
	rec("chen2019", { authors: ["Chen, Mei"], year: "2019", citekey: "chen2019", evidence_level: "2", appraisal_verified: "true" }),
	rec("lin2021", { authors: ["Lin, Da"], year: "2021", citekey: "lin2021", evidence_level: "1", appraisal_verified: "true" }),
	rec("wxm2021", { authors: ["王小明", "陳美玲"], year: "2021", evidence_level: "4" }),
	rec("cml2019", { authors: ["陳美玲", "林大明"], year: "2019" }),
	rec("mohw2020", { authors: ["衛生福利部"], year: "2020" }),
	rec("muller2018", { authors: ["Müller, Anna"], year: "2018", citekey: "muller2018", evidence_level: "1" }),
	// Two Lee 2022 papers: an APA 「Lee, 2022」 is ambiguous
	rec("lee2022a", { authors: ["Lee, Ann"], year: "2022", evidence_level: "4" }),
	rec("lee2022b", { authors: ["Lee, Bo"], year: "2022", evidence_level: "1", appraisal_verified: "true" }),
	rec("gone", { authors: ["Gone, A"], year: "2020", citekey: "gone2020", status: "已刪除" }),
];
const INDEX = dc.citeIndex(RECORDS);

test("extractCitations: Pandoc groups with locators, narrative keys, an email is not one", () => {
	let grouped = dc.extractCitations("研究顯示 [見 @wang2020, p. 3; @chen2019] 有效，[@wang2020] 也是。");
	assert.deepEqual(keys(grouped), ["@wang2020", "@chen2019"], "each key once per paragraph");
	assert.equal(grouped[0].kind, "pandoc");
	assert.equal(grouped[0].narrative, false);
	assert.equal(grouped[0].at, 8, "`at` of the first");
	let narrative = dc.extractCitations("@wang2020 指出跌倒下降；請寄信到 name@mail.com，或看 [@chen2019: 12]。");
	assert.deepEqual(keys(narrative), ["@wang2020", "@chen2019"]);
	assert.equal(narrative[0].narrative, true);
	assert.equal(narrative[1].narrative, false);
	assert.deepEqual(keys(dc.extractCitations("如 @lin2021. 所述")), ["@lin2021"], "a trailing . is trimmed");
	assert.deepEqual(keys(dc.extractCitations("@wang2020指出")), ["@wang2020"], "the key ends where the Han text starts");
	assert.deepEqual(keys(dc.extractCitations("見 [[wang@2020]] 和 [網頁](https://x.org/@wang) 與 [-@chen2019]")), ["@chen2019"], "wikilinks and links are not citations");
});

test("extractCitations: the APA forms, English and Chinese, parenthetical and narrative", () => {
	let one = (s, index) => dc.extractCitations(s, index).map(c => [c.kind, c.key, c.year, c.narrative]);
	assert.deepEqual(one("跌倒率下降 (Wang et al., 2020)。"), [["apa", "wang|2020", "2020", false]]);
	assert.deepEqual(one("(Wang & Li, 2020; Chen, 2019a)"), [["apa", "wang|2020", "2020", false], ["apa", "chen|2019a", "2019a", false]], "the 2019a letter stays in the key");
	assert.deepEqual(one("（王小明，2021；陳美玲、林大明，2019）"), [["apa", "王小明|2021", "2021", false], ["apa", "陳美玲|2019", "2019", false]]);
	assert.deepEqual(one("Wang et al. (2020) found fewer falls."), [["apa", "wang|2020", "2020", true]]);
	assert.deepEqual(one("Wang 等人（2020）指出運動有幫助。"), [["apa", "wang|2020", "2020", true]]);
	assert.deepEqual(one("王小明（2021）發現……"), [["apa", "王小明|2021", "2021", true]]);
	assert.deepEqual(one("王小明等人（2021）發現……"), [["apa", "王小明|2021", "2021", true]]);
	assert.deepEqual(one("Wang and Li (2020) 與 Chen (in press)"), [["apa", "wang|2020", "2020", true], ["apa", "chen|in press", "in press", true]]);
	assert.deepEqual(one("(Lin, n.d.)；（陳美玲，印刷中）"), [["apa", "lin|n.d.", "n.d.", false], ["apa", "陳美玲|印刷中", "印刷中", false]]);
	assert.deepEqual(one("(e.g., Chen, 2019, p. 4)"), [["apa", "chen|2019", "2019", false]], "a prefix and a page locator");
	// Not citations
	assert.deepEqual(one("（2020 年調查）顯示 (n = 120) 的樣本，於 (p < .05) 達顯著，民國109年（2020）。"), []);
	// A Han name glued to a verb: the library decides how long the name is
	assert.deepEqual(one("研究指出王小明（2021）"), [["apa", "王小明|2021", "2021", true]]);
	assert.deepEqual(one("近期衛生福利部（2020）的報告", INDEX), [["apa", "衛生福利部|2020", "2020", true]]);
	assert.deepEqual(one("近期衛生福利部（2020）的報告"), [["apa", "福利部|2020", "2020", true]], "no library: the last 3 characters");
	assert.deepEqual(one("王小明與陳美玲（2020）"), [["apa", "王小明|2020", "2020", true]], "two authors: the first");
	let glued = dc.extractCitations("研究指出王小明等人（2021）", INDEX)[0];
	assert.equal(glued.text, "王小明等人（2021）");
	assert.equal(glued.at, 4);
});

test("extractCitations: realistic Taiwanese thesis forms — 「、」 lists, 2020a/2020b, 引自, 民國, locators, glued Latin names", () => {
	let one = (s, index) => dc.extractCitations(s, index).map(c => [c.key, c.narrative]);
	// Several citations in one parenthesis separated by 「、」 or 「，」 after a year; 「、」 between co-authors is not a split
	assert.deepEqual(one("（王小明，2021、陳美玲、林大明，2019）"), [["王小明|2021", false], ["陳美玲|2019", false]]);
	// Two papers by the same author in one year count as two
	assert.deepEqual(one("(Wang, 2020a; Wang, 2020b)"), [["wang|2020a", false], ["wang|2020b", false]]);
	assert.deepEqual(one("（陳美玲，2020a、2020b）"), [["陳美玲|2020a", false], ["陳美玲|2020b", false]]);
	assert.deepEqual(one("(Chen, 2019, 2021)"), [["chen|2019", false], ["chen|2021", false]]);
	assert.deepEqual(one("陳美玲（2020a, 2020b）指出"), [["陳美玲|2020a", true], ["陳美玲|2020b", true]]);
	assert.equal(dc.checkDraft("兩篇 (Lee, 2022a; Lee, 2022b) 與 [@chen2019]。", { records: RECORDS }).paragraphs[0].cites.length, 3);
	assert.deepEqual(dc.resolve(dc.extractCitations("(Lee, 2022a)")[0], INDEX).records.map(r => r.name), ["lee2022a", "lee2022b"], "2022a looks up Lee 2022");
	// Secondary citations: the source read is a citation of its own; 「如：」 is a prefix
	assert.deepEqual(one("（王小明，2021，引自陳美玲，2019）"), [["王小明|2021", false], ["陳美玲|2019", false]]);
	assert.deepEqual(one("(Wang, 2020, as cited in Chen, 2019)"), [["wang|2020", false], ["chen|2019", false]]);
	assert.deepEqual(one("（引自王小明，2021）（如：陳美玲，2019）"), [["王小明|2021", false], ["陳美玲|2019", false]]);
	// 民國 years in a parenthetical
	assert.deepEqual(one("（陳美玲，民109）與（王小明，民國110年）"), [["陳美玲|2020", false], ["王小明|2021", false]]);
	// Locators after a narrative year; a full-width ；inside Pandoc brackets
	assert.deepEqual(one("王小明（2021，頁 3）、Wang et al. (2020, p. 5)"), [["王小明|2021", true], ["wang|2020", true]]);
	assert.deepEqual(one("[見 @wang2020，頁 3；@chen2019]"), [["@wang2020", false], ["@chen2019", false]]);
	// A Latin name glued to Chinese text; 與 between two Latin names; particles
	assert.deepEqual(one("此外Wang等人（2020）指出，Chen與Lin（2019）也發現"), [["wang|2020", true], ["chen|2019", true]]);
	assert.deepEqual(one("van der Berg (2020) 與 De Vries et al. (2019)"), [["van der berg|2020", true], ["de vries|2019", true]]);
	// 和 inside a Han name is not a connector
	assert.deepEqual(one("（王和平，2020）"), [["王和平|2020", false]]);
	// Ordinary words before a year are not authors; 2020 年 is never a citation
	assert.deepEqual(one("跌倒發生率（2020）為 5%，國內研究（2019）與 Wang 等人的研究（2020）都指出，於 2020 年（民國 109 年）收案。"), []);
	assert.deepEqual(one("研究指出王明（2021）"), [["王明|2021", true]], "a two-character name after a verb");
	assert.deepEqual(one("指出歐陽小華（2020）"), [["歐陽小華|2020", true]]);
	// The text shown to the user is the original, not the masked one
	assert.equal(dc.extractCitations("(World Health Organization [WHO], 2020)")[0].text, "World Health Organization [WHO], 2020");
});

test("draftParagraphs: footnote definitions, setext headings and $$ blocks are not paragraphs; a heading ends a run", () => {
	let paras = dc.draftParagraphs([
		"句子[^1]。", "", "[^1]: 腳註（Wu, 2016）。", "    續行。", "",
		"標題", "----", "",
		"$$", "x = (a, 2020)", "$$", "",
		"- 項目", "---", "",
		"最後。",
	].join("\n"));
	assert.deepEqual(paras.map(p => p.text), ["句子[^1]。", "項目", "最後。"]);
	let split = dc.draftParagraphs(["[@a]", "[@b]", "## 下一節", "[@c]", "[@d]"].join("\n\n"));
	assert.deepEqual(dc.singleSourceRuns(split, 2).map(r => r.map(p => p.n)), [[1, 2], [3, 4]], "not one run of 4 across the heading");
	assert.deepEqual(dc.singleSourceRuns(split, 3), []);
});

test("authorKey and firstAuthor: diacritics, case, Han names as they are", () => {
	assert.equal(dc.authorKey("Müller"), "muller");
	assert.equal(dc.authorKey("MÜLLER"), "muller");
	assert.equal(dc.authorKey("Ｗａｎｇ"), "wang", "NFKC");
	assert.equal(dc.authorKey("O’Brien"), "o'brien");
	assert.equal(dc.authorKey("王小明"), "王小明");
	assert.equal(dc.firstAuthor("Wang et al."), "Wang");
	assert.equal(dc.firstAuthor("Smith-Jones & Lee"), "Smith-Jones");
	assert.equal(dc.firstAuthor("陳美玲、林大明"), "陳美玲");
	assert.equal(dc.firstAuthor("王小明等人"), "王小明");
	// Müller in the draft matches a Muller in the library and the other way round
	assert.deepEqual(dc.resolve(dc.extractCitations("(Muller, 2018)")[0], INDEX).records.map(r => r.name), ["muller2018"]);
});

test("citeIndex and resolve: citekey first, then first author + year; ambiguous; deleted notes left out", () => {
	assert.deepEqual([...INDEX.byCitekey.keys()].sort(), ["chen2019", "lin2021", "muller2018", "wang2020"]);
	let names = s => dc.resolve(dc.extractCitations(s, INDEX)[0], INDEX).records.map(r => r.name);
	assert.deepEqual(names("[@wang2020]"), ["wang2020"]);
	assert.deepEqual(names("[@nobody2001]"), []);
	assert.deepEqual(names("Wang 等人（2020）"), ["wang2020"]);
	assert.deepEqual(names("（陳美玲、林大明，2019）"), ["cml2019"]);
	assert.deepEqual(names("王小明（2021）"), ["wxm2021"]);
	assert.deepEqual(names("(Lee, 2022)"), ["lee2022a", "lee2022b"], "ambiguous");
	assert.deepEqual(names("(Wang, 2019)"), [], "the year must match");
	assert.deepEqual(names("[@gone2020]"), []);
	assert.deepEqual(dc.resolve(dc.extractCitations("(Wang, 2020)")[0], null).records, []);
});

test("draftParagraphs: the user's own paragraphs, citations kept; pasted text one line per paragraph", () => {
	let draft = [
		"---", "title: 第二章", "---",
		"# 第二章 文獻探討", "",
		"運動介入可以降低跌倒 [@wang2020]。", "第二行接著同一段。", "",
		"%% zotero-bridge:start — 此區塊由 ZotMax 自動產生 %%",
		"AI 寫的段落 [@chen2019]。", "",
		"%% zotero-bridge:end %%", "",
		"## 小節", "",
		"%% 我的備註 %%", "<!-- 也不算 -->",
		"```", "code [@lin2021]", "```", "",
		"| 表格 | [@lin2021] |", "|---|---|", "",
		"![[圖一.png]]", "",
		"> [!note] 提醒", "> 引文框裡的文字 (Wang et al., 2020)。", "",
		"- 第一點 [@chen2019]", "- [ ] 第二點", "",
		"最後一段 ^block1",
	].join("\n");
	let paras = dc.draftParagraphs(draft);
	assert.deepEqual(paras.map(p => p.text), [
		"運動介入可以降低跌倒 [@wang2020]。第二行接著同一段。",
		"引文框裡的文字 (Wang et al., 2020)。",
		"第一點 [@chen2019]",
		"第二點",
		"最後一段",
	]);
	assert.deepEqual(paras.map(p => p.n), [1, 2, 3, 4, 5]);
	assert.equal(dc.draftParagraphs("A sentence\ncontinues here.")[0].text, "A sentence continues here.");
	let pasted = dc.draftParagraphs("第一段 (Wang et al., 2020)。\r\n\r\n•\t第二段\n。\n3\n  第三段  ", { pasted: true });
	assert.deepEqual(pasted.map(p => p.text), ["第一段 (Wang et al., 2020)。", "第二段", "第三段"], "lines under 2 characters are skipped");
});

// Six paragraphs: 1–3 each cite one paper (two open with the author), 4 cites three without comparing, 5 none, 6 one
const SAMPLE = [
	"Wang 等人（2020）指出，運動介入可以降低住院老人跌倒的次數，介入組明顯較少。",
	"陳美玲（2019）發現，衛教手冊可以提升家屬的照顧知識。",
	"另一項研究 (Lin, 2021) 顯示環境改善有效。",
	"多篇研究都探討跌倒 (Wang et al., 2020; Chen, 2019; Lin, 2021)。",
	"這一段沒有引用。",
	"王小明（2021）證實運動有效。",
].join("\n\n");

test("singleSourceRuns: three in a row → one run; pref 4 → none; an uncited paragraph breaks it", () => {
	let paras = dc.draftParagraphs(SAMPLE);
	assert.deepEqual(dc.singleSourceRuns(paras, 3).map(r => r.map(p => p.n)), [[1, 2, 3]]);
	assert.deepEqual(dc.singleSourceRuns(paras, 4), []);
	assert.deepEqual(dc.singleSourceRuns(paras, 2).map(r => r.map(p => p.n)), [[1, 2, 3]], "6 is alone after the uncited 5");
	let broken = dc.draftParagraphs(["[@a]", "[@b]", "沒有引用", "[@c]", "[@d]", "[@d]"].join("\n\n"));
	assert.deepEqual(dc.singleSourceRuns(broken, 3).map(r => r.map(p => p.n)), [[4, 5, 6]], "the same paper in consecutive paragraphs counts once each");
	assert.equal(dc.clampRun("1"), 2);
	assert.equal(dc.clampRun("99"), 10);
	assert.equal(dc.clampRun("abc"), 3);
	assert.equal(dc.clampRun(undefined), 3);
});

test("authorLed only inside a run: a lone 「Wang 等人（2020）指出…」 paragraph is never flagged", () => {
	assert.equal(dc.opensWithAuthor({ text: "Wang 等人（2020）指出…" }), true);
	assert.equal(dc.opensWithAuthor({ text: "- @wang2020 shows" }), true);
	assert.equal(dc.opensWithAuthor({ text: "研究指出王小明（2021）的結果" }), true);
	assert.equal(dc.opensWithAuthor({ text: "在一項大型的隨機對照試驗中，Wang et al. (2020) 發現" }), false);
	assert.equal(dc.opensWithAuthor({ text: "跌倒下降 [@wang2020]" }), false);
	let run = dc.checkDraft(SAMPLE, { runLength: 3 });
	let led = run.findings.filter(f => f.kind === "authorLed");
	assert.equal(led.length, 1);
	assert.deepEqual(led[0].paras, [1, 2]);
	assert.equal(led[0].question, "第 1、2 段的第一句都以作者開頭：每一段你想讓讀者記住的主張是什麼？");
	let lone = dc.checkDraft("Wang 等人（2020）指出運動有效。\n\n第二段沒有引用。\n\n王小明（2021）也發現類似結果 (Chen, 2019)。", { runLength: 3 });
	assert.deepEqual(lone.findings.map(f => f.kind), [], "APA 7 author-led sentences alone are normal");
});

test("noContrast: 3 cites → flagged; with 然而 → not; 2 cites → not", () => {
	let paras = dc.draftParagraphs([
		"研究一致指出 [@a; @b; @c]。",
		"三篇研究 [@a; @b; @c] 的結果。",
		"兩篇研究 [@a; @b] 的結果。",
		"三篇研究 [@a; @b; @c]，然而樣本不同。",
		"Three studies [@a; @b; @c] differ, whereas one did not.",
		"Three studies [@a; @b; @c] found fewer falls.",
	].join("\n\n"));
	let found = dc.noContrast(paras, 3);
	assert.deepEqual(found.map(f => f.paras[0]), [2, 6]);
	assert.equal(found[0].question, "第 2 段引用了 3 篇，但沒有比較用語（例如然而、相較之下、一致、不一致）：這幾篇的結果一致嗎？哪裡不同？");
	assert.ok(dc.COMPARE_WORDS.includes("相較之下") && dc.COMPARE_WORDS.includes("whereas"));
});

test("overclaim: 證實 with CEBM 3 at best → flagged; L1 verified → not; L1 unverified → flagged; 「Level II」 → not", () => {
	let paras = dc.draftParagraphs([
		"運動介入已被證實有效 [@wang2020]。",
		"環境改善證實有效 [@lin2021]。",
		"Level 1 evidence shows benefit [@muller2018].",
		"這是 Level II 的研究 [@wang2020]。",
		"強證據顯示有效 [@nobody2001]。",
		"衛教有強證據 (Lee, 2022)。",
		"結果證明有效（王小明，2021）。",
	].join("\n\n"));
	let found = dc.overclaim(paras, INDEX);
	assert.deepEqual(found.map(f => f.paras[0]), [1, 3, 7], "2: L1 verified; 4: Level II; 5: not in the library; 6: ambiguous Lee counts with L1 and the verified one");
	assert.equal(found[0].question, "第 1 段用了「證實」：引用的研究最強只到 CEBM 3，也還沒有核對過的評讀。這個用語和證據強度相符嗎？這個結果在 GRADE 表的確定性是多少？");
	assert.equal(found[1].question, "第 3 段用了「Level 1」：引用的研究最強是 CEBM 1，但還沒有核對過的評讀。這個用語和證據強度相符嗎？這個結果在 GRADE 表的確定性是多少？");
	assert.equal(found[2].question, "第 7 段用了「證明」：引用的研究最強只到 CEBM 4，也還沒有核對過的評讀。這個用語和證據強度相符嗎？這個結果在 GRADE 表的確定性是多少？");
	// Careful wording is not a claim
	assert.deepEqual(dc.overclaim(dc.draftParagraphs("目前尚未證實有效 [@wang2020]。\n\n仍無法證明 [@wang2020]。\n\nIt is not proven [@wang2020].\n\nThere is no strong evidence [@wang2020]."), INDEX), []);
	// prove, proves, proved count like proven, and their negations don't
	assert.deepEqual(["This proves that it works", "We proved the effect", "The trials prove it"].map(t => dc.overclaim(dc.draftParagraphs(`${t} [@wang2020].`), INDEX).length), [1, 1, 1]);
	assert.deepEqual(dc.overclaim(dc.draftParagraphs("One trial cannot prove this [@wang2020].\n\nIt doesn't prove much [@wang2020].\n\nIt did not prove anything [@wang2020].\n\nThey improved care [@wang2020]."), INDEX), []);
	assert.deepEqual(["It failed to prove an effect", "It did not conclusively prove it", "Neither trial proved a benefit", "None of the trials proved it", "This may prove useful", "Recruitment proved difficult", "We aimed to prove it"]
		.filter(t => dc.overclaim(dc.draftParagraphs(`${t} [@wang2020].`), INDEX).length), []);
	assert.deepEqual(["Exercise proved to be effective", "There is no doubt that it proved effective", "This leads to strong evidence"].filter(t => !dc.overclaim(dc.draftParagraphs(`${t} [@wang2020].`), INDEX).length), []);
	let noLevel = dc.overclaim(dc.draftParagraphs("衛福部的報告證實了 (衛生福利部, 2020)。"), INDEX);
	assert.match(noLevel[0].question, /用了「證實」：引用的研究還沒有證據等級，也還沒有核對過的評讀。/);
	let verifiedWeak = dc.overclaim(dc.draftParagraphs("證實有效 [@chen2019]。"), dc.citeIndex([rec("chen2019", { authors: ["Chen, Mei"], year: "2019", citekey: "chen2019", evidence_level: "3", appraisal_verified: "true" })]));
	assert.match(verifiedWeak[0].question, /最強只到 CEBM 3。這個用語/, "verified but weak: no appraisal clause");
});

test("offList: skipped without an included list; a matched paper outside it is listed once per paragraph", () => {
	let paras = dc.draftParagraphs("研究 [@wang2020; @chen2019; @nobody2001] 與 (Lee, 2022) 都有。");
	assert.deepEqual(dc.offList(paras, INDEX, null), []);
	let included = new Set(["library/CHEN2019", "library/LEE2022B"]);
	let found = dc.offList(paras, INDEX, included, "跌倒預防 SR");
	assert.equal(found.length, 1);
	assert.equal(found[0].question, "第 1 段引用的 @wang2020 不在「跌倒預防 SR」的納入清單裡：它在這段是背景，還是當作證據？", "unmatched and ambiguous-with-one-included are not listed");
	let two = dc.offList(dc.draftParagraphs("Wang 等人（2020）與 (Lin, 2021) 都指出。"), INDEX, new Set(), "SR");
	assert.equal(two[0].question, "第 1 段引用的 Wang 等人（2020）、Lin, 2021 不在「SR」的納入清單裡：它們在這段是背景，還是當作證據？");
	let wide = dc.offList(dc.draftParagraphs("Wang 等人（2020）指出。"), INDEX, new Set(), "SR");
	assert.equal(wide[0].question, "第 1 段引用的 Wang 等人（2020）不在「SR」的納入清單裡：它在這段是背景，還是當作證據？");
});

test("checkDraft: unmatched list, counts, no library (paste without a vault)", () => {
	let text = "跌倒 [@wang2020] 與 [@ghost1999]。\n\n(Ghost, 1999) 和 (Nobody, 2000) 都提到。\n\n[@ghost1999]";
	let result = dc.checkDraft(text, { records: RECORDS });
	assert.equal(result.citations, 5);
	assert.equal(result.matched, 1);
	assert.deepEqual(result.unmatched.map(u => [u.text, u.n]), [["@ghost1999", 1], ["Ghost, 1999", 2], ["Nobody, 2000", 2]], "each once, at its first paragraph");
	let bare = dc.checkDraft("證實有效 (Wang, 2020)。\n\n(Wang, 2020)\n\n(Wang, 2020)", { pasted: true, runLength: 3 });
	assert.equal(bare.library, false);
	assert.deepEqual(bare.findings.map(f => f.kind), ["single"], "no overclaim without records");
	assert.deepEqual(bare.unmatched, []);
});

test("finding ids are stable, and an edited paragraph gets a new id; head ≤ 30 code points + 「…」", () => {
	let a = dc.checkDraft(SAMPLE, { runLength: 3 });
	let b = dc.checkDraft(SAMPLE, { runLength: 3 });
	assert.deepEqual(a.findings.map(f => f.id), b.findings.map(f => f.id));
	let single = a.findings.find(f => f.kind === "single");
	assert.match(single.id, /^single:[0-9a-f]{8}$/);
	assert.equal(single.range, "1–3");
	assert.equal(single.head, "Wang 等人（2020）指出，運動介入可以降低住院老人跌倒…");
	assert.equal([...single.head.replace(/…$/, "")].length, 30);
	assert.equal(single.question, "第 1–3 段各只引用一篇：這幾篇的共同結論或差異是什麼？能不能用一句你的主張開頭，把它們合成一段？");
	let edited = dc.checkDraft(SAMPLE.replace("衛教手冊", "衛教影片"), { runLength: 3 });
	assert.notEqual(edited.findings.find(f => f.kind === "single").id, single.id);
	assert.equal(edited.findings.find(f => f.kind === "noContrast").id, a.findings.find(f => f.kind === "noContrast").id, "other paragraphs keep theirs");
	assert.equal(dc.checkDraft("短 [@a]\n\n二 [@b]\n\n三 [@c]").findings[0].head, "短 [@a]");
});

test("healthNote: frontmatter, info lines, questions, the ignore checklist carried to the next run, the user's notes kept", () => {
	let result = dc.checkDraft(SAMPLE, { records: RECORDS, runLength: 3 });
	let meta = { draftName: "第二章", draftLink: "Zotero/40 寫作/第二章", checkedAt: new Date(2026, 11, 2, 9, 5), reviewTitle: "" };
	let note = dc.healthNote(null, result, meta);
	clean(note);
	assert.match(note, /^---\ntype: "draft-check"\ndraft_name: "第二章"\ndraft_link: "\[\[Zotero\/40 寫作\/第二章\]\]"\nchecked_at: "2026-12-02T\d\d:05:00\.000Z"\nparagraphs: 6\ncitations: 7\nfindings_open: 4\nfindings_ignored: 0\nrun_length: 3\nincluded_review: ""\n---\n/);
	assert.ok(!/cssclasses/.test(note));
	assert.ok(note.includes("\n# 草稿健檢：第二章\n"));
	assert.ok(note.includes("> [!info] ZotMax 只看寫法的形狀，不判斷內容對錯，也不改你的草稿。每一項只問一個問題；覺得不適用，就勾「忽略這一項」，下次檢查時會收進「已忽略」。"));
	assert.ok(note.includes("> 檢查了 6 段（只算你自己寫的文字，不含標題和 ZotMax 自動產生的區塊）、7 個引用（Pandoc 引文和純文字 APA 引文，用第一作者＋年份對照 Zotero）。2026-12-02 09:05"));
	assert.ok(note.includes("## 待看（4）\n\n### 第 1–3 段 · 連續單篇引用\n> 「Wang 等人（2020）指出，運動介入可以降低住院老人跌倒…」\n- ❓ 第 1–3 段各只引用一篇："));
	assert.ok(note.includes("### 第 1–2 段 · 段落以作者開頭"));
	assert.ok(note.includes("### 第 4 段 · 多篇引用但沒有比較"));
	assert.ok(note.includes("### 第 6 段 · 用語可能比證據強"));
	for (let line of note.split("\n").filter(l => l.startsWith("- ❓ "))) assert.ok(line.endsWith("？"), line);
	assert.ok(note.includes("> [!note]- 怎麼檢查的\n> 連續 3 段（可在設定調整）每段只引用一篇"));
	assert.ok(note.includes("以作者開頭在 APA 7 是正常寫法，只有出現在連續單篇引用的段落裡才提出來。"));
	assert.ok(note.includes("\n## ✍️ 我的筆記\n"));
	assert.match(note, /^%% zotmax-draftcheck \{"v":1,"ignored":\[\]\} %%$/m);
	assert.ok(!note.includes("已忽略（"));
	assert.ok(!note.includes("沒有筆記資料夾"));

	// The user ticks 忽略 on the run, writes a note and a frontmatter key; the next run keeps all three
	let id = result.findings.find(f => f.kind === "single").id;
	let edited = note.replace(`- [ ] 忽略這一項 %%dc:${id}%%`, `- [x] 忽略這一項 %%dc:${id}%%`)
		.replace("## ✍️ 我的筆記\n", "## ✍️ 我的筆記\n這幾段要和老師討論\n")
		.replace("type: \"draft-check\"", "type: \"draft-check\"\nmy_key: keep");
	assert.deepEqual([...dc.parseIgnored(edited)], [id]);
	let again = dc.healthNote(edited, dc.checkDraft(SAMPLE, { records: RECORDS, runLength: 3 }), meta);
	clean(again);
	assert.match(again, /^findings_open: 3$/m);
	assert.match(again, /^findings_ignored: 1$/m);
	assert.match(again, /^my_key: keep$/m);
	assert.ok(again.includes("這幾段要和老師討論"));
	assert.ok(again.includes("## 待看（3）"));
	assert.ok(again.includes(`> [!note]- 已忽略（1）\n>\n> ### 第 1–3 段 · 連續單篇引用\n> > 「Wang 等人`));
	assert.ok(again.includes(`> - [x] 忽略這一項 %%dc:${id}%%`));
	assert.ok(again.includes(`{"v":1,"ignored":["${id}"]}`), "the data block carries it");
	// Ticked lines are gone from the text (the data block still has it): a third run keeps it ignored
	let third = dc.healthNote(again.replace(`> - [x] 忽略這一項 %%dc:${id}%%`, ""), dc.checkDraft(SAMPLE, { records: RECORDS, runLength: 3 }), meta);
	assert.match(third, /^findings_ignored: 1$/m);
	// Unticked in 已忽略: it comes back
	let back = dc.healthNote(again.replace(`> - [x] 忽略這一項 %%dc:${id}%%`, `> - [ ] 忽略這一項 %%dc:${id}%%`), dc.checkDraft(SAMPLE, { records: RECORDS, runLength: 3 }), meta);
	assert.match(back, /^findings_ignored: 0$/m);
	// An edited paragraph brings its finding back
	let changed = dc.healthNote(again, dc.checkDraft(SAMPLE.replace("衛教手冊", "衛教影片"), { records: RECORDS, runLength: 3 }), meta);
	assert.match(changed, /^findings_ignored: 0$/m);
	assert.ok(changed.includes(`"ignored":["${id}"]`), "the old id stays in the data block");
});

test("healthNote: nothing to look at, unmatched citations, no vault, ignored ids capped at 500", () => {
	let none = dc.healthNote(null, dc.checkDraft("一段 [@wang2020; @chen2019]，然而不同。", { records: RECORDS }), { draftName: "短稿", draftLink: "Zotero/40 寫作/短稿", checkedAt: "2026-12-02T01:00:00.000Z" });
	assert.ok(none.includes("## 待看（0）\n這次沒有要看的地方。"));
	let unmatched = dc.healthNote(null, dc.checkDraft("跌倒 [@ghost1999] 與（王大同，2015）。", { records: RECORDS }), { draftName: "x", checkedAt: "2026-12-02T01:00:00.000Z" });
	assert.ok(unmatched.includes("> [!note]- 對不到文獻筆記的引用（2）\n> 對不到文獻筆記的引用：@ghost1999（第 1 段）、王大同，2015（第 1 段）。寫法和 Zotero 的第一作者、年份一樣嗎？還沒收進 Zotero，或收了還沒同步，也會列在這裡。"));
	let pasted = dc.healthNote(null, dc.checkDraft("證實有效 (Wang, 2020)", { pasted: true }), { draftName: "貼上的文字 2026-12-02", draftLink: "", checkedAt: "2026-12-02T01:00:00.000Z" });
	assert.ok(pasted.includes("> 沒有筆記資料夾，無法對照文獻的證據等級和納入清單。"));
	assert.match(pasted, /^draft_link: ""$/m);
	assert.ok(!pasted.includes("對不到 Zotero"));
	clean(pasted);
	let many = Array.from({ length: 520 }, (_, i) => `single:${String(i).padStart(8, "0")}`);
	let ids = dc.parseIgnored(`%% zotmax-draftcheck ${JSON.stringify({ v: 1, ignored: many })} %%`);
	assert.equal(ids.size, 500);
	assert.ok(ids.has("single:00000519") && !ids.has("single:00000000"), "the newest kept");
	assert.deepEqual([...dc.parseIgnored("%% zotmax-draftcheck {broken %%")], []);
	assert.equal(dc.noteName("第二章"), "第二章 健檢");
	assert.equal(dc.noteName("", "2026-12-02"), "貼上的文字 2026-12-02 健檢");
});
