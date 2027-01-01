# 6 Writing: outline, gap argument cards, draft check, progress reports and citations

[User guide](README.md) › 6 Writing

**In short:** you write the thesis. In the writing stage ZotMax does three things.

- **It asks questions.** The literature review outline by island, the gap argument cards and the draft check only ask; they never change your text.
- **It prepares what you show your advisor:** progress reports, a decision log and defense questions.
- **It gets the citations right:** PICO table, bibliography file, Pandoc, and Chinese APA if you cite papers written in Chinese.

Before you start, you can write down what you are ready to say as **claims**, with evidence notes behind them.

The literature comparison and the literature review draft do call AI. What you get is a **first draft**: check every sentence against the papers.

## Where the commands are

| Command | Toolbar, ZotMax button | Right-click ZotMax ▸ |
|---|---|---|
| Check my draft… | 6 Writing | — |
| Gap argument cards (current collection)… | 6 Writing | Collection |
| Generate Progress Report (for Advisor); Decision log: add an entry…; Defense questions: update the prep note | 6 Writing › Progress report and advisor ▸ | — |
| Export PICO table (selected items or collection)… | More… | Items, collection |
| Install the Chinese APA style for Word | More… | — |
| Create Literature Comparison (AI) | More… | Items, collection |
| Export Bibliography to Obsidian; Export Bibliography of Selected Collection | More… | Collection |
| Draft Literature Review (AI) | — | Items, collection |
| Update Research Dashboard; Open Island Map (Selected Collection) | Buttons on the project page | Collection (island map) |
| Build a Planet: Split This Collection into Islands…; Update Concept Notes | More… | Collection (build a planet) |

“—” means the feature is off in the standard settings. Turn its switch on and the command appears under “More…”. Quick Commands… (`Ctrl+Shift+P`, macOS `⇧⌘P`) finds every command.

## Switches

The switches are in Settings → ZotMax → Features.

| Switch | Standard | Notes |
|---|:-:|---|
| Draft synthesis check | ✅ | No AI |
| Progress report | ✅ | The report itself uses no AI; the “Period summary” is an AI option you tick separately |
| ↳ Advisor meetings | ✅ | No AI |
| Comparison table | ✅ | AI · paid; runs only when you click, and asks you to confirm the cost first |
| Gap argument cards | ✅ | Needs “Topic pages and dashboard”; counting PubMed records goes online |
| Literature review draft | — | Optional · AI · paid |
| Bibliography file | ✅ | |
| Chinese APA | ✅ | Only matters for papers written in Chinese |
| Topic pages and dashboard | ✅ | The literature review outline by island is on the topic page (see [Project page, home page and topic pages](project-page.md)) |

