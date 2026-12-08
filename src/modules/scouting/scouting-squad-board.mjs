export function renderScoutingSquadBoardControls(formation, attribute, canEdit, mode, deps) {
  const depth = mode === "depth";
  return `
    <div class="scouting-squad-board-controls">
      <div class="scouting-squad-board-switch" role="group" aria-label="Board view">
        <button type="button" data-scouting-board-view="pitch" aria-pressed="${!depth}">Pitch</button>
        <button type="button" data-scouting-board-view="depth" aria-pressed="${depth}">Depth</button>
      </div>
      ${deps.renderPitchFormationToolbar(formation, attribute, canEdit)}
    </div>
  `;
}

export function renderScoutingSquadDepthCount(slot, count, noun, depth, escapeHtml) {
  if (depth || count < 2) return `<small>${count} ${count === 1 ? noun : `${noun}s`}</small>`;
  return `<button type="button" class="scouting-slot-depth-count" data-scouting-board-view="depth" data-scouting-board-role="${escapeHtml(slot.id)}" aria-label="${escapeHtml(`${slot.label}: ${count} ${noun}s, show depth`)}">${count}</button>`;
}
