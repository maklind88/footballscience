import { getMedicalRtpExerciseCatalogItems } from "./medical-rtp-exercise-bank-data.mjs";
import { createMedicalRtpExerciseCatalogRenderer } from "./medical-rtp-exercise-catalog-renderer.mjs";

const phaseLabels = { rehab: "Rehab", modified: "Modified team", full: "Field exposure", match: "Match return" };

// Choosing a catalogue item prepares the existing plan form, never a clinical write.
export function createMedicalExerciseWorkflow({ workspace, canEdit, getPlan, selectPlan, closeBank, confirmReplace }) {
  let lastExerciseId = "";
  const renderer = createMedicalRtpExerciseCatalogRenderer();
  const catalog = () => workspace.querySelector("[data-medical-rtp-exercise-catalog]");
  const feedback = message => {
    const node = catalog()?.querySelector("[data-medical-exercise-feedback]");
    if (node) node.textContent = message;
  };

  const prepareForm = async (planId, values, editingId = "") => {
    if (!canEdit() || !getPlan(planId)) return false;
    const panel = Array.from(workspace.querySelectorAll("[data-medical-rehab-program-panel]"))
      .find(node => node.dataset.medicalRehabProgramPanel === planId);
    const form = panel?.querySelector("[data-medical-board-exercise-form]");
    if (!form) return false;
    if (["title", "dose", "detail"].some(name => form.elements.namedItem(name)?.value?.trim())) {
      if (!await confirmReplace()) return false;
    }
    if (!canEdit() || !getPlan(planId) || !form.isConnected) return false;
    selectPlan(planId);
    closeBank();
    form.dataset.medicalExerciseEditId = editingId;
    for (const name of ["title", "phase", "dose", "detail"]) {
      form.elements.namedItem(name).value = values[name] || "";
    }
    const focus = form.elements.namedItem("focusArea");
    if (values.focusArea && Array.from(focus.options).some(option => option.value === values.focusArea)) focus.value = values.focusArea;
    form.querySelector('[type="submit"]').textContent = editingId ? "Save changes" : "Add to program";
    const details = form.closest("details");
    if (details) details.open = true;
    form.scrollIntoView({ block: "center" });
    form.elements.namedItem("dose").focus({ preventScroll: true });
    return true;
  };

  const handleClick = async event => {
    const view = event.target.closest("[data-medical-exercise-detail]");
    if (view) {
      event.preventDefault();
      const exercise = getMedicalRtpExerciseCatalogItems().find(item => item.id === view.dataset.medicalExerciseDetail);
      const root = catalog();
      if (!exercise || !root) return true;
      lastExerciseId = exercise.id;
      root.querySelector("[data-medical-exercise-browse]").hidden = true;
      const details = root.querySelector("[data-medical-exercise-details]");
      details.innerHTML = renderer.renderExerciseDetails(exercise, { canEdit: canEdit() });
      details.hidden = false;
      details.querySelector("h3").focus();
      root.closest(".medical-rtp-exercise-overlay-body").scrollTop = 0;
      feedback("");
      return true;
    }
    if (event.target.closest("[data-medical-exercise-back]")) {
      event.preventDefault();
      const root = catalog();
      root.querySelector("[data-medical-exercise-browse]").hidden = false;
      root.querySelector("[data-medical-exercise-details]").hidden = true;
      Array.from(root.querySelectorAll("[data-medical-exercise-detail]"))
        .find(button => button.dataset.medicalExerciseDetail === lastExerciseId)?.focus();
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
      if (exercise) await prepareForm(target.value, { title: exercise.name, phase: phaseLabels[exercise.phases[0]] || "Rehab", focusArea: "general" });
      return true;
    }
    const edit = event.target.closest("[data-medical-exercise-edit]");
    if (edit) {
      event.preventDefault();
      const plan = getPlan(edit.dataset.medicalExercisePlan);
      const exercise = plan?.medicalBoard?.exercises?.find(item => item.id === edit.dataset.medicalExerciseEdit);
      if (exercise) await prepareForm(plan.id, exercise, exercise.id);
      return true;
    }
    return false;
  };
  return { handleClick };
}
