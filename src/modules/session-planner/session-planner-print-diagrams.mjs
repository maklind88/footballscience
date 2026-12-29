import { sessionPlannerPlayerBoardColorOptions } from "./session-planner-options.mjs";
import { getTwoTeam433Position } from "./session-planner-player-board-formation-layout-helpers.mjs";
import { getReadonlyTacticalView } from "./session-planner-readonly-playback-renderer.mjs";

export function createSessionPlannerPrintDiagrams({
  escapeHtml, getInitialLabelMap, getPlayerBoardCustomColor, getPlayerBoardPosition, getPlayerBoardSummary,
  getPlayerBoardTextColor, getPlayerBoardTone, getPlayerInitials, getBridgeRoleLabel,
  getState, renderExerciseVisual,
}) {
  function getSessionPlannerPrintPlayerColor(item, block) {
    const customColor = getPlayerBoardCustomColor(block, item.player.id);
    if (customColor) {
      return customColor;
    }
    const colors = {
      low: "#f97316",
      rehab: "#f59e0b",
      controlled: "#0ea5e9",
      modified: "#7c3aed",
      full: "#16a34a",
    };
    return colors[getPlayerBoardTone(item.participation)] ?? colors.full;
  }
  function getBoardSnapshot(block) {
    const { boardPlayers } = getPlayerBoardSummary(block);
    if (!boardPlayers.length) return { markup: "", format: "" };
    const labels = getInitialLabelMap(boardPlayers);
    const tokens = boardPlayers.map((item, index) => {
      const { player } = item;
      const role = getBridgeRoleLabel(player) || (player.playerBoardCustom ? player.playerBoardRoleLabel || player.position : "");
      return {
        ...getPlayerBoardPosition(block, item, index, boardPlayers),
        label: labels.get(player.id) ?? getPlayerInitials(player),
        role: role || "",
        title: `${player.name} ${item.planningLabel || item.participation + "%"}`,
        color: getSessionPlannerPrintPlayerColor(item, block),
        team: getPlayerBoardCustomColor(block, player.id),
        custom: player.playerBoardCustom,
      };
    });
    const edge = tokens.some(t => t.x < 3 || t.x > 97 || t.y < 4 || t.y > 96);
    const teams = groupedTeams(tokens);
    const split = teams.length === 2 && tokens.every(t => t.team && !t.custom) &&
      teams[0].every(t => t.x <= 45) && teams[1].every(t => t.x >= 55);
    // Keep the editor's single coordinate space, including substitutes. Only
    // separate the pitch backgrounds when the centre gutter is clear.
    const fields = split ? teams.map(team =>
      `<i style="--side:${escapeHtml(team[0].color)}"></i>`).join("") : "";
    const format = split && teams.every(team => team.length === 11) ? "11v11" : "";
    const markup = `<div class="sheet-lineup${edge ? " is-edge" : ""}${split ? " is-split" : ""}">
      ${renderTeamKey(teams, escapeHtml)}
      <div class="session-print-player-board-mini" aria-label="Player board snapshot">
        <span class="sheet-field-lines" aria-hidden="true">${fields}</span>
        ${tokens.map(token => {
          const { x, y, color, custom, label, role, title } = token;
          const textColor = getPlayerBoardTextColor(color);
          const { width, height } = tokenSpace(token, tokens);
          const anchor = height < 10 ? stackLabelSide(token, tokens) : "";
          return `<span class="session-print-player-token${custom ? " is-custom-person" : ""}${height < 10 ? " is-stack" : ""}${anchor}${textColor === "#ffffff" ? " light-ink" : ""}"
            style="left: ${x}%; top: ${y}%; --chip-w:${width}cqw; --chip-h:${height}cqh; --session-print-player-color: ${escapeHtml(color)}; --session-print-player-text: ${escapeHtml(textColor)};"
            title="${escapeHtml(title)}"><span class="sheet-label"><b>${escapeHtml(label)}</b>${role ? `<small>${escapeHtml(role)}</small>` : ""}</span></span>`;
        }).join("")}
      </div>
    </div>`;
    return { markup, format };
  }

  function renderSessionPlannerPrintPlayerBoardMini(block) {
    return getBoardSnapshot(block).markup;
  }

  function renderSessionPlannerPrintVisual(block, options = {}) {
    if (!getState().printSections.visuals) {
      return "";
    }
    const classes = ["session-print-visual"];
    if (options.landscape) {
      classes.push("is-landscape");
    }
    const visual = renderExerciseVisual(getReadonlyTacticalView(block), {
      printRotated: Boolean(options.landscape),
    });
    return `
    <div class="${classes.join(" ")}">
      ${
          options.landscape
            ? `<div class="session-print-visual-rotated-frame">${visual}</div>`
            : visual
        }
    </div>
  `;
  }

  return {
    getBoardSnapshot, getSessionPlannerPrintPlayerColor, renderSessionPlannerPrintPlayerBoardMini,
    renderSessionPlannerPrintVisual,
  };
}

