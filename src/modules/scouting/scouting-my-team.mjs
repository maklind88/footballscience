import { renderScoutingPitchLines, renderScoutingSquadBoardControls } from "./scouting-squad-board.mjs";
import { openSquadPicker, renderSquadPicker } from "./scouting-lineup.mjs";
import { listIcon } from "./scouting-list-icons.mjs";

function placementLabel(role, selectedId) {
  return (selectedId ? "Assign selected player to " : "Add player to ") + role;
}

function renderPositionDepth(slot, players, deps, canAdd) {
  return `
    <section class="scouting-position-inspector" id="scouting-position-inspector" data-my-team-slot-role="${deps.escapeHtml(slot.id)}" aria-labelledby="scouting-position-heading">
      <header>
        <div>
          <span>Position depth</span>
          <h3 id="scouting-position-heading" tabindex="-1">${deps.escapeHtml(slot.label)} <small>${players.length} ${players.length === 1 ? "player" : "players"}</small></h3>
        </div>
        <button type="button" data-scouting-close-position aria-label="Back to squad" title="Back to squad">
          ${listIcon("x")}
        </button>
      </header>
      <ol>
        ${players.map((player) => `<li>${deps.renderMyTeamPlayerCard(player, { compact: true, slot })}</li>`).join("")}
      </ol>
      ${canAdd ? `<button class="scouting-secondary-button" type="button" data-scouting-pick-role="${deps.escapeHtml(slot.id)}">Add to ${deps.escapeHtml(slot.label)}</button>` : ""}
      <button type="button" class="scouting-flow-link" data-select-scouting-shadow-slot="${deps.escapeHtml(slot.id)}">
        ${listIcon("search")}Find ${deps.escapeHtml(slot.label)} alternatives
      </button>
    </section>`;
}

