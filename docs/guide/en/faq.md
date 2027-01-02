# FAQ, privacy and costs

[User guide](README.md) › FAQ

On this page: [Questions and troubleshooting](#questions-and-troubleshooting) · [Privacy and costs](#privacy-and-costs) · [Report a problem or give feedback](#report-a-problem-or-give-feedback)

## Questions and troubleshooting

**Can I use ZotMax without Obsidian?** Yes, and there is nothing to choose. At first, notes go to “ZotMax notes” in your Documents folder. They are Markdown files that any text or Markdown app can open. The project page, the PICO question card, the search log, screening, the appraisal form and GRADE don't need Obsidian. To use Obsidian later, choose “Open folder as vault” in Obsidian and pick that folder. You don't have to move anything. See [Use Obsidian](setup.md#use-obsidian).

**The installation doesn't work?** See “Stuck?” on the [website](https://bobyu89.github.io/ZotMax/?lang=en#install).

**I use a plain folder. Why do I see `> [!…]` and `[[…]]` in my notes?** They are Obsidian's syntax for cards (callouts) and links. Other Markdown apps show them as quoted text and square brackets, but all the content is there. To see the cards, open the folder in Obsidian.

**Do I need the ZotMax plugin for Obsidian?** No. You can write evidence notes and next steps in Zotero, and a plain folder is enough to save them. You need the plugin only to write claims, or to save evidence notes in Obsidian. It uses no AI and no network, and your notes stay if you remove it. See [Evidence notes and claims](evidence-notes.md).

**There is no “Save note” next to my highlights?** If you upgraded from an older version, the switch “Evidence notes and next step” is off. Turn it on in Settings → ZotMax → Features.

**I installed the Obsidian plugin but can't find it?** Close Obsidian and open it again, then go to Settings → Community plugins. If there is an “Exit Restricted mode” button, press it first, then turn on “ZotMax” in the list if its switch is off. If it is on, click the quotation mark in the icon bar on the left. If it isn't in the list, Obsidian has probably opened a different folder from the one in the ZotMax settings.

**Can I use ZotMax without an API key?** Yes. Highlight, press **Sync**, and your highlights are in the note. Reading status, the appraisal form, screening and PRISMA, the dashboard and the search links don't need AI either. If you want AI to write a first draft, press **Connect AI…**: OpenRouter has free models (no credit card; about 50 requests a day if you never bought credits), or you can copy and paste with the ChatGPT, Claude or Gemini website. See [Connect AI](setup.md#connect-ai), and [how to get a key](https://bobyu89.github.io/ZotMax/start.html?lang=en#key) with a picture for every step.

**I have ChatGPT Plus or Claude Pro. Can I use it directly?** A subscription can't be used as an API key, but you can use [AI websites](setup.md#ai-websites-no-api-key): paste the prompt into the ChatGPT or Claude website, then paste the answer back. You get the same complete AI note.

**Does syncing again overwrite what I wrote?** No. The plugin only changes its own sections (see [Sync](5-read.md#sync)). You can also edit the AI child note in Zotero directly; the next sync uses your version.

**My Obsidian notes still have the old look after an update, or the cards are stacked instead of in a grid?** The layout changes at the next sync, so sync once in Zotero. For the home page, topic pages and research dashboard, press “Update Home and Topic Pages” on the project page, or use Quick Commands → Update Research Dashboard. The card grid needs ZotMax's CSS snippet. With Obsidian open, go to Obsidian's Settings → Appearance → CSS snippets, press the reload button and check that `zotmax` is turned on. If it is missing or was turned off, go to Zotero's Settings → ZotMax → Sync → Notes folder and press **Install the Board Style in Obsidian**.

**Can two computers use the same notes folder?** Yes. Put it in a private repository in your own GitHub account and sync it with GitHub Desktop and Obsidian Git. (ZotMax doesn't connect to GitHub for you and doesn't store your GitHub password.) When Zotero is open on both computers, only one of them updates notes automatically in the background. Commands you click work on both. See [Sync your notes with GitHub](sync-github.md) and [Which computer updates automatically](sync-github.md#which-computer-updates-automatically).

**Can I read my notes on a tablet (iPad)?** Yes. ZotMax creates the notes in Zotero on your computer, and you use the tablet to read and highlight. You only need to get the Obsidian vault onto the tablet, in one of three ways:

### A Windows computer with an iPad

| Way | Cost | Good | Not so good |
|---|---|---|---|
| **Obsidian Sync** (recommended) | Paid (see the Obsidian website for the price) | Reliable; can also sync CSS snippets and settings | Only uploads while Obsidian is open on the computer |
| **iCloud for Windows** | Free | Syncs in the background, even when Obsidian is closed | Sometimes slow on Windows, or creates “(1)” conflict files |
| **Notion** | Free | No Obsidian sync to set up; just install the Notion app on the iPad | You see Notion's layout, not the Obsidian board |

**Obsidian Sync**
1. Log in at obsidian.md and buy Sync.
2. In Obsidian on Windows: Settings → Core plugins → turn on “Sync” → create a new remote vault. Set an encryption password and remember it. In the Sync settings, turn on themes and snippets, and appearance settings.
3. On the iPad: install Obsidian from the App Store → create an empty vault that is **not stored in iCloud** → Settings → Sync → connect to the remote vault, and wait until the download has finished.
4. On the iPad: Settings → Appearance → CSS snippets. Check that `zotmax` is turned on.
5. You don't need to change the folder in ZotMax. After ZotMax has synced, open Obsidian on the computer for a moment; only then does the iPad get the new notes.

**iCloud for Windows**
1. On the iPad: install Obsidian and create a vault with “Store in iCloud” turned on. An `Obsidian` folder appears in iCloud Drive.
2. On Windows: install iCloud from the Microsoft Store, log in and turn on iCloud Drive.
3. **Close Zotero and Obsidian first.** Move your whole vault folder into `iCloud Drive\Obsidian\`, then right-click the folder → “Always keep on this device”. (Without this step, ZotMax may not be able to read the files.)
4. Open the vault from its new place in Obsidian on Windows. In Zotero, go to Settings → ZotMax → Sync → Notes folder and change the folder location to the new place. If you have routing rules, check them too.
5. Don't edit the same note on the computer and the iPad at the same time. Write your own thoughts under “✍️ My notes”.

**Read PDFs and highlight on the iPad**: install the official Zotero app and log in to the same account. (To sync PDFs you need Zotero file syncing: Zotero's own storage or WebDAV.) Highlight in colour on the iPad, and the highlights sync back to your computer. At the next ZotMax sync on the computer, they are written into the literature note, and Obsidian on the iPad gets them too.

**Good to know**: on tablets and phones the board changes to one or two columns, and you can swipe wide tables sideways. The Bases views of “All papers” and the research dashboard need Obsidian 1.14 or later on the iPad too. The `zotero://` links from a note back to the PDF are made for computers and may not open on the iPad. With a Mac and an iPad, the easiest way is to keep the vault in iCloud Drive.

**If your notes folder syncs through GitHub**: there is no ZotMax on phones and tablets, and Obsidian Git is not reliable there. Only read your notes there, or use Obsidian Sync or iCloud as above. See [Sync your notes with GitHub: Phone (optional)](sync-github.md#phone-optional).

**Why don't I see study design, PICO and so on in the properties at the top of a literature note?** By default, the board layout shows only the reading status, the tags and the properties you added yourself, because the rest is already on the cards. The other properties are still in the frontmatter, so Bases, Dataview and search can read them. To see them all, go to Settings → ZotMax → Sync → Notes folder and untick “Board: at the top of a literature note, show only the reading status, tags and properties you added yourself…”. It takes effect at the next sync.

**I can't find a feature in the menu?**
- Look at **More…** at the bottom of the toolbar menu first. Only the common commands are outside it.
- When “Project page” is on, updating the home page, topic pages and research dashboard and opening the planet map are buttons at the bottom of the **project page** (“Update Home and Topic Pages” and “Open Planet Map”). They are under “More…” only when the project page is off.
- If you don't know what to do next, open the project page (ZotMax button in the toolbar → Project page…). Every stage has a “next step” button.
- Still not there? Press `Ctrl+Shift+P` (macOS `⇧⌘P`) and type the name of the feature in Quick Commands. It finds every command. If the feature is off, it says so, and “Open Settings” takes you straight to its switch (Settings → ZotMax → Features).
- Some features need a collection selected on the left first: finding duplicates, PRISMA, the appraisal summary, citation searching for included studies, search validation and gap argument cards. The others need selected items.

**A card on the project page says “Couldn't be read”?** ZotMax couldn't read the data of that feature; the other cards still work. Press “Refresh” to try again. If it stays, please use “Report a Problem…”. If a card says “Off”, all switches of that stage are off; turn them on in Settings → ZotMax → Features.

**A retracted paper has no ⛔?** The retraction data is Zotero's (Retraction Watch) and only recognises items with a DOI or PMID. No mark does not mean no problem. Look at Settings → ZotMax → Screening and appraisal → Retraction alerts to see whether it says “No retraction data”. When Zotero has just found a retraction, ZotMax updates your synced notes about 30 seconds later. The PICO table, GRADE, the appraisal summary and PRISMA show ⛔ only after you create them again.

**The AI note seems to be based only on the abstract?** Usually the PDF is a scan, or there is no PDF. The progress window shows ⚠️, and `full_text` in the frontmatter tells you too. Run OCR so that the PDF has a text layer, then use “Regenerate AI note”.

**I want to stop a sync halfway, or Zotero crashed?** Tools → **Stop ZotMax Sync**. Later, use **Resume Unfinished ZotMax Sync**; it also tries the failed items again.

**Syncing to Notion is slow?** The Notion API allows about 3 requests per second. Image annotations are uploaded again every time, and a full-text child page in Notion takes another 5–10 requests per paper. Turn them off if you don't need them.

**My Notion database already has a `Status` column of the type “Status”?** The plugin doesn't touch it. Rename it, then press “Test the Connection and Add Missing Columns”. The plugin then creates a select column for the reading status.

**Can I use ZotMax together with Notero?** Yes, but **don't let both write to the same Notion database**, or you get two pages for each paper. We suggest ZotMax's own [routing rules](setup.md#routing-rules) instead.

**What happens to the notes when I delete a paper in Zotero?** The Notion page moves to Notion's trash. The Obsidian note is not deleted; only its `status` changes to “Deleted”.

**A sync says “The notes folder can't be found”?** The folder may have been moved or renamed, or a USB drive or cloud drive isn't connected.

- USB drive or cloud drive: press “Don't sync now”, connect it, then sync again.
- Moved or renamed: press “Choose the folder again” and pick its new place. The sync then goes on.
- “Don't sync now” stops there: no notes are written and no AI is called. If you use Notion, the sync goes on to Notion only, and papers without an AI note still get one.
- Commands that write files, such as the literature review draft, PRISMA and the PICO table, ask first too.
- Automatic updates in the background write no notes in the meantime and tell you once. They go on when the folder is back, and papers you changed in the meantime are updated then. New PubMed papers are still added to Zotero, only without the list file.
- If you use AI batches, the AI notes are kept in Zotero. When the folder is back, choose Tools → **Resume Unfinished ZotMax Sync**.

**No AI draft was written?** Your highlights and notes are saved. Fix the reason that the window gives, then sync again to add the draft. If it says that the AI can't be reached, first check that your computer is online. A school or hospital network may block it; try a phone hotspot.

**Where can I see what went wrong?** When some papers of a sync that you started didn't work, the window “ZotMax: Sync results” opens and says which ones and why. Fix that, then press “Try again”. If you still have a problem, use “Report a Problem…” (see [below](#report-a-problem-or-give-feedback)) or [GitHub Issues](https://github.com/bobyu89/ZotMax/issues).

**The plugin was disabled after a new major version of Zotero?** ZotMax supports Zotero 10 and 11. If it is missing or shown as incompatible after you upgrade from Zotero 10 to 11: Tools → Plugins → gear icon at the top right → **Check for Updates**, with your computer online. ZotMax comes back, and your settings and notes are still there; you don't need to remove and reinstall it. The same will happen with later major versions (for example, Zotero 12). Zotero's rules don't let a plugin claim support for future versions in advance, so it is disabled at first. Once it has been confirmed to work, checking for updates brings it back.

## Privacy and costs

**Where API keys are stored**: your AI API keys (Claude, OpenAI, OpenRouter), your Notion token and your NCBI API key are kept in Zotero's password manager. This is the same place Zotero uses for the key of your sync account, and it is also encrypted when your operating system has a keychain. They are not written to the settings file `prefs.js`.

**What is sent to the AI, and when**: only when you have turned on the feature and there is an API key. With OpenRouter, requests go through OpenRouter to the provider of the model you chose; providers of free models may keep the content. With [AI websites](setup.md#ai-websites-no-api-key), the plugin sends nothing: you paste the text into the website yourself.

| When | What is sent |
|---|---|
| AI notes when you sync (papers without an AI note), or “Regenerate AI note” | Bibliographic data, abstract, full text (see below), your annotations and Zotero child notes; the file of a scanned PDF (on by default); screenshots of image annotations (off by default, Claude only) |
| Comparison table, literature review draft | The AI note and structured data of each paper (or the abstract and highlights if there is no AI note); for the draft, also the research question and outline you type in the window |
| AI topic classification | Title, abstract, one-sentence summary and your topic list |
| Appraisal coach (when you press “Compare with AI”) | The paper's title, year and full text (or the abstract if there is no full text), and the questions of the appraisal tool; **your answers and comments are not sent** |
| Understand the statistics | The text you selected in the PDF, excerpts from the paper's methods and statistical analysis (or the abstract if there is no full text), and the study design and sample size from the AI note |
| AI summary in the progress report (unticked by default) | The data listed in the report |
| Research topic wizard (when you press “Ask … to Suggest Keywords”) | The one sentence with your research topic, and the instruction to list only keywords in a fixed format |

**These never call an AI**: the project page, automatic sync, automatic PubMed checks, the research dashboard and home page, topic pages, concept notes, full-text notes, screening and PRISMA (including the search health check), the search log and the search string check, search validation, retraction alerts, the PICO question card and its search terms, the appraisal form (without the Appraisal coach), the progress report itself, advisor meetings (suggested questions, decision log, defense question bank), the draft synthesis check, gap argument cards, and evidence notes and claims (including the Obsidian plugin). The Zotero child notes of the appraisal form are not sent to the AI.

**Other connections**:
- **Notion**: when you sync.
- **NCBI**, with the email and NCBI API key you filled in:
  - PubMed watch and MeSH suggestions.
  - “Look Up MeSH” in the search terms.
  - Search validation: your search string and the PMIDs of your benchmark papers. When DOI lookup is on, also the DOIs of the papers without a PMID.
  - Gap argument cards: the English words for the intervention and outcome (to look up MeSH) and the search string you confirmed (to count hits). If you turn off the PubMed hit count, none of this is sent.
  - Research topic wizard: the English terms you ticked (to look up MeSH) and the search string (to count hits), only when you press the button.
- **OpenAlex**: citation searching, and the citing papers for the search bot, with the email you filled in and your OpenAlex API key if you have one.
- The planet map doesn't go online when you open it. Search links only open a database address in your browser, and the address contains only the search terms. The quick search and the appraisal forms on the ZotMax website don't send data to any server.

**Costs**: AI costs are paid from your own account.
- ZotMax asks before it creates AI notes for more than 5 papers at once. If you have usage records, it shows an estimated cost (from your average use so far; it may be too low for scanned PDFs). It also asks before the comparison table, the draft, AI topic classification and the Appraisal coach.
- **Usage**: Settings → ZotMax → AI → AI usage this month shows the number of calls, the tokens and the estimated cost in US dollars, and you can reset it. After every AI run there is also one line in the progress window, and the research dashboard lists the last three months. You can change the price table used for the estimate in the same section. OpenAI has no built-in prices, so only tokens are shown. For OpenRouter, the actual cost it reports is recorded; free models count as 0. AI websites don't go through the plugin, so they are not counted. The estimate is only a guide; your provider's bill is what counts.
- **References are removed from the full text first**: when “Full-text notes” is on, the AI gets the full text as tidy Markdown, without References, Acknowledgements, Funding and Conflict of interest (you can turn this off in Settings → ZotMax → Organise → Full-text notes). After the sync, the progress window shows “Full text sent to the AI as Markdown: … characters (was …, …% less)”.
- **Most characters of full text to send**: 150,000 by default. The text is cut only after those sections have been removed. With 0, only the abstract and annotations are sent, which costs the least.
- **Prompt caching** (Claude, automatic): the note template is the same at the start of every request, so it is cached. When you create many notes in a row, the start of the later ones is much cheaper.
- **Batch API** (Claude, switch “Batch API”): about half price when you create many AI notes, but it can take up to 24 hours.

### Prompt caching and the batch API

**Prompt caching**
- The request for every note starts in the same way, with the note template (including the critical appraisal rules) and the description of the structured data, several thousand tokens in all. The plugin marks this part as cacheable. The bibliographic data, abstract, full text, annotations, PDF and images of each paper come after it. So when you create notes in a row, the start of the later ones is charged as a cache read, far below the normal input price. Writing the cache the first time costs 25% more (5-minute cache).
- The cache lasts about 5 minutes, and each read starts the time again, so it usually keeps working while notes are created one after another. Other Claude calls, such as the comparison table and the draft, also cache their own templates.
- If the start is too short, it isn't cached (this causes no error and no extra cost). The minimum length depends on the model, about 512–4,096 tokens. The built-in template is long enough; a very short template of your own may not be cached.
- “AI usage this month” shows the tokens for cache reads and writes, and “Prompt caching: saved about …”.
- OpenAI also caches prompts automatically; you don't need to set anything.

**Batch API (Message Batches)**
- When the switch is on and a manual sync needs AI notes for enough papers (10 by default; change it in Settings → ZotMax → AI → Batch API), a window shows the estimated cost of normal mode and of the Batch API. You choose “Batch API (About Half Price)” or “Normal Mode (Right Away)”, or cancel.
- If you choose the batch, all requests are sent together, with the same content as in normal mode (including scanned PDFs and image annotations). **All tokens cost 50% of the normal price.** Papers that don't need AI are synced right away as usual.
- A batch usually finishes within 1 hour, and at most within 24 hours. The plugin checks every 2–5 minutes. **You can close Zotero**; it goes on checking the next time you open it. When the batch is finished, the plugin writes the AI notes, records the usage, syncs without calling the AI again, and tells you.
- Requests that fail (an error, more than 24 hours, cancelled, or refused by the model) are added to the list of unfinished items. Tools → **Resume Unfinished ZotMax Sync** tries them again in normal mode.
- Tools → **Check AI Batch Progress** shows how many are done, how long you have waited and when it will end at the latest. Tools → **Cancel AI Batch** stops it: finished notes are still written, and requests not processed yet cost nothing.
- Batch requests use the 1-hour cache. Writing it costs twice the normal input price (then half of that, because of the batch price). Cache hits in a batch are not guaranteed.
- **Claude only.** With OpenAI or OpenRouter, normal mode is always used. “AI usage this month” lists batches separately: “Batch API: … calls, about … cheaper than normal calls”.

## Report a problem or give feedback

If you have a problem or an idea, these two commands in ZotMax are the easiest way. Both need a GitHub account, and everything on GitHub is **public**. You can write in English; the feedback form has its questions in Chinese only.

- **Report a Problem…**: a window first shows the environment information that will be added. You can press “Copy”, or “Open GitHub in the Browser” to open the [problem form](https://github.com/bobyu89/ZotMax/issues/new?template=bug.yml) with this information already filled in. Then write what you did and what happened.
- **Trial Feedback…**: opens the [trial questionnaire](https://github.com/bobyu89/ZotMax/issues/new?template=feedback.yml) (only the question about how useful ZotMax was overall is required). Your version and your set of features are filled in for you.

**Where to find them**: at the bottom of the ZotMax button's menu (above “Get started with ZotMax…”), in Quick Commands (type “report” or “feedback”), and at the bottom of Settings → ZotMax → Features.

**What the environment information contains**: the versions of ZotMax and Zotero, your operating system, the language of the interface, your identity (“Thesis (graduate student)” is the standard set; if you chose “Clinical EBP report” or “Complete” earlier, it names that one) and the switches that differ from it, whether Obsidian (or a plain folder), Notion and AI are set up, with the name of the AI provider, whether your notes folder uses Git and whether this or another computer does the automatic updates (no names), whether the start window is done, the rough number of papers (<100, 100–1000, >1000), and the last 5 ZotMax error messages. Paths, web addresses, emails, tokens, Notion IDs, text in quotation marks (often a title) and the names of your vault, collections and user account are removed from the error messages first.

It does **not** contain the content of papers or notes, API keys, your Notion token or paths on your computer. You can still change or delete anything on GitHub before you send it. Please don't put unpublished research data or patient information in the form.
