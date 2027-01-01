# Sync your notes with GitHub

[User guide](README.md) › Sync your notes with GitHub

**In short**: two computers (for example a desktop in the office and a laptop) can use the same notes folder. You put it in a **private repository** in **your own** GitHub account. The account and private repositories are free. GitHub Desktop and the Git plugin for Obsidian do the uploading and downloading. **ZotMax never connects to GitHub to upload or download your notes, and never stores your GitHub account or password.** (The guide button in the settings only opens this page in your browser.)

- This page is only about the **notes folder** (an Obsidian vault or a plain folder). Your Zotero items, PDFs and highlights still use Zotero's own sync.
- The ZotMax settings of each computer (AI key, topic search bot, PubMed watch) stay on that computer. They don't travel with the folder.
- When Zotero is open on both computers, only **one** does the automatic updates (see [Which computer updates automatically](#which-computer-updates-automatically)). The commands you run yourself work on both.

The example on this page is made up. Lin has an “Office desktop” (Windows) and a “Laptop”. The GitHub account is `lin-example`, the private repository is `lin-thesis-notes`, and the notes folder on the office desktop is `Documents\Thesis notes`.

On this page: [What you need](#what-you-need) · [1 First computer](#1-first-computer-put-the-notes-folder-on-github) · [2 Obsidian Git](#2-let-obsidian-sync-by-itself-obsidian-git) · [3 Second computer](#3-second-computer-download-the-same-folder) · [Which computer updates automatically](#which-computer-updates-automatically) · [Phone](#phone-optional) · [Conflicts](#if-there-is-a-conflict) · [What not to put in it](#what-not-to-put-in-it) · [Without Obsidian](#without-obsidian-github-desktop-only) · [Stop syncing](#stop-syncing)

> Some names in GitHub Desktop use capitals differently on Windows and macOS (for example **Add local repository** on Windows and **Add Local Repository** on macOS). They mean the same.

## What you need

**In short**: everyone needs a GitHub account and GitHub Desktop. If you use Obsidian, you also need the Obsidian Git plugin and Git itself, installed separately.

| What | Where to get it | Who needs it |
|---|---|---|
| GitHub account (free) | <https://github.com/signup> | Everyone. Use the **same** account on both computers |
| GitHub Desktop | <https://desktop.github.com/> (Windows, macOS) | Everyone: to sign in, to upload the first time and to download on the second computer |
| Obsidian and the Obsidian Git plugin | <https://obsidian.md/>; you install the plugin inside Obsidian (section 2) | Obsidian users (optional; without Obsidian, see [GitHub Desktop only](#without-obsidian-github-desktop-only)) |
| Git itself | Windows: Git for Windows; macOS: Xcode Command Line Tools (see below) | Everyone who uses Obsidian Git, **on each computer** |

**Why install Git separately?** The Git inside GitHub Desktop works only for GitHub Desktop. Obsidian Git needs the Git installed on your computer. Its documentation says that on Windows, installing only GitHub Desktop is not enough.

**Windows: install Git for Windows** (from the Obsidian Git documentation)

1. Download the installer from <https://git-scm.com/download/win> and accept the default settings.
2. On two pages, check that the default is still selected: **Git from the command line and also from 3rd-party software** on the PATH page, and **Git Credential Manager** on the credential helper page.
3. The first time you upload (section 2), Git Credential Manager opens a GitHub sign-in window. Sign in with the browser. You don't need to create a token.

**macOS: install Git and let the keychain remember your sign-in** (from the Obsidian Git documentation)

1. Open Terminal (Applications → Utilities → Terminal), type `xcode-select --install` and press Enter. Press “Install” in the window that opens. If it says that the tools are already installed, go on.
2. In Terminal, type `git config --global credential.helper osxkeychain` and press Enter. The macOS keychain can now remember your GitHub sign-in.
3. You also need to sign in once with a GitHub token. This works only after the repository exists, so it comes in [section 2](#2-let-obsidian-sync-by-itself-obsidian-git).

**Linux**: use the AppImage version of Obsidian. According to the Obsidian Git documentation, the Snap version can't find Git, and the Flatpak version is not recommended. To sign in, follow Authentication › Linux in that documentation (`libsecret` remembers your sign-in). There is no official GitHub Desktop for Linux.

**Also good to know**

- If your notes folder is in OneDrive, Dropbox, iCloud or another cloud folder, stop the cloud from syncing it once you use Git. Two kinds of sync together easily create conflict files. To move the folder, first close Zotero and Obsidian, move it, and then change the folder location in the ZotMax settings.
- For syncing with GitHub, ZotMax writes only two extra small files: `.gitignore` and `.zotmax/auto-writer.json`.

## 1 First computer: put the notes folder on GitHub

**In short**: on the office desktop, first let ZotMax create `.gitignore`. Then use GitHub Desktop to turn the notes folder into a repository and publish it as **private**. The order matters: with `.gitignore` in place first, PDFs and other files that shouldn't be uploaded are left out from the very first upload.

Do this section on **the computer where you set up the topic search bot and the PubMed watch**. It will do the automatic updates (see [Which computer updates automatically](#which-computer-updates-automatically)).

### First, create .gitignore

**In short**: one button. It writes `.gitignore`, which tells Git which files not to upload, and it makes this computer the one that does the automatic updates.

1. In Zotero, open the settings (Windows: Edit → Settings; macOS: Zotero → Settings) → **ZotMax** → **Sync**.
2. Find “Notes folder (Obsidian or a plain folder)” and check that the folder location is your notes folder (Lin's is `Documents\Thesis notes`).
3. Scroll down to “**One notes folder on two computers**”. It says: “To sync this folder between computers with GitHub: press “Create .gitignore” first, then follow the guide. ZotMax never connects to GitHub or stores your GitHub password.”
4. Press **Create .gitignore**. Below it you see “Created .gitignore: Obsidian's window layout, trash, system junk and PDFs won't be uploaded. This computer also takes over the automatic updates.” (If this computer already did the automatic updates, you see only the first sentence.)
5. The button next to it, **Guide: sync notes with GitHub**, opens this page.

**What `.gitignore` keeps out**:

| Not uploaded | Why |
|---|---|
| `.obsidian/workspace.json`, `.obsidian/workspace-mobile.json` | The Obsidian window layout of each computer (which tabs are open). If the computers overwrote each other's layout, you would get conflicts all the time |
| `.trash/` | Obsidian's trash |
| `.DS_Store`, `Thumbs.db`, `desktop.ini`, `*.tmp` | System and temporary files |
| `*.pdf` | PDFs stay in Zotero (use Zotero's file syncing). GitHub doesn't accept files over 100 MB |

The last two lines, `!.zotmax/` and `!.zotero-bridge-citekeys.json`, mean that these two **must** be uploaded. The first records which computer does the automatic updates; the second holds the citation keys that ZotMax made. The folder `ZotMax/` (without a dot) with your [evidence notes](evidence-notes.md) is uploaded too. Obsidian's other settings (plugins, appearance, CSS snippets) are uploaded too, so the second computer has the same plugins and board style as soon as you open the folder.

- If the folder already has a `.gitignore`, the button is called **Complete .gitignore** and adds only the missing lines: “Added n lines to .gitignore; everything you had is kept.” If nothing is missing, there is no button.
- If writing fails, you see “Could not write .gitignore: …”. Usually you aren't allowed to write in that folder, or another program has locked the file.
- If the folder location points to a folder that doesn't exist (a typing mistake, or the folder was moved), there is no button. It only says “This folder doesn't exist: choose an existing notes folder to create .gitignore or pick the computer that does the automatic updates.”

### Create a private repository with GitHub Desktop

**In short**: sign in to GitHub Desktop → add the notes folder (it offers to create a repository) → Publish, with **Keep this code private** **ticked**.

**Sign in (only once)**

1. Install and open GitHub Desktop.
2. Windows: **File** → **Options…** → **Accounts**. macOS: **GitHub Desktop** → **Settings…** → **Accounts**. Press **Sign Into GitHub.com**. (The welcome screen has a sign-in button too.)
3. In the window “Sign in Using Your Browser”, press **Continue With Browser**, sign in as `lin-example` in the browser, and follow the steps back to GitHub Desktop. (GitHub Desktop doesn't take a user name and password directly; you always use the browser.)
4. In the same settings window, go to **Git** → **Author**, choose **Use Git configuration**, press **Edit**, fill in your name and email address, and press **Save**. You can choose the `noreply` address from GitHub, so that your own address stays private. This name is put on every saved version (commit), and Obsidian Git uses it too.

**Turn the notes folder into a repository**

1. **File** → **Add local repository…** (macOS: **Add Local Repository…**).
2. Press **Choose…** and select the notes folder itself (`Documents\Thesis notes`), not the folder above it.
3. The window says “This directory does not appear to be a Git repository. Would you like to create a repository here instead?” Click the link **create a repository**.
4. In the window “Create a new repository”:
   - **Name** and **Local path** are already filled in. **Don't change them.** If you change the name, a new folder is created beside your notes. You choose the name on GitHub in the next part.
   - **Initialize this repository with a README**: leave it unticked.
   - **Git ignore**: leave it at **None** (ZotMax has already written `.gitignore`).
   - **License**: leave it at **None**.
5. Press **Create repository**. GitHub Desktop saves all files now in the folder, except those `.gitignore` keeps out, as the first version, “Initial commit”.

**Publish it as a private repository**

1. Press **Publish repository** at the top.
2. In the window “Publish repository”:
   - Change **Name** to `lin-thesis-notes`. Use letters, numbers and `-`; other characters are replaced with `-`.
   - **Keep this code private** must be **ticked**.
3. Press **Publish repository**. With many notes, this takes a few minutes.
4. Check it: **Repository** → **View on GitHub** opens `github.com/lin-example/lin-thesis-notes` in the browser. **Private** must be shown next to the name. If it says Public, go at once to **Settings** → **General** on that page and change it to private under “Danger Zone” at the bottom.

**Go back to Zotero and give the computer a name**

Go back to Zotero's settings → ZotMax → Sync. If the settings window was open all the time, close it and open it again, so that it notices the new Git folder. This part now says: “This folder is synced with Git. With Zotero open on two computers, only one does the automatic updates; on the other, everything you run works as usual, so they never overwrite each other's files.” and “Automatic updates: this computer (DESKTOP-…).”

- Under “**This computer's name:**”, type “Office desktop”. The settings on the other computer use this name to tell you which computer does the automatic updates. If you leave it empty, the system name of the computer is used.
- The name is written to `.zotmax/auto-writer.json` and uploaded at the next sync. With Obsidian, Obsidian Git does that (section 2). Without Obsidian, see [GitHub Desktop only](#without-obsidian-github-desktop-only).

## 2 Let Obsidian sync by itself: Obsidian Git

**In short**: install the Git plugin in Obsidian and set it to download at startup and to save and sync every 10 minutes. From then on, your notes are uploaded and downloaded while Obsidian is open. **While Obsidian is closed, nothing is synced.**

**Install the plugin**

1. Obsidian → **Settings** → **Community plugins**. The first time, press **Exit Restricted mode**.
2. Press **Browse**, search for “Git”, and choose **Git** by Vinzent (this is Obsidian Git). Press **Install**, then **Enable**.

**Set it up (Settings → Git, on the left under Community plugins)**

The settings of the plugin are on several pages. Open them one by one:

| Page | Setting | Set it to | What it does |
|---|---|---|---|
| **Sync** | **Pull on startup** | On | Downloads the changes from the other computer as soon as Obsidian opens |
| **Sync** | **Push on commit-and-sync** | On (default) | Uploads each saved version (commit) once it is made |
| **Sync** | **Pull on commit-and-sync** | On (default) | Downloads before uploading, which means fewer conflicts |
| **Automatic** | **Auto commit-and-sync interval (minutes)** | `10` | Every 10 minutes: save a version, download, upload (the default, 0, means never) |
| **Automatic** | **Auto pull interval (minutes)** | `10` | Also downloads every 10 minutes when you have changed nothing, so notes from the other computer arrive without waiting for your next change |
| **Automatic** | **Commit message on auto commit-and-sync** | The default `vault backup: {{date}}` is fine. To see which computer it was, use `{{hostname}} {{date}}` | The description of each saved version |

Leave the other settings as they are, especially those under **Advanced**. **Use separate commit and push intervals** stays off.

**Sign in for the first time**

- **Windows**: press `Ctrl+P` to open the command palette, then type and run **Git: Commit-and-sync**. The first time, Git Credential Manager opens a GitHub sign-in window. Choose to sign in with the browser and allow access there. You don't have to sign in again.
- **macOS** (this is step 3 of [What you need](#what-you-need), from the Obsidian Git documentation):
  1. On github.com, click your picture at the top right → **Settings** → **Developer settings** at the bottom left → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
  2. Fill in the form, press **Generate token** and copy the token (it is shown only this once):
     - **Token name**: “obsidian-git-mac”.
     - **Expiration**: choose a date. After that date, you do these steps again.
     - **Repository access**: **Only select repositories**, then `lin-thesis-notes`.
     - **Permissions**: set **Contents** to **Read and write** and **Commit statuses** to **Read and write** (Metadata becomes Read-only by itself).
  3. Open Terminal and type `cd ` (with a space after it). Drag the notes folder from Finder into the Terminal window and press Enter. Then type `git pull` and press Enter.
  4. For `Username`, type `lin-example`. For `Password`, paste the token (nothing appears while you paste) and press Enter. If you see something like `Already up to date.`, it worked. The keychain remembers it, and Obsidian Git doesn't ask again.
  5. A token is like a password: don't paste it into a note or send it to anyone.
- If Obsidian Git says that it can't find the author (author identity unknown), open the **Identity** page of its settings and fill in **Repository author name** and **Repository author email**.

**Every day**

- **When you start**: open Obsidian first (Pull on startup downloads the changes), then Zotero.
- **When you stop**: before you close Obsidian, run **Git: Commit-and-sync** from the command palette, or use **Git: Commit-and-sync and then close Obsidian**. Otherwise, the changes of the last 10 minutes are uploaded only the next time you open Obsidian.
- **While Obsidian is closed**: nothing is synced. If the computer that does the automatic updates (the office desktop) writes new notes while only Zotero is open, they are uploaded only when Obsidian opens. So before you change computers, open Obsidian on the old one and let it sync once.
- To see the state of the sync, run **Git: Open source control view** from the command palette.

## 3 Second computer: download the same folder

**In short**: on the laptop, download (clone) `lin-thesis-notes` with GitHub Desktop, open it in Obsidian, and set it as the ZotMax notes folder. ZotMax sees that “Office desktop” does the automatic updates, so the laptop doesn't write the same files at the same time.

First make sure that everything on the office desktop has been uploaded: Obsidian was open and has synced once, or GitHub Desktop shows nothing left to upload.

**Download with GitHub Desktop**

1. Install GitHub Desktop on the laptop and sign in with the same account, `lin-example` (see “Sign in” in section 1). If you use Obsidian, also install Git on the laptop, as described in [What you need](#what-you-need).
2. **File** → **Clone repository…** (macOS: **Clone Repository…**).
3. On the **GitHub.com** tab, choose `lin-example/lin-thesis-notes`.
4. Next to **Local path**, press **Choose…** and select where to put it (for example Documents). GitHub Desktop creates the folder `lin-thesis-notes` there.
5. Press **Clone** and wait until it has finished.

The folder has another name than on the office desktop (`lin-thesis-notes`, not `Thesis notes`). That is fine: ZotMax remembers the folder location on each computer separately.

**Open it in Obsidian**

1. In Obsidian, click the vault name at the bottom left → **Manage vaults…** → **Open folder as vault** → choose the folder `lin-thesis-notes`.
2. Obsidian asks “Do you trust the author of this vault?” The author is you, so press **Trust author and enable plugins**. The Obsidian Git plugin and its settings came with the folder, so you don't have to install it again.
3. Sign in once on the laptop, as in “Sign in for the first time” in [section 2](#2-let-obsidian-sync-by-itself-obsidian-git) (Windows: Git Credential Manager; macOS: a token).

**Choose this folder in Zotero**

1. On the laptop: Zotero's settings → **ZotMax** → **Sync** → “Notes folder (Obsidian or a plain folder)”.
2. Choose the **same type** as on the office desktop: **Obsidian vault**, or **Plain folder (no Obsidian)**.
3. Next to the folder location, press **Choose Folder…** and select `lin-thesis-notes`.
4. Scroll down to “One notes folder on two computers”. It should say: “Automatic updates: “Office desktop” (since 2026-12-11). Here, auto-sync, retraction updates and scheduled searches don't write to this folder; commands you run work as usual.”
5. Under “**This computer's name:**”, type “Laptop”.
6. There is no “Create .gitignore” button, because `.gitignore` came with the folder.

If automatic sync is on, the laptop also shows this line under “Automatic sync”: “This computer doesn't do the automatic updates: auto-sync only updates Notion; “Office desktop” updates the notes folder.”

## Which computer updates automatically

**In short**: for one notes folder, **only one computer writes files in the background**. The settings call this “automatic updates”. The commands you run yourself work on every computer. So Zotero can be open on both without the two writing the same notes and overwriting each other.

**Automatic updates (only that one computer)**

- **Automatic sync**: updates a literature note as soon as you change the Zotero item, its annotations or its notes. It also marks items you deleted in Zotero as “Deleted”.
- **Retraction alerts**: when Zotero finds a retraction, notes that were already synced are updated.
- **The scheduled searches of the topic search bot and the PubMed watch**: ZotMax checks every hour and searches when one is due.

**What you run yourself (every computer)**: a manual sync, updating the research dashboard, home page and topic pages, PRISMA, progress reports, the appraisal form, **Topic Search Bot: Search Now**, **Check for New Papers (PubMed Watch)** and all other commands. The other computer only stops writing by itself in the background; everything still works there.

**Why only one**: with Zotero open on both computers, Zotero's sync sends the same change to both. Both would then change the same note at the same time, and the next Git sync would find a conflict. The scheduled searches would also import the same papers twice.

**How ZotMax knows which one**: the hidden file `.zotmax/auto-writer.json` in the notes folder holds the name of the computer and the date it started. It is synced with the folder, so the second computer knows as soon as it has downloaded it. If you have only one computer, you can ignore this: the first automatic update makes it the one.

**What happens on the other computer**

- The first time it skips an automatic update, you see one message: “ZotMax: this computer doesn't do the automatic updates”. It says: ““Office desktop” does the automatic updates of the notes folder (auto-sync, retraction alerts, the scheduled runs of the search bot and the PubMed watch). The commands you run on this computer still work. To let this computer do it: Settings → ZotMax → Sync → Notes folder.” You see it only once, as long as the same computer does the updates.
- Automatic sync still updates Notion. It only leaves the notes folder alone.
- When you change something in Zotero on the laptop, the note is updated in one of two ways: Zotero is open on the office desktop and receives the change through Zotero's sync, or you run a sync on the laptop yourself.
- The settings of the topic search bot and the PubMed watch are kept in ZotMax on each computer. The scheduled searches run only on the computer that does the automatic updates. On the other one, you can still run **Topic Search Bot: Search Now** and **Check for New Papers (PubMed Watch)**, or press “Check All Now” in the settings. So let **the computer where you set up the bot and the watch** do the automatic updates.

**Let the other computer do it**

1. On the computer that will take over, open Zotero's settings → ZotMax → Sync → Notes folder → “One notes folder on two computers”.
2. Press **Let this computer do it**. You see: “This computer does the automatic updates now. The other stops once it receives this change (next Git sync).”
3. Keep Obsidian open for one sync (or upload with GitHub Desktop). The other computer stops its automatic updates after it has downloaded the change.

**A computer that is broken or no longer used**: you don't need to do anything on it. On the computer you keep, you see for example “Automatic updates: “Office desktop” (since 2026-09-01)”. Press **Let this computer do it**.

**What the settings can say**

| Message | What it means | What to do |
|---|---|---|
| Automatic updates: this computer (Office desktop). | It is this one | Nothing |
| Automatic updates: “Office desktop” (since 2026-12-11). … | It is the other one | To change it, press **Let this computer do it** |
| No computer does the automatic updates yet: the first one that runs one takes over. | Nothing has been recorded yet | To choose one yourself, press **Let this computer do it** |
| Can't read .zotmax/auto-writer.json (most likely a sync conflict), so automatic updates are paused on both computers. Press “Let this computer do it” to fix it. | A sync conflict damaged the file | On the computer that should do the updates, press **Let this computer do it** |

While the file can't be read, both computers show “ZotMax: automatic updates paused” once each time you open Zotero, until you press **Let this computer do it** on one of them.

**Special case**: if you copy a whole Zotero profile to a new computer, ZotMax takes the two for the same computer, and both do the automatic updates. On a new computer, install Zotero and ZotMax fresh and don't copy the profile.

## Phone (optional)

**In short**: there is **no ZotMax on phones and tablets**; it runs only in Zotero on a computer. You can install Obsidian Git on a phone, but its author calls it very unstable there and advises against it. On a phone, we recommend only reading your notes, or using Obsidian Sync or iCloud.

**Limits of Obsidian Git on a phone** (from its documentation)

- It uses a JavaScript version of Git there. With a large notes folder it is slow, and Obsidian may crash, run out of memory or never finish downloading. The author says that he can't fix this.
- You can only sign in with a GitHub **personal access token** (no SSH). The token is kept in Obsidian on the phone (plugin settings, **Identity** → **Git server password or access token**). If you lose the phone, delete this token on GitHub.
- Systems allow different characters in file names. A name that works on your computer can make the download fail on the phone.

**What we recommend**

- **Only to read**: sign in to github.com in the phone's browser and open `lin-thesis-notes`. You can read every note there. Only you can see a private repository, when you are signed in. Obsidian's cards and links appear as ordinary text.
- **To read and highlight in Obsidian**: sync the notes folder of one of the computers to the phone or tablet with Obsidian Sync or iCloud, see [FAQ: a Windows computer with an iPad](faq.md#a-windows-computer-with-an-ipad). Obsidian Sync doesn't sync hidden folders such as `.git`, so you can use it together with Git. iCloud syncs `.git` too, and the Obsidian Git documentation warns that this can make Obsidian open very slowly on the phone.
- **If you still want Obsidian Git on the phone**: first upload all changes on both computers. Then follow the Obsidian Git documentation (Getting Started › Mobile), and treat it as an experiment.

## If there is a conflict

**In short**: a conflict means that both computers changed the same file between two syncs. Git keeps both versions in the file and lets you choose. For pages made by ZotMax, keep either one, and later create the page again on the computer that does the automatic updates. For text you wrote yourself, put the two versions together by hand.

**When it happens**: for example, you change “✍️ My notes” in a note on the office desktop, and before it is synced, you change the same note on the laptop. ZotMax itself rarely causes conflicts: it doesn't rewrite a page when only the time stamp would change, and only one computer does the automatic updates.

**Solve it in Obsidian** (from the Obsidian Git documentation)

1. Obsidian shows a message such as “Merge conflict in 1 file. Resolve conflicts and commit manually.”
2. Run **Git: Open source control view** from the command palette. The files are listed under **Conflicts**. Click one to open it.
3. For each marked block, choose **Keep ours** (the version on this computer), **Keep theirs** (the version downloaded from the other computer) or **Keep both** (keep the two and then edit them into one). You can also edit the text directly. If you do, delete the marker lines `<<<<<<<`, `=======` and `>>>>>>>` (and `|||||||`, if there is one).
4. When the number of conflicts next to the file is 0, press **Mark resolved** (the plus icon) next to it. Do this for every file.
5. When **Conflicts** is empty, type a short description in the source control view and press **Commit** to finish. Then run **Git: Commit-and-sync** (or **Git: Push**). Until you commit, the automatic sync stays stopped.

**Solve it in GitHub Desktop** (without Obsidian): if there is a conflict when you press **Pull origin**, GitHub Desktop lists the files, in a window with a title like “Resolve conflicts before Merge”. For each file, use **Open in …** to edit it in your text editor, or choose one version from the drop-down menu (**Use the modified file from …**). When all are done, press **Continue merge** and then **Push origin**.

**Which version to keep**

| File in conflict | What to do |
|---|---|
| Made by ZotMax: the part of a literature note between `%% zotero-bridge:start %%` and `%% zotero-bridge:end %%`, the research dashboard, the home page, topic pages | Keep either one (**Keep theirs** is the least work). Then, on the computer that does the automatic updates, sync the paper again, or press “Update Home and Topic Pages” on the project page (Quick Commands: Update Research Dashboard). ZotMax writes the right content again |
| Written by you: “✍️ My notes”, text outside that part, your own notes | **Keep both**, then edit the two into one |
| Evidence notes, claims and next steps in `ZotMax/Records/` | You wrote these. Read both versions and keep the right sentence. Keep only one set of the properties at the top that start with `zm_` |
| `ZotMax/projects.json`, `ZotMax/references.json` | Keep either one; ZotMax writes it again |
| `.zotmax/auto-writer.json` | Keep either one. Or leave it and press **Let this computer do it** on the computer that should do the automatic updates; ZotMax then writes the file again |

**How to avoid conflicts**: when you start, let Obsidian Git download first (open Obsidian and wait for Pull on startup), then write. When you stop, run **Git: Commit-and-sync**. Don't change the same note on both computers at the same time.

**Update the research dashboard, the home page and topic pages only on the computer that does the automatic updates.** Part of their content comes from the settings of that computer: AI usage, the number of papers the search bot has for you to review, and the link to the planet map. If you run “Update Research Dashboard” on both, the pages differ, and you easily get a conflict. You can sync single literature notes by hand on either computer.

## What not to put in it

**In short**: a private repository is not a safe. Keep these out of the notes folder: **patient data, research data that isn't de-identified, PDFs, API keys and passwords, and large data files**.

- **Patient data and research data that isn't de-identified**: private only means that others can't see it. If your password leaks, you lose your phone, you press “Make public” by mistake or you share the repository, the data is out. Git also keeps every version, so a file you delete is still in the history. Where you may keep research data depends on your IRB protocol and the rules of your hospital and university. Medical record numbers, names, dates of birth and anything in interview transcripts that identifies a person all count.
- **PDFs**: GitHub doesn't accept single files over 100 MB (it warns from 50 MB), and papers are under copyright. PDFs belong in Zotero, with Zotero's file syncing, and the `.gitignore` from ZotMax already keeps out `*.pdf`. If you put PDFs in the vault on purpose, they aren't uploaded, and the other computer doesn't have them.
- **API keys, passwords and tokens**: ZotMax keeps your API keys in Zotero's password manager, not in the notes folder. Don't paste them into notes. The same goes for the GitHub token on macOS.
- **Large data files**: SPSS files, raw data in Excel, interview recordings, videos. GitHub recommends keeping a repository under 1 GB. The more and the larger the files, the slower the sync on every computer.
- **Things already uploaded**: adding them to `.gitignore` later doesn't remove them from GitHub or from the history. If you uploaded sensitive data by mistake, the safest way is to delete the whole repository and create a new one (see [Stop syncing](#stop-syncing)), and to change any password or key that leaked.

## Without Obsidian: GitHub Desktop only

**In short**: if your notes folder is a plain folder, GitHub Desktop is all you need; you don't install Git separately. Do section 1 as described. Every day, download with **Fetch origin** / **Pull origin** before you start, and upload with **Commit to main** and **Push origin** when you stop. [Which computer updates automatically](#which-computer-updates-automatically) applies to you too.

**The first time**: follow [section 1](#1-first-computer-put-the-notes-folder-on-github) (create `.gitignore`, create and publish the private repository, name the computer). After you name the computer, `.zotmax/auto-writer.json` appears under **Changes** in GitHub Desktop. Upload it once, as in “When you stop” below.

**The second computer**: follow “Download with GitHub Desktop” and “Choose this folder in Zotero” in [section 3](#3-second-computer-download-the-same-folder), and choose the type **Plain folder (no Obsidian)**.

**Every day**

1. **When you start** (before you open Zotero): open GitHub Desktop and press **Fetch origin** at the top. If there is something new, the button changes to **Pull origin**; press it again to download.
2. **When you stop**: GitHub Desktop lists the changed files under **Changes** on the left. Type a few words in **Summary** at the bottom left (for example “11 Dec laptop”), press **Commit to main**, and then **Push origin** at the top.
3. If you forgot to upload before you changed computers, the changes from both are still put together. You get a conflict only if both changed the same file (see [If there is a conflict](#if-there-is-a-conflict)).

The computer that does the automatic updates writes notes in the background while Zotero is open, so it usually has something to upload when you stop.

## Stop syncing

**In short**: turn off Obsidian Git and remove the folder from GitHub Desktop. Your notes stay on your computers. Delete the repository on GitHub only if you want to.

1. **Obsidian**: Settings → Community plugins, and turn off **Git** (or uninstall it). To stop only one computer, do this only there.
2. **GitHub Desktop**: **Repository** → **Remove…**. In the window “Remove repository”, **don't tick** **Also move this repository to Recycle Bin** (macOS: Trash), and press **Remove**. GitHub Desktop then no longer manages the folder; the files are all still there.
3. **The repository on GitHub** (optional): first make sure that the notes on each computer are up to date, because the copy online will be gone. On github.com, open `lin-thesis-notes` → **Settings** → **General** → “Danger Zone” at the bottom → **Delete this repository**. Press **I want to delete this repository** and **I have read and understand these effects**, type the name of the repository and confirm. (According to GitHub, some repositories can be restored within 90 days.)
4. **Files that remain**: `.gitignore` and the `.zotmax` folder do no harm, and you can delete them. (ZotMax creates a small file in `.zotmax` again at the next automatic update.) The hidden `.git` folder holds the version history. Delete it if this should no longer be a Git folder; your notes aren't affected.
5. **The computer you go on using**: if its settings say that the other computer does the automatic updates (for example “Automatic updates: “Laptop” (since …)”), press **Let this computer do it**. Otherwise, this computer does no automatic updates.
