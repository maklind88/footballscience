// Navigation belongs to this workspace, not the clinical snapshot replaced by sync.
const selections = new WeakMap();

function readScope(workspace) {
  const bridge = workspace.ownerDocument?.defaultView?.footballScienceCentralState;
  return typeof bridge?.getReadScope === "function" ? bridge.getReadScope() : workspace;
}

export function selectMedicalProgram(workspace, plan) {
  const scope = readScope(workspace);
  if (!scope || !plan?.id || !plan.playerId) {
    selections.delete(workspace);
    return false;
  }
  selections.set(workspace, { scope, planId: plan.id, playerId: plan.playerId });
  return true;
}

export function getSelectedMedicalProgramId(workspace, activeCases) {
  const selection = selections.get(workspace);
  if (!selection) return "";
  const { scope, planId, playerId } = selection;
  if (scope !== readScope(workspace) || (activeCases && !activeCases.some(({ player, plan }) =>
    plan?.id === planId && player?.id === playerId && plan.playerId === playerId))) {
    selections.delete(workspace);
    return "";
  }
  return planId;
}
