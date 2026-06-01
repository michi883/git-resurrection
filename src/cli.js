// Phase 1 CLI entrypoint.
//   node src/cli.js <username> [--candidates-only]
// Runs the full pipeline locally and prints a ranked memo report.

import "dotenv/config";
import { runPipeline } from "./pipeline.js";
import { selectCandidates } from "./github/filter.js";
import { fetchUserRepos } from "./github/client.js";
import { rankMemos } from "./rank.js";

function parseArgs(argv) {
  const args = argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith("--")));
  const username = args.find((a) => !a.startsWith("--"));
  return { username, candidatesOnly: flags.has("--candidates-only") };
}

const VERDICT_LABEL = {
  revive: "🟢 REVIVE",
  remix: "🟡 REMIX",
  leave_buried: "⚪ LEAVE BURIED",
};

function printMemo(m) {
  console.log(`\n${"─".repeat(60)}`);
  console.log(`${VERDICT_LABEL[m.verdict]}  ·  ${m.repo.name}  ·  score ${m.score}`);
  console.log(m.repo.url);
  console.log(`\n  ${m.thesis}`);
  console.log(`\n  Why it failed: ${m.whyFailed}`);
  console.log(`  What changed:  ${m.whatChanged}`);
  console.log(`  Smallest plan: ${m.smallestCrediblePlan}`);
  if (m.risks?.length) console.log(`  Risks: ${m.risks.join("; ")}`);
  if (m._downgraded) console.log(`  [guardrail] ${m._downgraded}`);
  if (m.citations?.length) {
    console.log(`  Citations (${m.citations.length}):`);
    for (const c of m.citations.slice(0, 5)) console.log(`    • ${c.title} — ${c.uri}`);
  }
}

async function main() {
  const { username, candidatesOnly } = parseArgs(process.argv);
  if (!username) {
    console.error("usage: node src/cli.js <github-username> [--candidates-only]");
    process.exit(1);
  }
  const token = process.env.GITHUB_TOKEN;

  if (candidatesOnly) {
    console.error(`\nFetching repos for @${username} …`);
    const repos = await fetchUserRepos(username, token);
    const { candidates, allEligible, rejected } = selectCandidates(repos);
    console.error(
      `  ${repos.length} repos · ${allEligible.length} eligible · top ${candidates.length} · ${rejected.length} rejected\n`
    );
    for (const c of candidates) {
      console.log(`  [${c.heuristicScore.toFixed(2)}] ${c.name}  ★${c.stars} ⑂${c.forks}  ${c.ageMonths.toFixed(0)}mo  — ${c.description || ""}`);
    }
    return;
  }

  console.error(`\nAnalyzing @${username} … (this calls Gemini per candidate)\n`);
  const memos = [];
  for await (const ev of runPipeline(username, token)) {
    if (ev.type === "candidates") {
      console.error(`  ${ev.totalRepos} repos → ${ev.candidates.length} candidates: ${ev.candidates.map((c) => c.name).join(", ")}\n`);
    } else if (ev.type === "memo") {
      console.error(`  ✓ ${ev.memo.repo.name} → ${ev.memo.verdict}`);
      memos.push(ev.memo);
    } else if (ev.type === "error") {
      console.error(`  ✗ ${ev.repo}: ${ev.error}`);
    }
  }

  console.log(`\n${"═".repeat(60)}\n  RANKED RESURRECTION MEMOS — @${username}\n${"═".repeat(60)}`);
  for (const m of rankMemos(memos)) printMemo(m);
  console.log();
}

main().catch((err) => {
  console.error("\nFATAL:", err.message);
  process.exit(1);
});
