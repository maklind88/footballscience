import { individualTrainingLibrary, isDefaultTemplate } from "./training/library-seed.mjs";
import { individualCopyDescription, individualTemplateEditor } from "../exercise-library/individual-training-edit.mjs";
import { trainingStations } from "./idp-training-stations.mjs";
import { measuredExercise } from "./training/measured-practice.mjs";
import { individualExerciseId, isIndividualExercise } from "./training/library-content.mjs";
import { normalizeIdpPlayerBoardState } from "./idp-player-board-helpers.mjs";
import { escapeHtml as esc } from "./idp-view-helpers.mjs";
import { renderFocusSelect } from "./idp-focus-controls.mjs";

const stations = trainingStations.filter(isIndividualExercise);
const text = s => typeof s === "string" ? s.trim() : "";

// Keep only the team records for this dialog. No cache across users, teams
// or drafts, and no fallback to archived or locally edited records.
export async function readIndividualExercises(api) {
  return individualTrainingLibrary(await api.loadExerciseLibrary());
}

export function individualSkillTitles(library) {
  const titles = new Map();
  for (const station of stations) {
    const row = library.get(individualExerciseId(station));
    for (const skill of Object.keys(station.skills)) {
      titles.set(skill, row && Number.isInteger(row.minutes) && row.minutes >= 1 && row.minutes <= 120 ? row.title : "");
    }
  }
  return titles;
}

// The manual path starts a new personal draft, just like Use suggestion.
// Keep the library's native frames, without identities, notes or version history.
function templateDraft(row, focusId) {
  const exercise = measuredExercise(row);
  const { tacticalFrames, tacticalActiveFrameId, tacticalElements, tacticalPitchMode, trainingArea } = exercise;
  const drawing = normalizeIdpPlayerBoardState({ tacticalFrames, tacticalActiveFrameId, tacticalElements, tacticalPitchMode });
  for (const frame of drawing.tacticalFrames) {
    for (const item of frame.elements) {
      delete item.playerIdentity;
      delete item.playerDisplay;
    }
  }
  return {
    title: text(row.title).slice(0, 180), focusId,
    objective: individualCopyDescription(exercise).slice(0, 1200),
    coachingCue: text(row.principles).slice(0, 800),
    boardState: { trainingArea, tacticalFrames: drawing.tacticalFrames, tacticalActiveFrameId: drawing.tacticalActiveFrameId,
      tacticalPitchMode: drawing.tacticalPitchMode },
  };
}

export function showIndividualExercises(content, { library, focuses, preferred, accept, back, runtime, current }) {
  const { context } = runtime;
  const editor = individualTemplateEditor({
    bridge: context.win.footballScienceCentralState, actorId: context.currentUser?.id,
    resolveTemplates: individualTrainingLibrary, isDefault: isDefaultTemplate,
    canEdit: () => current() && context.canEditExerciseLibrary(),
  });
  content.innerHTML = `<div class="idp-action-form">
    <div class="idp-form-dialog-body">
      ${focuses.length ? renderFocusSelect({ focuses }, preferred?.id || "", { attribute: "data-start-focus" }) : ""}
      <label class="idp-skill-search"><span data-template-count></span>
        <input type="search" placeholder="Search exercises or skills" autocomplete="off">
      </label><div class="idp-skill-list"></div>
      <p class="idp-template-notice" role="status" hidden></p>
    </div>
    <footer class="idp-form-dialog-footer"><button type="button" data-back>‹ Back</button></footer>
  </div>`;
  const input = content.querySelector("input");
  const list = content.querySelector(".idp-skill-list");
  const notice = content.querySelector(".idp-template-notice");
  function message(value) {
    notice.hidden = !value;
    notice.textContent = value;
  }
  function renderRow(row, editable) {
    const title = esc(row.title);
    const id = esc(row.id);
    return `<div class="idp-template-row">
      <button type="button" data-template="${id}">${title}<span aria-hidden="true">›</span></button>
      ${editable ? `<button type="button" data-template-edit="${id}" aria-label="Edit template for all players · ${title}">Edit template</button>` : ""}
    </div>`;
  }
  function filter() {
    const rows = [...library.values()].sort((a,b) => a.title.localeCompare(b.title));
    const query = input.value.trim().toLowerCase();
    const editable = editor.allowed();
    const results = rows.filter(row => [row.title, row.focus, ...(Array.isArray(row.tags) ? row.tags : [])]
      .some(field => text(field).toLowerCase().includes(query)));
    const count = query ? results.length + " of " + rows.length : rows.length;
    content.querySelector("[data-template-count]").textContent = count + " shared exercises · Select one to copy for this player";
    list.innerHTML = results.map(row => renderRow(row, editable)).join("") || '<p role="status">No matching exercises.</p>';
    list.scrollTop = 0;
  }
  async function edit(row, button) {
    if (!editor.allowed() || button.disabled) return;
    button.disabled = true;
    message("");
    try {
      const { editSharedTemplate } = await import("./idp-template-editor.mjs");
      if (!button.isConnected || !editor.allowed()) return;
      editSharedTemplate(content, row, editor, saved => {
        if (saved && saved !== row) {
          library.set(row.id, saved);
          if (saved.title !== row.title) input.value = "";
          filter();
          message("Saved for all players. Saved player copies are unchanged.");
          runtime.training = null;
          runtime.paint(runtime);
          context.win.dispatchEvent(new CustomEvent("fs:idp-training-changed"));
        }
        list.querySelector(`[data-template-edit="${row.id}"]`)?.focus();
      });
    } catch {
      message("The template editor could not open. Try again.");
    } finally {
      button.disabled = false;
    }
  }
  list.addEventListener("click", event => {
    const button = event.target.closest("[data-template-edit]");
    if (button) return void edit(library.get(button.dataset.templateEdit), button);
    const row = library.get(event.target.closest("[data-template]")?.dataset.template);
    if (row) accept(templateDraft(row, content.querySelector("[data-start-focus]")?.value || ""));
  });
  content.querySelector("[data-back]").addEventListener("click", back);
  input.addEventListener("input", filter);
  filter();
  input.focus({ preventScroll: true });
}
