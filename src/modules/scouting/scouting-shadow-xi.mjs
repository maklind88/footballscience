import { renderScoutingPitchLines, renderScoutingSquadBoardControls, renderScoutingSquadDepthCount } from "./scouting-squad-board.mjs";
import { renderScoutingShadowSidebar } from "./scouting-shadow-sidebar.mjs";

function renderShadowPitchSlot(slot, records, canEdit, deps) {
  const { escapeHtml } = deps;
  const id = escapeHtml(slot.id);
  const label = escapeHtml(slot.label);
  const findTarget = `data-select-scouting-shadow-slot="${id}" aria-label="Find targets for ${label}" title="Find targets for ${label}"`;
  const pin = canEdit
    ? `<span class="scouting-shadow-slot-pin" draggable="true" data-scouting-drag-shadow-slot="${id}" title="Move ${label} position" aria-hidden="true"></span>`
    : "";
  const firstChoice = records[0];
  if (!firstChoice) {
    return `
      ${pin}
      <button type="button" class="scouting-shadow-pitch-tile scouting-shadow-find-target" ${findTarget}>
        <span class="scouting-shadow-tile-add" aria-hidden="true">+</span>
        <span class="scouting-shadow-tile-role">${label}</span>
      </button>
    `;
  }
  const recordId = escapeHtml(deps.getRecordId(firstChoice));
  const recordName = escapeHtml(deps.getRecordName(firstChoice));
  const club = escapeHtml(deps.getRecordTeam(firstChoice) || "");
  return `
    ${pin}
    <div class="scouting-shadow-pitch-tile scouting-shadow-player scouting-my-team-player is-compact"
      draggable="${canEdit}" data-scouting-drag-shadow-record="${recordId}"
      data-scouting-shadow-slot="${id}" data-scouting-shadow-drop-slot="${id}" data-scouting-shadow-drop-before="${recordId}">
      <button type="button" class="scouting-shadow-tile-role" ${findTarget}>${label}</button>
      ${records.length > 1 ? renderScoutingSquadDepthCount(slot, records.length, "target", false, escapeHtml) : ""}
      <button type="button" class="scouting-shadow-tile-label" data-open-scouting-record="${recordId}"
          aria-label="${recordName}" title="${recordName}${club ? " / " + club : ""}">
        ${deps.renderRecordAvatar(firstChoice)}
        <strong>${recordName}</strong>
        ${club ? `<small>${club}</small>` : ""}
      </button>
    </div>
  `;
}

