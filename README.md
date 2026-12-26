# ZotMax

**把讀過的研究，變成能回查的判斷。** [先做課堂練習](https://bobyu89.github.io/ZotMax/)，用兩段虛構的研究結果，寫下能推論什麼、下次要查什麼。網頁在本機把答案放進課堂包。也能只下載 Markdown。

| 要做的事 | 從這裡開始 |
| --- | --- |
| 第一次上課 | [空白課堂包](site/ZotMax-Starter.zip) 解壓縮到新資料夾，用 Obsidian 開啟含有 00-Start.md 的那層。受限模式就能練習。 |
| 已有 Obsidian 資料庫 | [桌面外掛](site/ZotMax-Plugin.zip) 解壓後把 zotmax-workspace 放入資料庫的 .obsidian/plugins，重新載入後手動啟用。 |
| 要接自己的 PDF | [安裝 Zotero 外掛](#安裝)，用「接上 Obsidian，先同步一篇」。 |
| 想查操作、備份或驗收 | [工作區與課堂驗收說明](docs/guide/workspace.md) · [完整安裝精靈](https://bobyu89.github.io/ZotMax/advanced.html#install) |

<p align="center"><img src="docs/images/note.png" width="760" alt="一篇文獻筆記：最上面是導覽列（首頁 › 碩論 › 跌倒，跳到劃線、評讀表、AI 筆記…），接著是「重點」看板：研究設計、樣本數、場域、證據等級的數字方塊，一句話、PICO、評讀燈號、主要發現、劃線色塊和下一步；下面只有四個摺疊區塊"></p>

**[⬇️ 下載最新版](https://github.com/bobyu89/ZotMax/releases/latest)** · **[🧭 安裝精靈](https://bobyu89.github.io/ZotMax/)** · [📖 使用說明](docs/guide/README.md) · [📖 English guide](docs/guide/en/README.md) · [醫學文獻快速搜尋](https://bobyu89.github.io/ZotMax/search.html) · [文獻評讀表](https://bobyu89.github.io/ZotMax/appraisal.html)

PDF 同步需要 Zotero 10 或 11。**Obsidian 不是必要的**：筆記可以放在 Obsidian、電腦裡的一般資料夾、Notion，或先只存在 Zotero。快速搜尋和評讀表是網頁，不用安裝，手機也能用。

## English

The Zotero add-on works in English. The optional Obsidian companion and classroom exercise currently use Traditional Chinese. The Zotero add-on covers windows, settings, notes, folders, tags and AI answers. It is a Zotero 10/11 plugin that coaches you from research question to writing: PICO, searching, daily new papers, screening and PRISMA, appraisal (CASP, JBI), GRADE, evidence tables and draft checks. You write the thesis; AI is optional and only coaches.

1. Download `zotero-bridge-x.y.z.xpi` from the [latest release](https://github.com/bobyu89/ZotMax/releases/latest) (in Firefox: right-click → Save Link As).
2. Zotero → Tools → Plugins → gear icon → **Install Plugin From File…**
3. The setup wizard opens. If it isn't in English, click **English** in its top right corner, or change it later in Settings → ZotMax → Features → **Language**.

Menus follow Zotero's own language. New here? Read **[Getting started](docs/guide/en/setup.md)**, then look things up in the **[user guide in English](docs/guide/en/README.md)**: one page for each research stage, plus [FAQ, privacy and costs](docs/guide/en/faq.md). The website (install wizard, quick search, appraisal form) is in Chinese only.

## 它是什麼

- **給誰**：寫碩博士論文的研究所學生（主要），和寫實證讀書報告、案例分析、臨床 EBP 報告的人。
- **依研究的六個階段排好**：研究問題 → 檢索 → 每日新文獻 → 篩選 → 閱讀與評讀 → 寫作。工具列、右鍵選單和快速指令都照這六個階段分組。
- **AI 是教練，不是代筆**：AI 寫的研讀筆記、比較表、草稿都是**初稿**，每個數字、每個引用都要回原文核對；大綱、缺口論證卡、草稿健檢只提問，不改你的字。
- **文獻一律來自 PubMed 或你的 Zotero**：AI 只建議關鍵字，不提供文獻（AI 列的參考文獻常是編造的；Walters & Wilder, 2023）。
- **每個功能都有開關**：設定 → ZotMax → 功能。關掉的功能不出現在選單、不連網、不呼叫 AI。AI 是選用的，沒有 API key 也能用（網頁版 AI 複製貼上，或 OpenRouter 的免費模型）。

## 安裝

1. 下載[最新版](https://github.com/bobyu89/ZotMax/releases/latest)的 `zotero-bridge-x.y.z.xpi`（用 Firefox 請在連結上按右鍵 →「另存連結」）。
2. Zotero → 工具 → 附加元件（Tools → Plugins）→ 右上角齒輪 → **Install Plugin From File…**，選剛下載的檔案。
3. 裝好後設定精靈會自動打開。之後 Zotero 會自動更新外掛。

不熟 Zotero、API key 或 Notion？[安裝精靈](https://bobyu89.github.io/ZotMax/)有逐步圖解。

## 第一次打開：只問一題

尚未設定目的地時，按「接上 Obsidian，先同步一篇」，選剛才在 Obsidian 開啟的資料夾，試同步已選的文獻。這條路徑略過 AI 金鑰和其他目的地。需要自訂時展開「其他使用方式與功能設定」。

「你主要用它做什麼？」選 🎓 **研究生論文**（預設）、🩺 **臨床 EBP 報告**或 ⚙️ **完整**，按「開始使用」就能用。ZotMax 只打開這個身分會用到的功能，之後在 設定 → ZotMax → 功能 隨時換。

想一次設定好，按「套用，再接上筆記工具和 AI」：選筆記放哪裡（Obsidian vault、**沒有 Obsidian 的一般資料夾**、Notion、兩個都要，或先不用）→ 選 AI 怎麼用 → 用一篇文獻試同步一次（不呼叫 AI、不花錢）。[設定精靈的每一步](docs/guide/setup.md#首次設定精靈)。

## 研究的六個階段

| 階段 | ZotMax 幫你做什麼 | 說明 |
|---|---|---|
| **1 研究問題** | 研究主題精靈：從一句研究主題到關鍵字、MeSH、檢索式和每日 PubMed 機器人；PICO 問題卡與檢索詞表 | [1-question](docs/guide/1-question.md) |
| **2 檢索** | 把詞帶到 24 個醫學資料庫；檢索日誌與 PRISMA-S；用基準文獻做檢索驗證；引文追蹤 | [2-search](docs/guide/2-search.md) |
| **3 每日新文獻** | 主題搜尋機器人依你的 PICO 排序新文獻，你勾選的才匯入；中文文獻補強 | [3-inbox](docs/guide/3-inbox.md) |
| **4 篩選** | 篩選標籤、找重複、PRISMA 2020 流程圖與證據表、撤稿提醒 | [4-screen](docs/guide/4-screen.md) |
| **5 閱讀與評讀** | 每篇一頁 10 秒看完的筆記、AI 研讀筆記（初稿）、CASP／JBI 評讀表、評讀陪練、GRADE | [5-read](docs/guide/5-read.md) |
| **6 寫作** | 依島文獻探討大綱、缺口論證卡、草稿綜整健檢、進度報告與指導教授會議、PICO 表、中文 APA 7 與 Word 引用樣式 | [6-write](docs/guide/6-write.md) |

**在哪裡**：文獻清單上方工具列的 **ZotMax** 按鈕（「新增筆記」右邊）、條目或分類右鍵 → **ZotMax ▸**、快速指令（`Ctrl+Shift+P`，macOS `⇧⌘P`），以及右側的 ZotMax 面板。詳見[開始使用](docs/guide/setup.md)。

## 研究專案頁

在左側選你的研究分類，按 ZotMax 按鈕 → **研究專案頁…**：六個階段各走到哪裡（還沒開始、進行中、完成）、「你現在在：4 篩選」、每一階段的下一步（按了直接執行），以及已經做好的東西（PICO 問題卡、檢索日誌、PRISMA、評讀總表、GRADE、進度報告…）。
它只讀 Zotero 和你的筆記，不連網、不呼叫 AI，沒有 Obsidian 也能用；有筆記資料夾時，每個分類的主題頁最上面也有同一份六階段進度。[研究專案頁怎麼用](docs/guide/project-page.md)。

<p align="center"><img src="docs/images/home.png" width="680" alt="00 首頁：「從這裡開始」三張卡片（繼續閱讀、待核對的評讀、最近 14 天加入），下面是四張總覽數字卡（文獻篇數、已讀完成率、AI 筆記、評讀已核對）、主題卡和快速入口按鈕"></p>

## 沒有 Obsidian 也可以

| 你的設定 | AI 筆記在哪 | 文獻筆記、主題頁、報告 |
|---|---|---|
| Obsidian vault | Zotero 子筆記 + vault | vault，在 Obsidian 開啟 |
| 一般資料夾（預設「文件／ZotMax 筆記」） | Zotero 子筆記 + 資料夾 | 同樣的資料夾結構，用電腦的 Markdown 程式打開 |
| 只有 Notion | Zotero 子筆記 + Notion 頁面 | Notion；要存成檔案的，第一次用時問你放哪 |
| 先不用 | Zotero 子筆記（右側 ZotMax 面板看得到） | 第一次用到時問你一次 |

之後裝了 Obsidian，把同一個資料夾當 vault 開啟，什麼都不用搬。[筆記放哪裡](docs/guide/setup.md#筆記放哪裡)。

兩台電腦？用你自己的 GitHub 私人儲存庫同步筆記資料夾：[用 GitHub 同步筆記](docs/guide/sync-github.md)。

## 費用與隱私

- AI 費用由你自己的帳號支付；一次替超過 5 篇產生 AI 筆記前會先確認。網頁版 AI 和 OpenRouter 的免費模型不用花錢。
- 只有你打開對應開關、而且設定了 AI 時才送資料給 AI；API key 存在 Zotero 的密碼管理員，不寫進設定檔。
- 送什麼、什麼時候送、哪些功能完全不連網：[隱私與費用](docs/guide/faq.md#隱私與費用)。

## 需要幫忙

- [使用說明](docs/guide/README.md) · [常見問題](docs/guide/faq.md) · [版本紀錄](docs/guide/changelog.md) · [GitHub Releases](https://github.com/bobyu89/ZotMax/releases)
- 遇到問題或想給意見：ZotMax 按鈕選單最下面的 **回報問題…**、**試用回饋…**（[怎麼回報](docs/guide/faq.md#回報問題與試用回饋)），或到 [GitHub Issues](https://github.com/bobyu89/ZotMax/issues)。
- 想改程式：[給開發者](docs/developer.md)。

## Word 的中文 APA 引用

已搬到 [6 寫作：Word 的中文 APA 引用](docs/guide/6-write.md#word-的中文-apa-引用)（「APA 7 中英混排（臺灣，ZotMax）」和台灣護理學會版樣式）。用 Pandoc 從 Obsidian 產生 APA Word：[在 Obsidian 寫論文並用 Pandoc 產生 APA Word](docs/guide/6-write.md#在-obsidian-寫論文並用-pandoc-產生-apa-word)。

## 評讀表網頁

已搬到 [5 閱讀與評讀：評讀表網頁](docs/guide/5-read.md#評讀表網頁)（[打開評讀表網頁](https://bobyu89.github.io/ZotMax/appraisal.html)）。
