// 研究主題精靈 (content/topic-wizard.js), the pure parts: the prompt (the topic and nothing else), reading the fixed
// format and free-form answers (Chinese/English mixes, tables, MeSH claims, references ignored), every extracted word
// unticked, MeSH checked against NLM's answer (a fake MeSH is flagged), the vocab and the PubMed query from the ticked
// words only, the bot fields that keep an existing bot's settings, the PICO card's vocab merge and topic, the log entry.
const test = require("node:test");
const assert = require("node:assert/strict");
const W = require("../content/topic-wizard.js");
const V = require("../content/vocab.js");
const pico = require("../content/pico.js");
const qc = require("../content/query-check.js");
const pw = require("../content/pubmed-watch.js");
const bot = require("../content/topic-bot.js");

const FIXED = `好的，以下是整理結果：
研究主題：運動介入對社區長者跌倒的成效
ZOTMAX-KEYWORDS
P 中文: 社區長者; 老年人
P English: older adults; elderly; community-dwelling older adults
P MeSH: Aged; Independent Living
I 中文: 運動介入；運動訓練
I English: exercise; exercise therapy
I MeSH: Exercise; Exercise Therapy; Physical Training Programs
C 中文: 無
C English: usual care
C MeSH:
O 中文: 跌倒
O English: accidental falls; falls
O MeSH: Accidental Falls; Aged, 80 and over
END`;

const words = list => list.map(t => `${t.el}:${t.t}${t.meshClaim ? "*" : ""}`);

test("promptText: the topic on one line and the fixed format; nothing but the topic goes in", () => {
	let p = W.promptText("  運動介入對\n社區長者跌倒的成效  ");
	assert.match(p, /^研究主題：運動介入對 社區長者跌倒的成效$/m);
	assert.match(p, /不要列出、推薦或摘要任何文獻/);
	assert.match(p, /我會再到 NLM 的 MeSH 資料庫查證/);
	let block = p.slice(p.indexOf(W.FORMAT_START));
	assert.deepEqual(block.split("\n"), ["ZOTMAX-KEYWORDS", "P 中文:", "P English:", "P MeSH:", "I 中文:", "I English:", "I MeSH:",
		"C 中文:", "C English:", "C MeSH:", "O 中文:", "O English:", "O MeSH:", "END"]);
	// The same text for the same topic, whatever else the caller has (no settings parameter at all)
	assert.equal(W.promptText.length, 1);
	assert.equal(W.promptText("x".repeat(500)).match(/^研究主題：(x+)$/m)[1].length, 300);
	assert.doesNotMatch(W.promptText("跌倒"), /api[_ ]?key|email|@/i);
});

test("parseFixed / parseAnswer: the fixed format, MeSH lines as claims, commas kept inside a heading when the AI used ;", () => {
	let r = W.parseAnswer(FIXED);
	assert.equal(r.format, "fixed");
	assert.equal(r.topic, "運動介入對社區長者跌倒的成效");
	assert.deepEqual(words(r.terms), [
		"p:社區長者", "p:老年人", "p:older adults", "p:elderly", "p:community-dwelling older adults", "p:Aged*", "p:Independent Living*",
		"i:運動介入", "i:運動訓練", "i:exercise*", "i:exercise therapy*", "i:Physical Training Programs*",
		"c:usual care",
		"o:跌倒", "o:accidental falls*", "o:falls", "o:Aged, 80 and over*",
	]);
	// Markdown bullets and bold around the lines, Co for PICo, commas when there is no ;
	let loose = W.parseFixed("- **P 中文**: 護理師、護生\n- P English: nurses, nursing students\n> Co English: hospital wards");
	assert.equal(loose.ok, true);
	assert.deepEqual(words(loose.terms), ["p:護理師", "p:護生", "p:nurses", "p:nursing students", "c:hospital wards"]);
	assert.equal(W.parseFixed("P English: nurses").ok, false, "one line is not the format");
});

test("parseFree: headings and bullets, a MeSH sub-label and [Mesh] tags, parentheses, a search string and a reference list ignored", () => {
	let r = W.parseAnswer(`當然可以！以下是依 PICO 整理的關鍵字：

## P（族群）
- 中文：社區長者、老年人（65 歲以上）
- English: older adults, elderly, aged (MeSH)
- MeSH: "Aged"[Mesh], "Independent Living"[Mesh]

## I（介入）
**Intervention:** 太極拳 tai chi; balance training
- 同義詞：Tai Ji, Taiji

## C（對照）
無

## O（結果）
- 跌倒發生率 fall incidence
- Accidental Falls [MeSH Terms]

## 建議檢索式
("Aged"[Mesh] OR elderly[tiab]) AND (tai chi[tiab])

## 參考文獻
1. Sherrington C, et al. (2019). Exercise for preventing falls. Cochrane. doi:10.1002/14651858
`);
	assert.equal(r.format, "free");
	assert.deepEqual(words(r.terms), ["p:社區長者", "p:老年人", "p:65 歲以上", "p:older adults", "p:elderly", "p:aged*", "p:Independent Living*",
		"i:太極拳", "i:tai chi", "i:balance training", "i:Tai Ji", "i:Taiji", "o:跌倒發生率", "o:fall incidence", "o:Accidental Falls*"]);
	assert.ok(!r.terms.some(t => /Sherrington|Cochrane|tiab/.test(t.t)), "no reference and no query becomes a keyword");
});

