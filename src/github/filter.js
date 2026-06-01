// Stage 1 — Candidate filtering (cheap, no LLM).
// Select "abandoned but substantive" repos, score, sort, take the top N.

import { config } from "../../config.js";

const MS_PER_MONTH = 1000 * 60 * 60 * 24 * 30.44;

function monthsSince(isoDate) {
  return (Date.now() - new Date(isoDate).getTime()) / MS_PER_MONTH;
}

/**
 * Decide whether a repo is eligible to be a resurrection candidate.
 * Returns { eligible, reasons[] } so rejections are explainable/tunable.
 */
function evaluate(repo, opts) {
  const reasons = [];
  const ageMonths = monthsSince(repo.pushedAt);

  if (ageMonths < opts.abandonedAfterMonths) {
    reasons.push(`active (${ageMonths.toFixed(0)}mo since push)`);
  }
  if (opts.excludeForks && repo.isFork) reasons.push("is a fork");
  if (opts.excludeArchived && repo.isArchived) reasons.push("archived");

  const substantive =
    repo.diskUsageKb >= opts.minSizeKb || repo.description.length > 0;
  if (!substantive) reasons.push("too thin (no description, tiny size)");

  return { eligible: reasons.length === 0, reasons, ageMonths };
}

/**
 * Weak-signal score. External interest (stars/forks) is a positive but is NOT
 * required — forgotten gems are the whole point. Recency-of-abandonment and
 * project substance carry most of the weight.
 */
function score(repo, ageMonths) {
  const interest = Math.log10(1 + repo.stars * 2 + repo.forks * 3);
  const substance = Math.log10(1 + repo.diskUsageKb);
  // Sweet spot: stalled long enough to be "abandoned" but not ancient/irrelevant.
  const staleness = ageMonths <= 48 ? 1.0 : 48 / ageMonths;
  return Number((interest * 2 + substance + staleness).toFixed(3));
}

/**
 * @param {Array} repos - normalized repos from fetchUserRepos.
 * @param {object} [overrides] - partial config.candidates overrides.
 * @returns {{ candidates: Array, rejected: Array }}
 */
export function selectCandidates(repos, overrides = {}) {
  const opts = { ...config.candidates, ...overrides };

  const candidates = [];
  const rejected = [];

  for (const repo of repos) {
    const { eligible, reasons, ageMonths } = evaluate(repo, opts);
    if (eligible) {
      candidates.push({ ...repo, ageMonths, heuristicScore: score(repo, ageMonths) });
    } else {
      rejected.push({ name: repo.name, reasons });
    }
  }

  candidates.sort((a, b) => b.heuristicScore - a.heuristicScore);
  return {
    candidates: candidates.slice(0, opts.maxCandidates),
    allEligible: candidates,
    rejected,
  };
}
