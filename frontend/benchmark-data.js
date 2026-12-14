// Only latest, fully verified evaluations contribute to visual comparisons.
export function benchmarkSeries(candidates) {
  return candidates.flatMap((candidate, index) => {
    const latest = candidate.evaluations?.at(-1);
    if (latest?.status !== 'passed') return [];
    const results = (latest.results ?? []).filter(row => row.passed &&
      Number.isFinite(row.baseline?.median_ms) && row.baseline.median_ms > 0 &&
      Number.isFinite(row.candidate?.median_ms) && row.candidate.median_ms > 0 &&
      Number.isFinite(row.speedup) && row.speedup > 0);
    if (!results.length) return [];
    const roundIndex = candidates.slice(0, index).filter(item => item.round_index === candidate.round_index).length;
    const candidateLabel = roundIndex < 26 ? String.fromCharCode(65 + roundIndex) : String(roundIndex + 1);
    return [{ id: candidate.candidate_id, key: `candidate${index}`, label: `Round ${candidate.round_index + 1} · Candidate ${candidateLabel}`, shortLabel: `Candidate ${candidateLabel}`, round: candidate.round_index,
      color: ['#62de61', '#38bdf8', '#f5ad32', '#a78bfa', '#f472a5'][roundIndex % 5], results }];
  });
}
export const shapeKey = row => JSON.stringify(row.shape) + ':' + (row.seed ?? 0);
export const shapeLabel = row => row.shape.join(' × ') + ((row.seed ?? 0) ? ` (seed ${row.seed})` : '');
export function comparisonPoints(series) {
  const cases = new Map();
  for (const item of series) for (const row of item.results) cases.set(shapeKey(row), row);
  const ordered = [...cases.values()].sort((a, b) => a.shape.reduce((x, y) => x * y, 1) - b.shape.reduce((x, y) => x * y, 1) || shapeKey(a).localeCompare(shapeKey(b)));
  return ordered.map((row, index) => {
    // The chart uses a time scale internally; these ordinal positions are displayed only as tensor shapes.
    const point = { date: new Date(Date.UTC(2000, 0, index + 1)), label: shapeLabel(row), baseline: 1 };
    for (const item of series) point[item.key] = item.results.find(result => shapeKey(result) === shapeKey(row))?.speedup ?? null;
    return point;
  });
}
