export const goalkeeperPitches = Object.freeze([
  { id: "box", label: "18-yard box" },
  { id: "half", label: "Half pitch" },
  { id: "grass", label: "Green grass" },
]);
export const goalkeeperMarkLimit = 100;

const coordinate = (n) => Number.isFinite(n) && n >= 0 && n <= 100;
const hasFields = (value, fields) => value !== null && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field));

function validMark(mark) {
  if (!coordinate(mark?.x) || !coordinate(mark?.y)) return false;
  switch (mark.type) {
    case "player":
      return hasFields(mark, ["type", "x", "y", "number"]) && typeof mark.number === "string" && /^[1-9]\d?$/.test(mark.number);
    case "arrow":
      return hasFields(mark, ["type", "x", "y", "x2", "y2"]) && coordinate(mark.x2) && coordinate(mark.y2);
    default:
      return hasFields(mark, ["type", "x", "y"]) && ["server", "keeper", "ball", "cone"].includes(mark.type);
  }
}

export function isValidGoalkeeperDiagram(value) {
  if (!hasFields(value, ["pitch", "marks"]) || !goalkeeperPitches.some(({ id }) => id === value.pitch) ||
      !Array.isArray(value.marks) || value.marks.length > goalkeeperMarkLimit) return false;
  for (const mark of value.marks) if (!validMark(mark)) return false;
  return true;
}

// Use metres for the markings and one common SVG width for readable symbols at either zoom.
const width = 1000;
// Some print engines drop the goal photo's contrast filter. Use a vector net on paper.
function printGoal() {
  const mesh = Array.from({ length: 31 }, (_, i) => {
    const x = (i - 15) * .23;
    return `M${x} 0L${x * 1.11} -3.45`;
  }).join("");
  const cross = Array.from({ length: 13 }, (_, i) => {
    const edge = 3.66 + (i + 1) * .03;
    return `M-${edge} -${(i + 1) * .25}H${edge}`;
  }).join("");
  return `<g class="session-gk-print-goal" display="none" stroke="#182336" fill="none">
    <path d="${mesh}${cross}" stroke-width=".035"/>
    <path d="M-3.66 0L-4.08 -3.45Q0 -3.1 4.08 -3.45L3.66 0ZM-3.9 -2.15H3.9" stroke-width=".14"/>
  </g>`;
}

function renderField(pitch, height) {
  if (pitch === "grass") return '<rect width="100%" height="100%" fill="#78ad69"/>';
  const half = pitch === "half";
  const scale = half ? 15 : 22;
  const top = 5.5 * scale;
  const lineWidth = half ? .22 : .16;
  const band = (height - top) / (half ? 12 : 6);
  const stripes = Array.from({ length: half ? 6 : 3 }, (_, i) =>
    `<rect y="${top + 2 * i * band}" width="100%" height="${band}" fill="#86b976"/>`
  ).join("");
  return `
    <rect width="100%" height="100%" fill="#78ad69"/>
    ${stripes}
    <rect width="100%" height="${top - 6}" fill="#f4f6f7"/>
    <g transform="translate(500 ${top}) scale(${scale})">
      <g fill="none" stroke="white" stroke-width="${lineWidth}">
        ${half ? `
          <rect x="-32.5" width="65" height="52.5"/>
          <path d="M-31.5 0A1 1 0 0 1-32.5 1M31.5 0A1 1 0 0 0 32.5 1"/>
          <path d="M-9.15 52.5A9.15 9.15 0 0 1 9.15 52.5"/>
          <circle cy="52.5" r=".22" fill="white"/>` : '<path d="M-23 0H23"/>'}
        <path d="M-20.16 0V16.5H20.16V0M-9.16 0V5.5H9.16V0"/>
        <path d="M-7.313 16.5A9.15 9.15 0 0 0 7.313 16.5"/>
      </g>
      <circle cy="11" r=".36" fill="white"/>
      <image href="assets/set-pieces/pitch-goal-reference.png" x="-5.02" y="-5.29" width="10.04" height="6.01"
        style="filter:grayscale(1) brightness(.18)"/>
      ${printGoal()}
    </g>`;
}

