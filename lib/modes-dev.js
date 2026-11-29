/*
 * Işıldak, developer modes: projects, GitHub, shell commands, AI,
 * and script commands
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Same mode contract as modes.js: search(query, {cancellable}) returns
 * { items, promise? }. Side effects go through `deps`.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { findProgram, runCapture } from "./process.js";
import { fuzzyScore } from "./fuzzy.js";
import { isEmojiIcon, missingArguments, splitArguments } from "./scripts/parse.js";
import { TERMINALS, pushHistory, terminalArgv } from "./terminal-commands.js";
import { gitSummary } from "./dev/projects.js";
import { dataPath, readJson, writeJson } from "./storage.js";

const HOME = GLib.get_home_dir();
const tilde = (p) => (p === HOME || p.startsWith(`${HOME}/`) ? `~${p.slice(HOME.length)}` : p);
const ROW_LIMIT = 150;
const HISTORY_FILE = "shell-history.json";
const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g;

function info(title, subtitle, iconName = "dialog-information-symbolic") {
  return { type: "info", title, subtitle, iconName, actions: { primary: null }, score: 0 };
}

export function userShell(settings) {
  return settings.get_string("terminal-shell") || GLib.getenv("SHELL") || "/bin/sh";
}

/** argv to open a terminal in `cwd`, optionally running `command`. */
export function openTerminalArgv(settings, command, cwd) {
  const preferred = settings.get_string("preferred-terminal");
  const order = preferred ? [preferred, ...TERMINALS.filter((t) => t !== preferred)] : TERMINALS;
  for (const name of order) {
    const path = findProgram(name);
    if (path) return terminalArgv(name, path, userShell(settings), command, cwd);
  }
  return null;
}

function spawn(argv) {
  if (!argv) return false;
  Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
  return true;
}

