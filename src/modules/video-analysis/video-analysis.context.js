import { activeAnalysisRoomTab } from "./components/AnalysisRoomShell.js";
import { getVideoCurrentMs } from "./services/videoPlaybackService.js";
import { matchTimeFromActiveVideoMs } from "./services/mediaProductionService.js";
import { normalizeTimelineLaneMode, buildTimelineLanes } from "./services/timelineService.js";
import { staffLanes, staffTimelineClips } from "./timeline/timeline.staff.js";
import { preserveTimelineViewport } from "./timeline/timeline.viewport.js";
import { selectTimelineRows } from "./timeline/timeline.selection.js";

export let runtime = null;

export function getRoot(context = {}) {
  return context.ui?.analysisRoomWorkspace || null;
}

export function videoElement(context = {}) {
  return getRoot(context)?.querySelector("[data-video-analysis-video]");
}

export function fsPlayerWorkspaceElement(context = {}) {
  return getRoot(context)?.querySelector("[data-video-analysis-fs-player-workstation]") || null;
}

export function analysisRoomWorkspaceView(context = {}) {
  return getRoot(context)?.closest?.(".workspace-view") || null;
}

export function isAnalysisRoomWorkspaceActive(context = {}) {
  const view = analysisRoomWorkspaceView(context);
  return !view || view.classList.contains("is-active");
}

export function isFsPlayerInteractionActive(context = {}, state = {}) {
  return Boolean(
    isAnalysisRoomWorkspaceActive(context)
    && state.view === "workspace"
    && activeAnalysisRoomTab(state) === "fs-player"
  );
}

export function fsPlayerVideoFrameElement(context = {}) {
  return getRoot(context)?.querySelector(".video-analysis-fs-player-deck .video-analysis-video-frame") || null;
}

export function fsPlayerPlayerElement(context = {}) {
  return getRoot(context)?.querySelector(".video-analysis-fs-player-deck .video-analysis-player") || null;
}

export function currentPlayheadMs(context = {}, state = {}) {
  const video = videoElement(context);
  const timelineMs = Math.max(0, Math.round(Number(state.timeline?.playheadMs ?? state.draft?.startMs ?? 0)));
  if (!video) return timelineMs;
  const videoMs = getVideoCurrentMs(video);
  const videoReady = Number(video.readyState || 0) > 0 || videoMs > 0;
  return videoReady ? matchTimeFromActiveVideoMs(state, videoMs) : timelineMs;
}

export function visibleTimelineLanes(state = {}) {
  const laneMode = normalizeTimelineLaneMode(state.timeline?.laneMode);
  const lanes = staffLanes(state, buildTimelineLanes(staffTimelineClips(state), laneMode));
  return { laneMode, lanes: runtime?.timelineRowOrder.orderLanes(lanes, state) || lanes };
}

export function selectTimelineRowRange(store, context, keys) {
  const restoreViewport = preserveTimelineViewport(getRoot(context));
  const picked = new Set(keys);
  store.update((state) => {
    const { laneMode, lanes } = visibleTimelineLanes(state);
    const rows = lanes.filter(lane => picked.has(lane.id))
      .map(lane => ({ key: lane.id, label: lane.label, clips: lane.clips }));
    return selectTimelineRows(state, rows, { laneMode, extend: true });
  });
  restoreViewport();
}

export function syncPlaybackControls(context = {}, video = videoElement(context), forcePlaying = null) {
  const root = getRoot(context);
  if (!root) return;
  const playing = forcePlaying === null
    ? Boolean(video && !video.paused && !video.ended)
    : Boolean(forcePlaying);
  root.querySelectorAll(".video-analysis-player [data-video-analysis-play]").forEach((button) => {
    const label = playing ? "Pause" : "Play";
    const labelNode = button.querySelector("[data-video-analysis-play-label]");
    const iconNode = button.querySelector("[data-video-analysis-play-icon]");
    button.dataset.videoAnalysisPlaybackState = playing ? "playing" : "paused";
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
    if (labelNode) labelNode.textContent = label;
    if (iconNode) iconNode.textContent = playing ? "II" : "\u25b6";
  });
}

export function getOrCreateRuntime(context, createRuntime) {
  if (!runtime) runtime = createRuntime(context);
  runtime.context = context;
  return runtime;
}

export function clearRuntime() {
  runtime = null;
}
