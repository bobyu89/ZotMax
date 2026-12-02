// Feature switches and presets (content/features.js): the catalog, presets, 自訂 detection, the
// one-time migration, menu gating, and that prefs.js and both FTL files agree with the catalog.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const F = require("../content/features.js");

// A prefs store like Zotero.Prefs for keys under extensions.zotero-bridge. (undefined = no value)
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

test.afterEach(() => F.setStore(null));

test("catalog: unique IDs, known groups and requirements, both presets on every feature", () => {
	let ids = F.FEATURES.map(f => f.id);
	assert.equal(new Set(ids).size, ids.length);
	assert.equal(new Set(F.FEATURES.map(f => f.pref)).size, ids.length, "one pref per feature");
	let groups = F.GROUPS.map(g => g.id);
	for (let f of F.FEATURES) {
		assert.ok(groups.includes(f.group), `${f.id}: group ${f.group}`);
		assert.equal(typeof f.presets.guided, "boolean", f.id);
		assert.equal(typeof f.presets.advanced, "boolean", f.id);
		assert.ok(f.label && f.desc, f.id);
		for (let r of f.requires) assert.ok(ids.includes(r), `${f.id} requires unknown ${r}`);
		assert.match(f.l10n.name, /^zotero-bridge-feature-[a-z0-9-]+$/);
		assert.equal(f.l10n.desc, f.l10n.name + "-desc");
	}
	assert.ok(F.GROUPS.every(g => F.FEATURES.some(f => f.group === g.id)), "no empty group");
});

test("presets: 研究生引導 leaves finding literature and writing to the user; 進階 turns everything on", () => {
	let offInGuided = F.FEATURES.filter(f => !f.presets.guided).map(f => f.id).sort();
	assert.deepEqual(offInGuided, ["aiBatch", "aiHighlights", "appraisalCoach", "citationChase", "classifyAI", "conceptsAI", "geminiExport", "progressReport", "pubmedWatch", "reviewDraft", "statsExplainer", "synthesis", "topicBot"]);
	assert.ok(F.FEATURES.every(f => f.presets.advanced), "advanced: all on");
	// The features that help the user do it themselves stay on
	for (let id of ["sync", "aiNotes", "status", "apaZh", "dashboard", "concepts", "autoClassify", "toolbarButton", "bibliography", "screening", "searchLinks", "appraisalForm", "annotationImages", "fullTextMarkdown"]) {
		assert.equal(F.get(id).presets.guided, true, id);
	}
	// Every AI feature is marked, and so is every feature that goes online on its own
	for (let id of ["aiNotes", "aiBatch", "synthesis", "reviewDraft", "conceptsAI", "classifyAI", "aiHighlights", "appraisalCoach", "statsExplainer"]) {
		assert.equal(F.get(id).usesAI, true, id);
		assert.equal(F.get(id).usesNetwork, true, id);
	}
	for (let id of ["pubmedWatch", "citationChase", "topicBot", "searchLinks", "sync"]) assert.equal(F.get(id).usesNetwork, true, id);
	// The topic bot calls no AI
	assert.equal(F.get("topicBot").usesAI, undefined);
	// The progress report itself uses no AI; only its optional summary does (its own tick-box, with a cost confirm)
	assert.equal(F.get("progressReport").usesAI, undefined, "progress report without AI");
	assert.equal(F.get("progressReport").usesNetwork, true, "it can write a Notion page");
	assert.equal(F.get("dashboard").usesAI, undefined);
	assert.equal(F.get("concepts").usesAI, undefined, "concept cards without AI");
	// 文獻自動分類 itself calls no AI and goes nowhere; its AI topic dimension is a switch of its own
	assert.equal(F.get("autoClassify").usesAI, undefined);
	assert.equal(F.get("autoClassify").usesNetwork, undefined);
	assert.equal(F.get("autoClassify").group, "organize");
	assert.equal(F.get("classifyAI").group, "ai");
	assert.deepEqual(F.get("classifyAI").requires, ["autoClassify", "aiNotes"]);
	// The toolbar button: plain UI, in 整理與同步, on in both presets
	assert.equal(F.get("toolbarButton").group, "organize");
	assert.equal(F.get("toolbarButton").usesAI, undefined);
	assert.equal(F.get("toolbarButton").usesNetwork, undefined);
	assert.deepEqual(F.get("toolbarButton").requires, []);
	assert.equal(F.get("fullTextMarkdown").usesAI, undefined, "the full-text note needs no AI");
	assert.deepEqual(F.get("fullTextMarkdown").requires, ["sync"]);
	assert.deepEqual(F.get("aiHighlights").requires, ["aiNotes"], "AI key sentences come with the AI note");
	// 評讀陪練: an AI feature (grouped with the other AI switches), on top of the form and the AI service
	assert.equal(F.get("appraisalCoach").group, "ai");
	assert.deepEqual(F.get("appraisalCoach").requires, ["appraisalForm", "aiNotes"]);
});

test("reused enable prefs stay the single source of truth", () => {
	let reused = Object.fromEntries(F.FEATURES.filter(f => f.reused).map(f => [f.id, f.pref]));
	assert.deepEqual(reused, {
		status: "status.enabled", apaZh: "apaZh.enabled", annotationImages: "images.export", aiNotes: "llm.enabled", aiBatch: "llm.batchAPI",
	});
	for (let f of F.FEATURES.filter(x => !x.reused)) assert.equal(f.pref, `feature.${f.id}`);
});

