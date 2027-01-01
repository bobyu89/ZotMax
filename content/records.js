/*
 * 證據摘記與下一步: the plain Markdown files that ZotMax in Zotero and the ZotMax plugin in Obsidian both read
 * and write. One file per record in ZotMax/Records, readable and editable without either of them.
 *
 *   types   idea      想法        a free thought about the project
 *           evidence  證據摘記    a passage of a paper, and what the student makes of it
 *           claim     主張        a sentence the student dares to write, with the evidence notes for and against it
 *           next      下一步      the first thing to do next time
 *
 * What the student sees and edits is the body, and the body is what counts: its first paragraphs are the sentence,
 * its task lines are the steps (ticking one finishes it, in any Markdown app). The zm_ properties hold the links
 * (project, paper, passage) and a copy of the sentence for tables. A record is known by zm_id, never by its file
 * name or folder, so renaming one is safe.
 *
 * This file is packed into both programs (scripts/build.mjs): no host API, no network, no dependency.
 */
(function (scope, factory) {
	if (typeof module !== "undefined" && module.exports) module.exports = factory();
	else scope.ZB.records = factory();
})(this, function () {
	"use strict";

	const VERSION = 1;
	/** Where new records go. Neutral in language, and the same for both programs. */
	const FOLDER = "ZotMax/Records";
	/** The Zotero collections, written by ZotMax in Zotero for the Obsidian plugin (see projectsText). */
	const PROJECTS = "ZotMax/projects.json";
	/** What the citations of a draft need, written by ZotMax in Zotero for the papers with a note (see referencesText). */
	const REFERENCES = "ZotMax/references.json";
	const TYPES = ["idea", "evidence", "claim", "next"];
	/** How an evidence note bears on a claim. */
	const ROLES = ["support", "challenge", "indirect", "different"];
	const CSS_CLASS = "zotmax-record";

	const PROJECT = /^(?:library|groups\/\d+)\/collections\/[A-Z0-9]+$|^local-[a-z0-9-]{4,60}$/;
	const PAPER = /^(?:library|groups\/\d+)\/[A-Z0-9]+$/;
	const LINK = /^zotero:\/\/(?:select|open-pdf|open)\/(?:library|groups\/\d+)\/items\/[A-Z0-9]+(?:\?[A-Za-z0-9=&%._-]*)?$/;
	const ID = /^[a-z0-9-]{6,80}$/;

	// The few words that end up in the files; the reader knows both languages, whatever wrote the file
	const WORDS = {
		"zh-TW": {
			idea: "想法", evidence: "證據摘記", claim: "主張", next: "下一步",
			support: "支持", challenge: "反駁", indirect: "間接", different: "不能比較",
			colon: "：", comma: "，", page: "第 {0} 頁", pdf: "回到 PDF", item: "在 Zotero 開啟", note: "文獻筆記",
			two: "{0} 與 {1}", many: "{0} 等", cite: "{0}（{1}）", undated: "無日期",
		},
		"en-US": {
			idea: "Idea", evidence: "Evidence note", claim: "Claim", next: "Next step",
			support: "Supports", challenge: "Contradicts", indirect: "Indirect", different: "Not comparable",
			colon: ": ", comma: ", ", page: "p. {0}", pdf: "Open the PDF", item: "Open in Zotero", note: "Literature note",
			two: "{0} & {1}", many: "{0} et al.", cite: "{0} ({1})", undated: "n.d.",
		},
	};
	const words = lang => WORDS[/^zh/i.test(lang || "") ? "zh-TW" : "en-US"];
	const fill = (text, ...values) => text.replace(/\{(\d)\}/g, (_, k) => values[k]);

	// ── Text ────────────────────────────────────────────────────────────

	/** On one line, without control characters: what a property or a file name can hold. */
	function flat(value) {
		return String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/ {2,}/g, " ").trim();
	}

	/** As typed, with tidy line ends. */
	function lines(value) {
		return String(value == null ? "" : value).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
			.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
	}

	// Only what would change the note's structure or load something is escaped, so 「p < .05，OR = 1.2」 stays as typed
	const guard = text => text.replace(/\\(?=[\\`*_{}[\]<>()#+\-.!|~=$%])/g, "\\\\").replace(/\[\[/g, "\\[\\[").replace(/!\[/g, "\\!\\[")
		.replace(/<(?=[a-z/!?])/gi, "\\<").replace(/%%/g, "\\%\\%");
	// A line of only - or = makes the line above it a heading, however short it is; $$ at the start of a line takes in
	// everything up to the next $$, the rest of the note included
	const guardStart = text => text.replace(/^([ \t]*)(#{1,6}(?=\s|$)|>|-+[ \t]*$|=+[ \t]*$|\|)/gm, "$1\\$2")
		.replace(/^([ \t]*)([-*+])(?=\s+\[)/gm, "$1\\$2").replace(/^([ \t]*)(```|~~~|\$\$)/gm, "$1\\$2")
		// 「[限制]: 只看住院病人」 is a link's address, which reading view doesn't show; a zotero: link at the start is our own line
		.replace(/^([ \t]*)\[(?=[^\]\n]+\](?::|\(zotero:))/gm, "$1\\[");
	/** The student's words in the body: their own **bold** and lists work. */
	const own = text => guardStart(guard(lines(text)));
	/** A paper's words in the body: nothing in them is formatting. */
	const quoted = text => guardStart(guard(lines(text)).replace(/[*_`$]|~~|==/g, m => m.replace(/./g, "\\$&")));
	const plain = text => text.replace(/\\([\\`*_{}[\]<>()#+\-.!|~=$%])/g, "$1");
	/** A label inside [[…|label]] or [label](…). */
	const label = text => flat(text).replace(/[[\]|<>\\]/g, " ").replace(/ {2,}/g, " ").trim();

	function short(text, n) {
		let chars = [...flat(text)];
		return chars.length > n ? `${chars.slice(0, n - 1).join("").trimEnd()}…` : chars.join("");
	}

	/** 「Chen 與 Smith（2024）」 / "Chen & Smith (2024)" from a literature note's authors and year. */
	function cite(authors, year, lang) {
		let w = words(lang);
		let names = (Array.isArray(authors) ? authors : authors ? [authors] : []).map(a => flat(a).split(",")[0].trim()).filter(Boolean);
		if (!names.length) return "";
		let who = names.length === 1 ? names[0] : names.length === 2 ? fill(w.two, names[0], names[1]) : fill(w.many, names[0]);
		return fill(w.cite, who, flat(year) || w.undated);
	}

	const COLOURS = "(?:🟡|🔴|🟢|🔵|🟣|🟠|🟤|⚪|⚫|🩷)";
	const HIGHLIGHT = new RegExp(`^(?:==)?${COLOURS}`, "u");
	/** A highlight's line with its link: the marked words, and the 「 · [p. 5](zotero://…)」 at the end. */
	const MARKED = new RegExp(`^(\\s*(?:>\\s*)*(?:[-*+]\\s+)?==${COLOURS}.*?==).*?(\\s·\\s\\[[^\\]]*\\]\\(zotero:[^)]*\\).*)$`, "u");

	/**
	 * A passage as selected in a literature note, without ZotMax's Markdown: { quote, uri, page }.
	 * "> > - ==🟡Falls decreased by 30%== · [p. 5](zotero://open-pdf/…)" → "Falls decreased by 30%", the link, "5"
	 */
	function passage(selected) {
		let text = String(selected || "");
		let uri = (text.match(/zotero:\/\/open(?:-pdf)?\/[^\s)\]]+/g) || []).find(u => LINK.test(u)) || "";
		let page = "";
		// Of a highlight only the marked words are the paper's: not what ZotMax prints after them (the meaning of the
		// colour), and not the lines below (the student's own 💬 comment, tags)
		let below = false;
		text = text.split(/\r?\n/).filter((l) => {
			l = l.replace(/^\s*(?:>\s*)*/, "");
			if (l.startsWith("💬")) below = true;
			else if (!l || /^[-*+]\s/.test(l) || HIGHLIGHT.test(l)) below = false;
			let keep = !below;
			if (/ · \[[^\]]*\]\(zotero:[^)]*\)\s*$/.test(l)) below = true;
			return keep;
		}).map(l => l.replace(MARKED, "$1$2")).join("\n");
		text = text.replace(/\s*·?\s*\[(?:p\.\s*|第\s*)([^\]]+?)(?:\s*頁)?\]\([^)]*\)/g, (_, p) => {
			page = page || p.trim();
			return "";
		});
		// The same without the link, as copied from the reading view
		text = text.replace(/\s+·\s+(?:p\.\s*(\S+)|第\s*(\S+)\s*頁)\s*$/gm, (_, a, b) => {
			page = page || a || b || "";
			return "";
		});
		text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1");
		text = text.split(/\r?\n/).filter(l => !/^\s*(?:>\s*)*\[![\w-]+/.test(l))
			.map(l => l.replace(/^\s*(?:>\s*)*(?:[-*+]\s+)?/, "")).join("\n");
		// The marks go one by one, as a selection can begin or end inside a highlight: 「==🟡」 and the 「==」 beside a word
		// (not that of 「a == b」), the colour as rendered in a full text, <u> of an underline. A picture's line,
		// 「🟣 *[圖片註記]*」, has no words of the paper
		text = text.replace(new RegExp(`^${COLOURS} \\*?\\[[^\\]]*\\]\\*?$`, "gmu"), "")
			.replace(new RegExp(`${COLOURS} ?`, "gu"), "").replace(/==(?=\S)|(?<=\S)==/g, "")
			.replace(/<\/?(?:u|sup|sub|mark)>/gi, "");
		return { quote: lines(plain(text)), uri, page: page || pageOf(uri) };
	}

	function pageOf(uri) {
		let m = /[?&]page=([^&]+)/.exec(uri || "");
		return m ? m[1] : "";
	}

	// ── Frontmatter ─────────────────────────────────────────────────────

	function split(text) {
		let m = /^\ufeff?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text || "");
		return m ? { fm: m[1], body: text.slice(m[0].length) } : { fm: "", body: String(text || "") };
	}

	function scalar(raw) {
		raw = raw.trim();
		if (raw[0] === '"') {
			try {
				return String(JSON.parse(raw));
			}
			catch (e) {}
			return raw.replace(/^"|"$/g, "");
		}
		if (raw[0] === "'") return raw.replace(/^'|'$/g, "").replace(/''/g, "'");
		return raw.replace(/\s+#.*$/, "");
	}

	/** The top-level keys, as ZotMax or Obsidian's property editor writes them: values, lists and folded blocks. */
	function properties(fm) {
		let out = {};
		let key = null;
		let block = null;
		for (let line of String(fm || "").split(/\r?\n/)) {
			let m = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(line);
			if (m) {
				key = m[1];
				let raw = (m[2] || "").trim();
				block = /^[>|][+-]?$/.test(raw) ? [] : null;
				if (block) out[key] = "";
				else if (/^\[.*\]$/.test(raw)) {
					try {
						out[key] = JSON.parse(raw).map(String);
					}
					catch (e) {
						out[key] = raw.slice(1, -1).split(",").map(scalar).filter(Boolean);
					}
				}
				else out[key] = scalar(raw);
			}
			else if (key && block && (/^\s/.test(line) || !line)) {
				block.push(line.trim());
				out[key] = block.join(" ").trim();
			}
			else if (key && /^\s*-\s+/.test(line)) {
				if (!Array.isArray(out[key])) out[key] = [];
				out[key].push(scalar(line.replace(/^\s*-\s+/, "")));
			}
			else if (key && /^\s+\S/.test(line) && typeof out[key] === "string") {
				out[key] = scalar(`${out[key]} ${line.trim()}`);
			}
		}
		return out;
	}

	/** One property set (or removed, with an empty value); every other line stays as it is. */
	function setProperty(fm, key, value) {
		let rows = fm ? fm.split(/\r?\n/) : [];
		let at = rows.findIndex(l => l.startsWith(`${key}:`));
		let count = 0;
		if (at >= 0) {
			count = 1;
			while (at + count < rows.length && (/^\s/.test(rows[at + count]) || /^-\s/.test(rows[at + count]))) count++;
		}
		else at = rows.length;
		let line = value == null || value === "" || (Array.isArray(value) && !value.length) ? [] : [`${key}: ${JSON.stringify(value)}`];
		rows.splice(at, count, ...line);
		return rows.join("\n");
	}

	// ── Body ────────────────────────────────────────────────────────────

	const TASK = /^([ \t]*[-*+]\s+\[)([^\]])(\]\s+)(.*)$/;
	const ROLE = new RegExp(`^- (?:${Object.values(WORDS).flatMap(w => ROLES.map(r => w[r])).join("|")})[：:]\\s*\\[\\[`);
	/** A line ZotMax wrote below the sentence: the quote, the links, the evidence of a claim, a step. */
	const managed = line => /^>/.test(line) || TASK.test(line) || ROLE.test(line) || /^\[[^\]]*\]\((?:zotero):\/\//.test(line);

	/** Lines of the body: the sentence, the steps { text, done, line }, the evidence lines of a claim. */
	function layout(body) {
		let rows = body.split(/\r?\n/);
		let start = rows.findIndex(l => l.trim());
		if (start < 0) start = rows.length;
		let end = start;
		while (end < rows.length && !managed(rows[end])) end++;
		while (end > start && !rows[end - 1].trim()) end--;
		let steps = [];
		let roles = [];
		rows.forEach((l, line) => {
			let m = TASK.exec(l);
			if (m && /[ x]/i.test(m[2]) && m[4].trim()) steps.push({ text: plain(m[4].trim()), done: m[2] !== " ", line });
			if (ROLE.test(l)) roles.push(line);
		});
		return { rows, start, end, steps, roles };
	}

	/**
	 * A record from its properties and its body, or null when it isn't one:
	 * { id, type, project, name, time, text, steps, source, paper, page, uri, annotation, quote, refs: [{ role, id }],
	 *   reviewed, newer }. newer: written by a later ZotMax, to be shown and never rewritten.
	 */
	function read(props, body) {
		let p = props || {};
		let one = key => flat(Array.isArray(p[`zm_${key}`]) ? p[`zm_${key}`][0] : p[`zm_${key}`]);
		let version = Number(one("version"));
		if (!Number.isSafeInteger(version) || version < 1 || !ID.test(one("id"))) return null;
		if (version > VERSION) return { id: one("id"), newer: true };
		if (!TYPES.includes(one("type")) || !PROJECT.test(one("project"))) return null;
		let parts = layout(body || "");
		let type = one("type");
		let sentence = plain(parts.rows.slice(parts.start, parts.end).join("\n")).trim();
		let steps = parts.steps.map(({ text, done }) => ({ text, done }));
		let time = Number(one("time"));
		let refs = Array.isArray(p.zm_refs) ? p.zm_refs : p.zm_refs ? [p.zm_refs] : [];
		return {
			id: one("id"), type, project: one("project"), name: one("name"),
			time: Number.isSafeInteger(time) && time > 0 ? time : 0,
			text: type === "next" ? (steps[0] || {}).text || sentence || one("text") : sentence || one("text"),
			steps,
			source: PAPER.test(one("source")) ? one("source") : "",
			paper: one("paper"), page: one("page"),
			uri: LINK.test(one("uri")) ? one("uri") : "",
			annotation: /^[A-Z0-9]+$/.test(one("annotation")) ? one("annotation") : "",
			quote: flat(p.zm_quote),
			refs: refs.map(s => String(s).split(":")).filter(([role, id]) => ROLES.includes(role) && ID.test(id || ""))
				.map(([role, id]) => ({ role, id })),
			reviewed: one("reviewed"),
		};
	}

	const parse = text => {
		let { fm, body } = split(text);
		return /^zm_version:/m.test(fm) ? read(properties(fm), body) : null;
	};

	function check(r) {
		if (!ID.test(r.id || "")) throw new Error("Invalid record ID");
		if (!TYPES.includes(r.type)) throw new Error("Invalid record type");
		if (!PROJECT.test(r.project || "")) throw new Error("Invalid project");
		if (!Number.isSafeInteger(r.time)) throw new Error("Invalid time");
		if (!lines(r.text)) throw new Error("Empty record");
		if (r.source && !PAPER.test(r.source)) throw new Error("Invalid paper");
		if (r.uri && !LINK.test(r.uri)) throw new Error("Invalid link");
	}

	const evidenceLine = (w, l) => `- ${w[l.role]}${w.colon}[[${l.path.replace(/\.md$/, "").replace(/[[\]|#^]/g, " ")}|${short(label(l.text), 60)}]]${l.paper ? ` · ${label(l.paper)}` : ""}`;

	/**
	 * A new record's file. r: { id, type, project, name, time, text, next, source, paper, page, uri, annotation, quote }
	 * opts: { lang, links: [{ role, id, path, text, paper }] (a claim), literature: vault path of the literature note }
	 */
	function note(r, opts = {}) {
		check(r);
		let w = words(opts.lang);
		let links = opts.links || [];
		if (r.type === "claim" && !links.length) throw new Error("A claim needs evidence");
		for (let l of links) if (!ROLES.includes(l.role) || !ID.test(l.id)) throw new Error("Invalid evidence");
		let fm = [
			["zm_version", VERSION], ["zm_id", r.id], ["zm_type", r.type], ["zm_label", w[r.type]], ["zm_time", r.time],
			["zm_project", r.project], ["zm_name", flat(r.name)], ["zm_text", flat(r.text)], ["zm_source", r.source],
			["zm_paper", flat(r.paper)], ["zm_page", flat(r.page)], ["zm_uri", r.uri], ["zm_annotation", r.annotation],
			["zm_quote", flat(r.quote)], ["zm_refs", links.map(l => `${l.role}:${l.id}`)], ["cssclasses", [CSS_CLASS]],
		].filter(([, v]) => v && (!Array.isArray(v) || v.length)).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
		let body = [];
		if (r.type === "next") body.push(`- [ ] ${guard(flat(r.text))}`);
		else body.push(own(r.text));
		if (lines(r.quote)) body.push(quoted(r.quote).split("\n").map(l => `> ${l}`.trimEnd()).join("\n"));
		let page = flat(r.page) || pageOf(r.uri);
		let back = [];
		if (r.uri) {
			let to = /^zotero:\/\/select\//.test(r.uri) ? w.item : w.pdf;
			back.push(`[${label([r.paper, page && fill(w.page, page)].filter(Boolean).join(w.comma)) || to}](${r.uri})`);
		}
		if (opts.literature) back.push(`[[${opts.literature.replace(/\.md$/, "").replace(/[[\]|#^]/g, " ")}|${w.note}]]`);
		if (back.length) body.push(back.join(" · "));
		if (links.length) body.push(links.map(l => evidenceLine(w, l)).join("\n"));
		if (r.type !== "next" && flat(r.next)) body.push(`- [ ] ${guard(flat(r.next))}`);
		return `---\n${fm.join("\n")}\n---\n\n${body.join("\n\n")}\n`;
	}

	/**
	 * The file after 「修改」: changes { text, next, links, project, name, source, paper, reviewed }. Only the sentence, the first open
	 * step and the evidence lines are replaced; whatever else the student added stays. A line of the sentence that says
	 * the same as before stays as it is in the file, and a [[link]] the student wrote stays one in a line that changes.
	 */
	function revise(file, changes, opts = {}) {
		let { fm, body } = split(file);
		let r = parse(file);
		if (!r || r.newer) throw new Error("Not a record this version can change");
		let w = words(opts.lang);
		let parts = layout(body);
		let rows = parts.rows.slice();
		let edits = []; // [from, count, lines], applied from the end
		if (changes.text !== undefined) {
			if (!lines(changes.text)) throw new Error("Empty record");
			if (r.type === "next") {
				let s = parts.steps[0];
				if (s) edits.push([s.line, 1, [rows[s.line].replace(TASK, (_, a, b, c) => `${a}${b}${c}${guard(flat(changes.text))}`)]]);
				else edits.push([parts.start, parts.end - parts.start, [`- [ ] ${guard(flat(changes.text))}`]]);
			}
			else {
				let kept = new Map(rows.slice(parts.start, parts.end).map(l => [plain(l).trimEnd(), l]));
				let typed = lines(changes.text).split("\n");
				let links = new Set([...kept.values()].join("\n").match(/(?<!\\)(?:!?\[\[[^\]\n]+\]\]|!\[[^\]\n]*\]\([^)\n]*\)|<\/?[a-z][^>\n]*>)/gi));
				let fresh = own(changes.text).split("\n").map((l, k) => kept.get(typed[k]) || [...links].reduce((x, link) => x.replaceAll(guard(link), () => link), l));
				if (parts.end === parts.start && parts.start < rows.length) fresh.push("");
				edits.push([parts.start, parts.end - parts.start, fresh]);
			}
			fm = setProperty(fm, "zm_text", flat(changes.text));
		}
		if (changes.next !== undefined && r.type !== "next") {
			let open = parts.steps.find(s => !s.done);
			let text = guard(flat(changes.next));
			if (open) edits.push([open.line, 1, text ? [rows[open.line].replace(TASK, (_, a, b, c) => `${a}${b}${c}${text}`)] : []]);
			else if (text) edits.push([rows.length, 0, [...(rows.length && rows[rows.length - 1].trim() ? [""] : []), `- [ ] ${text}`, ""]]);
		}
		if (changes.links) {
			if (r.type !== "claim" || !changes.links.length) throw new Error("A claim needs evidence");
			// Each in its place, with what the student wrote behind the link. Obsidian may have shortened the path
			let name = link => link.split("|")[0].split("/").pop();
			let fresh = changes.links.map(l => /^(.*?\[\[)(.*?)(\]\].*)$/.exec(evidenceLine(w, l)));
			for (let at of parts.roles) {
				let old = /\[\[(.*?)(\]\].*)$/.exec(rows[at]) || ["", "", ""];
				let k = fresh.findIndex(m => name(m[2]) === name(old[1]));
				let [m] = k < 0 ? [] : fresh.splice(k, 1);
				edits.push([at, 1, m ? [m[1] + m[2] + old[2]] : []]);
			}
			let last = parts.roles[parts.roles.length - 1];
			if (fresh.length) edits.push(last === undefined ? [parts.end, 0, ["", ...fresh.map(m => m[0])]] : [last + 1, 0, fresh.map(m => m[0])]);
			fm = setProperty(fm, "zm_refs", changes.links.map(l => `${l.role}:${l.id}`));
		}
		edits.sort((a, b) => b[0] - a[0]).forEach(([from, count, fresh]) => rows.splice(from, count, ...fresh));
		if (changes.project !== undefined) {
			if (!PROJECT.test(changes.project)) throw new Error("Invalid project");
			fm = setProperty(fm, "zm_project", changes.project);
		}
		if (changes.name !== undefined) fm = setProperty(fm, "zm_name", flat(changes.name));
		if (changes.source !== undefined) {
			if (!PAPER.test(changes.source)) throw new Error("Invalid paper");
			fm = setProperty(fm, "zm_source", changes.source);
		}
		if (changes.paper !== undefined) fm = setProperty(fm, "zm_paper", flat(changes.paper));
		if (changes.reviewed !== undefined) fm = setProperty(fm, "zm_reviewed", flat(changes.reviewed));
		return `---\n${fm}\n---\n${rows.join("\n").replace(/\n*$/, "\n")}`;
	}

	/** The file with a step ticked (or unticked). The step is found by its text, as the file may have changed. */
	function tick(file, text, done = true) {
		let { body } = split(file);
		let head = file.slice(0, file.length - body.length);
		let { rows, steps } = layout(body);
		let step = steps.find(s => s.text === text && s.done !== done);
		if (!step) return file;
		rows[step.line] = rows[step.line].replace(TASK, (_, a, b, c, d) => `${a}${done ? "x" : " "}${c}${d}`);
		return head + rows.join("\n");
	}

	/**
	 * The file with an open step worded anew (「修改」). Found by its text like tick(), because a record can hold several
	 * steps and revise() only knows the first. The file unchanged when the step is gone or done.
	 */
	function reword(file, text, fresh) {
		if (!flat(fresh)) throw new Error("Empty record");
		let { fm, body } = split(file);
		let head = file.slice(0, file.length - body.length);
		let { rows, steps } = layout(body);
		let step = steps.find(s => s.text === text && !s.done);
		if (!step) return file;
		rows[step.line] = rows[step.line].replace(TASK, (_, a, b, c) => `${a}${b}${c}${guard(flat(fresh))}`);
		// zm_text is the copy of a next step's own sentence
		if (step === steps[0] && properties(fm).zm_type === "next") head = `---\n${setProperty(fm, "zm_text", flat(fresh))}\n---\n`;
		return head + rows.join("\n");
	}

	/** 「2026-12-26 運動組跌倒少三成」: the date and how the sentence starts. No extension; the caller avoids a clash. */
	function fileName(r) {
		let d = new Date(r.time);
		let pad = n => String(n).padStart(2, "0");
		let chars = [...flat(lines(r.text).split("\n")[0]).replace(/[\\/:*?"<>|#^[\]%]/g, " ").replace(/ {2,}/g, " ").trim()];
		// 24 Chinese characters, or twice as many letters, which take half the room; never half a word
		let n = 0;
		for (let room = 24; n < chars.length; n++) {
			room -= chars[n] < "\u0250" ? 0.5 : 1;
			if (room < 0) break;
		}
		let text = chars.slice(0, n).join("");
		if (/[A-Za-z0-9]/.test(chars[n] || "")) text = text.replace(/ [A-Za-z0-9'’-]+$/, "");
		text = text.replace(/[. ]+$/, "");
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${text ? ` ${text}` : ""}`;
	}

	/** Open steps of records, newest first: [{ record, text, time }]. */
	function openSteps(records) {
		return records.filter(r => !r.newer).flatMap(r => (r.steps || []).filter(s => !s.done).map(s => ({ record: r, text: s.text, time: r.time })))
			.sort((a, b) => b.time - a.time || (a.record.id < b.record.id ? 1 : -1));
	}

	/** One row per zm_id: a sync conflict copy must not count twice. The newest file wins; the others are in .copies. */
	function unique(records, newer = (a, b) => b.time - a.time) {
		let byId = new Map();
		for (let r of records) byId.set(r.id, [...(byId.get(r.id) || []), r]);
		return [...byId.values()].map((group) => {
			let [first, ...copies] = group.slice().sort(newer);
			return copies.length ? Object.assign({}, first, { copies }) : first;
		});
	}

	// ── Projects ────────────────────────────────────────────────────────

	/**
	 * ZotMax/projects.json from [{ key, name, parent }], one project per line so that Git can merge it. writing: the
	 * folder of the vault where new drafts go.
	 */
	function projectsText(list, { writing = "" } = {}) {
		let rows = list.filter(p => PROJECT.test(p.key)).sort((a, b) => (a.key < b.key ? -1 : 1))
			.map(p => `\t${JSON.stringify({ key: p.key, name: flat(p.name), parent: p.parent || undefined })}`);
		return `{ "version": ${VERSION}${writing ? `, "writing": ${JSON.stringify(writing)}` : ""}, "projects": [\n${rows.join(",\n")}\n] }\n`;
	}

	/** The folder for new drafts in projects.json, "" when it has none (or one outside the vault). */
	function parseWriting(text) {
		try {
			let { writing } = JSON.parse(text);
			let parts = typeof writing === "string" ? writing.split("/").filter(Boolean) : [];
			return parts.some(p => /^\.|[\\:*?"<>|]/.test(p)) ? "" : parts.join("/");
		}
		catch (e) {
			return "";
		}
	}

	function parseProjects(text) {
		let data;
		try {
			data = JSON.parse(text);
		}
		catch (e) {
			return [];
		}
		return (data && Array.isArray(data.projects) ? data.projects : []).filter(p => p && PROJECT.test(p.key || ""))
			.map(p => ({ key: p.key, name: flat(p.name) || p.key, parent: PROJECT.test(p.parent || "") ? p.parent : "" }));
	}

	/**
	 * ZotMax/references.json, one paper per line: { key, at, uri, citekey, pdf, collections, text, csl }.
	 *   at    when the item was last changed in Zotero; `made` covers what else the texts depend on, so a line can be kept
	 *   uri   the item as Zotero's Word plugin knows it;  pdf  the attachment to open;  collections  the keys of those it is in
	 *   text  its line in the reference list (APA 7), with *italics*;  csl  the item as citation programs read it
	 * style: the id of the citation style for Word.
	 */
	function referencesText({ style = "", made = "", items = [] }) {
		let rows = items.filter(r => PAPER.test(r.key)).sort((a, b) => (a.key < b.key ? -1 : 1))
			.map(r => `\t${JSON.stringify({ key: r.key, at: r.at, uri: r.uri || undefined, citekey: r.citekey || undefined, pdf: r.pdf || undefined, collections: r.collections && r.collections.length ? r.collections : undefined, text: r.text || undefined, csl: r.csl })}`);
		return `{ "version": ${VERSION}, "style": ${JSON.stringify(style)}, "made": ${JSON.stringify(made)}, "items": [\n${rows.join(",\n")}\n] }\n`;
	}

	function parseReferences(text) {
		let data;
		try {
			data = JSON.parse(text);
		}
		catch (e) {}
		let str = v => (typeof v === "string" ? v : "");
		let items = (data && Array.isArray(data.items) ? data.items : []).filter(r => r && PAPER.test(r.key || "") && r.csl && typeof r.csl === "object" && !Array.isArray(r.csl))
			.map(r => ({
				key: r.key, at: str(r.at), uri: /^https?:\/\/zotero\.org\/[\w/.-]+$/.test(str(r.uri)) ? r.uri : "", citekey: str(r.citekey),
				pdf: /^[A-Z0-9]+$/.test(str(r.pdf)) ? r.pdf : "",
				collections: (Array.isArray(r.collections) ? r.collections : []).filter(k => /^[A-Z0-9]+$/.test(str(k))), text: str(r.text), csl: r.csl,
			}));
		return { style: str(data && data.style), made: str(data && data.made), items };
	}

	/** The project and every collection below it, as a Set of keys: a project always includes its sub-collections. */
	function family(key, projects) {
		let keys = new Set([key]);
		for (let grew = true; grew;) {
			grew = false;
			for (let p of projects) {
				if (p.parent && keys.has(p.parent) && !keys.has(p.key)) {
					keys.add(p.key);
					grew = true;
				}
			}
		}
		return keys;
	}

	return {
		VERSION, FOLDER, PROJECTS, REFERENCES, TYPES, ROLES, CSS_CLASS, PROJECT, PAPER, LINK, ID,
		words, fill, flat, lines, own, quoted, short, cite, passage, pageOf,
		split, properties, read, parse, note, revise, tick, reword, fileName, openSteps, unique,
		projectsText, parseProjects, parseWriting, referencesText, parseReferences, family,
	};
});
