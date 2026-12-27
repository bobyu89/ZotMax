# 4 Screening: decisions, duplicates, PRISMA 2020 and retraction alerts

[User guide](README.md) › 4 Screening

**In short**: one review project is one Zotero collection. You mark each item as included or excluded, first by title and abstract, then by full text, and your decisions are saved as Zotero tags. ZotMax finds likely duplicates, creates the PRISMA 2020 counts, flow diagram and evidence table with one command, and points out papers that Zotero marks as retracted. **You make the decisions.** ZotMax only records and counts them: it never deletes items or changes your screening tags.

## Where the commands are

| Command | Toolbar, ZotMax button | Right-click, ZotMax ▸ |
|---|---|---|
| Screen Selected Items ▸ (include or exclude by title/abstract and by full text) | 4 Screening | item; the side panel also has buttons under “Status” |
| Find Likely Duplicates in Selected Collection | 4 Screening | collection |
| Create PRISMA Flow Diagram and Evidence Table (Selected Collection) | 4 Screening | collection |

Retraction alerts have no command: retracted papers are marked automatically when you sync or create a report. Quick Commands (`Ctrl+Shift+P`, macOS `⇧⌘P`) finds every command.

## Switches

| Switch | Standard | Notes |
|---|:-:|---|
| Screening and PRISMA | ✅ | Works offline, no AI |
| Retraction alerts | ✅ | The retraction data comes from Zotero (Retraction Watch) |

**Without Obsidian**: screening decisions are Zotero tags, so they need no notes folder. The PRISMA note has to be saved somewhere. If you use Notion, it can go there; otherwise ZotMax asks for a folder the first time. Excel opens the CSV evidence table directly. In a plain folder, the Mermaid flow diagram is shown as source text; paste it into the Mermaid online editor or Obsidian to see the picture.

## Example (made-up data)

Mei's collection has 112 papers, imported from PubMed, CINAHL and Airiti. Each has a `Source/…` tag.

1. On the project page, under “4 Screening”, she presses **Find possible duplicates first**. ZotMax finds 11 groups. She checks each group, then merges the duplicates in Zotero.
2. She presses **Select the … papers waiting to be screened**, and the main Zotero window selects the papers that have no decision yet. ZotMax also tells her what to do next. She goes through them one by one: click a paper, read its abstract on the right, then right-click → ZotMax ▸ Screen Selected Items ▸ “Title/Abstract: Include” or “Title/Abstract: Exclude”.
3. After full-text screening, 14 papers are included. She creates the PRISMA flow diagram and evidence table, and gets the PRISMA 2020 counts, a Mermaid flow diagram, consistency checks and the evidence table. The note also puts the numbers in her search log next to the numbers of source tags, and lists where they don't match.
4. Zotero marks one of these papers as retracted. There is a red notice at the top of its note, and ⛔ in front of it in the PRISMA evidence table. ZotMax only asks “How will you handle this paper in your review?”.

## Tips

- You can change the reasons for exclusion in Settings → ZotMax → Screening and appraisal → Screening for systematic and scoping reviews. PRISMA counts the excluded papers by reason.
- The duplicate finder only lists likely duplicates. You merge them yourself in Zotero.
- The retraction data only recognises items with a DOI or PMID: **no mark does not mean no problem**.

## At a glance

- **Screening and PRISMA 2020**: one review project is one Zotero collection.
  - Right-click items (or use the buttons in the side panel) to include or exclude them by title/abstract and by full text. You can set your own reasons for exclusion. Decisions are saved as Zotero tags.
  - Find likely duplicates.
  - Create, with one command, the PRISMA 2020 counts, a Mermaid flow diagram, consistency checks and the evidence table of the included studies (an Obsidian note and a CSV file that Excel can open; a Notion page is optional). The note also compares your search log with your source tags (“Search log reconciliation”) and has a “🩺 Search health check” card.
  - **You make the decisions**; the plugin only records and counts.

  → Right-click items → **ZotMax ▸ Screen Selected Items ▸**; right-click a collection → **ZotMax ▸ Find Likely Duplicates in Selected Collection** or **ZotMax ▸ Create PRISMA Flow Diagram and Evidence Table (Selected Collection)**.

- **Retraction alerts** (on by default): when Zotero marks a paper as retracted, its Obsidian note gets a red notice at the top, and ⛔ appears in front of it in the PICO table, the GRADE study list, the appraisal summary and the PRISMA evidence table. The PRISMA consistency checks and the research dashboard list it too. ZotMax only asks “How will you handle this paper in your review?”; it **doesn't delete items or change screening tags**. The data comes from Zotero and only recognises items with a DOI or PMID: **no mark does not mean no problem**. See [below](#retraction-alerts).