test("prefs.js defaults are the 研究生引導 values, and the migration marker starts at 0", () => {
	let text = fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8");
	let defaults = {};
	for (let m of text.matchAll(/^pref\("extensions\.zotero-bridge\.([^"]+)",\s*(.+)\);$/gm)) defaults[m[1]] = JSON.parse(m[2]);
	for (let f of F.FEATURES) assert.equal(defaults[f.pref], f.presets.guided, `${f.pref} default`);
	assert.equal(defaults[F.MIGRATION_PREF], 0);
});

test("isEnabled: unset prefs fall back to guided; requirements switch dependants off", () => {
	store();
	assert.equal(F.isEnabled("sync"), true);
	assert.equal(F.isEnabled("synthesis"), false);
	assert.equal(F.isEnabled("aiNotes"), true);
	let s = store({ "llm.batchAPI": true });
	assert.equal(F.isEnabled("aiBatch"), true);
	s.set("feature.sync", false);
	assert.equal(F.rawValue("aiNotes"), true, "its own switch is still on");
	assert.equal(F.isEnabled("aiNotes"), false, "but AI notes need the sync");
	assert.equal(F.isEnabled("aiBatch"), false, "and the batch API needs AI notes");
	s.set("feature.conceptsAI", true);
	s.set("feature.concepts", false);
	assert.equal(F.isEnabled("conceptsAI"), false);
	// AI 主題分類 needs both 文獻自動分類 and AI 文獻筆記 (and so the sync)
	s = store({ "feature.classifyAI": true });
	assert.equal(F.isEnabled("classifyAI"), true);
	s.set("feature.autoClassify", false);
	assert.equal(F.isEnabled("classifyAI"), false);
	s.set("feature.autoClassify", true);
	s.set("llm.enabled", false);
	assert.equal(F.isEnabled("classifyAI"), false);
	// Non-boolean junk counts as unset
	store({ "feature.synthesis": "yes" });
	assert.equal(F.isEnabled("synthesis"), false);
	assert.throws(() => F.isEnabled("nope"), /Unknown feature/);
});

test("applyPreset, currentPreset (自訂 when mixed) and restore for undo", () => {
	let s = store();
	assert.equal(F.currentPreset(), "guided", "a fresh profile");
	let before = F.applyPreset("advanced");
	assert.equal(F.currentPreset(), "advanced");
	assert.ok(F.FEATURES.every(f => F.isEnabled(f.id)));
	assert.equal(s.data["llm.batchAPI"], true, "reused prefs are written too");
	assert.equal(before.synthesis, false);
	F.setEnabled("synthesis", false);
	assert.equal(F.currentPreset(), "custom");
	F.restore(before);
	assert.equal(F.currentPreset(), "guided");
	// Applying only writes what changes
	s.writes.length = 0;
	F.applyPreset("guided");
	assert.deepEqual(s.writes, []);
	assert.equal(F.presetOf(Object.fromEntries(F.FEATURES.map(f => [f.id, f.presets.advanced]))), "advanced");
	assert.throws(() => F.applyPreset("custom"), /Unknown preset/);
});

test("migrate: a fresh profile stays guided; earlier use turns the new switches on once, reused prefs keep the user's values", () => {
	// Fresh install
	let s = store();
	assert.deepEqual(F.migrate(), { preset: "guided", evidence: [], steps: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], added: F.FEATURES.filter(f => f.since === 12).map(f => f.id), newSwitches: false });
	assert.equal(s.data[F.MIGRATION_PREF], F.MIGRATION_VERSION);
	assert.equal(F.currentPreset(), "guided");
	assert.equal(F.migrate(), null, "runs once");

	// An install from before the switches: a vault and AI usage, the batch API never turned on
	s = store({ "obsidian.vaultPath": "/vault", "usage.ledger": '{"2026-09":{}}', "llm.enabled": false });
	let result = F.migrate();
	assert.equal(result.preset, "advanced");
	assert.deepEqual(result.evidence, ["obsidian.vaultPath", "usage.ledger"]);
	for (let f of F.FEATURES.filter(x => !x.reused)) assert.equal(s.data[f.pref], true, f.pref);
	assert.equal(s.data["llm.enabled"], false, "the user's own choice is kept");
	assert.equal(s.data["llm.batchAPI"], true, "the batch API, never set by the user, is turned on");
	assert.equal(F.isEnabled("synthesis"), true);
	assert.equal(F.isEnabled("pubmedWatch"), true);
	assert.equal(F.currentPreset(), "custom", "AI notes stay off as the user set them");

	// Same install with every pref at its default: lands on a clean 進階
	s = store({ "obsidian.vaultPath": "/vault" });
	assert.equal(F.migrate().preset, "advanced");
	assert.equal(F.currentPreset(), "advanced");

	// The user turned the batch API off themselves: kept off
	s = store({ "obsidian.vaultPath": "/vault", "llm.batchAPI": false });
	s.hasUserValue = key => key in s.data;
	F.migrate();
	assert.equal(s.data["llm.batchAPI"], false, "an explicit choice is kept");
	assert.equal(F.currentPreset(), "custom");

	// Later: the user picks 研究生引導; a restart must not undo it
	F.applyPreset("guided");
	assert.equal(F.migrate(), null);
	assert.equal(F.currentPreset(), "guided");

	// Other evidence; empty defaults are not evidence
	for (let [key, value] of [["notion.database", "https://notion.so/x"], ["routing.rules", '[{"name":"a"}]'],
		["pubmedWatch.watches", '[{"query":"falls"}]'], ["batch.pending", "{}"], ["batch.ai", '{"batches":[]}']]) {
		store({ [key]: value });
		assert.equal(F.migrate().preset, "advanced", key);
	}
	store({ "obsidian.vaultPath": " ", "usage.ledger": "{}", "routing.rules": "[]", "pubmedWatch.watches": "[]", "batch.pending": "" });
	assert.equal(F.migrate().preset, "guided");
});

