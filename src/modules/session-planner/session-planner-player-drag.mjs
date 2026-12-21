export function createSessionPlannerPlayerDrag({
  deps, getSessionPlannerPlayerBoardPlayers, getSessionPlannerPlayerBoardPositionById,
  getSessionPlannerSelectedBlock, local, normalizeSessionPlannerPlayerBoardSelectedIds,
  rememberSessionPlannerGoalkeeperSelection, setSessionPlannerPlayerBoardSelectedPlayers,
  toggleSessionPlannerPlayerBoardSelectedPlayer,
}) {
  const { canEditSessionPlanner, clamp, markSessionPlannerBlockFieldsUpdated, writeSessionPlannerState } = deps;

  function startSessionPlannerPlayerBoardDrag(event) {
    if (!canEditSessionPlanner()) {
      return false;
    }
    if (event.button !== 0) {
      return false;
    }
    const token = event.target.closest?.("[data-session-player-board-token]");
    const board = token?.closest?.("[data-session-player-board]");
    const block = getSessionPlannerSelectedBlock();
    if (!token || !board || !block) {
      return false;
    }
    const playerId = token.dataset.sessionPlayerBoardToken;
    if (!playerId) {
      return false;
    }
    const currentSelectedIds = normalizeSessionPlannerPlayerBoardSelectedIds(local.sessionPlannerPlayerBoardSelectedPlayerIds, block);
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      toggleSessionPlannerPlayerBoardSelectedPlayer(playerId);
    } else if (!currentSelectedIds.includes(playerId)) {
      setSessionPlannerPlayerBoardSelectedPlayers([playerId]);
    }
    const selectedIds = normalizeSessionPlannerPlayerBoardSelectedIds(local.sessionPlannerPlayerBoardSelectedPlayerIds, block);
    const dragPlayerIds = selectedIds.includes(playerId) ? selectedIds : [playerId];
    const boardPlayers = getSessionPlannerPlayerBoardPlayers(block);
    const startPositions = dragPlayerIds.reduce((positions, selectedPlayerId) => {
      positions[selectedPlayerId] = getSessionPlannerPlayerBoardPositionById(block, selectedPlayerId, boardPlayers);
      return positions;
    }, {});
    const tokenRect = token.getBoundingClientRect();
    local.sessionPlannerPlayerBoardDragState = {
      blockId: block.id,
      playerId,
      playerIds: dragPlayerIds,
      board,
      token,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startPositions,
      anchorStartPosition: startPositions[playerId] ?? getSessionPlannerPlayerBoardPositionById(block, playerId, boardPlayers),
      pointerOffsetX: event.clientX - (tokenRect.left + tokenRect.width / 2),
      pointerOffsetY: event.clientY - (tokenRect.top + tokenRect.height / 2),
      moved: false,
    };
    event.preventDefault();
    token.classList.add("is-dragging");
    token.setPointerCapture?.(event.pointerId);
    return true;
  }
  function updateSessionPlannerPlayerBoardDrag(event) {
    if (!local.sessionPlannerPlayerBoardDragState) {
      return false;
    }
    const block = getSessionPlannerSelectedBlock();
    const dragState = local.sessionPlannerPlayerBoardDragState;
    if (!block || block.id !== dragState.blockId) {
      local.sessionPlannerPlayerBoardDragState = null;
      return false;
    }
    const boardRect = dragState.board.getBoundingClientRect();
    const moveDistance = Math.hypot(event.clientX - dragState.startX, event.clientY - dragState.startY);
    if (!dragState.moved && moveDistance < 8) {
      return true;
    }
    const x = clamp(((event.clientX - boardRect.left - dragState.pointerOffsetX) / boardRect.width) * 100, 0, 100);
    const y = clamp(((event.clientY - boardRect.top - dragState.pointerOffsetY) / boardRect.height) * 100, 0, 100);
    if (!block.playerBoardPositions || typeof block.playerBoardPositions !== "object") {
      block.playerBoardPositions = {};
    }
    block.playerBoardLayoutMode = "manual";
    const anchorStartPosition = dragState.anchorStartPosition ?? { x, y };
    const deltaX = x - anchorStartPosition.x;
    const deltaY = y - anchorStartPosition.y;
    const movingPlayerIds = Array.isArray(dragState.playerIds) && dragState.playerIds.length
      ? dragState.playerIds
      : [dragState.playerId];
    movingPlayerIds.forEach((playerId) => {
      const startPosition = dragState.startPositions?.[playerId] ?? anchorStartPosition;
      const nextPosition = {
        x: clamp(startPosition.x + deltaX, 0, 100),
        y: clamp(startPosition.y + deltaY, 0, 100),
      };
      block.playerBoardPositions[playerId] = nextPosition;
      const playerToken = Array.from(dragState.board.querySelectorAll("[data-session-player-board-token]"))
        .find((candidate) => candidate.dataset.sessionPlayerBoardToken === playerId);
      if (playerToken) {
        playerToken.style.left = `${nextPosition.x}%`;
        playerToken.style.top = `${nextPosition.y}%`;
      }
    });
    dragState.moved = true;
    return true;
  }
  function finishSessionPlannerPlayerBoardDrag() {
    if (!local.sessionPlannerPlayerBoardDragState) {
      return false;
    }
    const { token, moved, pointerId } = local.sessionPlannerPlayerBoardDragState;
    token?.classList.remove("is-dragging");
    token?.releasePointerCapture?.(pointerId);
    local.sessionPlannerPlayerBoardDragState = null;
    if (moved) {
      const block = getSessionPlannerSelectedBlock();
      markSessionPlannerBlockFieldsUpdated(block, ["playerBoardLayoutMode", "playerBoardPositions"]);
      writeSessionPlannerState();
    } else {
      rememberSessionPlannerGoalkeeperSelection();
    }
    return true;
  }
  function getSessionPlannerPlayerBoardEventPoint(event, board) {
    const rect = board.getBoundingClientRect();
    return {
      x: clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100),
      y: clamp(((event.clientY - rect.top) / rect.height) * 100, 0, 100),
    };
  }
  function getSessionPlannerPlayerBoardSelectionRect(selection) {
    if (!selection) {
      return null;
    }
    return {
      left: Math.min(selection.startPoint.x, selection.currentPoint.x),
      top: Math.min(selection.startPoint.y, selection.currentPoint.y),
      width: Math.abs(selection.currentPoint.x - selection.startPoint.x),
      height: Math.abs(selection.currentPoint.y - selection.startPoint.y),
    };
  }
  function syncSessionPlannerPlayerBoardSelectionBox() {
    const selection = local.sessionPlannerPlayerBoardSelectionState;
    const box = selection?.board?.querySelector("[data-session-player-board-selection-box]");
    if (!box) {
      return;
    }
    const rect = getSessionPlannerPlayerBoardSelectionRect(selection);
    if (!selection?.moved || !rect) {
      box.style.display = "none";
      return;
    }
    box.style.display = "block";
    box.style.left = `${rect.left}%`;
    box.style.top = `${rect.top}%`;
    box.style.width = `${rect.width}%`;
    box.style.height = `${rect.height}%`;
  }
  function startSessionPlannerPlayerBoardSelection(event) {
    if (!canEditSessionPlanner()) {
      return false;
    }
    if (event.button !== 0) {
      return false;
    }
    const board = event.target.closest?.("[data-session-player-board]");
    if (
      !board ||
  event.target.closest?.("[data-session-player-board-token]") ||
  event.target.closest?.("[data-session-player-board-person-editor]")
    ) {
      return false;
    }
    const startPoint = getSessionPlannerPlayerBoardEventPoint(event, board);
    board.closest(".session-player-board-modal")?.focus({ preventScroll: true });
    local.sessionPlannerPlayerBoardSelectionState = {
      board,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPoint,
      currentPoint: startPoint,
      additive: event.shiftKey || event.metaKey || event.ctrlKey,
      moved: false,
    };
    event.preventDefault();
    board.setPointerCapture?.(event.pointerId);
    return true;
  }
  function updateSessionPlannerPlayerBoardSelection(event) {
    if (!local.sessionPlannerPlayerBoardSelectionState) {
      return false;
    }
    const selection = local.sessionPlannerPlayerBoardSelectionState;
    const moveDistance = Math.hypot(event.clientX - selection.startClientX, event.clientY - selection.startClientY);
    selection.currentPoint = getSessionPlannerPlayerBoardEventPoint(event, selection.board);
    selection.moved = moveDistance >= 8;
    syncSessionPlannerPlayerBoardSelectionBox();
    return true;
  }
  function finishSessionPlannerPlayerBoardSelection() {
    if (!local.sessionPlannerPlayerBoardSelectionState) {
      return false;
    }
    const selection = local.sessionPlannerPlayerBoardSelectionState;
    const rect = getSessionPlannerPlayerBoardSelectionRect(selection);
    selection.board?.releasePointerCapture?.(selection.pointerId);
    local.sessionPlannerPlayerBoardSelectionState = null;
    selection.board?.querySelector("[data-session-player-board-selection-box]")?.removeAttribute("style");
    if (!selection.moved || !rect) {
      if (!selection.additive) {
        setSessionPlannerPlayerBoardSelectedPlayers([]);
        rememberSessionPlannerGoalkeeperSelection();
      }
      return true;
    }
    const selectedIds = Array.from(selection.board.querySelectorAll("[data-session-player-board-token]"))
      .filter((token) => {
        const x = Number.parseFloat(token.style.left);
        const y = Number.parseFloat(token.style.top);
        return (
          Number.isFinite(x) &&
  Number.isFinite(y) &&
  x >= rect.left &&
  x <= rect.left + rect.width &&
  y >= rect.top &&
  y <= rect.top + rect.height
        );
      })
      .map((token) => token.dataset.sessionPlayerBoardToken)
      .filter(Boolean);
    const nextIds = selection.additive
      ? [...local.sessionPlannerPlayerBoardSelectedPlayerIds, ...selectedIds]
      : selectedIds;
    setSessionPlannerPlayerBoardSelectedPlayers(nextIds);
    rememberSessionPlannerGoalkeeperSelection();
    return true;
  }

  return {
    finishSessionPlannerPlayerBoardDrag, finishSessionPlannerPlayerBoardSelection,
    getSessionPlannerPlayerBoardEventPoint, getSessionPlannerPlayerBoardSelectionRect,
    startSessionPlannerPlayerBoardDrag, startSessionPlannerPlayerBoardSelection,
    syncSessionPlannerPlayerBoardSelectionBox, updateSessionPlannerPlayerBoardDrag,
    updateSessionPlannerPlayerBoardSelection,
  };
}
