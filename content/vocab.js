/*
 * ZotMax — PICO 檢索詞表 (option pico.vocab inside the PICO feature): the search-term table of the PICO 問題卡.
 *
 * One block per element (P, I, O; P, I and Co for 意義／經驗 cards, which follow PICo): 中文詞, 英文自由詞, MeSH
 * (each heading ticked on its own; its Entry Terms folded under it, each ticked on its own) and CINAHL 主題詞 (MH,
 * typed by the user and 未核對 until the user says it was checked in CINAHL Headings). Where the words come from:
 *   問題卡    the card's own field (splitTerms; Han words → 中文詞, English phrases → 英文自由詞), ticked
 *   我加的    typed here by the user, ticked
 *   MeSH      查 MeSH: NLM's esummary db=mesh, whose ds_meshterms are the heading followed by its Entry Terms
 *             (search-links.js suggestMesh, meshEntryTerms; only while 醫學資料庫搜尋連結 is on), unticked
 *   同義詞    the 概念卡片 alias groups (設定 → 概念卡片 → 同義詞合併) holding a card word, unticked
 *   AI 建議   研究主題精靈 (topic-wizard.js): a word an AI suggested and the user ticked there (unticked by default)
 * Only ticked words go into the three strings (pubmedQuery: MeSH OR [tiab]; cinahlQuery: MH OR TI/AB; zhQuery: the
 * Chinese words and the English free words as written, for 華藝 and 臺灣博碩士論文) and into the methods-chapter
 * keyword table (keywordTable, also in the PICO 表 note). Every word is marked 已在檢索式／還沒用到 against the user's
 * saved queries (search-validation.js savedQueries; else the card's own string).
 *
 * Coach, not ghostwriter: ZotMax 不翻譯 (no word is translated for the user), never derives a CINAHL heading from
 * MeSH, never changes a saved query, and writes a word into the 概念卡片 aliases (pref concepts.aliases, addAliasTerms)
 * only when the user ticks that word in 「把勾選的詞加進概念卡別名…」. No 簡中 column and no CNKI: converting
 * character shapes is not converting usage (proposals #16).
 *
 * Stored as card.vocab in pico.cards (normalizeVocab, capped by CAPS; of the Entry Terms only the ticked ones and the
 * count are kept, the full list is fetched again when the user opens it). Everything down to "the 檢索詞表 section"
 * is pure (Node tests); renderVocab draws the section into the card window (pico.js renderCard).
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), require("./search-links.js"), require("./concepts.js"), globalThis);
	}
	else {
		// concepts.js loads after pico.js: looked up at call time (scope.ZB.concepts)
		(root.ZB = root.ZB || {}).vocab = factory(root.ZB.core, root.ZB.searchLinks, null, root);
	}
})(this, function (core, searchLinks, conceptsModule, scope) {
	const HTML_NS = "http://www.w3.org/1999/xhtml";
	// zh, en: terms per element; mesh: headings per element; entry: ticked Entry Terms kept per heading; entryList: an
	// Entry Terms list shown; cinahl: typed CINAHL headings; term, scope: characters
	const CAPS = { zh: 10, en: 20, mesh: 5, entry: 20, entryList: 60, cinahl: 5, term: 120, scope: 120 };
	// ai: a word an AI suggested in 研究主題精靈 (topic-wizard.js), kept only once the user ticked it there
	const SRC_LABELS = { card: "問題卡", mine: "我加的", mesh: "MeSH", entry: "Entry Term", alias: "同義詞", tag: "文獻標籤", ai: "AI 建議" };
	const ELEMENT_KEYS = ["p", "i", "c", "o"];
	const DEFAULT_LABELS = { p: "P 族群", i: "I 介入", c: "C 對照", o: "O 結果" };
	const MEANING_LABELS = { p: "P 對象", i: "I 關注的現象", c: "Co 情境", o: "O 結果" };
	const NAER_HOME = "https://terms.naer.edu.tw/";
	const NOT_REPORTED_RE = /^(?:n\/?a|null|none|nil|未報告|未提及|不適用|無|沒有)$/i;
	const TABLE_TITLE = "檢索詞表（方法章用）";
	const TABLE_HEAD = ["要素", "中文關鍵字", "英文關鍵字（自由詞）", "MeSH 主題詞", "CINAHL 主題詞"];
	const SOURCE_LINE = "MeSH 主題詞與 Entry Terms 取自美國國家醫學圖書館（NLM）MeSH；其餘詞由研究者提供。";
	const NAER_LINE = `中文譯名可到國家教育研究院[樂詞網](${NAER_HOME})查證。`;
	const UNVERIFIED = "（未核對）";

	// ---------- words (pure) ----------

	function oneLine(s) {
		return String(s === null || s === undefined ? "" : s).replace(/\s+/g, " ").trim();
	}

	// A term as stored: one line, no double quotes (they would break the query's own quoting), at most CAPS.term
	function cleanTerm(s) {
		return oneLine(String(s === null || s === undefined ? "" : s).normalize("NFKC").replace(/["“”]/g, " ")).slice(0, CAPS.term).trim();
	}

	/** One field's terms, the same rules as pico.js terms(): split at commas, slashes and and/or; brackets, quotes and placeholders dropped. */
	function splitTerms(value) {
		let s = String(value === null || value === undefined ? "" : value).normalize("NFKC").replace(/[`"“”「」『』()（）[\]【】{}]/g, " ");
		let parts = s.split(/\s*(?:[、，,;；／/|\n]|\s(?:and|or|vs\.?|versus)\s)\s*/i)
			.map(t => t.replace(/\s+/g, " ").trim())
			.filter(t => t.length >= 2 && !NOT_REPORTED_RE.test(t));
		return [...new Set(parts)];
	}

	function hasHan(s) {
		return /[㐀-鿿豈-﫿]/.test(String(s || ""));
	}

	/** The comparison key: NFKC, lower case, spaces, hyphens and underscores as one space. */
	function termKey(s) {
		return String(s === null || s === undefined ? "" : s).normalize("NFKC").toLowerCase().replace(/[\s\-‐-―_]+/g, " ").trim();
	}

	function englishPhrases(term) {
		if (searchLinks && searchLinks.englishPhrases) return searchLinks.englishPhrases(term);
		let out = [];
		for (let m of String(term).matchAll(/[A-Za-z][A-Za-z0-9'’-]*(?:\s+[A-Za-z0-9][A-Za-z0-9'’-]*)*/g)) {
			let p = m[0].trim();
			if (p.length >= 3 || /^[A-Z]{2,}$/.test(p)) out.push(p);
		}
		return out;
	}

	/** The elements of a card: P, I, O; P, I and Co (stored as c) for 意義／經驗. */
	function keysFor(card) {
		return card && card.type === "meaning" ? ["p", "i", "c"] : ["p", "i", "o"];
	}

	/**
	 * The element names the table and the skipped lines use: 「P 族群」. labels: pico.js fieldLabels(card)
	 * (「族群（P）」 → 「P 族群」); without them, the defaults for the card's type.
	 */
	function elementLabels(card, labels) {
		let out = Object.assign({}, card && card.type === "meaning" ? MEANING_LABELS : DEFAULT_LABELS);
		for (let k of ELEMENT_KEYS) {
			let m = labels && /^(.+?)（([A-Za-z]+)）$/.exec(oneLine(labels[k]));
			if (m) out[k] = `${m[2]} ${m[1]}`;
		}
		return out;
	}

	// ---------- the stored shape (pure) ----------

	function emptyElement() {
		return { zh: [], en: [], mesh: [], cinahl: [] };
	}

	function clone(v) {
		return v ? JSON.parse(JSON.stringify(v)) : v;
	}

	/** A Term from stored data or a string: { t, src, on }; null when empty. Unknown src → "mine". */
	function normalizeTerm(raw, fallbackSrc = "mine") {
		if (typeof raw === "string") raw = { t: raw };
		if (!raw || typeof raw !== "object") return null;
		let t = cleanTerm(raw.t);
		if (!t) return null;
		let src = Object.prototype.hasOwnProperty.call(SRC_LABELS, raw.src) ? raw.src : fallbackSrc;
		let on = typeof raw.on === "boolean" ? raw.on : (src === "card" || src === "mine");
		return { t, src, on };
	}

	// Push unless the list has the term already (by termKey) or is full; true when pushed
	function addTo(list, term, cap) {
		if (!term || list.length >= cap || list.some(x => termKey(x.t) === termKey(term.t))) return false;
		list.push(term);
		return true;
	}

	function termList(raw, cap, fallbackSrc) {
		let out = [];
		for (let r of Array.isArray(raw) ? raw : []) addTo(out, normalizeTerm(r, fallbackSrc), cap);
		return out;
	}

	function normalizeElement(raw) {
		let e = emptyElement();
		if (!raw || typeof raw !== "object") return e;
		e.zh = termList(raw.zh, CAPS.zh);
		e.en = termList(raw.en, CAPS.en);
		let seen = new Set();
		for (let h of Array.isArray(raw.mesh) ? raw.mesh : []) {
			let heading = h && typeof h === "object" ? cleanTerm(h.heading) : "";
			if (!heading || seen.has(termKey(heading)) || e.mesh.length >= CAPS.mesh) continue;
			seen.add(termKey(heading));
			// Only the ticked Entry Terms are kept
			let entry = termList(h.entry, CAPS.entry, "entry").filter(t => t.on).map(t => ({ t: t.t, src: "entry", on: true }));
			let count = Number.parseInt(h.entryCount, 10);
			e.mesh.push({
				heading,
				ui: /^D\d+$/.test(String(h.ui || "")) ? String(h.ui) : "",
				uid: /^\d+$/.test(String(h.uid || "")) ? String(h.uid) : "",
				on: h.on === true,
				entryCount: Math.min(CAPS.entryList, Math.max(Number.isFinite(count) && count > 0 ? count : 0, entry.length)),
				entry,
			});
		}
		let cseen = new Set();
		for (let c of Array.isArray(raw.cinahl) ? raw.cinahl : []) {
			let t = typeof c === "string" ? cleanTerm(c) : (c && typeof c === "object" ? cleanTerm(c.t) : "");
			if (!t || cseen.has(termKey(t)) || e.cinahl.length >= CAPS.cinahl) continue;
			cseen.add(termKey(t));
			e.cinahl.push({ t, on: !(c && typeof c === "object" && c.on === false), verified: !!(c && typeof c === "object" && c.verified === true) });
		}
		return e;
	}

	function elementHasTerms(e) {
		return !!e && (e.zh.length + e.en.length + e.mesh.length + e.cinahl.length) > 0;
	}

	function elementOf(vocab, key) {
		let e = vocab && vocab[key];
		return e && Array.isArray(e.zh) && Array.isArray(e.en) && Array.isArray(e.mesh) && Array.isArray(e.cinahl) ? e : normalizeElement(e);
	}

	/**
	 * A vocab from stored JSON or the window: each element's lists capped (CAPS), duplicates (termKey) dropped,
	 * unknown sources → "mine", empty elements left out. null when no element has a term, so a card without one keeps
	 * its 0.40.0 shape.
	 */
	function normalizeVocab(raw) {
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
		let out = {};
		for (let k of ELEMENT_KEYS) {
			if (!raw[k]) continue;
			let e = normalizeElement(raw[k]);
			if (elementHasTerms(e)) out[k] = e;
		}
		if (!Object.keys(out).length) return null;
		if (typeof raw.updatedAt === "string" && raw.updatedAt && !Number.isNaN(Date.parse(raw.updatedAt))) out.updatedAt = raw.updatedAt;
		return out;
	}

	/** The same terms and ticks (updatedAt aside). */
	function sameVocab(a, b) {
		let strip = (v) => {
			let n = normalizeVocab(v);
			if (n) delete n.updatedAt;
			return JSON.stringify(n);
		};
		return strip(a) === strip(b);
	}

	// ---------- seeds: the card's words and the alias groups (pure) ----------

	/**
	 * The words the card itself gives, per element: Han words → zh, English phrases (search-links.js englishPhrases)
	 * → en, both src card and ticked (「65 歲以上住院病人 older inpatients」 → 「65 歲以上住院病人」 and 「older inpatients」).
	 * Then for every zh/en word, the alias groups (concepts.parseAliases(...).groups: { name, names }) holding it
	 * (termKey equality) add their other names (Han → zh, else en), src alias and unticked. ZotMax 不翻譯: the alias
	 * names are the user's own list.
	 */
	function seedVocab(card, opts = {}) {
		let groups = Array.isArray(opts.aliasGroups) ? opts.aliasGroups : [];
		let v = {};
		for (let k of keysFor(card)) {
			let e = emptyElement();
			for (let term of splitTerms(card && card[k])) {
				let en = englishPhrases(term);
				if (hasHan(term)) {
					let rest = term;
					for (let p of en) rest = rest.split(p).join(" ");
					rest = cleanTerm(rest);
					if (hasHan(rest)) addTo(e.zh, { t: rest, src: "card", on: true }, CAPS.zh);
				}
				for (let p of en) addTo(e.en, { t: cleanTerm(p), src: "card", on: true }, CAPS.en);
			}
			for (let t of [...e.zh, ...e.en]) {
				let key = termKey(t.t);
				for (let g of groups) {
					let names = g && Array.isArray(g.names) ? g.names : [];
					if (!names.some(n => termKey(n) === key)) continue;
					for (let n of names) {
						let name = cleanTerm(n);
						if (!name || termKey(name) === key) continue;
						if (hasHan(name)) addTo(e.zh, { t: name, src: "alias", on: false }, CAPS.zh);
						else addTo(e.en, { t: name, src: "alias", on: false }, CAPS.en);
					}
				}
			}
			if (elementHasTerms(e)) v[k] = e;
		}
		return v;
	}

	/** Adds the seed's zh/en terms the vocab lacks (by termKey), at the end; never removes a term or changes a tick. */
	function mergeSeed(vocab, seed) {
		let out = clone(vocab) || {};
		for (let k of ELEMENT_KEYS) {
			let s = seed && seed[k];
			if (!s) continue;
			let e = out[k] = elementOf(out, k);
			for (let kind of ["zh", "en"]) for (let t of s[kind] || []) addTo(e[kind], Object.assign({}, t), CAPS[kind]);
		}
		return out;
	}

	/**
	 * While the card window is open, a P/I/O field edit: for each of `keys`, the 問題卡 words follow the field (a word
	 * taken out of the field leaves the list, the others keep their tick), then mergeSeed adds what is new. The words
	 * from the user, MeSH and the aliases stay.
	 */
	function syncSeed(vocab, seed, keys) {
		let out = clone(vocab) || {};
		for (let k of keys || ELEMENT_KEYS) {
			if (!out[k]) continue;
			let s = (seed && seed[k]) || emptyElement();
			let e = out[k] = elementOf(out, k);
			for (let kind of ["zh", "en"]) {
				let keep = new Set((s[kind] || []).filter(t => t.src === "card").map(t => termKey(t.t)));
				e[kind] = e[kind].filter(t => t.src !== "card" || keep.has(termKey(t.t)));
			}
		}
		let only = {};
		for (let k of keys || ELEMENT_KEYS) if (seed && seed[k]) only[k] = seed[k];
		return mergeSeed(out, only);
	}

	// ---------- edits (pure; each returns a new vocab) ----------

	/** Adds (or ticks again) a word the user typed: kind zh, en or cinahl (CINAHL: ticked, 未核對). */
	function withTerm(vocab, key, kind, text, src = "mine") {
		let out = clone(vocab) || {};
		let e = out[key] = elementOf(out, key);
		let t = cleanTerm(text);
		if (!t) return out;
		if (kind === "cinahl") {
			let found = e.cinahl.find(c => termKey(c.t) === termKey(t));
			if (found) found.on = true;
			else if (e.cinahl.length < CAPS.cinahl) e.cinahl.push({ t, on: true, verified: false });
			return out;
		}
		if (kind !== "zh" && kind !== "en") return out;
		let found = e[kind].find(x => termKey(x.t) === termKey(t));
		if (found) found.on = true;
		else addTo(e[kind], { t, src: Object.prototype.hasOwnProperty.call(SRC_LABELS, src) ? src : "mine", on: true }, CAPS[kind]);
		return out;
	}

	/** Ticks or unticks one zh / en / mesh / cinahl entry by its index. */
	function toggle(vocab, key, kind, index, on) {
		let out = clone(vocab) || {};
		let e = out[key] = elementOf(out, key);
		let list = e[kind];
		if (Array.isArray(list) && list[index]) list[index].on = !!on;
		return out;
	}

	/** A CINAHL heading marked as checked in CINAHL Headings (or not). */
	function setVerified(vocab, key, index, verified) {
		let out = clone(vocab) || {};
		let e = out[key] = elementOf(out, key);
		if (e.cinahl[index]) e.cinahl[index].verified = !!verified;
		return out;
	}

	/** Takes out a word (the UI offers it only for the user's own words and the CINAHL headings). */
	function removeTerm(vocab, key, kind, index) {
		let out = clone(vocab) || {};
		let e = out[key] = elementOf(out, key);
		if (Array.isArray(e[kind])) e[kind].splice(index, 1);
		return out;
	}

	/** Ticks an Entry Term of the heading at meshIndex (kept), or unticks it (dropped: only the ticked ones are kept). */
	function toggleEntry(vocab, key, meshIndex, term, on) {
		let out = clone(vocab) || {};
		let e = out[key] = elementOf(out, key);
		let h = e.mesh[meshIndex];
		let t = cleanTerm(term);
		if (!h || !t) return out;
		h.entry = h.entry.filter(x => termKey(x.t) !== termKey(t));
		if (on) addTo(h.entry, { t, src: "entry", on: true }, CAPS.entry);
		h.entryCount = Math.max(h.entryCount || 0, h.entry.length);
		return out;
	}

	/**
	 * 查 MeSH's result (search-links.js suggestMesh blocks: [{ concept, headings: [{ uid, ui, heading, scopeNote,
	 * entryTerms }] }], or { blocks }): new headings are appended unticked with their Entry Terms count; headings
	 * already there keep their tick and ticked Entry Terms. At most CAPS.mesh per element.
	 */
	function applyMesh(vocab, key, blocks) {
		let out = clone(vocab) || {};
		let e = out[key] = elementOf(out, key);
		let list = Array.isArray(blocks) ? blocks : ((blocks && blocks.blocks) || []);
		for (let b of list) {
			for (let h of (b && b.headings) || []) {
				let heading = cleanTerm(h && h.heading);
				if (!heading) continue;
				let ui = /^D\d+$/.test(String(h.ui || "")) ? String(h.ui) : "";
				let uid = /^\d+$/.test(String(h.uid || "")) ? String(h.uid) : "";
				let count = Array.isArray(h.entryTerms) ? Math.min(CAPS.entryList, h.entryTerms.length) : null;
				let found = e.mesh.find(x => (ui && x.ui === ui) || termKey(x.heading) === termKey(heading));
				if (found) {
					if (count !== null) found.entryCount = Math.max(count, found.entry.length);
					if (!found.uid) found.uid = uid;
					if (!found.ui) found.ui = ui;
					continue;
				}
				if (e.mesh.length >= CAPS.mesh) continue;
				e.mesh.push({ heading, ui, uid, on: false, entryCount: count || 0, entry: [] });
			}
		}
		return out;
	}

	// ---------- the strings (pure) ----------

	function ticked(list) {
		return (list || []).filter(x => x && x.on);
	}

	/**
	 * A free word as a query term: quoted when it has a space, a hyphen or any other mark that is not part of a plain
	 * word (brackets, slashes, commas… would break the string's own brackets), or is itself AND, OR or NOT; a single
	 * word with * (or an apostrophe) stays unquoted.
	 */
	function freeWord(t) {
		let s = oneLine(t).replace(/"/g, "");
		return /[^\p{L}\p{N}*'’]/u.test(s) || /^(?:and|or|not)$/i.test(s) ? `"${s}"` : s;
	}

	// The element's ticked English parts: MeSH headings, and the free words (its English words, then the ticked
	// Entry Terms of every heading), each once
	function englishParts(e) {
		let free = [];
		let seen = new Set();
		for (let t of [...ticked(e.en), ...e.mesh.flatMap(h => ticked(h.entry))]) {
			let k = termKey(t.t);
			if (!k || seen.has(k)) continue;
			seen.add(k);
			free.push(t.t);
		}
		return { headings: ticked(e.mesh), free };
	}

	function labelOf(labels, key) {
		return (labels && labels[key]) || DEFAULT_LABELS[key] || key.toUpperCase();
	}

	/**
	 * PubMed: per element its ticked parts ("<heading>"[Mesh], then each ticked English word and Entry Term as
	 * <t>[tiab]) OR-joined in (…), the elements AND-joined. An element with words but no ticked English part is left
	 * out and named in `skipped`. opts.labels: elementLabels(...). Returns { query, skipped }.
	 */
	function pubmedQuery(vocab, keys, opts = {}) {
		let blocks = [];
		let skipped = [];
		for (let k of keys || ELEMENT_KEYS) {
			let e = elementOf(vocab, k);
			let { headings, free } = englishParts(e);
			let parts = [...headings.map(h => `"${h.heading}"[Mesh]`), ...free.map(t => `${freeWord(t)}[tiab]`)];
			if (parts.length) blocks.push(`(${parts.join(" OR ")})`);
			else if (elementHasTerms(e)) skipped.push(labelOf(opts.labels, k));
		}
		return { query: blocks.join(" AND "), skipped };
	}

	/**
	 * CINAHL: per element (MH "<t>+" OR … OR TI (<free>) OR AB (<free>)) with the ticked CINAHL headings the user typed
	 * and the ticked English words and Entry Terms (quoted like PubMed); never a heading derived from MeSH. Returns
	 * { query, unverified: [the ticked headings not yet checked], skipped }.
	 */
	function cinahlQuery(vocab, keys, opts = {}) {
		let blocks = [];
		let skipped = [];
		let unverified = [];
		for (let k of keys || ELEMENT_KEYS) {
			let e = elementOf(vocab, k);
			let mh = ticked(e.cinahl);
			let free = englishParts(e).free.map(freeWord);
			let parts = mh.map(c => `MH "${c.t.replace(/\+\s*$/, "").trim()}+"`);
			if (free.length) {
				let f = free.join(" OR ");
				parts.push(`TI (${f})`, `AB (${f})`);
			}
			for (let c of mh) if (!c.verified) unverified.push(c.t);
			if (parts.length) blocks.push(`(${parts.join(" OR ")})`);
			else if (elementHasTerms(e)) skipped.push(labelOf(opts.labels, k));
		}
		return { query: blocks.join(" AND "), unverified, skipped };
	}

	/**
	 * 華藝線上圖書館 and 臺灣博碩士論文: per element (<zh1> OR <zh2> OR "<en1>" …) — the ticked Chinese words as written,
	 * then the ticked English words quoted (not Entry Terms, not MeSH); the elements AND-joined. Returns { query, skipped }.
	 */
	function zhQuery(vocab, keys, opts = {}) {
		let blocks = [];
		let skipped = [];
		for (let k of keys || ELEMENT_KEYS) {
			let e = elementOf(vocab, k);
			// A Chinese word with brackets is quoted, so it cannot open or close the string's own brackets
			let parts = [...ticked(e.zh).map(t => (/[()[\]{}]/.test(t.t) ? `"${t.t}"` : t.t)), ...ticked(e.en).map(t => `"${t.t.replace(/"/g, "")}"`)];
			if (parts.length) blocks.push(`(${[...new Set(parts)].join(" OR ")})`);
			else if (elementHasTerms(e)) skipped.push(labelOf(opts.labels, k));
		}
		return { query: blocks.join(" AND "), skipped };
	}

	// Both sides of the 已在檢索式 check: NFKC, lower case, field tags ([tiab], [Mesh]…), quotes and * removed,
	// spaces and hyphens as one space
	function queryText(s) {
		return String(s === null || s === undefined ? "" : s).normalize("NFKC").toLowerCase()
			.replace(/\[[^\]]*\]/g, " ").replace(/["“”*]/g, "").replace(/[\s\-‐-―_]+/g, " ").trim();
	}

	function escapeRe(s) {
		return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	}

	/**
	 * Whether a word is in one of the queries: "used" (a whole-phrase match after queryText on both sides; a MeSH
	 * heading in "<heading>"[mh] counts), "unused", or "" without any query. queries: strings or { query }.
	 */
	function termStatus(t, queries) {
		let list = (Array.isArray(queries) ? queries : [queries])
			.map(q => (typeof q === "string" ? q : (q && q.query) || "")).filter(q => q.trim());
		if (!list.length) return "";
		let needle = queryText(t);
		if (!needle) return "";
		// Word edges as in search-validation.js termInQuery: any letter or digit (Chinese too) continues a word
		let re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(needle)}(?![\\p{L}\\p{N}])`, "u");
		return list.some(q => re.test(queryText(q))) ? "used" : "unused";
	}

	/** 樂詞網 (國家教育研究院) search for one term: the title field, AND. (?q= is ignored by the site.) */
	function naerURL(term) {
		return `https://terms.naer.edu.tw/search/?query_term=${encodeURIComponent(oneLine(term))}&query_field=title&query_op=and`;
	}

	// ---------- the methods-chapter keyword table (pure) ----------

	// The ticked words per element, for the table: rows only for elements with a ticked word
	function tableRows(card, opts = {}) {
		let v = card && card.vocab;
		if (!v) return [];
		let labels = elementLabels(card, opts.labels);
		let rows = [];
		for (let k of keysFor(card)) {
			let e = elementOf(v, k);
			let zh = ticked(e.zh).map(t => t.t);
			let en = englishParts(e).free;
			let mesh = ticked(e.mesh).map(h => h.heading);
			let cinahl = ticked(e.cinahl).map(c => (c.verified ? c.t : `${c.t}${UNVERIFIED}`));
			if (!zh.length && !en.length && !mesh.length && !cinahl.length) continue;
			rows.push({ key: k, label: labels[k], zh, en, mesh, cinahl });
		}
		return rows;
	}

	function joined(list) {
		return list.length ? list.join("、") : "—";
	}

	function mdCell(s) {
		return oneLine(s).replace(/\|/g, "\\|");
	}

	/**
	 * `## 檢索詞表（方法章用）`, a table of the ticked words (要素 | 中文關鍵字 | 英文關鍵字（自由詞） | MeSH 主題詞 |
	 * CINAHL 主題詞 | 查證: 樂詞網 for the first Chinese word), unchecked CINAHL headings marked 「（未核對）」, and where
	 * the words come from. "" when nothing is ticked. card: a card with .vocab; opts.labels: pico.js fieldLabels(card).
	 */
	function keywordTable(card, opts = {}) {
		let rows = tableRows(card, opts);
		if (!rows.length) return "";
		let head = [...TABLE_HEAD, "查證"];
		let lines = [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`];
		for (let r of rows) {
			// Parentheses would end the Markdown link early
			let check = r.zh.length ? `[樂詞網](${naerURL(r.zh[0]).replace(/\(/g, "%28").replace(/\)/g, "%29")})` : "—";
			lines.push(`| ${[r.label, joined(r.zh), joined(r.en), joined(r.mesh), joined(r.cinahl)].map(mdCell).join(" | ")} | ${check} |`);
		}
		return [`## ${TABLE_TITLE}`, lines.join("\n"), SOURCE_LINE, NAER_LINE].join("\n\n");
	}

	function escapeHTML(s) {
		return String(s === null || s === undefined ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
	}

	/** 「複製關鍵字表（Word）」: the same columns as HTML (no links, no 查證), and the source line; "" when nothing is ticked. */
	function keywordTableHTML(card, opts = {}) {
		let rows = tableRows(card, opts);
		if (!rows.length) return "";
		return "<table border=\"1\" cellpadding=\"4\" cellspacing=\"0\"><tr>" + TABLE_HEAD.map(h => `<th>${escapeHTML(h)}</th>`).join("") + "</tr>"
			+ rows.map(r => "<tr>" + [r.label, joined(r.zh), joined(r.en), joined(r.mesh), joined(r.cinahl)].map(v => `<td>${escapeHTML(v)}</td>`).join("") + "</tr>").join("")
			+ `</table>\n<p>${escapeHTML(SOURCE_LINE)}</p>`;
	}

	/** Its plain-text side: tab-separated rows. */
	function keywordTableTSV(card, opts = {}) {
		let rows = tableRows(card, opts);
		if (!rows.length) return "";
		return [TABLE_HEAD, ...rows.map(r => [r.label, joined(r.zh), joined(r.en), joined(r.mesh), joined(r.cinahl)])]
			.map(l => l.map(v => oneLine(v).replace(/\t/g, " ")).join("\t")).join("\n");
	}

	// ---------- the 概念卡片 aliases (pure) ----------

	function cleanName(s) {
		return String(s === null || s === undefined ? "" : s).normalize("NFKC").replace(/\s+/g, " ").trim();
	}

	function aliasKey(s) {
		let c = conceptsModule || (scope && scope.ZB && scope.ZB.concepts);
		return c && c.conceptKey ? c.conceptKey(s) : termKey(cleanName(s));
	}

	/**
	 * Adds the names the user ticked to the alias group holding `anchor` in the pref concepts.aliases text (one group
	 * a line, `跌倒 = Accidental Falls = falls`, as concepts.parseAliases reads it): the group's line gets ` = name` for
	 * each name it lacks; a name that already belongs to another group is skipped and reported; with no group a new
	 * line `anchor = n1 = n2` is appended. Comments, blank lines and every other line stay byte-for-byte; nothing is
	 * removed. Returns { text, added: [names], skipped: [{ name, group }], group }.
	 */
	function addAliasTerms(text, anchor, names) {
		let src = String(text === null || text === undefined ? "" : text);
		let anchorName = cleanName(anchor).replace(/=/g, " ").trim();
		let parts = src.split(/(\r?\n)/);
		let groups = [];
		for (let i = 0; i < parts.length; i += 2) {
			let line = parts[i].normalize("NFKC").trim();
			if (!line || line.startsWith("#") || line.startsWith("//")) continue;
			let ns = [...new Set(line.split("=").map(cleanName).filter(Boolean))];
			if (ns.length < 2) continue;
			groups.push({ index: i, name: ns[0], keys: new Set(ns.map(aliasKey)) });
		}
		let ak = aliasKey(anchorName);
		let home = ak ? groups.find(g => g.keys.has(ak)) || null : null;
		let added = [];
		let skipped = [];
		let seen = new Set(home ? home.keys : [ak]);
		for (let raw of Array.isArray(names) ? names : []) {
			let n = cleanName(raw).replace(/=/g, " ").replace(/\s+/g, " ").trim();
			let k = aliasKey(n);
			if (!k || seen.has(k)) continue;
			let other = groups.find(g => g !== home && g.keys.has(k));
			if (other) {
				skipped.push({ name: n, group: other.name });
				continue;
			}
			seen.add(k);
			added.push(n);
		}
		let group = home ? home.name : anchorName;
		if (!added.length || !anchorName) return { text: src, added: anchorName ? added : [], skipped, group };
		if (home) {
			parts[home.index] = parts[home.index].replace(/\s+$/, "") + added.map(n => ` = ${n}`).join("");
			return { text: parts.join(""), added, skipped, group };
		}
		let line = [anchorName, ...added].join(" = ");
		let eol = /\r\n/.test(src) ? "\r\n" : "\n";
		return { text: !src ? line : (/\n$/.test(src) ? src + line : src + eol + line), added, skipped, group };
	}

	/** The line after 「加入別名」: what was added to which group, what was not and why. */
	function aliasResultText(r) {
		let out = [];
		if (r.added && r.added.length) out.push(`已把 ${r.added.length} 個詞加到「${r.group}」那一組`);
		for (let s of r.skipped || []) out.push(`${s.name} 已經在「${s.group}」那一組，沒有加`);
		if (!out.length) return `勾選的詞已經在「${r.group}」那一組，沒有變更。`;
		return out.join("；") + "。" + (r.added && r.added.length ? "概念卡片下次更新時會用到。" : "");
	}

	// ---------- the 檢索詞表 section (DOM) ----------

	let idCounter = 0;

	/**
	 * Draw the 檢索詞表 into `root` (a section of the card window). state: { card, vocab (mergeSeed of the stored one
	 * and seedVocab), labels (pico.js fieldLabels), search (醫學資料庫搜尋連結 on: 查 MeSH and the database buttons),
	 * concepts (概念卡片 on: the alias button), queries: [{ label, query, card? }] (card: the card's own string, used
	 * when nothing is saved), targets: { pubmed, airiti, ndltd } (query → a search-links.js target, or null) }.
	 * handlers: { meshLookup(terms) → Promise<blocks>, entryTerms(uid) → Promise<[t]>, copy(text), copyHTML(html,
	 * plain), open(target), addAliases(anchor, names) → Promise<addAliasTerms result>, onChange(), now() }.
	 * Returns { read() (normalizeVocab; null when empty), update({ card, labels, queries, seed }), root }.
	 */
	function renderVocab(doc, root, state, handlers = {}) {
		let el = (tag, attrs, content) => {
			let e = doc.createElementNS(HTML_NS, tag);
			for (let [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
			if (content !== undefined) e.textContent = content;
			return e;
		};
		let id = name => `zb-vc-${name}-${++idCounter}`;
		let st = {
			card: state.card || {},
			labels: state.labels || null,
			search: !!state.search,
			concepts: !!state.concepts,
			queries: Array.isArray(state.queries) ? state.queries : [],
			targets: state.targets || {},
		};
		let vocab = clone(state.vocab) || {};
		let keys = keysFor(st.card);
		let dirty = false;
		// What 查 MeSH and opened Entry Terms brought this session: uid → Entry Terms, uid → scope note
		let memory = { entry: new Map(), scope: new Map(), pending: new Set() };
		let blocks = {};

		root.replaceChildren();
		root.classList.add("zb-vc");
		let h2ID = "zb-vc-h";
		root.setAttribute("aria-labelledby", h2ID);
		root.append(
			el("h2", { class: "zb-cl-item-title", id: h2ID }, "檢索詞表"),
			el("p", { class: "zb-cl-why zb-vc-lead" }, "把 P、I、O 各自的同義詞排成表：中文詞、英文自由詞、MeSH 和 CINAHL 主題詞。詞來自美國國家醫學圖書館（MeSH）或你自己；你勾選的才會進檢索式。ZotMax 不翻譯，也不從 MeSH 猜 CINAHL 主題詞。"),
		);
		let usage = el("p", { class: "zb-cl-why zb-vc-usage" });
		let status = el("p", { class: "zb-vc-status", role: "status", "aria-live": "polite" });
		let elementsBox = el("div", { class: "zb-vc-elements" });
		root.append(usage, elementsBox, status);

		// 檢索式（只用你勾選的詞）
		let qHead = el("h3", { class: "zb-vc-h3", id: id("queries") }, "檢索式（只用你勾選的詞）");
		let queryBlock = (name, label) => {
			let box = el("div", { class: "zb-vc-query", "data-zb-vocab-query": name });
			let labelEl = el("p", { class: "zb-pc-label", id: id(`q-${name}`) }, label);
			let text = el("p", { class: "zb-pc-query", "aria-labelledby": labelEl.id });
			let row = el("div", { class: "zb-pc-links" });
			let copy = el("button", { type: "button", class: "zb-vc-copy", "aria-label": `複製 ${label} 檢索式` }, "複製");
			copy.addEventListener("click", () => {
				if (box.dataset.zbQuery && handlers.copy) handlers.copy(box.dataset.zbQuery);
			});
			row.append(copy);
			box.append(labelEl, text, row);
			return { box, text, row, copy };
		};
		let pubmedBox = queryBlock("pubmed", "PubMed");
		let pubmedOpen = el("button", { type: "button", class: "zb-vc-open", "data-zb-open": "pubmed" }, "在 PubMed 開啟");
		pubmedOpen.addEventListener("click", () => openTarget("pubmed", pubmedBox.box.dataset.zbQuery));
		pubmedBox.row.append(pubmedOpen);
		let cinahlBox = queryBlock("cinahl", "CINAHL");
		let cinahlNote = el("p", { class: "zb-cl-why zb-vc-unverified" });
		cinahlBox.box.append(cinahlNote);
		let zhBox = queryBlock("zh", "華藝線上圖書館、臺灣博碩士論文");
		let airitiOpen = el("button", { type: "button", class: "zb-vc-open", "data-zb-open": "airiti" }, "開啟華藝（複製檢索式）");
		let ndltdOpen = el("button", { type: "button", class: "zb-vc-open", "data-zb-open": "ndltd" }, "開啟臺灣博碩士論文（複製檢索式）");
		airitiOpen.addEventListener("click", () => openTarget("airiti", zhBox.box.dataset.zbQuery));
		ndltdOpen.addEventListener("click", () => openTarget("ndltd", zhBox.box.dataset.zbQuery));
		zhBox.row.append(airitiOpen, ndltdOpen);
		zhBox.box.append(el("p", { class: "zb-cl-why" }, "華藝和臺灣博碩士論文的欄位與布林語法和 PubMed 不同，貼上後請依網站的進階檢索調整。"));
		let skippedBox = el("div", { class: "zb-vc-skipped" });
		root.append(qHead, pubmedBox.box, cinahlBox.box, zhBox.box, skippedBox);

		// 方法章關鍵字表
		let tHead = el("h3", { class: "zb-vc-h3" }, "方法章關鍵字表");
		let tRow = el("div", { class: "zb-pc-links" });
		let copyWord = el("button", { type: "button", class: "zb-vc-table-word" }, "複製關鍵字表（Word）");
		let copyMd = el("button", { type: "button", class: "zb-vc-table-md" }, "複製成 Markdown");
		let tHint = el("p", { class: "zb-cl-why" });
		tRow.append(copyWord, copyMd);
		root.append(tHead, tRow, tHint);
		copyWord.addEventListener("click", () => {
			let card = tableCard();
			let html = keywordTableHTML(card, { labels: st.labels });
			if (html && handlers.copyHTML) handlers.copyHTML(html, keywordTableTSV(card, { labels: st.labels }));
			say("已複製關鍵字表，可以直接貼進 Word。");
		});
		copyMd.addEventListener("click", () => {
			let md = keywordTable(tableCard(), { labels: st.labels });
			if (md && handlers.copy) handlers.copy(md);
			say("已複製關鍵字表（Markdown）。");
		});

		function tableCard() {
			return Object.assign({}, st.card, { vocab });
		}

		function say(text) {
			status.textContent = text;
		}

		function changed() {
			dirty = true;
			refresh();
			if (handlers.onChange) handlers.onChange();
		}

		function openTarget(name, query) {
			let build = st.targets && st.targets[name];
			if (!query || typeof build !== "function" || !handlers.open) return;
			let t = build(query);
			if (t) handlers.open(t);
		}

		function labels() {
			return elementLabels(st.card, st.labels);
		}

		function summaryText(k) {
			let field = oneLine(st.card && st.card[k]);
			return `${labels()[k]}：${field || "（空白）"}`;
		}

		function queryStrings() {
			return st.queries.map(q => (q && q.query) || "").filter(q => q.trim());
		}

		function markText(t) {
			let s = termStatus(t, queryStrings());
			return [s, s === "used" ? "已在檢索式" : s === "unused" ? "還沒用到" : ""];
		}

		// ----- one element -----

		function drawElements() {
			elementsBox.replaceChildren();
			blocks = {};
			for (let k of keys) {
				let details = el("details", { class: "zb-vc-element", "data-zb-vocab": k, open: "" });
				let summary = el("summary", { class: "zb-pc-label" }, summaryText(k));
				details.append(summary);
				let b = { details, summary, lists: {}, inputs: {} };
				blocks[k] = b;
				for (let kind of ["zh", "en"]) details.append(termRow(k, kind));
				details.append(meshRow(k), cinahlRow(k));
				if (st.concepts) {
					let alias = el("button", { type: "button", class: "zb-vc-alias" }, "把勾選的詞加進概念卡別名…");
					alias.addEventListener("click", () => openAliasDialog(k, alias));
					let row = el("div", { class: "zb-pc-links zb-vc-alias-row" });
					row.append(alias);
					details.append(row);
					b.alias = alias;
				}
				elementsBox.append(details);
				drawTerms(k, "zh");
				drawTerms(k, "en");
				drawMesh(k);
				drawCinahl(k);
			}
		}

		// An input with 加入 (Enter works too) that adds a word the user typed
		function addBox(k, kind, placeholder, labelID) {
			let wrap = el("div", { class: "zb-vc-add" });
			let input = el("input", { type: "text", placeholder, "aria-labelledby": labelID, "data-zb-add": kind });
			let button = el("button", { type: "button" }, "加入");
			let add = () => {
				let t = cleanTerm(input.value);
				if (!t) return;
				let e = elementOf(vocab, k);
				let list = kind === "cinahl" ? e.cinahl : e[kind];
				let had = list.some(x => termKey(x.t) === termKey(t));
				if (!had && list.length >= CAPS[kind]) {
					say(`這一欄最多 ${CAPS[kind]} 個詞，已經滿了；可以移除你自己加、不再用的詞（× 按鈕）再加。`);
					return;
				}
				vocab = withTerm(vocab, k, kind, t);
				input.value = "";
				if (kind === "cinahl") drawCinahl(k);
				else drawTerms(k, kind);
				say(had ? `「${t}」已經在表裡，已勾選。` : `已加入「${t}」。`);
				changed();
				try {
					input.focus();
				}
				catch (e) {}
			};
			button.addEventListener("click", add);
			input.addEventListener("keydown", (ev) => {
				if (ev.key === "Enter") {
					ev.preventDefault();
					add();
				}
			});
			wrap.append(input, button);
			blocks[k].inputs[kind] = input;
			return wrap;
		}

		function termRow(k, kind) {
			let row = el("div", { class: "zb-vc-row", "data-zb-kind": kind, role: "group" });
			let labelEl = el("p", { class: "zb-pc-label zb-vc-row-label", id: id(`${k}-${kind}`) }, kind === "zh" ? "中文詞" : "英文自由詞");
			row.setAttribute("aria-labelledby", labelEl.id);
			let list = el("ul", { class: "zb-vc-chips" });
			blocks[k].lists[kind] = list;
			row.append(labelEl, list, addBox(k, kind, kind === "zh" ? "加一個中文詞" : "加一個英文詞，可用 * 截字", labelEl.id));
			return row;
		}

		function drawTerms(k, kind) {
			let list = blocks[k] && blocks[k].lists[kind];
			if (!list) return;
			list.replaceChildren();
			let terms = elementOf(vocab, k)[kind];
			if (!terms.length) list.append(el("li", { class: "zb-cl-why zb-vc-empty" }, kind === "zh" ? "還沒有中文詞。" : "還沒有英文詞。"));
			terms.forEach((t, index) => {
				let li = el("li", { class: "zb-vc-chip", "data-zb-src": t.src });
				let boxID = id(`${k}-${kind}-${index}`);
				let box = el("input", { type: "checkbox", id: boxID, "aria-describedby": `${boxID}-src ${boxID}-mark` });
				box.checked = !!t.on;
				box.addEventListener("change", () => {
					vocab = toggle(vocab, k, kind, index, box.checked);
					changed();
				});
				let mark = el("span", { class: "zb-vc-mark", id: `${boxID}-mark`, "data-zb-mark": t.t });
				li.append(box, el("label", { for: boxID }, t.t), el("span", { class: "zb-vc-src", id: `${boxID}-src` }, SRC_LABELS[t.src] || ""), mark);
				if (kind === "zh") {
					let naer = el("button", { type: "button", class: "zb-vc-naer", title: `到國家教育研究院樂詞網查「${t.t}」`, "aria-label": `樂詞網查「${t.t}」` }, "樂詞網");
					naer.addEventListener("click", () => {
						if (handlers.open) handlers.open({ id: "naer", name: "樂詞網", desc: "國家教育研究院樂詞網", url: naerURL(t.t), copy: false, query: t.t, needsAccess: false, proxied: false });
					});
					li.append(naer);
				}
				if (t.src === "mine") li.append(removeButton(k, kind, index, t.t));
				list.append(li);
			});
		}

		function removeButton(k, kind, index, t) {
			let b = el("button", { type: "button", class: "zb-vc-remove", "aria-label": `移除「${t}」`, title: "移除" }, "×");
			b.addEventListener("click", () => {
				vocab = removeTerm(vocab, k, kind, index);
				if (kind === "cinahl") drawCinahl(k);
				else drawTerms(k, kind);
				say(`已移除「${t}」。`);
				changed();
				try {
					blocks[k].inputs[kind].focus();
				}
				catch (e) {}
			});
			return b;
		}

		// ----- MeSH -----

		function meshRow(k) {
			let row = el("div", { class: "zb-vc-row", "data-zb-kind": "mesh", role: "group" });
			let labelEl = el("p", { class: "zb-pc-label zb-vc-row-label", id: id(`${k}-mesh`) }, "MeSH");
			row.setAttribute("aria-labelledby", labelEl.id);
			row.append(labelEl);
			let meshStatus = el("p", { class: "zb-cl-why zb-vc-mesh-status", role: "status", "aria-live": "polite" });
			if (st.search) {
				let lookup = el("button", { type: "button", class: "zb-vc-mesh-lookup" }, "查 MeSH（連到 NCBI）");
				lookup.addEventListener("click", () => meshLookup(k, lookup, meshStatus));
				let buttons = el("div", { class: "zb-pc-links" });
				buttons.append(lookup);
				row.append(buttons);
				blocks[k].lookup = lookup;
			}
			else {
				row.append(el("p", { class: "zb-cl-why zb-vc-mesh-off" }, "要查 MeSH，請在 設定 → 功能 打開「醫學資料庫搜尋連結」。"));
			}
			let list = el("ul", { class: "zb-vc-mesh" });
			blocks[k].mesh = list;
			blocks[k].meshStatus = meshStatus;
			row.append(meshStatus, list);
			return row;
		}

		async function meshLookup(k, button, meshStatus) {
			let terms = ticked(elementOf(vocab, k).en).map(t => t.t);
			if (!terms.length) {
				meshStatus.textContent = "先在「英文自由詞」勾選或加入英文詞，再查 MeSH。";
				return;
			}
			if (!handlers.meshLookup) return;
			button.disabled = true;
			meshStatus.textContent = "查詢 MeSH 中…";
			try {
				let result = await handlers.meshLookup(terms);
				let list = Array.isArray(result) ? result : ((result && result.blocks) || []);
				for (let b of list) {
					for (let h of (b && b.headings) || []) {
						if (!h || !h.uid) continue;
						if (Array.isArray(h.entryTerms)) memory.entry.set(String(h.uid), h.entryTerms.slice(0, CAPS.entryList));
						if (h.scopeNote) memory.scope.set(String(h.uid), oneLine(h.scopeNote));
					}
				}
				let before = elementOf(vocab, k).mesh.length;
				vocab = applyMesh(vocab, k, list);
				let added = elementOf(vocab, k).mesh.length - before;
				drawMesh(k);
				meshStatus.textContent = added
					? `找到 ${added} 個 MeSH 主題詞（還沒勾選）：讀過說明再勾選，勾選的才會進檢索式。`
					: "NCBI 沒有找到新的 MeSH 主題詞；可以換個英文詞，或到 MeSH Database 自己查。";
				changed();
			}
			catch (e) {
				meshStatus.textContent = `查不到 MeSH：${(e && e.message) || e}`;
			}
			finally {
				button.disabled = false;
			}
		}

		function drawMesh(k) {
			let list = blocks[k] && blocks[k].mesh;
			if (!list) return;
			list.replaceChildren();
			elementOf(vocab, k).mesh.forEach((h, index) => {
				let li = el("li", { class: "zb-vc-heading", "data-zb-heading": h.heading });
				let head = el("div", { class: "zb-vc-chip" });
				let boxID = id(`${k}-mesh-${index}`);
				let box = el("input", { type: "checkbox", id: boxID, "aria-describedby": `${boxID}-mark` });
				box.checked = !!h.on;
				box.addEventListener("change", () => {
					vocab = toggle(vocab, k, "mesh", index, box.checked);
					changed();
				});
				head.append(box, el("label", { for: boxID }, `${h.heading} [Mesh]`), el("span", { class: "zb-vc-mark", id: `${boxID}-mark`, "data-zb-mark": h.heading }));
				li.append(head);
				let note = h.uid ? memory.scope.get(h.uid) : "";
				if (note) li.append(el("p", { class: "zb-cl-why zb-vc-scope" }, note.length > CAPS.scope ? `${note.slice(0, CAPS.scope)}…` : note));
				li.append(entryBlock(k, index));
				list.append(li);
			});
		}

		// The Entry Terms of one heading: folded; the full list is fetched on first open (when not already in memory)
		function entryBlock(k, index) {
			let h = elementOf(vocab, k).mesh[index];
			let known = h.uid && memory.entry.has(h.uid) ? memory.entry.get(h.uid) : null;
			if (!known && !h.entryCount && !h.entry.length) return el("p", { class: "zb-cl-why zb-vc-entry-none" }, "這個主題詞沒有 Entry Terms。");
			let details = el("details", { class: "zb-vc-entry", "data-zb-entry": h.heading });
			let summary = el("summary", {}, entrySummary(h));
			let list = el("ul", { class: "zb-vc-chips zb-vc-entry-list" });
			let entryStatus = el("p", { class: "zb-cl-why", role: "status", "aria-live": "polite" });
			details.append(summary, entryStatus, list);
			drawEntries(k, index, list);
			details.addEventListener("toggle", () => {
				let cur = elementOf(vocab, k).mesh[index];
				if (!details.open || !cur || !cur.uid || memory.entry.has(cur.uid) || memory.pending.has(cur.uid)) return;
				if (!st.search || !handlers.entryTerms) {
					if (!st.search) entryStatus.textContent = "要看完整的 Entry Terms，請在 設定 → 功能 打開「醫學資料庫搜尋連結」。";
					return;
				}
				memory.pending.add(cur.uid);
				entryStatus.textContent = "查詢 Entry Terms 中…";
				Promise.resolve(handlers.entryTerms(cur.uid)).then((terms) => {
					let list2 = Array.isArray(terms) ? terms.map(cleanTerm).filter(Boolean).slice(0, CAPS.entryList) : [];
					memory.entry.set(cur.uid, list2);
					let now = elementOf(vocab, k).mesh[index];
					if (now) now.entryCount = Math.max(list2.length, now.entry.length);
					entryStatus.textContent = list2.length ? "" : "這個主題詞沒有 Entry Terms。";
					drawEntries(k, index, list);
					summary.textContent = entrySummary(elementOf(vocab, k).mesh[index]);
				}).catch((e) => {
					entryStatus.textContent = `查不到 MeSH：${(e && e.message) || e}`;
				}).finally(() => {
					memory.pending.delete(cur.uid);
				});
			});
			return details;
		}

		function entrySummary(h) {
			let total = h.uid && memory.entry.has(h.uid) ? memory.entry.get(h.uid).length : h.entryCount;
			return `Entry Terms（已勾 ${h.entry.length}／共 ${Math.max(total || 0, h.entry.length)}）`;
		}

		function drawEntries(k, index, list) {
			list.replaceChildren();
			let h = elementOf(vocab, k).mesh[index];
			if (!h) return;
			let all = h.uid && memory.entry.has(h.uid) ? memory.entry.get(h.uid) : [];
			let shown = [...h.entry.map(t => t.t)];
			for (let t of all) if (!shown.some(x => termKey(x) === termKey(t))) shown.push(t);
			shown.forEach((t, n) => {
				let li = el("li", { class: "zb-vc-chip" });
				let boxID = id(`${k}-entry-${index}-${n}`);
				let box = el("input", { type: "checkbox", id: boxID });
				box.checked = h.entry.some(x => termKey(x.t) === termKey(t));
				box.addEventListener("change", () => {
					let cur = elementOf(vocab, k).mesh[index];
					if (box.checked && cur && cur.entry.length >= CAPS.entry) {
						box.checked = false;
						say(`每個主題詞最多勾 ${CAPS.entry} 個 Entry Terms。`);
						return;
					}
					vocab = toggleEntry(vocab, k, index, t, box.checked);
					let summary = list.parentNode && list.parentNode.querySelector("summary");
					if (summary) summary.textContent = entrySummary(elementOf(vocab, k).mesh[index]);
					changed();
				});
				li.append(box, el("label", { for: boxID }, t));
				list.append(li);
			});
		}

		// ----- CINAHL -----

		function cinahlRow(k) {
			let row = el("div", { class: "zb-vc-row", "data-zb-kind": "cinahl", role: "group" });
			let labelEl = el("p", { class: "zb-pc-label zb-vc-row-label", id: id(`${k}-cinahl`) }, "CINAHL 主題詞（MH）");
			row.setAttribute("aria-labelledby", labelEl.id);
			let list = el("ul", { class: "zb-vc-chips" });
			blocks[k].lists.cinahl = list;
			row.append(labelEl, list, addBox(k, "cinahl", "例如 Accidental Falls", labelEl.id),
				el("p", { class: "zb-cl-why" }, "CINAHL 主題詞請自己到 CINAHL Headings 查；ZotMax 不會從 MeSH 猜。"));
			return row;
		}

		function drawCinahl(k) {
			let list = blocks[k] && blocks[k].lists.cinahl;
			if (!list) return;
			list.replaceChildren();
			elementOf(vocab, k).cinahl.forEach((c, index) => {
				let li = el("li", { class: "zb-vc-chip", "data-zb-cinahl": c.t });
				let boxID = id(`${k}-cinahl-${index}`);
				let box = el("input", { type: "checkbox", id: boxID, "aria-describedby": `${boxID}-state` });
				box.checked = !!c.on;
				box.addEventListener("change", () => {
					vocab = toggle(vocab, k, "cinahl", index, box.checked);
					changed();
				});
				let checkID = `${boxID}-checked`;
				let check = el("input", { type: "checkbox", id: checkID, class: "zb-vc-verified" });
				check.checked = !!c.verified;
				let state2 = el("span", { class: "zb-vc-unchecked", id: `${boxID}-state` }, c.verified ? "" : "未核對");
				check.addEventListener("change", () => {
					vocab = setVerified(vocab, k, index, check.checked);
					state2.textContent = check.checked ? "" : "未核對";
					changed();
				});
				li.append(box, el("label", { for: boxID }, c.t), state2, check, el("label", { for: checkID, class: "zb-vc-verified-label" }, "已在 CINAHL Headings 核對"),
					removeButton(k, "cinahl", index, c.t));
				list.append(li);
			});
		}

		// ----- 把勾選的詞加進概念卡別名… -----

		function openAliasDialog(k, opener) {
			let e = elementOf(vocab, k);
			let anchors = e.zh.map(t => t.t);
			if (!anchors.length) anchors = ticked(e.en).map(t => t.t);
			let candidates = [];
			for (let t of [...ticked(e.zh).map(x => x.t), ...englishParts(e).free, ...ticked(e.mesh).map(h => h.heading)]) {
				if (!candidates.some(x => termKey(x) === termKey(t))) candidates.push(t);
			}
			if (!anchors.length || !candidates.length) {
				say("先在這個要素勾選幾個詞，才能加進概念卡別名。");
				return;
			}
			let dialog = el("dialog", { class: "zb-vc-dialog", "aria-labelledby": id("alias") });
			let title = el("h3", { class: "zb-vc-h3", id: dialog.getAttribute("aria-labelledby") }, "把勾選的詞加進概念卡別名");
			let lead = el("p", { class: "zb-cl-why" }, "概念卡片會把同一組的名稱當成同一個概念（設定 → 概念卡片 → 同義詞合併）。只加你在下面勾選的詞。");
			let selectID = id("alias-group");
			let select = el("select", { id: selectID });
			for (let a of anchors) select.append(el("option", { value: a }, a));
			let groupRow = el("div", { class: "zb-pc-row" });
			groupRow.append(el("label", { for: selectID, class: "zb-pc-label" }, "加到哪一組"), select);
			let set = el("fieldset", { class: "zb-vc-alias-terms" });
			set.append(el("legend", { class: "zb-pc-label" }, "要加的詞"));
			let boxes = el("div", { class: "zb-vc-alias-list" });
			set.append(boxes);
			let buttons = el("div", { class: "zb-cl-buttons zb-vc-dialog-buttons" });
			let cancel = el("button", { type: "button", class: "zb-vc-alias-cancel" }, "取消");
			let ok = el("button", { type: "button", class: "zb-vc-alias-ok" }, "加入別名");
			buttons.append(cancel, ok);
			dialog.append(title, lead, groupRow, set, buttons);
			let drawBoxes = () => {
				boxes.replaceChildren();
				candidates.filter(t => termKey(t) !== termKey(select.value)).forEach((t, n) => {
					let wrap = el("div", { class: "zb-vc-alias-option" });
					let boxID = id(`alias-${n}`);
					let box = el("input", { type: "checkbox", id: boxID, value: t });
					box.addEventListener("change", sync);
					wrap.append(box, el("label", { for: boxID }, t));
					boxes.append(wrap);
				});
				sync();
			};
			function sync() {
				ok.disabled = !boxes.querySelector("input:checked");
			}
			let closed = false;
			let close = () => {
				if (closed) return;
				closed = true;
				try {
					if (typeof dialog.close === "function" && dialog.open) dialog.close();
				}
				catch (err) {}
				dialog.removeAttribute("open");
				dialog.remove();
				try {
					opener.focus();
				}
				catch (err) {}
			};
			select.addEventListener("change", drawBoxes);
			cancel.addEventListener("click", close);
			// Esc closes this dialog only, not the card window
			dialog.addEventListener("keydown", (ev) => {
				if (ev.key === "Escape") {
					ev.preventDefault();
					ev.stopPropagation();
					close();
				}
			});
			dialog.addEventListener("cancel", (ev) => {
				ev.preventDefault();
				close();
			});
			ok.addEventListener("click", async () => {
				let names = [...boxes.querySelectorAll("input:checked")].map(b => b.value);
				if (!names.length || !handlers.addAliases) return;
				ok.disabled = true;
				cancel.disabled = true;
				let anchor = select.value;
				try {
					let r = await handlers.addAliases(anchor, names);
					close();
					say(aliasResultText(r || { added: [], skipped: [], group: anchor }));
				}
				catch (err) {
					close();
					say(`沒有寫入同義詞合併：${(err && err.message) || err}`);
				}
			});
			drawBoxes();
			root.append(dialog);
			let shown = false;
			try {
				if (typeof dialog.showModal === "function") {
					dialog.showModal();
					shown = true;
				}
			}
			catch (err) {}
			if (!shown) dialog.setAttribute("open", "");
			try {
				select.focus();
			}
			catch (err) {}
			return dialog;
		}

		// ----- what follows the ticks: marks, strings, the table buttons -----

		function refresh() {
			let L = labels();
			let saved = st.queries.filter(q => q && !q.card && oneLine(q.query));
			usage.textContent = saved.length
				? `「已在檢索式」對照的是：${saved.map(q => q.label).join("、")}`
				: "還沒有存下的檢索式（檢索日誌、主題搜尋機器人或 PubMed 追蹤），先拿問題卡的檢索式對照。";
			for (let k of keys) if (blocks[k]) blocks[k].summary.textContent = summaryText(k);
			for (let m of root.querySelectorAll("[data-zb-mark]")) {
				let [s, text] = markText(m.getAttribute("data-zb-mark"));
				m.textContent = text;
				m.setAttribute("data-zb-status", s);
			}
			let pm = pubmedQuery(vocab, keys, { labels: L });
			let ci = cinahlQuery(vocab, keys, { labels: L });
			let zh = zhQuery(vocab, keys, { labels: L });
			let show = (box, q, empty) => {
				box.box.dataset.zbQuery = q;
				box.text.textContent = q || empty;
				box.copy.disabled = !q;
			};
			show(pubmedBox, pm.query, "（還沒有勾選的英文詞或 MeSH）");
			show(cinahlBox, ci.query, "（還沒有勾選的英文詞或 CINAHL 主題詞）");
			show(zhBox, zh.query, "（還沒有勾選的中文詞或英文詞）");
			cinahlNote.textContent = ci.unverified.length ? `有 ${ci.unverified.length} 個 CINAHL 主題詞還沒核對：${ci.unverified.join("、")}` : "";
			cinahlNote.hidden = !ci.unverified.length;
			let can = name => typeof (st.targets && st.targets[name]) === "function";
			pubmedOpen.hidden = !can("pubmed");
			airitiOpen.hidden = !can("airiti");
			ndltdOpen.hidden = !can("ndltd");
			pubmedOpen.disabled = !pm.query;
			airitiOpen.disabled = ndltdOpen.disabled = !zh.query;
			skippedBox.replaceChildren();
			for (let label of pm.skipped) {
				let both = ci.skipped.includes(label);
				skippedBox.append(el("p", { class: "zb-cl-why" }, `${label} 沒有英文詞，${both ? "PubMed 和 CINAHL" : "PubMed"} 檢索式沒有放這個要素。`));
			}
			for (let label of ci.skipped.filter(x => !pm.skipped.includes(x))) {
				skippedBox.append(el("p", { class: "zb-cl-why" }, `${label} 沒有英文詞或 CINAHL 主題詞，CINAHL 檢索式沒有放這個要素。`));
			}
			for (let label of zh.skipped) {
				skippedBox.append(el("p", { class: "zb-cl-why" }, `${label} 沒有勾選的中文詞或英文詞，華藝和臺灣博碩士論文的檢索式沒有放這個要素。`));
			}
			let hasTable = !!keywordTable(tableCard(), { labels: st.labels });
			copyWord.disabled = copyMd.disabled = !hasTable;
			tHint.textContent = hasTable
				? "表裡只放勾選的詞；匯出 PICO 表時，筆記也會附上這張表。"
				: "還沒有勾選的詞；勾選後就能複製關鍵字表。";
		}

		/**
		 * After the card changed: changes.card / labels / queries replace the state; changes.seed (seedVocab of the
		 * new card) syncs the 問題卡 words of the elements (syncSeed). A new question type redraws the elements.
		 */
		function update(changes = {}) {
			if (changes.card) st.card = changes.card;
			if (changes.labels) st.labels = changes.labels;
			if (Array.isArray(changes.queries)) st.queries = changes.queries;
			let next = keysFor(st.card);
			let redraw = next.join() !== keys.join();
			keys = next;
			if (changes.seed) {
				let before = JSON.stringify(vocab);
				vocab = syncSeed(vocab, changes.seed, keys);
				if (!redraw && before !== JSON.stringify(vocab)) {
					for (let k of keys) {
						drawTerms(k, "zh");
						drawTerms(k, "en");
					}
				}
			}
			if (redraw) drawElements();
			refresh();
		}

		function read() {
			let now = handlers.now ? handlers.now() : new Date();
			let v = clone(vocab) || {};
			if (dirty) v.updatedAt = now.toISOString();
			return normalizeVocab(v);
		}

		drawElements();
		refresh();
		return { read, update, root };
	}

	return {
		CAPS, SRC_LABELS, NAER_HOME, TABLE_TITLE, SOURCE_LINE, NAER_LINE,
		// pure
		keysFor, elementLabels, splitTerms, hasHan, termKey, normalizeVocab, sameVocab, seedVocab, mergeSeed, syncSeed,
		withTerm, toggle, setVerified, removeTerm, toggleEntry, applyMesh,
		pubmedQuery, cinahlQuery, zhQuery, termStatus, naerURL, keywordTable, keywordTableHTML, keywordTableTSV,
		addAliasTerms, aliasResultText,
		// DOM
		renderVocab,
	};
});