test("migrate to version 2: profiles already on 進階 get the new switches on, others keep the defaults", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	// One version-2 step for every switch v0.10.0 adds
	let added = F.FEATURES.filter(f => f.since === 2).map(f => f.id).sort();
	assert.deepEqual(added, ["aiHighlights", "autoClassify", "classifyAI", "fullTextMarkdown", "toolbarButton"]);
	assert.ok(F.FEATURES.filter(f => !added.includes(f.id)).every(f => [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].includes(f.since)));
	let v1Advanced = () => {
		let values = { "features.version": 1, "obsidian.vaultPath": "/vault" };
		for (let f of F.FEATURES.filter(x => x.since === 1)) values[f.pref] = f.presets.advanced;
		return values;
	};

	// On 進階 since version 1: lands on a clean 進階 again
	let s = store(v1Advanced());
	assert.equal(F.currentPreset(), "custom", "AI 主題分類 is still at its default before the migration");
	let result = F.migrate();
	assert.equal(result.preset, "advanced");
	assert.deepEqual(result.steps, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.deepEqual(result.added.sort(), ["topicWizard"], "the last step's switches");
	assert.equal(s.data["feature.aiHighlights"], true);
	assert.equal(s.data["feature.classifyAI"], true);
	assert.equal(s.data["feature.autoClassify"], true);
	assert.equal(s.data["feature.toolbarButton"], true, "written, so a later default change can't hide it");
	assert.equal(s.data[F.MIGRATION_PREF], F.MIGRATION_VERSION);
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(F.migrate(), null, "runs once");

	// 研究生引導 since version 1: the defaults (AI 主題分類 off), nothing written but the marker
	s = store({ "features.version": 1, "obsidian.vaultPath": "/vault" });
	s.writes.length = 0;
	result = F.migrate();
	assert.equal(result.preset, "guided");
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF], "steps 2 to 12");
	assert.equal(F.isEnabled("classifyAI"), false);
	assert.equal(F.isEnabled("autoClassify"), true);
	assert.equal(F.isEnabled("toolbarButton"), true, "the toolbar button is on by default");
	assert.equal(F.currentPreset(), "guided", "the new switches at their defaults keep 研究生引導");

	// 自訂 (one earlier switch away from 進階): defaults, still 自訂
	let custom = v1Advanced();
	custom["feature.synthesis"] = false;
	s = store(custom);
	result = F.migrate();
	assert.equal(result.preset, "custom");
	assert.equal(s.data["feature.classifyAI"], undefined);
	assert.equal(F.isEnabled("classifyAI"), false);
	assert.equal(s.data["feature.toolbarButton"], undefined);
	assert.equal(F.isEnabled("toolbarButton"), true);

	// A switch the user already set by hand is kept
	let preset = Object.assign(v1Advanced(), { "feature.classifyAI": false, "feature.toolbarButton": false });
	s = store(preset);
	s.hasUserValue = key => key in s.data;
	F.migrate();
	assert.equal(s.data["feature.classifyAI"], false);
	assert.equal(s.data["feature.toolbarButton"], false, "a hidden toolbar button stays hidden");

	// A profile from before the switches (version 0) follows the earlier evidence logic for all switches
	s = store({ "obsidian.vaultPath": "/vault" });
	assert.equal(F.migrate().preset, "advanced");
	assert.equal(s.data["feature.classifyAI"], true);
	assert.equal(s.data["feature.toolbarButton"], true);
	assert.equal(F.currentPreset(), "advanced");
	s = store();
	assert.equal(F.migrate().preset, "guided");
	assert.equal(F.isEnabled("classifyAI"), false);
	assert.equal(F.isEnabled("toolbarButton"), true);
	assert.equal(s.data[F.MIGRATION_PREF], F.MIGRATION_VERSION);
});

test("migrate step 2: a 進階 profile gets 全文筆記 and AI 標重點 at their advanced values; others keep the guided defaults", () => {
	assert.deepEqual(F.MIGRATIONS.map(m => m.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "one entry per step, in order");
	let newOnes = F.FEATURES.filter(f => f.since === 2).map(f => f.id);
	assert.deepEqual(newOnes.sort(), ["aiHighlights", "autoClassify", "classifyAI", "fullTextMarkdown", "toolbarButton"]);
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(f => f.since === 1).map(f => [f.pref, f.presets.advanced]));

	// Migrated to 進階 by version 1 (everything from then on), AI 標重點 still at its default
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 1 }, advancedBefore));
	let result = F.migrate();
	assert.deepEqual(result.steps, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "only the new steps run");
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.aiHighlights"], true);
	assert.equal(F.isEnabled("fullTextMarkdown"), true);
	assert.equal(result.preset, "advanced");
	assert.equal(F.currentPreset(), "advanced", "still 進階 with the new switches");
	assert.equal(s.data[F.MIGRATION_PREF], F.MIGRATION_VERSION);
	assert.equal(F.migrate(), null, "runs once");

	// A 研究生引導 profile at version 1: the new switches keep their guided values
	s = store({ [F.MIGRATION_PREF]: 1 });
	result = F.migrate();
	assert.equal(result.newSwitches, false);
	assert.equal(s.data["feature.aiHighlights"], undefined, "nothing written");
	assert.equal(F.currentPreset(), "guided");

	// A custom profile (one switch off) is left alone
	s = store(Object.assign({ [F.MIGRATION_PREF]: 1 }, advancedBefore, { "feature.synthesis": false }));
	assert.equal(F.migrate().newSwitches, false);
	assert.equal(F.isEnabled("aiHighlights"), false);

	// 進階, but the user already turned AI 標重點 off themselves: kept off
	s = store(Object.assign({ [F.MIGRATION_PREF]: 1 }, advancedBefore, { "feature.aiHighlights": false }));
	s.hasUserValue = key => key in s.data;
	// Step 2 still moves it along; step 3 then finds a 自訂 profile (AI 標重點 off) and leaves 評讀陪練 alone
	assert.equal(F.migrate().newSwitches, false);
	assert.equal(s.data["feature.aiHighlights"], false);
	assert.equal(s.data["feature.appraisalCoach"], undefined);
});

test("migrate step 3: a 進階 profile gets 評讀陪練 at its advanced value unless the user set it; others keep the guided default", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	assert.deepEqual(F.FEATURES.filter(f => f.since === 3).map(f => f.id), ["appraisalCoach", "statsExplainer"]);
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(f => f.since < 3).map(f => [f.pref, f.presets.advanced]));

	// 進階 at version 2: only step 3 runs, and the profile stays 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 2 }, advancedBefore));
	assert.equal(F.currentPreset(), "custom", "評讀陪練 is still at its guided default");
	let result = F.migrate();
	assert.deepEqual(result.steps, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.deepEqual(result.added, ["topicWizard"], "the last step's switches");
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.appraisalCoach"], true, "written, so a later default change can't switch it off");
	assert.equal(F.isEnabled("appraisalCoach"), true);
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(s.data[F.MIGRATION_PREF], F.MIGRATION_VERSION);
	assert.equal(F.migrate(), null, "runs once");

	// 研究生引導 at version 2: nothing but the markers (steps 3 to 7); 評讀陪練 stays off
	s = store({ [F.MIGRATION_PREF]: 2 });
	s.writes.length = 0;
	result = F.migrate();
	assert.equal(result.newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF]);
	assert.equal(F.isEnabled("appraisalCoach"), false);
	assert.equal(F.currentPreset(), "guided");

	// 自訂 at version 2 (one switch off): left alone
	s = store(Object.assign({ [F.MIGRATION_PREF]: 2 }, advancedBefore, { "feature.synthesis": false }));
	assert.equal(F.migrate().newSwitches, false);
	assert.equal(s.data["feature.appraisalCoach"], undefined);
	assert.equal(F.isEnabled("appraisalCoach"), false);

	// 進階, but the user already set 評讀陪練 off: kept off (step 3 moved it along; step 4 then finds 自訂)
	s = store(Object.assign({ [F.MIGRATION_PREF]: 2 }, advancedBefore, { "feature.appraisalCoach": false }));
	s.hasUserValue = key => key in s.data;
	assert.equal(F.migrate().newSwitches, false);
	assert.equal(s.data["feature.appraisalCoach"], false);

	// Off while the form or the AI service is off, whatever its own switch says
	s = store(Object.assign({}, advancedBefore, { "feature.appraisalCoach": true, "feature.appraisalForm": false }));
	assert.equal(F.isEnabled("appraisalCoach"), false);
	s = store(Object.assign({}, advancedBefore, { "feature.appraisalCoach": true, "llm.enabled": false }));
	assert.equal(F.isEnabled("appraisalCoach"), false);
});

