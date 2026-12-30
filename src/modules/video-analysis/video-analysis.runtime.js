import { createMediaSelectionActions } from "./video-analysis.media-selection.js";
import { createVideoAnalysisStore } from "./video-analysis.store.js";
import { createTimelineRowOrderController } from "./timeline/timeline.row-order.controller.js";
import {
  runtime, getRoot, selectTimelineRowRange, videoElement, currentPlayheadMs, getOrCreateRuntime,
  syncPlaybackControls, clearRuntime,
} from "./video-analysis.context.js";
import { createVideoAnalysisTimelineWorkspaceRuntime } from "./video-analysis.timeline-workspace-runtime.js";
import { shouldLoadMetadata } from "./video-analysis.media-access.js";
import { createVideoAnalysisCollaborationRuntime } from "./video-analysis.collaboration-runtime.js";
import { loadClips, canRefreshStaff } from "./video-analysis.clip-list.js";
import { createVideoAnalysisTrackingRuntime } from "./video-analysis.tracking-runtime.js";
import { createVideoAnalysisSpatialRuntime } from "./video-analysis.spatial-runtime.js";
import { createVideoAnalysisMediaRuntime } from "./video-analysis.media-runtime.js";
import { createTagRecovery } from "./services/tagRecovery.js";
import { createClipRepository } from "./repositories/clipRepository.js";
import { withSessionContext } from "./services/trainingSession.js";
import { updateImportedEvent } from "./services/eventTimelineImport.js";
import { createTagPanelCatalogController } from "./controllers/tagPanelCatalogController.js";
import { createCodingTemplateRepository } from "./repositories/codingTemplateRepository.js";
import { createStaffSync } from "./timeline/timeline.staff-sync.js";
import { paintStaffCheck } from "./timeline/timeline.staff.js";
import { createClipLibraryBrowseController } from "./controllers/clipLibraryBrowseController.js";
import { createClipIntelligenceRepository } from "./repositories/clipIntelligenceRepository.js";
import { createPlaylistRepository } from "./repositories/playlistRepository.js";
import { createPresentationRepository } from "./repositories/presentationRepository.js";
import { createVideoRepository } from "./repositories/videoRepository.js";
import { createVideoLibraryController } from "./video-analysis.library-controller.js";
import { revokeLocalVideoReference } from "./services/localVideoBridgeService.js";
import { localVideoStatusPatch } from "./services/localVideoSessionService.js";
import { createTimelineScrubController } from "./timeline/timeline.interaction.js";
import { matchTimeFromActiveVideoMs, activeVideoTimeFromMatchMs } from "./services/mediaProductionService.js";
import { createTimelineClipEditor } from "./timeline/timeline.clip-editor.controller.js";
import { createPlaylistLibraryController } from "./controllers/playlistLibraryController.js";
import { createDrawingController } from "./controllers/drawingController.js";
import { createPresenterController } from "./controllers/presenterController.js";
import { createThumbnailController } from "./controllers/thumbnailController.js";
import { createPresentationController } from "./controllers/presentationController.js";
import { createClipIntelligenceController } from "./controllers/clipIntelligenceController.js";
import { clipLibraryPreviewPatch } from "./video-analysis.clip-preview.js";

let videoLibraryController = null;
let timelineScrubController = null;
let drawingController = null;
let presentationController = null;
let presenterController = null;
let thumbnailController = null;
let clipIntelligenceController = null;

export const { openLocalVideoPicker, restoreLocalVideoHandle, handleFileSelection } = createMediaSelectionActions({
  ensureRuntime, libraryController,
});

