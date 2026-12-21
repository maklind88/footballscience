import { suggestedNextDate } from "./cadence.mjs";
import { bindDictation } from "../sdp/dictation.mjs";
import { activation, checkin, historySummary, preview, reflection, reschedule, viewNote } from "./forms.mjs";
import { dateRange, frequency, seasonDates, sourceBlocks } from "./ui.mjs";

function body(state, editor) {
  const { type, note, idp, item } = editor;
  if (type === "import") return preview(state, editor.parsed);
  if (type === "reflection") return reflection(state, note, idp);
  if (type === "reschedule") return reschedule(state, item);
  if (type === "checkin-summary") return historySummary(state, editor);
  if (type === "checkin") return checkin(state, item, idp);
  if (type === "activate") {
    editor.blocks = note ? [] : sourceBlocks(state.parsed, [...state.selected]);
    return activation(state, editor.blocks, note);
  }
  return viewNote(note, type === "archive", state.model.idpEnabled, state.model, state.parsedBySeason ? state.parsedBySeason.get(note.seasonId) : state.parsed);
}

function showField(input, visible) {
  input.closest("label").hidden = input.disabled = !visible;
}

function updateFocusPrompt(form) {
  const { decision, nextFocus, rationale } = form.elements;
  const label = nextFocus.closest("label");
  const details = rationale.closest("details");
  const adjusting = decision.value === "adjust";
  // Move the same field so the coach can change decisions without losing the draft.
  if (adjusting) {
    form.querySelector(".sr-decision").after(label);
    label.replaceChildren("What will I change?", nextFocus);
    details.querySelector("summary").textContent = "Why this decision?";
  } else if (!details.contains(label)) {
    rationale.closest("label").after(label);
    label.replaceChildren("What do I want to see next?", nextFocus);
    details.querySelector("summary").textContent = "Why and what to look for next";
    if (nextFocus.value.trim()) details.open = true;
  }
}

function updateCheckin(form, model, item) {
  const { date, decision, nextDate, nextSeasonId, cadence, intervalDays } = form.elements;
  const continuing = decision.value === "keep" || decision.value === "adjust";
  const hint = form.querySelector("[data-sr-continuation]");
  form.querySelector(".sr-next-checkin").hidden = !continuing;
  if (item.cadence === "matches-5") {
    hint.textContent = "Next review after match " + (item.nextMatch + 5) + " in this season.";
    return;
  }
  nextDate.disabled = !continuing;
  cadence.disabled = !continuing;
  showField(intervalDays, continuing && cadence.value === "custom");
  if (nextSeasonId) nextSeasonId.disabled = !continuing;
  const id = nextSeasonId?.value || item.seasonId;
  const target = model.seasons.find(s => s.id === id);
  Object.assign(nextDate, dateRange(target));
  if (continuing && (!nextDate.value || nextDate.value === nextDate.dataset.suggestion)) {
    // Keep any manually selected date. A new monthly pattern starts with the date the coach confirms.
    const base = cadence.value === item.cadence ? item : { dueDate: item.dueDate };
    const plan = { ...base, cadence: cadence.value, intervalDays: intervalDays.valueAsNumber };
    const suggestion = id === item.seasonId ? suggestedNextDate(plan, date.value, target) : "";
    nextDate.dataset.suggestion = suggestion;
    nextDate.value = suggestion;
  }
  nextDate.setCustomValidity(continuing && nextDate.value && nextDate.value <= date.value ? "Choose a later date." : "");
  const repeat = frequency({ cadence: cadence.value, intervalDays: intervalDays.valueAsNumber });
  const change = repeat === frequency(item) ? "" : "Repeat · " + (repeat || "Once");
  hint.textContent = id !== item.seasonId
    ? "Continue this follow-up in " + target.label + ". Its source and earlier check-ins stay linked."
    : nextDate.value ? change : "Choose a date in " + seasonDates(target) + (nextSeasonId ? " or select a later season." : ".");
}

