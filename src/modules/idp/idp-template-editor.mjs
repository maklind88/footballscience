import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { escapeHtml as esc } from "./idp-view-helpers.mjs";
import { renderIdpPlayerBoardExerciseVisual } from "./idp-player-board-renderer.mjs";
import { templateFields } from "./training/template-fields.mjs";
import { measuredExercise } from "./training/measured-practice.mjs";
import { parseTrainingArea } from "../tactical-board/training-area.mjs";
import { openLibraryDrawingEditor } from "../session-planner/session-library-drawing-editor.mjs";
import { bindSessionPlannerRuntimeBindings } from "../session-planner/session-planner-runtime-bindings.mjs";

function formMarkup(row, fields) {
  const values = { ...row, ...fields.values };
  const input = (label, name, attributes = "") => `<label><span>${label}</span>
    <input name="${name}" value="${esc(values[name] || "")}" ${attributes}></label>`;
  const area = (label, name, rows = 2, attributes = "") => `<label><span>${label}</span>
    <textarea rows="${rows}" name="${name}" ${attributes}>${esc(values[name] || "")}</textarea></label>`;
  const structured = fields.skills.length > 0;
  return `<div class="idp-form-dialog-body">
    <div class="idp-template-main">
      <div class="idp-template-basics">
        <div class="idp-template-title">
          ${input("Exercise name", "title", 'required maxlength="180"')}
          ${input("Minutes", "minutes", 'required type="number" min="1" max="120" step="1"')}
        </div>
        ${area("Objective", "objective")}
        <div class="idp-template-pair">
          ${input("Area", "pitchSize", 'required placeholder="8 × 5 m"')}${input("Equipment", "material")}
        </div>
        <small data-resize-note hidden>Drawing resized. Check the distances in Setup.</small>
        ${structured ? input("Players", "players", "required") : ""}
      </div>
      <div class="idp-template-pitch">
        <div class="idp-start-diagram" role="img" aria-label="Exercise drawing"></div>
        <button type="button" data-edit-drawing>Edit drawing</button>
      </div>
    </div>
    ${area("Setup", "organization", structured ? 3 : 5, "required")}
    ${structured ? area("Timing", "timing", 2, "required") : ""}
    ${structured ? fields.skills.map(skill => `<section class="idp-template-skill">
      <h3>${esc(skill.title)}</h3>
      <div class="idp-template-pair">${area("Player action", skill.task, 3, "required")}${area("Coaching points", skill.cue, 3, "required")}</div>
    </section>`).join("") : area("Coaching points", "principles", 3, 'required maxlength="800"')}
    ${structured ? `<div class="idp-template-pair">${area("Start simpler", "simpler", 2, "required")}${area("Progression", "progression", 2, "required")}</div>` : ""}
    ${area("Game transfer", "why")}
    ${structured ? area("Coach note", "note", 2, "required") : ""}
  </div>
  <footer class="idp-form-dialog-footer">
    <p role="alert" hidden></p>
    <button type="button" data-template-cancel>Cancel</button>
    <div class="idp-form-dialog-actions"><button type="submit" data-use>Save for all players</button></div>
  </footer>`;
}

function setupDrawing(form, row, editor, onChange) {
  const button = form.querySelector("[data-edit-drawing]");
  const preview = form.querySelector(".idp-start-diagram");
  const input = form.elements.pitchSize;
  const note = form.querySelector("[data-resize-note]");
  let exercise = row;
  function render() {
    const area = parseTrainingArea(input.value);
    note.hidden = !area || (area.x === row.trainingArea?.x && area.y === row.trainingArea?.y);
    const message = "Enter both dimensions in metres, e.g. 8 × 5 m.";
    button.disabled = !area;
    input.setCustomValidity(area ? "" : message);
    if (!area) {
      preview.textContent = message;
      return;
    }
    exercise = { ...exercise, trainingArea: area };
    preview.innerHTML = renderIdpPlayerBoardExerciseVisual(exercise, {}, { large: true });
  }
  input.addEventListener("input", render);
  render();
  button.addEventListener("click", () => {
    if (!editor.allowed()) return;
    openLibraryDrawingEditor({
      dialog: form, exercise: { ...exercise, title: form.elements.title.value.trim() || row.title },
      canEditSessionPlanner: editor.allowed, bindRuntime: bindSessionPlannerRuntimeBindings,
      maxFrames: 8, allowImageUpload: false,
      confirmSessionPlannerAction: options => confirmPlatformAction({ ...options, win: form.ownerDocument.defaultView }),
      onApply(patch) {
        if (!editor.allowed() || !form.isConnected) return;
        exercise = { ...exercise, ...patch };
        onChange(patch);
        render();
      },
    });
  });
}

