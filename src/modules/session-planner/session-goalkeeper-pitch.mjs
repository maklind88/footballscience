import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { sessionGoalNet } from "./session-planner-tactical-symbols.mjs";

export const goalkeeperPitches = Object.freeze([
  { id: "box", label: "18-yard box" },
  { id: "half", label: "Half pitch" },
  { id: "grass", label: "Green grass" },
]);
export const goalkeeperMarkLimit = 100;
export const goalkeeperStrokeTools = Object.freeze(["arrow", "pass", "run", "shot", "line", "zone", "circle"]);
export const goalkeeperInkColors = Object.freeze({
  navy: "#142d50", white: "#ffffff", blue: "#045dce", red: "#d32f3f", yellow: "#ffcc24",
});
const markers = ["server", "keeper", "ball", "cone", "pole", "dummy", "miniGoal", "gate"];

const coordinate = (n) => Number.isFinite(n) && n >= 0 && n <= 100;
const hasFields = (value, fields) => value !== null && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field));

export function isValidGoalkeeperLabel(text) {
  return typeof text === "string" && text.length >= 1 && text.length <= 32 && text === text.trim() &&
    !/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(text);
}

function validMark(mark) {
  if (!coordinate(mark?.x) || !coordinate(mark?.y)) return false;
  const fields = ["type", "x", "y"];
  if (markers.includes(mark.type)) return hasFields(mark, fields);
  if (mark.type === "player") {
    return hasFields(mark, [...fields, "number"]) && typeof mark.number === "string" && /^[1-9]\d?$/.test(mark.number);
  }
  if (Object.hasOwn(mark, "color")) {
    if (typeof mark.color !== "string" || !Object.hasOwn(goalkeeperInkColors, mark.color)) return false;
    fields.push("color");
  }
  if (mark.type === "text") {
    return hasFields(mark, [...fields, "text"]) && isValidGoalkeeperLabel(mark.text);
  }
  if (Object.hasOwn(mark, "size")) {
    if (![1, 2, 3].includes(mark.size)) return false;
    fields.push("size");
  }
  if (mark.type === "freehand") {
    if (!hasFields(mark, [...fields, "points"]) || !Array.isArray(mark.points) ||
        !mark.points.length || mark.points.length > 100) return false;
    for (const point of mark.points) {
      if (!hasFields(point, ["x", "y"]) || !coordinate(point.x) || !coordinate(point.y)) return false;
    }
    return true;
  }
  return goalkeeperStrokeTools.includes(mark.type) && hasFields(mark, [...fields, "x2", "y2"]) &&
    coordinate(mark.x2) && coordinate(mark.y2);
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
      <svg class="session-goal-frame" x="-5.02" y="-5.29" width="10.04" height="6.01" viewBox="0 0 100 100"
        preserveAspectRatio="none">${sessionGoalNet}</svg>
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
  if (mark.type === "pole") return `
    <ellipse cy="21" rx="13" ry="5" fill="#142d50" stroke="white" stroke-width="2.5"/>
    <rect x="-4" y="-24" width="8" height="46" rx="3" fill="#ffcc24" stroke="#142d50" stroke-width="2"/>
    <path d="M-4-9H4M-4-2H4" stroke="#142d50" stroke-width="3"/>`;
  if (mark.type === "gate") return `
    <path d="M-24 17H24" stroke="white" stroke-width="4" stroke-dasharray="6 4"/>
    <path d="M-26-16V17M26-16V17" stroke="#142d50" stroke-width="11" stroke-linecap="round"/>
    <path d="M-26-16V17M26-16V17" stroke="#ffcc24" stroke-width="6" stroke-linecap="round"/>`;
  if (mark.type === "dummy") return `
    <path d="M-13 18V-5Q-13-11-5-11A8 8 0 1 1 5-11Q13-11 13-5V18Z"
      fill="#ffcc24" stroke="#142d50" stroke-width="3" stroke-linejoin="round"/>
    <path d="M-6-2H6M-6 5H6M-16 22H16" stroke="#142d50" stroke-width="4" stroke-linecap="round"/>`;
  if (mark.type === "miniGoal") return `
    <g stroke-linejoin="round" stroke="#142d50">
      <path d="M-33 16-28-16H28L33 16Z" fill="white" fill-opacity=".45" stroke-width="3"/>
      <path d="M-20-15V15M-10-15V15M0-15V15M10-15V15M20-15V15M-30 0H30M-31 8H31" fill="none" stroke-width="1.5"/>
      <path d="M-32 17V-8H32V17" fill="none" stroke-width="8"/>
      <path d="M-32 17V-8H32V17" fill="none" stroke="white" stroke-width="4"/>
    </g>`;
  const keeper = mark.type === "keeper";
  const label = keeper ? "GK" : mark.type === "server" ? "S" : mark.number;
  const color = keeper ? "#142d50" : mark.type === "server" ? "#bb3d15" : "#045dce";
  return `
    <circle r="24" fill="${color}" stroke="white" stroke-width="3.5"/>
    <text y="1" text-anchor="middle" dominant-baseline="central" fill="white" font-family="system-ui, sans-serif"
      font-size="${keeper ? 22 : 27}" font-weight="800">${label}</text>`;
}

function pixel(percent, span, inset = 6) {
  return Math.max(inset, Math.min(span - inset, percent * span / 100));
}

