// PICO 檢索詞表 (content/vocab.js), the pure parts: the elements by question type, the stored shape (caps, duplicates,
// sources, null when empty), the words a card gives and the alias suggestions, merging without touching ticks, the
// three strings (PubMed, CINAHL, 華藝／臺灣博碩士論文) as exact strings, the 已在檢索式 check, the methods-chapter keyword
// table with the 樂詞網 link, and the 概念卡片 alias write-back that keeps every other line; plus search-links.js
// handing the MeSH Entry Terms over. None of I's banned words in any output.
const test = require("node:test");
const assert = require("node:assert/strict");

const V = require("../content/vocab.js");
const sl = require("../content/search-links.js");

const CARD = {
	type: "treatment",
	p: "65 歲以上住院病人 older inpatients",
	i: "護理師主導 fall prevention 衛教",
	c: "常規照護 usual care",
	o: "跌倒 falls",
};
const GROUPS = [{ name: "跌倒", names: ["跌倒", "Accidental Falls", "墜落"] }, { name: "自我效能", names: ["自我效能", "Self-efficacy"] }];

// I's banned words: 「翻譯」 only inside 「ZotMax 不翻譯」, never 「自動加入」; and the words every part avoids
function assertClean(text) {
	let s = String(text);
	assert.doesNotMatch(s.replace(/ZotMax 不翻譯/g, ""), /翻譯/, "「翻譯」 only in 「ZotMax 不翻譯」");
	assert.doesNotMatch(s, /自動加入|查完了|已完整|足夠|合格|不及格|紅燈|綠燈/);
}

function falls() {
	// O with the MeSH heading ticked, one Entry Term ticked, a truncated word and a typed CINAHL heading
	let v = V.seedVocab(CARD, { aliasGroups: GROUPS });
	v = V.applyMesh(v, "o", [{ concept: "falls", headings: [{ uid: "68000058", ui: "D000058", heading: "Accidental Falls", entryTerms: ["Falls, Accidental", "Falls", "Slip and Fall"] }] }]);
	v = V.toggle(v, "o", "mesh", 0, true);
	v = V.toggleEntry(v, "o", 0, "Slip and Fall", true);
	v = V.withTerm(v, "o", "en", "fall*");
	v = V.withTerm(v, "o", "cinahl", "Accidental Falls");
	return v;
}

test("keysFor and elementLabels: P, I, O; P, I and Co (stored as c) for 意義／經驗; labels from pico.js fieldLabels", () => {
	assert.deepEqual(V.keysFor(CARD), ["p", "i", "o"]);
	assert.deepEqual(V.keysFor({ type: "meaning" }), ["p", "i", "c"]);
	assert.deepEqual(V.keysFor(null), ["p", "i", "o"]);
	assert.equal(V.elementLabels(CARD).p, "P 族群");
	assert.equal(V.elementLabels({ type: "meaning" }).c, "Co 情境");
	let fromPico = V.elementLabels({ type: "diagnosis" }, { p: "族群（P）", i: "檢測／工具（I）", c: "參考標準（C）", o: "要診斷的狀況（O）" });
	assert.equal(fromPico.i, "I 檢測／工具");
	assert.equal(fromPico.o, "O 要診斷的狀況");
	assert.equal(V.elementLabels({ type: "meaning" }, { c: "情境（Co）", o: "（質性問題通常不填）" }).c, "Co 情境");
});

test("splitTerms, hasHan, termKey: the pico.js word rules", () => {
	assert.deepEqual(V.splitTerms("跌倒 falls, 自我效能／self-efficacy; （N/A）"), ["跌倒 falls", "自我效能", "self-efficacy"]);
	assert.deepEqual(V.splitTerms("exercise and usual care"), ["exercise", "usual care"]);
	assert.equal(V.hasHan("跌倒"), true);
	assert.equal(V.hasHan("falls"), false);
	assert.equal(V.termKey("Self‐Efficacy"), V.termKey("self efficacy"));
	assert.equal(V.termKey("ＦＡＬＬＳ"), "falls");
});

