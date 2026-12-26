# 3 Daily new papers: topic search bot, PubMed watch and auto-classification

[User guide](README.md) › 3 Daily new papers

**In short**: once your topic is fixed, ZotMax can search PubMed for you every day and look for new studies citing your core papers every week. It ranks what it finds against your PICO and gives its reasons. **Only papers you tick are imported**, and no AI is used. This stage runs alongside the others: on the project page it is 🔄 Ongoing and never “Done”. Two tidying jobs are here too: checking the data of imported Chinese-language papers, and (optional) auto-classification.

## Where the commands are

| Command | 🎓 Thesis (graduate student) | 🩺 Clinical EBP report | ⚙️ Complete | Right-click, ZotMax ▸ |
|---|---|---|---|---|
| Topic search bot: search now, import ticked papers, set up or edit | 3 Daily new papers › New papers inbox ▸ | — | 3 Daily new papers | collection |
| Check for New Papers (PubMed Watch) | New papers inbox ▸ (once switched on) | — | 3 Daily new papers | — |
| Check Chinese Item Data (Selected Items or Collection)… | 3 Daily new papers | 3 Daily new papers | 3 Daily new papers | items, collection |
| Auto-classify Items (Selected Items or Collection)…, Undo Last Classification | — | — | 3 Daily new papers | items, collection |

“—” in an identity's column means that the feature is off by default for that identity. Once you turn it on, it appears under “More…”. Quick Commands (`Ctrl+Shift+P`, macOS `⇧⌘P`) finds every command, whatever your identity. The “3 Daily new papers” card on the project page also has the buttons “Go through the n papers to review” and “Set up a daily PubMed bot”.

## Switches

| Switch | 🎓 | 🩺 | ⚙️ | Notes |
|---|:-:|:-:|:-:|---|
| Topic search bot | ✅ | — | ✅ | Connects to PubMed and OpenAlex; no AI |
| ↳ PubMed watch | — | — | ✅ | Watches you have saved keep working; for a new topic, use the bot |
| Chinese record check | ✅ | ✅ | ✅ | No network, no AI |
| Auto-classification | — | — | ✅ | Optional |
| ↳ AI topic classification | — | — | ✅ | Optional · AI · paid |