export function renderScoutingMyTeamWorkspace(deps = {}) {
  const state = deps.ensureState();
  const canEdit = deps.canEdit();
  const players = deps.getMyTeamPlayers();
  const myTeam = deps.getMyTeamState(state);
  const assignedIds = deps.getMyTeamAssignedIds(state);
  const roleModelCount = deps.getRoleModels(state).length;
  const benchPlayers = players.filter((player) => !assignedIds.has(deps.getMyTeamPlayerId(player)));
  const depth = deps.squadBoardView === "depth";
  const slots = deps.shadowSlots.map((slot) => ({
    slot,
    players: deps.normalizeMyTeamSlotPlayerIds(myTeam.slots[slot.id])
      .map((id) => deps.getMyTeamPlayerById(id, players)).filter(Boolean),
  }));
  const inspected = depth ? null : slots.find((item) => item.slot.id === deps.myTeamInspectedRole && item.players.length);
  const covered = slots.filter((item) => item.players.length).length;
  const canPlace = canEdit && (benchPlayers.length || deps.selectedMyTeamPlayerId);
  return `
    <section class="scouting-shadow-layout scouting-my-team-layout scouting-squad-board${depth ? " is-depth" : ""}">
      <header class="scouting-my-team-summary">
        <div class="scouting-my-team-summary-copy">
          <h2>Squad planner</h2>
        </div>
        <dl class="scouting-my-team-summary-stats" aria-label="My Team overview">
          <div><dt>Positions filled</dt><dd>${covered}/${slots.length}</dd></div>
          <div><dt>Assigned</dt><dd>${players.length - benchPlayers.length}/${players.length}</dd></div>
        </dl>
        ${renderScoutingSquadBoardControls(myTeam.formation, "data-scouting-my-team-formation", canEdit, deps.squadBoardView, deps)}
      </header>
      <div class="scouting-shadow-pitch scouting-my-team-pitch ${deps.escapeHtml(deps.getPitchFormationClass(myTeam.formation))}" aria-label="My Team ${deps.escapeHtml(myTeam.formation)}">
        ${depth ? "" : renderScoutingPitchLines()}
        ${slots
          .map(({ slot, players: slotPlayers }) => {
            const pitchPosition = deps.getMyTeamSlotPitchPosition(slot, myTeam.formation);
            const isInspected = inspected?.slot.id === slot.id;
            const label = deps.escapeHtml(canPlace ? placementLabel(slot.label, deps.selectedMyTeamPlayerId) : "Open role: " + slot.label);
            return `
              <article class="scouting-shadow-slot scouting-my-team-slot${slotPlayers.length ? " is-filled" : ""}${deps.selectedMyTeamPlayerId ? " is-ready-to-drop" : ""}" style="--x:${pitchPosition.x}%;--y:${pitchPosition.y}%;" data-my-team-slot-role="${deps.escapeHtml(slot.id)}" data-scouting-my-team-drop-slot="${deps.escapeHtml(slot.id)}" data-assign-scouting-my-team-slot="${deps.escapeHtml(slot.id)}">
                ${
                  slotPlayers.length
                    ? `
                      <div class="scouting-my-team-slot-card${isInspected ? " is-inspected" : ""}">
                        <div class="scouting-my-team-slot-head">
                          <span class="scouting-my-team-slot-role" data-scouting-position-label ${canEdit && deps.selectedMyTeamPlayerId ? "hidden" : ""}>${deps.escapeHtml(slot.label)}</span>
                          ${canEdit ? `<button type="button" class="scouting-my-team-slot-role" data-scouting-position-assign data-assign-scouting-my-team-slot="${deps.escapeHtml(slot.id)}" aria-label="Assign selected player to ${deps.escapeHtml(slot.label)}" ${deps.selectedMyTeamPlayerId ? "" : "hidden"}>${deps.escapeHtml(slot.label)}</button>` : ""}
                          ${depth ? `<button type="button" class="scouting-flow-link" data-select-scouting-shadow-slot="${deps.escapeHtml(slot.id)}" aria-label="Find ${deps.escapeHtml(slot.label)} alternatives" title="Find alternatives">${slotPlayers.length} ${slotPlayers.length === 1 ? "player" : "players"} ${listIcon("search")}</button>` : ""}
                        </div>
                        <div class="scouting-my-team-slot-stack">
                          ${(depth ? slotPlayers : slotPlayers.slice(0, 1))
                            .map((player) => {
                              const playerId = deps.getMyTeamPlayerId(player);
                              return `
                                <div class="scouting-my-team-slot-entry" data-scouting-my-team-drop-slot="${deps.escapeHtml(slot.id)}" data-scouting-my-team-drop-before="${deps.escapeHtml(playerId)}">
                                  ${deps.renderMyTeamPlayerCard(player, { compact: true, slot, inspectPosition: !depth, isInspected, alternatives: depth ? [] : slotPlayers.slice(1) })}
                                </div>
                              `;
                            })
                            .join("")}
                        </div>
                      </div>
                    `
                    : `
                      <button type="button" class="scouting-my-team-drop-card" ${canPlace ? "data-assign-scouting-my-team-slot" : "data-select-scouting-shadow-slot"}="${deps.escapeHtml(slot.id)}" aria-label="${canPlace ? label : "Find alternatives for " + deps.escapeHtml(slot.label)}" title="${canPlace ? label : "Find alternatives"}">
                        <span>${deps.escapeHtml(slot.label)}</span>
                        ${canPlace ? '<strong aria-hidden="true">+</strong>' : listIcon("search")}
                      </button>
                    `
                }
              </article>
            `;
          })
          .join("")}
      </div>
      <aside class="scouting-shadow-side scouting-my-team-side">
        ${inspected ? renderPositionDepth(inspected.slot, inspected.players, deps, canEdit && benchPlayers.length) : ""}
        <div class="scouting-shadow-card scouting-unassigned-squad">
          <div class="scouting-shadow-card-head">
            <div>
              <h3>Unassigned</h3>
            </div>
            <span>${benchPlayers.length}</span>
          </div>
          <div class="scouting-my-team-player-list" data-scouting-my-team-bench-drop>
            ${
              benchPlayers.length
                ? benchPlayers.map((player) => deps.renderMyTeamPlayerCard(player)).join("")
                : players.length
                  ? `<p class="scouting-muted">Every player has a role.</p>`
                  : `<p class="scouting-muted">No current squad players found in Player Profiles yet.</p>`
            }
          </div>
        </div>
        <div class="scouting-shadow-card scouting-my-team-tools">
          <button type="button" class="scouting-secondary-button" data-open-scouting-role-models>${roleModelCount ? "Manage role models" : "Create role model"}</button>
        </div>
      </aside>
      ${renderSquadPicker(benchPlayers, deps)}
    </section>
  `;
}