## Screening and PRISMA

**1. Tag the source database (optional)**: when you import papers, add a tag such as `Source/PubMed` or `Source/CINAHL` (you can select the whole batch and drag it onto the tag). For items without a source tag, ZotMax uses the item's “Library Catalog” field. When “Search log and PRISMA-S” is on, a batch you have just tagged waits in the search log window until you press “Record It”.

**2. Find duplicates**: right-click the collection → **ZotMax ▸ Find Likely Duplicates in Selected Collection**. Two items are likely duplicates when one of these is the same:
- the DOI;
- the PMID (`PMID: …` in the “Extra” field);
- the title and the year (ignoring capitals, punctuation and accents);
- the journal, year, volume and first page. All four must be filled in and the same. The journal can be the full name or the abbreviation; capitals, spaces, punctuation and full-width characters are ignored. If both items have an issue number and the numbers differ, they don't match.

Items with different DOIs are never treated as duplicates because of the title or the journal and pages. If a group has both a Chinese and an English title, the window says “may be the Chinese and English versions of one paper; please check”.

In each group ZotMax keeps one item (it prefers the one that is already screened, has a DOI, an abstract or an attachment, or was added earlier) and tags the others `Screening/Duplicate`. It **doesn't merge or delete items**. To merge them, use “Duplicate Items” in Zotero. Merging lowers the number of “Records identified”, so it is better to merge after your PRISMA numbers are final. Every run is recorded in the search log's deduplication log, even if nothing was found or you cancelled.

**3. Screen**: right-click → **ZotMax ▸ Screen Selected Items ▸**:

| Option | Tag |
|---|---|
| Title/Abstract: Include, Exclude or Maybe | `Screening/Title and abstract/Include`, `Screening/Title and abstract/Exclude`, `Screening/Title and abstract/Maybe` |
| Full Text: Include | `Screening/Full text/Include` |
| Full Text: Exclude (one entry for each reason) | `Screening/Full text/Exclude` and `Exclusion reason/<reason>` |
| Full Text: Not Retrieved | `Screening/Full text/Not retrieved` (PRISMA's “Reports not retrieved”) |
| Mark as Duplicate | `Screening/Duplicate` |
| Clear Screening Decisions | removes all screening tags |

- **More than one paper selected**: ZotMax asks first, for example “12 papers are selected. Apply “Title/abstract: Exclude” to all of them?”. It also says how many already have a decision that will be replaced (or cleared, if you clear decisions; papers you mark as duplicates no longer count as included or excluded). Nothing changes until you press “Apply to all”; “Cancel” is the default. It doesn't ask for a single paper, or when nothing would change.
- The latest decision counts. A full-text decision also records “Title/Abstract: Include”. If you change to “Title/Abstract: Exclude”, the full-text decision is removed. Each paper keeps only one reason for exclusion.
- Once you start screening, “Status” in the ZotMax side panel has a line “Screening: …” with Include, Exclude and Maybe buttons.
- Because decisions are tags, you can use Zotero's tag selector to find papers you haven't screened yet. You can also give the tags colours and set them with the number keys. Number keys don't remove the old decision; conflicts are listed in the consistency checks.
- Screening tags don't start an automatic sync. They reach Notion and Obsidian at the next sync.
- Change the reasons for exclusion in Settings → ZotMax → Screening and appraisal → Screening for systematic and scoping reviews. The built-in ones are: Wrong population, Wrong intervention, Wrong outcome, Wrong study design, Conference abstract or no full text, Wrong language, Duplicate publication. If you change a prefix or a reason, old tags are not renamed.

**4. Create the PRISMA flow diagram and evidence table**: right-click the collection → **ZotMax ▸ Create PRISMA Flow Diagram and Evidence Table (Selected Collection)** (or use the ZotMax button or Quick Commands).

You get these files and pages:
- **Obsidian** `Zotero/30 Appraisal and Synthesis/<collection>.md`, with:
  - **PRISMA 2020 counts**: Records identified for each database, Duplicate records removed, Records screened and excluded, Reports sought, not retrieved, assessed and excluded for each reason, and Studies included. The frontmatter has them too (`prisma_identified`, `prisma_included` and so on).
  - A Mermaid **flow diagram**. Boxes that are not fully screened yet have a dashed border.
  - **Consistency check**: for example, a paper excluded at full text without a reason, or a duplicate that still has a screening decision. Each entry links back to Zotero. When “Retraction alerts” is on, an included study that Zotero marks as retracted comes first, with the question how you will handle it. **The counts and your screening tags don't change.**
  - **Evidence table**: study design, sample size, setting/country, population, intervention/comparison, outcomes, evidence level and appraisal, taken from the AI note of each paper. The “Appraisal” column says “Verified”, “In progress” or “AI first pass”, and a line under the table says what an AI filled in: check every cell against the paper. Without an AI note, the cells stay empty and the paper is listed in the consistency check. Retracted studies have ⛔ in front.
- **CSV** `Zotero/30 Appraisal and Synthesis/<collection> evidence table.csv` (UTF-8 with BOM, so Excel shows all characters correctly), with more columns. The last two are “Appraisal status” and “Retraction”.
  - **A table you changed in Excel is not overwritten.** When you create it again, your old file is kept as `<collection> evidence table (kept 2026-12-26).csv` and the new one gets the usual name. Your changes are not copied into the new file. The first time after an upgrade, one extra copy of the old file may be kept.
  - If the CSV is open in Excel, it can't be written, but the note is still updated. Close Excel and create it again.
- Two collections with the same name each get their own note; neither overwrites the other.
- **Notion** (optional): fill in “Notion parent page for PRISMA pages” (if it is empty, the parent page of literature comparisons is used). The same collection always updates the same page.

When you create it again, only the automatic sections and the plugin's own frontmatter are overwritten. “✍️ My notes” is kept.

**Search log reconciliation** (after the consistency check, when “Search log and PRISMA-S” is on): one row for each database.
- The columns “Hits in log” and “Imported in log” are the totals of your formal log entries, including searches with 0 results. “Zotero tags” is the number of papers that really have a `Source/…` tag; papers counted from the Library Catalog field are not included. The table links to the search log note.
- The “Remarks” column describes the situation: the numbers match; they don't match; papers are tagged but the log has no formal entry; the log has numbers but no paper has this source tag; or the log has no numbers. If there are more hits than tags and you didn't fill in the number imported, it only says that perhaps only some were exported. That doesn't count as a mismatch.
- A real mismatch means that imported and tagged differ, that more papers are tagged than there were hits, or that the log has numbers but there are no tags. The consistency check then has one more entry, “The numbers in the search log and the … tags don't match”, with the differences and possible reasons (not everything was exported, the source tag wasn't added on import, the same batch was imported twice, or duplicates were merged or deleted).
- **This is only a reminder.** The PRISMA identification count still comes from the Zotero tags, and which number to report is up to you. If you have no log yet, one line tells you how to start.

