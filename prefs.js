/*
 * Işıldak, preferences
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 */

import Adw from "gi://Adw";
import Gdk from "gi://Gdk";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Gtk from "gi://Gtk";

import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";

import { AccelButton } from "./lib/prefs/accel-button.js";
import { DEFAULT_SYSTEM_PROMPT } from "./lib/ai/chat.js";
import { clearSecret, lookupSecret, storeSecret } from "./lib/ai/secret.js";
import { createSampleScript } from "./lib/scripts/loader.js";
import { TERMINALS } from "./lib/terminal-commands.js";

const SCHEMA_ID = "org.gnome.shell.extensions.isildak";
const DEFAULT_SELECTION_COLOR = "rgba(0, 122, 255, 0.9)";

/** GNOME keybinding schemas checked for shortcut conflicts. */
const GNOME_BINDING_SCHEMAS = [
  "org.gnome.desktop.wm.keybindings",
  "org.gnome.shell.keybindings",
  "org.gnome.mutter.keybindings",
  "org.gnome.mutter.wayland.keybindings",
];

const SEARCH_ENGINES = [
  ["Google", "https://www.google.com/search?q=%s"],
  ["DuckDuckGo", "https://duckduckgo.com/?q=%s"],
  ["Brave Search", "https://search.brave.com/search?q=%s"],
  ["Bing", "https://www.bing.com/search?q=%s"],
  ["Startpage", "https://www.startpage.com/do/search?q=%s"],
  ["Kagi", "https://kagi.com/search?q=%s"],
  ["Ecosia", "https://www.ecosia.org/search?q=%s"],
];

const CURRENCIES = [
  "AUD", "BGN", "BRL", "CAD", "CHF", "CNY", "CZK", "DKK", "EUR", "GBP",
  "HKD", "HUF", "IDR", "ILS", "INR", "ISK", "JPY", "KRW", "MXN", "MYR",
  "NOK", "NZD", "PHP", "PLN", "RON", "SEK", "SGD", "THB", "TRY", "USD", "ZAR",
];

/** CSS colour string → Gdk.RGBA, falling back when it doesn't parse. */
function rgbaFrom(css, fallback = DEFAULT_SELECTION_COLOR) {
  const colour = new Gdk.RGBA();
  return colour.parse(css || "") ? colour : (colour.parse(fallback), colour);
}

/** Gdk.RGBA → "rgba(r, g, b, a)" as stored in the settings. */
function cssFrom(rgba) {
  const channel = (v) => Math.round(v * 255);
  return `rgba(${channel(rgba.red)}, ${channel(rgba.green)}, ${channel(rgba.blue)}, ${Math.round(rgba.alpha * 100) / 100})`;
}

function normalizeAccel(accel) {
  if (!accel) return "";
  const [ok, key, mods] = Gtk.accelerator_parse(accel);
  return ok && key ? Gtk.accelerator_name(key, mods) : "";
}

/** [{schemaId, key, accel}] of GNOME bindings that use one of `accels`. */
export function findConflicts(accels) {
  const wanted = new Set(accels.map(normalizeAccel).filter(Boolean));
  if (wanted.size === 0) return [];
  const source = Gio.SettingsSchemaSource.get_default();
  const conflicts = [];
  for (const schemaId of GNOME_BINDING_SCHEMAS) {
    const schema = source.lookup(schemaId, true);
    if (!schema) continue;
    const settings = new Gio.Settings({ settings_schema: schema });
    for (const key of schema.list_keys()) {
      if (schema.get_key(key).get_value_type().dup_string() !== "as") continue;
      for (const accel of settings.get_strv(key)) {
        if (wanted.has(normalizeAccel(accel))) conflicts.push({ schemaId, key, accel, settings });
      }
    }
  }
  return conflicts;
}

/* ───────────── row helpers ───────────── */

function switchRow(settings, key, title, subtitle = "") {
  const row = new Adw.SwitchRow({ title, subtitle });
  settings.bind(key, row, "active", Gio.SettingsBindFlags.DEFAULT);
  return row;
}

function spinRow(settings, key, title, subtitle, lower, upper, step = 1) {
  const row = new Adw.SpinRow({
    title,
    subtitle,
    adjustment: new Gtk.Adjustment({ lower, upper, step_increment: step, page_increment: step * 5 }),
  });
  settings.bind(key, row, "value", Gio.SettingsBindFlags.DEFAULT);
  return row;
}

