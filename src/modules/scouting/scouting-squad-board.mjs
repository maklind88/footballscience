export function renderScoutingPitchLines() {
  return `<svg class="scouting-field" viewBox="0 0 900 480" preserveAspectRatio="none" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
    <path stroke-opacity=".045" stroke-width="80" d="M90 0v480M250 0v480M410 0v480M570 0v480M730 0v480M890 0v480"/>
    <path d="M21 17H879V463H21ZM21 240H879M275 17v76h350V17M367 17v31h166V17M275 463v-76h350v76M367 463v-31h166v31"/>
    <path d="M410 93Q450 131 490 93M410 387Q450 349 490 387M413 17V8h74v9M413 463v9h74v-9"/>
    <path d="M21 30q13 0 13-13M866 17q0 13 13 13M21 450q13 0 13 13M866 463q0-13 13-13"/>
    <circle cx="450" cy="240" r="58"/>
    <g fill="currentColor"><circle cx="450" cy="240" r="2"/><circle cx="450" cy="67" r="2"/><circle cx="450" cy="413" r="2"/></g>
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
