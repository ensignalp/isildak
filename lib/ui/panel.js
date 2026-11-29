/*
 * Işıldak, the launcher panel
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 *   screen (full work area, catches outside clicks, optional dimming)
 *   └ card
 *     ├ search  [glyph] [chip] [field]
 *     ├ rule
 *     ├ body    [list (scrolls)] [side: Quick Look (scrolls)]
 *     └ bar     [note] ............ [label key] [label key key]
 *
 * The panel draws and reports; it holds no search logic. It tells its
 * owner about typing, key commands and outside clicks through `on`.
 */

import Clutter from "gi://Clutter";
import GLib from "gi://GLib";
import St from "gi://St";

import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { ensureActorVisibleInScrollView } from "resource:///org/gnome/shell/misc/animationUtils.js";

import { commandFor } from "../keymap.js";

const EASE = Clutter.AnimationMode.EASE_OUT_CUBIC;
const START_SCALE = 0.96;
const EDGE_GAP = 32;

/** Look and size; the owner passes a complete set to configure(). */
export const DEFAULT_LOOK = {
  width: 700,
  topOffsetPercent: 22,
  cornerRadius: 16,
  entryFontSize: 21,
  resolvedTheme: "dark",
  backgroundColor: "",
  selectionStyle: "subtle", // subtle | accent | custom
  selectionColor: "rgba(0, 122, 255, 0.9)",
  accentColor: "#3584e4",
  dimBackground: 0,
  animationMs: 150,
  showEntryIcon: true,
  entryIconSize: 20,
  placeholder: "Search apps, files, calculate…",
  showFooter: true,
  resultsMaxHeight: 520,
  previewWidth: 420,
};

function scrollArea(styleClass) {
  return new St.ScrollView({
    style_class: styleClass,
    hscrollbar_policy: St.PolicyType.NEVER,
    vscrollbar_policy: St.PolicyType.AUTOMATIC,
    overlay_scrollbars: true,
  });
}

export class LauncherPanel {
  constructor(look = DEFAULT_LOOK) {
    this.look = { ...DEFAULT_LOOK, ...look };
    /** @type {{query?: () => void, command?: (cmd: object) => boolean|void, dismiss?: () => void}} */
    this.on = {};
    this._open = false;
    this._closing = false;
    this._monitor = -1;
    this._mode = null;
    this._rows = [];
    this._drawnKeys = null;
    this._cursor = -1;
    this._sideOpen = false;
    this._built = false;
    this._teardownId = 0;
    this._handlers = [];
  }

  /* ───────────── state ───────────── */

  get isOpen() {
    return this._open;
  }

  get query() {
    return this._field?.get_text() ?? "";
  }

  set query(text) {
    if (!this._field) return;
    this._field.set_text(text);
    this._field.clutter_text.set_cursor_position(-1);
  }

  get previewVisible() {
    return this._sideOpen;
  }

  configure(look) {
    this.look = { ...this.look, ...look };
    if (!this._built) return;
    this._applyLook();
    if (this._open) this._place();
  }

  /* ───────────── open / close ───────────── */

  open(monitorIndex, { keepText = false } = {}) {
    this._build();
    this._monitor = monitorIndex;
    if (!keepText) this._field.set_text("");
    this.clearRows();
    this._open = true;
    this._closing = false;
    this._place();
    this._screen.show();
    this._animateIn();
    global.stage.set_key_focus(this._field.clutter_text);
    if (keepText) this._field.clutter_text.set_selection(0, -1);
  }

  close() {
    if (!this._built || this._closing || !this._open) return;
    this._open = false;
    this._closing = true;
    global.stage.set_key_focus(null);
    const screen = this._screen;
    const done = () => {
      this._closing = false;
      if (!this._open && this._screen === screen) screen.hide();
    };
    const ms = this.look.animationMs;
    if (ms <= 0) {
      done();
      return;
    }
    this._card.set_pivot_point(0.5, 0);
    this._card.ease({ scale_x: START_SCALE, scale_y: START_SCALE, duration: ms, mode: EASE });
    screen.ease({ opacity: 0, duration: ms, mode: EASE, onStopped: done });
  }

