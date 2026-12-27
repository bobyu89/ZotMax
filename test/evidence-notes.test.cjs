// 證據摘記與下一步 (content/evidence-notes.js): the pure part, then reading and writing the records of a real folder
// (sub-folders, sync copies, a later ZotMax's notes, a renamed file, two notes of the same name) with a small Zotero.
// The panel and the project page on top of it: sidepanel-smoke and project-smoke.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const E = require("../content/evidence-notes.js");
const R = require("../content/records.js");

const PROJECT = { key: "library/collections/A", name: "碩論" };
const TIME = new Date(2026, 11, 20, 9).getTime();
const evidence = (id, over) => Object.assign({ id: `evidence-${id}`, type: "evidence", project: PROJECT.key, name: PROJECT.name, time: TIME, text: `摘記 ${id}`, source: "library/PAPER1", steps: [], refs: [] }, over);

test("IDs are the records' own kind; a day is 12/20, Dec 20 in English, with the year when it is another one", () => {
	let ids = new Set(Array.from({ length: 200 }, () => E.newID(TIME)));
	assert.equal(ids.size, 200);
	for (let id of ids) assert.match(id, R.ID);
	let now = new Date(2026, 11, 26);
	assert.deepEqual([E.dayLabel(TIME, now), E.dayLabel(TIME, now, "en-US")], ["12/20", "Dec 20"]);
	let old = new Date(2025, 2, 4).getTime();
	assert.deepEqual([E.dayLabel(old, now), E.dayLabel(old, now, "en-US")], ["2025/3/4", "Mar 4, 2025"]);
	assert.equal(E.dayLabel(0, now), "");
});

test("the project offered: the deepest collections only; the one open in the main window, else the last project page, else the deepest", () => {
	let rows = [{ key: "A", above: [] }, { key: "A1", above: ["A"] }, { key: "B", above: [] }, { key: "A1x", above: ["A1", "A"] }];
	assert.deepEqual(E.deepest(rows).map(r => r.key), ["B", "A1x"]);
	let offered = E.deepest(rows);
	assert.equal(E.preferred(offered, ["B", "A"]), "B");
	assert.equal(E.preferred(offered, ["A", "B"]), "A1x", "a project's sub-collection is the project");
	assert.equal(E.preferred(offered, ["", "somewhere else"]), "A1x");
	assert.equal(E.preferred([], ["A"]), "");
});

test("the annotation of a record, whether ZotMax in Zotero or its Obsidian plugin wrote it", () => {
	assert.equal(E.annotationRef({ annotation: "ANN1", source: "library/PAPER1" }), "library/ANN1");
	assert.equal(E.annotationRef({ annotation: "", source: "", uri: "zotero://open-pdf/groups/12/items/PDF1?page=3&annotation=ANN2" }), "groups/12/ANN2");
	assert.equal(E.annotationRef({ source: "library/PAPER1", uri: "zotero://select/library/items/PAPER1" }), "");
});

test("a claim asks to be checked when it cites a retracted paper or a note that is gone, until the student says it is dealt with", () => {
	let claim = (id, refs, over) => evidence(id, Object.assign({ type: "claim", source: "", refs: refs.map(r => ({ role: "support", id: `evidence-${r}` })) }, over));
	let all = [
		evidence("good", { project: "library/collections/OTHER" }), evidence("bad", { source: "library/GONE1", time: TIME + 5 }),
		claim("c1", ["good"]), claim("c2", ["good", "bad"]), claim("c3", ["nowhere"]), claim("c4", ["bad"], { reviewed: "2026-12-24" }),
		{ id: "evidence-later", newer: true },
	];
	let mine = E.select(all, k => k === PROJECT.key, source => source === "library/GONE1");
	assert.deepEqual(mine.evidence.map(r => [r.id, r.retracted]), [["evidence-bad", true]], "another project's note is not listed, but it counts for the claim");
	assert.deepEqual(Object.fromEntries(mine.claims.map(r => [r.id.slice(-2), r.check])), { c1: false, c2: true, c3: true, c4: false });
});

// ---------- with files ----------

