import { openBenchInbox } from "./timeline/benchInbox.js";
import { runtime, isFsPlayerInteractionActive, getRoot, currentPlayheadMs } from "./video-analysis.context.js";
import {
  timelineClipEditor, timelineController, intelligenceControls, workspaceTimelineController,
  playlistLibrary, libraryController, loadPresentationSources, openLocalVideoPicker,
  restoreLocalVideoHandle,
} from "./video-analysis.runtime.js";
import { timelineReviewPlan } from "./timeline/timeline.selection.js";
import { preserveTimelineViewport } from "./timeline/timeline.viewport.js";
import { handleStaffPicker } from "./timeline/timeline.staff.js";
import { showHistory } from "./components/SaveHistory.js";
import { loadClips, withVideoLibraryDate } from "./video-analysis.clip-list.js";
import { undoTimelineAction } from "./video-analysis.timeline-edits.js";
import { handleObservations } from "./components/MomentObservations.js";
import { handleSelection } from "./components/PlayerSelection.js";
import { applyPlayerQuickTag } from "./video-analysis.tag-actions.js";
import { handlePlan } from "./components/TrainingPlan.js";
import { closeClipLibraryFacet, clipLibraryFacetPatch } from "./controllers/clipLibraryFacetControls.js";
import { handlePlayerHeaderClick } from "./controllers/playerHeaderController.js";
import { openEventImport } from "./components/EventImportPreview.js";
import { openPlaylistShare } from "./controllers/playlistShareController.js";
import { openVideoMotion } from "./timeline/videoMotion.js";
import { openMatchAnalysis } from "./components/MatchAnalysis.js";
import { pauseFsPlayerPlayback } from "./video-analysis.shuttle.js";
import { enterVideoFullscreen, toggleFsPlayerCodeMode } from "./video-analysis.fullscreen.js";
import { UNHANDLED_CLICK } from "./video-analysis.dom-events.js";
import { togglePlayback, setPlaybackRate, nudgePlayer, preparePlayableCopy } from "./video-analysis.playback.js";

