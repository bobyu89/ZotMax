// The toolbar menu by research stage (content/stages.js): the bundles and the per-identity layouts against the
// command catalog (every entry a real command of its stage, bundles of one stage with at most four plain
// commands, at most three top-level entries per stage and 18 per identity), and model(): hidden entries,
// bundles that collapse or hide, state entries at the end of stage 5, undo entries after their command,
// 「更多…」 holding exactly what shows and has no place above (VIA_PROJECT never: the 研究專案頁 window has them), and
// ⚙️ 完整 flat.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const S = require("../content/stages.js");
const F = require("../content/features.js");
const C = require("../content/commands.js");

const BY_ID = new Map(C.COMMANDS.map(c => [c.id, c]));

function ftl(locale) {
	return fs.readFileSync(path.join(ROOT, "locale", locale, "zotero-bridge.ftl"), "utf8");
}

function ftlText(text, id) {
	let m = new RegExp(`^${id} =\\n {4}\\.label = (.+)$`, "m").exec(text) || new RegExp(`^${id} = (.+)$`, "m").exec(text);
	return m ? m[1] : null;
}

/**
 * isVisible for a profile: the switches of an identity (plus overrides by feature ID), and the commands whose
 * condition holds right now (`when` is false for every other one).
 */
function visibility(identity, { on = [], off = [], conditions = [] } = {}) {
	let values = Object.assign(F.identityValues(identity), Object.fromEntries(on.map(id => [id, true])), Object.fromEntries(off.map(id => [id, false])));
	let data = Object.fromEntries(F.FEATURES.map(f => [f.pref, values[f.id]]));
	F.setStore({ get: key => data[key], set: (key, value) => { data[key] = value; } });
	return (cmd) => {
		let switchOn = !cmd.features.length || cmd.features.some(id => F.isEnabled(id));
		return switchOn && (!cmd.when || conditions.includes(cmd.id));
	};
}

function model(identity, opts) {
	return S.model(identity, { commands: C.COMMANDS, groups: C.GROUPS, isVisible: visibility(identity, opts) });
}

/** A stage's entries as IDs: commands as they are, bundles as "bundle:<id>". */
function ids(stage) {
	return stage.entries.map(e => (e.kind === "bundle" ? `bundle:${e.id}` : e.id));
}

function top(m) {
	return Object.fromEntries(m.stages.map(s => [s.id, ids(s)]));
}

function more(m) {
	return Object.fromEntries(m.more.map(s => [s.id, ids(s)]));
}

function bundles(m) {
	let out = {};
	for (let s of m.stages) {
		for (let e of s.entries) if (e.kind === "bundle") out[e.id] = e.items.map(i => i.id);
	}
	return out;
}

test("the stages are the command catalog's six, in order", () => {
	assert.deepEqual(S.STAGES, C.GROUPS.map(g => g.id));
	assert.deepEqual(S.STAGES, F.GROUPS.map(g => g.id).filter(id => id !== "base"));
});

test("bundles: real commands of one stage, at most four, no variants or conditions; labels are the FTL's", () => {
	let zh = ftl("zh-TW");
	let en = ftl("en-US");
	let seen = new Set();
	for (let [id, b] of Object.entries(S.BUNDLES)) {
		assert.ok(b.items.length >= 2 && b.items.length <= S.MAX_BUNDLE_ITEMS, id);
		let stages = new Set();
		for (let cid of b.items) {
			let cmd = BY_ID.get(cid);
			assert.ok(cmd, `${id}: ${cid} is a command`);
			assert.ok(!cmd.variants, `${id}: ${cid} has no variants (two levels at most)`);
			assert.ok(!cmd.when, `${id}: ${cid} is not conditional`);
			assert.ok(!S.STATE.includes(cid) && !S.UNDO[cid], `${id}: ${cid} is neither a state nor an undo entry`);
			assert.ok(!seen.has(cid), `${cid} in one bundle only`);
			seen.add(cid);
			stages.add(cmd.group);
		}
		assert.equal(stages.size, 1, `${id}: one stage`);
		assert.equal(b.l10n, `zotero-bridge-bundle-${id}`);
		assert.equal(ftlText(zh, b.l10n), b.label, `zh-TW ${id}`);
		assert.ok(ftlText(en, b.l10n), `en-US ${id}`);
	}
	assert.deepEqual(Object.keys(S.BUNDLES), ["search", "chase", "inbox", "ai-notes", "appraise", "progress"]);
	assert.deepEqual(S.BUNDLES.inbox.items, ["topic-bot-run", "topic-bot-import", "pubmed-watch", "topic-bot-setup"]);
	assert.equal(S.MORE.l10n, "zotero-bridge-toolbar-more");
	assert.equal(ftlText(zh, S.MORE.l10n), S.MORE.label);
	assert.equal(S.MORE.label, "更多…");
	assert.ok(ftlText(en, S.MORE.l10n));
});