test("migrate step 3: 讀懂統計 follows a 進階 profile, stays off in 研究生引導 and 自訂", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	let added = F.FEATURES.filter(f => f.since === 3).map(f => f.id);
	assert.ok(added.includes("statsExplainer"));
	let f = F.get("statsExplainer");
	assert.equal(f.group, "ai");
	assert.equal(f.pref, "feature.statsExplainer");
	assert.deepEqual(f.presets, { guided: false, advanced: true });
	assert.deepEqual(f.requires, ["aiNotes"], "the API key and provider of AI 文獻筆記");
	assert.equal(f.usesAI, true);
	assert.equal(f.usesNetwork, true);
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(x => x.since < 3).map(x => [x.pref, x.presets.advanced]));

	// 進階 at version 2: the new switches on, still 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 2 }, advancedBefore));
	let result = F.migrate();
	assert.deepEqual(result.steps, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.statsExplainer"], true);
	assert.equal(F.isEnabled("statsExplainer"), true);
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(F.migrate(), null, "runs once");

	// 研究生引導 at version 2: off, nothing written but the markers
	s = store({ [F.MIGRATION_PREF]: 2 });
	assert.equal(F.migrate().newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF]);
	assert.equal(F.isEnabled("statsExplainer"), false);
	assert.equal(F.currentPreset(), "guided");

	// 自訂: left alone
	s = store(Object.assign({ [F.MIGRATION_PREF]: 2 }, advancedBefore, { "feature.synthesis": false }));
	assert.equal(F.migrate().newSwitches, false);
	assert.equal(s.data["feature.statsExplainer"], undefined);

	// The user set it already: kept (step 4 then finds 自訂)
	s = store(Object.assign({ [F.MIGRATION_PREF]: 2 }, advancedBefore, { "feature.statsExplainer": false }));
	s.hasUserValue = key => key in s.data;
	assert.equal(F.migrate().newSwitches, false);
	assert.equal(s.data["feature.statsExplainer"], false);

	// Needs AI 文獻筆記 (and so the sync)
	s = store({ "feature.statsExplainer": true });
	assert.equal(F.isEnabled("statsExplainer"), true);
	s.set("llm.enabled", false);
	assert.equal(F.isEnabled("statsExplainer"), false);
});

