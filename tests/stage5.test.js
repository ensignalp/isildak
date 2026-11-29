import { test } from "node:test";
import assert from "node:assert/strict";
import { SSEParser, MessageAccumulator } from "../lib/ai/sse.js";
import { markdownToPango } from "../lib/ai/markup.js";
import { fileUriToPath, mergeProjects, parseJetBrainsRecent, parseVSCodeWorkspace, parseZedRows } from "../lib/dev/parse.js";
import { isEmojiIcon, missingArguments, parseScriptHeader, splitArguments } from "../lib/scripts/parse.js";
import { pushHistory, shellQuoteJoin, terminalArgv } from "../lib/terminal-commands.js";

const ev = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

test("SSE parser handles split chunks, comments and CRLF", () => {
  const p = new SSEParser();
  const raw = `: ping\n\n${ev("message_start", { type: "message_start", message: { id: "m" } })}`.replace(/\n/g, "\r\n");
  const mid = Math.floor(raw.length / 2);
  assert.deepEqual(p.push(raw.slice(0, mid)), []);
  const events = p.push(raw.slice(mid));
  assert.equal(events.length, 1);
  assert.equal(events[0].event, "message_start");
});

test("accumulator rebuilds text, thinking+signature, tool input and stop reason", () => {
  const p = new SSEParser();
  const acc = new MessageAccumulator();
  const stream = [
    ev("message_start", { type: "message_start", message: { id: "m", usage: { input_tokens: 5 } } }),
    ev("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }),
    ev("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig" } }),
    ev("content_block_stop", { type: "content_block_stop", index: 0 }),
    ev("content_block_start", { type: "content_block_start", index: 1, content_block: { type: "mcp_tool_use", id: "t", name: "search", server_name: "x", input: {} } }),
    ev("content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"q":' } }),
    ev("content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '"isildak"}' } }),
    ev("content_block_stop", { type: "content_block_stop", index: 1 }),
    ev("content_block_start", { type: "content_block_start", index: 2, content_block: { type: "text", text: "" } }),
    ev("content_block_delta", { type: "content_block_delta", index: 2, delta: { type: "text_delta", text: "Hel" } }),
    ev("content_block_delta", { type: "content_block_delta", index: 2, delta: { type: "text_delta", text: "lo" } }),
    ev("content_block_stop", { type: "content_block_stop", index: 2 }),
    ev("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 7 } }),
    ev("message_stop", { type: "message_stop" }),
  ].join("");
  let textChanges = 0;
  for (const e of p.push(stream)) if (acc.apply(e)) textChanges++;
  assert.equal(acc.text, "Hello");
  assert.equal(textChanges, 2);
  assert.equal(acc.stopReason, "end_turn");
  assert.deepEqual(acc.content[0], { type: "thinking", thinking: "", signature: "sig" });
  assert.deepEqual(acc.content[1].input, { q: "isildak" });
  assert.deepEqual(acc.toolCalls, ["search"]);
  assert.deepEqual(acc.usage, { input_tokens: 5, output_tokens: 7 });
});

test("accumulator records refusals and stream errors", () => {
  const acc = new MessageAccumulator();
  acc.apply({ event: "message_delta", data: { type: "message_delta", delta: { stop_reason: "refusal", stop_details: { category: "cyber" } } } });
  assert.equal(acc.stopReason, "refusal");
  assert.equal(acc.stopDetails.category, "cyber");
  acc.apply({ event: "error", data: { type: "error", error: { type: "overloaded_error", message: "Overloaded" } } });
  assert.equal(acc.error.type, "overloaded_error");
});

test("markdown to pango escapes before formatting", () => {
  assert.equal(markdownToPango("**bold** and `a<b>`"), '<b>bold</b> and <tt><span background="#7f7f7f33">a&lt;b&gt;</span></tt>');
  assert.equal(markdownToPango("```\n<x>\n```"), "<tt>&lt;x&gt;</tt>");
  assert.equal(markdownToPango("- item\n# Title"), "• item\n<b>Title</b>");
  assert.equal(markdownToPango("<span foreground='red'>x</span>"), "&lt;span foreground=&#39;red&#39;&gt;x&lt;/span&gt;");
});

test("editor recent-project parsers", () => {
  assert.equal(fileUriToPath("file:///home/u/YAZILIM%20E%C4%9E%C4%B0T%C4%B0M/"), "/home/u/YAZILIM EĞİTİM");
  assert.equal(fileUriToPath("vscode-remote://ssh/x"), null);
  assert.deepEqual(parseVSCodeWorkspace('{"folder":"file:///home/u/a"}', 5), { path: "/home/u/a", time: 5 });
  assert.equal(parseVSCodeWorkspace("not json"), null);
  const xml = `<map><entry key="$USER_HOME$/YAZILIM/app"><value><RecentProjectMetaInfo><option name="activationTimestamp" value="1776327457025" /></RecentProjectMetaInfo></value></entry><entry key="relative"><value/></entry></map>`;
  assert.deepEqual(parseJetBrainsRecent(xml, "/home/u"), [{ path: "/home/u/YAZILIM/app", time: 1776327457025 }]);
  assert.deepEqual(parseZedRows('[{"paths":"/home/u/a\\n/home/u/b","timestamp":"2026-11-28 16:58:00"},{"paths":"","timestamp":"x"}]').map((p) => p.path), ["/home/u/a", "/home/u/b"]);
  const merged = mergeProjects([["code", [{ path: "/p/a", time: 10 }]], ["zed", [{ path: "/p/a", time: 20 }, { path: "/p/b", time: 5 }]]]);
  assert.deepEqual(merged.map((p) => [p.name, p.editors]), [["a", ["zed", "code"]], ["b", ["zed"]]]);
});

test("script header parsing (isildak and raycast prefixes)", () => {
  const s = parseScriptHeader(`#!/bin/bash\n# @raycast.schemaVersion 1\n# @raycast.title Say Hi\n# @isildak.mode fullOutput\n# @raycast.icon 👋\n# @raycast.argument1 { "type": "text", "placeholder": "name" }\n# @raycast.argument2 { "type": "text", "placeholder": "greeting", "optional": true }\necho hi`);
  assert.equal(s.title, "Say Hi");
  assert.equal(s.mode, "fullOutput");
  assert.deepEqual(s.arguments.map((a) => a.placeholder), ["name", "greeting"]);
  assert.equal(parseScriptHeader("#!/bin/sh\necho no header"), null);
  assert.equal(parseScriptHeader("# @isildak.title X\n# @isildak.mode weird").mode, "compact");
  assert.deepEqual(splitArguments("Ada | good morning | all", s.arguments), ["Ada", "good morning | all"]);
  assert.deepEqual(missingArguments([""], s.arguments), ["name"]);
  assert.ok(isEmojiIcon("👋"));
  assert.ok(!isEmojiIcon("network-vpn-symbolic"));
});

test("terminal argv keeps the command as one quoted unit", () => {
  assert.deepEqual(terminalArgv("gnome-terminal", "/usr/bin/gnome-terminal", "/bin/zsh", "ls -la", "/home/u"),
    ["/usr/bin/gnome-terminal", "--working-directory=/home/u", "--", "/bin/zsh", "-c", "ls -la; exec /bin/zsh"]);
  const ptyxis = terminalArgv("ptyxis", "/usr/bin/ptyxis", "/bin/zsh", "echo 'hi'", "/tmp");
  assert.equal(ptyxis.at(-1), `/bin/zsh -c 'echo '\\''hi'\\''; exec /bin/zsh'`);
  assert.equal(terminalArgv("unknown", "/x", "/bin/sh", "ls", "/"), null);
  assert.equal(shellQuoteJoin(["a b", "c"]), "'a b' c");
  assert.deepEqual(pushHistory(["ls", "pwd"], " pwd "), ["pwd", "ls"]);
});
