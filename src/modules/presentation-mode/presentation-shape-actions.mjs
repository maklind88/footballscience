import { normalizeHexColor, normalizeOpacity } from "./presentation-style-values.mjs";
import { hasVectorShape } from "./presentation-asset-catalog.mjs";
import { normalizePresentationSlideStyle } from "./presentation-mode-themes.mjs";
import {
  clampShapePosition, getShapeDefaults, normalizeShapeSize, normalizeShapeType,
} from "./presentation-canvas-geometry.mjs";
import { normalizeShapes } from "./presentation-deck-normalization.mjs";

export function createPresentationShapeActions(editor) {
  const { state, view } = editor;

  function addShape(type = "rect", bounds = null) {
    const safeType = normalizeShapeType(type);
    const currentSlide = editor.model.buildModel().slides[state.slideIndex];
    if (!currentSlide?.id || currentSlide.readOnly) {
      return;
    }
    const id = `shape-${Date.now()}`;
    const defaultSize = getShapeDefaults(safeType);
    const size = normalizeShapeSize(safeType, bounds?.width ?? defaultSize.width, bounds?.height ?? defaultSize.height);
    const position = clampShapePosition(bounds?.x ?? 42, bounds?.y ?? 34, size.width, size.height);
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      shapes: normalizeShapes({
        ...deck.shapes,
        [currentSlide.id]: [
          ...(deck.shapes?.[currentSlide.id] || []),
          {
            id,
            type: safeType,
            ...position,
            ...size,
            fillColor: "#38bdf8",
            opacity: 90,
            strokeColor: hasVectorShape(safeType) ? normalizePresentationSlideStyle(currentSlide.style, { accentColor: currentSlide.accentColor }).textColor : "#f8fafc",
          },
        ],
      }),
    }));
    state.activeTextTarget = null;
    state.activeShapeTarget = { shapeId: id, slideId: currentSlide.id };
    editor.stage.render();
  }

  function getActiveShapeElement() {
    const target = state.activeShapeTarget;
    if (!view.root || !target?.slideId || !target.shapeId) {
      return null;
    }
    return [...view.root.querySelectorAll("[data-presentation-shape]")].find(
      (element) =>
        element.dataset.presentationSlideId === target.slideId &&
        element.dataset.presentationShapeId === target.shapeId
    );
  }

  function applyShapeStyleToElement(shape = {}) {
    const element = getActiveShapeElement();
    if (!element || !shape) {
      return;
    }
    element.style.setProperty("--presentation-shape-fill", normalizeHexColor(shape.fillColor, "#38bdf8"));
    element.style.setProperty("--presentation-shape-stroke", normalizeHexColor(shape.strokeColor, "#f8fafc"));
    element.style.setProperty("--presentation-shape-opacity", String(normalizeOpacity(shape.opacity, 90) / 100));
  }

  function updateActiveShapeStyle(field = "", value = "") {
    const target = state.activeShapeTarget;
    const allowedFields = new Set(["fillColor", "strokeColor", "opacity"]);
    if (!target?.slideId || !target.shapeId || !allowedFields.has(field)) {
      return;
    }
    let nextActiveShape = null;
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      shapes: normalizeShapes({
        ...deck.shapes,
        [target.slideId]: (deck.shapes?.[target.slideId] || []).map((shape) =>
          shape.id === target.shapeId
            ? (nextActiveShape = {
                ...shape,
                [field]:
                  field === "opacity"
                    ? normalizeOpacity(value, shape.opacity)
                    : normalizeHexColor(value, shape[field] || (field === "strokeColor" ? "#f8fafc" : "#38bdf8")),
              })
            : shape
        ),
      }),
    }));
    if (nextActiveShape) {
      applyShapeStyleToElement(nextActiveShape);
    }
    editor.selection.syncTextToolbar();
  }

  function deleteShape(slideId = "", shapeId = "") {
    const safeSlideId = String(slideId || "").trim();
    const safeShapeId = String(shapeId || "").trim();
    if (!safeSlideId || !safeShapeId) {
      return;
    }
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      textFieldStyles: {
        ...deck.textFieldStyles,
        [safeSlideId]: Object.fromEntries(Object.entries(deck.textFieldStyles?.[safeSlideId] || {}).filter(([field]) => field !== `shape.${safeShapeId}`)),
      },
      shapes: normalizeShapes({
        ...deck.shapes,
        [safeSlideId]: (deck.shapes?.[safeSlideId] || []).filter((shape) => shape.id !== safeShapeId),
      }),
    }));
    state.activeShapeTarget = null;
    editor.stage.render();
  }

  function duplicateShape(slideId = "", shapeId = "") {
    const safeSlideId = String(slideId || "").trim();
    const safeShapeId = String(shapeId || "").trim();
    const deck = editor.decks.getDeckForDate();
    const sourceShape = deck.shapes?.[safeSlideId]?.find((shape) => shape.id === safeShapeId);
    if (!safeSlideId || !safeShapeId || !sourceShape) {
      return;
    }
    const nextId = `shape-${Date.now()}`;
    const position = clampShapePosition(Number(sourceShape.x) + 3, Number(sourceShape.y) + 3, sourceShape.width, sourceShape.height);
    editor.decks.writeDeckForDate(state.dateValue, (currentDeck) => ({
      ...currentDeck,
      textFieldStyles: {
        ...currentDeck.textFieldStyles,
        [safeSlideId]: {
          ...currentDeck.textFieldStyles?.[safeSlideId],
          ...(currentDeck.textFieldStyles?.[safeSlideId]?.[`shape.${safeShapeId}`]
            ? { [`shape.${nextId}`]: structuredClone(currentDeck.textFieldStyles[safeSlideId][`shape.${safeShapeId}`]) } : {}),
        },
      },
      shapes: normalizeShapes({
        ...currentDeck.shapes,
        [safeSlideId]: [
          ...(currentDeck.shapes?.[safeSlideId] || []),
          {
            ...sourceShape,
            id: nextId,
            x: position.x,
            y: position.y,
          },
        ],
      }),
    }));
    state.activeTextTarget = null;
    state.activeShapeTarget = { shapeId: nextId, slideId: safeSlideId };
    state.contextMenu = null;
    editor.stage.render();
  }

  function updateShapePosition(slideId = "", shapeId = "", x = 0, y = 0) {
    const safeSlideId = String(slideId || "").trim();
    const safeShapeId = String(shapeId || "").trim();
    if (!safeSlideId || !safeShapeId) {
      return;
    }
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      shapes: normalizeShapes({
        ...deck.shapes,
        [safeSlideId]: (deck.shapes?.[safeSlideId] || []).map((shape) =>
          shape.id === safeShapeId ? { ...shape, ...clampShapePosition(x, y, shape.width, shape.height) } : shape
        ),
      }),
    }));
    state.activeShapeTarget = { shapeId: safeShapeId, slideId: safeSlideId };
    editor.stage.render();
  }

  function updateShapeBounds(slideId = "", shapeId = "", bounds = {}) {
    const safeSlideId = String(slideId || "").trim();
    const safeShapeId = String(shapeId || "").trim();
    if (!safeSlideId || !safeShapeId) {
      return;
    }
    editor.decks.writeDeckForDate(state.dateValue, (deck) => ({
      ...deck,
      shapes: normalizeShapes({
        ...deck.shapes,
        [safeSlideId]: (deck.shapes?.[safeSlideId] || []).map((shape) => {
          if (shape.id !== safeShapeId) {
            return shape;
          }
          const size = normalizeShapeSize(shape.type, bounds.width ?? shape.width, bounds.height ?? shape.height);
          return {
            ...shape,
            ...clampShapePosition(bounds.x ?? shape.x, bounds.y ?? shape.y, size.width, size.height),
            ...size,
          };
        }),
      }),
    }));
    state.activeShapeTarget = { shapeId: safeShapeId, slideId: safeSlideId };
    editor.stage.render();
  }

  function selectShapeTool(type = "rect") {
    state.shapeDrawTool = normalizeShapeType(type);
    state.activeTextTarget = null;
    state.activeShapeTarget = null;
    editor.selection.syncTextToolbar();
    editor.stage.render();
  }

  return {
    addShape, updateActiveShapeStyle, deleteShape, duplicateShape, updateShapePosition,
    updateShapeBounds, selectShapeTool,
  };
}
