# 2 Searching: quick search, search log, search validation and citation searching

[User guide](README.md) › 2 Searching

**In short**: you decide the search string. ZotMax takes your terms to the databases and records every search (which database, which day, which search string, how many records; 0 counts too). It then tests the search string with key papers you know it should find, and follows citations backward and forward from your included studies. It never changes your search string and never says that your search is complete.

## Where the commands are

| Command | 🎓 Thesis (graduate student) | 🩺 Clinical EBP report | ⚙️ Complete | Right-click, ZotMax ▸ |
|---|---|---|---|---|
| Quick Medical Literature Search… | 2 Searching › Searching ▸ | 2 Searching | 2 Searching | — |
| Search Medical Databases ▸ | right-click an item, Quick Commands | right-click an item, Quick Commands | 2 Searching | items |
| Search log (current collection)… | 2 Searching › Searching ▸ | 2 Searching | 2 Searching | collection |
| Search validation: benchmark recall (current collection)… | 2 Searching › Searching ▸ | — | 2 Searching | collection |
| Citation searching (selected items, included studies, import of ticked papers) | 2 Searching › Citation searching ▸ | — | 2 Searching | items, collection |

“—” in an identity's column means that the feature is off by default for that identity. Once you turn it on, it appears under “More…”. Quick Commands (`Ctrl+Shift+P`, macOS `⇧⌘P`) finds every command, whatever your identity. “Search Medical Databases ▸” has a submenu, so it isn't listed under “More…”: right-click an item or use Quick Commands.

## Switches

| Switch | 🎓 | 🩺 | ⚙️ | Notes |
|---|:-:|:-:|:-:|---|
| Medical database search links | ✅ | ✅ | ✅ | Online (it only opens database addresses in your browser) |
| ↳ Search log and PRISMA-S | ✅ | ✅ | ✅ | You enter the numbers; no network, no AI |
| ↳ Search validation | ✅ | — | ✅ | Connects to PubMed; no AI |
| Citation searching | ✅ | — | ✅ | Connects to OpenAlex |

**Without Obsidian**: the search log is kept in your Zotero folder, so it needs no notes folder. Its Markdown copy, the search validation note and the citation searching candidates are files, so ZotMax asks which folder to use the first time. You tick citation searching candidates in ZotMax's **Checklist** window; you don't have to edit `- [ ]` yourself.

## Example (made-up data)

Mei has finished her PICO question card:

1. ZotMax button → “2 Searching” → Searching ▸ **Quick Medical Literature Search…**. She enters the search string from her question card and finds 486 records in PubMed. Back in Zotero, she opens **Search log (current collection)…** and records a “Formal” search: PubMed, 2026-11-20, the search string, 486 hits.
2. She adapts the search string for CINAHL (212 records) and Airiti (37 records), and records both. On the project page, “2 Searching” turns ✅ (at least 1 formal search and at least 2 databases).
3. She knows 6 key studies that the search must find, and uses **Search validation** to test her PubMed search string: “Found 5/6”. The missed paper uses the words postural balance. She decides to add them to her search string; that decision is hers.
4. After screening, 14 papers are included at full text. She uses **Citation Searching: Included Studies in Selected Collection** to look backward and forward, gets 58 candidates, and ticks and imports 4. They count under “Other methods” in PRISMA.

## Tips

- Record trial searches too, as “Exploratory”. PRISMA counts only “Formal” ones. Record searches with 0 results as well: PRISMA-S needs them.
- Recall is relative. It only tells you whether the papers you chose were found, not whether your search is complete.
- Each citation search is recorded as round n. If a note says “possibly saturated”, that is only a signal. You decide whether to do another round.

## At a glance

- **Quick medical literature search**: 24 built-in databases, such as PubMed, Cochrane, CINAHL, Embase and Google Scholar, and Taiwan's Chinese-language databases. You can add your own and set your university's EZproxy. You find it in four places:
  - right-click an item → **ZotMax ▸ Search Medical Databases** (this paper, Similar Articles (PubMed));
  - the search links and PICO search links in the right-hand panel;
  - “🔎 Search further” in your notes (this paper, MeSH, PICO search string);
  - ZotMax button or Quick Commands → **Quick Medical Literature Search…** (type keywords; English ones get MeSH suggestions).

  After you open a database whose number of hits ZotMax can't see (CINAHL, Cochrane, guideline websites, Chinese-language databases and others), a “📝 Log this search” button appears for the search log. The search string is still yours to decide. → Settings → ZotMax → Find literature → Quick medical literature search

