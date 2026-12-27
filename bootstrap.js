/* global Zotero, Services */
var ZB;
// chrome://zotero-bridge/content/ (the review dialog of 文獻自動分類, content/classify-review.xhtml,
// the 快速指令 window, content/palette.xhtml, and the 開始使用 ZotMax window, content/setup.xhtml; also the
// 中文文獻補強 review dialog, content/zh-meta-review.xhtml, the PICO 問題卡 and PICO 表 windows,
// content/pico-card.xhtml and content/pico-table.xhtml, the GRADE 證據確定性 window, content/grade.xhtml, and the AI 筆記（複製貼上） window,
// content/manual-ai.xhtml)
var chromeHandle = null;

const SCRIPTS = ["apa-zh.js", "appraisal-tools.js", "core.js", "query-check.js", "markdown.js", "notion.js", "llm.js", "synthesis.js", "verify.js", "fulltext-md.js", "scanned.js", "usage.js", "secrets.js", "auto-writer.js", "zotero-adapter.js", "retraction.js", "fulltext.js", "export.js", "annotation-images.js", "status.js", "review-draft.js", "screening.js", "pubmed-watch.js", "dashboard.js", "draft-check.js", "citation-chase.js", "checklist.js", "topic-bot.js", "search-links.js", "search-log.js", "search-validation.js", "ai-batch.js", "appraisal-coach.js", "appraisal-form.js", "vocab.js", "pico.js", "grade.js", "progress-report.js", "defense-questions.js", "advisor.js", "concepts.js", "planet.js", "planet-build.js", "gap-cards.js", "records.js", "evidence-notes.js", "companion.js", "project.js", "topics.js", "vault-layout.js", "manual-ai.js", "topic-wizard.js", "classify.js", "zh-meta.js", "word-style.js", "stats-explainer.js", "obsidian-style.js", "stages.js", "features.js", "commands.js", "menus.js", "palette.js", "openrouter-connect.js", "first-paper.js", "setup.js", "report.js", "toolbar.js", "sidepanel.js", "main.js"];

function install() {}

/**
 * Which of ZotMax's two languages this start is in (content/languages.js edition()): the folder its files come
 * from is content/ (zh-TW) or content/en/ (English, made by scripts/english.mjs). English has its own defaults
 * for the names ZotMax writes (folders, tag prefixes): content/en/prefs.js, over those of prefs.js.
 */
function chooseEdition(id, rootURI) {
	let PREF = "extensions.zotero-bridge.";
	let get = key => Zotero.Prefs.get(PREF + key, true);
	Services.scriptloader.loadSubScript(rootURI + "content/languages.js");
	let L = ZB.languages;
	let used = () => Services.prefs.getBranch(PREF).getChildList("").some(key => Services.prefs.prefHasUserValue(PREF + key));
	let edition = L.edition({ pref: get(L.LANGUAGE_PREF), locale: Zotero.locale, used });
	if (edition.keep) Zotero.Prefs.set(PREF + L.LANGUAGE_PREF, edition.language, true);
	L.init(Object.assign(edition, { switched: get(L.SWITCHED_PREF) === true, pluginID: id }));
	if (edition.language === L.ZH) return "content/";
	let defaults = Services.prefs.getDefaultBranch("");
	Services.scriptloader.loadSubScriptWithOptions(rootURI + "content/en/prefs.js", {
		target: {
			pref(name, value) {
				if (typeof value === "string") defaults.setStringPref(name, value);
				else if (typeof value === "boolean") defaults.setBoolPref(name, value);
				else defaults.setIntPref(name, value);
			},
		},
		ignoreCache: true,
	});
	return "content/en/";
}

function registerChrome(rootURI) {
	try {
		let aomStartup = Components.classes["@mozilla.org/addons/addon-manager-startup;1"]
			.getService(Components.interfaces.amIAddonManagerStartup);
		let manifestURI = Services.io.newURI(rootURI + "manifest.json");
		chromeHandle = aomStartup.registerChrome(manifestURI, [["content", "zotero-bridge", "content/"]]);
	}
	catch (e) {
		// Only the review dialog, 快速指令 and 開始使用 ZotMax need it; everything else keeps working
		chromeHandle = null;
		if (typeof Zotero !== "undefined" && Zotero.debug) Zotero.debug(`ZotMax: could not register chrome://zotero-bridge/: ${e}`);
	}
}