test("layouts: every entry a real command or bundle of the stage it is placed in, placed once, never conditional", () => {
	assert.deepEqual(Object.keys(S.LAYOUTS), F.IDENTITY_ORDER);
	assert.equal(S.LAYOUTS.complete, null, "⚙️ 完整: no layout, everything flat");
	for (let identity of ["graduate", "clinical"]) {
		let layout = S.LAYOUTS[identity];
		assert.deepEqual(Object.keys(layout), S.STAGES, identity);
		let placed = S.placed(identity);
		assert.equal(new Set(placed).size, placed.length, `${identity}: no command placed twice`);
		for (let stage of S.STAGES) {
			for (let entry of layout[stage]) {
				if (typeof entry === "string") {
					let cmd = BY_ID.get(entry);
					assert.ok(cmd, `${identity}: ${entry} is a command`);
					assert.equal(cmd.group, stage, `${identity}: ${entry} is a ${stage} command`);
					assert.ok(!cmd.when, `${identity}: ${entry} is unconditional`);
					assert.ok(!S.STATE.includes(entry) && !S.UNDO[entry], `${identity}: ${entry} is neither a state nor an undo entry`);
				}
				else {
					let b = S.BUNDLES[entry.bundle];
					assert.ok(b, `${identity}: bundle ${entry.bundle} exists`);
					assert.equal(BY_ID.get(b.items[0]).group, stage, `${identity}: bundle ${entry.bundle} in its stage`);
				}
			}
		}
	}
	// State entries are in stage 5; undo entries in their command's stage, right after it in the catalog
	for (let id of S.STATE) assert.equal(BY_ID.get(id).group, "read", id);
	for (let [undo, parent] of Object.entries(S.UNDO)) {
		assert.equal(BY_ID.get(undo).group, BY_ID.get(parent).group, undo);
		assert.ok(BY_ID.get(undo).when, `${undo} is conditional`);
	}
});

test("caps: at most 3 unconditional top-level entries per stage and 18 per identity (🎓 15, 🩺 11)", () => {
	let totals = {};
	for (let identity of ["graduate", "clinical"]) {
		let counts = S.topLevel(identity);
		for (let [stage, n] of Object.entries(counts)) assert.ok(n <= S.MAX_PER_STAGE, `${identity} ${stage}: ${n}`);
		totals[identity] = Object.values(counts).reduce((a, b) => a + b, 0);
		assert.ok(totals[identity] <= S.MAX_TOP_LEVEL, identity);
	}
	assert.deepEqual(totals, { graduate: 15, clinical: 11 });
	assert.equal(S.MAX_TOP_LEVEL, 18);
	assert.equal(S.topLevel("complete"), null);
	// The rendered 🎓 menu, every condition false: the 15 entries exactly
	let m = model("graduate");
	assert.equal(m.stages.reduce((n, s) => n + s.entries.length, 0), 15);
});

test("🎓 研究生論文: the top-level entries, the bundles and 更多 of a fresh profile", () => {
	let m = model("graduate");
	assert.equal(m.identity, "graduate");
	assert.equal(m.flat, false);
	assert.deepEqual(m.stages.map(s => [s.id, s.l10n, s.label]), C.GROUPS.map(g => [g.id, g.l10n, g.label]));
	assert.deepEqual(top(m), {
		question: ["topic-wizard", "pico-card"],
		search: ["bundle:search", "bundle:chase"],
		inbox: ["bundle:inbox", "zh-meta"],
		screen: ["screen", "dedup", "prisma"],
		read: ["sync", "bundle:ai-notes", "bundle:appraise"],
		write: ["draft-check", "gap-card", "bundle:progress"],
	});
	assert.deepEqual(bundles(m), {
		"search": ["quick-search", "search-log", "search-validation"],
		"chase": ["chase-items", "chase-included", "chase-import"],
		"inbox": ["topic-bot-run", "topic-bot-import", "topic-bot-setup"],
		"ai-notes": ["manual-ai", "regenerate", "sync-no-ai"],
		"appraise": ["appraisal-coach", "appraisal-summary", "grade"],
		"progress": ["progress-report", "decision-log", "defense-bank"],
	}, "PubMed 追蹤 is off in 🎓");
	let bundle = m.stages[1].entries[0];
	assert.equal(bundle.l10n, "zotero-bridge-bundle-search");
	assert.equal(bundle.label, "檢索");
	assert.deepEqual(more(m), {
		read: ["sync-obsidian", "sync-notion", "status", "vault-layout"],
		write: ["synthesis", "pico-table", "bibliography", "export-collection", "word-style", "planet-build", "concepts"],
	});
	// Everything the 🎓 more list of the design names, once switched on
	let all = model("graduate", { on: F.FEATURES.map(f => f.id), conditions: ["classify-undo", "planet-build-undo"] });
	assert.deepEqual(more(all), {
		inbox: ["classify", "classify-undo"],
		read: ["sync-obsidian", "sync-notion", "status", "explain-stats", "vault-layout"],
		write: ["synthesis", "review-draft", "pico-table", "bibliography", "export-collection", "word-style", "planet-build", "planet-build-undo", "concepts"],
	});
	assert.deepEqual(bundles(all).inbox, ["topic-bot-run", "topic-bot-import", "pubmed-watch", "topic-bot-setup"]);
});

