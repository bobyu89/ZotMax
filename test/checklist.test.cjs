// 勾選清單 (content/checklist.js, design 1.0.0 §2.5): the rows of a note, setTicks (only the tick characters change, by
// key, inside the managed region; a changed file is refused) and the window's render() in a DOM.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const checklist = require("../content/checklist.js");
const cc = require("../content/citation-chase.js");
const bot = require("../content/topic-bot.js");

const key = cc.lineKey;
const START = "%% zotero-bridge:start — 此區塊由 ZotMax 自動產生，重新同步時會覆寫 %%";
const END = "%% zotero-bridge:end %%";

// A topic bot note: 待看 (one ticked), the 已匯入 fold, the 已過期 fold; a user line with a DOI outside the region
const BOT_NOTE = [
	"---", "title: \"跌倒 搜尋機器人\"", "---", "", "# 跌倒 搜尋機器人", "", START, "", "## 待看（3 篇）", "",
	"- [ ] ⭐⭐⭐ **Tai chi exercise and falls in older adults: a systematic review** (2026)｜82 分：命中 P、I、O · 系統性回顧｜來源 被引用｜[DOI](https://doi.org/10.5555/oa1)｜列入 2026-10-23",
	"- [x] ⭐⭐⭐ **Nurse\\-led balance exercise** (2026)｜*J Adv Nurs*｜78 分：RCT｜來源 PubMed＋被引用｜[DOI](https://doi.org/10.5555/pm1) · [PubMed](https://pubmed.ncbi.nlm.nih.gov/41000001/)｜列入 2026-10-23",
	"- [ ] ⭐ **Hand hygiene in intensive care units**｜0 分：含排除詞：hygiene｜來源 PubMed｜[PubMed](https://pubmed.ncbi.nlm.nih.gov/41000002/)｜列入 2026-10-23",
	"",
	"> [!zm-ref]- 已匯入（1 篇）",
	"> - [x] ✅ 已匯入 ⭐⭐ **An imported paper**｜[DOI](https://doi.org/10.5555/done)",
	"",
	"> [!zm-ref]- 已過期（1 篇）",
	"> - [ ] ⭐ **An old candidate**｜[DOI](https://doi.org/10.5555/old)｜列入 2026-09-01",
	"", END, "", "## ✍️ 我的筆記", "", "- [ ] 讀 [這篇](https://doi.org/10.5555/oa1)", "",
].join("\n");

test("parseRows: the region's task lines by key, imported and folded marked, Markdown stripped, link-only parts left out", () => {
	let rows = checklist.parseRows(BOT_NOTE, key);
	assert.deepEqual(rows.map(r => [r.key, r.checked, r.imported, r.folded]), [
		["doi:10.5555/oa1", false, false, false],
		["doi:10.5555/pm1", true, false, false],
		["pmid:41000002", false, false, false],
		["doi:10.5555/done", true, true, true],
		["doi:10.5555/old", false, false, true],
	]);
	assert.equal(rows[1].title, "⭐⭐⭐ Nurse-led balance exercise (2026)");
	assert.equal(rows[1].meta, "J Adv Nurs · 78 分：RCT · 來源 PubMed＋被引用 · 列入 2026-10-23");
	assert.equal(rows[0].meta, "82 分：命中 P、I、O · 系統性回顧 · 來源 被引用 · 列入 2026-10-23");
	// The window's rows: not imported yet; the user's own line (outside the region) is never a row
	assert.deepEqual(checklist.openRows(BOT_NOTE, key).map(r => r.key), ["doi:10.5555/oa1", "doi:10.5555/pm1", "pmid:41000002", "doi:10.5555/old"]);
	// The same keys as the modules' own parsers
	assert.deepEqual(bot.parseListed(BOT_NOTE).filter(l => !l.imported).map(l => l.key).slice(0, 4), ["doi:10.5555/oa1", "doi:10.5555/pm1", "pmid:41000002", "doi:10.5555/old"]);
	assert.deepEqual(checklist.parseRows("no region\n- [ ] **x**｜[DOI](https://doi.org/10.1/x)", key), []);
});

test("parseRows: a citation-chase candidate line", () => {
	let c = { title: "Exercise for preventing falls", year: "2020", journal: "Journal of Nursing", citedBy: 800, doi: "10.5555/w21(a)",
		links: [{ direction: "backward", seed: { label: "Author1, 2024" } }] };
	let text = `${START}\n\n${cc.candidateLine(c, false)}\n- **No id**（沒有 DOI／PMID，請手動加入）\n\n${END}\n`;
	let [row, ...rest] = checklist.parseRows(text, key);
	assert.deepEqual(rest, []);
	assert.equal(row.key, "doi:10.5555/w21(a)");
	assert.equal(row.title, "Exercise for preventing falls (2020)");
	assert.equal(row.meta, "Journal of Nursing · 被引 800 · ← Author1, 2024");
});

