/*
 * Işıldak, launcher controller
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Connects settings, hotkeys, the panel and the result providers:
 *
 *   hotkey ─▶ open() ─▶ panel
 *   typing ─▶ (debounce) ─▶ search() ─▶ groups ─▶ draw() ─▶ panel.showRows
 *   keys   ─▶ onCommand() ─▶ move / activate / preview / leave mode…
 *
 * A "mode" (clipboard, files, AI…) replaces the main search with a single
 * source; see modes.js and modes-dev.js.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";
import St from "gi://St";

import * as Main from "resource:///org/gnome/shell/ui/main.js";

import { allCommands, makeCommandItems } from "../commands.js";
import { historyKey, itemKey, KIND_NAMES, actionsOf, assemble, copyToClipboard, runAction } from "../items.js";
import { createModes, matchPrefix } from "../modes.js";
import { createDevModes } from "../modes-dev.js";
import { buildPreview } from "../preview.js";
import { findApps, suggestedApps } from "../providers/apps.js";
import { calculatorItem, conversionItem, webItem } from "../providers/quick.js";
import { expandSnippet, usesClipboard } from "../snippets.js";
import { Hotkeys, launcherHotkeys, SAFE_HOTKEY } from "../hotkeys.js";
import { Indicator } from "../ui/indicator.js";
import { LauncherPanel } from "../ui/panel.js";
import { createRow } from "../ui/row.js";
import { isManageable } from "../windows/manager.js";
import { Backends } from "./backends.js";

const NAME = "Işıldak";
const TYPING_PAUSE_MS = 40;
const REOPEN_GUARD_MS = 200; // ignore a second hotkey press within this time
const PREVIEW_PAUSE_MS = 70;
const MODE_ROWS = 150;
const FILES_WHEN_APPS_AT_MOST = 4;
const PASTE_AFTER_CLOSE_MS = 90;

/** GNOME accent names → the colours GNOME paints them with. */
const ACCENT_COLOURS = {
  blue: "#3584e4", teal: "#2190a4", green: "#3a944a", yellow: "#c88800", orange: "#ed5b00",
  red: "#e62d42", pink: "#d56199", purple: "#9141ac", slate: "#6f8396",
};

/** Section heading for each kind of row in the main search. */
const SECTION_OF = {
  recent: "Suggestions", calc: "Calculator", unit: "Calculator", currency: "Calculator", snippet: "Snippets",
  app: "Applications", project: "Projects", command: "Commands", file: "Files", folder: "Files", web: "Search", ai: "Search",
};

/** settings key → [look property, getter] for keys that only change appearance */
const LOOK_KEYS = {
  "launcher-width": ["width", "int"], "top-offset-percent": ["topOffsetPercent", "int"], "corner-radius": ["cornerRadius", "int"],
  "entry-font-size": ["entryFontSize", "int"], theme: ["theme", "string"], "background-color": ["backgroundColor", "string"],
  "selection-color": ["selectionColor", "string"], "selection-style": ["selectionStyle", "string"], "dim-background": ["dimBackground", "int"],
  "animation-duration": ["animationMs", "int"], "show-entry-icon": ["showEntryIcon", "boolean"], "entry-icon-size": ["entryIconSize", "int"],
  "search-placeholder-text": ["placeholder", "string"], "show-footer": ["showFooter", "boolean"], "preview-width": ["previewWidth", "int"],
};

/** keys that change which rows appear or how they are drawn */
const RESULT_KEYS = new Set([
  "max-results", "result-icon-size", "compact-rows", "show-type-labels", "show-quick-select-hints", "show-recent-on-empty",
  "show-section-headers", "enable-frecency", "enable-apps", "enable-calculator", "enable-units", "enable-currency",
  "default-currency", "enable-files", "file-min-query-length", "enable-web", "search-engine-url", "enable-window-commands",
  "clipboard-paste-on-select", "enable-system-commands", "file-search-roots", "file-search-excludes", "file-search-hidden",
  "snippets", "enable-projects", "enable-github", "enable-scripts", "ai-in-search", "ai-model",
]);
const HEIGHT_KEYS = new Set(["max-results", "result-icon-size", "compact-rows", "show-section-headers"]);