function timeAgo(ms) {
  if (!ms) return "";
  const minutes = Math.round((Date.now() - ms) / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/**
 * @param {object} deps
 * @param {Gio.Settings} deps.settings
 * @param {import("./dev/projects.js").ProjectIndex} deps.projects
 * @param {import("./dev/github.js").GitHub} deps.github
 * @param {import("./scripts/loader.js").ScriptIndex} deps.scripts
 * @param {import("./ai/chat.js").AIChat} deps.chat
 * @param {(text: string) => void} deps.copyText
 * @param {(text: string) => void} deps.pasteText
 * @param {(cb: (text: string) => void) => void} deps.readClipboard
 * @param {(icon: string, label: string) => void} deps.osd
 * @param {(title: string, body?: string) => void} deps.notify
 * @param {() => void} deps.refresh
 * @param {(mode: object, text?: string) => void} deps.enterMode
 */
export function createDevModes(deps) {
  const s = deps.settings;

  /* ───────────── projects ───────────── */

  const projectItem = (p, score = 0) => {
    const editor = deps.projects.editor(p.editors[0]);
    const openIn = (id) => () => deps.projects.open(p.path, id) || deps.notify(`Could not open ${p.name}`, `No launcher for ${id}`);
    return {
      type: "project",
      id: `project:${p.path}`,
      path: p.path,
      title: p.name,
      subtitle: tilde(p.path),
      accessory: `${editor?.name ?? p.editors[0]}${p.time ? ` · ${timeAgo(p.time)}` : ""}`,
      gicon: deps.projects.editorIcon(p.editors[0]),
      iconName: "folder-symbolic",
      previewLoader: async (cancellable) => {
        const git = await gitSummary(p.path, cancellable).catch(() => null);
        return {
          title: p.name,
          text: tilde(p.path),
          facts: [
            ["Editors", p.editors.map((id) => deps.projects.editor(id)?.name ?? id).join(", ")],
            ["Last opened", p.time ? new Date(p.time).toLocaleString() : ""],
            ["Branch", git?.branch],
            ["Changes", git ? (git.changes ? `${git.changes} uncommitted` : "clean") : ""],
            ["Last commit", git?.lastCommit],
          ],
        };
      },
      actions: {
        primary: { label: `Open in ${editor?.name ?? "Editor"}`, run: openIn(p.editors[0]) },
        secondary: { label: "Open in Terminal", run: () => spawn(openTerminalArgv(s, "", p.path)) || deps.notify("No terminal found") },
      },
      itemActions: {
        // Ctrl+Shift+P doubles as "other editor" when a project has several
        pin: p.editors[1] ? openIn(p.editors[1]) : null,
      },
      score,
    };
  };

  const projects = {
    id: "projects",
    label: "Projects",
    placeholder: "Search recent projects…",
    hint: "Terminal  Ctrl+Enter   ·   Preview  Ctrl+Y",
    prefix: "pj",
    autoPreview: true,
    search(query) {
      const render = (list) => {
        const q = query.toLowerCase();
        const scored = list
          .map((p) => ({ p, score: q ? fuzzyScore(q, { primary: p.name.toLowerCase(), secondary: p.path.toLowerCase() }) : 1 }))
          .filter((x) => !q || x.score > 150)
          .sort((a, b) => b.score - a.score || b.p.time - a.p.time)
          .slice(0, ROW_LIMIT);
        if (list.length === 0) return [info("No recent projects found", "Open a folder in VS Code, Zed or a JetBrains IDE", "folder-symbolic")];
        return scored.length ? scored.map((x) => projectItem(x.p, x.score)) : [info("No matching project", "")];
      };
      const cached = deps.projects.projects;
      return { items: cached.length ? render(cached) : [], promise: deps.projects.refresh().then(render) };
    },
    /** Strong name matches for the main search. */
    rootItems(query) {
      if (!s.get_boolean("enable-projects") || query.length < 2) return [];
      const q = query.toLowerCase();
      return deps.projects.projects
        .map((p) => ({ p, score: fuzzyScore(q, { primary: p.name.toLowerCase(), secondary: "" }) }))
        .filter((x) => x.score >= 900)
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .map((x) => projectItem(x.p, x.score));
    },
  };

  /* ───────────── GitHub ───────────── */

  const githubItem = (x) => {
    const repo = x.repository?.nameWithOwner ?? x.fullName ?? "";
    const title = x.kind === "repo" ? x.fullName : `${x.title}`;
    const labels = { review: "Review requested", pr: x.isDraft ? "Draft PR" : "Pull request", issue: "Issue", repo: `★ ${x.stargazersCount ?? 0}` };
    return {
      type: "github",
      id: `gh:${x.url}`,
      title,
      subtitle: x.kind === "repo" ? (x.description ?? "") : `${repo} #${x.number}`,
      accessory: labels[x.kind],
      iconName: { review: "mail-unread-symbolic", pr: "emblem-shared-symbolic", issue: "dialog-information-symbolic", repo: "folder-remote-symbolic" }[x.kind],
      preview: { kind: "facts", title, text: x.description ?? "", facts: [["Repository", repo], ["State", x.state], ["Updated", x.updatedAt ? new Date(x.updatedAt).toLocaleString() : ""], ["URL", x.url]] },
      actions: {
        primary: { label: "Open in Browser", run: () => Gio.AppInfo.launch_default_for_uri(x.url, null) },
        secondary: { label: "Copy URL", run: () => deps.copyText(x.url) },
      },
      score: 0,
    };
  };

  const github = {
    id: "github",
    label: "GitHub",
    placeholder: "Search repositories, or leave empty for your PRs and issues…",
    hint: "Copy URL  Ctrl+Enter   ·   uses your gh login",
    prefix: "gh",
    debounceMs: 400,
    search(query, { cancellable }) {
      if (!deps.github.available) return { items: [info("GitHub CLI not installed", "Install gh and run “gh auth login”", "dialog-warning-symbolic")] };
      const promise = (query ? deps.github.search(query, cancellable) : deps.github.mine(cancellable))
        .then((list) => {
          if (list === null) return [];
          if (list.length === 0) return [info(query ? "Nothing found on GitHub" : "No open PRs, reviews or assigned issues", "")];
          return list.slice(0, ROW_LIMIT).map(githubItem);
        })
        .catch((error) => [info("GitHub request failed", error.message, "dialog-error-symbolic")]);
      return { items: [info(query ? `Searching GitHub for “${query}”…` : "Loading your pull requests and issues…", "gh", "content-loading-symbolic")], promise };
    },
  };

  /* ───────────── shell commands ───────────── */

  let shellHistory = [];
  const historyPath = dataPath(HISTORY_FILE);
  readJson(historyPath).then((data) => {
    if (Array.isArray(data?.commands)) shellHistory = data.commands.filter((c) => typeof c === "string");
  });
  let lastRun = null; // {command, output, status, running, timedOut, truncated, started, ms, cancellable}

  const runInline = (command) => {
    lastRun?.cancellable?.cancel();
    shellHistory = pushHistory(shellHistory, command);
    writeJson(historyPath, { commands: shellHistory });
    const cancellable = new Gio.Cancellable();
    const run = { command, output: "", status: null, running: true, started: Date.now(), ms: 0, cancellable };
    lastRun = run;
    deps.refresh();
    runCapture([userShell(s), "-c", command], { cwd: HOME, timeoutMs: s.get_int("terminal-timeout") * 1000, cancellable, maxBytes: 256 * 1024 })
      .then((r) => Object.assign(run, r, { running: false, ms: Date.now() - run.started }))
      .catch((error) => Object.assign(run, { output: error.message, status: -1, running: false }))
      .finally(() => {
        if (lastRun === run) deps.refresh();
      });
  };

  const outputPreview = (run) => {
    const state = run.running ? "Running…" : run.cancelled ? "Stopped" : run.timedOut ? "Timed out (killed)" : `Exit ${run.status ?? "?"}`;
    return {
      kind: "output",
      title: `$ ${run.command}`,
      text: run.output.replace(ANSI_RE, ""),
      facts: [["Status", state], ["Time", run.running ? "" : `${(run.ms / 1000).toFixed(2)} s`], ["Note", run.truncated ? "Output truncated at 256 KB" : ""]],
      scrollToEnd: true,
    };
  };

  const terminal = {
    id: "terminal",
    label: "Shell",
    placeholder: "Type a command; Enter runs it here, Ctrl+Enter in a terminal…",
    hint: "Runs in your home folder with your shell   ·   Ctrl+Enter opens a terminal",
    prefix: ">",
    autoPreview: true,
    search(query) {
      const items = [];
      const runItem = (command, isHistory = false) => ({
        type: "shell",
        id: `${isHistory ? "hist" : "run"}:${command}`,
        title: command,
        subtitle: isHistory ? "History" : `Run with ${GLib.path_get_basename(userShell(s))}`,
        accessory: lastRun?.command === command ? (lastRun.running ? "running…" : lastRun.timedOut ? "timed out" : `exit ${lastRun.status}`) : null,
        iconName: "utilities-terminal-symbolic",
        preview: lastRun?.command === command ? outputPreview(lastRun) : { kind: "facts", title: command, text: "Press Enter to run it here and see the output, or Ctrl+Enter to open it in a terminal.", facts: [] },
        actions: {
          primary: { label: lastRun?.command === command && lastRun.running ? "Stop" : "Run", keepOpen: true,
            run: () => (lastRun?.command === command && lastRun.running ? lastRun.cancellable.cancel() : runInline(command)) },
          secondary: { label: "Run in Terminal", run: () => spawn(openTerminalArgv(s, command, HOME)) || deps.notify("No terminal found") },
        },
        itemActions: { delete: isHistory ? () => {
          shellHistory = shellHistory.filter((h) => h !== command);
          writeJson(historyPath, { commands: shellHistory });
          deps.refresh();
        } : null },
        score: 0,
      });
      if (query) items.push(runItem(query));
      if (lastRun && lastRun.command !== query && (!query || lastRun.command.includes(query))) items.push(runItem(lastRun.command));
      for (const h of shellHistory) {
        if (items.length >= 40) break;
        if (h === query || h === lastRun?.command) continue;
        if (!query || h.toLowerCase().includes(query.toLowerCase())) items.push(runItem(h, true));
      }
      if (items.length === 0) items.push(info("Type a shell command", "Enter runs it inline; output appears in the preview", "utilities-terminal-symbolic"));
      return { items };
    },
  };

  /* ───────────── AI ───────────── */

  const chatPreview = () => ({ kind: "chat", turns: deps.chat.turns, model: deps.chat.model, scrollToEnd: true });

  const ai = {
    id: "ai",
    label: "AI",
    placeholder: "Ask Claude… (Ctrl+Enter adds the clipboard as context)",
    hint: "New chat  Ctrl+Delete   ·   Stop  Escape while answering",
    prefix: "ai",
    autoPreview: true,
    search(query) {
      const chat = deps.chat;
      const items = [];
      if (chat.hasKey === false) {
        items.push({ ...info("Add your Anthropic API key to use AI", "Işıldak Settings → AI (stored in the GNOME keyring)", "dialog-password-symbolic"),
          actions: { primary: { label: "Open Settings", run: () => deps.openPreferences() } } });
        return { items };
      }
      const common = {
        preview: chatPreview(),
        itemActions: { delete: () => chat.reset() },
      };
      if (query) {
        items.push({
          ...common,
          type: "ai",
          id: "ai:ask",
          title: `Ask: ${query}`,
          subtitle: `${chat.model}${chat.turns.length ? ` · follow-up in a ${chat.turns.length}-turn chat` : ""}`,
          iconName: "dialog-question-symbolic",
          actions: {
            primary: { label: "Ask", keepOpen: true, run: () => { deps.clearEntry(); chat.ask(query); } },
            secondary: { label: "Ask with Clipboard", keepOpen: true, run: () => deps.readClipboard((clip) => { deps.clearEntry(); chat.ask(query, { context: clip ?? "" }); }) },
          },
        });
      }
      const answer = chat.lastAnswer;
      if (chat.busy) {
        items.push({ ...common, type: "ai", id: "ai:stop", title: "Answering…", subtitle: chat.turns.at(-1).tools.length ? `Using ${chat.turns.at(-1).tools.join(", ")}` : chat.model,
          iconName: "content-loading-symbolic", actions: { primary: { label: "Stop", keepOpen: true, run: () => chat.cancel() } } });
      } else if (answer) {
        items.push({ ...common, type: "ai", id: "ai:copy", title: "Copy Answer", subtitle: answer.replace(/\s+/g, " ").slice(0, 120), iconName: "edit-copy-symbolic",
          actions: { primary: { label: "Copy", run: () => deps.copyText(answer) }, secondary: { label: "Paste", run: () => deps.pasteText(answer) } } });
      }
      if (chat.turns.length && !chat.busy) {
        items.push({ ...common, type: "ai", id: "ai:new", title: "New Conversation", subtitle: "Forget this chat", iconName: "document-new-symbolic",
          actions: { primary: { label: "Clear", keepOpen: true, run: () => chat.reset() } } });
      }
      if (items.length === 0) items.push({ ...info("Ask anything", `${chat.model} · answers stream into the preview`, "dialog-question-symbolic"), preview: chatPreview() });
      return { items };
    },
    /** Escape while answering stops the stream instead of leaving. */
    onEscape() {
      if (!deps.chat.busy) return false;
      deps.chat.cancel();
      return true;
    },
  };

  /** "Ask Claude" row at the bottom of the main search. */
  const aiRootItem = (query) => {
    if (!s.get_boolean("ai-in-search") || deps.chat.hasKey !== true || query.length < 3) return null;
    return {
      type: "ai",
      id: "ai:root",
      title: `Ask Claude: “${query}”`,
      subtitle: deps.chat.model,
      iconName: "dialog-question-symbolic",
      actions: { primary: { label: "Ask", keepOpen: true, run: () => { deps.enterMode(ai, ""); deps.chat.ask(query); } } },
      score: 0,
    };
  };

  /* ───────────── script commands ───────────── */

  const runScript = (script, args) => {
    const label = script.title;
    if (script.mode === "fullOutput") {
      const run = { command: `${label}${args.length ? ` ${args.join(" ")}` : ""}`, output: "", status: null, running: true, started: Date.now(), ms: 0 };
      deps.enterMode(scriptOutputMode(run), "");
      deps.scripts.run(script, args, null).then((r) => Object.assign(run, r, { running: false, ms: Date.now() - run.started })).finally(() => deps.refresh());
      return;
    }
    deps.scripts.run(script, args, null).then((r) => {
      const lines = r.output.replace(ANSI_RE, "").trim().split("\n").filter(Boolean);
      if (r.status !== 0) deps.notify(`${label} failed (exit ${r.status ?? "?"})`, lines.slice(-4).join("\n"));
      else if (script.mode !== "silent" || lines.length) deps.osd("utilities-terminal-symbolic", lines.at(-1) ?? `${label} done`);
    });
  };

  const scriptOutputMode = (run) => ({
    id: "script-output",
    label: "Output",
    placeholder: "",
    hint: "Copy output  Enter",
    autoPreview: true,
    search() {
      return {
        items: [{
          type: "shell",
          id: "script-output",
          title: run.command,
          subtitle: run.running ? "Running…" : `Exit ${run.status ?? "?"}`,
          iconName: "utilities-terminal-symbolic",
          preview: outputPreview(run),
          actions: { primary: { label: "Copy Output", run: () => deps.copyText(run.output.replace(ANSI_RE, "")) } },
          score: 0,
        }],
      };
    },
  });

  const argumentMode = (script) => ({
    id: "script-arguments",
    label: script.title,
    placeholder: script.arguments.map((a) => `${a.placeholder}${a.optional ? " (optional)" : ""}`).join("  |  "),
    hint: script.arguments.length > 1 ? "Separate arguments with “ | ”" : "Enter runs the script",
    search(query) {
      const values = splitArguments(query, script.arguments);
      const missing = missingArguments(values, script.arguments);
      return {
        items: [{
          type: "script",
          id: "script-run",
          title: missing.length ? `Needs: ${missing.join(", ")}` : `Run ${script.title}`,
          subtitle: script.description || script.path,
          iconName: "system-run-symbolic",
          // fullOutput switches to the output view, so the launcher stays open
          actions: { primary: missing.length ? null : { label: "Run", keepOpen: script.mode === "fullOutput", run: () => runScript(script, values) } },
          score: 0,
        }],
      };
    },
  });

  /** Script commands as root commands for makeCommandItems. */
  const scriptCommands = () => {
    if (!s.get_boolean("enable-scripts")) return [];
    return deps.scripts.scripts.map((script) => {
      const takesArgs = script.arguments.length > 0;
      return {
        type: "command",
        id: script.id,
        title: script.title,
        subtitle: [script.packageName, script.description].filter(Boolean).join(" · ") || "Script command",
        iconName: !script.icon || isEmojiIcon(script.icon) ? "system-run-symbolic" : script.icon,
        emoji: isEmojiIcon(script.icon) ? script.icon : null,
        keywords: `script ${script.packageName} ${script.description}`.toLowerCase(),
        actions: {
          primary: {
            label: takesArgs ? "Enter Arguments" : script.needsConfirmation ? "Run (confirm with Ctrl+Enter)" : "Run",
            keepOpen: takesArgs || script.needsConfirmation || script.mode === "fullOutput",
            run: () => {
              if (takesArgs) deps.enterMode(argumentMode(script), "");
              else if (!script.needsConfirmation) runScript(script, []);
              else deps.osd("dialog-warning-symbolic", `Press Ctrl+Enter to run ${script.title}`);
            },
          },
          ...(script.needsConfirmation && !takesArgs ? { secondary: { label: "Confirm and Run", run: () => runScript(script, []) } } : {}),
        },
      };
    });
  };

  return { projects, github, terminal, ai, aiRootItem, scriptCommands };
}
