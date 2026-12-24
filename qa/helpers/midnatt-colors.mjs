// Independent reference values for the approved palette, shared by browser assertions.
export const midnatt = {
  page: [12, 17, 27],
  elevated: [17, 26, 40],
  surface: [21, 30, 44],
  panel: [30, 41, 58],
  selected: [38, 51, 74],
  border: [42, 55, 74],
  text: [241, 245, 251],
  mutedText: [172, 188, 210],
  action: [152, 193, 255],
  actionText: [13, 27, 48],
  quiet: [37, 49, 68],
  other: [198, 172, 249],
  info: [148, 190, 255],
  danger: [255, 156, 156],
  success: [111, 220, 180],
  warning: [241, 193, 119],
};

export function midnattColor(name, alpha) {
  const channels = midnatt[name];
  const color = alpha === undefined ? channels : [...channels, alpha];
  return `${color.length === 3 ? "rgb" : "rgba"}(${color.join(", ")})`;
}
