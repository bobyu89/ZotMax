/*
 * ZotMax end-to-end test harness: a second bootstrap plugin installed next to ZotMax
 * in a throwaway profile (test/e2e/run.sh). It waits for Zotero and the plugin, runs the checks below
 * against the real Zotero (items, PDF worker, login manager, MenuManager, Fluent, preferences window),
 * writes <workDir>/results.json and quits Zotero.
 *
 * It does nothing unless the pref extensions.zb-e2e.workDir is set, so installing it by accident in
 * a real profile is harmless. No network: Notion is never configured and the one LLM call goes to a
 * fetch stub placed in the plugin's own scope.
 */
/* global Zotero, Services, ChromeUtils, Components, IOUtils, PathUtils, Localization, CSS, dump, setTimeout, clearTimeout */

const PLUGIN_ID = "zotero-bridge@bobyu89.github.io";
const PANE_ID = "zotero-bridge-prefs";
// The settings pane's workflow tabs and the sections (data-zb-section) in each, in order
const PANE_TABS = {
	features: ["features"],
	sync: ["obsidian", "notion", "routing", "autosync", "status", "apaZh", "bibliography"],
	organize: ["fulltext", "colors", "concepts", "classify"],
	search: ["topicWizard", "searchLinks", "ncbi", "pubmedWatch", "citationChase", "topicBot", "searchLog", "searchValidation"],
	appraise: ["screening", "retraction", "pico"],
	ai: ["ai", "usage", "advisor", "draftCheck", "gapCards"],
};
const E2E_PREF = "extensions.zb-e2e.";
const ZB_PREF = "extensions.zotero-bridge.";
const TEST_TIMEOUT_MS = 120000;
const TOTAL_TIMEOUT_MS = 15 * 60000;
// What counts as the plugin's own console output: its files (jar:…/zotero-bridge@….xpi!/…),
// its l10n IDs and its name
const PLUGIN_RE = /zotero-bridge@bobyu89\.github\.io|zotero-bridge-[a-z]|zotero-bridge\.ftl|Zotero ?Bridge/;
const Ci = Components.interfaces;

var workDir = "";
var messages = [];
var consoleListener = null;
var finished = false;
var results = null;
var resultsName = "results.json";

function log(text) {
	try {
		dump(`[zb-e2e] ${text}\n`);
	}
	catch (e) {}
}

