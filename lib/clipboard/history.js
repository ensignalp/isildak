/*
 * Işıldak, clipboard history store
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module (no gi:// imports). Keeps text, colour and image entries,
 * newest first, with pinned entries exempt from the size limit. Re-copying
 * an existing entry moves it to the top instead of duplicating it.
 */

export const DEFAULT_LIMIT = 200;
const PREVIEW_LENGTH = 300;

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNC_RE = /^(?:rgba?|hsla?)\(\s*[\d.]+%?\s*(?:,\s*|\s+)[\d.]+%?\s*(?:,\s*|\s+)[\d.]+%?\s*(?:(?:,|\/)\s*[\d.]+%?\s*)?\)$/i;

/** The CSS colour if `text` is exactly one colour literal, else null. */
export function detectColor(text) {
  const t = String(text ?? "").trim();
  if (t.length > 40) return null;
  if (HEX_RE.test(t) || FUNC_RE.test(t)) return t;
  return null;
}

export function relativeTime(time, now = Date.now()) {
  const s = Math.max(0, Math.round((now - time) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/** One-line preview: first non-empty line, whitespace collapsed. */
export function previewText(text) {
  const line = String(text).split("\n").map((l) => l.trim()).find((l) => l !== "") ?? "";
  const collapsed = line.replace(/\s+/g, " ");
  return collapsed.length > PREVIEW_LENGTH ? `${collapsed.slice(0, PREVIEW_LENGTH)}…` : collapsed;
}

let counter = 0;
function newId(now) {
  counter = (counter + 1) % 1e6;
  return `${now.toString(36)}-${counter.toString(36)}`;
}

/**
 * @typedef {Object} ClipEntry
 * @property {string} id
 * @property {"text"|"color"|"image"} kind
 * @property {string} [text]     text and color entries
 * @property {string} [path]     image entries: cached file
 * @property {string} [hash]     image entries: content checksum
 * @property {string} [mime]
 * @property {number} [bytes]
 * @property {number} time
 * @property {boolean} pinned
 */

export class ClipboardHistory {
  constructor({ limit = DEFAULT_LIMIT } = {}) {
    this.limit = limit;
    /** @type {ClipEntry[]} newest first */
    this._entries = [];
  }

  get entries() {
    return this._entries;
  }

  get size() {
    return this._entries.length;
  }

  /**
   * Adds text or an image. Returns { entry, evicted } where `evicted` lists
   * removed entries (so the caller can delete their image files).
   */
  add(item, now = Date.now()) {
    const key = item.kind === "image" ? `img:${item.hash}` : `txt:${item.text}`;
    const existing = this._entries.find((e) => keyOf(e) === key);
    if (existing) {
      this._entries = [existing, ...this._entries.filter((e) => e !== existing)];
      existing.time = now;
      return { entry: existing, evicted: [] };
    }
    const entry = { id: newId(now), time: now, pinned: false, ...item };
    if (entry.kind !== "image") entry.kind = detectColor(entry.text) ? "color" : "text";
    this._entries.unshift(entry);
    return { entry, evicted: this._evict() };
  }

  get(id) {
    return this._entries.find((e) => e.id === id) ?? null;
  }

  togglePin(id) {
    const entry = this.get(id);
    if (entry) entry.pinned = !entry.pinned;
    return entry;
  }

  remove(id) {
    const entry = this.get(id);
    if (entry) this._entries = this._entries.filter((e) => e !== entry);
    return entry;
  }

  /** Removes unpinned entries (or all with `includePinned`); returns them. */
  clear({ includePinned = false } = {}) {
    const removed = this._entries.filter((e) => includePinned || !e.pinned);
    this._entries = this._entries.filter((e) => !removed.includes(e));
    return removed;
  }

  /** Pinned first, then newest; filtered by a case-insensitive query. */
  search(query = "") {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (e) => {
      if (words.length === 0) return true;
      const hay = e.kind === "image" ? `image ${e.mime ?? ""}` : `${e.kind} ${e.text}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    };
    const list = this._entries.filter(matches);
    return [...list.filter((e) => e.pinned), ...list.filter((e) => !e.pinned)];
  }

  setLimit(limit) {
    this.limit = limit;
    return this._evict();
  }

  toJSON() {
    return { version: 1, entries: this._entries };
  }

  load(data) {
    const entries = data && data.version === 1 && Array.isArray(data.entries) ? data.entries : [];
    this._entries = entries.filter(
      (e) => e && typeof e.id === "string" && Number.isFinite(e.time) &&
        (e.kind === "image" ? typeof e.path === "string" : typeof e.text === "string"),
    );
    return this._evict();
  }

  _evict() {
    const unpinned = this._entries.filter((e) => !e.pinned);
    if (unpinned.length <= this.limit) return [];
    const evicted = unpinned.slice(this.limit);
    this._entries = this._entries.filter((e) => !evicted.includes(e));
    return evicted;
  }
}

function keyOf(e) {
  return e.kind === "image" ? `img:${e.hash}` : `txt:${e.text}`;
}
