import { normalizeText, getActionState, startActionPerformance } from "./scouting-action-helpers.mjs";
import {
  addScoutingRecordIdToDecisionList,
  createScoutingDecisionList,
  deleteScoutingDecisionListById,
} from "./scouting-decision-actions.mjs";

function canMutate(deps = {}) {
  return deps.canEdit?.() === true;
}

function finishWrite(deps = {}) {
  deps.writeState?.();
  deps.refreshWorkspaceAfterLocalMutation?.({ preserveFocus: true });
}

export function createScoutingListsActions(deps = {}) {
  function addComparedPlayers(listId) {
    if (!canMutate(deps)) return { changed: false, status: "blocked" };
    const state = getActionState(deps);
    const list = state?.lists?.find((entry) => entry.id === listId);
    if (!list) return { changed: false, status: "missing-list" };
    const selected = new Set((state.comparisonLab?.playerIds || []).filter(Boolean).slice(0, 4));
    const ids = [...selected].filter((id) => !list.recordIds.includes(id));
    if (!ids.length) return { changed: false, status: "already-present" };
    for (const id of ids.reverse()) {
      const record = deps.getRecordById?.(id);
      if (record) deps.rememberRecordSnapshot?.(record, state, { includeAnalysis: false });
      addScoutingRecordIdToDecisionList(state, { recordId: id, listId });
    }
    finishWrite(deps);
    return { changed: true, count: ids.length, status: "updated" };
  }

  function addRecordToList(recordId, listId) {
    const perf = startActionPerformance(deps, "list.add", { recordId, listId });
    if (!canMutate(deps)) {
      perf.end({ status: "blocked" });
      return { changed: false, status: "blocked" };
    }
    const state = getActionState(deps);
    const id = normalizeText(deps, recordId, 160);
    if (!state || !id) {
      perf.end({ status: "empty" });
      return { changed: false, recordId: id, status: "empty" };
    }
    const targetListId = normalizeText(deps, listId, 120) || state.lists?.[0]?.id;
    const record = deps.getRecordById?.(id);
    if (record) {
      deps.rememberRecordSnapshot?.(record, state);
    }
    const mutation = addScoutingRecordIdToDecisionList(state, { recordId: id, listId: targetListId });
    if (!mutation.changed) {
      perf.end({ status: mutation.reason || "unchanged" });
      return { ...mutation, status: mutation.reason || "unchanged" };
    }
    finishWrite(deps);
    perf.end({ status: "updated" });
    return { ...mutation, status: "updated" };
  }

  function createList(name) {
    if (!canMutate(deps)) {
      return { changed: false, status: "blocked" };
    }
    const listName = normalizeText(deps, name, 80);
    if (!listName) {
      return { changed: false, status: "empty" };
    }
    const state = getActionState(deps);
    if (!state) {
      return { changed: false, status: "empty" };
    }
    const mutation = createScoutingDecisionList(state, listName);
    if (!mutation.changed) {
      return { ...mutation, status: mutation.reason || "unchanged" };
    }
    finishWrite(deps);
    return { ...mutation, status: "updated" };
  }

  async function deleteList(listId) {
    if (!canMutate(deps)) {
      return { changed: false, status: "blocked" };
    }
    const state = getActionState(deps);
    const id = normalizeText(deps, listId, 120);
    const list = state?.lists?.find((item) => item.id === id);
    if (!state || !id || !list) {
      return { changed: false, listId: id, status: "empty" };
    }
    const scope = deps.getConfirmationScope?.();
    const confirmed = await deps.confirm?.({
      eyebrow: "Scouting",
      title: "Delete scouting list?",
      message: `"${list.name}" will be removed. Players stay in the scouting database.`,
      confirmLabel: "Delete list",
      tone: "danger",
    });
    if (confirmed !== true) {
      return { changed: false, listId: id, status: "cancelled" };
    }
    if (!canMutate(deps) || scope !== deps.getConfirmationScope?.() || getActionState(deps) !== state
      || !state.lists.includes(list)) {
      return { changed: false, listId: id, status: "blocked" };
    }
    const mutation = deleteScoutingDecisionListById(state, id);
    if (!mutation.changed) {
      return { ...mutation, status: mutation.reason || "unchanged" };
    }
    finishWrite(deps);
    return { ...mutation, status: "updated" };
  }

  return {
    addComparedPlayers,
    addRecordToList,
    createList,
    deleteList,
  };
}
