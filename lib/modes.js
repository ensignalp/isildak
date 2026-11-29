/*
 * Işıldak, search modes
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * A mode replaces the root search with one source (clipboard, files, …).
 * Each mode's search(query, {cancellable}) returns { items, promise? }:
 * `items` draw immediately, `promise` resolves with the final rows later.
 * Modes can be entered from a command or by typing their prefix + space.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { makeClipItems } from "./commands.js";
import { findProgram, streamLines } from "./process.js";
import { fuzzyScore } from "./fuzzy.js";
import { contentArgv, contentBackend, expandRoots, fileArgv, fileBackend, parseContentLine } from "./files/tools.js";
import { matchSnippets, normalizeSnippets } from "./snippets.js";
import { installCommand } from "./system/packages.js";

const FILE_LIMIT = 80;
const CONTENT_LIMIT = 120;
const ROW_LIMIT = 150;

const HOME = GLib.get_home_dir();
const tilde = (p) => (p === HOME || p.startsWith(`${HOME}/`) ? `~${p.slice(HOME.length)}` : p);

export function searchTools() {
  return { rg: findProgram("rg"), grep: findProgram("grep"), fd: findProgram("fd") ?? findProgram("fdfind"), find: findProgram("find") };
}

function info(title, subtitle, iconName = "dialog-information-symbolic") {
  return { type: "info", title, subtitle, iconName, actions: { primary: null }, score: 0 };
}

function fileIcon(path) {
  const [type] = Gio.content_type_guess(path, null);
  return Gio.content_type_get_icon(type);
}

/** Rank file-name hits: name starts with query, then contains it, then shorter paths. */
function rankPaths(paths, query) {
  const q = query.toLowerCase();
  const rank = (p) => {
    const base = GLib.path_get_basename(p).toLowerCase();
    return (base === q ? 0 : base.startsWith(q) ? 1 : base.includes(q) ? 2 : 3) * 10000 + p.length;
  };
  return [...paths].sort((a, b) => rank(a) - rank(b));
}

/**
 * @param {object} deps
 * @param {Gio.Settings} deps.settings
 * @param {import("./clipboard/service.js").ClipboardService} deps.clipboard
 * @param {import("./system/services.js").Services} deps.services
 * @param {import("./system/packages.js").PackageSearch} deps.packages
 * @param {(entry: object) => void} deps.pasteEntry
 * @param {(text: string) => void} deps.copyText
 * @param {(text: string, which: "paste"|"copy") => void} deps.useSnippet
 * @param {(title: string, body?: string) => void} deps.notify
 * @param {() => void} deps.refresh   re-run the current search
 */