- **Search log and PRISMA-S** (on by default for all three identities; listed under Medical database search links in “Features”): one log per research project (collection). It records the database, the day, the search string and the number of hits, including 0. The PRISMA note shows the numbers in the log next to those from your source tags, and you can export a PRISMA-S draft; what the log doesn't know is marked “To fill in”. You enter the numbers; ZotMax only prefills what it knows for sure. No network, no AI. → right-click a collection → **ZotMax ▸ Search log (current collection)…**

- **Search validation** (on by default for 🎓 and ⚙️; connects to PubMed; listed under Medical database search links in “Features”): takes “benchmark papers” that you are sure should be found and checks how many of them a PubMed search string finds, e.g. “Found 7/9”. It lists the missed papers with their MeSH and asks whether you want to add terms. Recall is relative: it only covers these papers. ZotMax doesn't change your search string. → right-click a collection → **ZotMax ▸ Search validation: benchmark recall (current collection)…**

- **Citation searching** (on by default for 🎓 and ⚙️): starts from your included studies and uses [OpenAlex](https://openalex.org) (free; API key optional) to look backward at their references and forward at the papers citing them. Duplicates are removed, and the results become a checklist in Obsidian and a CSV. **It only lists candidates and imports nothing by itself**; you import the ones you tick with one command. Each run is recorded as round n, and the next round can start from the newly included studies only. → toolbar, “2 Searching” → “Citation searching ▸”, or right-click a collection → ZotMax ▸

- **Search on the web**: [bobyu89.github.io/ZotMax/search.html](https://bobyu89.github.io/ZotMax/search.html) works without Zotero and on a phone. It has a PICO search string builder and a check for a search string you have edited. The page is in Chinese.

## Quick medical literature search

**1. Right-click an item → ZotMax ▸ Search Medical Databases**: finds the record of this paper in each database.
- PubMed: opens the paper directly if there is a PMID (`PMID: …` in Extra), otherwise uses the DOI. Without either, it searches each word of the title (`Hospital[ti] AND nurse[ti] …`, at most 10 words). It doesn't put the whole title in quotation marks: PubMed only compares a quoted phrase with its phrase index, and in our tests that didn't find the paper.
- Europe PMC uses the PMID, DOI or title; CINAHL uses `TI "title"`; the others use the title in quotation marks. With a PMID there is one more entry, **Similar Articles (PubMed)**.
- The menu lists only the first 8 databases (you can change this). The others are under “**More Databases…**”, where you can open several in a row. For a paper with a Chinese title, only Chinese-language and multi-language databases are listed.

**2. Right-hand panel**: “Search further” in the ZotMax panel has a row of search links. If the paper has an AI note with a PICO, the next row has **PICO search links** (PubMed, CINAHL, Google Scholar) and “Copy Search String”. After you open a database whose number of hits ZotMax can't see (e.g. CINAHL), “📝 Log this search: <database>” appears at the end of that row, for the last database you opened. The form of the search log opens only when you click it; it never pops up by itself.

**3. “🔎 Search further” in your notes** (a folded block, also in Notion):
- this paper and similar articles;
- **MeSH**: the MeSH tags imported from PubMed, linked to the MeSH Database and to a `"heading"[Mesh]` search. Check tags such as `Humans` and `Aged` are skipped;
- **PICO search string**: `P AND I AND O`, with OR between several terms in the same field. You can include C in the settings. The search string takes only English terms from the AI note. If a field has none, the note says so, so that you can add them, and a second version with the original words links to Google Scholar.

**4. ZotMax button or Quick Commands → Quick Medical Literature Search…**: type keywords, with commas between concepts (e.g. `fall prevention, older adults`), and choose a database to open. You come back to the list afterwards.
- **English keywords**: ZotMax first asks NCBI for MeSH suggestions. For example, `falls, older adults` becomes `("Accidental Falls"[Mesh] OR falls[tiab]) AND ("Frail Elderly"[Mesh] OR "Aged"[Mesh] OR "older adults"[tiab])`. You can use “Copy PubMed search string (MeSH)” or “**Save as a PubMed watch…**”. If no MeSH is found, your own keywords are used.
- **Chinese keywords**: Taiwan's Chinese-language databases are listed first.
- **📝 Log this search**: this is offered after you open a Chinese-language database, CINAHL, Cochrane, Embase, JBI, Google Scholar, TRIP, a guideline website, a trial register, a database where only the home page can be opened, or one of your own databases. When you come back, the first entry in the list is “📝 Log this search: <database> (just opened)”. The database, date and search terms are filled in; you enter the number of hits. It isn't offered for PubMed, MeSH, Europe PMC, Semantic Scholar and UpToDate (for PubMed, record the number with “Test the Search”). You can turn the button off in Settings → ZotMax → Find literature → Search log.
- MeSH suggestions are only a starting point. Check the Scope Note and the tree structure in the MeSH Database. A phrase of “topic + purpose” (`fall prevention`) often finds nothing; the core term (`falls`) leads to `Accidental Falls`.

**Examples**
- For an evidence-based report: `pressure injury, repositioning` → open PubMed first (MeSH search string), then Cochrane, CINAHL and TRIP, and finally save it as a PubMed watch.
- For a database without a search address, such as Embase: choose it and paste your terms on the page that opens (Ctrl+V/⌘V).
- When you read a good study: open “🔎 Search further” in its note → click the PubMed link of the PICO search string or “Similar articles”.

### Settings, EZproxy and your own databases

Everything here is in Settings → ZotMax → Find literature → Quick medical literature search.

- **Database order**: IDs separated by commas, e.g. `pubmed, cinahl, cochrane, scholar`. **IDs of databases to hide**: e.g. `embase, uptodate`. All IDs and their status are listed below these settings.
- **Your own databases** (a JSON array): `name`, `url` (`{q}` is replaced with the search terms; an address without `{q}` is opened and the terms are copied) and `needsAccess` (the proxy is used only if this is `true`). Optional: `id` (use a built-in ID to change that database), `query` (a frame around the search terms, e.g. `"{q} AND nursing"`), `find: true` (use it to look up a paper too) and `lang` (`zh`/`en`/`any`).

  ```json
  [
    { "name": "University library", "url": "https://<your library catalogue>/search?q={q}", "needsAccess": false },
    { "id": "cinahl", "url": "https://search.ebscohost.com/login.aspx?direct=true&db=ccm&bquery={q}&type=1&site=ehost-live" }
  ]
  ```

- **Library proxy prefix (EZproxy)**: once you fill this in, **only databases that need your institution's access** (CINAHL, Embase, JBI, UpToDate and your own databases with `needsAccess: true`) open through the proxy, so you can log in with your university account off campus. Put exceptions in “IDs of databases that don't use the proxy”. The prefix is usually `https://<proxy server>/login?url=` (`…?qurl=` and prefixes with `{url}` work too). To find it:
  1. Look for the “Off-campus access” or “Remote access” page on your library's website.
  2. Or, off campus, open a database from the library's list of databases and look at the address bar. In `https://xxx.yyy.edu.tw/login?url=https://search.ebscohost.com/…`, the prefix is `https://xxx.yyy.edu.tw/login?url=`.
  3. If your university uses a VPN or OpenAthens (no `login?url=` in the address), leave it empty; with a VPN, just connect first. If you aren't sure, ask the library.
- Others: how many databases the right-click menu lists (1–8), the search links in the right-hand panel, “🔎 Search further” in notes, whether PICO search strings include the comparison (C; off by default, because C is often “usual care” and adding it misses many papers), and MeSH suggestions (on by default; when off, ZotMax doesn't contact NCBI for them).

### Database list

GitHub Actions tests the addresses with real connections once a week (`.github/workflows/link-check.yml`).

“CI check 2026-10-08”:
- **OK**: a page of results opens (or the home page, for databases where only that can be opened).
- **login needed**: leads to the login page of a subscription database. This is expected; you get in on campus or through EZproxy.
- **blocked**: the website turns away automatic connections from cloud servers. In a normal browser it usually works.

“URL format”:
- **tested: takes the search terms**
- **common public URL format** (the test was blocked)
- **URL format from library guides** (EBSCO's official direct link)
- **opens the home page and copies the search terms** (there is no public search address; just paste)

| ID | Database | Institutional access needed | URL format | CI check 2026-10-08 | Search address |
|---|---|---|---|---|---|
| `pubmed` | PubMed (sorted by Best Match by default) | No | tested: takes the search terms | OK | `https://pubmed.ncbi.nlm.nih.gov/?term={q}`; one paper `…/<PMID>/`; similar articles `…/?linkname=pubmed_pubmed&from_uid=<PMID>` |
| `pubmed-cq` | PubMed Clinical Queries | No | tested: takes the search terms | OK | `https://pubmed.ncbi.nlm.nih.gov/clinical/?term={q}` |
| `pubmed-sr` | PubMed systematic reviews | No | tested: takes the search terms | — (not in this check yet) | `https://pubmed.ncbi.nlm.nih.gov/?term=({q}) AND systematic[sb]` |
| `mesh` | MeSH Database | No | tested: takes the search terms | OK | `https://www.ncbi.nlm.nih.gov/mesh/?term={q}` |
| `cochrane` | Cochrane Library | No (some full texts need a subscription) | tested: takes the search terms | OK | `https://www.cochranelibrary.com/search?…searchText={q}` |
| `cinahl` | CINAHL (EBSCOhost) | Yes | URL format from library guides | login needed | `https://search.ebscohost.com/login.aspx?direct=true&db=rzh&bquery={q}&type=1&searchMode=And&site=ehost-live` |
| `embase` | Embase | Yes | opens the home page and copies the search terms | login needed | `https://www.embase.com/` |
| `scholar` | Google Scholar | No | tested: takes the search terms | OK (often blocked) | `https://scholar.google.com/scholar?hl=en&q={q}` |
| `europepmc` | Europe PMC | No | common public URL format | blocked | `https://europepmc.org/search?query={q}` (looking up a paper with `EXT_ID:…`, `DOI:"…"` or `TITLE:"…"` was tested through the API and works) |
| `semantic` | Semantic Scholar | No | common public URL format | blocked | `https://www.semanticscholar.org/search?q={q}` |
| `trip` | TRIP Database | No (Pro features need an account) | tested: takes the search terms | OK | `https://www.tripdatabase.com/Searchresult?criteria={q}` |
| `jbi` | JBI EBP Database (Ovid) | Yes | opens the home page and copies the search terms | login needed | `https://ovidsp.ovid.com/ovidweb.cgi?T=JS&NEWS=N&PAGE=main&D=jbi` |
| `clinicaltrials` | ClinicalTrials.gov | No | tested: takes the search terms | OK | `https://clinicaltrials.gov/search?term={q}` |
| `ictrp` | WHO ICTRP | No | opens the home page and copies the search terms | OK | `https://trialsearch.who.int/` (`?SearchAll=` finds only exact phrases, so it isn't used) |
| `uptodate` | UpToDate | Yes | tested: takes the search terms | OK | `https://www.uptodate.com/contents/search?search={q}` (the list of results needs no login; the articles need a subscription) |
| `airiti` | Airiti Library (華藝線上圖書館; Chinese-language) | No (most full texts need a subscription) | opens the home page and copies the search terms | OK | `https://www.airitilibrary.com/` |
| `ndltd` | Taiwan theses and dissertations, NDLTD (臺灣博碩士論文知識加值系統; mostly Chinese-language) | No | opens the home page and copies the search terms | OK | `https://ndltd.ncl.edu.tw/` |
| `ncl-periodicals` | Taiwan National Central Library periodicals (國家圖書館期刊文獻資訊網; Chinese-language) | No | opens the home page and copies the search terms | blocked (refuses connections from outside Taiwan) | `https://tpl.ncl.edu.tw/` |
| `guideline-pdf` | Google guideline PDFs | No | common public URL format | blocked | `https://www.google.com/search?q={q} guideline filetype:pdf` |
| `tw-gov` | Taiwan MOHW and HPA (衛福部／國健署; Google site search, Chinese-language) | No | common public URL format | blocked | `https://www.google.com/search?q={q} site:mohw.gov.tw OR site:hpa.gov.tw` |
| `nice` | NICE | No | tested: takes the search terms | OK | `https://www.nice.org.uk/search?q={q}` |
| `rnao` | RNAO Best Practice Guidelines (Google site search) | No | common public URL format | — (not in this check yet) | `https://www.google.com/search?q={q} site:rnao.ca/bpg` |
| `gin` | G-I-N International Guidelines Library | No | tested: takes the search terms | — (not in this check yet) | `https://guidelines.ebmportal.com/?q={q}` |
| `cdc` | CDC | No | tested: takes the search terms | OK | `https://search.cdc.gov/search/?query={q}` |

`{q}` stands for the URL-encoded search terms. A link contains only the search terms, never your email, API key or other data.

CINAHL opens CINAHL Plus with Full Text by default (`db=rzh`). If your university has CINAHL Complete, change `cinahl` to `db=ccm` with a database of your own. If your university has moved to the new EBSCO interface, this link may lead to a login page. The safest way is to search once in EBSCO, copy the address with “Share → Permalink”, replace the search terms with `{q}`, and save it as your own database.

## Search log and PRISMA-S

The methods chapter of a systematic review or an evidence-based report must say which databases you searched, on which day, with which search string, and how many records each found (PRISMA 2020, PRISMA-S). The search log keeps this for each research project (a Zotero collection; without a collection, the whole library). ZotMax prefills only what it knows for sure: PubMed's number of hits and how PubMed read your search string, the database you just opened, and which batch of items got a source tag. The other numbers and the reasons are yours to enter.

**1. One record** has: database, platform/interface (e.g. EBSCOhost, Ovid), full search string, date, limits and the reasons for them, number of hits, import file name and number imported, source tag (used to reconcile the numbers), notes, and the method (databases, trial registers, websites, citation searching, contacting authors or experts, other). **Record searches with 0 results too**; PRISMA-S asks for them. Only the database and the date are required. The number of hits must be a number: “12 records” is accepted, “about 50” isn't, and if nothing was found, enter 0.
- **Formal**: goes into the search log reconciliation in the PRISMA note and into the PRISMA-S draft.
- **Exploratory**: trial searches, and what the PubMed watch and the topic search bot leave behind. It is only a record. To use one, click “Make Formal”.

<p align="center"><img src="../../images/en/search-log.png" width="620" alt="The Search log window for Falls prevention: buttons to record a search, export a PRISMA-S draft or a CSV, two formal searches (CINAHL 187 hits, PubMed 412 hits) and no exploratory ones"></p>

**2. Three ways to add a record** (none of them opens a window by itself):
1. After “Test the Search” in the PubMed watch or the topic search bot, click **Add to the Search Log**. PubMed's number of hits, how it read your search string and the search string actually sent are prefilled.
2. After you open a link to a Chinese-language database, CINAHL or grey literature (guideline websites, trial registers), click **📝 Log this search**. It is next to the search links in the right-hand panel, in the list of the quick search, and next to the database buttons of the PICO question card. The database, today's date and the search terms are prefilled.
3. After a batch of items gets a `Source/…` tag (added by you, or by an import from the PubMed watch, the topic search bot or citation searching), the batch waits at the top of the search log window. Click “**Record It**” (source and number imported are prefilled) or “Skip”.

Each run of the PubMed watch and the topic search bot (automatic, or started by you) leaves **only an “Exploratory” draft**: one per search string and day, and the newest 10 are kept for each. Drafts you edited or made formal are not touched, and a day you deleted doesn't come back.

**3. The search log window**: right-click a collection → **ZotMax ▸ Search log (current collection)…** (or toolbar “2 Searching”, or Quick Commands; without a collection you get the log of the whole library). At the top are “Record a Search…”, “Export PRISMA-S Draft”, “Export CSV” and “Open Obsidian Note”, then the batches waiting to be recorded. Below are “Formal”, “Exploratory” and “Deduplication log”. You can edit or delete each record, or change it with “Make Formal” and “Make Exploratory”. This window never changes your Zotero items.

**4. Where it is kept**:
- In `zotero-bridge/search-log/` in your Zotero folder, one file per collection. This works without Obsidian.
- With an Obsidian vault, also as a note: `Zotero/30 Appraisal and Synthesis/Search log/<collection>.md`. It is in a subfolder, so it isn't mistaken for a review project. The board version starts with three number cards (formal searches, exploratory, duplicate finder), then lists the formal searches by database, with each full search string exactly as you ran it in a code block. The exploratory searches, the deduplication log and the PRISMA-S draft are folded.
- The end of the note holds a hidden copy of the data. Another computer that shares this vault can read the log from it. If the file in the Zotero folder is lost or damaged, ZotMax reads the log from the vault or from its own backup, and writes it back the next time you save a record. If the file was damaged, a message says how many entries were restored, and the damaged file is kept next to it, with `damaged` and the date in its name. If there is no backup either, nothing is written and the file isn't touched. **Make changes in the search log window in Zotero.** Regenerating the note overwrites only the automatic block; “✍️ My notes” is kept.
- If a record can't be saved, ZotMax says why and copies the search string you typed, so that you can paste it somewhere else.

**5. Export**:
- **Export PRISMA-S Draft** follows the 16 items of PRISMA-S (Rethlefsen et al., 2021). It fills in only what the log knows. The rest is marked “**To fill in**” with what to add, e.g. several databases searched on one platform, ready-made search filters, peer review with PRESS, or how duplicates were merged. If the log records no limits, that item is also marked, because you should say so when there were none. You get `<collection> PRISMA-S draft.md`, `<collection> PRISMA-S draft.csv` and `<collection> Search log.csv`, and the Markdown is copied to the clipboard. This is a draft: check it yourself before you use it as an appendix.
- **Export CSV** gives only the log (`<collection> Search log.csv`; it opens correctly in Excel).
- The files go into the `Search log/` folder in your vault. Without a vault, they go into the folder for the PICO table, or else into Downloads.

**6. Deduplication log**: every run of “Find and Tag Likely Duplicates” is recorded: the rule, how many records were compared, how many groups were found, how many were marked this time and how many had been marked before. Runs that found nothing or that you cancelled are recorded too. Item 16 of PRISMA-S uses this.

**7. Reconciling with PRISMA**: see “Search log reconciliation” in [4 Screening](4-screen.md#screening-and-prisma). The number of records identified is still the count of your source tags; the log doesn't change it.

**Settings** (Settings → ZotMax → Find literature → Search log, both on by default): “After I open a Chinese database, CINAHL or a grey literature site, show a “📝 Log this search” button” and “Keep an “exploratory” draft each time the topic search bot or the PubMed watch runs automatically”.

## Search validation

Examiners often ask: “Does your search string find the papers it should?” Search validation tests a PubMed search string with “benchmark papers”: known items that you are sure it should find. The result is relative recall (Sampson et al., 2006; PRESS, McGowan et al., 2016).

**1. Open it**: right-click a collection → **ZotMax ▸ Search validation: benchmark recall (current collection)…** (or toolbar “Searching ▸”, or Quick Commands).

**2. Choose a search string**: the list shows the PubMed search strings saved for this collection: formal records in the search log (when “Search log and PRISMA-S” is on), the search string of the topic search bot, and PubMed watches that import into this collection. Or choose “Paste my own…”. You can edit the text in the box. The change applies only to this validation, not to your saved search string.

**3. Choose benchmark papers**: ticked by default are papers included at full text that were **not imported from PubMed** (from citation searching, another database or your advisor). ZotMax sees this from the `Source/` tags. In a group matched by the duplicate finder, one record imported from PubMed is enough to leave the group unticked. The reason: if you validate a search string with papers that it found itself, recall is always 100% and you don't see what was missed. If all your included studies came from PubMed, the window reminds you to tick papers you knew should be found before you searched. Use “Tick All Included at Full Text” and “Untick All”, then add or remove papers yourself.
- Papers without a PMID are ticked too, but listed under “**Can't be checked automatically**” and **not counted in the denominator**. Check yourself in PubMed or the original database whether they can be found.
- “For papers without a PMID, first look up the DOI in PubMed” (on by default; one request per paper, at most 30 papers): if PubMed finds exactly one record, its PMID is used.

**4. The result**:
- In large type “**Found 7/9**”, then “9 benchmark papers: 7 found, 2 missed” (and how many can't be checked automatically, if any lack a PMID) and “This search string currently finds N records in PubMed.” If the search string alone finds 0 records in PubMed, no paper counts as found. (PubMed skips terms it can't find, so otherwise it would look as if everything had been found.)
- **Missed papers**: each one links to PubMed and lists its MeSH, marked as in the search string or not. How PubMed read your search string is compared too. MeSH that the missed papers have but your search string lacks are listed by number of papers (check tags such as Humans and Aged don't count). Then ZotMax asks: “Should any of these terms go into one of the concept blocks of your search string?” That is your decision.
- A folded block “How PubMed read this search string”, and the buttons “Copy Result (Markdown)” and “Validate Again”. If PubMed doesn't accept the search string, you see “PubMed rejected this search string: …”.

**5. Where it is kept**: with an Obsidian vault, in `Zotero/30 Appraisal and Synthesis/Search log/<collection> Search validation.md` (the same subfolder as the search log, so it isn't mistaken for a review project). The note has:
- the latest result and the earlier runs (the last 10);
- **Database overlap (raw numbers)**, if there are at least two databases. Imports of the same paper from different databases are combined with the rules of the duplicate finder. You see each database's records imported, its studies and the studies only it has, and how many studies each pair of databases shares;
- a link to the citation searching rounds, if there are any.

Its properties are `benchmark_found`, `benchmark_total`, `benchmark_unverifiable` and `benchmark_date`. Regenerating overwrites only the automatic block; “✍️ My notes” is kept. Without a vault, the result is only shown and can be copied; it isn't saved.

**What it doesn't do**: it doesn't estimate how many papers are still missing. Capture–recapture assumes that databases are independent samples, but those used in nursing reviews overlap a lot, so the estimate isn't reliable. There is no saturation curve and no stopping rule. It doesn't change your search string, write to the search log or touch the PRISMA note. Recall is relative: it only says how many of your benchmark papers were found. It's best to choose them before you search.

**Settings** (Settings → ZotMax → Find literature → Search validation): “If a benchmark paper has no PMID, look it up in PubMed by DOI first”. PubMed uses the email and API key under “NCBI (PubMed) connection”.

## Citation searching

PRISMA 2020 asks you to report papers found by “other methods”. The most common one is citation searching: you check the references of your included studies (backward) and the papers that cite them (forward).

**1. Search**: once some papers have “Full Text: Include”, right-click the collection → **ZotMax ▸ Citation Searching: Included Studies in Selected Collection** (or toolbar “Citation searching ▸”, or Quick Commands). You can also select a few papers → right-click → **ZotMax ▸ Chase Citations of Selected Items (OpenAlex)**.
- Each study is found by its DOI (or the PMID in Extra). Without either, it is marked “No DOI or PMID, so it can't be looked up”.
- The search runs in the background (at most 5 requests per second) and doesn't block Zotero. The limits are 100 requests per run and 200 papers per study and direction (sorted by times cited). Studies that reach the limit are marked “limit reached”. You can change the limits, or search only backward or only forward, in Settings → ZotMax → Find literature → Citation searching.
- We suggest that you enter your email there. OpenAlex puts requests with an email into its more reliable polite pool. The email is sent only to OpenAlex.
- **OpenAlex API key (optional, free)**: sign up at openalex.org, find the key in your account settings, and paste it in Settings → ZotMax → Find literature → Citation searching. Only with a key does OpenAlex give the second and later pages, so you need one for a complete list of the papers citing a highly cited study. The “Cited by” search of the topic search bot uses it too. The key is kept in Zotero's password manager, like your other API keys. It is sent only to OpenAlex and never written to any log.
- Tested on 2026-10-08: it works without an API key. OpenAlex's answer showed a free allowance of 1,000 requests per day for each IP address. All the query parameters ZotMax uses were tested with real connections.
- Without a key, OpenAlex refuses the second and later pages (error 401, seen in October 2026). The default of 200 papers per study and direction fits on one page, so it isn't affected. If you raise the limit above 200, ZotMax keeps the 200 papers of the first page, marks the study “Partly done: … only the first 200 fetched”, and continues with the other studies.

**2. The candidate list**: `Zotero/30 Appraisal and Synthesis/<collection> Citation searching.md`, and a `.csv` with the same name.
- It has the search results (how many papers were found for each study, and any failures), the **Candidate papers** and a **Full table**. The candidates are the papers not in your library: a checklist with one line per paper, showing which study it came from. Papers found from several studies come first. The full table marks papers “Already in this review” or “Already in library”, matched by DOI, PMID, or title + year.
- Searching again overwrites only the automatic block and keeps your ticks.
- **Board version** (default): at the top are four number cards (Studies searched, Candidate papers, Already in library, Ticked) and “Candidates at a glance” (new papers found backward and forward, and the publication years of the candidates). The candidate list stays open so you can tick; the search results and the full table are folded.

**3. Import the papers you tick**: tick them in Obsidian (`- [x]`) or in ZotMax's **Checklist** window. The window is always used with a plain folder, and also opens when nothing is ticked yet. It has one row per paper. Tick what you want to read and click “Import n Ticked Papers”. “Only Save the Ticks” saves without importing, and “Open the List Note” opens the original list. If you ticked in Obsidian, go back to Zotero and right-click the collection → **ZotMax ▸ Import Checked Citation Searching Results**.

ZotMax creates the items the same way as Zotero's “Add Item(s) by Identifier” (DOI/PMID) and adds the tag `Source/Citation searching`. It **adds no screening tag** and downloads no PDF. Imported lines are marked “✅ Imported”. Candidates without a DOI or PMID have no checkbox; add them by hand.

**4. Screening and PRISMA**: screen the imported papers as usual. `Source/Citation searching` is counted in the “Other methods” column on the right of the PRISMA diagram. For papers from websites or organisations, add the tag `Source/Websites` or `Source/Organisations` yourself.

**5. Rounds** (on by default): each citation search of a collection is recorded as “Round n”.
- Round 1 uses all studies included at full text. From round 2 on, ZotMax first tells you “Citation searching, round n: k newly included since the last round (m included at full text in total; u already used as seeds in earlier rounds).” Choose “Use the k Newly Included” or “Search All m Again”. If nothing was newly included, you can only choose “Search All m Again” or “Cancel”. If the last round's list still has ticked papers that you haven't imported, you are reminded here: after the search, the list is replaced by the new round's, while the CSV of the last round is kept.
- If you select a collection and use “Chase Citations of Selected Items (OpenAlex)”, that is a round too, and its seeds are marked “(selected items)”.
- The note gets a “Rounds” table: round, date, direction, seeds, candidates, imported, newly included, to screen. Each round is also saved as `<collection> Citation searching round n.csv`. When you import ticked papers, they are counted under “Imported” in the latest round.
- If the latest rounds brought no newly included studies, and everything imported has been screened, the note and the window say “possibly saturated”. **This is only a signal, not a stopping rule.** A round that has just run and still has new candidates you haven't looked at doesn't count. You decide whether to do another round, and you can write your reason in the property `search_stop_reason` of the PRISMA note.
- The properties are `chase_round` (latest round) and `chase_rounds_no_new` (how many rounds in a row brought nothing new). The record of the rounds is hidden data in the automatic block of the note, and a new search carries it over. If you delete the markers of the automatic block, you start again from round 1.
- If you don't want rounds: Settings → ZotMax → Find literature → Citation searching, untick “Keep track of citation searching rounds…”.

**Note**: OpenAlex's data is not complete, especially for older papers and Chinese-language journals. Check the reference lists in the papers themselves too.

## Quick search on the web

[bobyu89.github.io/ZotMax/search.html](https://bobyu89.github.io/ZotMax/search.html): type your search terms once and click a database to open it in a new tab. **The page is in Chinese only.** If you don't read Chinese, use the quick search in the plugin, which is in English. The Chinese button names are given here in case you want to try it.

- **Open all** (「全部開啟」) opens a whole group at once: common for nursing evidence, free resources, Chinese-language papers, clinical guidelines, or trial registers.
- **PICO search string builder** (「PICO 檢索式產生器」): enter synonyms and MeSH for P, I, C (optional) and O. You get a PubMed version (`[tiab]`/`[Mesh]`; you can add publication years, language, RCT/systematic review/guideline, and leave out animal-only studies), a CINAHL version (`TI`/`AB`/`MH "…+"`) and a general version. Copy it with one click or run it in PubMed (「在 PubMed 執行」).
- **Hints under the PICO fields**: one line of text, e.g. that there is MeSH but no free-text term (new papers that don't have MeSH yet would be missed), or that you could use truncation (nurs* finds both nurse and nursing). There are no hints for C if it isn't in the search string.
- **Check a search string you edited** (「檢查我改過的檢索式」, a folded block below the builder): paste a PubMed search string you wrote or edited and click 「檢查」 (Check). You get at most 3 notes on its structure (unmatched parentheses or quotation marks, AND and OR mixed at the same level, the position of NOT…), or a line saying there are none. After the first check, the button changes to 「我改好了，再測一次」 (I've edited it, test again). It looks only at the structure. It **doesn't change your search string or connect to PubMed**. To see how PubMed reads it, use “Test the Search” in the plugin.
- **Chinese search terms**: the Chinese-language databases come first, and the page suggests English keywords for common nursing terms (a word list, not a translation).
- **Off-campus access (EZproxy)** (「校外連線（EZproxy）」): enter your university's prefix, and the 🔒 databases that need access (CINAHL, Embase, JBI EBP, UpToDate) open through your university's login.
- **Saved searches** (「已存檢索」): kept in the browser on this device; you can export and import them as JSON. If a private window can't save them, the page tells you.
- The page doesn't send your search terms to any server of its own; they only go to the databases you open.

| Group | Database | Status | CI check 2026-10-08 | Access |
|---|---|---|---|---|
| English-language databases | PubMed, MeSH Database | confirmed | OK | free |
| | Google Scholar | confirmed | OK (often blocked) | free |
| | Europe PMC, Semantic Scholar | confirmed | blocked | free |
| | CINAHL (direct link with `db=rzh`, as in the plugin) | assumed | login needed | institutional access needed |
| | Embase | home page | login needed | institutional access needed |
| Evidence and guidelines | Cochrane Library | confirmed | OK | abstracts free, full text by subscription |
| | TRIP Database, NICE, CDC | confirmed | OK | free |
| | UpToDate | confirmed | OK (no login for the list of results) | institutional access needed |
| | Google guideline PDFs | confirmed | blocked | free |
| | JBI EBP Database (Ovid) | home page | login needed | institutional access needed |
| Chinese-language databases | Airiti Library | home page | OK | abstracts free, full text by subscription |
| | Taiwan theses and dissertations, NDLTD | home page | OK | free |
| | Taiwan National Central Library periodicals | home page | blocked (refuses connections from outside Taiwan) | free |
| Trial registers | ClinicalTrials.gov | confirmed | OK | free |
| | WHO ICTRP | home page | OK | free |

**Confirmed** (「確定」): the link takes your search terms. **Assumed** (「推測」): you must log in first, so the results page couldn't be tested; the terms are also copied when you open it. **Home page** (「首頁」): there is no reliable search address, so the home page opens and the terms are copied. The full addresses are at the bottom of the page. If a link doesn't open or doesn't take your terms, please report it under [Issues](https://github.com/bobyu89/ZotMax/issues).
