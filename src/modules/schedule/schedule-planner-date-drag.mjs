import { getSchedulePasteTargets } from "./schedule-actions.mjs";
import { parseScheduleDateValue } from "./schedule-state.mjs";

const daySelector = ".schedule-planner-day[data-schedule-date]";
const blockedStart = "button:not(.schedule-planner-date, [data-planner-event-id]), input, textarea, select, [contenteditable]";
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

export function positionPlannerDragGhost(ghost, event, doc) {
  const leftSide = event.clientX > doc.documentElement.clientWidth / 2;
  const above = event.clientY > doc.documentElement.clientHeight - 48;
  ghost.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0) translate(${
    leftSide ? "calc(-100% - 12px)" : "12px"
  }, ${above ? "calc(-100% - 12px)" : "12px"})`;
}

export function bindPlannerDragKeys(doc, { active, changeMode, cancel }) {
  function handleKey(event) {
    if (!active()) return;
    if (event.key === "Alt") {
      event.preventDefault();
      changeMode(event.type === "keydown");
    } else if (event.key === "Escape" && event.type === "keydown") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  }
  doc?.addEventListener?.("keydown", handleKey, true);
  doc?.addEventListener?.("keyup", handleKey, true);
}

export function bindSchedulePlannerDateDrag(grid, { doc, win, canSelect, isMoveStart, onMoveStart, onStart, onFinish }) {
  if (!grid?.addEventListener || !doc?.addEventListener) return;

  let gesture = null;
  let preview = new Set();
  let previewClass;

  function clearPreview() {
    for (const row of preview) row.classList.remove(previewClass);
    preview.clear();
    gesture?.ghost?.remove();
    grid.classList.remove("is-moving-days", "is-copying-days");
  }

  function reset() {
    const pointerId = gesture?.pointerId;
    clearPreview();
    gesture = null;
    grid.classList.remove("is-date-drag-armed");
    if (pointerId != null && grid.hasPointerCapture?.(pointerId)) {
      grid.releasePointerCapture(pointerId);
    }
  }

  function selectionPreview(event) {
    const bounds = grid.getBoundingClientRect();
    const originX = bounds.left + gesture.x;
    const originY = bounds.top + gesture.y;
    const endX = Math.max(0, Math.min(event.clientX, doc.documentElement.clientWidth));
    const endY = Math.max(0, Math.min(event.clientY, doc.documentElement.clientHeight));
    const left = Math.min(originX, endX);
    const right = Math.max(originX, endX);
    const top = Math.min(originY, endY);
    const bottom = Math.max(originY, endY);
    return new Set(Array.from(grid.querySelectorAll(daySelector)).filter((row) => {
      const rect = row.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 &&
        rect.right > left && rect.left < right && rect.bottom > top && rect.top < bottom;
    }));
  }

  function updateDragMode(copy) {
    const { move, ghost } = gesture;
    move.copy = copy;
    grid.classList.toggle("is-copying-days", copy);
    ghost.textContent = `${copy ? "Copy" : "Move"} ${move.label}`;
  }

  function movePreview(event) {
    const { anchorDate, move, ghost } = gesture;
    const row = doc.elementFromPoint(event.clientX, event.clientY)?.closest(daySelector);
    const date = row && grid.contains(row) ? row.dataset.scheduleDate : "";
    positionPlannerDragGhost(ghost, event, doc);
    if (date === move.date && move.copy === event.altKey) return preview;
    move.date = date;
    move.targets = date ? getSchedulePasteTargets(move.source, [date], anchorDate) : [];
    ghost.hidden = !date;
    if (!date) return new Set();
    const dates = move.targets.map((target) => target.date);
    const start = shortDate.format(parseScheduleDateValue(dates[0]));
    const end = shortDate.format(parseScheduleDateValue(dates.at(-1)));
    move.label = `${dates.length} days · ${start} - ${end}`;
    updateDragMode(event.altKey);
    const selected = new Set(dates);
    return new Set(Array.from(grid.querySelectorAll(daySelector)).filter((day) => selected.has(day.dataset.scheduleDate)));
  }

  function updatePreview(event) {
    const next = gesture.moving ? movePreview(event) : selectionPreview(event);
    for (const row of preview) {
      if (!next.has(row)) row.classList.remove(previewClass);
    }
    for (const row of next) {
      if (!preview.has(row)) row.classList.add(previewClass);
    }
    preview = next;
  }

  grid.addEventListener("pointerdown", (event) => {
    if (gesture || event.button !== 0 || event.pointerType === "touch" ||
        !canSelect() || event.target.closest?.(blockedStart)) return;
    const moving = isMoveStart(event);
    if (!moving && (!(event.metaKey || event.ctrlKey) || event.target.closest?.("[data-planner-event-id]"))) return;
    const row = event.target.closest?.(daySelector);
    if (!row) return;
    const bounds = grid.getBoundingClientRect();
    previewClass = moving ? "is-date-move-target" : "is-date-drag-preview";
    gesture = {
      moving,
      pointerId: event.pointerId,
      anchorDate: row.dataset.scheduleDate,
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
      dragging: false,
      cancelled: false,
    };
    grid.classList.add("is-date-drag-armed");
  });

  doc.addEventListener("pointermove", (event) => {
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.cancelled) return;
    if (!(event.buttons & 1) || !canSelect()) {
      reset();
      return;
    }
    if (!gesture.dragging) {
      const bounds = grid.getBoundingClientRect();
      if (Math.hypot(event.clientX - bounds.left - gesture.x, event.clientY - bounds.top - gesture.y) < 6) return;
      gesture.dragging = true;
      if (gesture.moving) {
        const source = onMoveStart(gesture.anchorDate);
        if (!source) {
          gesture.cancelled = true;
          return;
        }
        gesture.move = { source };
        gesture.ghost = doc.createElement("div");
        gesture.ghost.className = "schedule-planner-drag-ghost";
        gesture.ghost.setAttribute("aria-hidden", "true");
        doc.body.append(gesture.ghost);
        grid.classList.add("is-moving-days");
      } else {
        onStart();
      }
      grid.setPointerCapture?.(event.pointerId);
    }
    event.preventDefault();
    updatePreview(event);
  });

  doc.addEventListener("pointerup", (event) => {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const { anchorDate, dragging, cancelled, move } = gesture;
    const valid = dragging && !cancelled && canSelect();
    if (valid) updatePreview(event);
    const dates = valid && !move
      ? Array.from(preview, (row) => row.dataset.scheduleDate)
      : [];
    reset();
    if (dragging || cancelled) onFinish(dates, anchorDate, valid ? move : null);
  });

  const cancelPointer = (event) => {
    if (gesture?.pointerId === event.pointerId) reset();
  };
  doc.addEventListener("pointercancel", cancelPointer);
  grid.addEventListener("lostpointercapture", cancelPointer);
  win?.addEventListener?.("blur", reset);
  bindPlannerDragKeys(doc, {
    active: () => gesture?.dragging && !gesture.cancelled,
    changeMode: (copy) => { if (gesture.move?.date) updateDragMode(copy); },
    cancel() {
      gesture.cancelled = true;
      clearPreview();
    },
  });
}
