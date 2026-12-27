# 1 Research question: topic wizard, PICO question card and search terms

[User guide](README.md) › 1 Research question

**In short**: turn “I want to study falls” into one question that you can search for and answer. The research topic wizard takes you from a one-sentence topic to keywords, MeSH, a search string and a daily PubMed bot. The PICO question card writes your question as P, I, C and O, and its search terms table turns the terms you tick into search strings and a keyword table for your methods chapter. **AI only suggests keywords. You tick every term yourself, and papers always come from PubMed.**

## Where the commands are

| Command | Toolbar, ZotMax button | Right-click, ZotMax ▸ |
|---|---|---|
| Research topic wizard… | 1 Research question | collection |
| PICO question card (current collection)… | 1 Research question | collection |

“—” means the feature is off in the standard settings. Once you turn it on, its command appears under “More…”. Quick Commands (`Ctrl+Shift+P`, macOS `⇧⌘P`) finds every command. Exporting the PICO table is described in [6 Writing](6-write.md#pico-table).

## Switches

| Switch | Standard | Notes |
|---|:-:|---|
| PICO question card and PICO table | ✅ | No AI |
| Research topic wizard | ✅ | Needs “PICO question card and PICO table”; connects to PubMed |

**Without Obsidian**: the wizard and the question card are both saved in Zotero, so they need no notes folder. Two things are saved as files: the search log note from the wizard's last step (“Record”) and the bot's daily list. The first time, ZotMax asks which folder to put them in (see [Where notes go](setup.md#where-notes-go)).

## Example (made-up data)

Mei is a first-year master's student. She wants to write about “the effect of exercise interventions on falls in community-dwelling older adults”.

1. In Zotero she creates a collection called “Falls in older adults”, selects it, and clicks the ZotMax button → “1 Research question” → **Research topic wizard…**.
2. She writes her topic in one sentence, presses “Copy Prompt” and pastes the prompt into the AI her university provides. She pastes the whole answer back and presses “Read Keywords”. The wizard lists the terms the AI suggested, all **unticked**. She ticks falls, older adults, exercise and community-dwelling, and types one more herself: balance training. (Terms you type are ticked by default.)
3. She presses “Check 5 English Terms with NLM (connects to NCBI)”. NLM returns the headings Accidental Falls, Exercise and Independent Living, unticked. She ticks the first two.
4. The wizard builds the search string, and she tests the number of hits (for example, about 1,200). If there are too many, she goes back a step and narrows the search.
5. She creates the daily PubMed bot for this collection (from then on it belongs to [3 Daily new papers](3-inbox.md)). The wizard writes the keywords into the search terms of the PICO question card.
6. She opens **PICO question card (current collection)…** and writes: P, community-dwelling adults aged 65 and over; I, balance training; C, usual care; O, falls. The guiding question under O asks “What is measured, when, and with which tool?”, so she changes O to “number of falls within 12 months”. Then she writes the full question in her own words.

“1 Research question” on the [project page](project-page.md) now says ✅ Done, and the next step points to “2 Searching”.

## Tips

- Select the collection before you open the wizard or the question card. One collection is one research project, and the search log, PRISMA and the PICO table all follow it.
- Terms you don't tick never go into the search string. You need to check MeSH and CINAHL headings yourself: ZotMax doesn't translate, and it doesn't guess CINAHL headings from MeSH.
- “My setting” on the question card appears again in the literature review outline and in GRADE. One sentence about where you work (for example, “regional hospital, one nurse to 8 patients”) is well worth writing.

## At a glance

- **Research topic wizard** (on by default; needs “PICO question card and PICO table”; connects to PubMed): for graduate students who are just starting to look for papers. It goes from a one-sentence topic to a daily PubMed bot in six steps: Topic → Keywords → MeSH → Search string and hits → Daily bot → Record. Any AI can suggest the keywords (no API key needed), and **you tick every term yourself**. **AI only suggests keywords; papers always come from PubMed.** → Right-click a collection → **ZotMax ▸ Research topic wizard…** (or the toolbar button, “1 Research question”, or Quick Commands). Settings: Settings → ZotMax → Find literature → Research topic wizard.

- **PICO question card**: one PICO/PICOT card for each research project (collection). It holds the question type (treatment, diagnosis, prognosis, etiology, qualitative), P, I, C, O, time, your setting and the full question. Each field has a guiding question below it, and the “Focus check” only looks at what you wrote (no AI). The search string goes straight to PubMed, CINAHL, Cochrane, Google Scholar and Airiti (華藝, Chinese-language). Its **search terms** table lists the Chinese terms, English free-text terms, MeSH and CINAHL headings for P, I and O. Only the terms you tick go into the search strings, and you can copy a keyword table for your methods chapter. You write the question. → The ZotMax button or Quick Commands, or right-click a collection → **ZotMax ▸ PICO question card (current collection)…**

## Research topic wizard

Select a collection on the left as your research topic (for example, “Falls”), then open the wizard. Without a collection, it asks you to select one first. For that collection, the wizard fills in the search terms of the PICO question card and sets up a daily PubMed bot. You can go back from every step. If you cancel before you press the button in step 5, nothing is saved.

**Why AI only gives keywords**: when you ask an AI to list papers, you often get references that are made up or have errors (Walters & Wilder, 2023, *Scientific Reports*, 13, 14045). So the wizard asks AI only for keywords, and all papers come from PubMed. The bot searches, ranks and imports without any AI.

**1. Topic**: write your research topic in one sentence (for example, “the effect of exercise interventions on falls in community-dwelling older adults”). If you have already asked an AI, you can paste its answer here too.

**2. Keywords**: there are three sources, and you can mix them.
- **A. No API key: ask any AI**: press “Copy Prompt”, paste it into Claude, ChatGPT, Grok, Gemini or any other AI (free versions work too), paste the whole answer back, and press “Read Keywords”. The prompt contains only your topic and no other data. It asks the AI to list keywords only (Chinese, English and synonyms), with no papers and no search string, in this fixed format:

  ```
  ZOTMAX-KEYWORDS
  P Chinese: 社區長者; 老年人
  P English: older adults; elderly
  P MeSH: Aged
  I Chinese: … (I, C and O each have the same three lines)
  END
  ```

  The Chinese keywords are for Taiwan's Chinese-language databases. If you don't need them, just leave them unticked.

  It doesn't matter if the AI ignores the format: the wizard reads what it can. It understands headings such as “P – Population:”, Chinese and English subheadings, and tables. Commas inside brackets or quotation marks don't split a term, and MeSH headings with a comma, such as `Diabetes Mellitus, Type 2`, stay whole. References, links, search strings (also in code blocks) and explanations are skipped. Terms that can't be matched to an element go under “No element yet”; they are used only after you choose an element.
- **B. Ask the AI you set up** (optional): this button appears only when “AI literature notes” is on and an API key is filled in under Settings → ZotMax → AI (not with an AI website). The AI is called **only when you press the button**. Only the research topic is sent, and the cost counts towards “AI usage this month”.
- **C. Type your own**: choose the element and type your terms, separated by “;” or “、” (the Chinese comma).

**Terms from an AI are never ticked by default.** Read them, then tick the ones you want. Terms you type are your own, so they are ticked straight away. Each term shows where it came from, such as “ChatGPT (pasted answer)” or “Added by me”. Terms the AI called MeSH are marked “MeSH, says the AI”.

For each element you can tick at most 20 English terms and 10 Chinese terms (and at most 5 MeSH headings in the next step). The limits are the same on the PICO question card, so every term you tick goes into the search string and the card, and nothing is dropped without telling you. If you tick one more when an element is full, the box unticks itself and ZotMax tells you which term stayed unticked. Untick another term in the same element first. The number of ticked terms is shown next to each element.

**3. MeSH**: MeSH headings named by the AI are not used as they are. The button “Check … English Terms with NLM (connects to NCBI)” looks up every ticked English term in the MeSH database of the US National Library of Medicine (NLM). It first checks whether the term is a heading, or an Entry Term of one. If not, it checks which headings NLM maps the term to. There are four possible results:
  - ✅ The term is a MeSH heading.
  - ↪ The term is an Entry Term of a MeSH heading.
  - MeSH doesn't have the term, and the headings NLM returned are listed. You decide whether they mean the same concept.
  - NLM found nothing, so the term is used only as a free-text term (`[tiab]`).

More about this step:
- If the AI called a term MeSH but NLM has no such heading, you see “⚠️ The AI said “…” is MeSH, but NLM has no such heading.” If it is only an Entry Term, you are told the real heading.
- You tick the headings and Entry Terms to use (none by default). Ticked Entry Terms are used as free-text terms. You can tick at most 5 headings per element. Truncated terms (with `*`) are not checked. At most 20 English terms are checked at a time; the rest are listed and used only as free text.
- If you go back and tick new English terms, or if some checks failed (for example, the network dropped), a button appears again: “Check Newly Ticked Terms: …” or “Retry the … English Terms That Failed Last Time”. It checks only those terms. Earlier results and the headings you ticked are kept.
- You can also skip the check and go on (for example, when you are offline). The search string then uses only the free-text terms you ticked.

**4. Search string and hits**: the wizard builds a PubMed search string from the terms you ticked: OR within an element, AND between elements. MeSH headings get `[Mesh]` and other terms get `[tiab]`. Terms for C (Comparison) are left out of the search string, because comparison groups are often not mentioned in the title or abstract and you would miss papers. They stay in the search terms on the question card. You can edit the search string directly, and then it is your own. “Go Back to ZotMax's Search String” undoes your edits. Press “Test the Number of Hits (connects to PubMed)” to see:
- A sentence about the number of hits, which depends on the question type on the card, for example “PubMed found … papers. … You can take 2–3 papers you know must be found and see whether they are in the results.” It also tells you how many papers PubMed added in the last 30 days. Newly added papers are what the daily bot looks for each day.
- **Search string check**: a search string you haven't edited isn't checked (“ZotMax generated this search string, so it isn't checked”). If you edited it, you get reminders and see how PubMed reads it.

**5. Daily bot**:
- If this collection has no topic search bot yet: “**Create Daily Bot**” creates one with this search string. It searches PubMed every day and looks for new studies citing your core papers every week. It ranks them against your PICO and lists them as an Obsidian checklist. **Only the papers you tick are imported.** The core papers are the default ones: studies included at full text or, if there are none, papers you have read or cited.
- If it already has a bot: “**Update the Bot's Search String**” **changes only the search string** (and turns on the daily PubMed search if it was off). Core papers, exclusion terms, citation sources and papers already seen are kept.
- If “Topic search bot” is off, the button says “Turn On Topic Search Bot and Create”. The feature is turned on only when you press it.
- **“Queue ticked papers for AI notes after the import”** (ticked by default): after you tick and import papers from the list, AI notes are generated for them with the provider in Settings → ZotMax → AI, and the papers are synced. As in a normal sync, you confirm the cost first when there are many papers. With an AI website nothing is generated automatically: right-click a paper → AI note by copy and paste. When “AI literature notes” is off, only the bibliographic data is synced. AI only writes the notes; the papers still come from PubMed.
- If you don't want a bot: “Skip the Bot, Just Record”.

**6. Record**:
- The **PICO question card** of this collection: the ticked terms, MeSH headings and Entry Terms are added to its search terms. Terms already on the card are kept, and terms suggested by an AI are marked “Suggested by AI”. If the terms already on the card fill up an element, step 5 and the last page list the terms that don't fit; the search string and the bot still use them. A line is added at the top of the card: “Research topic (research topic wizard, date): … · Keywords from: … · PubMed: … papers”. The P, I, C and O fields and the question are not touched: you write the question.
- **Search log** (when “Search log and PRISMA-S” is on): one “**Exploratory**” entry with the search string, the number of hits and how PubMed read it (only if you tested the hits). Its notes hold the topic, the keyword sources, the MeSH that was checked, whether ZotMax built the search string or you edited it, and whether a bot was created. To report this search in PRISMA, press “Make Formal” in the search log.
- At the end you can press “Search Once Now” or “Open PICO Question Card”.

**Network**: the wizard connects to NCBI only when you press a MeSH check button (“Check … with NLM”, “Check Newly Ticked Terms”, “Retry …”) or “Test the Number of Hits”. It sends the email and API key you filled in under the NCBI settings, and makes at most 3 requests per second (10 with an NCBI API key).

**Setting** (Settings → ZotMax → Find literature → Research topic wizard): “When creating a daily bot, tick “Queue ticked papers for AI notes after the import” by default” (on by default). It sets only the starting value in step 5, and you can change it each time.

## PICO question card and PICO table

The first step of evidence-based practice is to write your clinical question as PICO. In ZotMax this card belongs to your research project, so your searches, the PRISMA note and the evidence table all carry it. Neither feature calls an AI. Only “Look Up MeSH” in the search terms connects to NCBI. Both are on by default (switch: “PICO question card and PICO table”).

<p align="center"><img src="../../images/en/pico-card.png" width="560" alt="The PICO question card for Falls prevention: a question type menu, then a field for population, intervention, comparison and outcome, each with a guiding question below it"></p>

**1. Write the question card**: select a collection (your review project) on the left, then use the ZotMax button or Quick Commands → **PICO question card (current collection)…**. With no collection selected, you get the card of the whole library.
- **Question type**: Treatment/prevention, Diagnosis, Prognosis, Etiology/harm, or Meaning/experience (qualitative, using PICo: participants, phenomenon of interest, context). The labels and hints change with the type. Open “Not sure which kind? Try these questions” to see one yes/no question and an explanation for each type. This only explains; you still choose the type yourself.
- **Elements**: one field each for P, I, C and O, with a guiding question below (for example, “Who? Age, disease or condition, setting (ward, community…). “Patients” alone is too broad…”). “Time (T, optional)” and “My setting (optional)” can stay empty; you'll need your setting later to judge whether a study applies to you.
- **The full question**: press “Build from the Fields” for a starting point (for example, “In inpatients aged 65 and over, what is the effect of nurse-led exercise compared with usual care on fall rate?”), then put it in your own words.
- **Focus check**: shows, while you write, what would make the question hard to search or answer:
  - The population or the outcome is missing.
  - The intervention and the comparison say the same thing.
  - One card has two interventions.
  - There are more than 3 outcomes.
  - P, I and O have no English words (English-language databases won't find anything).
  - Your setting is empty.
  - For a meaning/experience question with no qualitative research words in P, I, C or O, it suggests adding qualitative, interview*, phenomenolog*, grounded theory or focus group*, and searching CINAHL (Booth, 2016; Methley et al., 2014).
  - For a diagnosis question whose fields contain words such as sensitivity, specificity or accuracy, it reminds you that these words usually stay out of the search string. Search with the index test/tool (I) and the condition to diagnose (O) instead.

  These are fixed rules, not AI.
- **Search terms** (below the focus check): one block each for P, I and O (P, I and Co Context for a meaning/experience question). It lists the synonyms in a table, and **only the terms you tick go into the search strings**.
  - **Chinese terms** and **English free-text terms**: these start with the words in the card's fields (Chinese and English apart, ticked). Other names from the same group in your synonym list are shown too, but unticked. You can add your own terms (`*` truncates English terms) and remove them with ×. Each term shows its source (question card, Added by me, MeSH, Entry Term, synonym, or “Suggested by AI” for the terms you ticked in the research topic wizard). It also says “In a search string” or “Not used yet”, compared with the search strings saved for this collection (search log, topic search bot, PubMed watch) or, if there are none yet, with the question card's own search string. The “NAER terms (樂詞網)” button next to a Chinese term looks up its translation at Taiwan's National Academy for Educational Research. If you only search English-language databases, you can leave the Chinese terms empty.
  - **MeSH**: “Look Up MeSH (Connects to NCBI)” looks up headings for the ticked English terms (needs “Medical database search links”). It works as in the research topic wizard: first it checks whether the term is a heading or an Entry Term of one, then which headings NLM maps it to. The headings it finds come with their Scope Note and are **never ticked for you**. Under each heading, open “Entry Terms (… of … ticked)” and tick them one by one; ticked ones are used as `[tiab]` free-text terms.
  - **CINAHL headings (MH)**: look them up yourself in CINAHL Headings, then type them in. ZotMax **won't guess them from MeSH**. Headings without a tick at “Checked in CINAHL Headings” are marked “Not verified”.
  - **Search strings (only the terms you ticked)**: three search strings you can copy.
    - PubMed, for example `("Accidental Falls"[Mesh] OR falls[tiab]) AND (…)`, with “Open in PubMed”.
    - CINAHL: `MH "…+"` plus `TI`/`AB`, with a list of the headings not verified yet.
    - Airiti and Taiwan theses (both Chinese-language): the ticked Chinese and English terms, with “Open Airiti (Copies the Search String)” and “Open Taiwan Theses, NDLTD (Copies the Search String)”. These two sites use a different syntax from PubMed, so adjust the search string to the site's advanced search after pasting.

    An element without English terms is left out of the PubMed and CINAHL search strings, and you are told which one. The 6S layers under “Search the databases” still use the words in the card's fields.
  - **Keyword table for the methods chapter**: elements × Chinese keywords, English keywords (free text), MeSH headings and CINAHL headings (unverified ones are marked “(not verified)”). It contains only the ticked terms. “Copy Keyword Table (Word)” pastes into Word as a table; there is also “Copy as Markdown”. When you export the PICO table, the note includes this table too, with an extra “Check” column that links to NAER terms.
  - “**Add Ticked Terms to Concept Note Aliases…**” (when concept notes are on): choose the group to add to, then tick the terms to add (none is ticked at first). Only those go into Settings → ZotMax → Organise → Synonym list. Terms that already belong to another group are not added, and you are told so. The topic search bot's “🔔 May affect GRADE” also uses these synonyms to match outcome names, for example Chinese names with English ones.
  - **ZotMax doesn't translate**: terms come from you, from your synonym list, or from MeSH at the US National Library of Medicine (NLM). There is no column for Simplified Chinese and no link to CNKI, because medical terms often differ between Taiwan and China and changing the characters is not enough.
  - Don't want this table? Go to Settings → ZotMax → Screening and appraisal → PICO question card and PICO table, and untick “Show “Search terms” on the PICO question card…”. Search terms you saved are kept.
- **Search the databases: top layer first**: when “Medical database search links” is on, you see the search string built from the elements (a version with the English words, `P AND I AND O`, and one with the words as you wrote them), and you can copy both. The databases are listed in four layers from the top down, following the 6S pyramid of evidence (DiCenso et al., 2009; Alonso-Coello et al., 2010). For databases without a search address, ZotMax opens the home page and copies the search string.
  1. **Guideline**: NICE, RNAO Best Practice Guidelines, G-I-N International Guidelines Library, Taiwan MOHW and HPA (衛福部／國健署, Chinese-language), Google guideline PDFs, and your own guideline websites.
  2. **Summary resources**: TRIP, JBI, UpToDate (the last two need institutional access).
  3. **Systematic review**: Cochrane, PubMed systematic reviews (`systematic[sb]`).
  4. **Single studies**: PubMed, CINAHL, Google Scholar, Airiti (華藝) and Taiwan theses (臺灣博碩士論文); the last two are Chinese-language.
  - The first two layers use only the words in P and I, because search on these sites is less precise. The last two use the full search string. Whether C is included follows the setting “Include the comparison in PICO search strings” under Quick medical literature search. Databases you hid there are not listed. The search string is only a starting point; check the headings in the MeSH Database.
  - **What is this card for?** With “Clinical question”, each layer says “You can stop once this layer gives a usable answer”. With “Thesis/systematic review”, each layer says “Search every layer and record what you searched” (search string, date, number of records: you'll need them for PRISMA and the methods chapter). After you open a database whose number of hits ZotMax can't look up (such as Airiti, CINAHL, the guideline sites or your own guideline websites), a “📝 Log this search” button appears next to it. It adds the search to this collection's search log. A new card starts as “Clinical question”.
  - **Your own guideline websites** (Settings → ZotMax → Screening and appraisal → PICO question card and PICO table): one “name|URL” per line, for example the guideline page of an association or of your hospital's EBP centre, at most 10. `{q}` in the address is replaced with the search terms. An address without `{q}` is opened and the search terms are copied.
- **Suggested search terms (pearl growing)**: below the card you see headings that are common in this collection's papers but not yet in the question card or its search strings (at most 8, with the number of papers in brackets). They come from the Zotero tags of the papers: MeSH from PubMed imports (without `*` and subheadings such as `/prevention & control`) and author keywords from other databases. Click one to copy it, then decide whether to add it as a synonym. Workflow tags (`Status/`, `Screening/`…) and check tags such as Humans and Aged are left out.
- **Research topic**: if you used the [research topic wizard](#research-topic-wizard) for this collection, the wizard's record is in one line at the top of the card (topic, keyword sources, number of PubMed hits, date). You can read it but not change it here; the next run of the wizard updates it.
- **If you close the window** with Cancel, Esc or its close button and have unsaved changes, ZotMax asks first: “Save”, “Keep Editing” or “Don't Save”. Without changes it just closes. A card with every field cleared can't be saved, so it only offers “Don't Save” and “Keep Editing”. To remove a card, press “Delete This Card”.
- **If you run the research topic wizard while the card is open**, open the card again to see what the wizard wrote. If the window has changes you haven't saved, it stays as it is; “Save” then keeps your changes and the wizard's topic and words.
- **After you save**, the PRISMA note of this collection gets a PICO section at the top, and the PICO table carries the card too. The card is kept in Zotero's settings (`pico.cards`), and you can change or delete it at any time.

To export the PICO table (your selected papers in one table of P, I, C and O that you can paste into Word), see [6 Writing: PICO table](6-write.md#pico-table).
