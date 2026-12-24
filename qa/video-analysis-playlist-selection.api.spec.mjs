import { test, expect } from "@playwright/test";
import { selectTimelineGroup, selectTimelineRows, selectedTimelineRowKeys, timelineReviewSelection } from "../src/modules/video-analysis/timeline/timeline.selection.js";
import { createClipReview } from "../src/modules/video-analysis/timeline/timeline.clip-review.js";
import { playlistClipVersion } from "../src/modules/video-analysis/timeline/timeline.playlist-clips.js";
import { reviewDestinations, reviewSaveDraft } from "../src/modules/video-analysis/timeline/timeline.playlist-destination.js";
import { buildPlaylistTimeline, createPlaylistRowSaver, playlistTimelineLanes } from "../src/modules/video-analysis/timeline/timeline.playlist-rows.js";

const clips = [1, 2, 3].map(id => ({ id: `clip-${id}`, startMs: id * 1000, endMs: id * 1000 + 500, matchId: "match-1", phase: "In Possession", subPhase: "Build Up", tags: ["original"], notes: [{ note: "Original" }] }));
const state = () => ({
  match: { id: "match-1" }, canEdit: true, clips, allClips: clips, timeline: { selectedClipIds: [] },
  timelineWorkspace: { loadedMatchId: "match-1", loadStatus: "ready", activeTimelineId: "timeline-1", timelines: [{
    id: "timeline-1", matchId: "match-1", title: "Match timeline", revision: 4,
    settings: { preserved: true }, rows: [{ id: "existing", label: "Existing", kind: "manual", clipIds: ["clip-2"], query: {} }],
  }] },
});
const draft = () => ({ key: "playlist-key-1", label: "Team review", revision: 4, clipIds: ["clip-3", "clip-1"], clipEdits: { "clip-1": { tags: "new tag", note: "Playlist note", startMs: 100, endMs: 300 } } });

test("CMD row selection toggles groups, retains overlapping clips once and opens the entire selection", () => {
  let current = selectTimelineGroup(state(), clips.slice(0, 2));
  current = selectTimelineGroup(current, clips.slice(1), { toggle: true });
  expect(current.timeline.selectedClipIds).toEqual(["clip-1", "clip-2", "clip-3"]);
  expect(timelineReviewSelection(current, [clips[1]])).toHaveLength(3);
  current = selectTimelineGroup(current, [clips[1]]);
  expect(current.timeline.selectedClipIds).toHaveLength(3);
  current = selectTimelineGroup(current, [clips[1]], { toggle: true });
  expect(current.timeline.selectedClipIds).toEqual(["clip-1", "clip-3"]);
  expect(current.selectedClipId).not.toBe("clip-2");
  current = selectTimelineGroup(current, [clips[1]]);
  expect(current.timeline.selectedClipIds).toEqual(["clip-2"]);
});

test("explicit row selection keeps overlapping rows independent and reviews the clip union", () => {
  const initial = state(), before = structuredClone(initial);
  const laneMode = "all";
  const build = { key: "Sub-phase / Build Up", label: "Build Up", clips: clips.slice(0, 2) };
  const player = { key: "Player / Example", label: "Example", clips: [clips[1]] };
  const other = { key: "Sub-phase / High Press", label: "High Press", clips: [clips[2]] };
  const picked = current => [...selectedTimelineRowKeys(current.timeline, laneMode)];
  const first = selectTimelineRows(initial, [build], { laneMode });
  expect(picked(first)).toEqual([build.key]);
  expect(picked(selectTimelineRows(first, [player], { laneMode }))).toEqual([player.key]);
  let current = selectTimelineRows(first, [player, other], { laneMode, extend: true });
  expect(picked(current)).toEqual([build.key, player.key, other.key]);
  expect(current.timeline.selectedClipIds).toEqual(["clip-1", "clip-2", "clip-3"]);
  expect(timelineReviewSelection(current, player.clips)).toEqual(clips);
  current = selectTimelineRows(current, [build], { laneMode, toggle: true });
  expect(picked(current)).toEqual([player.key, other.key]);
  expect(current.timeline.selectedClipIds).toEqual(["clip-2", "clip-3"]);
  expect(selectedTimelineRowKeys({ ...current.timeline, selectedClipIds: [] }, laneMode)).toBeNull();
  expect(initial).toEqual(before);
});

test("playlist order and per-playlist edits never mutate source clips", () => {
  const before = structuredClone(clips);
  const review = createClipReview(clips);
  expect(review.move("clip-3", "clip-1")).toBe(true);
  review.saved(playlistClipVersion(clips[0], draft().clipEdits["clip-1"]));
  expect(review.entries.map(entry => entry.clip.id)).toEqual(["clip-3", "clip-1", "clip-2"]);
  expect(review.entries[1].clip.tags).toEqual(["new tag"]);
  expect(review.entries[1].clip.notes).toEqual([{ note: "Playlist note" }]);
  review.remove("clip-2");
  expect(clips).toEqual(before);
});

