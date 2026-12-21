export const halfNames = ["1st half", "2nd half"];
export const extraTimeNames = ["Extra time 1", "Extra time 2"];
const minute = 60000;
export const regulationEndMs = 105 * minute;

export function recordingLimit(state) {
  const limits = [state.video?.duration_ms, state.video?.durationMs, state.videoRef?.durationMs]
    .map(Number).filter(ms => Number.isFinite(ms) && ms > 0);
  return limits.length ? Math.min(...limits) : 86400000;
}

// The suggested periods are scoped to this video. Materialise IDs only on
// the first explicit save, never just because a coach opened the match.
export function matchSetupFor(state, saved) {
  if (saved?.exercises?.length || saved?.halvesConfigured) return saved;
  const limit = Math.floor(recordingLimit(state) / 1000) * 1000;
  const exercises = halfNames.map((name, index) => ({
    id: `default-half-${index}`, name, pitch: "Match",
    startMs: index * 60 * minute, endMs: Math.min((index * 60 + 45) * minute, limit),
  })).filter(period => period.startMs < period.endMs);
  return { revision: 0, groups: [], ...saved, exercises };
}

export function matchSetupForSave(setup) {
  return {
    groups: setup.groups,
    substitutions: setup.substitutions,
    halvesConfigured: true,
    exercises: setup.exercises.map(period => period.id.startsWith("default-half-")
      ? { ...period, id: crypto.randomUUID() } : period),
  };
}
