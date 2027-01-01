# 用 GitHub 同步筆記

[使用說明](README.md) › 用 GitHub 同步筆記

**結論先講**：兩台電腦（例如研究室桌機和筆電）可以用同一個筆記資料夾，方法是放進**你自己的** GitHub 帳號裡的一個**私人（Private）儲存庫**。GitHub 帳號和私人儲存庫都免費。上傳和下載由 GitHub Desktop 和 Obsidian 的 Git 外掛做；**ZotMax 不會連到 GitHub 上傳或下載你的筆記，也不會存你的 GitHub 帳號或密碼**（設定裡的「教學」按鈕只是用瀏覽器打開這一頁）。

- 這一頁只講**筆記資料夾**（Obsidian vault 或一般資料夾）。Zotero 的文獻、PDF 和劃線照舊用 Zotero 自己的同步。
- 每台電腦的 ZotMax 設定（AI key、主題搜尋機器人、PubMed 追蹤）各自留在那台電腦，不會跟著資料夾過去。
- 兩台電腦都開著 Zotero 時，只有**一台**做自動更新（見[誰負責自動更新](#誰負責自動更新)）；你按的指令在兩台都照常可用。

這一頁用虛構的例子：小林有「研究室桌機」（Windows）和「筆電」，GitHub 帳號是 `lin-example`，私人儲存庫叫 `lin-thesis-notes`，筆記資料夾在研究室桌機的「文件\碩論筆記」。

這一頁講：[你需要什麼](#你需要什麼) · [1 第一台電腦](#1-第一台電腦把筆記資料夾放上-github) · [2 Obsidian Git](#2-讓-obsidian-自動同步obsidian-git) · [3 第二台電腦](#3-第二台電腦下載同一個資料夾) · [誰負責自動更新](#誰負責自動更新) · [手機](#手機選用) · [衝突](#遇到衝突怎麼辦) · [不要放進去的東西](#不要放進去的東西) · [沒有 Obsidian](#沒有-obsidian只用-github-desktop) · [停止同步](#停止同步)

> GitHub Desktop 和 Obsidian Git 的介面是英文，下面引用的按鈕和選單都照畫面上的英文寫。Windows 和 macOS 的大小寫有時不同（例如 Windows 的 **Add local repository**，macOS 是 **Add Local Repository**），意思一樣。

## 你需要什麼

**結論先講**：一個 GitHub 帳號和 GitHub Desktop 是每個人都要的；用 Obsidian 的人再加 Obsidian Git 外掛，和電腦裡另外安裝的 Git。

| 需要的東西 | 去哪裡拿 | 誰需要 |
|---|---|---|
| GitHub 帳號（免費） | <https://github.com/signup> | 每個人；兩台電腦用**同一個**帳號 |
| GitHub Desktop | <https://desktop.github.com/>（Windows、macOS） | 每個人：登入、第一次上傳、在第二台電腦下載 |
| Obsidian 和 Obsidian Git 外掛 | <https://obsidian.md/>；外掛在 Obsidian 裡安裝（第 2 節） | 用 Obsidian 的人（選用；沒有 Obsidian 見[只用 GitHub Desktop](#沒有-obsidian只用-github-desktop)） |
| Git 本身 | Windows：Git for Windows；macOS：Xcode Command Line Tools（下面說明） | 用 Obsidian Git 的人，**每台電腦都要裝** |

**為什麼要另外裝 Git**：GitHub Desktop 自己帶的 Git 只給 GitHub Desktop 用；Obsidian Git 外掛要用電腦裡安裝的 Git。Obsidian Git 的官方說明特別寫：在 Windows「只裝 GitHub Desktop 不夠」。

**Windows：裝 Git for Windows**（依 Obsidian Git 官方說明）

1. 到 <https://git-scm.com/download/win> 下載安裝程式，一路用預設值安裝。
2. 過程中有兩頁要確認維持預設：PATH 那一頁選的是 **Git from the command line and also from 3rd-party software**；credential helper 那一頁選的是 **Git Credential Manager**。
3. 第一次上傳時（第 2 節），Git Credential Manager 會跳出 GitHub 登入視窗，選用瀏覽器登入就好，不用自己產生 token。

**macOS：裝 Git 並讓鑰匙圈記住登入**（依 Obsidian Git 官方說明）

1. 打開「終端機」（應用程式 → 工具程式 → 終端機），輸入 `xcode-select --install` 按 Enter，跳出視窗後按「安裝」。已經裝過的話會說已經安裝，跳過即可。
2. 在終端機輸入 `git config --global credential.helper osxkeychain` 按 Enter（讓 macOS 鑰匙圈記住 GitHub 登入）。
3. 還要用 GitHub token 做一次登入。這一步要等儲存庫建好，所以放在[第 2 節](#2-讓-obsidian-自動同步obsidian-git)。

**Linux**：Obsidian 請用 AppImage 版（Obsidian Git 說明指出 Snap 版找不到 Git，Flatpak 版不建議），登入照 Obsidian Git 官方說明的 Authentication › Linux（用 `libsecret` 記住登入）。GitHub Desktop 沒有官方的 Linux 版。

**還要知道**

- 筆記資料夾如果已經放在 OneDrive、Dropbox、iCloud 這類雲端資料夾裡，用 Git 之後請不要再讓雲端同步它（兩種同步一起跑容易產生衝突檔）。要搬資料夾，先關掉 Zotero 和 Obsidian，搬好後在 ZotMax 設定改資料夾位置。
- 為了用 GitHub 同步，ZotMax 只多寫兩個小檔案：`.gitignore` 和 `.zotmax/auto-writer.json`。

## 1 第一台電腦：把筆記資料夾放上 GitHub

**結論先講**：在研究室桌機先讓 ZotMax 建立 `.gitignore`，再用 GitHub Desktop 把筆記資料夾變成儲存庫、發布成**私人**儲存庫。順序很重要：先有 `.gitignore`，PDF 這些不該上傳的檔案才不會在第一次就被放上去。

請在**有設定主題搜尋機器人和 PubMed 追蹤的那台電腦**做這一節（它會負責自動更新，見[誰負責自動更新](#誰負責自動更新)）。

### 先按「建立 .gitignore」

**結論先講**：一個按鈕。它寫好 `.gitignore`（告訴 Git 哪些檔案不要上傳），同時讓這台電腦負責自動更新。

1. 打開 Zotero → 設定（Windows：編輯 → 設定；macOS：Zotero → 設定）→ **ZotMax** → **同步**。
2. 找到「筆記資料夾（Obsidian 或一般資料夾）」，確認「資料夾位置」是你的筆記資料夾（小林的是「文件\碩論筆記」）。
3. 往下看到小標題「**在兩台電腦用同一個筆記資料夾**」，說明寫著「要用 GitHub 在兩台電腦同步這個資料夾：先按「建立 .gitignore」，再照教學做。ZotMax 不會連到 GitHub，也不會存你的 GitHub 密碼。」
4. 按 **建立 .gitignore**。下面出現「已建立 .gitignore：Obsidian 的視窗配置、垃圾桶、系統暫存檔和 PDF 不會上傳。這台電腦也接下了自動更新。」（這台電腦之前已經做過自動更新、本來就是負責的那台時，只會出現前一句。）
5. 旁邊的 **教學：用 GitHub 同步筆記** 會打開這一頁。

**`.gitignore` 擋掉什麼**：

| 不上傳的 | 為什麼 |
|---|---|
| `.obsidian/workspace.json`、`.obsidian/workspace-mobile.json` | 每台電腦自己的 Obsidian 視窗配置（開了哪些分頁），兩台互相覆蓋只會一直衝突 |
| `.trash/` | Obsidian 的垃圾桶 |
| `.DS_Store`、`Thumbs.db`、`desktop.ini`、`*.tmp` | 系統和暫存檔 |
| `*.pdf` | PDF 留在 Zotero（用 Zotero 的檔案同步）；GitHub 不收超過 100 MB 的檔案 |

最後兩行 `!.zotmax/`、`!.zotero-bridge-citekeys.json` 的意思是「這兩個**一定要**上傳」：前者記錄哪台電腦負責自動更新，後者是 ZotMax 產生的 citation key。[證據摘記](evidence-notes.md)所在的 `ZotMax/` 資料夾（名字前面沒有點）也會一起上傳。Obsidian 的其他設定（外掛、外觀、CSS 片段）會上傳，所以第二台電腦一打開就有同樣的外掛和看板樣式。

- 資料夾裡本來就有 `.gitignore` 時，按鈕叫 **補齊 .gitignore**，只補上缺的幾行：「已在 .gitignore 補上 n 行，你原本寫的都保留。」已經齊全時按鈕不出現。
- 寫入失敗時會寫「寫入 .gitignore 失敗：…」，多半是資料夾沒有寫入權限或被別的程式鎖住。
- 「資料夾位置」指到不存在的資料夾（打錯字，或資料夾搬走了）時，按鈕不出現，只寫「找不到這個資料夾：先選一個存在的筆記資料夾，才能建立 .gitignore 或指定負責自動更新的電腦。」

### 用 GitHub Desktop 建立私人儲存庫

**結論先講**：登入 GitHub Desktop → 加入筆記資料夾（它會提議幫你建立儲存庫）→ Publish，並**勾著 Keep this code private**。

**登入（只做一次）**

1. 安裝並打開 GitHub Desktop。
2. Windows：選單 **File** → **Options…** → **Accounts**；macOS：選單 **GitHub Desktop** → **Settings…** → **Accounts**。按 **Sign Into GitHub.com**（第一次打開時歡迎畫面也有登入按鈕）。
3. 在「Sign in Using Your Browser」視窗按 **Continue With Browser**，在瀏覽器登入 `lin-example`，照提示回到 GitHub Desktop。（GitHub Desktop 不接受直接輸入帳號密碼，一定走瀏覽器。）
4. 同一個視窗按 **Git** → **Author**：選 **Use Git configuration**，按 **Edit**，填名字和 email 後按 **Save**。email 可以選 GitHub 提供的 `noreply` 地址，不公開你的信箱。這是每次存檔紀錄（commit）上的署名，Obsidian Git 也會用同一份。

**把筆記資料夾變成儲存庫**

1. 選單 **File** → **Add local repository…**（macOS：**Add Local Repository…**）。
2. 按 **Choose…**，選筆記資料夾本身（「文件\碩論筆記」，不是它的上一層）。
3. 視窗會說「This directory does not appear to be a Git repository. Would you like to create a repository here instead?」，按其中的連結 **create a repository**。
4. 在「Create a new repository」視窗：
   - **Name** 和 **Local path** 已經填好，**不要改**（改了 Name 會在旁邊另外建一個新資料夾）。資料夾名稱是中文沒關係，GitHub 上的名稱下一步再取。
   - **Initialize this repository with a README**：不要勾。
   - **Git ignore**：維持 **None**（ZotMax 已經寫好 `.gitignore`）。
   - **License**：維持 **None**。
5. 按 **Create repository**。GitHub Desktop 把資料夾裡目前的檔案（`.gitignore` 擋掉的除外）存成第一個紀錄「Initial commit」。

**發布成私人儲存庫**

1. 畫面上方按 **Publish repository**。
2. 「Publish repository」視窗：
   - **Name** 改成 `lin-thesis-notes`（GitHub 的儲存庫名稱用英文、數字和 `-`；中文會被換成 `-`）。
   - **Keep this code private** 一定要**勾著**。
3. 按 **Publish repository**。筆記多的話要等幾分鐘。
4. 確認：選單 **Repository** → **View on GitHub**，瀏覽器打開 `github.com/lin-example/lin-thesis-notes`，名稱旁邊要標著 **Private**。如果寫 Public，立刻到那一頁的 **Settings** → **General** 最下面的「Danger Zone」改成 private。

**回 Zotero 取個名字**

回到 Zotero 設定 → ZotMax → 同步（設定視窗一直開著的話，先關掉再打開，它才會看到新的 Git 資料夾），這一區多了幾行：「這個資料夾用 Git 同步。兩台電腦都開著 Zotero 時，只有一台做自動更新；另一台照常手動同步、產生報告，才不會互相蓋掉檔案。」和「自動更新由這台電腦（DESKTOP-…）負責。」

- 在「**這台電腦的名稱：**」填「研究室桌機」。另一台電腦的設定會用這個名稱告訴你誰負責自動更新（留空時用電腦的系統名稱）。
- 這個改變會寫進 `.zotmax/auto-writer.json`，下一次同步時上傳：用 Obsidian 的人交給第 2 節的 Obsidian Git；沒有 Obsidian 的見[只用 GitHub Desktop](#沒有-obsidian只用-github-desktop)。

## 2 讓 Obsidian 自動同步：Obsidian Git

**結論先講**：在 Obsidian 裝 Git 外掛，設定「啟動時先下載、每 10 分鐘存檔並同步」。之後只要 Obsidian 開著，筆記就會自己上傳和下載；**Obsidian 關著時什麼都不會同步**。

**安裝外掛**

1. Obsidian → **Settings** → **Community plugins**。第一次用要先按 **Exit Restricted mode**（中文介面是「離開受限模式」）。
2. 按 **Browse**，搜尋「Git」，選作者是 Vinzent 的 **Git**（就是 Obsidian Git），按 **Install**，再按 **Enable**。
3. Obsidian 本身的介面是中文時，選單位置一樣，名稱是對應的中文；外掛的設定只有英文。

**設定（Settings → 左側 Community plugins 底下的 Git）**

外掛的設定分成幾頁，依序打開：

| 設定頁 | 設定名稱 | 設成 | 意思 |
|---|---|---|---|
| **Sync** | **Pull on startup** | 打開 | Obsidian 一打開就先下載另一台電腦的改變 |
| **Sync** | **Push on commit-and-sync** | 打開（預設） | 存檔紀錄做好就上傳 |
| **Sync** | **Pull on commit-and-sync** | 打開（預設） | 上傳前先下載，減少衝突 |
| **Automatic** | **Auto commit-and-sync interval (minutes)** | `10` | 每 10 分鐘自動「存檔紀錄 + 下載 + 上傳」一次（預設 0 = 不自動） |
| **Automatic** | **Auto pull interval (minutes)** | `10` | 沒有改變時也每 10 分鐘下載一次，另一台的筆記不用等你改東西才進來 |
| **Automatic** | **Commit message on auto commit-and-sync** | 預設 `vault backup: {{date}}` 就好；想知道是哪台電腦，可以改成 `{{hostname}} {{date}}` | 每次存檔紀錄的說明 |

其他設定（特別是 **Advanced**）不用動。**Use separate commit and push intervals** 維持關閉。

**第一次登入**

- **Windows**：按 `Ctrl+P` 打開命令面板，輸入並執行 **Git: Commit-and-sync**。第一次會跳出 Git Credential Manager 的 GitHub 登入視窗，選用瀏覽器登入、在瀏覽器按授權。之後不用再登入。
- **macOS**（接續[你需要什麼](#你需要什麼)的第 3 步，依 Obsidian Git 官方說明）：
  1. 在 github.com 右上角頭像 → **Settings** → 左側最下面 **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**。
  2. **Token name** 填「obsidian-git-mac」；**Expiration** 選一個期限（到期要重做這幾步）；**Repository access** 選 **Only select repositories**，再選 `lin-thesis-notes`；**Permissions** 裡把 **Contents** 設成 **Read and write**、**Commit statuses** 設成 **Read and write**（Metadata 會自動是 Read-only）。按 **Generate token**，複製畫面上的 token（只顯示這一次）。
  3. 打開終端機，輸入 `cd `（cd 後面有一個空格），把筆記資料夾從 Finder 拖進終端機視窗，按 Enter；再輸入 `git pull` 按 Enter。
  4. `Username` 輸入 `lin-example`；`Password` 貼上 token（貼上時畫面不會顯示任何字），按 Enter。看到 `Already up to date.` 之類的字就成功了，鑰匙圈會記住，之後 Obsidian Git 不用再登入。
  5. token 等於密碼：不要貼進筆記，也不要傳給別人。
- 如果 Obsidian Git 說找不到作者（author identity unknown），到外掛設定的 **Identity** 頁填 **Repository author name** 和 **Repository author email**。

**每天怎麼用**

- **開工**：先打開 Obsidian（Pull on startup 會先下載），再打開 Zotero。
- **收工**：關 Obsidian 前執行命令面板的 **Git: Commit-and-sync**，或直接用 **Git: Commit-and-sync and then close Obsidian**。不然最後 10 分鐘內的改變要等下次打開 Obsidian 才上傳。
- **Obsidian 關著時**：什麼都不會同步。負責自動更新的電腦（研究室桌機）就算 Zotero 開著寫了新筆記，也要等 Obsidian 打開才會上傳。所以兩台電腦換手時，記得在舊的那台開著 Obsidian 讓它同步一次。
- 想看同步狀態：命令面板 **Git: Open source control view**。

## 3 第二台電腦：下載同一個資料夾

**結論先講**：在筆電用 GitHub Desktop 把 `lin-thesis-notes` 下載（clone）下來，用 Obsidian 打開，再把 ZotMax 的筆記資料夾指到這裡。ZotMax 會看到「自動更新由「研究室桌機」負責」，筆電就不會跟它搶著寫檔案。

先確認研究室桌機的改變都已經上傳（Obsidian 開著同步過一次，或在 GitHub Desktop 看到沒有待上傳的東西）。

**用 GitHub Desktop 下載**

1. 筆電安裝 GitHub Desktop，用同一個帳號 `lin-example` 登入（同第 1 節的「登入」）。用 Obsidian 的話，也照[你需要什麼](#你需要什麼)在筆電裝好 Git。
2. 選單 **File** → **Clone repository…**（macOS：**Clone Repository…**）。
3. 在 **GitHub.com** 分頁的清單選 `lin-example/lin-thesis-notes`。
4. **Local path** 旁按 **Choose…**，選要放的位置（例如「文件」）。GitHub Desktop 會在那裡建立 `lin-thesis-notes` 資料夾。
5. 按 **Clone**，等它下載完。

資料夾名稱和研究室桌機不同（`lin-thesis-notes` 和「碩論筆記」）沒關係：每台電腦的 ZotMax 各自記自己的資料夾位置。

**用 Obsidian 打開**

1. Obsidian 的 vault 切換畫面（左下角 vault 名稱 → **Manage vaults…**）→ **Open folder as vault** → 選剛才的 `lin-thesis-notes` 資料夾。
2. Obsidian 問「Do you trust the author of this vault?」時，作者就是你自己，按 **Trust author and enable plugins**。Obsidian Git 外掛和它的設定已經跟著資料夾過來了，不用重裝。
3. 照[第 2 節](#2-讓-obsidian-自動同步obsidian-git)的「第一次登入」在筆電登入一次（Windows 用 Git Credential Manager；macOS 用 token）。

**在 Zotero 指到這個資料夾**

1. 筆電的 Zotero → 設定 → **ZotMax** → **同步** →「筆記資料夾（Obsidian 或一般資料夾）」。
2. 選和研究室桌機**一樣的類型**：**Obsidian vault**（沒有 Obsidian 的選 **一般資料夾（沒有 Obsidian）**）。
3. 按「資料夾位置」旁的 **選擇資料夾…**，選 `lin-thesis-notes`。
4. 往下看「在兩台電腦用同一個筆記資料夾」這一區，應該寫著：「自動更新由「研究室桌機」負責（2026-12-11 起）。這台電腦的自動同步、撤稿提醒和定時搜尋不會寫進這個資料夾；你按的指令照常可用。」
5. 在「**這台電腦的名稱：**」填「筆電」。
6. 「建立 .gitignore」按鈕不會出現（`.gitignore` 已經跟著資料夾下載下來了）。

筆電有打開自動同步的話，「自動同步」底下會多一行：「這台電腦不負責自動更新：自動同步只更新 Notion，筆記資料夾由「研究室桌機」更新。」

## 誰負責自動更新

**結論先講**：同一個筆記資料夾，**只有一台電腦在背景自動寫檔案**（ZotMax 叫它「負責自動更新」的電腦）；你自己按的指令在每台電腦都照常可用。這樣兩台電腦同時開著 Zotero，也不會各寫一份、互相蓋掉。

**哪些是自動更新（只有負責的電腦做）**

- **自動同步**：Zotero 條目、註記或筆記一改就更新文獻筆記（包括 Zotero 刪掉的條目標成「已刪除」）。
- **撤稿提醒**：Zotero 發現撤稿後自動更新已同步的筆記。
- **主題搜尋機器人和 PubMed 追蹤的定時搜尋**：每小時檢查、到期就搜尋的那些。

**哪些是你按的（每台電腦都可以）**：手動 **同步**、更新研究儀表板／首頁與主題頁、PRISMA、進度報告、評讀表、**主題搜尋機器人：立即搜尋**、**檢查新文獻（PubMed 追蹤）**……所有指令。不負責的電腦只是「不在背景自己寫」，不是「不能用」。

**為什麼只讓一台做**：兩台電腦都開著 Zotero 時，Zotero 同步會把同一個改變送到兩台，兩台的自動同步就會同時改同一篇筆記，下次 Git 同步時變成衝突；定時搜尋也會兩台各匯入一次同樣的文獻。

**怎麼記錄是哪一台**：筆記資料夾裡的隱藏檔 `.zotmax/auto-writer.json` 寫著負責的電腦名稱和從哪天開始。它跟著資料夾同步，所以第二台電腦一下載就知道。只用一台電腦的人不用管它：第一次自動更新時，這台電腦就自動接手。

**不負責的電腦會怎樣**

- 第一次跳過時通知一次：「ZotMax：這台電腦不做自動更新」「筆記資料夾的自動更新（自動同步、撤稿提醒、搜尋機器人和 PubMed 追蹤的定時搜尋）由「研究室桌機」負責；你在這台電腦按的指令照常可用。要改由這台電腦負責：設定 → ZotMax → 同步 → 筆記資料夾。」之後不再提醒（同一台負責的電腦只通知一次）。
- 自動同步照樣更新 Notion，只是不寫筆記資料夾。
- 你在筆電的 Zotero 改了東西，筆記要等研究室桌機開著 Zotero（Zotero 同步把改變帶過去後它會自動更新），或你在筆電按一次 **同步**，才會更新。
- 主題搜尋機器人和 PubMed 追蹤的設定存在各自電腦的 ZotMax 裡。它們只在負責的電腦上定時搜尋；在不負責的電腦上用 **主題搜尋機器人：立即搜尋**、**檢查新文獻（PubMed 追蹤）**（或設定頁的「立即檢查全部」）照常可以跑。所以請讓**設定了機器人和追蹤的那台**負責。

**換一台負責**

1. 在要接手的電腦打開 Zotero 設定 → ZotMax → 同步 → 筆記資料夾 →「在兩台電腦用同一個筆記資料夾」。
2. 按 **改由這台電腦負責**。顯示「已改由這台電腦負責。另一台電腦收到這個變更（下次 Git 同步）就會停止自動更新。」
3. 讓 Obsidian 開著同步一次（或用 GitHub Desktop 上傳），另一台下載後就停止自動更新。

**電腦退役或壞掉**：不用在舊電腦上做什麼。在留下來的電腦看到「自動更新由「研究室桌機」負責（2026-09-01 起）」時，按 **改由這台電腦負責** 就好。

**設定裡會看到的幾種狀態**

| 這一行寫 | 意思 | 要做什麼 |
|---|---|---|
| 自動更新由這台電腦（研究室桌機）負責。 | 就是這台 | 不用做什麼 |
| 自動更新由「研究室桌機」負責（2026-12-11 起）。… | 另一台負責 | 想換就按 **改由這台電腦負責** |
| 還沒指定哪台電腦負責自動更新：第一台做自動更新的電腦會接手。 | 還沒有紀錄 | 想指定就按 **由這台電腦負責** |
| 讀不懂 .zotmax/auto-writer.json（多半是同步衝突），兩台電腦都先暫停自動更新。按「改由這台電腦負責」就會修好。 | 紀錄檔被同步衝突弄壞 | 在要負責的那台按 **改由這台電腦負責** |

讀不懂時，兩台電腦每次打開 Zotero 後都會通知一次：「ZotMax：自動更新暫停」，直到有一台按了 **改由這台電腦負責**。

**特殊情況**：把整個 Zotero 設定檔（profile）複製到新電腦時，兩台會被當成同一台，都以為自己負責。新電腦請重新安裝 Zotero 和 ZotMax，不要複製設定檔。

## 手機（選用）

**結論先講**：手機和平板上**沒有 ZotMax**（它只在電腦的 Zotero 裡跑）。Obsidian Git 在手機上可以裝，但作者自己寫「非常不穩定，不建議在手機上用」；想在手機上看筆記，建議只看，或改用 Obsidian Sync／iCloud。

**Obsidian Git 在手機上的限制**（依 Obsidian Git 官方說明）

- 手機上用的是 JavaScript 版的 Git，筆記資料夾大時會很慢，可能讓 Obsidian 當掉、記憶體不足，或下載一直跑不完。作者說這個問題他沒辦法修。
- 只能用 GitHub 的 **personal access token** 登入（不支援 SSH），token 要存在手機的 Obsidian 裡（外掛設定 **Identity** → **Git server password or access token**）。手機遺失時要記得到 GitHub 刪掉這個 token。
- 不同系統允許的檔名不同，電腦上能用的檔名在手機上可能讓下載失敗。

**建議的做法**

- **只要看**：在手機瀏覽器登入 github.com，打開 `lin-thesis-notes` 就能看每一篇筆記（私人儲存庫只有登入的你看得到；Obsidian 的卡片和連結會顯示成一般文字）。
- **要在 Obsidian 裡看和劃線**：用 Obsidian Sync 或 iCloud 把其中一台電腦的筆記資料夾同步到手機或平板，做法見[常見問題：平板](faq.md#windows-電腦配-ipadobsidian-syncicloudnotion-三種做法)。Obsidian Sync 不同步 `.git` 這類隱藏資料夾，可以和 Git 並用；iCloud 會連 `.git` 一起同步，Obsidian Git 的說明提醒這可能讓手機上的 Obsidian 開得很慢。
- 真的要在手機用 Obsidian Git：先在兩台電腦把改變都上傳，再照 Obsidian Git 官方說明（Getting Started › Mobile）設定，並把它當成實驗性的。

## 遇到衝突怎麼辦

**結論先講**：衝突是「同一個檔案，在兩次同步之間被兩台電腦都改了」。Git 會把兩邊都留在檔案裡讓你選。ZotMax 產生的頁面隨便留一邊都行，之後在負責的電腦再產生一次就好；你自己寫的內容要手動把兩邊合在一起。

**什麼時候會發生**：例如在研究室桌機改了某篇筆記的「✍️ 我的筆記」，還沒同步，又在筆電改了同一篇。ZotMax 1.1.0 起，內容沒變的頁面不會只因為時間戳記不同就重寫，負責自動更新的也只有一台，所以 ZotMax 自己造成的衝突很少。

**在 Obsidian 解決**（依 Obsidian Git 官方說明）

1. Obsidian 跳出「Merge conflict in 1 file. Resolve conflicts and commit manually.」這類通知。
2. 命令面板執行 **Git: Open source control view**，有衝突的檔案列在 **Conflicts** 底下，點一下打開。
3. 檔案裡被標出的每一塊，選 **Keep ours**（留這台電腦的）、**Keep theirs**（留另一台下載來的）或 **Keep both**（兩邊都留，再自己整理成一段），也可以直接改文字。自己改時，要把 `<<<<<<<`、`=======`、`>>>>>>>`（有的話還有 `|||||||`）這幾行標記刪掉。
4. 檔案旁的衝突數字變成 0 後，按檔案旁的 **Mark resolved**（加號圖示）。每個衝突檔案都做一次。
5. **Conflicts** 清空後，在 source control 輸入一句說明，按 **Commit** 完成合併，再執行 **Git: Commit-and-sync**（或 **Git: Push**）。還沒 commit 之前，自動同步會一直停著。

**在 GitHub Desktop 解決**（沒有 Obsidian 時）：按 **Pull origin** 遇到衝突時，GitHub Desktop 會列出有衝突的檔案（視窗標題類似「Resolve conflicts before Merge」）。每個檔案可以 **Open in …**（用你的文字編輯器改）或在下拉選單選用其中一邊的版本（**Use the modified file from …**）。全部處理完按 **Continue merge**，再按 **Push origin**。

**依檔案種類決定留哪邊**

| 衝突的檔案 | 怎麼處理 |
|---|---|
| ZotMax 產生的部分：文獻筆記裡 `%% zotero-bridge:start %%` 到 `%% zotero-bridge:end %%` 之間、研究儀表板、首頁、主題頁 | 留哪一邊都可以（選 **Keep theirs** 最省事）。之後在負責自動更新的電腦按一次 **同步**，或研究專案頁的「更新首頁與主題頁」（快速指令 → 更新研究儀表板），ZotMax 會重新產生正確的內容 |
| 你自己寫的：「✍️ 我的筆記」、區塊外的文字、你自己的筆記檔 | 用 **Keep both**，再自己把兩段整理成一段 |
| `ZotMax/Records/` 裡的證據摘記、主張和下一步 | 是你寫的，兩邊都看過，留對的那一句；檔案最上面 `zm_` 開頭的屬性只留一組 |
| `ZotMax/projects.json`、`ZotMax/references.json` | 留哪一邊都可以，ZotMax 會重寫 |
| `.zotmax/auto-writer.json` | 留哪一邊都可以；或乾脆不管它，在要負責的電腦按 **改由這台電腦負責**，ZotMax 會把它重寫好 |

**預防**：開工前先讓 Obsidian Git 下載（打開 Obsidian、等 Pull on startup 做完），再開始寫；收工時執行 **Git: Commit-and-sync**。不要在兩台電腦同時改同一篇筆記。

**研究儀表板、首頁和主題頁，只在負責的電腦更新**：這幾頁有一部分內容來自那台電腦自己的設定（AI 用量、搜尋機器人的待看數、群島地圖的連結路徑），兩台電腦各按一次「更新研究儀表板」，產生的內容會不一樣，就容易衝突。手動同步單篇文獻筆記兩台都可以；整理這幾頁，請在負責自動更新的電腦做。

## 不要放進去的東西

**結論先講**：私人儲存庫不等於安全的保險箱。**病人資料、沒有去識別的研究資料、PDF、API key 和密碼、大型資料檔**都不要放進筆記資料夾。

- **病人資料、沒有去識別的研究資料**：私人只代表別人看不到，但密碼外洩、手機遺失、不小心按了「Make public」或把儲存庫分享給別人，資料就出去了；而且 Git 會保留每一個版本，刪掉檔案後歷史紀錄裡還在。研究資料放哪裡要先看你的 IRB 計畫書、醫院和學校的規定。病歷號、姓名、生日、訪談逐字稿裡的可識別內容都算。
- **PDF**：GitHub 不收超過 100 MB 的單一檔案（超過 50 MB 就會警告），文獻 PDF 也有著作權問題。PDF 本來就留在 Zotero、用 Zotero 的檔案同步；ZotMax 的 `.gitignore` 已經擋掉 `*.pdf`。如果你刻意在 vault 裡放了 PDF，它們不會上傳，另一台電腦也看不到。
- **API key、密碼、token**：ZotMax 的 API key 存在 Zotero 的密碼管理員，不在筆記資料夾裡；請不要把它們貼進筆記。macOS 用的 GitHub token 也一樣。
- **大型資料檔**：SPSS、Excel 原始資料、訪談錄音、影片。GitHub 建議一個儲存庫最好小於 1 GB；檔案越多越大，每台電腦的同步越慢。
- **已經上傳的東西**：之後再加進 `.gitignore` 不會讓它從 GitHub 消失，也不會從歷史紀錄消失。不小心上傳了敏感資料，最保險的做法是刪掉整個儲存庫重建（見[停止同步](#停止同步)），並更換外洩的密碼或 key。

## 沒有 Obsidian：只用 GitHub Desktop

**結論先講**：筆記資料夾是一般資料夾的人，用 GitHub Desktop 一個程式就夠了，不用另外裝 Git。第 1 節完全照做；每天開工前按 **Fetch origin** / **Pull origin** 下載，收工時 **Commit to main** 再 **Push origin** 上傳。「誰負責自動更新」也一樣適用。

**第一次**：照[第 1 節](#1-第一台電腦把筆記資料夾放上-github)做（建立 .gitignore、建立並發布私人儲存庫、取電腦名稱）。取完名稱後，GitHub Desktop 的 **Changes** 會出現 `.zotmax/auto-writer.json`，照下面「收工」上傳一次。

**第二台電腦**：照[第 3 節](#3-第二台電腦下載同一個資料夾)的「用 GitHub Desktop 下載」和「在 Zotero 指到這個資料夾」，類型選 **一般資料夾（沒有 Obsidian）**。

**每天**

1. **開工**（打開 Zotero 之前）：打開 GitHub Desktop，按上方的 **Fetch origin**。有新東西時按鈕會變成 **Pull origin**，再按一次下載。
2. **收工**：GitHub Desktop 左側 **Changes** 列出改過的檔案。在左下角 **Summary** 寫一句話（例如「12/11 筆電」），按 **Commit to main**，再按上方的 **Push origin**。
3. 忘了上傳就換到另一台電腦，兩邊的改變還是會合在一起；只有同一個檔案兩邊都改了才會衝突（見[遇到衝突怎麼辦](#遇到衝突怎麼辦)）。

負責自動更新的電腦開著 Zotero 時會在背景寫筆記，所以它收工時通常都有東西要上傳。

## 停止同步

**結論先講**：關掉 Obsidian Git、把資料夾從 GitHub Desktop 移除，筆記檔案都留在電腦裡；GitHub 上的儲存庫想刪再刪。

1. **Obsidian**：Settings → Community plugins，把 **Git** 關掉（或解除安裝）。只想讓某一台停，就只在那一台關。
2. **GitHub Desktop**：選單 **Repository** → **Remove…**，在「Remove repository」視窗**不要勾** **Also move this repository to Recycle Bin**（macOS 是 Trash），按 **Remove**。這只是讓 GitHub Desktop 不再管這個資料夾，檔案都還在。
3. **GitHub 上的儲存庫**（選用）：在 github.com 打開 `lin-thesis-notes` → **Settings** → **General** 最下面「Danger Zone」→ **Delete this repository**，照畫面按 **I want to delete this repository**、**I have read and understand these effects**，輸入儲存庫名稱後確認。刪掉後就沒有雲端那一份了（GitHub 說明部分儲存庫在 90 天內可以還原），請確定每台電腦上的筆記都已經是最新的。
4. **留下來的檔案**：`.gitignore` 和 `.zotmax` 資料夾放著沒有害處，也可以刪（`.zotmax` 會在下次自動更新時再建立一個小檔案）。資料夾裡隱藏的 `.git` 資料夾是 Git 的版本紀錄，想讓這個資料夾完全不再是 Git 資料夾可以刪掉它（筆記本身不受影響）。
5. **留下來繼續用的那台電腦**：如果設定裡寫的是「自動更新由「筆電」負責」，在這台按 **改由這台電腦負責**，不然這台不會做自動更新。
