# ZotMax 網站視覺系統

適用 `site/` 的七頁：`index.html`（首頁，三步安裝，中英文）、`start.html`（一步一步做：每一步一張圖，中英文）、`lessons.html`（圖解課：裝好以後一堂一堂做，中英文，由 `scripts/lessons.mjs` 產生）、`teach.html`（給老師，一張 A4，中英文）、`classroom.html`（課堂練習，中英文）、`search.html`（醫學文獻快速搜尋）、`appraisal.html`（文獻評讀表）。產品定位與語氣見根目錄 `PRODUCT.md`。首頁用獨立的 `landing.css`、`landing.js`。逐步頁、圖解課和老師頁繼續用 `home.css`。四頁共用 `home.js` 選擇語言及作業系統。其他頁的共用樣式在 `zb.css`。

## 在首頁加一堂新手教學

1. 圖文頁或影片放進 `site/`，或準備好公開的 HTTPS 連結。確認學生能開啟。
2. 打開 `site/tutorials.js`，在陣列最後一筆之後加逗號，貼入一筆教材。只提供中文時可省略整行 `en`。以下用現有的課堂練習示範。

   ```js
   {
     zh: { title: '讀完兩篇研究，寫下你的判斷', kind: '線上練習', href: 'classroom.html?lang=zh' },
     en: { title: 'Compare two studies', kind: 'Exercise', href: 'classroom.html?lang=en' }
   }
   ```

3. 打開 `?lang=zh#video` 和 `?lang=en#video` 確認順序與連結。編號自動產生。外站教材要點擊後才會開啟。`test/landing.test.cjs` 會檢查每一堂都出現，站內和本專案的檔案都存在。
4. 合併到 `main` 後，現有 Pages 工作流程會更新網站。前三堂基本教學直接放在 `index.html`，停用 JavaScript 時也可用。

## 加一堂圖解課

`lessons.html` 由 `scripts/lessons.mjs` 產生，不要直接改。一堂課是一個 `scripts/lessons/<順序>-<課名>.json`，中英文寫在同一個檔案；圖在 `site/img/lessons/`。

1. 複製一個現有的 `.json`，改檔名和 `id`。檔名前面的數字決定順序，例如 `3-read.json` 的 `id` 是 `read`。`id` 只用小寫英文字母，會變成錨點（`#read`、`#read-3`），公開以後不要改名。
2. 填內容，少一種語言就不會產生頁面：
   - `path`：`report`（交一份文獻報告）或 `later`（有需要再看）。`minutes`：大約幾分鐘。
   - `zh`、`en`：`nav`（上面那一列的短名字）、`title`、`result`、`need`。`result` 和 `need` 只寫內容，「做完你會有」「先準備」由頁面加上。`stuck`（`q`、`a`）和 `more`（`text`、`href`）可以不寫。
   - `steps`：`kind` 是 `capture`（真的畫面）、`drawing`（示意圖，圖下會寫「示意圖。」）或 `none`（沒有圖）。每種語言寫 `title`、`do`（一個動作）、`see`（做完看到什麼）；`aside` 可以不寫；有圖就要寫 `alt`。`pictures` 是圖的名字，不含語言和 `.webp`；一步可以放兩張，兩張共用一段 `alt`。
   - `**字**` 是粗體。中文 `do` 裡「」中間的字會自動變粗體。
   - `[字](網址)` 是連結：這一頁的另一步寫 `#read-3`，中英文寫法一樣；網站的其他頁要指定語言（`start.html?lang=zh#note`）；外面的網站用 `https://`。
3. 每張圖中英文各一：`<名字>-zh.webp`、`<名字>-en.webp`，寬 960，60 KB 以內。規則和逐步頁的圖一樣（見下面「圖」）。
4. 執行 `npm run lessons`。缺翻譯、缺圖、欄位名稱寫錯、連結失效，都會列出是哪個檔案、哪一步。
5. 執行 `node --test test/lessons.test.cjs`。說手寫字型少了字，照下面「字體」補。打開 `lessons.html?lang=zh` 和 `?lang=en` 看一遍，把 `.json`、圖和 `lessons.html` 一起提交。

改了 `start.html` 的 `<style>` 也要執行 `npm run lessons`：一步的樣子只寫在那裡，產生時帶過來。要先看草稿，把 `.json` 放在別的資料夾、圖放在它的 `img/`，執行 `node scripts/lessons.mjs <資料夾>`，頁面會寫在那個資料夾裡，不會動到網站。

## 首頁視覺及互動

