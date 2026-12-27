// The notes folder: an Obsidian vault or, with notes.app "folder", a plain folder of Markdown files (the same layout;
// main.js vaultSettings → settings.app). The path stays in obsidian.vaultPath either way, so every module that
// writes to settings.vaultPath works unchanged; "folder" = a plain folder, anything else reads as obsidian
pref("extensions.zotero-bridge.obsidian.vaultPath", "");
pref("extensions.zotero-bridge.notes.app", "obsidian");
// The plain notes folder ZotMax has asked about once it had become an Obsidian vault (main.js offerObsidian)
pref("extensions.zotero-bridge.notes.vaultAsked", "");
pref("extensions.zotero-bridge.obsidian.vaultName", "");
pref("extensions.zotero-bridge.obsidian.folder", "Zotero");
pref("extensions.zotero-bridge.obsidian.filenameFormat", "citekey");
pref("extensions.zotero-bridge.obsidian.createBase", true);
// The literature note's 「重點」 (core.js buildBoard): "board" = 看板 of cards, "classic" = one callout
pref("extensions.zotero-bridge.obsidian.layout", "board");
// 看板: hide the properties the board already shows (cssclasses zm-compact-props, content/obsidian-style.js)
pref("extensions.zotero-bridge.obsidian.compactProperties", true);
// Notion: the folded sections in the four groups of the Obsidian 看板 (core.js notionToggles); false = one toggle per section
pref("extensions.zotero-bridge.notion.groupSections", true);
// "organized" (10 文獻/<collection>, numbered folders) or "flat" (before 0.23.0); empty: picked once by vault-layout.js
pref("extensions.zotero-bridge.obsidian.structure", "");
// The 看板 CSS snippet (content/obsidian-style.js) was installed once; a snippet the user turned off stays off
pref("extensions.zotero-bridge.obsidian.styleInstalled", false);
// true from the installation until the student has read that Obsidian needs a restart (main.js takeStyleNews)
pref("extensions.zotero-bridge.obsidian.styleNews", false);
// Rebuild <folder>/研究儀表板.md after each manual sync (content/dashboard.js)
pref("extensions.zotero-bridge.dashboard.autoUpdate", true);
// With the dashboard: <folder>/首頁.md and one page per Zotero collection in <folder>/主題/ (content/topics.js)
pref("extensions.zotero-bridge.dashboard.topicPages", true);
// 🗺️ 證據地圖: a Canvas per topic page, cards grouped by effect direction (topics.js)
pref("extensions.zotero-bridge.dashboard.canvas", true);
// 群島地圖 (the planetMap switch in features.js; content/planet.js, topics.js): the 🪐 island cards, 首頁's 我的星球,
// the map and the planet Canvas; off by default (選用, on in ⚙️ 完整)
pref("extensions.zotero-bridge.dashboard.planet", false);
// 依島文獻探討大綱 on a planet's topic page (content/planet.js): written whenever topic pages are on, with or without the map
pref("extensions.zotero-bridge.planet.outline", true);
pref("extensions.zotero-bridge.planet.history", "{}");
pref("extensions.zotero-bridge.planet.quests", "{}");
pref("extensions.zotero-bridge.planet.lastBuild", "");
// 文獻探討大綱的主張鷹架 (content/planet.js): the claim prompt, studies by effect direction, the verified-vs-other
// contrast, the certainty line and the setting prompt; the outline follows planet.outline
pref("extensions.zotero-bridge.planet.outlineScaffold", true);
// Concept hub notes (content/concepts.js): rebuild <folder>/<concepts.folder>/*.md after each manual sync;
// measures (and outcomes) from the structured data as concepts; alias groups (同義詞表, read whatever the switch says),
// one per line: 跌倒 = Accidental Falls = falls
pref("extensions.zotero-bridge.concepts.autoUpdate", true);
pref("extensions.zotero-bridge.concepts.folder", "概念");
pref("extensions.zotero-bridge.concepts.measures", true);
pref("extensions.zotero-bridge.concepts.outcomes", false);
pref("extensions.zotero-bridge.concepts.aliases", "");
pref("extensions.zotero-bridge.includeNotes", true);
pref("extensions.zotero-bridge.images.export", true);
pref("extensions.zotero-bridge.images.sendToAI", false);
pref("extensions.zotero-bridge.notion.database", "");
pref("extensions.zotero-bridge.notion.synthesisParent", "");
// Notion column IDs per data source ({ dsId: { "Zotero Key": "<property id>", … } }), so a renamed column is still found (content/notion.js)
pref("extensions.zotero-bridge.notion.propertyIds", "{}");
// Highlight colour → meaning, in display order (JSON array of { color, meaning }; empty = built-in: 黃 重要發現, 紅 限制／疑問…) (content/core.js)
pref("extensions.zotero-bridge.annotations.colorMeanings", "");
// Full text as Markdown (content/fulltext.js): subfolder next to each literature note, the markitdown executable
// (empty = built-in conversion only), References & co. cut before the text goes to the AI, a Notion child page
pref("extensions.zotero-bridge.fullText.folder", "全文");
pref("extensions.zotero-bridge.fullText.markitdownPath", "");
pref("extensions.zotero-bridge.llm.trimReferences", true);
pref("extensions.zotero-bridge.notion.fullTextPage", false);
pref("extensions.zotero-bridge.routing.rules", "[]");
pref("extensions.zotero-bridge.llm.enabled", true);
pref("extensions.zotero-bridge.llm.provider", "anthropic");
pref("extensions.zotero-bridge.llm.anthropicModel", "claude-opus-5-5");
pref("extensions.zotero-bridge.llm.effort", "medium");
pref("extensions.zotero-bridge.llm.openaiModel", "gpt-5.5");
// OpenRouter (llm.js PROVIDERS); empty = openrouter/free
pref("extensions.zotero-bridge.llm.openrouterModel", "");
pref("extensions.zotero-bridge.llm.openaiBaseURL", "");
pref("extensions.zotero-bridge.llm.fullTextLimit", "150000");
// Scanned PDFs without a text layer are sent to the AI as a file, up to these limits (content/scanned.js)
pref("extensions.zotero-bridge.llm.sendScannedPDF", true);
pref("extensions.zotero-bridge.llm.pdfMaxMB", "20");
pref("extensions.zotero-bridge.llm.pdfMaxPages", "100");
pref("extensions.zotero-bridge.llm.systemPrompt", "");
pref("extensions.zotero-bridge.llm.synthesisPrompt", "");
pref("extensions.zotero-bridge.autoSync", false);
// One notes folder on two computers (content/auto-writer.js): only the computer named in <folder>/.zotmax/auto-writer.json
// does the background writes (auto-sync, 撤稿提醒, the topic bots' and PubMed watches' scheduled runs); no marker = the
// first background write claims it. enabled false is a hidden escape hatch (no gate, no marker; no UI)
pref("extensions.zotero-bridge.autoWriter.enabled", true);
// This profile's device id, created on first need (Zotero.Utilities.randomString(12))
pref("extensions.zotero-bridge.autoWriter.deviceId", "");
// The name the other computer's settings show; empty = the host name
pref("extensions.zotero-bridge.autoWriter.deviceName", "");
// "<deviceId>|<claimedAt>" of the writer the one-time 「這台電腦不做自動更新」 notice was shown for
pref("extensions.zotero-bridge.autoWriter.notified", "");
// Reading status: Zotero tag <prefix><status>, Notion "Status" column, Obsidian `status` (status.js)
pref("extensions.zotero-bridge.status.enabled", true);
pref("extensions.zotero-bridge.status.tagPrefix", "狀態/");
pref("extensions.zotero-bridge.status.tagEmoji", true);
// Last synced status per item, only used when no Obsidian vault is configured
pref("extensions.zotero-bridge.status.synced", "{}");
// API keys and the Notion token are kept in the login manager (content/secrets.js), not here
pref("extensions.zotero-bridge.usage.ledger", "{}");
pref("extensions.zotero-bridge.usage.prices", "");
pref("extensions.zotero-bridge.export.autoUpdate", false);
pref("extensions.zotero-bridge.export.bibtex", false);
// Chinese-language items in Chinese APA 7 (content/apa-zh.js); style "thesis" (。) or "twna" (．)
pref("extensions.zotero-bridge.apaZh.enabled", true);
pref("extensions.zotero-bridge.apaZh.style", "thesis");
pref("extensions.zotero-bridge.apaZh.chineseFirst", true);
pref("extensions.zotero-bridge.batch.pending", "");
// Claude Message Batches for bulk AI notes (content/ai-batch.js): offered when a manual run needs AI notes for at
// least batchThreshold items with Claude; batch.ai keeps the submitted batches across restarts
pref("extensions.zotero-bridge.llm.batchAPI", true);
pref("extensions.zotero-bridge.llm.batchThreshold", "10");
pref("extensions.zotero-bridge.batch.ai", "");
// Systematic/scoping review screening (content/screening.js): Zotero tag prefixes, exclusion
// reasons (one per line; empty = built-in list) and the Notion parent page for review pages
pref("extensions.zotero-bridge.screening.tagPrefix", "篩選/");
pref("extensions.zotero-bridge.screening.reasonPrefix", "排除原因/");
pref("extensions.zotero-bridge.screening.sourcePrefix", "來源/");
pref("extensions.zotero-bridge.screening.reasons", "");
pref("extensions.zotero-bridge.screening.notionParent", "");
// Review page per collection ("library/collections/KEY" → Notion page ID), so a rerun updates it
pref("extensions.zotero-bridge.screening.notionPages", "{}");
// PubMed new-literature watch (content/pubmed-watch.js): saved searches (JSON array), per-watch
// state (last check, PMIDs seen, queue), contact email for NCBI, PMIDs imported per watch and check,
// automatic checks every N hours, AI notes for new papers after a manual check, daily Obsidian list
pref("extensions.zotero-bridge.pubmedWatch.watches", "[]");
pref("extensions.zotero-bridge.pubmedWatch.state", "{}");
pref("extensions.zotero-bridge.pubmedWatch.email", "");
pref("extensions.zotero-bridge.pubmedWatch.maxPerWatch", "50");
pref("extensions.zotero-bridge.pubmedWatch.autoCheck", false);
pref("extensions.zotero-bridge.pubmedWatch.intervalHours", "24");
pref("extensions.zotero-bridge.pubmedWatch.runAI", false);
pref("extensions.zotero-bridge.pubmedWatch.digest", true);
// 來源/<name> tags counted as "other methods" in PRISMA 2020 (one per line or comma-separated; empty = 引文追蹤, 網站, 機構)
pref("extensions.zotero-bridge.screening.otherSources", "");
// 檢索健康檢查 card on the PRISMA note (content/screening.js): objective signals and the 3 things to ask a librarian
pref("extensions.zotero-bridge.screening.healthCheck", true);
// Citation searching with OpenAlex (content/citation-chase.js): email for the polite pool, requests
// per run, works per study and direction, direction "both" | "backward" | "forward"
pref("extensions.zotero-bridge.citationChase.email", "");
pref("extensions.zotero-bridge.citationChase.maxRequests", "100");
pref("extensions.zotero-bridge.citationChase.maxPerSeed", "200");
pref("extensions.zotero-bridge.citationChase.direction", "both");
// 引文追蹤輪次 (content/citation-chase.js): record rounds; the next round seeds only the newly included
pref("extensions.zotero-bridge.citationChase.rounds", true);
pref("extensions.zotero-bridge.topicBot.bots", "{}");
pref("extensions.zotero-bridge.topicBot.autoRun", true);
// 主題搜尋機器人 (content/topic-bot.js): 臨床指引 level, 可能影響 GRADE marker, folding expired candidates
pref("extensions.zotero-bridge.topicBot.guidelineTier", true);
pref("extensions.zotero-bridge.topicBot.gradeFlag", true);
pref("extensions.zotero-bridge.topicBot.expire", false);
pref("extensions.zotero-bridge.topicBot.expireWeeks", "4");
// 檢索日誌 (content/search-log.js): the log itself is a JSON file per collection in the Zotero data folder
// (zotero-bridge/search-log/) plus an Obsidian note, never a pref. Show 「📝 記一筆」 after opening a Chinese,
// CINAHL or grey-literature link; leave an exploratory draft per query and day when the topic bot or a PubMed
// watch runs; batches tagged 來源/… waiting for 「補記一筆」 in the log window (JSON array, at most 20)
pref("extensions.zotero-bridge.searchLog.offerAfterOpen", true);
pref("extensions.zotero-bridge.searchLog.autoDrafts", true);
pref("extensions.zotero-bridge.searchLog.pending", "[]");
// 檢索驗證 (content/search-validation.js): look a benchmark paper's PMID up by DOI when it has none
pref("extensions.zotero-bridge.searchValidation.lookupDOI", true);
// 檢索式體檢 after 測試檢索式 (PubMed watch, topic bot; content/query-check.js): only queries the user wrote or edited
pref("extensions.zotero-bridge.queryCheck.enabled", true);
// Medical-literature search links (content/search-links.js): source order and hidden sources
// (comma-separated IDs), custom sources (JSON array of { name, url with {q}, needsAccess }), the
// library proxy prefix (EZproxy, only for sources that need institutional access) and sources it
// skips, item-menu entries, item pane links, the 「🔎 延伸搜尋」 note callout, C in the PICO string,
// MeSH suggestions from NCBI in Tools → 醫學文獻快速搜尋…
pref("extensions.zotero-bridge.searchLinks.order", "");
pref("extensions.zotero-bridge.searchLinks.disabled", "");
pref("extensions.zotero-bridge.searchLinks.custom", "[]");
pref("extensions.zotero-bridge.searchLinks.proxyPrefix", "");
pref("extensions.zotero-bridge.searchLinks.proxyExclude", "");
pref("extensions.zotero-bridge.searchLinks.menuCount", "8");
pref("extensions.zotero-bridge.searchLinks.paneLinks", true);
pref("extensions.zotero-bridge.searchLinks.noteCallout", true);
pref("extensions.zotero-bridge.searchLinks.picoComparison", false);
pref("extensions.zotero-bridge.searchLinks.meshHelper", true);
// Feature switches (content/features.js), defaults = the 🎓 研究生論文 identity. Features that had an enable pref
// before use it instead: llm.enabled, llm.batchAPI, status.enabled, apaZh.enabled, images.export, dashboard.planet.
// features.version: the one-time migrations done (0 = none yet; 1 turns everything on for profiles that used the
// plugin before the switches existed; 2–12 give 進階 profiles the switches each version added, from the switch table
// as 0.43.0 shipped it; 13 (0.44.0) pins the prefs whose default changed for existing profiles, maps them to the
// closest identity and asks for the one-time notice; 14 (1.0.0) writes 研究專案頁 on and, with a vault, pins
// notes.app to obsidian for existing profiles; 15 (1.4.0) writes 證據摘記與下一步 off for existing profiles).
// features.identity: graduate | clinical | complete;
// features.identityNotice: "" | "pending" | "done": the window 0.44.0 to 1.4.0 showed once; "done" since 1.5.0 (setup.js)
pref("extensions.zotero-bridge.features.version", 0);
pref("extensions.zotero-bridge.features.identity", "graduate");
pref("extensions.zotero-bridge.features.identityNotice", "");
pref("extensions.zotero-bridge.feature.sync", true);
pref("extensions.zotero-bridge.feature.bibliography", true);
pref("extensions.zotero-bridge.feature.dashboard", true);
pref("extensions.zotero-bridge.feature.concepts", true);
pref("extensions.zotero-bridge.feature.fullTextMarkdown", true);
pref("extensions.zotero-bridge.feature.searchLinks", true);
pref("extensions.zotero-bridge.feature.pubmedWatch", false);
pref("extensions.zotero-bridge.feature.citationChase", true);
pref("extensions.zotero-bridge.feature.topicBot", true);
pref("extensions.zotero-bridge.feature.screening", true);
pref("extensions.zotero-bridge.feature.appraisalForm", true);
pref("extensions.zotero-bridge.feature.synthesis", true);
pref("extensions.zotero-bridge.feature.reviewDraft", false);
pref("extensions.zotero-bridge.feature.progressReport", true);
pref("extensions.zotero-bridge.feature.aiHighlights", false);
pref("extensions.zotero-bridge.feature.autoClassify", false);
pref("extensions.zotero-bridge.feature.classifyAI", false);
pref("extensions.zotero-bridge.feature.toolbarButton", true);
pref("extensions.zotero-bridge.feature.appraisalCoach", true);
pref("extensions.zotero-bridge.feature.statsExplainer", false);
pref("extensions.zotero-bridge.feature.zhMeta", true);
pref("extensions.zotero-bridge.feature.pico", true);
pref("extensions.zotero-bridge.feature.grade", true);
pref("extensions.zotero-bridge.feature.searchLog", true);
pref("extensions.zotero-bridge.feature.retraction", true);
pref("extensions.zotero-bridge.feature.searchValidation", true);
pref("extensions.zotero-bridge.feature.advisorMeeting", true);
pref("extensions.zotero-bridge.feature.draftCheck", true);
pref("extensions.zotero-bridge.feature.gapCards", true);
pref("extensions.zotero-bridge.feature.topicWizard", true);
pref("extensions.zotero-bridge.feature.weeklyQuests", false);
pref("extensions.zotero-bridge.feature.projectPage", true);
pref("extensions.zotero-bridge.feature.evidenceNotes", true);
// 研究專案頁 (content/project.js): the last project opened ("<libraryPath>/collections/<key>"), for opening it with no
// collection selected; empty or stale = the picker
pref("extensions.zotero-bridge.project.last", "");
// 我的下一步 (content/evidence-notes.js) written while there is no notes folder: JSON keyed by project
// ("library/collections/KEY"), each a list of { id, text, time, name }. With a folder they are files in ZotMax/Records
pref("extensions.zotero-bridge.evidenceNotes.steps", "{}");
// 指導教授會議 (content/advisor.js): candidates in the 進度報告 dialog, 「不清楚」 merged from this many papers,
// the decision log, the defense question bank, 首頁's 今天先做這件, and the ⚠️ sentences flagged 想問老師 (≤ 100)
pref("extensions.zotero-bridge.advisor.candidates", true);
pref("extensions.zotero-bridge.advisor.unclearMin", "2");
pref("extensions.zotero-bridge.advisor.decisionLog", true);
pref("extensions.zotero-bridge.advisor.defenseBank", true);
pref("extensions.zotero-bridge.advisor.todayPick", true);
pref("extensions.zotero-bridge.advisor.quoteFlags", "[]");
// 草稿綜整健檢 (content/draft-check.js): flag this many consecutive single-citation paragraphs (2–10)
pref("extensions.zotero-bridge.draftCheck.runLength", "3");
// 缺口論證卡 (content/gap-cards.js): count PubMed hits for intervention AND outcome when a card is made
pref("extensions.zotero-bridge.gapCards.pubmedCount", true);
// 研究主題精靈 (content/topic-wizard.js): the default of step 5's 「勾選匯入後，排進 AI 筆記」 (the bot's aiNotes,
// topic-bot.js importChecked hands the imported items to the normal sync with ai "missing")
pref("extensions.zotero-bridge.topicWizard.aiNotes", true);
// 撤稿提醒 (content/retraction.js): rewrite the existing notes of items whose retraction state changed; the refs already written
pref("extensions.zotero-bridge.retraction.refreshNotes", true);
pref("extensions.zotero-bridge.retraction.seen", "[]");
// Settings pane (content/preferences.js): the tab chosen last, and a section (data-zb-section ID, e.g.
// "notion") to open the next time the pane is on screen; the pane clears it once it has opened it
pref("extensions.zotero-bridge.prefs.lastTab", "features");
pref("extensions.zotero-bridge.prefs.pendingSection", "");
// 文獻自動分類 (content/classify.js): where the sub-collections go (a collection path like 碩論/文獻回顧;
// empty = the library's top level) and the parent's name; the four dimensions; topics (one per line,
// `名稱: 說明`) and rules (one per line, `子分類名稱 = 條件`); the last applied run, for 復原上次分類
pref("extensions.zotero-bridge.classify.parentPath", "");
pref("extensions.zotero-bridge.classify.parentName", "自動分類");
pref("extensions.zotero-bridge.classify.design", true);
pref("extensions.zotero-bridge.classify.topics", true);
pref("extensions.zotero-bridge.classify.rules", true);
pref("extensions.zotero-bridge.classify.pico", true);
pref("extensions.zotero-bridge.classify.topicList", "");
pref("extensions.zotero-bridge.classify.ruleList", "");
pref("extensions.zotero-bridge.classify.lastRun", "");
// The ZotMax panel in the item pane (content/sidepanel.js): which parts are open, JSON { keyPoints: true, … }
// (empty = 重點 and 動作 open, the others closed)
pref("extensions.zotero-bridge.pane.open", "{}");
// 讀懂統計 (content/stats-explainer.js): when to ask before the AI call — "above" (only when the estimate
// is over statsExplainer.confirmAbove US$; otherwise the estimate shows in the panel), "always" or "never"
pref("extensions.zotero-bridge.statsExplainer.confirm", "above");
pref("extensions.zotero-bridge.statsExplainer.confirmAbove", "0.05");
// 開始使用 ZotMax (content/setup.js). done: true once the window was closed, or set silently for a profile that was
// already set up; while false and nothing is set up, the window opens by itself once. firstNote: "waiting" from that
// opening until a sync has written the first note, then "5" … "1": so many more readers open with ZotMax in view; else "".
// lookup (content/first-paper.js): the paper 「再查一次」 is at work on, for a start after a crash
pref("extensions.zotero-bridge.setup.done", false);
pref("extensions.zotero-bridge.setup.firstNote", "");
pref("extensions.zotero-bridge.setup.lookup", "");
// openrouterSignIn (hidden): true = sign in to OpenRouter in the browser instead of pasting a key, as with SIGN_IN_READY
// true in setup.js. For trying it with a real account (docs/developer.md)
pref("extensions.zotero-bridge.setup.openrouterSignIn", false);
// Notion pages on their way from an item to the one that replaced it (content/main.js handOver()): JSON { new key: old key }
pref("extensions.zotero-bridge.notion.handOver", "");
// ZotMax's language (content/languages.js): "zh-TW", "en-US", or "" (not chosen: English on a new profile whose
// Zotero isn't Chinese, else zh-TW). switched: used in the other language before, so its words are read in both.
// notice: "done" once English was offered to a profile that uses the Chinese ZotMax in another Zotero
pref("extensions.zotero-bridge.language", "");
pref("extensions.zotero-bridge.language.switched", false);
pref("extensions.zotero-bridge.language.notice", "");
// 中文文獻補強 (content/zh-meta.js): what the last 套用勾選的修正 changed (JSON: per item the fields,
// authors and item type before and after), for 復原上一次中文文獻修正
pref("extensions.zotero-bridge.zhMeta.lastRun", "");
// PICO 問題卡 and PICO 表 (content/pico.js): the cards, one per research project (a collection, or the library), as
// JSON keyed by "library/collections/KEY"; where the PICO 表 goes when there is no Obsidian vault (empty = Downloads)
pref("extensions.zotero-bridge.pico.cards", "{}");
pref("extensions.zotero-bridge.pico.folder", "");
// The card window's 指引 layer: the user's own guideline pages, one 「名稱|URL」 per line (http(s) only, {q} = the search words)
pref("extensions.zotero-bridge.pico.guidelineLinks", "");
// PICO 檢索詞表 in the PICO 問題卡 (content/vocab.js)
pref("extensions.zotero-bridge.pico.vocab", true);
// GRADE 證據確定性 (content/grade.js): the ratings, one per research project, keyed like the PICO cards; the files go
// where the PICO 表 goes (the vault's Reviews folder, else pico.folder, else Downloads)
pref("extensions.zotero-bridge.grade.tables", "{}");
