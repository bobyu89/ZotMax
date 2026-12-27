// site/classroom.html (課堂練習), site/lesson.js and the class folder (obsidian/starter): the exercise in both languages,
// the self-check, what the student takes along, and the folder that opens in Obsidian.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");
const readZip = require("./read-zip.cjs");
const Records = require("../content/records.js");

const root = path.join(__dirname, "..");
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const HTML = read("site/classroom.html");
const LESSON = read("site/lesson.js");
const lesson = new Function(LESSON + "\nreturn { lessonText, lessonNote, lessonCopy, lessonZip };")();
const FOLDERS = { zh: ["ZotMax-Class.zip", "zh-TW"], en: ["ZotMax-Class-en.zip", "en-US"] };
let bundles;
test.before(async () => { bundles = (await import("../scripts/build.mjs")).siteBundles(); });

function load({ url = "", languages = ["zh-TW"], storage = true, saved, clipboard = true, offline = false } = {}) {
	const errors = [], downloads = [], requests = [], copied = [];
	const vc = new VirtualConsole();
	vc.on("jsdomError", e => errors.push(e.message));
	const dom = new JSDOM(HTML.replace('<script src="lesson.js"></script>', () => `<script>${LESSON}</script>`), {
		url: "https://bobyu89.github.io/ZotMax/classroom.html" + url,
		runScripts: "dangerously",
		virtualConsole: vc,
		beforeParse(win) {
			Object.defineProperty(win.navigator, "languages", { value: languages });
			if (!storage) Object.defineProperty(win, "sessionStorage", { get() { throw new Error("SecurityError"); } });
			else if (saved) win.sessionStorage.setItem("zotmax-classroom", saved);
			Object.assign(win, { Blob, TextEncoder, TextDecoder, confirm: () => true });
			if (clipboard) win.navigator.clipboard = { writeText: async text => { copied.push(text); } };
			win.fetch = async (file, options) => {
				requests.push([file, { ...options }]);
				if (offline) throw new Error("offline");
				const bytes = bundles[file];
				return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
			};
			win.URL.createObjectURL = blob => { downloads.push({ blob }); return "blob:test"; };
			win.URL.revokeObjectURL = () => {};
			win.HTMLAnchorElement.prototype.click = function () { if (this.download) downloads.at(-1).name = this.download; };
		},
	});
	const win = dom.window, doc = win.document, $ = id => doc.getElementById(id);
	const write = (id, value) => { $(id).value = value; $(id).dispatchEvent(new win.Event("input", { bubbles: true })); };
	const settle = () => new Promise(resolve => setTimeout(resolve, 20));
	const draft = () => win.sessionStorage.getItem("zotmax-classroom");
	return { win, doc, $, write, settle, draft, errors, downloads, requests, copied };
}

/** The dictionary of the page. */
function texts() {
	return new Function("GUIDE", "ISSUE", `return ${/var TEXTS = (\{[\s\S]*?\n {2}\});/.exec(HTML)[1]}`)("GUIDE/", "ISSUE/");
}

test("both languages have the same texts, and every text the page asks for", () => {
	const { zh, en } = texts();
	assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
	for (const key of ["points", "steps"]) assert.equal(en[key].length, zh[key].length, key);
	for (const [, key] of HTML.matchAll(/data-(?:t|h|label)="([^"]+)"/g)) assert.ok(zh[key] && en[key], key);
	assert.doesNotMatch(JSON.stringify(Object.assign({}, en, { other: "" })), /[\u4e00-\u9fff]/);
	assert.doesNotMatch(JSON.stringify([zh, en]), /工作區|卡片|收下|記一筆|桌面外掛|專案鍵|[!！]/);
});