依 MotionSites Nously（`nously-brain`）改作。深色背景、金色小標、白色主標、紫色主按鈕只用在首頁。主按鈕在電腦前往三步安裝，在手機前往課堂練習。主按鈕的字（「開始安裝」、Install ZotMax）和逐步頁、影片教學生按的一樣，不能只改一邊。頁首的「安裝 ZotMax」也前往三步安裝，不直接下載，因為還沒裝 Zotero 的人拿到檔案也不會用。示範影片由訪客按下播放，文字稿在影片下方。

`brain.js` 用 Canvas 繪製粒子。`img/insights.bin` 是從設計的腦部模型轉成的一萬筆頂點，每筆 8 bytes。每筆依序存放三個 16 位元小端序座標、粒子大小及色號。動畫每畫九張量一次時間：太慢就先降低畫布解析度，再減少粒子（最少 1500 個，畫大一點），還是太慢就自己暫停。`BUDGET` 是每張可用的毫秒數。動畫可暫停，大腦停在原地。離開畫面時停止繪製，系統要求減少動態效果時預設靜止。未啟用 JavaScript 或讀取失敗時顯示 `img/insights.webp`。字型、動畫與示範影片都在站內。

## 世界：交班單與印章

使用者是台灣的護理研究生，也是臨床護理師。網站借用病房最熟悉的兩樣東西：

- **交班單**：把工作交給下一班時，寫清楚「交出去的」和「自己留著的」。首頁第二段就是一張：一份 ZotMax 筆記，上半「ZotMax 整理的」是印刷字（書目、摘要、劃線），虛線以下「你寫的」是手寫字。印刷字是工具做的事，手寫字是學生自己的想法；不要反過來用。
- **印章**：確認與判定才蓋章，只出現在「你做了決定」的地方：
  - 評讀表：選定整體判定時，在判定按鈕旁蓋「納入／排除／需更多資訊」

工具頁（搜尋、評讀、課堂練習）是 Operate 模式：這個世界只提供字體、色彩、密度和印章，不改變版面、導覽或控制元件；控制元件一律是標準的按鈕、輸入框、下拉選單、核取方塊。

光線情境：白天在教室、圖書館用筆電（淺色）；大夜班休息時在護理站用手機（深色）。除首頁固定深色，其他頁的兩種主題都跟著 `prefers-color-scheme`，也可用 `<html data-theme="light|dark">` 強制。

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
  - 首頁、逐步頁、圖解課和老師頁自帶字型 `fonts/hand.woff2`（41 KB，授權 `fonts/OFL.txt`），只含 `fonts/hand.txt` 列出的字，不連外部網站。修改手寫內容時，先把新的字加進 `hand.txt`，再執行 `pyftsubset LXGWWenKaiTC-Bold.ttf --text-file=site/fonts/hand.txt --flavor=woff2 --output-file=site/fonts/hand.woff2`（fonttools＋brotli）。字型檔用 google/fonts 的 `ofl/lxgwwenkaitc/LXGWWenKaiTC-Bold.ttf`。少了字，`test/site-home.test.cjs` 或 `test/lessons.test.cjs` 會說是哪一個。
  - 工具頁從 Google Fonts 載入。
- `--font-ui`：系統字（-apple-system、Segoe UI…），中文依序 PingFang TC → Microsoft JhengHei → Noto Sans TC（網路字型，只在沒有前兩者的系統下載）。所有標籤、按鈕、內文、資料。
- `--font-mono`：系統等寬字，只用在檢索式、程式碼、κ 值。
- 字級（工具頁固定 rem 階）：12 / 13 / 14 / 15 / 16（內文）/ 19（卡片標題）/ 24 / 30（工具頁 h1）。首頁大標使用系統無襯線字型。中文內文行高 1.7。
- 全站 `font-variant-numeric: tabular-nums`。

## 元件與狀態

