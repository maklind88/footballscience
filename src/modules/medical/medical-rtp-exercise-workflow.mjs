import { getMedicalRtpExerciseCatalogItems } from "./medical-rtp-exercise-bank-data.mjs";
import { createMedicalRtpExerciseCatalogRenderer } from "./medical-rtp-exercise-catalog-renderer.mjs";
import { mountMedicalExerciseVideo, stopMedicalExerciseVideos } from "./medical-exercise-video-controller.mjs";
import { hasMedicalExerciseChanges, positionMedicalExerciseForm } from "./medical-exercise-form-drafts.mjs";

const phaseLabels = { rehab: "Rehab", modified: "Modified team", full: "Field exposure", match: "Match return" };

// In the player dialog, keep the exercise and its dose in view while watching.
function toggleRehabVideo(button, list) {
  const expanded = button.getAttribute("aria-expanded") === "true";
  for (const open of list.querySelectorAll('[data-medical-exercise-play][aria-expanded="true"]')) {
    const slot = open.closest("li").querySelector("[data-medical-exercise-player]");
    stopMedicalExerciseVideos(slot);
    slot.replaceChildren();
    slot.hidden = true;
    open.setAttribute("aria-expanded", "false");
    open.setAttribute("aria-label", open.dataset.watchLabel);
  }
  if (expanded) return null;
  const slot = button.closest("li").querySelector("[data-medical-exercise-player]");
  slot.hidden = false;
  button.dataset.watchLabel = button.getAttribute("aria-label");
  button.setAttribute("aria-label", "Close demonstration");
  button.setAttribute("aria-expanded", "true");
  return slot;
}

