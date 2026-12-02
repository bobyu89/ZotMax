// 檢索驗證 (content/search-validation.js): the saved queries, the default benchmark papers, the PubMed terms, recall,
// the missed papers' MeSH, the Markdown (plain and 看板), the raw database overlap, the data block and the note (pure)
const test = require("node:test");
const assert = require("node:assert/strict");
const sv = require("../content/search-validation.js");
const screening = require("../content/screening.js");
const log = require("../content/search-log.js");
const bot = require("../content/topic-bot.js");

const CFG = screening.normalizeConfig({});
// H's words that never appear (any 「飽和」 only inside 「可能已飽和」)
const BANNED = ["查完了", "已完整", "足夠", "合格", "不及格", "分數", "紅燈", "綠燈", "可以停", "停止搜尋", "不用再查"];

function clean(text) {
	for (let w of BANNED) assert.ok(!text.includes(w), `banned word ${w}`);
	for (let m of text.matchAll(/飽和/g)) assert.equal(text.slice(Math.max(0, m.index - 3), m.index), "可能已", "every 飽和 is 可能已飽和");
}

const EFETCH = `<?xml version="1.0" ?>
<PubmedArticleSet>
<PubmedArticle><MedlineCitation><PMID Version="1">300</PMID><Article><Journal><JournalIssue><PubDate><Year>2021</Year></PubDate></JournalIssue><Title>J Adv Nurs</Title></Journal>
<ArticleTitle>Balance exercise in wards</ArticleTitle></Article><MeshHeadingList>
<MeshHeading><DescriptorName UI="D000058">Accidental Falls</DescriptorName></MeshHeading>
<MeshHeading><DescriptorName UI="D005081">Exercise Therapy</DescriptorName></MeshHeading>
<MeshHeading><DescriptorName UI="D004856">Postural Balance</DescriptorName></MeshHeading>
</MeshHeadingList></MedlineCitation></PubmedArticle>
<PubmedArticle><MedlineCitation><PMID Version="1">400</PMID><Article><Journal><JournalIssue><PubDate><Year>2022</Year></PubDate></JournalIssue><Title>Int J Nurs Stud</Title></Journal>
<ArticleTitle>Exercise for inpatients</ArticleTitle></Article><MeshHeadingList>
<MeshHeading><DescriptorName UI="D005081">Exercise Therapy</DescriptorName></MeshHeading>
<MeshHeading><DescriptorName UI="D000368">Aged</DescriptorName></MeshHeading>
</MeshHeadingList></MedlineCitation></PubmedArticle>
</PubmedArticleSet>`;

const QUERY = '("Accidental Falls"[Mesh] OR fall*[tiab]) AND (hospital*[tiab] OR inpatient*)';
const TRANSLATION = '("accidental falls"[MeSH Terms] OR "fall*"[Title/Abstract]) AND ("aged"[MeSH Terms] OR inpatient*[All Fields])';

function record(n, fields = {}) {
	return Object.assign({
		id: n, key: `K${n}`, ref: `1/K${n}`, title: `Study ${n} on falls in hospital wards`, year: "2022", doi: "", extra: "",
		creators: [{ lastName: `Lin${n}`, creatorType: "author" }], tags: [],
	}, fields);
}

test("queryChoices: 檢索日誌 → bot → watch, newest first, labels, identical queries once, empty dropped", () => {
	let entries = [
		log.normalizeEntry({ id: "a", kind: "search", status: "formal", database: "PubMed", date: "2026-10-01", query: "falls AND hospital", hits: 412 }),
		log.normalizeEntry({ id: "b", kind: "search", status: "formal", database: "CINAHL", date: "2026-11-02", query: "MH \"Accidental Falls\"", hits: null }),
		log.normalizeEntry({ id: "c", kind: "search", status: "exploratory", database: "PubMed", date: "2026-11-05", query: "trial query" }),
		log.normalizeEntry({ id: "d", kind: "search", status: "formal", database: "PubMed", date: "2026-11-03", query: "" }),
		log.normalizeEntry({ kind: "dedupe", date: "2026-11-04" }),
		Object.assign(log.normalizeEntry({ id: "e", kind: "search", status: "formal", database: "PubMed", date: "2026-11-06", query: "x" }), { deleted: true }),
	];
	let list = sv.queryChoices({
		log: { entries },
		bot: { query: "falls  AND   hospital", createdAt: "2026-09-01T00:00:00Z" },
		watches: [{ id: "w1", name: "跌倒", query: "falls[ti]" }, { id: "w2", name: "空的", query: " " }],
	});
	assert.deepEqual(list.map(c => [c.id, c.kind, c.label, c.database]), [
		["log:b", "log", "檢索日誌 2026-11-02 CINAHL（命中 —）", "CINAHL"],
		["log:a", "log", "檢索日誌 2026-10-01 PubMed（命中 412）", "PubMed"],
		["watch:w1", "watch", "PubMed 追蹤：跌倒", "PubMed"],
	], "the bot's query equals the log's (spacing aside): the first label wins");
	assert.equal(list[1].query, "falls AND hospital");
	assert.equal(list[1].date, "2026-10-01");
	// The bot alone; a log given as a plain list
	assert.deepEqual(sv.queryChoices({ bot: { query: "falls" } }).map(c => c.label), ["主題搜尋機器人的檢索式"]);
	assert.deepEqual(sv.queryChoices({ log: [entries[0]] }).map(c => c.id), ["log:a"]);
	assert.deepEqual(sv.queryChoices({}), []);
});

