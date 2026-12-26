import { test, expect } from "@playwright/test";
import { normalizeClipDrawings, MAX_CLIP_DRAWINGS, drawingPauseSeconds } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.model.js";
import { playlistClipVersion } from "../src/modules/video-analysis/timeline/timeline.playlist-clips.js";
import { clipDrawingMarkup } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.view.js";

const arrow = { tool: "arrow", atMs: 1578, sourceId: `local-video-${"a".repeat(40)}`,
  geometry: { x1: 49.12345, y1: 55, x2: 12, y2: 33 } };

test("drawings only accept finite video-space geometry, a registered source and supported tools", () => {
  expect(normalizeClipDrawings([
    null, { ...arrow, tool: "<svg>" }, { ...arrow, sourceId: "blob:unregistered" },
    { ...arrow, atMs: -1 }, { ...arrow, geometry: { ...arrow.geometry, x2: "10" } },
    { ...arrow, geometry: { ...arrow.geometry, y2: Infinity } },
    { ...arrow, geometry: { ...arrow.geometry, x2: 101 } },
    { ...arrow, geometry: { ...arrow.geometry, unexpected: "stripped" } },
  ])).toEqual([{ ...arrow, geometry: { ...arrow.geometry, x1: 49.123 } }]);
  expect(normalizeClipDrawings(Array.from({ length: 100 }, () => arrow))).toHaveLength(MAX_CLIP_DRAWINGS);
});

test("playlist pauses survive edits without rewriting legacy drawings or trusting invalid durations", () => {
  const original = playlistClipVersion({ id: "clip" }, { drawings: [arrow, { ...arrow, atMs: 2200, pauseSeconds: 5 }] });
  const [legacy, timed] = playlistClipVersion(original, { note: "Review" }).playlistEdits.drawings;
  expect(legacy).not.toHaveProperty("pauseSeconds");
  expect(drawingPauseSeconds(legacy.pauseSeconds)).toBe(3);
  expect(timed.pauseSeconds).toBe(5);
  for (const pauseSeconds of [-1, 0, NaN, Infinity, 1000000, "10", null]) {
    expect(normalizeClipDrawings([{ ...arrow, pauseSeconds }])).toEqual([legacy]);
  }
});

test("drawing colors survive playlist edits and only palette values reach the SVG", () => {
  const first = playlistClipVersion({ id: "clip" }, { drawings: [{ ...arrow, color: "red" }] });
  expect(first.playlistEdits.drawings[0].color).toBe("red");
  const rect = { width: 640, height: 360 };
  expect(clipDrawingMarkup(first.playlistEdits.drawings, rect).match(/#ff5746/g)).toHaveLength(2);
  for (const color of [undefined, "constructor", "__proto__", ["red"], 'red" onload="bad']) {
    expect(normalizeClipDrawings([{ ...arrow, color }])).toEqual(normalizeClipDrawings([arrow]));
    expect(clipDrawingMarkup([{ ...arrow, color }], rect)).toBe(clipDrawingMarkup([arrow], rect));
  }
});

test("drawing overrides are independent, and undoing the last shape leaves metadata intact", () => {
  const original = { id: "clip", tags: ["Original"] };
  const first = playlistClipVersion(original, { note: "Review note", drawings: [arrow] });
  const second = playlistClipVersion(original, { note: "Different review" });
  expect(original).toEqual({ id: "clip", tags: ["Original"] });
  expect(second.playlistEdits).toEqual({ note: "Different review" });
  expect(playlistClipVersion(first, { drawings: [] }).playlistEdits).toEqual({ note: "Review note" });
  expect(first.playlistEdits.drawings).toHaveLength(1);
});
