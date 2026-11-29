/*
 * Işıldak, streaming subprocess output
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Runs argv directly (no shell) and reads stdout line by line with async
 * reads, so the shell never waits on the child. The child is killed when
 * the line limit is reached, the deadline passes, or `cancellable` fires
 * because a newer keystroke superseded the query.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

const cache = new Map();
const CHUNK_SIZE = 16 * 1024;

/** Absolute path of a program in PATH, cached; null when missing. */
export function findProgram(name) {
  if (!cache.has(name)) cache.set(name, GLib.find_program_in_path(name));
  return cache.get(name);
}

export function forgetPrograms() {
  cache.clear();
}

// Raw chunks, not read_line(): GJS treats its result as a zero-terminated
// array, which would cut "path\0line:text" output at the NUL.
function readChunk(stream, cancellable) {
  return new Promise((resolve, reject) => {
    stream.read_bytes_async(CHUNK_SIZE, GLib.PRIORITY_DEFAULT, cancellable, (_s, res) => {
      try {
        const bytes = stream.read_bytes_finish(res);
        resolve(bytes.get_size() === 0 ? null : bytes.get_data());
      } catch (error) {
        reject(error);
      }
    });
  });
}

/**
 * @param {string[]} argv
 * @param {{limit?: number, timeoutMs?: number, cancellable?: Gio.Cancellable, cwd?: string}} options
 * @returns {Promise<string[]>} lines read (possibly truncated); rejects only on spawn failure
 */
export async function streamLines(argv, { limit = 100, timeoutMs = 5000, cancellable = null, cwd = null } = {}) {
  const launcher = new Gio.SubprocessLauncher({
    flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
  });
  if (cwd) launcher.set_cwd(cwd);
  const proc = launcher.spawnv(argv);
  const stream = proc.get_stdout_pipe();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  const lines = [];
  let pending = new Uint8Array(0); // bytes after the last newline
  const take = (bytes) => {
    const line = decoder.decode(bytes);
    if (line !== "" && lines.length < limit) lines.push(line);
  };

  const kill = () => {
    try {
      proc.force_exit();
    } catch (_error) {}
  };
  const cancelId = cancellable ? cancellable.connect(kill) : 0;
  let timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
    timeoutId = 0;
    kill();
    return GLib.SOURCE_REMOVE;
  });

  try {
    while (lines.length < limit) {
      const chunk = await readChunk(stream, cancellable);
      if (chunk === null) {
        // last line without a trailing newline (only on a clean EOF)
        if (pending.length) take(pending);
        break;
      }
      // split on bytes so a multi-byte character across chunks stays intact
      const data = new Uint8Array(pending.length + chunk.length);
      data.set(pending);
      data.set(chunk, pending.length);
      let start = 0;
      for (let i = 0; i < data.length; i++) {
        if (data[i] !== 10) continue;
        take(data.subarray(start, i));
        start = i + 1;
      }
      pending = data.slice(start);
    }
  } catch (_error) {
    // cancelled or killed: return what we have
  } finally {
    if (timeoutId) GLib.Source.remove(timeoutId);
    if (cancelId) cancellable.disconnect(cancelId);
    kill(); // no-op if it already exited
    proc.wait_async(null, () => {}); // reap
  }
  return lines;
}

/**
 * Runs argv and collects its output (stdout, plus stderr when merged), for
 * commands whose whole result matters: shell commands, scripts, gh, sqlite3.
 *
 * @returns {Promise<{output: string, status: number|null, timedOut: boolean, cancelled: boolean, truncated: boolean}>}
 */
export async function runCapture(argv, {
  timeoutMs = 30000, cancellable = null, cwd = null, maxBytes = 512 * 1024, mergeStderr = true, env = null,
} = {}) {
  const launcher = new Gio.SubprocessLauncher({
    flags: Gio.SubprocessFlags.STDOUT_PIPE | (mergeStderr ? Gio.SubprocessFlags.STDERR_MERGE : Gio.SubprocessFlags.STDERR_SILENCE),
  });
  if (cwd) launcher.set_cwd(cwd);
  if (env) for (const [key, value] of Object.entries(env)) launcher.setenv(key, value, true);
  const proc = launcher.spawnv(argv);
  const stream = proc.get_stdout_pipe();
  const chunks = [];
  let size = 0;
  let timedOut = false;
  let truncated = false;

  const kill = () => {
    try {
      proc.force_exit();
    } catch (_error) {}
  };
  const cancelId = cancellable ? cancellable.connect(kill) : 0;
  let timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
    timeoutId = 0;
    timedOut = true;
    kill();
    return GLib.SOURCE_REMOVE;
  });

  try {
    for (;;) {
      const chunk = await readChunk(stream, cancellable);
      if (chunk === null) break;
      if (size + chunk.length > maxBytes) {
        chunks.push(chunk.subarray(0, maxBytes - size));
        size = maxBytes;
        truncated = true;
        kill();
        break;
      }
      chunks.push(chunk);
      size += chunk.length;
    }
  } catch (_error) {
    // cancelled or killed
  }

  const status = await new Promise((resolve) => {
    proc.wait_async(null, (p, res) => {
      try {
        p.wait_finish(res);
        resolve(p.get_if_exited() ? p.get_exit_status() : null);
      } catch (_error) {
        resolve(null);
      }
    });
  });
  if (timeoutId) GLib.Source.remove(timeoutId);
  if (cancelId) cancellable.disconnect(cancelId);

  const all = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.length;
  }
  return {
    output: new TextDecoder("utf-8", { fatal: false }).decode(all),
    status,
    timedOut,
    cancelled: !!cancellable?.is_cancelled(),
    truncated,
  };
}
