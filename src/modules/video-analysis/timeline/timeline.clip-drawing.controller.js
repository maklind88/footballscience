import { geometryFromDrag, pointerPercent } from "../services/presentationLayerGeometryService.js";
import { containedVideoRect } from "./timeline.player-pair.geometry.js";
import { MAX_CLIP_DRAWINGS, drawingPauseSeconds } from "./timeline.clip-drawing.model.js";
import { clipDrawingMarkup } from "./timeline.clip-drawing.view.js";

const sameFrame = (drawing, atMs) => Math.abs(drawing.atMs - atMs) <= 17;

export function createClipDrawing({ dialog, getSourceId, getRange, getDrawings, changeDrawings, canDraw, onStart, pause, seekTo }) {
  const video = dialog.querySelector("[data-video-analysis-clip-preview]");
  const svg = dialog.querySelector("[data-clip-drawing-overlay]");
  const toggle = dialog.querySelector("[data-clip-drawing-toggle]");
  const controls = dialog.querySelector("[data-clip-drawing-tools]");
  const markers = dialog.querySelector("[data-clip-drawing-markers]");
  const undo = controls?.querySelector("[data-clip-drawing-undo]");
  const clear = controls?.querySelector("[data-clip-drawing-clear]");
  const colors = controls?.querySelectorAll("[data-clip-drawing-color]");
  const time = controls?.querySelector("[data-clip-drawing-time]");
  const duration = controls?.querySelector("[data-clip-drawing-pause]");
  const toolButtons = controls?.querySelectorAll("[data-clip-drawing-tool]");
  const previous = controls?.querySelector('[data-clip-drawing-jump="previous"]');
  const next = controls?.querySelector('[data-clip-drawing-jump="next"]');
  const win = dialog.ownerDocument.defaultView;
  const events = new win.AbortController();
  let tool = "arrow";
  let color = "yellow";
  let cleared = null;
  let open = false;
  let drag = null;
  let rect = null;
  let lastMarkup = "";
  let lastMarkers = "";
  const listen = (node, name, listener) => node?.addEventListener(name, listener, { signal: events.signal });
  const atFrame = () => Math.round(video.currentTime * 1000);
  const durationHas = atMs => {
    const range = getRange();
    return range && atMs >= Math.floor(range.start) && atMs < range.end - 2;
  };
  const drawingsForSource = sourceId => sourceId
    ? getDrawings().filter(drawing => drawing.sourceId === sourceId && durationHas(drawing.atMs)) : [];
  const onCurrentFrame = item => item.sourceId === getSourceId() && durationHas(item.atMs) && sameFrame(item, atFrame());
  const canRestore = () => cleared && onCurrentFrame(cleared) && cleared.after === JSON.stringify(getDrawings());

  function paintMarkers(moments, range) {
    const markup = range ? moments.map(atMs => {
      const percent = Math.max(0, (atMs - range.start) * 100 / (range.end - range.start));
      return `<i style="left:${percent.toFixed(4)}%"></i>`;
    }).join("") : "";
    if (markup !== lastMarkers) { markers.innerHTML = markup; lastMarkers = markup; }
  }

  function paint() {
    const sourceId = video.readyState >= 1 ? getSourceId() : "";
    const hasFrame = Boolean(sourceId && rect && video.readyState >= 2 && !video.seeking);
    const atMs = atFrame();
    const range = getRange();
    const sourceDrawings = drawingsForSource(sourceId);
    const moments = [...new Set(sourceDrawings.map(item => item.atMs))].sort((a, b) => a - b);
    const visible = hasFrame && video.paused ? sourceDrawings.filter(item => sameFrame(item, atMs)) : [];
    const available = hasFrame && Boolean(range) && canDraw();
    const navigating = open && available && video.paused;
    const editing = navigating && durationHas(atMs);
    if (toggle) {
      toggle.disabled = !available;
      toggle.title = !sourceId ? "Connect the original video to draw" : "Draw";
    }
    svg.classList.toggle("is-drawing", editing);
    paintMarkers(moments, range);
    if (controls) {
      controls.hidden = !open;
      duration.disabled = !editing;
      if (visible.length) duration.value = String(drawingPauseSeconds(visible[0].pauseSeconds));
      clear.disabled = !editing || !visible.length;
      undo.disabled = clear.disabled && !(editing && canRestore());
      for (const button of colors) {
        button.disabled = !editing;
        button.setAttribute("aria-pressed", String(button.dataset.clipDrawingColor === color));
      }
      const elapsed = range ? Math.max(0, (atMs - range.start) / 1000) : 0;
      time.textContent = `${elapsed.toFixed(2)} s`;
      previous.disabled = !navigating || !moments.some(moment => moment < atMs);
      next.disabled = !navigating || !moments.some(moment => moment > atMs);
      for (const button of toolButtons) {
        button.disabled = !editing || getDrawings().length >= MAX_CLIP_DRAWINGS;
        button.setAttribute("aria-pressed", String(button.dataset.clipDrawingTool === tool));
      }
    }
    if (drag && editing && drag.geometry) visible.push({ tool, color, geometry: drag.geometry });
    const markup = rect && visible.length ? clipDrawingMarkup(visible, rect) : "";
    if (markup !== lastMarkup) { svg.innerHTML = markup; lastMarkup = markup; }
  }

  function size() {
    const { width, height } = video.getBoundingClientRect();
    rect = containedVideoRect(width, height, video.videoWidth, video.videoHeight);
    if (rect) {
      svg.setAttribute("viewBox", `0 0 ${rect.width} ${rect.height}`);
      Object.assign(svg.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    }
    paint();
  }

  function dismiss() {
    if (!open) return false;
    open = false;
    drag = null;
    toggle?.setAttribute("aria-expanded", "false");
    paint();
    return true;
  }

  function updateDrag(event) {
    if (drag?.id !== event.pointerId) return;
    const point = pointerPercent(event, svg);
    if (Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < .75 && tool !== "spotlight") {
      drag.geometry = null;
    } else {
      drag.geometry = geometryFromDrag(tool === "line" ? "arrow" : tool, drag.start, point);
    }
  }

  listen(toggle, "click", () => {
    if (dismiss() || toggle.disabled) return;
    onStart();
    pause();
    open = true;
    toggle.setAttribute("aria-expanded", "true");
    paint();
    const selected = [...toolButtons].find(button => !button.disabled && button.dataset.clipDrawingTool === tool);
    (selected || controls.querySelector("[data-clip-drawing-done]")).focus({ preventScroll: true });
  });
  listen(duration, "change", () => {
    if (duration.disabled || !open || !canDraw()) return;
    const pauseSeconds = drawingPauseSeconds(Number(duration.value));
    const drawings = getDrawings();
    if (drawings.some(onCurrentFrame)) {
      changeDrawings(drawings.map(item => onCurrentFrame(item) ? { ...item, pauseSeconds } : item));
    }
  });
  listen(controls, "click", event => {
    if (event.target.closest("[data-clip-drawing-done]")) {
      dismiss();
      toggle.focus({ preventScroll: true });
      return;
    }
    const button = event.target.closest("[data-clip-drawing-tool]");
    if (button) { drag = null; tool = button.dataset.clipDrawingTool; paint(); }
    const swatch = event.target.closest("[data-clip-drawing-color]");
    if (swatch) { drag = null; color = swatch.dataset.clipDrawingColor; paint(); }
    if (event.target.closest("[data-clip-drawing-clear]") && !clear.disabled) {
      drag = null;
      const before = getDrawings();
      changeDrawings(before.filter(item => !onCurrentFrame(item)));
      cleared = { sourceId: getSourceId(), atMs: atFrame(), before, after: JSON.stringify(getDrawings()) };
      paint();
    }
    if (event.target.closest("[data-clip-drawing-undo]") && !undo.disabled) {
      drag = null;
      const drawings = getDrawings();
      if (canRestore()) {
        changeDrawings(cleared.before);
        cleared = null;
      } else {
        const index = drawings.findLastIndex(onCurrentFrame);
        if (index >= 0) changeDrawings(drawings.filter((_, i) => i !== index));
      }
      paint();
    }
    const jump = event.target.closest("[data-clip-drawing-jump]");
    if (jump && !jump.disabled) {
      const moments = drawingsForSource(getSourceId()).map(item => item.atMs).sort((a, b) => a - b);
      const atMs = atFrame();
      const target = jump === previous ? moments.findLast(moment => moment < atMs) : moments.find(moment => moment > atMs);
      if (target !== undefined) {
        seekTo(target);
        controls.querySelector("[data-clip-drawing-done]").focus({ preventScroll: true });
      }
    }
  });
  listen(svg, "pointerdown", event => {
    if (!svg.classList.contains("is-drawing") || drag || event.button !== 0
      || getDrawings().length >= MAX_CLIP_DRAWINGS) return;
    event.preventDefault();
    svg.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, start: pointerPercent(event, svg), sourceId: getSourceId(), atMs: atFrame() };
  });
  listen(svg, "pointermove", event => { if (drag) { updateDrag(event); paint(); } });
  listen(svg, "pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    updateDrag(event);
    const { geometry, atMs, sourceId } = drag;
    drag = null;
    if (geometry && sourceId && sourceId === getSourceId() && atMs === atFrame() && canDraw()) {
      const drawings = getDrawings();
      const frame = drawings.find(onCurrentFrame)?.atMs ?? atMs;
      changeDrawings([...drawings, { tool, color, geometry, sourceId, atMs: frame, pauseSeconds: Number(duration.value) }]);
    }
    paint();
  });
  listen(svg, "lostpointercapture", () => { drag = null; paint(); });
  for (const event of ["play", "emptied", "error"]) listen(video, event, () => { dismiss(); paint(); });
  listen(video, "seeking", () => { drag = null; paint(); });
  for (const event of ["loadeddata", "resize"]) listen(video, event, size);
  for (const event of ["pause", "seeked", "ended"]) listen(video, event, paint);
  const observer = new win.ResizeObserver(size);
  observer.observe(video);
  size();

  return {
    dismiss, refresh: paint,
    nextPausePoint(from, to) {
      if (!getDrawings().some(item => item.atMs > from && item.atMs <= to)) return;
      const cue = drawingsForSource(getSourceId()).filter(item => item.atMs > from && item.atMs <= to)
        .sort((a, b) => a.atMs - b.atMs)[0];
      if (cue) return { atMs: cue.atMs, pauseSeconds: drawingPauseSeconds(cue.pauseSeconds) };
    },
    dispose() { events.abort(); observer.disconnect(); },
  };
}
