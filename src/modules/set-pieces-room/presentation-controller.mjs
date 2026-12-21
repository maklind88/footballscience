export function createSetPiecesPresentationController(options, {
  root, documentRef, ui, getContext, playback, setNotice, render,
}) {
  let preservePresentationAfterFullscreenExit = false;

  function setWorkspaceMode(presentationMode) {
    playback.stop();
    const nextPresentationMode = Boolean(presentationMode);
    if (nextPresentationMode && !ui.presentationMode) {
      ui.editShowGhost = ui.showGhost;
      ui.showGhost = false;
    } else if (!nextPresentationMode && ui.presentationMode) {
      ui.showGhost = ui.editShowGhost;
    }
    ui.presentationMode = nextPresentationMode;
    ui.activeTool = "select";
    ui.previewDrawing = null;
    ui.selectionRect = null;
    ui.selectedElementIds.clear();
    ui.selectedDrawingIds.clear();
    ui.selectedDrawingId = "";
    ui.assignmentPickerSlotId = "";
    ui.showAssignments = false;
    ui.libraryFiltersOpen = false;
    ui.libraryOpen = false;
    if (!nextPresentationMode && documentRef?.fullscreenElement === root) {
      preservePresentationAfterFullscreenExit = false;
      documentRef.exitFullscreen?.().catch?.(() => {});
    }
    render();
  }

  function requestPresentationFullscreen() {
    const request = root?.requestFullscreen;
    if (documentRef?.fullscreenElement === root || documentRef?.fullscreenEnabled !== true || typeof request !== "function") return;
    preservePresentationAfterFullscreenExit = false;
    request.call(root)?.catch?.(() => setNotice("Fullscreen is not available in this browser.", "warning"));
  }

  function enterPresentationMode() {
    setWorkspaceMode(true);
    requestPresentationFullscreen();
  }

  function toggleFullscreen() {
    if (!ui.presentationMode) return;
    if (documentRef?.fullscreenElement === root) {
      preservePresentationAfterFullscreenExit = true;
      documentRef.exitFullscreen?.().catch?.(() => {
        preservePresentationAfterFullscreenExit = false;
      });
      return;
    }
    requestPresentationFullscreen();
  }

  function addCurrentVariantToTeamMeeting() {
    const { play, variant } = getContext();
    if (!play || !variant || typeof options.onAddToTeamMeeting !== "function") return;
    const openTeamMeeting = () => options.onAddToTeamMeeting({
      playId: play.id,
      playTitle: play.title,
      variantId: variant.id,
      variantTitle: variant.title,
      scheduledFor: play.scheduledFor,
    });
    if (documentRef?.fullscreenElement === root) {
      preservePresentationAfterFullscreenExit = true;
      const exit = documentRef.exitFullscreen?.();
      if (typeof exit?.then === "function") {
        exit.then(openTeamMeeting, () => {
          preservePresentationAfterFullscreenExit = false;
          openTeamMeeting();
        });
        return;
      }
    }
    openTeamMeeting();
  }

  function handleFullscreenChange() {
    if (!ui.presentationMode) {
      preservePresentationAfterFullscreenExit = false;
      return;
    }
    if (documentRef?.fullscreenElement === root || preservePresentationAfterFullscreenExit) {
      preservePresentationAfterFullscreenExit = false;
      render();
      return;
    }
    setWorkspaceMode(false);
  }

  return {
    setWorkspaceMode, enterPresentationMode, toggleFullscreen, addCurrentVariantToTeamMeeting, handleFullscreenChange,
  };
}
