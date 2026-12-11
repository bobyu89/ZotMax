// 缺口論證卡 (content/gap-cards.js), the pure parts: which gaps can be argued, the card's file name, the studies
// around a gap, the PubMed query from the 概念卡片 aliases and MeSH, the facts region (the count as a fact, never a
// verdict), the user's part (never rewritten, never ticked by ZotMax), the status, the thin-reason follow-up with
// Burchett's questions, and the lines on the topic page.
const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../content/core.js");
const d = require("../content/dashboard.js");
const T = require("../content/topics.js");
const G = require("../content/gap-cards.js");

const NOW = new Date("2026-12-02T10:00:00");
const BANNED = ["確定是缺口", "真正的缺口", "值得做", "沒有人研究過", "你不懂", "不懂", "錯誤", "答錯", "做錯", "不及格", "不合格", "分數"];
let nextKey = 1;

function note(title, { design, level, i, o, dir, year = "2024", collections = ["碩論/跌倒"], size, status = "待讀", ai = true } = {}) {
	let full = { title, creators: [{ lastName: "Chen", firstName: "Mei", creatorType: "author" }], year, libraryPath: "library", key: `K${nextKey++}`,
		collections, itemType: "journalArticle", dateAdded: "2026-09-01T00:00:00Z", fullTextStatus: "ok", doi: "10.1/x" };
	let opts = ai ? { study: { study_design: design, evidence_level: level, intervention: i, outcomes: o, effect_direction: dir, sample_size: size }, aiModel: "m", aiGeneratedAt: "2026-10-01T00:00:00Z" } : {};
	let fm = Object.assign(core.managedFrontmatter(full, opts), status ? { status } : {});
	return d.noteRecord(core.splitFrontmatter(core.buildFrontmatter(fm, null)).frontmatter, `Zotero/${title}`);
}

function falls() {
	return [
		note("A", { design: "RCT", level: "2", i: "運動訓練", o: "跌倒發生率", dir: "有效", year: "2023", size: 120 }),
		note("B", { design: "RCT", level: "2", i: "運動訓練、衛教", o: "跌倒發生率、跌倒自我效能", dir: "有效", year: "2021", size: 80 }),
		note("C", { design: "RCT", level: "2", i: "衛教", o: "跌倒自我效能", dir: "無差異", year: "2019", size: 40 }),
		note("D", { design: "RCT", level: "1", i: "多因子介入", o: "跌倒發生率", dir: "有效", year: "2024", size: 30 }),
		note("E", { design: "cohort", level: "3", i: "環境改造", o: "跌倒發生率", year: "2016", size: 300 }),
	];
}

function fallsTopic() {
	let topic = T.groupTopics(falls())[0];
	topic.link = "Zotero/主題/碩論／跌倒";
	return { topic, stats: T.topicStats(topic, { now: NOW }) };
}

const PAIR = { id: "pair:運動×跌倒率", kind: "pair", topic: "碩論/跌倒", i: { key: "運動", name: "運動" }, o: { key: "跌倒率", name: "跌倒率" }, label: "運動 × 跌倒率" };
const ALIASES = (() => {
	let map = new Map();
	let g = { key: "運動", name: "運動", names: ["運動", "exercise", "physical activity"] };
	for (let n of g.names) map.set(n.toLowerCase(), g);
	return map;
})();
const QUERY = "(\"Exercise\"[Mesh] OR exercise[tiab] OR \"physical activity\"[tiab]) AND (\"Accidental Falls\"[Mesh] OR falls[tiab])";

function noBanned(text, where) {
	for (let w of BANNED) assert.ok(!text.includes(w), `${where}: 「${w}」`);
}

function facts(extra = {}) {
	return Object.assign({ topic: { path: "碩論/跌倒", name: "跌倒", link: "Zotero/主題/碩論／跌倒" }, nearby: G.nearby([], PAIR), pubmed: { count: 12, date: "2026-12-02", query: QUERY }, skipped: [] }, extra);
}