Claims have no switch of their own: you write them in the optional [Obsidian plugin](evidence-notes.md#install-the-obsidian-plugin).

**Without Obsidian**

- Claims need Obsidian. Everything else works as usual.
- Progress reports, the decision log, the defense prep, draft checks, gap argument cards and the PICO table are Markdown files, so a plain folder works too. If you have no notes folder at all, ZotMax asks where to put them the first time.
- Without a folder, the literature comparison is saved as a standalone note in Zotero (and as a Notion page if you like).
- The literature review draft can go to Notion.
- The Word citation styles and Pandoc don't need Obsidian.

## Example (made-up data)

Mei's project page has reached “6 Writing”.

1. She clicks **Write a progress report on the last two weeks**. It lists what she finished reading, how the PRISMA counts changed, how many words she wrote and her goals for next time. The window also lists candidate questions for her advisor, none of them ticked. She ticks one: “Should the exclusion criteria include dementia?”
2. The topic page says nobody has studied “balance exercise × fear of falling” yet. She creates a **gap argument card**. PubMed has 3 records, so the card says “Possibly not a gap: look at these 3 records first”. She reads them, ticks “Confirmed not a search miss” herself, and writes why the gap matters.
3. She finishes a first draft of her literature review chapter and runs **Check my draft…**. It points out “3 paragraphs in a row that each cite only one paper” and “wording stronger than the evidence: ‘proven’”. Each item asks one question. Not a word of the draft is changed.
4. She makes the Word file with Pandoc, so the citations and the reference list follow APA 7.

## Tips

- A claim marked “To check” cites a paper that was retracted or an evidence note that can't be found. Look at the project page before you hand in your work.
- The outline, the gap cards and the draft check only ask. The argument and the claims are yours.
- The decision log is only ever added to. Write down why you changed an inclusion criterion: you will need it at your defense.
- An AI draft is a first draft, not an assignment. Follow the AI rules of your university, course or journal.

## At a glance

- **Claims** (optional, needs the Obsidian plugin, no AI): one sentence you can stand behind, with evidence notes that support it, contradict it, are indirect or are not comparable. They are listed on the project page under “6 Writing”. See [Evidence notes and claims](evidence-notes.md#write-a-claim).
- **Writing workbench** (optional, needs the Obsidian plugin, no AI, nothing goes online): your notes, your draft and your claims side by side, citations with one click, and a Word file with APA references. See [Writing workbench](workbench.md).
- **Draft synthesis check** (on by default, no AI): looks for paragraphs that each cover one paper, several citations without comparison, and wording stronger than the evidence. It asks one question per item and never changes your draft. See [below](#draft-synthesis-check).
- **Gap argument cards** (on by default, no AI): a card for a research gap on your topic page. First you make sure you haven't missed any studies, then you write why the gap matters. See [below](#gap-argument-cards).
- **Progress report** (on by default): what you read between two meetings, how the PRISMA counts changed, how many words you wrote, and your next goals. It uses data from Zotero and your vault and **needs no AI**; an AI summary is optional. → ZotMax button or Quick Commands → **Generate Progress Report (for Advisor)**
- **Advisor meetings** (on by default, no AI): candidate questions for your advisor in the progress report window, a decision log that is only added to, defense questions, and “Do this today” on the home page (needs weekly quests). See [below](#advisor-meetings).
- **Literature comparison** (on by default; runs only when you click, after you confirm the cost): choose 2 or more papers, or a whole collection. AI reads the AI notes and makes a comparison table, themes, methodological quality and research gaps, saved to Obsidian, a standalone Zotero note and a Notion page. → **Create Literature Comparison (AI)**
- **Literature review draft** (optional; off by default): turns a collection into a first draft of a literature review chapter, from the research question and outline you give. AI can cite only by [S#] labels, which ZotMax replaces with citekeys. You also get a checklist of numbers to verify and a Pandoc command. → **Draft Literature Review (AI)**
- **PICO table**: one table of your selected papers or collection, exported as a note, a CSV and an HTML file that Word opens. See [below](#pico-table).
- **Chinese APA**: only for papers written in Chinese. See [below](#chinese-apa).
- **Research brain**: [`research-brain/`](../../../research-brain/README.md) is a set of Claude Code / Codex CLI files for your Obsidian vault. Its slash commands work across papers (`/lit-compare`, `/research-gaps`, `/lit-review-draft`, `/inbox-triage`, `/review-prisma`). The plugin does the fixed steps for each paper; the research brain helps you think across papers.

> ⚠️ **A draft is not an assignment.** AI can misread results, attach a conclusion to the wrong paper, miss important studies or overgeneralise, and the checklist catches only some problems with numbers. Check every sentence, number and citation against the paper, rewrite it as your own argument, and follow the AI rules of your university, course or journal.

## Literature review outline by island

If a collection has sub-collections (islands), its topic page gets a folded section, “📝 Literature review outline (by island)”. It doesn't need the planet map. For planets and islands, see [Project page, home page and topic pages](project-page.md#planets-and-islands).

Each island gets a heading with its number of papers, study designs and direction of findings. Below it are **the questions this section should answer** and **up to 3 papers to read and cite first**: the highest level of evidence first, then the newest. Papers that Zotero marks as retracted are left out.

The questions come from fixed rules. For example:

| When | The outline asks or says |
|---|---|
| The findings diverge | “Why are the results inconsistent? Compare the populations, intervention doses and measures” |
| Most studies are not statistically significant | “Were the samples large enough? How wide are the confidence intervals? Could they have missed a real effect?” |
| The strongest evidence only reaches CEBM 3 or weaker | “say in your text that the evidence is limited” |
| There is a gap | “Why does it matter? Who would care? Which assumptions behind the existing studies do you disagree with?” |

The gap question looks beyond what nobody has studied: it also challenges existing assumptions (Sandberg & Alvesson, 2011). With gap argument cards on, it first tells you to make sure you haven't missed any studies.

ZotMax lists only questions and papers. You write the paragraphs.

**Prompts for your argument** (on by default) add:

- **Your claim.** Each island starts with “✍️ What is your claim in this section?”. Write one sentence under “✍️ My notes” at the bottom of the planet's topic page (the outline links to it). The outline is rewritten at every update; what you write there is kept.
- **🧭 Direction (AI first pass).** The island's studies are grouped by the direction of findings in their AI notes: Effective, No difference, Harmful, Inconsistent, Undecided. Each group lists up to 4 papers, strongest evidence first, with the CEBM level and “Verified”; the rest are shown as “n more”.
- **What your verified studies say.** This question appears when at least 2 studies with a direction have an appraisal you verified, one direction is clearly the most common among them, and it isn't the most common one among the other studies. The outline then asks “What do the better-quality studies say?” and gives the counts on both sides.
- **Certainty of evidence**, in the top line of the outline. If the planet's collection has a GRADE table, it lists the certainty of each outcome, e.g. “Fall rate ⊕⊕◯◯ Low”. An outcome you haven't rated down or up yet says “Not yet rated down or up (starts at: High)”; one with no studies ticked is marked “Not rated yet”. Without a table, it reminds you that the CEBM level describes the study design, not the certainty of evidence, which you judge with GRADE.
- **Your setting.** If you filled in “My setting” on the PICO question card, the top also asks how the settings of these studies differ from yours (nurse-to-patient ratio, patient characteristics, insurance coverage) and whether the results can be applied there (Burchett et al., 2011). On the planet map, every island's panel shows this question.

**To turn it off:** go to Settings → ZotMax → Sync → Notes folder. Untick “Add prompts for your argument to the literature review outline by island: …” to keep only the rule-based questions and the papers to read first. Untick “Add a “Literature review outline by island” to topic pages: …” to remove the whole section.

## Gap argument cards

“No one has studied this combination yet” doesn't mean the gap is worth studying. A gap argument card takes one gap and asks you to make sure you haven't missed any studies, then to write why it matters. It uses no AI. It is on by default (switch “Gap argument cards”; needs “Topic pages and dashboard”). Counting PubMed records connects to NCBI.

**Which gaps.** Only the two kinds you can argue for:

- an **intervention × outcome pair with no studies yet** on the evidence gap map (needs at least 2 papers whose AI notes have an intervention and outcomes);
- **3 or more RCTs but no systematic review**.

There are no cards for “the newest paper is from …”, “the samples are small” or “the findings diverge”.

**How to make one**

1. Right-click a collection → **ZotMax ▸ Gap argument cards (current collection)…** (or use Quick Commands). The window lists the gaps you can argue for and the status of each card. Cards never appear by themselves: click “Create Argument Card…”.
2. Check the PubMed search string first. It joins the MeSH terms and the English words from your synonym list with OR, separately for the intervention and the outcome, and says where the words come from. You can edit it; the change applies only to this card.
3. Click “Count PubMed Records and Create Card”, or “Create Card Only (no count)”.

If one side has no English words, ZotMax tells you to add a line under Settings → ZotMax → Organise → Synonym list. With only one side left, it can't be searched as “intervention AND outcome”: add words to the search string, or create the card without a count. If PubMed rejects the search string or can't be reached, no card is written; fix it and try again. To switch counting off and only get the search string: Settings → ZotMax → AI → Gap argument cards.

**What is on the card** (`30 Appraisal and Synthesis/Gap arguments/<topic> — <intervention> × <outcome>.md`)

- **A reminder** at the top: the gap is worked out from the words in the AI notes in your Zotero library (for “RCTs but no systematic review”, from the study designs). It is **not the result of a systematic search**. Different words for the same thing, a study design that AI got wrong, or a study that isn't in Zotero yet can all look like a gap.
- **Facts**: how many papers study this intervention with other outcomes, and this outcome with other interventions, with the newest year and links; the number of PubMed records for “intervention AND outcome” and the date of the count; links to the Cochrane Library and PROSPERO; and a search string to copy.
  - With records, the card says “**Possibly not a gap: look at these n records first**” and links to them in PubMed.
  - With 0 records, it reminds you that this doesn't mean there are no studies: try synonyms or the MeSH entry terms.
  - “RCTs but no systematic review” isn't counted. The card lists the RCTs and links to the Cochrane Library, PubMed systematic reviews and PROSPERO.
  - If a study of this pair later enters your library, the facts say so and the card stays.
- **✍️ Your answers** (ZotMax won't change this part): the tick box “Confirmed not a search miss”, and five headings:
  - Type of gap: contradictory evidence, knowledge, practice, methods, population or theory (Miles, 2017)
  - Why it matters
  - Who cares
  - Which assumption to challenge (Sandberg & Alvesson, 2011)
  - What filling the gap would change
- **❓ Follow-up questions**, when your reason is very short, says only that nobody has done it in your country, or just repeats the gap. The card then asks what is different about the local setting (the wording names Taiwan; read it as your own country) and adds four applicability questions about setting, intervention, outcomes and evidence (Burchett et al., 2011). They are only questions: your text isn't changed.

Tick the box **yourself, after you have looked at the count and the links**. ZotMax never ticks it for you: a count on its own proves nothing.

**Updates.** Each time the research dashboard is updated (or you click “Update Home and Topic Pages” on the project page), the facts and status are worked out again from your notes, offline. The PubMed count stays as it was. To count again, click “Count Again…” in the window: it uses the search string you edited. “Update Facts Only (no count)” keeps the old count. If you merge or change synonyms, the card still belongs to the same gap.

**Statuses**

- Not yet confirmed (may be a search miss)
- Possibly not a gap (PubMed records: n)
- Confirmed not a search miss
- Reason written: you ticked the box and filled in the type of gap and why it matters

**Where you see the cards:** under “Research gaps and next steps” on the topic page; after each of the 🌊 Unexplored seas on a planet's topic page (“Argument card: <status>” or “no argument card yet”); in the gap questions of the defense prep; and in the gap question of the literature review outline.

ZotMax doesn't judge whether a gap is worth studying.

## Draft synthesis check

A common problem in literature reviews is going paper by paper: one paragraph each, no synthesis. This check looks only at the shape of the writing and asks one question per item. It **doesn't change your draft, judge whether the content is right, or give a score**. It uses no AI and stays offline. It is on by default (switch “Draft synthesis check”).

**How to start.** ZotMax button or Quick Commands → **Check my draft…**, then choose a source and click “Start Check”.

- **A draft in the notes folder**: Markdown files under `40 Writing/` and its sub-folders, most recently changed first. Progress reports, draft checks, the decision log and the defense prep don't count as drafts.
- **Pasted text**, e.g. from Word: each line counts as one paragraph. Word files (.docx) can't be read directly yet.
- **Included list to compare with**: choose a review project (if you have only one, it is already selected) to add the check “Not on the included list”.
- **How many paragraphs in a row**, each citing only one paper, trigger a reminder: 3 by default (2–10). ZotMax remembers your choice; you can also change it in Settings → ZotMax → AI → Draft synthesis check.

**It reads only your own text.** Blocks that ZotMax generates (such as the AI literature review draft), comments, code, tables, embeds and callout titles are skipped. Headings aren't numbered, and a run of single-citation paragraphs never crosses a heading.

**Which citations it recognises.** Pandoc citations are matched with your Zotero literature notes by citekey, plain-text APA citations by first author and year.

- Pandoc: `[@wang2020]`, `[see @wang2020, p. 3; @chen2019]`, and `@wang2020` in the sentence. Email addresses don't count.
- In parentheses: `(Wang et al., 2020)`, `(Wang & Li, 2020; Chen, 2019a)`, `(Chen, 2020a, 2020b)` (counts as two papers), and “as cited in”.
- In the sentence: `Wang et al. (2020)`.
- “(2020 survey)” and “(n = 120)” don't count as citations.
- APA citations written in Chinese are recognised too.

**The five checks**

| Check | When it appears | What it asks |
|---|---|---|
| Paragraphs in a row with one citation each | 3 paragraphs in a row (you can change this) each cite only one paper | What do these papers agree on, or how do they differ? Could you open with a claim of your own and combine them into one paragraph? |
| Paragraphs open with the author | 2 or more of those paragraphs open with the author in the first sentence. A single paragraph that opens with the author is normal APA 7 and isn't flagged | What claim do you want readers to remember from each paragraph? |
| Several citations without comparison | A paragraph cites 3 or more papers but has no comparison word, such as however, whereas, in contrast, consistent or inconsistent | Do these papers agree? Where do they differ? |
| Wording may be stronger than the evidence | You wrote “prove”, “proven”, “strong evidence” or “Level 1”, but the studies you cite reach CEBM 3 at best (or have no level yet), or none has a verified appraisal. Negated wording such as “not proven” doesn't count | Does this wording match the strength of the evidence? What is the certainty of this outcome in your GRADE table? |
| Not on the included list | You chose a review project and the paper isn't on its full-text included list | Is it background here, or used as evidence? |

**The result is a separate note:** `40 Writing/Draft checks/<draft name> check.md` (for pasted text, `Pasted text <date> check.md`).

- Each item gives the paragraph number, the start of the paragraph and the question.
- Citations that match nothing in Zotero are in a folded section: is the first author or year written differently in Zotero, or is the paper not there yet?
- If a check note with the same name belongs to another draft, or is a note of your own, it isn't overwritten; the new one is saved as `<folder> - <draft name> check.md`.
- If an item doesn't apply, tick “Ignore this item” in the note. The next check moves it to “Ignored”. If you rewrite that paragraph, the item comes back.
- Your “✍️ My notes” are kept.

**Nothing is ever written to the draft itself.** Without a notes folder you can only paste text. The result is then copied as Markdown, and levels of evidence and the included list can't be compared.

## Progress reports and advisor meetings

### Progress report

ZotMax button or Quick Commands → **Generate Progress Report (for Advisor)** creates `Zotero/40 Writing/Progress report/<date>.md`.

**The window**

- **Report period**: from the date of your last report to today; the first time, the last 14 days.
- **Sections to include**, **Questions to discuss this time** and **Goals for next time** (one per line).
- **AI “Period summary”**: not ticked by default. It is written only from the data in the report (80–140 words), and you see the estimated cost first. Numbers in the summary that aren't in the report are marked ⚠️.
- **Copy the plain text** when it's done: ticked by default, ready to paste into a message or email.
- **Also write it to a Notion page…**: available when you have a Notion token and a parent page. The same day updates the same page.
- With “Advisor meetings” on, three more parts: “Candidate questions for my advisor”, “Decided last time: add to the decision log?” and “Check these yourself first”. See [Advisor meetings](#advisor-meetings).

**What the report contains**

- **Reading this period**: papers you marked as read or cited, papers added, new AI notes, and appraisals you verified. Changes of reading status count only from when ZotMax began recording them (up to 20 per paper, kept for two years).
- **🪐 Island development** (if you have planets and the planet map is on): each island's development from the start to the end of the period, e.g. “Falls › Exercise: 🌱 LV1 24 → 🏘️ LV3 60 (+36)”, with islands that levelled up first. It is recorded when the research dashboard is updated and something changed. Island quests finished in the period are listed here too.
- **Systematic review progress**: for each review project, the counts from identification to screening, full-text assessment and inclusion, with the change since the last report, e.g. “included 6 (+2)”. If there is a search health check, the same line gives its number of reminders and your reason for stopping the search, or says you haven't written one. The numbers come from the last PRISMA you generated, so generate it again first if you need the latest.
- **Writing progress**: drafts in `40 Writing/Literature review/` changed in the period, and the change in the number of words you wrote yourself (outside the automatic blocks). With draft checks, one more line gives how many drafts were checked and how many items are left to review.
- **New-paper tracking**: papers imported from the daily PubMed list and those you ticked as looked at. With a topic search bot, also how many you imported from it and how many are still waiting.
- **Questions and goals for next time**: last time's goals become a checklist, “Review of last time's goals”. This time's questions are a numbered list; a question that starts with [Decision] or [Stuck] gets a tick box, shown as ☐/☑ in the plain text and in Notion.

**Generating it again on the same day** rewrites only the automatic block. Your ticks, and the questions and goals you edited, are kept.

**Turning it into Word.** Run the Pandoc command at the end of the report in the `Progress report` folder; ZotMax puts the filter `zotero-bridge-report.lua` there. If `40 Writing/Literature review/` has a `reference.docx` (or a .docx with “reference” or “template” in its name), the command adds `--reference-doc` so that your Word file uses its styles.

**Board view** (the default) puts cards above the full report: four numbers under “Progress this period” (finished reading, added, AI literature notes, appraisals verified) and “Highlights of this period” (goals reached, papers included in each review project, writing, new papers, and island development if you have it). The Pandoc command is folded away. The cards don't appear in the Word file or the plain text.

### Advisor meetings

Before a meeting, decide what to ask. Afterwards, record what was decided. Before your defense, prepare for the committee's questions. ZotMax sorts your own appraisal, screening and GRADE records by fixed rules, **with no AI and no network**. What to ask and how to answer is up to you.

It is on by default (switch “Advisor meetings”, below “Progress report”). You can turn each part off in Settings → ZotMax → AI → Advisor meetings.

**Candidate questions for my advisor** (in the progress report window)

They come from these places, in this order:

1. items and sentences you marked “Ask my advisor” on the appraisal form or in the ZotMax panel
2. items where you and the appraisal coach disagree and you haven't decided
3. items where reviewers A and B disagree
4. one item judged “Unclear” in several papers
5. GRADE downgrades without a reason
6. reminders from the PRISMA consistency check

- **At most 6, none ticked.** Each kind gives 2–3 at most, and ZotMax tells you how many are left out. Only what you tick goes into “Questions to discuss this time”, and you can edit the wording first. Each has a “Why it's listed” line and a link to the note it comes from. If you fold the list, it stays folded next time.
- The questions are about how a paper is written and how to judge it, e.g. “Smith 2022, item 3 “…”: how should I judge what the paper says? (My answer: Unclear)”.
- **“Unclear” is often the right answer**: the paper really doesn't say. So an item is combined into one question only when it is “Unclear” in 2 or more papers (you can set 2–10). “Unclear” answers from an AI first pass that you haven't verified don't count.
- **[Decision] / [Stuck]**: give a question a tag in the list, or type it at the start of the line. [Decision] is something your advisor has to settle; [Stuck] is something you need help with. Both get a tick box in the report. Tick it in your notes when it is settled. Next time, the ones without a tick carry over as questions; if one is solved but you forgot to tick it, delete its line in the window. In reports made with 1.3.1 or earlier, [Stuck] has no tick box, so those lines don't carry over. The ticked [Decision] ones appear under “Decided last time: add to the decision log?”: tick them there, add the reason, who raised it and a category, and they go into the decision log. The entry has the date of the last report, and each question is recorded only once.
- **Check these yourself first**: quotable sentences in AI notes marked “⚠️ Not found in the full text” or “⚠️ No full text to check against” are your own to-do. The window lists which papers have how many, folded, and they **don't go into the report**.
  - “Add to Next Goals” adds a line such as “Check the 2 unverified sentences in the AI note on “…” against the paper”.
  - If you are still unsure after checking, tick “Ask my advisor” next to that sentence in the ZotMax panel, under “⚠️ Sentences not verified yet”. A sentence that a later check finds in the full text is no longer listed.
  - These ticks are kept in this computer's Zotero settings (100 sentences at most) and don't move to another computer.
- **Appraisal form**: each item has an “Ask my advisor” tick box. For dual appraisal you can fill in “Reviewer B:” (e.g. “Advisor”); a disagreement then becomes a question such as “…reviewer B (Advisor) judged “No”. Which judgement should we go with?”

**Decision log** (`40 Writing/Decision log.md`)

- **To add an entry:** ZotMax button or Quick Commands → **Decision log: add an entry…**. Fill in the date, decision, reason, who raised it (Me, Advisor, Joint decision, Committee member) and a category (Year limits, Language limits, Inclusion and exclusion, Databases and searching, Protocol deviations, Other). You can also add entries from the progress report.
- **It is only ever added to.** ZotMax writes one entry at the end of the file and never changes or deletes an old one. To correct something, add a new decision. If the file can't be read, nothing is written, so your log is never replaced by a new file.
- **You can write entries by hand** in the same format (`2026/10/03` works too; without a “Decision:” line, the heading is used):

  ```
  ### 2026-10-03 | Include only studies from 2015 onwards
  - Decision: Include only studies from 2015 onwards
  - Reason: the guideline was revised in 2015
  - Raised by: Advisor
  - Category: Year limits
  ```

- **For the methods chapter**: the automatic block at the top sorts the entries by category, each with its reason and who raised it. Use it when you explain protocol deviations and year or language limits. It is rewritten with every new entry; the entries below are left alone.

**Defense questions** (`40 Writing/Defense prep.md`)

ZotMax button or Quick Commands → **Defense questions: update the prep note** picks questions by rules from the current state of your project, each with its source, in four groups:

- **Searching**: only 1–2 databases searched (or none recorded), reasons for limits and year limits, studies not in English, citation searching (how many rounds, why you stopped), trial registers and grey literature, whether someone reviewed the search strategy (PRESS), and how duplicates were removed. Source: PRISMA-S items 1, 3, 5, 9, 14 and 16.
- **Appraisal**: why this appraisal tool, what you do when two reviewers disagree and what κ means. With one reviewer: how you kept your judgements consistent. Source: CASP/JBI; Landis & Koch (1977).
- **Certainty of evidence**: whether the conclusion changes without the weakest study, how you write about outcomes with low or very low certainty, the reasons for rating down, and, without a GRADE table, how you judged the certainty of each outcome. Source: GRADE.
- **Gaps and applicability**: whether results from other countries apply to local patients (CASP RCT item 10; the note's wording names Taiwan). With a gap argument card or a PICO question card: why the gap matters and how you know you haven't just missed the studies (Sandberg & Alvesson, 2011).

**You write the answers**, under the matching headings in “✍️ My answers”. An update rewrites only the list at the top (✅ answered, ⬜ not yet, and the source) and adds headings for new questions at the end. Your answers aren't changed. A question that no longer comes up is listed under “Not applicable now (your answers are kept)”.

**“☀️ Do this today” on the home page.** With “Weekly quests” on (needs the planet map) and at least one planet, the home page shows one more card at the top of “🪐 My planets”: one open task from this week's quests. Appraisals to verify come first, then AI notes to add, then papers to finish. When you have done it, the next update of the research dashboard ticks it and picks another. To turn it off, untick “Add “Do this today” to the planet card on the home page: …” in Settings → ZotMax → AI → Advisor meetings.

## Literature comparison

1. Select 2 or more papers (or right-click a collection) and choose **Create Literature Comparison (AI)**. The limit is 60 papers at a time, and each run costs one API call. Generate AI notes for the papers first if you can; for papers without one, ZotMax uses the abstract and your highlights.
2. You get:
   - **In your notes folder**: `Zotero/30 Appraisal and Synthesis/Literature comparison/Literature comparison <collection> (N papers) <date time>.md`, with links to the literature notes and APA 7 references. The references come from Zotero's data, not from AI.
   - **In Zotero**: a standalone note (tag `zotero-bridge-synthesis`) in the collection, related to the papers it compares.
   - **In Notion**: a sub-page with real tables, if you filled in “Notion parent page for literature comparisons”.
3. To change the format, edit “Comparison table template” in Settings → ZotMax → AI → AI service.

In the board view (the default), a “Papers compared” card above the table shows the number of papers and range of years, the strongest evidence, and bars for study designs and levels of evidence, taken from the AI notes. The references are folded, and “✍️ My notes” is at the end.

## Literature review draft

1. Right-click a collection (or select 2 or more papers) and choose **Draft Literature Review (AI)**.
2. Fill in the **Research question/aim** (used in the last section, “Summary and research gaps”) and the **Topic outline** (one section per line; leave it empty and AI works out 3–6 themes). Both are saved for this collection.
3. Confirm the estimated cost. It is one API call, counted under “AI usage this month”.
4. You get:
   - **In your notes folder**: `Zotero/40 Writing/Literature review/Literature review-<collection>.md`. Citations are `[@citekey]`, the same citekeys as in `references.json` and your literature notes. At the end are a “⚠️ Verification checklist” and a Pandoc command. If a cited paper is missing from `references.json`, that file is exported again.
   - **In Notion**: a sub-page, if you filled in a parent page. Citations are plain text, with APA references and the checklist. Generating it again updates the same page.
5. To make a Word file, run the command from the note in `Zotero/40 Writing/Literature review`, for example:

   ```bash
   pandoc "Literature review-Thesis.md" --citeproc --bibliography "../../90 System/references.json" --csl ../../../apa.csl --lua-filter zotero-bridge-draft.lua -o "Literature review-Thesis.docx"
   ```

   Put `apa.csl` in the top folder of your vault (see [Write in Obsidian and make an APA Word file with Pandoc](#write-in-obsidian-and-make-an-apa-word-file-with-pandoc)). ZotMax puts `zotero-bridge-draft.lua` in the same folder as the draft; it leaves the `%%` markers, callouts, checklist and “My notes” out of the Word file.

**How ZotMax keeps the draft in check**

- It uses the papers' AI notes first (study design, sample size, level of evidence, appraisal). For papers without one, it uses the abstract and your highlights.
- AI can use only the labels `[S1]`, `[S2]` and so on, which ZotMax replaces with citekeys. AI never writes authors, years or references itself. A label that isn't on the list is shown as **(⚠️ unknown source S9)** and goes on the checklist.
- Numbers in the draft (sample sizes, percentages, p values, effect sizes) are compared with the AI notes, study data, abstracts and highlights of the cited papers. Numbers not found there go on the checklist; the text isn't changed. ZotMax doesn't compare with the full PDF, so “not listed” doesn't mean “correct”.
- Generating it again overwrites only the automatic block. To edit the draft, copy it outside the markers or into your thesis file first.

In the board view (the default), a “Draft status” card at the top shows the research question, how many papers are cited (and how many have no AI note), the length and how many items to check against the papers, next to the checklist. The draft and the references stay open; the table of citation keys and the Pandoc command are folded. The Word file has only the draft and the references.

## PICO table

For the question card itself, see [1 Research question: PICO question card](1-question.md#pico-question-card-and-pico-table).

**To export the table:** select papers or a collection → **Export PICO table (selected items or collection)…**. Once a collection has screening decisions, only the studies included at full text are listed. The window shows the number of papers, how many have no AI note yet (their rows will be empty), your PICO, where the files go, and whether to add a CSV, a Word version and a Notion page.

- **Columns**: Literature (a link to the note), Study design (with the sample size), P Population, I Intervention, C Comparison, O Outcome, Main results (the first three points in the AI note), Evidence level (CEBM/JBI), Appraisal, and Match to my question if the collection has a question card. Values come from the AI notes. An appraisal form you have worked on replaces the AI appraisal, and the cell says “Verified”, “In progress” or “AI first pass”.
- **Retracted papers** have ⛔ in front of them (a “Retraction” column in the CSV). Below the table, ZotMax asks once how you will handle them in your review.
- **Match to my question** only compares words. ✓: the paper and your question card share words for this element. ?: no shared words, though it may be the same thing in other words. —: the paper has no data for it. Read the paper to judge whether it really matches.
- **Search terms (for the methods chapter)**: if you ticked terms on the question card, the note lists them after your PICO. The “PICO of my question” part of a PRISMA note doesn't.
- **🔎 Suggested search terms (from these papers)**: below the table, the terms, how many papers use each, and whether it is already on your question card (✓). With 4 or more papers, only terms shared by at least 2 are listed. Terms without a ✓ are candidates for your search strategy; check them in the MeSH Database.
- **Board view** (the default): two rows of cards above the table, “PICO of my question” (question, P/I/C/O, how many papers share words with each, search string) and “Literature” (number of papers, strongest evidence, study designs, first 8 suggested terms). Explanations and the full list of terms are folded.
- **Where it goes**: `Zotero/30 Appraisal and Synthesis/<collection> PICO table.md`, next to the PRISMA note. Without a notes folder it goes to the folder you chose in the settings, or else to Downloads. Exporting again overwrites only the automatic block; “✍️ My notes” are kept.
- **Also created**: `<collection> PICO table.csv` (opens in Excel, with more columns such as authors, DOI, setting, measures and appraisal status) and `<collection> PICO table.html` (opens in Word as a table; you can save it as .docx). If you filled in “Notion parent page for PRISMA pages”, you can update a Notion page too.
- **After the export**: a window lists what was written and how many papers have no data. **Copy as Table** puts your PICO and the table on the clipboard, ready to paste into Word; **Open Folder** shows the files.

> ⚠️ P, I, C, O, the main results and the level of evidence are an AI first pass, not data you have checked. Check every cell against the paper before you use it in a report, and judge the level of evidence again with the grading system you use. In the Appraisal column, only what is marked “Verified” is your own conclusion.

## Exports

- **Bibliography file**: exports your library to `Zotero/90 System/references.json` (CSL JSON, with BibTeX if you like). Each entry's id is the `citekey` of the note, so you can write with `[@citekey]` and let Pandoc make an APA 7 Word file. → ZotMax button or Quick Commands → **Export Bibliography to Obsidian**; right-click a collection → **ZotMax ▸ Export Bibliography of Selected Collection**; settings under Settings → ZotMax → Sync → Bibliography file.
- **CSV files** open directly in Excel (UTF-8 with BOM): literature comparison, PRISMA, appraisal summary, PICO table and citation searching. The PICO table also has an HTML file that Word opens, and “Copy as Table”.

## Chinese APA

This setting only matters if you cite papers written in Chinese; most international students don't need it. It gives those papers Chinese APA 7 references: full author names, Chinese punctuation, and Chinese papers listed before English ones. It is on by default, and you can safely leave it as it is: English papers keep the normal APA 7 format, and citekeys and file names don't change.

If you do cite Chinese papers, the settings are in Settings → ZotMax → Sync → Chinese papers and Chinese APA. The formats, sources and limits are in the [Chinese guide](../6-write.md).

## Chinese APA in Word

Zotero's own APA style has only English rules, so papers written in Chinese come out wrong in Word. **Install the Chinese APA style for Word** adds two citation styles to Zotero that mix Chinese and English: one with the punctuation common in theses in Taiwan, one for the Taiwan Nurses Association's journals. In Word's list their names are in Chinese: choose 「APA 7 中英混排（臺灣，ZotMax）」 for a thesis, 「APA 7 中英混排（臺灣護理學會，ZotMax）」 for the journals. English papers look the same as in the official APA style.

If you cite only English papers, you don't need this: choose Zotero's own “APA Style 7th edition” in Word. If you do cite Chinese papers, their Language field must be `zh-TW`, and the styles work only in Zotero's Word and LibreOffice plugins, not in Pandoc. The steps, downloads and limits are in the [Chinese guide](../6-write.md).

## Write in Obsidian and make an APA Word file with Pandoc

> Prefer not to use commands? **Export to Word** in the [Writing workbench](workbench.md) needs no Pandoc.

### Bibliography file, citekeys and the Pandoc command

**1. Export the bibliography file**

| How | What you get |
|---|---|
| ZotMax button or Quick Commands → **Export Bibliography to Obsidian** | `Zotero/90 System/references.json`: everything in My Library and your group libraries |
| Right-click a collection → **ZotMax ▸ Export Bibliography of Selected Collection** | `Zotero/90 System/references-<collection>.json` (with sub-collections); the citekeys are the same as in the main file |
| Settings → ZotMax → Sync → Bibliography file → “Update the bibliography file at each sync (…)” (off by default) | `references.json` is updated after each sync; nothing is written if nothing changed |

- The main file holds your whole library. Pandoc lists only what you cite, and you can cite papers that have no note yet.
- For BibTeX (e.g. for LaTeX), tick “Also export references.bib (…)”. It uses Zotero's own exporter and the same citekeys.

**Where citekeys come from** (the same as `citekey` in your literature notes):

1. Zotero's own **Citation Key** field (Zotero 10 and later)
2. Better BibTeX's citekey, if you have it installed
3. Otherwise ZotMax makes one: first author's last name + year + first word of the title (skipping the, a, of and so on), e.g. `chen2024effects`. If two are the same, the one added later gets a, b, c.

Generated citekeys are stored in `Zotero/90 System/.zotero-bridge-citekeys.json` and stay the same. A deleted paper's citekey is never given to another paper. A citekey does change if you change the first author, the year or the first word of the title. For papers you will cite for a long time, fill in Citation Key in Zotero.

**2. Install Pandoc and the APA 7 style.** Install [Pandoc](https://pandoc.org/installing.html) (2.11 or later). Download [`apa.csl`](https://github.com/citation-style-language/styles/blob/master/apa.csl) from the official CSL style repository ([direct download](https://raw.githubusercontent.com/citation-style-language/styles/master/apa.csl)) and put it in the top folder of your vault.

**3. Cite in Obsidian**

| You write | APA 7 output |
|---|---|
| `[@chen2024effects]` | (Chen, 2024) |
| `[@chen2024effects, p. 5]` | (Chen, 2024, p. 5) |
| `@chen2024effects` | Chen (2024), as part of the sentence |
| `[@chen2024effects; @lee2021sleep]` | (Chen, 2024; Lee, 2021) |

Pandoc puts the reference list at the end of the document. Just end your thesis with the heading `# References`.

**4. Make the Word file** (run this in the top folder of your vault):

```bash
pandoc thesis.md --citeproc --bibliography "Zotero/90 System/references.json" --csl apa.csl -o thesis.docx
```

- To use your university's fonts, line spacing and margins, prepare a Word file with the right format and add `--reference-doc template.docx`.
- Pandoc doesn't convert `[[internal links]]`. Change them to plain text in the file you hand in.

**5. (Optional) Preview while you write.** Install the community plugin **Pandoc Reference List** and enter the full path of `Zotero/90 System/references.json` and `apa.csl`. A sidebar then lists the papers cited in the note, which helps you spot mistyped citekeys.

**Papers written in Chinese:** Pandoc formats them by English rules, because no Chinese APA style works with it. The workaround is in the [Chinese guide](../6-write.md).