test("🩺 臨床 EBP 報告: its 11 entries; GRADE hidden by its switch; the rest and whatever is switched on in 更多", () => {
	let m = model("clinical");
	assert.equal(m.identity, "clinical");
	assert.deepEqual(top(m), {
		question: ["pico-card"],
		search: ["quick-search", "search-log"],
		inbox: ["zh-meta"],
		screen: ["screen", "prisma"],
		read: ["sync", "bundle:ai-notes", "bundle:appraise"],
		write: ["pico-table", "word-style"],
	});
	assert.deepEqual(bundles(m), { "ai-notes": ["manual-ai", "regenerate", "sync-no-ai"], "appraise": ["appraisal-coach", "appraisal-summary"] });
	assert.deepEqual(more(m), {
		screen: ["dedup"],
		read: ["sync-obsidian", "sync-notion", "status", "vault-layout"],
		write: ["bibliography", "export-collection"],
	});
	// Switched on by the user: no bundle of its own here, each command in 更多 by stage
	m = model("clinical", { on: ["topicBot", "searchValidation", "grade", "reviewDraft"] });
	assert.deepEqual(more(m).search, ["search-validation"]);
	assert.deepEqual(more(m).inbox, ["topic-bot-setup", "topic-bot-run", "topic-bot-import"]);
	assert.deepEqual(bundles(m).appraise, ["appraisal-coach", "appraisal-summary", "grade"]);
	assert.deepEqual(more(m).write, ["review-draft", "bibliography", "export-collection"]);
});

test("⚙️ 完整: every visible command top-level in its stage, catalog order, no bundles, no 更多", () => {
	let isVisible = visibility("complete", { conditions: ["resume", "discard", "classify-undo"] });
	let m = S.model("complete", { commands: C.COMMANDS, groups: C.GROUPS, isVisible });
	assert.equal(m.flat, true);
	assert.deepEqual(m.more, []);
	for (let g of C.GROUPS) {
		let stage = m.stages.find(s => s.id === g.id);
		assert.deepEqual(ids(stage), C.COMMANDS.filter(c => c.group === g.id && isVisible(c)).map(c => c.id), g.id);
	}
	assert.ok(m.stages.every(s => s.entries.every(e => e.kind === "command")));
	assert.deepEqual(top(m).search, ["quick-search", "search-item", "search-log", "search-validation", "chase-items", "chase-included", "chase-import"],
		"commands with variants stay top-level (two levels) as before");
	assert.deepEqual(top(m).read.slice(4, 7), ["status", "resume", "discard"]);
	assert.deepEqual(top(m).inbox.slice(-2), ["classify", "classify-undo"]);
	assert.equal(m.stages.reduce((n, s) => n + s.entries.length, 0), 48, "53 commands minus the five whose condition does not hold");
});

test("model: hidden entries go, a one-item bundle is that item, an empty bundle and an empty stage hide", () => {
	let m = model("graduate", { off: ["pico", "searchLog", "searchValidation", "citationChase", "topicWizard", "appraisalCoach", "grade"] });
	assert.deepEqual(top(m).search, ["quick-search"], "only 快速搜尋 left of 檢索: no submenu; 引文追蹤 gone");
	assert.equal(m.stages.find(s => s.id === "search").entries[0].kind, "command");
	assert.equal(m.stages.find(s => s.id === "question"), undefined, "nothing in stage 1: no caption");
	assert.deepEqual(top(m).read, ["sync", "bundle:ai-notes", "appraisal-summary"]);
	// Every switch off: nothing but what has no switch (整理 Obsidian 資料夾結構, in 更多)
	m = model("graduate", { off: F.FEATURES.map(f => f.id) });
	assert.deepEqual(m.stages, []);
	assert.deepEqual(more(m), { read: ["vault-layout"] });
	// An unknown identity is 🎓
	let nonsense = S.model("nonsense", { commands: C.COMMANDS, groups: C.GROUPS, isVisible: visibility("graduate") });
	assert.deepEqual(top(nonsense), top(model("graduate")));
	assert.equal(nonsense.identity, "graduate");
	// Names that are Object.prototype's (not a layout) are unknown too, not an empty layout with everything in 更多
	for (let name of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
		let m = S.model(name, { commands: C.COMMANDS, groups: C.GROUPS, isVisible: visibility("graduate") });
		assert.equal(m.identity, "graduate", name);
		assert.deepEqual(top(m), top(model("graduate")), name);
		assert.deepEqual(S.placed(name), S.placed("graduate"), name);
	}
});

