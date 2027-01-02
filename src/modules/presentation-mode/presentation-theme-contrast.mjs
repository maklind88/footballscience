import {
  getContrastRatio, getPresentationThemeTint, normalizePresentationSlideStyle, textPaletteKey,
} from "./presentation-mode-themes.mjs";
import { normalizeHexColor, normalizeOpacity } from "./presentation-style-values.mjs";

// A second emphasis color keeps two-column comparisons distinct, even when
// the chosen theme uses blue as its primary accent.
const secondary = {
  "club-dark": "#a5c8e7", "club-light": "#23597c", graphite: "#a8c0ce", paper: "#69473b",
  whiteboard: "#086756", clean: "#26548b", recovery: "#436244", medical: "#374d83",
  classic: "#9dc9f6", matchday: "#96c9ff", blueprint: "#8ce5c5", stadium: "#87dfd8",
  tactical: "#96d8f9", filmroom: "#a9d9cf",
};

const rgb = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));

function mix(base, tint, amount) {
  const dest = rgb(tint);
  return "#" + rgb(base).map((v, i) =>
    Math.round(v + (dest[i] - v) * amount).toString(16).padStart(2, "0")).join("");
}

// Check both ends of a gradient, including the opacity of any overlapping
// panel. Aim a little above the minimum for small labels on a projector.
function legible(color, backgrounds) {
  const score = ink => Math.min(...backgrounds.map(bg => getContrastRatio(bg, ink)));
  if (score(color) >= 4.5) return color;
  const target = score("#ffffff") > score("#000000") ? "#ffffff" : "#000000";
  for (let i = 1; i < 10; i++) {
    const shade = mix(color, target, i / 10);
    if (score(shade) >= 5) return shade;
  }
  return target;
}

function palette(style) {
  const { backgroundColor: bg, textColor: ink, accentColor } = style;
  const backgrounds = [bg, getPresentationThemeTint(style)];
  const dark = getContrastRatio(bg, "#ffffff") > getContrastRatio(bg, "#000000");
  // Linked schedules also place accent text on an 8% tinted surface.
  const accent = legible(accentColor, [...backgrounds, mix(bg, accentColor, .08)]);
  const alternate = legible(secondary[style.theme] || (dark ? "#a7c9fc" : "#284c82"), backgrounds);
  const muted = legible(mix(bg, ink, .77), backgrounds);
  return { dark, bg, backgrounds, ink, accent, alternate, muted, rule: mix(bg, ink, dark ? .26 : .19) };
}

function textInk(source, colors, themed) {
  const color = normalizeHexColor(source, colors.ink);
  if (!themed || color === colors.ink || color === colors.accent) return color;
  const [r, g, b] = rgb(color);
  const high = Math.max(r, g, b), low = Math.min(r, g, b);
  // Black, navy, grey and white from a previous canvas become theme ink.
  if (high <= 78 || high - low < 34 || low >= 226) {
    return high > 95 && high < 190 ? colors.muted : colors.ink;
  }
  // Keep warning and highlight hues. Blue and teal are the two common
  // heading/bullet families in editable coaching diagrams and tables.
  if (g > r && g >= b) return colors.accent;
  if (b > g && g > r) return colors.alternate;
  return color;
}

function covers(shape, box) {
  const x = (box.x + box.width / 2 - shape.x) / shape.width;
  const y = (box.y + box.height / 2 - shape.y) / shape.height;
  if (shape.type === "circle") return (x - .5) ** 2 + (y - .5) ** 2 <= .25;
  return shape.type === "rect" && x >= 0 && x <= 1 && y >= 0 && y <= 1;
}

function shapeForDisplay(shape, boxes, colors, precision) {
  const fill = normalizeHexColor(shape.fillColor);
  const [r, g, b] = rgb(fill);
  const neutral = Math.max(r, g, b) - Math.min(r, g, b) < 55;
  if (precision && ["circle", "rect"].includes(shape.type) && shape.width <= 1.6 && shape.height <= 3) {
    const dot = legible(textInk(fill, colors, true), colors.backgrounds);
    return { ...shape, fillColor: dot, strokeColor: dot };
  }
  if (shape.type !== "rect") return shape;
  if (precision && neutral && Math.min(shape.height, shape.width) < .75) {
    return { ...shape, fillColor: colors.rule, strokeColor: colors.rule };
  }
  // Only adapt paper-like backplates with text. Leave arbitrary shapes,
  // diagrams, team colors, photos and strong colored fills alone.
  if (!neutral || Math.min(r, g, b) < 175 || !boxes.some(box => covers(shape, box))) return shape;
  const paper = Math.min(r, g, b) > 242;
  const tint = b > g ? colors.alternate : colors.accent;
  const surface = paper ? mix(colors.bg, colors.ink, colors.dark ? .055 : .023)
    : mix(colors.bg, tint, colors.dark ? .15 : .105);
  return { ...shape, fillColor: surface, strokeColor: colors.rule };
}

function backgroundsOf(box, shapes, backgrounds) {
  if (!box) return backgrounds;
  let surfaces = backgrounds;
  for (const shape of shapes) {
    if (!covers(shape, box)) continue;
    const fill = normalizeHexColor(shape.fillColor);
    const opacity = normalizeOpacity(shape.opacity, 90) / 100;
    surfaces = surfaces.map(bg => mix(bg, fill, opacity));
  }
  return surfaces;
}

// Project styles into a render-only copy. The editor, previews and audience
// share this path. Neither the underlying deck nor its text ranges are edited.
export function slideForDisplay(slide) {
  const style = normalizePresentationSlideStyle(slide.style, { accentColor: slide.accentColor });
  const colors = palette(style);
  if (!style.treatment && !colors.dark) return slide;
  const activePalette = textPaletteKey(style);
  const boxes = (slide.textBoxes || []).filter(box =>
    !box.hiddenByArchive && (!box.kind || box.kind === "text" || box.kind === "symbol"));
  const precision = slide.infoSlide?.precisionCanvas || slide.precisionCanvas;
  const shapes = (slide.shapes || []).map(shape => shapeForDisplay(shape, boxes, colors, precision));
  const fields = { ...slide.textFieldStyles };
  const byField = new Map(boxes.map(box => ["textbox." + box.id + ".text", box]));
  for (const key of new Set([...Object.keys(fields), ...byField.keys()])) {
    const field = fields[key] || {};
    const box = byField.get(key);
    if (!box && !field.textColor && !field.runs?.length) continue;
    const surfaces = backgroundsOf(box, shapes, colors.backgrounds);
    const ink = (color, palette) => legible(textInk(color, colors, activePalette && activePalette !== palette), surfaces);
    fields[key] = {
      ...field,
      textColor: ink(field.textColor || box?.textColor, field.textPalette),
      textColorExplicit: true, // already checked against the object's own surface
      ...(field.runs && { runs: field.runs.map(run =>
        run.textColor ? { ...run, textColor: ink(run.textColor, run.textPalette) } : run) }),
    };
  }
  return { ...slide, style, shapes, textFieldStyles: fields };
}

export function themeInk(style) {
  const colors = palette(style);
  if (!style.treatment && !colors.dark) return { tone: "", variables: "" };
  return {
    tone: colors.dark ? "dark" : "light",
    variables: "--presentation-ink-accent: " + colors.accent + "; --presentation-ink-muted: " + colors.muted + ";" +
      (["club", "neutral"].includes(style.treatment) ? " --theme-pitch: " + mix(colors.bg, colors.ink, .05) + ";" : ""),
  };
}
