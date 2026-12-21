import { moveSessionClock } from "./services/trainingSession.js";
import { normalizeTimelineLaneMode, buildTimelineLanes } from "./services/timelineService.js";
import { staffLanes, staffTimelineClips } from "./timeline/timeline.staff.js";
import { ensureRuntime } from "./video-analysis.runtime.js";
import { clipStartMs } from "./services/clipLibraryService.js";
import { seekVideoToMs } from "./services/videoPlaybackService.js";
import { videoElement, visibleTimelineLanes } from "./video-analysis.context.js";
import { activeVideoTimeFromMatchMs } from "./services/mediaProductionService.js";
import { shouldIgnoreShortcutTarget } from "./services/codingTemplateService.js";

export function findTimelineCategoryClips(state = {}, laneMode = "", label = "") {
  const normalizedLaneMode = normalizeTimelineLaneMode(laneMode);
  const lanes = staffLanes(state, buildTimelineLanes(staffTimelineClips(state), normalizedLaneMode));
  return lanes.find((lane) => lane.label === label)?.clips || [];
}

export function categoryPayloadFromButton(button = {}) {
  const value = String(
    button.dataset.videoAnalysisTimelineCategoryOpen
      || button.dataset.videoAnalysisTimelineCategoryPlay
      || button.dataset.videoAnalysisTimelineCategoryAddPresentation
      || ""
  );
  const [valueMode, ...labelParts] = value.split(":");
  return {
    laneMode: button.dataset.videoAnalysisTimelineCategoryMode || valueMode || "",
    label: button.dataset.videoAnalysisTimelineCategoryLabel || labelParts.join(":") || "",
    rowId: button.dataset.videoAnalysisPlaylistRow || "",
  };
}

function selectTimelineClip(context = {}, clip = {}, laneMode = "", label = "") {
  if (!clip?.id) return false;
  const run = ensureRuntime(context);
  const startMs = clipStartMs(clip);
  seekVideoToMs(videoElement(context), activeVideoTimeFromMatchMs(run.store.getState(), startMs));
  run.store.update((current) => ({
    ...moveSessionClock(current, startMs),
    selectedClipId: clip.id,
    timeline: {
      ...(current.timeline || {}),
      selectedClipIds: [clip.id],
      editorOpen: false,
      playheadMs: Math.max(0, Math.round(Number(startMs || 0))),
      selectedCategory: {
        ...(current.timeline?.selectedCategory || {}),
        laneMode: normalizeTimelineLaneMode(laneMode),
        label,
        activeClipId: clip.id,
        keyboardDeleteScope: "clip",
      },
      navigationAnchor: null,
    },
  }));
  return true;
}

export function selectTimelineCategoryClip(context = {}, laneMode = "", label = "", direction = 0) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  const clips = findTimelineCategoryClips(state, laneMode, label);
  if (!clips.length) return false;
  const selectedIndex = Math.max(0, clips.findIndex((clip) => clip.id === state.selectedClipId || clip.id === state.timeline?.selectedCategory?.activeClipId));
  const nextIndex = Math.max(0, Math.min(clips.length - 1, selectedIndex + Number(direction || 0)));
  const clip = clips[nextIndex] || clips[0];
  const startMs = clip.startMs ?? clip.start_ms ?? 0;
  seekVideoToMs(videoElement(context), activeVideoTimeFromMatchMs(state, startMs));
  run.store.update((current) => ({
    ...moveSessionClock(current, startMs),
    selectedClipId: clip.id,
    timeline: {
      ...(current.timeline || {}),
      playheadMs: Math.max(0, Math.round(Number(startMs || 0))),
      selectedCategory: {
        ...(current.timeline?.selectedCategory || {}),
        laneMode: normalizeTimelineLaneMode(laneMode),
        label,
        viewOpen: Boolean(current.timeline?.selectedCategory?.viewOpen),
        menuOpen: Boolean(current.timeline?.selectedCategory?.menuOpen),
        activeClipId: clip.id,
      },
    },
  }));
  return true;
}

export function timelineCategoryMenuPosition(event = {}, context = {}) {
  const win = context.win || (typeof window !== "undefined" ? window : {});
  const menuWidth = 380;
  const menuHeight = 320;
  const viewportWidth = Math.max(menuWidth + 24, Number(win.innerWidth || 0) || menuWidth + 24);
  const viewportHeight = Math.max(menuHeight + 24, Number(win.innerHeight || 0) || menuHeight + 24);
  const rawX = Number(event.clientX || 0) || 12;
  const rawY = Number(event.clientY || 0) || 12;
  return {
    x: Math.max(12, Math.min(Math.round(rawX), viewportWidth - menuWidth - 12)),
    y: Math.max(12, Math.min(Math.round(rawY), viewportHeight - menuHeight - 12)),
  };
}

