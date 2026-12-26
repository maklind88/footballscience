const football = `
    <circle class="session-football-shell" cx="12" cy="12" r="10.5" />
    <path class="session-football-seams" d="M12 7.5V1.5M16.3 10.6l5.7-1.8M14.7 15.6l3.5 4.9M9.3 15.6l-3.5 4.9M7.7 10.6 2 8.8" />
    <path class="session-football-panel" d="m12 7.5 4.3 3.1-1.6 5H9.3l-1.6-5Z" />
`;

export function renderTacticalFootball(pile = false) {
  const art = pile
    ? [[12, 0], [0, 21], [24, 21]].map(([x, y]) => `<g transform="translate(${x} ${y})">${football}</g>`).join("")
    : football;
  return `<svg class="session-tactical-football" viewBox="0 0 ${pile ? "48 46" : "24 24"}" aria-hidden="true" focusable="false">${art}</svg>`;
}

export function renderTacticalGoalPhoto() {
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false" aria-hidden="true">
    <image href="assets/set-pieces/pitch-goal-reference.png" width="100" height="100" preserveAspectRatio="none"></image>
  </svg>`;
}

// The front feet sit at the lower edge so the mouth stays on the saved point
// in measured drills. Simple SVG paths also survive the board's chat export.
export function renderTacticalMiniGoal({ icon = false } = {}) {
  return `<svg viewBox="0 0 40 22" preserveAspectRatio="${icon ? "xMidYMid meet" : "none"}"
    aria-hidden="true" focusable="false">
    <g fill="none" stroke="currentColor" stroke-linejoin="round">
      <path d="M2 20 5 1.5H35L38 20 34 16H6Z" fill="#102331" fill-opacity=".16" stroke="none"/>
      <path d="M2 20 5 1.5H35L38 20 34 16H6Z" fill="white" fill-opacity=".24" stroke-width="1.4"/>
      <path d="M5 1.5 6 16M35 1.5 34 16M10 1.5V16M15 1.5V16M20 1.5V16M25 1.5V16M30 1.5V16
        M4.5 5H35.5M3.5 9H36.5M3 12.5H37M2 16H38" stroke-width="1" stroke-opacity=".58"/>
      <path d="M2 8 5 1.5H35L38 8Z" fill="white" fill-opacity=".32" stroke-width="1.2"/>
      <path d="M2 22V8H38V22" stroke-width="4"/>
      <path d="M2 20V8H38V20" stroke="white" stroke-width="1.7"/>
    </g>
  </svg>`;
}
