# Project page, home page and topic pages

[User guide](README.md) › Project page and overview pages

**In short:** a research project is one Zotero collection. Select the collection and click the ZotMax toolbar button → **Project page…**. You see how far each of the six stages has come, the next step in each, and what you have made so far. Click a next step to run it. You can also write down your own next step here. The page stays offline and uses no AI, and it **works without Obsidian**. If you have a notes folder, ZotMax also writes a home page, a topic page for each collection (with the same six stages at the top) and a research dashboard.

On this page: [Project page](#project-page) · [Overview pages in the notes folder](#overview-pages-in-the-notes-folder) · [Research dashboard](#research-dashboard) · [Folder structure](#folder-structure) · [Home page and topic pages](#home-page-and-topic-pages) · [Planets and islands](#planets-and-islands) · [Synonym list and concept notes](#synonym-list-and-concept-notes)

| Switch | What it does | Standard |
|---|---|:-:|
| Project page (under Interface) | The project page window, and “🧭 Research project: six stages” at the top of each topic page | ✅ |
| Evidence notes and next step (under 5 Reading and appraisal) | “My next step” on the project page, and the lists of evidence notes and claims (see [Evidence notes and claims](evidence-notes.md)) | ✅ |
| Topic pages and dashboard (under 6 Writing) | Writes the home page, topic pages and research dashboard in your notes folder | ✅ |
| ↳ Planet map (optional) | Draws a collection with sub-collections as a planet with islands | — |
| ↳ Weekly quests (optional) | Each week, picks a few tasks for the islands that need the most work | — |
| ↳ Concept notes | Turns `[[concepts]]` into cards and an index | ✅ |

The switches are in Settings → ZotMax → Features. If you don't see topic pages, turn on “Topic pages and dashboard”.

## Project page

### How to open it

- Select a collection on the left (the one for your thesis or report), then click the **ZotMax** toolbar button → **Project page…**, just below “Quick Commands…”.
- Or right-click the collection → **ZotMax ▸ Project page…** (the first item), or search for it in Quick Commands (`Ctrl+Shift+P`, macOS `⇧⌘P`).
- If no collection is selected (for example, you are in My Library), choose one at the top of the window. ZotMax remembers the project you looked at last.
- A project includes the papers in the collection **and in its sub-collections**, the same as PRISMA. If you open an island (a sub-collection of a planet), that island is its own project.

### What it shows

<p align="center"><img src="../../images/en/project.png" width="620" alt="The Research Project window for Falls prevention: “You are here: 4 Screening”, then one card for each stage with its status, what has been counted, and the next step"></p>

- **At the top**: “Research project: <collection>”, a menu of collections with their number of papers, and “Refresh”.
- **Where you are**: “You are here: 4 Screening”, with the button for that stage's next step. This is the first of stages 1, 2, 4, 5 and 6 that isn't done. Stage 3, Daily new papers, runs alongside the others and isn't counted. When everything is done, it stays at 6 Writing.
- **My next step** (if “Evidence notes and next step” is on): click **+ Write my next step** and write one thing to do next time, for example “ask the library for the full text”. Three steps are shown; “n more” shows the rest. Click “Done” when you have done it, or “Edit” to change it. To-dos that you wrote in evidence notes and claims are listed here too.
- **Six stage cards**, each with a status, one to three lines of facts, a “Next step:” button and links under “What you've made:”.
  - The statuses are ⚪ Not started, 🟡 In progress, ✅ Done, 🔄 Ongoing (only for 3 Daily new papers) and ⏸️ Off.
  - If every switch of a stage is off, the card has just one line: “Off: turn it on in Settings → ZotMax → Features”.
- **Buttons at the bottom**:
  - “Update Home and Topic Pages”: if “Topic pages and dashboard” is on and you have a notes folder
  - “Open Topic Page”: if the collection has one
  - “Open Planet Map”: if “Planet map” is on and the collection is a planet or an island
  - “Copy as Markdown”: to paste the six stages and your next steps into a report or message
  - “Close”
- **The last line**: “Only reads Zotero and your notes; no network, no AI. Your notes are written only when you press a button. The next steps are only suggestions; whether to do them is up to you.” If “Evidence notes and next step” is off, the middle sentence is left out.

### How each stage is worked out

| Stage | What it looks at | When it is done | Next steps it can suggest |
|---|---|---|---|
| 1 Research question | The collection's PICO question card and how many search terms you ticked | You wrote a full question and filled in P, I and O | “Start with the research topic wizard”; “Write your PICO question” |
| 2 Searching | The search log (formal and exploratory searches, databases searched) and rounds of citation searching | At least one formal search, and two or more databases searched | “Search a first database and add it to the search log”; “Search another database (n so far)”; “Citation searching: look backwards and forwards from the included studies”; “Search validation: use key papers you know to check whether any were missed” |
| 3 Daily new papers | The daily bot: papers to review, how many are ⭐⭐⭐, when it last ran | Never “done”: with a bot it is 🔄 Ongoing | “Go through the n papers to review (⭐⭐⭐ h)”; “Set up a daily PubMed bot” |
| 4 Screening | Each paper's screening tag: awaiting title/abstract screening, awaiting full-text screening, included at full text, excluded; and included papers that were retracted | Nothing left to screen, and at least one paper included at full text | “Select the n papers waiting to be screened” (selects them in Zotero and tells you how to screen them one by one); “Find possible duplicates first”; “Create the PRISMA flow diagram” |
| 5 Reading and appraisal | The papers to read (included at full text if you are screening, otherwise all): how many have AI notes, are read, and have a verified appraisal; and GRADE | All are read or cited, every appraisal is verified and, if GRADE is on, there is at least one outcome and every outcome is rated | In this order: “Generate AI notes for n papers”; “Select the n unread papers”; “Select the n papers not appraised yet”; “Select the n papers whose appraisal isn't verified yet”; “Rate the GRADE certainty of evidence for your main outcomes” |
| 6 Writing | The latest progress report, gap argument cards, the literature review outline by island and literature comparisons | Never “done”: with any output it is 🟡 In progress | “Write a progress report on the last two weeks”; “Write your first gap argument card”; “Check my draft” |

- Only features that are **on** are suggested. If one is off, ZotMax goes to the next suggestion.
- “Generate AI notes for n papers” first selects those papers in Zotero, then runs the sync. As always, you confirm the cost before anything is spent. If no AI is connected, this step isn't suggested, and the order is: “Select the n unread papers”; “Select the n papers whose appraisal isn't verified yet”; GRADE.
- With an AI connected, GRADE is suggested last: when you have read all the papers and verified at least one appraisal. If “Appraisal form” is off, appraisals don't count. If “Reading status” is off, reading doesn't count, and the appraisal step says “Select the n papers not appraised yet: read, then appraise”. You can open GRADE from the menu earlier if you want.
- While an outcome isn't rated down or up yet, the stage says how many are left and doesn't count as done. GRADE is the next step once the steps before it are done.
- “Go through the n papers to review” opens the **Checklist** window. Tick what you want to read and click “Import n Ticked Papers”. What you don't tick stays out of your library (see [Topic search bot](3-inbox.md#topic-search-bot)).
- If you have evidence notes, card 5 also shows “Evidence notes: n”. If you have claims, card 6 shows “Claims: n (k to check)”. Open the line for a list, and click a sentence to open the note. These lines don't change whether a stage counts as done. See [what “To check” means](evidence-notes.md#to-check).
- If one part of the data can't be read, that card says “Couldn't be read” and the others work as usual.

### Example (made-up data)

Mei's thesis collection is “Falls in hospital”. Her project page could look like this:

> **You are here: 4 Screening** · Next step: Select the 37 papers waiting to be screened
>
> - ✅ 1 Research question · Done · PICO question card: question written; Search terms: 18 ticked
> - ✅ 2 Searching · Done · Search log: 3 formal, 2 exploratory, 3 databases searched (PubMed, CINAHL, Embase); Citation searching: 1 round
> - 🔄 3 Daily new papers · Ongoing · Daily bot: 6 to review (⭐⭐⭐ 2), last run 2026-11-28
> - 🟡 4 Screening · In progress · 112 papers: 37 awaiting title/abstract screening, 9 awaiting full-text screening, 14 included at full text, 52 excluded
> - 🟡 5 Reading and appraisal · In progress · 14 papers to read: AI notes 10/14, read 6/14, appraisal verified 3/14; No GRADE yet
> - ⚪ 6 Writing · Not started · No progress report yet

She clicks “Select the 37 papers waiting to be screened” and they are selected in the Zotero window. She clicks one of them, reads its abstract on the right (the full text for papers awaiting full-text screening), then uses right-click → ZotMax ▸ Screen Selected Items ▸, one paper at a time. If all 37 were still selected, ZotMax would first ask whether to apply the decision to all of them.

### The six stages on a topic page

With a notes folder and “Topic pages and dashboard” on, the top of each topic page (below the “Go to” buttons) has a section **🧭 Research project: six stages**. It uses the same data as the window:

- the first line is “You are here: **4 Screening** · Next step: …”;
- each stage has one line with its status (⚪🟡✅🔄⏸️), linked to the notes you have made;
- if you wrote next steps, there is a line “My next step: …”;
- the last line is “Open “Project page…” in Zotero to run the next step directly.”

The topic cards on the home page also show “🧭 Now at: 4 Screening”. If you turn “Project page” off, these parts are left out.

### Without Obsidian

The project page needs no notes folder: the PICO question card, search log, screening tags, appraisal forms and GRADE are all stored in Zotero. With a plain folder, links to notes under “What you've made:” (such as a PRISMA note or a progress report) open in your computer's Markdown app. With no notes folder at all, those links and “Update Home and Topic Pages” don't appear. “My next step” is then kept in the Zotero settings of this computer, and “Done” deletes a step. With a notes folder, finished steps stay in the notes.

## Overview pages in the notes folder

- **Research dashboard**: one page, `01 Research dashboard.md`, with your reading progress, levels of evidence, papers waiting longest or missing data, PRISMA counts of your review projects, AI usage and papers added this week. It reads only your notes, stays offline and costs nothing. → **Update Home and Topic Pages** on the project page, or Quick Commands → **Update Research Dashboard**. By default it is also updated after a manual sync. See [below](#research-dashboard).
- **Folder structure**: literature notes follow your Zotero collections, with the full text next to each note, and concepts, appraisal and writing have numbered folders. A plain folder uses the same structure. See [below](#folder-structure).
- **Home page and topic pages**: created together with the dashboard. `00 Home.md` is the way in to your notes. Each collection's folder starts with its topic page, `00 <collection> Overview.md`: the direction of the evidence, trends and research gaps, with an “Evidence map” canvas next to it. See [below](#home-page-and-topic-pages).
- **Planets and islands** (optional): a topic with sub-collections drawn as a planet, with the development and gaps of each island and a map for your browser. See [below](#planets-and-islands).
- **Synonym list and concept notes**: one list of synonyms used across ZotMax, and one card for each concept in your notes. See [below](#synonym-list-and-concept-notes).

## Research dashboard

In the board view (the default) you first see three rows of cards, “Overview”, “Charts” and “To do”. The full tables below are folded. The compact view shows one section after another. Everything uses Obsidian's own features (Mermaid, Bases, links), so you don't need Dataview. In a plain folder the page is written too, with charts as text and Mermaid source.

- 📖 **Reading progress**: number and share of papers in each status, the share finished (read + cited), and the share finished in each collection. The board view shows coloured squares (⬜ to read, 🟨 reading, 🟩 read, 🟦 cited); the compact view shows a pie chart.
- 🔬 **Evidence at a glance**: study designs, levels of evidence (CEBM and JBI) and appraisal results; how many papers have no AI note; and the state of the full texts (`none` or `partial` means a scanned file: run OCR on it first).
- 🗺️ **Evidence gap map**: interventions (I) are the rows and outcomes (O) the columns, taken from the PICO in your AI notes.
  - Each cell shows the number of papers as a colour (⬜ none, 🟨 1, 🟧 2–3, 🟥 4 or more) and the best CEBM level. Below it are the 5 pairs with the most evidence, with links.
  - A ⬜ pair may be a research gap.
  - Names are merged only when the words match. If one thing has two names (“exercise”, “physical activity”), put them on one line in Settings → ZotMax → Organise → Synonym list and the map merges them.
  - The map sorts words. It is not a systematic review.
- 📝 **To-do list**: the 10 papers waiting longest to be read (the “To do” cards show 5 each), and papers with something to fix: ⛔ Retracted, listed first (see [Retraction alerts](4-screen.md#retraction-alerts)); no AI note; scanned files that need OCR; journal articles without a DOI; and doubtful Chinese author names.
- 🗂️ **Review projects**: PRISMA notes in `30 Appraisal and Synthesis/` and drafts in `40 Writing/Literature review/`.
- 🧠 **Popular concepts**: the 10 concept notes with the most papers.
- 🤖 **AI usage**: calls, tokens and estimated cost for this month and the two before.
- 🆕 **Added this week**: papers added in the last 7 days (in the board view, on a “To do” card).
- A link to the latest progress report at the top.

Only the text between `%% zotero-bridge:start/end %%` is rewritten. Your research goals above it, “✍️ My notes” and your own properties are kept.

To stop the update after a manual sync, untick “Update the “Research dashboard” note after a manual sync (…)” in Settings → ZotMax → Sync → Notes folder. Automatic sync never updates it.

**`Research dashboard.base`** is created in `90 System/` if you ticked “Create “Zotero library.base”, …”. It has three views: “Evidence level table” (grouped by study design), “Scanned files needing OCR” and “To read by collection”. It is created only when it doesn't exist, so you can change it freely; delete it to get the default back. You can embed one view with `![[Research dashboard.base#Evidence level table]]`.

## Folder structure

Files in your vault or plain folder follow your Zotero collections, and numbered folders keep them in reading order:

```
Zotero/
├─ 00 Home.md                         ← start here
├─ 01 Research dashboard.md
├─ 10 Literature/
│  ├─ Thesis/
│  │  └─ Falls/                       ← same as the Zotero collection
│  │     ├─ 00 Falls Overview.md      ← topic page
│  │     ├─ 00 Falls evidence map.canvas
│  │     ├─ lee2024.md                ← literature note
│  │     ├─ lee2024 · Full text.md    ← full text, right next to it
│  │     └─ Attachments/              ← image highlights
│  └─ Unfiled/
├─ 20 Concepts/                       ← concept notes and concept index
├─ 30 Appraisal and Synthesis/        ← PRISMA, PICO table, GRADE, appraisal summary,
│                                       citation searching, Literature comparison/, Gap arguments/
├─ 40 Writing/                        ← Literature review/ (drafts), Progress report/, Draft checks/,
│                                       Decision log, Defense prep
├─ 50 New papers/                     ← daily PubMed lists
└─ 90 System/                         ← .base tables, references.json, records of moved files
```

If you saved evidence notes, your notes folder also has a folder `ZotMax/` next to `Zotero/`, with one file for each note (see [Where the files are](evidence-notes.md#where-the-files-are)). “Reorganise Obsidian folders…” doesn't move it.

- **Which collection a note goes to**: if a paper is in several collections, the deepest one (in both `Thesis` and `Thesis/Falls` → `Thesis/Falls`). If they are equally deep, the first in sort order. The topic pages of the other collections link to it. Papers in no collection go to `Unfiled`. If a routing rule (Settings → ZotMax → Sync → Routing rules) names an Obsidian folder, the rule wins.
- **If you move a paper to another collection in Zotero**: at the next sync the note moves too, with its full text and images. All links to it are updated, including those in your own notes, canvases and bookmarks, and folders left empty are deleted. Notes that you moved out of `10 Literature` yourself aren't moved back.
- **Navigation at the top of a literature note**: `🏠 Home › Thesis › Falls`, then a “Jump to:” line with highlights, appraisal, AI note, abstract, full text and ✍️ My notes. If the section you jump to is folded, click to open it.
- **All notes in one folder instead**: if you don't want folders by collection, choose “Old (flat): all literature notes in the default subfolder” for “Folder structure:” in Settings → ZotMax → Sync → Notes folder. Some file and folder names then differ from the ones in this guide.
- **To change a flat folder to this structure**: ZotMax button or Quick Commands → **Reorganise Obsidian folders…** (the same button is in these settings).
  1. ZotMax lists how many files it will move; nothing moves until you confirm. **Close Obsidian first** and open it again afterwards.
  2. It moves only files that ZotMax made. Your own notes in `Zotero/` and folders from routing rules stay where they are, and a file isn't moved if one with the same name is already there.
  3. `[[links]]`, `![[embeds]]`, Markdown links, canvas cards and bookmarks to those files are updated in the whole vault. The rest of your text isn't changed.
  4. `90 System/Vault moves <date time>.md` records the old and new place of every file. To undo it, move the files back by that list and set “Folder structure:” to “Old (flat)” again.

A plain folder has the same structure, but without `.canvas` files (evidence map, planet canvas) and `.base` tables.

## Home page and topic pages

Every Zotero collection with notes gets a topic page, and the home page links them. ZotMax builds them from the `collections` property of your notes. It reads only your vault, stays offline and uses no AI. The pages are updated together with the research dashboard. To leave them out, untick “Also create “Home” and a “Topic page” for each Zotero collection (…)” in Settings → ZotMax → Sync → Notes folder.

**`00 Home.md`**

- **▶️ Start here**: three cards with up to 5 papers each. **Continue reading** has the papers you are reading, or the newest ones to read; **Appraisals to verify** has AI first passes you haven't checked against the paper; **Added in the last 14 days** has the newest papers.
- **Overview**: four numbers (literature, finished reading, AI notes, appraisals verified), in the board view.
- **🪐 My planets** (needs “Planet map”): one card per planet, with the number of islands and papers, how many are read, how many islands are at each stage (🏙️ 2 · 🏘️ 1 · 🌱 1), the island that needs the most work and what it lacks, this week's quests, and links to the planet canvas and the planet map. If you have no planet yet, it explains where planets come from and which collections you could split. With “Advisor meetings” and “Weekly quests” both on, “☀️ Do this today” is at the top (see [Advisor meetings](6-write.md#advisor-meetings)).
- **Topics**: one card per collection, those with the most papers first (up to 12; the rest are listed below). Each card shows the number of papers and share read, 🧭 what the evidence says (e.g. “Mostly “Effective” (5/7)”) with the best CEBM level, 📈 papers in the last 5 years with a trend arrow, and ➡️ the most useful next step. The title links to the topic page. The compact view is a table.
- **🚀 Quick links**: research dashboard, review projects (PRISMA, PICO table), concept index, latest progress report and all papers.

To see the home page whenever you open Obsidian, add it to your bookmarks, or set it as the start page with the community plugin Homepage.

**`00 <collection> Overview.md`** (in the collection's own folder, e.g. `10 Literature/Thesis/Falls/00 Falls Overview.md`)

- **🧭 Research project: six stages**, at the top if “Project page” is on. See [above](#the-six-stages-on-a-topic-page).
- **Board view**: at the top are the “Go to” buttons (home, research dashboard, evidence map) and four numbers under “Topic overview” (papers, read, strongest evidence, what the evidence says). Then come the “Evidence” cards: direction of findings (🟩 Effective, 🟦 No difference, 🟥 Harmful, 🟧 Inconsistent, ⬜ Undecided, one square per paper), the same by intervention, papers per year, and the 5 papers with the strongest evidence. Research gaps, next steps and the evidence gap map follow. The full tables below are folded; the compact view shows one section after another.
- 🧭 **What the evidence says**: the directions of findings from your AI notes added up, with a table by intervention (how many Effective, how many No difference, strongest level of evidence). An AI note without a direction counts as Undecided; generate the note again to add one. If two thirds or more are “No difference”, the summary says “Mostly “not statistically significant””; with a single paper, “Only 1 paper: not statistically significant”.
- 📈 **Trend**: papers in the last 5 years compared with the 5 years before (↑ rising, → steady, ↓ falling), papers per year, and common interventions and outcomes.
- 🕳️ **Research gaps and next steps**, by fixed rules: no AI notes yet, no RCT or systematic review yet, several RCTs but no systematic review (maybe a chance to write one), diverging findings, intervention × outcome pairs with no studies yet, newest study more than 5 years old, small samples, appraisals not verified, papers to read. The evidence gap map of the topic is below.
  - With “Gap argument cards” on, a “🧭 Gap argument cards” part lists the gaps you can argue for: up to 3 pairs with no studies yet, and RCTs without a systematic review. Each line links to its card and shows the status, or says “no card yet”; the last line tells you where to create one. See [Gap argument cards](6-write.md#gap-argument-cards).
- 📚 **Literature**: year, study design, level of evidence, direction of findings and reading status of every paper, the strongest and newest first.
- 🗺️ **Evidence map** (`00 <collection> evidence map.canvas`, linked at the top): an Obsidian canvas with the topic page at the top and coloured groups by direction of findings below. Each paper is a card with study design, sample size, level of evidence, reading status, intervention and outcomes; click the title to open the note. The canvas is laid out again at every update, but once you add a card of your own, ZotMax no longer overwrites it. (To arrange it yourself, save a copy.) You can turn it off in Settings → ZotMax → Sync → Notes folder.
- **📝 Literature review outline (by island)**, if the collection has sub-collections. See [Literature review outline by island](6-write.md#literature-review-outline-by-island).

If you rename or delete a collection, its old topic page isn't deleted. It only says that the collection has no literature notes at the moment, and your notes are kept.

> ⚠️ “What the evidence says” is an AI first pass. “Effective” only means that the main result was statistically significant. It doesn't mean the result matters in practice, or that the certainty of evidence is high. “No difference” means that the result was not statistically significant. That doesn't prove there is no effect, and the number of papers isn't a conclusion either. Check the papers before you use it in a report, and judge the overall certainty with GRADE.

## Planets and islands

A research topic is a **planet** and its Zotero sub-collections are **islands**. This shows how far each sub-topic has come and where the gaps are. A collection becomes a planet when two or more of its sub-collections have literature notes. Planets are updated together with the topic pages; ZotMax reads only your vault, stays offline and uses no AI.

There are two **optional** switches, off by default. They are below “Topic pages and dashboard” in Settings → ZotMax → Features, and also in Settings → ZotMax → Sync → Notes folder.

- **Planet map**: island cards, “🪐 My planets” on the home page, the planet canvas, the planet map for the browser and the island log. While it is off, nothing goes into the island log. If you turn it on again later, development may seem to jump several levels at once.
- **Weekly quests** (needs the planet map): “This week's quests” and “☀️ Do this today” on the home page.

The **literature review outline by island** doesn't depend on them: it is written whenever topic pages are on. See [6 Writing](6-write.md#literature-review-outline-by-island), which also explains how to turn it off.

**Make a planet.** If a collection has no sub-collections yet, right-click it → **ZotMax ▸ Build a Planet: Split This Collection into Islands…**.

- ZotMax suggests islands from the interventions in your AI notes (merged with your synonym list) and from Zotero tags (MeSH terms from PubMed, keywords). Each time it takes the term that covers the most papers without an island yet, with at least 2 papers, for up to 6 islands. Terms that almost every paper has are the topic itself and aren't used, nor are check tags such as Humans or Aged.
- In the window you can untick or rename islands. When you click “Build Planet”, ZotMax creates the sub-collections and **adds** the papers to them (they stay in the original collection), syncs the notes again without calling AI, and updates the research dashboard.
- To undo it: Quick Commands → **Undo Last Planet Build**. This takes the papers out again and deletes sub-collections that become empty.
- The “Auto-classified” folder from auto-classification is neither an island nor a planet.

**Development** = 40% read + 30% appraisal verified + 30% with an AI note, counted over the papers on the island. Deeper sub-collections count as part of the same island.

| Stage | Development |
|---|---|
| LV1 🌱 Wild island | below 25 |
| LV2 🏕️ Camp | 25–49 |
| LV3 🏘️ Village | 50–74 |
| LV4 🏙️ Town | 75 or more |

Each island shows the least you need to do for the next stage, e.g. “⬆️ read 2 more papers, add 1 AI note → 🏘️ Village” (reading first, then AI notes and appraisals). A town suggests working on its gaps instead.

**On the planet's topic page** there is a board, “🪐 Planet: …”, with one card per island: stage, development bar, papers, read, verified and AI notes, what to do next, strongest evidence and gaps. It also has 🌊 Unexplored seas (with gap argument cards on, each shows “Argument card: <status>” or “no argument card yet”) and the ⛵ Harbor, with the number of papers waiting from your search bot. If all the papers are in the sub-collections, the planet still gets its own topic page. The compact view is a table.

**On an island's topic page**, “Go to” has one more button, e.g. “🪐 Back to the planet “Falls” (this island: LV2 🏕️ Camp)”. The stage is left out if the planet map is off.

**🎯 This week's quests** (switch “Weekly quests”). Every Monday, ZotMax picks 2–4 concrete tasks from the islands that need the most work: not towns, lowest development first. Examples: “Finish reading “Wang 2025 …””, “Add an AI note for “Hsu 2024 …””, “Verify the appraisal of “Chen 2023 …””.

- The tasks are the steps the island needs for its next stage; within a step, papers with stronger and newer evidence come first. Only papers with a filled-in appraisal form are picked for verifying, and retracted papers are never picked.
- The quests stay the same all week. When you mark a paper as read in Zotero, generate its AI note or verify its appraisal, the next update of the research dashboard ticks the quest ✅. You don't tick it in Obsidian.
- They appear on the planet's topic page, on the planet's card on the home page (“🎯 This week's quests 1/3”) and on the planet map, where islands with quests have a small orange flag. Finished quests go into the island log and the progress report.

**🪐 Planet canvas** (`00 <collection> planet.canvas`, linked from the board): the same planet inside Obsidian, so it **works on your phone too**. The research question is in the middle. Each island is a coloured group (green LV1, orange LV2, blue LV3, purple LV4) with its development, next steps and gaps; click the name to open its topic page. Bridges are labelled lines, with the unexplored seas and the harbor beside them. Once you add a card of your own, ZotMax no longer overwrites the canvas.

**🗺️ Planet map** (`00 <collection> planet map.html`, next to the planet's topic page and linked from the board): a cartoon map for your computer's browser. You can also open it with **Open Planet Map** on the project page, or right-click a planet or any of its islands → **ZotMax ▸ Open Island Map (Selected Collection)**. If the planet map is off, the command tells you where to turn it on.

- Houses are papers. A taller house means stronger evidence (CEBM 1 is the highest), and the roof shows the reading status (purple = read, orange = reading, white = to read).
- 🌉 Bridges are concepts that two islands share (interventions and outcomes in the AI notes, merged with the synonym list).
- 🌊 Dashed areas of sea are intervention × outcome pairs that no study on the whole planet covers, placed next to the island that studies that intervention most.
- ⛵ The harbor is your topic search bot: papers to review and how many are ⭐⭐⭐. They come ashore only when you tick them.
- Click an island, or its button below the map, for its details, with links back to Obsidian: next steps, gaps, study designs, direction of findings, how its development changed over the last 12 updates, “📝 Questions for your literature review” and the papers to read first.
- On the right is the **Island log** of the last 14 days: papers added, AI notes generated, papers imported from the bot, islands that moved up.
- “**Take the guided tour**” leads you to the most developed island, the least developed one and what it lacks, the gaps and the harbor.
- The map changes between day, dusk and night with the time, or you can choose. “🖼️ Download image” saves it as a PNG for slides or a meeting with your advisor.
- The file stays on your computer and is never uploaded, and opening it uses **no network at all**. It is redrawn when the research dashboard is updated, if something changed. Screen readers can read each island's stage, development, next steps and gaps.

## Synonym list and concept notes

**The synonym list** tells ZotMax which words mean the same thing. Write one group per line, the name first:

```
Falls = Accidental Falls = falling
Self-efficacy = Perceived self-efficacy
```

The evidence gap map, gap argument cards, PICO search terms, topic search bot and auto-classification all use it. You can edit it in Settings → ZotMax → Organise → Synonym list, whether or not concept notes are on. Differences in capitals, spaces and hyphens don't matter.

**Concept notes** are notes in `Zotero/20 Concepts/`, one for each concept in your AI notes. To update them: ZotMax button → **More…** or Quick Commands → **Update Concept Notes**.

- **Where concepts come from**: only the `[[…]]` links under “Key concepts” in the automatic block of your literature notes. Links you write under “✍️ My notes” don't count. By default measures get cards too, and you can add outcomes. ZotMax reads only your vault, stays offline and uses no AI. If there are no concepts, no files are created.
- **Names**: a card is named after the most common spelling, or the first name in your synonym list. The other spellings go into the card's `aliases`, so `[[Accidental Falls]]` also leads to “Falls”.
- **What is on a card**: type (concept, measure or outcome), number of papers, range of years, MeSH and PubMed links, a table of the papers that mention it (study design, level of evidence, one-sentence summary) and the 10 concepts it most often appears with. The properties `type: "concept"`, `papers` and `aliases` let you filter cards in Bases.
- **Concept index** (`20 Concepts/Concept index.md`): all concepts by number of papers, with a Mermaid diagram of the top 15.
- **Board view** (the default): “Go to” buttons (concept index, MeSH, PubMed, Google Scholar), then “Concept overview” with the number of papers, strongest evidence, bars for study designs and related concepts, and the 5 papers with the strongest evidence. The full table is folded. The index shows the number of concepts, the types, the top 10 and the diagram, with the full table folded.
- **Your own text is never overwritten.** A new card has “📖 My definition” and “✍️ My notes” for you to fill in, and `aliases` are only ever added to. If you already had a note with the same name, the automatic block goes below its first heading.
- **Cards are never deleted.** If no paper mentions a concept any more, the card says so and `papers` becomes 0. Whether to delete it is up to you.
- **Settings** (Settings → ZotMax → Organise → Synonym list): tick “Create concept notes in Obsidian (…)” to see the rest: update after a manual sync, the folder for concept notes (if you change the name, your name is used instead of `20 Concepts`), and whether measures and outcomes get cards.
- If another note in your vault has the same name, `[[Self-efficacy]]` may lead to that one. The cards themselves use full paths in their links.
