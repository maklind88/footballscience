import { primaryThemes } from "./presentation-club-themes.mjs";

const defaultTheme = "whiteboard";

// Old decks may only store the theme id. Keep their original color defaults.
const originalThemes = [
  {
    value: "classic",
    label: "Club Dark",
    accentColor: "#22c55e",
    textColor: "#f8fafc",
    backgroundColor: "#08120f",
    glowColor: "#0f766e",
  },
  {
    value: "matchday",
    label: "Match Day",
    accentColor: "#f59e0b",
    textColor: "#ffffff",
    backgroundColor: "#14110b",
    glowColor: "#d92d3f",
  },
  {
    value: "blueprint",
    label: "Blueprint",
    accentColor: "#38bdf8",
    textColor: "#f8fafc",
    backgroundColor: "#07111f",
    glowColor: "#0369a1",
  },
  {
    value: "stadium",
    label: "Stadium Lights",
    accentColor: "#a7f3d0",
    textColor: "#ffffff",
    backgroundColor: "#09111a",
    glowColor: "#1d4ed8",
  },
  {
    value: "tactical",
    label: "Tactical Board",
    accentColor: "#f8fafc",
    textColor: "#f8fafc",
    backgroundColor: "#17211b",
    glowColor: "#15803d",
  },
  {
    value: "recovery",
    label: "Recovery",
    accentColor: "#0f766e",
    textColor: "#14332f",
    backgroundColor: "#f4f5ed",
    glowColor: "#b7d9c6",
  },
  {
    value: "filmroom",
    label: "Film Room",
    accentColor: "#facc15",
    textColor: "#f8fafc",
    backgroundColor: "#111827",
    glowColor: "#92400e",
  },
  {
    value: "whiteboard",
    label: "Whiteboard",
    accentColor: "#2563eb",
    textColor: "#0f172a",
    backgroundColor: "#f3f7fb",
    glowColor: "#bfdbfe",
  },
  {
    value: "medical",
    label: "Medical Calm",
    accentColor: "#087e8b",
    textColor: "#13333e",
    backgroundColor: "#edf6f8",
    glowColor: "#b4dce3",
  },
  {
    value: "clean",
    label: "Clean Light",
    accentColor: "#16a34a",
    textColor: "#111827",
    backgroundColor: "#f8fafc",
    glowColor: "#bbf7d0",
  },
  {
    value: "custom",
    label: "Custom",
    accentColor: "#22c55e",
    textColor: "#f8fafc",
    backgroundColor: "#08120f",
    glowColor: "#0f766e",
  },
];

const originalThemeMap = new Map(originalThemes.map(theme => [theme.value, theme]));

function theme(value, treatment, backgroundColor, textColor, accentColor, glowColor) {
  return { value, label: originalThemeMap.get(value).label, treatment, backgroundColor, textColor, accentColor, glowColor };
}

// The gallery and the slide share the same type and color specifications.
export const presentationThemeOptions = Object.freeze([
  theme("whiteboard", "swiss", "#f3f7fb", "#0f172a", "#2563eb", "#bfdbfe"),
  theme("clean", "minimal", "#ffffff", "#202322", "#18674c", "#dddeda"),
  theme("recovery", "editorial", "#faf6ec", "#342728", "#914333", "#d3bba0"),
  theme("medical", "swiss", "#e7f3f2", "#103734", "#00675d", "#8cb4af"),
  theme("classic", "minimal", "#102421", "#f4f7ef", "#92d5ab", "#305349"),
  theme("matchday", "sport", "#14110b", "#ffffff", "#f59e0b", "#d92d3f"),
  theme("blueprint", "swiss", "#102d55", "#f4f8ff", "#90caff", "#18477f"),
  theme("stadium", "minimal", "#202027", "#ffffff", "#bcb6f5", "#36374e"),
  theme("tactical", "sport", "#19392e", "#f6f8ee", "#d1e491", "#36564a"),
  theme("filmroom", "editorial", "#201e1d", "#fcf6e7", "#d6af71", "#473932"),
  originalThemeMap.get("custom"),
]);
const primaryDefaults = primaryThemes();
const allThemes = [...primaryDefaults, ...presentationThemeOptions];
const treatments = new Set(allThemes.map(theme => theme.treatment).filter(Boolean));
const presentationThemeMap = new Map(allThemes.map(theme => [theme.value, theme]));
for (const preset of primaryDefaults) originalThemeMap.set(preset.value, preset);
const readableLightTextColor = "#f8fafc";
const readableDarkTextColor = "#111827";
const minimumTextContrast = 4.5;

