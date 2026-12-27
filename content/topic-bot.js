/*
 * ZotMax — 主題搜尋機器人 (topic bot).
 *
 * One bot per Zotero collection (a topic): a PubMed search string and a few core papers. Each run asks
 *   - PubMed: ESearch (Entrez date since the last run) for the PMIDs, EFetch (XML) for the title,
 *     abstract, publication types and MeSH of each;
 *   - OpenAlex: the works citing each core paper (filter=cites:W…,from_publication_date:…), with their
 *     abstracts (abstract_inverted_index);
 * merges the two by DOI, PMID or title + year, drops what is in the library or was listed before, and
 * scores each paper against the topic's terms (the PICO card's, or the search string's own blocks):
 * rules only, no AI, every score with its reasons. The result is a checklist note in Obsidian
 * (<digest folder>/<collection> 搜尋機器人.md); only the papers the user ticks are imported
 * (Zotero's 「新增條目（依識別碼）」), tagged 新文獻, 追蹤/<collection> and the source.
 * 🏝️ 靠岸到哪座島: when the collection has two or more sub-collections (a planet's islands, planet.js), each line
 * suggests the one the paper fits (its papers' tags and MeSH, title words and the AI notes' interventions and
 * outcomes, weighted by how much each belongs to that island) and the import puts it there; the user edits or
 * deletes the 🏝️ part to send it elsewhere.
 * The setup dialog's 測試檢索式 also shows the 檢索式體檢 (query-check.js through pubmed-watch's queryCheckView, pref
 * queryCheck.enabled) once the user has changed the PICO card's query or typed their own.
 * 🔔 可能影響 GRADE: when the collection has a GRADE table (grade.js), a new systematic review or RCT that has the PICO
 * card's P and I and one of the outcomes' English words gets the mark and goes to the top of 待看. The outcome names are
 * the user's (usually Chinese): they reach English only through 概念卡片 → 同義詞合併 (concepts.js parseAliases) and the
 * card's 檢索詞表 (vocab.js), never by translating. Always 「可能」: the user reads it and decides.
 * Every line carries the day it was listed (｜列入 YYYY-MM-DD); with topicBot.expire on, unticked lines older than the
 * set weeks move into a folded 「已過期」 list (not deleted, a tick there still imports; one click in the setup dialog puts
 * them back).
 *
 *   extensions.zotero-bridge.topicBot.bots     { <collection scope key>: bot }
 *   bot = { name, path, libraryID, collectionKey, query, exclude: [terms], core: [{ key, label, doi, pmid, openalex }],
 *           sources: { pubmed, citations }, days, lastPubmed, lastCitations, seen: [keys], createdAt,
 *           notePath (vault-relative, no .md), stats: { pending, high, expired, at }, imports: [{ at, n }],
 *           restoredAt (ISO: 「把過期的候選放回待看」, nothing listed before it expires until the weeks pass again),
 *           aiNotes (「勾選匯入後排進 AI 筆記」: importChecked hands the imported items to main.run with ai "missing";
 *           false for bots saved before 0.43.0; 研究主題精靈, topic-wizard.js, sets it) }
 *   (path, notePath, stats and imports are what the topic page, the home page and the progress report read)
 *   extensions.zotero-bridge.topicBot.autoRun  run due bots in the background (default true)
 *   extensions.zotero-bridge.topicBot.guidelineTier  the 臨床指引 design level (default true)
 *   extensions.zotero-bridge.topicBot.gradeFlag  the 🔔 可能影響 GRADE mark (default true; needs the GRADE feature)
 *   extensions.zotero-bridge.topicBot.expire, .expireWeeks  fold the expired candidates (default off, "4")
 *
 * The helpers at the top are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), require("./pubmed-watch.js"), require("./citation-chase.js"),
			require("./screening.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).topicBot = factory(root.ZB.core, root.ZB.pubmedWatch, root.ZB.citationChase, root.ZB.screening, root);
	}
})(this, function (core, pubmedWatch, citationChase, screening, scope) {
	const PREF = "extensions.zotero-bridge.";
	const FEATURE = "topicBot";
	const NOTE_SUFFIX = " 搜尋機器人";
	const SOURCE_TAGS = { pubmed: "PubMed", citations: "引文追蹤" };
	const SOURCE_LABELS = { pubmed: "PubMed", citations: "被引用" };
	const DEFAULT_DAYS = 30;
	const MAX_CORE = 15;
	// PMIDs per run (ESearch retmax) and per EFetch request
	const MAX_PUBMED = 200;
	const EFETCH_CHUNK = 100;
	const PUBMED_EVERY_MS = 24 * 3600 * 1000;
	const CITATIONS_EVERY_MS = 7 * 24 * 3600 * 1000;
	// Candidates kept in the note's list (the rest drop off, lowest score first) and keys remembered
	const MAX_LISTED = 150;
	const SEEN_LIMIT = 3000;
	const OPENALEX_FIELDS = "id,doi,display_name,publication_year,publication_date,primary_location,ids,type,abstract_inverted_index";
	// Weights per PICO element; a search-string block without a label counts as 2
	const WEIGHTS = { P: 2, I: 3, C: 1, O: 2 };
	const EXCLUDE_PENALTY = 40;
	const OLD_QUERY_LINE = "這個檢索式把 C（對照）也當成條件，常常找不到文獻。打開「主題搜尋機器人：建立或修改」，按儲存就會換成不含 C 的。";
	const TIERS = [[60, "⭐⭐⭐", "高"], [35, "⭐⭐", "中"], [0, "⭐", "低"]];
	// Matched in this order. 臨床指引 is first (the top of the 6S pyramid) with the same points as 系統性回顧, so the best
	// score and every other paper's score stay as they were; its words count only in the title (an RCT's abstract that
	// cites guidelines is still an RCT). opts.guideline === false leaves it out (pref topicBot.guidelineTier).
	const DESIGNS = [
		{ id: "guideline", label: "臨床指引", points: 3, pubTypes: ["Practice Guideline", "Guideline", "Consensus Development Conference", "Consensus Development Conference, NIH"], re: /\b(?:clinical practice guidelines?|practice guidelines?|guidelines? (?:for|on)|consensus (?:statement|guidelines?)|position statement)\b/i, titleOnly: true },
		{ id: "sr", label: "系統性回顧", points: 3, pubTypes: ["Systematic Review", "Meta-Analysis"], re: /\b(systematic (literature )?review|meta-?analys[ie]s|umbrella review)\b/i },
		{ id: "rct", label: "RCT", points: 2, pubTypes: ["Randomized Controlled Trial"], re: /\b(randomi[sz]ed|RCT)\b/i },
		{ id: "trial", label: "臨床試驗／類實驗", points: 1, pubTypes: ["Clinical Trial", "Controlled Clinical Trial", "Pragmatic Clinical Trial"], re: /\b(quasi-?experimental|controlled trial|clinical trial)\b/i },
		{ id: "obs", label: "觀察性研究", points: 1, pubTypes: ["Observational Study"], re: /\b(cohort|case-control|cross-sectional|longitudinal)\b/i },
		{ id: "qual", label: "質性研究", points: 1, pubTypes: [], re: /\b(qualitative|phenomenolog\w*|grounded theory|thematic analysis)\b/i },
		{ id: "review", label: "文獻回顧", points: 0, pubTypes: ["Review", "Scoping Review"], re: /\b(scoping review|narrative review|integrative review)\b/i },
	];
	// Primary studies: their words in a title win over the 臨床指引 words there (designOf)
	const PRIMARY_DESIGNS = ["rct", "trial", "obs", "qual"];
	// 🔔 可能影響 GRADE: only these designs (labels above), the words it is always written with
	const GRADE_DESIGNS = ["系統性回顧", "RCT"];
	const GRADE_MARK = "🔔 可能影響 GRADE";
	const MAX_OUTCOME_TERMS = 12;
	// Single words that almost every review's abstract has (quality of evidence, risk of bias, score, rate): not an
	// outcome word on their own (an alias 品質 = quality inside 生活品質 would mark every systematic review)
	const GENERIC_OUTCOME_WORDS = new Set(("score scores scale scales rate rates ratio level levels index total change changes time day days "
		+ "week weeks month months year years value values outcome outcomes effect effects efficacy effectiveness risk risks bias mean "
		+ "number incidence prevalence quality evidence study studies trial trials patient patients group groups control care other use").split(" "));
	// 已過期: the default weeks and the day each line was listed
	const DEFAULT_EXPIRE_WEEKS = 4;
	const LISTED_RE = /｜列入 (\d{4}-\d{2}-\d{2})/;
	const DAY_MS = 24 * 3600 * 1000;
	const IMPORTED_MARK = citationChase.IMPORTED_MARK;
	const USER_HEADING = "✍️ 我的筆記";
	// main.notesPlace's purpose (「…要存成 Markdown 檔…」) when no notes folder is set; the wizard uses the same words
	const PLACE_PURPOSE = "主題搜尋機器人的待看清單";
	const HEADLINE = "ZotMax：主題搜尋機器人";

	// ---------- the topic's terms (pure) ----------

	function cleanTerm(t) {
		return String(t || "").replace(/\[[^\]]*\]/g, " ").replace(/[*"“”()]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
	}

	/**
	 * A PubMed search string's AND blocks, each the list of its OR terms (field tags, quotes and
	 * truncation removed): '("Accidental Falls"[Mesh] OR fall*[tiab]) AND exercise' → [["accidental falls", "fall"], ["exercise"]].
	 * NOT parts are left out.
	 */
	function queryBlocks(query) {
		let q = String(query || "").replace(/\bNOT\b[\s\S]*$/, "");
		let blocks = [];
		let depth = 0;
		let cur = "";
		let parts = [];
		for (let i = 0; i < q.length; i++) {
			let ch = q[i];
			if (ch === "(") depth++;
			if (ch === ")") depth = Math.max(0, depth - 1);
			if (depth === 0 && /\sAND\s/.test(q.slice(i, i + 5)) && q.slice(i + 1, i + 4) === "AND") {
				parts.push(cur);
				cur = "";
				i += 4;
				continue;
			}
			cur += ch;
		}
		parts.push(cur);
		for (let p of parts) {
			let terms = [...new Set(p.replace(/^\s*\(|\)\s*$/g, "").split(/\s(?:OR|AND)\s/).map(cleanTerm).filter(t => t.length >= 3))];
			if (terms.length) blocks.push(terms);
		}
		return blocks;
	}

	/**
	 * The terms a paper is scored against: [{ key, label, weight, terms }]. With a PICO card's English
	 * blocks (pico.cardQuery(card).blocks), its P, I, C, O; otherwise the search string's AND blocks.
	 * `extra` adds terms to an element (e.g. { I: ["tai chi"] }).
	 */
	function profileFrom(opts = {}) {
		let out = [];
		let blocks = opts.cardBlocks || [];
		for (let b of blocks) {
			let terms = [...new Set([...(b.en || []), ...((opts.extra || {})[b.key] || [])].map(cleanTerm).filter(t => t.length >= 3))];
			if (terms.length) out.push({ key: b.key, label: b.key, weight: WEIGHTS[b.key] || 2, terms });
		}
		if (out.length) return out;
		return queryBlocks(opts.query).map((terms, i) => ({ key: `Q${i + 1}`, label: `概念 ${i + 1}`, weight: 2, terms }));
	}

	/** 排除詞 as typed: one per line or separated by commas, 、 or semicolons. */
	function parseExclude(text) {
		return [...new Set(String(text || "").split(/[\n,，、;；]+/).map(t => t.trim()).filter(t => t.length >= 2))].slice(0, 30);
	}

	// ---------- PubMed EFetch and OpenAlex records (pure) ----------

	function decodeXML(s) {
		return String(s || "")
			.replace(/<[^>]+>/g, "")
			.replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
			.replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
			.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&")
			.replace(/\s+/g, " ").trim();
	}

	function tagText(xml, tag) {
		let m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
		return m ? decodeXML(m[1]) : "";
	}

	function allTags(xml, tag) {
		return [...xml.matchAll(new RegExp(`<${tag}(\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map(m => ({ attrs: m[1] || "", text: decodeXML(m[2]) }));
	}

	/** EFetch (db=pubmed, retmode=xml) → [{ pmid, title, abstract, journal, year, doi, pubTypes, mesh }]. */
	function parseEFetch(xml) {
		let out = [];
		for (let m of String(xml || "").matchAll(/<PubmedArticle>([\s\S]*?)<\/PubmedArticle>/g)) {
			let a = m[1];
			let pmid = tagText(a, "PMID");
			if (!/^\d+$/.test(pmid)) continue;
			let abstract = allTags(a, "AbstractText").map(t => {
				let label = (/\bLabel="([^"]+)"/.exec(t.attrs) || [])[1];
				return label ? `${label}: ${t.text}` : t.text;
			}).join(" ");
			let date = tagText(a, "PubDate");
			let doi = (allTags(a, "ArticleId").find(t => /IdType="doi"/.test(t.attrs)) || {}).text
				|| (allTags(a, "ELocationID").find(t => /EIdType="doi"/.test(t.attrs)) || {}).text || "";
			out.push({
				pmid,
				title: tagText(a, "ArticleTitle").replace(/\.$/, ""),
				abstract,
				journal: tagText(a, "ISOAbbreviation") || tagText(a, "Title"),
				year: (/\d{4}/.exec(tagText(a, "Year") || date) || [""])[0],
				doi: screening.normalizeDOI(doi),
				pubTypes: allTags(a, "PublicationType").map(t => t.text),
				mesh: allTags(a, "DescriptorName").map(t => t.text),
			});
		}
		return out;
	}

	/** OpenAlex's abstract_inverted_index → the abstract text. */
	function invertedAbstract(index) {
		if (!index || typeof index !== "object") return "";
		let words = [];
		for (let [word, positions] of Object.entries(index)) {
			for (let p of positions || []) words[p] = word;
		}
		return words.filter(w => w !== undefined).join(" ");
	}

	function openAlexRecord(work) {
		let c = citationChase.workToCandidate(work);
		return Object.assign(c, { abstract: invertedAbstract(work && work.abstract_inverted_index), pubTypes: [], mesh: [] });
	}

	/** Works citing a core paper, published on or after `since` (YYYY-MM-DD), newest first. */
	function citingURL(openalex, since, opts = {}) {
		let filter = `cites:${openalex}` + (since ? `,from_publication_date:${since}` : "");
		let params = new URLSearchParams({ filter, select: OPENALEX_FIELDS, sort: "publication_date:desc", "per-page": String(opts.perPage || 200) });
		if (opts.email) params.set("mailto", opts.email);
		if (opts.apiKey) params.set("api_key", opts.apiKey);
		return `${citationChase.API}/works?${params.toString().replace(/%3A/gi, ":").replace(/%2C/gi, ",")}`;
	}

	// ---------- merging and scoring (pure) ----------

	function keyOf(c) {
		if (c.doi) return "doi:" + c.doi;
		if (c.pmid) return "pmid:" + c.pmid;
		return "";
	}

	/**
	 * PubMed records and OpenAlex citing works as one list: [{ key, doi, pmid, title, abstract, journal,
	 * year, pubTypes, mesh, sources: Set("pubmed"|"citations"), cites: [core labels] }]. The same paper
	 * from both (DOI, PMID, or the normalized title + year) is one entry; PubMed's record wins.
	 */
	function mergeCandidates(pubmedRecords, citing) {
		let list = [];
		let byID = new Map();
		let byTitle = new Map();
		let titleKey = c => {
			let t = screening.normalizeTitle(c.title);
			return t.length >= 10 && c.year ? `${t}|${c.year}` : "";
		};
		let find = c => (c.doi && byID.get("doi:" + c.doi)) || (c.pmid && byID.get("pmid:" + c.pmid)) || (titleKey(c) && byTitle.get(titleKey(c))) || null;
		let remember = e => {
			if (e.doi) byID.set("doi:" + e.doi, e);
			if (e.pmid) byID.set("pmid:" + e.pmid, e);
			if (titleKey(e)) byTitle.set(titleKey(e), e);
		};
		for (let r of pubmedRecords || []) {
			let e = find(r);
			if (e) continue;
			e = Object.assign({}, r, { sources: new Set(["pubmed"]), cites: [] });
			list.push(e);
			remember(e);
		}
		for (let { record, core: seed } of citing || []) {
			let e = find(record);
			if (!e) {
				e = Object.assign({}, record, { sources: new Set(), cites: [] });
				list.push(e);
			}
			else {
				for (let f of ["doi", "pmid", "abstract", "journal", "year"]) if (!e[f] && record[f]) e[f] = record[f];
			}
			e.sources.add("citations");
			if (seed && !e.cites.includes(seed)) e.cites.push(seed);
			remember(e);
		}
		for (let e of list) e.key = keyOf(e);
		return list.filter(e => e.key);
	}

	function hasTerm(text, term) {
		if (!text || !term) return false;
		let t = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		// Whole words at the start; a trailing truncation (fall → falls, falling) is allowed
		return new RegExp(`(^|[^a-z0-9])${t}`, "i").test(text);
	}

	/**
	 * An 排除詞 in the text: the whole word, plural included (rat → rats, not rate); with a trailing *
	 * any word it starts (child* → children, childhood).
	 */
	function excludeHit(text, raw) {
		let prefix = /\*\s*$/.test(String(raw || ""));
		let t = cleanTerm(raw);
		if (t.length < 2) return false;
		let e = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		return new RegExp(`(^|[^a-z0-9])${e}${prefix ? "" : "(?:s|es)?(?![a-z0-9])"}`, "i").test(text || "");
	}

	/**
	 * The study design a paper reports: PubMed's publication types, else words in the title, else in the title and
	 * abstract (not for a titleOnly design). opts.guideline === false: without 臨床指引 (0.40.0's designs).
	 * A title that names a primary study (randomized, cohort, qualitative …) is that study even when it also says
	 * 「guidelines for」 (adherence to guidelines for fall prevention: a randomized trial); new PubMed records often have
	 * no publication type but Journal Article yet.
	 */
	function designOf(c, opts = {}) {
		let designs = opts.guideline === false ? DESIGNS.filter(d => d.id !== "guideline") : DESIGNS;
		let types = c.pubTypes || [];
		for (let d of designs) if (d.pubTypes.some(t => types.includes(t))) return d;
		let title = c.title || "";
		let text = `${title} ${c.abstract || ""}`;
		let primary = DESIGNS.some(d => PRIMARY_DESIGNS.includes(d.id) && d.re.test(title));
		for (let d of designs) if (d.re.test(title) && !(d.titleOnly && primary)) return d;
		for (let d of designs) if (!d.titleOnly && d.re.test(text)) return d;
		return null;
	}

	function tierOf(score) {
		return TIERS.find(([min]) => score >= min);
	}

	/**
	 * A paper's fit with the topic, 0–100, with the reasons:
	 *   each element found in the title counts its weight × 1.5, in the abstract its weight;
	 *   +2 when every element is found; the design (臨床指引 and 系統性回顧／統合分析 3, RCT 2, other trials and observational
	 *   or qualitative studies 1); +2 for each core paper it cites (at most 3); +1 within the last year.
	 * Scaled to the best a paper could get with this profile; a paper with one of opts.exclude (the user's
	 * 排除詞) loses EXCLUDE_PENALTY points. opts.guideline goes to designOf.
	 */
	function scoreCandidate(c, profile, opts = {}) {
		let title = c.title || "";
		let text = `${title} ${c.abstract || ""} ${(c.mesh || []).join(" ")}`;
		let points = 0;
		let max = 0;
		let found = [];
		let inTitle = [];
		for (let el of profile) {
			max += el.weight * 1.5;
			let t = el.terms.some(term => hasTerm(title, term));
			let any = t || el.terms.some(term => hasTerm(text, term));
			if (t) inTitle.push(el.label);
			if (any) found.push(el.label);
			points += t ? el.weight * 1.5 : any ? el.weight : 0;
		}
		if (profile.length) {
			max += 2;
			if (found.length === profile.length) points += 2;
		}
		let design = designOf(c, { guideline: opts.guideline });
		max += 3;
		if (design) points += design.points;
		let cites = (c.cites || []).slice(0, 3);
		max += 6;
		points += cites.length * 2;
		let year = Number(c.year);
		let thisYear = (opts.now ? new Date(opts.now) : new Date()).getFullYear();
		max += 1;
		if (year && thisYear - year <= 1) points += 1;
		let score = Math.round(points / max * 100);
		let excluded = (opts.exclude || []).filter(t => excludeHit(text, t)).map(cleanTerm);
		if (excluded.length) score = Math.max(0, score - EXCLUDE_PENALTY);
		let reasons = [];
		if (excluded.length) reasons.push(`含排除詞：${excluded.join("、")}`);
		if (found.length) reasons.push(`命中 ${found.join("、")}` + (inTitle.length ? `（標題有 ${inTitle.join("、")}）` : ""));
		else if (profile.length) reasons.push("標題與摘要都沒有主題詞");
		let missing = profile.filter(el => !found.includes(el.label)).map(el => el.label);
		if (found.length && missing.length) reasons.push(`沒有 ${missing.join("、")}`);
		if (design) reasons.push(design.label);
		if (cites.length) reasons.push(`引用 ${cites.length} 篇核心文獻：${cites.join("、")}`);
		if (!c.abstract) reasons.push("沒有摘要");
		let tier = tierOf(score);
		return { score, stars: tier[1], tier: tier[2], design: design ? design.label : "", reasons, found, excluded };
	}

	// ---------- 🔔 可能影響 GRADE (pure) ----------

	// Han characters (as concepts.js isChinese); English phrases inside an outcome name such as 「跌倒率（fall rate）」
	const HAN_RE = /[㐀-鿿豈-﫿]/;
	const EN_PHRASE_RE = /[A-Za-z][A-Za-z0-9'’-]*(?:\s+[A-Za-z0-9][A-Za-z0-9'’-]*)*/g;

	function nameKey(s) {
		return String(s === null || s === undefined ? "" : s).normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
	}

	/**
	 * Each GRADE outcome's English words, from what the user wrote (ZotMax translates nothing): [{ name, terms, via }].
	 *   名稱: English inside the name itself;
	 *   同義詞: an alias group (concepts.parseAliases(...).groups) that has the name, a Chinese name of 2+ characters inside
	 *     it (跌倒 ⊂ 跌倒率), or a name the outcome is part of → the group's non-Chinese names;
	 *   檢索詞表: when the card's 檢索詞表 O element (vocabO) shares a Chinese term with the outcome (its 中文詞 or the
	 *     card's O, either one inside the other) → its ticked English terms, Entry Terms and MeSH headings.
	 * At most MAX_OUTCOME_TERMS terms of 3+ characters, without the GENERIC_OUTCOME_WORDS; an outcome without any keeps
	 * terms: [] (listed as one the bot can't match).
	 */
	function outcomeTerms(outcomes, opts) {
		opts = opts || {};
		let list = v => (Array.isArray(v) ? v : []);
		let ticked = v => list(v).filter(t => t && t.on && t.t).map(t => String(t.t));
		let groups = list(opts.aliasGroups).filter(g => g && Array.isArray(g.names));
		let vocabO = opts.vocabO && typeof opts.vocabO === "object" ? opts.vocabO : null;
		let zh = vocabO ? [...list(vocabO.zh).map(t => t && t.t), ...String(opts.cardO || "").split(/[、，,;；/／\n]+/)].map(nameKey).filter(t => t.length >= 2) : [];
		let vocabTerms = vocabO
			? [...ticked(vocabO.en), ...list(vocabO.mesh).flatMap(m => (m ? [...(m.on && m.heading ? [String(m.heading)] : []), ...ticked(m.entry)] : []))]
			: [];
		let out = [];
		for (let o of list(outcomes)) {
			let name = String((o && typeof o === "object" ? o.name : o) || "").replace(/\s+/g, " ").trim();
			if (!name || out.some(x => x.name === name)) continue;
			let key = nameKey(name);
			let found = [];
			let via = [];
			let add = (label, terms) => {
				terms = terms.map(cleanTerm).filter(t => t.length >= 3 && !GENERIC_OUTCOME_WORDS.has(t));
				if (!terms.length) return;
				found.push(...terms);
				if (!via.includes(label)) via.push(label);
			};
			add("名稱", name.normalize("NFKC").match(EN_PHRASE_RE) || []);
			for (let g of groups) {
				let names = g.names.map(nameKey).filter(Boolean);
				let hit = names.some(n => n === key || (HAN_RE.test(n) && n.length >= 2 && key.includes(n)) || (key.length >= 2 && n.includes(key)));
				if (hit) add("同義詞", g.names.filter(n => !HAN_RE.test(n)).map(String));
			}
			if (vocabO && zh.some(t => key.includes(t) || t.includes(key))) add("檢索詞表", vocabTerms);
			let terms = [...new Set(found)].slice(0, MAX_OUTCOME_TERMS);
			out.push({ name, terms, via: terms.length ? via : [] });
		}
		return out;
	}

	// An outcome name or a hit inside the line: no Markdown, no ｜ (the line's separator)
	function flagText(s) {
		return mdText(s).replace(/｜/g, "/");
	}

	/**
	 * 🔔 可能影響 GRADE for a ranked candidate: { outcomes: [{ name, hits }], text } or null. ctx = { outcomes (outcomeTerms),
	 * picoKeys (["P", "I"] that the profile has: none with a profile from the search string) }. Only a 系統性回顧 or an RCT
	 * that has every picoKeys element and some outcome's English term in the title, abstract or MeSH; the text says which
	 * words matched and always 「可能」. ctx.piTerms (the profile's P and I words): an outcome word that is one of them
	 * (護理人員 = nurses inside 護理人員滿意度) is not a hit, since every paper with P and I has it. A word of 3 letters
	 * (LOS, QoL) counts only as a whole word (not loss).
	 */
	function gradeFlag(c, rank, ctx) {
		let outcomes = ((ctx && ctx.outcomes) || []).filter(o => o && o.terms && o.terms.length);
		let keys = (ctx && ctx.picoKeys) || [];
		if (!c || !rank || !outcomes.length || !GRADE_DESIGNS.includes(rank.design) || !keys.length) return null;
		if (!keys.every(k => (rank.found || []).includes(k))) return null;
		let text = `${c.title || ""} ${c.abstract || ""} ${(c.mesh || []).join(" ")}`;
		let stem = t => cleanTerm(t).replace(/(?:es|s)$/, "");
		let pi = new Set(((ctx && ctx.piTerms) || []).map(stem));
		let whole = t => new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`, "i").test(text);
		let found = t => !pi.has(stem(t)) && (t.length <= 3 ? whole(t) : hasTerm(text, t));
		let hit = outcomes.map(o => ({ name: o.name, hits: o.terms.filter(found).slice(0, 3) })).filter(o => o.hits.length);
		if (!hit.length) return null;
		return { outcomes: hit, text: `${GRADE_MARK}：${hit.map(o => `${flagText(o.name)}（命中 ${o.hits.map(flagText).join("、")}）`).join("、")}` };
	}

	// ---------- the note (pure) ----------

	function mdText(s) {
		return String(s || "").replace(/\s+/g, " ").replace(/([*_[\]|`<>])/g, "\\$1").trim();
	}

	/**
	 * A checklist line; the DOI or PubMed link is what 匯入 reads (citation-chase.js parseChecked). The 🔔 mark (c.grade)
	 * right after the title; last the day it was listed (c.listedAt), which the 已過期 fold reads.
	 */
	function botLine(c, checked) {
		let src = [...c.sources].map(s => SOURCE_LABELS[s]).join("＋");
		let links = [];
		if (c.doi) links.push(`[DOI](${citationChase.doiURL(c.doi)})`);
		if (c.pmid) links.push(`[PubMed](https://pubmed.ncbi.nlm.nih.gov/${c.pmid}/)`);
		let parts = [
			`${c.rank.stars} **${mdText(c.title) || "（無標題）"}**${c.year ? ` (${c.year})` : ""}`,
			c.grade && c.grade.text ? c.grade.text : "",
			c.journal ? `*${mdText(c.journal)}*` : "",
			`${c.rank.score} 分：${c.rank.reasons.join(" · ")}`,
			`來源 ${src}`,
			c.island ? `${ISLAND_MARK} 建議放：${mdText(c.island.name)}（${c.island.hits.map(mdText).join("、")}）` : "",
			links.join(" · "),
			c.listedAt ? `列入 ${String(c.listedAt).slice(0, 10)}` : "",
		].filter(Boolean).join("｜");
		return `- [${checked ? "x" : " "}] ${parts}`;
	}

	// ---------- 靠岸到哪座島: which sub-collection a paper fits (pure) ----------

	const ISLAND_MARK = "🏝️";
	const ISLAND_MIN_SCORE = 1;
	const ISLAND_MARGIN = 1.25;
	// Tags every sub-collection has (or ZotMax's own) say nothing about where a paper goes
	const ISLAND_SKIP_RE = /[/:：#]|^新文獻$|^(humans?|animals?|female|male|adult|aged|middle aged|aged, 80 and over|young adult|adolescent|child|infant)$/i;
	// English words of a title that say nothing about a topic
	const TITLE_STOP = new Set(["with", "without", "from", "that", "this", "their", "among", "between", "study", "trial", "randomized", "randomised", "controlled",
		"effect", "effects", "effectiveness", "review", "systematic", "analysis", "patients", "older", "adults", "people", "using", "based", "versus", "after", "during",
		"protocol", "results", "outcomes", "impact", "association", "associated", "factors", "hospital", "care", "nursing", "intervention", "interventions", "program", "programme"]);

	/** Title words worth matching: lower case, 5+ letters, not a stop word. */
	function titleWords(title) {
		return [...new Set(String(title || "").toLowerCase().match(/[a-z][a-z-]{4,}/g) || [])].filter(w => !TITLE_STOP.has(w));
	}

	/**
	 * Each island's words, weighted by how much they belong to it rather than the others: [{ name, weights: Map(key →
	 * { term, w }) }]. islands: [{ name, tagLists: [[tags of one paper]], titles: [titles], terms: [{ name, n }] (the AI
	 * notes' interventions and outcomes) }]. A word's weight is its share of the papers that have it across the islands
	 * (1 when only this island has it), less when only one paper has it; the island's own name weighs 1.5.
	 */
	function islandProfiles(islands) {
		let counts = islands.map((is) => {
			let m = new Map();
			let add = (raw, k = 1) => {
				let term = String(raw || "").normalize("NFKC").trim();
				if (term.length < 3 || term.length > 60 || ISLAND_SKIP_RE.test(term)) return;
				let key = term.toLowerCase();
				let e = m.get(key) || { term, n: 0 };
				e.n += k;
				m.set(key, e);
			};
			for (let tags of is.tagLists || []) for (let t of new Set(tags)) add(t);
			for (let t of is.titles || []) for (let w of titleWords(t)) add(w, 0.5);
			for (let t of is.terms || []) add(t.name, t.n || 1);
			return m;
		});
		let total = new Map();
		for (let m of counts) for (let [k, e] of m) total.set(k, (total.get(k) || 0) + e.n);
		return islands.map((is, i) => {
			let weights = new Map();
			for (let [k, e] of counts[i]) weights.set(k, { term: e.term, w: (e.n / total.get(k)) * Math.min(1, e.n / 2) });
			let own = String(is.name || "").normalize("NFKC").trim();
			if (own) weights.set(own.toLowerCase(), { term: own, w: 1.5 });
			return { name: is.name, weights };
		});
	}

	/**
	 * The island a candidate fits best: { name, hits: [≤2 words], score } when it clearly wins (score ≥ 1 and 1.25 × the
	 * runner-up), else null. A MeSH heading that is one of the island's tags counts double.
	 */
	function suggestIsland(c, profiles) {
		if (!profiles || profiles.length < 2) return null;
		let text = `${c.title || ""} ${c.abstract || ""}`;
		let mesh = new Set((c.mesh || []).map(m => String(m).toLowerCase()));
		let scored = profiles.map((p) => {
			let hits = [];
			for (let [k, { term, w }] of p.weights) {
				let got = mesh.has(k) ? 2 * w : hasTerm(text, term) ? w : 0;
				if (got > 0) hits.push([term, got]);
			}
			hits.sort((a, b) => b[1] - a[1]);
			return { name: p.name, score: hits.reduce((n, [, g]) => n + g, 0), hits: hits.slice(0, 2).map(([t]) => t) };
		}).sort((a, b) => b.score - a.score);
		let [best, second] = scored;
		if (best.score < ISLAND_MIN_SCORE || best.score < second.score * ISLAND_MARGIN) return null;
		return { name: best.name, hits: best.hits, score: Math.round(best.score * 10) / 10 };
	}

	/** The island a checklist line names (「🏝️ 建議放：運動（…）」, or a name the user typed after 🏝️); "" without one. */
	function islandOfLine(line) {
		let m = /🏝\uFE0F?\s*(?:建議放[：:]\s*)?([^｜|（(\n]+)/u.exec(String(line || ""));
		return m ? m[1].trim() : "";
	}

	// Also inside a folded callout (the 看板's 已匯入 list): "> - [x] …"
	const LINE_RE = /^(?:>[ \t]?)*([ \t]*[-*+][ \t]+\[([ xX])\][ \t]+(.*))$/;

	/**
	 * The checklist lines of an earlier note: [{ key, line (without "> "), checked, imported, score, grade (has the 🔔 mark),
	 * listedAt ("" on a line from before 0.41.0), folded (inside a callout: 已匯入 or 已過期) }].
	 */
	function parseListed(text) {
		let out = [];
		let seen = new Set();
		for (let raw of String(text || "").split("\n")) {
			let m = LINE_RE.exec(raw);
			if (!m) continue;
			let line = m[1];
			m = [m[0], m[2], m[3]];
			let doi = /https?:\/\/(?:dx\.)?doi\.org\/([^\s)>\]]+)/i.exec(m[2]);
			let pmid = /pubmed\.ncbi\.nlm\.nih\.gov\/(\d{1,9})/i.exec(m[2]);
			let key = doi ? "doi:" + screening.normalizeDOI(doi[1]) : pmid ? "pmid:" + pmid[1] : "";
			if (!key || seen.has(key)) continue;
			seen.add(key);
			out.push({
				key, line, checked: m[1] !== " ", imported: m[2].startsWith(IMPORTED_MARK), score: Number((/｜(\d{1,3}) 分：/.exec(m[2]) || [])[1]) || 0,
				grade: m[2].includes(GRADE_MARK), listedAt: (LISTED_RE.exec(m[2]) || [])[1] || "", folded: /^\s*>/.test(raw),
			});
		}
		return out;
	}

	function scheduleText(bot) {
		let s = [];
		if (bot.sources.pubmed) s.push("PubMed 每天");
		if (bot.sources.citations) s.push("被引用每週");
		return s.join("、") || "沒有開啟來源";
	}

	/** topicBot.expireWeeks as typed: 1–52, DEFAULT_EXPIRE_WEEKS when it is not a number. */
	function expireWeeks(v) {
		return Math.min(52, Math.max(1, Number.parseInt(v, 10) || DEFAULT_EXPIRE_WEEKS));
	}

	/** The day `weeks` weeks before `now` (YYYY-MM-DD): a line listed before it, and not restored since, has expired. */
	function expireCutoff(now, weeks) {
		return new Date(new Date(now).getTime() - expireWeeks(weeks) * 7 * DAY_MS).toISOString().slice(0, 10);
	}

	const GRADE_SETTING = "🔔 可能影響 GRADE：分類有 GRADE 表時，新的系統性回顧或 RCT 如果同時命中 PICO 卡的 P、I 和某個結果指標（結果名稱用概念卡片的同義詞轉成英文），就標出來並排在前面。只是提醒，讀過再決定要不要更新 GRADE。";

	/**
	 * The bot's note. run = { candidates (new, ranked), at, counts: { pubmed, citations }, errors, gradeOutcomes
	 * (outcomeTerms while the 🔔 mark is on and the collection has GRADE outcomes), refreshOnly (no search, the list
	 * only) }; the list keeps the earlier lines as they are (ticks, ✅ 已匯入) and adds the new ones (with the 🔔 ones
	 * and then the best first). opts.layout "board": 本次搜尋 as cards, the list open, the settings folded.
	 * opts.expire = { weeks, restoredAt, now } (pref topicBot.expire): lines from before 0.41.0 get today as their day;
	 * an unticked line without the 🔔 mark that was listed (or last restored) more than `weeks` weeks ago goes into the
	 * folded 「已過期」 list, which 待看 and its counts leave out.
	 */
	function buildBotSection(region, run, bot, opts = {}) {
		let old = parseListed(region);
		let fresh = run.candidates.filter(c => !old.some(o => o.key === c.key));
		let date = String(run.at || "").slice(0, 10);
		let expire = opts.expire || null;
		let rows = [
			...old.map((o) => {
				let line = o.line;
				let listedAt = o.listedAt;
				// With the fold on, a line written before the lines had a day counts from this run
				if (expire && date && !listedAt && !o.imported) {
					line = `${line}｜列入 ${date}`;
					listedAt = date;
				}
				return { key: o.key, line, checked: o.checked, imported: o.imported, score: o.score, grade: !!o.grade, listedAt, fresh: false };
			}),
			...fresh.map((c) => {
				let listed = Object.assign({}, c, { listedAt: c.listedAt || date });
				return { key: c.key, line: botLine(listed, false), checked: false, imported: false, score: c.rank.score, grade: !!c.grade, listedAt: listed.listedAt, fresh: true };
			}),
		];
		let imported = rows.filter(r => r.imported);
		let open = rows.filter(r => !r.imported);
		let weeks = expire ? expireWeeks(expire.weeks) : 0;
		let cutoff = expire ? expireCutoff(expire.now || run.at, weeks) : "";
		let restored = expire ? String(expire.restoredAt || "").slice(0, 10) : "";
		// Ticked and 🔔 lines never expire; the newest stay when the fold is full
		let expired = expire
			? open.filter(r => !r.fresh && !r.checked && !r.grade && [r.listedAt || date, restored].sort().pop() < cutoff)
				.sort((a, b) => String(b.listedAt).localeCompare(String(a.listedAt)) || (b.score - a.score))
			: [];
		let pending = open.filter(r => !expired.includes(r)).sort((a, b) => (b.checked - a.checked) || (b.grade - a.grade) || (b.score - a.score));
		let dropped = [...pending.slice(MAX_LISTED).filter(r => !r.checked), ...expired.slice(MAX_LISTED)];
		pending = pending.filter(r => !dropped.includes(r));
		expired = expired.slice(0, MAX_LISTED);
		let high = fresh.filter(c => c.rank.tier === "高").length;
		let ticked = pending.filter(r => r.checked).length;
		let flagged = pending.filter(r => r.grade).length;
		let board = opts.layout === "board";
		let parts = [];
		let gradeOutcomes = run.gradeOutcomes && run.gradeOutcomes.length ? run.gradeOutcomes : null;
		// 只重新整理清單 searched nothing: the header keeps the day of the last search
		let searched = run.refreshOnly ? String([bot.lastPubmed || "", bot.lastCitations || ""].sort().pop()).slice(0, 10) || date : date;
		let settingsLines = [
			`檢索式：\`${String(bot.query || "（沒有 PubMed 檢索式）").replace(/`/g, "'")}\``,
			`核心文獻（找引用它們的新文獻）：${bot.core.length ? bot.core.map(c => c.label).join("、") : "（沒有）"}`,
			bot.exclude && bot.exclude.length ? `排除詞（命中的扣 ${EXCLUDE_PENALTY} 分）：${bot.exclude.join("、")}` : "",
			`排程：${scheduleText(bot)}；在 Zotero 分類右鍵 → ZotMax ▸ 主題搜尋機器人 可以修改或立即搜尋。`,
			"分數（0–100，不用 AI）：主題詞出現在標題或摘要（介入權重最高）、每個概念都出現、研究設計（系統性回顧、RCT 較高）、引用核心文獻、近一年發表。分數只幫你排順序，要不要看、要不要納入由你決定。",
			gradeOutcomes ? GRADE_SETTING : "",
			...(gradeOutcomes || []).filter(o => !o.terms.length).map(o => `結果指標「${o.name}」沒有英文詞，機器人比對不到：到 設定 → 整理 → 同義詞表 加一行「${o.name} = 英文詞」（例如「跌倒率 = falls」）。`),
			"勾選想讀的（`- [x]`），回到 Zotero 在分類上按右鍵 → ZotMax ▸ 匯入主題搜尋機器人勾選的文獻；沒勾的不會進文獻庫。",
			run.islands ? `🏝️ 建議放哪座島：比對各子分類文獻的 MeSH／關鍵詞、標題用詞和 AI 筆記的介入與結果，匯入時放進那個子分類。不同意就改成別的子分類名稱，或刪掉「🏝️」那段，就放在「${bot.name}」本身。` : "",
		].filter(Boolean);
		if (board) {
			parts.push(core.metaFold(`🤖 搜尋機器人 · ${bot.name} · ${searched} 搜尋`, settingsLines));
			let cards = [
				run.refreshOnly
					? core.kpiCard("本次新候選", "—", "只重新整理清單")
					: core.kpiCard("本次新候選", `${fresh.length} 篇`, [run.counts.pubmed ? `PubMed ${run.counts.pubmed}` : "", run.counts.citations ? `被引用 ${run.counts.citations}` : ""].filter(Boolean).join(" · ") || "沒有新的"),
				core.kpiCard("高相關", `${high} 篇`, "⭐⭐⭐ 60 分以上"),
				core.kpiCard("待看", `${pending.length} 篇`, ticked ? `已勾選 ${ticked} 篇，可以匯入了` : "勾選後回 Zotero 匯入"),
				flagged ? core.kpiCard("可能影響 GRADE", `${flagged} 篇`, "讀過再決定要不要更新 GRADE") : "",
			].filter(Boolean);
			let designs = new Map();
			for (let c of fresh) designs.set(c.rank.design || "其他", (designs.get(c.rank.design || "其他") || 0) + 1);
			// Ties in DESIGNS order (臨床指引 first), 其他 last
			let order = label => {
				let i = DESIGNS.findIndex(d => d.label === label);
				return i < 0 ? DESIGNS.length : i;
			};
			if (fresh.length) {
				cards.push(core.chartCard("新候選的分數", core.barRows(TIERS.map(([, stars, label]) => [`${stars} ${label}`, fresh.filter(c => c.rank.tier === label).length]), 3)));
				cards.push(core.chartCard("研究設計", core.barRows([...designs].sort((a, b) => (b[1] - a[1]) || (order(a[0]) - order(b[0]))), 5, 6)));
			}
			parts.push(core.boardBlock("本次搜尋", cards, `${scheduleText(bot)} · 上次搜尋 ${searched}`));
		}
		else {
			parts.push(core.callout("info", `🤖 搜尋機器人：${bot.name}（${searched} 搜尋）`, settingsLines.join("\n"), false));
		}
		for (let e of run.errors || []) parts.push(`> [!warning] ${e}`);
		let zh = chineseRow(run.chinese);
		if (zh) parts.push(zh);
		parts.push(`## 待看（${pending.length} 篇）`, pending.length ? pending.map(r => r.line).join("\n") : "（目前沒有候選文獻）");
		if (expired.length) {
			let hint = `超過 ${weeks} 週沒有處理的候選收在這裡，沒有刪除；勾選一樣會匯入。要全部放回待看：在 Zotero 分類上按右鍵 → ZotMax ▸ 主題搜尋機器人：建立或修改 → 「把過期的候選放回待看」。`;
			parts.push(core.foldBlock(`已過期（${expired.length} 篇）`, `${expired.map(r => r.line).join("\n")}\n\n${hint}`));
		}
		if (imported.length) {
			let list = imported.map(r => r.line).join("\n");
			parts.push(board ? core.foldBlock(`已匯入（${imported.length} 篇）`, list) : `## 已匯入（${imported.length} 篇）\n\n${list}`);
		}
		let highPending = pending.filter(r => /^\s*[-*+]\s+\[[ xX]\]\s+⭐⭐⭐/.test(r.line)).length;
		return {
			section: parts.join("\n\n"), listed: rows.map(r => r.key), dropped: dropped.map(r => r.key), fresh: fresh.length, high, pending: pending.length, highPending,
			expired: expired.length, grade: flagged,
		};
	}

	/**
	 * The Chinese databases the bot can't search (no API): a row of links with the PICO card's Chinese terms.
	 * chinese = { query, targets: search-links.js buildTarget()s, logLink }; a target without a search URL opens its
	 * start page, with the words to paste shown beside it. logLink (set while the 檢索日誌 is on: the log note, "" when
	 * it has no path yet) asks to record the search there and links it.
	 */
	function chineseRow(chinese) {
		if (!chinese || !chinese.query || !(chinese.targets || []).length) return "";
		let links = chinese.targets.map(t => (t.copy ? `[${t.name}](${t.url})（貼上 \`${t.query.replace(/`/g, "'")}\`）` : `[${t.name}](${t.url})`));
		let logOn = chinese.logLink !== undefined && chinese.logLink !== null;
		if (chinese.logLink) links.push(`[[${chinese.logLink}|📝 檢索日誌]]`);
		return `> [!zm-links] 中文文獻（機器人查不到，${logOn ? "查完請記到檢索日誌" : "請自己查"}）\n> ${links.join(" · ")}`;
	}

	/** The words to search the Chinese databases with: each PICO element's first Chinese term. */
	function chineseQuery(cardBlocks) {
		let words = (cardBlocks || []).map(b => (b.terms || []).find(t => /[㐀-鿿豈-﫿]/.test(t))).filter(Boolean);
		return words.join(" ");
	}

	/**
	 * What the topic page, the home page and the progress report show of each bot: [{ path, name, link,
	 * pending, high, imported (those whose time passes `within`, else all), at }], the bots that have a note.
	 */
	function botSummaries(bots, within) {
		let inPeriod = at => !within || within(at);
		return Object.values(bots || {}).map(normalizeBot).filter(b => b.notePath).map(b => ({
			path: b.path || b.name,
			name: b.name,
			link: b.notePath,
			pending: b.stats.pending || 0,
			high: b.stats.high || 0,
			imported: b.imports.filter(i => inPeriod(i.at)).reduce((n, i) => n + i.n, 0),
			at: b.stats.at || "",
			// each import (the planet map's island log)
			imports: b.imports.filter(i => inPeriod(i.at)),
		}));
	}

	function frontmatterFor(bot, run, stats) {
		return {
			title: `${bot.name}${NOTE_SUFFIX}`,
			type: "topic-bot",
			zotero_collection: bot.collectionKey,
			collection_path: bot.path || bot.name,
			bot_query: bot.query || "",
			bot_new: stats.fresh,
			bot_pending: stats.pending,
			last_generated: run.at || "",
		};
	}

	/** The whole note: the managed region replaced, everything else the user's. */
	function buildBotNote(existing, run, bot, opts = {}) {
		let region = "";
		if (existing) {
			let s = /^%% zotero-bridge:start.*%%$/m.exec(existing);
			let e = /^%% zotero-bridge:end %%$/m.exec(existing);
			if (s && e && e.index > s.index) region = existing.slice(s.index, e.index);
		}
		let built = buildBotSection(region, run, bot, opts);
		let fm = frontmatterFor(bot, run, built);
		let block = `${core.MARK_START}\n\n${built.section}\n\n${core.MARK_END}`;
		let classes = core.pageClasses(existing ? core.splitFrontmatter(existing).frontmatter : "", opts.layout === "board" ? [core.NOTE_CLASS, core.REVIEW_CLASS] : []);
		let text;
		if (!existing) {
			text = core.buildFrontmatter(Object.assign(fm, { tags: ["新文獻", "搜尋機器人"].map(core.tagToObsidian), cssclasses: classes || "" }), null)
				+ `\n# ${bot.name}${NOTE_SUFFIX}\n\n${block}\n\n## ${USER_HEADING}\n\n`;
		}
		else {
			let { frontmatter, body } = core.splitFrontmatter(existing);
			let f = frontmatter || "";
			for (let [k, v] of Object.entries(fm)) {
				if (v === "" || v === null || v === undefined) continue;
				f = core.setFrontmatterValue(f, k, v);
			}
			if (classes) f = core.setFrontmatterValue(f, "cssclasses", classes);
			else if (/^cssclasses:/m.test(f)) f = core.setFrontmatterValue(f, "cssclasses", []);
			let s = /^%% zotero-bridge:start.*%%$/m.exec(body);
			let e = /^%% zotero-bridge:end %%$/m.exec(body);
			body = s && e && e.index > s.index
				? body.slice(0, s.index) + block + body.slice(e.index + e[0].length)
				: body.replace(/\s*$/, "\n\n") + block + "\n";
			text = `---\n${f.replace(/\n+$/, "")}\n---\n${body.replace(/^\n?/, "\n")}`;
		}
		return { text, stats: built };
	}

	/** Which sources are due: PubMed once a day, the citations once a week (10 minutes' slack). */
	function dueSources(bot, now) {
		let t = new Date(now).getTime();
		let age = last => (last ? t - new Date(last).getTime() : Infinity);
		return {
			pubmed: !!(bot.sources.pubmed && bot.query) && age(bot.lastPubmed) >= PUBMED_EVERY_MS - 600000,
			citations: !!(bot.sources.citations && bot.core.length) && age(bot.lastCitations) >= CITATIONS_EVERY_MS - 600000,
		};
	}

	/** YYYY-MM-DD of the day before the last run (publication dates are coarse), or `days` back. */
	function sinceDate(last, days, now) {
		let t = last ? new Date(last).getTime() - 24 * 3600 * 1000 : new Date(now).getTime() - days * 24 * 3600 * 1000;
		return new Date(t).toISOString().slice(0, 10);
	}

	function normalizeBot(b) {
		b = b && typeof b === "object" ? b : {};
		let days = Math.floor(Number(b.days));
		return {
			name: String(b.name || "").trim(),
			path: String(b.path || b.name || "").trim(),
			libraryID: b.libraryID,
			collectionKey: String(b.collectionKey || ""),
			query: String(b.query || "").trim(),
			generated: String(b.generated || "").trim(),
			exclude: (Array.isArray(b.exclude) ? b.exclude : parseExclude(b.exclude)).map(String).slice(0, 30),
			core: (Array.isArray(b.core) ? b.core : []).filter(c => c && (c.doi || c.pmid)).slice(0, MAX_CORE)
				.map(c => ({ key: String(c.key || ""), label: String(c.label || c.doi || c.pmid), doi: screening.normalizeDOI(c.doi), pmid: String(c.pmid || ""), openalex: String(c.openalex || "") })),
			sources: { pubmed: !b.sources || b.sources.pubmed !== false, citations: !b.sources || b.sources.citations !== false },
			days: days > 0 && days <= 365 ? days : DEFAULT_DAYS,
			lastPubmed: b.lastPubmed || "",
			lastCitations: b.lastCitations || "",
			seen: (Array.isArray(b.seen) ? b.seen : []).map(String).slice(-SEEN_LIMIT),
			createdAt: b.createdAt || "",
			notePath: String(b.notePath || ""),
			stats: b.stats && typeof b.stats === "object"
				? { pending: Number(b.stats.pending) || 0, high: Number(b.stats.high) || 0, expired: Number(b.stats.expired) || 0, at: String(b.stats.at || "") }
				: { pending: 0, high: 0, expired: 0, at: "" },
			imports: (Array.isArray(b.imports) ? b.imports : []).filter(i => i && i.at && Number(i.n) > 0).map(i => ({ at: String(i.at), n: Number(i.n) })).slice(-100),
			restoredAt: /^\d{4}-\d{2}-\d{2}/.test(String(b.restoredAt || "")) ? String(b.restoredAt) : "",
			aiNotes: b.aiNotes === true,
		};
	}

	// ---------- Zotero side ----------

	// Test hooks: fetch, now, ask (replaces the setup dialog), confirm
	let runtime = {
		fetch: (url, init) => scope.fetch(url, init),
		now: () => new Date(),
	};

	function ZB() {
		return scope.ZB;
	}

	function pref(key) {
		return Zotero.Prefs.get(PREF + key, true);
	}

	function readBots() {
		try {
			let all = JSON.parse(pref("topicBot.bots") || "{}");
			return all && typeof all === "object" && !Array.isArray(all) ? all : {};
		}
		catch (e) {
			return {};
		}
	}

	function writeBots(all) {
		Zotero.Prefs.set(PREF + "topicBot.bots", JSON.stringify(all), true);
	}

	function scopeKey(collection) {
		return `${ZB().adapter.libraryInfo(collection.libraryID).path}/collections/${collection.key}`;
	}

	function botFor(collection) {
		let raw = readBots()[scopeKey(collection)];
		return raw ? normalizeBot(raw) : null;
	}

	function saveBot(collection, bot) {
		let all = readBots();
		let path = collection.name;
		try {
			path = ZB().adapter.collectionPath(collection) || collection.name;
		}
		catch (e) {}
		all[scopeKey(collection)] = normalizeBot(Object.assign({}, bot, { name: collection.name, path, libraryID: collection.libraryID, collectionKey: scopeKey(collection) }));
		writeBots(all);
		init();
		return normalizeBot(all[scopeKey(collection)]);
	}

	function deleteBot(collection) {
		let all = readBots();
		delete all[scopeKey(collection)];
		writeBots(all);
	}

	// Feature switches (features.js): checked live; always on when this file runs without them (Node tests)
	function featureOn() {
		let f = ZB() && ZB().features;
		return !f || f.isEnabled(FEATURE);
	}

	function featureOff() {
		ZB().main.notifyFeatureOff(FEATURE);
		return null;
	}

	function notify(text) {
		ZB().main.notify(HEADLINE, text);
	}

	/**
	 * The notes folder the bot's list goes to (an Obsidian vault or a plain folder); without one, main.notesPlace asks
	 * once whether to use a plain folder (design 1.0.0 §2.2). null when the user cancels (nothing more is said).
	 */
	async function notesPlace(win) {
		try {
			return await ZB().main.notesPlace(HEADLINE, { purpose: PLACE_PURPOSE, win });
		}
		catch (e) {
			ZB().main.notify("ZotMax 設定有誤", String(e.message || e));
			return null;
		}
	}

	/**
	 * The PICO card's search string and question type for a collection, if it has a card. The string has the comparison (C)
	 * only when 「PICO 檢索式包含對照組」 asks for it, as everywhere else; blocks keep C, for ranking. withC: the string
	 * with C, which bots were given up to 1.5.0 ("" when it is the same).
	 */
	function cardInfo(collection) {
		try {
			let pico = ZB().pico;
			let card = pico && pico.cardFor(collection);
			let full = card ? pico.cardQuery(card) : null;
			if (!full) return null;
			let q = pico.searchQuery(card) || { en: "", blocks: [] };
			return { query: q.en || "", withC: full.en !== q.en ? full.en : "", blocks: full.blocks || [], zh: chineseQuery(q.blocks), type: card.type || "" };
		}
		catch (e) {
			Zotero.logError(e);
			return null;
		}
	}

	/** How many parts AND joins in a string, not looking inside quotes and parentheses. */
	function andParts(query) {
		let bare = String(query || "").replace(/"[^"]*"/g, "x");
		for (let was = ""; was !== bare;) {
			was = bare;
			bare = bare.replace(/\([^()]*\)/g, "x");
		}
		return bare.split(/\sAND\s/).filter(p => p.trim()).length;
	}

	/**
	 * Is the bot's string still one with C that ZotMax filled in up to 1.5.0? The new one finds more. The words on the
	 * card may have changed since, so the parts are counted: P, I, C and O, one more than ZotMax fills in now.
	 */
	function hasOldQuery(bot, card) {
		return !!(bot && card && card.query && card.withC && bot.query.trim() && bot.query.trim() === bot.generated.trim()
			&& andParts(bot.query) >= andParts(card.withC));
	}

	/** The PICO card's question type for a collection ("" without a card), whether or not it has terms yet. */
	function cardType(collection) {
		try {
			let pico = ZB().pico;
			let card = pico && pico.cardFor(collection);
			return (card && card.type) || "";
		}
		catch (e) {
			Zotero.logError(e);
			return "";
		}
	}

	/**
	 * What gradeFlag needs for a collection, or null (the 🔔 option off, the GRADE feature off, no GRADE table with a
	 * named outcome, any trouble): the outcomes' English words (concepts.js aliases, the PICO card's 檢索詞表 O element)
	 * and the PICO keys (and the P and I words) the profile has.
	 */
	function gradeContext(collection, profile) {
		if (pref("topicBot.gradeFlag") === false) return null;
		try {
			let zb = ZB();
			if (!zb.grade || (zb.features && !zb.features.isEnabled("grade"))) return null;
			let table = zb.grade.tableFor(collection);
			let outcomes = table ? zb.grade.normalizeTable(table).outcomes.filter(o => o.name) : [];
			if (!outcomes.length) return null;
			let aliasGroups = zb.concepts ? zb.concepts.parseAliases(pref("concepts.aliases") || "").groups : [];
			let card = zb.pico ? zb.pico.cardFor(collection) : null;
			let vocab = card && card.vocab && typeof card.vocab === "object" ? card.vocab : null;
			// 意義／經驗 cards keep the outcome side under c (PICo)
			let side = vocab && !vocab.o && vocab.c ? "c" : "o";
			return {
				outcomes: outcomeTerms(outcomes, { aliasGroups, vocabO: vocab ? vocab[side] || null : null, cardO: card ? card[side] || "" : "" }),
				picoKeys: ["P", "I"].filter(k => (profile || []).some(el => el.key === k)),
				piTerms: (profile || []).filter(el => el.key === "P" || el.key === "I").flatMap(el => el.terms || []),
			};
		}
		catch (e) {
			Zotero.logError(e);
			return null;
		}
	}

	/**
	 * Core-paper choices for the dialog: the collection's items with a DOI or PMID, those included at
	 * full text first, then those read or cited; `picked` marks the bot's (or, for a new bot, those).
	 */
	function coreChoices(collection, bot) {
		let cfg = screening.config();
		let statusCfg = ZB().status ? ZB().status.config() : {};
		let rows = [];
		for (let item of ZB().adapter.itemsInCollection(collection, true)) {
			let id = citationChase.itemIdentity(item);
			if (!id.doi && !id.pmid) continue;
			let tags = item.getTags().map(t => t.tag);
			let included = screening.readState(tags, cfg).ft === "include";
			let status = ZB().status ? ZB().status.zoteroStatus(tags, statusCfg) : "";
			rows.push(Object.assign(id, { rank: included ? 0 : ["已引用", "已讀"].includes(status) ? 1 : 2, why: included ? "全文納入" : status }));
		}
		rows.sort((a, b) => a.rank - b.rank || String(a.label).localeCompare(String(b.label)));
		let keys = bot ? new Set(bot.core.map(c => c.key)) : new Set(rows.filter(r => r.rank < 2).slice(0, MAX_CORE).map(r => r.key));
		return rows.map(r => Object.assign(r, { picked: keys.has(r.key) }));
	}

	const HTML_NS = "http://www.w3.org/1999/xhtml";

	/**
	 * The setup dialog: the search string (with a test button), the core papers, the sources; with expired candidates
	 * (init.expired) a button that puts them back into 待看.
	 * Resolves { query, core: [keys], sources, action: "save"|"run"|"delete"|"restore" } or null.
	 */
	function askSetup(win, init) {
		if (runtime.ask) return Promise.resolve(runtime.ask(init));
		let doc = win && win.document;
		let dialog = null;
		try {
			dialog = doc.createElementNS(HTML_NS, "dialog");
		}
		catch (e) {}
		if (!dialog || typeof dialog.showModal !== "function") return Promise.resolve(askWithPrompt(win, init));
		return new Promise((resolve) => {
			let el = (tag, style, text) => {
				let e = doc.createElementNS(HTML_NS, tag);
				if (style) e.setAttribute("style", style);
				if (text !== undefined) e.textContent = text;
				return e;
			};
			let action = "";
			dialog.setAttribute("style", "width: min(680px, 94vw); padding: 16px 18px; border: 1px solid rgba(128,128,128,0.5); border-radius: 8px; background: Canvas; color: CanvasText; font: message-box;");
			let head = el("div", "font-size: 1.15em; font-weight: 600;", `主題搜尋機器人：${init.name}`);
			let intro = el("div", "opacity: 0.8; margin: 4px 0 8px;", "機器人定期查 PubMed 和「引用核心文獻的新研究」，依你的主題排序並寫出理由，列成勾選清單（筆記資料夾裡的一則筆記）；你勾選的才會匯入 Zotero。不用 AI。");
			let qLabel = el("div", "font-weight: 600; margin-top: 8px;", "PubMed 檢索式");
			let qHint = el("div", "opacity: 0.75; font-size: 0.92em; margin: 2px 0 4px;", init.oldQuery
				? `這裡換成了不含 C（對照）的檢索式，因為加上 C 常常找不到文獻。按儲存才會換。想保留原來的，就貼回這一串：${init.oldQuery}`
				: init.cardQuery
				? "已從這個分類的 PICO 問題卡帶入；請到 MeSH Database 確認主題詞再調整。"
				// The user's own string, or a card without English words
				: init.hasCard
				? (init.query ? "" : "PICO 問題卡還沒有英文詞，PubMed 要用英文找：先在問題卡補上英文，或直接在這裡貼上檢索式。")
				: "這個分類還沒有 PICO 問題卡：可以貼上你的檢索式，或先建立問題卡（排序也會用到 P、I、C、O）。");
			let query = el("textarea", "width: 100%; box-sizing: border-box; font: inherit; resize: vertical;");
			query.setAttribute("rows", "3");
			query.value = init.query || "";
			let testRow = el("div", "display: flex; gap: 8px; align-items: baseline; margin-top: 4px;");
			let test = el("button", "", "測試檢索式");
			test.setAttribute("type", "button");
			// The result line and 記入檢索日誌 in one box (the 檢索式體檢 goes below it)
			let testBox = el("div", "flex: 1;");
			testBox.setAttribute("data-zb", "bot-test");
			let testOut = el("span", "opacity: 0.85;");
			let logBtn = el("button", "margin-left: 8px;", "記入檢索日誌");
			logBtn.setAttribute("type", "button");
			logBtn.hidden = true;
			let lastDetail = null;
			logBtn.addEventListener("click", () => {
				if (lastDetail && init.logTest) Promise.resolve(init.logTest(lastDetail)).catch(e => Zotero.logError(e));
			});
			// 檢索式體檢 below the result (pref queryCheck.enabled): only for a query the user wrote or changed; read
			// out when it changes
			let check = el("div", "margin-top: 4px;");
			check.setAttribute("data-zb", "query-check");
			check.setAttribute("aria-live", "polite");
			check.hidden = true;
			let showCheck = (refocus = false) => {
				check.replaceChildren();
				let qc = queryCheck();
				check.hidden = !(qc && lastDetail);
				if (check.hidden) return;
				let view = pubmedWatch.queryCheckView(qc, lastDetail, { generated: init.generated || "", type: init.type || "" });
				let head = el("div", "");
				head.append(el("span", "font-weight: 600;", view.title), el("span", "opacity: 0.75; font-size: 0.92em;", view.scope));
				check.append(head, ...view.lines.map(line => el("div", "", line)));
				if (view.retest) {
					let again = el("button", "margin-top: 4px;", view.retest);
					again.setAttribute("type", "button");
					again.setAttribute("data-zb", "retest");
					// The same test as 測試檢索式, with what the query box holds now
					again.addEventListener("click", runTest);
					check.append(again);
					// Re-tested from this button: focus goes to the new one
					if (refocus) again.focus();
				}
			};
			testBox.append(testOut, logBtn, check);
			testRow.append(test, testBox);
			let runTest = async (event) => {
				let fromRetest = !!(event && event.currentTarget && event.currentTarget.getAttribute("data-zb") === "retest");
				testOut.textContent = "查詢中…";
				lastDetail = null;
				logBtn.hidden = true;
				// The block stays, its button disabled, until the answer comes back (then focus moves to the new button)
				for (let b of check.querySelectorAll("button")) b.disabled = true;
				try {
					let d = await init.test(query.value.trim());
					lastDetail = d;
					testOut.textContent = d.text;
					logBtn.hidden = !init.logTest;
				}
				catch (e) {
					testOut.textContent = `⚠️ ${e.message || e}`;
					showCheck();
					if (fromRetest) test.focus();
					return;
				}
				try {
					showCheck(fromRetest);
				}
				catch (e) {
					Zotero.logError(e);
					check.hidden = true;
				}
			};
			test.addEventListener("click", runTest);
			let xLabel = el("div", "font-weight: 600; margin-top: 12px;", "排除詞（選填）");
			let xHint = el("div", "opacity: 0.75; font-size: 0.92em; margin: 2px 0 4px;", `標題或摘要有這些詞的文獻扣 ${EXCLUDE_PENALTY} 分、排到後面（不會刪掉），理由會寫出是哪個詞。以逗號或換行分開，例如：children, pediatric, animal；字尾加 * 表示開頭相同的字都算（child* 包含 children、childhood）`);
			let exclude = el("input", "width: 100%; box-sizing: border-box; font: inherit;");
			exclude.setAttribute("type", "text");
			exclude.value = (init.exclude || []).join(", ");
			let cLabel = el("div", "font-weight: 600; margin-top: 12px;", `核心文獻（最多 ${MAX_CORE} 篇；機器人每週找引用它們的新研究）`);
			let list = el("div", "max-height: 200px; overflow: auto; border: 1px solid rgba(128,128,128,0.35); border-radius: 6px; padding: 4px 8px; margin-top: 4px;");
			let boxes = [];
			if (!init.choices.length) list.append(el("div", "opacity: 0.75;", "這個分類沒有含 DOI 或 PMID 的文獻。"));
			for (let c of init.choices) {
				let row = el("label", "display: block; margin: 2px 0;");
				let box = el("input");
				box.setAttribute("type", "checkbox");
				box.checked = c.picked;
				row.append(box, doc.createTextNode(` ${c.label}${c.why ? `（${c.why}）` : ""} — ${String(c.title || "").slice(0, 80)}`));
				list.append(row);
				boxes.push([box, c.key]);
			}
			let sLabel = el("div", "font-weight: 600; margin-top: 12px;", "來源");
			let src = (label, on) => {
				let row = el("label", "display: block; margin: 2px 0;");
				let box = el("input");
				box.setAttribute("type", "checkbox");
				box.checked = on;
				row.append(box, doc.createTextNode(` ${label}`));
				return { row, box };
			};
			let pubmed = src("PubMed（每天查一次新收錄的文獻）", init.sources.pubmed);
			let citations = src("引用核心文獻的新研究（OpenAlex，每週一次）", init.sources.citations);
			// The AI note queue after 匯入勾選的文獻 (main.run, ai "missing"): the papers come from PubMed or OpenAlex, never an AI
			let aiNotes = src("勾選匯入後，排進 AI 筆記（照 設定 → AI 的服務商；文獻一律來自 PubMed 或 OpenAlex）", !!init.aiNotes);
			aiNotes.row.setAttribute("data-zb", "bot-ai-notes");
			let buttons = el("div", "display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px;");
			let mk = (text, a, bold) => {
				let b = el("button", bold ? "font-weight: 600;" : "", text);
				b.setAttribute("type", "button");
				b.addEventListener("click", () => {
					action = a;
					dialog.close(a ? "ok" : "cancel");
				});
				return b;
			};
			if (init.exists) buttons.append(mk("刪除機器人", "delete"));
			if (init.expired > 0) {
				let restore = mk(`把過期的 ${init.expired} 篇放回待看`, "restore");
				restore.setAttribute("data-zb", "restore");
				buttons.append(restore);
			}
			buttons.append(mk("取消", ""), mk("儲存", "save"), mk("儲存並立即搜尋", "run", true));
			dialog.append(head, intro, qLabel, qHint, query, testRow, xLabel, xHint, exclude, cLabel, list, sLabel, pubmed.row, citations.row, aiNotes.row, buttons);
			dialog.addEventListener("close", () => {
				let result = action ? {
					action,
					query: query.value.replace(/\s+/g, " ").trim(),
					exclude: parseExclude(exclude.value),
					core: boxes.filter(([b]) => b.checked).map(([, k]) => k).slice(0, MAX_CORE),
					sources: { pubmed: pubmed.box.checked, citations: citations.box.checked },
					aiNotes: aiNotes.box.checked,
				} : null;
				dialog.remove();
				resolve(result);
			}, { once: true });
			(doc.body || doc.documentElement).append(dialog);
			try {
				dialog.showModal();
			}
			catch (e) {
				Zotero.logError(e);
			}
			if (!dialog.open) {
				dialog.remove();
				resolve(askWithPrompt(win, init));
			}
		});
	}

	function askWithPrompt(win, init) {
		let query = { value: init.query || "" };
		if (!Services.prompt.prompt(win, "主題搜尋機器人", `「${init.name}」的 PubMed 檢索式（核心文獻用預設：全文納入或已讀的文獻）`, query, null, {})) return null;
		return { action: "run", query: query.value.trim(), exclude: init.exclude || [], core: init.choices.filter(c => c.picked).map(c => c.key), sources: init.sources, aiNotes: !!init.aiNotes };
	}

	/**
	 * 「測試檢索式」 with everything it learned: { text (the line the dialog shows), query, sent, count, recentCount, days,
	 * translation, translationSet, lists, warnings, at }. 記入檢索日誌 and the 檢索式體檢 read it.
	 */
	async function testDetail(query) {
		if (!query) throw new Error("請先輸入檢索式");
		let ncbi = await pubmedWatch.ncbiSettings();
		let ctx = { ncbi, throttle: pubmedWatch.createThrottle(ncbi.apiKey ? 10 : 3), requests: [] };
		let all = pubmedWatch.parseESearch(await pubmedWatch.getJSON(pubmedWatch.esearchURL(query, { retmax: 0 }, ncbi), ctx));
		let recent = pubmedWatch.parseESearch(await pubmedWatch.getJSON(pubmedWatch.esearchURL(query, { retmax: 0, reldate: DEFAULT_DAYS }, ncbi), ctx));
		return {
			text: `符合 ${all.count} 篇；最近 ${DEFAULT_DAYS} 天新收錄 ${recent.count} 篇` + (all.warnings.length ? `；⚠️ ${all.warnings.join("；")}` : ""),
			query, sent: query, count: all.count, recentCount: recent.count, days: DEFAULT_DAYS,
			translation: all.translation, translationSet: all.translationSet, lists: all.lists, warnings: all.warnings, at: runtime.now().toISOString(),
		};
	}

	function testQuery(query) {
		return testDetail(query).then(d => d.text);
	}

	// 檢索式體檢 (query-check.js) while its option is on; null when off or not loaded
	function queryCheck() {
		return (pref("queryCheck.enabled") !== false && ZB() && ZB().queryCheck) || null;
	}

	// 檢索日誌 (search-log.js) while its switch is on
	function searchLog() {
		let log = ZB() && ZB().searchLog;
		let f = ZB() && ZB().features;
		return log && (!f || f.isEnabled("searchLog")) ? log : null;
	}

	/** 「主題搜尋機器人：建立或修改」 for a collection. */
	async function setup(collection) {
		if (!featureOn()) return featureOff();
		if (!collection) {
			notify("請先在左側選取一個主題分類。");
			return null;
		}
		let bot = botFor(collection);
		let card = cardInfo(collection);
		let choices = coreChoices(collection, bot);
		// What ZotMax put in the box: the card's query now, and the one this bot was saved with untouched
		let old = hasOldQuery(bot, card);
		let generated = [card ? card.query : "", bot && !old ? bot.generated : ""].filter(Boolean);
		let win = Zotero.getMainWindow();
		let answer = await askSetup(win, {
			name: collection.name,
			exists: !!bot,
			// 已過期 at the last run: 「把過期的 n 篇放回待看」
			expired: bot ? bot.stats.expired : 0,
			// A string that is still ZotMax's own with C: the one without C, saved only when the user saves
			query: bot && !old ? bot.query : (card ? card.query : ""),
			oldQuery: old ? bot.query : "",
			cardQuery: !!(card && card.query) && (!bot || bot.query === card.query),
			hasCard: !!card,
			exclude: bot ? bot.exclude : [],
			choices,
			sources: bot ? bot.sources : { pubmed: true, citations: true },
			aiNotes: bot ? bot.aiNotes : false,
			test: testDetail,
			// The 檢索式體檢 skips those; the card type (even a card without terms yet) picks its count sentence
			generated,
			type: cardType(collection),
			// 記入檢索日誌 after a successful test, while the log is on
			logTest: searchLog() ? d => searchLog().addFromTest(win, d, { origin: "bot-test", collection }) : null,
		});
		if (!answer) return null;
		if (answer.action === "delete") {
			if (!Services.prompt.confirm(Zotero.getMainWindow(), "主題搜尋機器人", `要刪除「${collection.name}」的搜尋機器人嗎？筆記資料夾裡的清單筆記會留著。`)) return null;
			deleteBot(collection);
			notify(`已刪除「${collection.name}」的搜尋機器人。`);
			return { deleted: true };
		}
		// A bot without a notes folder could never run: ask for one before saving (cancelled: nothing saved)
		if (!(await notesPlace(win))) return null;
		if (answer.action === "restore") {
			if (!bot) return null;
			// Everything listed before now counts from now: the list is rewritten without searching
			saveBot(collection, Object.assign({}, bot, { restoredAt: runtime.now().toISOString() }));
			return run(collection, { manual: true, refreshOnly: true });
		}
		let byKey = new Map(choices.map(c => [c.key, c]));
		let oldCore = new Map((bot ? bot.core : []).map(c => [c.key, c]));
		let saved = saveBot(collection, Object.assign({}, bot || { createdAt: runtime.now().toISOString() }, {
			query: answer.query,
			// Another string starts like a new bot, bot.days back: what the old one missed is found too (never a paper listed before)
			lastPubmed: bot && String(answer.query || "").trim() === bot.query.trim() ? bot.lastPubmed : "",
			// Kept only while the query is still ZotMax's own, so a later card edit does not make it look like the user's
			generated: generated.find(g => g.trim() === String(answer.query || "").trim()) || "",
			exclude: Array.isArray(answer.exclude) ? answer.exclude : parseExclude(answer.exclude),
			sources: answer.sources,
			// An answer without it (an older test hook) keeps what the bot had
			aiNotes: typeof answer.aiNotes === "boolean" ? answer.aiNotes : !!(bot && bot.aiNotes),
			core: answer.core.map(k => byKey.get(k)).filter(Boolean)
				.map(c => ({ key: c.key, label: c.label, doi: c.doi, pmid: c.pmid, openalex: (oldCore.get(c.key) || {}).openalex || "" })),
		}));
		if (!saved.query && !saved.core.length) {
			notify("機器人已儲存，但沒有檢索式也沒有核心文獻，不會找到任何東西。");
			return { saved };
		}
		if (answer.action === "run") return run(collection, { manual: true });
		notify(`已儲存「${collection.name}」的搜尋機器人：${scheduleText(saved)}。`);
		return { saved };
	}

	async function fetchText(url, ctx) {
		for (let attempt = 0; ; attempt++) {
			await ctx.throttle.wait();
			ctx.requests.push(url);
			let res = await runtime.fetch(url, { method: "GET" });
			let text = await res.text();
			if (res.status === 429 && attempt < 2) continue;
			if (!res.ok) throw new Error(`PubMed 連線失敗（HTTP ${res.status}）`);
			return text;
		}
	}

	/** PubMed: new PMIDs since the last run, with their records. */
	async function searchPubMed(bot, now, seen) {
		let ncbi = await pubmedWatch.ncbiSettings();
		let ctx = { ncbi, throttle: pubmedWatch.createThrottle(ncbi.apiKey ? 10 : 3), requests: [] };
		let win = pubmedWatch.searchWindow({ days: bot.days }, bot.lastPubmed, now);
		let search = pubmedWatch.parseESearch(await pubmedWatch.getJSON(pubmedWatch.esearchURL(bot.query, Object.assign({ retmax: MAX_PUBMED }, win), ncbi), ctx));
		let ids = search.ids.filter(id => !seen.has("pmid:" + id));
		let records = [];
		for (let i = 0; i < ids.length; i += EFETCH_CHUNK) {
			let url = pubmedWatch.eutilsURL("efetch", { db: "pubmed", id: ids.slice(i, i + EFETCH_CHUNK).join(","), retmode: "xml" }, ncbi);
			records.push(...parseEFetch(await fetchText(url, ctx)));
		}
		let warnings = [...search.warnings];
		if (search.count > search.ids.length) warnings.push(`PubMed 符合 ${search.count} 篇，只看最新的 ${search.ids.length} 篇；請縮小檢索式`);
		return { records, warnings, count: search.count, window: win };
	}

	/**
	 * The run's exploratory drafts in the collection's 檢索日誌 (one per source that ran: PubMed with the Entrez-date
	 * window it searched, the citing works from OpenAlex). Never throws. sentQuery is the term exactly as sent; the
	 * window went as URL parameters, so it is only in limits (like pubmed-watch's draft).
	 */
	async function logDrafts(collection, bot, pubmed, cites, now) {
		let log = searchLog();
		if (!log) return;
		let date = pubmedWatch.localDate(now);
		if (pubmed) {
			let { mindate, maxdate } = pubmed.window;
			await log.autoDraft(collection, {
				origin: "topic-bot", database: "PubMed", sourceTag: SOURCE_TAGS.pubmed, platform: "PubMed（NCBI）", query: bot.query,
				sentQuery: bot.query, hits: pubmed.count, date,
				limits: `Entrez 日期 ${mindate}–${maxdate}（機器人只查這段期間新收錄的）`.replace(/\//g, "-"),
			});
		}
		if (cites) {
			await log.autoDraft(collection, {
				origin: "topic-bot", database: "OpenAlex", sourceTag: SOURCE_TAGS.citations, method: "citation", date,
				query: `引用核心文獻的新研究（${bot.core.length} 篇核心文獻）`, hits: cites.citing.length,
			});
		}
	}

	/** OpenAlex: works citing each core paper, published since the last run. */
	async function searchCitations(bot, now) {
		let email = citationChase.config().email;
		let apiKey = await citationChase.apiKey();
		let client = new citationChase.OpenAlexClient({ fetch: (u, i) => runtime.fetch(u, i), email, apiKey, maxRequests: bot.core.length * 2 + 5 });
		let since = sinceDate(bot.lastCitations, bot.days, now);
		let citing = [];
		let warnings = [];
		for (let c of bot.core) {
			try {
				if (!c.openalex) {
					let url = citationChase.seedURL(c, { email, apiKey });
					let work = url ? await client.get(url) : null;
					c.openalex = work ? citationChase.openAlexKey(work.id) : "";
					if (!c.openalex) {
						warnings.push(`OpenAlex 找不到核心文獻 ${c.label}`);
						continue;
					}
				}
				let json = await client.get(citingURL(c.openalex, since, { email, apiKey }));
				for (let w of (json && json.results) || []) citing.push({ record: openAlexRecord(w), core: c.label });
			}
			catch (e) {
				warnings.push(`OpenAlex（${c.label}）：${e.message || e}`);
			}
		}
		return { citing, warnings };
	}

	/** search-links.js targets for the Chinese databases (the user's proxy settings apply); null without words. */
	function chineseTargets(query) {
		let sl = ZB().searchLinks;
		if (!query || !sl) return null;
		try {
			let cfg = sl.readConfig();
			let targets = ["airiti", "ndltd", "scholar"].map(id => sl.findSource(cfg, id)).filter(Boolean).map(src => sl.buildTarget(src, query, cfg));
			return targets.length ? { query, targets } : null;
		}
		catch (e) {
			Zotero.logError(e);
			return null;
		}
	}

	async function notePath(settings, collection) {
		let dirParts = core.vaultFolder(settings, "digest");
		let dir = PathUtils.join(settings.vaultPath, ...dirParts);
		let key = scopeKey(collection);
		let base = core.sanitizeFilename(collection.name + NOTE_SUFFIX);
		let target = null;
		for (let name of [base, `${base} (${collection.key})`]) {
			let path = PathUtils.join(dir, name + ".md");
			let existing = (await IOUtils.exists(path)) ? await IOUtils.readUTF8(path) : null;
			let owner = existing === null ? "" : core.frontmatterScalar(core.splitFrontmatter(existing).frontmatter || "", "zotero_collection");
			target = { dir, dirParts, name, path, existing };
			if (existing === null || owner === key) break;
		}
		return target;
	}

	let busy = false;

	/**
	 * Run a collection's bot: the due sources (all enabled ones when manual), the note, the bot's
	 * dates and seen list. Returns { fresh, high, pending, path } or null.
	 * opts.refreshOnly: no search (no PubMed, OpenAlex or 檢索日誌 draft), only the list rewritten (after
	 * 「把過期的候選放回待看」); the bot's dates and seen list stay as they were.
	 */
	async function run(collection, opts = {}) {
		if (!featureOn()) return opts.manual ? featureOff() : null;
		let bot = collection && botFor(collection);
		if (!bot) {
			if (opts.manual) notify(collection ? `「${collection.name}」還沒有搜尋機器人：在分類上按右鍵 → ZotMax ▸ 主題搜尋機器人：建立或修改。` : "請先在左側選取一個主題分類。");
			return null;
		}
		if (busy) {
			if (opts.manual) notify("搜尋機器人正在執行，請等它完成。");
			return null;
		}
		let settings;
		if (opts.manual) {
			// Manual: asks for a notes folder when none is set (cancelled: nothing more is said)
			settings = await notesPlace();
			if (!settings) return null;
		}
		else {
			// Background runs skip silently without a notes folder (the project page says the list needs one)
			try {
				settings = await ZB().main.readSettings();
			}
			catch (e) {
				return null;
			}
			if (!settings.vaultPath) return null;
		}
		let now = runtime.now();
		let refreshOnly = !!opts.refreshOnly;
		let due = refreshOnly ? { pubmed: false, citations: false }
			: opts.manual ? { pubmed: !!(bot.sources.pubmed && bot.query), citations: !!(bot.sources.citations && bot.core.length) } : dueSources(bot, now);
		if (!refreshOnly && !due.pubmed && !due.citations) return null;
		// Background: only the computer that does the notes folder's automatic updates runs the bot (auto-writer.js);
		// no search, no note, the bot's dates, seen list and stats untouched. 「現在跑一次」 works on every computer
		if (!opts.manual) {
			let gate = ZB().autoWriter;
			if (gate && !(await gate.allow(settings, "topicBot"))) return null;
		}
		busy = true;
		let pw = opts.manual ? new Zotero.ProgressWindow({ closeOnClick: true }) : null;
		let line = null;
		if (pw) {
			pw.changeHeadline("ZotMax：主題搜尋機器人");
			pw.show();
			line = new pw.ItemProgress("note", refreshOnly ? `「${collection.name}」重新整理清單…` : `「${collection.name}」搜尋中…`);
		}
		try {
			let seen = new Set(bot.seen);
			let errors = [];
			let merged = [];
			if (!refreshOnly) {
				let pubmed = { records: [], warnings: [] };
				let cites = { citing: [], warnings: [] };
				let ran = { pubmed: null, cites: null };
				if (due.pubmed) {
					try {
						pubmed = await searchPubMed(bot, now, seen);
						bot.lastPubmed = now.toISOString();
						ran.pubmed = pubmed;
					}
					catch (e) {
						Zotero.logError(e);
						errors.push(`PubMed：${e.message || e}`);
					}
				}
				if (due.citations) {
					cites = await searchCitations(bot, now);
					if (cites.citing.length || !cites.warnings.length) {
						bot.lastCitations = now.toISOString();
						ran.cites = cites;
					}
				}
				// 檢索日誌: exploratory drafts only (the user promotes what they report)
				try {
					await logDrafts(collection, bot, ran.pubmed, ran.cites, now);
				}
				catch (e) {
					Zotero.logError(e);
				}
				errors.push(...pubmed.warnings, ...cites.warnings);
				let index = citationChase.libraryIndex(await citationChase.libraryRecords(collection.libraryID, new Set()));
				merged = mergeCandidates(pubmed.records, cites.citing).filter(c => !seen.has(c.key) && !index.find(c));
			}
			let card = cardInfo(collection);
			let old = bot.sources.pubmed && !refreshOnly && hasOldQuery(bot, card);
			let profile = profileFrom({ cardBlocks: card && card.blocks, query: bot.query });
			let guideline = pref("topicBot.guidelineTier") !== false;
			for (let c of merged) c.rank = scoreCandidate(c, profile, { now, exclude: bot.exclude, guideline });
			// 🔔 可能影響 GRADE, those first (any trouble there only means no marks)
			let grade = gradeContext(collection, profile);
			if (grade) for (let c of merged) c.grade = gradeFlag(c, c.rank, grade);
			merged.sort((a, b) => (!!b.grade - !!a.grade) || (b.rank.score - a.rank.score));
			// 🏝️ the sub-collection each paper fits, when the topic has two or more
			let islands = await islandsFor(collection, settings);
			if (islands.length >= 2) {
				let profiles = islandProfiles(islands);
				for (let c of merged) c.island = suggestIsland(c, profiles);
			}
			let target = await notePath(settings, collection);
			let chinese = chineseTargets(card && card.zh);
			if (chinese && searchLog()) {
				try {
					let summary = await searchLog().summaryFor(collection);
					chinese.logLink = summary ? summary.link : "";
				}
				catch (e) {
					Zotero.logError(e);
				}
			}
			let result = {
				at: now.toISOString(), candidates: merged,
				errors: old ? [...errors, OLD_QUERY_LINE] : errors,
				counts: { pubmed: merged.filter(c => c.sources.has("pubmed")).length, citations: merged.filter(c => c.sources.has("citations") && !c.sources.has("pubmed")).length },
				chinese,
				islands: islands.length >= 2,
				gradeOutcomes: grade ? grade.outcomes : null,
				refreshOnly,
			};
			// 已過期 (topicBot.expire): unticked lines older than the set weeks are folded
			let expire = pref("topicBot.expire") === true ? { weeks: expireWeeks(pref("topicBot.expireWeeks")), restoredAt: bot.restoredAt, now: now.toISOString() } : null;
			let { text, stats } = buildBotNote(target.existing, result, bot, { layout: core.layoutPref(), expire });
			// Unchanged list (a refresh with nothing new): the file is left as it was
			if (text !== target.existing) {
				await IOUtils.makeDirectory(target.dir, { createAncestors: true, ignoreExisting: true });
				await IOUtils.writeUTF8(target.path, text);
			}
			if (!refreshOnly) bot.seen = [...new Set([...bot.seen, ...stats.listed, ...stats.dropped])].slice(-SEEN_LIMIT);
			bot.notePath = [...target.dirParts, target.name].join("/");
			bot.stats = { pending: stats.pending, high: stats.highPending, expired: stats.expired, at: now.toISOString() };
			saveBot(collection, bot);
			let rel = [...target.dirParts, target.name + ".md"].join("/");
			let summary = refreshOnly
				? `「${collection.name}」：清單已重新整理，共 ${stats.pending} 篇待看`
				: `「${collection.name}」：${stats.fresh} 篇新候選（高相關 ${stats.high} 篇），清單共 ${stats.pending} 篇待看`
					+ (stats.grade ? `，${stats.grade} 篇可能影響 GRADE` : "");
			if (line) {
				line.setText(summary);
				line.setProgress(100);
				if (settings.app === "folder") {
					pw.addDescription(`已寫入筆記資料夾：${rel}`);
					pw.addDescription("勾選要讀的：用「匯入主題搜尋機器人勾選的文獻」打開勾選清單。");
				}
				else {
					pw.addDescription(`已寫入 Obsidian：${rel}`);
				}
				if (errors.length) pw.addDescription(`⚠️ ${errors.slice(0, 2).join("；")}`);
				if (old) pw.addDescription(OLD_QUERY_LINE);
				pw.startCloseTimer(10000);
			}
			else if (stats.fresh) {
				notify(settings.app === "folder"
					? `${summary}。用「匯入主題搜尋機器人勾選的文獻」打開勾選清單，勾選要讀的。`
					: `${summary}。在 Obsidian 開 ${rel} 勾選要讀的。`);
			}
			return { fresh: stats.fresh, high: stats.high, pending: stats.pending, expired: stats.expired, grade: stats.grade, path: target.path, errors };
		}
		catch (e) {
			Zotero.logError(e);
			if (line) {
				line.setText(`失敗：${e.message || e}`);
				line.setError();
				pw.startCloseTimer(20000);
			}
			return null;
		}
		finally {
			busy = false;
		}
	}

	/** 「立即搜尋」 without a collection: every bot. */
	async function runAll(opts = {}) {
		let out = [];
		// Manual: one question for every bot (cancelled: none runs)
		if (opts.manual && Object.keys(readBots()).length && !(await notesPlace())) return out;
		for (let raw of Object.values(readBots())) {
			let bot = normalizeBot(raw);
			let key = String(bot.collectionKey).split("/collections/")[1];
			let collection = key && bot.libraryID !== undefined ? Zotero.Collections.getByLibraryAndKey(bot.libraryID, key) : null;
			if (!collection) continue;
			out.push(await run(collection, opts));
		}
		if (opts.manual && !out.length) notify("還沒有任何搜尋機器人：在主題分類上按右鍵 → ZotMax ▸ 主題搜尋機器人：建立或修改。");
		return out;
	}

	/** The direct sub-collections of a collection (none when Zotero can't say). */
	function childCollections(collection) {
		try {
			return (Zotero.Collections.getByParent(collection.id) || []).filter(c => c && !c.deleted);
		}
		catch (e) {
			return [];
		}
	}

	/**
	 * The islands of a topic for islandProfiles(): each direct sub-collection with the tags and titles of the papers in
	 * it (and below it), and the AI notes' interventions and outcomes from the vault. [] on any trouble.
	 */
	async function islandsFor(collection, settings) {
		try {
			let children = childCollections(collection);
			if (children.length < 2) return [];
			let records = [];
			try {
				records = ZB().dashboard ? await ZB().dashboard.literatureRecords(settings) : [];
			}
			catch (e) {
				Zotero.logError(e);
			}
			let planet = ZB().planet;
			return children.map((child) => {
				let items = [];
				let visit = (c, depth) => {
					items.push(...c.getChildItems(false).filter(it => it.isRegularItem()));
					if (depth < 8) for (let sub of childCollections(c)) visit(sub, depth + 1);
				};
				visit(child, 0);
				let path = ZB().adapter.collectionPath(child);
				let mine = records.filter(r => !r.deleted && (r.collections || []).some(p => p === path || String(p).startsWith(path + "/")));
				let terms = planet ? [...planet.islandTerms(mine).values()] : [];
				return {
					name: child.name,
					tagLists: items.map(it => it.getTags().map(t => t.tag)),
					titles: items.map(it => it.getField("title")),
					terms,
				};
			});
		}
		catch (e) {
			Zotero.logError(e);
			return [];
		}
	}

	/**
	 * Import the ticked papers of a collection's bot note, tagged 新文獻, 追蹤/<collection> and the source.
	 * The 勾選清單 window (checklist.js) comes first when opts.review (the project page), in a plain notes folder, or when
	 * nothing new is ticked; an Obsidian user who ticked in Obsidian imports directly (with the confirmation).
	 */
	async function importChecked(collection, opts = {}) {
		if (!featureOn()) return featureOff();
		if (!collection) {
			notify("請先在左側選取一個主題分類。");
			return null;
		}
		let settings = await notesPlace();
		if (!settings) return null;
		let target = await notePath(settings, collection);
		let rel = [...target.dirParts, target.name + ".md"].join("/");
		if (target.existing === null) {
			notify(`找不到 ${rel}：請先執行「主題搜尋機器人：立即搜尋」。`);
			return null;
		}
		let ticked = citationChase.parseChecked(target.existing).filter(c => !c.imported);
		let list = ZB().checklist;
		let key = citationChase.lineKey;
		let rows = list ? list.openRows(target.existing, key) : [];
		if (rows.length && (opts.review || settings.app === "folder" || !ticked.length)) {
			try {
				return await list.open({
					title: `勾選清單：${collection.name} 搜尋機器人`,
					path: rel,
					rows,
					foldedLabel: "已過期",
					onOpenNote: () => ZB().main.openNote(settings, rel),
					onSave: async (ticks) => {
						await list.saveTicks(target.path, ticks, key);
						let n = list.countTicked(ticks);
						notify(n ? `已儲存勾選（${n} 篇）：${rel}` : `已儲存：${rel} 沒有勾選的文獻。`);
						return { imported: 0, failed: [], saved: n };
					},
					onImport: async (ticks) => {
						let saved = await list.saveTicks(target.path, ticks, key);
						return importTicked(collection, Object.assign({}, target, { existing: saved.text }), { confirmed: true });
					},
				}) || { imported: 0, failed: [], cancelled: true };
			}
			catch (e) {
				Zotero.logError(e);
				notify(`勾選清單沒有開啟（${e.message || e}）：可以直接在 ${rel} 勾選（- [x]）後再匯入。`);
				return null;
			}
		}
		return importTicked(collection, target, {});
	}

	/** The import itself: the note's ticked, not yet imported papers (target.existing). opts.confirmed: no question. */
	async function importTicked(collection, target, opts = {}) {
		let rel = [...target.dirParts, target.name + ".md"].join("/");
		let listed = parseListed(target.existing);
		let lines = new Map(listed.map(l => [l.key, l.line]));
		// Ticked inside the 已過期 fold: counted there, not in 待看
		let folded = new Set(listed.filter(l => l.folded && !l.imported).map(l => l.key));
		let index = citationChase.libraryIndex(await citationChase.libraryRecords(collection.libraryID, new Set()));
		let checked = citationChase.parseChecked(target.existing).filter(c => !c.imported);
		let todo = checked.filter(c => !index.find({ doi: c.doi || "", pmid: c.pmid || "", title: "", year: "" }));
		if (!todo.length) {
			notify(checked.length ? `勾選的 ${checked.length} 篇都已在文獻庫中。` : `${rel} 沒有新勾選的文獻：在「待看」清單勾選（- [x]）後再匯入。`);
			return { imported: 0, failed: [] };
		}
		let prefix = screening.config().sourcePrefix;
		let queueAI = !!(botFor(collection) || {}).aiNotes;
		// 🏝️ a line that names a sub-collection goes there; any other name, or none, stays in the topic itself
		let children = childCollections(collection);
		let key = s => String(s || "").normalize("NFKC").trim().toLowerCase();
		let destOf = (c) => {
			let name = key(islandOfLine(lines.get(c.key)));
			return (name && children.find(ch => key(ch.name) === name)) || collection;
		};
		let routed = new Map();
		for (let c of todo) {
			let d = destOf(c);
			if (d !== collection) routed.set(d.name, (routed.get(d.name) || 0) + 1);
		}
		let routeText = routed.size ? `其中 ${[...routed.values()].reduce((a, b) => a + b, 0)} 篇依 🏝️ 放進子分類（${[...routed].map(([n, k]) => `${n} ${k}`).join("、")}），其餘放在「${collection.name}」。\n` : "";
		let ok = opts.confirmed ? true : runtime.confirm ? runtime.confirm(todo, routed) : Services.prompt.confirm(Zotero.getMainWindow(), "ZotMax：主題搜尋機器人",
			`要用 DOI／PMID 查詢並匯入 ${todo.length} 篇勾選的文獻到分類「${collection.name}」嗎？\n${routeText}`
			+ `會加上標籤「${pubmedWatch.NEW_TAG}」「${pubmedWatch.WATCH_TAG_PREFIX}${collection.name}」和來源（${prefix}PubMed 或 ${prefix}${SOURCE_TAGS.citations}）；篩選標籤不會變動，不會下載 PDF。`
			+ (queueAI ? "\n匯入後會排進 AI 筆記（照 設定 → AI 的服務商）。" : ""));
		if (!ok) return { imported: 0, failed: [], cancelled: true };
		let pw = new Zotero.ProgressWindow({ closeOnClick: true });
		pw.changeHeadline(HEADLINE);
		pw.show();
		let line = new pw.ItemProgress("note", `匯入 ${todo.length} 篇…`);
		let imported = new Set();
		let failed = [];
		let count = 0;
		let newItems = [];
		for (let [i, c] of todo.entries()) {
			line.setText(`匯入 ${i + 1}/${todo.length}：${c.title || c.doi || c.pmid}`);
			line.setProgress(Math.round(i / todo.length * 100));
			try {
				let items = await citationChase.translateIdentifier(c.doi ? { DOI: c.doi } : { PMID: c.pmid }, collection.libraryID, [destOf(c).id]);
				let regular = (items || []).filter(it => it && it.isRegularItem && it.isRegularItem());
				if (!regular.length) throw new Error("查不到這個識別碼");
				let fromPubMed = /｜來源 [^｜]*PubMed/.test(lines.get(c.key) || "");
				for (let item of regular) {
					for (let tag of [pubmedWatch.NEW_TAG, pubmedWatch.WATCH_TAG_PREFIX + collection.name, prefix + (fromPubMed ? SOURCE_TAGS.pubmed : SOURCE_TAGS.citations)]) item.addTag(tag);
					await ZB().main.saveQuietly(item);
				}
				count += regular.length;
				newItems.push(...regular);
				imported.add(c.key);
			}
			catch (e) {
				Zotero.logError(e);
				failed.push(`${c.doi || "PMID " + c.pmid}：${e.message || e}`);
			}
		}
		if (imported.size) {
			let current = await IOUtils.readUTF8(target.path);
			await IOUtils.writeUTF8(target.path, citationChase.markImported(current, imported));
			let bot = botFor(collection);
			if (bot) {
				bot.imports.push({ at: runtime.now().toISOString(), n: imported.size });
				let fromFold = [...imported].filter(k => folded.has(k)).length;
				bot.stats.pending = Math.max(0, bot.stats.pending - (imported.size - fromFold));
				bot.stats.expired = Math.max(0, bot.stats.expired - fromFold);
				saveBot(collection, bot);
			}
		}
		line.setText(`已匯入 ${count} 篇` + (failed.length ? `，${failed.length} 篇失敗` : ""));
		line.setProgress(100);
		for (let f of failed.slice(0, 3)) pw.addDescription(`⚠️ ${f}`);
		if (queueAI && newItems.length) pw.addDescription("接著為匯入的文獻產生 AI 筆記並同步…");
		pw.startCloseTimer(failed.length ? 20000 : 8000);
		// 「勾選匯入後排進 AI 筆記」: the normal sync queue (its cost confirmation, the 網頁版 AI rule) for what the user ticked
		let queued = 0;
		if (queueAI && newItems.length) {
			queued = newItems.length;
			try {
				await ZB().main.run(newItems, { targets: ["notion", "obsidian"], ai: "missing" });
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		return queued ? { imported: count, failed, queued } : { imported: count, failed };
	}

	// ---------- background runs ----------

	const STARTUP_DELAY_MS = 3 * 60 * 1000;
	const TICK_MS = 60 * 60 * 1000;
	let timer = null;

	// Only while there is a bot: a profile without one never starts a timer
	function autoRun() {
		return pref("topicBot.autoRun") !== false && Object.keys(readBots()).length > 0;
	}

	async function tick() {
		timer = null;
		if (!autoRun()) return;
		try {
			if (featureOn()) await runAll({});
		}
		catch (e) {
			Zotero.logError(e);
		}
		if (autoRun()) timer = setTimeout(tick, TICK_MS);
	}

	/** At startup and when a bot is saved: the hourly check, while 「自動搜尋」 is on. */
	function init() {
		if (timer || !autoRun()) return;
		timer = setTimeout(tick, STARTUP_DELAY_MS);
	}

	function shutdown() {
		if (timer) clearTimeout(timer);
		timer = null;
	}

	return {
		FEATURE, NOTE_SUFFIX, SOURCE_TAGS, SOURCE_LABELS, DEFAULT_DAYS, MAX_CORE, MAX_PUBMED, MAX_LISTED, SEEN_LIMIT, WEIGHTS, TIERS, DESIGNS,
		PUBMED_EVERY_MS, CITATIONS_EVERY_MS, OPENALEX_FIELDS,
		// pure
		queryBlocks, profileFrom, decodeXML, parseEFetch, invertedAbstract, openAlexRecord, citingURL, keyOf, mergeCandidates,
		hasTerm, excludeHit, designOf, tierOf, scoreCandidate, botLine, parseListed, scheduleText, buildBotSection, frontmatterFor, buildBotNote,
		dueSources, sinceDate, normalizeBot, parseExclude, chineseRow, chineseQuery, botSummaries, EXCLUDE_PENALTY,
		GRADE_MARK, GRADE_DESIGNS, outcomeTerms, gradeFlag, DEFAULT_EXPIRE_WEEKS, expireWeeks, expireCutoff,
		ISLAND_MARK, titleWords, islandProfiles, suggestIsland, islandOfLine,
		// Zotero
		runtime, readBots, botFor, saveBot, deleteBot, coreChoices, setup, testQuery, testDetail, run, runAll, islandsFor, importChecked, init, shutdown,
	};
});
