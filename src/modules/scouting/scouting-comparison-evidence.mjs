import { normalizeScoutingText as text } from "./scouting-text-helpers.mjs";

const coreMetrics = ["minutes", "matches", "age"];

// Freeze only what was visible when the report was drafted, not complete provider records.
export function captureComparison(records, metricIds, deps) {
  const ids = metricIds.length ? metricIds : coreMetrics;
  return normalizeComparison({
    benchmark: deps.benchmark,
    players: records.map((record) => ({
      id: deps.id(record), name: deps.name(record), team: deps.team(record), season: deps.season(record),
    })),
    metrics: ids.map((id) => ({
      id, label: deps.metric(id)?.label || id,
      values: records.map((record) => {
        const value = coreMetrics.includes(id) ? deps.fact(record, id) : deps.value(record, id);
        if (!Number.isFinite(value) || (id === "age" && value <= 0)) return "N/A";
        const percentile = metricIds.length ? deps.percentile(record, id) : null;
        return deps.format(value) + (Number.isFinite(percentile) ? " (P" + percentile + ")" : "");
      }),
    })),
    factsOnly: !metricIds.length,
  });
}

export function normalizeComparison(input) {
  if (!Array.isArray(input?.players) || !Array.isArray(input.metrics)) return null;
  const players = input.players.slice(0, 4).map((player) => ({
    id: text(player?.id, 160), name: text(player?.name, 160),
    team: text(player?.team, 160), season: text(player?.season, 80),
  }));
  if (players.length < 2 || players.some((entry) => !entry.id) || new Set(players.map((p) => p.id)).size !== players.length) return null;
  const metrics = input.metrics.slice(0, 12).map((metric) => ({
    id: text(metric?.id, 120), label: text(metric?.label, 120),
    values: players.map((_, i) => text(metric?.values?.[i], 64) || "N/A"),
  })).filter((metric) => metric.id);
  return { players, metrics, factsOnly: input.factsOnly === true, benchmark: text(input.benchmark, 40) };
}

export function renderComparisonEvidence(data, esc) {
  if (!data) return "";
  const { players, metrics } = data;
  return `<details class="scouting-evidence" open>
    <summary>Comparison &middot; ${players.length} players${data.benchmark && !data.factsOnly ? " / " + esc(data.benchmark) : ""}</summary>
    <div role="region" aria-label="Recorded comparison" tabindex="0">
      <table>
        <thead><tr><th scope="col">Metric</th>${players.map((player) =>
          `<th scope="col">${esc(player.name)}<small>${esc([player.team, player.season].filter(Boolean).join(" / "))}</small></th>`
        ).join("")}</tr></thead>
        <tbody>${metrics.map((metric) => `<tr><th scope="row">${esc(metric.label)}</th>${metric.values.map((value) => `<td>${esc(value)}</td>`).join("")}</tr>`).join("")}</tbody>
      </table>
    </div>
  </details>`;
}
