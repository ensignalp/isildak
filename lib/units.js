/*
 * Işıldak, unit and currency query parsing
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module (no gi:// imports). Parses "10 km to mi", "72f in c",
 * "1.5 GiB to MB", "100 usd to eur", "250 tl" and converts the units. Currency
 * conversion needs rates, which the caller supplies.
 */

const UNIT_GROUPS = {
  length: {
    base: "m",
    units: {
      nm: [1e-9, "nanometer", "nanometers", "nanometre"],
      um: [1e-6, "µm", "micrometer", "micrometers", "micron"],
      mm: [1e-3, "millimeter", "millimeters", "millimetre"],
      cm: [1e-2, "centimeter", "centimeters", "centimetre"],
      m: [1, "meter", "meters", "metre", "metres"],
      km: [1e3, "kilometer", "kilometers", "kilometre", "kilometres"],
      in: [0.0254, "inch", "inches", '"'],
      ft: [0.3048, "foot", "feet", "'"],
      yd: [0.9144, "yard", "yards"],
      mi: [1609.344, "mile", "miles"],
      nmi: [1852, "nauticalmile", "nauticalmiles"],
    },
  },
  mass: {
    base: "kg",
    units: {
      mg: [1e-6, "milligram", "milligrams"],
      g: [1e-3, "gram", "grams", "gr"],
      kg: [1, "kilogram", "kilograms", "kilo", "kilos"],
      t: [1e3, "tonne", "tonnes", "ton", "tons"],
      oz: [0.028349523125, "ounce", "ounces"],
      lb: [0.45359237, "lbs", "pound", "pounds"],
      st: [6.35029318, "stone", "stones"],
    },
  },
  volume: {
    base: "l",
    units: {
      ml: [1e-3, "milliliter", "milliliters", "millilitre"],
      cl: [1e-2, "centiliter", "centiliters"],
      dl: [1e-1, "deciliter", "deciliters"],
      l: [1, "liter", "liters", "litre", "litres"],
      m3: [1e3, "m³", "cubicmeter", "cubicmeters"],
      tsp: [0.00492892159375, "teaspoon", "teaspoons"],
      tbsp: [0.01478676478125, "tablespoon", "tablespoons"],
      floz: [0.0295735295625, "fluidounce", "fluidounces"],
      cup: [0.2365882365, "cups"],
      pt: [0.473176473, "pint", "pints"],
      qt: [0.946352946, "quart", "quarts"],
      gal: [3.785411784, "gallon", "gallons"],
    },
  },
  area: {
    base: "m2",
    units: {
      cm2: [1e-4, "cm²"],
      m2: [1, "m²", "sqm"],
      km2: [1e6, "km²"],
      ha: [1e4, "hectare", "hectares"],
      acre: [4046.8564224, "acres", "ac"],
      ft2: [0.09290304, "ft²", "sqft"],
      mi2: [2589988.110336, "mi²", "sqmi"],
    },
  },
  data: {
    base: "B",
    units: {
      bit: [1 / 8, "bits"],
      B: [1, "byte", "bytes"],
      kB: [1e3, "kb", "kilobyte", "kilobytes"],
      MB: [1e6, "mb", "megabyte", "megabytes"],
      GB: [1e9, "gb", "gigabyte", "gigabytes"],
      TB: [1e12, "tb", "terabyte", "terabytes"],
      PB: [1e15, "pb", "petabyte", "petabytes"],
      KiB: [1024, "kib", "kibibyte"],
      MiB: [1024 ** 2, "mib", "mebibyte"],
      GiB: [1024 ** 3, "gib", "gibibyte"],
      TiB: [1024 ** 4, "tib", "tebibyte"],
      kbit: [1e3 / 8, "kbps", "kilobit", "kilobits"],
      Mbit: [1e6 / 8, "mbit", "mbps", "megabit", "megabits"],
      Gbit: [1e9 / 8, "gbit", "gbps", "gigabit", "gigabits"],
    },
  },
  time: {
    base: "s",
    units: {
      ms: [1e-3, "millisecond", "milliseconds"],
      s: [1, "sec", "secs", "second", "seconds"],
      min: [60, "mins", "minute", "minutes"],
      h: [3600, "hr", "hrs", "hour", "hours"],
      d: [86400, "day", "days"],
      wk: [604800, "week", "weeks"],
      mo: [2629800, "month", "months"],
      yr: [31557600, "year", "years", "y"],
    },
  },
  speed: {
    base: "m/s",
    units: {
      "m/s": [1, "mps"],
      "km/h": [1 / 3.6, "kmh", "kph"],
      mph: [0.44704],
      kn: [0.514444444, "knot", "knots"],
      "ft/s": [0.3048, "fps"],
    },
  },
  pressure: {
    base: "Pa",
    units: {
      Pa: [1, "pa", "pascal"],
      kPa: [1e3, "kpa"],
      bar: [1e5, "bars"],
      psi: [6894.757293168],
      atm: [101325],
    },
  },
  energy: {
    base: "J",
    units: {
      J: [1, "j", "joule", "joules"],
      kJ: [1e3, "kj"],
      cal: [4.184, "calorie", "calories"],
      kcal: [4184, "kilocalorie", "kilocalories"],
      Wh: [3600, "wh"],
      kWh: [3.6e6, "kwh"],
    },
  },
  angle: {
    base: "rad",
    units: {
      rad: [1, "radian", "radians"],
      deg: [Math.PI / 180, "°", "degree", "degrees"],
    },
  },
  temperature: {
    base: "C",
    units: {
      C: [null, "c", "°c", "celsius"],
      F: [null, "f", "°f", "fahrenheit"],
      K: [null, "k", "kelvin"],
    },
  },
};

