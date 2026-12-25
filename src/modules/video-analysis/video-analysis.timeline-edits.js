import { uniqueClipIds, loadClips } from "./video-analysis.clip-list.js";
import {
  findTimelineClipPosition, categoryPayloadFromButton, findTimelineCategoryClips,
} from "./video-analysis.timeline-selection.js";
import { clipStartMs, clipEndMs } from "./services/clipLibraryService.js";
import {
  timelineSelectedClipIds, pushTimelineHistory, clipsForTimelineSelection, validateTimelineMerge,
  mergeTimelineClips, popTimelineHistory,
} from "./services/clipEditingService.js";
import { ensureRuntime } from "./video-analysis.runtime.js";
import { staffTimelineClips, canChangeTag } from "./timeline/timeline.staff.js";
import { toApiClipPayload } from "./services/clipInstanceService.js";
import { normalizeClipInstance } from "./domain/clipInstance.model.js";
import { eventElement } from "./video-analysis.dom-events.js";
import { selectedTimelineRowKeys } from "./timeline/timeline.selection.js";
import { normalizeTimelineLaneMode } from "./services/timelineService.js";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { shouldIgnoreShortcutTarget } from "./services/codingTemplateService.js";

function clipIdsWithout(ids = [], removeIds = []) {
  const removeSet = new Set(uniqueClipIds(removeIds));
  return uniqueClipIds(ids).filter((id) => !removeSet.has(id));
}

function removePendingArchiveClipIdsFromState(state = {}, clipIds = []) {
  const pendingArchiveClipIds = clipIdsWithout(state.timeline?.pendingArchiveClipIds, clipIds);
  return {
    ...state,
    timeline: {
      ...(state.timeline || {}),
      pendingArchiveClipIds,
    },
  };
}

export function clipByIdFromState(state = {}, clipId = "") {
  const targetId = String(clipId || "");
  return (Array.isArray(state.clips) ? state.clips : []).find((clip) => String(clip.id || "") === targetId)
    || (Array.isArray(state.allClips) ? state.allClips : []).find((clip) => String(clip.id || "") === targetId)
    || null;
}

function deletedTimelineNavigationAnchor(state = {}, clipIds = []) {
  const ids = uniqueClipIds(clipIds);
  if (!ids.length) return null;
  const activeId = String(state.selectedClipId || state.timeline?.selectedCategory?.activeClipId || "");
  const anchorId = ids.includes(activeId) ? activeId : ids[0];
  const position = findTimelineClipPosition(state, anchorId);
  const clip = position?.lane?.clips?.[position.clipIndex] || clipByIdFromState(state, anchorId);
  if (!clip?.id || !position?.laneMode || !position?.lane?.label) return null;
  return {
    clipId: String(clip.id || ""),
    laneMode: position.laneMode,
    label: position.lane.label,
    startMs: clipStartMs(clip),
    endMs: clipEndMs(clip),
  };
}

