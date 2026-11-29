import { test } from "node:test";
import assert from "node:assert/strict";
import { ClipboardHistory, detectColor, previewText, relativeTime } from "../lib/clipboard/history.js";

test("detects colour literals only", () => {
  for (const c of ["#fff", "#FF8800", "#11223344", "rgb(1, 2, 3)", "rgba(0,0,0,0.5)", "hsl(120 50% 40%)", " #abc "])
    assert.ok(detectColor(c), c);
  for (const t of ["#ggg", "fff", "rgb(1,2)", "color: #fff", "#12345"]) assert.equal(detectColor(t), null, t);
});

test("re-copying moves an entry to the top without duplicating", () => {
  const h = new ClipboardHistory();
  h.add({ kind: "text", text: "a" }, 1);
  h.add({ kind: "text", text: "b" }, 2);
  h.add({ kind: "text", text: "a" }, 3);
  assert.deepEqual(h.entries.map((e) => e.text), ["a", "b"]);
  assert.equal(h.entries[0].time, 3);
});

test("colour entries get the colour kind; images dedupe by hash", () => {
  const h = new ClipboardHistory();
  assert.equal(h.add({ kind: "text", text: "#ff0000" }).entry.kind, "color");
  h.add({ kind: "image", hash: "x", path: "/tmp/x.png" });
  h.add({ kind: "image", hash: "x", path: "/tmp/x.png" });
  assert.equal(h.size, 2);
});

test("limit evicts oldest unpinned and reports them; pinned survive", () => {
  const h = new ClipboardHistory({ limit: 2 });
  const first = h.add({ kind: "text", text: "1" }, 1).entry;
  h.togglePin(first.id);
  h.add({ kind: "text", text: "2" }, 2);
  h.add({ kind: "text", text: "3" }, 3);
  const { evicted } = h.add({ kind: "text", text: "4" }, 4);
  assert.deepEqual(evicted.map((e) => e.text), ["2"]);
  assert.deepEqual(h.search().map((e) => e.text), ["1", "4", "3"]);
});

test("search filters by words; clear keeps pinned", () => {
  const h = new ClipboardHistory();
  h.add({ kind: "text", text: "hello world" });
  const p = h.add({ kind: "text", text: "git push origin" }).entry;
  h.togglePin(p.id);
  assert.deepEqual(h.search("WORLD hel").map((e) => e.text), ["hello world"]);
  assert.deepEqual(h.clear().map((e) => e.text), ["hello world"]);
  assert.deepEqual(h.entries.map((e) => e.text), ["git push origin"]);
});

test("round-trips through JSON and drops malformed entries", () => {
  const h = new ClipboardHistory();
  h.add({ kind: "text", text: "x" });
  const g = new ClipboardHistory();
  g.load({ version: 1, entries: [...JSON.parse(JSON.stringify(h)).entries, { id: 3 }, { id: "y", time: 1, kind: "image" }] });
  assert.deepEqual(g.entries.map((e) => e.text), ["x"]);
});

test("preview and relative time", () => {
  assert.equal(previewText("\n\n  foo   bar \nbaz"), "foo bar");
  assert.equal(relativeTime(0, 10_000), "just now");
  assert.equal(relativeTime(0, 5 * 60_000), "5 min ago");
  assert.equal(relativeTime(0, 26 * 3600_000), "yesterday");
});
