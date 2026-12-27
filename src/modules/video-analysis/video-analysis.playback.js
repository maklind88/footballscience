import { runtime, videoElement, syncPlaybackControls } from "./video-analysis.context.js";
import {
  activeMediaReference, activeMediaAngle, matchTimeFromActiveVideoMs,
} from "./services/mediaProductionService.js";
import { updateActiveMediaDurationState } from "./services/mediaPlaybackStateService.js";
import { isPreparedPlaybackUrl, localVideoStatusPatch } from "./services/localVideoSessionService.js";
import { shouldPreservePlaybackPreparation } from "./video-analysis.media-access.js";
import {
  describeVideoPlaybackError, toggleVideoPlayback, getVideoCurrentMs,
} from "./services/videoPlaybackService.js";
import { ensureRuntime, timelineController } from "./video-analysis.runtime.js";
import { sessionTimelineEndMs } from "./timeline/timeline.service.js";
import { createPlayableLocalCopy } from "./services/localPlaybackTranscodeService.js";

const PLAYBACK_RATE_OPTIONS = [0.5, 1, 1.5, 2, 3];

function normalizePlaybackRate(value = 1) {
  const numeric = Number(value);
  return PLAYBACK_RATE_OPTIONS.includes(numeric) ? numeric : 1;
}

function updateVideoDuration(durationMs = 0) {
  const safeDurationMs = Math.round(Number(durationMs || 0));
  if (!Number.isFinite(safeDurationMs) || safeDurationMs <= 0) return;
  const state = runtime?.store.getState();
  const activeReference = activeMediaReference(state || {});
  const currentDurationMs = Math.round(Number(activeReference?.durationMs || 0));
  if (!activeReference || currentDurationMs === safeDurationMs) return;
  runtime?.store.update((current) => updateActiveMediaDurationState(current, safeDurationMs));
}

function isBridgeNotRunningError(error) {
  return /^Local video bridge is not/i.test(String(error?.message || error || ""));
}

function isCurrentVideoElement(video) {
  return Boolean(video && video === videoElement(runtime?.context || {}));
}

function updateVideoDurationFromElement(video) {
  updateVideoDuration(Math.round(Number(video?.duration || 0) * 1000));
}

export function markNativePlaybackReady(video) {
  const state = runtime?.store.getState();
  const reference = activeMediaReference(state || {});
  const angle = activeMediaAngle(state || {});
  if (!reference || video?.error) return;
  if (!isCurrentVideoElement(video)) return;
  if (state.playbackPreparation?.active || state.status === "preparing-playback") return;
  const preparedPlayback = isPreparedPlaybackUrl(reference.objectUrl);
  const nextStatus = preparedPlayback ? "prepared" : "native-ready";
  updateVideoDurationFromElement(video);
  if (angle && !angle.primary) {
    // A ready secondary feed says nothing about a pending or failed file connection.
    runtime?.mediaRuntime?.controller.syncSecondaryVideos(video);
    return;
  }
  if (state.nativePlaybackReady && state.localFileStatus === nextStatus && !state.error) return;
  runtime?.store.update((current) => ({
    ...current,
    status: "ready",
    message: current.message,
    error: "",
    nativePlaybackReady: true,
    bridgeFallbackRecommended: false,
    ...localVideoStatusPatch(
      nextStatus,
      preparedPlayback ? "Prepared copy ready" : "Native playback ready"
    ),
  }));
}

function setVideoPlaybackError(video) {
  const state = runtime?.store.getState();
  if (!isCurrentVideoElement(video)) return;
  if (shouldPreservePlaybackPreparation(state)) return;
  const reference = activeMediaReference(state || {}) || state?.videoRef;
  const angle = activeMediaAngle(state || {});
  const message = reference?.playbackCompatibility?.warning || describeVideoPlaybackError(video, reference);
  if (!message) return;
  if (state?.status === "error" && state.error === message) return;
  if (angle && !angle.primary) {
    runtime?.store.update((current) => ({
      ...current,
      mediaProduction: { ...(current.mediaProduction || {}), error: message },
    }));
    return;
  }
  runtime?.store.setState({
    status: "error",
    message: "",
    error: message,
    nativePlaybackReady: false,
    bridgeFallbackRecommended: true,
    ...localVideoStatusPatch("browser-unplayable", "Browser cannot play this file"),
  });
}

export function togglePlayback(context = {}) {
  const video = videoElement(context);
  toggleVideoPlayback(video).then((playing) => {
    syncPlaybackControls(context, video, playing);
    if (!playing && video?.error) setVideoPlaybackError(video);
  });
}