function removeArchivedClipIdsFromState(state = {}, clipIds = [], options = {}) {
  const archivedIds = new Set(uniqueClipIds(clipIds));
  if (!archivedIds.size) return state;
  const filterClips = (clips = []) => (Array.isArray(clips) ? clips.filter((clip) => !archivedIds.has(String(clip.id || ""))) : clips);
  const selectedClipId = archivedIds.has(String(state.selectedClipId || "")) ? "" : state.selectedClipId;
  const timelineClipSelection = timelineSelectedClipIds(state)
    .filter((id) => !archivedIds.has(String(id || "")));
  const pendingArchiveClipIds = uniqueClipIds([
    ...(Array.isArray(state.timeline?.pendingArchiveClipIds) ? state.timeline.pendingArchiveClipIds : []),
    ...archivedIds,
  ]);
  const selectedCategory = options.clearCategory
    ? {}
    : {
        ...(state.timeline?.selectedCategory || {}),
        activeClipId: archivedIds.has(String(state.timeline?.selectedCategory?.activeClipId || ""))
          ? ""
          : state.timeline?.selectedCategory?.activeClipId || "",
      };
  const selectedClipIds = (Array.isArray(state.clipLibrary?.selectedClipIds) ? state.clipLibrary.selectedClipIds : [])
    .filter((id) => !archivedIds.has(String(id || "")));
  const previewQueueIds = (Array.isArray(state.clipLibrary?.previewQueueIds) ? state.clipLibrary.previewQueueIds : [])
    .filter((id) => !archivedIds.has(String(id || "")));
  const previewClipId = archivedIds.has(String(state.clipLibrary?.previewClipId || ""))
    ? previewQueueIds[0] || ""
    : state.clipLibrary?.previewClipId || "";
  return {
    ...state,
    clips: filterClips(state.clips),
    allClips: filterClips(state.allClips),
    selectedClipId,
    timeline: {
      ...(state.timeline || {}),
      selectedClipIds: timelineClipSelection,
      editorOpen: timelineClipSelection.length === 1 ? Boolean(state.timeline?.editorOpen) : false,
      pendingArchiveClipIds,
      navigationAnchor: options.navigationAnchor || state.timeline?.navigationAnchor || null,
      selectedCategory,
    },
    clipLibrary: {
      ...(state.clipLibrary || {}),
      selectedClipIds,
      previewQueueIds,
      previewClipId,
      previewActiveIndex: previewClipId ? Math.max(0, previewQueueIds.indexOf(previewClipId)) : 0,
    },
  };
}

export function afterLibraryArchive(state, id) {
  const next = removePendingArchiveClipIdsFromState(removeArchivedClipIdsFromState(state, [id]), [id]);
  const library = next.clipLibrary;
  const browse = library.browse;
  const visible = browse?.clips?.some(clip => clip.id === id);
  return {
    ...next,
    clipLibrary: {
      ...library,
      deletingId: "",
      selectionAnchor: library.selectionAnchor?.id === id ? null : library.selectionAnchor,
      outputMode: "",
      analysisResults: library.analysisResults?.filter(clip => clip.id !== id) ?? null,
      browse: visible ? {
        ...browse,
        clips: browse.clips.filter(clip => clip.id !== id),
        offset: Math.max(0, (browse.offset || 0) - 1),
      } : browse,
    },
  };
}

export async function archiveTimelineClips(context = {}, clipIds = [], options = {}) {
  const run = ensureRuntime(context);
  const ids = uniqueClipIds(clipIds);
  if (!ids.length) {
    run.store.update((state) => ({ ...state, message: "Select a timeline tag first." }));
    return false;
  }
  const stateBeforeArchive = run.store.getState();
  const archivedClips = ids.map((id) => clipByIdFromState(stateBeforeArchive, id)).filter(Boolean);
  const editable = new Set(staffTimelineClips(stateBeforeArchive).filter(clip => canChangeTag(stateBeforeArchive, clip)).map(clip => clip.id));
  if (ids.some(id => !editable.has(id))) {
    run.store.setState({ message: "Only your own visible tags can be deleted." });
    return false;
  }
  const navigationAnchor = deletedTimelineNavigationAnchor(stateBeforeArchive, ids);
  try {
    run.store.update((state) => ({
      ...removeArchivedClipIdsFromState(state, ids, { ...options, navigationAnchor }),
      status: "saving-clip",
      message: ids.length === 1 ? "Deleting timeline tag." : `Deleting ${ids.length} timeline tags.`,
      error: "",
    }));
    if (ids.length === 1) await run.clips.archive(ids[0]);
    else await run.clips.archiveMany(ids);
    run.store.update((state) => ({
      ...removeArchivedClipIdsFromState(state, ids, { ...options, navigationAnchor }),
      status: "ready",
      message: ids.length === 1 ? "Timeline tag deleted." : `${ids.length} timeline tags deleted.`,
      error: "",
    }));
    await loadClips();
    run.store.update((state) => pushTimelineHistory(
      removePendingArchiveClipIdsFromState(state, ids),
      { type: "archive", clipIds: ids, clips: archivedClips }
    ));
    return true;
  } catch (error) {
    const errorMessage = error.message || "Could not delete timeline tag.";
    run.store.update((state) => ({
      ...removePendingArchiveClipIdsFromState(state, ids),
      status: "loading-clips",
      message: "",
      error: errorMessage,
    }));
    await loadClips();
    run.store.update((state) => ({
      ...state,
      status: "error",
      message: "",
      error: errorMessage,
    }));
    return false;
  }
}

