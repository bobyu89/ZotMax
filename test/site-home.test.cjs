// site/index.html (three installation steps) and site/teach.html (one sheet for teachers), loaded in jsdom:
// language choice, #install in both languages, the right Zotero file, copying, what is left without JavaScript,
// local links, and that the pages need no other website.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const SITE = path.join(ROOT, "site");
const URL_ = "https://bobyu89.github.io/ZotMax/";
const read = f => fs.readFileSync(path.join(SITE, f), "utf8");
const PAGES = ["index.html", "teach.html"];
const UA = {
	windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36",
	mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18 Safari/605.1.15",
	linux: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
	iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1",
	android: "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36"
};

function load(page, { search = "", language = "zh-TW", ua = UA.windows, touch = 0, copy } = {}) {
	const errors = [];
	const vc = new VirtualConsole();
	vc.on("jsdomError", e => errors.push(e.message));
	const html = read(page).replace('<script src="home.js"></script>', () => `<script>${read("home.js")}</script>`);
	const dom = new JSDOM(html, {
		url: URL_ + (page === "index.html" ? "" : page) + search,
		runScripts: "dangerously", virtualConsole: vc,
		beforeParse(win) {
			for (const [k, value] of Object.entries({ languages: [language], language, userAgent: ua, maxTouchPoints: touch, clipboard: copy && { writeText: copy } }))
				Object.defineProperty(win.navigator, k, { value, configurable: true });
			win.HTMLElement.prototype.scrollIntoView = function () { win.scrolledTo = this.id; };
		}
	});
	return { win: dom.window, doc: dom.window.document, errors };
}
/** The page as a browser without JavaScript has it */
const still = page => new JSDOM(read(page), { url: URL_ }).window.document;

test("language: ?lang= first, then the browser; only the chosen one is left", () => {
	for (const page of PAGES) {
		for (const [search, language, want] of [["", "zh-TW", "zh"], ["", "zh-CN", "zh"], ["", "en-US", "en"], ["", "ja-JP", "en"], ["?lang=en", "zh-TW", "en"], ["?lang=zh", "en-US", "zh"], ["?lang=xx", "zh-TW", "zh"]]) {
			const { doc, errors } = load(page, { search, language });
			assert.deepEqual(errors, []);
			assert.equal(doc.documentElement.lang, want === "zh" ? "zh-Hant" : "en", `${page}${search} ${language}`);
			assert.deepEqual([...doc.querySelectorAll("#zh, #en")].map(e => e.id), [want]);
			assert.equal(/[一-鿿]/.test(doc.title), want === "zh");
			// The switch leads to the other language
			assert.equal(new URL(doc.querySelector(".mast .lang").href).searchParams.get("lang"), want === "zh" ? "en" : "zh");
		}
	}
});

test("#install is the installation in both languages (the plugin, the README and old links use it)", () => {
	for (const lang of ["zh", "en"]) {
		const { win, doc } = load("index.html", { search: `?lang=${lang}#install` });
		assert.equal(doc.querySelectorAll("#install").length, 1);
		assert.equal(win.scrolledTo, "install");
		const at = doc.getElementById("install");
		const section = at.matches("section") ? at : at.nextElementSibling;
		assert.equal(section.querySelectorAll(".steps > li").length, 3);
	}
});

