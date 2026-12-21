import {
  libraryController, loadPresentationSources, presentationControls, drawingControls,
  presenterControls, thumbnails,
} from "./video-analysis.runtime.js";
import {
  createDefaultPresentation, addClipToPresentation, presentationQueue, addPresentationSection,
  movePresentationItem, removePresentationItem,
} from "./services/presentationService.js";
import {
  saveCurrentPresentation, loadPresentation, saveCurrentSmartCollection, pinSmartCollection,
  duplicateSmartCollectionById, openSmartCollectionShare, addSmartCollectionShareTarget,
  removeSmartCollectionShareTarget, saveSmartCollectionSharing, addPresentationShareTarget,
  removePresentationShareTarget, savePresentationShareTargets, saveSelectedDrawingLayers,
} from "./video-analysis.presentations.js";
import { UNHANDLED_CLICK } from "./video-analysis.dom-events.js";
import { selectedClipFromPresentationSources } from "./video-analysis.clip-preview.js";
import { seekVideoToMs } from "./services/videoPlaybackService.js";
import { videoElement } from "./video-analysis.context.js";
import { removeClipFromReviewSection } from "./services/reviewSessionService.js";

export function handlePresentationClick({ event, target, context, run }) {
  const presentationSession = target.closest("[data-video-analysis-presentation-session]");
  if (presentationSession) {
    libraryController().openLibraryItem(presentationSession.dataset.videoAnalysisPresentationSession, context, {
      activeTab: "presentation",
    });
    return true;
  }
  const presentationModeButton = target.closest("[data-video-analysis-presentation-mode]");
  if (presentationModeButton) {
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        mode: presentationModeButton.dataset.videoAnalysisPresentationMode || "builder",
      },
    }));
    return true;
  }
  const drawToolButton = target.closest("[data-video-analysis-draw-tool]");
  if (drawToolButton) {
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        drawingTool: drawToolButton.dataset.videoAnalysisDrawTool || "arrow",
      },
    }));
    return true;
  }
  if (target.closest("[data-video-analysis-presentation-new]")) {
    const current = createDefaultPresentation();
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        activePresentationId: "",
        activeSectionId: current.sections[0]?.id || "",
        selectedItemId: "",
        selectedClipId: "",
        current,
        mode: "builder",
        error: "",
      },
    }));
    return true;
  }
  if (target.closest("[data-video-analysis-presentation-save]")) {
    saveCurrentPresentation(context);
    return true;
  }
  const presentationOpenButton = target.closest("[data-video-analysis-presentation-open]");
  if (presentationOpenButton) {
    const presentationId = presentationOpenButton.dataset.videoAnalysisPresentationOpen || "";
    if (presentationId) {
      loadPresentation(presentationId).then((loaded) => {
        if (!loaded) return;
        run.store.update((state) => ({
          ...state,
          presentation: {
            ...(state.presentation || {}),
            mode: "builder",
          },
        }));
      });
    } else {
      run.store.update((state) => ({
        ...state,
        presentation: {
          ...(state.presentation || {}),
          mode: "builder",
        },
      }));
    }
    return true;
  }
  const presentationPresentButton = target.closest("[data-video-analysis-presentation-present]");
  if (presentationPresentButton) {
    const presentationId = presentationPresentButton.dataset.videoAnalysisPresentationPresent || "";
    const openPresenter = () => run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        mode: "presenter",
      },
    }));
    if (presentationId) loadPresentation(presentationId).then((loaded) => { if (loaded) openPresenter(); });
    else openPresenter();
    return true;
  }
  if (target.closest("[data-video-analysis-presentation-refresh-sources]")) {
    loadPresentationSources();
    return true;
  }
  if (target.closest("[data-video-analysis-presentation-load-more]")) {
    loadPresentationSources(null, { append: true, silent: true });
    return true;
  }
  if (target.closest("[data-video-analysis-smart-save]")) {
    saveCurrentSmartCollection(context);
    return true;
  }
  const smartApply = target.closest("[data-video-analysis-smart-apply]");
  if (smartApply) {
    presentationControls(context).applySmartCollection(smartApply.dataset.videoAnalysisSmartApply || "");
    return true;
  }
  const smartPin = target.closest("[data-video-analysis-smart-pin]");
  if (smartPin) {
    pinSmartCollection(smartPin.dataset.videoAnalysisSmartPin || "", context);
    return true;
  }
  const smartDuplicate = target.closest("[data-video-analysis-smart-duplicate]");
  if (smartDuplicate) {
    duplicateSmartCollectionById(smartDuplicate.dataset.videoAnalysisSmartDuplicate || "", context);
    return true;
  }
  const smartShare = target.closest("[data-video-analysis-smart-share]");
  if (smartShare) {
    return openSmartCollectionShare(smartShare.dataset.videoAnalysisSmartShare || "", context);
  }
  const smartShareAdd = target.closest("[data-video-analysis-smart-share-add]");
  if (smartShareAdd) {
    return addSmartCollectionShareTarget(smartShareAdd.dataset.videoAnalysisSmartShareAdd || "", context);
  }
  const smartShareRemove = target.closest("[data-video-analysis-smart-share-remove]");
  if (smartShareRemove) {
    return removeSmartCollectionShareTarget(smartShareRemove.dataset.videoAnalysisSmartShareRemove || "", context);
  }
  const smartShareSave = target.closest("[data-video-analysis-smart-share-save]");
  if (smartShareSave) {
    saveSmartCollectionSharing(smartShareSave.dataset.videoAnalysisSmartShareSave || "", context);
    return true;
  }
  if (target.closest("[data-video-analysis-presentation-share-add]")) {
    return addPresentationShareTarget(context);
  }
  if (target.closest("[data-video-analysis-presentation-access-toggle]")) {
    event.preventDefault?.();
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        presentationAccessOpen: !state.presentation?.presentationAccessOpen,
      },
    }));
    return true;
  }
  const presentationShareRemove = target.closest("[data-video-analysis-presentation-share-remove]");
  if (presentationShareRemove) {
    return removePresentationShareTarget(presentationShareRemove.dataset.videoAnalysisPresentationShareRemove || "", context);
  }
  if (target.closest("[data-video-analysis-presentation-share-save]")) {
    savePresentationShareTargets(context);
    return true;
  }
  return UNHANDLED_CLICK;
}

