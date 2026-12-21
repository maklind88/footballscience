import {
  selectedTrackingItem as selectedItem, trackingItemRange as itemRange,
  patchTrackingState as trackingPatch, normalizedTrackingPointer as normalizedPointer,
  trackingPromptBox as promptBox, currentTrackingAtMs as currentAtMs,
} from "./trackingControllerHelpers.js";
import { trackingPrompt } from "../services/trackingReviewService.js";

export function createTrackingCapture({
  getState, updateState, getVideoElement, getCurrentMatchMs,
  batchController, reviewController, seekToMatchMs,
}) {
  let activeInteraction = null;

  function beginCapture(captureMode = "prompt", target = null) {
    target?.closest?.(".video-analysis-drawing-builder")
      ?.querySelector?.("[data-video-analysis-drawing-surface]")
      ?.scrollIntoView?.({ block: "nearest" });
    const batchAnchorAtMs = captureMode === "prompt" ? batchController.anchorAtMs() : NaN;
    if (Number.isFinite(batchAnchorAtMs)) seekToMatchMs?.(batchAnchorAtMs);
    updateState((state) => {
      const item = selectedItem(state);
      const prompt = state.presentation?.tracking?.prompt || trackingPrompt(itemRange(item || {}));
      return trackingPatch(state, {
        captureMode,
        prompt: captureMode === "prompt" ? { ...prompt, box: null } : prompt,
        error: "",
      });
    });
    return true;
  }

  function startInteraction(event, surface) {
    const state = getState();
    const captureMode = state.presentation?.tracking?.captureMode;
    if (!captureMode) return false;
    const start = normalizedPointer(event, surface);
    activeInteraction = { captureMode, start, surface, pointerId: event.pointerId, itemId: selectedItem(state)?.id };
    event.preventDefault?.();
    surface?.setPointerCapture?.(event.pointerId);
    return true;
  }

  function interactionSurface(interaction) {
    const state = getState();
    if (selectedItem(state)?.id !== interaction.itemId
      || state.presentation?.tracking?.captureMode !== interaction.captureMode) return null;
    const surface = interaction.surface;
    // Autosave can repaint the canvas during capture; detached nodes have zero bounds.
    return surface?.isConnected === false
      ? surface.ownerDocument?.querySelector?.("[data-video-analysis-drawing-surface]") || null
      : surface;
  }

  function updateInteraction(event) {
    if (!activeInteraction) return false;
    const surface = interactionSurface(activeInteraction);
    if (!surface) return false;
    activeInteraction.end = normalizedPointer(event, surface);
    event.preventDefault?.();
    return true;
  }

  function finishInteraction(event) {
    if (!activeInteraction) return false;
    const interaction = activeInteraction;
    activeInteraction = null;
    const surface = interactionSurface(interaction);
    if (!surface) return true;
    const end = normalizedPointer(event, surface);
    const state = getState();
    const item = selectedItem(state);
    const current = state.presentation?.tracking?.prompt || trackingPrompt(itemRange(item || {}));
    const batchAnchorAtMs = batchController.anchorAtMs();
    const prompt = {
      ...current,
      box: promptBox(interaction.start, end),
      promptAtMs: Number.isFinite(batchAnchorAtMs)
        ? batchAnchorAtMs
        : currentAtMs(getVideoElement, state, getCurrentMatchMs),
    };
    if (interaction.captureMode === "correction") {
      const trackId = state.presentation?.tracking?.selectedTrackIds?.[0] || "";
      const track = (item?.objectTracks || []).find((entry) => entry.id === trackId);
      if (track && item) {
        const atMs = currentAtMs(getVideoElement, state, getCurrentMatchMs);
        reviewController.applyPositionCorrection({ ...prompt, atMs });
        updateState((currentState) => trackingPatch(currentState, {
          prompt: { ...prompt, box: null },
          captureMode: "",
          interaction: null,
          error: "",
        }));
      }
    } else {
      updateState((currentState) => trackingPatch(currentState, { prompt, captureMode: "", interaction: null, error: "" }));
    }
    event.preventDefault?.();
    return true;
  }

  return { beginCapture, startInteraction, updateInteraction, finishInteraction };
}
