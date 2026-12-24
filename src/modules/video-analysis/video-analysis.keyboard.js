import {
  isAnalysisRoomWorkspaceActive, getRoot, isFsPlayerInteractionActive, currentPlayheadMs, runtime,
} from "./video-analysis.context.js";
import { ensureRuntime, timelineClipEditor, presenterControls } from "./video-analysis.runtime.js";
import { eventElement } from "./video-analysis.dom-events.js";
import { handleTagPanelEditorKeydown } from "./controllers/tagPanelEditorFocus.js";
import { closeClipLibraryFacet } from "./controllers/clipLibraryFacetControls.js";
import { handlePlayerHeaderKeydown } from "./controllers/playerHeaderController.js";
import { clipByIdFromState, deleteTimelineSelectionByKeyboard } from "./video-analysis.timeline-edits.js";
import {
  categoryPayloadFromButton, findTimelineCategoryClips, tabToAdjacentTimelineClip,
  selectTimelineCategoryClip,
} from "./video-analysis.timeline-selection.js";
import { firstMiniGamePrincipleSearchMatchId } from "./services/tagPanelStateService.js";
import { runTagButtonAction } from "./services/tagButtonFeedbackService.js";
import { toggleMiniGamePrincipleForActiveClip } from "./video-analysis.principles.js";
import { shouldIgnoreShortcutTarget } from "./services/codingTemplateService.js";
import { togglePlayback } from "./video-analysis.playback.js";
import { exitFsPlayerCodeMode } from "./video-analysis.fullscreen.js";
import { handleVideoAnalysisShortcut } from "./services/keyboardShortcutService.js";
import { applyCodeButton, applyMomentAction } from "./video-analysis.tag-actions.js";
import { saveDraftClip } from "./video-analysis.tag-moments.js";
import { trimSelectedClipByKeyboard } from "./video-analysis.clip-trim.js";

