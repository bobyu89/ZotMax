// Feature switches and identities (content/features.js): the catalog, the three identities, the one-time
// migration (steps 1–12 writing exactly what 0.43.0 wrote, steps 13 to 15 keeping every switch's effective
// value), menu gating, and that prefs.js, both FTL files, the command catalog and the settings markup agree
// with the catalog. The 0.44.0 preset aliases are gone.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const F = require("../content/features.js");
const C = require("../content/commands.js");
// content/features.js as 0.43.0 shipped it: the golden result for steps 1–12
const OLD = require("./fixtures/features-0.43.0.js");
// content/features.js as 0.44.0 shipped it (steps 1–13, identities): the golden result for step 13
const OLD44 = require("./fixtures/features-0.44.0.js");

// A prefs store like the test stores of 0.43.0 (undefined = no value, no default branch)
function store(values = {}) {
	let data = Object.assign({}, values);
	let s = {
		data,
		writes: [],
		get: key => data[key],
		set: (key, value) => {
			data[key] = value;
			s.writes.push(key);
		},
	};
	F.setStore(s);
	return s;
}

/** prefs.js (or another prefs file's text) as { key: default } under extensions.zotero-bridge. */
function prefDefaults(text = fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8")) {
	let defaults = {};
	for (let m of text.matchAll(/^pref\("extensions\.zotero-bridge\.([^"]+)",\s*(.+)\);$/gm)) defaults[m[1]] = JSON.parse(m[2]);
	return defaults;
}

// The switch defaults 0.43.0's prefs.js had (= its guided values), plus the planet option
const OLD_DEFAULTS = Object.assign(Object.fromEntries(F.V12_SWITCHES.map(sw => [sw.pref, sw.guided])), { "dashboard.planet": true });
const NEW_DEFAULTS = prefDefaults();

/**
 * Like Zotero.Prefs: a default branch and a user branch, hasUserValue for the user branch. clearOnDefault:
 * setting the default value clears the user value, as Gecko's prefs do.
 */
function zstore(defaults, user = {}, { clearOnDefault = false } = {}) {
	let s = {
		user: Object.assign({}, user),
		writes: [],
		get: key => (key in s.user ? s.user[key] : defaults[key]),
		set: (key, value) => {
			s.writes.push(key);
			if (clearOnDefault && defaults[key] === value) delete s.user[key];
			else s.user[key] = value;
		},
		hasUserValue: key => key in s.user,
	};
	return s;
}

test.afterEach(() => {
	F.setStore(null);
	OLD.setStore(null);
	OLD44.setStore(null);
});

// ---------- the catalog ----------

const TABLE = {
	// id: [group, folded, graduate, clinical, complete]
	topicWizard: ["question", null, 1, 0, 1], pico: ["question", null, 1, 1, 1],
	searchLinks: ["search", null, 1, 1, 1], searchLog: ["search", "searchLinks", 1, 1, 1], searchValidation: ["search", "searchLinks", 1, 0, 1],
	citationChase: ["search", null, 1, 0, 1],
	topicBot: ["inbox", null, 1, 0, 1], pubmedWatch: ["inbox", "topicBot", 0, 0, 1], zhMeta: ["inbox", null, 1, 1, 1],
	autoClassify: ["inbox", null, 0, 0, 1], classifyAI: ["inbox", "autoClassify", 0, 0, 1],
	screening: ["screen", null, 1, 1, 1], retraction: ["screen", null, 1, 1, 1],
	sync: ["read", null, 1, 1, 1], status: ["read", "sync", 1, 1, 1], annotationImages: ["read", "sync", 1, 1, 1],
	fullTextMarkdown: ["read", "sync", 1, 1, 1], aiNotes: ["read", null, 1, 1, 1], aiBatch: ["read", "aiNotes", 1, 1, 1],
	aiHighlights: ["read", "aiNotes", 0, 0, 1], appraisalForm: ["read", null, 1, 1, 1], appraisalCoach: ["read", null, 1, 1, 1],
	evidenceNotes: ["read", null, 1, 0, 1], grade: ["read", null, 1, 0, 1], statsExplainer: ["read", null, 0, 0, 1],
	draftCheck: ["write", null, 1, 0, 1], progressReport: ["write", null, 1, 0, 1], advisorMeeting: ["write", "progressReport", 1, 0, 1],
	synthesis: ["write", null, 1, 0, 1], gapCards: ["write", null, 1, 0, 1], reviewDraft: ["write", null, 0, 0, 1],
	bibliography: ["write", null, 1, 1, 1], apaZh: ["write", null, 1, 1, 1], dashboard: ["write", null, 1, 0, 1],
	planetMap: ["write", "dashboard", 0, 0, 1], weeklyQuests: ["write", "dashboard", 0, 0, 1], concepts: ["write", "dashboard", 1, 0, 1],
	projectPage: ["base", null, 1, 1, 1], toolbarButton: ["base", null, 1, 1, 1],
};

test("catalog: 39 switches by stage, the identity table exactly, folded hosts, optional ones; the two removed ones gone", () => {
	let ids = F.FEATURES.map(f => f.id);
	assert.equal(ids.length, 39);
	assert.deepEqual(ids, Object.keys(TABLE), "catalog order = the stage table");
	assert.equal(new Set(ids).size, ids.length);
	assert.equal(new Set(F.FEATURES.map(f => f.pref)).size, ids.length, "one pref per feature");
	for (let gone of ["conceptsAI", "geminiExport"]) assert.throws(() => F.get(gone), /Unknown feature/);
	assert.deepEqual(F.GROUPS.map(g => g.id), ["question", "search", "inbox", "screen", "read", "write", "base"]);
	assert.deepEqual(F.GROUPS.slice(0, 6).map(g => g.id), C.GROUPS.map(g => g.id), "the six stages of the command catalog");
	for (let g of F.GROUPS) assert.ok(F.FEATURES.some(f => f.group === g.id), `group ${g.id} is not empty`);
	for (let f of F.FEATURES) {
		let [group, folded, graduate, clinical, complete] = TABLE[f.id];
		assert.equal(f.group, group, f.id);
		assert.equal(f.folded, folded, `${f.id} folded`);
		assert.deepEqual(f.identities, { graduate: !!graduate, clinical: !!clinical, complete: !!complete }, f.id);
		assert.equal(f.presets, undefined, `${f.id}: the deprecated presets getter is gone`);
		assert.ok(f.label && f.desc, f.id);
		for (let r of f.requires) assert.ok(ids.includes(r), `${f.id} requires unknown ${r}`);
		assert.match(f.l10n.name, /^zotero-bridge-feature-[a-z0-9-]+$/);
		assert.equal(f.l10n.desc, f.l10n.name + "-desc");
		if (f.folded) {
			let host = F.get(f.folded);
			assert.equal(host.folded, null, `${f.id}: its host ${host.id} is not folded itself`);
			assert.equal(host.group, f.group, `${f.id}: same stage as its host`);
			assert.equal(F.hostOf(f.id), host.id);
		}
		else {
			assert.equal(F.hostOf(f.id), null);
		}
	}
	assert.equal(F.FEATURES.filter(f => f.folded).length, 13, "13 folded: 26 rows in the 進階 list");
	assert.deepEqual(F.foldedUnder("sync").map(f => f.id), ["status", "annotationImages", "fullTextMarkdown"]);
	assert.deepEqual(F.foldedUnder("dashboard").map(f => f.id), ["planetMap", "weeklyQuests", "concepts"]);
	assert.deepEqual(F.foldedUnder("pico"), []);
	assert.throws(() => F.foldedUnder("nope"), /Unknown feature/);
	assert.deepEqual(F.FEATURES.filter(f => f.optional).map(f => f.id).sort(),
		["aiHighlights", "autoClassify", "classifyAI", "planetMap", "reviewDraft", "statsExplainer", "weeklyQuests"]);
	assert.equal(F.FEATURES.filter(f => f.identities.graduate).length, 31);
	assert.equal(F.FEATURES.filter(f => f.identities.clinical).length, 18);
	assert.equal(F.FEATURES.filter(f => f.identities.complete).length, 39);
	// 研究專案頁 (1.0.0): on in every identity, 介面, needs nothing, not optional or folded, since step 14
	let pp = F.get("projectPage");
	assert.deepEqual([pp.group, pp.pref, pp.folded, pp.optional, pp.since, pp.requires], ["base", "feature.projectPage", null, false, 14, []]);
	assert.equal(pp.usesAI, undefined);
	assert.equal(pp.usesNetwork, undefined);
	assert.equal(pp.label, "研究專案頁");
	assert.equal(F.get("dashboard").label, "主題頁與研究儀表板");
	// 證據摘記與下一步 (1.4.0): 🎓 and ⚙️, stage 5, stands alone, no AI, no network, since step 15
	let en = F.get("evidenceNotes");
	assert.deepEqual([en.label, en.group, en.pref, en.folded, en.optional, en.since, en.requires, en.usesAI, en.usesNetwork],
		["證據摘記與下一步", "read", "feature.evidenceNotes", null, false, 15, [], undefined, undefined]);
	assert.ok(!F.FEATURES.some(f => f.requires.includes("projectPage")), "nothing requires it");
	// requires: unchanged, plus the two new switches
	assert.deepEqual(F.get("planetMap").requires, ["dashboard"]);
	assert.deepEqual(F.get("weeklyQuests").requires, ["planetMap"]);
	assert.deepEqual(F.get("classifyAI").requires, ["autoClassify", "aiNotes"]);
	assert.deepEqual(F.get("appraisalCoach").requires, ["appraisalForm", "aiNotes"]);
	assert.deepEqual(F.get("topicWizard").requires, ["pico"]);
	assert.deepEqual(F.get("gapCards").requires, ["dashboard"]);
	assert.deepEqual(F.get("fullTextMarkdown").requires, ["sync"]);
	// Every identity satisfies its own requirements: nothing it turns on stays dead
	for (let name of F.IDENTITY_ORDER) {
		for (let f of F.FEATURES.filter(x => x.identities[name])) {
			for (let r of f.requires) assert.ok(F.get(r).identities[name], `${name}: ${f.id} needs ${r}`);
		}
	}
	// AI and network marks
	for (let id of ["aiNotes", "aiBatch", "synthesis", "reviewDraft", "classifyAI", "aiHighlights", "appraisalCoach", "statsExplainer"]) {
		assert.equal(F.get(id).usesAI, true, id);
		assert.equal(F.get(id).usesNetwork, true, id);
	}
	for (let id of ["pubmedWatch", "citationChase", "topicBot", "searchLinks", "sync", "topicWizard"]) assert.equal(F.get(id).usesNetwork, true, id);
	for (let id of ["topicBot", "progressReport", "dashboard", "concepts", "autoClassify", "planetMap", "weeklyQuests", "toolbarButton"]) {
		assert.equal(F.get(id).usesAI, undefined, `${id} calls no AI`);
	}
	for (let id of ["planetMap", "weeklyQuests", "autoClassify", "toolbarButton"]) assert.equal(F.get(id).usesNetwork, undefined, `${id} stays offline`);
});

test("reused enable prefs stay the single source of truth; the planet map reuses dashboard.planet", () => {
	let reused = Object.fromEntries(F.FEATURES.filter(f => f.reused).map(f => [f.id, f.pref]));
	assert.deepEqual(reused, {
		status: "status.enabled", apaZh: "apaZh.enabled", annotationImages: "images.export", aiNotes: "llm.enabled", aiBatch: "llm.batchAPI",
		planetMap: "dashboard.planet",
	});
	for (let f of F.FEATURES.filter(x => !x.reused)) assert.equal(f.pref, `feature.${f.id}`);
});

test("prefs.js defaults are the 🎓 values; the markers, identity, notice and island outline start as they should; removed prefs are gone", () => {
	let defaults = NEW_DEFAULTS;
	// 1.0.0: 研究專案頁 on, the notes place an Obsidian vault, no last project
	assert.equal(defaults["feature.projectPage"], true);
	assert.equal(defaults["notes.app"], "obsidian");
	assert.equal(defaults["project.last"], "");
	assert.equal(F.NOTES_APP_PREF, "notes.app");
	for (let f of F.FEATURES) assert.equal(defaults[f.pref], f.identities.graduate, `${f.pref} default`);
	assert.equal(defaults[F.MIGRATION_PREF], 0);
	assert.equal(defaults[F.IDENTITY_PREF], "graduate");
	assert.equal(defaults[F.NOTICE_PREF], "");
	assert.equal(defaults["planet.outline"], true);
	assert.equal(defaults["planet.outlineScaffold"], true);
	for (let gone of ["feature.conceptsAI", "concepts.aiPrompt", "feature.geminiExport", "geminiExport.folder", "geminiExport.preferDrive",
		"geminiExport.cap", "geminiExport.copyPDF", "geminiExport.highlights"]) {
		assert.ok(!(gone in defaults), `${gone} has no default any more`);
	}
	// New installs against the old 研究生引導: on topicBot, citationChase, appraisalCoach, progressReport, synthesis, aiBatch;
	// off autoClassify and the planet; weekly quests off
	let changed = F.FEATURES.filter(f => f.pref in OLD_DEFAULTS && OLD_DEFAULTS[f.pref] !== defaults[f.pref]).map(f => f.id).sort();
	assert.deepEqual(changed, ["aiBatch", "appraisalCoach", "autoClassify", "citationChase", "planetMap", "progressReport", "synthesis", "topicBot"]);
	assert.equal(defaults["feature.weeklyQuests"], false);
});

test("isEnabled: unset prefs fall back to 🎓; requirements switch dependants off", () => {
	store();
	assert.equal(F.isEnabled("sync"), true);
	assert.equal(F.isEnabled("synthesis"), true);
	assert.equal(F.isEnabled("reviewDraft"), false);
	assert.equal(F.isEnabled("aiBatch"), true);
	assert.equal(F.isEnabled("planetMap"), false);
	let s = store({ "feature.sync": false });
	assert.equal(F.rawValue("aiNotes"), true, "its own switch is still on");
	assert.equal(F.isEnabled("aiNotes"), false, "but AI notes need the sync");
	assert.equal(F.isEnabled("aiBatch"), false, "and the batch API needs AI notes");
	// 每週任務 needs the map, the map needs the dashboard
	s = store({ "dashboard.planet": true, "feature.weeklyQuests": true });
	assert.equal(F.isEnabled("weeklyQuests"), true);
	s.set("dashboard.planet", false);
	assert.equal(F.isEnabled("weeklyQuests"), false);
	s.set("dashboard.planet", true);
	s.set("feature.dashboard", false);
	assert.equal(F.isEnabled("planetMap"), false);
	assert.equal(F.isEnabled("weeklyQuests"), false);
	// AI 主題分類 needs both 文獻自動分類 and AI 文獻筆記
	s = store({ "feature.classifyAI": true, "feature.autoClassify": true });
	assert.equal(F.isEnabled("classifyAI"), true);
	s.set("llm.enabled", false);
	assert.equal(F.isEnabled("classifyAI"), false);
	// Non-boolean junk counts as unset
	store({ "feature.reviewDraft": "yes" });
	assert.equal(F.isEnabled("reviewDraft"), false);
	assert.throws(() => F.isEnabled("nope"), /Unknown feature/);
});

// ---------- identities ----------

test("identities: the stored identity (validated), values, diff, apply with undo, apply without switches", () => {
	assert.deepEqual(F.IDENTITY_ORDER, ["graduate", "clinical", "complete"]);
	assert.deepEqual(Object.keys(F.IDENTITIES), F.IDENTITY_ORDER);
	assert.deepEqual(Object.values(F.IDENTITIES).map(i => i.icon), ["🎓", "🩺", "⚙️"]);
	assert.equal(F.IDENTITY_PREF, "features.identity");
	assert.equal(F.NOTICE_PREF, "features.identityNotice");
	let s = store();
	assert.equal(F.identity(), "graduate", "nothing stored");
	for (let junk of ["", "guided", "advanced", "constructor", 3, true]) {
		s.data[F.IDENTITY_PREF] = junk;
		assert.equal(F.identity(), "graduate", String(junk));
	}
	F.setIdentity("clinical");
	assert.equal(s.data[F.IDENTITY_PREF], "clinical");
	assert.equal(F.identity(), "clinical");
	assert.throws(() => F.setIdentity("custom"), /Unknown identity/);

	// A fresh profile is 🎓 exactly
	s = store();
	assert.ok(F.matchesIdentity("graduate"));
	assert.deepEqual(F.identityValues("graduate"), F.snapshot());
	assert.deepEqual(F.identityDiff("graduate"), { on: [], off: [] });
	// 🩺 from 🎓: catalog order
	let toClinical = F.identityDiff("clinical");
	assert.deepEqual(toClinical.on, []);
	assert.deepEqual(toClinical.off, ["topicWizard", "searchValidation", "citationChase", "topicBot", "evidenceNotes", "grade", "draftCheck", "progressReport",
		"advisorMeeting", "synthesis", "gapCards", "dashboard", "concepts"]);
	assert.deepEqual(F.identityDiff("complete").on, ["pubmedWatch", "autoClassify", "classifyAI", "aiHighlights", "statsExplainer", "reviewDraft", "planetMap", "weeklyQuests"]);
	assert.deepEqual(F.identityDiff("complete").off, []);
	assert.throws(() => F.identityDiff("custom"), /Unknown identity/);

	// Applying writes only what differs, stores the identity; restoreIdentity undoes both
	s.writes.length = 0;
	let before = F.applyIdentity("clinical");
	assert.deepEqual(before, { identity: "graduate", values: F.identityValues("graduate") });
	assert.deepEqual([...s.writes].sort(), [F.IDENTITY_PREF, ...toClinical.off.map(id => F.get(id).pref)].sort());
	assert.equal(F.identity(), "clinical");
	assert.ok(F.matchesIdentity("clinical"));
	F.restoreIdentity(before);
	assert.equal(F.identity(), "graduate");
	assert.ok(F.matchesIdentity("graduate"));
	// switches: false stores the identity only
	s.writes.length = 0;
	before = F.applyIdentity("complete", { switches: false });
	assert.deepEqual(s.writes, [F.IDENTITY_PREF]);
	assert.equal(F.identity(), "complete");
	assert.ok(F.matchesIdentity("graduate"), "switches untouched");
	F.restoreIdentity(before);
	assert.equal(F.identity(), "graduate");
	F.restoreIdentity(null);
	// A single switch later never changes the stored identity
	F.applyIdentity("complete");
	F.setEnabled("reviewDraft", false);
	assert.equal(F.identity(), "complete");
	assert.deepEqual(F.identityDiff("complete"), { on: ["reviewDraft"], off: [] });
	assert.equal(F.matchesIdentity("complete"), false);
	// identityDiff takes any values
	assert.deepEqual(F.identityDiff("graduate", F.identityValues("clinical")).on, toClinical.off);
});

test("closestIdentity: fewest differing switches; ties go graduate, clinical, complete", () => {
	store();
	for (let name of F.IDENTITY_ORDER) assert.equal(F.closestIdentity(F.identityValues(name)), name);
	assert.equal(F.closestIdentity(), "graduate", "a fresh profile");
	// 0.43.0's 研究生引導 at defaults, after the pins: 9 from 🎓, 11 from ⚙️
	let oldGuided = Object.fromEntries(F.FEATURES.map(f => [f.id, f.pref in OLD_DEFAULTS ? OLD_DEFAULTS[f.pref] : true]));
	let count = name => { let d = F.identityDiff(name, oldGuided); return d.on.length + d.off.length; };
	assert.deepEqual([count("graduate"), count("complete")], [9, 11]);
	assert.equal(F.closestIdentity(oldGuided), "graduate");
	// A tie between graduate and complete: graduate
	let graduate = F.identityValues("graduate");
	let complete = F.identityValues("complete");
	let diff = F.identityDiff("complete", graduate).on;
	assert.equal(diff.length, 8);
	let half = Object.assign({}, graduate);
	for (let id of diff.slice(0, 4)) half[id] = true;
	assert.equal(count.call(null, "graduate") >= 0, true);
	assert.equal(F.closestIdentity(half), "graduate", "4 vs 4: graduate first");
	for (let id of diff.slice(4, 5)) half[id] = true;
	assert.equal(F.closestIdentity(half), "complete", "5 on: now nearer ⚙️");
	// A tie between clinical and complete goes to clinical
	let clinical = F.identityValues("clinical");
	let cx = F.identityDiff("complete", clinical).on;
	let mid = Object.assign({}, clinical);
	for (let id of cx.slice(0, cx.length / 2)) mid[id] = true;
	let dg = F.identityDiff("graduate", mid);
	assert.ok(dg.on.length + dg.off.length > cx.length / 2, "graduate is further away");
	assert.equal(F.closestIdentity(mid), "clinical");
	assert.equal(F.closestIdentity(complete), "complete");
});

test("the 0.44.0 preset aliases are gone: no PRESETS, applyPreset, presetOf or currentPreset export", () => {
	for (let gone of ["PRESETS", "PRESET_IDENTITY", "applyPreset", "presetOf", "currentPreset"]) assert.equal(F[gone], undefined, gone);
	let src = fs.readFileSync(path.join(ROOT, "content", "features.js"), "utf8");
	assert.doesNotMatch(src, /applyPreset|presetOf|currentPreset|PRESETS|removed in 0\.45\.0/);
});

// ---------- migration ----------

// What steps 13 to 15 may write; everything else a run writes, steps 1–12 wrote
const STEP14_KEYS = ["feature.projectPage", "notes.app"];
const STEP15_KEYS = ["feature.evidenceNotes"];
const STEP13_KEYS = new Set([...F.PINS_V13.map(p => p[0]), "feature.weeklyQuests", "planet.outline", F.IDENTITY_PREF, F.NOTICE_PREF, ...STEP14_KEYS, ...STEP15_KEYS]);

/**
 * The new module's run left the prefs 0.43.0's run left, apart from step 13's own keys. With Gecko-like
 * clearing only prefs whose default both versions share can be compared by their user values.
 */
function sameAsGolden(s, old, label, gecko = false) {
	for (let k of new Set([...Object.keys(old.user), ...Object.keys(s.user)])) {
		if (k === F.MIGRATION_PREF) continue;
		if (gecko && OLD_DEFAULTS[k] !== NEW_DEFAULTS[k]) continue;
		if (k in old.user) assert.equal(s.user[k], old.user[k], `${label}: ${k}`);
		else assert.ok(STEP13_KEYS.has(k), `${label}: ${k} written, not by 0.43.0's steps`);
	}
}

/** 0.43.0's migrate() on the same profile. */
function golden(s) {
	OLD.setStore(s);
	return OLD.migrate();
}

/** Effective values with 0.43.0's catalog: its switches, and the planet (dashboard.planet with the dashboard). */
function effectiveBefore(s) {
	OLD.setStore(s);
	let out = Object.fromEntries(OLD.FEATURES.map(f => [f.id, OLD.isEnabled(f.id)]));
	let planet = s.get("dashboard.planet") !== false && out.dashboard;
	// 研究專案頁 is new in 1.0.0 and on by default for everyone (prefs.js): what the profile shows before step 14.
	// 證據摘記與下一步 is new in 1.4.0 and off for whoever is upgrading (step 15)
	return Object.assign(out, { planetMap: planet, weeklyQuests: planet, projectPage: true, evidenceNotes: false });
}

function effectiveAfter(s) {
	F.setStore(s);
	return Object.fromEntries(F.FEATURES.map(f => [f.id, F.isEnabled(f.id)]));
}

function sameEffective(before, after, label) {
	for (let id of Object.keys(after)) assert.equal(after[id], before[id], `${label}: ${id}`);
}

// A seeded random number generator, so a failure can be reproduced
function rng(seed) {
	return () => {
		seed = (seed * 1103515245 + 12345) % 2147483648;
		return seed / 2147483648;
	};
}

test("migration: MIGRATION_VERSION 15, one entry per step; the frozen 0.43.0 table and the computed pins", () => {
	assert.equal(F.MIGRATION_VERSION, 15);
	assert.deepEqual(F.MIGRATIONS.map(m => m.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
	// Steps 1–13 are 0.44.0's, untouched
	assert.equal(OLD44.MIGRATION_VERSION, 13);
	assert.deepEqual(F.V12_SWITCHES, OLD44.V12_SWITCHES);
	assert.deepEqual(F.PINS_V13, OLD44.PINS_V13);
	assert.deepEqual(F.PRIOR_USE.map(p => p[0]), OLD44.PRIOR_USE.map(p => p[0]));
	// V12_SWITCHES is 0.43.0's catalog, exactly
	assert.deepEqual(F.V12_SWITCHES, OLD.FEATURES.map(f => ({ id: f.id, pref: f.pref, reused: !!f.reused, since: f.since, guided: f.presets.guided, advanced: f.presets.advanced })));
	assert.equal(F.V12_SWITCHES.length, 37);
	// The pins: computed, exactly these 8 with their 0.43.0 defaults
	assert.deepEqual(Object.fromEntries(F.PINS_V13), {
		"feature.topicBot": false, "feature.citationChase": false, "feature.appraisalCoach": false, "feature.progressReport": false,
		"feature.synthesis": false, "llm.batchAPI": false, "feature.autoClassify": true, "dashboard.planet": true,
	});
	for (let [pref, value] of F.PINS_V13) assert.equal(OLD_DEFAULTS[pref], value, `${pref}: its 0.43.0 default`);
});

test("migrate: a fresh profile gets nothing written (the markers only), stays 🎓 with no notice; runs once", () => {
	for (let s of [store(), zstore(NEW_DEFAULTS), zstore(NEW_DEFAULTS, {}, { clearOnDefault: true })]) {
		F.setStore(s);
		let r = F.migrate();
		assert.deepEqual(r.steps, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
		assert.equal(r.fresh, true);
		assert.equal(r.projectPage, false, "step 14 writes nothing on a fresh profile");
		assert.equal(r.notesApp, false);
		assert.equal(r.evidenceNotes, false, "nor does step 15");
		assert.equal(r.identity, "graduate");
		assert.deepEqual(r.pinned, []);
		assert.deepEqual(r.evidence, []);
		assert.equal(r.preset, "guided");
		assert.ok(s.writes.every(k => k === F.MIGRATION_PREF), `only the marker: ${s.writes}`);
		assert.equal(s.get(F.MIGRATION_PREF), 15);
		assert.equal(F.identity(), "graduate");
		assert.equal(F.isEnabled("projectPage"), true, "on through the prefs.js default");
		assert.equal(F.isEnabled("evidenceNotes"), true, "a new student has it");
		assert.equal(s.get(F.NOTICE_PREF) || "", "");
		assert.ok(F.matchesIdentity("graduate"));
		assert.equal(F.migrate(), null, "runs once");
	}
});

test("migrate: 0.43.0's 研究生引導 at defaults gets exactly the 8 pins with their old values, weekly quests on, identity 🎓, the notice", () => {
	let s = zstore(NEW_DEFAULTS, { "features.version": 12, "obsidian.vaultPath": "/vault" });
	let before = effectiveBefore(zstore(OLD_DEFAULTS, s.user));
	F.setStore(s);
	let r = F.migrate();
	assert.deepEqual(r.steps, [13, 14, 15]);
	assert.equal(r.fresh, false);
	assert.deepEqual(r.pinned.sort(), F.PINS_V13.map(p => p[0]).sort());
	assert.deepEqual(Object.keys(s.user).sort(), ["dashboard.planet", "feature.appraisalCoach", "feature.autoClassify", "feature.citationChase",
		"feature.evidenceNotes", "feature.progressReport", "feature.projectPage", "feature.synthesis", "feature.topicBot", "feature.weeklyQuests", F.IDENTITY_PREF, F.NOTICE_PREF,
		"features.version", "llm.batchAPI", "notes.app", "obsidian.vaultPath"]);
	for (let [pref, value] of F.PINS_V13) assert.equal(s.user[pref], value, pref);
	assert.equal(s.user["feature.weeklyQuests"], true, "the quests showed whenever the planet did");
	assert.equal(s.user[F.IDENTITY_PREF], "graduate");
	assert.equal(r.identity, "graduate");
	assert.equal(s.user[F.NOTICE_PREF], "pending");
	assert.equal(s.user["planet.outline"], undefined, "the outline follows its default (on)");
	sameEffective(before, effectiveAfter(s), "guided at defaults");
	assert.equal(F.migrate(), null, "second startup");
	// The same with Gecko's prefs, where writing the default clears the user value
	s = zstore(NEW_DEFAULTS, { "features.version": 12, "obsidian.vaultPath": "/vault" }, { clearOnDefault: true });
	F.setStore(s);
	F.migrate();
	sameEffective(before, effectiveAfter(s), "guided at defaults (Gecko)");
	assert.equal(F.identity(), "graduate");
	assert.equal(s.get(F.NOTICE_PREF), "pending");
});

test("migrate step 13: a switch that came later doesn't count when the closest identity is chosen", () => {
	// As near to 🩺 as to ⚙️ on the switches of that time (a tie goes to 🩺); 證據摘記與下一步, still at its default, must not tip it
	let values = F.identityValues("clinical");
	let differs = F.FEATURES.filter(f => !(f.since > 13) && !values[f.id]);
	let half = differs.filter(f => !F.identityValues("graduate")[f.id]).concat(differs.filter(f => F.identityValues("graduate")[f.id])).slice(0, Math.floor(differs.length / 2));
	for (let f of half) values[f.id] = true;
	values.evidenceNotes = true;
	let s = zstore(NEW_DEFAULTS, Object.assign({ "features.version": 12, "obsidian.vaultPath": "/vault" }, Object.fromEntries(F.FEATURES.filter(f => !(f.since > 13)).map(f => [f.pref, values[f.id]]))));
	F.setStore(s);
	assert.notEqual(F.closestIdentity(values), "clinical");
	assert.equal(F.migrate().identity, "clinical");
});

test("migrate: 進階 maps to ⚙️ with nothing turned off; the user's own planet off keeps the outline and the quests off; own values win", () => {
	// 0.43.0's 進階: every switch written at its advanced value by step 1
	let advanced = Object.assign({ "features.version": 12, "obsidian.vaultPath": "/vault" }, Object.fromEntries(F.V12_SWITCHES.map(sw => [sw.pref, true])));
	let s = zstore(NEW_DEFAULTS, advanced);
	let before = effectiveBefore(zstore(OLD_DEFAULTS, s.user));
	F.setStore(s);
	let r = F.migrate();
	assert.equal(r.identity, "complete");
	assert.deepEqual(r.pinned, ["dashboard.planet"], "the switches had own values already");
	assert.deepEqual(F.identityDiff("complete"), { on: ["evidenceNotes"], off: [] }, "all but the switch that came later");
	sameEffective(before, effectiveAfter(s), "進階");

	// The planet turned off by the user: no outline, no quests, as before
	s = zstore(NEW_DEFAULTS, { "features.version": 12, "obsidian.vaultPath": "/vault", "dashboard.planet": false });
	before = effectiveBefore(zstore(OLD_DEFAULTS, s.user));
	F.setStore(s);
	r = F.migrate();
	assert.ok(!r.pinned.includes("dashboard.planet"));
	assert.equal(s.user["planet.outline"], false);
	assert.equal(s.user["feature.weeklyQuests"], false);
	assert.equal(r.identity, "graduate");
	sameEffective(before, effectiveAfter(s), "planet off");

	// 研究儀表板 switched off (the planet at its default): the quests follow the planet switch, so they stay
	// hidden now (requires) and come back with the planet when the dashboard is turned on again, as in 0.43.0
	for (let gecko of [false, true]) {
		s = zstore(NEW_DEFAULTS, { "features.version": 12, "obsidian.vaultPath": "/vault", "feature.dashboard": false }, { clearOnDefault: gecko });
		before = effectiveBefore(zstore(OLD_DEFAULTS, s.user, { clearOnDefault: gecko }));
		F.setStore(s);
		F.migrate();
		sameEffective(before, effectiveAfter(s), `dashboard off${gecko ? " (Gecko)" : ""}`);
		assert.equal(F.isEnabled("weeklyQuests"), false);
		assert.equal(s.user["feature.weeklyQuests"], true);
		let old = zstore(OLD_DEFAULTS, { "features.version": 12, "obsidian.vaultPath": "/vault", "feature.dashboard": false }, { clearOnDefault: gecko });
		OLD.setStore(old);
		OLD.setEnabled("dashboard", true);
		F.setStore(s);
		F.setEnabled("dashboard", true);
		sameEffective(effectiveBefore(old), effectiveAfter(s), `dashboard on again${gecko ? " (Gecko)" : ""}`);
		assert.equal(F.isEnabled("weeklyQuests"), true, "the quests come back with the planet");
	}

	// 研究生引導 + the topic bot turned on by the user: left alone, the other pins written
	s = zstore(NEW_DEFAULTS, { "features.version": 12, "obsidian.vaultPath": "/vault", "feature.topicBot": true });
	F.setStore(s);
	r = F.migrate();
	assert.ok(!r.pinned.includes("feature.topicBot"));
	assert.equal(r.pinned.length, 7);
	assert.equal(s.user["feature.topicBot"], true);
	assert.equal(r.identity, "graduate");

	// An identity or a weekly-quests value the profile already has is kept
	s = zstore(NEW_DEFAULTS, { "features.version": 12, "obsidian.vaultPath": "/vault", [F.IDENTITY_PREF]: "clinical", "feature.weeklyQuests": false });
	F.setStore(s);
	r = F.migrate();
	assert.equal(r.identity, "clinical");
	assert.equal(s.user["feature.weeklyQuests"], false);

	// Removed features' prefs: left as the user had them, read by nothing
	s = zstore(NEW_DEFAULTS, { "features.version": 12, "obsidian.vaultPath": "/vault", "feature.conceptsAI": true, "feature.geminiExport": true, "geminiExport.folder": "/x" });
	F.setStore(s);
	F.migrate();
	assert.equal(s.user["feature.conceptsAI"], true);
	assert.equal(s.user["feature.geminiExport"], true);
	assert.equal(s.user["geminiExport.folder"], "/x");
	assert.ok(!s.writes.some(k => /conceptsAI|geminiExport/.test(k)), "never written by step 13");
});

test("migrate: a profile from before the switches (version 0, a vault) gets 0.43.0's step 1, then step 13: ⚙️", () => {
	let s = zstore(NEW_DEFAULTS, { "obsidian.vaultPath": "/vault", "usage.ledger": '{"2026-09":{}}' });
	let old = zstore(OLD_DEFAULTS, s.user);
	let goldenResult = golden(old);
	F.setStore(s);
	let r = F.migrate();
	assert.deepEqual(r.evidence, ["obsidian.vaultPath", "usage.ledger"]);
	assert.equal(r.preset, goldenResult.preset);
	assert.equal(r.fresh, false);
	assert.equal(r.identity, "complete");
	// Steps 1–12 wrote what 0.43.0 wrote (including the two removed switches), step 13 only its own keys
	for (let [k, v] of Object.entries(old.user)) assert.equal(s.user[k], k === F.MIGRATION_PREF ? 15 : v, k);
	assert.equal(s.user["feature.conceptsAI"], true, "a replayed step 1 may write it: harmless");
	sameEffective(effectiveBefore(old), effectiveAfter(s), "pre-switch");
	assert.equal(s.user[F.NOTICE_PREF], "pending");
	// The batch API: never set by the user, so step 1 turned it on, as in 0.43.0
	assert.equal(s.user["llm.batchAPI"], true);
});

test("migrate: a 0.30 profile (version 7) replays steps 8–12 exactly as 0.43.0, then step 13", () => {
	// 進階 at version 7: the switches up to v7 on
	let advanced7 = Object.assign({ "features.version": 7, "obsidian.vaultPath": "/vault" },
		Object.fromEntries(F.V12_SWITCHES.filter(sw => sw.since <= 7).map(sw => [sw.pref, true])));
	for (let user of [advanced7, Object.assign({}, advanced7, { "feature.synthesis": false }), { "features.version": 7 }]) {
		let old = zstore(OLD_DEFAULTS, user);
		let goldenResult = golden(old);
		let s = zstore(NEW_DEFAULTS, user);
		F.setStore(s);
		let r = F.migrate();
		assert.deepEqual(goldenResult.steps, [8, 9, 10, 11, 12]);
		assert.deepEqual(r.steps, [8, 9, 10, 11, 12, 13, 14, 15]);
		assert.equal(r.newSwitches, goldenResult.newSwitches);
		sameAsGolden(s, old, "steps 8–12");
		// And step 13 keeps the effective values
		assert.equal(r.fresh, false);
		sameEffective(effectiveBefore(old), effectiveAfter(s), `version 7 ${JSON.stringify(user).slice(0, 60)}`);
	}
	// The 進階 one lands on ⚙️
	let s = zstore(NEW_DEFAULTS, advanced7);
	F.setStore(s);
	assert.equal(F.migrate().identity, "complete");
	// A test store (no default branch, no hasUserValue): the same replay as 0.43.0's test stores
	let a = store(Object.assign({}, advanced7));
	let b = { data: Object.assign({}, advanced7) };
	b.get = k => b.data[k];
	b.set = (k, v) => { b.data[k] = v; };
	golden(b);
	F.setStore(a);
	F.migrate();
	for (let [k, v] of Object.entries(b.data)) if (k !== F.MIGRATION_PREF) assert.equal(a.data[k], v, k);
	for (let k of Object.keys(a.data)) assert.ok(k in b.data || STEP13_KEYS.has(k), k);
});

test("migrate: random profiles at every version: steps 1–12 match 0.43.0 exactly; step 13 never changes an effective value", () => {
	let rand = rng(4242);
	let prefsPool = [...F.V12_SWITCHES.map(sw => sw.pref), "dashboard.planet"];
	let evidencePool = [{}, {}, { "obsidian.vaultPath": "/vault" }, { "notion.database": "https://notion.so/x" }, { "batch.ai": "{}" }];
	let checked = 0;
	for (let i = 0; i < 400; i++) {
		let user = Object.assign({}, evidencePool[Math.floor(rand() * evidencePool.length)]);
		let version = Math.floor(rand() * 13);
		if (version) user["features.version"] = version;
		// Mostly 進階-like or 研究生引導-like, with some own values
		let base = rand() < 0.5;
		for (let p of prefsPool) {
			let r = rand();
			if (r < 0.35) user[p] = base ? true : (OLD_DEFAULTS[p]);
			else if (r < 0.45) user[p] = !OLD_DEFAULTS[p];
		}
		for (let clearOnDefault of [false, true]) {
			let old = zstore(OLD_DEFAULTS, user, { clearOnDefault });
			let goldenResult = golden(old);
			let s = zstore(NEW_DEFAULTS, user, { clearOnDefault });
			F.setStore(s);
			let r = F.migrate();
			let label = `profile ${i}${clearOnDefault ? " (Gecko)" : ""}`;
			sameAsGolden(s, old, label, clearOnDefault);
			if (goldenResult) {
				assert.deepEqual(r.evidence, goldenResult.evidence, label);
				assert.deepEqual(r.steps, [...goldenResult.steps, 13, 14, 15], label);
			}
			else {
				assert.equal(version, 12, "0.43.0 had nothing left to do");
				assert.deepEqual(r.steps, [13, 14, 15]);
			}
			if (r.fresh) {
				assert.equal(version, 0);
				assert.deepEqual(r.evidence, []);
				continue;
			}
			sameEffective(effectiveBefore(old), effectiveAfter(s), label);
			assert.ok(F.IDENTITY_ORDER.includes(F.identity()));
			assert.equal(s.get(F.NOTICE_PREF), "pending");
			checked++;
		}
	}
	assert.ok(checked > 400, `existing profiles checked: ${checked}`);
});

test("migrate: the result keeps 0.43.0's fields (preset, evidence, steps, added, newSwitches), fresh, identity, pinned, and adds projectPage, notesApp, evidenceNotes", () => {
	let s = store({ "features.version": 11 });
	let r = F.migrate();
	assert.deepEqual(r.steps, [12, 13, 14, 15]);
	assert.deepEqual(r.added, ["topicWizard"]);
	assert.equal(r.newSwitches, false);
	assert.equal(r.fresh, false);
	assert.equal(r.identity, "graduate");
	assert.equal(r.preset, null, "only step 1 reports a preset");
	assert.ok(Array.isArray(r.pinned));
	assert.equal(r.projectPage, true);
	assert.equal(r.notesApp, false, "no vault");
	assert.equal(r.evidenceNotes, true);
	assert.equal(s.data[F.MIGRATION_PREF], 15);
	assert.equal(F.migrate(), null);
	// Step 1 ran: its preset is reported
	store({ "obsidian.vaultPath": "/vault" });
	assert.equal(F.migrate().preset, "advanced");
});

// ---------- step 14 (1.0.0) ----------

/** A 0.44.0 profile: 0.44.0's migrate() run on it first (its own defaults), as the user upgrading had it. */
function profile044(user, { clearOnDefault = false } = {}) {
	let old = zstore(OLD44_DEFAULTS, user, { clearOnDefault });
	OLD44.setStore(old);
	OLD44.migrate();
	return Object.assign({}, old.user);
}

// 0.44.0's prefs.js switch defaults: 1.0.0's without the new prefs
const OLD44_DEFAULTS = Object.fromEntries(Object.entries(NEW_DEFAULTS).filter(([k]) => !["feature.projectPage", "notes.app", "project.last", "feature.evidenceNotes", "evidenceNotes.steps"].includes(k)));

test("migrate step 14: a 0.44.0 profile gets exactly feature.projectPage (and notes.app with a vault); every effective value, the identity and the notice unchanged", () => {
	let cases = [
		// [label, 0.43.0-era prefs, expected step-14 writes]
		["🎓 with a vault", { "features.version": 12, "obsidian.vaultPath": "/vault" }, ["feature.projectPage", "notes.app"]],
		["⚙️ with a vault", Object.assign({ "features.version": 12, "obsidian.vaultPath": "/vault" }, Object.fromEntries(F.V12_SWITCHES.map(sw => [sw.pref, true]))), ["feature.projectPage", "notes.app"]],
		["🩺 Notion only", { "features.version": 12, "notion.database": "https://www.notion.so/x", [F.IDENTITY_PREF]: "clinical" }, ["feature.projectPage"]],
		["nothing configured", { "features.version": 12 }, ["feature.projectPage"]],
		["研究儀表板 off", { "features.version": 12, "obsidian.vaultPath": "/vault", "feature.dashboard": false }, ["feature.projectPage", "notes.app"]],
	];
	for (let [label, user, want] of cases) {
		for (let clearOnDefault of [false, true]) {
			let tag = `${label}${clearOnDefault ? " (Gecko)" : ""}`;
			let at13 = profile044(user, { clearOnDefault });
			assert.equal(at13[F.MIGRATION_PREF], 13, tag);
			let s = zstore(NEW_DEFAULTS, at13, { clearOnDefault });
			F.setStore(s);
			let before = Object.assign(effectiveAfter(s), { evidenceNotes: false });
			let identity = F.identity();
			let notice = s.get(F.NOTICE_PREF);
			let r = F.migrate();
			assert.deepEqual(r.steps, [14, 15], tag);
			assert.deepEqual(s.writes.filter(k => k !== F.MIGRATION_PREF).sort(), [...want, ...STEP15_KEYS].sort(), `${tag}: writes`);
			assert.equal(r.projectPage, true, tag);
			assert.equal(r.notesApp, want.includes("notes.app"), tag);
			if (!clearOnDefault) {
				assert.equal(s.user["feature.projectPage"], true, tag);
				if (want.includes("notes.app")) assert.equal(s.user["notes.app"], "obsidian", tag);
			}
			assert.ok(!("notes.app" in s.user) || want.includes("notes.app"), `${tag}: notes.app left alone`);
			sameEffective(before, effectiveAfter(s), tag);
			assert.equal(F.isEnabled("projectPage"), true, tag);
			assert.equal(F.identity(), identity, `${tag}: identity`);
			assert.equal(s.get(F.NOTICE_PREF), notice, `${tag}: notice`);
			assert.equal(s.get("notes.app"), "obsidian", `${tag}: the notes place reads as Obsidian`);
			assert.equal(F.migrate(), null, `${tag}: second startup`);
		}
	}
});

test("migrate step 14: the profile's own values win (研究專案頁 off, a plain folder), and they are never rewritten", () => {
	let at13 = profile044({ "features.version": 12, "obsidian.vaultPath": "/notes" });
	for (let own of [{ "feature.projectPage": false }, { "notes.app": "folder" }, { "feature.projectPage": false, "notes.app": "folder" }]) {
		let s = zstore(NEW_DEFAULTS, Object.assign({}, at13, own));
		F.setStore(s);
		let r = F.migrate();
		for (let [k, v] of Object.entries(own)) {
			assert.equal(s.user[k], v, k);
			assert.ok(!s.writes.includes(k), `${k} not written`);
		}
		assert.equal(r.projectPage, !("feature.projectPage" in own));
		assert.equal(r.notesApp, !("notes.app" in own));
		assert.equal(F.isEnabled("projectPage"), own["feature.projectPage"] !== false);
	}
	// A test store (no default branch): the same decisions by value
	let s = store(Object.assign({}, at13, { "feature.projectPage": false }));
	let r = F.migrate();
	assert.equal(r.projectPage, false);
	assert.equal(s.data["feature.projectPage"], false);
	assert.equal(s.data["notes.app"], "obsidian");
});

test("migrate: a version-12 profile runs 13 to 15 in one startup; step 13 ends exactly where 0.44.0 does (identity, notice, pins)", () => {
	let rand = rng(1414);
	let prefsPool = [...F.V12_SWITCHES.map(sw => sw.pref), "dashboard.planet"];
	let evidencePool = [{}, { "obsidian.vaultPath": "/vault" }, { "notion.database": "https://notion.so/x" }];
	for (let i = 0; i < 150; i++) {
		let user = Object.assign({ "features.version": 12 }, evidencePool[Math.floor(rand() * evidencePool.length)]);
		let base = rand() < 0.5;
		for (let p of prefsPool) {
			let r = rand();
			if (r < 0.35) user[p] = base ? true : OLD_DEFAULTS[p];
			else if (r < 0.45) user[p] = !OLD_DEFAULTS[p];
		}
		for (let clearOnDefault of [false, true]) {
			let label = `profile ${i}${clearOnDefault ? " (Gecko)" : ""}`;
			let old = zstore(OLD44_DEFAULTS, user, { clearOnDefault });
			OLD44.setStore(old);
			let goldenResult = OLD44.migrate();
			let s = zstore(NEW_DEFAULTS, user, { clearOnDefault });
			F.setStore(s);
			let r = F.migrate();
			assert.deepEqual(r.steps, [13, 14, 15], label);
			assert.equal(r.identity, goldenResult.identity, `${label}: identity`);
			assert.deepEqual(r.pinned, goldenResult.pinned, `${label}: pins`);
			// Everything 0.44.0 wrote, the same; besides, the keys of steps 14 and 15 only
			for (let k of new Set([...Object.keys(old.user), ...Object.keys(s.user)])) {
				if (k === F.MIGRATION_PREF) continue;
				if (k in old.user) assert.equal(s.user[k], old.user[k], `${label}: ${k}`);
				else assert.ok([...STEP14_KEYS, ...STEP15_KEYS].includes(k), `${label}: ${k} written, not by 0.44.0`);
			}
			// Effective values: 0.44.0's, plus 研究專案頁 on and 證據摘記與下一步 off
			OLD44.setStore(old);
			let was = Object.assign(Object.fromEntries(OLD44.FEATURES.map(f => [f.id, OLD44.isEnabled(f.id)])), { projectPage: true, evidenceNotes: false });
			sameEffective(was, effectiveAfter(s), label);
		}
	}
});

// ---------- step 15 (1.4.0) ----------

test("migrate step 15: a 1.3.1 profile gets 證據摘記與下一步 switched off and nothing else; its own value wins; a new profile has it", () => {
	let user = { "features.version": 14, "obsidian.vaultPath": "/vault", "notes.app": "obsidian", "feature.projectPage": true, [F.IDENTITY_PREF]: "graduate" };
	for (let clearOnDefault of [false, true]) {
		let s = zstore(NEW_DEFAULTS, user, { clearOnDefault });
		F.setStore(s);
		let r = F.migrate();
		assert.deepEqual(r.steps, [15]);
		assert.equal(r.evidenceNotes, true);
		assert.deepEqual(s.writes, ["feature.evidenceNotes", F.MIGRATION_PREF]);
		assert.equal(F.isEnabled("evidenceNotes"), false, "no change on upgrade");
		assert.equal(F.identity(), "graduate");
		assert.equal(s.get(F.NOTICE_PREF) || "", "", "and no notice about it");
		F.setEnabled("evidenceNotes", true);
		assert.equal(F.isEnabled("evidenceNotes"), true);
		assert.equal(F.migrate(), null);
	}
	for (let own of [true, false]) {
		let s = zstore(NEW_DEFAULTS, Object.assign({ "feature.evidenceNotes": own }, user));
		F.setStore(s);
		assert.equal(F.migrate().evidenceNotes, false);
		assert.deepEqual(s.writes, [F.MIGRATION_PREF]);
		assert.equal(F.isEnabled("evidenceNotes"), own);
	}
});

// ---------- menus ----------

test("gateMenus: hidden while off, the entry's own onShowing decides while on, registration unchanged", () => {
	store();
	let own = [];
	let menus = [
		{ menuType: "menuitem", l10nID: "a", onCommand: () => {} },
		{ menuType: "menuitem", l10nID: "b", onShowing: (ev, ctx) => { own.push("b"); ctx.setVisible(ctx.flag); } },
	];
	let gated = F.gateMenus("reviewDraft", menus);
	assert.equal(gated.length, 2);
	assert.equal(gated[0].l10nID, "a");
	assert.equal(gated[0].onCommand, menus[0].onCommand);
	assert.equal(menus[0].onShowing, undefined, "the input is not changed");
	let show = (menu, flag) => {
		let visible;
		menu.onShowing({}, { flag, setVisible: v => { visible = v; } });
		return visible;
	};
	assert.equal(show(gated[0]), false);
	assert.equal(show(gated[1], true), false);
	assert.deepEqual(own, [], "the own hook does not run while the feature is off");
	F.setEnabled("reviewDraft", true);
	assert.equal(show(gated[0]), true, "made visible again (MenuManager reuses the element)");
	assert.equal(show(gated[1], false), false);
	assert.equal(show(gated[1], true), true);
	// Any of several features
	let either = F.gateMenus(["pubmedWatch", "statsExplainer"], [{ menuType: "menuitem", l10nID: "c" }]);
	assert.equal(show(either[0]), false);
	F.setEnabled("statsExplainer", true);
	assert.equal(show(either[0]), true);
	assert.throws(() => F.gateMenus("nope", []), /Unknown feature/);
	assert.deepEqual(F.prefKeys(), F.FEATURES.map(f => f.pref));
});

// ---------- every feature ID used anywhere is known ----------

test("every feature ID in the commands, the settings destinations, the settings markup and folded is a known switch", () => {
	let known = new Set(F.FEATURES.map(f => f.id));
	for (let c of [...C.COMMANDS, C.PROJECT, C.PALETTE, C.SETTINGS, C.SETUP, ...C.HELP]) {
		for (let id of c.features) assert.ok(known.has(id), `command ${c.id}: ${id}`);
	}
	for (let s of C.SECTIONS) for (let id of s.features) assert.ok(known.has(id), `section ${s.id}: ${id}`);
	let xhtml = fs.readFileSync(path.join(ROOT, "content", "preferences.xhtml"), "utf8");
	let used = [...xhtml.matchAll(/data-zb-feature="([^"<]*)"/g)].flatMap(m => m[1].split(/\s+/).filter(Boolean));
	assert.ok(used.length > 20);
	for (let id of used) assert.ok(known.has(id), `preferences.xhtml data-zb-feature ${id}`);
	for (let f of F.FEATURES) if (f.folded) assert.ok(known.has(f.folded));
	// 同義詞表 is always shown; its concept-card options follow the switch
	assert.match(xhtml, /<groupbox data-zb-section="concepts">/);
	assert.match(xhtml, /preference="extensions\.zotero-bridge\.feature\.concepts"/);
	assert.match(xhtml, /<vbox data-zb-feature="concepts">/);
	assert.doesNotMatch(xhtml, /geminiNotebook|geminiExport|conceptsAI/);
	for (let pref of ["feature.weeklyQuests", "planet.outline", "dashboard.planet"]) {
		assert.match(xhtml, new RegExp(`preference="extensions\\.zotero-bridge\\.${pref.replace(".", "\\.")}"`), pref);
	}
	assert.equal(C.SECTIONS.find(s => s.id === "concepts").label, "同義詞表");
	assert.deepEqual(C.SECTIONS.find(s => s.id === "concepts").features, []);
	assert.ok(!C.SECTIONS.some(s => s.id === "geminiNotebook"));
});

test("source: the removed features are gone from content/ (but for the frozen 0.43.0 table and setup.js's upgrade notice)", () => {
	let dir = path.join(ROOT, "content");
	for (let gone of ["gemini-export.js", "gemini-export.xhtml", "gemini-export.css"]) assert.ok(!fs.existsSync(path.join(dir, gone)), gone);
	assert.ok(fs.existsSync(path.join(dir, "export-window.css")), "the PICO windows' stylesheet, renamed");
	for (let f of ["pico-card.xhtml", "pico-table.xhtml"]) {
		assert.match(fs.readFileSync(path.join(dir, f), "utf8"), /href="chrome:\/\/zotero-bridge\/content\/export-window\.css"/, f);
	}
	assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8"), /gemini/i);
	for (let name of fs.readdirSync(dir).filter(n => /\.(js|xhtml|css)$/.test(n))) {
		let text = fs.readFileSync(path.join(dir, name), "utf8");
		if (name === "features.js") {
			text = text.replace(/const V12_SWITCHES = \[[\s\S]*?\]\.map/, "");
			text = text.replace(/conceptsAI and geminiExport live on here only/, "");
		}
		if (name === "setup.js") text = text.replace(/"feature\.(conceptsAI|geminiExport)"/g, "");
		for (let needle of ["gemini-export.js", "synthesizeFromMenu", "\"conceptsAI\"", "\"geminiExport\"", "geminiExport", "conceptsAI"]) {
			assert.ok(!text.includes(needle), `${name} still mentions ${needle}`);
		}
	}
});

// ---------- l10n: both FTL files, the catalog and the settings pane agree ----------

/** Messages by ID: the value, or for a message without one its continuation lines (select expressions). */
function ftlMessages(locale) {
	let text = fs.readFileSync(path.join(ROOT, "locale", locale, "zotero-bridge.ftl"), "utf8");
	let messages = new Map();
	let current = null;
	let hasValue = false;
	for (let line of text.split("\n")) {
		let m = /^([a-z][a-z0-9-]*)\s*=\s*(.*)$/.exec(line);
		if (m) {
			current = m[1];
			hasValue = m[2].trim() !== "";
			messages.set(current, m[2]);
		}
		else if (current && /^\s+\S/.test(line)) {
			if (hasValue && /^\s+\./.test(line)) continue;
			messages.set(current, (messages.get(current) + "\n" + line).trim());
		}
		else {
			current = null;
		}
	}
	return messages;
}

test("both FTL files define the same messages", () => {
	let zh = ftlMessages("zh-TW");
	let en = ftlMessages("en-US");
	assert.deepEqual([...zh.keys()].sort(), [...en.keys()].sort());
	for (let [id, text] of [...zh, ...en]) assert.ok(text.trim(), `${id} is empty`);
	for (let id of zh.keys()) assert.doesNotMatch(id, /gemini|concepts-ai/, `${id}: a removed feature's message`);
});

test("0.44.0: every message stage B needs exists in both languages, with the zh-TW text of the design", () => {
	let zh = ftlMessages("zh-TW");
	let en = ftlMessages("en-US");
	let ids = [
		...["question", "search", "inbox", "screen", "read", "write"].map(s => `zotero-bridge-stage-${s}`),
		"zotero-bridge-feature-group-base",
		...F.IDENTITY_ORDER.flatMap(n => [`zotero-bridge-identity-${n}`, `zotero-bridge-identity-${n}-desc`]),
		...["default-tag", "group", "intro", "current", "current-diff", "applied", "applied-off", "reset", "summary-title"].map(s => `zotero-bridge-identity-${s}`),
		"zotero-bridge-features-advanced", "zotero-bridge-feature-tag-optional", "zotero-bridge-toolbar-more",
		...["search", "chase", "inbox", "ai-notes", "appraise", "progress"].map(b => `zotero-bridge-bundle-${b}`),
		"zotero-bridge-feature-planet-map", "zotero-bridge-feature-planet-map-desc", "zotero-bridge-feature-weekly-quests", "zotero-bridge-feature-weekly-quests-desc",
		"zotero-bridge-synonyms-heading", "zotero-bridge-synonyms-intro",
		"zotero-bridge-setup-step-identity", "zotero-bridge-setup-step-count-of",
		...["title", "lead", "hint", "saved", "will-on", "will-off"].map(s => `zotero-bridge-setup-identity-${s}`),
		"zotero-bridge-setup-start-now", "zotero-bridge-setup-continue", "zotero-bridge-setup-summary-identity", "zotero-bridge-setup-done-toolbar-stages",
		"zotero-bridge-setup-done-no-notes", "zotero-bridge-setup-done-connect",
		...["title", "lead", "switches", "same", "removed", "apply", "keep", "saved"].map(s => `zotero-bridge-setup-upgrade-${s}`),
	];
	for (let id of ids) {
		assert.ok(zh.has(id), `zh-TW lacks ${id}`);
		assert.ok(en.has(id), `en-US lacks ${id}`);
	}
	let text = fs.readFileSync(path.join(ROOT, "locale", "zh-TW", "zotero-bridge.ftl"), "utf8");
	// Stage captions are menu captions (.label) and pane headings (value), identical
	for (let g of F.GROUPS.slice(0, 6)) assert.match(text, new RegExp(`^${g.l10n} = ${g.label}\\n    \\.label = ${g.label}$`, "m"));
	for (let [id, want] of [
		["zotero-bridge-feature-group-base", "介面"],
		["zotero-bridge-identity-default-tag", "預設"],
		["zotero-bridge-feature-tag-optional", "選用"],
		["zotero-bridge-synonyms-heading", "同義詞表"],
		["zotero-bridge-setup-step-identity", "身分"],
		["zotero-bridge-setup-start-now", "開始使用"],
		["zotero-bridge-setup-continue", "套用，再接上筆記工具和 AI（約 3 分鐘）"],
		["zotero-bridge-setup-identity-will-on", "會打開：{ $list }"],
		["zotero-bridge-setup-identity-will-off", "會關掉：{ $list }（筆記和資料都保留，之後可以再打開）"],
		["zotero-bridge-setup-step-count-of", "第 { $count } 步，共 { $total } 步"],
		["zotero-bridge-features-advanced", "進階：逐項開關（{ $count } 項）"],
		["zotero-bridge-setup-upgrade-keep", "維持現在的樣子"],
		["zotero-bridge-setup-upgrade-apply", "套用"],
	]) assert.equal(zh.get(id), want, id);
	for (let b of ["search", "chase", "inbox", "ai-notes", "appraise", "progress"]) assert.match(text, new RegExp(`^zotero-bridge-bundle-${b} =\\n    \\.label = `, "m"));
	assert.match(text, /^zotero-bridge-toolbar-more =\n {4}\.label = 更多…$/m);
	// The select messages cover every identity
	for (let id of ["zotero-bridge-identity-current", "zotero-bridge-identity-current-diff", "zotero-bridge-identity-applied"]) {
		for (let n of F.IDENTITY_ORDER) {
			assert.match(zh.get(id), new RegExp(`\\[${n}\\].*${F.IDENTITIES[n].label}`), `${id} ${n}`);
			assert.match(en.get(id), new RegExp(`\\[${n}\\]`), `${id} ${n} (en-US)`);
		}
	}
});

test("every l10n ID used by the feature catalog and the settings pane exists, and zh-TW matches the fallback text", () => {
	let zh = ftlMessages("zh-TW");
	let en = ftlMessages("en-US");
	let ids = new Set();
	for (let f of F.FEATURES) {
		ids.add(f.l10n.name);
		ids.add(f.l10n.desc);
		assert.equal(zh.get(f.l10n.name), f.label, f.l10n.name);
		assert.equal(zh.get(f.l10n.desc), f.desc, f.l10n.desc);
	}
	for (let g of F.GROUPS) {
		ids.add(g.l10n);
		assert.equal(zh.get(g.l10n), g.label);
	}
	for (let [name, i] of Object.entries(F.IDENTITIES)) {
		assert.equal(i.l10n, `zotero-bridge-identity-${name}`);
		assert.equal(zh.get(i.l10n), `${i.icon} ${i.label}`);
		assert.equal(zh.get(i.l10n + "-desc"), i.desc);
	}
	let pane = fs.readFileSync(path.join(ROOT, "content", "preferences.js"), "utf8")
		+ fs.readFileSync(path.join(ROOT, "content", "preferences.xhtml"), "utf8");
	for (let m of pane.matchAll(/"(zotero-bridge-[a-z0-9-]+)"/g)) ids.add(m[1]);
	for (let m of pane.matchAll(/data-l10n-id="([^"]+)"/g)) ids.add(m[1]);
	ids.delete("zotero-bridge-prefs");
	for (let id of ids) {
		assert.ok(zh.has(id), `zh-TW lacks ${id}`);
		assert.ok(en.has(id), `en-US lacks ${id}`);
	}
	// The 0.44.0 preset messages are gone
	for (let id of zh.keys()) assert.doesNotMatch(id, /^zotero-bridge-preset-/, id);
	for (let id of new Set(F.FEATURES.flatMap(f => f.requires))) {
		assert.match(zh.get("zotero-bridge-feature-requires"), new RegExp(`\\[${id}\\] 要先打開「${F.get(id).label}」`));
		assert.match(en.get("zotero-bridge-feature-requires"), new RegExp(`\\[${id}\\]`));
	}
	// The settings pane's 功能 lead and 同義詞表 heading use the new messages with their zh-TW text
	let xhtml = fs.readFileSync(path.join(ROOT, "content", "preferences.xhtml"), "utf8");
	assert.match(xhtml, new RegExp(`data-l10n-id="zotero-bridge-identity-intro">${zh.get("zotero-bridge-identity-intro")}<`));
	assert.match(xhtml, new RegExp(`data-l10n-id="zotero-bridge-synonyms-intro">${zh.get("zotero-bridge-synonyms-intro")}<`));
});

test("1.0.0: every new message of the design (§7.1, all parts) exists in both languages, zh-TW as the design writes it", () => {
	let zh = ftlMessages("zh-TW");
	let en = ftlMessages("en-US");
	let want = {
		"zotero-bridge-cmd-project": "研究專案頁…",
		"zotero-bridge-palette-group-project": "研究專案",
		"zotero-bridge-feature-project-page": "研究專案頁",
		"zotero-bridge-feature-project-page-desc": F.get("projectPage").desc,
		"zotero-bridge-feature-dashboard": "主題頁與研究儀表板",
		"zotero-bridge-feature-dashboard-desc": F.get("dashboard").desc,
		"zotero-bridge-setup-notes-folder": "沒有 Obsidian：一般資料夾",
		"zotero-bridge-setup-notes-folder-desc": "筆記存成 Markdown 檔，放在電腦裡的一個資料夾。之後裝了 Obsidian，把這個資料夾當 vault 開啟就好。",
		"zotero-bridge-setup-folder-label": "資料夾",
		"zotero-bridge-setup-folder-choose": "選擇…",
		"zotero-bridge-setup-folder-hint": "預設放在「文件」裡的「ZotMax 筆記」；資料夾不存在會自動建立。",
		"zotero-bridge-setup-try-open-file": "開啟筆記檔",
		"zotero-bridge-setup-try-wrote-folder": "已寫入：{ $name }",
		"zotero-bridge-setup-summary-notes-folder": "筆記：一般資料夾（{ $path }）",
		"zotero-bridge-setup-summary-notes-zotero": "筆記：只在 Zotero（AI 筆記是條目底下的子筆記）",
		"zotero-bridge-setup-done-project": "研究專案頁：在左側分類上按右鍵 → ZotMax →「研究專案頁…」（或工具列 ZotMax 按鈕的「研究專案頁…」），看六個階段走到哪裡、下一步做什麼。",
		"zotero-bridge-section-obsidian": "筆記資料夾",
	};
	let text = fs.readFileSync(path.join(ROOT, "locale", "zh-TW", "zotero-bridge.ftl"), "utf8");
	for (let [id, value] of Object.entries(want)) {
		assert.ok(en.has(id), `en-US lacks ${id}`);
		if (id === "zotero-bridge-cmd-project") assert.match(text, /^zotero-bridge-cmd-project =\n {4}\.label = 研究專案頁…$/m);
		else assert.equal(zh.get(id), value, id);
	}
	assert.equal(C.PROJECT.label, "研究專案頁…");
	assert.equal(C.PROJECT.l10n, "zotero-bridge-cmd-project");
	for (let id of ["zotero-bridge-setup-try-wrote-folder"]) assert.match(en.get(id), /\{ \$name \}/);
	assert.match(en.get("zotero-bridge-setup-summary-notes-folder"), /\{ \$path \}/);
});
