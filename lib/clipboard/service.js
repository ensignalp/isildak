/*
 * Işıldak, clipboard history service
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Glues the pure ClipboardHistory store to the shell: watching copies,
 * saving to ~/.local/share/isildak/clipboard.json (debounced),
 * deleting cached image files of dropped entries, and pasting.
 */

import GLib from "gi://GLib";

import { dataPath, deleteFile, readJson, writeJson, writeJsonSync } from "../storage.js";
import { ClipboardHistory } from "./history.js";
import { ClipboardMonitor } from "./monitor.js";
import { Paster } from "./paste.js";

const HISTORY_FILE = "clipboard.json";
const SAVE_DELAY_MS = 1500;

export class ClipboardService {
  constructor(settings) {
    this._settings = settings;
    this._path = dataPath(HISTORY_FILE);
    this._history = new ClipboardHistory({ limit: settings.get_int("clipboard-limit") });
    this._monitor = new ClipboardMonitor(
      (item) => this._onCopied(item),
      () => this._settings.get_boolean("clipboard-save-images"),
    );
    this._paster = new Paster();
    this._saveId = 0;
    this._loaded = false;
    this._pendingBeforeLoad = [];
    /** Called after the history changed (e.g. to refresh an open list). */
    this.onChanged = null;
  }

  get enabled() {
    return this._settings.get_boolean("enable-clipboard-history");
  }

  start() {
    readJson(this._path).then((data) => {
      if (!this._history) return;
      this._dropFiles(this._history.load(data));
      this._loaded = true;
      for (const item of this._pendingBeforeLoad) this._onCopied(item);
      this._pendingBeforeLoad = [];
    });
    this.syncEnabled();
  }

  stop() {
    this._monitor.disable();
    this._paster.dispose();
    if (this._saveId) {
      GLib.Source.remove(this._saveId);
      this._saveId = 0;
      writeJsonSync(this._path, this._history);
    }
    this._history = null;
    this.onChanged = null;
  }

  syncEnabled() {
    if (this.enabled) this._monitor.enable();
    else this._monitor.disable();
  }

  setLimit(limit) {
    this._dropFiles(this._history.setLimit(limit));
    this._changed();
  }

  search(query) {
    return this._history ? this._history.search(query) : [];
  }

  togglePin(entry) {
    this._history.togglePin(entry.id);
    this._changed();
  }

  remove(entry) {
    this._dropFiles([this._history.remove(entry.id)].filter(Boolean));
    this._changed();
  }

  clear() {
    this._dropFiles(this._history.clear());
    this._changed();
  }

  copy(entry) {
    return this._paster.copy(entry).catch((e) => console.debug(`[Işıldak] Copy failed: ${e.message}`));
  }

  paste(entry, options) {
    return this._paster.paste(entry, options).catch((e) => console.debug(`[Işıldak] Paste failed: ${e.message}`));
  }

  _onCopied(item) {
    if (!this._history || !this.enabled) return;
    if (!this._loaded) {
      this._pendingBeforeLoad.push(item);
      return;
    }
    const { evicted } = this._history.add(item);
    this._dropFiles(evicted);
    this._changed();
  }

  _dropFiles(entries) {
    for (const entry of entries) {
      if (entry.kind !== "image" || !entry.path) continue;
      // another entry may share the file only if hashes match, which dedupe prevents
      deleteFile(entry.path);
    }
  }

  _changed() {
    this._scheduleSave();
    this.onChanged?.();
  }

  _scheduleSave() {
    if (this._saveId) return;
    this._saveId = GLib.timeout_add(GLib.PRIORITY_LOW, SAVE_DELAY_MS, () => {
      this._saveId = 0;
      if (this._history) writeJson(this._path, this._history);
      return GLib.SOURCE_REMOVE;
    });
  }
}
