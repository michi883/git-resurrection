// Calibration harness: analyze specific owner/repo targets directly (bypassing
// the Stage-1 filter) to confirm the system CAN reach revive/remix verdicts,
// not just leave_buried.
//   node calibrate.mjs karpathy/arxiv-sanity-preserver minimaxir/person-blocker
import "dotenv/config";
import { fetchUserRepos } from "../src/github/client.js";
import { gatherEvidence } from "../src/github/evidence.js";
import { diagnoseStall } from "../src/gemini/diagnose.js";
import { checkMarket } from "../src/gemini/market.js";
import { synthesizeMemo } from "../src/gemini/synthesize.js";

const MS = 1000 * 60 * 60 * 24 * 30.44;
const token = process.env.GITHUB_TOKEN;
const targets = process.argv.slice(2);

for (const target of targets) {
  const [owner, repoName] = target.split("/");
  const repos = await fetchUserRepos(owner, token);
  const repo = repos.find((r) => r.name.toLowerCase() === repoName.toLowerCase());
  if (!repo) {
    console.log(`\n!! ${target}: not found`);
    continue;
  }
  const candidate = { ...repo, ageMonths: (Date.now() - new Date(repo.pushedAt)) / MS };

  console.log(`\n${"═".repeat(60)}\n${target}  (${candidate.ageMonths.toFixed(0)}mo stale, ★${repo.stars})`);
  const ev = await gatherEvidence(candidate, token);
  const dx = await diagnoseStall(ev);
  console.log(`  stall: ${dx.category}`);
  const mk = await checkMarket(ev, dx);
  console.log(`  citations: ${mk.citations.length}, grounded: ${mk.grounded}`);
  const memo = await synthesizeMemo(ev, dx, mk);

  console.log(`\n  VERDICT: ${memo.verdict.toUpperCase()}  (score ${memo.score})`);
  console.log(`  Thesis: ${memo.thesis}`);
  console.log(`  What changed: ${memo.whatChanged}`);
  console.log(`  Smallest plan: ${memo.smallestCrediblePlan}`);
  if (memo._downgraded) console.log(`  [guardrail] ${memo._downgraded}`);
}
