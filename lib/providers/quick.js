/*
 * Işıldak, instant answers: calculator, conversions, web search row
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 */

import { calculate, isCalcQuery } from "../calc.js";
import { convertCurrency, convertUnit, formatMoney, formatNumber, parseConversion } from "../units.js";

const ANSWER_SCORE = 600;
const UNIT_SYMBOLS = { C: "°C", F: "°F", deg: "°" };
const unitName = (symbol) => UNIT_SYMBOLS[symbol] ?? symbol;
const plain = (formatted) => formatted.replace(/,/g, "");

export function calculatorItem(query) {
  if (!isCalcQuery(query)) return null;
  const result = calculate(query);
  if (result === null) return null;
  return { type: "calc", title: `= ${result}`, subtitle: query.trim(), copyText: result, score: ANSWER_SCORE };
}

/**
 * Unit or currency conversion. `rates` may be null while they load; then
 * `needRates()` is called and a placeholder row is returned.
 */
export function conversionItem(query, { units, currency, defaultCurrency, rates, ratesFailed = false, needRates }) {
  const parsed = parseConversion(query);
  if (!parsed) return null;

  if (parsed.kind === "unit") {
    if (!units) return null;
    const result = formatNumber(convertUnit(parsed.amount, parsed.from, parsed.to, parsed.group));
    const shown = `${result} ${unitName(parsed.to)}`;
    return {
      type: "unit",
      title: `= ${shown}`,
      subtitle: `${formatNumber(parsed.amount)} ${unitName(parsed.from)} → ${unitName(parsed.to)}`,
      copyText: plain(result),
      copyFull: shown,
      score: ANSWER_SCORE,
    };
  }

  if (!currency) return null;
  const target = parsed.to || defaultCurrency;
  if (!target || target === parsed.from) return null;
  const header = `${formatMoney(parsed.amount)} ${parsed.from}`;
  if (!rates) {
    if (!ratesFailed) needRates?.();
    return {
      type: "currency",
      title: `${header} → ${target}`,
      subtitle: ratesFailed ? "Exchange rates unavailable (offline?)" : "Fetching exchange rates…",
      copyText: null,
      score: ANSWER_SCORE,
    };
  }
  const value = convertCurrency(parsed.amount, parsed.from, target, rates.base, rates.rates);
  if (value === null) return null;
  if (!rates.isFresh) needRates?.();
  const money = formatMoney(value);
  return {
    type: "currency",
    title: `= ${money} ${target}`,
    subtitle: `${header} · ECB rate ${rates.date ?? ""}`.trim(),
    copyText: plain(money),
    copyFull: `${money} ${target}`,
    score: ANSWER_SCORE,
  };
}

/** Host name of a search URL template, for the row's subtitle. */
export function engineLabel(template) {
  const host = /^https?:\/\/([^/?#]+)/.exec(template ?? "")?.[1];
  return host ? host.replace(/^www\./, "") : "Web search";
}

export function webItem(query, template) {
  return { type: "web", title: `Search web for "${query}"`, subtitle: engineLabel(template), query, score: 50 };
}