export function createModes(deps) {
  const s = deps.settings;
  const searchOptions = () => ({
    roots: expandRoots(s.get_strv("file-search-roots"), HOME),
    excludes: s.get_strv("file-search-excludes"),
    hidden: s.get_boolean("file-search-hidden"),
  });

  const clipboard = {
    id: "clipboard",
    label: "Clipboard",
    placeholder: "Search clipboard history…",
    hint: "Pin  Ctrl+Shift+P   ·   Delete  Ctrl+Del   ·   Preview  Ctrl+Y",
    prefix: "cb",
    autoPreview: true,
    search(query) {
      const entries = deps.clipboard.search(query).slice(0, ROW_LIMIT);
      if (entries.length === 0)
        return { items: [info(query ? "No matching entries" : "Clipboard history is empty", "Copy something and it shows up here", "edit-paste-symbolic")] };
      return {
        items: makeClipItems(entries, {
          pasteOnSelect: s.get_boolean("clipboard-paste-on-select"),
          hooks: {
            paste: (entry) => deps.pasteEntry(entry),
            copy: (entry) => deps.clipboard.copy(entry),
            togglePin: (entry) => deps.clipboard.togglePin(entry),
            remove: (entry) => deps.clipboard.remove(entry),
          },
        }),
      };
    },
  };

  const files = {
    id: "files",
    label: "Files",
    placeholder: "Search file and folder names…",
    hint: "Preview  Ctrl+Y   ·   Show in folder  Ctrl+Enter",
    prefix: "fd",
    debounceMs: 150,
    autoPreview: true,
    search(query, { cancellable }) {
      const tools = searchTools();
      const backend = fileBackend(tools);
      const where = searchOptions().roots.map(tilde).join(", ");
      if (!backend) return { items: [info("No file search tool found", "Install fd (fd-find) or findutils")] };
      if (query.length < 1) return { items: [info(`Search names in ${where}`, `Using ${backend}${backend === "find" ? " · install fd for faster results" : ""}`, "folder-saved-search-symbolic")] };
      const o = searchOptions();
      const argv = fileArgv(tools, query, o.roots, o);
      const promise = streamLines(argv, { limit: FILE_LIMIT, timeoutMs: 8000, cancellable }).then((paths) => {
        if (paths.length === 0) return [info("No files found", `in ${where}`)];
        return rankPaths(paths, query).map((path) => ({
          type: "file",
          path,
          title: GLib.path_get_basename(path),
          subtitle: path,
          gicon: fileIcon(path),
          score: 0,
        }));
      });
      return { items: [info(`Searching ${where}…`, `with ${backend}`, "content-loading-symbolic")], promise };
    },
  };

  const contents = {
    id: "contents",
    label: "Contents",
    placeholder: "Search inside files…",
    hint: "Preview  Ctrl+Y   ·   Show in folder  Ctrl+Enter",
    prefix: "rg",
    debounceMs: 220,
    autoPreview: true,
    search(query, { cancellable }) {
      const tools = searchTools();
      const backend = contentBackend(tools);
      const where = searchOptions().roots.map(tilde).join(", ");
      if (!backend) return { items: [info("No content search tool found", "Install ripgrep or grep")] };
      if (query.length < 2) return { items: [info(`Search text inside files in ${where}`, `Using ${backend}${backend === "grep" ? " · install ripgrep for faster results" : ""}`, "edit-find-symbolic")] };
      const o = searchOptions();
      const argv = contentArgv(tools, query, o.roots, o);
      const promise = streamLines(argv, { limit: CONTENT_LIMIT, timeoutMs: 10000, cancellable }).then((lines) => {
        const hits = lines.map(parseContentLine).filter(Boolean);
        if (hits.length === 0) return [info("No matches", `in ${where}`)];
        return hits.map((hit) => ({
          type: "file",
          path: hit.path,
          line: hit.line,
          title: `${GLib.path_get_basename(hit.path)}:${hit.line}`,
          subtitle: `${hit.text} — ${tilde(GLib.path_get_dirname(hit.path))}`,
          gicon: fileIcon(hit.path),
          id: `${hit.path}:${hit.line}`,
          score: 0,
        }));
      });
      return { items: [info(`Searching ${where}…`, `with ${backend}`, "content-loading-symbolic")], promise };
    },
  };

  const snippetItem = (snippet) => ({
    type: "snippet",
    id: `snippet:${snippet.name}`,
    title: snippet.name,
    subtitle: snippet.text.replace(/\s+/g, " ").slice(0, 160),
    accessory: snippet.keyword ? `;${snippet.keyword}` : "Snippet",
    iconName: "insert-text-symbolic",
    preview: { kind: "text", text: snippet.text, facts: [["Keyword", snippet.keyword]] },
    actions: {
      primary: { label: "Paste", run: () => deps.useSnippet(snippet.text, "paste") },
      secondary: { label: "Copy", run: () => deps.useSnippet(snippet.text, "copy") },
    },
    score: snippet.score,
  });

  const snippets = {
    id: "snippets",
    label: "Snippets",
    placeholder: "Search snippets by name or keyword…",
    hint: "Edit snippets in Işıldak Settings → Snippets",
    prefix: "sn",
    autoPreview: true,
    search(query) {
      const list = normalizeSnippets(s.get_value("snippets").deepUnpack());
      if (list.length === 0) return { items: [info("No snippets yet", "Add them in Işıldak Settings → Snippets", "insert-text-symbolic")] };
      const found = matchSnippets(list, query);
      return { items: found.length ? found.map(snippetItem) : [info("No matching snippet", "")] };
    },
    /** Strong matches only, for mixing into the root search. */
    rootItems(query) {
      const list = normalizeSnippets(s.get_value("snippets").deepUnpack());
      return matchSnippets(list, query, 3).filter((sn) => sn.score >= 800).map(snippetItem);
    },
  };

  const serviceItem = (unit) => {
    const active = unit.active === "active";
    const run = (method, label) => () =>
      deps.services
        .run(unit, method)
        .then(() => deps.refresh())
        .catch((error) => deps.notify(`${label} ${unit.name} failed`, error.message));
    return {
      type: "service",
      id: `${unit.scope}:${unit.name}`,
      title: unit.name.replace(/\.service$/, ""),
      subtitle: unit.description,
      accessory: `${unit.sub} · ${unit.scope}`,
      iconName: active ? "media-playback-start-symbolic" : "media-playback-stop-symbolic",
      preview: { kind: "facts", title: unit.name, text: unit.description, facts: [["State", `${unit.active} (${unit.sub})`], ["Manager", unit.scope === "user" ? "user (systemctl --user)" : "system"]] },
      actions: {
        primary: active
          ? { label: "Stop", keepOpen: true, run: run("StopUnit", "Stop") }
          : { label: "Start", keepOpen: true, run: run("StartUnit", "Start") },
        secondary: { label: "Restart", keepOpen: true, run: run("RestartUnit", "Restart") },
      },
      score: 0,
    };
  };

  const services = {
    id: "services",
    label: "Services",
    placeholder: "Search systemd services…",
    hint: "System services ask for your password",
    prefix: "svc",
    search(query) {
      const promise = deps.services.list().then((units) => {
        const q = query.toLowerCase();
        const scored = units
          .map((u) => ({ u, score: q ? fuzzyScore(q, { primary: u.name.toLowerCase(), secondary: u.description.toLowerCase() }) : 1 }))
          .filter((x) => x.score > 150)
          .sort((a, b) => b.score - a.score || (a.u.active === "active" ? -1 : 1) - (b.u.active === "active" ? -1 : 1) || a.u.name.localeCompare(b.u.name))
          .slice(0, ROW_LIMIT);
        return scored.length ? scored.map((x) => serviceItem(x.u)) : [info("No matching service", "")];
      });
      return { items: [], promise };
    },
  };

  const packages = {
    id: "packages",
    label: "Packages",
    placeholder: "Search packages to install…",
    hint: "Installing opens GNOME Software",
    prefix: "pkg",
    debounceMs: 350,
    search(query, { cancellable }) {
      if (query.length < 2) return { items: [info("Search available and installed packages", "Uses PackageKit", "package-x-generic-symbolic")] };
      const q = query.toLowerCase();
      const promise = deps.packages.search(query, cancellable).then((found) => {
        if (found.length === 0) return [info("No packages found", "")];
        const rank = (p) => (p.name === q ? 0 : p.name.startsWith(q) ? 1 : 2);
        return found
          .sort((a, b) => rank(a) - rank(b) || b.installed - a.installed || a.name.length - b.name.length)
          .slice(0, ROW_LIMIT)
          .map((p) => ({
            type: "package",
            id: `pkg:${p.name}`,
            title: p.name,
            subtitle: p.summary,
            accessory: p.installed ? "Installed" : p.repo,
            iconName: p.installed ? "emblem-ok-symbolic" : "package-x-generic-symbolic",
            preview: { kind: "facts", title: p.name, text: p.summary, facts: [["Version", p.version], ["Architecture", p.arch], ["Repository", p.repo], ["Installed", p.installed ? "yes" : "no"]] },
            actions: {
              primary: findProgram("gnome-software")
                ? { label: "Open in Software", run: () => Gio.Subprocess.new(["gnome-software", `--details-pkg=${p.name}`], Gio.SubprocessFlags.NONE) }
                : { label: "Copy Install Command", run: () => deps.copyText(installCommand(p.name, findProgram)) },
              secondary: { label: "Copy Install Command", run: () => deps.copyText(installCommand(p.name, findProgram)) },
            },
            score: 0,
          }));
      }).catch((error) => [info("Package search failed", error.message, "dialog-error-symbolic")]);
      return { items: [info(`Searching packages for “${query}”…`, "PackageKit", "content-loading-symbolic")], promise };
    },
  };

  return { clipboard, files, contents, snippets, services, packages };
}

/** "fd report" -> { mode, rest: "report" } when the first word is a mode prefix. */
export function matchPrefix(modes, query) {
  // symbol prefixes (">") need no space: ">ls -la"
  for (const md of Object.values(modes)) {
    if (md?.prefix && !/\w/.test(md.prefix) && query.startsWith(md.prefix))
      return { mode: md, rest: query.slice(md.prefix.length).trimStart() };
  }
  const m = /^(\S+)\s(.*)$/s.exec(query);
  if (!m) return null;
  const mode = Object.values(modes).find((md) => md?.prefix === m[1].toLowerCase());
  return mode ? { mode, rest: m[2] } : null;
}
