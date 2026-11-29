/*
 * Işıldak, recent projects from code editors
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Reads each editor's own recent-project records (native and Flatpak
 * locations), read-only and asynchronously:
 *   VS Code family  User/workspaceStorage/<hash>/workspace.json
 *   JetBrains IDEs  options/recentProjects.xml (newest version dir)
 *   Zed             db.sqlite via `sqlite3 -readonly -json`
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { findProgram, runCapture } from "../process.js";
import { mergeProjects, parseJetBrainsRecent, parseVSCodeWorkspace, parseZedRows } from "./parse.js";

const HOME = GLib.get_home_dir();
const at = (...parts) => GLib.build_filenamev([HOME, ...parts]);
const CACHE_MS = 30_000;
const VSCODE_SCAN_LIMIT = 80;

const VSCODE_FAMILY = [
  { id: "code", name: "VS Code", desktop: ["code.desktop", "com.visualstudio.code.desktop", "code-oss.desktop"], bin: "code",
    roots: [at(".config", "Code"), at(".var", "app", "com.visualstudio.code", "config", "Code")] },
  { id: "codium", name: "VSCodium", desktop: ["codium.desktop", "com.vscodium.codium.desktop"], bin: "codium",
    roots: [at(".config", "VSCodium"), at(".var", "app", "com.vscodium.codium", "config", "VSCodium")] },
  { id: "cursor", name: "Cursor", desktop: ["cursor.desktop"], bin: "cursor", roots: [at(".config", "Cursor")] },
  { id: "windsurf", name: "Windsurf", desktop: ["windsurf.desktop"], bin: "windsurf", roots: [at(".config", "Windsurf")] },
  { id: "antigravity", name: "Antigravity", desktop: ["antigravity.desktop"], bin: "antigravity", roots: [at(".config", "Antigravity")] },
];

const ZED = { id: "zed", name: "Zed", desktop: ["dev.zed.Zed.desktop", "zed.desktop"], bin: "zed",
  dbs: [at(".local", "share", "zed", "db", "0-stable", "db.sqlite"), at(".var", "app", "dev.zed.Zed", "data", "zed", "db", "0-stable", "db.sqlite")] };

/** JetBrains product dir prefix -> editor */
const JETBRAINS = [
  ["IntelliJIdea", "idea", "IntelliJ IDEA", ["jetbrains-idea.desktop", "com.jetbrains.IntelliJ-IDEA-Ultimate.desktop"]],
  ["IdeaIC", "idea-ce", "IntelliJ IDEA CE", ["jetbrains-idea-ce.desktop", "com.jetbrains.IntelliJ-IDEA-Community.desktop"]],
  ["WebStorm", "webstorm", "WebStorm", ["jetbrains-webstorm.desktop", "com.jetbrains.WebStorm.desktop"]],
  ["PyCharm", "pycharm", "PyCharm", ["jetbrains-pycharm.desktop", "jetbrains-pycharm-ce.desktop", "com.jetbrains.PyCharm-Professional.desktop", "com.jetbrains.PyCharm-Community.desktop"]],
  ["GoLand", "goland", "GoLand", ["jetbrains-goland.desktop", "com.jetbrains.GoLand.desktop"]],
  ["CLion", "clion", "CLion", ["jetbrains-clion.desktop", "com.jetbrains.CLion.desktop"]],
  ["RustRover", "rustrover", "RustRover", ["jetbrains-rustrover.desktop", "com.jetbrains.RustRover.desktop"]],
  ["PhpStorm", "phpstorm", "PhpStorm", ["jetbrains-phpstorm.desktop", "com.jetbrains.PhpStorm.desktop"]],
  ["Rider", "rider", "Rider", ["jetbrains-rider.desktop", "com.jetbrains.Rider.desktop"]],
  ["AndroidStudio", "android-studio", "Android Studio", ["com.google.AndroidStudio.desktop", "android-studio.desktop", "jetbrains-studio.desktop"]],
];
const JETBRAINS_DIRS = [
  at(".config", "JetBrains"),
  at(".config", "Google"),
  at(".var", "app", "com.google.AndroidStudio", "config", "Google"),
];

function promisify(start, finish) {
  return new Promise((resolve, reject) => start((src, res) => {
    try {
      resolve(finish(src, res));
    } catch (error) {
      reject(error);
    }
  }));
}

async function readText(path) {
  const file = Gio.File.new_for_path(path);
  const [bytes] = await promisify((cb) => file.load_contents_async(null, cb), (f, res) => f.load_contents_finish(res));
  return new TextDecoder().decode(bytes);
}

async function listDir(path, attributes = "standard::name,standard::type,time::modified") {
  const dir = Gio.File.new_for_path(path);
  const enumerator = await promisify(
    (cb) => dir.enumerate_children_async(attributes, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, null, cb),
    (d, res) => d.enumerate_children_finish(res));
  const infos = [];
  for (;;) {
    const batch = await promisify((cb) => enumerator.next_files_async(100, GLib.PRIORITY_LOW, null, cb), (e, res) => e.next_files_finish(res));
    if (batch.length === 0) break;
    infos.push(...batch);
  }
  enumerator.close_async(GLib.PRIORITY_LOW, null, null);
  return infos;
}

const exists = (path) => GLib.file_test(path, GLib.FileTest.EXISTS);

