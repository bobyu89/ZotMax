# 交班事項（2027-01-02 更新）

## 每次做完都要記帳（BOB 2026-12-28 交代）

每做完一件事，就把用掉的 token 加進 `docs/dev/token-cost.md`，做法寫在那個檔案最下面。回報時順便說這次增加多少。

## 1.6.1（2027-01-02，PR 開著，等 BOB 說合併）

- 第一次安裝 Obsidian 外掛時，把 `zotmax` 加進 `.obsidian/community-plugins.json`；更新和修復不碰。外掛第一次在這台電腦啟動時，自己打開面板一次（看 localStorage 有沒有 `zotmax`）。受限模式和「信任作者」還是使用者自己按。
- 這改掉了 1.4.0 起寫在說明裡的「也不會替你打開外掛」。合併前要 BOB 同意。
- 真的 Obsidian 1.16.2 試過：按信任後面板自己打開；先選受限模式、再離開，也會打開；關掉面板重開不會再跳。按信任後 Obsidian 會多開設定視窗，說明都寫了。
- 圖解課第 7 堂剩 9 步。圖檔名沒有跟著改號（`workbench-4` 是第 3 步），免得瀏覽器暫存的舊圖配到新步驟。

## 第 7 堂圖解課（2027-01-02）

- PR #70 已合併上線：`site/lessons.html#workbench`，從安裝 Obsidian 外掛到匯出 Word，10 步，中英文。原本的第 7 堂（每天自動找新文獻）變成第 8 堂，網址 `#news` 沒變。
- 只改網站和使用說明，外掛還是 1.6.0。
- 實際走一遍時發現：裝好外掛後，Obsidian 會問「您信任此儲存庫的作者嗎？」。按了信任，ZotMax 的開關還是要自己打開。兩份證據摘記說明都補上了。
- 第 10 步的 Word 是示意圖，等有人在真的 Word 試過再換成截圖。

## 1.6.0（2027-01-01）

- **main = 1.6.0**（Obsidian 寫作工作台，PR #69，2027-01-01 合併）。BOB 選的是：做在 Obsidian 裡；有 ZotLit 就在 Obsidian 讀 PDF，沒有就跳到 Zotero；匯出乾淨的 Word，再自己套學校範本。
- 還沒試過：真的 Microsoft Word 按 Refresh、Windows 和 Mac 的 Obsidian。已知小問題：英文字後面緊接 `**（…）**` 時，Word 會留下星號（和統計顯著的星號分不開，故意不改）。
- 設計：`docs/dev/1.6.0-design.md`。程式：`obsidian/plugin.cjs`（面板、草稿、引用）、`obsidian/word.cjs`（草稿 → Word）、`content/export.js` 的 `forCompanion()`（寫 `ZotMax/references.json`）。
- 不做：AI 代寫、學校範本庫、手機版、把老師在 Word 的修改帶回 Obsidian。
- PR 裡不放 `docs/dev/`；合併後再從分支紀錄放回來。

## 之前的狀態（0.40.0 前後）

- **main = 0.39.0**（PR #47 已合併）。v0.39.0 release 已核對：asset sha256 `cdc82319…6b63` = updates.json 的 update_hash。
- **PR #48 = 0.40.0 ＋ 0.41.0**（BOB 說「繼續製作」，0.41.0 疊在同一分支；兩版一起合併）。0.41.0：G 撤稿提醒、H 檢索驗證與引文追蹤輪次、I PICO 檢索詞表、J 機器人臨床指引層級與可能影響 GRADE，四部分各經一位審查者修正，`npm test` 938/938，README／DESIGN 已更新（設計見 `docs/dev/0.41.0-design.md`）。
- **0.40.0 = 草稿 PR #48**（分支 `claude/nice-cerf-7tnr4g`）：https://github.com/bobyu89/ZotMax/pull/48
  - 程式、測試、xpi、updates.json 都已推上；本機 `npm test` 857/857 通過。
  - CI 全綠（2026-10-29）；README.md 和 DESIGN.md 已更新（2026-11-02）。
  - BOB 說「先到這邊」，**還沒合併**。
- 計畫文件（Claude Docs）：https://claude.ai/artifact/FeCog2pWuFNeJHmiYWGHVM
- 痛點地圖儀表板：https://claude.ai/artifact/FoMxkWNYpeVZNewAHgeGs9

## 待辦（依序）

