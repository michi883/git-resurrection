// Capture a REAL pipeline run (real GitHub data + real grounded citations) and
// save it as a fixture for instant, quota-free mock/demo replay.
//   node scripts/capture-fixture.mjs [username] [months]
import "dotenv/config";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runPipeline } from "../src/pipeline.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const username = process.argv[2] || "michi883";
const months = Number(process.argv[3] ?? 2);
const token = process.env.GITHUB_TOKEN;

const out = {
  username, abandonedAfterMonths: months,
  capturedAt: new Date().toISOString(),
  totalRepos: 0, concurrency: 3, stages: [], candidates: [], memos: [],
};

console.error(`Capturing real run: @${username} @ ${months}mo …`);
for await (const ev of runPipeline(username, token, { abandonedAfterMonths: months })) {
  if (ev.type === "candidates") {
    out.totalRepos = ev.totalRepos;
    out.concurrency = ev.concurrency;
    out.stages = ev.stages;
    out.candidates = ev.candidates.map((c) => ({
      name: c.name, url: c.url, description: c.description,
      stars: c.stars, primaryLanguage: c.primaryLanguage, ageMonths: Math.round(c.ageMonths),
    }));
    console.error(`  candidates: ${out.candidates.map((c) => c.name).join(", ")}`);
  } else if (ev.type === "memo") {
    out.memos.push(ev.memo);
    console.error(`  ✓ ${ev.memo.repo.name} → ${ev.memo.verdict} (${ev.memo.citations?.length ?? 0} citations)`);
  } else if (ev.type === "error") {
    console.error(`  ✗ ${ev.repo}: ${ev.error}`);
  }
}

const dir = join(__dirname, "..", "fixtures");
mkdirSync(dir, { recursive: true });
const file = join(dir, `${username}-${months}mo.json`);
writeFileSync(file, JSON.stringify(out, null, 2));
console.error(`\nSaved ${out.memos.length} memos → fixtures/${username}-${months}mo.json`);