// reason: the add-on manager's BOOTSTRAP_REASONS value (ADDON_INSTALL on a new install); the setup
// window (setup.js) decides from it and the profile whether to open by itself
async function startup({ id, version, rootURI }, reason) {
	registerChrome(rootURI);
	let folder = chooseEdition(id, rootURI);
	for (let file of SCRIPTS) {
		Services.scriptloader.loadSubScript(rootURI + folder + file);
	}
	// Exposed so the preferences pane (a separate scope) can call testNotion()
	Zotero.ZoteroBridge = ZB;
	ZB.version = version;
	// The ZotMax panel (sidepanel.js) loads its stylesheet from chrome:// when that is registered
	ZB.main.init({ id, rootURI, chrome: !!chromeHandle, reason });
	// The toolbar button (toolbar.js) loads its stylesheet from chrome:// when that is registered
	ZB.toolbar.init({ rootURI, chrome: !!chromeHandle });
	await Zotero.PreferencePanes.register({
		pluginID: id,
		id: "zotero-bridge-prefs",
		label: "ZotMax",
		image: rootURI + "content/icons/bridge.svg",
		// The page without Fluent IDs when ZotMax speaks another language than Zotero (scripts/english.mjs)
		src: rootURI + (folder === "content/" && !ZB.languages.followsZotero() ? "content/zh/" : folder) + "preferences.xhtml",
		scripts: [rootURI + folder + "preferences.js"],
		stylesheets: [rootURI + "content/preferences.css"],
	});
	for (let win of Zotero.getMainWindows()) {
		onMainWindowLoad({ window: win });
	}
}

function onMainWindowLoad({ window }) {
	window.MozXULElement.insertFTLIfNeeded("zotero-bridge.ftl");
	// The ZotMax panel's stylesheet (item pane and the reader's side pane)
	if (ZB && ZB.sidepanel) ZB.sidepanel.addStylesheet(window);
	// The ZotMax button in the items toolbar (Zotero 11: of the library views there are; see onLibraryViewLoad)
	if (ZB && ZB.toolbar) ZB.toolbar.add(window);
	// Ctrl+Shift+P (⇧⌘P) opens 快速指令
	if (ZB && ZB.palette) ZB.palette.attach(window);
}

// Zotero 11: a window can have several library views (tabs), created after onMainWindowLoad; each has its own
// items toolbar. Zotero 10 never calls these two.
function onLibraryViewLoad({ window, libraryView }) {
	if (ZB && ZB.toolbar) ZB.toolbar.addView(window, libraryView);
}

function onLibraryViewUnload({ window, libraryView }) {
	if (ZB && ZB.toolbar) ZB.toolbar.removeView(window, libraryView);
}

function onMainWindowUnload({ window }) {
	if (ZB && ZB.sidepanel) ZB.sidepanel.removeStylesheet(window);
	if (ZB && ZB.toolbar) ZB.toolbar.remove(window);
	if (ZB && ZB.palette) ZB.palette.detach(window);
	window.document.querySelector('[href="zotero-bridge.ftl"]')?.remove();
}

function shutdown() {
	if (ZB && ZB.main) ZB.main.shutdown();
	for (let win of Zotero.getMainWindows()) {
		onMainWindowUnload({ window: win });
	}
	// Windows that are no longer listed as main windows but still hold the button or the shortcut;
	// the 快速指令 and 開始使用 ZotMax windows close
	if (ZB && ZB.toolbar) ZB.toolbar.shutdown();
	if (ZB && ZB.palette) ZB.palette.shutdown();
	if (ZB && ZB.project) ZB.project.shutdown();
	if (ZB && ZB.setup) ZB.setup.shutdown();
	if (ZB && ZB.firstPaper) ZB.firstPaper.shutdown();
	delete Zotero.ZoteroBridge;
	ZB = undefined;
	if (chromeHandle) {
		chromeHandle.destruct();
		chromeHandle = null;
	}
}

function uninstall() {}
