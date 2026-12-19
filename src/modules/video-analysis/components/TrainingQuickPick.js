import { escapeHtml as html } from "./renderHelpers.js";
import { bibs, exerciseAt, exercisesAt, isTraining, lastTrainingGroup, playerSelection, sessionGroups } from "../services/trainingSession.js";

export function trainingPitches(state) {
  if (!isTraining(state)) return "";
  const ms = state.timeline?.playheadMs ?? 0;
  const active = exercisesAt(state, ms);
  if (!active.length) return "";
  const current = exerciseAt(state, ms);
  if (active.length === 1) return `<div class="fs-active-drill">${html(current.name + " · " + current.pitch)}</div>`;
  return `<div class="fs-training-pitches" role="group" aria-label="Active pitches">
    ${current ? "" : "<strong>Choose pitch</strong>"}
    ${active.map(ex => `<button type="button" data-fs-session="switch-pitch" data-id="${html(ex.id)}"
      aria-pressed="${ex.id === current?.id}" title="${html(ex.pitch + " · " + ex.name)}"
      ${state.savingPlayers ? "disabled" : ""}><span>${html(ex.pitch)} · ${html(ex.name)}</span></button>`).join("")}
    </div>`;
}

function members(state, bib) {
  const assignments = new Map(sessionGroups(state).map(row => [row.playerId, row.bib]));
  return state.players.filter(player => !bib || assignments.get(player.id) === bib).map(player => player.id);
}

export function lastGroupButton(state) {
  const ids = lastTrainingGroup(state);
  if (!ids || !state.canEdit) return "";
  return `<button type="button" data-fs-session="last-group" title="Select last group of ${ids.length} players"
    ${state.savingPlayers ? "disabled" : ""}>Last ${ids.length}</button>`;
}

export function trainingGroupButtons(state) {
  if (!state.canEdit || !sessionGroups(state).length) return "";
  const selected = new Set(playerSelection(state).ids);
  const buttons = ["", ...bibs].map(bib => {
    const ids = members(state, bib);
    const count = ids.filter(id => selected.has(id)).length;
    const checked = count === 0 ? "false" : count === ids.length ? "true" : "mixed";
    const label = bib || "All";
    return `<button type="button" data-fs-session="pick-group" data-bib="${bib}" aria-pressed="${checked}"
      title="${checked === "true" ? "Deselect" : "Select"} ${label} (${ids.length})" ${state.savingPlayers || !ids.length ? "disabled" : ""}>
      ${html(label)} <small>${ids.length}</small></button>`;
  });
  return `<div class="fs-bibs fs-quick-groups" role="group" aria-label="Select training groups">${buttons.join("")}</div>`;
}

export function quickGroupSelection(state, node) {
  if (!isTraining(state) || !state.canEdit || state.savingPlayers) return null;
  if (node.dataset.fsSession === "last-group") {
    const ids = lastTrainingGroup(state);
    return ids ? { ids: [...ids], multi: true, bib: "" } : null;
  }
  const group = members(state, node.dataset.bib);
  if (!group.length) return null;
  const selected = new Set(playerSelection(state).ids);
  const full = group.every(id => selected.has(id));
  for (const id of group) {
    if (full) selected.delete(id);
    else selected.add(id);
  }
  return { ids: [...selected], multi: true, bib: "" };
}
