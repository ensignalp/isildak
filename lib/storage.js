/*
 * Işıldak, small JSON files in XDG dirs
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Reads and writes are asynchronous so the shell's main loop never waits on
 * the disk. A synchronous write is only offered for disable(), where the
 * file is a few kilobytes and the extension is about to go away.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

const APP_DIR = "isildak";
const decoder = new TextDecoder();
const encoder = new TextEncoder();

export function dataPath(name) {
  return GLib.build_filenamev([GLib.get_user_data_dir(), APP_DIR, name]);
}

export function cachePath(name) {
  return GLib.build_filenamev([GLib.get_user_cache_dir(), APP_DIR, name]);
}

export function readJson(path) {
  const file = Gio.File.new_for_path(path);
  return new Promise((resolve) => {
    file.load_contents_async(null, (_source, result) => {
      try {
        const [, bytes] = file.load_contents_finish(result);
        resolve(JSON.parse(decoder.decode(bytes)));
      } catch (_error) {
        resolve(null); // missing or corrupt: start fresh
      }
    });
  });
}

function ensureParent(path) {
  GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700);
}

export function writeJson(path, data) {
  ensureParent(path);
  const file = Gio.File.new_for_path(path);
  const bytes = new GLib.Bytes(encoder.encode(JSON.stringify(data)));
  return new Promise((resolve) => {
    file.replace_contents_bytes_async(
      bytes,
      null,
      false,
      Gio.FileCreateFlags.REPLACE_DESTINATION,
      null,
      (_source, result) => {
        try {
          file.replace_contents_finish(result);
          resolve(true);
        } catch (error) {
          console.debug(`[Işıldak] Could not write ${path}: ${error.message}`);
          resolve(false);
        }
      },
    );
  });
}

export function writeJsonSync(path, data) {
  try {
    ensureParent(path);
    GLib.file_set_contents(path, JSON.stringify(data));
  } catch (error) {
    console.debug(`[Işıldak] Could not write ${path}: ${error.message}`);
  }
}

export function deleteFile(path) {
  try {
    Gio.File.new_for_path(path).delete(null);
  } catch (_error) {}
}
