import { test, expect } from "@playwright/test";
import { normalizeClipDrawings, MAX_CLIP_DRAWINGS, drawingPauseSeconds, trackAt } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.model.js";
import { playerDrawingExport } from "../src/modules/video-analysis/services/playerDrawingExport.js";
import { playerPatch } from "../src/modules/video-analysis/services/clipPlayerFollow.js";
import { playlistClipVersion } from "../src/modules/video-analysis/timeline/timeline.playlist-clips.js";
import { clipDrawingMarkup } from "../src/modules/video-analysis/timeline/timeline.clip-drawing.view.js";

const arrow = { tool: "arrow", atMs: 1578, sourceId: `local-video-${"a".repeat(40)}`,
  geometry: { x1: 49.12345, y1: 55, x2: 12, y2: 33 } };

test("player search keeps a stationary target on irregular frame steps and stops on bare grass", () => {
  const patch = playerPatch(1000, 600, {cx:50,cy:50,rx:2,ry:5});
  const {cropWidth:w, cropHeight:h} = patch;
  const data = new Uint8ClampedArray(w*h*4);
  const ctx = { clearRect() {}, drawImage() {}, getImageData: () => ({data}) };
  function frame(visible) {
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const jersey = visible && Math.abs(x-(w-1)/2)<8 && Math.abs(y-(h-1)/2)<16;
      data.set(jersey ? [25,35,195,255] : [45,125,40,255], 4*(y*w+x));
    }
  }
  frame(true);
  for (const dt of [0,66,67,100,66]) expect(patch.read(ctx,null,dt)).toEqual([50,50]);
  frame(false);
  expect(patch.read(ctx,null,67)).toBeNull();
});

test("short tracks preserve source time, interpolate and never extrapolate", () => {
  const track = { ...arrow, tool: "track", geometry: {cx:30,cy:40,rx:2,ry:5}, points:[[0,30,40],[100,32,44]] };
  const saved = playlistClipVersion({id:"clip"}, {drawings:[track]});
  const [item] = saved.playlistEdits.drawings;
  expect(trackAt(item,1577)).toBeNull();
  expect(trackAt(item,1628).geometry).toEqual({cx:31,cy:42,rx:2,ry:5});
  expect(trackAt(item,1679)).toBeNull();
  for (const point of [[0,2,1],[260,1,1],[90,101,100],[80,1,Infinity],[90,"2",3]]) {
    expect(normalizeClipDrawings([{...track, points:[[0,30,40],point]}])).toEqual([]);
  }
  expect(() => playerDrawingExport(saved,{startMs:1000,endMs:4000},arrow.sourceId)).toThrow(/Moving tracks/);
});

test("area and circle share one hold and use closed outlines in player exports", () => {
  const drawings = [{...arrow, tool:"area"}, {...arrow,tool:"circle",geometry:{cx:20,cy:40,rx:2,ry:5}}];
  const saved = playlistClipVersion({id:"clip"},{drawings});
  const {pauseMs,overlaySpec} = playerDrawingExport(saved,{startMs:1000,endMs:4000},arrow.sourceId);
  expect(pauseMs).toBe(3000);
  expect(overlaySpec.primitives).toHaveLength(2);
  for(const primitive of overlaySpec.primitives) {
    expect(primitive.type).toBe("line");
    expect(primitive.points[0]).toEqual(primitive.points.at(-1));
    expect(primitive.arrow).toBe(false);
  }
});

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
