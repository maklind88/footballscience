import { createThemePanel } from "./presentation-theme-panel.mjs";
import { createStylePanel } from "./presentation-style-panel.mjs";
import { createInlineTextTools } from "./presentation-inline-text.mjs";
import { createColorPanel } from "./presentation-color-panel.mjs";
import { assetByType } from "./presentation-asset-catalog.mjs";
import { createLineupBoardEditor } from "./presentation-lineup-board-editor.mjs";
import { createMotionPlayback } from "./presentation-motion.mjs";
import { restoreTextSelection } from "./presentation-text-range.mjs";
import { presentationPlayers, createObjectTools } from "./presentation-object-tools.mjs";
import { normalizePresentationSlideStyle } from "./presentation-mode-themes.mjs";
import { maxTextBoxesPerSlide } from "./presentation-deck-defaults.mjs";
import { normalizeTextBoxes } from "./presentation-deck-normalization.mjs";
import { createTransitionEditor } from "./presentation-transition-editor.mjs";
import { commitCanvasEdit } from "./presentation-canvas-edit.mjs";
import { selectionMotionTarget } from "./presentation-motion-builds.mjs";

export function createPresentationEditorTools(editor) {
  const { documentRef, win, getPlayerProfilesState, state, view } = editor;

  const themePanel = createThemePanel({
    getRoot: () => view.root,
    getStyle: () => { const model=editor.model.buildModel(); return normalizePresentationSlideStyle(model.slides[model.slideIndex]?.style); },
    applyTheme: value => editor.fields.updateCurrentSlideStyle(typeof value === 'string' ? 'theme' : 'palette', value),
  });
  const inlineText = createInlineTextTools({
    win, getRoot: () => view.root, getField: editor.selection.getActiveTextElement, getStyle: editor.selection.getActiveTextStyle,
    apply: (field, value) => {
      editor.selection.updateActiveTextStyle(field, value);
      if (value && String(editor.selection.getActiveTextStyle()[field] || "") !== String(value)) throw new Error("Style not saved");
    },
    done: () => {
      editor.selection.getActiveTextElement()?.blur?.();
      editor.selection.hideTextToolbar();
    },
  });
  const stylePanel = createStylePanel({
    getRoot: () => view.root,
    getContext: () => {
      const element = editor.selection.getActiveTextElement(), shape = editor.selection.getActiveShape();
      const rootSize = parseFloat(win.getComputedStyle?.(documentRef.documentElement).fontSize) || 16;
      const renderedSize = element ? (parseFloat(win.getComputedStyle?.(element).fontSize) || 56) / rootSize * 16 : 56;
      const style = editor.selection.getActiveTextStyle();
      return { key: `${state.meetingType}:${state.dateValue}:${state.slideIndex}:${state.activeShapeTarget?.shapeId || state.activeTextTarget?.field || ''}`,
        text: Boolean(element), shape: Boolean(shape), fontSize: style.fontSize, selected: style.selected,
        weight: style.fontWeight || (element && win.getComputedStyle(element).fontWeight),
        textOverflow: Boolean(element?.closest('.presentation-free-text-box-shell.is-text') && (element.scrollHeight > element.clientHeight + 2 || element.scrollWidth > element.clientWidth + 2)),
        renderedSize, name: shape ? assetByType.get(shape.type)?.label || 'Shape' : element?.getAttribute('aria-label') || 'Text' };
    },
    applyStyle: (kind, value) => {
      if (kind === 'fontSize' || kind === 'textColor' || kind === 'fontWeight') editor.selection.updateActiveTextStyle(kind, value);
      else if (kind === 'fitBox') editor.boxes.fitActiveTextBox();
      else if (kind === 'opacity') editor.shapes.updateActiveShapeStyle('opacity', value);
      else editor.fields.updateCurrentSlideStyle(kind, value);
    },
  });
  const colorPanel = createColorPanel({
    getRoot: () => view.root,
    getContext: () => {
      const model = editor.model.buildModel(), slide = model.slides[model.slideIndex];
      return { key: `${state.dateValue}:${state.meetingType}:${slide?.id}:${state.activeShapeTarget?.shapeId || state.activeTextTarget?.field || ''}`, style: normalizePresentationSlideStyle(slide?.style) };
    },
    applyColor: (channel, value) => {
      if (channel === 'text') editor.selection.updateActiveTextStyle('textColor', value);
      else if (channel === 'fill' || channel === 'line') editor.shapes.updateActiveShapeStyle(channel === 'fill' ? 'fillColor' : 'strokeColor', value);
      else editor.fields.updateCurrentSlideStyle('backgroundColor', value);
    },
  });
  const motionPlayback = createMotionPlayback(win, {
    onTick() {
      if (state.presenting) editor.player.playbackSession.syncTiming();
      else if (motionPlayback.status().preview) objectTools.sync();
    },
  });
  const objectTools = createObjectTools({
    transitionEditor: createTransitionEditor(editor),
    getRoot: () => view.root, getModel: editor.model.buildModel,
    getTarget: () => {
      const batch = editor.selection.marquee.current;
      if (batch) return selectionMotionTarget(batch);
      return state.activeShapeTarget
        ? { ...state.activeShapeTarget, field: `shape.${state.activeShapeTarget.shapeId}` }
        : state.activeTextTarget;
    },
    playback: motionPlayback, render: editor.stage.render,
    selectTarget: field => {
      editor.selection.marquee.clear();
      const element = [...(view.root?.querySelectorAll('[data-presentation-motion-field]') || [])].find(el => el.dataset.presentationMotionField === field);
      if (!element) { state.activeShapeTarget = null; state.activeTextTarget = null; editor.selection.syncTextToolbar(); return; }
      if (element.matches('[data-presentation-shape]')) editor.selection.setActiveShapeTargetFromElement(element);
      else editor.selection.setActiveTextTargetFromElement(element);
    },
    saveStyles: (styles, range, timingOnly = false) => {
      const batch = editor.selection.marquee.current;
      if (batch) {
        const model = editor.model.buildModel();
        const deck = commitCanvasEdit(editor, model, batch.targets, (current, id) => ({
          ...current, textFieldStyles: { ...current.textFieldStyles, [id]: styles },
        }));
        if (!deck) return false;
        if (timingOnly) {
          batch.deck = deck;
          editor.selection.syncHistoryControls();
        } else editor.selection.marquee.renderSelection(model.slides[model.slideIndex], batch.targets, deck);
        return true;
      }
      motionPlayback.stop();
      editor.text.textEditing.leave();
      const slide = editor.model.buildModel().slides[state.slideIndex];
      if (!slide || slide.readOnly || state.presenting || editor.access?.viewing() || editor.text.textEditing.hasPendingChanges()) return;
      editor.decks.writeDeckForDate(state.dateValue, deck => ({ ...deck, textFieldStyles: { ...deck.textFieldStyles, [slide.id]: styles } }));
      if (timingOnly) {
        editor.selection.syncHistoryControls();
        return true;
      }
      editor.stage.render();
      if (range) {
        const field = editor.selection.getActiveTextElement();
        field?.focus({ preventScroll: true });
        restoreTextSelection(field, range);
      }
    },
    insertPlayer: (id) => {
      const player = presentationPlayers(getPlayerProfilesState()).find(p => p.id === id);
      if (player?.photoUrl) editor.boxes.addTextBox({ kind: "image", playerId: player.id, text: player.name, width: 16, height: 28 });
    },
  });
  const lineupEditor = createLineupBoardEditor({
    getRoot: () => view.root, getModel: editor.model.buildModel, render: editor.stage.render, maxBoxes: maxTextBoxesPerSlide,
    select: (slideId, textBoxId) => {
      state.activeShapeTarget = null;
      state.activeTextTarget = { slideId, textBoxId, field: editor.selection.getTextBoxField(textBoxId), infoId: "" };
    },
    updateBoxes: (slideId, update) => {
      const slide = editor.model.buildModel().slides[state.slideIndex];
      if (state.presenting || !slide || slide.readOnly || slide.id !== slideId) return;
      motionPlayback.stop(); editor.text.textEditing.leave();
      editor.decks.writeDeckForDate(state.dateValue, deck => ({ ...deck,
        textBoxes: normalizeTextBoxes({ ...deck.textBoxes, [slideId]: update(deck.textBoxes?.[slideId] || []) }),
      }));
    },
  });

  return { themePanel, inlineText, stylePanel, colorPanel, motionPlayback, objectTools, lineupEditor };
}
