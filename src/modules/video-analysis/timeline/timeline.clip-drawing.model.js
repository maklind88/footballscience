export const clipDrawingTools = Object.freeze(["arrow", "line", "circle", "area", "spotlight", "track"]);
export const clipDrawingColors = Object.freeze({ yellow: "#ffdf65", white: "#ffffff", teal: "#08dfd2", red: "#ff5746" });
export const drawingColor = key => typeof key === "string" && Object.hasOwn(clipDrawingColors, key) ? key : "yellow";
export const MAX_CLIP_DRAWINGS = 24;
export const drawingPauseOptions = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30]);
export const DEFAULT_DRAWING_PAUSE = 3;
export const drawingPauseSeconds = value => drawingPauseOptions.includes(value) ? value : DEFAULT_DRAWING_PAUSE;

// Store [ms from anchor, x%, y%]. Don't extrapolate past a lost target.
export function normalizeTrack(points) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 120) return null;
  const output = [];
  for (const point of points) {
    if (!Array.isArray(point) || point.length !== 3) return null;
    const [t, x, y] = point;
    const last = output.at(-1);
    if (!Number.isSafeInteger(t) || t > 7000 || (last ? t <= last[0] || t - last[0] > 250 : t !== 0)
      || ![x, y].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) return null;
    output.push([t, +x.toFixed(3), +y.toFixed(3)]);
  }
  return output;
}

export function trackAt(item, atMs) {
  const elapsed = atMs - item.atMs;
  if (elapsed < 0 || elapsed > item.points.at(-1)[0]) return null;
  const i = item.points.findIndex(point => point[0] >= elapsed);
  const [start, x, y] = item.points[Math.max(0, i-1)];
  const [end, x2, y2] = item.points[i];
  const ratio = end === start ? 0 : (elapsed - start) / (end - start);
  return { ...item, geometry: { ...item.geometry, cx: x + (x2-x)*ratio, cy: y + (y2-y)*ratio } };
}

export function pickTrack(tracks, point, atMs) {
  let hit, best = 1.2;
  for (const item of tracks) {
    const current = trackAt(item, atMs);
    if (!current) continue;
    const { cx, cy, rx, ry } = current.geometry;
    const distance = Math.hypot((point.x-cx)/rx, (point.y-cy)/ry);
    if (distance < best) { hit = { item, geometry:current.geometry }; best = distance; }
  }
  return hit;
}

// Re-seed only the rest of the selected track. Hold the previous interpolation
// up to the correction so rewinding never drags the player toward the new seed.
export function adjustTrack(original, replacement) {
  const offset = replacement.atMs-original.atMs;
  if (original.sourceId !== replacement.sourceId || !trackAt(original,replacement.atMs)) return null;
  if (!offset) return replacement;
  const prefix = original.points.filter(([ms]) => ms < offset-1);
  const {cx,cy} = trackAt(original,replacement.atMs-1).geometry;
  const points = [...prefix,[offset-1,cx,cy],...replacement.points.map(([t,x,y])=>[offset+t,x,y])];
  while (points.length > 120) {
    const i = points.findIndex(([t],i) => t>offset && i+1<points.length && points[i+1][0]-points[i-1][0]<=250);
    if (i<0) return null;
    points.splice(i,1);
  }
  const valid = normalizeTrack(points);
  return valid && {...original,points:valid};
}

export function normalizeClipDrawings(value) {
  if (!Array.isArray(value)) return [];
  const drawings = [];
  for (const drawing of value.slice(0, MAX_CLIP_DRAWINGS)) {
    if (!drawing || !clipDrawingTools.includes(drawing.tool)
      || typeof drawing.sourceId !== "string" || !/^local-video-[a-f0-9]{40}$/.test(drawing.sourceId)
      || !Number.isSafeInteger(drawing.atMs) || drawing.atMs < 0) continue;
    const round = ["spotlight", "circle", "track"].includes(drawing.tool);
    const keys = round ? ["cx", "cy", "rx", "ry"] : ["x1", "y1", "x2", "y2"];
    const geometry = drawing.geometry;
    if (!geometry || !keys.every(key => Number.isFinite(geometry[key]) && geometry[key] >= 0 && geometry[key] <= 100)
      || (round && (!geometry.rx || !geometry.ry))) continue;
    const points = drawing.tool === "track" ? normalizeTrack(drawing.points) : null;
    if (drawing.tool === "track" && !points) continue;
    const color = drawingColor(drawing.color);
    const pauseSeconds = drawingPauseSeconds(drawing.pauseSeconds);
    drawings.push({ tool: drawing.tool, sourceId: drawing.sourceId, atMs: drawing.atMs,
      ...(color !== "yellow" ? { color } : {}),
      ...(points ? { points } : {}),
      ...(pauseSeconds !== DEFAULT_DRAWING_PAUSE ? { pauseSeconds } : {}),
      geometry: Object.fromEntries(keys.map(key => [key, Math.round(geometry[key] * 1000) / 1000])) });
  }
  return drawings;
}
