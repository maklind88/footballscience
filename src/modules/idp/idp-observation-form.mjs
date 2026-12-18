import { idpEvidenceTypes, maxObservationNoteLength } from "./constants/idp-options.mjs";
import { activeProfileFocuses, focusLevel, focusLevels } from "./domain/idp-focus-selection.mjs";

const shortcuts = [
  ["Coach Note", "Coach Note", '<path d="M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 4l4 4M9 15l1-5 8-8 4 4-8 8z"/>'],
  ["Training Observation", "Training", '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M12 5v14M2 9h4v6H2m20-6h-4v6h4"/><circle cx="12" cy="12" r="2.5"/>'],
  ["Match Observation", "Match", '<path d="M6 3h12v5a6 6 0 0 1-12 0zM6 5H2v2q0 5 5 5m11-7h4v2q0 5-5 5M12 14v6m-4 1h8"/>'],
];

function escape(value = "") {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function icon(shape) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${shape}</svg>`;
}

const chevron = icon('<path d="m6 9 6 6 6-6"/>');
const staffHint = `<span class="idp-observation-privacy">${icon('<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>')}Staff only</span>`;

function levelLabel(item) {
  return item ? focusLevels[focusLevel(item)] || "Focus" : "Focus";
}

function renderFocus(choices, selected, editing) {
  const canChange = !editing && choices.length > 1;
  const options = canChange ? choices.map((item) => `
    <option value="${escape(item.id)}" data-level="${escape(levelLabel(item))}" data-title="${escape(item.title)}"
      ${item.id === selected.id ? "selected" : ""}>${escape(levelLabel(item))} · ${escape(item.title)}</option>`).join("") : "";
  return `<div class="idp-observation-focus">
    <span class="idp-observation-level">
      ${icon('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>')}
      <span>${escape(levelLabel(selected))}</span>
    </span>
    <strong class="idp-form-focus-title">${escape(selected?.title || "Archived focus (linked)")}</strong>
    ${canChange ? `<span class="idp-observation-change" aria-hidden="true">Change ${chevron}</span>
      <select name="focusId" aria-label="Change focus" required>${options}</select>`
      : editing ? "" : `<input type="hidden" name="focusId" value="${escape(selected.id)}">`}
  </div>`;
}

function renderTypes(selected) {
  return `<div role="group" aria-label="Observation type" class="idp-observation-types">
    ${shortcuts.map(([value, label, shape]) => `<button type="button" data-observation-type="${value}"
      aria-pressed="${value === selected}">${icon(shape)}${label}</button>`).join("")}
    <div class="idp-observation-more">
      <span aria-hidden="true"></span>${chevron}
      <select name="evidenceType" aria-label="Observation type">
        ${idpEvidenceTypes.map((type) => `<option value="${escape(type)}" ${type === selected ? "selected" : ""}>${escape(type)}</option>`).join("")}
      </select>
    </div>
  </div>`;
}

export function renderObservationForm(focus, evidence, detail, footer) {
  const editing = Boolean(evidence?.id);
  const choices = activeProfileFocuses(detail);
  const selected = editing ? detail.focuses?.find((item) => item.id === evidence.focusId)
    : choices.find((item) => item.id === focus?.id) || choices[0];
  const needsFocus = !editing && !selected;
  return `<form class="idp-action-form" ${editing ? "data-idp-update-evidence" : "data-idp-add-evidence"}>
    ${editing ? `<input type="hidden" name="evidenceId" value="${escape(evidence.id)}">` : ""}
    <div class="idp-form-dialog-body">
      ${needsFocus ? '<p class="idp-form-note">Create a current focus before adding observations.</p>'
        : selected || evidence?.focusId ? renderFocus(choices, selected, editing) : ""}
      ${renderTypes(evidence?.evidenceType || "Coach Note")}
      <div class="idp-observation-note">
        <label for="idp-observation-text">Note</label>
        <span id="idp-note-remaining" hidden></span>
        <textarea id="idp-observation-text" name="note" autofocus rows="5" maxlength="${maxObservationNoteLength}"
          aria-describedby="idp-note-remaining" placeholder="What did you notice?">${escape(evidence?.note)}</textarea>
      </div>
    </div>
    ${footer(editing ? "Save observation" : "Add observation", needsFocus, editing ? "" : staffHint)}
  </form>`;
}

export function mountObservationForm(dialog) {
  const form = dialog.querySelector("[data-idp-add-evidence], [data-idp-update-evidence]");
  if (!form) return;
  const { evidenceType, note } = form.elements;
  const picker = form.querySelector('select[name="focusId"]');
  picker?.addEventListener("change", () => {
    const { level, title } = picker.selectedOptions[0].dataset;
    form.querySelector(".idp-observation-level span").textContent = level;
    form.querySelector(".idp-form-focus-title").textContent = title;
  });

  // Shortcuts change the native select, the only type field submitted.
  const buttons = [...form.querySelectorAll("[data-observation-type]")];
  const more = form.querySelector(".idp-observation-more");
  function syncType() {
    const value = evidenceType.value;
    const extra = !buttons.some((button) => button.dataset.observationType === value);
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.observationType === value));
    more.classList.toggle("is-selected", extra);
    more.querySelector("span").textContent = extra ? value : "All types";
  }
  for (const button of buttons) button.addEventListener("click", () => {
    evidenceType.value = button.dataset.observationType;
    syncType();
  });
  evidenceType.addEventListener("change", syncType);
  syncType();

  const remaining = form.querySelector("#idp-note-remaining");
  function syncLength() {
    const left = note.maxLength - note.value.length;
    remaining.hidden = left > 100;
    remaining.textContent = remaining.hidden ? "" : `${left} character${left === 1 ? "" : "s"} left`;
  }
  note.addEventListener("input", syncLength);
  syncLength();
}
