export function createSessionPlannerPlayerLineups({
  deps, getSessionPlannerPlayerBoardPlayers, getSessionPlannerSelectedBlock, getSessionPlannerSelectedSession,
  goalkeeperSelection, local, normalizeSessionPlannerPlayerBoardSelectedIds, renderSessionPlannerWorkspace,
}) {
  const {
    assignSessionPlannerPlayerBoardAutoFormationTeams, getSessionPlannerMyTeamFormation = () => null,
    assignSessionPlannerPlayerBoardFormationSlots, canEditSessionPlanner, clamp,
    createSessionPlannerPlayerBoardAutoTeamFormationSlots, createSessionPlannerPlayerBoardFormationSlots,
    getSessionPlannerPlayerBoardDataObject, getSessionPlannerPlayerBoardPlayerRoleProfile,
    getSessionPlannerPlayerBoardSourceLabel, markSessionPlannerBlockFieldsUpdated,
    normalizeSessionPlannerPlayerBoardAutoMode, normalizeSessionPlannerPlayerBoardFormationValue,
    normalizeSessionPlannerPlayerBoardTeamCount, normalizeTacticalColor,
    parseSessionPlannerPlayerBoardFormation, sessionPlannerPlayerBoardAutoModeOptions,
    sessionPlannerPlayerBoardColorOptions, showSessionPlannerToast, win, writeSessionPlannerState,
  } = deps;

  function getSessionPlannerPlayerBoardAutoTargetItems(block) {
    const boardPlayers = getSessionPlannerPlayerBoardPlayers(block).filter(({ player }) => player.playerBoardKind !== "staff");
    // Automatic keeper highlights should not narrow a requested team selection.
    if (goalkeeperSelection.isPreselected()) return boardPlayers;
    const selectedIds = normalizeSessionPlannerPlayerBoardSelectedIds(local.sessionPlannerPlayerBoardSelectedPlayerIds, block);
    if (!selectedIds.length) {
      return boardPlayers;
    }
    const selectedIdSet = new Set(selectedIds);
    return boardPlayers.filter((item) => selectedIdSet.has(item.player.id));
  }
  function getSessionPlannerPlayerBoardAutoSelectFormation() {
    if (local.sessionPlannerPlayerBoardAutoMode === "best-xi") {
      const formation = getSessionPlannerMyTeamFormation();
      if (!formation) {
        showSessionPlannerToast("Set your position order in Scouting → My Team before using Best XI.", "error");
        return null;
      }
      local.sessionPlannerPlayerBoardFormationInput = formation.join("-");
      return formation;
    }
    let formationValue = normalizeSessionPlannerPlayerBoardFormationValue(local.sessionPlannerPlayerBoardFormationInput);
    if (!parseSessionPlannerPlayerBoardFormation(formationValue).length) {
      const promptValue = win.prompt("Set formation for Auto Select", formationValue || "3-3-1");
      if (promptValue === null) {
        return null;
      }
      formationValue = normalizeSessionPlannerPlayerBoardFormationValue(promptValue);
    }
    const formation = parseSessionPlannerPlayerBoardFormation(formationValue);
    if (!formation.length) {
      showSessionPlannerToast("Enter a formation, for example 3-3-1.", "error");
      return null;
    }
    local.sessionPlannerPlayerBoardFormationInput = formationValue;
    return formation;
  }
  function applySessionPlannerPlayerBoardAutoTeamFormation(block, targetItems, assignments, formation) {
    if (assignments.some((assignment) => assignment?.position)) {
      if (!block.playerBoardPositions || typeof block.playerBoardPositions !== "object") {
        block.playerBoardPositions = {};
      }
      block.playerBoardLayoutMode = "manual";
      targetItems.forEach((item) => {
        if (item?.player?.id) {
          delete block.playerBoardPositions[item.player.id];
        }
      });
      assignments.forEach((assignment) => {
        if (assignment?.playerId && assignment.position) {
          block.playerBoardPositions[assignment.playerId] = assignment.position;
        }
      });
      return;
    }
    const itemsById = new Map(targetItems.map((item) => [item.player.id, item]));
    const teams = Array.from({ length: local.sessionPlannerPlayerBoardTeamCount }, () => []);
    assignments.forEach((assignment) => {
      const item = itemsById.get(assignment.playerId);
      if (item && teams[assignment.teamIndex]) {
        teams[assignment.teamIndex].push(item);
      }
    });
    if (!block.playerBoardPositions || typeof block.playerBoardPositions !== "object") {
      block.playerBoardPositions = {};
    }
    block.playerBoardLayoutMode = "manual";
    targetItems.forEach((item) => {
      if (item?.player?.id) {
        delete block.playerBoardPositions[item.player.id];
      }
    });
    teams.forEach((teamItems, teamIndex) => {
      if (!teamItems.length) {
        return;
      }
      const slots = createSessionPlannerPlayerBoardAutoTeamFormationSlots(
        teamItems,
        formation,
        teamIndex,
        local.sessionPlannerPlayerBoardTeamCount
      );
      const positionAssignments = assignSessionPlannerPlayerBoardFormationSlots(teamItems, slots, {
        prioritize: local.sessionPlannerPlayerBoardAutoMode === "best-xi",
      });
      positionAssignments.forEach((assignment) => {
        block.playerBoardPositions[assignment.playerId] = assignment.position;
      });
    });
  }
  function applySessionPlannerPlayerBoardAutoSelect() {
    if (!canEditSessionPlanner()) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    if (!block) {
      return;
    }
    local.sessionPlannerPlayerBoardTeamCount = normalizeSessionPlannerPlayerBoardTeamCount(local.sessionPlannerPlayerBoardTeamCount);
    local.sessionPlannerPlayerBoardAutoMode = normalizeSessionPlannerPlayerBoardAutoMode(local.sessionPlannerPlayerBoardAutoMode);
    const targetItems = getSessionPlannerPlayerBoardAutoTargetItems(block);
    if (!targetItems.length) {
      showSessionPlannerToast("No available players to auto-select.", "error");
      return;
    }
    const formation = getSessionPlannerPlayerBoardAutoSelectFormation();
    if (!formation) {
      return;
    }
    const assignments = assignSessionPlannerPlayerBoardAutoFormationTeams(
      targetItems,
      local.sessionPlannerPlayerBoardTeamCount,
      local.sessionPlannerPlayerBoardAutoMode,
      block,
      formation
    );
    if (!assignments.length) {
      showSessionPlannerToast("Auto Select could not find any players to colour.", "error");
      return;
    }
    if (!block.playerBoardColors || typeof block.playerBoardColors !== "object") {
      block.playerBoardColors = {};
    }
    const assignedIds = new Set(assignments.map((assignment) => assignment.playerId));
    targetItems.forEach((item) => {
      if (item?.player?.id) {
        delete block.playerBoardColors[item.player.id];
      }
    });
    assignments.forEach((assignment) => {
      const color = sessionPlannerPlayerBoardColorOptions[assignment.teamIndex % sessionPlannerPlayerBoardColorOptions.length]?.value;
      if (color && assignedIds.has(assignment.playerId)) {
        block.playerBoardColors[assignment.playerId] = color;
      }
    });
    applySessionPlannerPlayerBoardAutoTeamFormation(block, targetItems, assignments, formation);
    markSessionPlannerBlockFieldsUpdated(block, ["playerBoardLayoutMode", "playerBoardPositions", "playerBoardColors"]);
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    const modeLabel =
  sessionPlannerPlayerBoardAutoModeOptions.find((option) => option.key === local.sessionPlannerPlayerBoardAutoMode)?.label ??
  "Auto Select";
    const missing = assignments.unfilledSlots || [];
    const missingLabel = missing.length ? ` Missing: ${missing.slice(0, 6).map(slot => `Team ${slot.teamIndex + 1} ${slot.label}`).join(", ")}${missing.length > 6 ? "…" : ""}.` : "";
    const reserves = assignments.reserveCount ? ` ${assignments.reserveCount} reserves.` : "";
    showSessionPlannerToast(
  `${modeLabel}: ${assignments.filter(item => !item.reserve).length} players placed in ${formation.join("-")}.${reserves}${missingLabel}`
    );
  }
  function applySessionPlannerPlayerBoardFormation(options = {}) {
    if (!canEditSessionPlanner()) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    if (!block) {
      return;
    }
    const selectedIds = normalizeSessionPlannerPlayerBoardSelectedIds(local.sessionPlannerPlayerBoardSelectedPlayerIds, block);
    if (!selectedIds.length) {
      showSessionPlannerToast("Select players first.", "error");
      return;
    }
    const formation = parseSessionPlannerPlayerBoardFormation(local.sessionPlannerPlayerBoardFormationInput);
    const outfieldSlotCount = formation.reduce((total, count) => total + count, 0);
    if (!outfieldSlotCount) {
      showSessionPlannerToast("Enter a formation, for example 3-3-1.", "error");
      return;
    }
    const boardPlayers = getSessionPlannerPlayerBoardPlayers(block);
    const selectedItems = selectedIds
      .map((playerId) => boardPlayers.find((item) => item.player.id === playerId))
      .filter(Boolean);
    const hasGoalkeeper = selectedItems.some(
      (item) => getSessionPlannerPlayerBoardPlayerRoleProfile(item.player).roleKey === "goalkeeper"
    );
    const hasGoalkeeperSlot = hasGoalkeeper && selectedItems.length === outfieldSlotCount + 1;
    const expectedCount = outfieldSlotCount + (hasGoalkeeperSlot ? 1 : 0);
    if (selectedItems.length < expectedCount || (!options.prioritize && selectedItems.length !== expectedCount)) {
      const expectedLabel = hasGoalkeeper
        ? `${outfieldSlotCount} or ${outfieldSlotCount + 1} with goalkeeper`
        : String(outfieldSlotCount);
      showSessionPlannerToast(
  `The formation needs ${expectedLabel} players. You selected ${selectedItems.length}.`,
  "error"
      );
      return;
    }
    const slots = createSessionPlannerPlayerBoardFormationSlots(formation, hasGoalkeeperSlot);
    const assignments = assignSessionPlannerPlayerBoardFormationSlots(selectedItems, slots, options);
    if (!assignments.length) {
      return;
    }
    if (!block.playerBoardPositions || typeof block.playerBoardPositions !== "object") {
      block.playerBoardPositions = {};
    }
    block.playerBoardLayoutMode = "manual";
    assignments.forEach((assignment) => {
      block.playerBoardPositions[assignment.playerId] = assignment.position;
    });
    markSessionPlannerBlockFieldsUpdated(block, ["playerBoardLayoutMode", "playerBoardPositions"]);
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    showSessionPlannerToast(
  `${options.prioritize ? "Prioritized formation" : "Formation"} ${formation.join("-")} placed for ${assignments.length} player${assignments.length === 1 ? "" : "s"}.`
    );
  }

  function copySessionPlannerPlayerBoardTeamsFromBlock(sourceBlockId) {
    if (!canEditSessionPlanner()) {
      return;
    }
    const session = getSessionPlannerSelectedSession();
    const targetBlock = getSessionPlannerSelectedBlock();
    if (!session || !targetBlock || !sourceBlockId) {
      showSessionPlannerToast("Choose a block to copy teams from.", "error");
      return;
    }
    const blocks = Array.isArray(session.blocks) ? session.blocks : [];
    const sourceEntry = blocks
      .map((block, index) => ({ block, index }))
      .find(({ block }) => block?.id === sourceBlockId);
    const sourceBlock = sourceEntry?.block;
    if (!sourceBlock || sourceBlock.id === targetBlock.id) {
      showSessionPlannerToast("Choose another block from this session.", "error");
      return;
    }
    const targetPlayers = getSessionPlannerPlayerBoardPlayers(targetBlock);
    const visibleIds = new Set(targetPlayers.map((item) => item.player.id));
    if (!visibleIds.size) {
      showSessionPlannerToast("No visible players in this block yet.", "error");
      return;
    }
    const sourceColors = getSessionPlannerPlayerBoardDataObject(sourceBlock.playerBoardColors);
    const sourcePositions = getSessionPlannerPlayerBoardDataObject(sourceBlock.playerBoardPositions);
    const sourceColorIds = Object.keys(sourceColors);
    const sourcePositionIds = Object.keys(sourcePositions);
    const shouldCopyColors = sourceColorIds.length > 0;
    const shouldCopyPositions = sourcePositionIds.length > 0;
    if (!shouldCopyColors && !shouldCopyPositions) {
      showSessionPlannerToast("That block has no team setup to copy yet.", "error");
      return;
    }
    const sourcePlayerIds = new Set([...sourceColorIds, ...sourcePositionIds]);
    const nextColors = { ...getSessionPlannerPlayerBoardDataObject(targetBlock.playerBoardColors) };
    const nextPositions = { ...getSessionPlannerPlayerBoardDataObject(targetBlock.playerBoardPositions) };
    if (shouldCopyColors) {
      visibleIds.forEach((playerId) => delete nextColors[playerId]);
    }
    if (shouldCopyPositions) {
      visibleIds.forEach((playerId) => delete nextPositions[playerId]);
    }
    const copiedPlayerIds = new Set();
    let copiedColors = 0;
    let copiedPositions = 0;
    let skippedPlayers = 0;
    sourcePlayerIds.forEach((playerId) => {
      if (!visibleIds.has(playerId)) {
        skippedPlayers += 1;
        return;
      }
      let copiedForPlayer = false;
      const sourceColor = shouldCopyColors ? normalizeTacticalColor(sourceColors[playerId], "") : "";
      if (sourceColor) {
        nextColors[playerId] = sourceColor;
        copiedColors += 1;
        copiedForPlayer = true;
      }
      const sourcePosition = shouldCopyPositions ? sourcePositions[playerId] : null;
      const x = Number(sourcePosition?.x);
      const y = Number(sourcePosition?.y);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        nextPositions[playerId] = {
          x: clamp(x, 0, 100),
          y: clamp(y, 0, 100),
        };
        copiedPositions += 1;
        copiedForPlayer = true;
      }
      if (copiedForPlayer) {
        copiedPlayerIds.add(playerId);
      }
    });
    if (!copiedPlayerIds.size) {
      showSessionPlannerToast("No matching players found in this block.", "error");
      return;
    }
    const changedFields = [];
    if (shouldCopyColors) {
      targetBlock.playerBoardColors = nextColors;
      changedFields.push("playerBoardColors");
    }
    if (shouldCopyPositions) {
      targetBlock.playerBoardPositions = nextPositions;
      if (copiedPositions) {
        targetBlock.playerBoardLayoutMode = "manual";
        changedFields.push("playerBoardLayoutMode");
      }
      changedFields.push("playerBoardPositions");
    }
    markSessionPlannerBlockFieldsUpdated(targetBlock, changedFields);
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    const sourceLabel = getSessionPlannerPlayerBoardSourceLabel(sourceBlock, sourceEntry.index);
    const copiedDetails = [
      copiedColors ? `${copiedColors} colour${copiedColors === 1 ? "" : "s"}` : "",
      copiedPositions ? `${copiedPositions} position${copiedPositions === 1 ? "" : "s"}` : "",
    ].filter(Boolean).join(" and ");
    showSessionPlannerToast(
  `Copied ${copiedDetails || `${copiedPlayerIds.size} player${copiedPlayerIds.size === 1 ? "" : "s"}`} from ${sourceLabel}${skippedPlayers ? ` (${skippedPlayers} not visible here)` : ""}.`
    );
  }

  return {
    applySessionPlannerPlayerBoardAutoSelect, applySessionPlannerPlayerBoardAutoTeamFormation,
    applySessionPlannerPlayerBoardFormation, copySessionPlannerPlayerBoardTeamsFromBlock,
    getSessionPlannerPlayerBoardAutoSelectFormation, getSessionPlannerPlayerBoardAutoTargetItems,
  };
}
