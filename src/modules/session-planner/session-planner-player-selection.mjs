export function createSessionPlannerPlayerSelection({
  deps, getSessionPlannerPlayerBoardPlayers, getSessionPlannerPlayerBoardPosition,
  getSessionPlannerPlayerBoardReadableSpacing, getSessionPlannerSelectedBlock, getTidiedPlayerBoardPositions,
  goalkeeperSelection, local, preselectSessionPlannerGoalkeepers, renderSessionPlannerWorkspace,
}) {
  const {
    buildSessionPlannerSelectionAssistant, canEditSessionPlanner, clamp, markSessionPlannerBlockFieldsUpdated,
    normalizeTacticalColor, showSessionPlannerToast, syncSessionPlannerBoardHistoryBaseline, ui,
    writeSessionPlannerState,
  } = deps;

  function setSessionPlannerPlayerBoardOpen(isOpen) {
    local.sessionPlannerPlayerBoardOpen = Boolean(isOpen);
    local.sessionPlannerPlayerBoardAssistantOpen = false;
    local.sessionPlannerPlayerBoardCustomPersonEditor = null;
    if (local.sessionPlannerPlayerBoardOpen) {
      local.sessionPlannerAddMenuOpen = false;
      local.sessionPlannerLibraryOpen = false;
      local.sessionPlannerVisualPreviewOpen = false;
      local.sessionPlannerTacticalboardOpen = false;
      local.sessionPlannerPrintOverlayOpen = false;
      const block = getSessionPlannerSelectedBlock();
      preselectSessionPlannerGoalkeepers(block);
      syncSessionPlannerPlayerBoardSelection(block);
      syncSessionPlannerBoardHistoryBaseline("player", block);
    } else {
      local.sessionPlannerPlayerBoardDragState = null;
      local.sessionPlannerPlayerBoardSelectionState = null;
      local.sessionPlannerPlayerBoardSelectedPlayerId = "";
      local.sessionPlannerPlayerBoardSelectedPlayerIds = [];
    }
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function openSessionPlannerPlayerBoardProfile(playerId) {
    if (!playerId) {
      return;
    }
    const isVisiblePlayer = getSessionPlannerPlayerBoardPlayers().some((item) => item.player.id === playerId);
    if (!isVisiblePlayer) {
      return;
    }
    local.sessionPlannerPlayerBoardSelectedPlayerId = playerId;
    local.sessionPlannerPlayerBoardAssistantOpen = false;
    local.sessionPlannerPlayerBoardCustomPersonEditor = null;
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function closeSessionPlannerPlayerBoardProfile() {
    local.sessionPlannerPlayerBoardSelectedPlayerId = "";
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function getSessionPlannerPlayerBoardVisiblePlayerIds(block = getSessionPlannerSelectedBlock()) {
    return new Set(getSessionPlannerPlayerBoardPlayers(block).map((item) => item.player.id));
  }
  function normalizeSessionPlannerPlayerBoardSelectedIds(playerIds = [], block = getSessionPlannerSelectedBlock()) {
    const visibleIds = getSessionPlannerPlayerBoardVisiblePlayerIds(block);
    const selectedIds = [];
    playerIds.forEach((playerId) => {
      if (visibleIds.has(playerId) && !selectedIds.includes(playerId)) {
        selectedIds.push(playerId);
      }
    });
    return selectedIds;
  }
  function setSessionPlannerPlayerBoardSelectedPlayers(playerIds = [], options = {}) {
    goalkeeperSelection.markManualSelection();
    local.sessionPlannerPlayerBoardSelectedPlayerIds = normalizeSessionPlannerPlayerBoardSelectedIds(playerIds);
    if (options.render) {
      renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
      return;
    }
    syncSessionPlannerPlayerBoardSelectionUi();
  }
  function toggleSessionPlannerPlayerBoardSelectedPlayer(playerId, options = {}) {
    if (!playerId) {
      return;
    }
    const currentIds = normalizeSessionPlannerPlayerBoardSelectedIds(local.sessionPlannerPlayerBoardSelectedPlayerIds);
    const nextIds = currentIds.includes(playerId)
      ? currentIds.filter((selectedId) => selectedId !== playerId)
      : [...currentIds, playerId];
    setSessionPlannerPlayerBoardSelectedPlayers(nextIds, options);
  }
  function syncSessionPlannerPlayerBoardSelectionUi() {
    const selectedIds = new Set(normalizeSessionPlannerPlayerBoardSelectedIds(local.sessionPlannerPlayerBoardSelectedPlayerIds));
    const selectedCount = selectedIds.size;
    ui.sessionPlannerWorkspace
      ?.querySelectorAll("[data-session-player-board-token]")
      .forEach((token) => {
        token.classList.toggle("is-selected", selectedIds.has(token.dataset.sessionPlayerBoardToken));
      });
    ui.sessionPlannerWorkspace
      ?.querySelectorAll("[data-session-player-board-selected-count]")
      .forEach((item) => {
        item.textContent = `${selectedCount} selected`;
      });
    ui.sessionPlannerWorkspace
      ?.querySelectorAll(
        [
          "[data-session-player-board-color]",
          "[data-session-player-board-color-select]",
          "[data-session-player-board-clear-colors]",
          "[data-session-player-board-apply-formation]",
          "[data-session-player-board-prioritize]",
          "[data-session-player-board-tidy-selected]",
        ].join(", ")
      )
      .forEach((button) => {
        button.disabled = button.matches("[data-session-player-board-tidy-selected]")
          ? selectedCount < 2
          : selectedCount === 0;
      });
  }
  function getSessionPlannerPlayerBoardSelectedColorIds() {
    return normalizeSessionPlannerPlayerBoardSelectedIds(local.sessionPlannerPlayerBoardSelectedPlayerIds);
  }
  function updateSessionPlannerPlayerBoardSelectedColor(colorValue) {
    const block = getSessionPlannerSelectedBlock();
    const selectedIds = getSessionPlannerPlayerBoardSelectedColorIds();
    if (!block || !selectedIds.length) {
      return;
    }
    const color = colorValue ? normalizeTacticalColor(colorValue, "") : "";
    if (!block.playerBoardColors || typeof block.playerBoardColors !== "object") {
      block.playerBoardColors = {};
    }
    selectedIds.forEach((playerId) => {
      if (color) {
        block.playerBoardColors[playerId] = color;
      } else {
        delete block.playerBoardColors[playerId];
      }
    });
    markSessionPlannerBlockFieldsUpdated(block, ["playerBoardColors"]);
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function clearSessionPlannerPlayerBoardSelectedColors() {
    const selectedIds = getSessionPlannerPlayerBoardSelectedColorIds();
    if (!selectedIds.length) {
      showSessionPlannerToast("Select players before clearing colours.", "error");
      return;
    }
    updateSessionPlannerPlayerBoardSelectedColor("");
    showSessionPlannerToast(`Colour cleared for ${selectedIds.length} player${selectedIds.length === 1 ? "" : "s"}.`);
  }
  function tidySelectedSessionPlannerPlayerBoardPlayers() {
    if (!canEditSessionPlanner()) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    if (!block) {
      return;
    }
    const selectedIds = normalizeSessionPlannerPlayerBoardSelectedIds(local.sessionPlannerPlayerBoardSelectedPlayerIds, block);
    if (selectedIds.length < 2) {
      showSessionPlannerToast("Select at least two players to tidy.", "error");
      return;
    }
    const selectedIdSet = new Set(selectedIds);
    const boardPlayers = getSessionPlannerPlayerBoardPlayers(block);
    const spacing = getSessionPlannerPlayerBoardReadableSpacing(boardPlayers.length, "preview");
    const selectedEntries = [];
    const fixedEntries = [];
    boardPlayers.forEach((item, index) => {
      const playerId = item?.player?.id;
      if (!playerId) {
        return;
      }
      const position = getSessionPlannerPlayerBoardPosition(block, item, index, boardPlayers);
      const entry = {
        id: playerId,
        order: index,
        x: clamp(Number(position.x) || 50, 4, 96),
        y: clamp(Number(position.y) || 50, 7, 93),
      };
      if (selectedIdSet.has(playerId)) {
        selectedEntries.push(entry);
      } else {
        fixedEntries.push(entry);
      }
    });
    const arrangedEntries = getTidiedPlayerBoardPositions(selectedEntries, fixedEntries, {
      minX: spacing.minX,
      minY: spacing.minY,
      minBoundsX: 4,
      maxBoundsX: 96,
      minBoundsY: 7,
      maxBoundsY: 93,
    });
    if (!arrangedEntries.length) {
      return;
    }
    if (!block.playerBoardPositions || typeof block.playerBoardPositions !== "object") {
      block.playerBoardPositions = {};
    }
    block.playerBoardLayoutMode = "manual";
    arrangedEntries.forEach((entry) => {
      block.playerBoardPositions[entry.id] = {
        x: Number(entry.x.toFixed(2)),
        y: Number(entry.y.toFixed(2)),
      };
    });
    markSessionPlannerBlockFieldsUpdated(block, ["playerBoardLayoutMode", "playerBoardPositions"]);
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    showSessionPlannerToast(`Tidied ${arrangedEntries.length} selected player${arrangedEntries.length === 1 ? "" : "s"}.`);
  }

  function applySessionPlannerSelectionAssistant() {
    const block = getSessionPlannerSelectedBlock();
    const boardPlayers = getSessionPlannerPlayerBoardPlayers(block);
    const assistant = buildSessionPlannerSelectionAssistant(block, boardPlayers);
    const playerIds = assistant.suggestions.map((suggestion) => suggestion.item.player.id);
    if (!playerIds.length) {
      showSessionPlannerToast("No suggested players available for this block.", "error");
      return;
    }
    local.sessionPlannerPlayerBoardAssistantOpen = false;
    setSessionPlannerPlayerBoardSelectedPlayers(playerIds, { render: true });
    showSessionPlannerToast(`Selection Assistant selected ${playerIds.length} player${playerIds.length === 1 ? "" : "s"}.`);
  }

  function syncSessionPlannerPlayerBoardSelection(block = getSessionPlannerSelectedBlock()) {
    const boardPlayers = getSessionPlannerPlayerBoardPlayers(block);
    const visibleIds = new Set(boardPlayers.map((item) => item.player.id));
    local.sessionPlannerPlayerBoardSelectedPlayerIds = local.sessionPlannerPlayerBoardSelectedPlayerIds.filter((playerId) =>
      visibleIds.has(playerId)
    );
    if (!boardPlayers.length || !local.sessionPlannerPlayerBoardSelectedPlayerId) {
      local.sessionPlannerPlayerBoardSelectedPlayerId = "";
      return null;
    }
    const selectedItem = boardPlayers.find((item) => item.player.id === local.sessionPlannerPlayerBoardSelectedPlayerId) ?? null;
    if (!selectedItem) {
      local.sessionPlannerPlayerBoardSelectedPlayerId = "";
    }
    return selectedItem;
  }

  return {
    applySessionPlannerSelectionAssistant, clearSessionPlannerPlayerBoardSelectedColors,
    closeSessionPlannerPlayerBoardProfile, getSessionPlannerPlayerBoardSelectedColorIds,
    getSessionPlannerPlayerBoardVisiblePlayerIds, normalizeSessionPlannerPlayerBoardSelectedIds,
    openSessionPlannerPlayerBoardProfile, setSessionPlannerPlayerBoardOpen,
    setSessionPlannerPlayerBoardSelectedPlayers, syncSessionPlannerPlayerBoardSelection,
    syncSessionPlannerPlayerBoardSelectionUi, tidySelectedSessionPlannerPlayerBoardPlayers,
    toggleSessionPlannerPlayerBoardSelectedPlayer, updateSessionPlannerPlayerBoardSelectedColor,
  };
}
