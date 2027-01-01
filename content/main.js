/*
 * ZotMax — orchestration: settings, sync pipeline, menus (menus.js), auto-sync.
 */
(function (root) {
	const ZB = root.ZB;
	const PREF = "extensions.zotero-bridge.";
	const AI_TITLE = "🤖 AI 文獻筆記";
	const AUTO_SYNC_DELAY_MS = 8000;

	let pluginID = null;
	let rootURI = null;
	let menuIDs = [];
	let notifierID = null;
	let autoSyncTimer = null;
	// The papers of the result window opened last (report.js syncResult())
	let resultRefs = [];
	let autoSyncQueue = new Set();
	// Items trashed or deleted in Zotero: zotero key → item ID (null once the item is gone)
	let archiveQueue = new Map();
	// Item IDs we just wrote ourselves (AI notes), so auto-sync doesn't react to them
	let selfModified = new Set();
	let running = Promise.resolve();
	// Test hooks: extra options for LLM calls (e.g. { sleep } to skip retry delays); the notes-place dialog
	// ("use" | "pick" | "cancel") and its folder picker (a path or null); the question about a notes folder that is gone
	// (true = pick again); the window a manual sync with failures leaves open (report.js)
	let runtime = { retry: {}, prompt: placePrompt, pickFolder: placePickFolder, askObsidian, askFolder,
		showResult: info => ZB.report.syncResult(info) };
	// AI errors that would meet every other paper of the run too: after one of these it calls no AI any more (llm.js).
	// A second timeout counts as one
	const AI_STOP_CODES = new Set(["daily-limit", "network", "blocked", "key", "credit", "privacy", "timeouts"]);
	// The plain folder offered when no notes place is set (main.defaultNotesFolder), under Documents
	const DEFAULT_NOTES_FOLDER = "ZotMax 筆記";
	// After the first note that brings the colours (obsidian-style.js) to a vault
	const STYLE_LINE = "筆記的顏色和版面裝好了。Obsidian 開著的話，請關掉再打開，一次就好。";
	// The progress window's last line after 「同步」 without an AI key
	const NO_AI_LINE = "AI 還沒接上，這次先整理書目、摘要和你的劃線。";
	// … and after an AI-notes-only 同步 (no notes place set)
	const ZOTERO_ONLY_LINE = "還沒設定筆記位置：AI 筆記存在 Zotero 條目底下（右側 ZotMax 面板 →「重點」）。要存成 Markdown 檔：設定 → ZotMax → 同步。";

	function pref(key) {
		return Zotero.Prefs.get(PREF + key, true);
	}

	/** The literature note's 「重點」: "board" (看板, the default) or "classic" (one callout). */
	function noteLayout() {
		return pref("obsidian.layout") === "classic" ? "classic" : "board";
	}

	/** A feature switch (features.js), checked live: turning a feature off needs no restart. */
	function featureOn(id) {
		return ZB.features.isEnabled(id);
	}

	/**
	 * A turned-off feature reached anyway (e.g. an old shortcut): say where to turn it on, under its host
	 * when it is folded there (features.js).
	 */
	function notifyFeatureOff(id) {
		let F = ZB.features;
		let f = F.get(id);
		let host = f.folded ? F.get(f.folded) : null;
		notify("ZotMax", host
			? `「${f.label}」目前關閉。要使用的話：設定 → ZotMax → 功能 →「${host.label}」底下，把它打開。`
			: `「${f.label}」目前關閉。要使用的話：設定 → ZotMax → 功能，把它打開。`);
	}

	/**
	 * Where literature notes go (prefs only, no secrets): what the item pane needs to find a note.
	 * vaultPath is the notes folder: an Obsidian vault, or with app "folder" (pref notes.app) a plain
	 * folder with the same layout; Obsidian-only extras (the .base, the CSS snippet, canvases) check
	 * settings.app !== "folder".
	 */
	function vaultSettings() {
		let vaultPath = String(pref("obsidian.vaultPath") || "").trim();
		return {
			vaultPath,
			app: pref("notes.app") === "folder" ? "folder" : "obsidian",
			vaultName: String(pref("obsidian.vaultName") || "").trim() || (vaultPath ? PathUtils.filename(vaultPath) : ""),
			filenameFormat: pref("obsidian.filenameFormat") || "citekey",
			createBase: pref("obsidian.createBase") !== false,
			includeNotes: pref("includeNotes") !== false,
			// 10 文獻/<collection> or the flat layout before 0.23.0 (core.js LAYOUTS; vault-layout.js picks it once)
			structure: pref("obsidian.structure") === "flat" ? "flat" : "organized",
			defaults: {
				obsidianFolder: pref("obsidian.folder") || "",
				notionDatabase: String(pref("notion.database") || "").trim(),
			},
			rules: ZB.core.parseRules(pref("routing.rules")),
		};
	}

	async function readSettings() {
		// anthropic, openai, openrouter or manual (no API: 網頁版 AI, manual-ai.js)
		let provider = ZB.llm.normalizeProvider(pref("llm.provider"));
		let info = ZB.llm.providerInfo(provider);
		let vault = vaultSettings();
		// First run with a vault: keep a vault that already has the flat layout flat until 整理 vault
		if (!pref("obsidian.structure") && vault.vaultPath) vault.structure = await detectLayout(vault);
		// Secrets live in the login manager (secrets.js), not in prefs
		let notionToken = await ZB.secrets.get("notionToken");
		let apiKey = info.secret ? await ZB.secrets.get(info.secret) : "";
		return Object.assign(vault, {
			notionToken: String(notionToken || "").trim(),
			llm: {
				enabled: pref("llm.enabled") !== false,
				provider,
				apiKey: String(apiKey || "").trim(),
				model: String((info.modelPref && pref(info.modelPref)) || "").trim() || ZB.llm.DEFAULT_MODELS[provider] || "",
				manual: provider === "manual",
				effort: pref("llm.effort") || "medium",
				baseURL: String(pref("llm.openaiBaseURL") || "").trim(),
				systemPrompt: pref("llm.systemPrompt") || "",
				fullTextLimit: Number(pref("llm.fullTextLimit")) || 0,
				// Scanned PDFs (scanned.js): send the file itself, within these limits
				sendScannedPDF: pref("llm.sendScannedPDF") !== false,
				pdfMaxMB: Number(pref("llm.pdfMaxMB")) || 0,
				pdfMaxPages: Number(pref("llm.pdfMaxPages")) || 0,
				synthesisPrompt: pref("llm.synthesisPrompt") || "",
				// Message Batches API for runs with at least batchThreshold AI notes (ai-batch.js; Claude only)
				batchAPI: pref("llm.batchAPI") === true,
				batchThreshold: Math.max(2, Number(pref("llm.batchThreshold")) || 10),
			},
			notionSynthesisParent: String(pref("notion.synthesisParent") || "").trim(),
		});
	}

	function parseHTML(html) {
		return new DOMParser().parseFromString(html, "text/html");
	}

	function nowISO() {
		return new Date().toISOString();
	}

	/**
	 * Today as a local "YYYY-MM-DD": the literature note's last_synced (1.1.0). A date, not a time, so two computers
	 * syncing the same item on the same day write identical bytes and Git merges cleanly.
	 */
	function localDate(d = new Date()) {
		let p = n => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
	}

	function markSelfModified(...ids) {
		for (let id of ids) {
			selfModified.add(id);
			setTimeout(() => selfModified.delete(id), AUTO_SYNC_DELAY_MS * 2);
		}
	}

	/**
	 * Save a change of our own (a reading-status tag) without auto-sync reacting to it. Zotero notifies
	 * observers before saveTx() resolves, so only that save is skipped, not the user's next edit.
	 */
	async function saveQuietly(item) {
		let had = selfModified.has(item.id);
		selfModified.add(item.id);
		try {
			await item.saveTx();
		}
		finally {
			if (!had) selfModified.delete(item.id);
		}
	}

	// ---------- AI usage ledger ----------

	function readPrices() {
		return ZB.usage.parsePrices(pref("usage.prices"));
	}

	function readLedger() {
		return ZB.usage.parseLedger(pref("usage.ledger"));
	}

	/** Add one LLM call to the monthly ledger pref and to the current run's totals (result.batch: Batches API). */
	function recordAIUsage(result, runTotals) {
		let call = { model: result.model, usage: result.usage, batch: !!result.batch };
		try {
			Zotero.Prefs.set(PREF + "usage.ledger", JSON.stringify(ZB.usage.recordUsage(readLedger(), call)), true);
		}
		catch (e) {
			Zotero.logError(e);
		}
		if (runTotals) runTotals.ledger = ZB.usage.recordUsage(runTotals.ledger, call);
	}

	/** One-line summary of the AI calls in this run (empty if none). */
	function runUsageLine(runTotals) {
		let month = runTotals && Object.values(runTotals.ledger)[0];
		return month ? ZB.usage.describeRun(month, readPrices().prices) : "";
	}

	/** The layout of a vault nothing is stored for yet. Not while the folder is gone: it would be taken for an empty one, for good. */
	async function detectLayout(vault) {
		return await folderMissing(vault.vaultPath) ? vault.structure : ZB.vaultLayout.detect(vault);
	}

	/** onRetry for an AI call: the line for each of the given status functions (undefined ones are left out). */
	function retryStatus(...shown) {
		return ({ attempt, maxRetries, delay, status: code }) => {
			let text = `AI 服務暫時無法使用（${code || "連線錯誤"}），${Math.max(1, Math.round(delay / 1000))} 秒後重試（${attempt}/${maxRetries}）…`;
			for (let show of shown) {
				if (show) show(text);
			}
		};
	}

	/** Settings pane: lines for "本月 AI 用量". */
	function usageReport() {
		let { prices, error } = readPrices();
		let lines = ZB.usage.describeMonth(readLedger()[ZB.usage.monthKey()], prices);
		if (error) lines.push(`⚠️ ${error}（改用內建價格表）`);
		return lines;
	}

	function resetUsage() {
		Zotero.Prefs.set(PREF + "usage.ledger", "{}", true);
	}

	// ---------- AI note ----------

	// The structured data goes last, as a heading + <pre> (both survive Zotero's note editor),
	// so a later sync without AI can fill the Notion columns and frontmatter from it
	function aiNoteHTML(md, model, at, data, raw) {
		let block = data || raw ? ZB.llm.studyDataBlock(data, raw) : "";
		return `<h1>${AI_TITLE}</h1>\n<p><em>由 ${model} 於 ${at} 產生（ZotMax）</em></p>\n`
			+ ZB.markdown.mdToHtml(block ? `${md}\n\n${block}` : md);
	}

	// Read back an AI note written by aiNoteHTML (the user may have edited it in Zotero).
	// The structured-data block is removed from `md` and returned as `data`.
	function readAINote(html) {
		let md = ZB.markdown.htmlToMd(html, parseHTML);
		let model = "";
		let at = "";
		md = md.replace(/^#\s*🤖.*\n+/, "");
		md = md.replace(/^\*由 (.+?) 於 (.+?) 產生.*\*\s*\n+/, (all, m, t) => {
			model = m;
			at = t;
			return "";
		});
		let parsed = ZB.llm.extractStudyData(md);
		return { md: parsed.md.trim(), model, at, data: parsed.data, dataError: parsed.found ? parsed.error : "" };
	}

	/**
	 * Post-process a freshly generated note: take out the JSON block and verify the quotes.
	 * Returns { md, data, raw, messages } — messages are short notes for the progress window.
	 */
	function processGeneratedNote(text, data) {
		let messages = [];
		let parsed = ZB.llm.extractStudyData(text);
		if (!parsed.found) messages.push("⚠️ AI 沒有輸出結構化資料（JSON），研讀欄位留空");
		else if (parsed.error) messages.push(`⚠️ 結構化資料：${parsed.error}`);
		let texts = [data.abstract];
		for (let att of data.attachments || []) {
			for (let ann of att.annotations || []) texts.push(ann.text);
		}
		let check = ZB.verify.verifyQuotes(parsed.md.trim(), ZB.scanned.quoteSources(data, texts));
		let summary = ZB.verify.summarize(check);
		if (summary) messages.push(summary);
		return { md: check.md, data: parsed.data, raw: parsed.found && !parsed.data ? parsed.raw : "", messages, check };
	}

	/** The user's Zotero notes as Markdown, when they are part of the sync. */
	function notesFor(settings, data) {
		return settings.includeNotes
			? data.notes.map(n => ({ title: n.title, md: ZB.markdown.htmlToMd(n.html, parseHTML) }))
			: [];
	}

	/** Options for llm.generateNote / llm.noteRequestBody (the normal and the batch path send the same). */
	function noteOptions(settings, data, notesMarkdown, promptImages, pdf) {
		return {
			systemPrompt: settings.llm.systemPrompt,
			notesMarkdown,
			fullTextTruncated: data.fullTextTruncated,
			images: pdf ? [] : promptImages,
			pdf,
			// 「AI 標重點」: the key sentences come in the same call (no extra request)
			aiHighlights: featureOn("aiHighlights"),
		};
	}

	/**
	 * 「全文筆記」 on: the item's text as Markdown (fulltext.js). With `llm` (this sync sends full text
	 * to the AI), data.fullText becomes the trimmed Markdown. Never throws; null when off or no text.
	 */
	async function prepareFullText(data, llm, messages) {
		if (!featureOn("fullTextMarkdown")) return null;
		try {
			return await ZB.fulltext.prepare(data, llm, messages);
		}
		catch (e) {
			Zotero.logError(e);
			if (messages) messages.push(`⚠️ 全文 Markdown：${e.message || e}`);
			return null;
		}
	}

	/** Save a processed AI note as the item's child note (without auto-sync reacting to it). */
	async function saveGeneratedNote(item, ai, processed) {
		// Saving a child note also reports a change of the item itself, and Zotero notifies
		// before saveTx() returns: mark the item first (the notes are checked again at flush time)
		markSelfModified(item.id);
		let saved = await ZB.adapter.saveAINote(item, aiNoteHTML(ai.md, ai.model, ai.at, processed.data, processed.raw));
		markSelfModified(saved.note.id);
		return saved;
	}

	// ---------- 網頁版 AI (manual-ai.js) ----------

	/**
	 * The AI-note prompt for one item, as the API path would send it, for the user to paste into a chat website.
	 * opts.userPDF: without the text (the user attaches the PDF there); opts.limit: the most full-text characters.
	 * Resolves to { system: [parts], user, data, fullTextStatus, truncated, chars }.
	 */
	async function manualPrompt(item, opts = {}) {
		let settings = await readSettings();
		let limit = opts.userPDF ? 0 : Math.max(0, Number(opts.limit) || settings.llm.fullTextLimit || 0);
		let data = await ZB.adapter.extractItemData(item, { fullTextLimit: limit, checkFullText: true });
		let notesMarkdown = notesFor(settings, data);
		if (limit > 0) await prepareFullText(data, { fullTextLimit: limit }, []);
		let o = Object.assign(noteOptions(settings, data, notesMarkdown, [], null), { userPDF: !!opts.userPDF, fullTextTruncated: data.fullTextTruncated });
		let p = ZB.llm.notePrompt(Object.assign({}, settings.llm, { provider: "manual" }), data, o);
		let user = typeof p.user === "string" ? p.user : p.user.filter(c => c.type === "text").map(c => c.text).join("\n\n");
		return { system: p.system, user, data, fullTextStatus: data.fullTextStatus, truncated: !!data.fullTextTruncated };
	}

	/**
	 * Save an answer pasted from a chat website as the item's AI note (the same checks as the API path: the JSON
	 * block, the quotes against the abstract and highlights), then sync the item with it. Resolves to
	 * { messages, check, synced }.
	 */
	async function saveManualNote(item, text, opts = {}) {
		item = ZB.firstPaper.current(item);
		let data = await ZB.adapter.extractItemData(item, { fullTextLimit: 0, checkFullText: false });
		let processed = processGeneratedNote(String(text || "").trim(), data);
		let ai = { md: processed.md, model: opts.model || "網頁版 AI（手動貼上）", at: nowISO(), data: processed.data };
		await saveGeneratedNote(item, ai, processed);
		let synced = false;
		if (opts.sync !== false) {
			let settings = await readSettings();
			let targets = [settings.vaultPath ? "obsidian" : "", settings.notionToken ? "notion" : ""].filter(Boolean);
			if (targets.length) {
				let out = await run([item], { targets, ai: "missing" });
				synced = !!(out && (out.ok || out.written));
			}
		}
		return { messages: processed.messages, check: processed.check, synced };
	}

	// ---------- per-item pipeline ----------

	async function syncItem(item, action, settings, ctx) {
		let needAI = false;
		// 網頁版 AI (manual): a sync never calls an AI; the note comes from 「AI 筆記（複製貼上）」 (manual-ai.js)
		if (settings.llm.enabled && action.ai !== "none" && !settings.llm.manual) {
			let existing = ZB.adapter.getAINote(item);
			needAI = action.ai === "regenerate" || (action.ai === "missing" && !existing);
		}
		// The AI can't be used any more in this run (AI_STOP_CODES): the rest sync without a new AI note
		let aiSkipped = needAI && !!ctx.aiStop;
		if (aiSkipped) needAI = false;
		let data = await ZB.adapter.extractItemData(item, {
			fullTextLimit: needAI ? settings.llm.fullTextLimit : 0,
			// Always judged, for the frontmatter full_text and the Notion "Full Text" column
			checkFullText: true,
		});
		// 撤稿提醒 (retraction.js): Zotero's retraction data; null when none, off or unavailable (never throws)
		data.retraction = await ZB.retraction.forItem(item);
		// refreshNotes (撤稿提醒): only notes that already exist are rewritten; an item without one gets no new note.
		// Looked up before the full text and images are prepared (no rename here; the lookup below does that)
		if (action.existingOnly) {
			let route = ZB.core.resolveRoute(data, settings.rules, settings.defaults);
			let existing = settings.vaultPath ? await resolveObsidianPath(settings, ZB.core.noteFolder(settings, route, data),
				ZB.core.noteBasename(data, settings.filenameFormat), data, { index: ctx.obsidianIndex }) : null;
			// The item's own note (its zotero_key), never a note of the user's that happens to have the same name
			if (!(existing && (await noteOwner(existing.path)) === `${data.libraryPath}/${data.key}`)) {
				return { route, skipped: true, messages: [] };
			}
		}
		let notesMarkdown = notesFor(settings, data);

		// A failing step doesn't stop the others; errors are reported together at the end
		let errors = [];
		let messages = [];
		// Why there is no AI note although one was asked for
		let aiError = "";
		let quoteCheck = null;
		let ai = null;
		// The full text as Markdown: the AI reads it (References and the like cut) and it becomes the full-text note.
		// Nowhere to write (an AI-notes-only 同步): only when the AI reads it
		let fullText = action.targets.size || needAI ? await prepareFullText(data, needAI ? settings.llm : null, messages) : null;
		// PNGs of image/ink annotations, when this sync uses them (annotation-images.js)
		let images = await ZB.images.collect(data, { targets: action.targets, ai: needAI }, ctx, messages);
		// Scanned PDF: send the file itself; nothing at all to read: no AI call (scanned.js)
		let aiInput = null;
		if (needAI) {
			aiInput = await ZB.scanned.prepareAIInput(data, settings.llm, notesMarkdown, IOUtils);
			messages.push(...aiInput.messages);
			if (aiInput.skip) needAI = false;
		}
		if (needAI) {
			ctx.status("AI 產生筆記中…");
			try {
				// When the PDF itself is sent the AI sees the figures on its pages, so the annotation
				// images are only added if it has to fall back to text
				let promptImages = await ZB.images.forPrompt(images, settings.llm, ctx, messages);
				let result = await ZB.scanned.generateWithPDF(aiInput, data, notesMarkdown, pdf => ZB.llm.generateNote(settings.llm, data,
					noteOptions(settings, data, notesMarkdown, promptImages, pdf),
					(url, init) => fetch(url, init), Object.assign({ onRetry: retryStatus(ctx.status, action.onRetry) }, ctx.retry)), messages);
				recordAIUsage(result, ctx.usage);
				let at = nowISO();
				let processed = processGeneratedNote(result.text.trim(), data);
				messages.push(...processed.messages);
				quoteCheck = processed.check;
				let made = { md: processed.md, model: result.model || settings.llm.model, at, data: processed.data };
				await saveGeneratedNote(item, made, processed);
				ai = made;
				// Whatever fails below: a retry never pays for this one again
				ctx.wroteAI(itemRef(item));
			}
			catch (e) {
				aiError = String((e && e.message) || e).trim().replace(/。$/, "");
				let code = e && e.code === "timeout" && ++ctx.aiTimeouts > 1 ? "timeouts" : e && e.code;
				if (AI_STOP_CODES.has(code)) ctx.aiStop = { code, message: aiError };
			}
		}
		if (aiSkipped) {
			aiError = ctx.aiStop.code === "daily-limit" ? "今天的 AI 免費額度已用完，這篇先不產生 AI 筆記" : "AI 這次用不了，這篇先不產生 AI 筆記";
			if (action.targets.size) messages.push(aiError);
		}
		// After a failed 「重新產生」 the note from before is still there
		let aiKept = !!(aiError && data.aiNote);
		let aiFailure = aiKept ? `AI 筆記沒有重寫，原本的還在：${aiError}` : `AI 筆記：${aiError}`;
		// Nowhere to write but the AI note: without it nothing was done
		if (aiError && !action.targets.size) errors.push(aiSkipped ? aiError : aiFailure);
		if (!ai && data.aiNote && action.ai !== "none") {
			ai = readAINote(data.aiNote.html);
			if (ai.dataError) messages.push(`⚠️ AI 子筆記的結構化資料無法讀取：${ai.dataError}`);
		}

		// 文獻評讀表 (appraisal-form.js): the saved form, else the AI note's appraisal as an unverified prefill
		let appraisal = null;
		try {
			appraisal = ZB.appraisalForm.syncInfo(data, ai);
		}
		catch (e) {
			messages.push(`⚠️ 文獻評讀表無法讀取：${e.message || e}`);
		}

		// 「AI 標重點」: only the AI's key sentences that really are in the text
		let aiHighlights = [];
		if (ai && ai.data && ai.data.highlights && featureOn("aiHighlights")) {
			aiHighlights = ZB.fulltext.verifyAIHighlights(ai.data.highlights, fullText, data);
			let dropped = ai.data.highlights.length - aiHighlights.length;
			if (dropped && needAI) messages.push(`AI 標的重點 ${ai.data.highlights.length} 句，${dropped} 句在全文中找不到，已刪除`);
		}
		let ftOptions = fullText ? ZB.fulltext.options() : null;
		let rendered = null;
		if (fullText) {
			try {
				rendered = ZB.fulltext.render(fullText, data, { colorMeanings: ftOptions.colorMeanings, aiHighlights });
			}
			catch (e) {
				Zotero.logError(e);
				messages.push(`⚠️ 全文劃線標記：${e.message || e}`);
			}
		}
		let fullTextInfo = rendered ? Object.assign({ rendered, engine: fullText.sources[0].engine }, ftOptions) : null;

		let route = ZB.core.resolveRoute(data, settings.rules, settings.defaults);
		let folderParts = ZB.core.noteFolder(settings, route, data);
		let basename = ZB.core.noteBasename(data, settings.filenameFormat);
		let obsidian = null;
		if (settings.vaultPath) {
			// A changed citekey/title renames the existing note, but only when this run writes Obsidian
			obsidian = await resolveObsidianPath(settings, folderParts, basename, data, {
				index: ctx.obsidianIndex, rename: action.targets.has("obsidian"), moves: ctx.moves,
			});
		}
		// Reading status merged across Zotero, Notion and Obsidian before anything is written (status.js)
		let status = await ZB.status.prepare(item, data, { settings, action, route, obsidian, ctx, messages });

		let notionUrl = null;
		if (action.targets.has("notion")) {
			ctx.status("同步到 Notion…");
			try {
				if (!route.notionDatabase) throw new Error(`沒有對應的資料庫（規則：${route.ruleName || "預設"}）`);
				notionUrl = await syncNotion(ctx.notion(settings.notionToken), route.notionDatabase, data, {
					ai, notesMarkdown, obsidianURI: obsidian && obsidian.uri, keepObsidian: !!settings.folderMissing, messages, images, status, appraisal, aiHighlights, fullText: fullTextInfo,
				}, ctx);
			}
			catch (e) {
				errors.push(`Notion：${e.message || e}`);
			}
		}

		let written = false;
		let gone = false;
		if (action.targets.has("obsidian")) {
			ctx.status("寫入 Obsidian…");
			try {
				// The drive or the synced folder went away during the run: a new, empty folder in its place would hide that
				gone = await folderMissing(settings.vaultPath);
				if (gone) throw new Error(folderMissingText(settings.vaultPath));
				let noteData = await ZB.images.writeToVault(obsidian, data, images, messages);
				await writeObsidian(obsidian, noteData, { ai, notesMarkdown, notionUrl, status, appraisal, aiHighlights, fullText: fullTextInfo, settings, messages });
				written = true;
				if (ctx.obsidianIndex) ctx.obsidianIndex.add(`${data.libraryPath}/${data.key}`, obsidian.path, obsidian.relParts);
			}
			catch (e) {
				errors.push(`Obsidian：${e.message || e}`);
			}
		}
		if (errors.length) {
			if (aiError && !aiSkipped && action.targets.size) errors.unshift(aiFailure);
			throw Object.assign(new Error([...errors, ...messages].join("；")), { written, aiError, folderMissing: gone });
		}
		if (aiError && !aiSkipped) {
			messages.unshift(aiKept
				? `畫線和筆記存好了。AI 筆記沒有重寫，原本的還在：${aiError}`
				: `畫線和筆記存好了。AI 初稿沒寫成：${aiError}。之後再同步一次就會補上`);
		}
		return {
			aiError, aiSkipped, aiKept,
			route, notionUrl, obsidianPath: obsidian && obsidian.relPath, generated: !!ai && needAI, messages, quoteCheck,
			fullTextStats: needAI && fullText ? fullText.stats : null,
		};
	}

	// ---------- Obsidian note lookup ----------

	// Enough for the plugin's frontmatter up to zotero_key unless the author list is very long
	const HEAD_BYTES = 4096;
	const MAX_FOLDER_DEPTH = 16;

	/** The zotero_key in a note's frontmatter (null if none), reading only its head when that suffices. */
	async function readZoteroKey(path) {
		let bytes = await IOUtils.read(path, { maxBytes: HEAD_BYTES });
		let key = ZB.core.zoteroKeyFromHead(new TextDecoder().decode(bytes), bytes.length < HEAD_BYTES);
		if (key !== undefined) return key;
		return ZB.core.zoteroKeyFromHead(await IOUtils.readUTF8(path));
	}

	// null: no such file; "": a note without zotero_key; otherwise the item that owns it
	async function noteOwner(path) {
		if (!(await IOUtils.exists(path))) return null;
		return (await readZoteroKey(path)) || "";
	}

	/** Folders the plugin writes notes to (default and rule folders), minus those inside another one. */
	function pluginFolders(settings) {
		let all = [settings.defaults.obsidianFolder, ...settings.rules.map(r => r.obsidianFolder).filter(Boolean)]
			.map(f => ZB.core.splitFolder(f));
		let within = (a, b) => b.length <= a.length && b.every((part, i) => part === a[i]);
		return all.filter((a, i) => !all.some((b, j) => j !== i && within(a, b) && (b.length < a.length || j < i)));
	}

	function addIndexEntry(index, key, path, relParts) {
		let list = index.get(key) || [];
		if (!list.some(e => e.path === path)) list.push({ path, relParts });
		index.set(key, list);
	}

	/** zotero_key → [{ path, relParts }] for every .md file under the plugin folders (recursively). */
	async function buildObsidianIndex(settings) {
		let index = new Map();
		let visit = async (dir, relParts) => {
			let children;
			try {
				children = await IOUtils.getChildren(dir);
			}
			catch (e) {
				return; // the folder doesn't exist yet
			}
			for (let child of children) {
				let name = PathUtils.filename(child);
				// .obsidian, .trash and other hidden folders
				if (name.startsWith(".")) continue;
				try {
					if (/\.md$/i.test(name)) {
						let key = await readZoteroKey(child);
						if (key) addIndexEntry(index, key, child, [...relParts, name]);
					}
					else if (relParts.length < MAX_FOLDER_DEPTH && (await IOUtils.stat(child)).type === "directory") {
						await visit(child, [...relParts, name]);
					}
				}
				catch (e) {
					Zotero.debug(`ZotMax: skipped ${child}: ${e}`);
				}
			}
		};
		for (let parts of pluginFolders(settings)) {
			await visit(PathUtils.join(settings.vaultPath, ...parts), parts);
		}
		return index;
	}

	/** The vault index for one run: built on first use, then kept up to date with the notes the run writes. */
	function obsidianIndexCache(settings) {
		let index = null;
		return {
			async get() {
				if (!index) index = await buildObsidianIndex(settings);
				return index;
			},
			add(key, path, relParts) {
				if (index) addIndexEntry(index, key, path, relParts);
			},
		};
	}

	function obsidianTarget(settings, folderParts, name) {
		let relParts = [...folderParts, name + ".md"];
		let relPath = relParts.join("/");
		return {
			dir: PathUtils.join(settings.vaultPath, ...folderParts),
			path: PathUtils.join(settings.vaultPath, ...relParts),
			relParts,
			relPath,
			// Full text "<name> · 全文" and images in 附件 next to the note (organized), or 全文/ and attachments/
			structure: ZB.core.structureOf(settings),
			// No obsidian:// link into a plain folder (Obsidian doesn't know it as a vault), e.g. for Notion's Obsidian column
			uri: settings.vaultName && settings.app !== "folder" ? ZB.core.obsidianURI(settings.vaultName, relPath) : "",
		};
	}

	/**
	 * Find the item's note. Usually it is <folder>/<basename>.md, or "<basename> (KEY).md" when
	 * another item has that name. Otherwise (citekey or title changed, or the user moved the note)
	 * it is looked up by zotero_key in opts.index and, with opts.rename, renamed in its folder.
	 * Without an existing note, returns where a new one goes.
	 */
	async function resolveObsidianPath(settings, folderParts, basename, data, opts = {}) {
		let zoteroKey = `${data.libraryPath}/${data.key}`;
		let altName = `${basename} (${data.key})`;
		let dir = PathUtils.join(settings.vaultPath, ...folderParts);
		let owner = await noteOwner(PathUtils.join(dir, basename + ".md"));
		if (owner === zoteroKey) return obsidianTarget(settings, folderParts, basename);
		if (owner && (await noteOwner(PathUtils.join(dir, altName + ".md"))) === zoteroKey) {
			return obsidianTarget(settings, folderParts, altName);
		}
		if (opts.index) {
			let notes = (await opts.index.get()).get(zoteroKey) || [];
			let fileName = n => n.relParts[n.relParts.length - 1].replace(/\.md$/i, "");
			let found = notes.find(n => fileName(n) === basename || fileName(n) === altName) || notes[0];
			// Organized: the item moved to another collection in Zotero → its note (with full text and images) follows
			if (found && opts.rename) {
				let moved = await ZB.vaultLayout.relocate(settings, found, data, opts.moves);
				if (moved) {
					found.path = moved.path;
					found.relParts = moved.relParts;
				}
			}
			if (found) {
				let name = fileName(found);
				if (opts.rename && name !== basename && name !== altName) {
					let from = found.relParts.join("/").replace(/\.md$/i, "");
					name = (await renameNote(found, basename, altName, zoteroKey)) || name;
					let to = found.relParts.join("/").replace(/\.md$/i, "");
					// Links to it elsewhere (the evidence notes' 「文獻筆記」) follow, also when it moved in this run
					if (opts.moves && to !== from) {
						for (let [k, v] of opts.moves) if (v === from) opts.moves.set(k, to);
						opts.moves.set(from, to);
					}
				}
				return obsidianTarget(settings, found.relParts.slice(0, -1), name);
			}
		}
		// A new note: two items with the same citekey/title must not overwrite each other
		return obsidianTarget(settings, folderParts, owner ? altName : basename);
	}

	/** Rename an indexed note to its new basename in the same folder; returns the new name or null. */
	async function renameNote(entry, basename, altName, zoteroKey) {
		let dir = PathUtils.parent(entry.path);
		for (let name of [basename, altName]) {
			let to = PathUtils.join(dir, name + ".md");
			let owner = await noteOwner(to);
			// Taken by another item, or by a note of the user's
			if (owner !== null && owner !== zoteroKey) continue;
			if (owner === null) {
				try {
					await IOUtils.move(entry.path, to, { noOverwrite: true });
				}
				catch (e) {
					Zotero.logError(e);
					return null;
				}
				Zotero.debug(`ZotMax: renamed ${entry.path} → ${to}`);
			}
			entry.path = to;
			entry.relParts = [...entry.relParts.slice(0, -1), name + ".md"];
			return name;
		}
		return null;
	}

	/** The vault path in a note's `fulltext: "[[…]]"` frontmatter ("" when none). */
	function fullTextLinkOf(text) {
		let fm = ZB.core.splitFrontmatter(text).frontmatter || "";
		let m = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(ZB.core.frontmatterScalar(fm, "fulltext"));
		return m ? m[1].trim() : "";
	}

	// ---------- the item pane's links to the synced notes ----------

	// What syncs in this session wrote, per item ("libraryID/KEY"): { at, obsidianPath, notionUrl }
	let syncedThisSession = new Map();

	/**
	 * Links for the item pane's ZotMax panel (sidepanel.js): the literature note in Obsidian, its
	 * full-text note, the Notion page and when the item was last synced. Read from the note's
	 * frontmatter at its usual place (or where a sync in this session wrote it); a Notion page synced
	 * without a vault is known only after a sync in this session. Never throws, never goes online.
	 * Resolves to { obsidian, fullText, file, fullTextFile, notion, lastSynced, vault (a notes folder is set),
	 * app ("obsidian" | "folder"), found (a note exists) }. A plain notes folder (app "folder") gives the
	 * absolute paths in file / fullTextFile (opened with Zotero.launchFile) and no obsidian:// links.
	 */
	async function noteLinks(item) {
		let out = { obsidian: "", fullText: "", file: "", fullTextFile: "", notion: "", lastSynced: "", vault: false, app: "obsidian", found: false };
		let session = item ? syncedThisSession.get(itemRef(item)) : null;
		if (session) {
			out.notion = session.notionUrl || "";
			// This session's sync wins over the note's last_synced (a date, and kept as it was when nothing changed)
			out.lastSynced = session.at || "";
		}
		try {
			let settings = vaultSettings();
			out.app = settings.app;
			if (!item || !settings.vaultPath) return out;
			out.vault = true;
			let folder = settings.app === "folder";
			let data = ZB.adapter.paneData(item);
			let target;
			if (session && session.obsidianPath) {
				let parts = session.obsidianPath.split("/");
				target = obsidianTarget(settings, parts.slice(0, -1), parts[parts.length - 1].replace(/\.md$/i, ""));
			}
			else {
				let route = ZB.core.resolveRoute(data, settings.rules, settings.defaults);
				target = await resolveObsidianPath(settings, ZB.core.noteFolder(settings, route, data), ZB.core.noteBasename(data, settings.filenameFormat), data);
			}
			if ((await noteOwner(target.path)) !== `${data.libraryPath}/${data.key}`) return out;
			let text = await IOUtils.readUTF8(target.path);
			let fm = ZB.core.splitFrontmatter(text).frontmatter || "";
			out.found = true;
			if (folder) out.file = target.path;
			else out.obsidian = target.uri;
			out.lastSynced = out.lastSynced || ZB.core.frontmatterScalar(fm, "last_synced") || "";
			let notion = /^notion:\s*"?([^"\n]+)"?\s*$/m.exec(fm);
			if (notion) out.notion = notion[1].trim();
			let link = fullTextLinkOf(text);
			let fullTextPath = link ? PathUtils.join(settings.vaultPath, ...link.split("/").filter(Boolean)) + ".md" : "";
			if (link && folder && await IOUtils.exists(fullTextPath)) {
				out.fullTextFile = fullTextPath;
			}
			else if (link && !folder && settings.vaultName && await IOUtils.exists(fullTextPath)) {
				out.fullText = ZB.core.obsidianURI(settings.vaultName, link);
			}
		}
		catch (e) {
			Zotero.debug(`ZotMax: item pane could not read the literature note: ${e}`);
		}
		return out;
	}

	/**
	 * Where the item's literature note is, for writes outside a sync (讀懂統計's 「存到筆記」): the same
	 * lookup as noteLinks. Resolves to { path, relPath } when the note exists and belongs to the item,
	 * else null. Never goes online.
	 */
	async function literatureNote(item) {
		let settings = vaultSettings();
		if (!item || !settings.vaultPath) return null;
		let data = ZB.adapter.paneData(item);
		let session = syncedThisSession.get(itemRef(item));
		let target;
		if (session && session.obsidianPath) {
			let parts = session.obsidianPath.split("/");
			target = obsidianTarget(settings, parts.slice(0, -1), parts[parts.length - 1].replace(/\.md$/i, ""));
		}
		else {
			let route = ZB.core.resolveRoute(data, settings.rules, settings.defaults);
			target = await resolveObsidianPath(settings, ZB.core.noteFolder(settings, route, data), ZB.core.noteBasename(data, settings.filenameFormat), data,
				{ index: obsidianIndexCache(settings) });
		}
		if ((await noteOwner(target.path)) !== `${data.libraryPath}/${data.key}`) return null;
		return { path: target.path, relPath: target.relPath };
	}

	async function writeObsidian(obsidian, data, opts) {
		await makeNotesDir(obsidian.dir);
		let existing = (await IOUtils.exists(obsidian.path)) ? await IOUtils.readUTF8(obsidian.path) : null;
		let notionUrl = opts.notionUrl;
		if (!notionUrl && existing) {
			// Keep the Notion link from an earlier sync when this run doesn't touch Notion
			let fm = ZB.core.splitFrontmatter(existing).frontmatter || "";
			let m = /^notion:\s*"?([^"\n]+)"?\s*$/m.exec(fm);
			if (m) notionUrl = m[1];
		}
		// The full-text note (fulltext.js) next to this one; its link goes into the note
		let previousLink = existing ? fullTextLinkOf(existing) : "";
		let fullTextLink = "";
		if (opts.fullText) {
			try {
				fullTextLink = await ZB.fulltext.writeObsidian(obsidian, data, opts.fullText.rendered, {
					folder: opts.fullText.folder, engine: opts.fullText.engine, previousLink, vaultPath: opts.settings && opts.settings.vaultPath,
					layout: noteLayout(),
				});
			}
			catch (e) {
				Zotero.logError(e);
				if (opts.messages) opts.messages.push(`⚠️ 全文筆記：${e.message || e}`);
			}
		}
		// No text this time (e.g. the PDF isn't on this computer): keep the link to the existing full-text note
		if (!fullTextLink && previousLink && featureOn("fullTextMarkdown") && opts.settings
				&& await IOUtils.exists(PathUtils.join(opts.settings.vaultPath, ...previousLink.split("/").filter(Boolean)) + ".md")) {
			fullTextLink = previousLink;
		}
		let text = ZB.core.buildObsidianNote(existing, data, {
			aiMarkdown: opts.ai && opts.ai.md,
			aiModel: opts.ai && opts.ai.model,
			aiGeneratedAt: opts.ai && opts.ai.at,
			study: opts.ai && opts.ai.data,
			fullTextTruncated: data.fullTextTruncated,
			notesMarkdown: opts.notesMarkdown,
			notionUrl,
			// 「🔎 延伸搜尋」 links (search-links.js)
			searchCallout: ZB.searchLinks.calloutFor(data, opts.ai && opts.ai.data),
			appraisalMarkdown: opts.appraisal && opts.appraisal.markdown,
			appraisal: opts.appraisal && opts.appraisal.values,
			// 看板 (the default) or the classic 「重點」 callout; the 評讀 card reads the form itself
			layout: noteLayout(),
			compactProperties: pref("obsidian.compactProperties") !== false,
			appraisalBoard: opts.appraisal ? ZB.appraisalForm.boardInfo(opts.appraisal) : null,
			colorMeanings: pref("annotations.colorMeanings") || "",
			aiHighlights: opts.aiHighlights,
			fullTextLink,
			// 🏠 首頁 › topic pages and 「跳到」 at the top (organized layout; pages that exist only)
			nav: opts.settings ? await noteNav(opts.settings, data) : null,
			// last_synced: a local date (1.1.0)
			now: localDate(),
		});
		text = ZB.status.applyPlanToNote(text, opts.status);
		// Nothing changed but last_synced: the file is left as it was (no rewrite, no Git change on either computer)
		text = ZB.core.keepUnchanged(existing, text, { keys: ["last_synced"] });
		if (text !== existing) {
			await IOUtils.writeUTF8(obsidian.path, text);
		}
	}

	/** The navigation bar's links for a note (core.noteNav); never throws. */
	async function noteNav(settings, data) {
		try {
			// 首頁 and the topic pages are rebuilt after each manual sync: link them even before the first one
			let built = featureOn("dashboard") && pref("dashboard.topicPages") !== false && pref("dashboard.autoUpdate") !== false;
			return await ZB.core.noteNav(settings, data, async parts => built || IOUtils.exists(PathUtils.join(settings.vaultPath, ...parts) + ".md"));
		}
		catch (e) {
			Zotero.debug(`ZotMax: no navigation bar: ${e}`);
			return null;
		}
	}

	// Create the Obsidian Bases overview (table + reading-status kanban) once; never overwrite it. Obsidian only:
	// a plain notes folder gets none
	async function ensureBaseFile(settings) {
		if (!settings.vaultPath || !settings.createBase || settings.app === "folder") return;
		let dir = PathUtils.join(settings.vaultPath, ...ZB.core.vaultFolder(settings, "system"));
		let path = PathUtils.join(dir, "Zotero 文獻庫.base");
		if (await IOUtils.exists(path)) return;
		await makeNotesDir(dir);
		await IOUtils.writeUTF8(path, ZB.core.buildBaseFile());
	}

	async function syncNotion(client, databaseInput, data, opts, ctx) {
		let dsId = await client.resolveDataSourceId(databaseInput);
		let schema = ctx.schemaCache.get(dsId);
		if (!schema) {
			schema = await client.getSchema(dsId);
			if (!schema.props["Zotero Key"]) {
				// First sync into this database: add the plugin's columns
				await client.ensureSchema(dsId);
				schema = await client.getSchema(dsId);
			}
			ctx.schemaCache.set(dsId, schema);
		}
		let study = opts.ai && opts.ai.data;
		if (study && !schema.props["Study Design"] && !ctx.schemaHints.has(dsId)) {
			// Databases set up before these columns existed: adding them is the user's call
			ctx.schemaHints.add(dsId);
			if (opts.messages) opts.messages.push("Notion 資料庫還沒有研讀欄位（研究設計／Study Design 等）：到 設定 → ZotMax 按「測試連線並補齊資料庫欄位」即可加上");
		}
		if (opts.appraisal && !schema.props["Appraisal Verified"] && !ctx.schemaHints.has(dsId + "/appraisal")) {
			ctx.schemaHints.add(dsId + "/appraisal");
			if (opts.messages) opts.messages.push("Notion 資料庫還沒有「評讀已核對」（Appraisal Verified）欄位：到 設定 → ZotMax 按「測試連線並補齊資料庫欄位」即可加上");
		}
		let zoteroKey = `${data.libraryPath}/${data.key}`;
		let properties = ZB.notion.buildProperties(schema, {
			title: data.title,
			authors: ZB.core.authorNames(data).join("; "),
			year: data.year,
			date: data.date,
			publication: data.publication,
			volume: data.volume,
			issue: data.issue,
			pages: data.pages,
			publisher: data.publisher,
			itemType: data.itemType,
			doi: data.doi,
			url: data.url,
			abstract: data.abstract,
			dateAdded: data.dateAdded,
			zotero: ZB.core.zoteroSelectURI(data),
			obsidian: opts.obsidianURI,
			keepObsidian: opts.keepObsidian,
			tags: data.tags,
			collections: data.collections,
			library: data.libraryName,
			citationKey: data.citationKey,
			zoteroKey,
			summary: opts.ai ? ZB.markdown.plainText(ZB.llm.extractSummary(opts.ai.md)) : "",
			fullText: data.fullTextStatus,
			study,
			apa: data.apa,
			status: ZB.status.notionValue(opts.status),
			appraisal: opts.appraisal && opts.appraisal.values,
			lastSynced: nowISO(),
		});
		// The page status.js already looked up while merging the reading status
		let page = opts.status && opts.status.notionPage !== undefined
			? opts.status.notionPage
			: await findNotionPage(client, dsId, zoteroKey);
		if (page) {
			page = await client.request("PATCH", `pages/${page.id}`, { properties });
		}
		else {
			page = await client.request("POST", "pages", {
				parent: { type: "data_source_id", data_source_id: dsId },
				properties,
			});
		}
		let moving = handedOver();
		if (moving[zoteroKey]) {
			delete moving[zoteroKey];
			Zotero.Prefs.set(PREF + HANDOVER_PREF, JSON.stringify(moving), true);
		}
		ZB.status.notionWritten(opts.status);
		// Image annotations are uploaded just before the blocks that show them are written
		let uploaded = await ZB.images.uploadToNotion(client, data, opts.images, ctx, opts.messages || []);
		// 「重點」 open at the top of the container, every other part a folded toggle (DESIGN.md "Literature note")
		let notionPage = !!(opts.fullText && opts.fullText.notionPage);
		let { keyPoints, sections } = ZB.core.buildNoteSections(uploaded.data, {
			aiMarkdown: opts.ai && opts.ai.md,
			aiModel: opts.ai && opts.ai.model,
			aiGeneratedAt: opts.ai && opts.ai.at,
			study,
			notesMarkdown: opts.notesMarkdown,
			searchCallout: ZB.searchLinks.calloutFor(data, study),
			appraisalMarkdown: opts.appraisal && opts.appraisal.notionMarkdown,
			appraisal: opts.appraisal && opts.appraisal.values,
			colorMeanings: pref("annotations.colorMeanings") || "",
			aiHighlights: opts.aiHighlights,
			target: "notion",
			fullTextNote: notionPage,
		});
		let toBlocks = md => ZB.markdown.mdToNotionBlocks(md, { images: uploaded.ids });
		// The four groups of the Obsidian 看板 (pref notion.groupSections), else one toggle per section
		let toggles = pref("notion.groupSections") === false
			? sections.map(sec => ({ id: sec.id, title: sec.title, color: sec.color || "default", children: toBlocks(sec.md) }))
			: ZB.core.notionToggles(sections, uploaded.data, { notesMarkdown: opts.notesMarkdown, colorMeanings: pref("annotations.colorMeanings") || "" }, toBlocks);
		let { containerId, sectionIds } = await client.replaceManagedSections(page.id, "自動同步區（重新同步會覆寫，個人筆記請寫在此區塊外）",
			ZB.markdown.mdToNotionBlocks(keyPoints), toggles);
		// The form's table as a real Notion table, inside the 文獻評讀表 toggle (it can't go in with the toggle's children)
		if (opts.appraisal) {
			let at = toggles.findIndex(t => t.id === "appraisal" || t.id === "zm-form");
			await ZB.appraisalForm.insertNotionTable(client, at >= 0 && sectionIds[at] ? sectionIds[at] : containerId, opts.appraisal, opts.messages);
		}
		// 「全文筆記」 with the Notion option: the full text as a child page (fulltext.js; never fails the sync)
		if (notionPage) await ZB.fulltext.writeNotion(client, page.id, data, opts.fullText.rendered, opts.messages);
		return page.url;
	}

	// ---------- batch state: stop and resume ----------

	// Manual runs of more than one item keep their unfinished items in a pref, so a batch that was
	// stopped, interrupted (Zotero quit or crashed) or had failures can be resumed later. A single item
	// whose AI note failed is added to it.
	// { action: { targets, ai, aiOf }, remaining: ["libraryID/KEY"], failed: [...], total, running, startedAt }
	// aiOf: { "libraryID/KEY": ai } for the items that need something else than `ai` (absent when none do)
	const BATCH_PREF = "batch.pending";
	let currentBatch = null;

	/** 「請關掉再打開 Obsidian」 while nobody has read it yet, else "". Asking counts as read. */
	function takeStyleNews() {
		if (pref("obsidian.styleNews") !== true) return "";
		Zotero.Prefs.set(PREF + "obsidian.styleNews", false, true);
		return STYLE_LINE;
	}

	function itemRef(item) {
		return `${item.libraryID}/${item.key}`;
	}

	function readPendingBatch() {
		try {
			let batch = JSON.parse(pref(BATCH_PREF) || "null");
			if (!batch || !Array.isArray(batch.remaining) || !Array.isArray(batch.failed)) return null;
			return batch.remaining.length + batch.failed.length ? batch : null;
		}
		catch (e) {
			return null;
		}
	}

	function writePendingBatch(batch) {
		try {
			Zotero.Prefs.set(PREF + BATCH_PREF, batch ? JSON.stringify(batch) : "", true);
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	function pendingCount(batch) {
		return batch ? batch.remaining.length + batch.failed.length : 0;
	}

	/**
	 * Add items to the stop/resume list as failed, so 「繼續未完成的同步」 retries them (ai-batch.js:
	 * batch requests that errored, expired or were canceled). An existing record is kept: targets are
	 * merged, and every item keeps the AI action it was listed with.
	 */
	function addPendingFailures(refs, action) {
		if (!refs.length) return readPendingBatch();
		let batch = readPendingBatch();
		if (!batch) batch = { action: null, remaining: [], failed: [], total: 0, running: false, startedAt: nowISO() };
		batch.action = joinActions([batch.action && [batch.action, [...batch.remaining, ...batch.failed]], [action, refs]]);
		for (let ref of refs) {
			if (batch.remaining.includes(ref) || batch.failed.includes(ref)) continue;
			batch.failed.push(ref);
			batch.total = (batch.total || 0) + 1;
		}
		writePendingBatch(batch);
		return batch;
	}

	/** What an action asks of the AI for one item. */
	function aiFor(action, ref) {
		return (action.aiOf && action.aiOf[ref]) || action.ai;
	}

	const AI_ORDER = ["none", "reuse", "missing", "regenerate"];

	/** One action for several lists, [[action, refs], …] → { targets, ai, aiOf }; an item in two of them keeps the one that asks more. */
	function joinActions(parts) {
		parts = parts.filter(Boolean);
		let ai = parts[0][0].ai;
		let all = new Map();
		for (let [action, refs] of parts) {
			for (let ref of refs) {
				let wants = aiFor(action, ref);
				if (!all.has(ref) || AI_ORDER.indexOf(wants) > AI_ORDER.indexOf(all.get(ref))) all.set(ref, wants);
			}
		}
		let aiOf = {};
		for (let [ref, wants] of all) if (wants !== ai) aiOf[ref] = wants;
		let out = { targets: [...new Set(parts.flatMap(([action]) => [...action.targets]))], ai };
		if (Object.keys(aiOf).length) out.aiOf = aiOf;
		return out;
	}

	/** A single item was synced (targets: where to, null when it failed): off the list when that was all it was listed for; its new AI note isn't written again. */
	function settlePending(item, targets, wroteAI) {
		let batch = readPendingBatch();
		let ref = itemRef(item);
		if (!batch || ![...batch.remaining, ...batch.failed].includes(ref)) return;
		let owed = aiFor(batch.action, ref);
		if (owed === "regenerate" && wroteAI) {
			owed = "missing";
			batch.action.aiOf = Object.assign({}, batch.action.aiOf, { [ref]: owed });
		}
		if (targets && batch.action.targets.every(t => targets.has(t)) && owed !== "regenerate" && (owed !== "missing" || ZB.adapter.getAINote(item))) {
			batch.remaining = batch.remaining.filter(r => r !== ref);
			batch.failed = batch.failed.filter(r => r !== ref);
		}
		writePendingBatch(pendingCount(batch) ? batch : null);
	}

	/** Tools menu: stop the running batch after the item in progress. */
	function cancelBatch() {
		if (!currentBatch || currentBatch.cancelled) return false;
		currentBatch.cancelled = true;
		currentBatch.onCancel();
		return true;
	}

	/** The items of "libraryID/KEY" refs that are still there. */
	function itemsOf(refs) {
		let items = [];
		for (let ref of refs) {
			let slash = ref.indexOf("/");
			let item = Zotero.Items.getByLibraryAndKey(Number(ref.slice(0, slash)), ref.slice(slash + 1));
			if (item && !item.deleted) items.push(item);
		}
		return items;
	}

	/** Tools menu: sync the items a stopped, interrupted or partly failed batch left over. */
	function resumeBatch() {
		let batch = readPendingBatch();
		if (!batch) {
			notify("ZotMax", "沒有未完成的同步。");
			return Promise.resolve();
		}
		let items = itemsOf([...batch.remaining, ...batch.failed]);
		if (!items.length) {
			writePendingBatch(null);
			notify("ZotMax", "未完成的文獻都已刪除，已清除這筆紀錄。");
			return Promise.resolve();
		}
		return run(items, Object.assign({}, batch.action, { resumed: true }));
	}

	/**
	 * 撤稿提醒 (retraction.js): rewrite the Obsidian notes of these items that already exist (no new notes, the AI note
	 * reused, nothing else touched). Does nothing without a vault. Resolves to run's { ok, failed } (failed: the refs
	 * whose rewrite failed, for retraction.js to try again), or undefined when nothing ran.
	 */
	async function refreshNotes(items) {
		let settings;
		try {
			settings = await readSettings();
		}
		catch (e) {
			return;
		}
		if (!settings.vaultPath) return;
		// A background job: only the computer that does the folder's automatic updates rewrites (auto-writer.js)
		return run(items, { targets: ["obsidian"], ai: "reuse", silent: true, existingOnly: true, background: true, job: "retraction" });
	}

	/** Tools menu: forget the unfinished batch. */
	function discardBatch() {
		writePendingBatch(null);
	}

	// ---------- the notes place: an Obsidian vault or a plain folder ----------

	/** Documents (Windows 文件, macOS ~/Documents, the XDG documents folder), else home, + 「ZotMax 筆記」. keys: where to look. */
	function defaultNotesFolder(keys = ["Docs", "XDGDocs", "Home"]) {
		for (let key of keys) {
			try {
				let dir = Services.dirsvc.get(key, Components.interfaces.nsIFile);
				if (dir && dir.path) return PathUtils.join(dir.path, DEFAULT_NOTES_FOLDER);
			}
			catch (e) {
				// not defined on this platform
			}
		}
		return DEFAULT_NOTES_FOLDER;
	}

	/** The notes-place dialog: "use", "pick" or "cancel" (closing it cancels). */
	function placePrompt(win, title, text) {
		let p = Services.prompt;
		let flags = p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1 * p.BUTTON_TITLE_CANCEL
			+ p.BUTTON_POS_2 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_0_DEFAULT;
		let button = p.confirmEx(win, title, text, flags, "用這個資料夾", null, "選別的資料夾…", null, {});
		return button === 0 ? "use" : button === 2 ? "pick" : "cancel";
	}

	async function placePickFolder(win, current) {
		const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
		let fp = new FilePicker();
		fp.init(win, "筆記放在哪個資料夾", fp.modeGetFolder);
		try {
			if (current) fp.displayDirectory = PathUtils.parent(current);
		}
		catch (e) {
			// the folder's parent does not exist yet
		}
		if (await fp.show() !== fp.returnOK) return null;
		return fp.file;
	}

	// ---------- a notes folder that is set but gone ----------

	/**
	 * Is the notes folder of the settings gone (moved, renamed, a drive or a synced folder that isn't connected)? Nothing
	 * may create it then: the notes would start again from nothing. No folder set yet is not a missing one.
	 */
	async function folderMissing(path) {
		if (!path) return false;
		try {
			return !(await IOUtils.exists(path));
		}
		catch (e) {
			return true;
		}
	}

	function folderMissingText(path) {
		return `找不到筆記資料夾：${path}。可能搬走、改名，或隨身碟、雲端硬碟還沒接上。`;
	}

	/** Is `path` the folder `dir`, or in it? Windows and Mac: capitals don't count; Windows: both slashes. */
	function insideFolder(dir, path) {
		let norm = (p) => {
			p = String(p || "").normalize("NFC");
			if (Zotero.isWin) p = p.replace(/\\/g, "/");
			if (Zotero.isWin || Zotero.isMac) p = p.toLowerCase();
			return p.replace(/\/+$/, "") + "/";
		};
		return !!dir && norm(path).startsWith(norm(dir));
	}

	/**
	 * Create a folder for a file of the notes folder: everything that writes there uses this. While the notes folder itself
	 * is gone it throws (code "folder-missing"); a folder somewhere else is just created.
	 */
	async function makeNotesDir(dir) {
		let vault = vaultSettings().vaultPath;
		if (insideFolder(vault, dir) && await folderMissing(vault)) {
			throw Object.assign(new Error(folderMissingText(vault)), { code: "folder-missing" });
		}
		await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
	}

	/** The dialog about a folder that is gone: true to pick again. decline: the other button's words (closing it declines). */
	function askFolder(win, title, text, decline) {
		let p = Services.prompt;
		let flags = p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_0_DEFAULT;
		return p.confirmEx(win, title, text, flags, "重新選資料夾", decline, null, null, {}) === 0;
	}

	/**
	 * For a command the user pressed: the settings as they are while the folder is there (or none is set); when it is gone,
	 * the question, then the settings with the folder picked, or null when the user declined.
	 * opts: win, title, decline (the button's words), more (a sentence added to the question).
	 */
	async function findFolder(settings, { win = null, title = "ZotMax", decline = "先不同步", more = "" } = {}) {
		if (!(await folderMissing(settings.vaultPath))) return settings;
		try {
			if (!win) win = Zotero.getMainWindow();
		}
		catch (e) {
			win = null;
		}
		if (!(await runtime.askFolder(win, title, folderMissingText(settings.vaultPath) + more, decline))) return null;
		let folder = await runtime.pickFolder(win, settings.vaultPath);
		if (!folder) return null;
		try {
			await useNotesFolder(folder);
		}
		catch (e) {
			notify(title, String(e.message || e));
			return null;
		}
		return readSettings();
	}

	/**
	 * Notes go into this folder from now on; it is created when it isn't there. One that is already an Obsidian vault
	 * (it has .obsidian) is used as a vault. Throws, and stores nothing, when it can't be created or refuses files.
	 */
	async function useNotesFolder(folder) {
		try {
			await IOUtils.makeDirectory(folder, { createAncestors: true, ignoreExisting: true });
			let trial = PathUtils.join(folder, `.zotmax-${Date.now()}`);
			await IOUtils.writeUTF8(trial, "");
			await IOUtils.remove(trial);
		}
		catch (e) {
			Zotero.logError(e);
			throw new Error(`「${folder}」不能寫入檔案。`);
		}
		let vault = await isVault(folder);
		// The name in the settings was the other vault's; without one, the folder's name counts
		if (folder !== vaultSettings().vaultPath) Zotero.Prefs.set(PREF + "obsidian.vaultName", "", true);
		Zotero.Prefs.set(PREF + "obsidian.vaultPath", folder, true);
		Zotero.Prefs.set(PREF + "notes.app", vault ? "obsidian" : "folder", true);
	}

	/** Whether Obsidian has opened this folder as a vault. */
	async function isVault(folder) {
		try {
			return await IOUtils.exists(PathUtils.join(folder, ".obsidian"));
		}
		catch (e) {
			return false;
		}
	}

	/**
	 * The plain notes folder has become an Obsidian vault (the student opened it in Obsidian): ask, once per folder,
	 * whether notes should open in Obsidian from now on. Nothing changes without a yes.
	 */
	async function offerObsidian(settings) {
		if (settings.app !== "folder" || pref("notes.vaultAsked") === settings.vaultPath || !(await isVault(settings.vaultPath))) return;
		Zotero.Prefs.set(PREF + "notes.vaultAsked", settings.vaultPath, true);
		if (runtime.askObsidian("這個資料夾已經在用 Obsidian。以後直接用 Obsidian 打開筆記嗎？")) {
			Zotero.Prefs.set(PREF + "notes.app", "obsidian", true);
			refreshPanel();
		}
	}

	function askObsidian(text) {
		let p = Services.prompt;
		let flags = p.BUTTON_POS_0 * p.BUTTON_TITLE_YES + p.BUTTON_POS_1 * p.BUTTON_TITLE_NO + p.BUTTON_POS_0_DEFAULT;
		return p.confirmEx(Zotero.getMainWindow(), "ZotMax", text, flags, null, null, null, null, {}) === 0;
	}

	/**
	 * The notes folder for a command that writes Markdown files (design 1.0.0 §2.2): the settings when a vault
	 * or a plain folder is set. Without one (ask false: null) it asks once whether to use a plain folder
	 * (default 文件／ZotMax 筆記, or one the user picks); accepted, the folder is created, obsidian.vaultPath and
	 * notes.app = "folder" are set and the settings are returned; cancelled, null (the caller returns quietly).
	 * opts: purpose (「進度報告」…, starts the dialog's text), win, ask, readsNotes (the feature reads the literature
	 * notes: say to sync first). A folder that is set but gone: the question about that one, so nothing creates it again.
	 */
	async function notesPlace(headline, opts = {}) {
		let purpose = opts.purpose || "這個功能的結果";
		let settings = await readSettings();
		if (settings.vaultPath) {
			if (opts.ask === false) return (await folderMissing(settings.vaultPath)) ? null : settings;
			return findFolder(settings, { win: opts.win, title: headline || "ZotMax", decline: "先不用" });
		}
		if (opts.ask === false) return null;
		let win = opts.win || null;
		try {
			if (!win) win = Zotero.getMainWindow();
		}
		catch (e) {
			win = null;
		}
		let folder = defaultNotesFolder();
		let text = `${purpose}要存成 Markdown 檔，放在電腦裡的一個資料夾。你還沒有設定筆記位置：要用一般資料夾「${folder}」嗎？`
			+ "之後裝了 Obsidian，用「開啟資料夾為儲存庫」打開這個資料夾就好（設定 → ZotMax → 同步）。";
		if (settings.notionToken) text += "\n\n之後同步時，文獻筆記也會在這裡存一份 Markdown。";
		if (opts.readsNotes) text += `\n\n${purpose}讀的是資料夾裡的文獻筆記：先同步這個分類（同步但不呼叫 AI）再回來。`;
		let choice = await runtime.prompt(win, headline || "ZotMax", text);
		if (choice === "pick") {
			folder = await runtime.pickFolder(win, folder);
			if (!folder) return null;
		}
		else if (choice !== "use") {
			return null;
		}
		try {
			await useNotesFolder(folder);
		}
		catch (e) {
			Zotero.logError(e);
			notify(headline || "ZotMax", `沒辦法建立資料夾「${folder}」：${e.message || e}`);
			return null;
		}
		return readSettings();
	}

	/**
	 * Open a note of the notes folder by its folder-relative path ("40 寫作/進度報告.md"; .md added when the path
	 * has no extension): the file itself in a plain folder (the system's Markdown app), else the obsidian:// link.
	 * Every 「在 Obsidian 開啟」 button goes through here. Returns what it opened ("" when nothing is set).
	 */
	function openNote(settings, rel) {
		settings = settings || vaultSettings();
		let parts = String(rel || "").split("/").filter(Boolean);
		if (!settings.vaultPath || !parts.length) return "";
		if (settings.app === "folder") {
			let path = PathUtils.join(settings.vaultPath, ...parts);
			if (!/\.(md|canvas|base|html|json|csv|bib|txt)$/i.test(path)) path += ".md";
			Zotero.launchFile(path);
			return path;
		}
		let url = ZB.core.obsidianURI(settings.vaultName || PathUtils.filename(settings.vaultPath), parts.join("/"));
		Zotero.launchURL(url);
		return url;
	}

	// ---------- batch runner ----------

	/**
	 * @param {Zotero.Item[]} items
	 * @param {object} action { targets: ["notion","obsidian"], ai: "missing"|"regenerate"|"reuse"|"none", silent, existingOnly,
	 *   aiOf ({ "libraryID/KEY": ai }, for items that need another ai), resumed (the pending list), retry (some of its papers),
	 *   quiet (the start window's sync: no progress window and no messages, its caller shows what happened),
	 *   background (no user command started it: auto-sync, 撤稿提醒; the notes folder is written only by the computer that
	 *   does its automatic updates, auto-writer.js), job (the background job's name for the log: "autoSync" | "retraction"),
	 *   unasked (nobody pressed anything just now: an AI batch that ended; no question about a folder that is gone),
	 *   ownResult (its caller says what went wrong: no window about it), onRetry(text) (a second place for 「…秒後重試」) }
	 * Resolves to { ok, failed: ["libraryID/KEY"], errors: [why: per failed item, and per item whose AI note failed],
	 * written (failed items whose file was written), aiMissing: [refs of items in ok whose AI note failed, one from before
	 * may be there], folderMissing (true: the notes folder is gone, only Notion was written) } once the items were tried (undefined when nothing ran; with the folder gated and nothing else to
	 * write: { ok: 0, failed: every item, gated: true }; the same with folderMissing: true and errors when it is gone).
	 */
	function run(items, action) {
		// Serialize runs so manual and automatic syncs never interleave
		let p = running.then(() => runNow(items, action));
		running = p.catch(() => {});
		// The item pane's panel shows the new links and sync time (sidepanel.js)
		p.then(refreshPanel, refreshPanel);
		return p;
	}

	function refreshPanel() {
		try {
			if (ZB.sidepanel) ZB.sidepanel.refreshAll();
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	/** 「這個 PDF 還沒有書目…」, with the words of Zotero's own right-click menu; "" without such a PDF. */
	function noReferenceLine(items) {
		let count = (items || []).filter(i => i && !i.deleted && !i.parentItem && i.isPDFAttachment && i.isPDFAttachment()).length;
		if (!count) return "";
		let command = "取得屬性資料";
		try {
			command = Zotero.getString("pane.items.menu.recognizeDocument") || command;
		}
		catch (e) {}
		return count === 1
			? `這個 PDF 還沒有書目。按右鍵 →「${command}」，再同步一次。`
			: `有 ${count} 個 PDF 還沒有書目。選取它們，按右鍵 →「${command}」，再同步一次。`;
	}

	async function runNow(items, action) {
		let noReference = action.silent || action.quiet ? "" : noReferenceLine(items);
		// A reference may have arrived while this waited: the paper is another item now
		items = ZB.adapter.toRegularItems((items || []).map(i => ZB.firstPaper.current(i)));
		if (!items.length) {
			if (noReference && featureOn("sync")) notify("ZotMax", noReference);
			return;
		}
		// 「同步到 Obsidian／Notion」 off: nothing is written or sent anywhere
		if (!featureOn("sync")) {
			if (!action.silent) notifyFeatureOff("sync");
			return;
		}
		let settings;
		try {
			settings = await readSettings();
		}
		catch (e) {
			if (action.quiet) throw e;
			notify("ZotMax 設定有誤", String(e.message || e));
			return;
		}
		action = Object.assign({}, action, { targets: new Set(action.targets), aiOf: Object.assign({}, action.aiOf) });
		let asked = new Set(action.targets);
		let tried = items.map(itemRef);
		// Skip a destination that isn't configured; complain only if nothing is left
		let missing = [];
		if (action.targets.has("notion") && !settings.notionToken) {
			action.targets.delete("notion");
			missing.push("Notion integration token");
		}
		// A token whose database is still to come (the start window stores the token first)
		else if (action.targets.has("notion") && !notionTargets(settings).size) {
			action.targets.delete("notion");
			missing.push("Notion database 連結");
		}
		if (action.targets.has("obsidian") && !settings.vaultPath) {
			action.targets.delete("obsidian");
			missing.push("Obsidian vault 路徑");
		}
		// The notes folder is set but gone: asked about, or left alone. Before the AI is called, and nothing creates it
		let folderGone = "";
		// Its files are still to be written, once the folder is back
		let owed = false;
		if (await folderMissing(settings.vaultPath)) {
			let gone = settings.vaultPath;
			let writes = action.targets.has("obsidian");
			let found = null;
			if (writes && !action.silent && !action.quiet && !action.unasked) {
				found = await findFolder(settings, { more: action.targets.has("notion") ? "\n\n按「先不同步」的話，這次只同步到 Notion。" : "" });
			}
			else if (writes && action.silent) {
				ZB.autoWriter.noticeMissing(gone);
			}
			if (found) {
				settings = found;
			}
			else {
				folderGone = folderMissingText(gone);
				// From here on as if none were set: no index, no page, no link into it
				settings.vaultPath = "";
				settings.folderMissing = true;
				action.targets.delete("obsidian");
				owed = writes && !!(action.resumed || action.retry || action.unasked);
				// 撤稿提醒 keeps its own list (retraction.js)
				if (writes && action.silent && !action.existingOnly) rememberMissed(tried);
				if (writes && !action.targets.size) {
					if (action.unasked) {
						addPendingFailures(tried, Object.assign({}, action, { targets: ["obsidian"] }));
						notify("ZotMax", `${folderGone}AI 筆記已經存在 Zotero。資料夾接上以後：工具 → 繼續未完成的 ZotMax 同步。`);
					}
					return { ok: 0, failed: tried, errors: tried.map(() => folderGone), written: 0, aiMissing: [], folderMissing: true };
				}
			}
		}
		// A background run (auto-sync, 撤稿提醒) on a computer that doesn't do the folder's automatic updates: the notes
		// folder is left to that computer (auto-writer.js); Notion still updates. A user command is never gated
		let folderGated = false;
		if (action.background && action.targets.has("obsidian") && !(await ZB.autoWriter.allow(settings, action.job || "autoSync"))) {
			action.targets.delete("obsidian");
			folderGated = true;
		}
		// Nothing left to write: background runs are silent; the items count as not written (retraction.js retries them)
		if (folderGated && !action.targets.size) return { ok: 0, failed: items.map(itemRef), gated: true };
		// Nothing left to write: an AI-notes-only run (the notes stay under the Zotero items), else a notes folder
		let zoteroOnly = false;
		if (!action.targets.size) {
			// Auto-sync, refreshes, batch callbacks: never start AI calls with nowhere to write
			if (action.silent) return;
			// Without a key there is no AI note to keep in Zotero: the paper's note needs a folder, so ask for one
			let aiNotes = settings.llm.enabled && !settings.llm.manual && (action.ai === "regenerate" || (action.ai === "missing" && settings.llm.apiKey));
			if (aiNotes && (!asked.size || asked.has("obsidian"))) {
				zoteroOnly = true;
			}
			// Asked to write nothing (an AI batch's items: their notes are in Zotero already)
			else if (!asked.size) {
				return;
			}
			else if (asked.has("obsidian")) {
				let placed = await notesPlace("ZotMax", { purpose: "文獻筆記" });
				if (!placed) return;
				settings = placed;
				action.targets.add("obsidian");
			}
			else {
				notify("ZotMax", `請先到 設定 → ZotMax 填入：${missing.join("、")}`);
				return;
			}
		}

		let wantsAI = settings.llm.enabled && aiItemCount(items, action) > 0;
		let willGenerate = wantsAI && !settings.llm.manual;
		let withoutAI = false;
		if (willGenerate && !settings.llm.apiKey) {
			if (action.ai === "regenerate") {
				if (!action.silent) ZB.setup.needAI(Zotero.getMainWindow(), { purpose: "note", item: items[0] });
				return;
			}
			// 「同步」 with no AI connected still writes the note: details, abstract, highlights
			action.ai = "reuse";
			action.aiOf = {};
			willGenerate = wantsAI = false;
			withoutAI = true;
		}
		if (wantsAI && settings.llm.manual && !action.silent && action.ai === "regenerate") {
			notify("ZotMax", "目前是「網頁版 AI（複製貼上）」：同步不會產生 AI 筆記。要產生請在文獻上按右鍵 → ZotMax ▸ AI 筆記（複製貼上）。");
		}
		// What this run is to write in the end: with the files that wait for the folder
		let goalTargets = [...action.targets, ...(owed ? ["obsidian"] : [])];
		// Many AI notes with 「使用批次 API」 on: the user picks the Message Batches API or the normal path;
		// the batched items are synced when the batch has ended (ai-batch.js), the others below
		if (willGenerate && ZB.aiBatch.applies(aiItemCount(items, action), action, settings)) {
			let choice = confirmBatchMode(items, action, settings);
			if (!choice) return;
			if (choice === "batch") {
				items = await ZB.aiBatch.submit(items, Object.assign({}, action, { targets: goalTargets }), settings);
				if (!items.length) {
					// Sent off: no longer to be resumed
					if (action.resumed || action.retry) writePendingBatch(batchOf([], action, tried));
					return;
				}
			}
		}
		else if (willGenerate && items.length > 5 && !action.silent) {
			let ok = Services.prompt.confirm(Zotero.getMainWindow(), "ZotMax",
				`即將為最多 ${items.length} 筆文獻呼叫 ${ZB.llm.providerInfo(settings.llm.provider).short}（${settings.llm.model}）產生 AI 筆記，會產生 API 費用。`
				+ batchEstimate(items, action, settings) + "要繼續嗎？");
			if (!ok) return;
		}

		// An open result window about these papers is out of date: its 「再試一次」 would do the work twice
		if (!action.silent && tried.some(ref => resultRefs.includes(ref))) {
			resultRefs = [];
			ZB.report.closeResult();
		}
		let pw = action.silent || action.quiet ? null : new Zotero.ProgressWindow({ closeOnClick: true });
		if (pw) {
			pw.changeHeadline(action.resumed ? "ZotMax：繼續未完成的同步" : "ZotMax");
			pw.show();
		}
		// Only manual batches are tracked; auto-sync runs again on the next change anyway
		let batch = null;
		let goal = Object.assign({}, action, { targets: goalTargets });
		if (!action.silent && (items.length > 1 || action.resumed || action.retry || action.unasked)) {
			batch = batchOf(items.map(itemRef), goal, tried);
			writePendingBatch(batch);
			if (pw && (items.length > 1 || action.resumed)) pw.addDescription("要中途停止：工具 → 停止 ZotMax 同步（處理中的這篇完成後停止）");
		}
		let stopLine = null;
		currentBatch = batch && {
			cancelled: false,
			onCancel() {
				if (pw && !stopLine) {
					stopLine = new pw.ItemProgress("", "正在停止…（處理中的這篇完成後停止）");
				}
			},
		};
		let clients = new Map();
		let wroteAI = false;
		let ctx = {
			schemaCache: new Map(),
			schemaHints: new Set(),
			obsidianIndex: settings.vaultPath ? obsidianIndexCache(settings) : null,
			// Notes this run moved to follow their Zotero collection (old → new link target; vault-layout.js)
			moves: new Map(),
			notion(token) {
				if (!clients.has(token)) clients.set(token, notionClient(token));
				return clients.get(token);
			},
			status: () => {},
			usage: { ledger: {} },
			retry: runtime.retry,
			// { code, message } of the error after which this run calls no AI any more (AI_STOP_CODES)
			aiStop: null,
			aiTimeouts: 0,
			// Paid for and saved: from here on 「重新產生」 is done for this paper, also in the list to resume
			wroteAI(ref) {
				wroteAI = true;
				for (let a of batch ? [action, batch.action] : [action]) {
					if (aiFor(a, ref) === "regenerate") a.aiOf = Object.assign({}, a.aiOf, { [ref]: "missing" });
				}
			},
		};
		let ok = 0;
		let written = 0;
		let failures = [];
		let errors = [];
		// "libraryID/KEY" of the failed items (refreshNotes hands them back to retraction.js)
		let failedRefs = [];
		// The same for the synced items whose AI note is still missing, those not tried after ctx.aiStop included
		let aiMissing = [];
		let aiSkipped = 0;
		// Of aiMissing, and of aiSkipped: those with an AI note from before
		let aiKept = 0;
		let keptSkipped = 0;
		// Failed because the notes folder went away during the run
		let lost = [];
		// Of failedRefs: those whose AI note failed, too
		let aiFailures = [];
		// [{ title, reason, written, ai, kept }] for the window at the end: ai = the note is there, only the AI note isn't
		// (kept: the one from before is)
		let trouble = [];
		let quotes = { total: 0, verified: 0, notFound: 0, unchecked: 0 };
		// Full text sent to the AI as trimmed Markdown (fulltext.js): characters before and after
		let trimmed = { items: 0, raw: 0, sent: 0, cut: [] };
		let cancelled = false;
		for (let item of items) {
			if (currentBatch && currentBatch.cancelled) {
				cancelled = true;
				break;
			}
			let title = item.getField("title") || item.key;
			let line = pw ? new pw.ItemProgress(item.getItemTypeIconName(), title) : null;
			ctx.status = (s) => {
				if (line) line.setText(`${title} — ${s}`);
			};
			try {
				let result = await syncItem(item, Object.assign({}, action, { ai: aiFor(action, itemRef(item)) }), settings, ctx);
				// existingOnly without a note: neither synced nor failed
				if (result.skipped) {
					if (line) line.setProgress(100);
					if (batch) {
						batch.remaining.splice(batch.remaining.indexOf(itemRef(item)), 1);
						writePendingBatch(batch);
					}
					continue;
				}
				ok++;
				let known = syncedThisSession.get(itemRef(item)) || {};
				syncedThisSession.set(itemRef(item), {
					at: nowISO(),
					obsidianPath: result.obsidianPath || known.obsidianPath || "",
					notionUrl: result.notionUrl || known.notionUrl || "",
				});
				if (result.aiError) {
					aiMissing.push(itemRef(item));
					if (result.aiKept) aiKept++;
					// Still in 「繼續未完成的同步」, which writes the AI note when it can
					if (batch) batch.failed.push(itemRef(item));
					if (result.aiSkipped) {
						aiSkipped++;
						if (result.aiKept) keptSkipped++;
					}
					else {
						Zotero.logError(new Error(`AI 筆記：${result.aiError}`));
						errors.push(result.aiError);
						trouble.push({ title, reason: result.aiError, written: true, ai: true, kept: result.aiKept });
					}
				}
				// Only Notion this time: the file is still to come
				else if (owed) {
					batch.failed.push(itemRef(item));
				}
				if (result.quoteCheck) {
					for (let k of Object.keys(quotes)) quotes[k] += result.quoteCheck[k];
				}
				if (result.fullTextStats) {
					trimmed.items++;
					trimmed.raw += result.fullTextStats.raw;
					trimmed.sent += result.fullTextStats.sent;
					trimmed.cut.push(...result.fullTextStats.cut);
				}
				if (line) {
					line.setText(result.messages.length ? `${title} — ${result.messages.join("；")}` : title);
					line.setProgress(100);
				}
			}
			catch (e) {
				Zotero.logError(e);
				failures.push(`${title}：${e.message || e}`);
				errors.push(String(e.message || e));
				trouble.push({ title, reason: String(e.message || e), written: !!e.written, ai: false });
				if (e.written) written++;
				if (e.aiError) aiFailures.push(itemRef(item));
				if (e.folderMissing) lost.push(itemRef(item));
				failedRefs.push(itemRef(item));
				if (batch) batch.failed.push(itemRef(item));
				if (line) {
					line.setText(`${title} — ${e.message || e}`);
					line.setError();
				}
			}
			if (batch) {
				batch.remaining.splice(batch.remaining.indexOf(itemRef(item)), 1);
				writePendingBatch(batch);
			}
		}
		let stoppedByShutdown = !!(currentBatch && currentBatch.shutdown);
		currentBatch = null;
		if (stopLine) {
			stopLine.setText("已停止");
			stopLine.setProgress(100);
		}
		if (batch) {
			// Stopped by the plugin shutting down (Zotero quitting, plugin update): remind at next start
			batch.running = stoppedByShutdown;
			writePendingBatch(pendingCount(batch) ? batch : null);
		}
		// One paper: its missing AI note joins what is left of an earlier run
		let listed = false;
		if (!batch && !action.silent) {
			listed = !action.quiet && !action.ownResult && !!(aiMissing.length || aiFailures.length);
			if (listed) addPendingFailures(tried, goal);
			else settlePending(items[0], ok ? action.targets : null, wroteAI);
		}
		if (action.silent && !action.existingOnly && lost.length) rememberMissed(lost);
		// Gone during the run: nothing below may create it again
		if (settings.vaultPath && await folderMissing(settings.vaultPath)) settings = Object.assign({}, settings, { vaultPath: "", folderMissing: true });
		if (action.targets.has("obsidian") && ok) {
			try {
				await ensureBaseFile(settings);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		// Links to the notes this run moved to another collection's folder; never throws
		if (ctx.moves.size) await ZB.vaultLayout.afterMoves(settings, ctx.moves);
		if (pw) {
			let quoteSummary = items.length > 1 ? ZB.verify.summarize(quotes) : "";
			pw.addDescription(`完成 ${ok} 筆${failures.length ? `，失敗 ${failures.length} 筆` : ""}`
				+ (aiMissing.length > aiKept ? `，${aiMissing.length - aiKept} 筆還沒有 AI 初稿` : "")
				+ (aiKept ? `，${aiKept} 筆的 AI 筆記沒有重寫，原本的還在` : "")
				+ (cancelled ? `，未處理 ${batch.remaining.length} 筆` : "")
				+ (quoteSummary ? `；${quoteSummary}` : ""));
			if (batch && pendingCount(batch)) {
				pw.addDescription(`要接續：工具 → 繼續未完成的 ZotMax 同步（${pendingCount(batch)} 筆${failures.length ? `，含失敗 ${failures.length} 筆` : ""}）`);
			}
			let trimLine = fullTextLine(trimmed);
			if (trimLine) pw.addDescription(trimLine);
			if (folderGone) pw.addDescription(`⚠️ ${folderGone}${action.targets.has("notion") ? "這次只同步到 Notion。" : ""}`);
			if (ctx.aiStop && ctx.aiStop.code !== "daily-limit" && aiSkipped) {
				pw.addDescription(keptSkipped ? `⚠️ ${ctx.aiStop.message}。後面 ${aiSkipped} 篇就沒有再呼叫 AI。`
					: `⚠️ ${ctx.aiStop.message}。後面 ${aiSkipped} 篇就沒有再呼叫 AI。之後再同步一次就會補上。`);
			}
			if (ctx.aiStop && ctx.aiStop.code === "daily-limit") {
				pw.addDescription(aiKept ? "⚠️ OpenRouter 今天的免費額度用完了，後面的文獻只同步、沒有產生 AI 筆記。急的話改用「網頁版 AI（複製貼上）」。"
					: "⚠️ OpenRouter 今天的免費額度用完了，後面的文獻只同步、沒有產生 AI 筆記。額度重置後再同步一次就會補上；急的話改用「網頁版 AI（複製貼上）」。");
			}
			let usageLine = runUsageLine(ctx.usage);
			if (usageLine) pw.addDescription(usageLine);
			if (zoteroOnly) pw.addDescription(ZOTERO_ONLY_LINE);
			if (withoutAI && ok) pw.addDescription(NO_AI_LINE);
			if (noReference) pw.addDescription(noReference);
			pw.startCloseTimer(failures.length || aiMissing.length || cancelled || zoteroOnly || noReference || folderGone ? 15000 : 5000);
		}
		else if (failures.length && !action.quiet) {
			notify("ZotMax 自動同步失敗", failures.slice(0, 3).join("\n"));
		}
		// The progress window closes by itself; what failed stays on screen. Not waited for: the next sync goes on
		if (pw && !action.ownResult && !stoppedByShutdown && (failures.length || aiMissing.length)) {
			let refs = [...failedRefs, ...aiMissing];
			let retry = { targets: goal.targets, ai: action.ai, aiOf: action.aiOf, retry: true };
			resultRefs = refs;
			Promise.resolve(runtime.showResult({
				ok, failed: failures.length, aiMissing: aiMissing.length, aiKept, aiSkipped, trouble,
				left: cancelled ? batch.remaining.length : 0, resumable: listed || !!(batch && pendingCount(batch)),
				// 「再試一次」: these papers and no others; the list to resume keeps the rest
				retry: () => run(itemsOf(refs), retry),
			})).catch(e => Zotero.logError(e));
		}
		// A note is there: the start window no longer waits for the first one (setup.js)
		if ((ok || written) && action.targets.size && ZB.setup.noteWritten) ZB.setup.noteWritten();
		// 「同步時自動更新參考文獻檔」 (export.js); never throws. Not into a folder this run may not write (folderGated)
		if (ok && !folderGated) await ZB.bibliography.afterSync(settings);
		// 概念卡片 after manual runs (concepts.js), before the dashboard lists them; must never fail the sync
		if (ok && !action.silent) {
			try {
				await ZB.concepts.afterSync(settings);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		// The 看板 CSS snippet in the vault (obsidian-style.js): installed once, refreshed when outdated; never throws
		if (ok && settings.vaultPath && !folderGated && ZB.obsidianStyle) {
			let style = await ZB.obsidianStyle.afterSync(settings);
			// Obsidian reads the list of snippets only when it starts. A run without windows leaves the line to the start window or the next run
			if (style && style.status === "written" && style.enabled) Zotero.Prefs.set(PREF + "obsidian.styleNews", true, true);
			let news = !action.silent && !action.quiet && takeStyleNews();
			if (news) notify("ZotMax", news);
		}
		// The collections and references for the ZotMax plugin in Obsidian (companion.js): not waited for; never throws
		if (ok && settings.vaultPath && !folderGated && action.targets.has("obsidian")) {
			ZB.companion.shareProjects(settings);
			ZB.companion.shareReferences(settings);
		}
		// 研究儀表板 after manual runs (dashboard.js); must never fail the sync
		if (ok && !action.silent) {
			try {
				await ZB.dashboard.afterSync(settings);
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		if (ok && settings.vaultPath && !action.silent && !action.quiet) offerObsidian(settings).catch(e => Zotero.logError(e));
		return Object.assign({ ok, failed: failedRefs, errors, written, aiMissing }, folderGone && asked.has("obsidian") ? { folderMissing: true } : {});
	}

	/**
	 * The record of a run about to start; null when there is nothing to list. A new run replaces the one before; 「再試一次」
	 * and an ended AI batch keep the older one's other papers (tried: the refs they started with), as failed.
	 */
	function batchOf(refs, action, tried) {
		let older = action.retry || action.unasked ? readPendingBatch() : null;
		let rest = older ? [...older.remaining, ...older.failed].filter(ref => !tried.includes(ref)) : [];
		if (!refs.length && !rest.length) return null;
		return {
			action: joinActions([refs.length && [action, refs], rest.length && [older.action, rest]]),
			remaining: refs,
			failed: rest,
			total: refs.length + rest.length,
			running: refs.length > 0,
			startedAt: nowISO(),
		};
	}

	/** 「全文：送出 38,900 字（原本 52,300 字，省下 26%：References、Funding）」, or "" when nothing was trimmed. */
	function fullTextLine(t) {
		if (!t || !t.items || t.raw <= t.sent) return "";
		let fmt = n => Number(n).toLocaleString("en-US");
		let saved = Math.round((1 - t.sent / t.raw) * 100);
		let cut = ZB.fulltextMd.describeCut(t.cut);
		return `全文整理成 Markdown 後送給 AI：${fmt(t.sent)} 字（原本 ${fmt(t.raw)} 字，省下 ${saved}%${cut ? `，略過 ${cut}` : ""}）`;
	}

	/** How many of the items this run would generate an AI note for. */
	function aiItemCount(items, action) {
		return items.filter((i) => {
			let ai = aiFor(action, itemRef(i));
			return ai === "regenerate" || (ai === "missing" && !ZB.adapter.getAINote(i));
		}).length;
	}

	/**
	 * Rough cost for the confirm dialog, from the ledger's average tokens per call ("" when unknown).
	 * withBatch: the normal and the Message Batches estimate side by side.
	 */
	function batchEstimate(items, action, settings, withBatch = false) {
		try {
			let n = aiItemCount(items, action);
			let { prices } = readPrices();
			let est = ZB.usage.estimateCost(readLedger(), settings.llm.model, prices, n);
			if (!est) return withBatch ? "\n\n" : "";
			if (withBatch) {
				let batch = ZB.usage.estimateCost(readLedger(), settings.llm.model, prices, n, true);
				return `\n\n預估費用：一般模式約 ${ZB.usage.formatUSD(est.total)}；批次 API 約 ${ZB.usage.formatUSD(batch.total)}`
					+ `（${n} 筆，依過去 ${est.samples} 次呼叫的平均用量估算；實際費用依全文長度與快取命中而定）。\n\n`;
			}
			return `\n\n預估費用：約 ${ZB.usage.formatUSD(est.total)}（${n} 筆 × 每筆約 ${ZB.usage.formatUSD(est.perCall)}，`
				+ `依過去 ${est.samples} 次呼叫的平均用量估算；實際費用依全文長度而定）。\n\n`;
		}
		catch (e) {
			Zotero.logError(e);
			return withBatch ? "\n\n" : "";
		}
	}

	/** Confirm a large AI run with 「使用批次 API」 on: "batch", "normal" or null (cancelled). */
	function confirmBatchMode(items, action, settings) {
		let p = Services.prompt;
		let n = aiItemCount(items, action);
		let text = `即將為 ${n} 筆文獻呼叫 Claude（${settings.llm.model}）產生 AI 筆記，會產生 API 費用。\n\n`
			+ "批次 API 約半價（通常 1 小時內完成，最長 24 小時）；完成後自動寫入 AI 筆記並同步到 Notion／Obsidian，"
			+ "期間可從 工具 → 檢查 AI 批次進度 查看。一般模式立即逐篇產生。"
			+ batchEstimate(items, action, settings, true) + "要用哪一種方式？";
		// Cancel at button 1: closing the dialog also returns 1
		let flags = p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1 * p.BUTTON_TITLE_CANCEL
			+ p.BUTTON_POS_2 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_0_DEFAULT;
		let button = p.confirmEx(Zotero.getMainWindow(), "ZotMax", text, flags,
			"批次 API（約半價）", null, "一般模式（立即產生）", null, {});
		return button === 0 ? "batch" : button === 2 ? "normal" : null;
	}

	/** Run `fn` after any sync in progress, like run() (status.js uses it for the status-only pass). */
	function enqueue(fn) {
		let p = running.then(fn);
		running = p.catch(() => {});
		return p;
	}

	function notify(headline, text) {
		let pw = new Zotero.ProgressWindow({ closeOnClick: true });
		pw.changeHeadline(headline);
		pw.addDescription(text);
		pw.show();
		pw.startCloseTimer(10000);
	}

	// ---------- deleted items ----------

	/**
	 * Items trashed or deleted in Zotero: move their Notion pages to the Notion trash and mark their
	 * Obsidian notes as deleted (the files are kept). `keys` are zotero keys as written to Notion and
	 * Obsidian ("library/KEY", "groups/ID/KEY"). Runs after any sync in progress; returns counts.
	 * opts.background (auto-sync): the notes are marked only by the computer that does the folder's automatic updates
	 * (auto-writer.js); the Notion pages are trashed either way. opts.notesOnly: Notion is left alone.
	 */
	function archiveItems(keys, opts = {}) {
		let p = running.then(() => archiveNow(keys, opts));
		running = p.catch(() => {});
		return p;
	}

	async function archiveNow(keys, opts = {}) {
		keys = [...new Set((keys || []).filter(k => typeof k === "string" && k))];
		let counts = { notion: 0, obsidian: 0 };
		if (!keys.length) return counts;
		let settings;
		try {
			settings = await readSettings();
		}
		catch (e) {
			Zotero.logError(e);
			return counts;
		}
		let errors = [];
		if (settings.notionToken && !opts.notesOnly) {
			try {
				// The page of an item that was replaced belongs to the new one, which may not have reached Notion yet
				let moving = Object.values(handedOver());
				counts.notion = await eachNotionPage(settings, keys.filter(k => !moving.includes(k)), errors, (client, page) => client.trashPage(page.id));
			}
			catch (e) {
				errors.push(`Notion：${e.message || e}`);
			}
		}
		if (opts.background && await folderMissing(settings.vaultPath)) rememberMissed([], keys);
		if (settings.vaultPath && (!opts.background || await ZB.autoWriter.allow(settings, "autoSync"))) {
			try {
				counts.obsidian = await markObsidianNotesDeleted(settings, keys);
			}
			catch (e) {
				errors.push(`Obsidian：${e.message || e}`);
			}
		}
		if (errors.length) {
			errors.forEach(e => Zotero.logError(new Error(e)));
			notify("ZotMax：刪除的文獻同步失敗", errors.slice(0, 3).join("\n"));
		}
		return counts;
	}

	/** fn(client, page) for the Notion pages of these items; resolves to how many. */
	async function eachNotionPage(settings, keys, errors, fn) {
		let client = notionClient(settings.notionToken);
		// A deleted item's collections (and so its route) are unknown: look in every configured database
		let dataSources = new Set();
		for (let db of notionTargets(settings).keys()) {
			try {
				dataSources.add(await client.resolveDataSourceId(db));
			}
			catch (e) {
				errors.push(`Notion：${e.message || e}`);
			}
		}
		let count = 0;
		for (let dsId of dataSources) {
			try {
				// A database the plugin never wrote to has no "Zotero Key" column and none of our pages
				let schema = await client.getSchema(dsId);
				if (schema.props["Zotero Key"] !== "rich_text") continue;
				for (let page of await client.findPagesByZoteroKeys(dsId, keys)) {
					await fn(client, page);
					count++;
				}
			}
			catch (e) {
				errors.push(`Notion：${e.message || e}`);
			}
		}
		return count;
	}

	async function markObsidianNotesDeleted(settings, keys) {
		let index = await buildObsidianIndex(settings);
		let now = nowISO();
		let count = 0;
		for (let key of keys) {
			for (let { path } of index.get(key) || []) {
				let text = await IOUtils.readUTF8(path);
				let marked = ZB.core.markObsidianNoteDeleted(text, { now });
				if (marked !== text) {
					await IOUtils.writeUTF8(path, marked);
					count++;
				}
			}
		}
		return count;
	}

	// Notion pages that are on their way from one item to another (handOver()): { new key: old key }. Kept until a sync of
	// the new item has written the page, however long Notion can't be reached
	const HANDOVER_PREF = "notion.handOver";

	function handedOver() {
		try {
			return JSON.parse(pref(HANDOVER_PREF) || "{}");
		}
		catch (e) {
			return {};
		}
	}

	/** An item's page in a Notion database, or null: by its key, else by that of the item it replaced. */
	async function findNotionPage(client, dsId, key) {
		let from = handedOver()[key];
		return await client.findPageByZoteroKey(dsId, key) || (from ? client.findPageByZoteroKey(dsId, from) : null);
	}

	/**
	 * The note of one item becomes another's (zotero keys): its file gets the new key, its evidence notes too, and its
	 * Notion page is found by the old one, so the next sync renames and fills them and what the user wrote there stays.
	 * For first-paper.js, when a reference arrives after the note. Not queued: call it inside enqueue().
	 */
	async function handOver(from, to) {
		let settings = await readSettings();
		if (notionTargets(settings).size) Zotero.Prefs.set(PREF + HANDOVER_PREF, JSON.stringify(Object.assign(handedOver(), { [to]: from })), true);
		if (settings.vaultPath) {
			for (let { path } of (await buildObsidianIndex(settings)).get(from) || []) {
				let text = await IOUtils.readUTF8(path);
				let link = fullTextLinkOf(text);
				let files = [path, ...(link ? [PathUtils.join(settings.vaultPath, ...link.split("/").filter(Boolean)) + ".md"] : [])];
				for (let file of files) {
					// The key is in the frontmatter, so its first place is the right one (the full-text note: fulltext_of)
					if (await IOUtils.exists(file)) await IOUtils.writeUTF8(file, (await IOUtils.readUTF8(file)).replace(from, to));
				}
			}
			await ZB.evidenceNotes.moveToPaper(settings, from, to);
		}
	}

	// ---------- cross-paper synthesis ----------

	const MAX_SYNTHESIS_ITEMS = 60;

	function stamp(date = new Date()) {
		let p = n => String(n).padStart(2, "0");
		return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}${p(date.getMinutes())}`;
	}

	/**
	 * Compare several items: one LLM call over their AI notes (or abstracts + highlights),
	 * written to Obsidian, Notion (under a chosen parent page) and a Zotero standalone note.
	 * @param {object} scope { label, collection }
	 */
	function runSynthesis(items, scope) {
		let p = running.then(() => runSynthesisNow(items, scope));
		running = p.catch(() => {});
		return p;
	}

	/** A Zotero note of its own about several papers: related to them, in the collection and with the tag if given. */
	async function saveStandaloneNote(html, items, { tag, collection } = {}) {
		let note = new Zotero.Item("note");
		note.libraryID = items[0].libraryID;
		note.setNote(html);
		if (tag) note.addTag(tag);
		if (collection && collection.libraryID === note.libraryID) note.addToCollection(collection.id);
		for (let item of items) {
			if (item.libraryID === note.libraryID) note.addRelatedItem(item);
		}
		await note.saveTx();
		selfModified.add(note.id);
		setTimeout(() => selfModified.delete(note.id), AUTO_SYNC_DELAY_MS * 2);
		return note;
	}

	async function runSynthesisNow(items, scope) {
		if (!featureOn("synthesis")) {
			notifyFeatureOff("synthesis");
			return;
		}
		items = ZB.adapter.toRegularItems(items);
		if (items.length < 2) {
			notify("ZotMax", "文獻比較表至少需要 2 篇文獻。");
			return;
		}
		let settings;
		try {
			settings = await readSettings();
		}
		catch (e) {
			notify("ZotMax 設定有誤", String(e.message || e));
			return;
		}
		if (!settings.llm.apiKey) {
			ZB.setup.needAI(Zotero.getMainWindow(), { purpose: "other" });
			return;
		}
		// The table is written into the notes folder: gone, asked about before the AI is paid
		settings = await findFolder(settings, { title: "ZotMax：文獻比較表", decline: "先不用" });
		if (!settings) return;
		let extra = items.length > MAX_SYNTHESIS_ITEMS ? `（超過 ${MAX_SYNTHESIS_ITEMS} 篇，只會使用前 ${MAX_SYNTHESIS_ITEMS} 篇）` : "";
		items = items.slice(0, MAX_SYNTHESIS_ITEMS);
		let ok = Services.prompt.confirm(Zotero.getMainWindow(), "ZotMax",
			`將用 ${settings.llm.model} 比較 ${items.length} 篇文獻並產生文獻比較表${extra}，會產生一次 API 費用。要繼續嗎？`);
		if (!ok) return;

		let pw = new Zotero.ProgressWindow({ closeOnClick: true });
		pw.changeHeadline("ZotMax：文獻比較表");
		pw.show();
		let line = new pw.ItemProgress("note", `讀取 ${items.length} 篇文獻…`);
		try {
			let sources = [];
			let withoutAI = 0;
			for (let item of items) {
				let data = await ZB.adapter.extractItemData(item, { fullTextLimit: 0 });
				let ai = data.aiNote ? readAINote(data.aiNote.html) : null;
				let aiMarkdown = ai ? ai.md : "";
				if (!aiMarkdown) withoutAI++;
				sources.push({ item, data, aiMarkdown, study: ai ? ai.data : null, annotationsText: ZB.llm.formatAnnotationsForPrompt(data) });
			}
			let { system, user, entries } = ZB.synthesis.buildSynthesisPrompt(sources, {
				systemPrompt: settings.llm.synthesisPrompt,
			});
			line.setText(`AI 分析 ${items.length} 篇文獻中…（可能需要一兩分鐘）`);
			let runTotals = { ledger: {} };
			let result = await ZB.llm.generateText(settings.llm, system, user, (u, i) => fetch(u, i),
				Object.assign({ onRetry: retryStatus(s => line.setText(s)) }, runtime.retry));
			recordAIUsage(result, runTotals);
			let md = result.text.trim();
			let model = result.model || settings.llm.model;
			let generatedAt = new Date().toISOString();
			let title = `文獻比較：${scope.label}（${items.length} 篇）`;
			let outputs = [];
			let errors = [];

			let notionUrl = "";
			if (settings.notionToken && settings.notionSynthesisParent) {
				line.setText("建立 Notion 頁面…");
				try {
					let client = new ZB.notion.NotionClient({ token: settings.notionToken, fetch: (u, i) => fetch(u, i) });
					let blocks = ZB.markdown.mdToNotionBlocks(ZB.synthesis.buildSynthesisPlain(md, entries), { tables: true });
					let page = await client.createChildPage(settings.notionSynthesisParent, `${title} ${stamp()}`, blocks, "📊");
					notionUrl = page.url;
					outputs.push("Notion");
				}
				catch (e) {
					errors.push(`Notion：${e.message || e}`);
				}
			}

			if (settings.vaultPath) {
				line.setText("寫入 Obsidian…");
				try {
					// Link each source to its literature note when that note exists in the vault
					let linkTargets = {};
					let index = obsidianIndexCache(settings);
					for (let [i, src] of sources.entries()) {
						let route = ZB.core.resolveRoute(src.data, settings.rules, settings.defaults);
						let target = await resolveObsidianPath(settings, ZB.core.noteFolder(settings, route, src.data),
							ZB.core.noteBasename(src.data, settings.filenameFormat), src.data, { index });
						if (await IOUtils.exists(target.path)) linkTargets[entries[i].id] = target.relPath.replace(/\.md$/i, "");
					}
					let dir = PathUtils.join(settings.vaultPath, ...ZB.core.vaultFolder(settings, "synthesis"));
					await makeNotesDir(dir);
					let path = PathUtils.join(dir, `${ZB.core.sanitizeFilename(title)} ${stamp()}.md`);
					await IOUtils.writeUTF8(path, ZB.synthesis.buildSynthesisNote(md, entries, {
						title, scope: scope.label, model, generatedAt, notionUrl, linkTargets,
						layout: ZB.core.layoutPref(), studies: sources.map(src => src.study || null),
					}));
					outputs.push("Obsidian");
				}
				catch (e) {
					errors.push(`Obsidian：${e.message || e}`);
				}
			}

			line.setText("存入 Zotero…");
			try {
				await saveStandaloneNote(`<h1>📊 ${escapeHTML(title)}</h1>\n<p><em>由 ${escapeHTML(model)} 於 ${generatedAt} 產生（ZotMax）</em></p>\n`
					+ ZB.markdown.mdToHtml(ZB.synthesis.buildSynthesisPlain(md, entries)), items, { tag: "zotero-bridge-synthesis", collection: scope.collection });
				outputs.push("Zotero 筆記");
			}
			catch (e) {
				errors.push(`Zotero：${e.message || e}`);
			}

			line.setText(`${title} — 已寫入 ${outputs.join("、") || "（無）"}`);
			if (errors.length) {
				line.setError();
				errors.forEach(e => Zotero.logError(new Error(e)));
				pw.addDescription(errors.join("\n"));
			}
			else {
				line.setProgress(100);
			}
			if (withoutAI) pw.addDescription(`其中 ${withoutAI} 篇沒有 AI 筆記，改用摘要與劃線；先產生 AI 筆記可提高比較表品質。`);
			let usageLine = runUsageLine(runTotals);
			if (usageLine) pw.addDescription(usageLine);
			if (settings.notionToken && !settings.notionSynthesisParent) {
				pw.addDescription("想同步到 Notion：請在設定填入「文獻比較表的 Notion 父頁面」。");
			}
			pw.startCloseTimer(errors.length ? 20000 : 10000);
		}
		catch (e) {
			Zotero.logError(e);
			line.setText(`失敗：${e.message || e}`);
			line.setError();
			pw.startCloseTimer(20000);
		}
	}

	function escapeHTML(s) {
		return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
	}

	// ---------- settings-pane helpers ----------

	// ---------- Notion: clients, column IDs, 「把 Notion 欄位改成中文」 ----------

	const PROPERTY_IDS_PREF = "notion.propertyIds";

	function readPropertyIds() {
		try {
			let all = JSON.parse(pref(PROPERTY_IDS_PREF) || "{}");
			return all && typeof all === "object" && !Array.isArray(all) ? all : {};
		}
		catch (e) {
			return {};
		}
	}

	/** Column IDs per data source in a pref (notion.js resolves columns by them first); written only on change. */
	const propertyIdStore = {
		get: dsId => readPropertyIds()[dsId] || {},
		set: (dsId, ids) => {
			let all = readPropertyIds();
			let sorted = o => JSON.stringify(Object.keys(o || {}).sort().map(k => [k, o[k]]));
			if (sorted(all[dsId]) === sorted(ids)) return;
			all[dsId] = ids;
			Zotero.Prefs.set(PREF + PROPERTY_IDS_PREF, JSON.stringify(all), true);
		},
	};

	function notionClient(token) {
		return new ZB.notion.NotionClient({ token, fetch: (u, i) => fetch(u, i), propertyIds: propertyIdStore });
	}

	/** The configured databases: Map input → label. */
	function notionTargets(settings, defaultName = "預設") {
		let targets = new Map();
		if (settings.defaults.notionDatabase) targets.set(settings.defaults.notionDatabase, defaultName);
		for (let rule of settings.rules) {
			if (rule.notionDatabase && !targets.has(rule.notionDatabase)) targets.set(rule.notionDatabase, rule.name || "規則");
		}
		return targets;
	}

	/**
	 * Settings pane 「把 Notion 欄位改成中文」: show every database's renames first, then (after the user
	 * confirms) rename the columns by property ID. The IDs are recorded, so syncs keep finding them.
	 * Returns report lines.
	 */
	async function renameNotionColumns(win) {
		let settings = await readSettings();
		if (!settings.notionToken) throw new Error("請先填入 Notion integration token");
		let targets = notionTargets(settings);
		if (!targets.size) throw new Error("請先填入至少一個 Notion database 連結");
		let client = notionClient(settings.notionToken);
		let plans = [];
		let lines = [];
		for (let [db, label] of targets) {
			try {
				let dsId = await client.resolveDataSourceId(db);
				let plan = ZB.notion.renamePlan(await client.getSchema(dsId));
				plans.push({ dsId, label, plan });
				if (!plan.length) lines.push(`✅ ${label}：欄位已經是中文`);
				for (let skip of plan.skipped) lines.push(`⚠️ ${label}：「${skip.from}」沒有改名（已經有叫「${skip.to}」的欄位）`);
			}
			catch (e) {
				lines.push(`❌ ${label}：${e.message || e}`);
			}
		}
		let todo = plans.filter(p => p.plan.length);
		if (!todo.length) return lines;
		let text = "以下 Notion 欄位會改成中文名稱（只改名字，欄位裡的資料不變；之後同步照常寫入）：\n\n"
			+ todo.map(p => `${p.label}\n` + p.plan.map(step => `  ${step.from} → ${step.to}`).join("\n")).join("\n\n")
			+ "\n\n如果你在 Notion 的公式、篩選或其他整合用到這些欄位名稱，也要跟著改。要改名嗎？";
		if (!Services.prompt.confirm(win || Zotero.getMainWindow(), "把 Notion 欄位改成中文", text)) {
			return [...lines, "已取消，沒有改任何欄位。"];
		}
		for (let p of todo) {
			try {
				await client.renameProperties(p.dsId, p.plan);
				lines.push(`✅ ${p.label}：已改名 ${p.plan.length} 個欄位（${p.plan.map(step => step.to).join("、")}）`);
			}
			catch (e) {
				lines.push(`❌ ${p.label}：${e.message || e}`);
			}
		}
		return lines;
	}

	/** Check the token and every configured database; add missing columns. Returns report lines. */
	// testNotion's report lines; the start window passes its own
	const NOTION_TEST_WORDS = {
		defaultName: "預設",
		ok: (name, added) => `✅ ${name}：連線成功${added.length ? `，已新增欄位 ${added.join("、")}` : "，欄位齊全"}`,
		failed: (name, e) => `❌ ${name}：${e.message || e}`,
	};

	async function testNotion(words = NOTION_TEST_WORDS) {
		let settings = await readSettings();
		if (!settings.notionToken) throw new Error("請先填入 Notion integration token");
		let client = notionClient(settings.notionToken);
		let targets = notionTargets(settings, words.defaultName);
		if (!targets.size) throw new Error("請先填入至少一個 Notion database 連結");
		let lines = [];
		for (let [db, label] of targets) {
			try {
				let dsId = await client.resolveDataSourceId(db);
				let added = await client.ensureSchema(dsId);
				lines.push(words.ok(label, added));
			}
			catch (e) {
				lines.push(words.failed(label, e));
			}
		}
		return lines;
	}

	// ---------- 「幫我建立 Notion 資料庫」 (the settings pane) ----------

	async function notionTokenOrThrow() {
		let token = String((await ZB.secrets.get("notionToken")) || "").trim();
		if (!token) throw new Error("請先填入 Notion integration token");
		return token;
	}

	/** The pages the integration can see, last edited first: [{ id, title, url, icon }] (notion.js listSharedPages). */
	async function listNotionPages() {
		return notionClient(await notionTokenOrThrow()).listSharedPages();
	}

	/**
	 * Create the literature database under a page shared with the integration. Only creates: storing
	 * the link (notion.database) is the caller's, after the user's click. Resolves to { databaseId, dataSourceId, url }.
	 */
	async function createNotionDatabase({ parentPageId, title } = {}) {
		return notionClient(await notionTokenOrThrow()).createLiteratureDatabase({ parentPageId, title });
	}

	/**
	 * Settings pane 「建立新的資料庫…」: the pages the integration sees in a list to pick from
	 * (Services.prompt.select); 確定 creates one database under the picked page, stores its link as the
	 * default database and runs testNotion. Cancel, or no page to pick, creates nothing. Returns report lines.
	 */
	async function createNotionDatabaseFromSettings(win) {
		let pages = await listNotionPages();
		if (!pages.length) {
			return ["❌ 這個 integration 還看不到任何 Notion 頁面，所以沒有地方放資料庫。", `先分享一個頁面給它：${ZB.notion.SHARE_PAGE_HOWTO}`];
		}
		let labels = pages.map(p => `${p.icon ? `${p.icon} ` : ""}${p.title || "（沒有標題的頁面）"}`);
		let current = String(pref("notion.database") || "").trim();
		let text = `ZotMax 會在你選的頁面底下建立「${ZB.notion.DEFAULT_DATABASE_TITLE}」資料庫，同步需要的欄位都會設好，並設成預設資料庫。`
			+ (current ? "\n\n目前的資料庫連結會被換掉（舊資料庫不會被刪除）。" : "")
			+ "\n\n要放在哪個頁面底下？（清單是這個 integration 看得到的頁面，最近編輯的在前面）";
		let out = {};
		if (!Services.prompt.select(win || Zotero.getMainWindow(), "建立新的 Notion 資料庫", text, labels, out)) {
			return ["已取消，沒有建立資料庫。"];
		}
		let page = pages[out.value];
		if (!page) return ["已取消，沒有建立資料庫。"];
		let db = await createNotionDatabase({ parentPageId: page.id });
		Zotero.Prefs.set(PREF + "notion.database", db.url, true);
		let lines = [`✅ 已在「${labels[out.value]}」底下建立資料庫，連結已填入預設資料庫：${db.url}`];
		try {
			lines.push(...await testNotion());
		}
		catch (e) {
			lines.push(`❌ ${e.message || e}`);
		}
		return lines;
	}

	// ---------- menus ----------

	/**
	 * The right-click and Tools menus come from the command catalog (commands.js, menus.js); the
	 * toolbar button (toolbar.js) and 快速指令 (palette.js) from the same catalog.
	 */
	function registerMenus() {
		let icon = rootURI + "content/icons/bridge.svg";
		menuIDs = ZB.menus.register({ pluginID, icon });
	}

	/**
	 * The sync batch for the menus: running (stoppable), active (a batch runs, cancelled or not),
	 * pending (the stopped or interrupted batch record) and count (items it has left).
	 */
	function batchStatus() {
		let pending = readPendingBatch();
		return {
			running: !!currentBatch && !currentBatch.cancelled,
			active: !!currentBatch,
			pending,
			count: pendingCount(pending),
		};
	}

	// ---------- item pane: the ZotMax panel (sidepanel.js) ----------

	/** The panel's render hook, kept here for callers of ZB.main.renderPane (the e2e harness). */
	function renderPane(props) {
		return ZB.sidepanel.render(props);
	}

	// ---------- auto-sync ----------

	// Our own writes and the AI note backups never trigger a sync
	function wantsAutoSync(id) {
		return !selfModified.has(id) && !ZB.adapter.isAIHistoryNote(Zotero.Items.get(id));
	}

	function registerNotifier() {
		notifierID = Zotero.Notifier.registerObserver({
			notify: (event, type, ids, extraData) => {
				if (!pref("autoSync") || !featureOn("sync")) return;
				if (event === "add" || event === "modify") {
					for (let id of ids) {
						if (wantsAutoSync(id)) autoSyncQueue.add(id);
					}
				}
				else if (event === "trash") {
					for (let id of ids) {
						let item = Zotero.Items.get(id);
						if (!item) continue;
						if (item.isRegularItem()) {
							let key = ZB.adapter.zoteroKeyFor(item.libraryID, item.key);
							if (key) archiveQueue.set(key, id);
						}
						// A trashed note or attachment changes what its parent item shows
						else if (wantsAutoSync(id)) {
							autoSyncQueue.add(id);
						}
					}
				}
				else if (event === "delete") {
					// The items are gone by now; Zotero passes { libraryID, key } per ID. Child items
					// (notes, annotations) can't be told apart and simply match no page or note.
					for (let id of ids) {
						let info = extraData && extraData[id];
						let key = info && ZB.adapter.zoteroKeyFor(info.libraryID, info.key);
						if (key) archiveQueue.set(key, null);
					}
				}
				if (!autoSyncQueue.size && !archiveQueue.size) return;
				if (autoSyncTimer) clearTimeout(autoSyncTimer);
				autoSyncTimer = setTimeout(flushAutoSync, AUTO_SYNC_DELAY_MS);
			},
		}, ["item"], "zotero-bridge");
	}

	function flushAutoSync() {
		autoSyncTimer = null;
		// Turned off while the timer ran: nothing goes out
		if (!featureOn("sync")) {
			archiveQueue.clear();
			autoSyncQueue.clear();
			return;
		}
		// Skip trashed items that were restored before the timer fired
		let archive = [...archiveQueue].filter(([, id]) => {
			let item = id !== null && Zotero.Items.get(id);
			return !item || item.deleted;
		}).map(([key]) => key);
		archiveQueue.clear();
		// Checked again here: Zotero reports a new note before saveTx() returns its ID to us
		let items = Zotero.Items.get([...autoSyncQueue].filter(id => Zotero.Items.exists(id) && wantsAutoSync(id)));
		autoSyncQueue.clear();
		// background: the notes folder only on the computer that does its automatic updates (auto-writer.js)
		if (archive.length) archiveItems(archive, { background: true }).catch(e => Zotero.logError(e));
		// Auto-sync never spends LLM tokens: it reuses the stored AI note
		if (items.length) run(items, { targets: ["notion", "obsidian"], ai: "reuse", silent: true, background: true }).catch(e => Zotero.logError(e));
	}

	// Changes that auto-sync could not write because the notes folder was gone: { items: ["libraryID/KEY"], deleted:
	// [zotero key] }, kept over a restart. Looked at every minute until the folder is back
	const MISSED_PREF = "autoSync.missed";
	const MISSED_POLL_MS = 60000;
	let missedTimer = null;

	function readMissed() {
		try {
			let m = JSON.parse(pref(MISSED_PREF) || "{}");
			return { items: m.items || [], deleted: m.deleted || [] };
		}
		catch (e) {
			return { items: [], deleted: [] };
		}
	}

	function writeMissed(missed) {
		Zotero.Prefs.set(PREF + MISSED_PREF, missed.items.length || missed.deleted.length ? JSON.stringify(missed) : "", true);
		watchMissed();
	}

	/** Look again in a minute, while something is left. */
	function watchMissed() {
		if (missedTimer) clearTimeout(missedTimer);
		missedTimer = pref(MISSED_PREF) ? setTimeout(() => {
			writeMissedNotes().catch(e => Zotero.logError(e));
		}, MISSED_POLL_MS) : null;
	}

	function rememberMissed(items, deleted = []) {
		let missed = readMissed();
		writeMissed({ items: [...new Set([...missed.items, ...items])], deleted: [...new Set([...missed.deleted, ...deleted])] });
	}

	/** Is the paper with this zotero key ("library/KEY", "groups/ID/KEY") in Zotero, and not in the trash? */
	function inLibrary(key) {
		let m = /^(?:library|groups\/(\d+))\/([^/]+)$/.exec(key);
		if (!m) return false;
		try {
			let libraryID = m[1] ? Zotero.Groups.getLibraryIDFromGroupID(Number(m[1])) : Zotero.Libraries.userLibraryID;
			let item = libraryID && Zotero.Items.getByLibraryAndKey(libraryID, m[2]);
			return !!item && !item.deleted;
		}
		// The group is gone
		catch (e) {
			return false;
		}
	}

	/** The folder is back: write what auto-sync could not. Nothing, and the list is emptied, once auto-sync is off. */
	async function writeMissedNotes() {
		let missed = readMissed();
		let { vaultPath } = vaultSettings();
		let on = featureOn("sync") && pref("autoSync") && vaultPath;
		if (on && await folderMissing(vaultPath)) {
			watchMissed();
			return;
		}
		if (on) {
			// Back out of the trash meanwhile: no longer deleted. Notion was told when it happened
			let gone = missed.deleted.filter(key => !inLibrary(key));
			if (gone.length) await archiveItems(gone, { background: true, notesOnly: true });
			let items = itemsOf(missed.items);
			if (items.length) await run(items, { targets: ["notion", "obsidian"], ai: "reuse", silent: true, background: true });
			// Gone again meanwhile: all of it once more
			if (await folderMissing(vaultPath)) {
				watchMissed();
				return;
			}
		}
		// Off the list only now: Zotero may close in between
		let now = readMissed();
		writeMissed({ items: now.items.filter(r => !missed.items.includes(r)), deleted: now.deleted.filter(k => !missed.deleted.includes(k)) });
	}

	// ---------- lifecycle ----------

	function init(opts) {
		pluginID = opts.id;
		rootURI = opts.rootURI;
		// Feature switches: once per profile, before anything reads them (features.js)
		try {
			let migrated = ZB.features.migrate();
			if (migrated) Zotero.debug(`ZotMax: feature switches set up (identity ${ZB.features.identity()}${migrated.evidence.length ? `; earlier use: ${migrated.evidence.join(", ")}` : ""})`);
		}
		catch (e) {
			Zotero.logError(e);
		}
		// Move secrets from plain prefs (earlier versions) into the login manager; readers wait for it
		ZB.secrets.migrateFromPrefs().then((names) => {
			if (names.length) Zotero.debug(`ZotMax: moved ${names.join(", ")} from prefs to the login manager`);
		}).catch(e => Zotero.logError(e));
		registerMenus();
		// The ZotMax panel in the item pane and the reader's side pane (sidepanel.js)
		ZB.sidepanel.init({ pluginID, rootURI, chrome: !!opts.chrome });
		ZB.sidepanel.register();
		registerNotifier();
		watchMissed();
		remindInterruptedBatch();
		// Automatic PubMed checks (off unless enabled in the settings)
		ZB.pubmedWatch.init();
		ZB.topicBot.init();
		// 檢索日誌 (search-log.js): notices batches tagged 來源/… for 「補記一筆」; nothing pops up
		ZB.searchLog.init();
		// 撤稿提醒 (retraction.js): rewrites existing notes when Zotero finds a retraction; a sweep 90 s after startup
		ZB.retraction.init();
		// Polling of AI batches submitted earlier (ai-batch.js)
		ZB.aiBatch.init();
		// 讀懂統計: the button in the PDF reader's text-selection popup (stats-explainer.js)
		ZB.statsExplainer.init({ pluginID });
		// 開始使用 ZotMax (setup.js): opens by itself once on a fresh profile, after the main window is ready
		ZB.setup.init({ reason: opts.reason });
		ZB.firstPaper.init();
		// 群島地圖 (planet.js): reads its HTML template from the add-on
		ZB.planet.init({ rootURI, chrome: !!opts.chrome });
		// Word 中文 APA 樣式 (word-style.js): refreshes the styles installed earlier when this version bundles newer ones
		try {
			ZB.wordStyle.init({ rootURI, chrome: !!opts.chrome });
		}
		catch (e) {
			Zotero.logError(e);
		}
		// The ZotMax plugin for Obsidian (companion.js): its files are in the add-on
		ZB.companion.init({ rootURI, chrome: !!opts.chrome });
		// The vault layout (vault-layout.js): picked once, so the item pane finds notes before the first sync
		if (!pref("obsidian.structure")) detectLayout(vaultSettings()).catch(e => Zotero.logError(e));
	}

	// A batch still marked running at startup was cut off by Zotero quitting or crashing
	function remindInterruptedBatch() {
		let batch = readPendingBatch();
		if (!batch || !batch.running) return;
		batch.running = false;
		writePendingBatch(batch);
		(Zotero.uiReadyPromise || Promise.resolve()).then(() => {
			notify("ZotMax：上次的同步沒有完成",
				`還有 ${pendingCount(batch)} 筆文獻沒有同步。要接續：工具 → 繼續未完成的 ZotMax 同步。`);
		}).catch(e => Zotero.logError(e));
	}

	function shutdown() {
		// First: the PDF reader's listener (Zotero can still call it while the plugin is disabled)
		ZB.statsExplainer.shutdown();
		// The batch loop stops before its next item; its pref already lists what is left
		if (currentBatch) Object.assign(currentBatch, { cancelled: true, shutdown: true });
		for (let id of menuIDs) Zotero.MenuManager.unregisterMenu(id);
		menuIDs = [];
		ZB.sidepanel.shutdown();
		if (notifierID) Zotero.Notifier.unregisterObserver(notifierID);
		notifierID = null;
		if (autoSyncTimer) clearTimeout(autoSyncTimer);
		autoSyncTimer = null;
		if (missedTimer) clearTimeout(missedTimer);
		missedTimer = null;
		autoSyncQueue.clear();
		archiveQueue.clear();
		ZB.bibliography.shutdown();
		ZB.pubmedWatch.shutdown();
		ZB.topicBot.shutdown();
		ZB.searchLog.shutdown();
		ZB.retraction.shutdown();
		ZB.aiBatch.shutdown();
		ZB.report.closeResult();
	}

	ZB.main = { init, shutdown, run, runSynthesis, archiveItems, cancelBatch, resumeBatch, discardBatch, readPendingBatch, batchStatus, renderPane, testNotion, readSettings, readAINote, usageReport, resetUsage, runtime,
		// Notion columns: clients that remember column IDs, and 「把 Notion 欄位改成中文」
		notionClient, notionTargets, renameNotionColumns,
		// 「幫我建立 Notion 資料庫」 (setup.js, preferences.js)
		listNotionPages, createNotionDatabase, createNotionDatabaseFromSettings,
		// for ai-batch.js: the full text as Markdown for the AI (fulltext.js)
		prepareFullText,
		// 網頁版 AI: the prompt to copy, the pasted answer saved as the AI note (manual-ai.js)
		manualPrompt, saveManualNote,
		// for status.js
		enqueue, notify, buildObsidianIndex, saveQuietly,
		// for first-paper.js
		handOver, findNotionPage,
		// for sidepanel.js
		noteLinks, vaultSettings,
		// a notes folder that is set but gone (auto-writer.js, status.js, pubmed-watch.js, first-paper.js)
		folderMissing, folderMissingText, findFolder,
		// for every module that writes into the notes folder
		makeNotesDir, insideFolder, saveStandaloneNote,
		// the notes place (design 1.0.0 §2.2): a folder for commands that write files, opening a note, the default folder
		notesPlace, openNote, takeStyleNews, defaultNotesFolder, useNotesFolder, noReferenceLine,
		// for stats-explainer.js (「存到筆記」)
		literatureNote,
		// for the modules whose features can be switched off (features.js)
		notifyFeatureOff,
		// for appraisal-form.js
		markSelfModified,
		// for retraction.js
		refreshNotes,
		// for review-draft.js
		recordAIUsage, runUsageLine, retryStatus,
		// for ai-batch.js
		notesFor, noteOptions, processGeneratedNote, saveGeneratedNote, addPendingFailures, itemRef, aiFor };
})(this);
