// The English edition (content/en/, made by scripts/english.mjs): what it says is English, every file loads, and what
// it writes it can read back — its own notes, and the Chinese ones of a profile that changed its language.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { builtRoot } = require("./edition.cjs");
const { sampleItem } = require("./fixtures.cjs");

const ROOT = path.join(__dirname, "..");
const HAN = /[\u3400-\u9fff]/;

async function en(name) {
	return require(path.join(await builtRoot(), "content/en", name));
}

test("every text of the add-on has its English", async () => {
	let { englishEdition } = await import("../scripts/english.mjs");
	assert.deepEqual(englishEdition().missing, []);
});

test("the two editions have the same files, and every English script loads", async () => {
	let root = await builtRoot();
	let files = dir => fs.readdirSync(path.join(root, dir)).filter(f => /\.(js|xhtml)$/.test(f)).sort();
	let zh = files("content").filter(f => f !== "languages.js");
	assert.deepEqual(files("content/en").filter(f => f !== "prefs.js"), zh);
	let vm = require("node:vm");
	for (let f of files("content/en").filter(f => f.endsWith(".js"))) {
		new vm.Script(fs.readFileSync(path.join(root, "content/en", f), "utf8"), { filename: f });
	}
});

test("languages.js holds the same English words as the edition writes", () => {
	let L = require("../content/languages.js");
	let read = f => JSON.parse(fs.readFileSync(path.join(ROOT, "locale/en-US/catalog", f), "utf8"));
	let texts = Object.assign({}, read("_shared.json"), ...["search-log.js", "status.js", "screening.js"].map(f => read(`${f}.json`)));
	let compared = 0;
	for (let [zh, english] of [...L.VALUES, ...L.TAG_WORDS]) {
		if (!(zh in texts)) continue;
		assert.equal(texts[zh], english, zh);
		compared++;
	}
	assert.ok(compared > 20, `${compared} words compared`);
});

test("the texts of the windows and the settings are English; only names of Taiwan's databases and examples of Chinese papers stay", async () => {
	let root = await builtRoot();
	let { pageStrings } = await import("../scripts/english.mjs");
	let left = [];
	for (let f of fs.readdirSync(path.join(root, "content/en")).filter(f => f.endsWith(".xhtml"))) {
		for (let s of pageStrings(fs.readFileSync(path.join(root, "content/en", f), "utf8"))) {
			if (HAN.test(s.text)) left.push(`${f}:${s.line} ${s.text}`);
		}
	}
	assert.deepEqual(left.filter(l => !/華藝|臺灣博碩士論文|國圖|[Cc]hinese|陳美玲/.test(l)), []);
});

test("the review note's warnings are read back", async () => {
	let screening = await en("screening.js");
	let A = await en("advisor.js");
	let shown = screening.issuesMarkdown([
		{ level: "warn", message: "Included at full text but not appraised", records: [{ title: "A" }, { title: "B" }] },
		{ level: "info", message: "No source recorded", records: [{ title: "C" }] },
	]);
	assert.ok(!HAN.test(shown), shown);
	let title = Object.assign({}, ...["_shared", "screening.js"].map(f => JSON.parse(fs.readFileSync(path.join(ROOT, "locale/en-US/catalog", `${f}.json`), "utf8"))))["## 一致性檢查"];
	let note = ["%% zotero-bridge:start — x %%", title, "", shown, "", "## Next", "%% zotero-bridge:end %%"].join("\n");
	assert.deepEqual(A.prismaWarnings(note), [{ message: "Included at full text but not appraised", count: 2 }]);
});

test("the decision log: written and read back; an entry is added once", async () => {
	let A = await en("advisor.js");
	let entry = { date: "2026-10-03", decision: "Only studies from 2015 on", reason: "The guideline changed", by: "Advisor", category: "Years", source: null, qhash: "1a2b3c4d" };
	let text = A.appendDecision(null, [entry], { now: "2026-10-04T00:00:00Z" });
	assert.ok(!HAN.test(text), text);
	assert.deepEqual(A.parseDecisions(text), [entry]);
	let again = A.appendDecision(text, [Object.assign({}, entry, { decision: "Second", qhash: "aaaaaaaa" }), entry], { now: "2026-10-05T00:00:00Z" });
	assert.deepEqual(A.parseDecisions(again).map(e => e.decision), ["Only studies from 2015 on", "Second"]);
});

const DRAFT = ["Wang et al. (2020) showed that exercise lowers falls.", "Lee (2021) reported fewer falls after education.", "Chen (2019) found no change in fear of falling."].join("\n\n");

