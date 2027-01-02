import { navigateEditingTools } from "./presentation-toolbar-navigation.mjs";

export function createPresentationKeyboard(editor) {
  const { documentRef, isEditableTarget, state, view } = editor;

  function handleKeydown(event) {
    if (state.presenting && event.key !== "Escape" && event.target.closest?.("video, [data-display-desk] button")) return;
    if (event.target.closest?.(".presentation-session-check, [data-coach-notes]")) {
      if (event.key === "Escape" && state.presenting) editor.navigation.exitFullscreen();
      return;
    }
    if (event.target.closest?.("[data-build-token]") && !state.presenting && event.key.startsWith("Arrow")) return;
    if ([" ", "Enter"].includes(event.key) && event.target.closest?.("[data-lineup-slot], [data-build-step], .presentation-footer-nav button, .presentation-week button")) return;
    if (state.isOpen && editor.tools.inlineText.handle(event)) return;
    if (event.target.closest?.("[data-presentation-draft-recovery], [data-presentation-undo-choice]")) return;
    if (event.key === "Escape" && editor.tools.lineupEditor.escape()) { event.preventDefault(); return; }
    if (event.target.closest?.('[data-lineup-picker]')) {
      if (event.key === 'Escape') { event.preventDefault(); editor.tools.lineupEditor.escape(); }
      return;
    }
    if (!state.isOpen) {
      return;
    }
    if (navigateEditingTools(event)) return;
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key?.toLowerCase() === "b"
      && !state.presenting && event.target.matches?.("[data-presentation-text-field]")) {
      event.preventDefault();
      const weight = editor.selection.getActiveTextStyle().fontWeight || documentRef.defaultView.getComputedStyle(event.target).fontWeight;
      editor.selection.updateActiveTextStyle("fontWeight", Number(weight) >= 600 ? "400" : "700");
      return;
    }
    // Native controls own activation/navigation keys; Space must not change the
    // slide instead of opening a menu or activating its focused button.
    if (event.target.closest?.(".presentation-control-bar") && [" ", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"].includes(event.key)) {
      return;
    }
    if (editor.decks.isUndoShortcut(event)) {
      if (editor.decks.undoDeckChange()) {
        event.preventDefault();
      }
      return;
    }
    if (editor.decks.isRedoShortcut(event)) {
      if (editor.decks.redoDeckChange()) {
        event.preventDefault();
      }
      return;
    }
    if (editor.tools.themePanel.handle(event)) return;
    if (editor.tools.colorPanel.handle(event)) return;
    if (editor.text.shouldCommitPresentationTextOnEnter(event, event.target)) {
      event.preventDefault();
      editor.text.commitPresentationTextField(event.target);
      event.target.blur?.();
      return;
    }
    if (event.key === "Escape" && editor.tools.objectTools.escape()) { event.preventDefault(); return; }
    if (event.key === "Escape" && editor.selection.marquee.current && view.root.querySelector("[data-presentation-motion-menu][open]")) {
      event.preventDefault();
      const menu = view.root.querySelector("[data-presentation-motion-menu]");
      menu.open = false;
      menu.querySelector("summary")?.focus();
      return;
    }
    if (event.key === "Escape" && (editor.selection.marquee.clear() || editor.drag.clearSelection())) {
      event.preventDefault();
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && !event.isComposing && !event.repeat
      && !event.defaultPrevented && !isEditableTarget(event.target) && !event.target.closest?.("input, textarea, select, [contenteditable=true], dialog")
      && (event.target === documentRef.body || view.root?.contains(event.target)) && editor.selection.deleteSelectedObject()) {
      event.preventDefault();
      return;
    }
    if (event.key === "Escape") {
      const menu = view.root?.querySelector(".presentation-control-bar details[open]");
      if (menu) { event.preventDefault(); menu.removeAttribute("open"); menu.querySelector("summary")?.focus(); return; }
    }
    if (event.key === "Escape" && !state.presenting && isEditableTarget(event.target)) {
      const shell = event.target.closest("[data-presentation-text-box-shell]");
      if (shell) {
        event.preventDefault();
        editor.text.textEditing.leave();
        shell.focus({ preventScroll: true });
        editor.selection.setActiveTextTargetFromElement(shell);
        return;
      }
    }
    if (isEditableTarget(event.target) && (!state.presenting || !event.target.closest("[readonly][data-presentation-text-field]"))) {
      return;
    }
    if (event.key === " " && editor.setPieces.getActiveSetPieceContext()) {
      event.preventDefault();
      editor.setPieces.setPiecePlayback.toggle();
      return;
    }
    if (event.key === "Escape") {
      if (state.contextMenu) {
        event.preventDefault();
        editor.menu.closeContextMenu({ render: true });
        return;
      }
      if (state.drawShape) {
        event.preventDefault();
        editor.pointer.shapeGestures.cancelShapeDraw();
        return;
      }
      if (state.shapeDrawTool) {
        event.preventDefault();
        state.shapeDrawTool = null;
        editor.stage.render();
        return;
      }
      if (editor.weekSchedule.back()) { event.preventDefault(); return; }
      if (state.presenting || documentRef.fullscreenElement) {
        editor.navigation.exitFullscreen();
        return;
      }
      editor.navigation.close();
      return;
    }
    if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
      event.preventDefault();
      editor.player.playbackSession.advance(1, true);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      editor.player.playbackSession.advance(-1, true);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      editor.player.playbackSession.boundary(1);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      editor.player.playbackSession.boundary(-1);
    }
  }

  return { handleKeydown };
}
