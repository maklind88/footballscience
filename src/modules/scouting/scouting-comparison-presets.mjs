const presetDefinitions = [
  {
    id: "availability",
    label: "Availability",
    terms: ["minutes", "matches"],
  },
  {
    id: "goal-threat",
    label: "Goal threat",
    terms: ["goals per 90", "xg per 90", "shots per 90", "goal conversion"],
  },
  {
    id: "creation",
    label: "Chance creation",
    terms: ["xa per 90", "shot assists", "key passes", "passes to penalty area"],
  },
  {
    id: "progression",
    label: "Progression",
    terms: ["progressive passes", "progressive runs", "final third", "smart passes"],
  },
  {
    id: "defending",
    label: "Defending",
    terms: ["defensive duels won", "interceptions", "aerial duels won", "shots blocked"],
  },
  {
    id: "possession",
    label: "Possession",
    terms: ["accurate passes", "passes per 90", "forward passes", "received passes"],
  },
];

function normalize(value = "") {
  return String(value || "").trim().toLocaleLowerCase();
}

function findMetricId(metricOptions = [], term = "", usedMetricIds = new Set()) {
  const normalizedTerm = normalize(term);
  const exact = metricOptions.find((metric) => {
    const searchText = `${normalize(metric.label)} ${normalize(metric.id)}`;
    return !usedMetricIds.has(metric.id) && searchText === normalizedTerm;
  });
  if (exact) {
    return exact.id;
  }
  return metricOptions.find((metric) => {
    const searchText = `${normalize(metric.label)} ${normalize(metric.id)}`;
    return !usedMetricIds.has(metric.id) && searchText.includes(normalizedTerm);
  })?.id || "";
}

export function createScoutingComparisonMetricPresets(metricOptions = []) {
  return presetDefinitions
    .map((definition) => {
      const usedMetricIds = new Set();
      const metricIds = definition.terms
        .map((term) => findMetricId(metricOptions, term, usedMetricIds))
        .filter((metricId) => {
          if (!metricId || usedMetricIds.has(metricId)) {
            return false;
          }
          usedMetricIds.add(metricId);
          return true;
        })
        .slice(0, 4);
      return { ...definition, metricIds };
    })
    .filter((preset) => preset.metricIds.length >= 2);
}
