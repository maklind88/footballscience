import { renderTacticalPlaybackIcon } from "./session-planner-tactical-playback-renderer.mjs";
import { bindFrameDrag } from "./session-planner-frame-drag.mjs";

import { createTacticalTimeline, getTacticalPlaybackPosition, tacticalMotionKeyframes } from "./session-planner-tactical-timing.mjs";
export { getTacticalPlaybackPosition, tacticalFrameDurationMs } from "./session-planner-tactical-timing.mjs";

let playbackInstance = 0;

export function createSessionPlannerTacticalPlaybackController({
  win = globalThis,
  getWorkspace,
  getEditorBlock,
  getMarkedFrameIds,
  markFrames,
  canEdit = () => false,
  renderVisual,
  readOnly = false,
  workspaceId = "session-planner",
}) {
  // SVG references resolve across the document, including the hidden source board.
  const playbackMarkerId = `session-playback-arrow-${++playbackInstance}`;
  let modal = null;
  let surface = null;
  let snapshot = null;
  let timeline = null;
  let source = null;
  let animations = [];
  let timedPasses = [];
  let locked = [];
  let segment = -1;
  let playing = false;
  let elapsed = 0;
  let lastTime = null;
  let request = null;
  let speed = 1;
  let loop = false;
  let resizeObserver = null;
  let boardSize = null;
  let editScroll = null;
  let editableAtStart = false;
  let viewAtMount = null;
  let unbindFrameDrag;
  let readonlyResizeObserver = null;

  function fitReadonlyBoard() {
    const wrap = modal?.querySelector(".session-readonly-viewport");
    const board = wrap?.querySelector(".session-readonly-source > .session-visual-board");
    if (!board?.clientWidth || !board.clientHeight) return;
    const scale = Math.min(wrap.clientWidth / board.clientWidth, wrap.clientHeight / board.clientHeight);
    wrap.style.setProperty("--readonly-board-scale", String(Math.max(0, scale)));
    board.querySelectorAll(".is-selected").forEach((element) => element.classList.remove("is-selected"));
  }

  function controls() { return modal?.querySelector(".session-tactical-playback"); }
  function cancelAnimations() {
    animations.forEach((animation) => animation.cancel());
    animations = [];
    timedPasses = [];
  }
  function cancelTick() {
    if (request !== null) win.cancelAnimationFrame(request);
    request = null;
    lastTime = null;
  }
  function syncControls() {
    const bar = controls();
    if (!bar) return;
    const play = bar.querySelector('[data-session-tactical-playback="play"]');
    const label = playing ? "Pause" : "Play";
    if (play.getAttribute("aria-label") !== label) {
      play.innerHTML = renderTacticalPlaybackIcon(playing ? "pause" : "play");
      play.setAttribute("aria-label", label);
      play.title = label;
    }
    bar.querySelector('[data-session-tactical-playback="loop"]').setAttribute("aria-pressed", String(loop));
    bar.querySelector("[data-session-tactical-playback-speed]").value = String(speed);
  }

  // Update only the strip so marking distant frames never moves the scroll position or canvas.
  function syncFrameSelection(ids = getMarkedFrameIds?.()) {
    const bar = controls();
    if (!bar || !ids || !canEdit()) return;
    const buttons = bar.querySelectorAll("[data-session-tactical-frame]");
    const remove = bar.querySelector("[data-session-delete-tactical-frame]");
    if (!remove) return;
    buttons.forEach((button, index) => {
      const active = button.classList.contains("is-active");
      const marked = ids.includes(button.dataset.sessionTacticalFrame);
      button.classList.toggle("is-marked", marked);
      button.setAttribute("aria-current", active ? "step" : "false");
      button.setAttribute("aria-pressed", String(ids.length ? marked : active));
      const name = button.getAttribute("aria-label");
      const label = /^Frame \d+$/.test(name) ? `Frame ${index + 1}` : name;
      if (label !== name) button.setAttribute("aria-label", label);
      button.title = buttons.length === 1 ? label : `${label} · ⌘/Ctrl-click to ${marked ? "deselect" : "select"} · ⌘/Ctrl-drag to select multiple frames`;
    });
    const all = ids.length === buttons.length;
    const label = all ? "Keep at least one frame. ⌘/Ctrl-click a frame to deselect it."
      : ids.length ? `Delete ${ids.length} selected frame${ids.length === 1 ? "" : "s"}` : "Delete frame";
    remove.disabled = all || buttons.length < 2;
    remove.title = label;
    remove.setAttribute("aria-label", label);
    if (ids.length) remove.dataset.frameCount = String(ids.length);
    else delete remove.dataset.frameCount;
  }

  function stop() {
    cancelTick();
    cancelAnimations();
    playing = false;
    snapshot = null;
    timeline = null;
    source = null;
    segment = -1;
    elapsed = 0;
    resizeObserver?.disconnect();
    resizeObserver = null;
    surface?.remove();
    surface = null;
    modal?.classList.remove("is-previewing-animation");
    if (editScroll) {
      editScroll.forEach(([element, left, top]) => { element.scrollLeft = left; element.scrollTop = top; });
      editScroll = null;
    }
    locked.forEach(([element, inert]) => { element.inert = inert; });
    locked = [];
    const bar = controls();
    if (bar) {
      bar.querySelector("[data-session-tactical-playhead]").value = "0";
      const view = getEditorBlock();
      const index = readOnly ? 0 : view?.tacticalFrames.findIndex((frame) => frame.id === view.tacticalActiveFrameId) ?? 0;
      bar.querySelector("[data-session-tactical-playback-status]").textContent = `Frame ${index + 1} / ${view?.tacticalFrames.length || 1}`;
      syncControls();
    }
  }

  function fitPreview() {
    if (!surface || !boardSize) return;
    const scale = Math.min(surface.clientWidth / boardSize.width, surface.clientHeight / boardSize.height);
    surface.style.setProperty("--playback-board-scale", String(Math.max(0, scale)));
  }

  function prepare() {
    if (snapshot) return true;
    const view = getEditorBlock();
    const wrap = modal?.querySelector("[data-session-tactical-canvas-wrap]");
    if (!wrap || !view || view.tacticalFrames.length < 2) return false;
    const board = wrap.querySelector(readOnly ? ".session-readonly-source > .session-visual-board" : ".session-visual-board-editor");
    if (!board?.clientWidth || !board.clientHeight) return false;
    boardSize = { width: board.clientWidth, height: board.clientHeight };
    editScroll = [wrap, modal.querySelector(".session-tacticalboard-layout")].filter(Boolean)
      .map((element) => [element, element.scrollLeft, element.scrollTop]);
    source = view;
    editableAtStart = canEdit();
    snapshot = structuredClone(view);
    timeline = createTacticalTimeline(snapshot.tacticalFrames);
    surface = win.document.createElement("div");
    surface.className = "session-tactical-playback-surface";
    surface.setAttribute("aria-label", "Exercise animation preview");
    surface.inert = true;
    surface.style.setProperty("--playback-board-width", `${boardSize.width}px`);
    surface.style.setProperty("--playback-board-height", `${boardSize.height}px`);
    wrap.appendChild(surface);
    modal.classList.add("is-previewing-animation");
    locked = Array.from(modal.querySelectorAll(".session-tacticalboard-toolbox, .session-tacticalboard-inspector, .session-visual-board-editor"))
      .map((element) => [element, element.inert]);
    locked.forEach(([element]) => { element.inert = true; });
    if (win.ResizeObserver) {
      resizeObserver = new win.ResizeObserver(fitPreview);
      resizeObserver.observe(surface);
    }
    fitPreview();
    return true;
  }

  function paint() {
    if (!snapshot || !surface) return;
    const frames = snapshot.tacticalFrames;
    const position = getTacticalPlaybackPosition(frames, elapsed, timeline);
    const step = timeline.segments[position.index];
    if (segment !== position.index) {
      cancelAnimations();
      segment = position.index;
      const from = frames[segment];
      const to = frames[position.nextIndex];
      surface.innerHTML = renderVisual({ ...snapshot, tacticalElements: from.elements }, { large: true, playbackMarkerId });
      surface.querySelectorAll(".is-selected").forEach((element) => element.classList.remove("is-selected"));
      // Only explicitly linked pass arrows follow the ball clock. Ordinary drawings stay static.
      if (step.flights?.some(flight => flight.passId)) {
        for (const arrow of surface.querySelectorAll(".session-tactical-pass[data-session-tactical-element-id]")) {
          const flight = step.flights.find(item => item.passId === arrow.dataset.sessionTacticalElementId);
          if (flight) timedPasses.push({ arrow, flight });
        }
      }
      if (!win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches && segment !== position.nextIndex) {
        const destinations = new Map(to.elements.map((element) => [element.id, element]));
        const origins = new Map(from.elements.map((element) => [element.id, element]));
        for (const marker of surface.querySelectorAll(".session-tactical-marker[data-session-tactical-element-id]")) {
          const first = origins.get(marker.dataset.sessionTacticalElementId);
          const next = destinations.get(marker.dataset.sessionTacticalElementId);
          if (!first || !next || first.type !== next.type || typeof marker.animate !== "function") continue;
          // Native animations scale with the pitch; no transient coordinates enter app state.
          const keyframes = tacticalMotionKeyframes(first, next, step, origins, destinations);
          const animation = marker.animate(keyframes, { duration: step.durationMs, fill: "both", easing: "linear" });
          animation.pause();
          animations.push(animation);
        }
      }
    }
    const localTime = position.time - step.start;
    animations.forEach((animation) => { animation.currentTime = localTime; });
    for (const { arrow, flight } of timedPasses) {
      const visible = localTime >= flight.releaseMs && localTime < flight.arrivalMs;
      arrow.style.visibility = visible ? "visible" : "hidden";
    }
    const bar = controls();
    bar.querySelector("[data-session-tactical-playhead]").value = String(position.duration ? position.time / position.duration : 0);
    const output = bar.querySelector("[data-session-tactical-playback-status]");
    const label = `Frame ${position.index + 1} / ${frames.length}`;
    if (output.textContent !== label) output.textContent = label;
  }

  function tick(time) {
    request = null;
    if (!playing) return;
    if (!modal?.isConnected || !modal.getClientRects().length || win.document.hidden || source !== getEditorBlock()) {
      stop();
      return;
    }
    if (lastTime !== null) elapsed += Math.max(0, time - lastTime) * speed;
    lastTime = time;
    const duration = timeline.duration;
    paint();
    if (elapsed >= duration) {
      if (!loop) {
        playing = false;
        cancelTick();
        syncControls();
        return;
      }
      // Hold the final frame briefly, then restart without inventing a return movement.
      if (elapsed >= duration + 600) elapsed = 0;
    }
    request = win.requestAnimationFrame(tick);
  }

  function toggle() {
    if (playing) {
      playing = false;
      cancelTick();
    } else if (prepare()) {
      if (elapsed >= timeline.duration) elapsed = 0;
      playing = true;
      paint();
      request = win.requestAnimationFrame(tick);
    }
    syncControls();
  }

  function onClick(event) {
    if (!modal?.contains(event.target)) return;
    const action = event.target.closest("[data-session-tactical-playback]")?.dataset.sessionTacticalPlayback;
    if (action) {
      if (action === "play") toggle();
      if (action === "stop") stop();
      if (action === "loop") { loop = !loop; syncControls(); }
      if (action === "restart" && prepare()) { elapsed = 0; lastTime = null; paint(); }
      event.preventDefault();
      event.stopPropagation();
    } else if (event.target.closest("[data-session-tactical-frame], [data-session-add-tactical-frame], [data-session-delete-tactical-frame], [data-session-reset-tactical-animation], [data-session-close-tacticalboard]")) {
      stop();
    }
  }

  function onInput(event) {
    if (!modal?.contains(event.target)) return;
    if (event.target.matches("[data-session-tactical-frame-select]")) stop();
    if (event.target.matches("[data-session-tactical-playhead]") && prepare()) {
      playing = false;
      cancelTick();
      elapsed = Number(event.target.value) * timeline.duration;
      paint();
      syncControls();
    }
    if (event.target.matches("[data-session-tactical-playback-speed]")) {
      const value = Number(event.target.value);
      if ([0.5, 1, 1.5, 2].includes(value)) speed = value;
      lastTime = null;
    }
  }

  function onKey(event) {
    if (!modal?.isConnected || !modal.getClientRects().length) return;
    if (!modal.contains(event.target) && event.target !== win.document.body) return;
    if (readOnly) {
      // Let native controls work without triggering Presentation Mode's slide shortcuts.
      if (event.target.closest?.(".session-tactical-playback") && !["Tab", "Escape"].includes(event.key)) {
        event.stopImmediatePropagation();
        return;
      }
      if (event.key !== " " || (getEditorBlock()?.tacticalFrames.length || 0) < 2) return;
    }
    if (event.target.closest?.("input, textarea, select, [contenteditable='true']")) return;
    if (event.type === "keydown" && event.key === " " && !event.target.closest?.("button") && !event.repeat) {
      toggle();
      event.preventDefault();
      event.stopImmediatePropagation();
    } else if (!readOnly && snapshot && event.key !== "Tab") {
      if (event.key === "Escape") stop();
      if (!event.target.closest?.(".session-tactical-playback button, [data-session-close-tacticalboard]")) {
        event.preventDefault();
      }
      // Keyboard drawing shortcuts cannot edit the hidden source board during playback.
      event.stopImmediatePropagation();
    }
  }

  function mount() {
    const next = getWorkspace()?.querySelector(readOnly
      ? "[data-session-readonly-playback]"
      : "[data-session-tacticalboard-overlay] .session-tacticalboard-modal") || null;
    if (next === modal) return;
    unbindFrameDrag?.();
    unbindFrameDrag = null;
    stop();
    readonlyResizeObserver?.disconnect();
    readonlyResizeObserver = null;
    modal = next;
    viewAtMount = getEditorBlock();
    if (readOnly && modal) {
      fitReadonlyBoard();
      if (win.ResizeObserver) {
        readonlyResizeObserver = new win.ResizeObserver(fitReadonlyBoard);
        readonlyResizeObserver.observe(modal.querySelector(".session-readonly-viewport"));
      }
    }
    syncControls();
    syncFrameSelection();
    const frames = modal?.querySelector(".session-tactical-playback-frames");
    if (frames && markFrames && canEdit()) {
      unbindFrameDrag = bindFrameDrag(frames, {
        start() {
          if (!canEdit() || getEditorBlock() !== viewAtMount) return null;
          stop();
          return getMarkedFrameIds();
        },
        preview: syncFrameSelection,
        commit: ids => markFrames(viewAtMount, ids),
      });
    }
    const active = frames?.querySelector(".is-active");
    if (active) frames.scrollLeft = active.offsetLeft - (frames.clientWidth - active.offsetWidth) / 2;
    if (modal && !canEdit()) {
      modal.querySelectorAll("[data-session-add-tactical-frame], [data-session-delete-tactical-frame], [data-session-reset-tactical-animation]").forEach((button) => { button.disabled = true; });
    }
  }

  function retainOverlay() {
    if (readOnly && modal?.isConnected && viewAtMount === getEditorBlock()) return modal;
    if (snapshot && modal?.isConnected && source === getEditorBlock() && editableAtStart === canEdit()) {
      return modal.closest("[data-session-tacticalboard-overlay]");
    }
    stop();
    return null;
  }

  const onVisibility = () => { if (win.document.hidden) stop(); };
  const onWorkspace = (event) => { if (workspaceId && event.detail?.workspaceId !== workspaceId) stop(); };
  const workspace = getWorkspace();
  workspace?.addEventListener?.("click", onClick, true);
  workspace?.addEventListener?.("input", onInput, true);
  workspace?.addEventListener?.("change", onInput, true);
  win.addEventListener?.("keydown", onKey, true);
  win.addEventListener?.("keyup", onKey, true);
  win.addEventListener?.("platform:open-workspace", onWorkspace);
  win.document?.addEventListener?.("visibilitychange", onVisibility);
  return { mount, stop, retainOverlay, syncFrameSelection, isPreviewing: () => Boolean(snapshot), destroy() {
    unbindFrameDrag?.();
    stop();
    readonlyResizeObserver?.disconnect();
    workspace?.removeEventListener?.("click", onClick, true);
    workspace?.removeEventListener?.("input", onInput, true);
    workspace?.removeEventListener?.("change", onInput, true);
    win.removeEventListener?.("keydown", onKey, true);
    win.removeEventListener?.("keyup", onKey, true);
    win.removeEventListener?.("platform:open-workspace", onWorkspace);
    win.document?.removeEventListener?.("visibilitychange", onVisibility);
  } };
}
