import { date, repeatFields, wrapper } from "./forms.mjs";
import { caption, displayDate, e, frequency, seasonDates } from "./ui.mjs";

function choice(candidate, index) {
  return `<li class="sr-carry-row" data-carry-row="${index}">
    <label class="sr-confirm">
      <input type="checkbox" name="pick" aria-labelledby="sr-pick-${index}"
        ${candidate.detail ? `aria-describedby="sr-pick-detail-${index}"` : ""}>
      <span><strong id="sr-pick-${index}">${e(candidate.title)}</strong>
        ${candidate.detail ? `<small id="sr-pick-detail-${index}">${e(candidate.detail)}</small>` : ""}</span>
    </label>
    <fieldset class="sr-fields" aria-labelledby="sr-pick-${index}" disabled hidden></fieldset>
  </li>`;
}

export function renderCarryPicker({ season }, { candidates, target }) {
  return wrapper("Carry forward to " + target.label, `
    <fieldset data-carry-picker>
      <p>Choose what to follow up from ${e(season.label)}.</p>
      ${caption(target.label, seasonDates(target))}
      <ul>${candidates.map(choice).join("")}</ul>
    </fieldset>
    <section data-carry-preview hidden>
      <h3 tabindex="-1">Review your plan</h3>
      ${caption(target.label, seasonDates(target))}
      <ol></ol>
      <small>Only you will see these reminders in Home. Your earlier entries stay linked.</small>
      <label class="sr-confirm"><input type="checkbox" name="confirmed" required disabled>
        I’ve checked the plan for ${e(target.label)}.</label>
    </section>`, "Preview");
}

function showField(field, visible) {
  field.closest("label").hidden = field.disabled = !visible;
}

// Build the interval controls only for rows the coach selects. Retain edits on Back or reselection.
function updateSchedule(row, candidate, target, today) {
  const fields = row.querySelector("fieldset");
  fields.hidden = fields.disabled = !row.querySelector("[name=pick]").checked;
  if (fields.disabled) return;
  if (!fields.childElementCount) {
    const first = today >= target.startsOn && today <= target.endsOn ? today : target.startsOn;
    fields.innerHTML = repeatFields() + date("dueDate", "First check-in", first, target);
    fields.elements.cadence.value = candidate.cadence || "";
    fields.elements.intervalDays.value = candidate.intervalDays || "";
    fields.elements.intervalDays.max = Number.MAX_SAFE_INTEGER;
    fields.elements.firstMatch.max = Number.MAX_SAFE_INTEGER - 5;
  }
  const { cadence, firstMatch, intervalDays, dueDate } = fields.elements;
  showField(firstMatch, cadence.value === "matches-5");
  showField(intervalDays, cadence.value === "custom");
  showField(dueDate, cadence.value !== "matches-5");
}

export function carryPreviewChoice(fields, candidate) {
  const { cadence, firstMatch, intervalDays, dueDate } = fields;
  const item = {
    key: candidate.key, cadence: cadence.value,
    dueDate: cadence.value === "matches-5" ? "" : dueDate.value,
    ...(cadence.value === "custom" && { intervalDays: intervalDays.valueAsNumber }),
    ...(cadence.value === "matches-5" && { firstMatch: firstMatch.valueAsNumber }),
  };

  const first = item.cadence === "matches-5" ? "After match " + item.firstMatch : displayDate(item.dueDate);
  const change = candidate.item?.status === "open" ? "Move open follow-up" : "New linked follow-up";
  const html = `<li class="sr-carry-row"><strong>${e(candidate.title)}</strong>
    ${caption(change, first, frequency(item) || "Once")}</li>`;
  return { item, html };
}

function setupFooter(form) {
  const submit = form.querySelector("[type=submit]");
  const cancelButton = form.querySelector("[data-sr-action=cancel]");
  const count = form.ownerDocument.createElement("small");
  count.className = "sr-carry-count";
  count.setAttribute("role", "status");
  cancelButton.before(count);
  const back = form.ownerDocument.createElement("button");
  back.type = "button";
  back.textContent = "Back";
  back.hidden = true;
  submit.before(back);
  submit.disabled = true;
  return { submit, count, back, cancelButton };
}

function bindSteps(form, state, plan, save) {
  const seasonId = state.season.id;
  const nextSeasonId = plan.target.id;
  const picker = form.querySelector("[data-carry-picker]");
  const preview = form.querySelector("[data-carry-preview]");
  const { submit, count, back, cancelButton } = setupFooter(form);
  const confirmed = form.elements.confirmed;
  const picks = () => [...picker.querySelectorAll("[name=pick]:checked")];
  const candidate = row => plan.candidates[Number(row.dataset.carryRow)];
  const message = text => { form.querySelector("[data-sr-error]").textContent = text; };
  let draft;

  function showStep(rows) {
    const reviewing = Boolean(rows);
    draft = rows;
    message("");
    confirmed.checked = false;
    confirmed.disabled = preview.hidden = back.hidden = !reviewing;
    picker.disabled = picker.hidden = cancelButton.hidden = reviewing;
    submit.textContent = reviewing ? "Confirm follow-ups" : "Preview";
    submit.disabled = reviewing || !picks().length;
    preview.querySelector("ol").innerHTML = rows?.map(row => row.html).join("") || "";
    if (reviewing) {
      form.querySelector(".sr-body").scrollTop = 0;
      preview.querySelector("h3").focus({ preventScroll: true });
    } else picks()[0]?.focus();
  }

  back.addEventListener("click", () => { if (!form.inert) showStep(null); });
  form.addEventListener("change", ({ target }) => {
    if (form.inert) return;
    if (draft) {
      submit.disabled = !confirmed.checked;
      return;
    }
    if (target.name === "pick" || target.name === "cadence") {
      if (target.name === "pick" && target.checked && picks().length > 100) {
        target.checked = false;
        return message("Choose up to 100 follow-ups at a time.");
      }
      message("");
      const row = target.closest("[data-carry-row]");
      updateSchedule(row, candidate(row), plan.target, state.today);
      const selected = picks().length;
      count.textContent = selected ? selected + " selected" : "";
      submit.disabled = !selected;
    }
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (form.inert || submit.disabled || event.submitter !== submit) return;
    if (draft) {
      if (confirmed.checked) save();
      return;
    }
    const rows = picks().map(input => input.closest("[data-carry-row]"));
    if (rows.length) showStep(rows.map(row => carryPreviewChoice(row.querySelector("fieldset").elements, candidate(row))));
  });

  return {
    message,
    canDiscard: () => !picks().length || form.ownerDocument.defaultView.confirm("Discard your unsaved changes?"),
    command() {
      if (!draft?.length || !confirmed.checked) throw new Error("Review this plan first.");
      // Save the exact private preview. Never reconstruct a plan from the hidden controls.
      return { type: "carry", seasonId, nextSeasonId,
        confirmed: true, items: draft.map(row => row.item) };
    },
  };
}

export function showCarryDialog(root, state, plan, cancel, save) {
  const dialog = root.ownerDocument.createElement("dialog");
  dialog.className = "sr-editor sr-carry";
  dialog.setAttribute("aria-labelledby", "sr-title");
  dialog.innerHTML = renderCarryPicker(state, plan);
  root.append(dialog);
  const form = dialog.querySelector("form");
  const steps = bindSteps(form, state, plan, save);
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    cancel();
  });
  dialog.showModal();
  return {
    type: "carry", form, ...steps,
    close() {
      dialog.close();
      dialog.remove();
    },
  };
}
