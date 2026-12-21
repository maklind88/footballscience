import { presentationControls, ensureRuntime } from "./video-analysis.runtime.js";
import { runtime } from "./video-analysis.context.js";
import { selectedPresentationItem, updatePresentationItem } from "./services/presentationService.js";

export async function loadPresentations(options = {}) {
  return presentationControls(runtime?.context || {}).loadPresentations(options);
}

export async function loadPresentation(id = "") {
  return presentationControls(runtime?.context || {}).loadPresentation(id);
}

export async function saveCurrentPresentation(context = {}) {
  return presentationControls(context).saveCurrentPresentation(context);
}

export async function saveCurrentSmartCollection(context = {}) {
  return presentationControls(context).saveCurrentSmartCollection(context);
}

export async function pinSmartCollection(collectionId = "", context = {}) {
  return presentationControls(context).pinSmartCollection(collectionId, context);
}

export async function duplicateSmartCollectionById(collectionId = "", context = {}) {
  return presentationControls(context).duplicateSmartCollectionById(collectionId, context);
}

export function openSmartCollectionShare(collectionId = "", context = {}) {
  return presentationControls(context).openSmartCollectionShare(collectionId, context);
}

export function addSmartCollectionShareTarget(collectionId = "", context = {}) {
  return presentationControls(context).addSmartCollectionShareTarget(collectionId, context);
}

export function removeSmartCollectionShareTarget(payload = "", context = {}) {
  return presentationControls(context).removeSmartCollectionShareTarget(payload, context);
}

export async function saveSmartCollectionSharing(collectionId = "", context = {}) {
  return presentationControls(context).saveSmartCollectionSharing(collectionId, context);
}

export function addPresentationShareTarget(context = {}) {
  return presentationControls(context).addPresentationShareTarget(context);
}

export function removePresentationShareTarget(payload = "", context = {}) {
  return presentationControls(context).removePresentationShareTarget(payload, context);
}

export async function savePresentationShareTargets(context = {}) {
  return presentationControls(context).savePresentationShareTargets(context);
}

export async function saveSelectedDrawingLayers(context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  const presentation = state.presentation?.current || {};
  const item = selectedPresentationItem(presentation, state.presentation?.selectedItemId, state.presentation?.selectedClipId);
  if (!presentation.id || !item?.id) {
    run.store.update((current) => ({
      ...current,
      presentation: { ...(current.presentation || {}), error: "Save the presentation before saving drawing layers." },
    }));
    return false;
  }
  try {
    const saved = [];
    for (const layer of item.drawings || []) {
      const payload = await run.presentations.saveDrawingLayer({
        ...layer,
        presentationId: presentation.id,
        presentationItemId: item.id,
        clipId: item.clipId,
      });
      if (payload.drawingLayer) saved.push(payload.drawingLayer);
    }
    run.store.update((current) => ({
      ...current,
      message: "Drawing layers saved.",
      presentation: {
        ...(current.presentation || {}),
        current: updatePresentationItem(current.presentation?.current, item.id, { drawings: saved }),
        error: "",
      },
    }));
    return true;
  } catch (error) {
    run.store.update((current) => ({
      ...current,
      presentation: { ...(current.presentation || {}), status: "error", error: error.message || "Could not save drawing layers." },
    }));
    return false;
  }
}
