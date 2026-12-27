import { MAX_REACQUIRE_MS } from "../services/occlusionReturn.js";

export const clipDrawingTools = Object.freeze(["arrow", "line", "circle", "area", "spotlight", "track"]);
export const clipDrawingColors = Object.freeze({ yellow: "#ffdf65", white: "#ffffff", teal: "#08dfd2", red: "#ff5746" });
export const drawingColor = key => typeof key === "string" && Object.hasOwn(clipDrawingColors, key) ? key : "yellow";
export const drawingWeights = Object.freeze({ fine: 2, regular: 3, bold: 5 });
export const drawingWeight = key => key === "fine" || key === "bold" ? key : "regular";
export const MAX_CLIP_DRAWINGS = 24;
export const drawingPauseOptions = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30]);
export const DEFAULT_DRAWING_PAUSE = 3;
export const drawingPauseSeconds = value => drawingPauseOptions.includes(value) ? value : DEFAULT_DRAWING_PAUSE;

// An optional fourth value of 1 begins a new visible segment. Never
// interpolate across an occlusion, including after saving and rewinding.
export function normalizeTrack(points) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 120) return null;
  const output = [];
  for (const point of points) {
    if (!Array.isArray(point)) return null;
    const last = output.at(-1);
    const [t, x, y, gap] = point;
    if (point.length !== 3 && !(last && point.length===4 && gap===1)) return null;
    const limit = gap===1 ? MAX_REACQUIRE_MS : 250;
    if (!Number.isSafeInteger(t) || t > 7000 || (last ? t <= last[0] || t - last[0] > limit : t !== 0)
      || ![x, y].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) return null;
    output.push([t, +x.toFixed(3), +y.toFixed(3), ...(gap===1 ? [1] : [])]);
  }
  return output;
}

export function trackAt(item, atMs) {
  const elapsed = atMs - item.atMs;
  if (elapsed < 0 || elapsed > item.points.at(-1)[0]) return null;
  const i = item.points.findIndex(point => point[0] >= elapsed);
  const [start, x, y] = item.points[Math.max(0, i-1)];
  const [end, x2, y2, gap] = item.points[i];
  if (gap && elapsed<end) return null;
  const ratio = end === start ? 0 : (elapsed - start) / (end - start);
  return { ...item, geometry: { ...item.geometry, cx: x + (x2-x)*ratio, cy: y + (y2-y)*ratio } };
}

// Resolve once for rings, distances, pitch markers and correction hit tests.
// Preserve track indices: measurements refer to the original pair of IDs.
export function tracksAt(tracks,atMs,replaced) {
  const hidden = [];
  const candidates = tracks.flatMap((item,id) => {
    if (item===replaced) return [];
    const current=trackAt(item,atMs);
    if (!current && atMs>item.atMs && atMs<item.atMs+item.points.at(-1)[0]) hidden.push(id);
    return current ? [{...current,id}] : [];
  });
  const active=candidates.filter(({id,geometry:a})=>{
    // The drawn rings include legs and space around the player. Only a
    // collision of the smaller torso regions makes both centres ambiguous.
    const overlaps=candidates.some(({id:other,geometry:b})=>{
      if (other===id) return false;
      const dx=(a.cx-b.cx)/(.55*Math.min(a.rx,b.rx));
      const dy=(a.cy-b.cy)/(.38*Math.min(a.ry,b.ry));
      return dx*dx+dy*dy<1;
    });
    if(overlaps) hidden.push(id);
    return !overlaps;
  });
  return {active,hidden};
}

export function pickTrack(tracks, point, atMs) {
  let hit, best = 1.2;
  for (const current of tracksAt(tracks,atMs).active) {
    const item=tracks[current.id];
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
  const prefix = original.points.filter(([ms]) => ms < offset);
  const previous = trackAt(original,replacement.atMs-1);
  if (previous && prefix.at(-1)[0]!==offset-1) prefix.push([offset-1,previous.geometry.cx,previous.geometry.cy]);
  const tail = replacement.points.map(([t,...rest])=>[offset+t,...rest]);
  if (!previous) tail[0].push(1);
  const points = [...prefix,...tail];
  while (points.length > 120) {
    const i = points.findIndex(([t,,,gap],i) => t>offset && !gap && i+1<points.length &&
      !points[i+1][3] && points[i+1][0]-points[i-1][0]<=250);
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
    // Keep the original diagonal/endpoints as a readable fallback for old clients.
    const extra = drawing.tool === "area" ? ["x3","y3","x4","y4"]
      : ["arrow","line"].includes(drawing.tool) ? ["qx","qy"] : [];
    if (extra.every(key => Number.isFinite(geometry?.[key]) && geometry[key] >= 0 && geometry[key] <= 100)) keys.push(...extra);
    if (!geometry || !keys.every(key => Number.isFinite(geometry[key]) && geometry[key] >= 0 && geometry[key] <= 100)
      || (round && (!geometry.rx || !geometry.ry))) continue;
    const points = drawing.tool === "track" ? normalizeTrack(drawing.points) : null;
    if (drawing.tool === "track" && !points) continue;
    const color = drawingColor(drawing.color);
    const pauseSeconds = drawingPauseSeconds(drawing.pauseSeconds);
    drawings.push({ tool: drawing.tool, sourceId: drawing.sourceId, atMs: drawing.atMs,
      ...(color !== "yellow" ? { color } : {}),
      ...(drawing.tool !== "track" && drawingWeight(drawing.weight) !== "regular" ? { weight:drawing.weight } : {}),
      ...(points ? { points } : {}),
      ...(pauseSeconds !== DEFAULT_DRAWING_PAUSE ? { pauseSeconds } : {}),
      geometry: Object.fromEntries(keys.map(key => [key, Math.round(geometry[key] * 1000) / 1000])) });
  }
  return drawings;
}
