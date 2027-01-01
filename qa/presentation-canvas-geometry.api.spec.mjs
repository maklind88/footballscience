import { test, expect } from "@playwright/test";
import { createBoxGestures } from "../src/modules/presentation-mode/presentation-box-gestures.mjs";
import {
  clampShapePosition, clampTextBoxPosition, getDrawnShapeBounds, getResizedShapeBounds,
  getResizedTextBoxBounds,
} from "../src/modules/presentation-mode/presentation-canvas-geometry.mjs";
import { normalizeDeck } from "../src/modules/presentation-mode/presentation-deck-normalization.mjs";

const resize = {
  startX: 5, startY: 5, startWidth: 10, startHeight: 6, startFontSize: 20,
  startClientX: 0, startClientY: 0, slideWidth: 1280, slideHeight: 720, axis: "se",
};

test("a dense slide keeps independently editable text, media and rules through save and reload", () => {
  const boxes = Array.from({ length: 47 }, (_, index) => ({
    id: `item-${index}`, text: `Item ${index}`, width: 4.6875, height: 3.1944, x: 91.4, y: 0,
  }));
  boxes.push({ id: "photo", kind: "image", mediaId: "shared-v1-photo", width: 2.5, height: 5.72, x: 0, y: 1.5 });
  const rules = Array.from({ length: 48 }, (_, index) => ({
    id: `rule-${index}`, type: "rect", x: 0, y: index, width: 100, height: 0.14, strokeWidth: 0,
  }));
  const original = { infoSlides: [{ id: "agenda", layout: "blank", canvasOnly: true }],
    textBoxes: { agenda: boxes }, shapes: { agenda: rules } };
  const deck = normalizeDeck(original);
  expect(deck.textBoxes.agenda).toMatchObject(boxes);
  expect(deck.shapes.agenda).toMatchObject(rules);
  expect(normalizeDeck(JSON.parse(JSON.stringify(deck)))).toEqual(deck);
});

test("edge and size limits agree for drawing, dragging and resizing", () => {
  const draw = { type: "rect", slideRect: { left: 0, top: 0, width: 1280, height: 720 },
    startPoint: { x: 0, y: 0 }, startClientX: 0, startClientY: 0 };
  expect(getDrawnShapeBounds(draw, { clientX: 0, clientY: 720 }))
    .toEqual({ x: 0, y: 0, width: 0.07, height: 100 });
  expect(clampShapePosition(105, -10, 0.07, 100)).toEqual({ x: 99.93, y: 0 });
  expect(clampTextBoxPosition(-2, 120, 100, 2)).toEqual({ x: 0, y: 98 });
  expect(getResizedTextBoxBounds(resize, { clientX: 1280, clientY: 720 }))
    .toMatchObject({ x: 5, y: 5, width: 95, height: 95 });
  expect(getResizedTextBoxBounds({ ...resize, axis: "nw" }, { clientX: 1280, clientY: 720 }))
    .toMatchObject({ x: 13, y: 9, width: 2, height: 2 });
  expect(getResizedShapeBounds({ ...resize, type: "rect", axis: "nw" }, { clientX: -300, clientY: -300 }))
    .toEqual({ x: 0, y: 0, width: 15, height: 11 });
});

test("old rectangles retain their default outline while explicit outlines are bounded", () => {
  const shapes = [{}, { strokeWidth: 0 }, { strokeWidth: 1 }, { strokeWidth: 999 },
    { strokeWidth: "abc" }, { strokeWidth: null }, { type: "arrow", strokeWidth: 4 }];
  const deck = normalizeDeck({ shapes: { cover: shapes } });
  expect(deck.shapes.cover.map(item => item.strokeWidth)).toEqual([undefined, 0, 1, 12, undefined, undefined, undefined]);
  expect(deck.shapes.cover[0]).toMatchObject({ x: 18, y: 24, width: 12, height: 12 });
});

test("resize preview uses the same font units as the slide", () => {
  for (const precision of [true, false]) {
    const state = {};
    const text = { style: {} };
    const slide = { classList: { contains: value => precision && value === "is-precision-canvas" },
      getBoundingClientRect: () => ({ width: 1280, height: 720 }) };
    const shell = { style: {}, classList: { add() {} }, closest: () => slide,
      getBoundingClientRect: () => ({}), querySelector: () => text };
    const box = { id: "title", kind: "text", width: 10, height: 6, x: 5, y: 5, fontSize: "20" };
    const { beginTextBoxResize, gestures } = createBoxGestures({
      state, documentRef: {}, syncTextToolbar() {}, getTextBoxField: id => id,
      getDeckForDate: () => ({ textBoxes: { agenda: [box] } }),
    });
    beginTextBoxResize({ clientX: 0, clientY: 0 }, { closest: () => shell,
      dataset: { presentationSlideId: "agenda", presentationResizeTextBox: "title", presentationResizeAxis: "e" } });
    gestures.forEach(([update]) => update({ clientX: 128, clientY: 0 }));
    expect(shell.style.width).toBe("20%");
    expect(text.style.fontSize).toBe(precision ? "calc(100cqw * 40 / 1280)" : "2.5rem");
  }
});
