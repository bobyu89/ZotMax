# Getting started: your first note, settings and where everything is

[User guide](README.md) › Getting started

**In short**: follow the [three steps on the website](https://bobyu89.github.io/ZotMax/?lang=en#install), choose a paper, and you have your first note. No account, no AI, no cost. At first, notes go to “ZotMax notes” in your Documents folder. **Add Obsidian, Notion or AI later, only if you want them.**

On this page: [Install](#install) · [Your first note](#your-first-note) · [Language](#language) · [Where notes go](#where-notes-go) · [Connect AI](#connect-ai) · [AI websites](#ai-websites-no-api-key) · [Standard settings and feature switches](#standard-settings-and-feature-switches) · [Where the features are](#where-the-features-are) · [Side panel](#side-panel) · [Quick Commands](#quick-commands)

## Install

The steps, and help if you get stuck, are on the [website](https://bobyu89.github.io/ZotMax/?lang=en#install). The [75-second video](https://bobyu89.github.io/ZotMax/?lang=en#video) goes from the installation to the first note. For a picture of every step, or a slower video to follow, see [Step by step](https://bobyu89.github.io/ZotMax/start.html?lang=en#install). You need Zotero 10 or 11. To see your version, choose Help → About Zotero (Mac: Zotero → About Zotero, at the top left). If it is older, download the new one and install it over the old one; your papers stay. Zotero then updates ZotMax by itself.

Installing with a class? See the [page for teachers](https://bobyu89.github.io/ZotMax/teach.html?lang=en).

## Your first note

After the installation, the window “Get started with ZotMax” opens once by itself.

1. Press **Choose a PDF…**. No PDF at hand? Press **Use the practice paper** (one page, invented). If you already have papers in Zotero, the window suggests one; press **Make the note**. To use another one, select it in Zotero's list and go back to the window. You can also drag a PDF onto the window.
2. ZotMax adds the PDF to Zotero, looks up the reference (up to 30 seconds) and writes the note. If the reference can't be found, you still get a note, with the file name as its title for now.
3. A green check means it is ready. Press **Open the PDF**, highlight a sentence, and press **Sync** in the ZotMax panel on the right. Your sentence is now under “My highlights” and in the note.

**Every paper works this way: highlight, then press Sync.** Drag the PDF into Zotero and double-click it: ZotMax is on the right. If the PDF has no reference yet, there is one button, **Make the note**. For many papers at once, select them in the item list, click the **ZotMax** button in the toolbar above it, and under “5 Reading and appraisal” choose **Sync (generate AI note if missing)**.

- **To open the window again**: choose **Get started with ZotMax…** in the menu of the ZotMax button, press the button of the same name at the top of Settings → ZotMax → Features, or use Quick Commands (`Ctrl+Shift+P`, macOS `⇧⌘P`). It then shows your setup: where notes go, and whether AI is connected. You can change both there.
- **You can close it at any time.** A paper that has been started is finished.
- **The practice paper** has the tag “ZotMax practice” in Zotero. Delete it when you don't need it any more.
- **To see how far your study has come**: select the collection of your study on the left, click the ZotMax button and choose **Project page…**. See [Project page](project-page.md).

## Language

ZotMax has a complete English edition and a complete Chinese edition. One setting covers everything: windows, settings, the panel on the right, notes, folder names, tags, the prompts sent to the AI and the AI's answers.

- **How it is chosen**: when you first install ZotMax, it looks at the language of Zotero. If Zotero is in Chinese, ZotMax is in Chinese; with any other language, it is in English.
- **How to change it**: Settings → ZotMax → Features → **Language:** at the top, or **中文 | English** at the top right of the window “Get started with ZotMax”. Once ZotMax is set up, it first tells you what will change; confirm with **Switch to English** (or **改用中文** for Chinese). ZotMax restarts for a moment; you don't need to restart Zotero.
- **What follows Zotero's language**: the menus (right-click, toolbar and Tools). If you use ZotMax in English but Zotero is in Chinese, the menus stay in Chinese. Set Zotero itself to English to change them. This guide assumes that both are in English.
- **What happens to notes you already have**: nothing is deleted.
  - A literature note changes to the new language the next time you sync it. It stays the same file, and “My notes” and everything else you wrote yourself stay as they are.
  - The text of an old AI note changes only when you generate it again.
  - Reading status and screening tags are understood in both languages.
  - Pages that ZotMax creates, such as the home page, topic pages, the decision log and the defense prep, have different file names in the two languages. ZotMax starts new ones and leaves the old ones where they are.
  - So choose one language before you start writing your thesis. For a clean start after a change, choose a new, empty notes folder.
- **What is still in Chinese**: the names of Taiwan's databases, shown next to the English name, such as Airiti (華藝); the results of Chinese APA and of the Chinese record check, which only matter if you use papers in Chinese; and the questions in the feedback form on GitHub, which you can answer in English.

## Where notes go

**One rule**: AI notes are always saved in Zotero, as a child note under the item. Everything saved as a Markdown file (literature notes, topic pages, PRISMA, progress reports…) goes into your **notes folder**. The notes folder can be an Obsidian vault or a plain folder on your computer.

| Your setting | AI notes | Literature notes, topic pages, reports, PRISMA… | How to open them |
|---|---|---|---|
| Obsidian vault | Zotero child note + the literature note in the vault | The vault | In Obsidian |
| **Plain folder** (no Obsidian) | Zotero child note + the Markdown note in the folder | This folder, with the same structure as a vault (`10 Literature`, `30 Appraisal and Synthesis`…) | With any text or Markdown app |
| Notion only | Zotero child note + the Notion page | PRISMA, the comparison table and the literature review draft can go to Notion; for other files, ZotMax asks for a folder the first time | In Notion |
| No files | **Zotero child note** (made only by a manual sync; see “Key points” in the ZotMax panel) | ZotMax asks once, the first time you need it | — |

- **At first**, your notes go to “ZotMax notes” in your Documents folder. The folder is created when you make your first note. If ZotMax finds exactly one Obsidian vault on your computer, it uses the “Zotero” folder in that vault. The window says which one it is, and you can change it before you start.
- **To change it**: in the window “Get started with ZotMax”, choose **Change**, then **Change folder…**. Existing notes stay in the old folder. The next sync writes new copies in the new one; text you typed into a note does not move with it.
- **If the folder is gone** (moved, renamed, or on a USB drive or cloud drive that isn't connected), a sync first asks whether to “Choose the folder again” or “Don't sync now”. See [Questions and troubleshooting](faq.md#questions-and-troubleshooting).
- **More settings**: Settings → ZotMax → Sync → “Notes folder (Obsidian or a plain folder)”. Choose “Obsidian vault” or “Plain folder (no Obsidian)”, then set the folder location.
- **Two computers**: you can sync the notes folder through your own private GitHub repository. See [Sync your notes with GitHub](sync-github.md).
- **If you haven't set a folder, ZotMax asks once.** The first time a feature needs to write a file (for example PRISMA, a progress report or the search log note), it says: “…: this is saved as Markdown in a folder on your computer, and you haven't chosen a place for your notes yet. Use the plain folder “…/ZotMax notes”?” You can press “Use This Folder”, “Choose Another Folder…” or “Cancel”. If the other folder you choose is already an Obsidian vault (it has a `.obsidian` folder), ZotMax sets it as “Obsidian vault”, not as a plain folder.
- **Syncing with Zotero only** (if you used an earlier version and never chose a place): a manual sync still makes AI notes and saves them under the items. At the end it reminds you: “You haven't chosen a place for your notes yet, so the AI note is saved under the item in Zotero (ZotMax panel on the right → “Key points”). To save Markdown files too: Settings → ZotMax → Sync.” The automatic sync doesn't do this.
- **These need no notes folder**: the project page, the PICO question card, the search log (kept in the Zotero folder), screening tags, the appraisal form (a child note), reading status (a tag), GRADE, the comparison table (without a folder it becomes a standalone note in Zotero), and “My next step” on the project page (without a folder it is kept in the Zotero settings).
- **These work only in Obsidian**: callout cards, `[[links]]`, Mermaid diagrams and Bases are shown as cards and diagrams only in Obsidian. In a plain folder they are ordinary text, with the same content. The `.base` tables, the `.canvas` files (evidence map, planet canvas) and the CSS snippet for the board are not written in plain-folder mode. Claims and ideas are written in the optional [Obsidian plugin](evidence-notes.md#install-the-obsidian-plugin).
- Where this guide says “vault”, a plain folder works the same way, except for the Obsidian-only things above.

### Use Obsidian

You don't need it at the start. When you want it:

1. Install [Obsidian](https://obsidian.md), open it and choose **Open folder as vault**.
2. Pick “ZotMax notes” in your Documents folder. **You don't need to move anything.**
3. At the next sync, ZotMax asks once: “Open notes in Obsidian from now on?” Choose “Yes”.
4. Close Obsidian and open it again, once. The colours and cards of the board appear after that.

Pictures of every step: [Read your notes in Obsidian](https://bobyu89.github.io/ZotMax/lessons.html?lang=en#obsidian).

If you already have a vault: in the window “Get started with ZotMax”, choose **Change**, then **Change folder…**, and pick the vault. ZotMax sees that it is a vault.

**Details**

- **The ZotMax plugin for Obsidian** (optional): save evidence notes and write claims in Obsidian. In Settings → ZotMax → Sync → Notes folder, below “Install the Board Style in Obsidian”, click **Install the Obsidian plugin**. After an update of ZotMax, the same button says “Update the Obsidian plugin”. If this folder has never been opened in Obsidian, there is only a line of text: open it there once, then come back. ZotMax works without it. For the steps, see [Install the Obsidian plugin](evidence-notes.md#install-the-obsidian-plugin).
- **Default subfolder**: for example `Zotero`.
- **File names**: we recommend “Citation key” (without a key, ZotMax uses “Author Year - Title”). Zotero has a built-in Citation Key field; if you have Better BibTeX, ZotMax reads its keys too.
- **Create “Zotero library.base”** (on by default, saved in `90 System/`; needs Obsidian 1.14 or later): a table of all your papers. It is created once and never overwritten, so you can change it. To get new columns from a later version, delete the file and sync again. It has two views:
  - “All papers”: title, authors, year, journal, study design, sample size, evidence level, reading status and collections.
  - “Reading progress”: a board by `status` (To read, Reading, Read, Cited). Drag a card to change its `status`; Zotero and Notion follow at the next sync.
- **Frontmatter that ZotMax manages**: `study_design`, `sample_size`, `evidence_level`, `jbi_level`, `appraisal_tool`, `appraisal_overall`, `appraisal_verified`, `setting`, `population`, `intervention`, `comparison`, `outcomes`, `measures`, `country`, `effect_direction`, `full_text`, `fulltext`, and, only when Zotero marks a paper as retracted, `retraction` and `retraction_date` (see [Retraction alerts](4-screen.md#retraction-alerts)). These are overwritten when there is new data, so don't keep your own data under these names. Other properties that you add yourself, such as `aliases`, are kept.
- **Also sync Zotero child notes** (on by default).
- **Graph view**: the `[[key concepts]]` in AI notes link papers that talk about the same thing. With concept notes, every concept is a real node.

### Notion

In the window “Get started with ZotMax”, choose **Change**, then **Connect Notion…**, and follow three steps:

1. **Create an integration in Notion.** The link opens <https://www.notion.so/profile/integrations>. Press **New integration**, name it (for example `ZotMax`), choose the type **Internal** and save. Under **Internal Integration Secret**, press Show and copy the token (it starts with `ntn_`). An integration is a pass: it can only write to pages that you share with it. Treat the token like a password.
2. **Paste its token here.** ZotMax reads the pages it can see.
3. **Share one page with it.** Open a page in Notion, for example “Thesis literature”, press `⋯` at the top right → **Connections**, and pick your integration. Back in the window, press **Read pages**.

Choose the page and press **Create the literature database here**. ZotMax creates a database called “ZotMax Literature” in that page, with all the columns below.

**You already have a database?** Share it with your integration (`•••` at the top right of the database → **Connections**). Then press “I already have a database” and paste its link.

**In the settings instead of the window**: go to Settings → ZotMax → Sync → Notion and paste the token. Press **Create a new database…** next to the default database link, or paste a link and press **Test the Connection and Add Missing Columns**. If a database is later deleted, moved to the trash or no longer shared, the sync says that it can't find it. The same button can create a new one; ZotMax never does that by itself.

**Common errors**: 401 or “unauthorized” means the token is wrong or has an extra space, so copy it again. 404 or “object_not_found” means the database isn't shared with the integration, or the link isn't a database link.

**The columns**

| Group | Columns |
|---|---|
| Bibliographic data | Title (the database's own title column), `Authors`, `Year`, `Publication date`, `Journal`, `Volume`, `Issue`, `Pages`, `Publisher`, `Item type`, `DOI`, `URL`, `Abstract` |
| For organising | `Reading status` (one of To read, Reading, Read, Cited, Deleted), `Tags`, `Collections`, `Library`, `Citation Key`, `APA 7`, `One-sentence summary`, `Full Text` (whether the full text could be read) |
| Study data (AI) | `Study design` (RCT, quasi-experimental, cohort, case-control, cross-sectional, qualitative, mixed methods, systematic review, meta-analysis, scoping review, guideline, other), `Sample size`, `Evidence level` (Oxford CEBM 2011, 1–5), `JBI level of evidence`, `Appraisal tool`, `Appraisal result` (Include, Exclude, Seek further info), `Appraisal verified`, `P Population`, `I Intervention`, `C Comparison`, `O Outcomes`, `Setting`, `Measures` (several values), `Country` |
| Links and sync | `Zotero`, `Obsidian`, `Zotero Key`, `Date Added`, `Last Synced` |

- **You can rename columns, but don't delete them or change their type.** ZotMax remembers the ID of each column, so it finds a renamed one. You can add your own columns, such as “Rating”; ZotMax leaves them alone.
- **Databases with other column names keep working**, for example one made while ZotMax was in Chinese. To get the names above, press **Rename Notion columns…**. It lists every change first, and renames only after you confirm. The data stays the same. A column is skipped if its new name is already taken. If your Notion formulas, filters or other integrations use the old names, change them there yourself.
- If an AI note has no structured data, the study columns keep their values; they are never emptied.
- To save comparison tables, PRISMA and progress reports as Notion pages, also fill in the Notion parent page for literature comparisons. Share that page with the integration too.

### Routing rules

Routing rules send different libraries or collections to different Notion databases and note subfolders. If you have only one of each, you don't need any.

Rules are checked from top to bottom, and **the first one that matches is used**. An empty field uses the default. A collection path includes its sub-collections: `Thesis` also matches `Thesis/Literature review`.

| Name | Library | Collection path | Notion database link | Obsidian subfolder |
|---|---|---|---|---|
| Thesis | My Library | `Thesis` | link to the thesis database | `Zotero/Thesis` |
| Lab | Group: XX Lab | (blank) | link to the lab database | `Zotero/Lab` |
| Other | All libraries | (blank) | (blank = default) | `Zotero/Inbox` |

## Connect AI

ZotMax works without AI. When you connect it, AI reads the paper first and writes a **draft** of the design, PICO and results. You check the draft against the paper.

Where to connect it: **Connect AI…** in the window “Get started with ZotMax”, the button of the same name in the panel on the right, or Settings → ZotMax → AI. If you use a command that needs AI and none is connected, the same screen opens.

<!-- Only the next paragraph changes with the program. When SIGN_IN_READY in content/setup.js becomes true, replace it with:
**The free way: OpenRouter.** Press **Connect OpenRouter (free)**. Your browser opens. Sign in, press **Authorize**, and you come back to ZotMax. There is no key to copy and no credit card, and you get about 50 requests a day. If your browser doesn't come back, open “Didn't work?” and follow it.
-->
**The free way: OpenRouter.** Press **Connect OpenRouter (free)**. Your browser opens the keys page of OpenRouter. Sign in (a Google account works), create a key and copy it. Go back to ZotMax, paste it and press **Connect**. No credit card; about 50 requests a day. **[How to get a key, with a picture for every step and a video](https://bobyu89.github.io/ZotMax/start.html?lang=en#key)**.

**No new account: the AI website you already use.** Press **Use the ChatGPT, Claude or Gemini website**, copy the prompt over, then paste the answer back. This works for AI literature notes only. See [AI websites](#ai-websites-no-api-key).

**You have a key already?** Paste it into the same box. Keys from OpenRouter, Claude and OpenAI work, and ZotMax sees which one it is. A subscription such as ChatGPT Plus or Claude Pro is not an API key; use the website instead.

> The paper is sent to the AI company, and free models may keep it or train on it. No patient data, and no manuscript you can't share.

A draft is not the answer. Pick one sentence each time and check it in the paper.

## AI services

The provider, the model and the key are in Settings → ZotMax → AI → “AI service”.

| Provider | Where to get the key | Notes |
|---|---|---|
| Anthropic (Claude) | <https://console.anthropic.com> | You can set the thinking depth (effort: low to max). The Batch API and image annotations work only with Claude |
| OpenAI (GPT / Codex) | <https://platform.openai.com> | You can enter the API base URL of a compatible service |
| OpenRouter | <https://openrouter.ai> (sign up with a Google account → Keys) | One key for hundreds of models, such as Claude, GPT, Gemini and DeepSeek. The default, `openrouter/free`, picks a free model for you: no cost and no credit card, but the quality varies; see [the limits](#openrouters-free-models). Press “Load the Model List” to choose a paid model, paid from your OpenRouter credits; the usage table shows the amounts that OpenRouter reports. Only text is sent, not the files of scanned PDFs |
| AI website (copy and paste, no API key) | Not needed | Calls no API: you make AI literature notes by copy and paste, see [AI websites](#ai-websites-no-api-key). The other AI features (comparison table, literature review draft, appraisal coach, statistics explainer, AI topic classification) still need an API key |

**How to get a key**

- **Claude**: sign in at <https://console.anthropic.com>, buy credit under **Billing**, then go to **API Keys** → **Create Key**. The key starts with `sk-ant-`.
- **OpenAI**: sign in at <https://platform.openai.com/api-keys>, buy credit under **Billing**, then press **Create new secret key**. The key starts with `sk-`.
- **OpenRouter**: sign in at <https://openrouter.ai/keys> with a Google account or an email address, then press **Create API Key**. The key starts with `sk-or-`. You don't need to buy credit for the free models.

The key is shown only once, so copy it straight away and keep it somewhere safe, like a password. Claude and OpenAI keys are billed by use, separately from any ChatGPT or Claude subscription. “AI usage this month” on the AI tab shows an estimate of what you spent; the bill of the provider is what counts.

**Good to know**

- You can change the default model in the settings.
- **Most characters of full text to send**: 150,000 by default. Longer texts are cut off; the frontmatter then says `fulltext_truncated: true`, and the AI is told that the rest is missing. With 0, only the abstract and your annotations are sent, which is cheapest.
- **Automatic retries**: when the API is busy or the network fails (HTTP 408, 409, 429, 500, 502, 503, 504, and Claude's 529), ZotMax tries again up to 4 times. It waits longer each time and respects `retry-after`. It doesn't retry when the key is wrong (401), the request is wrong (400) or the model refuses.
- **5 minutes at most**: if a request has no answer after 5 minutes, ZotMax stops waiting and doesn't try again.
- **When the AI can't be used**: the network is down, the key doesn't work, the credit or quota is used up, or two requests in one sync took too long. ZotMax then doesn't call the AI for the rest of the papers. Your highlights and notes are still saved, and the reason is given once. Fix the problem and sync again to add the drafts.
- **A school or hospital network** may block the AI. ZotMax then says that a web page came back instead. Try another network, such as a phone hotspot. The key can stay.
- **Note template**: under “AI literature notes”, you can change the note template (system prompt) to fit your course or your advisor's requirements. Press “Load the Built-in Template to Edit” to start from the built-in one. Whatever you change, ZotMax still asks the AI to add the structured data.

### OpenRouter's free models

The free models need no credit card. According to [OpenRouter](https://openrouter.ai/docs/api-reference/limits), you get 50 requests a day and 20 a minute if you never bought credits, and 1,000 a day once you have bought US$10 in total. (Buying credits has a fee. The numbers may change; OpenRouter's own site has the current ones.) One AI note for one paper counts as one request. Days are counted in UTC, so in Taiwan the count starts again at 8 a.m.

- **When the day's limit is used up** (HTTP 429 `free-models-per-day`): ZotMax doesn't retry. It says “Today's free OpenRouter quota is used up” and when it resets. The other papers in the run are still synced, just without new AI notes. Sync again after the reset to add them. If you can't wait, use an [AI website](#ai-websites-no-api-key).
- **When too many people use the free models** (other 429 errors): ZotMax retries as usual, and in the end asks you to try again in a few minutes or to choose another model.
- **When a paid model has no credit left** (402): buy credit at OpenRouter, or change the model back to `openrouter/free`.
- Providers of free models may keep what you send. Don't use them for anything with patient data.

## AI websites (no API key)

This is for you if you don't want an API key or a credit card, or if you already have ChatGPT, Claude or Gemini (free or paid) or an AI account from your university. You make AI literature notes by copy and paste. ZotMax calls no API, and there are no API costs.

<p align="center"><img src="../../images/en/manual-ai.png" width="560" alt="The window “AI note by copy and paste (no API key)”: 1. copy the prompt with the full text, or only the instructions; 2. open ChatGPT, Claude or Gemini; 3. paste the answer back. ZotMax checks it below the box. The last button is “Save AI Note and Sync”"></p>

1. Right-click a paper → ZotMax ▸ **AI note by copy and paste (no API key)…**. You can also use Quick Commands, or “Generate AI note” in the ZotMax panel. If you select several papers, they come one by one, and you can press “Skip This Paper”.
2. Press **Copy the Prompt (with Full Text)**. It is exactly what ZotMax would send to an API: the note template, the rules for the structured data (JSON), the bibliographic data, the abstract, your highlights and Zotero notes, and the cleaned-up full text (without the reference list and similar sections). If it is very long, the window says so. In that case, or if the PDF is a scan, press **Copy Only the Instructions (I'll Upload the PDF)** instead and attach the PDF on the AI website.
3. Press **Open ChatGPT**, **Open Claude** or **Open Gemini**, or open your university's AI. Paste and send. Wait until the answer is finished, then use the “Copy” button below it (if you select the text by hand, the formatting is often lost).
4. Paste the answer into the window. ZotMax checks at once whether it has sections, whether the JSON data block at the end is there, and whether the answer was cut off. If the JSON is missing, ask the AI to “add the final ```json block” and paste again. “Which AI did you use?” is optional and is recorded in the note.
5. Press **Save AI Note and Sync**. From here on, it is the same as with an API: the note becomes an AI child note in Zotero, the study data is taken out, the quotable sentences and the summary are compared with your paper and highlights (✅/⚠️), and everything is synced to Obsidian or Notion. The board, the dashboard, topic pages and the GRADE hints can all use it.

- **Make it the default**: Settings → ZotMax → AI → Provider: “AI website (copy and paste, no API key)”. Syncing then never calls an AI and never stops because a key is missing, and “Generate AI note” in the panel opens this window. You can use this command even if you have an API key, for example to use a stronger model on a website.
- **The full text is sent to the website you choose.** If it contains patient data or unpublished data, first check that you are allowed to share it (the rules of your hospital or university), and remove identifying details where needed. On free plans, what you send may be used to train models.
- The other AI features (comparison table, literature review draft, appraisal coach, statistics explainer, AI topic classification) still need an API key. If you have none, you can use OpenRouter's free models.

## Standard settings and feature switches

Everyone who installs ZotMax now gets the same **standard settings**: 31 of the 39 features are on. They cover what you usually need at each stage of a thesis, and there is nothing to choose.

Eight are off until you turn them on: PubMed watch, Auto-classification, AI topic classification, AI key sentences, Understand the statistics, Literature review draft, Planet map and Weekly quests.

**Where to change them**: Settings → ZotMax → **Features**. The switches follow the six stages of a study, then “Interface”. Some features are options of another one and are indented below it. A switch works at once, without a restart. Turning a feature off deletes nothing; it disappears from the menus and the panel, and neither goes online nor calls an AI.

**To start over**: press **Back to the standard settings…**. It first tells you what it will turn on and off, and changes nothing until you agree. You can still press “Undo” afterwards.

**If you used ZotMax before 1.5.0**: your switches and your menu stay as they are, and so does “Clinical EBP report” or “Complete” if you chose it. To match a new installation, press “Back to the standard settings…”.

**Where the settings are**: the settings have six tabs, and ZotMax opens the one you used last.

| Tab | Settings |
|---|---|
| **Features** | Language, switches |
| **Sync** | Notes folder (Obsidian or a plain folder), Notion, routing rules, automatic sync, reading status, Chinese APA, bibliography file |
| **Organise** | Full-text notes, highlight colours, synonym list and concept notes, auto-classification |
| **Find literature** | Research topic wizard, quick medical literature search, NCBI, PubMed watch, citation searching, topic search bot, search log, search validation |
| **Screening and appraisal** | Screening, retraction alerts, PICO |
| **AI** | AI service, AI usage this month, advisor meetings, draft synthesis check, gap argument cards |

Not sure which tab? Type a word under “Find a setting” at the top, in English or Chinese (for example `Notion`, `API key`, `classify`). Matching sections from all tabs are listed together; press Esc to go back to the tabs. Features that are off are listed too, and a click takes you to their switch. The search box of Zotero's own settings window also finds these settings.

✅ is on in the standard settings. The table follows the order of the settings page. “↳” marks an option of the feature above it.

| Switch | What it does | Mark | Standard |
|---|---|---|:-:|
| **1 Research question** | | | |
| Research topic wizard ¹ | From one sentence about your topic to a daily PubMed bot: any AI suggests keywords (no API key needed) and you tick them; MeSH terms are checked with NLM, hits are counted, and the bot for this collection is set up. AI only gives keywords; papers always come from PubMed | Online | ✅ |
| PICO question card and PICO table | A PICO question card and a table of search terms for each study; turns selected papers into a PICO table that you can paste into Word. No AI | | ✅ |
| **2 Searching** | | | |
| Medical database search links | Takes the title, MeSH and PICO to PubMed, CINAHL, Cochrane, Airiti (Chinese-language) and other databases | Online | ✅ |
| ↳ Search log and PRISMA-S | For each study, records which database you searched, when, with which search string and how many records it found (0 too). The PRISMA note shows the log next to the counts of the source tags, and you can export a PRISMA-S draft. You fill in the numbers. No network, no AI | | ✅ |
| ↳ Search validation | Checks a PubMed search string with benchmark papers that you know it should find: how many it finds, which it misses and their MeSH. Papers without a PMID are listed as “Can't be checked automatically”. Gives numbers and questions only and never changes your search string. No AI | Online | ✅ |
| Citation searching | Uses OpenAlex to find the references of your included studies and the papers that cite them, as a list of candidates | Online | ✅ |
| **3 Daily new papers** | | | |
| Topic search bot | Keeps a search string and core papers for a topic, regularly checks PubMed and new studies that cite the core papers, ranks them by your PICO and says why. Only what you tick is imported. No AI | Online | ✅ |
| ↳ PubMed watch | Regularly runs your saved search strings in PubMed and imports new papers into Zotero automatically. For a new topic, we recommend the topic search bot | Online | — |
| Chinese record check | Checks the data of imported Chinese papers (split names, years in Taiwan's calendar, volume, issue and pages, DOI, language). Fixes only what you tick, and can be undone. No network, no AI | | ✅ |
| Auto-classification | Suggests Zotero sub-collections by study design, PICO and your own rules. Papers are added only after you tick them, and a whole run can be undone | Optional | — |
| ↳ AI topic classification ¹ | During auto-classification, an AI decides which of your topics a paper belongs to. Shows the number of papers and the estimated cost first | Optional, AI · paid | — |
| **4 Screening** | | | |
| Screening and PRISMA | Saves your screening decisions as Zotero tags and creates the PRISMA 2020 flow diagram and evidence table | | ✅ |
| Retraction alerts | Papers that Zotero marks as retracted (Retraction Watch data) get a red notice at the top of their note and ⛔ in the PICO table, GRADE and the appraisal summary; PRISMA and the dashboard list them too. ZotMax only asks how you will handle them. It deletes no items and changes no screening tags. No flag doesn't mean no problem | | ✅ |
| **5 Reading and appraisal** | | | |
| Sync to Obsidian / Notion | Puts bibliographic data, highlights, your notes and appraisals into your own notes (an Obsidian vault, a plain folder or Notion; without any of them, AI notes stay in Zotero). This is the core of ZotMax | Online | ✅ |
| ↳ Reading status | To read, Reading, Read, Cited: the same in Zotero, Notion and Obsidian | | ✅ |
| ↳ Image annotations | Puts screenshots of the figures and tables you marked in the PDF into the note | | ✅ |
| ↳ Full-text notes ¹ | Turns the full text of the PDF into Markdown, with your highlights coloured in place. The AI gets this text too, which saves tokens | | ✅ |
| AI literature notes ¹ | While syncing, an AI drafts a study note (design, sample, PICO, a first appraisal); quotes are checked against the paper | AI · paid | ✅ |
| ↳ Batch API ¹ | When you make many AI notes at once (10 or more by default), offers Claude's Batch API: about half price, up to 24 hours | AI · paid | ✅ |
| ↳ AI key sentences ¹ | While making the AI note, the AI also picks a few key sentences; they are checked and marked separately. No extra AI call | Optional, AI · paid | — |
| Appraisal form | Appraise item by item with CASP or JBI; saved in Zotero and synced to your notes ² | | ✅ |
| Appraisal coach ¹ | After you have filled in the appraisal form yourself, an AI answers it from the paper alone and lists the items where it differs from you. You decide whether to change anything | AI · paid | ✅ |
| Evidence notes and next step | Save a highlight as an evidence note from the ZotMax panel: one sentence in your own words, with a link back to the PDF. Write your own next step on the project page. No network, no AI. If you upgraded from an older version, turn it on yourself (see [Evidence notes and claims](evidence-notes.md)) | | ✅ |
| GRADE certainty of evidence | Rate the certainty of evidence for each outcome; makes a Summary of Findings table and an evidence profile. No network, no AI | | ✅ |
| Understand the statistics ¹ | Select a passage in the PDF, and an AI explains its statistics in plain words, with what to watch out for. Every number is checked against the paper | Optional, AI · paid | — |
| **6 Writing** | | | |
| Draft synthesis check | Checks your draft or pasted text: several paragraphs in a row that each cite only one paper, several citations without a comparison, wording stronger than the evidence, citations not on the included list. Asks one question per finding and never changes your draft. No AI | | ✅ |
| Progress report ³ | What you read, how far screening is and what comes next, for your advisor. The report itself uses no AI | Online | ✅ |
| ↳ Advisor meetings | The progress report window lists candidate questions for “Ask my advisor” (unticked); a decision log that is only ever added to; a bank of defense questions based on the state of your project, with sources, which you answer yourself; “Do this today” on the home page (needs weekly quests). Fixed rules only, no AI | | ✅ |
| Comparison table | An AI makes a comparison table, themes and research gaps. Runs only when you ask, and confirms the cost first | AI · paid | ✅ |
| Gap argument cards ¹ | Makes a card for each gap on a topic page that you can argue for: nearby studies and the number of PubMed hits. You first make sure it wasn't just missed by your search, then write why it matters. No AI | Online | ✅ |
| Literature review draft | An AI drafts the literature review chapter from the papers you select | Optional, AI · paid | — |
| Bibliography file | Exports `references.json` (and BibTeX if you like), so you can cite with Pandoc while writing | | ✅ |
| Chinese APA | Papers in Chinese are cited in Chinese APA 7. Zotero items are not changed | | ✅ |
| Topic pages and dashboard | Writes into your notes folder: a home page, a topic page for each collection (the six stages of the project page at the top, and a “Literature review outline by island” if there are sub-collections) and the research dashboard (reading progress, papers to read, missing data). Only reads your notes, no network | | ✅ |
| ↳ Planet map ¹ | Draws collections with sub-collections as planets and islands: island cards on the topic page, “My planets” on the home page, a map for the browser and a planet canvas. When it is off, the “Literature review outline by island” is still written | Optional | — |
| ↳ Weekly quests ¹ | Every Monday, a few tasks for the island that needs the most work, ticked off when the dashboard is updated. “Do this today” on the home page is picked from them | Optional | — |
| ↳ Concept notes | Turns the `[[concepts]]` in your notes into cards and an index. No AI. You can always edit the synonym list in Settings → Organise, whether this is on or off | | ✅ |
| **Interface** | | | |
| Project page | One page for each study (a Zotero collection): where you are in the six stages, the next step in each, and links to what you have made. No network, no AI; works without Obsidian (see [Project page](project-page.md)) | | ✅ |
| Toolbar button | The ZotMax button above the item list, with commands in the order of the six stages | | ✅ |

- The marks are the same as in the settings. “AI · paid” calls an AI (paid with your API key; OpenRouter's free models cost nothing) and therefore also goes online. “Online” connects to an outside service. “Optional” is off in the standard settings. You can also make AI literature notes on an AI website by copy and paste, without an API.
- ¹ Needs another switch. If that one is off, this one is grey and says why:
  - Full-text notes and AI literature notes need “Sync to Obsidian / Notion”.
  - Batch API, AI key sentences and Understand the statistics need “AI literature notes”.
  - AI topic classification needs “Auto-classification” and “AI literature notes”.
  - Appraisal coach needs “Appraisal form” and “AI literature notes”.
  - Gap argument cards and Planet map need “Topic pages and dashboard”.
  - Weekly quests need “Planet map”.
  - Research topic wizard needs “PICO question card and PICO table”.
- ² Turning off “Appraisal form” only hides the form. Appraisals you have filled in are still synced.
- ³ The AI summary in the progress report is a separate tick box (AI · paid; it confirms the cost first). If you don't tick it, no AI is called. The mark is “Online” because you can choose to create the report as a Notion page.
- What the highlight colours mean and what a note looks like belong to the sync and have no switch of their own.

What changed in each version is in the [changelog](changelog.md).

## Where the features are

Three places offer the same commands under the same names, in the same six stages: **1 Research question**, **2 Searching**, **3 Daily new papers**, **4 Screening**, **5 Reading and appraisal**, **6 Writing**.

- **The ZotMax button** in the toolbar above the item list (a bridge, to the right of “New Note”). The menu begins with “Quick Commands…” and **Project page…**, then come the six stages. At the bottom are “Report a Problem…”, “Trial Feedback…”, “Get started with ZotMax…” and “Settings…”. On a new installation, “Get started with ZotMax…” is the first entry until you have a first note.
  - The common commands are outside: at most 3 per stage. Some are small submenus of one stage, such as “Searching ▸” and “AI notes ▸”. The other features that are on are under **More…**, after the six stages.
  - Most commands work on the papers you selected. Finding duplicates, PRISMA, the appraisal summary, citation searching from included studies and exporting a collection's bibliography work on the collection selected on the left.
  - After you change a switch, the menu is different the next time you open it. No restart is needed.
- **Right-click** an item or a collection → **ZotMax ▸**. This single submenu lists every feature that is on and works for the selected papers or this collection, by stage. For a collection, the first entry is “Project page…”.
- **Quick Commands**: press `Ctrl+Shift+P` (macOS: `⇧⌘P`) and type to find a feature (see [below](#quick-commands)). The first entry is “Project page…”. It finds every command.
- **Side panel**: select a paper, or open its PDF. The **ZotMax** panel on the right shows its key points, highlights, status and common actions (see [below](#side-panel)).

Zotero's Tools menu has only “ZotMax Settings…” and “ZotMax Quick Commands…”, and, while a sync or an AI batch is unfinished, the commands to stop, resume or discard it, or to check or cancel it.

### Every item in the toolbar and right-click menus

**The commands in each stage** (Quick Commands and the right-click menus both use these groups):

| Stage | Quick Commands | Right-click an item, ZotMax ▸ | Right-click a collection, ZotMax ▸ |
|---|---|---|---|
| — | Project page… (first) | — | Project page… (first) |
| 1 Research question | Research topic wizard…, PICO question card (current collection)… | — | The same two |
| 2 Searching | Quick Medical Literature Search…, Search Medical Databases ▸, Search log (current collection)…, Search validation: benchmark recall (current collection)…, Chase Citations of Selected Items (OpenAlex), Citation Searching: Included Studies in Selected Collection, Import Checked Citation Searching Results | Search Medical Databases ▸, Chase Citations of Selected Items (OpenAlex) | Search log…, Search validation…, Citation Searching: Included Studies in Selected Collection, Import Checked Citation Searching Results |
| 3 Daily new papers | Topic Search Bot: Set Up or Edit (Selected Collection)…, Topic Search Bot: Search Now, Import Checked Topic Search Bot Results, Check for New Papers (PubMed Watch), Check Chinese Item Data (Selected Items or Collection)…, Auto-classify Items (Selected Items or Collection)…; and, once there is something to undo, Undo Last Chinese Data Fix and Undo Last Classification | Check Chinese Item Data…, Auto-classify Items… | The three commands of the topic search bot, Check Chinese Item Data…, Auto-classify Items… |
| 4 Screening | Screen Selected Items ▸, Find Likely Duplicates in Selected Collection, Create PRISMA Flow Diagram and Evidence Table (Selected Collection) | Screen Selected Items ▸ | Find duplicates, PRISMA |
| 5 Reading and appraisal | Sync (generate AI note if missing), Sync Without AI (reuse existing AI note), Sync to Obsidian Only, Sync to Notion Only, Sync Reading Status, Regenerate AI Note and Sync, AI note by copy and paste (no API key)…, Appraisal coach: compare with AI, Export appraisal summary (current collection), GRADE certainty of evidence (current collection)…, Explain the Selected Statistics, Reorganise Obsidian folders…; with an unfinished sync also resume, stop or discard; with an AI batch also check or cancel | The four kinds of sync, Regenerate AI Note and Sync, AI note by copy and paste (no API key)…, Appraisal coach: compare with AI | The four kinds of sync (the whole collection with its sub-collections), Regenerate AI Note and Sync, Export appraisal summary, GRADE… |
| 6 Writing | Check my draft…, Gap argument cards (current collection)…, Generate Progress Report (for Advisor), Decision log: add an entry…, Defense questions: update the prep note, Create Literature Comparison (AI), Draft Literature Review (AI), Export PICO table (selected items or collection)…, Export Bibliography to Obsidian, Export Bibliography of Selected Collection, Install the Chinese APA style for Word, Update Research Dashboard, Open Island Map (Selected Collection), Build a Planet: Split This Collection into Islands… (and Undo Last Planet Build), Update Concept Notes | Create Literature Comparison (AI), Draft Literature Review (AI), Export PICO table… | Gap argument cards…, Create Literature Comparison (AI), Draft Literature Review (AI), Export PICO table…, Export Bibliography of Selected Collection, Open Island Map, Build a Planet… |

**The menu of the toolbar button**: “▸” is a small submenu; everything in it belongs to the same stage.

| Stage | Toolbar, ZotMax button |
|---|---|
| 1 Research question | Research topic wizard…, PICO question card… |
| 2 Searching | Searching ▸ (quick search, search log, search validation), Citation searching ▸ |
| 3 Daily new papers | New papers inbox ▸ (search now, import checked results, check the PubMed watch, set up or edit the bot), Check Chinese Item Data… |
| 4 Screening | Screen Selected Items ▸, find duplicates, PRISMA |
| 5 Reading and appraisal | Sync, AI notes ▸ (copy and paste, regenerate, sync without AI), Appraisal ▸ (appraisal coach, appraisal summary, GRADE) |
| 6 Writing | Check my draft…, Gap argument cards…, Progress report and advisor ▸ (progress report, decision log, defense questions) |
| More… | The other commands that are on, by stage: sync to Obsidian or Notion only, reading status, reorganise folders, comparison table, PICO table, bibliography, Word style, build a planet, concept notes, and whatever else you turned on (such as auto-classification, the statistics explainer or the literature review draft) |

- If you chose “Clinical EBP report” in an earlier version, your menu is a little shorter. If you chose “Complete”, every command is in its stage and there is no “More…”.
- While the project page is on, updating the dashboard and opening the planet map are buttons at the bottom of the project page (“Update Home and Topic Pages”, “Open Planet Map”), so they are not under “More…”. If you turn the project page off, they are under “More…”. Quick Commands always has both, and the right-click menu of a collection has the map.
- A submenu with only one entry left shows that entry directly. If everything in it is off, it disappears.
- The commands to resume, stop or discard a sync, and to check or cancel an AI batch, appear at the end of “5 Reading and appraisal” when you need them. An undo command comes right after the command it undoes.
- “Search Medical Databases ▸” has entries of its own and is never under “More…” (that would make three levels). Use the right-click menu of an item or Quick Commands.
- Features that are off don't appear; if a whole stage is off, its heading disappears too.
- “Screen Selected Items ▸” has the title/abstract and full-text decisions, with one entry for each reason to exclude at full text.
- Keyboard: move to the toolbar button with the arrow keys and press Enter, Space or the down arrow.
- If a command needs papers and none is selected, it says “Select some items first.”

The ways to sync:

| Command | When to use it |
|---|---|
| Sync (generate AI note if missing) | Every day |
| Regenerate AI Note and Sync | To make the AI note again after you have read and highlighted the paper. The old AI note is first saved as a child note called “🤖 AI literature note (old version …)”, with the date |
| Sync Without AI (reuse existing AI note) | To update only the bibliographic data, highlights and notes, without using tokens |
| Sync to Obsidian Only, Sync to Notion Only | To update only one of them |

## Side panel

Select a paper. Zotero's right-hand pane has a column of icons at its right edge; the bridge is **ZotMax**. The side pane of the PDF reader has the same icon and shows the paper the PDF belongs to.

The panel has five sections, and a sixth, “Statistics explained”, once “Understand the statistics” is on and has explained a passage in this paper. You can fold each one, and ZotMax remembers which are open. At first, “Key points” and “Actions” are open.

| Section | What it shows |
|---|---|
| Key points | The same data as “Key points” at the top of the literature note: a one-sentence summary; study design · sample size · evidence level · appraisal result; 2–3 main findings. Below: “Open note in Obsidian” (plain folder: “Open the note file”), “Open full-text note” and “Open in Notion”, when they exist, and the full AI note, folded. If the AI note has quotable sentences that weren't found in the paper, there is also a folded list “⚠️ Sentences not verified yet”, where you can tick “Ask my advisor” for each one (see [Advisor meetings](6-write.md#advisor-meetings)). If no AI is connected, you see “Connect AI…” here. If AI is connected and there is no note yet, it says how to make one |
| Statistics explained | Only when “Understand the statistics” is on and a passage of this paper has been explained; it comes right after “Key points”. Shows the passage, “What it is”, “What this passage says”, “What it means in practice” and “Watch out for”, with “Save to note” and “Explain it more simply”. See [Statistics explainer](5-read.md#statistics-explainer) |
| My highlights | Your highlights grouped by what their colours mean, with the number in each group and the first three. Click one to open the PDF at that place. With “Evidence notes and next step” on, each one has a “Save note” button, or “✓ Saved” if you saved it (see [Evidence notes and claims](evidence-notes.md#save-a-highlight-as-an-evidence-note)) |
| Status | Reading status, screening, the appraisal form (open the form, compare with AI), the auto-classified sub-collections the paper is in, and the last sync |
| Actions | Sync, Sync without AI (only when AI is connected), Regenerate AI note, Auto-classify…, Search databases…, Chase citations, Compare with AI (the appraisal coach) and Quick Commands…. The same features as in the toolbar menu, but only for this paper. Features that are off don't appear |
| Search further | Search links and PICO search links. After you open a database where ZotMax can't see the number of hits, such as CINAHL or a Chinese-language database, you can press “📝 Log this search” to add it to the search log |

- The panel updates at once when you change highlights, tags, notes or collections, when a sync or an action finishes, and when you turn a feature on or off.
- “⋯” at the right of the panel's title bar opens Quick Commands or the ZotMax settings. If you don't need the panel, click its title bar to fold it; Zotero remembers this.
- When you select several papers, Zotero shows its own view for several items, without the panels of a single paper.

## Quick Commands

Can't find a feature? Press `Ctrl+Shift+P` (macOS: `⇧⌘P`), or use the first entry of the toolbar button's menu, or Tools → **ZotMax Quick Commands…**. Then type the name of a feature, in English or Chinese. Upper or lower case doesn't matter, and one or two wrong letters are fine. Try “classify”, “PRISMA”, “flow diagram”, “CASP” or “sync”. Use the up and down arrows to choose, Enter to run and Esc to close. The command uses the papers or the collection selected in Zotero at that moment.

- Each result shows its stage. Before you type anything, all commands are listed by the six stages.
- If a command can't run now, it says why.
  - If the feature is off, it says “Turn on “…” in Settings → Features”. Enter or “Open Settings” takes you straight to that switch: the settings scroll to it (or to the feature it belongs to).
  - If you need to select something, it says “Select items first” or “Select a collection first”.
- You can also find sections of the settings, such as “Settings: Notion” or “Settings: Auto-classification”. Enter opens that section.
- Quick Commands is always there. Turning off “Toolbar button” only hides the button. The shortcut works only in the library view of the main window. If you changed one of Zotero's own shortcuts to use P, ZotMax doesn't take it over.