function comboRow(settings, key, title, subtitle, options) {
  const row = new Adw.ComboRow({
    title,
    subtitle,
    model: Gtk.StringList.new(options.map(([, label]) => label)),
  });
  // Programmatic selection must not write back: a value outside `options`
  // (e.g. a custom model id) would otherwise be replaced by the first option.
  let syncing = false;
  const sync = () => {
    const index = options.findIndex(([value]) => value === settings.get_string(key));
    syncing = true;
    row.selected = Math.max(0, index);
    syncing = false;
  };
  sync();
  row.connect("notify::selected", () => {
    if (syncing) return;
    const value = options[row.selected]?.[0];
    if (value !== undefined && value !== settings.get_string(key)) settings.set_string(key, value);
  });
  settings.connect(`changed::${key}`, sync);
  return row;
}

function entryRow(settings, key, title, transform = (text) => text) {
  const row = new Adw.EntryRow({ title, show_apply_button: true });
  row.text = settings.get_string(key);
  row.connect("apply", () => {
    const value = transform(row.text);
    settings.set_string(key, value);
    row.text = value;
  });
  settings.connect(`changed::${key}`, () => {
    if (row.text !== settings.get_string(key)) row.text = settings.get_string(key);
  });
  return row;
}

function colorRow(settings, key, title, subtitle, { fallback, resettable = false }) {
  const row = new Adw.ActionRow({ title, subtitle });
  const button = new Gtk.ColorDialogButton({
    dialog: new Gtk.ColorDialog({ with_alpha: true }),
    rgba: rgbaFrom(settings.get_string(key), fallback),
    valign: Gtk.Align.CENTER,
  });
  button.connect("notify::rgba", () => {
    const css = cssFrom(button.rgba);
    if (css !== settings.get_string(key)) settings.set_string(key, css);
  });
  if (resettable) {
    const reset = new Gtk.Button({
      icon_name: "edit-undo-symbolic",
      tooltip_text: "Use theme color",
      valign: Gtk.Align.CENTER,
      css_classes: ["flat"],
    });
    reset.connect("clicked", () => settings.reset(key));
    row.add_suffix(reset);
  }
  row.add_suffix(button);
  return row;
}

/**
 * Adds a warning row with a "Release" button to `targetGroup` for every
 * GNOME binding that uses one of the shortcuts stored in `keys`.
 */
function watchConflicts(targetGroup, settings, keys) {
  let rows = [];
  const sync = () => {
    for (const row of rows) targetGroup.remove(row);
    const accels = keys.flatMap((key) => settings.get_strv(key));
    rows = findConflicts(accels).map((conflict) => {
      const row = new Adw.ActionRow({
        title: `${conflict.accel} is used by GNOME`,
        subtitle: `${conflict.schemaId.replace("org.gnome.", "")} → ${conflict.key}. Işıldak can't use it until it is released.`,
        css_classes: ["warning"],
      });
      row.add_prefix(new Gtk.Image({ icon_name: "dialog-warning-symbolic" }));
      const release = new Gtk.Button({ label: "Release", valign: Gtk.Align.CENTER, css_classes: ["destructive-action"] });
      release.connect("clicked", () => {
        const remaining = conflict.settings.get_strv(conflict.key).filter((a) => normalizeAccel(a) !== normalizeAccel(conflict.accel));
        conflict.settings.set_strv(conflict.key, remaining);
        sync();
      });
      row.add_suffix(release);
      targetGroup.add(row);
      return row;
    });
  };
  sync();
  for (const key of keys) settings.connect(`changed::${key}`, sync);
}

function shortcutRow(settings, key, title, subtitle = "", index = 0) {
  const row = new Adw.ActionRow({ title, subtitle });
  row.add_suffix(new AccelButton(settings, key, index));
  return row;
}

/** Comma-separated list row bound to an `as` key. */
function listRow(settings, key, title) {
  const row = new Adw.EntryRow({ title, show_apply_button: true });
  const sync = () => (row.text = settings.get_strv(key).join(", "));
  sync();
  row.connect("apply", () => {
    settings.set_strv(key, row.text.split(",").map((t) => t.trim()).filter(Boolean));
    sync();
  });
  settings.connect(`changed::${key}`, sync);
  return row;
}

