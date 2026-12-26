# ZotMax 網站視覺系統

適用 `site/` 的五頁：`index.html`（首頁，三步安裝，中英文）、`teach.html`（給老師，一張 A4，中英文）、`classroom.html`（課堂練習，中英文）、`search.html`（醫學文獻快速搜尋）、`appraisal.html`（文獻評讀表）。產品定位與語氣見根目錄 `PRODUCT.md`。共用樣式在 `site/zb.css`；首頁和老師頁的版面在 `home.css`、行為在 `home.js`；其他頁的 `<style>` 只放版面與該頁專屬元件。

## 世界：交班單與印章

使用者是台灣的護理研究生，也是臨床護理師。網站借用病房最熟悉的兩樣東西：

- **交班單**：把工作交給下一班時，寫清楚「交出去的」和「自己留著的」。首頁開頭就是一張：一份 ZotMax 筆記，上半「ZotMax 整理的」是印刷字（書目、摘要、劃線），虛線以下「你寫的」是手寫字。印刷字是工具做的事，手寫字是學生自己的想法；不要反過來用。
- **印章**：確認與判定才蓋章，只出現在「你做了決定」的地方：
  - 評讀表：選定整體判定時，在判定按鈕旁蓋「納入／排除／需更多資訊」

工具頁（搜尋、評讀、課堂練習）是 Operate 模式：這個世界只提供字體、色彩、密度和印章，不改變版面、導覽或控制元件；控制元件一律是標準的按鈕、輸入框、下拉選單、核取方塊。

光線情境：白天在教室、圖書館用筆電（淺色）；大夜班休息時在護理站用手機（深色）。兩種主題都跟著 `prefers-color-scheme`，也可用 `<html data-theme="light|dark">` 強制。

## 色彩（`zb.css` 的 `:root`）

策略：Restrained，中性色帶冷灰藍（表單紙），加原子筆藍做動作色；朱紅只給印章。頁首色帶是深墨藍，讓每頁有一致的外框。

| Token | 淺色 | 深色 | 用途 |
|---|---|---|---|
| `--paper` | `#EDF1F5` | `#0E1420` | 頁面底色 |
| `--surface` | `#FFFFFF` | `#161E2E` | 卡片、輸入框 |
| `--panel` | `#E2E8EF` | `#1C2638` | 第二層中性色：步驟軌、表頭、程式碼底 |
| `--ink` | `#152033` | `#E5EAF2` | 主要文字 |
| `--ink-2` | `#47556B` | `#A5B1C4` | 次要文字（對 paper／surface／panel ≥ 6:1） |
| `--line` | `#C9D3DF` | `#2B374D` | 分隔線、卡片框 |
| `--line-strong` | `#8593A7` | `#5E6E8A` | 輸入框、次要按鈕框（對 surface ≥ 3:1） |
| `--pen` | `#2741A6` | `#9DB4FF` | 主要動作、連結、選取、焦點環 |
| `--pen-soft` | `#E3E9FB` | `#22305A` | 選取／會開啟的底色 |
| `--seal` | `#C0352A` | `#FF8A78` | 只用在印章 |
| `--mast` | `#16233F` | `#0A0F19` | 頁首色帶、PICO 字母、工具家族標籤 |
| `--yes` / `--no` / `--unclear` / `--na` | `#17703F` / `#B3261E` / `#875800` / `#56627A` | `#6FD39B` / `#FF8F84` / `#F1C060` / `#A5B1C4` | 評讀答案、判定、狀態（各有 `-soft` 底色） |

所有文字組合都達 WCAG AA（最低：`--seal` 對 `--seal-soft` 4.63:1）。狀態色不單靠顏色：答案按鈕有文字，燈號有 ✓ ✗ ? 符號，不一致的題目有文字標示。

## 字體

