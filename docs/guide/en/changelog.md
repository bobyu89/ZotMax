# Changelog

[User guide](README.md) › Changelog

This page starts with 1.3.0, the first version that is fully in English. Downloads and complete notes are on [GitHub Releases](https://github.com/bobyu89/ZotMax/releases); older versions are in the [Chinese changelog](../changelog.md). Zotero updates ZotMax by itself.

## 1.6.1

**Two fewer steps to install the Obsidian plugin.** Until now you had to find ZotMax in Obsidian's settings and turn it on yourself. Now click **Install the Obsidian plugin**, reopen Obsidian and press **Trust author and enable plugins**. “Evidence and claims” opens on the right.

- When you install the plugin for the first time, ZotMax adds itself to Obsidian's list of enabled plugins. Your other plugins stay as they are. You still decide in Obsidian whether to trust the folder and whether to leave Restricted mode.
- If you already have the plugin: an update doesn't change that list, so a plugin you turned off stays off. The panel may open by itself once, the first time you open Obsidian after the update. Close it and it stays closed.
- The [illustrated lesson](https://bobyu89.github.io/ZotMax/lessons.html?lang=en#workbench) is one step shorter too.

## 1.6.0

**Read, write and cite in Obsidian, then export to Word.** This version adds a [writing workbench](workbench.md) to the optional Obsidian plugin. Without the plugin, everything works as in 1.5.2. Your settings, menu, notes and keys stay as they are.

- **Open the workbench**: one click puts the literature note on the left, your draft in the middle, and your evidence and claims on the right. You can do all of it with the keyboard.
- **Put into my draft**: a new button next to claims and evidence notes puts the sentence, its citations and the page numbers where your cursor is. Evidence marked “Contradicts” or “Not comparable” is left out, and you are told which notes those are.
- **Citing papers**: type `@` in the draft to see your papers, or choose one under “Papers” in the panel. You never type a reference yourself.
- **Export to Word**: headings, tables, footnotes, pictures and an APA 7 reference list, without Pandoc. Every export is a new file, so an older one is never replaced. With Zotero's Word plugin you can go on adding citations in Word.
- **PDFs in Obsidian**: if you have ZotLit, a page number in the panel opens the PDF beside your draft. Without it, Zotero opens as before.
- **Update the plugin**: in Zotero, go to Settings → ZotMax → Sync → Notes folder and click “Update the Obsidian plugin”. Then reopen Obsidian and sync your papers once.
- **The switch** is in Obsidian under Settings → ZotMax → “Writing workbench”. It is on after the update. If you turn it off, the panel is as it was in 1.5.2, and the drafts you have written stay.
- **One more file**: a notes folder with the Obsidian plugin gets `ZotMax/references.json`, with the references of the papers that have a note. Abstracts, tags and your notes are not in it.

## 1.5.2

**You don't lose work you haven't saved, and ZotMax says plainly what didn't work.** There are no new switches. Your settings, menu, notes and keys stay as they are.

- **GRADE and the PICO question card**: if you press Cancel, Esc or the window's close button with unsaved changes, ZotMax asks first: “Save”, “Keep Editing” or “Don't Save”. Before, the window closed and the changes were gone. If nothing has changed, it just closes.
- **GRADE**: an outcome you haven't rated says “Not yet rated down or up (starts at: High)”. Before, it said “⊕⊕⊕⊕ High”, as if you had rated it. If you looked at all five domains and nothing needs rating down, write one reason too. Only then does it count as rated.
  - **Tables you saved earlier change too**: an outcome without a chosen level or a written reason says “Not yet rated down or up” when you open or export the table. Add one reason to fix it.
- **When the notes folder is gone** (moved, renamed, or on a USB drive or cloud drive that isn't connected), a sync first asks whether to “Choose the folder again” or “Don't sync now”. Before, it made a new, empty folder and started over. Commands such as the literature review draft and PRISMA ask first too. Automatic updates in the background write no notes in the meantime, tell you once, and catch up when the folder is back.
- **When no AI draft was written**: your highlights and notes are saved all the same, the paper counts as synced, and the next sync adds the draft. Before, the paper was reported as failed. If “Regenerate AI note” doesn't work, ZotMax says that the earlier AI note is still there.
  - ZotMax stops waiting if there is no answer after 5 minutes.
  - If the problem is the network, the key or the credit, one plain sentence says why and what to do. The AI isn't called for the rest of the papers in that sync.
  - If a school or hospital network blocks the AI, ZotMax says so and doesn't ask you to change the key. The same goes for Notion.
- **Sync results**: if some papers didn't work, a window opens at the end and says which ones and why. “Try again” does only the papers in that window that didn't work, and an AI note that is already written isn't made again. Before, you had to look in the Debug Output Logging.
- **Syncing right after you install Zotero**: on its first start, Zotero goes online for its citation styles. On a slow or blocked network, the first sync used to wait without end. Now it waits 15 seconds at most and writes the note; the next sync adds the APA reference.
- **Your first note**: while the AI writes the draft, ZotMax says when the service is busy and when it will try again. You can also press “Not now”; the draft is still finished and saved in the note.
- **Screening**: if you decide on several papers at once, ZotMax asks first and says how many already have a decision that will be replaced. It doesn't ask for a single paper.
- **Research project page**:
  - After “Select the n papers waiting to be screened”, it tells you how to screen them one by one.
  - The next steps in “5 Reading and appraisal” have a new order: AI notes, reading, appraising, verifying the appraisals, and GRADE last. Before, it could suggest GRADE when you hadn't finished reading. Without an AI, the order is the same as before.
  - GRADE isn't done while an outcome isn't rated down or up yet, so “5 Reading and appraisal” may go from “Done” back to “In progress”.
- **PRISMA evidence table**: the column “JBI appraisal” is now “Appraisal” and says “Verified”, “In progress” or “AI first pass”. A line under the table says what an AI filled in. The CSV has two new columns at the end, “Appraisal status” and “Retraction”; the others stay where they were.
- **Topic pages**: “Mostly “No difference”” is now “Mostly “not statistically significant””. A line next to it reminds you that this doesn't prove there is no effect, and that the number of papers isn't a conclusion either. You see it the next time the home page and topic pages are updated.
- **Website**: the [home page](https://bobyu89.github.io/ZotMax/?lang=en#install) tells you how to see your version of Zotero. On the [page for teachers](https://bobyu89.github.io/ZotMax/teach.html?lang=en), the message before class asks students to check for 10 or 11, and the class plan reminds people on a school computer to clear their key before they leave.

## 1.5.1

**Fixes for small problems we met while making the seven lessons.** Your switches, menu, notes and keys stay as they are.

- **Topic search bot**: the search string no longer requires C (the comparison). Before, if your question card had English words for C, every paper had to mention the comparison group, and the bot often found nothing.
  - **A bot you already have doesn't change by itself.** If it uses the old string that ZotMax made, the bot reminds you each time it searches, until you change it. Open “Topic Search Bot: Set Up or Edit (Selected Collection)…”: the new string is already there, so just press “Save”. The old one is shown next to it, in case you want to paste it back. With a new string, the bot looks back over the last 30 days and never lists a paper twice.
  - A string you wrote or changed yourself stays as it is. If you turned on “Include the comparison in PICO search strings”, C is still included.
  - Papers that mention C still rank higher in the list of candidates.
- **Search log** and **Check my draft**: you can now see which round option is chosen. Before, chosen and not chosen looked the same.
- **Check my draft**: when it is done, it asks whether to open the result. It also recognizes “prove”, “proves” and “proved”, and leaves out wording such as “cannot prove” or “may prove”. For citations it can't match, it now says that papers you haven't synced are listed there too.
- **Appraisal form**: the fields no longer run over the edge when the panel on the right is narrow.
- **Research project page**: windows opened from this page now come to the front. If no AI is connected, the next step in “5 Reading and appraisal” is to select the papers you haven't read. Before, it told you to make AI notes, which you couldn't do.
- **First sync to Obsidian**: once the colours and layout are installed, ZotMax reminds you to close Obsidian and open it again. This happens only once.
- **Quick medical literature search**: if you type “falls, older adults”, Cochrane and CINAHL now look for papers with both terms. Before, one term was enough for Cochrane, and CINAHL looked for the whole phrase.
- **English edition**: a few translations are corrected, and the Word styles are shown with the names you see in Zotero, so you can find them.

## 1.5.0

**The first time, you decide one thing only: which paper.** [Install in three steps](https://bobyu89.github.io/ZotMax/?lang=en#install), then make your first note.

- **The window “Get started with ZotMax”** replaces the setup wizard. Choose a PDF; ZotMax looks up the reference and writes the note. No account, no AI. No paper at hand? Use the practice paper that comes with ZotMax (it is invented). It no longer asks who you are.
- **Decide later where notes go.** At first they go to “ZotMax notes” in your Documents folder, or to your Obsidian vault if there is exactly one on your computer. Later, the same window lets you change the folder, [use Obsidian](setup.md#use-obsidian) or [connect Notion](setup.md#notion).
- **[Connect AI](setup.md#connect-ai)** is one screen: OpenRouter (free), the ChatGPT, Claude or Gemini website, or a key you already have.
- **Settings → Features** now has one set of standard settings and the switches. There is no identity to choose. To start over, press “Back to the standard settings…”. It tells you first what will change, and you can undo it.
- **Website**: the home page is three steps, in Chinese and English, and the file you download is called `ZotMax.xpi`. A [75-second video](https://bobyu89.github.io/ZotMax/?lang=en#video) goes from the installation to the first note. New: a [page for teachers](https://bobyu89.github.io/ZotMax/teach.html?lang=en) for installing with a class. You can print it.
- **[Step by step](https://bobyu89.github.io/ZotMax/start.html?lang=en)**: installing, your first note, and [getting an API key from OpenRouter](https://bobyu89.github.io/ZotMax/start.html?lang=en#key), with a picture for every step and two videos to follow. If you get stuck, look up the message that ZotMax shows you. The “Connect AI” screen links to it too.
- **When you upgrade**: your switches, your menu, the identity you chose, where notes go, your keys and Notion stay as they are, and no window opens. You will see seven changes:
  1. **If you press Sync and no AI is connected**, you get a note with your highlights. Before, you got an error.
  2. **If you use a command that needs AI and none is connected**, “Connect AI” opens. Before, you were only told to go to the settings.
  3. **If no AI is connected, the panel on the right has other buttons**: “Key points” has “Sync” and “Connect AI…” instead of “Generate AI note”. “Actions” no longer has “Sync without AI”, because it would do the same as “Sync”.
  4. **If you press Sync on a PDF that has no reference yet**, ZotMax tells you to look up the reference first. Before, the command was grey.
  5. **If your notes are in a plain folder and you have opened that folder in Obsidian**, the next sync asks once whether your notes should open in Obsidian from now on. If you say no, everything stays as it was.
  6. **If you open a PDF that has no reference yet**, the panel on the right now has ZotMax too, with one button: “Make the note”. Before, there was nothing.
  7. **In the Chinese edition, a few words in your notes change at the next sync**: the labels Authors, Year and Publication are now in Chinese.
- “Setup Wizard…” in the menu is now “Get started with ZotMax…”. Quick Commands still finds it if you type the old name.

## 1.4.0

**Save the evidence you read in your own words, and get back to the page in the PDF when you write**: [Evidence notes and claims](evidence-notes.md).

- **Evidence notes** (new switch “Evidence notes and next step”; on by default for 🎓 and ⚙️, off for 🩺): in the ZotMax panel, under “My highlights”, each highlight now has a “Save note” button. Write one sentence on what the passage supports and what its limits are, then press “Save”. The note is one Markdown file in `ZotMax/Records/` in your notes folder, with the original text, the source and a link back to the PDF. No network, no AI.
- **My next step**: the project page has a new part under “You are here”. Write down what you want to do next, and press “Done” when you have done it. With a notes folder, the same page also lists the project's evidence notes and claims. You can write next steps without a notes folder too.
- **A plugin for Obsidian (optional)**: save evidence notes in Obsidian's side panel, then choose some of them and write one claim, marking each as Supports, Contradicts, Indirect or Not comparable. If a paper you cite is retracted later, the claim is marked “To check”. Press “Install the Obsidian plugin” in Settings → ZotMax → Sync → Notes folder. ZotMax works without it.
- **Practice exercise**: [a web page with nothing to install](https://bobyu89.github.io/ZotMax/classroom.html?lang=en). Read two invented studies, write down how much you can claim, then check it against a few key points. There is no score, and what you write isn't uploaded. It is in Chinese and English. Teachers: see [how to use this page in class](classroom.md).
- **Setup wizard**: if you choose OpenRouter for AI, there is now a button, “Open the OpenRouter keys page”, with step-by-step instructions.
- **Advisor meetings**: questions tagged [Stuck] now have a tick box in the progress report too, and the ones you haven't ticked are carried over to the next report. Before, only [Decision] did this.
- **Fixed**: a [Decision] question you had deleted from a progress report came back when you created the report again on the same day. Now it stays deleted.
- **Fixed**: creating the PRISMA note again overwrote an evidence table CSV that you had edited in Excel. ZotMax now keeps your version first, as “<collection> evidence table (kept 2026-12-26).csv”, and then writes the new one. The PRISMA note is also written while Excel has the CSV open.
- **Fixed**: a damaged search log file could be treated as an empty log and replaced. ZotMax now restores the log from its backup or from the search log note, and keeps the damaged file. If it has neither, it stops, tells you and writes nothing. If the file is blank, the log starts again and the blank file is kept.
- **Fixed**: if the ZotMax panel was open while Zotero saved a new tag, Zotero could lose track of that tag, and saving other items with the same tag failed until you restarted Zotero. This could happen in Zotero 10 and 11.
- **Fixed**: when a literature note was renamed because its citekey changed, links to it in your other notes stopped working. They now follow the new name.
- **When you upgrade**: none of your switches change, and “Evidence notes and next step” starts off. To use it, turn it on in Settings → ZotMax → Features → “Advanced: each switch”. The Obsidian plugin is installed only when you press the button. These changes apply even while the new switch is off:
  - In new progress reports, [Stuck] questions have a tick box, and a question you have ticked or deleted doesn't come back. [Stuck] questions in older reports have no tick box, so they are not carried over.
  - The first time you create the PRISMA note after the upgrade, there may be an extra “kept” copy of the evidence table CSV, because ZotMax can't tell yet whether you edited the old one. You can delete it if you don't need it.
  - The search log keeps a backup (`.bak`) in your Zotero data folder, so that a damaged file can be restored.

## 1.3.1

**The user guide is now in English.**

- You are reading it: [all pages](README.md).
- In the English edition, the two help buttons open the English guide: “See the steps in the user guide” in the setup wizard (Notion) and “Guide: sync notes with GitHub” in the settings. They used to open pages in Chinese.
- **Fixed**: with papers in Chinese, the English edition didn't recognise headings such as 參考文獻 (references), so the reference list was sent to the AI with the full text. It is removed again, which saves tokens. English papers were not affected.
- **Clearer names**: a feature has the same name in the switches, menus and settings (Citation searching, PubMed watch, Concept notes), and hints in the settings point to where a command really is.
- The form for reporting a problem on GitHub is in Chinese and English.
- Your settings, notes, tags and folders don't change.

## 1.3.0

**All of ZotMax is available in English.**

- **What is in English**: windows, settings, the side panel, literature notes, folder and file names, tags, the instructions sent to an AI, the notes an AI writes, and all reports. The appraisal questions (CASP, JBI), GRADE and PRISMA are in English too.
- **How to change the language**: Settings → ZotMax → Features → **Language**, or 中文｜English in the top right corner of the setup wizard. See [Language](setup.md#language).
- **First install**: ZotMax starts in Chinese when Zotero is in Chinese, and in English otherwise. Menus follow Zotero's own language.
- **Fixed**: a sync right after Zotero started could leave the APA reference out of a note. ZotMax now waits until Zotero has loaded its citation styles.