test("without JavaScript both languages, both downloads and the way between them are there", () => {
	for (const page of PAGES) {
		const doc = still(page);
		for (const lang of ["zh", "en"]) {
			const block = doc.getElementById(lang);
			assert.ok(block.querySelector("main h1"));
			assert.ok(block.querySelector('a[href="ZotMax.xpi"]'));
			assert.match(block.querySelector('a[href*="zotero.org"]').href, /^https:\/\/www\.zotero\.org\//);
			const other = new URL(block.querySelector(".lang").href);
			assert.equal(other.hash, lang === "zh" ? "#en" : "#zh");
		}
		// A button that needs the script is not shown before the script runs
		for (const b of doc.querySelectorAll("button")) assert.ok(b.hidden, b.textContent);
	}
});

test("the Zotero button gives the file for this computer; a phone is told to use a computer", () => {
	const button = (ua, touch) => {
		const { doc } = load("index.html", { ua, touch });
		const a = doc.querySelector("a[data-zotero]");
		return [new URL(a.href).searchParams.get("platform"), a.querySelector("[data-os]").textContent, doc.documentElement.classList.contains("on-phone")];
	};
	assert.deepEqual(button(UA.windows), ["win-x64", "Windows", false]);
	assert.deepEqual(button(UA.mac), ["mac", "Mac", false]);
	assert.deepEqual(button(UA.linux), ["linux-x86_64", "Linux", false]);
	assert.equal(button(UA.iphone)[2], true);
	assert.equal(button(UA.android)[2], true);
	assert.equal(button(UA.mac, 5)[2], true, "iPad says it is a Mac");
});

test("step 1 says what to do with the download: one line, for this computer; without JavaScript both, each with its name", () => {
	const css = read("home.css").replace(/\s+/g, " ");
	assert.ok(css.includes(".phone, .mac, .win { display: none; }"));
	assert.ok(css.includes("html:not(.js) .mac, .on-mac .mac, html:not(.js) .win, .on-win .win { display: block; }"));
	const shown = (ua, touch) => [...load("index.html", { ua, touch }).doc.documentElement.classList].filter(c => /^on-(win|mac)$/.test(c));
	assert.deepEqual(shown(UA.windows), ["on-win"]);
	assert.deepEqual(shown(UA.mac), ["on-mac"]);
	for (const [ua, touch] of [[UA.linux], [UA.iphone], [UA.android], [UA.mac, 5]]) assert.deepEqual(shown(ua, touch), [], ua);
	const doc = still("index.html");
	for (const lang of ["zh", "en"]) {
		const step = doc.getElementById(lang).querySelector(".steps > li");
		for (const [c, name] of [["win", "Windows"], ["mac", "Mac"]]) {
			const line = step.querySelector(`p.${c}`);
			assert.match(line.querySelector(".nojs").textContent, new RegExp(`^${name}`));
			assert.match(line.textContent, /Zotero/);
		}
	}
});

test("the pages name the start window's buttons as the program does", () => {
	const setup = fs.readFileSync(path.join(ROOT, "content", "setup.js"), "utf8");
	const en = JSON.parse(fs.readFileSync(path.join(ROOT, "locale", "en-US", "catalog", "setup.js.json"), "utf8"));
	const zh = "選一篇 PDF…";
	assert.ok(setup.includes(zh));
	assert.ok(still("teach.html").getElementById("zh").textContent.includes(`「${zh}」`));
	assert.ok(JSON.stringify(en).includes("Choose a PDF…"));
	assert.ok(still("teach.html").getElementById("en").textContent.includes("Choose a PDF…"));
});

test("the plugin is saved as ZotMax.xpi: the page asks for it, the deployment makes it", () => {
	const wf = fs.readFileSync(path.join(ROOT, ".github", "workflows", "pages.yml"), "utf8");
	assert.match(wf, /cp "dist\/zotero-bridge-\$\(node -p "require\('\.\/manifest\.json'\)\.version"\)\.xpi" site\/ZotMax\.xpi[\s\S]*upload-pages-artifact/);
	for (const p of ['"dist/**"', '"manifest.json"']) assert.ok(wf.includes(`- ${p}`), `deploys when ${p} changes`);
	for (const page of PAGES) for (const a of still(page).querySelectorAll('a[href$=".xpi"]')) assert.equal(a.getAttribute("href"), "ZotMax.xpi");
});

test("teacher page: copies the message as one line, says so, and selects it when the browser refuses", async () => {
	let copied;
	const ok = load("teach.html", { copy: async t => { copied = t; } });
	const b = ok.doc.querySelector("[data-copy]");
	assert.equal(b.hidden, false);
	b.click();
	await new Promise(r => setTimeout(r));
	assert.equal(copied, ok.doc.getElementById(b.dataset.copy).textContent.trim().replace(/\s+/g, " "));
	assert.match(copied, /bobyu89\.github\.io\/ZotMax/);
	assert.equal(b.textContent, b.dataset.done);
	for (const copy of [undefined, async () => { throw new Error("NotAllowedError"); }]) {
		const no = load("teach.html", { copy });
		const c = no.doc.querySelector("[data-copy]");
		c.click();
		await new Promise(r => setTimeout(r));
		assert.equal(c.textContent, c.dataset.failed);
		assert.ok(no.win.getSelection().toString().includes("bobyu89.github.io/ZotMax"));
	}
});

test("every local link, picture and #place exists; nothing is loaded from another website", () => {
	const made = new Set(["ZotMax.xpi", "appraisal-tools.js", "query-check.js"]);
	const bad = [];
	for (const page of PAGES) {
		const doc = still(page);
		for (const el of doc.querySelectorAll("[href], [src]")) {
			const link = el.getAttribute("href") || el.getAttribute("src");
			const loads = el.matches("[src], link[rel=stylesheet], link[rel=preload], link[rel=icon]");
			if (/^https?:/.test(link)) {
				if (loads) bad.push(`${page} loads ${link}`);
				continue;
			}
			const [, file, hash] = /^([^?#]*)[^#]*(?:#(.*))?$/.exec(link);
			const target = !file ? page : file === "./" ? "index.html" : file;
			if (!made.has(target) && !fs.existsSync(path.join(SITE, target))) bad.push(`${page}: ${link}`);
			else if (hash && !still(target).getElementById(hash)) bad.push(`${page}: ${link} (no such place)`);
		}
		for (const img of doc.querySelectorAll("img")) assert.ok(img.alt && img.getAttribute("width") && img.getAttribute("height"), img.src);
		assert.equal(doc.querySelectorAll("iframe").length, 0);
	}
	for (const css of ["home.css", "zb.css"]) for (const m of read(css).matchAll(/url\(["']?([^"')]+)/g))
		if (/^https?:/.test(m[1]) || !fs.existsSync(path.join(SITE, m[1]))) bad.push(`${css}: ${m[1]}`);
	assert.deepEqual(bad, []);
});

test("the film: one player per language, loaded only when asked, with a transcript; #video in both languages (the plugin links to it)", () => {
	const doc = still("index.html");
	for (const lang of ["zh", "en"]) {
		const section = doc.getElementById(lang === "zh" ? "video" : "video-en");
		const players = doc.getElementById(lang).querySelectorAll("video");
		assert.equal(players.length, 1);
		assert.ok(section.contains(players[0]));
		assert.ok(players[0].controls);
		assert.match(doc.getElementById(players[0].getAttribute("aria-labelledby")).textContent, /75/, "has a name");
		assert.equal(players[0].getAttribute("preload"), "none");
		assert.equal(players[0].autoplay, false);
		assert.equal(players[0].getAttribute("poster"), `video/intro-${lang}.webp`);
		assert.equal(players[0].querySelector("source").getAttribute("src"), `video/intro-${lang}.mp4`);
		assert.match(section.querySelector("details").textContent, /Install Plugin From File/);
		assert.ok(doc.getElementById(lang).querySelector(`.go a[href="#${section.id}"]`), "a button at the top");
		assert.ok(still("teach.html").getElementById(lang).querySelector(`a[download][href="video/intro-${lang}.mp4"]`), "for the USB stick");
		assert.ok(fs.existsSync(path.join(SITE, "video", `intro-${lang}.webp`)));
		const mp4 = fs.readFileSync(path.join(SITE, "video", `intro-${lang}.mp4`));
		assert.ok(mp4.length < 8 * 1024 * 1024, "at most 8 MB");
		assert.ok(mp4.indexOf("moov") < mp4.indexOf("mdat"), "plays before it is all there");

		const page = load("index.html", { search: `?lang=${lang}#video` });
		assert.equal(page.win.scrolledTo, "video");
		assert.equal(page.doc.querySelectorAll("#video").length, 1);
		const at = page.doc.getElementById("video");
		assert.equal((at.matches("section") ? at : at.nextElementSibling).querySelector("source").getAttribute("src"), `video/intro-${lang}.mp4`);
	}
});

test("the handwriting font has every character that is set in it", () => {
	const have = new Set(read("fonts/hand.txt"));
	const missing = new Set();
	for (const page of PAGES) {
		const doc = still(page);
		// English headings use the ordinary font (home.css)
		for (const el of doc.querySelectorAll(".zh main h1, .zh main h2, .zh main h3, .hand"))
			for (const c of el.textContent.replace(/\s/g, "")) if (!have.has(c)) missing.add(c);
	}
	for (const c of "0123456789") if (!have.has(c)) missing.add(c);
	assert.deepEqual([...missing], [], "add them to site/fonts/hand.txt and make hand.woff2 again (site/DESIGN.md)");
});

test("both languages say the same: same steps, questions, links and table rows", () => {
	for (const page of PAGES) {
		const doc = still(page);
		const shape = lang => ["h2", "h3", ".steps > li", "details", "img", "tr", ".btn", "main a"].map(s => `${s} ${doc.getElementById(lang).querySelectorAll(s).length}`);
		assert.deepEqual(shape("en"), shape("zh"), page);
	}
});
