import { playerProfileSaveFailureMessage } from "./player-profile-feedback.mjs";

export function createPlayerProfileEditor({
  deps, win, ui, call, getProfilesState, getEditScope, canEditPlayerProfiles, updatePlayerProfile,
}) {
  let autosaveTimer = 0;
  let autosaveLastSignature = "";
  let failedEdit = null;
  let newPlayerDraft = {};

  function getPlayerProfileFormSignature(form) {
    try {
      return form ? JSON.stringify(call("getPlayerProfileFormValues", form)) : "";
    } catch {
      return "";
    }
  }

  function updateEditSaveFeedback(form, failedPlayerId = "") {
    const feedback = form.querySelector?.("[data-player-profile-save-feedback]");
    failedEdit = failedPlayerId ? { form, scope: getEditScope(), playerId: failedPlayerId } : null;
    if (!feedback) return;
    feedback.hidden = !failedPlayerId;
    feedback.querySelector("p").textContent = failedPlayerId ? playerProfileSaveFailureMessage : "";
  }

  function savePlayerProfileEditForm(form) {
    if (!form || !canEditPlayerProfiles()) return null;
    if (failedEdit?.form === form && failedEdit.scope !== getEditScope()) return null;
    const values = call("getPlayerProfileFormValues", form);
    if (!values.playerId || getProfilesState()?.archivedPlayers?.some(({ id }) => id === values.playerId)) return null;
    const signature = JSON.stringify(values);
    if (signature && signature === autosaveLastSignature) {
      updateEditSaveFeedback(form);
      return { ok: true, skipped: true };
    }
    const result = updatePlayerProfile(values);
    if (result?.ok) {
      autosaveLastSignature = getPlayerProfileFormSignature(form);
      updateEditSaveFeedback(form);
    } else if (result?.saveFailed) {
      updateEditSaveFeedback(form, values.playerId);
    }
    return result;
  }

  function queuePlayerProfileAutosave(form, delayMs = 420) {
    if (!form || !canEditPlayerProfiles()) return;
    const editScope = getEditScope();
    win.clearTimeout(autosaveTimer);
    autosaveTimer = win.setTimeout(() => {
      autosaveTimer = 0;
      if (form.isConnected !== false && editScope === getEditScope()) savePlayerProfileEditForm(form);
    }, delayMs);
  }

  function flushPlayerProfileAutosave() {
    const form = ui.playerProfilesWorkspace?.querySelector("#playerProfileEditForm");
    win.clearTimeout(autosaveTimer);
    autosaveTimer = 0;
    return savePlayerProfileEditForm(form);
  }

  function readPlayerProfileNewPlayerDraft() {
    const form = ui.playerProfilesWorkspace?.querySelector("#playerProfileNewPlayerForm");
    if (!form) {
      return newPlayerDraft;
    }
    try {
      const data = new win.FormData(form);
      newPlayerDraft = {
        name: String(data.get("name") ?? "").trim(),
        number: String(data.get("number") ?? "").trim(),
        birthDate: String(data.get("birthDate") ?? "").trim(),
        position: String(data.get("position") ?? "").trim(),
        primaryRole: String(data.get("primaryRole") ?? "").trim(),
        rosterType: String(data.get("rosterType") ?? "").trim(),
        temporaryGroup: String(data.get("temporaryGroup") ?? "").trim(),
        temporaryFrom: String(data.get("temporaryFrom") ?? "").trim(),
        temporaryTo: String(data.get("temporaryTo") ?? "").trim(),
      };
    } catch {
      return newPlayerDraft;
    }
    return newPlayerDraft;
  }

  function resetNewPlayerDraft() {
    newPlayerDraft = {};
  }

  function setPlayerProfileAutosaveLastSignature(nextSignature) {
    autosaveLastSignature = nextSignature;
  }

  function shouldKeepFailedEdit(renderOptions) {
    if (!failedEdit) return false;
    // Keep the form available for a retry when a background refresh arrives.
    if (failedEdit.playerId === getProfilesState()?.selectedPlayerId &&
        failedEdit.form === ui.playerProfilesWorkspace.querySelector("#playerProfileEditForm") &&
        failedEdit.scope === getEditScope() && deps.getPlayerProfileModalOpen() &&
        renderOptions.canEdit !== false && canEditPlayerProfiles()) return true;
    failedEdit = null;
    autosaveLastSignature = "";
    return false;
  }

  return {
    flushPlayerProfileAutosave,
    getPlayerProfileFormSignature,
    queuePlayerProfileAutosave,
    readPlayerProfileNewPlayerDraft,
    resetNewPlayerDraft,
    savePlayerProfileEditForm,
    setPlayerProfileAutosaveLastSignature,
    shouldKeepFailedEdit,
  };
}