// Use the coach’s own words until they write a separate summary.
function updateSummary(form, field) {
  const { includeSummary, summaryText, action, effect } = form.elements;
  if (field.name === "summaryText") summaryText.dataset.edited = "true";
  const box = summaryText.closest("fieldset");
  box.disabled = box.hidden = !includeSummary.checked;
  if (!box.disabled && !summaryText.dataset.edited) summaryText.value = effect.value.trim() || action.value.trim();
}

function updateFields(form, field, model, editor) {
  if (!field) return;
  if (editor.type === "checkin-summary" && field.name === "removeSelection") {
    const fields = form.querySelector("fieldset");
    fields.disabled = fields.hidden = field.checked;
    form.querySelector("[type=submit]").textContent = field.checked ? "Remove selection" : "Save to summary";
  }
  if (field.name === "merge") {
    const fields = field.closest("[data-item]").querySelector("fieldset");
    fields.hidden = fields.disabled = field.checked;
  }
  if (field.name === "target") {
    const chosen = model.seasons.find(s => s.id === field.value);
    form.querySelector("[data-sr-target]").textContent = chosen ? seasonDates(chosen) : "";
    const range = dateRange(chosen, editor.note?.date);
    for (const due of form.querySelectorAll("[name=dueDate]")) Object.assign(due, range);
  }
  if (editor.type === "activate" && field.name === "cadence") {
    const { intervalDays, dueDate, firstMatch } = field.closest("fieldset").elements;
    showField(intervalDays, field.value === "custom");
    showField(dueDate, field.value !== "matches-5");
    showField(firstMatch, field.value === "matches-5");
  }
  if (editor.type === "checkin" && ["includeSummary", "summaryText", "action", "effect"].includes(field.name)) {
    updateSummary(form, field);
  }
  if (editor.type === "checkin" && ["decision", "date", "nextDate", "nextSeasonId", "cadence", "intervalDays"].includes(field.name)) {
    if (field.name === "decision") updateFocusPrompt(form);
    updateCheckin(form, model, editor.item);
  }
  if (field.name === "confirmed") form.querySelector("[type=submit]").disabled = !field.checked;
}

export function showDialog(root, state, editor, cancel, save) {
  const dialog = root.ownerDocument.createElement("dialog");
  dialog.className = editor.type === "import" ? "sr-editor sr-preview" : "sr-editor";
  if (editor.type === "checkin") dialog.classList.add("sr-checkin-dialog");
  dialog.setAttribute("aria-labelledby", "sr-title");
  dialog.innerHTML = body(state, editor);
  root.append(dialog);
  const form = dialog.querySelector("form");
  const update = field => updateFields(form, field, state.model, editor);
  if (editor.type === "checkin") updateCheckin(form, state.model, editor.item);
  else update(form.elements.confirmed || form.elements.target);
  const stop = editor.type === "reflection" ? bindDictation(dialog) : null;
  const signature = () => JSON.stringify(Array.from(new FormData(form)));
  const initial = signature();
  const canDiscard = () => initial === signature() || root.ownerDocument.defaultView.confirm("Discard your unsaved changes?");
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    cancel();
  });
  form.addEventListener("change", ({ target }) => update(target));
  form.addEventListener("input", ({ target }) => {
    if (["intervalDays", "summaryText", "action", "effect"].includes(target.name)) update(target);
  });
  form.addEventListener("invalid", ({ target }) => {
    const details = target.closest("details");
    if (details) details.open = true;
  }, true);
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!form.inert && (editor.type !== "import" || form.elements.confirmed.checked)) save();
  });
  dialog.showModal();
  form.elements.observation?.focus();
  if (editor.revision !== undefined) {
    const row = form.querySelector(`[data-sr-revision="${Number(editor.revision)}"]`);
    if (row) {
      row.closest("details").open = true;
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "start" });
    }
  }
  return {
    ...editor, form, canDiscard,
    message(text) { form.querySelector("[data-sr-error]").textContent = text; },
    close() {
      stop?.();
      dialog.close();
      dialog.remove();
    },
  };
}
