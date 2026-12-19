import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { mountIdpBoardToolbox } from "../idp/idp-board-toolbox.mjs";
import { buildIdpPlayerBoardBlock, getIdpPlayerBoardUiState } from "../idp/idp-player-board-helpers.mjs";
import { createIdpPlayerBoardVisualRenderer, renderIdpPlayerBoardExerciseVisual } from "../idp/idp-player-board-renderer.mjs";
import {
  bindIdpPlayerBoardEvents, handleIdpPlayerBoardChange, handleIdpPlayerBoardClick, handleIdpPlayerBoardInput,
  getIdpPlayerBoardRuntimeUi, persistIdpPlayerBoardDraft,
} from "../idp/idp-player-board-runtime.mjs";
import { createSessionPlannerTacticalPlaybackController } from "../session-planner/session-planner-tactical-playback-controller.mjs";
import { renderTacticalPlaybackControls } from "../session-planner/session-planner-tactical-playback-renderer.mjs";
import { medicalFieldDetail, medicalDrawingFromBlock, normalizeFieldImage } from "./medical-field-state.mjs";
import { arrangeMedicalFieldTools } from "./medical-field-tools.mjs";

// Keep transport settings and keyboard focus while the IDP controller replaces the canvas.
function bindTimeline(root, runtime, escapeHtml, win) {
  const timeline = root.querySelector(".session-tactical-playback");
  const frameSelect = timeline.querySelector("[data-session-tactical-frame-select]");
  const frames = timeline.querySelector(".session-tactical-playback-frames");
  const next = timeline.querySelector("[data-session-add-tactical-frame]");
  let lastKey = "";
  function refresh() {
    const block = runtime.idpPlayerBoardActiveBlock;
    const { tacticalFrames: list, tacticalActiveFrameId: id } = block;
    const key = JSON.stringify([id, block.tacticalPitchMode, list.map(frame => frame.id)]);
    if (lastKey === key) return;
    lastKey = key;
    const template = root.ownerDocument.createElement("template");
    template.innerHTML = renderTacticalPlaybackControls(list, id, escapeHtml);
    const fragment = template.content;
    const restore = frames.contains(root.ownerDocument.activeElement);
    frameSelect.replaceChildren(...fragment.querySelector("select[data-session-tactical-frame-select]").childNodes);
    frames.replaceChildren(...fragment.querySelector(".session-tactical-playback-frames").childNodes);
    const active = frames.querySelector('[aria-pressed="true"]');
    if (restore) active.focus({ preventScroll: true });
    frames.scrollLeft = active.offsetLeft - (frames.clientWidth - active.offsetWidth) / 2;
    timeline.querySelector("output").textContent = fragment.querySelector("output").textContent;
    for (const control of timeline.querySelectorAll("[data-session-tactical-playback], [data-session-tactical-playhead], [data-session-delete-tactical-frame], [data-session-reset-tactical-animation]")) {
      control.disabled = list.length < 2;
    }
    next.disabled = list.length >= 8;
    root.querySelector("[data-session-tactical-pitch-mode]").value = block.tacticalPitchMode;
  }
  frameSelect.addEventListener("change", () => {
    Array.from(frames.children).find(node => node.dataset.sessionTacticalFrame === frameSelect.value)?.click();
  });
  timeline.querySelector("[data-session-reset-tactical-animation]").addEventListener("click", async () => {
    const block = runtime.idpPlayerBoardActiveBlock;
    const before = JSON.stringify(block.tacticalFrames);
    if (!await confirmPlatformAction({ win, title: "Reset animation?", message: "Keep the first frame and remove the others.", confirmLabel: "Reset animation" })) return;
    if (!root.isConnected || !runtime.context.canEdit() || JSON.stringify(block.tacticalFrames) !== before) return;
    const [first] = block.tacticalFrames;
    block.tacticalFrames = [first];
    block.tacticalActiveFrameId = first.id;
    block.tacticalElements = structuredClone(first.elements);
    persistIdpPlayerBoardDraft(runtime);
    root.querySelector("[data-idp-board-select-tool]").click();
    refresh();
  });
  refresh();
  return refresh;
}

