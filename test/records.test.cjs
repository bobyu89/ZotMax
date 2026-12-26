// content/records.js: the Markdown records that ZotMax in Zotero and the Obsidian plugin share.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../content/records.js");
const core = require("../content/core.js");
const { sampleItem, AI_MD } = require("./fixtures.cjs");

const TIME = new Date(2026, 11, 26, 9, 30).getTime();
const EVIDENCE = {
	id: "11111111-aaaa-4bbb-8ccc-222222222222", type: "evidence", project: "library/collections/COL1", name: "碩論/跌倒", time: TIME,
	text: "運動組跌倒少三成，p < .05，OR = 1.2\n只看住院病人，不能推到社區", next: "找社區的研究",
	source: "library/ABCD1234", paper: "Chen 與 Smith（2024）", page: "5", annotation: "ANN00001",
	uri: "zotero://open-pdf/library/items/PDF00001?page=5&annotation=ANN00001", quote: "Falls decreased by 30%",
};

test("an evidence note reads as a note: the sentence first, as typed; then the quote, one link back, the step", () => {
	let text = R.note(EVIDENCE, { lang: "zh-TW", literature: "Zotero/10 文獻/chen2024.md" });
	assert.equal(R.split(text).body, [
		"", "運動組跌倒少三成，p < .05，OR = 1.2", "只看住院病人，不能推到社區", "", "> Falls decreased by 30%", "",
		"[Chen 與 Smith（2024），第 5 頁](zotero://open-pdf/library/items/PDF00001?page=5&annotation=ANN00001) · [[Zotero/10 文獻/chen2024|文獻筆記]]",
		"", "- [ ] 找社區的研究", "",
	].join("\n"));
	let r = R.parse(text);
	assert.equal(r.text, EVIDENCE.text);
	assert.deepEqual(r.steps, [{ text: "找社區的研究", done: false }]);
	assert.deepEqual([r.id, r.type, r.project, r.name, r.time, r.source, r.annotation, r.quote],
		[EVIDENCE.id, "evidence", EVIDENCE.project, EVIDENCE.name, TIME, EVIDENCE.source, "ANN00001", EVIDENCE.quote]);
	assert.match(text, /^zm_label: "證據摘記"$/m);
	let en = R.note(EVIDENCE, { lang: "en-US" });
	assert.match(en, /^zm_label: "Evidence note"$/m);
	assert.match(R.split(en).body, /, p\. 5\]\(zotero:/);
});

