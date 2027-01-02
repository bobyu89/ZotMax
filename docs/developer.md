# 給開發者

[README](../README.md) › 給開發者。使用說明在 [docs/guide](guide/README.md)；介面與架構的細節在 [DESIGN.md](../DESIGN.md)。

```bash
npm install
npm test         # 單元測試 + 模擬 Zotero 環境的整合測試
npm run build    # 產生 dist/zotero-bridge-<version>.xpi 和 site/ 的三個 .zip，並更新 updates.json
```

- **名稱**：ZotMax 舊名 Zotero Bridge（0.10 以前）。改的只是顯示名稱：外掛 ID `zotero-bridge@bobyu89.github.io`、偏好設定 `extensions.zotero-bridge.*`、儲存 API key 的登入資料、`chrome://zotero-bridge/`、Fluent 檔名與訊息 ID、repo 與網址、`.xpi` 檔名都沒變，所以舊版會自動更新並保留設定；舊版寫的筆記標記（例如 Notion 頁面上「Zotero Bridge｜…」的區塊）仍會被認得並就地更新。
- **產品與設計**：[PRODUCT.md](../PRODUCT.md)（使用者、定位、原則）、[DESIGN.md](../DESIGN.md)（設定頁與網站的視覺規範）。功能開關的目錄在 `content/features.js`，Fluent 字串在 `locale/*/zotero-bridge.ftl`，英文版的對照表在 `locale/en-US/catalog/`（見[英文版](#英文版)），預設值在 `prefs.js`。
- **發布新版本**：改 `manifest.json` 的 `version` → `npm run build`（README 和首頁的「○○ 版改了什麼」會跟著改版本號；`.xpi`、`updates.json`、`site/ZotMax-*.zip` 和這兩頁都要提交；`test/release.test.cjs` 會檢查它們和原始碼一致）→ 推送到 `main`，GitHub Actions（`release.yml`）建立 Release，Zotero 自動更新。已發布版本在 `updates.json` 的項目不可更動。
- **Zotero 11 的文獻庫分頁**：一個視窗可以有好幾個文獻庫分頁，各有自己的工具列，而且比 `onMainWindowLoad` 晚出現。要改文獻庫畫面的東西放在 `bootstrap.js` 的 `onLibraryViewLoad`／`onLibraryViewUnload`；只有第一個分頁保留原本的元素 ID，其他的 ID 後面會加分頁 ID（class 相同），所以找元素用 `libraryView.getElement(id)`，CSS 用 class。Zotero 10 不會呼叫這兩個 hook。
- **Zotero 出新的大版本**：在新版 beta 上安裝外掛，用「開始使用 ZotMax」做一篇筆記、再跑一次文獻比較表；沒問題就執行 `npm run compat -- 12.*`（以 Zotero 12 為例；`test/e2e/harness/manifest.json` 和 `e2e.yml` 的版本範圍也要一起改），把 `manifest.json` 與 `updates.json` 推到 `main`，已安裝的使用者檢查更新後就會恢復啟用，不用發新版。有問題就修正後發新版。依 Zotero 規定，相容版本只能宣告到目前已測試的大版本。

## 檔案地圖

| 檔案 | 用途 |
|---|---|
| `bootstrap.js` | 外掛生命週期、載入腳本、註冊設定頁 |
| `content/languages.js` | 語言：啟動時選中文版或英文版、切換並重新啟動外掛、兩種語言的狀態與標籤互讀、問一次要不要換英文；`scripts/english.mjs` 建置英文版 |
| `content/main.js` | 同步流程、自動同步；筆記位置（`notes.app` = `obsidian`／`folder`，路徑在 `obsidian.vaultPath`）：`notesPlace` 沒有筆記資料夾時問一次、`openNote` 依模式開筆記、`defaultNotesFolder`（文件／ZotMax 筆記）；設過的資料夾不見了，`findFolder` 會問要不要重新選，背景工作什麼都不寫；沒有筆記位置時的「只在 Zotero」同步 |
| `content/sidepanel.js`、`sidepanel.css` | 右側 ZotMax 面板（項目窗格與 PDF 閱讀器的側欄），含「我的劃線」每一列的「存證據」和表單 |
| `content/commands.js` | 指令目錄（另有不屬於任何階段的 `PROJECT`「研究專案頁…」，在工具列、分類右鍵、快速指令的第一項）：每個指令的階段（六個研究階段）、開關、作用對象、搜尋關鍵字；工具列、右鍵選單、快速指令都由它產生 |
| `content/menus.js` | 條目與分類右鍵的「ZotMax ▸」子選單、工具選單（設定、快速指令、批次項目） |
| `content/palette.js`／`palette.xhtml`／`.css` | 快速指令視窗：搜尋、鍵盤操作、不能用的原因、快捷鍵 |
| `content/setup.js`／`setup.xhtml`／`.css` | 「開始使用 ZotMax」視窗：選一篇論文、筆記做好了、接上 AI、筆記放在哪裡；第一次安裝時自動開啟一次。`SIGN_IN_READY` 決定 OpenRouter 用登入還是貼上 key；改成 true 時，`docs/guide/setup.md` 和 `en/setup.md` 各有一段要換（文字在那一段前面的註解裡）。先用真的帳號試登入：[隱藏開關](#試用-openrouter-登入隱藏開關) |
| `content/report.js`／`sync-result.xhtml` | 回報問題、試用回饋；手動同步有失敗或 AI 初稿沒寫成時，結束後留在畫面上的視窗（樣式用 `setup.css`） |
| `content/first-paper.js` | 從 PDF 到第一份筆記：決定筆記位置、匯入、查書目（最多 30 秒）、寫筆記；`content/practice/` 是虛構的練習論文 |
| `content/stages.js` | 工具列選單的版面（純函式；標準的一套，加上 1.5.0 以前選過「臨床 EBP 報告」「完整」的人保留的兩套）：每個階段最上層的指令與小子選單（每階段 ≤ 3、整個選單 ≤ 18）、需要時才出現的項目、復原跟著原指令、「更多…」；`VIA_PROJECT`（更新研究儀表板、開啟群島地圖）在「研究專案頁」開著時不放進「更多…」，由研究專案頁的按鈕取代（關掉時回到「更多…」） |
| `content/project.js`／`project.xhtml`／`.css` | 研究專案頁：一個分類（含子分類）的六階段模型（純函式 `model`：狀態、你現在在、下一步、做好的東西）、唯讀的資料收集（`gather`，不連網、不呼叫 AI、不寫檔）、視窗（只有「我的下一步」的「儲存」和「做完了」會寫，經由 evidence-notes.js），以及主題頁的「🧭 研究專案：六個階段」區塊（`markdownBlock`／`blockFor`） |
| `content/records.js` | 證據摘記、主張、下一步、想法的檔案格式：產生、讀取、修改、檔名（純函式；沒有 Zotero 或 Obsidian 的 API）。Zotero 外掛和 Obsidian 外掛用同一份，見[證據摘記的檔案格式](#證據摘記的檔案格式) |
| `content/evidence-notes.js` | 「證據摘記與下一步」的 Zotero 端：一篇文獻屬於哪些研究專案、把劃線存成證據摘記、讀出一個專案（含子分類）的摘記和主張、下一步的新增、修改、做完；沒有筆記資料夾時，下一步存在偏好設定 `evidenceNotes.steps`。不刪檔案、不連網、不呼叫 AI |
| `content/companion.js` | 設定頁的「安裝 Obsidian 外掛」：比對 vault 裡的版本、按了才寫入 `.obsidian/plugins/zotmax/` 的三個檔案，不降版；第一次安裝時把 `zotmax` 加進 Obsidian 的已啟用清單（`community-plugins.json`），更新和修復不碰它；vault 裡有這個外掛時，把 Zotero 分類寫進 `ZotMax/projects.json` |
| `obsidian/` | 選用的 Obsidian 外掛：`plugin.cjs`（側欄、指令、兩種語言的文字）、`styles.css`（只用 Obsidian 的變數）、`manifest.json`；`starter/` 是課堂資料夾的筆記（zh-TW、en-US）和 Obsidian 設定 |
| `content/checklist.js`／`checklist.xhtml`／`.css` | 勾選清單視窗：主題搜尋機器人與引文追蹤的候選，勾選後只改清單筆記裡 `[ ]`／`[x]` 那一個字元（`setTicks`，純函式）、匯入勾選的文獻 |
| `content/toolbar.js`／`.css` | 工具列的 ZotMax 按鈕：快速指令、研究專案頁、依 stages.js 排出六個階段與「更多…」、依開關即時更新、方向鍵焦點 |
| `content/features.js` | 功能開關目錄（六個階段、附屬與選用標記）、標準設定（內部名稱 `graduate`）與以前的兩種身分（開關值、差異、套用與復原）、一次性升級遷移（`features.version` 15：既有設定檔的 `feature.evidenceNotes` 寫成關閉；14：寫入 `feature.projectPage`，有 vault 時寫入 `notes.app` = `obsidian`）、依開關隱藏選單 |
| `content/preferences.xhtml`／`.js`／`.css` | 設定頁（「功能」的開關與「回到標準設定…」、依開關收合的區段；「同步」的筆記資料夾：Obsidian vault 或一般資料夾） |
| `content/zotero-adapter.js` | 讀取條目、註記、全文、APA；存 AI 筆記 |
| `content/llm.js` | 筆記模板、評讀與結構化資料的提示詞、JSON 解析、服務商表、Claude／OpenAI／OpenRouter API（重試、每個請求最多等 5 分鐘、用量、OpenRouter 免費額度）。連不上、逾時、被學校網路擋住、key、額度的錯誤都有 `code` 和一句白話，main.js 照 `code` 決定這次還要不要再呼叫 AI |
| `content/manual-ai.js`／`manual-ai.xhtml`／`.css` | 網頁版 AI（複製貼上）：提示詞、整理與檢查貼回的回答（純函式）、視窗、存成 AI 筆記 |
| `content/verify.js` | 可引用句查證 |
| `content/scanned.js` | 掃描版 PDF：全文狀態、傳 PDF 給 AI、沒有內容時略過 AI |
| `content/secrets.js` | API key／token 存取（Gecko 密碼管理員） |
| `content/usage.js` | AI 用量月報、價格表與費用估算 |
| `content/ai-batch.js` | 批次 API：打包送出、輪詢、重新啟動後續查、結果套用、取消 |
| `content/notion.js` | Notion API（2025-09-03，data sources）、中英文欄位與依 ID 對應、收合區塊 |
| `content/status.js` | 閱讀狀態三邊合併與同步 |
| `content/core.js` | Obsidian 筆記組裝（導覽列、「重點」看板卡片＋四組摺疊區塊、`cssclasses`、劃線顏色意義）、frontmatter 合併、分流規則、資料夾結構（依 Zotero 分類） |
| `content/vault-layout.js` | 整理 Obsidian 資料夾結構：搬移計畫、連結改寫（筆記、Canvas、書籤）、換分類時搬筆記、整理紀錄 |
| `content/fulltext-md.js`／`fulltext.js` | 全文轉 Markdown（純函式）；轉換快取、markitdown、全文筆記、Notion 子頁面、AI 標重點核對 |
| `content/markdown.js` | Markdown ⇄ Notion blocks ⇄ HTML |
| `content/apa-zh.js` | 中文 APA 7 |
| `content/word-style.js`、`content/styles/*.csl` | Word 用的「APA 7 中英混排」引用樣式（CSL-M，由 `scripts/csl.mjs` 從官方 APA 樣式產生）與安裝 |
| `content/export.js` | 參考文獻檔（CSL JSON／BibTeX）與 citekey |
| `content/annotation-images.js` | 圖片劃線：截圖、複製到 vault、上傳 Notion、傳給 Claude |
| `content/classify.js`／`classify-review.*` | 文獻自動分類與確認視窗 |
| `content/zh-meta.js`／`zh-meta-review.*` | 中文文獻補強：檢查中文文獻資料（純函式）、確認視窗、套用與復原 |
| `content/dashboard.js`、`concepts.js` | 研究儀表板（總覽數字卡、圖表看板、待處理卡片、證據缺口地圖、比例長條）、概念卡片 |
| `content/topics.js` | 首頁與主題頁：依 Zotero 分類分組、證據方向、趨勢、研究缺口與下一步（含缺口論證卡）、主題頁最上面的研究專案區塊與首頁主題卡的「🧭 目前」；一般資料夾模式不寫 Canvas |
| `content/planet.js`、`content/planet/planet.html` | 星球與島嶼（開關「群島地圖」「每週任務」；依島文獻探討大綱跟著主題頁）：星球與島的判定、開發度與升級提示、橋、未探索海域、島嶼日誌、文獻探討大綱與主張鷹架、今天先做這件、海域的論證卡狀態（純函式）、主題頁的星球看板、星球 Canvas、群島地圖（HTML 範本＋資料） |
| `content/planet-build.js` | 建造星球：依 AI 筆記的介入與 Zotero 標籤建議子分類（純函式）、確認視窗、建立與加入、復原 |
| `content/obsidian-style.js` | 看板的 CSS 片段（v4：統一卡片樣式、精簡屬性區、手機版面）：內容、版本、寫進 vault 並在 appearance.json 啟用 |
| `content/search-links.js` | 醫學文獻快速搜尋：資料庫目錄、EZproxy、找這篇、PICO 與 MeSH 檢索式（含 Entry Terms）、開啟後的「📝 記一筆」 |
| `content/topic-wizard.js` | 研究主題精靈：提示詞、讀出 AI 回答裡的關鍵字（固定格式與一般回答）、MeSH 查證分類、檢索詞表與檢索式、機器人欄位與紀錄（純函式）、六步對話框 |
| `content/pubmed-watch.js` | PubMed 新文獻追蹤（E-utilities、去重、匯入、每日清單）、測試檢索式與檢索式體檢的畫面（主題搜尋機器人共用） |
| `content/citation-chase.js` | 引文追蹤（OpenAlex 查詢、去重、勾選清單、匯入）與追蹤輪次（輪次資料區塊、下一輪的種子、「可能已飽和」訊號；純函式） |
| `content/topic-bot.js` | 主題搜尋機器人（PubMed EFetch、OpenAlex 被引用、依 PICO 排序、臨床指引層級、「🔔 可能影響 GRADE」、已過期摺疊與放回、勾選清單、匯入、排程） |
| `content/search-log.js` | 檢索日誌：紀錄、備份與壞檔還原、正式／探索、自動草稿、依 ID 合併 Zotero 資料夾與 vault 筆記的副本、PRISMA 對帳、PRISMA-S 草稿與 CSV（純函式）、記一筆表單、日誌視窗、來源標籤批次 |
| `content/search-validation.js` | 檢索驗證：存下的檢索式、預設基準文獻、PubMed 基準文獻查詢與回收率、漏掉文獻的 MeSH、資料庫重疊、驗證筆記與資料區塊（純函式）、對話框 |
| `content/retraction.js` | 撤稿提醒：讀 Zotero 的撤稿資料（`Zotero.Retractions`）、撤稿資訊整理（純函式）、撤稿狀態改變時重寫已存在的筆記（`retraction.seen`） |
| `content/query-check.js` | 檢索式體檢：結構提醒、PubMed 解讀的中文說明、筆數說明、PICO 欄位提示（純函式，外掛、網頁、Node 共用） |
| `content/screening.js` | 篩選標籤、找重複（含去重紀錄）、PRISMA 2020 計數與流程圖、證據表（CSV 被使用者改過就先另存）、檢索健康檢查 |
| `content/appraisal-tools.js` | CASP／JBI 清單目錄與純函式（外掛、網頁、Node 共用） |
| `content/appraisal-form.js` | 評讀表面板、子筆記、同步、評讀總表 |
| `content/grade.js`／`grade.xhtml`／`grade.css` | GRADE 證據確定性（結果指標、起始、五個降級與三個升級面向、規則式提示、證據摘要表與證據剖面；純函式）、視窗、寫檔與剪貼簿 |
| `content/pico.js`／`pico-card.xhtml`／`pico-table.xhtml`／`pico.css`／`export-window.css` | PICO 問題卡（類型與類型說明、聚焦檢查、組句、檢索式、6S 搜尋分層與兩種用途、自訂指引網址、從標籤反推檢索詞）與 PICO 表（列、Markdown／CSV／HTML、字詞對照、⛔ 撤稿；純函式）、兩個視窗（共用 `export-window.css` 的資料夾列與選項）、寫檔與剪貼簿 |
| `content/vocab.js` | PICO 檢索詞表：詞表資料（中文詞、英文自由詞、MeSH 與 Entry Terms、CINAHL 主題詞）、PubMed／CINAHL／華藝檢索式、已在檢索式、方法章關鍵字表、寫回概念卡片同義詞（純函式）、問題卡視窗裡的區塊 |
| `content/stats-explainer.js` | 讀懂統計：PDF 選取框的按鈕、方法／統計分析節錄、提示與 JSON 解析、數字核對、面板的「統計解釋」、存到筆記 |
| `content/appraisal-coach.js` | 評讀陪練：只送原文與題目的提示、解析 AI 的 JSON、引文核對、差異比對與你的決定 |
| `content/synthesis.js`、`review-draft.js`、`progress-report.js` | 文獻比較表、文獻探討草稿、進度報告（含【決定】和【卡關】問題的勾選框、帶到下一期） |
| `content/advisor.js` | 指導教授會議：想問老師的候選問題（規則、各類上限、全部不勾）、⚠️ 句子的想問老師標記、只增不改的決策紀錄（純函式）、面板的「⚠️ 還沒查證的句子」、決策紀錄與口試準備的寫入 |
| `content/defense-questions.js` | 口試問題庫：依專案狀態出題的規則與出處、口試準備筆記（回答的標題只加不改；純函式） |
| `content/draft-check.js` | 草稿綜整健檢：段落、Pandoc 與 APA 引文、第一作者＋年份對照、五項檢查、健檢筆記與「忽略這一項」（純函式）、對話框 |
| `content/gap-cards.js` | 缺口論證卡：可以論證的缺口、PubMed 檢索式、卡片的事實區塊與你的回答、狀態、主題頁的缺口行（純函式）、對話框、PubMed 筆數、儀表板更新時離線重算 |
| `site/` | GitHub Pages：首頁（安裝三步）、一步一步做（`start.html`，每一步的圖在 `img/start/`）、給老師的一頁（`teach.html`）、課堂練習（`classroom.html`、`lesson.js`，中英文同一頁）、快速搜尋、評讀表；`ZotMax-Obsidian.zip`、`ZotMax-Class.zip`、`ZotMax-Class-en.zip` 由 `npm run build` 產生，要進版控（部署時把 `dist/` 的 .xpi 複製成 `site/ZotMax.xpi`，把 `content/appraisal-tools.js` 和 `content/query-check.js` 複製進去，複本不進版控） |
| `research-brain/` | Claude Code／Codex CLI 研究大腦設定檔 |
| `test/` | `*.test.cjs`（`npm test`）、`e2e/`（真實 Zotero）、`live/check-links.mjs`（外部連線檢查，不在 `npm test` 內） |

## 試用 OpenRouter 登入（隱藏開關）

`setup.js` 的 `SIGN_IN_READY` 還是 `false`，大家用的是貼上 key。要用真的帳號試登入，不用改程式：

1. Zotero 設定 → 進階 → 設定編輯器，按「我接受風險」。
2. 搜尋 `extensions.zotero-bridge.setup.openrouterSignIn`，點兩下改成 `true`。
3. ZotMax 圖示 → 開始使用 ZotMax… → 接上 AI…，按「連接 OpenRouter（免費）」。試完改回 `false`。

設定頁沒有這個開關。試的時候看四件事：

| 看什麼 | 怎樣算對 |
|---|---|
| 同意頁 | 瀏覽器打開 OpenRouter 的授權頁，寫著 `localhost` 和一串數字，有 Authorize 可以按；沒登入時會先請你登入，登入後回到同一頁 |
| 隱私預設 | 新帳號的 [Privacy 設定](https://openrouter.ai/settings/privacy)有沒有擋住免費模型。擋住時，「接好了」那一頁會說，還有按鈕打開設定 |
| key 到期日 | [Keys](https://openrouter.ai/keys) 裡新的那組 key 有沒有到期日和花費上限；快到期時，「接好了」那一頁會寫日期 |
| 回到 Zotero | 按 Authorize 後，瀏覽器說可以回 Zotero，視窗自己到前面，顯示「接好了」；再試一次按取消、一次關掉瀏覽器用「顯示授權碼」 |

四件都對，再把 `SIGN_IN_READY` 改成 `true`，並換掉使用說明的那兩段。

## Obsidian 外掛和課堂資料夾怎麼打包

都在 `scripts/build.mjs`，不用另外的工具：

- **`companionFiles()`**：Obsidian 外掛的三個檔案。`main.js` 是 `content/records.js` 接上 `obsidian/plugin.cjs`；`manifest.json` 的版本跟著根目錄 `manifest.json`，所以設定頁看得出 vault 裡的那份是不是舊的。它們放進 `.xpi` 的 `content/companion/`。
- **`siteBundles()`**：網站的三個下載檔。`ZotMax-Obsidian.zip` 只有外掛；`ZotMax-Class.zip` 和 `ZotMax-Class-en.zip` 是課堂資料夾（`obsidian/starter/<語言>`、當作 `.obsidian` 的 `obsidian/starter/config`，加上外掛）。`01-Practice.md` 一定放最後，`site/lesson.js` 會把它換成學生寫的那份。
- 改了 `content/records.js`、`obsidian/` 或版本號，就要重新 `npm run build`，三個 `.zip` 一起提交。Obsidian 外掛的文字兩種語言都寫在 `obsidian/plugin.cjs` 裡，不經過英文版的對照表。

## 證據摘記的檔案格式

格式版本 1，寫在 `content/records.js`。一則一個 Markdown 檔，新的放在筆記資料夾的 `ZotMax/Records/`，檔名是日期加那句話的開頭。下面是程式寫出來的一則（虛構的資料）：

```markdown
---
zm_version: 1
zm_id: "m9x2k1ab-4f7q0zr8ty"
zm_type: "evidence"
zm_label: "證據摘記"
zm_time: 1798246800000
zm_project: "library/collections/ABCD1234"
zm_name: "碩論/跌倒"
zm_text: "運動組跌倒少三成，但只追蹤 12 週。"
zm_source: "library/ITEM0001"
zm_paper: "王大明 與 李小華（2024）"
zm_page: "5"
zm_uri: "zotero://open-pdf/library/items/ATTACH01?page=5&annotation=ANNOT001"
zm_annotation: "ANNOT001"
zm_quote: "The exercise group had fewer falls."
cssclasses: ["zotmax-record"]
---

運動組跌倒少三成，但只追蹤 12 週。

> The exercise group had fewer falls.

[王大明 與 李小華（2024），第 5 頁](zotero://open-pdf/library/items/ATTACH01?page=5&annotation=ANNOT001) · [[Zotero/10 文獻/碩論/跌倒/王 2024|文獻筆記]]
```

- **內文算數**：使用者看到、改到的是內文。最前面的段落是那句話，`- [ ]` 的行是下一步，打勾就是做完。`zm_text` 只是給表格用的複本。
- **`zm_type`**：`idea` 想法、`evidence` 證據摘記、`claim` 主張、`next` 下一步。
- **`zm_project`**：`library/collections/KEY`、`groups/N/collections/KEY`，或在 Obsidian 自己建立的 `local-…`。
- **主張**另有 `zm_refs`，例如 `["support:<zm_id>"]`；關係是 `support` 支持、`challenge` 反駁、`indirect` 間接、`different` 不能比較。內文每一筆證據一行：`- 支持：[[路徑|那句話]] · 文獻`。使用者按過「我處理好了」會多 `zm_reviewed`。
- **認 `zm_id`，不認檔名**：改檔名、搬到子資料夾都沒關係；雲端同步產生的衝突複本 ID 相同，只算一則。
- **改檔案的規則**：先重讀，只換有變的行，其他照原樣；欄位沒有值就不寫；`zm_version` 比自己新的只讀不改。要讀寫這些檔案一律用 `records.js` 的函式（`parse`、`read`、`note`、`revise`、`reword`、`tick`），不要自己組字串。只有舊版會讀錯新格式時，才把 `zm_version` 加一。
- **`ZotMax/projects.json`**：`{ "version": 1, "projects": [{ "key", "name", "parent" }] }`，一個分類一行，方便 Git 合併。由 Zotero 端寫、Obsidian 端讀，只在 vault 裡有 Obsidian 外掛，而且內容有變時才寫。

## 英文版

程式只有一份，文字直接寫中文。`npm run build` 時 `scripts/english.mjs` 依對照表把每個中文字串、樣板和正規表達式換成英文，產生 `content/en/`，只放進 `.xpi`，不進版控。`bootstrap.js` 啟動時依偏好設定 `language` 載入其中一版。

- **加一段新文字**：照常在程式裡寫中文，再到 `locale/en-US/catalog/<檔名>.json` 加一行 `"中文": "English"`；好幾個檔案共用的名稱（資料夾、標籤、狀態）放 `_shared.json`。
- **查漏**：`node scripts/english.mjs` 列出還沒有英文的文字；有漏時建置和 `test/english.test.cjs` 都會失敗。
- **樣板**：`${…}` 依序是 `{0}`、`{1}`…，一個都不能少，順序可以換；`{0:paper|papers}` 依數字選單複數。
- **正規表達式**讀的是 ZotMax 自己寫出的筆記，英文要和寫出的英文一致；也要讀得懂使用者的中文時，兩種都寫。
- **引用設定或指令的名稱**，要和那個標籤的英文一模一樣。

## 真實 Zotero 測試（e2e）

`npm test` 用模擬的 Zotero；`.github/workflows/e2e.yml` 則把建置好的 `.xpi` 裝進**真正的 Zotero**（Linux 版）跑：當下最新的正式版和 Zotero 10 的最後一版各一次。每次 push、PR 自動執行，也可以在 GitHub → Actions → **e2e** → **Run workflow** 手動跑。不連 Notion 或任何 AI 服務。

### e2e 怎麼跑、檢查哪些項目

`test/e2e/run.sh` 建立全新的 Zotero 設定檔，把外掛和測試用的小外掛（`test/e2e/harness/`）放進去，在 Xvfb 下啟動（另開一個已解鎖的 gnome-keyring）。Zotero 啟動三次：先**不裝外掛**記下 Zotero 本身的主控台錯誤（`baseline.json`），再以中文使用者的設定檔裝外掛執行檢查（`results.json`），最後用全新的英文設定檔檢查英文版（`results-english.json`）。結果表格在該次 Actions 的摘要；失敗時另外上傳結果、Zotero 的紀錄和測試用的 vault。Zotero 11.0 關閉第二個主視窗時本身偶爾會當掉（結束碼 139，不裝外掛也會），還沒寫出結果就當掉時重跑一次。

- 外掛已啟用、所有模組都載入；啟動時沒有外掛的錯誤，也沒有「不裝外掛時不會出現」的錯誤
- 右鍵（各一個 ZotMax 子選單）／工具選單、設定頁、條目窗格區塊都有註冊；快速指令視窗打得開、找「分類」第一個是文獻自動分類、Esc 關閉、快捷鍵有效；所有 Fluent 字串在 en-US 與 zh-TW 都找得到
- API key 經由真正的密碼管理員存取並有作業系統鑰匙圈加密；舊版設定的搬移
- 在真的文獻庫建立條目（中文作者、子筆記、標籤、分類）與 PDF 附件（有文字層的與純圖片的），由 Zotero 的 PDF worker 判斷 `ok`／`none`／`no_pdf`
- 同步到 Obsidian（不呼叫 AI）：筆記、frontmatter、`.base` 檔、中文 APA 與 Zotero citeproc 的英文 APA
- 閱讀狀態寫回 Zotero 標籤；`references.json` 與 `references.bib`
- 篩選決定寫到標籤，產生 PRISMA 筆記與證據表 CSV
- 自動同步；AI 筆記（只把外掛內的 `fetch` 換成假的 Claude 回應）
- 文獻自動分類（只用規則與研究設計推測）：建立子分類、不重複建立、復原後清乾淨、原本的分類不變；確認視窗按「取消」不寫入
- 中文文獻補強：一筆資料凌亂的中文條目（民國年、全形頁碼、兩位作者擠一格、DOI 在「其他」欄、語言空白）在確認視窗套用後欄位正確、存進資料庫，復原後回到原樣，測完刪除
- 條目窗格顯示 AI 筆記；設定頁能開啟、值與已存的 token 正確，關閉後新輸入的 key 有存下
- 工具列按鈕的位置、名稱、圖示、方向鍵；選單依六個階段、小子選單和「更多…」排，依開關顯示；關掉「工具列按鈕」即時隱藏
- 「開始使用 ZotMax」視窗；設定頁「功能」的「回到標準設定…」；PICO 兩個視窗的樣式（`export-window.css`）有載入
- 網頁版 AI：視窗從 `chrome://zotero-bridge/` 打開、樣式有載入，「複製提示詞」含這篇的資料，貼回的回答即時檢查後存成 AI 子筆記並同步到 Obsidian
- 整理 vault：把前面測試寫出的平鋪 vault 搬到 `10 文獻/<分類>`、`00 首頁`、`90 系統`，使用者自己的連結跟著改，之後的同步寫在新位置
- 停用再啟用外掛：選單、區塊、FTL、工具列按鈕都清掉再註冊回來
- 英文版：新的設定檔直接是英文、「開始使用 ZotMax」視窗切換語言後停在同一個畫面；同步寫出的檔案、選單、設定頁和快速指令沒有中文；切換語言後同一篇筆記換語言、不重複

Zotero 10.0.6 每註冊一次外掛的語系檔就會在主控台記一筆 `uncaught exception: undefined`（不裝外掛時一樣會發生，由 baseline 驗證），不算外掛的錯誤。Zotero 的背景搜尋索引在測試期間關掉：測試用的掃描版 PDF 索引不了，它幾秒後會在主控台記「Full-text index queues aren't draining」，落在剛好在跑的測試上；外掛不使用這個索引。

## 外部服務連線檢查（link-check）

開發環境連不到 PubMed、OpenAlex 和各資料庫，所以 `.github/workflows/link-check.yml` 在 GitHub Actions 上實際連線（每週一自動執行；改了 `content/search-links.js`、`pubmed-watch.js`、`citation-chase.js`、`site/search.html` 也會跑；可在 Actions → **link-check** → **Run workflow** 手動執行）。

- `test/live/check-links.mjs` 用外掛與網頁的資料庫清單組出每個搜尋網址，以 `fall prevention older adults`（中文資料庫用 `跌倒 預防`）實際開啟：一般 HTTP 連線加上無頭 Chromium，判斷是結果頁、首頁、登入頁、被擋或壞掉。不確定的會試其他網址寫法，開首頁的會在網站搜尋框實際輸入。
- NCBI E-utilities：用外掛自己的函式組網址、解析回應，確認用到的欄位都還在。
- OpenAlex：引文追蹤用到的每個參數，最後用 `chase()` 對一篇常被引用的護理研究（Aiken et al., 2002, JAMA）實際跑一次。
- 結果在該次執行的摘要與 `link-check-report` 附件。只有明確壞掉（404、網址錯誤、NCBI／OpenAlex 欄位不符）才算失敗；擋雲端主機的網站標成「被擋」，不算失敗。

## 使用說明怎麼寫

- `README.md` 只有一頁（約 120 行以內）：是什麼、安裝、第一次打開、六個階段、研究專案頁、沒有 Obsidian 也可以、費用與隱私、去哪裡找幫忙。兩個舊的深層連結標題「Word 的中文 APA 引用」「評讀表網頁」留著當指標（Word 引用樣式檔和評讀表網頁連到它們）。
- 詳細說明在 `docs/guide/`：每個研究階段一頁（`1-question.md` … `6-write.md`），加上 `setup.md`、`project-page.md`、`evidence-notes.md`、`classroom.md`（給老師）、`sync-github.md`、`faq.md`、`changelog.md`。每一頁開頭先講結論，再列指令的位置、開關、沒有 Obsidian 時的差異和一個虛構資料的例子。
- 英文說明在 `docs/guide/en/`，檔名和中文版相同。改了中文頁的事實、按鈕或開關，就在同一個 PR 改英文頁。按鈕、設定、標籤和資料夾名稱照英文版介面（`locale/en-US/catalog/*.json`、`zotero-bridge.ftl`），不要自己翻。只和中文文獻有關的內容，英文頁只寫幾句並連到中文頁。英文截圖放 `docs/images/en/`。
- 圖片放在 `docs/images/`，說明頁用 `../images/x.png`。程式、CSL 檔或網站連到的標題，文字不要改（GitHub 依標題文字產生錨點）。
- 範例一律用虛構的資料；學術主張照舊用 APA 格式附出處。
