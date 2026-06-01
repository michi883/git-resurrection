// Mock pipeline: replays a captured fixture (real GitHub data + real grounded
// citations) with snappy synthetic progress, so the demo is instant and makes
// zero GitHub/Gemini calls. Mirrors the runPipeline event shape exactly.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(__dirname, "..", "fixtures", "michi883-2mo.json");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function fixtureExists() {
  try { readFileSync(FIXTURE); return true; } catch { return false; }
}

/**
 * Replay the fixture as an async generator of pipeline events. Candidates are
 * processed in concurrency-sized waves, each stepping through the stages with
 * short delays so the per-repo pip animation plays naturally (~5–8s total).
 */
export async function* mockPipeline() {
  const fx = JSON.parse(readFileSync(FIXTURE, "utf8"));
  const stages = fx.stages?.length ? fx.stages : ["evidence", "diagnose", "market", "synthesize"];

  yield {
    type: "candidates",
    candidates: fx.candidates,
    totalRepos: fx.totalRepos,
    concurrency: fx.concurrency,
    stages,
  };

  const memoByRepo = new Map(fx.memos.map((m) => [m.repo.name, m]));
  const conc = fx.concurrency || 3;

  for (let i = 0; i < fx.candidates.length; i += conc) {
    const wave = fx.candidates.slice(i, i + conc);
    for (const stage of stages) {
      for (const c of wave) yield { type: "progress", repo: c.name, stage };
      await sleep(stage === "market" ? 650 : 300); // search "feels" slower, like the real thing
    }
    for (const c of wave) {
      const memo = memoByRepo.get(c.name);
      if (memo) yield { type: "memo", memo };
      else yield { type: "error", repo: c.name, error: "missing in fixture" };
    }
  }
}
