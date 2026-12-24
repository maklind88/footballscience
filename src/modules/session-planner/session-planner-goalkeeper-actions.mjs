import { createSessionPlannerGoalkeeperSelection } from "./session-planner-goalkeeper-selection.mjs";
import { bindSessionGoalkeeperPlan } from "./session-goalkeeper-plan-controller.mjs";
import { createGoalkeeperLibrary } from "./session-goalkeeper-library.mjs";
import { getGoalkeeperPlanningContext } from "./session-goalkeeper-availability.mjs";
import { updateTeamGoalkeeperRequirement } from "./session-goalkeeper-requirements.mjs";

export function createSessionPlannerGoalkeeperActions({
  confirmSessionPlannerAction, deps, ensureSessionPlannerSelectedSession, getSessionPlannerAvailabilityItems,
  getSessionPlannerPlayerBoardPlayers, getSessionPlannerSelectedBlock, getSessionPlannerSelectedSession,
  local, renderSessionPlannerWorkspace, resizeSessionPlannerTextarea,
}) {
  const {
    canEditSessionPlanner, createSessionPlannerStableId, getPlatformAuthStore,
    getSessionPlannerPlayerBoardPlayerRoleProfile, isTemporaryPlayerProfile,
    markSessionPlannerBlockFieldsUpdated, showSessionPlannerToast, ui, win, writeSessionPlannerState,
  } = deps;

  const goalkeeperSelection = createSessionPlannerGoalkeeperSelection();
  const goalkeeperPlan = bindSessionGoalkeeperPlan({
    workspace: ui?.sessionPlannerWorkspace,
    getSession: getSessionPlannerSelectedSession,
    getGoalkeeperAvailability: (session) => getGoalkeeperPlanningData(session).goalkeeperAvailability,
    ensureSession: ensureSessionPlannerSelectedSession,
    canEdit: canEditSessionPlanner,
    write: () => writeSessionPlannerState({ goalkeeperPlan: true }),
    render: () => renderSessionPlannerWorkspace({ preserveDateStripScroll: true }),
    confirm: confirmSessionPlannerAction,
    createId: () => createSessionPlannerStableId("gk-exercise"),
    library: createGoalkeeperLibrary(deps),
    showToast: showSessionPlannerToast,
    resizeTextarea: resizeSessionPlannerTextarea,
    closeTeamMenus() {
      local.sessionPlannerAddMenuOpen = false;
    },
  });

  function getGoalkeeperPlanningData(session, includeRoster = false) {
    return getGoalkeeperPlanningContext(session.blocks, getSessionPlannerAvailabilityItems(session.date), {
      getRoleProfile: getSessionPlannerPlayerBoardPlayerRoleProfile,
      isTemporary: isTemporaryPlayerProfile,
      includeRoster,
    });
  }

  function changeSessionPlannerGoalkeeperRequirement(blockId, delta) {
    if (!canEditSessionPlanner() || goalkeeperPlan.getMode() !== "team") return;
    const session = getSessionPlannerSelectedSession();
    const blockIndex = session.blocks.findIndex((candidate) => candidate.id === blockId);
    if (blockIndex < 0) return;

    const { goalkeeperAvailability: availability } = getGoalkeeperPlanningData(session);
    const requirement = updateTeamGoalkeeperRequirement(session.blocks, blockId, delta, availability);
    if (!requirement) return;

    const previousBlock = session.blocks[blockIndex];
    const updatedBlock = { ...previousBlock, goalkeeperRequirement: requirement };
    markSessionPlannerBlockFieldsUpdated(updatedBlock, ["goalkeeperRequirement"]);
    session.blocks[blockIndex] = updatedBlock;
    if (!writeSessionPlannerState()) {
      const currentBlocks = getSessionPlannerSelectedSession().blocks;
      const currentIndex = currentBlocks.findIndex((block) => block.id === blockId);
      if (currentIndex >= 0) currentBlocks[currentIndex] = previousBlock;
      showSessionPlannerToast("The goalkeeper request could not be saved. Try again.", "warning");
    }
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }

  function getSessionPlannerGoalkeeperSelectionContext(block) {
    const session = getSessionPlannerSelectedSession();
    const user = getPlatformAuthStore?.()?.getCurrentUser?.();
    const scope = JSON.stringify([
      win?.footballScienceCentralState?.getReadScope?.() ?? "", user?.id, user?.teamId, session.date, session.id,
    ]);
    const eligibleIds = block ? getSessionPlannerPlayerBoardPlayers(block)
      .filter(({ player }) => !player.playerBoardCustom && !isTemporaryPlayerProfile(player) &&
        getSessionPlannerPlayerBoardPlayerRoleProfile(player).roleKey === "goalkeeper")
      .map(({ player }) => player.id) : [];
    return { scope, blocks: session.blocks, blockId: block?.id, eligibleIds };
  }

  function preselectSessionPlannerGoalkeepers(block) {
    local.sessionPlannerPlayerBoardSelectedPlayerIds = canEditSessionPlanner()
      ? goalkeeperSelection.open(getSessionPlannerGoalkeeperSelectionContext(block))
      : [];
  }

  function rememberSessionPlannerGoalkeeperSelection() {
    if (!canEditSessionPlanner()) return;
    const context = getSessionPlannerGoalkeeperSelectionContext(getSessionPlannerSelectedBlock());
    if (goalkeeperSelection.remember(context, local.sessionPlannerPlayerBoardSelectedPlayerIds)) {
      showSessionPlannerToast("Goalkeepers will be preselected in later blocks.");
    }
  }

  return {
    changeSessionPlannerGoalkeeperRequirement, getGoalkeeperPlanningData, goalkeeperPlan, goalkeeperSelection,
    preselectSessionPlannerGoalkeepers, rememberSessionPlannerGoalkeeperSelection,
  };
}