**🩺 Search health check** (after the reconciliation): this card lists only objective signals and questions. It gives no grade and never says that your search is complete. Whether to search further is up to you. It looks for these signals:
- 20% or more of the papers have no `Source/` tag: “Can't tell which databases were used”. Add the tags first. (The next check is skipped in this case.)
- Only one database was used. This counts source tags plus formal log entries with the method “database”, including those with 0 results. Google Scholar and “Sources that count as other methods” don't count. How will your methods chapter explain this? Should you also search those of CINAHL, Cochrane, Airiti and PubMed that you haven't searched yet?
- Google Scholar is counted in the databases column. The card only points this out: many schools and journals list it under other methods. To move it to the right-hand column, add its name to “Sources that count as other methods” in the settings, exactly as it is written in the tag (the card tells you what to add).
- An included study was found only through Google Scholar. Its results are hard to reproduce; can you find the study in another database?
- The PICO question card has a meaning/experience (qualitative) question, but CINAHL is neither in the sources nor in the log.
- Three or more included studies are RCTs, but there is no systematic review or guideline (the 6S model says to look at the higher levels first). Only studies with a known design are counted; studies without an AI note are not, and the card says how many were left out.
- There are included studies, but no record of citation searching: no `Source/Citation searching` tag, no citation searching note and nothing in the log.

More about this card:
- Without a search log, it says that the list of databases comes only from the source tags. When there is no signal, it lists what it checked and says that this doesn't mean your search is complete.
- It always ends with “**3 things to take to your librarian or advisor**”, based on PRESS: the synonyms, subject headings, free-text terms and Boolean operators in your search string; which other databases, trial registers and grey literature to search; and your limits, and when and why you stop searching.
- **Your reason to stop searching** goes into the property `search_stop_reason` of this PRISMA note. ZotMax adds an empty one if it is missing. It never fills in or changes your text, and keeps it when you create the note again. The card and the progress report show it. A Notion page only shows what is written in the Obsidian note.
- To turn it off: Settings → ZotMax → Screening and appraisal → Screening for systematic and scoping reviews → “Add a “Search health check” card to the PRISMA note…” (on by default).

