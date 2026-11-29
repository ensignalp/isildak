/*
 * Işıldak, file and folder search for the main search box
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Three sources, tried in order:
 *   1. a path typed by the user ("~/Down", "/usr/sh"): list that folder;
 *   2. GNOME LocalSearch full-text index (instant on indexed folders);
 *   3. fd/find over the home folder with a short time budget.
 * Every step is asynchronous. Each keystroke takes a new ticket; a search
 * whose ticket was superseded resolves to null and is never drawn.
 * Recent hits are kept in memory so the next keystroke can show matches
 * before the new search finishes.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { byRelevance, fuzzyScore } from "../fuzzy.js";
import { streamLines } from "../process.js";
import { fileArgv } from "./tools.js";

const SHOW = 6;
const BROWSE_SHOW = 8;
const MIN_SCORE = 300;
const MEMORY_SIZE = 800;
const INDEX_ROWS = 40;
const WALK_BUDGET_MS = 1500;
const WALK_ROWS = 12;
const INFO = "standard::type,standard::icon,standard::name";
const WALK_EXCLUDES = ["node_modules", ".git", ".cache", ".var", ".local", "__pycache__", ".venv", "venv", "target", "build", "dist"];

const HOME = GLib.get_home_dir();

/** "~/Down" or "/usr/sh" → { dir, prefix } ; anything else → null */
export function splitTypedPath(text) {
  if (!/^(~\/|~$|\/)/.test(text)) return null;
  const full = text.startsWith("~") ? HOME + text.slice(1) : text;
  const cut = full.lastIndexOf("/");
  return { dir: full.slice(0, cut) || "/", prefix: full.slice(cut + 1).toLowerCase() };
}

