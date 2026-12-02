// 主題搜尋機器人 (content/topic-bot.js): the topic's terms, PubMed EFetch and OpenAlex records, merging, scoring, the note
const test = require("node:test");
const assert = require("node:assert/strict");
const bot = require("../content/topic-bot.js");
const cc = require("../content/citation-chase.js");

const NOW = "2026-10-23T08:00:00Z";

const EFETCH = `<?xml version="1.0" ?>
<PubmedArticleSet>
<PubmedArticle><MedlineCitation Status="PubMed-not-MEDLINE" Owner="NLM"><PMID Version="1">41000001</PMID>
<Article PubModel="Print-Electronic"><Journal><JournalIssue CitedMedium="Internet"><PubDate><Year>2026</Year><Month>Oct</Month></PubDate></JournalIssue>
<Title>Journal of advanced nursing</Title><ISOAbbreviation>J Adv Nurs</ISOAbbreviation></Journal>
<ArticleTitle>Nurse-led balance training for falls in hospitalised older adults: a cluster <i>randomised</i> trial.</ArticleTitle>
<ELocationID EIdType="doi" ValidYN="Y">10.1111/jan.99001</ELocationID>
<Abstract><AbstractText Label="AIMS">To test exercise &amp; balance training.</AbstractText><AbstractText Label="RESULTS">Falls fell by 25% (RR 0.75).</AbstractText></Abstract>
<PublicationTypeList><PublicationType UI="D016449">Randomized Controlled Trial</PublicationType><PublicationType UI="D016428">Journal Article</PublicationType></PublicationTypeList>
</Article><MeshHeadingList><MeshHeading><DescriptorName UI="D000058" MajorTopicYN="Y">Accidental Falls</DescriptorName></MeshHeading></MeshHeadingList></MedlineCitation>
<PubmedData><ArticleIdList><ArticleId IdType="pubmed">41000001</ArticleId><ArticleId IdType="doi">10.1111/JAN.99001</ArticleId></ArticleIdList></PubmedData></PubmedArticle>
<PubmedArticle><MedlineCitation><PMID Version="1">41000002</PMID><Article><Journal><JournalIssue><PubDate><MedlineDate>2025 Nov-Dec</MedlineDate></PubDate></JournalIssue><Title>Int J Nurs Stud</Title></Journal>
<ArticleTitle>Hand hygiene compliance in intensive care units</ArticleTitle><PublicationTypeList><PublicationType>Journal Article</PublicationType></PublicationTypeList></Article></MedlineCitation></PubmedArticle>
</PubmedArticleSet>`;

const CARD_BLOCKS = [
	{ key: "P", en: ["older adults", "hospitalized"] },
	{ key: "I", en: ["exercise", "balance training"] },
	{ key: "O", en: ["falls", "fall"] },
];

test("queryBlocks: AND blocks of OR terms, field tags and truncation removed, NOT dropped", () => {
	assert.deepEqual(bot.queryBlocks('("Accidental Falls"[Mesh] OR fall*[tiab]) AND (exercise[tiab] OR "tai chi") NOT animals'),
		[["accidental falls", "fall"], ["exercise", "tai chi"]]);
	assert.deepEqual(bot.queryBlocks("falls"), [["falls"]]);
	assert.deepEqual(bot.queryBlocks(""), []);
	// Brackets inside a block are not a split
	assert.deepEqual(bot.queryBlocks("(a1c OR (glycated hemoglobin)) AND diabetes"), [["a1c", "glycated hemoglobin"], ["diabetes"]]);
});

test("profileFrom: the PICO card's English terms with their weights, else the search string's blocks", () => {
	let p = bot.profileFrom({ cardBlocks: CARD_BLOCKS, extra: { I: ["Tai Chi"] } });
	assert.deepEqual(p.map(e => [e.key, e.weight]), [["P", 2], ["I", 3], ["O", 2]]);
	assert.deepEqual(p[1].terms, ["exercise", "balance training", "tai chi"]);
	let q = bot.profileFrom({ query: "falls AND exercise" });
	assert.deepEqual(q.map(e => [e.label, e.weight, e.terms]), [["概念 1", 2, ["falls"]], ["概念 2", 2, ["exercise"]]]);
});

test("parseEFetch: title, abstract with labels, journal, year (also MedlineDate), DOI, publication types, MeSH", () => {
	let [a, b] = bot.parseEFetch(EFETCH);
	assert.deepEqual(a, {
		pmid: "41000001",
		title: "Nurse-led balance training for falls in hospitalised older adults: a cluster randomised trial",
		abstract: "AIMS: To test exercise & balance training. RESULTS: Falls fell by 25% (RR 0.75).",
		journal: "J Adv Nurs", year: "2026", doi: "10.1111/jan.99001",
		pubTypes: ["Randomized Controlled Trial", "Journal Article"], mesh: ["Accidental Falls"],
	});
	assert.deepEqual([b.pmid, b.year, b.doi, b.abstract, b.journal], ["41000002", "2025", "", "", "Int J Nurs Stud"]);
	assert.deepEqual(bot.parseEFetch("<html>error</html>"), []);
});

