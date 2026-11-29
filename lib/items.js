/*
 * Işıldak, result items: kinds, actions, ordering
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * An item is a plain object { type, title, subtitle?, score, ... }.
 * Providers may attach their own `actions` ({ primary, secondary }, each
 * { label, run(item, ctx), keepOpen? }); built-in kinds get theirs from
 * BUILT_IN below. Enter runs `primary`, Ctrl+Enter runs `secondary`.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";
import St from "gi://St";

/** Shown on the right of a row and in the action bar. */
export const KIND_NAMES = {
  app: "Application", recent: "Application", calc: "Calculator", unit: "Conversion", currency: "Currency",
  file: "File", folder: "Folder", web: "Web", command: "Command", clip: "", info: "", snippet: "Snippet",
  service: "Service", package: "Package", project: "Project", github: "GitHub", shell: "Shell", ai: "AI", script: "Script",
};

export function copyToClipboard(text) {
  if (text === null || text === undefined) return;
  St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, String(text));
}

function openPath(path) {
  Gio.AppInfo.launch_default_for_uri(GLib.filename_to_uri(path, null), global.create_app_launch_context(0, -1));
}

/** Highlights the file in the file manager; falls back to opening its folder. */
function revealPath(path) {
  const uri = GLib.filename_to_uri(path, null);
  Gio.DBus.session.call("org.freedesktop.FileManager1", "/org/freedesktop/FileManager1", "org.freedesktop.FileManager1",
    "ShowItems", new GLib.Variant("(ass)", [[uri], ""]), null, Gio.DBusCallFlags.NONE, 3000, null,
    (bus, res) => {
      try {
        bus.call_finish(res);
      } catch (_error) {
        openPath(GLib.path_get_dirname(path));
      }
    });
}

function startApp(record, freshWindow) {
  const app = record.shellApp;
  if (!app) {
    record.desktopInfo.launch([], global.create_app_launch_context(0, -1));
  } else if (freshWindow && app.can_open_new_window()) {
    app.open_new_window(-1);
  } else {
    app.activate();
  }
}

function webAddress(settings, query) {
  const pattern = settings.get_string("search-engine-url") || "https://duckduckgo.com/?q=%s";
  return pattern.replace("%s", encodeURIComponent(query));
}

const copyValue = { label: "Copy", run: (item) => copyToClipboard(item.copyText) };
const copyWithUnit = { label: "Copy with Unit", run: (item) => copyToClipboard(item.copyFull ?? item.copyText) };
const launch = {
  primary: { label: "Open", run: (item) => startApp(item.appData, false) },
  secondary: { label: "New Window", run: (item) => startApp(item.appData, true) },
};

const BUILT_IN = {
  app: launch,
  recent: launch,
  calc: {
    primary: copyValue,
    secondary: { label: "Paste into Search", keepOpen: true, run: (item, ctx) => ctx.setQuery(item.copyText) },
  },
  unit: { primary: copyValue, secondary: copyWithUnit },
  currency: { primary: copyValue, secondary: copyWithUnit },
  file: {
    primary: { label: "Open", run: (item) => openPath(item.path) },
    secondary: { label: "Show in Folder", run: (item) => revealPath(item.path) },
  },
  folder: {
    primary: { label: "Open", run: (item) => openPath(item.path) },
    secondary: { label: "Open Parent", run: (item) => revealPath(item.path) },
  },
  web: {
    primary: { label: "Search", run: (item, ctx) => Gio.AppInfo.launch_default_for_uri(webAddress(ctx.settings, item.query), null) },
    secondary: { label: "Copy Query", run: (item) => copyToClipboard(item.query) },
  },
};

export function actionsOf(item) {
  return item ? item.actions ?? BUILT_IN[item.type] ?? null : null;
}

/**
 * Runs the item's primary or secondary action.
 * @returns {null | {keepOpen: boolean}} null when the item has no such action
 */
export function runAction(item, which, ctx) {
  const action = actionsOf(item)?.[which];
  if (!action) return null;
  action.run(item, ctx);
  return { keepOpen: !!action.keepOpen };
}

/** Key under which launches are remembered for ranking (apps and commands). */
export function historyKey(item) {
  if (item.type === "app" || item.type === "recent") return item.appData.id;
  if (item.type === "command") return item.id;
  return null;
}

/** Identity of a drawn row: when it changes, the row is rebuilt. */
export function itemKey(item) {
  if (item.type === "clip") return `clip/${item.id}/${item.entry.pinned}/${item.subtitle}`;
  return `${item.type}/${item.path ?? item.title}/${item.subtitle ?? ""}`;
}

/**
 * Orders the main search: suggestions, calculator, top snippets, apps,
 * commands, files; web/AI rows always last. Caps the total at `max`.
 */
export function assemble(groups, max) {
  const tail = groups.web ?? [];
  const head = [
    ...(groups.recent ?? []), ...(groups.calculator ?? []), ...(groups.priority ?? []),
    ...(groups.apps ?? []), ...(groups.commands ?? []), ...(groups.files ?? []),
  ];
  return [...head.slice(0, Math.max(0, max - tail.length)), ...tail];
}