/** Quote a word for a SPARQL string literal and an fts:match prefix query. */
function ftsPattern(query) {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.length === 0) return null;
  return words.map((w, i) => (i === words.length - 1 ? `${w}*` : w)).join(" ").replace(/["\\]/g, "");
}

function call(start, finish) {
  return new Promise((resolve, reject) => start((source, res) => {
    try {
      resolve(finish(source, res));
    } catch (error) {
      reject(error);
    }
  }));
}

function describe(file, info) {
  const isDir = info.get_file_type() === Gio.FileType.DIRECTORY;
  const path = file.get_path();
  return { type: isDir ? "folder" : "file", path, title: info.get_name() || GLib.path_get_basename(path), subtitle: path, gicon: info.get_icon(), score: 0 };
}

export class FileFinder {
  constructor() {
    this._ticket = 0;
    this._cancellable = new Gio.Cancellable();
    this._memory = new Map(); // path → item, most recent last
    this._index = null; // LocalSearch connection, once connected
    this._indexTried = false;
    this._closed = false;
  }

  /** Starts a search round; returns its ticket. */
  newTicket() {
    this._cancellable.cancel();
    this._cancellable = new Gio.Cancellable();
    return ++this._ticket;
  }

  /** Abandons the running round (e.g. the launcher closed). */
  cancel() {
    this.newTicket();
  }

  close() {
    this._closed = true;
    this.cancel();
    try {
      this._index?.close();
    } catch (_error) {}
    this._index = null;
    this._memory.clear();
  }

  /** Remembered hits that already match `query`, for instant feedback. */
  remembered(query) {
    const typed = splitTypedPath(query);
    const q = query.toLowerCase();
    const list = [];
    for (const item of this._memory.values()) {
      if (typed) {
        if (GLib.path_get_dirname(item.path) === typed.dir && item.title.toLowerCase().startsWith(typed.prefix)) list.push({ ...item, score: 1000 });
        continue;
      }
      const score = fuzzyScore(q, { primary: item.title.toLowerCase(), secondary: item.path.toLowerCase() });
      if (score >= MIN_SCORE) list.push({ ...item, score: score + (item.type === "folder" ? 25 : 0) });
    }
    return list.sort(byRelevance).slice(0, typed ? BROWSE_SHOW : SHOW);
  }

  /** Resolves with result rows, or null when a newer ticket replaced this one. */
  async search(query, ticket) {
    const cancellable = this._cancellable;
    let rows;
    try {
      const typed = splitTypedPath(query);
      rows = typed ? await this._browse(typed, cancellable) : await this._lookup(query, cancellable);
    } catch (error) {
      if (!cancellable.is_cancelled()) console.debug(`[Işıldak] file search: ${error.message}`);
      rows = [];
    }
    if (ticket !== this._ticket || this._closed) return null;
    this._remember(rows);
    return rows;
  }

  async _lookup(query, cancellable) {
    const q = query.toLowerCase();
    let paths = await this._askIndex(query, cancellable);
    if (!paths.length && !cancellable.is_cancelled()) paths = await this._walk(query, cancellable);
    const items = await this._describeAll(paths, cancellable);
    return items
      .map((item) => ({ ...item, score: fuzzyScore(q, { primary: item.title.toLowerCase(), secondary: item.path.toLowerCase() }) + (item.type === "folder" ? 25 : 0) }))
      .filter((item) => item.score >= MIN_SCORE)
      .sort(byRelevance)
      .slice(0, SHOW);
  }

  async _connectIndex() {
    if (this._indexTried) return this._index;
    this._indexTried = true;
    try {
      const { default: Tracker } = await import("gi://Tracker?version=3.0");
      this._index = await call(
        (cb) => Tracker.SparqlConnection.bus_new_async("org.freedesktop.LocalSearch3", null, null, null, cb),
        (_s, res) => Tracker.SparqlConnection.bus_new_finish(res));
    } catch (error) {
      console.debug(`[Işıldak] LocalSearch unavailable: ${error.message}`);
      this._index = null;
    }
    return this._index;
  }

  async _askIndex(query, cancellable) {
    const pattern = ftsPattern(query);
    const index = pattern && (await this._connectIndex());
    if (!index || cancellable.is_cancelled()) return [];
    const sparql = `SELECT ?url WHERE { ?f a nfo:FileDataObject ; nie:url ?url ; fts:match "${pattern}" } LIMIT ${INDEX_ROWS}`;
    const cursor = await call((cb) => index.query_async(sparql, cancellable, cb), (c, res) => c.query_finish(res));
    const paths = [];
    try {
      while (await call((cb) => cursor.next_async(cancellable, cb), (c, res) => c.next_finish(res))) {
        const [url] = [cursor.get_string(0)].flat();
        const path = url?.startsWith("file://") ? Gio.File.new_for_uri(url).get_path() : null;
        if (path) paths.push(path);
      }
    } finally {
      cursor.close();
    }
    return paths;
  }

  async _walk(query, cancellable) {
    const tools = { fd: GLib.find_program_in_path("fd") ?? GLib.find_program_in_path("fdfind"), find: GLib.find_program_in_path("find") };
    const argv = fileArgv(tools, query, [HOME], { excludes: WALK_EXCLUDES, hidden: false });
    return argv ? streamLines(argv, { limit: WALK_ROWS, timeoutMs: WALK_BUDGET_MS, cancellable }) : [];
  }

  async _describeAll(paths, cancellable) {
    const unique = [...new Set(paths)];
    const results = [];
    // a few at a time so a slow mount can't flood the main loop
    for (let i = 0; i < unique.length; i += 8) {
      const batch = await Promise.all(unique.slice(i, i + 8).map(async (path) => {
        const file = Gio.File.new_for_path(path);
        try {
          const info = await call((cb) => file.query_info_async(INFO, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable, cb), (f, res) => f.query_info_finish(res));
          return describe(file, info);
        } catch (_error) {
          return null; // deleted since it was indexed
        }
      }));
      results.push(...batch.filter(Boolean));
      if (cancellable.is_cancelled()) break;
    }
    return results;
  }

  async _browse({ dir, prefix }, cancellable) {
    const folder = Gio.File.new_for_path(dir);
    const rows = [];
    const self = await call((cb) => folder.query_info_async(INFO, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable, cb), (f, res) => f.query_info_finish(res));
    if (!prefix) rows.push({ ...describe(folder, self), score: 3000 });
    const listing = await call((cb) => folder.enumerate_children_async(INFO, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable, cb), (f, res) => f.enumerate_children_finish(res));
    const children = [];
    try {
      for (;;) {
        const batch = await call((cb) => listing.next_files_async(64, GLib.PRIORITY_DEFAULT, cancellable, cb), (e, res) => e.next_files_finish(res));
        if (!batch.length) break;
        for (const info of batch) {
          const name = info.get_name();
          if (name.startsWith(".") && !prefix.startsWith(".")) continue;
          if (!name.toLowerCase().startsWith(prefix)) continue;
          children.push({ ...describe(folder.get_child(name), info), score: 2000 + (info.get_file_type() === Gio.FileType.DIRECTORY ? 50 : 0) });
        }
        if (children.length > 200) break;
      }
    } finally {
      listing.close_async(GLib.PRIORITY_DEFAULT, null, null);
    }
    return [...rows, ...children.sort(byRelevance)].slice(0, BROWSE_SHOW);
  }

  _remember(rows) {
    for (const row of rows) {
      this._memory.delete(row.path);
      this._memory.set(row.path, row);
    }
    while (this._memory.size > MEMORY_SIZE) this._memory.delete(this._memory.keys().next().value);
  }
}
