import { moveSessionClock } from "./services/trainingSession.js";
import { trimClipDraft, normalizeTimelineLaneMode } from "./services/timelineService.js";
import { preserveTimelineViewport } from "./timeline/timeline.viewport.js";
import { getRoot, videoElement } from "./video-analysis.context.js";
import {
  clearTimelineClipSelection, timelineSelectedClipIds, updateTimelineClipSelection,
} from "./services/clipEditingService.js";
import { trimSelectedClipByKeyboard } from "./video-analysis.clip-trim.js";
import {
  mergeTimelineSelection, archiveTimelineClips, deleteSelectedTimelineRows, undoTimelineAction,
} from "./video-analysis.timeline-edits.js";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { selectedClipFromPresentationSources, addClipsToPresentation } from "./video-analysis.clip-preview.js";
import { timelineClipEditor } from "./video-analysis.runtime.js";
import { seekVideoToMs } from "./services/videoPlaybackService.js";
import { activeVideoTimeFromMatchMs } from "./services/mediaProductionService.js";
import { selectedRowsForDeletion, selectTimelineGroup, selectTimelineRows } from "./timeline/timeline.selection.js";
import { loadClips } from "./video-analysis.clip-list.js";
import {
  categoryPayloadFromButton, findTimelineCategoryClips, selectTimelineCategoryClip,
} from "./video-analysis.timeline-selection.js";
import {
  addClipToPresentation, createDefaultPresentation, presentationQueue,
} from "./services/presentationService.js";
import { UNHANDLED_CLICK } from "./video-analysis.dom-events.js";

