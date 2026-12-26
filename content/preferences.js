/* global Zotero, window, document, ChromeUtils, Services */
// Runs in the preferences pane scope. Inline handlers in preferences.xhtml run in the
// window scope, so the controller is attached to the window.
(function () {
	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const RULES_PREF = "extensions.zotero-bridge.routing.rules";
	const PROVIDER_PREF = "extensions.zotero-bridge.llm.provider";
	const USAGE_PREFS = ["extensions.zotero-bridge.usage.ledger", "extensions.zotero-bridge.usage.prices"];
	// Password inputs → secrets.js names. These are not bound with preference= (they never touch prefs.js)
	const SECRET_INPUTS = {
		"zb-anthropic-key": "anthropicKey",
		"zb-openai-key": "openaiKey",
		"zb-openrouter-key": "openrouterKey",
		"zb-notion-token": "notionToken",
		"zb-ncbi-key": "ncbiKey",
		"zb-openalex-key": "openalexKey",
	};
	const SAVE_DELAY_MS = 600;

	function el(tag, attrs = {}, text) {
		let e = document.createElementNS(HTML_NS, tag);
		for (let [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
		if (text !== undefined) e.textContent = text;
		return e;
	}

	function readRules() {
		try {
			let rules = JSON.parse(Zotero.Prefs.get(RULES_PREF, true) || "[]");
			return Array.isArray(rules) ? rules : [];
		}
		catch (e) {
			return [];
		}
	}

	function writeRules(rules) {
		Zotero.Prefs.set(RULES_PREF, JSON.stringify(rules), true);
	}

	function libraries() {
		let out = [{ value: "*", label: "全部文獻庫" }];
		for (let lib of Zotero.Libraries.getAll()) {
			if (lib.libraryType === "user") {
				out.push({ value: "user", label: lib.name || "我的文獻庫" });
			}
			else if (lib.libraryType === "group") {
				out.push({ value: String(Zotero.Groups.getGroupIDFromLibraryID(lib.libraryID)), label: `群組：${lib.name}` });
			}
		}
		return out;
	}

	function renderRules() {
		let container = document.getElementById("zb-rules");
		if (!container) return;
		container.replaceChildren();
		let rules = readRules();
		if (!rules.length) {
			container.append(el("p", { class: "zb-empty" }, "尚無規則：所有文獻都會使用預設的 Notion 資料庫與 Obsidian 資料夾。"));
			return;
		}
		let libs = libraries();
		let table = el("table", { class: "zb-rules-table" });
		let head = el("tr");
		for (let h of ["名稱", "文獻庫", "分類路徑", "Notion 資料庫連結", "Obsidian 子資料夾", ""]) head.append(el("th", {}, h));
		table.append(head);
		rules.forEach((rule, index) => {
			let tr = el("tr");
			let save = (field, value) => {
				let all = readRules();
				all[index][field] = value;
				writeRules(all);
			};
			let input = (field, placeholder) => {
				let i = el("input", { type: "text", placeholder });
				i.value = rule[field] || "";
				i.addEventListener("input", () => save(field, i.value.trim()));
				let td = el("td");
				td.append(i);
				return td;
			};
			let select = el("select");
			for (let lib of libs) {
				let o = el("option", { value: lib.value }, lib.label);
				select.append(o);
			}
			select.value = rule.library || "*";
			select.addEventListener("change", () => save("library", select.value));
			let libTd = el("td");
			libTd.append(select);

			let del = el("button", { type: "button" }, "刪除");
			del.addEventListener("click", () => {
				let all = readRules();
				all.splice(index, 1);
				writeRules(all);
				renderRules();
			});
			let delTd = el("td");
			delTd.append(del);

			tr.append(
				input("name", "例如：碩論"),
				libTd,
				input("collection", "例如：碩論/文獻回顧"),
				input("notionDatabase", "https://www.notion.so/..."),
				input("obsidianFolder", "例如：Zotero/碩論"),
				delTd,
			);
			table.append(tr);
		});
		container.append(table);
	}

	/** One box per provider (llm.js PROVIDERS): only the chosen one shows. */
	function updateProviderBoxes() {
		let value = Zotero.Prefs.get(PROVIDER_PREF, true);
		let provider = ["anthropic", "openai", "openrouter", "manual"].includes(value) ? value : "anthropic";
		for (let id of ["anthropic", "openai", "openrouter", "manual"]) {
			let box = document.getElementById(`zb-${id}-box`);
			if (box) box.hidden = id !== provider;
		}
	}

	// ---------- 撤稿提醒 (retraction.js) ----------

	/** Whether this Zotero provides the retraction data (Zotero.Retractions); never an error. */
	function retractionStatus() {
		let status = document.getElementById("zb-retraction-status");
		if (!status) return;
		let available = false;
		try {
			available = !!Zotero.ZoteroBridge.retraction.available();
		}
		catch (e) {
			available = false;
		}
		status.textContent = available
			? "Zotero 的撤稿資料可以讀到。"
			: "⚠️ 撤稿資料不可用：這個 Zotero 版本沒有提供撤稿資料（Zotero.Retractions），ZotMax 目前無法標示撤稿研究。";
	}

	// ---------- secrets (login manager via Zotero.ZoteroBridge.secrets) ----------

	let pendingSaves = new Map(); // input id → { timer, save }
	let inflightSaves = new Set();

	function secretStatus(text) {
		try {
			let status = document.getElementById("zb-secrets-status");
			if (status) status.textContent = text;
		}
		catch (e) {
			// The pane may already be closed when a save made on unload finishes
		}
	}

	function saveSecret(input, name) {
		let pending = pendingSaves.get(input.id);
		if (pending) clearTimeout(pending.timer);
		pendingSaves.delete(input.id);
		let p = Zotero.ZoteroBridge.secrets.set(name, input.value)
			.then(() => secretStatus(""))
			.catch((e) => {
				Zotero.logError(e);
				secretStatus(`❌ 無法儲存：${e.message || e}`);
			});
		inflightSaves.add(p);
		p.finally(() => inflightSaves.delete(p));
		return p;
	}

	/** Save anything typed but not yet stored (before testing Notion, or when the pane closes). */
	function flushSecrets() {
		for (let [id, pending] of [...pendingSaves]) {
			clearTimeout(pending.timer);
			pending.save();
			pendingSaves.delete(id);
		}
		return Promise.all([...inflightSaves]);
	}

	async function loadSecrets() {
		let bridge = Zotero.ZoteroBridge;
		if (!bridge || !bridge.secrets) return;
		for (let [id, name] of Object.entries(SECRET_INPUTS)) {
			let input = document.getElementById(id);
			if (!input || input.dataset.zbBound) continue;
			input.dataset.zbBound = "1";
			let edited = false;
			input.addEventListener("input", () => {
				edited = true;
				let pending = pendingSaves.get(id);
				if (pending) clearTimeout(pending.timer);
				let save = () => saveSecret(input, name);
				pendingSaves.set(id, { timer: setTimeout(save, SAVE_DELAY_MS), save });
			});
			input.addEventListener("change", () => saveSecret(input, name));
			try {
				let value = await bridge.secrets.get(name);
				// Don't overwrite what the user started typing while the stored value loaded
				if (!edited) input.value = value;
			}
			catch (e) {
				secretStatus(`❌ ${e.message || e}`);
			}
		}
	}

	// ---------- AI usage ----------

	function renderUsage() {
		let el = document.getElementById("zb-usage");
		let bridge = Zotero.ZoteroBridge;
		if (!el || !bridge) return;
		try {
			el.textContent = bridge.main.usageReport().join("\n");
		}
		catch (e) {
			el.textContent = `❌ ${e.message || e}`;
		}
	}

	let observers = null;

	// PubMed watches: the list is drawn by pubmed-watch.js
	function renderWatches() {
		let bridge = Zotero.ZoteroBridge;
		if (bridge && bridge.pubmedWatch) bridge.pubmedWatch.renderPrefs(document);
	}

	// Medical-literature search sources: IDs and problems with the settings (search-links.js)
	const SEARCH_PREFS = ["order", "disabled", "custom", "proxyPrefix"].map(k => `extensions.zotero-bridge.searchLinks.${k}`);

	function renderSearchSources() {
		let bridge = Zotero.ZoteroBridge;
		let pre = document.getElementById("zb-search-sources");
		if (!pre || !bridge || !bridge.searchLinks) return;
		try {
			pre.textContent = "資料庫 ID｜名稱：\n" + bridge.searchLinks.describeSources(bridge.searchLinks.readConfig()).join("\n");
		}
		catch (e) {
			pre.textContent = `❌ ${e.message || e}`;
		}
	}

	// ---------- 文獻自動分類: live validation of the rule and topic lists (classify.js) ----------

	/** Show what the parser makes of a textarea under it; errors name the line. */
	function validateList(textareaID, statusID, parse, describeOK) {
		let bridge = Zotero.ZoteroBridge;
		let ta = document.getElementById(textareaID);
		let status = document.getElementById(statusID);
		if (!ta || !status || !bridge || !bridge.classify) return;
		let { errors, ok } = parse(bridge.classify, ta.value);
		let lines = errors.length ? bridge.classify.describeErrors(errors) : [describeOK(ok)];
		status.textContent = lines.join("\n");
		status.classList.toggle("is-error", errors.length > 0);
		if (errors.length) ta.setAttribute("aria-invalid", "true");
		else ta.removeAttribute("aria-invalid");
	}

	const CLASSIFY_LISTS = [
		["zb-classify-rules", "zb-classify-rules-status", (C, text) => {
			let r = C.parseRules(text);
			return { errors: r.errors, ok: r.rules.length };
		}, n => (n ? `${n} 條規則，格式都正確。` : "還沒有規則。")],
		["zb-classify-topics", "zb-classify-topics-status", (C, text) => {
			let r = C.parseTopics(text);
			return { errors: r.errors, ok: r.topics.length };
		}, n => (n ? `${n} 個主題。` : "還沒有主題。")],
	];

	function setupClassify() {
		for (let [taID, statusID, parse, describeOK] of CLASSIFY_LISTS) {
			let ta = document.getElementById(taID);
			if (!ta) continue;
			let run = () => {
				try {
					validateList(taID, statusID, parse, describeOK);
				}
				catch (e) {
					// The pane may already be closed
				}
			};
			if (!ta.dataset.zbBound) {
				ta.dataset.zbBound = "1";
				ta.addEventListener("input", run);
			}
			// The bound pref fills the textarea after the pane loads: validate again then
			run();
			setTimeout(run, 0);
		}
	}

	// ---------- 劃線顏色與意義 (core.colorMeanings) ----------

	const COLOR_PREF = "extensions.zotero-bridge.annotations.colorMeanings";
	// Fallback names until Fluent translates zotero-bridge-color-name
	const COLOR_NAMES = { yellow: "黃色", red: "紅色", green: "綠色", blue: "藍色", purple: "紫色", magenta: "洋紅", orange: "橘色", gray: "灰色" };

	function readColorMeanings() {
		let bridge = Zotero.ZoteroBridge;
		return bridge.core.colorMeanings(Zotero.Prefs.get(COLOR_PREF, true) || "");
	}

	function writeColorMeanings(list) {
		Zotero.Prefs.set(COLOR_PREF, JSON.stringify(list.map(m => ({ color: m.color, meaning: m.meaning }))), true);
	}

	/** One row per Zotero colour: swatch, name, its meaning, and buttons to move it up or down. */
	function renderColorMeanings(focusID) {
		let list = document.getElementById("zb-colors");
		let bridge = Zotero.ZoteroBridge;
		if (!list || !bridge || !bridge.core) return;
		list.replaceChildren();
		let meanings = readColorMeanings();
		let defaults = new Map(bridge.core.DEFAULT_COLOR_MEANINGS.map(d => [d.color, d.meaning]));
		let move = (from, to) => {
			let all = readColorMeanings();
			let [m] = all.splice(from, 1);
			all.splice(to, 0, m);
			writeColorMeanings(all);
			renderColorMeanings(`zb-color-${to < from ? "up" : "down"}-${to}`);
		};
		meanings.forEach((m, i) => {
			let row = el("li", { class: "zb-color" });
			let swatch = el("span", { class: "zb-color-swatch", "aria-hidden": "true" });
			// The annotation colour itself (Zotero's data), not a theme colour
			swatch.style.backgroundColor = m.color;
			let nameID = `zb-color-name-${i}`;
			let name = el("span", { class: "zb-color-name", id: nameID });
			setL10n(name, "zotero-bridge-color-name", COLOR_NAMES[m.info.name] || m.info.name, { color: m.info.name });
			let input = el("input", { type: "text", id: `zb-color-${i}`, maxlength: "40", "aria-labelledby": nameID, placeholder: defaults.get(m.color) || "" });
			input.value = m.meaning;
			input.addEventListener("input", () => {
				let all = readColorMeanings();
				all[i].meaning = input.value.trim();
				writeColorMeanings(all);
			});
			let up = el("button", { type: "button", class: "zb-color-move", id: `zb-color-up-${i}`, "aria-describedby": nameID });
			setL10n(up, "zotero-bridge-color-up", "上移");
			up.disabled = i === 0;
			up.addEventListener("click", () => move(i, i - 1));
			let down = el("button", { type: "button", class: "zb-color-move", id: `zb-color-down-${i}`, "aria-describedby": nameID });
			setL10n(down, "zotero-bridge-color-down", "下移");
			down.disabled = i === meanings.length - 1;
			down.addEventListener("click", () => move(i, i + 1));
			row.append(swatch, name, input, up, down);
			list.append(row);
		});
		// Keep keyboard focus on the moved row (a disabled button at the end hands it to the other one)
		let target = focusID && document.getElementById(focusID);
		if (target && target.disabled) target = document.getElementById(focusID.replace(/-(up|down)-/, (all, d) => (d === "up" ? "-down-" : "-up-")));
		if (target) target.focus();
	}

	// ---------- 功能: identities and feature switches (features.js) ----------

	const ZB_PREF = "extensions.zotero-bridge.";
	// The rendered controls: { inputs, rows, reqs: Map feature ID → element, radios: Map identity → input,
	//   current, off, undo, reset, summary, stages, advanced, advancedFor, summaryFor }
	let featureUI = null;
	// After choosing an identity: { applied: identity, before: features.applyIdentity()'s result, off: IDs it
	// turned off } until the next manual change
	let undoState = null;
	// While an identity or an undo writes the switches: their observers wait for the last one
	let applying = false;

	function featureAPI() {
		let bridge = Zotero.ZoteroBridge;
		return bridge && bridge.features;
	}

	function setHidden(node, hidden) {
		// An attribute, not the property: XUL and HTML elements both honour it
		if (hidden) node.setAttribute("hidden", "true");
		else node.removeAttribute("hidden");
	}

	// ---------- 筆記資料夾: an Obsidian vault or a plain folder (design 1.0.0 §2.8) ----------

	const NOTES_APP_PREF = ZB_PREF + "notes.app";
	const VAULT_PATH_PREF = ZB_PREF + "obsidian.vaultPath";

	/** "folder" (a plain folder) or "obsidian" (anything else, as main.vaultSettings reads it). */
	function notesApp() {
		try {
			return Zotero.Prefs.get(NOTES_APP_PREF, true) === "folder" ? "folder" : "obsidian";
		}
		catch (e) {
			return "obsidian";
		}
	}

	/** The radio follows the pref; Obsidian-only rows hide while 一般資料夾 is chosen; the empty-path hint shows without a path. */
	function updateNotesApp() {
		let app = notesApp();
		let group = document.getElementById("zb-notes-app");
		if (group) {
			for (let radio of group.querySelectorAll("radio")) {
				if (radio.getAttribute("value") === app) radio.setAttribute("selected", "true");
				else radio.removeAttribute("selected");
			}
			try {
				if (group.value !== app) group.value = app;
			}
			catch (e) {
				// not a XUL radiogroup (tests)
			}
		}
		for (let node of document.querySelectorAll("[data-zb-notes-app]")) {
			setHidden(node, node.getAttribute("data-zb-notes-app") !== app);
		}
		let empty = document.getElementById("zb-vault-empty");
		if (empty) {
			let path = "";
			try {
				path = String(Zotero.Prefs.get(VAULT_PATH_PREF, true) || "").trim();
			}
			catch (e) {
				path = "";
			}
			setHidden(empty, !!path);
		}
	}

	/** A radio chosen: store it right away (the preference binding does too), then update the rows. */
	function setupNotesApp() {
		let group = document.getElementById("zb-notes-app");
		if (!group || group.zbWired) return;
		group.zbWired = true;
		group.addEventListener("command", (event) => {
			let radio = event.target && event.target.closest ? event.target.closest("radio") : null;
			let value = radio ? radio.getAttribute("value") : group.value;
			if (value !== "folder" && value !== "obsidian") return;
			if (notesApp() !== value || Zotero.Prefs.get(NOTES_APP_PREF, true) !== value) Zotero.Prefs.set(NOTES_APP_PREF, value, true);
			updateNotesApp();
		});
	}

	// ---------- the ZotMax plugin for Obsidian (design 1.4.0 §B; content/companion.js) ----------

	// The latest refresh; an older one's answer is dropped
	let companionGen = 0;

	/**
	 * 「安裝 Obsidian 外掛」 under the board style: shown for a folder that is an Obsidian vault; the button says 更新
	 * when the vault has an older copy, and goes away when there is nothing to do. Never throws.
	 */
	async function refreshCompanion({ keepStatus = false } = {}) {
		let gen = ++companionGen;
		let box = document.getElementById("zb-companion");
		let bridge = Zotero.ZoteroBridge;
		if (!box || !bridge || !bridge.companion) return;
		let status = null;
		try {
			status = await bridge.companion.status(bridge.main.vaultSettings());
		}
		catch (e) {
			// Nothing to offer (a folder that can't be read)
			Zotero.logError(e);
		}
		if (gen !== companionGen) return;
		try {
			let show = bridge.companion.describe(status);
			let button = document.getElementById("zb-companion-install");
			setHidden(box, !status);
			setHidden(button.parentNode, !show.button);
			if (show.button) button.setAttribute("label", show.button);
			document.getElementById("zb-companion-line").textContent = show.line;
			// After a click its own message says it all
			setHidden(document.getElementById("zb-companion-line"), keepStatus && !show.button);
			if (!keepStatus) document.getElementById("zb-companion-status").textContent = "";
		}
		catch (e) {
			// The pane closed while the folder was read
			Zotero.logError(e);
		}
	}

	async function installCompanion() {
		let line = document.getElementById("zb-companion-status");
		let button = document.getElementById("zb-companion-install");
		if (button.getAttribute("disabled") === "true") return;
		// Disabling and then hiding the button drops the focus: Tab would start again at the top of the settings
		let focused = document.activeElement === button;
		button.setAttribute("disabled", "true");
		let bridge = Zotero.ZoteroBridge;
		let done = false;
		let settings = bridge.main.vaultSettings();
		try {
			let before = await bridge.companion.install(settings);
			// null, current, newer: nothing was written; the row says how it is now. Another folder was chosen meanwhile:
			// the message isn't about that one
			done = !!before && (before.state === "install" || before.state === "update")
				&& bridge.main.vaultSettings().vaultPath === settings.vaultPath;
			line.textContent = done ? bridge.companion.describeDone(before) : "";
		}
		catch (e) {
			Zotero.logError(e);
			line.textContent = `沒有裝好：${e.message || e}`;
			done = true;
		}
		finally {
			button.removeAttribute("disabled");
		}
		await refreshCompanion({ keepStatus: done });
		if (focused) (button.parentNode.hasAttribute("hidden") ? line : button).focus();
	}

	// Back from Obsidian, which made .obsidian or updated the plugin meanwhile. An install's own message stays
	const companionFocus = () => refreshCompanion({ keepStatus: !!document.getElementById("zb-companion-status")?.textContent });

	function setupCompanion() {
		let button = document.getElementById("zb-companion-install");
		if (!button || button.zbWired) return;
		button.zbWired = true;
		button.addEventListener("command", installCompanion);
		window.addEventListener("focus", companionFocus);
	}

	/** False when ZotMax was set to another language than Zotero, whose Fluent would mix the two (languages.js). */
	function speaksZotero() {
		let L = languageAPI();
		return !L || L.followsZotero();
	}

	function languageAPI() {
		return Zotero.ZoteroBridge && Zotero.ZoteroBridge.languages;
	}

	/** 語言: the edition running now; another one restarts the add-on (languages.js change()). */
	function setupLanguage() {
		let select = document.getElementById("zb-language");
		let L = languageAPI();
		if (!select || !L) return;
		select.replaceChildren(...L.LANGUAGES.map(([id, name]) => el("option", { value: id, lang: id }, name)));
		select.value = L.language;
	}

	/**
	 * A Fluent message (zotero-bridge.ftl) on a leaf element, with the zh-TW text as the fallback until
	 * Fluent translates it. Unchanged id and args leave the element alone, so Fluent's text stays.
	 */
	function setL10n(node, id, fallback, args) {
		let json = args ? JSON.stringify(args) : null;
		if (node.getAttribute("data-l10n-id") === id && node.getAttribute("data-l10n-args") === json) return;
		node.textContent = fallback;
		if (!speaksZotero()) return;
		node.setAttribute("data-l10n-id", id);
		if (json) node.setAttribute("data-l10n-args", json);
		else node.removeAttribute("data-l10n-args");
	}

	function l10nEl(tag, attrs, id, fallback) {
		let node = el(tag, attrs);
		setL10n(node, id, fallback);
		return node;
	}

	// ---------- 在兩台電腦用同一個筆記資料夾 (design 1.1.0 §4; content/auto-writer.js) ----------

	const AUTO_WRITER_ENABLED_PREF = ZB_PREF + "autoWriter.enabled";
	const DEVICE_NAME_PREF = ZB_PREF + "autoWriter.deviceName";
	const GIT_GUIDE_URL = "https://github.com/bobyu89/ZotMax/blob/main/docs/guide/sync-github.md";
	const GIT_GUIDE_URL_EN = "https://github.com/bobyu89/ZotMax/blob/main/docs/guide/en/sync-github.md";
	const MULTI_DELAY_MS = 300;
	// [Fluent ID, the zh-TW FTL text]: the fallback until Fluent translates it, { $x } filled in here
	const MULTI_STRINGS = {
		mine: ["zotero-bridge-prefs-auto-writer-mine", "自動更新由這台電腦（{ $name }）負責。"],
		other: ["zotero-bridge-prefs-auto-writer-other", "自動更新由「{ $name }」負責（{ $date } 起）。這台電腦的自動同步、撤稿提醒和定時搜尋不會寫進這個資料夾；你按的指令照常可用。"],
		none: ["zotero-bridge-prefs-auto-writer-none", "還沒指定哪台電腦負責自動更新：第一台做自動更新的電腦會接手。"],
		unreadable: ["zotero-bridge-prefs-auto-writer-unreadable", "讀不懂 .zotmax/auto-writer.json（多半是同步衝突），兩台電腦都先暫停自動更新。按「改由這台電腦負責」就會修好。"],
		claim: ["zotero-bridge-prefs-auto-writer-claim", "改由這台電腦負責"],
		take: ["zotero-bridge-prefs-auto-writer-take", "由這台電腦負責"],
		claimed: ["zotero-bridge-prefs-auto-writer-claimed", "已改由這台電腦負責。另一台電腦收到這個變更（下次 Git 同步）就會停止自動更新。"],
		claimFailed: ["zotero-bridge-prefs-auto-writer-claim-failed", "改由這台電腦負責失敗：{ $error }"],
		gitignoreCreate: ["zotero-bridge-prefs-gitignore-create", "建立 .gitignore"],
		gitignoreFill: ["zotero-bridge-prefs-gitignore-fill", "補齊 .gitignore"],
		gitignoreCreated: ["zotero-bridge-prefs-gitignore-created", "已建立 .gitignore：Obsidian 的視窗配置、垃圾桶、系統暫存檔和 PDF 不會上傳。"],
		gitignoreAppended: ["zotero-bridge-prefs-gitignore-appended", "已在 .gitignore 補上 { $count } 行，你原本寫的都保留。"],
		gitignoreComplete: ["zotero-bridge-prefs-gitignore-complete", ".gitignore 已經設定好了。"],
		gitignoreClaimed: ["zotero-bridge-prefs-gitignore-claimed", "這台電腦也接下了自動更新。"],
		gitignoreFailed: ["zotero-bridge-prefs-gitignore-failed", "寫入 .gitignore 失敗：{ $error }"],
		autosyncNotWriter: ["zotero-bridge-prefs-autosync-not-writer", "這台電腦不負責自動更新：自動同步只更新 Notion，筆記資料夾由「{ $name }」更新。"],
		missing: ["zotero-bridge-prefs-multi-missing", "找不到這個資料夾：先選一個存在的筆記資料夾，才能建立 .gitignore 或指定負責自動更新的電腦。"],
	};

	// timer: the debounced refresh; gen: the latest refresh (an older one's answer is dropped); last: what it showed
	let multi = { timer: null, gen: 0, last: null };

	function multiFallback(key, args) {
		return MULTI_STRINGS[key][1].replace(/\{ \$(\w+) \}/g, (m, k) => (args && args[k] !== undefined ? String(args[k]) : m));
	}

	function setMultiText(node, key, args) {
		setL10n(node, MULTI_STRINGS[key][0], multiFallback(key, args), args);
	}

	/** A XUL button's label: the zh-TW text in `label`, Fluent's .label once it translates. */
	function setMultiLabel(node, key) {
		let [id, fallback] = MULTI_STRINGS[key];
		if (node.getAttribute("data-l10n-id") === id) return;
		node.setAttribute("label", fallback);
		if (speaksZotero()) node.setAttribute("data-l10n-id", id);
	}

	/** One sentence per message under the buttons (「已建立 .gitignore…」「這台電腦也接下了自動更新。」); [] clears it. */
	function multiStatus(entries) {
		let status = document.getElementById("zb-git-status");
		if (!status) return;
		status.replaceChildren(...entries.map(([key, args]) => {
			let span = el("span");
			setMultiText(span, key, args);
			return span;
		}));
	}

	/** ZB.autoWriter (design 1.1.0 §2.3), or null: not loaded, or turned off with the hidden autoWriter.enabled. */
	function autoWriterAPI() {
		let bridge = Zotero.ZoteroBridge;
		let A = bridge && bridge.autoWriter;
		if (!A || typeof A.state !== "function") return null;
		try {
			if (Zotero.Prefs.get(AUTO_WRITER_ENABLED_PREF, true) === false) return null;
		}
		catch (e) {
			// no such pref yet: on
		}
		return A;
	}

	function multiVaultPath() {
		try {
			return String(Zotero.Prefs.get(VAULT_PATH_PREF, true) || "").trim();
		}
		catch (e) {
			return "";
		}
	}

	/** Local YYYY-MM-DD of the marker's claimedAt. */
	function localDate(iso) {
		let d = new Date(iso);
		if (!iso || isNaN(d.getTime())) return String(iso || "").slice(0, 10);
		let pad = n => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	}

	/**
	 * Whether the folder is there. A path typed half-way, or a folder that was moved, is not: nothing is offered
	 * for it (a parent's .git would otherwise read as 「這個資料夾用 Git 同步」). Unknown (no IOUtils) counts as there.
	 */
	async function folderExists(path) {
		try {
			if (typeof IOUtils === "undefined") return true;
			return !!(await IOUtils.exists(path));
		}
		catch (e) {
			return true;
		}
	}

	function markerName(marker) {
		return (marker && (String(marker.name || "").trim() || marker.deviceId)) || "";
	}

	function scheduleMultiComputer() {
		if (multi.timer) clearTimeout(multi.timer);
		multi.timer = setTimeout(() => {
			multi.timer = null;
			refreshMultiComputer();
		}, MULTI_DELAY_MS);
	}

	/**
	 * The sub-area under 筆記資料夾 and the line under 自動同步, from the marker and the .gitignore of the folder
	 * set now. Hidden without a folder or without auto-writer.js. Never throws; resolves to what it showed
	 * ({ vault, decision, state, gitignore }) or null. keepStatus: leave the line under the buttons (after a button).
	 */
	async function refreshMultiComputer({ keepStatus = false } = {}) {
		let gen = ++multi.gen;
		let box = document.getElementById("zb-multi");
		let writerLine = document.getElementById("zb-autosync-writer");
		if (!box) return null;
		if (!keepStatus) multiStatus([]);
		let A = autoWriterAPI();
		let vault = multiVaultPath();
		let hide = () => {
			setHidden(box, true);
			if (writerLine) setHidden(writerLine, true);
			multi.last = null;
			return null;
		};
		if (!A || !vault) return hide();
		let st = null;
		let gi = null;
		let there = true;
		try {
			[st, gi, there] = await Promise.all([
				A.state(vault),
				// A .gitignore that can't be read: the button offers to create one (writeGitignore says what fails)
				Promise.resolve().then(() => A.gitignoreStatus(vault)).catch(() => null),
				folderExists(vault),
			]);
		}
		catch (e) {
			Zotero.logError(e);
			st = null;
		}
		if (gen !== multi.gen) return multi.last;
		if (!st || st.decision === "off") return hide();
		try {
			if (!there) {
				// A folder that isn't there: the heading, the hint, the guide and one line saying why nothing else shows
				setHidden(box, false);
				setHidden(document.getElementById("zb-sync-box"), true);
				setHidden(document.getElementById("zb-gitignore"), true);
				if (writerLine) setHidden(writerLine, true);
				multiStatus([["missing"]]);
				multi.last = { vault, decision: "missing", state: st, gitignore: gi };
				return multi.last;
			}
			let decision = st.decision;
			let git = !!st.git;
			let foreign = decision === "other" || decision === "unreadable";
			setHidden(box, false);
			setHidden(document.getElementById("zb-sync-box"), !(git || foreign));
			setHidden(document.getElementById("zb-git-hint"), !git);
			let line = document.getElementById("zb-auto-writer");
			if (decision === "mine") setMultiText(line, "mine", { name: A.deviceName() });
			else if (decision === "other") setMultiText(line, "other", { name: markerName(st.marker), date: localDate(st.marker && st.marker.claimedAt) });
			else if (decision === "unreadable") setMultiText(line, "unreadable");
			else setMultiText(line, "none");
			let claim = document.getElementById("zb-auto-writer-claim");
			setHidden(claim, decision === "mine");
			if (decision !== "mine") setMultiLabel(claim, decision === "none" ? "take" : "claim");
			let name = document.getElementById("zb-device-name");
			if (name) {
				let host = "";
				try {
					host = A.hostName() || "";
				}
				catch (e) {
					host = "";
				}
				name.setAttribute("placeholder", host);
			}
			let button = document.getElementById("zb-gitignore");
			setHidden(button, !!(gi && gi.complete));
			if (!(gi && gi.complete)) setMultiLabel(button, gi && gi.exists ? "gitignoreFill" : "gitignoreCreate");
			if (writerLine) {
				setHidden(writerLine, decision !== "other");
				if (decision === "other") setMultiText(writerLine, "autosyncNotWriter", { name: markerName(st.marker) });
			}
			multi.last = { vault, decision, state: st, gitignore: gi };
		}
		catch (e) {
			// The pane closed while the folder was read
			Zotero.logError(e);
		}
		return multi.last;
	}

	/** Buttons that answer slowly (a network drive): one click at a time. */
	async function multiBusy(id, fn) {
		let button = document.getElementById(id);
		if (button && button.getAttribute("disabled") === "true") return multi.last;
		if (button) button.setAttribute("disabled", "true");
		try {
			return await fn();
		}
		finally {
			if (button) button.removeAttribute("disabled");
		}
	}

	/** 「改由這台電腦負責」／「由這台電腦負責」: this computer's marker, over another computer's or an unreadable one. */
	function claimAutoWriter() {
		return multiBusy("zb-auto-writer-claim", async () => {
			let A = autoWriterAPI();
			let vault = multiVaultPath();
			if (!A || !vault || !(await folderExists(vault))) return refreshMultiComputer();
			let entries;
			try {
				await A.claim(vault, { force: true });
				entries = [["claimed"]];
			}
			catch (e) {
				Zotero.logError(e);
				entries = [["claimFailed", { error: e.message || String(e) }]];
			}
			// The folder changed while this ran: its sub-area shows the new folder, not this result
			if (multiVaultPath() !== vault) return refreshMultiComputer();
			multiStatus(entries);
			return refreshMultiComputer({ keepStatus: true });
		});
	}

	/** 「建立 .gitignore」／「補齊 .gitignore」 (auto-writer.js §4.3); a folder no computer looks after yet: this one does. */
	function writeGitignore() {
		return multiBusy("zb-gitignore", async () => {
			let A = autoWriterAPI();
			let vault = multiVaultPath();
			// Never into a folder that isn't there (the refresh says so)
			if (!A || !vault || !(await folderExists(vault))) return refreshMultiComputer();
			let entries;
			try {
				let before = await A.state(vault);
				let r = await A.writeGitignore(vault);
				let count = Array.isArray(r.added) ? r.added.length : Number(r.added) || 0;
				entries = [r.status === "created" ? ["gitignoreCreated"]
					: r.status === "appended" ? ["gitignoreAppended", { count }]
						: ["gitignoreComplete"]];
				if (before && before.decision === "none") {
					try {
						// claim() leaves a marker that arrived meanwhile (another computer's) alone: say so only when it is ours
						let after = await A.claim(vault);
						if (after && after.decision === "mine") entries.push(["gitignoreClaimed"]);
					}
					catch (e) {
						Zotero.logError(e);
					}
				}
			}
			catch (e) {
				Zotero.logError(e);
				entries = [["gitignoreFailed", { error: e.message || String(e) }]];
			}
			if (multiVaultPath() !== vault) return refreshMultiComputer();
			multiStatus(entries);
			return refreshMultiComputer({ keepStatus: true });
		});
	}

	/** 這台電腦的名稱 changed: the marker renamed when this computer is the one (rename() checks). */
	async function renameDevice() {
		let A = autoWriterAPI();
		let vault = multiVaultPath();
		if (A && vault) {
			try {
				await A.rename(vault);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		return refreshMultiComputer({ keepStatus: true });
	}

	function openGitGuide() {
		Zotero.launchURL(Zotero.ZoteroBridge.languages.language === "en-US" ? GIT_GUIDE_URL_EN : GIT_GUIDE_URL);
	}

	function setupMultiComputer() {
		let box = document.getElementById("zb-multi");
		if (!box || box.zbWired) return;
		box.zbWired = true;
		let on = (id, type, fn) => {
			let node = document.getElementById(id);
			if (node) node.addEventListener(type, () => fn());
		};
		on("zb-vault-path", "input", scheduleMultiComputer);
		on("zb-auto-writer-claim", "command", claimAutoWriter);
		on("zb-gitignore", "command", writeGitignore);
		on("zb-git-guide", "command", openGitGuide);
		// Stored first (whether the preference binding has written it yet or not), then the marker renamed
		on("zb-device-name", "change", () => {
			let input = document.getElementById("zb-device-name");
			if (Zotero.Prefs.get(DEVICE_NAME_PREF, true) !== input.value) Zotero.Prefs.set(DEVICE_NAME_PREF, input.value, true);
			return renameDevice();
		});
	}

	function teardownMultiComputer() {
		if (multi.timer) clearTimeout(multi.timer);
		multi.timer = null;
		multi.gen++;
	}

	/** Sections marked data-zb-feature="<IDs>" show while any of those features is on. */
	function applyDisclosure() {
		let F = featureAPI();
		if (!F) return;
		let root = document.getElementById("zotero-bridge-prefs") || document;
		for (let node of root.querySelectorAll("[data-zb-feature]")) {
			let ids = node.getAttribute("data-zb-feature").split(/\s+/).filter(Boolean);
			setHidden(node, !ids.some((id) => {
				try {
					return F.isEnabled(id);
				}
				catch (e) {
					return true;
				}
			}));
		}
		// Tabs left empty, an open search and the note under a switch follow the sections
		updatePanels();
	}

	/** An identity's name as its card shows it: 「🎓 研究生論文」. */
	function identityName(F, name) {
		let i = F.IDENTITIES[name];
		return `${i.icon} ${i.label}`;
	}

	/** One identity card: a radio, its name (🎓 carries 「預設」) and what it turns on. */
	function identityCard(F, name, ui) {
		let i = F.IDENTITIES[name];
		let id = `zb-identity-${name}`;
		let radio = el("input", { type: "radio", name: "zb-identity", value: name, id, "aria-describedby": `${id}-desc` });
		radio.addEventListener("change", () => {
			if (radio.checked) chooseIdentity(name);
		});
		let head = el("span", { class: "zb-identity-head" });
		head.append(l10nEl("span", { class: "zb-identity-name" }, i.l10n, identityName(F, name)));
		if (name === F.IDENTITY_ORDER[0]) {
			head.append(l10nEl("span", { class: "zb-tag zb-tag-default" }, "zotero-bridge-identity-default-tag", "預設"));
		}
		let text = el("span", { class: "zb-identity-text" });
		text.append(head, l10nEl("span", { class: "zb-identity-desc", id: `${id}-desc` }, `${i.l10n}-desc`, i.desc));
		let label = el("label", { class: "zb-identity", for: id });
		label.append(radio, text);
		ui.radios.set(name, radio);
		return label;
	}

	/** One switch row: checkbox, name, tags (選用, AI・要付費, 連網), description and the requires note. */
	function featureRow(F, f, ui) {
		let id = `zb-feature-${f.id}`;
		let input = el("input", { type: "checkbox", id, "aria-describedby": `${id}-desc ${id}-req` });
		input.addEventListener("change", () => {
			// A manual change ends the chance to undo the identity
			undoState = null;
			F.setEnabled(f.id, input.checked);
			// The pref observer redraws too; this covers a pane without observers
			updateFeatures();
		});
		let head = el("div", { class: "zb-feature-head" });
		head.append(l10nEl("label", { class: "zb-feature-name", for: id, id: `${id}-name` }, f.l10n.name, f.label));
		if (f.optional) head.append(l10nEl("span", { class: "zb-tag zb-tag-optional" }, "zotero-bridge-feature-tag-optional", "選用"));
		if (f.usesAI) head.append(l10nEl("span", { class: "zb-tag zb-tag-ai" }, "zotero-bridge-feature-tag-ai", "AI・要付費"));
		if (f.usesNetwork) head.append(l10nEl("span", { class: "zb-tag zb-tag-network" }, "zotero-bridge-feature-tag-network", "連網"));
		let req = el("p", { class: "zb-feature-req", id: `${id}-req` });
		setHidden(req, true);
		let body = el("div", { class: "zb-feature-body" });
		body.append(head, l10nEl("p", { class: "zb-feature-desc", id: `${id}-desc` }, f.l10n.desc, f.desc), req);
		let row = el("div", { class: f.folded ? "zb-feature zb-feature-sub" : "zb-feature", "data-feature": f.id });
		row.append(input, body);
		ui.inputs.set(f.id, input);
		ui.rows.set(f.id, row);
		ui.reqs.set(f.id, req);
		return row;
	}

	/**
	 * 功能: three identity cards, the line on how the switches differ from the chosen one (復原, 回到這個身分的
	 * 預設), what the identity turns on by stage, and every switch under 「進階：逐項開關」: by stage, each
	 * folded feature nested under its host.
	 */
	function renderFeatures() {
		let container = document.getElementById("zb-features");
		let F = featureAPI();
		if (!container || !F) return false;
		container.replaceChildren();
		let ui = { inputs: new Map(), rows: new Map(), reqs: new Map(), radios: new Map(), advancedFor: null, summaryFor: null };

		let cards = el("div", { class: "zb-identities", role: "radiogroup" });
		setL10n(cards, "zotero-bridge-identity-group", "");
		cards.setAttribute("aria-label", "身分");
		for (let name of F.IDENTITY_ORDER) cards.append(identityCard(F, name, ui));

		let status = el("div", { class: "zb-identity-status" });
		// Announced when an identity is applied or a switch makes the switches differ from it
		let live = el("p", { role: "status" });
		ui.current = el("span", { class: "zb-identity-current" });
		ui.off = el("span", { class: "zb-identity-off" });
		live.append(ui.current, ui.off);
		ui.undo = l10nEl("button", { type: "button", class: "zb-undo" }, "zotero-bridge-identity-undo", "復原");
		ui.undo.addEventListener("click", undoIdentity);
		ui.reset = l10nEl("button", { type: "button", class: "zb-identity-reset" }, "zotero-bridge-identity-reset", "回到這個身分的預設");
		ui.reset.addEventListener("click", () => chooseIdentity(F.identity(), { focus: true }));
		let actions = el("p", { class: "zb-identity-actions" });
		actions.append(ui.undo, ui.reset);
		status.append(live, actions);

		ui.summary = el("section", { class: "zb-identity-summary", "aria-labelledby": "zb-identity-summary-title" });
		ui.stages = el("ul", { class: "zb-identity-stages" });
		ui.summary.append(l10nEl("h3", { id: "zb-identity-summary-title" }, "zotero-bridge-identity-summary-title", "這個身分打開的功能"), ui.stages);

		ui.advanced = el("details", { id: "zb-features-advanced", class: "zb-more zb-features-advanced" });
		let summary = el("summary");
		setL10n(summary, "zotero-bridge-features-advanced", `進階：逐項開關（${F.FEATURES.length} 項）`, { count: F.FEATURES.length });
		ui.advanced.append(summary);
		for (let group of F.GROUPS) {
			let section = el("section", { class: "zb-feature-group", "aria-labelledby": `zb-feature-group-${group.id}` });
			section.append(l10nEl("h3", { id: `zb-feature-group-${group.id}` }, group.l10n, group.label));
			for (let f of F.FEATURES.filter(x => x.group === group.id && !x.folded)) {
				let family = el("div", { class: "zb-feature-family" });
				family.append(featureRow(F, f, ui));
				let subs = F.foldedUnder(f.id);
				if (subs.length) {
					// Options of the host: indented under it, named by it for screen readers
					let box = el("div", { class: "zb-feature-subs", role: "group", "aria-labelledby": `zb-feature-${f.id}-name` });
					for (let sub of subs) box.append(featureRow(F, sub, ui));
					family.append(box);
				}
				section.append(family);
			}
			ui.advanced.append(section);
		}
		container.append(cards, status, ui.summary, ui.advanced);
		featureUI = ui;
		updateFeatures();
		return true;
	}

	/** 「這個身分打開的功能」: one line per stage, the host features the identity turns on. */
	function renderSummary(F, name) {
		let ui = featureUI;
		ui.stages.replaceChildren();
		for (let group of F.GROUPS.filter(g => g.id !== "base")) {
			let on = F.FEATURES.filter(f => f.group === group.id && !f.folded && f.identities[name]);
			if (!on.length) continue;
			let names = el("span", { class: "zb-identity-list" });
			on.forEach((f, i) => {
				if (i) names.append(listSeparator());
				names.append(l10nEl("span", {}, f.l10n.name, f.label));
			});
			let li = el("li");
			li.append(l10nEl("span", { class: "zb-identity-stage" }, group.l10n, group.label), names);
			ui.stages.append(li);
		}
	}

	/** Switch states, the identity line and the disclosed sections, from the prefs. */
	function updateFeatures() {
		let F = featureAPI();
		if (!F || applying) return;
		if (featureUI) {
			let ui = featureUI;
			for (let f of F.FEATURES) {
				let input = ui.inputs.get(f.id);
				let blockedBy = f.requires.find(r => !F.isEnabled(r));
				input.checked = F.rawValue(f.id);
				input.disabled = !!blockedBy;
				ui.rows.get(f.id).classList.toggle("is-blocked", !!blockedBy);
				let req = ui.reqs.get(f.id);
				setHidden(req, !blockedBy);
				if (blockedBy) setL10n(req, "zotero-bridge-feature-requires", `要先打開「${F.get(blockedBy).label}」才會生效。`, { req: blockedBy });
			}
			let name = F.identity();
			for (let [n, radio] of ui.radios) radio.checked = n === name;
			// What applying the identity would change: what it turns on is what the user turned off, and back
			let diff = F.identityDiff(name);
			let same = !diff.on.length && !diff.off.length;
			let justApplied = !!(undoState && undoState.applied === name && same);
			if (!justApplied) undoState = null;
			let label = identityName(F, name);
			if (justApplied) {
				setL10n(ui.current, "zotero-bridge-identity-applied", `已切換到「${label}」。`, { identity: name });
			}
			else if (same) {
				setL10n(ui.current, "zotero-bridge-identity-current", `目前：${label}`, { identity: name });
			}
			else {
				let args = { identity: name, on: diff.off.length, off: diff.on.length };
				setL10n(ui.current, "zotero-bridge-identity-current-diff", `目前：${label}（另外打開 ${args.on} 項、關掉 ${args.off} 項）`, args);
			}
			let off = justApplied ? undoState.off : [];
			setHidden(ui.off, !off.length);
			if (off.length) {
				let list = off.map(featureLabel).join(listSeparator());
				setL10n(ui.off, "zotero-bridge-identity-applied-off", `關掉了：${list}（筆記和資料都保留，隨時能再打開）。`, { list });
			}
			else {
				clearL10n(ui.off);
			}
			setHidden(ui.undo, !justApplied);
			setHidden(ui.reset, justApplied || same);
			// What the identity turns on, for the two that leave things off
			setHidden(ui.summary, name === "complete");
			if (ui.summaryFor !== name) {
				renderSummary(F, name);
				ui.summaryFor = name;
			}
			// 進階 opens with ⚙️ 完整 and closes with the others; the user's own toggle stands until the identity changes
			if (ui.advancedFor !== name) {
				ui.advanced.open = name === "complete";
				ui.advancedFor = name;
			}
		}
		applyDisclosure();
	}

	/**
	 * A card (or 「回到這個身分的預設」): the identity and its switches at once, with 復原. Cards chosen one
	 * after another (arrow keys walk the radios, and each one they reach is chosen) undo to the state
	 * before the first, and 關掉了 lists what went off since then.
	 */
	function chooseIdentity(name, { focus = false } = {}) {
		let F = featureAPI();
		if (!F) return;
		applying = true;
		try {
			let applied = F.applyIdentity(name);
			let before = undoState ? undoState.before : applied;
			undoState = { applied: name, before, off: F.identityDiff(name, before.values).off };
		}
		finally {
			applying = false;
		}
		updateFeatures();
		// 「回到這個身分的預設」 hides now: keep keyboard focus in the identity group
		if (focus && featureUI) featureUI.radios.get(name).focus();
	}

	function undoIdentity() {
		let F = featureAPI();
		if (!F || !undoState) return;
		let before = undoState.before;
		undoState = null;
		applying = true;
		try {
			F.restoreIdentity(before);
		}
		finally {
			applying = false;
		}
		updateFeatures();
		// The undo button is hidden now: keep keyboard focus in the identity group
		let target = featureUI && featureUI.radios.get(F.identity());
		if (target) target.focus();
	}

	// ---------- tabs, search and showSection (DESIGN.md → Settings pane structure) ----------

	// The tab chosen last, and a section an opener asks for before (or while) the pane is open
	const LAST_TAB_PREF = "extensions.zotero-bridge.prefs.lastTab";
	const PENDING_PREF = "extensions.zotero-bridge.prefs.pendingSection";
	const FIRST_TAB = "features";
	const FLASH_MS = 2000;
	const HIGHLIGHT = "zb-search";
	// Text the search skips: form values, hidden blocks, the search box and tabs themselves
	const SKIP_VISIBLE = "input, textarea, select, script, style, [hidden], [no-highlight]";
	const SKIP_OFF = "input, textarea, select, script, style, [no-highlight]";

	// { root, tabs: [button], panels: Map tab ID → panel, empties: Map tab ID → empty state, sections,
	//   search, status, off, zSearch: Zotero's own settings search field, timers, hits, flashed }
	let nav = null;
	// While our search is active: { query, opened: <details> we opened to show a match }
	let searchState = null;
	// While Zotero's own settings search (top of the window) has text
	let globalSearch = false;
	// The line under a switch after showSection() on a section whose feature is off
	let notice = null;

	function attr(node, name) {
		return node.getAttribute(name) || "";
	}

	function later(fn, ms = 0) {
		if (!nav) return null;
		let timers = nav.timers;
		let handle = setTimeout(() => {
			timers.delete(handle);
			try {
				fn();
			}
			catch (e) {
				// The pane may already be closed
			}
		}, ms);
		timers.add(handle);
		return handle;
	}

	function cancel(handle) {
		if (!handle) return;
		clearTimeout(handle);
		if (nav) nav.timers.delete(handle);
	}

	function reducedMotion() {
		try {
			return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		}
		catch (e) {
			return true;
		}
	}

	function tabOf(section) {
		let panel = section.closest("[role=tabpanel]");
		return panel ? attr(panel, "data-zb-tab") : "";
	}

	function sectionID(section) {
		return attr(section, "data-zb-section");
	}

	function findSection(id) {
		return nav && nav.sections.find(s => sectionID(s) === id);
	}

	function sectionTitle(section) {
		let h = section.getElementsByTagNameNS(HTML_NS, "h2")[0];
		return (h && h.textContent.trim()) || sectionID(section);
	}

	/** The tab's own text: Fluent's translation once it ran. */
	function tabLabel(id) {
		let tab = nav && nav.tabs.find(t => attr(t, "data-zb-tab") === id);
		return tab ? tab.textContent.trim() : id;
	}

	/** A switch's name as the 功能 tab shows it (translated), else the catalog's. */
	function featureLabel(id) {
		let row = featureUI && featureUI.rows.get(id);
		let name = row && row.querySelector(".zb-feature-name");
		if (name && name.textContent.trim()) return name.textContent.trim();
		try {
			return featureAPI().get(id).label;
		}
		catch (e) {
			return id;
		}
	}

	function listSeparator() {
		return /^(zh|ja)/i.test(String(Zotero.locale || "zh")) ? "、" : ", ";
	}

	function selectTab(id, { focus = false, store = true } = {}) {
		if (!nav) return false;
		let tab = nav.tabs.find(t => attr(t, "data-zb-tab") === id);
		if (!tab) return false;
		for (let t of nav.tabs) {
			let on = t === tab;
			t.setAttribute("aria-selected", on ? "true" : "false");
			t.setAttribute("tabindex", on ? "0" : "-1");
			let panel = nav.panels.get(attr(t, "data-zb-tab"));
			if (panel) panel.classList.toggle("is-selected", on);
		}
		nav.current = id;
		if (store) {
			try {
				Zotero.Prefs.set(LAST_TAB_PREF, id, true);
			}
			catch (e) {}
		}
		if (focus) tab.focus();
		return true;
	}

	/** ARIA tabs: ← → move and select (selection follows focus), Home and End jump to the ends. */
	function onTabKey(event) {
		let i = nav ? nav.tabs.indexOf(event.target) : -1;
		if (i < 0) return;
		let n = nav.tabs.length;
		let to = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[event.key];
		if (to === undefined) return;
		event.preventDefault();
		selectTab(attr(nav.tabs[to], "data-zb-tab"), { focus: true });
	}

	/** A tab whose sections are all switched off says so and points to 功能, instead of showing nothing. */
	function updatePanels() {
		if (!nav) return;
		for (let [id, panel] of nav.panels) {
			let box = nav.empties.get(id);
			if (!box) continue;
			let sections = [...panel.querySelectorAll("[data-zb-section]")];
			let empty = sections.length > 0 && sections.every(s => s.hasAttribute("hidden"));
			setHidden(box, !empty);
			if (!empty) continue;
			let ids = [...new Set(sections.flatMap(s => attr(s, "data-zb-feature").split(/\s+/).filter(Boolean)))];
			let features = ids.map(featureLabel).join(listSeparator());
			setL10n(box.firstElementChild, "zotero-bridge-prefs-tab-empty",
				`這一頁的功能都關著：${features}。到「功能」打開其中一個，它的設定就會出現在這裡。`, { features });
		}
		if (searchState) runSearch(searchState.query);
		updateNotice();
	}

	// ----- showSection -----

	function flash(node) {
		if (!nav) return;
		if (nav.flashed && nav.flashed !== node) nav.flashed.classList.remove("zb-flash");
		cancel(nav.flashTimer);
		node.classList.add("zb-flash");
		nav.flashed = node;
		nav.flashTimer = later(() => {
			node.classList.remove("zb-flash");
			if (nav && nav.flashed === node) nav.flashed = null;
		}, FLASH_MS);
	}

	/** Scroll to a section or switch row, highlight it briefly and move keyboard focus there. */
	function reveal(node, focusTarget) {
		if (typeof node.scrollIntoView === "function") {
			node.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
		}
		flash(node);
		if (focusTarget && typeof focusTarget.focus === "function") {
			try {
				focusTarget.focus({ preventScroll: true });
			}
			catch (e) {}
		}
	}

	/** The switch to turn on for a hidden section: the first one that is off, or what it needs first. */
	function switchFor(section) {
		let F = featureAPI();
		let ids = attr(section, "data-zb-feature").split(/\s+/).filter(Boolean);
		if (!F || !ids.length) return ids[0] || null;
		let id = ids.find((i) => {
			try {
				return !F.rawValue(i);
			}
			catch (e) {
				return false;
			}
		}) || ids[0];
		// A switch that needs another one off (AI 主題分類 needs 文獻自動分類): point at that one
		for (let seen = new Set(); !seen.has(id); seen.add(id)) {
			let next = null;
			try {
				next = F.get(id).requires.find(r => !F.isEnabled(r));
			}
			catch (e) {}
			if (!next) break;
			id = next;
		}
		return id;
	}

	function clearNotice() {
		if (!notice) return;
		notice.el.remove();
		if (notice.describedBy === null) notice.input.removeAttribute("aria-describedby");
		else notice.input.setAttribute("aria-describedby", notice.describedBy);
		notice = null;
	}

	function updateNotice() {
		if (!notice) return;
		let open = !notice.section.hasAttribute("hidden");
		let args = { section: sectionTitle(notice.section), tab: tabLabel(tabOf(notice.section)) };
		if (open) {
			setL10n(notice.text, "zotero-bridge-prefs-section-ready", `已打開。「${args.section}」的設定在「${args.tab}」分頁。`, args);
		}
		else {
			setL10n(notice.text, "zotero-bridge-prefs-section-off", `「${args.section}」的設定在「${args.tab}」分頁，打開這個功能後才會出現。`, args);
		}
		setHidden(notice.go, !open);
	}

	/** A switch row folded away under 「進階：逐項開關」: open it (it stays open until the identity changes). */
	function unfoldSwitch(row) {
		let details = row.closest("details");
		if (details && !details.open) details.open = true;
	}

	/**
	 * 「feature:<ID>」: the 功能 tab at that switch (a host row or one folded under its host). An ID the
	 * catalog doesn't know (an opener from another version) still lands on 功能, and says false.
	 */
	function showFeature(id) {
		let row = featureUI && featureUI.rows.get(id);
		if (searchState) endSearch();
		clearNotice();
		selectTab(FIRST_TAB);
		if (!row) return false;
		unfoldSwitch(row);
		reveal(row, featureUI.inputs.get(id));
		return true;
	}

	/** A section of a switched-off feature: the 功能 tab, that switch highlighted, one line on where the settings go. */
	function showSwitch(section) {
		selectTab(FIRST_TAB);
		let id = switchFor(section);
		let row = id && featureUI && featureUI.rows.get(id);
		let input = id && featureUI && featureUI.inputs.get(id);
		if (!row || !input) {
			let box = findSection(FIRST_TAB);
			if (box) reveal(box);
			return true;
		}
		unfoldSwitch(row);
		let p = el("p", { class: "zb-feature-note", id: "zb-section-notice" });
		let text = el("span");
		let go = l10nEl("button", { type: "button", class: "zb-notice-go" }, "zotero-bridge-prefs-section-go", "前往設定");
		let target = sectionID(section);
		go.addEventListener("click", () => showSection(target));
		p.append(text, go);
		row.querySelector(".zb-feature-body").append(p);
		notice = { el: p, text, go, section, input, describedBy: input.getAttribute("aria-describedby") };
		input.setAttribute("aria-describedby", `${notice.describedBy || ""} zb-section-notice`.trim());
		updateNotice();
		reveal(row, input);
		return true;
	}

	/**
	 * Open a section by its data-zb-section ID (or a tab by its ID): its tab, scrolled to and highlighted
	 * for a moment. A section hidden because its feature is off opens the 功能 tab at that switch instead;
	 * 「feature:<ID>」 opens 功能 at a feature's switch.
	 */
	function showSection(id) {
		if (!nav) return false;
		id = String(id || "");
		if (id.startsWith("feature:")) return showFeature(id.slice("feature:".length));
		let section = findSection(id);
		if (!section && !nav.panels.has(id)) return false;
		if (searchState) endSearch();
		clearNotice();
		if (!section) {
			selectTab(id);
			reveal(nav.panels.get(id), nav.tabs.find(t => attr(t, "data-zb-tab") === id));
			return true;
		}
		if (section.hasAttribute("hidden")) return showSwitch(section);
		selectTab(tabOf(section));
		let heading = section.getElementsByTagNameNS(HTML_NS, "h2")[0];
		if (heading) heading.setAttribute("tabindex", "-1");
		reveal(section, heading);
		return true;
	}

	function paneShown() {
		let parent = nav && nav.root.parentNode;
		return !(parent && typeof parent.closest === "function" && parent.closest("[hidden]"));
	}

	/**
	 * prefs.pendingSection: set by whoever opens the settings window. Zotero loads a pane while its
	 * container is still hidden and resets the scroll position right after showing it, so the
	 * section opens on the next turn after the pane is visible ("showing").
	 */
	function consumePending() {
		if (!nav || !paneShown()) return;
		let id = "";
		try {
			id = String(Zotero.Prefs.get(PENDING_PREF, true) || "");
		}
		catch (e) {}
		if (!id) return;
		try {
			Zotero.Prefs.set(PENDING_PREF, "", true);
		}
		catch (e) {}
		later(() => showSection(id));
	}

	// ----- search -----

	/** Case-, width- (全形／半形) and accent-insensitive text, and where each folded character came from. */
	function fold(text) {
		let out = "";
		let start = [];
		let end = [];
		for (let i = 0; i < text.length;) {
			let ch = String.fromCodePoint(text.codePointAt(i));
			let f = ch.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
			for (let k = 0; k < f.length; k++) {
				start.push(i);
				end.push(i + ch.length);
			}
			out += f;
			i += ch.length;
		}
		return { out, start, end };
	}

	function terms(query) {
		return fold(String(query || "")).out.split(/\s+/).filter(Boolean);
	}

	/** What a section says: its text, the labels XUL keeps in attributes, and its keywords. */
	function searchable(section, skip) {
		let parts = [];
		let walker = document.createTreeWalker(section, 4 /* NodeFilter.SHOW_TEXT */);
		for (let node; (node = walker.nextNode());) {
			let parent = node.parentNode;
			if (!node.nodeValue.trim() || !parent || parent.closest(skip)) continue;
			parts.push({ node, text: node.nodeValue });
		}
		for (let node of section.querySelectorAll("[label], label[value], [data-search-strings-raw]")) {
			if (node.closest(skip)) continue;
			let target = node.localName === "menuitem" ? (node.closest("menulist") || node) : node;
			if (node.localName === "label" && node.hasAttribute("value")) parts.push({ el: target, text: attr(node, "value") });
			if (node.hasAttribute("label") && node.localName !== "label") parts.push({ el: target, text: attr(node, "label") });
			// Zotero's own settings search reads the same keywords (comma-separated, English and Chinese)
			if (node.hasAttribute("data-search-strings-raw")) parts.push({ text: attr(node, "data-search-strings-raw") });
		}
		return parts.map(p => Object.assign(p, { folded: fold(p.text) }));
	}

	function clearHighlights() {
		try {
			if (window.CSS && window.CSS.highlights) window.CSS.highlights.delete(HIGHLIGHT);
		}
		catch (e) {}
		if (!nav) return;
		for (let node of nav.hits) node.classList.remove("zb-hit");
		nav.hits = [];
	}

	/** Matches in text: CSS highlights where Gecko has them, else the element; labels kept in attributes: the element. */
	function paint(ranges, elements) {
		let registry = window.CSS && window.CSS.highlights;
		if (ranges.length && registry && typeof window.Highlight === "function") {
			registry.set(HIGHLIGHT, new window.Highlight(...ranges));
		}
		else {
			for (let r of ranges) elements.add(r.startContainer.parentNode);
		}
		for (let node of elements) {
			if (!node || !node.classList) continue;
			node.classList.add("zb-hit");
			nav.hits.push(node);
		}
	}

	/** A match folded inside <details>: open it for the search, and close it again afterwards. */
	function unfold(node) {
		let details = node && node.closest && node.closest("details");
		if (!details || details.open) return;
		let summary = details.firstElementChild;
		if (summary && summary.localName === "summary" && summary.contains(node)) return;
		details.open = true;
		searchState.opened.add(details);
	}

	function clearL10n(node) {
		node.removeAttribute("data-l10n-id");
		node.removeAttribute("data-l10n-args");
		node.textContent = "";
	}

	/** Filter every tab at once: matching sections show under their tab's name, the rest fold away. */
	function runSearch(query) {
		if (!nav) return;
		let words = terms(query);
		clearHighlights();
		if (!words.length) {
			endSearch({ keepValue: true });
			return;
		}
		if (!searchState) searchState = { opened: new Set() };
		searchState.query = query;
		nav.root.classList.add("zb-searching");
		let shown = [];
		let off = [];
		let ranges = [];
		let elements = new Set();
		for (let section of nav.sections) {
			let isOff = section.hasAttribute("hidden");
			let parts = searchable(section, isOff ? SKIP_OFF : SKIP_VISIBLE);
			let all = parts.map(p => p.folded.out).join("\n");
			let match = words.every(w => all.includes(w));
			section.classList.toggle("zb-search-miss", !match);
			if (!match) continue;
			if (isOff) {
				off.push(section);
				continue;
			}
			shown.push(section);
			for (let p of parts) {
				for (let w of words) {
					for (let at = p.folded.out.indexOf(w); at !== -1; at = p.folded.out.indexOf(w, at + w.length)) {
						if (p.node) {
							let range = document.createRange();
							range.setStart(p.node, p.folded.start[at]);
							range.setEnd(p.node, p.folded.end[at + w.length - 1]);
							ranges.push(range);
							unfold(p.node.parentNode);
						}
						else if (p.el) {
							elements.add(p.el);
							unfold(p.el);
						}
					}
				}
			}
		}
		for (let panel of nav.panels.values()) {
			let any = [...panel.querySelectorAll("[data-zb-section]")].some(s => shown.includes(s));
			panel.classList.toggle("zb-search-miss", !any);
		}
		paint(ranges, elements);

		if (shown.length) {
			setL10n(nav.status, "zotero-bridge-prefs-search-found", `找到 ${shown.length} 個設定區塊。按 Esc 回到分頁。`, { count: shown.length });
		}
		else {
			setL10n(nav.status, "zotero-bridge-prefs-search-none", `沒有符合「${query.trim()}」的設定。換個說法試試，例如英文名稱：Notion、PubMed、API key。`, { query: query.trim() });
		}
		// Sections of switched-off features: named, each a button to its switch
		nav.off.replaceChildren();
		setHidden(nav.off, !off.length);
		if (off.length) {
			nav.off.append(l10nEl("span", {}, "zotero-bridge-prefs-search-off", "關著的功能裡也有："));
			for (let section of off) {
				let button = el("button", { type: "button" }, sectionTitle(section));
				let id = sectionID(section);
				button.addEventListener("click", () => showSection(id));
				nav.off.append(button);
			}
		}
	}

	/** Back to the tabs, as they were before the search. */
	function endSearch({ keepValue = false } = {}) {
		if (!nav) return;
		clearHighlights();
		if (searchState) {
			for (let details of searchState.opened) details.open = false;
		}
		searchState = null;
		nav.root.classList.remove("zb-searching");
		for (let node of [...nav.root.querySelectorAll(".zb-search-miss")]) node.classList.remove("zb-search-miss");
		clearL10n(nav.status);
		nav.off.replaceChildren();
		setHidden(nav.off, true);
		if (!keepValue) nav.search.value = "";
	}

	function onSearchKey(event) {
		if (event.key !== "Escape" || !nav.search.value) return;
		event.preventDefault();
		event.stopPropagation();
		endSearch();
	}

	/**
	 * Zotero's own search at the top of the settings window matches text in every pane, including
	 * ours, but only highlights what is on screen. While it has text, every tab's sections show (and
	 * our search box and tabs step aside); clearing it brings the tabs back.
	 */
	function syncGlobalSearch() {
		if (!nav) return;
		let on = false;
		try {
			on = !!(nav.zSearch && String(nav.zSearch.value || "").trim());
		}
		catch (e) {}
		if (on === globalSearch) return;
		globalSearch = on;
		if (on && searchState) endSearch();
		nav.root.classList.toggle("zb-global-search", on);
	}

	function onShowing() {
		syncGlobalSearch();
		consumePending();
	}

	/** Wire the tablist, the search box and the sections; false for a pane without them. */
	function setupNav() {
		if (nav) return true;
		let root = document.getElementById("zotero-bridge-prefs");
		let tablist = root && root.querySelector("[role=tablist]");
		let search = root && root.querySelector("#zb-search");
		if (!tablist || !search) return false;
		nav = {
			root, search,
			tabs: [...tablist.querySelectorAll("[role=tab]")],
			panels: new Map(),
			empties: new Map(),
			sections: [...root.querySelectorAll("[data-zb-section]")],
			status: root.querySelector("#zb-search-status"),
			off: root.querySelector("#zb-search-off"),
			zSearch: document.getElementById("prefs-search"),
			timers: new Set(),
			hits: [],
			flashed: null,
			flashTimer: null,
			current: null,
		};
		for (let panel of root.querySelectorAll("[role=tabpanel]")) {
			let id = attr(panel, "data-zb-tab");
			nav.panels.set(id, panel);
			// Shown when every section of this tab is switched off
			let box = el("div", { class: "zb-panel-empty", "no-highlight": "true" });
			let go = l10nEl("button", { type: "button" }, "zotero-bridge-prefs-tab-empty-go", "前往「功能」");
			go.addEventListener("click", () => selectTab(FIRST_TAB, { focus: true }));
			box.append(el("p"), go);
			setHidden(box, true);
			let title = panel.querySelector(".zb-panel-title");
			if (title) title.after(box);
			else panel.prepend(box);
			nav.empties.set(id, box);
		}
		for (let tab of nav.tabs) {
			tab.addEventListener("click", () => selectTab(attr(tab, "data-zb-tab"), { focus: true }));
		}
		tablist.addEventListener("keydown", onTabKey);
		search.addEventListener("input", () => runSearch(search.value));
		search.addEventListener("keydown", onSearchKey);
		root.addEventListener("showing", onShowing);
		if (nav.zSearch) {
			nav.zSearch.addEventListener("command", syncGlobalSearch);
			nav.zSearch.addEventListener("input", syncGlobalSearch);
		}
		let last = "";
		try {
			last = String(Zotero.Prefs.get(LAST_TAB_PREF, true) || "");
		}
		catch (e) {}
		selectTab(nav.panels.has(last) ? last : FIRST_TAB, { store: false });
		updatePanels();
		syncGlobalSearch();
		return true;
	}

	/** On unload: Zotero's search field outlives the pane when the plugin is turned off with the window open. */
	function teardownNav() {
		if (!nav) return;
		if (nav.zSearch) {
			nav.zSearch.removeEventListener("command", syncGlobalSearch);
			nav.zSearch.removeEventListener("input", syncGlobalSearch);
		}
		for (let handle of nav.timers) clearTimeout(handle);
		clearHighlights();
		nav = null;
		searchState = null;
		notice = null;
		globalSearch = false;
	}

	window.ZoteroBridgePrefs = {
		init() {
			let hasFeatures = renderFeatures();
			setupLanguage();
			renderRules();
			renderWatches();
			renderSearchSources();
			setupClassify();
			renderColorMeanings();
			updateProviderBoxes();
			setupNotesApp();
			updateNotesApp();
			setupMultiComputer();
			refreshMultiComputer();
			setupCompanion();
			refreshCompanion();
			renderUsage();
			loadSecrets();
			retractionStatus();
			if (!hasFeatures) applyDisclosure();
			// Tabs and search (after the switches, whose names the empty tabs list)
			let hasNav = setupNav();
			if (!observers) {
				let F = featureAPI();
				observers = [
					Zotero.Prefs.registerObserver(PROVIDER_PREF, updateProviderBoxes, true),
					// 筆記資料夾: the Obsidian-only rows and the empty-path hint
					// (and 在兩台電腦用同一個筆記資料夾 for the folder set now)
					...[NOTES_APP_PREF, VAULT_PATH_PREF].map(p => Zotero.Prefs.registerObserver(p, () => {
						updateNotesApp();
						scheduleMultiComputer();
						refreshCompanion();
					}, true)),
					...USAGE_PREFS.map(p => Zotero.Prefs.registerObserver(p, renderUsage, true)),
					...SEARCH_PREFS.map(p => Zotero.Prefs.registerObserver(p, renderSearchSources, true)),
					// The switches and the identity can change elsewhere too (another settings window, the
					// setup wizard): one observer each
					...(hasFeatures && F ? [...F.prefKeys(), F.IDENTITY_PREF].map(k => Zotero.Prefs.registerObserver(ZB_PREF + k, updateFeatures, true)) : []),
					// A section asked for while the pane is already open
					...(hasNav ? [Zotero.Prefs.registerObserver(PENDING_PREF, consumePending, true)] : []),
				];
				// Zotero sends "unload" to the pane's root element, then nukes this script's sandbox: a
				// listener on the window would be dead by the time the window's own unload event fires
				// (leaving the pref observers registered and unsaved keys unsaved)
				let root = document.getElementById("zotero-bridge-prefs") || window;
				root.addEventListener("unload", () => {
					flushSecrets();
					observers.forEach(o => Zotero.Prefs.unregisterObserver(o));
					observers = null;
					teardownNav();
					teardownMultiComputer();
					window.removeEventListener("focus", companionFocus);
				}, { once: true });
			}
			// A section asked for before the pane loaded (opens once the pane is on screen)
			if (hasNav) consumePending();
		},

		/** Resolves false when the user keeps the language ZotMax has now. */
		async setLanguage(id) {
			let L = languageAPI();
			if (!L || id === L.language) return false;
			if (!L.confirmChange(window, id)) {
				setupLanguage();
				return false;
			}
			await flushSecrets();
			await L.change(id);
			return true;
		},

		/** Open a settings section by its data-zb-section ID (a tab by its ID, a switch by feature:<ID>); false when there is none. */
		showSection,

		/** Select a tab: features, sync, organize, search, appraise, ai. */
		selectTab(id) {
			return selectTab(String(id || ""), { focus: false });
		},

		/** Filter all tabs as the search box does ("" goes back to the tabs). */
		search(query) {
			if (!nav) return;
			nav.search.value = String(query || "");
			runSearch(nav.search.value);
		},

		/** [{ id, tab, title, visible }] for every section, in pane order. */
		sections() {
			return nav ? nav.sections.map(s => ({ id: sectionID(s), tab: tabOf(s), title: sectionTitle(s), visible: !s.hasAttribute("hidden") })) : [];
		},

		renderUsage,

		/** 安裝 Obsidian 外掛 */
		refreshCompanion,
		installCompanion,

		/** 在兩台電腦用同一個筆記資料夾 (design 1.1.0 §4.2): each resolves to what the sub-area shows afterwards. */
		refreshMultiComputer,
		claimAutoWriter,
		writeGitignore,
		renameDevice,
		openGitGuide,

		resetUsage() {
			let bridge = Zotero.ZoteroBridge;
			if (!bridge) return;
			if (!Services.prompt.confirm(window, "ZotMax", "要清除所有 AI 用量統計嗎？（批次產生前的費用預估也會一併重新累計）")) return;
			bridge.main.resetUsage();
			renderUsage();
		},

		loadDefaultPrices() {
			let bridge = Zotero.ZoteroBridge;
			let ta = document.getElementById("zb-prices");
			if (!bridge || !ta) return;
			ta.value = JSON.stringify(bridge.usage.DEFAULT_PRICES, null, 2);
			ta.dispatchEvent(new Event("input"));
		},

		addWatch() {
			let bridge = Zotero.ZoteroBridge;
			if (!bridge) return;
			bridge.pubmedWatch.addWatch();
			renderWatches();
		},

		async checkWatchesNow() {
			let bridge = Zotero.ZoteroBridge;
			if (!bridge) return;
			await flushSecrets();
			await bridge.pubmedWatch.runAll();
			renderWatches();
		},

		addRule() {
			let rules = readRules();
			rules.push({ name: "", library: "*", collection: "", notionDatabase: "", obsidianFolder: "" });
			writeRules(rules);
			renderRules();
		},

		/** 「開啟設定精靈」 at the top of 功能: the wizard window (setup.js), over the main window. */
		openSetup() {
			let bridge = Zotero.ZoteroBridge;
			if (!bridge || !bridge.setup) return null;
			return bridge.setup.open(Zotero.getMainWindow());
		},

		/** 「回報問題…」 and 「試用回饋…」 at the foot of 功能 (report.js); the dialog belongs to this window. */
		reportIssue() {
			let bridge = Zotero.ZoteroBridge;
			if (!bridge || !bridge.report) return null;
			return bridge.report.reportIssue(window);
		},

		trialFeedback() {
			let bridge = Zotero.ZoteroBridge;
			if (!bridge || !bridge.report) return null;
			return bridge.report.trialFeedback(window);
		},

		async pickVault() {
			const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
			let fp = new FilePicker();
			fp.init(window, notesApp() === "folder" ? "選擇筆記資料夾" : "選擇 Obsidian vault 資料夾", fp.modeGetFolder);
			if (await fp.show() !== fp.returnOK) return;
			let input = document.getElementById("zb-vault-path");
			input.value = fp.file;
			input.dispatchEvent(new Event("input"));
		},

		loadDefaultPrompt() {
			let bridge = Zotero.ZoteroBridge;
			let ta = document.getElementById("zb-system-prompt");
			if (!bridge || !ta) return;
			ta.value = bridge.llm.DEFAULT_SYSTEM_PROMPT;
			ta.dispatchEvent(new Event("input"));
		},

		loadDefaultReasons() {
			let bridge = Zotero.ZoteroBridge;
			let ta = document.getElementById("zb-screening-reasons");
			if (!bridge || !ta) return;
			ta.value = bridge.screening.DEFAULT_REASONS.join("\n");
			ta.dispatchEvent(new Event("input"));
		},

		loadDefaultSynthesisPrompt() {
			let bridge = Zotero.ZoteroBridge;
			let ta = document.getElementById("zb-synthesis-prompt");
			if (!bridge || !ta) return;
			ta.value = bridge.synthesis.DEFAULT_SYNTHESIS_PROMPT;
			ta.dispatchEvent(new Event("input"));
		},

		resetColorMeanings() {
			Zotero.Prefs.set(COLOR_PREF, "", true);
			renderColorMeanings();
		},

		async pickMarkitdown() {
			const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
			let fp = new FilePicker();
			fp.init(window, "選擇 markitdown 執行檔", fp.modeOpen);
			if (await fp.show() !== fp.returnOK) return;
			let input = document.getElementById("zb-markitdown-path");
			input.value = fp.file;
			input.dispatchEvent(new Event("input"));
		},

		/** 「安裝看板樣式到 Obsidian」: write the CSS snippet into the vault and turn it on (obsidian-style.js). */
		async installObsidianStyle() {
			let status = document.getElementById("zb-style-status");
			let vault = String(Zotero.Prefs.get(ZB_PREF + "obsidian.vaultPath", true) || "").trim();
			if (!vault) {
				status.textContent = "請先在上面填 Vault 資料夾路徑。";
				return;
			}
			try {
				let S = Zotero.ZoteroBridge.obsidianStyle;
				// The button is an explicit choice: it also replaces a copy the user edited
				let r = await S.install(vault, { enable: true, force: true });
				if (r.status !== "noConfig") Zotero.Prefs.set(ZB_PREF + "obsidian.styleInstalled", true, true);
				status.textContent = S.describe(r);
			}
			catch (e) {
				Zotero.logError(e);
				status.textContent = `安裝失敗：${e.message || e}`;
			}
		},

		/** 「載入模型清單」: OpenRouter's public model list (no key needed) into the model field's suggestions. */
		async loadOpenRouterModels() {
			let status = document.getElementById("zb-openrouter-status");
			let list = document.getElementById("zb-openrouter-models");
			status.textContent = "載入中…";
			try {
				let res = await fetch("https://openrouter.ai/api/v1/models");
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				let models = Zotero.ZoteroBridge.llm.parseOpenRouterModels(await res.json());
				list.replaceChildren(...models.map((m) => {
					let o = document.createElementNS(HTML_NS, "option");
					o.setAttribute("value", m.id);
					o.setAttribute("label", m.label);
					return o;
				}));
				let free = models.filter(m => m.free).length;
				status.textContent = `已載入 ${models.length} 個模型（免費 ${free} 個）：在模型欄位輸入名稱就會出現建議，例如 claude、gemini、free。`;
			}
			catch (e) {
				Zotero.logError(e);
				status.textContent = `載入失敗：${e.message || e}。可以直接在模型欄位輸入 openrouter.ai/models 上的模型名稱。`;
			}
		},

		/** 「整理 vault 資料夾…」: the flat vault moved to the organized layout (vault-layout.js; it asks first). */
		async reorganizeVault() {
			let status = document.getElementById("zb-vault-status");
			status.textContent = "整理中…";
			try {
				let result = await Zotero.ZoteroBridge.vaultLayout.run();
				let menu = document.getElementById("zb-vault-structure");
				if (menu) menu.value = Zotero.Prefs.get(ZB_PREF + "obsidian.structure", true) || "organized";
				status.textContent = !result ? "沒有搬動任何檔案。"
					: result.moved ? `已搬動 ${result.moved} 個檔案，更新 ${result.links} 個連結${result.log ? `；紀錄：${result.log}` : ""}。`
						: "資料夾已經是新的結構。";
			}
			catch (e) {
				Zotero.logError(e);
				status.textContent = `整理失敗：${e.message || e}`;
			}
		},

				/** 「安裝 Word 中文 APA 樣式」: the CSL styles into Zotero (word-style.js). */
		async installWordStyle() {
			let status = document.getElementById("zb-word-style-status");
			status.textContent = "安裝中…";
			try {
				let W = Zotero.ZoteroBridge.wordStyle;
				let results = await W.install({ force: true });
				status.textContent = W.describe(results, Zotero.Prefs.get(ZB_PREF + "apaZh.style", true) || "thesis");
			}
			catch (e) {
				Zotero.logError(e);
				status.textContent = `安裝失敗：${e.message || e}`;
			}
		},

		/** PICO 表: where it goes without an Obsidian vault. */
		async pickPicoFolder() {
			const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
			let fp = new FilePicker();
			fp.init(window, "PICO 表放在哪個資料夾", fp.modeGetFolder);
			if (await fp.show() !== fp.returnOK) return;
			let input = document.getElementById("zb-pico-folder");
			input.value = fp.file;
			input.dispatchEvent(new Event("input"));
		},

		/** 「把 Notion 欄位改成中文」: main.js lists the renames and asks before changing anything. */
		async renameNotionColumns() {
			let status = document.getElementById("zb-notion-status");
			status.textContent = "讀取 Notion 欄位中…";
			try {
				await flushSecrets();
				let lines = await Zotero.ZoteroBridge.main.renameNotionColumns(window);
				status.textContent = lines.join("\n");
			}
			catch (e) {
				status.textContent = `❌ ${e.message || e}`;
			}
		},

		/**
		 * 「建立新的資料庫…」: main.js lists the pages the integration sees and creates the database only
		 * under the page the user picks, then stores its link and tests the connection.
		 */
		async createNotionDatabase() {
			let status = document.getElementById("zb-notion-status");
			let button = document.getElementById("zb-notion-create");
			if (button && button.disabled) return;
			if (button) button.disabled = true;
			status.textContent = "讀取 integration 看得到的頁面…";
			try {
				await flushSecrets();
				let lines = await Zotero.ZoteroBridge.main.createNotionDatabaseFromSettings(window);
				status.textContent = lines.join("\n");
				// The field shows the stored link (the pref binding may not refresh a field on its own)
				let input = document.getElementById("zb-notion-database");
				let stored = Zotero.Prefs.get("extensions.zotero-bridge.notion.database", true);
				if (input && stored && input.value !== stored) input.value = stored;
			}
			catch (e) {
				status.textContent = `❌ ${e.message || e}`;
			}
			finally {
				if (button) button.disabled = false;
			}
		},

		async testNotion() {
			let status = document.getElementById("zb-notion-status");
			status.textContent = "測試中…";
			try {
				await flushSecrets();
				let lines = await Zotero.ZoteroBridge.main.testNotion();
				status.textContent = lines.join("\n");
			}
			catch (e) {
				status.textContent = `❌ ${e.message || e}`;
			}
		},
	};
})();
