/*
 * Işıldak, script commands (the plugin mechanism)
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Any executable with an @isildak./@raycast. comment header in a scripts
 * folder becomes a launcher command. Folders are watched, so adding or
 * editing a script needs no reload.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { runCapture } from "../process.js";
import { expandRoots } from "../files/tools.js";
import { parseScriptHeader } from "./parse.js";

const HEAD_BYTES = 4096;
const RESCAN_DELAY_MS = 400;
export const DEFAULT_SCRIPT_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), "isildak", "scripts"]);

function promisify(start, finish) {
  return new Promise((resolve, reject) => start((src, res) => {
    try {
      resolve(finish(src, res));
    } catch (error) {
      reject(error);
    }
  }));
}

async function readHead(file) {
  const stream = await promisify((cb) => file.read_async(GLib.PRIORITY_LOW, null, cb), (f, res) => f.read_finish(res));
  try {
    const bytes = await promisify((cb) => stream.read_bytes_async(HEAD_BYTES, GLib.PRIORITY_LOW, null, cb), (s, res) => s.read_bytes_finish(res));
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes.get_data() ?? new Uint8Array());
  } finally {
    stream.close_async(GLib.PRIORITY_LOW, null, null);
  }
}

export class ScriptIndex {
  /** @param {() => string[]} dirs  configured folders (may contain ~) */
  constructor(dirs) {
    this._dirs = dirs;
    this._scripts = [];
    this._monitors = [];
    this._rescanId = 0;
    this._disposed = false;
  }

  get scripts() {
    return this._scripts;
  }

  start() {
    this._watch();
    this.rescan();
  }

  dispose() {
    this._disposed = true;
    if (this._rescanId) GLib.Source.remove(this._rescanId);
    this._rescanId = 0;
    for (const [monitor, id] of this._monitors) {
      monitor.disconnect(id);
      monitor.cancel();
    }
    this._monitors = [];
  }

  /** Call when the folder setting changes. */
  reconfigure() {
    this.dispose();
    this._disposed = false;
    this.start();
  }

  _paths() {
    return expandRoots(this._dirs(), GLib.get_home_dir());
  }

  _watch() {
    for (const path of this._paths()) {
      try {
        const monitor = Gio.File.new_for_path(path).monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        const id = monitor.connect("changed", () => this._scheduleRescan());
        this._monitors.push([monitor, id]);
      } catch (_error) {
        // folder missing: nothing to watch yet
      }
    }
  }

  _scheduleRescan() {
    if (this._rescanId) GLib.Source.remove(this._rescanId);
    this._rescanId = GLib.timeout_add(GLib.PRIORITY_LOW, RESCAN_DELAY_MS, () => {
      this._rescanId = 0;
      this.rescan();
      return GLib.SOURCE_REMOVE;
    });
  }

  async rescan() {
    const found = [];
    for (const dirPath of this._paths()) {
      const dir = Gio.File.new_for_path(dirPath);
      let enumerator;
      try {
        enumerator = await promisify(
          (cb) => dir.enumerate_children_async("standard::name,standard::type,access::can-execute", Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, null, cb),
          (d, res) => d.enumerate_children_finish(res));
      } catch (_error) {
        continue;
      }
      for (;;) {
        const infos = await promisify((cb) => enumerator.next_files_async(50, GLib.PRIORITY_LOW, null, cb), (e, res) => e.next_files_finish(res)).catch(() => []);
        if (infos.length === 0) break;
        for (const info of infos) {
          if (info.get_file_type() !== Gio.FileType.REGULAR || !info.get_attribute_boolean("access::can-execute")) continue;
          if (info.get_name().startsWith(".")) continue;
          const file = dir.get_child(info.get_name());
          const meta = parseScriptHeader(await readHead(file).catch(() => ""));
          if (meta) found.push({ ...meta, path: file.get_path(), id: `script:${file.get_path()}` });
        }
      }
      enumerator.close_async(GLib.PRIORITY_LOW, null, null);
    }
    if (!this._disposed) this._scripts = found.sort((a, b) => a.title.localeCompare(b.title));
    return this._scripts;
  }

  /** Runs a script with its argument values; resolves with runCapture's result. */
  run(script, args, cancellable) {
    const cwd = script.currentDirectoryPath
      ? expandRoots([script.currentDirectoryPath], GLib.get_home_dir())[0]
      : GLib.path_get_dirname(script.path);
    return runCapture([script.path, ...args], { cwd, timeoutMs: 120000, cancellable });
  }
}

/** Creates the default folder with a sample script, when asked from preferences. */
export function createSampleScript() {
  GLib.mkdir_with_parents(DEFAULT_SCRIPT_DIR, 0o755);
  const path = GLib.build_filenamev([DEFAULT_SCRIPT_DIR, "hello.sh"]);
  if (!GLib.file_test(path, GLib.FileTest.EXISTS)) {
    GLib.file_set_contents(path, [
      "#!/usr/bin/env bash",
      "# @isildak.title Say Hello",
      "# @isildak.mode fullOutput",
      "# @isildak.icon 👋",
      "# @isildak.packageName Examples",
      "# @isildak.description Sample script command: edit me",
      '# @isildak.argument1 { "type": "text", "placeholder": "name", "optional": true }',
      "",
      'echo "Hello, ${1:-world}! Today is $(date +%A)."',
      "",
    ].join("\n"));
    GLib.chmod(path, 0o755);
  }
  return DEFAULT_SCRIPT_DIR;
}
