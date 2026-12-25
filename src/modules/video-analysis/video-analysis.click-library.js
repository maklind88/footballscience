import {
  clipsForClipLibrary, buildClipLibraryClipOrder, clipLibraryGroupBy, clipMatchesLibraryGroup,
  clipLibraryBrowseFilters, clipLibrarySavedSearchTitle,
} from "./services/clipLibraryService.js";
import {
  selectedClipFromPresentationSources, clipLibraryPreviewPatch, presentationFromClipLibrarySelection,
  addClipsToPresentation,
} from "./video-analysis.clip-preview.js";
import {
  addClipToPresentation, presentationQueue, createDefaultPresentation,
} from "./services/presentationService.js";
import { addClipToReviewSection, buildReviewSessionPayload } from "./services/reviewSessionService.js";
import { openClipLibraryPlayerShare } from "./controllers/clipLibraryPlayerShare.js";
import { selectLibraryRow } from "./controllers/clipLibrarySelection.js";
import { deleteLibraryClip } from "./controllers/clipLibraryDelete.js";
import { openClipLibraryPlaylistDialog } from "./controllers/clipLibraryPlaylistDialog.js";
import {
  timelineClipEditor, libraryController, loadPresentationSources, intelligenceControls, playlistLibrary,
} from "./video-analysis.runtime.js";
import { clipMatchesActiveVideo } from "./services/clipAnalysisFactService.js";
import { pauseFsPlayerPlayback } from "./video-analysis.shuttle.js";
import { UNHANDLED_CLICK } from "./video-analysis.dom-events.js";
import { loadClips } from "./video-analysis.clip-list.js";
import { normalizeClipInstance } from "./domain/clipInstance.model.js";
import { replaceClipInState } from "./video-analysis.clip-trim.js";
import { resolveMatrixConfig } from "./services/clipAnalyticsService.js";
import { openClipLibrarySaveFilterDialog } from "./controllers/clipLibrarySaveFilterDialog.js";
import { getRoot, runtime } from "./video-analysis.context.js";
import { savedSearchTitle } from "./services/clipIntelligenceService.js";

