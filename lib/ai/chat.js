/*
 * Işıldak, AI conversation state
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * One conversation at a time. The full assistant content (thinking blocks
 * with signatures, tool calls, fallback markers) is appended to the history
 * unchanged, so follow-up questions keep their context. Nothing is sent
 * unless the user asks a question in the AI mode.
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { ClaudeClient } from "./client.js";
import { anthropicKey, lookupSecret } from "./secret.js";

const os = GLib.get_os_info("PRETTY_NAME") ?? "Linux";

export const DEFAULT_SYSTEM_PROMPT =
  `You are Işıldak, an assistant built into a desktop launcher on ${os} (GNOME). ` +
  "Answer briefly and directly. Prefer short paragraphs or short lists. " +
  "Put shell commands and code in fenced code blocks, and tailor commands to this system.";

/**
 * @typedef {Object} Turn
 * @property {string} question
 * @property {string} answer
 * @property {"streaming"|"done"|"error"|"refused"|"cancelled"} status
 * @property {string} [error]
 * @property {string[]} tools   MCP/server tools called during the turn
 */

export class AIChat {
  constructor(settings) {
    this._settings = settings;
    this._client = new ClaudeClient();
    this._history = []; // API messages
    /** @type {Turn[]} */
    this.turns = [];
    this._cancellable = null;
    this.onChange = null;
    this._hasKey = null;
    this.refreshKeyState();
  }

  dispose() {
    this._cancellable?.cancel();
    this._client.dispose();
    this.onChange = null;
  }

  /** null = unknown yet, then true/false. */
  get hasKey() {
    return this._hasKey;
  }

  get busy() {
    return this.turns.at(-1)?.status === "streaming";
  }

  get model() {
    return this._settings.get_string("ai-model") || "claude-opus-5-5";
  }

  refreshKeyState() {
    anthropicKey().then((key) => {
      this._hasKey = !!key;
      this.onChange?.();
    });
  }

  reset() {
    this._cancellable?.cancel();
    this._history = [];
    this.turns = [];
    this.onChange?.();
  }

  cancel() {
    this._cancellable?.cancel();
  }

  async _mcpServers() {
    const servers = this._settings.get_value("ai-mcp-servers").deepUnpack();
    return Promise.all(servers.map(async ([name, url]) => ({ name, url, token: await lookupSecret("mcp", name) })));
  }

  /** Sends a question; `context` (e.g. clipboard text) is attached to it. */
  async ask(question, { context = "" } = {}) {
    if (this.busy) return;
    const text = context ? `${question}\n\n<context>\n${context}\n</context>` : question;
    const turn = { question: context ? `${question}  (+ clipboard)` : question, answer: "", status: "streaming", tools: [] };
    this.turns.push(turn);
    this.onChange?.();

    const apiKey = await anthropicKey();
    if (!apiKey) {
      Object.assign(turn, { status: "error", error: "No API key. Add it in Işıldak Settings → AI." });
      this._hasKey = false;
      this.onChange?.();
      return;
    }

    const messages = [...this._history, { role: "user", content: text }];
    this._cancellable = new Gio.Cancellable();
    try {
      const acc = await this._client.stream({
        apiKey,
        model: this.model,
        effort: this._settings.get_string("ai-effort") || "medium",
        system: this._settings.get_string("ai-system-prompt") || DEFAULT_SYSTEM_PROMPT,
        messages,
        mcpServers: await this._mcpServers(),
        cancellable: this._cancellable,
        onUpdate: (a) => {
          turn.answer = a.text;
          turn.tools = a.toolCalls;
          this.onChange?.();
        },
      });
      turn.answer = acc.text;
      turn.tools = acc.toolCalls;
      if (acc.stopReason === "refusal") {
        // the whole fallback chain declined; don't keep the partial answer in context
        Object.assign(turn, { status: "refused", error: "Claude declined to answer this one." });
      } else {
        turn.status = "done";
        if (acc.stopReason === "max_tokens") turn.error = "Answer cut off at the token limit.";
        this._history = [...messages, ...acc.assistantMessages];
      }
    } catch (error) {
      const cancelled = this._cancellable.is_cancelled();
      Object.assign(turn, { status: cancelled ? "cancelled" : "error", error: cancelled ? "Stopped." : error.message });
    }
    this._cancellable = null;
    this.onChange?.();
  }

  get lastAnswer() {
    return [...this.turns].reverse().find((t) => t.answer)?.answer ?? "";
  }
}
