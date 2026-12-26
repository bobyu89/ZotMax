/*
 * ZotMax — feature switches and identities.
 *
 * Every feature has one on/off pref. Features that already had an enable pref keep it as the single
 * source of truth (llm.enabled, status.enabled, apaZh.enabled, llm.batchAPI, images.export,
 * dashboard.planet); the others use extensions.zotero-bridge.feature.<id>. An identity is a set of
 * switch values (and, in toolbar.js, a toolbar layout); choosing one applies both:
 *
 *   graduate  🎓 研究生論文 (new installs): the thesis workflow on, the optional features (AI review
 *             draft, auto-classify, AI key sentences, 讀懂統計, the planet map, weekly quests) off
 *   clinical  🩺 臨床 EBP 報告: PICO, quick search, the search log, screening, appraisal, AI notes, the
 *             PICO table and Chinese APA; the daily bot, the writing tools and the optional ones off
 *   complete  ⚙️ 完整: everything on
 *
 * The stored identity (features.identity) is what the user chose; turning single switches later never
 * changes it, the settings pane says how the switches differ from it. Gating is live: menus hide
 * through onShowing (gateMenus), background work checks isEnabled() each time.
 *
 * Features are grouped by the six research stages (GROUPS, plus 介面). A feature may be folded under a
 * host of the same stage (shown as an option under it in the 進階 list) and may be optional (選用).
 *
 * Existing installs keep their behaviour: migrate() runs once per version at startup. Steps 1–12
 * replay what 0.43.0 did, on the switch table as 0.43.0 shipped it (V12_SWITCHES), so a profile that
 * skipped versions ends where 0.43.0 would have left it. Step 13 (0.44.0) pins every pref whose default
 * changed to its old default, so no switch changes its effective value, maps the profile to the closest
 * identity and asks for the one-time notice. Step 14 (1.0.0) writes the new 研究專案頁 switch on and pins
 * the notes place to Obsidian where a vault is set. Step 15 (1.4.0) writes the new 證據摘記與下一步 switch off, so
 * nothing on their screen changes. A fresh profile gets nothing written.
 *
 * Pure catalog + functions over a prefs accessor, so Node tests can require this file.
 */
