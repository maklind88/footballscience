const fields = ["title", "phase", "dose", "focusArea", "detail"];
const formKey = form => `${form.dataset.medicalBoardExerciseForm}:${Boolean(form.closest("[data-medical-board-editor-overlay]"))}`;

// Transient, same-scope render preservation. Never writes clinical data or browser storage.
export function captureMedicalExerciseForms(workspace) {
  return Array.from(workspace.querySelectorAll?.("[data-medical-board-exercise-form]") || []).flatMap(form => {
    const values = Object.fromEntries(fields.map(name => [name, form.elements.namedItem(name)?.value || ""]));
    if (!values.title && !values.dose && !values.detail) return [];
    return [{ key: formKey(form), values, editingId: form.dataset.medicalExerciseEditId || "", open: form.closest("details")?.open || false }];
  });
}

export function restoreMedicalExerciseForms(workspace, drafts) {
  for (const form of workspace.querySelectorAll?.("[data-medical-board-exercise-form]") || []) {
    const draft = drafts.find(item => item.key === formKey(form));
    if (!draft) continue;
    for (const [name, value] of Object.entries(draft.values)) {
      const field = form.elements.namedItem(name);
      if (field) field.value = value;
    }
    form.dataset.medicalExerciseEditId = draft.editingId;
    const button = form.querySelector('[type="submit"]');
    if (button && draft.editingId) button.textContent = "Save changes";
    const details = form.closest("details");
    if (details) details.open = draft.open;
  }
}
