export function createSessionPlannerPlayerBoardBridge({
  buildSelectionAssistant, escapeHtml, formatPlayerWarningNames, getBridgeBestMatches, getBridgeSummary,
  getPlayerBoardWarnings, getPlayerProfileRoleOptions, getState,
}) {
  function renderSessionPlannerSquadBridgeStrip(boardPlayers = []) {
    const summary = getBridgeSummary(boardPlayers);
    if (!summary.totalCount) {
      return "";
    }
    return `
    <div class="session-squad-bridge-strip">
      <span>Squad Bridge</span>
      <strong>${summary.linkedCount}/${summary.totalCount} linked</strong>
      <small>${escapeHtml(`${summary.roleSummary || "No Squad role data yet"}${summary.temporaryCount ? ` / ${summary.temporaryCount} temporary` : ""}`)}</small>
    </div>
  `;
  }
  function renderSessionPlannerSquadBridgePanel(boardPlayers = []) {
    const summary = getBridgeSummary(boardPlayers);
    const topMatches = summary.linkedItems
      .map((item) => ({
        item,
        matches: getBridgeBestMatches(item.player, 2),
      }))
      .filter((entry) => entry.matches.length)
      .slice(0, 6);
    return `
    <section class="session-squad-bridge-panel" aria-label="Squad Bridge">
      <header>
        <div>
          <span>Squad Bridge</span>
          <strong>Read-only Player Profiles</strong>
        </div>
        <small>${summary.linkedCount}/${summary.totalCount} linked from Squad</small>
      </header>
      <div class="session-squad-bridge-metrics">
        <span><strong>${summary.linkedCount}</strong><small>Linked</small></span>
        <span><strong>${summary.roleDnaCount}</strong><small>Role DNA</small></span>
        <span><strong>${summary.temporaryCount}</strong><small>Temporary</small></span>
        <span><strong>${summary.totalCount - summary.linkedCount}</strong><small>Fallback</small></span>
      </div>
      <div class="session-squad-bridge-role-list">
        ${
            topMatches.length
              ? topMatches
                  .map(({ item, matches }) => `
<button type="button" data-session-squad-bridge-player="${escapeHtml(item.player.id)}">
<strong>${escapeHtml(item.player.name)}</strong>
<span>${matches.map((match) => `${match.role} ${match.score}%`).join(" / ")}</span>
</button>
`)
                  .join("")
              : `<span class="session-squad-bridge-empty">Squad profiles will appear here when players are linked.</span>`
          }
      </div>
    </section>
  `;
  }
  function renderSessionPlannerPlayerBoardSquadProfile(contract) {
    if (!contract) {
      return `
      <div class="session-player-board-profile-squad is-empty">
        <span>Squad Bridge</span>
        <p>No linked Squad profile yet. Session Planner is using the existing medical/player fallback.</p>
      </div>
    `;
    }
    const bestMatches = Object.entries(contract.roleFit || {})
      .filter(([role, score]) => getPlayerProfileRoleOptions().includes(role) && Number.isFinite(Number(score)))
      .sort((first, second) => Number(second[1]) - Number(first[1]))
      .slice(0, 4);
    const secondaryRoles = Array.isArray(contract.secondaryRoles) ? contract.secondaryRoles : [];
    return `
    <div class="session-player-board-profile-squad">
      <span>Squad Bridge</span>
      <div class="session-player-board-squad-roles">
        <strong>${escapeHtml(contract.primaryRole || "No primary role")}</strong>
        <small>${escapeHtml(secondaryRoles.length ? secondaryRoles.join(" / ") : "No secondary roles")}</small>
      </div>
      <div class="session-player-board-squad-fit">
        ${bestMatches
            .map(([role, score]) => `
<span>
<strong>${escapeHtml(role)}</strong>
<small>${Math.round(Number(score))}%</small>
</span>
`)
            .join("")}
      </div>
      <p>${escapeHtml(contract.idp?.primaryFocus || "No IDP focus set for this player.")}</p>
    </div>
  `;
  }
  function renderSessionPlannerSelectionAssistantPanel(block, boardPlayers = [], options = {}) {
    const assistant = buildSelectionAssistant(block, boardPlayers);
    if (!boardPlayers.length) {
      return "";
    }
    const withCloseButton = Boolean(options.withCloseButton);
    return `
    <section class="session-selection-assistant-panel" aria-label="Selection Assistant">
      <header>
        <div>
          <span>Selection Assistant</span>
          <strong>${escapeHtml(assistant.profile.label)}</strong>
          <small>${escapeHtml(assistant.profile.detail)}</small>
        </div>
        <div class="session-selection-assistant-actions">
          <button
            type="button"
            data-session-selection-assistant-apply
            ${assistant.suggestions.length ? "" : "disabled"}
          >Select ${assistant.suggestions.length}</button>
          ${
              withCloseButton
                ? `<button type="button" class="session-selection-assistant-close" data-session-selection-assistant-close>Close</button>`
                : ""
            }
        </div>
      </header>
      <div class="session-selection-assistant-coverage">
        ${assistant.selectedRoleCoverage
            .map((entry) => `
<span class="${entry.covered ? "is-covered" : "is-missing"}">
<strong>${escapeHtml(entry.role)}</strong>
<small>${entry.covered ? `${entry.score}%` : "gap"}</small>
</span>
`)
            .join("")}
      </div>
      <div class="session-selection-assistant-list">
        ${assistant.suggestions
            .slice(0, 8)
            .map((suggestion, index) => `
<button
type="button"
data-session-squad-bridge-player="${escapeHtml(suggestion.item.player.id)}"
>
<b>${index + 1}</b>
<span>
<strong>${escapeHtml(suggestion.item.player.name)}</strong>
<small>${escapeHtml(suggestion.reason)}</small>
</span>
<em>${suggestion.score}%</em>
</button>
`)
            .join("")}
      </div>
      ${
          assistant.missingRoles.length
            ? `<p class="session-selection-assistant-note">Coverage gaps: ${escapeHtml(assistant.missingRoles.map((entry) => entry.role).join(", "))}</p>`
            : `<p class="session-selection-assistant-note is-clear">Role coverage looks balanced for this block.</p>`
        }
    </section>
  `;
  }
  function renderSessionPlannerSelectionAssistantOverlay(block, boardPlayers = []) {
    if (!getState().assistantOpen || !boardPlayers.length) {
      return "";
    }
    return `
    <div class="session-selection-assistant-overlay" data-session-selection-assistant-overlay>
      <section class="session-selection-assistant-dialog" role="dialog" aria-modal="true" aria-label="Selection Assistant">
        ${renderSessionPlannerSquadBridgePanel(boardPlayers)}
        ${renderSessionPlannerSelectionAssistantPanel(block, boardPlayers, { withCloseButton: true })}
      </section>
    </div>
  `;
  }
  function renderSessionPlannerPlayerBoardWarnings(block, options = {}) {
    const warnings = getPlayerBoardWarnings(block, getState().selectedDate);
    if (!warnings.hasWarnings && options.compact) {
      return "";
    }
    const rows = [
      {
        key: "below",
        label: `Below ${warnings.rule.valueLabel}`,
        count: warnings.belowLimit.length,
        detail: formatPlayerWarningNames(warnings.belowLimit),
      },
      {
        key: "out",
        label: "0% unavailable",
        count: warnings.unavailable.length,
        detail: formatPlayerWarningNames(warnings.unavailable),
      },
      {
        key: "unset",
        label: "Not set",
        count: warnings.unconfirmed.length,
        detail: formatPlayerWarningNames(warnings.unconfirmed),
      },
    ].filter((row) => row.count > 0);
    if (!rows.length) {
      return `
      <div class="session-player-board-warnings is-clear">
        <strong>${escapeHtml(warnings.available.length)} match block rule</strong>
        <span>${escapeHtml(warnings.rule.label)} / ${escapeHtml(warnings.rule.valueLabel)}</span>
      </div>
    `;
    }
    return `
    <div class="session-player-board-warnings${options.compact ? " is-compact" : ""}">
      ${rows
          .map(
            (row) => {
              const summary = row.key === "out"
                ? `${row.count} ${row.count === 1 ? "Player out" : "Players out"}`
                : options.compact ? `${row.count} ${row.label.toLowerCase()}` : row.count;
              return `
<div class="session-player-board-warning-row is-${escapeHtml(row.key)}">
  <strong>${escapeHtml(summary)}</strong>
  ${options.compact ? "" : `<span>${escapeHtml(row.label)}</span>`}
  <small title="${escapeHtml(row.detail)}">${escapeHtml(row.detail)}</small>
</div>
`;
            }
          )
          .join("")}
    </div>
  `;
  }

  return {
    renderSessionPlannerPlayerBoardSquadProfile, renderSessionPlannerPlayerBoardWarnings,
    renderSessionPlannerSelectionAssistantOverlay, renderSessionPlannerSelectionAssistantPanel,
    renderSessionPlannerSquadBridgePanel, renderSessionPlannerSquadBridgeStrip,
  };
}