function toolStatus(names) {
  const found = names.map((n) => [n, GLib.find_program_in_path(n)]).find(([, path]) => path);
  return found ? found[0] : null;
}

function group(title, description, rows) {
  const g = new Adw.PreferencesGroup({ title, description });
  for (const row of rows) g.add(row);
  return g;
}

function page(title, iconName, groups) {
  const p = new Adw.PreferencesPage({ title, icon_name: iconName });
  for (const g of groups) p.add(g);
  return p;
}

/* ───────────── preferences window ───────────── */

export default class Preferences extends ExtensionPreferences {
  fillPreferencesWindow(window) {
    const settings = this.getSettings(SCHEMA_ID);
    window.set_default_size(720, 760);
    window.search_enabled = true;

    window.add(this._generalPage(settings));
    window.add(this._appearancePage(settings));
    window.add(this._searchPage(settings));
    window.add(this._clipboardPage(settings));
    window.add(this._snippetsPage(settings));
    window.add(this._windowsPage(settings));
    window.add(this._developerPage(settings));
    window.add(this._aiPage(settings));
    window.add(this._aboutPage());
  }

  _generalPage(settings) {
    const main = new Adw.ActionRow({ title: "Open launcher", subtitle: "Main global shortcut" });
    main.add_suffix(new AccelButton(settings, "shortcut-key", 0));
    const alt = new Adw.ActionRow({ title: "Alternative shortcut", subtitle: "Optional second shortcut, e.g. Alt+Space" });
    alt.add_suffix(new AccelButton(settings, "shortcut-key", 1));

    const shortcutGroup = group("Shortcut", "Works on Wayland and X11: the shortcut is grabbed by GNOME Shell itself.", [main, alt]);
    watchConflicts(shortcutGroup, settings, ["shortcut-key"]);

    return page("General", "preferences-system-symbolic", [
      shortcutGroup,
      group("Behavior", "", [
        comboRow(settings, "open-on-monitor", "Open on", "Which monitor the launcher appears on", [
          ["mouse", "Monitor with the pointer"],
          ["focused-window", "Monitor of the focused window"],
          ["primary", "Primary monitor"],
        ]),
        switchRow(settings, "escape-clears-first", "Escape clears the query first", "Press Escape twice to close when text is typed"),
        switchRow(settings, "remember-last-query", "Remember last query", "Reopen with the previous text selected"),
        switchRow(settings, "show-panel-icon", "Top bar icon", "Show a search button on the right of the top bar"),
      ]),
    ]);
  }

  _appearancePage(settings) {
    return page("Appearance", "applications-graphics-symbolic", [
      group("Theme", "", [
        comboRow(settings, "theme", "Color theme", "System follows the GNOME Shell style", [
          ["system", "System"],
          ["dark", "Dark"],
          ["light", "Light"],
        ]),
        colorRow(settings, "background-color", "Background color", "Overrides the theme background", { fallback: "rgba(28, 28, 32, 0.97)", resettable: true }),
        comboRow(settings, "selection-style", "Selected row", "How the highlighted result is drawn", [
          ["subtle", "Subtle tint"],
          ["accent", "System accent color"],
          ["custom", "Custom color"],
        ]),
        colorRow(settings, "selection-color", "Custom selection color", "Used when “Selected row” is Custom", { fallback: DEFAULT_SELECTION_COLOR, resettable: true }),
        spinRow(settings, "dim-background", "Dim screen behind", "Percent, 0 disables", 0, 80, 5),
      ]),
      group("Layout", "", [
        spinRow(settings, "launcher-width", "Width", "Pixels", 420, 1100, 10),
        spinRow(settings, "top-offset-percent", "Vertical position", "Percent from the top of the screen", 0, 60, 1),
        spinRow(settings, "corner-radius", "Corner radius", "Pixels", 0, 32, 1),
        spinRow(settings, "animation-duration", "Animation", "Milliseconds, 0 disables", 0, 500, 10),
      ]),
      group("Search box", "", [
        entryRow(settings, "search-placeholder-text", "Placeholder text"),
        spinRow(settings, "entry-font-size", "Font size", "Pixels", 12, 36, 1),
        switchRow(settings, "show-entry-icon", "Search icon", "Show the magnifying glass"),
        spinRow(settings, "entry-icon-size", "Search icon size", "Pixels", 12, 28, 1),
      ]),
      group("Results", "", [
        spinRow(settings, "result-icon-size", "Icon size", "Pixels", 16, 48, 2),
        switchRow(settings, "compact-rows", "Compact rows", "Hide subtitles and tighten spacing"),
        switchRow(settings, "show-section-headers", "Section headers", "Group results under Applications, Commands, Files…"),
        switchRow(settings, "show-type-labels", "Result kind", "Show Application, File, … on the right"),
        switchRow(settings, "show-quick-select-hints", "Quick-select hints", "Show Alt 1…9 on the first rows"),
        switchRow(settings, "show-footer", "Action bar", "Show Enter / Ctrl+Enter actions under the results"),
      ]),
      group("Preview", "Quick Look pane beside the results. Ctrl+Y toggles it anywhere.", [
        switchRow(settings, "auto-preview", "Open automatically", "In clipboard, files, contents and snippets"),
        spinRow(settings, "preview-width", "Width", "Pixels", 280, 760, 10),
      ]),
    ]);
  }

