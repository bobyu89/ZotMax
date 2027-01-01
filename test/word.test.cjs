// obsidian/word.cjs: a draft as a Word file. The words of the citations are compared with citeproc-js, the engine of
// Zotero's Word plugin, running ZotMax's own Word style; the fields with what Zotero's plugin reads.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const CSL = require("citeproc");
const Word = require("../obsidian/word.cjs");
const readZip = require("./read-zip.cjs");

const ROOT = path.join(__dirname, "..");
const date = year => ({ "date-parts": [[year]] });
const en = (key, title, names, year, more = {}) => ({ key: `library/${key}`, csl: Object.assign({ type: "article-journal", language: "en", title, author: names.map(([family, given]) => ({ family, given })), issued: year ? date(year) : undefined }, more) });
const zh = (key, title, names, year, more = {}) => ({ key: `library/${key}`, csl: Object.assign({ type: "article-journal", language: "zh-TW", title, author: names.map(literal => ({ literal })), issued: year ? date(year) : undefined }, more) });
const LIBRARY = {
	chen2024: en("CHEN2024", "One", [["Chen", "Ann"]], 2024, { "container-title": "Journal of Advanced Nursing" }),
	chen2024b: en("CHEN2025", "Two", [["Chen", "Ann"]], 2024),
	chen2021: en("CHEN2021", "Three", [["Chen", "Ann"]], 2021),
	lee2022: en("LEE22222", "Alarms", [["Lee", "Bo"], ["Smith", "Cy"]], 2022),
	wu2022: en("WU222222", "Sleep", [["Wu", "Bo"], ["Smith", "Cy"], ["Xu", "Di"]], 2022),
	vandam2020: en("VANDAM20", "Dikes", [], 2020, { author: [{ family: "Dam", given: "E.", "non-dropping-particle": "van" }] }),
	who2021: en("WHQ22222", "Falls", [], 2021, { author: [{ literal: "World Health Organization" }] }),
	"陳2023社區長者": zh("CHEN2023", "一", ["陳美玲"], 2023),
	wang2023: zh("WANG2023", "二", ["王小明", "林小華"], 2023),
	zhang2020: zh("ZHANG222", "三", ["張三", "林小華", "李四"], 2020),
	nodate: zh("NQDATE22", "跌倒防制指引", ["衛生福利部"], null),
	// No author: by title
	...Object.fromEntries([
		["zhArticle", "跌倒年報", "article-journal", "護理雜誌"], ["zhSite", "跌倒統計", "webpage", "衛福部"], ["zhReport", "跌倒報告", "report"], ["zhBook", "跌倒全書", "book"], ["zhNews", "跌倒新聞", "article-newspaper", "聯合報"], ["zhChapter", "跌倒一章", "chapter", "護理學"],
	].map(([key, title, type, container]) => [key, zh(key.toUpperCase().slice(0, 8), title, [], 2020, Object.assign({ type }, container && { "container-title": container }))])),
	frSite: { ...en("FRSITE01", "Prévention des chutes chez les aînés", [], 2020, { type: "webpage" }), },
	...Object.fromEntries([
		["enSite", "Annual report on falls: a long subtitle", "webpage"], ["enArticle", "Falls in the elderly: what is new in ICU care", "article-journal", "Lancet"], ["enReport", "The state-of-the-art in nursing from 1990 to 2020", "report"], ["enBook", "Is falling over? yes and no", "book"], ["enUp", "How to stand up", "book"], ["enFor", "What is it for?", "webpage"], ["enSlash", "Patient/family education", "report"],
		["enNews", "Care of the iPhone-using patient with COVID-19 and a/b testing", "article-newspaper", "Times"], ["enEntry", "Falls up and out via the stairs of a house", "entry-encyclopedia", "Wiki"],
	].map(([key, title, type, container]) => [key, en(key.toUpperCase().slice(0, 8), title, [], 2020, Object.assign({ type }, container && { "container-title": container }))])),
};
const find = key => LIBRARY[key] || null;
const has = key => !!find(key);

