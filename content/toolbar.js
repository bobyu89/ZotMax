/*
 * ZotMax — the toolbar button in Zotero's main window.
 *
 * One menu button in the items toolbar (#zotero-items-toolbar), right after Zotero's own 「新增筆記」
 * button: the toolbar whose buttons act on the selected items, before the search box. It reuses
 * Zotero's own toolbar button classes, so size, hover, active, focus ring and dropmarker match the
 * buttons next to it (content/toolbar.css only adds the icon).
 *
 * Clicking it opens 快速指令… first, then 研究專案頁… (project.js; hidden with its switch), then the commands of the
 * command catalog (commands.js) under the six research stages (1 研究問題 … 6 寫作), then 回報問題… and 試用回饋…,
 * 開始使用 ZotMax… and 設定…. Until a new user has a first note (setup.js waiting()), 開始使用 ZotMax… is the
 * first entry instead. Which commands show top-level, which sit in a small submenu (a bundle) and which go under 「更多…」 depends on the identity
 * (features.js) and is decided by stages.js; ⚙️ 完整 shows every command flat. The right-click menus
 * (menus.js) and the palette (palette.js) come from the same catalog and still list every command by
 * stage, so an entry reads and acts the same everywhere; here it acts on the main window's current
 * selection (and the selected collection where a collection command expects one). The stages are built
 * again each time the menu opens: entries of switched-off features and entries that are conditional (a
 * batch to resume, a run to undo) are left out, and a stage with nothing left goes with its caption, so
 * an identity or switch change shows on the next open without a restart.
 *
 * Lifecycle (bootstrap.js): add(window) on every main window load and for the windows open at
 * startup, remove(window) on unload and at shutdown. Zotero 11 has any number of library views (tabs)
 * per window, each with its own items toolbar, and creates them after onMainWindowLoad: addView() /
 * removeView() put the button into each one (onLibraryViewLoad / onLibraryViewUnload), and add(window)
 * covers the views that are already there. Zotero 10 has one toolbar per window and only calls add().
 * The feature switch 「工具列按鈕」 hides the buttons live; a change of identity rebuilds the menus at once.
 */
