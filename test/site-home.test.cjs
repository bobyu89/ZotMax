// site/index.html (three installation steps), site/start.html (every step with a picture) and site/teach.html (one sheet
// for teachers), loaded in jsdom: language choice, #install, #note and #key in both languages, the right Zotero file, copying, what is left without JavaScript,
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
const PAGES = ["index.html", "start.html", "teach.html"];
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

test("which Zotero is new enough, and where to see it: the same on the front page, in the message before class and in the walkthrough", () => {
	const app = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).applications.zotero;
	const [min, max] = [app.strict_min_version, app.strict_max_version].map(v => parseInt(v));
	const plain = el => el.textContent.replace(/\s+/g, " ").trim();
	const of = (page, lang, sel) => plain(still(page).getElementById(lang).querySelector(sel));
	for (const [lang, range, where, keep] of [
		["zh", `${min} 或 ${max}`, "「說明」→「關於 Zotero」（Mac：左上角「Zotero」→「關於 Zotero」）", "原來的論文都會留著"],
		["en", `${min} or ${max}`, "Help → About Zotero (Mac: Zotero → About Zotero)", "Your papers stay"]
	]) {
		const front = of("index.html", lang, ".steps > li"), message = of("teach.html", lang, ".msg"), walk = of("start.html", lang, "main");
		for (const [name, text] of Object.entries({ front, message, walk })) for (const part of [range, where, keep]) assert.ok(text.includes(part), `${lang} ${name}: ${part}`);
		assert.match(message, lang === "zh" ? /上課請帶：裝好 Zotero 的那台電腦、充電器、/ : /Bring to class: the computer you installed Zotero on, its charger,/);
		assert.ok(of("teach.html", lang, ".plan tbody tr").includes(range), "the first row of the plan checks it");
	}
});

