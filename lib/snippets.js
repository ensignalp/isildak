/*
 * Işıldak, text snippets
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module (no gi:// imports). Snippets are [name, keyword, text] triples.
 * Placeholders: {date} {time} {datetime} {weekday} {year} {clipboard} {uuid}
 * and {{ / }} for literal braces.
 */

import { fuzzyScore } from "./fuzzy.js";

const pad = (n) => String(n).padStart(2, "0");

function uuid4(random) {
  const hex = [...Array(32)].map(() => Math.floor(random() * 16).toString(16));
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const h = hex.join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function expandSnippet(text, { now = new Date(), clipboard = "", random = Math.random } = {}) {
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const values = {
    date,
    time,
    datetime: `${date} ${time}`,
    weekday: WEEKDAYS[now.getDay()],
    year: String(now.getFullYear()),
    clipboard,
    uuid: null, // fresh per occurrence
  };
  return text.replace(/\{\{|\}\}|\{(\w+)\}/g, (match, name) => {
    if (match === "{{") return "{";
    if (match === "}}") return "}";
    if (name === "uuid") return uuid4(random);
    return name in values ? values[name] : match;
  });
}

export function usesClipboard(text) {
  return /\{clipboard\}/.test(text);
}

/** Valid [name, keyword, text] triples only. */
export function normalizeSnippets(list) {
  return (list ?? []).filter((s) => Array.isArray(s) && s.length === 3 && s[0]?.trim() && typeof s[2] === "string");
}

/** Snippets matching `query` by keyword (exact keyword first) or name. */
export function matchSnippets(snippets, query, limit = 50) {
  const q = query.trim().toLowerCase();
  return normalizeSnippets(snippets)
    .map(([name, keyword, text]) => {
      const kw = keyword.trim().toLowerCase();
      let score = q === "" ? 1 : fuzzyScore(q, { primary: name.toLowerCase(), secondary: text.toLowerCase().slice(0, 200) });
      if (q && kw) {
        if (kw === q) score = Math.max(score, 3000);
        else if (kw.startsWith(q)) score = Math.max(score, 1500);
      }
      return { name, keyword: keyword.trim(), text, score };
    })
    .filter((s) => s.score > 150 || q === "")
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit);
}
