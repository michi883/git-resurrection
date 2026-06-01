// Stage 3 — Stall diagnosis (LLM, structured JSON, no search).

import { generateJson } from "./client.js";
import { renderPrompt } from "./prompts.js";

const STALL_CATEGORIES = [
  "lost_interest",
  "technical_dead_end",
  "no_market",
  "superseded",
  "blocked_hard_problem",
  "finished_purpose",
];

const schema = {
  type: "object",
  properties: {
    primaryReason: { type: "string" },
    category: { type: "string", enum: STALL_CATEGORIES },
    confidence: { type: "number" },
    conceptSummary: { type: "string" },
    evidence: { type: "array", items: { type: "string" } },
  },
  required: ["primaryReason", "category", "confidence", "conceptSummary", "evidence"],
};

function manifestsToText(manifests) {
  const names = Object.keys(manifests || {});
  if (!names.length) return "  (none found)";
  return names.map((n) => `  - ${n}`).join("\n");
}

/** @returns {StallDiagnosis} { primaryReason, category, confidence, conceptSummary, evidence[] } */
export async function diagnoseStall(evidence) {
  const prompt = renderPrompt("diagnose.v1.md", {
    name: evidence.name,
    description: evidence.description || "(none)",
    primaryLanguage: evidence.primaryLanguage || "unknown",
    stars: evidence.stars,
    forks: evidence.forks,
    createdAt: evidence.createdAt,
    pushedAt: evidence.pushedAt,
    ageMonths: evidence.ageMonths.toFixed(0),
    fileTree: (evidence.fileTree || []).map((f) => f.name).join(", ") || "(empty)",
    manifests: manifestsToText(evidence.manifests),
    readme: evidence.readme || "(no README)",
  });
  return generateJson({ prompt, schema });
}