export function handleWorkspaceClick({ event, target, context, run }) {
  if (target.closest("[data-bench-inbox]")) {
    target.closest("[popover]")?.hidePopover();
    openBenchInbox(target.ownerDocument, run, () => runtime === run && isFsPlayerInteractionActive(context, run.store.getState()),
      (clip, button) => timelineClipEditor(context).open(clip, button));
    return true;
  }
  if (target.closest("[data-staff-refresh]")) {
    target.closest("[popover]")?.hidePopover();
    run.staffSync.checkNow();
    return true;
  }
  const reviewSelection = target.closest("[data-fs-review-selection]");
  if (reviewSelection) {
    const state = run.store.getState();
    const plan = timelineReviewPlan(state);
    const clips = state.timeline?.skipRepeats ? plan.unique : plan.selected;
    if (clips.length) timelineClipEditor(context).openRow(clips, reviewSelection);
    return true;
  }
  const changingStaff = target.closest("[data-staff-scope]");
  const restoreStaffView = changingStaff && preserveTimelineViewport(getRoot(context));
  if (handleStaffPicker(target, run.store)) {
    if (changingStaff) {
      restoreStaffView();
      run.staffSync.checkNow();
    }
    return true;
  }
  if (handlePlayerHeaderClick(event, getRoot(context))) return true;
  if (target.closest("[data-fs-match-analysis]") && run.store.getState().canEdit) {
    openMatchAnalysis(getRoot(context), run);
    return true;
  }
  if (target.closest("[data-save-history]")) {
    showHistory(target.ownerDocument, run, loadClips, () => undoTimelineAction(context),
      (clip, button) => timelineClipEditor(context).open(clip, button));
    return true;
  }
  if (handleObservations(target, run, loadClips)) return true;
  if (handleSelection(target, run, ids => applyPlayerQuickTag(ids, context))) return true;
  if (handlePlan(target, run, () => currentPlayheadMs(context, run.store.getState()),
    ms => timelineController(context).seekToMs(ms, { commit: true }))) return true;
  closeClipLibraryFacet(getRoot(context), target);
  if (target.closest("[data-clip-facet-clear]")) {
    const patch = clipLibraryFacetPatch(target);
    if (patch) run.clipBrowser.load(patch);
    return true;
  }
  if (target.closest("[data-fs-event-import]") && run.store.getState().canEdit) {
    const root = getRoot(context);
    root.querySelector("[data-video-analysis-video]")?.pause();
    openEventImport(root, run.store, ms => timelineController(context).seekToMs(ms, { commit: true }), {
      repository: run.clips,
      reload: () => loadClips({}, { expectedViewer: run.store.getState().staff?.viewerId || undefined }),
      active: () => runtime === run && isFsPlayerInteractionActive(context, run.store.getState()),
    });
    return true;
  }
  if (target.closest("[data-fs-motion]")) {
    if (!run.motionDialog?.open) {
      const modal = openVideoMotion(getRoot(context), run.store, () => run.context || context);
      run.motionDialog = modal;
      modal.addEventListener("close", () => { if (run.motionDialog === modal) run.motionDialog = null; }, { once:true });
    }
    return true;
  }
  if (run.mediaRuntime.controller.handleClick(event)) return true;
  if (run.spatialRuntime.controller.handleClick(event)) return true;
  if (run.trackingRuntime.controller.handleClick(event)) return true;
  if (intelligenceControls(context).handleClick(event)) return true;
  if (workspaceTimelineController(context).handleClick(event)) return true;
  if (target.closest("[data-playlist-inbox]")) {
    run.store.update(state => ({ ...state,
      playlistLibrary: { ...state.playlistLibrary, inboxOnly: !state.playlistLibrary.inboxOnly },
      presentation: { ...state.presentation, libraryPage: 0, librarySearch: "" },
    }));
    return true;
  }
  if (target.closest("[data-playlist-show-all]")) {
    const win = target.ownerDocument.defaultView;
    const url = new URL(win.location.href);
    url.searchParams.delete("playlist");
    win.history.replaceState(win.history.state, "", url);
    run.store.update(state => ({ ...state, playlistLibrary: { ...state.playlistLibrary, sharedKey: "" } }));
    return true;
  }
  const remove = target.closest("[data-playlist-delete]");
  if (remove) {
    void playlistLibrary(context).remove(remove, () => runtime === run && run.store.getState().canEdit);
    return true;
  }
  const share = target.closest("[data-playlist-share]");
  if (share) {
    openPlaylistShare(run, share, () => runtime === run && run.store.getState().canEdit);
    return true;
  }
  const playlistOpen = target.closest("[data-playlist-library-open]");
  if (playlistOpen) {
    playlistLibrary(context).open(playlistOpen.dataset.playlistLibraryOpen, playlistOpen);
    return true;
  }
  if (target.closest("[data-playlist-library-retry]")) { playlistLibrary(context).load(); return true; }
  const playlistPage = target.closest("[data-playlist-library-page]");
  if (playlistPage) {
    run.store.update(state => ({ ...state, presentation: { ...state.presentation, libraryPage: Number(playlistPage.dataset.playlistLibraryPage) } }));
    return true;
  }
  const roomTab = target.closest("[data-video-analysis-room-tab]");
  if (roomTab) {
    const tabId = roomTab.dataset.videoAnalysisRoomTab;
    if (tabId === "overview") {
      pauseFsPlayerPlayback(context);
      libraryController().openLibraryView(context);
      return true;
    }
    if (["fs-player", "presentation", "match-report"].includes(tabId)) {
      if (tabId !== "fs-player") pauseFsPlayerPlayback(context);
      run.store.update((state) => ({
        ...state,
        view: "workspace",
        activeAnalysisRoomTab: tabId,
        ...(tabId === "match-report" ? { clipLibrary: { ...state.clipLibrary, analysisOpen: false } } : {}),
        ...(tabId === "presentation" ? { presentation: { ...state.presentation, mode: "overview" } } : {}),
        message: "",
        error: "",
      }));
      if (tabId === "presentation") { playlistLibrary(context).load(); loadPresentationSources(null, { silent: true }); }
      if (tabId === "match-report" && !run.store.getState().clipLibrary?.analysisResults) run.clipBrowser.load();
      return true;
    }
    return true;
  }
  if (target.closest("[data-video-analysis-open-library]")) {
    pauseFsPlayerPlayback(context);
    libraryController().openLibraryView(context);
    return true;
  }
  if (target.closest("[data-video-analysis-video-fullscreen]")) {
    enterVideoFullscreen(context);
    return true;
  }
  if (target.closest("[data-fs-video-focus]")) {
    const root = getRoot(context);
    const restore = preserveTimelineViewport(root);
    run.store.update(state => ({
      ...state,
      fsPlayer: { ...state.fsPlayer, videoFocus: !state.fsPlayer.videoFocus },
    }));
    restore();
    root.querySelector("[data-fs-video-focus]")?.focus({ preventScroll: true });
    return true;
  }
  if (target.closest("[data-video-analysis-code-mode]")) {
    toggleFsPlayerCodeMode(context);
    return true;
  }
  return UNHANDLED_CLICK;
}

