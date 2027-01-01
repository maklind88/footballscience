import { handleIdpPlayerBoardInput, handleIdpPlayerBoardChange } from "./idp-player-board-runtime.mjs";
import { runtime, getRoot, canEdit, setError } from "./idp-workspace-runtime.mjs";
import { idpClipBankPageSize } from "./constants/idp-options.mjs";
import { handleGameModelChange } from "./game-model/action-controller.mjs";
import { setClipPreviewSpeed, toggleClipBankSelection } from "./idp-clip-preview-controller.mjs";
import { saveIdpDialogForm } from "./idp-form-dialog.mjs";
import { saveConversation } from "./idp-profile-conversation.mjs";
import { saveIdpFocusForm } from "./idp-focus-controls.mjs";
import { setHistoryFilter } from "./idp-archive.mjs";

export function handleInput(event) {
  if (handleIdpPlayerBoardInput(event, runtime)) return;
  const target = event?.target;
  if (target?.matches?.("[data-idp-clip-search]")) {
    runtime?.store.setState({ ui: { clipBankSearchQuery: target.value || "", clipBankVisibleCount: idpClipBankPageSize } });
    return;
  }
  if (target?.matches?.("[data-idp-search]")) {
    runtime?.store.setState({ ui: { searchQuery: target.value || "" } });
  }
}

export function handleChange(event) {
  if (handleGameModelChange(event, runtime?.context.getGameModelCatalog?.())) return;
  if (handleIdpPlayerBoardChange(event, runtime)) return;
  const target = event?.target;
  if (target?.matches?.("[data-idp-history-filter]")) {
    setHistoryFilter(runtime, target.value);
    return;
  }
  if (target?.matches?.("[data-idp-note-filter]")) {
    runtime?.store.setState({ ui: { observationType: target.value || "" } });
    getRoot(runtime?.context)?.querySelector("[data-idp-note-filter]")?.focus({ preventScroll: true });
    return;
  }
  if (target?.matches?.("[data-idp-clip-preview-speed]")) {
    setClipPreviewSpeed(runtime, target.value);
    return;
  }
  const clipSelect = target?.closest?.("[data-idp-clip-select]");
  if (clipSelect) {
    const id = clipSelect.dataset.idpClipSelect || "";
    toggleClipBankSelection(runtime, id, Boolean(clipSelect.checked));
    return;
  }
  const filter = target?.dataset?.idpFilter || "";
  if (!filter) return;
  if (filter === "status") runtime?.store.setState({ ui: { statusFilter: target.value || "All" } });
  if (filter === "owner") runtime?.store.setState({ ui: { ownerFilter: target.value || "All" } });
}

export function handleSubmit(event) {
  const form = event?.target;
  if (form?.matches?.("[data-idp-save-conversation], [data-idp-save-meeting], [data-idp-save-position], [data-idp-save-follow-up], [data-idp-save-conversation-date]")) {
    event.preventDefault();
    if (runtime && canEdit(runtime.context)) {
      const mode = form.hasAttribute("data-idp-save-position") ? "position-rating"
        : form.hasAttribute("data-idp-save-conversation") ? "conversation" : "profile-meeting";
      void saveIdpDialogForm(form, (data) => saveConversation(runtime, canEdit, data, mode), "Could not save. Try again.").catch(setError);
    }
    return;
  }
  if (!form?.matches?.("[data-idp-create-focus], [data-idp-add-evidence], [data-idp-update-evidence], [data-idp-complete-review], [data-idp-assign-owner], [data-idp-save-goal], [data-idp-add-goal-checkin]")) {
    return;
  }
  event.preventDefault();
  if (form.matches("[data-idp-create-focus]")) {
    if (canEdit(runtime?.context)) saveIdpFocusForm(form, (formData) => runtime.actions.createFocus(formData));
    return;
  }
  if (form.matches("[data-idp-save-goal]")) {
    if (canEdit(runtime?.context)) {
      void saveIdpDialogForm(form, (formData) => runtime.actions.saveGoal(formData), "Could not save the goal. Please try again.").catch(setError);
    }
    return;
  }
  if (form.matches("[data-idp-add-evidence], [data-idp-update-evidence]")) {
    if (canEdit(runtime?.context)) {
      const saveObservation = form.matches("[data-idp-update-evidence]") ? runtime.actions.updateEvidence : runtime.actions.addEvidence;
      void saveIdpDialogForm(form, saveObservation, "Could not save the observation. Please try again.").catch(setError);
    }
    return;
  }
  if (form.matches("[data-idp-assign-owner]")) {
    if (canEdit(runtime?.context)) {
      void saveIdpDialogForm(form, runtime.actions.assignOwner, "Could not save the assignment. Please try again.").catch(setError);
    }
    return;
  }
  if (form.matches("[data-idp-complete-review]")) {
    if (canEdit(runtime?.context)) {
      void saveIdpDialogForm(form, runtime.actions.completeReview, "Could not complete the review. Please try again.").catch(setError);
    }
    return;
  }
  if (form.matches("[data-idp-add-goal-checkin]")) {
    if (canEdit(runtime?.context)) {
      void saveIdpDialogForm(form, runtime.actions.addGoalCheckin, "Could not save the check-in. Please try again.").catch(setError);
    }
  }
}
