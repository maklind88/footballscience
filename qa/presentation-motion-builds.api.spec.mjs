import { expect, test } from "@playwright/test";
import { appendMotion, motionBuilds, motionLimit, selectionMotionTarget, stylesForBuilds } from "../src/modules/presentation-mode/presentation-motion-builds.mjs";
import { motionTimeline, normalizeMotion } from "../src/modules/presentation-mode/presentation-motion.mjs";
import { motionGroups } from "../src/modules/presentation-mode/presentation-motion-timing.mjs";

const fields = ["textbox.name.text", "shape.dot", "info.media"];

test("each group effect has one editable row and one playback click, even when repeated", () => {
  const batch = { targets: [
    { slideId: "board", kind: "textBox", id: "name" },
    { slideId: "board", kind: "shape", id: "dot" },
    { slideId: "board", kind: "media", id: "photo" },
  ] };
  expect(selectionMotionTarget(batch).fields).toEqual(fields);
  const first = appendMotion({}, fields, "fade-in", 500);
  const second = appendMotion(first, fields, "fade-in", 500);
  const rows = motionBuilds(second);
  expect(rows).toHaveLength(2);
  expect(rows[0].groupId).toBeTruthy();
  expect(rows[1].groupId).not.toBe(rows[0].groupId);
  expect(normalizeMotion(second["info.media"].motion).map(step => step.groupId)).toEqual(rows.map(row => row.groupId));
  expect(motionGroups(motionTimeline(second))).toEqual([
    { start: 0, end: 3, automatic: false, offsets: [0, 0, 0] },
    { start: 3, end: 6, automatic: false, offsets: [0, 0, 0] },
  ]);
});

test("reordering and retiming a group preserves independent simultaneous steps and text ranges", () => {
  const point = { x: 11, y: -5 };
  const original = appendMotion({}, fields, "move", 300, point);
  original.a = { motion: [{ effect: "move", order: 4, duration: 300, ...point }] };
  original.b = { motion: [{ effect: "move", order: 5, duration: 300, trigger: "with", ...point }] };
  original.c = { motion: [{ effect: "fade-in", order: 6, range: { start: 2, end: 8 } }] };
  const rows = motionBuilds(original);
  expect(rows.map(row => row.field)).toEqual([fields[0], "a", "b", "c"]);
  const [group] = rows.splice(0, 1);
  rows.splice(2, 0, { ...group, duration: 1250, trigger: "after", delay: 200 });
  const saved = stylesForBuilds(rows, original);
  const timeline = motionTimeline(saved);
  expect(timeline.map(step => step.field)).toEqual(["a", "b", ...fields, "c"]);
  expect(timeline.slice(2, 5).map(step => [step.duration, step.x, step.y])).toEqual(fields.map(() => [1250, 11, -5]));
  expect(motionGroups(timeline)[0].offsets).toEqual([0, 0, 500, 500, 500]);
  expect(motionBuilds(saved).map(row => row.field)).toEqual(["a", "b", fields[0], "c"]);
  expect(timeline.at(-1).range).toEqual({ start: 2, end: 8 });
});

test("one per click creates independent moves after an existing group, in selection order", () => {
  const before = appendMotion({}, fields, "fade-in", 500);
  const order = [fields[2], fields[0], fields[1]];
  const point = { x: 11, y: -5 };
  const after = appendMotion(before, order, "move", 800, point, { delivery: "sequence" });
  const rows = motionBuilds(after);
  expect(rows.slice(1).map(step => step.field)).toEqual(order);
  for (const step of rows.slice(1)) {
    expect(step).toMatchObject({ effect: "move", duration: 800, ...point });
    expect(step.groupId).toBeUndefined();
  }
  expect(motionGroups(motionTimeline(after)).map(group => group.offsets)).toEqual([[0, 0, 0], [0], [0], [0]]);
  expect(motionBuilds(before)).toHaveLength(1);
});

test("one full member blocks the entire group without changing any object", () => {
  const styles = { "shape.dot": { motion: Array.from({ length: 23 }, () => ({ effect: "zoom-in" })) } };
  const full = appendMotion(styles, fields, "fade-out", 800);
  const before = structuredClone(full);
  expect(full["shape.dot"].motion).toHaveLength(24);
  expect(motionLimit(full, fields)).toContain("24");
  expect(appendMotion(full, fields, "fade-in", 500)).toBeNull();
  expect(full).toEqual(before);
});

test("sparse order 999 compacts before a new group and keeps the previous click intact", () => {
  const existing = { z: { motion: [{ effect: "fade-out", order: 999 }] } };
  const next = appendMotion(existing, fields, "slide-in", 700);
  const timeline = motionTimeline(next);
  expect(timeline.map(step => step.field)).toEqual(["z", ...fields]);
  expect(timeline.map(step => step.order)).toEqual([1, 2, 3, 4]);
  expect(motionGroups(timeline).map(group => group.offsets)).toEqual([[0], [0, 0, 0]]);
  expect(existing.z.motion[0].order).toBe(999);
});
