/*
 * Işıldak, calculator
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module. Expressions are tokenised, then evaluated with precedence
 * climbing: each binary operator has a binding power, and evaluate()
 * keeps folding operators that bind at least as tightly as the caller
 * allows. Supports + - * / % ^ (**), implicit multiplication (2pi, 3(4+1)),
 * postfix factorial, unary minus, functions, constants, 0x/0b literals,
 * × ÷ − and "x" as times, and "A% of B".
 */

const SIGNIFICANT_DIGITS = 15; // what a double round-trips; hides 0.1+0.2 noise

const CONSTANTS = { pi: Math.PI, "π": Math.PI, e: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2 };

const FUNCTIONS = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, exp: Math.exp,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  ln: Math.log, log: Math.log10, log2: Math.log2,
  round: Math.round, floor: Math.floor, ceil: Math.ceil,
};

/** binding power and associativity of binary operators */
const BINARY = {
  "+": { power: 10, apply: (a, b) => a + b },
  "-": { power: 10, apply: (a, b) => a - b },
  "*": { power: 20, apply: (a, b) => a * b },
  "/": { power: 20, apply: (a, b) => a / b },
  "%": { power: 20, apply: (a, b) => a % b },
  "^": { power: 40, apply: (a, b) => a ** b, right: true },
};
const UNARY_POWER = 30; // -2^2 = -(2^2), 2*-3 works
const IMPLICIT_POWER = 20; // 2pi, 3(4+1)

const SYMBOLS = { "×": "*", "÷": "/", "−": "-" };
const PERCENT_OF = /^\s*(.+?)\s*%\s*of\s+(.+?)\s*$/i;

/**
 * Tokens: {kind: "number", value} | {kind: "op", value} | {kind: "fn", name}
 * | {kind: "open"} | {kind: "close"} | {kind: "bang"}. Null when the text
 * isn't calculator language (so app names never count as maths).
 */
export function tokenize(text) {
  const out = [];
  const src = text.trim();
  let at = 0;
  const rest = () => src.slice(at);
  while (at < src.length) {
    const ch = SYMBOLS[src[at]] ?? src[at];
    if (/\s/.test(ch)) {
      at++;
      continue;
    }
    let m;
    if ((m = /^0x[0-9a-f]+|^0b[01]+/i.exec(rest()))) {
      out.push({ kind: "number", value: Number(m[0].toLowerCase()) });
    } else if ((m = /^(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?/i.exec(rest()))) {
      out.push({ kind: "number", value: parseFloat(m[0]) });
    } else if (rest().startsWith("**")) {
      m = ["**"];
      out.push({ kind: "op", value: "^" });
    } else if ((m = /^[a-zπ][a-z0-9]*/i.exec(rest()))) {
      const word = m[0].toLowerCase();
      if (word in FUNCTIONS) out.push({ kind: "fn", name: word });
      else if (word in CONSTANTS) out.push({ kind: "number", value: CONSTANTS[word], named: true });
      else if (word === "x" && out.length) out.push({ kind: "op", value: "*" });
      else return null;
    } else if ("+-*/%^".includes(ch)) {
      m = [src[at]];
      out.push({ kind: "op", value: ch });
    } else if (ch === "(" || ch === ")") {
      m = [ch];
      out.push({ kind: ch === "(" ? "open" : "close" });
    } else if (ch === "!") {
      m = [ch];
      out.push({ kind: "bang" });
    } else {
      return null;
    }
    at += m[0].length;
  }
  return out;
}

/** True when the text is calculator language and actually computes something. */
export function isCalcQuery(text) {
  if (PERCENT_OF.test(text)) return true;
  const tokens = tokenize(text);
  if (!tokens || tokens.length < 2) return false;
  const hasNumber = tokens.some((t) => t.kind === "number");
  const computes = tokens.some((t) => t.kind === "fn" || t.kind === "bang" || t.named || t.kind === "op");
  return hasNumber && computes;
}

function factorial(n) {
  if (!Number.isInteger(n) || n < 0) return NaN;
  let product = 1;
  for (let k = 2; k <= Math.min(n, 171); k++) product *= k;
  return n > 170 ? Infinity : product;
}

class Evaluator {
  constructor(tokens) {
    this.tokens = tokens;
    this.at = 0;
  }

  get next() {
    return this.tokens[this.at];
  }

  take() {
    return this.tokens[this.at++];
  }

  run() {
    const value = this.expression(0);
    if (this.at < this.tokens.length) throw new SyntaxError("unexpected token");
    return value;
  }

  /** Folds operators binding tighter than `floor`. */
  expression(floor) {
    let left = this.operand();
    for (;;) {
      const t = this.next;
      if (t?.kind === "op" && BINARY[t.value] && BINARY[t.value].power > floor) {
        const op = BINARY[this.take().value];
        left = op.apply(left, this.expression(op.right ? op.power - 1 : op.power));
      } else if (t && (t.kind === "number" || t.kind === "fn" || t.kind === "open") && IMPLICIT_POWER > floor) {
        left *= this.expression(IMPLICIT_POWER);
      } else {
        return left;
      }
    }
  }

  /** A number, constant, function call or bracket, with unary signs and "!". */
  operand() {
    const t = this.take();
    if (!t) throw new SyntaxError("missing operand");
    let value;
    if (t.kind === "op" && (t.value === "-" || t.value === "+")) {
      const inner = this.expression(UNARY_POWER);
      return t.value === "-" ? -inner : inner;
    } else if (t.kind === "number") {
      value = t.value;
    } else if (t.kind === "fn") {
      value = FUNCTIONS[t.name](this.expression(UNARY_POWER));
    } else if (t.kind === "open") {
      value = this.expression(0);
      if (this.take()?.kind !== "close") throw new SyntaxError("unclosed bracket");
    } else {
      throw new SyntaxError("unexpected token");
    }
    while (this.next?.kind === "bang") {
      this.take();
      value = factorial(value);
    }
    return value;
  }
}

/** Numeric result; throws on syntax errors. */
export function evaluate(text) {
  const share = PERCENT_OF.exec(text);
  if (share) return (evaluate(share[1]) * evaluate(share[2])) / 100;
  const tokens = tokenize(text);
  if (!tokens) throw new SyntaxError("not an expression");
  return new Evaluator(tokens).run();
}

/** Display string for a query, or null when it isn't a valid calculation. */
export function calculate(text) {
  let value;
  try {
    value = evaluate(text);
  } catch (_error) {
    return null;
  }
  if (typeof value !== "number" || Number.isNaN(value)) return null;
  return String(Number.isFinite(value) ? Number(value.toPrecision(SIGNIFICANT_DIGITS)) : value);
}
