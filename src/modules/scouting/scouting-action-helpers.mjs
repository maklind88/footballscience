export function normalizeText(deps = {}, value = "", limit = 160) {
  if (typeof deps.normalizeText === "function") {
    return deps.normalizeText(value, limit);
  }
  return String(value || "").trim().slice(0, limit);
}

export function getActionState(deps = {}) {
  const state = deps.ensureState?.();
  return state && typeof state === "object" ? state : null;
}

export function nowIso(deps = {}) {
  return normalizeText(deps, deps.now?.() || new Date().toISOString(), 40) || new Date().toISOString();
}

export function getTargets(deps = {}, state = getActionState(deps)) {
  return Array.isArray(deps.getTargets?.(state)) ? deps.getTargets(state) : Array.isArray(state?.targets) ? state.targets : [];
}

export function getTargetRecordId(deps = {}, target = {}) {
  return normalizeText(deps, target?.recordId, 160);
}

export function findTargetByRecordId(deps = {}, recordId = "", state = getActionState(deps)) {
  const id = normalizeText(deps, recordId, 160);
  return getTargets(deps, state).find((target) => getTargetRecordId(deps, target) === id) || null;
}

export function startActionPerformance(deps = {}, label = "", detail = {}) {
  return deps.startPerformance?.(label, detail) || { end() {} };
}
