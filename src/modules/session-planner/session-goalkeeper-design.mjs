import { renderGoalkeeperDesign } from "./session-goalkeeper-design-tools.mjs";
import {
  goalkeeperMarkLimit, goalkeeperStrokeTools, goalkeeperPitchLabel, isValidGoalkeeperLabel,
  renderGoalkeeperMarks, renderGoalkeeperPitch,
} from "./session-goalkeeper-pitch.mjs";

const clamp = (n, min = 0, max = 100) => Math.min(max, Math.max(min, n));
const rounded = (n) => Math.round(clamp(n) * 100) / 100;
const drawsStroke = (tool) => goalkeeperStrokeTools.includes(tool) || tool === "freehand";

function pointOnPitch(svg, event) {
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const { x, y } = point.matrixTransform(svg.getScreenCTM().inverse());
  const { width, height } = svg.viewBox.baseVal;
  return { x: rounded(100 * x / width), y: rounded(100 * y / height) };
}

function movedMark(mark, start, end) {
  const points = [mark, ...(mark.points || [])];
  if (mark.x2 !== undefined) points.push({ x: mark.x2, y: mark.y2 });
  const delta = (axis) => {
    const values = points.map((point) => point[axis]);
    return clamp(end[axis] - start[axis], -Math.min(...values), 100 - Math.max(...values));
  };
  const dx = delta("x");
  const dy = delta("y");
  const shift = ({ x, y }) => ({ x: rounded(x + dx), y: rounded(y + dy) });
  return {
    ...mark, ...shift(mark),
    ...(mark.x2 !== undefined ? { x2: rounded(mark.x2 + dx), y2: rounded(mark.y2 + dy) } : {}),
    ...(mark.points ? { points: mark.points.map(shift) } : {}),
  };
}

function drawingHint(tool) {
  switch (tool) {
    case "move": return "Drag any item to reposition it.";
    case "erase": return "Tap an item or its outline to erase it.";
    case "zone": case "circle": return "Drag from one corner to the other to mark an area.";
    case "text": return "Enter a label, then tap the pitch to place it.";
    case "freehand": return "Drag on the pitch to sketch a path.";
    default: return drawsStroke(tool) ? "Drag from the start point to the end point."
      : "Tap to place. Drag any item to move it.";
  }
}

// Thin out longer paths without truncating the final part of the gesture.
function tracePoint(pointer, end, final) {
  const { origin, points } = pointer;
  const last = points.at(-1) || origin;
  const distance = Math.hypot(end.x - last.x, end.y - last.y);
  if (distance < (final ? .05 : .35)) return;
  if (points.length >= 100) pointer.points = points.filter((_, i) => i % 2 === 1);
  pointer.points.push(end);
}

function strokeMark(pointer, end, tool, ink, final) {
  const { origin } = pointer;
  const mark = { type: tool, ...origin, ...ink };
  if (tool === "freehand") {
    tracePoint(pointer, end, final);
    return pointer.points.length ? { ...mark, points: pointer.points } : null;
  }
  const dx = Math.abs(end.x - origin.x);
  const dy = Math.abs(end.y - origin.y);
  const area = tool === "zone" || tool === "circle";
  if ((area ? Math.min(dx, dy) : Math.hypot(dx, dy)) < 1) return null;
  return { ...mark, x2: end.x, y2: end.y };
}

