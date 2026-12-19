function timing(clip) {
  const start = clip.startMs ?? clip.start_ms;
  const end = clip.endMs ?? clip.end_ms;
  if (start == null || start === "" || end == null || !Number.isFinite(Number(start))
    || !Number.isFinite(Number(end)) || Number(start) < 0 || Number(end) <= Number(start)) return null;
  return [Number(start), Number(end)];
}

function momentKey(clip, video) {
  const metadata = clip.metadata || {};
  const key = String(metadata.momentKey || metadata.moment_key || clip.momentKey || clip.moment_key || "").trim();
  const owner = metadata.ownerId || metadata.owner_id || clip.ownerId || clip.owner_id || clip.created_by;
  // FS Player scopes its two-second buckets to a coach for editing, not for counting.
  const prefix = video + ":" + owner + ":";
  const suffix = key.slice(prefix.length);
  if (video && owner && key.startsWith(prefix) && /^(?:.+:)?\d+$/.test(suffix)) {
    return video + ":" + suffix;
  }
  return key;
}

function coveredMs(intervals) {
  let total = 0;
  let cursor = 0;
  for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, end - Math.max(start, cursor));
    cursor = Math.max(cursor, end);
  }
  return total;
}

function outcomeOf(tags) {
  const positive = tags.some(tag => tag.outcome === "Positive");
  const development = tags.some(tag => tag.outcome === "Development");
  if (positive && development) return "Mixed";
  return positive ? "Positive" : development ? "Development" : "Neutral";
}

export function clipSituations(clips = []) {
  const groups = new Map();
  const keyedIntervals = new Map();
  const entries = new Map();
  for (const clip of clips) {
    if (!clip.id || entries.has(clip.id)) continue;
    const video = clip.videoId || clip.video_id;
    const match = clip.matchId || clip.match_id;
    const exercise = clip.metadata?.trainingExercise || {};
    const source = JSON.stringify([clip.organizationId || clip.organization_id, clip.teamId || clip.team_id,
      match, video, String(clip.period || "Uncoded"), video || match ? null : clip.id]);
    const scope = [source, exercise.id || "", exercise.pitch || ""];
    const key = momentKey(clip, video);
    const interval = timing(clip);
    const span = JSON.stringify([...scope, interval || clip.id]);
    const identity = key && JSON.stringify([...scope, key]);
    if (identity && interval) {
      if (!keyedIntervals.has(span)) keyedIntervals.set(span, identity);
      else if (keyedIntervals.get(span) !== identity) keyedIntervals.set(span, null);
    }
    entries.set(clip.id, { clip, source, scope: JSON.stringify(scope), interval, span, identity });
  }
  // Legacy tags may join an exact interval only when it identifies a single moment.
  for (const entry of entries.values()) {
    const { clip, source, interval } = entry;
    const parent = entries.get(clip.metadata?.observationOf);
    const { identity, span } = parent && parent.scope === entry.scope ? parent : entry;
    const id = identity || keyedIntervals.get(span) || span;
    if (!groups.has(id)) groups.set(id, { source, tags: [], intervals: [] });
    const group = groups.get(id);
    group.tags.push(clip);
    if (interval) group.intervals.push(interval);
  }
  return Array.from(groups.values(), group => ({
    ...group, outcome: outcomeOf(group.tags), durationMs: coveredMs(group.intervals),
  }));
}

export function situationStats(situations) {
  const sources = new Map();
  let tagCount = 0;
  let combinedMs = 0;
  for (const situation of situations) {
    tagCount += situation.tags.length;
    combinedMs += situation.durationMs;
    if (!sources.has(situation.source)) sources.set(situation.source, []);
    for (const interval of situation.intervals) sources.get(situation.source).push(interval);
  }
  let durationMs = 0;
  for (const intervals of sources.values()) durationMs += coveredMs(intervals);
  return { situationCount: situations.length, tagCount, durationMs,
    averageDurationMs: situations.length ? combinedMs / situations.length : 0 };
}
