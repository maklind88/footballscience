// Keep pitch coordinates (including pointer events and measurements) on the
// original surface. Only the window through which we see the surface changes.
export function trainingViewStyle(elements, frames) {
  if (!elements.some(({ type, label }) =>
    (type === "dashed-zone" || type === "dashed-line") && label === "Training area")) return "";

  let extent = 0;
  const include = (value) => {
    if (Number.isFinite(value)) extent = Math.max(extent, Math.abs(value - 50));
  };
  function includeElements(items) {
    for (const item of items) {
      include(item.x);
      include(item.y);
      include(item.x2);
      include(item.y2);
      include(item.controlX);
      include(item.controlY);
      for (const point of item.points || []) {
        include(point.x);
        include(point.y);
      }
    }
  }
  includeElements(elements);
  // Frame transitions must not pan or change the scale.
  if (Array.isArray(frames)) {
    for (const frame of frames) if (Array.isArray(frame?.elements)) includeElements(frame.elements);
  }
  const scale = Math.min(7, (frames?.length > 3 ? 34 : 39) / Math.max(1, extent));
  return `--training-scale:${scale};--training-dash:${1.5 / scale}px ${1 / scale}px`;
}

export function renderTrainingCaption(block, escapeHtml) {
  const frames = block.tacticalFrames;
  if (!Array.isArray(frames) || frames.length < 4) return "";
  const index = Math.max(0, frames.findIndex((frame) => frame.id === block.tacticalActiveFrameId));
  const number = (value) => String(value).padStart(2, "0");
  return `<div class="session-training-caption">
    <span class="session-training-beats" aria-hidden="true">${frames.map((_, i) =>
      `<i class="${i === index ? "current" : i < index ? "complete" : ""}"></i>`).join("")}</span>
    <strong>${escapeHtml(frames[index]?.label || "")}</strong>
    <span>${number(index + 1)} <b>/ ${number(frames.length)}</b></span>
  </div>`;
}
