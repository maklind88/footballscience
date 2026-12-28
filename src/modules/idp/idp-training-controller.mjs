import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";

const eligibleRoles = new Set(["admin", "club-admin", "team-admin", "coach"]);

// Decisions are always read from the staff API. The transient presentation
// state is scoped by account, team and player, never persisted on this device.
export function trainingState(runtime, refresh = false) {
  const { currentUser: user, team, ui: elements } = runtime.context;
  const { ui, playerDetail } = runtime.store.getState();
  const playerId = ui.selectedPlayerId || "";
  if (!user?.id || !eligibleRoles.has(user.role) ||
    (playerId && (ui.profileView !== "player-board" || ui.linkedFocusId || playerDetail?.pending ||
      playerDetail?.profile?.playerId !== playerId || playerDetail?.profile?.status === "none"))) {
    runtime.training = null;
    return;
  }
  const key = JSON.stringify([user.id, user.role, team?.id, playerId]);
  if (runtime.training?.key !== key) runtime.training = { key, playerId, rows: [] };
  const state = runtime.training;
  const editing = ui.actionMode || ui.idpPlayerBoardOpen || ui.idpPlayerBoardPreviewOpen ||
    ui.idpPlayerBoardEditingInterventionId || elements.idpWorkspace?.querySelector?.(".idp-training-card details[open]");
  if (!state.loading && !state.saving && !editing && (!state.checked ||
      (refresh && Date.now() - state.checked >= 25000))) void load(runtime, state);
  return state;
}

async function load(runtime, state, message = "") {
  state.loading = true;
  try {
    const result = await runtime.api.loadTraining(state.playerId);
    state.rows = Array.isArray(result.rows) ? result.rows : [];
    state.recent = Array.isArray(result.recent) ? result.recent : [];
    state.error = message;
  } catch (error) {
    state.rows = [];
    state.recent = [];
    state.error = error.status === 403 ? "" : "Could not refresh IDP training.";
  } finally {
    state.checked = Date.now();
    state.loading = false;
    if (runtime.training === state) runtime.paint(runtime);
  }
}

function reviewData(panel) {
  const value = name => panel.querySelector('[name="' + name + '"]')?.value || "";
  const minutes = panel.querySelector('[name="actualMinutes"]');
  if (!minutes?.reportValidity()) return null;
  return { rating: value("rating"), note: value("note"), clipId: value("clipId"),
    measurement: value("measurement"), actualMinutes: Number(value("actualMinutes")) };
}

async function save(runtime, state, panel, action) {
  if (state.saving || state.loading) return;
  const row = state.rows.find(item => item.activityId === panel?.dataset.activity && item.version === panel?.dataset.version);
  if (!row?.canManage || row.playerId !== state.playerId) return;
  const body = {
    decision: action === "review" ? "completed" : action, activityId: row.activityId,
    version: row.version, exerciseId: row.card.id, focusId: row.focusId,
  };
  if (action === "changed" && row.status !== "removed") {
    const selected = row.alternatives[panel.querySelector('[name="exercise"]')?.value];
    if (!selected) return;
    body.exerciseId = selected.id;
    body.focusId = selected.focusId;
  }
  if (action === "review") {
    const data = reviewData(panel);
    if (!data) return;
    Object.assign(body, data);
  }
  if (action === "approved") {
    body.confirmed = await confirmPlatformAction({
      win: runtime.context.win, eyebrow: "Player Board", title: "Approve this exercise?",
      message: "Confirm " + row.skill + " for this session. Check the player is cleared, the minutes fit and a coach is available. Check again before training.",
      confirmLabel: "Approve", tone: "default",
    });
    if (!body.confirmed || !panel.isConnected) return;
  }
  if (runtime.training !== state || !runtime.context.canEdit() || state.saving) return;
  state.saving = true;
  panel.setAttribute("aria-busy", "true");
  let message = "";
  try {
    await runtime.api.decideTraining(row.playerId, body);
    runtime.context.win.dispatchEvent?.(new CustomEvent("fs:idp-training-changed"));
  } catch (error) {
    message = error?.message || "Could not save this decision.";
  } finally {
    state.saving = false;
    panel.removeAttribute("aria-busy");
  }
  if (runtime.training === state) {
    state.selected = row.activityId;
    state.showBank = false;
    await load(runtime, state, message);
  } else if (runtime.training) {
    runtime.training.checked = 0;
    runtime.paint(runtime);
  }
}

export function handleTrainingClick(event, runtime) {
  const state = runtime?.training;
  if (!state || !state.playerId) return false;
  const target = event.target;
  if (target.closest?.("[data-idp-board-select],[data-idp-board-edit-details],[data-idp-board-new]")) state.showBank = true;
  const trigger = target.closest?.("[data-idp-training]");
  if (!trigger) return false;
  event.preventDefault();
  const action = trigger.dataset.idpTraining;
  if (action === "retry") void load(runtime, state);
  else if (["bank", "diagram", "slot"].includes(action)) {
    state.showBank = action === "bank";
    if (action === "slot") state.selected = state.rows[trigger.dataset.slot]?.activityId;
    runtime.paint(runtime);
  } else void save(runtime, state, trigger.closest(".idp-training-card"), action);
  return true;
}
