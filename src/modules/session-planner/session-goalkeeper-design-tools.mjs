import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { renderSetPieceToolIcon } from "../set-pieces-room/tool-icons.mjs";
import { goalkeeperInkColors, goalkeeperPitches } from "./session-goalkeeper-pitch.mjs";

const icons = {
  box: '<path d="M2 5h20M4 5v12h16V5M9 5v4h6V5M9 17q3 4 6 0"/><circle cx="12" cy="13" r=".65"/>',
  half: '<rect x="2" y="4" width="20" height="16" rx="1"/><path d="M6 4v5h12V4M9 4v2h6V4M9 20a3 3 0 0 1 6 0"/>',
  grass: '<rect x="2" y="4" width="20" height="16" rx="1"/><path d="M7 4v16M12 4v16M17 4v16" opacity=".5"/>',
  move: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
  erase: '<path d="m3 14 10-11a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L12 21H8l-5-4a2 2 0 0 1 0-3ZM7 10l9 8M11 21h10"/>',
  cone: '<path fill="#ff913b" stroke="#bc4f08" d="M4 19h16L14 3h-4z"/><path stroke="white" stroke-width="3" d="M8.6 12h6.8"/><path stroke="#bc4f08" stroke-width="2.4" d="M3 20h18"/>',
  pole: '<path stroke="#cf7800" stroke-width="3" d="M12 3v15"/><path d="M8 21v-2l2-1h4l2 1v2Z"/>',
  dummy: '<circle cx="12" cy="5" r="3"/><path d="M5 21h14M7 21V12a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4v9M10.5 12v5m3-5v5"/>',
  miniGoal: '<path d="M2 19V7h16v12M18 7l4 4v8H2M18 19l4-8"/><path opacity=".5" stroke-width="1.2" d="M6 7v12m4-12v12m4-12v12M2 11h16M2 15h16"/>',
  gate: '<path stroke="#d47700" stroke-width="2.5" d="M4 5v13M20 5v13"/><path d="M2 19h4m12 0h4M4 13h16"/>',
  arrow: '<path d="M4 20 20 4M8 4h12v12"/>',
  shot: '<path d="m3 17 10-10-3-3 11-1-1 11-3-3L7 21"/>',
  line: '<path d="M4 20 20 4"/>',
  freehand: '<path d="M2 15C5 5 11 3 9 10s-3 12 3 5 6-9 5-4-1 8 5 2"/>',
  circle: '<circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity=".09"/>',
};

function icon(name) {
  return icons[name] ? `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>` : renderSetPieceToolIcon(name);
}

const edit = [["move", "Move"], ["erase", "Erase"]];
const players = [["keeper", "Keeper", "GK"], ["server", "Server", "S"], ["player", "Player", "9"]];
const equipment = [
  ["ball", "Ball"], ["cone", "Cone"], ["dummy", "Dummy"],
  ["pole", "Pole"], ["gate", "Gate"], ["miniGoal", "Mini goal"],
];
const drawing = [
  ["arrow", "Arrow"], ["pass", "Pass"], ["run", "Run"],
  ["shot", "Shot"], ["line", "Line"], ["freehand", "Freehand"],
  ["zone", "Zone"], ["circle", "Circle"], ["text", "Text"],
];

function buttons(group) {
  return group.map(([key, label, symbol]) => `
    <button type="button" data-gk-tool="${key}" aria-label="${label}">
      <span aria-hidden="true">${symbol || icon(key)}</span>${label}
    </button>`).join("");
}

function styleControls() {
  return `<div class="gk-ink" role="group" aria-label="Drawing style">
    <div role="group" aria-label="Colour">
      ${Object.entries(goalkeeperInkColors).map(([key, hex]) => `
        <button type="button" data-gk-color="${key}" title="${key[0].toUpperCase() + key.slice(1)}"
          aria-label="${key[0].toUpperCase() + key.slice(1)}" style="--gk-ink: ${hex}"></button>`).join("")}
    </div>
    <div role="group" aria-label="Line width" class="gk-weight">
      ${["Thin", "Medium", "Thick"].map((label, i) => `
        <button type="button" data-gk-size="${i + 1}" title="${label}" aria-label="${label}"></button>`).join("")}
    </div>
    <input type="text" aria-label="Label text" data-gk-label hidden maxlength="32" placeholder="Type a label" autocomplete="off">
  </div>`;
}

function toolbar() {
  return `<aside class="gk-design-tools" aria-label="Drawing tools">
    <div class="gk-edit-tools" role="group" aria-label="Edit">${buttons(edit)}</div>
    <div class="gk-tool-set gk-players" role="group" aria-label="Players">
      <div class="gk-group-title">Players
        <label title="Position number">#<select aria-label="Position number">
          ${Array.from({ length: 99 }, (_, i) => `<option${i === 8 ? " selected" : ""}>${i + 1}</option>`).join("")}
        </select></label>
      </div>
      ${buttons(players)}
    </div>
    <div class="gk-tool-set" role="group" aria-label="Equipment">
      <div class="gk-group-title">Equipment</div>${buttons(equipment)}
    </div>
    <div class="gk-tool-set gk-drawing" role="group" aria-label="Draw">
      <div class="gk-group-title">Draw</div>${buttons(drawing)}
    </div>
    ${styleControls()}
    <p class="gk-design-hint" role="status"></p>
  </aside>`;
}

function viewControls() {
  return `<div class="gk-views" role="group" aria-label="Pitch view">
    ${goalkeeperPitches.map(({ id, label }) => `
      <button type="button" data-gk-view="${id}">${icon(id)}${label}</button>`).join("")}
  </div>`;
}

function historyControls() {
  return `<div class="gk-history" role="group" aria-label="Diagram history">
    ${["Undo", "Redo"].map((label) => `<button type="button" data-gk-action="${label.toLowerCase()}"
      aria-label="${label}" title="${label}">${icon(label.toLowerCase())}</button>`).join("")}
  </div>`;
}

export function renderGoalkeeperDesign(block, editable) {
  return `<header>
    <div class="gk-design-title">
      <small>Exercise diagram</small>
      <h2 id="sessionGkDesignTitle">${escapeHtml(block.title)}</h2>
    </div>
    ${editable ? viewControls() : ""}
    <div class="gk-header-end">
      ${editable ? historyControls() : ""}
      <div class="gk-design-actions">
        <button type="button" data-gk-action="close">${editable ? "Cancel" : "Close"}</button>
        ${editable ? '<button type="button" data-gk-action="save">Save diagram</button>' : ""}
      </div>
    </div>
  </header>
  ${editable ? toolbar() : ""}
  <div class="gk-design-stage">
    <div class="gk-design-canvas"></div>
    <p role="alert"></p>
  </div>`;
}
