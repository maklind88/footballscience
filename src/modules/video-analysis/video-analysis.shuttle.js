import { moveSessionClock } from "./services/trainingSession.js";
import { getVideoCurrentMs } from "./services/videoPlaybackService.js";
import { matchTimeFromActiveVideoMs } from "./services/mediaProductionService.js";
import { ensureRuntime, timelineController } from "./video-analysis.runtime.js";
import {
  syncPlaybackControls, fsPlayerVideoFrameElement, videoElement, isFsPlayerInteractionActive,
  analysisRoomWorkspaceView, runtime, fsPlayerPlayerElement, fsPlayerWorkspaceElement,
} from "./video-analysis.context.js";
import {
  fsPlayerOwnsFullscreen, exitFsPlayerFullscreen, exitFsPlayerCodeMode, syncFsPlayerGestureContainment,
  setFsPlayerFullscreenState, shouldAbsorbFsPlayerHistoryNavigation,
  armFsPlayerHistoryGuard,
} from "./video-analysis.fullscreen.js";
import {
  VIDEO_SHUTTLE_IDLE_MS, VIDEO_SHUTTLE_MIN_SPEED, VIDEO_SHUTTLE_MAX_FRAME_MS,
  videoShuttleHasHorizontalIntent, videoShuttleHorizontalDelta, VIDEO_SHUTTLE_MIN_DELTA_PX,
  videoShuttleSpeedFromDelta,
} from "./services/videoShuttleGesture.js";
import { eventElement } from "./video-analysis.dom-events.js";
import { resetMovedCodePanels } from "./video-analysis.code-layout.js";

const videoShuttleTimers = new WeakMap();

const videoShuttleSessions = new WeakMap();

function videoShuttleDurationMs(state = {}, video = null) {
  const stateDurationMs = Math.round(Number(state.videoRef?.durationMs || 0));
  const videoDurationMs = Math.round(Number(video?.duration || 0) * 1000);
  return Math.max(1, stateDurationMs, Number.isFinite(videoDurationMs) ? videoDurationMs : 0);
}

function videoShuttleCurrentMs(state = {}, video = null) {
  const videoMs = getVideoCurrentMs(video);
  if (videoMs > 0 || Number(video?.readyState || 0) > 0) return matchTimeFromActiveVideoMs(state, videoMs);
  return Math.max(0, Math.round(Number(state.timeline?.playheadMs || 0)));
}

function commitVideoShuttlePlayhead(context = {}, video = null) {
  const state = ensureRuntime(context).store.getState();
  const currentMs = matchTimeFromActiveVideoMs(state, getVideoCurrentMs(video));
  ensureRuntime(context).store.update(current => moveSessionClock(current, currentMs));
}

function stopVideoShuttle(frame = null, context = {}) {
  if (!frame) return;
  const session = videoShuttleSessions.get(frame);
  const winRef = session?.winRef || context.win || globalThis.window;
  if (session?.timer && winRef?.clearTimeout) winRef.clearTimeout(session.timer);
  if (session?.frameId && winRef?.cancelAnimationFrame) winRef.cancelAnimationFrame(session.frameId);
  if (session?.video) {
    session.video.playbackRate = session.basePlaybackRate;
    session.video.muted = session.wasMuted;
    if (session.wasPaused) {
      session.video.pause?.();
    } else if (session.mode === "step") {
      const resumePromise = session.video.play?.();
      resumePromise?.catch?.(() => {});
    }
    timelineController(context).handleVideoTimeUpdate(session.video);
    commitVideoShuttlePlayhead(context, session.video);
    syncPlaybackControls(context, session.video);
  }
  frame.classList.remove("is-shuttle-scrubbing");
  videoShuttleSessions.delete(frame);
  videoShuttleTimers.delete(frame);
}

function forcePauseVideoShuttle(frame = null, context = {}) {
  if (!frame) return;
  const session = videoShuttleSessions.get(frame);
  const winRef = session?.winRef || context.win || globalThis.window;
  if (session?.timer && winRef?.clearTimeout) winRef.clearTimeout(session.timer);
  if (session?.frameId && winRef?.cancelAnimationFrame) winRef.cancelAnimationFrame(session.frameId);
  if (session?.video) {
    session.video.playbackRate = session.basePlaybackRate || 1;
    session.video.muted = session.wasMuted;
    session.video.pause?.();
    timelineController(context).handleVideoTimeUpdate(session.video);
    commitVideoShuttlePlayhead(context, session.video);
    syncPlaybackControls(context, session.video, false);
  }
  frame.classList.remove("is-shuttle-scrubbing");
  videoShuttleSessions.delete(frame);
  videoShuttleTimers.delete(frame);
}