export function findTimelineClipPosition(state = {}, clipId = "") {
  const selectedId = String(clipId || state.selectedClipId || state.timeline?.selectedCategory?.activeClipId || "");
  if (!selectedId) return null;
  const { laneMode, lanes } = visibleTimelineLanes(state);
  for (let laneIndex = 0; laneIndex < lanes.length; laneIndex += 1) {
    const lane = lanes[laneIndex];
    const clipIndex = lane.clips.findIndex((clip) => String(clip.id || "") === selectedId);
    if (clipIndex !== -1) return { laneMode, lanes, lane, laneIndex, clipIndex };
  }
  return null;
}

function nextTimelineClipFromPosition(position = null, direction = 1) {
  if (!position?.lane || !Array.isArray(position.lanes)) return null;
  const step = direction < 0 ? -1 : 1;
  const { lanes, laneIndex, clipIndex } = position;
  const currentLane = lanes[laneIndex];
  if (step > 0) {
    if (clipIndex < currentLane.clips.length - 1) {
      return { lane: currentLane, clip: currentLane.clips[clipIndex + 1] };
    }
    const nextLane = lanes[laneIndex + 1];
    return nextLane?.clips?.length ? { lane: nextLane, clip: nextLane.clips[0] } : null;
  }
  if (clipIndex > 0) {
    return { lane: currentLane, clip: currentLane.clips[clipIndex - 1] };
  }
  const previousLane = lanes[laneIndex - 1];
  return previousLane?.clips?.length
    ? { lane: previousLane, clip: previousLane.clips[previousLane.clips.length - 1] }
    : null;
}

function firstAdjacentClipFromLane(lane = {}, anchorStartMs = 0, direction = 1) {
  const clips = Array.isArray(lane.clips) ? lane.clips : [];
  if (!clips.length) return null;
  if (direction < 0) {
    return clips.slice().reverse().find((clip) => clipStartMs(clip) <= anchorStartMs) || null;
  }
  return clips.find((clip) => clipStartMs(clip) >= anchorStartMs) || null;
}

function nextTimelineClipFromNavigationAnchor(state = {}, direction = 1) {
  const anchor = state.timeline?.navigationAnchor || null;
  if (!anchor?.laneMode || !anchor.label) return null;
  const { laneMode, lanes } = visibleTimelineLanes(state);
  if (laneMode !== normalizeTimelineLaneMode(anchor.laneMode) || !lanes.length) return null;
  const step = direction < 0 ? -1 : 1;
  const laneIndex = lanes.findIndex((lane) => lane.label === anchor.label);
  if (laneIndex !== -1) {
    const sameLaneClip = firstAdjacentClipFromLane(lanes[laneIndex], Number(anchor.startMs || 0), step);
    if (sameLaneClip?.id) return { lane: lanes[laneIndex], clip: sameLaneClip };
  }
  if (step > 0) {
    for (let index = Math.max(0, laneIndex + 1); index < lanes.length; index += 1) {
      if (lanes[index]?.clips?.length) return { lane: lanes[index], clip: lanes[index].clips[0] };
    }
    return null;
  }
  for (let index = (laneIndex === -1 ? lanes.length : laneIndex) - 1; index >= 0; index -= 1) {
    const clips = lanes[index]?.clips || [];
    if (clips.length) return { lane: lanes[index], clip: clips[clips.length - 1] };
  }
  return null;
}

export function tabToAdjacentTimelineClip(event = {}, context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (
    state.activeAnalysisRoomTab !== "fs-player"
    || event.key !== "Tab"
    || shouldIgnoreShortcutTarget(event.target)
    || event.metaKey
    || event.ctrlKey
    || event.altKey
  ) {
    return false;
  }
  const position = findTimelineClipPosition(state);
  const direction = event.shiftKey ? -1 : 1;
  const next = position
    ? nextTimelineClipFromPosition(position, direction)
    : nextTimelineClipFromNavigationAnchor(state, direction);
  if (!next?.clip?.id) return false;
  event.preventDefault?.();
  event.stopPropagation?.();
  return selectTimelineClip(context, next.clip, position?.laneMode || state.timeline?.navigationAnchor?.laneMode || "", next.lane.label);
}
