// Each end has one identity per frame. Ordinary equipment and pasted copies
// get fresh ids, so removing a moved goal restores only its own goal line.
export function pitchGoalId(end) {
  return `tactical-pitch-goal-${end}`;
}

export function pitchGoalElement(goal, point) {
  const end = goal.dataset.sessionPitchGoal;
  const wide = goal.closest(".session-pitch-diagram-landscape");
  const first = end === "top";
  const inset = first ? 10 : 90;
  return {
    id: pitchGoalId(end),
    type: "big-goal",
    rotation: wide ? (first ? 270 : 90) : (first ? 0 : 180),
    ...(point || (wide ? { x: inset, y: 50 } : { x: 50, y: inset })),
  };
}

const dragThreshold = 4;

// The fixed net starts outside the 0–100 pitch coordinates. Move that exact
// node under the pointer and commit one editable object only on a valid drop.
export function dragPitchGoal(event, goal, canvas, onDrop) {
  const { clientX, clientY, pointerId } = event;
  const bounds = goal.getBoundingClientRect();
  const start = canvas.getBoundingClientRect();
  const scope = new AbortController();
  const options = { signal: scope.signal };
  goal.setPointerCapture(pointerId);
  goal.addEventListener("pointermove", (move) => {
    if (move.pointerId !== pointerId) return;
    const pitch = canvas.getBoundingClientRect();
    const dx = (move.clientX - clientX + start.left - pitch.left) / bounds.width;
    const dy = (move.clientY - clientY + start.top - pitch.top) / bounds.height;
    goal.classList.toggle("is-moving", Math.hypot(move.clientX - clientX, move.clientY - clientY) >= dragThreshold);
    goal.style.translate = `${dx * 100}% ${dy * 100}%`;
  }, options);

  function finish(up) {
    if (up.pointerId !== pointerId) return;
    scope.abort();
    goal.classList.remove("is-moving");
    goal.style.removeProperty("translate");
    if (up.type !== "pointerup" || !canvas.isConnected) return;
    const dx = up.clientX - clientX;
    const dy = up.clientY - clientY;
    if (Math.hypot(dx, dy) < dragThreshold) return;
    const pitch = canvas.getBoundingClientRect();
    const x = bounds.left + bounds.width / 2 + dx;
    const y = bounds.top + bounds.height / 2 + dy;
    if (x < pitch.left || x > pitch.right || y < pitch.top || y > pitch.bottom) return;
    onDrop({ clientX: x, clientY: y, altKey: up.altKey }, pitch);
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    goal.addEventListener(type, finish, options);
  }
}