- `--font-hand`：**LXGW WenKai TC**（霞鶩文楷 TC，台灣字形），備援 Kaiti TC／標楷體。只用在：中文的標題、步驟的數字、「你寫的」那一句（中英文）、印章。像學長姐手寫的提點。英文標題用 `--font-ui`。
  - 首頁和老師頁自帶字型 `fonts/hand.woff2`（26 KB，授權 `fonts/OFL.txt`），只含 `fonts/hand.txt` 列出的字，不連外部網站。改了標題，先把新的字加進 `hand.txt`，再執行 `pyftsubset LXGWWenKaiTC-Bold.ttf --text-file=site/fonts/hand.txt --flavor=woff2 --output-file=site/fonts/hand.woff2`（fonttools＋brotli）。少了字，`test/site-home.test.cjs` 會說是哪一個。
  - 工具頁從 Google Fonts 載入。
- `--font-ui`：系統字（-apple-system、Segoe UI…），中文依序 PingFang TC → Microsoft JhengHei → Noto Sans TC（網路字型，只在沒有前兩者的系統下載）。所有標籤、按鈕、內文、資料。
- `--font-mono`：系統等寬字，只用在檢索式、程式碼、κ 值。
- 字級（工具頁固定 rem 階）：12 / 13 / 14 / 15 / 16（內文）/ 19（卡片標題）/ 24 / 30（工具頁 h1）。首頁大標 `clamp(33px, 9vw, 52px)`。中文內文行高 1.7。
- 全站 `font-variant-numeric: tabular-nums`。

## 元件與狀態

- **頁首色帶 `.mast`**：品牌（`bridge.svg` 圖示）＋站內導覽。工具頁左側固定是「← ZotMax」（測試依賴這段文字與 `<a href>` 的寫法），右側是另一個工具與目前頁面；課堂練習的英文版右側改連英文說明，因為兩個工具頁只有中文。有兩種語言的頁面，最右邊是語言按鈕 `.lang`。工具頁導覽連結裡的 🔎 📋 是測試鎖定的文字，其他地方的圖示一律用內嵌 SVG（1em、stroke 2）。
- **按鈕 `.btn`**：主要（原子筆藍實心）、`.ghost`（白底框線）、`.small`。高度 40px，觸控裝置 44px（small 38px）。hover 換框色、active 下壓 1px、disabled 45% 透明、focus 2px 原子筆藍外框。
- **表單**：輸入框 1px `--line-strong` 框、8px 圓角、focus 時藍框＋3px `--pen-soft` 光暈；核取方塊用 `accent-color`。
- **提示 `.note`**：`tip`（綠）、`warn`（琥珀）、`info`（中性）。整塊淡底加 1px 同色框，不用側邊色條。
- **展開 `details.more`**：CSS 畫的 chevron，展開時旋轉。
- **表格**：表頭用 `--panel`，窄螢幕外層 `.table-wrap` 橫向捲動（搜尋頁狀態表改成一列一卡）。
- **印章 `.seal`**：雙框、朱紅、手寫字、旋轉 −5°；`.press` 在狀態改變時播一次「蓋下去」（0.38s，ease-out），減少動態時直接出現。
- **三步 `.steps`**：一個外框、一個 `<ol>`。1000px 以上，第 1、2 步並排，第 3 步佔整列。一步只有一顆實心按鈕；第 3 步沒有按鈕，用兩張真的 Zotero 畫面。
- **卡住了 `.qa`**：原生 `<details>`，問題用學生會說的話（「點兩下打不開」），答案一兩句，先說怎麼做。
- **複製 `[data-copy]`**：按了以後，按鈕自己變成「已複製」2.5 秒；瀏覽器不給複製，就把整段選起來。沒有 JavaScript 時不出現，文字照樣可以選。
- **評讀答案 `.seg`**：分段按鈕，選中時整格填入答案色；雙人評讀不一致的題目整題琥珀底＋框＋文字。
- **燈號 `.dot`**：答案色實心圓＋符號；`.off` 為雙人不一致的外圈。判定標籤 `.vtag` 是同色框線小章。
- **toast**：畫面底部中央，深色底。

## 版面