export function renderScoutingShadowXiWorkspace(deps = {}) {
  const state = deps.ensureState();
  const canEdit = deps.canEdit();
  const selectedSlotId = deps.getSelectedShadowSlotId(state);
  const shadowBoards = deps.getShadowBoards(state);
  const activeShadowBoardId = deps.normalizeText(state.shadowXi?.activeBoardId, 100) || shadowBoards[0]?.id || "default-shadow-xi";
  const activeShadowBoard = shadowBoards.find((board) => board.id === activeShadowBoardId) || shadowBoards[0];
  const slots = deps.shadowSlots.map((slot) => ({ slot, records: deps.getShadowSlotRecords(slot.id, state) }));
  const coveredRoles = slots.filter(({ records }) => records.length > 0).length;
  const totalShadowTargets = slots.reduce((sum, { records }) => sum + records.length, 0);
  const depth = deps.squadBoardView === "depth";
  const current = depth ? deps.getMyTeamState?.(state)?.slots : null;
  const squad = current ? deps.getMyTeamPlayers() : [];
  return `
    <section class="scouting-shadow-layout scouting-squad-board${depth ? " is-depth" : " scouting-shadow-tactical-board"}">
      <header class="scouting-shadow-summary">
        <div class="scouting-shadow-summary-copy">
          <h2 title="${deps.escapeHtml(activeShadowBoard?.name || "Shadow XI")}">${deps.escapeHtml(activeShadowBoard?.name || "Shadow XI")}</h2>
        </div>
        <dl class="scouting-shadow-summary-stats" aria-label="Shadow XI overview">
          <div><dt>Positions filled</dt><dd>${coveredRoles} / ${slots.length}</dd></div>
          <div><dt>${totalShadowTargets === 1 ? "Target" : "Targets"}</dt><dd>${totalShadowTargets}</dd></div>
        </dl>
        ${renderScoutingSquadBoardControls(state.shadowXi.formation, "data-scouting-formation", canEdit, deps.squadBoardView, deps)}
      </header>
      <div class="scouting-shadow-pitch scouting-my-team-pitch ${deps.escapeHtml(deps.getPitchFormationClass(state.shadowXi.formation))}" aria-label="Shadow eleven ${deps.escapeHtml(state.shadowXi.formation)}">
        ${depth ? "" : renderScoutingPitchLines()}
        ${slots
          .map(({ slot, records }) => {
            const pitchPosition = deps.getShadowSlotPitchPosition(slot, state.shadowXi.formation);
            const incumbents = current ? deps.normalizeMyTeamSlotPlayerIds(current[slot.id])
              .map((id) => deps.getMyTeamPlayerById(id, squad)?.name).filter(Boolean) : [];
            return `
              <article class="scouting-shadow-slot scouting-my-team-slot${records.length ? " is-filled" : ""}${selectedSlotId === slot.id ? " is-selected" : ""}" style="--x:${pitchPosition.x}%;--y:${pitchPosition.y}%;" data-shadow-slot-role="${deps.escapeHtml(slot.id)}" data-scouting-shadow-drop-slot="${deps.escapeHtml(slot.id)}">
                ${depth ? `
                <div class="scouting-my-team-slot-card">
                  <div class="scouting-squad-slot-header">
                  <button type="button" class="scouting-my-team-slot-head scouting-shadow-slot-head" data-scouting-board-focus="${deps.escapeHtml(slot.id)}" data-select-scouting-shadow-slot="${deps.escapeHtml(slot.id)}" aria-label="Find targets for ${deps.escapeHtml(slot.label)}">
                    <span class="scouting-my-team-slot-role">${deps.escapeHtml(slot.label)}</span>
                  </button>
                  <span class="scouting-shadow-depth-count">${renderScoutingSquadDepthCount(slot, records.length, "target", true, deps.escapeHtml)}</span>
                  </div>
                  ${current ? `<p class="scouting-incumbents" title="${deps.escapeHtml(incumbents.join(", "))}">My Team &middot; ${deps.escapeHtml(incumbents[0] || "Unassigned")}${incumbents.length > 1 ? " +" + (incumbents.length - 1) : ""}</p>` : ""}
                  <div class="scouting-my-team-slot-stack scouting-shadow-stack">
                    ${
                      records.length
                        ? records
                            .map((record) => {
                              const recordId = deps.getRecordId(record);
                              return `
                                <div class="scouting-my-team-slot-entry scouting-shadow-player-row" data-scouting-shadow-drop-slot="${deps.escapeHtml(slot.id)}" data-scouting-shadow-drop-before="${deps.escapeHtml(recordId)}">
                                  ${deps.renderPitchRecordCard(record, { slot })}
                                </div>
                              `;
                            })
                            .join("")
                        : `<button type="button" class="scouting-shadow-empty scouting-flow-link" data-select-scouting-shadow-slot="${deps.escapeHtml(slot.id)}" aria-label="Search for ${deps.escapeHtml(slot.label)}"><strong>Find target</strong></button>`
                    }
                  </div>
                </div>
                ` : renderShadowPitchSlot(slot, records, canEdit, deps)}
              </article>
            `;
          })
          .join("")}
      </div>
      ${renderScoutingShadowSidebar({ state, boards: shadowBoards, activeBoard: activeShadowBoard, slots, canEdit }, deps)}
    </section>
  `;
}

