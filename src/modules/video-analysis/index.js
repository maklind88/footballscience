import { normalizeVideoAnalysisPlayers } from "./video-analysis.state.js";
import { createArchivedPlayerVisibility } from "../squad/archived-player-visibility.mjs";
import {
  ensureRuntime, libraryController, playlistLibrary, restoreLocalVideoHandle, scheduleToastDismiss, loadPresentationSources,
} from "./video-analysis.runtime.js";
import { browserFileAccessCapabilities } from "./services/localVideoSessionService.js";
import { loadClips, loadSavedSearches } from "./video-analysis.clip-list.js";
import { activeAnalysisRoomTab } from "./components/AnalysisRoomShell.js";
import { loadPresentations } from "./video-analysis.presentations.js";
import { getRoot, runtime } from "./video-analysis.context.js";
import { bindRootEventFallback } from "./video-analysis.dom-events.js";
import { handleChange, handleInput, handleSubmit } from "./video-analysis.fields.js";
import { handleClick } from "./video-analysis.click.js";
import {
  handleContextMenu, handlePointerDown, handlePointerMove, handlePointerUp, handleWheel,
} from "./video-analysis.pointer.js";
import { handleDragOver, handleDragStart, handleDrop } from "./video-analysis.drag.js";
import { paint } from "./video-analysis.paint.js";
import {
  bindFsPlayerLifecycle, bindFsPlayerHistoryGuard, handleFsPlayerGlobalWheel,
  updateFsPlayerPointerGuard,
} from "./video-analysis.shuttle.js";
import { handleKeydown, handleKeyup } from "./video-analysis.keyboard.js";

export { resetVideoAnalysisRuntimeForTests } from "./video-analysis.runtime.js";
export {
  handleDragStart, handleDragOver, handleDrop,
  handlePointerDown, handlePointerMove, handlePointerUp, handleWheel, handleContextMenu,
  handleClick, handleInput, handleChange, handleSubmit, handleKeydown, handleKeyup,
};

async function initialize(context = {}) {
  const run = ensureRuntime(context);
  run.store.setState({ status: "loading", error: "", ...browserFileAccessCapabilities(context.win || window) });
  try {
    await libraryController().loadLibrary();
    // Resolve shared references only against the signed-in team's normal library.
    const sharedKey = new URLSearchParams((context.win || window).location?.search).get("playlist");
    if (sharedKey && /^(timeline|presentation):/.test(sharedKey)) {
      run.store.update(state => ({ ...state, view: "workspace", activeAnalysisRoomTab: "presentation",
        presentation: { ...state.presentation, mode: "overview" },
        playlistLibrary: { ...state.playlistLibrary, sharedKey, status: "loading" } }));
      loadPresentationSources(null, { silent: true });
    }
    await run.tagPanels.load({ silent: true });
    if (run.store.getState().view !== "library") await loadClips();
    if (activeAnalysisRoomTab(run.store.getState()) === "match-report") run.clipBrowser.load();
    await loadSavedSearches();
    await loadPresentations({ skipSources: true });
    if (run.store.getState().activeAnalysisRoomTab === "presentation") await playlistLibrary(context).load();
    if (run.store.getState().match?.id || run.store.getState().video?.id) {
      await restoreLocalVideoHandle(context, { silent: true });
    }
    await run.trackingRuntime.persistence.restore();
    await run.trackingRuntime.workspace.restore();
    await run.trackingRuntime.correctionOutbox.restore();
    await run.trackingRuntime.candidate.restore();
    run.store.update((current) => ({ ...current, status: current.status === "loading" ? "ready" : current.status }));
  } catch (error) {
    run.store.setState({ status: "ready", error: error.message || "" });
  }
  run.trackingRuntime.persistence.start();
  run.trackingRuntime.workspace.start();
  run.trackingRuntime.correctionOutbox.start();
  run.trackingRuntime.candidate.start();
}

export function render(context = {}) {
  const run = ensureRuntime(context);
  const root = getRoot(context);
  if (!root) return;
  const profiles = context.getPlayerProfilesState?.();
  const roster = normalizeVideoAnalysisPlayers(profiles || {});
  run.isArchived = profiles?.archivedPlayers?.length ? createArchivedPlayerVisibility(profiles) : null;
  if (profiles && JSON.stringify(run.store.getState().players) !== JSON.stringify(roster)) {
    run.store.setState({ players: roster });
  }
  run.timelineRowOrder.bind(root);
  bindRootEventFallback(root, context, {
    change: handleChange,
    click: handleClick,
    contextmenu: handleContextMenu,
    dragover: handleDragOver,
    dragstart: handleDragStart,
    drop: handleDrop,
    input: handleInput,
    pointerdown: handlePointerDown,
    pointermove: handlePointerMove,
    pointerup: handlePointerUp,
    submit: handleSubmit,
    wheel: handleWheel,
  });
  if (!run.unsubscribe) {
    run.unsubscribe = run.store.subscribe((state) => {
      scheduleToastDismiss(context, state);
      paint(root, state);
    });
  }
  bindFsPlayerLifecycle(context);
  bindFsPlayerHistoryGuard(context);
  if (!run.keydownBound) {
    const win = context.win || window;
    win.addEventListener?.("keydown", (event) => handleKeydown(event, context), true);
    win.addEventListener?.("keyup", (event) => handleKeyup(event, context), true);
    run.keydownBound = true;
  }
  if (!run.wheelGuardBound) {
    const win = context.win || window;
    const doc = context.doc || document;
    const wheelGuard = (event) => {
      handleFsPlayerGlobalWheel(event, runtime?.context || context);
    };
    [win, doc, root].forEach((surface) => {
      surface?.addEventListener?.("wheel", wheelGuard, { capture: true, passive: false });
      surface?.addEventListener?.("mousewheel", wheelGuard, { capture: true, passive: false });
    });
    run.wheelGuardBound = true;
  }
  if (!run.pointerGuardBound) {
    const win = context.win || window;
    const doc = context.doc || document;
    const pointerGuard = (event) => updateFsPlayerPointerGuard(event, runtime?.context || context);
    [win, doc, root].forEach((surface) => {
      surface?.addEventListener?.("pointerover", pointerGuard, true);
      surface?.addEventListener?.("pointermove", pointerGuard, true);
      surface?.addEventListener?.("mouseover", pointerGuard, true);
    });
    win.addEventListener?.("blur", () => {
      ensureRuntime(runtime?.context || context).fsPlayerPointerInsideShuttle = false;
    });
    run.pointerGuardBound = true;
  }
  const currentState = run.store.getState();
  scheduleToastDismiss(context, currentState);
  paint(root, currentState);
  if (run.store.getState().status === "idle") initialize(context);
  else if (activeAnalysisRoomTab(currentState) === "match-report" && !currentState.clipLibrary?.browse && !currentState.clipLibrary?.analysisResults) run.clipBrowser.load();
}
