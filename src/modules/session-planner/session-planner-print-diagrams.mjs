import { getReadonlyTacticalView } from "./session-planner-readonly-playback-renderer.mjs";

export function createSessionPlannerPrintDiagrams({
  escapeHtml, getInitialLabelMap, getPlayerBoardCustomColor, getPlayerBoardPosition, getPlayerBoardSummary,
  getPlayerBoardTextColor, getPlayerBoardTone, getPlayerInitials, getReadablePlayerBoardPositions,
  getReadableSpacing, getState, renderExerciseVisual,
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
  function renderSessionPlannerPrintPlayerBoardMini(block) {
    const { boardPlayers, rule } = getPlayerBoardSummary(block);
    const labelMap = getInitialLabelMap(boardPlayers);
    const printPositions = getReadablePlayerBoardPositions(
      block,
      boardPlayers,
      getReadableSpacing(boardPlayers.length, "print")
    );
    return `
    <div class="session-print-player-board-mini${boardPlayers.length > 18 ? " is-dense" : ""}" aria-label="Player board snapshot">
      <span class="session-print-board-line session-print-board-line-half"></span>
      <span class="session-print-board-line session-print-board-line-box-left"></span>
      <span class="session-print-board-line session-print-board-line-box-right"></span>
      ${
          boardPlayers.length
            ? boardPlayers
                .map((item, index) => {
                  const position =
                    printPositions.get(item.player.id) ??
                    getPlayerBoardPosition(block, item, index, boardPlayers);
                  const color = getSessionPlannerPrintPlayerColor(item, block);
                  return `
<span
class="session-print-player-token${item.player.playerBoardCustom ? " is-custom-person" : ""}"
style="left: ${position.x}%; top: ${position.y}%; --session-print-player-color: ${escapeHtml(color)}; --session-print-player-text: ${escapeHtml(getPlayerBoardTextColor(color))};"
title="${escapeHtml(`${item.player.name} ${item.participation}%`)}"
>${escapeHtml(labelMap.get(item.player.id) ?? getPlayerInitials(item.player))}</span>
`;
                })
                .join("")
            : `<span class="session-print-board-empty">${escapeHtml(rule.valueLabel)}: no players</span>`
        }
    </div>
  `;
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
    getSessionPlannerPrintPlayerColor, renderSessionPlannerPrintPlayerBoardMini,
    renderSessionPlannerPrintVisual,
  };
}
