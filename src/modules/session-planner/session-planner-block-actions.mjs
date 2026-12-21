import { isSessionPlannerWarmUpBlock } from "./session-planner-medical-block-rules.mjs";
import { warmUpTemplateFields, newWarmUpTitle, unsetWarmUpMinutes } from "./session-planner-warm-up-write.mjs";

export function createSessionPlannerBlockActions({
  canEditWarmUp, confirmSessionPlannerAction, deps, ensureSessionPlannerSelectedSession,
  getSessionPlannerSelectedBlock, getSessionPlannerSelectedSession, goalkeeperSelection, local,
  preselectSessionPlannerGoalkeepers, renderSessionPlannerWorkspace, setSessionPlannerLibraryOpen,
  syncSessionPlannerSelectedBlockHistoryBaselines, tacticalFramesController, tacticalPlaybackController,
  writeWarmUpBlock,
}) {
  const {
    addSessionPlannerExerciseToLibraryFolder, canEditSessionPlanner, createSessionPlannerBlock,
    getScheduledSessionTitleForDate, markSessionPlannerBlockDeleted, markSessionPlannerBlockFieldsUpdated, ui,
    writeSessionPlannerState, getSessionPlannerPeriodizationBridge,
  } = deps;

  function selectSessionPlannerDate(dateValue) {
    if (!local.sessionPlannerState || !dateValue) {
      return;
    }
    tacticalPlaybackController.stop();
    tacticalFramesController.reset();
    if (local.sessionPlannerState.selectedDate !== dateValue) goalkeeperSelection.reset();
    local.sessionPlannerState.selectedDate = dateValue;
    getSessionPlannerPeriodizationBridge?.()?.close({ render: false });
    local.sessionPlannerLibraryOpen = false;
    local.sessionPlannerWarmUpLibraryOpen = false;
    local.sessionPlannerAddMenuOpen = false;
    local.sessionPlannerVisualPreviewOpen = false;
    local.sessionPlannerTacticalboardOpen = false;
    local.sessionPlannerPlayerBoardOpen = false;
    local.sessionPlannerPlayerBoardAssistantOpen = false;
    local.sessionPlannerPlayerBoardSelectedPlayerId = "";
    local.sessionPlannerPlayerBoardSelectedPlayerIds = [];
    local.sessionPlannerPlayerBoardSelectionState = null;
    local.sessionPlannerTacticalPendingPoint = null;
    getSessionPlannerSelectedSession();
    syncSessionPlannerSelectedBlockHistoryBaselines();
    renderSessionPlannerWorkspace({ resetDateStrip: true });
  }
  function selectSessionPlannerBlock(blockId) {
    const session = getSessionPlannerSelectedSession();
    if (!session.blocks.some((block) => block.id === blockId)) {
      return;
    }
    tacticalPlaybackController.stop();
    tacticalFramesController.reset();
    session.selectedBlockId = blockId;
    if (local.sessionPlannerPlayerBoardOpen) preselectSessionPlannerGoalkeepers(getSessionPlannerSelectedBlock());
    local.sessionPlannerAddMenuOpen = false;
    local.sessionPlannerVisualPreviewOpen = false;
    syncSessionPlannerSelectedBlockHistoryBaselines();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function getNewWarmUpId(session) {
    const deleted = local.sessionPlannerState.blockDeletionTombstones?.[session.date] || {};
    const prefix = `session-${session.date}-warm-up-`;
    let generation = 1;
    // Concurrent creates share an identity. A re-add must use a new identity after deletion.
    while (Object.hasOwn(deleted, `${prefix}${generation}`)) {
      generation += 1;
    }
    return `${prefix}${generation}`;
  }

  function addSessionPlannerBlock({ warmUp = false, template = null } = {}) {
    if (!(warmUp ? canEditWarmUp() : canEditSessionPlanner())) {
      return;
    }
    const session = ensureSessionPlannerSelectedSession();
    const existingWarmUp = warmUp ? session.blocks.find(isSessionPlannerWarmUpBlock) : null;
    const templateFields = template ? warmUpTemplateFields.filter((field) => Object.hasOwn(template, field)) : [];
    if (existingWarmUp) {
      if (template) {
        const fields = templateFields.filter((field) => existingWarmUp[field] !== template[field]);
        fields.forEach((field) => { existingWarmUp[field] = template[field]; });
        if (fields.length) {
          markSessionPlannerBlockFieldsUpdated(existingWarmUp, fields);
          writeWarmUpBlock(existingWarmUp, fields);
        }
        setSessionPlannerLibraryOpen(false, { render: false });
      }
      selectSessionPlannerBlock(existingWarmUp.id);
      return existingWarmUp;
    }
    const block = createSessionPlannerBlock({
      ...(warmUp ? { id: getNewWarmUpId(session) } : {}),
      label: warmUp ? "Warm Up" : `Block ${session.blocks.length + 1}`,
      title: warmUp ? newWarmUpTitle : "New Exercise",
      focus: "",
      minutes: warmUp ? unsetWarmUpMinutes : 15,
      intensity: warmUp ? 2 : 3,
      diagram: "empty",
      tacticalElements: [],
      ...(warmUp && template ? Object.fromEntries(templateFields.map((field) => [field, template[field]])) : {}),
    });
    if (warmUp) session.blocks.unshift(block);
    else session.blocks.push(block);
    session.selectedBlockId = block.id;
    local.sessionPlannerAddMenuOpen = false;
    if (warmUp) {
      if (template) setSessionPlannerLibraryOpen(false, { render: false });
      writeWarmUpBlock(block);
    } else {
      renumberSessionPlannerExerciseBlocks(session);
      writeSessionPlannerState();
    }
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    return block;
  }
  function renumberSessionPlannerExerciseBlocks(session) {
    if (!session?.blocks?.length) {
      return;
    }
    let exerciseNumber = 1;
    session.blocks.forEach((block) => {
      if (!isSessionPlannerWarmUpBlock(block) && /^Block\s+\d+$/i.test(String(block.label || ""))) {
        const nextLabel = `Block ${exerciseNumber}`;
        if (block.label !== nextLabel) {
          block.label = nextLabel;
          markSessionPlannerBlockFieldsUpdated(block, ["label"]);
        }
        exerciseNumber += 1;
      }
    });
  }
  function moveSessionPlannerBlock(blockId, direction) {
    if (!canEditSessionPlanner() || !direction) {
      return;
    }
    const session = ensureSessionPlannerSelectedSession();
    const currentIndex = session.blocks.findIndex((block) => block.id === blockId);
    const nextIndex = currentIndex + direction;
    if (
      currentIndex === -1 || nextIndex < 0 || nextIndex >= session.blocks.length ||
  isSessionPlannerWarmUpBlock(session.blocks[currentIndex]) || isSessionPlannerWarmUpBlock(session.blocks[nextIndex])
    ) {
      return;
    }
    const [block] = session.blocks.splice(currentIndex, 1);
    session.blocks.splice(nextIndex, 0, block);
    session.selectedBlockId = block.id;
    renumberSessionPlannerExerciseBlocks(session);
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function reorderSessionPlannerBlock(sourceBlockId, targetBlockId, placement = "before") {
    if (!canEditSessionPlanner() || !sourceBlockId || !targetBlockId || sourceBlockId === targetBlockId) {
      return;
    }
    const session = ensureSessionPlannerSelectedSession();
    const sourceIndex = session.blocks.findIndex((block) => block.id === sourceBlockId);
    const targetBlock = session.blocks.find((block) => block.id === targetBlockId);
    if (
      sourceIndex === -1 || !targetBlock ||
  isSessionPlannerWarmUpBlock(session.blocks[sourceIndex]) || isSessionPlannerWarmUpBlock(targetBlock)
    ) {
      return;
    }
    const [block] = session.blocks.splice(sourceIndex, 1);
    const targetIndex = session.blocks.findIndex((item) => item.id === targetBlock.id);
    const insertIndex = placement === "after" ? targetIndex + 1 : targetIndex;
    session.blocks.splice(insertIndex, 0, block);
    session.selectedBlockId = block.id;
    renumberSessionPlannerExerciseBlocks(session);
    writeSessionPlannerState();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function getSessionPlannerBlockDropPlacement(event, row) {
    const rect = row.getBoundingClientRect();
    return event.clientY > rect.top + rect.height / 2 ? "after" : "before";
  }
  function clearSessionPlannerBlockDragState() {
    local.sessionPlannerDraggedBlockId = "";
    ui.sessionPlannerWorkspace
      ?.querySelectorAll(".session-block-row.is-dragging, .session-block-row.is-drop-before, .session-block-row.is-drop-after")
      .forEach((row) => row.classList.remove("is-dragging", "is-drop-before", "is-drop-after"));
  }
  function clearSessionPlannerLibraryDragState() {
    local.sessionPlannerDraggedLibraryExerciseId = "";
    local.sessionPlannerLibraryPointerDrag = null;
    ui.sessionPlannerWorkspace
      ?.querySelectorAll(".session-library-item.is-dragging, .session-library-folder-card.is-drop-target")
      .forEach((element) => element.classList.remove("is-dragging", "is-drop-target"));
  }
  function updateSessionPlannerLibraryPointerDropTarget(clientX, clientY) {
    const target = document.elementFromPoint(clientX, clientY)?.closest?.("[data-session-library-folder-drop]");
    ui.sessionPlannerWorkspace
      ?.querySelectorAll(".session-library-folder-card.is-drop-target")
      .forEach((folderCard) => {
        if (folderCard !== target) {
          folderCard.classList.remove("is-drop-target");
        }
      });
    target?.classList.add("is-drop-target");
    return target || null;
  }
  function startSessionPlannerLibraryPointerDrag(event) {
    const item = event.target.closest?.("[data-session-library-drag-exercise]");
    if (!item || !canEditSessionPlanner() || event.button !== 0 || event.target.closest(".session-library-actions")) {
      return false;
    }
    local.sessionPlannerLibraryPointerDrag = {
      exerciseId: item.dataset.sessionLibraryDragExercise,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    };
    return true;
  }
  function updateSessionPlannerLibraryPointerDrag(event) {
    if (!local.sessionPlannerLibraryPointerDrag?.exerciseId) {
      return false;
    }
    const deltaX = Math.abs(event.clientX - local.sessionPlannerLibraryPointerDrag.startX);
    const deltaY = Math.abs(event.clientY - local.sessionPlannerLibraryPointerDrag.startY);
    if (!local.sessionPlannerLibraryPointerDrag.active && deltaX + deltaY < 10) {
      return true;
    }
    local.sessionPlannerLibraryPointerDrag.active = true;
    local.sessionPlannerDraggedLibraryExerciseId = local.sessionPlannerLibraryPointerDrag.exerciseId;
    ui.sessionPlannerWorkspace
      ?.querySelectorAll("[data-session-library-drag-exercise]")
      .forEach((item) => {
        if (item.dataset.sessionLibraryDragExercise === local.sessionPlannerDraggedLibraryExerciseId) {
          item.classList.add("is-dragging");
        }
      });
    updateSessionPlannerLibraryPointerDropTarget(event.clientX, event.clientY);
    event.preventDefault();
    return true;
  }
  function finishSessionPlannerLibraryPointerDrag(event) {
    if (!local.sessionPlannerLibraryPointerDrag?.exerciseId) {
      return false;
    }
    const dragState = local.sessionPlannerLibraryPointerDrag;
    const shouldDrop = Boolean(dragState.active);
    const folderDropTarget = shouldDrop ? updateSessionPlannerLibraryPointerDropTarget(event.clientX, event.clientY) : null;
    if (folderDropTarget) {
      local.sessionPlannerLibrarySuppressNextClick = true;
      addSessionPlannerExerciseToLibraryFolder(
        dragState.exerciseId,
        folderDropTarget.dataset.sessionLibraryFolderDrop
      );
    }
    clearSessionPlannerLibraryDragState();
    return shouldDrop;
  }
  async function deleteSessionPlannerBlock(blockId) {
    const date = local.sessionPlannerState?.selectedDate;
    let session = getSessionPlannerSelectedSession();
    let blockIndex = session.blocks.findIndex((block) => block.id === blockId);
    if (blockIndex === -1) {
      return;
    }
    const block = session.blocks[blockIndex];
    const warmUp = isSessionPlannerWarmUpBlock(block);
    const canDelete = warmUp ? canEditWarmUp : canEditSessionPlanner;
    if (!canDelete()) return;
    const exerciseName = block?.title || block?.label || "this exercise";
    const shouldDelete = await confirmSessionPlannerAction({
      title: warmUp ? "Delete warm up?" : "Delete exercise?",
      message: `Are you sure you want to delete "${exerciseName}" from this session?`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!shouldDelete || date !== local.sessionPlannerState?.selectedDate || !canDelete()) return;
    session = getSessionPlannerSelectedSession();
    blockIndex = session.blocks.findIndex((candidate) => candidate.id === blockId && isSessionPlannerWarmUpBlock(candidate) === warmUp);
    if (blockIndex < 0) return;
    session.blocks.splice(blockIndex, 1);
    markSessionPlannerBlockDeleted(session.date, blockId);
    if (session.selectedBlockId === blockId) {
      session.selectedBlockId = session.blocks[Math.min(blockIndex, session.blocks.length - 1)]?.id ?? "";
    }
    if (warmUp) {
      writeWarmUpBlock(block);
    } else {
      if (!session.blocks.length) session.title = getScheduledSessionTitleForDate(session.date) || "Session";
      renumberSessionPlannerExerciseBlocks(session);
      writeSessionPlannerState();
    }
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }

  return {
    addSessionPlannerBlock, clearSessionPlannerBlockDragState, clearSessionPlannerLibraryDragState,
    deleteSessionPlannerBlock, finishSessionPlannerLibraryPointerDrag, getSessionPlannerBlockDropPlacement,
    moveSessionPlannerBlock, renumberSessionPlannerExerciseBlocks, reorderSessionPlannerBlock,
    selectSessionPlannerBlock, selectSessionPlannerDate, startSessionPlannerLibraryPointerDrag,
    updateSessionPlannerLibraryPointerDrag, updateSessionPlannerLibraryPointerDropTarget,
  };
}