export function pauseFsPlayerPlayback(context = {}) {
  const frame = fsPlayerVideoFrameElement(context);
  forcePauseVideoShuttle(frame, context);
  if (ensureRuntime(context).store.getState().fsPlayer?.fullscreen === true || fsPlayerOwnsFullscreen(context)) {
    exitFsPlayerFullscreen(context, { native: true, message: "" });
  }
  const video = videoElement(context);
  if (video) {
    video.pause?.();
    syncPlaybackControls(context, video, false);
    timelineController(context).handleVideoTimeUpdate(video);
    commitVideoShuttlePlayhead(context, video);
  }
  ensureRuntime(context).fsPlayerPointerInsideShuttle = false;
  return Boolean(video || frame);
}

function pauseFsPlayerIfInactive(context = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (isFsPlayerInteractionActive(context, state)) return false;
  syncFsPlayerGestureContainment(context, state);
  return pauseFsPlayerPlayback(context);
}

export function bindFsPlayerLifecycle(context = {}) {
  const run = ensureRuntime(context);
  const doc = context.doc || document;
  if (!run.lifecycleBound) {
    const view = analysisRoomWorkspaceView(context);
    if (view && typeof MutationObserver === "function") {
      run.workspaceObserver = new MutationObserver(() => pauseFsPlayerIfInactive(runtime?.context || context));
      run.workspaceObserver.observe(view, { attributes: true, attributeFilter: ["class", "hidden"] });
    }
    doc?.addEventListener?.("visibilitychange", () => {
      if (doc.hidden) pauseFsPlayerPlayback(runtime?.context || context);
    });
    doc.defaultView?.addEventListener("resize", () => resetMovedCodePanels(runtime?.context || context));
    run.lifecycleBound = true;
  }
  if (!run.fullscreenBound) {
    doc?.addEventListener?.("fullscreenchange", () => {
      const activeContext = runtime?.context || context;
      const activeRun = ensureRuntime(activeContext);
      const current = activeRun.store.getState();
      const ownsFullscreen = fsPlayerOwnsFullscreen(activeContext);
      if (current.fsPlayer?.fullscreen === true && !ownsFullscreen) {
        // Browsers can consume Escape. The in-app fullscreen toggle already cleared this flag.
        if (current.fsPlayer.mode === "code") return exitFsPlayerCodeMode(activeContext, { native: false });
        setFsPlayerFullscreenState(activeContext, false, { message: "", error: "" });
      }
    });
    run.fullscreenBound = true;
  }
}

export function bindFsPlayerHistoryGuard(context = {}) {
  const run = ensureRuntime(context);
  if (run.historyGuardBound) return;
  const win = context.win || window;
  win?.addEventListener?.("popstate", (event) => {
    const activeContext = runtime?.context || context;
    const activeRun = ensureRuntime(activeContext);
    const state = activeRun.store.getState();
    if (!activeRun.fsPlayerHistoryGuardArmed && !shouldAbsorbFsPlayerHistoryNavigation(activeContext, state)) return;
    if (!shouldAbsorbFsPlayerHistoryNavigation(activeContext, state)) {
      activeRun.fsPlayerHistoryGuardArmed = false;
      return;
    }
    event.preventDefault?.();
    event.stopPropagation?.();
    event.stopImmediatePropagation?.();
    armFsPlayerHistoryGuard(activeContext);
  }, true);
  run.historyGuardBound = true;
}

function scheduleVideoShuttleStop(frame = null, context = {}) {
  if (!frame) return;
  const session = videoShuttleSessions.get(frame);
  const winRef = session?.winRef || context.win || globalThis.window;
  const existingTimer = session?.timer || videoShuttleTimers.get(frame);
  if (existingTimer && winRef?.clearTimeout) winRef.clearTimeout(existingTimer);
  const nextTimer = winRef?.setTimeout?.(() => stopVideoShuttle(frame, context), VIDEO_SHUTTLE_IDLE_MS);
  if (session) session.timer = nextTimer;
  if (nextTimer) videoShuttleTimers.set(frame, nextTimer);
}