export async function mergeTimelineSelection(context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  const clips = clipsForTimelineSelection(state);
  if (clips.some(clip => !canChangeTag(state, clip))) {
    run.store.setState({ message: "Only your own tags can be merged." });
    return false;
  }
  const validation = validateTimelineMerge(clips);
  if (!validation.ok) {
    run.store.update((current) => ({ ...current, error: validation.reason }));
    return false;
  }
  const sourceClipIds = clips.map((clip) => clip.id).filter(Boolean);
  let savedClip = null;
  try {
    run.store.update((current) => ({ ...current, status: "saving-clip", error: "", message: "Merging clips." }));
    const mergedDraft = mergeTimelineClips(clips);
    const result = await run.clips.save(toApiClipPayload(mergedDraft));
    savedClip = normalizeClipInstance(result.clip || {});
    if (!savedClip.id) throw new Error("Merged clip could not be created.");
    try {
      await run.clips.archiveMany(sourceClipIds);
    } catch (archiveError) {
      await run.clips.archive(savedClip.id).catch(() => {});
      throw archiveError;
    }
    await loadClips();
    run.store.update((current) => pushTimelineHistory({
      ...current,
      status: "ready",
      selectedClipId: savedClip.id,
      timeline: {
        ...(current.timeline || {}),
        selectedClipIds: [savedClip.id],
        editorOpen: false,
        viewMode: "focus",
        selectedCategory: {
          ...(current.timeline?.selectedCategory || {}),
          activeClipId: savedClip.id,
          keyboardDeleteScope: "clip",
        },
      },
      message: `${sourceClipIds.length} clips merged.`,
      error: "",
    }, {
      type: "merge",
      sourceClipIds,
      sourceClips: clips.map(normalizeClipInstance),
      mergedClipId: savedClip.id,
    }));
    return true;
  } catch (error) {
    await loadClips().catch(() => {});
    run.store.update((current) => ({
      ...current,
      status: "error",
      error: error.message || "Could not merge clips.",
    }));
    return false;
  }
}

export async function undoTimelineAction(context = {}) {
  const run = ensureRuntime(context);
  const currentState = run.store.getState();
  const history = Array.isArray(currentState.timeline?.history) ? currentState.timeline.history : [];
  const entry = history.at(-1);
  if (!entry) {
    run.store.update((current) => ({ ...current, message: "Nothing to undo." }));
    return false;
  }
  try {
    run.store.update((current) => ({ ...current, status: "saving-clip", error: "", message: "Undoing timeline change." }));
    let selectedClipIds = [];
    if (entry.type === "archive") {
      await run.clips.restoreMany(entry.clipIds || []);
      selectedClipIds = uniqueClipIds(entry.clipIds || []);
    } else if (entry.type === "merge") {
      await run.clips.restoreMany(entry.sourceClipIds || []);
      await run.clips.archive(entry.mergedClipId);
      selectedClipIds = uniqueClipIds(entry.sourceClipIds || []);
    } else if (entry.type === "trim") {
      await run.clips.trim({
        id: entry.clipId,
        startMs: entry.before?.startMs,
        endMs: entry.before?.endMs,
      });
      selectedClipIds = uniqueClipIds([entry.clipId]);
    } else if (entry.type === "edit") {
      const undoPayload = toApiClipPayload(entry.before || {});
      delete undoPayload.expectedRevision;
      await run.clips.save(undoPayload);
      selectedClipIds = uniqueClipIds([entry.clipId]);
    } else {
      throw new Error("This timeline action cannot be undone.");
    }
    await loadClips();
    run.store.update((current) => {
      const popped = popTimelineHistory(current).state;
      return {
        ...popped,
        status: "ready",
        selectedClipId: selectedClipIds.at(-1) || "",
        timeline: {
          ...(popped.timeline || {}),
          selectedClipIds,
          editorOpen: false,
          selectedCategory: {
            ...(popped.timeline?.selectedCategory || {}),
            activeClipId: selectedClipIds.at(-1) || "",
            keyboardDeleteScope: "clip",
          },
        },
        message: "Timeline change undone.",
        error: "",
      };
    });
    return true;
  } catch (error) {
    run.store.update((current) => ({
      ...current,
      status: "error",
      error: error.message || "Could not undo timeline change.",
    }));
    return false;
  }
}