test("OpenAlex: the abstract from its inverted index, the citing-works URL", () => {
	assert.equal(bot.invertedAbstract({ Falls: [0], decreased: [1], "with": [2], exercise: [3] }), "Falls decreased with exercise");
	assert.equal(bot.invertedAbstract(null), "");
	let r = bot.openAlexRecord({ id: "https://openalex.org/W9", doi: "https://doi.org/10.5555/X", display_name: "Exercise and falls", publication_year: 2026,
		ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/123" }, abstract_inverted_index: { Falls: [0] } });
	assert.deepEqual([r.openalex, r.doi, r.pmid, r.abstract], ["W9", "10.5555/x", "123", "Falls"]);
	let url = bot.citingURL("W1", "2026-09-23", { email: "a@b.org" });
	assert.match(url, /^https:\/\/api\.openalex\.org\/works\?filter=cites:W1,from_publication_date:2026-09-23&select=id,doi,/);
	assert.match(url, /&sort=publication_date:desc&per-page=200&mailto=a%40b\.org$/);
	assert.match(url, /abstract_inverted_index/);
});

test("mergeCandidates: one entry per paper across PubMed and OpenAlex, sources and cited core papers kept", () => {
	let pubmed = bot.parseEFetch(EFETCH);
	let citing = [
		// Same paper by DOI, adds the citation
		{ record: { doi: "10.1111/jan.99001", pmid: "", title: "Nurse-led balance training…", year: "2026", abstract: "" }, core: "Lee 2021" },
		{ record: { doi: "10.1111/jan.99001", title: "x", year: "2026" }, core: "Chen 2024" },
		// Same title and year, no IDs from OpenAlex
		{ record: { doi: "", pmid: "", title: "Hand hygiene compliance in intensive care units", year: "2025" }, core: "Lee 2021" },
		// Only from OpenAlex
		{ record: { doi: "10.5555/new", pmid: "", title: "Tai chi and falls among older adults", year: "2026", abstract: "A randomized trial of tai chi." }, core: "Lee 2021" },
		// No DOI or PMID: cannot be imported, dropped
		{ record: { doi: "", pmid: "", title: "A conference abstract", year: "2026" }, core: "Lee 2021" },
	];
	let list = bot.mergeCandidates(pubmed, citing);
	assert.deepEqual(list.map(c => [c.key, [...c.sources].join("+"), c.cites.join("、")]), [
		["doi:10.1111/jan.99001", "pubmed+citations", "Lee 2021、Chen 2024"],
		["pmid:41000002", "pubmed+citations", "Lee 2021"],
		["doi:10.5555/new", "citations", "Lee 2021"],
	]);
	assert.equal(list[0].abstract.startsWith("AIMS"), true, "PubMed's record wins");
});

test("scoreCandidate: terms in the title and abstract, every element, design, core citations, recency — with the reasons", () => {
	let profile = bot.profileFrom({ cardBlocks: CARD_BLOCKS });
	let [a, b] = bot.parseEFetch(EFETCH);
	let best = bot.scoreCandidate(Object.assign({}, a, { cites: ["Lee 2021", "Chen 2024"] }), profile, { now: NOW });
	assert.equal(best.tier, "高");
	assert.equal(best.stars, "⭐⭐⭐");
	assert.equal(best.design, "RCT");
	assert.deepEqual(best.reasons, ["命中 P、I、O（標題有 P、I、O）", "RCT", "引用 2 篇核心文獻：Lee 2021、Chen 2024"]);
	// P 3 + I 4.5 + O 3 + all 2 + RCT 2 + cites 4 + recent 1 = 19.5 of 10.5+2+3+6+1 = 22.5 → 87
	assert.equal(best.score, 87);
	let off = bot.scoreCandidate(b, profile, { now: NOW });
	assert.equal(off.tier, "低");
	assert.deepEqual(off.reasons, ["標題與摘要都沒有主題詞", "沒有摘要"]);
	// Found only in the abstract, an observational design from the words
	let mid = bot.scoreCandidate({ title: "Outcomes after hospital discharge", abstract: "A cohort of older adults; falls and exercise were recorded.", year: "2020" }, profile, { now: NOW });
	assert.deepEqual(mid.reasons, ["命中 P、I、O", "觀察性研究"]);
	assert.equal(mid.tier, "中");
	// Whole words: "fall" matches "falls", not "rainfall"
	assert.equal(bot.hasTerm("Rainfall and mood", "fall"), false);
	assert.equal(bot.hasTerm("Falls in wards", "fall"), true);
	// Design from publication types first, then the title
	assert.equal(bot.designOf({ pubTypes: ["Meta-Analysis"] }).label, "系統性回顧");
	assert.equal(bot.designOf({ title: "A qualitative study of nurses" }).label, "質性研究");
	assert.equal(bot.designOf({ title: "Editorial" }), null);
});

function ranked(c, score, tier, reasons) {
	let stars = { 高: "⭐⭐⭐", 中: "⭐⭐", 低: "⭐" }[tier];
	return Object.assign({ sources: new Set(["pubmed"]), cites: [] }, c, { key: bot.keyOf(c), rank: { score, tier, stars, design: "RCT", reasons } });
}

const BOT = {
	name: "跌倒", collectionKey: "library/collections/C1", query: '"Accidental Falls"[Mesh] AND exercise',
	core: [{ key: "K1", label: "Lee 2021" }], sources: { pubmed: true, citations: true },
};

test("botLine and parseListed: a checklist line the importer reads, with the score and the reasons", () => {
	let c = ranked({ doi: "10.5555/a", pmid: "11", title: "Exercise | falls", year: "2026", journal: "J Adv Nurs" }, 87, "高", ["命中 P、I、O", "RCT"]);
	let line = bot.botLine(c, false);
	assert.equal(line, "- [ ] ⭐⭐⭐ **Exercise \\| falls** (2026)｜*J Adv Nurs*｜87 分：命中 P、I、O · RCT｜來源 PubMed｜[DOI](https://doi.org/10.5555/a) · [PubMed](https://pubmed.ncbi.nlm.nih.gov/11/)");
	let note = `%% zotero-bridge:start %%\n${bot.botLine(c, true)}\n%% zotero-bridge:end %%`;
	assert.deepEqual(bot.parseListed(note).map(l => [l.key, l.checked, l.score]), [["doi:10.5555/a", true, 87]]);
	// citation-chase.js reads the ticked line for import
	assert.deepEqual(cc.parseChecked(note).map(x => [x.key, x.title]), [["doi:10.5555/a", "Exercise | falls"]]);
});

test("buildBotNote (看板): 本次搜尋 cards, the list best first; a later run keeps ticks and imported lines and adds only new papers", () => {
	let run = {
		at: NOW, counts: { pubmed: 2, citations: 1 }, errors: [],
		candidates: [
			ranked({ doi: "10.5555/b", title: "B", year: "2026" }, 40, "中", ["命中 I"]),
			ranked({ doi: "10.5555/a", title: "A", year: "2026" }, 87, "高", ["命中 P、I、O"]),
			ranked({ pmid: "33", title: "C", year: "2025" }, 10, "低", ["沒有摘要"]),
		],
	};
	let { text, stats } = bot.buildBotNote(null, run, BOT, { layout: "board" });
	assert.deepEqual([stats.fresh, stats.high, stats.pending], [3, 1, 3]);
	assert.match(text, /^---\ntitle: "跌倒 搜尋機器人"\ntype: "topic-bot"\nzotero_collection: "library\/collections\/C1"\n/);
	assert.match(text, /\ntags:\n {2}- "新文獻"\n {2}- "搜尋機器人"\ncssclasses:\n {2}- "zotmax-note"\n {2}- "zm-review"\n---\n\n# 跌倒 搜尋機器人\n/);
	assert.match(text, /> \[!zm-meta\]- 🤖 搜尋機器人 · 跌倒 · 2026-10-23 搜尋\n> 檢索式：`"Accidental Falls"\[Mesh\] AND exercise`/);
	assert.match(text, /> \[!zm-board\] 本次搜尋\n> PubMed 每天、被引用每週 · 上次搜尋 2026-10-23\n>\n> > \[!zm-kpi\] 本次新候選\n> > \*\*3 篇\*\* {2}\n> > PubMed 2 · 被引用 1/);
	assert.match(text, /> > \[!zm-kpi\] 高相關\n> > \*\*1 篇\*\*/);
	assert.match(text, /> > \[!zm-chart\] 新候選的分數\n> > ⭐⭐⭐ 高 ▰+ 1 {2}\n> > ⭐⭐ 中 ▰+ 1 {2}\n> > ⭐ 低 ▰+ 1/);
	let list = text.slice(text.indexOf("## 待看"));
	assert.ok(list.indexOf("**A**") < list.indexOf("**B**") && list.indexOf("**B**") < list.indexOf("**C**"), "best first");
	assert.match(text, /\n## 待看（3 篇）\n\n- \[ \] ⭐⭐⭐ \*\*A\*\*/);
	assert.match(text, /\n## ✍️ 我的筆記\n\n$/);

	// The user ticks C and writes notes; A was imported; a later run brings A again (listed) and D (new)
	let edited = text.replace("- [ ] ⭐ **C**", "- [x] ⭐ **C**").replace("- [ ] ⭐⭐⭐ **A**", `- [x] ${cc.IMPORTED_MARK} ⭐⭐⭐ **A**`) + "要和老師討論 C。\n";
	let run2 = { at: "2026-10-30T08:00:00Z", counts: { pubmed: 1, citations: 0 }, errors: ["OpenAlex：查詢失敗"],
		candidates: [ranked({ doi: "10.5555/a", title: "A", year: "2026" }, 87, "高", []), ranked({ doi: "10.5555/d", title: "D", year: "2026" }, 70, "高", ["命中 P、I、O"])] };
	let again = bot.buildBotNote(edited, run2, BOT, { layout: "board" });
	assert.deepEqual([again.stats.fresh, again.stats.pending], [1, 3]);
	let list2 = again.text.slice(again.text.indexOf("## 待看"));
	assert.match(list2, /^## 待看（3 篇）\n\n- \[x\] ⭐ \*\*C\*\*/, "ticked first");
	assert.ok(list2.indexOf("**D**") < list2.indexOf("**B**"), "then by score");
	assert.match(again.text, /\n> \[!zm-ref\]- 已匯入（1 篇）\n> - \[x\] ✅ 已匯入 ⭐⭐⭐ \*\*A\*\*/);
	assert.match(again.text, /\n> \[!warning\] OpenAlex：查詢失敗\n/);
	assert.match(again.text, /要和老師討論 C。\n$/);
	assert.match(again.text, /\nbot_new: 1\nbot_pending: 3\n/);
	assert.equal(again.text.match(/zotero-bridge:start/g).length, 1);

	// Classic: an info callout, the imported list as a heading, no classes
	let classic = bot.buildBotNote(again.text, run2, BOT, {});
	assert.match(classic.text, /\n> \[!info\] 🤖 搜尋機器人：跌倒（2026-10-30 搜尋）\n/);
	assert.match(classic.text, /\n## 已匯入（1 篇）\n\n- \[x\] ✅ 已匯入/);
	assert.match(classic.text, /\ncssclasses: \[\]\n/);
});

test("buildBotSection: the list is capped, unticked lowest scores drop off and are reported", () => {
	let many = Array.from({ length: bot.MAX_LISTED + 5 }, (_, i) => ranked({ doi: `10.5555/${i}`, title: `T${i}`, year: "2026" }, i % 100, "低", []));
	let built = bot.buildBotSection("", { at: NOW, counts: { pubmed: many.length, citations: 0 }, candidates: many }, BOT, {});
	assert.equal(built.pending, bot.MAX_LISTED);
	assert.equal(built.dropped.length, 5);
	assert.ok(built.dropped.every(k => many.find(c => c.key === k).rank.score <= 4));
});

test("排除詞: parsed from what the user types; a paper with one loses points, and the reason names the word", () => {
	assert.deepEqual(bot.parseExclude("children, pediatric\nanimal、 rat；x"), ["children", "pediatric", "animal", "rat"]);
	let profile = bot.profileFrom({ cardBlocks: CARD_BLOCKS });
	let paper = { title: "Exercise and falls in hospitalized children", abstract: "Balance training for older adults and children.", year: "2026", pubTypes: ["Randomized Controlled Trial"] };
	let plain = bot.scoreCandidate(paper, profile, { now: NOW });
	let ex = bot.scoreCandidate(paper, profile, { now: NOW, exclude: ["children", "animal"] });
	assert.equal(ex.score, Math.max(0, plain.score - bot.EXCLUDE_PENALTY));
	assert.equal(ex.reasons[0], "含排除詞：children");
	assert.deepEqual(ex.excluded, ["children"]);
	assert.notEqual(ex.tier, "高");
	// Whole words with plurals: "rat" is not "rate"; a trailing * takes every word it starts
	assert.equal(bot.excludeHit("Fall rate in wards", "rat"), false);
	assert.equal(bot.excludeHit("A study in rats", "rat"), true);
	assert.equal(bot.excludeHit("Falls after childbirth", "child"), false);
	assert.equal(bot.excludeHit("Falls in childhood", "child*"), true);
	assert.deepEqual(bot.scoreCandidate({ title: "Falls in childhood" }, profile, { exclude: ["child*"] }).excluded, ["child"]);
});

test("中文文獻: the card's first Chinese term per element, links to the databases the bot can't search", () => {
	assert.equal(bot.chineseQuery([{ terms: ["住院長者", "older adults"] }, { terms: ["exercise"] }, { terms: ["falls", "跌倒"] }]), "住院長者 跌倒");
	assert.equal(bot.chineseQuery([{ terms: ["falls"] }]), "");
	let row = bot.chineseRow({ query: "住院長者 跌倒", targets: [
		{ name: "華藝線上圖書館", url: "https://www.airitilibrary.com/", copy: true, query: "住院長者 跌倒" },
		{ name: "Google Scholar", url: "https://scholar.google.com/scholar?hl=zh-TW&q=%E4%BD%8F", copy: false, query: "住院長者 跌倒" },
	] });
	assert.equal(row, "> [!zm-links] 中文文獻（機器人查不到，請自己查）\n> [華藝線上圖書館](https://www.airitilibrary.com/)（貼上 `住院長者 跌倒`） · [Google Scholar](https://scholar.google.com/scholar?hl=zh-TW&q=%E4%BD%8F)");
	assert.equal(bot.chineseRow(null), "");
	// 檢索日誌 on: asks to record the search there, and links the log note when it has a path
	let targets = [{ name: "華藝線上圖書館", url: "https://www.airitilibrary.com/", copy: true, query: "跌倒" }];
	assert.equal(bot.chineseRow({ query: "跌倒", targets, logLink: "Zotero/Reviews/檢索日誌/跌倒" }),
		"> [!zm-links] 中文文獻（機器人查不到，查完請記到檢索日誌）\n> [華藝線上圖書館](https://www.airitilibrary.com/)（貼上 `跌倒`） · [[Zotero/Reviews/檢索日誌/跌倒|📝 檢索日誌]]");
	assert.equal(bot.chineseRow({ query: "跌倒", targets, logLink: "" }),
		"> [!zm-links] 中文文獻（機器人查不到，查完請記到檢索日誌）\n> [華藝線上圖書館](https://www.airitilibrary.com/)（貼上 `跌倒`）", "no path yet: the wording, no link");
	// In the note, after the warnings and before the list
	let built = bot.buildBotSection("", { at: NOW, counts: { pubmed: 0, citations: 0 }, candidates: [], chinese: { query: "跌倒", targets: [{ name: "華藝線上圖書館", url: "https://www.airitilibrary.com/", copy: true, query: "跌倒" }] } },
		Object.assign({}, BOT, { exclude: ["children"] }), { layout: "board" });
	assert.match(built.section, /> 排除詞（命中的扣 40 分）：children/);
	assert.match(built.section, /\n\n> \[!zm-links\] 中文文獻[^\n]*\n> [^\n]*\n\n## 待看（0 篇）/);
});

test("botSummaries: what the topic page, home page and progress report read from the bots", () => {
	let bots = {
		a: { name: "跌倒", path: "碩論/跌倒", notePath: "Zotero/50 新文獻/跌倒 搜尋機器人", stats: { pending: 12, high: 3, at: "2026-10-23T08:00:00Z" },
			imports: [{ at: "2026-10-01T00:00:00Z", n: 2 }, { at: "2026-10-20T00:00:00Z", n: 3 }] },
		// Never run: no note yet
		b: { name: "壓傷", path: "壓傷" },
	};
	assert.deepEqual(bot.botSummaries(bots, at => at >= "2026-10-10" && at <= "2026-10-24"), [
		{ path: "碩論/跌倒", name: "跌倒", link: "Zotero/50 新文獻/跌倒 搜尋機器人", pending: 12, high: 3, imported: 3, at: "2026-10-23T08:00:00Z",
			imports: [{ at: "2026-10-20T00:00:00Z", n: 3 }] },
	]);
	assert.equal(bot.botSummaries(bots)[0].imported, 5, "all imports without a period");
	let n = bot.normalizeBot({ exclude: "children, rat", imports: [{ at: "x", n: 0 }, { at: "2026", n: 2 }] });
	assert.deepEqual([n.exclude, n.imports], [["children", "rat"], [{ at: "2026", n: 2 }]]);
});

test("靠岸到哪座島: island profiles weight what belongs to one island, the clear winner is suggested, the line carries it and import reads it back", () => {
	let islands = [
		{ name: "運動", tagLists: [["Exercise Therapy", "Postural Balance", "Humans", "Aged"], ["Exercise Therapy", "Resistance Training", "Humans"]],
			titles: ["Tai chi and balance training for falls"], terms: [{ name: "運動訓練", n: 2 }] },
		{ name: "衛教", tagLists: [["Patient Education as Topic", "Humans", "Aged"], ["Patient Education as Topic", "Health Literacy"]],
			titles: ["Video education on fall risk awareness"], terms: [] },
		{ name: "用藥", tagLists: [["Inappropriate Prescribing", "Humans"]], titles: [], terms: [] },
	];
	let profiles = bot.islandProfiles(islands);
	let w = (i, k) => (profiles[i].weights.get(k) || {}).w;
	assert.equal(w(0, "exercise therapy"), 1, "two papers, only on this island");
	assert.equal(w(2, "inappropriate prescribing"), 0.5, "one paper only: half");
	assert.equal(w(0, "humans"), undefined, "check tags are skipped");
	assert.equal(w(1, "衛教"), 1.5, "the island's own name");
	assert.ok(!profiles[0].weights.has("study"), "title stop words are skipped");
	assert.deepEqual(bot.titleWords("Effect of Tai-chi balance training: a randomized study"), ["tai-chi", "balance", "training"]);

	let byMesh = bot.suggestIsland({ title: "Falls in nursing homes", abstract: "", mesh: ["Exercise Therapy", "Humans"] }, profiles);
	assert.deepEqual([byMesh.name, byMesh.hits[0]], ["運動", "Exercise Therapy"], "a MeSH heading counts double");
	assert.ok(byMesh.score >= 2);
	let byText = bot.suggestIsland({ title: "A patient education as topic leaflet", abstract: "Improves health literacy.", mesh: [] }, profiles);
	assert.equal(byText.name, "衛教");
	assert.equal(bot.suggestIsland({ title: "Falls and hip fracture", abstract: "", mesh: [] }, profiles), null, "nothing matches");
	let tie = bot.suggestIsland({ title: "", abstract: "", mesh: ["Exercise Therapy", "Patient Education as Topic"] }, profiles);
	assert.equal(tie, null, "no clear winner");
	assert.equal(bot.suggestIsland({ title: "x", mesh: ["Exercise Therapy"] }, profiles.slice(0, 1)), null, "one island: nothing to choose");

	let c = { key: "doi:10.5555/a", title: "Balance", year: "2026", journal: "J", doi: "10.5555/a", pmid: "", sources: new Set(["pubmed"]),
		rank: { stars: "⭐⭐", score: 40, reasons: ["命中 I"] }, island: byMesh };
	let line = bot.botLine(c, false);
	assert.match(line, /｜來源 PubMed｜🏝️ 建議放：運動（Exercise Therapy、falls）｜\[DOI\]/);
	assert.equal(bot.islandOfLine(line), "運動");
	assert.equal(bot.islandOfLine("- [x] **T**｜🏝 衛教｜[DOI](https://doi.org/10.5555/a)"), "衛教", "typed by hand, without the variation selector");
	assert.equal(bot.islandOfLine("- [x] **T**｜[DOI](https://doi.org/10.5555/a)"), "");
	assert.deepEqual(bot.parseListed(line).map(l => l.key), ["doi:10.5555/a"], "the line still parses");
});

// ---------- 0.41.0: 臨床指引, 🔔 可能影響 GRADE, 已過期 ----------

// J's words that must never appear, the release-wide ones (the bot keeps its 「分」 and 「分數」)
const BANNED = /會影響|會改變|應該更新|查完了|已完整|足夠|合格|不及格|紅燈|綠燈/;
// Every 「影響 GRADE」 is 「可能影響 GRADE」
const onlyMaybe = text => (String(text).match(/.{0,2}影響 GRADE/g) || []).every(m => m.startsWith("可能"));

const FALLS_ALIAS = [{ name: "跌倒", names: ["跌倒", "Accidental Falls", "falls"] }];

test("臨床指引: matched first by publication type or title words (not the abstract), same points as a systematic review; off → 0.40.0's designs", () => {
	assert.deepEqual(bot.DESIGNS.map(d => d.id), ["guideline", "sr", "rct", "trial", "obs", "qual", "review"]);
	assert.equal(bot.DESIGNS[0].label, "臨床指引");
	assert.equal(bot.DESIGNS[0].points, bot.DESIGNS[1].points);
	assert.equal(bot.designOf({ pubTypes: ["Practice Guideline", "Journal Article"] }).label, "臨床指引");
	assert.equal(bot.designOf({ pubTypes: ["Consensus Development Conference, NIH"] }).label, "臨床指引");
	assert.equal(bot.designOf({ title: "Prevention of falls in hospitals: clinical practice guideline" }).label, "臨床指引");
	assert.equal(bot.designOf({ title: "Guidelines for the prevention of pressure injuries" }).label, "臨床指引");
	// A guideline that is also typed as a systematic review is listed as the guideline
	assert.equal(bot.designOf({ pubTypes: ["Systematic Review", "Practice Guideline"] }).label, "臨床指引");
	// An RCT whose abstract cites guidelines stays an RCT; guideline words only in the abstract are not a guideline
	assert.equal(bot.designOf({ title: "Balance exercise for older inpatients", abstract: "A randomized trial; usual care followed guidelines for fall prevention." }).label, "RCT");
	assert.equal(bot.designOf({ title: "Fall prevention in wards", abstract: "Practice guidelines for falls were reviewed by nurses." }), null);
	// Off: exactly the 0.40.0 labels
	assert.equal(bot.designOf({ pubTypes: ["Practice Guideline"] }, { guideline: false }), null);
	assert.equal(bot.designOf({ title: "Consensus statement and systematic review on falls" }, { guideline: false }).label, "系統性回顧");
	assert.equal(bot.designOf({ title: "Consensus statement and systematic review on falls" }).label, "臨床指引");
	assert.equal(bot.designOf({ pubTypes: ["Meta-Analysis"] }, { guideline: false }).label, "系統性回顧");
	// A title that names a primary study is that study, 「guidelines for」 or not (new PubMed records have no type yet)
	assert.equal(bot.designOf({ title: "Adherence to guidelines for fall prevention: a randomized controlled trial" }).label, "RCT");
	assert.equal(bot.designOf({ title: "Cross-sectional survey of adherence to guidelines on hand hygiene" }).label, "觀察性研究");
	assert.equal(bot.designOf({ title: "Practice guidelines for falls: a systematic review" }).label, "臨床指引");

	// Scores: the existing fixtures are unchanged with and without the level; a guideline scores like a systematic review
	let profile = bot.profileFrom({ cardBlocks: CARD_BLOCKS });
	let [a, b] = bot.parseEFetch(EFETCH);
	for (let c of [Object.assign({}, a, { cites: ["Lee 2021", "Chen 2024"] }), b]) {
		assert.deepEqual(bot.scoreCandidate(c, profile, { now: NOW }), bot.scoreCandidate(c, profile, { now: NOW, guideline: false }));
	}
	assert.equal(bot.scoreCandidate(Object.assign({}, a, { cites: ["Lee 2021", "Chen 2024"] }), profile, { now: NOW }).score, 87);
	let paper = { title: "Exercise and falls in older adults", abstract: "", year: "2026" };
	let g = bot.scoreCandidate(Object.assign({ pubTypes: ["Practice Guideline"] }, paper), profile, { now: NOW });
	let sr = bot.scoreCandidate(Object.assign({ pubTypes: ["Systematic Review"] }, paper), profile, { now: NOW });
	assert.equal(g.score, sr.score);
	assert.equal(g.design, "臨床指引");
	assert.ok(g.reasons.includes("臨床指引"));
	assert.equal(bot.scoreCandidate(Object.assign({ pubTypes: ["Practice Guideline"] }, paper), profile, { now: NOW, guideline: false }).design, "");
});

test("outcomeTerms: English through the user's aliases, English in the name, the 檢索詞表's ticked words; none → listed as untranslatable", () => {
	// Alias group with the exact name
	assert.deepEqual(bot.outcomeTerms([{ name: "跌倒" }], { aliasGroups: FALLS_ALIAS }), [{ name: "跌倒", terms: ["accidental falls", "falls"], via: ["同義詞"] }]);
	// A Chinese alias inside the outcome name: 跌倒 ⊂ 跌倒率
	assert.deepEqual(bot.outcomeTerms([{ name: "跌倒率" }], { aliasGroups: FALLS_ALIAS })[0].terms, ["accidental falls", "falls"]);
	// The outcome inside an alias name
	assert.deepEqual(bot.outcomeTerms(["住院"], { aliasGroups: [{ name: "住院天數", names: ["住院天數", "length of stay"] }] })[0].terms, ["length of stay"]);
	// English inside the name (full-width brackets too), plus an alias; NFKC lower case for the comparison
	assert.deepEqual(bot.outcomeTerms([{ name: "生活品質（Quality of Life）" }], { aliasGroups: [{ name: "生活品質", names: ["生活品質", "QoL"] }] }),
		[{ name: "生活品質（Quality of Life）", terms: ["quality of life", "qol"], via: ["名稱", "同義詞"] }]);
	assert.deepEqual(bot.outcomeTerms([{ name: "Falls" }], { aliasGroups: FALLS_ALIAS })[0].terms, ["falls", "accidental falls"]);
	// The card's 檢索詞表 O element: shares 跌倒 with the outcome → its ticked English, Entry Terms and MeSH headings
	let vocabO = {
		zh: [{ t: "跌倒", src: "card", on: true }],
		en: [{ t: "falls", src: "card", on: true }, { t: "fallers", src: "alias", on: false }],
		mesh: [{ heading: "Accidental Falls", ui: "D000058", on: true, entry: [{ t: "Falls, Accidental", src: "entry", on: true }] },
			{ heading: "Hip Fractures", ui: "D006620", on: false, entry: [] }],
		cinahl: [],
	};
	assert.deepEqual(bot.outcomeTerms([{ name: "跌倒率" }], { vocabO }), [{ name: "跌倒率", terms: ["falls", "accidental falls", "falls, accidental"], via: ["檢索詞表"] }]);
	// ... or with the card's O field when its 中文詞 list is empty; nothing from it when the names share nothing
	assert.deepEqual(bot.outcomeTerms([{ name: "跌倒次數" }], { vocabO: Object.assign({}, vocabO, { zh: [] }), cardO: "跌倒、falls" })[0].via, ["檢索詞表"]);
	assert.deepEqual(bot.outcomeTerms([{ name: "疼痛" }], { vocabO, cardO: "跌倒" })[0].terms, []);
	// No 檢索詞表 (a card from before it, or I's module missing): nothing from the card's O alone
	assert.deepEqual(bot.outcomeTerms([{ name: "跌倒率" }], { cardO: "跌倒、falls" })[0].terms, []);
	// Untranslatable: no English anywhere; empty names are skipped, duplicates once
	assert.deepEqual(bot.outcomeTerms([{ name: "住院天數" }, { name: "" }, { name: "住院天數" }], { aliasGroups: FALLS_ALIAS }), [{ name: "住院天數", terms: [], via: [] }]);
	// Capped
	let many = [{ name: "x", names: ["症狀", ...Array.from({ length: 20 }, (_, i) => `symptom ${i}`)] }];
	assert.equal(bot.outcomeTerms(["症狀"], { aliasGroups: many })[0].terms.length, 12);
	// Junk in
	assert.deepEqual(bot.outcomeTerms(null, null), []);
	assert.deepEqual(bot.outcomeTerms([{ name: "跌倒" }], { aliasGroups: "x", vocabO: { zh: "x", mesh: [null] } })[0].terms, []);
});

test("gradeFlag: a systematic review or RCT with the card's P and I and an outcome's word; anything else is not marked; always 「可能」", () => {
	let profile = bot.profileFrom({ cardBlocks: CARD_BLOCKS });
	let ctx = { outcomes: bot.outcomeTerms([{ name: "跌倒率" }, { name: "住院天數" }], { aliasGroups: FALLS_ALIAS }), picoKeys: ["P", "I"] };
	let flag = (c, x = ctx, p = profile) => bot.gradeFlag(c, bot.scoreCandidate(c, p, { now: NOW }), x);
	let sr = { title: "Exercise for older adults: a systematic review", abstract: "Exercise reduced falls (RR 0.80).", pubTypes: ["Systematic Review"], year: "2026" };
	let f = flag(sr);
	assert.deepEqual(f, { outcomes: [{ name: "跌倒率", hits: ["falls"] }], text: "🔔 可能影響 GRADE：跌倒率（命中 falls）" });
	// The MeSH counts; an RCT too
	let rct = { title: "Balance exercise in hospitalized older adults", abstract: "A trial.", mesh: ["Accidental Falls"], pubTypes: ["Randomized Controlled Trial"] };
	assert.equal(flag(rct).text, "🔔 可能影響 GRADE：跌倒率（命中 accidental falls、falls）");
	// Several outcomes: 「、」
	let two = Object.assign({}, sr, { abstract: "Exercise reduced falls and length of stay." });
	let ctx2 = { outcomes: bot.outcomeTerms([{ name: "跌倒" }, { name: "住院天數" }], { aliasGroups: [...FALLS_ALIAS, { name: "住院天數", names: ["住院天數", "length of stay"] }] }), picoKeys: ["P", "I"] };
	assert.equal(flag(two, ctx2).text, "🔔 可能影響 GRADE：跌倒（命中 falls）、住院天數（命中 length of stay）");
	// Not marked: an observational study, a guideline, P without I, no outcome word, no outcomes, a query-only profile
	assert.equal(flag(Object.assign({}, sr, { pubTypes: ["Observational Study"] })), null);
	assert.equal(flag(Object.assign({}, sr, { pubTypes: ["Practice Guideline"] })), null);
	assert.equal(flag({ title: "Falls in older adults: a systematic review", abstract: "Falls rose.", pubTypes: ["Systematic Review"] }), null, "P but not I");
	assert.equal(flag(Object.assign({}, sr, { abstract: "Exercise improved mood." })), null, "no outcome word");
	assert.equal(flag(sr, { outcomes: [], picoKeys: ["P", "I"] }), null);
	assert.equal(flag(sr, { outcomes: bot.outcomeTerms([{ name: "住院天數" }]), picoKeys: ["P", "I"] }), null, "only untranslatable outcomes");
	let qProfile = bot.profileFrom({ query: "older adults AND exercise AND falls" });
	let qKeys = ["P", "I"].filter(k => qProfile.some(el => el.key === k));
	assert.deepEqual(qKeys, []);
	assert.equal(flag(sr, { outcomes: ctx.outcomes, picoKeys: qKeys }, qProfile), null, "a profile from the search string");
	assert.equal(bot.gradeFlag(sr, null, ctx), null);
	// The outcome name cannot break the line
	let odd = { outcomes: [{ name: "跌倒｜*率*", terms: ["falls"] }], picoKeys: ["P", "I"] };
	assert.equal(flag(sr, odd).text, "🔔 可能影響 GRADE：跌倒/\\*率\\*（命中 falls）");
	// False marks: a generic word through an alias (品質 = quality inside 生活品質: every review has 「quality of
	// evidence」), a 3-letter word inside a longer one (LOS in 「loss to follow-up」), a P or I word (護理人員 = nurses
	// inside 護理人員滿意度: every paper with P has it)
	let generic = bot.outcomeTerms([{ name: "生活品質" }], { aliasGroups: [{ name: "品質", names: ["品質", "quality"] }] });
	assert.deepEqual(generic, [{ name: "生活品質", terms: [], via: [] }]);
	let review = Object.assign({}, sr, { abstract: "Exercise helped. Quality of evidence was low; loss to follow-up was high." });
	assert.equal(flag(review, { outcomes: [{ name: "住院天數（LOS）", terms: ["los"] }], picoKeys: ["P", "I"] }), null);
	assert.equal(flag(Object.assign({}, review, { abstract: "Length of stay (LOS) fell." }), { outcomes: [{ name: "住院天數（LOS）", terms: ["los"] }], picoKeys: ["P", "I"] }).text,
		"🔔 可能影響 GRADE：住院天數（LOS）（命中 los）");
	let nurses = bot.outcomeTerms([{ name: "長者滿意度" }], { aliasGroups: [{ name: "長者", names: ["長者", "older adults"] }, { name: "滿意度", names: ["滿意度", "satisfaction"] }] });
	assert.deepEqual(nurses[0].terms, ["older adults", "satisfaction"]);
	let piTerms = profile.filter(el => el.key === "P" || el.key === "I").flatMap(el => el.terms);
	assert.equal(flag(sr, { outcomes: nurses, picoKeys: ["P", "I"], piTerms }), null, "older adults is the P");
	assert.equal(flag(Object.assign({}, sr, { abstract: "Patient satisfaction rose." }), { outcomes: nurses, picoKeys: ["P", "I"], piTerms }).text,
		"🔔 可能影響 GRADE：長者滿意度（命中 satisfaction）");
	for (let t of [f.text, flag(rct).text, flag(two, ctx2).text]) {
		assert.match(t, /可能影響 GRADE/);
		assert.doesNotMatch(t, BANNED);
	}
});

test("botLine with the 🔔 mark after the title and the day it was listed last; parseListed reads score, mark, day (also in a folded callout)", () => {
	let c = ranked({ doi: "10.5555/g", pmid: "12", title: "Exercise for falls: a systematic review", year: "2026", journal: "J" }, 80, "高", ["命中 P、I、O", "系統性回顧"]);
	c.grade = { outcomes: [{ name: "跌倒率", hits: ["falls"] }], text: "🔔 可能影響 GRADE：跌倒率（命中 falls）" };
	c.listedAt = "2026-10-23";
	let line = bot.botLine(c, false);
	assert.equal(line, "- [ ] ⭐⭐⭐ **Exercise for falls: a systematic review** (2026)｜🔔 可能影響 GRADE：跌倒率（命中 falls）｜*J*｜80 分：命中 P、I、O · 系統性回顧｜來源 PubMed｜"
		+ "[DOI](https://doi.org/10.5555/g) · [PubMed](https://pubmed.ncbi.nlm.nih.gov/12/)｜列入 2026-10-23");
	assert.match(line, /｜列入 \d{4}-\d{2}-\d{2}$/);
	let plain = bot.botLine(Object.assign({}, c, { grade: null, doi: "10.5555/h", pmid: "" }), false);
	let note = `%% zotero-bridge:start %%\n${line}\n> - [ ] ${plain.slice(6)}\n- [ ] ⭐ **Old line** (2024)｜10 分：沒有摘要｜來源 PubMed｜[DOI](https://doi.org/10.5555/old)\n%% zotero-bridge:end %%`;
	assert.deepEqual(bot.parseListed(note).map(l => [l.key, l.score, l.grade, l.listedAt, l.folded]), [
		["doi:10.5555/g", 80, true, "2026-10-23", false],
		["doi:10.5555/h", 80, false, "2026-10-23", true],
		["doi:10.5555/old", 10, false, "", false],
	]);
	// The importer still reads the line (the title, the DOI)
	assert.deepEqual(cc.parseChecked(`%% zotero-bridge:start %%\n${bot.botLine(c, true)}\n%% zotero-bridge:end %%`).map(x => [x.key, x.title]),
		[["doi:10.5555/g", "Exercise for falls: a systematic review"]]);
});

test("buildBotSection: 🔔 lines first among the unticked, the 可能影響 GRADE card, the settings explain the mark and name the outcomes it can't match", () => {
	let flagged = ranked({ doi: "10.5555/f", title: "F", year: "2026" }, 45, "中", ["命中 P、I、O"]);
	flagged.grade = { outcomes: [{ name: "跌倒率", hits: ["falls"] }], text: "🔔 可能影響 GRADE：跌倒率（命中 falls）" };
	let run = {
		at: NOW, counts: { pubmed: 2, citations: 0 }, errors: [],
		candidates: [ranked({ doi: "10.5555/a", title: "A", year: "2026" }, 87, "高", ["命中 P、I、O"]), flagged],
		gradeOutcomes: bot.outcomeTerms([{ name: "跌倒率" }, { name: "住院天數" }], { aliasGroups: FALLS_ALIAS }),
	};
	let region = "%% zotero-bridge:start %%\n- [x] ⭐ **C** (2025)｜10 分：沒有摘要｜來源 PubMed｜[DOI](https://doi.org/10.5555/c)\n%% zotero-bridge:end %%";
	let built = bot.buildBotSection(region, run, BOT, { layout: "board" });
	let list = built.section.slice(built.section.indexOf("## 待看"));
	assert.match(list, /^## 待看（3 篇）\n\n- \[x\] ⭐ \*\*C\*\*[^\n]*\n- \[ \] ⭐⭐ \*\*F\*\* \(2026\)｜🔔 可能影響 GRADE：跌倒率（命中 falls）｜[^\n]*｜列入 2026-10-23\n- \[ \] ⭐⭐⭐ \*\*A\*\*/);
	assert.equal(built.grade, 1);
	assert.match(built.section, /> > \[!zm-kpi\] 可能影響 GRADE\n> > \*\*1 篇\*\* {2}\n> > 讀過再決定要不要更新 GRADE/);
	assert.match(built.section, /> 🔔 可能影響 GRADE：分類有 GRADE 表時，新的系統性回顧或 RCT 如果同時命中 PICO 卡的 P、I 和某個結果指標（結果名稱用概念卡片的同義詞轉成英文），就標出來並排在前面。只是提醒，讀過再決定要不要更新 GRADE。/);
	assert.match(built.section, /> 結果指標「住院天數」沒有英文詞，機器人比對不到：到 設定 → 概念卡片 → 同義詞合併 加一行「住院天數 = 英文詞」（例如「跌倒率 = falls」）。/);
	assert.doesNotMatch(built.section, /結果指標「跌倒率」沒有英文詞/);
	// The later run keeps the mark and its place from the line itself
	let again = bot.buildBotSection(built.section, { at: "2026-10-24T08:00:00Z", counts: { pubmed: 0, citations: 0 }, errors: [], candidates: [] }, BOT, {});
	let list2 = again.section.slice(again.section.indexOf("## 待看"));
	assert.ok(list2.indexOf("**F**") < list2.indexOf("**A**"));
	assert.equal(again.grade, 1);
	// Classic: the same settings lines in the info callout; without GRADE outcomes, no line and no card
	let classic = bot.buildBotSection("", run, BOT, {});
	assert.match(classic.section, /^> \[!info\][^\n]*\n(?:>[^\n]*\n)*> 🔔 可能影響 GRADE：分類有 GRADE 表時/);
	let none = bot.buildBotSection("", Object.assign({}, run, { gradeOutcomes: null, candidates: [run.candidates[0]] }), BOT, { layout: "board" });
	assert.doesNotMatch(none.section, /GRADE/);
	for (let t of [built.section, classic.section, again.section]) {
		assert.doesNotMatch(t, BANNED);
		assert.ok(onlyMaybe(t), "every 影響 GRADE is 可能影響 GRADE");
	}
	// 研究設計: ties in DESIGNS order, 臨床指引 first
	let designs = ["RCT", "臨床指引", "系統性回顧"].map((d, i) => Object.assign(ranked({ doi: `10.5555/d${i}`, title: `D${i}`, year: "2026" }, 50, "中", []), { rank: { score: 50, tier: "中", stars: "⭐⭐", design: d, reasons: [] } }));
	let chart = bot.buildBotSection("", { at: NOW, counts: { pubmed: 3, citations: 0 }, errors: [], candidates: designs }, BOT, { layout: "board" }).section;
	assert.match(chart, /\[!zm-chart\] 研究設計\n> > 臨床指引 [^\n]*\n> > 系統性回顧 [^\n]*\n> > RCT /);
});

test("已過期 (topicBot.expire): old lines get a day, unticked lines past the weeks fold away (not in 待看), ticked and 🔔 never expire, restore brings them back, off folds nothing", () => {
	let L = (box, title, extra, doi) => `- [${box}] ⭐⭐ **${title}** (2026)｜${extra}50 分：命中 P｜來源 PubMed｜[DOI](https://doi.org/10.5555/${doi})`;
	let region = ["%% zotero-bridge:start %%",
		L(" ", "Before dates", "", "old"),
		L(" ", "Stale", "", "stale") + "｜列入 2026-09-01",
		L("x", "Ticked", "", "ticked") + "｜列入 2026-09-01",
		L(" ", "Flagged", "🔔 可能影響 GRADE：跌倒率（命中 falls）｜", "flag") + "｜列入 2026-09-01",
		L(" ", "Recent", "", "recent") + "｜列入 2026-10-10",
		"%% zotero-bridge:end %%"].join("\n");
	let run = { at: NOW, counts: { pubmed: 1, citations: 0 }, errors: [], candidates: [ranked({ doi: "10.5555/new", title: "New", year: "2026" }, 30, "低", [])] };
	let expire = { weeks: "4", restoredAt: "", now: NOW };
	let built = bot.buildBotSection(region, run, BOT, { layout: "board", expire });
	assert.deepEqual([built.pending, built.expired, built.fresh], [5, 1, 1]);
	let s = built.section;
	let list = s.slice(s.indexOf("## 待看"), s.indexOf("已過期"));
	assert.match(list, /^## 待看（5 篇）\n/);
	assert.doesNotMatch(list, /Stale/);
	assert.match(list, /\*\*Before dates\*\*[^\n]*\[DOI\]\(https:\/\/doi\.org\/10\.5555\/old\)｜列入 2026-10-23\n/, "an old line counts from this run");
	assert.match(list, /\*\*New\*\*[^\n]*｜列入 2026-10-23/);
	assert.match(s, /\n\n> \[!zm-ref\]- 已過期（1 篇）\n> - \[ \] ⭐⭐ \*\*Stale\*\*[^\n]*｜列入 2026-09-01\n>\n> 超過 4 週沒有處理的候選收在這裡，沒有刪除；勾選一樣會匯入。要全部放回待看：在 Zotero 分類上按右鍵 → ZotMax ▸ 主題搜尋機器人：建立或修改 → 「把過期的候選放回待看」。/);
	assert.match(s, /\[!zm-kpi\] 待看\n> > \*\*5 篇\*\*/);
	assert.ok(built.listed.includes("doi:10.5555/stale"));
	// The next run reads the folded line back: still expired, one fold; a tick inside it brings it back to 待看
	let note = `%% zotero-bridge:start %%\n${s}\n%% zotero-bridge:end %%`;
	let quiet = { at: "2026-10-24T08:00:00Z", counts: { pubmed: 0, citations: 0 }, errors: [], candidates: [] };
	let next = bot.buildBotSection(note, quiet, BOT, { expire: Object.assign({}, expire, { now: "2026-10-24T08:00:00Z" }) });
	assert.deepEqual([next.pending, next.expired], [5, 1]);
	assert.equal(next.section.match(/已過期（/g).length, 1);
	assert.match(next.section, /\n## 待看（5 篇）\n/, "classic: the fold too");
	let ticked = bot.buildBotSection(note.replace("> - [ ] ⭐⭐ **Stale**", "> - [x] ⭐⭐ **Stale**"), quiet, BOT, { expire });
	assert.deepEqual([ticked.pending, ticked.expired], [6, 0]);
	assert.match(ticked.section, /\n## 待看（6 篇）\n\n- \[x\] ⭐⭐ \*\*(Ticked|Stale)\*\*/);
	assert.doesNotMatch(ticked.section, /已過期/);
	// 「把過期的候選放回待看」: restoredAt counts as their day
	let restored = bot.buildBotSection(note, quiet, BOT, { expire: Object.assign({}, expire, { restoredAt: "2026-10-20T09:00:00.000Z" }) });
	assert.deepEqual([restored.pending, restored.expired], [6, 0]);
	// ... until the weeks pass again
	let later = bot.buildBotSection(note, quiet, BOT, { expire: { weeks: 4, restoredAt: "2026-10-20T09:00:00.000Z", now: "2026-11-30T08:00:00Z" } });
	assert.ok(later.expired >= 1);
	// Off: nothing folded, old lines left as they were (new lines still carry their day)
	let off = bot.buildBotSection(region, run, BOT, { layout: "board" });
	assert.deepEqual([off.pending, off.expired], [6, 0]);
	assert.doesNotMatch(off.section, /已過期/);
	assert.match(off.section, /10\.5555\/old\)\n/, "not stamped");
	assert.match(off.section, /\*\*New\*\*[^\n]*｜列入 2026-10-23/);
	// The fold is capped (the newest kept) and the rest dropped
	let many = ["%% zotero-bridge:start %%", ...Array.from({ length: bot.MAX_LISTED + 3 }, (_, i) => L(" ", `S${i}`, "", `s${i}`) + `｜列入 2026-08-${String(1 + (i % 28)).padStart(2, "0")}`), "%% zotero-bridge:end %%"].join("\n");
	let capped = bot.buildBotSection(many, quiet, BOT, { expire });
	assert.equal(capped.expired, bot.MAX_LISTED);
	assert.equal(capped.dropped.length, 3);
	// Weeks as typed in the settings
	assert.deepEqual(["2", "abc", "0", "100", 3].map(bot.expireWeeks), [2, 4, 4, 52, 3]);
	assert.equal(bot.expireCutoff(NOW, 4), "2026-09-25");
	for (let t of [s, next.section, off.section]) assert.doesNotMatch(t, BANNED);
});

test("normalizeBot keeps restoredAt and stats.expired", () => {
	let n = bot.normalizeBot({ name: "跌倒", restoredAt: "2026-10-20T09:00:00.000Z", stats: { pending: 3, high: 1, expired: 4, at: "x" } });
	assert.deepEqual([n.restoredAt, n.stats], ["2026-10-20T09:00:00.000Z", { pending: 3, high: 1, expired: 4, at: "x" }]);
	assert.deepEqual([bot.normalizeBot({ restoredAt: "soon" }).restoredAt, bot.normalizeBot({}).stats], ["", { pending: 0, high: 0, expired: 0, at: "" }]);
});
