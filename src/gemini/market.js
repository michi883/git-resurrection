// Stage 4 — Market reality check (LLM + Google Search grounding).
// The "does the stall reason still matter?" test, and the source of citations.

import { generateGrounded, generateJson } from "./client.js";
import { renderPrompt } from "./prompts.js";

/**
 * @param {object} evidence - candidate enriched with evidence.
 * @param {StallDiagnosis} diagnosis
 * @returns {MarketCheck} { text, citations[], reasonStillApplies }
 */
export async function checkMarket(evidence, diagnosis) {
  const prompt = renderPrompt("market.v1.md", {
    name: evidence.name,
    description: evidence.description || "(none)",
    conceptSummary: diagnosis.conceptSummary,
    stallReason: diagnosis.primaryReason,
    stallCategory: diagnosis.category,
    ageMonths: evidence.ageMonths.toFixed(0),
    pushedAt: evidence.pushedAt,
  });

  let text, citations, grounded;
  try {
    ({ text, citations } = await generateGrounded({ prompt }));
    grounded = true;
  } catch (err) {
    // Grounding unavailable (e.g. quota/billing). Fall back to an UNGROUNDED
    // analysis so the pipeline still runs — but with zero citations, which the
    // Stage 5 guardrail will (correctly) convert into a leave_buried verdict.
    // This keeps the "no citation, no revive" thesis intact while degraded.
    console.error(`  [market] grounding unavailable, falling back ungrounded: ${err.message.split("\n")[0]}`);
    const out = await generateJson({
      prompt:
        prompt +
        "\n\n(NOTE: live search is unavailable. Answer from general knowledge, " +
        "be explicit about uncertainty, and provide NO citations.) Return JSON " +
        '{"analysis": string}.',
      schema: { type: "object", properties: { analysis: { type: "string" } }, required: ["analysis"] },
    });
    text = out.analysis;
    citations = [];
    grounded = false;
  }

  // Heuristic read of the model's explicit judgment line. The authoritative
  // verdict is still decided in Stage 5; this is a structured convenience flag.
  const reasonStillApplies = !/still\s+appl(y|ies)\b[^.]*\b(false|no longer|has changed|may no longer)/i.test(
    text
  ) && !/no longer appl/i.test(text);

  return { text, citations, reasonStillApplies, grounded };
}
