import { test } from "node:test";
import assert from "node:assert/strict";
import {
  convertCurrency,
  convertUnit,
  formatMoney,
  formatNumber,
  parseAmount,
  parseConversion,
} from "../lib/units.js";

function convert(query) {
  const parsed = parseConversion(query);
  assert.ok(parsed, `parsed: ${query}`);
  assert.equal(parsed.kind, "unit");
  return convertUnit(parsed.amount, parsed.from, parsed.to, parsed.group);
}

test("length, mass, data, speed, time", () => {
  assert.ok(Math.abs(convert("10 km to mi") - 6.21371) < 1e-4);
  assert.ok(Math.abs(convert("5 feet in cm") - 152.4) < 1e-9);
  assert.ok(Math.abs(convert("1 lb -> g") - 453.59237) < 1e-9);
  assert.equal(convert("1 GiB to MB"), 1073.741824);
  assert.equal(convert("100 Mbps to MB"), 12.5);
  assert.ok(Math.abs(convert("100 km/h to mph") - 62.1371) < 1e-4);
  assert.equal(convert("2 hours to minutes"), 120);
});

test("temperature uses offsets", () => {
  assert.ok(Math.abs(convert("72f to c") - 22.2222) < 1e-4);
  assert.equal(convert("100 °C in F"), 212);
  assert.ok(Math.abs(convert("0 k to c") + 273.15) < 1e-9);
});

test("mismatched or unknown units are rejected", () => {
  assert.equal(parseConversion("10 km to kg"), null);
  assert.equal(parseConversion("10 apples to pears"), null);
  assert.equal(parseConversion("firefox"), null);
  assert.equal(parseConversion("2 apples"), null);
  assert.equal(parseConversion("10 km"), null);
});

test("currency parsing", () => {
  assert.deepEqual(parseConversion("100 usd to eur"), { kind: "currency", amount: 100, from: "USD", to: "EUR" });
  assert.deepEqual(parseConversion("250 tl"), { kind: "currency", amount: 250, from: "TRY", to: null });
  assert.deepEqual(parseConversion("$20 in try"), { kind: "currency", amount: 20, from: "USD", to: "TRY" });
  assert.deepEqual(parseConversion("1,500 EUR = GBP"), { kind: "currency", amount: 1500, from: "EUR", to: "GBP" });
  assert.equal(parseConversion("100 usd to xyz"), null);
});

test("currency math goes through the base currency", () => {
  const rates = { USD: 1.1, TRY: 44 };
  assert.ok(Math.abs(convertCurrency(11, "USD", "TRY", "EUR", rates) - 440) < 1e-9);
  assert.equal(convertCurrency(10, "EUR", "USD", "EUR", rates), 11);
  assert.equal(convertCurrency(1, "EUR", "JPY", "EUR", rates), null);
});

test("amount and number formatting", () => {
  assert.equal(parseAmount("1,234.5"), 1234.5);
  assert.equal(parseAmount("2,5"), 2.5);
  assert.equal(parseAmount("1.2.3"), null);
  assert.equal(formatNumber(1234567.891), "1,234,570");
  assert.equal(formatNumber(6.213711922), "6.21371");
  assert.equal(formatMoney(1234.567), "1,234.57");
});
