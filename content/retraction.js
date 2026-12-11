/*
 * ZotMax — 撤稿提醒 (retraction alerts), phase 1.
 *
 * Zotero itself checks the library against Retraction Watch (Zotero.Retractions): isRetracted(item) says whether an
 * item is flagged (false once the user hides the flag in Zotero), getData(item) gives the date, the reasons and the
 * notice links. ZotMax only reads that data and shows it where the user works: the frontmatter keys retraction /
 * retraction_date and a red callout in the Obsidian note (core.js), ⛔ in the PICO 表, the GRADE study list and the
 * 評讀總表, the PRISMA check retractedIncluded and the dashboard's 資料要補 list. It asks how the review handles the
 * paper; it never deletes an item and never changes a screening tag.
 * 只認得有 DOI 或 PMID 的條目：沒有旗標不代表沒有問題。
 *
 * Notes written before Zotero found a retraction (or before 0.41.0) would keep their old text until the next sync,
 * so a sweep compares the retracted items with the ones already written as retracted (retraction.seen) at startup
 * (after 90 s) and after Zotero's refresh/modify item notifications (debounced 30 s), and re-syncs only the changed
 * items whose Obsidian note already exists (main.js refreshNotes: Obsidian only, the AI note reused, no new notes).
 * A note whose rewrite fails is tried again at the next sweep. Turning the switch off forgets retraction.seen, so
 * turning it on again flags the notes a sync rewrote without the flag in between.
 *
 *   extensions.zotero-bridge.feature.retraction          the switch (features.js)
 *   extensions.zotero-bridge.retraction.refreshNotes     the sweep rewrites existing notes (default true)
 *   extensions.zotero-bridge.retraction.seen             refs ("<libraryID>/<KEY>") already written as retracted (JSON)
 *
 * The helpers at the top are pure (Node tests); the rest needs Zotero.
 */
