#!/usr/bin/env python3
"""Test-only stand-in for POST /v1/messages (streaming). Records each request
(headers + JSON body) as one JSON line, answers with SSE split into small
chunks, including a multi-byte character split across two writes."""
import json, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOG = sys.argv[2]
# optional file with the first answer's text (used for README screenshots)
REPLY = open(sys.argv[3]).read() if len(sys.argv) > 3 else None

def sse(event, data):
    return f"event: {event}\ndata: {json.dumps(data)}\n\n".encode()

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        with open(LOG, "a") as f:
            f.write(json.dumps({"headers": {k.lower(): v for k, v in self.headers.items()}, "body": body}) + "\n")
        if self.headers.get("x-api-key") != "test-key":
            err = json.dumps({"type": "error", "error": {"type": "authentication_error", "message": "invalid x-api-key"}}).encode()
            self.send_response(401); self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(err))); self.end_headers(); self.wfile.write(err); return
        turn = sum(1 for m in body["messages"] if m["role"] == "user")
        text = (REPLY or "Merhaba dünya ✓ **kalın** ve `kod`") if turn == 1 else "Takip cevabı"
        stream = b"".join([
            sse("message_start", {"type": "message_start", "message": {"id": f"msg_{turn}", "type": "message", "role": "assistant", "model": body["model"], "content": [], "usage": {"input_tokens": 9}}}),
            sse("content_block_start", {"type": "content_block_start", "index": 0, "content_block": {"type": "thinking", "thinking": ""}}),
            sse("content_block_delta", {"type": "content_block_delta", "index": 0, "delta": {"type": "signature_delta", "signature": f"sig-{turn}"}}),
            sse("content_block_stop", {"type": "content_block_stop", "index": 0}),
            sse("content_block_start", {"type": "content_block_start", "index": 1, "content_block": {"type": "text", "text": ""}}),
            *[sse("content_block_delta", {"type": "content_block_delta", "index": 1, "delta": {"type": "text_delta", "text": text[i:i + 12]}}) for i in range(0, len(text), 12)],
            sse("content_block_stop", {"type": "content_block_stop", "index": 1}),
            sse("message_delta", {"type": "message_delta", "delta": {"stop_reason": "end_turn"}, "usage": {"output_tokens": 12}}),
            sse("message_stop", {"type": "message_stop"}),
        ])
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Connection", "close")
        self.end_headers()
        # odd-sized writes so events and UTF-8 sequences straddle chunk boundaries
        for i in range(0, len(stream), 37):
            self.wfile.write(stream[i:i + 37]); self.wfile.flush(); time.sleep(0.01)
        self.close_connection = True

ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