export function handleLibraryPreviewClick({ event, target, context, run }) {
  const remove = target.closest("[data-clip-library-delete]");
  if (remove) {
    const { sessionRevision } = run.store.getState();
    void deleteLibraryClip(remove, run, () => runtime === run && run.store.getState().sessionRevision === sessionRevision);
    return true;
  }
  const row = target.closest(".video-analysis-clip-library-card");
  if (row && !target.closest(".video-analysis-clip-library-card__actions")
    && (event.metaKey || event.ctrlKey || event.shiftKey)) {
    event.preventDefault();
    selectLibraryRow(row, run.store, event);
    return true;
  }
  const add = target.closest("[data-clip-library-add]");
  if (add) {
    const state = run.store.getState();
    const clip = clipsForClipLibrary(state).find(item => item.id === add.dataset.clipLibraryAdd);
    if (clip && state.canEdit) openClipLibraryPlaylistDialog({
      trigger: add, clip, run, library: playlistLibrary(context),
      isCurrent: () => runtime === run && run.store.getState().sessionRevision === state.sessionRevision,
    });
    return true;
  }
  const reviewButton = target.closest("[data-video-analysis-review]");
  if (reviewButton) {
    const clipId = reviewButton.dataset.videoAnalysisReview;
    run.store.update((state) => {
      if (state.activeAnalysisRoomTab === "presentation" || state.activeAnalysisRoomTab === "match-report") {
        const clip = state.activeAnalysisRoomTab === "match-report"
          ? clipsForClipLibrary(state).find(item => item.id === clipId) : selectedClipFromPresentationSources(state, clipId);
        if (!clip) return state;
        const sectionId = state.presentation?.activeSectionId || state.presentation?.current?.sections?.[0]?.id || "";
        const current = addClipToPresentation(state.presentation?.current, sectionId, clip);
        const item = presentationQueue(current).find((entry) => entry.clipId === clipId);
        return {
          ...state,
          selectedClipId: clipId,
          message: "Clip added to presentation.",
          presentation: {
            ...(state.presentation || {}),
            current,
            selectedItemId: item?.id || state.presentation?.selectedItemId || "",
            selectedClipId: clipId,
          },
        };
      }
      return {
        ...state,
        selectedClipId: clipId,
        reviewSections: addClipToReviewSection(state.reviewSections, state.activeReviewSectionId, clipId),
        message: "Clip added to presentation.",
      };
    });
    return true;
  }
  const shareLibraryClip = target.closest("[data-clip-library-share]:not(:disabled)");
  if (shareLibraryClip) {
    const clip = clipsForClipLibrary(run.store.getState()).find(item => item.id === shareLibraryClip.dataset.clipLibraryShare);
    return openClipLibraryPlayerShare({ clip, trigger: shareLibraryClip, repository: run.mediaProduction,
      getState: () => run.store.getState(), getContext: () => run.context || context });
  }
  const clipLibraryPlayButton = target.closest("[data-video-analysis-clip-library-play]");
  const libraryClipOpen = target.closest("[data-clip-library-open-clip]") || (!target.closest("button, input, label, a")
    ? target.closest(".video-analysis-clip-library-card")?.querySelector("[data-clip-library-open-clip]") : null);
  if (libraryClipOpen) {
    const clip = clipsForClipLibrary(run.store.getState()).find(item => item.id === libraryClipOpen.dataset.clipLibraryOpenClip);
    return timelineClipEditor(context).open(clip, libraryClipOpen);
  }
  if (clipLibraryPlayButton) {
    const clipId = clipLibraryPlayButton.dataset.videoAnalysisClipLibraryPlay || "";
    run.store.update((state) => {
      const clip = clipsForClipLibrary(state).find((entry) => String(entry.id || "") === clipId);
      if (!clipMatchesActiveVideo(clip, state)) {
        return { ...state, message: "Open this clip source before playback." };
      }
      return {
        ...state,
        ...clipLibraryPreviewPatch(state, [clipId], 0),
      };
    });
    return true;
  }
  const clipLibrarySourceButton = target.closest("[data-video-analysis-clip-library-open-source]");
  if (clipLibrarySourceButton) {
    const matchId = clipLibrarySourceButton.dataset.videoAnalysisClipLibraryOpenSource || "";
    pauseFsPlayerPlayback(context);
    const controller = libraryController();
    controller.loadLibrary({ silent: true }).then(() => (
      controller.openLibraryItem(`match:${matchId}`, context, { activeTab: "fs-player" })
    )).then((opened) => {
      if (!opened) controller.openLibraryView(context);
    }).catch((error) => {
      run.store.setState({ error: error.message || "Could not open the clip source." });
    });
    return true;
  }
  const playSelected = target.closest("[data-video-analysis-clip-library-play-selected]");
  if (playSelected) {
    const state = run.store.getState();
    const clips = clipsForClipLibrary(state);
    const selected = new Set(state.clipLibrary.selectedClipIds);
    const byId = new Map(clips.map(clip => [clip.id, clip]));
    const queue = buildClipLibraryClipOrder(clips, clipLibraryGroupBy(state))
      .filter(id => selected.has(id)).map(id => byId.get(id));
    if (queue.length) timelineClipEditor(context).open(queue[0], playSelected, queue);
    return true;
  }
  if (target.closest("[data-video-analysis-clip-library-compare]")) {
    run.store.update((state) => ({
      ...state,
      clipLibrary: {
        ...(state.clipLibrary || {}),
        outputMode: "comparison",
      },
      message: "",
    }));
    return true;
  }
  if (target.closest("[data-video-analysis-clip-library-close-output]")) {
    run.store.update((state) => ({
      ...state,
      clipLibrary: {
        ...(state.clipLibrary || {}),
        outputMode: "",
      },
    }));
    return true;
  }
  const createLibraryOutput = target.closest(
    "[data-video-analysis-clip-library-create-playlist], [data-video-analysis-clip-library-build-report]"
  );
  if (createLibraryOutput) {
    const kind = createLibraryOutput.hasAttribute("data-video-analysis-clip-library-build-report") ? "report" : "playlist";
    run.store.update((state) => {
      const output = presentationFromClipLibrarySelection(state, kind);
      const firstItem = presentationQueue(output.current)[0];
      if (!output.clips.length) return { ...state, message: "Select clips first." };
      return {
        ...state,
        activeAnalysisRoomTab: "presentation",
        selectedClipId: output.clips[0]?.id || state.selectedClipId || "",
        message: kind === "report" ? "Analysis report draft created." : "Playlist draft created.",
        presentation: {
          ...(state.presentation || {}),
          current: output.current,
          mode: "builder",
          activeSectionId: output.activeSectionId,
          selectedItemId: firstItem?.id || "",
          selectedClipId: firstItem?.clipId || "",
        },
      };
    });
    loadPresentationSources(null, { silent: true });
    return true;
  }
  const clearAnalysisResults = target.closest("[data-video-analysis-clip-library-clear-analysis]");
  if (clearAnalysisResults || target.closest("[data-video-analysis-clip-library-clear-selected]")) {
    run.store.update((state) => ({
      ...state,
      clipLibrary: {
        ...(state.clipLibrary || {}),
        ...(clearAnalysisResults ? { analysisResults: null } : {}),
        selectedClipIds: [],
        selectionAnchor: null,
        outputMode: "",
      },
    }));
    if (clearAnalysisResults) run.clipBrowser.load();
    return true;
  }
  if (target.closest("[data-video-analysis-clip-library-preview-close]")) {
    run.store.update((state) => ({
      ...state,
      clipLibrary: {
        ...(state.clipLibrary || {}),
        previewClipId: "",
        previewQueueIds: [],
        previewActiveIndex: 0,
      },
    }));
    return true;
  }
  return UNHANDLED_CLICK;
}

