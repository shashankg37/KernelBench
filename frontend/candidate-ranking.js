function measuredSpeedup(candidate) {
  if (!candidate.gate?.passed || candidate.evaluations?.at(-1)?.status !== 'passed') return null;
  const speeds = (candidate.evaluations.at(-1).results ?? []).map(item => item.speedup)
    .filter(Number.isFinite).sort((a, b) => a - b);
  if (!speeds.length) return null;
  const mid = Math.floor(speeds.length / 2);
  return speeds.length % 2 ? speeds[mid] : (speeds[mid - 1] + speeds[mid]) / 2;
}

export function rankCandidates(candidates) {
  const verified = candidates.filter(candidate => measuredSpeedup(candidate) !== null);
  // Scores are comparable only when the entire passing pool has a current ranking.
  const useScores = verified.length > 0 && verified.every(candidate => Number.isFinite(candidate.sys1?.rank_score));
  return [...candidates].sort((left, right) => {
    const a = measuredSpeedup(left), b = measuredSpeedup(right);
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    if (useScores) {
      const difference = right.sys1.rank_score - left.sys1.rank_score;
      if (difference) return difference;
    }
    return b - a;
  });
}
