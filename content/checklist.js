/*
 * ZotMax — 勾選清單 (design 1.0.0 §2.5): a small window for the two notes the student ticks — the topic bot's 待看
 * list (topic-bot.js) and the citation-chase candidates (citation-chase.js) — so a student without Obsidian never
 * edits `- [ ]` by hand.
 *
 * The note stays the record: the window lists the task-list lines of the note's managed region (%% zotero-bridge:start
 * … %% zotero-bridge:end %%) that are not imported yet, each with its checkbox as the note has it, and saves the user's
 * ticks back by changing only the `[ ]`/`[x]` character of those lines (setTicks); nothing else in the file changes.
 * A line's key is the module's own (its DOI or PubMed link: citationChase.lineKey), so the ticks land on the right
 * lines even after the note was rewritten. The file is read again right before writing and the ticks applied to what
 * is there now (Obsidian may have it open: it reloads changed files).
 *
 * Buttons: 「匯入勾選的 n 篇」 (saves the ticks, then the module imports them), 「只儲存勾選」, 「開啟清單筆記」
 * (main.openNote), 「關閉」. When the modules open it: importChecked(collection, { review }) — review true (from the
 * project page), a plain notes folder (settings.app "folder"), or nothing ticked yet; an Obsidian user who ticked in
 * Obsidian imports directly as before.
 *
 * The helpers down to "the window" are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).checklist = factory(root);
	}
})(this, function (scope) {
	const DIALOG_URL = "chrome://zotero-bridge/content/checklist.xhtml";
	const DIALOG_ROOT = "zb-checklist";
	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const LEAD = "勾選想讀的；沒勾的不會進文獻庫。";
	const IMPORTED_MARK = "✅ 已匯入";
	const MARK_START_RE = /^%% zotero-bridge:start.*%%[ \t]*$/m;
	const MARK_END_RE = /^%% zotero-bridge:end %%[ \t]*$/m;
	// A task-list line, also inside a callout ("> - [ ] …"): box start, the tick character, box end, the rest
	const LINE_RE = /^((?:>[ \t]?)*[ \t]*[-*+][ \t]+\[)([ xX])(\][ \t]+)(.*)$/;
	// A part of a line that is only links (「[DOI](…) · [PubMed](…)」, 「[10.5555/x](https://doi.org/…)」)
	const LINKS_ONLY_RE = /^(?:\[[^\]]*\]\([^)]*\)\s*(?:·\s*)?)+$/;
	const MAX_WRITE_TRIES = 3;

	// ---------- the note (pure) ----------

	/** The managed region of a note: { start, end } offsets, or null. */
	function region(text) {
		text = String(text || "");
		let start = MARK_START_RE.exec(text);
		let end = MARK_END_RE.exec(text);
		if (!start || !end || end.index < start.index) return null;
		return { start: start.index, end: end.index };
	}

	/** Markdown → plain text: bold/italic marks, links (their text), backslash escapes. */
	function plain(s) {
		return String(s || "")
			.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
			.replace(/\*\*(.+?)\*\*/g, "$1")
			.replace(/(^|[^\\*])\*(?!\s)([^*]+?)\*/g, "$1$2")
			.replace(/\\(.)/g, "$1")
			.replace(/\s+/g, " ")
			.trim();
	}

	/**
	 * What the window shows for a line's text (after the box): { title, meta }. The parts are split at 「｜」; the
	 * first is the title (stars and year kept), the others (journal, score and reasons, source, island, listed date)
	 * joined with 「 · 」; parts that are only links (DOI, PubMed) are left out.
	 */
	function displayOf(rest) {
		let parts = String(rest || "").split("｜").map(p => p.trim()).filter(Boolean);
		let title = plain(parts.shift() || "") || "（無標題）";
		let meta = parts.filter(p => !LINKS_ONLY_RE.test(p)).map(plain).filter(Boolean).join(" · ");
		return { title, meta };
	}

	/** One line → { box, tick, end, rest, cr } or null (CRLF notes keep their \r). */
	function splitLine(line) {
		let cr = line.endsWith("\r") ? "\r" : "";
		let m = LINE_RE.exec(cr ? line.slice(0, -1) : line);
		return m ? { box: m[1], tick: m[2], end: m[3], rest: m[4], cr } : null;
	}

	/**
	 * The task-list lines of the managed region, first line per key: [{ key, checked, imported, folded (inside a
	 * callout: the topic bot's 已過期 fold), title, meta }]. Lines whose keyOf(rest) is "" (no DOI or PMID) are skipped.
	 */
	function parseRows(text, keyOf) {
		text = String(text || "");
		let r = region(text);
		if (!r) return [];
		let out = [];
		let seen = new Set();
		for (let line of text.slice(r.start, r.end).split("\n")) {
			let m = splitLine(line);
			if (!m) continue;
			let key = keyOf(m.rest);
			if (!key || seen.has(key)) continue;
			seen.add(key);
			out.push(Object.assign({ key, checked: m.tick !== " ", imported: m.rest.startsWith(IMPORTED_MARK), folded: /^\s*>/.test(line) }, displayOf(m.rest)));
		}
		return out;
	}

	/** The rows the window lists: the ones not imported yet. */
	function openRows(text, keyOf) {
		return parseRows(text, keyOf).filter(r => !r.imported);
	}

	function tickMap(ticks) {
		if (ticks instanceof Map) return ticks;
		return new Map(Object.entries(ticks || {}));
	}

	/**
	 * The note with the given ticks (Map or object: key → true/false): only the `[ ]`/`[x]` character of the matching,
	 * not yet imported lines of the managed region changes; every other byte stays. opts.expected: the text as it was
	 * read; a different text (the file changed since) gives null, so the caller re-reads and applies again.
	 */
	function setTicks(text, ticks, keyOf, opts = {}) {
		text = String(text === undefined || text === null ? "" : text);
		if (opts.expected !== undefined && opts.expected !== null && text !== opts.expected) return null;
		let want = tickMap(ticks);
		let r = region(text);
		if (!r || !want.size) return text;
		let part = text.slice(r.start, r.end).split("\n").map((line) => {
			let m = splitLine(line);
			if (!m || m.rest.startsWith(IMPORTED_MARK)) return line;
			let key = keyOf(m.rest);
			if (!key || !want.has(key)) return line;
			let on = !!want.get(key);
			if (on === (m.tick !== " ")) return line;
			return `${m.box}${on ? "x" : " "}${m.end}${m.rest}${m.cr}`;
		}).join("\n");
		return text.slice(0, r.start) + part + text.slice(r.end);
	}

	/** How many of the ticks are on. */
	function countTicked(ticks) {
		let n = 0;
		for (let v of tickMap(ticks).values()) if (v) n++;
		return n;
	}

	function summaryText(n, total) {
		return n ? `勾選了 ${n} 篇（共 ${total} 篇）。` : `還沒有勾選（共 ${total} 篇）。`;
	}

	function importLabel(n) {
		return n ? `匯入勾選的 ${n} 篇` : "匯入勾選的文獻";
	}

	// ---------- the window ----------

	/**
	 * Fill the window: head (title, lead, the note's path, 全部勾選／全部取消勾選), one checkbox per row, foot (summary,
	 * 開啟清單筆記, 關閉, 只儲存勾選, 匯入勾選的 n 篇). handlers: { onChoose({ action, ticks }) | onChoose(null), onOpenNote }.
	 * Returns { boxes, ticks, choose } for tests.
	 */
	function render(doc, root, opts, handlers) {
		let el = (tag, attrs, text) => {
			let e = doc.createElementNS(HTML_NS, tag);
			for (let [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
			if (text !== undefined) e.textContent = text;
			return e;
		};
		root.replaceChildren();
		let rows = opts.rows || [];
		let decided = false;

		let head = el("header", { class: "zb-cl-head" });
		head.append(el("h1", { class: "zb-cl-title", id: "zb-ck-title" }, opts.title || "勾選清單"));
		head.append(el("p", { class: "zb-cl-lead" }, opts.lead || LEAD));
		if (opts.path) head.append(el("p", { class: "zb-cl-target zb-ck-path" }, `清單筆記：${opts.path}`));
		let bar = el("div", { class: "zb-cl-dims", role: "group", "aria-label": "一次調整勾選" });
		let all = el("button", { type: "button", class: "zb-ck-all" }, "全部勾選");
		let none = el("button", { type: "button", class: "zb-ck-none" }, "全部取消勾選");
		all.addEventListener("click", () => setAll(true));
		none.addEventListener("click", () => setAll(false));
		bar.append(all, none);
		head.append(bar);

		let list = el("div", { class: "zb-cl-list", role: "group", "aria-labelledby": "zb-ck-title" });
		let ul = el("ul", { class: "zb-ck-rows" });
		let boxes = [];
		rows.forEach((row, i) => {
			let id = `zb-ck-${i}`;
			let li = el("li", { class: "zb-ck-row", "data-zb-key": row.key });
			let box = el("input", { type: "checkbox", id });
			box.checked = !!row.checked;
			box.addEventListener("change", update);
			let label = el("label", { class: "zb-ck-title", for: id }, row.title);
			li.append(box, label);
			let meta = [row.meta, row.folded && opts.foldedLabel ? opts.foldedLabel : ""].filter(Boolean).join(" · ");
			if (meta) {
				box.setAttribute("aria-describedby", `${id}-meta`);
				li.append(el("p", { class: "zb-ck-meta", id: `${id}-meta` }, meta));
			}
			ul.append(li);
			boxes.push({ box, row });
		});
		if (rows.length) list.append(ul);
		else list.append(el("p", { class: "zb-cl-empty" }, "清單裡沒有還沒匯入的文獻。"));

		let foot = el("footer", { class: "zb-cl-foot" });
		let summary = el("p", { class: "zb-cl-summary", role: "status", "aria-live": "polite" });
		let openNote = el("button", { type: "button", class: "zb-ck-open" }, "開啟清單筆記");
		let close = el("button", { type: "button", class: "zb-cl-cancel" }, "關閉");
		let save = el("button", { type: "button", class: "zb-ck-save" }, "只儲存勾選");
		let apply = el("button", { type: "button", class: "zb-cl-apply" }, importLabel(0));
		openNote.addEventListener("click", () => {
			try {
				if (handlers.onOpenNote) handlers.onOpenNote();
			}
			catch (e) {
				Zotero.logError(e);
			}
		});
		close.addEventListener("click", () => choose(null));
		save.addEventListener("click", () => choose({ action: "save", ticks: ticks() }));
		apply.addEventListener("click", () => {
			if (countTicked(ticks())) choose({ action: "import", ticks: ticks() });
		});
		if (!handlers.onOpenNote) openNote.hidden = true;
		let buttons = el("div", { class: "zb-cl-buttons" });
		buttons.append(openNote, close, save, apply);
		foot.append(summary, buttons);
		root.append(head, list, foot);
		root.addEventListener("keydown", (ev) => {
			if (ev.key === "Escape") {
				ev.preventDefault();
				choose(null);
			}
		});

		function ticks() {
			return new Map(boxes.map(b => [b.row.key, !!b.box.checked]));
		}

		function setAll(on) {
			for (let b of boxes) b.box.checked = on;
			update();
		}

		function update() {
			let n = countTicked(ticks());
			summary.textContent = summaryText(n, boxes.length);
			apply.textContent = importLabel(n);
			apply.disabled = decided || !n;
			save.disabled = decided || !boxes.length;
			all.disabled = decided || !boxes.length;
			none.disabled = decided || !boxes.length;
		}

		function choose(result) {
			if (decided) return;
			decided = true;
			update();
			close.disabled = true;
			handlers.onChoose(result);
		}

		update();
		try {
			(boxes.length ? boxes[0].box : close).focus();
		}
		catch (e) {}
		return { boxes, ticks, choose, update };
	}

	// ---------- Zotero ----------

	// Test hooks: onOpen(win, view) once the window shows the rows; read/write (IOUtils by default)
	let runtime = {
		onOpen: null,
		read: p => IOUtils.readUTF8(p),
		write: (p, t) => IOUtils.writeUTF8(p, t),
	};

	/** Wait for the dialog document (not the initial about:blank) to be ready. */
	function waitForDialog(win, timeoutMs = 15000) {
		return new Promise((resolve, reject) => {
			let start = Date.now();
			let check = () => {
				try {
					let doc = win.document;
					let rootEl = doc && doc.getElementById(DIALOG_ROOT);
					if (rootEl && doc.readyState === "complete") {
						resolve(rootEl);
						return;
					}
				}
				catch (e) {}
				if (win.closed || Date.now() - start > timeoutMs) {
					reject(new Error("勾選清單的視窗沒有開啟"));
					return;
				}
				setTimeout(check, 50);
			};
			check();
		});
	}

	// The open window: one at a time (a second 匯入 brings it to the front instead)
	let current = null;

	/** The user's choice in the window: { action: "import" | "save", ticks: Map } or null (closed, or one is open already). */
	async function choose(opts) {
		if (current && !current.closed) {
			try {
				current.focus();
			}
			catch (e) {}
			return null;
		}
		let main = opts.win || Zotero.getMainWindow();
		let win = main.openDialog(DIALOG_URL, "zotero-bridge-checklist", "chrome,dialog=no,resizable,centerscreen");
		current = win;
		let rootEl;
		try {
			rootEl = await waitForDialog(win);
		}
		catch (e) {
			current = null;
			throw e;
		}
		return new Promise((resolve) => {
			let done = false;
			let finish = (result) => {
				if (done) return;
				done = true;
				if (current === win) current = null;
				resolve(result);
				try {
					if (!win.closed) win.close();
				}
				catch (e) {}
			};
			win.addEventListener("unload", () => finish(null));
			let title = opts.title || "勾選清單";
			try {
				win.document.title = title;
				if (win.document.documentElement) win.document.documentElement.setAttribute("title", title);
			}
			catch (e) {}
			let view = render(win.document, rootEl, opts, { onChoose: finish, onOpenNote: opts.onOpenNote });
			if (runtime.onOpen) runtime.onOpen(win, view);
		});
	}

	/**
	 * Open the 勾選清單. opts: { title, path (the note, folder-relative, shown), rows (openRows), lead, foldedLabel, win,
	 * onOpenNote(), onSave(ticks), onImport(ticks) }. Resolves with what onSave/onImport return for the button pressed
	 * (without them, the choice { action, ticks }), or null when the window is closed. Throws when it cannot open.
	 */
	async function open(opts = {}) {
		let picked = await choose(opts);
		if (!picked) return null;
		if (picked.action === "save") return opts.onSave ? opts.onSave(picked.ticks) : picked;
		return opts.onImport ? opts.onImport(picked.ticks) : picked;
	}

	/**
	 * Write the ticks into the note at `path`: read it, apply them, read it again right before writing and start over
	 * when it changed meanwhile (Obsidian or a sync wrote it). → { text, changed }.
	 */
	async function saveTicks(path, ticks, keyOf) {
		for (let i = 0; i < MAX_WRITE_TRIES; i++) {
			let base = await runtime.read(path);
			let next = setTicks(base, ticks, keyOf);
			let now = await runtime.read(path);
			let checked = setTicks(now, ticks, keyOf, { expected: base });
			if (checked === null) continue;
			if (next !== base) await runtime.write(path, next);
			return { text: next, changed: next !== base };
		}
		throw new Error("清單筆記一直在變動，勾選沒有存下：請稍後再試一次。");
	}

	return {
		DIALOG_URL, LEAD, IMPORTED_MARK,
		// pure
		region, plain, displayOf, parseRows, openRows, setTicks, countTicked, summaryText, importLabel, render,
		// Zotero
		runtime, open, saveTicks,
	};
});