test("the exercise on the page and in the class folder is the same, word for word", () => {
	const t = texts();
	for (const [lang, [, folder]] of Object.entries(FOLDERS)) {
		assert.equal(read(`obsidian/starter/${folder}/01-Practice.md`), lesson.lessonNote(t[lang], {}), folder);
		// The first page of the folder shows the section with the student's answer
		assert.ok(read(`obsidian/starter/${folder}/00-Start.md`).includes(`![[01-Practice#${t[lang].myAnswer}]]`), folder);
	}
	// And the two languages tell the same story
	const numbers = s => (s.match(/−?\d+/g) || []).sort();
	assert.deepEqual(numbers(t.en.studyB), numbers(t.zh.studyB));
	assert.deepEqual(numbers(t.en.studyA.replace("Sixty", "60")), numbers(t.zh.studyA));
});

test("language: the address first, then the browser; the button changes it and keeps what was written", () => {
	assert.equal(load().doc.documentElement.lang, "zh-Hant");
	assert.equal(load({ languages: ["fr-FR", "zh-TW"] }).doc.documentElement.lang, "en");
	assert.equal(load({ languages: ["en-US"], url: "?lang=zh" }).doc.title, "課堂練習｜ZotMax");
	const { doc, $, write, win, errors } = load({ url: "?lang=en" });
	assert.equal(doc.title, "Practice exercise | ZotMax");
	assert.equal(doc.querySelector("h1").textContent, "Two studies: how much can you claim?");
	assert.equal(doc.querySelector('a[href="search.html?lang=zh"]').hidden, true);
	assert.equal(doc.querySelector('a[href="search.html?lang=en"]').hidden, false);
	write("answer", "Still here");
	$("lang").click();
	assert.equal(doc.documentElement.lang, "zh-Hant");
	assert.equal(doc.querySelector("h1").textContent, "兩篇研究，你敢說到哪裡？");
	assert.equal($("lang").textContent, "English");
	assert.equal($("answer").value, "Still here");
	assert.equal(win.location.search, "?lang=zh");
	assert.deepEqual(errors, []);
});

test("the points to check appear only after the student has written something", () => {
	const { $, write, doc } = load();
	assert.equal($("check").hidden, true);
	assert.equal($("take").hidden, true);
	$("show").click();
	assert.equal($("check").hidden, true);
	assert.equal($("show-status").textContent, "先在上面寫一句，再來對照。");
	assert.equal(doc.activeElement, $("answer"));
	write("answer", "提示在的時候做得比較多");
	assert.equal($("show").getAttribute("aria-disabled"), "false");
	$("show").click();
	assert.equal($("check").hidden, false);
	assert.equal($("take").hidden, false);
	assert.equal(doc.activeElement, $("h-check"));
	assert.equal(doc.querySelectorAll("#points label input[type=checkbox]").length, 4);
	// The hints in the form don't give the points away
	for (const field of doc.querySelectorAll("#write textarea, #write input")) assert.equal(field.placeholder, "");
	// A pasted text is never cut off without a word
	assert.equal(doc.querySelector("[maxlength]"), null);
});

test("a reload brings back the words, the ticks and the points; 清空重寫 removes them", () => {
	const first = load();
	first.write("answer", "一句判斷");
	first.write("next", "找另一篇");
	first.$("show").click();
	first.doc.querySelectorAll("#points input")[2].click();
	first.write("more", "補一句");
	const again = load({ saved: first.draft() });
	assert.deepEqual(["answer", "next", "more"].map(id => again.$(id).value), ["一句判斷", "找另一篇", "補一句"]);
	assert.deepEqual([...again.doc.querySelectorAll("#points input")].map(b => b.checked), [false, false, true, false]);
	assert.equal(again.$("check").hidden, false);
	again.$("clear").click();
	assert.equal(again.$("answer").value, "");
	assert.equal(again.$("check").hidden, true);
	assert.equal(again.draft(), null);
	const odd = load({ saved: '{"answer":3,"checks":"x"' });
	assert.deepEqual(odd.errors, []);
	const blocked = load({ storage: false });
	blocked.write("answer", "照樣能寫");
	blocked.$("show").click();
	assert.equal(blocked.$("check").hidden, false);
	assert.deepEqual(blocked.errors, []);
});

