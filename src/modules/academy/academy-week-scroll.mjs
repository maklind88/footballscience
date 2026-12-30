export const visibleDays = 7;
export const bufferDays = 14;

// Keep one native scroll surface for the header, players and totals. Only
// replenish its columns near the ends, leaving two-finger motion to the OS.
export function mountWeekScroll(pane, { fraction = 0, redraw, onPosition }) {
  const win = pane.ownerDocument.defaultView;
  const table = pane.querySelector("table");
  const count = visibleDays + 2 * bufferDays;
  table.style.setProperty("--ac-day-count", count);
  let position = bufferDays + fraction;
  let width, unit, lastLeft;
  let from, through;
  let snapTimer, touching = false;

  // Native momentum and wheel deltas forwarded from the toolbar both move
  // this pane. Wait for the last movement before aligning the seven columns.
  function scheduleSnap() {
    win.clearTimeout(snapTimer);
    if (touching || !width || !unit) return;
    const left = Math.round(position) * unit;
    if (Math.abs(left - lastLeft) <= 1) return; // Browser pixel rounding.
    snapTimer = win.setTimeout(() => {
      // A new gesture can move the viewport before its scroll event arrives.
      if (pane.scrollLeft !== lastLeft || pane.clientWidth !== width) return;
      const reduced = win.matchMedia("(prefers-reduced-motion: reduce)").matches;
      pane.scrollTo({ left, behavior: reduced || Math.abs(left - lastLeft) < 3 ? "instant" : "smooth" });
    }, 140);
  }

  function trackTouch(event) {
    touching = event.touches.length > 0;
    scheduleSnap();
  }

  // Hidden controls must not capture Tab or be announced as visible dates.
  // Leave both edge columns interactive during a partial-day scroll.
  function updateColumns() {
    scheduleSnap();
    const tolerance = Math.min(0.1, 2 / unit);
    const left = Math.floor(position + tolerance);
    const right = Math.ceil(position - tolerance) + visibleDays - 1;
    if (left === from && right === through) return;
    for (let i = 0; i < count; i++) {
      const hidden = i < left || i > right;
      if (from != null && hidden === (i < from || i > through)) continue;
      for (const row of table.rows) row.cells[i + 1].inert = hidden;
    }
    from = left;
    through = right;
  }

  function place() {
    win.clearTimeout(snapTimer);
    width = pane.clientWidth;
    if (!width) return;
    // Hold the last usable width through transient zero-width layout passes.
    // Otherwise the browser clamps scrollLeft before the observer can run.
    table.style.setProperty("--ac-viewport", width + "px");
    unit = (pane.scrollWidth - width) / (2 * bufferDays);
    if (unit <= 0) return;
    pane.scrollLeft = position * unit;
    // Initial placement and resizing must not count as user navigation.
    lastLeft = pane.scrollLeft;
    updateColumns();
  }

  function scroll() {
    if (width !== pane.clientWidth) return place();
    if (!width || !unit || lastLeft === pane.scrollLeft) return;
    lastLeft = pane.scrollLeft;
    const next = Math.min(2 * bufferDays, Math.max(0, lastLeft / unit));
    const index = Math.round(next);
    const first = table.tHead.rows[0].cells[index + 1].dataset.date;
    if (first < "1000-01-08" || first > "9999-12-24" || first.length !== 10) return place();
    position = next;
    onPosition(first, next - index);
    if (Math.abs(index - bufferDays) >= bufferDays - 4) {
      const focused = table.contains(pane.ownerDocument.activeElement);
      table.innerHTML = redraw(first);
      position = bufferDays + next - index;
      from = undefined;
      place();
      if (focused) pane.focus({ preventScroll: true });
    } else updateColumns();
  }

  place();
  const resize = new win.ResizeObserver(() => {
    if (pane.clientWidth !== width) place();
  });
  resize.observe(pane);
  const controller = new win.AbortController();
  const options = { passive: true, signal: controller.signal };
  pane.addEventListener("scroll", scroll, options);
  pane.addEventListener("wheel", scheduleSnap, options);
  for (const event of ["touchstart", "touchend", "touchcancel"]) pane.addEventListener(event, trackTouch, options);
  return () => {
    controller.abort();
    win.clearTimeout(snapTimer);
    resize.disconnect();
  };
}
