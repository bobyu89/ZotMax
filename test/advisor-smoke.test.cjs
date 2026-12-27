// 指導教授會議 (content/advisor.js) through the real plugin in a mocked Zotero: 決策紀錄：新增一筆… writes 40 寫作/決策紀錄.md
// (寫作/ in the flat layout) and appends; 口試問題庫 writes 口試準備.md from the project and keeps the user's answers on a
// rerun; the switch and the options stop both commands before anything is written; without a notes folder both ask for one.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const ROOT_URI = "file://" + ROOT + "/";
const P = "extensions.zotero-bridge.";

// The parts of Zotero, Gecko and the plugin scope that a sync and the commands touch (copied from progress-report-smoke)
function makeEnv({ prefs, fetch, confirm = () => true }) {
	let items = new Map();
	let nextID = 100;
	let menus = [];
	let progressLines = [];
	let descriptions = [];
	let errors = [];
	let confirms = [];
	let prompts = [];
	let clipboard = [];
	let knownTags = new Set();

	class MockItem {
		constructor(type, fields = {}) {
			this.id = nextID++;
			this.key = fields.key || `KEY${this.id}`;
			this.itemType = type;
			this.libraryID = 1;
			this.deleted = false;
			this.parentID = null;
			this.fields = fields;
			this.tags = (fields.tags || []).slice();
			this.children = [];
			this.noteHTML = "";
			this.dateAdded = fields.dateAdded || "2024-05-01 08:00:00";
			items.set(this.id, this);
		}
		get parentItem() { return this.parentID ? items.get(this.parentID) : undefined; }
		isRegularItem() { return !["note", "attachment", "annotation"].includes(this.itemType); }
		isNote() { return this.itemType === "note"; }
		getField(f) { return this.fields[f] || ""; }
		getCreatorsJSON() { return this.fields.creators || []; }
		getTags() { return this.tags.map(tag => ({ tag })); }
		addTag(t) {
			if (this.tags.includes(t)) return false;
			this.tags.push(t);
			return true;
		}
		removeTag(t) {
			let had = this.tags.includes(t);
			this.tags = this.tags.filter(x => x !== t);
			return had;
		}
		getCollections() { return []; }
		getAttachments() { return this.children.filter(id => items.get(id).itemType === "attachment"); }
		getNotes() { return this.children.filter(id => items.get(id).itemType === "note"); }
		getNote() { return this.noteHTML; }
		setNote(h) { this.noteHTML = h; }
		getItemTypeIconName() { return this.itemType; }
		async saveTx() {
			let parent = this.parentID && items.get(this.parentID);
			if (parent && !parent.children.includes(this.id)) parent.children.push(this.id);
			for (let t of this.tags) knownTags.add(t);
			return this.id;
		}
	}

	// The suites below were written for the flat vault layout; vault-layout-smoke covers the organized one
	let prefStore = Object.assign({ "extensions.zotero-bridge.obsidian.structure": "flat", "extensions.zotero-bridge.obsidian.layout": "classic" }, prefs);
	let Zotero = {
		Prefs: { get: k => prefStore[k], set: (k, v) => { prefStore[k] = v; }, clear: (k) => { delete prefStore[k]; } },
		MenuManager: { registerMenu: (o) => { menus.push(o); return o.menuID; }, unregisterMenu: () => true },
		Notifier: { registerObserver: () => "obs", unregisterObserver: () => {} },
		ItemPaneManager: { registerSection: o => o.paneID, unregisterSection: () => true },
		PreferencePanes: { register: async () => "pane" },
		getMainWindows: () => [],
		getMainWindow: () => ({}),
		getActiveZoteroPane: () => ({ getSelectedCollections: () => [] }),
		Items: {
			get: ids => (Array.isArray(ids) ? ids.map(id => items.get(id)) : items.get(ids)),
			exists: id => items.has(id),
			getByLibraryAndKey: (libraryID, key) => [...items.values()].find(i => i.libraryID === libraryID && i.key === key) || false,
			getAll: async () => [],
		},
		Libraries: { userLibraryID: 1, get: () => ({ libraryType: "user", name: "My Library" }), getAll: () => [] },
		Groups: { getGroupIDFromLibraryID: () => null, getLibraryIDFromGroupID: () => null },
		Collections: { get: ids => (Array.isArray(ids) ? [] : null), getByParent: () => [] },
		Tags: { getID: name => (knownTags.has(name) ? 1 : false) },
		Styles: { get: () => null },
		Utilities: { Internal: { copyTextToClipboard: (t) => { clipboard.push(t); } } },
		ProgressWindow: class {
			constructor() {
				this.ItemProgress = class {
					constructor(icon, text) { this.text = text; progressLines.push(this); }
					setText(t) { this.text = t; }
					setProgress(p) { this.progress = p; }
					setError() { this.error = true; }
				};
			}
			changeHeadline() {}
			addDescription(t) { descriptions.push(t); }
			show() {}
			startCloseTimer() {}
		},
		logError: (e) => { errors.push(e); },
		debug: () => {},
	};
	Zotero.Item = MockItem;

	let IOUtils = {
		exists: async p => fs.existsSync(p),
		readUTF8: async p => fsp.readFile(p, "utf8"),
		writeUTF8: async (p, t) => fsp.writeFile(p, t, "utf8"),
		makeDirectory: async p => fsp.mkdir(p, { recursive: true }),
		remove: async p => fsp.rm(p, { force: true }),
		read: async (p, opts = {}) => {
			let buf = await fsp.readFile(p);
			return new Uint8Array(opts.maxBytes == null ? buf : buf.subarray(0, opts.maxBytes));
		},
		getChildren: async p => (await fsp.readdir(p)).map(name => path.join(p, name)),
		stat: async (p) => {
			let st = await fsp.stat(p);
			return { type: st.isDirectory() ? "directory" : "regular", size: st.size, lastModified: st.mtimeMs };
		},
		move: async (from, to) => fsp.rename(from, to),
	};
	let PathUtils = { join: (...parts) => path.join(...parts), filename: p => path.basename(p), parent: p => path.dirname(p) };
	let logins = [];
	let context = vm.createContext({
		Zotero, IOUtils, PathUtils, fetch, console, TextDecoder, TextEncoder,
		Components: {
			Constructor: function () {
				return function (origin, formActionOrigin, httpRealm, username, password) {
					Object.assign(this, { origin, httpRealm, username, password });
				};
			},
			interfaces: { nsILoginInfo: {} },
		},
		DOMParser: new JSDOM("").window.DOMParser,
		setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)),
		clearTimeout,
		Services: {
			scriptloader: {
				loadSubScript: (url) => {
					let file = url.replace("file://", "");
					vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
				},
			},
			prompt: {
				confirm: (win, title, text) => { confirms.push(text); return confirm(text); },
				prompt: (win, title, text, value) => {
					prompts.push([text, value.value]);
					value.value = prompts.length === 1 ? "問題一；問題二" : "目標一";
					return true;
				},
			},
			logins: {
				searchLoginsAsync: async m => logins.filter(l => Object.entries(m).every(([k, v]) => l[k] === v)),
				addLoginAsync: async (l) => { logins.push(l); return l; },
				modifyLoginAsync: async (old, l) => { logins[logins.indexOf(old)] = l; },
				removeLoginAsync: async (old) => { logins.splice(logins.indexOf(old), 1); },
			},
		},
	});
	vm.runInContext(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), context, { filename: "bootstrap.js" });
	return { context, MockItem, items, menus, progressLines, descriptions, errors, confirms, prompts, clipboard, prefStore };
}


