/*
 * ZotMax — the toolbar menu by research stage: which commands an identity shows first, and where the rest go.
 *
 * The command catalog (commands.js) puts every command in one of the six stages (1 研究問題 … 6 寫作). The
 * toolbar button's menu (toolbar.js) shows them per identity (features.js):
 *
 *   graduate / clinical  a fixed layout: per stage at most three top-level entries (an identity at most 18),
 *                        each a command or a bundle (a submenu of up to four commands of the same stage);
 *                        everything else that is switched on goes under one 「更多…」 submenu, by stage
 *   complete             no layout: every command that shows, top-level in its stage, catalog order (the
 *                        0.43.0 menu, regrouped)
 *
 * State entries (a batch to resume, stop or discard; AI batches to check or cancel) are never in a layout:
 * they show at the end of their stage whenever their condition holds. Undo entries follow the command they
 * undo: right after it, inside its bundle, or in 更多 next to it; with that command hidden, in 更多.
 * Commands with variants (search-item, screen) are never put in 更多, which would make them three levels
 * deep: they stay in the right-click menus and 快速指令, which list every command by stage as before.
 * VIA_PROJECT commands (更新研究儀表板, 開啟群島地圖) are buttons of the 研究專案頁 window (project.js), which sits
 * right under 快速指令… in the toolbar menu: a layout never puts them in 更多 (⚙️ 完整, flat, keeps them; so do the
 * right-click menus and 快速指令). With 研究專案頁 switched off (no window to reach them through) they are in 更多.
 *
 * Pure data + model(): no Zotero, so Node tests can require this file.
 */