test("normalizeVocab: caps, duplicates dropped, unknown source → mine, only ticked Entry Terms kept, null when empty", () => {
	assert.equal(V.normalizeVocab(null), null);
	assert.equal(V.normalizeVocab({}), null);
	assert.equal(V.normalizeVocab({ p: { zh: [], en: [], mesh: [], cinahl: [] } }), null, "no word: no vocab");
	assert.equal(V.normalizeVocab([1, 2]), null);
	let raw = {
		p: {
			zh: Array.from({ length: 14 }, (_, n) => ({ t: `詞${n}`, src: "card", on: true })),
			en: [{ t: "Falls", src: "bogus", on: true }, { t: "falls", src: "mine", on: false }, { t: '"older  adults"', src: "card" }, "frail elderly", { t: "x".repeat(200), src: "mine", on: true }],
			mesh: [
				{ heading: "Accidental Falls", ui: "D000058", uid: "68000058", on: true, entryCount: 7, entry: [{ t: "Falls, Accidental", on: true }, { t: "Falling", on: false }] },
				{ heading: "accidental falls", ui: "D000058", on: false },
				...Array.from({ length: 6 }, (_, n) => ({ heading: `Heading ${n}`, ui: "bad", uid: "x" })),
			],
			cinahl: [{ t: "Accidental Falls", on: true, verified: true }, "Fall Prevention", { t: "accidental falls" }],
		},
		o: { zh: [], en: [] },
		updatedAt: "2026-12-01T00:00:00.000Z",
	};
	let v = V.normalizeVocab(raw);
	assert.deepEqual(Object.keys(v), ["p", "updatedAt"], "the empty O element is left out");
	assert.equal(v.p.zh.length, V.CAPS.zh);
	assert.deepEqual(v.p.en.map(t => [t.t, t.src, t.on]), [["Falls", "mine", true], ["older adults", "card", true], ["frail elderly", "mine", true], ["x".repeat(120), "mine", true]]);
	assert.equal(v.p.mesh.length, V.CAPS.mesh);
	assert.deepEqual(v.p.mesh[0], { heading: "Accidental Falls", ui: "D000058", uid: "68000058", on: true, entryCount: 7, entry: [{ t: "Falls, Accidental", src: "entry", on: true }] });
	assert.deepEqual([v.p.mesh[1].heading, v.p.mesh[1].ui, v.p.mesh[1].uid, v.p.mesh[1].on], ["Heading 0", "", "", false]);
	assert.deepEqual(v.p.cinahl, [{ t: "Accidental Falls", on: true, verified: true }, { t: "Fall Prevention", on: true, verified: false }]);
	assert.equal(v.updatedAt, "2026-12-01T00:00:00.000Z");
	assert.deepEqual(V.normalizeVocab(v), v, "stable");
	assert.equal(V.normalizeVocab({ p: { en: ["a b"] }, updatedAt: "nonsense" }).updatedAt, undefined);
});

test("seedVocab: Han words → 中文詞, English phrases → 英文自由詞 (both ticked); the alias groups add their other names unticked", () => {
	let s = V.seedVocab(CARD, { aliasGroups: GROUPS });
	assert.deepEqual(Object.keys(s), ["p", "i", "o"], "C is not an element of the 檢索詞表");
	assert.deepEqual(s.p.zh, [{ t: "65 歲以上住院病人", src: "card", on: true }]);
	assert.deepEqual(s.p.en, [{ t: "older inpatients", src: "card", on: true }]);
	// mixed: the English phrase goes to en, the Chinese around it stays one Chinese word
	assert.deepEqual(s.i.zh.map(t => t.t), ["護理師主導 衛教"]);
	assert.deepEqual(s.i.en.map(t => t.t), ["fall prevention"]);
	assert.deepEqual(s.o.zh, [{ t: "跌倒", src: "card", on: true }, { t: "墜落", src: "alias", on: false }]);
	assert.deepEqual(s.o.en, [{ t: "falls", src: "card", on: true }, { t: "Accidental Falls", src: "alias", on: false }]);
	assert.equal(V.SRC_LABELS.alias, "同義詞");
	assert.equal(V.SRC_LABELS.card, "問題卡");
	assert.equal(V.SRC_LABELS.entry, "Entry Term");
	let meaning = V.seedVocab({ type: "meaning", p: "家屬", i: "照顧經驗 caregiving experience", c: "加護病房 ICU", o: "ignored" });
	assert.deepEqual(Object.keys(meaning), ["p", "i", "c"]);
	assert.deepEqual(meaning.c.en.map(t => t.t), ["ICU"]);
	assert.deepEqual(V.seedVocab({ p: "", i: "N/A" }), {});
	assert.deepEqual(V.seedVocab(CARD).o.zh.map(t => t.src), ["card"], "no alias groups: no suggestions");
});

