/*
 * Işıldak, minimal Markdown to Pango markup
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module. Handles what chat answers mostly use: fenced code, inline
 * code, **bold**, *italic*, headings and bullets. Everything is escaped
 * first, so model output can never inject markup.
 */

export function escapeMarkup(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function inline(text) {
  return text
    .replace(/`([^`\n]+)`/g, '<tt><span background="#7f7f7f33">$1</span></tt>')
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?=[^*\w]|$)/g, "$1<i>$2</i>");
}

export function markdownToPango(markdown) {
  const out = [];
  let inCode = false;
  for (const rawLine of markdown.split("\n")) {
    if (/^\s*```/.test(rawLine)) {
      inCode = !inCode;
      continue;
    }
    const line = escapeMarkup(rawLine);
    if (inCode) {
      out.push(`<tt>${line || " "}</tt>`);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      out.push(`<b>${inline(heading[2])}</b>`);
      continue;
    }
    const bullet = /^(\s*)[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      out.push(`${bullet[1]}• ${inline(bullet[2])}`);
      continue;
    }
    out.push(inline(line));
  }
  return out.join("\n");
}
