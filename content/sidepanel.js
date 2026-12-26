/*
 * ZotMax — the ZotMax panel: one section of Zotero's item pane, with its own icon in the side
 * navigation, shown next to the selected item in the library and next to the PDF in the reader's side
 * pane (Zotero's ItemPaneManager sections appear in both). For an attachment or a note it shows the
 * parent item.
 *
 * Five folding parts, in this order (DESIGN.md › ZotMax panel):
 *   重點       the literature note's 「重點」 as data (core.keyPoints): the one-sentence take-away, the
 *              facts line (design · N · evidence level · appraisal verdict) and 2–3 key findings, then
 *              the links to the synced notes; the whole AI note folded underneath. Without an AI note:
 *              what it is and how to make one (or where to turn it on).
 *   我的劃線   the user's highlights grouped by colour meaning (core.annotationGroups), the first three of
 *              each; a click opens the PDF at that annotation. With 證據摘記與下一步 on, 「存證據」 at the end of
 *              each row opens a small form under it that saves the highlight as an evidence note
 *              (evidence-notes.js); a row already saved says 「✓ 已存」.
 *   狀態       reading status, screening and 文獻評讀表 (their modules' rows), the 自動分類 sub-collections
 *              the item is in, and when it was last synced; for a Chinese item whose data needs a look
 *              (中文文獻補強), one line with a button that opens its review window.
 *   動作       the item commands of the command catalog (commands.js), run with [this item] as the
 *              selection; switched-off commands hide, as in the toolbar and the right-click menus.
 *   延伸搜尋   the search links row (search-links.js).
 * After 重點, 統計解釋 (stats-explainer.js, switch 讀懂統計) appears once the item has an explanation of
 * a PDF selection, or one is running.
 * 重點 and 動作 start open; what the user opens or closes is remembered (pref pane.open). Parts whose
 * features are switched off disappear.
 *
 * Live: the panel renders again when the item, its notes, annotations, tags or collections change
 * (one Notifier observer), when a feature switch or a setting it shows changes (pref observers), and
 * after a ZotMax command or sync finishes (main.run). A refresh waits while the user is typing in a
 * field of the panel (the 文獻評讀表, an evidence note); what is typed in an evidence note is kept until it
 * is saved or cancelled, whatever draws the panel again. Its stylesheet (sidepanel.css) is added to every main window,
 * where the reader's side pane lives too. shutdown() unregisters the section, the observers and the
 * stylesheets.
 */
