import {
  findVideoLibraryItem,
  isIdpSession,
  mergeScheduleCandidates,
  normalizeContextScheduleCandidates,
} from "./services/videoLibraryService.js";
import { createInitialMediaProductionState } from "./services/mediaProductionService.js";
import { createDefaultTimelineWorkspace } from "./domain/timelineWorkspace.model.js";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";

function selectedSessionPatch(state, item) {
  return {
    sessionRevision: (state.sessionRevision || 0) + 1,
    clips: [],
    allClips: [],
    plannedLineup: null,
    playerSelection: null,
    selectedClipId: "",
    nativePlaybackReady: false,
    bridgeFallbackRecommended: false,
    localFileHandleIdentity: null,
    folderPairing: "",
    playbackPreparation: { active: false, token: "" },
    mediaProduction: createInitialMediaProductionState(),
    timelineWorkspace: createDefaultTimelineWorkspace(item.match?.id),
    timeline: {
      ...state.timeline,
      staffIds: null,
      rowSelection: null,
      selectedReviewClips: {},
      playheadMs: 0,
      selectedClipIds: [],
      pendingArchiveClipIds: [],
      selectedCategory: {},
      history: [],
    },
  };
}

function contextScheduleCandidates(context = {}) {
  try {
    return normalizeContextScheduleCandidates(context);
  } catch {
    return [];
  }
}

function scrollWorkspaceTop(context = {}) {
  const targetWindow = context.win || globalThis.window;
  const root = context.ui?.analysisRoomWorkspace || targetWindow?.document?.getElementById?.("analysisRoomWorkspace");
  if (!targetWindow) return;
  const run = () => {
    targetWindow.scrollTo?.({ top: 0, left: 0 });
    targetWindow.document?.scrollingElement?.scrollTo?.({ top: 0, left: 0 });
    root?.scrollIntoView?.({ block: "start" });
  };
  if (targetWindow.requestAnimationFrame) targetWindow.requestAnimationFrame(run);
  else run();
}