export function handleLibraryClick({ target, context, run }) {
  const archiveButton = target.closest("[data-video-analysis-archive]");
  if (archiveButton) {
    run.clips.archive(archiveButton.dataset.videoAnalysisArchive).then(() => loadClips()).catch((error) => {
      run.store.setState({ error: error.message || "Could not archive clip." });
    });
    return true;
  }
  const shareClipButton = target.closest("[data-video-analysis-share-clip]");
  if (shareClipButton) {
    const [clipId, visibility] = String(shareClipButton.dataset.videoAnalysisShareClip || "").split(":");
    run.store.setState({ status: "saving-clip", error: "" });
    run.clips.share(clipId, visibility || "team").then((payload = {}) => {
      const savedClip = normalizeClipInstance(payload.clip || {});
      run.store.update((current) => ({
        ...replaceClipInState(current, savedClip),
        status: "ready",
        selectedClipId: savedClip.id || current.selectedClipId,
        message: savedClip.visibility === "private" ? "Clip is private." : "Clip shared.",
        error: "",
      }));
      return loadClips();
    }).catch((error) => {
      run.store.setState({ status: "error", error: error.message || "Could not update clip sharing." });
    });
    return true;
  }
  if (target.closest("[data-clip-library-more]")) { run.clipBrowser.load({}, { more: true }); return true; }
  if (target.closest("[data-clip-library-retry]")) { run.clipBrowser.load(); return true; }
  const clearFilters = target.closest("[data-video-analysis-clear-filters]");
  if (clearFilters) {
    if (clearFilters.closest("[data-video-analysis-clip-library]")) {
      run.clipBrowser.load({}, { replace: true });
      return true;
    }
    loadClips({ search: "", phase: "", subPhase: "", playerId: "", ownerId: "", tag: "", miniGamePrincipleId: "", outcome: "", unit: "", descriptorValue: "" });
    return true;
  }
  if (target.closest("[data-clip-library-filters]")) {
    run.store.update(state => ({
      ...state,
      clipLibrary: { ...state.clipLibrary, filtersOpen: !state.clipLibrary?.filtersOpen },
    }));
    getRoot(context)?.querySelector("[data-clip-library-filters]")?.focus({ preventScroll: true });
    return true;
  }
  const clipLibraryAddGroupButton = target.closest("[data-video-analysis-clip-library-add-group]");
  if (clipLibraryAddGroupButton) {
    const groupBy = clipLibraryAddGroupButton.dataset.videoAnalysisClipLibraryAddGroup || "subPhase";
    const value = clipLibraryAddGroupButton.dataset.videoAnalysisClipLibraryGroupValue || "";
    run.store.update((state) => {
      const clips = clipsForClipLibrary(state).filter((clip) => clipMatchesLibraryGroup(clip, groupBy, value));
      const sectionId = state.presentation?.activeSectionId || state.presentation?.current?.sections?.[0]?.id || "";
      const current = addClipsToPresentation(state.presentation?.current || createDefaultPresentation(), sectionId, clips);
      const firstItem = presentationQueue(current).find((item) => item.clipId === clips[0]?.id);
      return {
        ...state,
        message: clips.length ? `${clips.length} clips added to Presentation.` : "No clips in this group.",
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

export function handleSearchClick({ target, context, run }) {
  const zoomButton = target.closest("[data-video-analysis-zoom]");
  if (zoomButton) {
    run.store.update((state) => ({
      ...state,
      timeline: {
        ...(state.timeline || {}),
        zoom: Math.min(6, Math.max(1, Number(state.timeline?.zoom || 1) + Number(zoomButton.dataset.videoAnalysisZoom || 0))),
      },
    }));
    return true;
  }
  const timelineLaneButton = target.closest("[data-video-analysis-timeline-lane]");
  if (timelineLaneButton) {
    run.store.update((state) => ({
      ...state,
      timeline: {
        ...(state.timeline || {}),
        laneMode: timelineLaneButton.dataset.videoAnalysisTimelineLane,
      },
    }));
    return true;
  }
  const matrixButton = target.closest("[data-video-analysis-matrix]");
  if (matrixButton) {
    const mode = matrixButton.dataset.videoAnalysisMatrix;
    const config = resolveMatrixConfig(mode);
    run.store.update((state) => ({
      ...state,
      matrix: {
        ...(state.matrix || {}),
        mode,
        rowAxis: config.rowAxis,
        columnAxis: config.columnAxis,
        selectedRow: "",
        selectedColumn: "",
      },
    }));
    return true;
  }
  const matrixCell = target.closest("[data-video-analysis-matrix-cell]");
  if (matrixCell) {
    const [row, column] = String(matrixCell.dataset.videoAnalysisMatrixCell || "").split("|");
    run.store.update((state) => ({ ...state, matrix: { ...(state.matrix || {}), selectedRow: row, selectedColumn: column } }));
    return true;
  }
  if (target.closest("[data-clip-library-save-filter]")) {
    const state = run.store.getState();
    const filters = clipLibraryBrowseFilters(state);
    openClipLibrarySaveFilterDialog(target.ownerDocument, {
      suggestedName: clipLibrarySavedSearchTitle(filters, state).slice(0, 180),
      restoreFocus: () => getRoot(context)?.querySelector("[data-clip-library-save-filter]")?.focus({ preventScroll: true }),
      save: async (title) => {
        const payload = await run.clips.saveSearch({ title, search: filters });
        const saved = payload.savedSearch || { title, search: filters };
        run.store.update(current => ({ ...current, message: "Filter saved.",
          savedSearches: [saved, ...(current.savedSearches || [])],
          clipLibrary: { ...current.clipLibrary, savedFilterId: saved.id || title },
        }));
      },
    });
    return true;
  }
  if (target.closest("[data-video-analysis-save-search]")) {
    const state = run.store.getState();
    const queryText = target.closest("#clip-intelligence-advanced")
      ? String(state.intelligence?.queryText || "").trim() : "";
    const filters = state.filters;
    const search = {
      title: (queryText || filters?.search?.trim() || savedSearchTitle(filters)).slice(0, 180),
      search: queryText ? {
        matrix: state.matrix,
        intelligence: {
          queryText,
          querySpec: state.intelligence?.querySpec || {},
          cohortA: state.intelligence?.cohortA || null,
          cohortB: state.intelligence?.cohortB || null,
        },
      } : { ...filters },
    };
    run.clips.saveSearch(search).then((payload) => {
      run.store.update((current) => ({
        ...current,
        savedSearches: [payload.savedSearch || search, ...(current.savedSearches || [])],
        message: "Search saved.",
      }));
    }).catch((error) => run.store.setState({ error: error.message || "Could not save search." }));
    return true;
  }
  const applySearchButton = target.closest("[data-video-analysis-apply-search]");
  if (applySearchButton) {
    const search = (run.store.getState().savedSearches || []).find((item) => (
      item.id === applySearchButton.dataset.videoAnalysisApplySearch || item.title === applySearchButton.dataset.videoAnalysisApplySearch
    ));
    const searchJson = search?.search_json || search?.searchJson || search?.search || {};
    if (searchJson.matrix) run.store.update((state) => ({ ...state, matrix: searchJson.matrix }));
    if (searchJson.intelligence?.queryText) {
      run.store.update((state) => ({
        ...state,
        intelligence: {
          ...(state.intelligence || {}),
          queryText: searchJson.intelligence.queryText,
          querySpec: searchJson.intelligence.querySpec || state.intelligence?.querySpec,
          cohortA: searchJson.intelligence.cohortA || null,
          cohortB: searchJson.intelligence.cohortB || null,
        },
      }));
      intelligenceControls(context).runQuery();
    } else {
      const { matrix: ignoredMatrix, intelligence: ignoredIntelligence, ...savedFilters } = searchJson;
      if (run.store.getState().activeAnalysisRoomTab === "match-report") run.clipBrowser.load(savedFilters, { replace: true });
      else loadClips({ ...run.store.getState().filters, ...savedFilters });
    }
    return true;
  }
  if (target.closest("[data-video-analysis-save-review]")) {
    const payload = buildReviewSessionPayload(run.store.getState());
    run.playlists.saveReviewSession(payload).then(() => {
      run.store.setState({ message: "Presentation saved." });
    }).catch((error) => run.store.setState({ error: error.message || "Could not save presentation." }));
    return true;
  }
  return UNHANDLED_CLICK;
}
