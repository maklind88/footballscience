import { openPresentationDatePicker } from "./presentation-date-picker.mjs";
import { openSlideFinder } from "./presentation-slide-navigator.mjs";
import { handleAssetLibraryEvent } from "./presentation-asset-library.mjs";
import { normalizeDateValue } from "./presentation-deck-defaults.mjs";
import { openMediaSharing } from "./presentation-media-transfer.mjs";
import { openPreparedAddition } from "./presentation-prepared-addition.mjs";

export function createPresentationClicks(editor) {
  const { documentRef, getTodayValue, state, view } = editor;

  function handleClick(event) {
    if (!state.isOpen || !view.root?.contains(event.target)) {
      return;
    }
    if (editor.selection.marquee.consumeClick(event)) return;
    // A captured drag ends with a browser click on the stage.
    if (editor.selection.marquee.current && event.target.matches("[data-presentation-stage]")) return;
    const prepare = event.target.closest("[data-presentation-prepare-meeting]");
    if (prepare) {
      prepare.closest("details")?.removeAttribute("open");
      openPreparedAddition(editor);
      return;
    }
    const accessButton = event.target.closest("[data-presentation-access]");
    if (accessButton) {
      accessButton.closest("details")?.removeAttribute("open");
      editor.access?.manage();
      return;
    }
    const shareButton = event.target.closest("[data-presentation-share-media]");
    if (shareButton) {
      editor.navigation.runSlideAction(() => {
        shareButton.closest("details")?.removeAttribute("open");
        openMediaSharing(editor);
      });
      return;
    }
    if (editor.tools.inlineText.handle(event) || event.target.closest("[data-presentation-draft-recovery], [data-presentation-undo-choice], [data-presentation-text-status]")) return;
    if (editor.player.playbackSession.click(event)) return;
    if (editor.tools.stylePanel.handle(event)) return;
    if (editor.tools.themePanel.handle(event)) return;
    if (editor.tools.colorPanel.handle(event)) return;
    if (event.target.closest("[data-presentation-delete-object]")) { editor.selection.deleteSelectedObject(); return; }
    if (editor.tools.lineupEditor.click(event)) return;
    if (editor.tools.objectTools.click(event)) return;
    if (state.presenting && event.target.closest('.presentation-slide') && !event.target.closest('button,video,a,input:not([readonly]),select,[data-session-readonly-playback]')) {
      editor.player.playbackSession.advance(1);
      return;
    }
    const setPiecePhaseButton = event.target.closest("[data-presentation-set-piece-phase]");
    if (setPiecePhaseButton) {
      editor.setPieces.selectSetPiecePhase(setPiecePhaseButton.dataset.presentationSetPiecePhase);
      return;
    }
    const setPiecePlaybackButton = event.target.closest("[data-presentation-set-piece-action]");
    if (setPiecePlaybackButton && editor.setPieces.handleSetPiecePlaybackAction(setPiecePlaybackButton.dataset.presentationSetPieceAction)) {
      return;
    }
    const contextActionButton = event.target.closest("[data-presentation-context-action]");
    if (contextActionButton) {
      editor.menu.handleContextAction(contextActionButton.dataset.presentationContextAction);
      return;
    }
    if (event.target.closest("[data-presentation-close-layouts], [data-presentation-close-menu]")) {
      const menu = event.target.closest("details");
      menu?.removeAttribute("open");
      menu?.querySelector("summary")?.focus();
      return;
    }
    const keepOpenMenu = event.target.closest(".presentation-new-slide-menu, .presentation-insert-menu, [data-presentation-theme-menu], [data-presentation-context-menu], .presentation-control-bar .presentation-tool-popover");
    if (!keepOpenMenu) {
      state.contextMenu = null;
      view.root.querySelector("[data-presentation-context-menu]")?.remove();
      view.root.querySelectorAll(".presentation-new-slide-menu[open], .presentation-insert-menu[open], [data-presentation-theme-menu][open], .presentation-control-bar .presentation-tool-popover[open]").forEach((menu) => {
        menu.removeAttribute("open");
      });
    }
    if (event.target.closest("[data-slide-jump]")) {
      view.slideFinder = openSlideFinder(view.root, () => { view.slideFinder = null; }, editor.player.thumbnails, editor.order.finderOrder);
      return;
    }
    const gotoButton = event.target.closest("[data-presentation-goto]");
    if (gotoButton) {
      if (editor.drag.selectSlide(gotoButton, event)) return;
      editor.navigation.goToSlide(gotoButton.dataset.presentationGoto);
      return;
    }
    if (event.target.closest("[data-presentation-next]")) {
      editor.player.playbackSession.advance(1);
      return;
    }
    if (event.target.closest("[data-presentation-prev]")) {
      editor.player.playbackSession.advance(-1);
      return;
    }
    if (event.target.closest("[data-presentation-close]")) {
      editor.navigation.close();
      return;
    }
    if (event.target.closest("[data-presentation-start], [data-presentation-display]")) {
      editor.text.textEditing.leave();
      editor.player.playbackSession.begin(Boolean(event.target.closest("[data-presentation-display]")));
      return;
    }
    if (event.target.closest("[data-presentation-print-match-squad]")) {
      editor.stage.printActivePresentationSlide();
      return;
    }
    const datePickerButton = event.target.closest("[data-presentation-date-picker]");
    if (datePickerButton) {
      view.cancelDatePicker = openPresentationDatePicker({ documentRef,
        input: datePickerButton.closest(".presentation-date-control")?.querySelector("[data-presentation-date-input]"),
        trigger: datePickerButton, today: getTodayValue(),
        onClose: () => { view.cancelDatePicker = null; },
      });
      return;
    }
    if (event.target.closest("[data-presentation-exit-fullscreen]")) {
      editor.navigation.exitFullscreen();
      return;
    }
    const relinkMediaButton = event.target.closest("[data-presentation-relink-media]");
    if (relinkMediaButton) {
      editor.media.openLocalMediaPicker(relinkMediaButton.dataset.presentationMediaKind, {
        slideId: relinkMediaButton.dataset.presentationSlideId,
        textBoxId: relinkMediaButton.dataset.presentationTextBoxId,
      });
      return;
    }
    if (event.target.closest("[data-presentation-drag-text-box]")) {
      return;
    }
    if (event.target.closest("[data-presentation-drag-text-field]")) {
      return;
    }
    const toolbarSummary = event.target.closest(".presentation-control-bar details > summary");
    if (toolbarSummary) {
      const currentPopover = toolbarSummary.closest("details");
      view.root.querySelectorAll(".presentation-control-bar details[open]").forEach((popover) => {
        if (popover !== currentPopover) {
          popover.removeAttribute("open");
        }
      });
    }
    const sendSlideButton = event.target.closest("[data-presentation-send-slide]");
    if (sendSlideButton) {
      const sendMenu = sendSlideButton.closest?.("[data-presentation-send-slide-menu]");
      const sendDateInput = sendMenu?.querySelector?.("[data-presentation-send-date]");
      const targetDate = normalizeDateValue(sendDateInput?.value || "", "");
      if (!targetDate || targetDate === state.dateValue) {
        sendDateInput?.setCustomValidity?.(
          targetDate === state.dateValue ? "Choose a different date." : "Choose a date."
        );
        sendDateInput?.reportValidity?.();
        return;
      }
      sendDateInput?.setCustomValidity?.("");
      editor.navigation.runSlideAction(() => editor.navigation.copyActiveSlideToDate(targetDate));
      return;
    }
    if (handleAssetLibraryEvent(event)) return;
    const vectorButton = event.target.closest("[data-presentation-insert-vector]");
    if (vectorButton) {
      vectorButton.closest?.("details")?.removeAttribute?.("open");
      state.shapeDrawTool = "";
      editor.shapes.addShape(vectorButton.dataset.presentationInsertVector);
      return;
    }
    const symbolButton = event.target.closest("[data-presentation-insert-symbol]");
    if (symbolButton) {
      editor.boxes.addSymbolTextBox(symbolButton.dataset.presentationInsertSymbol);
      symbolButton.closest?.("details")?.removeAttribute?.("open");
      return;
    }
    const mediaButton = event.target.closest("[data-presentation-add-media]");
    if (mediaButton) {
      mediaButton.closest?.("details")?.removeAttribute?.("open");
      editor.media.openLocalMediaPicker(mediaButton.dataset.presentationAddMedia);
      return;
    }
    const infoMediaButton = event.target.closest("[data-presentation-info-media-pick]");
    if (infoMediaButton) {
      editor.media.openLocalMediaPicker(infoMediaButton.dataset.presentationInfoMediaPick, {
        infoSlideId: infoMediaButton.dataset.presentationInfoId,
      });
      return;
    }
    const shapeButton = event.target.closest("[data-presentation-add-shape]");
    if (shapeButton) {
      shapeButton.closest?.("details")?.removeAttribute?.("open");
      editor.shapes.selectShapeTool(shapeButton.dataset.presentationAddShape);
      return;
    }
    const themePresetButton = event.target.closest("[data-presentation-theme-preset]");
    if (themePresetButton) {
      editor.fields.updateCurrentSlideStyle("theme", themePresetButton.dataset.presentationThemePreset);
      return;
    }
    if (event.target.closest("[data-presentation-add-text-box]")) {
      event.target.closest?.("details")?.removeAttribute?.("open");
      editor.boxes.addTextBox();
      return;
    }
    const newSlideButton = event.target.closest("[data-presentation-add-info-menu]");
    if (newSlideButton) {
      const menu = newSlideButton.closest("details");
      // On cancel, the chooser restores focus to the active element. The
      // nested New slide action disappears when its menu closes.
      const launcher = menu?.querySelector("summary") || newSlideButton;
      menu?.removeAttribute("open");
      launcher.focus({ preventScroll: true });
      editor.slides.openSlideChooser();
      return;
    }
    if (event.target.closest("[data-presentation-undo], [data-presentation-redo]")) {
      editor.text.textEditing.leave();
      if (editor.text.textEditing.hasPendingChanges()) return;
      if (event.target.closest("[data-presentation-undo]")) editor.decks.undoDeckChange();
      else editor.decks.redoDeckChange();
      return;
    }
    if (event.target.closest("[data-presentation-delete-slide]")) {
      editor.navigation.runSlideAction(editor.slides.deleteCurrentSlide);
      return;
    }
    if (event.target.closest("[data-presentation-restore-overview]")) {
      editor.navigation.runSlideAction(editor.slides.restoreOverview);
      return;
    }
    const duplicateButton = event.target.closest("[data-presentation-duplicate-info]");
    if (duplicateButton) {
      editor.navigation.runSlideAction(() => editor.slides.duplicateInfoSlide(duplicateButton.dataset.presentationDuplicateInfo || state.activeTextTarget?.infoId));
      return;
    }
    const deleteButton = event.target.closest("[data-presentation-delete-info]");
    if (deleteButton) {
      editor.slides.deleteInfoSlide(deleteButton.dataset.presentationDeleteInfo || state.activeTextTarget?.infoId);
      return;
    }
    const shapeElement = event.target.closest("[data-presentation-shape]");
    if (shapeElement) {
      editor.selection.setActiveShapeTargetFromElement(shapeElement);
      return;
    }
    if (event.target.closest("[data-presentation-text-field], [data-presentation-text-box-shell], .presentation-info-media-panel.is-image")) {
      editor.selection.setActiveTextTargetFromElement(event.target);
      return;
    }
    const focusedTextElement = editor.selection.getFocusedTextElement();
    if (focusedTextElement) {
      editor.selection.setActiveTextTargetFromElement(focusedTextElement);
      return;
    }
    if (!event.target.closest("[data-presentation-text-field], [data-presentation-shape], [data-presentation-text-toolbar]")) {
      editor.selection.hideTextToolbar();
    }
  }

  return { handleClick };
}
