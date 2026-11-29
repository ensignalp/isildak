import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate, isCalcQuery } from "../lib/calc.js";

const cases = [
  ["1+2*3", "7"],
  ["(1+2)*3", "9"],
  ["2^3^2", "512"],
  ["-2^2", "-4"],
  ["50*0.28", "14"],
  ["10 % 3", "1"],
  ["2pi", String(Number((2 * Math.PI).toPrecision(15)))],
  ["3(4+1)", "15"],
  ["sqrt(16) + 1", "5"],
  ["sqrt 81", "9"],
  ["5!", "120"],
  ["3 x 4", "12"],
  ["6 ÷ 4", "1.5"],
  ["2**10", "1024"],
  ["0xff + 1", "256"],
  ["20% of 150", "30"],
  ["log(1000)", "3"],
  ["1e3 / 4", "250"],
];

for (const [query, expected] of cases) {
  test(`calculate(${query})`, () => {
    assert.equal(isCalcQuery(query), true, "detected as calc");
    assert.equal(calculate(query), expected);
  });
}

test("plain words and lone numbers are not calc queries", () => {
  for (const query of ["firefox", "code", "pi", "42", "e", "x", "exit", "sin", "(5)", "max 3"])
    assert.equal(isCalcQuery(query), false, query);
});

test("invalid expressions return null", () => {
  for (const query of ["1+", "(2+3", "*5", "2^"]) assert.equal(calculate(query), null, query);
});

test("factorial binds tighter than unary minus", () => {
  assert.equal(calculate("-3!"), "-6");
});

test("division by zero is reported, not thrown", () => {
  assert.equal(calculate("1/0"), "Infinity");
});
