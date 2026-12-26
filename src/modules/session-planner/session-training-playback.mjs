// During a transition each axis has an interval in which the two markers
// overlap. A collision requires the intervals to intersect at the same time.
export function trainingPathsCross(a, b) {
  let start = 0;
  let end = 1;
  for (const [axis, size, delta] of [["x", "width", "dx"], ["y", "height", "dy"]]) {
    const speed = a[delta] - b[delta];
    const low = b[axis] - a[axis] - a[size];
    const high = low + b[size] + a[size];
    if (!speed) {
      if (low > 0 || high < 0) return false;
      continue;
    }
    start = Math.max(start, Math.min(low / speed, high / speed));
    end = Math.min(end, Math.max(low / speed, high / speed));
    if (start > end) return false;
  }
  return true;
}

function pathFor(marker, pitch, origins, destinations) {
  const id = marker.dataset.sessionTacticalElementId;
  const from = origins.get(id);
  const to = destinations.get(id);
  const rect = marker.getBoundingClientRect();
  const matches = from && from.type === to?.type;
  const margin = rect.width * (from?.type.endsWith("-player") ? .07 : .02);
  const head = from?.type === "mannequin" ? rect.height * .4 : 0;
  return {
    id, x: rect.x - margin, y: rect.y - margin - head,
    width: rect.width + 2 * margin, height: rect.height + 2 * margin + head,
    dx: matches ? (to.x - from.x) * pitch.width / 100 : 0,
    dy: matches ? (to.y - from.y) * pitch.height / 100 : 0,
  };
}

export function trainingTransition(surface, origins, destinations, animate) {
  const board = surface.querySelector(".session-training-view");
  if (!board) return null;
  // A new service (or an unopposed run without a ball) starts a new
  // repetition. Cut to that setup instead of tweening backwards through it.
  const balls = (items) => [...items.values()].filter((item) => item.type === "ball");
  if (balls(origins).some((item) => !destinations.has(item.id)) ||
      balls(destinations).some((item) => !origins.has(item.id))) {
    return (from) => [{ left: `${from.x}%`, top: `${from.y}%` }];
  }
  const pitch = board.querySelector(".session-tactical-html-layer").getBoundingClientRect();
  const paths = Array.from(board.querySelectorAll(".session-tactical-marker"),
    (marker) => pathFor(marker, pitch, origins, destinations));
  const obstacles = paths.filter((p) => !p.dx && !p.dy);
  const blocked = new Set();
  for (const path of paths) {
    if (!path.dx && !path.dy) continue;
    if (obstacles.some((other) => trainingPathsCross(path, other))) blocked.add(path.id);
    else obstacles.push(path);
  }

  // Show the coaching cues at rest. Clear them before players move.
  for (const cue of board.querySelectorAll(".session-tactical-svg-layer :is(line, path, ellipse)[role=button]:not(.session-tactical-line, .session-tactical-dashed-line)")) {
    animate(cue, [{ opacity: 1 }, { opacity: 1, offset: .28 }, { opacity: 0, offset: .4 }, { opacity: 0 }]);
  }
  return (from, to) => {
    // A straight tween through equipment or another player would imply a
    // false route. Fade only that marker between its two authored positions.
    const opacity = blocked.has(from.id) ? 0 : 1;
    const a = { left: `${from.x}%`, top: `${from.y}%` };
    const b = { left: `${to.x}%`, top: `${to.y}%` };
    return [
      { ...a, opacity: 1 }, { ...a, opacity: 1, offset: .28 },
      { ...a, opacity, offset: .4, easing: "cubic-bezier(.32,0,.36,1)" }, { ...b, opacity, offset: .9 },
      { ...b, opacity: 1 },
    ];
  };
}
