/*
 * Işıldak, external file/content search commands
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module (no gi:// imports): builds argv for ripgrep/fd with GNU
 * grep/find fallbacks, and parses their output. The query is always passed
 * as a separate argv element after "--" or as a fixed string, never through
 * a shell, so it can't inject options or commands.
 */

/** @typedef {{ rg: string|null, grep: string|null, fd: string|null, find: string|null }} Tools */

export function contentBackend(tools) {
  if (tools.rg) return "rg";
  if (tools.grep) return "grep";
  return null;
}

export function fileBackend(tools) {
  if (tools.fd) return "fd";
  if (tools.find) return "find";
  return null;
}

/**
 * Content search. rg prints "path\0line:text" with --null, grep -Z the same.
 * Smart case: case-insensitive unless the query has an uppercase letter.
 */
export function contentArgv(tools, query, roots, { excludes = [], perFile = 3, hidden = false } = {}) {
  const backend = contentBackend(tools);
  if (backend === "rg") {
    return [
      tools.rg, "--null", "--line-number", "--no-heading", "--with-filename", "--color=never",
      "--smart-case", "--fixed-strings", `--max-count=${perFile}`, "--max-columns=300",
      "--max-columns-preview", "--max-filesize=5M", ...(hidden ? ["--hidden"] : []),
      ...excludes.flatMap((e) => ["--glob", `!${e}`]), "--", query, ...roots,
    ];
  }
  if (backend === "grep") {
    const caseless = query === query.toLowerCase() ? ["--ignore-case"] : [];
    return [
      tools.grep, "--recursive", "--line-number", "--null", "--binary-files=without-match",
      "--no-messages", "--fixed-strings", `--max-count=${perFile}`, ...caseless,
      ...excludes.map((e) => `--exclude-dir=${e}`), ...(hidden ? [] : ["--exclude-dir=.*"]),
      "--", query, ...roots,
    ];
  }
  return null;
}

/** "path\0line:text" -> { path, line, text } or null. */
export function parseContentLine(raw) {
  const nul = raw.indexOf("\0");
  if (nul <= 0) return null;
  const path = raw.slice(0, nul);
  const rest = raw.slice(nul + 1);
  const colon = rest.indexOf(":");
  const line = Number(rest.slice(0, colon));
  if (colon <= 0 || !Number.isInteger(line)) return null;
  return { path, line, text: rest.slice(colon + 1).replace(/\s+/g, " ").trim().slice(0, 300) };
}

function globEscape(text) {
  return text.replace(/[\\*?[\]]/g, (c) => `\\${c}`);
}

/** File-name search, one absolute path per line. */
export function fileArgv(tools, query, roots, { excludes = [], hidden = false } = {}) {
  const backend = fileBackend(tools);
  if (backend === "fd") {
    return [
      tools.fd, "--color=never", "--absolute-path", "--fixed-strings", ...(hidden ? ["--hidden"] : []),
      ...excludes.flatMap((e) => ["--exclude", e]), "--", query, ...roots,
    ];
  }
  if (backend === "find") {
    const pruneNames = [...excludes, ...(hidden ? [] : [".*"])];
    const prune = pruneNames.length
      ? ["(", ...pruneNames.flatMap((n, i) => [...(i ? ["-o"] : []), "-name", n]), ")", "-prune", "-o"]
      : [];
    return [tools.find, ...roots, "-mindepth", "1", ...prune, "-iname", `*${globEscape(query)}*`, "-print"];
  }
  return null;
}

/** Expands a leading "~" in configured roots. */
export function expandRoots(roots, home) {
  const list = roots.map((r) => r.trim()).filter(Boolean);
  return (list.length ? list : ["~"]).map((r) => (r === "~" ? home : r.startsWith("~/") ? `${home}${r.slice(1)}` : r));
}