export function handleKeydown(event, context = {}) {
  if (!isAnalysisRoomWorkspaceActive(context)) return false;
  const run = ensureRuntime(context);
  // A native modal owns its keys, including Escape, Space, Enter and Tab.
  if (run.timelineClipEditor?.isOpen() || run.motionDialog?.open) return false;
  const root = getRoot(context);
  if (root.ownerDocument.querySelector(".fs-training-editor[open]")) return false;
  if (["Enter", " "].includes(event.key) && eventElement(event)?.closest?.("[data-staff-picker]")) return false;
  if (eventElement(event)?.closest?.("#fs-timeline-staff") || root.querySelector("#fs-timeline-staff:popover-open")) return false;
  const templateEditor = root.querySelector(".video-analysis-template-overlay__panel");
  if (templateEditor) return handleTagPanelEditorKeydown(event, templateEditor);
  if (event.key === "Escape" && closeClipLibraryFacet(root, eventElement(event), true)) {
    event.preventDefault();
    return true;
  }
  if (handlePlayerHeaderKeydown(event, root)) return true;
  if (eventElement(event)?.closest?.(".fs-roster input")) return false;
  const state = run.store.getState();
  const fsPlayerShortcutsActive = isFsPlayerInteractionActive(context, state);
  if (fsPlayerShortcutsActive && run.mediaRuntime.controller.camera.handleShortcut(event)) return true;
  if (root.querySelector("[data-video-analysis-media-production][open]")) return false;
  const keyTarget = eventElement(event);
  const clipButton = keyTarget?.closest?.(".video-analysis-clip-block[data-video-analysis-seek]");
  if (clipButton && event.key === "F2") {
    event.preventDefault();
    return timelineClipEditor(context).open(clipByIdFromState(state, clipButton.dataset.videoAnalysisSeek), clipButton);
  }
  const rowButton = keyTarget?.closest?.("[data-video-analysis-timeline-category]");
  if (rowButton && event.key === "F2") {
    event.preventDefault();
    const { laneMode, label, rowId } = categoryPayloadFromButton(rowButton);
    return timelineClipEditor(context).openRow(findTimelineCategoryClips(state, laneMode, label, rowId), rowButton);
  }
  const mgPrincipleSearch = keyTarget?.closest?.("[data-video-analysis-mg-principle-search]");
  if (mgPrincipleSearch && event.key === "Enter") {
    const firstId = String(
      mgPrincipleSearch.dataset.videoAnalysisMgPrincipleSearchFirst
      || firstMiniGamePrincipleSearchMatchId(mgPrincipleSearch.value)
      || ""
    ).trim();
    if (firstId) {
      event.preventDefault?.();
      event.stopPropagation?.();
      runTagButtonAction(run.store, "mg", () => toggleMiniGamePrincipleForActiveClip(firstId, context));
      return true;
    }
  }
  if (fsPlayerShortcutsActive && run.trackingRuntime.controller.handleShortcut(event)) return true;
  if (fsPlayerShortcutsActive && deleteTimelineSelectionByKeyboard(event, context)) return true;
  if (fsPlayerShortcutsActive && tabToAdjacentTimelineClip(event, context)) return true;
  if (
    fsPlayerShortcutsActive
    && event.key === " "
    && !shouldIgnoreShortcutTarget(event.target)
    && !event.metaKey
    && !event.ctrlKey
    && !event.altKey
  ) {
    event.preventDefault?.();
    event.stopPropagation?.();
    togglePlayback(context);
    return true;
  }
  const category = state.timeline?.selectedCategory || {};
  if (
    fsPlayerShortcutsActive
    && state.fsPlayer?.mode === "code"
    && event.key === "Escape"
  ) {
    event.preventDefault?.();
    event.stopPropagation?.();
    return exitFsPlayerCodeMode(context);
  }
  if (
    fsPlayerShortcutsActive
    && state.timeline?.tagFilterOpen
    && event.key === "Escape"
  ) {
    event.preventDefault?.();
    event.stopPropagation?.();
    run.store.update((current) => ({
      ...current,
      timeline: { ...(current.timeline || {}), tagFilterOpen: false },
    }));
    return true;
  }
  if (
    fsPlayerShortcutsActive
    && (category.viewOpen || category.menuOpen)
    && category.laneMode
    && category.label
    && !shouldIgnoreShortcutTarget(event.target)
    && !event.metaKey
    && !event.ctrlKey
    && !event.altKey
    && !event.shiftKey
  ) {
    if (["ArrowDown", "ArrowRight"].includes(event.key)) {
      event.preventDefault?.();
      return selectTimelineCategoryClip(context, category.laneMode, category.label, 1);
    }
    if (["ArrowUp", "ArrowLeft"].includes(event.key)) {
      event.preventDefault?.();
      return selectTimelineCategoryClip(context, category.laneMode, category.label, -1);
    }
    if (event.key === "Escape") {
      event.preventDefault?.();
      run.store.update((current) => ({
        ...current,
        timeline: {
          ...(current.timeline || {}),
          selectedCategory: { ...(current.timeline?.selectedCategory || {}), viewOpen: false, menuOpen: false },
        },
      }));
      return true;
    }
  }
  if (state.presentation?.mode === "presenter") {
    if (["ArrowRight", " "].includes(event.key)) {
      event.preventDefault?.();
      return presenterControls(context).step(1);
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault?.();
      return presenterControls(context).step(-1);
    }
    if (event.key === "Escape") {
      event.preventDefault?.();
      return presenterControls(context).exitToBuilder();
    }
    if (String(event.key || "").toLowerCase() === "f") {
      event.preventDefault?.();
      return presenterControls(context).enterFullscreen();
    }
  }
  if (!fsPlayerShortcutsActive) return false;
  return handleVideoAnalysisShortcut(event, {
    applyCodeButton: (id) => runTagButtonAction(run.store, `code:${id}`, () => applyCodeButton(id, context)),
    applyMomentAction: (action) => applyMomentAction(action, context),
    getCurrentMs: () => currentPlayheadMs(context, run.store.getState()),
    getState: run.store.getState,
    root,
    saveDraftClip: () => saveDraftClip(context),
    togglePlayback: () => togglePlayback(context),
    trimSelectedClipByKeyboard: (payload) => trimSelectedClipByKeyboard(context, payload),
    update: run.store.update,
  });
}

export function handleKeyup(event, context = {}) {
  if (!isAnalysisRoomWorkspaceActive(context)) return false;
  if (runtime?.timelineClipEditor?.isOpen()) return false;
  if (eventElement(event)?.closest?.("[data-staff-picker], #fs-timeline-staff")) return false;
  if (getRoot(context)?.querySelector("[data-video-analysis-media-production][open]")) return false;
  const state = ensureRuntime(context).store.getState();
  if (
    isFsPlayerInteractionActive(context, state)
    && event.key === " "
    && !shouldIgnoreShortcutTarget(event.target)
    && !event.metaKey
    && !event.ctrlKey
    && !event.altKey
  ) {
    event.preventDefault?.();
    event.stopPropagation?.();
    return true;
  }
  return false;
}