test("parseFree: a Markdown table with a MeSH column; bold labels; prose and notes dropped; B型肝炎 stays one word", () => {
	let table = W.parseAnswer(`| PICO | 中文關鍵字 | 英文關鍵字 | MeSH |
|---|---|---|---|
| P | 加護病房病人 | ICU patients; critically ill patients | Critical Illness; Intensive Care Units |
| I | 早期活動 | early mobilization<br>early mobility | Early Ambulation |
| O | 譫妄 | delirium | Delirium |`);
	assert.deepEqual(words(table.terms), ["p:加護病房病人", "p:ICU patients", "p:critically ill patients", "p:Critical Illness*", "p:Intensive Care Units*",
		"i:早期活動", "i:early mobilization", "i:early mobility", "i:Early Ambulation*", "o:譫妄", "o:delirium*"]);
	let bold = W.parseAnswer(`**Population:** Patients with type 2 diabetes (第二型糖尿病病人)
**Intervention:** Nurse-led education, self-management support
**Comparison:** usual care
**Outcome:** HbA1c, glycemic control
Note: these are suggestions only.`);
	assert.deepEqual(words(bold.terms), ["p:Patients with type 2 diabetes", "p:第二型糖尿病病人", "i:Nurse-led education", "i:self-management support",
		"c:usual care", "o:HbA1c", "o:glycemic control"]);
	let prose = W.parseAnswer(`Here are some keywords:
- Population (P): older adults / seniors
- Exposure: loneliness
- Outcomes: depression, depressive symptoms
I think you should also search CINAHL.
- 介入：B型肝炎疫苗 hepatitis B vaccine`);
	assert.deepEqual(words(prose.terms), ["p:older adults", "p:seniors", "i:loneliness", "o:depression", "o:depressive symptoms", "i:B型肝炎疫苗", "i:hepatitis B vaccine"]);
	assert.deepEqual(W.parseAnswer("I cannot help with that.").terms, [], "no element marker: nothing");
});

test("mergeTerms: every extracted word starts unticked; the same word from a second AI gains the source and keeps the tick", () => {
	let r = W.mergeTerms([], W.parseAnswer(FIXED).terms, "paste:chatgpt");
	assert.equal(r.added, 17);
	assert.ok(r.list.every(t => t.on === false), "nothing ticked for the user");
	assert.deepEqual(r.list.slice(0, 3).map(t => [t.id, t.el, t.lang, t.sources]), [["t1", "p", "zh", ["paste:chatgpt"]], ["t2", "p", "zh", ["paste:chatgpt"]], ["t3", "p", "en", ["paste:chatgpt"]]]);
	let ticked = W.applyTicks(r.list, { t3: true }, { t13: "i" });
	assert.equal(ticked.find(t => t.id === "t3").on, true);
	assert.equal(ticked.find(t => t.id === "t13").el, "i", "moved to another element");
	let second = W.mergeTerms(ticked, [{ el: "p", t: "Older Adults" }, { el: "p", t: "seniors" }, { el: "x", t: "frailty" }], "provider");
	assert.equal(second.added, 2);
	let older = second.list.find(t => t.id === "t3");
	assert.deepEqual([older.on, older.sources], [true, ["paste:chatgpt", "provider"]]);
	assert.deepEqual(second.list.slice(-2).map(t => [t.el, t.t, t.on]), [["p", "seniors", false], ["x", "frailty", false]]);
	// At most MAX_PER_ELEMENT per element
	let many = W.mergeTerms([], Array.from({ length: 40 }, (_, i) => ({ el: "o", t: `outcome word ${i}` })), "paste:grok");
	assert.equal(many.list.length, W.MAX_PER_ELEMENT);
});

test("addTyped: the user's own words are ticked, split like a 中文 line; a word already listed is ticked and gains 我加的", () => {
	let base = W.mergeTerms([], [{ el: "i", t: "tai chi" }], "paste:claude").list;
	let r = W.addTyped(base, "太極拳；Tai Chi; qigong", "i");
	assert.equal(r.added, 2);
	assert.deepEqual(r.list.map(t => [t.t, t.on, t.sources]), [["tai chi", true, ["paste:claude", "mine"]], ["太極拳", true, ["mine"]], ["qigong", true, ["mine"]]]);
	assert.deepEqual(W.usedSources(r.list), ["Claude（貼上回答）", "我加的"]);
	assert.deepEqual(W.usedSources(base), [], "unticked words are no source of anything");
	assert.equal(W.sourceLabel("provider", { provider: "Claude（claude-opus-5-5，直接建議）" }), "Claude（claude-opus-5-5，直接建議）");
});

const AGED = { uid: "68000368", ui: "D000368", heading: "Aged", scopeNote: "A person 65 through 79 years of age.", entryTerms: ["Elderly", "Aged, 80 and over"] };
const FALLS = { uid: "68000058", ui: "D000058", heading: "Accidental Falls", scopeNote: "", entryTerms: ["Falls", "Falls, Accidental", "Slip and Fall"] };