test("mergeSeed keeps the user's ticks and words; syncSeed lets the 問題卡 words follow a field edit", () => {
	let v = V.seedVocab(CARD, { aliasGroups: GROUPS });
	v = V.toggle(v, "o", "en", 0, false); // the user unticks 「falls」
	v = V.toggle(v, "o", "zh", 1, true); // and ticks 「墜落」
	v = V.withTerm(v, "o", "en", "fall*");
	let seed = V.seedVocab(Object.assign({}, CARD, { o: "跌倒 falls、跌倒傷害" }), { aliasGroups: GROUPS });
	let merged = V.mergeSeed(v, seed);
	assert.deepEqual(merged.o.zh.map(t => [t.t, t.on]), [["跌倒", true], ["墜落", true], ["跌倒傷害", true]], "the new card word appended");
	assert.deepEqual(merged.o.en.map(t => [t.t, t.on]), [["falls", false], ["Accidental Falls", false], ["fall*", true]], "ticks untouched");
	assert.deepEqual(V.mergeSeed(null, seed), seed);
	// The field loses 「falls」: the card word leaves, the user's own word and the alias stay
	let synced = V.syncSeed(merged, V.seedVocab(Object.assign({}, CARD, { o: "跌倒傷害" })), ["p", "i", "o"]);
	assert.deepEqual(synced.o.zh.map(t => t.t), ["墜落", "跌倒傷害"]);
	assert.deepEqual(synced.o.en.map(t => t.t), ["Accidental Falls", "fall*"]);
	assert.deepEqual(synced.p, merged.p, "other elements unchanged");
	assert.equal(V.sameVocab(merged, JSON.parse(JSON.stringify(merged))), true);
	assert.equal(V.sameVocab(merged, v), false);
});

test("edits: withTerm (ticks an existing word again, CINAHL 未核對), toggle, setVerified, removeTerm, toggleEntry, applyMesh (new headings unticked)", () => {
	let v = V.withTerm(null, "p", "zh", "  長者 ");
	assert.deepEqual(v.p.zh, [{ t: "長者", src: "mine", on: true }]);
	v = V.toggle(v, "p", "zh", 0, false);
	v = V.withTerm(v, "p", "zh", "長者");
	assert.deepEqual(v.p.zh, [{ t: "長者", src: "mine", on: true }], "typed again: ticked, not doubled");
	v = V.withTerm(v, "p", "cinahl", "Aged");
	assert.deepEqual(v.p.cinahl, [{ t: "Aged", on: true, verified: false }]);
	v = V.setVerified(v, "p", 0, true);
	assert.equal(v.p.cinahl[0].verified, true);
	v = V.removeTerm(v, "p", "cinahl", 0);
	assert.deepEqual(v.p.cinahl, []);
	assert.deepEqual(V.withTerm(v, "p", "mesh", "Aged"), v, "MeSH comes from NLM, not typed");
	let full = v;
	for (let n = 0; n < 12; n++) full = V.withTerm(full, "p", "zh", `詞${n}`);
	assert.equal(full.p.zh.length, V.CAPS.zh);
	let m = V.applyMesh(v, "p", { blocks: [{ concept: "older adults", headings: [{ uid: "68000368", ui: "D000368", heading: "Aged", entryTerms: ["Elderly"] }, { uid: "68000369", ui: "D000369", heading: "Aged, 80 and over", entryTerms: [] }] }] });
	assert.deepEqual(m.p.mesh, [
		{ heading: "Aged", ui: "D000368", uid: "68000368", on: false, entryCount: 1, entry: [] },
		{ heading: "Aged, 80 and over", ui: "D000369", uid: "68000369", on: false, entryCount: 0, entry: [] },
	]);
	m = V.toggle(m, "p", "mesh", 0, true);
	m = V.toggleEntry(m, "p", 0, "Elderly", true);
	let again = V.applyMesh(m, "p", [{ concept: "aged", headings: [{ uid: "68000368", ui: "D000368", heading: "Aged", entryTerms: ["Elderly", "Aged, 65+"] }] }]);
	assert.deepEqual(again.p.mesh[0], { heading: "Aged", ui: "D000368", uid: "68000368", on: true, entryCount: 2, entry: [{ t: "Elderly", src: "entry", on: true }] }, "an existing heading keeps its tick");
	assert.deepEqual(V.toggleEntry(again, "p", 0, "Elderly", false).p.mesh[0].entry, [], "unticked Entry Terms are not kept");
});