function createVideoShuttleSession(frame, video, context = {}) {
  const winRef = context.win || globalThis.window;
  const session = {
    basePlaybackRate: Number(video.playbackRate || 1) || 1,
    direction: 1,
    frameId: 0,
    lastFrameTime: 0,
    mode: "step",
    speed: VIDEO_SHUTTLE_MIN_SPEED,
    timer: 0,
    token: 0,
    video,
    wasMuted: Boolean(video.muted),
    wasPaused: Boolean(video.paused || video.ended),
    winRef,
  };
  videoShuttleSessions.set(frame, session);
  return session;
}

function videoShuttleStep(frame, context = {}) {
  const session = videoShuttleSessions.get(frame);
  if (!session?.video) return;
  const winRef = session.winRef || context.win || globalThis.window;
  const step = (timestamp = 0) => {
    const activeSession = videoShuttleSessions.get(frame);
    if (!activeSession || activeSession.mode !== "step") return;
    activeSession.frameId = 0;
    const elapsedMs = activeSession.lastFrameTime
      ? Math.min(VIDEO_SHUTTLE_MAX_FRAME_MS, Math.max(8, Number(timestamp || 0) - activeSession.lastFrameTime))
      : 16;
    activeSession.lastFrameTime = Number(timestamp || 0);
    const state = ensureRuntime(context).store.getState();
    const durationMs = videoShuttleDurationMs(state, activeSession.video);
    const currentMs = videoShuttleCurrentMs(state, activeSession.video);
    const nextMs = Math.max(0, Math.min(durationMs, currentMs + (activeSession.direction * activeSession.speed * elapsedMs)));
    timelineController(context).seekToMs(nextMs, { commit: false });
    if (nextMs <= 0 || nextMs >= durationMs) {
      scheduleVideoShuttleStop(frame, context);
      return;
    }
    activeSession.frameId = winRef?.requestAnimationFrame?.(step) || 0;
  };
  if (!session.frameId) session.frameId = winRef?.requestAnimationFrame?.(step) || 0;
}

function activateVideoShuttle(frame, video, context = {}, direction = 1, speed = VIDEO_SHUTTLE_MIN_SPEED) {
  const session = videoShuttleSessions.get(frame) || createVideoShuttleSession(frame, video, context);
  const winRef = session.winRef || context.win || globalThis.window;
  session.token += 1;
  const token = session.token;
  session.direction = direction;
  session.speed = speed;
  frame.classList.add("is-shuttle-scrubbing");
  video.muted = true;

  if (direction > 0) {
    if (session.frameId && winRef?.cancelAnimationFrame) winRef.cancelAnimationFrame(session.frameId);
    session.frameId = 0;
    session.lastFrameTime = 0;
    session.mode = "native-forward";
    video.playbackRate = speed;
    const playPromise = video.play?.();
    if (!playPromise?.then) {
      syncPlaybackControls(context, video, true);
      return;
    }
    playPromise.then(() => {
      if (videoShuttleSessions.get(frame) !== session || session.token !== token || session.mode !== "native-forward" || session.direction <= 0) return;
      syncPlaybackControls(context, video, true);
    }).catch(() => {
      if (videoShuttleSessions.get(frame) !== session || session.token !== token || session.direction <= 0) return;
      session.mode = "step";
      video.pause?.();
      videoShuttleStep(frame, context);
    });
    return;
  }

  if (session.mode === "native-forward") {
    video.playbackRate = session.basePlaybackRate;
  }
  video.pause?.();
  session.mode = "step";
  session.lastFrameTime = 0;
  videoShuttleStep(frame, context);
}

export function handleVideoFrameWheel(event = {}, context = {}) {
  const target = eventElement(event);
  const surface = target?.closest?.("[data-video-analysis-video-shuttle], .video-analysis-fs-player-deck");
  if (!surface || target.closest?.("input, select, textarea, a")) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;

  const video = videoElement(context);
  const frame = surface.matches?.("[data-video-analysis-video-shuttle]")
    ? surface
    : surface.querySelector?.(".video-analysis-video-frame");
  if (!video || !frame.contains(video)) return false;

  if (!videoShuttleHasHorizontalIntent(event)) return false;
  event.preventDefault?.();

  const horizontalDelta = videoShuttleHorizontalDelta(event);
  if (Math.abs(horizontalDelta) < VIDEO_SHUTTLE_MIN_DELTA_PX) return true;

  const direction = horizontalDelta > 0 ? 1 : -1;
  activateVideoShuttle(frame, video, context, direction, videoShuttleSpeedFromDelta(horizontalDelta));
  scheduleVideoShuttleStop(frame, context);
  return true;
}