async function vscodeProjects(editor) {
  const found = [];
  for (const root of editor.roots) {
    const storage = GLib.build_filenamev([root, "User", "workspaceStorage"]);
    if (!exists(storage)) continue;
    const dirs = (await listDir(storage).catch(() => []))
      .filter((i) => i.get_file_type() === Gio.FileType.DIRECTORY)
      .sort((a, b) => (b.get_modification_date_time()?.to_unix() ?? 0) - (a.get_modification_date_time()?.to_unix() ?? 0))
      .slice(0, VSCODE_SCAN_LIMIT);
    for (const info of dirs) {
      const json = await readText(GLib.build_filenamev([storage, info.get_name(), "workspace.json"])).catch(() => null);
      const p = json && parseVSCodeWorkspace(json, (info.get_modification_date_time()?.to_unix() ?? 0) * 1000);
      if (p && exists(p.path)) found.push(p);
    }
  }
  return found;
}

async function zedProjects() {
  const sqlite = findProgram("sqlite3");
  if (!sqlite) return [];
  const found = [];
  for (const db of ZED.dbs.filter(exists)) {
    const { output, status } = await runCapture(
      [sqlite, "-readonly", "-json", db, "select paths, timestamp from workspaces where paths is not null and paths != '' order by timestamp desc limit 60"],
      { timeoutMs: 3000, mergeStderr: false });
    if (status === 0) found.push(...parseZedRows(output).filter((p) => exists(p.path)));
  }
  return found;
}

async function jetbrainsProjects() {
  const perEditor = [];
  for (const base of JETBRAINS_DIRS.filter(exists)) {
    const names = (await listDir(base).catch(() => [])).map((i) => i.get_name());
    for (const [prefix, id, name, desktop] of JETBRAINS) {
      const newest = names.filter((n) => n.startsWith(prefix) && /\d/.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
      if (!newest) continue;
      const xml = await readText(GLib.build_filenamev([base, newest, "options", "recentProjects.xml"])).catch(() => null);
      if (xml) perEditor.push([{ id, name, desktop }, parseJetBrainsRecent(xml, HOME).filter((p) => exists(p.path))]);
    }
  }
  return perEditor;
}

export class ProjectIndex {
  constructor() {
    this._projects = [];
    this._editors = new Map(); // id -> {id, name, desktop[], bin}
    this._loadedAt = 0;
    this._pending = null;
  }

  get projects() {
    return this._projects;
  }

  editor(id) {
    return this._editors.get(id) ?? null;
  }

  /** Refreshes at most every CACHE_MS; resolves with the project list. */
  refresh(force = false) {
    if (!force && Date.now() - this._loadedAt < CACHE_MS) return Promise.resolve(this._projects);
    if (this._pending) return this._pending;
    this._pending = this._load()
      .catch((error) => {
        console.debug(`[Işıldak] Project scan failed: ${error.message}`);
        return this._projects;
      })
      .finally(() => (this._pending = null));
    return this._pending;
  }

  async _load() {
    const perEditor = [];
    for (const editor of VSCODE_FAMILY) {
      const list = await vscodeProjects(editor).catch(() => []);
      if (list.length) perEditor.push([editor, list]);
    }
    const zed = await zedProjects().catch(() => []);
    if (zed.length) perEditor.push([ZED, zed]);
    perEditor.push(...(await jetbrainsProjects().catch(() => [])));

    this._editors = new Map(perEditor.map(([e]) => [e.id, e]));
    this._projects = mergeProjects(perEditor.map(([e, list]) => [e.id, list]));
    this._loadedAt = Date.now();
    return this._projects;
  }

  /** Opens `path` in editor `id` through its desktop file (works for Flatpak apps too). */
  open(path, id) {
    const editor = this.editor(id);
    if (!editor) return false;
    for (const desktopId of editor.desktop ?? []) {
      const app = Gio.DesktopAppInfo.new(desktopId);
      if (!app) continue;
      app.launch([Gio.File.new_for_path(path)], global.create_app_launch_context(0, -1));
      return true;
    }
    const bin = editor.bin && findProgram(editor.bin);
    if (bin) {
      Gio.Subprocess.new([bin, path], Gio.SubprocessFlags.NONE);
      return true;
    }
    return false;
  }

  /** Icon of the editor's desktop file, for result rows. */
  editorIcon(id) {
    for (const desktopId of this.editor(id)?.desktop ?? []) {
      const app = Gio.DesktopAppInfo.new(desktopId);
      if (app) return app.get_icon();
    }
    return null;
  }
}

/** Branch, dirty count and last commit of a folder, if it is a git repository. */
export async function gitSummary(path, cancellable) {
  const git = findProgram("git");
  if (!git || !exists(GLib.build_filenamev([path, ".git"]))) return null;
  const run = (args) => runCapture([git, "-C", path, ...args], { timeoutMs: 3000, cancellable, mergeStderr: false });
  const [branch, status, last] = await Promise.all([
    run(["rev-parse", "--abbrev-ref", "HEAD"]),
    run(["status", "--porcelain"]),
    run(["log", "-1", "--format=%h %s (%cr)"]),
  ]);
  return {
    branch: branch.output.trim(),
    changes: status.output.split("\n").filter(Boolean).length,
    lastCommit: last.output.trim(),
  };
}
