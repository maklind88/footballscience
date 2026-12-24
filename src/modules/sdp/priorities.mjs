import { e, options, unique } from "./ui.mjs";

export function priorityContext(row, meeting) {
  return { areaId: meeting.areaId || "", templateId: meeting.templateId, afterId: row.last?.id || "" };
}

function pendingGuide(model, row, templateId, areaId) {
  const notes = model.privateNotes[row.staff.id]?.notes || [];
  const guide = notes.findLast(n => n.kind === "preparation" && n.questions && !n.meetingId &&
    n.afterId === (row.last?.id || "") && n.templateId === templateId &&
    (areaId === undefined || n.areaId === areaId) && (!n.areaId || row.areas.some(a => a.id === n.areaId)));
  if (!guide || row.plan.retiredMeetingIds?.includes(guide.bookingId)) return;
  if (!row.plan.meetings.some(m => m.id === guide.bookingId)) return guide;
}

export function defaultArea(model, row) {
  return pendingGuide(model, row, row.suggestion.templateId)?.areaId ?? (row.areas.length === 1 ? row.areas[0].id : "");
}

export function matchingGuide(model, row, meeting) {
  const { areaId, templateId } = priorityContext(row, meeting);
  const notes = model.privateNotes[row.staff.id]?.notes || [];
  const fits = n => n.kind === "preparation" && n.questions && n.areaId === areaId && n.templateId === templateId;
  return meeting.id && meeting.id !== "new"
    ? notes.findLast(n => fits(n) && (n.meetingId || n.bookingId) === meeting.id)
    : pendingGuide(model, row, templateId, areaId);
}

export function priorityEditor(model, row, meeting, brief) {
  const saved = matchingGuide(model, row, meeting);
  const choices = unique([...brief.followThrough.questions, brief.questionsToRevisit.find(q => q.endsWith("?")), ...brief.questions, ...brief.probes])
    .map(q => q.length > 500 ? q.slice(0, 498).trimEnd() + "…?" : q);
  const questions = saved?.questions || choices.slice(0, 3);
  const key = JSON.stringify(priorityContext(row, meeting));
  return `<section class="sd-priorities" data-question-set="${e(key)}">
    <h4>Three questions for Conversation Mode</h4>
    <small>Choose, edit or reorder. Use Save privately to keep your questions.</small>
    ${questions.map((q, i) => `<div class="sd-priority">
      <span>${i+1}</span><textarea rows="2" maxlength="500" data-priority aria-label="Question ${i+1}">${e(q)}</textarea>
      <div class="sd-shift">${i > 0 ? `<button type="button" data-shift="-1" aria-label="Move question ${i+1} up">↑</button>` : ""}
      ${i < 2 ? `<button type="button" data-shift="1" aria-label="Move question ${i+1} down">↓</button>` : ""}</div>
      <label class="sd-pick">Choose<select data-pick aria-label="Choose question ${i+1}">
        <option value="">Choose a suggested question</option>${options(choices, "")}</select></label>
    </div>`).join("")}</section>`;
}

const controls = el => [...el.querySelectorAll("[data-priority]")];
export const readPriorities = el => controls(el).map(input => input.value.trim() || input.defaultValue.trim());

// Unnamed controls never enter FormData or the formal record. Drafts live only in this dialog.
export function bindPriorities(editor) {
  const { el } = editor;
  const drafts = new Map();
  editor.resetPriorities = () => {
    drafts.clear();
    editor.unsavedQuestions = false;
  };
  editor.replacePriorities = updated => {
    const current = el.querySelector("[data-question-set]");
    drafts.set(current.dataset.questionSet, controls(current).map(item => item.value));
    const draft = drafts.get(updated.dataset.questionSet);
    if (draft) controls(updated).forEach((field, i) => { field.value = draft[i]; });
    current.replaceWith(updated);
  };
  function edited(field) {
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.focus();
  }
  el.addEventListener("change", ({ target }) => {
    if (!target.matches("[data-pick]") || !target.value) return;
    const input = target.closest(".sd-priority").querySelector("[data-priority]");
    input.value = target.value;
    target.value = "";
    edited(input);
  });
  el.addEventListener("click", event => {
    const button = event.target.closest("[data-shift]");
    if (!button) return;
    const fields = controls(el);
    const source = button.closest(".sd-priority").querySelector("[data-priority]");
    const dest = fields[fields.indexOf(source) + Number(button.dataset.shift)];
    [source.value, dest.value] = [dest.value, source.value];
    edited(dest);
  });
}