export function updateFsPlayerPointerGuard(event = {}, context = {}) {
  const run = ensureRuntime(context);
  const target = eventElement(event);
  const player = fsPlayerPlayerElement(context);
  const isInside = Boolean(target && player?.contains?.(target));
  run.fsPlayerPointerInsideShuttle = isInside;
  if (isInside) {
    armFsPlayerHistoryGuard(context);
  }
}

function fsPlayerGlobalWheelFrame(event = {}, context = {}, state = {}) {
  const target = eventElement(event);
  const frame = fsPlayerVideoFrameElement(context);
  const player = fsPlayerPlayerElement(context);
  if (!frame || !player) return null;
  if (fsPlayerOwnsFullscreen(context)) return frame;
  if (target && player.contains?.(target)) return frame;
  if (ensureRuntime(context).fsPlayerPointerInsideShuttle) return frame;
  if (state.fsPlayer?.mode === "code" && target && player.contains?.(target)) return frame;
  return null;
}

function fsPlayerWheelTargetInfo(event = {}, context = {}, state = {}) {
  const target = eventElement(event);
  const workspace = fsPlayerWorkspaceElement(context);
  const frame = fsPlayerVideoFrameElement(context);
  const player = fsPlayerPlayerElement(context);
  if (!workspace || !frame || !player) {
    return { shouldContain: false, frame: null, allowTimeline: false };
  }

  const ownsFullscreen = fsPlayerOwnsFullscreen(context);
  const targetInWorkspace = Boolean(target && workspace.contains?.(target));
  const targetInPlayer = Boolean(target && player.contains?.(target));
  const targetInTimeline = Boolean(target?.closest?.(
    ".video-analysis-fs-player-timeline, [data-video-analysis-timeline-module], [data-video-analysis-timeline-pan]"
  ));
  const pointerInsidePlayer = ensureRuntime(context).fsPlayerPointerInsideShuttle;
  const codeMode = state.fsPlayer?.mode === "code";
  const shouldContain = ownsFullscreen || codeMode || targetInWorkspace || targetInPlayer || pointerInsidePlayer;
  if (!shouldContain) {
    return { shouldContain: false, frame: null, allowTimeline: false };
  }
  if (targetInTimeline) {
    return { shouldContain: true, frame: null, allowTimeline: true };
  }
  const shouldShuttle = ownsFullscreen || targetInPlayer || pointerInsidePlayer || codeMode;
  return { shouldContain: true, frame: shouldShuttle ? frame : null, allowTimeline: false };
}

export function handleFsPlayerGlobalWheel(event = {}, context = {}) {
  if (event.__videoAnalysisHandled) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (!videoShuttleHasHorizontalIntent(event)) return false;

  const run = ensureRuntime(context);
  if (run.timelineClipEditor?.isOpen()) return false;
  const state = run.store.getState();
  if (!isFsPlayerInteractionActive(context, state)) return false;

  const target = eventElement(event);
  if (target?.closest?.("input, select, textarea, a")) return false;

  const targetInfo = fsPlayerWheelTargetInfo(event, context, state);
  if (!targetInfo.shouldContain) return false;

  armFsPlayerHistoryGuard(context);
  event.preventDefault?.();
  if (targetInfo.allowTimeline) return false;

  event.stopPropagation?.();
  event.stopImmediatePropagation?.();
  event.__videoAnalysisHandled = true;

  const frame = targetInfo.frame || fsPlayerGlobalWheelFrame(event, context, state);
  if (!frame) return true;

  const video = videoElement(context);
  if (!video) return true;

  const horizontalDelta = videoShuttleHorizontalDelta(event);
  if (Math.abs(horizontalDelta) < VIDEO_SHUTTLE_MIN_DELTA_PX) return true;

  const direction = horizontalDelta > 0 ? 1 : -1;
  activateVideoShuttle(frame, video, context, direction, videoShuttleSpeedFromDelta(horizontalDelta));
  scheduleVideoShuttleStop(frame, context);
  return true;
}
