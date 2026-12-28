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

// Clip the ground shadow at the feet of the original photo. The front
// frame is a separate layer so it can turn white without tinting the net.
const goalNet = "assets/set-pieces/pitch-goal-reference.png";
export const sessionGoalNet = `
  <image href="${goalNet}" width="100" height="100" preserveAspectRatio="none"
    style="filter:grayscale(1) brightness(.2);clip-path:polygon(0 0,100% 0,100% 46%,88.4% 51%,87.5% 88%,85.7% 88%,82.1% 71.25%,17.55% 71.25%,14.45% 88%,12.85% 88%,11.9% 51%,0 41%)"/>`;
const whitePosts = `
  <path class="session-goal-posts" fill="#fff" stroke="#34393c" stroke-width=".23" stroke-linejoin="round"
    d="M12 44.6H88.5L87.5 86.4Q86.6 89 85.7 86.4L86.65 47.5H13.85L14.65 86.4Q13.75 89 12.85 86.4Z"/>`;

export function renderTacticalGoalPhoto(plannerToolbox) {
  const reference = `<image href="${goalNet}" width="100" height="100" preserveAspectRatio="none"/>`;
  return `<svg class="${plannerToolbox ? "session-goal-frame" : "session-goal-reference"}" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false" aria-hidden="true">
    ${plannerToolbox ? sessionGoalNet + whitePosts : reference}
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
