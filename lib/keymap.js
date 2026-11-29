/*
 * Işıldak, launcher key map
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module: maps a key name (as returned by Clutter.keyval_name) and
 * modifier state to a launcher command, so the bindings are unit-testable.
 */

const PAGE_STEP = 5;

/**
 * @param {{key: string, ctrl?: boolean, alt?: boolean, shift?: boolean}} press
 * @returns {null | {type: "move", step: number} | {type: "edge", end: boolean}
 *   | {type: "activate", which: "primary"|"secondary"} | {type: "quick", index: number}
 *   | {type: "escape"} | {type: "back"} | {type: "item-action", id: string}}
 */
export function commandFor({ key, ctrl = false, alt = false, shift = false, empty = false }) {
  if (!key) return null;
  const lower = key.length === 1 ? key.toLowerCase() : key;

  if (key === "Escape") return { type: "escape" };
  if (key === "BackSpace" && empty && !ctrl && !alt) return { type: "back" };

  // Item actions; the extension declines them when they don't apply, so the
  // key then falls through to the entry (e.g. Ctrl+Delete deletes a word).
  if (ctrl && shift && lower === "p") return { type: "item-action", id: "pin" };
  if (ctrl && !alt && lower === "y") return { type: "preview" };
  if (ctrl && !alt && (key === "Delete" || key === "KP_Delete")) return { type: "item-action", id: "delete" };

  if (key === "Return" || key === "KP_Enter" || key === "ISO_Enter")
    return { type: "activate", which: ctrl || alt ? "secondary" : "primary" };

  if (alt && !ctrl && /^[1-9]$/.test(key)) return { type: "quick", index: Number(key) - 1 };
  if (alt && !ctrl && /^KP_[1-9]$/.test(key)) return { type: "quick", index: Number(key.slice(3)) - 1 };

  if (key === "Down") return { type: "move", step: 1 };
  if (key === "Up") return { type: "move", step: -1 };
  if (key === "Tab") return { type: "move", step: shift ? -1 : 1 };
  if (key === "ISO_Left_Tab") return { type: "move", step: -1 };
  if (key === "Page_Down") return { type: "move", step: PAGE_STEP };
  if (key === "Page_Up") return { type: "move", step: -PAGE_STEP };

  if (ctrl && !alt) {
    if (lower === "n" || lower === "j") return { type: "move", step: 1 };
    if (lower === "p" || lower === "k") return { type: "move", step: -1 };
    if (key === "Home") return { type: "edge", end: false };
    if (key === "End") return { type: "edge", end: true };
  }
  return null;
}
