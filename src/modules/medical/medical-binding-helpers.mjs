export function callOptional(fn, ...args) {
  return typeof fn === "function" ? fn(...args) : undefined;
}

export function getStateValue(state = {}, key, fallback = undefined) {
  const getter = state[`get${key}`];
  return typeof getter === "function" ? getter() : fallback;
}

export function setStateValue(state = {}, key, value) {
  const setter = state[`set${key}`];
  if (typeof setter === "function") setter(value);
}

export function getMedicalState(state = {}) {
  return getStateValue(state, "MedicalState", { players: [], records: [], injuryPlans: [], selectedDate: "", selectedPlayerId: "", policy: null });
}

export function queryWorkspace(workspaceElement, selector) {
  return workspaceElement?.querySelector?.(selector) ?? null;
}

export function queryWorkspaceAll(workspaceElement, selector) {
  return Array.from(workspaceElement?.querySelectorAll?.(selector) ?? []);
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
