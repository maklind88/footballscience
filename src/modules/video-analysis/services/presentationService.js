import { emptyTrackingBenchmarkEvaluation } from "./trackingBenchmarkStateService.js";
import {
  defaultShareTargets, createDefaultPresentation, localId, stringValue, normalizePresentationItem,
  normalizeDrawingLayer, normalizePresentation, normalizeSmartCollection, booleanValue,
} from "./presentationModel.js";

export {
  createDefaultPresentation, normalizePresentation, defaultShareTargets,
  normalizeSmartCollection, normalizePresentationItem, normalizeDrawingLayer,
};
export {
  presentationModes, presentationDrawingTools, normalizePresentationMode,
  normalizePresentationDrawingTool, normalizeShareTarget, normalizePresentationSection,
} from "./presentationModel.js";

export function createInitialPresentationWorkspace() {
  return {
    status: "idle",
    presentations: [],
    smartCollections: [],
    activePresentationId: "",
    activeSectionId: "opening",
    selectedItemId: "",
    selectedClipId: "",
    mode: "overview",
    librarySearch: "",
    drawingTool: "arrow",
    drawingUndoStack: [],
    drawingRedoStack: [],
    drawingInteraction: null,
    selectedDrawingLayerId: "",
    tracking: {
      mode: "static",
      tool: "highlight",
      selectedTrackIds: [],
      prompt: null,
      pendingPrompts: [],
      interaction: null,
      job: null,
      error: "",
      groundTruthHandoff: null,
      groundTruth: {
        byItemId: {},
        suite: {
          id: "real-match-pilot",
          revision: 1,
          status: "draft",
          benchmarkType: "selected-object",
          cases: [],
          downloadedAt: "",
          error: "",
        },
      },
      providerRuns: { byItemId: {}, downloadedAt: "", error: "" },
      benchmarkEvaluation: emptyTrackingBenchmarkEvaluation(),
      benchmarkStorage: { status: "waiting-source", lastSavedAt: "", error: "" },
      candidatePipeline: {
        status: "waiting-item",
        stage: "",
        progress: 0,
        activeRunId: "",
        runs: [],
        error: "",
      },
      preannotationReview: {
        status: "idle",
        caseId: "",
        workspaceSha256: "",
        associatedTrackCount: 0,
        unassociatedObservationCount: 0,
        criticalEntityCount: 0,
        fragmentCount: 0,
        lowConfidenceCount: 0,
        pendingCount: 0,
        acceptedCount: 0,
        rejectedCount: 0,
        savedCount: 0,
        reviewScope: "all",
        scopePendingCount: 0,
        batchSize: 25,
        batchPendingCount: 0,
        batchTotalCount: 0,
        draftStatus: "idle",
        draftError: "",
        restoredDecisionCount: 0,
        current: null,
        error: "",
      },
      candidateBenchmarkProviders: {},
      candidateBenchmarkProvider: null,
      workspace: {
        status: "waiting-item",
        localOnlyCount: 0,
        missingSampleCount: 0,
        pendingCorrectionCount: 0,
        lastLoadedAt: "",
        error: "",
      },
      provider: {
        status: "unchecked",
        available: false,
        name: "Local tracking companion",
        version: "",
        source: "none",
        error: "",
      },
    },
    spatial: {
      panel: "tracking",
      calibration: null,
      draftPoints: [],
      selectedLandmarkId: "corner-home-left",
      captureLandmarkId: "",
      pitchLengthM: 105,
      pitchWidthM: 68,
      unitAIds: [],
      unitBIds: [],
      loading: false,
      saving: false,
      error: "",
    },
    thumbnails: {},
    thumbnailCache: { count: 0, bytes: 0, maxItems: 600, maxBytes: 35 * 1024 * 1024 },
    presenterIndex: 0,
    sourceClips: [],
    sourceTotal: 0,
    sourceOffset: 0,
    sourceHasMore: false,
    sourceFilters: {
      search: "",
      phase: "",
      outcome: "",
      playerId: "",
      tag: "",
      matchId: "",
      date: "",
      type: "all",
      limit: 80,
    },
    activeSmartCollectionId: "",
    sharePanelTargetId: "",
    smartCollectionDraft: {
      title: "",
      description: "",
      visibility: "coach-analyst",
      sortMode: "newest",
      pinned: false,
      targetType: "role",
      targetId: "",
      accessLevel: "view",
      shareTargets: defaultShareTargets("coach-analyst"),
    },
    presentationShareDraft: {
      targetType: "role",
      targetId: "",
      accessLevel: "view",
    },
    presentationAccessOpen: false,
    current: createDefaultPresentation(),
    error: "",
  };
}

