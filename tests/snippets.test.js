import { test } from "node:test";
import assert from "node:assert/strict";
import { expandSnippet, matchSnippets, usesClipboard } from "../lib/snippets.js";

const now = new Date(2026, 10, 28, 9, 5);

test("expands placeholders", () => {
  assert.equal(expandSnippet("{date} {time} {weekday} {year}", { now }), "2026-11-28 09:05 Saturday 2026");
  assert.equal(expandSnippet("Re: {clipboard}", { clipboard: "hi" }), "Re: hi");
  assert.equal(expandSnippet("{{date}} {unknown}", { now }), "{date} {unknown}");
  assert.match(expandSnippet("{uuid}", { random: () => 0.5 }), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.ok(usesClipboard("x {clipboard}"));
});

test("matches by exact keyword first, then name", () => {
  const list = [["Email signature", "sig", "Best"], ["Address", "addr", "Street 1"], ["Signal", "", "x"]];
  assert.deepEqual(matchSnippets(list, "sig").map((s) => s.name), ["Email signature", "Signal"]);
  assert.deepEqual(matchSnippets(list, "addr").map((s) => s.name), ["Address"]);
  assert.equal(matchSnippets(list, "").length, 3);
  assert.equal(matchSnippets([["bad"], null, ["ok", "", "t"]], "").length, 1);
});
