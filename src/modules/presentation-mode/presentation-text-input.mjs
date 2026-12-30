import { updateSlideTabTitle } from "./presentation-slide-navigator.mjs";
import { handleAssetLibraryEvent } from "./presentation-asset-library.mjs";
import { createPresentationTextEditing, textValue } from "./presentation-text-editing.mjs";
import { rememberTextSelection } from "./presentation-text-range.mjs";
import {
  maxTextOverrideLength, maxTextBoxesPerSlide, normalizeDateValue, getSlideLabel,
} from "./presentation-deck-defaults.mjs";

export function createPresentationTextInput(editor) {
  const { dependencies, documentRef, win, state, view } = editor;

  function handleActiveStyleControl(target) {
    const activeTextSize = target.closest("[data-presentation-active-font-size]");
    if (activeTextSize) {
      editor.selection.updateActiveTextStyle("fontSize", activeTextSize.value);
      return true;
    }
    const activeTextColor = target.closest("[data-presentation-active-text-color]");
    if (activeTextColor) {
      editor.selection.updateActiveTextStyle("textColor", activeTextColor.value);
      return true;
    }
    const activeShapeFill = target.closest("[data-presentation-active-shape-fill]");
    if (activeShapeFill) {
      editor.shapes.updateActiveShapeStyle("fillColor", activeShapeFill.value);
      return true;
    }
    const activeShapeStroke = target.closest("[data-presentation-active-shape-stroke]");
    if (activeShapeStroke) {
      editor.shapes.updateActiveShapeStyle("strokeColor", activeShapeStroke.value);
      return true;
    }
    const activeShapeOpacity = target.closest("[data-presentation-active-shape-opacity]");
    if (activeShapeOpacity) {
      editor.shapes.updateActiveShapeStyle("opacity", activeShapeOpacity.value);
      return true;
    }
    return false;
  }

  function handleInput(event) {
    if (!state.isOpen || !view.root?.contains(event.target)) {
      return;
    }
    const copyDateInput = event.target.closest("[data-presentation-send-date]");
    if (copyDateInput) {
      copyDateInput.setCustomValidity("");
      editor.navigation.slideCopyDates.set(editor.navigation.slideActionKey(editor.model.buildModel().slides[state.slideIndex]?.id), copyDateInput.value);
      const alert = view.root.querySelector("[data-presentation-slide-action-error]");
      if (alert) alert.hidden = true;
      return;
    }
    if (editor.tools.stylePanel.handle(event)) return;
    if (editor.tools.themePanel.handle(event)) return;
    if (editor.tools.colorPanel.handle(event)) return;
    if (handleAssetLibraryEvent(event)) return;
    editor.tools.objectTools.input(event);
    const setPieceScrubber = event.target.closest("[data-presentation-set-piece-scrubber]");
    if (setPieceScrubber) {
      editor.setPieces.setPiecePlayback.seek(setPieceScrubber.value);
      return;
    }
    if (handleActiveStyleControl(event.target)) return;
    const infoField = event.target.closest("[data-presentation-info-field]");
    if (infoField) {
      // Keep typed copy as an in-place draft. It is committed on blur or an
      // explicit keyboard commit, never once per character.
      recordPresentationTextDraft(event.target.closest("[data-presentation-text-field]"));
      if (infoField.dataset.presentationInfoField === "title") {
        updateSlideTabTitle(view.root, infoField, getSlideLabel(textValue(infoField)));
      }
      return;
    }
    const styleField = event.target.closest("[data-presentation-style-field]");
    if (styleField && styleField.type === "color") {
      editor.fields.updateCurrentSlideStyle(styleField.dataset.presentationStyleField, styleField.value);
      return;
    }
    const textField = event.target.closest("[data-presentation-text-field]");
    if (textField) {
      editor.selection.ensureTextFieldControls(textField);
      recordPresentationTextDraft(textField);
    }
  }

  function getPresentationTextDraftContext(element) {
    const slideId = String(element?.dataset?.presentationInfoId || element?.dataset?.presentationSlideId || "").trim();
    const field = String(element?.dataset?.presentationTextField || "").trim();
    if (!state.dateValue || !slideId || !field) return null;
    return { scope: String(dependencies.getDraftScope?.() || "").trim(), field, slideId,
      infoField: element.dataset.presentationInfoField || "", dateValue: state.dateValue, meetingType: state.meetingType,
      recordId: `${state.dateValue}:${state.meetingType}:${slideId}` };
  }

  function readPresentationSavedText(context, fallback = "") {
    const deck = editor.decks.getDeckForDate(context.dateValue, context.meetingType);
    const hasTextMotion = deck.textFieldStyles?.[context.slideId]?.[context.field]?.motion?.some(step => step.range);
    if (context.infoField) {
      const slide = deck.infoSlides.find((item) => item.id === context.slideId);
      return { hasTextMotion, exists: Boolean(slide), value: String(slide?.[context.infoField] ?? "") };
    }
    const textBoxId = context.field.startsWith("textbox.") ? context.field.split(".")[1] : "";
    const exists = !textBoxId || Boolean(deck.textBoxes?.[context.slideId]?.some((box) => box.id === textBoxId));
    return { hasTextMotion, exists, value: String(deck.textOverrides?.[context.slideId]?.[context.field] ?? fallback) };
  }

  function activeDraftRecordId() {
    const slide = view.renderedModel?.slides[view.renderedModel.slideIndex];
    if (!state.isOpen || state.presenting || !slide?.id || slide.readOnly) return "";
    return [state.dateValue, state.meetingType, slide.id].join(":");
  }

  function restoreTextBox(draft) {
    if (!draft?.scope || draft.scope !== String(dependencies.getDraftScope?.() || "").trim()
      || !draft.field?.startsWith("textbox.") || draft.recordId !== activeDraftRecordId()
      || typeof draft.value !== "string" || draft.value.length > maxTextOverrideLength) return "";
    const slide = editor.model.buildModel().slides[state.slideIndex];
    if (!slide || slide.readOnly || slide.id !== draft.slideId
      || (slide.textBoxes?.length || 0) >= maxTextBoxesPerSlide || readPresentationSavedText(draft).exists) return "";
    return editor.boxes.addTextBox({ kind: "text", text: draft.value, recoverDraft: true }) || "";
  }

  const textEditing = createPresentationTextEditing({
    win, documentRef, getRoot: () => view.root, getContext: getPresentationTextDraftContext,
    getActiveRecordId: activeDraftRecordId, restoreTextBox,
    getScope: dependencies.getDraftScope, readSaved: readPresentationSavedText,
    readRuns: context => editor.decks.getDeckForDate(context.dateValue, context.meetingType)
      .textFieldStyles?.[context.slideId]?.[context.field]?.runs,
    writeSaved: (context, value, runs, baseValue, edits) => {
      const options = { ...context, runs, baseValue, edits };
      if (context.infoField) editor.fields.updateInfoSlideField(context.slideId, context.infoField, value, options);
      else editor.fields.updateTextOverride(context.slideId, context.field, value, options);
      editor.selection.syncHistoryControls();
    },
  });

  function recordPresentationTextDraft(element) {
    const recorded = textEditing.record(element);
    editor.player.thumbnails.changed();
    editor.selection.syncHistoryControls();
    return recorded;
  }

  function commitPresentationTextField(target) {
    const committed = textEditing.commit(target?.closest?.("[data-presentation-text-field]"));
    editor.selection.syncHistoryControls();
    return committed;
  }

  function shouldCommitPresentationTextOnEnter(event, target) {
    if (event.key !== "Enter" || !target?.closest?.("[data-presentation-text-field]")) {
      return false;
    }
    return target.tagName === "INPUT" || target.dataset.presentationInfoField === "title" || Boolean(event.metaKey || event.ctrlKey);
  }

  function handleFocusout(event) {
    if (event.target.matches?.("[data-presentation-text-field]")) rememberTextSelection(event.target);
    commitPresentationTextField(event.target);
    textEditing.flush();
  }

  function handleChange(event) {
    if (!state.isOpen || !view.root?.contains(event.target)) {
      return;
    }
    if (editor.tools.inlineText.handle(event)) return;
    if (editor.tools.stylePanel.handle(event)) return;
    if (editor.tools.themePanel.handle(event)) return;
    if (editor.tools.colorPanel.handle(event)) return;
    if (editor.tools.lineupEditor.change(event)) return;
    const setPieceSpeed = event.target.closest("[data-presentation-set-piece-speed]");
    if (setPieceSpeed) {
      editor.setPieces.setPiecePlayback.setSpeed(setPieceSpeed.value);
      return;
    }
    if (commitPresentationTextField(event.target)) {
      return;
    }
    if (handleActiveStyleControl(event.target)) return;
    const styleField = event.target.closest("[data-presentation-style-field]");
    if (styleField) {
      editor.fields.updateCurrentSlideStyle(styleField.dataset.presentationStyleField, styleField.value);
      return;
    }
    const matchSquadPlayer = event.target.closest("[data-presentation-match-squad-player]");
    if (matchSquadPlayer) {
      editor.fields.updateMatchSquadPlayer(
        matchSquadPlayer.dataset.presentationInfoId,
        matchSquadPlayer.value || matchSquadPlayer.dataset.presentationMatchSquadPlayer,
        Boolean(matchSquadPlayer.checked)
      );
      return;
    }
    const lineupFormation = event.target.closest("[data-presentation-lineup-formation]");
    if (lineupFormation) {
      editor.fields.updateLineupFormation(lineupFormation.dataset.presentationInfoId, lineupFormation.value);
      return;
    }
    const lineupPlayer = event.target.closest("[data-presentation-lineup-player]");
    if (lineupPlayer) {
      editor.fields.updateLineupSlotPlayer(
        lineupPlayer.dataset.presentationInfoId,
        lineupPlayer.dataset.presentationLineupSlot,
        lineupPlayer.value
      );
      return;
    }
    const setPiecePlay = event.target.closest("[data-presentation-set-piece-play]");
    if (setPiecePlay) {
      editor.fields.updateSetPieceSource(setPiecePlay.dataset.presentationInfoId, { playId: setPiecePlay.value });
      return;
    }
    const setPieceVariant = event.target.closest("[data-presentation-set-piece-variant]");
    if (setPieceVariant) {
      editor.fields.updateSetPieceSource(setPieceVariant.dataset.presentationInfoId, { variantId: setPieceVariant.value });
      return;
    }
    const dateInput = event.target.closest("[data-presentation-date-input]");
    const nextDate = normalizeDateValue(dateInput?.value || "", state.dateValue);
    if (!nextDate || nextDate === state.dateValue) {
      return;
    }
    if (editor.access) return editor.navigation.open(nextDate, state.meetingType);
    state.activeTextTarget = null;
    state.activeShapeTarget = null;
    editor.decks.resetEditorInteractions();
    textEditing.leave();
    state.dateValue = nextDate;
    state.slideIndex = 0;
    state.editorOpen = false;
    editor.decks.resetUndoHistory();
    editor.decks.clearEditorInteractionClasses();
    editor.stage.render();
  }

  function handleFocusin(event) {
    if (!state.isOpen || !view.root?.contains(event.target)) {
      return;
    }
    const textField = event.target.closest?.("[data-presentation-text-field]");
    if (textField) textEditing.focus(textField);
    editor.selection.setActiveTextTargetFromElement(event.target);
    if (event.target.closest?.("[data-presentation-shape]")) {
      editor.selection.setActiveShapeTargetFromElement(event.target);
    }
  }

  return {
    handleInput, textEditing, commitPresentationTextField, shouldCommitPresentationTextOnEnter,
    handleFocusout, handleChange, handleFocusin,
  };
}