function engine(ids, style = "apa-7-zh-tw.csl") {
	let byId = Object.fromEntries(Object.entries(LIBRARY).map(([id, r]) => [id, Object.assign({}, r.csl, { id })]));
	let locale = l => fs.readFileSync(path.join(__dirname, "fixtures", "csl-locales", /^zh/.test(l) ? "locales-zh-TW.xml" : "locales-en-US.xml"), "utf8");
	let e = new CSL.Engine({ retrieveLocale: locale, retrieveItem: id => byId[id] }, fs.readFileSync(path.join(ROOT, "content", "styles", style), "utf8"), "en-US");
	e.setOutputFormat("text");
	e.updateItems(ids);
	return e;
}

/** What is in the file: { files, doc, text, fields }. */
function open(data) {
	let files = readZip(Buffer.from(data));
	let { window } = new JSDOM("");
	let parse = (name) => {
		let doc = new window.DOMParser().parseFromString(files[name].toString("utf8"), "application/xml");
		assert.equal(doc.getElementsByTagName("parsererror").length, 0, name);
		return doc;
	};
	for (let name of Object.keys(files)) if (/\.(?:xml|rels)$/.test(name)) parse(name);
	let doc = parse("word/document.xml");
	let text = [...doc.getElementsByTagName("w:p")].map(p => ({
		style: (p.getElementsByTagName("w:pStyle")[0] || { getAttribute: () => "" }).getAttribute("w:val"),
		text: [...p.getElementsByTagName("*")].map(n => (n.tagName === "w:t" ? n.textContent : n.tagName === "w:br" ? "\n" : "")).join(""),
	}));
	// Field results, by Word's rule: between "separate" and "end"
	let fields = [];
	let now = null;
	for (let n of doc.getElementsByTagName("*")) {
		if (n.tagName === "w:fldChar") {
			let type = n.getAttribute("w:fldCharType");
			if (type === "begin") now = { code: "", text: "", part: "code" };
			else if (type === "separate") now.part = "text";
			else {
				fields.push(now);
				now = null;
			}
		}
		else if (now && n.tagName === "w:instrText") now.code += n.textContent;
		else if (now && now.part === "text" && n.tagName === "w:t") now.text += n.textContent;
	}
	assert.equal(now, null, "every field is closed");
	return { files, parse, doc, text, fields };
}
const make = (markdown, options = {}) => {
	let result = Word.build(Object.assign({ markdown, find, lang: "zh-TW" }, options));
	return Object.assign(result, open(result.data));
};
const citationOf = f => JSON.parse(/^ ADDIN ZOTERO_ITEM CSL_CITATION (.*) $/.exec(f.code)[1]);

