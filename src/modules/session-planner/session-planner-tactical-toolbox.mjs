import { isSessionPlannerTacticalPlacementTool } from "./session-planner-tactical-placement-helpers.mjs";
import { renderTacticalFootball, renderTacticalMiniGoal } from "./session-planner-tactical-symbols.mjs";

// Each row groups tools by the mark they make, in the same order as keyboard navigation.
const plannerGroups = [
  { id: "movement", label: "Movement", tools: ["pass", "run", "arrow", "dribble", "shot", "curve"] },
  { id: "draw", label: "Drawing", tools: [
    "line", "dashed-line", "measure",
    "zone", "dashed-zone", "ellipse",
    "freehand", "text", "remove",
  ] },
  { id: "players", label: "Players", tools: [
    "blue-player", "red-player", "neutral-player",
    "ball", "ball-pile", "coach",
  ] },
];

export function createPlannerToolGroups(groups, labels) {
  const planner = plannerGroups.map(({ tools, ...group }) => ({
    ...group, tools: tools.map(tool => [tool, labels.get(tool)]),
  }));
  return [...planner, ...groups.filter(group => group.id === "equipment")];
}

const art = {
  pass: '<circle cx="3" cy="19" r="2" fill="currentColor" stroke="none"/><path d="M7 16 21 5" stroke-dasharray="2.6 3.3"/><path d="M14 5h7l-1 7"/>',
  run: '<path d="M3 20Q3 6 21 6m-5-4 5 4-4 5"/>',
  arrow: '<path d="M4 20 20 4M12 4h8v8"/>',
  dribble: '<path d="M3 19c-2-5 8 0 6-5s8 0 6-5l5-5M14 4h6v6"/>',
  shot: '<path d="M3 18 15 6M6 21 18 9"/><path d="M12 4 21 3 20 12Z" fill="currentColor"/>',
  measure: '<path d="m3 16 5 5M16 3l5 5M5.5 18.5l13-13M10 14l-2-2m6-2-2-2"/>',
  line: '<path d="M6 17 18 7"/><circle cx="4.5" cy="18.5" r="1.8"/><circle cx="19.5" cy="5.5" r="1.8"/>',
  "dashed-line": '<path d="M3 19 21 5" stroke-dasharray="3.5 3"/>',
  curve: '<path d="M3 19C3 1 21 23 21 5"/>',
  zone: '<rect x="2" y="5" width="20" height="14" rx="2" fill="currentColor" fill-opacity=".15"/>',
  "dashed-zone": '<rect x="2" y="5" width="20" height="14" rx="2" stroke-dasharray="3 3"/>',
  ellipse: '<circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity=".09"/>',
  freehand: '<path d="M2 16C7 6 14-2 9 11S10 21 14 14s1 8 8-2"/>',
  text: '<path d="M4 8V5h16v3M12 5v15m-4 0h8"/>',
  remove: '<path d="M3 13 13 3q1-1 2 0l6 6q1 1 0 2l-9 9H9l-6-5q-1-1 0-2ZM7 9l9 8M12 20h9"/>',
  coach: '<circle cx="12" cy="6" r="3.5"/><path d="M5 21v-5q0-4 7-4t7 4v5M9 13l3 4 3-4"/>',
  cone: '<path d="M5 19 10.5 3h3L19 19Z" fill="#ff882c" stroke="#de630c"/><path d="M9 11h6" stroke="white" stroke-width="3"/><path d="M3 20h18" stroke-width="2.5"/>',
  "big-goal": '<path d="M1.5 19V5h21v14z"/><path d="M6 5v14m4-14v14m4-14v14m4-14v14M2 10h20M2 14h20" stroke-width="1" opacity=".6"/>',
  mannequin: '<circle cx="12" cy="4.5" r="2.5"/><path d="M7 20V12a5 5 0 0 1 10 0v8Z" fill="currentColor" fill-opacity=".12"/><path d="M4 21h16"/>',
  pole: '<path d="M12 3v16" stroke="#f59e0b" stroke-width="3"/><path d="M8 20h8M10 7h4"/>',
  gate: '<path d="M4 5v15M20 5v15M2 20h4m12 0h4M4 15h16M4 10h16"/>',
};

const players = { "blue-player": "#177eef", "red-player": "#ec414d", "neutral-player": "#f5b614" };

export function renderPlannerToolIcon(tool) {
  if (tool === "ball" || tool === "ball-pile") return renderTacticalFootball(tool === "ball-pile");
  if (tool === "mini-goal") return renderTacticalMiniGoal({ icon: true });
  const player = players[tool];
  const drawing = player
    ? `<circle cx="12" cy="12" r="10" fill="${player}" stroke="none"/><circle cx="12" cy="12" r="7" stroke="white" stroke-width="1.6"/>`
    : art[tool];
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${drawing}</svg>`;
}

function plannerToolHint(tool) {
  if (tool === "ball-pile") return "Double-click or tap for six";
  if (tool === "remove") return "Select an object to erase";
  if (tool === "freehand") return "Drag to draw freely";
  if (tool === "curve") return "Drag or pick three points";
  if (isSessionPlannerTacticalPlacementTool(tool)) return "Double-click or tap to place";
  return "Drag or pick two points";
}

export function renderTacticalTools({ groups, activeTool, showHints, renderIcon, escapeHtml }) {
  function button([tool, label]) {
    const selected = activeTool === tool;
    const title = showHints ? `${label} · ${plannerToolHint(tool)}` : label;
    return `<button type="button" class="session-tactical-tool-button${selected ? " is-active" : ""}"
        data-session-tactical-tool="${escapeHtml(tool)}" title="${escapeHtml(title)}"
        aria-label="${escapeHtml(label)}" aria-pressed="${selected}">
      <span class="session-tactical-tool-icon" aria-hidden="true">${renderIcon(tool)}</span>
      <span class="session-tactical-tool-label">${escapeHtml(label)}</span>
    </button>`;
  }

  return groups.map(({ id, label, tools }) => {
    const hint = showHints && tools.some(([tool]) => activeTool === tool)
      ? `<small>${plannerToolHint(activeTool)}</small>` : "";
    return `<div class="session-tacticalboard-tool-group" data-tool-group="${id}" role="group" aria-label="${escapeHtml(label)}">
      <span aria-hidden="true">${escapeHtml(label)}${hint}</span>
      <div class="session-tacticalboard-tool-row">${tools.map(button).join("")}</div>
    </div>`;
  }).join("");
}
