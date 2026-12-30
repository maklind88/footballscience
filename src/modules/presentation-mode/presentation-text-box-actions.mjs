import { normalizeFontSize, normalizeHexColor } from "./presentation-style-values.mjs";
import { imageBounds } from "./presentation-image-bounds.mjs";
import {
  clampTextBoxHeight, clampTextBoxPosition, clampTextBoxWidth,
} from "./presentation-canvas-geometry.mjs";
import { maxTextOverrideLength, textBoxKinds } from "./presentation-deck-defaults.mjs";
import {
  normalizeTextOverrides, normalizeTextOverrideUpdatedAt, markTextOverrideUpdatedAt,
  normalizeTextFieldStyles, normalizeTextBoxes,
} from "./presentation-deck-normalization.mjs";

export function createPresentationTextBoxActions(editor) {
  const { documentRef, win, state } = editor;

  function addTextBox(options = {}) {
    const currentSlide = editor.model.buildModel().slides[state.slideIndex];
    if (!currentSlide?.id || currentSlide.readOnly) {
      return;
    }
    const kind = textBoxKinds.has(String(options.kind || "").trim()) ? String(options.kind).trim() : "text";
    const isSymbol = kind === "symbol";
    const isMedia = kind === "image" || kind === "video";
    const fallbackText = isSymbol ? "•" : kind === "image" ? "Image Placeholder" : kind === "video" ? "Video Placeholder" : "Text box";
    const text = String(options.text ?? fallbackText).slice(0, maxTextOverrideLength) || (options.recoverDraft ? "" : fallbackText);
    const fontSize = normalizeFontSize(options.fontSize || (isSymbol ? "88" : isMedia ? "32" : "36"));
    const textColor = normalizeHexColor(options.textColor, "#f8fafc");
    const width = clampTextBoxWidth(options.width || (isSymbol ? 14 : isMedia ? 34 : 30));
    const height = clampTextBoxHeight(options.height || (isSymbol ? 14 : isMedia ? 22 : 12));
    const position = clampTextBoxPosition(options.x ?? (isSymbol ? 46 : isMedia ? 34 : 56), options.y ?? (isSymbol ? 28 : isMedia ? 34 : 36), width, height);
    const suffix = options.pasted ? (win.crypto?.randomUUID?.() || Date.now()) : Date.now();
    const id = `${kind === "text" ? "textbox" : kind}-${suffix}`;
    const field = editor.selection.getTextBoxField(id);
    const updatedAt = new Date().toISOString();
    const mediaFields =
      isMedia
        ? Object.fromEntries(
            Object.entries({
              mediaId: String(options.mediaId || "").trim(),
              mediaLocal: Boolean(options.mediaLocal),
              mediaMimeType: String(options.mediaMimeType || "").trim(),
              mediaName: String(options.mediaName || "").trim(),
              mediaSize: Math.max(0, Number(options.mediaSize) || 0),
            }).filter(([, value]) => value !== "" && value !== 0 && value !== false)
          )
        : {};
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      textBoxes: normalizeTextBoxes({
        ...deck.textBoxes,
        [currentSlide.id]: [
          ...(deck.textBoxes?.[currentSlide.id] || []),
          {
            id,
            kind,
            text,
            x: position.x,
            y: position.y,
            width,
            height,
            ...(kind === "image" && options.mediaId ? imageBounds(options) : {}),
            fontSize,
            textColor,
            ...mediaFields,
            ...(options.playerId ? { playerId: options.playerId } : {}),
          },
        ],
      }),
      textFieldStyles: normalizeTextFieldStyles({
        ...deck.textFieldStyles,
        [currentSlide.id]: {
          ...(deck.textFieldStyles?.[currentSlide.id] || {}),
          [field]: {
            fontSize,
            textColor,
          },
        },
      }),
      textOverrides: normalizeTextOverrides({
        ...deck.textOverrides,
        [currentSlide.id]: {
          ...(deck.textOverrides?.[currentSlide.id] || {}),
          [field]: text,
        },
      }),
      textOverrideUpdatedAt: markTextOverrideUpdatedAt(deck, currentSlide.id, field, updatedAt),
    }));
    if (options.pasted && !editor.decks.getDeckForDate().textBoxes?.[currentSlide.id]?.some(box => box.id === id)) {
      throw new Error("The paste could not be saved. Check available storage and try again.");
    }
    state.activeShapeTarget = null;
    state.activeTextTarget = { field, infoId: "", slideId: currentSlide.id, textBoxId: id };
    editor.stage.render();
    editor.selection.focusActiveTextElement();
    if (kind === 'text') {
      const element = editor.selection.getActiveTextElement();
      if (element?.select) {
        if (options.pasted) element.setSelectionRange(text.length, text.length);
        else element.select();
      } else if (element?.isContentEditable) {
        const range = documentRef.createRange(); range.selectNodeContents(element);
        if (options.pasted) range.collapse(false);
        const selection = win.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      }
    }
    return field;
  }

  function addSymbolTextBox(symbol = "") {
    const text = String(symbol || "").trim();
    if (!text) {
      return;
    }
    addTextBox({
      kind: "symbol",
      text,
      width: 14,
      fontSize: "88",
      textColor: "#f8fafc",
      x: 45,
      y: 26,
    });
  }

  function deleteTextBox(slideId = "", boxId = "") {
    const safeSlideId = String(slideId || "").trim();
    const safeBoxId = String(boxId || "").trim();
    const field = editor.selection.getTextBoxField(safeBoxId);
    if (!safeSlideId || !safeBoxId) {
      return;
    }
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      textBoxes: normalizeTextBoxes({
        ...deck.textBoxes,
        [safeSlideId]: (deck.textBoxes?.[safeSlideId] || []).filter((box) => box.id !== safeBoxId),
      }),
      textFieldStyles: {
        ...deck.textFieldStyles,
        [safeSlideId]: Object.fromEntries(
          Object.entries(deck.textFieldStyles?.[safeSlideId] || {}).filter(([styleField]) => styleField !== field)
        ),
      },
      textOverrides: {
        ...deck.textOverrides,
        [safeSlideId]: Object.fromEntries(
          Object.entries(deck.textOverrides?.[safeSlideId] || {}).filter(([textField]) => textField !== field)
        ),
      },
      textOverrideUpdatedAt: normalizeTextOverrideUpdatedAt({
        ...deck.textOverrideUpdatedAt,
        [safeSlideId]: Object.fromEntries(
          Object.entries(deck.textOverrideUpdatedAt?.[safeSlideId] || {}).filter(([textField]) => textField !== field)
        ),
      }),
    }));
    if (!editor.decks.getDeckForDate().textBoxes?.[safeSlideId]?.some((box) => box.id === safeBoxId)) {
      editor.text.textEditing.discardDeletedRecord(`${state.dateValue}:${state.meetingType}:${safeSlideId}`, field);
    }
    state.activeTextTarget = null;
    editor.stage.render();
  }

  function duplicateTextBox(slideId = "", boxId = "") {
    const safeSlideId = String(slideId || "").trim();
    const safeBoxId = String(boxId || "").trim();
    const deck = editor.decks.getDeckForDate();
    const sourceBox = deck.textBoxes?.[safeSlideId]?.find((box) => box.id === safeBoxId);
    if (!safeSlideId || !safeBoxId || !sourceBox) {
      return;
    }
    const sourceKind = textBoxKinds.has(String(sourceBox.kind || "").trim()) ? String(sourceBox.kind).trim() : "text";
    const nextId = `${sourceKind === "text" ? "textbox" : sourceKind}-${Date.now()}`;
    const sourceField = editor.selection.getTextBoxField(safeBoxId);
    const nextField = editor.selection.getTextBoxField(nextId);
    const position = sourceBox.kind === "image"
      ? imageBounds({ ...sourceBox, x: Number(sourceBox.x) + 3, y: Number(sourceBox.y) + 3 })
      : clampTextBoxPosition(Number(sourceBox.x) + 3, Number(sourceBox.y) + 3, sourceBox.width, sourceBox.height);
    editor.decks.writeDeckForDate(state.dateValue, (currentDeck) => ({
      ...currentDeck,
      textBoxes: normalizeTextBoxes({
        ...currentDeck.textBoxes,
        [safeSlideId]: [
          ...(currentDeck.textBoxes?.[safeSlideId] || []),
          {
            ...sourceBox,
            id: nextId,
            x: position.x,
            y: position.y,
          },
        ],
      }),
      textFieldStyles: normalizeTextFieldStyles({
        ...currentDeck.textFieldStyles,
        [safeSlideId]: {
          ...(currentDeck.textFieldStyles?.[safeSlideId] || {}),
          [nextField]: {
            ...(currentDeck.textFieldStyles?.[safeSlideId]?.[sourceField] || {}),
            fontSize: currentDeck.textFieldStyles?.[safeSlideId]?.[sourceField]?.fontSize || sourceBox.fontSize || "36",
            textColor: currentDeck.textFieldStyles?.[safeSlideId]?.[sourceField]?.textColor || sourceBox.textColor || "#f8fafc",
          },
        },
      }),
      textOverrides: normalizeTextOverrides({
        ...currentDeck.textOverrides,
        [safeSlideId]: {
          ...(currentDeck.textOverrides?.[safeSlideId] || {}),
          [nextField]: currentDeck.textOverrides?.[safeSlideId]?.[sourceField] ?? sourceBox.text ?? "Text box",
        },
      }),
      textOverrideUpdatedAt: markTextOverrideUpdatedAt(currentDeck, safeSlideId, nextField, new Date().toISOString()),
    }));
    state.activeShapeTarget = null;
    state.activeTextTarget = { field: nextField, infoId: "", slideId: safeSlideId, textBoxId: nextId };
    state.contextMenu = null;
    editor.stage.render();
    editor.selection.focusActiveTextElement();
  }

  function updateTextBoxPosition(slideId = "", boxId = "", x = 0, y = 0) {
    const safeSlideId = String(slideId || "").trim();
    const safeBoxId = String(boxId || "").trim();
    if (!safeSlideId || !safeBoxId) {
      return;
    }
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      textBoxes: normalizeTextBoxes({
        ...deck.textBoxes,
        [safeSlideId]: (deck.textBoxes?.[safeSlideId] || []).map((box) => {
          if (box.id !== safeBoxId) {
            return box;
          }
          return {
            ...box,
            ...(box.kind === "image" ? imageBounds({ ...box, x, y }) : clampTextBoxPosition(x, y, box.width, box.height)),
          };
        }),
      }),
    }));
    state.activeShapeTarget = null;
    state.activeTextTarget = { field: editor.selection.getTextBoxField(safeBoxId), infoId: "", slideId: safeSlideId, textBoxId: safeBoxId };
    editor.stage.render();
  }

  function fitActiveTextBox() {
    const target = state.activeTextTarget;
    const element = editor.selection.getActiveTextElement();
    const shell = element?.closest('.presentation-free-text-box-shell.is-text');
    const slide = shell?.closest('.presentation-slide');
    if (!target?.textBoxId || !shell || !slide) return;
    const box = editor.decks.getDeckForDate().textBoxes?.[target.slideId]?.find(item => item.id === target.textBoxId);
    const bounds = slide.getBoundingClientRect();
    if (!box || !bounds.width || !bounds.height) return;
    const rect = shell.getBoundingClientRect();
    const maxWidth = Math.min(70, 96 - box.x);
    const maxHeight = Math.min(84, 96 - box.y);
    let width = Math.min(maxWidth, Math.max(rect.width, element.scrollWidth + 2) / bounds.width * 100);
    let height = Math.max(rect.height, element.scrollHeight + 2) / bounds.height * 100;
    // If growing downward is insufficient, use the remaining horizontal space
    // before measuring wrapped text again. Restore the DOM before saving.
    if (height > maxHeight && width < maxWidth) {
      const previousWidth = shell.style.width;
      try {
        shell.style.width = `${maxWidth}%`;
        width = maxWidth;
        height = Math.max(rect.height, element.scrollHeight + 2) / bounds.height * 100;
      } finally { shell.style.width = previousWidth; }
    }
    updateTextBoxBounds(target.slideId, target.textBoxId, {
      width, height: Math.min(maxHeight, height),
    }, editor.decks.getDeckForDate().textFieldStyles?.[target.slideId]?.[target.field]?.fontSize || box.fontSize || '36');
  }

  function updateTextBoxBounds(slideId = "", boxId = "", bounds = {}, fontSize = "") {
    const safeSlideId = String(slideId || "").trim();
    const safeBoxId = String(boxId || "").trim();
    const field = editor.selection.getTextBoxField(safeBoxId);
    if (!safeSlideId || !safeBoxId) {
      return;
    }
    let safeFontSize = "";
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      textBoxes: normalizeTextBoxes({
        ...deck.textBoxes,
        [safeSlideId]: (deck.textBoxes?.[safeSlideId] || []).map((box) => {
          if (box.id !== safeBoxId) {
            return box;
          }
          const safeWidth = clampTextBoxWidth(bounds.width ?? box.width);
          const safeHeight = clampTextBoxHeight(bounds.height ?? box.height);
          safeFontSize = normalizeFontSize(fontSize || bounds.fontSize || box.fontSize || "36");
          return {
            ...box,
            ...clampTextBoxPosition(bounds.x ?? box.x, bounds.y ?? box.y, safeWidth, safeHeight),
            width: safeWidth,
            height: safeHeight,
            ...(box.kind === "image" ? imageBounds({ ...box, ...bounds }) : {}),
            fontSize: safeFontSize,
          };
        }),
      }),
      textFieldStyles: normalizeTextFieldStyles({
        ...deck.textFieldStyles,
        [safeSlideId]: {
          ...(deck.textFieldStyles?.[safeSlideId] || {}),
          [field]: {
            ...(deck.textFieldStyles?.[safeSlideId]?.[field] || {}),
            fontSize: safeFontSize || normalizeFontSize(fontSize || bounds.fontSize || "36"),
          },
        },
      }),
    }));
    state.activeShapeTarget = null;
    state.activeTextTarget = { field, infoId: "", slideId: safeSlideId, textBoxId: safeBoxId };
    editor.stage.render();
    editor.selection.focusActiveTextElement();
  }

  return {
    addTextBox, addSymbolTextBox, deleteTextBox, duplicateTextBox, updateTextBoxPosition,
    fitActiveTextBox, updateTextBoxBounds,
  };
}
