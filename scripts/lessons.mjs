// Makes site/lessons.html, the picture lessons for after the installation, from scripts/lessons/*.json and
// site/img/lessons/*.webp, both languages in one file:
//   node scripts/lessons.mjs            writes the page
//   node scripts/lessons.mjs --check    exits 1 when the page is out of date
//   node scripts/lessons.mjs [--check] <folder>   the same for <folder>/*.json, <folder>/img/*.webp and <folder>/lessons.html
// How to add or change a lesson: site/DESIGN.md, 加一堂圖解課. The look of a step is the <style> of site/start.html, copied
// into the page, so run this again after a change there; what only this page has is at the end of site/home.css.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = join(root, "site");
const HOME = "https://bobyu89.github.io/ZotMax/";
const LANGS = ["zh", "en"];
const PATHS = ["report", "later"];
const MAX_KB = 60;
/** Files of the website that only the deployment makes (.github/workflows/pages.yml) */
const MADE = new Set(["ZotMax.xpi", "appraisal-tools.js", "query-check.js"]);

const BRIDGE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 11h1.5V8.6A5.6 5.6 0 0 1 8 4.5a5.6 5.6 0 0 1 5.5 4.1V11H15v1.5H1zm3 0h1.5V9.2a2.6 2.6 0 0 1 5 0V11H12V8.8A4.1 4.1 0 0 0 8 6a4.1 4.1 0 0 0-4 2.8z"/></svg>';
const DESCRIPTION = "裝好 Zotero 和 ZotMax 以後，一堂一堂做：從把論文放進 Zotero，到寫進報告。After the installation, one lesson at a time: from your first papers to your report.";

/** The page's own words. The lessons' words are in scripts/lessons/. */
const WORDS = {
	zh: {
		title: "裝好以後，一堂一堂做｜ZotMax",
		skip: "跳到課表", site: "網站", start: "安裝和第一份筆記", here: "圖解課", teach: "給老師", guide: "使用說明",
		guideHref: "https://github.com/bobyu89/ZotMax/blob/main/docs/guide/README.md",
		onPage: "這一頁", timetable: "課表",
		h1: "裝好以後，一堂一堂做", lede: "每一堂做一件事，從把論文放進 Zotero，到寫進報告。",
		install: "還沒裝 Zotero 和 ZotMax？先做<a href=\"start.html?lang=zh#install\">安裝和第一份筆記</a>，再回來。",
		phone: "這些課要在電腦上做。可以用手機看這一頁，在電腦上操作。",
		paths: { report: "交一份文獻報告", later: "有需要再看" },
		sum: { report: (n, m) => `${n} 堂，照順序做，一共大約 ${m} 分鐘。`, later: (n, m) => `${n} 堂，跟你的作業有關再做，一共大約 ${m} 分鐘。` },
		minutes: m => `${m} 分鐘`, mark: "做完了",
		about: (n, m) => `第 ${n} 堂，大約 ${m} 分鐘`,
		result: "做完你會有", need: "先準備", after: "做完會這樣：", drawing: "示意圖。",
		stuck: "卡住了？", more: "延伸閱讀", done: "這堂做完了",
		next: t => `下一堂：${t}`, optional: t => `有需要再看：${t}`, back: "回到課表",
		foot: "<a href=\"./?lang=zh\">回首頁</a> · <a href=\"https://github.com/bobyu89/ZotMax/issues/new?template=bug.yml\">回報問題</a>（公開的，請不要寫病人資料，也不要貼 key）",
		other: '<a class="lang" href="?lang=en#en" hreflang="en" lang="en">English</a>'
	},
	en: {
		title: "After the installation, one lesson at a time | ZotMax",
		skip: "Skip to the timetable", site: "Website", start: "Install and first note", here: "Lessons", teach: "For teachers", guide: "User guide",
		guideHref: "https://github.com/bobyu89/ZotMax/blob/main/docs/guide/en/README.md",
		onPage: "On this page", timetable: "Timetable",
		h1: "After the installation, one lesson at a time", lede: "Each lesson does one thing, from putting your papers into Zotero to writing your report.",
		install: "Zotero and ZotMax not installed yet? Do <a href=\"start.html?lang=en#install-en\">the installation and your first note</a>, then come back.",
		phone: "You need a computer for these lessons. You can read this page on your phone and do the steps on the computer.",
		paths: { report: "Hand in a literature report", later: "When you need it" },
		sum: { report: (n, m) => `${n} ${n === 1 ? "lesson" : "lessons, in this order"}. About ${m} minutes in all.`, later: (n, m) => `${n} ${n === 1 ? "lesson" : "lessons"}, for when your work asks for it. About ${m} minutes in all.` },
		minutes: m => `${m} minutes`, mark: "Done",
		about: (n, m) => `Lesson ${n}, about ${m} minutes`,
		result: "You will have", need: "Before you start", after: "Afterwards: ", drawing: "Drawing.",
		stuck: "Stuck?", more: "Read more", done: "Done",
		next: t => `Next lesson: ${t}`, optional: t => `When you need it: ${t}`, back: "Back to the timetable",
		foot: "<a href=\"./?lang=en\">Home page</a> · <a href=\"https://github.com/bobyu89/ZotMax/issues/new?template=bug.yml\">Report a problem</a> (public, so no patient data and no key, please)",
		other: '<a class="lang" href="?lang=zh#zh" hreflang="zh-Hant" lang="zh-Hant">中文</a>'
	}
};
/** Every page of a language has its ids: read-3 in Chinese, read-3-en in English */
const END = { zh: "", en: "-en" };

