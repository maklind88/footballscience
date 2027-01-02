// Only theme choices depend on the current club. A saved slide always owns a
// resolved palette, even if the club later changes its name, crest or colours.
const sampled = new WeakMap();
const hex = value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const rgb = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
const colorOf = values => "#" + values.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
const white = "#fcfcfa";

function shade(color, target, amount) {
  const other = rgb(target);
  return colorOf(rgb(color).map((v, i) => v + amount * (other[i] - v)));
}

function courage(brand) {
  return /(?:^|\/)north-carolina-courage\.svg(?:[?#]|$)/i.test(brand.logoUrl)
    || /^(?:north carolina courage|nc courage|ncc)$/i.test(brand.teamName?.trim());
}

// Ignore transparency, near-white trim, black outlines and antialiasing.
// Quantize before counting so a compressed photo and a vector badge behave alike.
export function crestColors(pixels) {
  const bins = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 205) continue;
    const values = [pixels[i], pixels[i + 1], pixels[i + 2]];
    if (Math.max(...values) - Math.min(...values) < 38) continue;
    const key = values.map(n => n >> 5).join("");
    const bin = bins.get(key) || { count: 0, sum: [0, 0, 0] };
    bin.count++;
    values.forEach((n, j) => { bin.sum[j] += n; });
    bins.set(key, bin);
  }
  const colors = [...bins.values()].sort((a, b) => b.count - a.count)
    .filter(bin => bin.count >= pixels.length / 400)
    .map(bin => bin.sum.map(total => total / bin.count));
  const [base] = colors;
  if (!base) return;
  const second = colors.find(values => Math.hypot(...values.map((v, i) => v - base[i])) > 105);
  return { primary: colorOf(base), secondary: second && colorOf(second) };
}

export function sampleClubCrest(brand, image) {
  if (!brand?.logoUrl || hex(brand.primaryColor) || courage(brand) || sampled.has(brand) ||
      !image?.complete || !image.naturalWidth || image.getAttribute("src") !== brand.logoUrl) return;
  // Read the already-displayed badge only. External images can be opaque to
  // canvas and must not trigger a second request or block the editor.
  try {
    const canvas = image.ownerDocument.createElement("canvas");
    canvas.width = canvas.height = 48;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, 48, 48);
    sampled.set(brand, crestColors(ctx.getImageData(0, 0, 48, 48).data) || null);
  } catch { sampled.set(brand, null); }
}

function theme(value, label, treatment, backgroundColor, textColor, accentColor) {
  return { value, label, treatment, backgroundColor, textColor, accentColor, glowColor: backgroundColor };
}

const neutrals = [
  theme("graphite", "Graphite", "neutral", "#1a1b1e", "#f6f5f2", "#d7dbdf"),
  theme("paper", "Paper", "neutral", "#f5f3ec", "#242522", "#3c4d49"),
];

export function primaryThemes(brand = {}) {
  const { primary, secondary } = sampled.get(brand) || {};
  const base = hex(brand.primaryColor) ? brand.primaryColor : primary;
  const detail = hex(brand.secondaryColor) ? brand.secondaryColor : secondary || base;
  if (!base && courage(brand)) return [
    theme("club-dark", "Navy", "club", "#091f35", "#fcfaf4", "#e2c27c"),
    theme("club-light", "White", "club", white, "#092744", "#a11d38"),
    ...neutrals,
  ];
  const dark = base ? shade(base, "#08111a", .74) : "#132536";
  return [
    theme("club-dark", "Dark", "club", dark, "#fcfaf4", detail ? shade(detail, white, .65) : "#adcedf"),
    theme("club-light", "Light", "club", white, dark, base ? shade(base, "#08111a", .61) : "#335b75"),
    ...neutrals,
  ];
}
