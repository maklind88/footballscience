import {
  ensureRuntime, intelligenceControls, workspaceTimelineController, loadPresentationSources,
  drawingControls, handleFileSelection, libraryController,
} from "./video-analysis.runtime.js";
import { eventElement } from "./video-analysis.dom-events.js";
import { revealVideoLibrarySearch } from "./controllers/videoLibrarySearchOverlay.js";
import { updateUnitEditorDraft } from "./video-analysis.unit-tags.js";
import { updateMomentHotkey } from "./services/codingHotkeys.js";
import { codingTemplateBuilderPatch } from "./video-analysis.drag.js";
import { updateCodingButtonField, updateCodingButtonMsField } from "./services/codingTemplateService.js";
import {
  createDefaultPresentation, defaultShareTargets, updatePresentationSection, updatePresentationItem,
} from "./services/presentationService.js";
import { closeClipLibraryFacet, clipLibraryFacetPatch } from "./controllers/clipLibraryFacetControls.js";
import { getRoot } from "./video-analysis.context.js";
import { revealClipLibrarySearchOverlay } from "./controllers/clipLibrarySearchOverlay.js";
import { loadClips } from "./video-analysis.clip-list.js";
import { updateReviewSectionNote } from "./services/reviewSessionService.js";
import { preserveTimelineViewport } from "./timeline/timeline.viewport.js";
import { clipLibrarySavedFilterEntries } from "./services/clipLibraryService.js";
import { tagPanelId } from "./services/tagPanelCatalogService.js";
import { setPlaybackRate } from "./video-analysis.playback.js";
import { loadPresentation } from "./video-analysis.presentations.js";
import { findScheduleCandidate } from "./services/videoLibraryService.js";
import { saveDraftClip } from "./video-analysis.tag-moments.js";
import { selectPlayers } from "./services/trainingSession.js";