export function applyPlaybackRate(context = {}, video = videoElement(context)) {
  const rate = normalizePlaybackRate(ensureRuntime(context).store.getState().fsPlayer?.playbackRate || 1);
  if (video) video.playbackRate = rate;
  return rate;
}

export function setPlaybackRate(context = {}, value = 1) {
  const run = ensureRuntime(context);
  const rate = normalizePlaybackRate(value);
  const video = videoElement(context);
  if (video) video.playbackRate = rate;
  run.store.update((state) => ({
    ...state,
    fsPlayer: {
      ...(state.fsPlayer || {}),
      playbackRate: rate,
    },
  }));
  return true;
}

export function nudgePlayer(context = {}, deltaMs = 0) {
  const video = videoElement(context);
  const state = ensureRuntime(context).store.getState();
  if (!video && !sessionTimelineEndMs(state)) return false;
  const at = video ? matchTimeFromActiveVideoMs(state, getVideoCurrentMs(video)) : state.timeline?.playheadMs || 0;
  const nextMs = Math.max(0, at + Math.round(Number(deltaMs || 0)));
  timelineController(context).seekToMs(nextMs, { commit: true });
  return true;
}

export async function preparePlayableCopy(context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (!state.videoRef) {
    run.store.setState({
      status: "error",
      message: "",
      error: "Reload the original local file before preparing a playable copy.",
      playbackPreparation: { active: false, token: "" },
      nativePlaybackReady: false,
      bridgeFallbackRecommended: true,
      ...localVideoStatusPatch("browser-unplayable", "Browser cannot play this file"),
    });
    return false;
  }
  const token = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  run.store.update((current) => ({
    ...current,
    status: "preparing-playback",
    message: "Preparing local playback copy.",
    error: "",
    nativePlaybackReady: false,
    bridgeFallbackRecommended: true,
    ...localVideoStatusPatch("preparing", "Preparing browser-safe copy"),
    playbackPreparation: { active: true, token },
  }));
  try {
    const playableReference = await createPlayableLocalCopy(state.videoRef, context.win || window);
    run.store.update((current) => ({
      ...current,
      videoRef: playableReference,
      status: "ready",
      message: "Playable local copy ready.",
      error: "",
      nativePlaybackReady: true,
      bridgeFallbackRecommended: false,
      ...localVideoStatusPatch("prepared", "Prepared copy ready"),
      playbackPreparation: { active: false, token: "" },
    }));
    return true;
  } catch (error) {
    run.store.update((current) => ({
      ...current,
      status: "error",
      message: "",
      error: error.message || "Could not prepare playable copy.",
      nativePlaybackReady: false,
      bridgeFallbackRecommended: true,
      ...localVideoStatusPatch(
        isBridgeNotRunningError(error) ? "bridge-not-running" : "browser-unplayable",
        isBridgeNotRunningError(error) ? "Bridge not running" : "Browser cannot play this file"
      ),
      playbackPreparation: { active: false, token: "" },
    }));
    return false;
  }
}

export function bindVideoRuntimeHandlers(video, context = {}) {
  const effectiveContext = runtime?.context || context;
  video.ontimeupdate = () => {
    // An edge preview owns the clock. A lineup repaint would detach the
    // captured handle, and a replay loop could seek away from the edge.
    if (runtime?.trainingDrag?.preview?.video === video) {
      runtime.mediaRuntime?.controller.syncSecondaryVideos(video);
      return;
    }
    timelineController(effectiveContext).handleVideoTimeUpdate(video);
    runtime?.mediaRuntime?.controller.handleVideoTimeUpdate(video);
  };
  video.onloadedmetadata = () => {
    markNativePlaybackReady(video);
    runtime?.mediaRuntime?.controller.syncSecondaryVideos(video);
  };
  video.oncanplay = () => {
    markNativePlaybackReady(video);
    runtime?.mediaRuntime?.controller.syncSecondaryVideos(video);
  };
  video.onplay = () => {
    syncPlaybackControls(effectiveContext, video, true);
    runtime?.mediaRuntime?.controller.syncSecondaryVideos(video);
  };
  video.onplaying = () => {
    runtime?.matchAnalysis?.observe();
    markNativePlaybackReady(video);
    syncPlaybackControls(effectiveContext, video, true);
    runtime?.mediaRuntime?.controller.syncSecondaryVideos(video);
  };
  video.onpause = () => {
    syncPlaybackControls(effectiveContext, video, false);
    runtime?.mediaRuntime?.controller.syncSecondaryVideos(video);
  };
  video.onended = () => {
    syncPlaybackControls(effectiveContext, video, false);
    runtime?.mediaRuntime?.controller.syncSecondaryVideos(video);
  };
  video.onerror = () => setVideoPlaybackError(video);
}