test("classifyMesh: NLM's heading, an Entry Term, related headings, nothing; an AI MeSH claim NLM does not back is flagged", () => {
	let h = W.classifyMesh("aged", [AGED], true);
	assert.deepEqual([h.status, h.heading.heading, h.text, h.flag], ["heading", "Aged", "✅ NLM MeSH 主題詞：Aged（D000368）", ""]);
	let e = W.classifyMesh("elderly", [AGED], true);
	assert.deepEqual([e.status, e.heading.heading, e.text], ["entry", "Aged", "↪ 是 MeSH 主題詞「Aged」（D000368）的 Entry Term"]);
	assert.equal(e.flag, "AI 說「elderly」是 MeSH；NLM 的主題詞是「Aged」，「elderly」只是它的 Entry Term。");
	let fake = W.classifyMesh("Fall Risk Index", [FALLS], true);
	assert.deepEqual([fake.status, fake.related.map(x => x.heading)], ["related", ["Accidental Falls"]]);
	assert.equal(fake.flag, "⚠️ AI 說「Fall Risk Index」是 MeSH，但 NLM 沒有這個主題詞。");
	assert.equal(fake.text, "MeSH 沒有這個詞；NLM 回傳的主題詞：Accidental Falls（是不是同一個概念，由你判斷）");
	let none = W.classifyMesh("Geriatric Falls Index", [], true);
	assert.deepEqual([none.status, none.flag], ["none", "⚠️ AI 說「Geriatric Falls Index」是 MeSH，但 NLM 沒有這個主題詞。"]);
	assert.equal(W.classifyMesh("loneliness", [], false).flag, "", "no claim, no flag");
});

// A list with these ticked: P older adults (AI, MeSH claim), 老年人 (mine); I tai chi (mine); C usual care; O falls (AI)
function tickedList() {
	let r = W.mergeTerms([], [{ el: "p", t: "older adults", meshClaim: true }, { el: "i", t: "tai chi" }, { el: "c", t: "usual care" }, { el: "o", t: "falls" }, { el: "o", t: "injuries" }], "paste:chatgpt");
	let list = W.applyTicks(r.list, { t1: true, t2: true, t3: true, t4: true });
	return W.addTyped(list, "老年人", "p").list;
}

test("buildVocab / buildQuery: only ticked words and ticked headings; MeSH from NLM only; C left out of the query", () => {
	let list = tickedList();
	assert.deepEqual(W.meshTargets(list).map(t => [t.t, t.claim, t.els]), [["older adults", true, ["p"]], ["tai chi", false, ["i"]], ["usual care", false, ["c"]], ["falls", false, ["o"]]]);
	let results = { "older adults": W.classifyMesh("older adults", [AGED], true), falls: W.classifyMesh("falls", [FALLS], false) };
	let picks = { headings: { [W.pickKey("p", AGED)]: true, [W.pickKey("o", FALLS)]: true }, entries: { [W.pickKey("o", FALLS, "Slip and Fall")]: true } };
	// "older adults" is related only (not an Entry Term here): its heading can still be ticked by the user
	let v = W.buildVocab(list, results, picks);
	assert.deepEqual(v.p.en, [{ t: "older adults", src: "ai", on: true }]);
	assert.deepEqual(v.p.zh, [{ t: "老年人", src: "mine", on: true }]);
	assert.deepEqual(v.p.mesh.map(h => [h.heading, h.on, h.entryCount]), [["Aged", true, 2]]);
	assert.deepEqual(v.o.mesh[0].entry, [{ t: "Slip and Fall", src: "entry", on: true }]);
	assert.equal(v.o.en.length, 1, "the unticked 「injuries」 stays out");
	let q = W.buildQuery(v, { type: "treatment" });
	assert.equal(q.query, '("Aged"[Mesh] OR "older adults"[tiab]) AND ("tai chi"[tiab]) AND ("Accidental Falls"[Mesh] OR falls[tiab] OR "Slip and Fall"[tiab])');
	assert.deepEqual(q.left, ["C 對照"]);
	assert.deepEqual(q.skipped, []);
	// No pick: the AI's MeSH claim never becomes [Mesh]
	let plain = W.buildQuery(W.buildVocab(list, results, {}), { type: "treatment" }).query;
	assert.doesNotMatch(plain, /\[Mesh\]/);
	// A Chinese-only element is named as skipped
	let zhOnly = W.buildQuery(W.buildVocab(W.addTyped([], "跌倒", "o").list.concat(W.addTyped([], "tai chi", "i").list.map(t => Object.assign(t, { id: "t9" }))), {}, {}), { type: "treatment" });
	assert.deepEqual([zhOnly.query, zhOnly.skipped], ['("tai chi"[tiab])', ["O 結果"]]);
});