**Board layout** (default): at the top there are four number cards: Identification, Title/abstract screening, Full-text assessment and Include. Below them come two cards. “Screening progress” shows how much is decided at each of the two stages, bars for the reasons for exclusion at full text and for the designs and evidence levels of the included studies, and the consistency check. “Searching” has the search log reconciliation and the 🩺 Search health check. The flow diagram stays open; the counts and the evidence table are in sections you can fold. The Notion page keeps its usual layout, and also has the reconciliation and the health check.

**Please note**
- A paper has only one set of tags in Zotero. If it is in two review projects, they share the screening decisions. If you need separate decisions, use separate libraries (for example, a group library).
- The flow diagram is the version for new systematic reviews. `Source/Citation searching`, `Source/Websites` and `Source/Organisations` (you can change them in “Sources that count as other methods”) go to the “Other methods” column on the right. For these papers you can give a full-text decision straight away without a warning. If some of them are duplicates or excluded by title/abstract, there is an extra box “Records excluded” so that the numbers add up. The PRISMA template doesn't have this box; you can delete it.
- The plugin can't tell when several reports belong to one study, so “Studies included” and “Reports of included studies” show the same number. Change it by hand if you need to.
- The counts come from the tags. Compare them with the consistency check before you submit.

## Retraction alerts

A retracted study should not get into your review without your knowing it. Zotero itself checks your library against the Retraction Watch data, and ZotMax shows the result where you work. ZotMax doesn't go online or call an AI for this. The switch “Retraction alerts” is on by default.

- **Literature note**: a red notice “⛔ This paper has been retracted (Retraction Watch, date)” appears at the top of the Obsidian note, below the navigation line and above “Key points”. It gives the reason for retraction and links to the retraction notice (DOI, PubMed), and asks: “How will you handle this paper in your review? Read the retraction notice before you cite or include it. If it is already included, write in your PRISMA note what you did (e.g. excluded it, ran a sensitivity analysis, or kept it and why).” The frontmatter gets `retraction: retracted` and `retraction_date`. Notes of papers that are not retracted don't change at all. Notion pages show no mark for now.
- **Where you see ⛔**: in the PICO table (Markdown, and the table you can paste into Word; the CSV has an extra “Retraction” column), in GRADE (the study list and the appraisal of the included studies; the risk of bias hint also asks “Should this paper still count towards this outcome?”), in the appraisal summary and in the PRISMA evidence table (its CSV has a “Retraction” column too).
- **PRISMA consistency check**: if an included study is marked as retracted, it comes first: “An included study is marked as retracted in Zotero: how will you handle it in your review?”. The PRISMA counts don't change.
- **Research dashboard**: “Data to complete” lists retracted papers first, marked “⛔ Retracted”. “How to fix these” tells you to open the note and read the retraction notice at the top. On the planet, “Read and cite first” and “This week's quests” never pick a retracted paper.
- **Notes you have already synced**: when Zotero finds a retraction (or you hide a retraction mark in Zotero), ZotMax updates the Obsidian notes of those papers automatically, about 90 seconds after Zotero starts and about 30 seconds after Zotero updates its retraction data.
  - It only changes the properties and the notice that ZotMax manages, and doesn't call an AI.
  - It creates no new notes, and only writes to a note that certainly belongs to the paper (it checks `zotero_key`). If writing fails, it tries again next time.
  - To turn this off, go to Settings → ZotMax → Screening and appraisal → Retraction alerts and untick “When Zotero finds that a synced paper was retracted…”. The notice then appears only the next time you sync.
- **If you turn the switch off**: nothing new is marked, and notices already in your notes are removed at the next sync. If you turn it on again, the automatic update marks the synced notes of retracted papers again.
- **Limits**: the data is Zotero's retraction data, which only recognises items with a DOI or PMID (most papers from Airiti and most theses can't be found): **no mark does not mean no problem**. Settings → ZotMax → Screening and appraisal → Retraction alerts shows whether ZotMax can read this data. If you see “⚠️ No retraction data”, this version of Zotero doesn't provide it, and ZotMax can't mark retracted studies.
- ZotMax **doesn't delete items or change screening tags**. Whether you exclude the paper, run a sensitivity analysis, or keep it and explain why is your decision. ZotMax doesn't check PubMed or OpenAlex for retractions yet, and there is no Notion column for them.
