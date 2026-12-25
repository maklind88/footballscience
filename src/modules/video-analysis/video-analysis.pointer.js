import {
  startCodePipInteraction, updateCodePipInteraction, finishCodePipInteraction,
} from "./video-analysis.code-layout.js";
import { eventElement } from "./video-analysis.dom-events.js";
import { ensureRuntime, drawingControls, timelineController } from "./video-analysis.runtime.js";
import { selectedPresentationItem } from "./services/presentationService.js";
import { runtime, isAnalysisRoomWorkspaceActive } from "./video-analysis.context.js";
import { startTrainingDrag } from "./timeline/trainingEdges.js";
import { startLibraryDrag } from "./controllers/clipLibrarySelection.js";
import { handleVideoFrameWheel } from "./video-analysis.shuttle.js";
import {
  categoryPayloadFromButton, findTimelineCategoryClips, timelineCategoryMenuPosition,
} from "./video-analysis.timeline-selection.js";
import { normalizeTimelineLaneMode } from "./services/timelineService.js";

export function handlePointerDown(event, context = {}) {
  if (startCodePipInteraction(event, context)) return true;
  const target = eventElement(event);
  const libraryRow = target?.closest?.(".video-analysis-clip-library-card");
  if (libraryRow) return startLibraryDrag(event, libraryRow, ensureRuntime(context).store);
  const segment = target?.closest?.(".fs-exercise-segment");
  if (segment) return startTrainingDrag(event, segment, ensureRuntime(context), timelineController(context));
  const drawingSurface = target?.closest?.("[data-video-analysis-drawing-surface]");
  if (drawingSurface) {
    if (target.closest?.("input, textarea, select, button")) return false;
    const run = ensureRuntime(context);
    const state = run.store.getState();
    if (state.presentation?.mode !== "draw") return false;
    const presentation = state.presentation?.current;
    const item = selectedPresentationItem(presentation, state.presentation?.selectedItemId, state.presentation?.selectedClipId);
    if (!item) return false;
    if (state.presentation?.tracking?.mode === "tracking") {
      if (run.spatialRuntime.controller.startInteraction(event, drawingSurface)) return true;
      return run.trackingRuntime.controller.startInteraction(event, drawingSurface);
    }
    return drawingControls(context).startInteraction(event, drawingSurface);
  }
  return timelineController(context).handlePointerDown(event);
}

export function handlePointerMove(event, context = {}) {
  if (updateCodePipInteraction(event, context)) return true;
  if (runtime?.trackingRuntime?.controller.updateInteraction(event)) return true;
  return drawingControls(context).updateInteraction(event);
}

export function handlePointerUp(event, context = {}) {
  if (finishCodePipInteraction(event, context)) return true;
  if (runtime?.trackingRuntime?.controller.finishInteraction(event)) return true;
  return drawingControls(context).finishInteraction(event);
}

export function handleWheel(event, context = {}) {
  if (handleVideoFrameWheel(event, context)) return true;
  return timelineController(context).handleWheel(event);
}

export function handleContextMenu(event, context = {}) {
  if (!isAnalysisRoomWorkspaceActive(context)) return false;
  const run = ensureRuntime(context);
  const target = eventElement(event);
  if (!target?.closest) return false;
  const categorySelectButton = target.closest("[data-video-analysis-timeline-category]");
  if (!categorySelectButton) return false;
  if (categorySelectButton.dataset.videoAnalysisPlaylistRow) { event.preventDefault(); return true; }
  const { laneMode, label } = categoryPayloadFromButton(categorySelectButton);
  const clips = findTimelineCategoryClips(run.store.getState(), laneMode, label);
  if (!clips.length) return false;
  const position = timelineCategoryMenuPosition(event, context);
  event.preventDefault?.();
  event.stopPropagation?.();
  run.store.update((current) => ({
    ...current,
    selectedClipId: clips[0]?.id || current.selectedClipId || "",
    timeline: {
      ...(current.timeline || {}),
      selectedClipIds: clips.map((clip) => clip.id).filter(Boolean),
      editorOpen: false,
      selectedCategory: {
        laneMode: normalizeTimelineLaneMode(laneMode),
        label,
        viewOpen: false,
        menuOpen: true,
        menuX: position.x,
        menuY: position.y,
        activeClipId: clips[0]?.id || "",
        keyboardDeleteScope: "category",
      },
    },
  }));
  return true;
}
