/*
 * Işıldak, one result row
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * [icon] [title / subtitle] ............ [kind or note] [Alt N]
 */

import Clutter from "gi://Clutter";
import GLib from "gi://GLib";
import Pango from "gi://Pango";
import St from "gi://St";

import { KIND_NAMES } from "../items.js";

const HOME = GLib.get_home_dir();
const QUICK_KEYS = 9;

const KIND_ICONS = {
  file: "text-x-generic", folder: "folder", web: "web-browser-symbolic",
  calc: "accessories-calculator-symbolic", unit: "accessories-calculator-symbolic", currency: "accessories-calculator-symbolic",
};

const shortHome = (path) => (path === HOME || path.startsWith(`${HOME}/`) ? `~${path.slice(HOME.length)}` : path);

function line(text, styleClass, ellipsize = Pango.EllipsizeMode.END) {
  const label = new St.Label({ text, style_class: styleClass, x_align: Clutter.ActorAlign.START });
  label.clutter_text.single_line_mode = true;
  label.clutter_text.ellipsize = ellipsize;
  return label;
}

function themedIcon(size, props) {
  return new St.Icon({ icon_size: size, style_class: "isildak-row-icon", ...props });
}

/** Picks the best visual for the item: app icon, colour, emoji, file icon… */
export function iconFor(item, size) {
  if (item.appData) {
    const texture = item.appData.shellApp?.create_icon_texture(size);
    if (texture) {
      texture.add_style_class_name("isildak-row-icon");
      return texture;
    }
    const gicon = item.appData.desktopInfo?.get_icon();
    return themedIcon(size, gicon ? { gicon } : { icon_name: "application-x-executable" });
  }
  if (item.swatch) {
    const chip = new St.Widget({ style_class: "isildak-row-icon isildak-swatch", width: size, height: size, y_align: Clutter.ActorAlign.CENTER });
    chip.set_style(`background-color: ${item.swatch.replace(/[;{}]/g, "")};`);
    return chip;
  }
  if (item.emoji) {
    const glyph = new St.Label({ text: item.emoji, style_class: "isildak-row-icon isildak-emoji", y_align: Clutter.ActorAlign.CENTER });
    glyph.set_style(`font-size: ${Math.round(size * 0.72)}px; width: ${size}px;`);
    return glyph;
  }
  if (item.gicon) return themedIcon(size, { gicon: item.gicon });
  return themedIcon(size, { icon_name: item.iconName ?? KIND_ICONS[item.type] ?? "application-x-executable" });
}

/**
 * @param {object} item
 * @param {{position: number, iconSize: number, compact: boolean, kindLabels: boolean, quickKeys: boolean, onClick: () => void}} look
 */
export function createRow(item, look) {
  const button = new St.Button({
    style_class: look.compact ? "isildak-row compact" : "isildak-row",
    x_expand: true,
    can_focus: false,
    reactive: true,
  });
  const layout = new St.BoxLayout({ x_expand: true });

  const texts = new St.BoxLayout({ orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER });
  texts.add_child(line(item.title, "isildak-row-title"));
  if (item.subtitle && !look.compact) {
    const isPath = !!item.path && item.subtitle.startsWith("/");
    texts.add_child(line(isPath ? shortHome(item.subtitle) : item.subtitle, "isildak-row-subtitle",
      isPath ? Pango.EllipsizeMode.MIDDLE : Pango.EllipsizeMode.END));
  }

  const extras = new St.BoxLayout({ style_class: "isildak-row-extras", y_align: Clutter.ActorAlign.CENTER });
  const note = item.accessory ?? (look.kindLabels ? KIND_NAMES[item.type] : null);
  if (note) extras.add_child(new St.Label({ text: note, style_class: "isildak-row-kind", y_align: Clutter.ActorAlign.CENTER }));
  if (look.quickKeys && look.position < QUICK_KEYS)
    extras.add_child(new St.Label({ text: `Alt ${look.position + 1}`, style_class: "isildak-keycap", y_align: Clutter.ActorAlign.CENTER }));

  layout.add_child(iconFor(item, look.iconSize));
  layout.add_child(texts);
  layout.add_child(extras);
  button.set_child(layout);
  button.connect("clicked", look.onClick);
  return button;
}
