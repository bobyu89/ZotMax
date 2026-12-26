/*
 * ZotMax — 設定精靈, the first-run setup wizard, and the one-time upgrade window (0.44.0's six stages).
 *
 * A small window (content/setup.xhtml, served from chrome://zotero-bridge/ like 快速指令) that takes a
 * new user from "just installed" to "first literature note synced" without the settings pane:
 *
 *   1 身分        one question: 🎓 研究生論文, 🩺 臨床 EBP 報告 or ⚙️ 完整 (features.js applyIdentity).
 *                 「開始使用」 applies it and goes straight to 完成 (one question, one click);
 *                 「套用，再接上筆記工具和 AI」 applies it and goes on to 筆記放哪裡
 *   2 筆記放哪裡  Obsidian (folder picker, a check that it is a folder and looks like a vault; notes.app
 *                 "obsidian"), 沒有 Obsidian：一般資料夾 (prefilled with main.defaultNotesFolder(), 文件／ZotMax 筆記;
 *                 下一步 creates it, stores it in obsidian.vaultPath and sets notes.app "folder"),
 *                 Notion (token into the login manager, database link, 「測試連線」 = main.testNotion;
 *                 no database yet: 「找可以放資料庫的頁面」 lists the pages shared with the integration and
 *                 「在這個頁面建立資料庫」 creates one there (main.createNotionDatabase), fills the link, tests),
 *                 兩個都要, 先不用 (AI notes stay in Zotero; file-writing commands ask for a folder later)
 *   3 AI（選填）  provider and key (secrets.js); the key is only checked for its format: no call that
 *                 costs money just to test it, and the key is never shown back or logged
 *   4 試一次      sync one item with the catalog's sync-no-ai command (costs nothing), show the note
 *                 (a plain folder: 「開啟筆記檔」 opens the file through main.openNote)
 *   5 完成        where things are: toolbar button (six stages, 更多…), 研究專案頁, ZotMax panel, 快速指令,
 *                 設定 → ZotMax; the notes setup (Obsidian / 一般資料夾 / Notion / 只在 Zotero); with no notes
 *                 place yet, where AI notes go meanwhile and 「選筆記位置…」 back to step 2
 *
 * Every step writes its settings the moment the user confirms it (開始使用, 下一步), so closing half
 * way keeps what was done; 略過 and 上一步 write nothing. Finishing or closing the window (Esc, the
 * window's own close button) sets extensions.zotero-bridge.setup.done; the wizard can be opened again at
 * any time from 快速指令 (「設定精靈…」), the toolbar menu and 設定 → 功能. Reopened, the identity step
 * shows the stored identity and, when the switches differ from it, what 開始使用 would turn on or off.
 *
 * Opens by itself once, after the main window is ready (uiReadyPromise), on a profile that has never
 * finished it and has nothing configured yet (decide()): a fresh install (ADDON_INSTALL) or a profile
 * that installed earlier without setting anything up. A profile that is already configured (a vault,
 * a Notion database, a stored key, earlier use) never sees it pop up: setup.done is set silently.
 * Started without a reason (tests that load the plugin by hand) it never opens on its own.
 *
 * The upgrade window (mode "upgrade"): an existing profile that migration step 13 left with
 * features.identityNotice = "pending" and that does not get the wizard sees one screen, once: the
 * toolbar now follows six stages, the closest identity (already stored) preselected, an unticked box to
 * also set the switches. 套用 stores the identity (with the switches when ticked); 維持現在的樣子, Esc and
 * the close button store nothing else; both set the notice to "done". A profile that gets the wizard
 * has the notice set to "done" when the wizard opens (its identity step asks the same question).
 *
 * Language: 中文 or English at the top right (setLanguage) is the language of all of ZotMax
 * (content/languages.js), which its files are read in at startup: the add-on starts again and the wizard
 * opens in the other language on the same step, with what was typed or chosen (Zotero.ZoteroBridgeResume,
 * in memory only). ZotMax asks first when the wizard was finished before (notes may exist).
 * A profile that uses the Chinese ZotMax in a Zotero in another language is offered English once (offer()).
 *
 * Lifecycle: init({ reason }) from main.init, shutdown() from bootstrap.js closes the window without
 * writing anything; the window closing because Zotero quits writes nothing either (quitting()), so the
 * upgrade window shows again next time; after shutdown no callback touches the plugin (alive()).
 */
