const modeKeys = Object.freeze({
  position: "p",
  "league-position": "l",
  "season-position": "s",
  "league-season-position": "ls",
  "age-position": "a",
  all: "g",
});

export function readScoutingVersionedBenchmark(trace, metricId, mode) {
  if (!trace?.versionedBenchmarks) return null;
  const ranks = trace.spiderSeasonMode === "all-seasons-average"
    ? trace.versionedAverageBenchmarks || {}
    : trace.versionedBenchmarks;
  const entry = Object.hasOwn(ranks, metricId) ? ranks[metricId]?.[modeKeys[mode]] : null;
  const [sample = 0, rank = null] = Array.isArray(entry) ? entry : [];
  return { sample, rank: Number.isFinite(rank) ? rank : null };
}
