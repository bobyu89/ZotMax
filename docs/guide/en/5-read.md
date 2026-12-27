# 5 Reading and appraisal: sync, AI notes, appraisal, GRADE and statistics

[User guide](README.md) › 5 Reading and appraisal

**In short**: syncing puts each paper's bibliographic details, PDF highlights, your notes and your appraisal into one note that you can read in 10 seconds (in Obsidian, a plain folder or Notion). If you want, an AI writes a study note first. It is a **draft**: check every number against the paper. In the appraisal form you go through CASP or JBI item by item, and once you have verified it, your result replaces the AI's first pass. In the appraisal coach you answer first, then see how an AI answers from the paper alone. You can save a passage you want to use in your thesis as an **evidence note**. GRADE rates the certainty of evidence for each outcome.

## Where the commands are

| Command | Toolbar, ZotMax button | Right-click → ZotMax ▸ |
|---|---|---|
| Sync (generate AI note if missing) | 5 Reading and appraisal | Items, collections |
| AI notes ▸: AI note by copy and paste (no API key)…, Regenerate AI Note and Sync, Sync Without AI (reuse existing AI note) | 5 › AI notes ▸ | Items, collections |
| Appraisal ▸: Appraisal coach: compare with AI, Export appraisal summary, GRADE certainty of evidence… | 5 › Appraisal ▸ | Items (coach), collections (summary, GRADE) |
| Sync to Obsidian Only, Sync to Notion Only, Sync Reading Status, Reorganise Obsidian folders… | More… | Items, collections |
| Explain the Selected Statistics | — | “ZotMax: Explain the statistics” in the popup when you select text in a PDF |

The appraisal form is in the ZotMax panel on the right, under “Status”. The button that saves an evidence note is in the same panel, next to each highlight under “My highlights”. “—” means that the feature is off in the standard settings; once you turn on its switch, the command appears under “More…”. Quick Commands (`Ctrl+Shift+P`, macOS `⇧⌘P`) finds every command.

## Switches

| Switch | Standard | Notes |
|---|:-:|---|
| Sync to Obsidian / Notion | ✅ | The core of ZotMax |
| ↳ Reading status, Image annotations, Full-text notes | ✅ | |
| AI literature notes | ✅ | AI · paid (or use an AI website, without an API key) |
| ↳ Batch API | ✅ | Claude only |
| ↳ AI key sentences | — | Optional |
| Appraisal form | ✅ | No AI |
| Appraisal coach | ✅ | AI · paid; needs “Appraisal form” and “AI literature notes” on |
| Evidence notes and next step | ✅ | No network, no AI. If you upgraded from an older version, turn it on yourself |
| GRADE certainty of evidence | ✅ | No network, no AI |
| Understand the statistics | — | Optional · AI · paid |

**Without Obsidian**:
- **Plain folder**: syncing writes the same literature notes as in a vault, as Markdown files, and the button in the panel is **Open the note file**. The cards (callouts) and `[[links]]` show as plain text there. The CSS snippet for the board and the `.base` table are not written.
- **Zotero only**: a manual sync still generates the AI note and saves it as a child note under the item. You can read it under “Key points” in the ZotMax panel on the right. When the sync ends, ZotMax reminds you that you can choose a notes folder in Settings → ZotMax → Sync. Automatic sync never generates AI notes.
- Appraisal forms, reading status and GRADE ratings are kept in Zotero and need no notes folder. When the appraisal summary or the GRADE summary is saved as a file, ZotMax asks you the first time where to put it.
- Evidence notes work with a plain folder too. With no notes folder at all, ZotMax asks where to put them the first time you save one.

In this guide, “Settings → Sync”, “Settings → AI” and so on are the tabs of ZotMax's own settings (Settings → ZotMax).

## Example (made-up data)

Mei included 14 papers at full text:

1. On the project page, under “5 Reading and appraisal”, she clicks **Generate AI notes for 10 papers**. Zotero selects the 10 papers without an AI note and syncs them. With more than 5 papers, she confirms the cost first. (She uses a free OpenRouter model, so she pays nothing.)
2. She reads “Wang 2024”. The “Key points” board at the top of the note shows RCT, N = 120, CEBM 2 and the appraisal lights. Quotable sentences are marked ✅ (found in the paper) or ⚠️ (not found: check it yourself). She highlights main findings in yellow and limitations in red; after the next sync, the note groups them by colour.
3. In the panel on the right she opens the **Appraisal form** (CASP RCT). The AI first pass is already filled in. She checks each item, changes two of them and ticks “I have verified this”.
4. For one paper she uses **Appraisal coach: compare with AI**. The AI answers from the paper alone, and ZotMax lists the 2 items where it differs from her. She goes back to the paper and keeps her own answers.
5. One passage is useful for her thesis. Under “My highlights” she clicks **Save note** and writes: “Works for inpatients; not known for older people living at home”.
6. When all 14 are verified, she opens **GRADE certainty of evidence…** for the collection and rates “falls within 12 months”. RCTs start at “High”; she rates down 1 level for risk of bias and writes the reason herself.

## Tips

- **Syncing again never overwrites what you wrote**, as long as you write in “✍️ My notes” or anywhere outside the ZotMax block.
- An AI note is a draft: check the design, sample size, PICO and appraisal against the paper. Once you tick “I have verified this” in the appraisal form, your appraisal replaces the AI's values.
- When you read a passage you can use, save it as an [evidence note](evidence-notes.md) at once, with a sentence of your own. Then you don't have to read the paper again when you write.
- Run OCR on scanned PDFs first, so that the AI can read the full text.
- The CASP and JBI items in ZotMax are paraphrased, **not the official wording**. In your report, cite the official checklist.

## Sync

**Syncing** writes each paper's bibliographic details, abstract, PDF highlights (with page links), your Zotero child notes, the appraisal and the AI note into one Obsidian note and one Notion page. The APA 7 reference comes from Zotero's own CSL citation processor; an AI never writes references. The Notion page links to Obsidian, the Obsidian note links to Notion and Zotero, and every highlight takes you back to its place in the PDF.

