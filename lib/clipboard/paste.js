/*
 * Işıldak, put an entry back on the clipboard and paste it
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pasting uses a Clutter virtual keyboard created by the compositor itself,
 * so it reaches Wayland and X11 clients alike, no xdotool/ydotool needed.
 */

import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import St from "gi://St";

/** Terminals paste with Ctrl+Shift+V. Matched against the WM class. */
const TERMINAL_HINTS = [
  "terminal", "ptyxis", "kgx", "console", "kitty", "alacritty", "foot", "wezterm",
  "konsole", "tilix", "xterm", "ghostty", "terminator", "blackbox", "rio", "warp",
];

export function isTerminal(window) {
  const wmClass = (window?.get_wm_class?.() ?? "").toLowerCase();
  return TERMINAL_HINTS.some((hint) => wmClass.includes(hint));
}

function loadBytes(path) {
  const file = Gio.File.new_for_path(path);
  return new Promise((resolve, reject) => {
    file.load_bytes_async(null, (_f, res) => {
      try {
        resolve(file.load_bytes_finish(res)[0]);
      } catch (error) {
        reject(error);
      }
    });
  });
}

const wait = (ms) =>
  new Promise((resolve) =>
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      resolve();
      return GLib.SOURCE_REMOVE;
    }),
  );

export class Paster {
  constructor() {
    this._keyboard = null;
    this._disposed = false;
  }

  dispose() {
    this._disposed = true;
    this._keyboard = null;
  }

  /** Puts a history entry on the clipboard. */
  async copy(entry) {
    const clipboard = St.Clipboard.get_default();
    if (entry.kind === "image") {
      const bytes = await loadBytes(entry.path);
      clipboard.set_content(St.ClipboardType.CLIPBOARD, entry.mime || "image/png", bytes);
    } else {
      clipboard.set_text(St.ClipboardType.CLIPBOARD, entry.text);
    }
  }

  /** Copies, waits for the launcher to close, then sends the paste chord. */
  async paste(entry, { window, delayMs }) {
    await this.copy(entry);
    await wait(delayMs);
    if (this._disposed) return;
    if (window && global.display.focus_window !== window) {
      window.activate(global.get_current_time());
      await wait(60);
    }
    this._sendPasteChord(isTerminal(window));
  }

  _sendPasteChord(withShift) {
    if (!this._keyboard) {
      const seat = Clutter.get_default_backend().get_default_seat();
      this._keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    }
    const keys = [Clutter.KEY_Control_L, ...(withShift ? [Clutter.KEY_Shift_L] : []), Clutter.KEY_v];
    const now = () => GLib.get_monotonic_time();
    for (const key of keys) this._keyboard.notify_keyval(now(), key, Clutter.KeyState.PRESSED);
    for (const key of [...keys].reverse()) this._keyboard.notify_keyval(now(), key, Clutter.KeyState.RELEASED);
  }
}