test("the copied answer is word for word; without a clipboard the text can be selected", async () => {
	const answer = "p < .05，OR = 1.2\n\n# 第二段 [[x]] **y**";
	const page = load();
	page.write("answer", answer);
	page.$("show").click();
	page.$("copy").click();
	await page.settle();
	assert.equal(page.copied[0], `用 AI 提示，學生的臨床推理會變好嗎？（課堂練習，兩篇虛構的研究）\n\n我的判斷：\n${answer}`);
	assert.equal(page.$("take-status").textContent, "已複製，貼到 LINE、Notion 或 Word 都可以。");
	const none = load({ clipboard: false });
	none.write("answer", answer);
	none.write("next", "找另一篇");
	none.$("show").click();
	none.$("copy").click();
	await none.settle();
	assert.equal(none.$("manual").hidden, false);
	assert.ok(none.$("manual").value.endsWith("我的下一步：\n找另一篇"));
	assert.match(none.$("take-status").textContent, /沒辦法自動複製/);
});

test("the class folder: the student's note replaces the blank one, every other file stays, nothing is sent", async () => {
	for (const [lang, [zipName]] of Object.entries(FOLDERS)) {
		const page = load({ url: `?lang=${lang}` });
		page.write("answer", "第一行 p < .05，OR = 1.2\n第二行");
		page.write("next", "找另一篇");
		page.$("show").click();
		page.write("more", "補一句");
		page.$("zip").click();
		await page.settle();
		assert.deepEqual(page.requests, [[zipName, { credentials: "omit" }]]);
		assert.equal(page.downloads[0].name, zipName);
		assert.equal(page.$("obsidian").open, true);
		const bytes = Buffer.from(await page.downloads[0].blob.arrayBuffer());
		const filled = readZip(bytes), blank = readZip(bundles[zipName]);
		assert.deepEqual(Object.keys(filled), Object.keys(blank));
		for (const name of Object.keys(blank)) if (name !== "01-Practice.md") assert.deepEqual(filled[name], blank[name], name);
		const t = texts()[lang], note = filled["01-Practice.md"].toString("utf8");
		// Obsidian's embed on the first page ends at the next heading of the same level: both answers are in it
		assert.ok(note.includes(`\n## ${t.myAnswer}\n\n第一行 p < .05，OR = 1.2\n第二行\n\n### ${t.myMore}\n\n補一句\n\n## ${t.myNext}\n\n- [ ] 找另一篇\n`));
		assert.ok(note.indexOf(t.myAnswer) < note.indexOf(t.studyA));
		for (const text of [t.studyA, t.studyB, ...t.points]) assert.ok(note.includes(text));
		// The .md is the same note
		page.$("md").click();
		assert.equal(page.downloads[1].name, "ZotMax-Practice.md");
		assert.equal(await page.downloads[1].blob.text(), note);
		// A strict unzipper reads the index at the end: check it against the files
		assert.deepEqual(indexOf(bytes), Object.keys(filled).map(name => [name, filled[name].length]));
	}
	const offline = load({ offline: true });
	offline.write("answer", "x");
	offline.$("show").click();
	offline.$("zip").click();
	await offline.settle();
	assert.match(offline.$("take-status").textContent, /沒有拿到課堂資料夾/);
	assert.equal(offline.$("zip").disabled, false);
	assert.throws(() => lesson.lessonZip(new ArrayBuffer(10), "x"), /Not the class folder/);
	const plugin = bundles["ZotMax-Obsidian.zip"];
	assert.throws(() => lesson.lessonZip(new Uint8Array(plugin).buffer, "x"), /Not the class folder/);
});

