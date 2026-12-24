import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { createScopedTextDraftStore } from "../../core/scoped-text-draft-store.mjs";
import { createSquadAvailabilityPeriodControls } from "./squad-availability-period-controls.mjs";
import { handleSquadHistoryFilter } from "./squad-profile-history-renderer.mjs";
import { closeSecondaryRolePopover, prepareSecondaryRolePopover, syncSecondaryRoleExpanded, updateSecondaryRolePopover } from "./squad-secondary-role-popover.mjs";

export const playerProfileTextDraftStorageKey = "football-player-profile-text-drafts-v1";

function callOptional(fn, ...args) {
  return typeof fn === "function" ? fn(...args) : undefined;
}

function getWorkspace(deps = {}) {
  return deps.workspaceElement ?? null;
}

function getStateValue(state = {}, key, fallback = undefined) {
  const getter = state[`get${key}`];
  return typeof getter === "function" ? getter() : fallback;
}

function setStateValue(state = {}, key, value) {
  const setter = state[`set${key}`];
  if (typeof setter === "function") {
    setter(value);
  }
}

function scheduleUiTask(win, callback) {
  if (typeof win?.requestAnimationFrame === "function") {
    win.requestAnimationFrame(callback);
    return;
  }
  if (typeof win?.setTimeout === "function") {
    win.setTimeout(callback, 0);
    return;
  }
  callback();
}

function isTextEditingField(field) {
  if (!field) return false;
  if (field.tagName === "TEXTAREA") return true;
  if (field.tagName !== "INPUT") return false;
  return !new Set(["checkbox", "color", "date", "file", "hidden", "number", "radio", "range", "time"]).has(
    String(field.type || "text").toLowerCase()
  );
}

function syncNewPlayerTemporaryFields(form, rosterType) {
  if (!form) {
    return;
  }
  const normalizedRosterType = String(rosterType || "squad").trim().toLowerCase();
  const temporaryFields = form.querySelector?.("[data-player-profile-new-temporary-fields]");
  form.dataset.playerProfileNewRosterType = normalizedRosterType;
  if (temporaryFields) {
    temporaryFields.hidden = normalizedRosterType === "squad";
  }
}

function getDialogFocusableElements(dialog) {
  return Array.from(dialog?.querySelectorAll?.(
    'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), details > summary:first-of-type, [tabindex]:not([tabindex="-1"])'
  ) || []).filter((element) =>
    element.getAttribute?.("aria-hidden") !== "true" && !element.closest?.("[hidden]")
    && (!element.getClientRects || element.getClientRects().length > 0)
  );
}

