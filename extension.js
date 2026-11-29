/*
 * Işıldak, a keyboard-first launcher for GNOME Shell
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Runs inside GNOME Shell, so hotkeys, focus, pasting and window placement
 * behave the same on Wayland and X11 without portals or xdotool.
 */

import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";

import { LauncherController } from "./lib/core/controller.js";

export default class IsildakExtension extends Extension {
  enable() {
    this.controller = new LauncherController(this, this.getSettings("org.gnome.shell.extensions.isildak"));
    this.controller.start();
  }

  disable() {
    this.controller?.stop();
    this.controller = null;
  }
}