- 內容最寬 1120px，左右 16px（`--gutter`），360px 寬無橫向捲動。
- 首頁：一句話和一張筆記 → `#install` 三步開始 → 卡住了？ → 裝好以後想用再接（AI、Obsidian、Notion）／不用安裝的網頁。安裝只寫在這裡，README、說明和外掛都連過來；`#install` 不能改名。
- 老師頁：一條規則 → 上課前兩天傳的訊息、USB → 課堂流程表。每種語言印出來剛好一張 A4（改了內容要再印成 PDF 看頁數）。窄螢幕把表格改成一段時間一張卡。
- 課堂練習頁：一欄，最寬 720px：兩篇研究 → 寫判斷 → 對照重點（按了「寫好了」才出現，不打分數、不蓋印章）→ 帶走（複製、.md、.zip）→ 電腦上怎麼打開（收合，下載 .zip 後自動展開）→ 接著做。
  - 中英文共用一份結構，文字全部在頁尾的 `TEXTS`；`?lang=zh|en` 指定語言，沒指定就看瀏覽器。語言按鈕 `.lang` 在頁首色帶右側，`<html lang>` 和標題跟著換。
  - 題目和對照重點要和 `obsidian/starter/<語言>/01-Practice.md` 一字不差；改了網頁就照 `lessonNote()` 的結果改筆記（`test/classroom.test.cjs` 會比對）。
  - 觸控裝置打不開課堂資料夾，`.zip` 按鈕改成安靜的連結。
  - 寫的字只存在這個分頁（`sessionStorage`），關掉就清除，不上傳；共用電腦不會留給下一個人。`.md` 和 `.zip` 都在瀏覽器裡產生（`site/lesson.js`）。沒有 JavaScript 時，改給兩種語言的課堂資料夾下載。
  - 中文標題和按鈕用 `word-break: keep-all`，不從詞中間斷行。
- 搜尋頁：搜尋卡（整寬）→ PICO（左）＋已存檢索、EZproxy（右，900px 以下改單欄）→ 網址狀態。
- 評讀頁：論文資料、逐題評讀（進度列黏在上方）、判定與輸出（左）＋論文清單（右，900px 以下移到最上方）→ 燈號總覽。列印只印 `#printArea`（黑白表格）。

## 語言（首頁、老師頁）

- 兩種語言都寫在 HTML 裡：`<div id="zh">`、`<div id="en">`。改一種，另一種跟著改。
- `home.js` 在 `<head>` 決定語言：先看 `?lang=zh|en`，再看瀏覽器；不是中文就用英文。頁尾的 `zotmaxPage()` 拿掉另一種，英文時補上 `#install`。
- 沒有 JavaScript 時，兩種語言一前一後都看得到，語言按鈕跳到另一種。
- 作業系統只影響 Zotero 的下載檔：Mac、Linux 換檔案和名稱，其他都給 Windows。手機會看到「請用電腦打開」。

## 圖（`site/img/`）

`install-menu-*.webp`、`install-gear-*.webp` 是真的 Zotero 11 畫面（空的文獻庫、淺色、800×480、無損 WebP）。選單的字以 Zotero 為準：中文是「工具」→「附加元件」，英文是 Tools → Plugins；齒輪選單在兩種語言都是英文 Install Plugin From File…。Zotero 改了字，就重拍並改文字和 `alt`。

## 影片

還沒有影片，所以頁面上沒有播放器，也沒有連結。做好以後：

1. 影片放 `site/video/intro-zh.mp4`、`intro-en.mp4`（H.264，1280×720，字幕燒在畫面裡），封面放 `intro-zh.webp`、`intro-en.webp`。
2. `index.html` 裡有四段 `VIDEO` 註解（中文兩段、英文兩段：按鈕和 `#video`），把註解記號拿掉。播放器用 `controls preload="none"`，不自動播放。
3. `teach.html` 有兩段 `VIDEO` 註解：USB 清單加上影片；課堂流程的 0–2 和 15–25 分改成「放影片」。改完再確認還是一張 A4。
4. 外掛的開始視窗：把 `content/setup.js` 最後的 `VIDEO_URL` 設成 `https://bobyu89.github.io/ZotMax/?lang={lang}#video`，「看 75 秒影片」就會出現。空著就沒有這顆按鈕。接上 AI 的影片是旁邊的 `AI_VIDEO_URL`。

## 不做的事

不用 kicker／eyebrow 小標、不用漸層字、不用側邊色條、不用 emoji 當圖示（測試鎖定的導覽文字除外）、不放使用者見證或使用數字、不放 API 金鑰、不寫模型名稱。首頁和老師頁不載入任何外部資源；工具頁只有 Google Fonts。