test("citations as Pandoc writes them, in English and Chinese sentences", () => {
	let read = text => Word.citations(text, has).map(c => [text.slice(c.at, c.end), c.narrative, c.items.map(i => [i.key, i.label, i.locator, i.prefix, i.suffix, i.hideAuthor])]);
	assert.deepEqual(read("Falls [@chen2024, p. 5-7]."), [["[@chen2024, p. 5-7]", false, [["chen2024", "page", "5-7", "", "", false]]]]);
	assert.deepEqual(read("跌倒減少[見 @chen2024，頁 5；@陳2023社區長者, 第 3 頁]。"), [["[見 @chen2024，頁 5；@陳2023社區長者, 第 3 頁]", false, [["chen2024", "page", "5", "見", "", false], ["陳2023社區長者", "page", "3", "", "", false]]]]);
	assert.deepEqual(read("[-@chen2024] and [see @lee2022, pp. 3, 9 for a review]").map(c => c[2][0]), [["chen2024", "", "", "", "", true], ["lee2022", "page", "3, 9", "see ", " for a review", false]]);
	// A narrative one ends with the key: punctuation and Chinese after it are the sentence's
	assert.deepEqual(read("@wang2023指出，@chen2024: see @陳2023社區長者的研究。").map(c => c[0]), ["@wang2023", "@chen2024", "@陳2023社區長者"]);
	assert.deepEqual(read("@wang2023 [p. 12] 指出"), [["@wang2023 [p. 12]", true, [["wang2023", "page", "12", "", "", false]]]]);
	assert.deepEqual(read("@{chen2024}x"), [["@{chen2024}", true, [["chen2024", "", "", "", "", false]]]]);
	assert.deepEqual(read("[@chen2024, in 2019]")[0][2], [["chen2024", "", "", "", ", in 2019", false]]);
	assert.deepEqual(read("[@chen2024, para. 4; @wang2023，第 2 章]")[0][2].map(i => i.slice(1, 3)), [["paragraph", "4"], ["page", "2"]]);
	// Not citations
	for (let text of ["me@chen2024.org", "[me@mail.com](mailto:me@mail.com)", "\\@chen2024", "[a link about @chen2024](https://x.y)"]) assert.deepEqual(read(text).filter(c => !c[1]), [], text);
	assert.deepEqual(read("me@chen2024.org"), []);
	// An unknown key is returned as far as it can be one
	assert.deepEqual(read("[@nobody2020] @nobody2020指出").map(c => c[2][0][0]), ["nobody2020", "nobody2020"]);
});

test("the words of a citation are those of Zotero's Word plugin with ZotMax's style", () => {
	let rows = [
		"@chen2024, p. 5", "@chen2024, p. 5-7", "@lee2022", "@wu2022, pp. 5, 9", "@who2021", "@vandam2020", "@陳2023社區長者, p. 5", "@陳2023社區長者，頁 5-7", "@wang2023", "@zhang2020, 5", "@nodate",
		"@陳2023社區長者, p. 5; @lee2022, p. 3", "@lee2022; @陳2023社區長者", "@陳2023社區長者; @wang2023; @wu2022", "@wu2022; @lee2022", "@chen2024; @chen2021", "@chen2024, p. 3; @chen2021",
		"-@chen2024, p. 5", "-@陳2023社區長者, p. 5", "見 @陳2023社區長者, p. 5", "see @chen2024, p. 5", "@chen2024 for a review", "@chen2024, para. 4", "@wang2023, para. 4", "@chen2024, chap. 2", "@wang2023, chap. 2",
		...Object.keys(LIBRARY).filter(k => /^(?:zh|en|fr)[A-Z]/.test(k)).map(k => `@${k}, p. 5`), "@zhSite; @zhArticle", "@enBook; @enArticle",
	];
	for (let row of rows) {
		let { items } = Word.citations(`[${row}]`, has)[0];
		let cluster = items.map(i => Object.assign({ id: i.key }, i.locator && { locator: i.locator, label: i.label }, i.prefix && { prefix: i.prefix }, i.suffix && { suffix: i.suffix }, i.hideAuthor && { "suppress-author": true }));
		for (let style of ["apa-7-zh-tw.csl", "apa-7-zh-tw-twna.csl"]) {
			assert.equal(Word.inText(items.map(i => Object.assign({}, i, { reference: find(i.key) }))), engine(items.map(i => i.key), style).makeCitationCluster(cluster), row);
		}
	}
});

