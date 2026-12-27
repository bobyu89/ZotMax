// site/lessons.html, the picture lessons, and the script that makes it (scripts/lessons.mjs from scripts/lessons/*.json).
// The tests of the script use two small made-up lessons in a temporary folder. The tests of the real page are skipped only
// while scripts/lessons/ has no lesson.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { JSDOM, VirtualConsole } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const SITE = path.join(ROOT, "site");
const SCRIPT = path.join(ROOT, "scripts", "lessons.mjs");
const FOLDER = path.join(ROOT, "scripts", "lessons");
const PICTURES = path.join(SITE, "img", "lessons");
const read = f => fs.readFileSync(path.join(SITE, f), "utf8");
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
const lessonFiles = fs.existsSync(FOLDER) ? fs.readdirSync(FOLDER).filter(f => f.endsWith(".json")) : [];
const skip = lessonFiles.length ? false : "no lessons in scripts/lessons/ yet";

/* ---------- Two made-up lessons ---------- */

function example() {
	const words = (nav, stuck) => ({ nav, title: `${nav}!`, result: "R", need: "N", stuck: [stuck], more: [] });
	const step = (n, x = {}) => ({ kind: "capture", pictures: [`a-${n}`], zh: { title: "開", do: "按「開啟」。", see: "開了。", alt: "圖" }, en: { title: "Open", do: "Press **Open**.", see: "It’s open.", alt: "Picture" }, ...x });
	return {
		"1-aa.json": { id: "aa", path: "report", minutes: 5, zh: words("甲", { q: "<b>?", a: "看[第 2 步](#aa-2)。" }), en: words("A", { q: "<b>?", a: "See [step 2](#aa-2)." }),
			steps: [step(1), step(2, { kind: "none", pictures: [], zh: { title: "看", do: "看[這裡](start.html?lang=zh#note)，按 **Enter**。", see: "好。" }, en: { title: "Look", do: "See [this](start.html?lang=en#note).", see: "Good." } })] },
		"10-cc.json": { id: "cc", path: "later", minutes: 7, zh: words("丙", { q: "q", a: "a" }), en: words("C", { q: "q", a: "a" }), steps: [step(1, { kind: "drawing", pictures: ["a-1", "a-2"] })] },
		"2-bb.json": { id: "bb", path: "report", minutes: 6, zh: words("乙", { q: "q", a: "a" }), en: words("B", { q: "q", a: "a" }), steps: [step(1)] }
	};
}
/** A folder with the example, after change(files, folder) */
function folder(t, change = () => {}) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lessons-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.mkdirSync(path.join(dir, "img"));
	for (const n of [1, 2]) for (const lang of ["zh", "en"]) fs.copyFileSync(path.join(SITE, "img", "start", `install-6-menu-${lang}.webp`), path.join(dir, "img", `a-${n}-${lang}.webp`));
	const files = example();
	change(files, dir);
	for (const [name, lesson] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), typeof lesson === "string" ? lesson : JSON.stringify(lesson));
	return dir;
}

/* ---------- Checks of a page, for the made-up one and the real one ---------- */

const still = html => new JSDOM(html).window.document;
function load(html, { search = "?lang=zh", storage } = {}) {
	const errors = [];
	const vc = new VirtualConsole();
	vc.on("jsdomError", e => errors.push(e.message));
	const dom = new JSDOM(html.replace('<script src="home.js"></script>', () => `<script>${read("home.js")}</script>`), {
		url: `https://bobyu89.github.io/ZotMax/lessons.html${search}`, runScripts: "dangerously", virtualConsole: vc,
		beforeParse(win) {
			win.HTMLElement.prototype.scrollIntoView = function () { win.scrolledTo = this.id; };
			if (storage) Object.defineProperty(win, "localStorage", { get: storage, configurable: true });
		}
	});
	return { win: dom.window, doc: dom.window.document, errors };
}
/** What a browser keeps between two visits */
function memory(kept = {}) {
	return { getItem: k => k in kept ? kept[k] : null, setItem: (k, v) => { kept[k] = String(v); }, removeItem: k => { delete kept[k]; } };
}

