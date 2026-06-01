// Pipeline orchestrator. Drives Stages 0–5 per candidate with a concurrency
// limit, streaming real-time events (per-stage progress + completed memos) via
// an async queue. The same generator powers the CLI and the SSE endpoint.

import pLimit from "p-limit";
import { config } from "../config.js";
import { fetchUserRepos } from "./github/client.js";
import { selectCandidates } from "./github/filter.js";
import { gatherEvidence } from "./github/evidence.js";
import { diagnoseStall } from "./gemini/diagnose.js";
import { checkMarket } from "./gemini/market.js";
import { synthesizeMemo } from "./gemini/synthesize.js";

// The four analysis stages, in order, with the labels the UI shows.
export const STAGES = ["evidence", "diagnose", "market", "synthesize"];

/** Analyze one candidate through Stages 2→5, reporting each stage start. */
async function analyzeCandidate(candidate, token, onStage) {
  onStage("evidence");
  const evidence = await gatherEvidence(candidate, token);
  onStage("diagnose");
  const diagnosis = await diagnoseStall(evidence);
  onStage("market");
  const market = await checkMarket(evidence, diagnosis);
  onStage("synthesize");
  return synthesizeMemo(evidence, diagnosis, market);
}

// Minimal single-consumer async queue. push() hands directly to a waiting
// consumer or buffers; close() ends iteration. Race-free in single-threaded JS
// because the consumer assigns `pending` synchronously before suspending.
function makeQueue() {
  const DONE = Symbol("done");
  const buffer = [];
  let pending = null;
  let closed = false;
  return {
    push(item) {
      if (pending) { const r = pending; pending = null; r(item); }
      else buffer.push(item);
    },
    close() {
      closed = true;
      if (pending) { const r = pending; pending = null; r(DONE); }
    },
    async *[Symbol.asyncIterator]() {
      while (true) {
        if (buffer.length) { yield buffer.shift(); continue; }
        if (closed) return;
        const item = await new Promise((res) => (pending = res));
        if (item === DONE) return;
        yield item;
      }
    },
  };
}

/**
 * Run the full analysis for a username, yielding events:
 *   {type:'candidates', candidates, totalRepos, concurrency, stages}
 *   {type:'progress', repo, stage}          // a stage just started
 *   {type:'memo', memo}                      // a candidate finished
 *   {type:'error', repo, error}
 */
export async function* runPipeline(username, token, overrides = {}) {
  const repos = await fetchUserRepos(username, token);
  const { candidates, rejected } = selectCandidates(repos, overrides);

  yield {
    type: "candidates",
    candidates,
    rejectedCount: rejected.length,
    totalRepos: repos.length,
    concurrency: config.concurrency,
    stages: STAGES,
  };

  const queue = makeQueue();
  const limit = pLimit(config.concurrency);

  const tasks = candidates.map((c) =>
    limit(async () => {
      try {
        const memo = await analyzeCandidate(c, token, (stage) =>
          queue.push({ type: "progress", repo: c.name, stage })
        );
        queue.push({ type: "memo", memo });
      } catch (err) {
        queue.push({ type: "error", repo: c.name, error: err.message });
      }
    })
  );

  Promise.allSettled(tasks).then(() => queue.close());

  for await (const event of queue) {
    yield event;
  }
}