export function mountMedicalFieldEditor({ overlay, plan, win, canEdit, escapeHtml, getPlan, getSelectedPlanId, close }) {
  const root = overlay;
  const host = overlay.querySelector("[data-medical-field-host]");
  const { playerName, playerId } = overlay.dataset;
  if (!host || !root.isConnected || plan?.playerId !== playerId || !canEdit()) return null;
  const scope = win.footballScienceCentralState?.getReadScope?.();
  const baseline = JSON.stringify(plan.medicalBoard);
  const sameScope = () => scope === win.footballScienceCentralState?.getReadScope?.();
  const currentPlan = () => getSelectedPlanId() === plan.id && getPlan(plan.id)?.playerId === playerId;
  const state = {
    playerDetail: medicalFieldDetail(plan, playerName),
    ui: getIdpPlayerBoardUiState({ idpPlayerBoardOpen: true, idpPlayerBoardSelectedInterventionId: plan.id }),
  };
  const initial = buildIdpPlayerBoardBlock(state.playerDetail);
  const original = JSON.stringify(medicalDrawingFromBlock(initial));
  const renderer = createIdpPlayerBoardVisualRenderer(initial, state.ui);
  // Take only the tools, pitch and timeline. Medical retains its single labelled
  // dialog, focus trap, player header, plan link, exercise form and close action.
  const template = root.ownerDocument.createElement("template");
  template.innerHTML = renderer.renderTacticalboardOverlay(initial);
  mountIdpBoardToolbox(template.content, state.ui);
  const modal = root.querySelector(".medical-board-editor-modal");
  const header = overlay.querySelector(".medical-board-editor-header");
  const message = header.querySelector("[data-medical-field-status]");
  const save = header.querySelector("[data-medical-save-board]");
  const exercises = header.querySelector("[data-medical-toggle-board-exercises]");
  const timeline = template.content.querySelector(".session-tactical-playback");
  host.replaceChildren(template.content.querySelector(".session-tacticalboard-layout"));
  modal.append(timeline);
  modal.classList.add("session-tacticalboard-modal", "idp-board-editor");
  root.classList.add("idp-profile-player-board-page", "has-field-editor");
  root.dataset.sessionTacticalboardOverlay = "";
  const active = () => state.ui.idpPlayerBoardOpen && root.isConnected && sameScope() && canEdit();
  let uploading = false;

  // Private memory only. No IDP actions, cloud store, player lookup or global IDP workspace.
  const runtime = {
    context: { ui: { idpWorkspace: root }, canEdit: active, win },
    idpPlayerBoardVisualUploadHelpers: { normalizeVisualUpload: normalizeFieldImage },
    store: {
      getState: () => state,
      setState(patch) {
        Object.assign(state.ui, patch.ui);
        if (patch.playerDetail) state.playerDetail = patch.playerDetail;
        if (active() && (patch.ui?.error || patch.ui?.message)) message.textContent = patch.ui.error || patch.ui.message;
      },
    },
    async runAction(action) {
      if (uploading || !active()) return;
      uploading = save.disabled = true;
      try { await action(); } finally {
        uploading = false;
        if (active()) save.disabled = false;
      }
    },
  };
  const playback = createSessionPlannerTacticalPlaybackController({
    win, getWorkspace: () => root, canEdit: active, workspaceId: "medical-team",
    getEditorBlock: () => runtime.idpPlayerBoardActiveBlock,
    renderVisual: (view, options) => renderIdpPlayerBoardExerciseVisual(view, {}, options),
  });
  bindIdpPlayerBoardEvents(runtime);
  playback.mount();
  const refresh = bindTimeline(root, runtime, escapeHtml, win);
  const events = new win.AbortController();
  const { signal } = events;
  arrangeMedicalFieldTools(host, win, signal);
  exercises.addEventListener("click", () => {
    const show = overlay.classList.toggle("shows-field-exercises");
    exercises.setAttribute("aria-expanded", String(show));
  }, { signal });
  const settings = host.querySelector(".idp-board-settings-menu");
  root.addEventListener("pointerdown", event => {
    if (settings.open && !settings.contains(event.target)) settings.open = false;
  }, { signal });
  const toolEvent = handler => event => {
    if (!active() || header.contains(event.target) || event.target.matches("[data-session-tacticalboard-overlay]")) return;
    handler(event, runtime);
    refresh();
  };
  root.addEventListener("click", toolEvent(handleIdpPlayerBoardClick), { signal });
  root.addEventListener("input", toolEvent(handleIdpPlayerBoardInput), { signal });
  root.addEventListener("change", toolEvent(handleIdpPlayerBoardChange), { signal });
  win.addEventListener("keydown", () => { if (active()) refresh(); }, { signal });
  win.addEventListener("platform:open-workspace", event => {
    if (event.detail?.workspaceId !== "medical-team") close();
  }, { signal });
  const workspace = overlay.closest("#medicalTeamWorkspace") || overlay.parentNode;
  const observer = new win.MutationObserver(() => {
    if (!sameScope() || !canEdit()) return close();
    if (root.isConnected) return;
    // A background repaint replaces Medical's markup. Retain only this editor
    // for the same authenticated scope, selected player and plan.
    if (!currentPlan() || (!scope && win.footballScienceCentralState?.getReadScope)) return close();
    const replacement = Array.from(workspace.querySelectorAll("[data-medical-board-editor-overlay]"))
      .find(node => node.dataset.medicalBoardEditorOverlay === plan.id && node.dataset.playerId === playerId);
    if (!replacement || !replacement.isConnected) return close();
    replacement.replaceWith(root);
    modal.focus({ preventScroll: true });
  });
  observer.observe(workspace, { childList: true, subtree: true });
  const drawing = () => medicalDrawingFromBlock(runtime.idpPlayerBoardActiveBlock);
  const dirty = () => uploading || JSON.stringify(drawing()) !== original;
  win.addEventListener("beforeunload", event => {
    if (!active() || !dirty()) return;
    event.preventDefault();
    event.returnValue = true;
  }, { signal });
  return {
    planId: plan.id,
    dirty,
    warn: text => { message.textContent = text; },
    read() {
      const current = getPlan(plan.id);
      if (!active() || !currentPlan() || JSON.stringify(current?.medicalBoard) !== baseline) {
        message.textContent = "Plan changed. Reopen the board before saving.";
        return null;
      }
      if (uploading) {
        message.textContent = "Wait for the image to finish loading.";
        return null;
      }
      return drawing();
    },
    destroy() {
      observer.disconnect();
      events.abort();
      state.ui.idpPlayerBoardOpen = false;
      root.__idpPlayerBoardUnbind();
      playback.destroy();
      save.disabled = false;
      exercises.setAttribute("aria-expanded", "false");
      message.textContent = "";
      modal.classList.remove("session-tacticalboard-modal", "idp-board-editor");
      root.classList.remove("idp-profile-player-board-page", "has-field-editor", "shows-field-exercises");
      delete root.dataset.sessionTacticalboardOverlay;
      timeline.remove();
      host.replaceChildren();
    },
  };
}