  _searchPage(settings) {
    const clear = new Adw.ActionRow({ title: "Launch history", subtitle: "Forget which apps you open most" });
    const clearButton = new Gtk.Button({ label: "Clear", valign: Gtk.Align.CENTER, css_classes: ["destructive-action"] });
    clearButton.connect("clicked", () =>
      settings.set_int("history-clear-request", settings.get_int("history-clear-request") + 1),
    );
    clear.add_suffix(clearButton);

    const enginePreset = new Adw.ComboRow({
      title: "Search engine",
      model: Gtk.StringList.new([...SEARCH_ENGINES.map(([name]) => name), "Custom"]),
    });
    const syncEngine = () => {
      const index = SEARCH_ENGINES.findIndex(([, url]) => url === settings.get_string("search-engine-url"));
      enginePreset.selected = index === -1 ? SEARCH_ENGINES.length : index;
    };
    syncEngine();
    enginePreset.connect("notify::selected", () => {
      const preset = SEARCH_ENGINES[enginePreset.selected];
      if (preset && preset[1] !== settings.get_string("search-engine-url")) settings.set_string("search-engine-url", preset[1]);
    });
    settings.connect("changed::search-engine-url", syncEngine);

    const engineUrl = entryRow(settings, "search-engine-url", "Custom URL (%s = query)", (text) => {
      let url = text.trim();
      if (url && !url.includes("%s")) url = `${url}%s`;
      if (url && !/^https?:\/\//.test(url)) url = `https://${url}`;
      return url;
    });

    return page("Search", "system-search-symbolic", [
      group("Ranking", "", [
        spinRow(settings, "max-results", "Maximum results", "Rows shown at once", 3, 20, 1),
        switchRow(settings, "enable-frecency", "Learn from usage", "Rank apps you open often and recently higher"),
        switchRow(settings, "show-recent-on-empty", "Suggestions on open", "Show frequently used apps before typing"),
        clear,
      ]),
      group("Providers", "Turn each kind of result on or off.", [
        switchRow(settings, "enable-apps", "Applications"),
        switchRow(settings, "enable-calculator", "Calculator", "2^10, sqrt(2), 20% of 150, 5!"),
        switchRow(settings, "enable-units", "Unit conversion", "10 km to mi, 72f in c, 1 GiB to MB"),
        switchRow(settings, "enable-files", "Files and folders", "LocalSearch index, ~/ and / paths"),
        spinRow(settings, "file-min-query-length", "File search after", "Characters typed", 1, 6, 1),
      ]),
      this._fileSearchGroup(settings),
      group("System", "Wi-Fi, Bluetooth and paired devices, dark mode, Do Not Disturb, Night Light, lock, suspend, restart, shut down…", [
        switchRow(settings, "enable-system-commands", "System commands in search", "Restart and shut down still ask for confirmation"),
      ]),
      group("Currency", "Daily ECB rates from api.frankfurter.dev. Only the base currency is requested; queries stay local.", [
        switchRow(settings, "enable-currency", "Currency conversion", "100 usd to eur, $20 in try, 250 tl"),
        comboRow(settings, "default-currency", "Default target", "Used when a query names one currency", CURRENCIES.map((c) => [c, c])),
      ]),
      group("Web", "", [
        switchRow(settings, "enable-web", "Web search fallback", "Always offer a web search as the last row"),
        enginePreset,
        engineUrl,
      ]),
    ]);
  }

  _fileSearchGroup(settings) {
    const content = toolStatus(["rg"]) ?? toolStatus(["grep"]);
    const names = toolStatus(["fd", "fdfind"]) ?? toolStatus(["find"]);
    const status = new Adw.ActionRow({
      title: "Search tools",
      subtitle: `Contents: ${content ?? "none"} · Names: ${names ?? "none"}` +
        (content !== "rg" || !["fd", "fdfind"].includes(names) ? " — install ripgrep and fd for much faster results" : ""),
    });
    return group("Files and contents modes", "Type “fd ” or “rg ” (or the Search Files / Search File Contents commands). Separate entries with commas.", [
      status,
      listRow(settings, "file-search-roots", "Folders to search"),
      listRow(settings, "file-search-excludes", "Skip folders named"),
      switchRow(settings, "file-search-hidden", "Include hidden files"),
    ]);
  }

  _snippetsPage(settings) {
    const listGroup = new Adw.PreferencesGroup({
      title: "Snippets",
      description: "Type “sn ” or a snippet's keyword in the launcher. Enter pastes, Ctrl+Enter copies.\n" +
        "Placeholders: {date} {time} {datetime} {weekday} {year} {clipboard} {uuid}",
    });
    const addButton = new Gtk.Button({ icon_name: "list-add-symbolic", tooltip_text: "Add snippet", valign: Gtk.Align.CENTER, css_classes: ["flat"] });
    listGroup.set_header_suffix(addButton);

    let rows = [];
    const read = () => settings.get_value("snippets").deepUnpack();
    const save = () => {
      const list = rows.map((r) => [r.name.text.trim(), r.keyword.text.trim(), r.buffer.text]).filter(([name]) => name);
      settings.set_value("snippets", new GLib.Variant("a(sss)", list));
    };

    const addRow = ([name, keyword, text], expanded = false) => {
      const expander = new Adw.ExpanderRow({ title: GLib.markup_escape_text(name || "New snippet", -1), subtitle: keyword ? `;${keyword}` : "", expanded });
      const nameRow = new Adw.EntryRow({ title: "Name", text: name });
      const keywordRow = new Adw.EntryRow({ title: "Keyword", text: keyword });
      const buffer = new Gtk.TextBuffer({ text });
      const view = new Gtk.TextView({ buffer, wrap_mode: Gtk.WrapMode.WORD_CHAR, monospace: true, top_margin: 8, bottom_margin: 8, left_margin: 10, right_margin: 10, height_request: 110 });
      const textRow = new Gtk.ListBoxRow({ activatable: false, child: new Gtk.Frame({ child: view, margin_top: 6, margin_bottom: 6, margin_start: 6, margin_end: 6 }) });
      const remove = new Gtk.Button({ icon_name: "user-trash-symbolic", tooltip_text: "Delete snippet", valign: Gtk.Align.CENTER, css_classes: ["flat", "error"] });
      expander.add_suffix(remove);
      expander.add_row(nameRow);
      expander.add_row(keywordRow);
      expander.add_row(textRow);

      const record = { expander, name: nameRow, keyword: keywordRow, buffer };
      const changed = () => {
        expander.title = GLib.markup_escape_text(nameRow.text || "New snippet", -1);
        expander.subtitle = keywordRow.text ? `;${keywordRow.text}` : "";
        save();
      };
      nameRow.connect("changed", changed);
      keywordRow.connect("changed", changed);
      buffer.connect("changed", save);
      remove.connect("clicked", () => {
        listGroup.remove(expander);
        rows = rows.filter((r) => r !== record);
        save();
      });
      rows.push(record);
      listGroup.add(expander);
      return record;
    };

    for (const snippet of read()) addRow(snippet);
    addButton.connect("clicked", () => {
      const record = addRow(["New snippet", "", ""], true);
      record.name.grab_focus();
    });

    return page("Snippets", "insert-text-symbolic", [listGroup]);
  }

  _clipboardPage(settings) {
    const clear = new Adw.ActionRow({ title: "Clear history", subtitle: "Pinned entries are kept" });
    const clearButton = new Gtk.Button({ label: "Clear", valign: Gtk.Align.CENTER, css_classes: ["destructive-action"] });
    clearButton.connect("clicked", () =>
      settings.set_int("clipboard-clear-request", settings.get_int("clipboard-clear-request") + 1),
    );
    clear.add_suffix(clearButton);

    const shortcutGroup = group("Shortcut", "Opens the clipboard list directly. You can also type “clipboard” in the launcher.", [
      shortcutRow(settings, "clipboard-shortcut", "Clipboard history", "e.g. Ctrl+Super+V"),
    ]);
    watchConflicts(shortcutGroup, settings, ["clipboard-shortcut"]);

    return page("Clipboard", "edit-paste-symbolic", [
      group("History", "Stored only on this computer, in ~/.local/share/isildak. Entries marked secret by password managers are skipped.", [
        switchRow(settings, "enable-clipboard-history", "Record clipboard history", "Text, colors and images you copy"),
        switchRow(settings, "clipboard-save-images", "Keep images", "Copied screenshots and pictures"),
        spinRow(settings, "clipboard-limit", "Entries to keep", "Pinned entries don't count", 10, 1000, 10),
        clear,
      ]),
      shortcutGroup,
      group("Selecting an entry", "Ctrl+Enter does the other action. Ctrl+Shift+P pins, Ctrl+Delete removes.", [
        switchRow(settings, "clipboard-paste-on-select", "Enter pastes", "Paste into the window you were using (off: only copy)"),
      ]),
    ]);
  }

  _windowsPage(settings) {
    const actions = [
      ["left-half", "Left half"], ["right-half", "Right half"], ["top-half", "Top half"], ["bottom-half", "Bottom half"],
      ["top-left", "Top left quarter"], ["top-right", "Top right quarter"], ["bottom-left", "Bottom left quarter"], ["bottom-right", "Bottom right quarter"],
      ["left-third", "Left third"], ["center-third", "Center third"], ["right-third", "Right third"],
      ["left-two-thirds", "Left two thirds"], ["right-two-thirds", "Right two thirds"],
      ["fill", "Fill screen"], ["maximize", "Maximize (toggle)"], ["almost-maximize", "Almost maximize"], ["center", "Center"],
      ["restore", "Restore previous size"], ["next-display", "Next display"], ["previous-display", "Previous display"],
      ["minimize", "Minimize"], ["fullscreen", "Toggle fullscreen"], ["close", "Close"],
    ];
    const keys = actions.map(([id]) => `wm-${id}`);
    const shortcuts = group("Shortcuts", "Optional global shortcuts, e.g. Ctrl+Alt+Left. Backspace clears one.",
      actions.map(([id, title]) => shortcutRow(settings, `wm-${id}`, title)));
    watchConflicts(shortcuts, settings, keys);

    return page("Windows", "view-grid-symbolic", [
      group("Window commands", "Type “left half”, “maximize”, “next display”… in the launcher to move the window you were using.", [
        switchRow(settings, "enable-window-commands", "Window commands in search"),
        spinRow(settings, "window-gap", "Gap", "Pixels around snapped windows", 0, 64, 2),
        spinRow(settings, "almost-maximize-percent", "Almost maximize size", "Percent of the screen", 50, 98, 1),
      ]),
      shortcuts,
    ]);
  }

  _developerPage(settings) {
    const gh = GLib.find_program_in_path("gh");
    const terminals = TERMINALS.filter((t) => GLib.find_program_in_path(t));

    const scriptsButton = new Gtk.Button({ label: "Open Folder", valign: Gtk.Align.CENTER });
    scriptsButton.connect("clicked", () => {
      const dir = createSampleScript(); // creates the folder and hello.sh only if missing
      Gio.AppInfo.launch_default_for_uri(GLib.filename_to_uri(dir, null), null);
    });
    const scriptsRow = new Adw.ActionRow({
      title: "Scripts folder",
      subtitle: "Creates ~/.config/isildak/scripts with a sample if it doesn't exist",
    });
    scriptsRow.add_suffix(scriptsButton);

    return page("Developer", "applications-engineering-symbolic", [
      group("Projects", "Recent folders from VS Code (and Codium, Cursor, Windsurf, Antigravity), Zed, JetBrains IDEs and Android Studio. Type “pj ” to list them.", [
        switchRow(settings, "enable-projects", "Projects in the main search", "Strong name matches appear while you type"),
      ]),
      group("GitHub", gh ? "Type “gh ” for your pull requests, review requests and issues, or to search repositories." : "Install the GitHub CLI (gh) and run “gh auth login” to enable this.", [
        switchRow(settings, "enable-github", "GitHub mode", gh ? "Uses your existing gh login" : "gh not found"),
      ]),
      group("Shell commands", "Type “>” followed by a command. Enter runs it and shows the output; Ctrl+Enter opens it in a terminal.", [
        entryRow(settings, "terminal-shell", "Shell (empty: your login shell)"),
        comboRow(settings, "preferred-terminal", "Terminal", terminals.length ? "Used by Ctrl+Enter and “Open in Terminal”" : "No supported terminal found",
          [["", "Automatic"], ...terminals.map((t) => [t, t])]),
        spinRow(settings, "terminal-timeout", "Stop inline commands after", "Seconds", 2, 900, 1),
      ]),
      group("Script commands", "Executables with an @isildak. or @raycast. comment header become commands (title, mode, icon, arguments…).", [
        switchRow(settings, "enable-scripts", "Script commands in search"),
        listRow(settings, "script-dirs", "Folders"),
        scriptsRow,
      ]),
    ]);
  }

  _aiPage(settings) {
    const keyStatus = new Adw.ActionRow({ title: "API key", subtitle: "Checking the keyring…" });
    const removeKey = new Gtk.Button({ label: "Remove", valign: Gtk.Align.CENTER, css_classes: ["destructive-action"], visible: false });
    keyStatus.add_suffix(removeKey);
    const syncKey = () => lookupSecret("anthropic", "api-key").then((key) => {
      keyStatus.subtitle = key ? `Saved in the GNOME keyring (…${key.slice(-4)})` : "Not set. Create one at platform.claude.com, then paste it below.";
      removeKey.visible = !!key;
    });
    syncKey();
    removeKey.connect("clicked", () => clearSecret("anthropic", "api-key").then(syncKey));

    const keyEntry = new Adw.PasswordEntryRow({ title: "Paste API key", show_apply_button: true });
    keyEntry.connect("apply", () => {
      const value = keyEntry.text.trim();
      if (!value) return;
      storeSecret("anthropic", "api-key", "Işıldak: Anthropic API key", value)
        .then(() => {
          keyEntry.text = "";
          syncKey();
        })
        .catch((error) => (keyStatus.subtitle = `Could not save: ${error.message}`));
    });

    const models = [
      ["claude-opus-5-5", "Claude Opus 5.5 (default)"],
      ["claude-sonnet-5-5", "Claude Sonnet 5.5 (faster, cheaper)"],
      ["claude-haiku-5-5", "Claude Haiku 5.5 (fastest, cheapest)"],
      ["claude-fable-5-2", "Claude Fable 5.2 (most capable)"],
    ];
    const prompt = entryRow(settings, "ai-system-prompt", "System prompt (empty: built-in)");
    prompt.tooltip_text = DEFAULT_SYSTEM_PROMPT;

    return page("AI", "dialog-question-symbolic", [
      group("Claude", "Type “ai ” in the launcher (or pick “Ask Claude” at the bottom of a search). Requests are billed to your Anthropic account; nothing is sent until you ask.", [
        keyStatus,
        keyEntry,
        comboRow(settings, "ai-model", "Model", "", models),
        entryRow(settings, "ai-model", "Model id (for other models)"),
        comboRow(settings, "ai-effort", "Effort", "Higher thinks longer: better answers, slower and costlier", [
          ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["xhigh", "Extra high"], ["max", "Max"],
        ]),
        prompt,
        switchRow(settings, "ai-in-search", "“Ask Claude” in the main search", "Shown below the web search row"),
      ]),
      this._mcpGroup(settings),
    ]);
  }

  _mcpGroup(settings) {
    const mcp = new Adw.PreferencesGroup({
      title: "MCP servers",
      description: "Remote MCP servers (https) that Claude may use while answering, through Anthropic's MCP connector. Tokens are kept in the GNOME keyring.",
    });
    const add = new Gtk.Button({ icon_name: "list-add-symbolic", tooltip_text: "Add server", valign: Gtk.Align.CENTER, css_classes: ["flat"] });
    mcp.set_header_suffix(add);
    let rows = [];
    const save = () => settings.set_value("ai-mcp-servers", new GLib.Variant("a(ss)",
      rows.map((r) => [r.name.text.trim(), r.url.text.trim()]).filter(([n, u]) => n && u)));

    const addRow = ([name, url], expanded = false) => {
      const expander = new Adw.ExpanderRow({ title: GLib.markup_escape_text(name || "New server", -1), subtitle: GLib.markup_escape_text(url, -1), expanded });
      const nameRow = new Adw.EntryRow({ title: "Name", text: name });
      const urlRow = new Adw.EntryRow({ title: "URL (https://…)", text: url });
      const tokenRow = new Adw.PasswordEntryRow({ title: "Authorization token (optional)", show_apply_button: true });
      lookupSecret("mcp", name).then((t) => (tokenRow.title = t ? "Authorization token (saved; paste to replace)" : "Authorization token (optional)"));
      tokenRow.connect("apply", () => {
        const n = nameRow.text.trim();
        if (!n || !tokenRow.text) return;
        storeSecret("mcp", n, `Işıldak: MCP token for ${n}`, tokenRow.text).then(() => {
          tokenRow.text = "";
          tokenRow.title = "Authorization token (saved; paste to replace)";
        });
      });
      const remove = new Gtk.Button({ icon_name: "user-trash-symbolic", valign: Gtk.Align.CENTER, css_classes: ["flat", "error"] });
      expander.add_suffix(remove);
      expander.add_row(nameRow);
      expander.add_row(urlRow);
      expander.add_row(tokenRow);
      const record = { name: nameRow, url: urlRow };
      const changed = () => {
        expander.title = GLib.markup_escape_text(nameRow.text || "New server", -1);
        expander.subtitle = GLib.markup_escape_text(urlRow.text, -1);
        save();
      };
      nameRow.connect("changed", changed);
      urlRow.connect("changed", changed);
      remove.connect("clicked", () => {
        clearSecret("mcp", nameRow.text.trim());
        mcp.remove(expander);
        rows = rows.filter((r) => r !== record);
        save();
      });
      rows.push(record);
      mcp.add(expander);
    };
    for (const server of settings.get_value("ai-mcp-servers").deepUnpack()) addRow(server);
    add.connect("clicked", () => addRow(["", ""], true));
    return mcp;
  }

  _aboutPage() {
    const keys = [
      ["↑ ↓ · Tab / Shift+Tab · Ctrl+N / Ctrl+P", "Move selection"],
      ["Page Up / Page Down · Ctrl+Home / Ctrl+End", "Jump"],
      ["Enter", "Primary action (Open, Copy, Search)"],
      ["Ctrl+Enter / Alt+Enter", "Secondary action (New window, Show in folder…)"],
      ["Alt+1 … Alt+9", "Run the Nth result"],
      ["Ctrl+Y", "Toggle the Quick Look preview"],
      ["fd · rg · sn · svc · pkg · cb · pj · gh · ai + Space", "Jump to Files, Contents, Snippets, Services, Packages, Clipboard, Projects, GitHub, AI"],
      [">command", "Run a shell command and see its output"],
      ["Escape", "Clear query, then close (or leave a mode)"],
      ["Backspace on an empty query", "Leave clipboard mode"],
      ["Ctrl+Shift+P / Ctrl+Delete", "Pin / remove a clipboard entry"],
    ].map(([accel, what]) => new Adw.ActionRow({ title: what, subtitle: accel }));

    const about = new Adw.ActionRow({
      title: "Işıldak",
      subtitle: "Keyboard-first launcher running inside GNOME Shell",
    });
    about.add_suffix(new Gtk.LinkButton({
      label: "Project page",
      uri: "https://github.com/ensignalp/isildak",
      valign: Gtk.Align.CENTER,
    }));

    return page("About", "help-about-symbolic", [
      group("Keyboard", "", keys),
      group("About", "", [about]),
    ]);
  }
}
