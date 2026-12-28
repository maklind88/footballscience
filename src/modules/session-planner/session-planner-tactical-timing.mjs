export const tacticalFrameDurationMs = 1500;

const validId = value => typeof value === "string" && value.trim().length > 0;

// Timing belongs to a pair of frames. Inserting or deleting a frame must never
// apply the old pass to a different destination.
export function normalizeTacticalTiming(value) {
  if (!validId(value?.nextFrameId)) return;
  const { nextFrameId, durationMs } = value;
  if (!Number.isInteger(durationMs) || durationMs < 100 || durationMs > 60000) return;
  const timing = { nextFrameId, durationMs };
  if (!Array.isArray(value.flights)) return timing;
  const flights = [];
  const seen = new Set();
  for (const flight of value.flights) {
    const { ballId, releaseMs, arrivalMs, fromId, toId, passId } = flight ?? {};
    if (!validId(ballId) || seen.has(ballId)) continue;
    if (!Number.isInteger(releaseMs) || !Number.isInteger(arrivalMs)
      || releaseMs < 0 || arrivalMs > durationMs || arrivalMs <= releaseMs) continue;
    if ((releaseMs && !validId(fromId)) || (arrivalMs < durationMs && !validId(toId))) continue;
    seen.add(ballId);
    flights.push({ ballId, releaseMs, arrivalMs,
      ...(validId(passId) ? { passId } : {}),
      ...(releaseMs ? { fromId } : {}), ...(arrivalMs < durationMs ? { toId } : {}) });
  }
  if (flights.length) timing.flights = flights;
  return timing;
}

export function createTacticalTimeline(frames) {
  let duration = 0;
  const segments = frames.map((frame, index) => {
    const timing = normalizeTacticalTiming(frame.timing);
    const active = timing && timing.nextFrameId === frames[index + 1]?.id;
    const durationMs = active ? timing.durationMs : tacticalFrameDurationMs;
    const start = duration;
    if (index + 1 < frames.length) duration += durationMs;
    return { start, durationMs, flights: active ? timing.flights : undefined };
  });
  return { segments, duration };
}

export function getTacticalPlaybackPosition(frames, elapsed, timeline = createTacticalTimeline(frames)) {
  const { segments, duration } = timeline;
  const time = Math.max(0, Math.min(duration, elapsed));
  const index = Math.max(0, segments.findLastIndex(segment => segment.start <= time));
  const progress = segments.length ? (time - segments[index].start) / segments[index].durationMs : 0;
  return { index, nextIndex: Math.min(Math.max(0, frames.length - 1), index + 1), progress, duration, time };
}

function point(element, offset) {
  return { left: element.x + "%", top: element.y + "%", offset };
}

// Preserve the ball's offset from the moving foot up to release and again
// from reception. Only the interval between the two contacts is free flight.
function contact(ball, id, offset, atStart, origins, destinations) {
  const start = origins.get(id);
  const end = destinations.get(id);
  if (!start || !end || start.type !== end.type || start.type === "ball") return;
  const delta = atStart ? offset : offset - 1;
  const x = Number(ball.x) + (end.x - start.x) * delta;
  const y = Number(ball.y) + (end.y - start.y) * delta;
  if (x >= 0 && x <= 100 && y >= 0 && y <= 100) return point({ x, y }, offset);
}

export function tacticalMotionKeyframes(first, next, segment, origins, destinations) {
  const linear = [point(first, 0), point(next, 1)];
  const flight = first.type === "ball" && segment.flights?.find(item => item.ballId === first.id);
  if (!flight) return linear;
  const { releaseMs, arrivalMs, fromId, toId } = flight;
  const points = [linear[0]];
  if (releaseMs > 0) {
    const release = contact(first, fromId, releaseMs / segment.durationMs, true, origins, destinations);
    if (!release) return linear;
    points.push(release);
  }
  if (arrivalMs < segment.durationMs) {
    const arrival = contact(next, toId, arrivalMs / segment.durationMs, false, origins, destinations);
    if (!arrival) return linear;
    points.push(arrival);
  }
  return [...points, linear[1]];
}
