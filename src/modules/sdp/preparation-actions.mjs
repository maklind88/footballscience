import { priorityContext, readPriorities } from "./priorities.mjs";
import { showSuggestions } from "./editor.mjs";

export function preparationAction(target, { editor, model, client, lock, message, active }) {
  const { action, ref } = target.dataset;
  if (action === "reuse") {
    const fields = editor.el.querySelector("form").elements;
    const guide = model.privateNotes[editor.row.staff.id].notes.find(n => n.id === ref);
    fields.preparation.value = guide.body;
    if (guide.questions) {
      editor.el.querySelectorAll("[data-priority]").forEach((field, i) => { field.value = guide.questions[i]; });
      editor.unsavedQuestions = true;
    }
    editor.el.querySelector("[data-full-guide]").open = true;
    fields.preparation.dispatchEvent(new Event("input", { bubbles: true }));
    fields.preparation.focus();
    return;
  }
  const staffId = editor.row.staff.id;
  const meetingId = editor.ref === "new" ? "" : editor.ref;
  const source = editor.el.querySelector("form");
  const fields = source.elements;
  if (action === "append") {
    editor.el.querySelector("[data-full-guide]").open = true;
    fields.preparation.value += "\n\nAI questions for review\n" + editor.ai.join("\n");
    fields.preparation.dispatchEvent(new Event("input", { bubbles: true }));
    target.disabled = true;
    return;
  }
  return lock(async () => {
    if (action === "suggest") {
      const result = await client.send(model, staffId, { type: "prepare", meetingId, areaId: fields.areaId.value, templateId: fields.templateId.value });
      if (!active() || !source.isConnected || editor.row.staff.id !== staffId) return;
      showSuggestions(editor, result);
      message("");
      return;
    }
    const body = fields.preparation.value;
    const guide = { kind: "preparation", body: body.trim(), meetingId, questions: readPriorities(source),
      ...priorityContext(editor.row, { areaId: fields.areaId.value, templateId: fields.templateId.value }) };
    const { noteId, createdAt, bookingId } = await client.send(model, staffId, { type: "private", ...guide });
    if (!active() || !source.isConnected || editor.row.staff.id !== staffId) return;
    const previous = model.privateNotes[staffId] || { version: 0, notes: [] };
    model.privateNotes[staffId] = { version: previous.version + 1,
      notes: [...previous.notes, { ...guide, id: noteId, createdAt, bookingId }] };
    editor.unsavedQuestions = false;
    if (!editor.otherEdits && fields.preparation.value === body) editor.dirty = false;
    message("Private guide saved. Only you can see it.");
  });
}
