import { bindDictation } from "../sdp/dictation.mjs";
import { activation, checkin, preview, reflection, viewNote } from "./forms.mjs";
import { seasonDates, sourceBlocks } from "./ui.mjs";

function body(state, editor) {
  const { type, note, idp, item } = editor;
  if (type === "import") return preview(state, editor.parsed);
  if (type === "reflection") return reflection(state, note, idp);
  if (type === "checkin") return checkin(state, item, idp);
  if (type === "activate") {
    editor.blocks = note ? [] : sourceBlocks(state.parsed, [...state.selected]);
    return activation(state, editor.blocks, note);
  }
  return viewNote(note, type === "archive");
}

function updateFields(form, field) {
  if (field.name === "merge") {
    const fields = field.closest("[data-item]").querySelector("fieldset");
    fields.hidden = fields.disabled = field.checked;
  }
  if (field.name === "decision") {
    const next = form.elements.nextDate;
    next.closest("label").hidden = next.disabled = field.value === "close";
  }
  if (["decision", "date", "nextDate"].includes(field.name) && form.elements.nextDate) {
    const next = form.elements.nextDate;
    const date = form.elements.date.value;
    next.setCustomValidity(!next.disabled && next.value && next.value <= date ? "Choose a later date." : "");
  }
  if (field.name === "confirmed") form.querySelector("[type=submit]").disabled = !field.checked;
}

export function showDialog(root, state, editor, cancel, save) {
  const dialog = root.ownerDocument.createElement("dialog");
  dialog.className = editor.type === "import" ? "sr-editor sr-preview" : "sr-editor";
  dialog.setAttribute("aria-labelledby", "sr-title");
  dialog.innerHTML = body(state, editor);
  root.append(dialog);
  const form = dialog.querySelector("form");
  if (editor.type === "import") updateFields(form, form.elements.confirmed);
  const stop = editor.type === "reflection" ? bindDictation(dialog) : null;
  const signature = () => JSON.stringify(Array.from(new FormData(form)));
  const initial = signature();
  const canDiscard = () => initial === signature() || root.ownerDocument.defaultView.confirm("Discard your unsaved changes?");
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    cancel();
  });
  form.addEventListener("change", ({ target }) => {
    if (target.name === "target") {
      const chosen = state.model.seasons.find(s => s.id === target.value);
      form.querySelector("[data-sr-target]").textContent = chosen ? seasonDates(chosen) : "";
    }
    updateFields(form, target);
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!form.inert && (editor.type !== "import" || form.elements.confirmed.checked)) save();
  });
  dialog.showModal();
  form.elements.observation?.focus();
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