export function bindPlayerProfileRuntimeBindings(deps = {}) {
  const workspaceElement = getWorkspace(deps);
  if (!workspaceElement?.addEventListener) {
    return {};
  }

  const {
    actions = {},
    helpers = {},
    state = {},
    win = globalThis,
  } = deps;

  const renderWorkspace = actions.renderPlayerProfilesWorkspace ?? (() => {});
  const renderRosterListOnly = actions.renderPlayerProfilesRosterListOnly ?? (() => {});
  const availabilityPeriodControls = createSquadAvailabilityPeriodControls(renderRosterListOnly);
  const canEdit = actions.canEditPlayerProfiles ?? (() => false);
  const textDraftStore = createScopedTextDraftStore({
    storage: win?.sessionStorage,
    storageKey: playerProfileTextDraftStorageKey,
    getScope: deps.getDraftScope,
    setTimeout: win?.setTimeout?.bind(win),
    clearTimeout: win?.clearTimeout?.bind(win),
  });
  let lastDialogTrigger = { kind: "", playerId: "" };
  let archiveChangeInProgress = false;

  const getTextDraftContext = (field) => {
    const form = field?.closest?.("#playerProfileEditForm");
    const playerId = form?.elements?.playerId?.value || form?.querySelector?.('[name="playerId"]')?.value || "";
    const fieldName = field?.name || "";
    return playerId && fieldName ? { field: fieldName, recordId: playerId } : null;
  };

  const recordTextDraft = (field) => {
    const context = getTextDraftContext(field);
    if (!context) return false;
    return textDraftStore.record(context, field.value, field.dataset.playerProfileDraftBaseValue ?? field.value);
  };

  const restoreTextDraft = (field) => {
    if (!isTextEditingField(field)) return false;
    const context = getTextDraftContext(field);
    if (!context) return false;
    const result = textDraftStore.restore(context, field.value);
    if (result.status === "restore") field.value = result.value;
    field.dataset.playerProfileDraftBaseValue = field.value;
    field.toggleAttribute?.("data-player-profile-draft-conflict", result.status === "conflict");
    return result.status === "restore";
  };

  const focusOpenDialog = () => scheduleUiTask(win, () => {
    const dialog = workspaceElement.querySelector?.('[role="dialog"][aria-modal="true"]');
    const closeButton = dialog?.querySelector?.(".squad-profile-modal-close");
    (closeButton || dialog)?.focus?.({ preventScroll: true });
  });

  const restoreDialogTriggerFocus = () => scheduleUiTask(win, () => {
    if (lastDialogTrigger.kind === "new") {
      workspaceElement.querySelector?.("[data-player-profile-new-open]")?.focus?.({ preventScroll: true });
      return;
    }
    if (lastDialogTrigger.kind === "player" && lastDialogTrigger.playerId) {
      Array.from(workspaceElement.querySelectorAll?.("[data-player-profile-select]") || [])
        .find((row) => row.dataset?.playerProfileSelect === lastDialogTrigger.playerId)
        ?.focus?.({ preventScroll: true });
    }
  });

  const closePlayerDialog = () => {
    if (callOptional(actions.closePlayerProfileModal) !== false) restoreDialogTriggerFocus();
  };

  const closeNewPlayerDialog = () => {
    callOptional(actions.closePlayerProfileNewPlayerModal);
    restoreDialogTriggerFocus();
  };

  const focusArchiveView = () => scheduleUiTask(win, () => {
    workspaceElement.querySelector?.("[data-player-profile-archive-view]")?.focus?.({ preventScroll: true });
  });

  const changePlayerArchive = async (button) => {
    if (archiveChangeInProgress || !actions.canManagePlayerArchive?.()) return;
    callOptional(actions.ensurePlayerProfilesState);
    const playerId = button.dataset.playerProfileArchiveId;
    const archive = button.dataset.playerProfileArchiveAction === "archive";
    const profiles = getStateValue(state, "PlayerProfilesState");
    const players = archive ? profiles?.players : profiles?.archivedPlayers;
    const player = players?.find((candidate) => candidate.id === playerId);
    if (!player || (archive && callOptional(actions.flushPlayerProfileAutosave)?.saveFailed)) return;

    archiveChangeInProgress = true;
    try {
      const confirmed = await confirmPlatformAction({
        eyebrow: "Squad Room",
        title: archive ? "Archive player?" : "Restore player?",
        message: archive
          ? `${player.name} will move to the archive. Their profile and history will remain available there.`
          : `${player.name} will return to the active squad with their existing profile and history.`,
        confirmLabel: archive ? "Archive player" : "Restore player",
        tone: archive ? "warning" : "default",
        win,
      });
      if (!confirmed) return;
      if (await actions.changePlayerArchive?.(player.id, archive)) {
        setStateValue(state, "PlayerProfileModalOpen", false);
        renderWorkspace(archive ? "Player archived on this device." : "Player restored on this device.");
        focusArchiveView();
        return;
      }
      const feedback = workspaceElement.querySelector?.("[data-player-profile-archive-feedback]");
      if (feedback) {
        feedback.textContent = archive ? "The player could not be archived." : "The player could not be restored.";
        feedback.hidden = false;
      }
    } finally {
      archiveChangeInProgress = false;
    }
  };

  const onClick = async (event) => {
    if (availabilityPeriodControls.click(event) || prepareSecondaryRolePopover(event) || handleSquadHistoryFilter(event)) return;
    const retrySave = event.target.closest("[data-player-profile-retry-save]");
    if (retrySave) {
      const result = actions.savePlayerProfileEditForm?.(retrySave.closest("#playerProfileEditForm"));
      if (result?.ok) renderWorkspace();
      return;
    }
    if (event.target.matches("[data-player-profile-modal-overlay]") || event.target.closest("[data-player-profile-modal-close]")) {
      closePlayerDialog();
      return;
    }
    if (
      event.target.matches("[data-player-profile-new-modal-overlay]") ||
      event.target.closest("[data-player-profile-new-modal-close]")
    ) {
      closeNewPlayerDialog();
      return;
    }
    if (event.target.closest("[data-player-profile-new-open]")) {
      lastDialogTrigger = { kind: "new", playerId: "" };
      callOptional(actions.openPlayerProfileNewPlayerModal);
      focusOpenDialog();
      return;
    }
    if (event.target.closest("[data-player-profile-archive-view]")) {
      const archivedView = getStateValue(state, "PlayerProfilesRosterFilter") === "archived";
      setStateValue(state, "PlayerProfilesRosterFilter", archivedView ? "all" : "archived");
      renderWorkspace();
      focusArchiveView();
      return;
    }
    if (event.target.closest("[data-player-profile-archive-season-retry]")) {
      void actions.refreshArchivedPlayerSeasons?.();
      return;
    }
    const archiveAction = event.target.closest("[data-player-profile-archive-action]");
    if (archiveAction) {
      await changePlayerArchive(archiveAction);
      return;
    }
    const tabButton = event.target.closest("[data-player-profile-tab]");
    if (tabButton) {
      if (callOptional(actions.flushPlayerProfileAutosave)?.saveFailed) return;
      setStateValue(state, "PlayerProfileActiveTab", helpers.normalizePlayerProfileTab?.(tabButton.dataset.playerProfileTab));
      renderWorkspace();
      setStateValue(state, "PlayerProfileAutosaveLastSignature", helpers.getPlayerProfileFormSignature?.(workspaceElement.querySelector("#playerProfileEditForm")));
      workspaceElement.querySelector('.squad-profile-tabs [aria-current="true"]')?.focus({ preventScroll: true });
      return;
    }
    if (event.target.closest("[data-squad-data-export]")) {
      callOptional(actions.exportSquadDataFoundationJson);
      return;
    }
    if (event.target.closest("[data-squad-session-export]")) {
      callOptional(actions.exportSquadSessionPlannerCsv);
      return;
    }
    if (event.target.closest("[data-squad-data-import-open]")) {
      if (!canEdit()) {
        renderWorkspace({
          status: "warning",
          lines: ["Your role cannot import player profile changes."],
        });
        return;
      }
      workspaceElement.querySelector("[data-squad-data-import-file]")?.click();
      return;
    }
    const applyImportButton = event.target.closest("[data-player-profile-import-apply]");
    if (applyImportButton) {
      if (!canEdit()) {
        renderWorkspace({
          status: "warning",
          lines: ["Your role cannot apply player profile imports."],
        });
        return;
      }
      const pendingImport = getStateValue(state, "PendingPlayerProfileImportPlan", null);
      if (!pendingImport || !pendingImport.canApply) {
        renderWorkspace({
          status: "warning",
          lines: ["No pending import was available to apply."],
        });
        return;
      }
      const result = actions.importSquadDataFoundationPayload?.({}, { apply: true, plan: pendingImport });
      if (!result?.canApply) setStateValue(state, "PendingPlayerProfileImportPlan", null);
      renderWorkspace(actions.buildPlayerProfileImportFeedback?.(result));
      return;
    }
    const undoImportButton = event.target.closest("[data-player-profile-import-undo]");
    if (undoImportButton) {
      renderWorkspace(actions.applyPlayerProfileImportUndo?.());
      return;
    }
    const undoHistoryButton = event.target.closest("[data-player-profile-import-undo-history]");
    if (undoHistoryButton) {
      const requestedIndex = Number(undoHistoryButton.dataset?.playerProfileImportUndoHistory);
      if (!Number.isFinite(requestedIndex) || requestedIndex !== 0) {
        renderWorkspace({
          status: "warning",
          lines: ["Only the latest import snapshot can be undone from this view."],
        });
        return;
      }
      renderWorkspace(actions.applyPlayerProfileImportUndo?.());
      return;
    }
    const cancelImportButton = event.target.closest("[data-player-profile-import-cancel]");
    if (cancelImportButton) {
      const pendingImport = getStateValue(state, "PendingPlayerProfileImportPlan", null);
      setStateValue(state, "PendingPlayerProfileImportPlan", null);
      renderWorkspace({
        status: "warning",
        lines: ["Import preview cancelled before applying changes."],
        items: pendingImport?.rows
          ? pendingImport.rows.slice(0, 8).map(
            (entry) => `Row ${entry.row}: ${String(entry.action || "skip").toUpperCase()} ${entry.playerName || "Unknown"} (${entry.message || "skipped"})`
          )
          : [],
      });
      return;
    }
    const temporaryToggle = event.target.closest("[data-squad-temporary-toggle]");
    if (temporaryToggle) {
      event.preventDefault();
      event.stopPropagation();
      setStateValue(state, "PlayerProfilesTemporarySectionCollapsed", !getStateValue(state, "PlayerProfilesTemporarySectionCollapsed", true));
      renderRosterListOnly();
      return;
    }
    if (event.target.closest("[data-squad-idp-link]")) return;
    const selectButton = event.target.closest("[data-player-profile-select]");
    if (selectButton) {
      lastDialogTrigger = { kind: "player", playerId: selectButton.dataset.playerProfileSelect || "" };
      callOptional(actions.openPlayerProfileModal, selectButton.dataset.playerProfileSelect);
      focusOpenDialog();
      return;
    }
    const removeButton = event.target.closest("[data-player-profile-remove]");
    if (!removeButton) return;
    if (!actions.isCurrentPlatformUserAdmin?.()) {
      renderWorkspace({ status: "warning", lines: ["Only team admins can remove players from Squad Room."] });
      return;
    }
    callOptional(actions.ensurePlayerProfilesState);
    const player = getStateValue(state, "PlayerProfilesState", { players: [] }).players.find((candidate) => candidate.id === removeButton.dataset.playerProfileRemove);
    const confirmed = player
      ? await confirmPlatformAction({
          eyebrow: "Squad Room",
          title: "Remove player?",
          message: `Remove ${player.name} from Player Profiles?`,
          confirmLabel: "Remove",
          tone: "danger",
          win,
        })
      : false;
    if (player && confirmed) {
      const removed = actions.removePlayerProfile?.(player.id);
      if (removed) {
        setStateValue(state, "PlayerProfileModalOpen", false);
        setStateValue(state, "PlayerProfileNewPlayerModalOpen", false);
      }
      renderWorkspace(removed ? "Player removed on this device." : { status: "error", lines: ["Player removal could not be confirmed."] });
    }
  };

  const onInput = (event) => {
    if (availabilityPeriodControls.input(event)) return;
    const searchInput = event.target.closest("[data-player-profile-search]");
    if (searchInput) {
      setStateValue(state, "PlayerProfilesSearchQuery", searchInput.value);
      renderRosterListOnly();
      return;
    }
    const editForm = event.target.closest("#playerProfileEditForm");
    if (editForm) {
      const label = event.target.type === "range" ? event.target.closest("label")?.querySelector("strong") : null;
      if (label) label.textContent = `${event.target.value}/5`;
      // The form itself remains the draft while a coach is typing. Waiting
      // for the native change/blur or explicit submit avoids a central write
      // for every pause between keystrokes.
      if (isTextEditingField(event.target)) recordTextDraft(event.target);
    }
  };

  const onFocusin = (event) => {
    if (event.target.closest?.("#playerProfileEditForm")) restoreTextDraft(event.target);
  };

  const onFocusout = (event) => {
    if (event.target.closest?.("#playerProfileEditForm") && isTextEditingField(event.target)) textDraftStore.flush();
  };

  const onChange = (event) => {
    const newPlayerForm = event.target.closest("#playerProfileNewPlayerForm");
    if (newPlayerForm && event.target.matches('select[name="rosterType"]')) {
      syncNewPlayerTemporaryFields(newPlayerForm, event.target.value);
      return;
    }
    const playerPhotoInput = event.target.closest("[data-player-profile-photo-upload]");
    if (playerPhotoInput) {
      const playerId = playerPhotoInput.dataset.playerProfilePhotoUpload || "";
      const file = playerPhotoInput.files?.[0] ?? null;
      playerPhotoInput.value = "";
      if (actions.flushPlayerProfileAutosave?.()?.saveFailed) return;
      if (typeof actions.uploadPlayerProfilePhoto === "function") {
        void actions.uploadPlayerProfilePhoto(playerId, file);
      } else {
        callOptional(actions.handlePhotoInput, playerPhotoInput);
      }
      return;
    }
    const editForm = event.target.closest("#playerProfileEditForm");
    if (editForm) {
      if (
        event.target.matches('select[name="rosterType"]')
        || event.target.matches('select[name="status"]')
        || event.target.matches('select[name="squadStatus"]')
      ) {
        const result = actions.savePlayerProfileEditForm?.(editForm);
        if (result?.ok) {
          renderWorkspace();
        } else if (result && !result.saveFailed) {
          renderWorkspace(actions.buildPlayerProfileOperationFeedback?.(result, "Player profile could not be saved."));
        }
        return;
      }
      updateSecondaryRolePopover(editForm, event.target);
      actions.queuePlayerProfileAutosave?.(editForm, 0);
      return;
    }
    const importInput = event.target.closest("[data-squad-data-import-file]");
    if (importInput) {
      const file = importInput.files?.[0] ?? null;
      importInput.value = "";
      actions.importSquadDataFoundationFile?.(file);
      return;
    }
    const roleGroupFilter = event.target.closest("[data-player-profile-role-group-filter]");
    const archiveSeasonFilter = event.target.closest("[data-player-profile-archive-season]");
    if (archiveSeasonFilter) {
      actions.selectArchivedPlayerSeason?.(archiveSeasonFilter.value);
      return;
    }
    if (roleGroupFilter) {
      setStateValue(state, "PlayerProfilesRoleGroupFilter", roleGroupFilter.value);
      renderRosterListOnly();
    }
  };

  const onKeydown = (event) => {
    if (availabilityPeriodControls.keydown(event) || closeSecondaryRolePopover(event, workspaceElement)) return;
    if (event.key === "Escape") {
      if (workspaceElement.querySelector?.("[data-player-profile-new-modal-overlay]")) {
        event.preventDefault();
        closeNewPlayerDialog();
        return;
      }
      if (workspaceElement.querySelector?.("[data-player-profile-modal-overlay]")) {
        event.preventDefault();
        closePlayerDialog();
      }
      return;
    }
    if (event.key === "Tab") {
      const dialog = workspaceElement.querySelector?.('[role="dialog"][aria-modal="true"]');
      const focusable = getDialogFocusableElements(dialog);
      if (!dialog || !focusable.length) {
        return;
      }
      const activeElement = workspaceElement.ownerDocument?.activeElement ?? win?.document?.activeElement;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const focusLeftDialog = !dialog.contains?.(activeElement);
      if (focusLeftDialog || (event.shiftKey && activeElement === first) || (!event.shiftKey && activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus?.({ preventScroll: true });
      }
      return;
    }
    if (event.target.closest?.("[data-squad-idp-link]") || (event.key !== "Enter" && event.key !== " ")) {
      return;
    }
    const selectRow = event.target.closest("[data-player-profile-select]");
    if (!selectRow) {
      return;
    }
    event.preventDefault();
    selectRow.click();
  };

  const onSubmit = (event) => {
    if (availabilityPeriodControls.submit(event)) return;
    const newPlayerForm = event.target.closest("#playerProfileNewPlayerForm");
    if (newPlayerForm) {
      event.preventDefault();
      if (!canEdit()) {
        return;
      }
      const result = actions.addPlayerProfile?.(actions.getPlatformFormValues?.(newPlayerForm));
      const player = result?.player ?? null;
      if (result?.ok) {
        setStateValue(state, "PlayerProfileNewPlayerModalOpen", false);
      }
      renderWorkspace(
        actions.buildPlayerProfileOperationFeedback?.(
          result,
          player
            ? helpers.isTemporaryPlayerProfile?.(player)
              ? "Temporary player added on this device. Planner placement is ready without Medical clearance."
              : "Player added on this device."
            : "Could not add player profile."
        )
      );
      if (result?.ok) {
        newPlayerForm.reset();
      }
      return;
    }
    const editForm = event.target.closest("#playerProfileEditForm");
    if (!editForm) {
      return;
    }
    event.preventDefault();
    if (!canEdit()) {
      return;
    }
    const result = actions.savePlayerProfileEditForm?.(editForm);
    if (result && !result.ok && !result.saveFailed) {
      renderWorkspace(actions.buildPlayerProfileOperationFeedback?.(result, "Player profile could not be saved."));
    }
  };

  workspaceElement.addEventListener("click", onClick);
  workspaceElement.addEventListener("input", onInput);
  workspaceElement.addEventListener("change", onChange);
  workspaceElement.addEventListener("focusin", onFocusin);
  workspaceElement.addEventListener("focusout", onFocusout);
  workspaceElement.addEventListener("keydown", onKeydown);
  workspaceElement.addEventListener("beforetoggle", syncSecondaryRoleExpanded, true);
  workspaceElement.addEventListener("submit", onSubmit);
  win?.addEventListener?.("pagehide", textDraftStore.flush);

  return {
    change: onChange,
    click: onClick,
    focusin: onFocusin,
    focusout: onFocusout,
    input: onInput,
    keydown: onKeydown,
    submit: onSubmit,
  };
}
