// Keep submitted 1–5 values on their original scale. Imported scores remain separate.
export function individualSessionLoad(rating, minutes) {
  return Number.isInteger(rating) && rating >= 1 && rating <= 10 && Number.isFinite(minutes) && minutes > 0
    ? minutes * rating
    : null;
}

export function staffComparison(activity, checkins, participation) {
  if (!participation) return null;
  const minutes = new Map();
  for (const row of participation.rows) {
    if (row.activityId !== activity.id || row.date !== activity.date) continue;
    minutes.set(row.playerId, minutes.has(row.playerId) || !Number.isFinite(row.minutes) ||
      row.minutes < 0 || row.minutes > 1440 ? null : row.minutes);
  }
  const rpe = new Map((checkins?.rpe || []).filter((r) => r.activityId === activity.id).map((r) => [r.playerId, r.rating]));
  const wellness = new Map(),
    scores = new Map();
  for (const row of checkins?.wellness || []) {
    if (row.date !== activity.date) continue;
    const target = row.source === "player" ? wellness : scores;
    // More than one report from the same source needs a source review.
    target.set(row.playerId, target.has(row.playerId) ? null : row);
  }
  function read(id) {
    const reported = wellness.get(id);
    const values = { minutes: minutes.get(id), rpe: rpe.get(id), wellness: scores.get(id)?.score };
    values.srpe = individualSessionLoad(values.rpe, values.minutes);
    for (const field of ["fatigue", "soreness", "sleepQuality", "stress"]) {
      const match = /^([1-5]) \/ 5$/.exec(reported?.[field]);
      if (match) values[field] = Number(match[1]);
    }
    return values;
  }
  const display = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
  const measures = [
    ["Participation", "min", "minutes"],
    ["RPE", "/ 10", "rpe"],
    ["Session RPE", "AU", "srpe"],
    ["Imported wellness", "/ 100", "wellness"],
    ["Sleep quality", "/ 5", "sleepQuality"],
    ["Fatigue", "/ 5", "fatigue"],
    ["Soreness", "/ 5", "soreness"],
    ["Stress", "/ 5", "stress"],
  ].map(([label, unit, key]) => ({ label, unit, scale: 1, display, read: (record) => record?.[key] }));
  const note =
    participation.phase === "error"
      ? "Participation unavailable."
      : participation.phase === "loading"
        ? "Loading minutes…"
        : "Participation uses staff records. Session RPE uses reported effort × actual minutes.";
  return {
    read,
    measures,
    note:
      note +
      (checkins?.phase === "ready" ? " Daily wellness stays on its source scale." : " Check-ins unavailable or loading."),
  };
}