test("mergeVocab: the card keeps its words and ticks; the wizard's words are added (src ai / mine) and ticked; headings once", () => {
	let card = { p: { zh: [{ t: "老年人", src: "card", on: true }], en: [{ t: "older adults", src: "card", on: false }], mesh: [], cinahl: [{ t: "Aged", on: true, verified: true }] } };
	let built = W.buildVocab(tickedList(), { "older adults": W.classifyMesh("older adults", [AGED], true) }, { headings: { [W.pickKey("p", AGED)]: true }, entries: { [W.pickKey("p", AGED, "Elderly")]: true } });
	let m = W.mergeVocab(card, built);
	assert.deepEqual(m.p.zh, [{ t: "老年人", src: "card", on: true }]);
	assert.deepEqual(m.p.en, [{ t: "older adults", src: "card", on: true }], "ticked again, its source kept");
	assert.deepEqual(m.p.mesh.map(h => [h.heading, h.ui, h.on, h.entryCount, h.entry.map(e => e.t)]), [["Aged", "D000368", true, 2, ["Elderly"]]]);
	assert.deepEqual(m.p.cinahl, [{ t: "Aged", on: true, verified: true }]);
	assert.deepEqual(m.i.en, [{ t: "tai chi", src: "ai", on: true }]);
	assert.equal(V.SRC_LABELS.ai, "AI 建議");
	// Twice: nothing doubles
	assert.deepEqual(W.mergeVocab(m, built), m);
	assert.equal(W.mergeVocab(null, null), null);
});

test("botFields: an existing bot keeps every setting but the query, generated, aiNotes and PubMed on; a new bot gets the setup defaults", () => {
	let old = bot.normalizeBot({
		name: "跌倒", query: "old query", generated: "", exclude: ["children"], core: [{ key: "K1", label: "Lee 2020", doi: "10.1000/x" }],
		sources: { pubmed: false, citations: true }, days: 60, lastPubmed: "2026-11-01T00:00:00Z", lastCitations: "2026-10-01T00:00:00Z",
		seen: ["pmid:1", "doi:10.1/y"], createdAt: "2026-01-01T00:00:00Z", notePath: "新文獻/跌倒 搜尋機器人",
		stats: { pending: 3, high: 1, expired: 0, at: "2026-11-01" }, imports: [{ at: "2026-11-02", n: 2 }],
	});
	let next = bot.normalizeBot(W.botFields(old, { query: " new  query ", generated: "new query", aiNotes: true }));
	let { query, generated, aiNotes, sources, ...rest } = next;
	let { query: q0, generated: g0, aiNotes: a0, sources: s0, ...rest0 } = old;
	assert.deepEqual(rest, rest0, "everything else stays");
	assert.deepEqual([query, generated, aiNotes, sources], ["new query", "new query", true, { pubmed: true, citations: true }]);
	assert.equal(a0, false, "bots saved before 0.43.0 read as aiNotes false");
	let fresh = bot.normalizeBot(W.botFields(null, { query: "q", generated: "", aiNotes: false, now: "2026-12-02T10:00:00Z", core: [{ key: "K2", label: "Wu 2021", pmid: "123" }] }));
	assert.deepEqual([fresh.createdAt, fresh.sources, fresh.core.map(c => c.key), fresh.exclude, fresh.aiNotes, fresh.generated], ["2026-12-02T10:00:00.000Z", { pubmed: true, citations: true }, ["K2"], [], false, ""]);
});

test("records: card.topic through pico normalizeTopic, the search-log entry (探索, origin topic-wizard) and its notes", () => {
	let now = new Date("2026-12-02T10:00:00");
	let t = W.topicRecord({ topic: "運動介入對社區長者跌倒的成效", sources: ["ChatGPT（貼上回答）", "我加的"], query: "(a) AND (b)", edited: false, count: 120, bot: "created", now });
	let card = pico.normalizeCard({ p: "社區長者", topic: t });
	assert.deepEqual(card.topic, { text: "運動介入對社區長者跌倒的成效", sources: ["ChatGPT（貼上回答）", "我加的"], query: "(a) AND (b)", edited: false, count: 120, bot: "created", at: "2026-12-02" });
	assert.equal("topic" in pico.normalizeCard({ p: "x" }), false, "a card the wizard never touched keeps its shape");
	assert.equal(pico.normalizeTopic({ text: "x", count: "", bot: "deleted", at: "soon" }).count, null);
	let notes = W.logNotes({ topic: "運動介入對社區長者跌倒的成效", sources: ["ChatGPT（貼上回答）", "我加的"], mesh: ["Aged", "Exercise"], edited: true, bot: "updated" });
	assert.equal(notes, "研究主題精靈：運動介入對社區長者跌倒的成效｜關鍵字來源：ChatGPT（貼上回答）、我加的｜MeSH（NLM 查證）：Aged、Exercise｜檢索式：我改過｜每日 PubMed 機器人：已更新檢索式");
	let detail = { query: "(a) AND (b)", count: 120, translation: "a AND b" };
	let e = W.logEntry({ query: "(a) AND (b)", detail, notes, now });
	assert.deepEqual([e.status, e.origin, e.database, e.hits, e.translation, e.date], ["exploratory", "topic-wizard", "PubMed", 120, "a AND b", "2026-12-02"]);
	assert.equal(W.logEntry({ query: "(a) AND (c)", detail, now }).hits, null, "a count of another query is not this query's");
	let SL = require("../content/search-log.js");
	assert.equal(SL.normalizeEntry(e).origin, "topic-wizard");
	assert.equal(SL.normalizeEntry(e).status, "exploratory");
});

