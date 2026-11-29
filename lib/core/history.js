/*
 * Işıldak, launch history (what you open, how often, how recently)
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Wraps the pure Frecency ranking with storage in
 * ~/.local/share/isildak/frecency.json. Writes are batched a couple of
 * seconds after the last launch; disable() flushes synchronously.
 */

import GLib from "gi://GLib";

import { Frecency } from "../frecency.js";
import { dataPath, deleteFile, readJson, writeJson, writeJsonSync } from "../storage.js";

const FILE = "frecency.json";
const WRITE_DELAY_MS = 2000;

export class LaunchHistory {
  constructor() {
    this.ranking = new Frecency();
    this._path = dataPath(FILE);
    this._writeId = 0;
    readJson(this._path).then((saved) => {
      if (saved) this.ranking.load(saved);
    });
  }

  note(key) {
    this.ranking.record(key);
    if (this._writeId) return;
    this._writeId = GLib.timeout_add(GLib.PRIORITY_LOW, WRITE_DELAY_MS, () => {
      this._writeId = 0;
      writeJson(this._path, this.ranking);
      return GLib.SOURCE_REMOVE;
    });
  }

  forget() {
    this.ranking.clear();
    deleteFile(this._path);
  }

  close() {
    if (!this._writeId) return;
    GLib.Source.remove(this._writeId);
    this._writeId = 0;
    writeJsonSync(this._path, this.ranking);
  }
}