function renderLabel(mark, height, color) {
  // Size the backing and keep the whole label inside the pitch, including in print.
  const length = Array.from(mark.text).reduce((sum, c) =>
    sum + (/[ ilI.,'!]/.test(c) ? 8 : /[MW@]/.test(c) ? 22 : /[A-Z]/.test(c) ? 17 : 14), 0);
  const halfWidth = length / 2 + 12;
  const background = ["white", "yellow"].includes(mark.color) ? "#142d50" : "#fff";
  return `<g transform="translate(${pixel(mark.x, width, halfWidth + 3)} ${pixel(mark.y, height, 23)})">
    <rect x="${-halfWidth}" y="-20" width="${2 * halfWidth}" height="40" rx="8" fill="${background}" fill-opacity=".96"/>
    <text y="1" text-anchor="middle" dominant-baseline="central" fill="${color}" font-family="system-ui, sans-serif"
      font-size="24" font-weight="700" textLength="${length}" lengthAdjust="spacingAndGlyphs">${escapeHtml(mark.text)}</text>
  </g>`;
}

function renderArea(type, x, y, endX, endY, interactive) {
  const w = Math.abs(endX - x);
  const h = Math.abs(endY - y);
  const shape = type === "zone"
    ? `rect x="${Math.min(x, endX)}" y="${Math.min(y, endY)}" width="${w}" height="${h}" rx="6"`
    : `ellipse cx="${(x + endX) / 2}" cy="${(y + endY) / 2}" rx="${w / 2}" ry="${h / 2}"`;
  // Only the perimeter accepts input so a coach can place markers inside the area.
  return `${interactive ? `<${shape} stroke="transparent" stroke-width="${Math.min(28, w / 2, h / 2)}" pointer-events="stroke"/>` : ""}
    <${shape} fill="currentColor" fill-opacity=".16" pointer-events="stroke"${type === "zone" ? ' stroke-dasharray="14 12"' : ""}/>`;
}

function renderRoute(type, x, y, endX, endY, weight, interactive, height) {
  const dx = endX - x;
  const dy = endY - y;
  const length = Math.hypot(dx, dy);
  const head = Math.min(13 + 2 * weight, length * .6);
  const gap = Math.min(weight, head * .3);
  let angle = Math.atan2(dy, dx);
  let path = `M-${length} 0H-${head}`;
  if (type === "shot") path = `M-${length} ${gap}H-${head}M-${length} -${gap}H-${head}`;
  if (type === "run") {
    // Keep the bend on the same side when dragging a run across midfield.
    const bend = Math.min(.4, 160 / Math.max(1, length));
    const cx = Math.max(6, Math.min(width - 6, x + dx / 2 + dy * bend));
    const cy = Math.max(6, Math.min(height - 6, y + dy / 2 - dx * bend));
    angle = Math.atan2(endY - cy, endX - cx);
    path = `M${x} ${y}Q${cx} ${cy} ${endX - head * Math.cos(angle)} ${endY - head * Math.sin(angle)}`;
  }
  const transform = `translate(${endX} ${endY}) rotate(${angle * 180 / Math.PI})`;
  const dash = type === "pass" ? ' stroke-dasharray="13 13"' : "";
  return `<g${type === "run" ? "" : ` transform="${transform}"`}>
    ${interactive ? `<path d="${path}" stroke="transparent" stroke-width="34"/>` : ""}
    <path d="${path}"${dash}/>
  </g>
  <path transform="${transform}" d="M-${head} ${-head / 2}L0 0L-${head} ${head / 2}Z" fill="currentColor"/>`;
}

function renderStroke(mark, height, color, interactive) {
  const { type } = mark;
  const weight = (mark.size ?? 2) * 3;
  const x = pixel(mark.x, width);
  const y = pixel(mark.y, height);
  let drawing;
  if (type === "freehand" || type === "line") {
    const path = type === "line" ? `M${x} ${y}L${pixel(mark.x2, width)} ${pixel(mark.y2, height)}`
      : `M${x} ${y}` + mark.points.map((p) => `L${pixel(p.x, width)} ${pixel(p.y, height)}`).join("");
    drawing = `${interactive ? `<path d="${path}" stroke="transparent" stroke-width="32"/>` : ""}<path d="${path}"/>`;
  } else if (type === "zone" || type === "circle") {
    drawing = renderArea(type, x, y, pixel(mark.x2, width), pixel(mark.y2, height), interactive);
  } else {
    drawing = renderRoute(type, pixel(mark.x, width, 16), pixel(mark.y, height, 16),
      pixel(mark.x2, width, 16), pixel(mark.y2, height, 16), weight, interactive, height);
  }
  return `<g color="${color}" stroke="currentColor" stroke-width="${weight}" fill="none"
    stroke-linejoin="round" stroke-linecap="round">${drawing}</g>`;
}

function renderMark(mark, height, interactive) {
  const color = goalkeeperInkColors[mark.color ?? "navy"];
  if (mark.type === "text") return renderLabel(mark, height, color);
  if (goalkeeperStrokeTools.includes(mark.type) || mark.type === "freehand") {
    return renderStroke(mark, height, color, interactive);
  }
  const inset = mark.type === "miniGoal" ? 38 : mark.type === "gate" ? 32 : 27;
  return `<g transform="translate(${pixel(mark.x, width, inset)} ${pixel(mark.y, height, 27)})">
    ${interactive ? '<circle r="32" fill="transparent"/>' : ""}
    ${renderSymbol(mark)}
  </g>`;
}

function pitchHeight(pitch) {
  return pitch === "half" ? 880 : 590;
}

export function renderGoalkeeperMarks(diagram, interactive) {
  if (!isValidGoalkeeperDiagram(diagram)) return "";
  const { pitch, marks } = diagram;
  const height = pitchHeight(pitch);
  const areas = [];
  const others = [];
  marks.forEach((mark, index) => {
    const layer = ["zone", "circle"].includes(mark.type) ? areas : others;
    const symbol = renderMark(mark, height, interactive);
    layer.push(interactive ? `<g data-gk-mark-index="${index}">${symbol}</g>` : symbol);
  });
  return areas.join("") + others.join("");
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
