/*
 * Işıldak, installed applications
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * The catalog is built once and rebuilt only when GNOME reports that the
 * set of installed apps changed, so typing never re-reads desktop files.
 */

import GLib from "gi://GLib";
import Shell from "gi://Shell";

import { byRelevance, fuzzyScore } from "../fuzzy.js";

const SHOW = 8;
const MIN_SCORE = 150;
const ALIAS_DISCOUNT = 150; // keywords/generic name/executable count a bit less than the name

function tryGet(read, fallback) {
  try {
    return read() ?? fallback;
  } catch (_error) {
    return fallback;
  }
}

export class AppCatalog {
  constructor() {
    this._system = Shell.AppSystem.get_default();
    this._records = null;
    this._signal = this._system.connect("installed-changed", () => (this._records = null));
  }

  destroy() {
    this._system.disconnect(this._signal);
    this._records = null;
  }

  /** Visible apps as plain records, built lazily and cached. */
  get records() {
    if (!this._records) {
      this._records = this._system.get_installed()
        .filter((info) => !info.get_nodisplay() && info.get_name())
        .map((info) => {
          const id = info.get_id() ?? "";
          const exe = tryGet(() => info.get_executable(), "");
          return {
            id,
            name: info.get_name(),
            description: info.get_description() ?? "",
            genericName: tryGet(() => info.get_generic_name(), ""),
            keywords: tryGet(() => info.get_keywords(), []).map((k) => k.toLowerCase()),
            executable: exe ? GLib.path_get_basename(exe) : "",
            shellApp: this._system.lookup_app(id),
            desktopInfo: info,
          };
        });
    }
    return this._records;
  }
}

/** How well an app matches: by name/description, or by its aliases. */
export function rateApp(record, query) {
  const byName = fuzzyScore(query, { primary: record.name.toLowerCase(), secondary: record.description.toLowerCase() });
  const aliases = [record.genericName.toLowerCase(), record.executable.toLowerCase(), ...record.keywords].filter(Boolean);
  const byAlias = Math.max(0, ...aliases.map((a) => fuzzyScore(query, { primary: a }) - ALIAS_DISCOUNT));
  return Math.max(byName, byAlias);
}

function toItem(record, score, type = "app") {
  return { type, appData: record, id: record.id, title: record.name, subtitle: record.description || record.genericName || "Application", score };
}

/** Apps matching `query`, with launch history added to the score. */
export function findApps(records, query, history = null) {
  const q = query.toLowerCase();
  const found = [];
  for (const record of records) {
    const score = rateApp(record, q);
    if (score > MIN_SCORE) found.push(toItem(record, score + (history?.boost(record.id) ?? 0)));
  }
  return found.sort(byRelevance).slice(0, SHOW);
}

/** The most used apps, for an empty query. */
export function suggestedApps(records, history, limit) {
  if (!history) return [];
  const byId = new Map(records.map((r) => [r.id, r]));
  return history.top(limit * 2).map((id) => byId.get(id)).filter(Boolean).slice(0, limit).map((r) => toItem(r, 0, "recent"));
}
