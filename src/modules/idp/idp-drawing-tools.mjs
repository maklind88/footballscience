import { renderPlannerToolIcon, renderTacticalTools } from "../session-planner/session-planner-tactical-toolbox.mjs";
import { escapeHtml } from "./idp-view-helpers.mjs";
import { mountPitchZoom, syncPitchZoom } from "./idp-pitch-zoom.mjs";

const movement = [
  ["pass", "Pass"], ["lofted", "Lofted pass"], ["cross", "Cross"], ["shot", "Shot"],
  ["run", "Run"], ["dribble", "Dribble"], ["arrow", "Arrow"], ["curve", "Curve"],
];
const drawing = [
  ["line", "Line"], ["dashed-line", "Dashed line"], ["zone", "Zone"], ["dashed-zone", "Dashed zone"],
  ["ellipse", "Ellipse"], ["measure", "Measure"], ["freehand", "Freehand"], ["text", "Text"], ["remove", "Erase"],
];

function addHeading(panel, text) {
  const heading = panel.ownerDocument.createElement("h3");
  heading.textContent = text;
  heading.className = "idp-tool-heading";
  panel.prepend(heading);
}

function drawingPanel(modal) {
  const panel = modal.querySelector("#idp-tools-draw");
  // The shared planner converts the football presets into editable lines,
  // curves and arrows, including for readers without the richer palette.
  panel.innerHTML = renderTacticalTools({
    groups: [{ id: "movement", label: "Movement", tools: movement },
      { id: "drawing", label: "Drawing", tools: drawing }],
    renderIcon: renderPlannerToolIcon, escapeHtml,
  });
  for (const group of panel.querySelectorAll("[data-tool-group]")) {
    group.className = "idp-drawing-group";
    group.firstElementChild.className = "idp-tool-heading";
    group.lastElementChild.className = "idp-drawing-grid";
  }
  for (const [key, text] of [["lofted", "Lofted"], ["dashed-line", "Dashed"], ["dashed-zone", "Box"]]) {
    panel.querySelector(`[data-session-tactical-tool="${key}"] .session-tactical-tool-label`).textContent = text;
  }
  panel.querySelector('[data-tool-group="drawing"] .idp-drawing-grid').insertAdjacentHTML("beforeend", `
    <button type="button" class="session-tactical-tool-button" data-idp-board-snap
      aria-label="Snap to grid" aria-pressed="false" title="Snap to grid · Hold Alt to move freely">
      <span class="session-tactical-tool-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18m6-18v18M3 9h18M3 15h18"/></svg>
      </span><span class="session-tactical-tool-label">Snap</span>
    </button>`);
}

function quickCommands(modal) {
  const actions = modal.querySelector(".idp-board-quick-actions");
  const remove = actions.querySelector("[data-session-delete-tactical-selected]");
  const tabs = modal.querySelector(".idp-board-tool-tabs");
  const more = modal.querySelector(".session-tacticalboard-actions");
  const clipboard = more.querySelectorAll("[data-session-copy-tactical-selected], [data-session-paste-tactical-clipboard]");
  function arrangeTools() {
    const narrow = tabs.offsetWidth > 0;
    for (const button of clipboard) {
      button.classList.toggle("idp-board-icon-button", !narrow);
      if (narrow) more.append(button);
      else actions.insertBefore(button, remove);
    }
    for (const panel of modal.querySelectorAll("[data-idp-board-tool-panel]")) {
      panel.setAttribute("role", narrow ? "tabpanel" : "group");
    }
  }
  arrangeTools();
  new modal.ownerDocument.defaultView.ResizeObserver(arrangeTools).observe(tabs);
  const paths = [
    "M4 3l16 10-7 1.5L10 21z",
    "M9 4 3 10l6 6M4 10h10a6 6 0 0 1 0 12",
    "m15 4 6 6-6 6m5-6H10a6 6 0 0 0 0 12",
  ];
  paths.forEach((d, i) => {
    actions.children[i].innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  });
}

export function mountDrawingTools(modal) {
  modal.classList.add("idp-drawing-studio");
  const toolbox = modal.querySelector(".session-tacticalboard-toolbox");
  quickCommands(modal);
  drawingPanel(modal);
  const players = modal.querySelector("#idp-tools-players");
  const equipment = modal.querySelector("#idp-tools-equipment");
  for (const button of players.querySelectorAll("[data-session-tactical-tool]")) {
    button.querySelector(".session-tactical-tool-icon").innerHTML = renderPlannerToolIcon(button.dataset.sessionTacticalTool);
  }
  addHeading(players, "Players");
  addHeading(equipment, "Equipment");
  equipment.querySelector('[data-session-tactical-tool="big-goal"] .session-tactical-tool-label').textContent = "11v11";
  equipment.querySelector('[data-session-tactical-tool="mannequin"] .session-tactical-tool-label').textContent = "Dummy";
  for (const panel of toolbox.querySelectorAll("[data-idp-board-tool-panel]")) {
    panel.setAttribute("aria-label", modal.querySelector("#" + panel.getAttribute("aria-labelledby")).textContent);
    panel.removeAttribute("aria-labelledby");
  }
  const hint = modal.ownerDocument.createElement("div");
  hint.className = "idp-drawing-hint";
  hint.setAttribute("role", "status");
  toolbox.append(hint);
  mountPitchZoom(modal);
}

function toolHint(tool, drawing) {
  if (!tool) return "Drag to move or select multiple items.";
  if (tool === "remove") return "Click an item to erase it.";
  if (tool === "freehand") return "Drag to draw freely.";
  if (tool === "curve") return "Drag or pick three points to bend the line.";
  if (drawing) return "Drag or click the start and end points.";
  return "Double-click or tap the pitch to place.";
}

export function syncDrawingTools(modal, tool, drawing, block, snap) {
  const wrap = modal.querySelector("[data-session-tactical-canvas-wrap]");
  wrap.classList.toggle("idp-snap-grid", snap);
  const grid = modal.querySelector("[data-idp-board-snap]");
  grid.setAttribute("aria-pressed", String(snap));
  grid.classList.toggle("is-active", snap);
  wrap.toggleAttribute("data-draw-on-pitch", drawing);
  const hint = modal.querySelector(".idp-drawing-hint");
  const text = toolHint(tool, drawing);
  if (hint.textContent !== text) hint.textContent = text;
  syncPitchZoom(modal, block);
}