/** The Zotero this module needs: 碩論 (A) with 居家 (A1), and one paper. */
function zotero(prefs = {}) {
	let collections = [
		{ id: 1, key: "A", name: "碩論", parentID: null, libraryID: 1, deleted: false }, { id: 2, key: "A1", name: "居家", parentID: 1, libraryID: 1, deleted: false },
	];
	let logged = [];
	global.Zotero = {
		Prefs: { get: k => prefs[k], set: (k, v) => { prefs[k] = v; } },
		Collections: { getByParent: id => collections.filter(c => c.parentID === id) },
		Libraries: { userLibraryID: 1 }, Items: { getByLibraryAndKey: () => false },
		logError: e => logged.push(e), debug: () => {},
	};
	global.PathUtils = { join: (...p) => path.join(...p), filename: p => path.basename(p) };
	let reads = [];
	global.IOUtils = {
		exists: async p => fs.existsSync(p), getChildren: async p => (await fsp.readdir(p)).map(n => path.join(p, n)),
		stat: async (p) => {
			let s = await fsp.stat(p);
			return { type: s.isDirectory() ? "directory" : "regular", size: s.size, lastModified: s.mtimeMs };
		},
		readUTF8: async (p) => { reads.push(p); return fsp.readFile(p, "utf8"); },
		writeUTF8: (p, t) => fsp.writeFile(p, t), makeDirectory: p => fsp.mkdir(p, { recursive: true }),
	};
	global.ZB = {
		adapter: { libraryInfo: () => ({ path: "library" }) }, languages: { language: "zh-TW" },
		project: { collectionForKey: key => collections.find(c => `library/collections/${c.key}` === key) || null },
		retraction: { isRetracted: () => false },
		main: { makeNotesDir: dir => IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true }) },
	};
	return { collections, prefs, logged, reads };
}

test.after(() => {
	for (let k of ["Zotero", "PathUtils", "IOUtils", "ZB"]) delete global[k];
});

async function folder() {
	let vaultPath = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-evidence-"));
	let dir = path.join(vaultPath, "ZotMax", "Records");
	return { vaultPath, dir, file: (name, text) => (fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }), fs.writeFileSync(path.join(dir, name), text), path.join(dir, name)) };
}

test("reading: sub-folders, sub-collections by their current name, one row per note of a sync conflict, a later ZotMax's notes counted only, other files ignored", async () => {
	let z = zotero();
	let f = await folder();
	assert.deepEqual(await E.read(f, PROJECT.key), { steps: [], evidence: [], claims: [], newer: 0, missing: false }, "nothing saved yet");
	let one = evidence("one");
	f.file("one.md", R.note(one));
	let copy = f.file("one (conflicted copy).md", R.note(Object.assign({}, one, { text: "改過的一句" })));
	fs.utimesSync(copy, new Date(), new Date(Date.now() + 60000));
	f.file("自己整理/two.md", R.note(evidence("two", { project: "library/collections/A1", name: "舊名字", time: TIME + 1, next: "查附錄" })));
	f.file("later.md", R.note(evidence("later")).replace("zm_version: 1", "zm_version: 2"));
	f.file("隨手記.md", "# 沒有屬性的筆記");
	f.file("圖.png", "x");
	let got = await E.read(f, PROJECT.key);
	assert.deepEqual(got.evidence.map(r => [r.text, r.sub, r.rel]), [["摘記 two", "居家", "ZotMax/Records/自己整理/two.md"], ["改過的一句", "", "ZotMax/Records/one (conflicted copy).md"]]);
	assert.deepEqual(got.steps.map(s => [s.text, s.sub]), [["查附錄", "居家"]]);
	assert.equal(got.newer, 1);
	assert.deepEqual((await E.read(f, "library/collections/A1")).evidence.map(r => [r.text, r.sub]), [["摘記 two", ""]]);
	// Unchanged files are not read again; a changed one is
	z.reads.length = 0;
	await E.read(f, PROJECT.key);
	assert.deepEqual(z.reads, []);
	fs.writeFileSync(copy, R.note(Object.assign({}, one, { text: "又改了" })));
	fs.utimesSync(copy, new Date(), new Date(Date.now() + 120000));
	assert.equal((await E.read(f, PROJECT.key)).evidence[1].text, "又改了");
	assert.deepEqual(z.reads, [copy]);
	// The folder is gone: said, not an empty project
	assert.equal((await E.read({ vaultPath: f.vaultPath + "-gone" }, PROJECT.key)).missing, true);
	assert.deepEqual(z.logged, []);
});

test("writing: a note never replaces another; a step follows its file when that was renamed; a vanished one is no error; a missing folder is never made", async () => {
	zotero();
	let f = await folder();
	let a = await E.addStep(f, PROJECT, "  寫信問圖書館 ");
	let b = await E.addStep(f, PROJECT, "寫信問圖書館");
	assert.deepEqual([path.basename(b.file), a.id === b.id], [path.basename(a.file).replace(".md", " (2).md"), false]);
	let steps = (await E.read(f, PROJECT.key)).steps;
	assert.deepEqual(steps.map(s => s.text), ["寫信問圖書館", "寫信問圖書館"]);
	let mine = steps.find(s => s.id === a.id);
	let moved = path.join(f.dir, "sub", "圖書館.md");
	fs.mkdirSync(path.dirname(moved));
	fs.renameSync(a.file, moved);
	await E.rewordStep(f, mine, "打電話問圖書館");
	assert.match(fs.readFileSync(moved, "utf8"), /- \[ \] 打電話問圖書館/);
	assert.equal(R.parse(fs.readFileSync(moved, "utf8")).text, "打電話問圖書館");
	mine = (await E.read(f, PROJECT.key)).steps.find(s => s.id === a.id);
	await E.finishStep(f, mine);
	assert.match(fs.readFileSync(moved, "utf8"), /- \[x\] 打電話問圖書館/);
	fs.unlinkSync(b.file);
	assert.equal(await E.finishStep(f, steps.find(s => s.id === b.id)), false, "nothing was finished: the page has to say so");
	assert.deepEqual((await E.read(f, PROJECT.key)).steps, []);

	await assert.rejects(E.addStep(f, PROJECT, " \n "), e => e instanceof E.Problem && e.message === E.MESSAGES.emptyStep);
	let gone = { vaultPath: f.vaultPath + "-gone" };
	await assert.rejects(E.addStep(gone, PROJECT, "一步"), e => e instanceof E.Problem && e.message === E.MESSAGES.noFolder(gone.vaultPath));
	assert.equal(fs.existsSync(gone.vaultPath), false);
	// A later ZotMax's note is never rewritten
	let later = f.file("later.md", R.note(evidence("later")).replace("zm_version: 1", "zm_version: 2"));
	let was = fs.readFileSync(later, "utf8");
	await assert.rejects(E.update(f, { id: "evidence-later", file: later }, { text: "新的一句" }), e => e.message === E.MESSAGES.newer);
	assert.equal(fs.readFileSync(later, "utf8"), was);
});

