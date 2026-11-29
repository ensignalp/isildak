import { test } from "node:test";
import assert from "node:assert/strict";
import { contentArgv, expandRoots, fileArgv, parseContentLine } from "../lib/files/tools.js";

const all = { rg: "/usr/bin/rg", grep: "/usr/bin/grep", fd: "/usr/bin/fd", find: "/usr/bin/find" };
const fallback = { rg: null, grep: "/usr/bin/grep", fd: null, find: "/usr/bin/find" };

test("query always comes after -- so it can't be an option", () => {
  for (const tools of [all, fallback]) {
    const argv = contentArgv(tools, "--delete", ["/home/u"]);
    assert.equal(argv[argv.indexOf("--") + 1], "--delete");
  }
  const fd = fileArgv(all, "-x", ["/home/u"]);
  assert.equal(fd[fd.indexOf("--") + 1], "-x");
});

test("prefers rg/fd and falls back to grep/find", () => {
  assert.equal(contentArgv(all, "q", ["/r"])[0], "/usr/bin/rg");
  assert.equal(contentArgv(fallback, "q", ["/r"])[0], "/usr/bin/grep");
  assert.equal(fileArgv(fallback, "q", ["/r"])[0], "/usr/bin/find");
  assert.equal(contentArgv({}, "q", ["/r"]), null);
});

test("grep smart case and excludes", () => {
  assert.ok(contentArgv(fallback, "todo", ["/r"]).includes("--ignore-case"));
  assert.ok(!contentArgv(fallback, "TODO", ["/r"]).includes("--ignore-case"));
  assert.ok(contentArgv(fallback, "q", ["/r"], { excludes: ["node_modules"] }).includes("--exclude-dir=node_modules"));
});

test("find escapes glob characters and prunes excludes", () => {
  const argv = fileArgv(fallback, "a*b", ["/r"], { excludes: ["node_modules"] });
  assert.ok(argv.includes("*a\\*b*"));
  assert.deepEqual(argv.slice(argv.indexOf("("), argv.indexOf(")") + 1), ["(", "-name", "node_modules", "-o", "-name", ".*", ")"]);
});

test("parses NUL-separated content lines, even with colons in paths", () => {
  assert.deepEqual(parseContentLine("/a/b:c.txt\u000012:  hello   world "), { path: "/a/b:c.txt", line: 12, text: "hello world" });
  assert.equal(parseContentLine("no nul here"), null);
  assert.equal(parseContentLine("/a\u0000x:y"), null);
});

test("expands ~ in roots", () => {
  assert.deepEqual(expandRoots(["~", "~/src", "/opt", " "], "/home/u"), ["/home/u", "/home/u/src", "/opt"]);
  assert.deepEqual(expandRoots([], "/home/u"), ["/home/u"]);
});
