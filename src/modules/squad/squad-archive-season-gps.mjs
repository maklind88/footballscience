import { loadMetrics } from "../performance/performance-load-plan.mjs";

export const seasonGpsMetrics = [
  ...loadMetrics,
  { key: "maxSpeed", name: "Max speed", unit: "km/h", scale: 1 },
  { key: "hml", name: "HML distance", unit: "m", scale: 1 },
  { key: "gpsMinutes", name: "GPS time", unit: "min", scale: 1 },
];

const dayMs = 86_400_000;
const maxGpsRangeDays = 366;
const utcDay = (value) => Date.parse(`${value}T00:00:00Z`);
const isoDay = (value) => new Date(value).toISOString().slice(0, 10);

// The range endpoint returns averages across players. An archive query contains
// exactly one player, so each metric is already that player's total or maximum.
export async function readSquadArchiveSeasonGps(api, { from, through }, playerId, signal) {
  const last = utcDay(through);
  const totals = {};
  let sessions = 0;
  for (let start = utcDay(from); start <= last; start += maxGpsRangeDays * dayMs) {
    signal.throwIfAborted();
    const end = Math.min(start + (maxGpsRangeDays - 1) * dayMs, last);
    const result = await api.readArchivedGpsRange(isoDay(start), isoDay(end), playerId, signal);
    if (result.status === "not-connected") return { status: "not-connected" };
    sessions += result.all.activities;
    for (const { key } of seasonGpsMetrics) {
      const value = result.all.metrics[key]?.average;
      if (!Number.isFinite(value)) continue;
      totals[key] = key === "maxSpeed" ? Math.max(totals[key] ?? value, value) : (totals[key] ?? 0) + value;
    }
  }
  return { status: "ready", sessions, totals };
}