test("pickDefaults: included from another source ticked (without a PMID too); from PubMed not; duplicates out; the all-from-PubMed warning; aliases via same", () => {
	let records = [
		record(1, { extra: "PMID: 111", tags: ["篩選/全文/納入", "來源/引文追蹤"] }),
		record(2, { extra: "PMID: 222", tags: ["篩選/全文/納入", "來源/PubMed"] }),
		record(3, { doi: "10.5555/x3", tags: ["篩選/全文/納入", "來源/華藝"] }),
		record(4, { extra: "PMID: 444", tags: ["篩選/標題摘要/納入"] }),
		record(5, { extra: "PMID: 555", tags: ["篩選/全文/納入", "篩選/重複"] }),
		record(6, { citation: "陳美玲，2024", extra: "PMID: 666", tags: ["篩選/全文/納入", "來源/CINAHL"] }),
	];
	let { rows, warning } = sv.pickDefaults(records, CFG);
	assert.equal(warning, "");
	assert.deepEqual(rows.map(r => [r.ref, r.pmid, r.included, r.fromDatabase, r.checked]), [
		["1/K1", "111", true, false, true],
		["1/K2", "222", true, true, false],
		["1/K3", "", true, false, true],
		["1/K6", "666", true, false, true],
		["1/K4", "444", false, false, false],
	], "included first; the duplicate is left out");
	assert.equal(rows[0].citation, "Lin1, 2022");
	assert.equal(rows[3].citation, "陳美玲，2024", "the caller's citation is kept");
	assert.equal(rows[2].doi, "10.5555/x3");
	assert.deepEqual(rows[0].sources, ["引文追蹤"]);

	// Every included study came from PubMed (MEDLINE is the same source with search-log's aliases)
	let fromPubMed = [record(1, { extra: "PMID: 1", tags: ["篩選/全文/納入", "來源/PubMed"] }), record(2, { extra: "PMID: 2", tags: ["篩選/全文/納入", "來源/MEDLINE"] })];
	let plain = sv.pickDefaults(fromPubMed, CFG);
	assert.deepEqual(plain.rows.map(r => r.checked), [false, true], "without aliases MEDLINE is another source");
	let aliased = sv.pickDefaults(fromPubMed, CFG, { same: log.sameSource });
	assert.deepEqual(aliased.rows.map(r => r.checked), [false, false]);
	assert.equal(aliased.warning, "納入研究都是從 PubMed 匯入的：拿它們驗證，回收率一定是 100%，看不出漏了什麼。請勾選你在檢索前就知道該被找到的文獻（例如指導教授給的、引文追蹤或其他資料庫找到的）。");
	assert.equal(sv.pickDefaults([record(1, { tags: ["來源/PubMed"] })], CFG).warning, "", "no included study, no warning");

	// A study whose PubMed copy was tagged 重複 was still imported from PubMed: the kept CINAHL copy is not a default
	let pair = [
		record(1, { extra: "PMID: 10", doi: "10.5555/two", tags: ["篩選/全文/納入", "來源/CINAHL"] }),
		record(2, { extra: "PMID: 10", doi: "10.5555/TWO", tags: ["篩選/重複", "來源/PubMed"] }),
		record(3, { extra: "PMID: 30", tags: ["篩選/全文/納入", "來源/CINAHL"] }),
	];
	let grouped = sv.pickDefaults(pair, CFG);
	assert.deepEqual(grouped.rows.map(r => [r.ref, r.fromDatabase, r.checked, r.sources]), [
		["1/K1", true, false, ["CINAHL", "PubMed"]], ["1/K3", false, true, ["CINAHL"]],
	]);
	assert.deepEqual(sv.pickDefaults(pair, CFG, { groups: [] }).rows.map(r => r.checked), [true, true], "the caller's groups (none) win");
});

