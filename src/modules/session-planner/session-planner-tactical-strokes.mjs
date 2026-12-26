// Keep ordinary editable endpoints and a fallback line for other board readers.
// The label distinguishes these presets without changing older arrows and lines.
const presets = new Map([
  ["dribble", { type: "arrow", label: "Dribble arrow" }],
  ["shot", { type: "arrow", label: "Shot arrow" }],
  ["measure", { type: "line", label: "Distance measure" }],
]);

export function tacticalStrokePreset(tool) {
  return presets.get(tool) || { type: tool };
}

export function tacticalStrokeKind(element) {
  if (element?.label && (element.type === "arrow" || element.type === "line")) {
    for (const [kind, preset] of presets) {
      if (element.type === preset.type && element.label === preset.label) return kind;
    }
  }
  return "";
}

// Do the perpendicular offsets in pitch metres. The SVG has different x/y
// scales on a portrait pitch, a half and a landscape pitch.
function strokeGeometry(kind, element, width, dimensions) {
  const { x, y, x2, y2 } = element;
  const dx = (x2 - x) * dimensions.x / 100;
  const dy = (y2 - y) * dimensions.y / 100;
  const distance = Math.hypot(dx, dy);
  if (!distance || !Number.isFinite(distance)) return null;
  const point = (along, across = 0) => {
    const px = Number(x) + (dx * along - dy * across) / distance * 100 / dimensions.x;
    const py = Number(y) + (dy * along + dx * across) / distance * 100 / dimensions.y;
    return px.toFixed(3) + " " + py.toFixed(3);
  };
  const hit = 'M' + point(0) + ' L' + point(distance);
  if (kind === "measure") {
    const cap = Math.min(.8, distance / 4);
    const tick = at => 'M' + point(at, -cap) + ' L' + point(at, cap);
    return { hit, body: hit, tip: tick(0) + tick(distance) };
  }
  const head = Math.min(distance * .34, .85 + width * 2.4);
  const bodyLength = distance - head;
  const tip = 'M' + point(bodyLength, head * .55) + ' L' + point(distance)
    + ' L' + point(bodyLength, -head * .55) + 'Z';
  if (kind === "shot") {
    const offset = Math.min(head * .34, .12 + width * .79);
    const rail = side => 'M' + point(0, side) + ' L' + point(bodyLength, side);
    return { hit, body: rail(offset) + rail(-offset), tip };
  }
  const count = Math.max(1, Math.round(bodyLength / (2.6 + width * 2)));
  const step = bodyLength / (2 * count);
  const bend = Math.min(.57 + width * .48, step * .64);
  let body = 'M' + point(0);
  for (let index = 0; index < count * 2; index++) {
    body += ' Q' + point((index + .5) * step, index % 2 ? bend : -bend) + ' ' + point((index + 1) * step);
  }
  return { hit, body, tip };
}

export function renderTacticalStroke(kind, element, { dimensions, escapeHtml, color, width, dash, attributes, selected }) {
  const geometry = strokeGeometry(kind, element, width, dimensions);
  if (!geometry) return "";
  const id = 'data-session-tactical-element-id="' + escapeHtml(element.id) + '"';
  const className = 'session-tactical-' + element.type + ' session-tactical-' + kind
    + (selected ? ' is-selected' : '') + (element.preview ? ' is-preview' : '');
  const paint = escapeHtml(color);
  const tip = kind === "measure" ? 'fill="none" stroke="' + paint + '" stroke-width="' + width + '"' : 'fill="' + paint + '"';
  return `<g ${id} ${attributes} class="${className}">
    <path d="${geometry.body}" fill="none" stroke="${paint}" stroke-width="${width}"
      ${dash ? `stroke-dasharray="${escapeHtml(dash)}"` : ""}/>
    <path d="${geometry.tip}" ${tip}/>
  </g>
  <path ${id} aria-hidden="true" tabindex="-1" class="session-tactical-hit-target" d="${geometry.hit}"/>`;
}