/** The byte positions where two strings differ (same length). */
function diffAt(a, b) {
	assert.equal(a.length, b.length);
	let out = [];
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) out.push([a[i], b[i]]);
	return out;
}

test("setTicks: only the tick characters of the matching, not imported lines change; the rest is byte-identical", () => {
	let ticks = new Map([["doi:10.5555/oa1", true], ["doi:10.5555/pm1", false], ["pmid:41000002", false], ["doi:10.5555/old", true], ["doi:10.5555/done", false]]);
	let out = checklist.setTicks(BOT_NOTE, ticks, key);
	// oa1 on, pm1 off, old on (inside the 已過期 fold); hygiene unchanged; the imported line and the user's line untouched
	assert.deepEqual(diffAt(BOT_NOTE, out), [[" ", "x"], ["x", " "], [" ", "x"]]);
	assert.match(out, /^- \[x\] ⭐⭐⭐ \*\*Tai chi/m);
	assert.match(out, /^- \[ \] ⭐⭐⭐ \*\*Nurse/m);
	assert.match(out, /^> - \[x\] ⭐ \*\*An old candidate/m);
	assert.match(out, /^> - \[x\] ✅ 已匯入/m);
	assert.match(out, /^- \[ \] 讀 \[這篇\]/m, "outside the managed region");
	// Plain objects work too; nothing to change → the same text
	assert.equal(checklist.setTicks(BOT_NOTE, { "pmid:41000002": false }, key), BOT_NOTE);
	assert.equal(checklist.setTicks(BOT_NOTE, new Map(), key), BOT_NOTE);
	assert.equal(checklist.setTicks("no region", { "doi:10.5555/oa1": true }, key), "no region");
	// CRLF notes keep their line ends
	let crlf = BOT_NOTE.replace(/\n/g, "\r\n");
	assert.deepEqual(diffAt(crlf, checklist.setTicks(crlf, ticks, key)), [[" ", "x"], ["x", " "], [" ", "x"]]);
});

test("setTicks: refuses a file that changed since it was read (expected), applies to the same text", () => {
	let ticks = { "doi:10.5555/oa1": true };
	let edited = BOT_NOTE.replace("讀 [這篇]", "先讀 [這篇]");
	assert.equal(checklist.setTicks(edited, ticks, key, { expected: BOT_NOTE }), null);
	assert.match(checklist.setTicks(BOT_NOTE, ticks, key, { expected: BOT_NOTE }), /^- \[x\] ⭐⭐⭐ \*\*Tai chi/m);
});

test("countTicked, the summary and the button label", () => {
	assert.equal(checklist.countTicked(new Map([["a", true], ["b", false], ["c", true]])), 2);
	assert.equal(checklist.countTicked({}), 0);
	assert.equal(checklist.summaryText(2, 5), "勾選了 2 篇（共 5 篇）。");
	assert.equal(checklist.summaryText(0, 5), "還沒有勾選（共 5 篇）。");
	assert.equal(checklist.importLabel(2), "匯入勾選的 2 篇");
	assert.equal(checklist.importLabel(0), "匯入勾選的文獻");
});

function windowDoc() {
	let xhtml = fs.readFileSync(path.join(__dirname, "..", "content", "checklist.xhtml"), "utf8");
	let { window } = new JSDOM(xhtml, { contentType: "application/xml" });
	return window.document;
}

