/*
 * Işıldak, fuzzy matching
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module. A query is matched against a primary text (a name) and a
 * secondary text (description, path, keywords). Matches fall into tiers,
 * strongest first, each with a score band:
 *
 *   exact name ............. 2000
 *   name prefix ............ 1250+   ("fir" → Firefox)
 *   word start in name ..... 1000+   ("code" → Visual Studio Code)
 *   initials of the name ...  950    ("vsc"  → Visual Studio Code)
 *   substring of the name ..  820+
 *   secondary prefix/word ..  700+
 *   secondary substring ....  520+
 *   scattered letters ...... 180–680 (best alignment, see align())
 *
 * 0 means no match. Callers pick their own cut-offs from these bands.
 */

const EXACT = 2000;
const NAME_PREFIX = 1250;
const NAME_WORD = 1000;
const NAME_INITIALS = 950;
const NAME_INSIDE = 820;
const SIDE_PREFIX = 760;
const SIDE_WORD = 700;
const SIDE_INSIDE = 520;
const SCATTER_FLOOR = 180;
const SCATTER_CEILING = 680;
const SIDE_SCATTER_DISCOUNT = 120;

const isSeparator = (ch) => ch === undefined || /[\s\-_./:()[\]]/.test(ch);

/** Index where `query` starts a word inside `text`, or -1. */
function wordStartIndex(text, query) {
  let from = 0;
  for (;;) {
    const i = text.indexOf(query, from);
    if (i === -1) return -1;
    if (i === 0 || isSeparator(text[i - 1])) return i;
    from = i + 1;
  }
}

function initials(text) {
  return text.split(/[\s\-_./]+/).filter(Boolean).map((w) => w[0]).join("");
}

/**
 * Best placement of the query's letters, in order, inside `text`.
 * Letters at word starts and letters that follow the previous match earn
 * bonuses; skipped characters cost a little. Returns 0 when the letters
 * can't all be placed.
 */
export function align(query, text, minQuality = 0.3) {
  const n = query.length;
  const m = text.length;
  if (n === 0 || n > m) return 0;
  const NONE = -Infinity;
  // best[i][j]: best score with query[0..i] placed and query[i] at text[j]
  let previous = new Array(m).fill(NONE);
  for (let i = 0; i < n; i++) {
    const current = new Array(m).fill(NONE);
    let carry = NONE; // best previous[k] adjusted for gap, k < j
    for (let j = 0; j < m; j++) {
      if (i > 0 && j > 0) {
        const fromAdjacent = previous[j - 1];
        carry = Math.max(carry - 1, previous[j - 1] - 3);
        if (text[j] === query[i]) {
          const atWord = isSeparator(text[j - 1]) ? 14 : 0;
          const adjacent = fromAdjacent === NONE ? NONE : fromAdjacent + 12 + atWord + 10;
          const jumped = carry === NONE ? NONE : carry + atWord + 10;
          current[j] = Math.max(adjacent, jumped);
        }
      } else if (i === 0 && text[j] === query[0]) {
        current[j] = 10 + (j === 0 || isSeparator(text[j - 1]) ? 20 : 0) - Math.min(j, 12);
      }
    }
    previous = current;
  }
  const best = Math.max(...previous);
  if (best === NONE) return 0;
  // normalise by the best possible score for this query length
  const ideal = 30 + (n - 1) * 36;
  const quality = Math.max(0, Math.min(1, best / ideal));
  if (quality < minQuality) return 0; // too scattered to be what the user meant
  const lengthCost = Math.min(80, (m - n) * 0.8);
  return Math.max(1, Math.round(SCATTER_FLOOR + quality * (SCATTER_CEILING - SCATTER_FLOOR) - lengthCost));
}

/**
 * @param {string} query   already lower-cased
 * @param {{primary: string, secondary: string}} texts  already lower-cased
 */
export function fuzzyScore(query, { primary, secondary = "" }) {
  if (!query) return 0;
  if (primary === query) return EXACT;
  const per = (base, k) => base + query.length * k;

  if (primary.startsWith(query)) return per(NAME_PREFIX, 6) - Math.min(40, primary.length - query.length);
  if (wordStartIndex(primary, query) > 0) return per(NAME_WORD, 5);
  if (query.length >= 2 && initials(primary).startsWith(query)) return NAME_INITIALS + query.length * 4;
  if (primary.includes(query)) return per(NAME_INSIDE, 4);
  if (secondary) {
    if (secondary.startsWith(query)) return per(SIDE_PREFIX, 4);
    if (wordStartIndex(secondary, query) > 0) return per(SIDE_WORD, 4);
    if (secondary.includes(query)) return per(SIDE_INSIDE, 3);
  }
  const onName = align(query, primary);
  // descriptions are long, so letters scatter easily there: demand a tight match
  const onSide = secondary ? align(query, secondary, 0.6) - SIDE_SCATTER_DISCOUNT : 0;
  return Math.max(onName, onSide, 0);
}

/** Sort helper: higher score first, then alphabetical title. */
export function byRelevance(a, b) {
  return b.score - a.score || a.title.localeCompare(b.title);
}
