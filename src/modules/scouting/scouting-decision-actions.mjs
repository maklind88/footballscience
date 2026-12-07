import { defaultScoutingState, scoutingShadowSlots } from "./scouting-defaults.mjs";
import {
  cloneScoutingList,
  normalizeScoutingMyTeamSlots,
  normalizeScoutingRecordIds,
  normalizeScoutingText,
} from "./scouting-state.mjs";

function getScoutingDecisionSlotIds() {
  return new Set(scoutingShadowSlots.map((slot) => slot.id));
}

function getFirstScoutingDecisionSlotId() {
  return scoutingShadowSlots[0]?.id || "";
}

function normalizeScoutingDecisionLists(state = {}) {
  const lists = Array.isArray(state.lists) ? state.lists.map(cloneScoutingList).filter((list) => list.name) : [];
  return lists.length ? lists : [cloneScoutingList(defaultScoutingState.lists[0])];
}

function getScoutingDecisionShadowMetaKey(slotId = "", recordId = "") {
  return `${normalizeScoutingText(slotId, 40)}:${normalizeScoutingText(recordId, 160)}`;
}

function normalizeScoutingDecisionSlotRecordIds(value) {
  return normalizeScoutingRecordIds(Array.isArray(value) ? value : value ? [value] : []);
}

export function toggleScoutingFavoriteRecordId(state = {}, recordId = "") {
  const id = normalizeScoutingText(recordId, 160);
  if (!state || !id) {
    return { changed: false, favorite: false, recordId: id, reason: "empty" };
  }
  const currentIds = normalizeScoutingRecordIds(state.favoriteRecordIds);
  const favorite = !currentIds.includes(id);
  state.favoriteRecordIds = favorite
    ? [id, ...currentIds.filter((candidateId) => candidateId !== id)]
    : currentIds.filter((candidateId) => candidateId !== id);
  return { changed: true, favorite, recordId: id };
}

export function addScoutingRecordIdToDecisionList(state = {}, options = {}) {
  const id = normalizeScoutingText(options.recordId, 160);
  if (!state || !id) {
    return { changed: false, recordId: id, listId: "", reason: "empty" };
  }
  const lists = normalizeScoutingDecisionLists(state);
  const targetListId = normalizeScoutingText(options.listId, 120) || lists[0]?.id || "";
  const targetList = lists.find((list) => list.id === targetListId);
  if (!targetList) {
    state.lists = lists;
    return { changed: false, recordId: id, listId: targetListId, reason: "missing-list" };
  }
  const nextRecordIds = normalizeScoutingRecordIds([id, ...targetList.recordIds]);
  const changed = nextRecordIds.join("\u0000") !== normalizeScoutingRecordIds(targetList.recordIds).join("\u0000");
  state.lists = lists.map((list) => (list.id === targetListId ? cloneScoutingList({ ...list, recordIds: nextRecordIds }) : list));
  return { changed, recordId: id, listId: targetListId, reason: changed ? "updated" : "already-present" };
}

export function removeScoutingRecordIdFromDecisionList(state = {}, options = {}) {
  const id = normalizeScoutingText(options.recordId, 160);
  const listId = normalizeScoutingText(options.listId, 120);
  if (!state || !id || !listId) {
    return { changed: false, recordId: id, listId, reason: "empty" };
  }
  const lists = normalizeScoutingDecisionLists(state);
  const targetList = lists.find((list) => list.id === listId);
  if (!targetList) {
    state.lists = lists;
    return { changed: false, recordId: id, listId, reason: "missing-list" };
  }
  const currentRecordIds = normalizeScoutingRecordIds(targetList.recordIds);
  const nextRecordIds = currentRecordIds.filter((recordId) => recordId !== id);
  const changed = nextRecordIds.length !== currentRecordIds.length;
  state.lists = lists.map((list) => (
    list.id === listId ? cloneScoutingList({ ...list, recordIds: nextRecordIds }) : list
  ));
  return { changed, recordId: id, listId, reason: changed ? "updated" : "missing-record" };
}

export function createScoutingDecisionList(state = {}, name = "") {
  const listName = normalizeScoutingText(name, 80);
  if (!state || !listName) {
    return { changed: false, listId: "", reason: "empty" };
  }
  const lists = normalizeScoutingDecisionLists(state);
  const list = cloneScoutingList({ name: listName, recordIds: [] });
  state.lists = [list, ...lists];
  return { changed: true, listId: list.id };
}

export function deleteScoutingDecisionListById(state = {}, listId = "") {
  const id = normalizeScoutingText(listId, 120);
  if (!state || !id) {
    return { changed: false, listId: id, deletedList: null, reason: "empty" };
  }
  const lists = normalizeScoutingDecisionLists(state);
  const deletedList = lists.find((list) => list.id === id) || null;
  if (!deletedList) {
    state.lists = lists;
    return { changed: false, listId: id, deletedList: null, reason: "missing-list" };
  }
  const nextLists = lists.filter((list) => list.id !== id);
  state.lists = nextLists.length ? nextLists : [cloneScoutingList(defaultScoutingState.lists[0])];
  return { changed: true, listId: id, deletedList };
}

