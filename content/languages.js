/*
 * ZotMax — its two languages. The code is written in zh-TW; the English edition (content/en/, made by
 * scripts/english.mjs from the same files) says and writes everything in English: interface, notes, folders,
 * tags, AI prompts. bootstrap.js picks the edition at startup (edition()) and loads this file first.
 *
 *   pref language     "" = not chosen: as Zotero's interface on a new profile; a profile used before stays
 *                     zh-TW, whatever Zotero's language is, until the user changes it
 *                     "zh-TW" / "en-US" = chosen (setup wizard, settings), or kept at a first start in English
 *   pref language.switched   the profile has been used in the other language: its status and screening tags are
 *                     then read in both (own(), ownTag()), and so are the few fixed words of a literature
 *                     note's properties (status, direction, overall appraisal); otherwise those two change nothing
 *
 * This file is the same in both editions: it holds each word in both languages (scripts/english.mjs copies it).
 * bootstrap.js reads the prefs through edition(); everything else is ZB.languages.
 */
(function (root) {
	const PREF = "extensions.zotero-bridge.";
	const LANGUAGE_PREF = "language";
	const SWITCHED_PREF = "language.switched";
	const NOTICE_PREF = "language.notice";
	const ZH = "zh-TW";
	const EN = "en-US";
	const LANGUAGES = [[ZH, "中文"], [EN, "English"]];

	// The words ZotMax writes into Zotero tags and note properties and reads back; [zh-TW, en-US], as in the
	// English edition's catalog (test/english.test.cjs compares them)
	const STATUSES = [["待讀", "To read"], ["閱讀中", "Reading"], ["已讀", "Read"], ["已引用", "Cited"], ["已刪除", "Deleted"]];
	const TAG_ROOTS = [["狀態", "Status"], ["篩選", "Screening"], ["排除原因", "Exclusion reason"], ["來源", "Source"]];
	// Databases with a Chinese name (search-log.js SOURCE_ALIASES)
	const SOURCES = [["華藝", "Airiti (華藝)"], ["臺灣博碩士論文", "Taiwan theses (臺灣博碩士論文)"], ["國圖期刊", "Taiwan periodicals (國圖期刊)"]];
	const VALUES = [
		...STATUSES, ...SOURCES,
		["有效", "Effective"], ["無差異", "No difference"], ["有害", "Harmful"], ["不一致", "Inconsistent"],
		["納入", "Include"], ["排除", "Exclude"], ["需更多資訊", "Seek further info"],
	];
	const TAG_WORDS = [
		...STATUSES, ...SOURCES,
		["標題摘要", "Title and abstract"], ["全文", "Full text"],
		["納入", "Include"], ["排除", "Exclude"], ["待定", "Maybe"], ["無法取得", "Not retrieved"], ["重複", "Duplicate"],
		["引文追蹤", "Citation searching"], ["網站", "Websites"], ["機構", "Organisations"],
		["族群不符（wrong population）", "Wrong population"], ["介入不符（wrong intervention）", "Wrong intervention"],
		["結果指標不符（wrong outcome）", "Wrong outcome"], ["研究設計不符（wrong study design）", "Wrong study design"],
		["非全文／研討會摘要（conference abstract）", "Conference abstract or no full text"],
		["語言不符（language）", "Wrong language"], ["重複發表（duplicate publication）", "Duplicate publication"],
	];

	/** Is Zotero's interface Chinese? A Zotero that doesn't say counts as such: nothing changes there. */
	const isChinese = locale => !locale || /^zh\b/i.test(String(locale));

	/**
	 * The edition for this start: { language, chosen, keep }.
	 *   used()  whether the profile has ZotMax settings
	 *   chosen  the pref says so
	 *   keep    write the language down now, because later the profile counts as used
	 */
	function edition({ pref, locale, used }) {
		if (pref === ZH || pref === EN) return { language: pref, chosen: true, keep: false };
		if (isChinese(locale) || used()) return { language: ZH, chosen: false, keep: false };
		return { language: EN, chosen: false, keep: true };
	}

	let language = ZH;
	let chosen = false;
	let switched = false;
	let pluginID = "";

	function init(opts) {
		language = opts.language === EN ? EN : ZH;
		chosen = !!opts.chosen;
		switched = !!opts.switched;
		pluginID = opts.pluginID || "";
	}

	function lookup(pairs, word) {
		let i = language === EN ? 0 : 1;
		let pair = pairs.find(p => p[i] === word);
		return pair ? pair[1 - i] : word;
	}

	/** One of VALUES in this edition's word ("已讀" → "Read"), on a profile used in both languages. */
	function own(value) {
		return switched ? lookup(VALUES, value) : value;
	}

	/**
	 * A ZotMax tag in this edition's words ("篩選/標題摘要/納入" → "Screening/Title and abstract/Include"), as
	 * own(). prefix: the one in the settings, kept as it is when the tag has it.
	 */
	function ownTag(tag, prefix = "") {
		if (!switched) return tag;
		tag = String(tag);
		let mine = prefix && tag.startsWith(prefix);
		let at = mine ? prefix.length : tag.indexOf("/") + 1;
		let head = mine ? prefix : lookup(TAG_ROOTS, tag.slice(0, Math.max(0, at - 1))) + "/";
		if (!at || (!mine && head === tag.slice(0, at))) return tag;
		return head + tag.slice(at).split("/").map((p) => {
			// "已讀 ✅": the emoji after a status stays
			let m = /^(.*?)(\s+[\p{Extended_Pictographic}\uFE0F\u200D]+)?$/u.exec(p);
			return lookup(TAG_WORDS, m[1]) + (m[2] || "");
		}).join("/");
	}

	/**
	 * Fluent (the .ftl files) always speaks Zotero's interface language. With ZotMax chosen in the other one its
	 * messages would mix the two, so the texts written in the code are used as they are. Menus registered with
	 * Zotero's MenuManager take a Fluent ID only: they stay in Zotero's language.
	 */
	function followsZotero() {
		return !chosen || (language === ZH) === isChinese(typeof Zotero === "undefined" ? "" : Zotero.locale);
	}

	/** A length counted in Chinese characters, for this edition's text: English needs about 2.5 letters for one. */
	function wide(n) {
		return language === EN ? Math.round(n * 2.5) : n;
	}

	/** A document's Fluent, or null when ZotMax speaks another language than Zotero. */
	function fluent(doc) {
		return (followsZotero() && doc && doc.l10n) || null;
	}

	/** Give an element that shows its own text already a Fluent message, unless fluent() is off. */
	function mark(el, id, args) {
		if (!followsZotero()) return;
		el.setAttribute("data-l10n-id", id);
		if (args) el.setAttribute("data-l10n-args", JSON.stringify(args));
	}

	// ---------- changing it ----------

	/**
	 * ZotMax in the other language from now on: the choice is kept and the add-on starts again (its files are
	 * read at startup). Nothing after the reload runs in this scope.
	 */
	async function change(id) {
		let set = (key, value) => Zotero.Prefs.set(PREF + key, value, true);
		if (id !== language) set(SWITCHED_PREF, true);
		set(LANGUAGE_PREF, id);
		let { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
		let addon = await AddonManager.getAddonByID(pluginID);
		return addon.reload();
	}

	const WHAT_CHANGES = {
		[EN]: "ZotMax will be in English: its windows, and the notes, folders, tags and AI answers it writes from now on.\n\n"
			+ "Nothing is deleted. A literature note you already have keeps your own text and turns English the next time you sync it. "
			+ "Other pages ZotMax made in Chinese stay as they are, and it starts new ones in English. "
			+ "For a clean start, choose a new, empty notes folder.",
		[ZH]: "ZotMax 會改用中文：視窗，以及之後寫出的筆記、資料夾、標籤和 AI 回答。\n\n"
			+ "不會刪除任何東西。已有的文獻筆記，你自己寫的內容不動，下次同步時改成中文。"
			+ "其他已經用英文產生的頁面會留著，之後另外產生中文的。"
			+ "想要乾淨的開始，請選一個新的空資料夾放筆記。",
	};

	/** Ask before a used profile changes language; the text is in the language it would change to. */
	function confirmChange(win, id) {
		let p = Services.prompt;
		let flags = p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1 * p.BUTTON_TITLE_IS_STRING;
		let labels = id === EN ? ["Switch to English", "Cancel"] : ["改用中文", "取消"];
		return p.confirmEx(win, "ZotMax", WHAT_CHANGES[id], flags, labels[0], labels[1], null, null, {}) === 0;
	}

	/** Once, on a profile that uses the Chinese ZotMax in a Zotero that isn't Chinese: English is there now. */
	function offer(win) {
		if (language !== ZH || chosen || isChinese(Zotero.locale) || Zotero.Prefs.get(PREF + NOTICE_PREF, true)) return false;
		Zotero.Prefs.set(PREF + NOTICE_PREF, "done", true);
		let p = Services.prompt;
		let flags = p.BUTTON_POS_0 * p.BUTTON_TITLE_IS_STRING + p.BUTTON_POS_1 * p.BUTTON_TITLE_IS_STRING;
		return p.confirmEx(win, "ZotMax", "ZotMax now speaks English.\n\n" + WHAT_CHANGES[EN]
			+ "\n\nYou can change this at any time: Settings → ZotMax → 功能／Features → Language.",
		flags, "Switch to English", "Keep Chinese（維持中文）", null, null, {}) === 0;
	}

	const api = {
		LANGUAGE_PREF, SWITCHED_PREF, NOTICE_PREF, LANGUAGES, ZH, EN, PREF,
		VALUES, TAG_ROOTS, TAG_WORDS, edition, init, own, ownTag, wide, isChinese, followsZotero, fluent, mark, change, confirmChange, offer,
		get language() { return language; },
		get chosen() { return chosen; },
	};
	if (typeof module === "object" && module.exports) module.exports = api;
	else (root.ZB = root.ZB || {}).languages = api;
})(this);
