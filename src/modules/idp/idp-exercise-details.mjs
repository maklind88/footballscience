import { escapeHtml as esc } from "./idp-view-helpers.mjs";
import { renderFocusSelect } from "./idp-focus-controls.mjs";

const icons = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pitch: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M12 5v14M2 9h3v6H2m20-6h-3v6h3"/><circle cx="12" cy="12" r="2.5"/>',
  players: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 5a3.5 3.5 0 0 1 0 6m2 3q4 1 4 6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  edit: '<path d="m16 3 5 5L8 21H3v-5L16 3Zm-2 2 5 5"/>',
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24">${icons[name]}</svg>`;

export function practiceFacts(practice) {
  if (!practice) return "";
  const { area, players, duration } = practice.manual || practice;
  const facts = practice.facts && !practice.manual ? [["clock", practice.facts]] :
    [["clock", duration || practice.minutes + " min"], ["pitch", area], ["players", players]];
  return `<small class="idp-practice-facts">${facts.filter(([, value]) => value)
    .map(([name, value]) => `<b>${icon(name)}${esc(value)}</b>`).join("")}</small>`;
}

export function practiceDetails(item, practice) {
  const objective = practice?.objective ?? item.objective ?? "";
  const long = objective.length > 110 || objective.includes("\n");
  const cues = item.coachingCue?.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);
  const row = (label, text) => text ? `<div><dt>${esc(label)}</dt><dd>${esc(text)}</dd></div>` : "";
  const list = (label, lines) => lines?.length ? `<div><dt>${label}</dt><dd><ul>${lines.map(line =>
    `<li>${esc(line)}</li>`).join("")}</ul></dd></div>` : "";
  const manual = practice?.manual;
  const organization = manual ? [
    row(manual.materials.includes(" · ") ? "Area & equipment" : "Equipment", manual.materials),
    ...manual.instructions.map(line => {
      const separator = line.indexOf(" · ");
      return separator > 0 && separator + 3 < line.length
        ? row(line.slice(0, separator), line.slice(separator + 3)) : row("Setup", line);
    }),
  ] : [row("Setup", practice?.setup), row("Equipment", practice?.equipment), row("Timing", practice?.timing)];
  const sections = [
    long && row("Objective", objective),
    ...organization,
    list("Coaching points", cues), list("Success criteria", item.successCriteria),
  ].filter(Boolean).join("");
  return sections ? `<details class="idp-practice-details">
    <summary>Practice details ${icon("chevron")}</summary><dl>${sections}</dl>
  </details>` : "";
}

export function renderExerciseEditor(block, detail, practice, edit) {
  const { id, playerId, rowVersion } = block;
  const values = { ...block, ...practice };
  if (edit?.id === id && edit.playerId === playerId && edit.rowVersion === rowVersion) Object.assign(values, edit.fields);
  const text = (label, name, attrs = "", rows = 1) => `<label><span>${label}</span>
    <textarea data-edit-field="${name}" ${attrs} rows="${rows}" maxlength="${name === "coachingCue" ? 800 : 1200}">${esc(values[name] || "")}</textarea></label>`;
  const field = (label, name, attrs = "") => `<label><span>${label}</span>
    <input data-edit-field="${name}" ${attrs} value="${esc(String(values[name] ?? ""))}"></label>`;
  return `<section class="idp-exercise-link-details" aria-label="Edit exercise" data-edit-id="${esc(id)}"
      data-edit-player="${esc(playerId)}" data-idp-board-row-version="${esc(String(rowVersion))}">
    <header>${icon("edit")} Edit exercise</header>
    <div class="idp-practice-name">
      ${field("Exercise name", "title", 'data-idp-board-title maxlength="180" required')}
      ${renderFocusSelect(detail, values.focusId, { attribute: 'data-idp-board-focus data-edit-field="focusId"' })}
    </div>
    ${text("Objective", "objective", "data-idp-board-objective", practice ? 1 : 3)}
    ${practice ? `
      ${practice.facts ? field("Practice details", "facts") : `
      <div class="idp-practice-arrangement">
        ${field("Minutes", "minutes", 'type="number" min="1" max="999" required')}
        ${field("Area", "area", 'readonly title="Area of the drawing"')}
        ${field("Players", "players")}
      </div>
      ${field("Equipment", "equipment")}`}
      ${text(practice.manual ? "Setup & instructions" : "Setup", "setup", "data-idp-practice-setup", practice.manual ? 5 : 3)}
      ${practice.facts ? "" : text("Timing", "timing", "data-idp-practice-timing")}
    ` : ""}
    ${block.coachingCue ? text("Coaching points", "coachingCue", "", 2) : ""}
    <p role="alert" hidden></p>
    <footer><button type="button" data-idp-board-cancel-edit>Cancel</button>
      <button type="button" data-idp-board-save>Save exercise</button></footer>
  </section>`;
}