function normalizeHexColor(value = "", fallback = "#f8fafc") {
  const color = String(value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function getLinearChannel(value = 0) {
  const channel = value / 255;
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function getColorLuminance(value = "") {
  const color = normalizeHexColor(value, "#000000");
  const red = getLinearChannel(parseInt(color.slice(1, 3), 16));
  const green = getLinearChannel(parseInt(color.slice(3, 5), 16));
  const blue = getLinearChannel(parseInt(color.slice(5, 7), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function getContrastRatio(firstColor = "", secondColor = "") {
  const first = getColorLuminance(firstColor);
  const second = getColorLuminance(secondColor);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export function isReadablePresentationTextColor(backgroundColor = "", textColor = "") {
  const text = normalizeHexColor(textColor, "");
  if (!text) {
    return false;
  }
  return getContrastRatio(backgroundColor, text) >= minimumTextContrast;
}

export function getReadablePresentationTextColor(backgroundColor = "", preferredTextColor = "") {
  const background = normalizeHexColor(backgroundColor, "#08120f");
  const preferred = normalizeHexColor(preferredTextColor, "");
  if (preferred && isReadablePresentationTextColor(background, preferred)) {
    return preferred;
  }

  const lightContrast = getContrastRatio(background, readableLightTextColor);
  const darkContrast = getContrastRatio(background, readableDarkTextColor);
  return darkContrast > lightContrast ? readableDarkTextColor : readableLightTextColor;
}

export function getPresentationThemeTint(style = {}) {
  const background = normalizeHexColor(style.backgroundColor, '#08120f');
  const tint = normalizeHexColor(style.glowColor, background);
  return '#' + [1,3,5].map(i => Math.round(parseInt(background.slice(i,i+2),16) * .92 + parseInt(tint.slice(i,i+2),16) * .08).toString(16).padStart(2,'0')).join('');
}

export function getPresentationThemeFamily(style) {
  return getColorLuminance(style.backgroundColor) > .4 ? 'light' : 'dark';
}

// An intentional color edit belongs to the palette it was made in. A new
// preset can still adapt that color without overwriting the user's choice.
export function textPaletteKey(style) {
  return style?.treatment ? (style.backgroundColor + style.textColor + style.accentColor).toLowerCase() : "";
}

export function getMatchingPresentationTheme(style, brand) {
  return [...primaryThemes(brand), ...presentationThemeOptions].find(theme => theme.value !== 'custom' && theme.treatment === style.treatment &&
    ['backgroundColor','textColor','accentColor','glowColor'].every(key => theme[key].toLowerCase() === style[key]?.toLowerCase()));
}

export function getPresentationThemePreset(value = defaultTheme, brand) {
  if (brand && String(value).startsWith("club-")) {
    const club = primaryThemes(brand).find(theme => theme.value === value);
    if (club) return club;
  }
  return presentationThemeMap.get(String(value || "").trim()) || presentationThemeMap.get(defaultTheme);
}

export function presentationThemeStyle(value, base = {}, brand) {
  if (typeof value !== "string") return normalizePresentationSlideStyle({ treatment: "swiss", ...base, ...value, theme: "custom" });
  const preset = getPresentationThemePreset(value, brand);
  return normalizePresentationSlideStyle({ ...preset, theme: preset.value });
}

// Resolve the cover composition once, at the same boundary as the colors.
// Adding an object or moving the title later must never flip the layout.
export function themeForSlide(style, slide) {
  if (!["club", "neutral"].includes(style.treatment)) return style;
  if (slide.type !== "cover") {
    const { titleFirst, ...palette } = style;
    return palette;
  }
  const positioned = slide.shapes?.length || slide.textBoxes?.length ||
    Object.values(slide.textFieldStyles || {}).some(field =>
      field.offsetX || field.offsetY || field.width || field.height || field.motion?.length);
  return slide.style?.titleFirst || !positioned ? { ...style, titleFirst: true } : style;
}

export function normalizePresentationSlideStyle(style = {}, fallback = {}) {
  const defaults = treatments.has(style.treatment) ? presentationThemeMap : originalThemeMap;
  const fallbackTheme = defaults.get(fallback.theme) || defaults.get(defaultTheme);
  const requestedTheme = String(style.theme || fallback.theme || defaultTheme).trim();
  const hasRequestedTheme = presentationThemeMap.has(requestedTheme);
  const theme = hasRequestedTheme ? requestedTheme : fallbackTheme.value;
  const preset = theme === "custom" ? fallbackTheme : defaults.get(theme);
  const backgroundColor = normalizeHexColor(style.backgroundColor, fallback.backgroundColor || preset.backgroundColor);
  const preferredTextColor = normalizeHexColor(style.textColor, fallback.textColor || preset.textColor);
  const glowColor = normalizeHexColor(style.glowColor, fallback.glowColor || preset.glowColor);
  const tint = getPresentationThemeTint({ backgroundColor, glowColor });
  const candidates = [preferredTextColor, readableLightTextColor, readableDarkTextColor, '#ffffff', '#000000'];
  const worstContrast = color => Math.min(getContrastRatio(backgroundColor, color), getContrastRatio(tint, color));
  const textColor = candidates.find(color => worstContrast(color) >= minimumTextContrast)
    || candidates.sort((a,b) => worstContrast(b) - worstContrast(a))[0];
  return {
    theme,
    ...(style.titleFirst === true && ["club", "neutral"].includes(style.treatment) ? { titleFirst: true } : {}),
    ...(treatments.has(style.treatment) ? { treatment: style.treatment }
      : ["club","neutral"].includes(preset.treatment) ? { treatment: preset.treatment } : {}),
    accentColor: normalizeHexColor(style.accentColor, fallback.accentColor || preset.accentColor),
    textColor,
    backgroundColor,
    glowColor,
  };
}