// Keep the editor's coordinate system. Tight pairs share the available space
// by shrinking their labels on the better separated axis, never by moving.
function tokenSpace(token, tokens) {
  let width = Math.min(8.6, Math.max(6, 2 * Math.min(token.x, 100 - token.x)));
  let height = Math.min(16, Math.max(8, 2 * Math.min(token.y, 100 - token.y)));
  for (const other of tokens) {
    if (token === other) continue;
    const dx = Math.abs(token.x - other.x);
    const dy = Math.abs(token.y - other.y);
    if (dx >= 9 || dy >= 17) continue;
    if (dx / 9 > dy / 17) width = Math.min(width, dx * .94);
    else height = Math.min(height, dy * .94);
  }
  return { width: Math.max(2, width), height: Math.max(2, height) };
}

// On short print rows, leave a pinpoint at each coordinate and extend the
// labels of a close pair in opposite directions, only where space is free.
function stackLabelSide(token, tokens) {
  const near = tokens.filter(t => t !== token && Math.abs(t.y - token.y) < 14);
  const pair = near.filter(t => Math.abs(t.x - token.x) < 2 && Math.abs(t.y - token.y) < 10);
  if (pair.length !== 1 || token.y < 6 || token.y > 94) return "";
  const left = token.y < pair[0].y;
  if ((left ? token.x : 100 - token.x) < 9) return "";
  const crowded = near.some(t => t !== pair[0] && Math.abs(t.x - token.x) < 15 && (left ? t.x <= token.x : t.x >= token.x));
  return crowded ? "" : left ? " label-left" : " label-right";
}

// Formation input belongs to the open editor, not to the saved block. Only
// label a known shape if all its starting spots are present in this snapshot.
function formationLabel(team, teamIndex) {
  const slots = ["gk", "lb", "lcb", "rcb", "rb", "l8", "6", "r8", "lw", "st", "rw"];
  const matches433 = slots.every(key => {
    const point = getTwoTeam433Position({ positionKeys: [key], teamIndex });
    return team.some(({ x, y }) => x === point.x && y === point.y);
  });
  if (matches433) return "4-3-3";

  // A smaller team can have its own shape. Only count distinct, level
  // lines in front of one isolated goalkeeper. Stacked reserves are not lines.
  if (team.length > 11 || team.some(t => t.custom)) return "";
  const keepers = team.filter(t => t.role === "GK");
  if (keepers.length !== 1) return "";
  const lines = new Map();
  for (const player of team) {
    if (player === keepers[0]) continue;
    lines.set(player.y, (lines.get(player.y) || 0) + 1);
  }
  if (lines.size < 2 || lines.size > 5) return "";
  const heights = [...lines.keys()].sort((a, b) => b - a);
  if (heights.some((y, i) => (i ? heights[i - 1] : keepers[0].y) - y < 8)) return "";
  return heights.map(y => lines.get(y)).join("-");
}

function groupedTeams(tokens) {
  const groups = new Map();
  for (const token of tokens) {
    if (!token.team) continue;
    if (!groups.has(token.team)) groups.set(token.team, []);
    groups.get(token.team).push(token);
  }
  return [...groups.values()].sort((a, b) => Math.min(...a.map(t => t.x)) - Math.min(...b.map(t => t.x)));
}

function renderTeamKey(teams, escape) {
  if (!teams.length) return "";
  return `<div class="sheet-teams">${teams.map((team, i) => {
    const color = team[0].team.toLowerCase();
    const name = sessionPlannerPlayerBoardColorOptions.find(opt => opt.value === color)?.label || `Team ${i+1}`;
    const formation = teams.length === 2 ? formationLabel(team, i) : "";
    return `<div><svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M7 1Q10 5 13 1L19 4 17 10 15 9V19H5V9L3 10 1 4Z" fill="${escape(color)}" stroke="currentColor" stroke-width=".45"/>
    </svg>${escape(name)} · ${team.length}<b>${formation}</b></div>`;
  }).join("")}</div>`;
}
