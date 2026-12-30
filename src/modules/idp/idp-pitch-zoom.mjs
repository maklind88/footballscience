// Zoom belongs to this editing viewport only. The canvas itself is resized
// so pointer geometry stays in the shared controller's coordinate system.
const levels = [100, 125, 150, 175, 200, 225, 250, 300];

function focusArea(block) {
  let top = 100;
  let bottom = 0;
  for (const frame of block.tacticalFrames) {
    for (const item of frame.elements) {
      const y = [item.y, item.y2, item.controlY, ...(item.points || []).map(point => point.y)].filter(Number.isFinite);
      top = Math.min(top, ...y);
      bottom = Math.max(bottom, ...y);
    }
  }
  // Only enlarge a compact exercise. Leave room to see the surrounding pitch.
  if (bottom < top || bottom - top > 45) return null;
  return { center: (top + bottom) / 200, level: bottom - top <= 28 ? 200 : 150 };
}

function setZoom(modal, level, center) {
  const wrap = modal.querySelector("[data-session-tactical-canvas-wrap]");
  const board = wrap.querySelector(".session-visual-board-editor");
  if (!board) return;
  const old = board.getBoundingClientRect();
  const view = wrap.getBoundingClientRect();
  const x = (view.left + view.width / 2 - old.left) / old.width;
  const y = (view.top + view.height / 2 - old.top) / old.height;
  const zoom = modal.querySelector(".idp-pitch-zoom");
  zoom.dataset.level = String(level);
  zoom.querySelector("output").textContent = level + "%";
  zoom.querySelector('[data-zoom="out"]').disabled = level <= levels[0];
  zoom.querySelector('[data-zoom="in"]').disabled = level >= levels.at(-1);
  wrap.style.setProperty("--idp-zoom", String(level / 100));
  wrap.classList.toggle("is-magnified", level > 100);
  const next = board.getBoundingClientRect();
  wrap.scrollLeft += next.left + next.width * x - view.left - view.width / 2;
  wrap.scrollTop += next.top + next.height * (center ?? y) - view.top - view.height / 2;
}

export function mountPitchZoom(modal) {
  const zoom = modal.ownerDocument.createElement("div");
  zoom.className = "idp-pitch-zoom";
  zoom.setAttribute("role", "group");
  zoom.setAttribute("aria-label", "Pitch zoom");
  zoom.innerHTML = `
    <button type="button" data-zoom="out" title="Zoom out" aria-label="Zoom out">−</button>
    <output aria-label="Zoom level">100%</output>
    <button type="button" data-zoom="in" title="Zoom in" aria-label="Zoom in">+</button>
    <button type="button" data-zoom="fit" title="Fit whole pitch" aria-label="Fit whole pitch">Fit</button>`;
  const view = modal.querySelector(".idp-board-view-actions");
  view.append(zoom);
  zoom.addEventListener("click", event => {
    const action = event.target.closest("button")?.dataset.zoom;
    if (!action) return;
    const index = levels.indexOf(Number(zoom.dataset.level));
    setZoom(modal, action === "fit" ? 100 : levels[index + (action === "in" ? 1 : -1)]);
  });
}

export function syncPitchZoom(modal, block) {
  const zoom = modal.querySelector(".idp-pitch-zoom");
  const key = block.tacticalPitchMode + (block.visualImage ? "-image" : "");
  if (zoom.dataset.pitch === key) return;
  const first = !zoom.dataset.pitch;
  zoom.dataset.pitch = key;
  const area = first && key === "full" && !block.trainingArea && zoom.offsetWidth ? focusArea(block) : null;
  // Never open with either touchline off screen, even on tall tablet displays.
  const board = modal.querySelector(".session-visual-board-editor");
  const available = board?.parentElement.clientWidth;
  const limit = area && board?.clientWidth ? Math.floor(available / board.clientWidth * 4) * 25 : 100;
  setZoom(modal, Math.min(Math.max(100, limit), area?.level ?? 100), area?.center);
}