test("migrate step 4: 中文文獻補強 is on in both presets; a 進階 profile gets it written, others keep the default", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	assert.deepEqual(F.MIGRATIONS.map(m => m.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.deepEqual(F.FEATURES.filter(f => f.since === 4).map(f => f.id), ["zhMeta"]);
	let f = F.get("zhMeta");
	assert.equal(f.group, "organize");
	assert.equal(f.pref, "feature.zhMeta");
	assert.deepEqual(f.presets, { guided: true, advanced: true });
	assert.deepEqual(f.requires, []);
	assert.ok(!f.usesAI && !f.usesNetwork, "no AI, no network");
	assert.match(f.desc, /不連網，也不呼叫 AI/);
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(x => x.since < 4).map(x => [x.pref, x.presets.advanced]));

	// 進階 at version 3: steps 4 to 7 run, the switch is written on, still 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 3 }, advancedBefore, { "feature.geminiExport": true, "feature.topicBot": true }));
	assert.equal(F.currentPreset(), "advanced", "on by default, so 進階 before the step too");
	let result = F.migrate();
	assert.deepEqual(result.steps, [4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.zhMeta"], true, "written, so a later default change can't switch it off");
	assert.equal(s.data[F.MIGRATION_PREF], 12);
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(F.migrate(), null, "runs once");

	// 研究生引導 at version 3: only the markers are written, and the switch is on by its default
	s = store({ [F.MIGRATION_PREF]: 3 });
	s.writes.length = 0;
	result = F.migrate();
	assert.equal(result.newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF]);
	assert.equal(F.isEnabled("zhMeta"), true);
	assert.equal(F.currentPreset(), "guided");

	// 自訂 at version 3: left alone, still on by default
	s = store(Object.assign({ [F.MIGRATION_PREF]: 3 }, advancedBefore, { "feature.synthesis": false }));
	assert.equal(F.migrate().newSwitches, false);
	assert.equal(s.data["feature.zhMeta"], undefined);
	assert.equal(F.isEnabled("zhMeta"), true);

	// 進階, but the user had already turned it off: kept off (step 4 moved it along; step 5 then finds 自訂)
	s = store(Object.assign({ [F.MIGRATION_PREF]: 3 }, advancedBefore, { "feature.zhMeta": false }));
	s.hasUserValue = key => key in s.data;
	assert.deepEqual(F.migrate().steps, [4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.equal(s.data["feature.zhMeta"], false);
	assert.equal(F.isEnabled("zhMeta"), false);

	// A fresh profile: every step, guided, on
	s = store();
	assert.deepEqual(F.migrate().steps, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.equal(F.isEnabled("zhMeta"), true);
	// The preset buttons set it like any other switch
	F.setEnabled("zhMeta", false);
	assert.equal(F.currentPreset(), "custom");
	F.applyPreset("guided");
	assert.equal(F.isEnabled("zhMeta"), true);
});

test("migrate step 5: 匯出給 Gemini Notebook follows a 進階 profile, stays off in 研究生引導 and 自訂", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	assert.deepEqual(F.MIGRATIONS.map(m => m.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.deepEqual(F.FEATURES.filter(f => f.since === 5).map(f => f.id), ["geminiExport"]);
	let f = F.get("geminiExport");
	assert.equal(f.group, "ai", "it feeds an external AI tool");
	assert.equal(f.pref, "feature.geminiExport");
	assert.deepEqual(f.presets, { guided: false, advanced: true });
	assert.deepEqual(f.requires, []);
	assert.ok(!f.usesAI && !f.usesNetwork, "it only writes files: no AI, no network");
	assert.match(f.desc, /只寫入你電腦上的檔案，上傳由你自己來/);
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(x => x.since < 5).map(x => [x.pref, x.presets.advanced]));

	// 進階 at version 4: steps 5 to 7 run, the switch is written on, still 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 4 }, advancedBefore));
	assert.equal(F.currentPreset(), "custom", "the new switch is still at its guided default");
	let result = F.migrate();
	assert.deepEqual(result.steps, [5, 6, 7, 8, 9, 10, 11, 12]);
	assert.deepEqual(result.added, ["topicWizard"], "the last step's switches");
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.geminiExport"], true, "written, so a later default change can't switch it off");
	assert.equal(s.data[F.MIGRATION_PREF], 12);
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(F.migrate(), null, "runs once");

	// 研究生引導 at version 4: only the markers; off
	s = store({ [F.MIGRATION_PREF]: 4 });
	s.writes.length = 0;
	result = F.migrate();
	assert.equal(result.newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF]);
	assert.equal(F.isEnabled("geminiExport"), false);
	assert.equal(F.currentPreset(), "guided");

	// 自訂 at version 4: left alone, off
	s = store(Object.assign({ [F.MIGRATION_PREF]: 4 }, advancedBefore, { "feature.synthesis": false }));
	assert.equal(F.migrate().newSwitches, false);
	assert.equal(s.data["feature.geminiExport"], undefined);
	assert.equal(F.isEnabled("geminiExport"), false);

	// 進階, but the user already set it off: kept off (step 5 moved it along; step 6 then finds 自訂)
	s = store(Object.assign({ [F.MIGRATION_PREF]: 4 }, advancedBefore, { "feature.geminiExport": false }));
	s.hasUserValue = key => key in s.data;
	assert.deepEqual(F.migrate().steps, [5, 6, 7, 8, 9, 10, 11, 12]);
	assert.equal(s.data["feature.geminiExport"], false);

	// The presets set it like any other switch
	s = store();
	F.applyPreset("advanced");
	assert.equal(F.isEnabled("geminiExport"), true);
	F.applyPreset("guided");
	assert.equal(F.isEnabled("geminiExport"), false);
	assert.match(fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8"), /pref\("extensions\.zotero-bridge\.feature\.geminiExport", false\);/, "off by default (研究生引導)");
});

test("migrate step 6: PICO 問題卡與 PICO 表 is on in both presets; a 進階 profile gets it written, others keep the default", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	assert.deepEqual(F.MIGRATIONS.map(m => m.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.deepEqual(F.FEATURES.filter(f => f.since === 6).map(f => f.id), ["pico"]);
	let f = F.get("pico");
	assert.equal(f.group, "appraise");
	assert.equal(f.pref, "feature.pico");
	assert.deepEqual(f.presets, { guided: true, advanced: true });
	assert.deepEqual(f.requires, []);
	assert.ok(!f.usesAI && !f.usesNetwork, "no AI; only 查 MeSH goes online, through 醫學資料庫搜尋連結");
	// v0.41.0: the 檢索詞表's 查 MeSH connects to NCBI, so the desc no longer says 不連網
	assert.match(f.desc, /不呼叫 AI。$/);
	assert.doesNotMatch(f.desc, /不連網/);
	assert.match(f.desc, /檢索詞表/);
	assert.match(f.desc, /問題由你寫/);
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(x => x.since < 6).map(x => [x.pref, x.presets.advanced]));

	// 進階 at version 5: only step 6 runs, the switch is written on, still 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 5 }, advancedBefore, { "feature.topicBot": true }));
	assert.equal(F.currentPreset(), "advanced", "on by default, so 進階 before the step too");
	let result = F.migrate();
	assert.deepEqual(result.steps, [6, 7, 8, 9, 10, 11, 12]);
	assert.deepEqual(result.added, ["topicWizard"], "the last step's switches");
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.pico"], true, "written, so a later default change can't switch it off");
	assert.equal(s.data[F.MIGRATION_PREF], 12);
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(F.migrate(), null, "runs once");

	// 研究生引導 at version 5: only the marker is written, and the switch is on by its default
	s = store({ [F.MIGRATION_PREF]: 5 });
	s.writes.length = 0;
	result = F.migrate();
	assert.equal(result.newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF]);
	assert.equal(F.isEnabled("pico"), true);
	assert.equal(F.currentPreset(), "guided");

	// 自訂 at version 5: left alone, still on by default
	s = store(Object.assign({ [F.MIGRATION_PREF]: 5 }, advancedBefore, { "feature.synthesis": false }));
	assert.equal(F.migrate().newSwitches, false);
	assert.equal(s.data["feature.pico"], undefined);
	assert.equal(F.isEnabled("pico"), true);

	// 進階, but the user had already turned it off: kept off
	s = store(Object.assign({ [F.MIGRATION_PREF]: 5 }, advancedBefore, { "feature.pico": false }));
	s.hasUserValue = key => key in s.data;
	// newSwitches reports the last step (7), and with PICO off the profile is 自訂 by then
	assert.deepEqual(F.migrate().steps, [6, 7, 8, 9, 10, 11, 12]);
	assert.equal(s.data["feature.pico"], false);
	assert.equal(F.isEnabled("pico"), false);

	// The preset buttons set it like any other switch; prefs.js has it on
	s = store();
	F.setEnabled("pico", false);
	assert.equal(F.currentPreset(), "custom");
	F.applyPreset("guided");
	assert.equal(F.isEnabled("pico"), true);
	assert.match(fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8"), /pref\("extensions\.zotero-bridge\.feature\.pico", true\);/, "on by default");
});

test("migrate step 7: GRADE 證據確定性 is on in both presets; a 進階 profile gets it written, others keep the default", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	assert.deepEqual(F.FEATURES.filter(f => f.since === 7).map(f => f.id), ["grade"]);
	let f = F.get("grade");
	assert.equal(f.group, "appraise");
	assert.equal(f.pref, "feature.grade");
	assert.deepEqual(f.presets, { guided: true, advanced: true });
	assert.deepEqual(f.requires, []);
	assert.ok(!f.usesAI && !f.usesNetwork, "no AI, no network");
	assert.match(f.desc, /不連網，也不呼叫 AI/);
	assert.match(f.desc, /由你選並寫理由/);
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(x => x.since < 7).map(x => [x.pref, x.presets.advanced]));

	// 進階 at version 6: only step 7 runs, the switch is written on, still 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 6 }, advancedBefore));
	let result = F.migrate();
	assert.deepEqual(result.steps, [7, 8, 9, 10, 11, 12]);
	assert.deepEqual(result.added, ["topicWizard"], "the last step's switches");
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.grade"], true, "written, so a later default change can't switch it off");
	assert.equal(s.data[F.MIGRATION_PREF], 12);
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(F.migrate(), null, "runs once");

	// 研究生引導 at version 6: only the marker is written, and the switch is on by its default
	s = store({ [F.MIGRATION_PREF]: 6 });
	s.writes.length = 0;
	result = F.migrate();
	assert.equal(result.newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF]);
	assert.equal(F.isEnabled("grade"), true);
	assert.equal(F.currentPreset(), "guided");

	// 進階, but the user had already turned it off: kept off
	s = store(Object.assign({ [F.MIGRATION_PREF]: 6 }, advancedBefore, { "feature.grade": false }));
	s.hasUserValue = key => key in s.data;
	F.migrate();
	assert.equal(s.data["feature.grade"], false);
	assert.equal(F.isEnabled("grade"), false);
	assert.match(fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8"), /pref\("extensions\.zotero-bridge\.feature\.grade", true\);/, "on by default");
});

test("migrate step 8: 主題搜尋機器人 follows a 進階 profile, stays off in 研究生引導 and 自訂", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	assert.deepEqual(F.MIGRATIONS.map(m => m.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.deepEqual(F.FEATURES.filter(f => f.since === 8).map(f => f.id), ["topicBot"]);
	let f = F.get("topicBot");
	assert.equal(f.group, "search");
	assert.equal(f.pref, "feature.topicBot");
	assert.deepEqual(f.presets, { guided: false, advanced: true });
	assert.ok(!f.usesAI && f.usesNetwork, "online, no AI");
	assert.match(f.desc, /你勾選的才匯入。不用 AI/);
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(x => x.since < 8).map(x => [x.pref, x.presets.advanced]));

	// 進階 at version 7: steps 8 and 9 run, the switch is written on, still 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 7 }, advancedBefore));
	assert.equal(F.currentPreset(), "custom", "the new switch is still at its guided default");
	let result = F.migrate();
	assert.deepEqual(result.steps, [8, 9, 10, 11, 12]);
	assert.deepEqual(result.added, ["topicWizard"], "the last step's switches");
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.topicBot"], true);
	assert.equal(F.currentPreset(), "advanced");

	// 研究生引導 at version 7: off, only the marker written
	s = store({ [F.MIGRATION_PREF]: 7 });
	s.writes.length = 0;
	assert.equal(F.migrate().newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF]);
	assert.equal(F.isEnabled("topicBot"), false);
	assert.equal(F.currentPreset(), "guided");

	// 自訂 at version 7: left alone
	s = store(Object.assign({ [F.MIGRATION_PREF]: 7 }, advancedBefore, { "feature.synthesis": false }));
	assert.equal(F.migrate().newSwitches, false);
	assert.equal(F.isEnabled("topicBot"), false);
	assert.match(fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8"), /pref\("extensions\.zotero-bridge\.feature\.topicBot", false\);/, "off by default");
});

test("migrate step 9: 檢索日誌與 PRISMA-S is on in both presets; a 進階 profile gets it written, others keep the default", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	assert.deepEqual(F.MIGRATIONS.map(m => m.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.deepEqual(F.FEATURES.filter(f => f.since === 9).map(f => f.id), ["searchLog"]);
	let f = F.get("searchLog");
	assert.equal(f.group, "search");
	assert.equal(f.pref, "feature.searchLog");
	assert.deepEqual(f.presets, { guided: true, advanced: true });
	assert.deepEqual(f.requires, []);
	assert.ok(!f.usesAI && !f.usesNetwork, "no AI, no network");
	assert.match(f.desc, /0 筆也記/);
	assert.match(f.desc, /不連網，也不呼叫 AI/);
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(x => x.since < 9).map(x => [x.pref, x.presets.advanced]));

	// 進階 at version 8: only step 9 runs, the switch is written on, still 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 8 }, advancedBefore));
	let result = F.migrate();
	assert.deepEqual(result.steps, [9, 10, 11, 12]);
	assert.deepEqual(result.added, ["topicWizard"], "the last step's switches");
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.searchLog"], true, "written, so a later default change can't switch it off");
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(F.migrate(), null, "runs once");

	// 研究生引導 at version 8: only the marker is written, and the switch is on by its default
	s = store({ [F.MIGRATION_PREF]: 8 });
	s.writes.length = 0;
	assert.equal(F.migrate().newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF]);
	assert.equal(F.isEnabled("searchLog"), true);
	assert.equal(F.currentPreset(), "guided");

	// 進階, but the user had already turned it off: kept off
	s = store(Object.assign({ [F.MIGRATION_PREF]: 8 }, advancedBefore, { "feature.searchLog": false }));
	s.hasUserValue = key => key in s.data;
	F.migrate();
	assert.equal(s.data["feature.searchLog"], false);
	assert.equal(F.isEnabled("searchLog"), false);
	assert.match(fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8"), /pref\("extensions\.zotero-bridge\.feature\.searchLog", true\);/, "on by default");
});

test("migrate step 10: 撤稿提醒 and 檢索驗證 are on in both presets; a 進階 profile gets them written, others keep the defaults", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	assert.deepEqual(F.MIGRATIONS.map(m => m.version), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	assert.deepEqual(F.FEATURES.filter(f => f.since === 10).map(f => f.id), ["searchValidation", "retraction"]);
	let r = F.get("retraction");
	assert.equal(r.group, "appraise");
	assert.equal(r.pref, "feature.retraction");
	assert.deepEqual(r.presets, { guided: true, advanced: true });
	assert.deepEqual(r.requires, []);
	assert.ok(!r.usesAI && !r.usesNetwork, "no AI; the data is Zotero's own");
	assert.match(r.desc, /沒有旗標不代表沒有問題/);
	assert.match(r.desc, /不刪條目、不改篩選標籤/);
	assert.equal(F.FEATURES[F.FEATURES.indexOf(r) - 1].id, "grade", "right after GRADE");
	let v = F.get("searchValidation");
	assert.equal(v.group, "search");
	assert.equal(v.pref, "feature.searchValidation");
	assert.deepEqual(v.presets, { guided: true, advanced: true });
	assert.ok(!v.usesAI && v.usesNetwork, "PubMed, no AI");
	assert.match(v.desc, /不改你的檢索式/);
	assert.equal(F.FEATURES[F.FEATURES.indexOf(v) - 1].id, "searchLog", "right after 檢索日誌");
	for (let f of [r, v]) {
		for (let word of ["查完了", "已完整", "足夠", "合格", "不及格", "紅燈", "綠燈", "不要引用", "請刪除", "已排除", "必須排除"]) {
			assert.ok(!f.desc.includes(word), `${f.id}: ${word}`);
		}
	}
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(x => x.since < 10).map(x => [x.pref, x.presets.advanced]));

	// 進階 at version 9: steps 10 and 11 run, both switches are written on, still 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 9 }, advancedBefore));
	let result = F.migrate();
	assert.deepEqual(result.steps, [10, 11, 12]);
	assert.deepEqual(result.added, ["topicWizard"], "the last step's switches");
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.retraction"], true, "written, so a later default change can't switch it off");
	assert.equal(s.data["feature.searchValidation"], true);
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(F.migrate(), null, "runs once");

	// 研究生引導 at version 9: only the marker is written, and both switches are on by their defaults
	s = store({ [F.MIGRATION_PREF]: 9 });
	s.writes.length = 0;
	assert.equal(F.migrate().newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF, F.MIGRATION_PREF]);
	assert.equal(F.isEnabled("retraction"), true);
	assert.equal(F.isEnabled("searchValidation"), true);
	assert.equal(F.currentPreset(), "guided");

	// 進階, but the user had already turned 撤稿提醒 off: kept off
	s = store(Object.assign({ [F.MIGRATION_PREF]: 9 }, advancedBefore, { "feature.retraction": false }));
	s.hasUserValue = key => key in s.data;
	F.migrate();
	assert.equal(s.data["feature.retraction"], false);
	assert.equal(s.data["feature.searchValidation"], true);
	let prefs = fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8");
	assert.match(prefs, /pref\("extensions\.zotero-bridge\.feature\.retraction", true\);/, "on by default");
	assert.match(prefs, /pref\("extensions\.zotero-bridge\.feature\.searchValidation", true\);/, "on by default");
	for (let [key, value] of [["retraction.refreshNotes", "true"], ["retraction.seen", "\"\\[\\]\""], ["searchValidation.lookupDOI", "true"],
		["citationChase.rounds", "true"], ["topicBot.guidelineTier", "true"], ["topicBot.gradeFlag", "true"], ["topicBot.expire", "false"],
		["topicBot.expireWeeks", "\"4\""], ["pico.vocab", "true"]]) {
		assert.match(prefs, new RegExp(`pref\\("extensions\\.zotero-bridge\\.${key.replace(".", "\\.")}", ${value}\\);`), key);
	}
});