test("pubmedQuery: \"Heading\"[Mesh] OR words[tiab] per element, AND between; quoting, * and Entry Terms; elements without English skipped", () => {
	let v = falls();
	let keys = V.keysFor(CARD);
	assert.deepEqual(V.pubmedQuery(v, keys), {
		query: '("older inpatients"[tiab]) AND ("fall prevention"[tiab]) AND ("Accidental Falls"[Mesh] OR falls[tiab] OR fall*[tiab] OR "Slip and Fall"[tiab])',
		skipped: [],
	});
	// The heading unticked: its ticked Entry Term stays (a free word the user chose)
	assert.equal(V.pubmedQuery(V.toggle(v, "o", "mesh", 0, false), ["o"]).query, '(falls[tiab] OR fall*[tiab] OR "Slip and Fall"[tiab])');
	// The alias suggestion 「Accidental Falls」 counts only once ticked; a phrase with * stays quoted, a hyphen quotes
	let w = V.toggle(V.withTerm(V.withTerm(v, "p", "en", "frail elder*"), "p", "en", "self-care"), "o", "en", 1, true);
	assert.equal(V.pubmedQuery(w, ["p"]).query, '("older inpatients"[tiab] OR "frail elder*"[tiab] OR "self-care"[tiab])');
	assert.match(V.pubmedQuery(w, ["o"]).query, /falls\[tiab\] OR "Accidental Falls"\[tiab\] OR fall\*\[tiab\]/);
	// P only in Chinese: left out and named
	let zhOnly = V.toggle(v, "p", "en", 0, false);
	assert.deepEqual(V.pubmedQuery(zhOnly, keys, { labels: V.elementLabels(CARD) }), {
		query: '("fall prevention"[tiab]) AND ("Accidental Falls"[Mesh] OR falls[tiab] OR fall*[tiab] OR "Slip and Fall"[tiab])',
		skipped: ["P 族群"],
	});
	assert.deepEqual(V.pubmedQuery(null, keys), { query: "", skipped: [] }, "nothing at all: nothing skipped");
});

test("the strings stay well-formed with the user's odd words: brackets, slashes and AND/OR/NOT are quoted; a Chinese word with brackets too", () => {
	let v = V.seedVocab({ o: "跌倒" });
	for (let w of ["fall(s)", "fall/slip", "AND", "or", "Parkinson's", "Ménière", "fall*"]) v = V.withTerm(v, "o", "en", w);
	assert.equal(V.pubmedQuery(v, ["o"]).query, '("fall(s)"[tiab] OR "fall/slip"[tiab] OR "AND"[tiab] OR "or"[tiab] OR Parkinson\'s[tiab] OR Ménière[tiab] OR fall*[tiab])');
	assert.equal(V.cinahlQuery(v, ["o"]).query, '(TI ("fall(s)" OR "fall/slip" OR "AND" OR "or" OR Parkinson\'s OR Ménière OR fall*) OR AB ("fall(s)" OR "fall/slip" OR "AND" OR "or" OR Parkinson\'s OR Ménière OR fall*))');
	let zh = V.withTerm(V.seedVocab({ o: "跌倒" }), "o", "zh", "跌倒(墜落)");
	assert.equal(V.zhQuery(zh, ["o"]).query, '(跌倒 OR "跌倒(墜落)")');
	// Each string's brackets balance
	for (let q of [V.pubmedQuery(v, ["o"]).query, V.cinahlQuery(v, ["o"]).query, V.zhQuery(zh, ["o"]).query]) {
		let bare = q.replace(/"[^"]*"/g, "");
		assert.equal((bare.match(/\(/g) || []).length, (bare.match(/\)/g) || []).length, q);
	}
});