(function (root) {
	const PANE_ID = "zotero-bridge-ai-note";
	const STYLE_ID = "zotero-bridge-sidepanel-css";
	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const PREF = "extensions.zotero-bridge.";
	// Which parts are open: JSON { keyPoints: true, highlights: false, … }; missing = the default below
	const OPEN_PREF = PREF + "pane.open";
	const SUBSECTIONS = [
		{ id: "keyPoints", open: true },
		{ id: "stats", open: true },
		{ id: "highlights", open: false },
		{ id: "status", open: false },
		{ id: "actions", open: true },
		{ id: "search", open: false },
	];
	// The item commands offered under 動作, in catalog order; 快速指令… comes last
	const ACTIONS = ["sync", "sync-no-ai", "regenerate", "classify", "search-item", "chase-items", "appraisal-coach"];
	const SHOWN_PER_MEANING = 3;
	const QUOTE_LENGTH = 120;
	const REFRESH_DELAY_MS = 250;
	// How often reveal() looks for the section, 100 ms apart
	const REVEAL_TRIES = 80;
	// Settings the panel shows (besides the feature switches): a change renders it again
	const WATCHED_PREFS = ["annotations.colorMeanings", "classify.parentName", "searchLinks.paneLinks", "status.tagPrefix",
		"obsidian.vaultPath", "obsidian.vaultName", "obsidian.folder", "obsidian.filenameFormat", "notes.app", "routing.rules", "advisor.quoteFlags",
		"llm.provider"];

	// zh-TW text of the panel's Fluent messages (identical to locale/zh-TW; tests check). Shown as is
	// until Fluent translates the element (and in tests, where there is no Fluent)
	const STRINGS = {
		keyPoints: ["zotero-bridge-pane-key-points", "重點"],
		highlights: ["zotero-bridge-pane-highlights", "我的劃線"],
		status: ["zotero-bridge-pane-status", "狀態"],
		actions: ["zotero-bridge-pane-actions", "動作"],
		search: ["zotero-bridge-pane-search", "延伸搜尋"],
		stats: ["zotero-bridge-pane-stats", "統計解釋"],
		findings: ["zotero-bridge-pane-findings", "主要發現"],
		fullNote: ["zotero-bridge-pane-full-note", "完整 AI 筆記"],
		fullNoteMeta: ["zotero-bridge-pane-full-note-meta", "完整 AI 筆記（{ $name }）"],
		noNote: ["zotero-bridge-pane-no-note", "這篇還沒有 AI 文獻筆記。"],
		noNoteHint: ["zotero-bridge-pane-no-note-hint", "產生時會把這篇的內容送到你設定的 AI 服務。免費模型不用錢，其他依用量計費。"],
		// No key yet: the panel says what works without one, and offers 「同步」 only (aiConnected)
		noAI: ["zotero-bridge-pane-no-ai", "還沒接上 AI，不接也能用。劃線以後按「同步」，劃線就會進筆記。"],
		connectAI: ["zotero-bridge-pane-connect-ai", "接上 AI…"],
		// A PDF without a reference (loosePDF)
		loose: ["zotero-bridge-pane-loose", "這個 PDF 還沒有書目。ZotMax 可以查書目，做成一份筆記。"],
		looseMake: ["zotero-bridge-pane-loose-make", "做成筆記"],
		looseBusy: ["zotero-bridge-pane-loose-busy", "查書目、寫筆記中（最多 30 秒）…"],
		generate: ["zotero-bridge-pane-generate", "產生 AI 筆記"],
		aiOff: ["zotero-bridge-pane-ai-off", "AI 文獻筆記目前關閉，同步時只整理書目、劃線和你的筆記。要打開：設定 → 功能。"],
		openFeatures: ["zotero-bridge-pane-open-features", "打開設定"],
		linkObsidian: ["zotero-bridge-pane-link-obsidian", "在 Obsidian 開啟筆記"],
		linkFullText: ["zotero-bridge-pane-link-fulltext", "開啟全文筆記"],
		// A plain notes folder (design 1.0.0 §2.2): the Markdown file itself, in the system's Markdown app
		linkFile: ["zotero-bridge-pane-link-file", "開啟筆記檔"],
		linkNotion: ["zotero-bridge-pane-link-notion", "在 Notion 開啟"],
		noHighlights: ["zotero-bridge-pane-no-highlights", "還沒有劃線。在 PDF 上劃線，這裡會依顏色的意義分組。"],
		colors: ["zotero-bridge-pane-colors", "顏色的意義"],
		openPDF: ["zotero-bridge-pane-open-pdf", "開啟 PDF"],
		count: ["zotero-bridge-pane-count", "{ $count } 則"],
		showAll: ["zotero-bridge-pane-show-all", "全部顯示（{ $count } 則）"],
		showFewer: ["zotero-bridge-pane-show-fewer", "只顯示前幾則"],
		annImage: ["zotero-bridge-pane-ann-image", "圖片註記"],
		annInk: ["zotero-bridge-pane-ann-ink", "手繪註記"],
		annNote: ["zotero-bridge-pane-ann-note", "便利貼"],
		annHighlight: ["zotero-bridge-pane-ann-highlight", "劃線"],
		classified: ["zotero-bridge-pane-classified", "自動分類"],
		lastSynced: ["zotero-bridge-pane-last-synced", "上次同步：{ $name }"],
		notSynced: ["zotero-bridge-pane-not-synced", "還沒有同步到 Obsidian。"],
		notSyncedFolder: ["zotero-bridge-pane-not-synced-folder", "還沒有同步到筆記資料夾。"],
		summaryNone: ["zotero-bridge-pane-summary-none", "尚未產生"],
		summaryOff: ["zotero-bridge-pane-summary-off", "AI 筆記已關閉"],
		"cmd-sync": ["zotero-bridge-pane-cmd-sync", "同步"],
		"cmd-sync-no-ai": ["zotero-bridge-pane-cmd-sync-no-ai", "同步，不呼叫 AI"],
		"cmd-regenerate": ["zotero-bridge-pane-cmd-regenerate", "重新產生 AI 筆記"],
		"cmd-classify": ["zotero-bridge-pane-cmd-classify", "自動分類…"],
		"cmd-search-item": ["zotero-bridge-pane-cmd-search-item", "搜尋資料庫…"],
		"cmd-chase-items": ["zotero-bridge-pane-cmd-chase-items", "引文追蹤"],
		"cmd-appraisal-coach": ["zotero-bridge-pane-cmd-appraisal-coach", "對照 AI"],
		// A command that can't run on this item yet (blocked()): disabled, the reason as its tooltip
		"cmd-appraisal-coach-blocked": ["zotero-bridge-pane-cmd-appraisal-coach-blocked", "對照 AI"],
		"cmd-palette": ["zotero-bridge-pane-cmd-palette", "快速指令…"],
		// 中文文獻補強 (zh-meta.js), in 狀態
		zhMeta: ["zotero-bridge-pane-zh-meta", "中文資料：{ $count } 個地方要檢查"],
		zhMetaReview: ["zotero-bridge-pane-zh-meta-review", "檢查並修正…"],
		// 證據摘記 (evidence-notes.js), in 我的劃線. The third text is the .aria-label of the message
		evidenceSave: ["zotero-bridge-pane-evidence-save", "存證據", "存成證據摘記：{ $text }"],
		evidenceSaved: ["zotero-bridge-pane-evidence-saved", "✓ 已存", "已存成證據摘記，可以修改：{ $text }"],
		evidenceQuestion: ["zotero-bridge-pane-evidence-question", "這段能支持什麼？有什麼限制？"],
		evidenceProject: ["zotero-bridge-pane-evidence-project", "存到哪個研究專案"],
		evidenceStore: ["zotero-bridge-pane-evidence-store", "儲存"],
		evidenceCancel: ["zotero-bridge-pane-evidence-cancel", "取消"],
		evidenceOpen: ["zotero-bridge-pane-evidence-open", "打開筆記"],
	};

	let pluginID = null;
	let rootURI = "";
	let chromeRegistered = false;
	let paneKey = null;
	// Section bodies Zotero created (onInit): body → { refresh, itemID }
	let bodies = new Map();
	// Every rendered body → its last render props and render count (stale async results are dropped)
	let lastProps = new WeakMap();
	let renders = new WeakMap();
	// Groups opened with 「全部顯示」: "itemID:colour"
	let expanded = new Set();
	// 證據摘記 being written: "library/ANNKEY" → { text, project, record?, busy, error }. An open form is an entry here
	let drafts = new Map();
	// The evidence notes there are, "library/ANNKEY" → record, as last read (see readSaved)
	let saved = new Map();
	// Counts the notes saved here: a reading that began before one doesn't know it
	let savedCount = 0;
	// The row of an annotation (<li>) → { ctx, att, ann }
	let rows = new WeakMap();
	let formCount = 0;
	let notifierID = null;
	let prefObservers = [];
	let refreshTimer = null;
	let pending = { all: false, ids: new Set() };
	// Whether an AI service is set up, as last checked (checkAI). True until known: with a key, nothing flickers
	let aiConnected = true;
	// Windows holding the stylesheet
	let windows = new Set();
	// Reader tabs that were opened and not shown yet → the ID of their file
	let newReaders = new Map();
	// PDFs without a reference whose note is being made
	let making = new Set();

	function ZB() {
		return root.ZB;
	}

	// False after shutdown(): Zotero can still call an old section's hooks (or a timer can fire)
	// while the plugin is being disabled, when root.ZB is already gone
	let live = false;
	function alive() {
		return live && !!root.ZB;
	}

	function C() {
		return root.ZB.commands;
	}

	function log(e) {
		Zotero.logError(e);
	}

	// False once the plugin is gone, so a late promise or event never reaches a missing ZB
	function featureOn(id) {
		return alive() && ZB().features.isEnabled(id);
	}

	/** An event listener that does nothing after shutdown and logs instead of throwing. */
	function listen(el, type, fn) {
		el.addEventListener(type, (ev) => {
			if (!alive()) return;
			try {
				fn(ev);
			}
			catch (e) {
				log(e);
			}
		});
	}

	function fill(text, args) {
		return String(text).replace(/\{ \$(\w+) \}/g, (m, k) => (args && args[k] !== undefined ? String(args[k]) : m));
	}

	// ---------- DOM ----------

	function h(doc, tag, attrs = {}, ...children) {
		let el = doc.createElementNS(HTML_NS, tag);
		for (let [k, v] of Object.entries(attrs)) {
			if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? "" : String(v));
		}
		for (let c of children) {
			if (c !== null && c !== undefined) el.append(c);
		}
		return el;
	}

	/** An element showing one of STRINGS: its zh-TW text now, Fluent's translation once attached. */
	function t(doc, tag, name, args, attrs = {}) {
		let [id, text, label] = STRINGS[name];
		let el = h(doc, tag, attrs, fill(text, args));
		if (label) el.setAttribute("aria-label", fill(label, args));
		ZB().languages.mark(el, id, args);
		return el;
	}

	function xul(doc, tag) {
		return doc.createXULElement ? doc.createXULElement(tag) : doc.createElement(tag);
	}

	// ---------- the item ----------

	/** The literature item the panel is about: the item itself, or the parent of an attachment or note. */
	function targetItem(item) {
		let it = item;
		try {
			while (it && !it.isRegularItem() && it.parentItem) it = it.parentItem;
			return it && it.isRegularItem() ? it : null;
		}
		catch (e) {
			return null;
		}
	}

	/** A PDF that has no reference yet and can get one, else null. */
	function loosePDF(item) {
		let paper = item && ZB().firstPaper.paperOf(item);
		return paper && !paper.isRegularItem() ? paper : null;
	}

	/** The selection a command gets from the panel: this item, as from its right-click menu. */
	function selectionFor(item) {
		return C().fromContext("item", { items: [item], collectionTreeRows: [] });
	}

	function readAI(data) {
		if (!data.aiNote) return null;
		try {
			return ZB().main.readAINote(data.aiNote.html);
		}
		catch (e) {
			log(e);
			return null;
		}
	}

	function appraisalValues(data, ai) {
		try {
			let info = ZB().appraisalForm.syncInfo(data, ai);
			return info ? info.values : null;
		}
		catch (e) {
			log(e);
			return null;
		}
	}

	function localTime(iso) {
		// A date only (last_synced since 1.1.0): shown as is; new Date() would read it as UTC midnight and shift the day
		if (/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return String(iso);
		let d = new Date(iso);
		if (!iso || isNaN(d.getTime())) return String(iso || "");
		let p = n => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
	}

	/** Is there an AI service to use: a key for the chosen one, or 網頁版 AI? The panels are drawn again when it changes. */
	async function checkAI() {
		let connected = true;
		try {
			let secret = ZB().llm.providerInfo(ZB().llm.normalizeProvider(Zotero.Prefs.get(PREF + "llm.provider", true))).secret;
			connected = manualAI() || !secret || !!(await ZB().secrets.get(secret));
		}
		catch (e) {
			// A key that can't be read now is still the user's key; the command that needs it says what is wrong
		}
		if (!alive() || connected === aiConnected) return;
		aiConnected = connected;
		refreshAll();
	}

	// ---------- open and closed parts ----------

	function readOpen() {
		try {
			let v = JSON.parse(Zotero.Prefs.get(OPEN_PREF, true) || "{}");
			return v && typeof v === "object" && !Array.isArray(v) ? v : {};
		}
		catch (e) {
			return {};
		}
	}

	function isOpen(id) {
		let v = readOpen()[id];
		if (typeof v === "boolean") return v;
		let s = SUBSECTIONS.find(x => x.id === id);
		return !!(s && s.open);
	}

	function setOpen(id, open) {
		if (isOpen(id) === open) return;
		let all = readOpen();
		all[id] = open;
		Zotero.Prefs.set(OPEN_PREF, JSON.stringify(all), true);
	}

	/** One folding part: a native <details> whose summary names it, with a short peek while closed. */
	function part(doc, id, peek) {
		let details = h(doc, "details", { class: "zb-sp-sub", "data-zb-sub": id, open: isOpen(id) });
		let row = h(doc, "span", { class: "zb-sp-row" }, t(doc, "span", id, null, { class: "zb-sp-title" }));
		if (peek) row.append(typeof peek === "string" ? h(doc, "span", { class: "zb-sp-peek" }, peek) : peek);
		details.append(h(doc, "summary", { class: "zb-sp-summary" }, row));
		let body = h(doc, "div", { class: "zb-sp-body" });
		details.append(body);
		listen(details, "toggle", () => setOpen(id, details.open));
		return { details, body };
	}

	// ---------- render ----------

	/**
	 * ItemPaneManager's onRender: the panel for `item` (or its parent) into `body`. Synchronous; the
	 * links and the last sync time are filled in when the note has been read (main.noteLinks).
	 */
	function render(props) {
		let { doc, body, item } = props;
		let setSummary = typeof props.setSectionSummary === "function" ? props.setSectionSummary : () => {};
		let target = targetItem(item);
		lastProps.set(body, props);
		// Zotero draws the section again on its own as well: not under the hands of someone writing an evidence note
		if (writingEvidence(body, target)) {
			refreshBody(body);
			return;
		}
		let count = (renders.get(body) || 0) + 1;
		renders.set(body, count);
		let focused = evidenceFocus(body);
		let entry = bodies.get(body);
		if (entry) entry.itemID = target ? target.id : null;
		body.replaceChildren();
		if (!target) {
			setSummary("");
			let pdf = loosePDF(item);
			if (pdf) renderLoose(doc, body, pdf);
			return;
		}
		checkAI();
		let data = ZB().adapter.paneData(target);
		let ai = readAI(data);
		let kp = ZB().core.keyPoints(data, {
			aiMarkdown: ai && ai.md,
			study: ai && ai.data,
			appraisal: appraisalValues(data, ai),
			colorMeanings: Zotero.Prefs.get(PREF + "annotations.colorMeanings", true) || "",
		});
		let ctx = { doc, body, item: target, data, ai, kp, count, setSummary };
		let panel = h(doc, "div", { class: "zb-sp", "data-zb-pane": "panel" });
		body.append(panel);
		let links = renderKeyPoints(ctx, panel);
		renderStats(ctx, panel);
		renderHighlights(ctx, panel);
		let synced = renderStatus(ctx, panel);
		renderActions(ctx, panel);
		renderSearch(ctx, panel);
		fillLinks(ctx, links, synced);
		if (focused) focusEvidence(body, focused);
	}

	/** A PDF without a reference: one button makes the reference and the note (first-paper.js), as the start window does. */
	function renderLoose(doc, body, pdf) {
		let make = t(doc, "button", "looseMake", null, { type: "button", "data-zb-action": "make-note" });
		let text = h(doc, "div", { role: "status" });
		// The panel can be drawn again in the half minute this takes
		let show = () => {
			make.disabled = making.has(pdf.id);
			text.replaceChildren(t(doc, "p", make.disabled ? "looseBusy" : "loose", null, { class: "zb-sp-lead" }));
		};
		show();
		listen(make, "click", async () => {
			let win = doc.defaultView;
			let tab = win.Zotero_Tabs && win.Zotero_Tabs.selectedID;
			// Where notes go is still open: the start window shows the place before anything is written
			if (making.has(pdf.id)) return null;
			making.add(pdf.id);
			if (!(await ZB().firstPaper.place()).stored) {
				making.delete(pdf.id);
				return ZB().setup.open(win, { screen: "start", item: pdf });
			}
			show();
			let said;
			try {
				let { item, remark } = await ZB().firstPaper.make(win, { item: pdf });
				said = remark || `筆記做好了：${item.getDisplayTitle()}`;
			}
			catch (e) {
				log(e);
				said = `筆記沒有寫成：${e.message || e}`;
			}
			making.delete(pdf.id);
			if (!alive()) return null;
			ZB().main.notify("ZotMax", said);
			await refreshAll();
			// Zotero shows the new item from its top
			return tab && tab === win.Zotero_Tabs.selectedID ? reveal(win) : null;
		});
		body.append(h(doc, "div", { class: "zb-sp", "data-zb-pane": "loose" }, text, h(doc, "div", { class: "zb-sp-actions" }, make)));
	}

	function summaryText(ctx, name) {
		let [id, text] = STRINGS[name];
		ctx.setSummary(text);
		let l10n = ZB().languages.fluent(ctx.doc);
		if (!l10n || !l10n.formatValue) return;
		Promise.resolve(l10n.formatValue(id)).then((value) => {
			if (value && renders.get(ctx.body) === ctx.count) ctx.setSummary(value);
		}).catch(() => {});
	}

	// 重點
	function renderKeyPoints(ctx, panel) {
		let { doc, ai, kp } = ctx;
		let plain = s => ZB().markdown.plainText(s);
		let sentence = kp.sentence ? plain(kp.sentence) : "";
		let { details, body } = part(doc, "keyPoints", sentence);
		if (ai) {
			let summary = plain(ZB().llm.extractSummary(ai.md));
			ctx.setSummary(summary.slice(0, 80));
			if (sentence) body.append(h(doc, "p", { class: "zb-sp-lead" }, sentence));
		}
		else if (featureOn("aiNotes")) {
			if (aiConnected) summaryText(ctx, "summaryNone");
			else ctx.setSummary("");
		}
		else {
			summaryText(ctx, "summaryOff");
		}
		if (kp.facts) body.append(h(doc, "p", { class: "zb-sp-facts" }, kp.facts));
		if (kp.findings.length) {
			body.append(h(doc, "div", { class: "zb-sp-findings" },
				t(doc, "p", "findings", null, { class: "zb-sp-label" }),
				h(doc, "ul", { class: "zb-sp-list" }, ...kp.findings.map(f => h(doc, "li", {}, plain(f))))));
		}
		// 指導教授會議 (advisor.js): the AI note's ⚠️ sentences, each with 「想問老師」
		if (ai && featureOn("advisorMeeting") && ZB().advisor) {
			try {
				let block = ZB().advisor.quoteFlagsBlock(doc, ctx.item, ai.md);
				if (block) body.append(block);
			}
			catch (e) {
				log(e);
			}
		}
		if (ai) {
			let note = fullNote(ctx);
			if (note) body.append(note);
		}
		else if (featureOn("aiNotes") && !aiConnected) {
			let connect = t(doc, "button", "connectAI", null, { type: "button", "data-zb-action": "connect-ai" });
			listen(connect, "click", () => ZB().setup.needAI(doc.defaultView, { purpose: "note", item: ctx.item }));
			// 「同步」 is what the line speaks of: it is here while this part is open, else under 動作 (renderActions)
			let sync = C().get("sync");
			ctx.syncIn = details;
			body.append(t(doc, "p", "noAI", null, { class: "zb-sp-lead" }),
				h(doc, "div", { class: "zb-sp-actions" }, C().isVisible(sync) ? commandButton(ctx, sync, "cmd-sync") : null, connect));
		}
		else if (featureOn("aiNotes")) {
			body.append(t(doc, "p", "noNote", null, { class: "zb-sp-lead" }));
			// 網頁版 AI: nothing is sent and nothing is charged
			if (!manualAI()) body.append(t(doc, "p", "noNoteHint", null, { class: "zb-sp-hint" }));
			// 「同步」 from the catalog: it generates the note when there is none; 網頁版 AI: the copy-and-paste window
			let cmd = C().get(manualAI() ? "manual-ai" : "sync");
			if (C().isVisible(cmd)) {
				body.append(h(doc, "div", { class: "zb-sp-actions" }, commandButton(ctx, cmd, "generate")));
			}
		}
		else {
			let open = t(doc, "button", "openFeatures", null, { class: "zb-sp-link", type: "button", "data-zb-action": "open-features" });
			listen(open, "click", () => C().openSettings("ai"));
			body.append(h(doc, "p", { class: "zb-sp-hint" }, t(doc, "span", "aiOff"), " ", open));
		}
		// Filled when the literature note has been read
		let links = h(doc, "p", { class: "zb-sp-links", hidden: true, "data-zb-links": "" });
		body.append(links);
		panel.append(details);
		return links;
	}

	// 統計解釋 (stats-explainer.js): only while 讀懂統計 is on and there is something to show
	function renderStats(ctx, panel) {
		let S = ZB().statsExplainer;
		if (!S || !featureOn("statsExplainer")) return;
		try {
			let view = S.paneView(ctx.item);
			if (!view) return;
			let { details, body } = part(ctx.doc, "stats", view.peek);
			S.renderPane(ctx.doc, body, ctx.item, view);
			panel.append(details);
		}
		catch (e) {
			log(e);
		}
	}

	/** The whole AI note (without its one-sentence summary), folded; its summary names model and date. Null when empty. */
	function fullNote(ctx) {
		let { doc, ai } = ctx;
		let meta = [ai.model, ai.at && String(ai.at).slice(0, 10)].filter(Boolean).join(" · ");
		let details = h(doc, "details", { class: "zb-sp-more", "data-zb-full-note": "" });
		details.append(meta
			? t(doc, "summary", "fullNoteMeta", { name: meta })
			: t(doc, "summary", "fullNote"));
		let note = h(doc, "div", { class: "zb-sp-note" });
		let list = null;
		let blocks = ZB().markdown.mdToOutline(ZB().core.aiNoteBody(ai.md));
		// Nothing beyond the one-sentence summary
		if (!blocks.length) return null;
		for (let block of blocks) {
			if (block.type === "li") {
				if (!list) {
					list = h(doc, "ul", { class: "zb-sp-list" });
					note.append(list);
				}
				list.append(h(doc, "li", { class: block.level ? "zb-sp-li-nested" : null, style: block.level ? `--zb-level: ${block.level}` : null }, block.text));
				continue;
			}
			list = null;
			if (block.type === "h") note.append(h(doc, "p", { class: "zb-sp-note-heading" }, block.text));
			else if (block.type === "quote") note.append(h(doc, "blockquote", { class: "zb-sp-quote" }, block.text));
			else note.append(h(doc, "p", {}, block.text));
		}
		details.append(note);
		return details;
	}

	// 我的劃線
	function renderHighlights(ctx, panel) {
		let { doc, data, kp, item } = ctx;
		let total = kp.groups.reduce((n, g) => n + g.items.length, 0);
		let peekEl = total ? t(doc, "span", "count", { count: total }, { class: "zb-sp-peek" }) : null;
		let { details, body } = part(doc, "highlights", peekEl);
		details.setAttribute("data-zb-count", String(total));
		if (!total) {
			let hint = h(doc, "p", { class: "zb-sp-hint" }, t(doc, "span", "noHighlights"), " ", settingsLink(doc, "colors", "colors"));
			body.append(hint);
			let att = data.attachments[0];
			if (att) {
				let open = t(doc, "button", "openPDF", null, { type: "button", "data-zb-action": "open-pdf" });
				listen(open, "click", () => openAttachment(att.id));
				body.append(h(doc, "div", { class: "zb-sp-actions" }, open));
			}
			panel.append(details);
			return;
		}
		let evidence = featureOn("evidenceNotes");
		for (let g of kp.groups) {
			let key = `${item.id}:${g.color || "other"}`;
			let all = expanded.has(key);
			let group = h(doc, "div", { class: "zb-sp-group", "data-zb-color": g.color || "other" });
			let swatch = h(doc, "span", { class: "zb-sp-swatch", "aria-hidden": "true" });
			if (g.color) swatch.style.setProperty("--zb-swatch", g.color);
			group.append(h(doc, "p", { class: "zb-sp-group-head" },
				swatch, h(doc, "span", { class: "zb-sp-meaning" }, g.meaning),
				t(doc, "span", "count", { count: g.items.length }, { class: "zb-sp-count" })));
			let list = h(doc, "ul", { class: "zb-sp-anns" });
			// A form that is open stays in sight when a new highlight pushes its row out of the first three
			let shown = all ? g.items : g.items.filter(({ ann }, k) => k < SHOWN_PER_MEANING || (evidence && drafts.has(annotationKey(ctx, ann))));
			for (let { att, ann } of shown) {
				list.append(evidence ? evidenceRow(ctx, att, ann) : h(doc, "li", {}, annotationButton(doc, att, ann)));
			}
			group.append(list);
			if (g.items.length > SHOWN_PER_MEANING) {
				let more = all
					? t(doc, "button", "showFewer", null, { class: "zb-sp-link", type: "button", "aria-expanded": "true" })
					: t(doc, "button", "showAll", { count: g.items.length }, { class: "zb-sp-link", type: "button", "aria-expanded": "false" });
				more.setAttribute("data-zb-action", "show-all");
				listen(more, "click", () => {
					if (all) expanded.delete(key);
					else expanded.add(key);
					refreshBody(ctx.body);
				});
				group.append(more);
			}
			body.append(group);
		}
		panel.append(details);
		if (evidence) readSaved(ctx);
	}

	/** One annotation: its words (or what kind it is) and its page; a click opens it in the reader. */
	function annotationButton(doc, att, ann) {
		let core = ZB().core;
		let text = core.oneLine(ann.text);
		let b = h(doc, "button", { class: "zb-sp-ann", type: "button", "data-zb-annotation": ann.key });
		if ((ann.type === "highlight" || ann.type === "underline") && text) {
			b.append(h(doc, "span", { class: "zb-sp-quote-text" }, core.shorten(text, QUOTE_LENGTH)));
		}
		else {
			let kind = ann.type === "image" ? "annImage" : ann.type === "ink" ? "annInk" : ann.type === "note" || ann.type === "text" ? "annNote" : "annHighlight";
			b.append(t(doc, "span", kind, null, { class: "zb-sp-kind" }));
			let comment = core.oneLine(ann.comment);
			if (comment) b.append(" ", h(doc, "span", { class: "zb-sp-quote-text" }, core.shorten(comment, QUOTE_LENGTH)));
		}
		if (ann.pageLabel) b.append(h(doc, "span", { class: "zb-sp-page" }, `p. ${ann.pageLabel}`));
		listen(b, "click", () => openAnnotation(att.id, ann.key));
		return b;
	}

	// ---------- 證據摘記: 「存證據」 on a row of 我的劃線 and the form under it ----------

	function EN() {
		return ZB().evidenceNotes;
	}

	function annotationKey(ctx, ann) {
		return `${ctx.data.libraryPath}/${ann.key}`;
	}

	/** A highlight with 「存證據」 on the line of its page number, and its form while one is being written. */
	function evidenceRow(ctx, att, ann) {
		let { doc } = ctx;
		let key = annotationKey(ctx, ann);
		let li = h(doc, "li", { class: "zb-sp-ann-row", "data-zb-evidence": key });
		rows.set(li, { ctx, att, ann });
		let core = ZB().core;
		let words = core.oneLine(ann.text) || core.oneLine(ann.comment) || STRINGS[ann.type === "image" ? "annImage" : ann.type === "ink" ? "annInk" : "annNote"][1];
		let draft = drafts.get(key);
		let button = t(doc, "button", saved.has(key) ? "evidenceSaved" : "evidenceSave", { text: core.shorten(words, ZB().languages.wide(20)) }, {
			class: "zb-sp-save", type: "button", "aria-expanded": draft ? "true" : "false", "data-zb-focus": `evidence:${key}`,
		});
		listen(button, "click", () => {
			if (!drafts.has(key)) {
				drafts.set(key, newDraft(ctx, key, ann));
				// The note may have been edited in Obsidian since the panel was drawn
				readSaved(ctx);
			}
			drawRow(key, ctx.body);
			focusEvidence(ctx.body, { key: `evidence-text:${key}`, end: true });
		});
		li.append(annotationButton(doc, att, ann), button);
		if (draft) li.append(evidenceForm(ctx, key, draft));
		return li;
	}

	/** What the form starts with: the saved sentence, else the comment the student wrote on the highlight. */
	function newDraft(ctx, key, ann) {
		let record = saved.get(key) || null;
		let text = record ? record.text : String(ann.comment || "").trim();
		return { text, start: text, project: record ? record.project : EN().preferredProject(EN().projectsFor(ctx.item)), record, busy: false, error: "" };
	}

	/** The projects the form offers; draft.project is one of them ("" when there is none). */
	function formProjects(ctx, draft) {
		let projects = EN().projectsFor(ctx.item);
		// A note filed elsewhere (in Obsidian, or before the paper moved) keeps its project unless the student changes it
		if (draft.record && !projects.some(p => p.key === draft.record.project)) {
			let c = ZB().project.collectionForKey(draft.record.project);
			projects.push({ key: draft.record.project, name: c ? ZB().adapter.collectionPath(c) : draft.record.name || draft.record.project });
		}
		if (!projects.some(p => p.key === draft.project)) draft.project = EN().preferredProject(projects);
		return projects;
	}

	function evidenceForm(ctx, key, draft) {
		let { doc } = ctx;
		let id = `zb-sp-evidence-${++formCount}`;
		let projects = formProjects(ctx, draft);
		let form = h(doc, "div", { class: "zb-sp-evidence", role: "group", "aria-labelledby": `${id}-label` });
		let input = h(doc, "textarea", { id, class: "zb-sp-evidence-text", rows: "3", "data-zb-focus": `evidence-text:${key}`, "aria-describedby": `${id}-error` });
		input.value = draft.text;
		listen(input, "input", () => {
			draft.text = input.value;
		});
		form.append(t(doc, "label", "evidenceQuestion", null, { id: `${id}-label`, for: id }), input);
		if (projects.length > 1) {
			let select = h(doc, "select", { id: `${id}-project`, "data-zb-focus": `evidence-project:${key}` },
				...projects.map(p => h(doc, "option", { value: p.key }, p.name)));
			select.value = draft.project;
			listen(select, "change", () => {
				draft.project = select.value;
			});
			form.append(t(doc, "label", "evidenceProject", null, { for: `${id}-project` }), select);
		}
		// Always there, so that a screen reader says a message that comes into it
		form.append(h(doc, "p", { id: `${id}-error`, class: "zb-sp-evidence-error", role: "alert" }, draft.error || null));
		let store = t(doc, "button", "evidenceStore", null, { type: "button", "data-zb-focus": `evidence-store:${key}` });
		let cancel = t(doc, "button", "evidenceCancel", null, { type: "button", "data-zb-focus": `evidence-cancel:${key}` });
		listen(store, "click", () => storeEvidence(ctx.body, key));
		listen(cancel, "click", () => closeEvidence(ctx.body, key));
		let actions = h(doc, "div", { class: "zb-sp-actions" }, store, cancel);
		if (draft.record && draft.record.rel) {
			let open = t(doc, "button", "evidenceOpen", null, { class: "zb-sp-link", type: "button", "data-zb-focus": `evidence-open:${key}` });
			listen(open, "click", () => EN().openNote(null, draft.record));
			actions.append(open);
		}
		form.append(actions);
		if (draft.busy) {
			form.setAttribute("aria-busy", "true");
			input.readOnly = true;
			store.disabled = true;
			cancel.disabled = true;
		}
		listen(form, "keydown", (ev) => {
			// While an input method is composing, Esc and Enter are its own keys
			if (ev.isComposing || draft.busy) return;
			let send = ev.key === "Enter" && (ev.ctrlKey || ev.metaKey);
			if (ev.key !== "Escape" && !send) return;
			ev.preventDefault();
			ev.stopPropagation();
			if (send) storeEvidence(ctx.body, key);
			else closeEvidence(ctx.body, key);
		});
		return form;
	}

	/** 「儲存」. What can go wrong is said in the form, which stays open with the text. */
	async function storeEvidence(body, key) {
		let draft = drafts.get(key);
		let at = findRows(key, body)[0];
		if (!draft || draft.busy || !at) return;
		let { ctx, att, ann } = rows.get(at);
		// Asked again: the paper may have been put into a collection since the form was drawn
		let project = formProjects(ctx, draft).find(p => p.key === draft.project) || null;
		draft.busy = true;
		draft.error = "";
		drawRow(key, body);
		let record = null;
		try {
			let settings = ZB().main.vaultSettings();
			record = draft.record
				? await EN().update(settings, draft.record, { text: draft.text, project })
				: await EN().save(settings, { data: ctx.data, item: ctx.item, att, ann, text: draft.text, project });
		}
		catch (e) {
			if (!alive()) return;
			if (!(e instanceof EN().Problem)) log(e);
			// The file is gone: the next 「儲存」 makes a new one
			if (e.message === EN().MESSAGES.gone) {
				draft.record = null;
				saved.delete(key);
			}
			// Written elsewhere meanwhile: the message says what is there, the next 「儲存」 replaces that
			if (e.record) {
				if (!draft.record || draft.project === draft.record.project) draft.project = e.record.project;
				draft.record = e.record;
				saved.set(key, e.record);
			}
			draft.error = e instanceof EN().Problem ? e.message : EN().MESSAGES.notWritten(e.message || e);
		}
		if (!alive()) return;
		draft.busy = false;
		// No folder chosen: the form as it was
		if (!record) {
			drawRow(key, body);
			focusEvidence(body, { key: `evidence-text:${key}`, end: true });
			return;
		}
		saved.set(key, record);
		savedCount++;
		closeEvidence(body, key);
	}

	function closeEvidence(body, key) {
		drafts.delete(key);
		drawRow(key, body);
		focusEvidence(body, { key: `evidence:${key}` });
		// A refresh that waited for the form
		let entry = bodies.get(body);
		if (entry && entry.waiting) refreshBody(body);
	}

	/** The rows of an annotation in every panel (the library's and the reader's can show the same paper). */
	function findRows(key, body) {
		return [...new Set([body, ...bodies.keys()])].flatMap((b) => {
			try {
				return [...b.querySelectorAll("[data-zb-evidence]")].filter(li => li.getAttribute("data-zb-evidence") === key && rows.has(li));
			}
			catch (e) {
				return [];
			}
		});
	}

	function drawRow(key, body) {
		for (let li of findRows(key, body)) {
			let { ctx, att, ann } = rows.get(li);
			let focused = evidenceFocus(li);
			li.replaceWith(evidenceRow(ctx, att, ann));
			if (focused) focusEvidence(ctx.body, focused);
		}
	}

	/** Which highlights have a note, read once the panel is drawn: the panel never waits for the disk. */
	async function readSaved(ctx) {
		let current = () => alive() && renders.get(ctx.body) === ctx.count;
		try {
			let now, count;
			do {
				count = savedCount;
				now = await EN().savedAnnotations(ZB().main.vaultSettings());
				if (!alive()) return;
			} while (count !== savedCount);
			let before = saved;
			saved = now;
			if (!current()) return;
			for (let li of ctx.body.querySelectorAll("[data-zb-evidence]")) {
				let key = li.getAttribute("data-zb-evidence");
				let draft = drafts.get(key);
				// Open and nothing typed yet: the sentence as it is in the note now comes in
				if (draft && now.has(key) && !draft.busy && !draft.error && draft.text === draft.start && (!draft.record || draft.record.text !== now.get(key).text)) {
					let fresh = newDraft(ctx, key, rows.get(li).ann);
					if (draft.record && draft.project !== draft.record.project) fresh.project = draft.project;
					drafts.set(key, fresh);
					let at = evidenceFocus(ctx.body);
					drawRow(key, ctx.body);
					// The caret where it is for any sentence just opened: at its end
					if (at && at.key === `evidence-text:${key}`) focusEvidence(ctx.body, { key: at.key, end: true });
				}
				else if (before.has(key) !== now.has(key)) drawRow(key, ctx.body);
			}
		}
		catch (e) {
			log(e);
		}
	}

	/** The control of an evidence form (or its 「存證據」) that has the keyboard focus, with the caret; null for none. */
	function evidenceFocus(el) {
		let a = el.ownerDocument && el.ownerDocument.activeElement;
		let key = a && el.contains(a) && a.getAttribute ? a.getAttribute("data-zb-focus") : null;
		if (!key || !key.startsWith("evidence")) return null;
		return a.localName === "textarea" ? { key, from: a.selectionStart, to: a.selectionEnd, scroll: a.scrollTop } : { key };
	}

	function focusEvidence(body, { key, from, to, scroll, end }) {
		let el = [...body.querySelectorAll("[data-zb-focus]")].find(x => x.getAttribute("data-zb-focus") === key);
		if (!el) return;
		el.focus();
		if (end) from = to = el.value.length;
		if (from === undefined) return;
		el.setSelectionRange(from, to);
		if (scroll) el.scrollTop = scroll;
	}

	/** Someone is in an evidence form of this panel, and it still shows the same paper. */
	function writingEvidence(body, target) {
		let a = body.ownerDocument && body.ownerDocument.activeElement;
		let li = a && body.contains(a) && a.closest && a.closest(".zb-sp-evidence") ? a.closest("[data-zb-evidence]") : null;
		let row = li && rows.get(li);
		return !!row && !!target && row.ctx.item.id === target.id && featureOn("evidenceNotes");
	}

	function openAnnotation(attachmentID, annotationKey) {
		try {
			if (Zotero.Reader && typeof Zotero.Reader.open === "function") {
				return Promise.resolve(Zotero.Reader.open(attachmentID, { annotationID: annotationKey })).catch(log);
			}
		}
		catch (e) {
			log(e);
		}
		return openAttachment(attachmentID);
	}

	function openAttachment(attachmentID) {
		try {
			if (Zotero.Reader && typeof Zotero.Reader.open === "function") return Promise.resolve(Zotero.Reader.open(attachmentID)).catch(log);
			let pane = Zotero.getActiveZoteroPane();
			if (pane && pane.viewAttachment) return Promise.resolve(pane.viewAttachment(attachmentID)).catch(log);
		}
		catch (e) {
			log(e);
		}
		return Promise.resolve(null);
	}

	function settingsLink(doc, name, section) {
		let b = t(doc, "button", name, null, { class: "zb-sp-link", type: "button", "data-zb-settings": section });
		listen(b, "click", () => C().openSettings(section));
		return b;
	}

	// 狀態
	function renderStatus(ctx, panel) {
		let { doc, item } = ctx;
		let words = [];
		let safe = (fn) => {
			try {
				return fn();
			}
			catch (e) {
				log(e);
				return "";
			}
		};
		if (featureOn("status")) words.push(safe(() => ZB().status.paneSummary(item)));
		if (featureOn("screening")) words.push(safe(() => ZB().screening.paneSummary(item)));
		if (featureOn("appraisalForm")) words.push(safe(() => ZB().appraisalForm.paneSummary(item)));
		// 中文文獻補強: only for a Chinese item with something to check, quiet otherwise
		let zhCount = featureOn("zhMeta") ? (safe(() => ZB().zhMeta.paneCount(item)) || 0) : 0;
		if (zhCount) words.push(fill(STRINGS.zhMeta[1], { count: zhCount }));
		let { details, body } = part(doc, "status", words.filter(Boolean).join(" · "));
		// The rows of the modules, each only when its feature is on. A <section>, so the rows stay the
		// first <div>s that hold their own content
		let rows = h(doc, "section", { class: "zb-sp-rows", "data-zb-pane": "tools" });
		if (featureOn("status")) ZB().status.renderPaneRow(doc, rows, item);
		if (featureOn("screening")) ZB().screening.renderPaneRow(doc, rows, item);
		if (featureOn("appraisalForm")) ZB().appraisalForm.renderPaneRow(doc, rows, item);
		if (rows.childNodes.length) body.append(rows);
		if (featureOn("autoClassify")) {
			let chips = safe(() => ZB().classify.itemClassifications(item)) || [];
			if (chips.length) {
				body.append(h(doc, "div", { class: "zb-sp-classified", "data-zb-classified": "" },
					t(doc, "span", "classified", null, { class: "zb-sp-label" }),
					h(doc, "span", { class: "zb-sp-chips" }, ...chips.map(c => h(doc, "span", { class: "zb-sp-chip" }, `${c.folder}：${c.value}`)))));
			}
		}
		if (zhCount) {
			let review = t(doc, "button", "zhMetaReview", null, { type: "button", "data-zb-action": "zh-meta" });
			listen(review, "click", () => {
				review.disabled = true;
				review.setAttribute("aria-busy", "true");
				Promise.resolve(ZB().zhMeta.run([item])).catch(log).then(() => {
					if (!alive()) return;
					review.disabled = false;
					review.removeAttribute("aria-busy");
					refreshBody(ctx.body);
				});
			});
			body.append(h(doc, "div", { class: "zb-sp-zhmeta", "data-zb-zhmeta": String(zhCount) },
				t(doc, "span", "zhMeta", { count: zhCount }, { class: "zb-sp-label" }), review));
		}
		// Filled when the literature note has been read
		let synced = h(doc, "p", { class: "zb-sp-hint", hidden: true, "data-zb-synced": "" });
		body.append(synced);
		if (body.childNodes.length === 1) details.hidden = true;
		panel.append(details);
		return { details, synced, alone: body.childNodes.length === 1 };
	}

	// 動作
	function renderActions(ctx, panel) {
		let { doc } = ctx;
		let { details, body } = part(doc, "actions");
		let row = h(doc, "div", { class: "zb-sp-actions" });
		for (let id of ACTIONS) {
			let cmd = C().get(id);
			// Switched off: hidden, as in the toolbar menu and the right-click menus
			if (!cmd || !C().isVisible(cmd)) continue;
			// Without a key every sync is one without AI
			if (id === "sync-no-ai" && !aiConnected) continue;
			// Nothing to regenerate yet: 「同步」 (and 重點's 「產生 AI 筆記」) make the first one
			if (id === "regenerate" && !ctx.ai) continue;
			// 網頁版 AI: a sync can't regenerate; the copy-and-paste window replaces it
			if (id === "regenerate" && manualAI()) {
				let manual = C().get("manual-ai");
				if (manual && C().isVisible(manual)) row.append(commandButton(ctx, manual, "cmd-regenerate"));
				continue;
			}
			let b = commandButton(ctx, cmd, `cmd-${id}`);
			row.append(b);
			if (id === "sync" && ctx.syncIn) {
				b.hidden = ctx.syncIn.open;
				listen(ctx.syncIn, "toggle", () => { b.hidden = ctx.syncIn.open; });
			}
		}
		row.append(commandButton(ctx, C().PALETTE, "cmd-palette"));
		body.append(row);
		panel.append(details);
	}

	/** The AI service is 網頁版 AI (no key: notes come from manual-ai.js, never from a sync). */
	function manualAI() {
		try {
			return Zotero.Prefs.get("extensions.zotero-bridge.llm.provider", true) === "manual";
		}
		catch (e) {
			return false;
		}
	}

	/** A button for a catalog command, run on [this item]; a command with variants opens them as a menu. */
	function commandButton(ctx, cmd, name) {
		let { doc, item } = ctx;
		let why = blockedReason(cmd, item);
		if (why && STRINGS[`${name}-blocked`]) {
			let blocked = t(doc, "button", `${name}-blocked`, { reason: why }, { type: "button", "data-zb-command": cmd.id, "data-zb-blocked": "" });
			blocked.disabled = true;
			blocked.title = why;
			return blocked;
		}
		let b = t(doc, "button", name, null, { type: "button", "data-zb-command": cmd.id });
		if (cmd.variants) {
			b.setAttribute("aria-haspopup", "menu");
			listen(b, "click", () => openVariants(ctx, b, cmd));
			return b;
		}
		listen(b, "click", () => {
			b.disabled = true;
			b.setAttribute("aria-busy", "true");
			C().execute(cmd, selectionFor(item)).then(() => {
				if (!alive()) return;
				b.disabled = false;
				b.removeAttribute("aria-busy");
				refreshBody(ctx.body);
			});
		});
		return b;
	}

	/** Why a catalog command can't run on this item yet (its blocked(); "" when it can). */
	function blockedReason(cmd, item) {
		if (!alive() || typeof cmd.blocked !== "function") return "";
		try {
			return cmd.blocked(selectionFor(item)) || "";
		}
		catch (e) {
			log(e);
			return "";
		}
	}

	/**
	 * The variants of a command (the databases of 在醫學資料庫搜尋) for this item: a native menu under the
	 * button in Zotero, a list of buttons below it where there is no XUL (tests).
	 */
	function openVariants(ctx, button, cmd) {
		let { doc, item } = ctx;
		let sel = selectionFor(item);
		let entries = C().variantEntries(cmd, sel);
		let run = v => C().execute(v, sel);
		if (doc.createXULElement) {
			let popup = xul(doc, "menupopup");
			popup.setAttribute("data-zb-variants", cmd.id);
			for (let v of entries) {
				if (v.separator) {
					popup.append(xul(doc, "menuseparator"));
					continue;
				}
				let mi = xul(doc, "menuitem");
				mi.setAttribute("label", v.label);
				ZB().languages.mark(mi, v.l10n, v.args);
				listen(mi, "command", () => run(v));
				popup.append(mi);
			}
			popup.addEventListener("popuphidden", (ev) => {
				if (ev.target === popup) popup.remove();
			});
			(doc.querySelector("popupset") || doc.documentElement).append(popup);
			popup.openPopup(button, "after_start", 0, 0, false, false);
			return popup;
		}
		let open = button.nextElementSibling && button.nextElementSibling.hasAttribute("data-zb-variants");
		if (open) {
			button.nextElementSibling.remove();
			button.setAttribute("aria-expanded", "false");
			return null;
		}
		let list = h(doc, "div", { class: "zb-sp-variants", role: "group", "data-zb-variants": cmd.id });
		for (let v of entries) {
			if (v.separator) continue;
			let b = h(doc, "button", { type: "button", "data-zb-variant": v.id }, v.label);
			listen(b, "click", () => run(v));
			list.append(b);
		}
		button.after(list);
		button.setAttribute("aria-expanded", "true");
		return list;
	}

	// 延伸搜尋
	function renderSearch(ctx, panel) {
		if (!featureOn("searchLinks")) return;
		let { doc, item } = ctx;
		let { details, body } = part(doc, "search");
		ZB().searchLinks.renderPaneRow(doc, body, item);
		if (body.childNodes.length) panel.append(details);
	}

	/** The links in 重點 and the sync time in 狀態, once the literature note has been read. */
	function fillLinks(ctx, links, status) {
		let { doc, body, item, count } = ctx;
		let current = () => alive() && renders.get(body) === count;
		Promise.resolve(ZB().main.noteLinks(item)).then((info) => {
			if (!current() || !info) return;
			// A URL (obsidian://, Notion) or, in a plain notes folder, a file path (Zotero.launchFile)
			let link = (name, target, kind, file) => {
				let b = t(doc, "button", name, null, { class: "zb-sp-link", type: "button", "data-zb-link": kind });
				listen(b, "click", () => (file ? Zotero.launchFile(target) : Zotero.launchURL(target)));
				return b;
			};
			if (info.obsidian) links.append(link("linkObsidian", info.obsidian, "obsidian"));
			else if (info.file) links.append(link("linkFile", info.file, "file", true));
			if (info.fullText) links.append(link("linkFullText", info.fullText, "fulltext"));
			else if (info.fullTextFile) links.append(link("linkFullText", info.fullTextFile, "fulltext", true));
			if (info.notion) links.append(link("linkNotion", info.notion, "notion"));
			links.hidden = !links.childNodes.length;
			if (featureOn("sync")) {
				if (info.lastSynced) status.synced.append(t(doc, "span", "lastSynced", { name: localTime(info.lastSynced) }));
				else if (info.vault && !info.found) status.synced.append(t(doc, "span", info.app === "folder" ? "notSyncedFolder" : "notSynced"));
			}
			status.synced.hidden = !status.synced.childNodes.length;
			if (status.alone && !status.synced.hidden) status.details.hidden = false;
		}).catch(log);
	}

	// ---------- the ⋯ menu in the section header ----------

	/** 快速指令… and ZotMax 設定…, under the header's ⋯ button. */
	function openMoreMenu(props = {}) {
		let anchor = props.event && (props.event.currentTarget || props.event.target);
		let doc = props.doc || (anchor && anchor.ownerDocument) || null;
		let item = targetItem(props.item);
		let sel = item ? selectionFor(item) : C().fromWindow(doc && doc.defaultView, "toolbar");
		if (!doc || !doc.createXULElement || !anchor || typeof anchor.getBoundingClientRect !== "function") {
			return C().execute(C().PALETTE, sel);
		}
		let popup = xul(doc, "menupopup");
		popup.setAttribute("data-zb-more", "");
		for (let [entry, l10n] of [[C().PALETTE, C().PALETTE.l10n], [C().SETTINGS, C().SETTINGS.toolsL10n]]) {
			let mi = xul(doc, "menuitem");
			mi.setAttribute("label", entry === C().SETTINGS ? C().SETTINGS.toolsLabel : entry.label);
			ZB().languages.mark(mi, l10n);
			mi.setAttribute("data-zb-entry", entry.id);
			listen(mi, "command", () => C().execute(entry, sel));
			popup.append(mi);
		}
		popup.addEventListener("popuphidden", (ev) => {
			if (ev.target === popup) popup.remove();
		});
		(doc.querySelector("popupset") || doc.documentElement).append(popup);
		popup.openPopup(anchor, "after_end", 0, 0, false, false);
		return popup;
	}

	// ---------- refreshing ----------

	/** While the user types in a field of the panel (the 文獻評讀表), a refresh waits for them to leave it. */
	function editing(body) {
		try {
			let a = body.ownerDocument.activeElement;
			return !!a && a !== body && body.contains(a) && (/^(input|textarea|select|menulist)$/i.test(a.localName) || !!a.closest(".zb-sp-evidence"));
		}
		catch (e) {
			return false;
		}
	}

	function refreshBody(body) {
		let entry = bodies.get(body);
		if (editing(body)) {
			if (entry && !entry.waiting) {
				entry.waiting = true;
				body.addEventListener("focusout", function retry(ev) {
					// Out of an evidence note: its own 「儲存」 may just be being pressed, and must still be there when it is
					let form = ev.target.closest && ev.target.closest(".zb-sp-evidence");
					setTimeout(() => {
						if (!alive()) return;
						if (editing(body)) return;
						body.removeEventListener("focusout", retry);
						entry.waiting = false;
						refreshBody(body);
					}, form ? 400 : 0);
				});
			}
			return;
		}
		try {
			if (entry && typeof entry.refresh === "function") {
				let r = entry.refresh();
				if (r && r.catch) r.catch(log);
				return;
			}
			let props = lastProps.get(body);
			if (props) render(props);
		}
		catch (e) {
			// A body whose window is gone
			bodies.delete(body);
			Zotero.debug(`ZotMax: panel refresh failed: ${e}`);
		}
	}

	/** Render every shown panel again (after a sync, a command, a switch). */
	function refreshAll() {
		schedule(null);
	}

	/** Refresh the panels showing these items (null: all of them), once things settle. */
	function schedule(ids) {
		if (!alive() || !bodies.size) return;
		if (ids === null) pending.all = true;
		else for (let id of ids) pending.ids.add(id);
		if (refreshTimer) return;
		refreshTimer = setTimeout(flush, REFRESH_DELAY_MS);
	}

	function flush() {
		refreshTimer = null;
		if (!alive()) return;
		let { all, ids } = pending;
		pending = { all: false, ids: new Set() };
		for (let [body, entry] of [...bodies]) {
			if (all || (entry.itemID !== null && ids.has(entry.itemID))) refreshBody(body);
		}
	}

	/** The literature item an ID of a Notifier event belongs to (null: unknown, e.g. already deleted). */
	function ownerOf(id) {
		let it = Zotero.Items.get(Number(id));
		if (!it) return null;
		let target = targetItem(it);
		return target ? target.id : null;
	}

	function onNotify(event, type, ids, extraData) {
		if (type === "tab") {
			for (let id of ids) {
				let { type: kind, itemID } = (extraData || {})[id] || {};
				if (event === "add" && /^reader/.test(kind)) newReaders.set(id, itemID);
				else if (event === "select" && newReaders.has(id)) {
					let item = Zotero.Items.get(newReaders.get(id));
					newReaders.delete(id);
					// Not a file that has no ZotMax beside it, an EPUB without a reference
					if ((targetItem(item) || loosePDF(item)) && ZB().setup.readerOpened()) reveal();
				}
			}
			return;
		}
		if (!bodies.size) return;
		let affected = new Set();
		let all = false;
		for (let raw of ids || []) {
			let id = null;
			if (type === "item") id = ownerOf(raw);
			// "itemID-tagID"
			else if (type === "item-tag") id = ownerOf(String(raw).split("-")[0]);
			// "collectionID-itemID"
			else if (type === "collection-item") id = ownerOf(String(raw).split("-")[1]);
			if (id === null) all = true;
			else affected.add(id);
		}
		schedule(all ? null : affected);
	}

	/** Observers, registered with the first section body (Zotero creates one per item pane). */
	function observe() {
		if (!notifierID && Zotero.Notifier && Zotero.Notifier.registerObserver) {
			notifierID = Zotero.Notifier.registerObserver({
				notify: (event, type, ids, extraData) => {
					if (!alive()) return;
					try {
						onNotify(event, type, ids, extraData);
					}
					catch (e) {
						log(e);
					}
				},
			}, ["item", "item-tag", "collection-item", "collection", "tab"], "zotero-bridge-panel");
		}
		if (!prefObservers.length && Zotero.Prefs.registerObserver) {
			let keys = [...ZB().features.prefKeys(), ...WATCHED_PREFS];
			prefObservers = [...new Set(keys)].map(k => Zotero.Prefs.registerObserver(PREF + k, () => schedule(null), true));
		}
	}

	function unobserve() {
		if (notifierID) {
			try {
				Zotero.Notifier.unregisterObserver(notifierID);
			}
			catch (e) {
				log(e);
			}
		}
		notifierID = null;
		for (let o of prefObservers) {
			try {
				Zotero.Prefs.unregisterObserver(o);
			}
			catch (e) {
				log(e);
			}
		}
		prefObservers = [];
		if (refreshTimer) clearTimeout(refreshTimer);
		refreshTimer = null;
		pending = { all: false, ids: new Set() };
	}

	// ---------- registration ----------

	function init(opts = {}) {
		live = true;
		pluginID = opts.pluginID || pluginID;
		rootURI = opts.rootURI || rootURI;
		chromeRegistered = !!opts.chrome;
		aiConnected = true;
		checkAI();
	}

	/** The section in Zotero's item pane (and the reader's side pane); returns the key Zotero gave it. */
	function register() {
		let icon = rootURI + "content/icons/bridge.svg";
		let more = rootURI + "content/icons/more.svg";
		paneKey = Zotero.ItemPaneManager.registerSection({
			paneID: PANE_ID,
			pluginID,
			header: { l10nID: "zotero-bridge-pane-header", icon, darkIcon: icon },
			sidenav: { l10nID: "zotero-bridge-pane-sidenav", icon, darkIcon: icon },
			sectionButtons: [{
				type: "zotero-bridge-more",
				icon: more,
				darkIcon: more,
				l10nID: "zotero-bridge-pane-more",
				onClick: (props) => {
					if (!alive()) return;
					try {
						openMoreMenu(props);
					}
					catch (e) {
						log(e);
					}
				},
			}],
			onInit: ({ body, refresh }) => {
				if (!alive()) return;
				bodies.set(body, { refresh, itemID: null });
				observe();
			},
			onDestroy: ({ body }) => {
				bodies.delete(body);
			},
			onItemChange: ({ item, setEnabled }) => {
				if (!alive()) return true;
				if (setEnabled) setEnabled(!!(targetItem(item) || loosePDF(item)));
				return true;
			},
			onRender: (props) => {
				if (!alive()) return;
				try {
					render(props);
				}
				catch (e) {
					log(e);
				}
			},
		}) || null;
		return paneKey;
	}

	/** The <item-details> on show in a main window: the reader's side pane, or the library's item pane. unfold: open it when it is folded. */
	function shownDetails(win, unfold) {
		let tabs = win.Zotero_Tabs;
		if (tabs && tabs.selectedID && !tabs.selectedIsLibrary && tabs.selectedType !== "library") {
			let pane = win.ZoteroContextPane;
			if (unfold && pane.collapsed) pane.collapsed = false;
			// The pane can show the library's notes instead of the item
			if (unfold && pane.context && pane.context.mode === "notes") pane.context.mode = "item";
			return win.document.getElementById(`${tabs.selectedID}-context`);
		}
		let pane = win.ZoteroPane.itemPane;
		if (unfold && pane.collapsed) pane.collapsed = false;
		return pane.querySelector("item-details");
	}

	/**
	 * Bring the ZotMax section into view with 我的劃線 open, in the reader or the library (first-paper.js, after it
	 * has opened the PDF). Zotero fills the side pane a moment after the tab, so this waits for it, REVEAL_TRIES
	 * times at most. The pane is opened once: folded again, or in another tab, the student wants something else.
	 * Resolves to whether the section is there.
	 */
	async function reveal(win) {
		win = win || Zotero.getMainWindow();
		setOpen("highlights", true);
		let tab = () => win.Zotero_Tabs && win.Zotero_Tabs.selectedID;
		let here = win && tab();
		for (let i = 0; i < REVEAL_TRIES && alive() && win && !win.closed; i++) {
			if (i) await new Promise(resolve => setTimeout(resolve, 100));
			try {
				if (tab() !== here) return false;
				let details = shownDetails(win, !i);
				let section = details && [...details.querySelectorAll("item-pane-custom-section")].find(s => s.dataset.pane === paneKey);
				let part = section && section.querySelector("[data-zb-sub=highlights], [data-zb-pane=loose]");
				if (!part) {
					// A folded section is drawn when it opens
					if (section && !section.open) section.open = true;
					continue;
				}
				section.open = true;
				if (part.localName === "details") part.open = true;
				// What is above can still change its height (Zotero draws a PDF's own part in steps): again until it stays
				for (let last = null, n = 0; n < 10; n++) {
					await details.scrollToPane(paneKey, "instant");
					let { top } = section.getBoundingClientRect();
					if (top === last) break;
					last = top;
					await new Promise(resolve => setTimeout(resolve, 100));
				}
				return true;
			}
			catch (e) {
				log(e);
				return false;
			}
		}
		return false;
	}

	function stylesheetURL() {
		return (chromeRegistered ? "chrome://zotero-bridge/" : rootURI) + "content/sidepanel.css";
	}

	/** The panel's stylesheet in a main window (the item pane and the reader's side pane live there). */
	function addStylesheet(win) {
		let doc = win && win.document;
		if (!doc || !doc.documentElement) return null;
		windows.add(win);
		let link = doc.getElementById(STYLE_ID);
		if (link) return link;
		link = doc.createElementNS(HTML_NS, "link");
		link.id = STYLE_ID;
		link.setAttribute("rel", "stylesheet");
		link.setAttribute("href", stylesheetURL());
		doc.documentElement.append(link);
		return link;
	}

	function removeStylesheet(win) {
		if (!win) return;
		windows.delete(win);
		try {
			let link = win.document && win.document.getElementById(STYLE_ID);
			if (link) link.remove();
		}
		catch (e) {}
	}

	/** Unregister the section, the observers and the stylesheets. */
	function shutdown() {
		live = false;
		if (paneKey) {
			try {
				Zotero.ItemPaneManager.unregisterSection(paneKey);
			}
			catch (e) {
				log(e);
			}
		}
		paneKey = null;
		unobserve();
		bodies.clear();
		expanded.clear();
		newReaders.clear();
		making.clear();
		drafts.clear();
		saved = new Map();
		for (let win of [...windows]) removeStylesheet(win);
	}

	(root.ZB = root.ZB || {}).sidepanel = {
		PANE_ID, STYLE_ID, OPEN_PREF, SUBSECTIONS, ACTIONS, STRINGS,
		init, register, render, refreshAll, reveal, addStylesheet, removeStylesheet, shutdown, targetItem, openMoreMenu,
		get paneKey() { return paneKey; },
		get observing() { return { notifier: notifierID, prefs: prefObservers.length, bodies: bodies.size }; },
		get windowCount() { return windows.size; },
	};
})(this);