**Syncing again never overwrites what you wrote.** In Obsidian, only the text between `%% zotero-bridge:start %%` and `%% zotero-bridge:end %%` is rewritten; text outside this block, “✍️ My notes” and your own frontmatter stay. In Notion, only the block whose title starts with “📚 ZotMax” is replaced. If you change the citation key or the title, ZotMax finds the note by its `zotero_key` and renames the file. It also finds the note if you moved it to another subfolder of the folder set by the routing rule.

**Layout of a literature note (the board)**: at the top is the “Key points” board, made to be read in 10 seconds. Its first line gives the authors, year and journal. Then come the cards:
- **Study overview**: tiles for study design, sample size, setting and evidence level.
- **In one sentence** and **PICO**.
- **Appraisal**: one light per item (✅❌❓➖⬜), a bar with the share of “Yes”, the overall appraisal and whether you have verified it.
- **Main findings**: 3 at most.
- **My highlights**: a row of squares in proportion to your colours (🟨🟥🟩🟦) and two top highlights.
- **Next**: what this paper still needs, such as a PDF, OCR, an AI note, highlights, an appraisal or your check.

The last line has links to the full text, Zotero, Notion and the DOI. Below the board there are only four folded sections, so you don't have to scroll far: **My highlights and notes**, **Appraisal form**, **AI literature note**, **Abstract and details**.

- **The dashboard look**: at the first sync to a vault, ZotMax adds the CSS snippet `.obsidian/snippets/zotmax.css` and turns it on, so that the cards form a grid. All cards share one style, and their titles use the accent colour of your theme. Only colours with a meaning are added (highlight squares, reading status, “Next”). It adapts to dark mode, tablets and phones (two columns). If Obsidian is open, go to Settings → Appearance → CSS snippets in Obsidian and reload the snippets. If you turn the snippet off in Obsidian, ZotMax doesn't turn it on again; **Install the Board Style in Obsidian** (Settings → Sync → Notes folder) reinstalls it. The note is also readable without the snippet; the cards are then stacked.
- **Short properties**: the properties at the top of a board note show only the reading status, tags and properties you added yourself. Study design, PICO and the rest are already on the cards; they stay in the frontmatter for Bases, Dataview and search. To see them all, go to Settings → Sync → Notes folder and untick “Board: at the top of a literature note, show only the reading status, tags and properties you added yourself…”. (This option needs the ZotMax style.)
- **One block instead of cards**: in Settings → Sync → Notes folder, set “Key points” at the top of a literature note to “Compact (one block, the old style)”. The next sync changes the notes. This setting doesn't affect Notion, which has its own option for the four toggles in Settings → Sync → Notion.
- **Reading status**: To read, Reading, Read or Cited. Change it in Zotero (tag), Notion (the `Reading status` column) or Obsidian (`status`; you can drag cards on the board), and the next sync updates the other two. You can also change it in the panel on the right. → Settings → Sync → Reading status
- **Automatic sync** (optional, off by default): syncs after an item, highlight or note changes. **Automatic sync never calls an AI.** → Settings → Sync → Automatic sync
- **Stop and continue**: during a sync of many papers, choose Tools → **Stop ZotMax Sync**. Later, choose **Resume Unfinished ZotMax Sync (N items)**. You don't start over even if Zotero was closed or crashed, and papers that failed are tried again too.
- **Image annotations**: tables and figures that you marked with “Select Area” in the PDF, and ink annotations, are synced with a screenshot. In Obsidian it is stored in `Attachments/` next to the note; in Notion it is uploaded as an image.
- **Full-text notes**: next to each literature note is `<same file name> · Full text.md`. It is made from the text that Zotero has already extracted: hyphenated words joined, text split into paragraphs, sections such as Abstract, Methods and Results marked, headers and footers removed. Your highlights are coloured in place. It is rebuilt at every sync, so **write your thoughts in the literature note**. → Settings → Organise → Full-text notes
- **Highlight colours have a meaning**: each of Zotero's 8 colours stands for something (by default yellow = Key finding, red = Limitation/question…), and the note groups your highlights by meaning. → Settings → Organise → Highlight colours and meanings

### Save a highlight as an evidence note

In the ZotMax panel, each highlight under “My highlights” has a **Save note** button. Answer “What does this passage support? What are its limits?” in one sentence. ZotMax keeps it with the passage, the page number and a link back to the PDF, and lists it on the project page. Syncing again doesn't change it. You can save evidence notes in Obsidian too, and use them to write claims: see [Evidence notes and claims](evidence-notes.md).

### What a literature note looks like

Board (default):

```markdown
> [!zm-board] Key points
> Lee, Chen · 2024 · *Journal of Advanced Nursing*
>
> > [!zm-stats|wide] Study overview
> > - Study design: **RCT**
> > - Sample size: **N = 120**
> > - Setting: **medical ward · Taiwan**
> > - Evidence level: **CEBM 2** ▰▰▰▰▱
>
> > [!zm-summary|wide] In one sentence
> > A nurse-led exercise class cut the rate of falls in older inpatients by 30%.
>
> > [!zm-pico] PICO
> > - **P** hospital inpatients aged 65 or over
> > - **I** a nurse-led exercise class for 12 weeks
> > - **C** usual care
> > - **O** rate of falls, falls self-efficacy
>
> > [!zm-appraisal] Appraisal
> > CASP randomised controlled trial checklist (2024 version) · In progress
> > ✅✅✅❓✅ ❌✅✅✅✅ ✅✅✅
> > ▰▰▰▰▰▰▰▰▱▱ is 11/13
> > **Overall**: Include
>
> > [!zm-findings|wide] Main findings
> > - The rate of falls went down by 30%
>
> > [!zm-highlights|wide] My highlights (3)
> > 🟨🟨🟥
> >
> > 🟡 Key finding 2 · 🔴 Limitation/question 1
> >
> > - ==🟡reduced the rate of falls by thirty percent== · [p. 2](zotero://…)
> > - ==🔴no serious adverse events were reported== · [p. 2](zotero://…)
>
> > [!zm-next|wide] Next
> > - The appraisal is complete: tick “I have verified this”, and your result replaces the AI's
>
> [[Zotero/10 Literature/Thesis/lee2024 · Full text|Full text and highlights]] · [Zotero](zotero://…) · [DOI](https://doi.org/…)

> [!zm-mine]- My highlights and notes (highlights 3 · notes 1)
> [!zm-form]- Appraisal form
> [!zm-ai]- AI literature note (model · date)
> [!zm-ref]- Abstract and details
```