test("the same authors in the same year get letters, in the text and in the list; the list is in the style's order", () => {
	let keys = ["wu2022", "chen2024b", "陳2023社區長者", "chen2024", "zhang2020", "chen2021", "wang2023", "who2021", "lee2022"];
	let sorted = keys.map(k => find(k)).sort((a, b) => Word.compare(a, b)).map(r => r.csl.title);
	let e = engine(keys);
	assert.deepEqual(sorted, e.makeBibliography()[0].entry_ids.map(([id]) => find(id).csl.title));
	let letters = Word.yearLetters(keys.map(find));
	let item = key => [{ reference: find(key) }];
	assert.equal(Word.inText(item("chen2024b"), letters), e.makeCitationCluster([{ id: "chen2024b" }]));
	assert.equal(Word.inText([...item("chen2024b"), ...item("chen2024")], letters), e.makeCitationCluster([{ id: "chen2024b" }, { id: "chen2024" }]));
	let { text } = make("[@chen2024b] [@chen2024]");
	assert.deepEqual(text.filter(p => p.style === "Bibliography").map(p => p.text), ["Chen, A. (2024a). One. Journal of Advanced Nursing.", "Chen, A. (2024b). Two."]);
});

test("namesakes get initials, and works with the same first author and year another name, as in the style", () => {
	let names = [["Chen", "Ann"], ["Chen", "Bo"], ["Lee", "Cy"], ["Lee", "Cy K."], ["Smith-Jones", "Di"], ["Wu", "Mei-Ling"], ["Wu", "Mei-Hua"]];
	let chinese = ["陳美玲", "王小明", "林小華", "李四"];
	let seed = Number(process.env.ZB_SEED) || 7;
	let random = n => (seed = (seed * 16807) % 2147483647) % n;
	let some = (from, n) => Array.from({ length: n }, () => from[random(from.length)]).filter((v, i, all) => all.indexOf(v) === i);
	let wrong = [];
	for (let round = 0; round < (Number(process.env.ZB_ROUNDS) || 12); round++) {
		let works = {};
		for (let i = 0; i < 6; i++) {
			let year = [2020, 2020, 2021, null][random(4)];
			works[`w${i}`] = random(3) ? en(`W${i}`, `Title ${"ABCDEF"[random(6)]}${i}`, some(names, 1 + random(4)), year) : zh(`W${i}`, `題${i}`, some(chinese, 1 + random(4)), year);
		}
		let ids = Object.keys(works);
		Object.assign(LIBRARY, works);
		let e = engine(ids);
		let all = ids.map(find);
		let [letters, marks] = [Word.yearLetters(all), Word.marksOf(all)];
		for (let cluster of [...ids.map(id => [id]), some(ids, 3), some(ids, 4)]) {
			let want = e.makeCitationCluster(cluster.map(id => ({ id })));
			let got = Word.inText(cluster.map(id => ({ reference: find(id) })), letters, marks);
			if (want !== got) wrong.push(`${want} | ${got}`);
		}
		let order = e.makeBibliography()[0].entry_ids.map(([id]) => id).join(" ");
		let mine = ids.slice().sort((a, b) => Word.compare(find(a), find(b))).join(" ");
		if (order !== mine) wrong.push(`list ${order} | ${mine}`);
		for (let id of ids) delete LIBRARY[id];
	}
	assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} differ`);
});

test("citations and the list are fields Zotero's Word plugin takes over, with the same words in and outside of them", () => {
	let LINKED = { chen2024: Object.assign({}, LIBRARY.chen2024, { uri: "http://zotero.org/users/local/AbCd1234/items/CHEN2024", text: "Chen, A. (2024). One. *Journal of Advanced Nursing*, *80*(1), 1–9. https://doi.org/10.1/x" }) };
	let { fields, files, parse, text, citations, references, missing } = make("跌倒減少了[見 @chen2024, p. 5]。@wang2023 [p. 2]也這樣說，@lee2022 agree.", { find: key => LINKED[key] || find(key), style: "https://bobyu89.github.io/ZotMax/styles/apa-7-zh-tw" });
	assert.equal(citations, 3);
	assert.equal(references.length, 3);
	assert.deepEqual(missing, []);
	assert.equal(text[0].text, "跌倒減少了(見Chen, 2024, p. 5)。王小明、林小華(2023，頁 2)也這樣說，Lee and Smith (2022) agree.");
	let [first, second] = fields.map(f => f.code.includes("ZOTERO_ITEM") && citationOf(f));
	assert.equal(first.properties.plainCitation, fields[0].text);
	assert.deepEqual(first.citationItems[0].uris, ["http://zotero.org/users/local/AbCd1234/items/CHEN2024"]);
	assert.deepEqual([first.citationItems[0].locator, first.citationItems[0].label, first.citationItems[0].prefix, first.citationItems[0].itemData.title], ["5", "page", "見", "One"]);
	assert.equal(second.citationItems[0]["suppress-author"], true);
	// Zotero takes an id with a slash for an item that is only in the document
	assert.doesNotMatch(String(first.citationItems[0].id), /\//);
	assert.notEqual(first.citationID, second.citationID);
	let list = fields.find(f => f.code.includes("ZOTERO_BIBL"));
	assert.match(list.code, /^ ADDIN ZOTERO_BIBL \{"uncited":\[\],"omitted":\[\],"custom":\[\]\} CSL_BIBLIOGRAPHY $/);
	assert.match(list.text, /^王小明、林小華（2023）。二。Chen, A\. \(2024\)\. One\. Journal of Advanced Nursing, 80\(1\), 1–9\. https:\/\/doi\.org\/10\.1\/xLee, B/);
	// The document's settings, in pieces
	let pieces = [...parse("docProps/custom.xml").getElementsByTagName("property")];
	assert.deepEqual(pieces.map(p => p.getAttribute("name")), pieces.map((_, i) => `ZOTERO_PREF_${i + 1}`));
	assert.ok(pieces.every(p => p.textContent.length <= 255));
	assert.match(pieces.map(p => p.textContent).join(""), /^<data data-version="3".*<style id="https:\/\/bobyu89\.github\.io\/ZotMax\/styles\/apa-7-zh-tw" .*hasBibliography="1"/);
	assert.doesNotMatch(files["docProps/core.xml"].toString(), /creator|lastModifiedBy/, "nothing about the writer");
});

test("a citation nobody knows stays as written, marked, and is reported", () => {
	let { text, doc, citations, missing, fields } = make("甲[@nobody2020]，乙 @nobody2021 說，丙 @同學 說。");
	assert.equal(citations, 0);
	assert.deepEqual(missing, ["nobody2020", "nobody2021"]);
	assert.equal(text[0].text, "甲[@nobody2020]，乙 @nobody2021 說，丙 @同學 說。");
	assert.equal(doc.getElementsByTagName("w:highlight").length, 2);
	assert.equal(fields.length, 0);
	assert.equal(text.some(p => p.style === "Bibliography"), false, "no list for nothing");
	// Beside one that is known: marked as a whole, and the known one is in the list
	let mixed = make("甲[@nobody2020; @chen2024]。");
	assert.equal(mixed.text[0].text, "甲[@nobody2020; @chen2024]。");
	assert.deepEqual(mixed.missing, ["nobody2020"]);
	assert.match(mixed.text.find(p => p.style === "Bibliography").text, /^Chen, A/);
});

test("the reference list goes under the draft's own heading, or to the end with one in the chosen language", () => {
	let styles = ({ text }) => text.map(p => `${p.style}:${p.text.slice(0, 6)}`);
	assert.deepEqual(styles(make("# 前言\n甲[@chen2021]\n\n## 參考文獻\n\n# 附錄\n乙")), ["Heading1:前言", ":甲(Chen", "Heading2:參考文獻", "Bibliography:Chen, ", "Heading1:附錄", ":乙"]);
	assert.deepEqual(styles(make("甲[@chen2021]")), [":甲(Chen", "Heading1:參考文獻", "Bibliography:Chen, "]);
	assert.deepEqual(styles(make("One [@chen2021]", { lang: "en-US" })), [":One (C", "Heading1:Refere", "Bibliography:Chen, "]);
	// A list the student typed is left alone
	assert.deepEqual(styles(make("甲[@chen2021]\n\n# 參考文獻\n自己打的")).slice(-2), ["Heading1:參考文獻", "Bibliography:Chen, "]);
});

test("Markdown as Obsidian shows it: headings, emphasis, lists, quotes, tables, notes, code; what is not text stays out", () => {
	let { text, doc, files } = make([
		"---", "zotmax_draft: library/collections/X", "---", "# 標題 ^id", "第一行 %%別印%%有 **粗** 和 *斜*、~~刪~~、==標==、H<sub>2</sub>O。", "第二行 [[10 文獻/陳2023|陳]] 和 [[筆記#段落]] \\*星\\*", "",
		"- 一", "  - 一之一", "- [x] 二", "", "1. 甲", "2. 乙", "", "中間", "", "1. 重新數", "",
		"> [!note] 提醒", "> 引文[@chen2021]", "", "| 組別 | n |", "|:--|--:|", "| 運動 | 64 |", "", "註腳[^1]在這。", "", "[^1]: 說明 [@lee2022]", "",
		"```js", "let a = 1; // %%留著%%", "```", "```dataview", "LIST", "```", "<!-- 不要 -->", "---", "[網站](https://x.y/a_b?c=1&d=2) [p. 5](zotero://open-pdf/library/items/AAAA2222) `a_b_c` snake_case_word p < .05", "", "$a_1 < b_2$ 花費 $5 和 $6",
	].join("\n"));
	let all = text.map(p => `${p.style}:${p.text}`);
	assert.deepEqual(all.slice(0, 11), [
		"Heading1:標題", ":第一行 有 粗 和 斜、刪、標、H2O。", ":第二行 陳 和 筆記 > 段落 *星*", "ListBullet:一", "ListBullet:一之一", "ListBullet:☑ 二", "ListNumber:甲", "ListNumber:乙", ":中間", "ListNumber:重新數", "Quote:提醒",
	]);
	assert.deepEqual(all.slice(11, 17), ["Quote:引文(Chen, 2021)", "TableText:組別", "TableText:n", "TableText:運動", "TableText:64", ":"]);
	assert.ok(all.includes("SourceCode:let a = 1; // %%留著%%"));
	assert.ok(all.includes(":網站 p. 5 a_b_c snake_case_word p < .05"));
	assert.ok(all.includes(":$a_1 < b_2$ 花費 $5 和 $6"));
	assert.doesNotMatch(all.join("\n"), /別印|不要|LIST|zotmax_draft|\^id/);
	let runs = tag => [...doc.getElementsByTagName(tag)].map(n => n.parentNode.parentNode.textContent);
	assert.deepEqual(runs("w:b"), ["粗", "提醒", "組別", "n"]);
	assert.deepEqual(runs("w:i"), ["斜", "Three", "Alarms"]);
	assert.deepEqual(runs("w:strike"), ["刪"]);
	// Two numbered lists count for themselves; the levels are levels
	let numbers = [...doc.getElementsByTagName("w:numId")].map(n => n.getAttribute("w:val"));
	assert.equal(numbers[3], numbers[4]);
	assert.notEqual(numbers[4], numbers[5]);
	assert.deepEqual([...doc.getElementsByTagName("w:ilvl")].map(n => n.getAttribute("w:val")), ["0", "1", "0", "0", "0", "0"]);
	assert.match(files["word/footnotes.xml"].toString(), /說明 .*ZOTERO_ITEM.*Lee &amp; Smith, 2022/);
	assert.ok(all.some(l => /^Bibliography:Lee/.test(l)), "what only a note cites is in the list");
	let links = files["word/_rels/document.xml.rels"].toString();
	assert.match(links, /Target="https:\/\/x\.y\/a_b\?c=1&amp;d=2" TargetMode="External"/);
	assert.doesNotMatch(links, /zotero:/);
});

