// Stage 5 — Verdict & memo synthesis (LLM, Pro model, structured JSON).
// Enforces the §2 thesis, including the belt-and-suspenders guardrail:
// a "revive" with no citations is downgraded.

import { generateJson } from "./client.js";
import { renderPrompt } from "./prompts.js";
import { config } from "../../config.js";

const VERDICTS = ["revive", "remix", "leave_buried"];

const CONVICTIONS = ["high", "medium", "low"];

const schema = {
  type: "object",
  properties: {
    thesis: { type: "string" },
    whyFailed: { type: "string" },
    whatChanged: { type: "string" },
    opportunityStillRelevant: { type: "boolean" },
    smallestCrediblePlan: { type: "string" },
    risks: { type: "array", items: { type: "string" } },
    verdict: { type: "string", enum: VERDICTS },
    score: { type: "number" },
    // Three-stage "resurrection committee" framing.
    unicornTake: { type: "string" },
    gtmTake: { type: "string" },
    competitors: { type: "array", items: { type: "string" } },
    conviction: { type: "string", enum: CONVICTIONS },
    verdictQuote: { type: "string" },
  },
  required: [
    "thesis",
    "whyFailed",
    "whatChanged",
    "opportunityStillRelevant",
    "smallestCrediblePlan",
    "risks",
    "verdict",
    "score",
    "unicornTake",
    "gtmTake",
    "competitors",
    "conviction",
    "verdictQuote",
  ],
};

function citationsToText(citations) {
  if (!citations?.length) return "  (NONE — a revive/remix verdict is not permitted.)";
  return citations.map((c, i) => `  [${i + 1}] ${c.title} — ${c.uri}`).join("\n");
}

/** @returns {ResurrectionMemo} */
export async function synthesizeMemo(evidence, diagnosis, market) {
  const prompt = renderPrompt("synthesize.v1.md", {
    name: evidence.name,
    description: evidence.description || "(none)",
    stallReason: diagnosis.primaryReason,
    stallCategory: diagnosis.category,
    confidence: diagnosis.confidence.toFixed(2),
    marketText: market.text,
    citations: citationsToText(market.citations),
  });

  const memo = await generateJson({ model: config.models.pro, prompt, schema });

  // §2 non-negotiable #2, enforced in code: no citation => no strong claim.
  if (memo.verdict !== "leave_buried" && (!market.citations || market.citations.length === 0)) {
    memo.verdict = "leave_buried";
    memo.opportunityStillRelevant = false;
    memo.score = Math.min(memo.score, 39);
    memo._downgraded = "Forced to leave_buried: no citation backs the revival claim.";
  }

  return {
    repo: { name: evidence.name, url: evidence.url },
    ...memo,
    citations: market.citations,
    stall: { reason: diagnosis.primaryReason, category: diagnosis.category },
  };
}