export function addScoutingRecordIdToShadowSlot(state = {}, options = {}) {
  const id = normalizeScoutingText(options.recordId, 160);
  const slotIds = getScoutingDecisionSlotIds();
  const slotId = normalizeScoutingText(options.slotId, 40) || normalizeScoutingText(state?.shadowXi?.selectedSlotId, 40) || getFirstScoutingDecisionSlotId();
  if (!state || !id || !slotIds.has(slotId)) {
    return { changed: false, recordId: id, slotId, reason: "empty" };
  }
  const shadowXi = state.shadowXi && typeof state.shadowXi === "object" ? state.shadowXi : {};
  const currentSlots = shadowXi.slots && typeof shadowXi.slots === "object" ? shadowXi.slots : {};
  const currentRecordIds = normalizeScoutingDecisionSlotRecordIds(currentSlots[slotId]);
  const nextRecordIds = [id, ...currentRecordIds.filter((candidateId) => candidateId !== id)];
  const metaKey = getScoutingDecisionShadowMetaKey(slotId, id);
  const currentMeta = shadowXi.meta && typeof shadowXi.meta === "object" ? shadowXi.meta : {};

  state.shadowXi = {
    ...shadowXi,
    slots: {
      ...currentSlots,
      [slotId]: nextRecordIds,
    },
    meta: {
      ...currentMeta,
      [metaKey]: {
        ...(currentMeta[metaKey] && typeof currentMeta[metaKey] === "object" ? currentMeta[metaKey] : {}),
        ...(options.meta && typeof options.meta === "object" ? options.meta : {}),
      },
    },
    selectedSlotId: slotId,
  };
  return { changed: true, recordId: id, slotId, metaKey };
}

export function reorderScoutingRecordIdInShadowSlot(state = {}, options = {}) {
  const id = normalizeScoutingText(options.recordId, 160);
  const beforeId = normalizeScoutingText(options.beforeRecordId, 160);
  const slotIds = getScoutingDecisionSlotIds();
  const slotId = normalizeScoutingText(options.slotId, 40);
  if (!state || !id || !slotIds.has(slotId)) {
    return { changed: false, recordId: id, slotId, reason: "empty" };
  }
  const shadowXi = state.shadowXi && typeof state.shadowXi === "object" ? state.shadowXi : {};
  const currentSlots = shadowXi.slots && typeof shadowXi.slots === "object" ? shadowXi.slots : {};
  const sourceSlotId =
    Object.keys(currentSlots).find((currentSlotId) => normalizeScoutingDecisionSlotRecordIds(currentSlots[currentSlotId]).includes(id)) || "";
  if (!sourceSlotId || (sourceSlotId === slotId && beforeId === id)) {
    return { changed: false, recordId: id, slotId, sourceSlotId, reason: "unchanged" };
  }

  const nextSlots = {};
  Object.entries(currentSlots).forEach(([currentSlotId, recordIds]) => {
    const normalizedSlotId = normalizeScoutingText(currentSlotId, 40);
    const filteredIds = normalizeScoutingDecisionSlotRecordIds(recordIds).filter((recordId) => recordId !== id);
    if (slotIds.has(normalizedSlotId) && filteredIds.length) {
      nextSlots[normalizedSlotId] = filteredIds;
    }
  });
  const nextRecordIds = normalizeScoutingRecordIds(nextSlots[slotId]);
  const beforeIndex = beforeId ? nextRecordIds.indexOf(beforeId) : -1;
  nextRecordIds.splice(beforeIndex >= 0 ? beforeIndex : nextRecordIds.length, 0, id);
  nextSlots[slotId] = nextRecordIds;
  state.shadowXi = {
    ...shadowXi,
    slots: nextSlots,
    selectedSlotId: slotId,
  };
  return { changed: true, recordId: id, slotId, sourceSlotId };
}

export function removeScoutingRecordIdFromShadowSlot(state = {}, options = {}) {
  const id = normalizeScoutingText(options.recordId, 160);
  const slotIds = getScoutingDecisionSlotIds();
  const slotId = normalizeScoutingText(options.slotId, 40);
  if (!state || !id || !slotIds.has(slotId)) {
    return { changed: false, recordId: id, slotId, reason: "empty" };
  }
  const shadowXi = state.shadowXi && typeof state.shadowXi === "object" ? state.shadowXi : {};
  const currentSlots = shadowXi.slots && typeof shadowXi.slots === "object" ? shadowXi.slots : {};
  const currentRecordIds = normalizeScoutingDecisionSlotRecordIds(currentSlots[slotId]);
  const nextRecordIds = currentRecordIds.filter((recordId) => recordId !== id);
  const nextSlots = { ...currentSlots };
  if (nextRecordIds.length) {
    nextSlots[slotId] = nextRecordIds;
  } else {
    delete nextSlots[slotId];
  }
  const metaKey = getScoutingDecisionShadowMetaKey(slotId, id);
  const currentMeta = shadowXi.meta && typeof shadowXi.meta === "object" ? shadowXi.meta : {};
  const nextMeta = { ...currentMeta };
  const hadMeta = Object.prototype.hasOwnProperty.call(nextMeta, metaKey);
  delete nextMeta[metaKey];
  if (currentRecordIds.length === nextRecordIds.length && !hadMeta) {
    return { changed: false, recordId: id, slotId, reason: "unchanged" };
  }
  state.shadowXi = {
    ...shadowXi,
    slots: nextSlots,
    meta: nextMeta,
    selectedSlotId: slotId,
  };
  return { changed: true, recordId: id, slotId, metaKey };
}

