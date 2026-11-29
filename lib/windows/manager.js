/*
 * Işıldak, keyboard-driven window placement
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Talks to Mutter directly (Meta.Window), which is why it works on Wayland:
 * no client is asked to move itself. Optional global shortcuts per action
 * are registered through Main.wm.addKeybinding from the wm-* settings.
 */

import GLib from "gi://GLib";
import Meta from "gi://Meta";
import Shell from "gi://Shell";

import * as Main from "resource:///org/gnome/shell/ui/main.js";

import { WINDOW_ACTIONS, cycleMonitor, mapBetweenAreas, targetRect } from "./geometry.js";

const REAPPLY_DELAY_MS = 60;

function isMaximized(win) {
  if (typeof win.is_maximized === "function") return win.is_maximized(); // GNOME 49+
  return win.get_maximized() !== 0;
}

function unmaximize(win) {
  if (!isMaximized(win)) return false;
  if (typeof win.is_maximized === "function") win.unmaximize();
  else win.unmaximize(Meta.MaximizeFlags.BOTH);
  return true;
}

function maximize(win) {
  if (typeof win.is_maximized === "function") win.maximize();
  else win.maximize(Meta.MaximizeFlags.BOTH);
}

function frameRect(win) {
  const r = win.get_frame_rect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

function workArea(win, monitor = win.get_monitor()) {
  const r = win.get_work_area_for_monitor(monitor);
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

export function isManageable(win) {
  // a destroyed window loses its actor; never touch it then
  return !!win && !!win.get_compositor_private() &&
    win.get_window_type() === Meta.WindowType.NORMAL && !win.is_skip_taskbar?.();
}

export class WindowManager {
  constructor(settings) {
    this._settings = settings;
    this._saved = new Map(); // stable sequence -> rect before the first snap
    this._bound = [];
    this._timeouts = new Set();
  }

  enableKeybindings() {
    for (const { id } of WINDOW_ACTIONS) {
      const name = `wm-${id}`;
      const action = Main.wm.addKeybinding(name, this._settings, Meta.KeyBindingFlags.NONE, Shell.ActionMode.NORMAL,
        () => this.run(id, global.display.focus_window));
      if (action !== Meta.KeyBindingAction.NONE) this._bound.push(name);
    }
  }

  disable() {
    for (const name of this._bound) Main.wm.removeKeybinding(name);
    this._bound = [];
    for (const id of this._timeouts) GLib.Source.remove(id);
    this._timeouts.clear();
    this._saved.clear();
  }

  /** Applies `action` to `win`. Returns false if the window can't be managed. */
  run(action, win) {
    if (!isManageable(win)) return false;
    const seq = win.get_stable_sequence();

    switch (action) {
      case "minimize":
        win.minimize();
        return true;
      case "close":
        win.delete(global.get_current_time());
        return true;
      case "fullscreen":
        if (win.is_fullscreen()) win.unmake_fullscreen();
        else win.make_fullscreen();
        return true;
      case "maximize":
        if (isMaximized(win)) {
          unmaximize(win);
        } else {
          this._remember(win);
          maximize(win);
        }
        return true;
      case "restore": {
        const rect = this._saved.get(seq);
        unmaximize(win);
        if (rect) this._place(win, rect);
        this._saved.delete(seq);
        return true;
      }
      case "next-display":
      case "previous-display":
        return this._moveToDisplay(win, action === "next-display" ? 1 : -1);
    }

    const rect = targetRect(action, workArea(win), {
      gap: this._settings.get_int("window-gap"),
      frame: frameRect(win),
      almostRatio: this._settings.get_int("almost-maximize-percent") / 100,
    });
    if (!rect) return false;
    this._remember(win);
    this._place(win, rect);
    return true;
  }

  _remember(win) {
    const seq = win.get_stable_sequence();
    if (!this._saved.has(seq) && !isMaximized(win)) this._saved.set(seq, frameRect(win));
  }

  _place(win, rect) {
    if (win.is_fullscreen()) win.unmake_fullscreen();
    const wasMaximized = unmaximize(win);
    win.move_resize_frame(false, rect.x, rect.y, rect.width, rect.height);
    // Leaving the maximized state is applied asynchronously on Wayland;
    // set the geometry again once the client has caught up.
    if (wasMaximized) {
      const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REAPPLY_DELAY_MS, () => {
        this._timeouts.delete(id);
        win.move_resize_frame(false, rect.x, rect.y, rect.width, rect.height);
        return GLib.SOURCE_REMOVE;
      });
      this._timeouts.add(id);
    }
  }

  _moveToDisplay(win, step) {
    const count = global.display.get_n_monitors();
    const from = win.get_monitor();
    const to = cycleMonitor(from, count, step);
    if (to === from) return false;
    if (isMaximized(win) || win.is_fullscreen()) {
      win.move_to_monitor(to);
      return true;
    }
    this._place(win, mapBetweenAreas(frameRect(win), workArea(win, from), workArea(win, to)));
    return true;
  }
}
