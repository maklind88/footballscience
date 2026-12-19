import { expect, test } from "@playwright/test";
import {
  normalizeFontSize,
  normalizeHexColor,
  normalizeInfoMediaOffset,
  normalizeInfoMediaSize,
  normalizeOpacity,
} from "../src/modules/presentation-mode/presentation-style-values.mjs";

test("presentation fonts keep legacy sizes and always resolve to bounded numeric text", () => {
  expect(["Normal", " large ", "Hero", 4, 150].map(normalizeFontSize)).toEqual(["40", "56", "72", "16", "128"]);
  for (const value of ["", "bad size", "constructor", "__proto__"]) {
    expect(normalizeFontSize(value)).toBe("56");
  }
});

test("presentation colors and opacity retain explicit fallbacks and zero opacity", () => {
  expect(normalizeHexColor(" #AaBbCC ")).toBe("#AaBbCC");
  expect(normalizeHexColor("bad", "")).toBe("");
  expect(normalizeOpacity(0, 90)).toBe(0);
  expect(normalizeOpacity("bad", 86.7)).toBe(87);
  expect(normalizeOpacity(120)).toBe(100);
});

test("presentation media distinguishes missing dimensions from zero and bounds offsets", () => {
  expect(normalizeInfoMediaSize(" ", 83)).toBe(83);
  expect(normalizeInfoMediaSize(0)).toBe(30);
  expect(normalizeInfoMediaSize(234)).toBe(180);
  expect(normalizeInfoMediaOffset(-55)).toBe(-40);
  expect(normalizeInfoMediaOffset(73)).toBe(40);
  expect(normalizeInfoMediaOffset("bad", 1.237)).toBe(1.24);
});
