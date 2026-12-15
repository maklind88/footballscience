import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { renderSetPieceToolIcon } from "../set-pieces-room/tool-icons.mjs";
import { goalkeeperMarkLimit, goalkeeperPitches, goalkeeperPitchLabel, renderGoalkeeperMarks, renderGoalkeeperPitch } from "./session-goalkeeper-pitch.mjs";

const tools = [
  ["keeper", "Keeper", "GK"],
  ["server", "Server", "S"],
  ["player", "Player", "9"],
  ["ball", "Ball", renderSetPieceToolIcon("ball")],
  ["cone", "Cone", '<svg viewBox="0 0 24 24"><path d="M4 20h16L13 3h-2zM8 12h8M2 21h20"/></svg>'],
  ["arrow", "Arrow", '<svg viewBox="0 0 24 24"><path d="M4 20 20 4M9 4h11v11"/></svg>'],
  ["erase", "Erase", renderSetPieceToolIcon("trash")],
];
const clamp = (n, min = 0, max = 100) => Math.min(max, Math.max(min, n));
const rounded = (n) => Math.round(clamp(n) * 100) / 100;

function pointOnPitch(svg, event) {
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const { x, y } = point.matrixTransform(svg.getScreenCTM().inverse());
  const { width, height } = svg.viewBox.baseVal;
  return { x: rounded(100 * x / width), y: rounded(100 * y / height) };
}

function movedMark(mark, start, end) {
  const delta = (axis) => {
    const from = mark[axis];
    const to = mark[axis + "2"] ?? from;
    return clamp(end[axis] - start[axis], -Math.min(from, to), 100 - Math.max(from, to));
  };
  const dx = delta("x");
  const dy = delta("y");
  return {
    ...mark, x: rounded(mark.x + dx), y: rounded(mark.y + dy),
    ...(mark.type === "arrow" ? { x2: rounded(mark.x2 + dx), y2: rounded(mark.y2 + dy) } : {}),
  };
}

function renderControls() {
  return `
    <div class="gk-design-bar">
      <div role="group" aria-label="Pitch view">
        ${goalkeeperPitches.map(({ id, label }) => `<button type="button" data-gk-view="${id}">${label}</button>`).join("")}
      </div>
      <div role="group" aria-label="Diagram history">
        ${["undo", "redo"].map((key) => `<button type="button" data-gk-action="${key}"
          aria-label="${key === "undo" ? "Undo" : "Redo"}">${renderSetPieceToolIcon(key)}</button>`).join("")}
      </div>
    </div>
    <div class="gk-design-tools" role="group" aria-label="Drawing tools">
      ${tools.map(([key, label, icon]) => `
        <button type="button" data-gk-tool="${key}" aria-label="${label}">
          <span aria-hidden="true">${icon}</span>${label}
        </button>
        ${key === "player" ? `<select aria-label="Position number">
          ${Array.from({ length: 99 }, (_, i) => `<option${i === 8 ? " selected" : ""}>${i + 1}</option>`).join("")}
        </select>` : ""}
      `).join("")}
    </div>`;
}

// Work on a draft so cancelling never writes to the exercise or the Team board.
export function openGoalkeeperDesign({ block, editable, onSave }) {
  const dialog = document.createElement("dialog");
  dialog.className = "session-gk-design";
  dialog.classList.toggle("is-preview", !editable);
  dialog.setAttribute("aria-labelledby", "sessionGkDesignTitle");
  dialog.innerHTML = `
    <header>
      <div>
        <small>Exercise diagram</small>
        <h2 id="sessionGkDesignTitle">${escapeHtml(block.title)}</h2>
      </div>
      <button type="button" data-gk-action="close">${editable ? "Cancel" : "Close"}</button>
      ${editable ? '<button type="button" data-gk-action="save">Save diagram</button>' : ""}
    </header>
    ${editable ? renderControls() : ""}
    <div class="gk-design-canvas"></div>
    <p role="status"></p>`;
  const canvas = dialog.querySelector(".gk-design-canvas");
  const status = dialog.querySelector("[role=status]");
  const number = dialog.querySelector("select");
  let diagram = block.diagram || { pitch: "box", marks: [] };
  const history = [diagram];
  let position = 0;
  let tool = "keeper";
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
    for (const button of dialog.querySelectorAll("[data-gk-tool], [data-gk-view]")) {
      button.setAttribute("aria-pressed", String(button.dataset.gkTool === tool || button.dataset.gkView === diagram.pitch));
    }
    dialog.querySelector("[data-gk-action=undo]").disabled = position === 0;
    dialog.querySelector("[data-gk-action=redo]").disabled = position === history.length - 1;
    dialog.querySelector("[data-gk-tool=player] span").textContent = number.value;
    status.textContent = tool === "arrow" ? "Drag to draw an arrow."
      : tool === "erase" ? "Select a marker or arrow to remove it."
      : "Tap the pitch to place a marker. Drag any marker to move it.";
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
    const moving = index !== -1 && !["arrow", "erase"].includes(tool);
    if (tool !== "erase" && !moving && diagram.marks.length >= goalkeeperMarkLimit) {
      status.textContent = "Remove a marker before adding another.";
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, index, moving, origin: pointOnPitch(svg, event) };
  }

  function draftAt(event) {
    const { index, moving, origin } = pointer;
    const end = pointOnPitch(canvas.querySelector("svg"), event);
    const marks = [...diagram.marks];
    if (tool === "erase") {
      if (index === -1) return diagram;
      marks.splice(index, 1);
    } else if (moving) {
      marks[index] = movedMark(marks[index], origin, end);
    } else if (tool === "arrow") {
      if (Math.hypot(origin.x - end.x, origin.y - end.y) < 1) return diagram;
      marks.push({ type: tool, ...origin, x2: end.x, y2: end.y });
    } else {
      marks.push({ type: tool, ...end, ...(tool === "player" ? { number: number.value } : {}) });
    }
    return { pitch: diagram.pitch, marks };
  }

  function bindDrawing() {
    canvas.addEventListener("pointerdown", start);
    canvas.addEventListener("pointermove", (event) => {
      if (pointer?.id !== event.pointerId || tool === "erase") return;
      draw(draftAt(event));
    });
    canvas.addEventListener("pointerup", (event) => {
      if (pointer?.id !== event.pointerId) return;
      const next = draftAt(event);
      pointer = null;
      if (next !== diagram) commit(next);
      else update();
    });
    canvas.addEventListener("lostpointercapture", (event) => {
      if (pointer?.id !== event.pointerId) return;
      pointer = null;
      draw();
    });
    number.addEventListener("change", () => {
      tool = "player";
      update();
    });
    dialog.addEventListener("keydown", (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      if (!pointer) step(event.shiftKey ? 1 : -1);
    });
  }

  dialog.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || pointer) return;
    const { gkAction, gkTool, gkView } = button.dataset;
    if (gkAction === "close") return dialog.close();
    if (!editable) return;
    if (gkTool) {
      tool = gkTool;
      update();
    } else if (gkView && gkView !== diagram.pitch) {
      commit({ ...diagram, pitch: gkView });
    } else if (gkAction === "undo" || gkAction === "redo") {
      step(gkAction === "undo" ? -1 : 1);
    } else if (gkAction === "save") {
      const error = onSave(diagram);
      if (error) status.textContent = error;
      else dialog.close();
    }
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  if (editable) bindDrawing();
  update();
  document.body.append(dialog);
  dialog.showModal();
}
