import { motionTimeline, normalizeMotion } from "./presentation-motion.mjs";

export function selectionMotionTarget(batch) {
  const fields = batch.targets.map(({ kind, id }) => {
    if (kind === "shape") return `shape.${id}`;
    if (kind === "textBox") return `textbox.${id}.text`;
    return "info.media";
  });
  return { slideId: batch.targets[0].slideId, field: fields[0], fields, batch };
}

// Playback uses ordinary "with previous" steps. Only a shared group ID
// links their editor controls, leaving hand-authored simultaneous steps alone.
export function motionBuilds(styles) {
  const rows = [];
  for (const step of motionTimeline(styles)) {
    const last = rows.at(-1);
    if (step.groupId && last?.groupId === step.groupId && step.trigger === "with" && !step.delay &&
        last.effect === step.effect && last.duration === step.duration && last.x === step.x && last.y === step.y) {
      (last.followers ??= []).push(step);
    } else rows.push(step);
  }
  return rows;
}

export function stylesForBuilds(rows, styles) {
  const next = Object.fromEntries(Object.entries(styles).map(([field, style]) => [field, { ...style, motion: [] }]));
  let order = 0;
  for (const { followers = [], ...step } of rows) {
    next[step.field].motion.push({ ...step, order: ++order });
    for (const follower of followers) {
      next[follower.field].motion.push({ ...follower, duration: step.duration, order: ++order });
    }
  }
  return next;
}

export function motionLimit(styles, fields, rangeCount = 0) {
  const perObject = rangeCount || 1;
  if (fields.some(field => normalizeMotion(styles[field]?.motion).length + perObject > 24)) {
    return "Maximum 24 steps per object.";
  }
  return motionTimeline(styles).length + fields.length * perObject > 999 ? "Maximum 999 steps per slide." : "";
}

export function appendMotion(styles, fields, effect, duration, point = {}, { ranges = [], delivery = "together" } = {}) {
  if (motionLimit(styles, fields, ranges.length)) return null;
  const timeline = motionTimeline(styles);
  let order = timeline.at(-1)?.order || 0;
  // Compact sparse orders only when necessary to avoid colliding at the saved limit.
  if (order + fields.length * (ranges.length || 1) > 999) {
    styles = stylesForBuilds(timeline, styles);
    order = timeline.length;
  }
  const next = { ...styles };
  // Independent click steps need no extra playback state. Field order is the user's selection order.
  const together = fields.length > 1 && delivery === "together";
  const groupId = together ? globalThis.crypto?.randomUUID?.() || String(Date.now()) : null;
  fields.forEach((field, index) => {
    const motion = normalizeMotion(styles[field]?.motion);
    if (ranges.length) {
      for (const range of ranges) motion.push({ effect, duration, order: ++order, range });
    } else {
      motion.push({ effect, duration, order: ++order, ...point, ...(groupId && { groupId }),
        ...(groupId && index && { trigger: "with" }) });
    }
    next[field] = { ...styles[field], motion };
  });
  return next;
}
