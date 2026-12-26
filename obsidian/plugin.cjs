// Compiled together with content/records.js by scripts/build.mjs. No other dependencies.
const { Plugin, Modal, Notice, normalizePath } = require("obsidian");
const kinds = {
	idea: "想法", question: "研究問題", gap: "缺口", evidence: "證據", claim: "主張",
	next: "下一步", blocked: "卡關", decision: "決定", resolved: "已解決", done: "已完成"
};
const exercises = {
	population: ["研究結果可以套用到哪些人？", "回看納入與排除條件，誰沒有機會被納入？"],
	outcome: ["實際測量的結果和作者想解釋的概念相符嗎？", "檢查工具、量測時點和操作型定義。"],
	bias: ["除了介入，還有什麼可能解釋結果？", "比較分組方式、基線與失訪情況。"]
};
const roles = { support: "支持", challenge: "反駁", indirect: "間接", different: "不可比" };
const prompts = {
	idea: "這段話改變了你原來的哪個想法？",
	question: "你想釐清的是什麼現象？",
	gap: "哪個族群、情境或解釋，現有研究還沒有回答？",
	evidence: "用自己的話寫下發現與限制。誰、在什麼情況、量到什麼？",
	claim: "哪些證據可以放在一起？寫下目前敢說的範圍和不能推論的部分。",
	next: "下一次打開專案，第一件能動手做的事是什麼？",
	blocked: "哪件事卡住了？需要誰或哪一份資料？",
	decision: "決定怎麼做？什麼理由會讓你改變決定？",
	resolved: "你怎麼解決的？", done: "留下這一步的結果。"
};
function refs(row) {
	return Array.isArray(row.zm_refs) ? row.zm_refs.map(s => String(s).split(":")[1]) : [];
}
function scan(app) {
	const records = [], papers = new Map(), projects = new Map(), withdrawn = new Set();
	for (const file of app.vault.getMarkdownFiles()) {
		const f = app.metadataCache.getFileCache(file)?.frontmatter;
		if (!f) continue;
		if (Records.paper.test(f.zotero_key)) {
			papers.set(f.zotero_key, file);
			if (f.retraction === "retracted") withdrawn.add(f.zotero_key);
			if (Array.isArray(f.zm_collections)) for (const line of f.zm_collections) {
				const [key, ...name] = String(line).split(" ");
				if (Records.project.test(key)) projects.set(key, name.join(" ") || key);
			}
		}
		if (f.zm_version !== 1 || !Records.types.includes(f.zm_type) || !Records.project.test(f.zm_project)
			|| !Records.valid(f.zm_id) || !Number.isSafeInteger(f.zm_time) || !f.zm_text) continue;
		if (file.path === Records.path(f)) records.push({ ...f, file });
	}
	records.sort((a, b) => b.zm_time - a.zm_time || b.zm_id.localeCompare(a.zm_id));
	const resolved = new Set(records.filter(r => ["resolved", "done", "evidence"].includes(r.zm_type)).map(r => r.zm_parent));
	const impacted = new Set(records.filter(r => withdrawn.has(r.zm_source)).map(r => r.zm_id));
	const byId = new Map(records.map(r => [r.zm_id, r]));
	for (const r of records) {
		if (!projects.has(r.zm_project)) projects.set(r.zm_project, r.zm_name || r.zm_project);
		if (r.zm_type === "claim" && refs(r).some(id => impacted.has(id) || !byId.has(id))) impacted.add(r.zm_id);
	}
	return { records, papers, projects, resolved, impacted, byId };
}
async function write(app, record, links) {
	const parts = Records.dir(record.zm_project).split("/");
	const body = Records.note(record, kinds[record.zm_type] + " · " + record.zm_name, links);
	for (let i = 1; i <= parts.length; i++) {
		const folder = normalizePath(parts.slice(0, i).join("/"));
		if (!app.vault.getAbstractFileByPath(folder)) await app.vault.createFolder(folder);
	}
	return app.vault.create(normalizePath(Records.path(record)), body);
}
// A scoped inventory of all companion files, including cross-project links. Never read credentials or attachment contents.
async function inventory(app, index) {
	const files = [];
	const paths = new Set();
	for (const r of index.records) {
		paths.add(r.file.path);
		const paper = index.papers.get(r.zm_source);
		if (paper) paths.add(paper.path);
	}
	for (const path of [...paths].sort()) {
		const text = await app.vault.read(app.vault.getAbstractFileByPath(path));
		const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
		files.push({ path, sha256: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("") });
	}
	const records = index.records.map(r => ({
		id: r.zm_id, project: r.zm_project, type: r.zm_type,
		evidence: refs(r).filter(id => Records.valid(id)), parent: Records.valid(r.zm_parent) ? r.zm_parent : undefined,
		source: Records.paper.test(r.zm_source) ? r.zm_source : undefined,
		external: Records.uri.test(r.zm_uri) ? r.zm_uri : undefined
	}));
	return { version: 1, files, records };
}
function preview(snapshot, current) {
	if (snapshot.version !== 1 || !Array.isArray(snapshot.files) || !Array.isArray(snapshot.records)) throw Error("無法辨識清單");
	const have = new Map(current.files.map(f => [f.path, f.sha256]));
	const ids = new Set(current.records.map(r => r.id));
	const missing = [], changed = [], broken = [], external = new Set();
	for (const f of snapshot.files) {
		if (!have.has(f.path)) missing.push(f.path);
		else if (have.get(f.path) !== f.sha256) changed.push(f.path);
	}
	for (const r of snapshot.records) {
		for (const id of [...r.evidence, r.parent]) if (id && !ids.has(id)) broken.push(r.id + " → " + id);
		if (r.external) external.add(r.external);
	}
	return { missing, changed, broken, external: [...external] };
}
const uuid = () => globalThis.crypto.randomUUID();
class Desk extends Modal {
	constructor(plugin, selection, file) {
		super(plugin.app);
		this.plugin = plugin;
		this.file = file;
		this.selection = selection;
		this.index = scan(this.app);
		const { projects, records } = this.index;
		const fm = file && this.app.metadataCache.getFileCache(file)?.frontmatter;
		this.source = fm && Records.paper.test(fm.zotero_key) ? fm.zotero_key : "";
		this.uri = (selection.match(/zotero:\/\/open-pdf\/[^\s)]+/g) || []).find(s => Records.uri.test(s))
			|| (this.source ? "zotero://select/" + this.source.replace(/\/([^/]+)$/, "/items/$1") : "");
		let keys = Array.isArray(fm?.zm_collections) ? fm.zm_collections.map(s => String(s).split(" ")[0]) : [];
		const training = plugin.training?.file === file?.path ? plugin.training?.project : "";
		this.key = [training, fm?.zm_project, ...keys, plugin.last, records[0]?.zm_project, ...projects.keys()].find(k => projects.has(k));
		if (!this.key) {
			this.key = "local-" + uuid();
			projects.set(this.key, "我的第一個研究");
		}
	}
	onOpen() {
		this.contentEl.addClass("zm-desk");
		this.home(this.selection ? "evidence" : "");
	}
	onClose() { this.contentEl.empty(); }
	button(parent, text, fn, primary = false) {
		const b = parent.createEl("button", { text, cls: primary ? "mod-cta" : "" });
		b.type = "button";
		b.onclick = async () => {
			if (b.disabled) return;
			b.disabled = true;
			try { await fn(); }
			catch (e) { new Notice("操作未完成，請檢查檔案權限與路徑。" + e.message); }
			finally { b.disabled = false; }
		};
		return b;
	}
	select(parent, name, options, value) {
		const select = parent.createEl("select", { attr: { "aria-label": name } });
		for (const [key, text] of options) select.createEl("option", { text: String(text), value: key });
		select.value = value;
		return select;
	}
	link(parent, r) {
		const line = parent.createDiv({ cls: "zm-line" });
		if (this.index.impacted.has(r.zm_id)) line.createEl("strong", { text: "請複查 · 撤稿或缺少證據" });
		this.button(line, kinds[r.zm_type] + " · " + r.zm_text, () => this.openFile(r.file));
		const paper = this.index.papers.get(r.zm_source);
		if (paper) this.button(line, "文獻", () => this.openFile(paper));
		if (Records.uri.test(r.zm_uri)) line.createEl("a", { text: "Zotero ↗", href: r.zm_uri });
		return line;
	}
	async openFile(file) {
		await this.app.workspace.getLeaf(false).openFile(file);
		this.close();
	}
	home(mode = "") {
		const root = this.contentEl;
		root.empty();
		const { projects, records, resolved, impacted } = this.index;
		const rows = records.filter(r => r.zm_project === this.key);
		const header = root.createDiv({ cls: "zm-line" });
		header.createEl("strong", { text: "ZotMax" });
		const group = this.select(header, "研究專案", [...projects].map(([k,v]) => [k, v + " · " + k.slice(-6)]), this.key);
		group.onchange = () => {
			this.key = group.value;
			this.plugin.remember(this.key);
			this.home(mode);
		};
		this.button(header, "新增專案", () => {
			const input = root.createEl("input", { placeholder: "專案名稱", attr: { "aria-label": "專案名稱" } });
			input.focus();
			this.button(root, "使用這個名稱", () => {
				if (!input.value.trim()) return input.focus();
				this.key = "local-" + uuid();
				projects.set(this.key, input.value.trim());
				this.home("question");
			});
		});
		if (mode) return this.form(mode, rows);
		const pending = rows.filter(r => r.zm_type === "blocked" && !resolved.has(r.zm_id));
		const next = rows.find(r => !resolved.has(r.zm_id) && (r.zm_next || r.zm_type === "next"));
		const question = rows.find(r => r.zm_type === "question");
		if (question) root.createEl("p", { text: String(question.zm_text) });
		root.createEl("h2", { text: next?.zm_next || next?.zm_text || (rows.length ? "接著上次的研究" : "今天想弄清楚什麼？") });
		if (next) {
			const task = this.link(root, next);
			this.button(task, "完成這一步", () => { root.empty(); this.form("done", rows, next); });
		}
		if (rows.length && rows[0] !== next) this.link(root, rows[0]);
		const actions = root.createDiv({ cls: "zm-line" });
		this.button(actions, "記一筆", () => this.home(this.source ? "evidence" : "idea"), true);
		this.button(actions, "比較證據", () => this.home("claim"));
		this.button(actions, "留下一步", () => this.home("next"));
		for (const r of pending) {
			const line = this.link(root, r);
			this.button(line, "解除卡關", () => { root.empty(); this.form("resolved", rows, r); });
		}
		const exercise = this.exercise(rows);
		if (exercise) {
			const other = [...this.index.papers].find(([key]) => key !== exercise.zm_source && !this.index.impacted.has(exercise.zm_id)
				&& this.app.metadataCache.getFileCache(this.index.papers.get(key))?.frontmatter?.retraction !== "retracted");
			if (other) this.button(root, "換一篇練習 · 選取一段後收下", () => {
				this.plugin.training = { file: other[1].path, project: this.key };
				return this.openFile(other[1]);
			});
		}
		const review = records.filter(r => impacted.has(r.zm_id));
		if (review.length) {
			root.createEl("h3", { text: "跨專案回查 · " + review.length });
			for (const r of review) {
				root.createEl("p", { text: [r.zm_name, r.zm_use].filter(Boolean).join(" · ") });
				this.link(root, r);
			}
		}
		const history = root.createEl("details");
		history.createEl("summary", { text: "全部紀錄與備份 · " + rows.length });
		history.createEl("p", { text: "請備份整個資料庫，保留跨專案證據。還原時先用副本開啟，比對下方紀錄與缺少的連結，再決定是否取代原檔。" });
		this.backups(history);
		for (const r of rows) this.link(history, r);
	}
	exercise(rows) {
		return rows.find(r => Object.hasOwn(exercises, r.zm_skill) && !this.index.resolved.has(r.zm_id));
	}
	backups(root) {
		const report = root.createDiv();
		root.createEl("p", { text: "清單只核對各專案的紀錄與已連結的文獻筆記。請另外備份 Zotero 資料庫和 PDF，復原後逐一確認外部連結。" });
		this.button(root, "建立全庫研究清單", async () => {
			const snapshot = await inventory(this.app, scan(this.app));
			if (!snapshot.records.length) return new Notice("尚無研究紀錄");
			const file = await this.app.vault.create("ZotMax-inventory-" + uuid() + ".json", JSON.stringify(snapshot, null, 2));
			report.setText("清單已存到 " + file.path + "。請連同整個資料庫備份。");
		});
		const picker = root.createEl("input", { type: "file", attr: { accept: ".json", "aria-label": "選取原有研究清單" } });
		this.button(root, "唯讀復原預覽", async () => {
			const file = picker.files[0];
			if (!file) return new Notice("請先選取原有研究清單");
			const old = JSON.parse(await file.text());
			const now = await inventory(this.app, scan(this.app));
			const diff = preview(old, now);
			report.empty();
			report.createEl("p", { text: "備份 " + old.records.length + " 筆，目前 " + now.records.length + " 筆。沒有寫入或取代檔案。" });
			for (const [k, text] of [["missing", "缺少檔案"], ["changed", "內容不同"], ["broken", "找不到關聯"], ["external", "外部來源需人工確認"]]) {
				const d = report.createEl("details");
				d.createEl("summary", { text: text + " · " + diff[k].length });
				for (const v of diff[k]) d.createEl("p", { text: String(v) });
			}
		});
	}
	form(mode, rows, parent) {
		const root = this.contentEl;
		this.button(root, "← 返回", () => this.home());
		const options = mode === "claim" || parent ? [mode] : ["idea", "question", "gap", "evidence", "next", "blocked", "decision"];
		const kind = this.select(root, "紀錄類型", options.map(k => [k, kinds[k]]), mode);
		const hint = root.createEl("p", { text: prompts[mode] });
		if (parent) root.createEl("blockquote", { text: String(parent.zm_text) });
		if (this.selection && !parent && mode !== "claim") root.createEl("blockquote", { text: this.selection });
		const choices = [];
		if (mode === "claim") {
			const evidence = this.index.records.filter(r => r.zm_type === "evidence");
			if (!evidence.length) {
				root.createEl("p", { text: "先記下第一筆證據。可以選取文獻的一段話，再從命令面板選「收下選取段落」。" });
				this.button(root, "記下證據", () => this.home("evidence"), true);
				return;
			}
			const filter = root.createEl("input", { placeholder: "找證據或其他專案", attr: { "aria-label": "篩選證據" } });
			const box = root.createDiv({ cls: "zm-list" });
			for (const r of evidence) {
				const line = box.createDiv({ cls: "zm-line" });
				const label = r.zm_name + " · " + r.zm_text;
				line.createSpan({ text: label });
				const role = this.select(line, label, [["", "未選用"], ...Object.entries(roles)], "");
				if (this.index.impacted.has(r.zm_id)) {
					role.disabled = true;
					line.createEl("strong", { text: "撤稿 · 請先回查" });
				}
				choices.push({ line, record: r, role });
			}
			filter.oninput = () => {
				for (const c of choices) c.line.hidden = !!filter.value && !c.role.value && !c.line.textContent.toLowerCase().includes(filter.value.toLowerCase());
			};
		}
		const use = mode === "claim" ? root.createEl("input", { placeholder: "使用位置，例如論文第二章、投影片 3（選填）", attr: { "aria-label": "使用位置" } }) : null;
		const practice = root.createDiv();
		const task = this.exercise(rows);
		let asked = false;
		const other = task && this.source && task.zm_source !== this.source;
		if (other) {
			practice.createEl("p", { text: exercises[task.zm_skill][0] + " 先寫理由，也可以回答原文未交代。" });
			this.button(practice, "需要提示", () => {
				if (!asked) practice.createEl("p", { text: exercises[task.zm_skill][1] });
				asked = true;
			});
		}
		const skill = this.select(practice, "下次練習", [["", "下次練習（選填）"], ["population", "適用對象"], ["outcome", "測量結果"], ["bias", "偏差"]], "");
		const input = root.createEl("textarea", { attr: { placeholder: "寫下你自己的判斷…", rows: "4", "aria-label": "我的紀錄" } });
		const next = root.createEl("input", { placeholder: "下次從哪裡開始？（選填）", attr: { "aria-label": "下次從哪裡開始" } });
		kind.onchange = () => { hint.textContent = prompts[kind.value]; practice.hidden = kind.value !== "evidence"; next.hidden = kind.value === "next"; };
		kind.onchange();
		const msg = root.createEl("p", { attr: { role: "status" } });
		this.button(root, "儲存到專案", async () => {
			const type = kind.value;
			const links = choices.filter(c => c.role.value).map(c => ({ record: c.record, role: c.role.value, label: roles[c.role.value] }));
			if (type === "claim" && !links.length) { msg.textContent = "至少選一筆證據，標明它和主張的關係。"; return; }
			if (!input.value.trim()) { msg.textContent = "請先寫一句自己的判斷。"; input.focus(); return; }
			const record = {
				zm_id: uuid(), zm_time: Date.now(), zm_project: this.key, zm_name: this.index.projects.get(this.key),
				zm_type: type, zm_text: input.value, zm_use: use?.value, zm_next: next.hidden ? "" : next.value, zm_parent: parent?.zm_id
			};
			if (type === "evidence") {
				record.zm_skill = skill.value;
				if (other) {
					record.zm_parent = task.zm_id;
					record.zm_help = asked ? "hint" : "independent";
				}
			}
			if (!parent && type !== "claim" && (this.selection || type === "evidence")) {
				Object.assign(record, { zm_quote: this.selection, zm_uri: this.uri, zm_source: this.source });
			}
			const file = await write(this.app, record, links);
			if (record.zm_help) this.plugin.training = null;
			this.plugin.remember(this.key);
			root.empty();
			root.createEl("h2", { text: "已儲存 · " + kinds[type] });
			root.createEl("p", { text: Records.clean(record.zm_text) });
			let follow = type === "claim" ? (links.some(l => l.role === "challenge") ? "哪個差異可以解釋這些相反結果？" : "什麼反例會動搖這句主張？")
				: (type === "evidence" ? "下一篇研究也測量同一件事嗎？" : "下次打開 ZotMax 就能回到這個專案。");
			root.createEl("p", { text: follow });
			this.button(root, "開啟紀錄", () => this.openFile(file), true);
			this.button(root, "完成", () => this.close());
		}, true);
		input.focus();
	}
}
module.exports = class ZotMax extends Plugin {
	async onload() {
		this.last = (await this.loadData())?.project;
		const open = (text = "", file = this.app.workspace.getActiveFile()) => new Desk(this, text, file).open();
		this.addRibbonIcon("book-marked", "ZotMax · 研究專案", () => open());
		this.addCommand({ id: "desk", name: "開啟研究專案", callback: () => open() });
		this.addCommand({ id: "capture", name: "收下選取段落", editorCallback: (editor, view) => {
			if (!editor.getSelection().trim()) return new Notice("先選取一段文字，連同頁碼一起選可以回到 PDF。");
			open(editor.getSelection(), view.file);
		} });
	}
	remember(project) {
		this.last = project;
		this.saveData({ project }).catch(() => new Notice("無法記住專案，請檢查外掛設定的寫入權限。"));
	}
};