export function createVideoLibraryController(deps = {}) {
  const {
    ensureRuntime,
    getRuntime,
    loadClips,
    restoreLocalVideoHandle,
    revokeLocalVideoReference,
    shouldLoadMetadata,
    localVideoStatusPatch,
  } = deps;

  async function loadLibrary(options = {}) {
    const run = getRuntime?.();
    if (!run) return;
    const state = run.store.getState();
    const currentLibrary = state.library || {};
    run.store.update((current) => ({
      ...current,
      library: {
        ...(current.library || {}),
        status: options.silent ? current.library?.status || "ready" : "loading",
        error: "",
      },
    }));
    if (!shouldLoadMetadata(run.context, state)) {
      run.store.update((current) => ({
        ...current,
        library: {
          ...(current.library || {}),
          status: "ready",
          scheduleCandidates: mergeScheduleCandidates(contextScheduleCandidates(run.context)),
        },
      }));
      return;
    }
    try {
      const payload = await run.videos.listMatches({ limit: 160, scheduleLimit: 160 });
      run.store.update((current) => ({
        ...current,
        library: {
          ...(current.library || currentLibrary),
          status: "ready",
          matches: payload.matches || [],
          scheduleCandidates: mergeScheduleCandidates(payload.scheduleCandidates || [], contextScheduleCandidates(run.context)),
          error: "",
        },
      }));
    } catch (error) {
      run.store.update((current) => ({
        ...current,
        library: {
          ...(current.library || currentLibrary),
          status: "error",
          scheduleCandidates: mergeScheduleCandidates(contextScheduleCandidates(run.context)),
          error: error.message || "Could not load video library.",
        },
      }));
    }
  }

  async function createIdpSession(date, name, withVideo, context) {
    const run = ensureRuntime(context);
    const state = run.store.getState();
    if (!state.canEdit) throw new Error("You cannot add sessions.");
    if (withVideo && (state.timelineWorkspace?.dirtyTimelineIds?.length || state.timelineWorkspace?.saveStatus === "saving")) {
      throw new Error("Save the pending timeline changes before switching videos.");
    }
    const { match } = await run.videos.createIdpSession(date, name);
    if (!match?.id || !isIdpSession(match)) throw new Error("Could not confirm the IDP session.");
    if (run !== getRuntime()) return;
    run.store.update(current => ({
      ...current,
      library: { ...current.library, matches: [match, ...current.library.matches.filter(row => row.id !== match.id)] },
    }));
    if (withVideo && run.store.getState().canEdit && await openLibraryItem("match:" + match.id, context)) return match.id;
  }

  async function openLibraryItem(itemKey = "", context = {}, options = {}) {
    const run = ensureRuntime(context);
    const item = findVideoLibraryItem(run.store.getState(), itemKey);
    if (!item) return false;
    const current = run.store.getState();
    const previous = current.videoRef;
    const activeTab = options.activeTab || "fs-player";
    const openingSameSession = item.kind === "match"
      && current.match?.id === item.match.id
      && current.video?.id === item.latestVideo?.id;
    if (!openingSameSession && (current.timelineWorkspace?.dirtyTimelineIds?.length || current.timelineWorkspace?.saveStatus === "saving")) {
      run.store.setState({ error: "Save the pending timeline changes before switching videos." });
      return false;
    }
    if (item.kind === "schedule-candidate") {
      revokeLocalVideoReference(previous, context.win || window);
      run.store.update((state) => ({
        ...state,
        ...selectedSessionPatch(state, item),
        view: "workspace",
        activeAnalysisRoomTab: activeTab,
        pendingScheduleLink: item,
        match: {
          title: item.title,
          match_date: item.matchDate,
          event_type: item.eventType,
          schedule_event_id: item.scheduleEventId,
          schedule_day_key: item.scheduleDayKey,
        },
        video: null,
        source: null,
        videoRef: null,
        message: "Schedule day selected. Link the local video once and it will stay connected.",
        error: "",
        ...localVideoStatusPatch("none", "No video linked"),
      }));
      await restoreLocalVideoHandle(context, { silent: true, requestPermission: true });
      scrollWorkspaceTop(context);
      return true;
    }
    if (previous && !openingSameSession) revokeLocalVideoReference(previous, context.win || window);
    run.store.update((state) => ({
      ...state,
      ...(openingSameSession ? {} : selectedSessionPatch(state, item)),
      view: "workspace",
      activeAnalysisRoomTab: activeTab,
      pendingScheduleLink: null,
      match: item.match,
      video: item.latestVideo || null,
      source: item.latestSource || null,
      videoRef: openingSameSession ? previous : null,
      message: activeTab === "presentation"
        ? "Opening tagged session for presentation."
        : item.hasVideo ? "Opening linked analysis video." : "Open session and link a local video.",
      error: "",
      ...(openingSameSession && previous ? {} : localVideoStatusPatch(
        item.hasVideo ? "linked-unavailable" : "none",
        item.hasVideo ? "Reconnect local file on this device" : "No video linked"
      )),
    }));
    scrollWorkspaceTop(context);
    if (isIdpSession(item.match) && !item.hasVideo) return true;
    // Tags are server metadata; they do not depend on permission to read a local recording.
    const clips = loadClips();
    if (activeTab !== "presentation" && (!openingSameSession || !previous)) {
      void restoreLocalVideoHandle(context, { silent: true });
    }
    await clips;
    return true;
  }

  function openLibraryView(context = {}) {
    const run = ensureRuntime(context);
    run.store.setState({ view: "library", activeAnalysisRoomTab: "fs-player", message: "", error: "" });
    loadLibrary({ silent: true });
  }

  async function saveMatchLink(matchId = "", patch = {}, context = {}) {
    const run = ensureRuntime(context);
    if (!matchId) return false;
    run.store.update((state) => ({
      ...state,
      library: { ...(state.library || {}), savingLinkId: matchId, error: "" },
    }));
    try {
      const payload = await run.videos.updateMatchLink({ matchId, ...patch });
      run.store.update((state) => ({
        ...state,
        match: state.match?.id === matchId ? { ...state.match, ...(payload.match || {}) } : state.match,
        message: "Video day link saved.",
        error: "",
        library: { ...(state.library || {}), savingLinkId: "" },
      }));
      await loadLibrary({ silent: true });
      return true;
    } catch (error) {
      run.store.update((state) => ({
        ...state,
        error: error.message || "Could not save the video day link.",
        library: { ...(state.library || {}), savingLinkId: "", error: error.message || "Could not save link." },
      }));
      return false;
    }
  }

  let disconnecting = false;
  async function disconnectVideo(context = {}) {
    const run = ensureRuntime(context);
    const before = run.store.getState();
    const matchId = before.match?.id;
    const videoId = before.video?.id;
    if (disconnecting || !before.canEdit || !matchId || !videoId || before.status === "saving-source") return false;
    const isCurrent = () => {
      const current = run.store.getState();
      return current.sessionRevision === before.sessionRevision && current.match?.id === matchId && current.video?.id === videoId;
    };
    disconnecting = true;
    try {
      const fileName = before.source?.display_name || before.video.title || "this video";
      const confirmed = await confirmPlatformAction({
        eyebrow: "FS Player",
        title: "Disconnect video?",
        message: `Disconnect "${fileName}" from this session for the team? The file, tags and playlists will not be deleted.`,
        confirmLabel: "Disconnect",
        win: context.win || window,
      });
      if (!confirmed || !isCurrent() || !run.store.getState().canEdit) return false;
      run.store.setState({ status: "disconnecting-video", error: "" });
      await run.videos.disconnectVideoLink({ matchId, videoId });
      if (!isCurrent()) {
        await loadLibrary({ silent: true });
        return true;
      }
      revokeLocalVideoReference(run.store.getState().videoRef, context.win || window);
      run.store.update(state => ({
        ...state,
        sessionRevision: (state.sessionRevision || 0) + 1,
        match: { ...state.match, disconnected_video_ids: [...new Set([...(state.match.disconnected_video_ids || []), videoId])] },
        video: null,
        source: null,
        videoRef: null,
        localFileHandleIdentity: null,
        nativePlaybackReady: false,
        bridgeFallbackRecommended: false,
        playbackPreparation: { active: false, token: "" },
        mediaProduction: createInitialMediaProductionState(),
        status: "ready",
        message: "Video disconnected. Link a local file to continue.",
        ...localVideoStatusPatch("none", "No video linked"),
      }));
      await Promise.all([loadLibrary({ silent: true }), loadClips()]);
      return true;
    } catch (error) {
      if (isCurrent()) run.store.setState({ status: "error", error: error.message || "Could not disconnect the video." });
      return false;
    } finally {
      disconnecting = false;
    }
  }

  return Object.freeze({
    loadLibrary,
    createIdpSession,
    openLibraryItem,
    openLibraryView,
    saveMatchLink,
    disconnectVideo,
  });
}