export function editSharedTemplate(content, row, editor, done) {
  const dialog = content.closest("dialog");
  const heading = dialog.querySelector("h2");
  const subtitle = dialog.querySelector("header p");
  const previous = { heading: heading.textContent, subtitle: subtitle.textContent, picker: content.firstElementChild };
  const form = content.ownerDocument.createElement("form");
  const fields = templateFields(row);
  const exercise = measuredExercise(row);
  form.className = "idp-action-form idp-template-form";
  form.innerHTML = formMarkup(exercise, fields);
  let drawing, busy = false;
  const data = () => Object.fromEntries(new FormData(form));
  const original = JSON.stringify(data());
  setupDrawing(form, exercise, editor, patch => { drawing = { ...drawing, ...patch }; });
  const close = dialog.querySelector(".idp-dialog-close");
  const alert = form.querySelector('[role="alert"]');
  const submit = form.querySelector('[type="submit"]');
  const events = new AbortController();
  const { signal } = events;
  function finish(saved) {
    events.abort();
    dialog.classList.remove("is-template-editor");
    heading.textContent = previous.heading;
    subtitle.textContent = previous.subtitle;
    close.disabled = false;
    content.replaceChildren(previous.picker);
    done(saved);
  }
  async function cancel(event) {
    event.preventDefault();
    if (busy) return;
    if ((drawing || JSON.stringify(data()) !== original) && !await confirmPlatformAction({
      parentDialog: dialog, signal, title: "Discard template changes?", message: "The shared exercise will stay as it was.",
      confirmLabel: "Discard", tone: "warning",
    })) return;
    if (!signal.aborted) finish();
  }
  form.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target.matches("input")) event.preventDefault();
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    alert.hidden = true;
    const values = fields.combine(data());
    // Do not turn a default working area into a change to the staff's wording.
    if (values.pitchSize === exercise.pitchSize) values.pitchSize = row.pitchSize;
    busy = true;
    close.disabled = true;
    form.inert = true;
    submit.textContent = "Saving…";
    let saved;
    try {
      saved = await editor.save(row, values, drawing);
    } catch (error) {
      alert.textContent = error.message || "Could not save the shared template. Try again.";
      alert.hidden = false;
    } finally {
      form.inert = false;
      busy = false;
      close.disabled = false;
      submit.textContent = "Save for all players";
    }
    if (saved && dialog.open && form.isConnected) finish(saved);
  });
  form.querySelector("[data-template-cancel]").addEventListener("click", cancel);
  dialog.addEventListener("click", event => {
    if (event.target === dialog || event.target.closest(".idp-dialog-close")) void cancel(event);
  }, { capture: true, signal });
  dialog.addEventListener("cancel", cancel, { signal });
  // Returning from the nested board can leave native Escape handling with
  // the removed dialog. Route it through the same unsaved-changes check.
  form.querySelector("[data-edit-drawing]").addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.isComposing || event.repeat) return;
    event.stopPropagation();
    void cancel(event);
  }, { signal });
  dialog.addEventListener("close", () => events.abort(), { signal });
  dialog.classList.add("is-template-editor");
  heading.textContent = "Edit shared template";
  subtitle.textContent = "Changes apply to all players. Saved copies stay the same. Approve any changed suggestions again.";
  content.replaceChildren(form);
  form.elements.title.focus({ preventScroll: true });
}
