/*
 * ZotMax — PICO 問題卡 and PICO 表 (feature pico): the Ask step of evidence-based practice, and one table that
 * answers it.
 *
 *   問題卡   one card per research project (a Zotero collection; the library itself when none is selected),
 *            kept in the pref pico.cards as JSON: the question type (治療／預防, 診斷, 預後, 病因, 意義／經驗),
 *            P, I, C, O, T, the user's setting, the question sentence and notes. The card window shows one
 *            coaching hint per element and a live 聚焦檢查 (checkCard: pure rules, no AI), can compose a sentence
 *            from the elements on request (composeQuestion; the user edits it), and, while 醫學資料庫搜尋連結 is on,
 *            shows the search string the elements make (search-links.js picoQuery) with links into the
 *            databases, grouped top-down by the 6S order (searchLayers: 指引 → 摘要型資源 → 系統性回顧 → 單篇研究;
 *            DiCenso et al., 2009; Alonso-Coello et al., 2010), plus the user's own guideline pages (the pref
 *            pico.guidelineLinks, one 「名稱|URL」 per line). The card's mode says how to use the layers: 臨床問題
 *            (stop at the first layer with a usable answer) or 論文／系統性回顧 (search every layer and record it).
 *            「不確定是哪一種？」 explains the question types with yes/no questions; the user still picks the type.
 *            The question is written by the user; nothing here calls an AI or goes online.
 *   檢索詞表  (option pico.vocab, vocab.js) in the card window: P, I, O each as 中文詞, 英文自由詞, MeSH (with its
 *            Entry Terms) and CINAHL 主題詞, from the card, the user, NLM's MeSH (查 MeSH, the only part that goes
 *            online, while 醫學資料庫搜尋連結 is on) and the 概念卡片 aliases; only ticked words make the PubMed,
 *            CINAHL and 華藝／臺灣博碩士論文 strings and the methods-chapter keyword table. Stored as card.vocab; the
 *            6S layers below keep using the card's fields.
 *   研究主題  (研究主題精靈, topic-wizard.js) card.topic: the topic sentence, the keyword sources, the PubMed query and
 *            count, the bot action and the day; shown read-only at the top of the card window (normalizeTopic).
 *   PICO 表   the selected items (or a collection: its full-text-included studies once screening has started)
 *            as one table: citation, design, N, P, I, C, O, 主要結果, evidence level, appraisal, and, with a
 *            card, 對照本題 (matchCard: a word match per element, never a judgement). The values come from each
 *            item's AI note (its structured data and 「主要結果」) and are marked as the AI's; a verified 文獻評讀表
 *            overrides the appraisal (appraisal-form.js). Written as a Markdown note (the Obsidian vault's
 *            Reviews folder, else a folder the user picked, else Downloads), a CSV, and an HTML file Word opens
 *            as a table; 「複製成表格」 puts the table on the clipboard as HTML for pasting into Word; a Notion page
 *            when the PRISMA parent page is set (screening.js). The note's managed block is rewritten on every
 *            export; 「✍️ 我的筆記」 is kept.
 *   PRISMA   the PRISMA note of a collection with a card gets a 「本題 PICO」 section (screening.js asks
 *            cardMarkdown for it).
 *   檢索詞    pearl growing: the subject terms the papers carry as Zotero tags (MeSH from PubMed, author keywords),
 *            counted by paper and marked when the card already has them — a section of the PICO 表 note, and in
 *            the card window the collection's common terms the card lacks (keywordSuggestions).
 *   撤稿     items Zotero marks as retracted (retraction.js) get ⛔ before their citation in every version of the
 *            table, a 撤稿 CSV column and, once, the question what to do with them (retraction.LEGEND).
 *
 * The functions down to "Zotero" are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), require("./synthesis.js"), require("./screening.js"), require("./search-links.js"), require("./vocab.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).pico = factory(root.ZB.core, root.ZB.synthesis, root.ZB.screening, root.ZB.searchLinks, root.ZB.vocab, root);
	}
})(this, function (core, synthesis, screening, searchLinks, vocabModule, scope) {
	const PREF = "extensions.zotero-bridge.";
	const FEATURE = "pico";
	const CARD_TITLE = "PICO 問題卡";
	const TABLE_TITLE = "PICO 表";
	const CARD_URL = "chrome://zotero-bridge/content/pico-card.xhtml";
	const TABLE_URL = "chrome://zotero-bridge/content/pico-table.xhtml";
	const CARD_ROOT = "zb-pico-card";
	const TABLE_ROOT = "zb-pico-table";
	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const SELECTED_NAME = "選取的文獻";
	const REVIEW_FOLDER = "Reviews";
	const USER_HEADING = "✍️ 我的筆記";
	const NOT_REPORTED_RE = /^(?:n\/?a|null|none|nil|未報告|未提及|不適用|無|沒有)$/i;
	const MAX_OUTCOMES = 3;
	const MAX_GUIDELINE_LINKS = 10;
	// retraction.js LEGEND, for when that module is not loaded (Node tests)
	const RETRACTION_LEGEND = "⛔ 已撤稿：Zotero 的撤稿資料（Retraction Watch）標示這篇已撤稿。這篇在你的回顧裡要怎麼處理？";
	// The 檢索詞表's fallback for 已在檢索式 when nothing is saved
	const CARD_QUERY_LABEL = "問題卡的檢索式";

	/**
	 * Question types. labels: what P, I, C and O mean for that type (質性 questions follow PICo: the phenomenon of
	 * interest and the context); hints: one coaching question per element, shown under the field.
	 */
	const TYPES = [
		{ id: "treatment", label: "治療／預防",
			labels: { p: "族群（P）", i: "介入（I）", c: "對照（C）", o: "結果（O）" },
			hints: {
				p: "誰？年齡、疾病或狀況、場域（病房、社區…）。只寫「病人」太寬，寫得出「65 歲以上住院病人」才搜得準。",
				i: "做什麼？由誰做、做多久、多頻繁。一個介入就好，兩個以上請分成兩張卡。",
				c: "跟什麼比？常規照護、安慰劑、另一種做法，或沒有介入。沒有對照也可以，但找到的多半是單組研究。",
				o: "量什麼、什麼時候量、用什麼工具？病人在乎的結果（跌倒、疼痛、再住院）優先，1–3 個就好。",
			} },
		{ id: "diagnosis", label: "診斷",
			labels: { p: "族群（P）", i: "檢測／工具（I）", c: "參考標準（C）", o: "要診斷的狀況（O）" },
			hints: {
				p: "誰接受這個檢測？疾病盛行率不同，準確度也不同，所以場域要寫。",
				i: "哪個檢測、量表或工具？誰施測、何時施測。",
				c: "跟哪個參考標準（gold standard）比？",
				o: "要診斷或篩檢出什麼狀況？準確度用敏感度、特異度、likelihood ratio 看。",
			} },
		{ id: "prognosis", label: "預後",
			labels: { p: "族群（P）", i: "預後因子／暴露（I）", c: "沒有該因子（C）", o: "結果（O）" },
			hints: {
				p: "誰？病程哪個階段？",
				i: "哪個因子、特徵或暴露可能影響結果？",
				c: "沒有這個因子的人（可留空）。",
				o: "多久之後、哪個結果？死亡、復發、功能、生活品質。",
			} },
		{ id: "etiology", label: "病因／危害",
			labels: { p: "族群（P）", i: "暴露／危險因子（I）", c: "沒有暴露（C）", o: "結果（O）" },
			hints: {
				p: "誰可能暴露？",
				i: "暴露於什麼？劑量、時間。",
				c: "沒有暴露、或暴露較少的人。",
				o: "可能造成的傷害或疾病；多久之後出現。",
			} },
		{ id: "meaning", label: "意義／經驗（質性）",
			labels: { p: "對象（P）", i: "關注的現象（I）", c: "情境（Co）", o: "（質性問題通常不填）" },
			hints: {
				p: "誰的經驗？病人、家屬、護理師？",
				i: "想理解的經驗、感受或過程是什麼？",
				c: "在什麼情境裡？文化、場域、病程階段。",
				o: "質性問題多半沒有量化結果；要寫也可以。",
			} },
	];
	const TYPE_BY_ID = new Map(TYPES.map(t => [t.id, t]));

	/**
	 * 「不確定是哪一種？」: one yes/no question per question type, with why. An explanation only: nothing here sets the
	 * type or fills a field.
	 */
	const TYPE_HELPER = [
		{ type: "treatment", ask: "想知道某個做法（治療、護理措施、衛教、預防）有沒有效？", why: "比較做與不做、或兩種做法的結果。" },
		{ type: "diagnosis", ask: "想知道某個檢查、量表或評估工具，能不能正確找出某個狀況？", why: "看的是準確度：敏感度、特異度。" },
		{ type: "etiology", ask: "想知道某個暴露或危險因子，會不會造成傷害或疾病？", why: "通常沒辦法隨機分派，多半是世代或病例對照研究。" },
		{ type: "prognosis", ask: "想知道有某種狀況或特徵的人，之後會怎樣？", why: "例如存活、復發、功能恢復，看的是時間和病程。" },
		{ type: "meaning", ask: "想了解人的經驗、感受或想法，而不是數字？", why: "質性研究回答這類問題（訪談、觀察）。" },
	];

	/**
	 * What the card is for. 臨床問題: search top-down and stop at the first layer with a usable answer; 論文／系統性回顧:
	 * search every layer and record what was searched.
	 */
	const MODES = [
		{ id: "clinical", label: "臨床問題", layerNote: "這層找到可用的就可以停",
			lead: "臨床問題：從上層往下找。上層的指引和摘要已經有人評讀、整合過證據；上層沒有可用的答案，再往下一層。" },
		{ id: "review", label: "論文／系統性回顧", layerNote: "每一層都要查，並記下查了什麼",
			lead: "論文／系統性回顧：每一層都要查。每個資料庫記下檢索式、日期和筆數，PRISMA 流程圖和方法章節會用到。" },
	];
	const MODE_BY_ID = new Map(MODES.map(m => [m.id, m]));
	// A card saved before the modes existed is a 論文／系統性回顧 card when its question names a review, or its notes
	// name a thesis and a review; a clinical card's notes often mention finding a review, and 「非系統性回顧」 is not one
	const REVIEW_RE = /(?<!非|不是)(?:系統性(?:文獻)?回顧|統合分析|後設分析|範域回顧|範疇(?:性)?回顧|範圍(?:界定)?回顧|整合性文獻回顧)|(?<!\bnot an? |non-)(?:systematic review|scoping review|meta-analy|integrative review)/i;
	const THESIS_RE = /碩士論文|博士論文|學位論文|畢業論文|thesis|dissertation/i;

	/**
	 * The 6S order, top-down (DiCenso et al., 2009; Alonso-Coello et al., 2010), with the search-links.js sources of
	 * each layer. Only free or already-listed sources; a layer whose sources are all turned off is left out.
	 * query: "broad" (P AND I only: fewer concepts for the guideline and summary sites, whose search is coarser) or "full".
	 */
	const LAYERS = [
		{ id: "guideline", label: "指引", hint: "臨床指引：已經整合、評讀過證據，並給出建議。", sources: ["nice", "rnao", "gin", "tw-gov", "guideline-pdf"], query: "broad", custom: true },
		{ id: "summary", label: "摘要型資源", hint: "評讀過的證據摘要；TRIP 也會一起列出指引和系統性回顧。JBI、UpToDate 需機構權限。", sources: ["trip", "jbi", "uptodate"], query: "broad" },
		{ id: "review", label: "系統性回顧", hint: "把同一個問題的研究整合起來的回顧。", sources: ["cochrane", "pubmed-sr"], query: "full" },
		{ id: "study", label: "單篇研究", hint: "原始研究：RCT、世代研究、質性研究…。", sources: ["pubmed", "cinahl", "scholar", "airiti", "ndltd"], query: "full" },
	];
	// The qualitative search terms checkCard suggests for 意義／經驗 questions (Booth, 2016)
	const QUALITATIVE_RE = /qualitativ|interview|phenomenolog|grounded theory|focus group|ethnograph|質性|訪談|現象學|紮根|焦點團體/i;
	// Accuracy words a diagnosis card may carry into the search string (checkCard says they usually stay out)
	const ACCURACY_RE = /sensitiv|specificit|accuracy|predictive value|likelihood ratio|\bROC\b|\bAUC\b|敏感度|靈敏度|特異度|特異性|準確度|準確性|預測值|概似比/i;
	const TEXT_FIELDS = ["p", "i", "c", "o", "t", "setting", "question", "notes"];
	// English words that match too easily between any two fields
	const STOP_WORDS = new Set(["with", "without", "from", "that", "this", "than", "them", "they", "their", "have", "after", "before", "during", "usual",
		"care", "group", "study", "patients", "patient", "people", "adults", "versus", "other", "more", "less", "over", "under", "into", "among", "between"]);

	// Test hooks: cardDialog(info), tableDialog(info), notice(info), reveal(path), copy(html, text), downloads(), now()
	const runtime = {};
	let busy = false;

	function ZB() {
		return scope.ZB;
	}

	// vocab.js (the 檢索詞表): null when it is not loaded
	function V() {
		return vocabModule || (scope.ZB && scope.ZB.vocab) || null;
	}

	// ---------- cards (pure) ----------

	function oneLine(s) {
		return String(s === null || s === undefined ? "" : s).replace(/\s+/g, " ").trim();
	}

	function text(s) {
		return String(s === null || s === undefined ? "" : s).replace(/\r\n?/g, "\n").trim();
	}

	function emptyCard() {
		return { type: "treatment", mode: "clinical", p: "", i: "", c: "", o: "", t: "", setting: "", question: "", notes: "", updatedAt: "" };
	}

	/**
	 * A card from stored JSON or the window: every field a trimmed string, the type one of TYPES, the mode one of
	 * MODES (a card without one: 論文／系統性回顧 when its question names a review or its notes a thesis and a review,
	 * else 臨床問題), and the 檢索詞表 (vocab.js normalizeVocab) only when it has a word, so a card without one keeps
	 * its 0.40.0 shape.
	 */
	function normalizeCard(raw) {
		let card = emptyCard();
		if (!raw || typeof raw !== "object") return card;
		card.type = TYPE_BY_ID.has(raw.type) ? raw.type : "treatment";
		for (let f of TEXT_FIELDS) card[f] = text(raw[f]);
		let isReview = REVIEW_RE.test(card.question) || (THESIS_RE.test(card.notes) && REVIEW_RE.test(card.notes));
		card.mode = MODE_BY_ID.has(raw.mode) ? raw.mode : (isReview ? "review" : "clinical");
		card.updatedAt = oneLine(raw.updatedAt);
		let vocab = raw.vocab && V() ? V().normalizeVocab(raw.vocab) : null;
		if (vocab) card.vocab = vocab;
		let topic = normalizeTopic(raw.topic);
		if (topic) card.topic = topic;
		return card;
	}

	/**
	 * 研究主題 (topic-wizard.js): what the 研究主題精靈 last recorded for this card — the topic sentence, where the keywords
	 * came from (「ChatGPT（貼上回答）」「我加的」), the PubMed query, whether the user edited it, the count, what happened to
	 * the bot and the day. null without a topic, so a card the wizard never touched keeps its 0.42.0 shape.
	 */
	function normalizeTopic(raw) {
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
		let topicText = oneLine(raw.text).slice(0, 300);
		if (!topicText) return null;
		let count = Number(raw.count);
		let at = oneLine(raw.at);
		return {
			text: topicText,
			sources: [...new Set((Array.isArray(raw.sources) ? raw.sources : []).map(oneLine).filter(Boolean))].slice(0, 10).map(s => s.slice(0, 80)),
			query: oneLine(raw.query).slice(0, 4000),
			edited: raw.edited === true,
			count: raw.count !== null && raw.count !== undefined && raw.count !== "" && Number.isFinite(count) && count >= 0 ? Math.floor(count) : null,
			bot: ["created", "updated"].includes(raw.bot) ? raw.bot : "",
			at: /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : "",
		};
	}

	function modeOf(card) {
		return MODE_BY_ID.get(card && card.mode) || MODES[0];
	}

	/** 「不確定是哪一種？」: the yes/no questions with each type's label. */
	function typeHelper() {
		return TYPE_HELPER.map(h => ({ type: h.type, label: TYPE_BY_ID.get(h.type).label, ask: h.ask, why: h.why }));
	}

	function typeOf(card) {
		return TYPE_BY_ID.get(card && card.type) || TYPES[0];
	}

	/** The element labels for a card's question type. */
	function fieldLabels(card) {
		return typeOf(card).labels;
	}

	function fieldHints(card) {
		return typeOf(card).hints;
	}

	/** Something was written (an empty card is not saved). */
	function cardHasContent(card) {
		return TEXT_FIELDS.some(f => text(card && card[f]));
	}

	/** Worth keeping in the card window: a text field, a word of the 檢索詞表 or a topic (a card of the 研究主題精靈 has only those two). */
	function cardWorthSaving(card) {
		let c = normalizeCard(card);
		return cardHasContent(c) || !!c.vocab || !!c.topic;
	}

	/** To compare two cards: without the times, and the Entry Terms count that only opening a heading's list fills in. */
	function contentOf(card) {
		return JSON.stringify(card, (key, value) => (key === "updatedAt" || key === "entryCount" ? undefined : value));
	}

	/**
	 * The card to save when the stored one changed while the window was open (the 研究主題精靈 wrote it): what the user
	 * changed in the window stays, the rest is the stored card's, with its topic and the words added or ticked there.
	 * opened: the card the window started from. → { card, left: the words the 檢索詞表 has no room for }.
	 */
	function mergeStored(card, opened, stored) {
		let out = normalizeCard(card);
		let base = normalizeCard(opened);
		let now = normalizeCard(stored);
		let left = [];
		for (let f of ["type", "mode", ...TEXT_FIELDS]) if (out[f] === base[f]) out[f] = now[f];
		if (now.topic) out.topic = now.topic;
		if (now.vocab) {
			let VM = V();
			let name = t => t.heading || t.t;
			let find = (list, t) => (list || []).find(x => VM.termKey(name(x)) === VM.termKey(name(t)));
			let merge = (mine, before, after, cap) => {
				for (let t of after) {
					let old = find(before, t);
					if (old && contentOf(old) === contentOf(t)) continue;
					let m = find(mine, t);
					if (!m) {
						if (mine.length < cap) mine.push(t);
						else left.push(name(t));
						continue;
					}
					if (t.on && !(old && old.on)) m.on = true;
					if (t.entry) merge(m.entry, old && old.entry, t.entry, VM.CAPS.entry);
				}
			};
			let vocab = out.vocab || { updatedAt: now.vocab.updatedAt };
			for (let k of Object.keys(now.vocab).filter(x => x !== "updatedAt")) {
				vocab[k] = vocab[k] || { zh: [], en: [], mesh: [], cinahl: [] };
				for (let kind of ["zh", "en", "mesh", "cinahl"]) merge(vocab[k][kind], base.vocab && base.vocab[k] && base.vocab[k][kind], now.vocab[k][kind], VM.CAPS[kind]);
			}
			out.vocab = vocab;
		}
		return { card: normalizeCard(out), left };
	}

	/** One field's terms: split at commas, slashes and and/or; brackets and quotes removed; placeholders dropped. */
	function terms(value) {
		let s = String(value === null || value === undefined ? "" : value).normalize("NFKC").replace(/[`"“”「」『』()（）[\]【】{}]/g, " ");
		let parts = s.split(/\s*(?:[、，,;；／/|\n]|\s(?:and|or|vs\.?|versus)\s)\s*/i)
			.map(t => t.replace(/\s+/g, " ").trim())
			.filter(t => t.length >= 2 && !NOT_REPORTED_RE.test(t));
		return [...new Set(parts)];
	}

	/** What the card means to search-links.js picoQuery (the AI note's field names). */
	function cardAsStudy(card) {
		let c = normalizeCard(card);
		return { population: c.p, intervention: c.i, comparison: c.c, outcomes: c.o };
	}

	/** The card's search strings ({ en, all, blocks, skipped } from search-links.js), null without P, I, C or O. */
	function cardQuery(card, opts = {}) {
		if (!searchLinks || !searchLinks.picoQuery) return null;
		return searchLinks.picoQuery(cardAsStudy(card), { includeC: opts.includeC !== false });
	}

	/**
	 * A question sentence from the elements, by question type: a starting point the user edits. "" when there is
	 * no P or no I.
	 */
	function composeQuestion(card) {
		let c = normalizeCard(card);
		let p = oneLine(c.p);
		let i = oneLine(c.i);
		let co = oneLine(c.c);
		let o = oneLine(c.o);
		let t = oneLine(c.t);
		if (!p || !i) return "";
		let when = t ? `（${t}）` : "";
		switch (c.type) {
			case "diagnosis":
				return `在${p}中，${i}${co ? `相較於${co}` : ""}，診斷${o || "目標狀況"}的準確度如何？`;
			case "prognosis":
				return `在${p}中，有${i}${co ? `相較於${co}` : ""}者，${o || "預後"}${when}有何不同？`;
			case "etiology":
				return `${p}暴露於${i}${co ? `（相較於${co}）` : ""}，${o || "不良結果"}的風險${when}是否增加？`;
			case "meaning":
				return `${p}在${co || "其情境"}中，對${i}的經驗與感受為何？`;
			default:
				return `在${p}中，${i}${co ? `相較於${co}` : ""}，對${o || "結果"}的效果${when}如何？`;
		}
	}

	function hasEnglish(s) {
		return /[A-Za-z]{3,}/.test(String(s || ""));
	}

	/**
	 * 聚焦檢查: what would make the question hard to search or answer, as [{ level: "warn" | "info", field, text }].
	 * Rules only, no AI; an empty list means nothing to point out.
	 */
	function checkCard(card) {
		let c = normalizeCard(card);
		let labels = fieldLabels(c);
		let out = [];
		let add = (level, field, t) => out.push({ level, field, text: t });
		let p = oneLine(c.p);
		let i = oneLine(c.i);
		let co = oneLine(c.c);
		let o = oneLine(c.o);
		if (!p) add("warn", "p", `還沒寫${labels.p}：沒有族群，什麼研究都找得到，也都不一定適用。`);
		else if (p.normalize("NFKC").length < 4) add("info", "p", `${labels.p}只有幾個字：想想年齡、疾病或場域能不能寫進去，搜尋會準很多。`);
		if (!i) add("warn", "i", `還沒寫${labels.i}。`);
		else if (terms(i).length > 1 && c.type !== "meaning") add("info", "i", `${labels.i}有 ${terms(i).length} 個：一張卡一個介入，比較容易回答；要比較兩種介入時，把另一種放在對照。`);
		if (!co && ["treatment", "diagnosis", "etiology"].includes(c.type)) {
			add("info", "c", `沒有${labels.c}：常規照護、安慰劑、另一種做法，或沒有介入？沒有對照也可以，但找到的多半是單組研究。`);
		}
		if (i && co && i.normalize("NFKC").toLowerCase() === co.normalize("NFKC").toLowerCase()) add("warn", "c", `${labels.i}和${labels.c}寫的一樣。`);
		if (!o && c.type !== "meaning") add("warn", "o", `還沒寫${labels.o}：量什麼、什麼時候量、用什麼工具？`);
		else if (o && terms(o).length > MAX_OUTCOMES) add("info", "o", `${labels.o}有 ${terms(o).length} 個：報告通常聚焦 1–${MAX_OUTCOMES} 個主要結果，其他可以放在備註。`);
		if (!c.question) add("warn", "question", "還沒有完整的問題句：按「用欄位組一句」拿一個起點，再改成你的話。");
		if ((p || i || o) && ![p, i, o].some(hasEnglish)) {
			add("info", "search", "P、I、O 都沒有英文詞：PubMed、CINAHL 這類英文資料庫會找不到。在欄位裡補上英文關鍵字（例如「跌倒 falls」），或用快速搜尋查 MeSH。");
		}
		if (!c.setting && c.type !== "meaning") add("info", "setting", "情境留空：寫下你的單位和病人（例如「區域醫院內科病房，多為 70 歲以上」），之後判斷研究能不能應用時會用到。");
		// 意義／經驗: qualitative terms (PICOS/SPIDER) narrow the search; PICO alone is more sensitive (Methley et al., 2014).
		// Only the fields that reach the string count; the notes never do.
		if (c.type === "meaning" && (p || i) && !QUALITATIVE_RE.test([p, i, co, o].join(" "))) {
			add("info", "search", "質性問題：檢索式可以加上質性研究的詞，例如 qualitative、interview*、phenomenolog*、grounded theory、focus group*，並記得查 CINAHL，護理的質性研究收得比較多（Booth, 2016；Methley et al., 2014）。");
		}
		// Diagnostic accuracy: the index test and the target condition go into the string, accuracy words usually do
		// not (Cochrane DTA Handbook); only said when a field that reaches the string has them
		let accuracy = c.type === "diagnosis" ? ["o", "c", "i", "p"].find(k => ACCURACY_RE.test(oneLine(c[k]))) : null;
		if (accuracy) {
			add("info", accuracy, `診斷準確度的問題：sensitivity、specificity 這類準確度的詞通常不放進檢索式，很多研究的標題和摘要不會寫，放進去容易漏掉研究；用${labels.i}和${labels.o}去找就好。`);
		}
		return out;
	}

	// ---------- the 6S search order (pure) ----------

	/**
	 * The pref pico.guidelineLinks → { links: [{ name, url }], skipped }: one 「名稱|URL」 per line (｜ also works), only
	 * http(s) URLs; empty lines and lines starting with # are ignored, malformed ones counted in skipped. A URL with
	 * {q} gets the search words; without, the page opens and the words are copied.
	 */
	function parseGuidelineLinks(value) {
		let links = [];
		let skipped = 0;
		let seen = new Set();
		for (let raw of String(value === null || value === undefined ? "" : value).split(/\r?\n/)) {
			let line = raw.trim();
			if (!line || line.startsWith("#")) continue;
			let m = /^([^|｜]+)[|｜](.+)$/.exec(line);
			let name = m ? oneLine(m[1]) : "";
			let url = m ? m[2].trim() : "";
			if (!name || !/^https?:\/\/[^\s|｜]+$/i.test(url) || seen.has(url) || links.length >= MAX_GUIDELINE_LINKS) {
				skipped++;
				continue;
			}
			seen.add(url);
			links.push({ name: name.slice(0, 60), url });
		}
		return { links, skipped };
	}

	// Quoted like search-links.js picoQuery: English phrases with a space or hyphen; the fields as written only with a space
	function enTerm(t) {
		return /[\s-]/.test(t) ? `"${t}"` : t;
	}

	function asWritten(t) {
		return /\s/.test(t) && !/[一-鿿]/.test(t) ? `"${t}"` : t;
	}

	function orBlock(list) {
		return list.length > 1 ? `(${list.join(" OR ")})` : list[0];
	}

	/**
	 * The guideline and summary layers' words: P AND I only, from picoQuery's blocks ({ en, all }); the full strings
	 * when the card has no P or I.
	 */
	function broadQuery(q) {
		if (!q) return null;
		let blocks = (q.blocks || []).filter(b => b.key === "P" || b.key === "I");
		if (!blocks.length) return { en: q.en || "", all: q.all || "" };
		let en = blocks.filter(b => b.en && b.en.length).map(b => orBlock(b.en.map(enTerm))).join(" AND ");
		let all = blocks.map(b => orBlock(b.terms.map(asWritten))).join(" AND ");
		return { en, all };
	}

	/** Which of the two strings a source gets: Chinese sources the words as written (only when they differ), the rest English. */
	function queryFor(source, strings) {
		if (source.lang === "zh") return strings.all && strings.all !== strings.en ? strings.all : "";
		return strings.en || (source.lang === "any" ? strings.all : "");
	}

	/**
	 * The card's database targets in the 6S order: [{ id, label, hint, broad, query, queryAll, note, targets }], top
	 * layer first. query: the English words (else the words as written); queryAll: the words as written when they
	 * differ and some target here uses them; note: why the layer's English sources are missing (no English words).
	 * Layers without a target or a note are left out. q: cardQuery / searchQuery; sources: the enabled search-links.js sources;
	 * opts.build(source, query) → target (search-links.js buildTarget with the proxy settings); opts.guidelineLinks:
	 * parseGuidelineLinks(…).links, added to the 指引 layer.
	 */
	function searchLayers(q, sources, opts = {}) {
		if (!q || (!q.en && !q.all)) return [];
		let byID = new Map((sources || []).map(s => [s.id, s]));
		let build = opts.build || ((source, query) => searchLinks.buildTarget(source, query, {}));
		let fill = (url, query) => (searchLinks && searchLinks.fillTemplate ? searchLinks.fillTemplate(url, query) : url.split("{q}").join(encodeURIComponent(query)));
		let full = { en: q.en || "", all: q.all || "" };
		let broad = broadQuery(q) || full;
		let out = [];
		let seen = new Set();
		for (let layer of LAYERS) {
			let strings = layer.query === "broad" ? broad : full;
			let targets = [];
			let usesAll = false;
			let noEnglish = false;
			for (let id of layer.sources) {
				let source = byID.get(id);
				let query = source ? queryFor(source, strings) : "";
				if (source && !query && source.lang !== "zh" && !seen.has(id)) noEnglish = true;
				if (!source || !query || seen.has(id)) continue;
				try {
					targets.push(build(source, query));
					seen.add(id);
					if (source.lang === "zh") usesAll = true;
				}
				catch (e) {}
			}
			if (layer.custom) {
				(opts.guidelineLinks || []).forEach((link, k) => {
					let query = strings.all && strings.all !== strings.en ? strings.all : (strings.en || strings.all);
					let copy = !link.url.includes("{q}");
					targets.push({ id: `pico-guideline-${k + 1}`, name: link.name, desc: "自訂指引網址", url: copy ? link.url : fill(link.url, query),
						copy, query, needsAccess: false, proxied: false, custom: true });
					usesAll = true;
				});
			}
			let note = noEnglish ? `${layer.query === "broad" ? "P、I " : ""}沒有英文詞，這層的英文資料庫未列出。` : "";
			if (!targets.length && !note) continue;
			let words = strings.en || strings.all;
			let queryAll = usesAll && strings.en && strings.all && strings.all !== strings.en ? strings.all : "";
			out.push({ id: layer.id, label: layer.label, hint: layer.hint, broad: layer.query === "broad", query: words, queryAll, note, targets });
		}
		return out;
	}

	// ---------- matching a paper against the card (pure) ----------

	function norm(s) {
		return String(s === null || s === undefined ? "" : s).normalize("NFKC").toLowerCase();
	}

	function englishWords(s) {
		return [...String(s).matchAll(/[a-z][a-z'-]{3,}/gi)].map(m => m[0].toLowerCase()).filter(w => !STOP_WORDS.has(w));
	}

	function chineseBigrams(s) {
		let out = [];
		let runs = String(s).match(/[一-鿿]{2,}/g) || [];
		for (let run of runs) {
			for (let k = 0; k + 2 <= run.length; k++) out.push(run.slice(k, k + 2));
		}
		return [...new Set(out)];
	}

	/**
	 * Does the paper's field share words with the card's? "yes" (a term, an English word of 4+ letters or two
	 * Chinese bigrams in common), "no", or "none" when the paper has no value. A word match, nothing more.
	 */
	function matchField(cardValue, studyValue) {
		let b = norm(studyValue);
		if (!b || NOT_REPORTED_RE.test(b.trim())) return "none";
		let a = norm(cardValue);
		if (!a) return "none";
		for (let term of terms(a)) {
			let t = norm(term);
			if (b.includes(t) || (t.length >= 4 && a.length >= 4 && t.includes(b))) return "yes";
			if (englishWords(t).some(w => b.includes(w))) return "yes";
			let grams = chineseBigrams(t).filter(g => b.includes(g));
			if (grams.length >= 2 || (grams.length === 1 && chineseBigrams(t).length === 1)) return "yes";
		}
		return "no";
	}

	const MATCH_MARK = { yes: "✓", no: "？", none: "—" };

	/**
	 * The card against one study's P, I, C, O: { p, i, c, o: "yes" | "no" | "none", text: "P✓ I？ C— O✓",
	 * matched, checked }. Null without a card or without study data.
	 */
	function matchCard(card, study) {
		if (!card || !cardHasContent(card) || !study) return null;
		let c = normalizeCard(card);
		let r = {
			p: matchField(c.p, study.population),
			i: matchField(c.i, study.intervention),
			c: matchField(c.c, study.comparison),
			o: matchField(c.o, study.outcomes),
		};
		let parts = [];
		for (let [k, v] of Object.entries(r)) {
			if (!oneLine(c[k])) continue;
			parts.push(`${k.toUpperCase()}${MATCH_MARK[v]}`);
		}
		r.text = parts.join(" ");
		r.checked = parts.length;
		r.matched = ["p", "i", "c", "o"].filter(k => oneLine(c[k]) && r[k] === "yes").length;
		return r;
	}

	const MATCH_LEGEND = "「對照本題」只是字詞比對：✓ 這篇的該要素和問題卡有共同字詞，？ 沒有共同字詞（換個說法也可能是同一件事），— 這篇沒有該要素的資料。符不符合本題，由你讀原文判斷。";

	// ---------- search terms from the papers' own keywords (pure) ----------

	// The plugin's and the user's workflow tags, not subject terms
	const WORKFLOW_TAG_RE = /^(?:狀態|篩選|排除原因|來源|自動分類)\/|^zotero-bridge|^_/;
	const MAX_KEYWORDS = 15;

	function termKey(s) {
		return String(s || "").normalize("NFKC").toLowerCase().replace(/[\s\-‐-―_]+/g, " ").trim();
	}

	/** A tag as a subject term: "*Accidental Falls/prevention & control" → "Accidental Falls"; "" for workflow tags. */
	function tagTerm(tag) {
		let t = String(tag || "").normalize("NFKC").trim();
		if (!t || WORKFLOW_TAG_RE.test(t)) return "";
		t = t.replace(/^\*/, "").split("/")[0].trim();
		if (t.length < 2 || t.length > 80 || /^\d+$/.test(t)) return "";
		let stop = (searchLinks && searchLinks.MESH_STOP) || new Set();
		return stop.has(t.toLowerCase()) ? "" : t;
	}

	/**
	 * Pearl growing: the subject terms the papers carry in Zotero (PubMed's MeSH, a database's author keywords),
	 * by how many papers have them, each marked when the card or its search string already has it.
	 * tagLists: one array of tags per paper. Returns [{ term, papers, inSearch }] (at most MAX_KEYWORDS; terms
	 * on one paper only when there are fewer than four papers).
	 */
	function keywordSuggestions(tagLists, card, opts = {}) {
		let lists = (tagLists || []).filter(Array.isArray);
		let counts = new Map();
		for (let tags of lists) {
			let seen = new Set();
			for (let tag of tags) {
				let term = tagTerm(tag);
				let k = termKey(term);
				if (!k || seen.has(k)) continue;
				seen.add(k);
				let e = counts.get(k) || { term, papers: 0 };
				e.papers++;
				counts.set(k, e);
			}
		}
		let c = card ? normalizeCard(card) : null;
		let q = opts.query || null;
		let hay = termKey([c ? [c.p, c.i, c.c, c.o, c.question].join(" ") : "", q ? `${q.en || ""} ${q.all || ""}` : ""].join(" "));
		let min = lists.length >= 4 ? 2 : 1;
		return [...counts.entries()].filter(([, e]) => e.papers >= min)
			.map(([k, e]) => ({ term: e.term, papers: e.papers, inSearch: !!hay && hay.includes(k) }))
			.sort((a, b) => b.papers - a.papers || a.term.localeCompare(b.term, "en"))
			.slice(0, opts.max || MAX_KEYWORDS);
	}

	/** 「🔎 檢索詞建議」 for the PICO 表 note ("" without terms). total: how many papers the terms came from. */
	function keywordSection(list, total, withCard) {
		if (!list || !list.length) return "";
		let head = withCard ? ["詞", "篇數", "已在問題卡"] : ["詞", "篇數"];
		let lines = [`| ${head.join(" | ")} |`, `|${head.map((h, i) => (i ? ":---:" : "---")).join("|")}|`];
		for (let k of list) {
			let row = [cell(k.term), `${core.bar(k.papers, total, 6)} ${k.papers}`];
			if (withCard) row.push(k.inSearch ? "✓" : "");
			lines.push(`| ${row.join(" | ")} |`);
		}
		let missing = withCard ? list.filter(k => !k.inSearch).length : 0;
		return [
			"## 🔎 檢索詞建議（從這些文獻反推）",
			`這些詞取自上面 ${total} 篇文獻在 Zotero 的標籤（從 PubMed 匯入的 MeSH、其他資料庫的作者關鍵字），依出現篇數排序。`
				+ (withCard ? `沒有打勾的 ${missing} 個，問題卡和檢索式裡還沒有；可以考慮加成同義詞，再到 MeSH Database 確認。` : "建立 PICO 問題卡後，會標出哪些已經在你的檢索式裡。"),
			lines.join("\n"),
		].join("\n\n");
	}

	// ---------- card as Markdown (pure) ----------

	function cell(v) {
		return oneLine(v).replace(/\|/g, "\\|");
	}

	/**
	 * The card as Markdown: the question, a two-column table of the elements, the setting, the search string
	 * (opts.query from cardQuery), with opts.vocab the 檢索詞表's keyword table (ticked words only; nothing when none
	 * is ticked), and the notes. opts.heading: a heading above (e.g. "## 本題 PICO").
	 */
	function cardMarkdown(card, opts = {}) {
		let c = normalizeCard(card);
		let labels = fieldLabels(c);
		let rows = [["問題類型", typeOf(c).label], ["P", labels.p], ["I", labels.i], ["C", labels.c], ["O", labels.o]]
			.map(([k, label]) => (k.length === 1 ? [label, c[k.toLowerCase()]] : [k, label]));
		if (c.t) rows.push(["時間（T）", c.t]);
		if (c.setting) rows.push(["我的情境", c.setting]);
		let out = [];
		if (opts.heading) out.push(opts.heading);
		out.push(`**研究問題**：${c.question ? cell(c.question) : "（還沒寫問題句）"}`);
		out.push(["| 要素 | 內容 |", "|---|---|", ...rows.map(([k, v]) => `| ${cell(k)} | ${cell(v) || "（空白）"} |`)].join("\n"));
		let q = opts.query;
		if (q && (q.en || q.all)) {
			let lines = [];
			if (q.en) lines.push(`檢索式（英文詞）：\`${q.en}\`` + (q.skipped && q.skipped.length ? `（${q.skipped.join("、")}沒有英文詞，未列入）` : ""));
			if (q.all && q.all !== q.en) lines.push(`檢索式（原文詞彙）：\`${q.all}\``);
			out.push(lines.join("  \n"));
		}
		if (opts.vocab) {
			let table = vocabTable(c);
			if (table) out.push(table);
		}
		if (c.notes) out.push(`備註：${c.notes.replace(/\n/g, "  \n")}`);
		if (c.updatedAt) out.push(`*問題卡更新於 ${c.updatedAt.slice(0, 10)}*`);
		return out.join("\n\n");
	}

	/** The card's methods-chapter keyword table (vocab.js keywordTable): "" without vocab.js or a ticked word. */
	function vocabTable(card) {
		let c = card && card.vocab ? card : null;
		return c && V() ? V().keywordTable(c, { labels: fieldLabels(c) }) : "";
	}

	// ---------- the table (pure) ----------

	function textOf(v) {
		return v === null || v === undefined ? "" : String(v);
	}

	/**
	 * One row. entry: { record: { creators, title, year, publication, doi, uri }, study (the AI note's structured
	 * data, or null), md (the AI note's Markdown, for 主要結果), appraisal: { verified, status } | null, link
	 * (the Obsidian note, for wikilinks), card }.
	 */
	function tableRow(entry) {
		let r = entry.record || {};
		let s = entry.study || {};
		let findings = entry.md ? core.keyFindings(entry.md, 3) : [];
		let appraisal = entry.appraisal || null;
		let status = "";
		if (appraisal && appraisal.verified) status = "已核對";
		else if (appraisal && appraisal.status === "human") status = "評讀中";
		else if (textOf(s.appraisal_overall)) status = "AI 初評";
		return {
			citation: synthesis.shortCitation({ creators: r.creators || [], title: r.title, year: r.year }),
			authors: core.authorNames({ creators: r.creators || [] }).join("; "),
			year: textOf(r.year),
			title: textOf(r.title),
			publication: textOf(r.publication),
			doi: textOf(r.doi),
			uri: textOf(r.uri),
			link: entry.link || "",
			hasData: !!entry.study,
			design: textOf(s.study_design),
			sampleSize: Number.isFinite(s.sample_size) ? String(s.sample_size) : "",
			setting: textOf(s.setting),
			country: textOf(s.country),
			population: textOf(s.population),
			intervention: textOf(s.intervention),
			comparison: textOf(s.comparison),
			outcomes: textOf(s.outcomes),
			measures: Array.isArray(s.measures) ? s.measures.join("; ") : "",
			findings: findings.join("；"),
			evidenceLevel: textOf(s.evidence_level),
			jbiLevel: textOf(s.jbi_level),
			appraisalTool: textOf(s.appraisal_tool),
			appraisalOverall: textOf(s.appraisal_overall),
			appraisalStatus: status,
			match: entry.card ? matchCard(entry.card, entry.study) : null,
			// 撤稿提醒 (retraction.js): Zotero marks the item retracted
			retracted: !!r.retracted,
			// The item's Zotero tags, for 檢索詞建議 (not a column)
			tags: Array.isArray(r.tags) ? r.tags : [],
		};
	}

	function sortRows(rows) {
		return rows.slice().sort((a, b) => a.citation.localeCompare(b.citation, "en") || a.title.localeCompare(b.title));
	}

	/** The first column: the citation, after ⛔ when Zotero marks the item retracted. */
	function citeCell(r) {
		return (r.retracted ? "⛔ " : "") + r.citation;
	}

	/** retraction.js LEGEND (the fallback string when that module is not loaded). */
	function retractionLegend() {
		let R = scope.ZB && scope.ZB.retraction;
		return (R && R.LEGEND) || RETRACTION_LEGEND;
	}

	// A wikilink to the note when there is one, else the citation (both with ⛔ when retracted)
	function linkedCite(r, links) {
		return links && r.link ? `[[${r.link}\\|${cell(citeCell(r))}]]` : cell(citeCell(r));
	}

	function levelCell(r) {
		return [r.evidenceLevel ? `CEBM ${r.evidenceLevel}` : "", r.jbiLevel ? `JBI ${r.jbiLevel}` : ""].filter(Boolean).join("；");
	}

	function appraisalCell(r) {
		let main = [r.appraisalOverall, r.appraisalTool ? `（${r.appraisalTool}）` : ""].filter(Boolean).join("");
		if (!main && !r.appraisalStatus) return "";
		return [main, r.appraisalStatus ? `［${r.appraisalStatus}］` : ""].filter(Boolean).join(" ");
	}

	function designCell(r) {
		if (!r.hasData) return "（沒有 AI 筆記的結構化資料）";
		return [r.design, r.sampleSize ? `N = ${r.sampleSize}` : ""].filter(Boolean).join("，");
	}

	function headers(withMatch) {
		let h = ["文獻", "研究設計", "P 族群", "I 介入", "C 對照", "O 結果", "主要結果", "證據等級", "評讀"];
		if (withMatch) h.push("對照本題");
		return h;
	}

	function cells(r, withMatch) {
		let out = [designCell(r), r.population, r.intervention, r.comparison, r.outcomes, r.findings, levelCell(r), appraisalCell(r)];
		if (withMatch) out.push(r.match ? r.match.text : (r.hasData ? "" : "—"));
		return out;
	}

	/** The Markdown table; opts.links: the first column links to the Obsidian note; opts.match: the 對照本題 column. */
	function tableMarkdown(rows, opts = {}) {
		if (!rows.length) return "（沒有可以列的文獻）";
		let head = headers(!!opts.match);
		let lines = [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`];
		for (let r of rows) {
			lines.push(`| ${[linkedCite(r, opts.links), ...cells(r, !!opts.match).map(cell)].join(" | ")} |`);
		}
		return lines.join("\n");
	}

	const CSV_COLUMNS = [
		["文獻", "citation"], ["作者", "authors"], ["年份", "year"], ["標題", "title"], ["期刊", "publication"], ["DOI", "doi"],
		["研究設計", "design"], ["樣本數", "sampleSize"], ["場域", "setting"], ["國家", "country"],
		["P 族群", "population"], ["I 介入", "intervention"], ["C 對照", "comparison"], ["O 結果", "outcomes"], ["測量工具", "measures"], ["主要結果", "findings"],
		["CEBM 證據等級", "evidenceLevel"], ["JBI 證據等級", "jbiLevel"], ["評讀工具", "appraisalTool"], ["評讀結果", "appraisalOverall"], ["評讀狀態", "appraisalStatus"],
		["對照本題", r => (r.match ? r.match.text : "")], ["撤稿", r => (r.retracted ? "已撤稿" : "")], ["Zotero", "uri"],
	];

	/** CSV with a UTF-8 BOM and CRLF, like the PRISMA evidence table (Excel opens the Chinese text correctly). */
	function tableCSV(rows) {
		let value = (r, k) => (typeof k === "function" ? k(r) : r[k]);
		let lines = [CSV_COLUMNS.map(([h]) => h), ...rows.map(r => CSV_COLUMNS.map(([, k]) => value(r, k)))];
		return "﻿" + lines.map(l => l.map(screening.csvCell).join(",")).join("\r\n") + "\r\n";
	}

	function escapeHTML(s) {
		return String(s === null || s === undefined ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
	}

	/** The table (and the card above it) as an HTML fragment: what 「複製成表格」 puts on the clipboard for Word. */
	function tableFragment(rows, card, opts = {}) {
		let withMatch = !!(card && cardHasContent(card));
		let out = [];
		if (withMatch) {
			let c = normalizeCard(card);
			let labels = fieldLabels(c);
			out.push(`<p><b>研究問題</b>：${escapeHTML(c.question || "（還沒寫問題句）")}</p>`);
			let rowsHTML = [["問題類型", typeOf(c).label], [labels.p, c.p], [labels.i, c.i], [labels.c, c.c], [labels.o, c.o]];
			if (c.t) rowsHTML.push(["時間（T）", c.t]);
			if (c.setting) rowsHTML.push(["我的情境", c.setting]);
			out.push("<table border=\"1\" cellpadding=\"4\" cellspacing=\"0\"><tr><th>要素</th><th>內容</th></tr>"
				+ rowsHTML.map(([k, v]) => `<tr><td>${escapeHTML(k)}</td><td>${escapeHTML(v || "（空白）")}</td></tr>`).join("") + "</table>");
		}
		let head = headers(withMatch);
		out.push("<table border=\"1\" cellpadding=\"4\" cellspacing=\"0\"><tr>" + head.map(h => `<th>${escapeHTML(h)}</th>`).join("") + "</tr>"
			+ rows.map(r => "<tr>" + [citeCell(r), ...cells(r, withMatch)].map(v => `<td>${escapeHTML(oneLine(v))}</td>`).join("") + "</tr>").join("") + "</table>");
		if (opts.note !== false) out.push(`<p>${escapeHTML(SOURCE_NOTE)}${withMatch ? " " + escapeHTML(MATCH_LEGEND) : ""}</p>`);
		return out.join("\n");
	}

	/** Plain text for the clipboard beside the HTML: tab-separated rows. */
	function tableTSV(rows, card) {
		let withMatch = !!(card && cardHasContent(card));
		let lines = [headers(withMatch).join("\t")];
		for (let r of rows) lines.push([citeCell(r), ...cells(r, withMatch)].map(v => oneLine(v).replace(/\t/g, " ")).join("\t"));
		return lines.join("\n");
	}

	const SOURCE_NOTE = "欄位取自各篇 AI 筆記的結構化資料與「主要結果」，是 AI 初填；評讀欄標「已核對」的是你在文獻評讀表核對過的。每一格請回原文核對後再寫進報告。";

	/** The whole HTML file Word opens (meta.title, meta.scopeName, meta.date). */
	function tableHTML(rows, card, meta) {
		return [
			"<!DOCTYPE html>",
			`<html lang="${core.languages.language}">`,
			"<head>",
			"<meta charset=\"utf-8\">",
			`<title>${escapeHTML(meta.title)}</title>`,
			"<style>body{font-family:\"Times New Roman\",\"PMingLiU\",serif;font-size:11pt}table{border-collapse:collapse;margin:8pt 0}th,td{border:1px solid #666;padding:3pt 5pt;vertical-align:top;font-size:10pt;text-align:left}th{background:#eee}</style>",
			"</head>",
			"<body>",
			`<h1>${escapeHTML(meta.title)}</h1>`,
			`<p>ZotMax 依「${escapeHTML(meta.scopeName)}」的 ${rows.length} 篇文獻於 ${escapeHTML(meta.date)} 產生。在 Word 開啟這個檔案後可以另存成 .docx；表格可以直接複製到報告裡。</p>`,
			tableFragment(rows, card),
			"</body>",
			"</html>",
			"",
		].join("\n");
	}

	/**
	 * The managed part of the note (and the Notion page). meta: { scopeName, generatedAt, uri, csvPath, htmlPath,
	 * links, query, screened: { included, total } | null }
	 */
	function noteSection(rows, card, meta) {
		if (meta.layout === "board") return boardSection(rows, card, meta);
		let withCard = !!(card && cardHasContent(card));
		let info = [
			`> [!info] 由 ZotMax 依「${meta.scopeName}」的 ${rows.length} 篇文獻於 ${String(meta.generatedAt || "").slice(0, 10)} 產生；重新產生只會覆寫這個區塊。`,
			meta.screened ? `> 篩選已開始，所以只列全文納入的 ${meta.screened.included} 篇（分類共 ${meta.screened.total} 篇）。` : "",
			meta.uri ? `> Zotero：[開啟](${meta.uri})` + (meta.csvPath ? ` · CSV：\`${meta.csvPath}\`` : "") + (meta.htmlPath ? ` · Word 版：\`${meta.htmlPath}\`` : "") : "",
			`> ${SOURCE_NOTE}`,
		].filter(Boolean).join("\n");
		let out = [info];
		if (withCard) out.push(cardMarkdown(card, { heading: "## 本題 PICO", query: meta.query, vocab: true }));
		out.push(`## PICO 表（${rows.length} 篇）`, tableMarkdown(rows, { links: meta.links, match: withCard }));
		if (rows.some(r => r.retracted)) out.push(retractionLegend());
		if (withCard) out.push(MATCH_LEGEND);
		let kw = keywordSection(meta.keywords, rows.length, withCard);
		if (kw) out.push(kw);
		let none = rows.filter(r => !r.hasData);
		if (none.length) {
			out.push("## 沒有結構化資料的文獻", none.map(r => `- ${linkedCite(r, meta.links)}`).join("\n")
				+ "\n\n這幾篇還沒有 AI 筆記（或筆記裡沒有結構化資料）：先同步產生 AI 筆記，或自己在表裡補上。");
		}
		return out.join("\n\n");
	}

	/**
	 * The 看板 layout's PICO 表 (Obsidian only; Notion keeps the sections): the update note (folded), 本題 PICO (the
	 * question across the board, the card's elements, how many papers share their words, the search string), 文獻 at a
	 * glance (papers with data, the strongest level, designs, the search terms the papers carry), the table open (it is
	 * the page's point), then the legend and the rest folded.
	 */
	function boardSection(rows, card, meta) {
		let withCard = !!(card && cardHasContent(card));
		let withData = rows.filter(r => r.hasData);
		let parts = [core.metaFold(`🧭 PICO 表 · ${meta.scopeName} · ${rows.length} 篇 · ${String(meta.generatedAt || "").slice(0, 10)} 產生`, [
			`由 ZotMax 依「${meta.scopeName}」的 ${rows.length} 篇文獻產生；重新產生只會覆寫這個區塊。`,
			meta.screened ? `篩選已開始，所以只列全文納入的 ${meta.screened.included} 篇（分類共 ${meta.screened.total} 篇）。` : "",
			meta.uri ? `Zotero：[開啟](${meta.uri})` + (meta.csvPath ? ` · CSV：\`${meta.csvPath}\`` : "") + (meta.htmlPath ? ` · Word 版：\`${meta.htmlPath}\`` : "") : "",
			SOURCE_NOTE,
			rows.some(r => r.retracted) ? retractionLegend() : "",
		])];
		if (withCard) {
			let c = normalizeCard(card);
			let labels = fieldLabels(c);
			let keys = ["p", "i", "c", "o"].filter(k => oneLine(c[k]));
			let cards = [core.plainCard("zm-pico", typeOf(c).label, keys.map(k => `- **${k.toUpperCase()}** ${oneLine(c[k])}`).join("\n"))];
			if (withData.length) {
				cards.push(core.chartCard(`和問題卡有共同字詞（${withData.length} 篇有資料）`, keys.map(k => {
					let yes = withData.filter(r => r.match && r.match[k] === "yes").length;
					return `${k.toUpperCase()} ${labels[k].replace(/（[A-Z]）$/, "")} ${core.bar(yes, withData.length)} ${yes}`;
				})));
			}
			let q = meta.query;
			if (q && (q.en || q.all)) {
				let lines = [q.en ? `- 英文詞：\`${q.en}\`` : "", q.all && q.all !== q.en ? `- 原文詞彙：\`${q.all}\`` : ""].filter(Boolean);
				cards.push(core.plainCard("zm-reading|wide", "檢索式", lines.join("\n")));
			}
			parts.push(core.boardBlock("本題 PICO", cards, c.question ? `研究問題：${cell(c.question)}` : "還沒寫問題句"));
			let table = vocabTable(c);
			if (table) parts.push(core.foldBlock(V().TABLE_TITLE, table.replace(/^## [^\n]+\n\n/, "")));
		}
		let levels = withData.map(r => Number.parseInt(r.evidenceLevel, 10)).filter(n => n >= 1 && n <= 5);
		let best = levels.length ? Math.min(...levels) : 0;
		let designs = [...withData.reduce((m, r) => (r.design ? m.set(r.design, (m.get(r.design) || 0) + 1) : m), new Map())].sort((a, b) => b[1] - a[1]);
		let cards = [
			core.kpiCard("文獻", `${rows.length} 篇`, `有 AI 研讀資料 ${withData.length} 篇`),
			core.kpiCard("最強證據", best ? `CEBM ${best}` : "—", best ? `${levels.filter(n => n === best).length} 篇` : "還沒有證據等級資料"),
		];
		if (designs.length) cards.push(core.chartCard("研究設計", core.barRows(designs, 5)));
		let kw = (meta.keywords || []).slice(0, 8);
		if (kw.length) {
			cards.push(core.chartCard("檢索詞建議（從這些文獻反推）", kw.map(k => `${k.term} ${core.bar(k.papers, rows.length, 6)} ${k.papers}${withCard && k.inSearch ? " ✓" : ""}`)));
		}
		parts.push(core.boardBlock("文獻", cards));
		parts.push(`## PICO 表（${rows.length} 篇）`, tableMarkdown(rows, { links: meta.links, match: withCard }));
		if (withCard) parts.push(core.metaFold("怎麼讀「對照本題」", [MATCH_LEGEND]));
		let kwFull = keywordSection(meta.keywords, rows.length, withCard);
		if (kwFull) parts.push(core.foldBlock("檢索詞建議（完整）", kwFull.replace(/^## [^\n]+\n\n/, "")));
		let none = rows.filter(r => !r.hasData);
		if (none.length) {
			parts.push(core.foldBlock(`沒有結構化資料的文獻（${none.length}）`, none.map(r => `- ${linkedCite(r, meta.links)}`).join("\n")
				+ "\n\n這幾篇還沒有 AI 筆記（或筆記裡沒有結構化資料）：先同步產生 AI 筆記，或自己在表裡補上。"));
		}
		return parts.join("\n\n");
	}

	function noteFrontmatter(rows, card, meta) {
		let c = card && cardHasContent(card) ? normalizeCard(card) : null;
		return {
			title: meta.title,
			type: "pico-table",
			zotero_collection: meta.collectionKey || "",
			collection_path: meta.path || meta.scopeName,
			zotero: meta.uri || "",
			pico_question: c ? c.question : "",
			pico_p: c ? c.p : "",
			pico_i: c ? c.i : "",
			pico_c: c ? c.c : "",
			pico_o: c ? c.o : "",
			studies: rows.length,
			studies_without_data: rows.filter(r => !r.hasData).length,
			pico_csv: meta.csvPath || "",
			pico_word: meta.htmlPath || "",
			notion: meta.notionUrl || "",
			last_generated: meta.generatedAt || "",
		};
	}

	/** The whole note: a new one, or the existing one with its managed block and frontmatter replaced (screening.js). */
	function buildNote(existing, fm, title, section, opts) {
		return screening.buildReviewNote(existing, fm, title, section, ["PICO"], opts);
	}

	/** File names for a scope: `<name> PICO 表.md`, `.csv`, `.html`. */
	function fileNames(scopeName) {
		let base = `${core.sanitizeFilename(oneLine(scopeName) || SELECTED_NAME).slice(0, 80).trim()} PICO 表`;
		return { base, note: `${base}.md`, csv: `${base}.csv`, html: `${base}.html` };
	}

	/** The dialog text after an export. r: { dir, files, items, noData, notionUrl, notionError, card } */
	function doneText(r) {
		let lines = [`已把 ${r.items} 篇文獻整理成 PICO 表，寫到：`, r.dir, "", `檔案：${r.files.join("、")}`];
		if (r.notionUrl) lines.push(`Notion 頁面也更新了：${r.notionUrl}`);
		if (r.notionError) lines.push(`⚠ Notion 沒有寫入：${r.notionError}`);
		if (r.noData) lines.push(`⚠ ${r.noData} 篇沒有 AI 筆記的結構化資料，欄位是空的；先同步產生 AI 筆記，或自己補上。`);
		if (!r.card) lines.push("這個研究專案還沒有 PICO 問題卡，所以沒有「對照本題」欄；建立後重新匯出就會有。");
		lines.push("", "表裡的值是 AI 初填，請回原文核對。「複製成表格」會把表放到剪貼簿，直接貼進 Word。");
		return lines.join("\n");
	}

	function listTitles(list, max = 3) {
		let shown = list.slice(0, max).map(t => `「${oneLine(t) || "（沒有篇名）"}」`).join("、");
		return list.length > max ? `${shown} 等 ${list.length} 篇` : shown;
	}

	// ---------- the card window (DOM) ----------

	function el(doc, tag, attrs, content) {
		let e = doc.createElementNS(HTML_NS, tag);
		for (let [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
		if (content !== undefined) e.textContent = content;
		return e;
	}

	/**
	 * Draw the card window into `root`. info: { scopeName, card, isNew, search: boolean (search links on),
	 * tagLists: the collection's papers' Zotero tags, one array per paper (for the keyword suggestions), vocab:
	 * boolean (the 檢索詞表, option pico.vocab), queries: [{ label, query }] (the saved queries its 已在檢索式 marks
	 * compare with; the card's own string when empty), concepts: boolean (概念卡片 on: 加進概念卡別名), aliasGroups:
	 * concepts.parseAliases(…).groups }
	 * handlers: { onSave(card), onDelete(), onCancel(), search(card) → { en, all, skipped, layers: searchLayers(…),
	 * targets: [{ name, url, copy, query }] (without layers: one flat row) } | null, open(target), copy(text),
	 * canLog(target) → whether 「📝 記一筆」 follows the opened target, logTarget(target) (檢索日誌); for the 檢索詞表:
	 * meshLookup(terms) → Promise<blocks>, entryTerms(uid) → Promise<[t]>, copyHTML(html, plain), addAliases(anchor,
	 * names) → Promise<result>, vocabTarget(id, query) → a search-links.js target or null; ask(canSave) → "save" | "discard" |
	 * "keep" (with unsaved changes, before 取消, Esc and the window's X; canSave false: everything was cleared) }
	 */
	function renderCard(doc, root, info, handlers) {
		root.replaceChildren();
		let decided = false;
		let asking = false;
		let card = normalizeCard(info.card);
		let fields = {};

		let head = el(doc, "header", { class: "zb-cl-head" });
		head.append(
			el(doc, "h1", { class: "zb-cl-title" }, `${CARD_TITLE}：${info.scopeName}`),
			el(doc, "p", { class: "zb-cl-lead" }, "問題由你寫。每個欄位下面有一個引導問題，右邊的「聚焦檢查」只看你寫了什麼，不會呼叫 AI，也不連網。"),
		);
		// What 研究主題精靈 recorded (read-only; the wizard writes it again on its next run)
		if (card.topic) {
			let t = card.topic;
			head.append(el(doc, "p", { class: "zb-cl-why zb-pc-topic", "data-zb": "pico-topic" },
				`研究主題（研究主題精靈${t.at ? ` ${t.at}` : ""}）：${t.text}`
				+ (t.sources.length ? `｜關鍵字來源：${t.sources.join("、")}` : "")
				+ (t.count !== null ? `｜PubMed ${t.count} 篇` : "")));
		}

		let list = el(doc, "div", { class: "zb-cl-list" });

		// 問題類型
		let typeSec = el(doc, "section", { class: "zb-cl-item", "aria-labelledby": "zb-pc-type-h" });
		typeSec.append(el(doc, "h2", { class: "zb-cl-item-title", id: "zb-pc-type-h" }, "問題類型"));
		let typeRow = el(doc, "div", { class: "zb-pc-row" });
		let typeSelect = el(doc, "select", { id: "zb-pc-type" });
		for (let t of TYPES) typeSelect.append(el(doc, "option", { value: t.id }, t.label));
		typeSelect.value = card.type;
		typeRow.append(el(doc, "label", { for: "zb-pc-type", class: "zb-cl-why" }, "這是哪一種臨床問題？標籤和提示會跟著變："), typeSelect);
		typeSec.append(typeRow);
		// 不確定是哪一種？ yes/no questions that explain the types; the user still picks
		let helper = el(doc, "details", { class: "zb-pc-helper" });
		helper.append(el(doc, "summary", {}, "不確定是哪一種？看這幾個問題"));
		let helperList = el(doc, "ul", { class: "zb-pc-helper-list" });
		for (let h of typeHelper()) {
			let li = el(doc, "li", { "data-zb-type": h.type });
			li.append(el(doc, "span", { class: "zb-pc-helper-ask" }, h.ask), el(doc, "span", { class: "zb-cl-why" }, ` 是 → ${h.label}。${h.why}`));
			helperList.append(li);
		}
		helper.append(helperList, el(doc, "p", { class: "zb-cl-why" }, "符合不只一個時，挑你最想回答的那一個。類型由你在上面選，這裡不會幫你改。"));
		typeSec.append(helper);

		// 要素
		let elemSec = el(doc, "section", { class: "zb-cl-item", "aria-labelledby": "zb-pc-elements-h" });
		elemSec.append(el(doc, "h2", { class: "zb-cl-item-title", id: "zb-pc-elements-h" }, "要素"));
		let labelEls = {};
		let hintEls = {};
		let field = (id, labelText, hint, rows, value) => {
			let wrap = el(doc, "div", { class: "zb-pc-field" });
			let lab = el(doc, "label", { for: `zb-pc-${id}`, class: "zb-pc-label" }, labelText);
			let input = rows ? el(doc, "textarea", { id: `zb-pc-${id}`, rows: String(rows), "aria-describedby": `zb-pc-${id}-hint` })
				: el(doc, "input", { id: `zb-pc-${id}`, type: "text", "aria-describedby": `zb-pc-${id}-hint` });
			input.value = value || "";
			let h = el(doc, "p", { class: "zb-cl-why zb-pc-hint", id: `zb-pc-${id}-hint` }, hint);
			wrap.append(lab, input, h);
			elemSec.append(wrap);
			fields[id] = input;
			labelEls[id] = lab;
			hintEls[id] = h;
			input.addEventListener("input", update);
			// The 檢索詞表 follows an element's words once the field is left (not on every keystroke)
			if (["p", "i", "c", "o"].includes(id)) input.addEventListener("change", reseedVocab);
			return input;
		};
		for (let k of ["p", "i", "c", "o"]) field(k, fieldLabels(card)[k], fieldHints(card)[k], 2, card[k]);
		field("t", "時間（T，選填）", "介入多久、追蹤多久？例如「12 週」「住院期間」。", 0, card.t);
		field("setting", "我的情境（選填）", "你的單位和病人：之後判斷研究能不能應用到你這裡時會用到。", 0, card.setting);

		// 問題句
		let qSec = el(doc, "section", { class: "zb-cl-item", "aria-labelledby": "zb-pc-question-h" });
		qSec.append(el(doc, "h2", { class: "zb-cl-item-title", id: "zb-pc-question-h" }, "完整的問題句"));
		let qWrap = el(doc, "div", { class: "zb-pc-field" });
		let question = el(doc, "textarea", { id: "zb-pc-question", rows: "2", "aria-describedby": "zb-pc-question-hint" });
		question.value = card.question;
		let compose = el(doc, "button", { type: "button", class: "zb-pc-compose" }, "用欄位組一句");
		let suggestion = el(doc, "p", { class: "zb-cl-why zb-pc-suggestion", id: "zb-pc-question-hint", "aria-live": "polite" });
		qWrap.append(el(doc, "label", { for: "zb-pc-question", class: "zb-pc-label" }, "一句話把 P、I、C、O 串起來（報告的研究問題就是這句）"), question, compose, suggestion);
		qSec.append(qWrap);
		fields.question = question;
		question.addEventListener("input", update);
		compose.addEventListener("click", () => {
			let s = composeQuestion(read());
			if (!s) {
				suggestion.textContent = "先寫族群和介入，才組得出句子。";
				return;
			}
			question.value = s;
			update();
			try {
				question.focus();
			}
			catch (e) {}
		});

		// 備註
		let notesWrap = el(doc, "div", { class: "zb-pc-field" });
		let notes = el(doc, "textarea", { id: "zb-pc-notes", rows: "2" });
		notes.value = card.notes;
		notesWrap.append(el(doc, "label", { for: "zb-pc-notes", class: "zb-pc-label" }, "備註（選填）：次要結果、納入條件、老師的提醒…"), notes);
		qSec.append(notesWrap);
		fields.notes = notes;
		notes.addEventListener("input", update);

		// 聚焦檢查
		let checkSec = el(doc, "section", { class: "zb-cl-item", "aria-labelledby": "zb-pc-check-h" });
		checkSec.append(el(doc, "h2", { class: "zb-cl-item-title", id: "zb-pc-check-h" }, "聚焦檢查"));
		let checks = el(doc, "ul", { class: "zb-pc-checks", role: "status", "aria-live": "polite" });
		checkSec.append(checks);

		// 檢索詞表 (vocab.js; option pico.vocab): the elements' words, ticked into the strings and the keyword table
		let VM = info.vocab ? V() : null;
		let vocabUI = null;
		let vocabSec = null;
		let seedFor = c => VM.seedVocab(c, { aliasGroups: info.aliasGroups || [] });
		if (VM) {
			vocabSec = el(doc, "section", { class: "zb-cl-item" });
			// Only the databases search-links.js can open now (the feature on, the source not turned off)
			let target = id => (info.search && handlers.vocabTarget && handlers.vocabTarget(id, "x") ? q => handlers.vocabTarget(id, q) : null);
			vocabUI = VM.renderVocab(doc, vocabSec, {
				// syncSeed, as 儲存 does: 問題卡 words no longer in the field (edited while the option was off) leave
				card, vocab: VM.syncSeed(card.vocab || null, seedFor(card), VM.keysFor(card)), labels: fieldLabels(card), search: !!info.search, concepts: !!info.concepts,
				queries: vocabQueries(card), targets: { pubmed: target("pubmed"), airiti: target("airiti"), ndltd: target("ndltd") },
			}, {
				meshLookup: handlers.meshLookup, entryTerms: handlers.entryTerms, copy: handlers.copy, copyHTML: handlers.copyHTML, open: handlers.open,
				addAliases: handlers.addAliases, now: () => now(),
			});
		}

		// 搜尋
		let searchSec = el(doc, "section", { class: "zb-cl-item", "aria-labelledby": "zb-pc-search-h" });
		searchSec.append(el(doc, "h2", { class: "zb-cl-item-title", id: "zb-pc-search-h" }, "帶到資料庫搜尋：先上層"));
		// The card's mode: how to use the layers
		let modeSet = el(doc, "fieldset", { class: "zb-pc-mode" });
		modeSet.append(el(doc, "legend", { class: "zb-pc-label" }, "這張卡用來做什麼？"));
		let modeRadios = {};
		for (let m of MODES) {
			let wrap = el(doc, "span", { class: "zb-pc-mode-option" });
			let radio = el(doc, "input", { type: "radio", name: "zb-pc-mode", id: `zb-pc-mode-${m.id}`, value: m.id });
			radio.checked = card.mode === m.id;
			radio.addEventListener("change", update);
			wrap.append(radio, el(doc, "label", { for: `zb-pc-mode-${m.id}` }, m.label));
			modeSet.append(wrap);
			modeRadios[m.id] = radio;
		}
		let modeLead = el(doc, "p", { class: "zb-cl-why zb-pc-mode-lead", "aria-live": "polite" });
		let layerList = el(doc, "ol", { class: "zb-pc-layers", "aria-label": "搜尋順序：由上層往下" });
		let layerSource = el(doc, "p", { class: "zb-cl-why" }, "先上層的順序依 6S 證據金字塔（DiCenso et al., 2009；Alonso-Coello et al., 2010）。設定裡的「自訂指引網址」會加在指引這層。");
		let queryEn = el(doc, "p", { class: "zb-pc-query", "data-zb-query": "en" });
		let queryAll = el(doc, "p", { class: "zb-pc-query", "data-zb-query": "all" });
		let skipped = el(doc, "p", { class: "zb-cl-why" });
		let links = el(doc, "div", { class: "zb-pc-links" });
		let searchHint = el(doc, "p", { class: "zb-cl-why" });
		// Pearl growing: subject terms the collection's papers carry that the card doesn't have yet
		let kwHead = el(doc, "p", { class: "zb-pc-label", id: "zb-pc-kw-h" });
		let kwList = el(doc, "div", { class: "zb-pc-links", "data-zb-keywords": "", "aria-labelledby": "zb-pc-kw-h" });
		let kwHint = el(doc, "p", { class: "zb-cl-why" }, "取自這個分類文獻的 Zotero 標籤（MeSH、作者關鍵字）。按一下複製，再決定要不要加進欄位；記得到 MeSH Database 確認。");
		searchSec.append(modeSet, modeLead, queryEn, queryAll, skipped, links, layerList, layerSource, searchHint, kwHead, kwList, kwHint);

		list.append(typeSec, elemSec, qSec, checkSec, ...(vocabSec ? [vocabSec] : []), searchSec);

		let foot = el(doc, "footer", { class: "zb-cl-foot" });
		let summary = el(doc, "p", { class: "zb-cl-summary", role: "status" }, "");
		let buttons = el(doc, "div", { class: "zb-cl-buttons" });
		let del = el(doc, "button", { type: "button", class: "zb-pc-delete" }, "刪除這張卡");
		let cancel = el(doc, "button", { type: "button", class: "zb-cl-cancel" }, "取消");
		let save = el(doc, "button", { type: "button", class: "zb-cl-apply" }, "儲存");
		del.hidden = !!info.isNew;
		buttons.append(del, cancel, save);
		foot.append(summary, buttons);
		root.append(head, list, foot);

		del.addEventListener("click", () => finish("delete"));
		cancel.addEventListener("click", () => requestClose());
		save.addEventListener("click", () => finish(read()));
		typeSelect.addEventListener("change", () => {
			relabel();
			update();
			reseedVocab();
		});
		root.addEventListener("keydown", (ev) => {
			// An Esc that cancels an input method's composition is not for the window
			if (ev.key === "Escape" && !ev.isComposing && ev.keyCode !== 229) {
				ev.preventDefault();
				requestClose();
			}
		});

		function read() {
			let mode = MODES.find(m => modeRadios[m.id] && modeRadios[m.id].checked);
			let c = { type: typeSelect.value, mode: mode ? mode.id : card.mode };
			for (let f of TEXT_FIELDS) c[f] = fields[f] ? fields[f].value : "";
			if (vocabUI) {
				// The 問題卡 words follow the fields even when a field was not left before 儲存
				let typed = normalizeCard(c);
				// (also when the table is still empty: a field typed into but not yet left brings its words)
				c.vocab = VM.syncSeed(vocabUI.read(), seedFor(typed), VM.keysFor(typed));
			}
			// Without the 檢索詞表 (option off) the stored one is kept as it is
			else if (card.vocab) c.vocab = card.vocab;
			// 研究主題 (研究主題精靈) is shown, not edited here: a save keeps it
			if (card.topic) c.topic = card.topic;
			return normalizeCard(c);
		}

		// What the 已在檢索式 marks compare with: the saved queries, else the card's own string (as it is typed)
		function vocabQueries(c) {
			if (info.queries && info.queries.length) return info.queries;
			let q = searchQuery(c);
			let words = q ? [q.en, q.all].filter(Boolean).join(" ") : "";
			return words ? [{ label: CARD_QUERY_LABEL, query: words, card: true }] : [];
		}

		function reseedVocab() {
			if (!vocabUI) return;
			let c = read();
			vocabUI.update({ card: c, labels: fieldLabels(c), queries: vocabQueries(c), seed: seedFor(c) });
		}

		// The words a P-and-I layer searches: the English string, and the words as written when its Chinese or custom
		// pages get those instead
		function layerWords(layer) {
			if (!layer.broad || !layer.query) return "";
			if (!layer.queryAll) return `這層只用 P、I 的詞（不放 C、O）：${layer.query}`;
			return `這層只用 P、I 的詞（不放 C、O）。英文資料庫：${layer.query}；中文網站和自訂指引網址：${layer.queryAll}`;
		}

		function relabel() {
			let c = read();
			let labels = fieldLabels(c);
			let hints = fieldHints(c);
			for (let k of ["p", "i", "c", "o"]) {
				labelEls[k].textContent = labels[k];
				hintEls[k].textContent = hints[k];
			}
		}

		function update() {
			let c = read();
			checks.replaceChildren();
			let found = checkCard(c);
			if (!found.length) checks.append(el(doc, "li", { class: "zb-pc-ok" }, "看起來聚焦了：每個要素都有，問題句也寫好了。"));
			for (let f of found) checks.append(el(doc, "li", { class: f.level === "warn" ? "zb-pc-warn" : "zb-pc-info" }, f.text));
			let s = c.question ? "" : composeQuestion(c);
			suggestion.textContent = s ? `建議起點：${s}` : "";
			// the search string the elements make, while 醫學資料庫搜尋連結 is on
			links.replaceChildren();
			let q = info.search && handlers.search ? handlers.search(c) : null;
			queryEn.hidden = !(q && q.en);
			queryAll.hidden = !(q && q.all && q.all !== q.en);
			queryEn.textContent = q && q.en ? `英文詞：${q.en}` : "";
			queryAll.textContent = q && q.all && q.all !== q.en ? `原文詞彙：${q.all}` : "";
			skipped.textContent = q && q.skipped && q.skipped.length ? `${q.skipped.join("、")}沒有英文詞，英文檢索式未列入。` : "";
			if (!info.search) searchHint.textContent = "「醫學資料庫搜尋連結」關著；在 設定 → 功能 打開後，這裡會列出檢索式和資料庫連結。";
			else if (!q) searchHint.textContent = "寫了要素之後，這裡會列出 P AND I AND O 的檢索式和資料庫連結。檢索式只是起點，請到 MeSH Database 確認主題詞。";
			else searchHint.textContent = "檢索式只是起點：請到 MeSH Database 確認主題詞，再依資料庫調整。";
			let mode = modeOf(c);
			modeLead.textContent = mode.lead;
			layerList.replaceChildren();
			let targetButton = (t) => {
				let b = el(doc, "button", { type: "button", class: "zb-pc-link", title: [t.desc, t.copy ? "開啟首頁並複製檢索式" : t.url].filter(Boolean).join("\n") }, t.copy ? `${t.name}（複製）` : t.name);
				b.addEventListener("click", () => {
					if (handlers.open) handlers.open(t);
					// 檢索日誌: 「📝 記一筆」 right after a database ZotMax can't count, once per target (nothing pops up)
					if (!handlers.canLog || !handlers.canLog(t) || (b.nextSibling && b.nextSibling.dataset && b.nextSibling.dataset.zbLog)) return;
					let log = el(doc, "button", { type: "button", class: "zb-pc-log", "data-zb-log": t.id, title: "記到檢索日誌（資料庫、日期和檢索式已預填）" }, "📝 記一筆");
					log.addEventListener("click", () => handlers.logTarget && handlers.logTarget(t));
					b.after(log);
				});
				return b;
			};
			if (q) {
				for (let [label, textValue] of [["複製英文檢索式", q.en], ["複製原文檢索式", q.all !== q.en ? q.all : ""]]) {
					if (!textValue) continue;
					let b = el(doc, "button", { type: "button", class: "zb-pc-link" }, label);
					b.addEventListener("click", () => handlers.copy && handlers.copy(textValue));
					links.append(b);
				}
				// Top-down: one item per layer, its databases, and what the mode says about stopping
				for (let layer of q.layers || []) {
					let li = el(doc, "li", { class: "zb-pc-layer", "data-zb-layer": layer.id });
					let headRow = el(doc, "div", { class: "zb-pc-layer-head" });
					headRow.append(el(doc, "span", { class: "zb-pc-label" }, layer.label), el(doc, "span", { class: "zb-pc-layer-note" }, mode.layerNote));
					li.append(headRow, el(doc, "p", { class: "zb-cl-why" }, [layer.hint, layerWords(layer), layer.note].filter(Boolean).join(" ")));
					let row = el(doc, "div", { class: "zb-pc-links" });
					for (let t of layer.targets) row.append(targetButton(t));
					if (layer.targets.length) li.append(row);
					layerList.append(li);
				}
				if (!q.layers) for (let t of q.targets || []) links.append(targetButton(t));
			}
			// The mode is about the layers: its lead hides with them, its radios while the search links are off
			layerList.hidden = layerSource.hidden = modeLead.hidden = !(q && q.layers && q.layers.length);
			modeSet.hidden = !info.search;
			kwList.replaceChildren();
			let missing = info.tagLists && info.tagLists.length
				? keywordSuggestions(info.tagLists, c, { query: q, max: 30 }).filter(k => !k.inSearch).slice(0, 8) : [];
			kwHead.hidden = kwList.hidden = kwHint.hidden = !missing.length;
			kwHead.textContent = missing.length ? `這個分類的文獻常用、但問題卡還沒有的詞（${missing.length}）` : "";
			for (let k of missing) {
				let b = el(doc, "button", { type: "button", class: "zb-pc-link", title: `${k.papers} 篇文獻有這個詞；按一下複製` }, `${k.term}（${k.papers}）`);
				b.addEventListener("click", () => handlers.copy && handlers.copy(k.term));
				kwList.append(b);
			}
			if (vocabUI) vocabUI.update({ card: c, labels: fieldLabels(c), queries: vocabQueries(c) });
			let warns = found.filter(f => f.level === "warn").length;
			save.disabled = decided || !cardWorthSaving(c);
			summary.textContent = warns && save.disabled ? `還有 ${warns} 項要補；寫了內容就能儲存。` : warns ? `還有 ${warns} 項要補；也可以先存，之後再改。` : "可以儲存了；之後隨時回來改。";
		}

		function finish(result) {
			if (decided) return;
			decided = true;
			save.disabled = true;
			cancel.disabled = true;
			del.disabled = true;
			if (result === "delete") handlers.onDelete();
			else if (result) handlers.onSave(result);
			else handlers.onCancel();
		}

		/** Does the card differ from the one the window opened with? */
		function changed() {
			return contentOf(read()) !== opened;
		}

		/** The card to keep: null when nothing changed, or when it is empty (that can't be saved). */
		function unsaved() {
			let c = read();
			return cardWorthSaving(c) && changed() ? c : null;
		}

		/** 取消, Esc and the window's X: unchanged closes at once, else the user says what happens to the changes. */
		function requestClose() {
			if (decided || asking) return;
			let c = unsaved();
			let answer = "discard";
			// A stored card with every field cleared asks too; only 不儲存 or 繼續編輯 is left then
			if (handlers.ask && (c || (!info.isNew && changed()))) {
				asking = true;
				try {
					answer = handlers.ask(!!c);
				}
				finally {
					asking = false;
				}
			}
			if (answer === "save") finish(c);
			else if (answer === "discard") finish(null);
		}

		/** Another drawing takes this one's place: nothing here may answer any more. */
		function retire() {
			decided = true;
		}

		relabel();
		update();
		let opened = contentOf(read());
		try {
			fields.p.focus();
		}
		catch (e) {}
		return { update, finish, requestClose, unsaved, changed, retire, read, fields, buttons: { save, cancel, del, compose }, typeSelect, modeRadios, vocab: vocabUI };
	}

	// ---------- the table window (DOM) ----------

	/**
	 * Draw the export options into `root`. info: { scopeName, titles, screened: { included, total } | null, noData,
	 * card, folder, folderSource: "vault" | "saved" | "downloads" | "home", files: { note, csv, html }, notion: boolean }
	 * handlers: { onExport({ folder, csv, html, notion, remember }), onCancel(), pickFolder(current) → path | null }
	 */
	function renderTable(doc, root, info, handlers) {
		root.replaceChildren();
		let decided = false;
		let folder = info.folder || "";
		let remember = false;

		let head = el(doc, "header", { class: "zb-cl-head" });
		head.append(
			el(doc, "h1", { class: "zb-cl-title" }, `匯出 ${TABLE_TITLE}`),
			el(doc, "p", { class: "zb-cl-lead" }, "把每篇的 P、I、C、O、主要結果、證據等級和評讀整理成一張表。值是 AI 筆記初填的，表上會標明；核對由你做。不呼叫 AI。"),
		);

		let list = el(doc, "div", { class: "zb-cl-list" });
		let what = el(doc, "section", { class: "zb-cl-item", "aria-labelledby": "zb-pt-what" });
		what.append(el(doc, "h2", { class: "zb-cl-item-title", id: "zb-pt-what" }, `${info.scopeName}：${info.titles.length} 篇文獻`));
		let metaLines = [];
		if (info.screened) metaLines.push(`篩選已開始，所以只列全文納入的 ${info.screened.included} 篇（分類共 ${info.screened.total} 篇）。`);
		metaLines.push(info.noData ? `${info.noData} 篇還沒有 AI 筆記的結構化資料，那幾列會是空的。` : "每篇都有 AI 筆記的結構化資料。");
		what.append(el(doc, "p", { class: "zb-cl-item-meta" }, metaLines.join(" ")));
		let details = el(doc, "details", { class: "zb-cl-without" });
		details.append(el(doc, "summary", {}, `看清單（${info.titles.length} 篇）`));
		let ul = el(doc, "ul");
		for (let t of info.titles) ul.append(el(doc, "li", {}, oneLine(t) || "（沒有篇名）"));
		details.append(ul);
		what.append(details);

		let cardSec = el(doc, "section", { class: "zb-cl-item", "aria-labelledby": "zb-pt-card" });
		cardSec.append(el(doc, "h2", { class: "zb-cl-item-title", id: "zb-pt-card" }, "本題 PICO"));
		if (info.card && cardHasContent(info.card)) {
			let c = normalizeCard(info.card);
			cardSec.append(el(doc, "p", { class: "zb-pt-question" }, c.question || "（問題卡還沒寫問題句）"));
			let labels = fieldLabels(c);
			let dl = el(doc, "dl", { class: "zb-pt-card" });
			for (let k of ["p", "i", "c", "o"]) {
				if (!c[k]) continue;
				dl.append(el(doc, "dt", {}, labels[k]), el(doc, "dd", {}, c[k]));
			}
			cardSec.append(dl, el(doc, "p", { class: "zb-cl-why" }, "表上會多一欄「對照本題」：每篇的 P、I、C、O 和問題卡有沒有共同字詞。只是字詞比對，符不符合由你讀原文判斷。"));
		}
		else {
			cardSec.append(el(doc, "p", { class: "zb-cl-item-meta", "data-zb-no-card": "" }, "這個研究專案還沒有 PICO 問題卡，表上不會有「對照本題」欄。先用 ZotMax 按鈕或快速指令 → 「PICO 問題卡…」建立，再回來匯出。"));
		}

		let where = el(doc, "section", { class: "zb-cl-item", "aria-labelledby": "zb-pt-where" });
		where.append(el(doc, "h2", { class: "zb-cl-item-title", id: "zb-pt-where" }, "放在哪裡"));
		let path = el(doc, "p", { class: "zb-ge-path", "data-zb-folder": "" });
		let row = el(doc, "div", { class: "zb-ge-row" });
		let pick = el(doc, "button", { type: "button", class: "zb-ge-pick" }, "選擇資料夾…");
		row.append(path, pick);
		let target = el(doc, "p", { class: "zb-cl-item-meta" });
		where.append(row, target);

		let options = el(doc, "section", { class: "zb-cl-item", "aria-labelledby": "zb-pt-options" });
		options.append(el(doc, "h2", { class: "zb-cl-item-title", id: "zb-pt-options" }, "也產生"));
		let option = (id, label, hint, checked, hidden) => {
			let wrap = el(doc, "div", { class: "zb-ge-option" });
			let box = el(doc, "input", { type: "checkbox", id, "aria-describedby": `${id}-hint` });
			box.checked = !!checked;
			let lab = el(doc, "label", { for: id, class: "zb-ge-label" }, label);
			wrap.append(box, lab, el(doc, "p", { class: "zb-cl-why zb-ge-hint", id: `${id}-hint` }, hint));
			wrap.hidden = !!hidden;
			options.append(wrap);
			return box;
		};
		let csv = option("zb-pt-csv", `CSV（${info.files.csv}）`, "Excel 直接開；欄位比表上多（作者、DOI、測量工具、評讀狀態…）。", true);
		let html = option("zb-pt-html", `Word 版（${info.files.html}）`, "用 Word 開啟就是表格，可以另存成 .docx；匯出後也能按「複製成表格」直接貼進報告。", true);
		let notion = option("zb-pt-notion", "也更新 Notion 頁面", "寫到「PRISMA 頁面的 Notion 父頁面」底下，同一個分類一直更新同一頁。", true, !info.notion);
		list.append(what, cardSec, where, options);

		let foot = el(doc, "footer", { class: "zb-cl-foot" });
		let summary = el(doc, "p", { class: "zb-cl-summary" }, info.notion ? "寫入你電腦上的檔案；勾了 Notion 才會送到 Notion。" : "只寫入你電腦上的檔案。");
		let cancel = el(doc, "button", { type: "button", class: "zb-cl-cancel" }, "取消");
		let go = el(doc, "button", { type: "button", class: "zb-cl-apply" }, "匯出");
		cancel.addEventListener("click", () => finish(null));
		go.addEventListener("click", () => {
			if (folder) finish({ folder, csv: csv.checked, html: html.checked, notion: !!info.notion && notion.checked, remember });
		});
		pick.addEventListener("click", async () => {
			pick.disabled = true;
			try {
				let chosen = handlers.pickFolder ? await handlers.pickFolder(folder) : null;
				if (chosen) {
					folder = chosen;
					remember = true;
				}
			}
			finally {
				pick.disabled = decided;
				update();
			}
		});
		let buttons = el(doc, "div", { class: "zb-cl-buttons" });
		buttons.append(cancel, go);
		foot.append(summary, buttons);
		root.append(head, list, foot);
		root.addEventListener("keydown", (ev) => {
			if (ev.key === "Escape") {
				ev.preventDefault();
				finish(null);
			}
		});

		function update() {
			path.textContent = folder || "（還沒選資料夾）";
			let source = remember ? "picked" : info.folderSource;
			let why = source === "vault" ? "Obsidian vault 的 Reviews 資料夾（和 PRISMA 筆記放一起）" : source === "saved" ? "設定裡指定的資料夾" : source === "downloads" ? "下載資料夾（設定裡可以指定別的）" : source === "picked" ? "這次選的資料夾" : "";
			target.textContent = folder ? `會寫入「${info.files.note}」${why ? `；${why}` : ""}。已經有同名筆記時只覆寫自動區塊，「${USER_HEADING}」保留。` : "請先選一個資料夾。";
			go.disabled = decided || !folder;
		}

		function finish(result) {
			if (decided) return;
			decided = true;
			go.disabled = true;
			cancel.disabled = true;
			pick.disabled = true;
			if (result) handlers.onExport(result);
			else handlers.onCancel();
		}

		update();
		try {
			go.focus();
		}
		catch (e) {}
		return { update, finish, boxes: { csv, html, notion }, buttons: { go, cancel, pick } };
	}

	// ---------- Zotero ----------

	function pref(key) {
		try {
			return Zotero.Prefs.get(PREF + key, true);
		}
		catch (e) {
			return undefined;
		}
	}

	function setPref(key, value) {
		try {
			Zotero.Prefs.set(PREF + key, value, true);
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	function featureOn(id = FEATURE) {
		let f = ZB() && ZB().features;
		return !f || f.isEnabled(id);
	}

	function notify(title, body) {
		ZB().main.notify(`ZotMax：${title}`, body);
	}

	function now() {
		return runtime.now ? runtime.now() : new Date();
	}

	function readCards() {
		try {
			let all = JSON.parse(pref("pico.cards") || "{}");
			return all && typeof all === "object" && !Array.isArray(all) ? all : {};
		}
		catch (e) {
			return {};
		}
	}

	function writeCards(all) {
		setPref("pico.cards", JSON.stringify(all));
	}

	/** The research project a card belongs to: { key, name } for a collection, else the library. */
	function scopeOf(collection) {
		let A = ZB().adapter;
		if (collection && collection.key) {
			let lib = A.libraryInfo(collection.libraryID);
			return { key: `${lib.path}/collections/${collection.key}`, name: collection.name || "分類", collection, libraryID: collection.libraryID };
		}
		let libraryID = (collection && collection.libraryID) || Zotero.Libraries.userLibraryID;
		let lib = A.libraryInfo(libraryID);
		return { key: lib.path, name: lib.path === "library" ? "我的文獻庫" : lib.name, collection: null, libraryID };
	}

	/** The saved card of a collection (or the library), normalized; null without one. */
	function cardFor(collection) {
		let raw = readCards()[scopeOf(collection).key];
		return raw ? normalizeCard(raw) : null;
	}

	function saveCard(collection, card) {
		let all = readCards();
		let c = normalizeCard(card);
		c.updatedAt = now().toISOString();
		all[scopeOf(collection).key] = c;
		writeCards(all);
		return c;
	}

	function deleteCard(collection) {
		let all = readCards();
		let key = scopeOf(collection).key;
		let had = key in all;
		delete all[key];
		writeCards(all);
		return had;
	}

	/** The PRISMA note's 「本題 PICO」 section for a collection (screening.js); "" without a card or while the feature is off. */
	function prismaSection(collection) {
		if (!featureOn()) return "";
		let card = cardFor(collection);
		if (!card || !cardHasContent(card)) return "";
		return cardMarkdown(card, { query: searchQuery(card) });
	}

	/** The card's search strings through search-links.js, with the comparison when that setting asks for it. */
	function searchQuery(card) {
		let S = ZB().searchLinks;
		if (!S || !S.picoQuery) return null;
		let includeC = true;
		try {
			includeC = !!S.readConfig().picoComparison;
		}
		catch (e) {}
		return S.picoQuery(cardAsStudy(card), { includeC });
	}

	/** The user's own guideline pages (pref pico.guidelineLinks, 「名稱|URL」 per line); [] when unset or unreadable. */
	function guidelineLinks() {
		try {
			return parseGuidelineLinks(pref("pico.guidelineLinks") || "").links;
		}
		catch (e) {
			return [];
		}
	}

	/**
	 * The card window's search info: the strings and the database targets (search-links.js) in the 6S layers, null
	 * while that feature is off.
	 */
	function searchInfo(card) {
		let S = ZB().searchLinks;
		if (!S || !featureOn("searchLinks")) return null;
		let q = searchQuery(card);
		if (!q) return null;
		let cfg;
		try {
			cfg = S.readConfig();
		}
		catch (e) {
			return Object.assign({ targets: [], layers: [] }, q);
		}
		let layers = searchLayers(q, cfg.sources, { build: (source, query) => S.buildTarget(source, query, cfg), guidelineLinks: guidelineLinks() });
		return Object.assign({ targets: layers.flatMap(l => l.targets), layers }, q);
	}

	/**
	 * The saved queries the 檢索詞表's 已在檢索式 marks compare with (search-validation.js savedQueries: the 檢索日誌, the
	 * topic bot, the PubMed watches): [{ label, query }]; [] without a collection, that module or a saved query.
	 */
	async function savedQueries(collection) {
		let S = ZB().searchValidation;
		if (!collection || !S || !S.savedQueries) return [];
		try {
			let list = await S.savedQueries(collection);
			return (Array.isArray(list) ? list : []).filter(q => q && oneLine(q.query)).map(q => ({ label: oneLine(q.label) || "存下的檢索式", query: String(q.query) }));
		}
		catch (e) {
			Zotero.logError(e);
			return [];
		}
	}

	/** The 概念卡片 alias groups (設定 → 整理 → 同義詞表) the 檢索詞表 suggests from; [] when unreadable. */
	function aliasGroups() {
		try {
			return ZB().concepts.parseAliases(pref("concepts.aliases") || "").groups;
		}
		catch (e) {
			return [];
		}
	}

	/**
	 * 「加入別名」 in the 檢索詞表: only the words the user ticked, into the group of `anchor` in the pref
	 * concepts.aliases (vocab.js addAliasTerms; every other line kept). Returns its result.
	 */
	function addAliases(anchor, names) {
		let r = V().addAliasTerms(pref("concepts.aliases") || "", anchor, names);
		if (r.added.length) setPref("concepts.aliases", r.text);
		return r;
	}

	/** A search-links.js target for one of the 檢索詞表's strings (pubmed, airiti, ndltd); null while it can't open. */
	function vocabTarget(id, query) {
		let S = ZB().searchLinks;
		if (!S || !featureOn("searchLinks") || !oneLine(query)) return null;
		try {
			let cfg = S.readConfig();
			let source = S.findSource(cfg, id);
			return source ? S.buildTarget(source, query, cfg) : null;
		}
		catch (e) {
			Zotero.logError(e);
			return null;
		}
	}

	/** Wait for a dialog document (not the initial about:blank) to be ready. */
	function waitForDialog(win, rootID, timeoutMs = 15000) {
		return new Promise((resolve, reject) => {
			let start = Date.now();
			let check = () => {
				try {
					let doc = win.document;
					let rootEl = doc && doc.getElementById(rootID);
					if (rootEl && doc.readyState === "complete") {
						resolve(rootEl);
						return;
					}
				}
				catch (e) {}
				if (win.closed || Date.now() - start > timeoutMs) {
					reject(new Error("視窗沒有開啟"));
					return;
				}
				setTimeout(check, 50);
			};
			check();
		});
	}

	function copyText(s) {
		if (runtime.copy) return runtime.copy(null, s);
		try {
			Zotero.Utilities.Internal.copyTextToClipboard(String(s || ""));
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	/** HTML (and its plain text) on the clipboard, so Word pastes a table. */
	function copyHTML(html, plain) {
		if (runtime.copy) return runtime.copy(html, plain);
		let Ci = Components.interfaces;
		let tr = Components.classes["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
		tr.init(null);
		for (let [flavor, data] of [["text/html", html], ["text/plain", plain]]) {
			let str = Components.classes["@mozilla.org/supports-string;1"].createInstance(Ci.nsISupportsString);
			str.data = String(data || "");
			tr.addDataFlavor(flavor);
			tr.setTransferData(flavor, str);
		}
		Services.clipboard.setData(tr, null, Services.clipboard.kGlobalClipboard);
	}

	/**
	 * Closing a window with unsaved changes (the card here, the GRADE window): "save" | "discard" | "keep". Esc and the
	 * X of the question itself answer 1, the button that loses nothing. canSave false: only 不儲存 and 繼續編輯.
	 */
	function askUnsaved(win, title, canSave = true) {
		let p = Services.prompt;
		if (!canSave) {
			let two = p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1_DEFAULT;
			return p.confirmEx(win, title, "欄位都清空了，空白的卡不能儲存。選「不儲存」會留著原本的卡；要拿掉這張卡，請按「刪除這張卡」。", two, "不儲存", "繼續編輯", null, null, {}) === 0 ? "discard" : "keep";
		}
		let flags = p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_2 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_0_DEFAULT;
		let b = p.confirmEx(win, title, "這次改的內容還沒儲存。要儲存嗎？", flags, "儲存", "繼續編輯", "不儲存", null, {});
		return b === 0 ? "save" : b === 2 ? "discard" : "keep";
	}

	// The open card window: { win, info, ui, draw }. A second openDialog with its name would load over it, showing the
	// card from before its edits
	let cardWindow = null;

	/** The card window: resolves the saved card, "delete", or null (cancelled, closed). Sets info.closing when it went away with changes (Zotero quits). */
	async function cardDialog(info, opts = {}) {
		if (runtime.cardDialog) return runtime.cardDialog(info);
		let main = Zotero.getMainWindow();
		let win = main.openDialog(CARD_URL, "zotero-bridge-pico-card", "chrome,dialog=no,resizable,centerscreen");
		let shown = cardWindow = { win, info, ui: null, draw: null };
		let rootEl = await waitForDialog(win, CARD_ROOT);
		return new Promise((resolve) => {
			let done = false;
			let finish = (choice) => {
				if (done) return;
				done = true;
				cardWindow = null;
				resolve(choice);
				try {
					if (!win.closed) win.close();
				}
				catch (e) {}
			};
			// The window's X can wait for an answer; a window that is already going away can't, so its changes are kept
			win.addEventListener("close", (ev) => {
				if (shown.ui) shown.ui.requestClose();
				if (shown.ui && !done) ev.preventDefault();
			});
			win.addEventListener("unload", () => {
				let card = null;
				try {
					card = !done && shown.ui ? shown.ui.unsaved() : null;
				}
				catch (e) {
					Zotero.logError(e);
				}
				if (card) info.closing = true;
				finish(card);
			});
			let handlers = {
				onSave: card => finish(card),
				onDelete: () => finish("delete"),
				onCancel: () => finish(null),
				ask: canSave => askUnsaved(win, CARD_TITLE, canSave),
				search: card => searchInfo(card),
				open: (t) => {
					try {
						ZB().searchLinks.openTarget(t);
					}
					catch (e) {
						Zotero.logError(e);
					}
				},
				copy: s => copyText(s),
				// 檢索日誌 (search-log.js): 「📝 記一筆」 after a Chinese, CINAHL or grey-literature link, into this card's collection
				canLog: (t) => {
					try {
						return !!ZB().searchLinks && ZB().searchLinks.canLog(t);
					}
					catch (e) {
						return false;
					}
				},
				logTarget: (t) => {
					Promise.resolve(ZB().searchLog.addFromTarget(win, t, { collection: info.collection || null, fixed: true })).catch(e => Zotero.logError(e));
				},
				// 檢索詞表 (vocab.js): 查 MeSH and Entry Terms through search-links.js (NCBI), the copies, the aliases
				meshLookup: async terms => (await ZB().searchLinks.suggestMesh(terms.join(", "))).blocks,
				entryTerms: uid => ZB().searchLinks.meshEntryTerms(uid),
				copyHTML: (html, plain) => copyHTML(html, plain),
				addAliases: async (anchor, names) => addAliases(anchor, names),
				vocabTarget: (id, query) => vocabTarget(id, query),
			};
			// Again when the stored card changed and the window has no edits (openCard)
			shown.draw = () => {
				if (shown.ui) shown.ui.retire();
				shown.ui = renderCard(win.document, rootEl, info, handlers);
			};
			shown.draw();
			if (opts.onOpen) opts.onOpen(win);
		});
	}

	/**
	 * The command: the card of the selected collection (or the library) in its window; 儲存 keeps it in the pref,
	 * 刪除這張卡 removes it. Returns { saved: card } | { deleted: true } | { cancelled: true } | null.
	 */
	async function openCard(collection, opts = {}) {
		if (!featureOn()) {
			ZB().main.notifyFeatureOff(FEATURE);
			return null;
		}
		let sc = scopeOf(collection);
		if (cardWindow && !cardWindow.win.closed) {
			let open = cardWindow;
			let stored = open.ui && scopeOf(open.info.collection).key === sc.key ? cardFor(collection) : null;
			let message = "上一張問題卡還開著。先儲存或關掉它，再開這一張。";
			// The same card, written since the window opened (研究主題精靈): show it, unless there are edits to keep
			if (stored && contentOf(stored) !== contentOf(normalizeCard(open.info.card))) {
				// The wizard may have saved a query too (已在檢索式)
				let queries = open.info.vocab ? await savedQueries(collection) : open.info.queries;
				if (open.win.closed) return null;
				if (open.ui.changed()) message = "這張問題卡已經開著，你改的還沒儲存。按「儲存」時，研究主題精靈剛寫進去的主題和詞也會留著。";
				else {
					Object.assign(open.info, { card: stored, isNew: false, queries });
					open.draw();
					message = "";
				}
			}
			open.win.focus();
			if (message) notify(CARD_TITLE, message);
			return null;
		}
		let existing = cardFor(collection);
		let tagLists = [];
		if (collection) {
			try {
				tagLists = scopeItems(ZB().adapter.itemsInCollection(collection, true), collection).items.map(i => i.getTags().map(t => t.tag));
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		let info = { scopeName: sc.name, card: existing || emptyCard(), isNew: !existing, search: featureOn("searchLinks") && !!ZB().searchLinks, tagLists, collection: collection || null };
		// 檢索詞表 (option pico.vocab, vocab.js)
		info.vocab = pref("pico.vocab") !== false && !!V();
		if (info.vocab) {
			info.queries = await savedQueries(collection);
			info.concepts = featureOn("concepts") && !!ZB().concepts;
			info.aliasGroups = aliasGroups();
		}
		let choice;
		try {
			choice = await (opts.dialog || cardDialog)(info);
		}
		catch (e) {
			Zotero.logError(e);
			notify(CARD_TITLE, `視窗沒有開啟（${e.message || e}）。可以重新啟動 Zotero 後再試一次。`);
			return null;
		}
		if (!choice) return { cancelled: true };
		if (choice === "delete") {
			deleteCard(collection);
			notify(CARD_TITLE, `已刪除「${sc.name}」的問題卡。`);
			return { deleted: true };
		}
		// Written while the window was open (研究主題精靈): keep that too
		let stored = cardFor(collection);
		let left = [];
		if (stored && contentOf(stored) !== contentOf(normalizeCard(info.card))) ({ card: choice, left } = mergeStored(choice, info.card, stored));
		let saved = saveCard(collection, choice);
		// Zotero is quitting: nothing more to show
		if (info.closing) return { saved };
		notify(CARD_TITLE, `已儲存「${sc.name}」的問題卡。匯出 PICO 表和 PRISMA 筆記時會帶上它。`
			+ (left.length ? `\n檢索詞表滿了，這些詞沒有放進去：${left.join("、")}。` : ""));
		return { saved };
	}

	function homeDir() {
		try {
			return Services.dirsvc.get("Home", Components.interfaces.nsIFile).path;
		}
		catch (e) {
			return "";
		}
	}

	async function downloadsDir() {
		if (runtime.downloads) return runtime.downloads();
		try {
			const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
			let dir = await Downloads.getPreferredDownloadsDirectory();
			if (dir) return dir;
		}
		catch (e) {}
		return "";
	}

	/** Where the table goes: the vault's Reviews folder > the folder from the settings > Downloads > home. */
	async function destination(settings) {
		if (settings.vaultPath) {
			let dirParts = core.vaultFolder(settings, "reviews");
			return { folder: PathUtils.join(settings.vaultPath, ...dirParts), source: "vault", dirParts };
		}
		let saved = String(pref("pico.folder") || "").trim();
		if (saved) {
			let exists = false;
			try {
				exists = await IOUtils.exists(saved);
			}
			catch (e) {}
			if (exists) return { folder: saved, source: "saved", dirParts: null };
		}
		let downloads = await downloadsDir();
		if (downloads) return { folder: downloads, source: "downloads", dirParts: null };
		return { folder: homeDir(), source: "home", dirParts: null };
	}

	/** A collection's studies for the table: the full-text-included ones once screening has started, else all. */
	function scopeItems(items, collection) {
		let z = ZB();
		if (!collection) return { items, screened: null };
		try {
			let cfg = z.screening.config();
			let states = items.map(i => z.screening.readState(i.getTags().map(t => t.tag), cfg));
			if (states.some(s => s.ft === "include")) {
				let included = items.filter((_, k) => states[k].ft === "include");
				return { items: included, screened: { included: included.length, total: items.length } };
			}
		}
		catch (e) {
			Zotero.logError(e);
		}
		return { items, screened: null };
	}

	function field(item, name) {
		try {
			return item.getField(name, false, true) || "";
		}
		catch (e) {
			return "";
		}
	}

	/** One item's entry for tableRow: its record, AI note data and Markdown, appraisal state, note link. */
	function entryFor(item, index, card) {
		let z = ZB();
		let lib = z.adapter.libraryInfo(item.libraryID);
		let doi = field(item, "DOI") || ((/^\s*DOI:\s*(\S+)/im.exec(field(item, "extra")) || [])[1] || "");
		let record = {
			creators: item.getCreatorsJSON(), title: field(item, "title"), year: field(item, "year"), publication: field(item, "publicationTitle"),
			doi, uri: `zotero://select/${lib.path}/items/${item.key}`,
			tags: item.getTags().map(t => t.tag),
		};
		// 撤稿提醒 (retraction.js): false while that feature is off or Zotero has no retraction data
		record.retracted = !!(z.retraction && z.retraction.isRetracted(item));
		let study = null;
		let md = "";
		let note = z.adapter.getAINote(item);
		if (note) {
			try {
				let ai = z.main.readAINote(note.getNote());
				study = ai.data;
				md = ai.md;
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		let appraisal = null;
		if (z.appraisalForm) {
			try {
				let saved = z.appraisalForm.loadRecord(item);
				if (saved) appraisal = { verified: !!saved.verified, status: z.appraisalForm.statusOf(saved) };
				if (study) study = z.appraisalForm.overrideStudyForItem(item, study);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		let link = "";
		if (index) {
			let entries = index.get(`${lib.path}/${item.key}`) || [];
			if (entries.length) link = entries[0].relParts.join("/").replace(/\.md$/i, "");
		}
		return { record, study, md, appraisal, link, card };
	}

	async function pickFolder(win, current) {
		const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
		let fp = new FilePicker();
		fp.init(win, "PICO 表放在哪個資料夾", fp.modeGetFolder);
		try {
			if (current) fp.displayDirectory = current;
		}
		catch (e) {}
		if (await fp.show() !== fp.returnOK) return null;
		return fp.file;
	}

	/** The export window: resolves { folder, csv, html, notion, remember } or null. */
	async function tableDialog(info, opts = {}) {
		if (runtime.tableDialog) return runtime.tableDialog(info);
		let main = Zotero.getMainWindow();
		let win = main.openDialog(TABLE_URL, "zotero-bridge-pico-table", "chrome,dialog=no,resizable,centerscreen");
		let rootEl = await waitForDialog(win, TABLE_ROOT);
		return new Promise((resolve) => {
			let done = false;
			let finish = (choice) => {
				if (done) return;
				done = true;
				resolve(choice);
				try {
					if (!win.closed) win.close();
				}
				catch (e) {}
			};
			win.addEventListener("unload", () => finish(null));
			renderTable(win.document, rootEl, info, {
				onExport: choice => finish(choice),
				onCancel: () => finish(null),
				pickFolder: current => pickFolder(win, current),
			});
			if (opts.onOpen) opts.onOpen(win);
		});
	}

	/** After the export: { text, buttons } for the dialog. */
	function noticeInfo(result) {
		return { text: doneText(result), buttons: ["open", "copy", "close"], result };
	}

	/** The native dialog after an export: "open" | "copy" | "close". */
	function notice(info) {
		if (runtime.notice) return runtime.notice(info);
		let p = Services.prompt;
		let flags = p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_2 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_0_DEFAULT;
		let b = p.confirmEx(Zotero.getMainWindow(), TABLE_TITLE, info.text, flags, "打開資料夾", "複製成表格", "關閉", null, {});
		return b === 0 ? "open" : b === 1 ? "copy" : "close";
	}

	async function reveal(path) {
		if (runtime.reveal) return runtime.reveal(path);
		try {
			if (Zotero.File && Zotero.File.reveal) return await Zotero.File.reveal(path);
		}
		catch (e) {}
		return Zotero.launchFile(path);
	}

	/**
	 * Write the table. o: { folder, dirParts (inside the vault, for the note's paths), scopeName, scope (scopeOf),
	 * rows, card, query, screened, csv, html, notion, settings }. Returns { dir, files, items, noData, notionUrl,
	 * notionError, card, rows }.
	 */
	async function writeTable(o) {
		let z = ZB();
		let names = fileNames(o.scopeName);
		let date = now().toISOString();
		let meta = {
			title: `${o.scopeName}：PICO 表`,
			scopeName: o.scopeName,
			date: date.slice(0, 10),
			generatedAt: date,
			collectionKey: o.scope.collection ? o.scope.key : "",
			path: o.scope.collection ? z.adapter.collectionPath(o.scope.collection) : "",
			uri: o.scope.collection ? `zotero://select/${z.adapter.libraryInfo(o.scope.libraryID).path}/collections/${o.scope.collection.key}` : "",
			csvPath: o.csv ? (o.dirParts ? [...o.dirParts, names.csv].join("/") : names.csv) : "",
			htmlPath: o.html ? (o.dirParts ? [...o.dirParts, names.html].join("/") : names.html) : "",
			links: !!o.dirParts,
			query: o.query,
			screened: o.screened,
			keywords: keywordSuggestions(o.rows.map(r => r.tags), o.card, { query: o.query }),
		};
		let r = { dir: o.folder, files: [], items: o.rows.length, noData: o.rows.filter(x => !x.hasData).length, notionUrl: "", notionError: "", card: !!(o.card && cardHasContent(o.card)), rows: o.rows };
		await z.main.makeNotesDir(o.folder);
		if (o.notion) {
			try {
				let md = noteSection(o.rows, o.card, Object.assign({}, meta, { links: false, csvPath: "", htmlPath: "" }));
				r.notionUrl = await z.screening.syncNotionPage(o.settings, `pico:${o.scope.key}`, `PICO 表：${o.scopeName}`, md);
				meta.notionUrl = r.notionUrl;
			}
			catch (e) {
				Zotero.logError(e);
				r.notionError = String(e.message || e);
			}
		}
		let notePath = PathUtils.join(o.folder, names.note);
		let existing = (await IOUtils.exists(notePath)) ? await IOUtils.readUTF8(notePath) : null;
		let layout = core.layoutPref();
		let textOut = buildNote(existing, noteFrontmatter(o.rows, o.card, meta), meta.title, noteSection(o.rows, o.card, Object.assign({}, meta, { layout })), { layout });
		if (textOut !== existing) await IOUtils.writeUTF8(notePath, textOut);
		r.files.push(names.note);
		if (o.csv) {
			await IOUtils.writeUTF8(PathUtils.join(o.folder, names.csv), tableCSV(o.rows));
			r.files.push(names.csv);
		}
		if (o.html) {
			await IOUtils.writeUTF8(PathUtils.join(o.folder, names.html), tableHTML(o.rows, o.card, meta));
			r.files.push(names.html);
		}
		return r;
	}

	/**
	 * The command: the selected items (or a collection's), the export window, the files, the dialog after it.
	 * scopeInfo: { name (the collection's name; 選取的文獻 when empty), collection (whose card and screening apply) }.
	 * opts: { dialog(info), notice(info) } for tests. Returns the result, { cancelled: true }, or null.
	 */
	async function exportTable(items, scopeInfo = {}, opts = {}) {
		let z = ZB();
		if (!featureOn()) {
			z.main.notifyFeatureOff(FEATURE);
			return null;
		}
		let regular = z.adapter.toRegularItems(items || []);
		if (!regular.length) {
			notify(TABLE_TITLE, "請先選取文獻，或在分類上按右鍵。");
			return null;
		}
		if (busy) {
			notify(TABLE_TITLE, "上一次的匯出還沒結束。");
			return null;
		}
		busy = true;
		try {
			let settings;
			try {
				settings = await z.main.readSettings();
			}
			catch (e) {
				z.main.notify("ZotMax 設定有誤", String(e.message || e));
				return null;
			}
			// The notes folder is gone: asked before the window
			settings = await z.main.findFolder(settings, { title: TABLE_TITLE, decline: "先不用" });
			if (!settings) return null;
			let collection = scopeInfo.collection || null;
			let scopeName = String(scopeInfo.name || "").trim() || SELECTED_NAME;
			let sc = scopeOf(collection);
			let card = cardFor(collection);
			let picked = scopeInfo.name ? scopeItems(regular, collection) : { items: regular, screened: null };
			let index = settings.vaultPath ? await z.main.buildObsidianIndex(settings) : null;
			let rows = sortRows(picked.items.map(item => tableRow(entryFor(item, index, card))));
			let dest = await destination(settings);
			let names = fileNames(scopeName);
			let notionOn = !!(settings.notionToken && z.screening.notionParent(settings));
			let info = {
				scopeName,
				titles: picked.items.map(i => field(i, "title")),
				screened: picked.screened,
				noData: rows.filter(r => !r.hasData).length,
				card,
				folder: dest.folder,
				folderSource: dest.source,
				files: names,
				notion: notionOn,
			};
			let choice;
			try {
				choice = await (opts.dialog || tableDialog)(info);
			}
			catch (e) {
				Zotero.logError(e);
				notify(TABLE_TITLE, `視窗沒有開啟（${e.message || e}）。可以重新啟動 Zotero 後再試一次。`);
				return null;
			}
			if (!choice) return { cancelled: true };
			if (choice.remember && dest.source !== "vault") setPref("pico.folder", choice.folder);
			let result;
			try {
				result = await writeTable({
					folder: choice.folder, dirParts: choice.folder === dest.folder ? dest.dirParts : null, scopeName, scope: sc, rows, card,
					query: card ? searchQuery(card) : null, screened: picked.screened, csv: choice.csv, html: choice.html, notion: choice.notion && notionOn, settings,
				});
			}
			catch (e) {
				Zotero.logError(e);
				notify(TABLE_TITLE, `匯出失敗：${e.message || e}`);
				return null;
			}
			let shown = noticeInfo(result);
			let action = (opts.notice || notice)(shown);
			if (action === "open") await reveal(result.dir);
			else if (action === "copy") copyHTML(tableFragment(rows, card), tableTSV(rows, card));
			return Object.assign({ action, buttons: shown.buttons }, result);
		}
		finally {
			busy = false;
		}
	}

	return {
		FEATURE, CARD_TITLE, TABLE_TITLE, CARD_URL, TABLE_URL, CARD_ROOT, TABLE_ROOT, TYPES, TEXT_FIELDS, SELECTED_NAME, REVIEW_FOLDER,
		MATCH_LEGEND, SOURCE_NOTE, CSV_COLUMNS, MODES, LAYERS, TYPE_HELPER, RETRACTION_LEGEND, runtime,
		// pure
		emptyCard, normalizeCard, normalizeTopic, modeOf, typeHelper, fieldLabels, fieldHints, cardHasContent, cardWorthSaving, mergeStored, terms, cardAsStudy, cardQuery, composeQuestion, checkCard,
		parseGuidelineLinks, broadQuery, searchLayers,
		tagTerm, keywordSuggestions, keywordSection,
		matchField, matchCard, cardMarkdown, tableRow, citeCell, sortRows, tableMarkdown, tableCSV, tableFragment, tableTSV, tableHTML,
		noteSection, noteFrontmatter, buildNote, fileNames, doneText, renderCard, renderTable,
		// Zotero
		scopeOf, cardFor, saveCard, deleteCard, prismaSection, searchQuery, searchInfo, guidelineLinks, savedQueries, aliasGroups, addAliases, vocabTarget, openCard, destination, scopeItems, entryFor,
		writeTable, exportTable, cardDialog, tableDialog, noticeInfo, waitForDialog, askUnsaved,
	};
});
