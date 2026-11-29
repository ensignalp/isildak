/*
 * Işıldak, built-in commands and clipboard rows
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Items made here carry their own `actions`, so items.js stays a plain
 * registry for the simple types. Side effects go through `hooks` supplied by
 * the extension, which keeps this module free of shell state.
 */

import Gio from "gi://Gio";

import { byRelevance } from "./fuzzy.js";
import { fuzzyScore } from "./fuzzy.js";
import { formatNumber } from "./units.js";
import { previewText, relativeTime } from "./clipboard/history.js";
import { WINDOW_ACTIONS } from "./windows/geometry.js";

const COMMAND_SCORE_CUTOFF = 350;
const COMMAND_LIMIT = 4;

const WINDOW_ICONS = {
  maximize: "window-maximize-symbolic",
  "almost-maximize": "window-maximize-symbolic",
  fill: "window-maximize-symbolic",
  restore: "window-restore-symbolic",
  minimize: "window-minimize-symbolic",
  close: "window-close-symbolic",
  fullscreen: "view-fullscreen-symbolic",
  "next-display": "video-display-symbolic",
  "previous-display": "video-display-symbolic",
};

/**
 * @typedef {Object} CommandHooks
 * @property {() => void} openClipboard
 * @property {() => void} clearClipboard
 * @property {(id: string) => void} runWindowAction
 * @property {() => void} openPreferences
 */

export function command(id, title, subtitle, iconName, keywords, run, { label = "Run", keepOpen = false } = {}) {
  return {
    type: "command",
    id: `cmd:${id}`,
    title,
    subtitle,
    iconName,
    keywords,
    actions: { primary: { label, keepOpen, run } },
  };
}

/** Every command available right now (the window ones need a target window). */
const MODE_COMMANDS = {
  files: ["Search Files", "Find files and folders by name", "folder-saved-search-symbolic", "find fd locate dosya"],
  contents: ["Search File Contents", "Find text inside files", "edit-find-symbolic", "grep rg ripgrep text inside içerik"],
  snippets: ["Snippets", "Paste saved text", "insert-text-symbolic", "text templates expand"],
  services: ["Systemd Services", "Start, stop and restart services", "system-run-symbolic", "systemctl daemon unit svc"],
  packages: ["Search Packages", "Find software to install", "package-x-generic-symbolic", "install dnf apt pkg software"],
  projects: ["Search Projects", "Recent folders from VS Code, Zed and JetBrains IDEs", "folder-symbolic", "project repo code ide recent proje"],
  github: ["GitHub", "Your pull requests, review requests and issues", "emblem-shared-symbolic", "gh pull request pr issue repository"],
  terminal: ["Run Shell Command", "Run a command and see its output", "utilities-terminal-symbolic", "shell terminal command bash zsh run komut"],
  ai: ["Ask AI", "Chat with Claude", "dialog-question-symbolic", "claude chat llm assistant ai sor"],
};

/**
 * @param {object} o
 * @param {{id: string, prefix: string}[]} [o.modes]   modes to offer as commands
 * @param {object[]} [o.system]  SystemControls descriptors {id,title,subtitle,iconName,keywords,run}
 */
export function allCommands({ windowTitle, windowCommands, clipboard, hooks, modes = [], system = [], extra = [] }) {
  const list = [...extra];
  for (const mode of modes) {
    const meta = MODE_COMMANDS[mode.id];
    if (!meta) continue;
    const [title, subtitle, icon, keywords] = meta;
    list.push(command(`mode-${mode.id}`, title, `${subtitle} · type “${mode.prefix} ” to jump here`, icon,
      `${keywords} ${mode.prefix}`, () => hooks.openMode(mode.id), { label: "Open", keepOpen: true }));
  }
  for (const d of system)
    list.push(command(`sys-${d.id}`, d.title, d.subtitle, d.iconName, d.keywords, d.run));
  if (clipboard) {
    list.push(command("clipboard", "Clipboard History", "Search, paste and pin what you copied", "edit-paste-symbolic",
      "paste copy pano history", () => hooks.openClipboard(), { label: "Open", keepOpen: true }));
    list.push(command("clipboard-clear", "Clear Clipboard History", "Pinned entries are kept", "edit-clear-all-symbolic",
      "delete wipe pano", () => hooks.clearClipboard()));
  }
  if (windowCommands && windowTitle !== null) {
    for (const action of WINDOW_ACTIONS) {
      list.push(command(`window-${action.id}`, action.title, `Window · ${windowTitle || "focused window"}`,
        WINDOW_ICONS[action.id] ?? "view-grid-symbolic", `window ${action.keywords}`,
        () => hooks.runWindowAction(action.id)));
    }
  }
  list.push(command("preferences", "Işıldak Settings", "Shortcuts, appearance and providers", "preferences-system-symbolic",
    "preferences options configure ayarlar", () => hooks.openPreferences(), { label: "Open" }));
  return list;
}

export function makeCommandItems(query, commands, frecency = null) {
  const q = query.toLowerCase();
  return commands
    .map((cmd) => {
      const score = fuzzyScore(q, { primary: cmd.title.toLowerCase(), secondary: cmd.keywords });
      if (score <= COMMAND_SCORE_CUTOFF) return null;
      return { ...cmd, score: score + (frecency ? frecency.boost(cmd.id) : 0) };
    })
    .filter(Boolean)
    .sort(byRelevance)
    .slice(0, COMMAND_LIMIT);
}

/* ───────────── clipboard rows ───────────── */

function sizeLabel(bytes) {
  if (!bytes) return "";
  return bytes < 1024 * 1024 ? `${formatNumber(bytes / 1024, 3)} KB` : `${formatNumber(bytes / 1024 / 1024, 3)} MB`;
}

/**
 * @param {object[]} entries ClipboardHistory entries (pinned first)
 * @param {{pasteOnSelect: boolean, now?: number, hooks: {paste, copy, togglePin, remove}}} options
 */
export function makeClipItems(entries, { pasteOnSelect, now = Date.now(), hooks }) {
  return entries.map((entry) => {
    const when = relativeTime(entry.time, now);
    let title;
    let subtitle;
    if (entry.kind === "image") {
      title = `Image (${(entry.mime || "image/png").replace("image/", "").toUpperCase()})`;
      subtitle = `${sizeLabel(entry.bytes)} · ${when}`;
    } else if (entry.kind === "color") {
      title = entry.text.trim();
      subtitle = `Color · ${when}`;
    } else {
      const lines = entry.text.split("\n").length;
      title = previewText(entry.text) || "(whitespace)";
      subtitle = `${formatNumber(entry.text.length)} chars${lines > 1 ? ` · ${lines} lines` : ""} · ${when}`;
    }
    const copy = { label: "Copy", run: () => hooks.copy(entry) };
    return {
      type: "clip",
      id: entry.id,
      entry,
      title,
      subtitle,
      accessory: entry.pinned ? "Pinned" : null,
      gicon: entry.kind === "image" ? Gio.FileIcon.new(Gio.File.new_for_path(entry.path)) : null,
      swatch: entry.kind === "color" ? entry.text.trim() : null,
      iconName: entry.kind === "text" ? "edit-paste-symbolic" : null,
      actions: {
        primary: pasteOnSelect ? { label: "Paste", run: () => hooks.paste(entry) } : copy,
        secondary: pasteOnSelect ? copy : { label: "Paste", run: () => hooks.paste(entry) },
      },
      itemActions: {
        pin: () => hooks.togglePin(entry),
        delete: () => hooks.remove(entry),
      },
      score: 0,
    };
  });
}
