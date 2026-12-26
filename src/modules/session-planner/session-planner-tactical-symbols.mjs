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