test("model: state entries at the end of stage 5 while they apply, not counted in the cap", () => {
	let m = model("graduate", { conditions: ["resume", "discard", "ai-batch-check", "ai-batch-cancel"] });
	assert.deepEqual(top(m).read, ["sync", "bundle:ai-notes", "bundle:appraise", "resume", "discard", "ai-batch-check", "ai-batch-cancel"]);
	assert.deepEqual(more(m).read, ["sync-obsidian", "sync-notion", "status", "vault-layout"]);
	m = model("clinical", { conditions: ["stop"] });
	assert.deepEqual(top(m).read, ["sync", "bundle:ai-notes", "bundle:appraise", "stop"]);
	// resume needs the sync switched on (so do AI notes); discard doesn't
	m = model("graduate", { off: ["sync"], conditions: ["resume", "discard"] });
	assert.deepEqual(top(m).read, ["bundle:appraise", "discard"]);
	// Stage 5 shows for a state entry alone
	m = model("graduate", { off: F.FEATURES.map(f => f.id), conditions: ["stop"] });
	assert.deepEqual(top(m), { read: ["stop"] });
});

test("model: undo entries follow their command: top-level after it, in 更多 next to it, in 更多 when it is hidden", () => {
	// 中文文獻補強 is top-level in 🎓: its undo right after it
	let m = model("graduate", { conditions: ["zh-meta-undo"] });
	assert.deepEqual(top(m).inbox, ["bundle:inbox", "zh-meta", "zh-meta-undo"]);
	// Switched off: the undo stays reachable, in 更多
	m = model("graduate", { off: ["zhMeta"], conditions: ["zh-meta-undo"] });
	assert.deepEqual(top(m).inbox, ["bundle:inbox"]);
	assert.deepEqual(more(m).inbox, ["zh-meta-undo"]);
	// 文獻自動分類 is in 更多 in 🎓 (when on): its undo next to it; off: the undo alone
	m = model("graduate", { on: ["autoClassify"], conditions: ["classify-undo"] });
	assert.deepEqual(more(m).inbox, ["classify", "classify-undo"]);
	m = model("graduate", { conditions: ["classify-undo"] });
	assert.deepEqual(more(m).inbox, ["classify-undo"]);
	m = model("graduate", { conditions: ["planet-build-undo"] });
	assert.deepEqual(more(m).write.slice(-3), ["planet-build", "planet-build-undo", "concepts"]);
	// Inside a bundle: a layout that bundles the command keeps its undo in that bundle
	let saved = S.BUNDLES.chase;
	let layout = S.LAYOUTS.graduate.inbox;
	try {
		S.BUNDLES.chase = { l10n: saved.l10n, label: saved.label, items: ["chase-items", "zh-meta"] };
		S.LAYOUTS.graduate.inbox = [{ bundle: "inbox" }];
		let isVisible = visibility("graduate", { conditions: ["zh-meta-undo"] });
		m = S.model("graduate", { commands: C.COMMANDS, groups: C.GROUPS, isVisible });
		assert.deepEqual(bundles(m).chase, ["chase-items", "zh-meta", "zh-meta-undo"]);
		assert.equal(more(m).inbox, undefined);
	}
	finally {
		S.BUNDLES.chase = saved;
		S.LAYOUTS.graduate.inbox = layout;
	}
});

