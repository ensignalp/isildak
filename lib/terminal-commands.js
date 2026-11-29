/*
 * Işıldak, terminal emulator argv and command history
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module. The user's command is passed to their shell as one argv
 * element (`$SHELL -c <command>`), never spliced into another string.
 */

/** Ordered by preference; the first one found in PATH is used. */
export const TERMINALS = ["ptyxis", "kgx", "gnome-terminal", "konsole", "kitty", "alacritty", "wezterm", "foot", "xterm"];

/**
 * argv that opens a terminal running `command` in `cwd` and keeps the shell
 * open afterwards, or null when no terminal is known.
 */
export function terminalArgv(terminal, path, shell, command, cwd) {
  // keep the window open after the command finishes
  const script = command ? `${command}; exec ${shell}` : `exec ${shell}`;
  const inner = [shell, "-c", script];
  switch (terminal) {
    case "ptyxis": return [path, "--new-window", "-d", cwd, "-x", shellQuoteJoin(inner)];
    case "kgx": return [path, `--working-directory=${cwd}`, "-e", shellQuoteJoin(inner)];
    case "gnome-terminal": return [path, `--working-directory=${cwd}`, "--", ...inner];
    case "konsole": return [path, "--workdir", cwd, "-e", ...inner];
    case "kitty": return [path, "--directory", cwd, ...inner];
    case "alacritty": return [path, "--working-directory", cwd, "-e", ...inner];
    case "wezterm": return [path, "start", "--cwd", cwd, "--", ...inner];
    case "foot": return [path, `--working-directory=${cwd}`, ...inner];
    case "xterm": return [path, "-e", ...inner];
    default: return null;
  }
}

/** POSIX single-quote each word, for terminals that take one command string. */
export function shellQuoteJoin(words) {
  return words.map((w) => (/^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`)).join(" ");
}

/** Most recent first, de-duplicated, capped. */
export function pushHistory(history, command, max = 100) {
  const c = command.trim();
  if (!c) return history;
  return [c, ...history.filter((h) => h !== c)].slice(0, max);
}