export function handleScoutingMyTeamClick(event, deps = {}) {
  const target = event.target;
  const place = target.closest("[data-scouting-place-player]");
  if (place) {
    const dialog = place.closest("dialog");
    const role = dialog.dataset.role;
    dialog.close();
    if (deps.canEdit()) {
      deps.assignMyTeamPlayerToSlot(place.dataset.scoutingPlacePlayer, role);
      const slot = deps.getWorkspaceRoot()?.querySelector(`[data-my-team-slot-role="${role}"]`);
      slot?.querySelector("[data-scouting-inspect-position], summary, button:not([hidden])")?.focus();
    }
    return true;
  }
  const pick = target.closest("[data-scouting-pick-role]");
  if (pick) {
    openSquadPicker(pick.dataset.scoutingPickRole, deps);
    return true;
  }
  const inspectTrigger = target.closest("[data-scouting-inspect-position]");
  if (inspectTrigger || target.closest("[data-scouting-close-position]")) {
    event.stopPropagation();
    deps.setMyTeamInspectedRole?.(inspectTrigger?.dataset.scoutingInspectPosition || "");
    return true;
  }
  const openRoleModelsTrigger = target.closest("[data-open-scouting-role-models]");
  if (openRoleModelsTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.openRoleModels();
    return true;
  }
  const closeRoleModelsTrigger = target.closest("[data-close-scouting-role-models]");
  if (closeRoleModelsTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.closeRoleModels();
    return true;
  }
  const newRoleModelTrigger = target.closest("[data-new-scouting-role-model]");
  if (newRoleModelTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.openRoleModels("");
    return true;
  }
  const editRoleModelTrigger = target.closest("[data-edit-scouting-role-model]");
  if (editRoleModelTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.openRoleModels(editRoleModelTrigger.dataset.editScoutingRoleModel);
    return true;
  }
  const addMetricTrigger = target.closest("[data-add-scouting-role-model-metric]");
  if (addMetricTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.addRoleModelMetricFromPicker(addMetricTrigger.closest("[data-scouting-role-model-form]"));
    return true;
  }
  const removeMetricTrigger = target.closest("[data-remove-role-model-metric]");
  if (removeMetricTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.setRoleModelMetricRowSelected(removeMetricTrigger.closest("[data-role-model-metric-row]"), false);
    return true;
  }
  const roleModelOverlay = target.closest("[data-scouting-role-model-overlay]");
  if (roleModelOverlay && target === roleModelOverlay) {
    deps.closeRoleModels();
    return true;
  }
  const removeRoleModelTrigger = target.closest("[data-remove-scouting-role-model]");
  if (removeRoleModelTrigger) {
    if (!deps.canEdit()) {
      return true;
    }
    deps.removeRoleModel(removeRoleModelTrigger.dataset.removeScoutingRoleModel);
    return true;
  }
  const removeSlotTrigger = target.closest("[data-remove-scouting-my-team-slot]");
  if (removeSlotTrigger) {
    event.stopPropagation();
    deps.removeMyTeamPlayerFromSlot(removeSlotTrigger.dataset.removeScoutingMyTeamSlot, removeSlotTrigger.dataset.removeScoutingMyTeamPlayer || "");
    return true;
  }
  const selectPlayerTrigger = target.closest("[data-select-scouting-my-team-player]");
  if (selectPlayerTrigger && (target.closest("[data-scouting-select-unassigned]") || !target.closest("button, details, summary, a, input, select, textarea"))) {
    if (!deps.canEdit()) {
      return true;
    }
    const playerId = selectPlayerTrigger.classList.contains("is-selected") ? "" : selectPlayerTrigger.dataset.selectScoutingMyTeamPlayer || "";
    deps.setMyTeamSelectedPlayerId(playerId);
    const root = deps.getWorkspaceRoot();
    root?.querySelectorAll("[data-select-scouting-my-team-player].is-selected").forEach((playerNode) => {
      playerNode.classList.remove("is-selected");
      playerNode.querySelector("[data-scouting-select-unassigned]")?.setAttribute("aria-pressed", "false");
    });
    selectPlayerTrigger.classList.toggle("is-selected", Boolean(playerId));
    selectPlayerTrigger.querySelector("[data-scouting-select-unassigned]")?.setAttribute("aria-pressed", String(Boolean(playerId)));
    root?.querySelectorAll(".scouting-my-team-slot").forEach((slotNode) => {
      slotNode.classList.toggle("is-ready-to-drop", Boolean(playerId));
      const label = slotNode.querySelector("[data-scouting-position-label]");
      const assign = slotNode.querySelector("[data-scouting-position-assign]");
      if (label && assign) {
        label.hidden = Boolean(playerId);
        assign.hidden = !playerId;
      } else {
        const empty = slotNode.querySelector(".scouting-my-team-drop-card:enabled");
        if (empty) {
          empty.title = placementLabel(empty.querySelector("span").textContent, playerId);
          empty.setAttribute("aria-label", empty.title);
        }
      }
    });
    return true;
  }
  const assignSlotTrigger = target.closest("[data-assign-scouting-my-team-slot]");
  if (assignSlotTrigger) {
    if (target.closest("details, summary, [data-open-scouting-role-models], [data-remove-scouting-my-team-slot], .scouting-my-team-info-trigger, [data-scouting-drag-my-team-slot]")) {
      return true;
    }
    event.preventDefault();
    event.stopPropagation();
    if (deps.getMyTeamSelectedPlayerId()) {
      deps.assignMyTeamPlayerToSlot(deps.getMyTeamSelectedPlayerId(), assignSlotTrigger.dataset.assignScoutingMyTeamSlot);
    } else if (assignSlotTrigger.matches(".scouting-my-team-drop-card")) {
      openSquadPicker(assignSlotTrigger.dataset.assignScoutingMyTeamSlot, deps);
    }
    return true;
  }
  return false;
}

