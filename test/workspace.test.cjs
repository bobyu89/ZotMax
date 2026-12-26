const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const { JSDOM } = require("jsdom");
const Records = require("../content/records.js");
const core = require("../content/core.js");
const readZip = require("./read-zip.cjs");
const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file));
const plugin = readZip(read("site/ZotMax-Plugin.zip"));
const main = plugin["zotmax-workspace/main.js"].toString();
const key = "library/collections/NP1";

function properties(note) {
	const fm = core.splitFrontmatter(note).frontmatter;
	return Object.fromEntries(fm.trim().split("\n").map(line => {
		const i = line.indexOf(": ");
		return [line.slice(0, i), JSON.parse(line.slice(i + 2))];
	}));
}

test("both offline bundles are reproducible and include the same unenabled desktop plugin", async () => {
	const { workspaceBundles } = await import("../scripts/build.mjs");
	for (const [name, bytes] of Object.entries(workspaceBundles())) assert.deepEqual(read("site/" + name), bytes);
	const vault = readZip(read("site/ZotMax-Starter.zip"));
	assert.ok(vault["00-Start.md"] && vault["01-Practice.md"] && vault["02-Records.base"]);
	assert.equal(vault[".obsidian/community-plugins.json"], undefined);
	assert.equal(Object.keys(plugin).length, 3);
	for (const [name, contents] of Object.entries(plugin)) assert.deepEqual(vault[".obsidian/plugins/" + name], contents);
	assert.equal(JSON.parse(plugin["zotmax-workspace/manifest.json"]).id, "zotmax-workspace");
	assert.doesNotMatch(main, /fetch\(|XMLHttpRequest|child_process|requestUrl\(/);
});

test("Markdown codec isolates the project and escapes raw user input", () => {
	const row = { zm_id: "test-1", zm_time: 1, zm_name: "A", zm_project: key, zm_type: "idea", zm_text: "abc\n---\n![[private]] <script>" };
	const md = Records.note(row, "Title");
	assert.equal(properties(md).zm_text, "abc --- ![[private]] <script>");
	assert.doesNotMatch(core.splitFrontmatter(md).body, /!\[\[|<script>/);
	assert.throws(() => Records.dir("../outside"));
	assert.throws(() => Records.note({ ...row, zm_uri: "javascript:alert(1)" }, ""));
	assert.throws(() => Records.path({ ...row, zm_id: "../unsafe" }));
	assert.notEqual(Records.dir(key), Records.dir("groups/7/collections/NP1"));
});

test("Zotero saves an exact PDF annotation and resumes only that collection's own next step", async () => {
	const files = new Map();
	const win = { crypto };
	const settings = { vaultPath: "/vault" };
	const scope = {
		ZB: { core, records: Records, adapter: { libraryInfo: () => ({ path: "library" }), collectionPath: c => c.name },
			main: { vaultSettings: () => settings } },
		Services: { prompt: {
			select(w, title, question, choices, index) { index.value = 1; return true; },
			prompt(w, title, question, answer) { answer.value = "Compare groups"; return true; }
		} },
		Zotero: { Collections: { get: () => [{ name: "A", key: "OTHER" }, { name: "B", key: "NP1" }] } },
		PathUtils: { join: path.posix.join, filename: path.posix.basename },
		IOUtils: {
			makeDirectory() {}, exists: () => true, readUTF8: f => files.get(f),
			getChildren: () => [...files.keys()],
			writeUTF8(f, md, opts) { assert.equal(opts.mode, "create"); assert.ok(!files.has(f)); files.set(f, md); }
		}
	};
	vm.runInNewContext(read("content/workspace.js").toString(), scope);
	const desk = scope.ZB.workspace;
	await desk.capture(win, { getCollections: () => [] }, { libraryPath: "library", key: "PAPER" },
		{ contentType: "application/pdf", key: "ATT" }, { text: "Evidence", pageLabel: "9", key: "ANN" });
	const evidence = properties([...files.values()][0]);
	assert.equal(evidence.zm_project, key);
	assert.equal(evidence.zm_source, "library/PAPER");
	assert.equal(evidence.zm_uri, "zotero://open-pdf/library/items/ATT?page=9&annotation=ANN");
	await desk.next(win, settings, key, "B");
	const last = await desk.resume(settings, key);
	assert.equal(last.text, "Compare groups");
	assert.equal(await desk.resume(settings, "library/collections/OTHER"), null);
	const done = { ...evidence, zm_id: "done-1", zm_type: "done", zm_parent: last.id };
	files.set("/vault/" + Records.path(done), Records.note(done, "done"));
	assert.equal(await desk.resume(settings, key), null);
});

// Load the shipped main.js, including its embedded codec. Only Obsidian's host APIs are stubbed.
async function launch() {
	const { window } = new JSDOM("<body></body>");
	const { document } = window;
	const el = window.HTMLElement.prototype;
	el.empty = function () { this.replaceChildren(); };
	el.addClass = function (c) { this.classList.add(c); };
	el.setText = function (s) { this.textContent = s; };
	el.createEl = function (tag, opts = {}) {
		const node = document.createElement(tag);
		for (const [k, v] of Object.entries(opts.attr || {})) node.setAttribute(k, v);
		for (const prop of ["type", "value", "placeholder"]) if (opts[prop] !== undefined) node[prop] = opts[prop];
		if (opts.text) node.textContent = opts.text;
		if (opts.cls) node.className = opts.cls;
		this.append(node);
		return node;
	};
	el.createDiv = function (o) { return this.createEl("div", o); };
	el.createSpan = function (o) { return this.createEl("span", o); };
	const notes = new Map(), commands = {}, notices = [];
	let modal;
	const app = {
		metadataCache: { getFileCache: file => ({ frontmatter: file.fm }) },
		workspace: { getActiveFile: () => null, getLeaf: () => ({ openFile: async () => {} }) },
		vault: {
			getMarkdownFiles: () => [...notes.values()].filter(f => f.path.endsWith(".md")),
			getAbstractFileByPath: path => notes.get(path),
			createFolder: async path => notes.set(path, { path }),
			read: async file => file.text,
			async create(path, text) {
				assert.ok(!notes.has(path));
				const file = { path, text, fm: path.endsWith(".md") ? properties(text) : null };
				notes.set(path, file);
				return file;
			}
		}
	};
	const host = {
		Plugin: class {
			constructor() { this.app = app; }
			async loadData() {} async saveData() {}
			addRibbonIcon() {} addCommand(c) { commands[c.id] = c; }
		},
		Modal: class {
			constructor(a) { this.app = a; this.contentEl = document.body; modal = this; }
			open() { this.onOpen(); } close() { this.onClose(); }
		},
		Notice: class { constructor(text) { notices.push(text); } },
		normalizePath: p => p
	};
	const sandbox = { module: {}, crypto: crypto.webcrypto, TextEncoder, require: id => { assert.equal(id, "obsidian"); return host; } };
	vm.runInNewContext(main + "\nthis.api = { inventory, preview, scan };", sandbox);
	const instance = new sandbox.module.exports();
	await instance.onload();
	const button = async name => {
		let b = [...document.querySelectorAll("button")].find(el => el.textContent === name);
		assert.ok(b, "missing button " + name);
		await b.onclick();
		assert.deepEqual(notices, []);
	};
	return { app, api: sandbox.api, notes, document, commands, button, modal: () => modal };
}

test("desktop workflow captures evidence, links across projects, flags retractions and previews missing files", async () => {
	const { app, api, notes, document, commands, button, modal } = await launch();
	const $ = sel => document.querySelector(sel);
	const paper = { path: "Paper.md", text: "My study", fm: { zotero_key: "library/ONE", zm_collections: [key + " Thesis"] } };
	notes.set(paper.path, paper);
	commands.capture.editorCallback({ getSelection: () => "Group A [p. 3](zotero://open-pdf/library/items/PDF?page=3&annotation=ANN)" }, { file: paper });
	$("textarea").value = "Higher score only with help";
	$('select[aria-label="下次練習"]').value = "bias";
	$('input[aria-label="下次從哪裡開始"]').value = "Compare independent performance";
	await button("儲存到專案");
	const evidence = api.scan(app).records[0];
	assert.equal(evidence.zm_project, key);
	assert.equal(evidence.zm_skill, "bias");
	assert.match(evidence.zm_uri, /page=3&annotation=ANN$/);
	commands.desk.callback();
	assert.equal($("h2").textContent, "Compare independent performance");
	await button("新增專案");
	$('input[aria-label="專案名稱"]').value = "Teaching";
	await button("使用這個名稱");
	await button("← 返回");
	await button("比較證據");
	await button("儲存到專案");
	assert.match($("[role=status]").textContent, /至少選/);
	$(".zm-list select").value = "indirect";
	$('input[aria-label="使用位置"]').value = "Slide 3";
	$("textarea").value = "Check for transfer";
	await button("儲存到專案");
	const claim = api.scan(app).records.find(r => r.zm_type === "claim");
	assert.notEqual(claim.zm_project, key);
	assert.equal(claim.zm_refs[0], "indirect:" + evidence.zm_id);
	assert.ok(claim.file.text.includes(Records.path(evidence).slice(0, -3)));
	paper.fm.retraction = "retracted";
	commands.desk.callback();
	assert.match(document.body.textContent, /Slide 3/);
	assert.ok(modal().index.impacted.has(claim.zm_id));
	assert.ok(modal().index.impacted.has(evidence.zm_id));
	const backup = await api.inventory(app, api.scan(app));
	assert.doesNotMatch(JSON.stringify(backup), /Higher score|My study/);
	notes.delete(evidence.file.path);
	claim.file.text += "edit";
	const count = notes.size;
	const diff = api.preview(backup, await api.inventory(app, api.scan(app)));
	assert.equal(diff.broken.length, 1);
	assert.ok(diff.missing.includes(evidence.file.path));
	assert.ok(diff.changed.includes(claim.file.path));
	assert.equal(diff.external.length, 1);
	assert.equal(notes.size, count);
});

test("browser download adds exactly one readable practice note with no user data in the request", async () => {
	const html = read("site/index.html").toString();
	const dom = new JSDOM(html, { runScripts: "outside-only", url: "https://example.test/" });
	const { window: w } = dom;
	const starter = read("site/ZotMax-Starter.zip");
	const requests = [];
	let blob;
	Object.assign(w, { Blob, TextEncoder, fetch: async (path, options) => {
		requests.push([path, options.credentials, options.body]);
		return { ok: true, arrayBuffer: async () => starter.buffer.slice(starter.byteOffset, starter.byteOffset + starter.length) };
	} });
	w.URL.createObjectURL = b => { blob = b; return "blob:test"; };
	w.HTMLAnchorElement.prototype.click = () => {};
	w.eval(read("site/lesson.js").toString());
	w.eval(w.document.scripts[1].textContent);
	w.document.querySelector("#zm-answer").value = "No transfer\n[[example]]";
	w.document.querySelector("#zm-next").value = "找另一篇";
	w.document.querySelector("#zm-form .btn").click();
	await new Promise(resolve => setImmediate(resolve));
	assert.deepEqual(requests, [["ZotMax-Starter.zip", "omit", undefined]]);
	const entries = readZip(Buffer.from(await blob.arrayBuffer()));
	const file = Object.keys(entries).find(f => f.startsWith(Records.root + "/"));
	const row = properties(entries[file].toString());
	assert.equal(row.zm_next, "找另一篇");
	assert.equal(row.zm_text, "No transfer [[example]]");
	assert.equal(file, Records.path(row));
	assert.equal(Object.keys(entries).length, 7);
	w.close();
});

test("independent practice, blockers and actions are append-only, with completion on both hosts", async () => {
	const { app, api, notes, document, commands, button } = await launch();
	const put = async (type, id, more) => {
		const r = { zm_project: key, zm_name: "Thesis", zm_time: 1, zm_type: type, zm_id: id, zm_text: type, ...more };
		await app.vault.create(Records.path(r), Records.note(r, "Title"));
	};
	await put("evidence", "paper-1", { zm_source: "library/ONE", zm_skill: "bias" });
	await put("blocked", "block-1");
	await put("next", "action-1");
	const paper = { path: "other.md", fm: { zotero_key: "library/TWO" } };
	notes.set(paper.path, paper);
	commands.desk.callback();
	await button("解除卡關");
	document.querySelector("textarea").value = "finished";
	await button("儲存到專案");
	commands.desk.callback();
	await button("完成這一步");
	document.querySelector("textarea").value = "done";
	await button("儲存到專案");
	commands.desk.callback();
	await button("換一篇練習 · 選取一段後收下");
	commands.capture.editorCallback({ getSelection: () => "Other study" }, { file: paper });
	assert.match(document.body.textContent, /除了介入/);
	assert.doesNotMatch(document.body.textContent, /失訪/);
	document.querySelector("textarea").value = "原文未交代";
	await button("儲存到專案");
	const { resolved, records } = api.scan(app);
	assert.ok(["paper-1", "block-1", "action-1"].every(id => resolved.has(id)));
	assert.ok(records.some(r => r.zm_help === "independent"));
	assert.equal(records.length, 6);
});