With “Compact” in the settings, “Key points” is one block:

```markdown
> [!abstract] Key points
> **In one sentence**: A nurse-led exercise class cut the rate of falls in older inpatients by 30%.
>
> RCT · N = 120 · CEBM 2 · JBI 1.c · Appraisal: Include (AI first pass)
>
> **Main findings**
> - The rate of falls went down by 30%
> - High adherence and no serious adverse events
>
> **My highlights**
> - ==🟡reduced the rate of falls by thirty percent== Key finding · [p. 2](zotero://…)
> - ==🔴no serious adverse events were reported== Limitation/question · [p. 2](zotero://…)
>
> [[Zotero/10 Literature/Thesis/lee2024 · Full text|Full text and highlights]] · [Zotero](zotero://…) · [Notion](https://…) · [DOI](https://doi.org/…)

> [!quote]- 🟡 Key finding (1)
> [!quote]- 🔴 Limitation/question (1)
> [!note]- My Zotero notes (1)
> [!example]- Appraisal form
> [!tip]- Key sentences picked by AI (for reference only)
> [!note]- AI literature note (model · date)
> [!info]- Abstract
> [!search]- 🔎 Search further
> [!info]- Bibliographic details
```

- **Key points**: the appraisal comes from your verified form if there is one (“Verified”); if there is only the AI's, it is marked “AI first pass”. “My highlights” follows the order of your colour meanings and takes one highlight of each meaning first (2 on the board, 3 in the compact layout). Cards without data are left out. “Next” is always there; when nothing is missing, it says “Everything is in place for this paper”.
- **Research dashboard**: with the board layout it opens with three rows of cards. “Overview” has six number cards: Literature, Finished reading, AI notes, Appraisal verified, To read and Review project. “Charts” shows reading progress (coloured squares), study designs (pie chart), evidence levels (CEBM, with 1 at the top as in the evidence pyramid), appraisal results, publication years (bars, last 8 years) and papers added per month over the last 12 months (a line like ▁▂▅█). “To do” lists the papers waiting longest to be read, data to complete, review projects and papers added this week, 5 of each. After the evidence gap map, the full tables are folded.
- **Folded sections**: yours come first (highlights by colour, Zotero child notes, appraisal form), then the AI's, then reference details. The board puts them into four groups; the compact layout has one per section. Empty sections are left out. The one-sentence summary and the Zotero and Notion links appear only in “Key points”. The full text isn't pasted into the note; use the link to open the full-text note.
- **Notion**: four toggles, as on the Obsidian board (my highlights and notes, appraisal form, AI literature note, abstract and details). Small headings separate the parts inside, and a highlight heading has the background of its colour. For one toggle per section, go to Settings → Sync → Notion and untick “Group the toggles on a literature page into four…”.

### Reading status

| Place | Where it is stored | How to change it |
|---|---|---|
| Zotero | The tag `Status/Read ✅` (one per paper) | The “Reading status” menu in the panel on the right, or change the tag |
| Notion | The select column `Reading status` (in some databases `Status`) | In the database |
| Obsidian | `status` in the frontmatter | Drag the card on the “Reading progress” board, or edit it |

