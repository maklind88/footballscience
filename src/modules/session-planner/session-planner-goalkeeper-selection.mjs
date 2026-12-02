// Player Board highlights are local to the planning view, separate from the saved team setup.
export function createSessionPlannerGoalkeeperSelection() {
  let scope = "";
  let sourceBlockId = "";
  let sourceIds = [];
  let preselected = false;
  const overrides = new Map();

  function reset(nextScope = "") {
    scope = nextScope;
    sourceBlockId = "";
    sourceIds = [];
    preselected = false;
    overrides.clear();
  }

  function isLaterBlock(blocks, blockId) {
    const sourceIndex = blocks.findIndex((block) => block.id === sourceBlockId);
    return sourceIndex >= 0 && blocks.findIndex((block) => block.id === blockId) > sourceIndex;
  }

  function open({ scope: nextScope, blocks, blockId, eligibleIds }) {
    if (scope !== nextScope) reset(nextScope);
    preselected = false;
    if (!isLaterBlock(blocks, blockId)) return [];

    const ids = (overrides.get(blockId) ?? sourceIds).filter((id) => eligibleIds.includes(id));
    preselected = ids.length > 0;
    return ids;
  }

  function remember({ scope: nextScope, blocks, blockId, eligibleIds }, selectedIds) {
    if (scope !== nextScope) reset(nextScope);
    preselected = false;
    if (!blockId) return false;

    if (isLaterBlock(blocks, blockId)) {
      overrides.set(blockId, selectedIds.filter((id) => sourceIds.includes(id)));
      return false;
    }

    if (!eligibleIds.length || selectedIds.length !== eligibleIds.length ||
        !eligibleIds.every((id) => selectedIds.includes(id))) return false;

    const changed = blockId !== sourceBlockId || sourceIds.length !== eligibleIds.length ||
      !eligibleIds.every((id) => sourceIds.includes(id));
    sourceBlockId = blockId;
    sourceIds = eligibleIds;
    return changed && blocks.at(-1)?.id !== blockId;
  }

  return {
    open,
    reset,
    remember,
    markManualSelection: () => { preselected = false; },
    isPreselected: () => preselected,
  };
}
