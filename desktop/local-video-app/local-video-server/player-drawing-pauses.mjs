function invalid() {
  throw Object.assign(new Error("Invalid player clip drawing pauses."), { statusCode: 400 });
}

// Overlay times already include earlier holds. Recover the original clip-relative frame once per group.
export function playerDrawingPauses(specification, overlay) {
  const { drawingPauseMs, startMs, endMs, analysis } = specification;
  const duration = endMs - startMs;
  if (!Number.isSafeInteger(drawingPauseMs) || drawingPauseMs < 1000 || duration < 1000
    || duration + drawingPauseMs > 120000 || overlay?.range.startMs !== 0
    || overlay.range.endMs !== duration + drawingPauseMs || overlay.primitives.length > 24
    || overlay.primitives.length !== analysis.drawingLayerCount) invalid();
  const pauses = [];
  let total = 0;
  for (const item of overlay.primitives) {
    if (!["line", "spotlight"].includes(item.type) || item.text) invalid();
    const length = item.endMs - item.startMs;
    const last = pauses.at(-1);
    if (last && item.startMs === last.at + total - last.length && length === last.length) continue;
    const at = item.startMs - total;
    if (at < 0 || at >= duration || (last && at <= last.at) || length < 1000 || length > 30000 || length % 1000) invalid();
    pauses.push({ at, length });
    total += length;
  }
  if (total !== drawingPauseMs) invalid();
  return pauses;
}

export function drawingFilters(pauses) {
  // Move later timestamps, then fill the gaps with the last real frame and silence.
  // Only bounded integers from the checked overlay can enter the filter graph.
  const shift = pauses.map(({ at, length }) => {
    if (!Number.isSafeInteger(at) || !Number.isSafeInteger(length)) invalid();
    return `gt(T,${at / 1000})*${length / 1000}`;
  }).join("+");
  return {
    video: ["tpad=stop_mode=clone:stop_duration=1", `setpts='PTS+if(gt(N,0),(${shift})/TB,0)'`, "fps=fps=30:start_time=0:round=up"],
    audio: `apad=pad_dur=1,asetpts='PTS+(${shift})/TB',aresample=async=1:first_pts=0`,
  };
}