export function presentationQueue(presentation = {}) {
  return (presentation.sections || []).flatMap((section) => (
    (section.items || []).map((item, index) => ({
      ...item,
      index,
      sectionId: section.id,
      sectionTitle: section.title,
      sectionNote: section.coachNote || "",
    }))
  ));
}

export function currentPresentationItem(state = {}) {
  return selectedPresentationItem(
    state.presentation?.current,
    state.presentation?.selectedItemId,
    state.presentation?.selectedClipId,
  );
}

export function replacePresentationItem(state = {}, itemId = "", patch = {}) {
  return {
    ...state,
    presentation: {
      ...(state.presentation || {}),
      current: updatePresentationItem(state.presentation?.current, itemId, patch),
    },
  };
}

export function selectedPresentationItem(presentation = {}, selectedItemId = "", selectedClipId = "") {
  const queue = presentationQueue(presentation);
  return queue.find((item) => item.id === selectedItemId)
    || queue.find((item) => item.clipId === selectedClipId)
    || queue[0]
    || null;
}

export function addPresentationSection(presentation = {}) {
  const sections = presentation.sections || [];
  const section = {
    id: localId("section"),
    title: `Section ${sections.length + 1}`,
    sectionType: "custom",
    sortOrder: sections.length,
    coachNote: "",
    items: [],
  };
  return { ...presentation, sections: [...sections, section] };
}

export function updatePresentationSection(presentation = {}, sectionId = "", patch = {}) {
  return {
    ...presentation,
    sections: (presentation.sections || []).map((section) => (
      section.id === sectionId ? { ...section, ...patch } : section
    )),
  };
}

export function addClipToPresentation(presentation = {}, sectionId = "", clip = {}) {
  const clipId = stringValue(clip.id || clip.clipId);
  if (!clipId) return presentation;
  return {
    ...presentation,
    sections: (presentation.sections || []).map((section) => {
      if (section.id !== sectionId) return section;
      if ((section.items || []).some((item) => item.clipId === clipId)) return section;
      const item = normalizePresentationItem({
        id: localId("item"),
        clipId,
        sortOrder: (section.items || []).length,
        customTitle: clip.phase ? `${clip.phase} / ${clip.outcome || "Neutral"}` : "",
        clip,
      });
      return { ...section, items: [...(section.items || []), item] };
    }),
  };
}

export function addClipsToPresentation(presentation = {}, sectionId = "", clips = []) {
  return (Array.isArray(clips) ? clips : []).reduce(
    (current, clip) => addClipToPresentation(current, sectionId, clip),
    presentation,
  );
}

export function updatePresentationItem(presentation = {}, itemId = "", patch = {}) {
  return {
    ...presentation,
    sections: (presentation.sections || []).map((section) => ({
      ...section,
      items: (section.items || []).map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
    })),
  };
}

export function removePresentationItem(presentation = {}, itemId = "") {
  return {
    ...presentation,
    sections: (presentation.sections || []).map((section) => ({
      ...section,
      items: (section.items || [])
        .filter((item) => item.id !== itemId)
        .map((item, index) => ({ ...item, sortOrder: index })),
    })),
  };
}

export function movePresentationItem(presentation = {}, itemId = "", direction = 0) {
  return {
    ...presentation,
    sections: (presentation.sections || []).map((section) => {
      const items = [...(section.items || [])];
      const index = items.findIndex((item) => item.id === itemId);
      if (index < 0) return section;
      const nextIndex = Math.max(0, Math.min(items.length - 1, index + direction));
      if (nextIndex === index) return section;
      const [item] = items.splice(index, 1);
      items.splice(nextIndex, 0, item);
      return { ...section, items: items.map((entry, order) => ({ ...entry, sortOrder: order })) };
    }),
  };
}

export function movePresentationItemToSection(presentation = {}, itemId = "", targetSectionId = "", targetIndex = 0) {
  let movingItem = null;
  const sectionsWithoutItem = (presentation.sections || []).map((section) => {
    const items = (section.items || []).filter((item) => {
      if (item.id !== itemId) return true;
      movingItem = item;
      return false;
    });
    return { ...section, items: items.map((item, index) => ({ ...item, sortOrder: index })) };
  });
  if (!movingItem) return presentation;
  return {
    ...presentation,
    sections: sectionsWithoutItem.map((section) => {
      if (section.id !== targetSectionId) return section;
      const items = [...(section.items || [])];
      const index = Math.max(0, Math.min(items.length, Math.floor(Number(targetIndex) || 0)));
      items.splice(index, 0, movingItem);
      return { ...section, items: items.map((item, sortOrder) => ({ ...item, sortOrder })) };
    }),
  };
}

