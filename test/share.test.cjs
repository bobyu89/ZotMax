const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const SITE = path.join(__dirname, "..", "site");
const HOME = "https://bobyu89.github.io/ZotMax/";
const doc = page => new JSDOM(fs.readFileSync(path.join(SITE, page), "utf8")).window.document;

test("a page shared in LINE, Teams or Slack shows its own title, a sentence and the picture", () => {
	for (const page of fs.readdirSync(SITE).filter(f => f.endsWith(".html") && f !== "404.html")) {
		const d = doc(page);
		const og = name => d.querySelector(`meta[property="og:${name}"]`)?.content;
		assert.equal(og("title"), d.title, page);
		assert.ok(og("description")?.length > 20, page);
		assert.equal(og("url"), HOME + (page === "index.html" ? "" : page));
		assert.ok(og("image")?.startsWith(HOME) && fs.existsSync(path.join(SITE, og("image").slice(HOME.length))), page);
	}
});

test("404.html works from any address: full paths, both languages, every link exists", () => {
	const links = [...doc("404.html").querySelectorAll("[href]")].map(a => a.getAttribute("href"));
	for (const lang of ["zh", "en"]) assert.ok(links.some(l => l.endsWith("?lang=" + lang)));
	for (const link of links) {
		assert.match(link, /^\/ZotMax\//);
		const file = link.replace("/ZotMax/", "").replace(/\?.*/, "") || "index.html";
		assert.ok(fs.existsSync(path.join(SITE, file)), link);
	}
});