test("teacher page: on a school computer the key is removed and OpenRouter signed out before leaving", () => {
	for (const [lang, words] of [["zh", /下課前.*學校電腦.*清空 ZotMax 設定裡的 key.*登出 OpenRouter/], ["en", /Before leaving.*school computer.*Empty the key box in ZotMax’s settings.*sign out of OpenRouter/]]) {
		const last = [...still("teach.html").getElementById(lang).querySelectorAll(".plan tbody tr")].at(-1);
		assert.match(last.textContent.replace(/\s+/g, " "), words);
		assert.ok(last.querySelector(`a[href="start.html?lang=${lang}#keep-safe"]`), "how to do it, with the menus");
	}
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
	for (const css of ["home.css", "zb.css", "landing.css"]) for (const m of read(css).matchAll(/url\(["']?([^"')]+)/g))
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

test("start.html: #install, #note and #key in both languages, and a step's own place, whichever language the link was made in", () => {
	const count = { install: 10, note: 9, key: 18 };
	for (const lang of ["zh", "en"]) {
		const end = lang === "en" ? "-en" : "";
		for (const [id, steps] of Object.entries(count)) {
			const { win, doc } = load("start.html", { search: `?lang=${lang}#${id}` });
			assert.equal(win.scrolledTo, id);
			assert.equal(doc.querySelectorAll(`#${id}`).length, 1);
			const at = doc.getElementById(id);
			const section = at.matches("section") ? at : at.nextElementSibling;
			assert.equal(section.id, id + end);
			const list = [...section.querySelectorAll(".walk > li")];
			assert.deepEqual(list.map(li => li.id), Array.from({ length: steps }, (_, i) => `${id}-${i + 1}${end}`));
			for (const [i, li] of list.entries()) {
				assert.equal(li.querySelector("h3 .n").textContent, String(i + 1));
				assert.ok(li.querySelector(".do").textContent && li.querySelector(".see").textContent, li.id);
				assert.ok(li.querySelector(`img[src$="-${lang}.webp"]`), `${li.id}: a picture in this language`);
			}
		}
		for (const hash of ["key-7", "key-7-en"]) assert.equal(load("start.html", { search: `?lang=${lang}#${hash}` }).win.scrolledTo, `key-7${end}`);
	}
	// Changing the language keeps the place
	const { doc } = load("start.html", { search: "?lang=zh#key-7" });
	const other = doc.querySelector(".mast .lang");
	other.addEventListener("click", e => e.preventDefault());
	other.click();
	assert.equal(new URL(other.href).hash, "#key-7");
});

test("start.html: pages of OpenRouter are drawings and say so; no key but sk-or-v1-••••; links to OpenRouter keep this page open", () => {
	const doc = still("start.html");
	for (const [lang, end, word] of [["zh", "", "示意圖"], ["en", "-en", "Drawing"]]) {
		for (let n = 3; n <= 11; n++) {
			const li = doc.getElementById(`key-${n}${end}`);
			assert.ok(li.querySelector("figcaption").textContent.startsWith(word), li.id);
			assert.ok(li.querySelector("img").alt.startsWith(word), li.id);
		}
		for (const n of [16, 17]) assert.match(doc.getElementById(`key-${n}${end}`).querySelector("figcaption").textContent, /示範內容|Example text/);
		assert.match(doc.getElementById(lang).textContent, /••••|sk-or-v1-/);
	}
	const html = read("start.html");
	for (const m of html.matchAll(/sk-or-v1-(.{0,4})/g)) assert.doesNotMatch(m[1], /^[0-9a-z]/i);
	for (const a of doc.querySelectorAll('a[href*="openrouter.ai"]')) {
		assert.ok(["https://openrouter.ai/keys", "https://openrouter.ai/settings/privacy"].includes(a.href), a.href);
		assert.equal(a.target, "_blank");
	}
	for (const f of fs.readdirSync(path.join(SITE, "img", "start"))) {
		assert.ok(html.includes(`img/start/${f}"`), `${f} is used`);
		assert.ok(fs.statSync(path.join(SITE, "img", "start", f)).size < 60 * 1024, `${f}: under 60 KB`);
	}
});

test("start.html: the buttons and the messages under 卡住了？ are the program's own, in both languages", () => {
	const dir = path.join(ROOT, "locale", "en-US", "catalog");
	const all = fs.readdirSync(dir).flatMap(f => Object.entries(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))).filter(([, v]) => typeof v === "string");
	// The panel on the right has its texts in Fluent
	const ftl = l => Object.fromEntries([...fs.readFileSync(path.join(ROOT, "locale", l, "zotero-bridge.ftl"), "utf8").matchAll(/^(\S+) = (.+)$/gm)].map(m => [m[1], m[2]]));
	const panel = ftl("en-US");
	for (const [id, zh] of Object.entries(ftl("zh-TW"))) if (panel[id]) all.push([zh, panel[id]]);
	// Texts with a blank for the kind of model or the service, filled in as for OpenRouter's free models
	for (const [k, v] of all.filter(([k]) => k.includes("{0}"))) for (const [zh, en] of [["免費", "free"], ["OpenRouter", "OpenRouter"]]) all.push([k.replace("{0}", zh), v.replace("{0}", en)]);
	const plain = s => s.replace(/’/g, "'");
	const doc = still("start.html");
	const text = lang => plain(doc.getElementById(lang).querySelector("main").textContent);
	for (const zh of ["選一篇 PDF…", "打開 PDF", "接上 AI…", "連接 OpenRouter（免費）", "接上", "幫剛才那篇寫初稿", "用 ChatGPT、Claude 或 Gemini 的網頁", "接上 AI（可以不接）",
		"選一篇論文，做成第一份筆記", "第一份筆記做好了", "接好了", "AI 初稿寫好了", "複製提示詞（含全文）", "儲存 AI 筆記並同步", "再查一次", "換資料夾…", "開啟筆記檔", "完整 AI 筆記", "主要發現"]) {
		const names = all.filter(([k]) => k === zh).map(([, v]) => plain(v));
		assert.ok(names.length, `${zh}: in the program`);
		assert.ok(text("zh").includes(zh), zh);
		assert.ok(names.some(n => text("en").includes(n)), `${zh}: ${names}`);
	}
	const messages = lang => [...doc.querySelectorAll(`#stuck${lang === "en" ? "-en" : ""} summary`)].map(s => plain(s.textContent)).filter(s => /^[「“]/.test(s)).map(s => s.slice(1, -1).replace(/…$/, "").trim());
	const [zh, en] = [messages("zh"), messages("en")];
	assert.equal(zh.length, 17);
	assert.equal(en.length, 17);
	zh.forEach((m, i) => assert.ok(all.some(([k, v]) => k.includes(m) && plain(v).includes(en[i])), `${m} / ${en[i]}`));
});

test("start.html: what is sent to the AI company is said where it happens: the first draft, a later sync, the website; and how to leave a shared computer", () => {
	const doc = still("start.html");
	const say = (id, end) => doc.getElementById(id + end).textContent.replace(/\s+/g, " ");
	for (const id of ["key-14", "without-key"]) {
		assert.match(say(id, ""), /病人資料/, id);
		assert.match(say(id, "-en"), /patient data/, id);
	}
	// Sync asks for the draft that is missing (ai: "missing"), so the page names the command that doesn't
	assert.match(say("key", ""), /按「同步」就會把論文送給 AI 公司.*「動作」裡的「同步，不呼叫 AI」/);
	assert.match(say("key", "-en"), /Sync sends it to the AI company.*press Sync without AI, under Actions/);
	assert.match(say("keep-safe", ""), /公用電腦或學校電腦.*清空/);
	assert.match(say("keep-safe", "-en"), /shared or school computer.*empty the box/);
	// From the front page to the same list
	for (const lang of ["zh", "en"]) assert.ok(still("index.html").getElementById(lang).querySelector(`#stuck${lang === "en" ? "-en" : ""} a[href="start.html?lang=${lang}#stuck"], details a[href="start.html?lang=${lang}#stuck"]`), lang);
});

test("start.html: one film for the installation and one for the key, in each language, with its transcript", () => {
	const doc = still("start.html");
	for (const lang of ["zh", "en"]) {
		const players = [...doc.getElementById(lang).querySelectorAll("video")];
		assert.deepEqual(players.map(v => v.querySelector("source").getAttribute("src")), ["install", "key"].map(n => `video/${n}-${lang}.mp4`));
		for (const [i, name] of ["install", "key"].entries()) {
			const v = players[i];
			assert.ok(v.closest("section").id.startsWith(name));
			assert.ok(v.controls && !v.autoplay);
			assert.equal(v.getAttribute("preload"), "none");
			assert.equal(v.getAttribute("poster"), `video/${name}-${lang}.webp`);
			assert.ok(doc.getElementById(v.getAttribute("aria-labelledby")).textContent);
			const script = doc.getElementById(`transcript-${name}-${lang}`);
			assert.ok(!script.hasAttribute("data-waiting") && script.textContent.length > 300, `${name}-${lang}: the transcript is in the page`);
			assert.ok(still("teach.html").getElementById(lang).querySelector(`a[download][href="video/${name}-${lang}.mp4"]`), "for the USB stick");
			assert.ok(fs.existsSync(path.join(SITE, "video", `${name}-${lang}.webp`)));
			const mp4 = fs.readFileSync(path.join(SITE, "video", `${name}-${lang}.mp4`));
			assert.ok(mp4.length <= 8 * 1024 * 1024, "at most 8 MB");
			assert.ok(mp4.indexOf("moov") < mp4.indexOf("mdat"), "plays before it is all there");
		}
	}
});

test("the handwriting font has every character that is set in it", () => {
	const have = new Set(read("fonts/hand.txt"));
	const missing = new Set();
	for (const page of PAGES) {
		const doc = still(page);
		// The landing page uses handwriting only for the student's question.
		const handwritten = page === "index.html" ? ".hand" : ".zh main h1, .zh main h2, .zh main h3:not(.walk h3), .hand";
		for (const el of doc.querySelectorAll(handwritten))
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
