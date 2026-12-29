import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { renderTacticalPlaybackIcon } from "./session-planner-tactical-playback-renderer.mjs";
import { createSessionPlannerPlayerBoardBridge } from "./session-planner-player-board-bridge.mjs";
import { createSessionPlannerPlayerBoardProfiles } from "./session-planner-player-board-profiles.mjs";

function defaultNoop() {
  return "";
}

function defaultPlayerBoardState() {
  return {
    playerBoardOpen: false,
    selectedPlayerIds: [],
    formationInput: "",
    teamCount: 2,
    autoMode: "balanced",
    assistantOpen: false,
    customPersonEditor: null,
    selectedDate: "",
  };
}

function normalizeArray(value) {
  return Array.isArray(value) ? value : [];
}

function createOptionArrayGetter(value, fallback = []) {
  if (typeof value === "function") {
    return () => normalizeArray(value());
  }
  return () => normalizeArray(value).length ? normalizeArray(value) : fallback;
}

export function createSessionPlannerPlayerBoardRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const getState = typeof options.getState === "function" ? options.getState : defaultPlayerBoardState;
  const getPlayerProfileRoleOptions = createOptionArrayGetter(options.playerProfileRoleOptions, []);
  const getPositionGroups = createOptionArrayGetter(options.positionGroups, []);
  const getColorOptions = createOptionArrayGetter(options.colorOptions, []);
  const getAutoModeOptions = createOptionArrayGetter(options.autoModeOptions, []);
  const getMaxTeamCount = typeof options.maxTeamCount === "function"
    ? () => Number(options.maxTeamCount()) || Math.max(1, getColorOptions().length)
    : () => Number(options.maxTeamCount) || Math.max(1, getColorOptions().length);
  const getBridgeSummary = typeof options.getBridgeSummary === "function" ? options.getBridgeSummary : () => ({ linkedCount: 0, totalCount: 0, temporaryCount: 0, roleDnaCount: 0, roleSummary: "", linkedItems: [] });
  const getBridgeBestMatches = typeof options.getBridgeBestMatches === "function" ? options.getBridgeBestMatches : () => [];
  const getBridgeContract = typeof options.getBridgeContract === "function" ? options.getBridgeContract : () => null;
  const getBridgeRoleLabel = typeof options.getBridgeRoleLabel === "function" ? options.getBridgeRoleLabel : () => "";
  const buildSelectionAssistant = typeof options.buildSelectionAssistant === "function" ? options.buildSelectionAssistant : () => ({ profile: { label: "Selection Assistant", detail: "", roles: [] }, suggestions: [], selectedRoleCoverage: [], missingRoles: [] });
  const getPlayerBoardWarnings = typeof options.getPlayerBoardWarnings === "function" ? options.getPlayerBoardWarnings : () => ({ rule: { label: "Availability", valueLabel: "available" }, available: [], belowLimit: [], unavailable: [], unconfirmed: [], hasWarnings: false });
  const formatPlayerWarningNames = typeof options.formatPlayerWarningNames === "function" ? options.formatPlayerWarningNames : () => "No players";
  const getSelectedColorIds = typeof options.getSelectedColorIds === "function" ? options.getSelectedColorIds : () => [];
  const normalizeTeamCount = typeof options.normalizeTeamCount === "function" ? options.normalizeTeamCount : (value) => Number(value) || 1;
  const normalizeAutoMode = typeof options.normalizeAutoMode === "function" ? options.normalizeAutoMode : (value) => String(value || "balanced");
  const getPlayerBoardTextColor = typeof options.getPlayerBoardTextColor === "function" ? options.getPlayerBoardTextColor : () => "#1d1d1f";
  const getPlayerBoardSummary = typeof options.getPlayerBoardSummary === "function" ? options.getPlayerBoardSummary : () => ({ boardPlayers: [], rule: { label: "Availability", valueLabel: "available" }, temporaryBoardCount: 0, belowLimitCount: 0, hiddenZeroCount: 0, unconfirmedCount: 0 });
  const getPlayerRoleProfile = typeof options.getPlayerRoleProfile === "function" ? options.getPlayerRoleProfile : () => ({});
  const getInitialLabelMap = typeof options.getInitialLabelMap === "function" ? options.getInitialLabelMap : () => new Map();
  const getReadablePlayerBoardPositions = typeof options.getReadablePlayerBoardPositions === "function" ? options.getReadablePlayerBoardPositions : () => new Map();
  const getReadableSpacing = typeof options.getReadableSpacing === "function" ? options.getReadableSpacing : () => ({});
  const getPlayerBoardPosition = typeof options.getPlayerBoardPosition === "function" ? options.getPlayerBoardPosition : () => ({ x: 50, y: 50 });
  const getPlayerBoardTone = typeof options.getPlayerBoardTone === "function" ? options.getPlayerBoardTone : () => "full";
  const getPlayerBoardCustomColor = typeof options.getPlayerBoardCustomColor === "function" ? options.getPlayerBoardCustomColor : () => "";
  const getPlayerBoardColorStyle = typeof options.getPlayerBoardColorStyle === "function" ? options.getPlayerBoardColorStyle : () => "";
  const isTemporaryPlayer = typeof options.isTemporaryPlayer === "function" ? options.isTemporaryPlayer : () => false;
  const getRosterLabel = typeof options.getRosterLabel === "function" ? options.getRosterLabel : () => "Squad player";
  const getPlayerInitials = typeof options.getPlayerInitials === "function" ? options.getPlayerInitials : () => "?";
  const getPlayerBoardCustomPerson = typeof options.getPlayerBoardCustomPerson === "function" ? options.getPlayerBoardCustomPerson : () => null;
  const getSourceBlocks = typeof options.getSourceBlocks === "function" ? options.getSourceBlocks : () => [];
  const getSourceLabel = typeof options.getSourceLabel === "function" ? options.getSourceLabel : () => "Block";
  const getDataObject = typeof options.getDataObject === "function" ? options.getDataObject : (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const syncSelection = typeof options.syncSelection === "function" ? options.syncSelection : () => null;
  const normalizeActualParticipation = typeof options.normalizeActualParticipation === "function" ? options.normalizeActualParticipation : (value) => value;
  const medicalActualParticipationFallback = options.medicalActualParticipationFallback ?? "not-logged";
  const getRtpPhaseOption = typeof options.getRtpPhaseOption === "function" ? options.getRtpPhaseOption : () => ({ label: "Not set" });
  const getCoachComment = typeof options.getCoachComment === "function" ? options.getCoachComment : () => "";
  const formatDateLabel = typeof options.formatDateLabel === "function" ? options.formatDateLabel : (value) => String(value || "");
  const renderPlayerAvatar = typeof options.renderPlayerAvatar === "function" ? options.renderPlayerAvatar : defaultNoop;

  function renderSessionPlannerPlayerBoardLines() {
    return `
    <div class="session-player-board-lines" aria-hidden="true">
      <span></span>
      <span></span>
      <span></span>
    </div>
  `;
  }
  function renderSessionPlannerPlayerBoardPositionLabels() {
    return `
    <div class="session-player-board-position-labels" aria-hidden="true">
      ${getPositionGroups()
        .map(
          (group) => `
<span style="left: ${group.x}%;">
<strong>${escapeHtml(group.shortLabel)}</strong>
<small>${escapeHtml(group.label)}</small>
</span>
`
        )
        .join("")}
    </div>
  `;
  }
  function renderSessionPlannerPlayerBoardToken(item, index, block, total, labelMap, selectedPlayerIds = new Set(), boardPlayers = []) {
    const position = getPlayerBoardPosition(block, item, index, boardPlayers);
    const tone = getPlayerBoardTone(item.participation);
    const label = labelMap.get(item.player.id) ?? getPlayerInitials(item.player);
    const customColor = getPlayerBoardCustomColor(block, item.player.id);
    const colorStyle = getPlayerBoardColorStyle(customColor);
    const bridgeRole = getBridgeRoleLabel(item.player);
    const customRole = item.player.playerBoardCustom ? item.player.playerBoardRoleLabel || item.player.position || "" : "";
    const secondaryRole = bridgeRole || customRole;
    const bridgeTitle = bridgeRole ? ` · Squad role ${bridgeRole}` : "";
    const customTitle = item.player.playerBoardCustom ? " · Manual board person" : "";
    const temporaryTitle = isTemporaryPlayer(item.player) ? ` · ${getRosterLabel(item.player)}` : "";
    return `
    <button
      type="button"
      class="session-player-board-token is-${escapeHtml(tone)}${customColor ? " has-custom-color" : ""}${selectedPlayerIds.has(item.player.id) ? " is-selected" : ""}${isTemporaryPlayer(item.player) ? " is-temporary" : ""}${item.player.playerBoardCustom ? " is-custom-person" : ""}"
      data-session-player-board-token="${escapeHtml(item.player.id)}"
      data-session-player-board-token-kind="${item.player.playerBoardCustom ? "custom" : "roster"}"
      style="left: ${position.x}%; top: ${position.y}%; ${colorStyle}"
      title="${escapeHtml(`${item.player.name} · ${item.planningLabel || item.participation + "%"}${bridgeTitle}${temporaryTitle}${customTitle}`)}"
      aria-label="${escapeHtml(`${item.player.name}, ${item.planningLabel || item.participation + "% available"}${bridgeTitle}${temporaryTitle}${customTitle}`)}"
    >
      <strong>${escapeHtml(label)}</strong>
      ${secondaryRole ? `<span>${escapeHtml(secondaryRole)}</span>` : ""}
    </button>
  `;
  }
  function renderSessionPlannerPlayerBoardCopyTools(block) {
    const sourceBlocks = getSourceBlocks(block);
    const sourceOptions = sourceBlocks
      .map(({ block: sourceBlock, index }) => {
        const colors = Object.keys(getDataObject(sourceBlock.playerBoardColors)).length;
        const positions = Object.keys(getDataObject(sourceBlock.playerBoardPositions)).length;
        const detail = [colors ? `${colors} colours` : "", positions ? `${positions} positions` : ""].filter(Boolean).join(", ");
        return `<option value="${escapeHtml(sourceBlock.id)}">${escapeHtml(`${getSourceLabel(sourceBlock, index)}${detail ? ` (${detail})` : ""}`)}</option>`;
      })
      .join("");
    return `
      <form class="session-player-board-copy-tools" data-session-player-board-copy-form>
        <label>
          <span>Copy teams</span>
          <select data-session-player-board-copy-source aria-label="Copy teams from block" ${sourceBlocks.length ? "" : "disabled"}>
            ${sourceBlocks.length ? sourceOptions : `<option value="">No team setup yet</option>`}
          </select>
        </label>
        <button type="submit" class="session-player-board-tool-button is-copy" data-session-player-board-copy-teams ${sourceBlocks.length ? "" : "disabled"}>Copy</button>
	      </form>
	  `;
  }
  function renderSessionPlannerPlayerBoardAlignButton() {
    const selectedCount = getSelectedColorIds().length;
    return `
        <button
          type="button"
          class="session-player-board-tool-button is-tidy"
          data-session-player-board-tidy-selected
          title="Align selected players into a cleaner shape"
          aria-label="Smart align selected players"
          ${selectedCount > 1 ? "" : "disabled"}
        >
          Smart Align
        </button>
	  `;
  }
  function renderPlayerBoardTeams(playerCount, selectedCount) {
    const teamCount = normalizeTeamCount(getState().teamCount);
    const autoMode = normalizeAutoMode(getState().autoMode);
    const teamOptions = Array.from({ length: getMaxTeamCount() }, (_, index) => index + 1)
      .map((count) => `<option value="${count}"${count === teamCount ? " selected" : ""}>${count}</option>`)
      .join("");
    const autoModeOptions = getAutoModeOptions()
      .map((option) => `<option value="${escapeHtml(option.key)}"${option.key === autoMode ? " selected" : ""}>${escapeHtml(option.label)}</option>`)
      .join("");

    return `
    <section class="session-player-board-tool-group" aria-label="Teams">
      <h3>Teams</h3>
      <div class="session-player-board-tool-row">
        <form class="session-player-board-team-tools" data-session-player-board-auto-form>
          <select data-session-player-board-team-count aria-label="Number of teams" title="Number of teams">${teamOptions}</select>
          <select data-session-player-board-auto-mode aria-label="Auto select mode" title="Auto select mode">${autoModeOptions}</select>
          <button type="submit" class="session-player-board-tool-button is-auto" data-session-player-board-auto-select ${selectedCount || playerCount ? "" : "disabled"}>Auto Select</button>
        </form>
        <button type="button" class="session-player-board-tool-button is-assistant" data-session-selection-assistant-open ${playerCount ? "" : "disabled"}>Assistant</button>
      </div>
    </section>
  `;
  }

  function renderPlayerBoardFormation(selectedDisabled) {
    return `
    <section class="session-player-board-tool-group" aria-label="Formation">
      <h3>Formation</h3>
      <form class="session-player-board-formation-tools" data-session-player-board-formation-form>
        <input type="text" inputmode="numeric" autocomplete="off" value="${escapeHtml(getState().formationInput)}" placeholder="Set formation" aria-label="Set formation, for example 3-3-1" data-session-player-board-formation-input />
        <button type="submit" class="session-player-board-tool-button" data-session-player-board-apply-formation ${selectedDisabled}>Place</button>
        <button type="button" class="session-player-board-tool-button is-priority" data-session-player-board-prioritize ${selectedDisabled}>Prioritize</button>
      </form>
    </section>
  `;
  }

  function renderPlayerBoardColours(selectedDisabled) {
    const colourButtons = getColorOptions().map((option) => {
      const value = escapeHtml(option.value);
      const text = escapeHtml(getPlayerBoardTextColor(option.value));
      const label = escapeHtml(option.label);
      const accessibleLabel = escapeHtml(`Set selected players ${option.label}`);
      return `<button type="button" class="session-player-board-color-button" data-session-player-board-color="${value}" style="--session-player-board-color: ${value}; --session-player-board-text: ${text};" title="${label}" aria-label="${accessibleLabel}" ${selectedDisabled}></button>`;
    }).join("");
    return `
    <section class="session-player-board-tool-group" aria-label="Player board colours">
      <h3>Colour</h3>
      <div class="session-player-board-color-tools">
        ${colourButtons}
        <button type="button" class="session-player-board-tool-button" data-session-player-board-clear-colors ${selectedDisabled}>Clear</button>
      </div>
    </section>
  `;
  }

  function renderPlayerBoardAvailableCount(boardPlayers, block, { parenthesized = false } = {}) {
    const players = boardPlayers.filter((item) =>
      !item.player?.playerBoardCustom || getPlayerBoardCustomPerson(block, item.player.id)?.kind !== "staff"
    );
    const goalkeepers = players.filter((item) => getPlayerRoleProfile(item.player).roleKey === "goalkeeper").length;
    const outfield = players.length - goalkeepers;
    const count = `${outfield} + ${goalkeepers}`;
    return `<span class="session-player-board-available-count" aria-label="${outfield} outfield players + ${goalkeepers} goalkeepers available" title="Outfield players + goalkeepers">${parenthesized ? `(${count})` : count}</span>`;
  }

  function renderSessionPlannerPlayerBoard(block, { awardAction = "" } = {}) {
    const { boardPlayers, rule } = getPlayerBoardSummary(block);
    const labelMap = getInitialLabelMap(boardPlayers);
    const previewDensityClass =
      boardPlayers.length > 28 ? " is-ultra-dense" : boardPlayers.length > 18 ? " is-dense" : "";
    const previewPositions = getReadablePlayerBoardPositions(
      block,
      boardPlayers,
      getReadableSpacing(boardPlayers.length, "preview")
    );
    return `
    <section class="session-tool-panel session-player-board-panel" aria-labelledby="sessionPlayerBoardPanelTitle">
      <header class="session-player-board-panel-heading">
        <div class="session-player-board-panel-identity">
          <h3 class="session-tool-panel-head" id="sessionPlayerBoardPanelTitle">Player Board</h3>
          <div class="session-player-board-meta">
            <span class="session-player-board-block-context">${escapeHtml(rule.label)} ${renderPlayerBoardAvailableCount(boardPlayers, block, { parenthesized: true })}</span>
          </div>
        </div>
        ${awardAction}
      </header>
      <button type="button" class="session-player-board-launch" data-session-open-player-board aria-label="Open Player Board">
        <span class="session-player-board-preview${previewDensityClass}" aria-hidden="true">
          ${renderSessionPlannerPlayerBoardLines()}
          ${renderSessionPlannerPlayerBoardPositionLabels()}
          ${
            boardPlayers.length
              ? boardPlayers
                  .map((item, index) => {
                    const position =
                      previewPositions.get(item.player.id) ??
                      getPlayerBoardPosition(block, item, index, boardPlayers);
                    const tone = getPlayerBoardTone(item.participation);
                    const customColor = getPlayerBoardCustomColor(block, item.player.id);
                    const colorStyle = getPlayerBoardColorStyle(customColor);
                    return `
<span
class="session-player-board-preview-token is-${escapeHtml(tone)}${customColor ? " has-custom-color" : ""}${isTemporaryPlayer(item.player) ? " is-temporary" : ""}${item.player.playerBoardCustom ? " is-custom-person" : ""}"
style="left: ${position.x}%; top: ${position.y}%; ${colorStyle}"
>${escapeHtml(labelMap.get(item.player.id) ?? getPlayerInitials(item.player))}</span>
`;
                  })
                  .join("")
              : `<span class="session-player-board-preview-empty">No players</span>`
          }
        </span>
        <span class="session-player-board-preview-action">Open board</span>
      </button>
      ${renderSessionPlannerPlayerBoardWarnings(block, { compact: true })}
    </section>
  `;
  }
  function renderSessionPlannerPlayerBoardCustomPersonEditor(block) {
    const editor = getState().customPersonEditor;
    if (!editor) {
      return "";
    }
    const person = editor.personId ? getPlayerBoardCustomPerson(block, editor.personId) : null;
    const isEdit = Boolean(person);
    const title = isEdit ? "Edit manual person" : "Add player or staff";
    const name = person?.name || "";
    const role = person?.role || "";
    const kind = person?.kind === "staff" ? "staff" : "player";
    return `
      <form
        class="session-player-board-person-editor"
        data-session-player-board-person-editor
        data-session-player-board-person-form
        style="position:absolute;right:.9rem;top:.9rem;z-index:16;width:min(18rem,calc(100% - 1.8rem));display:grid;gap:.48rem;padding:.72rem;border-radius:16px;background:rgba(255,255,255,.96);border:1px solid rgba(29,29,31,.16);box-shadow:0 18px 44px rgba(0,0,0,.16);"
      >
        <header style="display:flex;align-items:center;justify-content:space-between;gap:.55rem;">
          <strong style="font-size:.86rem;line-height:1.05;">${escapeHtml(title)}</strong>
          <button type="button" class="session-player-board-tool-button" data-session-player-board-person-cancel style="min-height:1.85rem;padding:0 .6rem;">Close</button>
        </header>
        <label style="display:grid;gap:.18rem;color:#6e6e73;font-size:.62rem;font-weight:900;letter-spacing:.04em;text-transform:uppercase;">
          Name
          <input name="name" value="${escapeHtml(name)}" autocomplete="off" placeholder="Name" style="min-height:2.15rem;border:1px solid rgba(29,29,31,.18);border-radius:10px;padding:0 .62rem;color:#1d1d1f;background:#fff;font:inherit;font-size:.82rem;font-weight:800;text-transform:none;letter-spacing:0;" />
        </label>
        <label style="display:grid;gap:.18rem;color:#6e6e73;font-size:.62rem;font-weight:900;letter-spacing:.04em;text-transform:uppercase;">
          Role / note
          <input name="role" value="${escapeHtml(role)}" autocomplete="off" placeholder="Coach, Staff, GK, CB..." style="min-height:2.15rem;border:1px solid rgba(29,29,31,.18);border-radius:10px;padding:0 .62rem;color:#1d1d1f;background:#fff;font:inherit;font-size:.82rem;font-weight:800;text-transform:none;letter-spacing:0;" />
        </label>
        <label style="display:grid;gap:.18rem;color:#6e6e73;font-size:.62rem;font-weight:900;letter-spacing:.04em;text-transform:uppercase;">
          Type
          <select name="kind" style="min-height:2.15rem;border:1px solid rgba(29,29,31,.18);border-radius:10px;padding:0 .62rem;color:#1d1d1f;background:#fff;font:inherit;font-size:.82rem;font-weight:800;text-transform:none;letter-spacing:0;">
            <option value="player"${kind === "player" ? " selected" : ""}>Player</option>
            <option value="staff"${kind === "staff" ? " selected" : ""}>Staff / leader</option>
          </select>
        </label>
        <div style="display:flex;align-items:center;gap:.4rem;">
          <button type="submit" class="session-player-board-tool-button is-copy" style="flex:1 1 auto;min-height:2.15rem;">${isEdit ? "Save" : "Add"}</button>
          ${
            isEdit
              ? `<button type="button" class="session-player-board-tool-button" data-session-player-board-person-remove="${escapeHtml(person.id)}" style="min-height:2.15rem;color:#d92d20;background:#fde7e7;">Remove</button>`
              : ""
          }
        </div>
      </form>
  `;
  }
  function renderSessionPlannerPlayerBoardOverlay(block, { awardAction = "" } = {}) {
    if (!getState().playerBoardOpen || !block) {
      return "";
    }
    const { boardPlayers, rule } = getPlayerBoardSummary(block);
    const selectedItem = syncSelection(block);
    const labelMap = getInitialLabelMap(boardPlayers);
    const selectedIds = new Set(getState().selectedPlayerIds);
    const selectedCount = getSelectedColorIds().length;
    const selectedDisabled = selectedCount ? "" : "disabled";
    return `
    <div class="session-library-overlay session-player-board-overlay" data-session-player-board-overlay>
      <section class="session-library-modal session-player-board-modal" role="dialog" aria-modal="true" aria-label="Player Board" tabindex="-1">
        <header class="session-library-modal-head">
          <div class="session-player-board-modal-title">
            <span>Player Board</span>
            <h2>${escapeHtml(block.title || block.label || "Exercise players")}</h2>
            <div class="session-player-board-modal-count">
              <span>${escapeHtml(rule.label)}</span>
              <span title="Availability threshold">${escapeHtml(rule.valueLabel)}</span>
              ${renderPlayerBoardAvailableCount(boardPlayers, block)}
            </div>
          </div>
          <div class="session-player-board-header-buttons">
            ${awardAction}
            <button type="button" class="session-library-close-button" data-session-close-player-board aria-label="Close Player Board">Close</button>
          </div>
        </header>
        <div class="session-player-board-modal-layout">
          <div class="session-player-board-boardbar">
            <div class="session-player-board-boardbar-left">
              <small data-session-player-board-selected-count aria-live="polite">${selectedIds.size} selected</small>
              ${renderSessionPlannerPlayerBoardAlignButton()}
              <div class="session-player-board-history" role="group" aria-label="Board history">
                <button type="button" class="session-player-board-tool-button" data-session-undo-board="player"
                  aria-label="Undo" title="Undo" ${boardPlayers.length ? "" : "disabled"}>
                  ${renderTacticalPlaybackIcon("undo")}
                </button>
                <button type="button" class="session-player-board-tool-button" data-session-redo-board="player"
                  aria-label="Redo" title="Redo" ${boardPlayers.length ? "" : "disabled"}>
                  ${renderTacticalPlaybackIcon("redo")}
                </button>
                <button type="button" class="session-player-board-tool-button" data-session-player-board-reset-positions
                  aria-label="Reset player board" title="Reset player board" ${boardPlayers.length ? "" : "disabled"}>
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M3 12a9 9 0 1 1 3 6.7M3 5v7h7" />
                  </svg>
                </button>
              </div>
            </div>
            ${renderPlayerBoardTeams(boardPlayers.length, selectedCount)}
            <div class="session-player-board-boardbar-actions">
              ${renderSessionPlannerPlayerBoardCopyTools(block)}
            </div>
          </div>
          <div class="session-player-board${boardPlayers.length > 18 ? " is-dense" : ""}" data-session-player-board>
            ${renderSessionPlannerPlayerBoardLines()}
            ${renderSessionPlannerPlayerBoardPositionLabels()}
            <div class="session-player-board-selection-box" data-session-player-board-selection-box></div>
            ${
              boardPlayers.length
                ? boardPlayers
                    .map((item, index) =>
                      renderSessionPlannerPlayerBoardToken(
                        item, index, block, boardPlayers.length, labelMap, selectedIds, boardPlayers
                      )
                    )
                    .join("")
                : `<div class="session-player-board-empty">
                    <strong>No players available for this block</strong>
                    <p>Check who meets this block’s ${escapeHtml(rule.valueLabel)} availability threshold.</p>
                  </div>`
            }
            ${renderSessionPlannerPlayerBoardCustomPersonEditor(block)}
          </div>
          <footer class="session-player-board-footer-controls">
            ${renderPlayerBoardFormation(selectedDisabled)}
            ${renderPlayerBoardColours(selectedDisabled)}
          </footer>
        </div>
        ${renderSessionPlannerSelectionAssistantOverlay(block, boardPlayers)}
        ${renderSessionPlannerPlayerBoardProfileOverlay(selectedItem, block, rule, boardPlayers.length)}
      </section>
    </div>
  `;
  }

  const {
    renderSessionPlannerPlayerBoardSquadProfile, renderSessionPlannerPlayerBoardWarnings,
    renderSessionPlannerSelectionAssistantOverlay, renderSessionPlannerSelectionAssistantPanel,
    renderSessionPlannerSquadBridgePanel, renderSessionPlannerSquadBridgeStrip,
  } = createSessionPlannerPlayerBoardBridge({
    buildSelectionAssistant, escapeHtml, formatPlayerWarningNames, getBridgeBestMatches, getBridgeSummary,
    getPlayerBoardWarnings, getPlayerProfileRoleOptions, getState,
  });
  const {
    renderSessionPlannerPlayerBoardProfile, renderSessionPlannerPlayerBoardProfileOverlay,
  } = createSessionPlannerPlayerBoardProfiles({
    escapeHtml, formatDateLabel, getBridgeContract, getBridgeRoleLabel, getCoachComment,
    getPlayerProfileRoleOptions, getRosterLabel, getRtpPhaseOption, getState, isTemporaryPlayer,
    medicalActualParticipationFallback, normalizeActualParticipation, renderPlayerAvatar,
    renderSessionPlannerPlayerBoardSquadProfile,
  });

  return {
    renderSquadBridgeStrip: renderSessionPlannerSquadBridgeStrip,
    renderSquadBridgePanel: renderSessionPlannerSquadBridgePanel,
    renderPlayerBoardSquadProfile: renderSessionPlannerPlayerBoardSquadProfile,
    renderSelectionAssistantPanel: renderSessionPlannerSelectionAssistantPanel,
    renderSelectionAssistantOverlay: renderSessionPlannerSelectionAssistantOverlay,
    renderPlayerBoardWarnings: renderSessionPlannerPlayerBoardWarnings,
    renderPlayerBoardLines: renderSessionPlannerPlayerBoardLines,
    renderPlayerBoardPositionLabels: renderSessionPlannerPlayerBoardPositionLabels,
    renderPlayerBoardToken: renderSessionPlannerPlayerBoardToken,
    renderPlayerBoardProfile: renderSessionPlannerPlayerBoardProfile,
    renderPlayerBoardProfileOverlay: renderSessionPlannerPlayerBoardProfileOverlay,
    renderPlayerBoardCopyTools: renderSessionPlannerPlayerBoardCopyTools,
    renderPlayerBoard: renderSessionPlannerPlayerBoard,
    renderPlayerBoardCustomPersonEditor: renderSessionPlannerPlayerBoardCustomPersonEditor,
    renderPlayerBoardOverlay: renderSessionPlannerPlayerBoardOverlay,
  };
}
