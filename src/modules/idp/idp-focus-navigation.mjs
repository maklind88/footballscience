import { openClipPreview } from "./idp-clip-preview-controller.mjs";
import { linkedFocusItems, mainProfileFocus } from "./idp-focus-overview.mjs";
import { openIdpPlayerBoardExercise } from "./idp-player-board-runtime.mjs";
import { listIdpPlayerBoardInterventions } from "./idp-player-board-helpers.mjs";
import { idpClipBankPageSize } from "./constants/idp-options.mjs";

export function handleProfileShortcut(event, runtime) {
  const trigger = event?.target?.closest?.("[data-idp-profile-linked], [data-idp-profile-exercise]");
  if (!trigger || !runtime) return false;
  event.preventDefault();
  const { playerDetail, ui } = runtime.store.getState();
  const root = runtime.context.ui.idpWorkspace;
  if (!root.contains(trigger) || !playerDetail || ui.selectedPlayerId !== playerDetail.profile?.playerId
    || ui.actionMode || ui.clipPreviewOpen || ui.idpPlayerBoardOpen) return true;
  const main = mainProfileFocus(playerDetail);
  const { idpProfileLinked: kind, idpProfileExercise: exerciseId, focusId } = trigger.dataset;
  if (!main || (focusId && main.id !== focusId)) return true;
  const navigation = { linkedFocusId: main.id, selectedFocusId: main.id, error: "", message: "" };
  if (kind === "exercise" || exerciseId) {
    const exercises = linkedFocusItems(playerDetail, main.id).exercise;
    const selected = exerciseId ? exercises.find((item) => item.id === exerciseId)
      : listIdpPlayerBoardInterventions({ interventions: exercises })[0];
    if (selected) {
      const button = openIdpPlayerBoardExercise(runtime, selected.id, navigation);
      button?.focus({ preventScroll: true });
      return true;
    }
    if (exerciseId) return true;
    navigation.profileView = "player-board";
  } else if (kind === "goal") {
    navigation.profileView = "goals";
  } else if (kind === "clip") {
    Object.assign(navigation, {
      profileView: "clip-bank", selectedClipBankIds: [], clipBankSearchQuery: "", clipBankVisibleCount: idpClipBankPageSize,
    });
  } else return true;
  runtime.store.setState({ ui: navigation });
  root.querySelector('.idp-profile-menu [aria-pressed="true"]')?.focus({ preventScroll: true });
  return true;
}

export function handleIdpFocusLinkClick(event, runtime) {
  const trigger = event?.target?.closest?.("[data-idp-focus-link]");
  if (!trigger || !runtime) return false;
  event.preventDefault();
  const { playerDetail, ui } = runtime.store.getState();
  const root = runtime.context.ui.idpWorkspace;
  if (!root.contains(trigger) || ui.selectedPlayerId !== playerDetail?.profile?.playerId
    || !ui.expandedFocusId || ui.actionMode || ui.clipPreviewOpen) return true;

  const kind = trigger.dataset.idpFocusLink;
  const id = trigger.value;
  const records = linkedFocusItems(playerDetail, ui.expandedFocusId)[kind];
  if (!Array.isArray(records) || !records.some((item) => item.id === id)) return true;
  if (kind === "clip") {
    runtime.clipPreviewTrigger = trigger;
    openClipPreview(runtime, [id]);
    return true;
  }

  if (kind === "observation" && ui.observationType) runtime.store.setState({ ui: { observationType: "" } });
  if (kind === "goal" && !root.querySelector(".idp-profile-goal-panel")) {
    runtime.store.setState({ ui: { profileView: "goals", linkedFocusId: "", error: "", message: "" } });
  }
  const target = kind === "exercise"
    ? openIdpPlayerBoardExercise(runtime, id)
    : [...root.querySelectorAll("[data-idp-focus-target]")].find((node) => node.dataset.idpFocusTarget === `${kind}:${id}`);
  if (!target) return true;
  const more = target.closest(".idp-workflow-more");
  if (more) more.open = true;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "center", inline: "nearest" });
  return true;
}
