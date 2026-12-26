import { escapeHtml } from "./renderHelpers.js";
import { playerHeaderIcon } from "./playerHeaderIcons.js";
import { groupFor, isMatch, isTraining, matchGroups, playerSelection, sessionGroups, setupFor } from "../services/trainingSession.js";
import { lastGroupButton, quickGroupSelection, trainingGroupButtons, trainingPitches } from "./TrainingQuickPick.js";

export function rosterButton(state) {
  if (!state.canEdit || !state.players?.length || !state.video?.id || !state.match?.id) return "";
  if (state.fsPlayer?.mode === "code" && state.fsPlayer.videoFocus) {
    return `<button type="button" data-fs-session="roster" title="Open player list" aria-label="Open player list">${playerHeaderIcon("search")}</button>`;
  }
  const count = state.fsPlayer?.mode === "code" ? " " + state.players.length : "";
  return `<button type="button" data-fs-session="roster" title="Open player list">Players${count}</button>`;
}

function selectGroupButton(state, { multi, ids, bib }, hasSubs) {
  const eligible = state.players.filter(p => !bib || groupFor(state, p.id) === bib);
  if (!multi && eligible.length < 2) return "";
  const full = multi && eligible.length && eligible.every(p => ids.includes(p.id));
  const groupName = hasSubs && bib === "Starting XI" ? "on pitch" : bib || "all";
  const label = escapeHtml(`${full ? "Clear" : "Select"} ${groupName} (${eligible.length})`);
  return `<button type="button" data-fs-session="${multi ? "all" : "select-group"}" aria-label="${label}" title="${label}"
    ${eligible.length && !state.savingPlayers ? "" : "disabled"}>${full ? "Clear" : bib ? "Select " + eligible.length : "Select all"}</button>`;
}

function multiSelectControl(state, selection, quickGroups) {
  const { multi } = selection;
  const label = multi ? "Cancel" : "Multi-select";
  const compact = state.fsPlayer?.mode === "code" && state.fsPlayer.videoFocus;
  const toggle = `<button type="button" data-fs-session="multi" aria-pressed="${multi}" title="${label}" aria-label="${label}">${compact ? playerHeaderIcon(multi ? "x" : "users") : label}</button>`;
  if (quickGroups || !state.canEdit) return toggle;
  const select = selectGroupButton(state, selection);
  if (!select) return toggle;
  return `<span class="fs-selection-split" role="group" aria-label="Player selection">
    ${toggle}${select}
  </span>`;
}

function matchControls(state, selection, tag) {
  const hasSubs = setupFor(state).substitutions?.length;
  const groups = sessionGroups(state);
  const filter = groups.length ? `<label class="fs-match-filter">
    <select aria-label="Filter match players" data-fs-match-players ${state.savingPlayers ? "disabled" : ""}>
      ${["", ...matchGroups].map(value => {
        const all = state.fsPlayer?.mode === "code" ? "All" : "All players";
        const label = hasSubs && value === "Starting XI" ? "On pitch" : value || all;
        const count = state.players.filter(player => !value || groupFor(state, player.id, groups) === value).length;
        return `<option value="${value}" ${selection.bib === value ? "selected" : ""}>${label} (${count})</option>`;
      }).join("")}
    </select>${playerHeaderIcon("chevronDown")}
  </label>` : `<strong>Players <small>${state.players.length}</small></strong>`;
  const roster = state.fsPlayer?.mode === "code" && state.canEdit
    ? `<button type="button" data-fs-session="roster" title="Open player list" aria-label="Open player list">${playerHeaderIcon("search")}</button>` : "";
  const actions = selection.multi ? `${selectGroupButton(state, selection, hasSubs)}${tag}
    <button type="button" data-fs-session="multi" title="Cancel" aria-label="Cancel" ${state.savingPlayers ? "disabled" : ""}>${playerHeaderIcon("x")}</button>`
    : `<button type="button" data-fs-session="groups" title="Edit match lineup" aria-label="Lineup"><span>Lineup</span> ${playerHeaderIcon("pencil")}</button>
      <button type="button" data-fs-session="multi" aria-label="Multi-select" title="Multi-select"><span>Multi-select</span>${state.fsPlayer?.mode === "code" ? playerHeaderIcon("users") : ""}</button>`;
  return `<div class="fs-player-select"><div class="fs-match-controls">${filter}${roster}${state.canEdit ? actions : ""}</div></div>`;
}

