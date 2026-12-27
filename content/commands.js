/*
 * ZotMax — the command catalog: one list of everything the plugin can be asked to do.
 *
 * Every surface is generated from it, so a command reads and behaves the same everywhere:
 *   - the toolbar button's menu (toolbar.js): every command, grouped by the six research stages
 *   - the item and collection right-click menus (menus.js): one 「ZotMax ▸」 submenu each,
 *     holding the commands whose `menus` name that surface, with the same groups
 *   - the Tools menu (menus.js): 設定…, 快速指令… and the commands marked `tools` (batch entries that
 *     only show while there is something to stop, resume, discard, check or cancel)
 *   - 快速指令, the command palette (palette.js): 研究專案頁… first, every command, then 開始使用 ZotMax…, 回報問題…,
 *     試用回饋… and the settings destinations
 *
 * A command: id, group (its stage), l10n (a Fluent message with a .label) and label (its zh-TW text, identical to
 * the FTL), features (switches in features.js; shown while any is on, none = always), needs (what it
 * acts on: "items", "collection", "itemsOrCollection" or null), menus (the right-click surfaces it
 * appears on: "item", "collection"), tools (also in the Tools menu), when() (an extra live
 * condition: a batch to resume, a run to undo), args() (Fluent arguments), keywords (Chinese and
 * English words people search for), and run(sel), or variants (a submenu: decisions, databases).
 *
 * sel, the selection a command runs on, comes from the surface: fromContext() for the right-click
 * menus (MenuManager's context), fromWindow() for the toolbar, the palette and the Tools menu (the
 * main window's selected items and collection). Commands keep each surface's earlier behaviour: the
 * item menu acts on the right-clicked items, the collection menu on the right-clicked collection(s),
 * the toolbar and the palette on the selection, with the plugin's usual 「請先選取文獻。」 when there is
 * nothing suitable.
 *
 * Pure catalog + functions; Zotero is only touched when a command runs or a selection is read, so
 * Node tests can require this file for the catalog and the search.
 */
