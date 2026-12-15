import { openClipPreview } from "./idp-clip-preview-controller.mjs";
import { linkedFocusItems } from "./idp-focus-overview.mjs";
import { openIdpPlayerBoardExercise } from "./idp-player-board-runtime.mjs";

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