test("the draft check: findings in English, a tick to ignore survives the next run", async () => {
	let dc = await en("draft-check.js");
	let result = dc.checkDraft(DRAFT, { runLength: 3 });
	assert.ok(result.findings.length, "three paragraphs with one paper each");
	let meta = { draftName: "Chapter 2", draftLink: "Zotero/40 Writing/Chapter 2", checkedAt: new Date(2026, 11, 2, 9, 5), reviewTitle: "" };
	let note = dc.healthNote(null, result, meta);
	assert.ok(!HAN.test(note), note);
	let id = result.findings[0].id;
	let ticked = note.replace(new RegExp(`- \\[ \\](.*%%dc:${id}%%)`), "- [x]$1");
	assert.notEqual(ticked, note);
	assert.deepEqual([...dc.parseIgnored(ticked)], [id]);
	assert.match(dc.healthNote(ticked, dc.checkDraft(DRAFT, { runLength: 3 }), meta), /^findings_ignored: 1$/m);
	// A note checked in Chinese before the change: its ticks count too
	let zh = require("../content/draft-check.js");
	let old = zh.healthNote(null, zh.checkDraft(DRAFT, { runLength: 3 }), meta).replace(/- \[ \](.*%%dc:)/, "- [x]$1");
	assert.equal(dc.parseIgnored(old).size, 1);
});

test("papers and drafts in Chinese: their headings and words are still recognised", async () => {
	let full = await en("fulltext-md.js");
	for (let section of full.SECTIONS) {
		for (let name of section.zh) assert.equal(full.headingId(name), section.id, name);
	}
	let zh = require("../content/fulltext-md.js");
	assert.deepEqual(full.SECTIONS, zh.SECTIONS);
});

test("the search bot's list: a ticked line is imported, its score and day are read", async () => {
	let bot = await en("topic-bot.js");
	let chase = await en("citation-chase.js");
	let c = { doi: "10.5555/a", pmid: "11", title: "Exercise | falls", year: "2026", journal: "J Adv Nurs", sources: new Set(["pubmed"]),
		rank: { score: 87, level: "High", stars: "⭐⭐⭐", reasons: ["P, I, O", "RCT"] }, listedAt: "2026-10-03T00:00:00Z" };
	let line = bot.botLine(c, true);
	assert.ok(!HAN.test(line), line);
	let note = `%% zotero-bridge:start %%\n${line}\n%% zotero-bridge:end %%`;
	assert.deepEqual(bot.parseListed(note).map(l => [l.key, l.checked, l.score, l.listedAt]), [["doi:10.5555/a", true, 87, "2026-10-03"]]);
	assert.deepEqual(chase.parseChecked(note).map(x => [x.key, x.title]), [["doi:10.5555/a", "Exercise | falls"]]);
	let zhLine = require("../content/topic-bot.js").botLine(c, true);
	assert.deepEqual(bot.parseListed(note.replace(line, zhLine)).map(l => [l.key, l.checked, l.score, l.listedAt]), [["doi:10.5555/a", true, 87, "2026-10-03"]]);
});

test("the appraisal form: the note round trip, and a form filled in in Chinese", async () => {
	let tools = await en("appraisal-tools.js");
	let form = await en("appraisal-form.js");
	let r = tools.normalizeRecord({ tool: "casp-rct", answers: { 1: { answer: "Yes", note: "Clear PICO", source: "human" }, 3: { answer: "No", note: "25% lost", source: "human" } },
		overall: "Include", overallNote: "Credible", verified: true, verifiedAt: "2026-10-08" });
	assert.equal(r.overall, "Include");
	assert.equal(r.answers[1].answer, "Yes");
	let html = form.noteHTML(r, { title: "Falls" });
	assert.ok(!HAN.test(html), html);
	assert.deepEqual(form.readNoteHTML(html), r);
	let zhTools = require("../content/appraisal-tools.js");
	let zhForm = require("../content/appraisal-form.js");
	let zh = zhForm.noteHTML(zhTools.normalizeRecord({ tool: "casp-rct", answers: { 1: { answer: "是", note: "明確", source: "human" }, 3: { answer: "否", note: "", source: "human" } },
		overall: "納入", verified: true, verifiedAt: "2026-10-08" }), { title: "Falls" });
	let read = form.readNoteHTML(zh);
	assert.deepEqual([read.answers[1].answer, read.answers[3].answer, read.overall, read.verified], ["Yes", "No", "Include", true]);
	let ai = "## Critical appraisal\n- Appraisal tool: JBI Checklist for Randomized Controlled Trials\n1. Was true randomization used: Yes — computer\n2. Was allocation concealed: Unclear — not stated\n- Overall appraisal: Include — good quality\n\n## Level of evidence\nLevel 2";
	let p = form.prefill(ai, null);
	assert.deepEqual([p.tool, p.answers[1] && p.answers[1].answer, p.answers[2] && p.answers[2].answer, p.overall], ["jbi-rct", "Yes", "Unclear", "Include"]);
});

