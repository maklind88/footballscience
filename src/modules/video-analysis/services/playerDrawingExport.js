import { clipDrawingColors, drawingColor, drawingPauseSeconds, normalizeClipDrawings } from "../timeline/timeline.clip-drawing.model.js";
import { manifestSha256 } from "./mediaProductionService.js";
import { lineVertices, zoneVertices } from "../timeline/clipDrawingGeometry.js";

function primitive({ geometry, color, tool, weight }, startMs, endMs) {
  const spotlight = tool === "spotlight";
  const lineWidth = weight === "fine" ? 1 : weight === "bold" ? 4 : spotlight ? 3 : 2;
  const style = { color: clipDrawingColors[drawingColor(color)], opacity: 1, fillOpacity: 0, lineWidth };
  if (spotlight) {
    const { cx, cy, rx, ry } = geometry;
    return { type: "spotlight", center: { x: cx / 100, y: cy / 100 }, radiusX: rx / 100, radiusY: ry / 100, style, startMs, endMs };
  }
  const fraction = ({x,y}) => ({x:x/100,y:y/100});
  // The installed Companion accepts closed polylines for paused drawings.
  if (tool === "area" || tool === "circle") {
    const { cx, cy, rx, ry } = geometry;
    const vertices = tool === "area" ? zoneVertices(geometry).map(p=>[p.x,p.y])
      : Array.from({length: 41}, (_, i) => [cx + rx*Math.cos(i*Math.PI/20), cy + ry*Math.sin(i*Math.PI/20)]);
    if (tool === "area") vertices.push(vertices[0]);
    const points = vertices.map(([x,y]) => ({ x: Math.max(0,Math.min(1,x/100)), y: Math.max(0,Math.min(1,y/100)) }));
    return { type: "line", points, arrow: false, style, startMs, endMs };
  }
  return { type: "line", points: lineVertices(geometry).map(fraction),
    arrow: tool === "arrow", style, startMs, endMs };
}

// The clip range remains the verified original. Only the exported movie gains time.
export function playerDrawingExport(clip, range, identifier) {
  const raw = clip.playlistEdits?.drawings;
  if (!raw?.length) return null;
  const drawings = normalizeClipDrawings(raw);
  if (drawings.length !== raw.length || !range || drawings.some(item => item.sourceId !== identifier)) {
    throw new Error("Check the original video and drawings before sharing this clip.");
  }
  const primitives = [];
  let pauseMs = 0;
  let frame;
  for (const item of drawings.sort((a, b) => a.atMs - b.atMs)) {
    if (item.atMs < range.startMs || item.atMs >= range.endMs - 2) continue;
    if (item.tool === "track") {
      throw new Error("Moving tracks are available in FS Player only. Remove the track from a copy before sharing with players.");
    }
    if (!frame || item.atMs - frame.atMs > 17) {
      const startMs = item.atMs - range.startMs + pauseMs;
      const duration = drawingPauseSeconds(item.pauseSeconds) * 1000;
      frame = { atMs: item.atMs, startMs, endMs: startMs + duration };
      pauseMs += duration;
    }
    primitives.push(primitive(item, frame.startMs, frame.endMs));
  }
  if (!primitives.length) return null;
  if (range.endMs - range.startMs + pauseMs > 120000) {
    throw new Error("Keep the clip and its drawing pauses within 120 seconds before sharing.");
  }
  const overlaySpec = { schema: "football-science-render-overlay-v1", playRes: { width: 1920, height: 1080 },
    range: { startMs: 0, endMs: range.endMs - range.startMs + pauseMs }, primitives };
  return { pauseMs, overlaySpec };
}

export const drawingVersion = (drawing, crypto) => drawing ? manifestSha256(drawing.overlaySpec, crypto) : "";
