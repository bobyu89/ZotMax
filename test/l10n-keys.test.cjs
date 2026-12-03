// Fluent message IDs used anywhere in the plugin exist in both locales: data-l10n-id in the windows, `l10n:` and
// `l10nID:` in the catalogs, the STRINGS tables of the windows that localize in code (setup.js, …) with their
// zh-TW fallback equal to the zh-TW FTL. The setup wizard's messages are all used (1.0.0 dropped
// zotero-bridge-setup-summary-notes-none), and its 試一次 hint with no notes place names the plain folder too.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const CONTENT = path.join(ROOT, "content");

/** Messages by ID: { value, attrs } (a multi-line value is joined with "\n"). */
function messages(locale) {
	let text = fs.readFileSync(path.join(ROOT, "locale", locale, "zotero-bridge.ftl"), "utf8");
	let out = new Map();
	let current = null;
	for (let line of text.split("\n")) {
		let m = /^([a-z][a-z0-9-]*)\s*=\s*(.*)$/.exec(line);
		let a = /^\s+\.([a-z-]+)\s*=\s*(.*)$/.exec(line);
		if (m) {
			current = { value: m[2], attrs: {} };
			out.set(m[1], current);
		}
		else if (current && a) {
			current.attrs[a[1]] = a[2];
		}
		else if (current && /^\s+\S/.test(line)) {
			current.value += "\n" + line.trim();
		}
		else {
			current = null;
		}
	}
	return out;
}

function sources(re) {
	return fs.readdirSync(CONTENT).filter(f => re.test(f)).map(f => [f, fs.readFileSync(path.join(CONTENT, f), "utf8")])
		.concat([["bootstrap.js", fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8")]]);
}

const ZH = messages("zh-TW");
const EN = messages("en-US");

test("both locales define exactly the same messages", () => {
	assert.deepEqual([...ZH.keys()].filter(id => !EN.has(id)), [], "only in zh-TW");
	assert.deepEqual([...EN.keys()].filter(id => !ZH.has(id)), [], "only in en-US");
});

test("every message ID the windows and catalogs use exists in both locales", () => {
	let used = new Map();
	let add = (id, file) => {
		if (id === "zotero-bridge-prefs") return; // the settings pane's own id, not a message
		used.set(id, file);
	};
	for (let [file, text] of sources(/\.(js|xhtml)$/)) {
		for (let m of text.matchAll(/data-l10n-id="([^"]+)"/g)) add(m[1], file);
		for (let m of text.matchAll(/\b(?:l10n|l10nID|l10nId)\s*:\s*"(zotero-bridge-[a-z0-9-]+)"/g)) add(m[1], file);
		for (let m of text.matchAll(/"data-l10n-id"\s*[:,]\s*"(zotero-bridge-[a-z0-9-]+)"/g)) add(m[1], file);
		for (let m of text.matchAll(/setAttributes\([^,()]+,\s*"(zotero-bridge-[a-z0-9-]+)"/g)) add(m[1], file);
		for (let m of text.matchAll(/\[\s*"(zotero-bridge-[a-z0-9-]+)",\s*"/g)) add(m[1], file);
	}
	assert.ok(used.size > 300, `found ${used.size} IDs`);
	let missing = [...used].filter(([id]) => !ZH.has(id) || !EN.has(id)).map(([id, file]) => `${id} (${file})`);
	assert.deepEqual(missing, []);
});

test("the zh-TW fallback text in code equals the zh-TW FTL (value or attribute)", () => {
	let differ = [];
	for (let [file, text] of sources(/\.js$/)) {
		for (let m of text.matchAll(/\[\s*"(zotero-bridge-[a-z0-9-]+)",\s*"((?:[^"\\]|\\.)*)"\s*\]/g)) {
			let fallback = JSON.parse(`"${m[2]}"`);
			let msg = ZH.get(m[1]);
			if (!msg) continue; // reported by the test above
			if (msg.value.trim() !== fallback && !Object.values(msg.attrs).includes(fallback)) differ.push(`${m[1]} (${file})`);
		}
	}
	assert.deepEqual(differ, []);
});

test("setup wizard: every zotero-bridge-setup-* message is used by setup.js (no leftover like summary-notes-none)", () => {
	let setup = fs.readFileSync(path.join(CONTENT, "setup.js"), "utf8");
	let unused = [...ZH.keys()].filter(id => id.startsWith("zotero-bridge-setup-") && !setup.includes(`"${id}"`));
	assert.deepEqual(unused, []);
	assert.equal(ZH.has("zotero-bridge-setup-summary-notes-none"), false);
	assert.equal(EN.has("zotero-bridge-setup-summary-notes-none"), false);
});

test("setup wizard: 試一次 with no notes place points back to Obsidian, the plain folder and Notion", () => {
	let id = "zotero-bridge-setup-try-no-target";
	assert.match(ZH.get(id).value, /一般資料夾/);
	assert.match(ZH.get(id).value, /Obsidian/);
	assert.match(ZH.get(id).value, /Notion/);
	assert.match(EN.get(id).value, /plain folder/);
	let setup = fs.readFileSync(path.join(CONTENT, "setup.js"), "utf8");
	assert.ok(setup.includes(`tryNoTarget: ["${id}", "${ZH.get(id).value}"]`), "setup.js mirrors the zh-TW text");
});
