import { libraryRecords } from "../exercise-library/library-save-protocol.mjs";
import { trainingStations } from "./idp-training-stations.mjs";
import { individualExerciseId, isIndividualExercise } from "./training/library-content.mjs";
import { normalizeIdpPlayerBoardState } from "./idp-player-board-helpers.mjs";
import { escapeHtml as esc } from "./idp-view-helpers.mjs";
import { renderFocusSelect } from "./idp-focus-controls.mjs";

const stations = trainingStations.filter(isIndividualExercise);
const ids = new Set(stations.map(individualExerciseId));
const text = s => typeof s === "string" ? s.trim() : "";

// Keep only the team records for this dialog. No cache across users, teams
// or drafts, and no fallback to archived or locally edited records.
export async function readIndividualExercises(api) {
  return new Map(libraryRecords(await api.loadExerciseLibrary())
    .filter(row => ids.has(row.id) && !row.archivedAt && !row.deletedAt && !row.exerciseKind && text(row.title))
    .map(row => [row.id, row]));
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
  const { tacticalFrames, tacticalActiveFrameId, tacticalElements, tacticalPitchMode } = row;
  const drawing = normalizeIdpPlayerBoardState({ tacticalFrames, tacticalActiveFrameId, tacticalElements, tacticalPitchMode });
  for (const frame of drawing.tacticalFrames) {
    for (const item of frame.elements) {
      delete item.playerIdentity;
      delete item.playerDisplay;
    }
  }
  const details = [row.minutes ? row.minutes + " min" : "", text(row.pitchSize), text(row.material)].filter(Boolean).join(" · ");
  return {
    title: text(row.title).slice(0, 180), focusId,
    objective: [text(row.objective), details, text(row.organization)].filter(Boolean).join("\n").slice(0, 1200),
    coachingCue: text(row.principles).slice(0, 800),
    boardState: { tacticalFrames: drawing.tacticalFrames, tacticalActiveFrameId: drawing.tacticalActiveFrameId,
      tacticalPitchMode: drawing.tacticalPitchMode },
  };
}

export function showIndividualExercises(content, { library, focuses, preferred, accept, back }) {
  content.innerHTML = `<div class="idp-action-form">
    <div class="idp-form-dialog-body">
      ${focuses.length ? renderFocusSelect({ focuses }, preferred?.id || "", { attribute: "data-start-focus" }) : ""}
      <label class="idp-skill-search"><span>Choose a copy to edit on Player Board</span>
        <input type="search" placeholder="Search exercises or skills" autocomplete="off">
      </label><div class="idp-skill-list"></div>
    </div>
    <footer class="idp-form-dialog-footer"><button type="button" data-back>‹ Back</button></footer>
  </div>`;
  const input = content.querySelector("input");
  const list = content.querySelector(".idp-skill-list");
  const rows = [...library.values()].sort((a,b) => a.title.localeCompare(b.title));
  function filter() {
    const query = input.value.trim().toLowerCase();
    list.innerHTML = rows.filter(row => [row.title, row.focus, ...(Array.isArray(row.tags) ? row.tags : [])]
      .some(field => text(field).toLowerCase().includes(query)))
      .map(row => `<button type="button" data-template="${esc(row.id)}">${esc(row.title)}<span aria-hidden="true">›</span></button>`)
      .join("") || '<p role="status">No matching exercises.</p>';
    list.scrollTop = 0;
  }
  list.addEventListener("click", event => {
    const row = library.get(event.target.closest("[data-template]")?.dataset.template);
    if (row) accept(templateDraft(row, content.querySelector("[data-start-focus]")?.value || ""));
  });
  content.querySelector("[data-back]").addEventListener("click", back);
  input.addEventListener("input", filter);
  filter();
  input.focus({ preventScroll: true });
}