test("arguableGaps: empty 介入 × 結果 cells (the topic page's three first) and 有 RCT 但沒有系統性回顧 — nothing else", () => {
	let { topic, stats } = fallsTopic();
	let gaps = G.arguableGaps(stats, topic);
	assert.deepEqual(gaps.map(g => [g.id, g.kind, g.label]), [
		["rct-no-sr", "rct-no-sr", "有 RCT 但沒有系統性回顧"],
		["pair:多因子介入×跌倒自我效能", "pair", "多因子介入 × 跌倒自我效能"],
		["pair:環境改造×跌倒自我效能", "pair", "環境改造 × 跌倒自我效能"],
	]);
	assert.ok(gaps.every(g => g.topic === "碩論/跌倒"));
	assert.deepEqual(gaps[1].i, { key: "多因子介入", name: "多因子介入" });
	assert.ok(gaps.slice(1).every(g => stats.map.cell(g.i.key, g.o.key).length === 0), "empty cells only");
	// The topic page's step 「還沒有研究的組合」 is the first of them
	let step = stats.steps.find(s => /還沒有研究的組合/.test(s.text));
	assert.ok(step.text.includes(gaps[1].label));
	assert.deepEqual(G.arguableGaps(stats, topic, { maxPairs: 1 }).map(g => g.id), ["rct-no-sr", "pair:多因子介入×跌倒自我效能"]);
	// One note with I and O: no pairs; a review makes rct-no-sr go away
	let one = T.groupTopics([note("X", { design: "RCT", i: "按摩", o: "疼痛" }), note("Y", { design: "RCT", i: "按摩" })])[0];
	assert.deepEqual(G.arguableGaps(T.topicStats(one, { now: NOW }), one), []);
	let reviewed = T.groupTopics([...falls(), note("SR", { design: "systematic review", i: "運動訓練", o: "跌倒發生率" })])[0];
	assert.ok(!G.arguableGaps(T.topicStats(reviewed, { now: NOW }), reviewed).some(g => g.kind === "rct-no-sr"));
	// Split results, an old newest paper, small samples, no RCT: steps on the page, never a card
	let mixed = T.groupTopics([
		note("M1", { design: "cohort", level: "3", i: "按摩", o: "疼痛", dir: "有效", year: "2012", size: 20 }),
		note("M2", { design: "cohort", level: "3", i: "按摩", o: "疼痛", dir: "無差異", year: "2014", size: 30 }),
		note("M3", { design: "cohort", level: "3", i: "按摩", o: "疼痛", year: "2010", size: 10 }),
	])[0];
	let ms = T.topicStats(mixed, { now: NOW });
	assert.deepEqual(ms.steps.filter(s => s.gap).map(s => s.short), ["還沒有 RCT 或系統性回顧", "結論分歧，值得比較", "最新一篇是 2014 年", "樣本數中位數 20 人"]);
	assert.deepEqual(G.arguableGaps(ms, mixed), []);
});

test("gapId and cardFileName: stable ids and names; the parent collection when the name is taken", () => {
	assert.equal(G.gapId(PAIR), "pair:運動×跌倒率");
	assert.equal(G.gapId({ kind: "rct-no-sr" }), "rct-no-sr");
	assert.equal(G.cardFileName("碩論/跌倒", PAIR), "跌倒 — 運動 × 跌倒率");
	assert.equal(G.cardFileName("碩論/跌倒", PAIR, { withParent: true }), "跌倒（碩論）— 運動 × 跌倒率");
	assert.equal(G.cardFileName("碩論/跌倒", { kind: "rct-no-sr" }), "跌倒 — 有 RCT 沒有 SR");
	assert.equal(G.cardFileName("A/b: c?", { kind: "pair", i: { name: "x/y" }, o: { name: "z" } }), "b c — x y × z");
});

test("nearby: the intervention with other outcomes, the outcome with other interventions, the pair itself, newest first", () => {
	let { stats } = fallsTopic();
	let gap = G.arguableGaps(stats, { path: "碩論/跌倒" })[1];
	let n = G.nearby(falls(), gap);
	assert.deepEqual(n.withI.map(r => r.title), ["D"]);
	assert.deepEqual(n.withO.map(r => r.title), ["B", "C"]);
	assert.deepEqual([n.both.length, n.newest.i, n.newest.o], [0, 2024, 2021]);
	let rct = G.nearby(falls(), { kind: "rct-no-sr" });
	assert.deepEqual(rct.rcts.map(r => r.title), ["D", "A", "B", "C"]);
	assert.equal(rct.newest.rct, 2024);
	// Aliases merge the words as the gap map does
	let aliases = new Map([["多因子介入", { key: "衛教", name: "衛教" }]]);
	assert.deepEqual(G.nearby(falls(), { kind: "pair", i: { key: "衛教" }, o: { key: "跌倒發生率" } }, aliases).both.map(r => r.title), ["D", "B"]);
});