(function (root) {
	const DIALOG_URL = "chrome://zotero-bridge/content/setup.xhtml";
	const DIALOG_ROOT = "zb-setup";
	const DIALOG_NAME = "zotero-bridge-setup";
	const PREF = "extensions.zotero-bridge.";
	const DONE_PREF = "setup.done";
	// Bootstrap reasons (Firefox's BOOTSTRAP_REASONS); only ADDON_INSTALL is named in decide()
	const ADDON_INSTALL = 5;
	// After the main window is ready: let Zotero finish drawing before a window of ours appears
	const AUTO_OPEN_DELAY_MS = 1500;
	const SITE_URL = "https://bobyu89.github.io/ZotMax/#install";
	// The website is in Chinese: the English edition opens the English guide's steps for a Notion integration
	const GUIDE_URL_EN = "https://github.com/bobyu89/ZotMax/blob/main/docs/guide/en/setup.md#notion";
	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const STEPS = ["identity", "notes", "ai", "try", "done"];
	// The two removed features' switches (0.44.0): the upgrade window says they are gone when the user had turned one on
	const REMOVED_PREFS = ["feature.conceptsAI", "feature.geminiExport"];
	// Secrets whose presence means the profile is already set up (secrets.js names)
	const CONFIG_SECRETS = ["notionToken", "anthropicKey", "openaiKey"];
	const KEY_NAMES = { anthropic: "anthropicKey", openai: "openaiKey", openrouter: "openrouterKey" };
	const PROVIDER_NAMES = { anthropic: "Claude", openai: "OpenAI", openrouter: "OpenRouter" };

	// zh-TW text of the wizard's Fluent messages (identical to locale/zh-TW; tests check)
	const STRINGS = {
		quickStart: ["zotero-bridge-setup-quick-start", "接上 Obsidian，先同步一篇"],
		quickIntro: ["zotero-bridge-setup-quick-intro", "選已在 Obsidian 開啟的資料夾。這次只寫入筆記，不需 AI 金鑰。"],
		quickWrong: ["zotero-bridge-setup-quick-wrong", "請選有 .obsidian 的那一層。若是新資料夾，先用 Obsidian 開啟一次，再重選。"],
		quickMore: ["zotero-bridge-setup-quick-more", "其他使用方式與功能設定"],
		routerKeys: ["zotero-bridge-setup-router-keys", "在瀏覽器開啟 OpenRouter 金鑰頁"],
		title: ["zotero-bridge-setup-title", "ZotMax 設定精靈"],
		stepCountOf: ["zotero-bridge-setup-step-count-of", "第 { $count } 步，共 { $total } 步"],
		stepsLabel: ["zotero-bridge-setup-steps-label", "設定步驟"],
		step_identity: ["zotero-bridge-setup-step-identity", "身分"],
		step_notes: ["zotero-bridge-setup-step-notes", "筆記放哪裡"],
		step_ai: ["zotero-bridge-setup-step-ai", "AI（選填）"],
		step_try: ["zotero-bridge-setup-step-try", "試一次"],
		step_done: ["zotero-bridge-setup-step-done", "完成"],
		back: ["zotero-bridge-setup-back", "上一步"],
		next: ["zotero-bridge-setup-next", "下一步"],
		skip: ["zotero-bridge-setup-skip", "略過"],
		finish: ["zotero-bridge-setup-finish", "完成"],
		foot: ["zotero-bridge-setup-foot", "Esc 關閉。做過的設定都會留著，之後在快速指令搜「設定精靈」就能再打開。"],
		saving: ["zotero-bridge-setup-saving", "儲存中…"],
		saveFailed: ["zotero-bridge-setup-save-failed", "沒有存成功：{ $error }"],
		error: ["zotero-bridge-setup-error", "設定精靈沒有開啟（{ $error }）。可以改到 設定 → ZotMax 設定。"],

		identityTitle: ["zotero-bridge-setup-identity-title", "歡迎使用 ZotMax：你主要用它做什麼？"],
		identityLead: ["zotero-bridge-setup-identity-lead", "ZotMax 把文獻、PDF 劃線和 AI 筆記整理好，陪你從研究問題走到寫作；沒有 Obsidian 也可以。選最接近的一個，只打開你會用到的功能；之後在 設定 → ZotMax → 功能 隨時換。"],
		identityHint: ["zotero-bridge-setup-identity-hint", "AI 只在你自己設定之後才會用；每個功能都能關。"],
		identitySaved: ["zotero-bridge-setup-identity-saved", "已選「{ $name }」。"],
		identityWillOn: ["zotero-bridge-setup-identity-will-on", "會打開：{ $list }"],
		identityWillOff: ["zotero-bridge-setup-identity-will-off", "會關掉：{ $list }（筆記和資料都保留，之後可以再打開）"],
		identityDefault: ["zotero-bridge-identity-default-tag", "預設"],
		identity_graduate: ["zotero-bridge-identity-graduate", "🎓 研究生論文"],
		identity_graduate_desc: ["zotero-bridge-identity-graduate-desc", "寫碩博士論文：研究主題精靈、PICO、檢索與引文追蹤、每日新文獻、篩選與 PRISMA、AI 筆記與評讀、GRADE、草稿健檢和進度報告都打開；AI 寫的文獻探討草稿、自動分類、群島地圖等選用功能先關著。"],
		identity_clinical: ["zotero-bridge-identity-clinical", "🩺 臨床 EBP 報告"],
		identity_clinical_desc: ["zotero-bridge-identity-clinical-desc", "寫實證讀書報告、案例分析或臨床 EBP 報告：PICO 問題卡、醫學文獻快速搜尋（6S）、檢索日誌、篩選、評讀表與評讀陪練、AI 筆記、PICO 表和中文 APA；每日機器人、寫作工具和選用功能先關著。"],
		identity_complete: ["zotero-bridge-identity-complete", "⚙️ 完整"],
		identity_complete_desc: ["zotero-bridge-identity-complete-desc", "全部打開，包括選用功能（AI 文獻探討草稿、自動分類、AI 標重點、讀懂統計、群島地圖、每週任務），也可以逐項開關。"],
		startNow: ["zotero-bridge-setup-start-now", "開始使用"],
		continue: ["zotero-bridge-setup-continue", "套用，再接上筆記工具和 AI"],

		notesTitle: ["zotero-bridge-setup-notes-title", "筆記要放在哪裡？"],
		notesLead: ["zotero-bridge-setup-notes-lead", "同步時，每篇文獻會變成一份筆記，放在你選的地方。"],
		notesObsidian: ["zotero-bridge-setup-notes-obsidian", "Obsidian"],
		notesObsidianDesc: ["zotero-bridge-setup-notes-obsidian-desc", "筆記是電腦裡的 Markdown 檔，放在你的 vault 資料夾。"],
		notesFolder: ["zotero-bridge-setup-notes-folder", "沒有 Obsidian：一般資料夾"],
		notesFolderDesc: ["zotero-bridge-setup-notes-folder-desc", "筆記存成 Markdown 檔，放在電腦裡的一個資料夾。之後裝了 Obsidian，把這個資料夾當 vault 開啟就好。"],
		notesNotion: ["zotero-bridge-setup-notes-notion", "Notion"],
		notesNotionDesc: ["zotero-bridge-setup-notes-notion-desc", "每篇文獻是 Notion 資料庫裡的一頁，同步時要連網。"],
		notesBoth: ["zotero-bridge-setup-notes-both", "兩個都要"],
		notesBothDesc: ["zotero-bridge-setup-notes-both-desc", "Obsidian 和 Notion 一起更新。"],
		notesNone: ["zotero-bridge-setup-notes-none", "先不用"],
		notesNoneDesc: ["zotero-bridge-setup-notes-none-desc", "AI 筆記先存在 Zotero 條目底下；PRISMA、進度報告這類要存成檔案的，第一次用時會問你放在哪個資料夾。"],
		notesChoose: ["zotero-bridge-setup-notes-choose", "先選一個，或按「略過」。"],
		notesSaved: ["zotero-bridge-setup-notes-saved", "筆記位置已儲存。"],
		vaultLabel: ["zotero-bridge-setup-vault-label", "Obsidian vault 資料夾"],
		vaultHint: ["zotero-bridge-setup-vault-hint", "就是你在 Obsidian 用「開啟資料夾作為 vault」打開的那個資料夾；筆記會放在裡面的「{ $name }」子資料夾。"],
		vaultPick: ["zotero-bridge-setup-vault-pick", "選擇資料夾…"],
		vaultPickTitle: ["zotero-bridge-setup-vault-pick-title", "選擇 Obsidian vault 資料夾"],
		vaultEmpty: ["zotero-bridge-setup-vault-empty", "還沒選資料夾。"],
		vaultMissing: ["zotero-bridge-setup-vault-missing", "找不到這個資料夾，請再選一次。"],
		vaultFile: ["zotero-bridge-setup-vault-file", "這是檔案，不是資料夾。請選 vault 的資料夾。"],
		vaultOK: ["zotero-bridge-setup-vault-ok", "是 Obsidian vault（裡面有 .obsidian 設定資料夾）。"],
		vaultFolder: ["zotero-bridge-setup-vault-folder", "是資料夾，但裡面沒有 .obsidian。還沒在 Obsidian 打開過的話，之後打開一次就好，筆記照樣會寫進去。"],
		folderLabel: ["zotero-bridge-setup-folder-label", "資料夾"],
		folderChoose: ["zotero-bridge-setup-folder-choose", "選擇…"],
		folderHint: ["zotero-bridge-setup-folder-hint", "預設放在「文件」裡的「ZotMax 筆記」；資料夾不存在會自動建立。"],
		folderFile: ["zotero-bridge-setup-folder-file", "這是檔案，不是資料夾。請選一個資料夾。"],
		notionLead: ["zotero-bridge-setup-notion-lead", "Notion 要準備三樣：一個 integration 的 token、一個資料庫，並讓這個 integration 可以用那個資料庫。"],
		notionStep1: ["zotero-bridge-setup-notion-step1", "到 notion.so/profile/integrations 建立一個 Internal integration，複製 token（ntn_ 開頭）。"],
		notionStep2: ["zotero-bridge-setup-notion-step2", "在 Notion 建立一個資料庫（空白的 Table 就可以），右上角 ••• → Connections → 加入剛剛的 integration。也可以只分享一個頁面，讓 ZotMax 在下面幫你建資料庫。"],
		notionStep3: ["zotero-bridge-setup-notion-step3", "複製資料庫的連結，貼到下面（讓 ZotMax 建立的話會自動填好）。"],
		notionHowto: ["zotero-bridge-setup-notion-howto", "看網站上有圖的步驟"],
		notionToken: ["zotero-bridge-setup-notion-token", "Integration token"],
		notionTokenSaved: ["zotero-bridge-setup-notion-token-saved", "已經存了一組 token；留空就沿用。"],
		notionDatabase: ["zotero-bridge-setup-notion-database", "資料庫連結"],
		notionTest: ["zotero-bridge-setup-notion-test", "測試連線"],
		notionTesting: ["zotero-bridge-setup-notion-testing", "測試中…"],
		notionTestHint: ["zotero-bridge-setup-notion-test-hint", "測試會先存下 token 和連結，並在資料庫補上 ZotMax 需要的欄位。"],
		notionNeedToken: ["zotero-bridge-setup-notion-need-token", "請貼上 Notion integration token。"],
		notionBadDatabase: ["zotero-bridge-setup-notion-bad-database", "這不像 Notion 資料庫連結：裡面要有一段 32 碼的 ID。在 Notion 打開資料庫，複製網址貼上就可以。"],
		notionFailed: ["zotero-bridge-setup-notion-failed", "連線失敗：{ $error }"],
		notionCreateTitle: ["zotero-bridge-setup-notion-create-title", "還沒有資料庫？讓 ZotMax 幫你建立"],
		notionCreateLead: ["zotero-bridge-setup-notion-create-lead", "ZotMax 會在你選的 Notion 頁面底下建立「ZotMax 文獻」資料庫，同步需要的欄位都設好。integration 只能在分享給它的頁面裡建立，所以要先分享一個頁面。"],
		notionFind: ["zotero-bridge-setup-notion-find", "找可以放資料庫的頁面"],
		notionFinding: ["zotero-bridge-setup-notion-finding", "讀取 integration 看得到的頁面…"],
		notionFindFailed: ["zotero-bridge-setup-notion-find-failed", "讀不到頁面：{ $error }"],
		notionPages: ["zotero-bridge-setup-notion-pages", "放資料庫的頁面（最近編輯的在前面）"],
		notionUntitled: ["zotero-bridge-setup-notion-untitled", "（沒有標題的頁面）"],
		notionPickPage: ["zotero-bridge-setup-notion-pick-page", "先選一個頁面。"],
		notionCreateRun: ["zotero-bridge-setup-notion-create-run", "在這個頁面建立資料庫"],
		notionCreating: ["zotero-bridge-setup-notion-creating", "建立資料庫中…"],
		notionCreated: ["zotero-bridge-setup-notion-created", "已在「{ $name }」底下建立資料庫，連結已填好。"],
		notionCreateFailed: ["zotero-bridge-setup-notion-create-failed", "沒有建立成功：{ $error }"],
		notionNoPages: ["zotero-bridge-setup-notion-no-pages", "這個 integration 還看不到任何頁面。先分享一個頁面給它："],
		notionShare1: ["zotero-bridge-setup-notion-share1", "在 Notion 打開要放資料庫的頁面（沒有的話先新增一個，例如「碩論文獻」）。"],
		notionShare2: ["zotero-bridge-setup-notion-share2", "右上角 ⋯ → Connections → 選你的 integration，按確認。"],
		notionShare3: ["zotero-bridge-setup-notion-share3", "回到這裡按「重新整理」。"],
		notionRefresh: ["zotero-bridge-setup-notion-refresh", "重新整理"],

		aiTitle: ["zotero-bridge-setup-ai-title", "AI 文獻筆記（選填）"],
		aiLead: ["zotero-bridge-setup-ai-lead", "同步時可以請 AI 先替每篇寫一份研讀筆記：研究設計、樣本、PICO、評讀初稿，你再自己核對。"],
		aiCost: ["zotero-bridge-setup-ai-cost", "可以用自己的 API key（依用量付費），也可以完全不用 key：把提示詞貼到 ChatGPT、Claude、Gemini 等網站，再把回答貼回來。ChatGPT／Claude 的訂閱方案不能當 API key 用，但網頁版可以這樣用。"],
		aiOptional: ["zotero-bridge-setup-ai-optional", "完全不用 AI 也可以：同步、劃線整理、評讀表都照常運作。不確定就先略過。"],
		aiProvider: ["zotero-bridge-setup-ai-provider", "服務商"],
		aiClaude: ["zotero-bridge-setup-ai-claude", "Claude（Anthropic）"],
		aiOpenAI: ["zotero-bridge-setup-ai-openai", "OpenAI"],
		aiOpenRouter: ["zotero-bridge-setup-ai-openrouter", "OpenRouter（有免費模型）"],
		aiManual: ["zotero-bridge-setup-ai-manual", "不用 key：網頁版 AI（複製貼上）"],
		aiKeyWhereOpenRouter: ["zotero-bridge-setup-ai-key-where-openrouter", "到 openrouter.ai 登入後按 Create Key，取名 ZotMax，設定用量上限，建立後複製 sk-or- 開頭的金鑰。只貼到上方欄位。稍後也能設定，費用與額度以服務商為準。"],
		aiKeyBadOpenRouter: ["zotero-bridge-setup-ai-key-bad-openrouter", "這不像 OpenRouter 的 API key（應該是 sk-or- 開頭）。請整段複製再貼一次。"],
		aiManualHint: ["zotero-bridge-setup-ai-manual-hint", "不用填 key。之後在文獻上按右鍵 → ZotMax ▸「AI 筆記（複製貼上，免 API key）…」，把提示詞貼到你在用的 AI 網站，再把回答貼回來；同步不會呼叫 AI。"],
		aiManualSaved: ["zotero-bridge-setup-ai-manual-saved", "好了：AI 筆記用複製貼上的方式產生，不需要 key，也不會產生 API 費用。"],
		aiManualNext: ["zotero-bridge-setup-ai-manual-next", "用網頁版 AI"],
		aiKey: ["zotero-bridge-setup-ai-key", "API key"],
		aiKeyWhereClaude: ["zotero-bridge-setup-ai-key-where-claude", "到 console.anthropic.com 建立，sk-ant- 開頭。"],
		aiKeyWhereOpenAI: ["zotero-bridge-setup-ai-key-where-openai", "到 platform.openai.com 建立，sk- 開頭。"],
		aiKeySaved: ["zotero-bridge-setup-ai-key-saved", "已經存了一組 { $name } 的 key；留空就沿用。"],
		aiKeyBadClaude: ["zotero-bridge-setup-ai-key-bad-claude", "這不像 Claude 的 API key（應該是 sk-ant- 開頭）。請整段複製再貼一次。"],
		aiKeyBadOpenAI: ["zotero-bridge-setup-ai-key-bad-openai", "這不像 OpenAI 的 API key（應該是 sk- 開頭）。請整段複製再貼一次。"],
		aiKeyWrongProvider: ["zotero-bridge-setup-ai-key-wrong-provider", "這看起來是 Claude 的 key：服務商請選 Claude（Anthropic）。"],
		aiSkip: ["zotero-bridge-setup-ai-skip", "先不用 AI"],
		aiSave: ["zotero-bridge-setup-ai-save", "儲存並繼續"],
		aiSaved: ["zotero-bridge-setup-ai-saved", "已存好。key 能不能用，要等第一次產生 AI 筆記才知道；這裡不會為了測試花你的錢。"],

		tryTitle: ["zotero-bridge-setup-try-title", "同步一篇看看"],
		tryLead: ["zotero-bridge-setup-try-lead", "用一篇文獻試一次。這次不呼叫 AI，不花錢。"],
		trySelected: ["zotero-bridge-setup-try-selected", "你選取的：{ $name }"],
		tryFirst: ["zotero-bridge-setup-try-first", "清單裡的第一篇：{ $name }"],
		tryRefresh: ["zotero-bridge-setup-try-refresh", "改用目前選取的文獻"],
		tryRun: ["zotero-bridge-setup-try-run", "同步這一篇"],
		tryRunning: ["zotero-bridge-setup-try-running", "同步中…"],
		tryNoItems: ["zotero-bridge-setup-try-no-items", "文獻庫裡還沒有文獻。先在 Zotero 加一篇（例如用瀏覽器的 Zotero Connector 存一篇），再按「改用目前選取的文獻」。"],
		tryNoTarget: ["zotero-bridge-setup-try-no-target", "還沒設定筆記放哪裡，所以沒地方同步。按「上一步」選 Obsidian、一般資料夾或 Notion，或先略過。"],
		tryWroteObsidian: ["zotero-bridge-setup-try-wrote-obsidian", "已寫入 Obsidian：{ $name }"],
		tryOpenObsidian: ["zotero-bridge-setup-try-open-obsidian", "在 Obsidian 開啟"],
		tryWroteFolder: ["zotero-bridge-setup-try-wrote-folder", "已寫入：{ $name }"],
		tryOpenFile: ["zotero-bridge-setup-try-open-file", "開啟筆記檔"],
		tryWroteNotion: ["zotero-bridge-setup-try-wrote-notion", "已同步到 Notion。"],
		tryOpenNotion: ["zotero-bridge-setup-try-open-notion", "在 Notion 開啟"],
		tryNothing: ["zotero-bridge-setup-try-nothing", "沒有寫出筆記。看看 Zotero 角落的同步視窗說了什麼，或到 設定 → 同步 檢查。"],
		tryFailed: ["zotero-bridge-setup-try-failed", "同步失敗：{ $error }"],

		doneTitle: ["zotero-bridge-setup-done-title", "設定好了"],
		doneLead: ["zotero-bridge-setup-done-lead", "之後在 Zotero 裡，從這幾個地方用 ZotMax："],
		doneToolbarStages: ["zotero-bridge-setup-done-toolbar-stages", "工具列的 ZotMax 按鈕（文獻清單上方，「新增筆記」右邊）：指令依研究的六個階段排好，不常用的在「更多…」。"],
		doneToolbarOff: ["zotero-bridge-setup-done-toolbar-off", "工具列的 ZotMax 按鈕目前關著，要用的話到 設定 → 功能 打開「工具列按鈕」。"],
		donePanel: ["zotero-bridge-setup-done-panel", "右側的 ZotMax 面板（橋形圖示）：選一篇文獻，就看得到重點、你的劃線和常用動作。"],
		donePalette: ["zotero-bridge-setup-done-palette", "快速指令 { $shortcut }：輸入功能名稱就找得到，例如「PRISMA」、「分類」。"],
		donePaletteMenu: ["zotero-bridge-setup-done-palette-menu", "快速指令（工具列按鈕選單的第一項）：輸入功能名稱就找得到，例如「PRISMA」、「分類」。"],
		doneSettings: ["zotero-bridge-setup-done-settings", "設定 → ZotMax：每個功能的細項設定。"],
		doneReopen: ["zotero-bridge-setup-done-reopen", "想再跑一次設定精靈：在快速指令搜「設定精靈」，或從工具列按鈕選單選「設定精靈…」。"],
		doneSummary: ["zotero-bridge-setup-done-summary", "目前的設定"],
		summaryIdentity: ["zotero-bridge-setup-summary-identity", "身分：{ $name }"],
		summaryNotes: ["zotero-bridge-setup-summary-notes", "筆記：{ $name }"],
		summaryNotesFolder: ["zotero-bridge-setup-summary-notes-folder", "筆記：一般資料夾（{ $path }）"],
		summaryNotesZotero: ["zotero-bridge-setup-summary-notes-zotero", "筆記：只在 Zotero（AI 筆記是條目底下的子筆記）"],
		summaryAI: ["zotero-bridge-setup-summary-ai", "AI：{ $name }"],
		summaryAINone: ["zotero-bridge-setup-summary-ai-none", "AI：不使用（不花錢）"],
		openSettings: ["zotero-bridge-setup-open-settings", "打開 ZotMax 設定"],
		doneNoNotes: ["zotero-bridge-setup-done-no-notes", "還沒設定筆記位置：AI 筆記會存在 Zotero 條目底下（右側 ZotMax 面板看得到）；PRISMA、進度報告這類要存成檔案的，第一次用時會問你放在哪個資料夾。"],
		doneConnect: ["zotero-bridge-setup-done-connect", "選筆記位置…"],
		doneProject: ["zotero-bridge-setup-done-project", "研究專案頁：在左側分類上按右鍵 → ZotMax →「研究專案頁…」（或工具列 ZotMax 按鈕的「研究專案頁…」），看六個階段走到哪裡、下一步做什麼。"],

		upgradeTitle: ["zotero-bridge-setup-upgrade-title", "ZotMax：選單改成研究的六個階段"],
		upgradeLead: ["zotero-bridge-setup-upgrade-lead", "你的功能開關一個都沒有改。依你現在打開的功能，最接近的是「{ $name }」。選一個身分，工具列選單只排出這個身分常用的指令，其他放在「更多…」；快速指令照樣找得到全部。"],
		upgradeSwitches: ["zotero-bridge-setup-upgrade-switches", "同時把功能開關換成這個身分的預設"],
		upgradeSame: ["zotero-bridge-setup-upgrade-same", "開關已經跟這個身分一樣。"],
		upgradeRemoved: ["zotero-bridge-setup-upgrade-removed", "「概念卡片 AI 綜整」和「匯出給 Gemini Notebook」已經移除：之前產生的概念綜整和匯出的資料夾都還在。要把文獻交給其他 AI，可以用「AI 筆記（複製貼上）」或研究主題精靈的提示詞。"],
		upgradeApply: ["zotero-bridge-setup-upgrade-apply", "套用"],
		upgradeKeep: ["zotero-bridge-setup-upgrade-keep", "維持現在的樣子"],
		upgradeSaved: ["zotero-bridge-setup-upgrade-saved", "已選「{ $name }」。之後在 設定 → ZotMax → 功能 隨時換。"],
		// The wizard's language switch, and what 測試連線 and Notion's errors say (main.js, notion.js ERROR_WORDS)
		languageLabel: ["zotero-bridge-setup-language-label", "ZotMax 的語言"],
		languageHint: ["zotero-bridge-setup-language-hint", "整個 ZotMax 用這個語言，包括筆記和 AI 回答。"],
		languageFailed: ["zotero-bridge-setup-language-failed", "沒有換成功：{ $error }"],
		noWindow: ["zotero-bridge-setup-no-window", "設定精靈視窗沒有開啟"],
		notionDefault: ["zotero-bridge-setup-notion-default", "預設"],
		notionTestOK: ["zotero-bridge-setup-notion-test-ok", "✅ { $name }：連線成功，欄位齊全"],
		notionTestAdded: ["zotero-bridge-setup-notion-test-added", "✅ { $name }：連線成功，已新增欄位 { $list }"],
		notionTestFailed: ["zotero-bridge-setup-notion-test-failed", "❌ { $name }：{ $error }"],
		notionError_token: ["zotero-bridge-setup-notion-error-token", "Notion 不接受這個 token：到 notion.so/profile/integrations 打開你的 integration，重新複製 token（ntn_ 開頭）貼上。"],
		notionError_page: ["zotero-bridge-setup-notion-error-page", "這個頁面還沒分享給 integration，或 integration 沒有「Insert content」權限：在 Notion 打開頁面，右上角 ⋯ → Connections → 選你的 integration；integration 的 Capabilities 要勾 Insert content。"],
		notionError_database: ["zotero-bridge-setup-notion-error-database", "找不到這個 Notion 資料庫：可能被刪除、移到垃圾桶，或沒有分享給 integration（資料庫右上角 ⋯ → Connections → 選你的 integration）。如果資料庫已經不在了，可以到 設定 → ZotMax → Notion 按「建立新的資料庫…」，或打開設定精靈讓 ZotMax 重新建立。"],
		notionError_permission: ["zotero-bridge-setup-notion-error-permission", "integration 沒有權限做這件事：到 notion.so/profile/integrations 打開你的 integration，確認 Capabilities 有勾 Read content 和 Insert content。"],
		notionError_trash: ["zotero-bridge-setup-notion-error-trash", "這個 Notion 資料庫在垃圾桶裡：到 Notion 的垃圾桶還原它。如果資料庫已經不在了，可以到 設定 → ZotMax → Notion 按「建立新的資料庫…」，或打開設定精靈讓 ZotMax 重新建立。"],
	};

	let live = false;
	let current = null;
	// "wizard" | "upgrade": what the open window is, so closing it writes the right pref
	let currentMode = null;
	let openCount = 0;
	let autoTried = false;
	let autoTimer = null;

	function ZB() {
		return root.ZB;
	}

	function C() {
		return root.ZB.commands;
	}

	// False after shutdown(): a late promise, timer or window event must not reach a missing ZB
	function alive() {
		return live && !!root.ZB;
	}

	function log(e) {
		Zotero.logError(e);
	}

	function pref(key) {
		try {
			return Zotero.Prefs.get(PREF + key, true);
		}
		catch (e) {
			return undefined;
		}
	}

	function setPref(key, value) {
		Zotero.Prefs.set(PREF + key, value, true);
	}

	function isDone() {
		return pref(DONE_PREF) === true;
	}

	function markDone() {
		try {
			setPref(DONE_PREF, true);
		}
		catch (e) {
			log(e);
		}
	}

	function noticePending() {
		return pref(ZB().features.NOTICE_PREF) === "pending";
	}

	/** The one-time upgrade notice is answered (or covered by the wizard's identity step). */
	function noticeDone() {
		try {
			setPref(ZB().features.NOTICE_PREF, "done");
		}
		catch (e) {
			log(e);
		}
	}

	/** What closing a window of this mode means: the wizard is done; the upgrade notice is answered. */
	function finish(mode) {
		if (mode === "upgrade") noticeDone();
		else markDone();
	}

	/**
	 * Zotero is quitting: it closes every window itself (before the add-on's shutdown()), which is not
	 * the user closing ours, so the wizard opens again and the upgrade notice stays pending.
	 */
	function quitting() {
		try {
			return !!(typeof Services !== "undefined" && Services.startup && Services.startup.shuttingDown);
		}
		catch (e) {
			return false;
		}
	}

	/** A pref the user set to true themselves (a removed feature's switch has no default any more). */
	function ownTrue(key) {
		if (pref(key) !== true) return false;
		try {
			if (typeof Services !== "undefined" && Services.prefs && Services.prefs.prefHasUserValue) {
				return !!Services.prefs.prefHasUserValue(PREF + key);
			}
		}
		catch (e) {}
		return true;
	}

	// ---------- the automatic first opening ----------

	/**
	 * What shows this profile is already set up: the prefs of features.js PRIOR_USE (a vault, a Notion
	 * database, AI usage, routing rules, PubMed watches, batches) and stored secrets. A secret that
	 * can't be read (the OS key store refuses) still counts: something was stored.
	 */
	async function evidence() {
		let found = ZB().features.priorUse(key => pref(key));
		for (let name of CONFIG_SECRETS) {
			try {
				if (String((await ZB().secrets.get(name)) || "").trim()) found.push(name);
			}
			catch (e) {
				found.push(name);
			}
		}
		return found;
	}

	/**
	 * "open" | "mark-done" | "skip". Not started by the add-on manager (no reason): skip. Done once:
	 * skip. Something configured (an upgrade, a reinstall over a used profile): mark it done, silently.
	 * Otherwise (ADDON_INSTALL on a fresh profile, or an earlier install that never set anything up): open.
	 */
	function decide({ reason, done, evidence: found }) {
		if (typeof reason !== "number") return "skip";
		if (done) return "skip";
		if (found && found.length) return "mark-done";
		return "open";
	}

	/** What setLanguage() left before the add-on started again: { step, trail, inputs, language }, once. */
	function takeResume() {
		let text = Zotero.ZoteroBridgeResume;
		delete Zotero.ZoteroBridgeResume;
		try {
			return text ? JSON.parse(text) : null;
		}
		catch (e) {
			return null;
		}
	}

	async function autoOpen(reason, resume) {
		if (!alive() || autoTried) return null;
		autoTried = true;
		if (resume) return open(Zotero.getMainWindow(), { resume });
		if (ZB().languages.offer(Zotero.getMainWindow())) {
			await ZB().languages.change(ZB().languages.EN);
			return null;
		}
		let found = await evidence();
		if (!alive()) return null;
		let decision = decide({ reason, done: isDone(), evidence: found });
		// Not the wizard, and migration step 13 asked for the notice: the upgrade window, once
		let upgrade = decision !== "open" && noticePending();
		Zotero.debug(`ZotMax: setup wizard ${decision}${reason === ADDON_INSTALL ? " (new install)" : ""}${found.length ? `; configured: ${found.join(", ")}` : ""}${upgrade ? "; upgrade notice" : ""}`);
		if (decision === "mark-done") markDone();
		if (decision !== "open" && !upgrade) return null;
		let win = Zotero.getMainWindow();
		if (!win) return null;
		return open(win, { auto: true, mode: upgrade ? "upgrade" : "wizard" });
	}

	/**
	 * At startup (main.init): after the main window is ready, opens the wizard once when decide() says
	 * so, else the upgrade window when its notice is pending.
	 */
	function init(opts = {}) {
		live = true;
		autoTried = false;
		let reason = opts.reason;
		if (typeof reason !== "number") return null;
		let resume = takeResume();
		let ready = Zotero.uiReadyPromise || Promise.resolve();
		return ready.then(() => new Promise((resolve) => {
			if (!alive()) {
				resolve(null);
				return;
			}
			autoTimer = setTimeout(() => {
				autoTimer = null;
				resolve(autoOpen(reason, resume).catch((e) => {
					if (alive()) log(e);
					return null;
				}));
			}, resume ? 0 : opts.delayMs === undefined ? AUTO_OPEN_DELAY_MS : opts.delayMs);
		})).catch((e) => {
			if (alive()) log(e);
			return null;
		});
	}

	// ---------- checks (shared with tests) ----------

	/** Is this a folder, and does it look like an Obsidian vault? { state: empty|missing|file|vault|folder, ok, path } */
	async function checkVault(path) {
		path = String(path || "").trim();
		let out = state => ({ state, ok: state === "vault" || state === "folder", path });
		if (!path) return out("empty");
		let info;
		try {
			info = await IOUtils.stat(path);
		}
		catch (e) {
			return out("missing");
		}
		if (!info || info.type !== "directory") return out("file");
		let dot = null;
		try {
			dot = await IOUtils.stat(PathUtils.join(path, ".obsidian"));
		}
		catch (e) {
			dot = null;
		}
		return out(dot && dot.type === "directory" ? "vault" : "folder");
	}

	/**
	 * The Notion fields: a token (typed, or one stored already) and a database link with an ID
	 * (notion.js parseNotionId, what the sync uses). { ok, token, database } or { ok: false, error, field }.
	 */
	function checkNotion({ token, hasToken, database }) {
		let t = String(token || "").trim();
		let db = String(database || "").trim();
		if (!t && !hasToken) return { ok: false, error: "notionNeedToken", field: "token" };
		if (!ZB().notion.parseNotionId(db)) return { ok: false, error: "notionBadDatabase", field: "database" };
		return { ok: true, token: t, database: db };
	}

	/**
	 * The format of an API key (no network: a test call would cost money). OpenAI-compatible services
	 * (a base URL is set) use keys of their own, so only an obvious Claude key is refused there.
	 * { ok, key } or { ok: false, error }.
	 */
	function checkKey(provider, key, opts = {}) {
		key = String(key || "").trim();
		if (!key) return { ok: false, error: "empty" };
		if (provider === "openrouter") {
			if (/^sk-ant-/.test(key)) return { ok: false, error: "aiKeyWrongProvider" };
			return /^sk-or-[\w-]{16,}$/.test(key) ? { ok: true, key } : { ok: false, error: "aiKeyBadOpenRouter" };
		}
		if (provider === "openai") {
			if (/^sk-ant-/.test(key)) return { ok: false, error: "aiKeyWrongProvider" };
			if (opts.baseURL) return /\s/.test(key) ? { ok: false, error: "aiKeyBadOpenAI" } : { ok: true, key };
			return /^sk-[\w-]{16,}$/.test(key) ? { ok: true, key } : { ok: false, error: "aiKeyBadOpenAI" };
		}
		return /^sk-ant-[\w-]{16,}$/.test(key) ? { ok: true, key } : { ok: false, error: "aiKeyBadClaude" };
	}

	// ---------- what the steps act on ----------

	function defaultDeps() {
		return {
			/** The native folder picker (Zotero's FilePicker, as the settings pane's 選擇資料夾…). */
			async pickFolder(win, title) {
				let CU = (win && win.ChromeUtils) || root.ChromeUtils;
				const { FilePicker } = CU.importESModule("chrome://zotero/content/modules/filePicker.mjs");
				let fp = new FilePicker();
				fp.init(win, title, fp.modeGetFolder);
				if (await fp.show() !== fp.returnOK) return null;
				return fp.file;
			},
			checkVault,
			// 一般資料夾: the default (文件／ZotMax 筆記) and creating the folder on 下一步
			defaultFolder: () => ZB().main.defaultNotesFolder(),
			makeDirectory: path => IOUtils.makeDirectory(path, { createAncestors: true, ignoreExisting: true }),
			secrets: ZB().secrets,
			testNotion: words => ZB().main.testNotion(words),
			// 「幫我建立 Notion 資料庫」: the pages the stored token sees, and one database under a page
			listPages: () => ZB().main.listNotionPages(),
			createDatabase: parentPageId => ZB().main.createNotionDatabase({ parentPageId }),
			launch: url => Zotero.launchURL(url),
			// A note of the plain folder by its folder-relative path (main.openNote: the system's Markdown app)
			openNote: rel => ZB().main.openNote(null, rel),
			launchFile: path => Zotero.launchFile(path),
			findItem,
			runLocal: item => ZB().main.run([item], { targets: ["obsidian"], ai: "reuse" }),
			runSync: item => C().execute(C().get("sync-no-ai"), C().fromContext("item", { items: [item], collectionTreeRows: [] })),
			noteLinks: item => ZB().main.noteLinks(item),
			literatureNote: item => ZB().main.literatureNote(item),
			openSettings: section => C().openSettings(section),
			shortcut: () => (ZB().palette ? ZB().palette.shortcutLabel() : ""),
		};
	}

	/**
	 * The item to try: the literature item selected in the main window, else the first one in the item
	 * list on screen, else the first in the library. Resolves to { item, source: "selected" | "first" } or null.
	 */
	async function findItem(win) {
		let sel = C().fromWindow(win, "palette");
		let selected = ZB().adapter.toRegularItems(sel.items || []);
		if (selected.length) return { item: selected[0], source: "selected" };
		let pane = (win && win.ZoteroPane) || null;
		try {
			let sorted = pane && pane.getSortedItems ? pane.getSortedItems() : [];
			let first = ZB().adapter.toRegularItems(sorted || [])[0];
			if (first) return { item: first, source: "first" };
		}
		catch (e) {}
		try {
			let libraryID = (pane && pane.getSelectedLibraryID && pane.getSelectedLibraryID()) || Zotero.Libraries.userLibraryID;
			let all = await Zotero.Items.getAll(libraryID, true);
			let first = ZB().adapter.toRegularItems(all || [])[0];
			if (first) return { item: first, source: "first" };
		}
		catch (e) {}
		return null;
	}

	/**
	 * Where a sync can write now: { obsidian, folder, notion, path }. A notes folder (obsidian.vaultPath) is an
	 * Obsidian vault or, with notes.app "folder", a plain folder; Notion needs a database and a stored token.
	 */
	async function targets(deps) {
		let notion = false;
		if (String(pref("notion.database") || "").trim()) {
			try {
				notion = !!String((await deps.secrets.get("notionToken")) || "").trim();
			}
			catch (e) {
				notion = false;
			}
		}
		let path = String(pref("obsidian.vaultPath") || "").trim();
		let folder = !!path && pref("notes.app") === "folder";
		return { obsidian: !!path && !folder, folder, notion, path };
	}

	async function hasSecret(deps, name) {
		try {
			return !!String((await deps.secrets.get(name)) || "").trim();
		}
		catch (e) {
			return false;
		}
	}

	// ---------- texts ----------

	/** STRINGS plus every feature's name (feature_<id>), for the 會打開／會關掉 lines. */
	function allStrings() {
		let out = Object.assign({}, STRINGS);
		for (let f of ZB().features.FEATURES) out[`feature_${f.id}`] = [f.l10n.name, f.label];
		return out;
	}

	function fill(text, args) {
		return String(text).replace(/\{ \$(\w+) \}/g, (m, k) => (args && args[k] !== undefined ? String(args[k]) : m));
	}

	/**
	 * string(name, args) in Zotero's interface language: the main window's Fluent (it carries
	 * zotero-bridge.ftl), else the text in this file.
	 */
	async function localize(doc) {
		return ZB().palette.localizeStrings(doc, allStrings());
	}

	/** The language these texts are in: ZotMax's, or Zotero's where Fluent translated them (languages.js fluent()). */
	function languageOf(string) {
		let L = ZB().languages;
		return string("title") === STRINGS.title[1] ? L.language : L.LANGUAGES.find(([id]) => id !== L.language)[0];
	}

	function fallbackString(name, args) {
		return fill((STRINGS[name] || allStrings()[name])[1], args);
	}

	// ---------- rendering ----------

	/**
	 * Draw the wizard (or, opts.mode "upgrade", the one-screen upgrade window) into `rootEl`. opts:
	 * string (localize()), win (the main window), deps (defaultDeps(), overridable for tests), onClose()
	 * (Esc; 維持現在的樣子), onFinish() (完成; 套用), onOpenSettings(). Returns { step(), go(name), next(),
	 * alt(), skip(), back(), status(), busy() } for tests; next/alt/skip/back resolve when the step's
	 * writes are done.
	 */
	function render(doc, rootEl, opts) {
		let upgradeMode = opts.mode === "upgrade";
		let steps = upgradeMode ? ["upgrade"] : STEPS;
		let string = opts.string || fallbackString;
		let language = languageOf(string);
		let deps = Object.assign(defaultDeps(), opts.deps || {});
		let win = opts.win || null;
		let F = ZB().features;
		let h = (tag, attrs = {}, ...children) => {
			let el = doc.createElementNS(HTML_NS, tag);
			for (let [k, v] of Object.entries(attrs)) {
				if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? "" : v);
			}
			for (let c of children) {
				if (c !== null && c !== undefined) el.append(c);
			}
			return el;
		};
		let t = (name, args) => string(name, args);
		let listen = (el, type, fn) => {
			el.addEventListener(type, (ev) => {
				if (!alive()) return;
				try {
					let r = fn(ev);
					if (r && r.catch) r.catch(log);
				}
				catch (e) {
					log(e);
				}
			});
		};

		/** An error in words: Notion's known ones in the wizard's language, else its own message. */
		let why = e => (e && e.reason && STRINGS[`notionError_${e.reason}`] ? t(`notionError_${e.reason}`) : (e && e.message) || e);
		let listed = names => names.join(language === ZB().languages.ZH ? "、" : ", ");

		rootEl.replaceChildren();

		// ---------- frame: head (title, step count, language, step list), body, bottom (status, buttons, keys) ----------

		let title = h("p", { class: "zb-su-title" });
		let count = h("p", { class: "zb-su-count", id: "zb-su-count" });
		let languages = h("div", { class: "zb-su-languages", id: "zb-su-languages", role: "group" });
		let languageButtons = ZB().languages.LANGUAGES.map(([id, name]) => {
			let b = h("button", { type: "button", id: `zb-su-language-${id}`, class: "zb-su-language", lang: id, value: id }, name);
			listen(b, "click", () => setLanguage(id));
			languages.append(b);
			return b;
		});
		let stepList = h("ol", { class: "zb-su-steps" });
		let stepItems = new Map();
		STEPS.forEach((name, i) => {
			let li = h("li", { class: "zb-su-steps-item", "data-zb-step": name },
				h("span", { class: "zb-su-steps-num", "aria-hidden": "true" }, String(i + 1)), " ", h("span", { class: "zb-su-steps-name" }));
			stepItems.set(name, li);
			stepList.append(li);
		});
		let head = h("div", { class: "zb-su-head" },
			h("div", { class: "zb-su-head-line" }, title, count, languages),
			stepList);
		// The upgrade window is one screen: no step list, no 上一步; its heading says what it is
		head.hidden = upgradeMode;
		let body = h("div", { class: "zb-su-body" });
		let status = h("p", { id: "zb-su-status", class: "zb-su-status", role: "status", "aria-live": "polite" });
		let backButton = h("button", { type: "button", id: "zb-su-back", class: "zb-su-back" });
		let skipButton = h("button", { type: "button", id: "zb-su-skip", class: "zb-su-skip" });
		// A second way on, shown only when a step defines one (the identity step's 「套用，再接上…」)
		let altButton = h("button", { type: "button", id: "zb-su-alt", class: "zb-su-alt" }, "");
		altButton.hidden = true;
		let nextButton = h("button", { type: "button", id: "zb-su-next", class: "zb-su-next zb-su-primary" });
		let actions = h("div", { class: "zb-su-actions" }, backButton, h("span", { class: "zb-su-spacer" }), skipButton, altButton, nextButton);
		let foot = h("p", { class: "zb-su-foot" });
		foot.hidden = upgradeMode;
		rootEl.append(head, body, h("div", { class: "zb-su-bottom" }, status, actions, foot));

		// trail: the steps the user came through, for 上一步 (開始使用 jumps from 身分 straight to 完成)
		let localOnly = false;
		let state = { index: 0, busy: false, view: null, trail: [] };

		/** The texts around the steps, and the window's title. */
		function frameTexts() {
			rootEl.setAttribute("lang", language);
			try {
				let windowTitle = t(upgradeMode ? "upgradeTitle" : "title");
				doc.title = windowTitle;
				if (doc.documentElement) doc.documentElement.setAttribute("title", windowTitle);
			}
			catch (e) {}
			title.textContent = t("title");
			languages.setAttribute("aria-label", t("languageLabel"));
			for (let b of languageButtons) {
				b.setAttribute("aria-pressed", String(b.value === language && b.value === ZB().languages.language));
				b.setAttribute("title", t("languageHint"));
			}
			stepList.setAttribute("aria-label", t("stepsLabel"));
			for (let [name, li] of stepItems) li.querySelector(".zb-su-steps-name").textContent = t(`step_${name}`);
			backButton.textContent = t("back");
			foot.textContent = t("foot");
		}

		/**
		 * 中文／English: all of ZotMax in that language (opts.onLanguage: the add-on starts again and opens the
		 * wizard here). Nothing is saved but the language. Resolves false when nothing changes.
		 */
		async function setLanguage(id) {
			if (state.busy || !opts.onLanguage || (id === language && id === ZB().languages.language)) return false;
			setBusy(true);
			try {
				return await opts.onLanguage(id, {
					language: id, step: steps[state.index], trail: state.trail,
					inputs: [...body.querySelectorAll("input")].map(el => ({ id: el.id, value: el.value, checked: el.checked })),
				});
			}
			catch (e) {
				log(e);
				if (alive()) say(t("languageFailed", { error: e.message || e }), "error");
				return false;
			}
			finally {
				if (alive()) setBusy(false);
			}
		}

		/** Put back what was typed or chosen before the language changed, as if the user had done it. */
		function restore(inputs) {
			let win2 = doc.defaultView;
			for (let kind of ["radio", "checkbox", "text"]) {
				for (let was of inputs) {
					let el = was.id && doc.getElementById(was.id);
					let toggle = el && (el.type === "radio" || el.type === "checkbox");
					if (!el || (kind === "text" ? toggle : el.type !== kind)) continue;
					if (toggle ? el.checked === was.checked : el.value === was.value) continue;
					if (toggle) el.checked = was.checked;
					else el.value = was.value;
					// So the step shows the right boxes, checks and buttons
					if (toggle && !was.checked) continue;
					if (!toggle) el.dispatchEvent(new win2.Event("input"));
					el.dispatchEvent(new win2.Event("change"));
				}
			}
		}

		function say(text, kind) {
			status.textContent = text || "";
			status.classList.toggle("is-error", kind === "error");
		}

		function setBusy(on) {
			state.busy = on;
			for (let b of [backButton, skipButton, altButton, nextButton, ...languageButtons]) {
				if (on) b.setAttribute("aria-busy", "true");
				else b.removeAttribute("aria-busy");
			}
			backButton.disabled = on || state.index === 0;
			skipButton.disabled = on;
			for (let b of languageButtons) b.disabled = on;
			altButton.disabled = on;
			nextButton.disabled = on || !!(state.view && state.view.nextDisabled && state.view.nextDisabled());
			// A step whose main button depends on a choice (the AI step: 儲存並繼續 or 用網頁版 AI)
			if (state.view && typeof state.view.nextLabel === "function") nextButton.textContent = t(state.view.nextLabel());
		}

		function heading(id, name) {
			return h("h1", { id, class: "zb-su-heading", tabindex: "-1" }, t(name));
		}

		/** A native radio as the whole option (DESIGN.md › Preset options). */
		function option(group, value, nameText, descText, extra) {
			let id = `zb-su-${group}-${value}`;
			let radio = h("input", { type: "radio", name: `zb-su-${group}`, value, id, "aria-describedby": `${id}-desc` });
			let label = h("label", { class: "zb-su-option", for: id }, radio,
				h("span", { class: "zb-su-option-text" },
					h("span", { class: "zb-su-option-name" }, nameText, extra || null),
					h("span", { class: "zb-su-option-desc", id: `${id}-desc` }, descText)));
			return { radio, label };
		}

		// A radio's choice: "change" for the user's click, "click" too, since Gecko does not fire
		// "change" for a script's radio.click() (the e2e test, assistive tools)
		function onPick(radio, fn) {
			listen(radio, "change", fn);
			listen(radio, "click", fn);
		}

		function checked(name) {
			let r = body.querySelector(`input[name="zb-su-${name}"]:checked`);
			return r ? r.value : null;
		}

		function invalid(input, on) {
			if (!input) return;
			if (on) input.setAttribute("aria-invalid", "true");
			else input.removeAttribute("aria-invalid");
		}

		// ---------- identities (the first step and the upgrade window) ----------

		/**
		 * The three identity options, `chosen` checked; 🎓 tagged 預設. Returns { labels, picked() } (the
		 * checked identity, read from the radios themselves: the step is not in the window yet at first).
		 */
		function identityOptions(chosen) {
			let opts3 = F.IDENTITY_ORDER.map(name => option("identity", name, t(`identity_${name}`), t(`identity_${name}_desc`),
				name === "graduate" ? h("span", { class: "zb-su-tag" }, t("identityDefault")) : null));
			for (let o of opts3) if (o.radio.value === chosen) o.radio.checked = true;
			let picked = () => {
				let o = opts3.find(x => x.radio.checked);
				return o ? o.radio.value : null;
			};
			return { labels: opts3.map(o => o.label), radios: opts3.map(o => o.radio), picked };
		}

		/** 會打開／會關掉 if `name` were applied with its switches; [] when nothing would change. */
		function diffLines(name) {
			if (!name) return [];
			let d = F.identityDiff(name);
			let list = ids => listed(ids.map(id => t(`feature_${id}`)));
			let lines = [];
			if (d.on.length) lines.push(t("identityWillOn", { list: list(d.on) }));
			if (d.off.length) lines.push(t("identityWillOff", { list: list(d.off) }));
			return lines;
		}

		function showDiff(el, lines) {
			el.replaceChildren(...lines.map(line => h("p", { class: "zb-su-diff-line" }, line)));
			el.hidden = !lines.length;
		}

		// ---------- the steps ----------

		let views = {
			identity() {
				localOnly = false;
				let choice = identityOptions(F.identity());
				// What 開始使用 would turn on or off (a reopened wizard whose switches differ; another identity)
				let diff = h("div", { id: "zb-su-identity-diff", class: "zb-su-diff", role: "status", "aria-live": "polite" });
				let update = () => showDiff(diff, diffLines(choice.picked()));
				for (let r of choice.radios) onPick(r, update);
				update();
				let el = h("section", { class: "zb-su-step", "data-zb-step": "identity", "aria-labelledby": "zb-su-h-identity" },
					heading("zb-su-h-identity", "identityTitle"),
					h("p", { class: "zb-su-lead" }, t("identityLead")),
					h("div", { class: "zb-su-options zb-su-identities", role: "radiogroup", "aria-labelledby": "zb-su-h-identity" }, ...choice.labels),
					h("p", { class: "zb-su-hint" }, t("identityHint")),
					diff);
				// Never silently switch an existing destination.
				if (!pref("obsidian.vaultPath") && !pref("notion.database")) {
					let quick = h("button", { type: "button", id: "zb-su-quick", class: "zb-su-primary" }, t("quickStart"));
					let more = h("details", {}, h("summary", {}, t("quickMore")), ...Array.from(el.children).slice(1));
					el.append(h("p", { class: "zb-su-lead" }, t("quickIntro")), quick, more);
					listen(quick, "click", async () => {
						if (state.busy) return;
						quick.disabled = true;
						setBusy(true);
						try {
							let path = await deps.pickFolder(doc.defaultView, t("vaultPickTitle"));
							if (!alive() || !path) return;
							let found = await deps.checkVault(path);
							if (!alive()) return;
							if (found.state !== "vault") return say(t("quickWrong"), "error");
							setPref("obsidian.vaultPath", path);
							setPref("notes.app", "obsidian");
							localOnly = true;
							await go("try");
						}
						catch (e) { if (alive()) say(why(e), "error"); }
						finally { if (alive()) { quick.disabled = false; setBusy(false); } }
					});
				}
				// The identity with its switches (the user sees what changes), then 完成 or 筆記放哪裡
				let apply = (to) => {
					let name = choice.picked();
					if (!name) return to;
					F.applyIdentity(name);
					say(t("identitySaved", { name: t(`identity_${name}`) }));
					return to;
				};
				return {
					el,
					nextLabel: "startNow",
					altLabel: "continue",
					next: async () => apply("done"),
					alt: async () => apply("notes"),
				};
			},

			notes() {
				let vaultPath = String(pref("obsidian.vaultPath") || "").trim();
				let plainFolder = !!vaultPath && pref("notes.app") === "folder";
				let database = String(pref("notion.database") || "").trim();
				let opts4 = [
					option("notes", "obsidian", t("notesObsidian"), t("notesObsidianDesc")),
					option("notes", "folder", t("notesFolder"), t("notesFolderDesc")),
					option("notes", "notion", t("notesNotion"), t("notesNotionDesc")),
					option("notes", "both", t("notesBoth"), t("notesBothDesc")),
					option("notes", "none", t("notesNone"), t("notesNoneDesc")),
				];
				let initial = plainFolder ? "folder" : vaultPath && database ? "both" : vaultPath ? "obsidian" : database ? "notion" : null;
				for (let o of opts4) if (o.radio.value === initial) o.radio.checked = true;
				// From the radios themselves: the step is not in the window yet when its boxes are first shown
				let picked = () => {
					let o = opts4.find(x => x.radio.checked);
					return o ? o.radio.value : null;
				};

				// 沒有 Obsidian：一般資料夾 (notes.app "folder"; the path in obsidian.vaultPath, as a vault's)
				let folderInput = h("input", { type: "text", id: "zb-su-folder", class: "zb-su-input", autocomplete: "off", spellcheck: "false",
					"aria-describedby": "zb-su-folder-hint" });
				let defaultFolder = "";
				try {
					defaultFolder = String(deps.defaultFolder() || "");
				}
				catch (e) {
					log(e);
				}
				folderInput.value = plainFolder ? vaultPath : defaultFolder;
				let folderPick = h("button", { type: "button", id: "zb-su-folder-pick" }, t("folderChoose"));
				listen(folderInput, "input", () => invalid(folderInput, false));
				listen(folderPick, "click", async () => {
					let path = await deps.pickFolder(doc.defaultView, t("notesFolder"));
					if (!path || !alive()) return;
					folderInput.value = path;
					invalid(folderInput, false);
				});
				let folderBox = h("fieldset", { class: "zb-su-box", "data-zb-box": "folder" },
					h("legend", {}, t("notesFolder")),
					h("label", { class: "zb-su-label", for: "zb-su-folder" }, t("folderLabel")),
					h("div", { class: "zb-su-row" }, folderInput, folderPick),
					h("p", { class: "zb-su-hint", id: "zb-su-folder-hint" }, t("folderHint")));

				/** 下一步 with 一般資料夾: the folder is created (a file there is refused), then the two prefs. */
				async function saveFolder() {
					let path = folderInput.value.trim();
					let refuse = (name) => {
						invalid(folderInput, true);
						say(t(name), "error");
						folderInput.focus();
						return false;
					};
					if (!path) return refuse("vaultEmpty");
					let found = await deps.checkVault(path);
					if (found.state === "file") return refuse("folderFile");
					await deps.makeDirectory(path);
					invalid(folderInput, false);
					setPref("obsidian.vaultPath", path);
					setPref("notes.app", "folder");
					return true;
				}

				// Obsidian
				let vaultInput = h("input", { type: "text", id: "zb-su-vault", class: "zb-su-input", autocomplete: "off", spellcheck: "false",
					"aria-describedby": "zb-su-vault-hint zb-su-vault-check" });
				vaultInput.value = vaultPath;
				let pick = h("button", { type: "button", id: "zb-su-vault-pick" }, t("vaultPick"));
				let vaultCheck = h("p", { id: "zb-su-vault-check", class: "zb-su-check", role: "status", "aria-live": "polite" });
				let lastCheck = null;
				let runCheck = async () => {
					let path = vaultInput.value;
					let result = await deps.checkVault(path);
					if (!alive() || vaultInput.value !== path) return result;
					lastCheck = result;
					vaultCheck.setAttribute("data-zb-state", result.state);
					let words = { empty: "vaultEmpty", missing: "vaultMissing", file: "vaultFile", vault: "vaultOK", folder: "vaultFolder" };
					vaultCheck.textContent = t(words[result.state]);
					vaultCheck.classList.toggle("is-error", !result.ok && result.state !== "empty");
					invalid(vaultInput, !result.ok && result.state !== "empty");
					return result;
				};
				listen(vaultInput, "change", runCheck);
				listen(pick, "click", async () => {
					let path = await deps.pickFolder(doc.defaultView, t("vaultPickTitle"));
					if (!path || !alive()) return;
					vaultInput.value = path;
					await runCheck();
				});
				let obsidianBox = h("fieldset", { class: "zb-su-box", "data-zb-box": "obsidian" },
					h("legend", {}, t("notesObsidian")),
					h("label", { class: "zb-su-label", for: "zb-su-vault" }, t("vaultLabel")),
					h("div", { class: "zb-su-row" }, vaultInput, pick),
					h("p", { class: "zb-su-hint", id: "zb-su-vault-hint" }, t("vaultHint", { name: pref("obsidian.folder") || "Zotero" })),
					vaultCheck);

				// Notion
				let tokenInput = h("input", { type: "password", id: "zb-su-notion-token", class: "zb-su-input", autocomplete: "off", placeholder: "ntn_…",
					"aria-describedby": "zb-su-notion-token-saved" });
				let tokenSaved = h("p", { class: "zb-su-hint", id: "zb-su-notion-token-saved" });
				let hasToken = false;
				let tokenReady = hasSecret(deps, "notionToken").then((has) => {
					if (!alive()) return;
					hasToken = has;
					tokenSaved.textContent = has ? t("notionTokenSaved") : "";
				});
				let dbInput = h("input", { type: "text", id: "zb-su-notion-database", class: "zb-su-input", autocomplete: "off", spellcheck: "false",
					placeholder: "https://www.notion.so/…" });
				dbInput.value = database;
				let test = h("button", { type: "button", id: "zb-su-notion-test" }, t("notionTest"));
				let testResult = h("pre", { id: "zb-su-notion-result", class: "zb-su-result", role: "status", "aria-live": "polite" });
				let howto = h("button", { type: "button", class: "zb-su-link", id: "zb-su-notion-howto" }, t("notionHowto"));
				listen(howto, "click", () => deps.launch(ZB().languages.language === "en-US" ? GUIDE_URL_EN : SITE_URL));

				// 「還沒有資料庫？讓 ZotMax 幫你建立」: shown once there is a token and while the link is empty.
				// 找… lists the pages the integration sees; only 「在這個頁面建立資料庫」 creates, one per click.
				let find = h("button", { type: "button", id: "zb-su-notion-find" }, t("notionFind"));
				let pagesList = h("div", { class: "zb-su-pages", id: "zb-su-notion-pages", role: "radiogroup", "aria-label": t("notionPages") });
				pagesList.hidden = true;
				let createRun = h("button", { type: "button", id: "zb-su-notion-create-run", class: "zb-su-primary" }, t("notionCreateRun"));
				createRun.hidden = true;
				let refresh = h("button", { type: "button", id: "zb-su-notion-refresh" }, t("notionRefresh"));
				let noPages = h("div", { class: "zb-su-noshare", id: "zb-su-notion-no-pages" },
					h("p", { class: "zb-su-hint" }, t("notionNoPages")),
					h("ol", { class: "zb-su-howto" }, h("li", {}, t("notionShare1")), h("li", {}, t("notionShare2")), h("li", {}, t("notionShare3"))),
					h("div", { class: "zb-su-row" }, refresh));
				noPages.hidden = true;
				let createStatus = h("p", { id: "zb-su-notion-create-status", class: "zb-su-check", role: "status", "aria-live": "polite" });
				let createBox = h("div", { class: "zb-su-create", id: "zb-su-notion-create" },
					h("p", { class: "zb-su-create-title" }, t("notionCreateTitle")),
					h("p", { class: "zb-su-hint" }, t("notionCreateLead")),
					h("div", { class: "zb-su-row" }, find),
					pagesList, noPages,
					h("div", { class: "zb-su-row" }, createRun),
					createStatus);
				let createdNote = h("p", { id: "zb-su-notion-created", class: "zb-su-check", role: "status", "aria-live": "polite" });
				let created = false;
				let foundPages = [];
				let showCreate = () => {
					createBox.hidden = created || !(hasToken || tokenInput.value.trim()) || !!dbInput.value.trim();
				};
				listen(tokenInput, "input", showCreate);
				listen(dbInput, "input", showCreate);
				tokenReady.then(() => {
					if (alive()) showCreate();
				});

				let notionBox = h("fieldset", { class: "zb-su-box", "data-zb-box": "notion" },
					h("legend", {}, t("notesNotion")),
					h("p", { class: "zb-su-hint" }, t("notionLead")),
					h("ol", { class: "zb-su-howto" }, h("li", {}, t("notionStep1")), h("li", {}, t("notionStep2")), h("li", {}, t("notionStep3"))),
					h("p", { class: "zb-su-hint" }, howto),
					h("label", { class: "zb-su-label", for: "zb-su-notion-token" }, t("notionToken")),
					tokenInput, tokenSaved,
					h("label", { class: "zb-su-label", for: "zb-su-notion-database" }, t("notionDatabase")),
					dbInput,
					createdNote,
					createBox,
					h("div", { class: "zb-su-row" }, test, h("span", { class: "zb-su-hint" }, t("notionTestHint"))),
					testResult);
				showCreate();

				let show = () => {
					let c = picked();
					obsidianBox.hidden = !(c === "obsidian" || c === "both");
					folderBox.hidden = c !== "folder";
					notionBox.hidden = !(c === "notion" || c === "both");
				};
				for (let o of opts4) onPick(o.radio, show);

				/** A token typed into the field goes to the login manager (secrets.js), never to prefs. */
				async function saveToken(value) {
					await deps.secrets.set("notionToken", value);
					tokenInput.value = "";
					hasToken = true;
					tokenSaved.textContent = t("notionTokenSaved");
				}

				async function saveNotion() {
					let check = checkNotion({ token: tokenInput.value, hasToken, database: dbInput.value });
					invalid(tokenInput, check.field === "token");
					invalid(dbInput, check.field === "database");
					if (!check.ok) {
						say(t(check.error), "error");
						(check.field === "token" ? tokenInput : dbInput).focus();
						return false;
					}
					if (check.token) await saveToken(check.token);
					setPref("notion.database", check.database);
					return true;
				}

				/** 測試連線: save the token and link, then main.testNotion's lines. The caller holds busy. */
				async function testConnection() {
					test.disabled = true;
					test.setAttribute("aria-busy", "true");
					testResult.textContent = t("notionTesting");
					try {
						if (!(await saveNotion())) {
							testResult.textContent = "";
							return;
						}
						say("");
						let lines = await deps.testNotion({
							defaultName: t("notionDefault"),
							ok: (name, added) => (added.length ? t("notionTestAdded", { name, list: listed(added) }) : t("notionTestOK", { name })),
							failed: (name, e) => t("notionTestFailed", { name, error: why(e) }),
						});
						if (!alive()) return;
						testResult.textContent = (lines || []).join("\n");
					}
					catch (e) {
						if (!alive()) return;
						testResult.textContent = t("notionFailed", { error: why(e) });
					}
					finally {
						if (alive()) {
							test.disabled = false;
							test.removeAttribute("aria-busy");
						}
					}
				}

				listen(test, "click", async () => {
					if (state.busy) return;
					setBusy(true);
					try {
						await testConnection();
					}
					finally {
						if (alive()) setBusy(false);
					}
				});

				function renderPages(pages) {
					foundPages = pages || [];
					pagesList.replaceChildren();
					for (let [i, page] of foundPages.entries()) {
						let id = `zb-su-notion-page-${i}`;
						let radio = h("input", { type: "radio", name: "zb-su-notion-page", value: page.id, id });
						if (foundPages.length === 1) radio.checked = true;
						onPick(radio, () => {
							createStatus.textContent = "";
							createStatus.classList.remove("is-error");
						});
						pagesList.append(h("label", { class: "zb-su-radio zb-su-page", for: id }, radio,
							h("span", {}, `${page.icon ? `${page.icon} ` : ""}${page.title || t("notionUntitled")}`)));
					}
					pagesList.hidden = !foundPages.length;
					createRun.hidden = !foundPages.length;
					noPages.hidden = !!foundPages.length;
				}

				async function findPages() {
					if (state.busy) return;
					let typed = tokenInput.value.trim();
					if (!typed && !hasToken) {
						invalid(tokenInput, true);
						say(t("notionNeedToken"), "error");
						tokenInput.focus();
						return;
					}
					invalid(tokenInput, false);
					setBusy(true);
					for (let b of [find, refresh]) {
						b.disabled = true;
						b.setAttribute("aria-busy", "true");
					}
					createStatus.classList.remove("is-error");
					createStatus.textContent = t("notionFinding");
					try {
						if (typed) await saveToken(typed);
						let pages = await deps.listPages();
						if (!alive()) return;
						createStatus.textContent = "";
						renderPages(pages);
					}
					catch (e) {
						if (!alive()) return;
						renderPages([]);
						noPages.hidden = true;
						createStatus.classList.add("is-error");
						createStatus.textContent = t("notionFindFailed", { error: why(e) });
					}
					finally {
						if (alive()) {
							for (let b of [find, refresh]) {
								b.disabled = false;
								b.removeAttribute("aria-busy");
							}
							setBusy(false);
						}
					}
				}
				listen(find, "click", findPages);
				listen(refresh, "click", findPages);

				listen(createRun, "click", async () => {
					if (state.busy || created) return;
					let pageId = checked("notion-page");
					let page = foundPages.find(p => p.id === pageId);
					if (!page) {
						createStatus.classList.add("is-error");
						createStatus.textContent = t("notionPickPage");
						return;
					}
					setBusy(true);
					createRun.disabled = true;
					createRun.setAttribute("aria-busy", "true");
					createStatus.classList.remove("is-error");
					createStatus.textContent = t("notionCreating");
					try {
						let db = await deps.createDatabase(page.id);
						if (!alive()) return;
						created = true;
						// The link in the field and in prefs, as if pasted; then the usual 測試連線
						dbInput.value = db.url;
						invalid(dbInput, false);
						setPref("notion.database", db.url);
						showCreate();
						createdNote.textContent = t("notionCreated", { name: page.title || t("notionUntitled") });
						await testConnection();
					}
					catch (e) {
						if (!alive()) return;
						createStatus.classList.add("is-error");
						createStatus.textContent = t("notionCreateFailed", { error: why(e) });
					}
					finally {
						if (alive()) {
							createRun.disabled = false;
							createRun.removeAttribute("aria-busy");
							setBusy(false);
						}
					}
				});

				let el = h("section", { class: "zb-su-step", "data-zb-step": "notes", "aria-labelledby": "zb-su-h-notes" },
					heading("zb-su-h-notes", "notesTitle"),
					h("p", { class: "zb-su-lead" }, t("notesLead")),
					h("div", { class: "zb-su-options", role: "radiogroup", "aria-labelledby": "zb-su-h-notes" }, ...opts4.map(o => o.label)),
					obsidianBox, folderBox, notionBox);
				show();
				let ready = Promise.all([tokenReady, vaultPath ? runCheck() : null]).catch(log);
				return {
					el,
					ready,
					async next() {
						await tokenReady;
						let c = picked();
						if (!c) {
							say(t("notesChoose"), "error");
							return false;
						}
						if (c === "none") return true;
						if (c === "folder") {
							if (!(await saveFolder())) return false;
							say(t("notesSaved"));
							return true;
						}
						if (c === "obsidian" || c === "both") {
							let result = lastCheck && lastCheck.path === vaultInput.value.trim() ? lastCheck : await runCheck();
							if (!result.ok) {
								say(t(result.state === "empty" ? "vaultEmpty" : result.state === "file" ? "vaultFile" : "vaultMissing"), "error");
								vaultInput.focus();
								return false;
							}
						}
						// Notion first: its check can still refuse, and then nothing is written
						if ((c === "notion" || c === "both") && !(await saveNotion())) return false;
						if (c === "obsidian" || c === "both") {
							setPref("obsidian.vaultPath", vaultInput.value.trim());
							setPref("notes.app", "obsidian");
						}
						say(t("notesSaved"));
						return true;
					},
				};
			},

			ai() {
				// Claude, OpenAI, OpenRouter (keys) or 網頁版 AI (no key: manual-ai.js)
				let ORDER = ["anthropic", "openai", "openrouter", "manual"];
				let LABELS = { anthropic: "aiClaude", openai: "aiOpenAI", openrouter: "aiOpenRouter", manual: "aiManual" };
				let WHERE = { anthropic: "aiKeyWhereClaude", openai: "aiKeyWhereOpenAI", openrouter: "aiKeyWhereOpenRouter" };
				let PLACEHOLDER = { anthropic: "sk-ant-…", openai: "sk-…", openrouter: "sk-or-…" };
				let current = ORDER.includes(pref("llm.provider")) ? pref("llm.provider") : "anthropic";
				let radios = {};
				for (let p of ORDER) radios[p] = h("input", { type: "radio", name: "zb-su-provider", value: p, id: `zb-su-provider-${p}` });
				radios[current].checked = true;
				let keyInput = h("input", { type: "password", id: "zb-su-ai-key", class: "zb-su-input", autocomplete: "off",
					"aria-describedby": "zb-su-ai-where zb-su-ai-saved" });
				let keyLabel = h("label", { class: "zb-su-label", for: "zb-su-ai-key" }, t("aiKey"));
				let where = h("p", { class: "zb-su-hint", id: "zb-su-ai-where" });
				let saved = h("p", { class: "zb-su-hint", id: "zb-su-ai-saved" });
				let keys = h("button", { type: "button", id: "zb-su-router-keys" }, t("routerKeys"));
				listen(keys, "click", () => deps.launch("https://openrouter.ai/keys"));
				let lastProvider;
				let chosen = () => ORDER.find(p => radios[p].checked) || "anthropic";
				let refresh = () => {
					let p = chosen();
					if (p !== lastProvider) keyInput.value = "";
					lastProvider = p;
					keys.hidden = p !== "openrouter";
					let manual = p === "manual";
					keyLabel.hidden = manual;
					keyInput.hidden = manual;
					where.textContent = t(manual ? "aiManualHint" : WHERE[p]);
					keyInput.setAttribute("placeholder", PLACEHOLDER[p] || "");
					saved.textContent = "";
					if (!manual) {
						hasSecret(deps, KEY_NAMES[p]).then((has) => {
							if (alive() && chosen() === p) saved.textContent = has ? t("aiKeySaved", { name: PROVIDER_NAMES[p] }) : "";
						});
					}
					invalid(keyInput, false);
					setBusy(state.busy);
				};
				for (let p of ORDER) onPick(radios[p], refresh);
				listen(keyInput, "input", () => setBusy(state.busy));
				let el = h("section", { class: "zb-su-step", "data-zb-step": "ai", "aria-labelledby": "zb-su-h-ai" },
					heading("zb-su-h-ai", "aiTitle"),
					h("p", { class: "zb-su-lead" }, t("aiLead")),
					h("ul", { class: "zb-su-points" }, h("li", {}, t("aiCost")), h("li", {}, t("aiOptional"))),
					h("fieldset", { class: "zb-su-box" },
						h("legend", {}, t("aiProvider")),
						h("div", { class: "zb-su-row", role: "radiogroup", "aria-label": t("aiProvider") },
							...ORDER.map(p => h("label", { class: "zb-su-radio", for: `zb-su-provider-${p}` }, radios[p], t(LABELS[p])))),
						keyLabel, keyInput, where, keys, saved));
				refresh();
				return {
					el,
					// 略過 is the prominent way on: 儲存並繼續 waits for a key (網頁版 AI needs none)
					skipLabel: "aiSkip",
					skipPrimary: true,
					nextLabel: () => (chosen() === "manual" ? "aiManualNext" : "aiSave"),
					nextDisabled: () => chosen() !== "manual" && !keyInput.value.trim(),
					async next() {
						let p = chosen();
						if (p === "manual") {
							setPref("llm.provider", "manual");
							say(t("aiManualSaved"));
							return true;
						}
						let check = checkKey(p, keyInput.value, { baseURL: String(pref("llm.openaiBaseURL") || "").trim() });
						if (check.error === "empty") return true;
						if (!check.ok) {
							invalid(keyInput, true);
							say(t(check.error), "error");
							keyInput.focus();
							return false;
						}
						invalid(keyInput, false);
						// The key goes to the login manager (secrets.js), never to prefs or the debug output
						await deps.secrets.set(KEY_NAMES[p], check.key);
						keyInput.value = "";
						setPref("llm.provider", p);
						say(t("aiSaved"));
						return true;
					},
				};
			},

			try() {
				let lead = h("p", { class: "zb-su-lead" }, t("tryLead"));
				let which = h("p", { class: "zb-su-item", id: "zb-su-try-item" });
				let refreshButton = h("button", { type: "button", id: "zb-su-try-refresh" }, t("tryRefresh"));
				let run = h("button", { type: "button", id: "zb-su-try-run", class: "zb-su-primary" }, t("tryRun"));
				let result = h("p", { id: "zb-su-try-result", class: "zb-su-check", role: "status", "aria-live": "polite" });
				let links = h("div", { class: "zb-su-row", id: "zb-su-try-links" });
				let picked = null;
				let where = { obsidian: false, folder: false, notion: false };
				let anywhere = () => where.obsidian || where.folder || where.notion;
				let pickItem = async () => {
					picked = await deps.findItem(win);
					if (!alive()) return;
					which.replaceChildren();
					if (picked) {
						let title = "";
						try {
							title = picked.item.getField("title") || picked.item.key;
						}
						catch (e) {
							title = "";
						}
						which.textContent = t(picked.source === "selected" ? "trySelected" : "tryFirst", { name: title });
					}
					else {
						which.textContent = t("tryNoItems");
					}
					run.disabled = !picked || !anywhere();
				};
				/** Where the note went, and the buttons that open it. */
				let showResult = ({ note, found, folder }) => {
					let lines = [];
					if (note) lines.push(t(folder ? "tryWroteFolder" : "tryWroteObsidian", { name: note.relPath || note.path }));
					if (found && found.notion) lines.push(t("tryWroteNotion"));
					result.textContent = lines.length ? lines.join("\n") : t("tryNothing");
					result.setAttribute("data-zb-result", lines.length ? "ok" : "none");
					// A plain folder: the file itself in the system's Markdown app (main.openNote)
					let file = folder ? (note && note.relPath) || (found && found.file) || "" : "";
					if (file) {
						let b = h("button", { type: "button", id: "zb-su-try-open-file" }, t("tryOpenFile"));
						listen(b, "click", () => (note && note.relPath ? deps.openNote(note.relPath) : deps.launchFile(found.file)));
						links.append(b);
					}
					else if (found && found.obsidian) {
						let b = h("button", { type: "button", id: "zb-su-try-open-obsidian" }, t("tryOpenObsidian"));
						listen(b, "click", () => deps.launch(found.obsidian));
						links.append(b);
					}
					if (found && found.notion) {
						let b = h("button", { type: "button", id: "zb-su-try-open-notion" }, t("tryOpenNotion"));
						listen(b, "click", () => deps.launch(found.notion));
						links.append(b);
					}
				};
				listen(refreshButton, "click", pickItem);
				listen(run, "click", async () => {
					if (!picked || state.busy) return;
					let item = picked.item;
					setBusy(true);
					run.disabled = true;
					run.setAttribute("aria-busy", "true");
					links.replaceChildren();
					result.classList.remove("is-error");
					result.textContent = t("tryRunning");
					try {
						if (localOnly) {
							let result = await deps.runLocal(item);
							if (!result || !result.ok) throw Error(t("tryNothing"));
						}
						else await deps.runSync(item);
						if (!alive()) return;
						let note = where.obsidian || where.folder ? await deps.literatureNote(item) : null;
						let found = await deps.noteLinks(item);
						if (!alive()) return;
						showResult({ note, found: localOnly ? { obsidian: found && found.obsidian } : found, folder: where.folder });
					}
					catch (e) {
						if (!alive()) return;
						result.classList.add("is-error");
						result.textContent = t("tryFailed", { error: e.message || e });
						result.setAttribute("data-zb-result", "failed");
					}
					finally {
						if (alive()) {
							run.removeAttribute("aria-busy");
							run.disabled = false;
							setBusy(false);
						}
					}
				});
				let noTarget = h("p", { class: "zb-su-check is-error", id: "zb-su-try-no-target" }, t("tryNoTarget"));
				noTarget.hidden = true;
				let el = h("section", { class: "zb-su-step", "data-zb-step": "try", "aria-labelledby": "zb-su-h-try" },
					heading("zb-su-h-try", "tryTitle"), lead, noTarget, which,
					h("div", { class: "zb-su-row" }, run, refreshButton), result, links);
				run.disabled = true;
				let ready = (localOnly ? Promise.resolve({ obsidian: true, folder: false, notion: false }) : targets(deps)).then((w) => {
					if (!alive()) return null;
					where = w;
					noTarget.hidden = anywhere();
					return pickItem();
				});
				return { el, ready, next: async () => true };
			},

			done() {
				let shortcut = deps.shortcut();
				let toolbarOn = F.isEnabled("toolbarButton");
				let summary = h("ul", { class: "zb-su-summary", id: "zb-su-summary" });
				let settingsButton = h("button", { type: "button", id: "zb-su-open-settings" }, t("openSettings"));
				listen(settingsButton, "click", () => {
					if (opts.onOpenSettings) opts.onOpenSettings();
				});
				// No notes place yet (the short way skipped 筆記放哪裡): where AI notes go meanwhile (not an error),
				// and a way back to choose one
				let noNotes = h("p", { class: "zb-su-check", id: "zb-su-done-no-notes" }, t("doneNoNotes"));
				let connectButton = h("button", { type: "button", id: "zb-su-done-connect" }, t("doneConnect"));
				noNotes.hidden = true;
				connectButton.hidden = true;
				listen(connectButton, "click", () => {
					if (!state.busy) return go("notes");
					return null;
				});
				let el = h("section", { class: "zb-su-step", "data-zb-step": "done", "aria-labelledby": "zb-su-h-done" },
					heading("zb-su-h-done", "doneTitle"),
					h("p", { class: "zb-su-lead" }, t("doneLead")),
					h("ul", { class: "zb-su-points zb-su-places" },
						h("li", {}, t(toolbarOn ? "doneToolbarStages" : "doneToolbarOff")),
						F.isEnabled("projectPage") ? h("li", { id: "zb-su-done-project" }, t("doneProject")) : null,
						h("li", {}, t("donePanel")),
						h("li", {}, shortcut ? t("donePalette", { shortcut }) : t("donePaletteMenu")),
						h("li", {}, t("doneSettings")),
						h("li", {}, t("doneReopen"))),
					h("h2", { class: "zb-su-subheading", id: "zb-su-summary-title" }, t("doneSummary")),
					summary,
					noNotes,
					h("div", { class: "zb-su-row" }, connectButton, settingsButton));
				summary.setAttribute("aria-labelledby", "zb-su-summary-title");
				let ready = (async () => {
					let identity = t(`identity_${F.identity()}`);
					let w = await targets(deps);
					let stored = pref("llm.provider");
					// 網頁版（複製貼上）不需要 key；其他服務商照實際存的顯示，不再一律當成 Claude
					let manual = stored === "manual";
					let provider = KEY_NAMES[stored] ? stored : "anthropic";
					let key = manual || (await hasSecret(deps, KEY_NAMES[provider]));
					if (!alive()) return;
					// Obsidian / 一般資料夾（path） / Notion; nothing: AI notes only in Zotero
					let notes = [w.obsidian ? "Obsidian" : "", w.notion ? "Notion" : ""].filter(Boolean).join(" + ");
					let notesLine = w.folder ? t("summaryNotesFolder", { path: w.path }) + (w.notion ? " + Notion" : "")
						: notes ? t("summaryNotes", { name: notes }) : t("summaryNotesZotero");
					let anywhere = w.obsidian || w.folder || w.notion;
					noNotes.hidden = anywhere;
					connectButton.hidden = anywhere;
					summary.replaceChildren(
						h("li", {}, t("summaryIdentity", { name: identity })),
						h("li", { id: "zb-su-summary-notes" }, notesLine),
						h("li", {}, key ? t("summaryAI", { name: manual ? t("aiManual") : PROVIDER_NAMES[provider] }) : t("summaryAINone")));
				})();
				return { el, ready, nextLabel: "finish", skip: false, next: async () => true, last: true };
			},

			upgrade() {
				let mapped = F.identity();
				let choice = identityOptions(mapped);
				// Unticked: 套用 stores the identity only (the toolbar layout); ticked: the switches too
				let box = h("input", { type: "checkbox", id: "zb-su-upgrade-switches", "aria-describedby": "zb-su-upgrade-diff" });
				let diff = h("div", { id: "zb-su-upgrade-diff", class: "zb-su-diff", role: "status", "aria-live": "polite" });
				let update = () => {
					if (!box.checked) {
						showDiff(diff, []);
						return;
					}
					let lines = diffLines(choice.picked());
					showDiff(diff, lines.length ? lines : [t("upgradeSame")]);
				};
				for (let r of choice.radios) onPick(r, update);
				onPick(box, update);
				update();
				let removed = REMOVED_PREFS.some(ownTrue)
					? h("p", { class: "zb-su-hint zb-su-removed", id: "zb-su-upgrade-removed" }, t("upgradeRemoved"))
					: null;
				let el = h("section", { class: "zb-su-step", "data-zb-step": "upgrade", "aria-labelledby": "zb-su-h-upgrade" },
					heading("zb-su-h-upgrade", "upgradeTitle"),
					h("p", { class: "zb-su-lead" }, t("upgradeLead", { name: t(`identity_${mapped}`) })),
					h("div", { class: "zb-su-options zb-su-identities", role: "radiogroup", "aria-labelledby": "zb-su-h-upgrade" }, ...choice.labels),
					h("label", { class: "zb-su-checkbox", for: "zb-su-upgrade-switches" }, box, h("span", {}, t("upgradeSwitches"))),
					diff,
					removed);
				return {
					el,
					// 維持現在的樣子 = Esc = the close button: only the notice is answered
					skipLabel: "upgradeKeep",
					skipAction: () => {
						if (opts.onClose) opts.onClose();
					},
					nextLabel: "upgradeApply",
					last: true,
					async next() {
						let name = choice.picked() || mapped;
						if (box.checked) F.applyIdentity(name);
						else F.setIdentity(name);
						noticeDone();
						say(t("upgradeSaved", { name: t(`identity_${name}`) }));
						return true;
					},
				};
			},
		};

		function show(index) {
			state.index = index;
			let name = steps[index];
			let view = views[name]();
			state.view = view;
			body.replaceChildren(view.el);
			say("");
			count.textContent = upgradeMode ? "" : t("stepCountOf", { count: index + 1, total: steps.length });
			for (let [step, li] of stepItems) {
				let i = steps.indexOf(step);
				li.classList.toggle("is-current", i === index);
				li.classList.toggle("is-done", i < index);
				if (i === index) li.setAttribute("aria-current", "step");
				else li.removeAttribute("aria-current");
			}
			backButton.hidden = index === 0;
			skipButton.hidden = view.skip === false;
			skipButton.textContent = t(view.skipLabel || "skip");
			skipButton.classList.toggle("zb-su-primary", !!view.skipPrimary);
			altButton.hidden = !view.alt;
			altButton.textContent = view.alt ? t(view.altLabel) : "";
			nextButton.textContent = t((typeof view.nextLabel === "function" ? view.nextLabel() : view.nextLabel) || "next");
			// The short path has one highlighted action. Expand the original wizard on demand.
			const quick = view.el.querySelector("#zb-su-quick");
			nextButton.classList.toggle("zb-su-primary", !view.skipPrimary && !quick);
			head.classList.toggle("zb-su-short", !!quick || localOnly);
			if (quick) {
				let more = view.el.querySelector("details");
				listen(more, "toggle", () => {
					if (view !== state.view) return;
					head.classList.toggle("zb-su-short", !more.open);
					nextButton.classList.toggle("zb-su-primary", more.open);
					quick.classList.toggle("zb-su-primary", !more.open);
				});
			}
			setBusy(false);
			try {
				body.scrollTop = 0;
				let h1 = view.el.querySelector(".zb-su-heading");
				if (h1) h1.focus();
			}
			catch (e) {}
			return view.ready || Promise.resolve();
		}

		/** On to a step, remembering where from: 上一步 goes back the way the user came. */
		function forward(index) {
			if (index !== state.index) state.trail.push(state.index);
			return show(index);
		}

		function go(name) {
			return forward(Math.max(0, steps.indexOf(name)));
		}

		/**
		 * Confirm the step with its main (next) or second (alt) button: the step writes, then the wizard
		 * moves on. A step's handler returns false (stay), true (the following step) or a step name.
		 */
		async function confirm(which) {
			if (state.busy || !alive()) return false;
			let view = state.view;
			if (typeof view[which] !== "function") return false;
			setBusy(true);
			say(t("saving"));
			let ok = false;
			try {
				ok = await view[which]();
			}
			catch (e) {
				log(e);
				if (alive()) say(t("saveFailed", { error: e.message || e }), "error");
				ok = false;
			}
			if (!alive()) return false;
			setBusy(false);
			if (!ok) {
				if (status.textContent === t("saving")) say("");
				return false;
			}
			if (view.last) {
				if (opts.onFinish) opts.onFinish();
				return true;
			}
			// What the step said it saved stays visible on the next step
			let said = status.classList.contains("is-error") || status.textContent === t("saving") ? "" : status.textContent;
			await (typeof ok === "string" ? go(ok) : forward(state.index + 1));
			if (said) say(said);
			return true;
		}

		let next = () => confirm("next");
		let alt = () => confirm("alt");

		function skip() {
			if (state.busy) return Promise.resolve(false);
			if (state.view && state.view.skipAction) {
				state.view.skipAction();
				return Promise.resolve(true);
			}
			if (state.index >= steps.length - 1) return Promise.resolve(false);
			return forward(state.index + 1).then(() => true);
		}

		/** The step the user came from (from 完成 after 開始使用: 身分, not 試一次), else the one before. */
		function back() {
			if (state.busy || state.index === 0) return Promise.resolve(false);
			let to = state.trail.length ? state.trail.pop() : state.index - 1;
			return show(to).then(() => true);
		}

		listen(nextButton, "click", next);
		listen(altButton, "click", alt);
		listen(skipButton, "click", skip);
		listen(backButton, "click", back);
		listen(doc, "keydown", (ev) => {
			if (ev.key === "Escape") {
				ev.preventDefault();
				ev.stopPropagation();
				if (opts.onClose) opts.onClose();
				return;
			}
			// Enter in a text field confirms the step, as 下一步 does
			let target = ev.target;
			if (ev.key === "Enter" && target && target.localName === "input" && (target.type === "text" || target.type === "password")) {
				ev.preventDefault();
				if (!nextButton.disabled) next();
			}
		});

		frameTexts();
		let from = opts.resume && steps.includes(opts.resume.step) ? opts.resume : null;
		if (from) state.trail = from.trail.slice();
		let first = show(from ? steps.indexOf(from.step) : 0);
		if (from) {
			restore(from.inputs);
			let button = languageButtons.find(b => b.value === from.language);
			if (button) button.focus();
		}
		return {
			step: () => steps[state.index],
			go,
			next, alt, skip, back,
			setLanguage, language: () => language,
			ready: () => first,
			view: () => state.view,
			status: () => status.textContent,
			busy: () => state.busy,
		};
	}

	// ---------- the window ----------

	/**
	 * Close the open window. done (default): what closing it means is written (the wizard: setup.done;
	 * the upgrade window: the notice answered); shutdown passes false.
	 */
	function close({ done = true } = {}) {
		let win = current;
		let mode = currentMode;
		current = null;
		currentMode = null;
		if (done && alive()) finish(mode);
		try {
			if (win && !win.closed) win.close();
		}
		catch (e) {}
	}

	/**
	 * Open the wizard for a main window (default: the most recent one); an open wizard (or upgrade
	 * window) comes to the front instead. opts.mode "upgrade": the one-screen upgrade window.
	 * opts.resume: takeResume(). opts.onOpen(dialogWindow, view) once it shows its first step (tests); opts.deps replaces what the
	 * steps act on (tests). Resolves with the dialog window, or null.
	 */
	async function open(win, opts = {}) {
		if (!alive()) return null;
		win = win || Zotero.getMainWindow();
		if (current && !current.closed) {
			try {
				current.focus();
			}
			catch (e) {}
			return current;
		}
		let mode = opts.mode === "upgrade" ? "upgrade" : "wizard";
		let string = await localize(win && win.document);
		if (!alive()) return null;
		let dialog;
		try {
			// A fresh window name each time, so reopening right after closing never gets the closing window
			dialog = win.openDialog(DIALOG_URL, `${DIALOG_NAME}-${++openCount}`, "chrome,dialog=no,resizable,centerscreen");
			current = dialog;
			currentMode = mode;
			let rootEl = await ZB().palette.waitForDialog(dialog, { root: DIALOG_ROOT, what: string("noWindow") });
			if (current !== dialog || !alive()) return null;
			// The window's own close button: closed means done (the wizard can be opened again any time;
			// the upgrade window is answered). Closed by Zotero quitting: nothing, as shutdown()
			dialog.addEventListener("unload", () => {
				if (current !== dialog) return;
				current = null;
				currentMode = null;
				if (alive() && !quitting()) finish(mode);
			});
			let view = render(dialog.document, rootEl, {
				string, win, mode, deps: opts.deps, resume: opts.resume,
				onLanguage: async (id, resume) => {
					let L = ZB().languages;
					if (id !== L.language && isDone() && !L.confirmChange(dialog, id)) return false;
					Zotero.ZoteroBridgeResume = JSON.stringify(resume);
					await L.change(id);
					return true;
				},
				onClose: () => close(),
				onFinish: () => {
					// The upgrade window closes on 套用: its saved line goes to Zotero's corner notice
					let said = mode === "upgrade" ? view.status() : "";
					close();
					if (said && alive()) ZB().main.notify("ZotMax", said);
				},
				onOpenSettings: () => {
					close();
					C().openSettings();
				},
			});
			// The wizard's identity step asks what the upgrade window would: it is not shown as well
			if (mode === "wizard" && noticePending()) noticeDone();
			if (opts.onOpen) opts.onOpen(dialog, view);
			return dialog;
		}
		catch (e) {
			log(e);
			if (current === dialog) {
				current = null;
				currentMode = null;
			}
			try {
				if (dialog && !dialog.closed) dialog.close();
			}
			catch (e2) {}
			if (alive()) ZB().main.notify("ZotMax", string("error", { error: e.message || e }));
			return null;
		}
	}

	/** Closes the window without marking anything (Zotero quitting is not the user closing it). */
	function shutdown() {
		live = false;
		if (autoTimer) clearTimeout(autoTimer);
		autoTimer = null;
		close({ done: false });
	}

	(root.ZB = root.ZB || {}).setup = {
		DIALOG_URL, DIALOG_ROOT, DONE_PREF, STEPS, STRINGS, ADDON_INSTALL, SITE_URL,
		init, shutdown, open, close, render, decide, evidence, checkVault, checkNotion, checkKey, findItem,
		get isOpen() { return !!(current && !current.closed); },
		get openMode() { return current && !current.closed ? currentMode : null; },
	};
})(this);