/** [name, size] from the central directory, checking checksums and offsets on the way. */
function indexOf(bytes) {
	const end = bytes.length - 22, list = [];
	assert.equal(bytes.readUInt32LE(end), 0x06054b50);
	let at = bytes.readUInt32LE(end + 16);
	assert.equal(at + bytes.readUInt32LE(end + 12), end);
	for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) {
		assert.equal(bytes.readUInt32LE(at), 0x02014b50);
		const file = bytes.readUInt32LE(at + 42), size = bytes.readUInt16LE(at + 28);
		assert.equal(bytes.readUInt32LE(file), 0x04034b50);
		assert.deepEqual(bytes.subarray(at + 10, at + 28), bytes.subarray(file + 8, file + 26));
		if (bytes.readUInt16LE(at + 10) === 0) {
			const start = file + 30 + size, data = bytes.subarray(start, start + bytes.readUInt32LE(at + 24));
			assert.equal(bytes.readUInt32LE(at + 16), require("node:zlib").crc32(data));
		}
		list.push([bytes.toString("utf8", at + 46, at + 46 + size), bytes.readUInt32LE(at + 24)]);
		at += 46 + size + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
	}
	return list;
}

test("what the student writes cannot break the note: the same rule as the records of the plugin", () => {
	for (const text of [
		"p < .05，OR = 1.2\n第二行", "# 標題\n> 引用\n---\n===\n| 表格 |", "- [ ] 假的工作\n* 一般清單", "[[連結]] ![圖](x) ![[嵌入]]",
		"<script>x</script> <!-- 註解", "%%藏起來%%", "```\ncode\n~~~", "C:\\文件\\*x* 保留 **粗體**", "  a  \r\n\r\n\r\n\r\nb\u0007",
		"第一句\n--\n第二句\n=\n第三句\n-", "費用\n$$\n沒關",
	]) {
		const record = Records.note({ id: "idea-000001", type: "idea", project: "local-class", name: "x", text, time: 1700000000000 }, "zh-TW");
		assert.ok(record.includes(`\n${lesson.lessonText(text)}\n`), text);
	}
	// 00-Start.md shows the section up to the next heading, and "text\n--" is a heading too: the words would be missing there
	assert.equal(lesson.lessonText("第一句\n--\n第二句\n=\n- 清單"), "第一句\n\\--\n第二句\n\\=\n- 清單");
	assert.equal(lesson.lessonText("費用\n$$\nUS$$ 5"), "費用\n\\$$\nUS$$ 5");
	const note = lesson.lessonNote(texts().zh, { answer: "x", next: "一行\n兩行" });
	assert.match(note, /^- \[ \] 一行 兩行$/m);
});

test("the class folder opens on the first page, with ZotMax ready but only in the class folder", () => {
	for (const [name, bytes] of Object.entries(bundles)) {
		const files = readZip(bytes);
		if (name === "ZotMax-Obsidian.zip") {
			assert.ok(!Object.keys(files).some(f => f.includes("community-plugins.json")));
			continue;
		}
		assert.equal(Object.keys(files).at(-1), "01-Practice.md");
		const { id } = JSON.parse(files[".obsidian/plugins/zotmax/manifest.json"]);
		assert.deepEqual(JSON.parse(files[".obsidian/community-plugins.json"]), [id]);
		const workspace = JSON.parse(files[".obsidian/workspace.json"]);
		const leaf = workspace.main.children[0].children[0];
		assert.equal(workspace.active, leaf.id);
		assert.ok(files[leaf.state.state.file]);
	}
});

test("the page uses the shared colours only, and says something without JavaScript", () => {
	const css = /<style>([\s\S]*?)<\/style>/.exec(HTML)[1];
	assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|\bwhite\b(?!-)|\bblack\b|rgba?\(|gradient/i);
	const doc = new JSDOM(HTML).window.document;
	assert.equal(doc.getElementById("page").hidden, true);
	const message = doc.querySelector("noscript").textContent;
	assert.match(message, /這一頁要打開 JavaScript/);
	assert.match(message, /This page needs JavaScript/);
	for (const name of ["ZotMax-Class.zip", "ZotMax-Class-en.zip"]) {
		assert.ok(HTML.includes(`href="${name}"`));
		assert.ok(bundles[name]);
	}
});