export function handleScoutingMyTeamChange(event, deps = {}) {
  const target = event.target;
  const roleMetricCheckbox = target.closest("[data-role-model-metric-checkbox]");
  if (roleMetricCheckbox) {
    deps.setRoleModelMetricRowSelected(roleMetricCheckbox.closest("[data-role-model-metric-row]"), roleMetricCheckbox.checked);
    return true;
  }
  const formationTrigger = target.closest("[data-scouting-my-team-formation]");
  if (formationTrigger) {
    deps.setMyTeamFormation(formationTrigger.value);
    return true;
  }
  return false;
}

export function handleScoutingMyTeamSubmit(event, deps = {}) {
  const form = event.target.closest("[data-scouting-role-model-form]");
  if (!form) {
    return false;
  }
  if (!deps.canEdit()) {
    return true;
  }
  event.preventDefault();
  const formData = new FormData(form);
  const selectedMetricIds = formData.getAll("metricIds").map((metricId) => deps.normalizeText(metricId, 120)).filter(Boolean);
  const roleMetrics = selectedMetricIds.map((metricId) => ({
    metricId,
    direction: formData.get(`metricDirection:${metricId}`),
    minPercentile: formData.get(`metricThreshold:${metricId}`) || formData.get("minPercentile"),
    weight: formData.get(`metricWeight:${metricId}`),
  }));
  deps.createRoleModel({
    id: formData.get("id"),
    name: formData.get("name"),
    slotId: formData.get("slotId"),
    metricId: selectedMetricIds[0],
    minPercentile: formData.get("minPercentile"),
    metrics: roleMetrics,
    searchIntent: formData.get("searchIntent"),
    notes: formData.get("notes"),
  });
  return true;
}