test("englishTerms and gapQuery: alias groups and English inside a name; MeSH and the words OR'd per element through vocab.pubmedQuery", () => {
	assert.deepEqual(G.englishTerms("運動", ALIASES), { terms: ["exercise", "physical activity"], via: ["同義詞"] });
	assert.deepEqual(G.englishTerms("運動訓練", ALIASES).terms, ["exercise", "physical activity"], "a Han name contained in the other");
	assert.deepEqual(G.englishTerms("運", ALIASES).terms, [], "one character is not enough");
	assert.deepEqual(G.englishTerms("跌倒 falls 預防", ALIASES), { terms: ["falls"], via: ["名稱"] });
	assert.deepEqual(G.englishTerms("Exercise", [{ names: ["運動", "exercise", "Physical Activity"] }]).terms, ["exercise", "Physical Activity"], "groups as a list too");
	assert.deepEqual(G.englishTerms("衛教", ALIASES), { terms: [], via: [] });
	let q = G.gapQuery({ name: "運動", terms: ["exercise", "physical activity"], mesh: [{ heading: "Exercise", ui: "D015444", uid: "68015444" }] },
		{ name: "跌倒率", terms: ["falls"], mesh: [{ heading: "Accidental Falls" }] });
	assert.deepEqual(q, { query: QUERY, skipped: [] });
	let skipped = G.gapQuery({ name: "運動", terms: ["exercise"] }, { name: "跌倒率", terms: [] });
	assert.deepEqual(skipped, { query: "(exercise[tiab])", skipped: ["跌倒率"] });
	assert.equal(G.skippedLine("跌倒率"), "「跌倒率」沒有英文詞，檢索式沒有放這個要素：到 設定 → 概念卡片 → 同義詞合併 加一行，例如「運動 = exercise」。");
	assert.deepEqual(G.gapQuery({ name: "運動", terms: ["exercise"] }, null), { query: "(exercise[tiab])", skipped: [] }, "rct-no-sr: the intervention alone");
});

test("factsSection: the derived-from-AI-words caveat, nearby studies, the PubMed count as a fact — n > 0, 0 and not queried", () => {
	let md = G.factsSection(PAIR, facts());
	assert.ok(md.startsWith(G.DERIVED_NOTE + "\n\n## 事實\n- 主題：[[Zotero/主題/碩論／跌倒|跌倒]]\n"));
	assert.match(G.DERIVED_NOTE, /不是系統性檢索的結果/);
	assert.ok(md.includes("- 研究「運動」的文獻（其他結果指標）：0 篇\n- 研究「跌倒率」的文獻（其他介入）：0 篇\n- PubMed「介入 AND 結果」：12 筆（2026-12-02 查詢）\n\n> [!caution] 可能不是缺口，先看這 12 筆\n> [在 PubMed 開啟這 12 筆](https://pubmed.ncbi.nlm.nih.gov/?term="));
	assert.equal((md.match(/可能不是缺口，先看這 12 筆/g) || []).length, 1);
	assert.match(md, /\n- 也查一下：\[Cochrane Library\]\(https:\/\/www\.cochranelibrary\.com\/search\?[^)]+\)、\[PROSPERO\]\(https:\/\/www\.crd\.york\.ac\.uk\/prospero\/\)（PROSPERO 請貼上檢索式）\n/);
	assert.ok(md.includes("檢索式（可以複製；介入和結果各自用 MeSH 和概念卡片的同義詞組成 OR）：\n```text\n" + QUERY + "\n```"));
	assert.ok(md.endsWith("看過這些結果之後，在下面「你的回答」勾「已確認不是漏找」；ZotMax 不會替你勾，一個筆數證明不了什麼。"));
	assert.doesNotMatch(md, /- \[[ xX]\]/, "no checkbox in the region");
	let zero = G.factsSection(PAIR, facts({ pubmed: { count: 0, date: "2026-12-02", query: QUERY } }));
	assert.ok(zero.includes("- PubMed「介入 AND 結果」：0 筆（2026-12-02 查詢）\n- 0 筆。0 筆不代表沒有研究：試試同義詞或 MeSH 的 Entry Terms，再查一次。\n- 也查一下："));
	assert.doesNotMatch(zero, /可能不是缺口/);
	let none = G.factsSection(PAIR, facts({ pubmed: { count: "", date: "", query: QUERY }, skipped: ["跌倒率"] }));
	assert.ok(none.includes("- 還沒查 PubMed 筆數：複製下面的檢索式自己查，或在 設定 → 缺口論證卡 打開「查 PubMed 筆數」後重新建立。"));
	assert.doesNotMatch(none, /PubMed「介入 AND 結果」|可能不是缺口/);
	assert.ok(none.includes(G.skippedLine("跌倒率")));
	for (let x of [md, zero, none]) assert.ok(x.includes(G.DERIVED_NOTE));
	// Studies nearby: ≤ 5 links, then 等 n 篇; a study of the pair itself first
	let many = Array.from({ length: 7 }, (_, k) => note(`P${k}`, { i: "運動", o: "平衡", year: String(2010 + k) }));
	let n = G.nearby([...many, note("Both", { i: "運動", o: "跌倒率", year: "2025" })], PAIR);
	let near = G.factsSection(PAIR, facts({ nearby: n }));
	assert.match(near, /## 事實\n- 現在文獻庫裡已經有 1 篇研究這個組合：\[\[Zotero\/Both\|Both\]\]。\n- 主題：/);
	assert.match(near, /- 研究「運動」的文獻（其他結果指標）：7 篇，最新 2016 年：\[\[Zotero\/P6\|P6\]\]、\[\[Zotero\/P5\|P5\]\]、\[\[Zotero\/P4\|P4\]\]、\[\[Zotero\/P3\|P3\]\]、\[\[Zotero\/P2\|P2\]\] 等 7 篇\n/);
	noBanned(md + zero + none + near, "factsSection");
});