export function handleInput(event, context = {}) {
  const run = ensureRuntime(context);
  const target = eventElement(event);
  if (!target?.closest) return false;
  if (intelligenceControls(context).handleInput(event)) return true;
  if (workspaceTimelineController(context).handleInput(event)) return true;
  const libraryFilter = target.closest("[data-video-analysis-library-filter]");
  if (libraryFilter) {
    revealVideoLibrarySearch(libraryFilter);
    const key = libraryFilter.dataset.videoAnalysisLibraryFilter;
    const value = libraryFilter.value;
    run.store.update((state) => ({
      ...state,
      library: {
        ...(state.library || {}),
        filters: { ...(state.library?.filters || {}), [key]: value },
      },
    }));
    return true;
  }
  const draftField = target.closest("[data-video-analysis-draft]");
  if (draftField) {
    const key = draftField.dataset.videoAnalysisDraft;
    run.store.update((state) => ({ ...state, draft: { ...state.draft, [key]: draftField.value } }));
    return true;
  }
  const templateField = target.closest("[data-video-analysis-template-field]");
  if (templateField) {
    const key = templateField.dataset.videoAnalysisTemplateField;
    run.store.update((state) => ({
      ...state,
      template: { ...(state.template || {}), [key]: templateField.value },
      codingSession: { ...(state.codingSession || {}), templateDirty: true },
    }));
    return true;
  }
  const templateBuilderField = target.closest("[data-video-analysis-template-builder-field]");
  if (templateBuilderField) {
    const key = templateBuilderField.dataset.videoAnalysisTemplateBuilderField;
    run.store.update((state) => ({
      ...state,
      codingSession: {
        ...(state.codingSession || {}),
        templateBuilder: {
          ...(state.codingSession?.templateBuilder || {}),
          [key]: templateBuilderField.value,
        },
      },
    }));
    return true;
  }
  const unitEditorField = target.closest("[data-video-analysis-unit-editor-name]");
  if (unitEditorField) {
    return updateUnitEditorDraft(unitEditorField.dataset.videoAnalysisUnitEditorName, unitEditorField.value, context);
  }
  const momentHotkey = target.closest("[data-video-analysis-moment-hotkey]");
  if (momentHotkey) {
    run.store.update((state) => ({
      ...state,
      template: updateMomentHotkey(state.template || {}, momentHotkey.dataset.videoAnalysisMomentHotkey, momentHotkey.value),
      codingSession: codingTemplateBuilderPatch(state, {}, true),
    }));
    return true;
  }
  const buttonField = target.closest("[data-video-analysis-button-field]");
  if (buttonField) {
    const [buttonId, fieldName] = String(buttonField.dataset.videoAnalysisButtonField || "").split(":");
    run.store.update((state) => ({
      ...state,
      template: updateCodingButtonField(state.template || {}, buttonId, fieldName, buttonField.value),
      codingSession: codingTemplateBuilderPatch(state, { selectedButtonId: buttonId }, true),
    }));
    return true;
  }
  const buttonMsField = target.closest("[data-video-analysis-button-ms-field]");
  if (buttonMsField) {
    const [buttonId, fieldName, mode] = String(buttonMsField.dataset.videoAnalysisButtonMsField || "").split(":");
    run.store.update((state) => ({
      ...state,
      template: updateCodingButtonMsField(state.template || {}, buttonId, fieldName, buttonMsField.value, mode),
      codingSession: codingTemplateBuilderPatch(state, { selectedButtonId: buttonId }, true),
    }));
    return true;
  }
  const presentationTitle = target.closest("[data-video-analysis-presentation-title]");
  if (presentationTitle) {
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        current: { ...(state.presentation?.current || createDefaultPresentation()), title: presentationTitle.value },
      },
    }));
    return true;
  }
  const presentationNotes = target.closest("[data-video-analysis-presentation-notes]");
  if (presentationNotes) {
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        current: { ...(state.presentation?.current || createDefaultPresentation()), notes: presentationNotes.value },
      },
    }));
    return true;
  }
  const smartDraft = target.closest("[data-video-analysis-smart-draft]");
  if (smartDraft) {
    const key = smartDraft.dataset.videoAnalysisSmartDraft;
    run.store.update((state) => {
      const draft = { ...(state.presentation?.smartCollectionDraft || {}), [key]: smartDraft.value };
      if (key === "visibility" && !state.presentation?.sharePanelTargetId) {
        draft.shareTargets = defaultShareTargets(smartDraft.value);
      }
      return {
        ...state,
        presentation: {
          ...(state.presentation || {}),
          smartCollectionDraft: draft,
        },
      };
    });
    return true;
  }
  const presentationShareDraft = target.closest("[data-video-analysis-presentation-share-draft]");
  if (presentationShareDraft) {
    const key = presentationShareDraft.dataset.videoAnalysisPresentationShareDraft;
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        presentationAccessOpen: true,
        presentationShareDraft: {
          ...(state.presentation?.presentationShareDraft || {}),
          [key]: presentationShareDraft.value,
        },
      },
    }));
    return true;
  }
  const presentationLibrarySearch = target.closest("[data-video-analysis-presentation-library-search]");
  if (presentationLibrarySearch) {
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        librarySearch: presentationLibrarySearch.value,
        libraryPage: 0,
      },
    }));
    return true;
  }
  const playlistSort = target.closest("[data-playlist-library-sort]");
  if (playlistSort) {
    run.store.update(state => ({ ...state, presentation: { ...state.presentation, librarySort: playlistSort.value, libraryPage: 0 } }));
    return true;
  }
  const miniGamePrincipleSearch = target.closest("[data-video-analysis-mg-principle-search]");
  if (miniGamePrincipleSearch) {
    run.store.update((state) => ({
      ...state,
      codingSession: {
        ...(state.codingSession || {}),
        miniGamePrinciplePickerOpen: true,
        miniGamePrincipleSearch: miniGamePrincipleSearch.value,
      },
    }));
    return true;
  }
  const presentationFilter = target.closest("[data-video-analysis-presentation-filter]");
  if (presentationFilter) {
    const key = presentationFilter.dataset.videoAnalysisPresentationFilter;
    const filters = { ...(run.store.getState().presentation?.sourceFilters || {}), offset: 0, [key]: presentationFilter.value };
    loadPresentationSources(filters, { silent: true });
    return true;
  }
  const presentationSectionTitle = target.closest("[data-video-analysis-presentation-section-title]");
  if (presentationSectionTitle) {
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        current: updatePresentationSection(
          state.presentation?.current,
          presentationSectionTitle.dataset.videoAnalysisPresentationSectionTitle,
          { title: presentationSectionTitle.value }
        ),
      },
    }));
    return true;
  }
  const presentationSectionNote = target.closest("[data-video-analysis-presentation-section-note]");
  if (presentationSectionNote) {
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        current: updatePresentationSection(
          state.presentation?.current,
          presentationSectionNote.dataset.videoAnalysisPresentationSectionNote,
          { coachNote: presentationSectionNote.value }
        ),
      },
    }));
    return true;
  }
  const presentationItemTitle = target.closest("[data-video-analysis-presentation-item-title]");
  if (presentationItemTitle) {
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        current: updatePresentationItem(
          state.presentation?.current,
          presentationItemTitle.dataset.videoAnalysisPresentationItemTitle,
          { customTitle: presentationItemTitle.value }
        ),
      },
    }));
    return true;
  }
  const presentationItemNote = target.closest("[data-video-analysis-presentation-item-note]");
  if (presentationItemNote) {
    run.store.update((state) => ({
      ...state,
      presentation: {
        ...(state.presentation || {}),
        current: updatePresentationItem(
          state.presentation?.current,
          presentationItemNote.dataset.videoAnalysisPresentationItemNote,
          { coachNote: presentationItemNote.value }
        ),
      },
    }));
    return true;
  }
  const drawingField = target.closest("[data-video-analysis-drawing-field]");
  if (drawingField) {
    const key = drawingField.dataset.videoAnalysisDrawingField;
    if (key === "text") drawingControls(context).updateSelectedLayer({ text: drawingField.value });
    else {
      run.store.update((state) => ({
        ...state,
        presentation: {
          ...(state.presentation || {}),
          drawingDraft: {
            ...(state.presentation?.drawingDraft || {}),
            [key]: drawingField.value,
          },
        },
      }));
    }
    return true;
  }
  const filterField = target.closest("[data-video-analysis-filter]");
  if (filterField) {
    const key = filterField.dataset.videoAnalysisFilter;
    if (filterField.closest("[data-video-analysis-clip-library]")) {
      if (!event.isComposing) {
        if (key === "search") {
          closeClipLibraryFacet(getRoot(context), filterField);
          revealClipLibrarySearchOverlay(filterField);
        }
        run.clipBrowser.load({ [key]: filterField.value }, { debounce: key === "search" });
      }
      return true;
    }
    const filters = { ...run.store.getState().filters, [key]: filterField.value };
    loadClips(filters);
    return true;
  }
  const timelineField = target.closest("[data-video-analysis-timeline]");
  if (timelineField) {
    const key = timelineField.dataset.videoAnalysisTimeline;
    run.store.update((state) => ({ ...state, timeline: { ...(state.timeline || {}), [key]: timelineField.value } }));
    return true;
  }
  const reviewNote = target.closest("[data-video-analysis-review-note]");
  if (reviewNote) {
    run.store.update((state) => ({
      ...state,
      reviewSections: updateReviewSectionNote(state.reviewSections, reviewNote.dataset.videoAnalysisReviewNote, reviewNote.value),
    }));
    return true;
  }
  return false;
}