function createRuntime(context = {}) {
  const store = createVideoAnalysisStore(context);
  const timelineRowOrder = createTimelineRowOrderController({
    store, getContext: () => runtime?.context || context, getRoot: () => getRoot(runtime?.context || context),
    onSelectRange: keys => selectTimelineRowRange(store, runtime?.context || context, keys),
  });
  let collaborationRuntime = null;
  const timelineWorkspaceRuntime = createVideoAnalysisTimelineWorkspaceRuntime({
    context,
    getRuntime: () => runtime,
    getCollaborationRuntime: () => collaborationRuntime,
    shouldLoadMetadata,
  });
  collaborationRuntime = createVideoAnalysisCollaborationRuntime({
    context,
    repository: timelineWorkspaceRuntime.repository,
    getRuntime: () => runtime,
    loadClips,
    loadTimelineWorkspace: timelineWorkspaceRuntime.load,
  });
  const trackingRuntime = createVideoAnalysisTrackingRuntime({
    context,
    getRuntime: () => runtime,
    getVideoElement: () => videoElement(runtime?.context || context),
    getCurrentMatchMs: () => currentPlayheadMs(runtime?.context || context, runtime?.store.getState() || {}),
    seekToMatchMs: (matchMs) => timelineController(runtime?.context || context).seekToMs(matchMs, { commit: true }),
    openLocalVideoPicker: () => openLocalVideoPicker(runtime?.context || context),
  });
  const spatialRuntime = createVideoAnalysisSpatialRuntime({
    context,
    getRuntime: () => runtime,
    getVideoElement: () => videoElement(runtime?.context || context),
  });
  const mediaRuntime = createVideoAnalysisMediaRuntime({
    context,
    getRuntime: () => runtime,
    getRoot: () => getRoot(runtime?.context || context),
    getVideoElement: () => videoElement(runtime?.context || context),
    getCurrentMatchMs: () => currentPlayheadMs(runtime?.context || context, runtime?.store.getState() || {}),
    seekToMatchMs: (matchMs) => timelineController(runtime?.context || context).seekToMs(matchMs, { commit: true }),
  });
  const recovery = createTagRecovery(store, context);
  const clips = createClipRepository({
    recovery,
    ...context, getCollaborationContext: collaborationRuntime.operationContext,
    prepareNewTag: clip => withSessionContext(store.getState(), clip),
  });
  return {
    context,
    store,
    recovery,
    timelineRowOrder,
    tagPanels: createTagPanelCatalogController({
      store, repository: createCodingTemplateRepository(context),
      getContext: () => runtime?.context || context, shouldLoadMetadata,
    }),
    clips,
    staffSync: createStaffSync({
      win: context.win || globalThis,
      list: clips.list,
      active: query => runtime?.store === store && canRefreshStaff(runtime, query),
      refresh: expectedViewer => loadClips(null, { background: true, expectedViewer }),
      onStatus: text => paintStaffCheck(getRoot(context), text),
    }),
    clipBrowser: createClipLibraryBrowseController({
      store, listClips: clips.list,
      canLoad: state => shouldLoadMetadata(runtime?.context || context, state),
      getWindow: () => runtime?.context?.win || context.win || window,
    }),
    intelligence: createClipIntelligenceRepository(context),
    playlists: createPlaylistRepository(context),
    presentations: createPresentationRepository(context),
    timelines: timelineWorkspaceRuntime.repository,
    timelineWorkspaceRuntime,
    collaboration: collaborationRuntime.service,
    collaborationRuntime,
    tracking: trackingRuntime.repository,
    trackingRuntime,
    spatial: spatialRuntime.repository,
    spatialRuntime,
    mediaProduction: mediaRuntime.repository,
    mediaRuntime,
    videos: createVideoRepository(context),
    unsubscribe: null,
    keydownBound: false,
    lifecycleBound: false,
    wheelGuardBound: false,
    pointerGuardBound: false,
    historyGuardBound: false,
    fullscreenBound: false,
    codePipInteraction: null,
    toastDismissTimer: null,
    toastDismissMessage: "",
    fsPlayerHistoryGuardArmed: false,
    fsPlayerHistoryGuardDepth: 0,
    fsPlayerPointerInsideShuttle: false,
    workspaceObserver: null,
  };
}

