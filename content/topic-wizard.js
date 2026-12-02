/*
 * ZotMax — 研究主題精靈 (feature topicWizard): one entry from a research topic to a daily PubMed bot.
 *
 * Six steps in one dialog, for the collection that holds the topic:
 *   1 主題          one sentence, or the answer the user already got from any AI (Claude, ChatGPT, Grok…)
 *   2 關鍵字        three sources: (a) 免 key — promptText() asks any AI for a fixed, parseable format (P/I/C/O lines with
 *                  Chinese and English terms and the terms it thinks are MeSH), the user pastes the answer back and
 *                  parseAnswer() reads it (the fixed format, else a free-form answer as best it can); (b) the AI provider
 *                  set up in 設定 → AI (llm.js generateText; only when one is set up and only when the user presses its
 *                  button); (c) words the user types. Every extracted word starts unticked; a typed word is the user's own
 *                  and starts ticked (as in vocab.js).
 *   3 MeSH          every ticked English word is looked up at NLM (esearch + esummary db=mesh, search-links.js
 *                  parseMeshSummary) when the user asks: the real heading and its Entry Terms, unticked; a word the AI
 *                  called MeSH that NLM does not have as a heading is flagged. AI-given MeSH is never used.
 *   4 檢索式與筆數   vocab.js pubmedQuery from the ticked words and headings; the user may edit it (then it is the user's);
 *                  測試筆數 (ESearch retmax=0, all and the last 30 days) with query-check.js's neutral count sentence and
 *                  the 檢索式體檢 (pubmed-watch.js queryCheckView: skipped while the query is ZotMax's own).
 *   5 每日機器人    topic-bot.js: create this collection's bot with the query (daily PubMed), or update only its query on an
 *                  existing bot (core papers, exclusions, citations, seen papers stay); 「勾選匯入後，排進 AI 筆記」
 *                  (bot.aiNotes, default from the pref topicWizard.aiNotes) hands imported items to main.run, ai "missing".
 *   6 紀錄          the PICO 問題卡 (pico.js): the ticked words and headings merged into card.vocab (src "ai" or "mine"),
 *                  card.topic { text, sources, query, edited, count, bot, at }; the 檢索日誌 (search-log.js): one 探索 entry
 *                  (origin topic-wizard) with the query, the count and where the keywords came from.
 *
 * Coach, not ghostwriter: AI only suggests keywords; papers always come from PubMed, never from an AI (Walters & Wilder,
 * 2023). Nothing is ticked for the user. No AI call unless the user presses the provider button; the prompt carries the
 * topic and nothing else. No network until the user asks (查證 MeSH, 測試筆數); every NCBI request of one wizard goes
 * through one throttle (3 a second, 10 with the API key; pubmed-watch.js createThrottle and ncbiSettings).
 *
 * The functions down to "Zotero" are pure (Node tests); the rest needs Zotero. runtime.dialog(view, model) replaces the
 * dialog in tests.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./vocab.js"), require("./manual-ai.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).topicWizard = factory(root.ZB.vocab, root.ZB.manualAI, root);
	}
})(this, function (vocab, manualAI, scope) {
	const FEATURE = "topicWizard";
	const PREF = "extensions.zotero-bridge.";
	const TITLE = "研究主題精靈";
	const ELEMENTS = ["p", "i", "c", "o"];
	const STEPS = ["主題", "關鍵字", "MeSH", "檢索式與筆數", "每日機器人", "紀錄"];
	const MAX_TOPIC = 300;
	const MAX_PER_ELEMENT = 25;
	const MAX_MESH_TERMS = 20;
	const MAX_ENTRY_SHOWN = 12;
	const RECENT_DAYS = 30;
	const FORMAT_START = "ZOTMAX-KEYWORDS";
	const FORMAT_END = "END";
	const UNASSIGNED = "未分要素";
	// The dialog's view → its step (0-based)
	const STEPS_OF = { topic: 0, terms: 1, mesh: 2, query: 3, bot: 4, done: 5 };
	const NEED_COLLECTION = "請先在左側選取分類（研究主題）：精靈會替這個分類建立 PICO 問題卡的檢索詞表和每日 PubMed 機器人。";
	const LEAD = "從研究主題走到每日 PubMed 機器人。AI 只幫你想關鍵字；文獻一律來自 PubMed，不來自 AI。每一個詞都由你勾選。";
	// The chat sites of 網頁版 AI (manual-ai.js) and two more people use; "other" has no link
	const SITES = [
		...((manualAI && manualAI.SITES) || []),
		{ id: "grok", name: "Grok", url: "https://grok.com/" },
		{ id: "other", name: "其他 AI", url: "" },
	];
	// For (b): the configured provider gets the same prompt, with this as its system text
	const PROVIDER_SYSTEM = "你是研究所學生的文獻檢索教練。你只建議檢索關鍵字：不要列出、推薦或摘要任何文獻，不要編造文獻，也不要寫完整的檢索式。照使用者訊息裡的格式回答。";

	// ---------- the prompt (pure) ----------

	function oneLine(s) {
		return String(s === null || s === undefined ? "" : s).replace(/\s+/g, " ").trim();
	}

	/**
	 * The text the user copies into any AI: the topic (one line, ≤ MAX_TOPIC characters) and fixed rules and format.
	 * Nothing else goes in: no key, no email, no library data.
	 */
	function promptText(topic) {
		let t = oneLine(topic).slice(0, MAX_TOPIC);
		return [
			"請幫我把下面的研究主題整理成 PubMed 檢索用的關鍵字。",
			"",
			`研究主題：${t}`,
			"",
			"規則：",
			"1. 只列關鍵字。不要列出、推薦或摘要任何文獻，也不要寫完整的檢索式。",
			"2. 依 PICO 分成 P（族群）、I（介入）、C（對照）、O（結果）；沒有的要素寫「無」。",
			"3. 每個要素都給中文詞和英文詞；英文詞包含常見的同義詞、縮寫和英美拼法。",
			"4. 你認為是 MeSH 主題詞的英文詞，另外列在該要素的「MeSH」那一行（我會再到 NLM 的 MeSH 資料庫查證）。",
			"5. 同一行的詞用分號「;」分開。",
			"6. 只用下面的格式回答，第一行和最後一行照抄，不要加其他說明：",
			"",
			FORMAT_START,
			...ELEMENTS.flatMap(k => [`${k.toUpperCase()} 中文: `, `${k.toUpperCase()} English: `, `${k.toUpperCase()} MeSH: `]).map(s => s.trimEnd()),
			FORMAT_END,
		].join("\n");
	}

	// ---------- reading an answer (pure) ----------

	const HAN = "㐀-鿿豈-﫿";
	const NOT_REPORTED_RE = /^(?:n\/?a|null|none|nil|無|沒有|不適用|未提及|未報告|-+|—+|…+|\.{2,})$/i;
	const PLACEHOLDERS = new Set(["詞", "term", "terms", "heading", "headings", "關鍵字", "keyword", "keywords", "中文", "english", "mesh", "英文"]);
	// A reference list or a link never becomes a keyword
	const JUNK_RE = /https?:|www\.|\bdoi\b|\bet al\b|\bpmid\b|\bpmcid\b/i;
	// An English sentence, not a keyword: four or more words with a pronoun, a modal or a verb people write in advice
	const SENTENCE_RE = /^(?=(?:\S+\s+){3,}\S)(?:.*\b(?:you|your|we|should|could|would|might|please|these|those|this|are|is|will|also|consider|try|recommend)\b)/i;
	const MESH_TAG_RE = /\[(?:mesh|mh|majr|mesh terms?|mesh major topic)(?::noexp)?\]/i;

	function hasHan(s) {
		return vocab.hasHan(s);
	}

	/** One extracted word, cleaned; "" when it is not a keyword (a placeholder, a sentence, a reference, a number…). */
	function cleanExtracted(raw) {
		let s = String(raw === null || raw === undefined ? "" : raw).normalize("NFKC");
		s = s.replace(/\[[^\]]*\]/g, " ").replace(/<[^>]+>/g, " ");
		// Markdown emphasis and quotes; a truncation * right after a letter stays (nurs*)
		s = s.replace(/\*\*|__/g, " ").replace(/(^|[^A-Za-z])\*+/g, "$1").replace(/[`"“”「」『』《》]/g, " ");
		s = s.replace(/^\s*(?:[-–—•·>+]|\d+[.)、])\s+/, "").replace(/^\s*(?:e\.g\.|例如|如：)\s*/i, "");
		s = s.replace(/^[\s,，;；:：、.。]+|[\s,，;；:：、.。]+$/g, "").replace(/\s+/g, " ").trim();
		if (!s || NOT_REPORTED_RE.test(s) || PLACEHOLDERS.has(s.toLowerCase())) return "";
		if (JUNK_RE.test(s) || /^[\d\s.,%-]+$/.test(s) || /^(?:and|or|not)$/i.test(s) || s.length > 80) return "";
		if (hasHan(s)) {
			if (s.replace(new RegExp(`[^${HAN}]`, "g"), "").length > 20 || /[。！？]/.test(s)) return "";
		}
		else if (!/[A-Za-z]/.test(s) || s.split(" ").length > 8 || SENTENCE_RE.test(s)) return "";
		return s;
	}

	/**
	 * One piece of a line → [{ t, claim }]: parenthesised parts become words of their own (老年人（older adults）,
	 * aged (elderly)); 「(MeSH)」 marks the main word as an AI MeSH claim; Han and Latin runs separated by a space are two
	 * words (老年住院病人 older inpatients), B型肝炎 is one.
	 */
	function expandPart(part) {
		let claim = MESH_TAG_RE.test(part);
		let inner = [];
		let main = String(part).replace(/[(（]([^()（）]*)[)）]/g, (m, inside) => {
			if (/^\s*(?:mesh|mesh terms?|mesh 主題詞|主題詞)\s*$/i.test(inside)) {
				claim = true;
				return " ";
			}
			if (/^\s*(?:同義詞|synonyms?|縮寫|abbr\.?|abbreviations?|英文|中文|english|chinese|e\.g\.|例如|自由詞|free text)\s*$/i.test(inside)) return " ";
			inner.push(...inside.split(/\s*[,，、;；/|]\s*/));
			return " ";
		});
		// 「無（本研究不設對照）」: nothing to search for
		if (NOT_REPORTED_RE.test(main.replace(/[\s,，;；:：、.。]+/g, ""))) return [];
		let split = s => String(s).split(new RegExp(`(?<=[${HAN}])\\s+(?=[A-Za-z])|(?<=[A-Za-z])\\s+(?=[${HAN}])`));
		let out = [];
		for (let p of split(main)) {
			let t = cleanExtracted(p);
			if (t) out.push({ t, claim });
		}
		for (let p of inner.flatMap(split)) {
			let t = cleanExtracted(p);
			if (t) out.push({ t, claim: false });
		}
		return out;
	}

	/**
	 * A line's content → [{ t, claim }]. Split at ; ； | 、 ， ／ and OR; an ASCII comma or slash splits only when the
	 * line has no semicolon (a MeSH heading such as 「Aged, 80 and over」 keeps its comma when the AI used 「;」).
	 */
	function termsOf(content, claimAll = false) {
		let s = String(content || "");
		let semi = /[;；]/.test(s);
		let parts = splitOutside(s, semi ? /\s*(?:[;；|、，／]|\s+OR\s+)\s*/g : /\s*(?:[;；|、，／,/]|\s+OR\s+|\s+or\s+)\s*/g);
		// A MeSH list written with commas: an inverted heading's qualifier goes back to its heading (Diabetes Mellitus, Type 2)
		if (!semi && claimAll) parts = parts.reduce((acc, p) => {
			let prev = acc[acc.length - 1];
			if (prev !== undefined && MESH_QUALIFIER_RE.test(p.trim())) acc[acc.length - 1] = `${prev}, ${p.trim()}`;
			else acc.push(p);
			return acc;
		}, []);
		let out = [];
		for (let p of parts) {
			let found = expandPart(p);
			// A sentence that quotes its keywords (you could use "shift work"): the quoted phrases
			if (!found.length) {
				for (let m of String(p).matchAll(/["“「『]([^"”」』]{2,80})["”」』]/g)) found.push(...expandPart(m[1]));
			}
			for (let x of found) out.push({ t: x.t, claim: claimAll || x.claim });
		}
		return out;
	}

	// The second half of an inverted MeSH heading (Aged, 80 and over; Infant, Newborn; Stress, Psychological; Education, Nursing)
	const MESH_QUALIFIER_RE = /^(?:\d|Type\s+(?:\d|I{1,2}\b)|(?:Newborn|Premature|Preschool|Psychological|Physiological|Postpartum|Postoperative|Rheumatoid|Gestational|Chronic(?: Obstructive)?|Acute|Sickle Cell|(?:Very |Extremely )?Low Birth Weight|Hospital|Pregnancy-Induced|Post-Traumatic|Pediatric|Neonatal|Artificial|Nursing|Medical|Mental|Long-Term|Insulin-Dependent|Non-Insulin-Dependent)$)/;

	/**
	 * Split at a separator outside brackets and quotes: 「生活品質 (quality of life, QoL)」 and 「"Diabetes Mellitus, Type 2"[Mesh]」
	 * keep their commas (an unbalanced quote or bracket is not tracked).
	 */
	function splitOutside(s, re) {
		let open = { "(": ")", "（": "）", "“": "”", "「": "」", "『": "』", "[": "]" };
		let straight = (s.match(/"/g) || []).length % 2 === 0;
		let masked = "";
		let stack = [];
		for (let i = 0; i < s.length; i++) {
			let ch = s[i];
			if (ch === "\"" && straight) {
				if (stack[stack.length - 1] === "\"") stack.pop();
				else stack.push("\"");
				masked += ch;
				continue;
			}
			if (stack.length && ch === stack[stack.length - 1]) {
				stack.pop();
				masked += ch;
				continue;
			}
			if (open[ch]) {
				stack.push(open[ch]);
				masked += ch;
				continue;
			}
			masked += stack.length ? "x" : ch;
		}
		// An unclosed bracket: split as if there were none
		if (stack.length) masked = s;
		let out = [];
		let last = 0;
		for (let m of masked.matchAll(re)) {
			out.push(s.slice(last, m.index));
			last = m.index + m[0].length;
		}
		out.push(s.slice(last));
		return out;
	}

	function word(el, t, claim) {
		return { el, t, lang: hasHan(t) ? "zh" : "en", meshClaim: !!claim && !hasHan(t) };
	}

	/** The same word in the same element once (vocab.termKey); a MeSH claim made once is kept. */
	function dedupe(list) {
		let out = [];
		let seen = new Map();
		for (let w of list) {
			let key = `${w.el}|${vocab.termKey(w.t)}`;
			let hit = seen.get(key);
			if (hit) {
				hit.meshClaim = hit.meshClaim || w.meshClaim;
				continue;
			}
			let copy = Object.assign({}, w);
			seen.set(key, copy);
			out.push(copy);
		}
		return out;
	}

	function elOf(letter) {
		let l = String(letter).toLowerCase();
		return l === "co" ? "c" : l;
	}

	// Bullets, headings, quotes, numbering, table pipes and emphasis at the start of a line
	function stripLine(line) {
		let s = String(line).replace(/\*\*|__/g, "");
		for (let i = 0; i < 4; i++) s = s.replace(/^\s*(?:#{1,6}\s*|>\s*|[-*•+·]\s+|\d+[.)、]\s*|\|\s*)/, "");
		return s.trim();
	}

	const FIXED_RE = /^(P|I|C|O|Co)\s*[-_.]?\s*(中文|中|chinese|英文|english|eng|en|mesh terms?|mesh|主題詞)\s*[:：]\s*(.*)$/i;

	/** The fixed format of promptText: ok when two or more of its lines are there. */
	function parseFixed(text) {
		let terms = [];
		let lines = 0;
		for (let raw of String(text || "").replace(/\r\n?/g, "\n").split("\n")) {
			let m = FIXED_RE.exec(stripLine(raw));
			if (!m) continue;
			lines++;
			let mesh = /mesh|主題詞/i.test(m[2]);
			for (let x of termsOf(m[3], mesh)) terms.push(word(elOf(m[1]), x.t, x.claim));
		}
		return { ok: lines >= 2, terms: dedupe(terms) };
	}

	// Element names at the start of a line in a free-form answer
	const ELEMENT_WORDS = [
		["p", /^(?:population|patients?|participants?|problem|族群|研究對象|對象|病人|個案|病患|母群體?)/i],
		["i", /^(?:interventions?|exposures?|phenomen(?:on|a) of interest|介入措施|介入|處置|暴露因子|暴露|關注的現象|感興趣的現象)/i],
		["c", /^(?:comparisons?|comparators?|controls?|context|對照組|對照|比較|控制組|情境)/i],
		["o", /^(?:outcomes?|結果指標|結果|成效|結局)/i],
	];
	// After the element word: 「groups」「(Population)」「/ Exposure」 before the colon
	const ELEMENT_TAIL = /^\s*(?:groups?|measures?|variables?|terms?|keywords?|組|指標|關鍵字)?\s*(?:[(（][^)）]{0,24}[)）])?\s*(?:[/／&、]\s*[^:：/／]{1,30}?\s*)?(?:[:：=\-–—]\s*(.*)|$)/i;

	/** { el, rest } when a (stripped) line starts with an element marker; null otherwise. */
	function markerOf(s) {
		let m = /^(P|I|C|O|Co)(?=\s*(?:[:：=\-–—（()）]|$))\s*(?:[(（][^)）]*[)）])?\s*[:：=\-–—]?\s*(.*)$/.exec(s);
		if (m) {
			// 「P – Population: …」: the element's own word after the letter is a label, not a keyword
			let named = m[2] && markerOf(m[2]);
			return named && named.el === elOf(m[1]) ? named : { el: elOf(m[1]), rest: m[2] };
		}
		// 「P 族群」「I 介入措施：」「O Outcome」: the letter, then that element's own word
		let lw = /^(P|I|C|O|Co)\s+(\S.*)$/.exec(s);
		if (lw) {
			let inner = markerOf(lw[2]);
			if (inner && (inner.el === elOf(lw[1]) || (elOf(lw[1]) === "c" && lw[1] === "Co"))) return inner;
		}
		for (let [el, re] of ELEMENT_WORDS) {
			let w = re.exec(s);
			if (!w) continue;
			let after = s.slice(w[0].length);
			if (/^[A-Za-z]/.test(after)) continue;
			let tail = ELEMENT_TAIL.exec(after);
			if (tail) return { el, rest: tail[1] || "" };
		}
		return null;
	}

	const SKIP_LABEL_RE = /檢索式|檢索策略|search (?:string|strategy|query)|query|boolean|布林|說明|解釋|notes?|理由|rationale|explanation|tips?|提醒|建議|example|範例|注意/i;
	const MESH_LABEL_RE = /mesh|主題詞/i;
	const LANG_HEADING_RE = /^(?:中文|英文|english|chinese|mesh|mesh terms?|主題詞|同義詞|synonyms?|keywords?|關鍵字|自由詞|free[- ]?text|text words?)(?![A-Za-z])/i;
	// A reference list or reading list starts: the element section ends (its titles never become keywords)
	const REFERENCES_RE = /^(?:references?|參考文獻|參考資料|延伸閱讀|推薦文獻|建議閱讀|相關文獻|bibliography|further reading|suggested (?:readings?|articles|papers|studies)|key (?:studies|papers|articles)|recommended (?:readings?|articles|papers|studies))\s*[:：]?\s*$/i;
	// A Boolean search string (("Aged"[Mesh] OR …) AND (…)): skipped, the wizard builds its own
	const QUERY_LINE_RE = /\)\s*(?:AND|OR|NOT)\s*\(|\s(?:AND|NOT)\s[\s\S]*[()[\]]|[()[\]][\s\S]*\s(?:AND|NOT)\s/;

	/**
	 * A free-form answer, best effort: element markers (P/I/C/O, Population, Intervention…, 族群, 介入…) as headings, bold
	 * labels, bullets or the first cell of a Markdown table; sub-labels and MeSH columns mark the AI's MeSH claims; lines
	 * about search strings, notes and references are skipped; a heading that is not an element ends the section.
	 */
	function parseFree(text) {
		let terms = [];
		let cur = null;
		let meshMode = false;
		let table = null;
		// The element came from one list item with its words on the line (「1. **P**: …」): a 「MeSH:」 heading after it
		// belongs to no element in particular (未分要素, the user moves the words)
		let inline = false;
		for (let raw of String(text || "").replace(/\r\n?/g, "\n").split("\n")) {
			let line = raw.trim();
			if (!line || /^(?:```|~~~)/.test(line)) continue;
			// A reference or a link: never keywords
			if (JUNK_RE.test(line) || /\(\d{4}[a-z]?\)/.test(line)) continue;
			// Markdown tables: the element in the first cell; a header row names a MeSH column and columns to skip
			if (/^\|/.test(line)) {
				let cells = line.replace(/^\||\|$/g, "").split("|").map(c => c.trim());
				if (cells.every(c => /^:?-{2,}:?$/.test(c) || !c)) continue;
				let first = markerOf(stripLine(cells[0]));
				if (!first) {
					table = { mesh: cells.map(c => MESH_LABEL_RE.test(c)), skip: cells.map(c => SKIP_LABEL_RE.test(c)) };
					cur = null;
					continue;
				}
				cur = first.el;
				cells.forEach((c, i) => {
					if (i === 0 || (table && table.skip[i])) return;
					for (let x of termsOf(c.replace(/<br\s*\/?>/gi, ";"), !!(table && table.mesh[i]))) terms.push(word(cur, x.t, x.claim));
				});
				continue;
			}
			table = null;
			// A Boolean search string (a table's search-string column is skipped by its header); a reference list's heading
			if (QUERY_LINE_RE.test(line)) continue;
			if (REFERENCES_RE.test(stripLine(line))) {
				cur = null;
				continue;
			}
			let heading = /^#{1,6}\s/.test(line) || /^\*\*[^*]+\*\*[:：]?$/.test(line);
			let s = stripLine(line);
			let marker = markerOf(s);
			if (marker) {
				cur = marker.el;
				meshMode = false;
				inline = !!marker.rest && /^\s*(?:[-*•+]|\d+[.)、])\s*/.test(line);
				if (marker.rest) {
					let lab = /^([^:：]{1,24})[:：]\s*(.*)$/.exec(marker.rest);
					if (lab && SKIP_LABEL_RE.test(lab[1])) continue;
					let claim = !!(lab && MESH_LABEL_RE.test(lab[1]));
					for (let x of termsOf(lab && (claim || LANG_HEADING_RE.test(lab[1])) ? lab[2] : marker.rest, claim)) terms.push(word(cur, x.t, x.claim));
				}
				continue;
			}
			if (heading) {
				// A language or MeSH sub-heading inside an element keeps the element; any other heading ends it
				// (before any element, or after one-line list items: 未分要素)
				if (LANG_HEADING_RE.test(s)) {
					if (!cur || inline) cur = "x";
					meshMode = MESH_LABEL_RE.test(s);
				}
				else {
					cur = null;
					meshMode = false;
				}
				inline = false;
				continue;
			}
			let lab = /^([^:：]{1,24})[:：]\s*(.*)$/.exec(s);
			// 「Keywords: …」「MeSH: …」 before any element: 未分要素
			if (!cur && lab && LANG_HEADING_RE.test(lab[1]) && lab[2]) {
				let claim = MESH_LABEL_RE.test(lab[1]);
				for (let x of termsOf(lab[2], claim)) terms.push(word("x", x.t, x.claim));
				continue;
			}
			if (!cur) continue;
			if (lab && SKIP_LABEL_RE.test(lab[1])) continue;
			let claim = meshMode || !!(lab && MESH_LABEL_RE.test(lab[1]));
			for (let x of termsOf(lab ? lab[2] : s, claim)) terms.push(word(cur, x.t, x.claim));
		}
		return dedupe(terms);
	}

	/** A 研究主題／Topic line of a pasted answer (the one promptText asks for), else "". */
	function topicFromAnswer(text) {
		for (let raw of String(text || "").replace(/\r\n?/g, "\n").split("\n")) {
			let m = /^(?:研究主題|主題|研究題目|題目|研究問題|research topic|topic|research question)\s*[:：]\s*(.+)$/i.exec(stripLine(raw));
			if (m && oneLine(m[1])) return oneLine(m[1]).slice(0, MAX_TOPIC);
		}
		return "";
	}

	/** Any AI's answer → { format: "fixed"|"free", terms: [{ el, t, lang, meshClaim }], topic }. */
	function parseAnswer(text) {
		let topic = topicFromAnswer(text);
		let fixed = parseFixed(text);
		if (fixed.ok && fixed.terms.length) return { format: "fixed", terms: fixed.terms, topic };
		return { format: "free", terms: parseFree(text), topic };
	}

	// ---------- the word list (pure) ----------

	function copyList(list) {
		return (list || []).map(t => Object.assign({}, t, { sources: (t.sources || []).slice() }));
	}

	function nextID(list) {
		return list.reduce((n, t) => Math.max(n, Number(String(t.id).slice(1)) || 0), 0) + 1;
	}

	/**
	 * Words found in an answer added to the list: new words **unticked** (source sourceId), a word already there in the
	 * same element gains the source and keeps its tick; ≤ MAX_PER_ELEMENT per element. → { list, added }.
	 */
	function mergeTerms(list, found, sourceId) {
		let out = copyList(list);
		let id = nextID(out);
		let added = 0;
		for (let f of found || []) {
			let el = ELEMENTS.includes(f.el) ? f.el : "x";
			let t = cleanExtracted(f.t);
			if (!t) continue;
			let key = vocab.termKey(t);
			let hit = out.find(x => x.el === el && vocab.termKey(x.t) === key);
			if (hit) {
				if (!hit.sources.includes(sourceId)) hit.sources.push(sourceId);
				hit.meshClaim = hit.meshClaim || (!!f.meshClaim && !hasHan(t));
				continue;
			}
			if (out.filter(x => x.el === el).length >= MAX_PER_ELEMENT) continue;
			out.push({ id: `t${id++}`, el, t, lang: hasHan(t) ? "zh" : "en", sources: [sourceId], meshClaim: !!f.meshClaim && !hasHan(t), on: false });
			added++;
		}
		return { list: out, added };
	}

	/** Words the user typed into an element: the user's own, ticked (a word already there is ticked and gains 「我加的」). */
	function addTyped(list, text, el) {
		let out = copyList(list);
		let id = nextID(out);
		let target = ELEMENTS.includes(el) ? el : "p";
		let added = 0;
		let again = 0;
		for (let x of termsOf(text)) {
			let key = vocab.termKey(x.t);
			let hit = out.find(w => w.el === target && vocab.termKey(w.t) === key);
			if (hit) {
				hit.on = true;
				if (!hit.sources.includes("mine")) hit.sources.push("mine");
				again++;
				continue;
			}
			if (out.filter(w => w.el === target).length >= MAX_PER_ELEMENT) continue;
			out.push({ id: `t${id++}`, el: target, t: x.t, lang: hasHan(x.t) ? "zh" : "en", sources: ["mine"], meshClaim: false, on: true });
			added++;
		}
		return { list: out, added, again };
	}

	/** The dialog's ticks ({ id: bool }) and moves ({ id: element }) applied; anything else unchanged. */
	function applyTicks(list, ticks, moves) {
		return copyList(list).map((t) => {
			if (ticks && typeof ticks[t.id] === "boolean") t.on = ticks[t.id];
			if (moves && moves[t.id] && [...ELEMENTS, "x"].includes(moves[t.id])) t.el = moves[t.id];
			return t;
		});
	}

	/** The source of a word as the dialog and the records name it. */
	function sourceLabel(id, opts = {}) {
		if (id === "mine") return "我加的";
		if (id === "provider") return opts.provider || "已設定的 AI";
		let m = /^paste:(.+)$/.exec(String(id || ""));
		let site = m && SITES.find(s => s.id === m[1]);
		return `${site ? site.name : "AI"}（貼上回答）`;
	}

	/** The sources the ticked words came from, in first-seen order (what the card and the log record). */
	function usedSources(list, opts = {}) {
		let out = [];
		for (let t of list || []) {
			if (!t.on || !ELEMENTS.includes(t.el)) continue;
			for (let s of t.sources || []) {
				let label = sourceLabel(s, opts);
				if (!out.includes(label)) out.push(label);
			}
		}
		return out;
	}

	// ---------- MeSH (pure) ----------

	/** The ticked English words of P, I, C, O, each once (by termKey): [{ key, t, claim, els }], ≤ MAX_MESH_TERMS. */
	function meshTargets(list) {
		let out = [];
		for (let t of list || []) {
			if (!t.on || t.lang !== "en" || !ELEMENTS.includes(t.el)) continue;
			let key = vocab.termKey(t.t);
			let hit = out.find(x => x.key === key);
			if (hit) {
				hit.claim = hit.claim || !!t.meshClaim;
				if (!hit.els.includes(t.el)) hit.els.push(t.el);
				continue;
			}
			if (out.length >= MAX_MESH_TERMS) continue;
			out.push({ key, t: t.t, claim: !!t.meshClaim, els: [t.el] });
		}
		return out;
	}

	function uiText(h) {
		return h && h.ui ? `（${h.ui}）` : "";
	}

	/** The line for an AI MeSH claim NLM does not back; "" when there was no claim or NLM has it as a heading. */
	function meshFlag(term, claim, result) {
		if (!claim || !result || result.status === "heading" || result.status === "skipped" || result.status === "error") return "";
		if (result.status === "entry") return `AI 說「${term}」是 MeSH；NLM 的主題詞是「${result.heading.heading}」，「${term}」只是它的 Entry Term。`;
		return `⚠️ AI 說「${term}」是 MeSH，但 NLM 沒有這個主題詞。`;
	}

	/**
	 * What NLM says about a word (headings: search-links.js parseMeshSummary of its esearch hits): "heading" (it is one),
	 * "entry" (an Entry Term of one), "related" (other headings came back), "none". → { status, heading, related, text, flag }.
	 */
	function classifyMesh(term, headings, claim) {
		let key = vocab.termKey(term);
		let list = (headings || []).filter(h => h && h.heading);
		let exact = list.find(h => vocab.termKey(h.heading) === key);
		let r;
		if (exact) r = { status: "heading", heading: exact, related: [], text: `✅ NLM MeSH 主題詞：${exact.heading}${uiText(exact)}` };
		else {
			let via = list.find(h => (h.entryTerms || []).some(e => vocab.termKey(e) === key));
			if (via) r = { status: "entry", heading: via, related: [], text: `↪ 是 MeSH 主題詞「${via.heading}」${uiText(via)}的 Entry Term` };
			else if (list.length) {
				let related = list.slice(0, 3);
				r = { status: "related", heading: null, related, text: `MeSH 沒有這個詞；NLM 回傳的主題詞：${related.map(h => h.heading).join("、")}（是不是同一個概念，由你判斷）` };
			}
			else r = { status: "none", heading: null, related: [], text: "NLM 查不到相關的 MeSH 主題詞：這個詞只當自由詞（[tiab]）用。" };
		}
		r.flag = meshFlag(term, claim, r);
		return r;
	}

	/** The headings NLM mapped a word to, from an esearch db=mesh query translation (「"aged"[MeSH Terms] OR …」), ≤ 5. */
	function meshMapped(translation) {
		let out = [];
		for (let m of String(translation || "").matchAll(/"([^"]+)"\[MeSH Terms\]/gi)) {
			if (!out.some(x => vocab.termKey(x) === vocab.termKey(m[1]))) out.push(m[1]);
		}
		return out.slice(0, 5);
	}

	/** The headings a result offers to tick: its match, or the related ones. */
	function offered(result) {
		if (!result) return [];
		if (result.heading) return [result.heading];
		return result.related || [];
	}

	function headingKey(h) {
		return h.ui || vocab.termKey(h.heading);
	}

	/** The checkbox keys: a heading under an element, and one of its Entry Terms. */
	function pickKey(el, h, entry) {
		return entry === undefined ? `${el}|${headingKey(h)}` : `${el}|${headingKey(h)}|${vocab.termKey(entry)}`;
	}

	/** The headings the user ticked, each once per element: [{ el, h, entries }] in the words' order. */
	function pickedHeadings(list, results, picks) {
		let out = [];
		let p = picks || {};
		for (let target of meshTargets(list)) {
			for (let el of target.els) {
				for (let h of offered(results && results[target.key])) {
					let key = pickKey(el, h);
					if (!(p.headings && p.headings[key]) || out.some(x => x.key === key)) continue;
					let entries = (h.entryTerms || []).filter(e => p.entries && p.entries[pickKey(el, h, e)]);
					out.push({ key, el, h, entries });
				}
			}
		}
		return out;
	}

	// ---------- the vocab, the query and the records (pure) ----------

	/**
	 * The ticked words and the ticked headings (with their ticked Entry Terms) as a vocab.js vocab: words the user typed
	 * are src "mine", the AI's src "ai"; every part on. null when nothing is ticked.
	 */
	function buildVocab(list, results, picks) {
		let v = {};
		let e = k => (v[k] = v[k] || { zh: [], en: [], mesh: [], cinahl: [] });
		for (let t of list || []) {
			if (!t.on || !ELEMENTS.includes(t.el)) continue;
			e(t.el)[t.lang === "zh" ? "zh" : "en"].push({ t: t.t, src: (t.sources || []).includes("mine") ? "mine" : "ai", on: true });
		}
		for (let p of pickedHeadings(list, results, picks)) {
			e(p.el).mesh.push({ heading: p.h.heading, ui: p.h.ui || "", uid: p.h.uid || "", on: true, entryCount: (p.h.entryTerms || []).length,
				entry: p.entries.map(t => ({ t, src: "entry", on: true })) });
		}
		return vocab.normalizeVocab(v);
	}

	/**
	 * The PubMed query of a vocab for a card's question type (vocab.js pubmedQuery over keysFor: P, I, O for most types,
	 * P, I, Co for 意義／經驗). → { query, skipped: [labels], left: [labels of elements with words outside the query] }.
	 */
	function buildQuery(v, card) {
		let c = card || { type: "treatment" };
		let labels = vocab.elementLabels(c);
		let keys = vocab.keysFor(c);
		let r = vocab.pubmedQuery(v || {}, keys, { labels });
		let left = ELEMENTS.filter(k => !keys.includes(k) && v && v[k]).map(k => labels[k]);
		return { query: r.query, skipped: r.skipped, left };
	}

	/**
	 * The card's vocab with the wizard's words and headings merged in (vocab.js withTerm, applyMesh, toggle, toggleEntry):
	 * nothing the card had is removed, a word ticked here is ticked there too. null when both are empty.
	 */
	function mergeVocab(existing, built) {
		let out = vocab.normalizeVocab(existing) || {};
		for (let k of ELEMENTS) {
			let e = built && built[k];
			if (!e) continue;
			for (let kind of ["zh", "en"]) {
				for (let t of e[kind] || []) if (t.on) out = vocab.withTerm(out, k, kind, t.t, t.src);
			}
			for (let h of e.mesh || []) {
				if (!h.on) continue;
				out = vocab.applyMesh(out, k, [{ headings: [{ heading: h.heading, ui: h.ui, uid: h.uid }] }]);
				let list = out[k].mesh;
				let index = list.findIndex(x => (h.ui && x.ui === h.ui) || vocab.termKey(x.heading) === vocab.termKey(h.heading));
				if (index < 0) continue;
				out = vocab.toggle(out, k, "mesh", index, true);
				for (let en of h.entry || []) out = vocab.toggleEntry(out, k, index, en.t, true);
				out[k].mesh[index].entryCount = Math.max(out[k].mesh[index].entryCount || 0, h.entryCount || 0);
			}
		}
		return vocab.normalizeVocab(out);
	}

	/**
	 * The bot to save: an existing bot keeps everything (core papers, exclusions, the citations source, days, seen papers,
	 * last runs, stats, imports, note) except the query, `generated`, aiNotes and PubMed turned on; a new bot gets the
	 * defaults of the setup dialog (both sources, the given core papers).
	 */
	function botFields(bot, opts = {}) {
		let common = { query: oneLine(opts.query), generated: oneLine(opts.generated), aiNotes: !!opts.aiNotes };
		if (bot) return Object.assign({}, bot, common, { sources: Object.assign({}, bot.sources, { pubmed: true }) });
		let now = opts.now ? new Date(opts.now) : new Date();
		return Object.assign({ createdAt: now.toISOString(), exclude: [], core: (opts.core || []).slice(), sources: { pubmed: true, citations: true } }, common);
	}

	function localDate(date) {
		let d = date ? new Date(date) : new Date();
		let p = n => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
	}

	/** card.topic as pico.js normalizeTopic keeps it. */
	function topicRecord(o = {}) {
		return {
			text: oneLine(o.topic).slice(0, MAX_TOPIC), sources: (o.sources || []).slice(), query: oneLine(o.query), edited: !!o.edited,
			count: typeof o.count === "number" ? o.count : null, bot: o.bot || "", at: localDate(o.now),
		};
	}

	/** The 檢索日誌 entry's 備註: the topic, the keyword sources, the verified MeSH, who wrote the query, the bot. */
	function logNotes(o = {}) {
		let bot = o.bot === "created" ? "已建立" : o.bot === "updated" ? "已更新檢索式" : "沒有建立";
		return [
			`研究主題精靈：${oneLine(o.topic)}`,
			`關鍵字來源：${(o.sources || []).length ? o.sources.join("、") : "（沒有）"}`,
			`MeSH（NLM 查證）：${(o.mesh || []).length ? o.mesh.join("、") : "沒有勾選"}`,
			`檢索式：${o.edited ? "我改過" : "ZotMax 依勾選的詞組成"}`,
			`每日 PubMed 機器人：${bot}`,
		].join("｜");
	}

	/** The 探索 entry for search-log.js append: the count and translation only when they were tested on this very query. */
	function logEntry(o = {}) {
		let tested = o.detail && oneLine(o.detail.query) === oneLine(o.query);
		return {
			kind: "search", status: "exploratory", method: "database", database: "PubMed", sourceTag: "PubMed", platform: "PubMed（NCBI）",
			query: oneLine(o.query), sentQuery: oneLine(o.query), translation: tested ? o.detail.translation || "" : "",
			hits: tested ? o.detail.count : null, date: localDate(o.now), origin: "topic-wizard", notes: o.notes || "",
		};
	}

	/**
	 * What 測試筆數 shows: the count sentence (query-check.js countSentence by the card type), the last 30 days, PubMed's
	 * warnings, and the 檢索式體檢 view (pubmed-watch.js queryCheckView) when qc is given. → { lines, check }.
	 */
	function testView(detail, opts = {}) {
		if (!detail) return { lines: [], check: null };
		let qcMod = opts.queryCheck;
		let count = qcMod ? qcMod.countSentence(detail.count, opts.type || "") : "";
		let lines = [
			count || `PubMed 找到 ${detail.count} 篇。`,
			`最近 ${detail.days || RECENT_DAYS} 天 PubMed 新收錄 ${detail.recentCount} 篇：每日機器人每天查一次新收錄的文獻。`,
			...(detail.warnings || []).map(w => `⚠️ ${w}`),
		];
		let check = opts.qc && opts.queryCheckView ? opts.queryCheckView(opts.qc, detail, { generated: opts.generated || "", type: opts.type || "" }) : null;
		return { lines, check };
	}

	// ---------- Zotero ----------

	// Test hooks: dialog(view, model) (replaces the dialog), now(), copy(text), launch(url)
	const runtime = {
		now: () => new Date(),
	};

	function ZB() {
		return scope.ZB;
	}

	function pref(key) {
		try {
			return Zotero.Prefs.get(PREF + key, true);
		}
		catch (e) {
			return undefined;
		}
	}

	function featureOn(id = FEATURE) {
		let f = ZB() && ZB().features;
		return !f || f.isEnabled(id);
	}

	function notify(text) {
		ZB().main.notify(`ZotMax：${TITLE}`, text);
	}

	function copy(text) {
		if (runtime.copy) return runtime.copy(text);
		try {
			Zotero.Utilities.Internal.copyTextToClipboard(String(text || ""));
		}
		catch (e) {
			Zotero.logError(e);
		}
		return null;
	}

	function launch(url) {
		if (!url) return;
		if (runtime.launch) runtime.launch(url);
		else Zotero.launchURL(url);
	}

	/** One NCBI context per wizard: the email, the API key and one throttle for every MeSH lookup and count. */
	async function ncbiSession() {
		let pw = ZB().pubmedWatch;
		let ncbi = await pw.ncbiSettings();
		return { ncbi, throttle: pw.createThrottle(ncbi.apiKey ? 10 : 3, { sleep: pw.runtime.sleep }), requests: [] };
	}

	/**
	 * NLM's MeSH descriptors for a word. A plain esearch db=mesh lists text-word hits newest first (「exercise」 gets 35
	 * newer descriptors before Exercise itself), so: first 「"<word>"[MeSH Terms]」 (the heading whose name or Entry Term it
	 * is); without one, the headings NLM maps the word to in its query translation (fear of falling → Fear, Accidental
	 * Falls), else the plain search's first five. Then their esummary (heading and Entry Terms).
	 */
	async function lookupMesh(term, session) {
		let pw = ZB().pubmedWatch;
		let search = q => pw.getJSON(pw.eutilsURL("esearch", { db: "mesh", term: q, retmode: "json", retmax: 5 }, session.ncbi), session).then(j => pw.parseESearch(j));
		let word = oneLine(term).replace(/"/g, "");
		let ids = (await search(`"${word}"[MeSH Terms]`)).ids;
		if (!ids.length) {
			let plain = await search(word);
			let mapped = meshMapped(plain.translation);
			ids = mapped.length ? (await search(mapped.map(m => `"${m}"[MeSH Terms]`).join(" OR "))).ids : plain.ids;
		}
		if (!ids.length) return [];
		return ZB().searchLinks.parseMeshSummary(await pw.getJSON(pw.eutilsURL("esummary", { db: "mesh", id: ids.join(","), retmode: "json" }, session.ncbi), session));
	}

	/** 測試筆數: ESearch retmax=0 for all and for the last 30 days → the detail search-log and query-check read. */
	async function testCount(query, session) {
		let pw = ZB().pubmedWatch;
		let all = pw.parseESearch(await pw.getJSON(pw.esearchURL(query, { retmax: 0 }, session.ncbi), session));
		let recent = pw.parseESearch(await pw.getJSON(pw.esearchURL(query, { retmax: 0, reldate: RECENT_DAYS }, session.ncbi), session));
		return {
			query, sent: query, count: all.count, recentCount: recent.count, days: RECENT_DAYS,
			translation: all.translation, translationSet: all.translationSet, lists: all.lists, warnings: all.warnings, at: runtime.now().toISOString(),
		};
	}

	/** The configured AI provider for (b): its label, or "" when none is set up (網頁版 AI, no key, AI 文獻筆記 off). */
	function providerOf(settings) {
		let l = settings && settings.llm;
		if (!l || l.enabled === false || l.manual || !l.apiKey) return "";
		let info = ZB().llm.providerInfo(l.provider);
		return `${info.short}（${l.model}，直接建議）`;
	}

	async function askProvider(topic, settings) {
		let result = await ZB().llm.generateText(settings.llm, PROVIDER_SYSTEM, promptText(topic), (u, i) => scope.fetch(u, i), Object.assign({}, ZB().main.runtime.retry));
		try {
			ZB().main.recordAIUsage(result);
		}
		catch (e) {
			Zotero.logError(e);
		}
		return String((result && result.text) || "");
	}

	/** The core papers a new bot starts with: the setup dialog's defaults (全文納入, then 已讀／已引用). */
	function defaultCore(collection) {
		try {
			return ZB().topicBot.coreChoices(collection, null).filter(c => c.picked)
				.map(c => ({ key: c.key, label: c.label, doi: c.doi, pmid: c.pmid, openalex: "" }));
		}
		catch (e) {
			Zotero.logError(e);
			return [];
		}
	}

	function siteID(id) {
		return SITES.some(s => s.id === id) ? id : "other";
	}

	function hash(s) {
		let h = 0x811c9dc5;
		for (let ch of String(s)) {
			h ^= ch.codePointAt(0);
			h = Math.imul(h, 0x01000193) >>> 0;
		}
		return h.toString(16);
	}

	/** An answer read into the list (once per text): the message the terms step shows. */
	function readAnswer(state, text, sourceId, label) {
		let body = String(text || "").trim();
		if (!body) return "先把 AI 的回答貼進來。";
		let key = hash(body);
		if (state.parsed.has(key)) return "這段回答已經讀過了。";
		state.parsed.add(key);
		let parsed = parseAnswer(body);
		let r = mergeTerms(state.terms, parsed.terms, sourceId);
		state.terms = r.list;
		if (!r.added && !parsed.terms.length) return "沒有讀到關鍵字：請確認貼上的是 AI 的回答，或照上面的提示詞再問一次。";
		return `從${/^[A-Za-z]/.test(label) ? " " : ""}${label}讀到 ${r.added} 個新詞（${parsed.format === "fixed" ? "固定格式" : "一般回答，盡量讀出"}），全部預設不勾：讀過再勾選你要用的。`;
	}

	function stepsOf(index) {
		return { steps: STEPS, step: index };
	}

	/** The model of each view (what the dialog draws; plain data, so tests can read it). */
	function models(state, ctx) {
		let base = index => Object.assign({ title: `${TITLE}：${state.name}`, message: state.message, error: state.error }, stepsOf(index));
		let labels = Object.assign({}, ctx.labels, { x: UNASSIGNED });
		let srcOpts = { provider: ctx.provider };
		return {
			topic: () => Object.assign(base(0), { lead: LEAD, topic: state.topic, answer: state.answer, site: state.site, sites: SITES }),
			terms: () => Object.assign(base(1), {
				topic: state.topic, prompt: promptText(state.topic), sites: SITES, site: state.site, provider: ctx.provider, labels, elements: [...ELEMENTS, "x"],
				terms: state.terms.map(t => Object.assign({}, t, { sourceLabels: t.sources.map(s => sourceLabel(s, srcOpts)) })),
			}),
			mesh: () => {
				let targets = meshTargets(state.terms);
				return Object.assign(base(2), {
					looked: state.looked, labels, picks: state.picks,
					targets: targets.map((t) => {
						let r = state.results[t.key] || null;
						return Object.assign({}, t, {
							result: r ? Object.assign({}, r, { flag: meshFlag(t.t, t.claim, r) }) : null,
							offer: offered(r).map(h => ({ heading: h.heading, ui: h.ui || "", scopeNote: String(h.scopeNote || "").slice(0, 240), entryTerms: (h.entryTerms || []).slice(0, MAX_ENTRY_SHOWN),
								entryCount: (h.entryTerms || []).length, keys: Object.fromEntries(t.els.map(el => [el, pickKey(el, h)])),
								entryKeys: Object.fromEntries(t.els.map(el => [el, Object.fromEntries((h.entryTerms || []).slice(0, MAX_ENTRY_SHOWN).map(e => [e, pickKey(el, h, e)]))])) })),
						});
					}),
				});
			},
			query: () => {
				let view = state.detail && oneLine(state.detail.query) === oneLine(state.query) ? testView(state.detail, ctx.testOpts(state)) : { lines: [], check: null };
				return Object.assign(base(3), {
					query: state.query, built: state.built, edited: state.edited, skipped: state.skipped, left: state.left,
					lines: view.lines, check: view.check, stale: !!state.detail && !view.lines.length,
				});
			},
			bot: () => Object.assign(base(4), ctx.botInfo(state)),
			done: () => Object.assign(base(5), { lines: state.lines, bot: state.botAction }),
		};
	}

	/**
	 * 「研究主題精靈…」 for a collection. Returns { bot: "created"|"updated"|"", lines } once it recorded, else null.
	 */
	async function open(collection, win) {
		if (!featureOn()) {
			ZB().main.notifyFeatureOff(FEATURE);
			return null;
		}
		if (!collection) {
			notify(NEED_COLLECTION);
			return null;
		}
		let P = ZB().pico;
		let TB = ZB().topicBot;
		let card = P.cardFor(collection);
		let shape = card || P.emptyCard();
		let settings = null;
		try {
			settings = await ZB().main.readSettings();
		}
		catch (e) {
			Zotero.logError(e);
		}
		let provider = providerOf(settings);
		let state = {
			name: collection.name, topic: card && card.topic ? card.topic.text : "", answer: "", site: "chatgpt",
			terms: [], parsed: new Set(), results: {}, picks: { headings: {}, entries: {} }, looked: false,
			built: "", query: "", edited: false, skipped: [], left: [], detail: null, session: null, message: "", error: "", lines: [], botAction: "",
		};
		let qc = () => (pref("queryCheck.enabled") !== false && ZB().queryCheck) || null;
		let ctx = {
			provider,
			labels: vocab.elementLabels(shape, P.fieldLabels(shape)),
			testOpts: s => ({ type: (card && card.type) || "", queryCheck: ZB().queryCheck, qc: qc(), queryCheckView: ZB().pubmedWatch.queryCheckView, generated: s.built }),
			botInfo: (s) => {
				let bot = TB.botFor(collection);
				let llm = settings && settings.llm;
				let aiHint = !llm || llm.enabled === false ? "AI 文獻筆記目前關閉：匯入後只同步書目。"
					: llm.manual ? "目前是網頁版 AI（複製貼上）：匯入後不會自動產生，請在文獻上按右鍵 → AI 筆記（複製貼上）。"
						: !llm.apiKey ? "還沒有填 AI 的 API key：匯入後不會產生 AI 筆記。" : "";
				return {
					name: collection.name, query: s.query, exists: !!bot, current: bot ? bot.query : "", pubmedOff: !!bot && !bot.sources.pubmed,
					botOn: featureOn("topicBot"), aiNotes: pref("topicWizard.aiNotes") !== false, aiHint, logOn: featureOn("searchLog"),
				};
			},
		};
		let M = models(state, ctx);
		let ui = runtime.dialog
			? { show: (view, model) => Promise.resolve(runtime.dialog(view, model)), close() {} }
			: htmlUI(win || Zotero.getMainWindow());
		if (!ui) {
			notify("這個視窗無法顯示精靈：請在 Zotero 主視窗的分類上按右鍵再試一次。");
			return null;
		}
		let step = "topic";
		let out = null;
		let busy = message => ui.show("busy", { title: `${TITLE}：${state.name}`, steps: STEPS, step: STEPS_OF[step], message });
		try {
			for (let guard = 0; guard < 1000; guard++) {
				if (step === "topic") {
					let a = await ui.show("topic", M.topic());
					if (!a || a.action === "cancel") break;
					state.topic = oneLine(a.topic).slice(0, MAX_TOPIC);
					state.answer = String(a.answer || "");
					state.site = siteID(a.site || state.site);
					if (!state.topic && state.answer.trim()) state.topic = topicFromAnswer(state.answer);
					if (!state.topic) {
						state.error = "先用一句話寫你的研究主題（貼上 AI 的回答時，也請在上面寫一句主題）。";
						continue;
					}
					state.error = "";
					state.message = state.answer.trim() ? readAnswer(state, state.answer, `paste:${state.site}`, sourceLabel(`paste:${state.site}`)) : "";
					step = "terms";
					continue;
				}
				if (step === "terms") {
					let a = await ui.show("terms", M.terms());
					if (!a || a.action === "cancel") break;
					state.terms = applyTicks(state.terms, a.ticks, a.moves);
					state.error = "";
					state.message = "";
					if (a.action === "back") {
						step = "topic";
					}
					else if (a.action === "paste") {
						state.site = siteID(a.site || state.site);
						state.message = readAnswer(state, a.text, `paste:${state.site}`, sourceLabel(`paste:${state.site}`));
					}
					else if (a.action === "provider") {
						if (!provider) {
							state.error = "沒有設定 AI 服務：用上面的免 key 方式，或自己輸入。";
							continue;
						}
						await busy(`請 ${provider.replace(/（.*$/, "")} 建議關鍵字中…（只送出研究主題）`);
						try {
							let text = await askProvider(state.topic, settings);
							state.message = readAnswer(state, text, "provider", provider);
						}
						catch (e) {
							Zotero.logError(e);
							state.error = `AI 沒有回應：${e.message || e}`;
						}
					}
					else if (a.action === "add") {
						let r = addTyped(state.terms, a.text, a.el);
						state.terms = r.list;
						state.message = r.added ? `加入 ${r.added} 個詞（你自己輸入的，已勾選）。`
							: r.again ? "這些詞已經在清單裡：已幫你勾選。" : "沒有加入新詞：請輸入關鍵字（不是整句話），幾個詞用「;」分開。";
					}
					else if (a.action === "next") {
						if (!state.terms.some(t => t.on && ELEMENTS.includes(t.el))) {
							state.error = "先勾選要用的詞（全部預設不勾；未分要素的詞請先選要放在哪個要素）。";
							continue;
						}
						step = "mesh";
					}
					continue;
				}
				if (step === "mesh") {
					let a = await ui.show("mesh", M.mesh());
					if (!a || a.action === "cancel") break;
					if (a.picks) state.picks = { headings: Object.assign({}, a.picks.headings), entries: Object.assign({}, a.picks.entries) };
					state.error = "";
					state.message = "";
					if (a.action === "back") step = "terms";
					else if (a.action === "lookup") {
						let targets = meshTargets(state.terms);
						await busy("到 NLM 查證 MeSH 中…");
						try {
							state.session = state.session || await ncbiSession();
							for (let t of targets) {
								let old = state.results[t.key];
								if (old && old.status !== "error") continue;
								if (/\*/.test(t.t)) {
									state.results[t.key] = { status: "skipped", heading: null, related: [], text: "有截字（*），不查 MeSH。", flag: "" };
									continue;
								}
								try {
									state.results[t.key] = classifyMesh(t.t, await lookupMesh(t.t, state.session), t.claim);
								}
								catch (e) {
									state.results[t.key] = { status: "error", heading: null, related: [], text: `查不到：${e.message || e}`, flag: "" };
								}
							}
							state.looked = true;
						}
						catch (e) {
							Zotero.logError(e);
							state.error = `連不上 NCBI：${e.message || e}`;
						}
					}
					else if (a.action === "next") {
						state.message = state.looked ? "" : "沒有查證 MeSH：檢索式只用你勾選的自由詞。";
						let b = buildQuery(buildVocab(state.terms, state.results, state.picks), shape);
						if (b.query !== state.built && !state.edited) state.query = b.query;
						state.built = b.query;
						state.edited = !!state.query && oneLine(state.query) !== oneLine(state.built);
						state.skipped = b.skipped;
						state.left = b.left;
						step = "query";
					}
					continue;
				}
				if (step === "query") {
					let a = await ui.show("query", M.query());
					if (!a || a.action === "cancel") break;
					state.error = "";
					state.message = "";
					if (typeof a.query === "string") {
						state.query = oneLine(a.query);
						state.edited = oneLine(state.query) !== oneLine(state.built);
					}
					if (a.action === "back") step = "mesh";
					else if (a.action === "reset") {
						state.query = state.built;
						state.edited = false;
					}
					else if (a.action === "test") {
						if (!state.query) {
							state.error = "檢索式是空的：回上一步勾選英文詞或 MeSH。";
							continue;
						}
						await busy("查詢 PubMed 中…");
						try {
							state.session = state.session || await ncbiSession();
							state.detail = await testCount(state.query, state.session);
						}
						catch (e) {
							state.error = /PubMed 檢索式有誤|PubMed：/.test(String(e && e.message)) ? `PubMed 不接受這個檢索式：${e.message}` : `連不上 PubMed：${e.message || e}`;
						}
					}
					else if (a.action === "next") {
						if (!state.query) {
							state.error = "檢索式是空的：回上一步勾選英文詞或 MeSH。";
							continue;
						}
						step = "bot";
					}
					continue;
				}
				if (step === "bot") {
					let a = await ui.show("bot", M.bot());
					if (!a || a.action === "cancel") break;
					if (a.action === "back") {
						step = "query";
						continue;
					}
					if (a.action !== "create" && a.action !== "skip") continue;
					await busy("寫入中…");
					let aiNotes = typeof a.aiNotes === "boolean" ? a.aiNotes : pref("topicWizard.aiNotes") !== false;
					out = await finish(collection, state, { createBot: a.action === "create", aiNotes, provider });
					state.lines = out.lines;
					state.botAction = out.bot;
					step = "done";
					continue;
				}
				if (step === "done") {
					let a = await ui.show("done", M.done());
					if (a && a.action === "run" && state.botAction) {
						Promise.resolve(TB.run(collection, { manual: true })).catch(e => Zotero.logError(e));
					}
					else if (a && a.action === "card") {
						Promise.resolve(P.openCard(collection)).catch(e => Zotero.logError(e));
					}
					break;
				}
			}
		}
		catch (e) {
			Zotero.logError(e);
			notify(`精靈停止了：${e.message || e}`);
		}
		finally {
			ui.close();
		}
		return out;
	}

	/** 建立 / 只記錄: the bot, the PICO card, the 檢索日誌; each part on its own. → { bot, lines }. */
	async function finish(collection, state, opts) {
		let now = runtime.now();
		let lines = [];
		let botAction = "";
		let name = collection.name;
		let TB = ZB().topicBot;
		if (opts.createBot) {
			try {
				if (!featureOn("topicBot")) {
					ZB().features.setEnabled("topicBot", true);
					lines.push("已打開「主題搜尋機器人」。");
				}
				let bot = TB.botFor(collection);
				let saved = TB.saveBot(collection, botFields(bot, {
					query: state.query, generated: state.edited ? "" : state.built, aiNotes: opts.aiNotes, now, core: bot ? null : defaultCore(collection),
				}));
				botAction = bot ? "updated" : "created";
				lines.push(bot ? `已更新「${name}」機器人的檢索式；核心文獻、排除詞和其他設定都保留。`
					: `已建立「${name}」的每日 PubMed 機器人：${TB.scheduleText(saved)}。`);
				lines.push(opts.aiNotes ? "你勾選匯入的文獻會排進 AI 筆記（文獻來自 PubMed，AI 只寫筆記）。" : "勾選匯入的文獻不會自動排進 AI 筆記。");
			}
			catch (e) {
				Zotero.logError(e);
				lines.push(`⚠️ 機器人沒有存下：${e.message || e}`);
			}
		}
		else lines.push("沒有建立機器人：之後可以再開精靈，或在分類上按右鍵 → ZotMax → 主題搜尋機器人：建立或修改。");
		let sources = usedSources(state.terms, { provider: opts.provider || "" });
		let picked = pickedHeadings(state.terms, state.results, state.picks);
		let mesh = [...new Set(picked.map(p => p.h.heading))];
		let tested = state.detail && oneLine(state.detail.query) === oneLine(state.query);
		try {
			let P = ZB().pico;
			let card = P.cardFor(collection) || P.emptyCard();
			let merged = mergeVocab(card.vocab, buildVocab(state.terms, state.results, state.picks));
			if (merged) {
				merged.updatedAt = now.toISOString();
				card.vocab = merged;
			}
			card.topic = topicRecord({ topic: state.topic, sources, query: state.query, edited: state.edited, count: tested ? state.detail.count : null, bot: botAction, now });
			P.saveCard(collection, card);
			let words = state.terms.filter(t => t.on && ELEMENTS.includes(t.el)).length;
			lines.push(`已寫進「${name}」的 PICO 問題卡：研究主題、${words} 個勾選的詞${mesh.length ? `、${mesh.length} 個 MeSH 主題詞` : ""}（檢索詞表）。`);
		}
		catch (e) {
			Zotero.logError(e);
			lines.push(`⚠️ PICO 問題卡沒有寫入：${e.message || e}`);
		}
		let log = ZB().searchLog;
		if (log && featureOn("searchLog")) {
			try {
				await log.append(collection, logEntry({
					query: state.query, detail: state.detail, now,
					notes: logNotes({ topic: state.topic, sources, mesh, edited: state.edited, bot: botAction }),
				}));
				lines.push(`已記到「${name}」的檢索日誌（探索）：要列進 PRISMA 時，在檢索日誌把它升為正式。`);
			}
			catch (e) {
				Zotero.logError(e);
				lines.push(`⚠️ 檢索日誌沒有記下：${e.message || e}`);
			}
		}
		else lines.push("檢索日誌已關閉，沒有記錄。");
		return { bot: botAction, lines };
	}

	// ---------- the dialog ----------

	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const DIALOG_STYLE = "width: min(720px, 96vw); max-height: 90vh; overflow: auto; box-sizing: border-box; padding: 14px 16px; border: 1px solid rgba(128,128,128,0.5); border-radius: 8px; background: Canvas; color: CanvasText; font: message-box;";
	const MUTED = "opacity: 0.8; font-size: 0.92em; margin: 4px 0;";
	const ROW = "display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; margin: 6px 0;";

	/** One HTML <dialog> for every view; null when the window has none. */
	function htmlUI(win) {
		let doc = win && win.document;
		let dialog = null;
		try {
			dialog = doc.createElementNS(HTML_NS, "dialog");
		}
		catch (e) {}
		if (!dialog || typeof dialog.showModal !== "function") return null;
		dialog.setAttribute("style", DIALOG_STYLE);
		dialog.setAttribute("data-zb", "topic-wizard");
		let uid = 0;
		let el = (tag, attrs, text) => {
			let e = doc.createElementNS(HTML_NS, tag);
			for (let [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
			if (text !== undefined) e.textContent = text;
			return e;
		};
		let pending = null;
		let finish = (answer) => {
			let p = pending;
			pending = null;
			if (p) p(answer);
		};
		dialog.addEventListener("cancel", (ev) => {
			ev.preventDefault();
			finish({ action: "cancel" });
		});
		(doc.body || doc.documentElement).append(dialog);
		let button = (text, onClick, primary) => {
			let b = el("button", { type: "button", style: primary ? "font-weight: 600;" : "" }, text);
			b.addEventListener("click", onClick);
			return b;
		};
		let answer = (a, primary, make) => (text) => button(text, () => finish(make ? make() : a), primary);
		let checkbox = (labelText, checked, extra) => {
			let id = `zb-tw-c${++uid}`;
			let box = el("input", { type: "checkbox", id });
			box.checked = !!checked;
			let label = el("label", { for: id, style: "margin-inline-start: 4px;" }, labelText);
			let wrap = el("span", { style: "display: inline-flex; align-items: baseline; gap: 2px;" });
			wrap.append(box, label);
			if (extra) wrap.append(extra);
			return { wrap, box };
		};
		let field = (labelText, control, hint) => {
			let id = control.getAttribute("id") || `zb-tw-f${++uid}`;
			control.setAttribute("id", id);
			let wrap = el("div", { style: "margin: 8px 0;" });
			wrap.append(el("label", { for: id, style: "display: block; font-weight: 600; margin-bottom: 2px;" }, labelText), control);
			if (hint) {
				let h = el("div", { id: `${id}-hint`, style: MUTED }, hint);
				control.setAttribute("aria-describedby", h.id);
				wrap.append(h);
			}
			return wrap;
		};
		let select = (options, value, label) => {
			let s = el("select", label ? { "aria-label": label } : {});
			for (let [v, t] of options) s.append(el("option", { value: v }, t));
			s.value = value;
			return s;
		};
		let textarea = (value, rows, attrs) => {
			let t = el("textarea", Object.assign({ rows: String(rows), style: "width: 100%; box-sizing: border-box; font: inherit; resize: vertical;" }, attrs || {}));
			t.value = value || "";
			return t;
		};
		let siteOptions = m => (m.sites || SITES).map(s => [s.id, s.name]);

		let render = (view, m) => {
			dialog.replaceChildren();
			let title = el("h1", { id: "zb-tw-title", style: "font-size: 1.15em; margin: 0 0 6px;" }, m.title);
			dialog.setAttribute("aria-labelledby", "zb-tw-title");
			let steps = el("ol", { "aria-label": "步驟", style: "display: flex; flex-wrap: wrap; gap: 4px 12px; list-style: none; padding: 0; margin: 0 0 8px; font-size: 0.92em;" });
			STEPS.forEach((s, i) => {
				let li = el("li", { style: i === m.step ? "font-weight: 600;" : "opacity: 0.7;" }, `${i + 1} ${s}`);
				if (i === m.step) li.setAttribute("aria-current", "step");
				steps.append(li);
			});
			let heading = el("h2", { id: "zb-tw-step", tabindex: "-1", style: "font-size: 1.05em; margin: 6px 0;" }, `第 ${m.step + 1} 步：${STEPS[m.step]}`);
			dialog.append(title, steps, heading);
			let status = el("p", { id: "zb-tw-status", role: "status", "aria-live": "polite", style: MUTED }, m.message || "");
			let alert = el("p", { id: "zb-tw-error", role: "alert", style: "color: #c62828; margin: 4px 0;" }, m.error || "");
			let bar = el("div", { style: "display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; margin-top: 12px;" });
			let focus = heading;
			let cancel = answer({ action: "cancel" })("取消");

			if (view === "busy") {
				dialog.append(el("p", { role: "status", "aria-live": "polite" }, m.message));
				return heading;
			}
			if (view === "topic") {
				let topic = el("input", { type: "text", id: "zb-tw-topic", style: "width: 100%; box-sizing: border-box; font: inherit;" });
				topic.value = m.topic || "";
				let details = el("details", {});
				if (m.answer) details.setAttribute("open", "");
				details.append(el("summary", {}, "已經問過 AI 了？把它的回答貼在這裡（選填）"));
				let site = select(siteOptions(m), m.site, "這是哪個 AI 的回答");
				let pasted = textarea(m.answer, 6, { id: "zb-tw-answer" });
				let siteRow = el("div", { style: ROW });
				siteRow.append(el("span", {}, "哪個 AI："), site);
				details.append(siteRow, field("AI 的回答", pasted, "Claude、ChatGPT、Grok、Gemini 都可以；ZotMax 只讀出關鍵字，全部預設不勾。"));
				let next = () => ({ action: "next", topic: topic.value, answer: pasted.value, site: site.value });
				topic.addEventListener("keydown", (ev) => {
					if (ev.key === "Enter" && !ev.isComposing && ev.keyCode !== 229) {
						ev.preventDefault();
						finish(next());
					}
				});
				dialog.append(el("p", { style: MUTED }, m.lead), field("研究主題（一句話）", topic, "例如：運動介入對社區長者跌倒的成效"), details, status, alert);
				bar.append(cancel, answer(null, true, next)("下一步：關鍵字"));
				dialog.append(bar);
				return topic;
			}
			if (view === "terms") {
				let boxes = [];
				let selects = [];
				let collect = () => ({
					ticks: Object.fromEntries(boxes.map(([id, b]) => [id, b.checked])),
					moves: Object.fromEntries(selects.map(([id, s]) => [id, s.value])),
				});
				let act = (action, extra) => () => Object.assign({ action }, collect(), extra ? extra() : {});
				dialog.append(el("p", { style: "margin: 4px 0;" }, `主題：${m.topic}`));
				// (a) 免 key
				let a = el("section", { "aria-labelledby": "zb-tw-a" });
				a.append(el("h3", { id: "zb-tw-a", style: "font-size: 1em; margin: 10px 0 4px;" }, "A. 免 API key：問任一 AI"));
				a.append(el("p", { style: MUTED }, "1. 複製提示詞，貼到 Claude、ChatGPT、Grok 等任一 AI（免費版也可以）。提示詞裡只有你的主題，沒有其他資料。"));
				let prompt = textarea(m.prompt, 5, { readonly: "true", id: "zb-tw-prompt" });
				a.append(field("提示詞", prompt));
				let copied = el("span", { role: "status", style: MUTED });
				let copyRow = el("div", { style: ROW });
				copyRow.append(button("複製提示詞", () => {
					copy(m.prompt);
					copied.textContent = "已複製。";
				}, true));
				for (let s of (m.sites || SITES).filter(x => x.url)) copyRow.append(button(`開啟 ${s.name}`, () => launch(s.url)));
				copyRow.append(copied);
				a.append(copyRow, el("p", { style: MUTED }, "2. 把 AI 的回答整段貼回來："));
				let site = select(siteOptions(m), m.site, "這是哪個 AI 的回答");
				let pasted = textarea("", 4, { id: "zb-tw-paste" });
				let pasteRow = el("div", { style: ROW });
				pasteRow.append(el("span", {}, "哪個 AI："), site, answer(null, false, act("paste", () => ({ text: pasted.value, site: site.value })))("讀出關鍵字"));
				a.append(field("AI 的回答", pasted), pasteRow);
				// (b) the configured provider
				let b = el("section", { "aria-labelledby": "zb-tw-b" });
				b.append(el("h3", { id: "zb-tw-b", style: "font-size: 1em; margin: 10px 0 4px;" }, "B. 請已設定的 AI 建議"));
				if (m.provider) {
					b.append(el("p", { style: MUTED }, `會把研究主題送到 ${m.provider.replace(/（.*$/, "")}（只有主題），費用記在本月 AI 用量。`));
					b.append(answer(null, false, act("provider"))(`請 ${m.provider.replace(/（.*$/, "")} 建議關鍵字`));
				}
				else b.append(el("p", { style: MUTED }, "沒有設定 AI 服務（設定 → AI）：用上面的免 key 方式，或自己輸入。"));
				// (c) typed
				let c = el("section", { "aria-labelledby": "zb-tw-c" });
				c.append(el("h3", { id: "zb-tw-c", style: "font-size: 1em; margin: 10px 0 4px;" }, "C. 自己輸入"));
				let typed = el("input", { type: "text", id: "zb-tw-typed", style: "flex: 1 1 12em; min-width: 0; font: inherit;", "aria-label": "自己輸入的詞" });
				let typedEl = select(ELEMENTS.map(k => [k, m.labels[k]]), "p", "放在哪個要素");
				let addRow = el("div", { style: ROW });
				let add = act("add", () => ({ text: typed.value, el: typedEl.value }));
				typed.addEventListener("keydown", (ev) => {
					if (ev.key === "Enter" && !ev.isComposing && ev.keyCode !== 229) {
						ev.preventDefault();
						finish(add());
					}
				});
				addRow.append(typedEl, typed, answer(null, false, add)("加入"));
				c.append(addRow, el("p", { style: MUTED }, "中文、英文都可以，用「;」或「、」分開幾個詞；你自己輸入的詞會直接勾選。"));
				// The list
				let listSec = el("section", { "aria-labelledby": "zb-tw-list" });
				let ticked = m.terms.filter(t => t.on).length;
				listSec.append(el("h3", { id: "zb-tw-list", style: "font-size: 1em; margin: 10px 0 4px;" }, `關鍵字（${m.terms.length} 個，已勾選 ${ticked} 個）`));
				listSec.append(el("p", { style: MUTED }, "AI 給的詞預設都不勾：讀過再勾。標「AI 說是 MeSH」的詞，下一步一樣到 NLM 查證。"));
				for (let k of m.elements) {
					let list = m.terms.filter(t => t.el === k);
					if (!list.length) continue;
					listSec.append(el("h4", { style: "font-size: 0.95em; margin: 8px 0 2px;" }, m.labels[k]));
					let ul = el("ul", { style: "list-style: none; padding: 0; margin: 0;" });
					for (let t of list) {
						let li = el("li", { style: ROW + " margin: 2px 0;" });
						let tags = el("span", { style: MUTED }, [t.lang === "zh" ? "中" : "EN", ...t.sourceLabels, t.meshClaim ? "AI 說是 MeSH" : ""].filter(Boolean).join(" · "));
						let cb = checkbox(t.t, t.on);
						cb.box.setAttribute("data-term", t.id);
						boxes.push([t.id, cb.box]);
						let move = select(m.elements.map(e => [e, m.labels[e]]), t.el, `「${t.t}」放在哪個要素`);
						selects.push([t.id, move]);
						li.append(cb.wrap, tags, move);
						ul.append(li);
					}
					listSec.append(ul);
				}
				dialog.append(a, b, c, listSec, status, alert);
				bar.append(answer(null, false, act("back"))("上一步"), cancel, answer(null, true, act("next"))("下一步：查證 MeSH"));
				dialog.append(bar);
				return focus;
			}
			if (view === "mesh") {
				let heads = [];
				let entries = [];
				let collect = () => ({
					picks: {
						headings: Object.fromEntries(heads.map(([k, b]) => [k, b.checked])),
						entries: Object.fromEntries(entries.map(([k, b]) => [k, b.checked])),
					},
				});
				let act = action => () => Object.assign({ action }, collect());
				dialog.append(el("p", { style: MUTED }, "AI 說的 MeSH 不直接採用：每個勾選的英文詞都到美國國家醫學圖書館（NLM）的 MeSH 查證。要用的主題詞由你勾選（預設不勾）；勾選的 Entry Terms 會當自由詞（[tiab]）。"));
				if (!m.targets.length) dialog.append(el("p", {}, "沒有勾選英文詞：PubMed 檢索式需要英文。回上一步勾選或輸入英文詞。"));
				else if (!m.looked) dialog.append(answer(null, true, act("lookup"))(`到 NLM 查證 ${m.targets.length} 個英文詞（連到 NCBI）`));
				for (let t of m.targets) {
					let box = el("div", { style: "border-top: 1px solid rgba(128,128,128,0.3); padding: 6px 0;" });
					box.append(el("div", { style: "font-weight: 600;" }, `${t.t}（${t.els.map(e => m.labels[e]).join("、")}）`));
					if (!t.result) {
						box.append(el("div", { style: MUTED }, t.claim ? "AI 說是 MeSH：還沒查證。" : "還沒查證。"));
						dialog.append(box);
						continue;
					}
					box.append(el("div", {}, t.result.text));
					if (t.result.flag) box.append(el("div", { style: "color: #b26a00; margin: 2px 0;" }, t.result.flag));
					for (let h of t.offer) {
						for (let e of t.els) {
							let key = h.keys[e];
							let cb = checkbox(`用這個 MeSH 主題詞：${h.heading}${h.ui ? `（${h.ui}）` : ""}${t.els.length > 1 ? `，放在 ${m.labels[e]}` : ""}`, m.picks.headings && m.picks.headings[key]);
							heads.push([key, cb.box]);
							let row = el("div", { style: ROW });
							row.append(cb.wrap);
							box.append(row);
							if (h.scopeNote) box.append(el("div", { style: MUTED }, h.scopeNote));
							if (h.entryTerms.length) {
								let d = el("details", {});
								d.append(el("summary", {}, `Entry Terms（共 ${h.entryCount} 個，列出 ${h.entryTerms.length} 個；勾選的當自由詞）`));
								let row2 = el("div", { style: ROW });
								for (let en of h.entryTerms) {
									let ek = h.entryKeys[e][en];
									let ecb = checkbox(en, m.picks.entries && m.picks.entries[ek]);
									entries.push([ek, ecb.box]);
									row2.append(ecb.wrap);
								}
								d.append(row2);
								box.append(d);
							}
						}
					}
					dialog.append(box);
				}
				dialog.append(status, alert);
				bar.append(answer(null, false, act("back"))("上一步"), cancel, answer(null, true, act("next"))("下一步：檢索式與筆數"));
				dialog.append(bar);
				return focus;
			}
			if (view === "query") {
				dialog.append(el("p", { style: MUTED }, "ZotMax 用你勾選的詞組成 PubMed 檢索式：每個要素內用 OR、要素之間用 AND；MeSH 主題詞加 [Mesh]，其他詞加 [tiab]。可以直接修改，改過的就是你的檢索式。"));
				for (let s of m.skipped || []) dialog.append(el("p", { style: MUTED }, `「${s}」沒有勾選的英文詞或 MeSH，沒有放進檢索式。`));
				for (let s of m.left || []) dialog.append(el("p", { style: MUTED }, `「${s}」的詞不放進檢索式：對照組常常沒寫在標題摘要，放進去會漏掉文獻（詞會留在 PICO 問題卡的檢索詞表）。`));
				let q = textarea(m.query, 4, { id: "zb-tw-query" });
				dialog.append(field("PubMed 檢索式", q));
				let read = action => () => ({ action, query: q.value });
				let row = el("div", { style: ROW });
				row.append(answer(null, true, read("test"))("測試筆數（連到 PubMed）"));
				if (m.edited) row.append(el("span", { style: MUTED }, "這是你改過的檢索式。"), answer({ action: "reset" })("回到 ZotMax 組的檢索式"));
				dialog.append(row);
				if (m.stale) dialog.append(el("p", { style: MUTED }, "檢索式改過了：再測一次筆數。"));
				for (let l of m.lines || []) dialog.append(el("p", { style: "margin: 2px 0;" }, l));
				if (m.check) {
					let c = el("div", { "aria-live": "polite", style: "margin-top: 6px;" });
					let head = el("div", {});
					head.append(el("span", { style: "font-weight: 600;" }, m.check.title), el("span", { style: MUTED }, m.check.scope));
					c.append(head, ...m.check.lines.map(l => el("div", {}, l)));
					dialog.append(c);
				}
				dialog.append(status, alert);
				bar.append(answer(null, false, read("back"))("上一步"), cancel, answer(null, true, read("next"))("下一步：每日機器人"));
				dialog.append(bar);
				return focus;
			}
			if (view === "bot") {
				dialog.append(el("p", {}, m.exists
					? "這個分類已經有機器人：只換檢索式，核心文獻、排除詞、引文來源和看過的文獻都保留。"
					: `會替「${m.name}」建立主題搜尋機器人：每天查一次 PubMed 新收錄的文獻，依你的 PICO 排序列成 Obsidian 清單；你勾選的才匯入。`));
				if (m.exists) dialog.append(el("p", { style: MUTED }, `目前的檢索式：${m.current || "（沒有）"}`));
				if (m.pubmedOff) dialog.append(el("p", { style: MUTED }, "PubMed 每日搜尋會打開。"));
				if (!m.botOn) dialog.append(el("p", {}, "「主題搜尋機器人」目前關閉（研究生引導模式預設關閉）。按下面的建立按鈕會把它打開。"));
				dialog.append(el("p", { style: MUTED }, `新的檢索式：${m.query}`));
				let ai = checkbox("勾選匯入後，排進 AI 筆記（照 設定 → AI 的服務商；文獻一律來自 PubMed）", m.aiNotes);
				let row = el("div", { style: ROW });
				row.append(ai.wrap);
				dialog.append(row);
				if (m.aiHint) dialog.append(el("p", { style: MUTED }, m.aiHint));
				dialog.append(el("p", { style: MUTED }, `也會把研究主題、關鍵字來源和檢索式記到 PICO 問題卡${m.logOn ? "和檢索日誌（探索）" : ""}。`), status, alert);
				let create = () => ({ action: "create", aiNotes: ai.box.checked });
				bar.append(answer({ action: "back" })("上一步"), cancel, answer({ action: "skip" })("先不建立機器人，只記錄"),
					answer(null, true, create)(!m.botOn ? "打開主題搜尋機器人並建立" : m.exists ? "更新機器人的檢索式" : "建立每日機器人"));
				dialog.append(bar);
				return focus;
			}
			// done
			let ul = el("ul", {});
			for (let l of m.lines || []) ul.append(el("li", {}, l));
			dialog.append(ul, el("p", { style: MUTED }, "AI 只建議了關鍵字；之後的文獻都來自 PubMed，由你勾選匯入。"));
			if (m.bot) bar.append(answer({ action: "run" })("立即搜尋一次"));
			bar.append(answer({ action: "card" })("開啟 PICO 問題卡"), answer({ action: "close" }, true)("關閉"));
			dialog.append(bar);
			return focus;
		};
		return {
			show(view, model) {
				let target = render(view, model);
				if (!dialog.open) {
					try {
						dialog.showModal();
					}
					catch (e) {
						Zotero.logError(e);
					}
				}
				try {
					if (target) target.focus();
				}
				catch (e) {}
				if (view === "busy") return Promise.resolve({ action: "busy" });
				return new Promise((resolve) => {
					pending = resolve;
				});
			},
			close() {
				try {
					dialog.close();
				}
				catch (e) {}
				dialog.remove();
			},
		};
	}

	return {
		FEATURE, TITLE, STEPS, SITES, ELEMENTS, FORMAT_START, FORMAT_END, PROVIDER_SYSTEM, MAX_PER_ELEMENT, MAX_MESH_TERMS, RECENT_DAYS, NEED_COLLECTION, runtime,
		// pure
		promptText, cleanExtracted, termsOf, parseFixed, parseFree, parseAnswer, topicFromAnswer, mergeTerms, addTyped, applyTicks,
		sourceLabel, usedSources, meshTargets, meshMapped, classifyMesh, meshFlag, offered, pickKey, pickedHeadings, buildVocab, buildQuery, mergeVocab,
		botFields, topicRecord, logNotes, logEntry, testView, localDate,
		// Zotero
		providerOf, lookupMesh, testCount, finish, open, htmlUI,
	};
});