export function handleChange(event, context = {}) {
  const run = ensureRuntime(context);
  const target = eventElement(event);
  if (!target?.closest) return false;
  if (target.matches("[data-fs-match-players]")) {
    run.store.update(state => state.savingPlayers ? state : selectPlayers(state, { bib: target.value }));
    getRoot(context)?.querySelector("[data-fs-match-players]")?.focus({ preventScroll: true });
    return true;
  }
  if (target.matches("[data-fs-skip-repeats]")) {
    const restore = preserveTimelineViewport(getRoot(context));
    run.store.update(state => ({ ...state, timeline: { ...state.timeline, skipRepeats: target.checked } }));
    restore();
    getRoot(context).querySelector("[data-fs-skip-repeats]")?.focus({ preventScroll: true });
    return true;
  }
  if (target.matches("[data-video-analysis-clip-library-group]")) {
    run.store.update(state => ({ ...state, clipLibrary: { ...state.clipLibrary, groupBy: target.value } }));
    getRoot(context)?.querySelector("[data-video-analysis-clip-library-group]")?.focus({ preventScroll: true });
    return true;
  }
  if (target.matches("[data-clip-library-saved-filter]")) {
    const saved = clipLibrarySavedFilterEntries(run.store.getState()).find(item => item.id === target.value);
    if (saved) {
      run.store.update(state => ({ ...state, clipLibrary: { ...state.clipLibrary, savedFilterId: saved.id } }));
      run.clipBrowser.load(saved.filters, { replace: true });
    }
    return true;
  }
  if (target.matches("[data-clip-facet-value]")) {
    const patch = clipLibraryFacetPatch(target);
    if (patch) run.clipBrowser.load(patch);
    return true;
  }
  // The search field already handled input; replacing it during paint can fire change on blur.
  if (target.matches('[data-clip-library-search] [data-video-analysis-filter="search"]')) return true;
  const panelSelect = target.closest("[data-video-analysis-select-tag-panel]");
  if (panelSelect) {
    const id = panelSelect.value;
    panelSelect.value = tagPanelId(run.store.getState().template);
    void run.tagPanels.changePanel("select", id).then(changed => {
      if (changed && panelSelect.dataset.videoAnalysisSelectTagPanel === "code") {
        getRoot(context)?.querySelector('[data-video-analysis-select-tag-panel="code"]')?.focus({ preventScroll: true });
      }
    });
    return true;
  }
  if (run.mediaRuntime.controller.handleChange(event)) return true;
  if (run.spatialRuntime.controller.handleChange(event)) return true;
  if (run.trackingRuntime.controller.handleChange(event)) return true;
  if (intelligenceControls(context).handleChange(event)) return true;
  if (workspaceTimelineController(context).handleChange(event)) return true;
  const fileInput = target.closest("[data-video-analysis-file]");
  if (fileInput?.files?.[0]) {
    handleFileSelection(fileInput.files[0], context, { reconnect: fileInput.dataset.videoAnalysisReconnect === "1" });
    delete fileInput.dataset.videoAnalysisReconnect;
    fileInput.value = "";
    return true;
  }
  const playbackRateSelect = target.closest("[data-video-analysis-playback-rate-select]");
  if (playbackRateSelect) {
    return setPlaybackRate(context, playbackRateSelect.value || 1);
  }
  const timelineLaneSelect = target.closest("[data-video-analysis-timeline-lane-select]");
  if (timelineLaneSelect) {
    run.store.update((state) => ({
      ...state,
      timeline: {
        ...(state.timeline || {}),
        laneMode: timelineLaneSelect.value || "all",
        tagFilterOpen: false,
        selectedCategory: {
          laneMode: "",
          label: "",
          viewOpen: false,
          menuOpen: false,
          menuX: 0,
          menuY: 0,
        },
      },
    }));
    return true;
  }
  const presentationLoad = target.closest("[data-video-analysis-presentation-load]");
  if (presentationLoad) {
    if (presentationLoad.value) loadPresentation(presentationLoad.value);
    return true;
  }
  const scheduleLink = target.closest("[data-video-analysis-link-schedule]");
  if (scheduleLink) {
    const matchId = scheduleLink.dataset.videoAnalysisLinkSchedule;
    const candidate = findScheduleCandidate(run.store.getState(), scheduleLink.value);
    libraryController().saveMatchLink(matchId, candidate ? {
      scheduleEventId: candidate.scheduleEventId,
      scheduleDayKey: candidate.scheduleDayKey,
      matchDate: candidate.matchDate,
      eventType: candidate.eventType,
      opponent: candidate.opponent,
    } : { scheduleEventId: "", scheduleDayKey: "", matchDate: "", eventType: "training" }, context);
    return true;
  }
  const dateLink = target.closest("[data-video-analysis-link-date]");
  if (dateLink) {
    libraryController().saveMatchLink(dateLink.dataset.videoAnalysisLinkDate, {
      matchDate: dateLink.value,
      scheduleDayKey: dateLink.value,
      scheduleEventId: "",
    }, context);
    return true;
  }
  const typeLink = target.closest("[data-video-analysis-link-type]");
  if (typeLink) {
    libraryController().saveMatchLink(typeLink.dataset.videoAnalysisLinkType, { eventType: typeLink.value }, context);
    return true;
  }
  const clipLibrarySelect = target.closest("[data-video-analysis-clip-library-select]");
  if (clipLibrarySelect) {
    const clipId = String(clipLibrarySelect.dataset.videoAnalysisClipLibrarySelect || "").trim();
    if (!clipId) return true;
    run.store.update((state) => {
      const selected = new Set((Array.isArray(state.clipLibrary?.selectedClipIds) ? state.clipLibrary.selectedClipIds : [])
        .map((id) => String(id || ""))
        .filter(Boolean));
      if (clipLibrarySelect.checked) selected.add(clipId);
      else selected.delete(clipId);
      return {
        ...state,
        clipLibrary: {
          ...(state.clipLibrary || {}),
          selectedClipIds: [...selected],
        },
      };
    });
    return true;
  }
  return handleInput(event, context);
}

export function handleSubmit(event, context = {}) {
  if (intelligenceControls(context).handleSubmit(event)) return true;
  const target = eventElement(event);
  if (!target?.closest("[data-video-analysis-form]")) return false;
  event.preventDefault();
  saveDraftClip(context);
  return true;
}
