import { suggestedNextDate } from "./cadence.mjs";
import { bindVoice } from "./voice.mjs";
import { activation, checkin, historySummary, preview, reflection, reschedule, viewNote } from "./forms.mjs";
import { dateRange, displayDate, frequency, seasonDates, sourceBlocks } from "./ui.mjs";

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
  return viewNote(note, type === "archive", state.model.idpEnabled, state.model);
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

function seasonEndHint(model, current, repeatDate, lastDay, canMove) {
  const when = repeatDate ? displayDate(repeatDate) + " falls after this season." : "This is the last day of the season.";
  const option = lastDay ? "" : " Or choose a date by " + displayDate(current.endsOn) + ".";
  const action = canMove ? "Choose a later season."
    : model.seasons.some(s => s.startsOn > current.endsOn) ? "This point is already linked in a later season."
    : "Set up the next season in Admin → Clubs & teams.";
  return when + " " + action + option;
}

function updateCheckin(form, model, item) {
  const { date, decision, nextDate, nextSeasonId, cadence, intervalDays } = form.elements;
  const continuing = decision.value === "keep" || decision.value === "adjust";
  const hint = form.querySelector("[data-sr-continuation]");
  const schedule = form.querySelector(".sr-next-checkin");
  schedule.hidden = !continuing;
  const current = model.seasons.find(s => s.id === item.seasonId);
  const lastDay = date.value === current.endsOn;
  if (item.cadence === "matches-5") {
    hint.textContent = "Next review after match " + (item.nextMatch + 5) + " in this season." +
      (lastDay ? " To restart next season, use Carry forward after saving." : "");
    return;
  }
  cadence.disabled = !continuing;
  showField(intervalDays, continuing && cadence.value === "custom");
  if (nextSeasonId) nextSeasonId.disabled = !continuing;
  const id = nextSeasonId?.value || item.seasonId;
  const target = model.seasons.find(s => s.id === id);
  const later = target !== current;
  const mustMove = lastDay && !later;
  showField(nextDate, continuing && !mustMove);
  form.querySelector("[type=submit]").disabled = continuing && mustMove;
  Object.assign(nextDate, dateRange(target));
  // The coach must select the destination before an out-of-season date can be offered.
  const base = cadence.value === item.cadence ? item : { dueDate: item.dueDate };
  const plan = { ...base, cadence: cadence.value, intervalDays: intervalDays.valueAsNumber };
  const repeatDate = suggestedNextDate(plan, date.value, current, { previewBeyondSeason: true });
  const boundary = lastDay || repeatDate > current.endsOn;
  if (nextSeasonId) {
    const label = nextSeasonId.closest("label");
    if (boundary && label.parentElement !== schedule) schedule.prepend(label);
    if (!boundary && label.parentElement === schedule) schedule.querySelector(".sr-fields").append(label);
  }
  if (continuing && (!nextDate.value || nextDate.value === nextDate.dataset.suggestion)) {
    const suggestion = repeatDate >= target.startsOn && repeatDate <= target.endsOn ? repeatDate : "";
    nextDate.dataset.suggestion = suggestion;
    nextDate.value = suggestion;
  }
  nextDate.setCustomValidity(continuing && nextDate.value && nextDate.value <= date.value ? "Choose a later date." : "");
  if (later) {
    hint.textContent = nextDate.value && nextDate.validity.valid
      ? "Continue this follow-up in " + target.label + ". Its source and earlier check-ins stay linked."
      : "Choose a date in " + seasonDates(target) + ".";
  } else if (boundary && (mustMove || !nextDate.value || !nextDate.validity.valid)) {
    hint.textContent = seasonEndHint(model, current, repeatDate, lastDay, nextSeasonId);
  } else if (!nextDate.value) {
    hint.textContent = "Choose a date in " + seasonDates(target) + (nextSeasonId ? " or select a later season." : ".");
  } else {
    const repeat = frequency(plan);
    hint.textContent = repeat === frequency(item) ? "" : "Repeat · " + (repeat || "Once");
  }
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

function bindReflectionDate(form) {
  const date = form.elements.date;
  const hint = form.querySelector(".sr-date-hint");
  const shortcut = hint.querySelector("[data-sr-boundary]");
  const update = () => {
    hint.hidden = date.validity.valid;
    if (hint.hidden) date.removeAttribute("aria-describedby");
    else date.setAttribute("aria-describedby", "sr-date-help");
    const boundary = date.validity.rangeUnderflow ? date.min : date.validity.rangeOverflow ? date.max : "";
    shortcut.hidden = !boundary;
    shortcut.dataset.srBoundary = boundary;
    shortcut.textContent = boundary ? "Use " + displayDate(boundary) : "";
  };
  shortcut.addEventListener("click", () => {
    date.value = shortcut.dataset.srBoundary;
    update();
    date.focus();
  });
  date.addEventListener("input", update);
  date.addEventListener("change", update);
  update();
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
  if (editor.type === "reflection") bindReflectionDate(form);
  const voice = editor.type === "reflection" ? bindVoice(dialog) : null;
  const signature = () => JSON.stringify(Array.from(new FormData(form)));
  const initial = signature();
  const canDiscard = () => (!voice?.hasDraft() && initial === signature()) ||
    root.ownerDocument.defaultView.confirm("Discard your unsaved changes?");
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
    if (!form.inert && !voice?.busy() && (editor.type !== "import" || form.elements.confirmed.checked)) save();
  });
  const memo = voice && editor.memo && !editor.note && !editor.idp;
  if (memo) {
    dialog.classList.add("sr-memo");
    dialog.querySelector("#sr-title").textContent = "Voice memo";
    form.elements.observation.placeholder = "Speak or type your reflection…";
    form.querySelector("[data-dictate]").autofocus = true;
  }
  dialog.showModal();
  // Request the microphone in the original Record gesture, without opening the keyboard.
  if (memo) voice.record();
  else form.elements.observation?.focus();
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
      voice?.close();
      dialog.close();
      dialog.remove();
    },
  };
}
