# ZotMax 精簡改版計畫（BOB 已同意，2026-12-02）

完整文件：https://claude.ai/artifact/55Lc8DS23RsmmxwpGXopge

- 定位：研究生寫論文的實證教練。主要使用者＝研究所學生寫論文。BOB 最常用：AI 筆記匯出到 Obsidian。Obsidian 是加分項（沒有 vault 也要能走完主線）。
- 研究生主線六階段：1 研究問題（研究主題精靈、PICO、檢索詞表）→ 2 檢索（檢索視窗含日誌、引文追蹤）→ 3 每日新文獻收件匣（每日 PubMed 機器人）→ 4 篩選（PRISMA、找重複、撤稿）→ 5 閱讀與評讀（AI 筆記→Obsidian、評讀表＋陪練、GRADE）→ 6 寫作（依島大綱、缺口卡、草稿健檢、進度報告）。
- 功能盤點：主線 17、併入 12、選用 5（autoClassify, reviewDraft, aiHighlights, classifyAI, statsExplainer）、移除 2（conceptsAI, geminiExport）。BOB 同意：移除這兩個；星球地圖與每週任務改選用、預設關閉，只保留依島文獻探討大綱；AI 文獻探討草稿在研究生模式預設關。
- 版本：
  - 0.43.0 研究主題精靈：主題（一句話或貼任一 AI——Claude/ChatGPT/Grok——的回答）→ 關鍵字（免 key：ZotMax 給規定格式的提示詞，使用者貼到任一 AI 再把回答貼回；或用已設定的 AI provider 直接建議；或自己打；全部預設不勾）→ MeSH 一律經 NLM 查證（AI 給的詞不直接採用）→ PICO 檢索詞表組 PubMed 檢索式、測筆數、檢索式體檢 → 一鍵建立該分類的每日 PubMed 主題機器人 → 勾選匯入後自動排進 AI 筆記 → 主題、關鍵字來源、檢索式寫進 PICO 問題卡與檢索日誌。文獻一律來自 PubMed，不來自 AI（Walters & Wilder, 2023）。
  - 0.44.0 三種身分（研究生論文／臨床 EBP／完整）、首次啟用只問一題、工具列依六階段分組（研究生 ≤18 常用指令）、功能合併、移除兩功能、星球選用。
  - 0.45.0 研究專案頁取代儀表板／主題頁／星球頁入口；無 Obsidian 也能完成主線；README 重寫為 1 頁快速上手＋六階段指南。
  - 0.46.0 起：原定 N 評讀導讀、O 研究工具卡。