test("benchmarkTerm, its batches, doiTerm", () => {
	assert.equal(sv.benchmarkTerm("falls AND hospital", ["36547121", "35012345"]), "(falls AND hospital) AND (36547121[uid] OR 35012345[uid])");
	assert.throws(() => sv.benchmarkTerm("falls", []), /沒有 PMID/);
	let ids = Array.from({ length: 120 }, (_, i) => String(1000 + i));
	let batches = sv.chunk(ids, sv.BATCH);
	assert.equal(sv.BATCH, 50);
	assert.deepEqual(batches.map(b => b.length), [50, 50, 20]);
	assert.equal((sv.benchmarkTerm("q", batches[0]).match(/\[uid\]/g) || []).length, 50);
	assert.equal(sv.doiTerm("https://doi.org/10.1016/J.IJNURSTU.2021.104040"), '"10.1016/j.ijnurstu.2021.104040"[aid]');
	assert.equal(sv.doiTerm("not a doi"), "");
});

test("recallResult: 「找回 7/9」, rows without a PMID are unverifiable and not in the total, nothing to check", () => {
	let rows = [...Array.from({ length: 9 }, (_, i) => ({ ref: `r${i}`, pmid: String(100 + i) })), { ref: "zh", pmid: "" }, { ref: "thesis", pmid: "" }];
	let r = sv.recallResult(rows, new Set(["100", "101", "102", "103", "104", "105", "106", "999"]));
	assert.equal(r.headline, "找回 7/9");
	assert.equal(r.total, 9);
	assert.deepEqual(r.missed.map(x => x.ref), ["r7", "r8"]);
	assert.deepEqual(r.unverifiable.map(x => x.ref), ["zh", "thesis"]);
	let none = sv.recallResult([{ ref: "zh", pmid: "" }], []);
	assert.equal(none.total, 0);
	assert.equal(none.headline, "沒有可以自動驗證的基準文獻");
	assert.ok(!/0\/0/.test(none.headline));
});

test("termInQuery: quotes, field tags, truncation, case; MeSH through PubMed's translation", () => {
	assert.equal(sv.termInQuery("Accidental Falls", QUERY, ""), true, "\"Accidental Falls\"[Mesh]");
	assert.equal(sv.termInQuery("accidental falls", 'accidental falls[tiab]', ""), true);
	assert.equal(sv.termInQuery("Inpatients", QUERY, ""), false, "the * is removed: inpatient* is the phrase inpatient");
	assert.equal(sv.termInQuery("Inpatient", QUERY, ""), true);
	assert.equal(sv.termInQuery("Falls", QUERY, ""), true, "a whole phrase inside a longer one");
	assert.equal(sv.termInQuery("Fall", "falls[tiab]", ""), false, "not part of a word");
	assert.equal(sv.termInQuery("Exercise Therapy", QUERY, TRANSLATION), false);
	assert.equal(sv.termInQuery("Aged", QUERY, TRANSLATION), true, "PubMed mapped a word to the MeSH");
	assert.equal(sv.termInQuery("ＡＧＥＤ", "aged[mh]", ""), true, "NFKC");
	assert.equal(sv.termInQuery("", QUERY, TRANSLATION), false);
});

test("missedTerms and meshTally on EFetch records", () => {
	let records = bot.parseEFetch(EFETCH);
	let missed = sv.missedTerms([{ ref: "a", pmid: "300", citation: "Lin, 2021" }, { ref: "b", pmid: "400", citation: "Wu, 2022" }, { ref: "c", pmid: "500" }], records, QUERY, TRANSLATION);
	assert.deepEqual(missed[0].mesh, [
		{ term: "Accidental Falls", inQuery: true }, { term: "Exercise Therapy", inQuery: false }, { term: "Postural Balance", inQuery: false },
	]);
	assert.deepEqual(missed[1].mesh, [{ term: "Exercise Therapy", inQuery: false }, { term: "Aged", inQuery: true }]);
	assert.deepEqual(missed[2].mesh, [], "no EFetch record");
	assert.equal(missed[0].citation, "Lin, 2021");
	assert.deepEqual(sv.meshTally(missed), [{ term: "Exercise Therapy", papers: 2 }, { term: "Postural Balance", papers: 1 }]);
	let many = [{ mesh: Array.from({ length: 20 }, (_, i) => ({ term: `T${String(i).padStart(2, "0")}`, inQuery: false })) }];
	assert.equal(sv.meshTally(many).length, 12);
	// MEDLINE check tags (Humans, Female, Aged …) are on almost every paper: listed per paper, never in the tally
	let tagged = [{ mesh: ["Humans", "Female", "Aged, 80 and over", "Middle Aged", "Hospitals"].map(term => ({ term, inQuery: false })) }];
	assert.deepEqual(sv.meshTally(tagged), [{ term: "Hospitals", papers: 1 }]);
});