test("cinahlQuery: MH \"x+\" only for headings the user typed (never from MeSH), TI/AB for the free words; unchecked headings listed", () => {
	let v = falls();
	let r = V.cinahlQuery(v, ["o"]);
	assert.equal(r.query, '(MH "Accidental Falls+" OR TI (falls OR fall* OR "Slip and Fall") OR AB (falls OR fall* OR "Slip and Fall"))');
	assert.deepEqual(r.unverified, ["Accidental Falls"]);
	// The MeSH heading is ticked, but with no typed CINAHL heading there is no MH
	let noMH = V.removeTerm(v, "o", "cinahl", 0);
	assert.equal(V.cinahlQuery(noMH, ["o"]).query, '(TI (falls OR fall* OR "Slip and Fall") OR AB (falls OR fall* OR "Slip and Fall"))');
	assert.doesNotMatch(V.cinahlQuery(noMH, ["p", "i", "o"]).query, /MH /);
	assert.deepEqual(V.cinahlQuery(noMH, ["o"]).unverified, []);
	// A typed 「+」 is not doubled; checked → not listed; MH only
	let typed = V.setVerified(V.withTerm(V.seedVocab({ o: "跌倒" }), "o", "cinahl", "Falls+"), "o", 0, true);
	assert.deepEqual(V.cinahlQuery(typed, ["o"]), { query: '(MH "Falls+")', unverified: [], skipped: [] });
	assert.deepEqual(V.cinahlQuery(V.seedVocab({ p: "老人", o: "falls" }), ["p", "i", "o"], { labels: V.elementLabels({}) }).skipped, ["P 族群"]);
	assert.equal(V.cinahlQuery(v, ["p", "i", "o"]).query.split(" AND ").length, 3);
});

test("zhQuery: the ticked Chinese words as written, then the ticked English words quoted (no Entry Terms, no MeSH)", () => {
	let v = falls();
	assert.deepEqual(V.zhQuery(v, ["p", "i", "o"]), {
		query: '(65 歲以上住院病人 OR "older inpatients") AND (護理師主導 衛教 OR "fall prevention") AND (跌倒 OR "falls" OR "fall*")',
		skipped: [],
	});
	let ticked = V.toggle(v, "o", "zh", 1, true);
	assert.equal(V.zhQuery(ticked, ["o"]).query, '(跌倒 OR 墜落 OR "falls" OR "fall*")');
	let none = V.toggle(V.toggle(v, "p", "zh", 0, false), "p", "en", 0, false);
	assert.deepEqual(V.zhQuery(none, ["p"], { labels: V.elementLabels(CARD) }), { query: "", skipped: ["P 族群"] });
});

test("termStatus: whole phrases after removing case, quotes, field tags and *; MeSH via [Mesh]/[mh]; \"\" without queries", () => {
	let q = ['("Accidental Falls"[Mesh] OR fall*[tiab]) AND ("older adults"[tiab] OR elderly) AND 衛教'];
	assert.equal(V.termStatus("accidental falls", q), "used");
	assert.equal(V.termStatus("Accidental Falls", ['"accidental falls"[mh]']), "used");
	assert.equal(V.termStatus("OLDER ADULTS", q), "used");
	assert.equal(V.termStatus("fall*", q), "used");
	assert.equal(V.termStatus("fall", q), "used", "fall* is written as fall");
	assert.equal(V.termStatus("falls", ["fall*[tiab]"]), "unused", "a different word");
	assert.equal(V.termStatus("adult", q), "unused", "not part of a word");
	assert.equal(V.termStatus("衛教", q), "used");
	// Word edges as search-validation.js termInQuery: a Chinese word inside a longer one is not that word
	assert.equal(V.termStatus("跌倒", ["(跌倒傷害 OR 墜床)"]), "unused");
	assert.equal(V.termStatus("跌倒", ["(跌倒 OR 墜床)"]), "used");
	assert.equal(V.termStatus("self-efficacy", ["self efficacy[tiab]"]), "used");
	assert.equal(V.termStatus("falls", []), "");
	assert.equal(V.termStatus("falls", ["", "  "]), "");
	assert.equal(V.termStatus("falls", [{ label: "x", query: "falls[tiab]" }]), "used");
});