async function setup(opts = {}) {
	let vault = opts.vault === null ? "" : await fsp.mkdtemp(path.join(os.tmpdir(), "zb-advisor-"));
	let env = makeEnv({
		fetch: async (url) => { throw new Error(`unexpected request ${url}`); },
		prefs: Object.assign({ [P + "obsidian.vaultPath"]: vault, [P + "obsidian.folder"]: "Zotero" }, opts.prefs),
	});
	await vm.runInContext(`startup({ id: "zotero-bridge@bobyu89.github.io", version: "0.0.0", rootURI: ${JSON.stringify(ROOT_URI)} })`, env.context);
	return Object.assign(env, { vault, ZB: env.context.ZB });
}

const read = (...parts) => fs.readFileSync(path.join(...parts), "utf8");

test("決策紀錄：新增一筆…: the dialog's entry lands in 40 寫作/決策紀錄.md; a second one is appended; flat → 寫作/", async () => {
	let env = await setup({ prefs: { [P + "obsidian.structure"]: "organized" } });
	let A = env.ZB.advisor;
	A.runtime.now = () => new Date(2026, 9, 3, 12);
	let asked = [];
	A.runtime.dialog = async (info) => {
		asked.push(info);
		return { date: info.date, decision: "只納入 2015 年以後的研究", reason: "指引在 2015 年改版", by: "指導教授", category: "年份限制" };
	};
	// From 快速指令, as the command catalog runs it
	await env.ZB.commands.execute("decision-log");
	await new Promise(r => setTimeout(r, 20));
	assert.deepEqual(env.errors, []);
	assert.deepEqual(JSON.parse(JSON.stringify(asked)), [{ date: "2026-10-03" }]);
	let file = path.join(env.vault, "Zotero", "40 寫作", "決策紀錄.md");
	let first = read(file);
	assert.match(first, /^---\ntype: "advisor-decisions"\nupdated: "[^"]+"\n---\n\n# 決策紀錄\n\n%% zotero-bridge:start/);
	assert.match(first, /### 年份限制\n\n- 2026-10-03：只納入 2015 年以後的研究（理由：指引在 2015 年改版；指導教授提出）/);
	assert.match(first, /## 紀錄\n\n### 2026-10-03｜只納入 2015 年以後的研究\n- 決定：只納入 2015 年以後的研究\n- 理由：指引在 2015 年改版\n- 誰提出：指導教授\n- 類別：年份限制\n$/);
	assert.ok(env.descriptions.includes("已加到 Zotero/40 寫作/決策紀錄.md"), env.descriptions.join("\n"));

	// The user adds a line of their own; the next entry goes after it, nothing above changes
	fs.writeFileSync(file, first + "\n我的備註：口試時要說明。\n");
	A.runtime.dialog = async info => ({ date: info.date, decision: "加查華藝", reason: "", by: "我", category: "資料庫與檢索" });
	assert.equal(await A.addDecision(), "Zotero/40 寫作/決策紀錄.md");
	let second = read(file);
	let tail = second.slice(second.indexOf("%% zotero-bridge:end %%"));
	assert.ok(tail.startsWith((first + "\n我的備註：口試時要說明。\n").slice(first.indexOf("%% zotero-bridge:end %%"))));
	assert.match(second, /我的備註：口試時要說明。\n\n### 2026-10-03｜加查華藝\n/);
	assert.match(second, /共 2 筆紀錄。/);
	// Cancelled: nothing written
	A.runtime.dialog = async () => null;
	assert.equal(await A.addDecision(), null);
	assert.equal(read(file), second);

	let flat = await setup({ prefs: { [P + "obsidian.structure"]: "flat" } });
	flat.ZB.advisor.runtime.dialog = async info => ({ date: info.date, decision: "排除失智症病人", by: "共同決定", category: "納入與排除" });
	assert.equal(await flat.ZB.advisor.addDecision(), "Zotero/寫作/決策紀錄.md");
	assert.match(read(flat.vault, "Zotero", "寫作", "決策紀錄.md"), /- 誰提出：共同決定/);
	assert.deepEqual(flat.errors, []);
});

test("口試問題庫：更新「口試準備」: questions from the project with sources; the user's answer survives a rerun", async () => {
	let env = await setup({ prefs: { [P + "obsidian.structure"]: "flat" } });
	let ZB = env.ZB;
	let A = ZB.advisor;
	A.runtime.now = () => new Date(2026, 11, 1, 12);
	let dir = path.join(env.vault, "Zotero");
	// A review with duplicates, a verified dual appraisal, a GRADE table rated down, a gap card
	fs.mkdirSync(path.join(dir, "Reviews", "缺口論證"), { recursive: true });
	fs.writeFileSync(path.join(dir, "Reviews", "跌倒.md"), ZB.screening.buildReviewNote(null, {
		title: "跌倒：篩選與 PRISMA 2020", type: "review-screening", zotero_collection: "COLL0001", prisma_identified: 40, prisma_duplicates: 6, prisma_included: 5,
	}, "跌倒：篩選與 PRISMA 2020", "section"));
	fs.writeFileSync(path.join(dir, "Reviews", "缺口論證", "跌倒 — 運動 × 跌倒率.md"), "---\ntype: \"gap-card\"\ngap_status: \"unchecked\"\n---\n\n# 缺口論證：運動 × 跌倒率\n");
	let item = new env.MockItem("journalArticle", { key: "PAPER001", title: "Exercise and falls", year: "2022", creators: [{ lastName: "Smith", firstName: "J", creatorType: "author" }] });
	let user = answer => ({ answer, note: "", source: "human" });
	await ZB.appraisalForm.saveRecord(item, ZB.appraisalTools.normalizeRecord({ tool: "casp-rct", verified: true, verifiedAt: "2026-11-01",
		answers: { 1: user("是"), 2: user("否"), 3: user("是") }, dual: true, answersB: { 1: user("是"), 2: user("是"), 3: user("是") } }));
	await ZB.main.run([item], { targets: ["obsidian"], ai: "reuse" });
	env.prefStore[P + "grade.tables"] = JSON.stringify({ "library/collections/COLL0001": { outcomes: [
		{ id: "o1", name: "跌倒率", design: "rct", domains: { rob: { level: 1, reason: "未盲化" }, imprecision: { level: 1, reason: "" } } },
		// Not rated yet: an observational outcome starts at 低, which is no rating to ask about
		{ id: "o2", name: "疼痛", design: "obs", studies: ["PAPER001"] },
	] } });
	assert.deepEqual(env.errors, []);

	await env.ZB.commands.execute("defense-bank");
	await new Promise(r => setTimeout(r, 30));
	let file = path.join(dir, "寫作", "口試準備.md");
	let note = read(file);
	assert.deepEqual(env.errors, []);
	let ids = [...note.matchAll(/^%% dq:(\S+) %%$/gm)].map(m => m[1].split(":")[0]);
	assert.deepEqual(ids, ["databases", "language", "chase", "registries", "peer-review", "dedup", "tool", "dual", "certainty", "downgrade", "applicability", "gap"]);
	assert.match(note, /### 「跌倒：篩選與 PRISMA 2020」查了哪些資料庫？為什麼選這些？/);
	assert.match(note, /重複的 6 筆怎麼找出來/);
	assert.match(note, /兩位評讀者不一致時怎麼處理？κ = /);
	assert.match(note, /「跌倒率」的證據確定性是「低」/);
	assert.doesNotMatch(note, /疼痛/);
	assert.match(note, /「跌倒率」在偏誤風險、不精確性降級的理由是什麼？/);
	assert.match(note, / — GRADE Risk of bias／Imprecision/);
	assert.match(note, /^type: "defense-prep"$/m);
	assert.ok(env.descriptions.includes("口試準備：12 題，已回答 0 題（Zotero/寫作/口試準備.md）"), env.descriptions.join("\n"));

	// The user answers; a rerun (the decision log now has a 語言限制 entry) keeps the answer and lists 目前不適用
	let answered = note.replace(/(%% dq:dedup %%\n)（在這裡寫你的回答：先一句結論，再說依據）/, "$1用 Zotero 的重複項目合併，再人工核對。");
	fs.writeFileSync(file, answered);
	A.runtime.dialog = async info => ({ date: info.date, decision: "只收中英文", by: "我", category: "語言限制" });
	await A.addDecision();
	let result = await A.updateDefense();
	let again = read(file);
	assert.equal(result.relPath, "Zotero/寫作/口試準備.md");
	assert.ok(again.slice(again.indexOf("%% zotero-bridge:end %%")).startsWith(answered.slice(answered.indexOf("%% zotero-bridge:end %%"))), "the user's part byte-identical");
	assert.match(again, /用 Zotero 的重複項目合併，再人工核對。/);
	assert.match(again, /\nanswered: 1\n/);
	assert.match(again, /### 目前不適用（你的回答保留著）\n\n- ⬜ \[\[#中文和其他非英文的研究怎麼處理？/);
	assert.match(again, /- ✅ \[\[#重複的 6 筆怎麼找出來、怎麼去除的？/);
	assert.ok(env.descriptions.includes("口試準備：11 題，已回答 1 題（Zotero/寫作/口試準備.md）"), env.descriptions.join("\n"));
	assert.deepEqual(env.errors, []);
});

test("switched off, an option off or no vault: a message and nothing written", async () => {
	let env = await setup();
	let A = env.ZB.advisor;
	A.runtime.dialog = async () => { throw new Error("the dialog must not open"); };
	env.ZB.features.setEnabled("advisorMeeting", false);
	assert.equal(await A.addDecision(), null);
	assert.equal(await A.updateDefense(), null);
	assert.match(env.descriptions.at(-1), /「指導教授會議」目前關閉/);
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "寫作")));
	assert.ok(!fs.existsSync(path.join(env.vault, "Zotero", "40 寫作")));
	env.ZB.features.setEnabled("advisorMeeting", true);
	env.prefStore[P + "advisor.decisionLog"] = false;
	env.prefStore[P + "advisor.defenseBank"] = false;
	assert.equal(await A.addDecision(), null);
	assert.equal(env.descriptions.at(-1), "決策紀錄已在設定關閉：設定 → AI → 指導教授會議。");
	assert.equal(await A.updateDefense(), null);
	assert.equal(env.descriptions.at(-1), "口試問題庫已在設定關閉：設定 → AI → 指導教授會議。");
	assert.deepEqual(fs.readdirSync(path.join(env.vault)).filter(n => n !== "Zotero" && !n.startsWith(".")), []);

	assert.deepEqual(env.errors, []);
});

test("no notes folder: both commands ask for a plain folder (main.notesPlace); 取消 writes nothing, a picked folder is used", async () => {
	let none = await setup({ vault: null });
	let A = none.ZB.advisor;
	let asked = [];
	let answers = ["cancel", "cancel"];
	none.ZB.main.runtime.prompt = (win, title, text) => {
		asked.push({ title, text });
		return answers.shift() || "cancel";
	};
	let folder = await fsp.mkdtemp(path.join(os.tmpdir(), "zb-advisor-folder-"));
	none.ZB.main.runtime.pickFolder = async () => folder;
	A.runtime.dialog = async () => { throw new Error("the dialog must not open"); };
	let before = none.descriptions.length;
	assert.equal(await A.addDecision(), null);
	assert.equal(await A.updateDefense(), null);
	assert.deepEqual(asked.map(a => a.title), ["ZotMax：決策紀錄", "ZotMax：口試問題庫"]);
	assert.match(asked[0].text, /^決策紀錄要存成 Markdown 檔，放在電腦裡的一個資料夾。你還沒有設定筆記位置/);
	assert.match(asked[1].text, /^口試問題庫要存成 Markdown 檔/);
	assert.equal(none.descriptions.length, before, "cancelled quietly");
	assert.equal(none.prefStore[P + "obsidian.vaultPath"], "");
	assert.equal(none.prefStore[P + "notes.app"], undefined);

	// 選別的資料夾…: the folder is set (plain folder) and the entry lands there
	answers.push("pick");
	A.runtime.now = () => new Date(2026, 9, 3, 12);
	A.runtime.dialog = async info => ({ date: info.date, decision: "只納入 2015 年以後的研究", reason: "", by: "我", category: "其他" });
	let rel = await A.addDecision();
	assert.equal(asked.length, 3);
	assert.equal(none.prefStore[P + "obsidian.vaultPath"], folder);
	assert.equal(none.prefStore[P + "notes.app"], "folder");
	assert.equal(rel, "Zotero/寫作/決策紀錄.md");
	assert.match(read(folder, "Zotero", "寫作", "決策紀錄.md"), /只納入 2015 年以後的研究/);
	// Set now: never asks again
	assert.ok(await A.updateDefense());
	assert.equal(asked.length, 3);
	assert.deepEqual(none.errors, []);
});

test("新增一筆決策紀錄: the <dialog> (date, 決定 required, 理由, 誰提出, 類別) and the prompts fallback", async () => {
	let env = await setup();
	let A = env.ZB.advisor;
	let { window } = new JSDOM("<!doctype html><body></body>");
	window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
	window.HTMLDialogElement.prototype.close = function (rv) {
		this.removeAttribute("open");
		this.returnValue = rv || "";
		this.dispatchEvent(new window.Event("close"));
	};
	let doc = window.document;
	let pending = A.addDecision(window);
	await new Promise(r => setTimeout(r, 20));
	let dialog = doc.querySelector("dialog");
	assert.match(dialog.textContent, /^新增一筆決策紀錄只增不改：寫進去之後 ZotMax 不會再改它。要更正，就再加一筆新的決定。/);
	let inputs = [...dialog.querySelectorAll("input")];
	let [by, category] = dialog.querySelectorAll("select");
	assert.equal(inputs[0].type, "date");
	assert.match(inputs[0].value, /^\d{4}-\d{2}-\d{2}$/);
	assert.equal(by.value, "指導教授");
	assert.deepEqual([...category.options].map(o => o.value), ["年份限制", "語言限制", "納入與排除", "資料庫與檢索", "計畫偏離", "其他"]);
	let ok = [...dialog.querySelectorAll("button")].find(b => b.textContent === "加到決策紀錄");
	assert.equal(ok.disabled, true, "決定 is required");
	inputs[0].value = "2026-09-30";
	inputs[1].value = "  計畫偏離：改成兩家醫院  ";
	inputs[1].dispatchEvent(new window.Event("input"));
	assert.equal(ok.disabled, false);
	category.value = "計畫偏離";
	ok.click();
	assert.equal(await pending, "Zotero/寫作/決策紀錄.md");
	assert.match(read(env.vault, "Zotero", "寫作", "決策紀錄.md"), /### 2026-09-30｜計畫偏離：改成兩家醫院\n- 決定：計畫偏離：改成兩家醫院\n- 理由：（沒寫）\n- 誰提出：指導教授\n- 類別：計畫偏離\n/);

	// No modal <dialog>: three prompts
	env.prompts.length = 0;
	let answers = ["只收 RCT", "時間有限", "我"];
	env.context.Services.prompt.prompt = (win, title, text, value) => {
		env.prompts.push(text);
		value.value = answers.shift();
		return true;
	};
	assert.equal(await A.addDecision({ document: { createElementNS: () => ({}) } }), "Zotero/寫作/決策紀錄.md");
	assert.deepEqual(env.prompts.map(t => t.split("（")[0]), ["決定", "理由", "誰提出"]);
	assert.match(read(env.vault, "Zotero", "寫作", "決策紀錄.md"), /- 決定：只收 RCT\n- 理由：時間有限\n- 誰提出：我\n- 類別：其他\n$/);
	assert.deepEqual(env.errors, []);
});

test("candidateFacts: a 想問老師 sentence counts only while it is still ⚠️ in the AI note; a GRADE gap links its GRADE note", async () => {
	let env = await setup({ prefs: { [P + "obsidian.structure"]: "flat" } });
	let ZB = env.ZB;
	let A = ZB.advisor;
	let dir = path.join(env.vault, "Zotero");
	let item = new env.MockItem("journalArticle", { key: "PAPER001", title: "Exercise and falls", year: "2022", creators: [{ lastName: "Smith", firstName: "J", creatorType: "author" }] });
	let note = new env.MockItem("note", { tags: ["zotero-bridge-ai"] });
	note.parentID = item.id;
	item.children.push(note.id);
	note.setNote(`<h1>🤖 AI 文獻筆記</h1>\n<p><em>由 test-model 於 2026-11-01T12:00:00.000Z 產生（ZotMax）</em></p>\n`
		+ ZB.markdown.mdToHtml("## 一句話摘要\n\nA summary.\n\n## 可引用的句子\n\n- \"Fear of falling dropped\" (p. 2) ⚠️ 未在全文中找到\n- \"Sessions were weekly\" (p. 3)\n"));
	await ZB.main.run([item], { targets: ["obsidian"], ai: "reuse" });
	let [live] = A.unverifiedLines(ZB.main.readAINote(note.getNote()).md);
	// The second sentence was flagged while it was ⚠️; a later check found it, so the panel no longer offers its box
	env.prefStore[P + "advisor.quoteFlags"] = JSON.stringify([
		{ ref: "library/PAPER001", hash: live.hash, text: live.text, at: "2026-11-02T00:00:00Z" },
		{ ref: "library/PAPER001", hash: A.hash("Sessions were weekly"), text: "Sessions were weekly", at: "2026-11-03T00:00:00Z" },
	]);
	// The GRADE note and the review note carry the table's key, as grade.js and screening.js write it
	fs.mkdirSync(path.join(dir, "Reviews"), { recursive: true });
	fs.writeFileSync(path.join(dir, "Reviews", "跌倒 GRADE.md"), "---\ntitle: \"跌倒：GRADE 證據摘要\"\ntype: \"grade\"\nzotero_collection: \"library/collections/COLL0001\"\n---\n\n# 跌倒\n");
	fs.writeFileSync(path.join(dir, "Reviews", "跌倒.md"), "---\ntitle: \"跌倒：篩選與 PRISMA 2020\"\ntype: \"review-screening\"\nzotero_collection: \"library/collections/COLL0001\"\n---\n\n# 跌倒\n");
	env.prefStore[P + "grade.tables"] = JSON.stringify({ "library/collections/COLL0001": { outcomes: [
		{ id: "o1", name: "跌倒率", design: "rct", domains: { imprecision: { level: 1, reason: "" } } },
	] } });
	let settings = await ZB.main.readSettings();
	let facts = await A.candidateFacts(settings, { start: "2026-10-01", end: "2026-11-30" });
	assert.deepEqual(env.errors, []);
	assert.deepEqual([...facts.quoteFlags.map(q => q.text)], ["Fear of falling dropped"]);
	assert.equal(facts.grade.length, 1);
	assert.equal(facts.grade[0].link, "Zotero/Reviews/跌倒 GRADE");
	let { candidates } = A.candidateQuestions(facts);
	assert.deepEqual([...candidates.map(c => c.kind)], ["flag", "grade"]);
	assert.match(candidates[0].text, /^《Smith 2022》AI 筆記引用的這句在全文裡沒找到：「Fear of falling dropped」/);
	assert.deepEqual([...candidates[1].links.map(l => l.target)], ["Zotero/Reviews/跌倒 GRADE"]);
	assert.equal(facts.todos.length, 1, "the same note read for 先自己核對");
});

test("決策紀錄: a read error writes nothing; appends at the same time both land, once each", async () => {
	let env = await setup({ prefs: { [P + "obsidian.structure"]: "flat" } });
	let A = env.ZB.advisor;
	let settings = await env.ZB.main.readSettings();
	let entry = (decision, qhash) => ({ date: "2026-10-03", decision, category: "其他", qhash });
	await Promise.all([A.appendDecisions(settings, [entry("甲", "11111111")]), A.appendDecisions(settings, [entry("乙", "")]),
		A.appendDecisions(settings, [entry("甲", "11111111")])]);
	let file = path.join(env.vault, "Zotero", "寫作", "決策紀錄.md");
	let text = read(file);
	assert.deepEqual([...A.parseDecisions(text).map(e => e.decision)], ["甲", "乙"]);
	let readUTF8 = env.context.IOUtils.readUTF8;
	env.context.IOUtils.readUTF8 = async () => { throw new Error("locked"); };
	await assert.rejects(A.appendDecisions(settings, [entry("丙", "")]), /locked/);
	env.context.IOUtils.readUTF8 = readUTF8;
	assert.equal(read(file), text, "the log is not replaced by a fresh note");
});