test("testView: the neutral count sentence by card type, the last 30 days, and the 檢索式體檢 skipped for ZotMax's own query", () => {
	let detail = { query: "q AND r", count: 1234, recentCount: 7, days: 30, translation: "", translationSet: [], lists: {}, warnings: ["找不到詞彙：xyz"] };
	let v = W.testView(detail, { type: "treatment", queryCheck: qc, qc, queryCheckView: pw.queryCheckView, generated: "q AND r" });
	assert.match(v.lines[0], /^PubMed 找到 1,234 篇。/);
	assert.equal(v.lines[1], "最近 30 天 PubMed 新收錄 7 篇：每日機器人每天查一次新收錄的文獻。");
	assert.equal(v.lines[2], "⚠️ 找不到詞彙：xyz");
	assert.deepEqual(v.check.lines, ["這是 ZotMax 產生的檢索式，不做體檢；你改過之後再測，就會檢查。"]);
	let edited = W.testView(detail, { type: "treatment", queryCheck: qc, qc, queryCheckView: pw.queryCheckView, generated: "q AND s" });
	assert.equal(edited.check.user, true);
	assert.equal(W.testView(detail, {}).check, null, "檢索式體檢 off");
	for (let l of [...v.lines, ...edited.check.lines]) assert.doesNotMatch(l, /太多|太少|不夠|錯誤/);
});

// Answers as Claude, ChatGPT and Grok write them for a Taiwanese nursing thesis topic
test("parseAnswer, real answers: 「P 族群」 table rows, commas inside brackets and quotes, a lone inverted MeSH heading, 「P – Population:」", () => {
	// Grok: a table whose first cells are 「P 族群」, a search string and a reference list after it
	let grok = W.parseAnswer(`| PICO 要素 | 中文關鍵字 | English Keywords | MeSH Terms |
|---|---|---|---|
| P 族群 | 加護病房病人、重症病人 | ICU patients; critically ill patients | Critical Illness; Intensive Care Units |
| I 介入 | 早期活動 | early mobilization | Early Ambulation |
| C 對照 | 常規照護 | usual care | — |
| O 結果 | 譫妄 | delirium | Delirium |

**Search string:** ("Critical Illness"[Mesh] OR "ICU patients"[tiab]) AND ("Early Ambulation"[Mesh])

References:
- Schweickert WD, et al. (2009). Lancet. https://doi.org/10.1016/S0140-6736(09)60658-9`);
	assert.deepEqual(words(grok.terms), ["p:加護病房病人", "p:重症病人", "p:ICU patients", "p:critically ill patients", "p:Critical Illness*", "p:Intensive Care Units*",
		"i:早期活動", "i:early mobilization", "i:Early Ambulation*", "c:常規照護", "c:usual care", "o:譫妄", "o:delirium*"]);
	// ChatGPT: 「生活品質 (quality of life, QoL)」 and quoted MeSH tags with an inverted heading
	let gpt = W.parseAnswer(`### 4. Outcome（結果）
* 再入院率 (readmission rate)
* 生活品質 (quality of life, QoL)
* **MeSH 主題詞**："Patient Readmission"[Mesh], "Diabetes Mellitus, Type 2"[Mesh], "Education, Nursing"[Mesh]`);
	assert.deepEqual(words(gpt.terms), ["o:再入院率", "o:readmission rate", "o:生活品質", "o:quality of life", "o:QoL",
		"o:Patient Readmission*", "o:Diabetes Mellitus, Type 2*", "o:Education, Nursing*"]);
	// The fixed format with one MeSH heading that has a comma (no 「;」 because there is only one)
	let fixed = W.parseAnswer("ZOTMAX-KEYWORDS\nP 中文: 第二型糖尿病病人\nP English: type 2 diabetes; T2DM\nP MeSH: Diabetes Mellitus, Type 2\nC 中文: 無（本研究不設對照）\nO MeSH: Glycated Hemoglobin, Self Care\nEND");
	assert.equal(fixed.format, "fixed");
	assert.deepEqual(words(fixed.terms), ["p:第二型糖尿病病人", "p:type 2 diabetes", "p:T2DM", "p:Diabetes Mellitus, Type 2*", "o:Glycated Hemoglobin*", "o:Self Care*"]);
	// 「P – Population:」 and 「Intervention / Exposure:」 are labels, not keywords
	let dashes = W.parseAnswer(`P – Population: 剖腹產產婦 (women after cesarean section)
**Intervention / Exposure:** 早期下床活動; early ambulation
C – Comparison: 傳統照護
O – Outcome: 疼痛 (pain)`);
	assert.deepEqual(words(dashes.terms), ["p:剖腹產產婦", "p:women after cesarean section", "i:早期下床活動", "i:early ambulation", "c:傳統照護", "o:疼痛", "o:pain"]);
});