**Without Obsidian**: the bot's list of papers to review is a Markdown file in your notes folder. With a plain folder, you tick papers in ZotMax's **Checklist** window (you don't have to edit `- [ ]` yourself). If you have no notes folder at all, ZotMax asks you to choose one when you set up a bot, and the card on the project page says “The bot's list needs a notes folder”. The Chinese record check and auto-classification only change Zotero, so they need no notes folder.

## Example (made-up data)

Mei's collection “Falls in older adults” already has a PICO question card:

1. On the project page, under “3 Daily new papers”, she clicks **Set up a daily PubMed bot**. The search string is filled in from the question card, and she chooses 3 core papers.
2. The next morning the bot has found 9 new papers and ranked them against her PICO: 2 with ⭐⭐⭐, 4 with ⭐⭐ and 3 with ⭐. Each one has its reasons (e.g. P and I both match; RCT).
3. The project page shows “Go through the 9 papers to review (⭐⭐⭐ 2)”. She clicks it, ticks 3 papers in the Checklist window and clicks “Import 3 Ticked Papers”. The others don't enter her library.
4. She has turned on auto-classification and runs **Auto-classify Items (Selected Items or Collection)…**. She ticks the suggestions she agrees with, so the 3 papers also go into the sub-collections for their study designs (she can undo this).

## Tips

- The bot uses no AI. The score only sorts the list; you decide what to read. If the collection has a GRADE table, new systematic reviews and RCTs that may affect it are marked “🔔” and listed first.
- “Only Save the Ticks” in the Checklist window keeps your ticks so that you can import another day.
- Auto-classification only creates sub-collections and adds papers to them. It never takes papers out or changes your own collections. If you don't like the result, use “Undo Last Classification”.

## At a glance

- **Topic search bot** (on by default for 🎓 and ⚙️; toolbar, “3 Daily new papers” → “New papers inbox ▸”): turns your topic into your own search bot. Save a search string (taken from the PICO question card by default) and a few core papers. The bot searches PubMed every day and looks for new studies citing the core papers every week. It scores them against your PICO, writes the reasons, and lists them as a checklist in Obsidian. **Only papers you tick are imported**, and no AI is used. If the collection has a GRADE table, new systematic reviews and RCTs that may affect it are marked “🔔” and listed first. → right-click a collection → **ZotMax ▸ Topic Search Bot: Set Up or Edit (Selected Collection)…**

- **PubMed watch** (on by default only for ⚙️ Complete; its switch is under the topic search bot): save a PubMed search string (with MeSH if you like). By hand or on a schedule, new papers are imported into a collection with Zotero's own importer, without duplicates, and listed in a daily note in Obsidian. After “Test the Search” you get a “Search string check” (only for search strings you wrote or edited) and “Add to the Search Log”. → ZotMax button, “3 Daily new papers” → “New papers inbox ▸”, or Quick Commands → **Check for New Papers (PubMed Watch)**; settings in Settings → ZotMax → Find literature → PubMed watch

- **Chinese record check**: finds errors in the data of Chinese-language papers imported from Taiwan's databases. If you only cite papers in English, you don't need it. See [Chinese paper clean-up](#chinese-paper-clean-up).

- **Auto-classification**: suggests Zotero sub-collections for your papers (e.g. `Auto-classified/Study design/RCT`) by study design and evidence level, by topics you list, by rules you write and by PICO. Each suggestion shows its source and how confident it is. Nothing is written to Zotero until you tick suggestions and click “Apply”. It only creates sub-collections and adds papers; it never takes papers out or changes your own collections. ZotMax button or Quick Commands → **Undo Last Classification** takes back a whole run. Judging topics needs an AI (switch “AI topic classification”). This feature is optional and on by default only for ⚙️ Complete. → toolbar, “3 Daily new papers” (🎓 and 🩺: under “More…”); right-click items or a collection; Settings → ZotMax → Organise → Auto-classification

## Topic search bot

Use it once your topic is fixed, e.g. for a Zotero collection “Falls” with studies you have read and included. The bot keeps looking for new papers. It only finds and ranks them; whether to read or include a paper is your decision.

**1. Set it up**: right-click the topic's collection → **ZotMax ▸ Topic Search Bot: Set Up or Edit (Selected Collection)…** (or Quick Commands, or toolbar “New papers inbox ▸”).
- **Search string**: if the collection has a PICO question card, its English search string is filled in, and you can edit it. “Test the Search” shows how many papers match and how many were added in the last 30 days. Check the headings in the MeSH Database. Below the test there is the same “Search string check” as in the PubMed watch. If the question card's search string hasn't been edited, it only says “ZotMax generated this search string, so it isn't checked”; search strings you wrote or edited are checked. The remark on the number of hits depends on the question type of the card. “Add to the Search Log” next to it records this test in the collection's log.
- **Core papers** (at most 15): papers included at full text are ticked by default; if there are none, papers with the status Read or Cited. They need a DOI or PMID.
- **Exclusion terms** (optional): e.g. `children, pediatric, animal`. Papers with these words in the title or abstract lose 40 points and move down the list (they aren't deleted), and the reasons say which word it was. Whole words are compared, plurals included (rat doesn't match rate). A `*` at the end covers every word that starts that way (`child*` covers children and childhood).
- **Sources**: PubMed (once a day) and new studies citing the core papers (OpenAlex, once a week). With “Save and Search Now”, the first search looks back 30 days.
- **Queue ticked papers for AI notes after the import** (off by default): after you import ticked papers, ZotMax makes AI notes for them with the provider in Settings → ZotMax → AI, and syncs them. This works like a normal sync: with many papers you confirm the cost first, and an AI website can't do it automatically. The papers still come from PubMed or OpenAlex; the AI only writes the notes. If you set up the bot in the [research topic wizard](1-question.md#research-topic-wizard), your choice in its step 5 is used.

**2. How papers are ranked** (0–100 points, by fixed rules, no AI; every paper shows its reasons):
- Topic terms in the title or abstract: P, I, C and O from the PICO question card (the intervention weighs most, and a match in the title counts more). Without a question card, each AND concept of the search string is used. There are extra points if every concept is present.
- Study design: clinical guidelines and systematic reviews/meta-analyses rank above RCTs, and RCTs above other clinical trials, observational studies and qualitative studies. PubMed's publication type comes first; without one, the words in the title and abstract are used.
- **Clinical guidelines** get the same points as systematic reviews but are listed before them, and come first in the “Study design” chart. A paper counts as a guideline by its publication type (Practice Guideline, Guideline, consensus conference) or by its title (clinical practice guideline, guidelines for, consensus statement, position statement). Only the title is checked for these words, so an RCT whose abstract says “according to guidelines” is still an RCT. If the title also names an original study design (randomized, cohort, qualitative…), that design counts. To leave out this level, go to Settings → ZotMax → Find literature → Topic search bot and untick “Add “Clinical guidelines” as a level of study design…”.
- How many of your core papers it cites, and whether it was published within the last year.
- Papers with exclusion terms lose 40 points.
- ⭐⭐⭐ is 60 points or more, ⭐⭐ is 35 or more, and ⭐ is the rest. The score only sorts the list. It says nothing about quality; you still have to appraise the paper.

**3. The list**: `Zotero/50 New papers/<collection> Search bot.md`. The board version starts with the cards of “This search”: new candidates, highly relevant papers, papers to review, and the distribution of scores and study designs. Below is the **To review** checklist: ticked papers first, then those marked 🔔, then the rest by score. Each line has the score, the reasons, the source (PubMed or Cited by) and links to the DOI and PubMed. It ends with `｜Listed YYYY-MM-DD`, the day it was added. A new search only adds new papers; your ticks and your notes outside the list are kept. Papers already in your library aren't listed.
- 🔔 **May affect GRADE** (on by default; needs the feature “GRADE certainty of evidence”): if the collection has a GRADE table, a new candidate that meets all the conditions below is marked after its title, e.g. “🔔 May affect GRADE: fall rate (matched falls)”. It is listed after the ticked papers and before the others, and the board gets one more card with the number of these papers. The conditions:
  - it is a systematic review or RCT (clinical guidelines and observational studies aren't marked);
  - its title or abstract matches the P and the I of the PICO question card (with only a search string and no card, nothing is marked);
  - its title, abstract or MeSH matches an English term for one of your outcomes. These terms come from the outcome's name, the synonym list, and the English terms, Entry Terms and MeSH ticked for O in the card's search terms. If an outcome can't be matched, for example because its name isn't in English, the notes on the list say so: add a line with its English term in Settings → ZotMax → Organise → Synonym list. Single words found in almost every abstract (quality, rate, score) don't count, terms of up to 3 letters (LOS, QoL) must match as whole words, and terms that are the same as P or I don't count.

  The mark always says “may”. It only reminds you to read the paper first; then decide whether to update GRADE. To turn it off, go to Settings → ZotMax → Find literature → Topic search bot and untick “If the collection has a GRADE table, mark new systematic reviews and RCTs…”.
- 🗂️ **Expired** (off by default): in Settings → ZotMax → Find literature → Topic search bot, tick “Move candidates you haven't dealt with for 4 weeks into a folded “Expired” section” (1–52 weeks). At the next search, candidates listed for longer than that, not ticked and without 🔔, move to “Expired (n papers)” below To review and no longer count as to review. **They are not deleted**, and ticking them there still imports them. To put them all back: right-click the collection → **ZotMax ▸ Topic Search Bot: Set Up or Edit (Selected Collection)…** → “Put n Expired Papers Back into To Review”. The list is refreshed without searching PubMed or OpenAlex, and the weeks are counted again from that day.
- **Chinese-language papers**: Airiti and Taiwan's thesis database have no API, so the bot can't search them. If your PICO question card has Chinese terms, a “Chinese literature” row above the list gives links for searching them yourself. Without Chinese terms, the row doesn't appear.
- 🏝️ **Which island a paper goes to**: if the topic's collection has at least two sub-collections (e.g. “Exercise”, “Education” and “Medication” under “Falls”), candidates also show “🏝️ Suggested: Exercise (Exercise Therapy, balance)”. ZotMax compares the paper with the Zotero tags (PubMed's MeSH and keywords) and title words of the papers in each sub-collection, and with the interventions and outcomes in their AI notes. Words that occur in only one sub-collection weigh most, and an identical MeSH heading counts double. If there is no clear winner, there is no suggestion. The import puts the paper in that sub-collection. If you disagree, change the name to another sub-collection (e.g. `🏝️ Education`), or delete this part to put the paper in the topic's collection itself. The confirmation window shows how many papers go where.
- **On other pages**: “Go to” on the topic page has “🤖 Search bot (n to review · ⭐⭐⭐ k)”. “Start here” on the home page has the card “🤖 New candidates from the search bot” when there is something to review. “New-paper tracking” in the progress report shows how many papers you imported from the bot in this period and how many are still to review.

**4. Import**: tick papers in Obsidian (`- [x]`) or in ZotMax's **Checklist** window. The window is always used with a plain folder. It also opens when nothing is ticked in Obsidian yet, and when you click “Go through the n papers to review” on the project page. It has one row per paper: title, journal, year, score and reasons. Tick what you want to read and click “Import n Ticked Papers”. “Only Save the Ticks” saves without importing, and “Open the List Note” opens the original list. If you ticked in Obsidian, go back to Zotero and right-click the collection → **ZotMax ▸ Import Checked Topic Search Bot Results**.

ZotMax creates the items in this collection the same way as Zotero's “Add Item(s) by Identifier”. It adds the tags `New papers`, `Watch/<collection>` and the source: `Source/PubMed` or `Source/Citation searching`, which PRISMA counts under databases and “Other methods”. It adds no screening tag and downloads no PDF. Imported lines are marked “✅ Imported” and move to the “Imported” section at the next search. If “Queue ticked papers for AI notes after the import” is on, the confirmation window says so, and the AI notes are made and synced right after the import.

**5. Schedule**: while Zotero is open, ZotMax checks which bots are due 3 minutes after the start and then every hour (PubMed daily, citing papers weekly). If you don't want this, go to Settings → ZotMax → Find literature → Topic search bot and untick “Search automatically while Zotero is open”, then use **Topic Search Bot: Search Now**. From a collection it runs only that topic; from Quick Commands it runs all of them. Every search, automatic or not, leaves “Exploratory” drafts in the collection's search log: one for PubMed (search string, range of Entrez dates searched, number of hits) and one for the citing papers (OpenAlex, recorded as citation searching). They don't go into PRISMA.

**Note**: PubMed is searched by the date a paper was added to PubMed, and at most the newest 200 papers are checked each time. OpenAlex gives the 200 most recently published citing papers per core paper each time. Without an API key it gives no further pages; you can enter a free OpenAlex API key in Settings → ZotMax → Find literature → Citation searching. The bot doesn't search Taiwan's Chinese-language databases; use the links above the list or the quick medical literature search.

## PubMed watch

**1. Set it up**: Settings → ZotMax → Find literature → PubMed watch → “Add Watch”:

| Field | What to enter |
|---|---|
| Name | e.g. “fall prevention”; becomes the tag `Watch/fall prevention` |
| PubMed search string | The same syntax as on the PubMed website, e.g. `("Accidental Falls"[Mesh]) AND nurs*[tiab]`. It's best to work it out on the website first and paste it here |
| Save to Zotero collection | Empty = `📥 New papers/<name>`. You can enter e.g. `Thesis/New papers`; collections that don't exist are created |
| Days to look back at the first check | 30 by default; after that, only papers added since the last check are searched |
| Only papers published from this date on (optional) | e.g. `2020` or `2023/01/01` |

“Test the Search” shows how many papers match, how many were added recently, and how PubMed read your search string (a misspelled MeSH heading gives a warning).

- **Search string check** (setting “Run a “search string check” when I test a search”, on by default): one more block below the result. It **looks only at search strings you wrote or edited**. For one that ZotMax built from MeSH, saved with “Save as a PubMed watch…” in the quick search and not edited, it shows only “ZotMax generated this search string, so it isn't checked; edit it and test again to have it checked.” For the others it lists:
  - at most 3 notes on the structure: unmatched parentheses or quotation marks, AND and OR mixed at the same level, more terms after NOT, a long row of terms with no parentheses and no OR, a field tag PubMed doesn't recognise, or truncation with a stem of fewer than 4 letters. If there are none, it says “No structural reminders.”;
  - “How PubMed reads your search string:”, in plain English: which word was mapped to which MeSH heading, where words with a field tag are searched, which words were skipped or not used, whether a truncation was dropped, and whether a lower-case “and” was treated as a common word;
  - one neutral remark on the number of hits, based on the question type of the PICO question card in the watch's collection. For qualitative questions it reminds you to search CINAHL too; if the collection doesn't exist yet or has no card, the remark is general. It also suggests taking 2–3 papers that must be found and checking whether they are in the results.

  The only button is “I've Edited It, Test Again”, which tests what is now in the search string field. **The check never changes your search string**, and the normal test result still appears above it.
- **Add to the Search Log**: appears after a successful test (when “Search log and PRISMA-S” is on). The form is filled in with PubMed, today's date, your search string, the number of hits, how PubMed read it and the search string actually sent (and the publication date limit, if any). The record goes to the log of the watch's collection, or, if that doesn't exist yet, of the collection selected on the left. You can change everything.
- **NCBI (PubMed) connection**: your email (NCBI asks for a contact address; it is sent only to NCBI) and an NCBI API key (optional; allows 10 requests per second instead of 3; kept in the password manager). The MeSH suggestions use these settings too.
- **Import at most, per watch and check**: 50 papers by default (at most 200). The rest wait in a queue (at most 500) for the next check.
- **Check automatically** (off by default): ZotMax looks about 2 minutes after Zotero starts and then every hour, but searches only if the last check was longer ago than the hours you set (24 by default). Opening and closing Zotero many times a day doesn't repeat the search.
- **Create a daily list of new papers in Obsidian** (on by default) and **After a manual check, generate AI notes for the new papers** (off by default; with more than 5 papers you see the estimated cost first). **Automatic checks never call an AI.**

**2. Check**: ZotMax button or Quick Commands → **Check for New Papers (PubMed Watch)**, or “Check All Now” in the settings. An automatic check shows no progress window and tells you only about new papers or errors. Each check, by hand or automatic, leaves an “Exploratory” draft in the search log (search string, range of Entrez dates searched, number of hits). If the collection doesn't exist yet, the draft goes into the log of “My Library”. These drafts don't go into PRISMA.

**3. The imported papers**:
- Items are created with Zotero's own PubMed importer, as when you enter a PMID with the magic wand. The details are complete, and Extra contains `PMID: …`. No PDF is attached; use Zotero's “Find Full Text” when you need one.
- They get the tags `New papers`, `Watch/<name>` and `Source/PubMed` (PRISMA counts them under PubMed).
- **No duplicates**: papers with the same PMID or DOI as an item in your library are skipped. ZotMax remembers the PMIDs each watch has seen, so papers you moved to the bin don't come back. A paper found by two watches is imported once.
- A paper that fails to import is tried again next time, and given up after 3 failures in a row (the progress window lists the PMID). If a watch has an error, the next check starts again from the same point in time; the other watches go on as usual.

**4. The daily list in Obsidian**: `Zotero/50 New papers/YYYY-MM-DD.md`, one section per watch and one line to tick per paper (title, journal, year, links to Zotero, DOI and PubMed). Checking again on the same day only adds new papers; ticked items and your notes outside the block are kept. The board version (default) has a row of “Today's new papers” cards at the top: how many papers today, from how many watches, how many per watch, and the most frequent journals. The checklist stays open.

**Note**: the search uses the date a paper was added to PubMed (Entrez Date), so older papers that were added late appear too. If you only want recent ones, enter a publication date. Papers are always imported into “My Library”. If you change the search string, the next check still starts from the last one; to look back again, delete the watch and add it anew.

## Chinese paper clean-up

In the plugin this feature is called **Chinese record check**. Chinese-language papers imported from Taiwan's databases (e.g. Airiti) often have errors in their Zotero data: two authors in one field, years in the Taiwan (ROC) calendar, a DOI only in Extra. These errors spoil references in Chinese APA.

- **Do you need it?** Usually not. If you only cite papers in English, leave it as it is. It works only when you run it, uses no network and no AI, and never changes anything by itself.
- **If you do cite Chinese-language papers**: select the items or a collection → **Check Chinese Item Data (Selected Items or Collection)…**. Sure fixes are ticked, those marked “Please check” aren't, and nothing is changed until you click “Apply Ticked Fixes”. **Undo Last Chinese Data Fix** takes back the last run.
- **One case for papers in English**: Airiti and similar databases often mark English articles as Chinese. The check finds these too and suggests the language `en` (not ticked).

All the checks are described on the [Chinese page](../3-inbox.md).

## Auto-classification

**Start**: right-click items or a collection → **ZotMax ▸ Auto-classify Items (Selected Items or Collection)…** (a collection includes its sub-collections), or choose the same command from the ZotMax button or Quick Commands.

**The review window** lists the suggested sub-collections for each paper, with checkboxes. Each suggestion shows its source, how confident it is (High, Moderate or Low) and the reason, for example:
- Rule-based guess, High: The title contains “randomized”
- AI notes, Moderate: evidence level in the AI note; check it against the paper
- Your rule, High: Matches line 2: …

Suggestions with high or moderate confidence and those from your rules are ticked; those with low confidence aren't. At the bottom you see what will happen: “Ticked: N. This makes X new sub-collections and adds Y entries”. Nothing is written to Zotero until you click **Apply**. Cancel (or Esc) changes nothing.

**Where they go**: by default into `Auto-classified` at the top level of your library, with one folder per dimension:

```
Auto-classified/
  Study design/     RCT, Quasi-experimental, Cohort, Case-control, Cross-sectional, Qualitative, Mixed methods,
                    Systematic review & meta-analysis, Scoping review, Guideline, Other design
  Evidence level/   CEBM Level 2, JBI Level 1.c …
  Topics/           the topics you list
  Rules/            the names of your rules
  Population (P)/, Intervention (I)/, Outcome (O)/
```

You can change the name and the place of the parent sub-collection (e.g. under `Thesis/Literature review`; if that isn't found, the window says so and uses the top level). A sub-collection with the same name is used again (upper or lower case doesn't matter). A paper can be in several sub-collections.

**The four dimensions** (you can turn each off in the settings):

- **Study design and evidence level**: if there is an AI note, its structured data is used, at no extra cost. Without one, ZotMax looks for design keywords in the Zotero tags and Extra (e.g. PubMed's Publication Type; MeSH headings “… as Topic” don't count), the title and the abstract, and marks the result “Rule-based guess”. Confidence is high for tags and titles, moderate if the abstract names only one design, and low (not ticked) if it names several. **The evidence level only ever comes from an AI note**; it is never guessed.
- **My topics** (needs “AI topic classification”; costs money): one topic per line. After a colon you can add a description or keywords, e.g. `Fall prevention: falls, fall prevention, hip protector`. The AI sees only the title, the abstract and the one-sentence summary, and judges 10 papers per call. Before anything is sent, you see the number of papers, the number of calls and the estimated cost, and choose “Judge Topics with AI”, “Skip Topics, Show the Rest” or “Cancel Classification”. Topics that aren't on your list are ignored, and you are told. If the switch is off, there is no API key or the AI fails, the top of the window says why, and the other dimensions work as usual.
- **Rules** (no AI; the same result every time): one per line, `sub-collection name = condition`:

  ```
  Falls = title:falls OR tag:falls
  Recent RCTs = year>=2021 AND (title:randomized OR tag:"Randomized Controlled Trial")
  Chinese papers = language:zh
  Not qualitative = NOT (title:qualitative OR abstract:qualitative)
  ```

  - Fields: `title:`, `abstract:`, `journal:` and `author:` match when the field contains the word. `tag:` must be the whole tag; a `*` at the end matches the beginning (`tag:Screening/*`). Also `year>=2020`, `year<2015`, `year=2020`, `year:2018-2022`; `language:zh` (also matches a Chinese title with no language set), `language:en`; `type:journalArticle`, `type:thesis`.
  - Words without a field are looked for in the title and abstract. Put phrases in quotation marks (`"fall prevention"`). Upper or lower case doesn't matter.
  - `NOT` is applied first, then `AND`, then `OR`; if in doubt, add parentheses. Two conditions with nothing between them mean `AND`. Lines starting with `#` are comments.
  - The settings page checks your rules as you type and marks lines with errors, e.g. “Line N: A closing parenthesis ) is missing”. When you run the classification, these lines are skipped and you are told.
- **PICO**: Population (P), Intervention (I) and Outcome (O) from the AI note (split at commas; without outcomes, the measures are used). Different spellings are combined, using the list in Settings → ZotMax → Organise → Synonym list. A term used by only one paper, without a synonym or an existing sub-collection, isn't ticked, so that you don't get lots of tiny sub-collections. Papers without an AI note get no PICO suggestions.

**Undo**: ZotMax button or Quick Commands → **Undo Last Classification** takes the papers added in the last run out of those sub-collections again, and deletes the sub-collections it created that are now empty. If you have put something else in one, it is kept and you are told. Only the last run can be undone. This still works after you turn auto-classification off.
