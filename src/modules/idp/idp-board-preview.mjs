import { createReadonlyTacticalPlaybackController } from "../session-planner/session-planner-readonly-playback-controller.mjs";
import { buildIdpPlayerBoardBlock } from "./idp-player-board-helpers.mjs";
import { renderIdpPlayerBoardExerciseVisual } from "./idp-player-board-renderer.mjs";

const widgetSelector = "[data-session-readonly-playback]";

export function retainIdpBoardPreview(runtime, root, { ui, playerDetail }) {
  if (runtime.idpBoardPreview && runtime.idpBoardPreview.root !== root) {
    runtime.idpBoardPreview.controller.reset();
    runtime.idpBoardPreview = null;
  }

  const playerId = playerDetail?.profile?.playerId;
  const open = ui.idpPlayerBoardPreviewOpen && ui.profileView === "player-board" && playerId && ui.selectedPlayerId === playerId;
  if (!open && !runtime.idpBoardPreview) return null;

  runtime.idpBoardPreview ??= {
    root,
    controller: createReadonlyTacticalPlaybackController({
      win: runtime.context.win,
      getWorkspace: () => root,
      renderVisual: (view, options) => renderIdpPlayerBoardExerciseVisual(view, {}, options),
      workspaceId: "idp",
    }),
  };
  const block = open ? buildIdpPlayerBoardBlock(playerDetail, {
    selectedInterventionId: ui.idpPlayerBoardSelectedInterventionId,
  }) : null;
  const contextKey = JSON.stringify([runtime.context.currentUser?.id, runtime.context.team?.id, playerId, block?.id]);
  const widget = runtime.idpBoardPreview.controller.retain(block, contextKey);
  if (!widget) return null;
  const active = root.ownerDocument.activeElement;
  return { widget, focused: widget.contains(active) ? active : null };
}

export function mountIdpBoardPreview(runtime, root, retained) {
  if (!runtime.idpBoardPreview) return;
  if (retained) {
    const next = root.querySelector(widgetSelector);
    if (next && next !== retained.widget) {
      next.replaceWith(retained.widget);
      retained.focused?.focus({ preventScroll: true });
    }
  }
  runtime.idpBoardPreview.controller.mount();
}