test("text can't change the note: headings, embeds, links, HTML, tasks and comments stay text, and come back unchanged", () => {
	for (let text of ["# 標題\n> 引用\n---", "![[秘密]] 和 [[連結]]", "<script>alert(1)</script><img src=x>", "- [ ] 不是下一步\n- 一般的清單", "%% 註解 %% `code` \\* 100%",
		"```\ncode\n```", "| a | b |", "OR = 1.2 [0.7~0.8] n_1 *重要*", "第一句\n--\n第二句\n=\n第三句\n-", "費用\n$$\n沒關"]) {
		for (let field of ["text", "quote"]) {
			let file = R.note(Object.assign({}, EVIDENCE, { next: "" }, { [field]: text }), { lang: "zh-TW" });
			let r = R.parse(file);
			assert.equal(field === "text" ? r.text : r.quote, field === "text" ? text : R.flat(text));
			assert.deepEqual(r.steps, [], text);
			let body = R.split(file).body;
			assert.doesNotMatch(body.replace(/\\[[!<%]/g, ""), /!\[\[|(?<!\])<script|(?<!\\)<img|%%/, text);
			// A line of only - or = under a sentence would turn that sentence into a heading; an open $$ takes in the rest of the note
			assert.doesNotMatch(body, /^[ \t]*(-+|=+|\$\$)$/m, text);
		}
	}
	assert.throws(() => R.note(Object.assign({}, EVIDENCE, { uri: "javascript:alert(1)" })), /Invalid link/);
	assert.throws(() => R.note(Object.assign({}, EVIDENCE, { project: "../x" })), /Invalid project/);
	assert.throws(() => R.note(Object.assign({}, EVIDENCE, { source: "a/b/c" })), /Invalid paper/);
	assert.throws(() => R.note(Object.assign({}, EVIDENCE, { text: " \n " })), /Empty record/);
});

test("the body counts: an edited sentence, a ticked or added step, and properties rewritten by Obsidian", () => {
	let file = R.note(EVIDENCE, { lang: "zh-TW" });
	let edited = file.replace("\n運動組跌倒少三成", "\n運動組跌倒少兩成").replace("- [ ]", "- [x]") + "\n我自己加的一段\n\n- [ ] 再問圖書館\n";
	let r = R.parse(edited);
	assert.match(r.text, /^運動組跌倒少兩成/);
	assert.deepEqual(r.steps, [{ text: "找社區的研究", done: true }, { text: "再問圖書館", done: false }]);
	let yaml = `---\nzm_version: 1\nzm_id: ${EVIDENCE.id}\nzm_type: next\nzm_time: ${TIME}\nzm_project: library/collections/COL1\nzm_name: 'Lee''s: table'\nzm_text: >-\n  寫信\n  問圖書館\ntags:\n  - 我的\nzm_refs:\n  - support:11111111\n---\n`;
	r = R.parse(yaml);
	assert.deepEqual([r.name, r.text, r.refs], ["Lee's: table", "寫信 問圖書館", [{ role: "support", id: "11111111" }]]);
	assert.equal(R.parse("---\ntitle: x\n---\nhello"), null);
	assert.equal(R.parse("hello"), null);
	assert.deepEqual(R.parse(file.replace("zm_version: 1", "zm_version: 2")), { id: EVIDENCE.id, newer: true });
});

test("a next step is a task line, so any Markdown app can finish it; tick() changes that line only", () => {
	let file = R.note({ id: "next-0001", type: "next", project: "local-abcd", name: "我的碩論", time: TIME, text: "寫信問\n圖書館" }, { lang: "zh-TW" });
	assert.match(file, /\n- \[ \] 寫信問 圖書館\n$/);
	assert.equal(R.parse(file).text, "寫信問 圖書館");
	let done = R.tick(file, "寫信問 圖書館");
	assert.equal(done, file.replace("- [ ]", "- [x]"));
	assert.equal(R.tick(done, "寫信問 圖書館", false), file);
	assert.equal(R.tick(file, "別的事"), file);
	let rows = [file, done].map(R.parse);
	assert.equal(R.openSteps(rows).length, 1);
});

test("reword() changes that open step only, also a second one; a next step's own sentence keeps its copy", () => {
	let next = R.note({ id: "next-1234", type: "next", project: EVIDENCE.project, name: "跌倒", time: TIME, text: "寫信問圖書館" }, { lang: "zh-TW" });
	let fresh = R.reword(next, "寫信問圖書館", "問 [[圖書館]]");
	assert.equal(R.parse(fresh).text, "問 [[圖書館]]");
	assert.equal(R.properties(R.split(fresh).fm).zm_text, "問 [[圖書館]]");
	assert.equal(R.split(fresh).body, R.split(next).body.replace("寫信問圖書館", "問 \\[\\[圖書館]]"));
	let two = `${R.note(EVIDENCE, { lang: "zh-TW" })}- [ ] 第二步\n- [x] 做過的\n`;
	assert.equal(R.reword(two, "第二步", "改成這樣"), two.replace("第二步", "改成這樣"));
	assert.equal(R.reword(two, "做過的", "x"), two, "a finished step stays as it is");
	assert.equal(R.reword(two, "沒有這一步", "x"), two);
	assert.throws(() => R.reword(two, "第二步", "  "), /Empty/);
});

test("a claim names its evidence with a role; revise() keeps what the student added", () => {
	let links = [
		{ role: "support", id: EVIDENCE.id, path: "ZotMax/Records/2026-12-26 運動組跌倒少三成.md", text: "運動組跌倒少三成 [x]|y", paper: "Chen 與 Smith（2024）" },
		{ role: "different", id: "22222222", path: "ZotMax/Records/b.md", text: "社區", paper: "" },
	];
	let claim = { id: "claim-0001", type: "claim", project: "library/collections/COL1", name: "跌倒", time: TIME, text: "住院病人的運動可能減少跌倒" };
	assert.throws(() => R.note(claim), /needs evidence/);
	let file = R.note(claim, { lang: "zh-TW", links });
	assert.match(file, /\n- 支持：\[\[ZotMax\/Records\/2026-12-26 運動組跌倒少三成\|運動組跌倒少三成 x y\]\] · Chen 與 Smith（2024）\n- 不能比較：\[\[ZotMax\/Records\/b\|社區\]\]\n$/);
	assert.deepEqual(R.parse(file).refs, [{ role: "support", id: EVIDENCE.id }, { role: "different", id: "22222222" }]);
	assert.equal(R.parse(file).text, claim.text);

	let mine = file.replace("---\n\n", "status: 我的屬性\n---\n\n") + "\n老師說要再找兩篇\n";
	let next = R.revise(mine, { text: "只有住院病人", next: "再找兩篇", links: [links[1]], project: "library/collections/COL2", name: "碩論/跌倒" }, { lang: "en-US" });
	let r = R.parse(next);
	assert.deepEqual([r.text, r.project, r.name, r.refs, r.steps], ["只有住院病人", "library/collections/COL2", "碩論/跌倒", [{ role: "different", id: "22222222" }], [{ text: "再找兩篇", done: false }]]);
	assert.match(next, /老師說要再找兩篇/);
	assert.match(next, /^status: 我的屬性$/m);
	assert.match(next, /\n- Not comparable: \[\[/);
	assert.doesNotMatch(next, /支持：/);
	assert.equal(R.revise(file, {}), file);
	// What the student wrote behind the evidence stays, also when Obsidian shortened the link; new evidence comes below
	let noted = file.replace("|社區]]", "|社區]]，只當背景").replace("[[ZotMax/Records/b|", "[[b|") + "\n別的\n";
	let kept = R.revise(noted, { links: [{ role: "support", id: "33333333", path: "ZotMax/Records/c.md", text: "新的" }, { ...links[1], role: "indirect" }] }, { lang: "zh-TW" });
	assert.equal(R.split(kept).body, "\n住院病人的運動可能減少跌倒\n\n- 間接：[[ZotMax/Records/b|社區]]，只當背景\n- 支持：[[ZotMax/Records/c|新的]]\n\n別的\n");
	assert.deepEqual(R.parse(kept).refs.map(x => x.id), ["33333333", "22222222"]);
	// A link the student wrote in a line they leave as it is stays a link
	let linked = file.replace(/(---\n\n)/, "$1參考 [[Chen 2024]] 的 **表 2**\n");
	assert.notEqual(linked, file);
	let sentence = R.parse(linked).text;
	assert.match(sentence, /^參考 \[\[Chen 2024\]\] 的 \*\*表 2\*\*\n/);
	assert.match(R.revise(linked, { text: `我再${sentence}，和 [[別篇]]` }), /\n我再參考 \[\[Chen 2024\]\] 的 \*\*表 2\*\*\n[^]*，和 \\\[\\\[別篇\]\]/);
	assert.match(R.revise(linked, { text: `${sentence}\n多一行` }), /\n參考 \[\[Chen 2024\]\] 的 \*\*表 2\*\*\n[^]*\n多一行\n/);
	assert.throws(() => R.revise(file.replace("zm_version: 1", "zm_version: 9"), { text: "x" }), /can change/);
	// The step of an evidence note: changed, then removed
	let ev = R.revise(R.note(EVIDENCE, { lang: "zh-TW" }), { next: "問老師" });
	assert.deepEqual(R.parse(ev).steps, [{ text: "問老師", done: false }]);
	assert.deepEqual(R.parse(R.revise(ev, { next: "" })).steps, []);
	assert.equal(R.parse(R.revise(ev, { reviewed: "2026-12-26" })).reviewed, "2026-12-26");
});

test("passage(): a highlight of ZotMax's own note, selected in the source or in the reading view, becomes plain text", () => {
	let note = core.buildObsidianNote(null, sampleItem(), { aiMarkdown: AI_MD, layout: "board" });
	let line = note.split("\n").find(l => /^> > - ==.*open-pdf/.test(l));
	assert.deepEqual(R.passage(line), { quote: "Falls decreased by 30%", uri: "zotero://open-pdf/library/items/PDF00001?page=5&annotation=ANN00001", page: "5" });
	assert.deepEqual(R.passage("🟡Falls decreased by 30% · p. 5"), { quote: "Falls decreased by 30%", uri: "", page: "5" });
	assert.deepEqual(R.passage("> [!quote] 🟡 重要發現（1）\n> 第一句\n> 第二句 [[x|連結]]"), { quote: "第一句\n第二句 連結", uri: "", page: "" });
	assert.equal(R.passage("p < .05 [0.7, 0.8]").quote, "p < .05 [0.7, 0.8]");
	// The whole item: neither the meaning of the colour nor the student's comment is the paper's text
	let classic = core.buildObsidianNote(null, sampleItem(), { aiMarkdown: AI_MD, layout: "classic" }).split("\n");
	assert.equal(R.passage(classic.find(l => /== 重要發現 · \[p/.test(l))).quote, "Falls decreased by 30%");
	let at = classic.findIndex(l => /💬 key result/.test(l));
	assert.equal(R.passage(classic.slice(at - 1, at + 3).join("\n")).quote, "Falls decreased by 30%");
	assert.equal(R.passage([...classic.slice(at - 1, at + 3), "> - ==🟡Second== · [p. 6](zotero://open-pdf/library/items/PDF00001?page=6)"].join("\n")).quote, "Falls decreased by 30%\nSecond");
	// An underline, tags, a passage that begins or ends inside a highlight, colours in the middle of a full text
	let link = "[p. 5](zotero://open-pdf/library/items/PDF00001?page=5)";
	assert.equal(R.passage(`- 🟡 <u>CO<sub>2</sub> fell</u> · ${link}\n  #方法`).quote, "CO2 fell");
	assert.equal(R.passage("==🔵Falls decr").quote, "Falls decr");
	assert.equal(R.passage(`by 30%== · ${link}`).quote, "by 30%");
	assert.equal(R.passage("Twelve weeks. ==🟡Falls fell== after that, if a == b.").quote, "Twelve weeks. Falls fell after that, if a == b.");
	assert.equal(R.passage("Twelve weeks. 🟡Falls fell after that.").quote, "Twelve weeks. Falls fell after that.");
	assert.equal(R.passage(`- 🟣 *[圖片註記]* · ${link}\n  💬 我的`).quote, "", "a picture has no words to quote");
	assert.equal(R.passage("🟣 [Image annotation] · p. 5").quote, "");
	assert.equal(R.passage("[Table 2]").quote, "[Table 2]");
});

test("file names say what is inside and work on Windows; citations in both languages", () => {
	assert.equal(R.fileName(EVIDENCE), "2026-12-26 運動組跌倒少三成，p .05，OR = 1.2");
	assert.equal(R.fileName({ time: TIME, text: "a/b: c? [[d]]..." }), "2026-12-26 a b c d");
	assert.equal(R.fileName({ time: TIME, text: "???" }), "2026-12-26");
	assert.equal([...R.fileName({ time: TIME, text: "😀".repeat(40) })].length, 11 + 24);
	assert.equal(R.fileName({ time: TIME, text: "Exercise probably reduces falls in hospital, but not yet at home" }), "2026-12-26 Exercise probably reduces falls in hospital, but");
	assert.deepEqual([["Chen, Mei"], ["Chen, Mei", "Smith, John"], ["陳美玲", "林大明", "王小明"], []].map(a => R.cite(a, 2024, "zh-TW")),
		["Chen（2024）", "Chen 與 Smith（2024）", "陳美玲 等（2024）", ""]);
	assert.equal(R.cite(["Chen, Mei", "Smith, John", "Li, X"], "", "en-US"), "Chen et al. (n.d.)");
});

test("projects: one line each, sub-collections belong to the project, duplicates of a record are one row", () => {
	let list = [
		{ key: "library/collections/B", name: "碩論/跌倒", parent: "library/collections/A" },
		{ key: "library/collections/A", name: "碩論", parent: "" },
		{ key: "library/collections/C", name: "碩論/跌倒/衛教", parent: "library/collections/B" },
		{ key: "groups/12/collections/A", name: "碩論" },
	];
	let text = R.projectsText(list);
	assert.equal(text, R.projectsText(list.slice().reverse()));
	assert.equal(text.split("\n").length, 7);
	let back = R.parseProjects(text);
	assert.equal(back.length, 4);
	assert.deepEqual([...R.family("library/collections/A", back)].sort(), ["library/collections/A", "library/collections/B", "library/collections/C"]);
	assert.deepEqual([...R.family("library/collections/C", back)], ["library/collections/C"]);
	assert.deepEqual([...R.family("x", [{ key: "x", parent: "y" }, { key: "y", parent: "x" }])].sort(), ["x", "y"]);
	assert.deepEqual(R.parseProjects("not json"), []);
	assert.deepEqual(R.unique([{ id: "a", time: 1 }, { id: "a", time: 2 }, { id: "b", time: 1 }]).map(r => [r.id, r.time, (r.copies || []).length]), [["a", 2, 1], ["b", 1, 0]]);
});

test("lines that Markdown would hide or take for ZotMax's own stay text; only [ ] and [x] are steps; pictures survive an edit", () => {
	for (let text of ["運動組跌倒少三成。\n[限制]: 只看住院病人", "[^1]: 註腳", "跌倒少三成。\n[Chen, 2024, p. 5](zotero://open-pdf/library/items/A?page=5) 也這樣說\n但只看住院病人。"]) {
		let file = R.note({ type: "idea", id: EVIDENCE.id, project: EVIDENCE.project, name: EVIDENCE.name, time: 1, text }, { lang: "zh-TW" });
		assert.equal(R.parse(file).text, text);
		assert.doesNotMatch(file.split("---\n").at(-1), /^\[[^\]\n]+\](:|\(zotero:)/m);
	}
	let file = R.note({ type: "idea", id: EVIDENCE.id, project: EVIDENCE.project, name: EVIDENCE.name, time: 1, text: "想法" }, { lang: "zh-TW" });
	let steps = R.parse(file + "\n- [-] 不做了\n- [1] Chen 2024\n- [ ] 查附錄\n- [x] 寄信\n").steps;
	assert.deepEqual(steps.map(s => [s.text, s.done]), [["查附錄", false], ["寄信", true]]);
	// The student added a picture and a mark in Obsidian; then edits the sentence in the panel
	let rich = file.replace(/^想法$/m, "看 ![[表1.png]]，<mark>重點</mark>");
	assert.notEqual(rich, file);
	assert.match(R.revise(rich, { text: "先看 ![[表1.png]]，<mark>重點</mark>" }, { lang: "zh-TW" }), /^先看 !\[\[表1\.png\]\]，<mark>重點<\/mark>$/m);
});
