/*
 * ZotMax — 草稿綜整健檢 (draft synthesis check): the shape of a literature review draft, one question per finding.
 *
 * Command 「檢查我的草稿（草稿綜整健檢）…」: a draft in 40 寫作 (flat: 寫作, and Drafts) or text pasted from Word. ZotMax
 * looks only at the shape of the writing, never at whether the content is right, and asks one question per finding:
 *   連續單篇引用      ≥ runLength (pref, 3) consecutive paragraphs that each cite exactly one paper
 *   段落以作者開頭    inside such a run, ≥ 2 paragraphs that open with a narrative citation (on its own this is normal
 *                    APA 7 and never flagged)
 *   多篇引用但沒有比較 a paragraph citing ≥ 3 papers with no comparison word (然而、相較之下、一致、whereas…)
 *   用語可能比證據強  證實、強證據、Level 1… while the cited papers' best CEBM level is 3 or worse (or missing), or none of
 *                    them has a verified appraisal
 *   不在納入清單      a cited paper outside the chosen review's full-text included list (only when a review is chosen)
 * Each finding gives the paragraph number, its first 30 characters and the question; nothing is rewritten, suggested
 * or scored. No AI, no network.
 *
 * Citations are read from the raw paragraph before anything is cleaned (progress-report's userText() strips them):
 *   Pandoc     [@wang2020]  [見 @wang2020, p. 3; @chen2019]  @wang2020 (narrative; name@mail.com is not one)
 *   APA        (Wang et al., 2020)  (Wang & Li, 2020; Chen, 2019a)  （王小明，2021；陳美玲、林大明，2019）
 *              （王小明，2021、陳美玲，2019）  (Chen, 2020a, 2020b)  （王小明，2021，引自陳美玲，2019）  （陳美玲，民109）
 *              Wang et al. (2020)  Wang 等人（2020）  此外Wang等人（2020）  王小明（2021）  王小明等人（2021，頁 3）
 * Pandoc keys are matched by the literature notes' `citekey`, APA citations by first author + year (dashboard.js
 * noteRecord); 2020a and 2020b are two papers. A Han name has no left boundary (研究指出王小明（2021）), so the longest
 * suffix found in the library wins; else a common surname or an organisation decides, and 「發生率（2020）」 is no citation.
 *
 * The draft file is never written. The result is a separate note, `<draftChecks>/<draft> 健檢.md` (40 寫作/草稿健檢;
 * pasted text: 貼上的文字 <date> 健檢.md), with frontmatter `type: draft-check` and a managed region; 「忽略這一項」 is a
 * checklist line there, and ignored ids are carried in a hidden data block (%% zotmax-draftcheck {…} %%), so a rerun
 * keeps them in 「已忽略」. Editing a paragraph changes its finding's id, so the finding comes back. Without a vault
 * (pasted text only) the note is copied as Markdown and the evidence checks are skipped.
 *
 *   extensions.zotero-bridge.feature.draftCheck       the switch (features.js)
 *   extensions.zotero-bridge.draftCheck.runLength     consecutive single-citation paragraphs to flag ("3", 2–10)
 *
 * The functions down to "Zotero" are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), require("./dashboard.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).draftCheck = factory(root.ZB.core, root.ZB.dashboard, root);
	}
})(this, function (core, dashboard, scope) {
	const PREF = "extensions.zotero-bridge.";
	const FEATURE = "draftCheck";
	const TITLE = "ZotMax：草稿綜整健檢";
	const DEFAULTS = { runLength: 3, minCited: 3 };
	const RUN_MIN = 2;
	const RUN_MAX = 10;
	const HEAD_CHARS = 30;
	// A narrative citation that starts within this many characters opens the paragraph
	const OPEN_CHARS = 12;
	const MAX_UNMATCHED = 20;
	const MAX_IGNORED = 500;
	const HEAD_BYTES = 16384;
	const MAX_DEPTH = 6;
	const NOTE_SUFFIX = " 健檢";
	const PASTED_NAME = "貼上的文字";
	const USER_SECTION = "## ✍️ 我的筆記\n\n";
	const MARK_START = "%% zotero-bridge:start — 此區塊由 ZotMax 自動產生；重新檢查時會覆寫（「忽略這一項」的勾選會保留）%%";
	const MARK_START_RE = /^%% zotero-bridge:start.*%%[ \t]*$/m;
	const MARK_END_RE = /^%% zotero-bridge:end %%[ \t]*$/m;
	const DATA_PREFIX = "%% zotmax-draftcheck ";
	const DATA_RE = /^%% zotmax-draftcheck (\{.*\}) %%[ \t]*$/m;
	const IGNORE_LABEL = "忽略這一項";
	const IGNORE_RE = /^(?:[ \t]*>)*[ \t]*[-*+][ \t]+\[([ xX])\][ \t]+忽略這一項[ \t]*%%dc:([^%\s]+)%%/gm;
	// Folders inside 40 寫作 that hold ZotMax's own notes, and the notes' types
	const SKIP_FOLDERS = ["進度報告", "草稿健檢"];
	const SKIP_TYPES = ["advisor-progress-report", "advisor-decisions", "defense-prep", "draft-check"];
	// core.js LAYOUTS kinds this file needs, for a core.js that does not list them yet
	const FOLDERS = {
		organized: { writing: ["40 寫作"], draftChecks: ["40 寫作", "草稿健檢"] },
		flat: { writing: ["寫作"], draftChecks: ["寫作", "草稿健檢"] },
	};

	const KIND_LABELS = {
		single: "連續單篇引用",
		authorLed: "段落以作者開頭",
		noContrast: "多篇引用但沒有比較",
		overclaim: "用語可能比證據強",
		offList: "不在納入清單",
	};
	const KIND_ORDER = Object.keys(KIND_LABELS);

	const COMPARE_WORDS = [
		"然而", "但是", "但", "不過", "相較之下", "相較於", "相比", "相反", "反之", "一致", "不一致", "相似", "類似", "相同", "不同",
		"差異", "同樣",
		"however", "whereas", "in contrast", "consistent", "inconsistent", "similarly", "unlike", "conversely", "compared with", "while",
	];
	// "Level 1" / "Level I" (not "Level II", "Level 10") is a pattern; the rest are plain words
	const LEVEL_ONE_RE = /\blevel\s*(?:1|I)(?![\dIV])/i;
	const STRONG_WORDS = ["證實", "證明", "強證據", "強而有力的證據", "顯著有效", "確定有效", "第一級證據", "Level 1", "prove", "proves", "proved", "proven", "strong evidence"];

	const NO_LIBRARY = "沒有筆記資料夾，無法對照文獻的證據等級和納入清單。";
	const INFO_LINE = "ZotMax 只看寫法的形狀，不判斷內容對錯，也不改你的草稿。每一項只問一個問題；覺得不適用，就勾「忽略這一項」，下次檢查時會收進「已忽略」。";
	const LEAD = "ZotMax 只看寫法的形狀：連續幾段各只引用一篇、多篇引用卻沒有比較、用語比證據強、引用不在納入清單。每一項只問一個問題，不改你的草稿，也不判斷內容對錯。不呼叫 AI，也不連網。";

	// ---------- small helpers (pure) ----------

	function text(v) {
		return String(v === undefined || v === null ? "" : v);
	}

	function pad(n) {
		return String(n).padStart(2, "0");
	}

	/** FNV-1a (32-bit) of a string, 8 hex digits: finding ids. */
	function hash(s) {
		s = text(s);
		let h = 0x811c9dc5;
		for (let i = 0; i < s.length; i++) {
			h ^= s.charCodeAt(i);
			h = Math.imul(h, 16777619);
		}
		return (h >>> 0).toString(16).padStart(8, "0");
	}

	function codePoints(s) {
		return Array.from(text(s));
	}

	/** 「…」 cut to n code points, with 「…」 when longer. */
	function cut(s, n) {
		let chars = codePoints(s);
		return chars.length > n ? chars.slice(0, n).join("") + "…" : chars.join("");
	}

	function escapeRe(s) {
		return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	}

	/** The run length setting: an integer 2–10, else 3. */
	function clampRun(v) {
		let n = Number.parseInt(text(v).trim(), 10);
		if (!Number.isFinite(n)) return DEFAULTS.runLength;
		return Math.min(RUN_MAX, Math.max(RUN_MIN, n));
	}

	/** 4–6, 7, or 4、6 (paragraph numbers, sorted). */
	function rangeText(nums) {
		let list = [...new Set(nums)].sort((a, b) => a - b);
		if (list.length === 1) return String(list[0]);
		let contiguous = list.every((n, i) => !i || n === list[i - 1] + 1);
		return contiguous ? `${list[0]}–${list[list.length - 1]}` : list.join("、");
	}

	// ---------- paragraphs (pure) ----------

	const HAN_RE = /\p{Script=Han}/u;
	const LIST_MARKER_RE = /^(?:[-*+•‧·▪●]|\d{1,3}[.)、])[ \t]+(?:\[[ xX]\][ \t]+)?/u;
	const WIDE_RE = /[\p{Script=Han}，。、；：！？（）「」『』《》〈〉【】…—]/u;

	/** Lines of one paragraph, joined: no space between Han / full-width text, one space otherwise. */
	function joinLines(lines) {
		let out = "";
		for (let line of lines) {
			line = line.trim();
			if (!line) continue;
			if (out && !(WIDE_RE.test(out.slice(-1)) || WIDE_RE.test(line[0]))) out += " ";
			out += line;
		}
		return out.replace(/[ \t]+/g, " ").trim();
	}

	function stripMarker(line) {
		return line.replace(LIST_MARKER_RE, "");
	}

	/**
	 * The user's own paragraphs, numbered from 1: [{ n, text }]. Vault drafts drop the frontmatter, ZotMax's
	 * %% zotero-bridge:start … end %% regions, %%…%% and HTML comments, fenced code, tables, ![[embeds]] and callout
	 * titles; headings and rules break paragraphs and are not numbered; each list item is a paragraph. Citations stay.
	 * opts.pasted: text from Word — each non-empty line is a paragraph (lines under 2 characters are skipped).
	 */
	function draftParagraphs(source, opts = {}) {
		let raw = text(source).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
		let out = [];
		// Headings start a new section: a run of single-citation paragraphs does not cross one
		let section = 0;
		let push = (t) => {
			// Without an Obsidian block id (^abc123)
			t = t.replace(/[ \t\u00a0]+/g, " ").replace(/\s\^[\w-]+$/, "").trim();
			if (t) out.push({ n: out.length + 1, text: t, section });
		};
		if (opts.pasted) {
			for (let line of raw.split("\n")) {
				let t = stripMarker(line.trim()).trim();
				if (codePoints(t).length >= 2) push(t);
			}
			return out;
		}
		let { body } = core.splitFrontmatter(raw);
		// A removed block that spans lines also ends the paragraph around it
		let drop = m => (m.includes("\n") ? "\n\n" : "");
		body = body
			.replace(/^%% zotero-bridge:start.*%%[ \t]*$[\s\S]*?^%% zotero-bridge:end %%[ \t]*$/gm, "\n\n")
			.replace(/%%[\s\S]*?%%/g, drop)
			.replace(/<!--[\s\S]*?-->/g, drop)
			.replace(/!\[\[[^\]]*\]\]/g, "");
		let lines = [];
		let fence = null;
		let footnote = false;
		let listItem = false;
		let flush = () => {
			push(joinLines(lines));
			lines = [];
		};
		for (let line of body.split("\n")) {
			// Fenced code and $$ math blocks
			let f = /^[ \t]*(```+|~~~+|\$\$)/.exec(line);
			if (fence) {
				if (fence === "$$" ? /\$\$[ \t]*$/.test(line) : f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
				continue;
			}
			if (f) {
				flush();
				if (!(f[1] === "$$" && /^[ \t]*\$\$.*\S.*\$\$[ \t]*$/.test(line))) fence = f[1];
				continue;
			}
			// A footnote definition ([^1]: …) and its indented lines are not a paragraph of the text
			if (/^\[\^[^\]]+\]:/.test(line)) {
				flush();
				footnote = true;
				continue;
			}
			if (footnote) {
				if (!line.trim() || /^(?: {2,}|\t)/.test(line)) continue;
				footnote = false;
			}
			// A setext heading (text, then === or ---) is a heading, not a paragraph
			if (lines.length && !listItem && /^[ \t]*(?:=+|-+)[ \t]*$/.test(line)) {
				lines = [];
				section++;
				continue;
			}
			// Quotes and callouts: the text without the > marks; a callout's title line is dropped
			let quoted = /^[ \t]*>/.test(line);
			let t = line.replace(/^(?:[ \t]*>)+/, "");
			if (quoted && /^[ \t]*\[![^\]]*\]/.test(t)) {
				flush();
				continue;
			}
			if (!t.trim() || /^[ \t]*#{1,6}(?:[ \t]|$)/.test(t) || /^[ \t]*\|/.test(t) || /^[ \t]*(?:[-*_][ \t]*){3,}$/.test(t)) {
				flush();
				if (/^[ \t]*#{1,6}(?:[ \t]|$)/.test(t)) section++;
				continue;
			}
			let item = LIST_MARKER_RE.exec(t.trim());
			if (item) {
				flush();
				t = stripMarker(t.trim());
				listItem = true;
			}
			else if (!lines.length) {
				listItem = false;
			}
			lines.push(t);
		}
		flush();
		return out;
	}

	// ---------- citations (pure) ----------

	// One year: 2020, 2020a, n.d., 印刷中, in press; in a parenthetical also 民國 years (（王小明，民110）)
	const YEAR_ONE = "(?:\\d{4}[a-z]?|n\\.d\\.|印刷中|in press)";
	const YEAR_PAREN = "(?:\\d{4}[a-z]?|n\\.d\\.|印刷中|in press|民(?:國)?\\s*\\d{2,3}(?:\\s*年)?)";
	// Two papers of one author: 2020a, 2020b (each its own citation)
	const YEARS = `(${YEAR_ONE}(?:\\s*[,，、]\\s*\\d{4}[a-z]?)*)`;
	const LOCATOR = "(?:\\s*[,，]\\s*(?:pp?\\.|頁|第)\\s*[\\d\\-–]+\\s*頁?)?";
	// A Latin surname (van der Berg, De Vries, O'Brien, Müller); never Han text (Wang等人, Chen與Lin)
	const SURNAME = "(?:(?:[Vv][ao]n|[Dd](?:e[rnl]?|ella|os|as)|[Tt]e[rn])\\s+)*(?=\\p{Script=Latin})\\p{Lu}[\\p{Script=Latin}\\p{M}'’\\-]*";
	const LATIN_NARRATIVE_RE = new RegExp(
		`(?<![\\p{Script=Latin}\\p{N}_'’\\-])(${SURNAME})(\\s+et\\s+al\\.?|\\s*等人|\\s*等|\\s+(?:and|&)\\s+${SURNAME}|\\s*[與和]\\s*${SURNAME})?\\s*[（(]\\s*${YEARS}${LOCATOR}\\s*[）)]`, "gu");
	const HAN_NARRATIVE_RE = new RegExp(`(\\p{Script=Han}{1,12})\\s*[（(]\\s*${YEARS}${LOCATOR}\\s*[）)]`, "gu");
	const PAREN_RE = /[（(]([^（）()]+)[）)]/g;
	const PART_RE = new RegExp(`^(.*?)[,，、]\\s*(${YEAR_PAREN}(?:\\s*[,，、]\\s*\\d{4}[a-z]?)*)${LOCATOR}\\s*$`, "iu");
	// 「（王小明，2021、陳美玲，2019）」「(Wang, 2020, as cited in Chen, 2019)」: a new citation after a year
	const AFTER_YEAR_RE = new RegExp(`(?<=${YEAR_PAREN})\\s*[、,，]\\s*(?![\\d\\s])`, "giu");
	const PART_PREFIX_RE = /^(?:e\.g\.,?|i\.e\.,?|see also|see|cf\.|as cited in|轉引自|引自|例如|參見|參考|如|見)\s*[:：,，]?\s*/i;
	const BRACKET_RE = /\[([^[\]]*)\]/g;
	const PANDOC_KEY_RE = /(?<![\p{L}\p{N}_.+\-])-?@([\p{L}\p{N}_][\p{L}\p{N}_:.#$%&+?<>~/\-]*)/gu;
	const URL_RE = /\b(?:https?|mailto):\S+/g;
	// A Han run before （2020） is a name only when the library knows it, or it starts with a common surname, or it is an
	// organisation (衛生福利部); 「跌倒發生率（2020）」「國內研究（2019）」 are not citations
	const SURNAMES = new Set(Array.from("陳林黃張李王吳劉蔡楊許鄭謝郭洪曾邱廖賴周徐蘇葉莊呂江何蕭羅高潘簡朱鍾游彭詹胡施沈余趙盧梁顏柯孫魏翁戴范宋方鄧杜傅侯曹薛丁卓阮馬董溫温唐藍石蔣古紀姚連馮歐程湯田康姜白汪鄒尤巫鐘黎涂凃龔嚴韓袁金童陸夏柳邵錢伍倪于譚駱熊甘秦顧毛史俞雷粘饒闕凌崔尹孔辛武辜陶段龍韋葛池孟褚殷麥賀賈莫丘梅裴樊佘左齊鄞聶鮑岳郝祝閻"));
	const COMPOUND_SURNAMES = ["歐陽", "司馬", "司徒", "諸葛", "上官", "張簡", "范姜", "東方", "夏侯"];
	const ORG_END_RE = /(?:部|署|局|處|會|院|所|中心|組織|大學|政府|辦公室)$/u;

	/** Lower-case NFKC without diacritics (Latin); Han names as they are. The key APA citations are matched by. */
	function authorKey(name) {
		return text(name).normalize("NFKC").normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC")
			.replace(/[’‘`]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
	}

	/** The first author of an APA author string: 「Wang et al.」→ Wang, 「陳美玲、林大明」→ 陳美玲, 「王和平」 stays whole. */
	function firstAuthor(s) {
		let t = text(s).replace(/\s*\[[^\]]*\]/g, "").replace(PART_PREFIX_RE, "").trim();
		if (HAN_RE.test(t[0] || "")) {
			let first = t.split(/[、,，&]/)[0].trim().replace(/等人?$/, "");
			// 與／和 join two names only between two full names (王和平 is one name)
			let pair = /^(\p{Script=Han}{2,})[與和](\p{Script=Han}{2,})/u.exec(first);
			return (pair ? pair[1] : first).trim();
		}
		return t.split(/\s+et\s+al\b\.?|[,，&]|\s+and\s+|與|和|等/)[0].trim();
	}

	function yearKey(year) {
		let y = text(year).trim();
		let m = /^(\d{4})[a-z]?$/.exec(y);
		if (m) return m[1];
		let roc = /^民(?:國)?\s*(\d{2,3})/.exec(y);
		return roc ? String(Number(roc[1]) + 1911) : y.toLowerCase();
	}

	/** The citation key: author + year, with the 2020a/2020b letter (two papers), so they count as two. */
	function apaKey(author, year) {
		let y = text(year).trim();
		let letter = /^\d{4}([a-z])$/.exec(y);
		return `${authorKey(author)}|${yearKey(y)}${letter ? letter[1] : ""}`;
	}

	function splitYears(years) {
		return text(years).split(/\s*[,，、]\s*/).filter(Boolean);
	}

	/** Replace spans with spaces, so positions stay where they are. */
	function blank(s, re) {
		return s.replace(re, m => " ".repeat(m.length));
	}

	function pandocKey(raw) {
		let key = raw;
		// A citekey glued to Chinese text (@wang2020指出): the key ends where the Han text starts
		let m = /^([^\p{Script=Han}]+)\p{Script=Han}/u.exec(key);
		if (m) key = m[1];
		return key.replace(/[.:]+$/, "");
	}

	/** Every citation occurrence in a paragraph, in order (repeats included). See extractCitations. */
	function scanCitations(source, index) {
		let s = text(source);
		let found = [];
		// One match can give several citations (2020a, 2020b): they share a group and never hide each other
		let group = 0;
		let masked = blank(s, URL_RE);
		// Pandoc bracket groups: [see @a, p. 3; @b], [見 @a，頁 3；@b]
		BRACKET_RE.lastIndex = 0;
		let m;
		while ((m = BRACKET_RE.exec(masked))) {
			let start = m.index;
			let end = start + m[0].length;
			// [[wikilinks]] and [links](url) are not citations
			if (masked[start - 1] === "[" || masked[end] === "]" || masked[end] === "(") continue;
			if (!m[1].includes("@")) continue;
			group++;
			for (let k of m[1].matchAll(PANDOC_KEY_RE)) {
				let key = pandocKey(k[1]);
				let at = start + 1 + k.index + k[0].indexOf("@");
				if (key) found.push({ kind: "pandoc", key: "@" + key, author: "", year: "", narrative: false, at, end: at + key.length + 1, text: "@" + key, g: group });
			}
		}
		masked = blank(masked, BRACKET_RE);
		// Pandoc narrative: @wang2020 says…
		PANDOC_KEY_RE.lastIndex = 0;
		while ((m = PANDOC_KEY_RE.exec(masked))) {
			let key = pandocKey(m[1]);
			if (key) found.push({ kind: "pandoc", key: "@" + key, author: "", year: "", narrative: true, at: m.index + m[0].indexOf("@"), end: m.index + m[0].length, text: "@" + key, g: ++group });
		}
		masked = blank(masked, PANDOC_KEY_RE);
		// APA parenthetical: (Wang et al., 2020; Chen, 2019a), （王小明，2021、陳美玲，2019）
		PAREN_RE.lastIndex = 0;
		while ((m = PAREN_RE.exec(masked))) {
			let base = m.index + 1;
			let pieces = [];
			let offset = 0;
			for (let part of m[1].split(/[；;]/)) {
				let from = 0;
				for (let cut of part.matchAll(AFTER_YEAR_RE)) {
					pieces.push([offset + from, part.slice(from, cut.index)]);
					from = cut.index + cut[0].length;
				}
				pieces.push([offset + from, part.slice(from)]);
				offset += part.length + 1;
			}
			for (let [pos, piece] of pieces) {
				let trimmed = piece.trim();
				let p = PART_RE.exec(trimmed);
				let author = p ? firstAuthor(p[1]) : "";
				if (!p || !author || !/\p{L}/u.test(author) || /[=<>\d]/.test(author)) continue;
				let at = base + pos + piece.indexOf(trimmed);
				let years = splitYears(p[2]);
				group++;
				for (let y of years) {
					let label = years.length > 1 ? `${p[1].trim()}${HAN_RE.test(author[0]) ? "，" : ", "}${y}` : s.slice(at, at + trimmed.length);
					found.push({ kind: "apa", key: apaKey(author, y), author, year: y, narrative: false, at, end: at + trimmed.length, text: label, g: group });
				}
			}
		}
		// APA narrative, Latin: Wang et al. (2020), Wang 等人（2020）, Wang and Li (2020), 此外Chen與Lin（2020）
		LATIN_NARRATIVE_RE.lastIndex = 0;
		let latin = [];
		while ((m = LATIN_NARRATIVE_RE.exec(masked))) {
			latin.push([m.index, m.index + m[0].length]);
			let years = splitYears(m[3]);
			group++;
			for (let y of years) {
				let label = years.length > 1 ? `${m[1]}${m[2] || ""} (${y})` : s.slice(m.index, m.index + m[0].length);
				found.push({ kind: "apa", key: apaKey(m[1], y), author: m[1], year: y, narrative: true, at: m.index, end: m.index + m[0].length, text: label, g: group });
			}
		}
		// APA narrative, Han: 王小明（2021）, 研究指出王小明等人（2021）, 王小明與陳美玲（2020）
		HAN_NARRATIVE_RE.lastIndex = 0;
		while ((m = HAN_NARRATIVE_RE.exec(masked))) {
			let runEnd = m.index + m[1].length;
			if (latin.some(([a, b]) => runEnd > a && m.index < b)) continue;
			let run = m[1];
			let etal = /(等人|等)$/.exec(run);
			if (etal) run = run.slice(0, -etal[1].length);
			// Two authors: the first one is before the connector
			let pair = /^(.*\p{Script=Han})[與和、](\p{Script=Han}{2,4})$/u.exec(run);
			if (pair && codePoints(pair[2]).length >= 2) run = pair[1];
			// A name has two characters at least (「109年（2020）」 is not a citation)
			if (codePoints(run).length < 2) continue;
			let years = splitYears(m[2]);
			let author = hanAuthor(run, years[0], index);
			if (!author) continue;
			let at = m.index + run.length - author.length;
			let end = m.index + m[0].length;
			group++;
			for (let y of years) {
				let label = years.length > 1 ? `${s.slice(at, runEnd)}（${y}）` : s.slice(at, end);
				found.push({ kind: "apa", key: apaKey(author, y), author, year: y, narrative: true, at, end, text: label, g: group });
			}
		}
		// A span already taken (a parenthetical inside a narrative match) is not counted twice
		found.sort((a, b) => a.at - b.at || b.end - a.end);
		let out = [];
		for (let c of found) {
			if (out.some(o => o.g !== c.g && o.at <= c.at && c.end <= o.end)) continue;
			out.push(c);
		}
		return out;
	}

	/**
	 * A Han name has no left boundary: the longest suffix (up to 10 characters, so 衛生福利部 works) that the library
	 * knows for that year. Else a name that starts with a common surname (3, then 4 with 歐陽, then 2 characters), or for
	 * an organisation (…部, …署, …會) the last 3 characters; else "" (not a citation: 「跌倒發生率（2020）」).
	 */
	function hanAuthor(run, year, index) {
		let chars = codePoints(run);
		if (index && index.byAuthorYear) {
			for (let len = Math.min(chars.length, 10); len >= 2; len--) {
				let name = chars.slice(-len).join("");
				if (index.byAuthorYear.has(`${authorKey(name)}|${yearKey(year)}`)) return name;
			}
		}
		let suffix = len => (chars.length >= len ? chars.slice(-len).join("") : "");
		if (SURNAMES.has(suffix(3)[0])) return suffix(3);
		if (COMPOUND_SURNAMES.includes(suffix(4).slice(0, 2))) return suffix(4);
		if (SURNAMES.has(suffix(2)[0])) return suffix(2);
		if (ORG_END_RE.test(run)) return chars.slice(-Math.min(3, chars.length)).join("");
		return "";
	}

	/**
	 * The citations of a paragraph, from the raw text, in order, each key once (`at` of the first):
	 * [{ kind: "pandoc" | "apa", key, author, year, narrative, at, text }]. key: "@citekey", or "<authorKey>|<year>".
	 * index (citeIndex, optional) resolves Han narrative names.
	 */
	function extractCitations(source, index) {
		let seen = new Set();
		let out = [];
		for (let c of scanCitations(source, index)) {
			if (seen.has(c.key)) continue;
			seen.add(c.key);
			out.push({ kind: c.kind, key: c.key, author: c.author, year: c.year, narrative: c.narrative, at: c.at, text: c.text });
		}
		return out;
	}

	// ---------- matching (pure) ----------

	/** A record's first author as APA cites it: 「Wang, Xiaoming」→ Wang; 王小明 and organisations whole. */
	function recordAuthor(record) {
		let first = text((record.authors || [])[0]).trim();
		if (!first) return "";
		return HAN_RE.test(first[0]) ? first.replace(/[,，\s]/g, "") : first.split(/,/)[0].trim();
	}

	/** { byCitekey: Map<citekey, record>, byAuthorYear: Map<"author|year", record[]> } of non-deleted noteRecords. */
	function citeIndex(records) {
		let byCitekey = new Map();
		let byAuthorYear = new Map();
		for (let r of records || []) {
			if (!r || r.deleted) continue;
			if (r.citekey && !byCitekey.has(r.citekey)) byCitekey.set(r.citekey, r);
			let author = recordAuthor(r);
			let year = (/\d{4}/.exec(text(r.year)) || [""])[0];
			if (!author || !year) continue;
			let key = `${authorKey(author)}|${year}`;
			if (!byAuthorYear.has(key)) byAuthorYear.set(key, []);
			byAuthorYear.get(key).push(r);
		}
		return { byCitekey, byAuthorYear };
	}

	/** The records a citation points at: { records } (0, 1, or several = ambiguous). */
	function resolve(cite, index) {
		if (!index || !cite) return { records: [] };
		if (cite.kind === "pandoc") {
			let r = index.byCitekey.get(text(cite.key).replace(/^@/, ""));
			return { records: r ? [r] : [] };
		}
		// 「wang|2020a」 looks up wang|2020 (Zotero's year has no letter)
		return { records: (index.byAuthorYear.get(text(cite.key).replace(/(\|\d{4})[a-z]$/, "$1")) || []).slice() };
	}

	/** Paragraphs with their citations (and records when there is an index): [{ n, text, cites: [{ …, records }] }]. */
	function analyze(paras, index) {
		return (paras || []).map((p) => {
			let cites = p.cites || extractCitations(p.text, index).map(c => Object.assign(c, { records: resolve(c, index).records }));
			return Object.assign({}, p, { cites });
		});
	}

	/** Distinct papers a paragraph cites: two keys that resolve to the same single record are one paper. */
	function paperCount(para) {
		let ids = new Set();
		for (let c of para.cites || []) ids.add(c.records && c.records.length === 1 ? `rec:${c.records[0].relPath}` : c.key);
		return ids.size;
	}

	// ---------- rules (pure) ----------

	function headOf(para) {
		return cut(stripMarker(text(para && para.text).trim()).replace(/\s+/g, " "), core.languages.wide(HEAD_CHARS));
	}

	function makeFinding(kind, paras, question, detail = "") {
		return {
			id: `${kind}:${hash(paras.map(p => p.text).join("\n"))}`,
			kind,
			paras: paras.map(p => p.n),
			range: rangeText(paras.map(p => p.n)),
			head: headOf(paras[0]),
			question,
			detail,
		};
	}

	function citesText(para) {
		return (para.cites || []).map(c => c.text).join("、");
	}

	/** Runs of ≥ runLength consecutive paragraphs that each cite exactly one paper: [[para, …]]. */
	function singleSourceRuns(paras, runLength = DEFAULTS.runLength) {
		let list = analyze(paras);
		let min = clampRun(runLength);
		let runs = [];
		let current = [];
		let close = () => {
			if (current.length >= min) runs.push(current);
			current = [];
		};
		for (let p of list) {
			let last = current[current.length - 1];
			// Adjacent and under the same heading
			let consecutive = current.length && p.n === last.n + 1 && p.section === last.section;
			if (paperCount(p) === 1) {
				if (current.length && !consecutive) close();
				current.push(p);
			}
			else {
				close();
			}
		}
		close();
		return runs;
	}

	/** The paragraph opens with a narrative citation: @key, Wang et al. (2020), 王小明（2021） within the first 12 characters. */
	function opensWithAuthor(para, index) {
		let t = stripMarker(text(para && para.text !== undefined ? para.text : para).trim());
		return scanCitations(t, index).some(c => c.narrative && codePoints(t.slice(0, c.at)).length < OPEN_CHARS);
	}

	function singleFindings(runs) {
		return runs.map((run) => {
			let a = run[0].n;
			let b = run[run.length - 1].n;
			return makeFinding("single", run, `第 ${a}–${b} 段各只引用一篇：這幾篇的共同結論或差異是什麼？能不能用一句你的主張開頭，把它們合成一段？`,
				run.map(p => `第 ${p.n} 段：${citesText(p)}`).join("；"));
		});
	}

	/** Inside each single-citation run, ≥ 2 paragraphs that open with the author. Never outside a run. */
	function authorLedFindings(runs, index) {
		let out = [];
		for (let run of runs) {
			let led = run.filter(p => opensWithAuthor(p, index));
			if (led.length < 2) continue;
			out.push(makeFinding("authorLed", led, `第 ${led.map(p => p.n).join("、")} 段的第一句都以作者開頭：每一段你想讓讀者記住的主張是什麼？`));
		}
		return out;
	}

	function hasCompareWord(t) {
		let s = text(t);
		return COMPARE_WORDS.some((w) => {
			if (!/^[a-z ]+$/i.test(w)) return s.includes(w);
			return new RegExp(`\\b${escapeRe(w).replace(/ /g, "\\s+")}\\b`, "i").test(s);
		});
	}

	/** Paragraphs citing ≥ minCited papers without a comparison word. */
	function noContrast(paras, minCited = DEFAULTS.minCited) {
		return analyze(paras).filter(p => paperCount(p) >= minCited && !hasCompareWord(p.text)).map((p) => {
			let k = paperCount(p);
			return makeFinding("noContrast", [p], `第 ${p.n} 段引用了 ${k} 篇，但沒有比較用語（例如然而、相較之下、一致、不一致）：這幾篇的結果一致嗎？哪裡不同？`, citesText(p));
		});
	}

	// 「尚未證實」「無法證明」「not proven」「no strong evidence」 are careful wording, not a claim
	const NEGATED_HAN_RE = /(?:未|無法|沒有|不能|不足以|難以|並非|非)(?:被|能|曾|經|足以)?[ \t]*$/u;
	const NEGATED_LATIN_RE = /(?:(?:\b(?:cannot|not|no|lack of|without|never|un)|n['’]t)[ \t-]*(?:[a-z]+ly[ \t]+)?(?:been[ \t]+|yet[ \t]+|be[ \t]+)?|\b(?:neither|none|no)(?:[ \t]+(?!doubt)[a-z]+){1,3}[ \t]+)$/i;
	// "may prove", "aims to prove", "failed to prove": no result yet; "proved difficult": not about evidence
	const PROVE_HEDGED_RE = /\b(?:may|might|could|to)[ \t]+(?:[a-z]+ly[ \t]+)?$/i;
	const PROVE_OTHER_RE = /^[ \t]+(?:to be[ \t]+)?(?:very[ \t]+|more[ \t]+)?(?:difficult|challenging|hard|impossible|useful|helpful|valuable|feasible|popular|costly|unnecessary)\b/i;

	/** The first strong word in a text ("" when none); a negated one (尚未證實, not proven) does not count. */
	function strongWord(t) {
		let s = text(t);
		let hits = [];
		for (let w of STRONG_WORDS) {
			let re = w === "Level 1" ? new RegExp(LEVEL_ONE_RE.source, "gi")
				: /^[a-z ]+$/i.test(w) ? new RegExp(`\\b${escapeRe(w).replace(/ /g, "\\s+")}\\b`, "gi")
					: new RegExp(escapeRe(w), "g");
			for (let m of s.matchAll(re)) {
				let before = s.slice(Math.max(0, m.index - 48), m.index);
				if ((HAN_RE.test(w[0]) ? NEGATED_HAN_RE : NEGATED_LATIN_RE).test(before)) continue;
				if (/^prove/.test(w) && (PROVE_HEDGED_RE.test(before) || PROVE_OTHER_RE.test(s.slice(m.index + m[0].length)))) continue;
				hits.push([m.index, -m[0].length, m[0]]);
				break;
			}
		}
		hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
		return hits.length ? hits[0][2] : "";
	}

	/**
	 * A strong word (證實, Level 1…) in a paragraph whose matched papers reach CEBM 3 at best (or have no level), or have no
	 * verified appraisal. An ambiguous citation counts with the best level and any verified appraisal among its records.
	 */
	function overclaim(paras, index) {
		let out = [];
		for (let p of analyze(paras, index)) {
			let word = strongWord(p.text);
			if (!word) continue;
			let records = (p.cites || []).flatMap(c => c.records || []);
			if (!records.length) continue;
			let best = dashboard.bestLevel(records);
			let verified = records.some(r => r.appraisalVerified);
			let weak = !best || Number(best) >= 3;
			if (!weak && verified) continue;
			let level = !best ? "引用的研究還沒有證據等級" : weak ? `引用的研究最強只到 CEBM ${best}` : `引用的研究最強是 CEBM ${best}`;
			let tail = verified ? "" : (!weak ? "，但還沒有核對過的評讀" : "，也還沒有核對過的評讀");
			let seen = new Set();
			let detail = records.filter(r => !seen.has(r.relPath) && seen.add(r.relPath))
				.map(r => `${r.title}（${r.evidenceLevel ? `CEBM ${r.evidenceLevel}` : "沒有證據等級"}${r.appraisalVerified ? "，評讀已核對" : ""}）`).join("；");
			out.push(makeFinding("overclaim", [p], `第 ${p.n} 段用了「${word}」：${level}${tail}。這個用語和證據強度相符嗎？這個結果在 GRADE 表的確定性是多少？`, detail));
		}
		return out;
	}

	/** Matched citations outside the chosen review's full-text included list (included: Set of zoteroKey, or null: skipped). */
	function offList(paras, index, included, reviewTitle = "") {
		if (!included) return [];
		let out = [];
		for (let p of analyze(paras, index)) {
			let outside = (p.cites || []).filter(c => (c.records || []).length && !c.records.some(r => included.has(r.zoteroKey)));
			if (!outside.length) continue;
			let label = outside.map(c => c.text).join("、");
			// No space after a full-width bracket: 「Wang 等人（2020）不在」
			let gap = WIDE_RE.test(label.slice(-1)) ? "" : " ";
			let it = outside.length > 1 ? "它們" : "它";
			out.push(makeFinding("offList", [p], `第 ${p.n} 段引用的 ${label}${gap}不在「${reviewTitle}」的納入清單裡：${it}在這段是背景，還是當作證據？`,
				outside.map(c => c.records.map(r => r.title).join(" ／ ")).join("；")));
		}
		return out;
	}

	/**
	 * The whole check: { paragraphs (with cites), citations (count), findings, unmatched: [{ key, text, n }], matched (count),
	 * library (records were given) }. opts: { pasted, records (noteRecords; null without a vault), included (Set | null),
	 * reviewTitle, runLength }.
	 */
	function checkDraft(source, opts = {}) {
		let library = Array.isArray(opts.records);
		let index = library ? citeIndex(opts.records) : null;
		let paragraphs = analyze(draftParagraphs(source, { pasted: !!opts.pasted }), index);
		let runs = singleSourceRuns(paragraphs, opts.runLength === undefined ? DEFAULTS.runLength : opts.runLength);
		let findings = [...singleFindings(runs), ...authorLedFindings(runs, index), ...noContrast(paragraphs, DEFAULTS.minCited)];
		let unmatched = [];
		let citations = 0;
		let matched = 0;
		for (let p of paragraphs) {
			citations += p.cites.length;
			matched += p.cites.filter(c => c.records.length).length;
		}
		if (library) {
			findings.push(...overclaim(paragraphs, index), ...offList(paragraphs, index, opts.included || null, opts.reviewTitle || ""));
			let seen = new Set();
			for (let p of paragraphs) {
				for (let c of p.cites) {
					if (c.records.length || seen.has(c.key)) continue;
					seen.add(c.key);
					unmatched.push({ key: c.key, text: c.text, n: p.n });
				}
			}
		}
		findings.sort((a, b) => a.paras[0] - b.paras[0] || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
		return { paragraphs, citations, findings, unmatched, matched, library, runLength: clampRun(opts.runLength === undefined ? DEFAULTS.runLength : opts.runLength) };
	}

	// ---------- the health note (pure) ----------

	/** Ignored finding ids: the data block's, plus ticked 「忽略這一項」 lines, minus lines the user unticked. Newest last, ≤ 500. */
	function parseIgnored(noteText) {
		let s = text(noteText);
		let ids = [];
		let m = DATA_RE.exec(s);
		if (m) {
			try {
				let data = JSON.parse(m[1]);
				if (data && Array.isArray(data.ignored)) ids = data.ignored.map(String).filter(Boolean);
			}
			catch (e) {}
		}
		let set = new Set(ids);
		IGNORE_RE.lastIndex = 0;
		let line;
		while ((line = IGNORE_RE.exec(s))) {
			let id = line[2];
			if (line[1] === " ") {
				set.delete(id);
				continue;
			}
			// Ticked again: it moves to the end (newest)
			set.delete(id);
			set.add(id);
		}
		return new Set([...set].slice(-MAX_IGNORED));
	}

	function encodeData(ignored) {
		return `${DATA_PREFIX}${JSON.stringify({ v: 1, ignored: [...ignored] }).replace(/%/g, "\\u0025")} %%`;
	}

	/** "YYYY-MM-DD HH:mm" in local time. */
	function stampOf(date) {
		let d = new Date(date && typeof date.getTime === "function" ? date.getTime() : date || Date.now());
		if (Number.isNaN(d.getTime())) return "";
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
	}

	function findingBlock(f, ticked) {
		let lines = [`### 第 ${f.range} 段 · ${KIND_LABELS[f.kind]}`, `> 「${f.head}」`, `- ❓ ${f.question}`];
		if (f.detail) lines.push(`- 📎 ${f.detail}`);
		lines.push(`- [${ticked ? "x" : " "}] ${IGNORE_LABEL} %%dc:${f.id}%%`);
		return lines.join("\n");
	}

	function quoteLines(md) {
		return md.split("\n").map(l => (l ? `> ${l}` : ">")).join("\n");
	}

	/** The open and ignored findings of a result: { open, ignored, ids (the data block's ids, ≤ 500) }. */
	function splitFindings(result, ignoredIds) {
		let ignored = ignoredIds || new Set();
		return {
			open: result.findings.filter(f => !ignored.has(f.id)),
			ignored: result.findings.filter(f => ignored.has(f.id)),
			ids: [...ignored].slice(-MAX_IGNORED),
		};
	}

	/** The managed region's Markdown (between the markers). */
	function healthRegion(result, meta, split) {
		let parts = [];
		let info = [
			`> [!info] ${INFO_LINE}`,
			`> 檢查了 ${result.paragraphs.length} 段（只算你自己寫的文字，不含標題和 ZotMax 自動產生的區塊）、${result.citations} 個引用（Pandoc 引文和純文字 APA 引文，用第一作者＋年份對照 Zotero）。${stampOf(meta.checkedAt)}`,
		];
		if (!result.library) info.push(`> ${NO_LIBRARY}`);
		parts.push(info.join("\n"));
		let open = [`## 待看（${split.open.length}）`];
		if (!split.open.length) open.push("這次沒有要看的地方。");
		parts.push([open.join("\n"), ...split.open.map(f => findingBlock(f, false))].join("\n\n"));
		if (split.ignored.length) {
			parts.push([`> [!note]- 已忽略（${split.ignored.length}）`, ...split.ignored.map(f => quoteLines(findingBlock(f, true)))].join("\n>\n"));
		}
		if (result.library && result.unmatched.length) {
			let list = result.unmatched.slice(0, MAX_UNMATCHED).map(u => `${u.text}（第 ${u.n} 段）`).join("、");
			let more = result.unmatched.length > MAX_UNMATCHED ? `等 ${result.unmatched.length} 個` : "";
			parts.push(`> [!note]- 對不到文獻筆記的引用（${result.unmatched.length}）\n> 對不到文獻筆記的引用：${list}${more}。寫法和 Zotero 的第一作者、年份一樣嗎？還沒收進 Zotero，或收了還沒同步，也會列在這裡。`);
		}
		parts.push(["> [!note]- 怎麼檢查的",
			`> 連續 ${result.runLength} 段（可在設定調整）每段只引用一篇、一段引用 3 篇以上卻沒有比較用語、用了「證實」「強證據」「Level 1」但引用的研究證據等級只到 CEBM 3 或沒有核對過的評讀、引用不在納入清單。以作者開頭在 APA 7 是正常寫法，只有出現在連續單篇引用的段落裡才提出來。`,
		].join("\n"));
		parts.push(encodeData(split.ids));
		return parts.join("\n\n");
	}

	/**
	 * The whole health note. existing: the note's text (null for a new one; its ticked 「忽略這一項」 and data block are
	 * read first, its user part and extra frontmatter keys are kept). meta: { draftName, draftLink (vault-relative, no
	 * .md; "" for pasted text), checkedAt (Date | ISO), reviewTitle }. Always plain (no cssclasses).
	 */
	function healthNote(existing, result, meta = {}) {
		let split = splitFindings(result, parseIgnored(existing || ""));
		let block = `${MARK_START}\n\n${healthRegion(result, meta, split)}\n\n%% zotero-bridge:end %%`;
		let checkedAt = meta.checkedAt && typeof meta.checkedAt.toISOString === "function" ? meta.checkedAt.toISOString() : text(meta.checkedAt);
		let fm = {
			type: "draft-check",
			draft_name: text(meta.draftName),
			draft_link: meta.draftLink ? `[[${meta.draftLink}]]` : "",
			checked_at: checkedAt,
			paragraphs: result.paragraphs.length,
			citations: result.citations,
			findings_open: split.open.length,
			findings_ignored: split.ignored.length,
			run_length: result.runLength,
			included_review: text(meta.reviewTitle),
		};
		let parsed = existing ? core.splitFrontmatter(String(existing).replace(/^\uFEFF/, "")) : { frontmatter: null, body: "" };
		let f = parsed.frontmatter || "";
		for (let [key, value] of Object.entries(fm)) f = core.setFrontmatterValue(f, key, value);
		let body = parsed.body;
		let start = MARK_START_RE.exec(body);
		let end = MARK_END_RE.exec(body);
		if (existing && start && end && end.index > start.index) {
			body = body.slice(0, start.index) + block + body.slice(end.index + end[0].length);
		}
		else if (existing && body.trim()) {
			// The markers were removed: a fresh block after the first heading
			let h1 = /^# .*$/m.exec(body);
			let at = h1 ? h1.index + h1[0].length : 0;
			body = body.slice(0, at) + "\n\n" + block + "\n" + body.slice(at);
		}
		else {
			body = `\n# 草稿健檢：${text(meta.draftName)}\n\n${block}\n\n${USER_SECTION}`;
		}
		return `---\n${f}\n---\n` + (body.startsWith("\n") ? body : "\n" + body);
	}

	/** The note's file name (no .md) for a draft ("第二章") or pasted text on a day. */
	function noteName(draftName, date) {
		return core.sanitizeFilename(draftName ? `${draftName}${NOTE_SUFFIX}` : `${PASTED_NAME} ${date}${NOTE_SUFFIX}`);
	}

	// ---------- Zotero ----------

	// Test hooks: dialog (replaces the form: info → choice | null), copy, now
	let runtime = {
		dialog: null,
		copy: null,
		now: () => new Date(),
		offerOpen(message) {
			let p = Services.prompt;
			let flags = p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_0_DEFAULT;
			return p.confirmEx(Zotero.getMainWindow(), TITLE, message, flags, "打開結果", "關閉", null, null, {}) === 0;
		},
	};

	function ZB() {
		return scope.ZB;
	}

	function pref(key) {
		return Zotero.Prefs.get(PREF + key, true);
	}

	// Feature switches (features.js): checked live; always on when this file runs without them (Node tests)
	function featureOn() {
		let f = ZB() && ZB().features;
		try {
			return !f || f.isEnabled(FEATURE);
		}
		catch (e) {
			// A features.js that doesn't know the switch yet
			return true;
		}
	}

	function notify(message) {
		ZB().main.notify(TITLE, message);
	}

	function localDate(d) {
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	}

	/** A layout folder as vault-relative parts; the writing kinds from the local table when core.js lacks them. */
	function folderOf(settings, kind) {
		let layout = core.LAYOUTS && core.LAYOUTS[core.structureOf(settings)];
		if (layout && layout[kind] !== undefined) return core.vaultFolder(settings, kind);
		return [...core.splitFolder(settings && settings.defaults && settings.defaults.obsidianFolder), ...FOLDERS[core.structureOf(settings)][kind]];
	}

	async function readSettings() {
		try {
			return await ZB().main.readSettings();
		}
		catch (e) {
			return null;
		}
	}

	async function children(dir) {
		try {
			return await IOUtils.getChildren(dir);
		}
		catch (e) {
			return [];
		}
	}

	/** The frontmatter text of a note (null if none), reading only its head when that suffices. */
	async function readFrontmatter(path) {
		let bytes = await IOUtils.read(path, { maxBytes: HEAD_BYTES });
		let head = new TextDecoder().decode(bytes).replace(/^\uFEFF/, "");
		let { frontmatter } = core.splitFrontmatter(head);
		if (frontmatter === null && bytes.length >= HEAD_BYTES && /^---\r?\n/.test(head)) {
			frontmatter = core.splitFrontmatter((await IOUtils.readUTF8(path)).replace(/^\uFEFF/, "")).frontmatter;
		}
		return frontmatter;
	}

	/**
	 * The drafts: every .md under the writing folder (depth ≤ 6) and, when it is outside it (flat), the drafts folder;
	 * not 進度報告/草稿健檢, dot-files or ZotMax's own notes. [{ path, relPath, name, link, mtime }], newest first.
	 */
	async function draftFiles(settings) {
		if (!settings || !settings.vaultPath) return [];
		let writing = folderOf(settings, "writing");
		let drafts = core.vaultFolder(settings, "drafts");
		let roots = [writing];
		if (drafts.slice(0, writing.length).join("/") !== writing.join("/")) roots.push(drafts);
		let out = [];
		let seen = new Set();
		let walk = async (parts, depth) => {
			for (let child of await children(PathUtils.join(settings.vaultPath, ...parts))) {
				let name = PathUtils.filename(child);
				if (name.startsWith(".")) continue;
				let stat = null;
				try {
					stat = await IOUtils.stat(child);
				}
				catch (e) {
					continue;
				}
				if (stat.type === "directory") {
					if (depth < MAX_DEPTH && !SKIP_FOLDERS.includes(name)) await walk([...parts, name], depth + 1);
					continue;
				}
				if (!/\.md$/i.test(name) || seen.has(child)) continue;
				seen.add(child);
				try {
					let fm = await readFrontmatter(child);
					if (fm && SKIP_TYPES.includes(core.frontmatterScalar(fm, "type"))) continue;
				}
				catch (e) {
					continue;
				}
				let relPath = [...parts, name].join("/");
				out.push({ path: child, relPath, name: name.replace(/\.md$/i, ""), link: relPath.replace(/\.md$/i, ""), mtime: Number(stat.lastModified) || 0 });
			}
		};
		for (let parts of roots) await walk(parts, 1);
		return out.sort((a, b) => b.mtime - a.mtime || a.relPath.localeCompare(b.relPath, "zh-Hant"));
	}

	/**
	 * The health note of a draft (null: pasted text): { dir, dirParts, name, path, rel, existing }. A note of another
	 * draft with the same name keeps its file; this one becomes 「<parent folder>－<draft> 健檢」.
	 */
	async function notePath(settings, draft) {
		let dirParts = folderOf(settings, "draftChecks");
		let dir = PathUtils.join(settings.vaultPath, ...dirParts);
		let names = draft ? [noteName(draft.name)] : [noteName("", localDate(runtime.now()))];
		if (draft) {
			let parent = draft.relPath.split("/").slice(-2, -1)[0] || "";
			if (parent) names.push(noteName(`${parent}－${draft.name}`));
			// Last resort: the whole vault-relative path, which no other draft has
			names.push(noteName(draft.link.split("/").join("－")));
		}
		let target = null;
		for (let name of [...new Set(names)]) {
			let path = PathUtils.join(dir, name + ".md");
			let existing = (await IOUtils.exists(path)) ? await IOUtils.readUTF8(path) : null;
			target = { dir, dirParts, name, path, rel: [...dirParts, name + ".md"].join("/"), existing };
			if (existing === null || !draft) break;
			// Only this draft's health note is reused: not another draft's, nor a note the user wrote with that name
			let fm = core.splitFrontmatter(existing.replace(/^\uFEFF/, "")).frontmatter || "";
			let link = core.frontmatterScalar(fm, "draft_link");
			if (core.frontmatterScalar(fm, "type") === "draft-check" && (!link || link === `[[${draft.link}]]`)) break;
		}
		return target;
	}

	/** Review notes (screening.js) to compare with: [{ title, collectionKey, relPath }]. */
	async function reviewChoices(settings) {
		if (!settings || !settings.vaultPath) return [];
		let dirParts = core.vaultFolder(settings, "reviews");
		let out = [];
		for (let child of await children(PathUtils.join(settings.vaultPath, ...dirParts))) {
			let name = PathUtils.filename(child);
			if (name.startsWith(".") || !/\.md$/i.test(name)) continue;
			try {
				let fm = await readFrontmatter(child);
				if (!fm || core.frontmatterScalar(fm, "type") !== "review-screening") continue;
				let collectionKey = core.frontmatterScalar(fm, "zotero_collection");
				if (!collectionKey) continue;
				out.push({ title: core.frontmatterScalar(fm, "title") || name.replace(/\.md$/i, ""), collectionKey, relPath: [...dirParts, name].join("/") });
			}
			catch (e) {
				Zotero.debug(`ZotMax: draft check skipped ${child}: ${e}`);
			}
		}
		return out.sort((a, b) => a.title.localeCompare(b.title, "zh-Hant"));
	}

	/** The full-text included items of a review's collection, as zoteroKeys; null when the collection is gone. */
	function includedKeys(collectionKey) {
		let m = /^(?:library|groups\/(\d+))\/collections\/([A-Z0-9]+)$/i.exec(text(collectionKey));
		if (!m) return null;
		let libraryID = m[1] ? Zotero.Groups.getLibraryIDFromGroupID(Number(m[1])) : Zotero.Libraries.userLibraryID;
		let collection = libraryID ? Zotero.Collections.getByLibraryAndKey(libraryID, m[2]) : null;
		if (!collection) return null;
		let z = ZB();
		let cfg = z.screening.config();
		let lib = z.adapter.libraryInfo(collection.libraryID);
		let out = new Set();
		for (let item of z.adapter.itemsInCollection(collection, true)) {
			let tags = item.getTags().map(t => t.tag);
			if (z.screening.readState(tags, cfg).ft === "include") out.add(`${lib.path}/${item.key}`);
		}
		return out;
	}

	function copyText(value) {
		if (runtime.copy) return runtime.copy(value);
		Zotero.Utilities.Internal.copyTextToClipboard(value);
		return true;
	}

	/**
	 * Check a draft or pasted text and store the note: { result, relPath, markdown, open, ignored }. choice: { source:
	 * "vault" | "paste", draft (a draftFiles() entry), text, review ({ title, collectionKey } | null), runLength }.
	 * opts.offerOpen: ask whether to open the note (the form) instead of only saying where it is.
	 */
	async function run(choice, opts = {}) {
		let settings = await readSettings();
		let vault = !!(settings && settings.vaultPath);
		let draft = choice.source === "vault" ? choice.draft : null;
		let source = draft ? await IOUtils.readUTF8(draft.path) : text(choice.text);
		let records = null;
		if (vault) {
			try {
				records = (await ZB().dashboard.literatureRecords(settings)).filter(r => !r.deleted);
			}
			catch (e) {
				Zotero.logError(e);
				records = [];
			}
		}
		let included = null;
		if (vault && choice.review) {
			try {
				included = includedKeys(choice.review.collectionKey);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		let runLength = clampRun(choice.runLength === undefined ? pref("draftCheck.runLength") : choice.runLength);
		let result = checkDraft(source, { pasted: !draft, records, included, reviewTitle: included ? choice.review.title : "", runLength });
		let now = runtime.now();
		let target = vault ? await notePath(settings, draft) : null;
		// The draft itself is never written
		if (target && draft && target.path === draft.path) {
			throw new Error("健檢筆記的位置和草稿相同");
		}
		let meta = {
			draftName: draft ? draft.name : `${PASTED_NAME} ${localDate(now)}`,
			draftLink: draft ? draft.link : "",
			checkedAt: now,
			reviewTitle: included ? choice.review.title : "",
		};
		let existing = target ? target.existing : null;
		let markdown = healthNote(existing, result, meta);
		let split = splitFindings(result, parseIgnored(existing || ""));
		let relPath = "";
		if (target) {
			await ZB().main.makeNotesDir(target.dir);
			if (markdown !== existing) await IOUtils.writeUTF8(target.path, markdown);
			relPath = target.rel;
		}
		let summary = `草稿健檢：${result.paragraphs.length} 段、${result.citations} 個引用，待看 ${split.open.length} 項（已忽略 ${split.ignored.length} 項）。`;
		if (relPath) {
			// From the form: the result, with a button that opens it
			if (!opts.offerOpen) notify(`${summary}\n已存到 ${relPath}`);
			else if (runtime.offerOpen(`${summary}\n已存到 ${relPath}`)) ZB().main.openNote(settings, relPath);
		}
		else {
			copyText(markdown);
			notify(`${summary}\n沒有筆記資料夾：健檢結果已複製成 Markdown。`);
		}
		return { result, relPath, markdown, open: split.open.length, ignored: split.ignored.length };
	}

	// ---------- the dialog ----------

	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const DIALOG_STYLE = "width: min(680px, 94vw); max-height: 90vh; overflow: auto; padding: 16px 18px; border: 1px solid rgba(128,128,128,0.5); border-radius: 8px; background: Canvas; color: CanvasText; font: message-box;";

	function makeDialog(win) {
		let doc = win && win.document;
		let dialog = null;
		try {
			dialog = doc.createElementNS(HTML_NS, "dialog");
		}
		catch (e) {}
		if (!dialog || typeof dialog.showModal !== "function") return null;
		let el = (tag, style, value) => {
			let e = doc.createElementNS(HTML_NS, tag);
			if (style) e.setAttribute("style", style);
			if (value !== undefined) e.textContent = value;
			return e;
		};
		dialog.setAttribute("style", DIALOG_STYLE);
		return { doc, dialog, el };
	}

	/** What the form needs: the drafts, the reviews, the run length and where the drafts are looked for. */
	async function formInfo() {
		let settings = await readSettings();
		let vault = !!(settings && settings.vaultPath);
		let drafts = vault ? await draftFiles(settings) : [];
		let reviews = vault ? await reviewChoices(settings) : [];
		let folder = core.structureOf(settings) === "organized" ? "40 寫作" : "寫作";
		return { vault, drafts, reviews, runLength: clampRun(pref("draftCheck.runLength")), folder };
	}

	function noDrafts(info) {
		return info.vault ? `「${info.folder}」裡還沒有草稿。` : "還沒有筆記資料夾，可以先貼上文字檢查。";
	}

	function saveRunLength(v) {
		try {
			Zotero.Prefs.set(PREF + "draftCheck.runLength", String(clampRun(v)), true);
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	/** The form: resolves a choice for run() or null (cancelled). */
	function form(d, info) {
		let { dialog, el } = d;
		return new Promise((resolve) => {
			let answer = null;
			let id = `zb-draft-check-${Date.now().toString(36)}`;
			let heading = el("div", "font-size: 1.15em; font-weight: 600;", "草稿綜整健檢");
			heading.setAttribute("id", id);
			dialog.setAttribute("aria-labelledby", id);
			dialog.append(heading, el("div", "opacity: 0.8; margin: 4px 0 8px;", LEAD));
			let hint = t => el("div", "opacity: 0.75; font-size: 0.92em; margin: 1px 0 3px 22px;", t);
			let radio = (value, label) => {
				let row = el("label", "display: flex; gap: 6px; align-items: baseline; margin-top: 10px; font-weight: 600;");
				// Zotero's main window takes the look of radio buttons away: chosen or not would look the same
				let r = el("input", "appearance: auto; flex: none; width: 13px; height: 13px; margin: 0; align-self: center;");
				r.setAttribute("type", "radio");
				r.setAttribute("name", `${id}-source`);
				r.setAttribute("value", value);
				row.append(r, el("span", "", label));
				return [row, r];
			};
			// 1. A draft in the vault
			let [vaultRow, vaultRadio] = radio("vault", "筆記資料夾裡的草稿");
			let select = el("select", "font: inherit; max-width: calc(100% - 22px); margin-left: 22px;");
			select.setAttribute("aria-label", "要檢查的草稿");
			for (let [i, f] of info.drafts.entries()) {
				let o = el("option", "", f.relPath);
				o.setAttribute("value", String(i));
				select.append(o);
			}
			dialog.append(vaultRow, select);
			if (!info.drafts.length) {
				vaultRadio.disabled = true;
				select.disabled = true;
				dialog.append(hint(noDrafts(info)));
			}
			// 2. Pasted text
			let [pasteRow, pasteRadio] = radio("paste", "貼上文字（例如從 Word 複製）");
			let area = el("textarea", "width: calc(100% - 22px); margin-left: 22px; box-sizing: border-box; font: inherit; resize: vertical;");
			area.setAttribute("rows", "6");
			area.setAttribute("placeholder", "貼上要檢查的段落；每一行算一段。");
			area.setAttribute("aria-label", "要檢查的文字");
			dialog.append(pasteRow, area);
			(info.drafts.length ? vaultRadio : pasteRadio).checked = true;
			// 3. The included list
			let reviewBox = el("div", "margin-top: 12px;");
			reviewBox.append(el("div", "font-weight: 600;", "對照的納入清單"));
			let reviewSelect = el("select", "font: inherit; max-width: 100%;");
			reviewSelect.setAttribute("aria-label", "對照的納入清單");
			let none = el("option", "", "不對照");
			none.setAttribute("value", "");
			reviewSelect.append(none);
			for (let [i, r] of info.reviews.entries()) {
				let o = el("option", "", r.title);
				o.setAttribute("value", String(i));
				reviewSelect.append(o);
			}
			reviewSelect.value = info.reviews.length === 1 ? "0" : "";
			reviewBox.append(reviewSelect, el("div", "opacity: 0.75; font-size: 0.92em; margin-top: 2px;", "選了回顧專案，會列出引用了、但不在它全文納入清單裡的文獻。"));
			dialog.append(reviewBox);
			// 4. The run length
			let runRow = el("label", "display: flex; gap: 6px; align-items: baseline; margin-top: 12px;");
			let runInput = el("input", "width: 4em; font: inherit;");
			runInput.setAttribute("type", "number");
			runInput.setAttribute("min", String(RUN_MIN));
			runInput.setAttribute("max", String(RUN_MAX));
			runInput.value = String(info.runLength);
			runInput.addEventListener("change", () => {
				runInput.value = String(clampRun(runInput.value));
				saveRunLength(runInput.value);
			});
			runRow.append(el("span", "", "連續"), runInput, el("span", "", "段每段只引用一篇時提醒"));
			dialog.append(runRow);
			// 5. The buttons
			let buttons = el("div", "display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px;");
			let cancel = el("button", "", "取消");
			cancel.setAttribute("type", "button");
			let start = el("button", "font-weight: 600;", "開始檢查");
			start.setAttribute("type", "button");
			let update = () => {
				start.disabled = vaultRadio.checked ? !info.drafts.length : !area.value.trim();
			};
			for (let e of [vaultRadio, pasteRadio]) e.addEventListener("change", update);
			area.addEventListener("input", () => {
				if (area.value.trim() && !pasteRadio.checked) pasteRadio.checked = true;
				update();
			});
			select.addEventListener("change", () => {
				vaultRadio.checked = true;
				update();
			});
			cancel.addEventListener("click", () => dialog.close());
			start.addEventListener("click", () => {
				if (start.disabled) return;
				let review = reviewSelect.value === "" ? null : info.reviews[Number(reviewSelect.value)];
				answer = vaultRadio.checked
					? { source: "vault", draft: info.drafts[Number(select.value) || 0], review, runLength: clampRun(runInput.value) }
					: { source: "paste", text: area.value, review, runLength: clampRun(runInput.value) };
				dialog.close();
			});
			update();
			buttons.append(cancel, start);
			dialog.append(buttons);
			dialog.addEventListener("close", () => {
				dialog.remove();
				resolve(answer);
			}, { once: true });
			(d.doc.body || d.doc.documentElement).append(dialog);
			try {
				dialog.showModal();
			}
			catch (e) {
				Zotero.logError(e);
			}
			if (!dialog.open) {
				dialog.remove();
				resolve(null);
			}
		});
	}

	/** The command 「檢查我的草稿（草稿綜整健檢）…」: the form, then run(). runtime.dialog(info) replaces the form in tests. */
	async function open(win) {
		if (!featureOn()) {
			ZB().main.notifyFeatureOff(FEATURE);
			return null;
		}
		try {
			let settings = await readSettings();
			if (settings && !(await ZB().main.findFolder(settings, { win, title: TITLE, decline: "先不用" }))) return null;
			let info = await formInfo();
			let choice;
			if (runtime.dialog) {
				choice = await runtime.dialog(info);
			}
			else {
				let d = makeDialog(win || Zotero.getMainWindow());
				if (d) {
					choice = await form(d, info);
				}
				else if (info.drafts.length) {
					// No <dialog>: the newest draft
					choice = { source: "vault", draft: info.drafts[0], review: null };
				}
				else {
					notify(noDrafts(info));
					return null;
				}
			}
			if (!choice) return null;
			return await run(choice, { offerOpen: true });
		}
		catch (e) {
			Zotero.logError(e);
			notify(`草稿健檢沒有完成：${e.message || e}`);
			return null;
		}
	}

	return {
		FEATURE, DEFAULTS, COMPARE_WORDS, STRONG_WORDS, KIND_LABELS, NO_LIBRARY, LEAD,
		// pure
		hash, clampRun, draftParagraphs, extractCitations, authorKey, firstAuthor, citeIndex, resolve, singleSourceRuns, opensWithAuthor,
		noContrast, overclaim, offList, checkDraft, parseIgnored, healthNote, noteName,
		// Zotero
		runtime, draftFiles, notePath, reviewChoices, run, open,
	};
});