test("parseAnswer, real answers: sub-headings 中文關鍵字／英文關鍵字, a fenced search string and a reference list; one-line list items then 「MeSH:」 → 未分要素; quoted phrases in a sentence", () => {
	let claude = W.parseAnswer(`### P 族群
**中文關鍵字**
- 失智症照顧者、家庭照顧者
**英文關鍵字**
- dementia caregivers; family caregivers
**MeSH**
- Caregivers

### O 結果
- 照顧負荷 caregiver burden
\`\`\`
("Caregivers"[Mesh] OR "family caregivers"[tiab]) AND ("Respite Care"[Mesh])
\`\`\`
References:
Zarit SH. Relatives of the impaired elderly: correlates of feelings of burden. Gerontologist. 1980.
Respite care for dementia carers`);
	assert.deepEqual(words(claude.terms), ["p:失智症照顧者", "p:家庭照顧者", "p:dementia caregivers", "p:family caregivers", "p:Caregivers*", "o:照顧負荷", "o:caregiver burden"]);
	let numbered = W.parseAnswer(`1. **P (Patient/Population)**: 乳癌化療病人 breast cancer patients
2. **I (Intervention)**: 正念減壓 mindfulness-based stress reduction (MBSR)
3. **O (Outcome)**: 焦慮、憂鬱 anxiety, depression

**MeSH:**
- Breast Neoplasms
- Mindfulness`);
	assert.deepEqual(words(numbered.terms), ["p:乳癌化療病人", "p:breast cancer patients", "i:正念減壓", "i:mindfulness-based stress reduction", "i:MBSR",
		"o:焦慮", "o:憂鬱", "o:anxiety", "o:depression", "x:Breast Neoplasms*", "x:Mindfulness*"]);
	let prose = W.parseAnswer(`**Keywords:** nurses, shift work
**Population:** Nurses working night shifts in Taiwan hospitals — you could use "night shift nurses", "nursing staff".
**Outcome:** sleep quality`);
	assert.deepEqual(words(prose.terms), ["x:nurses", "x:shift work", "p:night shift nurses", "p:nursing staff", "o:sleep quality"]);
	// Every word from an answer still starts unticked, 未分要素 included
	assert.ok(W.mergeTerms([], numbered.terms, "paste:chatgpt").list.every(t => !t.on));
});

test("addTyped: a word already in the list is ticked again and counted as such", () => {
	let base = W.mergeTerms([], [{ el: "p", t: "older adults" }], "paste:claude").list;
	let r = W.addTyped(base, "Older Adults", "p");
	assert.deepEqual([r.added, r.again, r.list[0].on], [0, 1, true]);
});

test("lookupMesh: 「\"word\"[MeSH Terms]」 first (a plain MeSH search lists newer text hits before the heading), then NLM's own mapping, then the plain hits", async () => {
	const SL = require("../content/search-links.js");
	const PW = require("../content/pubmed-watch.js");
	let MESH = {
		68015444: { ds_meshui: "D015444", ds_meshterms: ["Exercise", "Physical Exercise"] },
		68005239: { ds_meshui: "D005239", ds_meshterms: ["Fear"] },
		68000058: { ds_meshui: "D000058", ds_meshterms: ["Accidental Falls", "Falls"] },
		68065327: { ds_meshui: "D065327", ds_meshterms: ["Exercise Tolerance Test, Unrelated"] },
		68010359: { ds_meshui: "D010359", ds_meshterms: ["Patient Readmission"] },
	};
	let terms = [];
	let fetch = async (url) => {
		let p = new URL(url).searchParams;
		let body;
		if (/esummary/.test(url)) body = { result: Object.assign({ uids: p.get("id").split(",") }, Object.fromEntries(p.get("id").split(",").map(id => [id, MESH[id]]))) };
		else {
			let t = p.get("term");
			terms.push(t);
			let r = {
				'"exercise"[MeSH Terms]': { idlist: ["68015444"] },
				// A plain search: newer text hits first, never the heading itself
				exercise: { idlist: ["68065327"], querytranslation: '"exercise"[MeSH Terms] OR exercise[Text Word]' },
				"fear of falling": { idlist: [], querytranslation: '("fear"[MeSH Terms] OR fear of[Text Word]) AND ("accidental falls"[MeSH Terms] OR falling[Text Word])' },
				'"fear"[MeSH Terms] OR "accidental falls"[MeSH Terms]': { idlist: ["68005239", "68000058"] },
				readmission: { idlist: ["68010359"], querytranslation: "readmission[All Fields]" },
			}[t] || { idlist: [] };
			body = { esearchresult: Object.assign({ count: String(r.idlist.length) }, r) };
		}
		return { status: 200, ok: true, text: async () => JSON.stringify(body) };
	};
	let saved = globalThis.ZB;
	let savedFetch = PW.runtime.fetch;
	globalThis.ZB = { pubmedWatch: PW, searchLinks: SL };
	PW.runtime.fetch = fetch;
	try {
		let session = { ncbi: {}, throttle: { wait: async () => {} }, requests: [] };
		let ex = W.classifyMesh("exercise", await W.lookupMesh("exercise", session), true);
		assert.deepEqual([ex.status, ex.flag], ["heading", ""], "a real MeSH heading the AI named is not called fake");
		let fear = W.classifyMesh("fear of falling", await W.lookupMesh("fear of falling", session), true);
		assert.deepEqual([fear.status, fear.related.map(h => h.heading)], ["related", ["Fear", "Accidental Falls"]]);
		let re = W.classifyMesh("readmission", await W.lookupMesh("readmission", session), false);
		assert.deepEqual([re.status, re.related.map(h => h.heading)], ["related", ["Patient Readmission"]]);
		assert.deepEqual(terms, ['"exercise"[MeSH Terms]', '"fear of falling"[MeSH Terms]', "fear of falling", '"fear"[MeSH Terms] OR "accidental falls"[MeSH Terms]',
			'"readmission"[MeSH Terms]', "readmission"]);
		assert.deepEqual(W.meshMapped('"aged"[MeSH Terms] OR "Aged"[MeSH Terms] OR elderly[Text Word]'), ["aged"]);
	}
	finally {
		globalThis.ZB = saved;
		PW.runtime.fetch = savedFetch;
	}
});

