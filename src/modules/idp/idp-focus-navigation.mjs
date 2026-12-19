import { openClipPreview } from "./idp-clip-preview-controller.mjs";
import { linkedFocusItems, mainProfileFocus } from "./idp-focus-overview.mjs";
import { activeProfileFocuses } from "./domain/idp-focus-selection.mjs";
import { openIdpPlayerBoardExercise } from "./idp-player-board-runtime.mjs";
import { listIdpPlayerBoardInterventions } from "./idp-player-board-helpers.mjs";
import { idpClipBankPageSize } from "./constants/idp-options.mjs";

export function handleProfileShortcut(event, runtime) {
  const trigger = event?.target?.closest?.("[data-idp-profile-linked]");
  if (!trigger || !runtime) return false;
  event.preventDefault();
  const { playerDetail, ui } = runtime.store.getState();
  const root = runtime.context.ui.idpWorkspace;
  if (!root.contains(trigger) || !playerDetail || ui.selectedPlayerId !== playerDetail.profile?.playerId
    || ui.actionMode || ui.clipPreviewOpen || ui.idpPlayerBoardOpen) return true;
  const { idpProfileLinked: kind, focusId } = trigger.dataset;
  const focus = focusId ? activeProfileFocuses(playerDetail).find((item) => item.id === focusId) : mainProfileFocus(playerDetail);
  if (!focus) return true;
  const navigation = { linkedFocusId: focus.id, selectedFocusId: focus.id, error: "", message: "" };
  if (kind === "exercise") {
    const exercises = linkedFocusItems(playerDetail, focus.id).exercise;
    const selected = listIdpPlayerBoardInterventions({ interventions: exercises })[0];
    if (selected) {
      const button = openIdpPlayerBoardExercise(runtime, selected.id, navigation);
      button?.focus({ preventScroll: true });
      return true;
    }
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

export async function openFocusSource(activeRuntime, reference, access) {
  if (!activeRuntime.initialized) {
    activeRuntime.initialized = true;
    await activeRuntime.actions.loadDashboard();
    if (activeRuntime.store.getState().ui.selectedPlayerId) return;
  }
  if (!access.isCurrent()) return;
  const { playerId, focusId } = reference;
  const detail = await activeRuntime.actions.selectPlayer(playerId, {
    requiredFocusId: focusId,
    isCurrent: access.isCurrent,
  });
  if (!detail || !access.isCurrent()) return;
  // The shell restores its previous offset over two frames. On a cold visit
  // the profile stylesheet may also finish after the data request.
  const root = activeRuntime.context.ui.idpWorkspace;
  const { win } = activeRuntime.context;
  const reveal = () => {
    const { ui } = activeRuntime.store.getState();
    if (!access.isCurrent() || ui.selectedPlayerId !== playerId || ui.expandedFocusId !== focusId || ui.actionMode) return;
    const target = root.querySelector('[data-idp-select-focus="' + focusId + '"]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center", inline: "nearest" });
  };
  const styles = root.ownerDocument.getElementById("idp-profile-focus-styles");
  if (styles && !styles.sheet) styles.addEventListener("load", reveal, { once: true });
  win.requestAnimationFrame(() => win.requestAnimationFrame(reveal));
}