- **頁首色帶 `.mast`**：品牌（`bridge.svg` 圖示）＋站內導覽。工具頁左側固定是「← ZotMax」（測試依賴這段文字與 `<a href>` 的寫法），右側是另一個工具與目前頁面；課堂練習的英文版右側多一個英文說明。有兩種語言的頁面，最右邊是語言按鈕 `.lang`。工具頁導覽連結裡的 🔎 📋 是測試鎖定的文字，其他地方的圖示一律用內嵌 SVG（1em、stroke 2）。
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
- 首頁：一句話和一張筆記 → `#video` 75 秒影片 → `#install` 三步開始 → 免安裝研究工具、選用擴充 → 常見問題。安裝只寫在這裡，README、說明和外掛都連過來；`#install` 不能改名。
- 逐步頁（`start.html`）：安裝（10 步）→ 第一份筆記（9 步）→ 申請 API key，接上 AI（18 步）→ 卡住了？→ 不用 key 的方法 → 保管好你的 key。錨點 `#install`、`#note`、`#key` 不能改名（外掛、說明和老師頁都連過來）；每一步也有錨點（`#key-7`，英文是 `#key-7-en`）。
  - `.parts`：四個連結的細長列，捲動時留在上面，隨時按得到「卡住了？」。
  - 一步 `.walk > li`：左邊寫、右邊圖（900px 以下圖在下面）。順序固定：數字和標題 → 要做的一件事 `.do` → 打勾的一行 `.see`，寫做完會看到什麼 → 小字的補充。標題用 `--font-ui`，因為常是按鈕的名字；數字用手寫字。
  - 「這一頁可能不會出現」用 `.maybe`，寫在動作前面，只給 OpenRouter 那幾頁。
  - 「卡住了？」用 ZotMax 真的會顯示的字當標題。程式改了錯誤訊息，這裡跟著改（`test/site-home.test.cjs` 會比對）。
  - 印出來中英文各 14 張 A4，一步不會拆成兩頁；收起來的問題也印出答案，影片不印。
- 圖解課（`lessons.html`）：一句話、還沒安裝的人先去 `start.html` → 課表（兩條路：交一份文獻報告、有需要再看）→ 每一堂：標題、第幾堂、分鐘 → 做完你會有、先準備 → 步驟（和逐步頁同一個 `.walk`）→ 卡住了？→ 延伸閱讀 → 「這堂做完了」和下一堂。
  - 課表整列都按得到。「這堂做完了」用 `localStorage` 記在這個瀏覽器，課表上出現打勾和「做完了」；不蓋印章，因為那不是判斷。瀏覽器不給存，勾選照樣能用，只是下次不記得。沒有 JavaScript 時不出現。
  - `.parts` 在窄螢幕排成一列，左右滑。
  - 印出來每一堂從新的一頁開始，可以只印一堂。
- 老師頁：一條規則 → 上課前兩天傳的訊息、USB → 課堂流程表。每種語言印出來剛好一張 A4（改了內容要再印成 PDF 看頁數）。窄螢幕把表格改成一段時間一張卡。
- 課堂練習頁：一欄，最寬 720px：兩篇研究 → 寫判斷 → 對照重點（按了「寫好了」才出現，不打分數、不蓋印章）→ 帶走（複製、.md、.zip）→ 電腦上怎麼打開（收合，下載 .zip 後自動展開）→ 接著做。
  - 中英文共用一份結構，文字全部在頁尾的 `TEXTS`；`?lang=zh|en` 指定語言，沒指定就看瀏覽器。語言按鈕 `.lang` 在頁首色帶右側，`<html lang>` 和標題跟著換。
  - 題目和對照重點要和 `obsidian/starter/<語言>/01-Practice.md` 一字不差；改了網頁就照 `lessonNote()` 的結果改筆記（`test/classroom.test.cjs` 會比對）。
  - 觸控裝置打不開課堂資料夾，`.zip` 按鈕改成安靜的連結。
  - 寫的字只存在這個分頁（`sessionStorage`），關掉就清除，不上傳；共用電腦不會留給下一個人。`.md` 和 `.zip` 都在瀏覽器裡產生（`site/lesson.js`）。沒有 JavaScript 時，改給兩種語言的課堂資料夾下載。
  - 中文標題和按鈕用 `word-break: keep-all`，不從詞中間斷行。
- 搜尋頁：搜尋卡（整寬）→ PICO（左）＋已存檢索、EZproxy（右，900px 以下改單欄）→ 網址狀態。
- 評讀頁：論文資料、逐題評讀（進度列黏在上方）、判定與輸出（左）＋論文清單（右，900px 以下移到最上方）→ 燈號總覽。列印只印 `#printArea`（黑白表格）。

## 語言（首頁、逐步頁、圖解課、老師頁）

