// The documentation's links resolve: every relative link (and its #anchor, by GitHub's heading slugs) in README.md,
// DESIGN.md, docs/developer.md, docs/guide/*.md and docs/guide/en/*.md, and every link to the repository's docs from the site, the
// plugin's code and the issue forms (github.com/bobyu89/ZotMax/blob/main/…#…, …/ZotMax#… = README.md).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const REPO = "https://github.com/bobyu89/ZotMax";

/** GitHub's heading anchor (github-slugger): lower case, punctuation and symbols dropped, spaces → "-". */
function slug(text) {
	return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "").replace(/ /g, "-");
}

function stripCode(text) {
	return text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
}

const anchorCache = new Map();
function anchorsOf(file) {
	if (anchorCache.has(file)) return anchorCache.get(file);
	let text = fs.readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
	let seen = new Map();
	let out = new Set();
	for (let m of text.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
		let heading = m[1].replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]+>/g, "")
			.replace(/[`*]/g, "").trim();
		let s = slug(heading);
		let n = seen.get(s) || 0;
		seen.set(s, n + 1);
		out.add(n ? `${s}-${n}` : s);
	}
	for (let m of text.matchAll(/<a\s+(?:name|id)="([^"]+)"/g)) out.add(m[1]);
	anchorCache.set(file, out);
	return out;
}

/** "" when the target (a file, optionally #anchor of a Markdown file) exists, else what is wrong. */
function check(target, hash) {
	if (!fs.existsSync(target)) return "no such file";
	if (!hash || hash === "#readme" || !target.endsWith(".md")) return "";
	let anchor = decodeURIComponent(hash.slice(1));
	return anchorsOf(target).has(anchor) ? "" : `no heading for ${hash}`;
}

function repoLink(url) {
	let m = /^https:\/\/github\.com\/bobyu89\/ZotMax(?:\/(?:blob|tree)\/main\/([^#?]*))?(#[^?]*)?$/.exec(url);
	if (!m) return null;
	if (m[1] === undefined && !m[2]) return null;
	return { target: m[1] === undefined ? path.join(ROOT, "README.md") : path.join(ROOT, decodeURIComponent(m[1])), hash: m[2] || "" };
}

const pages = dir => fs.readdirSync(path.join(ROOT, dir)).filter(f => f.endsWith(".md")).map(f => `${dir}/${f}`);
const DOCS = ["README.md", "DESIGN.md", "docs/developer.md", ...pages("docs/guide"), ...pages("docs/guide/en")];

test("the English guide has the same pages as the Chinese one", () => {
	assert.deepEqual(pages("docs/guide/en").map(p => path.basename(p)), pages("docs/guide").map(p => path.basename(p)));
});

test("README, DESIGN, the developer page and the guide: every relative link and anchor resolves", () => {
	let bad = [];
	let count = 0;
	for (let rel of DOCS) {
		let file = path.join(ROOT, rel);
		let text = stripCode(fs.readFileSync(file, "utf8"));
		let links = [...text.matchAll(/\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g)].map(m => m[1])
			.concat([...text.matchAll(/(?:href|src)="([^"]+)"/g)].map(m => m[1]));
		for (let link of links) {
			let target;
			let hash;
			let repo = repoLink(link);
			if (repo) ({ target, hash } = repo);
			else if (/^[a-z][a-z0-9+.-]*:/i.test(link)) continue;
			else {
				let i = link.indexOf("#");
				let p = i < 0 ? link : link.slice(0, i);
				hash = i < 0 ? "" : link.slice(i);
				target = p ? path.resolve(path.dirname(file), decodeURIComponent(p)) : file;
			}
			count++;
			let why = check(target, hash);
			if (why) bad.push(`${rel}: ${link} (${why})`);
		}
	}
	assert.ok(count > 100, `checked ${count} links`);
	assert.deepEqual(bad, []);
});

test("links into the repository's docs from the site, the plugin and the issue forms resolve", () => {
	let bad = [];
	let walk = (dir) => {
		for (let e of fs.readdirSync(dir, { withFileTypes: true })) {
			let p = path.join(dir, e.name);
			if (e.isDirectory()) {
				walk(p);
				continue;
			}
			let text = fs.readFileSync(p, "utf8");
			for (let m of text.matchAll(/https:\/\/github\.com\/bobyu89\/ZotMax[^\s"'`<>)]*/g)) {
				if (m[0].includes("${")) continue;
				let repo = repoLink(m[0]);
				if (!repo) continue;
				let why = check(repo.target, repo.hash);
				if (why) bad.push(`${path.relative(ROOT, p)}: ${m[0]} (${why})`);
			}
		}
	};
	for (let dir of ["site", "content", path.join(".github", "ISSUE_TEMPLATE")]) walk(path.join(ROOT, dir));
	assert.deepEqual(bad, []);
});

test("links to the website's pages resolve: the file, and the place in it, from the README, the guide and the plugin", () => {
	let bad = [];
	let count = 0;
	let made = new Set(["ZotMax.xpi"]);
	let code = fs.readdirSync(path.join(ROOT, "content")).filter(f => f.endsWith(".js")).map(f => `content/${f}`);
	for (let rel of [...DOCS, ...code]) {
		for (let m of fs.readFileSync(path.join(ROOT, rel), "utf8").matchAll(/https:\/\/bobyu89\.github\.io\/ZotMax\/([\w./-]*)(?:\?[\w={}&-]*)?(?:#([\w-]+))?/g)) {
			let file = path.join(ROOT, "site", m[1] || "index.html");
			count++;
			if (made.has(m[1])) continue;
			if (!fs.existsSync(file)) bad.push(`${rel}: ${m[0]} (no such page)`);
			else if (m[2] && !fs.readFileSync(file, "utf8").includes(` id="${m[2]}"`)) bad.push(`${rel}: ${m[0]} (no such place)`);
		}
	}
	assert.ok(count > 20, `checked ${count} links`);
	assert.deepEqual(bad, []);
});

test("the guide describes the OpenRouter button as it works now: a key to paste, or Authorize (SIGN_IN_READY in setup.js)", () => {
	let ready = /\bSIGN_IN_READY: (true|false)/.exec(fs.readFileSync(path.join(ROOT, "content/setup.js"), "utf8"))[1] === "true";
	for (let [file, start] of [["docs/guide/setup.md", "**免費的一種：OpenRouter。**"], ["docs/guide/en/setup.md", "**The free way: OpenRouter.**"]]) {
		let text = fs.readFileSync(path.join(ROOT, file), "utf8").replace(/<!--[\s\S]*?-->/g, "");
		let shown = text.split("\n").filter(l => l.startsWith(start));
		assert.equal(shown.length, 1, `${file}: ${start}`);
		assert.equal(/\*\*Authorize\*\*/.test(shown[0]), ready, `${file}: change that paragraph; the text is in the comment above it`);
	}
});

test("the slug rule matches GitHub's for the headings other files link to", () => {
	assert.equal(slug("Word 的中文 APA 引用"), "word-的中文-apa-引用");
	assert.equal(slug("網頁版 AI（免 API key）"), "網頁版-ai免-api-key");
	assert.equal(slug("🪐 星球與島嶼"), "-星球與島嶼");
	assert.equal(slug("篩選：來源標籤、找重複、篩選標籤、PRISMA 產出與注意事項"), "篩選來源標籤找重複篩選標籤prisma-產出與注意事項");
});