function delay(ms) {
	return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitFor(fn, what, timeoutMs = 30000, interval = 100) {
	let end = Date.now() + timeoutMs;
	let last;
	while (Date.now() < end) {
		try {
			last = await fn();
			if (last) return last;
		}
		catch (e) {
			last = e;
		}
		await delay(interval);
	}
	throw new Error(`timed out after ${Math.round(timeoutMs / 1000)} s waiting for ${what}`
		+ (last instanceof Error ? ` (last error: ${last.message})` : ""));
}

function check(cond, message) {
	if (!cond) throw new Error(message);
}

function eq(actual, expected, message) {
	if (actual !== expected) {
		throw new Error(`${message} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
	}
}

function errText(e) {
	if (!e) return String(e);
	let s = e.message ? e.message : String(e);
	if (e.stack) s += `\n${String(e.stack).split("\n").slice(0, 6).join("\n")}`;
	return s;
}

/**
 * A plain copy of a value for results.json: arrays and objects become harness-owned copies, so
 * nothing refers to a window (or the plugin's sandbox) that may be gone by the end of the run
 * ("can't access dead object"). Whatever can't be read is replaced by a note, not lost with the rest.
 */
function plain(value, depth = 0) {
	try {
		return JSON.parse(JSON.stringify(value === undefined ? null : value));
	}
	catch (e) {
		// Fall through: copy what can still be read, one value at a time
	}
	try {
		if (value === null || typeof value !== "object") return typeof value === "function" ? undefined : value;
		if (depth > 20) return "[too deep]";
		if (Array.isArray(value)) return Array.from(value, v => plain(v, depth + 1));
		let out = {};
		for (let k of Object.keys(value)) {
			try {
				out[k] = plain(value[k], depth + 1);
			}
			catch (e) {
				out[k] = `[unreadable: ${e}]`;
			}
		}
		return out;
	}
	catch (e) {
		return `[unreadable: ${e}]`;
	}
}

/** results as JSON; a test whose record can't be written is reduced to { name, ok, error }. */
function resultsJSON() {
	let out = {};
	for (let [k, v] of Object.entries(results)) {
		if (k === "tests") {
			out.tests = v.map((t) => {
				try {
					return JSON.parse(JSON.stringify(t));
				}
				catch (e) {
					return { name: t.name, ok: t.ok, error: t.error, unserializable: String(e) };
				}
			});
		}
		else {
			out[k] = plain(v);
		}
	}
	return JSON.stringify(out, null, 2);
}

// ---------- console capture ----------

function describe(msg) {
	let d = { kind: "log", text: "", source: "", stack: "", time: Date.now() };
	try {
		let se = msg.QueryInterface(Ci.nsIScriptError);
		d.text = se.errorMessage;
		d.source = se.sourceName ? `${se.sourceName}:${se.lineNumber}` : "";
		d.category = se.category;
		if (se.innerWindowID) d.innerWindowID = se.innerWindowID;
		if (se.flags & Ci.nsIScriptError.warningFlag) d.kind = "warning";
		else if (se.flags & Ci.nsIScriptError.infoFlag) d.kind = "info";
		else d.kind = "error";
		try {
			if (se.stack) d.stack = String(se.stack).split("\n").slice(0, 8).join("\n");
		}
		catch (e) {}
	}
	catch (e) {
		try {
			d.text = String(msg.message);
		}
		catch (e2) {}
	}
	return d;
}

function isPluginMessage(m) {
	return PLUGIN_RE.test(`${m.text}\n${m.source}\n${m.stack}`);
}

function pluginErrors(list, allow) {
	return list.filter(m => m.kind === "error" && isPluginMessage(m) && !(allow && allow.test(`${m.text}\n${m.source}`)));
}

function startCapture() {
	consoleListener = {
		QueryInterface: ChromeUtils.generateQI(["nsIConsoleListener"]),
		observe(msg) {
			try {
				messages.push(describe(msg));
			}
			catch (e) {}
		},
	};
	Services.console.registerListener(consoleListener);
}

function stopCapture() {
	if (!consoleListener) return;
	try {
		Services.console.unregisterListener(consoleListener);
	}
	catch (e) {}
	consoleListener = null;
}

/** Every console message so far: the console's buffer, Zotero's error list and what we captured. */
function startupMessages() {
	let early = [];
	try {
		early = Services.console.getMessageArray().map(describe);
	}
	catch (e) {}
	let zoteroErrors = [];
	try {
		zoteroErrors = Zotero.getErrors(false).map(describe);
	}
	catch (e) {}
	let seen = new Set();
	return [...early, ...zoteroErrors, ...messages].filter((m) => {
		let k = `${m.kind}|${m.text}|${m.source}`;
		if (seen.has(k)) return false;
		seen.add(k);
		return true;
	});
}

// ---------- helpers on the real Zotero ----------

function zb() {
	return Zotero.ZoteroBridge;
}

function mainWindow() {
	return Zotero.getMainWindow();
}

function setPref(key, value) {
	Zotero.Prefs.set(ZB_PREF + key, value, true);
}

async function dbTags(itemID) {
	return (await Zotero.DB.columnQueryAsync(
		"SELECT name FROM itemTags JOIN tags USING (tagID) WHERE itemID=?", [itemID])) || [];
}

async function createItem(type, fields, creators, tags, collectionID) {
	let item = new Zotero.Item(type);
	item.libraryID = Zotero.Libraries.userLibraryID;
	for (let [k, v] of Object.entries(fields)) item.setField(k, v);
	if (creators) item.setCreators(creators);
	for (let t of tags || []) item.addTag(t);
	if (collectionID) item.setCollections([collectionID]);
	await item.saveTx();
	return item;
}

async function listFiles(dir) {
	try {
		return await IOUtils.getChildren(dir);
	}
	catch (e) {
		return [];
	}
}

/** findNote() in dir and its subfolders (the organized layout puts notes under 10 文獻/<collection>). */
async function findNoteDeep(dir, key, depth = 0) {
	let hit = await findNote(dir, key);
	if (hit || depth > 6) return hit;
	for (let path of await listFiles(dir)) {
		if (PathUtils.filename(path).startsWith(".") || /\.[a-z0-9]+$/i.test(path)) continue;
		try {
			if ((await IOUtils.stat(path)).type !== "directory") continue;
		}
		catch (e) {
			continue;
		}
		hit = await findNoteDeep(path, key, depth + 1);
		if (hit) return hit;
	}
	return null;
}

/** The vault note whose frontmatter has zotero_key "library/<key>". */
async function findNote(dir, key) {
	for (let path of await listFiles(dir)) {
		if (!path.endsWith(".md")) continue;
		let text = await IOUtils.readUTF8(path);
		if (text.includes(`zotero_key: "library/${key}"`)) return { path, text };
	}
	return null;
}

function frontmatter(text) {
	let m = /^---\n([\s\S]*?)\n---/.exec(text);
	return m ? m[1] : "";
}

function fmValue(fm, key) {
	let m = new RegExp(`^${key}:[ \\t]*(.*)$`, "m").exec(fm);
	return m ? m[1].trim().replace(/^"(.*)"$/, "$1") : undefined;
}

// 1.1.0 auto-writer (content/auto-writer.js): the marker naming the computer that does the folder's background writes
const AUTO_WRITER_MARKER = ".zotmax/auto-writer.json";
const FOREIGN_WRITER = { deviceId: "e2eOtherPC01", name: "E2E 研究室桌機", claimedAt: "2026-09-01T12:00:00.000Z" };

/** The open start windows (content/setup.js). */
function setupWindows() {
	return openWindows(uri => uri === zb().setup.DIALOG_URL);
}

/** The start window once it shows a screen ("start", "ready", "ai", "place", …). */
async function startWindow(screen, timeoutMs = 15000) {
	return waitFor(() => {
		let w = setupWindows()[0];
		return w && w.document.querySelector(`#zb-setup [data-zb-screen="${screen}"]`) && w;
	}, `screen ${screen} of the start window`, timeoutMs);
}

/** The vault's auto-writer marker as JSON, null when there is none. */
async function readAutoWriterMarker(vault) {
	let path = PathUtils.join(vault, ...AUTO_WRITER_MARKER.split("/"));
	if (!(await IOUtils.exists(path))) return null;
	return JSON.parse(await IOUtils.readUTF8(path));
}

/**
 * Open the ZotMax toolbar menu as a click does, read what it shows (visible group IDs, entry
 * IDs and translated labels), close it again.
 */
async function openToolbarMenu(button) {
	// Not ownerGlobal: a plugin's scope no longer sees it in Zotero 11 (Firefox 153)
	let win = button.ownerDocument.defaultView;
	let popup = button.querySelector("menupopup");
	check(popup, "the toolbar button has no menupopup");
	// Another window of ours may be in front: no menu opens in a window behind it
	win.focus();
	await waitFor(() => Services.focus.activeWindow === win, "the main window to be in front", 10000);
	popup.openPopup(button, "after_start", 0, 0, false, false);
	try {
		await waitFor(() => popup.state === "open", "the ZotMax toolbar menu to open", 10000);
		// Fluent translates the entries asynchronously
		await win.document.l10n.translateFragment(popup);
		let shown = el => !el.hidden;
		let groups = [...popup.querySelectorAll("[data-zb-group]")].filter(shown);
		// Entries at every depth: top level, inside a stage bundle (檢索 ▸ …) and under 更多…
		let entries = [...popup.querySelectorAll("[data-zb-entry]")].filter(shown);
		let menus = [...popup.querySelectorAll("[data-zb-bundle], [data-zb-more]")].filter(shown);
		let named = [...groups, ...menus, ...entries];
		return {
			groups: groups.map(el => el.getAttribute("data-zb-group")),
			entries: entries.map(el => el.getAttribute("data-zb-entry")),
			labels: named.map(el => `${el.getAttribute("data-l10n-id")}: ${el.getAttribute("label") || ""}`),
			untranslated: named.filter(el => !(el.getAttribute("label") || "").trim()).map(el => el.getAttribute("data-l10n-id")),
		};
	}
	finally {
		popup.hidePopup();
		await waitFor(() => popup.state === "closed", "the ZotMax toolbar menu to close", 10000);
	}
}

const ctx = { l10nSourceErrors: [] };

// ---------- tests ----------

const TESTS = [
	{
		name: "ZotMax is installed and enabled (AddonManager)",
		async fn(d) {
			const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
			let addon = await AddonManager.getAddonByID(PLUGIN_ID);
			check(addon, `AddonManager does not know ${PLUGIN_ID}: the .xpi in <profile>/extensions was not picked up at startup`);
			Object.assign(d, {
				id: addon.id, name: addon.name, version: addon.version, isActive: addon.isActive, userDisabled: addon.userDisabled,
				appDisabled: addon.appDisabled, scope: addon.scope, type: addon.type,
			});
			check(addon.type === "extension", `add-on type is ${addon.type}, not "extension"`);
			check(addon.isActive, `the plugin is installed but not active (userDisabled=${addon.userDisabled}, appDisabled=${addon.appDisabled}, `
				+ `softDisabled=${addon.softDisabled}); appDisabled usually means Zotero rejected manifest.json (strict_min_version/strict_max_version)`);
			eq(addon.version, ctx.expectedVersion, "installed plugin version differs from manifest.json");
			// The display name is ZotMax; the ID stays the one earlier versions (Zotero Bridge) installed
			// under, so they update in place and keep their settings and keys
			eq(addon.name, "ZotMax", "add-on name (manifest.json name)");
			eq(addon.id, "zotero-bridge@bobyu89.github.io", "add-on ID");
		},
		// Startup errors are judged by "no plugin errors in the console during startup" (against the baseline)
		allowUnattributed: ["uncaught exception: undefined", "uncaught exception: undefined"],
	},
	{
		name: "Zotero.ZoteroBridge is set and has every module",
		async fn(d) {
			await waitFor(() => zb(), "Zotero.ZoteroBridge (set at the end of bootstrap.js startup(); "
				+ "if it never appears startup() threw — see the plugin errors)", 60000);
			let ZB = zb();
			eq(ZB.version, ctx.expectedVersion, "ZB.version (from bootstrap startup's version param)");
			const MODULES = {
				apaZh: ["formatReference", "isChineseItem", "options"],
				appraisalTools: ["getTool", "toolsForDesign", "findToolByName", "summarize", "toMarkdownTable", "toCSV", "toJSON", "fromJSON"],
				core: ["buildObsidianNote", "resolveRoute", "buildBaseFile", "buildNoteSections", "colorMeanings"],
				markdown: ["htmlToMd", "mdToHtml"],
				notion: ["NotionClient", "resolveSchema", "renamePlan", "pageProperty", "newDatabaseProperties", "friendlyError"],
				llm: ["generateNote", "extractStudyData"],
				synthesis: [],
				verify: ["verifyQuotes"],
				scanned: ["classifyFullText", "prepareAIInput", "countChars"],
				fulltextMd: ["toMarkdown", "trimForAI", "markHighlights", "buildFullTextNote", "notionChunks"],
				usage: ["recordUsage"],
				secrets: ["get", "set", "clear", "migrateFromPrefs", "createStore", "geckoBackend"],
				autoWriter: ["parseMarker", "buildMarker", "decide", "mergeGitignore", "deviceId", "deviceName", "hostName", "state", "allow", "claim", "rename", "gitRoot", "gitignoreStatus", "writeGitignore"],
				adapter: ["extractItemData", "paneData", "saveAINote", "getAINote", "toRegularItems"],
				fulltext: ["prepare", "render", "verifyAIHighlights", "writeObsidian", "writeNotion", "runMarkitdown"],
				bibliography: ["exportLibrary", "exportCollections", "citekeyFor", "forCompanion", "afterSync"],
				images: ["collect"],
				status: ["runPass", "prepare", "setItemStatus"],
				reviewDraft: ["run"],
				screening: ["setDecision", "generateReport", "dedupCollection"],
				pubmedWatch: ["init", "shutdown", "runAll"],
				dashboard: ["update", "afterSync", "runFromMenu"],
				concepts: ["update", "afterSync", "dashboardSection", "runFromMenu"],
				classify: ["parseRules", "evaluate", "parseTopics", "suggest", "defaultPicks", "planApply", "apply", "undoLast", "readLastRun", "review", "renderReview", "run"],
				zhMeta: ["analyze", "itemData", "findingsFor", "paneCount", "buildPlan", "defaultPicks", "review", "renderReview", "apply", "undoLast", "readLastRun", "run"],
				obsidianStyle: ["css", "versionOf", "enableIn", "install", "afterSync", "describe"],
				planet: ["findPlanets", "planetData", "levelHint", "fillTemplate", "planetSection", "planetCanvas", "writeMap", "writeCanvas", "openForCollection", "init", "todayPick"],
				planetBuild: ["proposeIslands", "planBuild", "readLast", "run", "undoLast"],
				topics: ["groupTopics", "topicStats", "topicSection", "homeSection", "buildPage", "writeAll", "afterDashboard"],
				vaultLayout: ["planMigration", "linkMap", "rewriteLinks", "plan", "apply", "detect", "relocate", "afterMoves", "run"],
				manualAI: ["promptText", "cleanAnswer", "checkAnswer", "renderWindow", "promptFor", "run"],
				grade: ["normalizeTable", "certainty", "hints", "summary", "sofMarkdown", "sofCSV", "sofHTML", "renderWindow", "tableFor", "saveTable", "studyRows", "dialog", "writeFiles", "open"],
				wordStyle: ["styleInfo", "isNewer", "describe", "init", "install", "refreshInstalled", "status", "runFromMenu"],
				pico: ["normalizeCard", "composeQuestion", "checkCard", "matchCard", "cardMarkdown", "tableRow", "tableMarkdown", "tableCSV", "tableHTML", "noteSection", "renderCard", "renderTable",
					"cardFor", "saveCard", "deleteCard", "prismaSection", "openCard", "exportTable", "cardDialog", "tableDialog"],
				citationChase: ["chaseCollection", "chaseItems", "importChecked", "decodeRounds", "nextSeeds", "roundStats"],
				topicBot: ["parseEFetch", "scoreCandidate", "buildBotNote", "islandProfiles", "suggestIsland", "readBots", "botFor", "setup", "run", "runAll", "islandsFor", "importChecked", "init", "shutdown", "testDetail",
					"outcomeTerms", "gradeFlag"],
				searchLog: ["normalizeEntry", "mergeEntries", "reconcile", "prismaS", "buildLogNote", "read", "append", "summaryFor", "entryForm", "open", "exportPrismaS", "init", "shutdown"],
				searchValidation: ["queryChoices", "pickDefaults", "benchmarkTerm", "recallResult", "missedTerms", "overlapTable", "buildValidationNote", "savedQueries", "open", "run"],
				retraction: ["available", "isRetracted", "forItem", "retractedRefs", "sweep", "init", "shutdown"],
				vocab: ["normalizeVocab", "seedVocab", "pubmedQuery", "cinahlQuery", "zhQuery", "keywordTable", "addAliasTerms", "renderVocab"],
				queryCheck: ["tokenize", "parse", "lint", "explainTranslation", "countSentence", "picoHints", "isUserQuery", "checkTest"],
				searchLinks: ["buildTarget", "itemTargets", "noteCallout", "calloutFor", "renderPaneRow", "quickSearch", "menuTargets", "relatedFor", "showMore", "openTarget"],
				aiBatch: ["submit", "check", "cancelAll", "init", "shutdown", "batchParams", "parseResults"],
				appraisalForm: ["renderPaneRow", "syncInfo", "saveRecord", "stateFor", "exportSummary", "exportCollections"],
				appraisalCoach: ["readiness", "buildPrompt", "parseResponse", "verifyItems", "compare", "decide", "summaryLine", "run", "runFromCommand", "renderRowButton", "renderFormSection", "blockedReason"],
				progressReport: ["run", "askOptions", "logStatusChange", "latestReport"],
				advisor: ["candidateQuestions", "decisionCarry", "parseDecisions", "appendDecision", "candidateFacts", "quoteFlagsBlock", "addDecision", "updateDefense"],
				defenseQuestions: ["defenseQuestions", "defenseNote", "parseAnswers"],
				draftCheck: ["draftParagraphs", "extractCitations", "checkDraft", "healthNote", "open", "run"],
				gapCards: ["arguableGaps", "gapQuery", "buildCard", "cardStatus", "thinRationale", "cardIndex", "refreshAll", "open"],
				topicWizard: ["promptText", "parseAnswer", "mergeTerms", "classifyMesh", "buildVocab", "buildQuery", "botFields", "open"],
				features: ["isEnabled", "rawValue", "identity", "applyIdentity", "matchesIdentity", "closestIdentity", "snapshot", "restore", "migrate", "gateMenus"],
				commands: ["get", "execute", "fromWindow", "fromContext", "isVisible", "availability", "paletteEntries", "search", "normalize", "openSettings"],
				menus: ["register", "buildEntries", "toolsEntries"],
				palette: ["open", "close", "render", "localize", "localizeStrings", "waitForDialog", "attach", "detach", "shutdown", "shortcutLabel"],
				setup: ["init", "shutdown", "open", "close", "needAI", "waiting", "noteWritten", "readerOpened", "decide", "evidence", "readKey"],
				firstPaper: ["init", "candidate", "paperOf", "pickPDF", "place", "preparePlace", "make", "lookUpAgain", "preview", "openPDF", "current", "shutdown"],
				openrouterConnect: ["createConnector", "geckoListen", "inspectKey", "text"],
				toolbar: ["init", "add", "remove", "shutdown", "update"],
				project: ["model", "markdownBlock", "plainText", "gather", "blockFor", "collectionForPath", "open", "close", "shutdown"],
				sidepanel: ["init", "register", "render", "refreshAll", "reveal", "addStylesheet", "removeStylesheet", "shutdown", "targetItem"],
				statsExplainer: ["init", "register", "shutdown", "explain", "explainCurrentSelection", "simplify", "saveToNote", "paneView", "renderPane", "onSelectionPopup", "methodsExcerpt", "checkExplanation", "appendStatsNote"],
				main: ["init", "shutdown", "run", "readSettings", "renderPane", "noteLinks", "saveQuietly", "renameNotionColumns", "notionClient", "notionTargets", "handOver", "prepareFullText", "batchStatus", "listNotionPages", "createNotionDatabase", "createNotionDatabaseFromSettings",
					"refreshNotes", "notesPlace", "openNote", "defaultNotesFolder", "useNotesFolder", "noReferenceLine"],
			};
			let missing = [];
			for (let [mod, fns] of Object.entries(MODULES)) {
				if (!ZB[mod]) {
					missing.push(`ZB.${mod}`);
					continue;
				}
				for (let fn of fns) {
					if (typeof ZB[mod][fn] !== "function") missing.push(`ZB.${mod}.${fn}()`);
				}
			}
			d.modules = Object.keys(ZB).sort();
			check(!missing.length, `missing in the plugin scope: ${missing.join(", ")} (a content/*.js file failed to load, or bootstrap.js SCRIPTS is out of date)`);
			// Let startup's async work settle (secrets migration, the interrupted-batch reminder)
			await delay(3000);
		},
		// Still part of startup (it waits for startup() to finish): the l10n-registration errors can
		// arrive here instead of in the first test; the startup test judges them against the baseline
		allowUnattributed: ["uncaught exception: undefined", "uncaught exception: undefined"],
	},
	{
		name: "no plugin errors in the console during startup",
		async fn(d) {
			let all = startupMessages();
			let errors = all.filter(m => m.kind === "error");
			let errs = pluginErrors(all);
			d.consoleErrors = errors.slice(0, 10);
			d.pluginWarnings = all.filter(m => m.kind === "warning" && isPluginMessage(m)).slice(0, 20);
			check(!errs.length, `the plugin logged ${errs.length} error(s) while starting: `
				+ errs.slice(0, 3).map(m => `${m.text} (${m.source})`).join(" | "));
			// Errors without a source can't be attributed: compare with Zotero started without the plugin
			let baseline = null;
			try {
				baseline = JSON.parse(await IOUtils.readUTF8(PathUtils.join(workDir, "baseline.json")));
				let reg = baseline.diag && baseline.diag.registerMockSource;
				ctx.l10nSourceErrors = Array.isArray(reg) ? reg : [];
				// Sometimes the mock registration logs nothing within the wait, yet the same Zotero shows
				// the cause: re-translating its main window rejects with `undefined`. Registering the
				// plugin's l10n source re-translates the window, and that rejection then surfaces as
				// "uncaught exception: undefined" (no source, so it can't be ours)
				if (!ctx.l10nSourceErrors.length && baseline.diag && baseline.diag.translateRoots === "rejected: undefined") {
					ctx.l10nSourceErrors = ["uncaught exception: undefined"];
				}
				d.baselineDiagnostics = baseline.diag;
			}
			catch (e) {
				d.baseline = `no baseline.json (${e.message || e})`;
			}
			if (baseline) {
				let known = new Set(baseline.errors.map(m => m.text));
				d.baselineErrors = baseline.errors.map(m => m.text);
				// Zotero without the plugin logs these as soon as any l10n source is registered, which
				// Zotero.Plugins.registerLocales() does for every plugin with a locale/ folder
				// (as often as one registration logs them: the plugin's source is registered once at startup)
				let allowance = ctx.l10nSourceErrors.slice();
				d.explainedByL10nSourceRegistration = [];
				let extra = errors.filter((m) => {
					if (isPluginMessage(m) || known.has(m.text)) return false;
					let i = allowance.indexOf(m.text);
					if (i === -1) return true;
					allowance.splice(i, 1);
					d.explainedByL10nSourceRegistration.push(m.text);
					return false;
				});
				d.notInBaseline = extra;
				check(!extra.length, `console error(s) at startup that Zotero without the plugin does not log: `
					+ extra.slice(0, 3).map(m => `${m.text} (${m.source || "no source"})`).join(" | "));
			}
		},
	},
	{
		name: "menus are registered with Zotero.MenuManager",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		async fn(d) {
			let manager = Zotero.MenuManager && Zotero.MenuManager._menuManager;
			check(manager && Array.isArray(manager.options), "cannot read Zotero.MenuManager registrations (_menuManager.options) — MenuManager API changed?");
			let mine = manager.options.filter(o => o.pluginID === PLUGIN_ID);
			// One registration per menu, generated from the command catalog (content/commands.js, menus.js)
			const EXPECTED = {
				"zotero-bridge-item": "main/library/item",
				"zotero-bridge-collection": "main/library/collection",
				"zotero-bridge-tools": "main/menubar/tools",
			};
			d.registered = mine.map(o => `${o.menuID} → ${o.target}`);
			let problems = [];
			for (let [id, target] of Object.entries(EXPECTED)) {
				let full = CSS.escape(`${PLUGIN_ID}-${id}`);
				let opt = mine.find(o => o.menuID === full || o.menuID === id);
				if (!opt) problems.push(`${id} not registered (registerMenu() returned false — see "MenuAPI:" warnings in zotero.log)`);
				else if (opt.target !== target) problems.push(`${id} has target ${opt.target}, expected ${target}`);
			}
			let unexpected = mine.filter(o => !Object.keys(EXPECTED).some(id => o.menuID === id || o.menuID === CSS.escape(`${PLUGIN_ID}-${id}`)));
			if (unexpected.length) problems.push(`registrations besides the three menus: ${unexpected.map(o => o.menuID).join(", ")}`);
			// The right-click menus: one 「ZotMax ▸」 submenu each; at most two levels below it
			for (let id of ["zotero-bridge-item", "zotero-bridge-collection"]) {
				let opt = mine.find(o => o.menuID === id || o.menuID === CSS.escape(`${PLUGIN_ID}-${id}`));
				if (!opt) continue;
				if (opt.menus.length !== 1 || opt.menus[0].menuType !== "submenu" || opt.menus[0].l10nID !== "zotero-bridge-menu") {
					problems.push(`${id}: not one ZotMax submenu (${opt.menus.map(m => m.l10nID || m.menuType).join(", ")})`);
					continue;
				}
				for (let child of opt.menus[0].menus) {
					if ((child.menus || []).some(m => m.menuType === "submenu")) problems.push(`${id}: ${child.l10nID} has a third level`);
				}
			}
			// The Tools menu: settings, 快速指令, and the batch entries (shown only while they apply)
			let tools = mine.find(o => o.target === "main/menubar/tools");
			d.tools = tools ? tools.menus.map(m => m.l10nID) : [];
			let toolsWant = ["zotero-bridge-menu-settings", "zotero-bridge-menu-palette", "zotero-bridge-menu-resume", "zotero-bridge-menu-stop",
				"zotero-bridge-menu-discard", "zotero-bridge-menu-ai-batch-check", "zotero-bridge-menu-ai-batch-cancel"];
			if (JSON.stringify(d.tools) !== JSON.stringify(toolsWant)) problems.push(`Tools menu entries ${JSON.stringify(d.tools)}, expected ${JSON.stringify(toolsWant)}`);
			check(!problems.length, problems.join("; "));
			// Every l10n ID used by the menus, for the Fluent check
			ctx.l10n = ctx.l10n || new Map();
			let walk = (menus) => {
				for (let m of menus || []) {
					if (m.l10nID) ctx.l10n.set(m.l10nID, m.l10nArgs || null);
					walk(m.menus);
				}
			};
			for (let o of mine) walk(o.menus);
			d.l10nIDs = ctx.l10n.size;
		},
	},
	{
		name: "preferences pane is registered",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		async fn(d) {
			let pane = (Zotero.PreferencePanes.pluginPanes || []).find(p => p.id === PANE_ID);
			check(pane, `Zotero.PreferencePanes has no pane "${PANE_ID}" (register() in bootstrap startup failed)`);
			// Zotero keeps a plain-text label as rawLabel (label is for Fluent IDs); accept either
			// (older/newer Zotero versions differ in the property name, so fall back to any field holding it)
			let label = pane.rawLabel || pane.label || Object.values(pane).find(v => typeof v == "string" && v == "ZotMax");
			d.paneKeys = Object.keys(pane).map(String);
			Object.assign(d, { pluginID: pane.pluginID, src: pane.src, scripts: Array.from(pane.scripts || [], String), label: String(label), rawLabel: String(pane.rawLabel), l10nLabel: String(pane.label) });
			eq(pane.pluginID, PLUGIN_ID, "pane pluginID");
			eq(label, "ZotMax", "pane label (the settings sidebar entry)");
			check(/content\/preferences\.xhtml$/.test(pane.src), `pane src is ${pane.src}`);
			check((pane.scripts || []).some(s => /content\/preferences\.js$/.test(s)), "pane scripts do not include content/preferences.js");
		},
	},
	{
		name: "item pane section is registered",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		async fn(d) {
			let data = Zotero.ItemPaneManager.customSectionData;
			let mine = Array.from(data.options || []).filter(o => o.pluginID === PLUGIN_ID);
			d.sections = mine.map(o => String(o.paneID));
			eq(mine.length, 1, "number of item pane sections registered by the plugin");
			let section = mine[0];
			check(/zotero-bridge-ai-note$/.test(section.paneID), `unexpected paneID ${section.paneID}`);
			check(typeof section.onRender === "function", "section has no onRender hook");
			check(section.header && section.header.l10nID, "section header has no l10nID");
			check(section.sidenav && section.sidenav.l10nID, "section sidenav has no l10nID");
			ctx.paneKey = section.paneID;
			ctx.l10n = ctx.l10n || new Map();
			ctx.l10n.set(section.header.l10nID, null);
			ctx.l10n.set(section.sidenav.l10nID, null);
		},
	},
	{
		name: "Fluent strings resolve for every l10n ID (en-US and zh-TW)",
		needs: ["menus are registered with Zotero.MenuManager", "item pane section is registered"],
		async fn(d) {
			// Also every message the plugin ships, so zh-TW can't silently miss one
			let root = await Zotero.Plugins.getRootURI(PLUGIN_ID);
			let ftl = await Zotero.File.getResourceAsync(root + "locale/en-US/zotero-bridge.ftl");
			for (let m of ftl.matchAll(/^([a-z][a-z0-9-]*)\s*=/gm)) {
				if (!ctx.l10n.has(m[1])) ctx.l10n.set(m[1], null);
			}
			let ids = [...ctx.l10n.keys()];
			let args = { count: 3, reason: "E2E", name: "E2E", preset: "guided", req: "sync", color: "yellow", feature: "E2E", query: "E2E", shortcut: "E2E", error: "E2E", date: "2026-12-11" };
			let report = {};
			let problems = [];
			for (let locale of ["en-US", "zh-TW"]) {
				let l10n;
				try {
					l10n = new Localization(["zotero-bridge.ftl"], false, undefined, [locale]);
				}
				catch (e) {
					problems.push(`new Localization(…, ["${locale}"]) failed: ${e}`);
					continue;
				}
				let msgs = await l10n.formatMessages(ids.map(id => ({ id, args })));
				let missing = [];
				let oldName = [];
				ids.forEach((id, i) => {
					let m = msgs[i];
					let text = m && (m.value || (m.attributes || []).map(a => a.value).join(""));
					if (!text || !text.trim()) missing.push(id);
					else if (/Zotero Bridge/.test(text)) oldName.push(id);
				});
				report[locale] = { checked: ids.length, missing, oldName };
				if (missing.length) problems.push(`${locale}: no text for ${missing.join(", ")}`);
				if (oldName.length) problems.push(`${locale}: the old name Zotero Bridge shows in ${oldName.join(", ")}`);
				let [label] = await l10n.formatMessages([{ id: "zotero-bridge-menu-settings" }]);
				report[locale].sample = label && label.attributes && label.attributes[0] && String(label.attributes[0].value);
				if (!/^ZotMax /.test(report[locale].sample || "")) problems.push(`${locale}: Tools menu settings entry is ${JSON.stringify(report[locale].sample)}, expected it to start with ZotMax`);
			}
			// The main window must have the FTL linked (bootstrap onMainWindowLoad)
			let doc = mainWindow().document;
			let link = doc.querySelector('link[rel="localization"][href="zotero-bridge.ftl"]');
			if (!link) problems.push("main window has no <link rel=\"localization\" href=\"zotero-bridge.ftl\"> (onMainWindowLoad did not run insertFTLIfNeeded)");
			let docMsgs = await doc.l10n.formatMessages(ids.map(id => ({ id, args })));
			let docMissing = ids.filter((id, i) => !docMsgs[i]);
			if (docMissing.length) problems.push(`main window document.l10n cannot format ${docMissing.join(", ")}`);
			d.locales = report;
			check(!problems.length, problems.join("; "));
		},
	},
	{
		name: "menus render with translated labels (MenuManager.updateMenuPopup)",
		needs: ["menus are registered with Zotero.MenuManager"],
		async fn(d) {
			let win = mainWindow();
			let doc = win.document;
			let rendered = {};
			let problems = [];
			for (let target of ["main/library/item", "main/library/collection", "main/menubar/tools"]) {
				let popup = doc.createXULElement("menupopup");
				(doc.querySelector("popupset") || doc.documentElement).append(popup);
				try {
					Zotero.MenuManager.updateMenuPopup(popup, target, {
						getContext: () => ({ items: [], collectionTreeRows: [], tabType: "library", tabSubType: undefined }),
						tabType: "library",
						skipGrouping: true,
					});
					// Open the submenus as Gecko does (popupshowing builds their entries): the 「ZotMax ▸」
					// submenu, then the variant submenus inside it (篩選, 在醫學資料庫搜尋)
					let opened = new Set();
					for (let round = 0; round < 3; round++) {
						for (let sub of popup.querySelectorAll("menupopup")) {
							if (opened.has(sub)) continue;
							opened.add(sub);
							sub.dispatchEvent(new win.Event("popupshowing"));
						}
					}
					d.submenusOpened = (d.submenusOpened || 0) + opened.size;
					let ours = [...popup.querySelectorAll("[data-l10n-id]")].filter(e => e.dataset.l10nId.startsWith("zotero-bridge-"));
					// Labels with variables get their args in onShowing; give them some here
					for (let el of ours) {
						if (!el.dataset.l10nArgs) el.dataset.l10nArgs = JSON.stringify({ count: 3, reason: "E2E", name: "E2E" });
					}
					await doc.l10n.translateFragment(popup);
					rendered[target] = ours.map(e => `${e.dataset.l10nId}: ${e.getAttribute("label")}`);
					if (!ours.length) problems.push(`${target}: no ZotMax menu elements were created`);
					// The submenus' entries were built too: stage captions and commands from the catalog
					if (target !== "main/menubar/tools" && !ours.some(e => e.dataset.l10nId.startsWith("zotero-bridge-stage-"))) {
						problems.push(`${target}: the ZotMax submenu built no entries when it opened`);
					}
					for (let el of ours) {
						if (!(el.getAttribute("label") || "").trim()) problems.push(`${target}: ${el.dataset.l10nId} has no label after translation`);
					}
				}
				finally {
					popup.remove();
				}
			}
			d.rendered = rendered;
			check(!problems.length, problems.join("; "));
		},
	},
	{
		name: "toolbar button in the main window: place, label, icon, size, translated menu, keyboard, switch",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		async fn(d) {
			let win = mainWindow();
			let doc = win.document;
			let T = zb().toolbar;
			let button = await waitFor(() => doc.getElementById(T.BUTTON_ID),
				"the ZotMax toolbar button (bootstrap onMainWindowLoad → ZB.toolbar.add)", 10000);
			eq(doc.querySelectorAll("#" + T.BUTTON_ID).length, 1, "toolbar buttons in the main window");
			d.parent = button.parentNode && button.parentNode.id;
			eq(d.parent, "zotero-items-toolbar", "the toolbar holding the button");
			eq(button.previousElementSibling && button.previousElementSibling.id, "zotero-tb-note-add", "the button's neighbour on the left");
			eq(button.getAttribute("aria-label"), "ZotMax", "aria-label");
			eq(button.getAttribute("tooltiptext"), "ZotMax", "tooltiptext");
			eq(button.getAttribute("type"), "menu", "button type");
			check(button.classList.contains("zotero-tb-button"), "the button lacks Zotero's zotero-tb-button class");
			check(!button.hidden, "the button is hidden although 工具列按鈕 is on");
			// toolbar.css is applied: the plugin's icon, at the size of Zotero's own buttons
			d.listStyleImage = win.getComputedStyle(button).listStyleImage;
			check(/bridge\.svg/.test(d.listStyleImage), `list-style-image is ${d.listStyleImage} (is content/toolbar.css loaded?)`);
			let note = doc.getElementById("zotero-tb-note-add");
			let size = (el) => {
				let r = el.getBoundingClientRect();
				return `${Math.round(r.width)}x${Math.round(r.height)}`;
			};
			d.size = size(button);
			d.noteAddSize = size(note);
			eq(d.size, d.noteAddSize, "button size (width x height) compared with Zotero's 新增筆記 menu button");
			let icon = button.querySelector(".toolbarbutton-icon");
			let noteIcon = note.querySelector(".toolbarbutton-icon");
			if (icon && noteIcon) {
				d.iconSize = size(icon);
				eq(d.iconSize, size(noteIcon), "icon size compared with 新增筆記");
			}
			// The menu as a click opens it: labelled groups, every entry translated, 設定… last
			let menu = await openToolbarMenu(button);
			d.menu = menu.labels;
			check(menu.groups.length > 0, "no group shows in the toolbar menu");
			check(!menu.untranslated.length, `toolbar menu entries without a label: ${menu.untranslated.join(", ")}`);
			eq(menu.entries[menu.entries.length - 1], "settings", "last entry of the toolbar menu");
			eq(menu.entries[0], "palette", "first entry of the toolbar menu (快速指令…)");
			eq(menu.entries[1], "project", "second entry of the toolbar menu (研究專案頁…)");
			// Keyboard: Zotero's arrow-key row continues from 新增筆記 to the button and back
			note.focus();
			note.dispatchEvent(new win.KeyboardEvent("keydown", { key: Zotero.arrowNextKey, bubbles: true, cancelable: true }));
			eq(doc.activeElement && doc.activeElement.id, T.BUTTON_ID, "focus after ArrowNext on 新增筆記");
			button.dispatchEvent(new win.KeyboardEvent("keydown", { key: Zotero.arrowPreviousKey, bubbles: true, cancelable: true }));
			eq(doc.activeElement && doc.activeElement.id, "zotero-tb-note-add", "focus after ArrowPrevious on the button");
			note.blur();
			// The 工具列按鈕 switch hides it live
			try {
				zb().features.setEnabled("toolbarButton", false);
				await waitFor(() => button.hidden, "the button to hide with 工具列按鈕 off", 5000);
			}
			finally {
				Zotero.Prefs.clear(ZB_PREF + "feature.toolbarButton", true);
			}
			await waitFor(() => !button.hidden, "the button to come back with 工具列按鈕 on", 5000);
		},
	},
	{
		name: "Zotero 11: a second library tab and a second main window each get the toolbar button; closing the tab removes it (Zotero 10 has neither)",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		timeout: 90000,
		async fn(d) {
			let win = mainWindow();
			let T = zb().toolbar;
			let tabs = win.Zotero_Tabs;
			d.libraryTabs = !!tabs.addLibraryTab;
			if (!tabs.addLibraryTab) {
				check(!/^1[1-9]\./.test(Zotero.version), "no Zotero_Tabs.addLibraryTab in Zotero 11 or later");
				return;
			}
			let count = w => w.document.querySelectorAll("." + T.BUTTON_CLASS).length;
			let views = win.ZoteroPane.libraryViews.length;
			let selected = tabs.selectedID;
			let second = null;
			let tabID = tabs.addLibraryTab({ select: true });
			try {
				await waitFor(() => win.ZoteroPane.libraryViews.length === views + 1 && count(win) === views + 1, "a button in the second library tab", 15000);
				let view = win.ZoteroPane.libraryView;
				let toolbar = view.getElement("zotero-items-toolbar");
				d.toolbar = toolbar.id;
				check(toolbar.id !== "zotero-items-toolbar", "the new tab is not the active library view");
				let button = toolbar.querySelector("." + T.BUTTON_CLASS);
				check(button, "no button in the active tab's toolbar");
				eq(button.previousElementSibling, view.getElement("zotero-tb-note-add"), "the button's neighbour on the left");
				check(/bridge\.svg/.test(win.getComputedStyle(button).listStyleImage), "toolbar.css does not reach the second button");
				let box = button.getBoundingClientRect();
				let note = view.getElement("zotero-tb-note-add").getBoundingClientRect();
				eq(`${Math.round(box.width)}x${Math.round(box.height)}`, `${Math.round(note.width)}x${Math.round(note.height)}`, "button size compared with 新增筆記");
				let menu = await openToolbarMenu(button);
				check(menu.groups.length > 0 && !menu.untranslated.length, "the second button's menu is empty or untranslated");

				second = Zotero.openMainWindow();
				if (second && second.then) second = await second;
				second = await waitFor(() => Zotero.getMainWindows().find(w => w !== win), "a second main window", 15000);
				await waitFor(() => count(second) === 1, "a button in the second main window", 20000);
			}
			finally {
				if (second && !second.closed) second.close();
				tabs.close(tabID);
				tabs.select(selected);
			}
			await waitFor(() => Zotero.getMainWindows().length === 1, "the second main window to close", 15000);
			await waitFor(() => count(win) === views, "the closed tab's button to go", 15000);
			await waitFor(() => T.windowCount === 1, "the closed window to be forgotten", 15000);
		},
	},
	{
		name: "快速指令 opens from chrome://zotero-bridge/, finds 分類 (switched off in 🎓, after the runnable results), closes with Esc; Ctrl/Cmd+Shift+P opens it",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		timeout: 60000,
		async fn(d) {
			let P = zb().palette;
			let win = mainWindow();
			let dialog = null;
			try {
				let view = null;
				dialog = await P.open(win, { onOpen: (w, v) => {
					view = v;
				} });
				check(dialog && view, "ZB.palette.open() did not show the palette (see the plugin errors)");
				let doc = dialog.document;
				d.url = doc.documentURI;
				eq(doc.documentURI, P.DIALOG_URL, "palette window URL");
				await waitFor(() => /ZotMax/.test(doc.title), "the palette window title to name ZotMax", 10000);
				d.title = String(doc.title);
				let root = doc.getElementById(P.DIALOG_ROOT);
				// palette.css is applied (registered chrome package)
				d.rootDisplay = dialog.getComputedStyle(root).display;
				eq(d.rootDisplay, "flex", "display of #zb-palette (is palette.css loaded?)");
				let input = doc.getElementById("zb-pal-input");
				eq(input.getAttribute("role"), "combobox", "role of the search field");
				check(doc.querySelector('label[for="zb-pal-input"]'), "the search field has no label");
				d.groups = [...root.querySelectorAll(".zb-pal-group-title")].map(t => t.textContent);
				check(d.groups.length >= 5, `group titles: ${JSON.stringify(d.groups)}`);
				// Type 分類 as a user does
				input.focus();
				input.value = "分類";
				input.dispatchEvent(new dialog.Event("input", { bubbles: true }));
				let options = [...root.querySelectorAll('[role="option"]')];
				d.results = options.slice(0, 5).map(o => `${o.getAttribute("data-zb-entry")}: ${o.querySelector(".zb-pal-name").textContent}`);
				check(options.length > 0, "no results for 分類");
				// 自動分類 is off in 🎓 (選用): it is still found, after the commands that can run
				check(options.some(o => o.getAttribute("data-zb-entry") === "classify"), `分類 does not find 自動分類: ${JSON.stringify(d.results)}`);
				check(!options[0].hasAttribute("aria-disabled"), `the first result for 分類 is switched off: ${JSON.stringify(d.results)}`);
				eq(options[0].getAttribute("aria-selected"), "true", "the first result is the active one");
				eq(input.getAttribute("aria-activedescendant"), options[0].id, "aria-activedescendant");
				check(!/\{ ?\$/.test(root.textContent), "a Fluent placeholder shows in the palette");
				// Esc closes it, running nothing
				input.dispatchEvent(new dialog.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
				await waitFor(() => dialog.closed, "the palette to close on Esc", 10000);
				check(!P.isOpen, "ZB.palette.isOpen after Esc");
				// The shortcut is registered in the main window, and opens the palette
				d.shortcut = P.shortcutLabel();
				eq(d.shortcut, Zotero.isMac ? "⇧⌘P" : "Ctrl+Shift+P", "shortcut");
				check(P.windowCount >= 1, "no main window listens for the shortcut");
				win.focus();
				win.document.documentElement.dispatchEvent(new win.KeyboardEvent("keydown", {
					key: "P", code: "KeyP", shiftKey: true, ctrlKey: !Zotero.isMac, metaKey: !!Zotero.isMac, bubbles: true, cancelable: true,
				}));
				await waitFor(() => P.isOpen, "the shortcut to open the palette", 10000);
				// Close it only once it has drawn its search field: closed while still loading, open()
				// reports that it could not open (a plugin error in the console)
				await waitFor(() => {
					for (let w of Services.wm.getEnumerator(null)) {
						try {
							if (!w.closed && w.document.documentURI === P.DIALOG_URL && w.document.getElementById("zb-pal-input")) return w;
						}
						catch (e) {}
					}
					return null;
				}, "the shortcut's palette to finish opening", 10000);
				P.close();
			}
			finally {
				P.close();
				if (dialog && !dialog.closed) dialog.close();
			}
		},
	},
	{
		name: "secrets round-trip through the real login manager (and OS key store)",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		async fn(d) {
			let S = zb().secrets;
			const SECRET = "ntn_e2e_secret_value_123";
			// Is the OS key store usable here? (gnome-keyring is started by test/e2e/run.sh when possible)
			let ks = Zotero.OSKeyStore;
			let usable = false;
			if (ks && ks.available) {
				try {
					usable = ks.isEncrypted(await ks.encrypt("probe"));
				}
				catch (e) {
					d.keyStoreError = String(e.message || e);
				}
			}
			ctx.keyStoreUsable = usable;
			d.osKeyStore = ks ? (usable ? "usable" : "present but unusable") : "missing (Zotero.OSKeyStore undefined)";
			if (ctx.expectKeyStore) {
				check(usable, `the OS key store should work in this run (gnome-keyring was started) but Zotero.OSKeyStore.encrypt failed: ${d.keyStoreError || "not available"}`);
			}

			await S.clear("notionToken");
			eq(await S.get("notionToken"), "", "notionToken after clear()");
			await S.set("notionToken", SECRET);
			eq(await S.get("notionToken"), SECRET, "notionToken read back after set()");
			let logins = (await Services.logins.searchLoginsAsync({ origin: S.ORIGIN, httpRealm: S.REALM }))
				.filter(l => l.username === "notionToken");
			eq(logins.length, 1, `logins under ${S.ORIGIN} for notionToken`);
			let stored = logins[0].password;
			if (usable) {
				check(ks.isEncrypted(stored), "the OS key store works but the login manager holds the secret unencrypted");
				check(!stored.includes(SECRET), "encrypted login still contains the plaintext");
				d.storage = "login manager, encrypted with Zotero.OSKeyStore";
			}
			else {
				// Documented fallback (secrets.js encode()): keep it in the login manager unencrypted
				eq(stored, SECRET, "fallback without an OS key store: the login manager should hold the value as is");
				d.storage = "login manager, unencrypted (documented fallback without an OS key store)";
			}
			check(!Zotero.Prefs.get(ZB_PREF + "notion.token", true), "the secret leaked into prefs (extensions.zotero-bridge.notion.token)");
			// A fresh store (no cache) reads it from the login manager
			let fresh = S.createStore(S.geckoBackend());
			eq(await fresh.get("notionToken"), SECRET, "a new store (no cache) reading the login manager");
			await S.clear("notionToken");
			eq(await S.createStore(S.geckoBackend()).get("notionToken"), "", "after clear(), a new store");
			let left = (await Services.logins.searchLoginsAsync({ origin: S.ORIGIN, httpRealm: S.REALM }))
				.filter(l => l.username === "notionToken");
			eq(left.length, 0, "logins left after clear()");

			// Migration of a secret from an old plain pref (versions before 0.3)
			Zotero.Prefs.set(ZB_PREF + "llm.openaiKey", "sk-e2e-old-pref", true);
			let migrated = await S.createStore(S.geckoBackend()).migrateFromPrefs();
			check(migrated.includes("openaiKey"), `migrateFromPrefs() returned ${JSON.stringify(migrated)}`);
			check(!Zotero.Prefs.get(ZB_PREF + "llm.openaiKey", true), "old pref llm.openaiKey not cleared after migration");
			eq(await S.createStore(S.geckoBackend()).get("openaiKey"), "sk-e2e-old-pref", "openaiKey after migration");
			await S.clear("openaiKey");
		},
	},
	{
		name: "create items with PDF attachments in the real library",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		async fn(d) {
			// Zotero 10 indexes notes and PDFs for search on a background timer that every note save
			// restarts. With an item it can't index (scan.pdf has no text) the queue stops shrinking, and
			// a few seconds after the last note save Zotero logs "Full-text index queues aren't draining"
			// (no source), which lands in whichever test is running then. The plugin doesn't use that
			// index: keep the timer off for this run
			let FT = Zotero.FullText;
			if (typeof FT.registerQueueDrainObserver === "function" && typeof FT.unregisterQueueDrainObserver === "function") {
				FT.registerQueueDrainObserver = () => {};
				FT.unregisterQueueDrainObserver();
				d.searchIndexDrain = "off";
			}
			let collection = new Zotero.Collection();
			collection.libraryID = Zotero.Libraries.userLibraryID;
			collection.name = "E2E Review";
			await collection.saveTx();
			ctx.collection = collection;
			let english = await createItem("journalArticle", {
				title: "Exercise and falls", date: "2021", publicationTitle: "Geriatric Nursing",
				volume: "42", issue: "3", pages: "100-110", DOI: "10.1016/j.gerinurse.2021.01.001",
				abstractNote: "Exercise programmes reduce falls in older adults.", language: "en",
			}, [
				{ lastName: "Lee", firstName: "Anna", creatorType: "author" },
				{ lastName: "陳", firstName: "美玲", creatorType: "author" },
			], ["falls", "nursing", "狀態/閱讀中 📖"], collection.id);
			let chinese = await createItem("journalArticle", {
				title: "護理人員跌倒預防衛教之成效", date: "2023", language: "zh",
				publicationTitle: "護理雜誌", volume: "70", issue: "2", pages: "45-56", DOI: "10.6224/JN.202304_70(2).07",
			}, [
				{ lastName: "陳", firstName: "美玲", creatorType: "author" },
				{ name: "林小華", creatorType: "author" },
				{ lastName: "歐", firstName: "陽志明", creatorType: "author" },
			], ["跌倒"], collection.id);
			let book = await createItem("book", {
				title: "Nursing research methods", date: "2019", publisher: "Example Press",
			}, [{ lastName: "Smith", firstName: "John", creatorType: "author" }], [], collection.id);
			let extra1 = await createItem("journalArticle", { title: "Balance training in nursing homes", date: "2020" },
				[{ lastName: "Wong", firstName: "Kim", creatorType: "author" }], [], collection.id);
			let extra2 = await createItem("journalArticle", { title: "Hip protectors: a cohort study", date: "2018" },
				[{ lastName: "Garcia", firstName: "Ana", creatorType: "author" }], [], collection.id);

			let note = new Zotero.Item("note");
			note.libraryID = english.libraryID;
			note.parentID = english.id;
			note.setNote("<p><strong>E2E child note</strong>: balance training matters.</p>");
			await note.saveTx();

			let fixtures = PathUtils.join(workDir, "fixtures");
			let textPDF = await Zotero.Attachments.importFromFile({ file: PathUtils.join(fixtures, "text.pdf"), parentItemID: english.id });
			let scanPDF = await Zotero.Attachments.importFromFile({ file: PathUtils.join(fixtures, "scan.pdf"), parentItemID: chinese.id });
			check(textPDF && textPDF.isPDFAttachment(), "text.pdf was not imported as a PDF attachment");
			check(scanPDF && scanPDF.isPDFAttachment(), "scan.pdf was not imported as a PDF attachment");
			Object.assign(ctx, { english, chinese, book, extra1, extra2, note, textPDF, scanPDF });
			d.items = { english: english.key, chinese: chinese.key, book: book.key, textPDF: textPDF.key, scanPDF: scanPDF.key };
		},
	},
	{
		name: "full-text status from the real PDF worker (ZB.scanned via ZB.adapter)",
		needs: ["create items with PDF attachments in the real library"],
		async fn(d) {
			let A = zb().adapter;
			let expect = [["english", "ok"], ["chinese", "none"], ["book", "no_pdf"]];
			let problems = [];
			for (let [name, status] of expect) {
				let data = await A.extractItemData(ctx[name], { checkFullText: true });
				let src = data.fullTextSource;
				d[name] = { status: data.fullTextStatus, chars: src && src.chars, pages: src && src.pages };
				if (data.fullTextStatus !== status) {
					problems.push(`${name}: fullTextStatus ${data.fullTextStatus}, expected ${status} (source: ${JSON.stringify(d[name])})`);
				}
			}
			// The PDF worker itself, for the record
			let text = await Zotero.PDFWorker.getFullText(ctx.textPDF.id, 1);
			d.pdfWorker = { textPDF: { chars: zb().scanned.countChars(text.text), totalPages: text.totalPages } };
			if (d.english.pages !== 1) problems.push(`text.pdf page count ${d.english.pages}, expected 1 (Zotero.Fulltext.getPages / PDFWorker)`);
			check(!problems.length, problems.join("; "));
		},
	},
	{
		name: "sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)",
		needs: ["create items with PDF attachments in the real library"],
		async fn(d) {
			let vault = PathUtils.join(workDir, "vault");
			await IOUtils.makeDirectory(vault, { createAncestors: true, ignoreExisting: true });
			// A vault Obsidian has opened: .obsidian with an appearance.json, so the 看板 CSS snippet is installed
			await IOUtils.makeDirectory(PathUtils.join(vault, ".obsidian"), { ignoreExisting: true });
			await IOUtils.writeUTF8(PathUtils.join(vault, ".obsidian", "appearance.json"), JSON.stringify({ theme: "obsidian" }));
			ctx.vault = vault;
			ctx.noteDir = PathUtils.join(vault, "Zotero");
			setPref("obsidian.vaultPath", vault);
			// The tests up to 整理 vault check the flat layout (before 0.23.0); that test moves this vault over
			setPref("obsidian.structure", "flat");
			setPref("export.bibtex", true);
			// A red highlight on the text PDF: coloured in place in the full-text note (fulltext.js)
			let highlight = new Zotero.Item("annotation");
			// The library first: the annotation setters look the parent attachment up by library and key
			highlight.libraryID = ctx.textPDF.libraryID;
			highlight.parentID = ctx.textPDF.id;
			highlight.annotationType = "highlight";
			highlight.annotationText = "The intervention reduced the rate of falls by thirty percent compared with usual care.";
			highlight.annotationColor = "#ff6666";
			highlight.annotationPageLabel = "1";
			highlight.annotationSortIndex = "00000|000500|00300";
			highlight.annotationPosition = JSON.stringify({ pageIndex: 0, rects: [[40, 600, 420, 610]] });
			await highlight.saveTx();
			ctx.highlight = highlight;
			let items = [ctx.english, ctx.chinese, ctx.book, ctx.extra1, ctx.extra2];
			await zb().main.run(items, { targets: ["obsidian"], ai: "none" });
			let problems = [];
			let notes = {};
			for (let name of ["english", "chinese", "book", "extra1", "extra2"]) {
				let n = await findNote(ctx.noteDir, ctx[name].key);
				if (!n) {
					problems.push(`no note with zotero_key "library/${ctx[name].key}" (${name}) in ${ctx.noteDir}`);
					continue;
				}
				notes[name] = n;
			}
			check(!problems.length, problems.join("; ") + `; files: ${(await listFiles(ctx.noteDir)).map(p => PathUtils.filename(p)).join(", ")}`);
			ctx.notes = notes;
			let fm = name => frontmatter(notes[name].text);
			let expectFM = (name, key, want) => {
				let got = fmValue(fm(name), key);
				if (got !== want) problems.push(`${name} note: ${key} is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
			};
			expectFM("english", "zotero_key", `library/${ctx.english.key}`);
			expectFM("english", "status", "閱讀中");
			expectFM("english", "full_text", "ok");
			expectFM("chinese", "full_text", "none");
			expectFM("book", "full_text", "no_pdf");
			expectFM("chinese", "citekey", "陳2023護理人員");
			expectFM("english", "citekey", "lee2021exercise");
			expectFM("chinese", "status", "待讀");
			let en = notes.english.text;
			let zh = notes.chinese.text;
			if (!/^> > \*\*APA 7\*\*: 陳美玲、林小華、歐陽志明（2023）。護理人員跌倒預防衛教之成效。\*護理雜誌，70\*\(2\)，45–56。https:\/\/doi\.org\/10\.6224\/JN\.202304_70\(2\)\.07$/m.test(zh)) {
				problems.push(`Chinese APA line wrong: ${(/^.*APA 7.*$/m.exec(zh) || ["(no APA line)"])[0]}`);
			}
			if (!/^authors:\n {2}- "陳美玲"\n {2}- "林小華"\n {2}- "歐陽志明"$/m.test(zh)) problems.push("Chinese note authors are not the full names 陳美玲, 林小華, 歐陽志明");
			// English item: Zotero's own citeproc APA (with a Chinese co-author)
			if (!/^> > \*\*APA 7\*\*: Lee, A\., & 陳/m.test(en)) {
				problems.push(`English APA line (Zotero citeproc) wrong: ${(/^.*APA 7.*$/m.exec(en) || ["(no APA line)"])[0]}`);
			}
			if (!en.includes("E2E child note")) problems.push("English note does not contain the child note text");
			// The 看板 layout (the default): 「重點」 as a board of cards first in the managed block, the highlight under its colour's meaning
			if (!/%% zotero-bridge:start[^\n]*%%\n\n> \[!zm-board\] 重點\n/.test(en)) problems.push("English note has no 「重點」 board at the top of the managed region");
			if (!/^> > \[!zm-highlights\|wide\] 我的劃線（1）$/m.test(en)) problems.push("the board has no 我的劃線 card");
			if (!/^> > \[!zm-next\|wide\] 下一步$/m.test(en)) problems.push("the board has no 下一步 card");
			if (!/^> \[!zm-mine\]- 我的劃線與筆記（劃線 1 · 筆記 \d+）$/m.test(en)) problems.push("the highlights and notes are not in one folded 我的劃線與筆記 group");
			if (!/^cssclasses:\n {2}- "zotmax-note"\n {2}- "zm-compact-props"$/m.test(en)) problems.push("the note lacks the snippet's cssclasses");
			// The CSS snippet was written into the vault and turned on
			let snippet = PathUtils.join(vault, ".obsidian", "snippets", "zotmax.css");
			if (!(await IOUtils.exists(snippet))) problems.push(`no CSS snippet ${snippet}`);
			else if (!(await IOUtils.readUTF8(snippet)).startsWith("/* ZotMax 看板樣式 v")) problems.push("the snippet lacks ZotMax's header");
			let appearance = JSON.parse(await IOUtils.readUTF8(PathUtils.join(vault, ".obsidian", "appearance.json")));
			d.appearance = appearance;
			if (!(appearance.enabledCssSnippets || []).includes("zotmax") || appearance.theme !== "obsidian") problems.push(`appearance.json not updated as expected: ${JSON.stringify(appearance)}`);
			if (!/^> > \[!quote\] 🔴 限制／疑問（1）\n> > - ==🔴The intervention reduced the rate of falls by thirty percent compared with usual care\.== · \[p\. 1\]/m.test(en)) {
				problems.push("English note does not list the red highlight under 限制／疑問");
			}
			// The full-text note next to it (全文筆記 is on in 研究生引導), with the highlight coloured in place
			let fullTextPath = PathUtils.join(ctx.noteDir, "全文", PathUtils.filename(notes.english.path));
			if (!(await IOUtils.exists(fullTextPath))) {
				problems.push(`no full-text note ${fullTextPath}; files in 全文: ${(await listFiles(PathUtils.join(ctx.noteDir, "全文"))).map(p => PathUtils.filename(p)).join(", ")}`);
			}
			else {
				let ft = await IOUtils.readUTF8(fullTextPath);
				d.fullTextHead = ft.slice(0, 600);
				if (!ft.includes(`fulltext_of: "library/${ctx.english.key}"`)) problems.push("full-text note lacks fulltext_of");
				if (/zotero_key:/.test(ft)) problems.push("full-text note has a zotero_key (it would be indexed as a literature note)");
				if (!/^cssclasses:\n {2}- "zotmax-note"\n {2}- "zm-fulltext"$/m.test(ft)) problems.push("full-text note lacks the 看板 classes");
				if (!/^> \[!zm-nav\] \[\[[^\]|]+\|← 文獻筆記\]\]/m.test(ft)) problems.push("full-text note lacks the bar back to its literature note");
				if (!/==🔴The intervention reduced the rate of falls by thirty percent compared with usual care==/.test(ft)) {
					problems.push(`full-text note does not colour the highlight in place: ${(/^.*thirty percent.*$/m.exec(ft) || ["(sentence not found)"])[0]}`);
				}
				if (!en.includes(`fulltext: "[[Zotero/全文/${PathUtils.filename(notes.english.path).replace(/\.md$/, "")}]]"`)) problems.push("English note does not link to its full-text note");
			}
			if (await IOUtils.exists(PathUtils.join(ctx.noteDir, "全文", PathUtils.filename(notes.chinese.path)))) {
				problems.push("a full-text note was written for the scanned PDF (no text layer)");
			}
			if (!/^tags:\n(?: {2}- .*\n)*? {2}- "?falls"?$/m.test(fm("english") + "\n")) problems.push("English note frontmatter tags do not include falls");
			if (!/^collections:\n {2}- "?E2E Review"?$/m.test(fm("english"))) problems.push("English note frontmatter collections do not include E2E Review");
			let base = PathUtils.join(ctx.noteDir, "Zotero 文獻庫.base");
			if (!(await IOUtils.exists(base))) problems.push(`no Obsidian Bases file ${base}`);
			else if (!(await IOUtils.readUTF8(base)).includes("zotero_key")) problems.push("the .base file does not filter on zotero_key");
			d.files = (await listFiles(ctx.noteDir)).map(p => PathUtils.filename(p));
			d.englishFrontmatter = fm("english");
			d.chineseAPA = (/^.*APA 7.*$/m.exec(zh) || [""])[0];
			d.englishAPA = (/^.*APA 7.*$/m.exec(en) || [""])[0];
			eq(zb().main.readPendingBatch(), null, "pending batch after a completed run");
			check(!problems.length, problems.join("; "));
		},
	},
	{
		name: "reading status is written to the real Zotero item (ZB.status)",
		needs: ["sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)"],
		async fn(d) {
			// The first sync gave the Chinese item (no status tag) the default status
			let zhTags = await dbTags(ctx.chinese.id);
			d.chineseTagsAfterSync = zhTags;
			check(zhTags.includes("狀態/待讀"), `after the sync the Chinese item should have the tag 狀態/待讀 in the database, has ${JSON.stringify(zhTags)}`);
			// Mark the English note as read in Obsidian, then run the status pass (Tools menu)
			let path = ctx.notes.english.path;
			let text = await IOUtils.readUTF8(path);
			let edited = text.replace(/^status:.*$/m, "status: \"已讀\"");
			check(edited !== text, "could not find status: in the English note");
			await IOUtils.writeUTF8(path, edited);
			let counts = await zb().status.runPass();
			d.counts = counts;
			check(counts && counts.zotero >= 1, `ZB.status.runPass() updated ${counts && counts.zotero} Zotero items, expected at least 1 (counts ${JSON.stringify(counts)})`);
			let tags = await dbTags(ctx.english.id);
			d.englishTags = tags;
			check(tags.includes("狀態/已讀 ✅"), `the English item should have the tag "狀態/已讀 ✅" in the database, has ${JSON.stringify(tags)}`);
			check(!tags.includes("狀態/閱讀中 📖"), "the old status tag 狀態/閱讀中 📖 was not removed");
		},
	},
	{
		name: "the item pane shown while an item with a new tag is being saved doesn't make Zotero forget the tag",
		needs: ["create items with PDF attachments in the real library"],
		async fn(d) {
			let doc = Zotero.getMainWindow().document;
			let make = tag => {
				let item = new Zotero.Item("journalArticle");
				item.setField("title", tag);
				item.addTag(tag);
				return item;
			};
			let forgotten = [];
			for (let i = 0; i < 5; i++) {
				let tag = "e2e-pane-tag-" + i;
				let first = make(tag);
				let saved = false;
				let saving = first.saveTx().finally(() => { saved = true; });
				while (!saved) {
					zb().screening.renderPaneRow(doc, doc.createElement("div"), ctx.book);
					await new Promise(ok => Services.tm.dispatchToMainThread(ok));
				}
				await saving;
				if (Zotero.Tags.getID(tag) === false) forgotten.push(tag);
				await first.eraseTx();
			}
			d.forgotten = forgotten;
			check(!forgotten.length, `Zotero no longer knows ${forgotten.join(", ")}: saving another item with it would fail`);
		},
	},
	{
		name: "bibliography export writes references.json (itemToCSLJSON) and references.bib",
		needs: ["sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)"],
		async fn(d) {
			await zb().bibliography.exportLibrary();
			let path = PathUtils.join(ctx.noteDir, "references.json");
			check(await IOUtils.exists(path), `${path} was not written`);
			let entries = JSON.parse(await IOUtils.readUTF8(path));
			check(Array.isArray(entries), "references.json is not a JSON array");
			let regular = (await Zotero.Items.getAll(Zotero.Libraries.userLibraryID, true)).filter(i => i.isRegularItem() && !i.deleted);
			eq(entries.length, regular.length, "entries in references.json vs regular items in the library");
			let ids = entries.map(e => e.id);
			d.ids = ids;
			let en = entries.find(e => e.id === "lee2021exercise");
			check(en, `no entry with id lee2021exercise (ids: ${ids.join(", ")})`);
			eq(en.type, "article-journal", "CSL type of the English article");
			eq(en.title, "Exercise and falls", "CSL title");
			eq(en["citation-key"], "lee2021exercise", "citation-key");
			check(Array.isArray(en.author) && en.author[0].family === "Lee", `CSL author ${JSON.stringify(en.author)}`);
			check(en.DOI === "10.1016/j.gerinurse.2021.01.001", `CSL DOI ${en.DOI}`);
			let zh = entries.find(e => e.id === "陳2023護理人員");
			check(zh, `no entry for the Chinese item (陳2023護理人員) — the citekey must match the note's citekey`);
			d.chineseEntry = zh;
			let bib = PathUtils.join(ctx.noteDir, "references.bib");
			check(await IOUtils.exists(bib), "references.bib was not written (export.bibtex on; Zotero's BibTeX translator)");
			let bibText = await IOUtils.readUTF8(bib);
			check(/@article\{lee2021exercise,/.test(bibText), `references.bib has no @article{lee2021exercise, … (starts: ${bibText.slice(0, 200)})`);
		},
	},
	{
		name: "「安裝 Obsidian 外掛」: the three files from the add-on, switched on beside the other plugins on the first time only",
		needs: ["sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)"],
		async fn(d) {
			let ZB = zb();
			let vault = PathUtils.join(workDir, "first-install");
			let list = PathUtils.join(vault, ".obsidian", "community-plugins.json");
			let folder = PathUtils.join(vault, ".obsidian", "plugins", "zotmax");
			await IOUtils.makeDirectory(PathUtils.join(vault, ".obsidian"), { createAncestors: true, ignoreExisting: true });
			await IOUtils.writeUTF8(list, '["other"]');
			let settings = Object.assign({}, ZB.main.vaultSettings(), { vaultPath: vault });
			let before = await ZB.companion.install(settings);
			d.message = ZB.companion.describeDone(before);
			eq(before.state, "install", "nothing there before");
			eq(before.enabled, true, "switched on");
			eq(JSON.stringify(JSON.parse(await IOUtils.readUTF8(list))), '["other","zotmax"]', "the list");
			eq(JSON.parse(await IOUtils.readUTF8(PathUtils.join(folder, "manifest.json"))).version, ctx.expectedVersion, "the version");
			check((await IOUtils.stat(PathUtils.join(folder, "main.js"))).size > 100000, "main.js");
			eq((await ZB.companion.status(settings)).state, "current", "up to date");

			// Turned off in Obsidian, then an update
			await IOUtils.writeUTF8(list, '["other"]');
			await IOUtils.writeUTF8(PathUtils.join(folder, "manifest.json"), '{"version":"1.4.0"}');
			eq((await ZB.companion.install(settings)).state, "update", "an update");
			eq(await IOUtils.readUTF8(list), '["other"]', "it stays off");
		},
	},
	{
		name: "the Word file of a draft (obsidian/word.cjs with ZotMax/references.json): Zotero's word processor integration reads its citations, finds the papers in the library and refreshes them",
		needs: ["sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)"],
		async fn(d) {
			let ZB = zb();
			let R = ZB.records;
			let folder = PathUtils.join(ctx.vault, ".obsidian", "plugins", "zotmax");
			let path = PathUtils.join(ctx.vault, ...R.REFERENCES.split("/"));
			check(!(await IOUtils.exists(path)), "the file is there although nobody uses the plugin in Obsidian");
			await IOUtils.makeDirectory(folder, { createAncestors: true, ignoreExisting: true });
			await IOUtils.writeUTF8(PathUtils.join(folder, "manifest.json"), JSON.stringify({ version: "1.6.0" }));
			try {
				let settings = ZB.main.vaultSettings();
				eq(await ZB.companion.shareReferences(settings), true, "the file is written");
				eq(await ZB.companion.shareReferences(settings), false, "and not again when nothing changed");
				let text = await IOUtils.readUTF8(path);
				let refs = R.parseReferences(text);
				d.references = refs.items.map(r => `${r.citekey}: ${r.text}`);
				d.style = refs.style;
				eq(refs.items.length, 5, "papers with a note");
				check(!/"(abstract|note|keyword)":/.test(text), "nothing private goes along");
				let en = refs.items.find(r => r.citekey === "lee2021exercise");
				let zh = refs.items.find(r => r.citekey === "陳2023護理人員");
				eq(en.pdf, ctx.textPDF.key, "the PDF to open");
				check(/^Lee, A\., & 陳.*\*Geriatric Nursing\*/.test(en.text) || /\*/.test(en.text), `italics of the English reference: ${en.text}`);

				// The draft → .docx, as the plugin in Obsidian does it
				let scope = { module: { exports: {} }, TextEncoder, TextDecoder };
				Services.scriptloader.loadSubScript("file://" + PathUtils.join(workDir, "fixtures", "word.js"), scope);
				let out = await scope.module.exports.build({
					markdown: "# 前言\n\n運動有效 [@lee2021exercise, p. 12; @陳2023護理人員]。@lee2021exercise 也這麼說。\n", pictures: new Map(), lang: "zh-TW", style: refs.style, title: "測試",
					find: key => refs.items.find(r => r.citekey === key) || null,
				});
				let file = PathUtils.join(workDir, "draft.docx");
				await IOUtils.write(file, new Uint8Array(out.data));
				let zip = Cc["@mozilla.org/libjar/zip-reader;1"].createInstance(Ci.nsIZipReader);
				zip.open(Zotero.File.pathToFile(file));
				let part = async (name) => {
					let xml = await Zotero.File.getContentsAsync(zip.getInputStream(name), "UTF-8");
					return new DOMParser().parseFromString(xml, "application/xml");
				};
				let doc = await part("word/document.xml");
				let custom = await part("docProps/custom.xml");
				zip.close();
				let prefs = [...custom.getElementsByTagName("property")].filter(p => /^ZOTERO_PREF_/.test(p.getAttribute("name"))).map(p => p.textContent).join("");
				// The fields as Word gives them to Zotero: the code without ADDIN ZOTERO_, and the text it shows
				let fields = [];
				let open = null;
				for (let el of doc.getElementsByTagName("*")) {
					if (el.localName === "fldChar") {
						let type = el.getAttribute("w:fldCharType");
						if (type === "begin") open = { code: "", text: "", shown: false };
						else if (type === "separate") open.shown = true;
						else {
							if (/^\s*ADDIN ZOTERO_/.test(open.code)) fields.push(open);
							open = null;
						}
					}
					else if (open && el.localName === "instrText") open.code += el.textContent;
					else if (open && open.shown && el.localName === "t") open.text += el.textContent;
				}
				eq(fields.length, 3, "two citations and the reference list");
				d.before = fields.map(f => f.text);

				// A word processor for Zotero to talk to
				let alerts = [];
				let make = (f, i) => ({
					i, get fields() { return fields; },
					async delete() { f.gone = true; }, async removeCode() { f.code = ""; }, async select() {}, async setText(t) { f.text = t; f.set = true; }, async getText() { return f.text; },
					async setCode(c) { f.code = c; }, async getCode() { return f.code.trim().replace(/^ADDIN ZOTERO_/, ""); }, async equals(o) { return o.i === i; },
					async getNoteIndex() { return 0; }, async isAdjacentToNextField() { return false; },
				});
				let real = fields.map(make);
				let noop = async () => {};
				let document = {
					async getDocumentData() { return prefs; }, async setDocumentData(t) { prefs = t; }, async getFields() { return real; },
					async displayAlert(t) { alerts.push(t); return 0; }, async canInsertField() { return true; }, async cursorInField() { return null; },
					activate: noop, cleanup: noop, complete: noop, setBibliographyStyle: noop, convert: noop,
				};
				let app = { primaryFieldType: "Field", secondaryFieldType: "Bookmark", outputFormat: "rtf", supportedNotes: ["footnotes", "endnotes"], processorName: "Word", async getDocument() { return document; }, async getActiveDocument() { return document; } };
				let I = Zotero.Integration;
				let getApplication = I.getApplication;
				I.getApplication = () => app;
				try {
					await I.execCommand("E2E", "refresh", "draft");
				}
				finally {
					I.getApplication = getApplication;
				}
				d.after = fields.map(f => f.text);
				d.prefs = prefs.slice(0, 400);
				eq(alerts.join(" | "), "", "Zotero asks nothing");
				let session = I.currentSession;
				let found = Object.values(session.citationsByItemID || {}).length ? Object.keys(session.citationsByItemID).map(Number).sort() : [];
				eq(JSON.stringify(found), JSON.stringify([ctx.english.id, ctx.chinese.id].sort()), "the papers are the ones in the library, not copies in the file");
				let plain = t => t.replace(/^\{\\rtf\s*/, "").replace(/\\uc0/g, "").replace(/\\u(-?\d+)\s?(?:\{\})?\??/g, (a, n) => String.fromCharCode((Number(n) + 65536) % 65536)).replace(/\\[a-z]+-?\d*\s?|[{}]/g, "");
				d.plain = fields.map(f => plain(f.text));
				check(d.plain[2].includes("Exercise and falls") && d.plain[2].includes("護理人員跌倒預防衛教之成效"), `the reference list: ${d.plain[2]}`);
				check(/Lee/.test(d.plain[0]) && /12/.test(d.plain[0]), `the first citation with its page: ${d.plain[0]}`);
			}
			finally {
				await IOUtils.remove(folder, { recursive: true });
				await IOUtils.remove(PathUtils.parent(path), { recursive: true, ignoreAbsent: true });
			}
		},
	},
	{
		name: "screening decisions on real items and the PRISMA note (ZB.screening)",
		needs: ["sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)"],
		async fn(d) {
			let S = zb().screening;
			let cfg = S.config();
			let set = (items, change) => S.setDecision(items, change, { silent: true });
			eq(await set([ctx.english, ctx.chinese, ctx.extra1], { stage: "ta", decision: "include" }), 3, "items changed by TA include");
			eq(await set([ctx.book], { stage: "ta", decision: "exclude" }), 1, "items changed by TA exclude");
			eq(await set([ctx.extra2], { duplicate: true }), 1, "items marked duplicate");
			eq(await set([ctx.english, ctx.chinese], { stage: "ft", decision: "include" }), 2, "items changed by FT include");
			eq(await set([ctx.extra1], { stage: "ft", decision: "exclude", reason: S.DEFAULT_REASONS[0] }), 1, "items changed by FT exclude");
			let tagInclude = S.stageTag(cfg, "ta", "include");
			let tags = await dbTags(ctx.english.id);
			check(tags.includes(tagInclude), `English item lacks ${tagInclude} in the database (${JSON.stringify(tags)})`);
			let reasonTag = S.reasonTag(cfg, S.DEFAULT_REASONS[0]);
			check((await dbTags(ctx.extra1.id)).includes(reasonTag), `extra1 lacks the reason tag ${reasonTag}`);

			let out = await S.generateReport(ctx.collection);
			check(out, "generateReport() returned null (settings or empty collection?)");
			d.counts = out.result.counts;
			d.outputs = out.outputs;
			check(!out.errors.length, `generateReport errors: ${out.errors.join("; ")}`);
			let c = out.result.counts;
			eq(c.identified, 5, "PRISMA records identified");
			eq(c.duplicates, 1, "PRISMA duplicates");
			eq(c.included, 2, "PRISMA included");
			let reviewDir = PathUtils.join(ctx.noteDir, "Reviews");
			let note = PathUtils.join(reviewDir, "E2E Review.md");
			check(await IOUtils.exists(note), `PRISMA note ${note} not written (files: ${(await listFiles(reviewDir)).map(p => PathUtils.filename(p)).join(", ")})`);
			let text = await IOUtils.readUTF8(note);
			check(text.includes("```mermaid"), "PRISMA note has no mermaid flow diagram");
			check(text.includes("PRISMA"), "PRISMA note does not mention PRISMA");
			check(await IOUtils.exists(PathUtils.join(reviewDir, "E2E Review 證據表.csv")), "evidence table CSV not written");
		},
	},
	{
		name: "auto-sync reacts to an item change through Zotero.Notifier",
		needs: ["sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)"],
		timeout: 60000,
		async fn(d) {
			// With a Notion token set, auto-sync would also try Notion (no database configured here)
			eq(await zb().secrets.get("notionToken"), "", "notionToken left over from an earlier test");
			setPref("autoSync", true);
			try {
				ctx.book.setField("abstractNote", "E2E auto-sync marker 4711.");
				await ctx.book.saveTx();
				let start = Date.now();
				await waitFor(async () => {
					let n = await findNote(ctx.noteDir, ctx.book.key);
					return n && n.text.includes("E2E auto-sync marker 4711.");
				}, "the book's Obsidian note to contain the new abstract (auto-sync fires 8 s after the change)", 40000, 500);
				d.seconds = Math.round((Date.now() - start) / 1000);
				// 1.1.0: a background write claims the folder for this computer (auto-writer.js; a retraction sweep may
				// have claimed it first, the same computer either way)
				let marker = await readAutoWriterMarker(ctx.vault);
				d.marker = marker;
				check(marker, `no ${AUTO_WRITER_MARKER} in the vault after auto-sync wrote a note`);
				eq(marker.v, 1, "auto-writer marker v");
				eq(marker.deviceId, Zotero.Prefs.get(ZB_PREF + "autoWriter.deviceId", true), "auto-writer marker deviceId (this profile's autoWriter.deviceId)");
				eq(marker.name, zb().autoWriter.deviceName(), "auto-writer marker name");
				check(!isNaN(Date.parse(marker.claimedAt)), `auto-writer marker claimedAt ${JSON.stringify(marker.claimedAt)}`);
				eq((await zb().autoWriter.state(ctx.vault)).decision, "mine", "auto-writer state of the vault after auto-sync");
			}
			finally {
				setPref("autoSync", false);
			}
		},
	},
	{
		name: "auto-writer: another computer's marker pauses auto-sync (one notice); 同步 still writes; claim() takes it back and auto-sync writes again",
		needs: ["auto-sync reacts to an item change through Zotero.Notifier"],
		timeout: 120000,
		async fn(d) {
			let A = zb().autoWriter;
			let myId = Zotero.Prefs.get(ZB_PREF + "autoWriter.deviceId", true);
			check(myId, "no autoWriter.deviceId after the auto-sync test");
			// What the gate decides (main.js looks ZB.autoWriter.allow up on every run) and the notice, without a popup
			let calls = [];
			let notices = [];
			let allow = A.allow;
			let notify = A.runtime.notify;
			// The notice waits while no main window can show it (canNotify): here one always can
			let canNotify = A.runtime.canNotify;
			let notified = Zotero.Prefs.get(ZB_PREF + "autoWriter.notified", true);
			A.allow = async (settings, job) => {
				let result = await allow.call(A, settings, job);
				calls.push({ job: String(job), result: !!result, vault: String((settings && settings.vaultPath) || "") });
				return result;
			};
			A.runtime.notify = (headline, text) => {
				notices.push({ headline: String(headline), text: String(text) });
			};
			if (canNotify) A.runtime.canNotify = () => true;
			Zotero.Prefs.clear(ZB_PREF + "autoWriter.notified", true);
			let noteText = async () => ((await findNote(ctx.noteDir, ctx.book.key)) || { text: "" }).text;
			try {
				// Computer 2's view: the folder arrived from Git with computer 1's marker
				await IOUtils.writeUTF8(PathUtils.join(ctx.vault, ...AUTO_WRITER_MARKER.split("/")), A.buildMarker(FOREIGN_WRITER));
				eq((await A.state(ctx.vault)).decision, "other", "auto-writer state with another computer's marker");
				setPref("autoSync", true);
				ctx.book.setField("abstractNote", "E2E auto-writer marker 4712.");
				await ctx.book.saveTx();
				// Auto-sync fires 8 s after the change: wait for its gate to say no (not for time to pass)
				await waitFor(() => calls.some(c => c.job === "autoSync" && !c.result),
					"auto-sync's gate (autoWriter.allow \"autoSync\") to skip the folder", 40000, 250);
				// Runs are queued: an empty run resolves after the gated one
				await zb().main.run([], {});
				d.calls = calls.slice();
				check(!(await noteText()).includes("4712"), "auto-sync wrote the note although another computer's marker names the writer");
				eq(notices.length, 1, `notices after the skip (${JSON.stringify(notices)})`);
				eq(notices[0].headline, "ZotMax：這台電腦不做自動更新", "the notice's headline");
				check(notices[0].text.includes(`「${FOREIGN_WRITER.name}」`), `the notice names the other computer: ${notices[0].text}`);
				eq(Zotero.Prefs.get(ZB_PREF + "autoWriter.notified", true), `${FOREIGN_WRITER.deviceId}|${FOREIGN_WRITER.claimedAt}`, "autoWriter.notified");
				eq((await readAutoWriterMarker(ctx.vault)).deviceId, FOREIGN_WRITER.deviceId, "the other computer's marker is left alone by a skipped run");
				// A command the user runs (同步) is never gated
				await zb().main.run([ctx.book], { targets: ["obsidian"], ai: "none" });
				check((await noteText()).includes("E2E auto-writer marker 4712."), "同步 on the computer that doesn't do the automatic updates did not write the note");
				// 「改由這台電腦負責」
				let s = await A.claim(ctx.vault, { force: true });
				eq(s.decision, "mine", "auto-writer state after claim({ force: true })");
				eq((await readAutoWriterMarker(ctx.vault)).deviceId, myId, "the marker after claim()");
				calls.length = 0;
				ctx.book.setField("abstractNote", "E2E auto-writer marker 4713.");
				await ctx.book.saveTx();
				let start = Date.now();
				await waitFor(async () => (await noteText()).includes("E2E auto-writer marker 4713."),
					"auto-sync to write the note again once this computer is the writer", 40000, 500);
				d.secondsAfterClaim = Math.round((Date.now() - start) / 1000);
				eq(notices.length, 1, "notices after this computer took over");
			}
			finally {
				setPref("autoSync", false);
				A.allow = allow;
				A.runtime.notify = notify;
				if (canNotify) A.runtime.canNotify = canNotify;
				if (notified) setPref("autoWriter.notified", notified);
				else Zotero.Prefs.clear(ZB_PREF + "autoWriter.notified", true);
				// Whatever happened above, the later tests write as the writer
				await A.claim(ctx.vault, { force: true }).catch(e => log(`claim in cleanup: ${e}`));
			}
		},
	},
	{
		name: "AI note through the plugin's fetch with a stubbed Claude API (no network)",
		needs: ["sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)"],
		async fn(d) {
			let ZB = zb();
			let pluginGlobal = Components.utils.getGlobalForObject(ZB.main.run);
			let realFetch = pluginGlobal.fetch;
			let calls = [];
			const KEY = "sk-ant-e2e-fake-key";
			// Headings of the built-in note template (llm.js): the item pane summary is the 一句話摘要 section
			const AI_MD = "## 一句話摘要\nE2E stubbed summary sentence.\n\n## 研究設計\n- Randomised trial.";
			let stub = async (url, init) => {
				calls.push({ url: String(url), apiKey: init && init.headers && init.headers["x-api-key"] });
				if (!String(url).startsWith("https://api.anthropic.com/")) throw new Error(`unexpected network call to ${url}`);
				return new pluginGlobal.Response(JSON.stringify({
					model: "e2e-model", stop_reason: "end_turn",
					content: [{ type: "text", text: AI_MD }],
					usage: { input_tokens: 1000, output_tokens: 200 },
				}), { status: 200, headers: { "content-type": "application/json" } });
			};
			Object.defineProperty(pluginGlobal, "fetch", { value: stub, writable: true, configurable: true });
			check(pluginGlobal.fetch === stub, "could not replace fetch in the plugin scope");
			let retry = ZB.main.runtime.retry;
			ZB.main.runtime.retry = { maxRetries: 0 };
			try {
				await ZB.secrets.set("anthropicKey", KEY);
				setPref("llm.provider", "anthropic");
				await ZB.main.run([ctx.english], { targets: ["obsidian"], ai: "regenerate" });
			}
			finally {
				Object.defineProperty(pluginGlobal, "fetch", { value: realFetch, writable: true, configurable: true });
				ZB.main.runtime.retry = retry;
				await ZB.secrets.clear("anthropicKey");
			}
			d.calls = calls;
			eq(calls.length, 1, "fetch calls");
			eq(calls[0].apiKey, KEY, "x-api-key sent (read from the login manager)");
			let note = ZB.adapter.getAINote(ctx.english);
			check(note, "no AI child note (tag zotero-bridge-ai) was saved under the item");
			check(note.getNote().includes("E2E stubbed summary sentence."), "AI child note does not contain the generated text");
			check((await dbTags(note.id)).includes("zotero-bridge-ai"), "AI note lacks the zotero-bridge-ai tag in the database");
			let n = await findNote(ctx.noteDir, ctx.english.key);
			check(n && n.text.includes("E2E stubbed summary sentence."), "Obsidian note does not contain the AI note");
			eq(fmValue(frontmatter(n.text), "ai_model"), "e2e-model", "ai_model frontmatter");
			ctx.aiNote = note;
		},
		// Without an OS key store, secrets.js logs the encryption failure before falling back (documented)
		get allow() {
			return ctx.keyStoreUsable ? null : /os-keystore|OSKeyStore|key store|鑰匙圈/i;
		},
	},
	{
		name: "item pane section renders (renderPane in the main window and the real item pane)",
		needs: ["item pane section is registered", "AI note through the plugin's fetch with a stubbed Claude API (no network)"],
		async fn(d) {
			let win = mainWindow();
			let doc = win.document;
			// The hook itself, on a real document and item
			let body = doc.createElement("div");
			let summary = null;
			zb().main.renderPane({ doc, body, item: ctx.english, setSectionSummary: (s) => {
				summary = s;
			} });
			check(body.textContent.includes("E2E stubbed summary sentence."), `renderPane() output lacks the AI note: ${body.textContent.slice(0, 200)}`);
			check(summary && summary.includes("E2E stubbed summary"), `setSectionSummary got ${JSON.stringify(summary)}`);
			check(body.querySelectorAll("button").length >= 2, "renderPane() made no action buttons");
			// The panel's stylesheet is in the main window (sidepanel.css)
			check(doc.getElementById("zotero-bridge-sidepanel-css"), "no #zotero-bridge-sidepanel-css in the main window");
			// The real item pane: select the item and wait for the section to render
			await win.ZoteroPane.selectItem(ctx.english.id);
			let section = await waitFor(() => [...doc.querySelectorAll("item-pane-custom-section")].find(e => e.dataset.pane === ctx.paneKey),
				`<item-pane-custom-section data-pane="${ctx.paneKey}"> in the item pane`, 20000);
			// The ZotMax icon in the item pane's side navigation
			let details = section.closest("item-details");
			let sidenav = (details && details.querySelector("item-pane-sidenav")) || doc.querySelector("#zotero-item-pane item-pane-sidenav");
			d.sidenavPanes = sidenav ? [...sidenav.querySelectorAll("[data-pane]")].map(e => String(e.dataset.pane)) : null;
			check(sidenav && [...sidenav.querySelectorAll("[data-pane]")].some(e => e.dataset.pane === ctx.paneKey), `no ZotMax button in the item pane's side navigation (panes: ${JSON.stringify(d.sidenavPanes)})`);
			if (details && details.scrollToPane) details.scrollToPane(ctx.paneKey, "instant");
			await waitFor(() => section.textContent.includes("E2E stubbed summary sentence."),
				"the plugin's item pane section to render the AI note", 20000);
			d.sectionText = section.textContent.replace(/\s+/g, " ").slice(0, 200);
			let part = id => section.querySelector(`[data-zb-sub="${id}"]`);
			check(part("keyPoints") && part("keyPoints").textContent.includes("E2E stubbed summary sentence."), "重點 does not show the take-away");
			check(part("actions"), "no 動作 part");
			d.commands = [...part("actions").querySelectorAll("button[data-zb-command]")].map(b => String(b.dataset.zbCommand));
			// The stubbed key is gone again: without AI 「同步」 is the one sync
			check(d.commands.includes("sync") && !d.commands.includes("sync-no-ai") && d.commands.includes("palette"), `動作 commands ${JSON.stringify(d.commands)}`);
			// The red highlight of the sync test, under 我的劃線
			d.highlights = String(part("highlights") && part("highlights").dataset.zbCount);
			eq(d.highlights, "1", "highlights counted in 我的劃線");
			// The literature note the earlier sync wrote: its link, once read
			await waitFor(() => section.querySelector("[data-zb-link=obsidian]"), "在 Obsidian 開啟筆記 in 重點", 20000);
			// A button runs its catalog command on this item: 同步 (Obsidian only: no Notion configured, no key)
			// 1.1.0: last_synced is a local date and a note whose content is unchanged is not rewritten, so the note is
			// made stale first (an old date and a stray line in the managed block): the sync must rewrite it
			let found = await findNote(ctx.noteDir, ctx.english.key);
			let stale = found.text.replace(/^(last_synced:[ \t]*"?)[^"\n]*/m, (m, head) => `${head}2000-01-01`)
				.replace(/(%% zotero-bridge:start[^\n]*%%\n)/, "$1E2E stale line 0815\n");
			check(stale.includes("E2E stale line 0815") && fmValue(frontmatter(stale), "last_synced") === "2000-01-01",
				`could not make the English note stale (last_synced ${JSON.stringify(fmValue(frontmatter(found.text), "last_synced"))})`);
			await IOUtils.writeUTF8(found.path, stale);
			part("actions").querySelector("button[data-zb-command=sync]").click();
			// Runs are queued: an empty run resolves after it
			await delay(200);
			await zb().main.run([], {});
			let after = (await findNote(ctx.noteDir, ctx.english.key)).text;
			d.lastSynced = { before: "2000-01-01", after: String(fmValue(frontmatter(after), "last_synced")) };
			check(!after.includes("E2E stale line 0815"), "the click did not sync the item (the stray line in the managed block is still there)");
			check(/^\d{4}-\d{2}-\d{2}$/.test(d.lastSynced.after) && d.lastSynced.after !== "2000-01-01",
				`last_synced after the click should be today's local date (YYYY-MM-DD): ${JSON.stringify(d.lastSynced)}`);
			// …and the panel refreshed with the sync time
			let fresh = () => [...doc.querySelectorAll("item-pane-custom-section")].find(e => e.dataset.pane === ctx.paneKey);
			await waitFor(() => {
				let line = fresh() && fresh().querySelector("[data-zb-synced]");
				return line && !line.hidden;
			}, "the last sync time under 狀態", 20000);
		},
	},
	{
		name: "the ZotMax panel is in the reader's side pane next to the PDF",
		needs: ["item pane section renders (renderPane in the main window and the real item pane)"],
		timeout: 90000,
		async fn(d) {
			let win = mainWindow();
			let doc = win.document;
			let reader = await Zotero.Reader.open(ctx.textPDF.id);
			check(reader, "Zotero.Reader.open returned nothing");
			let tabID = reader.tabID;
			d.tabID = String(tabID);
			try {
				await waitFor(() => win.Zotero_Tabs && win.Zotero_Tabs.selectedID === tabID, "the reader tab to be selected", 30000);
				let pane = doc.getElementById("zotero-context-pane");
				check(pane, "no #zotero-context-pane in the main window");
				// A collapsed side pane is opened, as the user would
				try {
					let splitter = doc.getElementById("zotero-context-splitter");
					d.collapsed = !!(splitter && splitter.getAttribute("state") === "collapsed");
					if (d.collapsed && win.ZoteroContextPane && win.ZoteroContextPane.togglePane) win.ZoteroContextPane.togglePane();
				}
				catch (e) {
					d.toggleError = String(e);
				}
				let section = await waitFor(() => [...pane.querySelectorAll("item-pane-custom-section")].find(e => e.dataset.pane === ctx.paneKey),
					`<item-pane-custom-section data-pane="${ctx.paneKey}"> in the reader's side pane`, 30000);
				let sidenavs = [...pane.querySelectorAll("item-pane-sidenav")];
				d.sidenavPanes = sidenavs.map(n => [...n.querySelectorAll("[data-pane]")].map(e => String(e.dataset.pane)));
				check(sidenavs.some(n => [...n.querySelectorAll("[data-pane]")].some(e => e.dataset.pane === ctx.paneKey)), `no ZotMax button in the reader's side navigation (${JSON.stringify(d.sidenavPanes)})`);
				let details = section.closest("item-details");
				if (details && details.scrollToPane) details.scrollToPane(ctx.paneKey, "instant");
				// The PDF's parent item: its AI note
				await waitFor(() => {
					let kp = section.querySelector('[data-zb-sub="keyPoints"]');
					return kp && kp.textContent.includes("E2E stubbed summary sentence.");
				}, "the panel to show the parent item's 重點 in the reader", 30000);
				d.sectionText = section.textContent.replace(/\s+/g, " ").slice(0, 200);
			}
			finally {
				try {
					win.Zotero_Tabs.close(tabID);
				}
				catch (e) {
					d.closeError = String(e);
				}
			}
		},
	},
	{
		name: "評讀陪練: the coach compares an AI's answers from text.pdf with the form and records 保留我的判斷 (stubbed Claude API)",
		needs: ["AI note through the plugin's fetch with a stubbed Claude API (no network)"],
		async fn(d) {
			let ZB = zb();
			let AF = ZB.appraisalForm;
			let T = ZB.appraisalTools;
			let pluginGlobal = Components.utils.getGlobalForObject(ZB.main.run);
			let realFetch = pluginGlobal.fetch;
			let calls = [];
			const KEY = "sk-ant-e2e-fake-key";
			// The user's own appraisal: every closed CASP RCT item, item 7 answered 否
			let answers = {};
			for (let item of ZB.appraisalCoach.closedItems("casp-rct")) answers[item.id] = { answer: "是", note: "", source: "human" };
			answers["7"] = { answer: "否", note: "E2E own note", source: "human" };
			// The AI: the same except item 7, with a sentence that is in text.pdf (make-fixtures.mjs)
			const QUOTE = "The intervention reduced the rate of falls by thirty percent compared with usual care.";
			let aiItems = Object.keys(answers).map(id => ({ id, answer: "是", reason: `E2E reason ${id}`, quotes: [] }));
			aiItems.find(i => i.id === "7").quotes = [{ text: QUOTE, page: "1" }];
			let stub = async (url, init) => {
				let body = JSON.parse(init.body);
				calls.push({ url: String(url), system: body.system ? body.system.length : 0, user: String(body.messages[0].content) });
				if (!String(url).startsWith("https://api.anthropic.com/")) throw new Error(`unexpected network call to ${url}`);
				return new pluginGlobal.Response(JSON.stringify({
					model: "e2e-model", stop_reason: "end_turn",
					content: [{ type: "text", text: JSON.stringify({ items: aiItems }) }],
					usage: { input_tokens: 2000, output_tokens: 400 },
				}), { status: 200, headers: { "content-type": "application/json" } });
			};
			let retry = ZB.main.runtime.retry;
			let formNote = null;
			try {
				setPref("feature.appraisalCoach", true);
				check(ZB.appraisalCoach.enabled(), "評讀陪練 should be on (it needs 文獻評讀表 and AI 文獻筆記)");
				let saved = await AF.saveRecord(ctx.english, T.normalizeRecord({ tool: "casp-rct", answers, overall: "納入" }));
				formNote = saved.note;
				AF._paneState.delete(ctx.english.id);
				d.blocked = String(ZB.appraisalCoach.blockedReason(ctx.english));
				eq(d.blocked, "", "blockedReason with every item answered");
				Object.defineProperty(pluginGlobal, "fetch", { value: stub, writable: true, configurable: true });
				ZB.main.runtime.retry = { maxRetries: 0 };
				await ZB.secrets.set("anthropicKey", KEY);
				setPref("llm.provider", "anthropic");
				let confirmText = "";
				let run = await ZB.appraisalCoach.run(ctx.english, { confirm: (text) => {
					confirmText = String(text);
					return true;
				} });
				d.confirm = confirmText.slice(0, 200);
				check(run, "run() returned nothing (cancelled or failed; see the plugin errors)");
				d.summary = String(ZB.appraisalCoach.summaryText(run));
			}
			finally {
				Object.defineProperty(pluginGlobal, "fetch", { value: realFetch, writable: true, configurable: true });
				ZB.main.runtime.retry = retry;
				await ZB.secrets.clear("anthropicKey");
			}
			d.calls = calls.map(c => ({ url: c.url, system: c.system, userChars: c.user.length }));
			eq(calls.length, 1, "fetch calls");
			check(calls[0].system === 2, `system blocks: ${calls[0].system}, expected the instructions and the checklist`);
			check(calls[0].user.includes("falls by thirty percent"), "the request lacks text.pdf's full text");
			check(!calls[0].user.includes("E2E own note"), "the user's note went into the request");
			eq(d.summary, "13 題中 12 題一致，1 題不同（一致 92%）", "summary");
			let stored = () => AF.readNoteHTML(AF.getFormNote(ctx.english).getNote());
			let item7 = stored().coach[0].items.find(i => i.id === "7");
			d.item7 = { user: String(item7.user), ai: String(item7.ai), quotes: item7.quotes.length, page: Number(item7.quotes[0] && item7.quotes[0].page) || 0 };
			eq(d.item7.quotes, 1, "the quote from text.pdf is verified");
			eq(d.item7.page, 1, "the quote's PDF page");

			// The form in the real item pane document: exactly item 7 listed, then 「保留我的判斷」
			let doc = mainWindow().document;
			let body = doc.createElement("div");
			ZB.main.renderPane({ doc, body, item: ctx.english, setSectionSummary: () => {} });
			let section = body.querySelector("[data-zb-coach]");
			check(section, "no 評讀陪練 results in the open form");
			let listed = [...section.children].filter(e => e.hasAttribute("data-zb-coach-item")).map(e => String(e.getAttribute("data-zb-coach-item")));
			d.listed = listed;
			eq(JSON.stringify(listed), JSON.stringify(["7"]), "items listed as different");
			let keep = section.querySelector('[data-zb-coach-item="7"] [data-zb-coach-decide="kept"]');
			check(keep, "no 保留我的判斷 button");
			keep.click();
			await waitFor(() => {
				let it = stored().coach[0].items.find(i => i.id === "7");
				return it && it.decision === "kept";
			}, "the decision in the note JSON", 10000);
			let after = stored();
			d.decision = { decision: String(after.coach[0].items.find(i => i.id === "7").decision), answer: String(after.answers["7"].answer) };
			eq(d.decision.answer, "否", "保留我的判斷 keeps the user's answer");
			d.line = String(ZB.appraisalCoach.summaryLine(after));
			eq(d.line, "評讀陪練：一致 12/13，修改 0 題", "synced line");
			let ledger = JSON.parse(Zotero.Prefs.get(ZB_PREF + "usage.ledger", true) || "{}");
			let month = ledger[ZB.usage.monthKey()];
			d.ledgerModels = month ? Object.keys(month.byModel || {}) : [];
			check(d.ledgerModels.includes("e2e-model"), `no usage ledger entry for e2e-model (${JSON.stringify(d.ledgerModels)})`);
			// Leave the item as it was for the tests after this one
			AF._paneState.delete(ctx.english.id);
			if (formNote) await formNote.eraseTx();
			Zotero.Prefs.clear(ZB_PREF + "feature.appraisalCoach", true);
		},
		get allow() {
			return ctx.keyStoreUsable ? null : /os-keystore|OSKeyStore|key store|鑰匙圈/i;
		},
	},
	{
		name: "讀懂統計: a selection of text.pdf explained in the reader's panel with a stubbed AI; the invented number is removed",
		needs: ["the ZotMax panel is in the reader's side pane next to the PDF"],
		timeout: 90000,
		async fn(d) {
			let ZB = zb();
			let S = ZB.statsExplainer;
			let win = mainWindow();
			let doc = win.document;
			// The selection: a sentence of text.pdf as the PDF worker reads it
			let full = await Zotero.PDFWorker.getFullText(ctx.textPDF.id, 1);
			const SENTENCE = "The intervention reduced the rate of falls by thirty percent compared with usual care.";
			check(String(full.text).replace(/\s+/g, " ").includes(SENTENCE), "text.pdf does not contain the sentence to select");
			// The stub's answer: no number is in the selection or text.pdf, so 30% and 0.7 are invented
			const ANSWER = JSON.stringify({
				terms: [{ term: "rate of falls", what: "跌倒率", here: "下降 30%，相當於 rate ratio 0.7" }],
				restatement: "介入讓跌倒率下降三成。",
				clinical: "對社區長者有意義。",
				cautions: ["這段沒有寫信賴區間。"],
			});
			let pluginGlobal = Components.utils.getGlobalForObject(ZB.main.run);
			let realFetch = pluginGlobal.fetch;
			let calls = [];
			let stub = async (url) => {
				calls.push(String(url));
				if (!String(url).startsWith("https://api.anthropic.com/")) throw new Error(`unexpected network call to ${url}`);
				return new pluginGlobal.Response(JSON.stringify({
					model: "e2e-model", stop_reason: "end_turn",
					content: [{ type: "text", text: ANSWER }],
					usage: { input_tokens: 800, output_tokens: 200 },
				}), { status: 200, headers: { "content-type": "application/json" } });
			};
			let before = {
				on: Zotero.Prefs.get(ZB_PREF + "feature.statsExplainer", true),
				confirm: Zotero.Prefs.get(ZB_PREF + "statsExplainer.confirm", true),
			};
			Object.defineProperty(pluginGlobal, "fetch", { value: stub, writable: true, configurable: true });
			let retry = ZB.main.runtime.retry;
			ZB.main.runtime.retry = { maxRetries: 0 };
			let reader = null;
			try {
				await ZB.secrets.set("anthropicKey", "sk-ant-e2e-fake-key");
				setPref("llm.provider", "anthropic");
				setPref("feature.statsExplainer", true);
				setPref("statsExplainer.confirm", "never");
				d.listening = !!S.listening;
				check(S.listening, "the reader listener is not registered (Zotero.Reader.registerEventListener)");
				reader = await Zotero.Reader.open(ctx.textPDF.id);
				check(reader, "Zotero.Reader.open returned nothing");
				await waitFor(() => win.Zotero_Tabs && win.Zotero_Tabs.selectedID === reader.tabID, "the reader tab to be selected", 30000);
				// The popup event as the reader dispatches it, through Zotero's own dispatcher when it has one
				let holder = doc.createElement("div");
				let event = {
					type: "renderTextSelectionPopup", reader, doc,
					params: { annotation: { text: SENTENCE, pageLabel: "1", position: { pageIndex: 0, rects: [[72, 700, 500, 712]] } } },
					append: (...nodes) => holder.append(...nodes),
				};
				d.dispatch = typeof Zotero.Reader._dispatchEvent === "function" ? "Zotero.Reader._dispatchEvent" : "onSelectionPopup";
				if (d.dispatch === "Zotero.Reader._dispatchEvent") Zotero.Reader._dispatchEvent(event);
				else S.onSelectionPopup(event);
				let button = holder.querySelector("button[data-zb-stats=explain]");
				check(button, "no 「ZotMax：解釋統計」 button in the popup");
				d.buttonText = String(button.textContent);
				button.click();
				await waitFor(() => S.loadRecord(ctx.english).entries.length > 0, "the explanation saved in the child note", 30000);
				eq(calls.length, 1, "fetch calls");
				let entry = S.loadRecord(ctx.english).entries[0];
				d.removed = entry.removed.terms;
				d.here = String(entry.explanation.terms[0].here);
				check(!/30|0\.7/.test(d.here), `the invented numbers stayed: ${d.here}`);
				check(d.here.includes(S.REMOVED), `no removal marker: ${d.here}`);
				// The reader's side pane shows it under 統計解釋
				let pane = doc.getElementById("zotero-context-pane");
				let section = await waitFor(() => [...pane.querySelectorAll("item-pane-custom-section")].find(e => e.dataset.pane === ctx.paneKey),
					"the ZotMax section in the reader's side pane", 30000);
				let part = await waitFor(() => section.querySelector('[data-zb-sub="stats"] [data-zb-entry]') && section.querySelector('[data-zb-sub="stats"]'),
					"統計解釋 in the reader's side pane", 30000);
				d.partText = part.textContent.replace(/\s+/g, " ").slice(0, 300);
				check(part.querySelector("[data-zb-removed]"), "no removed-number marker in the panel");
				check(part.querySelector("[data-zb-warning]"), "no 「這個數字不在原文裡」 warning in the panel");
				check(!/30%/.test(part.textContent), "the panel shows the invented 30%");
				// 存到筆記: the literature note of the earlier sync gets the 「統計筆記」 callout
				await S.saveToNote(ctx.english, entry.id);
				let note = await findNote(ctx.noteDir, ctx.english.key);
				check(note && note.text.includes("[!note]- 統計筆記"), "存到筆記 did not write the 「統計筆記」 callout");
				check(note.text.indexOf("統計筆記") > note.text.indexOf("%% zotero-bridge:end %%"), "the callout is inside the managed block");
			}
			finally {
				Object.defineProperty(pluginGlobal, "fetch", { value: realFetch, writable: true, configurable: true });
				ZB.main.runtime.retry = retry;
				await ZB.secrets.clear("anthropicKey");
				setPref("feature.statsExplainer", before.on === undefined ? false : before.on);
				setPref("statsExplainer.confirm", before.confirm || "above");
				if (reader) {
					try {
						win.Zotero_Tabs.close(reader.tabID);
					}
					catch (e) {
						d.closeError = String(e);
					}
				}
			}
		},
		get allow() {
			return ctx.keyStoreUsable ? null : /os-keystore|OSKeyStore|key store|鑰匙圈/i;
		},
	},
	{
		name: "文獻自動分類 by rules and heuristics creates real sub-collections; undo removes exactly them (ZB.classify)",
		needs: ["create items with PDF attachments in the real library"],
		async fn(d) {
			let C = zb().classify;
			let libraryID = Zotero.Libraries.userLibraryID;
			// Rules and the study-design guess only: no AI, no network
			setPref("classify.ruleList", "跌倒 = title:falls OR tag:跌倒\n中文文獻 = language:zh\n近年 = year>=2020");
			setPref("classify.topics", false);
			setPref("classify.pico", false);
			let topLevel = name => Zotero.Collections.getByLibrary(libraryID).filter(c => !c.deleted && c.name === name);
			let child = (parent, name) => parent && Zotero.Collections.getByParent(parent.id).find(c => !c.deleted && c.name === name);
			// Members straight from the database (collectionItems), not from the objects' caches
			let members = async (collection) => {
				let ids = await Zotero.DB.columnQueryAsync("SELECT itemID FROM collectionItems WHERE collectionID=?", [collection.id]);
				return Zotero.Items.get(ids || []).map(i => i.key).sort();
			};
			let same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
			let reviewBefore = await members(ctx.collection);
			try {
				check(!topLevel("自動分類").length, "a collection 自動分類 already exists before the test");
				let items = [ctx.english, ctx.chinese, ctx.book, ctx.extra1, ctx.extra2];
				let plan = await C.suggest(items, { ui: { confirmAI: () => "skip", status: () => {} } });
				check(plan && Array.isArray(plan.items), `suggest() returned ${JSON.stringify(plan)}`);
				d.notes = plain(plan.notes);
				let picks = C.defaultPicks(plan);
				d.picks = picks.map(p => `${p.itemKey} → ${p.dimension}/${p.value}`);
				let want = [
					`${ctx.english.key} → rule/跌倒`, `${ctx.english.key} → rule/近年`,
					`${ctx.chinese.key} → rule/跌倒`, `${ctx.chinese.key} → rule/中文文獻`, `${ctx.chinese.key} → rule/近年`,
					`${ctx.extra1.key} → rule/近年`, `${ctx.extra2.key} → design/Cohort`,
				].sort();
				check(same(d.picks.slice().sort(), want), `pre-checked suggestions ${JSON.stringify(d.picks)}, expected ${JSON.stringify(want)}`);

				let result = await C.apply(plan, picks);
				d.apply = result;
				eq(result.errors.length, 0, `apply() errors: ${result.errors.join("; ")}`);
				eq(result.added, 7, "memberships added");
				eq(result.created, 7, "collections created (自動分類, 規則, 跌倒, 中文文獻, 近年, 研究設計, Cohort)");
				let parent = topLevel("自動分類");
				eq(parent.length, 1, "top-level collections named 自動分類");
				let rules = child(parent[0], "規則");
				let design = child(parent[0], "研究設計");
				check(rules && design, `folders under 自動分類: ${Zotero.Collections.getByParent(parent[0].id).map(c => c.name).join(", ")}`);
				let expect = {
					"跌倒": [ctx.english.key, ctx.chinese.key],
					"中文文獻": [ctx.chinese.key],
					"近年": [ctx.english.key, ctx.chinese.key, ctx.extra1.key],
				};
				let problems = [];
				for (let [name, keys] of Object.entries(expect)) {
					let c = child(rules, name);
					if (!c) {
						problems.push(`no 自動分類/規則/${name}`);
						continue;
					}
					let got = await members(c);
					if (!same(got, keys.slice().sort())) problems.push(`規則/${name} holds ${JSON.stringify(got)}, expected ${JSON.stringify(keys.slice().sort())}`);
				}
				let cohort = child(design, "Cohort");
				if (!cohort) problems.push("no 自動分類/研究設計/Cohort");
				else if (!same(await members(cohort), [ctx.extra2.key])) problems.push(`研究設計/Cohort holds ${JSON.stringify(await members(cohort))}`);
				check(!problems.length, problems.join("; "));
				check(same(await members(ctx.collection), reviewBefore), "the user's collection E2E Review changed");
				let last = C.readLastRun();
				check(last && last.libraries.length === 1 && last.libraries[0].created.length === 7, `classify.lastRun ${JSON.stringify(last)}`);

				// Again: everything is reused, nothing added, the undo record stays
				let again = await C.apply(await C.suggest(items, { ui: { confirmAI: () => "skip", status: () => {} } }), picks);
				d.again = again;
				eq(again.created, 0, "collections created by a second identical run");
				eq(again.added, 0, "memberships added by a second identical run");
				eq(again.already, 7, "picks already in place on the second run");
				eq(topLevel("自動分類").length, 1, "top-level 自動分類 after the second run");
				check(same(C.readLastRun(), last), "a run that changed nothing replaced the undo record");

				// 復原上次分類
				let undo = await C.undoLast({ silent: true });
				d.undo = undo;
				check(undo, "undoLast() returned null");
				eq(undo.removed, 7, "memberships removed by undo");
				eq(undo.deleted, 7, "collections deleted by undo");
				eq(undo.kept.length, 0, `collections kept by undo: ${undo.kept.join(", ")}`);
				eq(topLevel("自動分類").length, 0, "top-level 自動分類 after undo");
				let left = await Zotero.DB.valueQueryAsync("SELECT COUNT(*) FROM collections WHERE collectionName IN ('自動分類', '規則', '研究設計', '跌倒', '中文文獻', '近年', 'Cohort')");
				eq(Number(left), 0, "collections with the run's names left in the database");
				check(same(await members(ctx.collection), reviewBefore), "the user's collection E2E Review changed after undo");
				for (let name of ["english", "chinese", "extra1", "extra2"]) {
					check(!ctx[name].deleted, `${name} was deleted`);
				}
				eq(C.readLastRun(), null, "classify.lastRun after undo");
			}
			finally {
				if (C.readLastRun()) await C.undoLast({ silent: true });
				for (let key of ["classify.ruleList", "classify.topics", "classify.pico"]) Zotero.Prefs.clear(ZB_PREF + key, true);
			}
		},
	},
	{
		name: "文獻自動分類 review window opens from chrome://zotero-bridge/ and 取消 writes nothing",
		needs: ["文獻自動分類 by rules and heuristics creates real sub-collections; undo removes exactly them (ZB.classify)"],
		timeout: 60000,
		async fn(d) {
			let C = zb().classify;
			setPref("classify.ruleList", "跌倒 = title:falls");
			setPref("classify.topics", false);
			let win = null;
			try {
				let plan = await C.suggest([ctx.english, ctx.extra2], { ui: { confirmAI: () => "skip", status: () => {} } });
				let opened = null;
				let result = C.review(plan, { onOpen: (w) => {
					opened = w;
				} });
				win = await waitFor(() => opened, "the review window (chrome://zotero-bridge/content/classify-review.xhtml) to show the plan", 30000);
				let doc = win.document;
				d.url = doc.documentURI;
				eq(doc.documentURI, C.DIALOG_URL, "review window URL");
				let root = doc.getElementById(C.DIALOG_ROOT);
				let boxes = root.querySelectorAll("input[type=checkbox]");
				d.checkboxes = boxes.length;
				check(boxes.length >= 2, `only ${boxes.length} checkbox(es) in the review window`);
				d.summary = root.querySelector(".zb-cl-summary").textContent;
				check(/^已勾選 \d+ 項/.test(d.summary), `summary line: ${d.summary}`);
				d.titles = [...root.querySelectorAll(".zb-cl-item-title")].map(h => h.textContent);
				check(d.titles.includes("Exercise and falls"), `item titles: ${JSON.stringify(d.titles)}`);
				// classify-review.css is applied (registered chrome package)
				d.rootDisplay = win.getComputedStyle(root).display;
				eq(d.rootDisplay, "flex", "display of #zb-classify (is classify-review.css loaded?)");
				root.querySelector(".zb-cl-cancel").click();
				eq(await result, null, "review() result after 取消");
				await waitFor(() => win.closed, "the review window to close after 取消", 10000);
				eq(Zotero.Collections.getByLibrary(Zotero.Libraries.userLibraryID).filter(c => !c.deleted && c.name === "自動分類").length, 0, "collections named 自動分類 after 取消");
				eq(C.readLastRun(), null, "classify.lastRun after 取消");
			}
			finally {
				if (win && !win.closed) win.close();
				for (let key of ["classify.ruleList", "classify.topics"]) Zotero.Prefs.clear(ZB_PREF + key, true);
			}
		},
	},
	{
		name: "中文文獻補強: a messy Chinese record is analyzed, fixed through the review window from chrome://zotero-bridge/, and undone (ZB.zhMeta)",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		timeout: 60000,
		async fn(d) {
			let Z = zb().zhMeta;
			let EXTRA = "DOI: 10.6224/JN.202304_70(2).07";
			let messy = await createItem("journalArticle", {
				title: "護理人員跌倒預防衛教之成效：補強測試", date: "民國112年", publicationTitle: "護理雜誌", volume: "70(2)",
				pages: "４５－５６頁", extra: EXTRA, language: "",
			}, [{ name: "陳美玲、林小華", creatorType: "author" }]);
			let win = null;
			// Straight from the database, not the item's cache
			let stored = async (field) => String(await Zotero.DB.valueQueryAsync(
				"SELECT value FROM itemData JOIN itemDataValues USING (valueID) JOIN fields USING (fieldID) WHERE itemID=? AND fieldName=?", [messy.id, field]) || "");
			let names = () => messy.getCreatorsJSON().map(c => String(c.name || `${c.lastName}/${c.firstName}`));
			try {
				// What the module sees in the real item (Zotero's date, creators in single-field mode, field validity)
				let findings = Z.findingsFor(messy);
				d.findings = findings.map(f => `${f.id}:${f.confidence}`);
				let want = ["creators-0:sure", "date:sure", "volume:sure", "pages:sure", "DOI:sure", "language:sure"];
				check(JSON.stringify(d.findings) === JSON.stringify(want), `findings ${JSON.stringify(d.findings)}, expected ${JSON.stringify(want)}`);
				eq(Z.paneCount(messy), 6, "paneCount() for the ZotMax panel");

				// The review window: every finding sure, so every box starts ticked; 套用勾選的修正
				let plan = Z.buildPlan([messy]);
				let opened = null;
				let result = Z.review(plan, { onOpen: (w) => {
					opened = w;
				} });
				win = await waitFor(() => opened, "the review window (chrome://zotero-bridge/content/zh-meta-review.xhtml) to show the plan", 30000);
				let doc = win.document;
				eq(doc.documentURI, Z.DIALOG_URL, "review window URL");
				let root = doc.getElementById(Z.DIALOG_ROOT);
				// classify-review.css and zh-meta-review.css are applied (registered chrome package)
				d.rootDisplay = win.getComputedStyle(root).display;
				eq(d.rootDisplay, "flex", "display of #zb-zhmeta (is classify-review.css loaded?)");
				let row = root.querySelector(".zb-zm-row");
				d.rowDisplay = row ? win.getComputedStyle(row).display : "";
				eq(d.rowDisplay, "grid", "display of .zb-zm-row (is zh-meta-review.css loaded?)");
				let boxes = [...root.querySelectorAll("input[type=checkbox]")];
				d.checked = boxes.map(b => !!b.checked);
				check(boxes.length === 6 && boxes.every(b => b.checked), `checkboxes ${JSON.stringify(d.checked)}`);
				d.summary = String(root.querySelector(".zb-cl-summary").textContent);
				eq(d.summary, "已勾選 6 項修正，會改動 1 篇文獻。", "summary line");
				root.querySelector(".zb-cl-apply").click();
				let picks = await result;
				check(Array.isArray(picks) && picks.length === 6, `review() resolved with ${JSON.stringify(picks)}`);
				await waitFor(() => win.closed, "the review window to close after 套用", 10000);
				let applied = await Z.apply(plan, picks);
				d.apply = plain(applied);
				eq(applied.errors.length, 0, `apply() errors: ${applied.errors.join("; ")}`);
				eq(applied.fixes, 6, "fixes applied");

				let fixed = {};
				for (let f of ["date", "volume", "issue", "pages", "DOI", "extra", "language"]) fixed[f] = String(messy.getField(f));
				d.fixed = fixed;
				let wantFixed = { date: "2023", volume: "70", issue: "2", pages: "45-56", DOI: "10.6224/JN.202304_70(2).07", extra: "", language: "zh-TW" };
				check(JSON.stringify(fixed) === JSON.stringify(wantFixed), `fields after apply ${JSON.stringify(fixed)}`);
				eq(await stored("pages"), "45-56", "pages in the database");
				eq(await stored("language"), "zh-TW", "language in the database");
				d.creators = names();
				eq(JSON.stringify(d.creators), JSON.stringify(["陳美玲", "林小華"]), "creators after apply");
				eq(Z.findingsFor(messy).length, 0, "findings left after apply");
				check(Z.readLastRun(), "zhMeta.lastRun after apply");

				// 復原上一次中文文獻修正
				let undo = await Z.undoLast({ silent: true });
				d.undo = plain(undo);
				check(undo && undo.items === 1 && !undo.kept.length, `undoLast() returned ${JSON.stringify(undo)}`);
				let restored = {};
				for (let f of ["date", "volume", "issue", "pages", "DOI", "extra", "language"]) restored[f] = String(messy.getField(f));
				d.restored = restored;
				let wantRestored = { date: "民國112年", volume: "70(2)", issue: "", pages: "４５－５６頁", DOI: "", extra: EXTRA, language: "" };
				check(JSON.stringify(restored) === JSON.stringify(wantRestored), `fields after undo ${JSON.stringify(restored)}`);
				eq(await stored("pages"), "４５－５６頁", "pages in the database after undo");
				eq(JSON.stringify(names()), JSON.stringify(["陳美玲、林小華"]), "creators after undo");
				eq(Z.readLastRun(), null, "zhMeta.lastRun after undo");
			}
			finally {
				if (win && !win.closed) win.close();
				if (Z.readLastRun()) await Z.undoLast({ silent: true });
				await messy.eraseTx();
			}
		},
	},
	{
		name: "Word 中文 APA 樣式: both CSL-M styles install into the real Zotero; Zotero's own citeproc writes Chinese APA for zh-TW items and English APA for English ones, also with a Chinese document language (ZB.wordStyle)",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		timeout: 60000,
		// Zotero validates against CSL 1.0.2 and logs the CSL-M extensions (layout locale, default-locale-sort) once per
		// installed style; the install goes on, as it does for the Zotero 中文社群's styles
		allowUnattributed: [/^Style from ZotMax failed to validate/, /^Style from ZotMax failed to validate/],
		async fn(d) {
			let W = zb().wordStyle;
			let zh = await createItem("journalArticle", {
				title: "護理師主導運動對住院長者跌倒之成效：樣式測試", date: "2023", publicationTitle: "護理雜誌", volume: "70", issue: "2",
				pages: "45-56", DOI: "10.6224/JN.202304_70(2).07", language: "zh-TW",
			}, [{ name: "陳美玲", creatorType: "author" }, { lastName: "林", firstName: "小華", creatorType: "author" }]);
			let en = await createItem("journalArticle", {
				title: "Exercise and falls in hospital: A style test", date: "2021", publicationTitle: "Journal of Fall Research", volume: "12", issue: "3",
				pages: "100-110", language: "en",
			}, [{ lastName: "Lee", firstName: "Anna", creatorType: "author" }, { lastName: "Smith", firstName: "John", creatorType: "author" }, { lastName: "Brown", firstName: "Kate", creatorType: "author" }]);
			try {
				let results = await W.install({ force: true });
				d.install = results.map(r => `${r.title}: ${r.status}${r.error ? ` (${r.error})` : ""}`);
				check(results.every(r => r.status === "installed" || r.status === "updated"), `install: ${d.install.join("; ")}`);
				for (let s of W.STYLES) check(Zotero.Styles.get(s.id), `Zotero.Styles.get(${s.id}) is empty after install`);
				eq((await W.status()).every(s => s.installed), true, "status() after install");
				// Installing again with nothing newer bundled: nothing to do
				eq((await W.install()).map(r => r.status).join(","), "current,current", "a second install without force");
				for (let lang of ["en-US", "zh-TW"]) {
					let engine = Zotero.Styles.get(W.STYLES[0].id).getCiteProc(lang, "text");
					let bib = Zotero.Cite.makeFormattedBibliographyOrCitationList(engine, [en, zh], "text").trim();
					d[`bibliography ${lang}`] = bib;
					let lines = bib.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
					eq(lines.length, 2, `two references (${lang})`);
					eq(lines[0], "陳美玲、林小華（2023）。護理師主導運動對住院長者跌倒之成效：樣式測試。護理雜誌，70(2)，45–56。https://doi.org/10.6224/JN.202304_70(2).07",
						`the Chinese reference comes first, in Chinese APA (${lang})`);
					check(/^Lee, A\., Smith, J\., & Brown, K\. \(2021\)\. Exercise and falls in hospital: A style test\. Journal of Fall Research, 12\(3\), 100–110\.$/.test(lines[1]),
						`the English reference is the official APA 7 (${lang}): ${lines[1]}`);
					let cites = Zotero.Cite.makeFormattedBibliographyOrCitationList(engine, [zh, en], "text", true).trim();
					d[`citations ${lang}`] = cites;
					check(cites.includes("(陳美玲、林小華，2023)") && cites.includes("(Lee et al., 2021)"), `in-text citations (${lang}): ${cites}`);
				}
				// The 台灣護理學會 variant: 「．」 between parts
				let twna = Zotero.Styles.get(W.STYLES[1].id).getCiteProc("en-US", "text");
				let line = Zotero.Cite.makeFormattedBibliographyOrCitationList(twna, [zh], "text").trim();
				eq(line, "陳美玲、林小華（2023）．護理師主導運動對住院長者跌倒之成效：樣式測試．護理雜誌，70(2)，45–56。https://doi.org/10.6224/JN.202304_70(2).07", "the 台灣護理學會 variant");
			}
			finally {
				for (let s of W.STYLES) {
					let style = Zotero.Styles.get(s.id);
					if (style) await style.remove();
				}
				await zh.eraseTx();
				await en.eraseTx();
			}
		},
	},
	{
		name: "PICO 問題卡 is saved for the collection and heads the PRISMA note; PICO 表 writes the note, CSV and HTML into the vault's Reviews folder; both windows open from chrome://zotero-bridge/ (ZB.pico)",
		needs: ["AI note through the plugin's fetch with a stubbed Claude API (no network)", "screening decisions on real items and the PRISMA note (ZB.screening)"],
		timeout: 90000,
		async fn(d) {
			let ZB = zb();
			let PI = ZB.pico;
			let C = ZB.commands;
			let win = null;
			let cardsBefore = Zotero.Prefs.get(ZB_PREF + "pico.cards", true);
			try {
				eq(C.isVisible(C.get("pico-card")), true, "PICO 問題卡 shows in 研究生引導");
				eq(C.isVisible(C.get("pico-table")), true, "PICO 表 shows in 研究生引導");
				// The card, saved through the command with a stubbed window
				let card = { type: "treatment", p: "65 歲以上住院病人 older inpatients", i: "運動 exercise", c: "常規照護 usual care", o: "跌倒 falls", t: "12 週",
					setting: "內科病房", question: "在 65 歲以上住院病人中，運動相較於常規照護，對跌倒的效果如何？", notes: "" };
				let dialogInfo = null;
				let saved = await PI.openCard(ctx.collection, { dialog: async (info) => {
					dialogInfo = { scopeName: info.scopeName, isNew: info.isNew, search: info.search };
					return card;
				} });
				d.cardDialog = dialogInfo;
				eq(dialogInfo.scopeName, "E2E Review", "the card belongs to the collection");
				eq(dialogInfo.isNew, true, "no card before");
				check(saved && saved.saved && saved.saved.p === card.p, `openCard returned ${JSON.stringify(saved)}`);
				let stored = PI.cardFor(ctx.collection);
				check(stored && stored.question === card.question, "cardFor() reads the saved card back");
				check(/^library\/collections\/[A-Z0-9]+$/.test(Object.keys(JSON.parse(Zotero.Prefs.get(ZB_PREF + "pico.cards", true)))[0]), "keyed by the collection");
				eq(PI.cardFor(null), null, "the library has no card");
				let section = PI.prismaSection(ctx.collection);
				check(/\*\*研究問題\*\*：在 65 歲以上住院病人中/.test(section), "prismaSection() carries the question");
				check(/檢索式（英文詞）：`"older inpatients" AND exercise AND falls`/.test(section), `the search string through search-links.js: ${section}`);
				// The PRISMA note carries it
				let out = await ZB.screening.generateReport(ctx.collection);
				check(out && !out.errors.length, `generateReport errors: ${out && out.errors.join("; ")}`);
				let prisma = await IOUtils.readUTF8(PathUtils.join(ctx.noteDir, "Reviews", "E2E Review.md"));
				check(prisma.includes("## 本題 PICO") && prisma.indexOf("## 本題 PICO") < prisma.indexOf("> [!zm-board] PRISMA 2020"), "the PRISMA note heads with 本題 PICO, then the 看板");
				check(/^cssclasses:\n {2}- "zotmax-note"\n {2}- "zm-review"$/m.test(prisma), "the PRISMA note has the 看板 classes");
				// The table: the collection's full-text-included studies (english and chinese), english has an AI note
				let noticed = [];
				let info = null;
				let result = await PI.exportTable(ZB.adapter.itemsInCollection(ctx.collection, true), { name: "E2E Review", collection: ctx.collection }, {
					dialog: async (i) => {
						info = { scopeName: i.scopeName, titles: i.titles.length, screened: i.screened, noData: i.noData, hasCard: !!i.card, folderSource: i.folderSource, notion: i.notion };
						return { folder: i.folder, csv: true, html: true, notion: false };
					},
					notice: (n) => {
						noticed.push({ text: n.text, buttons: n.buttons.slice() });
						return "close";
					},
				});
				d.tableDialog = info;
				eq(info.scopeName, "E2E Review", "scope");
				eq(JSON.stringify(info.screened), JSON.stringify({ included: 2, total: 5 }), "screening has started: only the two full-text-included studies");
				eq(info.titles, 2, "two rows");
				eq(info.hasCard, true, "the card is offered");
				eq(info.folderSource, "vault", "into the vault's Reviews folder");
				check(result && result.dir === PathUtils.join(ctx.noteDir, "Reviews"), `the export went to ${result && result.dir}`);
				eq(JSON.stringify(result.files), JSON.stringify(["E2E Review PICO 表.md", "E2E Review PICO 表.csv", "E2E Review PICO 表.html"]), "files");
				eq(result.noData, 2, "the stubbed AI note has no structured data and the Chinese paper has no AI note: both rows are empty");
				let note = await IOUtils.readUTF8(PathUtils.join(result.dir, "E2E Review PICO 表.md"));
				d.noteHead = note.slice(0, 400);
				check(/^---\ntitle: "E2E Review：PICO 表"\ntype: "pico-table"\n/.test(note), "frontmatter");
				check(note.includes("> [!zm-board] 本題 PICO") && note.includes("## PICO 表（2 篇）"), "the card (看板) and the table");
				check(/\| \[\[Zotero\/[^\]|]+\\\|Lee & 陳, 2021\]\] \| /.test(note) || /\| Lee & 陳, 2021 \| /.test(note), `the English item's row: ${note.split("## PICO 表")[1]}`);
				check(/\| 對照本題 \|/.test(note), "the 對照本題 column (no row has data, so it only holds —)");
				check(note.includes("> [!zm-ref]- 沒有結構化資料的文獻（2）"), "both papers are listed without data (folded on the 看板)");
				check(note.trimEnd().endsWith("## ✍️ 我的筆記"), "the user's section at the end");
				// IOUtils.readUTF8 drops a BOM, so the bytes say whether it is there
				let csvBytes = await IOUtils.read(PathUtils.join(result.dir, "E2E Review PICO 表.csv"));
				check(csvBytes[0] === 0xEF && csvBytes[1] === 0xBB && csvBytes[2] === 0xBF, "CSV with a UTF-8 BOM");
				let csv = new TextDecoder().decode(csvBytes);
				check(csv.startsWith("文獻,作者,年份"), `CSV header: ${csv.slice(0, 60)}`);
				let html = await IOUtils.readUTF8(PathUtils.join(result.dir, "E2E Review PICO 表.html"));
				check(html.startsWith("<!DOCTYPE html>") && html.includes("<table"), "the HTML for Word");
				eq(JSON.stringify(noticed[0].buttons), JSON.stringify(["open", "copy", "close"]), "the dialog after it: 打開資料夾, 複製成表格, 關閉");
				d.notice = noticed[0].text;
				// Both windows from the registered chrome package, with the stylesheet; 取消 writes nothing
				let opened = null;
				let pending = PI.cardDialog({ scopeName: "E2E Review", card: PI.cardFor(ctx.collection), isNew: false, search: true }, { onOpen: (w) => {
					opened = w;
				} });
				win = await waitFor(() => opened, "the card window (chrome://zotero-bridge/content/pico-card.xhtml)", 30000);
				let root = win.document.getElementById(PI.CARD_ROOT);
				eq(win.document.documentURI, PI.CARD_URL, "card window URL");
				d.fieldDisplay = win.getComputedStyle(root.querySelector(".zb-pc-field")).display;
				eq(d.fieldDisplay, "grid", "display of .zb-pc-field (is pico.css loaded?)");
				eq(root.querySelector("#zb-pc-p").value, card.p, "the saved card fills the window");
				d.checks = [...root.querySelectorAll(".zb-pc-checks li")].map(li => li.textContent);
				d.links = [...root.querySelectorAll(".zb-pc-link")].map(b => b.textContent);
				check(d.links.includes("PubMed"), `database links: ${JSON.stringify(d.links)}`);
				root.querySelector(".zb-cl-cancel").click();
				eq(await pending, null, "cardDialog() after 取消");
				await waitFor(() => win.closed, "the card window to close after 取消", 10000);
				opened = null;
				pending = PI.tableDialog({ scopeName: "E2E Review", titles: ["a"], screened: null, noData: 0, card: PI.cardFor(ctx.collection), folder: result.dir, folderSource: "vault",
					files: { note: "x.md", csv: "x.csv", html: "x.html" }, notion: false }, { onOpen: (w) => {
					opened = w;
				} });
				win = await waitFor(() => opened, "the table window (chrome://zotero-bridge/content/pico-table.xhtml)", 30000);
				root = win.document.getElementById(PI.TABLE_ROOT);
				eq(win.document.documentURI, PI.TABLE_URL, "table window URL");
				d.cardDisplay = win.getComputedStyle(root.querySelector(".zb-pt-card")).display;
				eq(d.cardDisplay, "grid", "display of .zb-pt-card (is pico.css loaded?)");
				d.optionDisplay = win.getComputedStyle(root.querySelector(".zb-ge-option")).display;
				eq(d.optionDisplay, "grid", "display of .zb-ge-option (is export-window.css loaded?)");
				d.rowDisplay = win.getComputedStyle(root.querySelector(".zb-ge-row")).display;
				eq(d.rowDisplay, "flex", "display of .zb-ge-row (is export-window.css loaded?)");
				root.querySelector(".zb-cl-cancel").click();
				eq(await pending, null, "tableDialog() after 取消");
				await waitFor(() => win.closed, "the table window to close after 取消", 10000);
				// 刪除 through the command
				let deleted = await PI.openCard(ctx.collection, { dialog: async () => "delete" });
				check(deleted && deleted.deleted, "openCard with 刪除這張卡");
				eq(PI.cardFor(ctx.collection), null, "the card is gone");
			}
			finally {
				if (win && !win.closed) win.close();
				if (cardsBefore === undefined) Zotero.Prefs.clear(ZB_PREF + "pico.cards", true);
				else setPref("pico.cards", cardsBefore);
			}
		},
	},
	{
		name: "GRADE 證據確定性: the window opens from chrome://zotero-bridge/ with its stylesheets; an outcome is rated and 儲存並匯出 writes the Summary of Findings into the vault's Reviews folder (ZB.grade)",
		needs: ["AI note through the plugin's fetch with a stubbed Claude API (no network)", "screening decisions on real items and the PRISMA note (ZB.screening)"],
		timeout: 90000,
		async fn(d) {
			let GR = zb().grade;
			let tablesBefore = Zotero.Prefs.get(ZB_PREF + "grade.tables", true);
			let win = null;
			try {
				let opened = null;
				let pending = GR.open(ctx.collection, {
					dialog: info => GR.dialog(info, { onOpen: (w) => {
						opened = w;
					} }),
					notice: (info) => {
						d.notice = info.text;
						return "close";
					},
				});
				win = await waitFor(() => opened, "the GRADE window (chrome://zotero-bridge/content/grade.xhtml)", 30000);
				let root = win.document.getElementById(GR.ROOT);
				eq(win.document.documentURI, GR.URL, "window URL");
				d.title = root.querySelector(".zb-cl-title").textContent;
				d.suggestions = [...root.querySelectorAll("[data-zb-suggestions] button")].map(b => b.textContent);
				let input = root.querySelector("#zb-gr-add");
				input.value = "E2E 跌倒發生率";
				root.querySelector(".zb-gr-add").click();
				let sec = await waitFor(() => root.querySelector("[data-zb-outcome]"), "the outcome section", 10000);
				d.gridDisplay = win.getComputedStyle(sec.querySelector(".zb-gr-grid")).display;
				eq(d.gridDisplay, "grid", "display of .zb-gr-grid (is grade.css loaded?)");
				d.fieldDisplay = win.getComputedStyle(root.querySelector(".zb-pc-field")).display;
				eq(d.fieldDisplay, "grid", "display of .zb-pc-field (is pico.css loaded?)");
				let id = sec.getAttribute("data-zb-outcome");
				let box = sec.querySelector("[data-zb-study]");
				check(box, "the collection's studies are listed");
				if (!box.checked) box.click();
				let rob = win.document.getElementById(`zb-gr-${id}-rob`);
				rob.value = "1";
				rob.dispatchEvent(new win.Event("change"));
				let reason = win.document.getElementById(`zb-gr-${id}-rob-reason`);
				reason.value = "E2E 隨機分派不清楚";
				reason.dispatchEvent(new win.Event("input"));
				d.rating = sec.querySelector("[data-zb-rating]").textContent;
				check(/^⊕⊕⊕◯ 中|^⊕◯◯◯ 極低/.test(d.rating), `rating after one step down: ${d.rating}`);
				root.querySelector(".zb-cl-apply").click();
				let result = await pending;
				check(result && result.result, `open() result: ${JSON.stringify(result && Object.keys(result))}`);
				await waitFor(() => win.closed, "the GRADE window to close", 10000);
				let settings = await zb().main.readSettings();
				let dir = PathUtils.join(settings.vaultPath, ...zb().core.splitFolder(settings.defaults.obsidianFolder), "Reviews");
				eq(result.result.dir, dir, "the vault's Reviews folder");
				let note = await IOUtils.readUTF8(PathUtils.join(dir, `${result.saved && GR.fileNames("E2E Review").note}`)).catch(() => "");
				if (!note) {
					let names = (await IOUtils.getChildren(dir)).filter(p => /GRADE 證據摘要\.md$/.test(p));
					check(names.length, `no GRADE note in ${dir}`);
					note = await IOUtils.readUTF8(names[0]);
				}
				check(/\| E2E 跌倒發生率 \| 關鍵 \|/.test(note), "the SoF row in the note");
				check(/E2E 隨機分派不清楚/.test(note), "the reason as a footnote");
				let saved = GR.tableFor(ctx.collection);
				eq(saved && saved.outcomes.length, 1, "the rating kept for the collection");
			}
			finally {
				if (win && !win.closed) win.close();
				if (tablesBefore === undefined) Zotero.Prefs.clear(ZB_PREF + "grade.tables", true);
				else setPref("grade.tables", tablesBefore);
			}
		},
	},
	{
		name: "AI 筆記（複製貼上）: the window opens from chrome://zotero-bridge/ with its stylesheets; 複製 gives the paper's prompt; a pasted answer becomes the AI child note and the Obsidian note (ZB.manualAI)",
		needs: ["sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)"],
		timeout: 90000,
		async fn(d) {
			let MA = zb().manualAI;
			let item = ctx.extra1;
			let win = null;
			let copied = [];
			let opened = [];
			MA.runtime.copy = text => copied.push(text);
			MA.runtime.open = url => opened.push(url);
			try {
				let pending = MA.run([item], { onOpen: (w) => {
					win = w;
				} });
				await waitFor(() => win, "the 網頁版 AI window", 30000);
				let root = await waitFor(() => {
					let r = win.document.getElementById(MA.ROOT);
					return r && r.querySelector("#zb-ma-answer") ? r : null;
				}, "the window's content", 30000);
				eq(win.document.documentURI, MA.URL, "window URL");
				d.title = root.querySelector(".zb-cl-title").textContent;
				d.fieldDisplay = win.getComputedStyle(root.querySelector(".zb-pc-field")).display;
				eq(d.fieldDisplay, "grid", "display of .zb-pc-field (is pico.css loaded?)");
				let answer = root.querySelector("#zb-ma-answer");
				d.answerResize = win.getComputedStyle(answer).resize;
				eq(d.answerResize, "vertical", "resize of the answer box (is manual-ai.css loaded?)");
				eq(root.querySelector(".zb-cl-apply").disabled, true, "儲存 before anything is pasted");
				root.querySelector(".zb-ma-copy").click();
				d.copyStatus = await waitFor(() => {
					let t = root.querySelector("[data-zb-copy-status]").textContent;
					return /^已複製|複製失敗/.test(t) ? t : null;
				}, "the copied prompt", 30000);
				check(/^已複製/.test(d.copyStatus), `copy: ${d.copyStatus}`);
				check(copied.length === 1 && copied[0].includes("# 文獻資料") && copied[0].includes(item.getField("title")), "the prompt names the paper");
				root.querySelector("[data-zb-site=\"chatgpt\"]").click();
				eq(opened.join(), "https://chatgpt.com/", "the site opened");
				answer.value = "好的，以下是筆記。\n\n## 一句話摘要\nE2E 網頁版 AI 的一句話：運動介入降低住院長者跌倒。\n\n## 研究方法\n- 隨機對照試驗，64 位 65 歲以上住院病人\n- 介入組每日平衡與肌力運動 30 分鐘，對照組常規照護\n- 追蹤 12 週，主要結果為跌倒發生率\n\n## 主要結果\n- 跌倒率下降\n- 遵從度高\n\n"
					+ "```json\n" + JSON.stringify({ study_design: "RCT", sample_size: 64, evidence_level: "2", effect_direction: "有效" }) + "\n```";
				answer.dispatchEvent(new win.Event("input"));
				d.checks = [...root.querySelectorAll("[data-zb-checks] li")].map(li => li.getAttribute("data-zb-level"));
				eq(d.checks.join(), "ok,ok", "the live checks");
				let model = root.querySelector("#zb-ma-model");
				model.value = "E2E 網頁版";
				root.querySelector(".zb-cl-apply").click();
				let result = await pending;
				eq(result && result.saved, 1, "saved notes");
				await waitFor(() => win.closed, "the window to close", 10000);
				let ai = zb().main.readAINote(zb().adapter.getAINote(item).getNote());
				eq(ai.model, "E2E 網頁版", "the AI note's model");
				eq(ai.data && ai.data.study_design, "RCT", "the study data");
				check(!/好的，以下是筆記/.test(ai.md), "the chat's preamble is dropped");
				let note = await findNote(ctx.noteDir, item.key);
				check(note && /AI 文獻筆記（E2E 網頁版/.test(note.text), "the Obsidian note has the pasted AI note");
				check(/^sample_size: 64$/m.test(frontmatter(note.text)), "the frontmatter has the study data");
			}
			finally {
				delete MA.runtime.copy;
				delete MA.runtime.open;
				if (win && !win.closed) win.close();
			}
		},
	},
	{
		name: "整理 vault: the flat vault the tests above wrote moves to 10 文獻/<collection>, 00 首頁 and 90 系統 in the real profile; the user's links follow; the next sync writes in place (ZB.vaultLayout)",
		needs: ["sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)"],
		async fn(d) {
			let VL = zb().vaultLayout;
			let root = PathUtils.join(ctx.vault, "Zotero");
			let enName = PathUtils.filename(ctx.notes.english.path).replace(/\.md$/, "");
			// A note of the user's linking to the English note and its full text
			let mine = PathUtils.join(ctx.vault, "我的想法.md");
			await IOUtils.writeUTF8(mine, `[[Zotero/${enName}|Lee]] 和 [[Zotero/全文/${enName}|全文]]\n`);
			let asked = "";
			let result = await VL.run({ confirm: (t) => { asked = t; return true; } });
			d.asked = asked;
			check(result, "整理 vault did not run");
			d.result = { moved: result.moved, links: result.links, failed: result.failed.map(f => `${f.from.join("/")}: ${f.error}`) };
			check(!result.failed.length, `moves failed: ${d.result.failed.join("; ")}`);
			check(/會在「Zotero」裡搬動 \d+ 個檔案/.test(asked), `the plan text: ${asked}`);
			eq(Zotero.Prefs.get(ZB_PREF + "obsidian.structure", true), "organized", "obsidian.structure after 整理 vault");
			// Its folder: 10 文獻/<its deepest collection> (E2E Review, unless a test above left it in a sub-collection)
			let en = await findNoteDeep(PathUtils.join(root, "10 文獻"), ctx.english.key);
			check(en, "no English note under Zotero/10 文獻");
			let dir = PathUtils.parent(en.path);
			let rel = dir.slice(ctx.vault.length + 1).split(/[\\/]/).join("/");
			d.folder = rel;
			check(rel.startsWith("Zotero/10 文獻/E2E Review"), `the English note went to ${rel}`);
			check(await IOUtils.exists(PathUtils.join(dir, `${enName} · 全文.md`)), "the full text did not move next to its note");
			eq(await IOUtils.readUTF8(mine), `[[${rel}/${enName}|Lee]] 和 [[${rel}/${enName} · 全文|全文]]\n`, "the user's links");
			for (let f of ["Zotero 文獻庫.base", "references.json"]) check(await IOUtils.exists(PathUtils.join(root, "90 系統", f)), `no 90 系統/${f}`);
			let top = (await listFiles(root)).map(p => PathUtils.filename(p)).sort();
			d.top = top;
			check(!top.some(n => /\.md$/.test(n) && !/^0\d /.test(n)), `literature notes left in Zotero/: ${top.join(", ")}`);
			check(!top.includes("全文") && !top.includes("Reviews"), `old folders left: ${top.join(", ")}`);
			// The real sync afterwards: in place, the full-text link and the navigation bar in the organized layout
			await zb().main.run([ctx.english], { targets: ["obsidian"], ai: "none" });
			let again = await findNote(dir, ctx.english.key);
			eq(again && again.path, en.path, "the note after the next sync");
			check(again.text.includes(`fulltext: "[[${rel}/${enName} · 全文]]"`), "the note's full-text link after the sync");
			check(/^> \[!zm-nav\] /m.test(again.text), "no navigation bar after the sync");
			let logs = (await listFiles(PathUtils.join(root, "90 系統"))).map(p => PathUtils.filename(p)).filter(n => n.startsWith("整理紀錄"));
			eq(logs.length, 1, "整理紀錄 notes");
		},
	},
	{
		name: "the start window stays closed in a profile in use; from the menu it shows what is set up, another folder, and a note from another paper",
		needs: ["create items with PDF attachments in the real library"],
		timeout: 120000,
		async fn(d) {
			let ZBm = zb();
			let S = ZBm.setup;
			let C = ZBm.commands;
			let win = mainWindow();
			let before = { vaultPath: Zotero.Prefs.get(ZB_PREF + "obsidian.vaultPath", true), app: Zotero.Prefs.get(ZB_PREF + "notes.app", true), features: JSON.stringify(ZBm.features.snapshot()) };
			// test/e2e/run.sh: a profile of 1.4.0 with some AI usage and no setup.done. The window saw that by itself
			eq(Zotero.Prefs.get(ZB_PREF + "setup.done", true), true, "setup.done, set silently at the start");
			eq(Zotero.Prefs.get(ZB_PREF + "setup.firstNote", true), "", "setup.firstNote of a profile in use");
			eq(setupWindows().length, 0, "start windows that opened by themselves");
			let vault = PathUtils.join(workDir, "vault-setup");
			await IOUtils.makeDirectory(PathUtils.join(vault, ".obsidian"), { createAncestors: true, ignoreExisting: true });
			let pickFolder = ZBm.main.runtime.pickFolder;
			try {
				await win.ZoteroPane.selectItem(ctx.english.id);
				let menu = await openToolbarMenu(win.document.getElementById("zotero-bridge-tb-button"));
				eq(menu.entries.indexOf("setup-wizard"), menu.entries.length - 2, "place of 開始使用 ZotMax… in the toolbar menu: before 設定…");
				C.execute(C.get("setup-wizard"), C.fromWindow(win, "palette"));
				let w = await startWindow("ready");
				let $ = id => w.document.getElementById(`zb-su-${id}`);
				d.title = $("heading").textContent;
				d.rows = [$("place").textContent, $("ai").textContent];
				check($("place").textContent && !$("note"), `the screen of what is set up: ${JSON.stringify(d.rows)}`);
				eq(w.getComputedStyle(w.document.getElementById("zb-setup")).display, "flex", "display of #zb-setup (is setup.css loaded?)");
				// ZotMax's language, whatever Zotero's is
				eq(w.document.getElementById("zb-setup").getAttribute("lang"), "zh-TW", "the window's language");
				$("change-place").click();
				await startWindow("place");
				ZBm.main.runtime.pickFolder = async () => vault;
				$("folder").click();
				await waitFor(() => Zotero.Prefs.get(ZB_PREF + "obsidian.vaultPath", true) === vault && $("place") && $("place").textContent.includes("vault-setup"), "the new folder on screen D", 10000);
				eq(Zotero.Prefs.get(ZB_PREF + "notes.app", true), "obsidian", "notes.app for a folder with .obsidian");
				$("ok").click();
				await startWindow("ready");
				$("another").click();
				await startWindow("start");
				d.offered = $("paper").textContent;
				check(d.offered.includes("Exercise and falls"), `the window offers ${JSON.stringify(d.offered)}, not the selected item`);
				$("make").click();
				await startWindow("ready", 60000);
				await waitFor(() => $("note"), "the preview of the note", 10000);
				d.preview = $("note").textContent;
				check(d.preview.includes("Exercise and falls"), `preview: ${d.preview}`);
				check(await findNoteDeep(PathUtils.join(vault, "Zotero"), ctx.english.key), "no literature note in the new folder");
				$("done").click();
				await waitFor(() => w.closed && !S.isOpen, "the window to close after 完成", 10000);
				eq(JSON.stringify(ZBm.features.snapshot()), before.features, "the feature switches after using the window");
			}
			finally {
				ZBm.main.runtime.pickFolder = pickFolder;
				S.close();
				for (let [key, value] of [["obsidian.vaultPath", before.vaultPath], ["notes.app", before.app]]) setPref(key, value);
			}
		},
	},
	{
		name: "the start window makes the Notion database: a pasted token reads the pages, one press creates it and keeps the link (fetch stubbed to a fake Notion, no network)",
		needs: ["the start window stays closed in a profile in use; from the menu it shows what is set up, another folder, and a note from another paper"],
		timeout: 120000,
		async fn(d) {
			let ZBm = zb();
			let S = ZBm.setup;
			let N = ZBm.notion;
			let pluginGlobal = Components.utils.getGlobalForObject(ZBm.main.run);
			let realFetch = pluginGlobal.fetch;
			const TOKEN = "ntn_e2e_fake_token_0123456789";
			const PAGE = "aaaaaaaa-0000-4000-8000-000000000001";
			const DB = "fedcba98-7654-4321-8edc-ba9876543210";
			const DB_URL = "https://www.notion.so/ZotMax-fedcba98765443218edcba9876543210";
			let before = {
				database: Zotero.Prefs.get(ZB_PREF + "notion.database", true),
				token: await ZBm.secrets.get("notionToken"),
				// 測試連線 records the new columns' IDs (main.js propertyIdStore)
				propertyIds: Zotero.Prefs.get(ZB_PREF + "notion.propertyIds", true),
			};
			let calls = [];
			let created = null;
			let json = (status, body) => new pluginGlobal.Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
			let stub = async (url, init) => {
				url = String(url);
				if (!url.startsWith("https://api.notion.com/v1/")) throw new Error(`unexpected network call to ${url}`);
				let path = url.slice("https://api.notion.com/v1/".length);
				let body = init && init.body ? JSON.parse(init.body) : null;
				calls.push({ method: init.method, path, auth: init.headers.Authorization, version: init.headers["Notion-Version"], body });
				if (path === "search") {
					return json(200, { object: "list", has_more: false, next_cursor: null, results: [
						{ object: "page", id: PAGE, url: "https://www.notion.so/aaaaaaaa000040008000000000000001", parent: { type: "workspace", workspace: true },
							properties: { title: { type: "title", title: [{ plain_text: "E2E 碩論" }] } } },
						// A row of a database: never offered as a parent
						{ object: "page", id: "aaaaaaaa-0000-4000-8000-000000000002", url: "https://www.notion.so/row", parent: { type: "data_source_id", data_source_id: "ds-x" },
							properties: { Name: { type: "title", title: [{ plain_text: "E2E row" }] } } },
					] });
				}
				if (path === "databases" && init.method === "POST") {
					let i = 0;
					created = {};
					for (let [name, def] of Object.entries(body.initial_data_source.properties)) created[name] = { id: `e2e${i++}`, type: Object.keys(def)[0] };
					return json(200, { object: "database", id: DB, url: DB_URL, data_sources: [{ id: "ds-e2e" }] });
				}
				if (path === `databases/${DB}`) return json(200, { object: "database", id: DB, url: DB_URL, data_sources: [{ id: "ds-e2e" }] });
				if (path === "data_sources/ds-e2e" && init.method === "GET" && created) return json(200, { object: "data_source", properties: created });
				if (path === "data_sources/ds-e2e" && init.method === "PATCH") return json(200, {});
				return json(404, { object: "error", code: "object_not_found", message: `Could not find ${path}` });
			};
			try {
				await ZBm.secrets.clear("notionToken");
				Zotero.Prefs.clear(ZB_PREF + "notion.database", true);
				Object.defineProperty(pluginGlobal, "fetch", { value: stub, writable: true, configurable: true });
				check(pluginGlobal.fetch === stub, "could not replace fetch in the plugin scope");
				await S.open(mainWindow(), { screen: "place" });
				let w = await startWindow("place");
				let $ = id => w.document.getElementById(`zb-su-${id}`);
				$("notion-open").click();
				let token = await waitFor(() => $("notion-token"), "the box for the token", 10000);
				check($("notion-create").hidden, "the button that creates shows without a page");
				eq(calls.length, 0, "Notion requests before a token");
				token.value = TOKEN;
				token.dispatchEvent(new w.Event("input", { bubbles: true }));
				await waitFor(() => !$("notion-create").hidden, `the page list (${$("notion-status").textContent})`, 30000);
				d.pages = [...$("notion-pages").querySelectorAll("label")].map(l => l.textContent.trim());
				eq(JSON.stringify(d.pages), JSON.stringify(["E2E 碩論"]), "pages offered");
				check($("notion-pages").querySelector("input").checked, "the only page isn't picked already");
				eq(await ZBm.secrets.get("notionToken"), TOKEN, "token in the login manager");
				check(!Services.prefs.getBranch(ZB_PREF).getChildList("").some(k => String(Zotero.Prefs.get(ZB_PREF + k, true)).includes(TOKEN)), "the token is in a pref");
				eq(created, null, "a database created before the press");
				$("notion-create").click();
				d.result = await waitFor(() => $("place-status") && $("place-status").textContent, "the line after creating", 60000);
				check(/^✓ .*E2E 碩論/.test(d.result), `after creating: ${d.result}`);
				d.state = $("notion-state").textContent;
				eq(d.state, "已經接上", "the Notion row");
				let creates = calls.filter(c => c.method === "POST" && c.path === "databases");
				eq(creates.length, 1, "POST /v1/databases requests");
				let body = creates[0].body;
				d.request = { parent: body.parent, title: body.title.map(r => r.text.content).join(""), columns: Object.keys(body.initial_data_source.properties), version: creates[0].version };
				eq(JSON.stringify(body.parent), JSON.stringify({ type: "page_id", page_id: PAGE }), "parent of the new database");
				eq(d.request.title, "ZotMax 文獻", "database title");
				eq(creates[0].auth, `Bearer ${TOKEN}`, "Authorization");
				eq(creates[0].version, N.NOTION_VERSION, "Notion-Version");
				let expected = [N.TITLE_NAME_ZH, ...Object.keys(N.PROPERTY_SCHEMA).map(k => N.PROPERTY_NAMES_ZH[k])].sort();
				eq(JSON.stringify([...d.request.columns].sort()), JSON.stringify(expected), "columns of the new database");
				eq(JSON.stringify(body.initial_data_source.properties["閱讀狀態"]), JSON.stringify(N.PROPERTY_SCHEMA.Status), "the 閱讀狀態 definition");
				d.pref = Zotero.Prefs.get(ZB_PREF + "notion.database", true);
				eq(d.pref, DB_URL, "extensions.zotero-bridge.notion.database");
				d.requests = calls.map(c => `${c.method} ${c.path}`);
				check(!calls.some(c => c.method === "PATCH"), `the new database lacked columns: ${d.requests.join(", ")}`);
			}
			finally {
				Object.defineProperty(pluginGlobal, "fetch", { value: realFetch, writable: true, configurable: true });
				S.close();
				if (before.database) setPref("notion.database", before.database);
				else Zotero.Prefs.clear(ZB_PREF + "notion.database", true);
				if (before.token) await ZBm.secrets.set("notionToken", before.token);
				else await ZBm.secrets.clear("notionToken");
				if (before.propertyIds !== undefined) setPref("notion.propertyIds", before.propertyIds);
				else Zotero.Prefs.clear(ZB_PREF + "notion.propertyIds", true);
			}
		},
		// Without an OS key store, secrets.js logs the encryption failure before falling back (documented)
		get allow() {
			return ctx.keyStoreUsable ? null : /os-keystore|OSKeyStore|key store|鑰匙圈/i;
		},
	},
	{
		name: "回報問題 opens the bug form with the real profile's environment: versions in it, no profile or vault path (launchURL and the dialog stubbed)",
		needs: ["Zotero.ZoteroBridge is set and has every module"],
		async fn(d) {
			let ZBm = zb();
			let R = ZBm.report;
			check(R && typeof R.reportIssue === "function" && R.runtime, "ZB.report is missing");
			let cmd = ZBm.commands.get("report-issue");
			check(cmd && !cmd.features.length, "the catalog has no ungated report-issue command");
			let vault = PathUtils.join(workDir, "vault-report", "My Thesis Vault");
			let beforeVault = Zotero.Prefs.get(ZB_PREF + "obsidian.vaultPath", true);
			let launchURL = Zotero.launchURL;
			let confirm = R.runtime.confirm;
			let launched = [];
			let shown = [];
			let result = null;
			try {
				setPref("obsidian.vaultPath", vault);
				// A ZotMax error with the vault path in it, in the real error console
				Zotero.logError(new Error(`ZotMax e2e: could not write ${vault}/Zotero/Lin 2019.md`));
				await delay(200);
				R.runtime.confirm = (win, title, text) => {
					shown.push(String(text));
					return "open";
				};
				Zotero.launchURL = (url) => {
					launched.push(String(url));
				};
				result = await ZBm.commands.execute(cmd, ZBm.commands.fromWindow(mainWindow(), "palette"));
			}
			finally {
				Zotero.launchURL = launchURL;
				R.runtime.confirm = confirm;
				if (beforeVault) setPref("obsidian.vaultPath", beforeVault);
				else Zotero.Prefs.clear(ZB_PREF + "obsidian.vaultPath", true);
			}
			check(Zotero.launchURL === launchURL, "Zotero.launchURL was not restored");
			d.action = result ? String(result.action) : "none";
			eq(d.action, "open", "result of the command");
			eq(launched.length, 1, "URLs opened");
			let url = launched[0];
			d.urlLength = url.length;
			d.urlStart = url.slice(0, 80);
			check(url.startsWith("https://github.com/bobyu89/ZotMax/issues/new?template=bug.yml&env="), `URL ${d.urlStart}`);
			check(url.length <= 6000, `URL is ${url.length} characters`);
			let env = new URL(url).searchParams.get("env") || "";
			d.env = env;
			eq(env, String(result.env), "the env in the URL and the one the command returned");
			check(shown.length === 1 && shown[0].includes(env), "the dialog did not show the env text that went into the URL");
			check(env.split("\n").includes(`ZotMax：${ctx.expectedVersion}`), `no ZotMax version line in\n${env}`);
			check(env.split("\n").includes(`Zotero：${Zotero.version}`), `no Zotero version line in\n${env}`);
			check(/^系統：.+/m.test(env) && /^文獻數：(<100|100–1000|>1000)$/m.test(env), `OS or library bucket missing in\n${env}`);
			check(env.split("\n").includes("筆記：Obsidian 有設定，Notion 沒有"), `note targets in\n${env}`);
			// 1.1.0: the notes folder's sync line (auto-writer.js), no names or paths; the report's vault doesn't exist
			// (Git 有 only when the work folder sits inside a Git checkout, as in a local run)
			check(/^筆記資料夾同步：Git [有無]；自動更新：還沒指定$/m.test(env), `no 筆記資料夾同步 line (還沒指定) in\n${env}`);
			check(/ZotMax e2e: could not write /.test(env), `the e2e error is not listed in\n${env}`);
			let privateValues = [vault, "My Thesis Vault", "Lin 2019", workDir, PathUtils.profileDir, Zotero.DataDirectory.dir];
			try {
				if (PathUtils.homeDir && PathUtils.homeDir.length > 5) privateValues.push(PathUtils.homeDir);
			}
			catch (e) {}
			let leaked = privateValues.filter(v => v && (env.includes(v) || url.includes(encodeURIComponent(v)) || shown[0].includes(v)));
			d.leaked = leaked.map(String);
			check(!leaked.length, `private values in the report: ${leaked.join(", ")}`);
		},
		// The error the test logs itself, in case its path happens to look like the plugin's
		allow: /ZotMax e2e: could not write/,
	},
	{
		name: "control: Zotero's own preferences window opens and closes cleanly",
		timeout: 60000,
		async fn(d) {
			// Same steps as the next test, on a built-in pane: console errors seen here come from Zotero
			let from = messages.length;
			let win = Zotero.Utilities.Internal.openPreferences("zotero-prefpane-general");
			try {
				let pane = await waitFor(() => win.Zotero_Preferences && win.Zotero_Preferences.panes
					&& win.Zotero_Preferences.panes.get("zotero-prefpane-general"), "the general pane", 30000);
				await waitFor(() => pane.loaded, "the general pane to load", 30000);
				d.innerWindowID = win.windowGlobalChild && win.windowGlobalChild.innerWindowId;
			}
			finally {
				win.close();
			}
			await delay(1000);
			ctx.prefsControlErrors = messages.slice(from).filter(m => m.kind === "error").map(m => m.text);
			d.errors = ctx.prefsControlErrors;
		},
	},
	{
		name: "preferences pane opens and renders",
		needs: ["preferences pane is registered"],
		timeout: 90000,
		async fn(d) {
			let t0 = Date.now();
			let mark = (what) => {
				d.marks = d.marks || [];
				d.marks.push(`${what} +${Date.now() - t0} ms`);
			};
			await zb().secrets.set("notionToken", "ntn_e2e_prefs_pane");
			mark("secret set");
			let win = Zotero.Utilities.Internal.openPreferences(PANE_ID);
			mark("openPreferences returned");
			try {
				let pane = await waitFor(() => win.Zotero_Preferences && win.Zotero_Preferences.panes
					&& win.Zotero_Preferences.panes.get(PANE_ID), `the preferences window to know pane ${PANE_ID}`, 30000);
				mark("pane known");
				await waitFor(() => pane.loaded, `pane ${PANE_ID} to load (Zotero_Preferences._loadPane)`, 30000);
				mark("pane loaded");
				let c = pane.container;
				d.headings = [...c.querySelectorAll("h2")].map(h => h.textContent);
				let problems = [];
				for (let id of ["zb-anthropic-key", "zb-openai-key", "zb-notion-token", "zb-vault-path", "zb-rules", "zb-usage", "zb-provider"]) {
					if (!c.querySelector(`#${id}`)) problems.push(`#${id} missing`);
				}
				check(!problems.length, `pane markup: ${problems.join(", ")}`);
				// One h2 per section; the sections now sit in workflow tabs (all of them in the DOM)
				let sectionCount = Object.values(PANE_TABS).flat().length;
				eq(d.headings.length, sectionCount, "section headings rendered");
				check(win.ZoteroBridgePrefs && typeof win.ZoteroBridgePrefs.init === "function",
					"window.ZoteroBridgePrefs missing: content/preferences.js did not run in the pane scope");
				// onload="ZoteroBridgePrefs.init()" ran: rules list, usage text and the stored secret
				await waitFor(() => c.querySelector("#zb-rules").children.length > 0, "#zb-rules to be filled by ZoteroBridgePrefs.init()", 10000);
				await waitFor(() => c.querySelector("#zb-notion-token").value === "ntn_e2e_prefs_pane",
					"#zb-notion-token to show the stored secret (loadSecrets)", 10000);
				check(c.querySelector("#zb-usage").textContent.trim(), "#zb-usage is empty (renderUsage)");
				// preference="…" binding
				await waitFor(() => c.querySelector("#zb-vault-path").value === ctx.vault, "#zb-vault-path to show the vault pref", 10000);
				let untranslated = [...c.querySelectorAll("[data-l10n-id]")].filter(e => !e.textContent.trim() && !e.getAttribute("label"));
				d.untranslated = untranslated.map(e => e.dataset.l10nId);
				check(!untranslated.length, `untranslated l10n elements: ${d.untranslated.join(", ")}`);
				// 劃線顏色與意義: one row per Zotero colour (ZoteroBridgePrefs.init); 全文筆記 shows in 研究生引導
				await waitFor(() => c.querySelectorAll("#zb-colors > li").length === 8, "#zb-colors to list Zotero's 8 highlight colours", 10000);
				d.colorRows = [...c.querySelectorAll("#zb-colors > li input")].map(i => i.value);
				eq(d.colorRows[0], "重要發現", "first colour meaning (yellow)");
				let fullTextBox = c.querySelector('groupbox[data-zb-feature="fullTextMarkdown"]');
				check(fullTextBox && !fullTextBox.hasAttribute("hidden"), "全文筆記 is on in 研究生引導: its settings section should show");
				let anthropicBox = c.querySelector("#zb-anthropic-box");
				check(anthropicBox && !anthropicBox.hidden, "provider anthropic: #zb-anthropic-box should be visible");
				// 功能: one switch per feature, the identity of this fresh profile, and progressive disclosure
				let F = zb().features;
				let switches = c.querySelectorAll("#zb-features input[type=checkbox]");
				eq(switches.length, F.FEATURES.length, "feature switches in #zb-features");
				// Standard settings: nothing to go back to, nobody's earlier choice to mention
				let standard = c.querySelector("#zb-features .zb-standard-apply");
				check(standard && standard.hidden, "「回到標準設定…」 should be hidden on the standard settings");
				check(c.querySelector("#zb-features .zb-standard-kept").hidden, "a line about an earlier choice on the standard settings");
				check(!c.querySelector("#zb-features [type=radio]"), "the identity cards are back");
				// 自動分類 is off (選用): its section is hidden until its switch turns on
				let classifyBox = c.querySelector('groupbox[data-zb-feature="autoClassify"]');
				check(classifyBox && classifyBox.hasAttribute("hidden"), "自動分類 is off: its settings section should be hidden");
				let classifySwitch = c.querySelector("#zb-feature-autoClassify");
				check(classifySwitch, "no switch #zb-feature-autoClassify");
				classifySwitch.click();
				await waitFor(() => F.rawValue("autoClassify") === true && !classifyBox.hasAttribute("hidden"),
					"turning 自動分類 on in the pane to show its section", 5000);
				await waitFor(() => !standard.hidden, "「回到標準設定…」 to show after a change", 5000);
				classifySwitch.click();
				await waitFor(() => F.rawValue("autoClassify") === false && classifyBox.hasAttribute("hidden"),
					"turning 自動分類 off again to hide its section", 5000);
				d.featureHeading = (c.querySelector("[data-l10n-id=zotero-bridge-features-heading]") || {}).textContent;

				// Workflow tabs: the tablist renders, every section is in exactly one tab, and only the selected panel shows
				let root = c.querySelector("#zotero-bridge-prefs");
				let api = win.ZoteroBridgePrefs;
				let display = node => win.getComputedStyle(node).display;
				let shown = node => !!node && node.getBoundingClientRect().height > 0;
				let selectedTab = () => (c.querySelector("[role=tablist] [role=tab][aria-selected=true]") || { getAttribute: () => null }).getAttribute("data-zb-tab");
				let tabs = [...c.querySelectorAll("[role=tablist] [role=tab]")];
				d.tabs = tabs.map(t => t.textContent);
				eq(JSON.stringify(tabs.map(t => t.getAttribute("data-zb-tab"))), JSON.stringify(Object.keys(PANE_TABS)), "tabs in the tablist");
				check(tabs.every(t => t.textContent.trim()), `a tab without a label: ${JSON.stringify(d.tabs)}`);
				check(shown(c.querySelector("[role=tablist]")), "the tablist is not rendered");
				let tabProblems = [];
				for (let [tab, ids] of Object.entries(PANE_TABS)) {
					let panel = c.querySelector(`#zb-panel-${tab}`);
					if (!panel || panel.getAttribute("role") !== "tabpanel") {
						tabProblems.push(`#zb-panel-${tab} missing`);
						continue;
					}
					let got = [...panel.querySelectorAll("[data-zb-section]")].map(n => n.getAttribute("data-zb-section"));
					if (JSON.stringify(got) !== JSON.stringify(ids)) tabProblems.push(`${tab} holds ${JSON.stringify(got)}`);
				}
				for (let g of c.querySelectorAll("groupbox")) {
					if (!g.closest("[role=tabpanel]") || !g.getAttribute("data-zb-section")) tabProblems.push(`a groupbox outside the tabs: ${g.textContent.trim().slice(0, 30)}`);
				}
				check(!tabProblems.length, `tabs: ${tabProblems.join("; ")}`);
				eq(selectedTab(), "features", "tab selected in a fresh profile");
				check(display(c.querySelector("#zb-panel-features")) !== "none", "the 功能 panel should show");
				// Zotero 11 (Firefox 153) applies the pane's stylesheet a moment after the pane is in the window
				let cssWait = Date.now();
				await waitFor(() => display(c.querySelector("#zb-panel-sync")) === "none", "a panel that isn't selected to be hidden (is preferences.css loaded?)", 3000);
				d.cssWaitMs = Date.now() - cssWait;
				check(typeof api.showSection === "function", "ZoteroBridgePrefs.showSection missing");

				// showSection: every section that is on can be reached, in its tab, on screen
				check(api.showSection("notion"), "showSection(\"notion\") returned false");
				eq(selectedTab(), "sync", "tab after showSection(\"notion\")");
				let notionBox = c.querySelector('[data-zb-section="notion"]');
				check(shown(notionBox), "the Notion section should be rendered after showSection");
				check(notionBox.classList.contains("zb-flash"), "the Notion section should be highlighted after showSection");
				eq(display(c.querySelector("#zb-panel-features")), "none", "display of the 功能 panel after showSection(\"notion\")");
				let unreachable = [];
				d.reachable = [];
				for (let s of api.sections()) {
					if (!s.visible) continue;
					api.showSection(s.id);
					let node = c.querySelector(`[data-zb-section="${s.id}"]`);
					if (selectedTab() !== s.tab || !shown(node)) unreachable.push(`${s.id} (tab ${selectedTab()})`);
					else d.reachable.push(s.id);
				}
				check(!unreachable.length, `sections showSection() did not bring on screen: ${unreachable.join(", ")}`);
				check(d.reachable.length >= 12, `only ${d.reachable.length} sections are on in 研究生引導`);
				// A section of a switched-off feature (自動分類, off in 🎓) leads to its switch in 功能
				check(api.showSection("classify"), "showSection(\"classify\") returned false");
				eq(selectedTab(), "features", "tab after showSection on a switched-off section");
				let notice = c.querySelector("#zb-section-notice");
				check(notice && c.querySelector('.zb-feature[data-feature="autoClassify"]').contains(notice), "no note under the 自動分類 switch");
				d.notice = notice.textContent;
				d.focusAfterOff = win.document.activeElement && win.document.activeElement.id;
				// prefs.pendingSection, set while the pane is open
				setPref("prefs.pendingSection", "screening");
				await waitFor(() => selectedTab() === "appraise", "prefs.pendingSection \"screening\" to open the 篩選與評讀 tab", 5000);
				eq(Zotero.Prefs.get(ZB_PREF + "prefs.pendingSection", true), "", "prefs.pendingSection after the pane opened it");

				// Search: matches from every tab, highlighted; Esc brings the tabs back
				api.selectTab("features");
				let box = c.querySelector("#zb-search");
				let found = () => Array.from(api.sections()).filter(s => s.visible
					&& !c.querySelector(`[data-zb-section="${s.id}"]`).classList.contains("zb-search-miss")).map(s => s.id);
				box.focus();
				box.value = "Notion";
				box.dispatchEvent(new win.Event("input"));
				check(root.classList.contains("zb-searching"), "typing in the search box should start a search");
				d.searchNotion = found();
				check(d.searchNotion.includes("notion"), `search 「Notion」 found ${JSON.stringify(d.searchNotion)}`);
				check(shown(notionBox), "the Notion section (another tab) should be rendered while searching");
				check(!shown(c.querySelector("[role=tablist]")), "the tabs step aside while searching");
				d.searchStatus = c.querySelector("#zb-search-status").textContent;
				check(d.searchStatus.trim(), "#zb-search-status is empty during a search");
				let registry = win.CSS && win.CSS.highlights;
				d.cssHighlights = !!registry;
				d.highlightRanges = registry && registry.get("zb-search") ? registry.get("zb-search").size : c.querySelectorAll(".zb-hit").length;
				check(d.highlightRanges > 0, "no highlighted matches for 「Notion」");
				box.value = "分類";
				box.dispatchEvent(new win.Event("input"));
				d.searchClassify = found();
				check(d.searchClassify.includes("screening"), `search 「分類」 found ${JSON.stringify(d.searchClassify)}`);
				// 文獻自動分類 is off in 🎓: not shown, but offered under 「關著的功能裡也有」 as a button to its switch
				check(!d.searchClassify.includes("classify"), "the switched-off 文獻自動分類 section should not be a search match");
				let offNote = c.querySelector("#zb-search-off");
				check(offNote && !offNote.hidden && offNote.querySelector("button"), "search 「分類」 should offer the switched-off 文獻自動分類 under 「關著的功能裡也有」");
				check(!shown(c.querySelector('[data-zb-section="autosync"]')), "自動同步 doesn't match 「分類」 and should be hidden");
				box.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
				eq(box.value, "", "search box after Esc");
				check(!root.classList.contains("zb-searching"), "Esc should end the search");
				eq(selectedTab(), "features", "tab after Esc");
				eq(display(c.querySelector("#zb-panel-sync")), "none", "display of the 同步 panel after Esc");
				// A key typed just before closing (the pane saves 600 ms after the last keystroke)
				let key = c.querySelector("#zb-openai-key");
				key.value = "sk-e2e-typed-then-closed";
				key.dispatchEvent(new win.Event("input"));
			}
			finally {
				d.innerWindowID = win.windowGlobalChild && win.windowGlobalChild.innerWindowId;
				mark("closing");
				win.close();
				mark("closed");
				await zb().secrets.clear("notionToken");
				mark("secret cleared");
			}
			await delay(1000);
			eq(await zb().secrets.get("openaiKey"), "sk-e2e-typed-then-closed",
				"openaiKey typed just before the window closed (the pane's unload handler should save it)");
			await zb().secrets.clear("openaiKey");
			// The pane's pref observers must be gone with the window
			let from = messages.length;
			setPref("llm.provider", "openai");
			setPref("llm.provider", "anthropic");
			setPref("usage.prices", "{}");
			Zotero.Prefs.clear(ZB_PREF + "usage.prices", true);
			// …and the observers on the feature switches and the pending section
			setPref("feature.synthesis", true);
			Zotero.Prefs.clear(ZB_PREF + "feature.synthesis", true);
			setPref("prefs.pendingSection", "notion");
			Zotero.Prefs.clear(ZB_PREF + "prefs.pendingSection", true);
			Zotero.Prefs.clear(ZB_PREF + "prefs.lastTab", true);
			await delay(500);
			let dead = messages.slice(from).filter(m => m.kind === "error");
			check(!dead.length, `changing prefs after the settings window closed logged: ${dead.map(m => m.text).join(" | ")} (pref observers of the closed pane are still registered)`);
		},
		get allow() {
			return ctx.keyStoreUsable ? null : /os-keystore|OSKeyStore|key store|鑰匙圈/i;
		},
		// Errors Zotero's own preferences window logs as well (control test above)
		get allowUnattributed() {
			return ctx.prefsControlErrors || [];
		},
	},
	{
		name: "Zotero's own settings search finds sections in every tab of the pane",
		needs: ["preferences pane opens and renders"],
		timeout: 90000,
		async fn(d) {
			let win = Zotero.Utilities.Internal.openPreferences(PANE_ID);
			try {
				let pane = await waitFor(() => win.Zotero_Preferences && win.Zotero_Preferences.panes
					&& win.Zotero_Preferences.panes.get(PANE_ID), `the preferences window to know pane ${PANE_ID}`, 30000);
				await waitFor(() => pane.loaded && win.ZoteroBridgePrefs, `pane ${PANE_ID} to load`, 30000);
				let c = pane.container;
				let root = c.querySelector("#zotero-bridge-prefs");
				let field = win.document.getElementById("prefs-search");
				check(field, "Zotero's settings search field #prefs-search not found");
				let shown = node => !!node && node.getBoundingClientRect().height > 0;
				let search = (text) => {
					field.value = text;
					field.dispatchEvent(new win.Event("command"));
				};
				// Control: a term no pane has. Zotero loads every pane for it; what that logs is Zotero's
				let from = messages.length;
				search("zqzqxx");
				await waitFor(() => c.classList.contains("hidden-by-search"), "Zotero's search to hide our pane for a term it lacks", 30000);
				check(root.classList.contains("zb-global-search"), "the pane should know Zotero's search is active");
				await delay(500);
				ctx.globalSearchControlErrors = messages.slice(from).filter(m => m.kind === "error" && !m.source && !m.stack).map(m => m.text);
				// 「Notion」: our pane shows, with the 同步 tab's Notion section on screen although 功能 is the selected tab
				win.ZoteroBridgePrefs.selectTab("features");
				search("Notion");
				await waitFor(() => !c.classList.contains("hidden-by-search") && !c.hidden, "Zotero's search to show our pane for 「Notion」", 30000);
				check(root.classList.contains("zb-global-search"), "zb-global-search missing while Zotero's search has text");
				let notion = c.querySelector('[data-zb-section="notion"]');
				d.notionShown = shown(notion);
				check(d.notionShown, "the Notion section (同步 tab) is not on screen during Zotero's search");
				check(!shown(c.querySelector(".zb-nav")), "our search box and tabs should step aside during Zotero's search");
				eq(win.getComputedStyle(c.querySelector("#zb-panel-ai")).display !== "none", true, "an unselected panel's display during Zotero's search");
				// Clearing Zotero's search brings our tabs back
				search("");
				await waitFor(() => !root.classList.contains("zb-global-search"), "the tabs to come back after Zotero's search is cleared", 10000);
				eq(win.getComputedStyle(c.querySelector("#zb-panel-ai")).display, "none", "an unselected panel's display after Zotero's search");
			}
			finally {
				d.innerWindowID = win.windowGlobalChild && win.windowGlobalChild.innerWindowId;
				win.close();
			}
			await delay(500);
		},
		// Errors Zotero's own panes log when its search loads them all (the control step above), and Zotero's own window
		get allowUnattributed() {
			return [...(ctx.globalSearchControlErrors || []), ...(ctx.prefsControlErrors || [])];
		},
	},
	{
		name: "settings: a Git folder names the computer that does the automatic updates; 建立 .gitignore writes the block; 改由這台電腦負責 takes over",
		needs: ["preferences pane opens and renders", "sync to Obsidian writes notes, frontmatter, .base and Chinese APA (ZB.main.run, ai: none)"],
		timeout: 90000,
		async fn(d) {
			let A = zb().autoWriter;
			let vault = ctx.vault;
			let myId = A.deviceId();
			eq(Zotero.Prefs.get(ZB_PREF + "obsidian.vaultPath", true), vault, "obsidian.vaultPath (the tests above restore it)");
			let git = PathUtils.join(vault, ".git");
			let gitignore = PathUtils.join(vault, ".gitignore");
			check(!(await IOUtils.exists(git)), `the e2e vault already has ${git}`);
			let hadGitignore = (await IOUtils.exists(gitignore)) ? await IOUtils.readUTF8(gitignore) : null;
			// Computer 2 after cloning: a Git folder, computer 1's marker, no .gitignore yet (to see 建立 .gitignore)
			await IOUtils.makeDirectory(git, { ignoreExisting: true });
			if (hadGitignore !== null) await IOUtils.remove(gitignore);
			await IOUtils.makeDirectory(PathUtils.join(vault, ".zotmax"), { ignoreExisting: true });
			await IOUtils.writeUTF8(PathUtils.join(vault, ...AUTO_WRITER_MARKER.split("/")), A.buildMarker(FOREIGN_WRITER));
			let win = Zotero.Utilities.Internal.openPreferences(PANE_ID);
			try {
				let pane = await waitFor(() => win.Zotero_Preferences && win.Zotero_Preferences.panes
					&& win.Zotero_Preferences.panes.get(PANE_ID), `the preferences window to know pane ${PANE_ID}`, 30000);
				await waitFor(() => pane.loaded && win.ZoteroBridgePrefs, `pane ${PANE_ID} to load`, 30000);
				let c = pane.container;
				let $ = sel => c.querySelector(sel);
				let hidden = sel => !$(sel) || $(sel).hasAttribute("hidden");
				let press = (node) => {
					if (typeof node.doCommand === "function") node.doCommand();
					else node.click();
				};
				let statusIDs = () => [...$("#zb-git-status").children].map(n => String(n.getAttribute("data-l10n-id")));
				let line = $("#zb-auto-writer");
				check(line, "no #zb-auto-writer in the pane");
				// The pane reads the folder when it loads (refreshMultiComputer)
				await waitFor(() => line.getAttribute("data-l10n-id") === "zotero-bridge-prefs-auto-writer-other",
					"#zb-auto-writer to name the other computer", 15000);
				let problems = [];
				if (hidden("#zb-multi")) problems.push("#zb-multi hidden with a notes folder");
				if (hidden("#zb-sync-box")) problems.push("#zb-sync-box hidden for a Git folder");
				if (hidden("#zb-git-hint")) problems.push("#zb-git-hint hidden for a Git folder");
				eq(line.getAttribute("role"), "status", "#zb-auto-writer role");
				d.args = JSON.parse(line.getAttribute("data-l10n-args") || "{}");
				if (d.args.name !== FOREIGN_WRITER.name || d.args.date !== "2026-09-01") problems.push(`#zb-auto-writer args ${JSON.stringify(d.args)}`);
				// Fluent's text in the UI language keeps the name
				await waitFor(() => line.textContent.includes(FOREIGN_WRITER.name), `#zb-auto-writer's text to name 「${FOREIGN_WRITER.name}」`, 10000);
				d.line = line.textContent;
				if (hidden("#zb-autosync-writer")) problems.push("#zb-autosync-writer hidden while another computer does the automatic updates");
				let claim = $("#zb-auto-writer-claim");
				if (hidden("#zb-auto-writer-claim")) problems.push("#zb-auto-writer-claim hidden");
				eq(claim.getAttribute("data-l10n-id"), "zotero-bridge-prefs-auto-writer-claim", "the claim button's message");
				let button = $("#zb-gitignore");
				if (hidden("#zb-gitignore")) problems.push("#zb-gitignore hidden without a .gitignore");
				eq(button.getAttribute("data-l10n-id"), "zotero-bridge-prefs-gitignore-create", "the .gitignore button's message");
				check(!problems.length, problems.join("; "));

				// 建立 .gitignore: the block of auto-writer.js, exactly; another computer's marker stays
				press(button);
				await waitFor(() => button.hasAttribute("hidden") && statusIDs().length, "建立 .gitignore to write the file and hide its button", 15000);
				eq(await IOUtils.readUTF8(gitignore), A.GITIGNORE_LINES.join("\n") + "\n", "the .gitignore 建立 .gitignore wrote");
				eq(JSON.stringify(statusIDs()), JSON.stringify(["zotero-bridge-prefs-gitignore-created"]), "#zb-git-status after 建立 .gitignore");
				eq((await readAutoWriterMarker(vault)).deviceId, FOREIGN_WRITER.deviceId, "建立 .gitignore must leave another computer's marker alone");

				// 改由這台電腦負責
				press(claim);
				await waitFor(() => line.getAttribute("data-l10n-id") === "zotero-bridge-prefs-auto-writer-mine", "#zb-auto-writer to say this computer", 15000);
				eq((await readAutoWriterMarker(vault)).deviceId, myId, "the marker after 改由這台電腦負責");
				eq(JSON.stringify(statusIDs()), JSON.stringify(["zotero-bridge-prefs-auto-writer-claimed"]), "#zb-git-status after 改由這台電腦負責");
				check(claim.hasAttribute("hidden"), "#zb-auto-writer-claim should hide once this computer is the one");
				check(hidden("#zb-autosync-writer"), "#zb-autosync-writer should hide once this computer is the one");
				check(claim.getAttribute("disabled") !== "true", "the claim button stayed disabled");
				// Every message shown in the sub-area has text (Fluent or the fallback)
				let empty = [...$("#zb-multi").querySelectorAll("[data-l10n-id]")]
					.filter(e => !e.closest("[hidden]") && !e.textContent.trim() && !e.getAttribute("label"));
				d.empty = empty.map(e => String(e.getAttribute("data-l10n-id")));
				check(!empty.length, `untranslated in #zb-multi: ${d.empty.join(", ")}`);
			}
			finally {
				d.innerWindowID = win.windowGlobalChild && win.windowGlobalChild.innerWindowId;
				win.close();
				// Back to a plain vault (the marker stays, this computer's)
				await IOUtils.remove(git, { recursive: true, ignoreAbsent: true });
				await IOUtils.remove(gitignore, { ignoreAbsent: true });
				if (hadGitignore !== null) await IOUtils.writeUTF8(gitignore, hadGitignore);
				await A.claim(vault, { force: true }).catch(e => log(`claim in cleanup: ${e}`));
			}
			await delay(500);
		},
		get allow() {
			return ctx.keyStoreUsable ? null : /os-keystore|OSKeyStore|key store|鑰匙圈/i;
		},
		// Errors Zotero's own preferences window logs as well (control test above)
		get allowUnattributed() {
			return ctx.prefsControlErrors || [];
		},
	},
	{
		name: "identities gate menus and the item pane live (🎓 研究生論文 hides the optional ones, ⚙️ 完整 shows them)",
		needs: ["menus are registered with Zotero.MenuManager"],
		async fn(d) {
			let ZB = zb();
			let F = ZB.features;
			// The one-time migration ran at startup; this profile had no earlier use, so 🎓 研究生論文
			d.migration = Zotero.Prefs.get(ZB_PREF + "features.version", true);
			eq(d.migration, F.MIGRATION_VERSION, "features.version after startup (ZB.features.migrate())");
			d.startMatches = F.matchesIdentity("graduate");
			eq(d.startMatches, true, "a fresh profile's switches are 🎓's");
			d.identity = F.identity();
			eq(d.identity, "graduate", "identity of a fresh profile");
			let mine = Zotero.MenuManager._menuManager.options.filter(o => o.pluginID === PLUGIN_ID);
			let find = (l10nID) => {
				let found = null;
				let walk = (menus) => {
					for (let m of menus || []) {
						if (found) return;
						if (m.l10nID === l10nID) found = m;
						else walk(m.menus);
					}
				};
				for (let o of mine) walk(o.menus);
				return found;
			};
			// Off in 🎓 (選用), on in ⚙️ (features.js); none of these has its own onShowing condition
			// (entries of the item and collection menus' 「ZotMax ▸」 submenus, from content/commands.js)
			const GATED = ["zotero-bridge-menu-review-draft", "zotero-bridge-classify-tools", "zotero-bridge-cmd-planet-map"];
			// On in both (0.44.0: 文獻比較表, 引文追蹤, 主題搜尋機器人 and 評讀陪練 are on in 🎓 too)
			const ALWAYS = ["zotero-bridge-menu-sync", "zotero-bridge-menu-regenerate", "zotero-bridge-toolbar-screen",
				"zotero-bridge-screen-tools-dedup", "zotero-bridge-screen-tools-prisma", "zotero-bridge-appraisal-tools-summary", "zotero-bridge-cmd-export-collection",
				"zotero-bridge-menu-synthesis", "zotero-bridge-toolbar-chase-items", "zotero-bridge-chase-tools-included", "zotero-bridge-chase-tools-import",
				"zotero-bridge-cmd-topic-bot-setup", "zotero-bridge-cmd-topic-bot-run", "zotero-bridge-cmd-topic-bot-import", "zotero-bridge-cmd-appraisal-coach"];
			// What a menu's onShowing decides, with the context MenuManager would pass
			let visibility = (menu) => {
				let visible = null;
				menu.onShowing({}, {
					items: [], collectionTreeRows: [], menuElem: null,
					setVisible: (v) => {
						visible = !!v;
					},
					setEnabled() {}, setL10nArgs() {}, setIcon() {},
				});
				return visible;
			};
			// The toolbar menu's entries (content/toolbar.js), off in 🎓 / on in both. 快速搜尋（所選文獻）
			// is a variant submenu the 🎓 layout leaves out (palette and right-click keep it), so it counts as gated;
			// 更新研究儀表板 is on in 🎓 but a button of the 研究專案頁 window there (stages.js VIA_PROJECT), so only ⚙️ lists it
			const TOOLBAR_GATED = ["pubmed-watch", "classify", "review-draft", "explain-stats", "planet-map", "search-item", "dashboard"];
			const TOOLBAR_ALWAYS = ["palette", "project", "sync", "sync-no-ai", "sync-obsidian", "sync-notion", "status", "concepts",
				"bibliography", "export-collection", "quick-search", "screen", "dedup", "prisma", "appraisal-summary", "regenerate", "settings",
				"chase-items", "chase-included", "chase-import", "topic-bot-setup", "topic-bot-run", "topic-bot-import", "synthesis", "progress-report", "appraisal-coach"];
			let button = mainWindow().document.getElementById(ZB.toolbar.BUTTON_ID);
			let before = F.snapshot();
			let problems = [];
			if (!button) problems.push("no ZotMax toolbar button in the main window");
			d.visible = {};
			d.toolbar = {};
			try {
				for (let [preset, gatedVisible] of [["graduate", false], ["complete", true], ["graduate", false]]) {
					F.applyIdentity(preset);
					eq(F.identity(), preset, `identity() after applyIdentity("${preset}")`);
					eq(F.matchesIdentity(preset), true, `matchesIdentity("${preset}") after applyIdentity("${preset}")`);
					let seen = {};
					for (let id of [...GATED, ...ALWAYS]) {
						let m = find(id);
						if (!m) {
							problems.push(`${id}: not registered`);
							continue;
						}
						if (typeof m.onShowing !== "function") {
							problems.push(`${id}: no onShowing hook (features.gateMenus)`);
							continue;
						}
						let want = GATED.includes(id) ? gatedVisible : true;
						let got = visibility(m);
						seen[id] = got;
						if (got !== want) problems.push(`${preset}: ${id} setVisible(${got}), expected ${want}`);
					}
					d.visible[preset] = seen;
					// The toolbar menu follows the same switches, opened as a click opens it
					if (button) {
						let menu = await openToolbarMenu(button);
						d.toolbar[preset] = menu.entries;
						let groupsWant = ["question", "search", "inbox", "screen", "read", "write"];
						if (JSON.stringify(menu.groups) !== JSON.stringify(groupsWant)) {
							problems.push(`${preset}: toolbar menu groups ${JSON.stringify(menu.groups)}, expected ${JSON.stringify(groupsWant)}`);
						}
						for (let id of [...TOOLBAR_GATED, ...TOOLBAR_ALWAYS]) {
							let want = TOOLBAR_GATED.includes(id) ? gatedVisible : true;
							let got = menu.entries.includes(id);
							if (got !== want) problems.push(`${preset}: toolbar menu entry ${id} ${got ? "shown" : "hidden"}, expected ${want ? "shown" : "hidden"}`);
						}
					}
				}
				// One switch away from the identity: it no longer matches, the identity stays
				F.setEnabled("reviewDraft", true);
				eq(F.matchesIdentity("graduate"), false, "matchesIdentity() with one switch changed");
				eq(F.identity(), "graduate", "identity() with one switch changed");
				// The item pane drops the rows of features that are off, without a restart
				if (ctx.english) {
					let doc = mainWindow().document;
					let render = () => {
						let body = doc.createElement("div");
						ZB.main.renderPane({ doc, body, item: ctx.english, setSectionSummary: () => {} });
						return body;
					};
					check(render().querySelector("[data-zb-appraisal]"), "with 文獻評讀表 on, the item pane should show its row");
					F.setEnabled("appraisalForm", false);
					check(!render().querySelector("[data-zb-appraisal]"), "with 文獻評讀表 off, the item pane should not show its row");
				}
				// A toolbar stage whose features are all off hides with its caption
				if (button) {
					F.setEnabled("topicWizard", false);
					let menu = await openToolbarMenu(button);
					check(menu.groups.includes("question"), `toolbar menu keeps 1 研究問題 while the PICO card is on: ${JSON.stringify(menu.groups)}`);
					F.setEnabled("pico", false);
					F.setEnabled("screening", false);
					menu = await openToolbarMenu(button);
					d.toolbar.custom = menu.groups;
					check(!menu.groups.includes("question") && !menu.groups.includes("screen"),
						`toolbar menu stages with 研究主題精靈, PICO and 篩選 off: ${JSON.stringify(menu.groups)}`);
				}
				// The PubMed watch timer only runs while the feature is on (no watches are saved: nothing is fetched)
				setPref("pubmedWatch.autoCheck", true);
				F.applyIdentity("complete");
				await waitFor(() => ZB.pubmedWatch.timerActive, "the PubMed timer to start when the feature is turned on", 5000);
				F.applyIdentity("graduate");
				await waitFor(() => !ZB.pubmedWatch.timerActive, "the PubMed timer to stop when the feature is turned off", 5000);
			}
			finally {
				Zotero.Prefs.clear(ZB_PREF + "pubmedWatch.autoCheck", true);
				F.restore(before);
			}
			check(!problems.length, problems.join("; "));
		},
	},
	{
		name: "disable/enable cycle: shutdown() cleans up, startup() registers again",
		needs: ["menus are registered with Zotero.MenuManager"],
		timeout: 60000,
		async fn(d) {
			const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
			let addon = await AddonManager.getAddonByID(PLUGIN_ID);
			let before = zb();
			let count = () => Zotero.MenuManager._menuManager.options.filter(o => o.pluginID === PLUGIN_ID).length;
			let menus = count();
			eq(menus, 3, "menu registrations before the cycle (item, collection, Tools)");
			// An open 快速指令 window goes with the plugin, and so does an open start window
			let palette = await before.palette.open(mainWindow());
			check(palette, "the palette did not open before the cycle");
			let start = await before.setup.open(mainWindow());
			check(start, "the start window did not open before the cycle");
			// And an open 研究專案頁 window (no collection: the picker)
			let project = await before.project.open(null, mainWindow());
			check(project, "the 研究專案頁 window did not open before the cycle");
			await addon.disable();
			await waitFor(() => !Zotero.ZoteroBridge, "Zotero.ZoteroBridge to be deleted by shutdown()", 20000);
			await waitFor(() => count() === 0, "the plugin's menus to be unregistered", 10000);
			check(!(Zotero.ItemPaneManager.customSectionData.options || []).some(o => o.pluginID === PLUGIN_ID), "item pane section still registered after shutdown");
			check(!mainWindow().document.querySelector('link[href="zotero-bridge.ftl"]'), "FTL link still in the main window after shutdown (onMainWindowUnload)");
			check(!mainWindow().document.getElementById("zotero-bridge-tb-button"), "toolbar button still in the main window after shutdown");
			check(!mainWindow().document.getElementById("zotero-bridge-tb-popup"), "toolbar menu still in the main window after shutdown");
			check(!mainWindow().document.getElementById("zotero-bridge-toolbar-css"), "toolbar stylesheet still in the main window after shutdown");
			check(!mainWindow().document.getElementById("zotero-bridge-sidepanel-css"), "ZotMax panel stylesheet still in the main window after shutdown");
			await waitFor(() => palette.closed, "the 快速指令 window to close at shutdown", 10000);
			await waitFor(() => start.closed, "the start window to close at shutdown", 10000);
			await waitFor(() => project.closed, "the 研究專案頁 window to close at shutdown", 10000);
			eq(Zotero.Prefs.get(ZB_PREF + "setup.done", true), true, "setup.done after the cycle");
			// The shortcut went with it: Ctrl/Cmd+Shift+P opens nothing
			let win = mainWindow();
			win.document.documentElement.dispatchEvent(new win.KeyboardEvent("keydown", {
				key: "P", code: "KeyP", shiftKey: true, ctrlKey: !Zotero.isMac, metaKey: !!Zotero.isMac, bubbles: true, cancelable: true,
			}));
			await delay(1000);
			let paletteWindows = [];
			let all = Services.wm.getEnumerator(null);
			while (all.hasMoreElements()) {
				let w = all.getNext();
				try {
					if (w.document.documentURI === "chrome://zotero-bridge/content/palette.xhtml") paletteWindows.push(w);
				}
				catch (e) {}
			}
			eq(paletteWindows.length, 0, "palette windows after shutdown and the shortcut");
			await addon.enable();
			await waitFor(() => Zotero.ZoteroBridge && Zotero.ZoteroBridge !== before, "a new Zotero.ZoteroBridge after enable()", 20000);
			await waitFor(() => count() === menus, `${menus} menus registered again`, 10000);
			await waitFor(() => (Zotero.ItemPaneManager.customSectionData.options || []).some(o => o.pluginID === PLUGIN_ID),
				"item pane section registered again", 10000);
			await waitFor(() => mainWindow().document.querySelector('link[href="zotero-bridge.ftl"]'), "FTL link back in the main window", 10000);
			await waitFor(() => mainWindow().document.getElementById("zotero-bridge-tb-button"), "toolbar button back in the main window", 10000);
			eq(mainWindow().document.querySelectorAll("#zotero-bridge-tb-button").length, 1, "toolbar buttons after the cycle");
			eq(mainWindow().document.querySelectorAll("#zotero-bridge-toolbar-css").length, 1, "toolbar stylesheets after the cycle");
			eq(mainWindow().document.querySelectorAll("#zotero-bridge-sidepanel-css").length, 1, "ZotMax panel stylesheets after the cycle");
			d.menus = menus;
		},
		// disable() and enable() each rebuild Zotero's plugin l10n source (see the startup test)
		get allowUnattributed() {
			return [...ctx.l10nSourceErrors, ...ctx.l10nSourceErrors];
		},
	},
];

// ---------- the English edition (content/en/): mode "english", a new profile in an English Zotero ----------

const HAN_RE = /[\u3400-\u9fff]/;
// Chinese that stays in English texts: names of Taiwan's databases, examples of Chinese references, the language's own name
const HAN_ALLOWED = /華藝|臺灣博碩士論文|國圖|中文|陳|王小明|[Cc]hinese/;

/** The text nodes, labels and tooltips under root that hold Chinese they shouldn't. */
function chineseIn(root) {
	let out = new Set();
	let look = (text) => {
		if (HAN_RE.test(text || "") && !HAN_ALLOWED.test(text)) out.add(String(text).trim().slice(0, 160));
	};
	for (let el of [root, ...root.querySelectorAll("*")]) {
		if (["style", "script"].includes(el.localName)) continue;
		for (let n of el.childNodes) if (n.nodeType === 3) look(n.data);
		for (let a of ["label", "title", "tooltiptext", "placeholder", "aria-label"]) look(el.getAttribute && el.getAttribute(a));
	}
	return [...out];
}

async function filesUnder(dir) {
	let out = [];
	for (let path of await listFiles(dir)) {
		if ((await IOUtils.stat(path)).type === "directory") out.push(...await filesUnder(path));
		else out.push(path);
	}
	return out;
}

/** The names and lines in a notes folder that hold Chinese they shouldn't. */
async function chineseInFiles(dir) {
	let files = await filesUnder(dir);
	let problems = files.map(p => p.slice(dir.length + 1)).filter(f => HAN_RE.test(f));
	for (let path of files.filter(f => /\.(md|base|css|canvas)$/.test(f))) {
		let line = (await IOUtils.readUTF8(path)).split("\n").find(l => HAN_RE.test(l) && !HAN_ALLOWED.test(l));
		if (line) problems.push(`${PathUtils.filename(path)}: ${line.slice(0, 160)}`);
	}
	return problems;
}

function openWindows(test) {
	let out = [];
	let all = Services.wm.getEnumerator(null);
	while (all.hasMoreElements()) {
		let w = all.getNext();
		try {
			if (!w.closed && test(w.document.documentURI)) out.push(w);
		}
		catch (e) {}
	}
	return out;
}

const ENGLISH_TESTS = [
	{
		name: "a new profile in an English Zotero starts the English ZotMax, and the start window opens by itself; 中文 and back stay on the screen",
		timeout: 90000,
		async fn(d) {
			let ZB = await waitFor(() => zb(), "Zotero.ZoteroBridge", 60000);
			d.locale = Zotero.locale;
			eq(ZB.languages.language, "en-US", "ZotMax's language");
			eq(Zotero.Prefs.get(ZB_PREF + "features.version", true), ZB.features.MIGRATION_VERSION, "features.version after the first start");
			eq(Zotero.Prefs.get(ZB_PREF + "language", true), "en-US", "the language is written down at the first start");
			let win = await startWindow("start", 30000);
			check(/content\/en\/setup\.xhtml$/.test(win.document.documentURI), `the window is ${win.document.documentURI}`);
			d.text = win.document.documentElement.textContent.replace(/\s+/g, " ").trim().slice(0, 300);
			eq(chineseIn(win.document.documentElement).join(" | "), "", "Chinese in the window");
			// Opening it writes nothing but that the first note is still to come
			eq(Zotero.Prefs.get(ZB_PREF + "obsidian.vaultPath", true), "", "the notes place before the first note");
			check(!(await IOUtils.exists(ZB.main.defaultNotesFolder())), "a notes folder before the first note");
			let menu = await openToolbarMenu(mainWindow().document.getElementById("zotero-bridge-tb-button"));
			eq(menu.entries[0], "setup-wizard", "first entry of the toolbar menu while the first note is to come");
			d.buttons = [];
			for (let id of ["zh-TW", "en-US"]) {
				let before = zb();
				win.document.getElementById(`zb-su-language-${id}`).click();
				await waitFor(() => zb() && zb() !== before && zb().languages && zb().languages.language === id, `ZotMax to start in ${id}`, 30000);
				win = await startWindow("start", 30000);
				eq(win.document.getElementById("zb-setup").getAttribute("lang"), id, "the window's language");
				d.buttons.push(win.document.getElementById("zb-su-pick").textContent);
			}
			let errs = pluginErrors(startupMessages());
			check(!errs.length, errs.slice(0, 3).map(m => `${m.text} (${m.source})`).join(" | "));
		},
		// Each start registers the locale files, which logs these with any plugin (the baseline run)
		allowUnattributed: Array.from({ length: 12 }, () => "uncaught exception: undefined"),
	},
	{
		name: "the practice paper becomes the first note with one press; Open the PDF shows the ZotMax panel, and a highlight reaches the note with Sync",
		needs: ["a new profile in an English Zotero starts the English ZotMax, and the start window opens by itself; 中文 and back stay on the screen"],
		timeout: 90000,
		async fn(d) {
			let ZB = zb();
			let main = mainWindow();
			let win = await startWindow("start");
			let $ = id => win.document.getElementById(`zb-su-${id}`);
			$("practice").click();
			await startWindow("ready", 60000);
			await waitFor(() => $("note"), "the preview of the note", 10000);
			d.ready = win.document.getElementById("zb-setup").textContent.replace(/\s+/g, " ").trim();
			eq(chineseIn(win.document.documentElement).join(" | "), "", "Chinese in the window");
			let folder = Zotero.Prefs.get(ZB_PREF + "obsidian.vaultPath", true);
			d.folder = folder;
			eq(folder, ZB.main.defaultNotesFolder(), "the notes place after the first note");
			eq(PathUtils.filename(folder), "ZotMax notes", "the notes folder");
			eq(Zotero.Prefs.get(ZB_PREF + "notes.app", true), "folder", "notes.app");
			eq(Zotero.Prefs.get(ZB_PREF + "setup.firstNote", true), "5", "setup.firstNote after a note");
			let items = (await Zotero.Items.getAll(Zotero.Libraries.userLibraryID, true)).filter(i => i.isRegularItem() && !i.deleted);
			eq(items.length, 1, "papers in the library");
			let paper = items[0];
			let note = await findNoteDeep(folder, paper.key);
			check(note, "no literature note in the notes folder");
			eq((await chineseInFiles(folder)).join(" | "), "", "Chinese in the files ZotMax wrote");

			check(main.ZoteroContextPane.collapsed, "the reader's side pane is open in a new profile: nothing to test");
			$("open-pdf").click();
			await waitFor(() => win.closed, "the start window to make room for the PDF", 30000);
			eq(Zotero.Prefs.get(ZB_PREF + "setup.done", true), true, "setup.done after the window closed");
			let pdf = Zotero.Items.get(paper.getAttachments()[0]);
			let details = await waitFor(() => main.Zotero_Tabs.selectedType === "reader" && !main.ZoteroContextPane.collapsed
				&& main.document.getElementById(`${main.Zotero_Tabs.selectedID}-context`), "the PDF with its side pane open", 30000);
			let part = await waitFor(() => details.querySelector("[data-zb-sub=highlights]"), "the ZotMax panel", 20000);
			check(part.open, "我的劃線 is closed");
			eq(Zotero.Prefs.get(ZB_PREF + "setup.firstNote", true), "4", "setup.firstNote after the first of the readers that open with the panel in view");
			await waitFor(() => {
				let [box, view] = [part.getBoundingClientRect(), details.getBoundingClientRect()];
				return box.height > 0 && box.top < view.bottom && box.bottom > view.top;
			}, "the panel to be on screen", 10000);
			let highlight = new Zotero.Item("annotation");
			Object.assign(highlight, { libraryID: pdf.libraryID, parentID: pdf.id });
			highlight.annotationType = "highlight";
			highlight.annotationText = "Nobody dropped out of this e2e study.";
			highlight.annotationColor = "#ffd400";
			highlight.annotationPageLabel = "1";
			highlight.annotationSortIndex = "00000|000100|00100";
			highlight.annotationPosition = JSON.stringify({ pageIndex: 0, rects: [[72, 700, 200, 712]] });
			await highlight.saveTx();
			// Without AI there is one 「Sync」
			let buttons = () => [...details.querySelectorAll("[data-zb-command^=sync]")].filter(b => b.getClientRects().length);
			await waitFor(() => buttons().length, "Sync in the panel", 10000);
			d.buttons = buttons().map(b => b.textContent.trim());
			eq(JSON.stringify(d.buttons), JSON.stringify(["Sync"]), "sync buttons without AI");
			buttons()[0].click();
			let line = await waitFor(async () => (await IOUtils.readUTF8(note.path)).split("\n").find(l => l.includes("Nobody dropped out of this e2e study.")), "the highlight in the note", 30000);
			d.line = line;
			let text = await IOUtils.readUTF8(note.path);
			check(/page=1\b/.test(text), `no page with the highlight: ${line}`);
			main.Zotero_Tabs.close(main.Zotero_Tabs.selectedID);
			let menu = await openToolbarMenu(main.document.getElementById("zotero-bridge-tb-button"));
			eq(menu.entries.indexOf("setup-wizard"), menu.entries.length - 2, "place of Get started in the toolbar menu after the first note");
			await delay(1000);
			let errs = pluginErrors(messages);
			check(!errs.length, errs.slice(0, 3).map(m => `${m.text} (${m.source})`).join(" | "));
		},
	},
	{
		name: "a sync writes English notes into English folders",
		async fn(d) {
			let ZB = zb();
			ctx.vault = PathUtils.join(workDir, "vault-english");
			await IOUtils.makeDirectory(PathUtils.join(ctx.vault, ".obsidian"), { createAncestors: true, ignoreExisting: true });
			setPref("obsidian.vaultPath", ctx.vault);
			setPref("notes.app", "obsidian");
			let collection = new Zotero.Collection({ name: "Falls" });
			await collection.saveTx();
			ctx.english = await createItem("journalArticle", { title: "Exercise and falls in hospital", date: "2024", publicationTitle: "J Adv Nurs", DOI: "10.5555/e2e.en" },
				[{ firstName: "Mei", lastName: "Chen", creatorType: "author" }], ["RCT"], collection.id);
			await ZB.main.run([ctx.english], { targets: ["obsidian"], ai: "none" });
			let note = await findNoteDeep(ctx.vault, ctx.english.key);
			check(note, "no literature note");
			d.note = note.path.slice(ctx.vault.length);
			// The first sync comes soon after the start: it has to wait for Zotero's citation styles
			let apa = (await IOUtils.readUTF8(note.path)).split("\n").find(l => l.includes("**APA 7**"));
			d.apa = apa;
			check(apa && apa.includes("Chen, M. (2024)"), `APA reference in the note: ${apa}`);
			await ZB.dashboard.update(ZB.main.readSettings());
			d.files = (await filesUnder(ctx.vault)).map(p => p.slice(ctx.vault.length + 1));
			eq((await chineseInFiles(ctx.vault)).join(" | "), "", "Chinese in the files ZotMax wrote");
			ctx.note = note;
		},
	},
	{
		name: "settings, Quick Commands and the toolbar menu are English in every tab",
		async fn(d) {
			let left = [];
			let menu = await openToolbarMenu(mainWindow().document.getElementById("zotero-bridge-tb-button"));
			d.menu = menu.labels.slice(0, 5);
			left.push(...menu.labels.filter(l => HAN_RE.test(l)).map(t => `toolbar: ${t}`));
			let win = Zotero.Utilities.Internal.openPreferences(PANE_ID);
			try {
				let pane = await waitFor(() => win.Zotero_Preferences && win.Zotero_Preferences.panes && win.Zotero_Preferences.panes.get(PANE_ID), "the pane", 30000);
				await waitFor(() => pane.loaded, "the pane to load", 30000);
				let c = pane.container;
				await waitFor(() => c.querySelectorAll("#zb-features input[type=checkbox]").length, "the feature switches", 10000);
				await delay(1500);
				eq(c.querySelector("#zb-language").value, "en-US", "Language in Settings → Features");
				d.headings = [...c.querySelectorAll("h2")].map(h => h.textContent);
				left.push(...chineseIn(c).map(t => `settings: ${t}`));
			}
			finally {
				win.close();
			}
			let palette = await zb().palette.open(mainWindow());
			await delay(500);
			left.push(...chineseIn(palette.document.documentElement).map(t => `Quick Commands: ${t}`));
			palette.close();
			eq(left.join(" | "), "", "Chinese in the windows");
		},
	},
	{
		name: "changing the language restarts ZotMax in Chinese, the note follows at the next sync; and back to English",
		needs: ["a sync writes English notes into English folders"],
		timeout: 120000,
		async fn(d) {
			let to = async (id) => {
				let before = zb();
				// Not awaited: the call's own scope goes away with the reload
				before.languages.change(id);
				await waitFor(() => zb() && zb() !== before && zb().languages, `ZotMax to start again (${id})`, 30000);
				eq(zb().languages.language, id, "language after the reload");
				await delay(1500);
				await zb().main.run([ctx.english], { targets: ["obsidian"], ai: "none" });
				let same = [];
				for (let path of await filesUnder(ctx.vault)) {
					if (path.endsWith(".md") && (await IOUtils.readUTF8(path)).includes(`zotero_key: "library/${ctx.english.key}"`)) same.push(path);
				}
				eq(same.length, 1, `literature notes of the paper: ${same.join(", ")}`);
				return IOUtils.readUTF8(same[0]);
			};
			let zh = await to("zh-TW");
			check(zh.includes("[!abstract] 重點") || HAN_RE.test(zh), "the note did not turn Chinese");
			d.statusZh = fmValue(frontmatter(zh), "status");
			eq(d.statusZh, "待讀", "status in Chinese");
			let en = await to("en-US");
			d.statusEn = fmValue(frontmatter(en), "status");
			eq(d.statusEn, "To read", "status in English");
			let left = en.split("\n").filter(l => HAN_RE.test(l));
			d.left = left;
			let errs = pluginErrors(messages);
			check(!errs.length, errs.slice(0, 3).map(m => `${m.text} (${m.source})`).join(" | "));
		},
		allowUnattributed: Array.from({ length: 12 }, () => "uncaught exception: undefined"),
	},
];

// ---------- runner ----------

async function runTest(t, passed) {
	let rec = { name: t.name, ok: true, ms: 0, error: "", details: {}, startedAt: Date.now() };
	results.tests.push(rec);
	let missing = (t.needs || []).filter(n => !passed.has(n));
	if (missing.length) {
		rec.ok = false;
		rec.skipped = true;
		rec.error = `not run: needs ${missing.map(n => `"${n}"`).join(", ")}`;
		log(`SKIP ${t.name}`);
		return;
	}
	log(`RUN  ${t.name}`);
	let start = Date.now();
	let from = messages.length;
	let timer;
	try {
		await Promise.race([
			t.fn(rec.details),
			new Promise((resolve, reject) => {
				timer = setTimeout(() => reject(new Error(`test timed out after ${(t.timeout || TEST_TIMEOUT_MS) / 1000} s`)), t.timeout || TEST_TIMEOUT_MS);
			}),
		]);
	}
	catch (e) {
		rec.ok = false;
		rec.error = errText(e);
	}
	finally {
		clearTimeout(timer);
	}
	// Console messages arrive asynchronously
	await delay(200);
	let during = messages.slice(from);
	let errs = pluginErrors(during, t.allow);
	if (errs.length) {
		rec.pluginErrors = errs;
		if (rec.ok) {
			rec.ok = false;
			rec.error = `the plugin logged ${errs.length} error(s) during this test: `
				+ errs.slice(0, 3).map(m => `${m.text} (${m.source})`).join(" | ");
		}
	}
	let allowed = t.allow ? during.filter(m => m.kind === "error" && isPluginMessage(m) && t.allow.test(`${m.text}\n${m.source}`)) : [];
	if (allowed.length) rec.allowedErrors = allowed;
	let otherErrors = during.filter(m => m.kind === "error" && !isPluginMessage(m));
	if (otherErrors.length) rec.otherConsoleErrors = otherErrors.slice(0, 10);
	// An error without a source (a promise rejected with undefined, a failed Fluent translation) can't
	// be attributed; Zotero without the plugin logs none (baseline), so count it against the test
	// allowUnattributed lists texts (or patterns) that may occur, once per entry
	let allowance = (t.allowUnattributed || []).slice();
	let unattributed = otherErrors.filter((m) => {
		if (m.source || m.stack) return false;
		let i = allowance.findIndex(a => (a instanceof RegExp ? a.test(m.text) : a === m.text));
		if (i === -1) return true;
		allowance.splice(i, 1);
		return false;
	});
	if (unattributed.length && rec.ok) {
		rec.ok = false;
		rec.error = `console error(s) without a source during this test (e.g. a rejected promise or a failed Fluent translation): `
			+ unattributed.slice(0, 3).map(m => m.text).join(" | ");
	}
	rec.ms = Date.now() - start;
	// Copy the details while their windows are still open: a value from a window closed later would
	// make results.json unwritable ("can't access dead object")
	for (let k of ["details", "pluginErrors", "allowedErrors", "otherConsoleErrors"]) {
		if (rec[k] === undefined) continue;
		try {
			rec[k] = JSON.parse(JSON.stringify(rec[k]));
		}
		catch (e) {
			let copy = plain(rec[k]);
			rec[k] = copy && typeof copy === "object" ? copy : { unserializable: String(e) };
		}
	}
	if (rec.ok) passed.add(t.name);
	log(`${rec.ok ? "PASS" : "FAIL"} ${t.name} (${rec.ms} ms)${rec.ok ? "" : `\n       ${rec.error.split("\n")[0]}`}`);
}

async function finish(reason) {
	if (finished) return;
	finished = true;
	results.finishedAt = new Date().toISOString();
	results.reason = reason;
	results.ok = reason === "done" && results.tests.length > 0 && results.tests.every(t => t.ok);
	results.allPluginMessages = plain(messages.filter(isPluginMessage).slice(-100));
	try {
		await IOUtils.writeUTF8(PathUtils.join(workDir, resultsName), resultsJSON());
		log(`results written (${results.ok ? "all passed" : "FAILED"}: ${reason})`);
	}
	catch (e) {
		log(`could not write results: ${e}`);
	}
	stopCapture();
	// Force: an "attempt" quit can be vetoed by quit-application-requested observers
	setTimeout(() => {
		try {
			Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
		}
		catch (e) {
			log(`quit failed: ${e}`);
		}
	}, 1000);
}

async function main(tests) {
	let deadline = setTimeout(() => {
		results.tests.push({ name: "harness deadline", ok: false, error: `the whole run exceeded ${TOTAL_TIMEOUT_MS / 60000} min` });
		finish("timeout");
	}, TOTAL_TIMEOUT_MS);
	try {
		await Zotero.initializationPromise;
		await Zotero.uiReadyPromise;
		results.zoteroVersion = Zotero.version;
		results.platform = `${Services.appinfo.OS} ${Services.appinfo.XPCOMABI}`;
		results.gecko = Services.appinfo.platformVersion;
		results.locale = Services.locale.appLocaleAsBCP47;
		log(`Zotero ${Zotero.version} (Gecko ${Services.appinfo.platformVersion}) ready`);
		let passed = new Set();
		for (let t of tests) {
			if (finished) return;
			await runTest(t, passed);
		}
		clearTimeout(deadline);
		await finish("done");
	}
	catch (e) {
		results.tests.push({ name: "harness", ok: false, error: errText(e) });
		clearTimeout(deadline);
		await finish("harness error");
	}
}

/** Zotero without the plugin: record the console errors of a plain startup, then quit. */
async function baseline() {
	try {
		await Zotero.initializationPromise;
		await Zotero.uiReadyPromise;
		await delay(10000);
		let errors = startupMessages().filter(m => m.kind === "error");
		// Without the plugin: does the main window's re-translation fail, and what does registering an
		// l10n source log (Zotero.Plugins.registerLocales does that for every plugin with locale files)?
		let diag = {};
		let win = Zotero.getMainWindow();
		try {
			await win.document.l10n.translateRoots();
			diag.translateRoots = "ok";
		}
		catch (e) {
			diag.translateRoots = `rejected: ${e}`;
		}
		let from = messages.length;
		try {
			let reg = win.L10nRegistry.getInstance();
			let src = win.L10nFileSource.createMock("zb-e2e-baseline", "app", Services.locale.availableLocales,
				"zb-e2e-baseline:{locale}/", Services.locale.availableLocales.map(l => ({ path: `zb-e2e-baseline:${l}/x.ftl`, source: "zb-e2e-x = x\n" })));
			reg.registerSources([src]);
			// What it logs arrives asynchronously, after a varying delay (a fixed 1.5 s wait sometimes
			// missed it): wait up to 10 s for the first error, then give any that follow a moment to land
			let logged = () => messages.slice(from).filter(m => m.kind === "error");
			let start = Date.now();
			while (!logged().length && Date.now() - start < 10000) await delay(100);
			diag.registerMockSourceWaitMs = Date.now() - start;
			if (logged().length) await delay(1000);
			diag.registerMockSource = logged().map(m => m.text);
		}
		catch (e) {
			diag.registerMockSource = `threw ${e}`;
		}
		await IOUtils.writeUTF8(PathUtils.join(workDir, "baseline.json"),
			JSON.stringify({ zoteroVersion: Zotero.version, errors, diag }, null, 2));
		log(`baseline: ${errors.length} console error(s) without the plugin; ${JSON.stringify(diag)}`);
	}
	catch (e) {
		log(`baseline failed: ${errText(e)}`);
	}
	finished = true;
	stopCapture();
	Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
}

function install() {}

function startup({ id, version }) {
	workDir = Services.prefs.getStringPref(E2E_PREF + "workDir", "");
	if (!workDir) return;
	startCapture();
	ctx.expectedVersion = Services.prefs.getStringPref(E2E_PREF + "expectedVersion", "");
	ctx.expectKeyStore = Services.prefs.getBoolPref(E2E_PREF + "expectKeyStore", false);
	results = { harness: `${id} ${version}`, startedAt: new Date().toISOString(), tests: [] };
	let mode = Services.prefs.getStringPref(E2E_PREF + "mode", "test");
	if (mode === "english") resultsName = "results-english.json";
	log(`harness started (${mode}), work dir ${workDir}`);
	if (mode === "baseline") baseline();
	else main(mode === "english" ? ENGLISH_TESTS : TESTS);
}

// A window opened by a test: Zotero logs an error for a plugin without these two
function onMainWindowLoad() {}
function onMainWindowUnload() {}

function shutdown() {
	stopCapture();
}

function uninstall() {}
