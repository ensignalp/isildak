/*
 * Işıldak, Server-Sent Events parsing for the Claude Messages API
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Pure module (no gi:// imports). SSEParser turns raw text chunks into
 * {event, data} records; MessageAccumulator rebuilds the assistant message's
 * content blocks from the stream (text, thinking + signature, tool input
 * JSON, server tool results, fallback markers) so the full content can be
 * sent back unchanged on the next turn.
 */

export class SSEParser {
  constructor() {
    this._buffer = "";
  }

  /** @returns {{event: string, data: any}[]} complete events in this chunk */
  push(text) {
    this._buffer += text.replace(/\r\n/g, "\n");
    const events = [];
    let boundary;
    while ((boundary = this._buffer.indexOf("\n\n")) !== -1) {
      const raw = this._buffer.slice(0, boundary);
      this._buffer = this._buffer.slice(boundary + 2);
      let event = "message";
      const data = [];
      for (const line of raw.split("\n")) {
        if (line.startsWith(":")) continue; // comment / keep-alive
        const colon = line.indexOf(":");
        const field = colon === -1 ? line : line.slice(0, colon);
        const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
        if (field === "event") event = value;
        else if (field === "data") data.push(value);
      }
      if (data.length === 0) continue;
      const joined = data.join("\n");
      let parsed;
      try {
        parsed = JSON.parse(joined);
      } catch (_error) {
        parsed = joined;
      }
      events.push({ event, data: parsed });
    }
    return events;
  }
}

export class MessageAccumulator {
  constructor() {
    this.message = null;
    this.content = [];
    this.stopReason = null;
    this.stopDetails = null;
    this.error = null;
    this.usage = {};
    this._partialJson = new Map();
    /** Text of earlier segments of the same turn (after pause_turn). */
    this.prefixText = "";
    /** Assistant messages of earlier segments, for the history. */
    this.previousTurns = [];
  }

  /** Applies one parsed SSE event. Returns true when visible text changed. */
  apply({ event, data }) {
    const type = data?.type ?? event;
    switch (type) {
      case "message_start":
        this.message = data.message;
        this.usage = { ...(data.message?.usage ?? {}) };
        return false;
      case "content_block_start":
        this.content[data.index] = JSON.parse(JSON.stringify(data.content_block));
        return data.content_block?.type === "text" && !!data.content_block.text;
      case "content_block_delta":
        return this._delta(data.index, data.delta);
      case "content_block_stop": {
        const json = this._partialJson.get(data.index);
        if (json !== undefined) {
          try {
            this.content[data.index].input = json === "" ? {} : JSON.parse(json);
          } catch (_error) {
            this.content[data.index].input = {};
          }
          this._partialJson.delete(data.index);
        }
        return false;
      }
      case "message_delta":
        if (data.delta?.stop_reason) this.stopReason = data.delta.stop_reason;
        if (data.delta?.stop_details !== undefined) this.stopDetails = data.delta.stop_details;
        Object.assign(this.usage, data.usage ?? {});
        return false;
      case "error":
        this.error = data.error ?? data;
        return true;
      default:
        return false; // message_stop, ping, unknown future events
    }
  }

  _delta(index, delta) {
    const block = this.content[index];
    if (!block || !delta) return false;
    switch (delta.type) {
      case "text_delta":
        block.text = (block.text ?? "") + delta.text;
        return true;
      case "thinking_delta":
        block.thinking = (block.thinking ?? "") + delta.thinking;
        return false;
      case "signature_delta":
        block.signature = delta.signature;
        return false;
      case "input_json_delta":
        this._partialJson.set(index, (this._partialJson.get(index) ?? "") + delta.partial_json);
        return false;
      case "citations_delta":
        (block.citations ??= []).push(delta.citation);
        return false;
      default:
        return false;
    }
  }

  /** Visible answer: the text blocks joined. */
  get text() {
    return this.prefixText + this.content.filter((b) => b?.type === "text").map((b) => b.text).join("");
  }

  /** Names of MCP / server tools Claude called, for showing progress. */
  get toolCalls() {
    return this.content.filter((b) => b && /tool_use$/.test(b.type)).map((b) => b.name);
  }

  /** Content of this segment only (what pause_turn sends back). */
  get assistantContent() {
    return this.content.filter(Boolean);
  }

  /** Every assistant message of the turn, to append to the history unchanged. */
  get assistantMessages() {
    return [...this.previousTurns, { role: "assistant", content: this.assistantContent }];
  }
}