test("migrate step 11: 指導教授會議, 草稿綜整健檢 and 缺口論證卡 are on in both presets; a 進階 profile gets them written, others keep the defaults", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	assert.deepEqual(F.FEATURES.filter(f => f.since === 11).map(f => f.id), ["advisorMeeting", "draftCheck", "gapCards"]);
	let ids = F.FEATURES.map(f => f.id);
	assert.deepEqual(ids.slice(ids.indexOf("progressReport"), ids.indexOf("progressReport") + 4), ["progressReport", "advisorMeeting", "draftCheck", "gapCards"], "right after 進度報告");
	for (let f of F.FEATURES.filter(x => x.since === 11)) {
		assert.equal(f.group, "ai", f.id);
		assert.equal(f.pref, `feature.${f.id}`);
		assert.deepEqual(f.presets, { guided: true, advanced: true });
		assert.ok(!f.usesAI, `${f.id}: no AI`);
		assert.match(f.desc, /不呼叫 AI/);
		for (let word of ["你不懂", "錯誤", "答錯", "做錯", "不及格", "不合格", "分數", "確定是缺口", "值得做"]) assert.ok(!f.desc.includes(word), `${f.id}: ${word}`);
	}
	assert.ok(!F.get("advisorMeeting").usesNetwork && !F.get("draftCheck").usesNetwork);
	assert.ok(F.get("gapCards").usesNetwork, "the PubMed count");
	assert.deepEqual(F.get("gapCards").requires, ["dashboard"]);
	assert.deepEqual(F.get("advisorMeeting").requires, []);
	assert.equal(F.get("advisorMeeting").label, "指導教授會議");
	assert.equal(F.get("draftCheck").label, "草稿綜整健檢");
	assert.equal(F.get("gapCards").label, "缺口論證卡");
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(x => x.since < 11).map(x => [x.pref, x.presets.advanced]));

	// 進階 at version 10: steps 11 and 12 run, the three switches are written on, still 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 10 }, advancedBefore));
	let result = F.migrate();
	assert.deepEqual(result.steps, [11, 12]);
	assert.deepEqual(result.added, ["topicWizard"], "the last step's switches");
	assert.equal(result.newSwitches, true);
	for (let id of ["advisorMeeting", "draftCheck", "gapCards"]) assert.equal(s.data[`feature.${id}`], true, id);
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(F.migrate(), null, "runs once");

	// 研究生引導 at version 10: only the marker is written; all three on by their defaults (gapCards needs the dashboard, on too)
	s = store({ [F.MIGRATION_PREF]: 10 });
	s.writes.length = 0;
	assert.equal(F.migrate().newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF, F.MIGRATION_PREF]);
	for (let id of ["advisorMeeting", "draftCheck", "gapCards"]) assert.equal(F.isEnabled(id), true, id);
	assert.equal(F.currentPreset(), "guided");
	// 缺口論證卡 follows the dashboard
	F.setEnabled("dashboard", false);
	assert.equal(F.isEnabled("gapCards"), false);

	let prefs = fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8");
	for (let [key, value] of [["feature.advisorMeeting", "true"], ["feature.draftCheck", "true"], ["feature.gapCards", "true"],
		["advisor.candidates", "true"], ["advisor.unclearMin", "\"2\""], ["advisor.decisionLog", "true"], ["advisor.defenseBank", "true"],
		["advisor.todayPick", "true"], ["advisor.quoteFlags", "\"\\[\\]\""], ["draftCheck.runLength", "\"3\""], ["gapCards.pubmedCount", "true"]]) {
		assert.match(prefs, new RegExp(`pref\\("extensions\\.zotero-bridge\\.${key.replace(".", "\\.")}", ${value}\\);`), key);
	}
});

