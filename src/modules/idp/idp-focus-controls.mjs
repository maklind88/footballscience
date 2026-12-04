import { availableFocusLevels, focusLevel, focusLevels, orderedFocuses } from "./domain/idp-focus-selection.mjs";

function escape(value = "") {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function focusOptionLabel(focus) {
  return `${focus.title} · ${focusLevels[focusLevel(focus)]}`;
}

export function renderFocusSelect(detail, selectedId = "", { required = false, attribute = 'name="focusId"', disabled = false } = {}) {
  const focuses = orderedFocuses(detail).filter((focus) => !focus.id.startsWith("legacy-"));
  // An archived link must remain explicit; never silently replace it with another focus.
  const missing = selectedId && !focuses.some((focus) => focus.id === selectedId);
  return `<label class="idp-focus-select"><span>Focus${required ? "" : " (optional)"}</span>
    <select ${attribute} ${required ? "required" : ""} ${disabled ? "disabled" : ""}>
      <option value="" ${!selectedId ? "selected" : ""}>${required ? "Choose focus" : "No focus"}</option>
      ${missing ? `<option value="${escape(selectedId)}" selected>Archived focus (linked)</option>` : ""}
      ${focuses.map((focus) => `<option value="${escape(focus.id)}" ${focus.id === selectedId ? "selected" : ""}>${escape(focusOptionLabel(focus))}</option>`).join("")}
    </select></label>`;
}

export function renderFormFocus(detail, selectedId, readOnly = false) {
  const focus = (detail.focuses || []).find((item) => item.id === selectedId);
  const title = focus ? focusOptionLabel(focus) : "Archived focus (linked)";
  const context = `
    <span class="idp-form-focus-label">Focus</span>
    <strong class="idp-form-focus-title">${escape(title)}</strong>`;
  if (readOnly) return `<div class="idp-form-focus idp-form-focus-context">${context}</div>`;
  return `<details class="idp-form-focus" data-idp-form-focus>
    <summary class="idp-form-focus-context">
      ${context}
      <span class="idp-form-focus-change">Change</span>
    </summary>
    <div class="idp-form-focus-picker">
      ${renderFocusSelect(detail, selectedId, { required: true })}
    </div>
  </details>`;
}

export function renderFocusLevelSelect(detail, focus, initialLevel = "") {
  const available = availableFocusLevels(detail, focus?.id);
  const defaultLevel = available.includes(initialLevel) ? initialLevel : available[0];
  const selected = focus ? focusLevel(focus) : defaultLevel;
  return `<label><span>Priority</span><select name="focusLevel" required>
    ${Object.entries(focusLevels).map(([value, label]) => `<option value="${value}" ${value === selected ? "selected" : ""} ${available.includes(value) || value === selected ? "" : "disabled"}>${label}</option>`).join("")}
  </select></label>`;
}

export function mountIdpFocusDialog(dialog) {
  const heading = dialog.querySelector("h2");
  heading.focus({ preventScroll: true });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dialog.querySelector("[data-idp-close-action]").click();
    }
    if (event.key !== "Tab") return;
    const controls = [...dialog.querySelectorAll("button, input, select, textarea, summary")]
      .filter((control) => control.tabIndex >= 0 && !control.disabled && control.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    const active = dialog.ownerDocument.activeElement;
    if (event.shiftKey ? active === first || !controls.includes(active) : active === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  });
}

export function restoreIdpActionTrigger(root, trigger) {
  if (!root || !trigger) return;
  const attribute = ["data-idp-edit-focus", "data-idp-edit-evidence", "data-idp-action", "data-idp-clip-play", "data-idp-clip-play-selected", "data-idp-profile-view"]
    .find((name) => trigger.hasAttribute(name));
  if (!attribute) return;
  const menu = trigger.closest("details")?.className;
  const next = [...root.querySelectorAll(`[${attribute}]`)].find((element) =>
    element.getAttribute(attribute) === trigger.getAttribute(attribute)
    && element.closest("details")?.className === menu
    && element.dataset.idpActionDefault === trigger.dataset.idpActionDefault);
  const closedMenu = next?.closest("details:not([open])");
  (closedMenu?.querySelector("summary") || next)?.focus({ preventScroll: true });
}

export function saveIdpFocusForm(form, save) {
  if (form.dataset.saving === "true") return;
  const formData = new FormData(form);
  if (formData.get("focusId")) {
    // Only patch fields the coach edited. Re-saving displayed values can otherwise
    // rewrite stored notes or defaults even when only the Game Model link changed.
    for (const name of ["title", "description", "category", "focusLevel", "status", "reviewDate"]) {
      const control = form.elements.namedItem(name);
      if (!control || !formData.has(name)) continue;
      const initial = control.tagName === "SELECT"
        ? [...control.options].find((option) => option.defaultSelected)?.value
        : control.defaultValue;
      if (formData.get(name) === initial) formData.delete(name);
    }
  }
  const submit = form.querySelector('button[type="submit"]');
  const feedback = form.querySelector("[data-idp-focus-save-error]");
  if (feedback) feedback.hidden = true;
  form.dataset.saving = "true";
  submit.disabled = true;
  submit.textContent = "Saving…";
  Promise.resolve().then(() => save(formData)).catch((error) => {
    if (!form.isConnected || !feedback) return;
    feedback.textContent = error?.message || "Focus could not be saved. Please try again.";
    feedback.hidden = false;
    feedback.focus();
  }).finally(() => {
    delete form.dataset.saving;
    submit.disabled = false;
    submit.textContent = "Save focus";
  });
}