test("a gap card: the user's part is read by its English headings", async () => {
	let G = await en("gap-cards.js");
	let core = await en("core.js");
	let gap = { id: "pair:exercise×falls", kind: "pair", topic: "Thesis/Falls", i: { key: "exercise", name: "Exercise" }, o: { key: "falls", name: "Falls" }, label: "Exercise × Falls" };
	let facts = { topic: { path: "Thesis/Falls", name: "Falls", link: "Zotero/Topics/Falls" }, nearby: G.nearby([], gap), pubmed: { count: 12, date: "2026-12-02", query: "q" }, skipped: [] };
	let card = G.buildCard(null, gap, facts, { now: new Date("2026-12-02T10:00:00") });
	assert.ok(!HAN.test(card), card);
	assert.ok(core.splitFrontmatter(card).frontmatter);
	let filled = card.replace(/^- \[ \]/m, "- [x]");
	assert.equal(G.userAnswers(filled).confirmed, true);
	assert.equal(Object.keys(G.userAnswers(filled).sections).length, 5);
});

test("a literature note's properties keep their names in both languages", async () => {
	let zh = require("../content/core.js");
	let E = await en("core.js");
	let full = { title: "Exercise and falls", creators: [{ lastName: "Chen", firstName: "Mei", creatorType: "author" }], year: "2024", libraryPath: "library", key: "K1", collections: [], itemType: "journalArticle", doi: "10.1/x" };
	let fm = core => core.buildFrontmatter(core.managedFrontmatter(full, {}), null);
	assert.ok(!HAN.test(fm(E)), fm(E));
	assert.deepEqual(Object.keys(E.managedFrontmatter(full, {})), Object.keys(zh.managedFrontmatter(full, {})), "the property names don't change with the language");
});

const AI_NOTE = `## One-sentence summary
Nurse-led education lowered falls by 30%.

## Design and methods
- Study design: randomized controlled trial

## Main results
- Falls fell by 30%
- Fear of falling did not change

## Critical appraisal
- Appraisal tool: JBI Checklist for Randomized Controlled Trials
1. True randomization: Yes — computer
- Overall appraisal: Include — good quality

## Quotable sentences
> "Falls decreased by 30%" (p. 5)
`;

test("the literature note: English from the AI note to the key points; a Chinese note keeps the user's text", async () => {
	let E = await en("core.js");
	let zh = require("../content/core.js");
	let item = sampleItem({ collections: ["Thesis"] });
	let opts = { aiMarkdown: AI_NOTE, aiModel: "m", aiGeneratedAt: "2026-10-01T00:00:00Z", study: { study_design: "RCT", sample_size: 120, evidence_level: "2", appraisal_overall: "Include" } };
	let k = E.keyPoints(item, opts);
	assert.equal(k.sentence, "Nurse-led education lowered falls by 30%.");
	assert.deepEqual(k.findings, ["Falls fell by 30%", "Fear of falling did not change"]);
	let note = E.buildObsidianNote(null, item, opts);
	assert.ok(!HAN.test(note), (HAN.exec(note) || {}).input);
	let old = zh.buildObsidianNote(null, item, { study: { study_design: "RCT" } }) + "\n我自己的筆記 my own words\n";
	let turned = E.buildObsidianNote(old, item, opts);
	assert.ok(turned.includes("我自己的筆記 my own words"));
	assert.equal(turned.split("zotero-bridge:start").length, 2, "one ZotMax block");
	assert.ok(turned.includes("Nurse-led education lowered falls by 30%."));
});

test("a profile used in both languages: its Chinese statuses and tags are read in English", async () => {
	let L = require(path.join(await builtRoot(), "content/languages.js"));
	L.init({ language: "en-US", chosen: true, switched: true });
	assert.deepEqual(["待讀", "已讀", "納入", "Read", "my own"].map(L.own), ["To read", "Read", "Include", "Read", "my own"]);
	assert.equal(L.ownTag("篩選/標題摘要/納入"), "Screening/Title and abstract/Include");
	assert.equal(L.ownTag("狀態/已讀 ✅", "Status/"), "Status/Read ✅");
	assert.equal(L.ownTag("我的標籤"), "我的標籤");
	L.init({ language: "en-US", chosen: true, switched: false });
	assert.equal(L.own("待讀"), "待讀");
});
