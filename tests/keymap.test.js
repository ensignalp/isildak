import { test } from "node:test";
import assert from "node:assert/strict";
import { commandFor } from "../lib/keymap.js";

test("navigation keys", () => {
  assert.deepEqual(commandFor({ key: "Down" }), { type: "move", step: 1 });
  assert.deepEqual(commandFor({ key: "Tab" }), { type: "move", step: 1 });
  assert.deepEqual(commandFor({ key: "Tab", shift: true }), { type: "move", step: -1 });
  assert.deepEqual(commandFor({ key: "ISO_Left_Tab", shift: true }), { type: "move", step: -1 });
  assert.deepEqual(commandFor({ key: "n", ctrl: true }), { type: "move", step: 1 });
  assert.deepEqual(commandFor({ key: "P", ctrl: true }), { type: "move", step: -1 });
  assert.deepEqual(commandFor({ key: "Page_Down" }), { type: "move", step: 5 });
  assert.deepEqual(commandFor({ key: "End", ctrl: true }), { type: "edge", end: true });
});

test("activation and quick select", () => {
  assert.deepEqual(commandFor({ key: "Return" }), { type: "activate", which: "primary" });
  assert.deepEqual(commandFor({ key: "KP_Enter", ctrl: true }), { type: "activate", which: "secondary" });
  assert.deepEqual(commandFor({ key: "3", alt: true }), { type: "quick", index: 2 });
  assert.deepEqual(commandFor({ key: "KP_9", alt: true }), { type: "quick", index: 8 });
  assert.equal(commandFor({ key: "0", alt: true }), null);
});

test("plain typing and editing keys pass through to the entry", () => {
  for (const key of ["a", "n", "1", "BackSpace", "Left", "Home", "End"])
    assert.equal(commandFor({ key }), null, key);
});

test("mode keys", () => {
  assert.deepEqual(commandFor({ key: "BackSpace", empty: true }), { type: "back" });
  assert.equal(commandFor({ key: "BackSpace", empty: false }), null);
  assert.deepEqual(commandFor({ key: "P", ctrl: true, shift: true }), { type: "item-action", id: "pin" });
  assert.deepEqual(commandFor({ key: "Delete", ctrl: true }), { type: "item-action", id: "delete" });
  assert.deepEqual(commandFor({ key: "p", ctrl: true }), { type: "move", step: -1 });
  assert.deepEqual(commandFor({ key: "y", ctrl: true }), { type: "preview" });
});
