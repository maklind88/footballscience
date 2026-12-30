import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { createSessionPlannerTacticalPlaybackController } from "../session-planner/session-planner-tactical-playback-controller.mjs";
import { createTacticalTimeline } from "../session-planner/session-planner-tactical-timing.mjs";
import { canEdit, deleteFrame, getCurrentBlock, resetAnimation, selectFrame } from "./idp-board-session.mjs";
import { renderIdpPlayerBoardExerciseVisual } from "./idp-player-board-renderer.mjs";

function layout(bar) {
  const doc = bar.ownerDocument;
  const actions = bar.querySelector(".idp-board-frame-actions");
  const add = bar.querySelector("[data-session-add-tactical-frame]");
  const remove = bar.querySelector("[data-session-delete-tactical-frame]");
  const reset = bar.querySelector("[data-session-reset-tactical-animation]");
  const stop = bar.querySelector('[data-session-tactical-playback="stop"]');
  const jump = bar.querySelector("[data-session-tactical-frame-select]");
  const speed = bar.querySelector("[data-session-tactical-playback-speed]");
  const output = bar.querySelector("output");
  const frames = bar.querySelector(".session-tactical-playback-frames");
  const range = bar.querySelector("[data-session-tactical-playhead]");
  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "idp-frame-options";
  toggle.setAttribute("aria-label", "Frame options");
  toggle.title = "Frame options";
  toggle.setAttribute("aria-expanded", "false");
  toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.1M12 12h.1M19 12h.1" style="stroke-width:4"/></svg>';
  const menu = doc.createElement("div");
  menu.className = "idp-frame-menu";
  menu.hidden = true;
  remove.append("Delete frame");
  menu.append(remove, reset);
  actions.append(toggle, menu, stop);
  const edit = doc.createElement("span");
  edit.textContent = "Back to editing";
  stop.append(edit);
  bar.classList.add("idp-board-timeline");
  bar.querySelector(".session-tactical-playback-transport").append(speed);
  bar.querySelector(".session-tactical-frame-navigation").prepend(output);
  return { actions, add, remove, reset, stop, jump, speed, output, frames, range, toggle, menu };
}

function bindFrameOptions(runtime, modal, controls, signal) {
  const { actions, toggle, menu, remove, reset } = controls;
  const win = modal.ownerDocument.defaultView;
  function setOpen(open) {
    menu.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  }
  toggle.addEventListener("click", () => setOpen(menu.hidden), { signal });
  modal.addEventListener("pointerdown", event => {
    if (!actions.contains(event.target)) setOpen(false);
  }, { signal });
  actions.addEventListener("focusout", event => {
    if (!actions.contains(event.relatedTarget)) setOpen(false);
  }, { signal });
  actions.addEventListener("keydown", event => {
    if (event.key !== "Escape" || menu.hidden) return;
    event.preventDefault();
    setOpen(false);
    toggle.focus();
  }, { signal });
  menu.addEventListener("click", async event => {
    const button = event.target.closest("button");
    if (button !== remove && button !== reset) return;
    event.stopPropagation();
    setOpen(false);
    toggle.focus();
    const block = getCurrentBlock(runtime);
    const { tacticalFrames: list, tacticalActiveFrameId: id } = block;
    const index = list.findIndex(frame => frame.id === id);
    if (!canEdit(runtime) || index < 0 || list.length < 2) return;
    const all = button === reset;
    const confirmed = await confirmPlatformAction({
      win, signal, tone: "danger",
      title: all ? "Reset animation?" : "Delete frame " + (index + 1) + "?",
      message: all ? "Keep frame 1 and remove all later frames from this exercise."
        : "Only this frame will be removed. The other frames will stay in order.",
      confirmLabel: all ? "Reset animation" : "Delete frame",
    });
    if (!confirmed || signal.aborted || !modal.isConnected || !canEdit(runtime)
      || getCurrentBlock(runtime) !== block || block.tacticalFrames !== list || block.tacticalActiveFrameId !== id) return;
    if (all) resetAnimation(runtime);
    else deleteFrame(runtime);
    if (toggle.disabled) controls.add.focus();
  }, { signal });
}

function buildFrames(controls, list) {
  const { frames, jump } = controls;
  const doc = frames.ownerDocument;
  frames.replaceChildren();
  jump.replaceChildren();
  list.forEach((frame, index) => {
    const label = "Frame " + (index + 1);
    const option = doc.createElement("option");
    option.value = frame.id;
    option.textContent = label + " / " + list.length;
    jump.append(option);
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "session-tacticalboard-frame";
    button.dataset.sessionTacticalFrame = frame.id;
    button.textContent = index + 1;
    button.title = frame.label && !/^Frame \d+$/.test(frame.label) ? frame.label : label;
    button.setAttribute("aria-label", button.title);
    frames.append(button);
  });
}

