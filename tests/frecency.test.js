import { test } from "node:test";
import assert from "node:assert/strict";
import { Frecency, HALF_LIFE_MS } from "../lib/frecency.js";

test("launch count decays by half each half-life", () => {
  const f = new Frecency();
  f.record("a", 0);
  f.record("a", 0);
  assert.equal(f.value("a", 0), 2);
  assert.equal(f.value("a", HALF_LIFE_MS), 1);
});

test("recent beats old-but-frequent once enough time passes", () => {
  const f = new Frecency();
  for (let i = 0; i < 4; i++) f.record("old", 0);
  const now = HALF_LIFE_MS * 4;
  f.record("new", now);
  f.record("new", now);
  assert.deepEqual(f.top(2, now), ["new", "old"]);
});

test("boost is bounded and zero for unknown ids", () => {
  const f = new Frecency();
  assert.equal(f.boost("nope"), 0);
  for (let i = 0; i < 1000; i++) f.record("hot", 0);
  assert.ok(f.boost("hot", 0) <= 450);
});

test("round-trips through JSON and evicts beyond the cap", () => {
  const f = new Frecency({ maxEntries: 3 });
  const now = Date.now();
  ["a", "b", "c", "d"].forEach((id, i) => {
    for (let n = 0; n <= i; n++) f.record(id, now);
  });
  assert.equal(f.size, 3);
  const g = new Frecency();
  g.load(JSON.parse(JSON.stringify(f)));
  assert.deepEqual(g.top(5, now), ["d", "c", "b"]);
  g.load({ version: 99 });
  assert.equal(g.size, 0);
});
