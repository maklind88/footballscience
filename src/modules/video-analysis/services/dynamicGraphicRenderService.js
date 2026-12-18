import { normalizeDynamicGraphic } from "../domain/dynamicGraphic.model.js";
import { normalizeObjectTrack } from "../domain/tracking.model.js";
import { pitchDistance, projectTrackToPitch } from "./spatialAnalysisService.js";
import { trackingAnchorAt } from "./trackingGeometryService.js";

function rounded(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(Number(value || 0) * factor) / factor;
}

function tracksById(tracks = []) {
  return new Map(tracks.map((track) => {
    const normalized = normalizeObjectTrack(track);
    return [normalized.id, normalized];
  }));
}

function convexHull(points = []) {
  const sorted = points.slice().sort((first, second) => first.x - second.x || first.y - second.y);
  if (sorted.length < 3) return sorted;
  const cross = (origin, first, second) => (
    ((first.x - origin.x) * (second.y - origin.y)) - ((first.y - origin.y) * (second.x - origin.x))
  );
  const lower = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper = [];
  for (const point of sorted.slice().reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), point) <= 0) upper.pop();
    upper.push(point);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function trailPoints(track = {}, atMs = 0, durationMs = 2000, options = {}) {
  const points = [];
  const startMs = Math.max(track.startMs || 0, atMs - durationMs);
  const stepMs = Math.max(40, Math.round(Number(options.stepMs) || 120));
  for (let sampleMs = atMs; sampleMs >= startMs; sampleMs -= stepMs) {
    const anchor = trackingAnchorAt(track, sampleMs, "ground", options);
    if (!anchor) break;
    points.push(anchor);
  }
  return points.reverse();
}

export function resolveDynamicGraphic(graphicValue = {}, trackValues = [], atMs = 0, options = {}) {
  const graphic = normalizeDynamicGraphic(graphicValue);
  const targetMs = Math.max(0, Math.round(Number(atMs) || 0));
  if (graphic.hidden || graphic.status !== "active" || targetMs < graphic.startMs || targetMs > graphic.endMs) return null;
  const trackMap = tracksById(trackValues);
  const bindings = graphic.bindings.map((binding) => ({ ...binding, track: trackMap.get(binding.trackId) }));
  const anchors = bindings.map((binding) => trackingAnchorAt(
    binding.track,
    targetMs,
    binding.anchor,
    { minimumConfidence: graphic.confidenceThreshold },
  ));
  if (!anchors.length || !anchors.every(Boolean)) return { id: graphic.id, type: graphic.type, available: false, reason: "tracking-gap", style: graphic.style };
  const base = {
    id: graphic.id,
    type: graphic.type,
    available: true,
    text: graphic.text,
    style: graphic.style,
    confidence: Math.min(...anchors.map((anchor) => anchor.confidence ?? 1)),
  };
  if (["circle", "spotlight", "label"].includes(graphic.type)) return { ...base, anchor: anchors[0] };
  if (graphic.type === "unit-hull") {
    return anchors.length >= 3
      ? { ...base, anchors: convexHull(anchors) }
      : { ...base, available: false, reason: "tracking-gap" };
  }
  if (["trail", "movement-curve"].includes(graphic.type)) {
    const points = trailPoints(bindings[0].track, targetMs, graphic.trailDurationMs, {
      minimumConfidence: graphic.confidenceThreshold,
    });
    return points.length ? { ...base, points } : { ...base, available: false, reason: "tracking-gap" };
  }
  if (["distance", "unit-line"].includes(graphic.type)) {
    if (!anchors[1]) return { ...base, available: false, reason: "tracking-gap" };
    let distanceM = null;
    if (options.calibration) {
      const firstPitch = projectTrackToPitch(bindings[0].track, options.calibration, targetMs, {
        minimumConfidence: graphic.confidenceThreshold,
      });
      const secondPitch = projectTrackToPitch(bindings[1].track, options.calibration, targetMs, {
        minimumConfidence: graphic.confidenceThreshold,
      });
      distanceM = firstPitch && secondPitch ? pitchDistance(firstPitch, secondPitch) : null;
    }
    return {
      ...base,
      anchors: [anchors[0], anchors[1]],
      distanceM: Number.isFinite(distanceM) ? rounded(distanceM) : null,
      requiresCalibration: !Number.isFinite(distanceM),
    };
  }
  return { ...base, anchor: anchors[0] };
}

export function resolveDynamicGraphics(graphics = [], tracks = [], atMs = 0, options = {}) {
  return graphics.map((graphic) => resolveDynamicGraphic(graphic, tracks, atMs, options)).filter(Boolean);
}
