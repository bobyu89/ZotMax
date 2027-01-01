/*
 * ZotMax for Obsidian: a draft in Markdown as a Word file, with live Zotero citations.
 *
 * Pure: text in, bytes out. No Obsidian, no network, no dependency (scripts/build.mjs puts it in front of plugin.cjs
 * as `Word`).
 *
 *   Citations  [@key, p. 5; @other] and @key in the text, as Pandoc writes them
 *   APA        the words of a citation, as content/styles/apa-7-zh-tw.csl has them (test/word.test.cjs compares the two)
 *   Markdown   what Obsidian shows, as blocks and runs; comments and properties stay out
 *   Word       the .docx: Word's own heading, list, quote and bibliography styles, so that a school's template applies
 *
 * Every citation is a field of Zotero's Word plugin with its text filled in: readable without the plugin, and taken over by
 * it at the first Refresh.
 */
(function (scope, factory) {
	if (typeof module !== "undefined" && module.exports) module.exports = factory();
	else scope.Word = factory();
})(this, function () {
	"use strict";

	// ── Citations ───────────────────────────────────────────────────────

	const KEY = "(?:\\{([^{}\\s]+)\\}|([\\p{L}\\p{N}_][\\p{L}\\p{N}_:.#$%&+?<>~/\\-]*))";
	/** Not in an e-mail address */
	const ONE = new RegExp(`(?<![\\p{Script=Latin}\\p{N}_.+\\-])(-?)@${KEY}`, "u");
	const LABELS = [
		["page", /^(?:pp?\.|pages?|頁|第)\s*/i],
		["paragraph", /^(?:paras?\.|paragraphs?|段)\s*/i],
		["chapter", /^(?:chaps?\.|ch\.|chapters?|章)\s*/i],
	];
	const NUMBERS = /^([0-9]+[a-z]?|[ivxlcdm]+)(?:\s*[-–—,，、]\s*(?:[0-9]+[a-z]?|[ivxlcdm]+))*(?![\p{L}\p{N}])/iu;

	/**
	 * The key at the start of `raw` that `has` knows. In 「@wang2020指出」 the key ends where it is one we know, but never
	 * before a letter or a digit: chen2024b is another paper than chen2024. An unknown key ends where Chinese begins after
	 * Latin letters, and never with punctuation.
	 */
	function keyIn(raw, has) {
		let chars = [...raw];
		for (let n = chars.length; n > 0; n--) {
			let key = chars.slice(0, n).join("");
			if (has(key) && !/^[:.#$%&+?~/_-]?[\p{Script=Latin}\p{N}]/u.test(chars.slice(n).join(""))) return key;
		}
		let latin = /^[\p{Script=Latin}\p{N}_:.#$%&+?<>~/\-]+(?=\p{Script=Han})/u.exec(raw);
		return (latin ? latin[0] : raw).replace(/[:.#$%&+?<>~/\-]+$/, "");
	}

	/** 「見 」 → 「見」, 「see」 → 「see 」: as it is to stand before the name. */
	const prefixOf = (text) => {
		let words = text.trim();
		return words && words + (/[\p{Script=Han}，、：（「]$/u.test(words) ? "" : " ");
	};

	/** 「, p. 5-7 for a review」 → { label: "page", locator: "5-7", suffix: " for a review" } */
	function locatorOf(rest) {
		let text = rest.replace(/^\s*[,，]?\s*/, "");
		for (let [label, start] of [...LABELS, ["page", /^/]]) {
			let m = start.exec(text);
			if (!m) continue;
			let number = NUMBERS.exec(text.slice(m[0].length));
			// 「, 2019」 after a key is a page; 「 in 2019」 and 「i」 alone are words
			if (!number || (!m[0] && !/^\s*[,，]/.test(rest)) || (!m[0] && !/^\d/.test(number[0]))) continue;
			let after = text.slice(m[0].length + number[0].length).replace(/^\s*[頁段章]/, "");
			return { label, locator: number[0].replace(/\s*[–—]\s*/g, "-").replace(/\s*[，、]\s*/g, ", "), suffix: after.trim() ? after : "" };
		}
		return { label: "", locator: "", suffix: rest.trim() ? rest : "" };
	}

	/**
	 * The citations in a line: [{ at, end, narrative, items: [{ key, label, locator, prefix, suffix, hideAuthor }] }].
	 * `has(key)` says whether a key is known; unknown ones are returned too, to be reported.
	 */
	function citations(text, has = () => false) {
		let found = [];
		let taken = new RegExp(`\\[((?:[^\\[\\]]|\\[[^\\[\\]]*\\])*@(?:[^\\[\\]]|\\[[^\\[\\]]*\\])*)\\](?!\\()`, "gu");
		for (let m; (m = taken.exec(text));) {
			if (text[m.index - 1] === "\\" || text[m.index - 1] === "[") continue;
			let items = [];
			// Written by hand, two keys may have a comma or a space between them
			for (let part of m[1].split(/[;；]|(?<=@[^;；]*?)(?:\s*[,，、]?\s*(?:(?<=[\s,])and\s|&|以及|[與和及])\s*|\s*[,，、]\s*|\s+)(?=-?@)/)) {
				if (!part.trim()) continue;
				let one = ONE.exec(part);
				if (!one) {
					items = [];
					break;
				}
				let raw = one[2] || one[3];
				let key = one[2] || keyIn(raw, has);
				let rest = (one[2] ? "" : raw.slice(key.length)) + part.slice(one.index + one[0].length);
				items.push(Object.assign({ key, prefix: prefixOf(part.slice(0, one.index)), hideAuthor: !!one[1] }, locatorOf(rest)));
			}
			if (items.length) found.push({ at: m.index, end: m.index + m[0].length, narrative: false, items });
		}
		let inside = at => found.some(c => at >= c.at && at < c.end);
		let single = new RegExp(ONE.source, "gu");
		for (let m; (m = single.exec(text));) {
			if (inside(m.index) || text[m.index - 1] === "\\") continue;
			let key = m[2] || keyIn(m[3], has);
			if (!key) continue;
			let end = m.index + m[1].length + 1 + (m[2] ? m[2].length + 2 : key.length);
			let item = Object.assign({ key, prefix: "", hideAuthor: !!m[1] }, locatorOf(""));
			// @key [p. 5]
			let page = /^\s?\[([^\[\]@]+)\](?!\()/.exec(text.slice(end));
			let located = page && locatorOf(`, ${page[1]}`);
			if (located && located.locator && !located.suffix) {
				Object.assign(item, located);
				end += page[0].length;
			}
			found.push({ at: m.index, end, narrative: !m[1], items: [item] });
			single.lastIndex = end;
		}
		return found.sort((a, b) => a.at - b.at);
	}

	// ── APA 7 ───────────────────────────────────────────────────────────

	const HAN = /\p{Script=Han}/u;
	const isZh = csl => (csl.language ? /^zh/i.test(csl.language) : HAN.test(csl.title || ""));
	const list = value => (Array.isArray(value) ? value : []);

	function yearOf(csl) {
		let issued = csl.issued || {};
		let first = list(list(issued["date-parts"])[0])[0];
		let year = first || (/\d{4}/.exec(`${issued.raw || ""} ${issued.literal || ""}`) || [])[0];
		return year ? String(year) : "";
	}

	function namesOf(csl) {
		let people = [csl.author, csl.editor].map(list).find(n => n.length) || [];
		return people.map((n) => {
			if (n.literal) return n.literal;
			if (HAN.test(n.family || "")) return `${n.family}${n.given || ""}`;
			return [n["non-dropping-particle"], n.family || n.given].filter(Boolean).join(" ");
		}).filter(Boolean);
	}

	const initialsOf = given => String(given || "").split(/[\s.]+/).filter(Boolean).map(w => w.split("-").filter(Boolean).map(p => `${[...p][0].toUpperCase()}.`).join("-")).join(" ");
	const firstOf = csl => ([csl.author, csl.editor].map(list).find(n => n.length) || [])[0] || {};

	/**
	 * 「陳美玲等」 / "Chen et al."; `text` for a sentence: "Chen and Smith". `marks` (marksOf) tells the cited works apart:
	 * "A. Chen" and "B. Chen", "Chen, Bo, et al." and "Chen, Da, et al.".
	 */
	function who(csl, text, marks) {
		let zh = isZh(csl);
		let names = namesOf(csl);
		if (!names.length) return String(csl["title-short"] || csl.title || "").trim();
		let { initials, shown = 1 } = (marks && marks.get(csl)) || {};
		if (initials) names = [`${initials} ${names[0]}`, ...names.slice(1)];
		if (names.length === 1) return names[0];
		if (names.length === 2) return names.join(zh ? "、" : text ? " and " : " & ");
		if (shown >= names.length) return zh ? names.join("、") : `${names.slice(0, -1).join(", ")}, ${text ? "and" : "&"} ${names[names.length - 1]}`;
		return zh ? `${names.slice(0, shown).join("、")}等` : `${names.slice(0, shown).join(", ")}${shown > 1 ? "," : ""} et al.`;
	}

	const SMALL = new Set("a about above across after against al along among amongst an and around as aside at atop before behind below beneath beside besides between beyond but by c ca circa de despite down during et except for from given in inside into like near next nor of off on onto or out over per plus pro since so than the through throughout till to toward towards under underneath until unto up upon v v. van versus via von vs vs. with within without yet".split(" "));
	/** A title in title case, as the style has it in a citation; a word with a capital of its own stays as it is. */
	function titleCase(title) {
		let first = true;
		return title.replace(/[^\s\-–—/]+/g, (word, at) => {
			let bare = word.replace(/^[^\p{L}\p{N}]+/u, "");
			let small = !first && SMALL.has(bare.replace(/[^\p{L}.]+$/u, ""));
			// The last word has a capital, a letter of its own (a/b testing) has none
			let letter = !first && bare.replace(/[^\p{L}\p{N}]+$/u, "").length === 1;
			if (small && /^[^\p{L}\p{N}]*$/u.test(title.slice(at + word.length)) && bare.replace(/[^\p{L}]/gu, "").length > 1) small = false;
			first = /[:?!.]["”’)]*$/.test(word) && !SMALL.has(bare);
			return small || letter || bare !== bare.toLowerCase() ? word : word.replace(/\p{L}/u, c => (/^[^\p{L}]*\p{N}/u.test(word) ? c : c.toUpperCase()));
		});
	}

	/** A work without an author goes by its title: in quotation marks when it is part of something, as in the style. */
	function titled(csl, text, name) {
		if (!name || namesOf(csl).length) return name;
		if (isZh(csl)) return /^(?:article-(?:journal|magazine|newspaper)|chapter|entry(?:-dictionary|-encyclopedia)?|paper-conference|post(?:-weblog)?)$/.test(csl.type) ? `「${name}」` : name;
		let part = csl["container-title"] && !["bill", "hearing", "legal_case", "legislation", "post", "regulation", "report", "treaty", "webpage"].includes(csl.type);
		if (!csl.language || /^en/i.test(csl.language)) name = titleCase(name);
		return part ? `“${name}${text ? "" : ","}”` : name;
	}

	/** csl → { initials, shown }, letters by key: what the whole list of cited works needs to be told apart. */
	function marksOf(references) {
		let marks = new Map(references.map(r => [r.csl, { initials: "", shown: 1 }]));
		let group = (rows, id) => rows.reduce((m, r) => m.set(id(r), [...(m.get(id(r)) || []), r]), new Map()).values();
		let latin = references.filter(r => !isZh(r.csl) && firstOf(r.csl).given && !HAN.test(firstOf(r.csl).family || ""));
		for (let rows of group(latin, r => namesOf(r.csl)[0].toLowerCase())) {
			if (new Set(rows.map(r => initialsOf(firstOf(r.csl).given))).size > 1) for (let r of rows) marks.get(r.csl).initials = initialsOf(firstOf(r.csl).given);
		}
		for (let rows of group(references.filter(r => namesOf(r.csl).length > 2), r => `${who(r.csl, false, marks)}|${yearOf(r.csl)}`)) {
			for (let r of rows) {
				let mine = namesOf(r.csl);
				let others = rows.map(o => namesOf(o.csl)).filter(o => o.join("|") !== mine.join("|"));
				let needed = others.map((o) => {
					let n = 0;
					while (n < mine.length && mine[n] === o[n]) n++;
					return n === o.length ? n : n + 1;
				});
				if (others.length) marks.get(r.csl).shown = Math.min(Math.max(...needed), mine.length);
			}
		}
		return marks;
	}

	const collators = {};
	/** Chinese first by strokes, then the others by letter; `short` for the order inside a citation: first author and year. */
	function compare(a, b, short) {
		let [za, zb] = [a, b].map(r => isZh(r.csl));
		if (za !== zb) return za ? -1 : 1;
		let language = za ? "zh-TW" : "en";
		let c = collators[language] = collators[language] || new Intl.Collator(language);
		// The names as one text, so a single author comes before the same one with others; then the year, none first
		let sortable = r => ([r.csl.author, r.csl.editor].map(list).find(n => n.length) || []).map((n, i) => (n.literal || HAN.test(n.family || "") ? namesOf(r.csl)[i] : [n.family, initialsOf(n.given)].filter(Boolean).join(" ")));
		let key = (r) => {
			let names = sortable(r);
			return [(short && names.length > 2 ? names.slice(0, 1) : names).join(" ") || who(r.csl), yearOf(r.csl), r.csl.title || ""];
		};
		let [na, ya, ta] = key(a);
		let [nb, yb, tb] = key(b);
		return c.compare(na, nb) || (Number(ya) || 0) - (Number(yb) || 0) || (short ? 0 : c.compare(ta, tb));
	}

	/** key → "a", "b" … for works of the same authors in the same year, in the order of the reference list. */
	function yearLetters(references, marks = marksOf(references)) {
		let groups = new Map();
		for (let r of references.slice().sort((a, b) => compare(a, b))) {
			let id = `${who(r.csl, false, marks)}|${yearOf(r.csl)}`;
			groups.set(id, [...(groups.get(id) || []), r]);
		}
		let letters = new Map();
		for (let rows of groups.values()) {
			// "n.d.-a" in English, 「無日期-a」
			if (rows.length > 1) rows.forEach((r, i) => letters.set(r.key, (yearOf(r.csl) ? "" : "-") + letter(i)));
		}
		return letters;
	}

	const letter = i => (i >= 26 ? letter(Math.floor(i / 26) - 1) : "") + String.fromCharCode(97 + (i % 26));
	const LOCATOR = {
		zh: { page: ["頁", "頁"], paragraph: ["段", "段"], chapter: ["章", "章"] },
		en: { page: ["p.", "pp."], paragraph: ["para.", "paras."], chapter: ["Chapter", "Chapters"] },
	};

	/** The words of one citation. items: [{ reference, label, locator, prefix, suffix, hideAuthor }] */
	function inText(items, letters = new Map(), marks = new Map()) {
		let sorted = items.length > 1 ? items.map((item, i) => [item, i]).sort(([a, i], [b, j]) => compare(a.reference, b.reference, true) || i - j).map(([item]) => item) : items;
		let out = [];
		let last = "";
		for (let item of sorted) {
			let { csl, key } = item.reference;
			let zh = isZh(csl);
			let comma = zh ? "，" : ", ";
			let year = (yearOf(csl) || (zh ? "無日期" : "n.d.")) + (letters.get(key) || "");
			let name = item.hideAuthor ? "" : who(csl, false, marks);
			let again = !!name && last === name;
			let shown = again ? "" : titled(csl, false, name);
			let text = [shown, year].filter(Boolean).join(/,”$/.test(shown) ? " " : comma);
			if (item.locator) {
				let many = /[-,]/.test(item.locator) ? 1 : 0;
				text += `${comma}${LOCATOR[zh ? "zh" : "en"][item.label || "page"][many]} ${item.locator.replace(/-/g, "–")}`;
			}
			text = (item.prefix || "") + text + (item.suffix || "").replace(/\s+$/, "");
			if (out.length) out.push(again ? ", " : "; ");
			out.push(text);
			last = name;
		}
		return `(${out.join("")})`;
	}

	/** A reference from the few properties of a literature note, for a vault Zotero hasn't written the full data into. */
	function plainReference(csl) {
		let zh = isZh(csl);
		let year = yearOf(csl);
		let title = String(csl.title || "").trim();
		let source = String(csl["container-title"] || "").trim();
		let link = csl.DOI ? `https://doi.org/${csl.DOI}` : csl.URL || "";
		let stop = s => s + (/[.。?？!！]$/.test(s) ? "" : zh ? "。" : ".");
		let italic = s => (/[*_]/.test(s) ? s : `*${s}*`);
		if (zh) return [namesOf(csl).join("、") + `（${year || "無日期"}）。`, title && stop(source ? title : italic(title)), source && `${italic(source)}。`, link].filter(Boolean).join("");
		let names = ([csl.author, csl.editor].map(list).find(n => n.length) || []).map((n) => {
			return n.literal || (HAN.test(n.family || "") ? `${n.family}${n.given || ""}` : [n.family, initialsOf(n.given)].filter(Boolean).join(", "));
		});
		let people = names.length > 20 ? `${names.slice(0, 19).join(", ")}, . . . ${names[names.length - 1]}` : names.length > 1 ? `${names.slice(0, -1).join(", ")}, & ${names[names.length - 1]}` : names[0] || "";
		let when = `(${year || "n.d."}).`;
		let what = title && stop(source ? title : italic(title));
		return [...(people ? [stop(people), when, what] : [what, when]), source && `${italic(source)}.`, link].filter(Boolean).join(" ");
	}

	/** The line of the reference list, in Markdown, with the letter after the year. */
	function referenceLine(reference, letters) {
		let text = reference.text || plainReference(reference.csl);
		let add = letters.get(reference.key);
		return add ? text.replace(/([(（])(\d{4}|n\.d\.|無日期)/, `$1$2${add}`) : text;
	}

	// ── Markdown: runs of a line ────────────────────────────────────────

	const ESCAPED = /\\([\\`*_{}[\]<>()#+\-.!|~=$%@^])/g;
	const unescape = text => text.replace(ESCAPED, "$1");
	const TAGS = { u: "underline", ins: "underline", sup: "sup", sub: "sub", b: "bold", strong: "bold", i: "italic", em: "italic", s: "strike", del: "strike", mark: "mark" };
	const INLINE = [
		// Earlier ones win at the same place
		["code", /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/],
		["math", /\$\$[^$]+\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$(?!\d)/],
		["image", /!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]|!\[([^\]]*)\]\(<?((?:[^()>]|\([^()]*\))+?)>?(?:\s+"[^"]*")?\)/],
		["wiki", /\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/],
		["note", /\[\^([^\]\s]+)\]|\^\[((?:[^\[\]]|\[[^\[\]]*\])+)\]/],
		["cite", null],
		["link", /\[((?:[^\[\]]|\[[^\[\]]*\])+)\]\(<?((?:[^()>\s]|\([^()\s]*\))*)>?(?:\s+"[^"]*")?\)/],
		["url", /<((?:https?|mailto):[^>\s]+)>|(?<![\w/])(https?:\/\/(?:[^\s<>()（）「」，。；、]|\([^\s<>()]*\))+(?:[^\s<>()（）「」，。；、.,;:!?'"]|\([^\s<>()]*\)))/],
		["tag", /<(\/?)(u|ins|sup|sub|b|strong|i|em|s|del|mark|span|font|kbd|small)(?:\s[^<>]*)?>|<br\s*\/?>/i],
		// Stars after a number with a stop behind them, or of another length than those that began, are signs of significance:
		// 「.45**，」, "*p < .05. **p < .01."
		// 「***p* < .05**」: bold that begins with an italic letter
		["bold", /(?<!\*)\*\*(?=\*[^\s*][^*]*\*(?!\*))[\s\S]*?(?:(?<![\s\p{P}*])\*\*(?!\*)|(?<![\s*])\*\*(?![\p{L}\p{N}*]))/u],
		["both", /(?<!\*)(\*\*\*)(?!\*)(?!(?<=[\p{Script=Latin}\p{N}]\*\*\*)\p{P})(?=\S)([\s\S]*?\S)(?<!\*)\*\*\*(?!\*)|(___)(?=\S)([\s\S]*?\S)___/u],
		["bold", /(?<!\*)(\*\*)(?!\*)(?!(?<=[\p{Script=Latin}\p{N}]\*\*)\p{P})(?=\S)([\s\S]*?\S)(?:(?<!\*)\*\*(?!\*)|(?<![\p{P}*])\*\*(?=\*[^\s\p{P}*][^*]*\*(?!\*))|\*\*(?![\p{L}\p{N}*]))|(__)(?=\S)([\s\S]*?\S)__/u],
		["strike", /(~~)(?=\S)([\s\S]*?\S)\1/],
		["mark", /(==)(?=\S)([\s\S]*?\S)\1/],
		["italic", /(?<!\*)(\*)(?!(?<=[\p{Script=Latin}\p{N}]\*)\p{P})(?=[^\s*])((?:[^*]|\*\*[^*]+\*\*)*?[^\s*])\1(?!\*)|(?<![\p{L}\p{N}_])(_)(?=[^\s_])([^_]*?[^\s_])_(?![\p{L}\p{N}_])/u],
	];

	/**
	 * A line as runs: { text, bold, italic, … } | { cite } | { image, width } | { note } | { url, runs } | { break: true }.
	 * `has` as for citations().
	 */
	function inline(text, has, style = {}) {
		let runs = [];
		let plain = (s) => {
			if (s) runs.push(Object.assign({}, style, { text: unescape(s) }));
		};
		// A backslash takes the meaning from the next character: blanked out for the search, kept in the text
		let seen = text.replace(ESCAPED, "\u0001\u0001");
		let cites = citations(seen, has).map(c => ({ kind: "cite", index: c.at, length: c.end - c.at, cite: c }));
		let at = 0;
		while (at < text.length) {
			let best = null;
			INLINE.forEach(([kind, pattern]) => {
				let hit;
				if (kind === "cite") hit = cites.find(c => c.index >= at);
				else {
					let m = pattern.exec(seen.slice(at));
					hit = m && { kind, index: at + m.index, length: m[0].length, m };
				}
				if (hit && (!best || hit.index < best.index)) best = hit;
			});
			// Zotero's key may hold an underscore, a link may hold an address with one: the first to begin wins, so they do
			if (!best) break;
			plain(text.slice(at, best.index));
			let whole = text.slice(best.index, best.index + best.length);
			// The groups from the original, where the escapes still are
			let part = n => (best.m[n] === undefined ? undefined : whole.slice(best.m[0].indexOf(best.m[n]), best.m[0].indexOf(best.m[n]) + best.m[n].length));
			let inner = (s, add) => runs.push(...inline(s, has, Object.assign({}, style, add)));
			at = best.index + best.length;
			switch (best.kind) {
				case "cite": runs.push(Object.assign({}, style, { cite: best.cite, text: whole })); break;
				case "code": runs.push(Object.assign({}, style, { code: true, text: best.m[2].includes("\u0001") ? whole.slice(best.m[1].length, -best.m[1].length) : best.m[2].trim() || best.m[2] })); break;
				case "math": runs.push(Object.assign({}, style, { text: whole })); break;
				case "image": {
					let size = /^(\d+)(?:x\d+)?$/.exec((best.m[1] ? best.m[2] : (best.m[3] || "").split("|").pop()) || "");
					let target = best.m[1] ? part(1) : safeDecode(part(4));
					runs.push({ image: target.split("#")[0].trim(), remote: /^(?:https?|data):/i.test(target), width: size ? Number(size[1]) : 0, alt: best.m[1] ? "" : (best.m[3] || "").split("|")[0] });
					break;
				}
				case "wiki": {
					let label = best.m[2] !== undefined ? part(2) : part(1).replace(/^.*\//, "").replace(/#\^?/g, " > ").replace(/^ > /, "");
					plain(label);
					break;
				}
				case "note": runs.push(best.m[1] ? { note: best.m[1] } : { note: "", runs: inline(part(2), has) }); break;
				case "link": {
					let url = safeDecode(part(2), true);
					// Only an address that works for everybody: zotero: and obsidian: links are for the writer
					if (/^(?:https?|mailto):/i.test(url)) runs.push({ url, runs: inline(part(1), has, style) });
					else inner(part(1), {});
					break;
				}
				case "url": {
					let url = unescape(part(best.m[1] ? 1 : 2));
					runs.push({ url, runs: [Object.assign({}, style, { text: url.replace(/^mailto:/, "") })] });
					break;
				}
				case "tag": {
					let name = (best.m[2] || "").toLowerCase();
					if (!name) runs.push({ break: true });
					else if (!best.m[1] && TAGS[name]) {
						let close = new RegExp(`</${name}\\s*>`, "i").exec(text.slice(at));
						if (close) {
							inner(text.slice(at, at + close.index), { [TAGS[name]]: true });
							at += close.index + close[0].length;
						}
					}
					break;
				}
				case "both": inner(whole.slice(3, -3), { bold: true, italic: true }); break;
				case "italic": inner(best.m[1] ? whole.slice(1, -1) : whole.slice(1, -1), { italic: true }); break;
				default: inner(whole.slice(2, -2), { [best.kind]: true });
			}
		}
		plain(text.slice(at));
		return runs;
	}

	function safeDecode(url, keep) {
		try {
			let plain = decodeURIComponent(url || "");
			return keep ? url : plain;
		}
		catch (e) {
			return url || "";
		}
	}

	// ── Markdown: blocks ────────────────────────────────────────────────

	const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
	const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*)|)$/;
	const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/;
	const RULE = /^ {0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
	const cells = row => row.replace(/\\\|/g, "\u0002").replace(/\[\[[^\]]*\]\]/g, m => m.replace(/\|/g, "\u0002")).replace(/`[^`]*`/g, m => m.replace(/\|/g, "\u0002"))
		.trim().replace(/^\||\|$/g, "").split("|").map(c => c.replace(/\u0002/g, "|").trim());
	const indentOf = s => [...s].reduce((n, c) => n + (c === "\t" ? 4 - (n % 4) : 1), 0);

	/** Without the properties, %% comments %% and <!-- comments -->; code keeps both. */
	function bodyOf(markdown) {
		let text = String(markdown || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/^---\n(?:[\s\S]*?\n)?---[ \t]*(?:\n|$)/, "");
		// Whichever begins first wins: a comment may hold code, and code what looks like a comment
		return text.replace(/(^ {0,3}(`{3,}|~{3,}).*\n[\s\S]*?^ {0,3}\2[`~]*[ \t]*$|`[^`\n]+`)|%%[\s\S]*?(?:%%|$(?![\s\S]))|<!--[\s\S]*?(?:-->|$(?![\s\S]))/gm, (_, code) => code || "");
	}

	/**
	 * Blocks: { type: "heading", level, text } | { type: "para", text } | { type: "item", depth, ordered, start, list, text, more } |
	 * { type: "quote", text, blocks } | { type: "code", lines } | { type: "table", rows, align } | { type: "rule" }.
	 * options.joinLines: a single line end inside a paragraph is a space (Obsidian's "Strict line breaks").
	 */
	function blocks(markdown, options = {}) {
		let notes = new Map();
		let out = parse(bodyOf(markdown).split("\n"), options, notes, { lists: 0 });
		return { blocks: out, notes };
	}

	function parse(lines, options, notes, count) {
		let out = [];
		let open = [];
		let stack = [];
		let close = () => {
			if (!open.length) return;
			let words = open.map(l => l.replace(/\s+\^[A-Za-z0-9-]+$/, "").trim());
			if (options.joinLines) {
				let text = words.reduce((a, b) => a + (/[\p{Script=Han}，。、；：「」（）]$/u.test(a) && /^[\p{Script=Han}，。、；：「」（）]/u.test(b) ? "" : " ") + b);
				out.push({ type: "para", text });
			}
			else for (let text of words) out.push({ type: "para", text });
			open = [];
		};
		for (let i = 0; i < lines.length; i++) {
			let line = lines[i];
			let fence = FENCE.exec(line);
			if (fence) {
				close();
				let body = [];
				let end = new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}\\s*$`);
				for (i++; i < lines.length && !end.test(lines[i]); i++) body.push(lines[i]);
				stack = [];
				// Queries and diagrams of plugins: nothing of them is text
				if (!/^\s*(?:dataview|dataviewjs|tasks|query|base|mermaid)\b/i.test(fence[2])) out.push({ type: "code", lines: body });
				continue;
			}
			// A $$ that closes one begun in the middle of a line begins nothing
			let last = out[out.length - 1];
			let begun = (open.length ? open : stack.length && last && last.type === "item" ? [last.text, ...last.more] : []).join("\n");
			if (begun.split("$$").length % 2 && /^\s*\$\$/.test(line) && line.split("$$").length % 2 === 0) {
				// A formula over several lines: kept as written (inline() knows it by its $$)
				let end = lines.findIndex((l, n) => n > i && l.includes("$$"));
				if (end > 0) {
					close();
					out.push({ type: "para", text: lines.slice(i, end + 1).join("\n").trim() });
					stack = [];
					i = end;
					continue;
				}
			}
			if (!line.trim()) {
				close();
				if (stack.length) stack.loose = true;
				continue;
			}
			let note = /^ {0,3}\[\^([^\]\s]+)\]:\s*(.*)$/.exec(line);
			if (note) {
				close();
				let text = [note[2]];
				while (i + 1 < lines.length && /^(?: {2,}|\t)\S/.test(lines[i + 1])) text.push(lines[++i].trim());
				notes.set(note[1], text.join(" "));
				continue;
			}
			let item = ITEM.exec(line);
			if (item && !RULE.test(line)) {
				let indent = indentOf(item[1]);
				// A number in the middle of a paragraph begins no list, except 1.
				if (!(open.length && !stack.length && /^\d/.test(item[2]) && !/^1[.)]/.test(item[2]))) {
					close();
					while (stack.length && indent < stack[stack.length - 1].indent) stack.pop();
					let ordered = /^\d/.test(item[2]);
					let top = stack[stack.length - 1];
					if (!top || indent > top.indent + 1) stack.push(top = { indent, ordered, list: ++count.lists });
					else if (top.ordered !== ordered) Object.assign(top, { ordered, list: ++count.lists });
					top.content = indent + item[2].length + 1;
					stack.loose = false;
					let task = /^\[(.)\]\s+(.*)$/.exec(item[3] || "");
					out.push({ type: "item", depth: stack.length - 1, ordered, start: ordered ? parseInt(item[2], 10) : 1, list: top.list, task: task ? (task[1] === " " ? "open" : "done") : "", text: (task ? task[2] : item[3] || "").replace(/\s+\^[A-Za-z0-9-]+$/, ""), more: [] });
					continue;
				}
			}
			let indent = indentOf(/^\s*/.exec(line)[0]);
			if (stack.length) {
				// The rest of a list item: indented, or a lazy line right below it
				let special = HEADING.test(line) || RULE.test(line) || /^ {0,3}>/.test(line) || /^\s*\|/.test(line);
				if (indent >= 2 || (!stack.loose && !special)) {
					while (stack.length > 1 && indent < stack[stack.length - 1].content && stack.loose) stack.pop();
					let last = out[out.length - 1];
					let text = line.trim();
					if (last && last.type === "item" && !special) last.more.push(text.replace(/\s+\^[A-Za-z0-9-]+$/, ""));
					else if (last && last.type === "item") {
						line = text;
						stack = [];
					}
					else out.push({ type: "para", text });
					if (stack.length) continue;
				}
				else stack = [];
			}
			let heading = HEADING.exec(line);
			if (heading) {
				close();
				out.push({ type: "heading", level: heading[1].length, text: (heading[2] || "").replace(/\s+\^[A-Za-z0-9-]+$/, "") });
				continue;
			}
			let under = open.length && /^ {0,3}(=+|-+)\s*$/.exec(line);
			if (under) {
				let text = open.pop();
				close();
				out.push({ type: "heading", level: under[1][0] === "=" ? 1 : 2, text: text.trim() });
				continue;
			}
			if (RULE.test(line)) {
				close();
				out.push({ type: "rule" });
				continue;
			}
			if (/^ {0,3}>/.test(line)) {
				close();
				let inner = [];
				for (; i < lines.length && /^ {0,3}>/.test(lines[i]); i++) inner.push(lines[i].replace(/^ {0,3}> ?/, ""));
				i--;
				let callout = /^\[!([^\]]+)\][+-]?\s*(.*)$/.exec(inner[0]);
				if (callout) inner[0] = callout[2] ? `**${callout[2].replace(/\*/g, "")}**` : "";
				out.push({ type: "quote", blocks: parse(inner, options, notes, count) });
				continue;
			}
			if (line.includes("|") && i + 1 < lines.length && /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1]) && cells(lines[i + 1]).length === cells(line).length) {
				close();
				let align = cells(lines[i + 1]).map(c => (/^:.*:$/.test(c) ? "center" : /:$/.test(c) ? "right" : "left"));
				let rows = [cells(line)];
				for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes("|"); i++) rows.push(cells(lines[i]));
				i--;
				out.push({ type: "table", rows: rows.map(r => align.map((_, n) => r[n] || "")), align });
				continue;
			}
			open.push(line);
		}
		close();
		return out;
	}

	/** Every text of the blocks with a function; for what is needed before the file is written. */
	function texts(list) {
		return list.flatMap(b => (b.type === "table" ? b.rows.flat() : b.type === "quote" ? texts(b.blocks) : b.type === "item" ? [b.text, ...b.more] : b.type === "code" || b.text === undefined ? [] : [b.text]));
	}

	/** The pictures a draft shows: the names as written, for the caller to read from the vault. */
	function images(markdown) {
		let { blocks: all, notes } = blocks(markdown);
		let names = [...texts(all), ...notes.values()].flatMap(text => inline(text).flatMap(r => (r.runs ? [r, ...r.runs] : [r])).filter(r => r.image && !r.remote).map(r => r.image));
		return [...new Set(names)];
	}

	/** { type, width, height } of a picture Word can show (PNG, JPEG, GIF), or null. */
	function pictureOf(data) {
		let v = new DataView(data.buffer, data.byteOffset, data.byteLength);
		if (data.length > 24 && v.getUint32(0) === 0x89504e47) return { type: "png", width: v.getUint32(16), height: v.getUint32(20) };
		if (data.length > 10 && v.getUint32(0) === 0x47494638) return { type: "gif", width: v.getUint16(6, true), height: v.getUint16(8, true) };
		if (data.length > 4 && v.getUint16(0) === 0xffd8) {
			for (let at = 2; at + 9 < data.length;) {
				if (data[at] !== 0xff) return null;
				let kind = data[at + 1];
				if (kind === 0xff) at++;
				else if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return { type: "jpeg", width: v.getUint16(at + 7), height: v.getUint16(at + 5) };
				else if (kind === 0x01 || (kind >= 0xd0 && kind <= 0xd8)) at += 2;
				else at += 2 + v.getUint16(at + 2);
			}
		}
		return null;
	}

	// ── Zip ─────────────────────────────────────────────────────────────

	const CRC = new Uint32Array(256).map((_, n) => {
		for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
		return n >>> 0;
	});
	function crc32(data) {
		let c = 0xffffffff;
		for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 0xff] ^ (c >>> 8);
		return (c ^ 0xffffffff) >>> 0;
	}

	/** Uncompressed: every program reads it, and the pictures are compressed already. */
	function zip(files) {
		let coder = new TextEncoder();
		let parts = [];
		let central = [];
		let at = 0;
		let record = (signature, fields) => {
			let bytes = new Uint8Array(4 + fields.reduce((n, [size]) => n + size, 0));
			let v = new DataView(bytes.buffer);
			v.setUint32(0, signature, true);
			let p = 4;
			for (let [size, value] of fields) {
				if (size === 2) v.setUint16(p, value, true);
				else v.setUint32(p, value, true);
				p += size;
			}
			return bytes;
		};
		for (let [name, content] of files) {
			let data = typeof content === "string" ? coder.encode(content) : content;
			let path = coder.encode(name);
			// 1980-01-01, UTF-8 names
			let common = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x21], [4, crc32(data)], [4, data.length], [4, data.length], [2, path.length], [2, 0]];
			parts.push(record(0x04034b50, common), path, data);
			central.push(record(0x02014b50, [[2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), path);
			at += 30 + path.length + data.length;
		}
		let size = central.reduce((n, p) => n + p.length, 0);
		let end = record(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]]);
		let out = new Uint8Array(at + size + end.length);
		let p = 0;
		for (let part of [...parts, ...central, end]) {
			out.set(part, p);
			p += part.length;
		}
		return out;
	}

	// ── Word ────────────────────────────────────────────────────────────

	const xml = value => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
		.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
	const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
	const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
	const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
	/** Text width of A4 with margins of 2.54 cm, in EMU and in twips */
	const WIDE = 5731510;
	const WIDE_TWIPS = 9026;
	/** How wide a pixel of Obsidian is: 1/96 inch */
	const PIXEL = 9525;
	/** A heading that stands for the list of references */
	const REFERENCES = /^(?:[\d.、一二三四五六七八九十()（）\s]*)(?:參考文獻|參考資料|引用文獻|references?|reference list|bibliography)$/i;

	function properties(run) {
		let p = "";
		if (run.linked) p += '<w:rStyle w:val="Hyperlink"/>';
		else if (run.code) p += '<w:rStyle w:val="VerbatimChar"/>';
		if (run.bold) p += "<w:b/><w:bCs/>";
		if (run.italic) p += "<w:i/><w:iCs/>";
		if (run.strike) p += "<w:strike/>";
		if (run.mark) p += '<w:highlight w:val="yellow"/>';
		if (run.underline) p += '<w:u w:val="single"/>';
		if (run.sup || run.sub) p += `<w:vertAlign w:val="${run.sup ? "superscript" : "subscript"}"/>`;
		return p && `<w:rPr>${p}</w:rPr>`;
	}

	const words = (text, run = {}) => {
		if (!text) return "";
		// Word's text has no line ends or tabs of its own
		return `<w:r>${properties(run)}${String(text).split(/(\t|\n)/).map(s => (s === "\t" ? "<w:tab/>" : s === "\n" ? "<w:br/>" : s && `<w:t xml:space="preserve">${xml(s)}</w:t>`)).join("")}</w:r>`;
	};
	const mark = type => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
	const code = text => `<w:r><w:instrText xml:space="preserve"> ${xml(text)} </w:instrText></w:r>`;
	const field = (instruction, result) => mark("begin") + code(instruction) + mark("separate") + result + mark("end");
	const paragraph = (content, style, extra = "") => `<w:p>${style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}</w:pPr>` : ""}${content}</w:p>`;

	/**
	 * @param {object} o
	 *   markdown    the draft
	 *   find(key)   { key, uri, csl, text } of a citekey, or null
	 *   pictures    Map: name as in images() → Uint8Array
	 *   lang        "zh-TW" | "en-US": the heading of the reference list, the language of the document
	 *   style       id of the citation style for Zotero's Word plugin
	 *   joinLines   see blocks()
	 *   random      for the ids in the fields (tests)
	 * @returns {{ data: Uint8Array, citations: number, references: object[], missing: string[], skipped: string[] }}
	 */
	function build(o) {
		let zh = /^zh/.test(o.lang || "");
		let random = o.random || Math.random;
		let id = () => Array.from({ length: 10 }, () => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[Math.floor(random() * 62)]).join("");
		let known = new Map();
		let find = (key) => {
			if (!known.has(key)) known.set(key, o.find(key) || null);
			return known.get(key);
		};
		let has = key => !!find(key);
		let { blocks: all, notes } = blocks(o.markdown, { joinLines: o.joinLines });

		// Everything cited, before the first citation is written: the letters after the years depend on all of them
		let cited = new Map();
		let missing = new Set();
		let usedNotes = new Set();
		// 「@」 and a word in a sentence may be anything; in brackets, or with a year, it was meant as a citation
		let meant = c => !c.narrative || /\d/.test(c.items[0].key);
		let collect = (runs) => {
			for (let r of runs) {
				if (r.cite) {
					// Brackets with one unknown key stay as written, but the papers that are known belong in the list all the same
					for (let i of r.cite.items) {
						if (has(i.key)) cited.set(find(i.key).key, find(i.key));
						else if (meant(r.cite)) missing.add(i.key);
					}
				}
				if (r.runs) collect(r.runs);
				if (r.note && notes.has(r.note) && !usedNotes.has(r.note)) {
					usedNotes.add(r.note);
					collect(inline(notes.get(r.note), has));
				}
			}
		};
		for (let text of texts(all)) collect(inline(text, has));
		let references = [...cited.values()].sort((a, b) => compare(a, b));
		let marks = marksOf(references);
		let letters = yearLetters(references, marks);

		let links = [];
		let relation = (type, target, external) => {
			let there = links.find(l => l.type === type && l.target === target);
			if (!there) links.push(there = { id: `rId${links.length + 10}`, type, target, external });
			return there.id;
		};
		let media = new Map();
		let skipped = new Set();
		let pictures = 0;
		let count = 0;
		let footnotes = [];

		let citation = (run) => {
			let { items, narrative } = run.cite;
			if (items.some(i => !has(i.key))) return words(run.text, Object.assign({}, run, meant(run.cite) ? { mark: true } : {}));
			count++;
			let rows = items.map(i => Object.assign({}, i, { reference: find(i.key), hideAuthor: i.hideAuthor || narrative }));
			let text = inText(rows, letters, marks);
			let data = {
				citationID: id(),
				properties: { formattedCitation: text, plainCitation: text, noteIndex: 0 },
				citationItems: rows.map((row) => {
					let { key, uri, csl } = row.reference;
					let item = { id: key.replace(/\//g, "_"), uris: uri ? [uri] : [], itemData: Object.assign({}, csl, { id: key.replace(/\//g, "_") }) };
					if (row.locator) Object.assign(item, { locator: row.locator, label: row.label });
					if (row.prefix) item.prefix = row.prefix;
					if (row.suffix) item.suffix = row.suffix;
					if (row.hideAuthor) item["suppress-author"] = true;
					return item;
				}),
				schema: "https://github.com/citation-style-language/schema/raw/master/csl-citation.json",
			};
			let out = field(`ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify(data)}`, words(text, run));
			if (!narrative) return out;
			let { csl } = rows[0].reference;
			return words(titled(csl, true, who(csl, true, marks)) + (isZh(csl) ? "" : " "), run) + out;
		};

		let picture = (run) => {
			let data = !run.remote && o.pictures && o.pictures.get(run.image);
			let size = data && pictureOf(data);
			if (!size || !size.width || !size.height) {
				skipped.add(run.image);
				return words(`[${run.alt || run.image}]`, { mark: true });
			}
			let name = media.get(run.image);
			if (!name) media.set(run.image, name = `image${media.size + 1}.${size.type}`);
			let rel = relation("image", `media/${name}`);
			let width = Math.min((run.width || size.width) * PIXEL, WIDE);
			let height = Math.round(width * size.height / size.width);
			// Not taller than a page
			if (height > WIDE * 1.4) [width, height] = [Math.round(width * WIDE * 1.4 / height), Math.round(WIDE * 1.4)];
			let n = ++pictures;
			return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${Math.round(width)}" cy="${height}"/><wp:docPr id="${n}" name="${xml(name)}" descr="${xml(run.alt || "")}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="${xml(name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(width)}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
		};

		let write = (runs, inNote) => runs.map((run) => {
			if (run.cite) return citation(run);
			if (run.break) return "<w:r><w:br/></w:r>";
			if (run.image) return inNote ? "" : picture(run);
			if (run.note !== undefined) {
				let text = run.runs || (notes.has(run.note) ? inline(notes.get(run.note), has) : null);
				if (!text || inNote) return words(run.note ? `[^${run.note}]` : "");
				let n = footnotes.length + 1;
				footnotes.push("");
				footnotes[n - 1] = `<w:footnote w:id="${n}">${paragraph(`<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>${words(" ")}${write(text, true)}`, "FootnoteText")}</w:footnote>`;
				return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${n}"/></w:r>`;
			}
			if (run.url) {
				let inner = write(run.runs.map(r => Object.assign({}, r, { linked: true })), inNote);
				// The notes are a part of their own, with links of their own: there the address is text
				return inNote ? inner : `<w:hyperlink r:id="${relation("hyperlink", run.url, true)}">${inner}</w:hyperlink>`;
			}
			return words(run.text, run);
		}).join("");
		let line = text => write(inline(text, has));

		let lists = new Map();
		let draw = (b, style) => {
			switch (b.type) {
				case "heading": return paragraph(line(b.text), `Heading${b.level}`);
				case "para": return paragraph(line(b.text), style);
				case "rule": return paragraph("", style, '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>');
				case "code": return b.lines.length ? paragraph(words(b.lines.join("\n")), "SourceCode") : "";
				case "quote": return b.blocks.map(inner => draw(inner, "Quote")).join("");
				case "item": {
					let key = b.ordered ? `${b.list}` : "bullet";
					if (!lists.has(key)) lists.set(key, { num: lists.size + 1, ordered: b.ordered, depth: Math.min(b.depth, 8), start: b.start });
					let box = b.task ? words(b.task === "done" ? "☑ " : "☐ ") : "";
					let depth = Math.min(b.depth, 8);
					return paragraph(box + line(b.text), b.ordered ? "ListNumber" : "ListBullet", `<w:numPr><w:ilvl w:val="${depth}"/><w:numId w:val="${lists.get(key).num}"/></w:numPr>`)
						+ b.more.map(text => paragraph(line(text), "ListContinue", `<w:ind w:left="${480 * (depth + 1)}"/>`)).join("");
				}
				case "table": {
					let width = Math.floor(WIDE_TWIPS / b.align.length);
					let row = (cellsOf, head) => `<w:tr>${head ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cellsOf.map((text, n) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${head ? '<w:tcBorders><w:bottom w:val="single" w:sz="6" w:space="0" w:color="auto"/></w:tcBorders>' : ""}</w:tcPr>${paragraph(write(inline(text, has, head ? { bold: true } : {})), "TableText", b.align[n] === "left" ? "" : `<w:jc w:val="${b.align[n]}"/>`)}</w:tc>`).join("")}</w:tr>`;
					// APA: lines above and below, and under the head; none between the columns. Word needs a paragraph after a table
					return `<w:tbl><w:tblPr><w:tblStyle w:val="TableNormal"/><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="single" w:sz="8" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="8" w:space="0" w:color="auto"/></w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${b.align.map(() => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>${b.rows.map((r, i) => row(r, i === 0)).join("")}</w:tbl>${paragraph("")}`;
				}
				default: return "";
			}
		};

		// The reference list goes under the draft's own heading for it when nothing is written there yet, else to the end
		let place = all.findIndex((b, i) => b.type === "heading" && REFERENCES.test(b.text.trim()) && (!all[i + 1] || all[i + 1].type === "heading"));
		let bibliography = "";
		if (references.length) {
			let rows = references.map(r => write(inline(referenceLine(r, letters)).map(run => (run.url ? run.runs : [run])).flat()));
			bibliography = rows.map((row, i) => paragraph((i ? "" : mark("begin") + code('ADDIN ZOTERO_BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY') + mark("separate")) + row + (i < rows.length - 1 ? "" : mark("end")), "Bibliography")).join("");
		}
		let body = "";
		all.forEach((b, i) => {
			body += draw(b);
			if (i === place) body += bibliography;
		});
		if (place < 0 && bibliography) body += paragraph(words(zh ? "參考文獻" : "References"), "Heading1") + bibliography;

		let files = [
			["[Content_Types].xml", `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/>${[["document", "document.main"], ["styles"], ["settings"], ["numbering"], ["footnotes"], ["footer1", "footer"]].map(([name, type]) => `<Override PartName="/word/${name}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type || name}+xml"/>`).join("")}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>`],
			["_rels/.rels", `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${REL}/custom-properties" Target="docProps/custom.xml"/></Relationships>`],
			["docProps/core.xml", `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(o.title || "")}</dc:title><dc:language>${zh ? "zh-TW" : "en-US"}</dc:language></cp:coreProperties>`],
			["docProps/custom.xml", customProperties(o.style || "http://www.zotero.org/styles/apa", references.length, id())],
			["word/document.xml", `${HEAD}<w:document ${NS}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="rId5"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`],
			["word/_rels/document.xml.rels", `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${["styles", "settings", "numbering", "footnotes"].map((name, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${name}" Target="${name}.xml"/>`).join("")}<Relationship Id="rId5" Type="${REL}/footer" Target="footer1.xml"/>${links.map(l => `<Relationship Id="${l.id}" Type="${REL}/${l.type}" Target="${xml(l.target)}"${l.external ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`],
			["word/styles.xml", stylesXml(zh)],
			["word/settings.xml", `${HEAD}<w:settings ${NS}><w:zoom w:percent="100"/><w:defaultTabStop w:val="480"/><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat><w:themeFontLang w:val="en-US" w:eastAsia="zh-TW"/></w:settings>`],
			["word/numbering.xml", numberingXml([...lists.values()])],
			["word/footnotes.xml", `${HEAD}<w:footnotes ${NS}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${footnotes.join("")}</w:footnotes>`],
			["word/footer1.xml", `${HEAD}<w:ftr ${NS}>${paragraph(field("PAGE", words("1")), "Footer", '<w:jc w:val="center"/>')}</w:ftr>`],
			...[...media].map(([name, file]) => [`word/media/${file}`, o.pictures.get(name)]),
		];
		return { data: zip(files), citations: count, references, missing: [...missing], skipped: [...skipped] };
	}

	/** Zotero's settings for the document, in pieces of 255 characters as its Word plugin stores them. */
	function customProperties(style, bibliography, session) {
		let data = `<data data-version="3" zotero-version="7.0"><session id="${session}"/><style id="${xml(style)}" locale="en-US" hasBibliography="${bibliography ? 1 : 0}" bibliographyStyleHasBeenSet="0"/><prefs><pref name="fieldType" value="Field"/></prefs></data>`;
		let pieces = data.match(/[\s\S]{1,255}/g);
		return `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">${pieces.map((piece, i) => `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="ZOTERO_PREF_${i + 1}"><vt:lpwstr>${xml(piece)}</vt:lpwstr></property>`).join("")}</Properties>`;
	}

	function numberingXml(lists) {
		let level = (i, ordered) => {
			let kinds = [["decimal", `%${i + 1}.`], ["lowerLetter", `%${i + 1}.`], ["lowerRoman", `%${i + 1}.`]];
			let [format, text] = ordered ? kinds[i % 3] : ["bullet", ["•", "◦", "▪"][i % 3]];
			return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${480 * (i + 1)}" w:hanging="480"/></w:pPr></w:lvl>`;
		};
		let kind = ordered => Array.from({ length: 9 }, (_, i) => level(i, ordered)).join("");
		return `${HEAD}<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${kind(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${kind(true)}</w:abstractNum>${lists.map(l => `<w:num w:numId="${l.num}"><w:abstractNumId w:val="${l.ordered ? 1 : 0}"/>${l.ordered ? `<w:lvlOverride w:ilvl="${l.depth}"><w:startOverride w:val="${l.start}"/></w:lvlOverride>` : ""}</w:num>`).join("")}</w:numbering>`;
	}

	function stylesXml(zh) {
		let fonts = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="標楷體"/>';
		let style = (id, name, { based = "Normal", next = "", p = "", r = "", type = "paragraph", ui = true } = {}) => `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${name}"/>${based ? `<w:basedOn w:val="${based}"/>` : ""}${next ? `<w:next w:val="${next}"/>` : ""}${ui ? "<w:qFormat/>" : ""}${p ? `<w:pPr>${p}</w:pPr>` : ""}${r ? `<w:rPr>${r}</w:rPr>` : ""}</w:style>`;
		let sizes = [32, 28, 26, 24, 24, 24];
		return `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr>${fonts}<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:eastAsia="zh-TW" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>`
			+ `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:style>`
			+ '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style>'
			+ '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
			+ sizes.map((size, i) => style(`Heading${i + 1}`, `heading ${i + 1}`, { next: "Normal", p: `<w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="120"/>${zh && i === 0 ? '<w:jc w:val="center"/>' : ""}<w:outlineLvl w:val="${i}"/>`, r: `<w:b/><w:bCs/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` })).join("")
			+ style("Quote", "Quote", { p: '<w:ind w:left="720"/>' })
			+ style("ListBullet", "List Bullet") + style("ListNumber", "List Number") + style("ListContinue", "List Continue", { ui: false })
			+ style("Bibliography", "Bibliography", { p: '<w:ind w:left="720" w:hanging="720"/>', ui: false })
			+ style("TableText", "Table Text", { p: '<w:spacing w:line="240" w:lineRule="auto"/>' })
			+ style("SourceCode", "Source Code", { p: '<w:spacing w:line="240" w:lineRule="auto"/>', r: '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/>' })
			+ style("FootnoteText", "footnote text", { p: '<w:spacing w:line="240" w:lineRule="auto"/>', r: '<w:sz w:val="20"/><w:szCs w:val="20"/>', ui: false })
			+ style("Footer", "footer", { p: '<w:spacing w:line="240" w:lineRule="auto"/>', r: '<w:sz w:val="20"/><w:szCs w:val="20"/>', ui: false })
			+ style("FootnoteReference", "footnote reference", { type: "character", based: "DefaultParagraphFont", r: '<w:vertAlign w:val="superscript"/>', ui: false })
			+ style("Hyperlink", "Hyperlink", { type: "character", based: "DefaultParagraphFont", r: '<w:color w:val="0563C1"/><w:u w:val="single"/>', ui: false })
			+ style("VerbatimChar", "Verbatim Char", { type: "character", based: "DefaultParagraphFont", r: '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>', ui: false })
			+ "</w:styles>";
	}

	return { REFERENCES, citations, inText, who, isZh, compare, yearLetters, marksOf, plainReference, inline, blocks, images, pictureOf, build };
});