export function handleTimelineClick({ event, target, context, run }) {
  const trimButton = target.closest("[data-video-analysis-trim]");
  if (trimButton) {
    const [edge, delta] = String(trimButton.dataset.videoAnalysisTrim || "").split(":");
    run.store.update((state) => ({ ...state, draft: trimClipDraft(state.draft, edge, Number(delta || 0)) }));
    return true;
  }
  const timelineViewButton = target.closest("[data-video-analysis-timeline-view]");
  if (timelineViewButton) {
    const viewMode = timelineViewButton.dataset.videoAnalysisTimelineView === "focus" ? "focus" : "overview";
    run.store.update((state) => ({
      ...state,
      timeline: {
        ...(state.timeline || {}),
        viewMode,
      },
    }));
    return true;
  }
  const timelineZoomButton = target.closest("[data-video-analysis-timeline-zoom]");
  if (timelineZoomButton) {
    run.store.update((state) => ({
      ...state,
      timeline: {
        ...(state.timeline || {}),
        zoom: Math.min(6, Math.max(1, Number(state.timeline?.zoom || 1) + Number(timelineZoomButton.dataset.videoAnalysisTimelineZoom || 0))),
      },
    }));
    return true;
  }
  if (target.closest("[data-video-analysis-timeline-clear-selection]")) {
    const restore = preserveTimelineViewport(getRoot(context));
    run.store.update((state) => clearTimelineClipSelection(state));
    restore();
    return true;
  }
  const timelineNudgeButton = target.closest("[data-video-analysis-timeline-nudge]");
  if (timelineNudgeButton) {
    const [edge, deltaMs] = String(timelineNudgeButton.dataset.videoAnalysisTimelineNudge || "").split(":");
    return trimSelectedClipByKeyboard(context, { edge, deltaMs: Number(deltaMs || 0) });
  }
  if (target.closest("[data-video-analysis-timeline-merge]")) {
    void mergeTimelineSelection(context);
    return true;
  }
  if (target.closest("[data-fs-delete-rows], [data-video-analysis-timeline-delete-selection]")) {
    const state = run.store.getState();
    const selection = selectedRowsForDeletion(state);
    if (target.closest("[data-fs-delete-rows]") || (selection && !state.timeline.rowSelection.individual.length)) {
      void deleteSelectedTimelineRows(context, selection);
      return true;
    }
    const clipIds = timelineSelectedClipIds(state);
    if (!clipIds.length) return true;
    void confirmPlatformAction({
      eyebrow: "Video Analysis",
      title: clipIds.length === 1 ? "Delete timeline tag?" : "Delete selected timeline tags?",
      message: `${clipIds.length} tag${clipIds.length === 1 ? "" : "s"} will be archived and can be restored with Undo.`,
      confirmLabel: "Delete",
      tone: "danger",
      win: context.win || window,
    }).then((confirmed) => {
      if (confirmed) void archiveTimelineClips(context, clipIds);
    });
    return true;
  }
  if (target.closest("[data-video-analysis-timeline-undo]")) {
    void undoTimelineAction(context);
    return true;
  }
  const seekButton = target.closest("[data-video-analysis-seek]");
  if (seekButton) {
    const state = run.store.getState();
    const clip = selectedClipFromPresentationSources(state, seekButton.dataset.videoAnalysisSeek);
    if (seekButton.matches(".video-analysis-clip-block") && timelineClipEditor(context).handleClipClick(event, clip, seekButton)) return true;
    const restoreViewport = seekButton.matches(".video-analysis-clip-block") ? preserveTimelineViewport(getRoot(context)) : null;
    const startMs = clip?.startMs ?? clip?.start_ms ?? 0;
    if (clip?.id) seekVideoToMs(videoElement(context), activeVideoTimeFromMatchMs(state, startMs));
    const toggleSelection = Boolean(event.shiftKey || event.metaKey || event.ctrlKey);
    run.store.update((current) => {
      const selectedState = clip?.id
        ? seekButton.matches(".video-analysis-clip-block")
          ? selectTimelineGroup(current, [clip], { toggle: toggleSelection })
          : updateTimelineClipSelection(current, clip.id, { toggle: toggleSelection })
        : current;
      return {
        ...moveSessionClock(selectedState, startMs),
        timeline: {
        ...(selectedState.timeline || {}),
        playheadMs: Math.max(0, Math.round(Number(startMs || 0))),
        selectedCategory: {
          ...(selectedState.timeline?.selectedCategory || {}),
          keyboardDeleteScope: "clip",
        },
      },
      presentation: {
        ...(selectedState.presentation || {}),
        selectedClipId: clip?.id || selectedState.presentation?.selectedClipId || "",
      },
      };
    });
    restoreViewport?.();
    return true;
  }
  const tagFilterTrigger = target.closest("[data-video-analysis-tag-filter-trigger]");
  if (tagFilterTrigger) {
    run.store.update((state) => ({
      ...state,
      timeline: {
        ...(state.timeline || {}),
        laneMode: "all",
        tagFilterOpen: true,
      },
    }));
    return true;
  }
  if (target.closest("[data-video-analysis-tag-filter-close]")) {
    run.store.update((state) => ({
      ...state,
      timeline: {
        ...(state.timeline || {}),
        tagFilterOpen: false,
      },
    }));
    return true;
  }
  const tagFilterButton = target.closest("[data-video-analysis-tag-filter]");
  if (tagFilterButton) {
    const kind = tagFilterButton.dataset.videoAnalysisTagFilterKind || "";
    const value = tagFilterButton.dataset.videoAnalysisTagFilterValue || "";
    if (kind === "tag" || kind === "ownerId") {
      loadClips({ ...run.store.getState().filters, [kind]: value });
    }
    return true;
  }
  const categorySelectButton = target.closest("[data-video-analysis-timeline-category]");
  if (categorySelectButton) {
    const { laneMode, label, rowId } = categoryPayloadFromButton(categorySelectButton);
    const clips = findTimelineCategoryClips(run.store.getState(), laneMode, label, rowId);
    if (timelineClipEditor(context).handleRowClick(event, clips, categorySelectButton)) return true;
    const restoreViewport = preserveTimelineViewport(getRoot(context));
    const toggle = Boolean(event.metaKey || event.ctrlKey || event.shiftKey);
    const mode = normalizeTimelineLaneMode(laneMode);
    const key = categorySelectButton.dataset.videoAnalysisRowDrag;
    run.store.update(current => key && !rowId
      ? selectTimelineRows(current, [{ key, label, clips }], { laneMode: mode, toggle })
      : selectTimelineGroup(current, clips, { toggle, category: { laneMode: mode, label, rowId } }));
    restoreViewport();
    return true;
  }
  const categoryCloseButton = target.closest("[data-video-analysis-timeline-category-close]");
  if (categoryCloseButton) {
    run.store.update((state) => ({
      ...state,
      timeline: {
        ...(state.timeline || {}),
        selectedCategory: {
          ...(state.timeline?.selectedCategory || {}),
          viewOpen: false,
          menuOpen: false,
        },
      },
    }));
    return true;
  }
  const categoryStepButton = target.closest("[data-video-analysis-timeline-category-step]");
  if (categoryStepButton) {
    const { laneMode, label } = categoryPayloadFromButton(categoryStepButton);
    return selectTimelineCategoryClip(context, laneMode, label, Number(categoryStepButton.dataset.videoAnalysisTimelineCategoryStep || 0));
  }
  const categoryPlayButton = target.closest("[data-video-analysis-timeline-category-play]");
  if (categoryPlayButton) {
    const { laneMode, label } = categoryPayloadFromButton(categoryPlayButton);
    return selectTimelineCategoryClip(context, laneMode, label, 0);
  }
  const categoryOpenButton = target.closest("[data-video-analysis-timeline-category-open]");
  if (categoryOpenButton) {
    const { laneMode, label } = categoryPayloadFromButton(categoryOpenButton);
    run.store.update((state) => {
      const currentCategory = state.timeline?.selectedCategory || {};
      const normalizedLaneMode = normalizeTimelineLaneMode(laneMode);
      const isSame = currentCategory.laneMode === normalizedLaneMode && currentCategory.label === label;
      return {
        ...state,
        timeline: {
          ...(state.timeline || {}),
          selectedCategory: {
            laneMode: normalizedLaneMode,
            label,
            viewOpen: isSame ? !currentCategory.viewOpen : true,
            menuOpen: true,
            menuX: currentCategory.menuX || 12,
            menuY: currentCategory.menuY || 12,
            activeClipId: currentCategory.activeClipId || state.selectedClipId || "",
          },
        },
      };
    });
    return true;
  }
  const categoryAddSelectedButton = target.closest("[data-video-analysis-timeline-category-add-selected]");
  if (categoryAddSelectedButton) {
    const { laneMode, label } = categoryPayloadFromButton(categoryAddSelectedButton);
    run.store.update((state) => {
      const clips = findTimelineCategoryClips(state, laneMode, label);
      const activeClipId = state.timeline?.selectedCategory?.activeClipId || state.selectedClipId || clips[0]?.id || "";
      const clip = clips.find((item) => item.id === activeClipId) || clips[0];
      const sectionId = state.presentation?.activeSectionId || state.presentation?.current?.sections?.[0]?.id || "";
      const current = clip ? addClipToPresentation(state.presentation?.current || createDefaultPresentation(), sectionId, clip) : state.presentation?.current;
      const item = presentationQueue(current).find((entry) => entry.clipId === clip?.id);
      return {
        ...state,
        message: clip ? "Selected clip added to Presentation." : "No selected clip in this category.",
        presentation: {
          ...(state.presentation || {}),
          current,
          activeSectionId: sectionId,
          selectedItemId: item?.id || state.presentation?.selectedItemId || "",
          selectedClipId: clip?.id || state.presentation?.selectedClipId || "",
        },
      };
    });
    return true;
  }
  const categoryAddButton = target.closest("[data-video-analysis-timeline-category-add-presentation]");
  if (categoryAddButton) {
    const { laneMode, label } = categoryPayloadFromButton(categoryAddButton);
    run.store.update((state) => {
      const clips = findTimelineCategoryClips(state, laneMode, label);
      const sectionId = state.presentation?.activeSectionId || state.presentation?.current?.sections?.[0]?.id || "";
      const current = addClipsToPresentation(state.presentation?.current || createDefaultPresentation(), sectionId, clips);
      const firstItem = presentationQueue(current).find((item) => item.clipId === clips[0]?.id);
      return {
        ...state,
        message: clips.length ? `${clips.length} clips added to Presentation.` : "No clips in this category.",
        presentation: {
          ...(state.presentation || {}),
          current,
          activeSectionId: sectionId,
          selectedItemId: firstItem?.id || state.presentation?.selectedItemId || "",
          selectedClipId: clips[0]?.id || state.presentation?.selectedClipId || "",
        },
      };
    });
    return true;
  }
  return UNHANDLED_CLICK;
}
