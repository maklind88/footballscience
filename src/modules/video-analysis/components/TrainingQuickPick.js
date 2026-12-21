import { escapeHtml as html } from "./renderHelpers.js";
import { formatVideoTime } from "../services/videoPlaybackService.js";
import { bibs, exerciseAt, exercisesAt, isTraining, lastTrainingGroup, playerSelection, sessionGroups, setupFor } from "../services/trainingSession.js";
import { trainingDate } from "../services/sessionPlannerImport.js";

export function activeTrainingExercise(state) {
  if (!isTraining(state)) return "";
  const plan = state.plannerPreview;
  if (state.canEdit && plan?.videoId === state.video.id && plan.date === trainingDate(state) && !setupFor(state).exercises.length) {
    return `<button class="fs-plan-preview" type="button" data-fs-session="exercises" title="Review Session Planner exercises">
      Session Planner · ${plan.count}</button>`;
  }
  const current = exerciseAt(state, state.timeline?.playheadMs ?? 0);
  if (!current) return "";
  const time = ms => formatVideoTime(ms).replace(/^0:/, "");
  const range = time(current.startMs) + " - " + time(current.endMs);
  return `<span class="fs-active-drill" role="status" title="${html(current.name)} · ${range}">
    <strong>${html(current.name)}</strong><small>${range}</small></span>`;
}

export function trainingPitches(state) {
  if (!isTraining(state)) return "";
  const ms = state.timeline?.playheadMs ?? 0;
  const active = exercisesAt(state, ms);
  if (active.length < 2) return "";
  const current = exerciseAt(state, ms);
  return `<div class="fs-training-pitches" role="group" aria-label="Active exercises">
    ${current ? "" : "<strong>Choose exercise</strong>"}
    ${active.map(ex => `<button type="button" data-fs-session="switch-pitch" data-id="${html(ex.id)}"
      aria-pressed="${ex.id === current?.id}" title="${html(ex.name + " · " + ex.pitch)}"
      ${state.savingPlayers ? "disabled" : ""}><span>${html(ex.name)} · ${html(ex.pitch)}</span></button>`).join("")}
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
  if (!state.canEdit || !sessionGroups(state).length) return null;
  const selected = new Set(playerSelection(state).ids);
  const [all, ...colors] = ["", ...bibs.filter(bib => members(state, bib).length)].map(bib => {
    const ids = members(state, bib);
    const count = ids.filter(id => selected.has(id)).length;
    const checked = count === 0 ? "false" : count === ids.length ? "true" : "mixed";
    const label = bib || "All";
    return `<button type="button" data-fs-session="pick-group" data-bib="${bib}" aria-pressed="${checked}"
      title="${checked === "true" ? "Deselect" : "Select"} ${label} (${ids.length})" ${state.savingPlayers || !ids.length ? "disabled" : ""}>
      ${html(label)} <small>${ids.length}</small></button>`;
  });
  return { all, row: `<div class="fs-bibs fs-quick-groups" role="group" aria-label="Select training groups">${colors.join("")}</div>` };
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