export function ensureRuntime(context = {}) {
  return getOrCreateRuntime(context, createRuntime);
}

export function libraryController() {
  if (!videoLibraryController) {
    videoLibraryController = createVideoLibraryController({
      ensureRuntime,
      getRuntime: () => runtime,
      loadClips,
      restoreLocalVideoHandle,
      revokeLocalVideoReference,
      shouldLoadMetadata,
      localVideoStatusPatch,
    });
  }
  return videoLibraryController;
}

export function timelineController(context = {}) {
  if (!timelineScrubController) {
    timelineScrubController = createTimelineScrubController({
      getRoot: () => getRoot(runtime?.context || context),
      getState: () => runtime?.store.getState() || {},
      getVideoElement: () => videoElement(runtime?.context || context),
      getWindow: () => runtime?.context?.win || context.win || window,
      videoToTimelineMs: (videoMs, state) => matchTimeFromActiveVideoMs(state, videoMs),
      timelineToVideoMs: (timelineMs, state) => activeVideoTimeFromMatchMs(state, timelineMs),
      updateState: (updater) => runtime?.store.update(updater),
    });
  }
  return timelineScrubController;
}

export function workspaceTimelineController(context = {}) {
  return ensureRuntime(context).timelineWorkspaceRuntime.controller;
}

export function timelineClipEditor(context = {}) {
  const run = ensureRuntime(context);
  if (!run.timelineClipEditor) {
    run.timelineClipEditor = createTimelineClipEditor({
      getContext: () => run.context || context,
      getState: () => run.store.getState(),
      getRoot: () => getRoot(run.context || context),
      playerClipRepository: run.mediaProduction,
      benchRepository: run.timelines,
      subscribe: listener => run.store.subscribe(listener),
      savePlaylist: draft => run.timelineWorkspaceRuntime.savePlaylist(draft),
      updateEvent: draft => updateImportedEvent(run, draft, loadClips, () => runtime === run),
      pause: () => {
        const video = videoElement(run.context || context);
        video?.pause();
        if (video) syncPlaybackControls(run.context || context, video, false);
      },
    });
  }
  return run.timelineClipEditor;
}

export function playlistLibrary(context = {}) {
  const run = ensureRuntime(context);
  run.playlistLibraryController ||= createPlaylistLibraryController({
    getRuntime: () => run,
    shouldLoadMetadata,
    openMatch: key => libraryController().openLibraryItem(key, run.context || context, { activeTab: "presentation" }),
    openEditor: (...args) => timelineClipEditor(run.context || context).open(...args),
  });
  return run.playlistLibraryController;
}

export function drawingControls(context = {}) {
  if (!drawingController) {
    drawingController = createDrawingController({
      getRoot: () => getRoot(runtime?.context || context),
      getState: () => runtime?.store.getState() || {},
      getVideoElement: () => videoElement(runtime?.context || context),
      getCurrentMatchMs: () => currentPlayheadMs(runtime?.context || context, runtime?.store.getState() || {}),
      updateState: (updater) => runtime?.store.update(updater),
    });
  }
  return drawingController;
}

export function presenterControls(context = {}) {
  if (!presenterController) {
    presenterController = createPresenterController({
      getRoot: () => getRoot(runtime?.context || context),
      getVideoElement: () => videoElement(runtime?.context || context),
      updateState: (updater) => runtime?.store.update(updater),
    });
  }
  return presenterController;
}

export function thumbnails(context = {}) {
  if (!thumbnailController) {
    thumbnailController = createThumbnailController({
      getState: () => runtime?.store.getState() || {},
      getWindow: () => runtime?.context?.win || context.win || window,
      updateState: (updater) => runtime?.store.update(updater),
    });
  }
  return thumbnailController;
}