test("a single line end is a new paragraph, or a space with Obsidian's strict line breaks", () => {
	assert.deepEqual(make("一段\n接著\n\nOne line\nand more").text.map(p => p.text), ["一段", "接著", "One line", "and more"]);
	assert.deepEqual(make("一段\n接著\n\nOne line\nand more", { joinLines: true }).text.map(p => p.text), ["一段接著", "One line and more"]);
});

test("pictures of the vault are put in at the size shown; others are named", () => {
	let png = new Uint8Array(40);
	new DataView(png.buffer).setUint32(0, 0x89504e47);
	new DataView(png.buffer).setUint32(16, 800);
	new DataView(png.buffer).setUint32(20, 400);
	let markdown = "![[圖 1.png|200]]\n\n![流程](附件/a%20b.png)\n\n![[缺.svg]] ![x](https://x.y/z.png)";
	assert.deepEqual(Word.images(markdown), ["圖 1.png", "附件/a b.png", "缺.svg"]);
	let { files, doc, skipped } = make(markdown, { pictures: new Map([["圖 1.png", png], ["附件/a b.png", png], ["缺.svg", new Uint8Array([60, 115, 118, 103])]]) });
	assert.deepEqual(Object.keys(files).filter(f => f.startsWith("word/media/")), ["word/media/image1.png", "word/media/image2.png"]);
	assert.deepEqual([...doc.getElementsByTagName("wp:extent")].map(n => [n.getAttribute("cx"), n.getAttribute("cy")]), [["1905000", "952500"], ["5731510", "2865755"]]);
	assert.deepEqual(skipped, ["缺.svg", "https://x.y/z.png"]);
});

