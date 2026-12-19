import { normalizeMediaAngle, normalizeMediaAngleSet } from "../domain/mediaAngle.model.js";

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function rawAngleTime(matchTimeMs, angle) {
  const matchMs = Math.max(0, finiteNumber(matchTimeMs));
  const driftScale = 1 + (angle.driftPpm / 1_000_000);
  return Math.round((matchMs * driftScale) + angle.syncOffsetMs);
}

export function matchTimeToAngleTime(matchTimeMs = 0, angleValue = {}) {
  return Math.max(0, rawAngleTime(matchTimeMs, normalizeMediaAngle(angleValue)));
}

export function angleCoversMatchTime(matchTimeMs, angleValue) {
  const angle = normalizeMediaAngle(angleValue);
  const time = rawAngleTime(matchTimeMs, angle);
  return time >= 0 && (!angle.durationMs || time <= angle.durationMs);
}

export function angleTimeToMatchTime(angleTimeMs = 0, angleValue = {}) {
  const angle = normalizeMediaAngle(angleValue);
  const angleMs = Math.max(0, finiteNumber(angleTimeMs));
  const driftScale = 1 + (angle.driftPpm / 1_000_000);
  return Math.max(0, Math.round((angleMs - angle.syncOffsetMs) / driftScale));
}

export function synchronizedAnglePositions(matchTimeMs = 0, angleValues = []) {
  return normalizeMediaAngleSet(angleValues).map((angle) => ({
    angle,
    timeMs: matchTimeToAngleTime(matchTimeMs, angle),
    inRange: angleCoversMatchTime(matchTimeMs, angle),
  }));
}

export function syncErrorMs(referenceMatchTimeMs = 0, angleTimeMs = 0, angleValue = {}) {
  return Math.round(angleTimeToMatchTime(angleTimeMs, angleValue) - finiteNumber(referenceMatchTimeMs));
}

export function syncFromMarks(first, second) {
  if (![first?.sessionMs, first?.cameraMs, second?.sessionMs, second?.cameraMs]
    .every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error("Choose two points inside the recording.");
  const span = second.sessionMs - first.sessionMs;
  if (Math.abs(span) < 10000) throw new Error("Choose points at least 10 seconds apart.");
  const gain = second.cameraMs - first.cameraMs - span;
  const driftPpm = Math.round((gain * 1e7) / span) / 10;
  const syncOffsetMs = Math.round(first.cameraMs - first.sessionMs * (1 + driftPpm / 1e6));
  if (Math.abs(gain / span) > .01 || Math.abs(syncOffsetMs) > 21600000) {
    throw new Error("These points do not match. Check both camera times.");
  }
  return { driftPpm, syncOffsetMs };
}

export function relativePlaybackRate(rate, main, secondary) {
  const scale = angle => 1 + (angle?.driftPpm || 0) / 1e6;
  return Math.min(4, Math.max(.25, (rate || 1) * scale(secondary) / scale(main)));
}

// Small errors can be corrected without flushing the decoder. Paused frames
// and large jumps still need a seek rather than a slow catch-up.
export function secondaryClock(rate, errorSeconds, playing) {
  const error = Math.abs(errorSeconds);
  const seek = error > (playing ? .12 : .015);
  if (seek || !playing || error <= .025) return { rate, seek };
  const adjustment = Math.max(-.05, Math.min(.05, errorSeconds));
  return { rate: Math.max(.25, Math.min(4, rate + adjustment)), seek };
}

export function correctedAngleSync(angleValue = {}, referenceMatchTimeMs = 0, observedAngleTimeMs = 0) {
  const angle = normalizeMediaAngle(angleValue);
  return {
    ...angle,
    syncOffsetMs: Math.round(finiteNumber(observedAngleTimeMs) - finiteNumber(referenceMatchTimeMs) * (1 + angle.driftPpm / 1e6)),
    syncConfidence: Math.max(angle.syncConfidence, 0.8),
  };
}