export function presentationControls(context = {}) {
  if (!presentationController) {
    presentationController = createPresentationController({
      ensureRuntime,
      getRuntime: () => runtime,
      shouldLoadMetadata,
    });
  }
  ensureRuntime(runtime?.context || context);
  return presentationController;
}

export function intelligenceControls(context = {}) {
  if (!clipIntelligenceController) {
    clipIntelligenceController = createClipIntelligenceController({
      getRuntime: () => runtime,
      getWindow: () => runtime?.context?.win || context.win || window,
      loadPresentationSources,
      previewClip: clipLibraryPreviewPatch,
    });
  }
  ensureRuntime(runtime?.context || context);
  return clipIntelligenceController;
}

export function resetVideoAnalysisRuntimeForTests() {
  runtime?.staffSync?.stop();
  runtime?.clipBrowser?.cancel();
  runtime?.disposeComparison?.();
  runtime?.timelineRowOrder?.dispose();
  runtime?.timelineClipEditor?.close();
  runtime?.motionDialog?.close();
  runtime?.matchAnalysis?.dispose();
  clearToastDismissTimer(runtime);
  void runtime?.collaborationRuntime?.dispose?.();
  void runtime?.mediaRuntime?.dispose?.();
  void runtime?.trackingRuntime?.persistence?.dispose?.();
  void runtime?.trackingRuntime?.workspace?.dispose?.();
  void runtime?.trackingRuntime?.correctionOutbox?.dispose?.();
  void runtime?.trackingRuntime?.candidate?.dispose?.();
  runtime?.unsubscribe?.();
  runtime?.workspaceObserver?.disconnect?.();
  runtime?.context?.doc?.documentElement?.classList?.remove?.(
    "is-video-analysis-fs-player-active",
    "is-video-analysis-fs-player-code-mode",
    "is-video-analysis-fs-player-fullscreen"
  );
  runtime?.context?.doc?.body?.classList?.remove?.(
    "is-video-analysis-fs-player-active",
    "is-video-analysis-fs-player-code-mode",
    "is-video-analysis-fs-player-fullscreen"
  );
  clearRuntime();
  videoLibraryController = null;
  timelineScrubController = null;
  drawingController = null;
  presentationController = null;
  presenterController = null;
  thumbnailController = null;
  clipIntelligenceController = null;
}

export async function loadPresentationSources(nextFilters = null, options = {}) {
  return presentationControls(runtime?.context || {}).loadPresentationSources(nextFilters, options);
}

const VIDEO_ANALYSIS_TOAST_DISMISS_MS = 1600;

function clearToastDismissTimer(run = runtime) {
  if (!run?.toastDismissTimer) return;
  const winRef = run.context?.win || globalThis.window;
  winRef?.clearTimeout?.(run.toastDismissTimer);
  run.toastDismissTimer = null;
}

export function scheduleToastDismiss(context = {}, state = {}) {
  const run = ensureRuntime(context);
  const winRef = context.win || globalThis.window;
  const message = String(state.message || "");
  if (!message || state.error || !winRef?.setTimeout) {
    clearToastDismissTimer(run);
    run.toastDismissMessage = "";
    return;
  }
  if (run.toastDismissTimer && run.toastDismissMessage === message) return;
  clearToastDismissTimer(run);
  run.toastDismissMessage = message;
  run.toastDismissTimer = winRef.setTimeout(() => {
    run.toastDismissTimer = null;
    run.toastDismissMessage = "";
    // Clearing the toast repaints the player and would close Settings while choosing Undo.
    if (runtime === run && getRoot(context)?.querySelector('[data-video-analysis-player-settings][aria-expanded="true"]')) {
      scheduleToastDismiss(context, run.store.getState());
      return;
    }
    run.store.update((current) => {
      if (current.message !== message || current.error) return current;
      return { ...current, message: "" };
    });
  }, VIDEO_ANALYSIS_TOAST_DISMISS_MS);
}
