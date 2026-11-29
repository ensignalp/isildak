/*
 * Işıldak, global hotkeys
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Hotkeys are grabbed from Mutter as accelerators, so they fire on Wayland
 * and X11 alike, even while another application has focus.
 */

import Meta from "gi://Meta";
import Shell from "gi://Shell";

import * as Main from "resource:///org/gnome/shell/ui/main.js";

/** Used when none of the configured hotkeys can be grabbed. */
export const SAFE_HOTKEY = "<Control><Super>space";

/** Where a grabbed hotkey is allowed to fire (not on the lock screen). */
const ALLOWED_IN = Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP;

/** Configured launcher hotkeys, empty entries dropped, duplicates removed. */
export function launcherHotkeys(settings) {
  const wanted = [...new Set(settings.get_strv("shortcut-key").map((s) => s.trim()).filter(Boolean))];
  return wanted.length ? wanted : [SAFE_HOTKEY];
}

export class Hotkeys {
  constructor() {
    /** action id → { accelerator, run } */
    this.active = new Map();
    this._signal = global.display.connect("accelerator-activated", (_d, action) => this.active.get(action)?.run());
  }

  /** Grabs `accelerator`; returns false when Mutter refuses (already taken). */
  bind(accelerator, run) {
    const action = global.display.grab_accelerator(accelerator, Meta.KeyBindingFlags.NONE);
    if (action === Meta.KeyBindingAction.NONE) return false;
    Main.wm.allowKeybinding(Meta.external_binding_name_for_action(action), ALLOWED_IN);
    this.active.set(action, { accelerator, run });
    return true;
  }

  releaseAll() {
    for (const action of this.active.keys()) global.display.ungrab_accelerator(action);
    this.active.clear();
  }

  destroy() {
    this.releaseAll();
    global.display.disconnect(this._signal);
  }
}