// Work on a draft so cancelling never writes to the exercise or the Team board.
export function openGoalkeeperDesign({ block, editable, onSave }) {
  const dialog = document.createElement("dialog");
  dialog.className = "session-gk-design";
  dialog.classList.toggle("is-preview", !editable);
  dialog.setAttribute("aria-labelledby", "sessionGkDesignTitle");
  dialog.innerHTML = renderGoalkeeperDesign(block, editable);
  const canvas = dialog.querySelector(".gk-design-canvas");
  const status = dialog.querySelector("[role=status]");
  const alert = dialog.querySelector("[role=alert]");
  const number = dialog.querySelector("select");
  const label = dialog.querySelector("[data-gk-label]");
  let diagram = block.diagram || { pitch: "box", marks: [] };
  const history = [diagram];
  let position = 0;
  let tool = "keeper";
  let color = "navy";
  let size = 2;
  let pointer = null;

  function draw(draft = diagram) {
    // Retain the background and goal image while dragging a marker.
    const svg = canvas.querySelector("[data-gk-pitch]");
    if (svg?.dataset.gkPitch === draft.pitch) {
      svg.querySelector("[data-gk-marks]").innerHTML = renderGoalkeeperMarks(draft, editable);
      svg.setAttribute("aria-label", goalkeeperPitchLabel(draft));
    } else {
      canvas.innerHTML = renderGoalkeeperPitch(draft, { interactive: editable });
    }
  }

  function update() {
    draw();
    if (!editable) return;
    for (const button of dialog.querySelectorAll("[data-gk-tool], [data-gk-view], [data-gk-color], [data-gk-size]")) {
      const { gkTool, gkView, gkColor, gkSize } = button.dataset;
      const pressed = gkTool === tool || gkView === diagram.pitch || gkColor === color || gkSize === String(size);
      button.setAttribute("aria-pressed", String(pressed));
    }
    dialog.querySelector("[data-gk-action=undo]").disabled = position === 0;
    dialog.querySelector("[data-gk-action=redo]").disabled = position === history.length - 1;
    dialog.querySelector("[data-gk-tool=player] span").textContent = number.value;
    dialog.querySelector(".gk-weight").hidden = tool === "text";
    label.hidden = tool !== "text";
    canvas.dataset.gesture = drawsStroke(tool) ? "draw" : tool;
    status.textContent = drawingHint(tool);
    alert.textContent = "";
  }

  function commit(next) {
    history.splice(position + 1);
    history.push(next);
    if (history.length > 101) history.shift();
    position = history.length - 1;
    diagram = next;
    update();
  }

  function step(delta) {
    position = clamp(position + delta, 0, history.length - 1);
    diagram = history[position];
    update();
  }

  function start(event) {
    if (!event.isPrimary || event.button !== 0 || pointer) return;
    const svg = event.target.closest("[data-gk-pitch]");
    if (!svg) return;
    const hit = event.target.closest("[data-gk-mark-index]");
    const index = hit ? Number(hit.dataset.gkMarkIndex) : -1;
    if (index === -1 && (tool === "move" || tool === "erase")) return;
    const moving = index !== -1 && tool !== "erase" && !drawsStroke(tool);
    if (tool !== "erase" && !moving && diagram.marks.length >= goalkeeperMarkLimit) {
      alert.textContent = "Remove an item before adding another.";
      return;
    }
    if (tool === "text" && !moving && !isValidGoalkeeperLabel(label.value.trim())) {
      alert.textContent = "Enter a label of up to 32 characters on one line.";
      label.focus();
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, index, moving, origin: pointOnPitch(svg, event), points: [], text: label.value.trim() };
  }

  function draftAt(event, final = false) {
    const { index, moving, origin } = pointer;
    const end = pointOnPitch(canvas.querySelector("svg"), event);
    const marks = [...diagram.marks];
    if (tool === "erase") {
      marks.splice(index, 1);
    } else if (moving) {
      if (origin.x === end.x && origin.y === end.y) return diagram;
      marks[index] = movedMark(marks[index], origin, end);
    } else if (drawsStroke(tool)) {
      const ink = { ...(color !== "navy" ? { color } : {}), ...(size !== 2 ? { size } : {}) };
      const mark = strokeMark(pointer, end, tool, ink, final);
      if (!mark) return diagram;
      marks.push(mark);
    } else if (tool === "text") {
      marks.push({ type: tool, ...end, text: pointer.text, color });
    } else {
      marks.push({ type: tool, ...end, ...(tool === "player" ? { number: number.value } : {}) });
    }
    return { pitch: diagram.pitch, marks };
  }

  function cancelGesture(event) {
    if (pointer?.id !== event.pointerId) return;
    pointer = null;
    draw();
  }

  function bindDrawing() {
    canvas.addEventListener("pointerdown", start);
    canvas.addEventListener("pointermove", (event) => {
      if (pointer?.id !== event.pointerId || tool === "erase") return;
      draw(draftAt(event));
    });
    canvas.addEventListener("pointerup", (event) => {
      if (pointer?.id !== event.pointerId) return;
      const next = draftAt(event, true);
      pointer = null;
      if (next !== diagram) commit(next);
      else update();
    });
    canvas.addEventListener("lostpointercapture", cancelGesture);
    canvas.addEventListener("pointercancel", cancelGesture);
    number.addEventListener("change", () => {
      if (pointer) return;
      tool = "player";
      update();
    });
    label.addEventListener("keydown", (event) => {
      if (event.key === "Enter") label.blur();
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.target === label || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      if (!pointer) step(event.shiftKey ? 1 : -1);
    });
  }

  dialog.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || pointer) return;
    const { gkAction, gkTool, gkView, gkColor, gkSize } = button.dataset;
    if (gkAction === "close") return dialog.close();
    if (!editable) return;
    if (gkTool) {
      tool = gkTool;
      update();
      if (tool === "text") label.focus();
    } else if (gkColor || gkSize) {
      if (gkColor) color = gkColor;
      if (gkSize) size = Number(gkSize);
      update();
    } else if (gkView && gkView !== diagram.pitch) {
      commit({ ...diagram, pitch: gkView });
    } else if (gkAction === "undo" || gkAction === "redo") {
      step(gkAction === "undo" ? -1 : 1);
    } else if (gkAction === "save") {
      const error = onSave(diagram);
      if (error) alert.textContent = error;
      else dialog.close();
    }
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  if (editable) bindDrawing();
  update();
  document.body.append(dialog);
  dialog.showModal();
}
