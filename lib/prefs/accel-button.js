/*
 * Işıldak, "press a shortcut" button for the preferences window
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Shows the shortcut stored at position `slot` of a string-array setting.
 * Clicking opens a small dialog that records the next key combination:
 * Escape cancels, Backspace clears, anything else valid is saved.
 */

import Adw from "gi://Adw";
import Gdk from "gi://Gdk";
import GObject from "gi://GObject";
import Gtk from "gi://Gtk";

/** Keys that are never accepted on their own with only Shift (or nothing). */
const NEEDS_MODIFIER = new Set([
  Gdk.KEY_Tab, Gdk.KEY_ISO_Left_Tab, Gdk.KEY_Return, Gdk.KEY_KP_Enter, Gdk.KEY_space,
  Gdk.KEY_Up, Gdk.KEY_Down, Gdk.KEY_Left, Gdk.KEY_Right, Gdk.KEY_Home, Gdk.KEY_End,
  Gdk.KEY_Page_Up, Gdk.KEY_Page_Down,
]);

function acceptable(keyval, mods) {
  const meaningful = mods & ~Gdk.ModifierType.SHIFT_MASK;
  if (!meaningful) {
    // function keys alone are fine; letters, digits and navigation need a modifier
    const isFunctionKey = keyval >= Gdk.KEY_F1 && keyval <= Gdk.KEY_F35;
    if (!isFunctionKey || NEEDS_MODIFIER.has(keyval)) return false;
  }
  return Gtk.accelerator_valid(keyval, mods);
}

export const AccelButton = GObject.registerClass(
  class IsildakAccelButton extends Gtk.Button {
    _init(settings, key, slot = 0) {
      super._init({ valign: Gtk.Align.CENTER, has_frame: false });
      this._settings = settings;
      this._key = key;
      this._slot = slot;
      this._label = new Gtk.ShortcutLabel({ disabled_text: "Set shortcut…" });
      this.set_child(this._label);
      this._show();
      this._watch = settings.connect(`changed::${key}`, () => this._show());
      this.connect("destroy", () => settings.disconnect(this._watch));
      this.connect("clicked", () => this._record());
    }

    _show() {
      this._label.accelerator = this._settings.get_strv(this._key)[this._slot] ?? "";
    }

    _store(accel) {
      const list = this._settings.get_strv(this._key);
      while (list.length <= this._slot) list.push("");
      list[this._slot] = accel;
      while (list.length > 1 && list.at(-1) === "") list.pop();
      this._settings.set_strv(this._key, list);
    }

    _record() {
      const dialog = new Adw.AlertDialog({
        heading: "Press a shortcut",
        body: "Escape cancels · Backspace clears",
      });
      dialog.add_response("cancel", "Cancel");
      const keys = new Gtk.EventControllerKey();
      keys.connect("key-pressed", (_c, keyval, _code, state) => {
        const mods = state & Gtk.accelerator_get_default_mod_mask() & ~Gdk.ModifierType.LOCK_MASK;
        if (!mods && keyval === Gdk.KEY_Escape) {
          dialog.close();
        } else if (!mods && keyval === Gdk.KEY_BackSpace) {
          this._store("");
          dialog.close();
        } else if (acceptable(Gdk.keyval_to_lower(keyval), mods)) {
          this._store(Gtk.accelerator_name(Gdk.keyval_to_lower(keyval), mods));
          dialog.close();
        }
        return Gdk.EVENT_STOP;
      });
      dialog.add_controller(keys);
      dialog.present(this.get_root());
    }
  },
);
