/*
 * Işıldak, script command metadata
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module. Reads the comment header of an executable script, in the
 * script-command style with either an @isildak. or @raycast. prefix:
 *
 *   # @isildak.title Toggle VPN
 *   # @isildak.mode silent            (silent | compact | fullOutput | inline)
 *   # @isildak.icon 🔒                 (emoji or an icon name)
 *   # @isildak.packageName Network
 *   # @isildak.description Connect or disconnect the work VPN
 *   # @isildak.argument1 { "type": "text", "placeholder": "host" }
 *   # @isildak.needsConfirmation true
 *   # @isildak.currentDirectoryPath ~/projects
 */

const HEADER_LINES = 60;
const KEY_RE = /^\s*(?:#|\/\/|--|;)\s*@(?:isildak|raycast)\.(\w+)\s*(.*?)\s*$/;
const MODES = new Set(["silent", "compact", "fullOutput", "inline"]);

/** @returns {null | {title, mode, icon, packageName, description, arguments, needsConfirmation, currentDirectoryPath}} */
export function parseScriptHeader(text) {
  const meta = {};
  for (const line of String(text).split("\n").slice(0, HEADER_LINES)) {
    const m = KEY_RE.exec(line);
    if (m) meta[m[1]] = m[2];
  }
  if (!meta.title) return null;

  const args = [];
  for (const key of ["argument1", "argument2", "argument3"]) {
    if (!meta[key]) continue;
    try {
      const a = JSON.parse(meta[key]);
      args.push({ placeholder: String(a.placeholder ?? key), optional: !!a.optional, percentEncoded: !!a.percentEncoded, secure: !!a.secure });
    } catch (_error) {
      // skip malformed argument declarations
    }
  }

  return {
    title: meta.title,
    mode: MODES.has(meta.mode) ? meta.mode : "compact",
    icon: meta.icon ?? "",
    packageName: meta.packageName ?? "",
    description: meta.description ?? "",
    arguments: args,
    needsConfirmation: meta.needsConfirmation === "true",
    currentDirectoryPath: meta.currentDirectoryPath ?? "",
  };
}

/** One argument takes the whole query; several are separated by " | ". */
export function splitArguments(text, declared) {
  if (declared.length <= 1) return declared.length ? [text] : [];
  const parts = text.split(" | ");
  const values = declared.map((_, i) => (i < declared.length - 1 ? parts[i] ?? "" : parts.slice(i).join(" | ")));
  return values.map((v, i) => (declared[i].percentEncoded ? encodeURIComponent(v.trim()) : v.trim()));
}

/** Names of required arguments that are still empty. */
export function missingArguments(values, declared) {
  return declared.filter((a, i) => !a.optional && !(values[i] ?? "").trim()).map((a) => a.placeholder);
}

/** True when an icon string is an emoji/short symbol rather than an icon name or path. */
export function isEmojiIcon(icon) {
  return !!icon && !/^[\w.-]+$/.test(icon) && !icon.includes("/") && [...icon].length <= 4;
}
