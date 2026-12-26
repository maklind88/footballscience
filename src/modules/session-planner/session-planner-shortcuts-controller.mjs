export const SESSION_TACTICALBOARD_KEY_HANDLED = "__sessionTacticalboardKeyHandled";

function isDeleteKey(event) {
  return event.key === "Backspace" || event.key === "Delete";
}

function isShortcutTextEditingTarget(event) {
  // Drawing controls retain focus after styling a selection. Only deletion
  // belongs to the board here; arrows and other keys still edit the control.
  if (isDeleteKey(event) && event.target?.matches?.(
    "select[data-session-tactical-style], input[type=range][data-session-tactical-width], input[type=color][data-session-tactical-color]"
  )) return false;
  return Boolean(event.target?.closest?.("input, textarea, select, [contenteditable='true']"));
}

export function createSessionPlannerTacticalShortcutController(deps = {}) {
  const {
    clearPendingPoint = () => {},
    copySelectedElements = () => false,
    getPlayerBadgeFromKeyboardEvent = () => "",
    getPendingPoint = () => null,
    getSelectedElementIds = () => [],
    handleBoardKeyboardAction = () => false,
    hasClipboard = () => false,
    isTacticalboardOpen = () => false,
    pasteClipboard = () => false,
    removeSelectedElement = () => false,
    updateSelectedPlayerBadges = () => false,
    undoSelectedBoardAction = () => false,
    win = globalThis,
  } = deps;

  function hasActiveTextSelection() {
    const selection = win.getSelection?.();
    return Boolean(selection && !selection.isCollapsed && String(selection).trim());
  }

  function shouldHandleShortcut(event, options = {}) {
    if (!isTacticalboardOpen() || event[SESSION_TACTICALBOARD_KEY_HANDLED]) {
      return false;
    }
    if (isShortcutTextEditingTarget(event) || event.target?.closest?.("#dashboardChatWidgetRoot")) {
      return false;
    }
    if (options.skipWhenTextSelected && hasActiveTextSelection()) {
      return false;
    }
    if (options.requireSelection && !getSelectedElementIds().length) {
      return false;
    }
    return true;
  }

  function markHandled(event) {
    event.preventDefault();
    event[SESSION_TACTICALBOARD_KEY_HANDLED] = true;
  }

  function handleKeydown(event) {
    if (!shouldHandleShortcut(event)) return;
    // Shift+Z must reach the workspace's redo handler during the bubble phase.
    const isUndoShortcut = (event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "z";
    const isCopyShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "c";
    const isPasteShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v";
    const hasSelectedTacticalElements = getSelectedElementIds().length > 0;
    if (handleBoardKeyboardAction(event)) {
      markHandled(event);
      return;
    }
    if (isUndoShortcut) {
      markHandled(event);
      undoSelectedBoardAction();
      return;
    }
    if (event.key === "Escape") {
      markHandled(event);
      clearPendingPoint({ clearSelection: true });
      return;
    }
    if (isCopyShortcut && hasSelectedTacticalElements) {
      markHandled(event);
      copySelectedElements();
      return;
    }
    if (isPasteShortcut) {
      markHandled(event);
      pasteClipboard();
      return;
    }
    const playerBadgeKey = getPlayerBadgeFromKeyboardEvent(event);
    if (playerBadgeKey && updateSelectedPlayerBadges(playerBadgeKey)) {
      markHandled(event);
      return;
    }
    if (isDeleteKey(event) && (getPendingPoint() || hasSelectedTacticalElements)) {
      markHandled(event);
      if (getPendingPoint()) {
        clearPendingPoint();
        return;
      }
      removeSelectedElement();
    }
  }

  function handleCopy(event) {
    if (!shouldHandleShortcut(event, { requireSelection: true, skipWhenTextSelected: true })) return;
    markHandled(event);
    const selectedCount = getSelectedElementIds().length;
    event.clipboardData?.setData("text/plain", `Football Science tactical selection (${selectedCount} item${selectedCount === 1 ? "" : "s"})`);
    copySelectedElements();
  }

  function handlePaste(event) {
    if (!hasClipboard() || !shouldHandleShortcut(event, { skipWhenTextSelected: true })) return;
    markHandled(event);
    pasteClipboard();
  }

  function handleDeleteKeyup(event) {
    if (!isDeleteKey(event) || !shouldHandleShortcut(event)) return;
    const hasSelectedTacticalElements = getSelectedElementIds().length > 0;
    if (!getPendingPoint() && !hasSelectedTacticalElements) return;
    markHandled(event);
    if (getPendingPoint()) {
      clearPendingPoint();
      return;
    }
    removeSelectedElement();
  }

  function bind() {
    win.addEventListener?.("keydown", handleKeydown, true);
    win.addEventListener?.("keyup", handleDeleteKeyup, true);
    win.addEventListener?.("copy", handleCopy, true);
    win.addEventListener?.("paste", handlePaste, true);
    return controller;
  }

  const controller = {
    bind,
    handleCopy,
    handleDeleteKeyup,
    handleKeydown,
    handlePaste,
    handledKey: SESSION_TACTICALBOARD_KEY_HANDLED,
    shouldHandleShortcut,
  };
  return controller;
}

export function bindSessionPlannerTacticalShortcutController(deps = {}) {
  return createSessionPlannerTacticalShortcutController(deps).bind();
}

export function bindSessionPlannerWorkspaceKeydownController(deps = {}) {
  const {
    clearTacticalPendingPoint = () => {},
    clearTacticalSelection = () => {},
    closePlayerBoardAssistant = () => {},
    closePlayerBoardProfile = () => {},
    getSelectedTacticalElementIds = () => [],
    handlePeriodizationKeydown = () => false,
    hasPlayerBoardProfile = () => false,
    hasTacticalPendingPoint = () => false,
    isPlayerBoardAssistantOpen = () => false,
    isPlayerBoardOpen = () => false,
    isPrintOverlayOpen = () => false,
    isTacticalboardOpen = () => false,
    refreshTacticalboardCanvas = () => {},
    removeSelectedTacticalElement = () => false,
    renderWorkspace = () => {},
    redoBoardHistory = () => false,
    selectAllPlayerBoardPlayers = () => false,
    setPlayerBoardOpen = () => {},
    setPrintOverlayOpen = () => {},
    undoBoardHistory = () => false,
    workspaceElement = null,
  } = deps;

  function handleKeydown(event) {
    if (event[SESSION_TACTICALBOARD_KEY_HANDLED]) {
      return;
    }
    const isTextEditingTarget = isShortcutTextEditingTarget(event);
    if (isPlayerBoardOpen() && event.key === "Escape") {
      event.preventDefault();
      if (isPlayerBoardAssistantOpen()) {
        closePlayerBoardAssistant();
        renderWorkspace({ preserveDateStripScroll: true });
        return;
      }
      if (hasPlayerBoardProfile()) {
        closePlayerBoardProfile();
        return;
      }
      setPlayerBoardOpen(false);
      return;
    }
    if (
      isPlayerBoardOpen() &&
      (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === "a" &&
      !event.altKey &&
      !event.shiftKey &&
      !event.defaultPrevented &&
      !isTextEditingTarget &&
      !isPlayerBoardAssistantOpen() &&
      !hasPlayerBoardProfile() &&
      event.target?.closest?.("[data-session-player-board-overlay]") &&
      selectAllPlayerBoardPlayers()
    ) {
      event.preventDefault();
      return;
    }
    if (isPrintOverlayOpen() && event.key === "Escape") {
      event.preventDefault();
      setPrintOverlayOpen(false);
      return;
    }
    if (
      isTacticalboardOpen() &&
      !isTextEditingTarget &&
      (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === "z"
    ) {
      event.preventDefault();
      if (event.shiftKey) {
        redoBoardHistory("tactical");
      } else {
        undoBoardHistory("tactical");
      }
      return;
    }
    if (
      isPlayerBoardOpen() &&
      (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === "z" &&
      !isTextEditingTarget
    ) {
      event.preventDefault();
      if (event.shiftKey) {
        redoBoardHistory("player");
      } else {
        undoBoardHistory("player");
      }
      return;
    }
    if (isTacticalboardOpen() && event.key === "Escape") {
      event.preventDefault();
      clearTacticalPendingPoint({ clearSelectionState: true });
      clearTacticalSelection();
      refreshTacticalboardCanvas();
      return;
    }
    if (
      isTacticalboardOpen() &&
      !isTextEditingTarget &&
      isDeleteKey(event) &&
      hasTacticalPendingPoint()
    ) {
      event.preventDefault();
      clearTacticalPendingPoint();
      refreshTacticalboardCanvas();
      return;
    }
    const hasSelectedTacticalElements = getSelectedTacticalElementIds().length > 0;
    if (
      isTacticalboardOpen() &&
      !isTextEditingTarget &&
      isDeleteKey(event) &&
      hasSelectedTacticalElements
    ) {
      event.preventDefault();
      removeSelectedTacticalElement();
      return;
    }
    handlePeriodizationKeydown(event);
  }

  workspaceElement?.addEventListener?.("keydown", handleKeydown);
  return {
    handleKeydown,
    unbind: () => workspaceElement?.removeEventListener?.("keydown", handleKeydown),
  };
}
