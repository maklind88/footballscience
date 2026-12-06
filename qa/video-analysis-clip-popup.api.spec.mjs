import { test, expect } from "@playwright/test";
import { formatClipEditorTime, renderClipEditor } from "../src/modules/video-analysis/timeline/timeline.clip-editor.renderer.js";
import { clipTimingInMs, clipTimingIssue, formatClipTiming, parseClipSeconds } from "../src/modules/video-analysis/timeline/timeline.clip-timing.js";
import { editTimelineClip } from "../src/modules/video-analysis/services/clipEditingService.js";
import { renderPlayerHeaderActions } from "../src/modules/video-analysis/components/PlayerHeaderActions.js";

test("clip popup displays and accepts whole seconds", () => {
  expect(formatClipEditorTime(137987)).toBe("0:02:17.987");
  expect(parseClipSeconds(" 137 ")).toBe(137000);
  expect(parseClipSeconds("0")).toBe(0);
  for (const value of ["-1", "0:01:07", "hello", "137.987", "137,987", ".5", "1e2", "9007199254741", ""]) expect(parseClipSeconds(value)).toBeNaN();
  const clip = { start_ms: 766136, end_ms: 781136 };
  expect(formatClipTiming(clip)).toEqual({ startMs: "766", endMs: "781", duration: "15" });
  const timing = clipTimingInMs({ startMs: "767", endMs: "782", duration: "15" }, clip);
  expect(timing).toEqual({ startMs: 767000, endMs: 782000, durationMs: 15000 });
  expect(clipTimingIssue(timing, 782000)).toBeNull();
  expect(clipTimingIssue(timing, 781999)).toMatchObject({ field: "endMs" });
  expect(clipTimingIssue({ ...timing, durationMs: 14999 })).toMatchObject({ field: "duration" });
});

test("untouched timing keeps exact source boundaries, including clips shorter than a second", () => {
  const full = { startMs: 766136, endMs: 781136 };
  const short = { startMs: 1200, endMs: 1650 };
  expect(clipTimingInMs(formatClipTiming(full), full)).toEqual({ ...full, durationMs: 15000 });
  const display = formatClipTiming(short);
  expect(display).toEqual({ startMs: "1", endMs: "2", duration: "1" });
  expect(clipTimingInMs(display, short)).toEqual({ ...short, durationMs: 450 });
  expect(clipTimingInMs({ ...display, duration: "1.0" }, short).durationMs).toBeNaN();
});

test("clip popup escapes saved content and keeps readonly fields disabled", () => {
  const html = renderClipEditor({ id: "x", subPhase: '<img src=x onerror="bad()">', notes: [{ note: "</textarea><script>bad()</script>" }] });
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("<img");
  expect(html).toContain("&lt;script&gt;");
  expect(html).toContain('aria-label="Clip timing" disabled');
  expect(html).toContain('class="video-analysis-clip-editor__metadata" disabled');
  expect(html).not.toContain("data-clip-edit-open");
  expect(html).not.toContain("data-video-analysis-timeline-edit-save");
});

test("clip popup time and metadata edits preserve clip identity and source data", () => {
  const clip = { id: "clip", revision: 8, startMs: 1000, endMs: 5000, subPhase: "High Press", outcome: "Neutral", videoId: "v", matchId: "m", players: [{ playerId: "p" }], metadata: { clipKind: "player" } };
  const original = structuredClone(clip);
  const edited = editTimelineClip(clip, { startMs: 2000, endMs: 6000, note: "Review", tags: "press" });
  expect(edited).toMatchObject({ ...clip, startMs: 2000, endMs: 6000, tags: ["press"], notes: [{ note: "Review" }] });
  expect(clip).toEqual(original);
});

test("clip popup uses the three-node player-share icon without changing button availability", () => {
  const clip = { id: "clip", startMs: 1000, endMs: 5000 };
  const html = renderClipEditor(clip, { canEdit: true, canShare: true });
  const share = html.match(/<button[^>]*data-player-clip-share[^>]*>.*?<\/button>/)?.[0];
  expect(share).toContain('aria-label="Share with player"');
  expect(share.match(/<circle /g)).toHaveLength(3);
  expect(renderClipEditor(clip)).not.toContain("data-player-clip-share");
  expect(renderClipEditor(clip, { canEdit: true, canShare: true, presenting: true })).not.toContain("data-player-clip-share");
});

test("multiple clip actions live in settings and respect edit permission", () => {
  const state = { canEdit: true, clips: [{ id: "a" }, { id: "b" }], timeline: { selectedClipIds: ["a", "b"] } };
  expect(renderPlayerHeaderActions(state)).toContain("Merge 2 selected clips");
  expect(renderPlayerHeaderActions(state)).toContain("Delete 2 selected clips");
  expect(renderPlayerHeaderActions({ ...state, canEdit: false })).not.toContain("data-video-analysis-timeline-merge");
});
