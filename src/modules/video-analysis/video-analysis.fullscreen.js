import { ensureRuntime } from "./video-analysis.runtime.js";
import {
  isFsPlayerInteractionActive, getRoot, fsPlayerWorkspaceElement, fsPlayerVideoFrameElement,
} from "./video-analysis.context.js";

const FS_PLAYER_HISTORY_GUARD_KEY = "__footballScienceFsPlayerHistoryGuard";

const FS_PLAYER_HISTORY_GUARD_DEPTH_KEY = "__footballScienceFsPlayerHistoryGuardDepth";

const FS_PLAYER_HISTORY_GUARD_DEPTH = 3;

function fsPlayerHistoryGuardState(state = {}, depth = 1) {
  return {
    ...((state && typeof state === "object") ? state : {}),
    [FS_PLAYER_HISTORY_GUARD_KEY]: true,
    [FS_PLAYER_HISTORY_GUARD_DEPTH_KEY]: depth,
  };
}

export function armFsPlayerHistoryGuard(context = {}) {
  const win = context.win || globalThis.window;
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (!isFsPlayerInteractionActive(context, state)) return false;
  if (!win?.history?.pushState || !win.location?.href) return false;
  try {
    const currentState = win.history.state;
    const currentDepth = currentState?.[FS_PLAYER_HISTORY_GUARD_KEY]
      ? Math.max(0, Number(currentState?.[FS_PLAYER_HISTORY_GUARD_DEPTH_KEY] || 1))
      : 0;
    if (currentDepth >= FS_PLAYER_HISTORY_GUARD_DEPTH) {
      run.fsPlayerHistoryGuardArmed = true;
      run.fsPlayerHistoryGuardDepth = currentDepth;
      return true;
    }
    for (let depth = currentDepth + 1; depth <= FS_PLAYER_HISTORY_GUARD_DEPTH; depth += 1) {
      win.history.pushState(fsPlayerHistoryGuardState(win.history.state, depth), "", win.location.href);
    }
    run.fsPlayerHistoryGuardArmed = true;
    run.fsPlayerHistoryGuardDepth = FS_PLAYER_HISTORY_GUARD_DEPTH;
    return true;
  } catch {
    return false;
  }
}

export function shouldAbsorbFsPlayerHistoryNavigation(context = {}, state = {}) {
  if (!isFsPlayerInteractionActive(context, state)) return false;
  return true;
}

export function syncFsPlayerGestureContainment(context = {}, state = {}) {
  const doc = context.doc || getRoot(context)?.ownerDocument || document;
  const body = doc?.body;
  const root = doc?.documentElement;
  if (!body?.classList || !root?.classList) return;
  const isActive = isFsPlayerInteractionActive(context, state);
  const isCodeMode = isActive && state.fsPlayer?.mode === "code";
  const isFullscreen = isActive && state.fsPlayer?.fullscreen === true;
  [root, body].forEach((element) => {
    element.classList.toggle("is-video-analysis-fs-player-active", isActive);
    element.classList.toggle("is-video-analysis-fs-player-code-mode", isCodeMode);
    element.classList.toggle("is-video-analysis-fs-player-fullscreen", isFullscreen);
  });
  if (isActive) {
    armFsPlayerHistoryGuard(context);
  } else if (!isActive) {
    const run = ensureRuntime(context);
    run.fsPlayerHistoryGuardArmed = false;
    run.fsPlayerHistoryGuardDepth = 0;
    run.fsPlayerPointerInsideShuttle = false;
  }
}

export function fsPlayerOwnsFullscreen(context = {}) {
  const fullscreenElement = (context.doc || document)?.fullscreenElement || null;
  const workspace = fsPlayerWorkspaceElement(context);
  return Boolean(
    fullscreenElement
    && workspace
    && (
      fullscreenElement === workspace
      || workspace.contains?.(fullscreenElement)
      || fullscreenElement.contains?.(workspace)
    )
  );
}

function fsPlayerFullscreenRequestElement(context = {}) {
  const doc = context.doc || getRoot(context)?.ownerDocument || document;
  return doc?.documentElement || doc?.body || fsPlayerWorkspaceElement(context) || fsPlayerVideoFrameElement(context);
}

