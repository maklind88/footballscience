export function renderScoutingPitchLines() {
  // Only stretch the penalty areas. Circles, corner arcs and line weights stay true at any ratio.
  return `<svg class="scouting-field" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35">
    <rect width="100%" height="100%"/>
    <line x2="100%" y1="50%" y2="50%"/>
    <circle cx="50%" cy="50%" class="scouting-centre-circle"/>
    <circle cx="50%" cy="50%" r="2.5" fill="currentColor" stroke="none"/>
    ${["home", "away"].map((end) => `<g class="scouting-field-${end}">
      <svg width="100%" height="100%" overflow="visible">
        <path d="M0 12A12 12 0 0 0 12 0"/>
        <path class="scouting-right-corner" d="M0 12A12 12 0 0 0 12 0"/>
        <rect x="46%" y="-7" width="8%" height="7" fill="#ffffff12"/>
        <svg x="30%" width="40%" height="21%" viewBox="0 0 360 100" preserveAspectRatio="none" overflow="visible">
          <path vector-effect="non-scaling-stroke" d="M0 0V78H360V0M98 0V26H262V0M136 78Q180 119 224 78"/>
        </svg>
        <circle cx="50%" cy="11%" r="2.2" fill="currentColor" stroke="none"/>
      </svg>
    </g>`).join("")}
  </svg>`;
}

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
  const label = escapeHtml(`${slot.label}: ${count} ${noun}s, show depth`);
  return `<button type="button" class="scouting-slot-depth-count" data-scouting-board-view="depth" data-scouting-board-role="${escapeHtml(slot.id)}" title="${label}" aria-label="${label}">${count}</button>`;
}
