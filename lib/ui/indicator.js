/*
 * Işıldak, top bar button
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 */

import Clutter from "gi://Clutter";
import GObject from "gi://GObject";
import St from "gi://St";

import * as PanelMenu from "resource:///org/gnome/shell/ui/panelMenu.js";

export const Indicator = GObject.registerClass(
  class IsildakIndicator extends PanelMenu.Button {
    /** @param {() => void} onPress */
    _init(onPress) {
      // dontCreateMenu = true: a click opens the launcher, not a dropdown
      super._init(0.5, "Işıldak", true);
      this.add_style_class_name("isildak-indicator");
      this.add_child(new St.Icon({ icon_name: "system-search-symbolic", style_class: "system-status-icon" }));
      this.connect("button-press-event", () => {
        onPress();
        return true;
      });
      this.connect("touch-event", (_actor, event) => {
        if (event.type() === Clutter.EventType.TOUCH_BEGIN) onPress();
        return true;
      });
    }
  },
);