(function (root, factory) {
	const api = factory(root);
	if (typeof module === "object" && module.exports) {
		module.exports = api;
	}
	else {
		(root.ZB = root.ZB || {}).commands = api;
	}
})(this, function (scope) {
	const PANE_ID = "zotero-bridge-prefs";

	const NEED_ITEMS = "請先選取文獻。";
	// They run for a PDF without a reference too, to say what it needs (barePDFs)
	const SYNCS = new Set(["sync", "sync-no-ai", "sync-obsidian", "sync-notion"]);
	const NEED_REVIEW_COLLECTION = "請先在左側選取系統性回顧的分類（回顧專案）。";
	const NEED_COLLECTION = "請先在左側選取分類。";

	/** The six stages of a research project, in order (DESIGN.md › Command catalog; features.js has the same six). */
	const GROUPS = [
		{ id: "question", l10n: "zotero-bridge-stage-question", label: "1 研究問題" },
		{ id: "search", l10n: "zotero-bridge-stage-search", label: "2 檢索" },
		{ id: "inbox", l10n: "zotero-bridge-stage-inbox", label: "3 每日新文獻" },
		{ id: "screen", l10n: "zotero-bridge-stage-screen", label: "4 篩選" },
		{ id: "read", l10n: "zotero-bridge-stage-read", label: "5 閱讀與評讀" },
		{ id: "write", l10n: "zotero-bridge-stage-write", label: "6 寫作" },
	];

	function ZB() {
		return scope.ZB;
	}

	function notify(text, headline = "ZotMax") {
		ZB().main.notify(headline, text);
	}

	// ---------- selections ----------

	function collectionsOfRows(rows) {
		return (rows || []).filter(r => r && r.isCollection && r.isCollection()).map(r => r.ref);
	}

	/** The collection selected in the main window (the Tools menu's and the item menu's collection). */
	function activeCollection() {
		try {
			let pane = Zotero.getActiveZoteroPane();
			return (pane && pane.getSelectedCollections && pane.getSelectedCollections()[0]) || null;
		}
		catch (e) {
			return null;
		}
	}

	/**
	 * The selection of a right-click menu (surface "item" or "collection") from MenuManager's context.
	 * Only collectionTreeRows is read: the contexts also define a collectionTreeRow that throws.
	 */
	function fromContext(surface, context) {
		context = context || {};
		let rows = context.collectionTreeRows || [];
		let collections = collectionsOfRows(rows);
		let items = surface === "item" ? (context.items || []) : [];
		let collection = collections[0] || (surface === "item" ? activeCollection() : null);
		return { surface, items, collections, collection, collectionTreeRows: rows, context };
	}

	/** The selection in a main window (surface "toolbar", "palette" or "tools"). */
	function fromWindow(win, surface = "toolbar") {
		let pane = null;
		try {
			pane = (win && win.ZoteroPane) || Zotero.getActiveZoteroPane();
		}
		catch (e) {
			pane = null;
		}
		let items = [];
		let collection = null;
		try {
			items = (pane && pane.getSelectedItems && pane.getSelectedItems()) || [];
		}
		catch (e) {
			items = [];
		}
		try {
			collection = (pane && pane.getSelectedCollections && pane.getSelectedCollections()[0]) || null;
		}
		catch (e) {
			collection = null;
		}
		// The shape MenuManager hands the context-menu entries, for the functions that read it
		let collectionTreeRows = collection ? [{ isCollection: () => true, ref: collection }] : [];
		return { surface, window: win || null, items, collections: collection ? [collection] : [], collection, collectionTreeRows, context: { items, collectionTreeRows } };
	}

	function regular(sel) {
		try {
			return ZB().adapter.toRegularItems(sel.items || []);
		}
		catch (e) {
			return [];
		}
	}

	function itemsInCollections(collections) {
		let items = [];
		for (let c of collections) items.push(...ZB().adapter.itemsInCollection(c, true));
		return items;
	}

	/** The selected literature items, or the plugin's usual message when there are none. */
	function selectedItems(sel) {
		let items = regular(sel);
		if (!items.length) notify(NEED_ITEMS);
		return items;
	}

	/**
	 * What the sync and screening commands act on: the right-clicked items as they are (the modules
	 * skip notes and attachments), a right-clicked collection's items, else the selected literature.
	 */
	function actionItems(sel) {
		if (sel.surface === "item") return sel.items;
		if (sel.surface === "collection") return itemsInCollections(sel.collections);
		return selectedItems(sel);
	}

	/** Only PDFs without a reference selected: no literature, but main.js says what a sync needs. */
	function barePDFs(sel) {
		return !regular(sel).length && !!ZB().main.noReferenceLine(sel.items);
	}

	/** What a sync gets: actionItems(), or the PDFs without a reference when there is nothing else. */
	function syncItems(sel) {
		if (sel.surface === "collection") {
			let items = actionItems(sel);
			return items.length ? items : sel.collections.flatMap(c => c.getChildItems(false));
		}
		return barePDFs(sel) ? sel.items : actionItems(sel);
	}

	/** The collections a collection command acts on (the right-clicked ones, else the selected one). */
	function targetCollections(sel) {
		if (sel.surface === "collection") return sel.collections;
		return sel.collection ? [sel.collection] : [];
	}

	function itemScope(sel) {
		let cols = collectionsOfRows(sel.collectionTreeRows);
		return { label: cols.length ? cols.map(c => c.name).join("、") + "（選取）" : "選取的文獻", collection: null };
	}

	function collectionScope(sel) {
		let cols = sel.collections || [];
		return { label: cols.map(c => c.name).join("、") || "分類", collection: cols[0] || null };
	}

	/**
	 * The AI writing commands: the right-clicked items or collections as from those menus; from the
	 * toolbar or the palette, the selected items, or with no item selected the selected collection.
	 */
	function writingTarget(sel) {
		if (sel.surface === "collection") {
			return { items: itemsInCollections(sel.collections), scope: collectionScope(sel), context: sel.context };
		}
		if (sel.surface === "item") return { items: sel.items, scope: itemScope(sel), context: sel.context };
		if (!regular(sel).length && sel.collection) {
			return {
				items: ZB().adapter.itemsInCollection(sel.collection, true),
				scope: { label: sel.collection.name || "分類", collection: sel.collection },
				context: { items: [], collectionTreeRows: sel.collectionTreeRows },
			};
		}
		return { items: sel.items, scope: itemScope(sel), context: { items: sel.items, collectionTreeRows: sel.collectionTreeRows } };
	}

	// ---------- command helpers ----------

	function sync(action) {
		return (sel) => {
			let items = syncItems(sel);
			// The right-click menus always handed their items over; elsewhere nothing selected says so
			if (!items.length && sel.surface !== "item" && sel.surface !== "collection") return null;
			return ZB().main.run(items, action);
		};
	}

	function screen(change) {
		return (sel) => {
			let items = actionItems(sel);
			if (!items.length && sel.surface !== "item") return null;
			return ZB().screening.setDecision(items, change);
		};
	}

	/** Run fn on each target collection, or say which collection to select. */
	function eachCollection(fn, text = NEED_REVIEW_COLLECTION, headline, before) {
		return async (sel) => {
			let cols = targetCollections(sel);
			if (!cols.length) {
				notify(text, headline);
				return null;
			}
			// Several collections only: one collection queues its run at once (no await before it)
			if (before && cols.length > 1 && !(await before(cols))) return null;
			for (let c of cols) await fn(c);
			return cols.length;
		};
	}

	/**
	 * PRISMA over several collections with neither a notes folder nor a Notion parent: ask for the folder once
	 * here, so 取消 stops them all instead of asking again for every collection; the same for a folder that is gone. One collection asks in generateReport.
	 */
	async function prismaPlace(cols) {
		if (cols.length < 2) return true;
		let settings;
		try {
			settings = await ZB().main.readSettings();
		}
		catch (e) {
			return true; // generateReport reports the settings error
		}
		if (settings.vaultPath) return !!(await ZB().main.findFolder(settings, { title: "ZotMax：PRISMA 與證據表", decline: "先不用" }));
		if (settings.notionToken && ZB().screening.notionParent(settings)) return true;
		try {
			return !!(await ZB().main.notesPlace("ZotMax：PRISMA 與證據表", { purpose: "PRISMA 流程圖與證據表" }));
		}
		catch (e) {
			return true;
		}
	}

	function batchStatus() {
		try {
			return ZB().main.batchStatus();
		}
		catch (e) {
			return { running: false, active: false, pending: null, count: 0 };
		}
	}

	function aiBatches() {
		try {
			return ZB().aiBatch.readState().batches;
		}
		catch (e) {
			return [];
		}
	}

	function firstItem(sel) {
		return regular(sel)[0] || null;
	}

	/** 全文：排除 › one entry per exclusion reason from the screening settings. */
	function exclusionReasons() {
		let s = ZB().screening;
		return s.config().reasons.slice(0, s.MAX_MENU_REASONS);
	}

	const BOTH = ["notion", "obsidian"];

	// Keywords shared by commands of one kind
	const KW = {
		sync: ["同步", "sync", "notion", "obsidian", "筆記", "note", "匯出"],
		ai: ["ai", "人工智慧", "claude", "openai", "openrouter", "gpt", "llm"],
		screening: ["篩選", "screening", "screen", "prisma", "系統性回顧", "範圍回顧", "systematic review", "scoping review", "回顧專案"],
	};

	/**
	 * The catalog, by stage in the order of a research project. Labels are the zh-TW text of the l10n message (test/commands
	 * checks they match the FTL), used for searching and wherever Fluent isn't available.
	 */
	const COMMANDS = [
		// ---------- 1 研究問題 ----------
		// 研究主題精靈 (topic-wizard.js): the right-clicked collection, else the selected one (it asks for one without)
		{ id: "topic-wizard", group: "question", l10n: "zotero-bridge-cmd-topic-wizard", label: "研究主題精靈…",
			features: ["topicWizard"], needs: null, menus: ["collection"],
			keywords: ["研究主題", "主題精靈", "精靈", "topic", "wizard", "關鍵字", "keywords", "mesh", "pubmed", "檢索式", "search string", "每日", "機器人", "bot",
				"chatgpt", "claude", "grok", "ai", "提示詞", "prompt", "pico", "研究問題", "開始", "start"],
			run: sel => ZB().topicWizard.open(targetCollections(sel)[0] || null, sel && sel.window) },
		// PICO 問題卡 (pico.js): the card of the right-clicked collection, else the selected one, else the library
		{ id: "pico-card", group: "question", l10n: "zotero-bridge-cmd-pico-card", label: "PICO 問題卡（目前分類）…",
			features: ["pico"], needs: null, menus: ["collection"],
			keywords: ["pico", "picot", "pico 問題卡", "問題卡", "臨床問題", "研究問題", "clinical question", "research question", "ask",
				"族群", "介入", "對照", "結果", "population", "intervention", "comparison", "outcome", "ebp", "實證", "檢索式", "search string",
				"檢索詞表", "mesh", "entry terms", "cinahl", "關鍵字表", "樂詞網", "同義詞"],
			run: sel => ZB().pico.openCard(sel.surface === "collection" ? sel.collections[0] : sel.collection) },

		// ---------- 2 檢索 ----------
		{ id: "quick-search", group: "search", l10n: "zotero-bridge-search-tools", label: "醫學文獻快速搜尋…",
			features: ["searchLinks"], needs: null, menus: [],
			keywords: ["搜尋", "快速搜尋", "search", "quick search", "關鍵字", "keyword", "mesh", "pubmed", "cinahl", "cochrane", "華藝", "資料庫", "database"],
			run: () => ZB().searchLinks.quickSearch() },
		{ id: "search-item", group: "search", l10n: "zotero-bridge-search-menu", label: "在醫學資料庫搜尋",
			features: ["searchLinks"], needs: "items", menus: ["item"],
			// The item menu shows it only for a literature item, as before
			menuWhen: sel => !!firstItem(sel),
			keywords: ["搜尋", "資料庫", "search", "database", "pubmed", "cinahl", "cochrane", "embase", "華藝", "airiti", "google scholar", "相似文獻", "similar", "related"],
			variants: [
				{ id: "search-db", l10n: "zotero-bridge-search-db", label: "{ $name }", max: 8,
					list: (sel) => {
						let item = firstItem(sel);
						return item ? ZB().searchLinks.menuTargets(item).map((t, i) => ({
							key: String(i),
							args: { name: t.copy ? `${t.name}（複製標題）` : t.name },
							run: () => ZB().searchLinks.openTarget(t),
						})) : [];
					} },
				{ id: "search-related", l10n: "zotero-bridge-search-related", label: "PubMed 相似文獻", max: 1,
					keywords: ["similar articles", "related", "相似"],
					list: (sel) => {
						let item = firstItem(sel);
						let url = item ? ZB().searchLinks.relatedFor(item) : null;
						return url ? [{ key: "related", run: () => ZB().searchLinks.runtime.launch(url) }] : [];
					} },
				{ separator: true },
				{ id: "search-more", l10n: "zotero-bridge-search-more", label: "更多資料庫…",
					keywords: ["more", "更多"],
					run: (sel) => {
						let item = firstItem(sel);
						if (!item) {
							notify(NEED_ITEMS);
							return null;
						}
						return ZB().searchLinks.showMore(item);
					} },
			] },
		// Without a selected collection: the library's log
		{ id: "search-log", group: "search", l10n: "zotero-bridge-cmd-search-log", label: "檢索日誌（目前分類）…",
			features: ["searchLog"], needs: null, menus: ["collection"],
			keywords: ["檢索日誌", "檢索紀錄", "search log", "search history", "prisma-s", "prisma", "記一筆", "命中", "hits", "華藝", "cinahl", "灰色文獻", "grey literature", "去重", "對帳"],
			run: sel => ZB().searchLog.open(targetCollections(sel)[0] || null) },
		// 檢索驗證 (search-validation.js): asks for a collection itself when none is selected
		{ id: "search-validation", group: "search", l10n: "zotero-bridge-cmd-search-validation", label: "檢索驗證：基準文獻回收率（目前分類）…",
			features: ["searchValidation"], needs: null, menus: ["collection"],
			keywords: ["檢索驗證", "基準文獻", "回收率", "recall", "benchmark", "known items", "press", "驗證", "漏掉", "mesh", "pubmed", "必收"],
			run: sel => ZB().searchValidation.open(targetCollections(sel)[0] || null) },
		// chaseItems shows its own message when nothing is selected
		{ id: "chase-items", group: "search", l10n: "zotero-bridge-toolbar-chase-items", label: "引文追蹤所選文獻（OpenAlex）",
			features: ["citationChase"], needs: "items", menus: ["item"],
			keywords: ["引文追蹤", "引文", "citation", "chase", "chasing", "snowball", "滾雪球", "openalex", "參考文獻", "被引用", "cited by", "references"],
			run: sel => ZB().citationChase.chaseItems(sel.items, sel.collection) },
		{ id: "chase-included", group: "search", l10n: "zotero-bridge-chase-tools-included", label: "引文追蹤：目前分類全文納入的研究",
			features: ["citationChase"], needs: "collection", menus: ["collection"],
			keywords: ["引文追蹤", "引文", "citation", "chase", "chasing", "snowball", "滾雪球", "openalex", "納入", "included", "回顧專案", "輪次", "round", "飽和"],
			run: async (sel) => {
				let c = targetCollections(sel)[0];
				if (!c) {
					notify(NEED_REVIEW_COLLECTION, "ZotMax：引文追蹤");
					return null;
				}
				return ZB().citationChase.chaseCollection(c);
			} },
		// Without a selected collection (toolbar, palette): the 「所選文獻」 note, imported into My Library
		{ id: "chase-import", group: "search", l10n: "zotero-bridge-chase-tools-import", label: "匯入引文追蹤勾選的文獻",
			features: ["citationChase"], needs: null, menus: ["collection"],
			keywords: ["引文追蹤", "citation", "chase", "匯入", "import", "勾選", "候選", "candidates", "openalex"],
			run: async (sel) => {
				let c = targetCollections(sel)[0] || null;
				if (!c && sel.surface === "collection") {
					notify(NEED_REVIEW_COLLECTION, "ZotMax：引文追蹤");
					return null;
				}
				return ZB().citationChase.importChecked(c);
			} },

		// ---------- 3 每日新文獻 ----------
		{ id: "topic-bot-setup", group: "inbox", l10n: "zotero-bridge-cmd-topic-bot-setup", label: "主題搜尋機器人：建立或修改（目前分類）…",
			features: ["topicBot"], needs: null, menus: ["collection"],
			keywords: ["搜尋機器人", "機器人", "bot", "alert", "主題", "topic", "新文獻", "追蹤", "pubmed", "openalex", "被引用", "cited by", "檢索式", "自動搜尋", "訂閱",
				"臨床指引", "guideline", "grade", "過期"],
			run: sel => ZB().topicBot.setup(targetCollections(sel)[0] || null) },
		// Without a selected collection: every bot
		{ id: "topic-bot-run", group: "inbox", l10n: "zotero-bridge-cmd-topic-bot-run", label: "主題搜尋機器人：立即搜尋",
			features: ["topicBot"], needs: null, menus: ["collection"],
			keywords: ["搜尋機器人", "機器人", "bot", "立即搜尋", "run", "新文獻", "pubmed", "openalex"],
			run: (sel) => {
				let c = targetCollections(sel)[0] || null;
				return c ? ZB().topicBot.run(c, { manual: true }) : ZB().topicBot.runAll({ manual: true });
			} },
		{ id: "topic-bot-import", group: "inbox", l10n: "zotero-bridge-cmd-topic-bot-import", label: "匯入主題搜尋機器人勾選的文獻",
			features: ["topicBot"], needs: null, menus: ["collection"],
			keywords: ["搜尋機器人", "機器人", "bot", "匯入", "import", "勾選", "候選", "新文獻"],
			run: sel => ZB().topicBot.importChecked(targetCollections(sel)[0] || null) },
		{ id: "pubmed-watch", group: "inbox", l10n: "zotero-bridge-menu-pubmed-watch", label: "檢查新文獻（PubMed 追蹤）",
			features: ["pubmedWatch"], needs: null, menus: [],
			keywords: ["pubmed", "新文獻", "追蹤", "watch", "alert", "new articles", "檢索式", "query", "訂閱"],
			run: () => ZB().pubmedWatch.runAll() },
		// 中文文獻補強 (zh-meta.js): the selected items, else the selected collection's
		{ id: "zh-meta", group: "inbox", l10n: "zotero-bridge-cmd-zh-meta", label: "檢查中文文獻資料（選取項目或分類）…",
			features: ["zhMeta"], needs: "itemsOrCollection", menus: ["item", "collection"],
			keywords: ["中文文獻", "中文", "補強", "檢查", "資料", "華藝", "airiti", "博碩士", "ndltd", "民國", "卷期", "頁碼", "doi", "作者", "姓名",
				"語言", "zh-tw", "apa", "metadata", "chinese", "fix", "check"],
			run: (sel) => {
				let items;
				if (sel.surface === "item") items = sel.items;
				else if (sel.surface === "collection") items = itemsInCollections(sel.collections);
				else items = regular(sel).length ? sel.items : sel.collection ? ZB().adapter.itemsInCollection(sel.collection, true) : [];
				return ZB().zhMeta.run(items);
			} },
		// Not gated: what was applied can always be taken back, also after the switch went off
		{ id: "zh-meta-undo", group: "inbox", l10n: "zotero-bridge-cmd-zh-meta-undo", label: "復原上一次中文文獻修正",
			features: [], needs: null, menus: [],
			when: () => !!ZB().zhMeta.readLastRun(),
			keywords: ["復原", "還原", "undo", "revert", "中文文獻", "補強", "修正", "chinese"],
			run: () => ZB().zhMeta.undoLast() },
		{ id: "classify", group: "inbox", l10n: "zotero-bridge-classify-tools", label: "文獻自動分類（所選文獻或目前分類）…",
			features: ["autoClassify"], needs: "itemsOrCollection", menus: ["item", "collection"],
			keywords: ["分類", "自動分類", "子分類", "classify", "classification", "collection", "sub-collection", "subcollection",
				"研究設計", "study design", "pico", "規則", "rules", "主題", "topic", "整理", "organize"],
			run: (sel) => {
				let items;
				if (sel.surface === "item") items = sel.items;
				else if (sel.surface === "collection") items = itemsInCollections(sel.collections);
				else items = sel.items.length ? sel.items : sel.collection ? ZB().adapter.itemsInCollection(sel.collection, true) : [];
				return ZB().classify.run(items);
			} },
		// Not gated: what was applied can always be taken back, also after the switch went off
		{ id: "classify-undo", group: "inbox", l10n: "zotero-bridge-classify-undo", label: "復原上次分類",
			features: [], needs: null, menus: [],
			when: () => !!ZB().classify.readLastRun(),
			keywords: ["復原", "還原", "undo", "revert", "分類", "classify", "子分類"],
			run: () => ZB().classify.undoLast() },

		// ---------- 4 篩選 ----------
		{ id: "screen", group: "screen", l10n: "zotero-bridge-toolbar-screen", label: "篩選所選文獻",
			features: ["screening"], needs: "items", menus: ["item"],
			keywords: [...KW.screening, "納入", "排除", "include", "exclude", "標題摘要", "全文", "title abstract", "full text", "決定", "decision"],
			variants: [
				{ id: "screen-ta-include", l10n: "zotero-bridge-screen-ta-include", label: "標題摘要：納入", keywords: ["include", "納入"], run: screen({ stage: "ta", decision: "include" }) },
				{ id: "screen-ta-exclude", l10n: "zotero-bridge-screen-ta-exclude", label: "標題摘要：排除", keywords: ["exclude", "排除"], run: screen({ stage: "ta", decision: "exclude" }) },
				{ id: "screen-ta-maybe", l10n: "zotero-bridge-screen-ta-maybe", label: "標題摘要：待定", keywords: ["maybe", "待定", "不確定"], run: screen({ stage: "ta", decision: "maybe" }) },
				{ separator: true },
				{ id: "screen-ft-include", l10n: "zotero-bridge-screen-ft-include", label: "全文：納入", keywords: ["include", "納入", "full text"], run: screen({ stage: "ft", decision: "include" }) },
				// Flat, one entry per reason from the settings, so the menu stays two levels deep
				{ id: "screen-ft-exclude", l10n: "zotero-bridge-cmd-screen-ft-exclude-reason", label: "全文：排除（{ $reason }）",
					keywords: ["exclude", "排除", "原因", "reason", "full text"], max: 20,
					list: () => exclusionReasons().map(reason => ({
						key: reason,
						args: { reason },
						run: screen({ stage: "ft", decision: "exclude", reason }),
					})) },
				{ id: "screen-ft-not-retrieved", l10n: "zotero-bridge-screen-ft-not-retrieved", label: "全文：無法取得全文", keywords: ["not retrieved", "無法取得", "全文"], run: screen({ stage: "ft", decision: "notRetrieved" }) },
				{ separator: true },
				{ id: "screen-duplicate", l10n: "zotero-bridge-screen-duplicate", label: "標記為重複", keywords: ["duplicate", "重複"], run: screen({ duplicate: true }) },
				{ id: "screen-clear", l10n: "zotero-bridge-screen-clear", label: "清除篩選決定", keywords: ["clear", "清除", "重設", "reset"], run: screen({ clear: true }) },
			] },
		{ id: "dedup", group: "screen", l10n: "zotero-bridge-screen-tools-dedup", label: "找出目前分類中可能重複的文獻",
			features: ["screening"], needs: "collection", menus: ["collection"],
			keywords: ["重複", "去重", "duplicate", "duplicates", "dedup", "deduplicate", ...KW.screening],
			run: eachCollection(c => ZB().screening.dedupCollection(c)) },
		{ id: "prisma", group: "screen", l10n: "zotero-bridge-screen-tools-prisma", label: "產生 PRISMA 流程圖與證據表（目前分類）",
			features: ["screening"], needs: "collection", menus: ["collection"],
			keywords: ["prisma", "prisma 2020", "流程圖", "flow diagram", "flowchart", "證據表", "evidence table", "篩選", "screening", "系統性回顧", "systematic review", "回顧專案", "檢索健康檢查", "search health"],
			run: eachCollection(c => ZB().screening.generateReport(c), undefined, undefined, prismaPlace) },

		// ---------- 5 閱讀與評讀 ----------
		{ id: "sync", group: "read", l10n: "zotero-bridge-menu-sync", label: "同步（沒有 AI 筆記才產生）",
			features: ["sync"], needs: "items", menus: ["item", "collection"],
			keywords: [...KW.sync, "AI 筆記", "ai note", "文獻筆記", "literature note"],
			run: sync({ targets: BOTH, ai: "missing" }) },
		{ id: "sync-no-ai", group: "read", l10n: "zotero-bridge-menu-no-ai", label: "同步但不呼叫 AI（沿用既有 AI 筆記）",
			features: ["sync"], needs: "items", menus: ["item", "collection"],
			keywords: [...KW.sync, "不用 AI", "沒有 AI", "no ai", "without ai", "免費"],
			run: sync({ targets: BOTH, ai: "reuse" }) },
		{ id: "sync-obsidian", group: "read", l10n: "zotero-bridge-menu-obsidian", label: "只同步到 Obsidian",
			features: ["sync"], needs: "items", menus: ["item", "collection"],
			keywords: ["同步", "sync", "obsidian", "vault", "markdown"],
			run: sync({ targets: ["obsidian"], ai: "reuse" }) },
		{ id: "sync-notion", group: "read", l10n: "zotero-bridge-menu-notion", label: "只同步到 Notion",
			features: ["sync"], needs: "items", menus: ["item", "collection"],
			keywords: ["同步", "sync", "notion", "資料庫", "database"],
			run: sync({ targets: ["notion"], ai: "reuse" }) },
		{ id: "status", group: "read", l10n: "zotero-bridge-menu-status", label: "同步閱讀狀態",
			features: ["status"], needs: null, menus: [],
			keywords: ["閱讀狀態", "狀態", "status", "reading status", "待讀", "已讀", "閱讀中", "已引用", "read", "to read"],
			run: () => ZB().status.runPass() },
		// Resuming syncs: hidden while 「同步到 Obsidian／Notion」 is off (discarding stays possible)
		{ id: "resume", group: "read", l10n: "zotero-bridge-menu-resume", label: "繼續未完成的 ZotMax 同步（{ $count } 筆）",
			features: ["sync"], needs: null, menus: [], tools: true,
			when: () => {
				let b = batchStatus();
				return !b.active && b.count > 0;
			},
			args: () => ({ count: batchStatus().count }),
			keywords: ["繼續", "接續", "續傳", "resume", "continue", "未完成", "失敗", "重試", "retry", "同步", "sync"],
			run: () => ZB().main.resumeBatch() },
		{ id: "stop", group: "read", l10n: "zotero-bridge-menu-stop", label: "停止 ZotMax 同步",
			features: [], needs: null, menus: [], tools: true,
			when: () => batchStatus().running,
			keywords: ["停止", "中止", "取消", "stop", "cancel", "同步", "sync"],
			run: () => ZB().main.cancelBatch() },
		{ id: "discard", group: "read", l10n: "zotero-bridge-menu-discard", label: "放棄未完成的 ZotMax 同步",
			features: [], needs: null, menus: [], tools: true,
			when: () => {
				let b = batchStatus();
				return !b.active && !!b.pending;
			},
			keywords: ["放棄", "清除", "discard", "clear", "未完成", "同步", "sync"],
			run: () => ZB().main.discardBatch() },
		{ id: "regenerate", group: "read", l10n: "zotero-bridge-menu-regenerate", label: "重新產生 AI 筆記並同步",
			features: ["aiNotes"], needs: "items", menus: ["item", "collection"],
			keywords: [...KW.ai, "重新產生", "regenerate", "redo", "ai 筆記", "ai note", "文獻筆記", "同步", "sync"],
			run: sync({ targets: BOTH, ai: "regenerate" }) },
		// 網頁版 AI (manual-ai.js): no API key; the prompt is copied, the chat's answer pasted back
		{ id: "manual-ai", group: "read", l10n: "zotero-bridge-cmd-manual-ai", label: "AI 筆記（複製貼上，免 API key）…",
			features: ["aiNotes"], needs: "items", menus: ["item"],
			keywords: [...KW.ai, "免 key", "免費", "free", "no key", "api key", "沒有 key", "複製", "貼上", "copy", "paste", "chatgpt", "gemini",
				"網頁版", "web", "ai 筆記", "ai note", "文獻筆記", "訂閱", "subscription"],
			run: sel => ZB().manualAI.run(sel.items) },
		// Disabled (not hidden) until the user answered every item themselves: blocked() says why
		{ id: "appraisal-coach", group: "read", l10n: "zotero-bridge-cmd-appraisal-coach", label: "評讀陪練：對照 AI",
			features: ["appraisalCoach"], needs: "items", menus: ["item"],
			keywords: [...KW.ai, "評讀陪練", "陪練", "對照", "評讀", "評讀表", "appraisal", "critical appraisal", "coach", "casp", "jbi", "compare", "second opinion", "練習"],
			blocked: sel => ZB().appraisalCoach.blockedReason(firstItem(sel)),
			run: sel => ZB().appraisalCoach.runFromCommand(sel.items) },
		{ id: "appraisal-summary", group: "read", l10n: "zotero-bridge-appraisal-tools-summary", label: "匯出文獻評讀總表（目前分類）",
			features: ["appraisalForm"], needs: "collection", menus: ["collection"],
			keywords: ["評讀", "評讀總表", "評讀表", "appraisal", "critical appraisal", "casp", "jbi", "品質", "quality", "kappa", "一致性", "總表", "summary"],
			// exportCollections says 「請先在左側選取分類。」 when there is none
			run: sel => ZB().appraisalForm.exportCollections(targetCollections(sel)) },
		// GRADE 證據確定性 (grade.js): the rating of the right-clicked collection, else the selected one, else the library
		{ id: "grade", group: "read", l10n: "zotero-bridge-cmd-grade", label: "GRADE 證據確定性（目前分類）…",
			features: ["grade"], needs: null, menus: ["collection"],
			keywords: ["grade", "證據確定性", "證據品質", "certainty", "certainty of evidence", "quality of evidence", "summary of findings", "sof",
				"證據摘要表", "evidence profile", "證據剖面", "系統性回顧", "systematic review", "統合分析", "meta-analysis", "降級", "升級",
				"偏誤風險", "risk of bias", "不一致", "間接", "不精確", "發表偏誤", "評讀表", "多篇"],
			run: sel => ZB().grade.open(sel.surface === "collection" ? sel.collections[0] : sel.collection) },
		// The text selected in the PDF reader (its selection popup has the same as a button)
		{ id: "explain-stats", group: "read", l10n: "zotero-bridge-cmd-explain-stats", label: "解釋所選統計",
			features: ["statsExplainer"], needs: null, menus: [],
			keywords: [...KW.ai, "讀懂統計", "統計", "statistics", "解釋", "explain", "odds ratio", "信賴區間", "confidence interval", "p 值", "p value", "效果量", "effect size", "pdf"],
			run: sel => ZB().statsExplainer.explainCurrentSelection(sel && sel.window) },
		// Like the Tools entries: only while batches are pending
		{ id: "ai-batch-check", group: "read", l10n: "zotero-bridge-menu-ai-batch-check", label: "檢查 AI 批次進度",
			features: [], needs: null, menus: [], tools: true,
			when: () => aiBatches().length > 0,
			keywords: [...KW.ai, "批次", "batch", "進度", "progress", "檢查", "check", "status"],
			run: () => ZB().aiBatch.check({ manual: true }) },
		{ id: "ai-batch-cancel", group: "read", l10n: "zotero-bridge-menu-ai-batch-cancel", label: "取消 AI 批次",
			features: [], needs: null, menus: [], tools: true,
			when: () => aiBatches().some(b => b.status !== "ended"),
			keywords: [...KW.ai, "批次", "batch", "取消", "cancel", "停止", "stop"],
			run: () => ZB().aiBatch.cancelAll() },
		// 整理 vault 資料夾 (vault-layout.js): the flat layout moved to 10 文獻/<collection> and the numbered folders
		{ id: "vault-layout", group: "read", l10n: "zotero-bridge-cmd-vault-layout", label: "整理 Obsidian 資料夾結構…",
			features: [], needs: null, menus: [],
			keywords: ["整理", "資料夾", "folder", "folders", "vault", "obsidian", "結構", "structure", "搬移", "move",
				"reorganize", "首頁", "migrate", "遷移", "layout"],
			run: () => ZB().vaultLayout.run() },

		// ---------- 6 寫作 ----------
		// 草稿綜整健檢 (draft-check.js): a draft in 40 寫作 or pasted text; the draft itself is never written
		{ id: "draft-check", group: "write", l10n: "zotero-bridge-cmd-draft-check", label: "檢查我的草稿（草稿綜整健檢）…",
			features: ["draftCheck"], needs: null, menus: [],
			keywords: ["草稿", "健檢", "檢查", "綜整", "draft", "check", "文獻探討", "literature review", "逐篇摘要", "引用", "citation", "apa", "pandoc", "word"],
			run: sel => ZB().draftCheck.open(sel && sel.window) },
		// 缺口論證卡 (gap-cards.js): the arguable gaps of the selected collection's topic
		{ id: "gap-card", group: "write", l10n: "zotero-bridge-cmd-gap-card", label: "缺口論證卡（目前分類）…",
			features: ["gapCards"], needs: null, menus: ["collection"],
			keywords: ["缺口", "研究缺口", "gap", "research gap", "論證", "證據缺口地圖", "漏找", "pubmed", "為什麼重要"],
			run: sel => ZB().gapCards.open(targetCollections(sel)[0] || null, sel && sel.window) },
		{ id: "progress-report", group: "write", l10n: "zotero-bridge-menu-progress-report", label: "產生進度報告（給指導教授）",
			features: ["progressReport"], needs: null, menus: [],
			keywords: ["進度", "進度報告", "progress", "progress report", "指導教授", "advisor", "supervisor", "meeting", "會議", "meeting notes", "想問老師", "候選問題", "決定", "卡關"],
			run: () => ZB().progressReport.run() },
		// 指導教授會議 (advisor.js): the append-only decision log and the defense question bank, both in 40 寫作
		{ id: "decision-log", group: "write", l10n: "zotero-bridge-cmd-decision-log", label: "決策紀錄：新增一筆…",
			features: ["advisorMeeting"], needs: null, menus: [],
			keywords: ["決策紀錄", "決定", "decision", "decision log", "指導教授", "advisor", "方法章", "計畫偏離", "deviation", "年份限制", "語言限制"],
			run: sel => ZB().advisor.addDecision(sel && sel.window) },
		{ id: "defense-bank", group: "write", l10n: "zotero-bridge-cmd-defense-bank", label: "口試問題庫：更新「口試準備」",
			features: ["advisorMeeting"], needs: null, menus: [],
			keywords: ["口試", "口試準備", "問題庫", "defense", "viva", "oral exam", "委員", "prisma-s", "grade", "casp"],
			run: () => ZB().advisor.updateDefense() },
		// The writing commands bring their own messages (「…至少需要 2 篇文獻。」)
		{ id: "synthesis", group: "write", l10n: "zotero-bridge-menu-synthesis", label: "產生文獻比較表（AI）",
			features: ["synthesis"], needs: "itemsOrCollection", menus: ["item", "collection"],
			keywords: [...KW.ai, "比較表", "文獻比較", "synthesis", "comparison", "matrix", "table", "研究缺口", "gap", "主題整理", "themes"],
			run: (sel) => {
				let t = writingTarget(sel);
				return ZB().main.runSynthesis(t.items, t.scope);
			} },
		{ id: "review-draft", group: "write", l10n: "zotero-bridge-menu-review-draft", label: "產生文獻探討草稿（AI）",
			features: ["reviewDraft"], needs: "itemsOrCollection", menus: ["item", "collection"],
			keywords: [...KW.ai, "文獻探討", "文獻回顧", "第二章", "literature review", "review draft", "草稿", "draft", "論文", "thesis", "chapter 2"],
			run: (sel) => {
				let t = writingTarget(sel);
				return ZB().reviewDraft.run(t.items, t.scope, t.context);
			} },
		// PICO 表 (pico.js): the selected items, else the selected collection; the collection's card and screening apply
		{ id: "pico-table", group: "write", l10n: "zotero-bridge-cmd-pico-table", label: "匯出 PICO 表（選取項目或分類）…",
			features: ["pico"], needs: "itemsOrCollection", menus: ["item", "collection"],
			keywords: ["pico", "pico 表", "pico table", "證據表", "evidence table", "匯出", "export", "word", "csv", "表格", "table",
				"族群", "介入", "對照", "結果", "主要結果", "證據等級", "evidence level", "實證", "ebp", "實證報告"],
			run: (sel) => {
				let t = writingTarget(sel);
				let name = sel.surface === "collection" ? t.scope.label : t.scope.collection ? (t.scope.collection.name || "") : "";
				return ZB().pico.exportTable(t.items, { name, collection: t.scope.collection || sel.collection || null });
			} },
		{ id: "bibliography", group: "write", l10n: "zotero-bridge-menu-export-library", label: "匯出參考文獻到 Obsidian",
			features: ["bibliography"], needs: null, menus: [],
			keywords: ["參考文獻", "references", "references.json", "bibliography", "csl", "json", "bibtex", "bib", "pandoc", "citekey", "匯出", "export", "引用", "citation", "apa"],
			run: () => ZB().bibliography.exportLibrary() },
		{ id: "export-collection", group: "write", l10n: "zotero-bridge-cmd-export-collection", label: "匯出目前分類的參考文獻",
			features: ["bibliography"], needs: "collection", menus: ["collection"],
			keywords: ["參考文獻", "references", "bibliography", "csl", "json", "bibtex", "bib", "pandoc", "citekey", "匯出", "export", "引用", "citation"],
			run: async (sel) => {
				let cols = targetCollections(sel);
				if (!cols.length) {
					notify(NEED_COLLECTION);
					return null;
				}
				return ZB().bibliography.exportCollections(cols);
			} },
		// Word 中文 APA 樣式 (word-style.js): the CSL styles for the Zotero Word plugin
		{ id: "word-style", group: "write", l10n: "zotero-bridge-cmd-word-style", label: "安裝 Word 中文 APA 樣式",
			features: ["apaZh"], needs: null, menus: [],
			keywords: ["word", "apa", "中文 apa", "引用", "citation", "citation style", "樣式", "style", "csl", "參考文獻", "bibliography",
				"等", "et al", "中英混排", "libreoffice", "文書處理"],
			run: () => ZB().wordStyle.runFromMenu() },
		{ id: "dashboard", group: "write", l10n: "zotero-bridge-menu-dashboard", label: "更新研究儀表板",
			features: ["dashboard"], needs: null, menus: [],
			keywords: ["儀表板", "dashboard", "進度", "progress", "待讀", "統計", "statistics", "obsidian"],
			run: () => ZB().dashboard.runFromMenu() },
		// 星球與島嶼 (planet.js): the selected collection's planet, or the planet the collection is an island of
		{ id: "planet-map", group: "write", l10n: "zotero-bridge-cmd-planet-map", label: "開啟群島地圖（目前分類）",
			features: ["planetMap"], needs: null, menus: ["collection"],
			keywords: ["星球", "島嶼", "群島", "地圖", "planet", "island", "map", "開發度", "進度", "缺口", "子分類", "obsidian"],
			run: sel => ZB().planet.openForCollection(targetCollections(sel)[0] || null) },
		// 建造星球 (planet-build.js): a topic's papers grouped into sub-collections (islands); undo while there is a record
		{ id: "planet-build", group: "write", l10n: "zotero-bridge-cmd-planet-build", label: "建造星球：把這個分類分成島（目前分類）…",
			features: ["dashboard"], needs: null, menus: ["collection"],
			keywords: ["星球", "島嶼", "建造", "分島", "子分類", "planet", "island", "build", "分類", "主題", "子題"],
			run: sel => ZB().planetBuild.run(targetCollections(sel)[0] || null) },
		{ id: "planet-build-undo", group: "write", l10n: "zotero-bridge-cmd-planet-build-undo", label: "復原上次建造星球",
			features: ["dashboard"], needs: null, menus: [],
			when: () => !!ZB().planetBuild.readLast(),
			keywords: ["復原", "還原", "undo", "星球", "建造", "子分類"],
			run: () => ZB().planetBuild.undoLast() },
		{ id: "concepts", group: "write", l10n: "zotero-bridge-menu-concepts-update", label: "更新概念卡片",
			features: ["concepts"], needs: null, menus: [],
			keywords: ["概念", "概念卡片", "concept", "concepts", "卡片", "card", "索引", "index", "mesh", "wikilink"],
			run: () => ZB().concepts.runFromMenu() },
	];

	/**
	 * 研究專案頁… (project.js): outside the stages, right under 快速指令… in the toolbar menu, first in the
	 * collection menu's 「ZotMax ▸」 and first in 快速指令 (group "project"). The selected (or right-clicked)
	 * collection; without one the window opens the last project or a picker.
	 */
	const PROJECT = { id: "project", l10n: "zotero-bridge-cmd-project", label: "研究專案頁…", features: ["projectPage"], needs: null, menus: [],
		keywords: ["研究專案", "專案頁", "專案", "project", "進度", "六個階段", "下一步", "儀表板", "dashboard", "主題頁", "topic", "星球", "planet", "地圖"],
		run: sel => ZB().project.open(targetCollections(sel || {})[0] || null, sel && sel.window) };

	/** Outside the groups: the first and the last entry of the toolbar menu, and the Tools menu. */
	const PALETTE = { id: "palette", l10n: "zotero-bridge-cmd-palette", label: "快速指令…", toolsL10n: "zotero-bridge-menu-palette",
		toolsLabel: "ZotMax 快速指令…", features: [], needs: null, menus: [],
		keywords: ["快速指令", "指令", "command", "palette", "搜尋功能"],
		run: sel => ZB().palette.open(sel && sel.window) };
	const SETTINGS = { id: "settings", l10n: "zotero-bridge-toolbar-settings", label: "設定…", toolsL10n: "zotero-bridge-menu-settings",
		toolsLabel: "ZotMax 設定…", features: [], needs: null, menus: [],
		keywords: ["設定", "偏好", "settings", "preferences", "options"],
		run: () => openSettings() };
	/**
	 * 開始使用 ZotMax… (setup.js; 設定精靈… before 1.5.0, still found by that name): never switched off, so a new
	 * user can always get back to it. In the toolbar menu next to 設定… (first of all until there is a first note,
	 * toolbar.js), in 快速指令 at the top of the 設定 group.
	 */
	const SETUP = { id: "setup-wizard", l10n: "zotero-bridge-cmd-setup-wizard", label: "開始使用 ZotMax…", features: [], needs: null, menus: [],
		keywords: ["設定精靈", "精靈", "首次設定", "第一次", "入門", "開始使用", "setup", "wizard", "onboarding", "getting started", "first run"],
		run: sel => ZB().setup.open(sel && sel.window, { screen: "auto" }) };
	/**
	 * 回報問題… and 試用回饋… (report.js): never switched off, like 開始使用 ZotMax…. In the toolbar menu above
	 * it, in 快速指令's 設定 group right after it, and at the foot of 設定 → 功能.
	 */
	const REPORT = { id: "report-issue", l10n: "zotero-bridge-cmd-report-issue", label: "回報問題…", features: [], needs: null, menus: [],
		keywords: ["回報問題", "回報", "問題", "錯誤", "壞掉", "當掉", "bug", "report", "issue", "error", "github", "help"],
		run: sel => ZB().report.reportIssue(sel && sel.window) };
	const FEEDBACK = { id: "trial-feedback", l10n: "zotero-bridge-cmd-trial-feedback", label: "試用回饋…", features: [], needs: null, menus: [],
		keywords: ["試用回饋", "試用", "回饋", "意見", "問卷", "建議", "feedback", "trial", "survey", "github"],
		run: sel => ZB().report.trialFeedback(sel && sel.window) };
	const HELP = [REPORT, FEEDBACK];

	/**
	 * Settings destinations (快速指令 results 「設定：…」): the sections of the settings pane by their
	 * stable IDs (the pane's data-zb-section; "sync" is the 同步 tab); features: the switches that
	 * show the section (any of them).
	 */
	const SECTIONS = [
		{ id: "features", label: "功能", features: [], keywords: ["功能", "開關", "features", "switch", "身分", "identity", "研究生論文", "臨床", "ebp", "完整",
			"進階", "advanced", "toolbar", "工具列"] },
		{ id: "sync", label: "同步", features: ["sync"], keywords: ["同步", "sync", "筆記", "notes"] },
		{ id: "obsidian", label: "筆記資料夾", features: ["sync"], keywords: ["obsidian", "vault", "資料夾", "folder", "檔名", "filename", "base",
			"筆記資料夾", "一般資料夾", "沒有 obsidian", "markdown", "notes folder"] },
		{ id: "notion", label: "Notion", features: ["sync", "screening", "progressReport", "synthesis"], keywords: ["notion", "token", "資料庫", "database", "欄位", "columns"] },
		{ id: "routing", label: "分流規則", features: ["sync"], keywords: ["分流", "規則", "routing", "rules", "文獻庫", "library"] },
		{ id: "autosync", label: "自動同步", features: ["sync"], keywords: ["自動同步", "auto sync", "automatic", "自動"] },
		{ id: "status", label: "閱讀狀態", features: ["status"], keywords: ["閱讀狀態", "status", "待讀", "已讀"] },
		{ id: "apaZh", label: "中文 APA", features: ["apaZh"], keywords: ["apa", "中文", "chinese", "引用格式", "citation style"] },
		{ id: "bibliography", label: "參考文獻檔", features: ["bibliography"], keywords: ["參考文獻", "references", "bibtex", "csl", "pandoc"] },
		// 同義詞表: always shown (the aliases are read whatever the switch says); the concept-card options inside follow it
		{ id: "concepts", label: "同義詞表", l10n: "zotero-bridge-synonyms-heading", features: [],
			keywords: ["同義詞表", "同義詞", "synonyms", "synonym", "thesaurus", "別名", "概念", "concept", "卡片"] },
		{ id: "fulltext", label: "全文筆記", features: ["fullTextMarkdown"], keywords: ["全文", "full text", "markdown", "markitdown", "pdf"] },
		{ id: "colors", label: "劃線顏色與意義", features: ["sync"], keywords: ["顏色", "劃線", "highlight", "color", "colour", "annotation", "標註"] },
		{ id: "classify", label: "文獻自動分類", features: ["autoClassify"], keywords: ["分類", "classify", "規則", "rules", "主題", "topics", "pico"] },
		{ id: "topicWizard", label: "研究主題精靈", features: ["topicWizard"], keywords: ["研究主題", "精靈", "wizard", "關鍵字", "mesh", "每日機器人"] },
		{ id: "searchLinks", label: "醫學文獻快速搜尋", features: ["searchLinks"], keywords: ["搜尋", "search", "資料庫", "database", "ezproxy", "proxy", "mesh"] },
		{ id: "ncbi", label: "NCBI（PubMed）連線", features: ["pubmedWatch", "searchLinks", "topicBot"], keywords: ["ncbi", "pubmed", "api key", "email", "e-utilities"] },
		{ id: "pubmedWatch", label: "PubMed 新文獻追蹤", features: ["pubmedWatch"], keywords: ["pubmed", "追蹤", "watch", "新文獻", "檢索式"] },
		{ id: "citationChase", label: "引文追蹤", features: ["citationChase"], keywords: ["引文追蹤", "citation", "openalex"] },
		{ id: "topicBot", label: "主題搜尋機器人", features: ["topicBot"], keywords: ["搜尋機器人", "機器人", "bot", "alert", "自動搜尋", "新文獻"] },
		{ id: "searchLog", label: "檢索日誌", features: ["searchLog"], keywords: ["檢索日誌", "search log", "prisma-s", "記一筆"] },
		{ id: "searchValidation", label: "檢索驗證", features: ["searchValidation"], keywords: ["檢索驗證", "回收率", "benchmark", "recall", "基準文獻"] },
		{ id: "screening", label: "篩選", features: ["screening"], keywords: ["篩選", "screening", "prisma", "排除原因", "exclusion reasons", "檢索健康檢查", "search health", "停止理由"] },
		{ id: "retraction", label: "撤稿提醒", features: ["retraction"], keywords: ["撤稿", "retraction", "retracted", "retraction watch"] },
		{ id: "pico", label: "PICO", features: ["pico"], keywords: ["pico", "picot", "問題卡", "pico 表", "證據表", "evidence table", "臨床問題", "clinical question", "word", "csv"] },
		{ id: "ai", label: "AI 服務", features: ["aiNotes", "aiBatch", "synthesis", "reviewDraft", "progressReport"],
			keywords: ["ai", "api key", "claude", "openai", "anthropic", "模型", "model", "提示詞", "prompt"] },
		{ id: "usage", label: "本月 AI 用量", features: ["aiNotes", "aiBatch", "synthesis", "reviewDraft", "progressReport"],
			keywords: ["用量", "費用", "usage", "cost", "token", "花費"] },
		{ id: "advisor", label: "指導教授會議", features: ["advisorMeeting"], keywords: ["指導教授", "想問老師", "決策紀錄", "口試", "今天先做這件", "advisor"] },
		{ id: "draftCheck", label: "草稿綜整健檢", features: ["draftCheck"], keywords: ["草稿", "健檢", "綜整", "draft check", "引用"] },
		{ id: "gapCards", label: "缺口論證卡", features: ["gapCards"], keywords: ["缺口", "論證", "gap", "漏找"] },
	];
	for (let s of SECTIONS) {
		// aiBatch → ai-batch, pubmedWatch → pubmed-watch (unless the section names its own message)
		s.l10n = s.l10n || `zotero-bridge-section-${s.id.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`;
	}

	const BY_ID = new Map();
	for (let c of [...COMMANDS, PROJECT, PALETTE, SETTINGS, SETUP, ...HELP]) {
		c.features = c.features || [];
		c.menus = c.menus || [];
		BY_ID.set(c.id, c);
		for (let v of c.variants || []) {
			if (v.separator) continue;
			v.parent = c;
			BY_ID.set(v.id, v);
		}
	}

	function get(id) {
		return BY_ID.get(id) || null;
	}

	function commandOf(entry) {
		return (entry && entry.parent) || entry;
	}

	// ---------- gating ----------

	/** On while any of its switches is on (none: always), like features.gateMenus. */
	function featureOn(entry) {
		let features = commandOf(entry).features;
		if (!features.length) return true;
		let F = ZB() && ZB().features;
		return !F || features.some(id => F.isEnabled(id));
	}

	/** The switch to turn on so a switched-off entry works (its own, else what it requires). */
	function featureToTurnOn(features) {
		let F = ZB() && ZB().features;
		if (!F || !features.length || features.some(id => F.isEnabled(id))) return null;
		let walk = (id, seen) => {
			if (seen.has(id)) return null;
			seen.add(id);
			if (!F.rawValue(id)) return id;
			for (let r of F.get(id).requires) {
				if (!F.isEnabled(r)) return walk(r, seen) || r;
			}
			return null;
		};
		return walk(features[0], new Set()) || features[0];
	}

	/** Shown right now (toolbar, palette): its switch is on and its condition holds. Never throws. */
	function isVisible(entry) {
		try {
			let c = commandOf(entry);
			return featureOn(c) && (!c.when || !!c.when());
		}
		catch (e) {
			if (typeof Zotero !== "undefined") Zotero.logError(e);
			return false;
		}
	}

	/** Shown in a right-click menu with this selection. */
	function isVisibleIn(entry, sel) {
		let c = commandOf(entry);
		if (!isVisible(c)) return false;
		try {
			return !c.menuWhen || !!c.menuWhen(sel);
		}
		catch (e) {
			Zotero.logError(e);
			return false;
		}
	}

	/** Has what it acts on in this selection. */
	function hasTarget(needs, sel) {
		if (!needs) return true;
		let items = regular(sel).length > 0;
		let collection = !!(sel.collection || (sel.collections && sel.collections.length));
		if (needs === "items") return items;
		if (needs === "collection") return collection;
		return items || collection;
	}

	/**
	 * Can it run right now? { ok } or { ok: false, reason: "off", feature } (switched off: which
	 * switch to turn on) or { ok: false, reason: "items" | "collection" | "itemsOrCollection" }.
	 */
	function availability(entry, sel) {
		let c = commandOf(entry);
		let feature = featureToTurnOn(c.features);
		if (feature) return { ok: false, reason: "off", feature };
		if (!hasTarget(c.needs, sel || {}) && !(SYNCS.has(c.id) && barePDFs(sel || {}))) return { ok: false, reason: c.needs };
		return { ok: true };
	}

	/** Commands of a group that appear on a surface: "toolbar"/"palette" (all), "item", "collection". */
	function groupCommands(groupID, surface) {
		return COMMANDS.filter(c => c.group === groupID && (surface === "toolbar" || surface === "palette" || c.menus.includes(surface)));
	}

	/**
	 * The entries of a command with variants for a selection: static ones as they are, list ones
	 * expanded ({ id, l10n, args, label, run, variant }); separators as { separator: true }.
	 */
	function variantEntries(cmd, sel) {
		let out = [];
		for (let v of cmd.variants || []) {
			if (v.separator) {
				out.push({ separator: true });
				continue;
			}
			if (!v.list) {
				out.push({ id: v.id, l10n: v.l10n, label: v.label, args: null, run: v.run, variant: v });
				continue;
			}
			let list = [];
			try {
				list = v.list(sel).slice(0, v.max);
			}
			catch (e) {
				Zotero.logError(e);
			}
			for (let leaf of list) {
				out.push({ id: `${v.id}:${leaf.key}`, l10n: v.l10n, label: fillLabel(v.label, leaf.args), args: leaf.args || null, run: leaf.run, variant: v });
			}
		}
		return out;
	}

	function fillLabel(text, args) {
		return String(text).replace(/\{ \$(\w+) \}/g, (m, k) => (args && args[k] !== undefined ? String(args[k]) : m));
	}

	// ---------- running ----------

	/**
	 * Run a command or variant on a selection (default: the main window's); errors are logged, never
	 * thrown at the menu. Returns the command's promise. Whether it may run (switch, condition) is the
	 * surface's decision: the toolbar and the menus only show what applies, the palette checks first.
	 */
	function execute(entryOrID, sel) {
		let entry = typeof entryOrID === "string" ? get(entryOrID) : entryOrID;
		if (!entry || typeof entry.run !== "function") {
			Zotero.logError(new Error(`ZotMax: no command ${entryOrID && (entryOrID.id || entryOrID)}`));
			return Promise.resolve(null);
		}
		sel = sel || fromWindow(null, "toolbar");
		// Started right away, like the menu entries before: work a command queues keeps its place
		try {
			return Promise.resolve(entry.run(sel)).catch((e) => {
				Zotero.logError(e);
				return null;
			});
		}
		catch (e) {
			Zotero.logError(e);
			return Promise.resolve(null);
		}
	}

	const PENDING_SECTION_PREF = "extensions.zotero-bridge.prefs.pendingSection";

	/**
	 * Open Zotero's settings at the ZotMax pane, at a section (or tab) when one is named: the
	 * pane reads prefs.pendingSection when it loads, while it is open and when it is shown again, and
	 * sends a switched-off section to its switch on 功能. Returns the settings window.
	 */
	function openSettings(sectionID) {
		if (sectionID) Zotero.Prefs.set(PENDING_SECTION_PREF, sectionID, true);
		return Zotero.Utilities.Internal.openPreferences(PANE_ID);
	}

	// ---------- 快速指令: the palette's entries and search ----------

	/**
	 * Everything the palette offers for a selection: 研究專案頁…, the commands (variants as their own results,
	 * labelled 「parent › variant」), then 開始使用 ZotMax… and the settings destinations. Conditional commands appear only while
	 * their condition holds; switched-off ones appear with the reason, so they can be found.
	 * Entry: { id, kind, group, l10n, args, label, parentL10n, parentLabel, keywords, availability, run, section, name }.
	 */
	function paletteEntries(sel) {
		let out = [];
		// 研究專案頁… first, in its own group; switched off it shows with the reason like the others
		out.push({ id: PROJECT.id, kind: "command", group: "project", l10n: PROJECT.l10n, args: null, label: PROJECT.label,
			keywords: PROJECT.keywords, availability: availability(PROJECT, sel), command: PROJECT, run: PROJECT.run });
		for (let g of GROUPS) {
			for (let c of groupCommands(g.id, "palette")) {
				let when = true;
				try {
					when = !c.when || !!c.when();
				}
				catch (e) {
					when = false;
				}
				if (!when) continue;
				let avail = availability(c, sel);
				let base = { kind: "command", group: g.id, keywords: c.keywords || [], availability: avail, command: c };
				if (!c.variants) {
					out.push(Object.assign({}, base, { id: c.id, l10n: c.l10n, args: c.args ? safeArgs(c) : null, label: c.label, run: c.run }));
					continue;
				}
				let leaves = avail.ok ? variantEntries(c, sel).filter(v => !v.separator) : [];
				if (!leaves.length) {
					// Nothing to pick yet (switched off, nothing selected): the command itself, with the reason
					out.push(Object.assign({}, base, { id: c.id, l10n: c.l10n, args: null, label: c.label, run: null }));
					continue;
				}
				for (let leaf of leaves) {
					out.push(Object.assign({}, base, {
						id: leaf.id, l10n: leaf.l10n, args: leaf.args, label: leaf.label, run: leaf.run,
						parentL10n: c.l10n, parentLabel: c.label,
						keywords: [...(c.keywords || []), ...((leaf.variant && leaf.variant.keywords) || [])],
					}));
				}
			}
		}
		// 開始使用 ZotMax… first in the 設定 group: always runnable
		out.push({ id: SETUP.id, kind: "command", group: "settings", l10n: SETUP.l10n, args: null, label: SETUP.label,
			keywords: SETUP.keywords, availability: { ok: true }, command: SETUP, run: SETUP.run });
		// Then 回報問題… and 試用回饋…: always runnable
		for (let c of HELP) {
			out.push({ id: c.id, kind: "command", group: "settings", l10n: c.l10n, args: null, label: c.label,
				keywords: c.keywords, availability: { ok: true }, command: c, run: c.run });
		}
		for (let s of SECTIONS) {
			let feature = featureToTurnOn(s.features);
			out.push({
				id: `settings:${s.id}`, kind: "settings", group: "settings", section: s.id, l10n: s.l10n, args: null,
				label: `設定：${s.label}`, name: s.label,
				keywords: [...s.keywords, "設定", "settings"],
				availability: feature ? { ok: false, reason: "off", feature } : { ok: true },
				run: () => openSettings(s.id),
			});
		}
		return out;
	}

	function safeArgs(c) {
		try {
			return c.args();
		}
		catch (e) {
			return null;
		}
	}

	/** Case-, width- and space-insensitive text: NFKC folds full-width letters and punctuation. */
	function normalize(s) {
		// Fluent wraps arguments in bidi isolation marks
		return String(s || "").normalize("NFKC").replace(/[\u2068\u2069]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
	}

	/** Characters of `term` in order inside `text`: a score from the tightness of the match, else 0. */
	function subsequence(term, text) {
		let start = -1;
		let pos = -1;
		for (let ch of term) {
			pos = text.indexOf(ch, pos + 1);
			if (pos === -1) return 0;
			if (start === -1) start = pos;
		}
		let span = pos - start + 1;
		return 10 + Math.round(20 * term.length / span);
	}

	function termScore(term, text) {
		if (!text) return 0;
		if (text === term) return 100;
		if (text.startsWith(term)) return 80;
		let i = text.indexOf(term);
		if (i > 0) return /[\s(（:：/／›・,，、-]/.test(text[i - 1]) ? 70 : 60;
		return term.length > 1 ? subsequence(term, text) : 0;
	}

	/**
	 * Rank entries for a query. texts(entry) gives what to match: { label, keywords, group } (already
	 * localized where Fluent is available). Every word of the query has to match somewhere (label
	 * counts most, then keywords, then the group); a label the query covers more of ranks higher, a
	 * settings destination a little lower than a command, a switched-off command a little lower than one
	 * that can run (so 「問題」 finds 回報問題… before a switched-off PICO 問題卡); ties keep the catalog
	 * order. An empty query keeps everything in catalog order.
	 */
	function search(entries, query, texts = e => ({ label: e.label, keywords: e.keywords, group: "" })) {
		let terms = normalize(query).split(" ").filter(Boolean);
		if (!terms.length) return entries.slice();
		let scored = [];
		entries.forEach((entry, index) => {
			let t = texts(entry);
			let label = normalize(t.label);
			let keywords = (t.keywords || []).map(normalize);
			let group = normalize(t.group);
			let total = 0;
			let covered = 0;
			for (let term of terms) {
				let best = Math.max(
					termScore(term, label) * 3,
					...keywords.map(k => termScore(term, k) * 2),
					termScore(term, group),
				);
				if (!best) return;
				total += best;
				if (label.includes(term)) covered += term.length;
			}
			total += label ? Math.round(20 * covered / label.length) : 0;
			if (entry.kind === "settings") total *= 0.9;
			let off = entry.availability && entry.availability.reason === "off" ? 1 : 0;
			if (off) total *= 0.95;
			scored.push({ entry, total, off, index });
		});
		scored.sort((a, b) => b.total - a.total || a.off - b.off || a.index - b.index);
		return scored.map(s => s.entry);
	}

	return {
		PANE_ID, GROUPS, COMMANDS, PROJECT, PALETTE, SETTINGS, SETUP, REPORT, FEEDBACK, HELP, SECTIONS, NEED_ITEMS, NEED_COLLECTION, NEED_REVIEW_COLLECTION,
		get, groupCommands, variantEntries, fillLabel,
		fromContext, fromWindow, writingTarget, actionItems,
		featureOn, featureToTurnOn, isVisible, isVisibleIn, availability, hasTarget,
		execute, openSettings, PENDING_SECTION_PREF,
		paletteEntries, normalize, search,
	};
});