export function handleScoutingShadowXiClick(event, deps = {}) {
  const target = event.target;
  const selectSlotTrigger = target.closest("[data-select-scouting-shadow-slot]");
  if (selectSlotTrigger) {
    deps.selectShadowSlot(selectSlotTrigger.dataset.selectScoutingShadowSlot);
    return true;
  }
  const clearSlotTrigger = target.closest("[data-clear-scouting-shadow-slot-selection]");
  if (clearSlotTrigger) {
    deps.clearShadowSlotSelection();
    return true;
  }
  const removeRecordTrigger = target.closest("[data-remove-scouting-shadow-record]");
  if (removeRecordTrigger) {
    event.stopPropagation();
    deps.removeRecordFromShadow(
      removeRecordTrigger.dataset.removeScoutingShadowRecord,
      removeRecordTrigger.dataset.removeScoutingShadowSlot
    );
    return true;
  }
  const moveRecordTrigger = target.closest("[data-move-scouting-shadow-record]");
  if (moveRecordTrigger) {
    event.stopPropagation();
    deps.moveShadowRecord(
      moveRecordTrigger.dataset.scoutingShadowSlot,
      moveRecordTrigger.dataset.moveScoutingShadowRecord,
      moveRecordTrigger.dataset.scoutingShadowDirection
    );
    return true;
  }
  const addToShadowTrigger = target.closest("[data-add-scouting-record-to-shadow]");
  if (addToShadowTrigger) {
    event.stopPropagation();
    const slotSelect = deps.getWorkspaceRoot()?.querySelector("[data-scouting-profile-slot]");
    deps.addRecordToShadow(
      addToShadowTrigger.dataset.addScoutingRecordToShadow,
      addToShadowTrigger.dataset.scoutingShadowSlotId || slotSelect?.value
    );
    return true;
  }
  return false;
}

export function handleScoutingShadowXiInput(event, deps = {}) {
  const favoriteSearchInput = event.target.closest("[data-scouting-shadow-favorite-search]");
  if (!favoriteSearchInput) {
    return false;
  }
  deps.setShadowFavoriteSearchQuery(favoriteSearchInput.value.slice(0, 80));
  deps.renderActiveTabSurfaceOrWorkspace({ preserveFocus: true });
  return true;
}

export function handleScoutingShadowXiChange(event, deps = {}) {
  const target = event.target;
  const boardPicker = target.closest("[data-select-scouting-shadow-board]");
  if (boardPicker) {
    deps.setActiveShadowBoard(boardPicker.value);
    return true;
  }
  const boardVisibilityTrigger = target.closest("[data-scouting-shadow-board-visibility]");
  if (boardVisibilityTrigger) {
    deps.setShadowBoardVisibility(boardVisibilityTrigger.dataset.scoutingShadowBoardVisibility, boardVisibilityTrigger.value);
    return true;
  }
  const shadowTagTrigger = target.closest("[data-scouting-shadow-tag]");
  if (shadowTagTrigger) {
    deps.setShadowRecordMeta(shadowTagTrigger.dataset.scoutingShadowSlot, shadowTagTrigger.dataset.scoutingShadowTag, {
      tag: shadowTagTrigger.value,
    });
    return true;
  }
  const formationTrigger = target.closest("[data-scouting-formation]");
  if (formationTrigger) {
    deps.setShadowFormation(formationTrigger.value);
    return true;
  }
  return false;
}

export function handleScoutingShadowXiSubmit(event, deps = {}) {
  const placement = event.target.closest("[data-scouting-place-shadow-favorite]");
  if (placement) {
    event.preventDefault();
    const recordId = placement.dataset.scoutingPlaceShadowFavorite;
    const role = placement.elements.slot;
    if (!role.value || role.selectedOptions[0]?.disabled) return true;
    deps.addRecordToShadow(recordId, role.value);
    const row = Array.from(deps.getWorkspaceRoot()?.querySelectorAll("[data-scouting-drag-favorite-record]") || [])
      .find((element) => element.dataset.scoutingDragFavoriteRecord === recordId);
    (row?.querySelector("[data-scouting-shadow-place-for]") || row?.querySelector("[data-open-scouting-record]"))?.focus({ preventScroll: true });
    return true;
  }
  const form = event.target.closest("[data-create-scouting-shadow-board-form]");
  if (!form) {
    return false;
  }
  event.preventDefault();
  const name = deps.normalizeText(new FormData(form).get("name"), 100);
  if (name) {
    deps.createShadowBoard(name);
    deps.getWorkspaceRoot()?.querySelector("[data-select-scouting-shadow-board]")?.focus({ preventScroll: true });
  }
  return true;
}
