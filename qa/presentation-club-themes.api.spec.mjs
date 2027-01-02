import { test, expect } from "@playwright/test";
import { crestColors, primaryThemes, sampleClubCrest } from "../src/modules/presentation-mode/presentation-club-themes.mjs";
import {
  getContrastRatio, getMatchingPresentationTheme, normalizePresentationSlideStyle, presentationThemeStyle, themeForSlide,
} from "../src/modules/presentation-mode/presentation-mode-themes.mjs";

test("club colors are local to the brand and saved as a complete, stable palette", () => {
  const courage = { teamName: "North Carolina Courage" };
  const pixel = [8, 125, 80, 255];
  const pixels = [...pixel, ...pixel, 245, 211, 12, 255, 255, 255, 255, 255, 192, 23, 9, 0];
  expect(crestColors(pixels)).toEqual({ primary: "#087d50", secondary: "#f5d30c" });
  const club = { teamName: "Another Club", logoUrl: "crest.svg" };
  const context = { drawImage() {}, getImageData: () => ({ data: pixels }) };
  sampleClubCrest(club, { complete: true, naturalWidth: 200, getAttribute: () => "crest.svg",
    ownerDocument: { createElement: () => ({ getContext: () => context }) } });
  expect(primaryThemes(club)).toEqual(primaryThemes({ primaryColor: "#087d50", secondaryColor: "#f5d30c" }));
  expect(primaryThemes(club)).not.toEqual(primaryThemes({ ...club }));
  const saved = presentationThemeStyle("club-dark", {}, courage);
  expect(saved).toMatchObject({ backgroundColor: "#091f35", textColor: "#fcfaf4", accentColor: "#e2c27c" });
  expect(getMatchingPresentationTheme(saved, courage).label).toBe("Navy");
  expect(getMatchingPresentationTheme(saved, club)).toBeUndefined();
  expect(normalizePresentationSlideStyle(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  expect(normalizePresentationSlideStyle({ theme: "classic" }).backgroundColor).toBe("#08120f");
});

test("extreme or missing badge colors still yield high contrast and a neutral pair", () => {
  for (const primaryColor of ["#ffff00", "#00ffff", "#000000", "#ffffff", "#ff0000", "invalid", undefined]) {
    const themes = primaryThemes({ primaryColor });
    expect(themes.slice(2)).toEqual(primaryThemes().slice(2));
    for (const theme of themes) {
      expect(getContrastRatio(theme.backgroundColor, theme.textColor)).toBeGreaterThan(7);
      expect(getContrastRatio(theme.backgroundColor, theme.accentColor)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("title-first layout is stable after edits, and respects a pre-positioned or animated cover", () => {
  const style = presentationThemeStyle("paper");
  const slide = { type: "cover", textFieldStyles: { "cover.title": { offsetY: 13 } } };
  expect(themeForSlide(style, slide)).not.toHaveProperty("titleFirst");
  const title = themeForSlide(style, { type: "cover" });
  expect(normalizePresentationSlideStyle(title).titleFirst).toBe(true);
  expect(themeForSlide(style, { ...slide, style: title }).titleFirst).toBe(true);
  expect(themeForSlide(title, { type: "info" })).toEqual(style);
  expect(themeForSlide(style, { type: "cover", textFieldStyles: { "cover.title": { motion: [{}] } } })).not.toHaveProperty("titleFirst");
});
