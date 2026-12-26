import { getRoot } from "./video-analysis.context.js";
import { isIdpSession } from "./services/videoLibraryService.js";
import {
  browserFileAccessCapabilities, pickLocalVideoFile, isSameVideoSession,
  restoreLocalVideoHandleForState, registeredVideoFileId, localVideoStatusPatch,
  persistLocalVideoHandle, buildLocalVideoHandleIdentity,
} from "./services/localVideoSessionService.js";
import {
  isAbortError, ensureMetadataForRestoredReference, hasVideoAnalysisMetadata,
  shouldPreservePlaybackPreparation,
} from "./video-analysis.media-access.js";
import { revokeLocalVideoReference, createLocalVideoReference } from "./services/localVideoBridgeService.js";
import { prepareLocalPlayerClipSource } from "./services/localMediaExportService.js";
import { loadClips } from "./video-analysis.clip-list.js";
import { companionPlayback } from "./services/companionPlayback.js";

export function createMediaSelectionActions({ ensureRuntime, libraryController }) {
  function isFilePickerUserGestureError(error = {}) {
    const message = String(error?.message || "");
    return error?.name === "NotAllowedError" || message.includes("Must be handling a user gesture");
  }

  function openFileInputFallback(context = {}, suppliedInput = null, reconnect = false) {
    const fileInput = suppliedInput || getRoot(context)?.querySelector("[data-video-analysis-file]");
    if (!fileInput) return false;
    fileInput.dataset.videoAnalysisReconnect = reconnect ? "1" : "";
    fileInput.value = "";
    fileInput.click();
    return true;
  }

  async function openLocalVideoPicker(context = {}, options = {}) {
    const run = ensureRuntime(context);
    const session = run.store.getState();
    const win = context.win || window;
    const capabilities = browserFileAccessCapabilities(win);
    if (capabilities.fileSystemAccessSupported) {
      try {
        const selection = await pickLocalVideoFile(win);
        if (!isSameVideoSession(session, run.store.getState())) return false;
        run.store.setState(capabilities);
        if (selection?.file) {
          await handleFileSelection(selection.file, context, { ...options, handle: selection.handle });
          return true;
        }
        return true;
      } catch (error) {
        if (isAbortError(error)) return true;
        if (!isSameVideoSession(session, run.store.getState())) return false;
        if (isFilePickerUserGestureError(error) && openFileInputFallback(context, options.fileInput, options.reconnect)) {
          run.store.setState({
            ...capabilities,
            status: "ready",
            message: "Choose a local video file.",
            error: "",
          });
          return true;
        }
        run.store.setState({ ...capabilities, status: "error", message: "", error: error.message || "Could not open local video file." });
        return false;
      }
    }
    run.store.setState(capabilities);
    return openFileInputFallback(context, options.fileInput, options.reconnect);
  }

  async function restoreLocalVideoHandle(context = {}, options = {}) {
    const run = ensureRuntime(context);
    const state = run.store.getState();
    const request = run.localVideoRestoreRequest = Symbol();
    const isCurrent = () => run.localVideoRestoreRequest === request && isSameVideoSession(state, run.store.getState());
    const identifier = registeredVideoFileId(state);
    const linked = Boolean(identifier && state.match?.id && state.video?.id);
    run.store.update((current) => ({
      ...current,
      status: "restoring-local-video",
      ...(linked ? { localFileStatus: "checking", folderPairing: "" } : {}),
      message: options.silent ? current.message : "Restoring local file connection.",
      error: "",
      ...browserFileAccessCapabilities(context.win || window),
    }));
    try {
      let result = await restoreLocalVideoHandleForState({
        state,
        context,
        requestReadPermission: Boolean(options.requestPermission),
      }).catch(error => {
        if (!linked) throw error;
        return { ok: false, patch: localVideoStatusPatch("linked-unavailable", "Reconnect local file on this device") };
      });
      if (!result.ok && linked && isCurrent()) {
        const local = await companionPlayback(context, {
          matchId: state.match.id, videoId: state.video.id, identifier,
          displayName: state.source?.display_name || state.video.title,
          durationMs: state.video.duration_ms || state.video.durationMs,
        }, isCurrent);
        if (local?.reference) {
          result = { ok: true, reference: local.reference, patch: localVideoStatusPatch("restored", "Connected via FS Companion", {
            localFileHandleIdentity: buildLocalVideoHandleIdentity(state, context),
            nativePlaybackReady: false, bridgeFallbackRecommended: false, playbackPreparation: { active: false, token: "" },
          }) };
        } else if (local?.pairing) result.patch.folderPairing = local.pairing;
      }
      if (!isCurrent()) {
        revokeLocalVideoReference(result.reference, context.win || window);
        return false;
      }
      if (result.ok && result.reference) {
        const metadataPatch = await ensureMetadataForRestoredReference(run, context, result.reference, result.record);
        if (!isCurrent()) {
          revokeLocalVideoReference(result.reference, context.win || window);
          return false;
        }
        revokeLocalVideoReference(state.videoRef, context.win || window);
        run.store.update((current) => ({
          ...current,
          ...metadataPatch,
          videoRef: result.reference,
          ...result.patch,
          localFileHandleIdentity: metadataPatch.localFileHandleIdentity || result.patch?.localFileHandleIdentity,
          status: current.status === "restoring-local-video" ? "ready" : current.status,
          message: options.silent ? current.message : metadataPatch.video ? "Local file and video metadata restored." : "Local file connected on this device.",
          error: options.silent ? current.error : "",
        }));
        if (run.store.getState().canEdit && !result.reference.folderPlayback) {
          void prepareLocalPlayerClipSource({ videoRef: result.reference, win: context.win || window, background: true }).catch(() => {});
        }
        return true;
      }
      run.store.update((current) => ({
        ...current,
        ...result.patch,
        status: current.status === "restoring-local-video" ? "ready" : current.status,
        message: options.silent ? "" : result.patch?.localFileMessage || current.message,
        error: options.silent ? current.error : "",
      }));
      return false;
    } catch (error) {
      if (!isCurrent()) return false;
      run.store.setState({
        status: "error",
        ...(linked ? { localFileStatus: "linked-unavailable" } : {}),
        message: "",
        error: error.message || "Could not restore the local file connection.",
        nativePlaybackReady: false,
      });
      return false;
    }
  }

  async function handleFileSelection(file, context = {}, options = {}) {
    const run = ensureRuntime(context);
    const session = run.store.getState();
    const previous = session.videoRef;
    let reference;
    run.localVideoRestoreRequest = null;
    try {
      const capabilities = browserFileAccessCapabilities(context.win || window);
      reference = await createLocalVideoReference(file, context.win || window);
      if (!isSameVideoSession(session, run.store.getState())) {
        revokeLocalVideoReference(reference, context.win || window);
        return;
      }
      const registeredId = registeredVideoFileId(session);
      const reusingSource = hasVideoAnalysisMetadata(session) && registeredId === reference.localVideoIdentifier;
      if (options.reconnect && registeredId && !reusingSource) {
        revokeLocalVideoReference(reference, context.win || window);
        throw new Error("This file does not match the linked video.");
      }
      revokeLocalVideoReference(previous, context.win || window);
      const playbackWarning = reference.playbackCompatibility?.warning || "";
      const sessionOnlyMessage = capabilities.fileSystemAccessSupported
        ? "Local file linked for this session. Browser permission was not saved."
        : "Local file linked for this session. Use Chrome or Edge to remember it on this device.";
      const initialStatusPatch = playbackWarning
        ? localVideoStatusPatch("browser-unplayable", "Browser cannot play this file")
        : localVideoStatusPatch(options.handle ? "restored" : "session-only", options.handle ? "Local file connected on this device" : sessionOnlyMessage);
      run.store.setState({
        view: "workspace",
        activeAnalysisRoomTab: options.keepAnalysisTab ? run.store.getState().activeAnalysisRoomTab : "fs-player",
        videoRef: reference,
        playbackPreparation: { active: false, token: "" },
        status: playbackWarning ? "error" : reusingSource ? "ready" : "saving-source",
        message: playbackWarning ? "" : "Local video linked.",
        error: playbackWarning,
        nativePlaybackReady: false,
        bridgeFallbackRecommended: Boolean(playbackWarning),
        ...capabilities,
        ...initialStatusPatch,
      });
      const linkState = run.store.getState();
      if (linkState.canEdit) {
        void prepareLocalPlayerClipSource({ videoRef: reference, win: context.win || window }).catch(() => {});
      }
      if (reusingSource) {
        if (options.handle) {
          await persistLocalVideoHandle({ state: linkState, context, handle: options.handle, reference }).catch(() => {});
        }
        if (isSameVideoSession(session, run.store.getState())) await loadClips();
        return;
      }
      const pendingSchedule = linkState.pendingScheduleLink || {};
      const activeMatch = linkState.match || {};
      const payload = await run.videos.createLocalVideoSource({
        displayName: reference.displayName,
        localVideoIdentifier: reference.localVideoIdentifier,
        fileSizeBytes: reference.fileSizeBytes,
        durationMs: reference.durationMs,
        matchId: activeMatch.id || "",
        matchTitle: activeMatch.title || pendingSchedule.title || reference.displayName,
        matchDate: activeMatch.match_date || activeMatch.matchDate || pendingSchedule.matchDate || "",
        eventType: activeMatch.event_type || activeMatch.eventType || activeMatch.metadata?.eventType || pendingSchedule.eventType || "",
        scheduleEventId: activeMatch.schedule_event_id || activeMatch.scheduleEventId || pendingSchedule.scheduleEventId || "",
        scheduleDayKey: activeMatch.schedule_day_key || activeMatch.scheduleDayKey || pendingSchedule.scheduleDayKey || pendingSchedule.matchDate || "",
        opponent: activeMatch.opponent || pendingSchedule.opponent || "",
      });
      if (!isSameVideoSession(session, run.store.getState())) return;
      const identity = buildLocalVideoHandleIdentity(run.store.getState(), context, {
        match: payload.match,
        video: payload.video,
        source: payload.source,
        reference,
      });
      run.store.update((state) => {
        const preservePlaybackPreparation = shouldPreservePlaybackPreparation(state);
        const match = payload.match || state.match || { id: payload.video?.match_id, title: reference.displayName };
        const disconnected = state.match?.disconnected_video_ids;
        return {
          ...state,
          match: disconnected?.length && match.id === state.match?.id
            ? { ...match, disconnected_video_ids: disconnected.filter(id => id !== payload.video?.id) }
            : match,
          video: payload.video,
          source: payload.source,
          pendingScheduleLink: null,
          localFileHandleIdentity: identity,
          status: preservePlaybackPreparation ? state.status : playbackWarning ? "error" : "ready",
          message: preservePlaybackPreparation ? state.message : playbackWarning ? "" : "Video metadata saved.",
          error: preservePlaybackPreparation ? state.error : playbackWarning,
          bridgeFallbackRecommended: Boolean(playbackWarning),
        };
      });
      if (options.handle) {
        try {
          await persistLocalVideoHandle({
            state: run.store.getState(),
            context,
            handle: options.handle,
            reference,
            payload,
          });
          run.store.update((state) => ({
            ...state,
            localFileHandleIdentity: identity,
            localFileMessage: playbackWarning ? state.localFileMessage : "Local file connected on this device",
          }));
        } catch {
          run.store.update((state) => ({
            ...state,
            localFileMessage: "Local file linked for this session. Browser could not remember the file handle.",
          }));
        }
      }
      await libraryController().loadLibrary({ silent: true });
      await loadClips();
    } catch (error) {
      if (isSameVideoSession(session, run.store.getState())) {
        const clearUnregistered = (session.match?.disconnected_video_ids?.length || isIdpSession(session.match)) && !session.video?.id
          && reference && run.store.getState().videoRef === reference;
        if (clearUnregistered) revokeLocalVideoReference(reference, context.win || window);
        run.store.setState({
          ...(clearUnregistered ? { videoRef: null, nativePlaybackReady: false, bridgeFallbackRecommended: false, ...localVideoStatusPatch("none", "No video linked") } : {}),
          status: "error", error: error.message || "Could not load video.",
        });
      }
    }
  }

  return { openLocalVideoPicker, restoreLocalVideoHandle, handleFileSelection };
}
