import { test, expect } from "@playwright/test";
import { formatClipEditorTime, renderClipEditor } from "../src/modules/video-analysis/timeline/timeline.clip-editor.renderer.js";
import { clipTimingInMs, clipTimingIssue, formatClipSeconds, parseClipSeconds } from "../src/modules/video-analysis/timeline/timeline.clip-timing.js";
import { editTimelineClip } from "../src/modules/video-analysis/services/clipEditingService.js";
import { renderPlayerHeaderActions } from "../src/modules/video-analysis/components/PlayerHeaderActions.js";

test("clip popup time fields preserve millisecond precision", () => {
  for (const ms of [0, 1, 67025, 137987, 3599999, 7200000, 36000000]) expect(parseClipSeconds(formatClipSeconds(ms))).toBe(ms);
  expect(formatClipEditorTime(137987)).toBe("0:02:17.987");
  expect(parseClipSeconds(" 137,987 ")).toBe(137987);
  expect(parseClipSeconds(".5")).toBe(500);
  for (const value of ["-1", "0:01:07", "hello", "1.1234", "1e2", "9007199254741", ""]) expect(parseClipSeconds(value)).toBeNaN();
  const timing = clipTimingInMs({ startMs: "137,987", endMs: "152.987", duration: "15" });
  expect(timing).toEqual({ startMs: 137987, endMs: 152987, durationMs: 15000 });
  expect(clipTimingIssue(timing, 152987)).toBeNull();
  expect(clipTimingIssue(timing, 152986)).toMatchObject({ field: "endMs" });
  expect(clipTimingIssue({ ...timing, durationMs: 14999 })).toMatchObject({ field: "duration" });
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
