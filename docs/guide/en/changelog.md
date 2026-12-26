# Changelog

[User guide](README.md) › Changelog

This page starts with 1.3.0, the first version that is fully in English. Downloads and complete notes are on [GitHub Releases](https://github.com/bobyu89/ZotMax/releases); older versions are in the [Chinese changelog](../changelog.md). Zotero updates ZotMax by itself.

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