function renderSymbol(mark) {
  if (mark.type === "ball") return `
    <circle r="15" fill="white" stroke="#142032" stroke-width="2.5"/>
    <path d="M0-6 5.7-1.8 3.5 4.9H-3.5L-5.7-1.8Z" fill="#142032"/>
    <path d="M0-6V-15M5.7-1.8 14-4.5M3.5 4.9 8.8 12M-3.5 4.9-8.8 12M-5.7-1.8-14-4.5" stroke="#142032" stroke-width="2.2"/>`;
  if (mark.type === "cone") return `
    <path d="M-15 12-4-17H4L15 12H19V18H-19V12Z" fill="#ff761a" stroke="white" stroke-width="3" stroke-linejoin="round"/>
    <path d="M-8-5H8L11 2H-11Z" fill="white"/>`;
  const keeper = mark.type === "keeper";
  const label = keeper ? "GK" : mark.type === "server" ? "S" : mark.number;
  const color = keeper ? "#142d50" : mark.type === "server" ? "#bb3d15" : "#045dce";
  return `
    <circle r="24" fill="${color}" stroke="white" stroke-width="3.5"/>
    <text y="1" text-anchor="middle" dominant-baseline="central" fill="white" font-family="system-ui, sans-serif"
      font-size="${keeper ? 22 : 27}" font-weight="800">${label}</text>`;
}

function renderArrow(dx, dy) {
  const length = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx) * 180 / Math.PI;
  const head = Math.min(25, length * .6);
  return `
    <g transform="rotate(${angle})" stroke-linejoin="round" stroke-linecap="round">
      <path d="M0 0H${length}" stroke="transparent" stroke-width="34"/>
      <path d="M0 0H${length - head}V${-head / 2}L${length} 0L${length - head} ${head / 2}V0"
        fill="#142d50" stroke="#142d50" stroke-width="6"/>
    </g>`;
}

function renderMark(mark, index, height, interactive) {
  const arrow = mark.type === "arrow";
  const inset = arrow ? 16 : 27;
  const point = (percent, span) => Math.max(inset, Math.min(span - inset, percent * span / 100));
  const x = point(mark.x, width);
  const y = point(mark.y, height);
  const hit = interactive ? `data-gk-mark-index="${index}"` : "";
  const symbol = arrow ? renderArrow(point(mark.x2, width) - x, point(mark.y2, height) - y) : renderSymbol(mark);
  return `<g transform="translate(${x} ${y})" ${hit}>
    ${interactive && !arrow ? '<circle r="32" fill="transparent"/>' : ""}
    ${symbol}
  </g>`;
}

function pitchHeight(pitch) {
  return pitch === "half" ? 880 : 590;
}

export function renderGoalkeeperMarks(diagram, interactive) {
  if (!isValidGoalkeeperDiagram(diagram)) return "";
  const { pitch, marks } = diagram;
  return marks.map((mark, index) => renderMark(mark, index, pitchHeight(pitch), interactive)).join("");
}

export function goalkeeperPitchLabel({ pitch, marks }) {
  const label = goalkeeperPitches.find(({ id }) => id === pitch).label;
  return `${label}, ${marks.length} ${marks.length === 1 ? "marker" : "markers"}`;
}

export function renderGoalkeeperPitch(diagram, { interactive = false } = {}) {
  const { pitch, marks } = isValidGoalkeeperDiagram(diagram) ? diagram : { pitch: "box", marks: [] };
  const height = pitchHeight(pitch);
  return `<svg xmlns="http://www.w3.org/2000/svg" data-gk-pitch="${pitch}" width="100%" viewBox="0 0 ${width} ${height}"
    preserveAspectRatio="xMidYMid meet" role="img" aria-label="${goalkeeperPitchLabel({ pitch, marks })}">
    <g pointer-events="none">${renderField(pitch, height)}</g>
    <g data-gk-marks>${renderGoalkeeperMarks({ pitch, marks }, interactive)}</g>
  </svg>`;
}
