// Persist milliseconds. Only the editor converts to and from seconds.
export const maxMotionTime = 60000;
export const minMotionTime = 100;
export function normalizedTiming(step) {
  const duration = Number(step.duration);
  const delay = Number(step.delay);
  return {
    duration: Number.isFinite(duration) && duration > 0
      ? Math.min(maxMotionTime, Math.max(minMotionTime, Math.round(duration))) : 500,
    ...(["with", "after"].includes(step.trigger) && { trigger: step.trigger }),
    ...(Number.isFinite(delay) && delay > 0 && { delay: Math.min(maxMotionTime, Math.round(delay)) }),
  };
}

// A click starts a group. Automatic steps refer to the previous step's
// actual start or end, including its own delay, never to the previous click.
export function motionGroups(steps) {
  const groups = [];
  for (const [index, step] of steps.entries()) {
    if (!index || !step.trigger || step.trigger === "click") {
      groups.push({ start: index, end: index, offsets: [], automatic: step.trigger === "with" || step.trigger === "after" });
    }
    const group = groups.at(-1);
    const previous = group.offsets.at(-1) || 0;
    const wait = step.trigger === "after" && index > 0 ? steps[index - 1].duration : 0;
    group.offsets.push(previous + wait + (step.delay || 0));
    group.end++;
  }
  return groups;
}

// Only the presenter (or local preview) owns a timer. The audience receives
// the reached position and the start time, including on reconnection.
export function createMotionClock(win, paint, onTick) {
  let groups = [], cursor = 0, group = 0, startedAt = null, timer = null;
  let steps = [], endsAt = 0;
  const now = () => (win.Date || Date).now();
  const current = () => groups[group - 1];
  const pending = () => cursor < (current()?.end ?? 0);
  function cancel() {
    if (timer !== null) win.clearTimeout(timer);
    timer = null;
  }
  function status() {
    return { cursor, total: groups.at(-1)?.end || 0, group, groups: groups.length,
      pending: pending(), startedAt, endsAt, automatic: Boolean(groups[0]?.automatic) };
  }
  function due(index) {
    return startedAt + current().offsets[index - current().start];
  }
  function advance(reset = false) {
    const previous = cursor;
    const time = now();
    while (pending() && due(cursor) <= time) {
      // The last step to start is not necessarily the last one to finish.
      endsAt = Math.max(endsAt, due(cursor) + steps[cursor].duration);
      cursor++;
    }
    paint(previous, reset);
    if (!pending()) return;
    timer = win.setTimeout(() => {
      timer = null;
      advance();
      onTick();
    }, Math.max(0, due(cursor) - now()));
  }
  function begin(reset = false, readyAt = 0) {
    group++;
    startedAt = Math.max(now(), readyAt);
    advance(reset);
  }
  function settle(index) {
    cancel();
    group = index;
    startedAt = null;
    endsAt = 0;
    cursor = current()?.end || 0;
    paint(0, true);
  }
  function mount(nextSteps, restart, autoplay, readyAt = 0) {
    cancel();
    steps = nextSteps;
    groups = motionGroups(steps);
    if (restart) {
      cursor = group = endsAt = 0;
      startedAt = null;
      if (autoplay && groups[0]?.automatic) return begin(true, readyAt);
    }
    if (!current() || startedAt === null) return settle(Math.min(group, groups.length));
    // Repainting the same slide must not restart a delay or lose a running fade.
    cursor = current().start;
    advance(true);
  }
  function step(direction) {
    if (direction < 0) {
      if (!group) return false;
      settle(group - 1);
    } else if (pending()) {
      // A second click during a wait completes this group without skipping a slide.
      settle(group);
    } else {
      if (group >= groups.length) return false;
      begin();
    }
    return true;
  }
  function seek(index, time) {
    cancel();
    const previous = cursor;
    cursor = Math.min(status().total, Math.max(0, Math.trunc(index) || 0));
    group = cursor ? groups.findIndex(g => g.end >= cursor) + 1 : 0;
    startedAt = Number.isFinite(time) ? time : null;
    paint(previous, startedAt === null || cursor <= previous);
  }
  function elapsed(index) {
    if (startedAt === null || !current() || index < current().start || index >= cursor) return Infinity;
    return Math.max(0, now() - due(index));
  }
  return { mount, step, seek, elapsed, status, stop() { cancel(); groups = []; steps = []; group = cursor = endsAt = 0; startedAt = null; } };
}