(function (root, factory) {
	const api = factory();
	if (typeof module === "object" && module.exports) {
		module.exports = api;
	}
	else {
		(root.ZB = root.ZB || {}).stages = api;
	}
})(this, function () {
	/** The six stages, in order (commands.GROUPS has their captions). */
	const STAGES = ["question", "search", "inbox", "screen", "read", "write"];

	// A layout's caps: unconditional top-level entries per stage and per identity
	const MAX_PER_STAGE = 3;
	const MAX_TOP_LEVEL = 18;
	const MAX_BUNDLE_ITEMS = 4;

	/** Toolbar-only submenus: one stage each, no variants or conditions inside (two levels at most). */
	const BUNDLES = {
		"search": { l10n: "zotero-bridge-bundle-search", label: "檢索", items: ["quick-search", "search-log", "search-validation"] },
		"chase": { l10n: "zotero-bridge-bundle-chase", label: "引文追蹤", items: ["chase-items", "chase-included", "chase-import"] },
		"inbox": { l10n: "zotero-bridge-bundle-inbox", label: "新文獻收件匣", items: ["topic-bot-run", "topic-bot-import", "pubmed-watch", "topic-bot-setup"] },
		"ai-notes": { l10n: "zotero-bridge-bundle-ai-notes", label: "AI 筆記", items: ["manual-ai", "regenerate", "sync-no-ai"] },
		"appraise": { l10n: "zotero-bridge-bundle-appraise", label: "評讀", items: ["appraisal-coach", "appraisal-summary", "grade"] },
		"progress": { l10n: "zotero-bridge-bundle-progress", label: "進度報告與指導教授", items: ["progress-report", "decision-log", "defense-bank"] },
	};

	/** The 「更多…」 submenu. */
	const MORE = { l10n: "zotero-bridge-toolbar-more", label: "更多…" };

	/**
	 * Per identity, per stage: the top-level entries, a command ID or { bundle: id }. complete has none
	 * (everything flat).
	 */
	const LAYOUTS = {
		graduate: {
			question: ["topic-wizard", "pico-card"],
			search: [{ bundle: "search" }, { bundle: "chase" }],
			inbox: [{ bundle: "inbox" }, "zh-meta"],
			screen: ["screen", "dedup", "prisma"],
			read: ["sync", { bundle: "ai-notes" }, { bundle: "appraise" }],
			write: ["draft-check", "gap-card", { bundle: "progress" }],
		},
		clinical: {
			question: ["pico-card"],
			search: ["quick-search", "search-log"],
			inbox: ["zh-meta"],
			screen: ["screen", "prisma"],
			read: ["sync", { bundle: "ai-notes" }, { bundle: "appraise" }],
			write: ["pico-table", "word-style"],
		},
		complete: null,
	};

	/**
	 * Reached through the 研究專案頁 window (its footer buttons): never in 更多 of a layout while that window can be
	 * opened (model's viaProject); ⚙️ 完整 keeps them.
	 */
	const VIA_PROJECT = ["dashboard", "planet-map"];

	/** Shown at the end of their stage while their condition holds, in every layout. */
	const STATE = ["resume", "stop", "discard", "ai-batch-check", "ai-batch-cancel"];

	/** Undo entry → the command it undoes. */
	const UNDO = {
		"zh-meta-undo": "zh-meta",
		"classify-undo": "classify",
		"planet-build-undo": "planet-build",
	};

	/** An identity with a layout of its own ("toString" and the like are not). */
	function hasLayout(identity) {
		return typeof identity === "string" && Object.prototype.hasOwnProperty.call(LAYOUTS, identity) && !!LAYOUTS[identity];
	}

	/** The layout an identity uses (unknown: graduate's); null = flat. */
	function layoutOf(identity) {
		if (identity === "complete") return null;
		return hasLayout(identity) ? LAYOUTS[identity] : LAYOUTS.graduate;
	}

	/** The command IDs a layout entry stands for. */
	function entryCommands(entry) {
		return typeof entry === "string" ? [entry] : ((BUNDLES[entry.bundle] || {}).items || []);
	}

	/** Every command ID an identity's layout places (top-level or in a bundle); null for complete. */
	function placed(identity) {
		let layout = layoutOf(identity);
		if (!layout) return null;
		let out = [];
		for (let stage of STAGES) {
			for (let entry of layout[stage] || []) out.push(...entryCommands(entry));
		}
		return out;
	}

	/** stage → number of unconditional top-level entries of an identity's layout (complete: null). */
	function topLevel(identity) {
		let layout = layoutOf(identity);
		if (!layout) return null;
		return Object.fromEntries(STAGES.map(s => [s, (layout[s] || []).length]));
	}

	/**
	 * What the toolbar menu shows right now for an identity:
	 *   { identity, flat, stages: [Stage], more: [Stage] }
	 *   Stage = { id, l10n, label, entries: [Entry] }      only stages with something to show, in order
	 *   Entry = { kind: "command", id, command }
	 *         | { kind: "bundle", id, l10n, label, items: [command Entry] }   two or more items showing
	 * commands: the catalog (catalog order = stage order); groups: its stages ({ id, l10n, label });
	 * isVisible(command): its switch is on and its condition holds; viaProject (default true): the 研究專案頁 window
	 * can be opened (its switch is on), so VIA_PROJECT stay out of 更多 — off, they are in 更多 as before. more is
	 * empty for complete.
	 */
	function model(identity, { commands, groups, isVisible, viaProject = true }) {
		let layout = layoutOf(identity);
		let name = layout ? (hasLayout(identity) ? identity : "graduate") : "complete";
		let byID = new Map(commands.map(c => [c.id, c]));
		let shown = new Map(commands.map(c => [c.id, !!isVisible(c)]));
		let visible = id => byID.has(id) && shown.get(id);
		let item = id => ({ kind: "command", id, command: byID.get(id) });
		let stage = (g, entries) => ({ id: g.id, l10n: g.l10n, label: g.label, entries });
		let undoOf = parent => Object.keys(UNDO).filter(u => UNDO[u] === parent && visible(u));

		if (!layout) {
			let stages = groups.map(g => stage(g, commands.filter(c => c.group === g.id && visible(c.id)).map(c => item(c.id))))
				.filter(s => s.entries.length);
			return { identity: name, flat: true, stages, more: [] };
		}

		let done = new Set();
		// A visible command and the undo entries that follow it
		let withUndo = (id) => {
			let ids = [id, ...undoOf(id)];
			for (let x of ids) done.add(x);
			return ids.map(item);
		};
		let stages = [];
		for (let g of groups) {
			let entries = [];
			for (let entry of layout[g.id] || []) {
				let ids = entryCommands(entry);
				for (let id of ids) done.add(id);
				let items = ids.filter(visible).flatMap(withUndo);
				if (!items.length) continue;
				if (typeof entry === "string" || items.length === 1) {
					entries.push(...items);
					continue;
				}
				let b = BUNDLES[entry.bundle];
				entries.push({ kind: "bundle", id: entry.bundle, l10n: b.l10n, label: b.label, items });
			}
			for (let c of commands) {
				if (c.group === g.id && STATE.includes(c.id) && visible(c.id)) entries.push(item(c.id));
			}
			if (entries.length) stages.push(stage(g, entries));
		}

		// 更多…: what shows and has no place above (nor a button in the 研究專案頁 window), catalog order; an undo entry
		// right after its command
		let index = new Map(commands.map((c, i) => [c.id, i]));
		let rest = commands.filter(c => visible(c.id) && !done.has(c.id) && !STATE.includes(c.id) && !(viaProject && VIA_PROJECT.includes(c.id)) && !c.variants);
		let restIDs = new Set(rest.map(c => c.id));
		let order = c => (UNDO[c.id] && restIDs.has(UNDO[c.id]) ? index.get(UNDO[c.id]) + 0.5 : index.get(c.id));
		rest.sort((a, b) => order(a) - order(b));
		let more = groups.map(g => stage(g, rest.filter(c => c.group === g.id).map(c => item(c.id)))).filter(s => s.entries.length);
		return { identity: name, flat: false, stages, more };
	}

	return {
		STAGES, BUNDLES, MORE, LAYOUTS, STATE, UNDO, VIA_PROJECT, MAX_PER_STAGE, MAX_TOP_LEVEL, MAX_BUNDLE_ITEMS,
		layoutOf, placed, topLevel, model,
	};
});