- 兩種語言都寫在 HTML 裡：`<div id="zh">`、`<div id="en">`。改一種，另一種跟著改。
- `home.js` 在 `<head>` 決定語言：先看 `?lang=zh|en`，再看瀏覽器；不是中文就用英文。頁尾的 `zotmaxPage()` 拿掉另一種，英文時補上 `#install`、`#video`、`#note`、`#key`，和圖解課每一堂的錨點（`#read`）。其他錨點也會自己找對應的那一個（`#key-7` 和 `#key-7-en`），所以換語言時停在同一段。
- 沒有 JavaScript 時，兩種語言一前一後都看得到，語言按鈕跳到另一種。
- 作業系統只影響 Zotero 的下載檔：Mac、Linux 換檔案和名稱，其他都給 Windows。第一步底下有一行寫下載以後怎麼裝：Windows（`.win`，`on-win`）和 Mac（`.mac`，`on-mac`）各一句，Linux 沒有；沒有 JavaScript 時兩句都在，前面寫明是哪一種電腦。手機會看到「請用電腦打開」。

## 圖（`site/img/`）

`install-menu-*.webp`、`install-gear-*.webp` 是真的 Zotero 11 畫面（空的文獻庫、淺色、800×480、無損 WebP）。選單的字以 Zotero 為準：中文是「工具」→「附加元件」，英文是 Tools → Plugins；齒輪選單在兩種語言都是英文 Install Plugin From File…。Zotero 改了字，就重拍並改文字和 `alt`。

`start/` 是逐步頁的圖：每一步、每種語言一張，檔名是「錨點-內容-語言」（步驟 3 有 Windows 和 Mac 兩張），寬 960、顯示 480，每張 60 KB 以內。

- **Zotero、ZotMax 和網站是真的畫面**，用藍框圈出要按的地方。論文和人名是虛構的。
- **OpenRouter 的網站和 Zotero 的安裝程式是示意圖**：用我們自己的線條畫，圖上寫「示意圖，真的畫面可能不一樣」。不放商標，不模仿版面，也不把沒看過的畫面說成一定會出現。
- **AI 初稿**是示範內容，圖上和圖說都寫明。
- **key** 只寫成 `sk-or-v1-••••` 或圓點。

## 影片（`site/video/`）

「75 秒看懂 ZotMax」有中英文各一支：`intro-zh.mp4`、`intro-en.mp4`（H.264、AAC、1280×720、30 fps，字幕燒在畫面裡，每支 5 MB 上下），封面 `intro-zh.webp`、`intro-en.webp`。

- **畫面是真的**：Zotero 11、ZotMax、Obsidian 和這個網站，都是跑起來錄的。後製只加放大、游標、點擊的圈、外框、字幕列和最後的網址。論文和人名是虛構的，書目由本機的替代查詢服務提供。
- **安裝那一段在 Linux 錄**，選單在視窗裡，和 Windows 一樣；Mac 用一句話說明，選檔案的視窗在字幕註明「你的電腦上，這個視窗長得不一樣」。按「開啟」到 ZotMax 的視窗打開，中間沒有剪接。有了真的 Windows 或 Mac 錄影再換。
- **字幕**在畫面上方的深色列，最多兩行，不蓋到畫面，也不會被播放器的控制列遮住；關掉聲音也看得懂。
- **`intro` 放在三個地方**：首頁的按鈕和播放器（`#video`、`#video-en`；`home.js` 在英文頁補上 `#video`）、老師頁的 USB 清單和課堂流程 0–2 分、外掛的開始視窗（`content/setup.js` 的 `VIDEO_URL`；空著就沒有這顆按鈕）。
- **播放器**用 `controls preload="none"`，不自動播放，按了才下載。下面的文字稿和旁白一樣；旁白改了，文字稿跟著改。首頁改版時，`intro` 和 `install` 裡網站的鏡頭、`img/start/` 的 `install-1-site`、`install-2-zotero`、`install-5-zotmax` 要一起重拍。
- 影片不放進 xpi。Zotero 的選單、開始視窗的按鈕或網站的三步改了字，就要重錄。
- **跟著做的兩支影片**在逐步頁：`install-zh/en.mp4`（從安裝到第一份筆記）和 `key-zh/en.mp4`（申請 key，接上 AI），步驟的號碼和字跟逐步頁一樣。老師頁的 USB 清單和 15–35 分也用到。外掛的「接上 AI」畫面連到 `start.html#key`（`content/setup.js` 的 `KEY_STEPS_URL`；`SIGN_IN_READY` 變成 true 就不出現，那時 `#key` 也要改寫）。

## 不做的事

除首頁外不用英文小標，不用漸層字、不用側邊色條、不用 emoji 當圖示（測試鎖定的導覽文字除外）、不放使用者見證或使用數字、不放 API 金鑰、不寫模型名稱。首頁、逐步頁、圖解課和老師頁不載入任何外部資源；工具頁只有 Google Fonts。
