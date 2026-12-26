# Changelog

[User guide](README.md) › Changelog

This page starts with 1.3.0, the first version that is fully in English. Downloads and complete notes are on [GitHub Releases](https://github.com/bobyu89/ZotMax/releases); older versions are in the [Chinese changelog](../changelog.md). Zotero updates ZotMax by itself.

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