export function handlePresentationQueueClick({ target, context, run }) {
  const presentationAddButton = target.closest("[data-video-analysis-presentation-add]");
  if (presentationAddButton) {
    const [sectionId, clipId] = String(presentationAddButton.dataset.videoAnalysisPresentationAdd || "").split(":");
    run.store.update((state) => {
      const clip = selectedClipFromPresentationSources(state, clipId);
      const current = addClipToPresentation(state.presentation?.current, sectionId || state.presentation?.activeSectionId, clip);
      const item = presentationQueue(current).find((entry) => entry.clipId === clipId);
      return {
        ...state,
        message: "Clip added to presentation.",
        presentation: {
          ...(state.presentation || {}),
          current,
          activeSectionId: sectionId || state.presentation?.activeSectionId,
          selectedItemId: item?.id || state.presentation?.selectedItemId || "",
          selectedClipId: clipId,
        },
      };
    });
    return true;
  }
  const presentationSectionButton = target.closest("[data-video-analysis-presentation-section]");
  if (presentationSectionButton) {
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        activeSectionId: presentationSectionButton.dataset.videoAnalysisPresentationSection || "",
      },
    }));
    return true;
  }
  if (target.closest("[data-video-analysis-presentation-add-section]")) {
    run.store.update((state) => {
      const current = addPresentationSection(state.presentation?.current);
      const lastSection = current.sections.at(-1);
      return {
        ...state,
        presentation: {
          ...(state.presentation || {}),
          current,
          activeSectionId: lastSection?.id || state.presentation?.activeSectionId || "",
        },
      };
    });
    return true;
  }
  const selectPresentationItemButton = target.closest("[data-video-analysis-presentation-select-item]");
  if (selectPresentationItemButton) {
    const itemId = selectPresentationItemButton.dataset.videoAnalysisPresentationSelectItem;
    const currentState = run.store.getState();
    const item = presentationQueue(currentState.presentation?.current).find((entry) => entry.id === itemId);
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        selectedItemId: itemId,
        selectedClipId: item?.clipId || state.presentation?.selectedClipId || "",
        activeSectionId: item?.sectionId || state.presentation?.activeSectionId || "",
      },
    }));
    if (currentState.presentation?.mode === "presenter" && item) {
      const clip = item.clip || {};
      seekVideoToMs(videoElement(context), item.startMs ?? clip.startMs ?? clip.start_ms ?? 0);
    }
    return true;
  }
  const movePresentationItemButton = target.closest("[data-video-analysis-presentation-move-item]");
  if (movePresentationItemButton) {
    const [itemId, direction] = String(movePresentationItemButton.dataset.videoAnalysisPresentationMoveItem || "").split(":");
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        current: movePresentationItem(state.presentation?.current, itemId, Number(direction || 0)),
      },
    }));
    return true;
  }
  const removePresentationItemButton = target.closest("[data-video-analysis-presentation-remove-item]");
  if (removePresentationItemButton) {
    const itemId = removePresentationItemButton.dataset.videoAnalysisPresentationRemoveItem;
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        current: removePresentationItem(state.presentation?.current, itemId),
        selectedItemId: state.presentation?.selectedItemId === itemId ? "" : state.presentation?.selectedItemId,
      },
    }));
    return true;
  }
  return UNHANDLED_CLICK;
}