test("keywordTable: ticked words only, CINAHL 未核對, the exact 樂詞網 URL, the two source lines; \"\" when nothing is ticked; Word and TSV copies", () => {
	assert.equal(V.naerURL("跌倒"), "https://terms.naer.edu.tw/search/?query_term=%E8%B7%8C%E5%80%92&query_field=title&query_op=and");
	assert.equal(V.naerURL("accidental falls"), "https://terms.naer.edu.tw/search/?query_term=accidental%20falls&query_field=title&query_op=and");
	assert.equal(V.NAER_HOME, "https://terms.naer.edu.tw/");
	let card = Object.assign({}, CARD, { vocab: falls() });
	let md = V.keywordTable(card);
	assert.equal(md, [
		"## 檢索詞表（方法章用）",
		[
			"| 要素 | 中文關鍵字 | 英文關鍵字（自由詞） | MeSH 主題詞 | CINAHL 主題詞 | 查證 |",
			"|---|---|---|---|---|---|",
			"| P 族群 | 65 歲以上住院病人 | older inpatients | — | — | [樂詞網](https://terms.naer.edu.tw/search/?query_term=65%20%E6%AD%B2%E4%BB%A5%E4%B8%8A%E4%BD%8F%E9%99%A2%E7%97%85%E4%BA%BA&query_field=title&query_op=and) |",
			"| I 介入 | 護理師主導 衛教 | fall prevention | — | — | [樂詞網](https://terms.naer.edu.tw/search/?query_term=%E8%AD%B7%E7%90%86%E5%B8%AB%E4%B8%BB%E5%B0%8E%20%E8%A1%9B%E6%95%99&query_field=title&query_op=and) |",
			"| O 結果 | 跌倒 | falls、fall*、Slip and Fall | Accidental Falls | Accidental Falls（未核對） | [樂詞網](https://terms.naer.edu.tw/search/?query_term=%E8%B7%8C%E5%80%92&query_field=title&query_op=and) |",
		].join("\n"),
		"MeSH 主題詞與 Entry Terms 取自美國國家醫學圖書館（NLM）MeSH；其餘詞由研究者提供。",
		"中文譯名可到國家教育研究院[樂詞網](https://terms.naer.edu.tw/)查證。",
	].join("\n\n"));
	assert.doesNotMatch(md, /墜落/, "unticked suggestions stay out");
	// A row without a Chinese word: no link; labels from pico.js
	let enOnly = Object.assign({}, CARD, { vocab: V.toggle(falls(), "p", "zh", 0, false) });
	assert.match(V.keywordTable(enOnly, { labels: { p: "族群（P）" } }), /\n\| P 族群 \| — \| older inpatients \| — \| — \| — \|\n/);
	// A pipe in a word is escaped; parentheses in a link are encoded
	let odd = Object.assign({}, CARD, { vocab: V.withTerm(V.withTerm(null, "p", "zh", "老人(長者)"), "p", "en", "a|b") });
	assert.match(V.keywordTable(odd), /\| P 族群 \| 老人\(長者\) \| a\\\|b \|.*query_term=%E8%80%81%E4%BA%BA%28%E9%95%B7%E8%80%85%29&/);
	assert.equal(V.keywordTable(Object.assign({}, CARD, { vocab: V.toggle(V.toggle(V.seedVocab({ p: "老人 elderly" }), "p", "zh", 0, false), "p", "en", 0, false) })), "");
	assert.equal(V.keywordTable(CARD), "", "no vocab");
	let html = V.keywordTableHTML(card);
	assert.match(html, /^<table border="1" cellpadding="4" cellspacing="0"><tr><th>要素<\/th><th>中文關鍵字<\/th><th>英文關鍵字（自由詞）<\/th><th>MeSH 主題詞<\/th><th>CINAHL 主題詞<\/th><\/tr>/);
	assert.match(html, /<tr><td>O 結果<\/td><td>跌倒<\/td><td>falls、fall\*、Slip and Fall<\/td><td>Accidental Falls<\/td><td>Accidental Falls（未核對）<\/td><\/tr>/);
	assert.doesNotMatch(html, /查證|href|樂詞網/);
	let tsv = V.keywordTableTSV(card);
	assert.equal(tsv.split("\n")[0], "要素\t中文關鍵字\t英文關鍵字（自由詞）\tMeSH 主題詞\tCINAHL 主題詞");
	assert.equal(tsv.split("\n")[3], "O 結果\t跌倒\tfalls、fall*、Slip and Fall\tAccidental Falls\tAccidental Falls（未核對）");
	// 意義／經驗: P, I and Co
	let meaning = { type: "meaning", p: "家屬", i: "照顧經驗", c: "加護病房 ICU" };
	meaning.vocab = V.seedVocab(meaning);
	assert.match(V.keywordTable(meaning), /\n\| Co 情境 \| 加護病房 \| ICU \|/);
	for (let s of [md, html, tsv]) assertClean(s);
});