test("factsSection (有 RCT 但沒有系統性回顧): the RCTs, Cochrane, PubMed 系統性回顧 and PROSPERO — no count", () => {
	let gap = { id: "rct-no-sr", kind: "rct-no-sr", topic: "碩論/跌倒", i: null, o: null, label: G.RCT_LABEL };
	let md = G.factsSection(gap, { topic: { path: "碩論/跌倒", name: "跌倒", link: "Z/跌倒" }, nearby: G.nearby(falls(), gap), pubmed: { count: "", date: "", query: "(exercise[tiab])" } });
	assert.ok(md.startsWith(G.DERIVED_NOTE_DESIGN));
	assert.match(md, /- 這個主題有 4 篇 RCT（最新 2024 年）：\[\[Zotero\/D\|D\]\]、\[\[Zotero\/A\|A\]\]/);
	assert.match(md, /- 先查 Cochrane Library、PROSPERO 和 PubMed 系統性回顧有沒有人做過或正在做；有的話，想一想你的回顧和它有什麼不同。/);
	assert.match(md, /\[Cochrane Library\]\(https:\/\/www\.cochranelibrary\.com\/search\?[^)]*searchText=%28exercise%29\)、\[PubMed 系統性回顧\]\(https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\?term=[^)]*systematic%5Bsb%5D\)、\[PROSPERO\]\(https:\/\/www\.crd\.york\.ac\.uk\/prospero\/\)/);
	assert.doesNotMatch(md, /PubMed「介入 AND 結果」|可能不是缺口|還沒查 PubMed 筆數/);
	noBanned(md, "rct-no-sr");
});

