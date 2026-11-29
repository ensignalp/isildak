/*
 * Işıldak, frecency ranking
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module (no gi:// imports). Each launch adds 1 to an exponentially
 * decaying counter, so "frequently AND recently" used items rank first and
 * stale habits fade on their own. Only the decayed value and its timestamp
 * are stored per item, which keeps the history tiny.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const HALF_LIFE_MS = 7 * DAY_MS;
const MAX_ENTRIES = 300;
const MAX_BOOST = 450;
const BOOST_PER_LOG2 = 150;

export class Frecency {
  constructor({ halfLifeMs = HALF_LIFE_MS, maxEntries = MAX_ENTRIES } = {}) {
    this._halfLifeMs = halfLifeMs;
    this._maxEntries = maxEntries;
    /** @type {Map<string, {score: number, time: number}>} */
    this._entries = new Map();
  }

  get size() {
    return this._entries.size;
  }

  record(id, now = Date.now()) {
    if (!id) return;
    const value = this.value(id, now) + 1;
    this._entries.delete(id);
    this._entries.set(id, { score: value, time: now });
    this._evict(now, id);
  }

  /** Decayed launch count at `now`. */
  value(id, now = Date.now()) {
    const entry = this._entries.get(id);
    if (!entry) return 0;
    const age = Math.max(0, now - entry.time);
    return entry.score * 2 ** (-age / this._halfLifeMs);
  }

  /** Score bonus added to a fuzzy match score; bounded so text match still wins. */
  boost(id, now = Date.now()) {
    const value = this.value(id, now);
    if (value <= 0) return 0;
    return Math.min(MAX_BOOST, BOOST_PER_LOG2 * Math.log2(1 + value));
  }

  /** Ids ordered by current frecency, highest first. */
  top(limit, now = Date.now()) {
    return [...this._entries.keys()]
      .map((id) => [id, this.value(id, now)])
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([id]) => id);
  }

  clear() {
    this._entries.clear();
  }

  toJSON() {
    return { version: 1, entries: Object.fromEntries(this._entries) };
  }

  load(data) {
    this._entries.clear();
    const entries = data && data.version === 1 ? data.entries : null;
    if (!entries || typeof entries !== "object") return;
    for (const [id, entry] of Object.entries(entries)) {
      if (entry && Number.isFinite(entry.score) && Number.isFinite(entry.time))
        this._entries.set(id, { score: entry.score, time: entry.time });
    }
    this._evict();
  }

  /** Drops the lowest-ranked entries, never the one just recorded. */
  _evict(now = Date.now(), protectedId = null) {
    const excess = this._entries.size - this._maxEntries;
    if (excess <= 0) return;
    const victims = [...this._entries.keys()]
      .filter((id) => id !== protectedId)
      .map((id) => [id, this.value(id, now)])
      .sort((a, b) => a[1] - b[1])
      .slice(0, excess);
    for (const [id] of victims) this._entries.delete(id);
  }
}
