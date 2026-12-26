// Keep ordinary editable endpoints and a fallback line for other board readers.
// The label distinguishes these presets without changing older arrows and lines.
const presets = new Map([
  ["lofted", { type: "curve", label: "Lofted pass" }],
  ["cross", { type: "curve", label: "Cross" }],
  ["dribble", { type: "arrow", label: "Dribble arrow" }],
  ["shot", { type: "arrow", label: "Shot arrow" }],
  ["measure", { type: "line", label: "Distance measure" }],
]);

export function tacticalStrokePreset(tool) {
  return presets.get(tool) || { type: tool };
}

export function tacticalStrokeKind(element) {
  if (element?.label) {
    for (const [kind, preset] of presets) {
      if (element.type === preset.type && element.label === preset.label) return kind;
    }
  }
  return "";
}

// Two endpoints produce a normal editable curve. Bend toward the near goal
// line for crosses, and lift toward the top of the board for aerial passes.
export function aerialControlPoint(kind, from, to, pitch) {
  const { dimensions } = pitch;
  const x = (from.x + to.x) / 2;
  const y = (from.y + to.y) / 2;
  const dx = (to.x - from.x) * dimensions.x / 100;
  const dy = (to.y - from.y) * dimensions.y / 100;
  const cross = kind === "cross";
  const rise = cross ? .52 : .38;
  const bottomGoal = pitch.key === "defending-half" || (pitch.key === "full" && y > 50);
  let side = Math.sign(dx) * (cross && bottomGoal ? 1 : -1);
  if (cross && pitch.landscape) side = Math.sign(dy) * (x < 50 ? 1 : -1);
  if (!side) side = dx ? -Math.sign(dx) : Math.sign(dy) * (x < 50 ? -1 : 1);
  const ox = -side * dy * rise * 100 / dimensions.x;
  const oy = side * dx * rise * 100 / dimensions.y;
  // Shorten a bend at the boundary instead of reversing its direction.
  // If the pass runs along the boundary itself, bend back into play.
  const limit = n => Math.min(98, Math.max(2, n));
  const control = { x: limit(x + ox), y: limit(y + oy) };
  if (Math.hypot(control.x - x, control.y - y) < .15 * Math.hypot(ox, oy)) {
    return { x: limit(x - ox), y: limit(y - oy) };
  }
  return control;
}

function aerialGeometry(element, dimensions, width, distance) {
  const { x, y, x2, y2, controlX: cx, controlY: cy } = element;
  if (![x, y, x2, y2, cx, cy].every(Number.isFinite)) return null;
  const body = `M${x} ${y} Q${cx} ${cy} ${x2} ${y2}`;
  // Point the arrow along the tangent, including a control point on the end.
  const collapsed = cx === x2 && cy === y2;
  const dx = (x2 - (collapsed ? x : cx)) * dimensions.x;
  const dy = (y2 - (collapsed ? y : cy)) * dimensions.y;
  const scale = Math.min(distance * .22, .85 + width * 2.4) / Math.hypot(dx, dy);
  const corner = side => [
    x2 - (dx + side * dy) * scale * 100 / dimensions.x,
    y2 - (dy - side * dx) * scale * 100 / dimensions.y,
  ].join(" ");
  return { hit: body, body, tip: `M${corner(.5)} L${x2} ${y2} L${corner(-.5)}Z` };
}

// Do the perpendicular offsets in pitch metres. The SVG has different x/y
// scales on a portrait pitch, a half and a landscape pitch.
function strokeGeometry(kind, element, width, dimensions) {
  const { x, y, x2, y2 } = element;
  const dx = (x2 - x) * dimensions.x / 100;
  const dy = (y2 - y) * dimensions.y / 100;
  const distance = Math.hypot(dx, dy);
  if (!distance || !Number.isFinite(distance)) return null;
  if (element.type === "curve") return aerialGeometry(element, dimensions, width, distance);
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