function checkPage(html) {
	const doc = still(html);
	const all = [...doc.querySelectorAll("[id]")].map(e => e.id);
	assert.deepEqual(all.filter((id, i) => all.indexOf(id) !== i), [], "ids are unique");
	const [zh, en] = ["zh", "en"].map(l => doc.getElementById(l));

	const places = (block, end) => [...block.querySelectorAll(".lesson, .walk > li")].map(e => {
		assert.ok(e.id.endsWith(end), e.id);
		return e.id.slice(0, e.id.length - end.length);
	});
	assert.deepEqual(places(en, "-en"), places(zh, ""));
	for (const s of ["h2", "h3", "details", "img", "figcaption", ".aside", "main a", "label.done", ".track li"])
		assert.equal(en.querySelectorAll(s).length, zh.querySelectorAll(s).length, s);
	for (const li of doc.querySelectorAll(".walk > li")) assert.ok(li.querySelector("h3 .n + span").textContent && li.querySelector(".do").textContent && li.querySelector(".see").textContent, li.id);
	for (const img of doc.querySelectorAll("img")) {
		assert.ok(+img.getAttribute("width") === 480 && +img.getAttribute("height") > 0, img.src);
		assert.ok(img.closest("figure").querySelector("img").alt, img.src);
		assert.ok(img.getAttribute("src").endsWith(`-${img.closest("#zh, #en").id}.webp`), "a picture in this language");
	}

	const bad = [];
	for (const el of doc.querySelectorAll("[href], [src]")) {
		const link = el.getAttribute("href") || el.getAttribute("src");
		if (/^https:/.test(link)) {
			if (el.matches("[src], link[rel=stylesheet], link[rel=preload]")) bad.push(`loads ${link}`);
			continue;
		}
		const [, file, hash] = /^([^?#]*)[^#]*(?:#(.*))?$/.exec(link);
		if (file.startsWith("img/lessons/")) continue; // the generator looked in its picture folder; the real ones are checked below
		const target = file === "./" ? "index.html" : file;
		if (target === "ZotMax.xpi") continue; // made by the deployment
		if (target && !fs.existsSync(path.join(SITE, target))) bad.push(link);
		else if (hash && !(target ? still(read(target)) : doc).getElementById(hash)) bad.push(`${link} (no such place)`);
	}
	assert.deepEqual(bad, []);
	// Without JavaScript the checkbox can't do anything, so it isn't there
	for (const e of doc.querySelectorAll(".done, .mark")) assert.ok(e.hidden);

	const ids = places(zh, "");
	for (const lang of ["zh", "en"]) for (const id of ids) for (const hash of [id, `${id}-en`]) {
		const page = load(html, { search: `?lang=${lang}#${hash}` });
		assert.deepEqual(page.errors, []);
		assert.equal(page.win.scrolledTo?.replace(/-en$/, ""), id, `${lang} #${hash}`);
		assert.deepEqual([...page.doc.querySelectorAll("#zh, #en")].map(e => e.id), [lang]);
	}
}

function checkBox(html) {
	const id = still(html).querySelector(".lesson").id;
	const kept = {};
	const parts = (search, storage) => {
		const { doc, errors } = load(html, { search, storage });
		assert.deepEqual(errors, []);
		return { box: doc.querySelector(`input[data-lesson="${id}"]`), mark: doc.querySelector(`[data-mark="${id}"]`), marks: () => [...doc.querySelectorAll(".mark")].filter(m => !m.hidden).length };
	};
	const first = parts("?lang=zh", () => memory(kept));
	assert.equal(first.box.closest("label").hidden, false);
	assert.deepEqual([first.box.checked, first.mark.hidden], [false, true]);
	first.box.click();
	assert.deepEqual([first.mark.hidden, first.marks()], [false, 1]);
	// The next visit, also in the other language
	const second = parts("?lang=en", () => memory(kept));
	assert.deepEqual([second.box.checked, second.mark.hidden], [true, false]);
	second.box.click();
	assert.equal(second.mark.hidden, true);
	assert.deepEqual(kept, {});
	// Storage that is blocked, full or missing: the mark still follows the checkbox
	const refuse = () => { throw new Error("SecurityError"); };
	for (const storage of [refuse, () => ({ getItem: () => null, setItem: refuse, removeItem: refuse }), () => null]) {
		const { box, mark } = parts("?lang=zh", storage);
		assert.equal(box.closest("label").hidden, false);
		box.click();
		assert.deepEqual([box.checked, mark.hidden], [true, false]);
		box.click();
		assert.deepEqual([box.checked, mark.hidden], [false, true]);
	}
}

/* ---------- The script ---------- */

test("the script writes the page from a folder, --check notices a change", t => {
	const dir = folder(t);
	const out = path.join(dir, "lessons.html");
	assert.equal(run("--check", dir).status, 1, "not made yet");
	const made = run(dir);
	assert.equal(made.status, 0, made.stderr);
	assert.equal(run("--check", dir).status, 0);
	const html = fs.readFileSync(out, "utf8");
	checkPage(html);
	checkBox(html);

	const doc = still(html);
	assert.deepEqual([...doc.querySelectorAll("#zh .lesson")].map(l => l.id), ["aa", "bb", "cc"], "the number of the file is the order, 10 after 2");
	assert.deepEqual([...doc.querySelectorAll("#zh .track")].map(p => p.querySelectorAll("li").length), [2, 1]);
	assert.match(doc.querySelector("#zh .track .sec-head p").textContent, /2 堂.*11 分鐘/);
	assert.deepEqual([...doc.querySelectorAll("#en .end a")].map(a => a.getAttribute("href")), ["#bb-en", "#cc-en", "#timetable-en"]);
	assert.equal(doc.querySelector("#aa-stuck-en + .qa a").getAttribute("href"), "#aa-2-en");
	assert.equal(doc.querySelector("#aa-stuck + .qa summary").textContent, "<b>?", "a lesson's text is text, not HTML");
	assert.equal(doc.querySelector("#aa-1 .do").innerHTML, "按「<b>開啟</b>」。");
	assert.match(doc.querySelector("#aa-2 .do").innerHTML, /<b lang="en">Enter<\/b>/);
	assert.equal(doc.querySelector("#cc-1 figcaption").textContent, "示意圖。");

	const file = path.join(dir, "2-bb.json");
	fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace('"minutes":6', '"minutes":8'));
	const old = run("--check", dir);
	assert.equal(old.status, 1);
	assert.match(old.stderr, /out of date.*npm run lessons/);
	assert.equal(fs.readFileSync(out, "utf8"), html, "--check writes nothing");
});

test("the script stops and says what is wrong and where", t => {
	const a = "1-aa.json";
	for (const [name, change, message] of [
		["translation of a step", f => { delete f[a].steps[0].en; }, /1-aa\.json: step 1: "en" is missing/],
		["translation of a text", f => { f[a].steps[0].en.see = " "; }, /1-aa\.json: step 1\.en\.see: empty/],
		["translation of an aside", f => { f[a].steps[0].zh.aside = "字"; }, /step 1: "aside" only in Chinese/],
		["translation of a question", f => { f[a].en.stuck = []; }, /stuck: 1 in Chinese, 0 in English/],
		["a wrong key", f => { f[a].steps[0].zh.dow = "x"; }, /step 1\.zh: "dow" is not a key/],
		["a wrong kind", f => { f[a].steps[0].kind = "photo"; }, /kind is "capture"/],
		["no picture named", f => { delete f[a].steps[0].pictures; }, /needs "pictures"/],
		["a wrong path", f => { f[a].path = "other"; }, /path: "report" or "later"/],
		["file and id", f => { f[a].id = "zz"; }, /1-aa\.json: id: the file of "zz" is zz\.json/],
		["the same id twice", f => { f["11-aa.json"] = f[a]; }, /11-aa\.json: id: "aa" is already taken/],
		["the label in the text", f => { f[a].zh.need = "先準備：論文"; }, /zh\.need: without "先準備"/],
		["JSON", f => { f[a] = "{"; }, /1-aa\.json: not valid JSON/],
		["a picture", (f, dir) => fs.rmSync(path.join(dir, "img", "a-1-en.webp")), /step 1\.en: picture a-1-en\.webp is not in/],
		["not a WebP", (f, dir) => fs.writeFileSync(path.join(dir, "img", "a-1-en.webp"), "x".repeat(40)), /a-1-en\.webp: not a WebP file/],
		["a heavy picture", (f, dir) => fs.appendFileSync(path.join(dir, "img", "a-1-en.webp"), Buffer.alloc(61 * 1024)), /a-1-en\.webp: \d+ KB, at most 60 KB/],
		["a dead page", f => { f[a].steps[1].zh.do = "[x](gone.html?lang=zh)"; }, /step 2\.zh: gone\.html\?lang=zh: there is no site\/gone\.html/],
		["a dead place", f => { f[a].steps[1].zh.do = "[x](start.html?lang=zh#gone)"; }, /start\.html\?lang=zh#gone: no such place/],
		["a dead step", f => { f[a].zh.stuck[0].a = "[x](#aa-9)"; }, /zh\.stuck\[1\]: #aa-9: no such place/],
		["the other language", f => { f[a].steps[1].en.do = "[x](start.html?lang=zh#note)"; }, /step 2\.en: .*add \?lang=en/],
		["a script address", f => { f[a].steps[1].en.do = "[x](javascript:void)"; }, /a full address starts with https/],
		["open bold", f => { f[a].steps[0].en.do = "Press **Open."; }, /step 1\.en: a \*\* or a/],
		["no lessons", f => { for (const k of Object.keys(f)) delete f[k]; }, /No lessons/]
	]) {
		const dir = folder(t, change);
		const { status, stderr } = run(dir);
		assert.equal(status, 1, name);
		assert.match(stderr, message, name);
		assert.ok(!fs.existsSync(path.join(dir, "lessons.html")), name);
	}
});

test("the size of a WebP: lossy, lossless and extended", async t => {
	const { webpSize } = await import(require("node:url").pathToFileURL(SCRIPT));
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "webp-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	const size = (kind, body) => {
		const file = path.join(dir, "x.webp");
		fs.writeFileSync(file, Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBP" + kind + "\0\0\0\0", "latin1"), Buffer.from(body), Buffer.alloc(10)]));
		return webpSize(file);
	};
	const want = { width: 960, height: 601 };
	assert.deepEqual(size("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0xc0, 0x03, 0x59, 0x02]), want);
	const bits = 959 | (600 << 14);
	assert.deepEqual(size("VP8L", [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, bits >>> 24]), want);
	assert.deepEqual(size("VP8X", [0, 0, 0, 0, 0xbf, 0x03, 0, 0x58, 0x02, 0]), want);
	assert.equal(size("NONE", [1]), null);
});

/* ---------- The real page ---------- */

test("lessons.html is up to date with scripts/lessons/", { skip }, () => {
	const { status, stderr } = run("--check");
	assert.equal(status, 0, stderr);
});

test("lessons.html: both languages have the same steps, ids are unique, every link leads somewhere, #read works in both languages", { skip }, () => {
	const html = read("lessons.html");
	checkPage(html);
	assert.equal(still(html).querySelectorAll("#zh .lesson").length, lessonFiles.length);
});

test("lessons.html: the pictures exist and are at most 60 KB; none is left over", { skip }, () => {
	const used = new Set([...still(read("lessons.html")).querySelectorAll(".walk img")].map(i => path.basename(i.getAttribute("src"))));
	for (const f of used) assert.ok(fs.statSync(path.join(PICTURES, f)).size <= 60 * 1024, f);
	if (fs.existsSync(PICTURES)) assert.deepEqual(fs.readdirSync(PICTURES).filter(f => !used.has(f)), []);
});

test("lessons.html: the checkbox marks the timetable, is remembered, and survives blocked storage", { skip }, () => checkBox(read("lessons.html")));

test("lessons.html: the handwriting font has every character that is set in it", { skip }, () => {
	const have = new Set(read("fonts/hand.txt"));
	const missing = new Set();
	for (const el of still(read("lessons.html")).querySelectorAll("#zh main h1, #zh main h2, #zh main h3:not(.walk h3)"))
		for (const c of el.textContent.replace(/\s/g, "")) if (!have.has(c)) missing.add(c);
	assert.deepEqual([...missing], [], "add them to site/fonts/hand.txt and make hand.woff2 again (site/DESIGN.md)");
});