test("playlist timeline payload preserves other rows and persists ordered references with bounded overrides", () => {
  const current = state(), before = structuredClone(current);
  const timeline = buildPlaylistTimeline(current, draft());
  expect(timeline.rows).toHaveLength(2);
  expect(timeline.rows[0].id).toBe("existing");
  expect(timeline.settings).toEqual({ preserved: true });
  expect(timeline.rows[1].clipIds).toEqual(["clip-3", "clip-1"]);
  expect(timeline.rows[1].query.clipEdits["clip-1"].tags).toEqual(["new tag"]);
  expect(current).toEqual(before);
  const lanes = playlistTimelineLanes({ ...current, timelineWorkspace: { ...current.timelineWorkspace, timelines: [timeline] } });
  expect(lanes).toHaveLength(1);
  expect(lanes[0].clips.map(clip => clip.id)).toEqual(["clip-3", "clip-1"]);
  expect(lanes[0].clips[1].startMs).toBe(100);
  expect(clips[0].startMs).toBe(1000);
});

for (const [name, change] of [
  ["read-only", current => { current.canEdit = false; }],
  ["not loaded", current => { current.timelineWorkspace.loadStatus = "error"; }],
  ["other match", current => { current.match.id = "other"; }],
  ["unrelated unsaved rows", current => { current.timelineWorkspace.dirtyTimelineIds = ["timeline-1"]; }],
  ["stale revision", current => { current.timelineWorkspace.timelines[0].revision = 5; }],
]) test(`playlist save blocks ${name}`, () => {
  const current = state(); change(current);
  expect(() => buildPlaylistTimeline(current, draft())).toThrow();
});

test("review append targets the chosen timeline only and rejects a stale or missing list", async () => {
  let current = state();
  const timeline = buildPlaylistTimeline(current, draft());
  const original = structuredClone(current.timelineWorkspace.timelines[0]);
  current.timelineWorkspace.timelines.push(
    { ...timeline, id: "timeline-2" }, { ...timeline, id: "other-match", matchId: "other" },
  );
  const review = createClipReview(clips);
  const destinations = reviewDestinations(current, review);
  expect(destinations).toHaveLength(1);
  expect(destinations[0].addCount).toBe(1);
  const append = reviewSaveDraft(current, review, {}, destinations[0]).draft;
  expect(append.clipIds).toEqual(["clip-3", "clip-1", "clip-2"]);
  expect(append.clipEdits["clip-1"].note).toBe("Playlist note");
  const saver = createPlaylistRowSaver({
    getState: () => current, updateState: update => { current = update(current); },
    saveTimeline: async value => ({ timeline: { ...value, revision: 5 } }),
  });
  const saved = await saver(append);
  expect(saved.timelineId).toBe("timeline-2");
  expect(current.timelineWorkspace.activeTimelineId).toBe("timeline-1");
  expect(current.timelineWorkspace.timelines[0]).toEqual(original);
  expect(current.timelineWorkspace.timelines[1].rows[1].clipIds).toEqual(append.clipIds);
  await expect(saver(append)).rejects.toThrow("timeline has changed");
  await expect(saver({ ...append, timelineId: "gone" })).rejects.toThrow("match has changed");
});

test("failed or conflicting saves keep state and drafts untouched", async () => {
  const current = state(), before = structuredClone(current), input = draft();
  const saver = createPlaylistRowSaver({ getState: () => current, updateState: () => { throw new Error("Unexpected update"); }, saveTimeline: async () => { throw new Error("Timeline revision conflict"); } });
  await expect(saver(input)).rejects.toThrow("revision conflict");
  expect(current).toEqual(before);
  expect(input).toEqual(draft());
});

test("server identity, order, edits and rename round-trip through the existing timeline contract", async () => {
  let current = state();
  const saver = createPlaylistRowSaver({ getState: () => current, updateState: update => { current = update(current); }, saveTimeline: async timeline => ({ timeline: { ...timeline, revision: timeline.revision + 1, rows: timeline.rows.map(row => row.query.playlistKey ? { ...row, id: "server-row-id" } : row) } }) });
  const saved = await saver(draft());
  expect(saved.row.id).toBe("server-row-id");
  await saver({ ...draft(), rowId: saved.row.id, revision: saved.revision, label: "Renamed" });
  expect(current.timelineWorkspace.timelines[0].rows).toHaveLength(2);
  expect(current.timelineWorkspace.timelines[0].rows[1].label).toBe("Renamed");
  expect(clips[0].tags).toEqual(["original"]);
});

test("save result cannot replace another match or concurrent local work", async () => {
  let current = state();
  const saver = createPlaylistRowSaver({ getState: () => current, updateState: update => { current = update(current); }, saveTimeline: async timeline => {
    current = { ...current, match: { id: "different" } };
    return { timeline: { ...timeline, revision: 5 } };
  } });
  await expect(saver(draft())).rejects.toThrow("previous match");
  expect(current.timelineWorkspace.timelines[0].rows).toHaveLength(1);
});