- **When it syncs**: every normal sync compares the three places. Automatic sync starts only when something changes in Zotero, so changes in Notion or Obsidian come back at the next sync. To update everything at once, use the ZotMax button or Quick Commands → **Sync Reading Status**. It only updates the status of papers that were synced before; it calls no AI and adds no Notion pages.
- **Which place wins**: ZotMax remembers the last status that all three agreed on (`status_synced` in Obsidian, or Zotero's settings if you don't use Obsidian). If only one place changed, that one wins. If you set different statuses in different places, the order is **Obsidian > Zotero > Notion**, and the progress window shows “⚠️ Reading status conflict”. During automatic sync, Zotero comes first.
- If you sync only to Obsidian or only to Notion, the other one catches up at the next normal sync.
- A paper in Zotero's bin isn't brought back by the status sync. Only ZotMax sets “Deleted”.
- **Tags**: you can change the prefix (old tags aren't renamed). Tags with an emoji (by default Reading 📖, Read ✅, Cited 📝) are shown next to the title in Zotero. If you give the status tags a colour in Zotero, you can set them with the number keys. If a paper has two status tags, the sync keeps the one you added last.
- **Why Notion uses a “Select” column**: Notion's API can't put options into the groups of a “Status” column, and it can't fill in a status option that doesn't exist yet. If your database already has a `Status` column of the type “Status”, ZotMax leaves it alone and asks you to rename it, then click “Test the Connection and Add Missing Columns”.
- If you don't want to sync the reading status, turn off the “Reading status” switch. ZotMax then adds no more tags in Zotero.

### Automatic sync, deleted items and stopping

- **Deleted items**: when you move an item to Zotero's bin or delete it, its Notion page goes to Notion's trash. The Obsidian note is **not deleted**: its `status` becomes “Deleted” and a notice appears at the top of the block. If you restore the item and sync again, the note returns to its earlier status (Notion gets a new page).
- **Stopping**: ZotMax finishes the current paper before it stops, so no note is left half written.
- **Zotero closed or crashed**: the next time you open it, ZotMax tells you how many papers are not synced yet. Continue from the Tools menu, or choose **Discard Unfinished ZotMax Sync**.
- A new sync of several papers replaces the record of the last unfinished one. Syncs of one paper and automatic syncs are not recorded.
- If you sync to both places but set up only one, the other is skipped. If one step fails (for example the AI times out), the other steps still finish.
- **No AI draft was written**: your highlights and notes are saved all the same, and the paper counts as synced. Sync again later to add the draft.
- **Some papers didn't work**: after a sync that you started yourself, the window “ZotMax: Sync results” lists them with the reasons (up to 10 papers). Fix what it names, then press “Try again”. What is saved already isn't done again. With “Copy” you can send the text to a teacher or classmate.
- **The notes folder can't be found**: see [Questions and troubleshooting](faq.md#questions-and-troubleshooting).

### Image annotations

- **Obsidian**: the screenshot is saved in the note's folder as `Attachments/<item KEY>-<annotation KEY>.png` (`attachments/` with the “Old (flat)” folder structure). It appears under its highlight colour, with the page link above and your comment below. It isn't rewritten if nothing changed. The name uses the item key, so a new citekey doesn't rename it.
- **Deleting**: if you delete an image annotation in Zotero and sync again, its screenshot is deleted. Only files of this paper named `item KEY-annotation KEY.png` are deleted; images you added stay. If you move the note to another folder yourself, old screenshots don't move with it. If ZotMax moves the note because its collection changed in Zotero, they do.
- **Notion**: the image is uploaded through the file upload API. An uploaded file that isn't placed in a page expires after one hour, and the ZotMax block is rebuilt each time, so **every sync to Notion uploads the images again** (2 extra API requests per image). The limit is 20 MB per file (5 MB on Notion's free plan). If an upload fails, the page is still synced, without that image.
- **Where screenshots come from**: Zotero's cache. If there is none, Zotero makes one from the PDF. If that isn't possible (for example, the PDF isn't on this computer), the colour, page number and comment are kept.
- **Let the AI see image annotations too** (Settings → AI → AI service → AI literature notes, off by default): sends the screenshots to Claude, so that it can read numbers in tables. At most 20 images per call; an image over about 3.7 MB or 8,000 pixels is skipped. Only Claude receives images, not OpenAI or OpenRouter. The text of your comments is always sent to the AI.
- If you don't want screenshots, turn off the “Image annotations” switch.

### Full-text notes

- **File**: in the same folder as the literature note, with ` · Full text` added to the name. (With the “Old (flat)” structure it is in a subfolder `Full text/`; you can change that name.) A box at the top links back to the literature note. With the board layout this is a navigation line with a legend of your highlights, no properties and wider line spacing; highlights without a match are folded at the end. The literature note has `fulltext: "[[Zotero/10 Literature/Thesis/lee2024 · Full text]]"` in its frontmatter. The full-text note has no `zotero_key`, so it doesn't appear in the Bases table, the dashboard or the concept notes. It is renamed together with the literature note. A file with the same name that ZotMax didn't make is never overwritten.
- **How it becomes Markdown**: from the text Zotero has extracted; you install nothing. ZotMax joins words that were split at the end of a line (`interven- tion` → `intervention`, but `self-reported` keeps its hyphen) and paragraphs that run over a page. A line becomes a heading only if the whole line is a section name (Abstract, Background, Methods, Results, Discussion, Conclusion(s), Limitations, References, Acknowledgements, Funding, Conflict of interest). Headers and footers repeated on many pages, and page numbers at the edge, are removed. What isn't certain is kept.
- **Highlights in place**: marked by colour as `==🟡…==`. The matching ignores line breaks, hyphenation and small differences in a few words. Highlights without a match (across pages, inside figures or tables, scans) are listed at the end, so none is lost.
- **Full text sent to the AI**: for an AI note, ZotMax sends this Markdown and first cuts References, Acknowledgements, Funding and Conflict of interest. You can turn this off in the settings. Tables and figures printed after the references are kept. The progress window shows how much this saves (see [Privacy and costs](faq.md#privacy-and-costs)).
- **Full text in Notion** (off by default): adds a child page “Full text: title” under the literature page, with highlights as background colours. One paper usually takes 5–10 API requests, so syncing gets slower. When the content changes, the old child page goes to the trash and a new one is made, with a new link.
- **Cache**: kept in `zotero-bridge/fulltext/` in your Zotero folder, by attachment, date changed and size, so a new sync doesn't repeat the work.
- **Scanned PDFs**: without a text layer there is no full-text note. Run OCR first.

**markitdown (optional)**: [markitdown](https://github.com/microsoft/markitdown) is Microsoft's open-source converter. Install it yourself (`pip install 'markitdown[pdf]'`), then go to Settings → Organise → Full-text notes → “Optional: convert PDFs with markitdown” and enter the path of the program (just `markitdown` is looked up on your PATH). To be honest, it helps only a little: pages with tables and forms become Markdown tables, and other pages come out as plain text. It doesn't mark the section headings of an ordinary paper (ZotMax still finds them) and it doesn't run OCR on scans. If it fails, takes longer than 2 minutes or gives more than 8 MB, ZotMax uses its built-in conversion and says so in the progress window. It doesn't try the same file again each time.

### Highlight colours

| Colour | Default meaning |
|---|---|
| 🟡 Yellow | Key finding |
| 🔴 Red | Limitation/question |
| 🟢 Green | Methods |
| 🔵 Blue | Quotable |
| 🟣 Purple | Definition/concept |
| 🟠 Orange | To verify |
| 🩷 Magenta | My thoughts |
| ⚪ Gray | Other |

You can rename them (up to 40 characters), change their order with “Move up” and “Move down”, and go back with “Restore defaults”. Each meaning has its own block, such as “🟡 Key finding (3)”, with page links, comments and tags. On the board and in Notion these blocks are inside “My highlights and notes”; in the compact layout each one is folded separately. “My highlights” in “Key points” follows the same order. Obsidian has only 6 highlighter colours, so magenta looks purple and grey uses the default colour. Notion uses the matching background colours. Any colour outside these 8 goes under “Other colours”.

## AI literature notes

ZotMax calls an AI only when the feature is on and an API key is set. (AI literature notes also work with an [AI website](setup.md#ai-websites-no-api-key), without a key.) Everything an AI produces is a **draft**: check every number and every quotation against the paper. AI features for writing, such as the comparison table and the literature review draft, are in [6 Writing](6-write.md).

- **AI literature note**: during a sync, if the paper has no AI note yet, the AI reads the bibliographic details, abstract, full text, and your highlights and notes, and writes a study note in a fixed format: one-sentence summary, background and aims, design and methods (sample, validity and reliability of the measures, statistics), main results, the authors' conclusions, limitations, critical appraisal (item by item with the JBI or CASP checklist for that design, and an overall appraisal), evidence level, ideas for your own research, key concepts as `[[ ]]`, and quotable sentences. The note is saved as a child note in Zotero, so later syncs use no more tokens, and you can edit it there. → **Regenerate AI Note and Sync** under “AI notes ▸” in “5 Reading and appraisal” of the toolbar menu. “Key points” in the ZotMax panel shows the summary and main findings.
- **Study data**: the AI also returns study design, sample size, setting, PICO, measures, evidence level (Oxford CEBM 2011 and JBI), appraisal result and country. They go into Notion columns and the Obsidian frontmatter, so you can filter for “study design = RCT and sample size > 100”.
- **Quotation check**: every quotable sentence is compared with the full text, abstract and highlights: ✅ if found, ⚠️ if not.
- **AI key sentences** (optional; off by default; under AI literature notes in “Features”): in the same call, the AI picks 3–6 key sentences. Those found in the full text are marked with 🤖 and an underline in the full-text note, apart from your own coloured highlights. For reference only.

### What is in an AI note

- **Where the study data is stored**: in a JSON block, “📋 Structured data”, at the end of the AI child note in Zotero. Later syncs without AI use it too. You can edit the JSON in Zotero. It isn't shown in the text of the Obsidian or Notion note.
- **How quotations are checked**: the check ignores upper and lower case, curly quotes, and line breaks and hyphens from the PDF. A sentence with … is compared piece by piece. It counts as found if at least 90% of the words match in order. If not, it is marked “⚠️ Not found in the full text”; without a full text, “⚠️ No full text to check against”. The progress window shows the result.
- **AI key sentences**: stored in the study data. Where one overlaps your highlight, yours is kept. The literature note lists them as “Key sentences picked by AI (for reference only)”, after your highlights and appraisal. Sentences not found in the full text are deleted, and the progress window says how many.
- **Regenerating**: overwrites the AI child note (tag `zotero-bridge-ai`). The old version is saved as another child note (tag `zotero-bridge-ai-history`). It stays in Zotero only, is never synced or sent to an AI, and you can delete it when you don't need it.
- **Panel on the right**: “Key points” shows the one-sentence summary, study design and main findings, with the full AI note folded below. When the whole panel is collapsed, its title line shows the summary. If there is no AI note yet, click “Generate AI note”.

**Scanned PDFs (no text layer)**: ZotMax first checks the full text of each paper and writes the result to `full_text` in the frontmatter and to the Notion column `Full Text` (both managed by ZotMax):

| Value | Meaning | How it is decided |
|---|---|---|
| `ok` | Full text available | The PDF (or EPUB, or web snapshot) has a text layer |
| `partial` | Partly scanned | Fewer than 600 characters a page on average (without spaces) |
| `none` | Scan | Fewer than 100 characters a page on average: no text, or only a download stamp |
| `no_pdf` | No PDF | No attachment, or the file isn't on this computer |

- The number of pages comes from Zotero's full-text index or its PDF tools. If it can't be read, only a text under 20 characters counts as `none`. With several attachments, the best one is used.
- When an AI note is generated, the progress window shows ⚠️ for such a paper, for example “Scanned PDF (no text layer); the AI read only the abstract and highlights”.
- **Send scanned PDFs to the AI as they are** (Settings → AI → AI service → AI literature notes, on by default): for `none` and `partial`, the PDF file itself is sent, and the AI looks at every page.
  - It works with Claude and with OpenAI's official API, but not with a custom API base URL and not with OpenRouter. With an AI website, you can use “Copy Only the Instructions” and upload the PDF there yourself.
  - The limits are 20 MB and 100 pages; you can change `extensions.zotero-bridge.llm.pdfMaxMB` and `llm.pdfMaxPages` in the Config Editor. Above the limit, or if the API refuses the file, the AI gets the abstract and highlights instead.
  - **It uses more tokens**: each page is billed as an image, and the cost estimate may be **too low**. Because the AI read images, a quotable sentence that isn't in the abstract or your highlights either is marked “⚠️ No full text to check against”.
- **Cheaper: give the PDF a text layer.** Use [OCRmyPDF](https://ocrmypdf.readthedocs.io/) (`ocrmypdf --language eng scan.pdf output.pdf`) or “Recognize Text” in Adobe Acrobat and put the file back into Zotero, or download a version with text. Reindex it in Zotero, then choose “Regenerate AI note”.
- **With nothing to read, no AI is called.** If there is no full text, no PDF to send, no abstract, and no highlights or notes, the AI note is skipped, so that the AI can't invent content from the title. Notion and Obsidian are still synced.
- If “Most characters of full text to send” is 0, neither the full text nor the PDF is sent.

No API key? See [AI websites (no API key)](setup.md#ai-websites-no-api-key). For providers and costs, see [AI services](setup.md#ai-services) and [Privacy and costs](faq.md#privacy-and-costs).

## Appraisal form

- **Appraisal form**: in the panel on the right, answer each item with Yes, No, Unclear or Not applicable and write the basis for your answer. You choose a CASP or JBI checklist. The critical appraisal in the AI note is filled in first and marked “AI first pass”. After you tick “I have verified this”, your appraisal replaces the AI's in the notes and the PRISMA evidence table. You can add a second reviewer and get Cohen's κ, and export a summary for a collection (a table of lights, CSV and Word). → “Appraisal form” in the panel on the right; right-click a collection → **ZotMax ▸ Export appraisal summary (current collection)**
- **Appraisal coach**: finish the appraisal form yourself, then click “Compare with AI” to see how an AI answers from the paper alone. Only the items that differ are listed, and you decide whether to keep or change your answer. See [below](#appraisal-coach).
- **GRADE certainty of evidence**: for a systematic review, when you appraise several papers together. Each outcome is rated separately. Randomised trials start at “High”, observational studies at “Low”. You choose whether to rate down for risk of bias, inconsistency, indirectness, imprecision and publication bias, and you write the reasons. ZotMax gives hints from the appraisals, the direction of findings and sample sizes in the AI notes, and the PICO question card. You get a Summary of Findings, an evidence profile and the appraisal of the included studies, ready to paste into Word. → Right-click a collection, or Quick Commands → **GRADE certainty of evidence (current collection)…**. See [below](#grade-certainty-of-evidence).
- **Appraisal form on the web**: appraise a paper without Zotero, see [below](#appraisal-form-on-the-web).

The items are paraphrased, **not the official wording**. Keep the official form open while you appraise, and cite the official checklist in your report.

### Using the appraisal form

**1. Open it**: select a paper. In the **ZotMax** panel on the right, “Status” has a line “Appraisal form: …”; click “Open Appraisal Form”.

**2. Choose the appraisal tool**: the default is the checklist that the AI note used. If there is no AI note, the form starts with CASP RCT 2024: change it if your paper is not an RCT. With an AI note that didn't appraise the paper, ZotMax chooses by study design, CASP first. (The Taiwan Nurses Association's guide for evidence-based reports asks for the latest CASP version: 2024 for RCTs, 2018 for systematic reviews.) You can change the tool at any time:

| Study design | CASP | JBI |
|---|---|---|
| RCT | CASP RCT (2024, 13 items: 1–3, 4a–4c, 5–11) | JBI RCT (2023 revision, 13 items) |
| Quasi-experimental (including single-group pre-post) | — | JBI Quasi-Experimental (9 items) |
| Cohort | CASP Cohort (2018) | JBI Cohort (11 items) |
| Case-control | CASP Case Control (2018) | JBI Case Control (10 items) |
| Cross-sectional | — | JBI Analytical Cross Sectional (8 items), JBI Prevalence (9 items) |
| Qualitative | CASP Qualitative (2018) | JBI Qualitative (10 items) |
| Systematic review/meta-analysis | CASP Systematic Review (2018) | JBI Systematic Reviews and Research Syntheses (11 items) |
| Diagnostic | CASP Diagnostic (2018) | — |
| Case report/expert opinion | — | JBI Case Reports, JBI Text and Opinion |

For mixed methods use MMAT, and for clinical guidelines AGREE II (neither is built in).

**3. Answer each item**: click Yes, No, Unclear or Not applicable (click again to undo). In “Basis for the answer”, cite the methods or numbers in the paper, e.g. “computer-generated random numbers, sealed envelopes”. “What to look for” under an item tells you what to check. Hold the pointer over an item to see a short cue. CASP's open-ended items are not scored.
- **AI first pass**: if the AI note used the same checklist, its answers and reasons are filled in (orange “AI”). Items that you clicked or changed get a green “✓”. If you switch to another checklist, only the overall appraisal is carried over. “Fill In AI First Pass (Blank Items Only)” fills them in once more.
- **Overall appraisal**: Include, Exclude or Seek further info, with your reason.
- **I have verified this**: tick it when you have checked every item; the date is recorded. Only then do your tool and overall appraisal replace the values of the AI note.
- **Dual appraisal (optional)**: tick “Dual appraisal (reviewer B)” to add a row for B's answers to each item. ZotMax shows Cohen's κ and the items you disagree on. Put the final answers in row A. In “Reviewer B:” you can write who it is (e.g. “my advisor”); the candidate questions of the progress report then name them.
- **Ask my advisor** (while “Advisor meetings” is on): each item has an “Ask my advisor” tick-box next to its title (not the open-ended ones), saved with the form. The next progress report lists the item among its candidate questions, unticked. See [Advisor meetings](6-write.md#advisor-meetings).

**4. Save**: “Save Appraisal Form” saves the child note “📝 Appraisal form” (tag `zotero-bridge-appraisal`). **The AI note isn't changed.** Saving doesn't start an automatic sync; Notion and Obsidian are updated at the next sync, or with “Save and Sync”. This child note isn't synced as one of your Zotero notes and isn't sent to an AI. Make changes in the panel, not in the JSON of the child note.

**5. Where it goes**
- **Obsidian**: a folded section “Appraisal form” with the status (green “Verified (date)” or yellow “AI first pass, not verified yet”), the tool and its source, a table with Appraisal item, Appraisal result and Basis for the answer, the overall appraisal and κ. The frontmatter has `appraisal_verified`; once verified, `appraisal_tool` and `appraisal_overall` take your values.
- **Notion**: the same content in a toggle, as a real Notion table. Once verified, `Appraisal tool` and `Appraisal result` take your values, and the checkbox `Appraisal verified` is ticked. If your database has no such column, click “Test the Connection and Add Missing Columns”.
- **PRISMA evidence table**: your verified appraisal replaces the AI's. The “Appraisal” column says “Verified”, “In progress” or “AI first pass”.

**6. Appraisal summary**: right-click a collection → **ZotMax ▸ Export appraisal summary (current collection)** (also in the ZotMax button and Quick Commands). If the collection has screening tags, only studies included at full text are used. The files are saved in `Zotero/30 Appraisal and Synthesis/`:
- `<collection> Appraisal summary.md`: the appraisal overview, the **traffic-light table** (one per checklist: ✅ Yes ❌ No ❓ Unclear ➖ Not applicable ⬜ not answered), the appraisal form for each paper, the agreement in dual appraisal, and the papers not appraised yet.
- `<collection> Appraisal summary.csv`: one row per paper and item (UTF-8 with BOM).
- `<collection> Appraisal summary (Word).md`: to make a Word file, run `pandoc "<collection> Appraisal summary (Word).md" -o "<collection> Appraisal summary.docx"` in the same folder.
- **Board layout** (default): at the top are “Appraisal overview” cards with the number of papers, how many are verified (a bar), κ for dual appraisal, the overall appraisals and **Common weak points (No/Unclear)**. The last one lists the 5 items that most studies answered “No” or “Unclear”; you can start from it when you write about the limitations of the studies in your literature review. The traffic-light table stays open; the form for each paper, the κ calculation and the Pandoc command are folded. The Word version is not affected.
- A study that Zotero marks as retracted has ⛔ before its name (“[Retracted]” in the Word version), and the notes add the question “How will you handle it in your review?”.

**How Cohen's κ is calculated**: only items answered by both reviewers count, without the open-ended ones, in four categories (Yes, No, Unclear, Not applicable). p_o = items with the same answer ÷ all items; p_e = Σ (A's share of a category × B's share of it); κ = (p_o − p_e) ÷ (1 − p_e). If both reviewers used only one and the same category, p_e = 1 and κ can't be calculated; only the percentage agreement is shown. Interpretation follows Landis & Koch (1977): ≤ 0.20 slight, 0.21–0.40 fair, 0.41–0.60 moderate, 0.61–0.80 substantial, > 0.80 almost perfect; ZotMax calls a κ below 0 “Worse than chance”. With few items κ is unstable, so discuss it together with the percentage agreement and the list of disagreements.

**Sources and licences of the checklists**
- CASP checklists (https://casp-uk.net/casp-tools-checklists/): © CASP, CC BY-NC-SA 4.0 (2024 version; older PDFs state 3.0). For CASP RCT 2024, the sections and some item numbers were compared by web search, and the rest follows the 2020 structure. The other CASP checklists follow the 2018 versions and were **not checked online against the official PDFs**.
- JBI Critical Appraisal Tools (https://jbi.global/critical-appraisal-tools): © JBI, free to use if you credit the source. JBI RCT is the 2023 revision (Barker et al., 2023, *JBI Evidence Synthesis*, 21(3), 494–506). The grouping into bias domains and the checklists for prevalence, case reports, and text and opinion were compiled from existing material and **not checked online**.
- The checklist data is in `content/appraisal-tools.js`, shared by the plugin and the web page.

## Appraisal coach

Do it yourself first, then look at the AI's answers. The “Appraisal coach” switch is on by default. It needs “Appraisal form” and “AI literature notes” on, and an API key.

1. Answer every item in the appraisal form yourself. For an item filled in by the AI first pass, click your answer to confirm it, or tick “I have verified this”. Until you finish, “Compare with AI” is greyed out; hold the pointer over it to see which items are missing.
2. Click “Compare with AI” (in the appraisal form, in its line under “Status” in the panel, under “Actions”, or Quick Commands → **Appraisal coach: compare with AI**). You see the estimated cost first, and nothing is sent until you confirm. Your form is saved before that.
3. The AI gets only the full text of the paper (prepared as for an AI note, without the references; if there is no full text, the abstract, and you are told so first) and the items of the tool. **It doesn't see your answers or notes.** It answers each item with a reason of 1–2 sentences and quotes from the paper. ZotMax, not the AI, compares the answers.
4. ZotMax checks the AI's quotes against the full text. Quotes that can't be found are skipped, and you see how many. An item without any quote that could be checked is marked “Low confidence (no supporting quote from the paper)”. Checked quotes show their PDF page; click it to open the PDF there.
5. The form lists only the **items where the AI differs from you**, with your answer, the AI's answer, its reason and the quotes. For each one choose “Keep My Answer” or “Use the AI's Answer”; you can add a sentence on why. The items you agree on are folded below. A line at the top says, for example, “You agree on 11 of 13 items and differ on 2 (85% agreement)”.

Your answer changes only when you click “Use the AI's Answer”. Each comparison is recorded in the JSON of the “📝 Appraisal form” child note: date, model, tool, the AI's answer, reason and checked quotes for each item, and your decision and its time. The last 5 are kept. The appraisal section in Obsidian and Notion only gets one line, such as “Appraisal coach: 11/13 agree, 1 item changed”; the AI's answers are never treated as your appraisal. They are another point of view, not the answer key. The items where you differ are the places to read in the paper once more.

## GRADE certainty of evidence

GRADE doesn't rate a single paper. It rates how certain **the whole body of evidence for one outcome** is (Guyatt et al., 2008). Use the appraisal form for the quality of each paper (CASP or JBI; you can also use RoB 2 for randomised trials and ROBINS-I for non-randomised studies). GRADE then looks at all the studies of the same outcome together. It uses no network and no AI. The switch “GRADE certainty of evidence” is on in the standard settings.

**Open it**: select a collection (review project) on the left → right-click or Quick Commands → **GRADE certainty of evidence (current collection)…**. Once screening has started in the collection, only studies included at full text are listed.

**1. Outcomes**: GRADE recommends rating only the outcomes that matter most for the decision, 7 at most. Add one from the suggestions (the O of the PICO question card and the most common outcomes in the AI notes), or type your own. Mark each as “Critical”, “Important” or “Not important”.

**2. Studies**: studies whose AI note mentions this outcome are ticked first; add or remove some yourself. Each study shows its design, sample size, appraisal result (and whether it is verified) and the direction of findings according to the AI. A study that Zotero marks as retracted has ⛔ in front. If you tick it, the hint for risk of bias asks “⛔ Retracted: <paper>. Should this paper still count towards this outcome?” (“these papers” for several), and the exported appraisal of the included studies shows ⛔ too.

**3. Starting level**: randomised controlled trials start at “High” ⊕⊕⊕⊕, observational studies at “Low” ⊕⊕◯◯. ZotMax warns you if you mix randomised trials with observational studies, or if there are qualitative studies (use GRADE-CERQual for them).

**4. Five domains for rating down**: for each domain choose “Not rated down”, “Rated down 1 level (serious)” or “Rated down 2 levels (very serious)” and write the reason. It becomes a footnote to the Summary of Findings. If you looked at all five domains and nothing needs rating down, write one reason too, for example “Checked, no concerns”. Only then does the outcome count as rated. Under each domain are GRADE's question and a hint that ZotMax takes from your data:

| Domain | Where the hint comes from |
|---|---|
| Risk of bias | The appraisal results: how many are “Seek further info” or “Exclude”, and how many are not verified yet. Without appraisals, it reminds you to appraise each paper first |
| Inconsistency | Whether the AI notes give the same direction of findings (Effective, No difference…). It can't be assessed with only 1 study |
| Indirectness | Whether each paper's P, I and O share words with the PICO question card |
| Imprecision | The total sample size and GRADE's rule of thumb (about 400 people for a continuous outcome, about 300 events for a dichotomous one). It also reminds you to look at the 95% CI |
| Publication bias | The number of studies: with fewer than about 10, a funnel plot can't test it, and you are reminded to check trial registers and grey literature |

**5. Rating up** (observational studies only, usually when nothing was rated down): “Large effect” (+1 or +2), “Dose–response” (+1), “Confounding would reduce the effect” (+1).

**6. Effect and participants**: copy the relative effect (e.g. RR 0.70 (95% CI 0.55–0.89), or an SMD) and the absolute effect (e.g. 45 fewer per 1000) from the paper or the meta-analysis. The number of participants is the sum of the sample sizes in the AI notes by default; you can change it.

The rating is shown as you work, for example “⊕⊕◯◯ Low (starts at “High” (randomised controlled trials); Risk of bias −1, Imprecision −1)”. Below it you see what is still missing (no reason for rating down, no effect). An outcome without a chosen level or a written reason says “Not yet rated down or up (starts at: High)” or “(starts at: Low)”, and the bottom of the window says how many are left. **Save** stores the ratings with this collection, so you can come back when you add studies. **Save and Export Summary of Findings** also makes the files below. You can save and export before you have rated everything: the table then says “Not yet rated down or up”, and a message tells you how many outcomes are left.

If you press Cancel, Esc or the window's close button and nothing has changed, the window just closes. If something has, ZotMax asks “Your changes are not saved yet. Save them?”, and you choose “Save”, “Keep Editing” or “Don't Save”.

- `<collection> GRADE Summary of Findings.md`: in `30 Appraisal and Synthesis/` with an Obsidian vault, next to the PRISMA note and the PICO table; without a vault, in the folder of the PICO table or in Downloads. It contains the Summary of Findings (outcome, importance, number of studies and design, participants, effect, certainty of evidence with footnotes), the evidence profile (the judgement for each outcome on the five domains), the appraisal of the included studies and your notes. Exporting again only overwrites the ZotMax block. The board layout (default) starts with one card per outcome (⊕⊕⊕◯ Moderate, importance and number of studies, effect) and “Certainty of evidence by outcome”; the tables are folded.
- `.csv` (one column for each domain and each reason; opens in Excel) and `.html` (open it in Word to get a table). After the export, click **Copy as Table** to paste the Summary of Findings into Word.

> ⚠️ The rating is your judgement. ZotMax's hints only remind you of what the available data show; they are not a rating. The direction of findings and the sample sizes in AI notes were filled in by an AI. Copy the effects from the paper or the meta-analysis and check them. In a formal systematic review, usually two researchers rate separately and then discuss.

## Statistics explainer

When you don't understand an OR, 95% CI, p value, HR, ITT, effect size or I² in a paper, select the passage in the PDF and click **ZotMax: Explain the statistics** in the popup (or Quick Commands → **Explain the Selected Statistics**). The switch is “Understand the statistics”: optional, and off by default. “Statistics explained” in the ZotMax panel on the right has four parts:

- **What it is**: each statistic or term in the passage and what its value means here.
- **What this passage says**: the whole passage again in plain words.
- **What it means in practice**: what it means for patient care. If the effect is small or uncertain, it says so.
- **Watch out for**: for example a confidence interval that crosses 1 or is very wide, a result that is statistically significant but small, multiple comparisons, or per-protocol versus ITT.

The AI sees the text you selected, an excerpt of the paper's methods and statistical analysis section (from the full text, or the abstract if there is none), and the study design and sample size from the AI literature note.

**Number check**: every number the AI writes must appear in your selection or in the excerpt (1·8 and 1.8, or .001 and 0.001, count as the same number). Any other number is removed and replaced by “[number removed]”, with the notice “⚠ This number is not in the text and was removed”. The AI is also told not to calculate new numbers (NNT, percentage changes…), only to tell you how to work them out from the numbers in the paper. The one exception is saying whether a confidence interval crosses 0 or 1.

- **Explain it more simply**: a second call, with shorter sentences and clinical examples. Its numbers are checked in the same way.
- **Save to note**: adds this explanation to a folded “Statistics notes” section in the Obsidian literature note, with a link back to the PDF page. The section is outside the block ZotMax manages, so it is yours: syncing again doesn't change it, and you can add your own understanding. The literature note must have been synced once.
- **History**: the last 5 explanations are kept for each paper (a Zotero child note with the tag `zotero-bridge-stats`, which syncs with Zotero). The newest is open, older ones are folded. This child note isn't synced as one of your notes and isn't sent to an AI.
- **Cost**: one selection is usually one very short call. By default ZotMax doesn't ask first; the estimated cost is shown next to “The AI is explaining…”. It asks only when the estimate is above the limit (US$0.05 by default). In Settings → AI → Understand the statistics you can choose “Every time” or “Never”.

## Appraisal form on the web

[bobyu89.github.io/ZotMax/appraisal.html](https://bobyu89.github.io/ZotMax/appraisal.html?lang=en): fill in CASP and JBI forms without Zotero and without installing anything, also on a phone. It suits class assignments, journal clubs and evidence-based reports. It uses the same checklists as the plugin. Your appraisals are stored only in your browser and are never sent to a server.

The page is in English and Chinese; the button at the top right changes the language.

- **Paper**: enter the first author, year and title. When you choose the study design, the page suggests a tool (e.g. RCT → CASP RCT 2024, systematic review → CASP SR 2018); you can choose another. Below the tool's name are the link to the official form and the licence. You can also record the evidence level (Oxford CEBM 2011).
- **Items**: Yes, No, Unclear or Not applicable. In “Basis for the answer”, cite the paper, e.g. “computer-generated random numbers, sealed envelopes; 8% attrition, ITT analysis”. For items with a hint, click “Hint”.
- **Overall result**: Include, Exclude or Seek further info, plus the reviewer and the date.
- **Several papers**: under “My appraisals” you can add, copy and delete papers. To change computers or exchange with a classmate, use “Export JSON” and “Import JSON”; the same paper is updated, not duplicated. If the browser can't save, as in a private window, the page reminds you to export first.
- **Output**:
  - **Copy to Word**: a table with borders and three columns (item, result, basis), the same as in an evidence-based report. If the browser can't do this, you get text separated by tabs; use “Convert Text to Table” in Word.
  - **Copy Markdown table**.
  - **Download CSV** (UTF-8 with BOM).
  - **Print / save as PDF**. “Print all” prints the traffic-light overview first, then one page per paper.
- **Traffic-light overview**: grouped by tool, one row per paper and one column per item (✓ Yes, ✗ No, ? Unclear, – Not applicable).
- **Dual appraisal**: items with different answers are marked yellow, and Cohen's κ is calculated (see [above](#using-the-appraisal-form)). With only about 10 items per paper κ is very unstable, so also report the percentage agreement and explain how you settled the items you disagreed on. Below the overview is the κ for all papers with dual appraisal together.