export const CURRENCIES = [
  "AUD", "BGN", "BRL", "CAD", "CHF", "CNY", "CZK", "DKK", "EUR", "GBP",
  "HKD", "HUF", "IDR", "ILS", "INR", "ISK", "JPY", "KRW", "MXN", "MYR",
  "NOK", "NZD", "PHP", "PLN", "RON", "SEK", "SGD", "THB", "TRY", "USD",
  "ZAR",
];

const CURRENCY_ALIASES = {
  "$": "USD", dollar: "USD", dollars: "USD",
  "€": "EUR", euro: "EUR", euros: "EUR",
  "£": "GBP", pound_sterling: "GBP",
  "₺": "TRY", tl: "TRY", lira: "TRY",
  "¥": "JPY", yen: "JPY",
  "₹": "INR", rupee: "INR",
};

const UNIT_INDEX = buildIndex();

function buildIndex() {
  const exact = new Map();
  const folded = new Map();
  for (const [group, { units }] of Object.entries(UNIT_GROUPS)) {
    for (const [symbol, [, ...aliases]] of Object.entries(units)) {
      const entry = { group, symbol };
      exact.set(symbol, entry);
      for (const alias of aliases) folded.set(alias.toLowerCase(), entry);
      if (!folded.has(symbol.toLowerCase())) folded.set(symbol.toLowerCase(), entry);
    }
  }
  return { exact, folded };
}

export function lookupUnit(raw) {
  const name = raw.replace(/\s+/g, "");
  if (!name) return null;
  return UNIT_INDEX.exact.get(name) ?? UNIT_INDEX.folded.get(name.toLowerCase()) ?? null;
}

export function lookupCurrency(raw) {
  const name = raw.trim();
  const upper = name.toUpperCase();
  if (CURRENCIES.includes(upper)) return upper;
  return CURRENCY_ALIASES[name.toLowerCase()] ?? null;
}

/**
 * "1,234.5" -> 1234.5 (thousands separators), "2,5" -> 2.5 (decimal comma).
 */
export function parseAmount(raw) {
  let text = raw.replace(/\s+/g, "");
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) text = text.replace(/,/g, "");
  else if (/^-?\d+,\d+$/.test(text)) text = text.replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

const SEPARATOR = String.raw`\s+(?:to|in|as|into)\s+|\s*(?:->|=>|→|=)\s*`;
const AMOUNT = String.raw`-?[\d.,]+(?:e[+-]?\d+)?`;
const CONVERSION_RE = new RegExp(String.raw`^\s*(${AMOUNT})\s*([^\d\s][^=>→]*?)(?:(?:${SEPARATOR})(.+?))?\s*$`, "i");
const PREFIX_CURRENCY_RE = new RegExp(String.raw`^\s*([$€£₺¥₹])\s*(${AMOUNT})(?:(?:${SEPARATOR})(.+?))?\s*$`, "i");

/**
 * Returns { kind: "unit", amount, from, to, group } or
 * { kind: "currency", amount, from, to|null } or null.
 */
export function parseConversion(query) {
  const prefixed = PREFIX_CURRENCY_RE.exec(query);
  if (prefixed) {
    const amount = parseAmount(prefixed[2]);
    const from = lookupCurrency(prefixed[1]);
    const to = prefixed[3] ? lookupCurrency(prefixed[3]) : null;
    if (amount === null || !from || (prefixed[3] && !to)) return null;
    return { kind: "currency", amount, from, to };
  }

  const match = CONVERSION_RE.exec(query);
  if (!match) return null;
  const amount = parseAmount(match[1]);
  if (amount === null) return null;
  const [, , fromRaw, toRaw] = match;

  const fromCurrency = lookupCurrency(fromRaw);
  if (fromCurrency) {
    if (!toRaw) return { kind: "currency", amount, from: fromCurrency, to: null };
    const toCurrency = lookupCurrency(toRaw);
    return toCurrency ? { kind: "currency", amount, from: fromCurrency, to: toCurrency } : null;
  }

  if (!toRaw) return null;
  const from = lookupUnit(fromRaw);
  const to = lookupUnit(toRaw);
  if (!from || !to || from.group !== to.group) return null;
  return { kind: "unit", amount, from: from.symbol, to: to.symbol, group: from.group };
}

function toCelsius(value, unit) {
  if (unit === "F") return ((value - 32) * 5) / 9;
  if (unit === "K") return value - 273.15;
  return value;
}

function fromCelsius(value, unit) {
  if (unit === "F") return (value * 9) / 5 + 32;
  if (unit === "K") return value + 273.15;
  return value;
}

export function convertUnit(amount, from, to, group) {
  if (group === "temperature") return fromCelsius(toCelsius(amount, from), to);
  const { units } = UNIT_GROUPS[group];
  return (amount * units[from][0]) / units[to][0];
}

/** `rates` maps currency code -> units per 1 `base`. */
export function convertCurrency(amount, from, to, base, rates) {
  const rate = (code) => (code === base ? 1 : rates[code]);
  if (rate(from) === undefined || rate(to) === undefined) return null;
  return (amount / rate(from)) * rate(to);
}

export function formatNumber(value, significant = 6) {
  if (!Number.isFinite(value)) return String(value);
  if (value !== 0 && Math.abs(value) < 1e-6) return value.toExponential(3);
  const rounded = Number(value.toPrecision(significant));
  if (Math.abs(rounded) >= 1e15) return rounded.toExponential(4);
  const [whole, fraction] = String(rounded).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `${grouped}.${fraction}` : grouped;
}

export function formatMoney(value) {
  if (!Number.isFinite(value)) return String(value);
  const digits = Math.abs(value) >= 1 ? 2 : 4;
  return formatNumber(Number(value.toFixed(digits)), 15);
}
