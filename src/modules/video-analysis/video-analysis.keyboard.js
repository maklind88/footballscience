import {
  isAnalysisRoomWorkspaceActive, getRoot, isFsPlayerInteractionActive, currentPlayheadMs, videoElement,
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
import { toggleVideoPlayback } from "./services/videoPlaybackService.js";
import { exitFsPlayerCodeMode } from "./video-analysis.fullscreen.js";
import { handleVideoAnalysisShortcut } from "./services/keyboardShortcutService.js";
import { stepClipQueueOnTab } from "./services/clipQueueKeyboard.js";
import { applyCodeButton, applyMomentAction } from "./video-analysis.tag-actions.js";
import { saveDraftClip } from "./video-analysis.tag-moments.js";
import { trimSelectedClipByKeyboard } from "./video-analysis.clip-trim.js";

function isSpace(event) {
  return event.key === " " || event.key === "Spacebar" || event.code === "Space";
}

function isTyping(target) {
  if (target?.isContentEditable || target?.closest('textarea, [role="textbox"], [role="searchbox"]')) return true;
  return target?.matches("input") && ["text", "search", "url", "tel", "email", "password", "number"].includes(target.type);
}

function playbackAction(context, target) {
  const root = getRoot(context);
  const doc = root.ownerDocument;
  // Replacing a playlist item can briefly leave focus on the body.
  const modal = target?.closest("dialog[open]") || [...doc.querySelectorAll("dialog:modal")].at(-1);
  if (modal?.matches(".fs-video-motion, .fs-pitch-replay")) {
    return () => modal.querySelector('[data-action="play"]')?.click();
  }
  const editor = modal?.closest("[data-video-analysis-clip-editor]");
  if (editor) return () => editor.querySelector("[data-clip-preview-play]")?.click();
  if (modal && !root.contains(modal)) return null;
  if (target !== doc.body && !root.contains(target)) return null;

  const preview = root.querySelector("[data-video-analysis-clip-library-video]");
  if (preview) return () => {
    if (preview.paused && preview.currentTime * 1000 >= Number(preview.dataset.endMs)) {
      preview.currentTime = Number(preview.dataset.startMs) / 1000;
    }
    void toggleVideoPlayback(preview);
  };
  const compare = root.querySelector("[data-compare-play]");
  if (compare) return () => compare.click();
  return videoElement(context) ? () => togglePlayback(context) : null;
}

function handlePlaybackSpace(event, context) {
  if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return false;
  const target = eventElement(event);
  if (isTyping(target)) return false;
  const toggle = playbackAction(context, target);
  if (!toggle) return false;
  // Claim both halves of the keypress so keyup cannot click a focused button.
  event.preventDefault();
  event.stopPropagation();
  if (event.type === "keydown" && !event.repeat) toggle();
  return true;
}

export function handleKeydown(event, context = {}) {
  if (!isAnalysisRoomWorkspaceActive(context)) return false;
  if (isSpace(event)) return handlePlaybackSpace(event, context);
  if (eventElement(event)?.closest?.(".fs-share-activity, .video-analysis-player-clip-share")) return false;
  const run = ensureRuntime(context);
  if (run.motionDialog?.open) return false;
  if (run.timelineClipEditor?.isOpen()) {
    if (event.key !== "Tab") return false;
    const editor = getRoot(context).ownerDocument.querySelector("dialog[data-video-analysis-clip-editor][open]");
    if (editor?.querySelector("[data-clip-review-close-confirm]:not([hidden])")) return false;
    return stepClipQueueOnTab(event, editor, '[data-clip-review-step="-1"]', '[data-clip-review-step="1"]');
  }
  const root = getRoot(context);
  if (root.ownerDocument.querySelector(".fs-training-editor[open]")) return false;
  if (event.key === "Enter" && eventElement(event)?.closest?.("[data-staff-picker]")) return false;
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
  if (event.key === "Tab" && state.activeAnalysisRoomTab === "presentation" && state.presentation?.mode === "presenter") {
    return stepClipQueueOnTab(event, root.querySelector(".video-analysis-presenter-mode"),
      "[data-video-analysis-presenter-prev]", "[data-video-analysis-presenter-next]");
  }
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
    if (event.key === "ArrowRight") {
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
    trimSelectedClipByKeyboard: (payload) => trimSelectedClipByKeyboard(context, payload),
    update: run.store.update,
  });
}

export function handleKeyup(event, context = {}) {
  return isSpace(event) && isAnalysisRoomWorkspaceActive(context) && handlePlaybackSpace(event, context);
}
