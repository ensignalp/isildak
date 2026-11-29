/*
 * Işıldak, GitHub through the `gh` CLI
 *
 * Copyright (C) 2026 ensignalp
 *
 * Licensed under the GNU GPL v3 or later.
 * See LICENSE file for details.
 *
 * Uses the user's existing `gh` login, so Işıldak never handles a GitHub
 * token. Results are cached briefly to keep typing cheap.
 */

import { findProgram, runCapture } from "../process.js";

const CACHE_MS = 60_000;
const ISSUE_FIELDS = "number,title,repository,url,updatedAt,isPullRequest,state";
const PR_FIELDS = "number,title,repository,url,updatedAt,isDraft,state";

export class GitHub {
  constructor() {
    this._cache = new Map();
  }

  get available() {
    return !!findProgram("gh");
  }

  async _gh(args, cancellable) {
    const key = args.join("\u0001");
    const hit = this._cache.get(key);
    if (hit && Date.now() - hit.time < CACHE_MS) return hit.data;
    const { output, status, cancelled } = await runCapture([findProgram("gh"), ...args], { timeoutMs: 20000, cancellable, mergeStderr: false });
    if (cancelled) return null;
    // gh uses exit code 4 for "authentication required"
    if (status === 4) throw new Error("gh is not logged in here. Run “gh auth login” in a terminal.");
    if (status !== 0) throw new Error(output.trim().split("\n").pop() || `gh exited with ${status}`);
    const data = JSON.parse(output || "[]");
    this._cache.set(key, { time: Date.now(), data });
    return data;
  }

  /** Open PRs I wrote, PRs waiting for my review, issues assigned to me. */
  async mine(cancellable) {
    const [authored, review, assigned] = await Promise.all([
      this._gh(["search", "prs", "--author=@me", "--state=open", "--json", PR_FIELDS, "--limit", "20"], cancellable),
      this._gh(["search", "prs", "--review-requested=@me", "--state=open", "--json", PR_FIELDS, "--limit", "20"], cancellable),
      this._gh(["search", "issues", "--assignee=@me", "--state=open", "--json", ISSUE_FIELDS, "--limit", "20"], cancellable),
    ]);
    if (!authored || !review || !assigned) return null;
    return [
      ...review.map((x) => ({ ...x, kind: "review" })),
      ...authored.map((x) => ({ ...x, kind: "pr" })),
      ...assigned.map((x) => ({ ...x, kind: x.isPullRequest ? "pr" : "issue" })),
    ];
  }

  /** Repositories matching the query, then issues/PRs involving me that match it. */
  async search(query, cancellable) {
    const [repos, involved] = await Promise.all([
      this._gh(["search", "repos", query, "--json", "fullName,description,url,stargazersCount,updatedAt", "--limit", "15"], cancellable),
      this._gh(["search", "issues", query, "--involves=@me", "--include-prs", "--json", ISSUE_FIELDS, "--limit", "10"], cancellable),
    ]);
    if (!repos || !involved) return null;
    return [
      ...involved.map((x) => ({ ...x, kind: x.isPullRequest ? "pr" : "issue" })),
      ...repos.map((x) => ({ ...x, kind: "repo" })),
    ];
  }
}
