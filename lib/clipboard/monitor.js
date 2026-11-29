/*
 * Işıldak, clipboard watcher
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Listens to the compositor's own selection (Meta.Selection), so it sees
 * every copy on Wayland and X11 without polling. Reads are asynchronous.
 * Content that a password manager flags as secret is skipped.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Meta from "gi://Meta";
import St from "gi://St";

import { cachePath } from "../storage.js";

const READ_DELAY_MS = 80;
const MAX_TEXT_LENGTH = 200_000;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const SECRET_MIMETYPES = ["x-kde-passwordManagerHint", "application/x-kde-passwordManagerHint"];
const TEXT_MIMETYPES = ["text/plain;charset=utf-8", "UTF8_STRING", "text/plain", "STRING", "TEXT"];
const IMAGE_MIMETYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/bmp": "bmp" };

export function imageDir() {
  return cachePath("clipboard");
}

export class ClipboardMonitor {
  /**
   * @param {(item: object) => void} onItem receives {kind:"text", text} or
   *   {kind:"image", hash, path, mime, bytes}
   * @param {() => boolean} saveImages
   */
  constructor(onItem, saveImages) {
    this._onItem = onItem;
    this._saveImages = saveImages;
    this._selection = null;
    this._signalId = 0;
    this._readId = 0;
    this._clipboard = St.Clipboard.get_default();
  }

  enable() {
    if (this._signalId) return;
    this._selection = global.display.get_selection();
    this._signalId = this._selection.connect("owner-changed", (_sel, type) => {
      if (type === Meta.SelectionType.SELECTION_CLIPBOARD) this._scheduleRead();
    });
  }

  disable() {
    if (this._readId) GLib.Source.remove(this._readId);
    this._readId = 0;
    if (this._signalId) this._selection.disconnect(this._signalId);
    this._signalId = 0;
    this._selection = null;
  }

  _scheduleRead() {
    if (this._readId) GLib.Source.remove(this._readId);
    this._readId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, READ_DELAY_MS, () => {
      this._readId = 0;
      this._read();
      return GLib.SOURCE_REMOVE;
    });
  }

  _read() {
    const mimetypes = this._clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD) ?? [];
    if (mimetypes.some((m) => SECRET_MIMETYPES.includes(m))) return;

    if (mimetypes.some((m) => TEXT_MIMETYPES.includes(m))) {
      this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_cb, text) => {
        if (!this._signalId || !text || text.trim() === "" || text.length > MAX_TEXT_LENGTH) return;
        this._onItem({ kind: "text", text });
      });
      return;
    }

    const mime = mimetypes.find((m) => m in IMAGE_MIMETYPES);
    if (mime && this._saveImages()) {
      this._clipboard.get_content(St.ClipboardType.CLIPBOARD, mime, (_cb, bytes) => {
        if (!this._signalId || !bytes || bytes.get_size() === 0 || bytes.get_size() > MAX_IMAGE_BYTES) return;
        this._storeImage(bytes, mime).catch((e) => console.debug(`[Işıldak] Clipboard image not saved: ${e.message}`));
      });
    }
  }

  async _storeImage(bytes, mime) {
    const hash = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
    const dir = imageDir();
    GLib.mkdir_with_parents(dir, 0o700);
    const path = GLib.build_filenamev([dir, `${hash}.${IMAGE_MIMETYPES[mime]}`]);
    const file = Gio.File.new_for_path(path);
    if (!file.query_exists(null)) {
      await new Promise((resolve, reject) => {
        file.replace_contents_bytes_async(bytes, null, false, Gio.FileCreateFlags.PRIVATE, null, (_f, res) => {
          try {
            file.replace_contents_finish(res);
            resolve();
          } catch (error) {
            reject(error);
          }
        });
      });
    }
    if (this._signalId) this._onItem({ kind: "image", hash, path, mime, bytes: bytes.get_size() });
  }
}