test("migrate step 12: 研究主題精靈 is on in both presets and needs the PICO card; a 進階 profile gets it written, others keep the default", () => {
	assert.equal(F.MIGRATION_VERSION, 12);
	assert.deepEqual(F.FEATURES.filter(f => f.since === 12).map(f => f.id), ["topicWizard"]);
	let ids = F.FEATURES.map(f => f.id);
	assert.equal(ids[ids.indexOf("searchValidation") + 1], "topicWizard", "the last of 找文獻");
	let f = F.get("topicWizard");
	assert.deepEqual([f.group, f.pref, f.presets, f.requires, !!f.usesNetwork, !!f.usesAI, f.label], ["search", "feature.topicWizard", { guided: true, advanced: true }, ["pico"], true, false, "研究主題精靈"]);
	assert.match(f.desc, /AI 只建議關鍵字，文獻一律來自 PubMed/);
	assert.match(f.desc, /全部預設不勾/);
	assert.match(f.desc, /只有你按「請已設定的 AI 建議」時才呼叫 AI/);
	let advancedBefore = Object.fromEntries(F.FEATURES.filter(x => x.since < 12).map(x => [x.pref, x.presets.advanced]));
	// 進階 at version 11: only step 12 runs, the switch is written on, still 進階
	let s = store(Object.assign({ [F.MIGRATION_PREF]: 11 }, advancedBefore));
	let result = F.migrate();
	assert.deepEqual(result.steps, [12]);
	assert.deepEqual(result.added, ["topicWizard"]);
	assert.equal(result.newSwitches, true);
	assert.equal(s.data["feature.topicWizard"], true);
	assert.equal(F.currentPreset(), "advanced");
	assert.equal(F.migrate(), null, "runs once");
	// 研究生引導 at version 11: only the marker; on by its default; off with the PICO card
	s = store({ [F.MIGRATION_PREF]: 11 });
	s.writes.length = 0;
	assert.equal(F.migrate().newSwitches, false);
	assert.deepEqual(s.writes, [F.MIGRATION_PREF]);
	assert.equal(F.isEnabled("topicWizard"), true);
	assert.equal(F.currentPreset(), "guided");
	F.setEnabled("pico", false);
	assert.equal(F.isEnabled("topicWizard"), false);
	let prefs = fs.readFileSync(path.join(ROOT, "prefs.js"), "utf8");
	assert.match(prefs, /pref\("extensions\.zotero-bridge\.feature\.topicWizard", true\);/);
	assert.match(prefs, /pref\("extensions\.zotero-bridge\.topicWizard\.aiNotes", true\);/);
});

