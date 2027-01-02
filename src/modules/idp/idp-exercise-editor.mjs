import { canEdit, getCurrentBlock, persistBlockToDetail } from "./idp-board-session.mjs";
import { practiceNote } from "./idp-practice-notes.mjs";

// Keep the inline editor separate from the drawing draft. Repaints and retries
// retain typed fields, while Cancel cannot affect the pitch or a later save.
export function updateExerciseField(runtime, field, name) {
  if (!canEdit(runtime)) return;
  const block = getCurrentBlock(runtime);
  if (field.dataset?.editField) {
    const { id, playerId, rowVersion } = block;
    const edit = runtime.idpExerciseEdit;
    if (!edit || edit.id !== id || edit.playerId !== playerId || edit.rowVersion !== rowVersion) {
      runtime.idpExerciseEdit = { id, playerId, rowVersion, fields: {} };
    }
    runtime.idpExerciseEdit.fields[field.dataset.editField] = field.value;
  } else if (["title", "objective", "focusId"].includes(name)) {
    block[name] = String(field.value ?? "").slice(0, name === "title" ? 180 : 1200);
    persistBlockToDetail(runtime, block);
  }
}

export function exerciseEditorPatch(section, block, edit) {
  const fail = message => {
    const error = section.querySelector('[role="alert"]');
    error.textContent = message;
    error.hidden = false;
    return null;
  };
  const { editId, editPlayer, idpBoardRowVersion } = section.dataset;
  if (editId !== block.id || editPlayer !== block.playerId || Number(idpBoardRowVersion) !== block.rowVersion) {
    return fail("The exercise has changed. Reopen it before saving.");
  }
  const fields = [...section.querySelectorAll("[data-edit-field]")];
  if (fields.some(field => !field.reportValidity())) return null;
  const values = Object.fromEntries(fields.map(field => [field.dataset.editField, field.value.trim()]));
  if (!values.title) return fail("Enter an exercise name.");
  // A title, focus or cue change must never convert an old note.
  const changed = Object.keys(edit?.fields || {}).some(name => !["title", "focusId", "coachingCue"].includes(name));
  let objective = block.objective;
  if (changed) {
    if ("minutes" in values) objective = practiceNote(values);
    else if ("facts" in values) objective = [values.objective, values.facts, values.setup].join("\n").trim();
    else objective = values.objective;
  }
  if (objective.length > 1200) return fail("Shorten the practice by " + (objective.length - 1200) + " characters.");
  return { title: values.title, focusId: values.focusId, objective, coachingCue: values.coachingCue ?? block.coachingCue };
}
