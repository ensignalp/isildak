/*
 * Işıldak, recent-project parsers for code editors
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module (no gi:// imports). Each parser returns
 * [{ path, time }] with `time` in ms since the epoch (0 when unknown).
 */

/** file:///home/u/My%20Dir -> /home/u/My Dir; null for remote URIs. */
export function fileUriToPath(uri) {
  if (typeof uri !== "string" || !uri.startsWith("file://")) return null;
  try {
    return decodeURIComponent(uri.slice("file://".length)).replace(/\/+$/, "") || "/";
  } catch (_error) {
    return null;
  }
}

/** VS Code family workspaceStorage/<hash>/workspace.json */
export function parseVSCodeWorkspace(json, mtimeMs = 0) {
  let data;
  try {
    data = typeof json === "string" ? JSON.parse(json) : json;
  } catch (_error) {
    return null;
  }
  const uri = data?.folder ?? data?.workspace ?? data?.configuration;
  const path = fileUriToPath(typeof uri === "string" ? uri : uri?.path ? `file://${uri.path}` : null);
  return path ? { path, time: mtimeMs } : null;
}

function unescapeXml(text) {
  return text.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/** JetBrains options/recentProjects.xml ($USER_HOME$ expanded). */
export function parseJetBrainsRecent(xml, home) {
  const projects = [];
  const entryRe = /<entry key="([^"]+)">([\s\S]*?)<\/entry>/g;
  let match;
  while ((match = entryRe.exec(xml)) !== null) {
    const path = unescapeXml(match[1]).replace("$USER_HOME$", home).replace(/\/+$/, "");
    if (!path.startsWith("/")) continue;
    const ts = /name="(?:activationTimestamp|projectOpenTimestamp)" value="(\d+)"/.exec(match[2]);
    projects.push({ path, time: ts ? Number(ts[1]) : 0 });
  }
  return projects;
}

/** Rows from `sqlite3 -json` on Zed's workspaces table. */
export function parseZedRows(json) {
  let rows;
  try {
    rows = JSON.parse(json || "[]");
  } catch (_error) {
    return [];
  }
  const projects = [];
  for (const row of rows) {
    const time = Date.parse(`${String(row.timestamp ?? "").replace(" ", "T")}Z`) || 0;
    for (const path of String(row.paths ?? "").split("\n").map((p) => p.trim()).filter((p) => p.startsWith("/")))
      projects.push({ path: path.replace(/\/+$/, ""), time });
  }
  return projects;
}

/**
 * Merges per-editor lists into one list, newest first:
 * [{ path, name, time, editors: [editorId…] (most recent first) }]
 */
export function mergeProjects(perEditor) {
  const byPath = new Map();
  for (const [editor, list] of perEditor) {
    for (const { path, time } of list) {
      const p = byPath.get(path) ?? { path, name: path.split("/").pop() || path, time: 0, editors: [] };
      p.time = Math.max(p.time, time);
      p.editors.push({ editor, time });
      byPath.set(path, p);
    }
  }
  return [...byPath.values()]
    .map((p) => ({ ...p, editors: p.editors.sort((a, b) => b.time - a.time).map((e) => e.editor).filter((e, i, all) => all.indexOf(e) === i) }))
    .sort((a, b) => b.time - a.time);
}
