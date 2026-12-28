// x is the horizontal span of the board, y the vertical span, both in metres.
// A single distance ("7 m to goal") does not define a two-dimensional area.
export function trainingArea(value) {
  if (!value || Array.isArray(value) || ![value.x, value.y].every(n => Number.isFinite(n) && n >= 1 && n <= 150)) return;
  return { x: value.x, y: value.y };
}

export function parseTrainingArea(label) {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*m?\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(?:m(?:et(?:res?|ers?))?(?=\s|$)|$)/i.exec(label);
  if (match) return trainingArea({ x: Number(match[1].replace(",", ".")), y: Number(match[2].replace(",", ".")) });
}

export const areaLabel = area => area.x + " × " + area.y + " m";