export function handlePlaybackClick({ target, context, run }) {
  const more = target.closest("[data-video-library-more]");
  if (more) {
    const searchLimit = Number(more.dataset.videoLibraryMore);
    run.store.update(state => ({ ...state, library: { ...state.library, searchLimit } }));
    return true;
  }
  if (target.closest("[data-video-analysis-library-refresh]")) {
    libraryController().loadLibrary();
    return true;
  }
  const calendarMonthButton = target.closest("[data-video-analysis-calendar-month]");
  if (calendarMonthButton) {
    run.store.update(state => withVideoLibraryDate(state, calendarMonthButton.dataset.videoAnalysisCalendarMonth));
    return true;
  }
  const libraryItem = target.closest("[data-video-analysis-open-library-item]");
  if (libraryItem) {
    libraryController().openLibraryItem(libraryItem.dataset.videoAnalysisOpenLibraryItem, context);
    return true;
  }
  if (target.closest("[data-video-analysis-disconnect-video]")) {
    void libraryController().disconnectVideo(context);
    return true;
  }
  if (target.closest('[data-video-analysis-media-action="load-primary"]')) {
    // Another angle may already be playing, with no empty-player button to click.
    const permissionNeeded = run.store.getState().localFileStatus === "permission-needed";
    run.mediaRuntime.controller.camera.close();
    if (permissionNeeded) restoreLocalVideoHandle(context, { requestPermission: true });
    else openLocalVideoPicker(context, { reconnect: true });
    return true;
  }
  const loadVideo = target.closest("[data-video-analysis-load]");
  if (loadVideo) {
    openLocalVideoPicker(context, { reconnect: loadVideo.dataset.videoAnalysisLoad === "reconnect" });
    return true;
  }
  if (target.closest("[data-video-analysis-restore-local-file]")) {
    restoreLocalVideoHandle(context, { requestPermission: true });
    return true;
  }
  if (target.closest("[data-video-analysis-play]")) {
    togglePlayback(context);
    return true;
  }
  const playbackRateButton = target.closest("[data-video-analysis-playback-rate]");
  if (playbackRateButton) {
    return setPlaybackRate(context, playbackRateButton.dataset.videoAnalysisPlaybackRate || 1);
  }
  const playerNudge = target.closest("[data-video-analysis-player-nudge]");
  if (playerNudge) {
    return nudgePlayer(context, Number(playerNudge.dataset.videoAnalysisPlayerNudge || 0));
  }
  if (target.closest("[data-video-analysis-prepare-playback]")) {
    preparePlayableCopy(context);
    return true;
  }
  return UNHANDLED_CLICK;
}