test("the 查證 button: whenever a ticked English word has no answer (the first lookup, words ticked after it, lookups that failed); only those words are asked", () => {
	let list = W.addTyped([], "older adults; exercise*; tai chi", "p").list;
	let targets = W.meshTargets(list);
	// Nothing asked yet: every word
	assert.deepEqual(W.meshPending(targets, {}).map(t => t.t), ["older adults", "exercise*", "tai chi"]);
	assert.equal(W.lookupLabel(targets, {}), "到 NLM 查證 3 個英文詞（連到 NCBI）");
	// Answered (a truncated word is skipped, also an answer): no button
	let results = {
		"older adults": W.classifyMesh("older adults", [AGED], false),
		"exercise*": { status: "skipped", heading: null, related: [], text: "有截字（*），不查 MeSH。", flag: "" },
		"tai chi": W.classifyMesh("tai chi", [], false),
	};
	assert.deepEqual(W.meshPending(targets, results), []);
	assert.equal(W.lookupLabel(targets, results), "");
	// A word ticked after the lookup: only it, the earlier answers stay
	let more = W.addTyped(list, "qigong", "i").list;
	let t2 = W.meshTargets(more);
	assert.deepEqual(W.meshPending(t2, results).map(t => t.t), ["qigong"]);
	assert.equal(W.lookupLabel(t2, results), "查證新勾的詞：1 個英文詞（連到 NCBI）");
	// A lookup that failed is asked again
	let failed = Object.assign({}, results, { "tai chi": { status: "error", heading: null, related: [], text: "這次沒有查成（HTTP 500）", flag: "" } });
	assert.deepEqual(W.meshPending(targets, failed).map(t => t.t), ["tai chi"]);
	assert.equal(W.lookupLabel(targets, failed), "再查一次沒查成的 1 個英文詞（連到 NCBI）");
	assert.equal(W.lookupLabel(t2, failed), "查證新勾的詞：2 個英文詞（含 1 個上次沒查成的）（連到 NCBI）");
	// Every word failed the first time: 再查一次
	assert.equal(W.lookupLabel(W.meshTargets(W.addTyped([], "falls", "o").list), { falls: failed["tai chi"] }), "再查一次沒查成的 1 個英文詞（連到 NCBI）");
});