test("model: 更多 is exactly the visible, unplaced commands without variants, by stage in catalog order", () => {
	for (let identity of ["graduate", "clinical"]) {
		let opts = { on: F.FEATURES.map(f => f.id), conditions: C.COMMANDS.filter(c => c.when).map(c => c.id) };
		let isVisible = visibility(identity, opts);
		let m = S.model(identity, { commands: C.COMMANDS, groups: C.GROUPS, isVisible });
		let shownTop = new Set(m.stages.flatMap(s => s.entries.flatMap(e => (e.kind === "bundle" ? e.items.map(i => i.id) : [e.id]))));
		let expected = C.COMMANDS.filter(c => isVisible(c) && !shownTop.has(c.id) && !c.variants && !S.VIA_PROJECT.includes(c.id)).map(c => c.id);
		assert.deepEqual(m.more.flatMap(s => s.entries.map(e => e.id)), expected, identity);
		assert.ok(m.more.every(s => s.entries.every(e => BY_ID.get(e.id).group === s.id)), identity);
		// Nothing shows twice; every visible command but search-item (and screen where unplaced) shows somewhere
		let everywhere = [...shownTop, ...expected];
		assert.equal(new Set(everywhere).size, everywhere.length, identity);
		let missing = C.COMMANDS.filter(c => isVisible(c) && !everywhere.includes(c.id)).map(c => c.id);
		assert.deepEqual(missing, ["search-item", "dashboard", "planet-map"],
			`${identity}: only variant commands are left to the right-click menus and 快速指令, and VIA_PROJECT to the 研究專案頁 window`);
	}
	// A layout that does not place screen: it stays out of 更多 too
	let layout = S.LAYOUTS.clinical.screen;
	try {
		S.LAYOUTS.clinical.screen = ["prisma"];
		let m = model("clinical");
		assert.deepEqual(more(m).screen, ["dedup"]);
	}
	finally {
		S.LAYOUTS.clinical.screen = layout;
	}
});

test("VIA_PROJECT (更新研究儀表板, 開啟群島地圖): never in 更多… of a layout, even switched on; ⚙️ 完整 keeps them; caps unchanged", () => {
	assert.deepEqual(S.VIA_PROJECT, ["dashboard", "planet-map"]);
	for (let id of S.VIA_PROJECT) assert.equal(BY_ID.get(id).group, "write", id);
	let everything = { on: F.FEATURES.map(f => f.id), conditions: C.COMMANDS.filter(c => c.when).map(c => c.id) };
	for (let identity of ["graduate", "clinical", "nonsense"]) {
		let m = model(identity === "nonsense" ? "graduate" : identity, everything);
		let anywhere = [...m.stages, ...m.more].flatMap(s => s.entries.flatMap(e => (e.kind === "bundle" ? e.items.map(i => i.id) : [e.id])));
		for (let id of S.VIA_PROJECT) assert.ok(!anywhere.includes(id), `${identity}: ${id}`);
		for (let id of S.VIA_PROJECT) assert.ok(!(S.placed(identity) || []).includes(id), `${identity}: ${id} placed`);
	}
	let flat = model("complete", everything);
	assert.deepEqual(top(flat).write.filter(id => S.VIA_PROJECT.includes(id)), ["dashboard", "planet-map"]);
	assert.deepEqual(Object.fromEntries(["graduate", "clinical"].map(i => [i, Object.values(S.topLevel(i)).reduce((a, b) => a + b, 0)])), { graduate: 15, clinical: 11 });
});

test("VIA_PROJECT with 研究專案頁 switched off (viaProject false): 更新研究儀表板 and 開啟群島地圖 are in 更多… again, so they stay reachable", () => {
	let everything = { on: F.FEATURES.map(f => f.id), conditions: C.COMMANDS.filter(c => c.when).map(c => c.id) };
	for (let identity of ["graduate", "clinical"]) {
		let m = S.model(identity, { commands: C.COMMANDS, groups: C.GROUPS, isVisible: visibility(identity, everything), viaProject: false });
		assert.deepEqual(more(m).write.filter(id => S.VIA_PROJECT.includes(id)), ["dashboard", "planet-map"], identity);
		// Switched off themselves: still nowhere
		let off = S.model(identity, { commands: C.COMMANDS, groups: C.GROUPS, isVisible: visibility(identity, Object.assign({}, everything, { off: ["dashboard", "planetMap"] })), viaProject: false });
		assert.ok(!(more(off).write || []).some(id => S.VIA_PROJECT.includes(id)), identity);
	}
});

test("pure module: no Zotero, a UMD export, loaded right before features.js", () => {
	let src = fs.readFileSync(path.join(ROOT, "content", "stages.js"), "utf8");
	assert.doesNotMatch(src, /Zotero\.|Services\./);
	assert.match(src, /\(root\.ZB = root\.ZB \|\| \{\}\)\.stages = api/);
	let bootstrap = fs.readFileSync(path.join(ROOT, "bootstrap.js"), "utf8");
	assert.match(bootstrap, /"stages\.js", "features\.js"/, "loaded right before features.js");
});