test("nothing typed can break the file", () => {
	let nasty = ["", "---", "a & b < c > \"d\" \u0000\u0007 \ud800 𠮷", "[@", "@", "[[", "![[", "**", "* ", "1.", "| a |\n|--|", "> ", "```", "$$", "[^1]: ", "[^x]", "</w:p>", "[x](javascript:alert(1))", "%%", "- \n  - \n\n    x", "\\"];
	for (let text of [...nasty, nasty.join("\n"), nasty.join("\n\n")]) make(text);
	let long = make(`${"很長的一段。".repeat(4000)}[@chen2024]\n`.repeat(3));
	assert.equal(long.citations, 3);
});

test("a key that only begins like a known one is another paper", () => {
	assert.deepEqual(make("甲[@chen2021b] 乙 @chen2021c 丙[@chen2021effects, p. 3]，丁[@陳2023社區長者b]。").missing, ["chen2021b", "chen2021c", "chen2021effects", "陳2023社區長者b"]);
	let { missing, references } = make("@chen2021指出，@陳2023社區長者的研究，@lee2022's work.");
	assert.deepEqual(missing, []);
	assert.equal(references.length, 3);
	for (let row of ["| @chen2021<br>臺灣 | 少 |\n|---|---|\n| a | b |", "@chen2021<sup>a</sup>", "@chen2021--the first trial"]) assert.deepEqual([make(row).missing, make(row).references.length], [[], 1], row);
});