// Choosing a catalogue item prepares the existing plan form, never a clinical write.
export function createMedicalExerciseWorkflow({ workspace, canEdit, getPlan, selectPlan, closeBank, openBank, confirmReplace }) {
  const returnPoints = new WeakMap();
  const renderer = createMedicalRtpExerciseCatalogRenderer();
  const catalog = () => workspace.querySelector("[data-medical-rtp-exercise-catalog]");
  const feedback = message => {
    const node = catalog()?.querySelector("[data-medical-exercise-feedback]");
    if (node) node.textContent = message;
  };

  const prepareForm = async (planId, values, { editingId = "", focusField = "dose", fromLibrary = false, fromList = false } = {}) => {
    if (!canEdit() || !getPlan(planId)) return false;
    const panel = Array.from(workspace.querySelectorAll("[data-medical-rehab-program-panel]"))
      .find(node => node.dataset.medicalRehabProgramPanel === planId);
    const form = panel?.querySelector("[data-medical-board-exercise-form]");
    if (!form) return false;
    if (hasMedicalExerciseChanges(form) && !await confirmReplace()) return false;
    if (!canEdit() || !getPlan(planId) || !form.isConnected) return false;
    if (fromLibrary || fromList) {
      if (!selectPlan(planId)) return false;
      if (fromLibrary) closeBank();
      // The weekly schedule normally hides this form. Reveal it before focusing the dose.
      panel.dispatchEvent(new CustomEvent("medical:open-templates", { bubbles: true }));
    }
    form.reset();
    for (const name of ["title", "phase", "dose", "detail"]) {
      form.elements.namedItem(name).value = values[name] || "";
    }
    const focus = form.elements.namedItem("focusArea");
    if (values.focusArea && Array.from(focus.options).some(option => option.value === values.focusArea)) focus.value = values.focusArea;
    positionMedicalExerciseForm(form, editingId, true);
    form.scrollIntoView({ block: "nearest" });
    form.elements.namedItem(focusField).focus();
    return true;
  };

  const handleClick = async event => {
    const play = event.target.closest("[data-medical-exercise-play]");
    if (play) {
      event.preventDefault();
      const exercise = getMedicalRtpExerciseCatalogItems().find(item => item.id === play.dataset.medicalExercisePlay);
      const list = play.closest(".medical-player-exercises");
      const slot = list ? toggleRehabVideo(play, list) : play.closest("[data-medical-exercise-player]");
      if (exercise && slot) {
        const escape = value => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
        await mountMedicalExerciseVideo(slot, exercise, escape, workspace);
      }
      return true;
    }
    const view = event.target.closest("[data-medical-exercise-detail], [data-medical-exercise-watch]");
    if (view) {
      event.preventDefault();
      const exercise = getMedicalRtpExerciseCatalogItems().find(item => item.id === (view.dataset.medicalExerciseDetail || view.dataset.medicalExerciseWatch));
      if (!view.closest("[data-medical-rtp-exercise-catalog]")) openBank?.();
      const root = catalog();
      if (!exercise || !root) return true;
      const scroller = root.closest(".medical-rtp-exercise-overlay-body");
      if (root.contains(view)) returnPoints.set(root, { trigger: view, top: scroller.scrollTop });
      stopMedicalExerciseVideos(workspace);
      root.querySelector("[data-medical-exercise-browse]").hidden = true;
      const details = root.querySelector("[data-medical-exercise-details]");
      // Keep the same select node, so the explicit player choice survives both views.
      const target = root.querySelector(".medical-exercise-target");
      details.innerHTML = renderer.renderExerciseDetails(exercise, { canEdit: canEdit() && !target.querySelector("select").disabled });
      details.querySelector("[data-medical-exercise-use]").before(target);
      details.hidden = false;
      details.querySelector("h3").focus({ preventScroll: true });
      scroller.scrollTop = 0;
      feedback("");
      return true;
    }
    if (event.target.closest("[data-medical-exercise-back]")) {
      event.preventDefault();
      stopMedicalExerciseVideos(workspace);
      const root = catalog();
      root.querySelector("[data-medical-exercise-browse]").hidden = false;
      const details = root.querySelector("[data-medical-exercise-details]");
      root.querySelector(".medical-exercise-toolbar").append(details.querySelector(".medical-exercise-target"));
      details.hidden = true;
      details.replaceChildren();
      feedback("");
      const scroller = root.closest(".medical-rtp-exercise-overlay-body");
      const returnTo = returnPoints.get(root);
      scroller.scrollTop = returnTo?.top || 0;
      const trigger = returnTo?.trigger || root.querySelector("[data-medical-rtp-exercise-search]");
      trigger.focus({ preventScroll: true });
      returnPoints.delete(root);
      return true;
    }
    const use = event.target.closest("[data-medical-exercise-use]");
    if (use) {
      event.preventDefault();
      if (!canEdit()) return true;
      const target = catalog()?.querySelector("[data-medical-exercise-target]");
      if (!target?.value) {
        feedback("Select a player and injury first.");
        target?.focus();
        return true;
      }
      const exercise = getMedicalRtpExerciseCatalogItems().find(item => item.id === use.dataset.medicalExerciseUse);
      if (exercise) await prepareForm(target.value, {
        title: exercise.name, phase: phaseLabels[exercise.phases[0]] || "Rehab", focusArea: "general",
      }, { fromLibrary: true });
      return true;
    }
    const create = event.target.closest("[data-medical-exercise-create]");
    if (create) {
      event.preventDefault();
      await prepareForm(create.dataset.medicalExerciseCreate, { phase: "Rehab" }, { focusField: "title" });
      return true;
    }
    const cancel = event.target.closest("[data-medical-exercise-cancel]");
    if (cancel) {
      event.preventDefault();
      const form = cancel.form;
      const trigger = form.closest(".rehab-exercise")?.querySelector(".rehab-edit") ||
        form.closest(".rehab-session")?.querySelector("[data-medical-exercise-add]");
      form.reset();
      positionMedicalExerciseForm(form, "", false);
      trigger?.focus();
      return true;
    }
    const edit = event.target.closest("[data-medical-exercise-edit]");
    if (edit) {
      event.preventDefault();
      const plan = getPlan(edit.dataset.medicalExercisePlan);
      const exercise = plan?.medicalBoard?.exercises?.find(item => item.id === edit.dataset.medicalExerciseEdit);
      if (exercise) await prepareForm(plan.id, exercise, {
        fromList: Boolean(edit.closest("[data-medical-program-list-panel]")),
        editingId: exercise.id, focusField: edit.classList.contains("rehab-edit") ? "title" : "dose",
      });
      return true;
    }
    return false;
  };
  return { handleClick };
}