export class LauncherController {
  /** @param {import("resource:///org/gnome/shell/extensions/extension.js").Extension} extension */
  constructor(extension, settings) {
    this.extension = extension;
    this.settings = settings;
    this.items = [];
    this.cursor = 0;
    this.mode = null;
    this._modeFromHotkey = false; // Esc closes instead of returning to the main search
    this._lastToggle = 0;
    this._lastQuery = "";
    this._targetWindow = null;
    this._typingId = 0;
    this._previewId = 0;
    this._previewFor = null;
    this._searchCancel = null;
    this._previewCancel = null;
    this._keepSelection = null;
    this._indicator = null;
  }

  /* ───────────── lifecycle ───────────── */

  start() {
    const shell = {
      notify: (title, body) => Main.notify(title, body ?? ""),
      osd: (icon, label) => Main.osdWindowManager.showAll(Gio.ThemedIcon.new(icon), label, null, null),
      lock: () => Main.screenShield?.lock(true),
    };
    this.backends = new Backends(this.settings, shell);
    const b = this.backends;

    this._desktop = new Gio.Settings({ schema_id: "org.gnome.desktop.interface" });
    this.panel = new LauncherPanel(this._look());
    this.panel.on = {
      query: () => this._scheduleSearch(),
      command: (command) => this._onCommand(command),
      dismiss: () => this.close(),
    };

    const refresh = () => this._refreshKeepingSelection();
    this.modes = createModes({
      settings: this.settings,
      clipboard: b.clipboard,
      services: b.services,
      packages: b.packages,
      pasteEntry: (entry) => this._paste(entry),
      copyText: copyToClipboard,
      useSnippet: (text, how) => this._useSnippet(text, how),
      notify: shell.notify,
      refresh,
    });
    this.devModes = createDevModes({
      settings: this.settings,
      projects: b.projects,
      github: b.github,
      scripts: b.scripts,
      chat: b.chat,
      copyText: copyToClipboard,
      pasteText: (text) => this._paste({ kind: "text", text }),
      readClipboard: (cb) => St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_c, text) => cb(text)),
      osd: shell.osd,
      notify: shell.notify,
      refresh,
      enterMode: (mode, text) => this.enterMode(mode, text),
      clearEntry: () => {
        if (this.panel.isOpen) this.panel.query = "";
      },
      openPreferences: () => {
        this.close();
        this.extension.openPreferences();
      },
    });
    for (const id of ["projects", "github", "terminal", "ai"]) this.modes[id] = this.devModes[id];

    b.clipboard.onChanged = () => this.mode?.id === "clipboard" && refresh();
    b.chat.onChange = () => this.mode?.id === "ai" && refresh();

    this.hotkeys = new Hotkeys();
    this._bindHotkeys();
    this._watch = [
      [this.settings, this.settings.connect("changed", (_s, key) => this._onSetting(key))],
      [this._desktop, this._desktop.connect("changed", (_s, key) => {
        if (key === "color-scheme" || key === "accent-color") this.panel.configure(this._look());
      })],
    ];
    this._showIndicator(this.settings.get_boolean("show-panel-icon"));
  }

  stop() {
    for (const id of [this._typingId, this._previewId]) if (id) GLib.Source.remove(id);
    this._typingId = this._previewId = 0;
    this._searchCancel?.cancel();
    this._previewCancel?.cancel();
    for (const [object, id] of this._watch ?? []) object.disconnect(id);
    this._watch = [];
    this._showIndicator(false);
    this.hotkeys?.destroy();
    this.backends?.close();
    this.panel?.destroyLater();
    this.items = [];
    this._targetWindow = null;
  }

  /* ───────────── appearance ───────────── */

  _look() {
    const look = {};
    for (const [key, [prop, kind]] of Object.entries(LOOK_KEYS)) look[prop] = this.settings[`get_${kind}`](key);
    const scheme = this._desktop.get_string("color-scheme");
    look.resolvedTheme = look.theme === "system" ? (scheme === "prefer-dark" ? "dark" : "light") : look.theme;
    let accent = "blue";
    try {
      accent = this._desktop.get_string("accent-color");
    } catch (_error) {} // GNOME before 47 has no accent colours
    look.accentColor = ACCENT_COLOURS[accent] ?? ACCENT_COLOURS.blue;
    look.resultsMaxHeight = this._listHeight();
    return look;
  }

  /** Height for `max-results` rows plus room for a few section headings. */
  _listHeight() {
    const s = this.settings;
    const icon = s.get_int("result-icon-size");
    const row = s.get_boolean("compact-rows") ? Math.max(icon, 20) + 11 : Math.max(icon, 36) + 14;
    const headings = s.get_boolean("show-section-headers") ? 4 * 30 : 0;
    return s.get_int("max-results") * row + headings + 16;
  }

  _onSetting(key) {
    const b = this.backends;
    if (key in LOOK_KEYS) return this.panel.configure(this._look());
    switch (key) {
      case "shortcut-key":
      case "clipboard-shortcut":
        return this._bindHotkeys();
      case "show-panel-icon":
        return this._showIndicator(this.settings.get_boolean(key));
      case "enable-clipboard-history":
        return b.clipboard.syncEnabled();
      case "clipboard-limit":
        return b.clipboard.setLimit(this.settings.get_int(key));
      case "clipboard-clear-request":
        b.clipboard.clear();
        return Main.notify(NAME, "Clipboard history cleared (pinned entries kept)");
      case "history-clear-request":
        b.history.forget();
        return Main.notify(NAME, "Launch history cleared");
      case "script-dirs":
        return b.scripts.reconfigure();
    }
    if (!RESULT_KEYS.has(key)) return;
    if (HEIGHT_KEYS.has(key)) this.panel.configure(this._look());
    if (this.panel.isOpen) {
      this.items = [];
      this.panel.clearRows();
      this.search();
    }
  }

  /* ───────────── hotkeys and top bar ───────────── */

  _bindHotkeys() {
    this.hotkeys.releaseAll();
    for (const accel of this.settings.get_strv("clipboard-shortcut").filter(Boolean)) {
      if (!this.hotkeys.bind(accel, () => this.toggle(this.modes.clipboard)))
        Main.notify(NAME, `Clipboard shortcut ${accel} is already used by another binding`);
    }
    const wanted = launcherHotkeys(this.settings);
    const refused = wanted.filter((accel) => !this.hotkeys.bind(accel, () => this.toggle()));
    if (refused.length < wanted.length) {
      if (refused.length) Main.notify(NAME, `Shortcut ${refused.join(", ")} is already used by another binding`);
    } else if (this.hotkeys.bind(SAFE_HOTKEY, () => this.toggle())) {
      Main.notify(NAME, `${wanted.join(", ")} is unavailable; using ${SAFE_HOTKEY} instead`);
    } else {
      console.error(`[${NAME}] no shortcut could be registered`);
    }
  }

  _showIndicator(wanted) {
    if (wanted && !this._indicator) {
      this._indicator = new Indicator(() => this.toggle());
      Main.panel.addToStatusArea("isildak", this._indicator, -1, "right");
    } else if (!wanted && this._indicator) {
      this._indicator.destroy();
      this._indicator = null;
    }
  }

  /* ───────────── opening and closing ───────────── */

  /** Hotkey/top-bar entry point. `mode` opens straight into that mode. */
  toggle(mode = null) {
    const now = Date.now();
    if (now - this._lastToggle < REOPEN_GUARD_MS) return;
    this._lastToggle = now;
    if (mode?.id === "clipboard" && !this.backends.clipboard.enabled) {
      Main.notify(NAME, "Clipboard history is turned off in Işıldak's settings");
      return;
    }
    if (!this.panel.isOpen) this.open(mode);
    else if (this.mode === mode) this.close();
    else this.enterMode(mode, "", { fromHotkey: !!mode });
  }

  _monitorToUse() {
    const where = this.settings.get_string("open-on-monitor");
    if (where === "focused-window" && global.display.focus_window) return global.display.focus_window.get_monitor();
    if (where === "primary") return Main.layoutManager.primaryIndex;
    return global.display.get_current_monitor();
  }

  open(mode = null) {
    // The launcher never takes window focus, so this is the window the user
    // was working in: where window commands and pastes go.
    const focused = global.display.focus_window;
    this._targetWindow = isManageable(focused) ? focused : null;
    const s = this.settings;
    if (s.get_boolean("enable-system-commands")) this.backends.system.refresh();
    if (s.get_boolean("enable-projects")) this.backends.projects.refresh();
    this.backends.chat.refreshKeyState();

    const keepText = !mode && s.get_boolean("remember-last-query") && this._lastQuery !== "";
    this.items = [];
    this.cursor = 0;
    this.mode = mode;
    this._modeFromHotkey = !!mode;
    this.panel.setMode(mode);
    this.panel.setPreviewVisible(this._autoPreview(mode));
    this.panel.open(this._monitorToUse(), { keepText });
    this.search();
  }

  close() {
    if (!this.panel.isOpen) return;
    if (!this.mode) this._lastQuery = this.panel.query;
    if (this._typingId) GLib.Source.remove(this._typingId);
    this._typingId = 0;
    this._searchCancel?.cancel();
    this._previewCancel?.cancel();
    this.backends.files.cancel();
    this.panel.close();
  }

  _autoPreview(mode) {
    return !!mode?.autoPreview && this.settings.get_boolean("auto-preview");
  }

  /** Switches to `mode` (null = main search) with optional starting text. */
  enterMode(mode, text = "", { fromHotkey = false } = {}) {
    this.mode = mode;
    this._modeFromHotkey = fromHotkey;
    if (mode?.id === "services") this.backends.services.invalidate();
    this.panel.setMode(mode);
    this.panel.setPreviewVisible(this._autoPreview(mode));
    this.items = [];
    this.panel.clearRows();
    if (this.panel.query !== text) this.panel.query = text; // fires a search
    else this.search();
  }

  /* ───────────── searching ───────────── */

  _scheduleSearch() {
    if (this._typingId) GLib.Source.remove(this._typingId);
    this._typingId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this.mode?.debounceMs ?? TYPING_PAUSE_MS, () => {
      this._typingId = 0;
      this.search();
      return GLib.SOURCE_REMOVE;
    });
  }

  /** Runs the current query and draws the results (some may arrive later). */
  search() {
    if (!this.panel?.isOpen) return;
    const raw = this.panel.query;
    const query = raw.trim();
    this.cursor = 0;
    this._searchCancel?.cancel();
    const cancellable = (this._searchCancel = new Gio.Cancellable());

    if (this.mode) {
      this._searchMode(this.mode, query, cancellable);
      return;
    }
    // "fd report", "rg TODO", ">ls": jump into a mode
    const jump = matchPrefix(this.modes, raw);
    if (jump && (jump.mode.id !== "clipboard" || this.backends.clipboard.enabled)) {
      this.enterMode(jump.mode, jump.rest);
      return;
    }
    const ticket = this.backends.files.newTicket();
    if (query === "") {
      this._draw(this._suggestions());
      return;
    }
    const groups = this._gather(query);
    if (this._wantFiles(query, groups.apps.length)) {
      groups.files = this.backends.files.remembered(query);
      this.backends.files.search(query, ticket).then((rows) => {
        if (rows === null || cancellable.is_cancelled()) return;
        groups.files = rows;
        this._draw(groups);
      }).catch((error) => console.debug(`[${NAME}] file search failed: ${error.message}`));
    }
    this._draw(groups);
  }

  _searchMode(mode, query, cancellable) {
    const wrap = (rows) => ({ apps: rows ?? [] });
    let answer;
    try {
      answer = mode.search(query, { cancellable });
    } catch (error) {
      console.error(`[${NAME}] ${mode.id} search failed: ${error}`);
      return;
    }
    this._draw(wrap(answer.items));
    answer.promise?.then((rows) => {
      if (!cancellable.is_cancelled() && this.mode === mode && this.panel.isOpen) this._draw(wrap(rows));
    }).catch((error) => console.debug(`[${NAME}] ${mode.id} search failed: ${error.message}`));
  }

  _suggestions() {
    const s = this.settings;
    if (!s.get_boolean("show-recent-on-empty") || !s.get_boolean("enable-frecency") || !s.get_boolean("enable-apps")) return {};
    return { recent: suggestedApps(this.backends.apps.records, this.backends.history.ranking, s.get_int("max-results")) };
  }

  /** Every synchronous source for a typed query. */
  _gather(query) {
    const s = this.settings;
    const b = this.backends;
    const ranking = s.get_boolean("enable-frecency") ? b.history.ranking : null;
    const groups = { apps: s.get_boolean("enable-apps") ? findApps(b.apps.records, query, ranking) : [] };

    const answers = [];
    if (s.get_boolean("enable-calculator")) answers.push(calculatorItem(query));
    const units = s.get_boolean("enable-units");
    const currency = s.get_boolean("enable-currency");
    if (units || currency) {
      const rates = b.rates.current;
      answers.push(conversionItem(query, {
        units,
        currency,
        defaultCurrency: s.get_string("default-currency").toUpperCase(),
        rates: rates ? { ...rates, isFresh: b.rates.isFresh } : null,
        ratesFailed: b.rates.recentlyFailed,
        needRates: () => this._loadRates(query),
      }));
    }
    groups.calculator = answers.filter(Boolean);

    // an exact snippet keyword ("sig") outranks apps; weaker hits sit with commands
    const snippets = this.modes.snippets.rootItems(query);
    groups.priority = snippets.filter((sn) => sn.score >= 3000);
    groups.commands = [
      ...snippets.filter((sn) => sn.score < 3000),
      ...this.devModes.projects.rootItems(query),
      ...makeCommandItems(query, this._commands(), ranking),
    ];

    groups.web = s.get_boolean("enable-web") ? [webItem(query, s.get_string("search-engine-url"))] : [];
    const askClaude = this.devModes.aiRootItem(query);
    if (askClaude) groups.web.push(askClaude);
    return groups;
  }

  _wantFiles(query, appCount) {
    const s = this.settings;
    return s.get_boolean("enable-files") && appCount <= FILES_WHEN_APPS_AT_MOST && query.length >= s.get_int("file-min-query-length");
  }

  /** Exchange rates load in the background; redraw only if something new arrived. */
  _loadRates(query) {
    const before = this.backends.rates.current;
    this.backends.rates.ensure().then((after) => {
      if (after !== before && this.panel.isOpen && this.panel.query.trim() === query) this.search();
    }).catch(() => {});
  }

  _commands() {
    const s = this.settings;
    const b = this.backends;
    const win = this._targetWindow;
    return allCommands({
      windowTitle: win && isManageable(win) ? win.get_title() ?? "" : null,
      windowCommands: s.get_boolean("enable-window-commands"),
      clipboard: b.clipboard.enabled,
      modes: Object.values(this.modes).filter((m) => m.id !== "clipboard" && (m.id !== "github" || s.get_boolean("enable-github"))),
      system: s.get_boolean("enable-system-commands") ? b.system.commands() : [],
      extra: this.devModes.scriptCommands(),
      hooks: {
        openMode: (id) => this.enterMode(this.modes[id]),
        openClipboard: () => this.enterMode(this.modes.clipboard),
        clearClipboard: () => b.clipboard.clear(),
        runWindowAction: (id) => {
          this.close();
          b.windows.run(id, win);
        },
        openPreferences: () => this.extension.openPreferences(),
      },
    });
  }

  /** Re-runs the search, then puts the cursor back on the same item if present. */
  _refreshKeepingSelection() {
    if (!this.panel.isOpen) return;
    this._keepSelection = { id: this.items[this.cursor]?.id ?? null, index: this.cursor };
    this.search();
  }

  /* ───────────── drawing ───────────── */

  _draw(groups) {
    const s = this.settings;
    const items = assemble(groups, this.mode ? MODE_ROWS : s.get_int("max-results"));
    this.items = items;

    if (this._keepSelection && items.some((i) => i.type !== "info")) {
      const at = items.findIndex((i) => i.id && i.id === this._keepSelection.id);
      this.cursor = at >= 0 ? at : Math.min(this._keepSelection.index, items.length - 1);
      this._keepSelection = null;
    }
    this.cursor = Math.max(0, Math.min(this.cursor, items.length - 1));
    if (items.length === 0) {
      this.panel.clearRows();
      return;
    }

    let lastSection = null;
    const headings = !this.mode && s.get_boolean("show-section-headers");
    for (const item of items) {
      const section = headings ? SECTION_OF[item.type] ?? "Results" : null;
      item.sectionHeader = section !== lastSection ? section : null;
      lastSection = section;
    }

    const look = {
      iconSize: s.get_int("result-icon-size"),
      compact: s.get_boolean("compact-rows"),
      kindLabels: s.get_boolean("show-type-labels"),
      quickKeys: s.get_boolean("show-quick-select-hints"),
    };
    const keys = items.map((i) => `${itemKey(i)}#${i.sectionHeader ?? ""}`);
    this.panel.showRows(items, keys, this.cursor, (position, item) => createRow(item, {
      ...look,
      position,
      onClick: () => {
        this.cursor = position;
        this._activate("primary");
      },
    }));
    this._afterCursorMove();
  }

  _afterCursorMove() {
    this.panel.highlight(this.cursor);
    const item = this.items[this.cursor];
    if (!item) {
      this.panel.setActions(null);
      return;
    }
    const actions = actionsOf(item);
    let note = KIND_NAMES[item.type] ?? "";
    if (item.type === "recent") note = "Frequently used";
    else if (this.mode) note = this.mode.hint;
    else if (item.type === "file" || item.type === "folder") note = `${note}   ·   Preview  Ctrl+Y`;
    this.panel.setActions({ left: note, primary: actions?.primary?.label, secondary: actions?.secondary?.label });
    this._schedulePreview();
  }

  /* ───────────── Quick Look ───────────── */

  _schedulePreview() {
    const target = this.items[this.cursor]?.id ?? this.cursor;
    // streaming updates arrive every few ms for the same row: throttle, don't restart
    if (this._previewId && target === this._previewFor) return;
    this._previewFor = target;
    if (this._previewId) GLib.Source.remove(this._previewId);
    this._previewId = 0;
    if (!this.panel.previewVisible) return;
    this._previewId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PREVIEW_PAUSE_MS, () => {
      this._previewId = 0;
      this._showPreview();
      return GLib.SOURCE_REMOVE;
    });
  }

  _showPreview() {
    this._previewCancel?.cancel();
    const cancellable = (this._previewCancel = new Gio.Cancellable());
    const item = this.items[this.cursor];
    buildPreview(item, { size: this.settings.get_int("preview-width") - 60, cancellable }).then((widget) => {
      if (cancellable.is_cancelled() || !this.panel.previewVisible) return widget?.destroy();
      this.panel.setPreview(widget, { toEnd: !!item?.preview?.scrollToEnd });
    }).catch((error) => {
      if (cancellable.is_cancelled() || !this.panel.previewVisible) return;
      console.debug(`[${NAME}] preview failed: ${error.message}`);
      this.panel.setPreview(null);
    });
  }

  /* ───────────── keyboard ───────────── */

  /** Returns false to let the key reach the text field instead. */
  _onCommand(command) {
    switch (command.type) {
      case "move":
        return this._move(command.step) ?? true;
      case "edge":
        this._moveTo(command.end ? this.items.length - 1 : 0);
        return true;
      case "quick":
        if (command.index < this.items.length) {
          this.cursor = command.index;
          this._activate("primary");
        }
        return true;
      case "activate":
        this._activate(command.which);
        return true;
      case "preview":
        this.panel.setPreviewVisible(!this.panel.previewVisible);
        this._previewFor = null;
        this._schedulePreview();
        return true;
      case "back":
        if (!this.mode) return false;
        this.enterMode(null);
        return true;
      case "item-action": {
        const run = this.items[this.cursor]?.itemActions?.[command.id];
        if (!run) return false;
        run();
        return true;
      }
      case "escape":
        if (this.mode?.onEscape?.()) return true; // e.g. stop a streaming answer
        if (this.settings.get_boolean("escape-clears-first") && this.panel.query !== "") this.panel.query = "";
        else if (this.mode && !this._modeFromHotkey) this.enterMode(null);
        else this.close();
        return true;
    }
    return true;
  }

  /** One step wraps around the list; page jumps stop at the ends. */
  _move(step) {
    const count = this.items.length;
    if (!count) return;
    this._moveTo(Math.abs(step) === 1 ? (this.cursor + step + count) % count : Math.max(0, Math.min(count - 1, this.cursor + step)));
  }

  _moveTo(index) {
    if (!this.items.length) return;
    this.cursor = Math.max(0, Math.min(this.items.length - 1, index));
    this._afterCursorMove();
  }

  _activate(which) {
    if (!this.panel.isOpen) return;
    const item = this.items[this.cursor];
    if (!item || !actionsOf(item)?.[which]) return; // info rows do nothing
    let outcome = null;
    try {
      outcome = runAction(item, which, {
        settings: this.settings,
        setQuery: (text) => {
          this.panel.query = text;
        },
      });
      const key = historyKey(item);
      if (key && this.settings.get_boolean("enable-frecency")) this.backends.history.note(key);
    } catch (error) {
      console.error(`[${NAME}] action failed: ${error}`);
    }
    if (!outcome?.keepOpen) this.close();
  }

  /* ───────────── pasting ───────────── */

  _paste(entry) {
    this.backends.clipboard.paste(entry, {
      window: this._targetWindow,
      delayMs: this.settings.get_int("animation-duration") + PASTE_AFTER_CLOSE_MS,
    });
  }

  /** Fills in placeholders (reading the clipboard when needed), then pastes or copies. */
  _useSnippet(text, how) {
    const deliver = (clipboardText) => {
      const entry = { kind: "text", text: expandSnippet(text, { clipboard: clipboardText ?? "" }) };
      if (how === "paste") this._paste(entry);
      else this.backends.clipboard.copy(entry);
    };
    if (usesClipboard(text)) St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_c, clip) => deliver(clip));
    else deliver("");
  }
}