const escape = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Width and height from the header of a WebP file (lossy, lossless or extended); null when it is not one. */
export function webpSize(file) {
	const b = readFileSync(file);
	if (b.length < 30 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
	const kind = b.toString("latin1", 12, 16);
	if (kind === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
	if (kind === "VP8L") {
		const bits = b.readUInt32LE(21);
		return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
	}
	if (kind === "VP8X") return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
	return null;
}

const isObject = v => !!v && typeof v === "object" && !Array.isArray(v);

/** Reads and checks the lessons. Every mistake goes to problems, with the file and the place in it. */
function readLessons(folder, problems) {
	const files = existsSync(folder) ? readdirSync(folder).filter(f => f.endsWith(".json")) : [];
	files.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
	const lessons = [];
	for (const file of files) {
		const bad = (place, why) => problems.push(`${file}: ${place ? `${place}: ` : ""}${why}`);
		let l;
		try {
			l = JSON.parse(readFileSync(join(folder, file), "utf8"));
		}
		catch (e) {
			bad("", `not valid JSON (${e.message})`);
			continue;
		}
		const before = problems.length;
		const keys = (value, place, needed, optional = []) => {
			if (!isObject(value)) {
				bad(place, "missing, or not an object { }");
				return false;
			}
			for (const k of needed) if (!(k in value)) bad(place, `"${k}" is missing`);
			for (const k of Object.keys(value)) if (!needed.includes(k) && !optional.includes(k)) bad(place, `"${k}" is not a key of the format`);
			return true;
		};
		const text = (value, place) => {
			if (value !== undefined && (typeof value !== "string" || !value.trim())) bad(place, "empty, or not a text");
		};
		const list = (value, place) => {
			if (value === undefined) return [];
			if (Array.isArray(value)) return value;
			bad(place, "not a list [ ]");
			return [];
		};
		if (!keys(l, "", ["id", "path", "minutes", "zh", "en", "steps"])) continue;
		if (!/^[a-z]+$/.test(l.id)) bad("id", "small letters a to z only");
		else if (!new RegExp(`^(\\d+-)?${l.id}\\.json$`).test(file)) bad("id", `the file of "${l.id}" is ${l.id}.json, or a number before it: 3-${l.id}.json`);
		if (lessons.some(o => o.id === l.id) || ["timetable", "zh", "en"].includes(l.id)) bad("id", `"${l.id}" is already taken`);
		if (!PATHS.includes(l.path)) bad("path", `"report" or "later", not ${JSON.stringify(l.path)}`);
		if (!Number.isInteger(l.minutes) || l.minutes < 1) bad("minutes", "a whole number");
		for (const lang of LANGS) {
			if (!keys(l[lang], lang, ["nav", "title", "result", "need"], ["stuck", "more"])) continue;
			for (const k of ["nav", "title", "result", "need"]) text(l[lang][k], `${lang}.${k}`);
			for (const k of ["result", "need"]) if (String(l[lang][k]).startsWith(WORDS[lang][k])) bad(`${lang}.${k}`, `without "${WORDS[lang][k]}": the page prints it`);
			for (const [k, parts] of [["stuck", ["q", "a"]], ["more", ["text", "href"]]]) list(l[lang][k], `${lang}.${k}`).forEach((entry, i) => {
				const place = `${lang}.${k}[${i + 1}]`;
				if (keys(entry, place, parts)) for (const p of parts) text(entry[p], `${place}.${p}`);
			});
		}
		if (isObject(l.zh) && isObject(l.en)) for (const k of ["stuck", "more"]) {
			const [zh, en] = LANGS.map(lang => list(l[lang][k], k).length);
			if (zh !== en) bad(k, `${zh} in Chinese, ${en} in English: a translation is missing`);
		}
		const steps = list(l.steps, "steps");
		if (!steps.length) bad("steps", "none");
		steps.forEach((s, i) => {
			const place = `step ${i + 1}`;
			if (!keys(s, place, ["kind", "zh", "en"], ["pictures"])) return;
			if (!["capture", "drawing", "none"].includes(s.kind)) bad(place, `kind is "capture", "drawing" or "none", not ${JSON.stringify(s.kind)}`);
			const pictures = list(s.pictures, `${place}.pictures`);
			if (s.kind === "none" ? pictures.length : !pictures.length) bad(place, s.kind === "none" ? 'kind "none" has no pictures' : `kind "${s.kind}" needs "pictures"`);
			for (const p of pictures) if (!/^[a-z0-9-]+$/.test(p)) bad(`${place}.pictures`, `${JSON.stringify(p)}: the name without the language and .webp, such as "${l.id}-${i + 1}"`);
			for (const lang of LANGS) {
				if (!keys(s[lang], `${place}.${lang}`, ["title", "do", "see", ...(pictures.length ? ["alt"] : [])], ["aside", "alt"])) continue;
				for (const k of ["title", "do", "see", "aside"]) text(s[lang][k], `${place}.${lang}.${k}`);
				if (pictures.length) text(s[lang].alt, `${place}.${lang}.alt`);
			}
			if (isObject(s.zh) && isObject(s.en) && ("aside" in s.zh) !== ("aside" in s.en)) bad(place, `"aside" only in ${"aside" in s.zh ? "Chinese" : "English"}: a translation is missing`);
		});
		if (problems.length === before) lessons.push({ ...l, file });
	}
	return PATHS.flatMap(p => lessons.filter(l => l.path === p));
}

/** The page of the lessons in folder, with the pictures in pictures: { html, problems, count }. html is "" when there are problems. */
export function build({ folder = join(root, "scripts", "lessons"), pictures = join(SITE, "img", "lessons") } = {}) {
	const problems = [];
	const lessons = readLessons(folder, problems);
	const ids = new Set(["timetable", ...lessons.flatMap(l => [l.id, ...(l.zh.stuck?.length ? [`${l.id}-stuck`] : []), ...l.steps.map((s, i) => `${l.id}-${i + 1}`)])]);

	/** The address for the page, checked. A place on this page is written the same in both languages: #read-3. */
	const address = (href, lang, bad) => {
		const here = /^(?:lessons\.html(?:\?[^#]*)?)?#(.+)$/.exec(href);
		if (here) {
			const id = here[1].replace(/-en$/, "");
			if (!ids.has(id)) bad(`${href}: no such place on this page`);
			return `#${id}${END[lang]}`;
		}
		if (/^https:\/\/[^\s/]+\.[^\s/]+/.test(href)) return href;
		const [, file, query, hash] = /^([^?#]*)(\?[^#]*)?(?:#(.*))?$/.exec(href);
		if (/^[a-z][a-z0-9+.-]*:/i.test(href) || file.startsWith("/")) {
			bad(`${href}: a full address starts with https://, another one is relative to site/`);
			return href;
		}
		const target = file === "./" ? "index.html" : file;
		if (MADE.has(target)) return href;
		if (!target || !existsSync(join(SITE, target))) bad(`${href}: there is no site/${target}`);
		else if (target.endsWith(".html")) {
			if (!new RegExp(`[?&]lang=${lang}\\b`).test(query || "")) bad(`${href}: add ?lang=${lang}, or the reader may land in the other language`);
			if (hash && !readFileSync(join(SITE, target), "utf8").includes(` id="${hash}"`)) bad(`${href}: no such place on that page`);
		}
		return href;
	};
	/** **bold** and [text](address); in Chinese, what is in 「」 in the action (press) is a name on the screen and bold, as on start.html */
	const rich = (text, lang, bad, press = false) => {
		const bold = s => `<b${lang === "zh" && /^[\x20-\x7e…–’]+$/.test(s) ? ' lang="en"' : ""}>${s}</b>`;
		let html = escape(text)
			.replace(/\[([^\]]+)\]\(([^()\s]+)\)/g, (_, words, href) => `<a href="${escape(address(href.replace(/&amp;/g, "&"), lang, bad))}">${words}</a>`)
			.replace(/\*\*(.+?)\*\*/g, (_, words) => bold(words));
		if (press && lang === "zh") html = html.split(/(<b\b.*?<\/b>)/).map((s, i) => i % 2 ? s : s.replace(/「([^「」<>]+)」/g, (_, words) => `「${bold(words)}」`)).join("");
		if (/\*\*|\]\(/.test(html)) bad("a ** or a [text](address) is not complete");
		return html;
	};
	const picture = (name, lang, alt, bad) => {
		const file = join(pictures, `${name}-${lang}.webp`);
		if (!existsSync(file)) {
			bad(`picture ${name}-${lang}.webp is not in ${relative(process.cwd(), pictures) || "."}`);
			return "";
		}
		const size = webpSize(file);
		if (!size || size.width !== 960) bad(`picture ${name}-${lang}.webp: ${size ? `${size.width} px wide, not 960` : "not a WebP file"}`);
		const kb = readFileSync(file).length / 1024;
		if (kb > MAX_KB) bad(`picture ${name}-${lang}.webp: ${Math.ceil(kb)} KB, at most ${MAX_KB} KB`);
		return `<img src="img/lessons/${name}-${lang}.webp" width="480" height="${size ? Math.round(size.height / 2) : 0}" alt="${escape(alt)}" loading="lazy">`;
	};

	const lesson = (l, n, lang) => {
		const w = WORDS[lang];
		const end = END[lang];
		const t = l[lang];
		const badAt = place => why => problems.push(`${l.file}: ${place}: ${why}`);
		const steps = l.steps.map((s, i) => {
			const bad = badAt(`step ${i + 1}.${lang}`);
			const x = s[lang];
			const say = [
				`<h3><span class="n">${i + 1}</span> <span>${rich(x.title, lang, bad)}</span></h3>`,
				`<p class="do">${rich(x.do, lang, bad, true)}</p>`,
				`<p class="see"><span class="vh">${w.after}</span>${rich(x.see, lang, bad)}</p>`,
				...(x.aside ? [`<p class="aside">${rich(x.aside, lang, bad)}</p>`] : [])
			];
			// Two pictures of one step have one description, so the second is not read out again
			const images = (s.pictures || []).map((p, k) => picture(p, lang, k ? "" : x.alt, bad));
			return `      <li id="${l.id}-${i + 1}${end}">
        <div class="say">
          ${say.join("\n          ")}
        </div>${images.length ? `
        <figure>
          ${[...images, ...(s.kind === "drawing" ? [`<figcaption>${w.drawing}</figcaption>`] : [])].join("\n          ")}
        </figure>` : ""}
      </li>`;
		});
		const next = lessons[n];
		const [nextHref, nextText] = !next ? ["timetable", w.back] : [next.id, (next.path === l.path ? w.next : w.optional)(escape(next[lang].title))];
		return `
  <section class="part lesson" id="${l.id}${end}" aria-labelledby="h-${l.id}${end}">
    <div class="sec-head">
      <h2 id="h-${l.id}${end}">${escape(t.title)}</h2>
      <p>${w.about(n, l.minutes)}</p>
    </div>
    <dl class="facts">
      <div><dt>${w.result}</dt><dd>${rich(t.result, lang, badAt(`${lang}.result`))}</dd></div>
      <div><dt>${w.need}</dt><dd>${rich(t.need, lang, badAt(`${lang}.need`))}</dd></div>
    </dl>
    <ol class="walk">
${steps.join("\n")}
    </ol>${t.stuck?.length ? `
    <h3 id="${l.id}-stuck${end}">${w.stuck}</h3>
    <div class="qa">
${t.stuck.map((s, i) => `      <details><summary><span>${escape(s.q)}</span></summary><p>${rich(s.a, lang, badAt(`${lang}.stuck[${i + 1}]`))}</p></details>`).join("\n")}
    </div>` : ""}${t.more?.length ? `
    <h3>${w.more}</h3>
    <ul class="plain reading">
${t.more.map((m, i) => `      <li><a href="${escape(address(m.href, lang, badAt(`${lang}.more[${i + 1}]`)))}">${escape(m.text)}</a></li>`).join("\n")}
    </ul>` : ""}
    <div class="end">
      <label class="done" hidden><input type="checkbox" data-lesson="${l.id}" autocomplete="off"> ${w.done}</label>
      <a class="btn big ghost" href="#${nextHref}${end}">${nextText}</a>
    </div>
  </section>`;
	};

	const track = (path, lang) => {
		const w = WORDS[lang];
		const mine = lessons.filter(l => l.path === path);
		if (!mine.length) return "";
		return `
    <div class="track">
      <div class="sec-head">
        <h2>${w.paths[path]}</h2>
        <p>${w.sum[path](mine.length, mine.reduce((sum, l) => sum + l.minutes, 0))}</p>
      </div>
      <ol>
${mine.map(l => `        <li>
          <span class="n">${lessons.indexOf(l) + 1}</span>
          <div><a href="#${l.id}${END[lang]}">${escape(l[lang].title)}</a><p>${rich(l[lang].result, lang, () => {})}</p></div>
          <p class="when">${w.minutes(l.minutes)}<span class="mark" data-mark="${l.id}" hidden>${w.mark}</span></p>
        </li>`).join("\n")}
      </ol>
    </div>`;
	};

	const page = lang => {
		const w = WORDS[lang];
		const end = END[lang];
		return `<div class="${lang}" id="${lang}" lang="${lang === "zh" ? "zh-Hant" : "en"}">
<a class="skip" href="#timetable${end}">${w.skip}</a>
<header class="mast">
  <div class="mast-in">
    <a class="brand" href="./?lang=${lang}">${BRIDGE}ZotMax</a>
    <nav aria-label="${w.site}">
      <a href="start.html?lang=${lang}">${w.start}</a>
      <span class="here" aria-current="page">${w.here}</span>
      <a href="teach.html?lang=${lang}">${w.teach}</a>
      <a href="${w.guideHref}">${w.guide}</a>
    </nav>
    ${w.other}
  </div>
</header>
<nav class="parts" aria-label="${w.onPage}">
  <div>
${[["timetable", w.timetable], ...lessons.map(l => [l.id, escape(l[lang].nav)])].map(([id, name]) => `    <a href="#${id}${end}">${name}</a>`).join("\n")}
  </div>
</nav>

<main class="start">
  <h1>${w.h1}</h1>
  <p class="lede">${w.lede}</p>
  <p class="note info before">${w.install}</p>
  <p class="phone note warn">${w.phone}</p>

  <section class="timetable" id="timetable${end}" aria-label="${w.timetable}">${PATHS.map(p => track(p, lang)).join("")}
  </section>
${lessons.map((l, i) => lesson(l, i + 1, lang)).join("\n")}
</main>

<footer class="foot">
  <p>${w.foot}</p>
</footer>
</div>`;
	};

	const style = /<style>\n([\s\S]*?)<\/style>/.exec(readFileSync(join(SITE, "start.html"), "utf8"))?.[1];
	if (!style) problems.push("site/start.html: its <style> is gone; this page takes the look of the steps from it");
	const html = `<!doctype html>
<!-- Made by scripts/lessons.mjs from scripts/lessons/*.json. Don't edit this file: change the lesson, then npm run lessons. -->
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title data-en="${WORDS.en.title}">${WORDS.zh.title}</title>
<meta name="description" content="${DESCRIPTION}">
<meta name="theme-color" content="#16233F">
<meta property="og:type" content="website">
<meta property="og:site_name" content="ZotMax">
<meta property="og:title" content="${WORDS.zh.title}">
<meta property="og:description" content="${DESCRIPTION}">
<meta property="og:url" content="${HOME}lessons.html">
<meta property="og:image" content="${HOME}img/share.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="alternate" hreflang="zh-Hant" href="${HOME}lessons.html?lang=zh">
<link rel="alternate" hreflang="en" href="${HOME}lessons.html?lang=en">
<link rel="preload" href="fonts/hand.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="zb.css">
<link rel="stylesheet" href="home.css">
<!-- From start.html -->
<style>
${style}</style>
<script src="home.js"></script>
</head>
<body class="lessons">

<!-- ==================== 中文 ==================== -->
${page("zh")}

<!-- ==================== English ==================== -->
${page("en")}

<script>zotmaxPage();</script>
</body>
</html>
`;
	return { html: problems.length ? "" : html, problems: [...new Set(problems)], count: lessons.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const args = process.argv.slice(2);
	const check = args.includes("--check");
	const other = args.find(a => a !== "--check");
	const fail = (...lines) => {
		console.error(lines.join("\n"));
		process.exit(1);
	};
	if (other?.startsWith("-")) fail(`Unknown option ${other}. node scripts/lessons.mjs [--check] [folder]`);
	const folder = other ? resolve(other) : join(root, "scripts", "lessons");
	const out = other ? join(folder, "lessons.html") : join(SITE, "lessons.html");
	const { html, problems, count } = build(other ? { folder, pictures: join(folder, "img") } : {});
	if (problems.length) fail(`${basename(out)} not made:`, ...problems.map(p => `  ${p}`));
	if (!count) fail(`No lessons (*.json) in ${folder}`);
	if (!check) {
		writeFileSync(out, html);
		console.log(`${out}: ${count} lessons`);
	}
	else if (!existsSync(out) || readFileSync(out, "utf8") !== html) fail(`${out} is out of date: run npm run lessons`);
}