(function (root, factory) {
	if (typeof module === "object" && module.exports) {
		module.exports = factory(require("./core.js"), globalThis);
	}
	else {
		(root.ZB = root.ZB || {}).retraction = factory(root.ZB.core, root);
	}
})(this, function (core, scope) {
	const PREF = "extensions.zotero-bridge.";
	const FEATURE = "retraction";
	const SEEN_PREF = "retraction.seen";
	const REFRESH_PREF = "retraction.refreshNotes";
	const OBSERVER_ID = "zotero-bridge-retraction";
	// Retractions are rare; the oldest refs are dropped beyond this
	const MAX_SEEN = 2000;
	const MAX_REASONS = 8;
	const MAX_URLS = 5;
	const STARTUP_DELAY_MS = 90000;
	const DEBOUNCE_MS = 30000;
	const RETRACTED_MARK = "⛔";
	const LEGEND = "⛔ 已撤稿：Zotero 的撤稿資料（Retraction Watch）標示這篇已撤稿。這篇在你的回顧裡要怎麼處理？";

	// ---------- pure ----------

	/** "YYYY-MM-DD" from a Date (local getters: Zotero parses the SQL date as local) or a date string; else "". */
	function localISODate(d) {
		if (d instanceof Date || Object.prototype.toString.call(d) === "[object Date]") {
			if (isNaN(d.getTime())) return "";
			let pad = n => String(n).padStart(2, "0");
			return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
		}
		let m = /^(\d{4}-\d{2}-\d{2})/.exec(typeof d === "string" ? d.trim() : "");
		return m ? m[1] : "";
	}

	/**
	 * Zotero's getData row (or false/null) → { date, reasons, urls, noticeDOI, noticePMID }: reasons trimmed and
	 * deduped (at most 8), http(s) URLs only (at most 5). Never throws.
	 */
	function normalizeRetraction(raw) {
		let out = { date: "", reasons: [], urls: [], noticeDOI: "", noticePMID: "" };
		if (!raw || typeof raw !== "object") return out;
		try {
			out.date = localISODate(raw.date);
			let reasons = Array.isArray(raw.reasons) ? raw.reasons : [];
			for (let r of reasons) {
				let t = String(r === null || r === undefined ? "" : r).replace(/\s+/g, " ").trim();
				if (t && !out.reasons.includes(t) && out.reasons.length < MAX_REASONS) out.reasons.push(t);
			}
			let urls = Array.isArray(raw.urls) ? raw.urls : [];
			for (let u of urls) {
				let t = String(u === null || u === undefined ? "" : u).trim();
				if (/^https?:\/\/\S+$/i.test(t) && !out.urls.includes(t) && out.urls.length < MAX_URLS) out.urls.push(t);
			}
			if (raw.retractionDOI) out.noticeDOI = String(raw.retractionDOI).trim();
			let pmid = raw.retractionPMID === null || raw.retractionPMID === undefined ? "" : String(raw.retractionPMID).trim();
			if (/^\d+$/.test(pmid)) out.noticePMID = pmid;
		}
		catch (e) {}
		return out;
	}

	/** [{ label, url }]: 撤稿說明 (撤稿說明 2…) for each URL, then 撤稿聲明（DOI）and 撤稿聲明（PubMed）; deduped by URL. */
	function noticeLinks(info) {
		return core.retractionLinks(info);
	}

	/** Refs retracted now but not written yet (added) and written but no longer retracted (removed); sorted. */
	function diffRefs(current, seen) {
		let now = new Set((current || []).map(String));
		let before = new Set((seen || []).map(String));
		return {
			added: [...now].filter(r => !before.has(r)).sort(),
			removed: [...before].filter(r => !now.has(r)).sort(),
		};
	}

	/** The retraction.seen pref → refs ([] for anything that isn't a JSON list); the newest MAX_SEEN kept. */
	function parseSeen(text) {
		try {
			let list = JSON.parse(String(text || "[]"));
			if (!Array.isArray(list)) return [];
			return list.filter(r => typeof r === "string" && r).slice(-MAX_SEEN);
		}
		catch (e) {
			return [];
		}
	}

	// ---------- Zotero ----------

	// Test hooks: setTimeout/clearTimeout (the startup delay and the debounce), now
	let runtime = {
		setTimeout: (fn, ms) => setTimeout(fn, ms),
		clearTimeout: id => clearTimeout(id),
		now: () => new Date(),
	};

	function ZB() {
		return scope.ZB;
	}

	function pref(key) {
		return Zotero.Prefs.get(PREF + key, true);
	}

	// Feature switches (features.js): checked live; always on when this file runs without them (Node tests)
	function featureOn(id = FEATURE) {
		let f = ZB() && ZB().features;
		return !f || f.isEnabled(id);
	}

	function api() {
		try {
			return (typeof Zotero !== "undefined" && Zotero.Retractions) || null;
		}
		catch (e) {
			return null;
		}
	}

	/** Whether this Zotero provides the retraction data at all. */
	function available() {
		try {
			let R = api();
			return !!(R && typeof R.isRetracted === "function");
		}
		catch (e) {
			return false;
		}
	}

	/**
	 * Is the item flagged as retracted? false when the switch is off, the data unavailable or the user hid the flag
	 * in Zotero. The only thing pico.js, grade.js, screening.js and appraisal-form.js call. Never throws.
	 */
	function isRetracted(item) {
		try {
			if (!item || !featureOn() || !available()) return false;
			if (typeof item.isRegularItem === "function" && !item.isRegularItem()) return false;
			return !!api().isRetracted(item);
		}
		catch (e) {
			return false;
		}
	}

	/**
	 * The retraction details of a flagged item (normalizeRetraction's shape), or null when it isn't flagged, the
	 * switch is off or the data is unavailable. A failing getData still gives the empty details, so the flag shows.
	 */
	async function forItem(item) {
		if (!isRetracted(item)) return null;
		let raw = null;
		try {
			let R = api();
			if (typeof R.getData === "function") raw = await R.getData(item);
		}
		catch (e) {
			raw = null;
		}
		return normalizeRetraction(raw);
	}

	function isMap(m) {
		return !!m && Object.prototype.toString.call(m) === "[object Map]";
	}

	function refOf(item) {
		return `${item.libraryID}/${item.key}`;
	}

	function keep(item, R) {
		try {
			return !!item && item.isRegularItem() && !item.deleted && !!R.isRetracted(item);
		}
		catch (e) {
			return false;
		}
	}

	/** "<libraryID>/<KEY>" of every retracted regular item that isn't in the trash. */
	async function retractedRefs() {
		let R = api();
		if (!R || !available()) return [];
		let refs = new Set();
		let map = null;
		try {
			map = R._retractedItems;
		}
		catch (e) {}
		if (isMap(map)) {
			for (let id of map.keys()) {
				let item = null;
				try {
					item = Zotero.Items.get(id);
				}
				catch (e) {}
				if (keep(item, R)) refs.add(refOf(item));
			}
			return [...refs].sort();
		}
		// No internal map: ask each library that has any
		let libraries = [];
		try {
			libraries = Zotero.Libraries.getAll();
		}
		catch (e) {}
		for (let lib of libraries) {
			try {
				if (typeof R.libraryHasRetractedItems === "function" && !R.libraryHasRetractedItems(lib.libraryID)) continue;
				for (let item of await Zotero.Items.getAll(lib.libraryID, true)) {
					if (keep(item, R)) refs.add(refOf(item));
				}
			}
			catch (e) {
				Zotero.logError(e);
			}
		}
		return [...refs].sort();
	}

	function itemFromRef(ref) {
		let slash = String(ref).indexOf("/");
		if (slash < 1) return null;
		try {
			let item = Zotero.Items.getByLibraryAndKey(Number(ref.slice(0, slash)), ref.slice(slash + 1));
			return item && item.isRegularItem() && !item.deleted ? item : null;
		}
		catch (e) {
			return null;
		}
	}

	async function sweepOnce() {
		try {
			if (stopped || !available()) return null;
			// Off: a sync meanwhile writes notes without the flag, so the next sweep after turning it on starts afresh
			if (!featureOn()) {
				if (parseSeen(pref(SEEN_PREF)).length) Zotero.Prefs.set(PREF + SEEN_PREF, "[]", true);
				return null;
			}
			if (!featureOn("sync") || pref(REFRESH_PREF) === false) return null;
			let current = await retractedRefs();
			let seen = parseSeen(pref(SEEN_PREF));
			let { added, removed } = diffRefs(current, seen);
			if (!added.length && !removed.length) return { added, removed, refreshed: 0 };
			// Another computer does the notes folder's automatic updates (auto-writer.js): no rewrite here, and
			// retraction.seen stays as it is, so this computer sweeps fully once it becomes the writer. Asked only
			// when there is something to rewrite, so a sweep with nothing new never claims the folder (two upgraded
			// computers sharing a folder would otherwise both claim it at startup)
			let gate = ZB().autoWriter;
			if (gate) {
				let settings = await ZB().main.readSettings();
				if (settings.vaultPath && !(await gate.allow(settings, "retraction"))) return null;
			}
			let items = [...added, ...removed].map(itemFromRef).filter(Boolean);
			// Only the notes that already exist are rewritten (main.js refreshNotes skips the others)
			let outcome = items.length ? await ZB().main.refreshNotes(items) : null;
			// Zotero is shutting down or the plugin is being replaced: the next start sweeps again
			if (stopped) return null;
			// Recorded only after the rewrite; a note whose rewrite failed keeps its old state, so it is retried
			let failed = new Set(outcome && Array.isArray(outcome.failed) ? outcome.failed.map(String) : []);
			let record = [...current.filter(r => !failed.has(r)), ...removed.filter(r => failed.has(r))].sort();
			Zotero.Prefs.set(PREF + SEEN_PREF, JSON.stringify(record.slice(-MAX_SEEN)), true);
			return { added, removed, refreshed: items.length };
		}
		catch (e) {
			Zotero.logError(e);
			return null;
		}
	}

	let sweeping = null;
	let sweepAgain = false;

	/**
	 * Re-sync the existing notes of items whose retraction state changed since the last sweep. null when the switch,
	 * 同步 or retraction.refreshNotes is off, or the data is unavailable; else { added, removed, refreshed }.
	 * One sweep at a time; a request during a sweep runs once more after it.
	 */
	function sweep() {
		if (sweeping) {
			sweepAgain = true;
			return sweeping;
		}
		sweeping = (async () => {
			let result = null;
			do {
				sweepAgain = false;
				result = await sweepOnce();
			} while (sweepAgain);
			// Cleared here (not in a later then) so a request arriving right after the loop starts a new sweep
			sweeping = null;
			return result;
		})();
		return sweeping;
	}

	let startupTimer = null;
	let debounceTimer = null;
	let observerID = null;
	let prefObserver = null;
	// Set by shutdown: a sweep still running then writes nothing more
	let stopped = false;

	function schedule() {
		if (debounceTimer) runtime.clearTimeout(debounceTimer);
		debounceTimer = runtime.setTimeout(() => {
			debounceTimer = null;
			sweep();
		}, DEBOUNCE_MS);
	}

	/** item notifications: Zotero's 'refresh' when retractions are found or removed, 'modify' when the user hides one. */
	function onItemEvent(event, type) {
		try {
			if (type !== "item" || (event !== "refresh" && event !== "modify")) return;
			if (!featureOn()) return;
			schedule();
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	function init() {
		stopped = false;
		// Nothing to watch on a Zotero without the retraction data
		if (startupTimer || observerID || !available()) return;
		startupTimer = runtime.setTimeout(() => {
			startupTimer = null;
			sweep();
		}, STARTUP_DELAY_MS);
		try {
			observerID = Zotero.Notifier.registerObserver({ notify: onItemEvent }, ["item"], OBSERVER_ID);
		}
		catch (e) {
			Zotero.logError(e);
		}
		// The switch turned off (forget retraction.seen) or on again (flag the existing notes): a sweep either way
		try {
			if (Zotero.Prefs.registerObserver) prefObserver = Zotero.Prefs.registerObserver(PREF + "feature." + FEATURE, schedule, true);
		}
		catch (e) {
			Zotero.logError(e);
		}
	}

	function shutdown() {
		stopped = true;
		if (startupTimer) runtime.clearTimeout(startupTimer);
		if (debounceTimer) runtime.clearTimeout(debounceTimer);
		startupTimer = null;
		debounceTimer = null;
		if (observerID) {
			try {
				Zotero.Notifier.unregisterObserver(observerID);
			}
			catch (e) {}
		}
		observerID = null;
		if (prefObserver) {
			try {
				Zotero.Prefs.unregisterObserver(prefObserver);
			}
			catch (e) {}
		}
		prefObserver = null;
	}

	return {
		FEATURE, MAX_SEEN, RETRACTED_MARK, LEGEND, runtime,
		localISODate, normalizeRetraction, noticeLinks, diffRefs, parseSeen,
		available, isRetracted, forItem, retractedRefs, sweep, init, shutdown,
	};
});
