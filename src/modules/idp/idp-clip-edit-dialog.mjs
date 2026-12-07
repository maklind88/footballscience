import { playerHeaderIcon } from "../video-analysis/components/playerHeaderIcons.js";
import { optionList } from "../video-analysis/components/renderHelpers.js";
import { videoAnalysisOutcomes } from "../video-analysis/constants/outcomes.js";
import { videoAnalysisPhases } from "../video-analysis/constants/phases.js";
import { clipEditorSubPhases } from "../video-analysis/timeline/timeline.clip-classification.js";
import { idpClipClassification } from "./domain/idp-clip-classification.mjs";
import { activePreviewClip } from "./idp-clip-preview-controller.mjs";
import { canEditIdpClipPrinciples } from "./idp-clip-principles.mjs";

const triggerSelector = "[data-idp-clip-edit-open]";

function selectOptions(choices, current, emptyLabel) {
  return `<option value="">${emptyLabel}</option>${optionList([...new Set([...choices, current])].filter(Boolean), current)}`;
}

function renderForm(current) {
  return `<form>
    <header>
      <h2 id="idp-clip-edit-title">Edit clip</h2>
      <button type="button" data-idp-clip-edit-close aria-label="Close clip editor">${playerHeaderIcon("x")}</button>
    </header>
    <fieldset class="idp-clip-edit-fields" aria-label="Clip tags">
      <label>Phase<select name="phase" autofocus>${selectOptions(videoAnalysisPhases, current.phase, "No phase")}</select></label>
      <label>Sub-Phase<select name="subPhase"></select></label>
      <label>Outcome<select name="outcome">${selectOptions(videoAnalysisOutcomes, current.outcome, "No outcome")}</select></label>
    </fieldset>
    <p class="idp-clip-edit-error" role="alert" hidden></p>
    <footer>
      <button type="button" data-idp-clip-edit-close>Cancel</button>
      <button type="submit">Save clip tags</button>
    </footer>
  </form>`;
}

function bindEditForm(dialog, current, saveClip) {
  const form = dialog.querySelector("form");
  const fieldset = form.querySelector("fieldset");
  const { phase, subPhase, outcome } = form.elements;
  const submit = form.querySelector("[type='submit']");
  const error = form.querySelector("[role='alert']");
  const closeButtons = form.querySelectorAll("[data-idp-clip-edit-close]");
  let saving = false;

  function edits() {
    const changes = {};
    if (outcome.value !== current.outcome) changes.outcome = outcome.value;
    if (phase.value !== current.phase || subPhase.value !== current.subPhase) {
      changes.subPhase = subPhase.value;
      if (phase.value !== current.phase || subPhase.value) changes.phase = phase.value;
    }
    return changes;
  }

  function reflectEdits() {
    submit.disabled = saving || !Object.keys(edits()).length;
  }

  function setSubPhases(selected) {
    subPhase.innerHTML = selectOptions(clipEditorSubPhases(phase.value), selected, "No sub-phase");
    subPhase.value = selected;
  }

  setSubPhases(current.subPhase);
  phase.addEventListener("change", () => setSubPhases(phase.value === current.phase ? current.subPhase : ""));
  form.addEventListener("change", reflectEdits);
  for (const button of closeButtons) button.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (saving) event.preventDefault(); });
  reflectEdits();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const changes = edits();
    if (saving || !Object.keys(changes).length) return;
    saving = true;
    fieldset.disabled = true;
    error.hidden = true;
    submit.textContent = "Saving…";
    for (const button of closeButtons) button.disabled = true;
    reflectEdits();
    try {
      await saveClip(changes);
      if (dialog.open) dialog.close();
    } catch (failure) {
      error.textContent = failure?.message || "Could not save the clip tags. Try again.";
      error.hidden = false;
    } finally {
      saving = false;
      fieldset.disabled = false;
      submit.textContent = "Save clip tags";
      for (const button of closeButtons) button.disabled = false;
      reflectEdits();
    }
  });
}

export function openIdpClipEditor(trigger, runtime) {
  const clip = activePreviewClip(runtime);
  const panel = trigger.closest(".idp-clip-preview-panel");
  const doc = trigger.ownerDocument;
  if (!clip?.rowVersion || !panel || !runtime.context.canEdit?.() || !canEditIdpClipPrinciples(clip.status)
    || doc.querySelector("dialog.idp-clip-tool-dialog[open]")) return;

  const video = panel.querySelector("[data-idp-clip-preview-video]");
  const wasPlaying = video && !video.paused;
  const stillCurrent = () => panel.isConnected && activePreviewClip(runtime)?.id === clip.id
    && runtime.store.getState().ui.selectedPlayerId === clip.playerId;
  const dialog = doc.createElement("dialog");
  dialog.className = "idp-clip-tool-dialog idp-clip-edit-dialog";
  dialog.setAttribute("aria-labelledby", "idp-clip-edit-title");
  const current = idpClipClassification(clip);
  dialog.innerHTML = renderForm(current);
  bindEditForm(dialog, current, (classification) => {
    if (!stillCurrent()) throw new Error("Open the clip again to edit its tags.");
    return runtime.actions.updateClipBankClassification({ id: clip.id, playerId: clip.playerId, rowVersion: clip.rowVersion, classification });
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (!stillCurrent()) return;
    panel.querySelector(triggerSelector)?.focus({ preventScroll: true });
    if (wasPlaying && video.isConnected) video.play().catch(() => {});
  }, { once: true });
  doc.body.append(dialog);
  dialog.showModal();
  if (wasPlaying) video.pause();
}
