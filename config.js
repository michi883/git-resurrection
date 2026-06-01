// Central, tunable configuration for the Git Resurrection pipeline.
// Everything that controls cost, latency, and calibration lives here.

export const config = {
  // --- Gemini models (verified against ai.google.dev on 2026-06-01) ---
  // Workhorse for per-repo analysis: cheap, fast, supports googleSearch grounding.
  models: {
    flash: "gemini-3.5-flash",
    // Higher-reasoning model for final memo synthesis where quality matters most.
    pro: "gemini-3.1-pro-preview",
  },

  // --- Stage 1: candidate filtering heuristics (all tunable) ---
  candidates: {
    // A repo counts as "abandoned" if its last push is older than this.
    abandonedAfterMonths: 12,
    // Exclude forks by default (not the user's own substantive work).
    excludeForks: true,
    // Archived repos were arguably *deliberately* closed; exclude by default.
    excludeArchived: true,
    // Require some substance: a description, a README, or non-trivial size (KB).
    minSizeKb: 50,
    // Hard cap on how many candidates flow into the expensive LLM stages.
    maxCandidates: 6,
  },

  // --- Concurrency for the expensive per-candidate LLM stages ---
  concurrency: 3,

  // Bump this when prompts/scoring change so the cache (Phase 3) invalidates.
  analysisVersion: "v1",
};