test("gateMenus: hidden while off, the entry's own onShowing decides while on, registration unchanged", () => {
	store();
	let own = [];
	let menus = [
		{ menuType: "menuitem", l10nID: "a", onCommand: () => {} },
		{ menuType: "menuitem", l10nID: "b", onShowing: (ev, ctx) => { own.push("b"); ctx.setVisible(ctx.flag); } },
	];
	let gated = F.gateMenus("synthesis", menus);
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
	F.setEnabled("synthesis", true);
	assert.equal(show(gated[0]), true, "made visible again (MenuManager reuses the element)");
	assert.equal(show(gated[1], false), false);
	assert.equal(show(gated[1], true), true);
	// Any of several features
	let either = F.gateMenus(["pubmedWatch", "citationChase"], [{ menuType: "menuitem", l10nID: "c" }]);
	assert.equal(show(either[0]), false);
	F.setEnabled("citationChase", true);
	assert.equal(show(either[0]), true);
	assert.throws(() => F.gateMenus("nope", []), /Unknown feature/);
});

// ---------- l10n: both FTL files, the catalog and the settings pane agree ----------

function ftlMessages(locale) {
	let text = fs.readFileSync(path.join(ROOT, "locale", locale, "zotero-bridge.ftl"), "utf8");
	let messages = new Map();
	let current = null;
	for (let line of text.split("\n")) {
		let m = /^([a-z][a-z0-9-]*)\s*=\s*(.*)$/.exec(line);
		if (m) {
			current = m[1];
			messages.set(current, m[2]);
		}
		else if (current && /^\s+\S/.test(line)) {
			messages.set(current, (messages.get(current) + "\n" + line).trim());
		}
	}
	return messages;
}

test("both FTL files define the same messages", () => {
	let zh = ftlMessages("zh-TW");
	let en = ftlMessages("en-US");
	assert.deepEqual([...zh.keys()].sort(), [...en.keys()].sort());
	for (let [id, text] of [...zh, ...en]) assert.ok(text.trim(), `${id} is empty`);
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
	for (let p of Object.values(F.PRESETS)) {
		assert.equal(zh.get(p.l10n), p.label);
		assert.equal(zh.get(p.l10n + "-desc"), p.desc);
	}
	let pane = fs.readFileSync(path.join(ROOT, "content", "preferences.js"), "utf8")
		+ fs.readFileSync(path.join(ROOT, "content", "preferences.xhtml"), "utf8");
	for (let m of pane.matchAll(/"(zotero-bridge-[a-z0-9-]+)"/g)) ids.add(m[1]);
	for (let m of pane.matchAll(/data-l10n-id="([^"]+)"/g)) ids.add(m[1]);
	// Built from the catalog in preferences.js
	ids.add("zotero-bridge-preset-guided-desc");
	ids.add("zotero-bridge-preset-advanced-desc");
	ids.delete("zotero-bridge-prefs");
	for (let id of ids) {
		assert.ok(zh.has(id), `zh-TW lacks ${id}`);
		assert.ok(en.has(id), `en-US lacks ${id}`);
	}
	// Selector messages cover every value the pane passes
	for (let preset of ["guided", "advanced", "custom"]) assert.match(zh.get("zotero-bridge-preset-current"), new RegExp(`\\[${preset}\\]`));
	for (let id of new Set(F.FEATURES.flatMap(f => f.requires))) {
		assert.match(zh.get("zotero-bridge-feature-requires"), new RegExp(`\\[${id}\\] 要先打開「${F.get(id).label}」`));
		assert.match(en.get("zotero-bridge-feature-requires"), new RegExp(`\\[${id}\\]`));
	}
});