export function addDrawingLayerToItem(presentation = {}, itemId = "", layer = {}) {
  const normalized = normalizeDrawingLayer(layer);
  return updatePresentationItem(presentation, itemId, {
    drawings: [
      ...((presentationQueue(presentation).find((item) => item.id === itemId)?.drawings) || []),
      normalized,
    ],
  });
}

export function removeDrawingLayerFromItem(presentation = {}, itemId = "", layerId = "") {
  const item = presentationQueue(presentation).find((entry) => entry.id === itemId);
  if (!item) return presentation;
  return updatePresentationItem(presentation, itemId, {
    drawings: (item.drawings || []).filter((layer) => layer.id !== layerId),
  });
}

export function updateDrawingLayerInItem(presentation = {}, itemId = "", layerId = "", patch = {}) {
  const item = presentationQueue(presentation).find((entry) => entry.id === itemId);
  if (!item) return presentation;
  return updatePresentationItem(presentation, itemId, {
    drawings: (item.drawings || []).map((layer) => (
      layer.id === layerId ? normalizeDrawingLayer({ ...layer, ...patch }) : layer
    )),
  });
}

export function buildPresentationPayload(presentation = {}) {
  const normalized = normalizePresentation(presentation);
  return {
    id: normalized.id,
    title: normalized.title,
    purpose: normalized.purpose,
    status: normalized.status,
    notes: normalized.notes,
    metadata: normalized.metadata || {},
    shareTargets: normalized.shareTargets || [],
    sections: normalized.sections.map((section, sectionIndex) => ({
      id: section.id,
      title: section.title,
      sectionType: section.sectionType,
      sortOrder: sectionIndex,
      coachNote: section.coachNote,
      metadata: section.metadata || {},
      items: (section.items || []).map((item, itemIndex) => ({
        id: item.id,
        clipId: item.clipId,
        sortOrder: itemIndex,
        customTitle: item.customTitle,
        coachNote: item.coachNote,
        startMs: item.startMs,
        endMs: item.endMs,
        freezePoints: item.freezePoints || [],
        metadata: item.metadata || {},
        drawings: (item.drawings || []).map((layer, layerIndex) => ({
          ...layer,
          presentationId: normalized.id,
          presentationItemId: item.id,
          clipId: item.clipId,
          sortOrder: layerIndex,
        })),
      })),
    })),
  };
}

export function buildSmartCollectionPayload(values = {}, filters = {}, presentationId = "") {
  const normalized = normalizeSmartCollection({
    ...values,
    searchJson: values.searchJson || values.search || filters,
    metadata: {
      ...(values.metadata || {}),
      pinned: booleanValue(values.pinned ?? values.metadata?.pinned, false),
    },
    shareTargets: Array.isArray(values.shareTargets) ? values.shareTargets : defaultShareTargets(values.visibility || "coach-analyst"),
  });
  return {
    id: normalized.id,
    presentationId: normalized.presentationId || presentationId || "",
    title: normalized.title || smartCollectionTitle(filters),
    description: normalized.description || "Live playlist generated from Data Explorer filters.",
    visibility: normalized.visibility,
    sortMode: normalized.sortMode,
    search: normalized.searchJson || filters,
    metadata: normalized.metadata,
    shareTargets: normalized.shareTargets,
  };
}

export function duplicateSmartCollection(collection = {}) {
  const normalized = normalizeSmartCollection(collection);
  return {
    ...normalized,
    id: "",
    title: `${normalized.title} copy`,
    metadata: { ...(normalized.metadata || {}), pinned: false, duplicatedFrom: normalized.id || "" },
  };
}

export function toggleSmartCollectionPinned(collection = {}) {
  const normalized = normalizeSmartCollection(collection);
  return {
    ...normalized,
    metadata: { ...(normalized.metadata || {}), pinned: !normalized.metadata?.pinned },
    pinned: !normalized.metadata?.pinned,
  };
}

export function smartCollectionShareLabel(collection = {}) {
  const targets = Array.isArray(collection.shareTargets) ? collection.shareTargets : [];
  if (!targets.length) return "Private";
  const roles = targets.filter((target) => target.targetType === "role").map((target) => target.targetId);
  if (roles.includes("coach") && roles.includes("analyst")) return "Coaches + analysts";
  if (targets.some((target) => target.targetType === "team")) return "Team";
  if (targets.some((target) => target.targetType === "player")) return "Selected players";
  return `${targets.length} targets`;
}

export function smartCollectionTitle(filters = {}) {
  const parts = [filters.phase, filters.outcome, filters.playerId, filters.tag, filters.date]
    .map((value) => stringValue(value))
    .filter(Boolean);
  return parts.length ? parts.join(" / ") : "Smart clip collection";
}