test("buildCard: a new card is unticked; a refresh rewrites only the region and the managed keys, keeps every other byte and the user's tick", () => {
	let fresh = G.buildCard(null, PAIR, facts(), { now: NOW });
	assert.match(fresh, /^---\ntype: "gap-card"\nzotero_collection: "碩論\/跌倒"\ngap_id: "pair:運動×跌倒率"\ngap_kind: "pair"\nintervention: "運動"\noutcome: "跌倒率"\npubmed_count: 12\npubmed_date: "2026-12-02"\npubmed_query: ".+"\ngap_status: "maybe-not"\ncreated: "[^"]+"\nupdated: "[^"]+"\n---\n\n# 缺口論證：運動 × 跌倒率\n\n%% zotero-bridge:start[^\n]*%%\n\n> \[!warning\]/);
	assert.ok(fresh.includes("\n%% zotero-bridge:end %%\n\n## ✍️ 你的回答（ZotMax 不會改這裡）\n\n- [ ] 已確認不是漏找（看過上面的筆數和連結之後，由你自己勾）\n\n### 缺口類型\n<!-- "));
	assert.equal(fresh.slice(fresh.indexOf("## ✍️ 你的回答")), G.userTemplate());
	for (let h of ["缺口類型", "為什麼重要", "誰在乎", "要挑戰哪個假設", "補上之後會改變什麼"]) assert.ok(fresh.includes(`\n### ${h}\n<!-- `), h);
	assert.doesNotMatch(fresh, /- \[x\] 已確認不是漏找/i, "ZotMax never ticks it");
	assert.equal(G.cardStatus(fresh, { pubmed_count: "12" }), "maybe-not");
	let notCounted = G.buildCard(null, PAIR, facts({ pubmed: { count: "", date: "", query: QUERY } }), { now: NOW });
	assert.match(notCounted, /\npubmed_count: ""\npubmed_date: ""\n/);
	assert.match(notCounted, /\ngap_status: "unchecked"\n/);

	// The user ticks, answers, adds a line above the region and a key of their own
	let edited = fresh.replace("- [ ] 已確認不是漏找", "- [x] 已確認不是漏找")
		.replace("updated: ", "my_key: \"留著\"\nupdated: ")
		.replace("# 缺口論證：運動 × 跌倒率\n", "# 缺口論證：運動 × 跌倒率\n\n我自己的前言。\n")
		.replace("<!-- 對病人、臨床照護或政策會有什麼影響？ -->", "<!-- 對病人、臨床照護或政策會有什麼影響？ -->\n長照機構的跌倒率高，運動介入若有效可以減少住院與照護負擔，護理人員也能直接執行。")
		.replace("<!-- 證據矛盾、知識、實務、方法、族群、理論缺口：選一個或幾個，寫一句為什麼（Miles, 2017） -->", "$&\n實務缺口") + "\n我的結語。\n";
	let near = G.nearby([note("Both", { i: "運動", o: "跌倒率" })], PAIR);
	let again = G.buildCard(edited, PAIR, facts({ nearby: near, pubmed: undefined }), { now: new Date("2026-12-05T10:00:00") });
	let outside = t => {
		let body = core.splitFrontmatter(t).body;
		return body.slice(0, body.indexOf("%% zotero-bridge:start")) + body.slice(body.indexOf("%% zotero-bridge:end %%"));
	};
	assert.equal(outside(again), outside(edited), "every byte outside the region");
	assert.ok(again.includes("- [x] 已確認不是漏找"));
	assert.match(again, /\nmy_key: "留著"\n/);
	assert.match(again, /\ngap_status: "argued"\n/);
	assert.match(again, /\nupdated: "2026-12-05T/);
	assert.match(again, /\npubmed_count: 12\n/, "the stored count stays");
	assert.match(again, /現在文獻庫裡已經有 1 篇研究這個組合/);
	assert.ok(again.includes("可能不是缺口，先看這 12 筆"), "the fact stays, the status is the user's");
	// Nothing changed: the text stays the same (updated too)
	assert.equal(G.buildCard(again, PAIR, facts({ nearby: near, pubmed: undefined }), { now: new Date("2026-12-09T10:00:00") }), again);
	// Recount: the PubMed keys and the region
	let recount = G.buildCard(again, PAIR, facts({ nearby: near, pubmed: { count: 0, date: "2026-12-06", query: "(x[tiab])" } }), { now: NOW });
	assert.match(recount, /\npubmed_count: 0\npubmed_date: "2026-12-06"\npubmed_query: "\(x\[tiab\]\)"\n/);
	assert.ok(recount.includes("- 0 筆。0 筆不代表沒有研究"));
	assert.equal(outside(recount), outside(edited));
	// Markers removed by the user: a fresh region after the title, the answers kept
	let noMarkers = edited.replace(/%% zotero-bridge:start[^\n]*%%\n/, "").replace("%% zotero-bridge:end %%\n", "");
	let rebuilt = G.buildCard(noMarkers, PAIR, facts(), { now: NOW });
	assert.equal(rebuilt.split("%% zotero-bridge:start").length, 2);
	assert.ok(rebuilt.includes("- [x] 已確認不是漏找") && rebuilt.includes("我的結語。"));
	// A collection with no notes now: the facts kept under the warning, the answers untouched
	let stale = G.buildCard(again, PAIR, { stale: true }, { now: NOW });
	assert.match(stale, /%%\n\n> \[!warning\] Zotero 分類「碩論\/跌倒」目前沒有文獻筆記（2026-12-02 檢查）。\n\n> \[!warning\] 這個缺口是從/);
	assert.equal(outside(stale), outside(edited));
	assert.equal(G.buildCard(stale, PAIR, { stale: true }, { now: NOW }).split("目前沒有文獻筆記").length, 2, "said once");
	// 1.1.0: the next day (and a week later) the stale card is the same text, its day and `updated` included
	assert.equal(G.buildCard(stale, PAIR, { stale: true }, { now: new Date("2026-12-03T11:00:00") }), stale, "next day: unchanged");
	assert.equal(G.buildCard(stale, PAIR, { stale: true }, { now: new Date("2026-12-09T08:00:00") }), stale, "a week later: unchanged");
	// …but a change outside the day still writes, with the new day and `updated`
	let ticked = stale.replace("- [x] 已確認不是漏找", "- [ ] 已確認不是漏找");
	let moved = G.buildCard(ticked, PAIR, { stale: true }, { now: new Date("2026-12-03T11:00:00") });
	assert.notEqual(moved, ticked);
	assert.match(moved, /目前沒有文獻筆記（2026-12-03 檢查）/);
	assert.ok(moved.includes(`\nupdated: "${new Date("2026-12-03T11:00:00").toISOString()}"\n`));
	noBanned(fresh + again + stale, "buildCard");
});

test("userAnswers and cardStatus: four states from the user's part; comments are not answers", () => {
	let fresh = G.buildCard(null, PAIR, facts({ pubmed: { count: "", date: "", query: QUERY } }), { now: NOW });
	let a = G.userAnswers(fresh);
	assert.deepEqual(a, { confirmed: false, sections: { type: "", why: "", who: "", assumption: "", change: "" }, filled: 0 });
	assert.equal(G.cardStatus(fresh, {}), "unchecked");
	assert.equal(G.cardStatus(fresh, { pubmed_count: "3" }), "maybe-not");
	assert.equal(G.cardStatus(fresh, { pubmed_count: "0" }), "unchecked");
	let ticked = fresh.replace("- [ ] 已確認不是漏找", "- [X] 已確認不是漏找");
	assert.equal(G.cardStatus(ticked, { pubmed_count: "3" }), "confirmed");
	let why = ticked.replace("<!-- 對病人、臨床照護或政策會有什麼影響？ -->", "$&\n病人跌倒後住院天數增加。");
	assert.equal(G.cardStatus(why, {}), "confirmed", "缺口類型 still empty");
	let argued = why.replace(/(### 缺口類型\n<!--[^\n]*-->)/, "$1\n實務缺口：臨床做法和研究不同。");
	assert.equal(G.cardStatus(argued, {}), "argued");
	assert.deepEqual(G.userAnswers(argued).sections.type, "實務缺口：臨床做法和研究不同。");
	assert.equal(G.userAnswers(argued).filled, 2);
	// A ticked box in the region (an old copy) does not count
	assert.equal(G.userAnswers(fresh.replace("%% zotero-bridge:end %%", "- [x] 已確認不是漏找\n%% zotero-bridge:end %%")).confirmed, false);
	assert.deepEqual(G.STATUS_LABELS, { unchecked: "還沒確認不是漏找", "maybe-not": "可能不是缺口（PubMed <n> 筆）", confirmed: "已確認不是漏找", argued: "已寫理由" });
	assert.equal(G.statusLabel("maybe-not", 12), "可能不是缺口（PubMed 12 筆）");
});

test("thinRationale and followUp: 「臺灣沒人做過」 alone asks the Taiwan question with Burchett's four; a real reason does not", () => {
	assert.equal(G.thinRationale({ type: "", why: "臺灣沒人做過。" }, PAIR), true);
	assert.equal(G.thinRationale({ type: "族群缺口", why: "國內目前尚無此類以長照住民為對象的研究。" }, PAIR), true, "the Taiwan phrase with little else");
	assert.equal(G.thinRationale({ type: "族群缺口", why: "國內目前尚無這方面的研究，所以我想做做看，這樣比較有意義吧。" }, PAIR), false, "more than the Taiwan phrase");
	assert.equal(G.thinRationale({ type: "", why: "運動和跌倒率的相關研究沒有，缺乏運動跌倒率的研究的相關研究。" }, PAIR), true, "only the gap restated");
	let reason = "臺灣護病比高於國外研究場域，夜班一位護理師要照顧十名以上病人，國外每週三次的監督式運動在病房裡做不到，需要改成家屬協助的版本。";
	assert.ok(reason.length >= 60);
	assert.equal(G.thinRationale({ type: "實務缺口", why: reason }, PAIR), false);
	assert.equal(G.thinRationale({ type: "實務缺口", why: reason }, { kind: "rct-no-sr" }), false);
	assert.equal(G.followUp(), "## ❓ 追問\n\n臺灣的什麼條件讓國外結果不能直接套用？\n\n"
		+ "1. 場域：研究的醫療場域、護病比、健保給付和臺灣的有什麼不同？\n"
		+ "2. 介入：這個介入在臺灣做得到嗎？人力、訓練、成本和病人的接受度呢？\n"
		+ "3. 結果：研究測的結果對臺灣的病人和臨床重要嗎？測量工具有中文版嗎？\n"
		+ "4. 證據：國外證據的確定性夠嗎？效果大小放到臺灣的基準風險還有意義嗎？\n\n"
		+ "（Burchett et al., 2011）這些只是問題，答案寫在你的回答裡。");
	assert.equal(G.BURCHETT.length, 4);
	// In the card: only once the user started answering, and the answer itself is never touched
	let fresh = G.buildCard(null, PAIR, facts(), { now: NOW });
	assert.doesNotMatch(G.buildCard(fresh, PAIR, facts({ pubmed: undefined }), { now: NOW }), /## ❓ 追問/, "nothing written yet: no follow-up");
	let thin = fresh.replace("<!-- 對病人、臨床照護或政策會有什麼影響？ -->", "$&\n臺灣沒人做過。");
	let asked = G.buildCard(thin, PAIR, facts({ pubmed: undefined }), { now: NOW });
	assert.ok(asked.indexOf("## ❓ 追問") > asked.indexOf("## 事實") && asked.indexOf("## ❓ 追問") < asked.indexOf("%% zotero-bridge:end"));
	assert.ok(asked.includes("\n臺灣沒人做過。\n"));
	let solid = fresh.replace("<!-- 對病人、臨床照護或政策會有什麼影響？ -->", `$&\n${reason}`).replace(/(### 缺口類型\n<!--[^\n]*-->)/, "$1\n實務缺口");
	assert.doesNotMatch(G.buildCard(solid, PAIR, facts({ pubmed: undefined }), { now: NOW }), /## ❓ 追問/);
	noBanned(G.followUp() + G.userTemplate(), "followUp");
});

test("gapLines: the topic page's 🧭 缺口論證卡 — a card's status or 還沒有卡片, other cards of the collection, where to make one", () => {
	let { topic, stats } = fallsTopic();
	let gaps = G.arguableGaps(stats, topic, { maxPairs: 3 });
	let index = new Map([
		["碩論/跌倒\u0000pair:多因子介入×跌倒自我效能", { link: "Zotero/Reviews/缺口論證/跌倒 — 多因子介入 × 跌倒自我效能", label: "已確認不是漏找", gapLabel: "多因子介入 × 跌倒自我效能" }],
		["碩論/跌倒\u0000pair:衛教×生活品質", { link: "Zotero/Reviews/缺口論證/跌倒 — 衛教 × 生活品質", label: "可能不是缺口（PubMed 4 筆）", gapLabel: "衛教 × 生活品質" }],
		["別的/主題\u0000rct-no-sr", { link: "x", label: "已寫理由", gapLabel: G.RCT_LABEL }],
	]);
	let classic = G.gapLines(gaps, index, { layout: "classic", collection: "碩論/跌倒" });
	assert.equal(classic, "**🧭 缺口論證卡**（只列可以論證的缺口：還沒有研究的「介入 × 結果」組合、有 RCT 卻沒有系統性回顧）\n"
		+ "- 有 RCT 但沒有系統性回顧：還沒有卡片\n"
		+ "- 多因子介入 × 跌倒自我效能：[[Zotero/Reviews/缺口論證/跌倒 — 多因子介入 × 跌倒自我效能|已確認不是漏找]]\n"
		+ "- 環境改造 × 跌倒自我效能：還沒有卡片\n"
		+ "- 衛教 × 生活品質：[[Zotero/Reviews/缺口論證/跌倒 — 衛教 × 生活品質|可能不是缺口（PubMed 4 筆）]]\n\n"
		+ "建立卡片：在 Zotero 分類「跌倒」上按右鍵 → ZotMax ▸ 缺口論證卡（目前分類）…");
	let board = G.gapLines(gaps, index, { layout: "board", collection: "碩論/跌倒" });
	assert.ok(board.startsWith("> [!zm-next|wide] 🧭 缺口論證卡（4）\n> 只列可以論證的缺口：還沒有研究的「介入 × 結果」組合、有 RCT 卻沒有系統性回顧。\n> - 有 RCT 但沒有系統性回顧：還沒有卡片\n"));
	assert.ok(board.endsWith("\n>\n> 建立卡片：在 Zotero 分類「跌倒」上按右鍵 → ZotMax ▸ 缺口論證卡（目前分類）…"));
	assert.equal(G.gapLines([], new Map(), { collection: "碩論/跌倒" }), "", "no gap, no card: nothing");
	assert.equal(G.gapLines([], index, { layout: "classic", collection: "別的/主題" }).split("\n")[1], "- 有 RCT 但沒有系統性回顧：[[x|已寫理由]]");
	assert.deepEqual([...G.gapIndexFor(index, "碩論/跌倒").keys()], ["pair:多因子介入×跌倒自我效能", "pair:衛教×生活品質"]);
	noBanned(classic + board, "gapLines");
});

test("gapFromCard: the gap a card is about, back from its frontmatter", () => {
	assert.deepEqual(G.gapFromCard({ gap_id: "pair:運動×跌倒率", gap_kind: "pair", zotero_collection: "碩論/跌倒", intervention: "運動", outcome: "跌倒率" }), PAIR);
	assert.deepEqual(G.gapFromCard({ gap_id: "rct-no-sr", gap_kind: "rct-no-sr", zotero_collection: "碩論/跌倒" }),
		{ id: "rct-no-sr", kind: "rct-no-sr", topic: "碩論/跌倒", i: null, o: null, label: "有 RCT 但沒有系統性回顧" });
});

test("currentGap: a card keeps pointing at its cell after the 概念卡片 aliases merge or rename its names", () => {
	const C = require("../content/concepts.js");
	let recs = [
		note("A", { i: "運動", o: "跌倒率" }), note("B", { i: "衛教", o: "住院天數" }),
		note("C", { i: "運動", o: "住院天數" }), note("D", { i: "衛教", o: "生活品質" }),
	];
	let topic = T.groupTopics(recs)[0];
	let card = G.arguableGaps(T.topicStats(topic, { now: NOW }), topic).find(g => g.label === "運動 × 生活品質");
	assert.equal(card.id, "pair:運動×生活品質");
	assert.equal(G.currentGap(card, null), card);
	assert.equal(G.currentGap(card, new Map()), card);
	// The user merges 運動 into a group whose first name is English: the map's key changes, the card follows it
	let aliases = C.parseAliases("exercise = 運動 = 體能活動").map;
	let now = G.arguableGaps(T.topicStats(topic, { now: NOW, aliases }), topic).find(g => g.i && g.i.name === "exercise" && g.o.name === "生活品質");
	assert.equal(now.id, "pair:exercise×生活品質");
	let moved = G.currentGap(card, aliases);
	assert.equal(moved.id, now.id);
	assert.deepEqual([moved.i.name, moved.label], ["運動", "運動 × 生活品質"], "the card's own names stay");
	assert.equal(G.nearby(recs, moved, aliases).withI.length, 2, "the studies are found under the new key");
	// Renamed group (first name changed): still the same cell
	let renamed = C.parseAliases("運動介入 = exercise = 運動").map;
	assert.equal(G.currentGap(G.currentGap(card, aliases), renamed).id, "pair:運動介入×生活品質");
	let rct = G.gapFromCard({ gap_id: "rct-no-sr", gap_kind: "rct-no-sr", zotero_collection: "碩論/跌倒" });
	assert.equal(G.currentGap(rct, aliases), rct);
});

test("1.1.0: cards are read by file name, whatever order the folder lists them in (the topic page's card lines are the same on every system); refreshAll reports each card it rewrites", async () => {
	let PAIR2 = { id: "pair:衛教×跌倒率", kind: "pair", topic: "碩論/跌倒", i: { key: "衛教", name: "衛教" }, o: { key: "跌倒率", name: "跌倒率" }, label: "衛教 × 跌倒率" };
	let settings = { vaultPath: "/v", structure: "flat", defaults: { obsidianFolder: "Zotero" } };
	let dir = ["/v", ...G.folderOf(settings)].join("/");
	let files = new Map();
	for (let gap of [PAIR, PAIR2]) files.set(`${dir}/${G.cardFileName("碩論/跌倒", gap)}.md`, G.buildCard(null, gap, facts(), { now: NOW }));
	let saved = { IOUtils: globalThis.IOUtils, PathUtils: globalThis.PathUtils, Zotero: globalThis.Zotero };
	let order = list => list;
	let writes = [];
	globalThis.PathUtils = { join: (...p) => p.join("/"), filename: p => p.split("/").pop() };
	globalThis.IOUtils = {
		getChildren: async () => order([...files.keys()]),
		readUTF8: async p => files.get(p),
		writeUTF8: async (p, t) => { writes.push(p); files.set(p, t); },
	};
	globalThis.Zotero = { logError: (e) => { throw e; }, debug: () => {} };
	try {
		let lines = async () => G.gapLines([], await G.cardIndex(settings, null), { layout: "classic", collection: "碩論/跌倒" });
		order = list => list.slice().sort();
		let sorted = await lines();
		assert.ok(sorted.indexOf("衛教 × 跌倒率") >= 0 && sorted.indexOf("運動 × 跌倒率") >= 0, sorted);
		order = list => list.slice().sort().reverse();
		assert.equal(await lines(), sorted, "listed in reverse: the same lines");
		// The collection has no notes now: both cards go stale (written, reported); the next day nothing is written
		let reported = [];
		await G.refreshAll(settings, { records: [], now: NOW, topicFor: () => null, onWrite: p => reported.push(p) });
		assert.equal(reported.length, 2);
		assert.deepEqual(reported.slice().sort(), writes.slice().sort());
		reported = [];
		await G.refreshAll(settings, { records: [], now: new Date(NOW.getTime() + 86400000), topicFor: () => null, onWrite: p => reported.push(p) });
		assert.deepEqual(reported, []);
		assert.equal(writes.length, 2);
	}
	finally {
		Object.assign(globalThis, saved);
	}
});