export function assignScoutingMyTeamPlayerIdToSlot(state = {}, options = {}) {
  const playerId = normalizeScoutingText(options.playerId, 160);
  const slotId = normalizeScoutingText(options.slotId, 40);
  const beforeId = normalizeScoutingText(options.beforePlayerId, 160);
  const slotIds = getScoutingDecisionSlotIds();
  if (!state || !playerId || !slotIds.has(slotId)) {
    return { changed: false, playerId, slotId, reason: "empty" };
  }
  const myTeam = state.myTeam && typeof state.myTeam === "object" ? state.myTeam : {};
  const currentSlots = normalizeScoutingMyTeamSlots(myTeam.slots, slotIds);
  const currentSlotId = Object.entries(currentSlots).find(([, playerIds]) => playerIds.includes(playerId))?.[0] || "";
  if (currentSlotId === slotId && beforeId === playerId) {
    state.myTeam = { ...myTeam, slots: currentSlots };
    return { changed: false, playerId, slotId, reason: "unchanged" };
  }

  const nextSlots = {};
  Object.entries(currentSlots).forEach(([currentSlot, playerIds]) => {
    const filteredIds = playerIds.filter((currentPlayerId) => currentPlayerId !== playerId);
    if (filteredIds.length) {
      nextSlots[currentSlot] = filteredIds;
    }
  });

  const targetStack = Array.isArray(nextSlots[slotId]) ? nextSlots[slotId].slice() : [];
  const beforeIndex = beforeId && beforeId !== playerId ? targetStack.indexOf(beforeId) : -1;
  if (beforeIndex >= 0) {
    targetStack.splice(beforeIndex, 0, playerId);
  } else {
    targetStack.push(playerId);
  }
  nextSlots[slotId] = normalizeScoutingRecordIds(targetStack);
  state.myTeam = {
    ...myTeam,
    slots: nextSlots,
  };
  return { changed: true, playerId, slotId };
}

export function removeScoutingMyTeamPlayerIdFromAllSlots(state = {}, playerId = "") {
  const id = normalizeScoutingText(playerId, 160);
  const slotIds = getScoutingDecisionSlotIds();
  if (!state || !id) {
    return { changed: false, playerId: id, reason: "empty" };
  }
  const myTeam = state.myTeam && typeof state.myTeam === "object" ? state.myTeam : {};
  const currentSlots = normalizeScoutingMyTeamSlots(myTeam.slots, slotIds);
  const nextSlots = {};
  let removed = false;
  Object.entries(currentSlots).forEach(([slotId, playerIds]) => {
    const filteredIds = playerIds.filter((currentPlayerId) => currentPlayerId !== id);
    if (filteredIds.length !== playerIds.length) {
      removed = true;
    }
    if (filteredIds.length) {
      nextSlots[slotId] = filteredIds;
    }
  });
  if (!removed) {
    state.myTeam = { ...myTeam, slots: currentSlots };
    return { changed: false, playerId: id, reason: "unchanged" };
  }
  state.myTeam = {
    ...myTeam,
    slots: nextSlots,
  };
  return { changed: true, playerId: id };
}

export function removeScoutingMyTeamPlayerIdFromSlot(state = {}, options = {}) {
  const id = normalizeScoutingText(options.playerId, 160);
  const slotId = normalizeScoutingText(options.slotId, 40);
  const slotIds = getScoutingDecisionSlotIds();
  if (!state || !slotIds.has(slotId)) {
    return { changed: false, playerId: id, slotId, reason: "empty" };
  }
  const myTeam = state.myTeam && typeof state.myTeam === "object" ? state.myTeam : {};
  const currentSlots = normalizeScoutingMyTeamSlots(myTeam.slots, slotIds);
  const currentPlayerIds = Array.isArray(currentSlots[slotId]) ? currentSlots[slotId] : [];
  if (!currentPlayerIds.length) {
    state.myTeam = { ...myTeam, slots: currentSlots };
    return { changed: false, playerId: id, slotId, reason: "unchanged" };
  }
  const nextSlots = { ...currentSlots };
  if (id) {
    const filteredIds = currentPlayerIds.filter((currentPlayerId) => currentPlayerId !== id);
    if (filteredIds.length === currentPlayerIds.length) {
      state.myTeam = { ...myTeam, slots: currentSlots };
      return { changed: false, playerId: id, slotId, reason: "unchanged" };
    }
    if (filteredIds.length) {
      nextSlots[slotId] = filteredIds;
    } else {
      delete nextSlots[slotId];
    }
  } else {
    delete nextSlots[slotId];
  }
  state.myTeam = {
    ...myTeam,
    slots: nextSlots,
  };
  return { changed: true, playerId: id, slotId };
}