function sampleRun(fields = {}) {
	let records = bot.parseEFetch(EFETCH);
	let missed = sv.missedTerms([{ ref: "1/A", pmid: "300", citation: "Lin, 2021" }, { ref: "1/B", pmid: "400", citation: "Wu, 2022" }], records, QUERY, TRANSLATION);
	return sv.normalizeRun(Object.assign({
		id: "v1", at: "2026-11-20T08:00:00.000Z", date: "2026-11-20",
		source: { kind: "log", label: "檢索日誌 2026-11-02 PubMed（命中 412）" },
		query: QUERY, count: 412, translation: TRANSLATION,
		benchmark: [
			...Array.from({ length: 7 }, (_, i) => ({ ref: `1/F${i}`, citation: `Found${i}, 2020`, pmid: String(10 + i), found: true })),
			{ ref: "1/A", citation: "Lin, 2021", pmid: "300", found: false }, { ref: "1/B", citation: "Wu, 2022", pmid: "400", found: false },
			{ ref: "1/Z", citation: "陳美玲，2024", pmid: "", found: null },
		],
		found: 7, total: 9, unverifiable: 1, missed, requests: 4,
	}, fields));
}

test("recallMarkdown (plain): headline, counts, query, missed with MeSH marks, the tally and the question, unverifiable, translation, caveat", () => {
	let md = sv.recallMarkdown(sampleRun());
	assert.match(md, /^## 基準文獻回收率（2026-11-20）\n\n\*\*找回 7\/9\*\*（PubMed）\n\n/);
	assert.ok(md.includes("基準文獻 10 篇：找回 7、漏掉 2；1 篇沒有 PMID，無法自動驗證（列在下面，沒有算進 /9）。  \n這個檢索式在 PubMed 目前有 412 筆。  \n檢索式來源：檢索日誌 2026-11-02 PubMed（命中 412）"), md);
	assert.ok(md.includes("```text\n" + QUERY + "\n```"));
	assert.ok(md.includes("- [Lin, 2021（PMID 300）](https://pubmed.ncbi.nlm.nih.gov/300/)：Accidental Falls（檢索式裡有）、Exercise Therapy（檢索式裡沒有）、Postural Balance（檢索式裡沒有）"), md);
	assert.ok(md.includes("漏掉的文獻有、但檢索式沒有的 MeSH：Exercise Therapy（2 篇）、Postural Balance（1 篇）"));
	assert.ok(md.includes(sv.QUESTION));
	assert.ok(md.includes("### 無法自動驗證\n\n請自己在 PubMed 或原資料庫確認這幾篇找不找得到。\n- 陳美玲，2024"));
	assert.ok(md.includes("> [!note]- PubMed 怎麼解讀這個檢索式\n> " + TRANSLATION));
	assert.ok(md.includes(sv.CAVEAT));
	clean(md);
	// Nothing to verify: no 0/0
	let none = sv.recallMarkdown(sampleRun({ found: 0, total: 0, unverifiable: 1, missed: [] }));
	assert.match(none, /\*\*沒有可以自動驗證的基準文獻\*\*/);
	assert.ok(!none.includes("0/0"));
	assert.ok(!none.includes("/0）"), "no 「沒有算進 /0」");
	assert.ok(none.includes("1 篇沒有 PMID，無法自動驗證（列在下面）。"));
	assert.match(none, /沒有漏掉的基準文獻。/);
	assert.ok(!none.includes(sv.QUESTION), "no tally, no question");
});

test("recallMarkdown (看板): number cards, the missed papers open, the rest folded, the caveat and the question", () => {
	let md = sv.recallMarkdown(sampleRun(), { layout: "board", link: "Zotero/Reviews/檢索日誌/跌倒 檢索驗證" });
	assert.match(md, /^> \[!zm-board\] 基準文獻回收率\n/);
	assert.ok(md.includes("> > [!zm-kpi] 找回\n> > **7/9**  \n> > PubMed · 2026-11-20"), md);
	assert.ok(md.includes("> > [!zm-kpi] 無法自動驗證\n> > **1 篇**  \n> > 沒有 PMID"));
	assert.ok(md.includes("> > [!zm-next|wide] 漏掉的文獻"));
	assert.ok(md.includes(sv.QUESTION));
	assert.ok(md.includes("> [!zm-ref]- PubMed 怎麼解讀這個檢索式"));
	assert.ok(md.includes("> [!zm-ref]- 無法自動驗證（1 篇）"));
	assert.ok(md.includes(sv.CAVEAT));
	assert.ok(md.endsWith("歷次紀錄：[[Zotero/Reviews/檢索日誌/跌倒 檢索驗證]]"));
	clean(md);
	assert.ok(sv.recallMarkdown(sampleRun({ found: 0, total: 0 }), { layout: "board" }).includes("> > **—**  \n> > 沒有可以自動驗證的基準文獻"));
});

test("historyTable", () => {
	let t = sv.historyTable([sampleRun(), sampleRun({ date: "2026-11-01", total: 0, found: 0, unverifiable: 2, source: { kind: "pasted", label: "自己貼上" } })]);
	assert.equal(t, [
		"| 日期 | 檢索式來源 | 找回 | 無法自動驗證 |", "|---|---|---:|---:|",
		"| 2026-11-20 | 檢索日誌 2026-11-02 PubMed（命中 412） | 7/9 | 1 |", "| 2026-11-01 | 自己貼上 | — | 2 |",
	].join("\n"));
});

test("overlapTable: one study per duplicate group, the union of its 來源/ tags; unique and pair counts; untagged records", () => {
	let records = [
		// The same paper from PubMed and from CINAHL (same DOI): one study, the CINAHL copy tagged 重複
		record(1, { doi: "10.5555/a", tags: ["來源/PubMed"] }),
		record(2, { doi: "10.5555/A", tags: ["來源/CINAHL", "篩選/重複"] }),
		record(3, { doi: "10.5555/b", title: "Only in PubMed paper on wards", tags: ["來源/PubMed"] }),
		record(4, { doi: "10.5555/c", title: "Only in CINAHL paper about nurses", tags: ["來源/CINAHL"] }),
		record(5, { doi: "10.5555/d", title: "A citation chase find about balance", tags: ["來源/引文追蹤"] }),
		record(6, { doi: "10.5555/e", title: "Untagged paper about falls in homes", tags: [] }),
	];
	let o = sv.overlapTable(records, screening.findDuplicates(records, CFG), CFG);
	assert.equal(o.studies, 5);
	assert.deepEqual(o.databases.map(d => [d.name, d.records, d.studies, d.unique]), [
		["CINAHL", 2, 2, 1], ["PubMed", 2, 2, 1], ["引文追蹤", 1, 1, 1], ["未標示來源", 1, 1, 1],
	]);
	assert.deepEqual(o.pairs, [["CINAHL", "PubMed", 1], ["CINAHL", "引文追蹤", 0], ["PubMed", "引文追蹤", 0]]);
	// groups computed when not given
	assert.deepEqual(sv.overlapTable(records, null, CFG).pairs, o.pairs);
	let md = sv.overlapMarkdown(o);
	assert.match(md, /^## 資料庫重疊（原始數字）\n\n同一篇在不同資料庫的匯入，依「找重複」的規則/);
	assert.ok(md.includes("| 資料庫 | 匯入筆數 | 研究數 | 只有這個資料庫有 |\n|---|---:|---:|---:|\n| CINAHL | 2 | 2 | 1 |"));
	assert.ok(md.includes("| CINAHL | PubMed | 1 |"));
	assert.ok(md.includes("ZotMax 不推估還有多少沒找到"));
	clean(md);
	// One named database: nothing to compare
	assert.equal(sv.overlapMarkdown(sv.overlapTable([record(1, { tags: ["來源/PubMed"] }), record(2, { title: "Another untagged paper here" })], [], CFG)), "");
});

test("encodeRuns / decodeRuns: round trip with %% inside a query; a broken block is []", () => {
	let run = sampleRun({ query: 'falls AND "100%%" OR 50%[tiab]' });
	let block = sv.encodeRuns([run]);
	assert.match(block, /^%% zotmax-validation-data\n\{"v":1,"runs":\[.*\]\}\n%%$/);
	assert.equal(block.split("\n")[1].includes("%"), false, "no % inside the JSON line");
	let back = sv.decodeRuns(`text before\n\n${block}\n\nafter`);
	assert.equal(back.length, 1);
	assert.equal(back[0].query, 'falls AND "100%%" OR 50%[tiab]');
	assert.deepEqual(back[0].missed[0].mesh[1], { term: "Exercise Therapy", inQuery: false });
	assert.deepEqual(sv.decodeRuns("%% zotmax-validation-data\n{broken\n%%"), []);
	assert.deepEqual(sv.decodeRuns(""), []);
	assert.deepEqual(sv.decodeRuns(null), []);
});

test("buildValidationNote: frontmatter (no prisma_ key), sections, 10 runs with details only on the newest; ✍️ 我的筆記 kept", () => {
	let runs = Array.from({ length: 12 }, (_, i) => sampleRun({ id: `v${i}`, date: `2026-11-${String(20 - i).padStart(2, "0")}` }));
	let overlap = sv.overlapTable([record(1, { doi: "10.5555/a", tags: ["來源/PubMed"] }), record(2, { doi: "10.5555/b", title: "Other paper about wards and falls", tags: ["來源/CINAHL"] })], [], CFG);
	let meta = { name: "跌倒預防", path: "碩論/跌倒預防", collectionKey: "library/collections/C1", uri: "zotero://select/library/collections/C1", layout: "plain",
		generatedAt: "2026-11-20T08:00:00.000Z", overlap, chaseLink: "Zotero/Reviews/跌倒預防 引文追蹤" };
	let note = sv.buildValidationNote(null, runs, meta);
	assert.match(note, /^---\ntitle: "跌倒預防：檢索驗證"\ntype: "search-validation"\nzotero_collection: "library\/collections\/C1"\ncollection_path: "碩論\/跌倒預防"\n/);
	assert.match(note, /^benchmark_found: 7$/m);
	assert.match(note, /^benchmark_total: 9$/m);
	assert.match(note, /^benchmark_unverifiable: 1$/m);
	assert.match(note, /^benchmark_date: "2026-11-20"$/m);
	assert.ok(!/prisma_/.test(note));
	assert.match(note, /> \[!info\] 由 ZotMax 依你的選擇產生；重新產生只會覆寫這個區塊。/);
	assert.match(note, /> \[!zm-ref\]- 歷次紀錄（10 次）/);
	assert.match(note, /> \[!zm-ref\]- 資料庫重疊（原始數字）/);
	assert.match(note, /引文追蹤輪次：\[\[Zotero\/Reviews\/跌倒預防 引文追蹤\]\]/);
	assert.ok(note.endsWith("%% zotero-bridge:end %%\n\n## ✍️ 我的筆記\n\n"));
	clean(note);
	let stored = sv.decodeRuns(note);
	assert.equal(stored.length, 10);
	assert.ok(stored[0].benchmark && stored[0].missed, "the newest keeps its papers");
	assert.ok(stored.slice(1).every(r => !r.benchmark && !r.missed && r.translation === undefined), "older runs keep only the numbers");
	assert.deepEqual(Object.keys(stored[1]).sort(), ["at", "count", "date", "found", "id", "query", "source", "total", "unverifiable"]);

	// Regenerating keeps the user's notes and the frontmatter they added
	let mine = note.replace("## ✍️ 我的筆記\n\n", "## ✍️ 我的筆記\n\n跟老師討論漏掉的兩篇\n").replace("type: \"search-validation\"\n", "type: \"search-validation\"\nmy_key: 1\n");
	let again = sv.buildValidationNote(mine, [sampleRun({ id: "new", found: 8 }), ...stored], Object.assign({}, meta, { layout: "board", chaseLink: "" }));
	assert.match(again, /跟老師討論漏掉的兩篇/);
	assert.match(again, /^my_key: 1$/m);
	assert.match(again, /^benchmark_found: 8$/m);
	assert.match(again, /> \[!zm-meta\]- 🔎 檢索驗證 · 跌倒預防 · 2026-11-20/);
	assert.ok(!again.includes("引文追蹤輪次："));
	assert.equal(sv.decodeRuns(again).length, 10);
	assert.equal(again.match(/zotero-bridge:start/g).length, 1);
	clean(again);
});
