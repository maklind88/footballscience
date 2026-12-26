const fields = ["title", "phase", "dose", "focusArea", "detail"];
const valuesOf = form => Object.fromEntries(fields.map(name => [name, form.elements.namedItem(name)?.value || ""]));
const initialEdits = new WeakMap();
const formKey = form => `${form.dataset.medicalBoardExerciseForm}:${Boolean(form.closest("[data-medical-board-editor-overlay]"))}`;

export function hasMedicalExerciseChanges(form) {
  const start = initialEdits.get(form);
  const values = valuesOf(form);
  return start ? fields.some(name => values[name] !== start[name]) : Boolean(values.title || values.dose || values.detail);
}

// Reuse the program's single form, also when the workspace rebuilds during an edit.
export function positionMedicalExerciseForm(form, editingId, open, initial) {
  const session = form.closest(".rehab-session");
  if (session) {
    const custom = session.querySelector(".rehab-custom");
    const row = editingId && Array.from(session.querySelectorAll("[data-rehab-exercise-id]"))
      .find(item => item.dataset.rehabExerciseId === editingId);
    (row || custom).append(form);
    custom.hidden = Boolean(row) || !open;
  }
  form.dataset.medicalExerciseEditId = editingId;
  if (editingId) initialEdits.set(form, initial || valuesOf(form));
  else initialEdits.delete(form);
  const submit = form.querySelector('[type="submit"]');
  if (submit) submit.textContent = editingId ? "Save changes" : "Add to program";
  if (!session) {
    const details = form.closest("details");
    if (details) details.open = open;
  }
}

// Transient, same-scope render preservation. Never writes clinical data or browser storage.
export function captureMedicalExerciseForms(workspace) {
  return Array.from(workspace.querySelectorAll?.("[data-medical-board-exercise-form]") || []).flatMap(form => {
    const values = valuesOf(form);
    const editingId = form.dataset.medicalExerciseEditId || "";
    if (!editingId && !values.title && !values.dose && !values.detail) return [];
    const open = Boolean(editingId || form.closest(".rehab-custom:not([hidden])") || form.closest("details")?.open);
    return [{ key: formKey(form), values, editingId, initial: initialEdits.get(form), open }];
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
    if (form.closest("[data-medical-board-editor-overlay]")) {
      const details = form.closest("details");
      if (details) details.open = draft.open;
    } else {
      positionMedicalExerciseForm(form, draft.editingId, draft.open, draft.initial);
    }
  }
}