(function (root) {
	const BUTTON_ID = "zotero-bridge-tb-button";
	const BUTTON_CLASS = "zotero-bridge-tb-button";
	const POPUP_ID = "zotero-bridge-tb-popup";
	const STYLE_ID = "zotero-bridge-toolbar-css";
	const HTML_NS = "http://www.w3.org/1999/xhtml";
	const SWITCH_PREF = "extensions.zotero-bridge.feature.toolbarButton";
	// Zotero's own toolbar items around the button (zoteroPane.xhtml)
	const AFTER_ID = "zotero-tb-note-add";
	const TOOLBAR_ID = "zotero-items-toolbar";

	let rootURI = "";
	let chromeRegistered = false;
	// window → Map(toolbar element → { button, observers (the 工具列按鈕 switch, the identity), onKeyDown })
	let windows = new Map();

	function ZB() {
		return root.ZB;
	}

	function C() {
		return root.ZB.commands;
	}

	function S() {
		return root.ZB.stages;
	}

	function log(e) {
		Zotero.logError(e);
	}

	function featureOn(id) {
		return ZB().features.isEnabled(id);
	}

	/** The selection in the window the button lives in (commands.js fromWindow). */
	function selection(win) {
		return C().fromWindow(win, "toolbar");
	}

	function run(win, entry) {
		C().execute(entry, selection(win));
	}

	// ---------- DOM ----------

	function xul(doc, tag) {
		return doc.createXULElement ? doc.createXULElement(tag) : doc.createElement(tag);
	}

	/** A label: Zotero's Fluent, or with ZotMax in another language than Zotero (languages.js) its own text. */
	function setL10n(el, id, label, args) {
		let doc = el.ownerDocument;
		if (!ZB().languages.followsZotero()) {
			el.setAttribute("label", C().fillLabel(label, args));
			return;
		}
		if (doc.l10n && doc.l10n.setAttributes) doc.l10n.setAttributes(el, id, args);
		else {
			el.setAttribute("data-l10n-id", id);
			if (args) el.setAttribute("data-l10n-args", JSON.stringify(args));
		}
	}

	function menuitem(doc, win, entry, args = null) {
		let el = xul(doc, "menuitem");
		el.setAttribute("data-zb-entry", entry.id);
		setL10n(el, entry.l10n, entry.label, args);
		el.addEventListener("command", () => run(win, entry));
		return el;
	}

	/** A stage's label: a XUL menucaption where Gecko defines it, else a disabled item styled the same. */
	function caption(doc, win, group, attr = "data-zb-group") {
		let hasCaption = !!(win.customElements && win.customElements.get && win.customElements.get("menucaption"));
		let el = xul(doc, hasCaption ? "menucaption" : "menuitem");
		if (!hasCaption) el.setAttribute("disabled", "true");
		el.classList.add("zotero-bridge-tb-caption", "zotero-bridge-caption");
		el.setAttribute(attr, group.id);
		setL10n(el, group.l10n, group.label);
		return el;
	}

	/**
	 * A command with variants (篩選 decisions, databases): a submenu, filled again each time it opens
	 * so the list variants (exclusion reasons, the item's databases) follow the settings and selection.
	 */
	function variantMenu(doc, win, cmd) {
		let menu = xul(doc, "menu");
		menu.setAttribute("data-zb-entry", cmd.id);
		setL10n(menu, cmd.l10n, cmd.label);
		let popup = xul(doc, "menupopup");
		let fill = () => {
			popup.replaceChildren();
			for (let v of C().variantEntries(cmd, selection(win))) {
				if (v.separator) {
					popup.append(xul(doc, "menuseparator"));
					continue;
				}
				let el = menuitem(doc, win, v, v.args);
				if (v.args) el.setAttribute("data-zb-variant", v.variant.id);
				popup.append(el);
			}
		};
		fill();
		popup.addEventListener("popupshowing", (ev) => {
			if (ev.target === popup) fill();
		});
		menu.append(popup);
		return menu;
	}

	/** A command as a menu entry: a submenu when it has variants, else an item (with its live Fluent arguments). */
	function commandEntry(doc, win, cmd) {
		if (cmd.variants) return variantMenu(doc, win, cmd);
		let args = null;
		if (cmd.args) {
			try {
				args = cmd.args();
			}
			catch (e) {
				log(e);
			}
		}
		return menuitem(doc, win, cmd, args);
	}

	/** A bundle (stages.js): a submenu holding its commands, each with its own label and data-zb-entry. */
	function bundleMenu(doc, win, entry) {
		let menu = xul(doc, "menu");
		menu.setAttribute("data-zb-bundle", entry.id);
		setL10n(menu, entry.l10n, entry.label);
		let popup = xul(doc, "menupopup");
		popup.append(...entry.items.map(i => commandEntry(doc, win, i.command)));
		menu.append(popup);
		return menu;
	}

	/** 「更多…」: one submenu holding, under the stage captions, what the layout does not place. */
	function moreMenu(doc, win, stages) {
		let menu = xul(doc, "menu");
		menu.setAttribute("data-zb-more", "true");
		setL10n(menu, S().MORE.l10n, S().MORE.label);
		let popup = xul(doc, "menupopup");
		stages.forEach((stage, i) => {
			if (i) {
				let sep = xul(doc, "menuseparator");
				sep.setAttribute("data-zb-more-separator", stage.id);
				popup.append(sep);
			}
			popup.append(caption(doc, win, stage, "data-zb-more-group"), ...stage.entries.map(e => commandEntry(doc, win, e.command)));
		});
		menu.append(popup);
		return menu;
	}

	/** The menu for the stored identity right now (stages.js): what shows, top-level, in bundles and in 更多. */
	function currentModel() {
		return S().model(ZB().features.identity(), {
			commands: C().COMMANDS,
			groups: C().GROUPS,
			isVisible: cmd => C().isVisible(cmd),
			// 更新研究儀表板 and 開啟群島地圖 are buttons of the 研究專案頁 window: with that switched off, back in 更多…
			viaProject: C().isVisible(C().PROJECT),
		});
	}

	function buildPopup(doc, win) {
		let popup = xul(doc, "menupopup");
		popup.id = POPUP_ID;
		// 快速指令… first: the way to everything below by typing; then 研究專案頁… (outside the stages, hidden with its switch)
		let palette = menuitem(doc, win, C().PALETTE);
		let project = menuitem(doc, win, C().PROJECT);
		popup.append(palette, project);
		let paletteSep = xul(doc, "menuseparator");
		paletteSep.setAttribute("data-zb-palette-separator", "true");
		popup.append(paletteSep);
		// The stages go here (update)
		let sep = xul(doc, "menuseparator");
		sep.setAttribute("data-zb-group-separator", "settings");
		// 回報問題… and 試用回饋… (report.js), then 開始使用 ZotMax… (always there, so it can be found again; update() can move it), then 設定… last
		let helpSep = xul(doc, "menuseparator");
		helpSep.setAttribute("data-zb-help-separator", "true");
		popup.append(sep, ...C().HELP.map(entry => menuitem(doc, win, entry)), helpSep, menuitem(doc, win, C().SETUP), menuitem(doc, win, C().SETTINGS));
		popup.addEventListener("popupshowing", (ev) => {
			if (ev.target === popup) update(popup, win);
		});
		update(popup, win);
		return popup;
	}

	/**
	 * Build the stages from the model (stages.js) for the stored identity and the switches as they are:
	 * per stage that shows a separator (none above the first: 快速指令… and 研究專案頁… have their own), its caption and its
	 * entries, then 「更多…」 when anything is left for it. Rebuilt each time the menu opens, so an identity
	 * or switch change shows on the next open. Returns the stage IDs shown top-level.
	 */
	function update(popup, win = popup.ownerDocument.defaultView) {
		let doc = popup.ownerDocument;
		let setup = popup.querySelector(`[data-zb-entry="${C().SETUP.id}"]`);
		if (ZB().setup && ZB().setup.waiting()) popup.prepend(setup);
		else popup.querySelector(`[data-zb-entry="${C().SETTINGS.id}"]`).before(setup);
		let start = popup.querySelector("[data-zb-palette-separator]");
		let end = popup.querySelector('[data-zb-group-separator="settings"]');
		while (start.nextElementSibling && start.nextElementSibling !== end) start.nextElementSibling.remove();
		let m = null;
		try {
			m = currentModel();
		}
		catch (e) {
			log(e);
			m = { stages: [], more: [] };
		}
		let nodes = [];
		for (let stage of m.stages) {
			if (nodes.length) {
				let sep = xul(doc, "menuseparator");
				sep.setAttribute("data-zb-group-separator", stage.id);
				nodes.push(sep);
			}
			nodes.push(caption(doc, win, stage));
			for (let entry of stage.entries) {
				let el = entry.kind === "bundle" ? bundleMenu(doc, win, entry) : commandEntry(doc, win, entry.command);
				el.setAttribute("data-zb-group-entry", stage.id);
				nodes.push(el);
			}
		}
		if (m.more.length) {
			if (nodes.length) {
				let sep = xul(doc, "menuseparator");
				sep.setAttribute("data-zb-group-separator", "more");
				nodes.push(sep);
			}
			nodes.push(moreMenu(doc, win, m.more));
		}
		end.before(...nodes);
		// 研究專案頁… follows its switch (projectPage)
		let project = popup.querySelector('[data-zb-entry="project"]');
		if (project) project.hidden = !C().isVisible(C().PROJECT);
		// The shortcut next to 快速指令… (palette.js), when it is registered
		let palette = popup.querySelector('[data-zb-entry="palette"]');
		let accel = ZB().palette && ZB().palette.shortcutLabel();
		if (palette) {
			if (accel) palette.setAttribute("acceltext", accel);
			else palette.removeAttribute("acceltext");
		}
		return m.stages.map(s => s.id);
	}

	/** The identity pref (features.js), with its full name for the observer. */
	function identityPref() {
		let F = ZB().features;
		return F.PREF + F.IDENTITY_PREF;
	}

	function applySwitch(button) {
		button.hidden = !featureOn("toolbarButton");
	}

	function stylesheetURL() {
		return (chromeRegistered ? "chrome://zotero-bridge/" : rootURI) + "content/toolbar.css";
	}

	/** Keyboard: Zotero moves focus across its toolbar with the arrow keys; take the button into that row. */
	function keyHandler(toolbar, button) {
		let doc = button.ownerDocument;
		return (ev) => {
			let next = (typeof Zotero.arrowNextKey === "string" && Zotero.arrowNextKey) || "ArrowRight";
			let previous = (typeof Zotero.arrowPreviousKey === "string" && Zotero.arrowPreviousKey) || "ArrowLeft";
			// Ctrl/Alt/Cmd+Tab belong to the window, as in Zotero's own handler
			if (ev.key === "Tab" && (ev.ctrlKey || ev.altKey || ev.metaKey)) return;
			let target = null;
			let after = part(toolbar, AFTER_ID);
			if (after && ev.target === after) {
				// Zotero ends the row at 新增筆記; the button continues it
				if (ev.key !== next || button.hidden) return;
				target = button;
			}
			else if (ev.target === button) {
				if (ev.key === previous) target = after;
				else if (ev.key === "Tab" && !ev.shiftKey) target = part(toolbar, "zotero-tb-search") || doc.getElementById("zotero-tb-search");
				else if (ev.key === "Tab") {
					// Shift+Tab as from Zotero's own buttons in this row: to the collection search
					let search = part(toolbar.closest("library-view"), "zotero-tb-collections-search") || doc.getElementById("zotero-tb-collections-search");
					if (search) search.click();
				}
				// The last button in the row: ArrowNext stays; anything else (Enter, Space, ArrowDown opens the menu) is the button's own
				else if (ev.key !== next) return;
			}
			else {
				return;
			}
			if (target) target.focus();
			ev.preventDefault();
			ev.stopPropagation();
		};
	}

	// ---------- lifecycle ----------

	function init(opts = {}) {
		rootURI = opts.rootURI || rootURI;
		chromeRegistered = !!opts.chrome;
	}

	/**
	 * One of Zotero's elements inside a toolbar or library view. Only a window's first view keeps the plain
	 * IDs; the others append their tab's ID, and in Zotero 11 every one has its plain ID as a class.
	 */
	function part(parent, id) {
		return (parent && parent.querySelector(`#${id}, .${id}`)) || null;
	}

	/** The items toolbar of every library view in a window: Zotero 11's views, else Zotero 10's only one. */
	function toolbarsOf(win) {
		let views = win.ZoteroPane && win.ZoteroPane.libraryViews;
		let found = views ? [...views].map(viewToolbar) : [];
		found.push(win.document.getElementById(TOOLBAR_ID));
		return [...new Set(found.filter(Boolean))];
	}

	function viewToolbar(view) {
		return (view && view.getElement && view.getElement(TOOLBAR_ID)) || null;
	}

	function addStylesheet(doc) {
		if (doc.getElementById(STYLE_ID)) return;
		let link = doc.createElementNS(HTML_NS, "link");
		link.id = STYLE_ID;
		link.setAttribute("rel", "stylesheet");
		link.setAttribute("href", stylesheetURL());
		doc.documentElement.append(link);
	}

	/** Add the button to one items toolbar (once; again after a removal). */
	function addTo(win, toolbar) {
		let doc = win.document;
		removeFrom(win, toolbar);
		// Left by an earlier copy of the plugin that is no longer running
		for (let old of toolbar.querySelectorAll(`#${BUTTON_ID}, .${BUTTON_CLASS}`)) old.remove();
		addStylesheet(doc);
		let button = xul(doc, "toolbarbutton");
		// Zotero's own rule for IDs: plain in the window's first toolbar, with a suffix in the others
		let suffix = doc.getElementById(BUTTON_ID) ? "-" + toolbar.id : "";
		button.id = BUTTON_ID + suffix;
		button.className = `zotero-tb-button ${BUTTON_CLASS}`;
		// Like Zotero's buttons in this row: focus moves with the arrow keys (keyHandler), not Tab
		button.setAttribute("tabindex", "-1");
		button.setAttribute("type", "menu");
		button.setAttribute("wantdropmarker", "true");
		// The product name, the same in every language
		button.setAttribute("tooltiptext", "ZotMax");
		button.setAttribute("aria-label", "ZotMax");
		let popup = buildPopup(doc, win);
		popup.id = POPUP_ID + suffix;
		button.append(popup);
		let after = part(toolbar, AFTER_ID);
		if (after && after.parentNode === toolbar) after.after(button);
		else toolbar.append(button);
		applySwitch(button);

		let onKeyDown = keyHandler(toolbar, button);
		toolbar.addEventListener("keydown", onKeyDown);
		let observers = [];
		if (Zotero.Prefs.registerObserver) {
			observers.push(Zotero.Prefs.registerObserver(SWITCH_PREF, () => applySwitch(button), true));
			// Another identity: the menu is rebuilt now (it is also rebuilt on every open)
			observers.push(Zotero.Prefs.registerObserver(identityPref(), () => {
				try {
					update(popup, win);
				}
				catch (e) {
					log(e);
				}
			}, true));
		}
		if (!windows.has(win)) windows.set(win, new Map());
		windows.get(win).set(toolbar, { button, onKeyDown, observers });
		return button;
	}

	/** Take the button, its key handler and pref observers out of one toolbar. */
	function removeFrom(win, toolbar) {
		let toolbars = windows.get(win);
		let state = toolbars && toolbars.get(toolbar);
		if (!state) return;
		toolbar.removeEventListener("keydown", state.onKeyDown);
		if (Zotero.Prefs.unregisterObserver) {
			for (let o of state.observers) Zotero.Prefs.unregisterObserver(o);
		}
		state.button.remove();
		toolbars.delete(toolbar);
		if (!toolbars.size) windows.delete(win);
	}

	/**
	 * Add the button to every items toolbar a main window has now (once each; again after remove()).
	 * Returns the first button, or null while the window has no library view yet (Zotero 11: addView follows).
	 */
	function add(win) {
		if (!win || !win.document) return null;
		let toolbars = toolbarsOf(win);
		if (!toolbars.length) {
			Zotero.debug(`ZotMax: no #${TOOLBAR_ID} in this window yet; the button comes with its library view`);
			return null;
		}
		remove(win);
		return toolbars.map(toolbar => addTo(win, toolbar))[0];
	}

	/** Zotero 11: a library view finished loading (a new tab, a new window, or a tab loaded again). */
	function addView(win, view) {
		let toolbar = win && win.document && viewToolbar(view);
		if (!toolbar) return null;
		// startup() and the hook can both see the same view
		let state = windows.has(win) && windows.get(win).get(toolbar);
		return state && toolbar.contains(state.button) ? state.button : addTo(win, toolbar);
	}

	/** Zotero 11: a library view goes away (its elements with it). */
	function removeView(win, view) {
		let toolbars = windows.get(win);
		if (!toolbars) return;
		let toolbar = viewToolbar(view);
		if (toolbar) removeFrom(win, toolbar);
		// The view may already be out of the document: drop what is no longer in it
		for (let known of [...(windows.get(win) || new Map()).keys()]) {
			if (!known.isConnected) removeFrom(win, known);
		}
	}

	/** Take the buttons, the stylesheet, key handlers and pref observers out of a window. */
	function remove(win) {
		if (!win) return;
		for (let toolbar of [...(windows.get(win) || new Map()).keys()]) removeFrom(win, toolbar);
		let doc = win.document;
		if (!doc) return;
		for (let button of doc.querySelectorAll(`#${BUTTON_ID}, .${BUTTON_CLASS}`)) button.remove();
		let link = doc.getElementById(STYLE_ID);
		if (link) link.remove();
	}

	/** Every window still holding the button (after shutdown: none). */
	function shutdown() {
		for (let win of [...windows.keys()]) remove(win);
	}

	(root.ZB = root.ZB || {}).toolbar = {
		BUTTON_ID, BUTTON_CLASS, POPUP_ID, STYLE_ID, SWITCH_PREF, identityPref,
		init, add, addView, removeView, remove, shutdown, update, selection,
		get windowCount() { return windows.size; },
	};
})(this);
