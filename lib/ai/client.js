/*
 * Işıldak, streaming client for the Claude Messages API
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * GJS has no Anthropic SDK, so this speaks the documented HTTP API directly
 * with libsoup: POST /v1/messages with "stream": true, reading Server-Sent
 * Events off the response without blocking the shell. Remote MCP servers are
 * attached with the MCP connector (mcp_servers + mcp_toolset), so tool calls
 * run on Anthropic's side.
 */

import GLib from "gi://GLib";
import Soup from "gi://Soup?version=3.0";

import { MessageAccumulator, SSEParser } from "./sse.js";

// ISILDAK_API_URL exists only so the e2e test can point at a local mock server.
const API_URL = GLib.getenv("ISILDAK_API_URL") || "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";
const MAX_TOKENS = 64000;
const MAX_CONTINUATIONS = 3; // pause_turn resumes for long server-tool turns
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const MCP_BETA = "mcp-client-2025-11-20";
/** Models that take server-side refusal fallbacks ("default" routing). */
const FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);

export class ClaudeError extends Error {
  constructor(message, { status = 0, type = "" } = {}) {
    super(message);
    this.status = status;
    this.type = type;
  }
}

function readBytes(stream, cancellable) {
  return new Promise((resolve, reject) => {
    stream.read_bytes_async(16 * 1024, GLib.PRIORITY_DEFAULT, cancellable, (_s, res) => {
      try {
        const bytes = stream.read_bytes_finish(res);
        resolve(bytes.get_size() ? bytes.get_data() : null);
      } catch (error) {
        reject(error);
      }
    });
  });
}

/** Index just past the last "\n\n" in `bytes`, or 0 (events end at a blank line). */
function lastEventBoundary(bytes) {
  for (let i = bytes.length - 1; i > 0; i--) if (bytes[i] === 10 && bytes[i - 1] === 10) return i + 1;
  return 0;
}

export class ClaudeClient {
  constructor() {
    this._session = new Soup.Session({ user_agent: "isildak", timeout: 0, idle_timeout: 60 });
  }

  dispose() {
    this._session.abort();
  }

  /**
   * Streams one assistant turn, resuming on pause_turn.
   * @param {object} o
   * @param {string} o.apiKey
   * @param {string} o.model
   * @param {string} o.effort       low | medium | high | xhigh | max
   * @param {string} o.system
   * @param {object[]} o.messages   history, ending with the user turn
   * @param {{name: string, url: string, token?: string}[]} [o.mcpServers]
   * @param {(acc: MessageAccumulator) => void} [o.onUpdate]  visible text changed
   * @param {Gio.Cancellable} [o.cancellable]
   * @returns {Promise<MessageAccumulator>}
   */
  async stream(o) {
    const messages = [...o.messages];
    let acc = null;
    for (let i = 0; i <= MAX_CONTINUATIONS; i++) {
      acc = await this._streamOnce({ ...o, messages }, acc);
      if (acc.stopReason !== "pause_turn") break;
      // server tools paused a long turn: send it back to let Claude continue
      messages.push({ role: "assistant", content: acc.assistantContent });
    }
    return acc;
  }

  async _streamOnce(o, previous) {
    const useFallbacks = FALLBACK_MODELS.has(o.model);
    const mcp = (o.mcpServers ?? []).filter((s) => s.name && /^https:\/\//.test(s.url));
    const body = {
      model: o.model,
      max_tokens: MAX_TOKENS,
      stream: true,
      system: o.system,
      messages: o.messages,
      output_config: { effort: o.effort },
    };
    const betas = [];
    if (useFallbacks) {
      body.fallbacks = "default";
      betas.push(FALLBACK_BETA);
    }
    if (mcp.length) {
      body.mcp_servers = mcp.map((s) => ({ type: "url", url: s.url, name: s.name, ...(s.token ? { authorization_token: s.token } : {}) }));
      body.tools = mcp.map((s) => ({ type: "mcp_toolset", mcp_server_name: s.name }));
      betas.push(MCP_BETA);
    }

    const message = Soup.Message.new("POST", API_URL);
    const headers = message.get_request_headers();
    headers.append("x-api-key", o.apiKey);
    headers.append("anthropic-version", API_VERSION);
    headers.append("accept", "text/event-stream");
    if (betas.length) headers.append("anthropic-beta", betas.join(","));
    message.set_request_body_from_bytes("application/json", new GLib.Bytes(new TextEncoder().encode(JSON.stringify(body))));

    const input = await new Promise((resolve, reject) => {
      this._session.send_async(message, GLib.PRIORITY_DEFAULT, o.cancellable ?? null, (session, res) => {
        try {
          resolve(session.send_finish(res));
        } catch (error) {
          reject(error);
        }
      });
    });

    const status = message.get_status();
    if (status !== Soup.Status.OK) {
      let text = "";
      for (let chunk; (chunk = await readBytes(input, o.cancellable)) !== null;) text += new TextDecoder().decode(chunk);
      let detail = text.slice(0, 300);
      let type = "";
      try {
        const parsed = JSON.parse(text);
        detail = parsed.error?.message ?? detail;
        type = parsed.error?.type ?? "";
      } catch (_error) {}
      throw new ClaudeError(`${status} ${detail}`, { status, type });
    }

    const parser = new SSEParser();
    const acc = new MessageAccumulator();
    // keep earlier text visible while a paused turn resumes
    if (previous) {
      acc.prefixText = previous.text;
      acc.previousTurns = previous.assistantMessages;
    }
    let pending = new Uint8Array(0);
    for (;;) {
      const chunk = await readBytes(input, o.cancellable);
      if (chunk === null) break;
      const data = new Uint8Array(pending.length + chunk.length);
      data.set(pending);
      data.set(chunk, pending.length);
      const cut = lastEventBoundary(data);
      pending = data.slice(cut);
      if (!cut) continue;
      let changed = false;
      for (const event of parser.push(new TextDecoder().decode(data.subarray(0, cut)))) changed = acc.apply(event) || changed;
      if (changed) o.onUpdate?.(acc);
    }
    input.close_async(GLib.PRIORITY_DEFAULT, null, null);
    if (acc.error) throw new ClaudeError(acc.error.message ?? "Stream error", { type: acc.error.type ?? "" });
    return acc;
  }
}
