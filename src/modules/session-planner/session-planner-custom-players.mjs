export function createSessionPlannerCustomPlayers({
  confirmSessionPlannerAction, deps, getSessionPlannerPlayerBoardCustomPeople, getSessionPlannerSelectedBlock,
  isSessionPlannerPlayerBoardCustomPersonId, local, openSessionPlannerPlayerBoardProfile,
  renderSessionPlannerWorkspace, setSessionPlannerPlayerBoardSelectedPlayers,
}) {
  const {
    canEditSessionPlanner, clamp, createSessionPlannerStableId, markSessionPlannerBlockFieldsUpdated,
    showSessionPlannerToast, writeSessionPlannerState,
  } = deps;

  function getSessionPlannerPlayerBoardContextPosition(event, board) {
    const rect = board?.getBoundingClientRect?.();
    if (!rect?.width || !rect?.height) {
      return { x: 50, y: 50 };
    }
    return {
      x: clamp(((event.clientX - rect.left) / rect.width) * 100, 2, 98),
      y: clamp(((event.clientY - rect.top) / rect.height) * 100, 4, 96),
    };
  }
  function normalizeSessionPlannerPlayerBoardCustomPersonPromptValue(value, limit = 72) {
    return String(value || "").trim().replace(/\s+/g, " ").slice(0, limit);
  }
  function getSessionPlannerPlayerBoardCustomPersonKind(role, name) {
    const text = `${role || ""} ${name || ""}`.toLowerCase();
    return /staff|coach|leader|ledare|tr[aä]nare|assistent/.test(text) ? "staff" : "player";
  }
  async function removeSessionPlannerPlayerBoardCustomPerson(playerId) {
    const block = getSessionPlannerSelectedBlock();
    if (!block || !playerId) {
      return;
    }
    const people = getSessionPlannerPlayerBoardCustomPeople(block);
    const person = people.find((item) => item.id === playerId);
    if (!person) {
      return;
    }
    const shouldRemove = await confirmSessionPlannerAction({
      title: "Remove from board?",
      message: `Remove ${person.name} from this player board?`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!shouldRemove) {
      return;
    }
    block.playerBoardCustomPeople = people.filter((item) => item.id !== playerId);
    if (block.playerBoardPositions && typeof block.playerBoardPositions === "object") {
      delete block.playerBoardPositions[playerId];
    }
    if (block.playerBoardColors && typeof block.playerBoardColors === "object") {
      delete block.playerBoardColors[playerId];
    }
    setSessionPlannerPlayerBoardSelectedPlayers(
      local.sessionPlannerPlayerBoardSelectedPlayerIds.filter((selectedId) => selectedId !== playerId)
    );
    markSessionPlannerBlockFieldsUpdated(block, [
      "playerBoardCustomPeople",
      "playerBoardPositions",
      "playerBoardColors",
    ]);
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    showSessionPlannerToast(`${person.name} removed from this player board.`);
  }
  function openSessionPlannerPlayerBoardCustomPersonEditor(editor = {}) {
    local.sessionPlannerPlayerBoardCustomPersonEditor = {
      mode: editor.mode === "edit" ? "edit" : "add",
      personId: String(editor.personId || ""),
      position: editor.position || null,
    };
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function closeSessionPlannerPlayerBoardCustomPersonEditor() {
    local.sessionPlannerPlayerBoardCustomPersonEditor = null;
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function saveSessionPlannerPlayerBoardCustomPersonFromForm(form) {
    if (!canEditSessionPlanner()) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    const editor = local.sessionPlannerPlayerBoardCustomPersonEditor;
    if (!block || !editor) {
      return;
    }
    const formData = new FormData(form);
    const name = normalizeSessionPlannerPlayerBoardCustomPersonPromptValue(formData.get("name"));
    if (!name) {
      showSessionPlannerToast("Add a name first.", "error");
      return;
    }
    const role = normalizeSessionPlannerPlayerBoardCustomPersonPromptValue(formData.get("role"), 36);
    const kindInput = String(formData.get("kind") || "").trim();
    const kind = kindInput === "staff" ? "staff" : getSessionPlannerPlayerBoardCustomPersonKind(role, name);
    const people = getSessionPlannerPlayerBoardCustomPeople(block);
    if (editor.mode === "edit" && editor.personId) {
      const personIndex = people.findIndex((person) => person.id === editor.personId);
      if (personIndex < 0) {
        return;
      }
      people[personIndex] = {
        ...people[personIndex],
        name,
        role,
        kind,
      };
      block.playerBoardCustomPeople = people;
      markSessionPlannerBlockFieldsUpdated(block, ["playerBoardCustomPeople"]);
      local.sessionPlannerPlayerBoardCustomPersonEditor = null;
      writeSessionPlannerState();
      renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
      showSessionPlannerToast(`${name} updated.`);
      return;
    }
    const person = {
      id: createSessionPlannerStableId("player-board-person"),
      name,
      role,
      kind,
      createdAt: new Date().toISOString(),
    };
    block.playerBoardCustomPeople = [...people, person];
    block.playerBoardLayoutMode = "manual";
    if (!block.playerBoardPositions || typeof block.playerBoardPositions !== "object") {
      block.playerBoardPositions = {};
    }
    block.playerBoardPositions[person.id] = editor.position || { x: 50, y: 50 };
    markSessionPlannerBlockFieldsUpdated(block, [
      "playerBoardCustomPeople",
      "playerBoardLayoutMode",
      "playerBoardPositions",
    ]);
    local.sessionPlannerPlayerBoardCustomPersonEditor = null;
    setSessionPlannerPlayerBoardSelectedPlayers([person.id]);
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    showSessionPlannerToast(`${name} added to this player board.`);
  }
  function handleSessionPlannerPlayerBoardContextMenu(event) {
    if (event.target.closest?.("[data-session-player-board-person-editor]")) {
      return;
    }
    const board = event.target.closest?.("[data-session-player-board]");
    if (!board || !local.sessionPlannerPlayerBoardOpen) {
      return;
    }
    event.preventDefault();
    const token = event.target.closest?.("[data-session-player-board-token]");
    const playerId = token?.dataset?.sessionPlayerBoardToken || "";
    if (playerId && isSessionPlannerPlayerBoardCustomPersonId(playerId)) {
      openSessionPlannerPlayerBoardCustomPersonEditor({ mode: "edit", personId: playerId });
      return;
    }
    if (playerId) {
      openSessionPlannerPlayerBoardProfile(playerId);
      return;
    }
    openSessionPlannerPlayerBoardCustomPersonEditor({
      mode: "add",
      position: getSessionPlannerPlayerBoardContextPosition(event, board),
    });
  }
  async function resetSessionPlannerPlayerBoardPositions() {
    if (!canEditSessionPlanner()) {
      return;
    }
    const block = getSessionPlannerSelectedBlock();
    if (!block) {
      return;
    }
    const shouldReset = await confirmSessionPlannerAction({
      title: "Reset player board?",
      message: "This will move the players back to their starting positions and restore the player buttons.",
      confirmLabel: "Reset",
      tone: "warning",
    });
    if (!shouldReset) {
      return;
    }
    block.playerBoardLayoutMode = "auto";
    block.playerBoardPositions = {};
    block.playerBoardColors = {};
    markSessionPlannerBlockFieldsUpdated(block, ["playerBoardLayoutMode", "playerBoardPositions", "playerBoardColors"]);
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    showSessionPlannerToast("Players reset to starting positions and default buttons.");
  }

  return {
    closeSessionPlannerPlayerBoardCustomPersonEditor, getSessionPlannerPlayerBoardContextPosition,
    getSessionPlannerPlayerBoardCustomPersonKind, handleSessionPlannerPlayerBoardContextMenu,
    normalizeSessionPlannerPlayerBoardCustomPersonPromptValue,
    openSessionPlannerPlayerBoardCustomPersonEditor, removeSessionPlannerPlayerBoardCustomPerson,
    resetSessionPlannerPlayerBoardPositions, saveSessionPlannerPlayerBoardCustomPersonFromForm,
  };
}
