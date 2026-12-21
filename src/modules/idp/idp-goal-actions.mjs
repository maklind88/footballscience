import { normalizeText } from "./domain/idp.models.mjs";
import { selectedPlayerIdFromState, persistedFocusId } from "./idp-player-payloads.mjs";
import { validateGoalLogging } from "./idp-goal-logging.mjs";

function persistedGoalId(goal = {}) {
  const id = normalizeText(goal?.id, 160);
  return id && !String(id).startsWith("legacy-goal-") ? id : "";
}

function numericFieldValue(value) {
  const text = normalizeText(value, 40);
  return text === "" ? "" : text;
}

export function createIdpGoalActions({ store, api, refreshSelectedPlayer }) {
  async function finishGoalWrite(playerId, message) {
    if (selectedPlayerIdFromState(store.getState()) !== playerId) return;
    let error = "";
    try {
      await refreshSelectedPlayer();
    } catch {
      error = `${message} Reload the player profile to see the update.`;
    }
    if (selectedPlayerIdFromState(store.getState()) === playerId) {
      store.setState({ ui: { actionMode: "", editGoalId: "", message: error ? "" : message, error } });
    }
  }

  async function saveGoal(formData) {
    const playerId = selectedPlayerIdFromState(store.getState());
    const detail = store.getState().playerDetail;
    const focusId = persistedFocusId({ id: formData.get("focusId") || "" });
    const goalId = persistedGoalId({ id: formData.get("goalId") || "" });
    const selectedRole = formData.get("goalRole") || "supporting";
    const isLeadership = selectedRole === "leadership";
    const existing = detail?.goals?.find((goal) => goal.id === goalId);
    const keepLeadership = isLeadership && (existing?.goalRole === "leadership" || existing?.category === "Leadership");
    const category = formData.get("category") || "Tactical";
    const payload = {
      id: goalId,
      playerId,
      focusId,
      goalRole: keepLeadership ? existing.goalRole : selectedRole,
      category: keepLeadership ? existing.category : isLeadership ? "Leadership" : category,
      title: formData.get("title") || "",
      description: formData.get("description") || "",
      metricLabel: formData.get("metricLabel") || "Coach observation",
      metricType: formData.get("metricType") || "observation",
      baselineValue: numericFieldValue(formData.get("baselineValue")),
      currentValue: numericFieldValue(formData.get("currentValue")),
      targetValue: numericFieldValue(formData.get("targetValue")),
      unit: formData.get("unit") || "",
      cadence: formData.get("cadence") || "weekly",
      dueOn: formData.get("dueOn") || "",
      status: formData.get("status") || "active",
    };
    const logging = formData.get("playerTracksAttempts");
    if (logging === "true" || logging === "false") payload.playerTracksAttempts = logging === "true";
    validateGoalLogging(payload, detail, existing);
    if (goalId) {
      await api.updateGoal({ ...payload, rowVersion: formData.get("rowVersion") });
    } else {
      await api.createGoal(payload);
    }
    const remindToShare = payload.playerTracksAttempts && ["active", "at_risk"].includes(payload.status);
    await finishGoalWrite(playerId, remindToShare
      ? "Goal saved. Share the focus first, then share this version of the goal to allow weekly attempts."
      : "Development goal saved.");
  }

  async function addGoalCheckin(formData) {
    const state = store.getState();
    const playerId = selectedPlayerIdFromState(state);
    const goalId = persistedGoalId({ id: formData.get("goalId") || "" });
    const goal = state.playerDetail?.goals?.find((item) => item.id === goalId);
    if (!playerId || !goalId || !goal) throw new Error("Development goal check-in could not be saved.");
    const result = await api.addGoalCheckin({
      playerId,
      goalId,
      checkinId: formData.get("submissionId"),
      rowVersion: goal.rowVersion,
      value: numericFieldValue(formData.get("value")),
      confidence: numericFieldValue(formData.get("confidence")),
      note: formData.get("note") || "",
      statusSnapshot: formData.get("statusSnapshot") || "",
      checkinOn: formData.get("checkinOn") || "",
    });
    if (selectedPlayerIdFromState(store.getState()) !== playerId) return;
    if (!result?.checkin?.id) throw new Error("Could not confirm this check-in. Check the goal before trying again.");
    const shareNote = result.refreshShare ? " Update the shared goal so the player can log weekly attempts." : "";
    if (!result.warning) {
      const message = result.backdated ? "Earlier check-in added. Current value unchanged." : "Goal check-in added.";
      return finishGoalWrite(playerId, message + shareNote);
    }
    let error = result.warning + shareNote;
    try {
      await refreshSelectedPlayer();
    } catch {
      error += " Reload the player profile to see the update.";
    }
    if (selectedPlayerIdFromState(store.getState()) === playerId) {
      store.setState({ ui: { actionMode: "", editGoalId: "", message: "", error } });
    }
  }

  async function archiveGoal(goalId = "") {
    const playerId = selectedPlayerIdFromState(store.getState());
    const safeGoalId = normalizeText(goalId, 160);
    const goal = (store.getState().playerDetail?.goals || []).find((item) => item.id === safeGoalId);
    if (!playerId || !goal?.id) throw new Error("Development goal could not be archived.");
    await api.archiveGoal({ id: goal.id, playerId, rowVersion: goal.rowVersion });
    store.setState({ ui: { actionMode: "", message: "Development goal archived." } });
    await refreshSelectedPlayer();
  }
  return { addGoalCheckin, archiveGoal, saveGoal };
}