async function requestNativeFullscreen(element) {
  if (!element?.requestFullscreen) return false;
  try {
    await element.requestFullscreen({ navigationUI: "hide" });
    return true;
  } catch {
    return false;
  }
}

function exitNativeFullscreen(context = {}) {
  const docRef = context.doc || document;
  if (!docRef?.fullscreenElement || !docRef?.exitFullscreen) return Promise.resolve(false);
  return docRef.exitFullscreen().then(() => true).catch(() => false);
}

export function setFsPlayerFullscreenState(context = {}, fullscreen = false, patch = {}) {
  const run = ensureRuntime(context);
  run.store.update((state) => ({
    ...state,
    fsPlayer: {
      ...(state.fsPlayer || {}),
      fullscreen: Boolean(fullscreen),
    },
    ...patch,
  }));
}

export function exitFsPlayerFullscreen(context = {}, options = {}) {
  setFsPlayerFullscreenState(context, false, {
    message: options.message ?? "",
    error: "",
  });
  if (options.native !== false) {
    exitNativeFullscreen(context);
  }
  return true;
}

export function enterVideoFullscreen(context = {}, { automatic = false } = {}) {
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (state.fsPlayer?.fullscreen === true || fsPlayerOwnsFullscreen(context)) {
    return exitFsPlayerFullscreen(context, { native: true });
  }
  const element = fsPlayerFullscreenRequestElement(context);
  if (!element) {
    run.store.setState({ error: "Video area is not available yet.", message: "" });
    return false;
  }
  requestNativeFullscreen(element).then((ok) => {
    const current = run.store.getState();
    if (!isFsPlayerInteractionActive(context, current) || current.fsPlayer?.mode !== state.fsPlayer?.mode) {
      if (ok && fsPlayerOwnsFullscreen(context)) void exitNativeFullscreen(context);
      return;
    }
    if (current.fsPlayer?.mode === "code" && !fsPlayerOwnsFullscreen(context)) {
      if (!ok && !automatic) run.store.setState({ message: "Full screen unavailable. Code mode is still active." });
      return;
    }
    if (!ok && !fsPlayerOwnsFullscreen(context)) {
      setFsPlayerFullscreenState(context, true, {
        message: "Fullscreen mode ready.",
        error: "",
      });
      return;
    }
    setFsPlayerFullscreenState(context, true, {
      message: "",
      error: "",
    });
  });
  return true;
}

function enterFsPlayerCodeMode(context = {}) {
  const run = ensureRuntime(context);
  const doc = context.doc || getRoot(context)?.ownerDocument || document;
  const win = doc.defaultView;
  const alreadyFullscreen = fsPlayerOwnsFullscreen(context);
  run.store.update((state) => ({
    ...state,
    fsPlayer: {
      ...(state.fsPlayer || {}),
      // Use responsive defaults until a panel is moved or resized in this session.
      pip: null, timelinePip: null, codeWindowPip: null,
      videoFocus: false, focusPanels: null,
      mode: "code",
      fullscreen: alreadyFullscreen,
    },
    message: "",
    error: "",
  }));
  // Stay in the click gesture, but never wait for a host to grant fullscreen.
  // Embedded frames keep their own viewport and can expand explicitly.
  if (doc.fullscreenEnabled && !doc.fullscreenElement && win && win.top === win) {
    enterVideoFullscreen(context, { automatic: true });
  }
  return true;
}

export function exitFsPlayerCodeMode(context = {}, options = {}) {
  const run = ensureRuntime(context);
  run.store.update((state) => ({
    ...state,
    fsPlayer: {
      ...(state.fsPlayer || {}),
      mode: "standard",
      fullscreen: false,
    },
    message: "Code Mode closed.",
    error: "",
  }));
  if (options.native !== false && fsPlayerOwnsFullscreen(context)) {
    exitNativeFullscreen(context);
  }
  return true;
}

export function toggleFsPlayerCodeMode(context = {}) {
  const run = ensureRuntime(context);
  const isActive = run.store.getState().fsPlayer?.mode === "code";
  return isActive ? exitFsPlayerCodeMode(context) : enterFsPlayerCodeMode(context);
}