test("addAliasTerms: appends to the anchor's group, or a new line; names in another group skipped and reported; every other line byte-for-byte; idempotent", () => {
	let text = "# 我的同義詞\r\n跌倒 = falls\r\n\r\n// 舊的\r\n跌倒傷害 = 墜床 = fall injury\r\n自我效能 = Self-efficacy";
	let r = V.addAliasTerms(text, "跌倒", ["Accidental Falls", "墜床", "FALLS", "Slip and Fall"]);
	assert.deepEqual(r.added, ["Accidental Falls", "Slip and Fall"]);
	assert.deepEqual(r.skipped, [{ name: "墜床", group: "跌倒傷害" }]);
	assert.equal(r.group, "跌倒");
	assert.equal(r.text, "# 我的同義詞\r\n跌倒 = falls = Accidental Falls = Slip and Fall\r\n\r\n// 舊的\r\n跌倒傷害 = 墜床 = fall injury\r\n自我效能 = Self-efficacy");
	assert.equal(V.aliasResultText(r), "已把 2 個詞加到「跌倒」那一組；墜床 已經在「跌倒傷害」那一組，沒有加。概念卡片下次更新時會用到。");
	// Again: nothing changes
	let again = V.addAliasTerms(r.text, "跌倒", ["Accidental Falls", "Slip and Fall"]);
	assert.equal(again.text, r.text);
	assert.deepEqual(again.added, []);
	assert.equal(V.aliasResultText(again), "勾選的詞已經在「跌倒」那一組，沒有變更。");
	// No group yet: a new line at the end (the file's line ending)
	let fresh = V.addAliasTerms(text, "衛教", ["patient education", "Self-efficacy"]);
	assert.equal(fresh.text, text + "\r\n衛教 = patient education");
	assert.deepEqual(fresh.skipped, [{ name: "Self-efficacy", group: "自我效能" }]);
	assert.equal(V.addAliasTerms("", "跌倒", ["falls"]).text, "跌倒 = falls");
	assert.equal(V.addAliasTerms("a = b\n", "跌倒", ["falls"]).text, "a = b\n跌倒 = falls");
	// Only skipped: nothing written
	let only = V.addAliasTerms(text, "跌倒", ["fall injury"]);
	assert.equal(only.text, text);
	assert.equal(V.aliasResultText(only), "fall injury 已經在「跌倒傷害」那一組，沒有加。");
	// The anchor matched across width and case; = inside a name can't break the line
	assert.equal(V.addAliasTerms("ＦＡＬＬＳ = 跌倒", "falls", ["a=b"]).text, "ＦＡＬＬＳ = 跌倒 = a b");
	assert.equal(V.addAliasTerms(text, "", ["x"]).text, text, "no anchor: nothing written");
	// The result reads back as one group with concepts.parseAliases
	let concepts = require("../content/concepts.js");
	let parsed = concepts.parseAliases(r.text);
	assert.deepEqual(parsed.errors, []);
	assert.deepEqual(parsed.groups.find(g => g.name === "跌倒").names, ["跌倒", "falls", "Accidental Falls", "Slip and Fall"]);
	assertClean(V.aliasResultText(r));
});

test("search-links.js hands over the Entry Terms: parseMeshSummary keeps ds_meshterms after the heading (one esummary is enough)", () => {
	// NCBI esummary db=mesh for 68000058, as checked on 2026-12-02 (design §1.2)
	let parsed = sl.parseMeshSummary({
		result: {
			uids: ["68000058"],
			"68000058": { uid: "68000058", ds_meshui: "D000058", ds_meshterms: ["Accidental Falls", "Falls, Accidental", "Accidental Fall", "Fall, Accidental", "Falling", "Falls", "Slip and Fall", "Fall and Slip"] },
		},
	});
	assert.equal(parsed[0].heading, "Accidental Falls");
	assert.equal(parsed[0].entryTerms.length, 7);
	let v = V.applyMesh(null, "o", [{ concept: "falls", headings: parsed }]);
	assert.equal(v.o.mesh[0].entryCount, 7);
	assert.equal(v.o.mesh[0].on, false, "suggested, not ticked");
	// A lone string (not NCBI's array) is a one-term list, never its first letter
	assert.deepEqual(sl.parseMeshSummary({ result: { uids: ["9"], "9": { ds_meshui: "D000009", ds_meshterms: "Aged" } } }).map(h => [h.heading, h.entryTerms]), [["Aged", []]]);
	assertClean(JSON.stringify(v));
});
