/*
 * ZotMax — 檢索驗證 (search validation): benchmark recall of a PubMed query, and the raw database overlap.
 *
 * Benchmark (relative) recall (Sampson et al., 2006; the PRESS checklist, McGowan et al., 2016): the user picks papers
 * they know should be found (the 基準文獻) and a saved or pasted PubMed query; ZotMax asks PubMed
 *   ESearch term=(<query>) AND (<pmid>[uid] OR …)   in batches of 50 PMIDs
 * which of them the query retrieves, and shows 「找回 7/9」, the missed papers with their MeSH (EFetch) marked
 * 有／沒有 in the query (or in PubMed's translation of it), and the question whether to add any of them. Papers
 * without a PMID (華藝, 學位論文, CINAHL-only) are listed as 無法自動驗證 and never quietly left out; an optional DOI
 * lookup (`"<doi>"[aid]`) finds the PMID first. The default benchmark is full-text included and not imported from
 * that database (nor its 「找重複」 twin): a paper the query itself brought in proves nothing. The recall is relative to the
 * chosen papers only. There is no capture–recapture estimate (the databases a nursing review uses overlap heavily
 * and are not independent), no stop rule and no change to any query: ZotMax gives numbers and questions.
 *
 * The overlap table counts each duplicate group of 「找重複」 (screening.findDuplicates) as one study and the union of
 * its records' 來源/ tags as the databases that found it: raw numbers per database and per pair, no estimate.
 *
 * Storage: with a vault, <reviews folder>/檢索日誌/<collection> 檢索驗證.md (the 0.40.0 log notes' subfolder, so the
 * dashboard never lists it as a project); its managed block ends with a hidden data block of the last 10 runs
 * (%% zotmax-validation-data … %%; only the newest keeps its papers). Without a vault the result is shown and copied.
 *
 *   extensions.zotero-bridge.feature.searchValidation      the switch (features.js)
 *   extensions.zotero-bridge.searchValidation.lookupDOI    look a PMID up by DOI first (default true)
 *
 * The helpers at the top are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), require("./screening.js"), require("./pubmed-watch.js"), require("./topic-bot.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).searchValidation = factory(root.ZB.core, root.ZB.screening, root.ZB.pubmedWatch, root.ZB.topicBot, root);
	}
})(this, function (core, screening, pubmedWatch, topicBot, scope) {
	const PREF = "extensions.zotero-bridge.";
	const FEATURE = "searchValidation";
	const TITLE = "ZotMax：檢索驗證";
	const LOG_FOLDER = "檢索日誌";
	const NOTE_SUFFIX = " 檢索驗證";
	const DATA_START = "%% zotmax-validation-data";
	const DATA_RE = /^%% zotmax-validation-data[ \t]*\r?\n([^\r\n]*)\r?\n%%[ \t]*$/m;
	const DATABASE = "PubMed";
	const MAX_RUNS = 10;
	// PMIDs per benchmark ESearch, DOI lookups per run, PMIDs per EFetch, MeSH in the tally
	const BATCH = 50;
	const MAX_DOI_LOOKUPS = 30;
	const EFETCH_CHUNK = 100;
	const MAX_TALLY = 12;
	const NO_SOURCE = "未標示來源";
	const PASTED_LABEL = "自己貼上";
	const LEAD = "用你確定該被找到的「基準文獻」檢查 PubMed 檢索式找回了幾篇。回收率是相對的：只代表這幾篇有沒有被找到，不代表整個檢索的完整程度。ZotMax 不會改你的檢索式。";
	const QUESTION = "要不要把這些詞加進檢索式的哪個概念區塊？這由你決定，ZotMax 不會改你的檢索式。";
	const CAVEAT = "回收率是相對的：只代表你挑的基準文獻有幾篇被找到。基準文獻最好在檢索前就決定，而且不是這個檢索式自己找到的。";
	const UNVERIFIABLE_HINT = "請自己在 PubMed 或原資料庫確認這幾篇找不找得到。";
	const NO_BENCHMARK = "沒有可以自動驗證的基準文獻";
	const OVERLAP_LEAD = "同一篇在不同資料庫的匯入，依「找重複」的規則（DOI、PMID、標題＋年份、期刊＋年＋卷＋起始頁）合併後計算。只列原始數字，ZotMax 不推估還有多少沒找到。";
	const META_LINE = "由 ZotMax 依你的選擇產生；重新產生只會覆寫這個區塊。";

	// ---------- small helpers (pure) ----------

	function text(v) {
		return (v === undefined || v === null ? "" : String(v)).trim();
	}

	/** YYYY-MM-DD in local time. */
	function localDate(date) {
		let d = date ? new Date(date) : new Date();
		if (isNaN(d.getTime())) d = new Date();
		let p = n => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
	}

	function squash(q) {
		return text(q).replace(/\s+/g, " ");
	}

	function chunk(list, size = BATCH) {
		let out = [];
		for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
		return out;
	}

	function cell(v) {
		return String(v === undefined || v === null ? "" : v).replace(/\r?\n+/g, " ").replace(/\|/g, "\\|").trim();
	}

	function mdText(s) {
		return String(s || "").replace(/\s+/g, " ").replace(/([\\`*_[\]<>|#])/g, "\\$1").trim();
	}

	function fence(body) {
		let ticks = "```";
		while (String(body).includes(ticks)) ticks += "`";
		return `${ticks}text\n${body}\n${ticks}`;
	}

	function pubmedURL(pmid) {
		return `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;
	}

	function searchLog() {
		if (scope.ZB && scope.ZB.searchLog) return scope.ZB.searchLog;
		return null;
	}

	/** Two database names or 來源/ values for the same source: search-log's aliases when loaded, else NFKC case-insensitive. */
	function defaultSame(a, b) {
		let sl = searchLog();
		if (sl && sl.sameSource) return sl.sameSource(a, b);
		let k = v => text(v).normalize("NFKC").toLowerCase();
		return !!k(a) && k(a) === k(b);
	}

	function fallbackCitation(r) {
		let names = (r.creators || []).map(c => c.lastName || c.name || "").filter(Boolean);
		let who = !names.length ? text(r.title).split(/\s+/).slice(0, 4).join(" ") || "（無標題）"
			: names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} & ${names[1]}` : `${names[0]} et al.`;
		return `${who}, ${screening.yearOf(r) || "n.d."}`;
	}

	// ---------- the queries to validate (pure) ----------

	/**
	 * The saved queries the dialog offers: [{ id, kind, label, query, database, date }], newest first within each
	 * kind, in the order 檢索日誌 → 主題搜尋機器人 → PubMed 追蹤. log: the log's active entries (or its summary);
	 * only formal searches with a query. The same query (spacing aside) is kept once, under its first label.
	 */
	function queryChoices({ log, bot, watches } = {}) {
		let out = [];
		let entries = Array.isArray(log) ? log : log && Array.isArray(log.entries) ? log.entries : [];
		let formal = entries.filter(e => e && !e.deleted && e.kind === "search" && e.status === "formal" && text(e.query))
			.sort((a, b) => text(b.date).localeCompare(text(a.date)) || text(b.createdAt).localeCompare(text(a.createdAt)));
		for (let e of formal) {
			let hits = e.hits === null || e.hits === undefined || e.hits === "" ? "—" : e.hits;
			out.push({
				id: `log:${text(e.id)}`, kind: "log", label: `檢索日誌 ${text(e.date)} ${text(e.database)}（命中 ${hits}）`.replace(/\s+/g, " "),
				query: text(e.query), database: text(e.database), date: text(e.date),
			});
		}
		if (bot && text(bot.query)) {
			out.push({ id: "bot", kind: "bot", label: "主題搜尋機器人的檢索式", query: text(bot.query), database: DATABASE, date: text(bot.createdAt).slice(0, 10) });
		}
		for (let w of watches || []) {
			if (!w || !text(w.query)) continue;
			out.push({ id: `watch:${text(w.id || w.name)}`, kind: "watch", label: `PubMed 追蹤：${text(w.name)}`, query: text(w.query), database: DATABASE, date: "" });
		}
		let seen = new Set();
		return out.filter((c) => {
			let key = squash(c.query);
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
	}

	// ---------- the benchmark papers (pure) ----------

	function allFromWarning(database) {
		return `納入研究都是從 ${database} 匯入的：拿它們驗證，回收率一定是 100%，看不出漏了什麼。請勾選你在檢索前就知道該被找到的文獻（例如指導教授給的、引文追蹤或其他資料庫找到的）。`;
	}

	/**
	 * The 來源/ values of each record together with those of its 「找重複」 group (screening.findDuplicates, or
	 * opts.groups): a study whose PubMed copy was tagged 篩選/重複 was still imported from PubMed. Map id → [source].
	 */
	function groupSources(list, cfg, groups) {
		let out = new Map();
		let own = r => screening.readState(r.tags || [], cfg).sources;
		if (!groups) {
			let ids = list.map(r => r.id);
			if (ids.some(id => id === undefined || id === null) || new Set(ids).size !== ids.length) return out;
			try {
				groups = screening.findDuplicates(list, cfg);
			}
			catch (e) {
				return out;
			}
		}
		for (let g of groups || []) {
			let members = [g.keep, ...(g.duplicates || [])].filter(Boolean);
			let sources = [...new Set(members.flatMap(own))];
			for (let m of members) out.set(m.id, sources);
		}
		return out;
	}

	/**
	 * The collection's records as benchmark rows (duplicates 篩選/重複 left out): { ref, citation, title, pmid, doi,
	 * included (full-text 納入), sources (its 「找重複」 group's too), fromDatabase (a 來源/ tag for that database),
	 * checked }. checked = included and not imported from that database; one without a PMID is checked too, so it is
	 * listed under 無法自動驗證 (or found by DOI) instead of quietly left out. warning: there are included records,
	 * all from that database. Included rows first.
	 */
	function pickDefaults(records, cfg, opts = {}) {
		let database = opts.database || DATABASE;
		let same = opts.same || defaultSame;
		let list = records || [];
		let grouped = groupSources(list, cfg, opts.groups);
		let rows = [];
		for (let r of list) {
			let state = screening.readState(r.tags || [], cfg);
			if (state.duplicate) continue;
			let pmid = screening.pmidOf(r);
			let included = state.ft === "include";
			let sources = grouped.get(r.id) || state.sources;
			let fromDatabase = sources.some(s => same(s, database));
			rows.push({
				ref: text(r.ref) || (r.libraryID !== undefined && r.key ? `${r.libraryID}/${r.key}` : text(r.key || r.id)),
				citation: text(r.citation) || fallbackCitation(r),
				title: text(r.title),
				pmid,
				doi: screening.normalizeDOI(r.doi),
				included,
				sources: sources.slice(),
				fromDatabase,
				checked: included && !fromDatabase,
			});
		}
		rows.sort((a, b) => b.included - a.included);
		let inc = rows.filter(r => r.included);
		let warning = inc.length && inc.every(r => r.fromDatabase) ? allFromWarning(database) : "";
		return { rows, warning };
	}

	// ---------- PubMed terms and the result (pure) ----------

	/** The benchmark ESearch term: (<query>) AND (<pmid>[uid] OR …). The caller splits the PMIDs into batches of BATCH. */
	function benchmarkTerm(query, pmids) {
		let ids = (pmids || []).map(String).filter(p => /^\d+$/.test(p));
		if (!ids.length) throw new Error("沒有 PMID 可以驗證");
		return `(${text(query)}) AND (${ids.map(p => `${p}[uid]`).join(" OR ")})`;
	}

	/** A DOI lookup term: "<doi>"[aid]; "" for something that is not a DOI. */
	function doiTerm(doi) {
		let d = screening.normalizeDOI(doi);
		return d ? `"${d}"[aid]` : "";
	}

	/**
	 * The rows split by what PubMed found: { found, missed, unverifiable (no PMID), total (rows with a PMID), headline }.
	 * 「找回 7/9」; with nothing to check 「沒有可以自動驗證的基準文獻」 (never 「找回 0/0」).
	 */
	function recallResult(rows, foundIds) {
		let ids = new Set([...(foundIds || [])].map(String));
		let found = [];
		let missed = [];
		let unverifiable = [];
		for (let r of rows || []) {
			if (!r.pmid) unverifiable.push(r);
			else if (ids.has(String(r.pmid))) found.push(r);
			else missed.push(r);
		}
		let total = found.length + missed.length;
		return { found, missed, unverifiable, total, headline: total ? `找回 ${found.length}/${total}` : NO_BENCHMARK };
	}

	// A query or a term with quotes, field tags, truncation and extra spaces removed, lower case
	function termText(s) {
		return String(s || "").normalize("NFKC").toLowerCase()
			.replace(/\[[^\]]*\]/g, " ").replace(/["“”]/g, " ").replace(/\*/g, "").replace(/\s+/g, " ").trim();
	}

	function escapeRE(s) {
		return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	}

	/** Whether a (MeSH) term is in the query as a whole phrase, or PubMed's translation searched it as "<term>"[MeSH Terms]. */
	function termInQuery(term, query, translation) {
		let t = termText(term);
		if (!t) return false;
		let re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRE(t)}(?:$|[^\\p{L}\\p{N}])`, "u");
		if (re.test(termText(query))) return true;
		let tr = String(translation || "").normalize("NFKC").toLowerCase();
		return tr.includes(`"${String(term).normalize("NFKC").toLowerCase().trim()}"[mesh terms]`);
	}

	/** The missed rows with their MeSH from EFetch (topic-bot parseEFetch records), each marked in the query or not. */
	function missedTerms(missed, efetch, query, translation) {
		let byPMID = new Map((efetch || []).map(r => [String(r.pmid), r]));
		return (missed || []).map((row) => {
			let rec = byPMID.get(String(row.pmid));
			let terms = [...new Set(((rec && rec.mesh) || []).map(text).filter(Boolean))];
			return Object.assign({}, row, { mesh: terms.map(term => ({ term, inQuery: termInQuery(term, query, translation) })) });
		});
	}

	// MEDLINE check tags (who was studied, not the topic): almost every paper has some, so they stay out of the tally
	const CHECK_TAGS = new Set(["humans", "animals", "male", "female", "infant", "infant, newborn", "child", "child, preschool",
		"adolescent", "young adult", "adult", "middle aged", "aged", "aged, 80 and over"]);

	/** MeSH of the missed papers that the query lacks (check tags left out): [{ term, papers }], most papers first, at most 12. */
	function meshTally(missed) {
		let counts = new Map();
		for (let row of missed || []) {
			let terms = (row.mesh || []).filter(m => !m.inQuery && !CHECK_TAGS.has(text(m.term).normalize("NFKC").toLowerCase())).map(m => m.term);
			for (let term of new Set(terms)) counts.set(term, (counts.get(term) || 0) + 1);
		}
		return [...counts].map(([term, papers]) => ({ term, papers }))
			.sort((a, b) => b.papers - a.papers || a.term.localeCompare(b.term)).slice(0, MAX_TALLY);
	}

	// ---------- the run (pure) ----------

	function normalizeRow(r) {
		let x = r && typeof r === "object" ? r : {};
		return {
			ref: text(x.ref), citation: text(x.citation), title: text(x.title), pmid: /^\d+$/.test(text(x.pmid)) ? text(x.pmid) : "",
			viaDOI: !!x.viaDOI, found: x.found === true ? true : x.found === false ? false : null,
		};
	}

	function count(v) {
		let n = Math.floor(Number(v));
		return Number.isFinite(n) && n >= 0 ? n : 0;
	}

	/** One stored run with every field coerced. Never throws. */
	function normalizeRun(raw) {
		let r = raw && typeof raw === "object" ? raw : {};
		let source = r.source && typeof r.source === "object" ? r.source : {};
		let run = {
			id: text(r.id) || "v" + Date.now().toString(36),
			at: text(r.at),
			date: text(r.date) || text(r.at).slice(0, 10),
			source: { kind: ["log", "bot", "watch", "pasted"].includes(source.kind) ? source.kind : "pasted", label: text(source.label) || PASTED_LABEL },
			query: text(r.query),
			count: r.count === null || r.count === undefined ? null : count(r.count),
			found: count(r.found),
			total: count(r.total),
			unverifiable: count(r.unverifiable),
		};
		if (r.translation !== undefined) run.translation = text(r.translation);
		if (Array.isArray(r.benchmark)) run.benchmark = r.benchmark.map(normalizeRow);
		if (Array.isArray(r.missed)) {
			run.missed = r.missed.map(m => Object.assign(normalizeRow(m), {
				mesh: (Array.isArray(m && m.mesh) ? m.mesh : []).filter(x => x && text(x.term)).map(x => ({ term: text(x.term), inQuery: !!x.inQuery })),
			}));
		}
		if (r.requests !== undefined) run.requests = count(r.requests);
		return run;
	}

	/** Newest first, at most MAX_RUNS; only the newest keeps its papers and PubMed's translation. */
	function keepRuns(runs) {
		return (runs || []).slice(0, MAX_RUNS).map(normalizeRun).map((r, i) => {
			if (i === 0) return r;
			let { id, at, date, source, query, count: n, found, total, unverifiable } = r;
			return { id, at, date, source, query, count: n, found, total, unverifiable };
		});
	}

	function recallHeadline(run) {
		return run.total ? `找回 ${run.found}/${run.total}` : NO_BENCHMARK;
	}

	function countsSentence(run) {
		let missed = run.total - run.found;
		let n = run.total + run.unverifiable;
		return run.unverifiable
			? `基準文獻 ${n} 篇：找回 ${run.found}、漏掉 ${missed}；${run.unverifiable} 篇沒有 PMID，無法自動驗證（列在下面${run.total ? `，沒有算進 /${run.total}` : ""}）。`
			: `基準文獻 ${n} 篇：找回 ${run.found}、漏掉 ${missed}。`;
	}

	function missedLines(run) {
		return (run.missed || []).map((m) => {
			let head = `[${mdText(m.citation || m.title || "PMID " + m.pmid)}（PMID ${m.pmid}）](${pubmedURL(m.pmid)})`;
			let mesh = (m.mesh || []).map(x => `${mdText(x.term)}（檢索式裡${x.inQuery ? "有" : "沒有"}）`).join("、");
			return `- ${head}${mesh ? `：${mesh}` : "：（沒有 MeSH：可能還沒編索引，或這篇不在 MEDLINE）"}`;
		});
	}

	function tallyLines(run) {
		let tally = meshTally(run.missed || []);
		if (!tally.length) return [];
		return [`漏掉的文獻有、但檢索式沒有的 MeSH：${tally.map(t => `${mdText(t.term)}（${t.papers} 篇）`).join("、")}`, QUESTION];
	}

	function unverifiableRows(run) {
		return (run.benchmark || []).filter(b => !b.pmid);
	}

	/**
	 * The result as Markdown: 「## 基準文獻回收率（<date>）」 (plain) or a 看板 block with the rest folded. opts.link: the
	 * validation note (vault-relative, no .md), mentioned at the end when given.
	 */
	function recallMarkdown(run, opts = {}) {
		run = normalizeRun(run);
		let unverifiable = unverifiableRows(run);
		let missedList = missedLines(run);
		let tally = tallyLines(run);
		let countLine = run.count === null ? "" : `這個檢索式在 PubMed 目前有 ${run.count} 筆。`;
		let sourceLine = `檢索式來源：${run.source.label}`;
		let unverifiableMd = [UNVERIFIABLE_HINT, ...unverifiable.map(b => `- ${mdText(b.citation || b.title)}`)].join("\n");
		let translation = run.translation ? run.translation : "（PubMed 沒有回傳解讀）";
		let linkLine = opts.link ? `歷次紀錄：[[${opts.link}]]` : "";
		if (opts.layout === "board") {
			let next = [missedList.length ? missedList.join("\n") : "沒有漏掉的基準文獻。", ...tally].join("\n\n");
			let parts = [
				core.boardBlock("基準文獻回收率", [
					core.kpiCard("找回", run.total ? `${run.found}/${run.total}` : "—", run.total ? `PubMed · ${run.date}` : NO_BENCHMARK),
					core.kpiCard("無法自動驗證", `${run.unverifiable} 篇`, "沒有 PMID"),
					core.plainCard("zm-next|wide", "漏掉的文獻", next),
				]),
				core.hardLines([countsSentence(run), countLine]).join("\n"),
				core.foldBlock("檢索式", [sourceLine, fence(run.query)].join("\n\n")),
			];
			if (unverifiable.length) parts.push(core.foldBlock(`無法自動驗證（${unverifiable.length} 篇）`, unverifiableMd));
			parts.push(core.foldBlock("PubMed 怎麼解讀這個檢索式", translation), CAVEAT, linkLine);
			return parts.filter(Boolean).join("\n\n");
		}
		let parts = [
			`## 基準文獻回收率（${run.date}）`,
			`**${recallHeadline(run)}**（PubMed）`,
			core.hardLines([countsSentence(run), countLine, sourceLine]).join("\n"),
			fence(run.query),
			"### 漏掉的文獻",
			missedList.length ? missedList.join("\n") : "沒有漏掉的基準文獻。",
			...tally,
		];
		if (unverifiable.length) parts.push("### 無法自動驗證", unverifiableMd);
		parts.push(["> [!note]- PubMed 怎麼解讀這個檢索式", ...translation.split("\n").map(l => `> ${l}`)].join("\n"), CAVEAT, linkLine);
		return parts.filter(Boolean).join("\n\n");
	}

	/** The runs as a table, newest first. */
	function historyTable(runs) {
		let rows = (runs || []).map(normalizeRun).map(r => `| ${[r.date, r.source.label, r.total ? `${r.found}/${r.total}` : "—", r.unverifiable].map(cell).join(" | ")} |`);
		return ["| 日期 | 檢索式來源 | 找回 | 無法自動驗證 |", "|---|---|---:|---:|", ...rows].join("\n");
	}

	// ---------- the database overlap (pure) ----------

	/**
	 * Raw overlap: each duplicate group (and each record outside a group) is one study, found by the union of its
	 * records' 來源/ values. { studies, databases: [{ name, records, studies, unique }], pairs: [[a, b, n]] }; pairs
	 * only between named databases (not 「未標示來源」).
	 */
	function overlapTable(records, groups, cfg) {
		let list = records || [];
		let byID = new Map(list.map(r => [r.id, r]));
		let grouped = new Set();
		let studies = [];
		for (let g of groups || screening.findDuplicates(list, cfg)) {
			let members = [g.keep, ...(g.duplicates || [])].filter(Boolean).map(r => byID.get(r.id) || r);
			for (let r of members) grouped.add(r.id);
			studies.push(members);
		}
		for (let r of list) {
			if (!grouped.has(r.id)) studies.push([r]);
		}
		let sourcesOf = r => {
			let s = screening.readState(r.tags || [], cfg).sources;
			return s.length ? s : [NO_SOURCE];
		};
		let db = new Map();
		let entry = name => {
			if (!db.has(name)) db.set(name, { name, records: 0, studies: 0, unique: 0 });
			return db.get(name);
		};
		for (let r of list) {
			for (let s of sourcesOf(r)) entry(s).records++;
		}
		let pairs = new Map();
		for (let members of studies) {
			let names = [...new Set(members.flatMap(sourcesOf))];
			for (let n of names) entry(n).studies++;
			if (names.length === 1) entry(names[0]).unique++;
			let named = names.filter(n => n !== NO_SOURCE).sort((a, b) => a.localeCompare(b));
			for (let i = 0; i < named.length; i++) {
				for (let j = i + 1; j < named.length; j++) {
					let key = `${named[i]}\u0000${named[j]}`;
					pairs.set(key, (pairs.get(key) || 0) + 1);
				}
			}
		}
		let databases = [...db.values()].sort((a, b) => (a.name === NO_SOURCE) - (b.name === NO_SOURCE) || b.studies - a.studies || a.name.localeCompare(b.name));
		let named = databases.filter(d => d.name !== NO_SOURCE).map(d => d.name);
		let out = [];
		for (let i = 0; i < named.length; i++) {
			for (let j = i + 1; j < named.length; j++) {
				let [a, b] = [named[i], named[j]].sort((x, y) => x.localeCompare(y));
				out.push([named[i], named[j], pairs.get(`${a}\u0000${b}`) || 0]);
			}
		}
		return { studies: studies.length, databases, pairs: out };
	}

	/** 「## 資料庫重疊（原始數字）」 with the per-database and pairwise tables; "" with fewer than 2 named databases. */
	function overlapMarkdown(o, opts = {}) {
		if (!o || o.databases.filter(d => d.name !== NO_SOURCE).length < 2) return "";
		let rows = o.databases.map(d => `| ${[d.name, d.records, d.studies, d.unique].map(cell).join(" | ")} |`);
		let parts = [
			opts.heading === false ? "" : "## 資料庫重疊（原始數字）",
			OVERLAP_LEAD,
			["| 資料庫 | 匯入筆數 | 研究數 | 只有這個資料庫有 |", "|---|---:|---:|---:|", ...rows].join("\n"),
			["| 資料庫 | 資料庫 | 兩個都有 |", "|---|---|---:|", ...o.pairs.map(([a, b, n]) => `| ${[a, b, n].map(cell).join(" | ")} |`)].join("\n"),
			`合併後共 ${o.studies} 篇研究。`,
		];
		return parts.filter(Boolean).join("\n\n");
	}

	// ---------- the note (pure) ----------

	/** The hidden data block; `%` is written as \u0025 so `%%` can't appear inside. */
	function encodeRuns(runs) {
		return `${DATA_START}\n${JSON.stringify({ v: 1, runs: runs || [] }).replace(/%/g, "\\u0025")}\n%%`;
	}

	/** The runs stored in a note, newest first; [] without a block or with a broken one. Never throws. */
	function decodeRuns(textValue) {
		try {
			let m = DATA_RE.exec(String(textValue || ""));
			if (!m) return [];
			let data = JSON.parse(m[1]);
			return data && Array.isArray(data.runs) ? data.runs.map(normalizeRun) : [];
		}
		catch (e) {
			return [];
		}
	}

	/**
	 * The whole validation note. runs: newest first (kept to MAX_RUNS, details on the newest only). meta: { name, path,
	 * collectionKey, uri, layout, generatedAt, overlap (overlapTable), chaseLink (vault-relative, no .md) }.
	 */
	function buildValidationNote(existing, runs, meta = {}) {
		let list = keepRuns(runs);
		let latest = list[0] || null;
		let board = meta.layout === "board";
		let date = String(meta.generatedAt || "").slice(0, 10);
		let parts = [board ? core.metaFold(`🔎 檢索驗證 · ${meta.name || ""} · ${date}`, [META_LINE]) : `> [!info] ${META_LINE}`];
		if (latest) parts.push(recallMarkdown(latest, { layout: board ? "board" : "plain" }));
		if (list.length) parts.push(core.foldBlock(`歷次紀錄（${list.length} 次）`, historyTable(list)));
		let overlap = overlapMarkdown(meta.overlap, { heading: false });
		if (overlap) parts.push(core.foldBlock("資料庫重疊（原始數字）", overlap));
		if (meta.chaseLink) parts.push(`引文追蹤輪次：[[${meta.chaseLink}]]`);
		parts.push(encodeRuns(list));
		let fm = {
			title: `${meta.name}：檢索驗證`,
			type: "search-validation",
			zotero_collection: meta.collectionKey || "",
			collection_path: meta.path || meta.name || "",
			zotero: meta.uri || "",
			benchmark_found: latest ? latest.found : "",
			benchmark_total: latest ? latest.total : "",
			benchmark_unverifiable: latest ? latest.unverifiable : "",
			benchmark_date: latest ? latest.date : "",
			last_generated: meta.generatedAt || "",
		};
		return screening.buildReviewNote(existing, fm, fm.title, parts.join("\n\n"), ["檢索驗證"], { layout: meta.layout || "plain" });
	}

	// ---------- Zotero ----------

	// Test hooks: dialog (replaces the form: info → choice | null), copy, now
	let runtime = {
		dialog: null,
		copy: null,
		now: () => new Date(),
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

	function featureOff() {
		ZB().main.notifyFeatureOff(FEATURE);
		return null;
	}

	function notify(message) {
		ZB().main.notify(TITLE, message);
	}

	function collectionKey(collection) {
		return `${ZB().adapter.libraryInfo(collection.libraryID).path}/collections/${collection.key}`;
	}

	function collectionPath(collection) {
		try {
			return ZB().adapter.collectionPath(collection) || collection.name;
		}
		catch (e) {
			return collection.name;
		}
	}

	/**
	 * The collection's saved queries (any database): the 檢索日誌's formal searches when that feature is on, the topic
	 * bot's query, and the PubMed watches that import into this collection. Works with every switch; never throws.
	 */
	async function savedQueries(collection) {
		let log = null;
		let bot = null;
		let watches = [];
		try {
			let sl = searchLog();
			if (sl && sl.summaryFor) log = await sl.summaryFor(collection);
		}
		catch (e) {
			Zotero.logError(e);
		}
		try {
			let tb = (ZB() && ZB().topicBot) || topicBot;
			if (collection && tb && tb.botFor) bot = tb.botFor(collection);
		}
		catch (e) {
			Zotero.logError(e);
		}
		try {
			if (collection) {
				let path = collectionPath(collection);
				// "A / B" and "A/B" are the same collection (pubmed-watch splits the path the same way)
				let norm = p => String(p || "").split("/").map(x => x.trim()).filter(Boolean).join("/");
				watches = pubmedWatch.readWatches().watches.filter(w => norm(w.collection) === norm(path));
			}
		}
		catch (e) {
			Zotero.logError(e);
		}
		try {
			return queryChoices({ log: log && log.entries, bot, watches });
		}
		catch (e) {
			Zotero.logError(e);
			return [];
		}
	}

	function logFolderParts(settings) {
		let sl = searchLog();
		if (sl && sl.logFolderParts) return sl.logFolderParts(settings);
		return [...core.vaultFolder(settings, "reviews"), LOG_FOLDER];
	}

	/** The validation note: <name> 檢索驗證.md, or <name> (<KEY>) 檢索驗證.md when the first belongs to another collection. */
	async function notePath(settings, collection) {
		let dirParts = logFolderParts(settings);
		let dir = PathUtils.join(settings.vaultPath, ...dirParts);
		let key = collectionKey(collection);
		let base = core.sanitizeFilename(collection.name);
		let target = null;
		for (let name of [base + NOTE_SUFFIX, `${base} (${collection.key})${NOTE_SUFFIX}`]) {
			let path = PathUtils.join(dir, name + ".md");
			let existing = (await IOUtils.exists(path)) ? await IOUtils.readUTF8(path) : null;
			let owner = existing === null ? "" : core.frontmatterScalar(core.splitFrontmatter(existing).frontmatter || "", "zotero_collection");
			target = { dir, dirParts, name, path, existing, rel: [...dirParts, name].join("/") };
			if (existing === null || owner === key || !existing.trim()) break;
		}
		return target;
	}

	/** The collection's records (screening.itemRecord) with a short citation and a ref. */
	function collectionRecords(collection) {
		let items = ZB().adapter.itemsInCollection(collection, true);
		return items.filter(i => i.isRegularItem() && !i.deleted).map((item) => {
			let r = screening.itemRecord(item);
			let citation = "";
			try {
				citation = ZB().synthesis.shortCitation({ creators: r.creators, title: r.title, year: screening.yearOf(r) });
			}
			catch (e) {}
			return Object.assign(r, { ref: `${item.libraryID}/${item.key}`, citation: citation || fallbackCitation(r) });
		});
	}

	async function fetchText(url, ctx) {
		for (let attempt = 0; ; attempt++) {
			await ctx.throttle.wait();
			ctx.requests.push(url);
			let res = await pubmedWatch.runtime.fetch(url, { method: "GET" });
			let body = await res.text();
			if (res.status === 429 && attempt < 2) {
				await pubmedWatch.runtime.sleep(1000 * (attempt + 1));
				continue;
			}
			if (!res.ok) throw new Error(`PubMed 連線失敗（HTTP ${res.status}）`);
			return body;
		}
	}

	/**
	 * Validate: the query alone (count and translation), DOI lookups for rows without a PMID (when asked, at most 30),
	 * the benchmark ESearch in batches, EFetch of the missed papers' MeSH. choice: { query, source: { kind, label },
	 * rows (the checked benchmark rows), lookupDOI }. A query PubMed refuses throws (the dialog shows it).
	 */
	async function run(collection, choice) {
		let query = text(choice && choice.query);
		if (!query) throw new Error("請先貼上 PubMed 檢索式");
		let ncbi = await pubmedWatch.ncbiSettings();
		let ctx = { ncbi, throttle: pubmedWatch.createThrottle(ncbi.apiKey ? 10 : 3, { sleep: pubmedWatch.runtime.sleep }), requests: [] };
		let search = term => pubmedWatch.getJSON(pubmedWatch.esearchURL(term.term, { retmax: term.retmax }, ncbi), ctx).then(pubmedWatch.parseESearch);
		let alone = await search({ term: query, retmax: 0 });
		let rows = (choice.rows || []).map(r => ({ ref: text(r.ref), citation: text(r.citation), title: text(r.title), pmid: text(r.pmid), doi: text(r.doi), viaDOI: false }));
		if (choice.lookupDOI) {
			for (let r of rows.filter(x => !x.pmid && doiTerm(x.doi)).slice(0, MAX_DOI_LOOKUPS)) {
				try {
					let hit = await search({ term: doiTerm(r.doi), retmax: 2 });
					if (hit.count === 1 && hit.ids[0]) Object.assign(r, { pmid: hit.ids[0], viaDOI: true });
				}
				catch (e) {
					Zotero.logError(e);
				}
			}
		}
		let pmids = [...new Set(rows.map(r => r.pmid).filter(Boolean))];
		let found = new Set();
		// PubMed drops words it can't find and searches the rest: a query that finds nothing alone would be dropped
		// whole from (<query>) AND (<pmid>[uid] …) and "find" every benchmark paper. Nothing it finds alone, nothing found.
		if (!alone.count) pmids = [];
		for (let batch of chunk(pmids, BATCH)) {
			for (let id of (await search({ term: benchmarkTerm(query, batch), retmax: batch.length })).ids) found.add(id);
		}
		let result = recallResult(rows, found);
		let records = [];
		let missedIDs = result.missed.map(r => r.pmid);
		try {
			for (let ids of chunk(missedIDs, EFETCH_CHUNK)) {
				let url = pubmedWatch.eutilsURL("efetch", { db: "pubmed", id: ids.join(","), retmode: "xml" }, ncbi);
				records.push(...topicBot.parseEFetch(await fetchText(url, ctx)));
			}
		}
		catch (e) {
			// The MeSH are extra: the recall stands without them
			Zotero.logError(e);
		}
		let now = runtime.now();
		let mark = r => Object.assign(normalizeRow(r), { found: r.pmid ? found.has(r.pmid) : null });
		return normalizeRun({
			id: "v" + now.getTime().toString(36),
			at: now.toISOString(),
			date: localDate(now),
			source: choice.source || { kind: "pasted", label: PASTED_LABEL },
			query,
			count: alone.count,
			translation: alone.translation,
			benchmark: rows.map(mark),
			found: result.found.length,
			total: result.total,
			unverifiable: result.unverifiable.length,
			missed: missedTerms(result.missed, records, query, alone.translation).map(m => Object.assign(mark(m), { mesh: m.mesh })),
			requests: ctx.requests.length,
		});
	}

	async function readSettings() {
		try {
			return await ZB().main.readSettings();
		}
		catch (e) {
			return null;
		}
	}

	/** Write the run into the collection's validation note; the vault-relative path, or "" without a vault. */
	async function writeNote(collection, result, records) {
		let settings = await readSettings();
		if (!settings || !settings.vaultPath) return "";
		let target = await notePath(settings, collection);
		let runs = [result, ...decodeRuns(target.existing || "")];
		let cfg = screening.config();
		let overlap = null;
		try {
			overlap = overlapTable(records, screening.findDuplicates(records, cfg), cfg);
		}
		catch (e) {
			Zotero.logError(e);
		}
		let chaseLink = "";
		try {
			let chase = ZB().citationChase;
			let note = chase && chase.notePath ? await chase.notePath(settings, collection) : null;
			if (note && note.existing !== null) chaseLink = [...note.dirParts, note.name].join("/");
		}
		catch (e) {
			Zotero.logError(e);
		}
		let lib = ZB().adapter.libraryInfo(collection.libraryID);
		let textValue = buildValidationNote(target.existing, runs, {
			name: collection.name, path: collectionPath(collection), collectionKey: collectionKey(collection),
			uri: `zotero://select/${lib.path}/collections/${collection.key}`, layout: core.layoutPref(),
			generatedAt: runtime.now().toISOString(), overlap, chaseLink,
		});
		await ZB().main.makeNotesDir(target.dir);
		if (textValue !== target.existing) await IOUtils.writeUTF8(target.path, textValue);
		return target.rel;
	}

	/** Run and store: { run, path, markdown } or { error } (a PubMed error, as the dialog says it). */
	async function validate(collection, choice, records) {
		let result;
		try {
			result = await run(collection, choice);
		}
		catch (e) {
			// Only what PubMed said about the query (parseESearch's 「PubMed：」/「PubMed 檢索式有誤：」) is a refusal;
			// a connection failure or a network error is shown as what it is
			let message = String((e && e.message) || e);
			let refused = /^PubMed(?: 檢索式有誤)?：([\s\S]*)$/.exec(message);
			return { error: refused ? `PubMed 不接受這個檢索式：${refused[1]}` : /^PubMed|^請先/.test(message) ? message : `PubMed 連線失敗：${message}` };
		}
		let path = "";
		try {
			path = await writeNote(collection, result, records);
		}
		catch (e) {
			Zotero.logError(e);
		}
		return { run: result, path, markdown: recallMarkdown(result, { layout: "plain" }) };
	}

	function copyMarkdown(runValue) {
		let md = recallMarkdown(runValue, { layout: "plain" });
		if (runtime.copy) return runtime.copy(md);
		Zotero.Utilities.Internal.copyTextToClipboard(md);
		return true;
	}

	// ---------- the dialog ----------

	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const DIALOG_STYLE = "width: min(720px, 94vw); max-height: 90vh; overflow: auto; padding: 16px 18px; border: 1px solid rgba(128,128,128,0.5); border-radius: 8px; background: Canvas; color: CanvasText; font: message-box;";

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

	/** What the form needs: the PubMed queries, the benchmark rows and the DOI option. */
	async function formInfo(collection) {
		let records = collectionRecords(collection);
		let same = (a, b) => defaultSame(a, b);
		let choices = (await savedQueries(collection)).filter(c => same(c.database, DATABASE));
		let picked = pickDefaults(records, screening.config(), { database: DATABASE, same });
		return { collection, name: collection.name, choices, rows: picked.rows, warning: picked.warning, lookupDOI: pref("searchValidation.lookupDOI") !== false, records };
	}

	/**
	 * The form (§ the query, the benchmark papers, the DOI option): resolves { query, source, rows (checked), lookupDOI }
	 * or null. `last`: the previous choice (再驗證一次 keeps it). Draws into `body` of an open dialog.
	 */
	function renderForm(d, body, info, last, error, done) {
		let { el } = d;
		body.replaceChildren();
		let label = (t, hint) => {
			let box = el("div", "margin-top: 10px;");
			box.append(el("div", "font-weight: 600;", t));
			if (hint) box.append(el("div", "opacity: 0.75; font-size: 0.92em; margin: 1px 0 3px;", hint));
			return box;
		};
		// 1. The query
		let select = el("select", "font: inherit; max-width: 100%;");
		let options = [...info.choices.map((c, i) => [String(i), c.label]), ["pasted", "自己貼上…"]];
		for (let [v, t] of options) {
			let o = el("option", "", t);
			o.setAttribute("value", v);
			select.append(o);
		}
		select.setAttribute("aria-label", "要驗證的 PubMed 檢索式");
		let area = el("textarea", "width: 100%; box-sizing: border-box; font: inherit; resize: vertical;");
		area.setAttribute("rows", "4");
		area.setAttribute("aria-label", "檢索式");
		let pick = () => (select.value === "pasted" ? null : info.choices[Number(select.value)]);
		if (last) {
			let at = last.source && last.source.kind !== "pasted" ? info.choices.findIndex(c => c.label === last.sourceLabel) : -1;
			select.value = at >= 0 ? String(at) : "pasted";
			area.value = last.query;
		}
		else {
			select.value = info.choices.length ? "0" : "pasted";
			area.value = info.choices.length ? info.choices[0].query : "";
		}
		select.addEventListener("change", () => {
			let c = pick();
			area.value = c ? c.query : "";
			update();
		});
		let queryBox = label("要驗證的 PubMed 檢索式", info.choices.length ? "這裡改的只用在這次驗證，不會改你存的檢索式。"
			: "還沒有存下的 PubMed 檢索式（檢索日誌、主題搜尋機器人或 PubMed 追蹤）；把你在 PubMed 用的檢索式貼在這裡。");
		body.append(queryBox, select, area);
		// 2. The benchmark papers
		body.append(label("基準文獻", "預設勾選：全文納入，而且不是從這個資料庫匯入的（例如引文追蹤、其他資料庫或指導教授給的；「找重複」配成一組的，只要其中一筆是從這個資料庫匯入就不勾）。沒有 PMID 的會列在「無法自動驗證」，不算進分母。用這個檢索式自己找到的文獻來驗證，回收率一定是 100%。"));
		if (info.warning) {
			let w = el("div", "margin: 4px 0; font-weight: 600;", `⚠️ ${info.warning}`);
			w.setAttribute("role", "note");
			body.append(w);
		}
		let checks = [];
		let lastRefs = last ? new Set(last.rows.map(r => r.ref)) : null;
		let list = el("div", "max-height: 40vh; overflow: auto; border: 1px solid rgba(128,128,128,0.35); border-radius: 6px; padding: 4px 8px;");
		if (!info.rows.length) list.append(el("div", "opacity: 0.75;", "這個分類沒有文獻。"));
		for (let r of info.rows) {
			let row = el("label", "display: flex; gap: 6px; align-items: baseline; margin: 2px 0;");
			let box = el("input");
			box.setAttribute("type", "checkbox");
			box.checked = lastRefs ? lastRefs.has(r.ref) : r.checked;
			box.addEventListener("change", () => update());
			checks.push([box, r]);
			let badges = [r.included ? "全文納入" : "", ...r.sources].filter(Boolean).map(b => `［${b}］`).join("");
			row.append(box, el("span", "", `${r.citation}　${r.pmid ? `PMID ${r.pmid}` : "沒有 PMID"}${badges ? `　${badges}` : ""}`));
			if (r.title) row.setAttribute("title", r.title);
			list.append(row);
		}
		let tools = el("div", "display: flex; gap: 8px; margin: 6px 0;");
		let allIncluded = el("button", "", "勾選全部全文納入");
		allIncluded.setAttribute("type", "button");
		allIncluded.addEventListener("click", () => {
			for (let [box, r] of checks) {
				if (r.included) box.checked = true;
			}
			update();
		});
		let none = el("button", "", "全部取消");
		none.setAttribute("type", "button");
		none.addEventListener("click", () => {
			for (let [box] of checks) box.checked = false;
			update();
		});
		tools.append(allIncluded, none);
		body.append(list, tools);
		// 3. The DOI option
		let doiRow = el("label", "display: flex; gap: 6px; align-items: baseline; margin-top: 6px;");
		let doi = el("input");
		doi.setAttribute("type", "checkbox");
		doi.checked = last ? !!last.lookupDOI : !!info.lookupDOI;
		doiRow.append(doi, el("span", "", "沒有 PMID 的，先用 DOI 到 PubMed 找一次"));
		body.append(doiRow);
		let alert = el("div", "font-weight: 600; margin-top: 8px;", error ? `⚠️ ${error}` : "");
		alert.setAttribute("role", "alert");
		// 4. The buttons
		let buttons = el("div", "display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px;");
		let cancel = el("button", "", "取消");
		cancel.setAttribute("type", "button");
		cancel.addEventListener("click", () => done(null));
		let start = el("button", "font-weight: 600;", "開始驗證");
		start.setAttribute("type", "button");
		let chosen = () => checks.filter(([box]) => box.checked).map(([, r]) => r);
		function update() {
			start.disabled = !area.value.trim() || !chosen().length;
		}
		start.addEventListener("click", () => {
			if (start.disabled) return;
			let c = pick();
			let edited = c && squash(c.query) !== squash(area.value);
			let source = c ? { kind: c.kind, label: edited ? `${c.label}（這次改過）` : c.label } : { kind: "pasted", label: PASTED_LABEL };
			done({ query: area.value.trim(), source, sourceLabel: c ? c.label : "", rows: chosen(), lookupDOI: doi.checked });
		});
		update();
		buttons.append(cancel, start);
		body.append(alert, buttons);
	}

	/** The result view (same dialog): the headline, the counts, the missed papers and their MeSH, the translation. */
	function renderResult(d, body, result, actions) {
		let { el } = d;
		let r = result.run;
		body.replaceChildren();
		body.append(el("div", "font-size: 1.6em; font-weight: 700; margin: 8px 0 4px;", recallHeadline(r)));
		body.append(el("div", "", countsSentence(r)));
		if (r.count !== null) body.append(el("div", "", `這個檢索式在 PubMed 目前有 ${r.count} 筆。`));
		body.append(el("div", "font-weight: 600; margin-top: 10px;", "漏掉的文獻"));
		if (!(r.missed || []).length) body.append(el("div", "opacity: 0.75;", "沒有漏掉的基準文獻。"));
		for (let m of r.missed || []) {
			let row = el("div", "margin: 3px 0;");
			let a = el("a", "", `${m.citation || m.title}（PMID ${m.pmid}）`);
			a.setAttribute("href", pubmedURL(m.pmid));
			a.addEventListener("click", (e) => {
				e.preventDefault();
				try {
					Zotero.launchURL(pubmedURL(m.pmid));
				}
				catch (err) {
					Zotero.logError(err);
				}
			});
			row.append(a);
			let mesh = (m.mesh || []).map(x => `${x.term}（檢索式裡${x.inQuery ? "有" : "沒有"}）`).join("、");
			row.append(el("div", "opacity: 0.85; font-size: 0.92em;", mesh || "（沒有 MeSH：可能還沒編索引，或這篇不在 MEDLINE）"));
			body.append(row);
		}
		let tally = meshTally(r.missed || []);
		if (tally.length) {
			body.append(el("div", "margin-top: 8px;", `漏掉的文獻有、但檢索式沒有的 MeSH：${tally.map(t => `${t.term}（${t.papers} 篇）`).join("、")}`));
			body.append(el("div", "font-weight: 600;", QUESTION));
		}
		let unverifiable = unverifiableRows(r);
		if (unverifiable.length) {
			body.append(el("div", "font-weight: 600; margin-top: 10px;", "無法自動驗證"));
			body.append(el("div", "opacity: 0.8;", UNVERIFIABLE_HINT));
			for (let b of unverifiable) body.append(el("div", "", `・${b.citation || b.title}`));
		}
		let details = el("details", "margin-top: 10px;");
		details.append(el("summary", "", "PubMed 怎麼解讀這個檢索式"), el("div", "font-family: monospace; white-space: pre-wrap; font-size: 0.9em;", r.translation || "（PubMed 沒有回傳解讀）"));
		body.append(details);
		body.append(el("div", "opacity: 0.8; margin-top: 8px;", CAVEAT));
		let status = el("div", "margin-top: 8px;", result.path ? `已存到 ${result.path}.md` : "");
		status.setAttribute("role", "status");
		body.append(status);
		let buttons = el("div", "display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px;");
		let button = (t, fn, bold) => {
			let b = el("button", bold ? "font-weight: 600;" : "", t);
			b.setAttribute("type", "button");
			b.addEventListener("click", fn);
			return b;
		};
		buttons.append(
			button("複製結果（Markdown）", () => {
				copyMarkdown(r);
				status.textContent = [result.path ? `已存到 ${result.path}.md` : "", "已複製。"].filter(Boolean).join("　");
			}),
			button("再驗證一次", actions.again),
			button("關閉", actions.close, true),
		);
		body.append(buttons);
	}

	/** Without a <dialog>: the query from a prompt, the default papers. */
	function promptChoice(win, info) {
		let box = { value: info.choices.length ? info.choices[0].query : "" };
		if (!Services.prompt.prompt(win, TITLE, `${LEAD}\n\n要驗證的 PubMed 檢索式：`, box, null, {})) return null;
		let rows = info.rows.filter(r => r.checked);
		if (!box.value.trim() || !rows.length) return null;
		let c = info.choices.find(x => squash(x.query) === squash(box.value));
		return { query: box.value.trim(), source: c ? { kind: c.kind, label: c.label } : { kind: "pasted", label: PASTED_LABEL }, rows, lookupDOI: info.lookupDOI };
	}

	/**
	 * The dialog: the form, then the result in the same window. Resolves the last result ({ run, path, markdown }),
	 * { error }, or null when cancelled. runtime.dialog(info) replaces the form in tests (one round, no DOM).
	 */
	async function dialog(win, info) {
		if (runtime.dialog) {
			let choice = await runtime.dialog(info);
			return choice ? validate(info.collection, choice, info.records) : null;
		}
		let d = makeDialog(win);
		if (!d) {
			let choice = promptChoice(win, info);
			if (!choice) return null;
			let result = await validate(info.collection, choice, info.records);
			if (result.error) notify(result.error);
			else notify([result.run.total ? recallHeadline(result.run) : NO_BENCHMARK, countsSentence(result.run), result.path ? `已存到 ${result.path}.md` : ""].filter(Boolean).join("\n"));
			return result;
		}
		let { dialog: box, el } = d;
		return new Promise((resolve) => {
			let outcome = null;
			let heading = el("div", "font-size: 1.15em; font-weight: 600;", `檢索驗證：${info.name}`);
			heading.setAttribute("id", `zb-validation-${Date.now().toString(36)}`);
			box.setAttribute("aria-labelledby", heading.getAttribute("id"));
			box.append(heading, el("div", "opacity: 0.8; margin: 4px 0;", LEAD));
			let body = el("div");
			box.append(body);
			let form = (last, error) => renderForm(d, body, info, last, error, async (choice) => {
				if (!choice) {
					box.close();
					return;
				}
				body.replaceChildren(el("div", "margin: 12px 0;", "查詢 PubMed…"));
				let result = await validate(info.collection, choice, info.records);
				outcome = result;
				if (result.error) {
					form(choice, result.error);
					return;
				}
				renderResult(d, body, result, { again: () => form(choice), close: () => box.close() });
			});
			box.addEventListener("close", () => {
				box.remove();
				resolve(outcome);
			}, { once: true });
			form(null, "");
			(d.doc.body || d.doc.documentElement).append(box);
			try {
				box.showModal();
			}
			catch (e) {
				Zotero.logError(e);
			}
			if (!box.open) {
				box.remove();
				resolve(null);
			}
		});
	}

	/** The command 「檢索驗證：基準文獻回收率（目前分類）…」. */
	async function open(collection) {
		if (!featureOn()) return featureOff();
		if (!collection) {
			notify("請先在左側選取回顧專案的分類。");
			return null;
		}
		try {
			// The notes folder is gone: asked before PubMed is searched
			let settings = await readSettings();
			if (settings && !(await ZB().main.findFolder(settings, { title: TITLE, decline: "先不用" }))) return null;
			let info = await formInfo(collection);
			return await dialog(Zotero.getMainWindow(), info);
		}
		catch (e) {
			Zotero.logError(e);
			notify(`檢索驗證沒有完成：${e.message || e}`);
			return null;
		}
	}

	return {
		FEATURE, LOG_FOLDER, NOTE_SUFFIX, MAX_RUNS, BATCH, MAX_DOI_LOOKUPS, EFETCH_CHUNK, NO_SOURCE, LEAD, QUESTION, CAVEAT,
		// pure
		queryChoices, pickDefaults, benchmarkTerm, chunk, doiTerm, recallResult, termInQuery, missedTerms, meshTally,
		normalizeRun, keepRuns, recallMarkdown, historyTable, overlapTable, overlapMarkdown, encodeRuns, decodeRuns, buildValidationNote,
		// Zotero
		runtime, savedQueries, notePath, collectionRecords, dialog, run, validate, copyMarkdown, open,
	};
});
