const daySelector = ".schedule-planner-day[data-schedule-date]";
const blockedStart = "button:not(.schedule-planner-date), input, textarea, select, [contenteditable]";
const previewClass = "is-date-drag-preview";

export function bindSchedulePlannerDateDrag(grid, { doc, win, canSelect, onStart, onFinish }) {
  if (!grid?.addEventListener || !doc?.addEventListener) return;

  let gesture = null;
  let preview = new Set();

  function clearPreview() {
    for (const row of preview) row.classList.remove(previewClass);
    preview.clear();
  }

  function reset() {
    const pointerId = gesture?.pointerId;
    gesture = null;
    clearPreview();
    grid.classList.remove("is-date-drag-armed");
    if (pointerId != null && grid.hasPointerCapture?.(pointerId)) {
      grid.releasePointerCapture(pointerId);
    }
  }

  function updatePreview(event) {
    const bounds = grid.getBoundingClientRect();
    const originX = bounds.left + gesture.x;
    const originY = bounds.top + gesture.y;
    const endX = Math.max(0, Math.min(event.clientX, doc.documentElement.clientWidth));
    const endY = Math.max(0, Math.min(event.clientY, doc.documentElement.clientHeight));
    const left = Math.min(originX, endX);
    const right = Math.max(originX, endX);
    const top = Math.min(originY, endY);
    const bottom = Math.max(originY, endY);
    const next = new Set(Array.from(grid.querySelectorAll(daySelector)).filter((row) => {
      const rect = row.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 &&
        rect.right > left && rect.left < right && rect.bottom > top && rect.top < bottom;
    }));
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
        !(event.metaKey || event.ctrlKey) || !canSelect() || event.target.closest?.(blockedStart)) return;
    const row = event.target.closest?.(daySelector);
    if (!row) return;
    const bounds = grid.getBoundingClientRect();
    gesture = {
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
      onStart();
      grid.setPointerCapture?.(event.pointerId);
    }
    event.preventDefault();
    updatePreview(event);
  });

  doc.addEventListener("pointerup", (event) => {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const { anchorDate, dragging, cancelled } = gesture;
    if (dragging && !cancelled && canSelect()) updatePreview(event);
    const dates = dragging && !cancelled && canSelect()
      ? Array.from(preview, (row) => row.dataset.scheduleDate)
      : [];
    reset();
    if (dragging || cancelled) onFinish(dates, anchorDate);
  });

  const cancelPointer = (event) => {
    if (gesture?.pointerId === event.pointerId) reset();
  };
  doc.addEventListener("pointercancel", cancelPointer);
  grid.addEventListener("lostpointercapture", cancelPointer);
  win?.addEventListener?.("blur", reset);
  doc.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !gesture?.dragging) return;
    gesture.cancelled = true;
    clearPreview();
    event.preventDefault();
    event.stopPropagation();
  }, true);
}