export function handleDrawingClick({ target, context, run }) {
  const sectionButton = target.closest("[data-video-analysis-review-section]");
  if (sectionButton) {
    run.store.setState({ activeReviewSectionId: sectionButton.dataset.videoAnalysisReviewSection });
    return true;
  }
  const removeButton = target.closest("[data-video-analysis-review-remove]");
  if (removeButton) {
    const [sectionId, clipId] = String(removeButton.dataset.videoAnalysisReviewRemove || "").split(":");
    run.store.update((state) => ({
      ...state,
      reviewSections: removeClipFromReviewSection(state.reviewSections, sectionId, clipId),
    }));
    return true;
  }
  if (target.closest("[data-video-analysis-drawing-add]")) {
    return drawingControls(context).addLayerAtPoint();
  }
  const selectDrawingButton = target.closest("[data-video-analysis-drawing-select]");
  if (selectDrawingButton) {
    return drawingControls(context).selectLayer(selectDrawingButton.dataset.videoAnalysisDrawingSelect || "");
  }
  const removeDrawingButton = target.closest("[data-video-analysis-drawing-remove]");
  if (removeDrawingButton) {
    return drawingControls(context).removeLayer(removeDrawingButton.dataset.videoAnalysisDrawingRemove || "");
  }
  if (target.closest("[data-video-analysis-drawing-save]")) {
    saveSelectedDrawingLayers(context);
    return true;
  }
  if (target.closest("[data-video-analysis-drawing-undo]")) {
    return drawingControls(context).undo();
  }
  if (target.closest("[data-video-analysis-drawing-redo]")) {
    return drawingControls(context).redo();
  }
  if (target.closest("[data-video-analysis-presenter-next]") || target.closest("[data-video-analysis-presenter-prev]")) {
    const direction = target.closest("[data-video-analysis-presenter-next]") ? 1 : -1;
    return presenterControls(context).step(direction);
  }
  if (target.closest("[data-video-analysis-presenter-fullscreen]")) {
    return presenterControls(context).enterFullscreen();
  }
  if (target.closest("[data-video-analysis-presenter-freeze]")) {
    return presenterControls(context).toggleFreeze();
  }
  const presenterNudge = target.closest("[data-video-analysis-presenter-nudge]");
  if (presenterNudge) {
    const video = videoElement(context);
    const deltaSeconds = Number(presenterNudge.dataset.videoAnalysisPresenterNudge || 0) / 1000;
    if (video && Number.isFinite(deltaSeconds)) {
      video.currentTime = Math.max(0, Number(video.currentTime || 0) + deltaSeconds);
    }
    return true;
  }
  if (target.closest("[data-video-analysis-thumbnail-cache-clear]")) {
    thumbnails(context).clearCache();
    return true;
  }
  return UNHANDLED_CLICK;
}