function isTimelineDeleteKey(event = {}) {
  return ["Delete", "Backspace"].includes(event.key)
    && !event.metaKey
    && !event.ctrlKey
    && !event.altKey
    && !event.shiftKey;
}

function timelineDeleteEventTarget(event = {}, context = {}) {
  const doc = context.doc || document;
  const target = eventElement(event);
  const activeElement = doc.activeElement || null;
  if (!target || target === doc.body || target === doc.documentElement || target === context.win) {
    return activeElement || target;
  }
  return target;
}

function timelineDeleteIntent(event = {}, state = {}, context = {}) {
  const target = timelineDeleteEventTarget(event, context);
  const pickedRows = selectedTimelineRowKeys(state.timeline, normalizeTimelineLaneMode(state.timeline?.laneMode));
  if (pickedRows?.size > 1 && !target?.closest?.(".video-analysis-timeline-module [data-video-analysis-seek]")) return null;
  const categoryButton = target?.closest?.("[data-video-analysis-timeline-category]");
  if (categoryButton) {
    if (categoryButton.dataset.videoAnalysisPlaylistRow) return null;
    const { laneMode, label } = categoryPayloadFromButton(categoryButton);
    const clips = findTimelineCategoryClips(state, laneMode, label);
    return clips.length ? { type: "category", laneMode, label, clipIds: clips.map((clip) => clip.id) } : null;
  }
  const clipButton = target?.closest?.(".video-analysis-timeline-module [data-video-analysis-seek]");
  if (clipButton?.dataset?.videoAnalysisSeek) {
    if (clipButton.closest(".video-analysis-lane")?.querySelector("[data-video-analysis-playlist-row]")) return null;
    return { type: "clip", clipIds: [clipButton.dataset.videoAnalysisSeek] };
  }
  const selectedClipId = String(state.selectedClipId || state.timeline?.selectedCategory?.activeClipId || "");
  if (state.timeline?.selectedCategory?.rowId) return null;
  if (
    state.timeline?.selectedCategory?.keyboardDeleteScope === "category"
    && state.timeline.selectedCategory.laneMode
    && state.timeline.selectedCategory.label
  ) {
    const laneMode = state.timeline.selectedCategory.laneMode;
    const label = state.timeline.selectedCategory.label;
    const clips = findTimelineCategoryClips(state, laneMode, label);
    return clips.length ? { type: "category", laneMode, label, clipIds: clips.map((clip) => clip.id) } : null;
  }
  if (selectedClipId) {
    return { type: "clip", clipIds: [selectedClipId] };
  }
  return null;
}

function confirmTimelineCategoryDelete(intent = {}, context = {}) {
  const count = intent.clipIds?.length || 0;
  if (!count) return Promise.resolve(false);
  return confirmPlatformAction({
    eyebrow: "Video Analysis",
    title: "Delete timeline row?",
    message: `Delete the "${intent.label}" timeline row?\n\n${count} tag${count === 1 ? "" : "s"} will be archived and can be restored with Undo.`,
    confirmLabel: "Delete row",
    tone: "danger",
    win: context.win || window,
  });
}

export function deleteTimelineSelectionByKeyboard(event = {}, context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (state.activeAnalysisRoomTab !== "fs-player" || !isTimelineDeleteKey(event) || shouldIgnoreShortcutTarget(event.target)) return false;
  const intent = timelineDeleteIntent(event, state, context);
  if (!intent) return false;
  event.preventDefault?.();
  event.stopPropagation?.();
  if (intent.type === "category") {
    void confirmTimelineCategoryDelete(intent, context).then((confirmed) => {
      if (!confirmed) return;
      void archiveTimelineClips(context, intent.clipIds, { clearCategory: true });
    });
    return true;
  }
  void archiveTimelineClips(context, intent.clipIds, { clearCategory: false });
  return true;
}
