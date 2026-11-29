import { test } from "node:test";
import assert from "node:assert/strict";
import { WINDOW_ACTIONS, cycleMonitor, mapBetweenAreas, targetRect } from "../lib/windows/geometry.js";

const area = { x: 0, y: 32, width: 1920, height: 1048 };

test("halves and quarters tile the work area exactly", () => {
  assert.deepEqual(targetRect("left-half", area), { x: 0, y: 32, width: 960, height: 1048 });
  assert.deepEqual(targetRect("right-half", area), { x: 960, y: 32, width: 960, height: 1048 });
  assert.deepEqual(targetRect("bottom-right", area), { x: 960, y: 556, width: 960, height: 524 });
  assert.deepEqual(targetRect("center-third", area), { x: 640, y: 32, width: 640, height: 1048 });
});

test("gap applies around and between windows equally", () => {
  const l = targetRect("left-half", area, { gap: 10 });
  const r = targetRect("right-half", area, { gap: 10 });
  assert.equal(l.x, 10);
  assert.equal(r.x - (l.x + l.width), 10);
  assert.equal(area.x + area.width - (r.x + r.width), 10);
});

test("almost maximize and center", () => {
  assert.deepEqual(targetRect("almost-maximize", area), { x: 96, y: 84, width: 1728, height: 943 });
  assert.deepEqual(targetRect("center", area, { frame: { x: 0, y: 0, width: 800, height: 600 } }), { x: 560, y: 256, width: 800, height: 600 });
  assert.equal(targetRect("maximize", area), null);
});

test("moving between monitors keeps relative placement", () => {
  const a = { x: 0, y: 0, width: 1000, height: 1000 };
  const b = { x: 1000, y: 0, width: 2000, height: 1000 };
  assert.deepEqual(mapBetweenAreas({ x: 500, y: 0, width: 500, height: 1000 }, a, b), { x: 2000, y: 0, width: 1000, height: 1000 });
  assert.equal(cycleMonitor(1, 2, 1), 0);
  assert.equal(cycleMonitor(0, 3, -1), 2);
  assert.equal(cycleMonitor(0, 1, 1), 0);
});

test("action ids are unique", () => {
  const ids = WINDOW_ACTIONS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
});