(function (root, factory) {
	const api = factory(root);
	if (typeof module === "object" && module.exports) {
		module.exports = api;
	}
	else {
		(root.ZB = root.ZB || {}).features = api;
	}
})(this, function (scope) {
	const PREF = "extensions.zotero-bridge.";
	// Bumped when a later version needs another one-time migration (see MIGRATIONS)
	const MIGRATION_PREF = "features.version";
	const MIGRATION_VERSION = 15;
	// The identity the user chose (a string; invalid or empty = graduate) and the one-time upgrade
	// notice of 0.44.0 ("" nothing to show, "pending" show it once, "done" shown or answered)
	const IDENTITY_PREF = "features.identity";
	const NOTICE_PREF = "features.identityNotice";
	// Where Markdown goes (main.js vaultSettings): "obsidian" (a vault) or "folder" (a plain folder); the
	// path is obsidian.vaultPath either way. Step 14 pins it for existing profiles with a vault
	const NOTES_APP_PREF = "notes.app";

	/** The six research stages (commands.js has the same six), then 介面 for the switches only. */
	const GROUPS = [
		{ id: "question", label: "1 研究問題", l10n: "zotero-bridge-stage-question" },
		{ id: "search", label: "2 檢索", l10n: "zotero-bridge-stage-search" },
		{ id: "inbox", label: "3 每日新文獻", l10n: "zotero-bridge-stage-inbox" },
		{ id: "screen", label: "4 篩選", l10n: "zotero-bridge-stage-screen" },
		{ id: "read", label: "5 閱讀與評讀", l10n: "zotero-bridge-stage-read" },
		{ id: "write", label: "6 寫作", l10n: "zotero-bridge-stage-write" },
		{ id: "base", label: "介面", l10n: "zotero-bridge-feature-group-base" },
	];

	const IDENTITIES = {
		graduate: {
			icon: "🎓",
			label: "研究生論文",
			desc: "寫碩博士論文：研究主題精靈、PICO、檢索與引文追蹤、每日新文獻、篩選與 PRISMA、AI 筆記與評讀、證據摘記、GRADE、草稿健檢和進度報告都打開；AI 寫的文獻探討草稿、自動分類、群島地圖等選用功能先關著。",
			l10n: "zotero-bridge-identity-graduate",
		},
		clinical: {
			icon: "🩺",
			label: "臨床 EBP 報告",
			desc: "寫實證讀書報告、案例分析或臨床 EBP 報告：PICO 問題卡、醫學文獻快速搜尋（6S）、檢索日誌、篩選、評讀表與評讀陪練、AI 筆記、PICO 表和中文 APA；每日機器人、寫作工具和選用功能先關著。",
			l10n: "zotero-bridge-identity-clinical",
		},
		complete: {
			icon: "⚙️",
			label: "完整",
			desc: "全部打開，包括選用功能（AI 文獻探討草稿、自動分類、AI 標重點、讀懂統計、群島地圖、每週任務），也可以逐項開關。",
			l10n: "zotero-bridge-identity-complete",
		},
	};
	const IDENTITY_ORDER = ["graduate", "clinical", "complete"];

	// identities: [graduate, clinical, complete]
	const G = [true, false, true];
	const GC = [true, true, true];
	const X = [false, false, true];

	/**
	 * The catalog, by stage. pref: key under extensions.zotero-bridge. (reused = it existed before the
	 * switches); identities: value per identity; usesAI: calls an AI API (costs money); usesNetwork:
	 * connects to the internet; requires: features that must be on as well; folded: the host it is
	 * shown under in the 進階 list (same stage); optional: tagged 選用; since: the features.version that
	 * added the switch (1 when absent).
	 */
	const FEATURES = [
		// 1 研究問題
		// The one entry from a research topic to a daily PubMed bot; it reuses the PICO card, so it needs that switch
		{ id: "topicWizard", group: "question", pref: "feature.topicWizard", identities: G, usesNetwork: true, requires: ["pico"], since: 12,
			label: "研究主題精靈",
			desc: "從一個研究主題走到每日 PubMed 機器人：關鍵字可以來自任一 AI 的回答（ZotMax 給固定格式的提示詞，免 API key）、已設定的 AI 或你自己輸入，全部預設不勾；勾選的英文詞到 NLM 查證 MeSH，組成 PubMed 檢索式、測筆數和檢索式體檢，再建立這個分類的每日機器人，紀錄寫進 PICO 問題卡和檢索日誌。AI 只建議關鍵字，文獻一律來自 PubMed。查 MeSH 和筆數會連到 NCBI；只有你按「請已設定的 AI 建議」時才呼叫 AI。" },
		{ id: "pico", group: "question", pref: "feature.pico", identities: GC, since: 6,
			label: "PICO 問題卡與 PICO 表",
			desc: "替每個研究專案（分類）寫一張 PICO 問題卡：引導問題幫你收斂，檢索式帶到資料庫，問題由你寫；檢索詞表把 P、I、O 的中文詞、英文自由詞、MeSH 和 CINAHL 主題詞排成表，你勾選的詞才會進 PubMed、CINAHL 和華藝檢索式，也能匯出方法章關鍵字表（「查 MeSH」要開著醫學資料庫搜尋連結，會連到 NCBI）。再把選取的文獻整理成 PICO 表（P、I、C、O、主要結果、證據等級、評讀；Markdown、CSV、可貼進 Word），AI 初填的值會標明，核對由你做。不呼叫 AI。" },
		// 2 檢索
		{ id: "searchLinks", group: "search", pref: "feature.searchLinks", identities: GC, usesNetwork: true,
			label: "醫學資料庫搜尋連結",
			desc: "把題目、MeSH、PICO 帶到 PubMed、CINAHL、Cochrane、華藝等資料庫。檢索式還是你自己決定。" },
		{ id: "searchLog", group: "search", pref: "feature.searchLog", identities: GC, folded: "searchLinks", since: 9,
			label: "檢索日誌與 PRISMA-S",
			desc: "每個研究專案記下在哪個資料庫、哪天、用什麼檢索式查到幾筆（0 筆也記）；PRISMA 筆記並列日誌和來源標籤的筆數，可匯出 PRISMA-S 草稿。數字由你填，ZotMax 只預填它確定知道的事。不連網，也不呼叫 AI。" },
		{ id: "searchValidation", group: "search", pref: "feature.searchValidation", identities: G, folded: "searchLinks", usesNetwork: true, since: 10,
			label: "檢索驗證",
			desc: "用你確定該被找到的基準文獻檢查 PubMed 檢索式：找回幾篇、漏掉哪幾篇和它們的 MeSH，沒有 PMID 的列為「無法自動驗證」。只給數字和問題，不改你的檢索式。會連到 PubMed，不呼叫 AI。" },
		{ id: "citationChase", group: "search", pref: "feature.citationChase", identities: G, usesNetwork: true,
			label: "引文追蹤",
			desc: "用 OpenAlex 找納入研究的參考文獻和引用它的文獻，列成候選清單給你勾選。" },
		// 3 每日新文獻
		{ id: "topicBot", group: "inbox", pref: "feature.topicBot", identities: G, usesNetwork: true, since: 8,
			label: "主題搜尋機器人",
			desc: "替一個主題（Zotero 分類）存好檢索式和核心文獻，定期查 PubMed 和引用核心文獻的新研究，依你的 PICO 排序並寫出理由，列成清單；你勾選的才匯入。不用 AI。" },
		{ id: "pubmedWatch", group: "inbox", pref: "feature.pubmedWatch", identities: X, folded: "topicBot", usesNetwork: true,
			label: "PubMed 新文獻追蹤",
			desc: "定期用你存的檢索式查 PubMed，新文獻自動匯入 Zotero。" },
		{ id: "zhMeta", group: "inbox", pref: "feature.zhMeta", identities: GC, since: 4,
			label: "中文文獻補強",
			desc: "檢查華藝、博碩士論文等匯入的中文文獻資料（作者拆錯、民國年、卷期頁、DOI、語言），列出建議讓你勾選後才修正，也能復原。不連網，也不呼叫 AI。" },
		{ id: "autoClassify", group: "inbox", pref: "feature.autoClassify", identities: X, optional: true, since: 2,
			label: "文獻自動分類",
			desc: "依研究設計、PICO 和你寫的規則建議 Zotero 子分類，你勾選後才放進去，也能整批復原。" },
		{ id: "classifyAI", group: "inbox", pref: "feature.classifyAI", identities: X, folded: "autoClassify", optional: true, since: 2,
			usesAI: true, usesNetwork: true, requires: ["autoClassify", "aiNotes"],
			label: "AI 主題分類",
			desc: "自動分類時讓 AI 依標題和摘要判斷文獻屬於你列的哪些主題；執行前先告訴你篇數和預估費用。" },
		// 4 篩選
		{ id: "screening", group: "screen", pref: "feature.screening", identities: GC,
			label: "篩選與 PRISMA",
			desc: "標題摘要、全文篩選記成 Zotero 標籤，產生 PRISMA 2020 流程圖與證據表。決定由你做。" },
		{ id: "retraction", group: "screen", pref: "feature.retraction", identities: GC, since: 10,
			label: "撤稿提醒",
			desc: "Zotero 標為撤稿的文獻（資料來自 Retraction Watch），在 Obsidian 筆記頂端加紅色提醒，在 PICO 表、GRADE 研究清單和評讀總表前加 ⛔，PRISMA 一致性檢查和研究儀表板也會列出。只提醒、問你要怎麼處理，不刪條目、不改篩選標籤。只認得有 DOI 或 PMID 的條目：沒有旗標不代表沒有問題。不呼叫 AI。" },
		// 5 閱讀與評讀
		{ id: "sync", group: "read", pref: "feature.sync", identities: GC, usesNetwork: true,
			label: "同步到 Obsidian／Notion",
			desc: "把書目、劃線、你的筆記和評讀整理進自己的筆記空間，是這個外掛的核心。設定 Notion 時會連到 Notion。" },
		{ id: "status", group: "read", pref: "status.enabled", reused: true, identities: GC, folded: "sync",
			label: "閱讀狀態",
			desc: "待讀、閱讀中、已讀、已引用，在 Zotero、Notion、Obsidian 三邊保持一致。" },
		{ id: "annotationImages", group: "read", pref: "images.export", reused: true, identities: GC, folded: "sync",
			label: "圖片劃線",
			desc: "PDF 上框選的圖表截圖一起放進筆記：Obsidian 存成附件，Notion 上傳成圖片。" },
		{ id: "fullTextMarkdown", group: "read", pref: "feature.fullTextMarkdown", identities: GC, folded: "sync",
			requires: ["sync"], since: 2,
			label: "全文筆記",
			desc: "把 PDF 全文整理成 Markdown 存成一份筆記，你的劃線依顏色標在原文位置；送給 AI 的全文也改用它，省下參考文獻的 token。不呼叫 AI。" },
		{ id: "aiNotes", group: "read", pref: "llm.enabled", reused: true, identities: GC,
			usesAI: true, usesNetwork: true, requires: ["sync"],
			label: "AI 文獻筆記",
			desc: "同步時請 AI 整理研讀筆記（設計、樣本、PICO、評讀初稿），引文會回原文核對。自備 API key。" },
		{ id: "aiBatch", group: "read", pref: "llm.batchAPI", reused: true, identities: GC, folded: "aiNotes",
			usesAI: true, usesNetwork: true, requires: ["aiNotes"],
			label: "批次 API",
			desc: "一次產生很多篇 AI 筆記（預設 10 篇以上）時，自動提議改用 Claude 批次 API：約半價，最久 24 小時。" },
		{ id: "aiHighlights", group: "read", pref: "feature.aiHighlights", identities: X, folded: "aiNotes", optional: true,
			usesAI: true, usesNetwork: true, requires: ["aiNotes"], since: 2,
			label: "AI 標重點",
			desc: "產生 AI 筆記時順便請 AI 挑出幾句關鍵原句，核對後用跟你的劃線不同的記號標出，僅供參考。不另外呼叫 AI。" },
		{ id: "appraisalForm", group: "read", pref: "feature.appraisalForm", identities: GC,
			label: "文獻評讀表",
			desc: "在條目旁用 CASP、JBI 逐題評讀，存回 Zotero 並同步到筆記。關掉只是隱藏表單，已填的評讀照樣同步。" },
		{ id: "appraisalCoach", group: "read", pref: "feature.appraisalCoach", identities: GC, since: 3,
			usesAI: true, usesNetwork: true, requires: ["appraisalForm", "aiNotes"],
			label: "評讀陪練",
			desc: "自己答完評讀表後，請 AI 只看原文獨立作答，列出跟你不同的題目和原文依據；要不要改由你決定。執行前先告訴你預估費用。" },
		// On for new thesis profiles; step 15 writes it off for existing ones (1.4.0 changes nothing on their screen)
		{ id: "evidenceNotes", group: "read", pref: "feature.evidenceNotes", identities: G, since: 15,
			label: "證據摘記與下一步",
			desc: "在 ZotMax 面板把一段劃線存成證據摘記：一句自己的話，加上回到 PDF 的連結；在研究專案頁留下自己的下一步。" },
		{ id: "grade", group: "read", pref: "feature.grade", identities: G, since: 7,
			label: "GRADE 證據確定性",
			desc: "每個結果指標分開評 GRADE 證據確定性：隨機試驗從「高」、觀察性研究從「低」開始，五個面向的升降級由你選並寫理由；提示取自評讀結果、AI 筆記的結論方向、樣本數和 PICO 問題卡。產出證據摘要表（Summary of Findings）、證據剖面、CSV，可貼進 Word。不連網，也不呼叫 AI。" },
		{ id: "statsExplainer", group: "read", pref: "feature.statsExplainer", identities: X, optional: true, since: 3,
			usesAI: true, usesNetwork: true, requires: ["aiNotes"],
			label: "讀懂統計",
			desc: "在 PDF 選一段文字，AI 用白話解釋裡面的統計（OR、信賴區間、p 值…）和要注意的地方；每個數字都和原文核對。" },
		// 6 寫作
		{ id: "draftCheck", group: "write", pref: "feature.draftCheck", identities: G, since: 11,
			label: "草稿綜整健檢",
			desc: "檢查你在 40 寫作 的草稿或貼上的文字：連續幾段各只引用一篇、多篇引用卻沒有比較、用語比證據強、引用不在納入清單。結果寫成另一則健檢筆記，每項只問一個問題，不改你的草稿。支援 Pandoc 引文和純文字 APA 引文。不連網，也不呼叫 AI。" },
		{ id: "progressReport", group: "write", pref: "feature.progressReport", identities: G, usesNetwork: true,
			label: "進度報告",
			desc: "整理這段時間讀了什麼、篩選到哪裡、下一步，給指導教授看。報告本身不用 AI；要加 AI「本期摘要」時另外勾選，產生前會先確認費用。" },
		{ id: "advisorMeeting", group: "write", pref: "feature.advisorMeeting", identities: G, folded: "progressReport", since: 11,
			label: "指導教授會議",
			desc: "進度報告對話框列出可勾選的「想問老師」候選問題（預設不勾，從你的評讀、篩選和 GRADE 紀錄整理）；決策紀錄只增不改，可用在方法章；口試問題庫依專案狀態出題、附出處，答案你自己寫；首頁的「今天先做這件」需要打開每週任務。全部用規則，不連網，也不呼叫 AI。" },
		{ id: "synthesis", group: "write", pref: "feature.synthesis", identities: G, usesAI: true, usesNetwork: true,
			label: "文獻比較表",
			desc: "選幾篇文獻，讓 AI 做比較表、主題整理和研究缺口。" },
		{ id: "gapCards", group: "write", pref: "feature.gapCards", identities: G, usesNetwork: true, requires: ["dashboard"], since: 11,
			label: "缺口論證卡",
			desc: "替主題頁上可以論證的缺口（還沒有研究的介入 × 結果組合、有 RCT 卻沒有系統性回顧）建立論證卡：列出附近的研究和 PubMed 筆數，先確認不是漏找，再由你寫為什麼重要。缺口是從 AI 筆記的字詞推算的，不是系統性檢索。查筆數會連到 PubMed，不呼叫 AI。" },
		{ id: "reviewDraft", group: "write", pref: "feature.reviewDraft", identities: X, optional: true, usesAI: true, usesNetwork: true,
			label: "文獻探討草稿",
			desc: "讓 AI 依你選的文獻寫第二章文獻探討的草稿。" },
		{ id: "bibliography", group: "write", pref: "feature.bibliography", identities: GC,
			label: "參考文獻檔",
			desc: "匯出 references.json（可加 BibTeX），寫作時用 Pandoc 或 Obsidian 外掛引用。" },
		{ id: "apaZh", group: "write", pref: "apaZh.enabled", reused: true, identities: GC,
			label: "中文 APA",
			desc: "中文文獻改用中文 APA 7：作者全名、「等」、全形括號。不會改動 Zotero 條目。" },
		{ id: "dashboard", group: "write", pref: "feature.dashboard", identities: G,
			label: "主題頁與研究儀表板",
			desc: "在筆記資料夾（Obsidian vault 或一般資料夾）寫首頁、每個分類一頁主題頁（最上面是研究專案頁的六階段進度，有子分類時加上「依島文獻探討大綱」）和研究儀表板（閱讀進度、待讀清單、資料缺漏）。底下可再打開群島地圖、每週任務和概念卡片；同義詞表不論開關都能在設定裡編輯。只讀筆記，不連網。" },
		// 星球與島嶼 (planet.js, topics.js): the pref existed before as a dashboard option
		{ id: "planetMap", group: "write", pref: "dashboard.planet", reused: true, identities: X, folded: "dashboard", optional: true,
			requires: ["dashboard"], since: 13,
			label: "群島地圖",
			desc: "有子分類的分類畫成星球與島嶼：主題頁的島嶼卡片（開發度、未探索海域、港口）、首頁的「我的星球」、可在瀏覽器開啟的群島地圖和星球 Canvas。關掉時，「依島文獻探討大綱」照樣寫在主題頁。只讀 vault，不連網。" },
		{ id: "weeklyQuests", group: "write", pref: "feature.weeklyQuests", identities: X, folded: "dashboard", optional: true,
			requires: ["planetMap"], since: 13,
			label: "每週任務",
			desc: "每週一替最需要開墾的島挑幾件事（核對評讀、補 AI 筆記、讀完），更新研究儀表板時自動打勾；首頁的「今天先做這件」從這裡挑。需要群島地圖。" },
		{ id: "concepts", group: "write", pref: "feature.concepts", identities: G, folded: "dashboard",
			label: "概念卡片",
			desc: "把筆記裡的 [[概念]] 整理成卡片和索引，看得出哪些文獻談同一件事。不呼叫 AI。" },
		// 介面
		// 研究專案頁 (project.js): one page per collection, the six stages, read-only; needs no vault and no dashboard
		{ id: "projectPage", group: "base", pref: "feature.projectPage", identities: GC, since: 14,
			label: "研究專案頁",
			desc: "每個研究專案（Zotero 分類）一頁：依六個階段列出你走到哪裡、每一階段的下一步，並連到已經做好的東西（PICO 問題卡、檢索日誌、PRISMA、評讀總表、GRADE、缺口論證卡、進度報告…）。只讀 Zotero 和你的筆記，不連網、不呼叫 AI；沒有 Obsidian 也能用。" },
		{ id: "toolbarButton", group: "base", pref: "feature.toolbarButton", identities: GC, since: 2,
			label: "工具列按鈕",
			desc: "在文獻清單上方的工具列放一個 ZotMax 按鈕，常用功能依研究流程分組，不必再從右鍵或工具選單找。" },
	];

	for (let f of FEATURES) {
		let [graduate, clinical, complete] = f.identities;
		f.identities = { graduate, clinical, complete };
		f.requires = f.requires || [];
		f.since = f.since || 1;
		f.folded = f.folded || null;
		f.optional = !!f.optional;
		// planetMap → planet-map, aiNotes → ai-notes
		let kebab = f.id.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
		f.l10n = { name: `zotero-bridge-feature-${kebab}`, desc: `zotero-bridge-feature-${kebab}-desc` };
	}
	const BY_ID = new Map(FEATURES.map(f => [f.id, f]));

	/**
	 * The switches as 0.43.0 shipped them, [id, pref, reused, since, guided, advanced]: read only by
	 * migration steps 1–12, so a profile that skipped versions is migrated exactly as 0.43.0 would have.
	 * Never edited: conceptsAI and geminiExport live on here only.
	 */
	const V12_SWITCHES = [
		["sync", "feature.sync", false, 1, true, true],
		["status", "status.enabled", true, 1, true, true],
		["apaZh", "apaZh.enabled", true, 1, true, true],
		["annotationImages", "images.export", true, 1, true, true],
		["bibliography", "feature.bibliography", false, 1, true, true],
		["dashboard", "feature.dashboard", false, 1, true, true],
		["concepts", "feature.concepts", false, 1, true, true],
		["fullTextMarkdown", "feature.fullTextMarkdown", false, 2, true, true],
		["autoClassify", "feature.autoClassify", false, 2, true, true],
		["toolbarButton", "feature.toolbarButton", false, 2, true, true],
		["zhMeta", "feature.zhMeta", false, 4, true, true],
		["searchLinks", "feature.searchLinks", false, 1, true, true],
		["pubmedWatch", "feature.pubmedWatch", false, 1, false, true],
		["citationChase", "feature.citationChase", false, 1, false, true],
		["topicBot", "feature.topicBot", false, 8, false, true],
		["searchLog", "feature.searchLog", false, 9, true, true],
		["searchValidation", "feature.searchValidation", false, 10, true, true],
		["topicWizard", "feature.topicWizard", false, 12, true, true],
		["screening", "feature.screening", false, 1, true, true],
		["appraisalForm", "feature.appraisalForm", false, 1, true, true],
		["pico", "feature.pico", false, 6, true, true],
		["grade", "feature.grade", false, 7, true, true],
		["retraction", "feature.retraction", false, 10, true, true],
		["aiNotes", "llm.enabled", true, 1, true, true],
		["aiBatch", "llm.batchAPI", true, 1, false, true],
		["aiHighlights", "feature.aiHighlights", false, 2, false, true],
		["synthesis", "feature.synthesis", false, 1, false, true],
		["reviewDraft", "feature.reviewDraft", false, 1, false, true],
		["progressReport", "feature.progressReport", false, 1, false, true],
		["advisorMeeting", "feature.advisorMeeting", false, 11, true, true],
		["draftCheck", "feature.draftCheck", false, 11, true, true],
		["gapCards", "feature.gapCards", false, 11, true, true],
		["conceptsAI", "feature.conceptsAI", false, 1, false, true],
		["classifyAI", "feature.classifyAI", false, 2, false, true],
		["appraisalCoach", "feature.appraisalCoach", false, 3, false, true],
		["statsExplainer", "feature.statsExplainer", false, 3, false, true],
		["geminiExport", "feature.geminiExport", false, 5, false, true],
	].map(([id, pref, reused, since, guided, advanced]) => ({ id, pref, reused, since, guided, advanced }));

	/**
	 * Step 13: the prefs whose default changed in 0.44.0, with their 0.43.0 default, written for an
	 * existing profile that never set them: the switches still in the catalog whose 0.43.0 guided value
	 * differs from graduate, plus the planet (a dashboard option before, on by default).
	 */
	const PINS_V13 = [
		...V12_SWITCHES.filter(sw => BY_ID.has(sw.id) && BY_ID.get(sw.id).identities.graduate !== sw.guided).map(sw => [sw.pref, sw.guided]),
		["dashboard.planet", true],
	];

	// Profile prefs that show the plugin was used before the switches existed (cheap to read)
	const PRIOR_USE = [
		["obsidian.vaultPath", v => String(v || "").trim() !== ""],
		["notion.database", v => String(v || "").trim() !== ""],
		["usage.ledger", v => !["", "{}"].includes(String(v || "").trim())],
		["routing.rules", v => !["", "[]"].includes(String(v || "").trim())],
		["pubmedWatch.watches", v => !["", "[]"].includes(String(v || "").trim())],
		["batch.pending", v => String(v || "").trim() !== ""],
		["batch.ai", v => String(v || "").trim() !== ""],
	];

	// ---------- prefs ----------

	// Tests swap in a plain object; inside Zotero this is Zotero.Prefs (global names)
	let prefs = null;

	function store() {
		if (prefs) return prefs;
		let Z = scope && scope.Zotero;
		return {
			get: key => Z.Prefs.get(PREF + key, true),
			set: (key, value) => Z.Prefs.set(PREF + key, value, true),
			hasUserValue: key => Services.prefs.prefHasUserValue(PREF + key),
		};
	}

	function setStore(s) {
		prefs = s;
	}

	function get(id) {
		let f = BY_ID.get(id);
		if (!f) throw new Error(`Unknown feature: ${id}`);
		return f;
	}

	/** The switch itself, ignoring what it requires. prefs.js defaults are the graduate values. */
	function rawValue(id) {
		let f = get(id);
		let v;
		try {
			v = store().get(f.pref);
		}
		catch (e) {
			v = undefined;
		}
		return typeof v === "boolean" ? v : f.identities.graduate;
	}

	/** On, and every feature it requires is on. */
	function isEnabled(id, seen = new Set()) {
		if (seen.has(id)) return false;
		seen.add(id);
		let f = get(id);
		return rawValue(id) && f.requires.every(r => isEnabled(r, seen));
	}

	function setEnabled(id, on) {
		store().set(get(id).pref, !!on);
	}

	/** id → raw switch value for every feature. */
	function snapshot() {
		return Object.fromEntries(FEATURES.map(f => [f.id, rawValue(f.id)]));
	}

	function restore(values) {
		for (let f of FEATURES) {
			if (typeof values[f.id] === "boolean" && values[f.id] !== rawValue(f.id)) setEnabled(f.id, values[f.id]);
		}
	}

	// ---------- identities ----------

	function checkIdentity(name) {
		if (!IDENTITY_ORDER.includes(name)) throw new Error(`Unknown identity: ${name}`);
		return name;
	}

	/** The identity the user chose (graduate when none or an unknown one is stored). */
	function identity() {
		let v;
		try {
			v = store().get(IDENTITY_PREF);
		}
		catch (e) {
			v = undefined;
		}
		return IDENTITY_ORDER.includes(v) ? v : "graduate";
	}

	/** Store the identity; the switches are left as they are. */
	function setIdentity(name) {
		store().set(IDENTITY_PREF, checkIdentity(name));
	}

	/** id → the identity's value, for every feature. */
	function identityValues(name) {
		checkIdentity(name);
		return Object.fromEntries(FEATURES.map(f => [f.id, f.identities[name]]));
	}

	/** What applying the identity would change: { on, off } (feature IDs, catalog order). */
	function identityDiff(name, values = snapshot()) {
		checkIdentity(name);
		let on = [];
		let off = [];
		for (let f of FEATURES) {
			let want = f.identities[name];
			if (!!values[f.id] === want) continue;
			(want ? on : off).push(f.id);
		}
		return { on, off };
	}

	function matchesIdentity(name, values = snapshot()) {
		let d = identityDiff(name, values);
		return !d.on.length && !d.off.length;
	}

	/**
	 * Choose an identity: stores it and (switches: true) sets every switch to its value, writing only
	 * what differs. Returns { identity, values } as they were, for restoreIdentity().
	 */
	function applyIdentity(name, { switches = true } = {}) {
		checkIdentity(name);
		let before = { identity: identity(), values: snapshot() };
		setIdentity(name);
		if (switches) {
			for (let f of FEATURES) {
				if (rawValue(f.id) !== f.identities[name]) setEnabled(f.id, f.identities[name]);
			}
		}
		return before;
	}

	/** Undo applyIdentity(): the identity and the switches as they were. */
	function restoreIdentity(before) {
		if (!before) return;
		if (IDENTITY_ORDER.includes(before.identity)) setIdentity(before.identity);
		if (before.values) restore(before.values);
	}

	/**
	 * The identity with the fewest switches differing from values; ties go graduate, clinical, complete. ignore: ids
	 * that don't count.
	 */
	function closestIdentity(values = snapshot(), ignore = []) {
		let best = null;
		let bestCount = Infinity;
		for (let name of IDENTITY_ORDER) {
			let d = identityDiff(name, values);
			let count = [...d.on, ...d.off].filter(id => !ignore.includes(id)).length;
			if (count < bestCount) {
				best = name;
				bestCount = count;
			}
		}
		return best;
	}

	/** The host a feature is folded under in the 進階 list, or null. */
	function hostOf(id) {
		return get(id).folded;
	}

	/** The features folded under a host, catalog order. */
	function foldedUnder(hostId) {
		get(hostId);
		return FEATURES.filter(f => f.folded === hostId);
	}

	// ---------- one-time migrations ----------

	/** Which of PRIOR_USE the profile shows (empty: a fresh install). */
	function priorUse(read) {
		return PRIOR_USE.filter(([key, test]) => {
			try {
				return test(read(key));
			}
			catch (e) {
				return false;
			}
		}).map(([key]) => key);
	}

	// Steps 1–12, as 0.43.0: a pref the user set (Zotero's user branch; unknown → treated as set)
	function userSet(s, key) {
		try {
			return s.hasUserValue ? !!s.hasUserValue(key) : false;
		}
		catch (e) {
			return true;
		}
	}

	/**
	 * The profile has its own value for key, whatever the defaults say: Zotero's user branch where the
	 * store can tell, else (test stores, where unset reads undefined) a value of the expected type.
	 */
	function ownValue(s, key, type = "boolean") {
		if (s.hasUserValue) {
			try {
				return !!s.hasUserValue(key);
			}
			catch (e) {
				// fall through to the value
			}
		}
		let v;
		try {
			v = s.get(key);
		}
		catch (e) {
			return false;
		}
		return typeof v === type && (type !== "string" || v !== "");
	}

	/** A frozen 0.43.0 switch's value: the profile's own, else its 0.43.0 default (guided). */
	function frozenValue(s, sw) {
		let v = ownValue(s, sw.pref) ? s.get(sw.pref) : undefined;
		return typeof v === "boolean" ? v : sw.guided;
	}

	/**
	 * Step 1 (the switches arrive): an install used before the switches existed gets everything on
	 * (advanced), so nothing it did disappears; prefs that existed before keep their values. A fresh
	 * install keeps the guided defaults. Returns { preset, evidence }.
	 */
	function migrateSwitches(s, ctx) {
		let evidence = priorUse(key => s.get(key));
		if (ctx) ctx.evidence = evidence;
		if (evidence.length) {
			// Written even where the default matches, so a later default change can't switch them off
			for (let sw of V12_SWITCHES) {
				if (!sw.reused) s.set(sw.pref, sw.advanced);
				// A reused pref that was off by default (the batch API) is turned on too, unless the
				// user set it themselves, so an upgrade lands on a clean 進階
				else if (sw.advanced !== sw.guided && !userSet(s, sw.pref)) s.set(sw.pref, sw.advanced);
			}
		}
		return { preset: evidence.length ? "advanced" : "guided", evidence };
	}

	/**
	 * A later step that adds switches: a profile on 進階 (every switch from earlier versions at its
	 * advanced value) gets the new switches at their advanced value too, so it stays 進階; any other
	 * profile keeps the new switches' guided defaults. Switches the user already set are left alone.
	 * Returns true when it moved the profile along.
	 */
	function migrateNewSwitches(s, version) {
		let older = V12_SWITCHES.filter(sw => sw.since < version);
		if (!older.every(sw => frozenValue(s, sw) === sw.advanced)) return false;
		for (let sw of V12_SWITCHES.filter(x => x.since === version)) {
			// Written even where the default matches, so a later default change can't switch them off
			if (!userSet(s, sw.pref)) s.set(sw.pref, sw.advanced);
		}
		return true;
	}

	function newSwitchesStep(version) {
		return s => ({ added: V12_SWITCHES.filter(sw => sw.since === version).map(sw => sw.id), newSwitches: migrateNewSwitches(s, version) });
	}

	/**
	 * Step 13 (0.44.0, identities). A new profile (no step before this startup, no earlier use) gets
	 * nothing written: prefs.js defaults are the graduate values and the first-run wizard asks. An
	 * existing one keeps every switch's effective value: the prefs whose default changed get their old
	 * default when the profile has none of its own; the island outline stays off where the user had
	 * turned the planet off; weekly quests follow the planet (they showed whenever it did); the closest
	 * identity is stored and the one-time notice is asked for. Returns { fresh, identity, pinned }.
	 */
	function migrateIdentity(s, ctx) {
		if (!ctx.done && !ctx.evidence.length) return { fresh: true, identity: identity(), pinned: [] };
		let pinned = [];
		for (let [pref, value] of PINS_V13) {
			if (ownValue(s, pref)) continue;
			s.set(pref, value);
			pinned.push(pref);
		}
		if (ownValue(s, "dashboard.planet") && s.get("dashboard.planet") === false && !ownValue(s, "planet.outline")) {
			s.set("planet.outline", false);
		}
		// The planet switch itself, not isEnabled(): with 研究儀表板 off the quests stay hidden through
		// requires (weeklyQuests → planetMap → dashboard), and turning it back on brings both, as in 0.43.0
		if (!ownValue(s, "feature.weeklyQuests")) s.set("feature.weeklyQuests", rawValue("planetMap"));
		if (!ownValue(s, IDENTITY_PREF, "string")) s.set(IDENTITY_PREF, closestIdentity(snapshot(), FEATURES.filter(f => f.since > 13).map(f => f.id)));
		s.set(NOTICE_PREF, "pending");
		return { fresh: false, identity: identity(), pinned };
	}

	/**
	 * Step 14 (1.0.0, 研究專案頁 and the plain notes folder). A new profile (as step 13 decides it) gets
	 * nothing written: prefs.js has feature.projectPage on and notes.app "obsidian". An existing one gets
	 * the switch written on (explicit, so a later default change can't switch it off; it is on in every
	 * identity, so the identity, its diff and the notice are unaffected) and, with a vault, notes.app
	 * pinned to "obsidian" (what the vault path meant before). Values the profile has are kept. Returns
	 * { projectPage, notesApp }: whether each was written.
	 */
	function migrateProjectPage(s, ctx) {
		let out = { projectPage: false, notesApp: false };
		if (!ctx.done && !ctx.evidence.length) return out;
		if (!ownValue(s, "feature.projectPage")) {
			s.set("feature.projectPage", true);
			out.projectPage = true;
		}
		let vault = "";
		try {
			vault = String(s.get("obsidian.vaultPath") || "").trim();
		}
		catch (e) {
			vault = "";
		}
		if (vault && !ownValue(s, NOTES_APP_PREF, "string")) {
			s.set(NOTES_APP_PREF, "obsidian");
			out.notesApp = true;
		}
		return out;
	}

	/**
	 * Step 15 (1.4.0, 證據摘記與下一步). A new profile (as step 13 decides it) gets nothing written: prefs.js has the
	 * switch on. An existing one gets it written off, whatever its identity: an upgrade changes nothing on the
	 * screen, the user turns it on in the settings. A value the profile has is kept. Returns { evidenceNotes }:
	 * whether it was written.
	 */
	function migrateEvidenceNotes(s, ctx) {
		if ((!ctx.done && !ctx.evidence.length) || ownValue(s, "feature.evidenceNotes")) return { evidenceNotes: false };
		s.set("feature.evidenceNotes", false);
		return { evidenceNotes: true };
	}

	// One-time steps, in order; MIGRATION_PREF records the last one done. Each step is its own entry,
	// so steps from different branches merge as separate lines. run(s, ctx): ctx = { done (the version
	// before this startup), evidence (set by step 1) }.
	const MIGRATIONS = [
		{ version: 1, run: (s, ctx) => migrateSwitches(s, ctx) },
		// v0.10.0: 全文筆記, 文獻自動分類, 工具列按鈕, AI 標重點 and AI 主題分類 (every switch marked since: 2).
		// added: those switches; newSwitches: whether the profile was on 進階 and got them on
		{ version: 2, run: newSwitchesStep(2) },
		// v0.12.0: 評讀陪練 and 讀懂統計 (every switch marked since: 3), the same way as step 2
		{ version: 3, run: newSwitchesStep(3) },
		// v0.14.0: 中文文獻補強 (every switch marked since: 4), the same way as step 2
		{ version: 4, run: newSwitchesStep(4) },
		// v0.17.0: 匯出給 Gemini Notebook (every switch marked since: 5), the same way as step 2
		{ version: 5, run: newSwitchesStep(5) },
		// v0.19.0: PICO 問題卡與 PICO 表 (every switch marked since: 6), the same way as step 2
		{ version: 6, run: newSwitchesStep(6) },
		// v0.22.0: GRADE 證據確定性 (every switch marked since: 7), the same way as step 2
		{ version: 7, run: newSwitchesStep(7) },
		// v0.32.0: 主題搜尋機器人 (every switch marked since: 8), the same way as step 2
		{ version: 8, run: newSwitchesStep(8) },
		// v0.40.0: 檢索日誌與 PRISMA-S (every switch marked since: 9), the same way as step 2
		{ version: 9, run: newSwitchesStep(9) },
		// v0.41.0: 撤稿提醒 and 檢索驗證 (every switch marked since: 10), the same way as step 2
		{ version: 10, run: newSwitchesStep(10) },
		// v0.42.0: 指導教授會議, 草稿綜整健檢 and 缺口論證卡 (every switch marked since: 11), the same way as step 2
		{ version: 11, run: newSwitchesStep(11) },
		// v0.43.0: 研究主題精靈 (every switch marked since: 12), the same way as step 2
		{ version: 12, run: newSwitchesStep(12) },
		// v0.44.0: identities, 群島地圖 and 每週任務 as switches, the new defaults pinned for existing profiles
		{ version: 13, run: (s, ctx) => migrateIdentity(s, ctx) },
		// v1.0.0: 研究專案頁 (projectPage) written on, the notes place pinned to Obsidian where a vault is set
		{ version: 14, run: (s, ctx) => migrateProjectPage(s, ctx) },
		// v1.4.0: 證據摘記與下一步 (evidenceNotes) written off
		{ version: 15, run: (s, ctx) => migrateEvidenceNotes(s, ctx) },
	];

	/**
	 * The store as the steps see it during one run: a value a step wrote counts as the profile's own
	 * for the rest of the run, also where Zotero dropped the user value because it equals the
	 * (0.44.0) default, so later steps decide exactly as they did on the defaults they were written for.
	 */
	function recording(s) {
		let written = new Map();
		let r = {
			get: key => (written.has(key) ? written.get(key) : s.get(key)),
			set: (key, value) => {
				written.set(key, value);
				s.set(key, value);
			},
		};
		// A store that can't tell (test stores) stays one that can't
		if (s.hasUserValue) r.hasUserValue = key => written.has(key) || s.hasUserValue(key);
		return r;
	}

	/**
	 * Once per profile and version, at startup: run the one-time steps this profile hasn't had yet.
	 * Returns null when there was nothing to do, else { preset, evidence, steps, added, newSwitches,
	 * fresh, identity, pinned, projectPage, notesApp, evidenceNotes } (preset/evidence from step 1 when it
	 * ran, else preset null; fresh/identity/pinned from step 13; projectPage/notesApp from step 14; evidenceNotes
	 * from step 15).
	 */
	function migrate() {
		let s = recording(store());
		let done = Number(s.get(MIGRATION_PREF)) || 0;
		if (done >= MIGRATION_VERSION) return null;
		let ctx = { done, evidence: [] };
		let result = { preset: null, evidence: [], steps: [] };
		for (let step of MIGRATIONS) {
			if (step.version <= done) continue;
			Object.assign(result, step.run(s, ctx));
			result.steps.push(step.version);
			s.set(MIGRATION_PREF, step.version);
		}
		return result;
	}

	/**
	 * Wrap menu entries so they hide while the feature is off. Registration stays the same; an
	 * entry's own onShowing still decides when the feature is on (MenuManager reuses the elements, so
	 * an entry without one is made visible again explicitly). `id` may be a list: visible when any is on.
	 */
	function gateMenus(id, menus) {
		let ids = Array.isArray(id) ? id : [id];
		for (let i of ids) get(i);
		return menus.map((menu) => {
			let own = menu.onShowing;
			return Object.assign({}, menu, {
				onShowing: (ev, context) => {
					if (!ids.some(i => isEnabled(i))) {
						context.setVisible(false);
						return;
					}
					if (own) own(ev, context);
					else context.setVisible(true);
				},
			});
		});
	}

	/** Pref keys (under extensions.zotero-bridge.) of every switch, for observers. */
	function prefKeys() {
		return FEATURES.map(f => f.pref);
	}

	return {
		PREF, MIGRATION_PREF, MIGRATION_VERSION, MIGRATIONS, GROUPS, FEATURES, PRIOR_USE, V12_SWITCHES, PINS_V13,
		IDENTITIES, IDENTITY_ORDER, IDENTITY_PREF, NOTICE_PREF, NOTES_APP_PREF,
		setStore, get, rawValue, isEnabled, setEnabled, snapshot, restore,
		identity, setIdentity, identityValues, identityDiff, matchesIdentity, applyIdentity, restoreIdentity, closestIdentity,
		hostOf, foldedUnder,
		priorUse, migrate, gateMenus, prefKeys,
	};
});