test("two papers with a comma or a space between them are two papers", () => {
	for (let row of ["[@chen2021; @lee2022]", "[@chen2021, @lee2022]", "[@chen2021，@lee2022]", "[@chen2021、@lee2022]", "[@chen2021 @lee2022]", "[@chen2021; ; @lee2022]", "[@chen2021與@lee2022]", "[@chen2021 and @lee2022]", "[@chen2021, and @lee2022]", "[@chen2021 & @lee2022]", "[@chen2021 以及 @lee2022]"]) assert.equal(make(row).text[0].text, "(Chen, 2021; Lee & Smith, 2022)", row);
	assert.equal(make("[見 @chen2021, p. 5, @lee2022, p. 3]").text[0].text, "(見Chen, 2021, p. 5; Lee & Smith, 2022, p. 3)");
});

test("signs of significance stay, and so does bold", () => {
	let plain = ["Note. *p < .05. **p < .01. ***p < .001.", "註：*p < .05，**p < .01，***p < .001", "r = .45**，年齡 r = .33**，性別 r = .12。", "β = .32*, and β = .21*", "r = .45** and r = .33***", "***p < .001. *p < .05. **p < .01.", "***p < .001, **p < .01, *p < .05", "r = .45**（男）、.33**（女）"];
	for (let line of plain) {
		let { text, doc } = make(line);
		assert.equal(text[0].text, line);
		assert.equal(doc.getElementsByTagName("w:b").length + doc.getElementsByTagName("w:i").length, 0, line);
	}
	for (let [line, want, tag] of [["中文**「粗體」**後", "中文「粗體」後", "w:b"], ["**重點：**接著說", "重點：接著說", "w:b"], ["**a *b***", "a b", "w:i"], ["***兩種***字", "兩種字", "w:i"], ["*p* < .05", "p < .05", "w:i"], ["***p* < .05 為顯著**", "p < .05 為顯著", "w:b"], ["***F*(2, 30) = 4.5**，其餘", "F(2, 30) = 4.5，其餘", "w:b"], ["**結果***p* < .05", "結果p < .05", "w:b"]]) {
		let { text, doc } = make(line);
		assert.equal(text[0].text, want);
		assert.ok(doc.getElementsByTagName(tag).length, line);
	}
});

