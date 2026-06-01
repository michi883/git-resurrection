// Stage 6 (ranking) — order memos across the candidate set.
// Highest resurrection-worthiness first; leave_buried sinks to the bottom.

const VERDICT_RANK = { revive: 0, remix: 1, leave_buried: 2 };

export function rankMemos(memos) {
  return [...memos].sort((a, b) => {
    // Primary: verdict class (revive > remix > leave_buried).
    const v = VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict];
    if (v !== 0) return v;
    // Secondary: score within the same verdict.
    return b.score - a.score;
  });
}
