/*
 * Işıldak, window snapping geometry
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module (no gi:// imports): turns an action name and a monitor work
 * area into the target frame rectangle.
 */

/** [x0, y0, x1, y1] as fractions of the work area. */
const CELLS = {
  "left-half": [0, 0, 1 / 2, 1],
  "right-half": [1 / 2, 0, 1, 1],
  "top-half": [0, 0, 1, 1 / 2],
  "bottom-half": [0, 1 / 2, 1, 1],
  "top-left": [0, 0, 1 / 2, 1 / 2],
  "top-right": [1 / 2, 0, 1, 1 / 2],
  "bottom-left": [0, 1 / 2, 1 / 2, 1],
  "bottom-right": [1 / 2, 1 / 2, 1, 1],
  "left-third": [0, 0, 1 / 3, 1],
  "center-third": [1 / 3, 0, 2 / 3, 1],
  "right-third": [2 / 3, 0, 1, 1],
  "left-two-thirds": [0, 0, 2 / 3, 1],
  "right-two-thirds": [1 / 3, 0, 1, 1],
  "fill": [0, 0, 1, 1],
};

export const WINDOW_ACTIONS = [
  { id: "left-half", title: "Left Half", keywords: "snap tile split" },
  { id: "right-half", title: "Right Half", keywords: "snap tile split" },
  { id: "top-half", title: "Top Half", keywords: "snap tile" },
  { id: "bottom-half", title: "Bottom Half", keywords: "snap tile" },
  { id: "top-left", title: "Top Left Quarter", keywords: "snap corner" },
  { id: "top-right", title: "Top Right Quarter", keywords: "snap corner" },
  { id: "bottom-left", title: "Bottom Left Quarter", keywords: "snap corner" },
  { id: "bottom-right", title: "Bottom Right Quarter", keywords: "snap corner" },
  { id: "left-third", title: "Left Third", keywords: "snap column" },
  { id: "center-third", title: "Center Third", keywords: "snap column middle" },
  { id: "right-third", title: "Right Third", keywords: "snap column" },
  { id: "left-two-thirds", title: "Left Two Thirds", keywords: "snap" },
  { id: "right-two-thirds", title: "Right Two Thirds", keywords: "snap" },
  { id: "fill", title: "Fill Screen", keywords: "snap full size" },
  { id: "maximize", title: "Maximize", keywords: "toggle full zoom" },
  { id: "almost-maximize", title: "Almost Maximize", keywords: "big large" },
  { id: "center", title: "Center Window", keywords: "middle" },
  { id: "restore", title: "Restore Window Size", keywords: "undo previous" },
  { id: "next-display", title: "Move to Next Display", keywords: "monitor screen" },
  { id: "previous-display", title: "Move to Previous Display", keywords: "monitor screen" },
  { id: "minimize", title: "Minimize Window", keywords: "hide" },
  { id: "fullscreen", title: "Toggle Fullscreen", keywords: "full" },
  { id: "close", title: "Close Window", keywords: "quit" },
];

function inset(rect, by) {
  return {
    x: rect.x + by,
    y: rect.y + by,
    width: Math.max(1, rect.width - 2 * by),
    height: Math.max(1, rect.height - 2 * by),
  };
}

function round(rect) {
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

/**
 * Target rectangle for a geometric action, or null for actions that are not
 * a rectangle (maximize, restore, minimize, display moves...).
 * `gap` is the space in pixels around and between windows.
 */
export function targetRect(action, area, { gap = 0, frame = null, almostRatio = 0.9 } = {}) {
  const outer = inset(area, gap / 2);

  if (action in CELLS) {
    const [x0, y0, x1, y1] = CELLS[action];
    return round(inset({
      x: outer.x + x0 * outer.width,
      y: outer.y + y0 * outer.height,
      width: (x1 - x0) * outer.width,
      height: (y1 - y0) * outer.height,
    }, gap / 2));
  }
  if (action === "almost-maximize") {
    const width = area.width * almostRatio;
    const height = area.height * almostRatio;
    return round({ x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) / 2, width, height });
  }
  if (action === "center" && frame) {
    const width = Math.min(frame.width, area.width);
    const height = Math.min(frame.height, area.height);
    return round({ x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) / 2, width, height });
  }
  return null;
}

/** Same relative placement of `frame` from work area `from` on work area `to`. */
export function mapBetweenAreas(frame, from, to) {
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  const width = Math.min(to.width, frame.width * sx);
  const height = Math.min(to.height, frame.height * sy);
  const x = to.x + Math.min(to.width - width, Math.max(0, (frame.x - from.x) * sx));
  const y = to.y + Math.min(to.height - height, Math.max(0, (frame.y - from.y) * sy));
  return round({ x, y, width, height });
}

/** Index of the next/previous monitor, wrapping around. */
export function cycleMonitor(current, count, step) {
  if (count <= 1) return current;
  return (current + step + count) % count;
}