test("changing a note writes only what the student changed: an edit in Obsidian meanwhile is never lost", async () => {
	zotero();
	let f = await folder();
	let file = f.file("one.md", R.note(evidence("one")));
	let read = () => R.parse(fs.readFileSync(file, "utf8"));
	let [mine] = (await E.read(f, PROJECT.key)).evidence;
	let edit = (from, to) => fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(from, to));

	// Sentence and project changed in Obsidian; here only the project is chosen anew, or nothing at all
	edit("\n摘記 one\n", "\n看 [[Chen 2024]] 的表 2\n");
	edit(`zm_project: "${PROJECT.key}"`, 'zm_project: "local-abcd"');
	let now = await E.update(f, mine, { text: mine.text, project: PROJECT });
	assert.deepEqual([now.text, now.project, now.rel], ["看 [[Chen 2024]] 的表 2", "local-abcd", "ZotMax/Records/one.md"]);
	assert.match(fs.readFileSync(file, "utf8"), /\n看 \[\[Chen 2024\]\] 的表 2\n/, "the link is still one");
	now = await E.update(f, mine, { text: mine.text, project: { key: "library/collections/A1", name: "碩論/居家" } });
	assert.deepEqual([read().project, read().name, read().text], ["library/collections/A1", "碩論/居家", "看 [[Chen 2024]] 的表 2"]);

	// Both sides changed the sentence: nothing is written, the message shows the other one; then it is the student's choice
	let was = fs.readFileSync(file, "utf8");
	let problem = await E.update(f, mine, { text: "我改的一句", project: PROJECT }).catch(e => e);
	assert.ok(problem instanceof E.Problem);
	assert.equal(problem.message, E.MESSAGES.changed("看 [[Chen 2024]] 的表 2"));
	assert.equal(fs.readFileSync(file, "utf8"), was);
	await E.update(f, problem.record, { text: "我改的一句" });
	assert.equal(read().text, "我改的一句");
});

test("a highlight that has a note already doesn't get a second one", async () => {
	zotero();
	let f = await folder();
	f.file("one.md", R.note(evidence("one", { annotation: "ANN1" })));
	let what = { data: { libraryPath: "library", key: "PAPER1" }, ann: { key: "ANN1", type: "highlight", text: "x" }, text: "另一句", project: PROJECT };
	let problem = await E.save(f, what).catch(e => e);
	assert.equal(problem.message, E.MESSAGES.changed("摘記 one"));
	assert.equal(problem.record.id, "evidence-one");
	assert.deepEqual(fs.readdirSync(f.dir), ["one.md"]);
});

test("without a notes folder the steps are in the pref; a folder chosen later hides none of them; a broken pref counts as empty", async () => {
	let z = zotero();
	let none = { vaultPath: "" };
	await E.addStep(none, PROJECT, "一");
	await E.addStep(none, { key: "library/collections/A1", name: "碩論/居家" }, "二");
	let f = await folder();
	await E.addStep(f, PROJECT, "三");
	let steps = (await E.read(f, PROJECT.key)).steps;
	assert.deepEqual(steps.map(s => [s.text, s.sub, !!s.file]).sort(), [["一", "", false], ["三", "", true], ["二", "居家", false]]);
	await E.rewordStep(f, steps.find(s => s.text === "二"), "二改");
	assert.equal(await E.finishStep(f, steps.find(s => s.text === "一")), true);
	assert.equal(await E.finishStep(f, steps.find(s => s.text === "一")), false);
	assert.deepEqual((await E.read(none, PROJECT.key)).steps.map(s => s.text), ["二改"]);
	z.prefs["extensions.zotero-bridge.evidenceNotes.steps"] = "[broken";
	assert.deepEqual((await E.read(none, PROJECT.key)).steps, []);
});