  /** Removes all actors; safe to call more than once. */
  destroy() {
    if (this._teardownId) GLib.Source.remove(this._teardownId);
    this._teardownId = 0;
    if (!this._built) return;
    for (const [actor, id] of this._handlers) actor.disconnect(id);
    this._handlers = [];
    Main.layoutManager.removeChrome(this._screen);
    this._screen.destroy();
    this._built = false;
    this._open = false;
    this._rows = [];
  }

  /** Destroys on the next idle, after any running animation callbacks. */
  destroyLater() {
    this._teardownId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._teardownId = 0;
      this.destroy();
      return GLib.SOURCE_REMOVE;
    });
  }

  /* ───────────── content ───────────── */

  /** Shows a mode chip ("Clipboard") and its placeholder; null = main search. */
  setMode(mode) {
    this._mode = mode;
    if (!this._built) return;
    this._chip.visible = !!mode;
    this._chip.text = mode?.label ?? "";
    this._field.set_hint_text(mode?.placeholder ?? this.look.placeholder);
  }

  /**
   * Draws `items`. Rows are rebuilt only when `keys` (one per item) change;
   * otherwise just the highlight moves. Items may carry `sectionHeader`.
   */
  showRows(items, keys, cursor, createRow) {
    if (!this._built) return;
    const any = items.length > 0;
    this._listScroll.visible = any;
    this._rule.visible = any;
    const signature = keys.join("\n");
    if (signature !== this._drawnKeys) {
      this._drawnKeys = signature;
      this._list.destroy_all_children();
      this._listScroll.vadjustment.value = 0;
      this._rows = items.map((item, i) => {
        if (item.sectionHeader)
          this._list.add_child(new St.Label({ text: item.sectionHeader, style_class: i === 0 ? "isildak-heading first" : "isildak-heading" }));
        const row = createRow(i, item);
        this._list.add_child(row);
        return row;
      });
    }
    this.highlight(cursor);
  }

  clearRows() {
    this._drawnKeys = null;
    this._cursor = -1;
    this._rows = [];
    if (!this._built) return;
    this._list.destroy_all_children();
    this._listScroll.hide();
    this._rule.hide();
    this.setActions(null);
  }

  highlight(cursor) {
    this._cursor = cursor;
    const { selectionStyle, accentColor, selectionColor } = this.look;
    const fill = { accent: accentColor, custom: selectionColor }[selectionStyle] ?? "";
    this._rows.forEach((row, i) => {
      const on = i === cursor;
      row[on ? "add_style_class_name" : "remove_style_class_name"]("selected");
      row[on && fill ? "add_style_class_name" : "remove_style_class_name"]("filled");
      row.set_style(on && fill ? `background-color: ${fill};` : null);
      if (on && this._listScroll.visible && row.get_stage()) ensureActorVisibleInScrollView(this._listScroll, row);
    });
  }

  /** Action bar: a note on the left, Enter / Ctrl+Enter actions on the right. */
  setActions(info) {
    if (!this._built) return;
    this._bar.visible = !!info && this.look.showFooter;
    if (!info) return;
    this._barNote.text = info.left ?? "";
    this._barKeys.destroy_all_children();
    const add = (label, keys) => {
      if (!label) return;
      const hint = new St.BoxLayout({ style_class: "isildak-bar-hint" });
      hint.add_child(new St.Label({ text: label, style_class: "isildak-bar-label", y_align: Clutter.ActorAlign.CENTER }));
      for (const key of keys) hint.add_child(new St.Label({ text: key, style_class: "isildak-bar-key", y_align: Clutter.ActorAlign.CENTER }));
      this._barKeys.add_child(hint);
    };
    add(info.primary, ["↵"]);
    add(info.secondary, ["Ctrl", "↵"]);
  }

  setPreviewVisible(visible) {
    this._sideOpen = !!visible;
    if (!this._built) return;
    this._side.visible = this._sideOpen;
    if (!this._sideOpen) this._side.set_child(null);
    this._card.set_width(this._cardWidth());
    if (this._open) this._place();
  }

  /** Puts `widget` (or a "No preview" note) in the Quick Look side. */
  setPreview(widget, { toEnd = false } = {}) {
    if (!this._built) return;
    const holder = new St.BoxLayout({ orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true });
    holder.add_child(widget ?? new St.Label({
      text: "No preview", style_class: "isildak-preview-empty",
      x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, x_expand: true, y_expand: true,
    }));
    const previous = this._side.get_child();
    this._side.set_child(holder); // a ScrollView child must be scrollable, as BoxLayout is
    previous?.destroy();
    const adjustment = this._side.vadjustment;
    if (!toEnd) {
      adjustment.value = 0;
      return;
    }
    const id = holder.connect("notify::allocation", () => {
      holder.disconnect(id);
      adjustment.value = adjustment.upper - adjustment.page_size;
    });
  }

  /* ───────────── building ───────────── */

  _build() {
    if (this._teardownId) {
      GLib.Source.remove(this._teardownId);
      this._teardownId = 0;
    }
    if (this._built) return;

    this._screen = new St.Widget({ style_class: "isildak-screen", reactive: true, visible: false, layout_manager: new Clutter.FixedLayout() });
    // Only Işıldak's own classes: shell-theme classes would let the theme and
    // other extensions restyle the field (e.g. a light band behind the text).
    this._card = new St.BoxLayout({ style_class: "isildak-card", orientation: Clutter.Orientation.VERTICAL, reactive: true });

    const search = new St.BoxLayout({ style_class: "isildak-search", x_expand: true });
    this._glyphBox = new St.Bin({ style_class: "isildak-search-glyph-box", y_align: Clutter.ActorAlign.CENTER });
    this._glyph = new St.Icon({ icon_name: "system-search-symbolic", style_class: "isildak-search-glyph" });
    this._glyphBox.set_child(this._glyph);
    this._chip = new St.Label({ style_class: "isildak-chip", y_align: Clutter.ActorAlign.CENTER, visible: false });
    this._field = new St.Entry({ style_class: "isildak-search-field", x_expand: true, can_focus: true, y_align: Clutter.ActorAlign.CENTER });
    search.add_child(this._glyphBox);
    search.add_child(this._chip);
    search.add_child(this._field);

    this._rule = new St.Widget({ style_class: "isildak-rule", x_expand: true, visible: false });

    this._list = new St.BoxLayout({ style_class: "isildak-list", orientation: Clutter.Orientation.VERTICAL });
    this._listScroll = scrollArea("isildak-list-scroll");
    this._listScroll.set_child(this._list);
    this._listScroll.x_expand = true;
    this._listScroll.visible = false;
    this._side = scrollArea("isildak-side");
    this._side.visible = false;
    const body = new St.BoxLayout({ style_class: "isildak-body", x_expand: true });
    body.add_child(this._listScroll);
    body.add_child(this._side);

    this._bar = new St.BoxLayout({ style_class: "isildak-bar", visible: false });
    this._barNote = new St.Label({ style_class: "isildak-bar-note", x_expand: true, y_align: Clutter.ActorAlign.CENTER });
    this._barKeys = new St.BoxLayout({ style_class: "isildak-bar-keys", y_align: Clutter.ActorAlign.CENTER });
    this._bar.add_child(this._barNote);
    this._bar.add_child(this._barKeys);

    for (const part of [search, this._rule, body, this._bar]) this._card.add_child(part);
    this._screen.add_child(this._card);

    const text = this._field.clutter_text;
    this._handlers = [
      [text, text.connect("text-changed", () => this._open && this.on.query?.())],
      [text, text.connect("key-press-event", (_a, event) => this._onKey(event))],
      [this._screen, this._screen.connect("button-press-event", (_a, event) => this._onScreenClick(event))],
    ];
    Main.layoutManager.addChrome(this._screen, { affectsStruts: false });
    this._built = true;
    this.setMode(this._mode);
    this._applyLook();
  }

  _cardWidth() {
    return this.look.width + (this._sideOpen ? this.look.previewWidth : 0);
  }

  _applyLook() {
    const look = this.look;
    const theme = look.resolvedTheme === "light" ? "light" : "dark";
    this._screen.remove_style_class_name(theme === "light" ? "isildak-dark" : "isildak-light");
    this._screen.add_style_class_name(`isildak-${theme}`);
    this._screen.set_style(`background-color: rgba(0, 0, 0, ${Math.min(80, Math.max(0, look.dimBackground)) / 100});`);

    this._card.set_style([`border-radius: ${look.cornerRadius}px;`, look.backgroundColor ? `background-color: ${look.backgroundColor};` : ""].join(" "));
    this._card.set_width(this._cardWidth());
    const inner = Math.max(0, look.cornerRadius - 1);
    this._bar.set_style(`border-radius: 0 0 ${inner}px ${inner}px;`);

    this._field.set_style(`font-size: ${look.entryFontSize}px;`);
    this._field.set_hint_text(this._mode?.placeholder ?? look.placeholder);
    this._glyphBox.visible = look.showEntryIcon;
    this._glyph.set_style(`icon-size: ${look.entryIconSize}px;`);
    this._listScroll.set_style(`max-height: ${Math.max(120, look.resultsMaxHeight)}px;`);
    this._side.set_style(`width: ${look.previewWidth}px; min-height: 320px; max-height: ${Math.max(320, look.resultsMaxHeight)}px;`);
    if (!look.showFooter) this._bar.visible = false;
    this.highlight(this._cursor);
  }

  /** Card centred horizontally, `topOffsetPercent` down the monitor's work area. */
  _place() {
    const area = Main.layoutManager.getWorkAreaForMonitor(this._monitor);
    const width = Math.min(this._cardWidth(), area.width - EDGE_GAP);
    this._screen.set_position(area.x, area.y);
    this._screen.set_size(area.width, area.height);
    this._card.set_width(width);
    this._card.set_position(Math.round((area.width - width) / 2), Math.round((area.height * this.look.topOffsetPercent) / 100));
  }

  _animateIn() {
    const ms = this.look.animationMs;
    this._screen.remove_all_transitions();
    this._card.remove_all_transitions();
    this._card.set_pivot_point(0.5, 0);
    if (ms <= 0) {
      this._screen.opacity = 255;
      this._card.set_scale(1, 1);
      return;
    }
    this._screen.opacity = 0;
    this._card.set_scale(START_SCALE, START_SCALE);
    this._screen.ease({ opacity: 255, duration: ms, mode: EASE });
    this._card.ease({ scale_x: 1, scale_y: 1, duration: ms, mode: EASE });
  }

  /* ───────────── input ───────────── */

  _onKey(event) {
    if (!this._open) return Clutter.EVENT_PROPAGATE;
    const mods = event.get_state();
    const command = commandFor({
      key: Clutter.keyval_name(event.get_key_symbol()),
      ctrl: (mods & Clutter.ModifierType.CONTROL_MASK) !== 0,
      alt: (mods & Clutter.ModifierType.MOD1_MASK) !== 0,
      shift: (mods & Clutter.ModifierType.SHIFT_MASK) !== 0,
      empty: this.query === "",
    });
    if (!command) return Clutter.EVENT_PROPAGATE;
    // the owner returns false to let the key reach the text field after all
    return this.on.command?.(command) === false ? Clutter.EVENT_PROPAGATE : Clutter.EVENT_STOP;
  }

  _onScreenClick(event) {
    if (!this._open) return Clutter.EVENT_PROPAGATE;
    const [x, y] = event.get_coords();
    const [left, top] = this._card.get_transformed_position();
    const [w, h] = this._card.get_transformed_size();
    if (x < left || y < top || x > left + w || y > top + h) this.on.dismiss?.();
    return Clutter.EVENT_PROPAGATE;
  }
}