1. ~~補 0.40.0 文件~~、~~四個小地方~~（2026-12-02 已完成：設定頁說明與搜尋字串、指令 keywords、日誌表單錯誤改為粗體＋⚠️）。CI 上 topic-bot-smoke 的檢索日誌測試偶發失敗（讀到還沒寫完的檔案），已改成等內容寫入。
2. **刪掉 `docs/dev/`**（或保留但不放進 release）：這個資料夾只是交班用，0.40.0 合併前移除，或改放到別處。
3. 查 PR #48 CI；全綠後等 BOB 說「合併」。
4. 合併流程（固定）：
   1. PR 標 ready → squash merge（帶 `expectedHeadSha`）。
   2. 等 release workflow 跑完，核對 v0.40.0 asset 的 sha256 = updates.json 的 update_hash。
   3. 重開分支：`git fetch -q origin main claude/nice-cerf-7tnr4g && git checkout -q -B claude/nice-cerf-7tnr4g origin/main && git merge -q -s ours --no-ff origin/claude/nice-cerf-7tnr4g -m "Restart … after #48"`（加 Co-Authored-By 與 Claude-Session trailer），push。
   4. 取消訂閱 PR。
5. ~~0.41.0~~（已合併 #48）。~~0.42.0~~（K/L/M 完成、審查修正、README/DESIGN，草稿 PR 待合併；設計 `docs/dev/0.42.0-design.md`）。下一版是 **0.43.0**（N 評讀導讀與我的術語本、O 研究工具卡；規格 roadmap-research-report.md 0.43.0、proposals-and-verdicts.md #17、#13）。原：下一版是 **0.42.0**（K 指導教授迴圈、L 草稿綜整健檢、M 缺口論證卡；規格在 roadmap-research-report.md 與 proposals-and-verdicts.md #5／#14／#19、#11、#12）。原第 5 項：**下一版 0.41.0**（計畫文件「0.41.0：證據完整性」）：
   - G 撤稿旗標第一階段（`Zotero.Retractions` 包 try、frontmatter、⛔、PRISMA `retractedIncluded`、增量同步要能改舊筆記的受管理 frontmatter）
   - H 基準文獻回收率與引文追蹤輪次（不做 capture–recapture）
   - I PICO 檢索詞表（Entry Terms 取自 esummary `ds_meshterms`）
   - J 機器人「臨床指引」層級與「可能影響 GRADE」標記
   - 規格與審查意見：`docs/dev/roadmap-research-report.md`（第 3 節）與 `docs/dev/proposals-and-verdicts.md`（#1、#9、#16、#4／#18 的保留部分）。
   - 做法沿用 0.39.0／0.40.0：一位 agent 先寫設計與檔案分工 → 分批實作 → 每部分兩位審查者（正確性、規格／教練原則）→ 修正 → 補文件 → 改版號、`npm run build`、刪舊 xpi、`npm test` → commit、push、草稿 PR、訂閱。

## 0.42.0 需要 BOB 確認的事（目前照預設）

見 `docs/dev/0.42.0-design.md` §7 的 7 題：研究生引導是否開進度報告、扁平結構的「寫作」資料夾、想問老師標記存 pref、決策日期、Word .docx、缺口卡 PubMed 查詢預設開、口試題的 Sandberg & Alvesson 出處。

## 0.40.0 需要 BOB 確認的事

- 華藝的「護理雜誌」和 PubMed 的「Hu li za zhi」期刊名不同，「期刊＋年＋卷＋起始頁」比對不到，只能靠 DOI 或標題（0.39.0 遺留）。要不要加中英期刊對照表？
- 0.40.0 實作者的未解問題列在 `docs/dev/0.40.0-docs-notes.md` 各部分的 OPEN QUESTIONS。

## 固定規則（提醒接手的人）

- 回覆 BOB：繁體中文、結論先行、醫學術語保留英文；AI 是教練不是代筆；每個功能都有開關；學術內容附 APA 文獻。
- 只推到 `claude/nice-cerf-7tnr4g`；不 force-push；BOB 說「合併」才合併；不改已發布的 updates.json 條目。
- repo 已改名為 bobyu89/ZotMax，MCP 呼叫仍用 repo 名 `zotero-bridge`。
- Commit 結尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` 和 `Claude-Session:` trailer；repo 內不寫模型名稱。
- 範例圖與 artifact 只用虛構資料，不用 BOB 的真實資料。