test("the card's caps in the wizard: ≤ 20 English and ≤ 10 Chinese words, ≤ 5 headings ticked per element, said in words; buildVocab then drops nothing", () => {
	assert.deepEqual(W.LIMITS, { zh: V.CAPS.zh, en: V.CAPS.en, mesh: V.CAPS.mesh });
	assert.deepEqual(W.LIMITS, { zh: 10, en: 20, mesh: 5 });
	let labels = { p: "P 族群", i: "I 介入", c: "C 對照", o: "O 結果" };
	// Typed words: the first 20 English words ticked, the rest listed unticked and named
	let en = Array.from({ length: 22 }, (_, i) => `word ${i + 1}`);
	let typed = W.addTyped([], en.join("; "), "p");
	assert.equal(typed.added, 22);
	assert.equal(typed.list.filter(t => t.on).length, 20);
	assert.deepEqual(typed.list.filter(t => !t.on).map(t => t.t), ["word 21", "word 22"]);
	assert.deepEqual(typed.over, [{ el: "p", kind: "en", t: "word 21" }, { el: "p", kind: "en", t: "word 22" }]);
	assert.equal(W.capMessage(typed.over, labels),
		"P 族群最多勾 20 個英文詞（PICO 問題卡的檢索詞表也只放 20 個）：「word 21」「word 22」沒有勾上；要用的話，先取消勾選同一要素的另一個英文詞。");
	// Chinese words count on their own (10); other elements have their own room
	let zhWords = Array.from({ length: 11 }, (_, i) => `詞語${"一二三四五六七八九十甲"[i]}`).join("；");
	let zh = W.addTyped(W.addTyped([], en.slice(0, 20).join("; "), "o").list, zhWords, "c");
	assert.deepEqual(zh.over.map(o => [o.el, o.kind, o.t]), [["c", "zh", "詞語甲"]]);
	// The list has room for a full element (20 English and 10 中文 words); the 31st word is left out and named
	assert.equal(W.MAX_PER_ELEMENT, 30);
	let full = W.addTyped(W.addTyped([], en.slice(0, 20).join("; "), "p").list, zhWords, "p");
	assert.deepEqual([full.list.filter(t => t.on).length, full.over, full.noRoom], [30, [], ["詞語甲"]]);
	assert.deepEqual(W.addTyped(zh.list, "tai chi", "i").over, []);
	// A word already listed but unticked is not ticked again past the cap
	let again = W.addTyped(typed.list, "word 21", "p");
	assert.deepEqual([again.again, again.list.find(t => t.t === "word 21").on, again.over.length], [1, false, 1]);
	// A full list (MAX_PER_ELEMENT) leaves a typed word out, and says so
	// Ticks from the dialog: the earlier 20 stay, the one just ticked is undone and named
	let ticked21 = W.applyTicks(typed.list, { [typed.list[20].id]: true });
	let capped = W.capTicks(ticked21, typed.list);
	assert.equal(capped.list.filter(t => t.on && t.el === "p" && t.lang === "en").length, 20);
	assert.deepEqual(capped.over, [{ el: "p", kind: "en", t: "word 21" }]);
	assert.equal(capped.list.find(t => t.t === "word 1").on, true, "an earlier tick is kept");
	// A word moved into a full element is the one undone
	let other = W.addTyped(typed.list, "walking", "i").list;
	let moved = W.capTicks(W.applyTicks(other, {}, { [other.at(-1).id]: "p" }), other);
	assert.deepEqual(moved.over, [{ el: "p", kind: "en", t: "walking" }]);
	assert.deepEqual(W.capTicks(typed.list, typed.list).over, [], "within the caps: nothing undone");
	// Headings: ≤ 5 per element; the one just ticked is undone, earlier picks stay
	let six = ["Aged", "Frail Elderly", "Aged, 80 and over", "Independent Living", "Nursing Homes", "Homebound Persons"].map((h, i) => ({ uid: `6800000${i}`, ui: `D00000${i}`, heading: h, entryTerms: [] }));
	let words6 = W.addTyped([], six.map((_, i) => `older people ${i}`).join("; "), "p").list;
	let results = Object.fromEntries(W.meshTargets(words6).map((t, i) => [t.key, W.classifyMesh(t.t, [six[i]], false)]));
	let before = { headings: Object.fromEntries(six.slice(0, 5).map(h => [W.pickKey("p", h), true])), entries: {} };
	let after = { headings: Object.assign({}, before.headings, { [W.pickKey("p", six[5])]: true }), entries: {} };
	let cp = W.capPicks(words6, results, after, before);
	assert.deepEqual(cp.over, [{ el: "p", kind: "mesh", t: "Homebound Persons" }]);
	assert.equal(W.pickedHeadings(words6, results, cp.picks).length, 5);
	assert.equal(W.capMessage(cp.over, labels),
		"P 族群最多勾 5 個 MeSH 主題詞（PICO 問題卡的檢索詞表也只放 5 個）：「Homebound Persons」沒有勾上；要用的話，先取消勾選同一要素的另一個 MeSH 主題詞。");
	// Within the caps the card gets every ticked word and heading: nothing is dropped between the wizard and the card
	let v = W.buildVocab(capped.list, results, cp.picks);
	assert.equal(v.p.en.length, 20);
	assert.deepEqual(W.buildVocab(words6, results, cp.picks).p.mesh.map(h => h.heading), six.slice(0, 5).map(h => h.heading));
	// More than MAX_MESH_TERMS ticked English words: the rest are named, not looked up
	let many = W.addTyped(W.addTyped([], en.slice(0, 20).join("; "), "p").list, "tai chi; qigong", "i").list;
	assert.equal(W.meshTargets(many).length, W.MAX_MESH_TERMS);
	assert.deepEqual(W.meshBeyond(many), ["tai chi", "qigong"]);
	// An answer longer than the list holds: the words left out are counted
	assert.equal(W.mergeTerms([], Array.from({ length: 30 }, (_, i) => ({ el: "o", t: `outcome ${i}` })), "paste:grok").full, 30 - W.MAX_PER_ELEMENT);
});

test("mergeLeft / cardLeftLine: words the card has no room for (its own words fill the element) are named before and after recording", () => {
	let card = { p: { zh: [], en: Array.from({ length: 19 }, (_, i) => ({ t: `card word ${i}`, src: "card", on: true })), mesh: [], cinahl: [] } };
	let list = W.addTyped([], "older adults; elderly; seniors", "p").list;
	let built = W.buildVocab(list, {}, {});
	let left = W.mergeLeft(card, built);
	assert.deepEqual(left, [{ el: "p", kind: "en", t: "elderly" }, { el: "p", kind: "en", t: "seniors" }]);
	let labels = { p: "P 族群", i: "I 介入", c: "C 對照", o: "O 結果" };
	assert.equal(W.cardLeftLine(left, labels), "PICO 問題卡的檢索詞表每個要素最多放 10 個中文詞、20 個英文詞、5 個 MeSH 主題詞，卡片原本的詞已經佔滿：P 族群的英文詞「elderly」「seniors」不會加進卡片（檢索式和機器人照樣用它們）。");
	assert.match(W.cardLeftLine(left, labels, true), /「seniors」沒有加進卡片/);
	assert.deepEqual(W.mergeLeft(null, built), [], "an empty card has room");
	assert.equal(W.cardLeftLine([], labels), "");
	// A word the card already has (ticked or not) needs no room
	let has = { p: { zh: [], en: Array.from({ length: 20 }, (_, i) => ({ t: i ? `card word ${i}` : "Older Adults", src: "card", on: false })), mesh: [], cinahl: [] } };
	assert.deepEqual(W.mergeLeft(has, W.buildVocab(W.addTyped([], "older adults", "p").list, {}, {})), []);
});