test("comments go, whatever is in them, and nothing else goes with them", () => {
	assert.deepEqual(make("第一段。%% 待查 `p < .05` 的值 %%第二段。\n\n第三段。\n\n%%\n```\n私人\n```\n%%\n\n甲 <!-- 看 `x` -->乙，`%%` 和 `<!--` 是記號。").text.map(p => p.text), ["第一段。第二段。", "第三段。", "甲 乙，%% 和 <!-- 是記號。"]);
});

test("brackets in a footnote or an address, and a formula over several lines", () => {
	let texts = markdown => make(markdown).text.map(p => p.text);
	let { files } = make("前^[參見 [@chen2021, p. 5] 的討論。]後");
	assert.deepEqual(texts("前^[參見 [@chen2021, p. 5] 的討論。]後")[0], "前後");
	assert.match(files["word/footnotes.xml"].toString().replace(/<[^>]+>/g, ""), /參見 .*\(Chen, 2021, p\. 5\) 的討論。/);
	let links = markdown => [...make(markdown).files["word/_rels/document.xml.rels"].toString().matchAll(/Target="(https?:[^"]+)"/g)].map(m => m[1]);
	let doi = "https://doi.org/10.1016/S0140-6736(97)11096-0";
	assert.deepEqual([texts(`[全文](${doi}) 後`)[0], links(`[全文](${doi}) 後`)], ["全文 後", [doi]]);
	assert.deepEqual([texts(`（見 (${doi}).`)[0], links(`（見 (${doi}).`)], [`（見 (${doi}).`, [doi]]);
	assert.deepEqual(Word.images("![x](a%20(1).png)"), ["a (1).png"]);
	let formula = "$$\n\\hat{y}_{i} = \\beta_{0} + \\beta_{1}x_{i}\n+ a*b*c \\{x\\}\n$$";
	assert.equal(texts(`前\n${formula}\n\n後`).slice(1, -1).join("\n"), formula);
	let kept = make("模型為 $$\ny = x\n$$\n\n其中 **x** 是[@chen2021]。\n\n## 方法\n\n另一式 $$\nz = w\n$$\n\n1. $$\n   y = x\n   $$\n2. 後面[@lee2022]。\n\n$$\na\n$$");
	assert.deepEqual([kept.references.length, kept.text.some(p => p.text === "方法"), kept.text.some(p => p.text === "其中 x 是(Chen, 2021)。")], [2, true, true]);
	assert.deepEqual(texts("要 $$ 嗎\n\n$$\n\n後").at(-1), "後");
});
