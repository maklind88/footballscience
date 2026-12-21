export function getProfileState(deps = {}) {
  const state = deps.ensureState?.();
  return state && typeof state === "object" ? state : {};
}

export function getShadowRoles(deps = {}, state = {}, recordId = "") {
  const slots = Array.isArray(deps.getShadowSlots?.()) ? deps.getShadowSlots() : [];
  return slots.filter((slot) => {
    const recordIds = deps.getShadowSlotRecordIds?.(slot.id, state);
    return Array.isArray(recordIds) && recordIds.includes(recordId);
  });
}