function highlightFrame(frames, index) {
  for (const [i, button] of Array.from(frames.children).entries()) {
    const active = i === index;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  const active = frames.children[index];
  if (active && (active.offsetLeft < frames.scrollLeft || active.offsetLeft + active.offsetWidth > frames.scrollLeft + frames.clientWidth)) {
    frames.scrollLeft = active.offsetLeft - (frames.clientWidth - active.offsetWidth) / 2;
  }
}

// IDP replaces the canvas independently of the controls. Keep the selected
// editing frame distinct from the playback controller's transient preview.
function bindTimeline(runtime, root, modal, bar) {
  const win = modal.ownerDocument.defaultView;
  const events = new win.AbortController();
  const { signal } = events;
  const controls = layout(bar);
  const { add, toggle, jump, range, frames, speed, output, stop } = controls;
  bindFrameOptions(runtime, modal, controls, signal);
  const block = getCurrentBlock(runtime);
  let signature = "";
  let timing;

  // Feed a selected intermediate step through the same seek path as the
  // slider. At the final step, Play replays the complete movement.
  root.addEventListener("click", event => {
    if (playback.isPreviewing() || !bar.contains(event.target)
      || !event.target.closest('[data-session-tactical-playback="play"]')) return;
    if (range.valueAsNumber > 0 && range.valueAsNumber < 1) range.dispatchEvent(new win.Event("input", { bubbles: true }));
  }, { capture: true, signal });
  const playback = createSessionPlannerTacticalPlaybackController({
    win, getWorkspace: () => root, getEditorBlock: () => runtime.idpPlayerBoardActiveBlock,
    canEdit: () => canEdit(runtime), workspaceId: "idp",
    renderVisual: (view, options) => renderIdpPlayerBoardExerciseVisual(view, {}, options),
  });
  playback.mount();

  function refresh() {
    if (signal.aborted || !modal.isConnected || runtime.idpPlayerBoardActiveBlock !== block) return;
    const preview = playback.isPreviewing();
    const list = block.tacticalFrames;
    const enabled = canEdit(runtime);
    const multiple = list.length > 1;
    if (!preview) {
      const next = JSON.stringify(list.map(frame => [frame.id, frame.label, frame.timing?.durationMs, frame.timing?.nextFrameId]));
      if (next !== signature) {
        signature = next;
        buildFrames(controls, list);
        timing = createTacticalTimeline(list);
      }
      const index = Math.max(0, list.findIndex(frame => frame.id === block.tacticalActiveFrameId));
      jump.selectedIndex = index;
      const status = jump.options[index].textContent;
      if (output.textContent !== status) output.textContent = status;
      range.value = timing.duration ? timing.segments[index].start / timing.duration : 0;
    }
    // The shared transport publishes the frame number via its output. Never
    // select a frame on the editor model while playing or scrubbing.
    const current = preview ? Array.from(jump.options).findIndex(option => option.textContent === output.textContent) : jump.selectedIndex;
    highlightFrame(frames, current);
    stop.hidden = !preview;
    jump.hidden = preview;
    output.hidden = !preview;
    add.hidden = toggle.hidden = preview;
    add.disabled = !enabled || preview || list.length >= 8;
    add.title = list.length >= 8 ? "Maximum of 8 frames" : "Copy this frame to the end of the animation";
    toggle.disabled = controls.remove.disabled = controls.reset.disabled = preview || !enabled || !multiple;
    jump.disabled = !enabled || !multiple;
    speed.disabled = range.disabled = !multiple;
    for (const button of bar.querySelectorAll("[data-session-tactical-playback]")) button.disabled = !multiple;
  }
  jump.addEventListener("input", () => selectFrame(runtime, jump.value), { signal });
  jump.addEventListener("change", () => {
    if (jump.value !== block.tacticalActiveFrameId) selectFrame(runtime, jump.value);
  }, { signal });
  bar.addEventListener("keydown", event => {
    if (event.key === "Escape" && playback.isPreviewing()) {
      event.preventDefault();
      playback.stop();
    }
  }, { signal });
  // Only changes of step or preview mode need a UI update, never each animation tick.
  const observer = new win.MutationObserver(refresh);
  observer.observe(output, { childList: true });
  observer.observe(modal, { attributes: true, attributeFilter: ["class"] });
  refresh();
  return {
    modal, block, refresh, isPreviewing: playback.isPreviewing,
    destroy() {
      events.abort();
      observer.disconnect();
      playback.destroy();
    },
  };
}

export function mountIdpEditorTimeline(runtime, root) {
  const modal = root.querySelector?.(".idp-profile-player-board-page .idp-board-editor");
  const bar = modal?.querySelector(".session-tactical-playback");
  const previous = runtime.idpEditorTimeline;
  if (bar && previous?.modal === modal && previous.block === runtime.idpPlayerBoardActiveBlock) {
    previous.refresh();
    return;
  }
  previous?.destroy();
  runtime.idpEditorTimeline = bar ? bindTimeline(runtime, root, modal, bar) : null;
}
