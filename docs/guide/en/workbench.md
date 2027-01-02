# Writing workbench

[User guide](README.md) › Writing workbench

**In short**: in Obsidian, click **Open the workbench** once. The literature note is on the left, your draft in the middle, and your evidence and claims on the right. One click puts a claim or a citation into the draft. When you are done, export it to Word with the references in APA 7. Every sentence is yours: there is no AI, and nothing goes online. The workbench is **optional** and needs [the Obsidian plugin](evidence-notes.md#install-the-obsidian-plugin).

**With pictures**: [Write a draft in Obsidian and export it to Word](https://bobyu89.github.io/ZotMax/lessons.html?lang=en#workbench-en), 10 steps, a picture for each.

On this page: [The first time](#the-first-time) · [Put things into your draft](#put-things-into-your-draft) · [Read the PDF](#read-the-pdf) · [Export to Word](#export-to-word) · [Your university's format](#your-universitys-format) · [Turn the workbench off](#turn-the-workbench-off)

## Example (made-up data)

Mei is writing the second chapter of her thesis, on falls in older people:

1. She opens the workbench. On the left is the note on Chen & Smith (2024), in the middle “Falls draft”.
2. She writes “Falls are common in older people.” Then she clicks **Put into my draft** next to her claim “Exercise classes reduce falls within three months; whether this lasts is unknown”. The sentence goes in with its three citations and their page numbers.
3. In the next paragraph she types `@lee` and picks the paper from the list.
4. She clicks **Export to Word**. In Word, the citations read “(Chen & Smith, 2024, p. 5)”, and the reference list is at the end.

## The first time

1. In Zotero, sync the papers of this project to Obsidian with ZotMax. If you come from an older version, [update the Obsidian plugin](evidence-notes.md#install-the-obsidian-plugin) first, then sync once more.
2. Open the panel “Evidence and claims” and choose your research project at the top.
3. Under “My draft”, click **Start a new draft**. If you have already written something in Obsidian, click **Use an existing note as the draft**.
4. Click **Open the workbench**. Next time you can also search for “Open the workbench” in the command palette (`Ctrl+P`, macOS `⌘P`).

- A draft is an ordinary note. You can rename it or move it to another folder. ZotMax adds the property `zotmax_draft` and recognises the draft by it, so please leave it there.
- A new draft is empty and goes into your writing folder.
- A project can have several drafts, for example one for each chapter. The panel uses the one you opened last; “Switch to: …” changes to another.
- The list of files on the left closes when the workbench opens.

## Put things into your draft

Put the cursor where you want to write, then choose from the panel:

| What | How |
|---|---|
| A claim with its citations | **Put into my draft** at the right of the claim |
| An evidence note (your own words) | **Put into my draft** at the right of the evidence note |
| The highlighted passage | “⋯” at the right of the evidence note → **Put the passage into my draft**. Quotation marks and the page number are added |
| Only a citation | The citation button at the right of a paper under “Papers”, or type `@` in the draft and choose. With the cursor inside the brackets of another citation, both papers share those brackets |

- To undo, press `Ctrl+Z` (macOS `⌘Z`).
- Evidence marked “Contradicts” or “Not comparable” doesn't go in with a claim, and the panel tells you which notes were left out. To write about opposing evidence, put in that evidence note yourself.
- If a paper you cite has been retracted, you are told.
- In the draft, a citation looks like `[@chen2024exercise, p. 5]`. The program reads it and turns it into APA in Word. You can also type it yourself:

| In your draft | In Word |
|---|---|
| `[@chen2024exercise]` | (Chen & Smith, 2024) |
| `[@chen2024exercise, p. 5]` | (Chen & Smith, 2024, p. 5) |
| `@chen2024exercise` | Chen & Smith (2024), as part of a sentence |
| `[@chen2024exercise; @lee2022bed]` | Both papers in one pair of brackets |

## Read the PDF

- **As it comes**: click a page number or “PDF”, and Zotero opens that page.
- **To read inside Obsidian**, go to Settings → Community plugins → Browse in Obsidian, then search for and install **ZotLit** (a free plugin by another developer; it needs Obsidian 1.15.1 or later). A page number in the panel then opens the PDF in the left column, and your draft stays where it is. ZotLit also opens its own panel with annotations. To go back to your claims, click the quotation mark at the top of the right sidebar.

Everything else in the workbench is the same without ZotLit.

## Export to Word

Under “My draft”, click **Export to Word**. The file is saved next to the draft, with the date in its name. Exporting again makes a new file, so the one you edited in Word is never replaced.

- **What comes along**: headings, paragraphs, bold and italics, lists, tables, footnotes, pictures (PNG, JPEG, GIF), citations and the reference list. Headings use Word's own “Heading 1” to “Heading 6”.
- **Papers written in Chinese** follow Chinese APA 7. If you turn off Settings → Chinese APA, they follow Zotero's APA.
- **A citation is highlighted in yellow**: no paper matches it. Usually there is a typing mistake, or the paper hasn't been synced yet. Correct it and export again.
- **References with basic details only**: sync again in Zotero, then export once more, and volume and pages are filled in. If that doesn't help, first update ZotMax in Zotero to 1.6.0 or later.
- **Adding citations in Word**: if you have Zotero's Word plugin, it recognises these citations. Click **Refresh** on the Zotero tab in Word, then go on adding citations or change the style with Zotero. Without the plugin you can read the file and hand it in as it is.

Corrections your advisor makes in Word **don't come back to Obsidian**. Write a chapter in Obsidian until it is nearly done, export it, and then continue in Word.

## Your university's format

ZotMax gives you a clean Word file. Margins, fonts and the title page follow your university's rules, so you add those yourself:

- **Your university has a template**: open it, paste in the exported text and choose “Use Destination Styles”. Headings and text take on the look of the template.
- **You use a formatting tool**: import the exported Word file there.

Check the reference list against your university's rules before you hand it in.

## Turn the workbench off

In Obsidian, go to Settings → ZotMax and turn off **Writing workbench**. The panel goes back to evidence notes and claims only. The drafts you have written stay.

For evidence notes and claims, see [Evidence notes and claims](evidence-notes.md). To convert files with a command and use `--reference-doc`, see [Pandoc](6-write.md#write-in-obsidian-and-make-an-apa-word-file-with-pandoc).