test("render: labelled checkboxes as the note has them, 已過期 named, the live summary, Esc closes, 匯入 needs a tick", () => {
	let doc = windowDoc();
	let root = doc.getElementById("zb-checklist");
	assert.ok(root, "the window's root");
	let chosen = [];
	let opened = 0;
	let view = checklist.render(doc, root, { title: "勾選清單：跌倒 搜尋機器人", path: "Zotero/新文獻/跌倒 搜尋機器人.md", rows: checklist.openRows(BOT_NOTE, key), foldedLabel: "已過期" },
		{ onChoose: r => chosen.push(r), onOpenNote: () => opened++ });
	let $ = s => root.querySelector(s);
	assert.equal($(".zb-cl-title").textContent, "勾選清單：跌倒 搜尋機器人");
	assert.equal($(".zb-cl-lead").textContent, "勾選想讀的；沒勾的不會進文獻庫。");
	assert.equal($(".zb-ck-path").textContent, "清單筆記：Zotero/新文獻/跌倒 搜尋機器人.md");
	let boxes = [...root.querySelectorAll("input[type=checkbox]")];
	assert.deepEqual(boxes.map(b => b.checked), [false, true, false, false]);
	for (let b of boxes) assert.equal(root.querySelector(`label[for="${b.id}"]`).tagName.toLowerCase(), "label");
	assert.equal(doc.getElementById(boxes[3].getAttribute("aria-describedby")).textContent, "列入 2026-09-01 · 已過期");
	assert.equal($(".zb-cl-summary").getAttribute("role"), "status");
	assert.equal($(".zb-cl-summary").textContent, "勾選了 1 篇（共 4 篇）。");
	assert.equal($(".zb-cl-apply").textContent, "匯入勾選的 1 篇");
	boxes[0].click();
	assert.equal($(".zb-cl-apply").textContent, "匯入勾選的 2 篇");
	$(".zb-ck-none").click();
	assert.equal($(".zb-cl-apply").disabled, true, "nothing ticked: no import");
	$(".zb-cl-apply").click();
	assert.deepEqual(chosen, []);
	$(".zb-ck-open").click();
	assert.equal(opened, 1);
	boxes[2].click();
	$(".zb-cl-apply").click();
	assert.equal(chosen.length, 1);
	assert.equal(chosen[0].action, "import");
	assert.deepEqual([...chosen[0].ticks], [["doi:10.5555/oa1", false], ["doi:10.5555/pm1", false], ["pmid:41000002", true], ["doi:10.5555/old", false]]);
	// Decided once
	$(".zb-ck-save").click();
	assert.equal(chosen.length, 1);
	assert.ok(view.boxes.length === 4);

	// Esc closes; 只儲存勾選 gives the ticks
	let doc2 = windowDoc();
	let root2 = doc2.getElementById("zb-checklist");
	let got = [];
	checklist.render(doc2, root2, { rows: checklist.openRows(BOT_NOTE, key) }, { onChoose: r => got.push(r) });
	assert.equal(root2.querySelector(".zb-ck-open").hidden, true, "no note to open without a handler");
	root2.dispatchEvent(new doc2.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
	assert.deepEqual(got, [null]);
	let doc3 = windowDoc();
	let root3 = doc3.getElementById("zb-checklist");
	checklist.render(doc3, root3, { rows: checklist.openRows(BOT_NOTE, key) }, { onChoose: r => got.push(r) });
	root3.querySelector(".zb-ck-save").click();
	assert.equal(got[1].action, "save");
	assert.equal(checklist.countTicked(got[1].ticks), 1);
	// No rows: says so
	let doc4 = windowDoc();
	let root4 = doc4.getElementById("zb-checklist");
	checklist.render(doc4, root4, { rows: [] }, { onChoose: () => {} });
	assert.equal(root4.querySelector(".zb-cl-empty").textContent, "清單裡沒有還沒匯入的文獻。");
});

test("saveTicks: re-reads right before writing; a file that changed in between gets the ticks applied to what is there now", async () => {
	let file = BOT_NOTE;
	let reads = 0;
	let writes = [];
	let saved = Object.assign({}, checklist.runtime);
	try {
		checklist.runtime.read = async () => {
			reads++;
			// Obsidian saves the user's own edit between the first two reads
			if (reads === 2) file = file.replace("讀 [這篇]", "先讀 [這篇]");
			return file;
		};
		checklist.runtime.write = async (p, t) => {
			writes.push(p);
			file = t;
		};
		let r = await checklist.saveTicks("/vault/note.md", { "doi:10.5555/oa1": true }, key);
		assert.equal(reads, 4, "tried again after the change");
		assert.deepEqual(writes, ["/vault/note.md"]);
		assert.equal(r.changed, true);
		assert.match(file, /^- \[x\] ⭐⭐⭐ \*\*Tai chi/m);
		assert.match(file, /先讀 \[這篇\]/, "the user's edit kept");
		// Nothing to change: no write
		r = await checklist.saveTicks("/vault/note.md", { "doi:10.5555/oa1": true }, key);
		assert.equal(r.changed, false);
		assert.equal(writes.length, 1);
		// A file that never holds still: refused, not written
		checklist.runtime.read = async () => `${file}\n${reads++}`;
		await assert.rejects(checklist.saveTicks("/vault/note.md", { "doi:10.5555/oa1": false }, key), /一直在變動/);
		assert.equal(writes.length, 1);
	}
	finally {
		Object.assign(checklist.runtime, saved);
	}
});
