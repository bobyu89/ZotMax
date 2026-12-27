const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const site = name => path.join(__dirname, "..", "site", name);
const read = name => fs.readFileSync(site(name), "utf8");

function load(lang, phone = false, more = []) {
	const { window } = new JSDOM(read("index.html"), {
		url: "https://bobyu89.github.io/ZotMax/?lang=" + lang, runScripts: "outside-only"
	});
	if (phone) Object.defineProperty(window.navigator, "userAgent", {value: "Android"});
	window.eval(read("home.js"));
	window.zotmaxPage();
	window.eval(read("tutorials.js"));
	window.zotmaxTutorials.push(...more);
	window.eval(read("landing.js"));
	return window;
}

test("the landing page adds lessons in the active language and keeps the three core links in plain HTML", () => {
	const still = new JSDOM(read("index.html"), { url: "https://bobyu89.github.io/ZotMax/" }).window.document;
	for (const lang of ["zh", "en"]) {
		const win = load(lang);
		const doc = win.document;
		const core = still.getElementById(lang).querySelectorAll(".lessons a");
		assert.deepEqual([...core].map(a => a.hash.replace(/-en$/, "")), ["#install", "#note", "#key"]);
		const lessons = [...doc.querySelectorAll(".lessons a")];
		assert.equal(lessons.length, core.length + win.zotmaxTutorials.filter(e => e[lang]).length);
		assert.ok(lessons.some(a => a.textContent.includes("Obsidian")));
		assert.equal(doc.querySelector(".go .pill").hash, "#" + doc.querySelector("section.install").id);
		assert.equal(doc.querySelector(".watch").hash, "#" + doc.querySelector("section.video").id);
		for (const anchor of doc.querySelectorAll('a[href^="#"]')) assert.ok(doc.getElementById(anchor.hash.slice(1)), anchor.href);
		win.close();
	}
});

test("a new lesson needs only a title and link, is rendered as text, and unsafe links are ignored", () => {
	const more = [
		{zh: {title: "<b>新課</b>", href: "classroom.html?lang=zh"}},
		{zh: {title: "invalid", href: "javascript:void(0)"}},
		{zh: {title: "invalid", href: "https://["}}
	];
	const zh = load("zh", false, more);
	const a = zh.document.querySelector(".lessons li:last-child a");
	assert.equal(a.textContent, "<b>新課</b>");
	assert.equal(a.querySelector("b"), null);
	assert.equal(a.href, "https://bobyu89.github.io/ZotMax/classroom.html?lang=zh");
	const en = load("en", false, more);
	assert.ok(!en.document.querySelector(".lessons").textContent.includes("新課"));
	zh.close();
	en.close();
});

test("phone users can try the classroom exercise, open navigation and close it with Escape", () => {
	for (const lang of ["zh", "en"]) {
		const win = load(lang, true);
		const doc = win.document;
		assert.equal(doc.querySelector(".go .pill").getAttribute("href"), "classroom.html?lang=" + lang);
		const menu = doc.querySelector(".menu");
		menu.click();
		assert.equal(menu.getAttribute("aria-expanded"), "true");
		assert.equal(doc.activeElement, doc.querySelector("nav a"));
		doc.dispatchEvent(new win.KeyboardEvent("keydown", {key: "Escape"}));
		assert.equal(doc.activeElement, menu);
		assert.equal(menu.getAttribute("aria-expanded"), "false");
		win.close();
	}
});

test("the landing page ships its own 10,000 points and static fallback", () => {
	const data = fs.readFileSync(site("img/insights.bin"));
	assert.equal(data.length, 10000 * 8);
	for (let i = 7; i < data.length; i += 8) assert.ok(data[i] < 4);
	assert.equal(fs.readFileSync(site("img/insights.webp")).toString("ascii", 8, 12), "WEBP");
});
