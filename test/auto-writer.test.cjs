// The auto-writer's pure helpers (design 1.1.0 §2.3, §4.3): the marker of <folder>/.zotmax/auto-writer.json, who
// decides, and the .gitignore that 「建立 .gitignore」 creates or completes.
const test = require("node:test");
const assert = require("node:assert/strict");
const AW = require("../content/auto-writer.js");

const BLOCK = `# ZotMax：用 GitHub 同步筆記（Zotero 設定 → ZotMax → 同步 → 筆記資料夾 →「建立 .gitignore」）
# 每台電腦自己的 Obsidian 視窗配置
.obsidian/workspace.json
.obsidian/workspace-mobile.json
# Obsidian 的垃圾桶
.trash/
# 系統和暫存檔
.DS_Store
Thumbs.db
desktop.ini
*.tmp
# PDF 留在 Zotero：GitHub 不收超過 100 MB 的檔案
*.pdf
# 這兩個一定要同步：哪台電腦負責自動更新、ZotMax 產生的 citation key
!.zotmax/
!.zotero-bridge-citekeys.json
`;

test("constants: the marker's place and the .gitignore block", () => {
	assert.equal(AW.MARKER_DIR, ".zotmax");
	assert.equal(AW.MARKER_FILE, "auto-writer.json");
	assert.equal(AW.GITIGNORE_LINES.join("\n") + "\n", BLOCK);
	assert.deepEqual(AW.GITIGNORE_RULES, BLOCK.split("\n").filter(l => l && !l.startsWith("#")));
	// The marker must be synced: never ignored by the block
	assert.ok(!AW.GITIGNORE_RULES.some(r => /^\.zotmax/.test(r)));
});

test("parseMarker: none, unreadable, valid", () => {
	for (let v of [null, undefined, "", "  \n\t"]) assert.equal(AW.parseMarker(v), null, JSON.stringify(v));
	for (let bad of [
		"{", "not json", "<<<<<<< HEAD\n{\"v\":1,\"deviceId\":\"a\"}\n=======\n{\"v\":1,\"deviceId\":\"b\"}\n>>>>>>> origin/main\n",
		"[]", "3", "null", "\"x\"",
		JSON.stringify({ v: 0, deviceId: "abc" }), JSON.stringify({ deviceId: "abc" }), JSON.stringify({ v: "x", deviceId: "abc" }),
		JSON.stringify({ v: 1, deviceId: "" }), JSON.stringify({ v: 1, deviceId: "   " }), JSON.stringify({ v: 1 }), JSON.stringify({ v: 1, deviceId: {} }),
	]) {
		assert.deepEqual(AW.parseMarker(bad), { invalid: true }, bad);
	}
	assert.deepEqual(AW.parseMarker(JSON.stringify({ v: 1, deviceId: " k3J9xQ2mZ7aB ", name: " 研究室桌機 ", claimedAt: "2026-12-11T02:15:00.000Z", extra: true })),
		{ v: 1, deviceId: "k3J9xQ2mZ7aB", name: "研究室桌機", claimedAt: "2026-12-11T02:15:00.000Z" });
	// A later version still names its device; a BOM (a Windows editor) is fine; missing name/claimedAt are empty
	assert.deepEqual(AW.parseMarker("﻿" + JSON.stringify({ v: 2, deviceId: "x" })), { v: 2, deviceId: "x", name: "", claimedAt: "" });
});

test("buildMarker: the documented JSON (tab-indented, trailing newline); round trip through parseMarker", () => {
	let m = { deviceId: "k3J9xQ2mZ7aB", name: "研究室桌機", claimedAt: "2026-12-11T02:15:00.000Z" };
	let text = AW.buildMarker(m);
	assert.equal(text, `{
\t"about": "ZotMax：哪台電腦負責自動更新這個筆記資料夾（自動同步、撤稿提醒、定時搜尋）。要換電腦：Zotero 設定 → ZotMax → 同步 → 筆記資料夾 →「改由這台電腦負責」。",
\t"v": 1,
\t"deviceId": "k3J9xQ2mZ7aB",
\t"name": "研究室桌機",
\t"claimedAt": "2026-12-11T02:15:00.000Z"
}
`);
	assert.deepEqual(AW.parseMarker(text), Object.assign({ v: 1 }, m));
	// A name with quotes survives
	assert.equal(AW.parseMarker(AW.buildMarker({ deviceId: "a", name: "Bob's \"PC\"", claimedAt: "" })).name, "Bob's \"PC\"");
});

