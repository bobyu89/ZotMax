/*
 * ZotMax — 缺口論證卡 (gap argument cards; feature gapCards): from 「這裡研究少」 to why it matters, in the user's own words.
 *
 * Only gaps that can be argued get a card (arguableGaps): an empty 介入 × 結果 cell of the topic page's evidence gap map
 * (at least two notes with both), and 「有 RCT 但沒有系統性回顧」 (≥ 3 RCTs, no review). Never 「最新一篇是 X 年」,
 * 「樣本數中位數」, 「還沒有 RCT 或系統性回顧」 or 「結論分歧」. Every gap is derived from the words of the AI notes'
 * 介入 and 結果指標 (or 研究設計) in the user's own Zotero library, not from a systematic search, and the card says so.
 *
 * A card is created only when the user clicks 「建立論證卡…」 in the command dialog (open); topic pages and planet seas
 * show links and status badges only. The card (<gapCards folder>/<topic> — <I> × <O>.md) has
 *   frontmatter   type: gap-card, the collection, the gap, the PubMed fact (pubmed_count/date/query, "" when not
 *                 queried) and gap_status (derived from the user's part at every refresh)
 *   the facts     a managed region (%% zotero-bridge:start/end %%): the nearby studies, the PubMed I AND O count as a
 *                 fact (「可能不是缺口，先看這 n 筆」 when n > 0), Cochrane and PROSPERO links, the copyable query (MeSH and
 *                 the 概念卡片 aliases OR'd per element; the user can edit it before anything is counted); refreshed offline
 *                 on every dashboard update (refreshAll), the count only when the user asks again (「重新查筆數…」)
 *   the answers   「✍️ 你的回答」 below the region, written once when the card is created and never rewritten: the
 *                 「已確認不是漏找」 checkbox (ZotMax never ticks it: one count proves nothing), 缺口類型, 為什麼重要, 誰在乎,
 *                 要挑戰哪個假設, 補上之後會改變什麼
 * When the answer is thin (a 「臺灣沒人做過」 alone, too short, or only the gap restated), the region asks back:
 * 「臺灣的什麼條件讓國外結果不能直接套用？」 with Burchett's four applicability questions. Questions only: no AI, no
 * verdict on whether the gap is worth studying, and the user's text is never edited.
 *
 *   extensions.zotero-bridge.feature.gapCards       the switch (features.js; requires the dashboard)
 *   extensions.zotero-bridge.gapCards.pubmedCount   count PubMed hits for I AND O when a card is made (default true)
 *
 * The functions down to "Zotero" are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), require("./dashboard.js"), require("./vocab.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).gapCards = factory(root.ZB.core, root.ZB.dashboard, root.ZB.vocab, root);
	}
})(this, function (core, dashboard, vocab, scope) {
	const PREF = "extensions.zotero-bridge.";
	const FEATURE = "gapCards";
	const TYPE = "gap-card";
	const MAX_PAIRS = 12;
	const MAX_LINKS = 5;
	const MAX_TERMS = 8;
	const MAX_MESH = 2;
	const RCT_MIN = 3;
	const REVIEW_DESIGNS = ["systematic review", "meta-analysis"];
	const RCT_LABEL = "有 RCT 但沒有系統性回顧";
	const PROSPERO = "https://www.crd.york.ac.uk/prospero/";
	const COCHRANE_HOME = "https://www.cochranelibrary.com/";
	const CARD_START = "%% zotero-bridge:start — 此區塊由 ZotMax 自動產生；更新時只覆寫這個區塊，下面你寫的內容不會被改 %%";
	const MARK_START_RE = /^%% zotero-bridge:start.*%%[ \t]*$/m;
	const MARK_END_RE = /^%% zotero-bridge:end %%[ \t]*$/m;
	const DERIVED_NOTE = "> [!warning] 這個缺口是從你 Zotero 文獻庫裡 AI 筆記的「介入」和「結果指標」字詞推算出來的，不是系統性檢索的結果：寫法不同的同一件事，或還沒收進 Zotero 的研究，都會讓它看起來像缺口。";
	// The same caveat for 「有 RCT 但沒有系統性回顧」, which comes from the notes' 研究設計
	const DERIVED_NOTE_DESIGN = "> [!warning] 這個缺口是從你 Zotero 文獻庫裡 AI 筆記的「研究設計」推算出來的，不是系統性檢索的結果：還沒收進 Zotero 的系統性回顧，或 AI 判錯的研究設計，都會讓它看起來像缺口。";
	const STATUS_LABELS = {
		unchecked: "還沒確認不是漏找",
		"maybe-not": "可能不是缺口（PubMed <n> 筆）",
		confirmed: "已確認不是漏找",
		argued: "已寫理由",
	};
	// Burchett et al. (2011): the four kinds of applicability question, static
	const BURCHETT = [
		"場域：研究的醫療場域、護病比、健保給付和臺灣的有什麼不同？",
		"介入：這個介入在臺灣做得到嗎？人力、訓練、成本和病人的接受度呢？",
		"結果：研究測的結果對臺灣的病人和臨床重要嗎？測量工具有中文版嗎？",
		"證據：國外證據的確定性夠嗎？效果大小放到臺灣的基準風險還有意義嗎？",
	];
	const FOLLOW_UP_QUESTION = "臺灣的什麼條件讓國外結果不能直接套用？";
	// The user's sections: heading → key (userAnswers)
	const SECTIONS = [
		["type", "缺口類型", "證據矛盾、知識、實務、方法、族群、理論缺口：選一個或幾個，寫一句為什麼（Miles, 2017）"],
		["why", "為什麼重要", "對病人、臨床照護或政策會有什麼影響？"],
		["who", "誰在乎", "病人、護理人員、管理者、政策制定者？"],
		["assumption", "要挑戰哪個假設", "這些研究共同的假設是什麼？你要挑戰哪一個？（Sandberg & Alvesson, 2011）"],
		["change", "補上之後會改變什麼", "補上這個缺口，我們對這個問題的理解或做法會有什麼不同？"],
	];
	const USER_HEADING = "## ✍️ 你的回答（ZotMax 不會改這裡）";
	const CONFIRM_TEXT = "已確認不是漏找";
	const CONFIRM_RE = /^[ \t>]*[-*+][ \t]+\[[xX]\][ \t]+已確認不是漏找/m;
	const TAIWAN_RE = /(臺灣|台灣|國內|本土|我國)[^。\n]{0,12}(沒有|沒人|未有|尚無|缺乏|很少|少有|尚未)/;
	// 「研究、沒有、缺乏、相關、的」: words that say nothing beyond the gap itself
	const FILLER_RE = /研究|沒有|缺乏|相關|的/g;

	const { wikilink, splitTerms, termKey } = dashboard;

	// search-links.js (loaded earlier in Zotero; required in Node): englishPhrases, buildTarget, BUILTIN
	function searchLinks() {
		if (scope.ZB && scope.ZB.searchLinks) return scope.ZB.searchLinks;
		return typeof module === "object" && module.exports ? require("./search-links.js") : null;
	}

	// ---------- which gaps (pure) ----------

	function gapId(gap) {
		if (gap.kind === "rct-no-sr") return "rct-no-sr";
		return `pair:${gap.i.key}×${gap.o.key}`;
	}

	/**
	 * The gaps a card can argue, from topics.js topicStats (s.map, s.rct, s.reviews): [{ id, kind: "pair" | "rct-no-sr",
	 * topic, i, o, label }]. 「有 RCT 但沒有系統性回顧」 first (as in nextSteps), then the empty cells of the map the
	 * page shows (6 interventions × 5 outcomes, only when ≥ 2 notes have both): the topic page's 「還沒有研究的組合」
	 * order first (4 × 4), so its first three are the step's, then the rest; at most maxPairs.
	 */
	function arguableGaps(stats, topic, opts = {}) {
		let maxPairs = opts.maxPairs === undefined ? MAX_PAIRS : opts.maxPairs;
		let path = (topic && topic.path) || "";
		let out = [];
		if (stats && stats.rct >= RCT_MIN && !stats.reviews) {
			out.push({ id: "rct-no-sr", kind: "rct-no-sr", topic: path, i: null, o: null, label: RCT_LABEL });
		}
		let m = stats && stats.map;
		if (!m || m.studied < 2) return out;
		let rows = m.rows.slice(0, 6);
		let cols = m.cols.slice(0, 5);
		let cells = [];
		let seen = new Set();
		let add = (r, c) => {
			let k = `${r.key}\u0000${c.key}`;
			if (seen.has(k)) return;
			seen.add(k);
			if (!m.cell(r.key, c.key).length) cells.push([r, c]);
		};
		for (let r of rows.slice(0, 4)) for (let c of cols.slice(0, 4)) add(r, c);
		for (let r of rows) for (let c of cols) add(r, c);
		for (let [r, c] of cells.slice(0, maxPairs)) {
			let gap = { kind: "pair", topic: path, i: { key: r.key, name: r.name }, o: { key: c.key, name: c.name }, label: `${r.name} × ${c.name}` };
			out.push(Object.assign({ id: gapId(gap) }, gap));
		}
		return out;
	}

	/** The card's file name (no .md): 「跌倒 — 運動 × 跌倒率」, 「跌倒 — 有 RCT 沒有 SR」; withParent: 「跌倒（碩論）— …」. */
	function cardFileName(topicPath, gap, opts = {}) {
		let parts = String(topicPath || "").split("/").map(s => s.trim()).filter(Boolean);
		let leaf = parts[parts.length - 1] || "未分類";
		let parent = parts.slice(0, -1).join("／");
		let what = gap.kind === "rct-no-sr" ? "有 RCT 沒有 SR" : `${gap.i.name} × ${gap.o.name}`;
		let head = opts.withParent && parent ? `${leaf}（${parent}）—` : `${leaf} —`;
		return core.sanitizeFilename(`${head} ${what}`);
	}

	function yearOf(r) {
		let y = Number.parseInt(String(r.year || "").slice(0, 4), 10);
		return Number.isFinite(y) && y > 1800 ? y : null;
	}

	function newestFirst(a, b) {
		return (yearOf(b) || 0) - (yearOf(a) || 0) || String(a.title).localeCompare(String(b.title), "zh-Hant");
	}

	function newestYear(list) {
		let ys = list.map(yearOf).filter(Boolean);
		return ys.length ? Math.max(...ys) : null;
	}

	// The intervention and outcome keys of a record, per alias map: refreshAll asks once per card, the record's terms are
	// split once per dashboard update (the records are new objects every update)
	const KEY_CACHE = new WeakMap();
	const NO_ALIASES = {};

	function recordKeys(r, aliases) {
		let owner = aliases && typeof aliases === "object" ? aliases : NO_ALIASES;
		let cache = KEY_CACHE.get(owner);
		if (!cache) KEY_CACHE.set(owner, cache = new WeakMap());
		let hit = cache.get(r);
		if (hit) return hit;
		let keyOf = (raw) => {
			let k = termKey(raw);
			let g = aliases && aliases.get ? aliases.get(k) : null;
			return g ? g.key : k;
		};
		hit = { i: splitTerms(r.intervention).map(keyOf), o: splitTerms(r.outcomes).map(keyOf) };
		cache.set(r, hit);
		return hit;
	}

	/**
	 * The studies around a gap, newest first: { withI (the intervention with other outcomes), withO (the outcome with
	 * other interventions), both (the pair itself: the gap is no longer empty), rcts (rct-no-sr), newest: { i, o, rct } }.
	 * aliases: concepts.js parseAliases().map, as the gap map.
	 */
	function nearby(records, gap, aliases) {
		let live = (records || []).filter(r => !r.deleted);
		let withI = [];
		let withO = [];
		let both = [];
		let rcts = [];
		if (gap.kind === "rct-no-sr") rcts = live.filter(r => r.studyDesign === "RCT");
		else {
			for (let r of live) {
				let keys = recordKeys(r, aliases);
				let hasI = keys.i.includes(gap.i.key);
				let hasO = keys.o.includes(gap.o.key);
				if (hasI && hasO) both.push(r);
				else if (hasI) withI.push(r);
				else if (hasO) withO.push(r);
			}
		}
		[withI, withO, both, rcts].forEach(l => l.sort(newestFirst));
		return { withI, withO, both, rcts, newest: { i: newestYear(withI), o: newestYear(withO), rct: newestYear(rcts) } };
	}

	// ---------- the PubMed query (pure) ----------

	const HAN_RE = /[㐀-鿿豈-﫿]/;

	function normName(s) {
		return String(s || "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
	}

	/** Alias groups from concepts.parseAliases(): its `groups`, or its `map` (one entry per name). */
	function groupsOf(aliasGroups) {
		if (Array.isArray(aliasGroups)) return aliasGroups;
		if (aliasGroups && typeof aliasGroups.values === "function") return [...new Set(aliasGroups.values())];
		if (aliasGroups && Array.isArray(aliasGroups.groups)) return aliasGroups.groups;
		return [];
	}

	/**
	 * The English words for an element: the non-Han names of the 概念卡片 alias groups holding the name (equal after
	 * NFKC and lower case, or a Han name of ≥ 2 characters contained either way; via 「同義詞」), then the English
	 * phrases inside the name itself (via 「名稱」). Deduped, at most MAX_TERMS. { terms, via }
	 */
	function englishTerms(name, aliasGroups) {
		let n = normName(name);
		let terms = [];
		let via = [];
		let seen = new Set();
		let push = (t, from) => {
			let k = normName(t);
			if (!k || seen.has(k) || terms.length >= MAX_TERMS) return;
			seen.add(k);
			terms.push(String(t).normalize("NFKC").replace(/\s+/g, " ").trim());
			if (!via.includes(from)) via.push(from);
		};
		let matches = (x) => {
			let k = normName(x);
			if (!k || !n) return false;
			if (k === n) return true;
			let short = k.length < n.length ? k : n;
			return HAN_RE.test(k) && HAN_RE.test(n) && short.length >= 2 && (k.includes(n) || n.includes(k));
		};
		for (let g of groupsOf(aliasGroups)) {
			let names = (g && (g.names || [g.name])) || [];
			if (!names.some(matches)) continue;
			for (let x of names) if (!HAN_RE.test(x)) push(x, "同義詞");
		}
		let SL = searchLinks();
		for (let p of SL ? SL.englishPhrases(String(name || "")) : []) push(p, "名稱");
		return { terms, via };
	}

	/**
	 * The proposed PubMed query for intervention AND outcome through vocab.pubmedQuery (its quoting): per element the
	 * MeSH headings ("…"[Mesh]) and the English words ([tiab]) OR-joined. el: { name, terms, mesh: [{ heading, ui, uid }] }
	 * (oEl null: the intervention alone). An element without English is left out and named in `skipped`.
	 */
	function gapQuery(iEl, oEl) {
		let element = el => ({
			// The Chinese name is never searched: it only lets pubmedQuery name an element without English
			zh: el.name ? [{ t: el.name, src: "card", on: true }] : [],
			en: (el.terms || []).map(t => ({ t, src: "alias", on: true })),
			mesh: (el.mesh || []).map(h => ({ heading: h.heading, ui: h.ui || "", uid: h.uid || "", on: true, entryCount: 0, entry: [] })),
			cinahl: [],
		});
		let v = { i: element(iEl) };
		let keys = ["i"];
		let labels = { i: iEl.name };
		if (oEl) {
			v.o = element(oEl);
			keys.push("o");
			labels.o = oEl.name;
		}
		return vocab.pubmedQuery(v, keys, { labels });
	}

	/** The hint for an element left out of the query. */
	function skippedLine(name) {
		return `「${name}」沒有英文詞，檢索式沒有放這個要素：到 設定 → 概念卡片 → 同義詞合併 加一行，例如「運動 = exercise」。`;
	}

	/** The query without PubMed's field tags, for Cochrane's search box. */
	function plainQuery(q) {
		return String(q || "").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
	}

	function sourceURL(id, q) {
		let SL = searchLinks();
		let source = SL && SL.BUILTIN.find(s => s.id === id);
		if (!source) return "";
		return SL.buildTarget(source, q).url;
	}

	function pubmedURL(q) {
		return sourceURL("pubmed", q) || `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(q)}`;
	}

	function mdURL(url) {
		return String(url).replace(/[ ()]/g, c => encodeURIComponent(c));
	}

	// ---------- the card (pure) ----------

	function papers(list) {
		let shown = list.slice(0, MAX_LINKS).map(r => wikilink(r.link, r.title));
		return shown.join("、") + (list.length > MAX_LINKS ? ` 等 ${list.length} 篇` : "");
	}

	function studyLine(lead, list, year) {
		return `- ${lead}：${list.length} 篇${year ? `，最新 ${year} 年` : ""}${list.length ? `：${papers(list)}` : ""}`;
	}

	/** 「可能不是缺口（PubMed 12 筆）」 */
	function statusLabel(status, count) {
		let label = STATUS_LABELS[status] || STATUS_LABELS.unchecked;
		return label.replace("<n>", String(count === "" || count === undefined || count === null ? 0 : count));
	}

	/**
	 * The follow-up when the reason is thin: the Taiwan question and Burchett's four applicability questions.
	 */
	function followUp() {
		return ["## ❓ 追問", FOLLOW_UP_QUESTION, BURCHETT.map((q, k) => `${k + 1}. ${q}`).join("\n"), "（Burchett et al., 2011）這些只是問題，答案寫在你的回答裡。"].join("\n\n");
	}

	function countOf(v) {
		if (v === "" || v === undefined || v === null) return null;
		let n = Number(v);
		return Number.isFinite(n) && n >= 0 ? n : null;
	}

	/**
	 * The managed facts region. facts: { topic: { path, name, link }, nearby: nearby(), pubmed: { count ("" not
	 * queried), date, query }, skipped: [element names], followUp: bool }. Exact strings: see the design (§3.3).
	 */
	function factsSection(gap, facts, meta = {}) {
		let f = facts || {};
		let near = f.nearby || { withI: [], withO: [], both: [], rcts: [], newest: {} };
		let pm = f.pubmed || {};
		let query = String(pm.query || "").trim();
		let topic = f.topic || {};
		let lines = [];
		if (gap.kind !== "rct-no-sr" && near.both.length) lines.push(`- 現在文獻庫裡已經有 ${near.both.length} 篇研究這個組合：${papers(near.both)}。`);
		lines.push(`- 主題：${topic.link ? wikilink(topic.link, topic.name || topic.path) : (topic.name || topic.path || "")}`);
		let parts = [gap.kind === "rct-no-sr" ? DERIVED_NOTE_DESIGN : DERIVED_NOTE];
		if (gap.kind === "rct-no-sr") {
			lines.push(`- 這個主題有 ${near.rcts.length} 篇 RCT${near.newest.rct ? `（最新 ${near.newest.rct} 年）` : ""}${near.rcts.length ? `：${papers(near.rcts)}` : ""}`);
			lines.push("- 先查 Cochrane Library、PROSPERO 和 PubMed 系統性回顧有沒有人做過或正在做；有的話，想一想你的回顧和它有什麼不同。");
			let cochrane = query ? sourceURL("cochrane", plainQuery(query)) : COCHRANE_HOME;
			let sr = query ? sourceURL("pubmed-sr", query) : "";
			lines.push(`- 也查一下：[Cochrane Library](${mdURL(cochrane || COCHRANE_HOME)})${sr ? `、[PubMed 系統性回顧](${mdURL(sr)})` : ""}、[PROSPERO](${PROSPERO})（PROSPERO 請貼上檢索式）`);
			parts.push(["## 事實", lines.join("\n")].join("\n"));
		}
		else {
			lines.push(studyLine(`研究「${gap.i.name}」的文獻（其他結果指標）`, near.withI, near.newest.i));
			lines.push(studyLine(`研究「${gap.o.name}」的文獻（其他介入）`, near.withO, near.newest.o));
			let n = countOf(pm.count);
			if (n === null) lines.push("- 還沒查 PubMed 筆數：複製下面的檢索式自己查，或在 設定 → 缺口論證卡 打開「查 PubMed 筆數」後重新建立。");
			else {
				lines.push(`- PubMed「介入 AND 結果」：${n} 筆（${pm.date || ""} 查詢）`);
				if (n === 0) lines.push("- 0 筆。0 筆不代表沒有研究：試試同義詞或 MeSH 的 Entry Terms，再查一次。");
			}
			let also = `- 也查一下：[Cochrane Library](${mdURL((query && sourceURL("cochrane", plainQuery(query))) || COCHRANE_HOME)})、[PROSPERO](${PROSPERO})（PROSPERO 請貼上檢索式）`;
			// n > 0: the caution comes right after the count (it breaks the list on purpose: it is the first thing to do)
			let caution = n !== null && n > 0 ? `\n\n> [!caution] 可能不是缺口，先看這 ${n} 筆\n> [在 PubMed 開啟這 ${n} 筆](${mdURL(pubmedURL(query))})\n\n` : "\n";
			parts.push(`## 事實\n${lines.join("\n")}${caution}${also}`);
		}
		let tail = [];
		if (query) tail.push(`檢索式（可以複製；介入和結果各自用 MeSH 和概念卡片的同義詞組成 OR）：\n\`\`\`text\n${query}\n\`\`\``);
		for (let name of f.skipped || []) tail.push(skippedLine(name));
		tail.push("看過這些結果之後，在下面「你的回答」勾「已確認不是漏找」；ZotMax 不會替你勾，一個筆數證明不了什麼。");
		parts.push(tail.join("\n\n"));
		if (f.followUp) parts.push(followUp());
		return parts.join("\n\n");
	}

	/** The region of a card whose collection has no notes now: the facts it had, under the warning. */
	function staleSection(path, oldRegion, meta = {}) {
		let note = `> [!warning] Zotero 分類「${path}」目前沒有文獻筆記（${localDay(meta.now || new Date())} 檢查）。`;
		let rest = String(oldRegion || "").replace(/^> \[!warning\] Zotero 分類「[^\n]*目前沒有文獻筆記[^\n]*\n*/, "").trim();
		return rest ? `${note}\n\n${rest}` : note;
	}

	/** The user's part, written once when the card is created. */
	function userTemplate() {
		return [
			USER_HEADING,
			`- [ ] ${CONFIRM_TEXT}（看過上面的筆數和連結之後，由你自己勾）`,
			...SECTIONS.map(([, heading, hint]) => `### ${heading}\n<!-- ${hint} -->`),
		].join("\n\n") + "\n";
	}

	/** Where the managed region is in a text: { start, end (after the end marker) } or null. */
	function regionOf(text) {
		let s = MARK_START_RE.exec(text);
		if (!s) return null;
		let rest = text.slice(s.index);
		let e = MARK_END_RE.exec(rest);
		if (!e) return null;
		return { start: s.index, end: s.index + e.index + e[0].length, inner: rest.slice(s[0].length, e.index) };
	}

	/**
	 * The user's answers: the part after the managed region (the whole body when the markers are gone). { confirmed (a
	 * ticked 已確認不是漏找), sections: { type, why, who, assumption, change } (the text under each heading, HTML
	 * comments removed), filled (sections with text) }.
	 */
	function userAnswers(text) {
		let body = core.splitFrontmatter(String(text || "")).body;
		let r = regionOf(body);
		let part = r ? body.slice(r.end) : body;
		let clean = part.replace(/<!--[\s\S]*?-->/g, "");
		let sections = {};
		for (let [key, heading] of SECTIONS) {
			let re = new RegExp(`^#{1,6}[ \\t]+${heading}[ \\t]*$`, "m");
			let m = re.exec(clean);
			if (!m) {
				sections[key] = "";
				continue;
			}
			let after = clean.slice(m.index + m[0].length);
			let next = /^#{1,6}[ \t]+/m.exec(after);
			sections[key] = (next ? after.slice(0, next.index) : after).trim();
		}
		return { confirmed: CONFIRM_RE.test(clean), sections, filled: Object.values(sections).filter(Boolean).length };
	}

	/** gap_status from the user's part and the PubMed fact: argued / confirmed / maybe-not / unchecked. */
	function cardStatus(text, fm = {}) {
		let a = userAnswers(text);
		if (a.confirmed && a.sections.type && a.sections.why) return "argued";
		if (a.confirmed) return "confirmed";
		let n = countOf(fm.pubmed_count);
		return n !== null && n > 0 ? "maybe-not" : "unchecked";
	}

	function nonSpace(s) {
		return String(s || "").replace(/\s+/g, "").length;
	}

	/**
	 * Is the reason thin? (a) 缺口類型 + 為什麼重要 under 20 non-space characters; (b) a 「臺灣沒人做過」-like phrase
	 * with under 20 characters left once it is removed; (c) 為什麼重要 without the gap's own words and 「研究、沒有、缺乏、
	 * 相關、的」 under 10 characters. Only adds the question; the user's text is never edited.
	 */
	function thinRationale(sections, gap) {
		let s = sections || {};
		let type = String(s.type || "");
		let why = String(s.why || "");
		let both = `${type}\n${why}`;
		if (nonSpace(both) < core.languages.wide(20)) return true;
		let m = TAIWAN_RE.exec(why) || TAIWAN_RE.exec(type);
		if (m && nonSpace(both.replace(m[0], "")) < core.languages.wide(20)) return true;
		let rest = why;
		for (let el of [gap && gap.i, gap && gap.o]) if (el && el.name) rest = rest.split(el.name).join("");
		rest = rest.replace(FILLER_RE, "").replace(/[\p{P}\p{S}\s]/gu, "");
		return rest.length < core.languages.wide(10);
	}

	function localDay(d) {
		let p = n => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
	}

	/** The gap a card is about, from its frontmatter (parsed). */
	function gapFromCard(fm) {
		let id = String(fm.gap_id || "");
		if (fm.gap_kind === "rct-no-sr" || id === "rct-no-sr") {
			return { id: "rct-no-sr", kind: "rct-no-sr", topic: String(fm.zotero_collection || ""), i: null, o: null, label: RCT_LABEL };
		}
		let keys = id.replace(/^pair:/, "");
		let at = keys.indexOf("×");
		let iName = String(fm.intervention || "");
		let oName = String(fm.outcome || "");
		let i = { key: at >= 0 ? keys.slice(0, at) : termKey(iName), name: iName };
		let o = { key: at >= 0 ? keys.slice(at + 1) : termKey(oName), name: oName };
		return { id, kind: "pair", topic: String(fm.zotero_collection || ""), i, o, label: `${i.name} × ${o.name}` };
	}

	/**
	 * The gap with its keys as the gap map has them now: the 概念卡片 aliases may have merged or renamed a name since the
	 * card was made (「運動」 → 「exercise = 運動」), and the card must still point at the same cell. The names and the
	 * card's own gap_id stay as written; aliases: concepts.js parseAliases().map.
	 */
	function currentGap(gap, aliases) {
		if (!gap || gap.kind !== "pair" || !aliases || typeof aliases.get !== "function") return gap;
		let canon = (el) => {
			let g = aliases.get(el.key) || aliases.get(termKey(el.name));
			return g && g.key && g.key !== el.key ? Object.assign({}, el, { key: g.key }) : el;
		};
		let i = canon(gap.i);
		let o = canon(gap.o);
		if (i === gap.i && o === gap.o) return gap;
		let out = Object.assign({}, gap, { i, o });
		out.id = gapId(out);
		return out;
	}

	function setKeys(fm, values) {
		let out = fm;
		for (let [k, v] of Object.entries(values)) out = core.setFrontmatterValue(out, k, v);
		return out;
	}

	// A stale card's day (staleSection): another day's run changes nothing else
	const STALE_VOLATILE = { patterns: [core.stampPattern("目前沒有文獻筆記（", " 檢查）", { day: true })] };

	/**
	 * A card's text. New (existing null): frontmatter, # 缺口論證：<label>, the region, the user's template (unticked).
	 * Existing: only the region and the managed frontmatter keys change (gap_status from the user's part, the PubMed
	 * keys when facts.pubmed comes with recount, `updated` when anything else changed); every byte of the body outside
	 * the region stays, the user's tick included. facts as factsSection; facts.stale: the collection has no notes now.
	 * meta: { now }.
	 */
	function buildCard(existing, gap, facts, meta = {}) {
		let now = meta.now || new Date();
		let f = Object.assign({}, facts);
		if (existing === null || existing === undefined) {
			let pm = f.pubmed || {};
			let fm = setKeys("", {
				type: TYPE, zotero_collection: gap.topic || (f.topic && f.topic.path) || "", gap_id: gap.id || gapId(gap), gap_kind: gap.kind,
				intervention: gap.i ? gap.i.name : (f.intervention || ""), outcome: gap.o ? gap.o.name : "",
				pubmed_count: countOf(pm.count) === null ? "" : countOf(pm.count), pubmed_date: pm.date || "", pubmed_query: pm.query || "",
				gap_status: countOf(pm.count) ? "maybe-not" : "unchecked", created: now.toISOString(), updated: now.toISOString(),
			});
			let region = `${CARD_START}\n\n${factsSection(gap, Object.assign(f, { followUp: false }), meta)}\n\n${core.MARK_END}`;
			return `---\n${fm}\n---\n\n# 缺口論證：${gap.label}\n\n${region}\n\n${userTemplate()}`;
		}
		let { frontmatter, body } = core.splitFrontmatter(existing);
		let old = dashboard.parseFrontmatter(frontmatter || "");
		let fm = frontmatter || "";
		if (f.pubmed) {
			fm = setKeys(fm, { pubmed_count: countOf(f.pubmed.count) === null ? "" : countOf(f.pubmed.count), pubmed_date: f.pubmed.date || "", pubmed_query: f.pubmed.query || "" });
		}
		let cur = dashboard.parseFrontmatter(fm);
		let pubmed = { count: cur.pubmed_count === undefined ? "" : cur.pubmed_count, date: cur.pubmed_date || "", query: cur.pubmed_query || "" };
		let answers = userAnswers(existing);
		let r = regionOf(body);
		let section = f.stale
			? staleSection(gap.topic || String(old.zotero_collection || ""), r ? r.inner.trim() : "", meta)
			: factsSection(gap, Object.assign(f, { pubmed, followUp: answers.filled > 0 && thinRationale(answers.sections, gap) }), meta);
		let region = `${CARD_START}\n\n${section}\n\n${core.MARK_END}`;
		let newBody;
		if (r) newBody = body.slice(0, r.start) + region + body.slice(r.end);
		else {
			let h1 = /^# .*$/m.exec(body);
			let at = h1 ? h1.index + h1[0].length : 0;
			newBody = body.slice(0, at) + "\n\n" + region + "\n" + body.slice(at);
		}
		fm = setKeys(fm, { gap_status: cardStatus(existing, cur) });
		let joined = fm2 => `---\n${fm2}\n---\n` + (newBody.startsWith("\n") ? newBody : "\n" + newBody);
		let text = joined(fm);
		// A stale card's only change on another day is its 「（{day} 檢查）」: the card keeps its bytes and its `updated`
		if (core.keepUnchanged(existing, text, STALE_VOLATILE) === existing) return existing;
		return joined(setKeys(fm, { updated: now.toISOString() }));
	}

	// ---------- topic pages and seas (pure) ----------

	function indexKey(collection, id) {
		return `${collection}\u0000${id}`;
	}

	/** The cards of one collection: Map gap id → index entry ({ link, status, count, label, gapLabel }). */
	function gapIndexFor(index, collection) {
		let out = new Map();
		let prefix = `${collection}\u0000`;
		for (let [k, e] of index || []) if (k.startsWith(prefix)) out.set(k.slice(prefix.length), e);
		return out;
	}

	/**
	 * 「🧭 缺口論證卡」 on a topic page: one line per arguable gap (a link with the card's status, or 「還沒有卡片」),
	 * then the cards of other gaps of this collection, and where to make one. classic: a bold heading and a list;
	 * board: a zm-next card (topics.js nests it in 研究缺口與下一步). "" when there is neither a gap nor a card.
	 */
	function gapLines(gaps, index, opts = {}) {
		let collection = opts.collection || "";
		let mine = gapIndexFor(index, collection);
		let lines = (gaps || []).map((g) => {
			let e = mine.get(g.id);
			return `${g.label}：${e ? wikilink(e.link, e.label) : "還沒有卡片"}`;
		});
		let listed = new Set((gaps || []).map(g => g.id));
		for (let [id, e] of mine) if (!listed.has(id)) lines.push(`${e.gapLabel}：${wikilink(e.link, e.label)}`);
		if (!lines.length) return "";
		let name = collection.split("/").pop();
		let hint = `建立卡片：在 Zotero 分類「${name}」上按右鍵 → ZotMax ▸ 缺口論證卡（目前分類）…`;
		let intro = "只列可以論證的缺口：還沒有研究的「介入 × 結果」組合、有 RCT 卻沒有系統性回顧";
		if (opts.layout === "board") {
			return [`> [!zm-next|wide] 🧭 缺口論證卡（${lines.length}）`, `> ${intro}。`, ...lines.map(l => `> - ${l}`), ">", `> ${hint}`].join("\n");
		}
		return [`**🧭 缺口論證卡**（${intro}）\n${lines.map(l => `- ${l}`).join("\n")}`, hint].join("\n\n");
	}

	// ---------- Zotero ----------

	// Test hooks: dialog(view, model) → the answer (replaces the HTML dialog), launch(url), now()
	const runtime = {
		dialog: null,
		launch: null,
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

	function featureOn() {
		try {
			return !!ZB().features.isEnabled(FEATURE);
		}
		catch (e) {
			return false;
		}
	}

	function countOn() {
		return pref("gapCards.pubmedCount") !== false;
	}

	// core.js LAYOUTS has gapCards from 0.42.0; the same parts here until it does
	const FOLDERS = { organized: ["30 評讀與綜整", "缺口論證"], flat: ["Reviews", "缺口論證"] };

	function folderOf(settings) {
		let structure = core.structureOf(settings);
		if (core.LAYOUTS && core.LAYOUTS[structure] && core.LAYOUTS[structure].gapCards) return core.vaultFolder(settings, "gapCards");
		return [...core.splitFolder(settings && settings.defaults && settings.defaults.obsidianFolder), ...FOLDERS[structure]];
	}

	/** Every card in the folder: [{ path, file, rel, link, text, fm }]. */
	async function readCards(settings) {
		let parts = folderOf(settings);
		let dir = PathUtils.join(settings.vaultPath, ...parts);
		let children;
		try {
			children = await IOUtils.getChildren(dir);
		}
		catch (e) {
			return [];
		}
		let out = [];
		// By file name: the folder's listing order differs between systems (and so would the topic pages' card lines)
		let byName = (a, b) => (PathUtils.filename(a) < PathUtils.filename(b) ? -1 : PathUtils.filename(a) > PathUtils.filename(b) ? 1 : 0);
		for (let child of children.slice().sort(byName)) {
			let file = PathUtils.filename(child);
			if (file.startsWith(".") || !/\.md$/i.test(file)) continue;
			try {
				let text = await IOUtils.readUTF8(child);
				let fm = dashboard.parseFrontmatter(core.splitFrontmatter(text).frontmatter || "");
				if (fm.type !== TYPE) continue;
				let name = file.replace(/\.md$/i, "");
				out.push({ path: child, file, rel: [...parts, file].join("/"), link: [...parts, name].join("/"), text, fm });
			}
			catch (e) {
				Zotero.debug(`ZotMax: gap cards skipped ${child}: ${e}`);
			}
		}
		return out;
	}

	function entryOf(card, aliases) {
		let status = cardStatus(card.text, card.fm);
		let count = countOf(card.fm.pubmed_count);
		let gap = currentGap(gapFromCard(card.fm), aliases);
		return { link: card.link, rel: card.rel, path: card.path, status, count, label: statusLabel(status, count), gapLabel: gap.label, gapId: gap.id, collection: String(card.fm.zotero_collection || ""), query: String(card.fm.pubmed_query || "") };
	}

	/**
	 * Map "<collection path>\u0000<gap id>" → { link, rel, path, status, count, label, gapLabel, query } of every card;
	 * the gap id as the gap map has it now (aliases: concepts.js parseAliases().map).
	 */
	async function cardIndex(settings, aliases) {
		let index = new Map();
		for (let card of await readCards(settings)) {
			let e = entryOf(card, aliases);
			if (!index.has(indexKey(e.collection, e.gapId))) index.set(indexKey(e.collection, e.gapId), e);
		}
		return index;
	}

	/** The facts of a gap from the notes (offline): nearby studies and the skipped hint. */
	function offlineFacts(topic, gap, records, aliases) {
		let groups = groupsOf(aliases);
		let skipped = [];
		if (gap.kind === "pair") {
			for (let el of [gap.i, gap.o]) if (!englishTerms(el.name, groups).terms.length) skipped.push(el.name);
		}
		return { topic: { path: topic.path, name: topic.name, link: topic.link || "" }, nearby: nearby(records, gap, aliases), skipped };
	}

	/**
	 * After the dashboard (topics.js writeAll, before the pages): every card's region and status rewritten from the
	 * notes, offline (the PubMed fact stays as stored). ctx: { records, aliases, now, topicFor(path) → { path, name,
	 * link, records } | null, onWrite(path): called for each card rewritten }. Returns the index (cardIndex); never throws.
	 */
	async function refreshAll(settings, ctx = {}) {
		let index = new Map();
		try {
			let now = ctx.now || runtime.now();
			for (let card of await readCards(settings)) {
				try {
					let path = String(card.fm.zotero_collection || "");
					let topic = ctx.topicFor ? ctx.topicFor(path) : null;
					let gap = currentGap(gapFromCard(card.fm), ctx.aliases);
					let live = topic ? (topic.records || []).filter(r => !r.deleted) : [];
					let facts = live.length ? offlineFacts(topic, gap, live, ctx.aliases) : { stale: true };
					let text = buildCard(card.text, gap, facts, { now });
					if (text !== card.text) {
						await IOUtils.writeUTF8(card.path, text);
						if (ctx.onWrite) ctx.onWrite(card.path);
					}
					let e = entryOf(Object.assign({}, card, { text, fm: dashboard.parseFrontmatter(core.splitFrontmatter(text).frontmatter || "") }), ctx.aliases);
					if (!index.has(indexKey(e.collection, e.gapId))) index.set(indexKey(e.collection, e.gapId), e);
				}
				catch (e) {
					Zotero.logError(e);
				}
			}
		}
		catch (e) {
			Zotero.logError(e);
		}
		return index;
	}

	/**
	 * Write (or update) the card of a gap. topic: { path, name, link, records }; opts: { aliases, now, pubmed: { count,
	 * date, query } (count "" when not queried), index (cardIndex) }. A card the collection already has for this gap is
	 * updated: the PubMed keys and the region only. Returns { rel, path, link, created }.
	 */
	async function create(settings, topic, gap, opts = {}) {
		let now = opts.now || runtime.now();
		let index = opts.index || await cardIndex(settings, opts.aliases);
		let hit = index.get(indexKey(topic.path, gap.id));
		let facts = offlineFacts(topic, gap, (topic.records || []).filter(r => !r.deleted), opts.aliases);
		// An existing card without opts.pubmed (只更新事實) keeps its stored PubMed fact; a new one starts not queried
		if (opts.pubmed || !hit) facts.pubmed = opts.pubmed || { count: "", date: "", query: "" };
		if (hit) {
			let existing = await IOUtils.readUTF8(hit.path);
			let text = buildCard(existing, gap, facts, { now });
			if (text !== existing) await IOUtils.writeUTF8(hit.path, text);
			return { rel: hit.rel, path: hit.path, link: hit.link, created: false };
		}
		let parts = folderOf(settings);
		let dir = PathUtils.join(settings.vaultPath, ...parts);
		await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
		// A name another collection's card already has: the parent collection in the name, then a number
		let base = cardFileName(topic.path, gap);
		let name = base;
		for (let n = 1; await IOUtils.exists(PathUtils.join(dir, name + ".md")); n++) {
			name = n === 1 ? cardFileName(topic.path, gap, { withParent: true }) : `${cardFileName(topic.path, gap, { withParent: true })} (${n})`;
			if (n > 50) break;
		}
		let path = PathUtils.join(dir, name + ".md");
		if (gap.kind === "rct-no-sr" && opts.intervention) facts.intervention = opts.intervention;
		await IOUtils.writeUTF8(path, buildCard(null, gap, facts, { now }));
		return { rel: [...parts, name + ".md"].join("/"), path, link: [...parts, name].join("/"), created: true };
	}

	/** MeSH headings for an element's English words (≤ MAX_MESH, the first of each concept); [] on any error. */
	async function meshFor(terms) {
		if (!terms.length) return [];
		try {
			let SL = ZB().searchLinks;
			let mesh = await SL.suggestMesh(terms.join(", "));
			let out = [];
			for (let b of mesh.blocks) {
				let h = b.headings[0];
				if (h && !out.some(x => x.heading === h.heading)) out.push({ heading: h.heading, ui: h.ui, uid: h.uid });
				if (out.length >= MAX_MESH) break;
			}
			return out;
		}
		catch (e) {
			Zotero.debug(`ZotMax: gap cards MeSH lookup failed: ${e}`);
			return [];
		}
	}

	/** The PubMed count of a query (ESearch retmax=0, NCBI's rate). */
	async function pubmedCount(query) {
		let pw = ZB().pubmedWatch;
		let ncbi = await pw.ncbiSettings();
		let ctx = { throttle: pw.createThrottle(ncbi.apiKey ? 10 : 3, { sleep: pw.runtime.sleep }), requests: [] };
		let json;
		try {
			json = await pw.getJSON(pw.esearchURL(query, { retmax: 0 }, ncbi), ctx);
		}
		catch (e) {
			// Offline or NCBI down: not the query's fault
			throw Object.assign(e && typeof e === "object" ? e : new Error(String(e)), { network: true });
		}
		return pw.parseESearch(json).count;
	}

	/** The topic of a collection path as its topic page counts it: { path, name, link, records } or null. */
	function topicOf(settings, records, path) {
		let T = ZB().topics;
		let { pages } = T.topicGroups(settings, records);
		let hit = pages.find(x => x.topic.path === path);
		if (hit) return hit.topic;
		let below = records.filter(r => !r.deleted && (r.collections || []).some(c => c === path || String(c).startsWith(path + "/")));
		return below.length ? { path, name: path.split("/").pop(), link: "", records: below } : null;
	}

	function aliasesNow() {
		try {
			return ZB().concepts.parseAliases(pref("concepts.aliases")).map;
		}
		catch (e) {
			return new Map();
		}
	}

	/** The query view's model for a gap: the proposed query (with MeSH when counting is on) and where its words came from. */
	async function queryModel(gap, stats, aliases, hit) {
		let groups = groupsOf(aliases);
		let on = countOn();
		let line = (label, el) => (el.terms.length || el.mesh.length
			? `${label}的英文詞：${[...el.terms, ...el.mesh.map(h => `${h.heading} [MeSH]`)].join("、")}（來自 ${[...el.via, ...(el.mesh.length ? ["MeSH"] : [])].join("、")}）`
			: "");
		let element = async (name) => {
			let t = englishTerms(name, groups);
			return { name, terms: t.terms, via: t.via, mesh: on ? await meshFor(t.terms) : [] };
		};
		let model = { gap, countOff: !on, noCount: gap.kind === "rct-no-sr", lines: [], skipped: [], error: "", existing: !!hit, stored: hit ? hit.query || "" : "" };
		if (gap.kind === "rct-no-sr") {
			let top = stats.interventions[0];
			if (top) {
				let i = await element(top.name);
				let q = gapQuery(i, null);
				model.query = q.query;
				model.intervention = top.name;
				model.lines = [line("介入", i)].filter(Boolean);
				model.skipped = q.skipped;
			}
			else model.query = "";
			return model;
		}
		let i = await element(gap.i.name);
		let o = await element(gap.o.name);
		let q = gapQuery(i, o);
		// 重新查筆數: the card's own query (the user may have edited it), else the proposal
		model.proposed = q.query;
		model.query = model.stored || q.query;
		model.lines = [line("介入", i), line("結果", o)].filter(Boolean);
		model.skipped = q.skipped;
		return model;
	}

	// ---------- the dialog ----------

	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const DIALOG_STYLE = "width: min(680px, 94vw); max-height: 90vh; overflow: auto; padding: 16px 18px; border: 1px solid rgba(128,128,128,0.5); border-radius: 8px; background: Canvas; color: CanvasText; font: message-box;";

	/** One HTML <dialog> for every view (list, query, busy, done); null when the window has none. */
	function htmlUI(win) {
		let doc = win && win.document;
		let dialog = null;
		try {
			dialog = doc.createElementNS(HTML_NS, "dialog");
		}
		catch (e) {}
		if (!dialog || typeof dialog.showModal !== "function") return null;
		dialog.setAttribute("style", DIALOG_STYLE);
		let el = (tag, style, text) => {
			let e = doc.createElementNS(HTML_NS, tag);
			if (style) e.setAttribute("style", style);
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
		let button = (text, answer, primary) => {
			let b = el("button", primary ? "font-weight: 600;" : "", text);
			b.addEventListener("click", () => finish(typeof answer === "function" ? answer() : answer));
			return b;
		};
		let render = (view, m) => {
			dialog.replaceChildren();
			let title = el("div", "font-size: 1.15em; font-weight: 600;", m.title);
			title.setAttribute("id", "zb-gap-title");
			dialog.setAttribute("aria-labelledby", "zb-gap-title");
			dialog.append(title);
			if (view === "list") {
				dialog.append(el("div", "opacity: 0.8; margin: 4px 0 10px;", m.lead));
				for (let row of m.rows) {
					let box = el("div", "display: flex; gap: 8px; align-items: center; padding: 6px 0; border-top: 1px solid rgba(128,128,128,0.3);");
					let text = el("div", "flex: 1;");
					text.append(el("div", "font-weight: 600;", row.gap.label), el("div", "opacity: 0.75; font-size: 0.92em;", row.status));
					box.append(text);
					if (row.card) box.append(button(m.openLabel || "在 Obsidian 開啟", { action: "open", id: row.gap.id }), ...(row.gap.kind === "pair" ? [button("重新查筆數…", { action: "recount", id: row.gap.id })] : []));
					else box.append(button("建立論證卡…", { action: "create", id: row.gap.id }, true));
					dialog.append(box);
				}
				let bar = el("div", "display: flex; justify-content: flex-end; margin-top: 12px;");
				bar.append(button("關閉", { action: "cancel" }));
				dialog.append(bar);
			}
			else if (view === "query") {
				dialog.append(el("div", "font-weight: 600; margin-top: 8px;", m.gap.label));
				let label = el("div", "font-weight: 600; margin-top: 8px;", "PubMed 檢索式（可以修改，只用在這張卡）");
				let area = el("textarea", "width: 100%; box-sizing: border-box; font: inherit; resize: vertical;");
				area.setAttribute("rows", "4");
				area.setAttribute("aria-label", "PubMed 檢索式（可以修改，只用在這張卡）");
				area.value = m.query || "";
				dialog.append(label, area);
				for (let l of m.lines) dialog.append(el("div", "opacity: 0.8; font-size: 0.92em; margin-top: 4px;", l));
				for (let s of m.skipped) dialog.append(el("div", "opacity: 0.8; font-size: 0.92em; margin-top: 4px;", skippedLine(s)));
				if (m.noCount) dialog.append(el("div", "opacity: 0.8; margin-top: 6px;", "這類缺口不查筆數：卡片會附 Cochrane Library、PROSPERO 和 PubMed 系統性回顧的連結。"));
				else if (m.countOff) dialog.append(el("div", "opacity: 0.8; margin-top: 6px;", "查筆數已在設定關閉，只會建立卡片和檢索式。"));
				if (m.error) dialog.append(el("div", "color: #c62828; margin-top: 6px;", m.error));
				let bar = el("div", "display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px;");
				let read = action => () => ({ action, query: area.value });
				if (!m.noCount && !m.countOff) {
					let count = button(m.existing ? "查 PubMed 筆數並更新卡片" : "查 PubMed 筆數並建立卡片", read("count"), true);
					let sync = () => { count.disabled = !area.value.trim(); };
					area.addEventListener("input", sync);
					sync();
					bar.append(count);
				}
				bar.append(button(m.existing ? "只更新事實（不查筆數）" : "只建立卡片（不查筆數）", read("only")), button("取消", { action: "cancel" }));
				dialog.append(bar);
			}
			else if (view === "busy") {
				dialog.append(el("div", "margin-top: 10px;", m.message));
			}
			else {
				dialog.append(el("div", "margin-top: 10px;", m.message));
				let bar = el("div", "display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px;");
				bar.append(button(m.openLabel || "在 Obsidian 開啟", { action: "open" }, true), button("回到清單", { action: "back" }), button("關閉", { action: "cancel" }));
				dialog.append(bar);
			}
		};
		return {
			show(view, model) {
				render(view, model);
				if (!dialog.open) {
					try {
						dialog.showModal();
					}
					catch (e) {
						Zotero.logError(e);
					}
				}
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

	/** Services.prompt when there is no HTML dialog: pick a gap, edit the query, then count or not. */
	function promptUI(win) {
		return {
			async show(view, m) {
				if (view === "list") {
					let sel = { value: 0 };
					let labels = m.rows.map(r => `${r.gap.label}（${r.status}）`);
					if (!Services.prompt.select(win, m.title, m.lead, labels, sel)) return { action: "cancel" };
					let row = m.rows[sel.value];
					return row ? { action: row.card && row.gap.kind !== "pair" ? "open" : row.card ? "recount" : "create", id: row.gap.id } : { action: "cancel" };
				}
				if (view === "query") {
					let input = { value: m.query || "" };
					let text = ["PubMed 檢索式（可以修改，只用在這張卡）", ...m.lines, ...m.skipped.map(skippedLine), m.error].filter(Boolean).join("\n");
					if (!Services.prompt.prompt(win, m.title, text, input, null, { value: false })) return { action: "cancel" };
					let counting = !m.noCount && !m.countOff && String(input.value || "").trim();
					return { action: counting ? "count" : "only", query: input.value };
				}
				if (view === "done") {
					ZB().main.notify("ZotMax：缺口論證卡", m.message);
					return { action: "cancel" };
				}
				return { action: "busy" };
			},
			close() {},
		};
	}

	/**
	 * Open a card (vault-relative rel): main.openNote (obsidian:// in a vault, the file itself in a plain folder).
	 * runtime.launch (tests) gets what would be opened: the obsidian:// link or the file's absolute path.
	 */
	function openCard(settings, rel) {
		if (!runtime.launch) {
			ZB().main.openNote(settings, rel);
			return;
		}
		runtime.launch(settings.app === "folder"
			? PathUtils.join(settings.vaultPath, ...rel.split("/"))
			: core.obsidianURI(settings.vaultName || PathUtils.filename(settings.vaultPath), rel));
	}

	/** The open button's label: 「在 Obsidian 開啟」, or 「開啟卡片檔」 in a plain notes folder. */
	function openLabel(settings) {
		return settings && settings.app === "folder" ? "開啟卡片檔" : "在 Obsidian 開啟";
	}

	/**
	 * Command 「缺口論證卡（目前分類）…」: the collection's arguable gaps, a card created only when the user clicks
	 * 「建立論證卡…」, the PubMed query shown (and editable) before anything is counted. Returns the last card written
	 * ({ rel, created, count }) or null.
	 */
	async function open(collection, win) {
		let main = ZB().main;
		let headline = "ZotMax：缺口論證卡";
		if (!featureOn()) {
			main.notifyFeatureOff(FEATURE);
			return null;
		}
		if (!collection) {
			main.notify(headline, "請先在左側選取分類。");
			return null;
		}
		let settings;
		try {
			// Without a notes folder: asks once for a plain folder (design 1.0.0 §2.2); the cards read the literature notes
			settings = await main.notesPlace(headline, { purpose: "缺口論證卡", win, readsNotes: true });
		}
		catch (e) {
			main.notify("ZotMax 設定有誤", String(e.message || e));
			return null;
		}
		if (!settings) return null;
		let path = ZB().adapter.collectionPath(collection);
		let records = (await ZB().dashboard.literatureRecords(settings)).filter(r => !r.deleted);
		let aliases = aliasesNow();
		let topic = topicOf(settings, records, path);
		let stats = topic ? ZB().topics.topicStats(topic, { aliases, now: runtime.now() }) : null;
		let gaps = stats ? arguableGaps(stats, topic) : [];
		if (!gaps.length) {
			main.notify(headline, "這個分類目前沒有可以論證的缺口：至少要兩篇文獻的 AI 筆記有「介入」和「結果指標」，而且有還沒有研究的組合；或已有 3 篇以上 RCT 卻沒有系統性回顧。");
			return null;
		}
		let ui = runtime.dialog ? { show: (view, model) => Promise.resolve(runtime.dialog(view, model)), close() {} } : (htmlUI(win || Zotero.getMainWindow()) || promptUI(win || Zotero.getMainWindow()));
		let title = `缺口論證卡：${topic.name}`;
		let openText = openLabel(settings);
		let last = null;
		try {
			for (;;) {
				let index = await cardIndex(settings, aliases);
				let mine = gapIndexFor(index, topic.path);
				let rows = gaps.map(g => ({ gap: g, card: mine.get(g.id) || null, status: mine.get(g.id) ? mine.get(g.id).label : "還沒有卡片" }));
				let pick = await ui.show("list", {
					title, rows, openLabel: openText,
					lead: "只列可以論證的缺口：文獻庫裡還沒有研究的「介入 × 結果」組合，和「有 RCT 卻沒有系統性回顧」。這些是從 AI 筆記的字詞推算的，不是系統性檢索；建立卡片後先確認不是漏找，理由由你寫。ZotMax 不判斷這個缺口值不值得研究。",
				});
				let row = pick && rows.find(r => r.gap.id === pick.id);
				if (!pick || pick.action === "cancel" || !row) break;
				if (pick.action === "open") {
					if (row.card) openCard(settings, row.card.rel);
					continue;
				}
				let model = Object.assign(await queryModel(row.gap, stats, aliases, row.card), { title });
				let written = null;
				for (;;) {
					let answer = await ui.show("query", model);
					if (!answer || answer.action === "cancel") break;
					let query = String(answer.query === undefined ? model.query : answer.query).trim();
					let pubmed = { count: "", date: "", query };
					if (answer.action === "count" && !model.noCount && countOn() && query) {
						// The proposal without an element counts the other one alone: not 「介入 AND 結果」
						if (model.skipped.length && query === String(model.proposed || "").trim()) {
							model = Object.assign({}, model, { query, error: `檢索式裡還沒有「${model.skipped.join("」「")}」：先在檢索式加上它的英文詞再查筆數，或選「${model.existing ? "只更新事實" : "只建立卡片"}（不查筆數）」。` });
							continue;
						}
						await ui.show("busy", { title, message: "查詢 PubMed 中…" });
						try {
							pubmed.count = await pubmedCount(query);
							pubmed.date = localDay(runtime.now());
						}
						catch (e) {
							model = Object.assign({}, model, { query, error: e && e.network ? `連不上 PubMed（${e.message || e}）：檢查網路後再試一次，或選「${model.existing ? "只更新事實" : "只建立卡片"}（不查筆數）」。` : `PubMed 不接受這個檢索式：${e.message || e}` });
							continue;
						}
					}
					else if (row.card && query === String(model.stored || "").trim()) {
						// 只更新事實: the stored PubMed fact stays as it was (a changed query is stored, its count unknown)
						pubmed = null;
					}
					written = await create(settings, topic, row.gap, { aliases, now: runtime.now(), pubmed, intervention: model.intervention });
					last = Object.assign({ count: pubmed ? pubmed.count : "" }, written);
					break;
				}
				if (!written) continue;
				let done = await ui.show("done", { title, message: `${written.created ? "已建立" : "已更新事實"}：${written.rel}`, rel: written.rel, openLabel: openText });
				if (done && done.action === "open") {
					openCard(settings, written.rel);
					break;
				}
				if (!done || done.action !== "back") break;
			}
		}
		catch (e) {
			Zotero.logError(e);
			main.notify(headline, `產生失敗：${e.message || e}`);
		}
		finally {
			ui.close();
		}
		return last;
	}

	return {
		FEATURE, TYPE, BURCHETT, STATUS_LABELS, DERIVED_NOTE, DERIVED_NOTE_DESIGN, FOLLOW_UP_QUESTION, RCT_LABEL, CARD_START, runtime,
		arguableGaps, gapId, cardFileName, nearby, englishTerms, gapQuery, skippedLine, factsSection, staleSection, thinRationale, followUp,
		userAnswers, cardStatus, statusLabel, userTemplate, buildCard, gapFromCard, currentGap, gapLines, gapIndexFor,
		folderOf, cardIndex, refreshAll, create, open,
	};
});