export function selectionControls(state) {
  const selection = playerSelection(state);
  const { multi, ids } = selection;
  const unit = ids.length === 1 ? " player" : " players";
  const tagLabel = state.savingPlayers ? "Saving..." : "Tag " + ids.length + unit;
  const tag = multi ? `<button type="button" data-fs-session="tag" class="fs-primary" aria-label="${tagLabel}"
    ${ids.length && !state.savingPlayers ? "" : "disabled"}>${state.savingPlayers ? "Saving..." : `Tag ${ids.length}<span>${unit}</span>`}</button>` : "";
  if (isMatch(state)) return matchControls(state, selection, tag);
  const quickGroups = isTraining(state) && trainingGroupButtons(state);
  const last = lastGroupButton(state);
  return `<div class="fs-player-select${isTraining(state) ? " is-training" : ""}">
    <div>${quickGroups?.all || ""}${(state.fsPlayer?.mode === "code" && rosterButton(state)) || `<strong>Players <small>${state.players.length}</small></strong>`}
    ${isTraining(state) && state.canEdit ? `<button type="button" data-fs-session="groups" title="Edit training groups" aria-label="Groups"><span>Groups</span> ${playerHeaderIcon("pencil")}</button>` : ""}
    ${multiSelectControl(state, selection, quickGroups)}${quickGroups ? "" : tag}</div>
    ${trainingPitches(state)}
    ${quickGroups?.row || ""}
    ${last || (quickGroups && multi) ? `<div>${last}${quickGroups ? tag : ""}</div>` : ""}
  </div>`;
}

export function playerChoice(state, id, name) {
  const selection = playerSelection(state);
  const bib = groupFor(state, id);
  const filtered = selection.bib && selection.bib !== bib;
  const selected = selection.multi && selection.ids.includes(id);
  const status = selection.multi ? `aria-pressed="${selected}"` : "";
  return `data-bib="${escapeHtml(bib)}" ${status} ${filtered || (selection.multi && state.savingPlayers) ? "disabled" : ""}
    aria-label="${escapeHtml((selection.multi ? 'Select ' : 'Tag ') + name + (bib ? ', ' + bib : ''))}"`;
}

export function handleSelection(target, run, save) {
  const state = run.store.getState();
  const { multi, ids, bib } = playerSelection(state);
  const node = target.closest("[data-fs-session]");
  const playerId = target.closest("[data-video-analysis-player-tag]")?.dataset.videoAnalysisPlayerTag;
  const change = patch => run.store.setState({ playerSelection: { ...playerSelection(state), videoId: state.video?.id, ...patch } });
  if (multi && playerId) {
    if (!state.savingPlayers) change({ ids: ids.includes(playerId) ? ids.filter(id => id !== playerId) : [...ids, playerId] });
    return true;
  }
  if (!node || !["multi","bib","all","select-group","tag","roster","pick-group","last-group"].includes(node.dataset.fsSession)) return false;
  if (state.savingPlayers) return true;
  switch (node.dataset.fsSession) {
    case "roster": change({ roster: !playerSelection(state).roster, bib: isTraining(state) ? "" : bib }); break;
    case "pick-group":
    case "last-group": {
      const patch = quickGroupSelection(state, node);
      if (patch) change(patch);
      break;
    }
    case "multi": change({ multi: !multi, ids: [] }); break;
    case "bib": change({ bib: node.dataset.bib }); break;
    case "select-group":
    case "all": {
      const members = state.players.filter(p => !bib || groupFor(state, p.id) === bib).map(p => p.id);
      if (!multi) {
        change({ multi: true, ids: members });
        break;
      }
      change({ ids: members.every(id => ids.includes(id)) ? ids.filter(id => !members.includes(id)) : [...new Set([...ids, ...members])] });
      break;
    }
    case "tag":
      if (multi && ids.length) {
        run.store.setState({ savingPlayers: true });
        save(ids).finally(() => run.store.setState({ savingPlayers: false }));
      }
      break;
  }
  return true;
}