test("decide: claim, unreadable, mine, other", () => {
	assert.equal(AW.decide(null, "me"), "claim");
	assert.equal(AW.decide({ invalid: true }, "me"), "unreadable");
	assert.equal(AW.decide(AW.parseMarker(AW.buildMarker({ deviceId: "me" })), "me"), "mine");
	assert.equal(AW.decide(AW.parseMarker(AW.buildMarker({ deviceId: "you" })), "me"), "other");
	// No id yet on this profile: someone else's
	assert.equal(AW.decide({ v: 1, deviceId: "you" }, ""), "other");
});

test("mergeGitignore: none → the exact block", () => {
	for (let v of [null, undefined, "", "\n  \n"]) {
		let r = AW.mergeGitignore(v);
		assert.equal(r.text, BLOCK);
		assert.deepEqual(r.added, AW.GITIGNORE_RULES);
		assert.equal(r.complete, false);
	}
	// The block itself is complete and stays byte for byte
	assert.deepEqual(AW.mergeGitignore(BLOCK), { text: BLOCK, added: [], complete: true });
});

test("mergeGitignore: partial → only the missing lines under their comments, order kept, nothing removed; idempotent", () => {
	let mine = "node_modules/\n.DS_Store\n  *.pdf  \n# my own comment: .trash/\n";
	let r = AW.mergeGitignore(mine);
	assert.equal(r.complete, false);
	assert.deepEqual(r.added, [".obsidian/workspace.json", ".obsidian/workspace-mobile.json", ".trash/", "Thumbs.db", "desktop.ini", "*.tmp",
		"!.zotmax/", "!.zotero-bridge-citekeys.json"]);
	assert.equal(r.text, mine + `
# ZotMax：用 GitHub 同步筆記（Zotero 設定 → ZotMax → 同步 → 筆記資料夾 →「建立 .gitignore」）
# 每台電腦自己的 Obsidian 視窗配置
.obsidian/workspace.json
.obsidian/workspace-mobile.json
# Obsidian 的垃圾桶
.trash/
# 系統和暫存檔
Thumbs.db
desktop.ini
*.tmp
# 這兩個一定要同步：哪台電腦負責自動更新、ZotMax 產生的 citation key
!.zotmax/
!.zotero-bridge-citekeys.json
`);
	assert.ok(r.text.startsWith(mine), "the user's lines first, untouched");
	// No duplicates: every rule once
	for (let rule of AW.GITIGNORE_RULES) assert.equal(r.text.split("\n").filter(l => l.trim() === rule).length, 1, rule);
	// Second call: complete, unchanged
	assert.deepEqual(AW.mergeGitignore(r.text), { text: r.text, added: [], complete: true });
});

test("mergeGitignore: a user's .* stays above and !.zotmax/ ends last; no final newline; CRLF kept; one blank line only", () => {
	let r = AW.mergeGitignore(".*\n.zotmax/");
	assert.ok(r.text.startsWith(".*\n.zotmax/\n\n# ZotMax："), "a newline, then one blank line");
	let lines = r.text.trimEnd().split("\n");
	assert.equal(lines.indexOf(".*"), 0);
	assert.ok(lines.indexOf("!.zotmax/") > lines.indexOf(".zotmax/"));
	assert.equal(lines[lines.length - 1], "!.zotero-bridge-citekeys.json");
	assert.equal(lines[lines.length - 2], "!.zotmax/");
	// Already ends with a blank line: none added
	let blank = AW.mergeGitignore("a\n\n");
	assert.ok(blank.text.startsWith("a\n\n# ZotMax："));
	// CRLF file: the appended lines use CRLF too
	let crlf = AW.mergeGitignore("a\r\nb\r\n");
	assert.ok(crlf.text.startsWith("a\r\nb\r\n\r\n# ZotMax："));
	assert.ok(!/[^\r]\n/.test(crlf.text), "no bare LF");
	// Everything there but out of order and with comments of the user's: complete, untouched
	let shuffled = AW.GITIGNORE_RULES.slice().reverse().map(r => `  ${r}`).join("\n") + "\n# mine\n";
	assert.deepEqual(AW.mergeGitignore(shuffled), { text: shuffled, added: [], complete: true });
});
