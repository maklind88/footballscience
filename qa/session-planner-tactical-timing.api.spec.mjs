import { expect, test } from "@playwright/test";
import { createSessionPlannerTacticalHelpers } from "../src/modules/session-planner/session-planner-tactical-helpers.mjs";
import { createSessionPlannerTacticalFramesController } from "../src/modules/session-planner/session-planner-tactical-frames-controller.mjs";
import { getTacticalPlaybackPosition } from "../src/modules/session-planner/session-planner-tactical-playback-controller.mjs";
import { createTacticalTimeline, normalizeTacticalTiming, tacticalMotionKeyframes } from "../src/modules/session-planner/session-planner-tactical-timing.mjs";
import { compactTacticalBlock } from "../src/modules/session-planner/session-tactical-storage.mjs";

const helpers = createSessionPlannerTacticalHelpers();
const pass = { ballId: "one", passId: "pass1", fromId: "A", toId: "B", releaseMs: 200, arrivalMs: 600 };
const shot = { ballId: "two", fromId: "C", releaseMs: 400, arrivalMs: 800 };
const timing = { nextFrameId: "end", durationMs: 800, flights: [pass, shot] };
const marker = (id, type, x, y) => ({ id, type, x, y });

function drill() {
  return helpers.normalizeTacticalFrames([
    { id: "start", timing, elements: [
      marker("A", "blue-player", 10, 20), marker("B", "blue-player", 50, 30),
      marker("C", "red-player", 60, 70), marker("one", "ball", 12, 20), marker("two", "ball", 62, 70),
    ] },
    { id: "end", elements: [
      marker("A", "blue-player", 18, 24), marker("B", "blue-player", 58, 38),
      marker("C", "red-player", 68, 66), marker("one", "ball", 56, 38), marker("two", "ball", 92, 50),
    ] },
  ]);
}

function motion(frames, id) {
  const [from, to] = frames.map(frame => new Map(frame.elements.map(item => [item.id, item])));
  return tacticalMotionKeyframes(from.get(id), to.get(id), createTacticalTimeline(frames).segments[0], from, to);
}

test("seeking uses elapsed time across mixed durations and clamps at both ends", () => {
  const frames = [...drill(), { id: "third", timing: { nextFrameId: "last", durationMs: 300 } }, { id: "last" }];
  const timeline = createTacticalTimeline(frames);
  expect(timeline.duration).toBe(2600);
  const seek = ms => getTacticalPlaybackPosition(frames, ms, timeline);
  expect(seek(-1)).toMatchObject({ index: 0, progress: 0, time: 0 });
  expect(seek(800)).toMatchObject({ index: 1, nextIndex: 2, progress: 0 });
  expect(seek(1550)).toMatchObject({ index: 1, progress: 0.5 });
  expect(seek(2450)).toMatchObject({ index: 2, progress: 0.5 });
  expect(seek(2700)).toMatchObject({ index: 3, nextIndex: 3, progress: 0, time: 2600 });
  expect(seek(400)).toEqual(getTacticalPlaybackPosition(frames, 400));
  expect(seek(400)).toMatchObject({ index: 0, progress: 0.5 });
});

test("a pass follows both moving feet outside its flight while a second ball shoots independently", () => {
  const frames = drill();
  const before = structuredClone(frames);
  expect(motion(frames, "one")).toEqual([
    { left: "12%", top: "20%", offset: 0 }, { left: "14%", top: "21%", offset: 0.25 },
    { left: "54%", top: "36%", offset: 0.75 }, { left: "56%", top: "38%", offset: 1 },
  ]);
  expect(motion(frames, "two")).toEqual([
    { left: "62%", top: "70%", offset: 0 }, { left: "66%", top: "68%", offset: 0.5 },
    { left: "92%", top: "50%", offset: 1 },
  ]);
  expect(motion(frames, "A")).toHaveLength(2);
  expect(frames).toEqual(before);
});

test("a simultaneous carry keeps the same offset and speed as its player", () => {
  const frames = drill();
  frames[0].timing.flights = [pass];
  Object.assign(frames[1].elements.find(item => item.id === "two"), { x: 70, y: 66 });
  const player = motion(frames, "C");
  expect(motion(frames, "two")).toEqual(player.map(point => ({ ...point, left: (parseFloat(point.left) + 2) + "%" })));
  expect(motion(frames, "one")).toHaveLength(4);
});

test("malformed durations revert to legacy timing and invalid flights cannot mask a valid one", () => {
  for (const durationMs of [0, 99, 60001, 800.5, "800", NaN]) {
    const frame = helpers.cloneTacticalFrame({ id: "start", timing: { ...timing, durationMs } });
    expect(frame).not.toHaveProperty("timing");
    expect(createTacticalTimeline([frame, { id: "end" }]).duration).toBe(1500);
  }
  expect(normalizeTacticalTiming({ ...timing, flights: [
    null, { ...pass, releaseMs: -1 }, { ...pass, arrivalMs: 801 }, { ...pass, releaseMs: 600 },
    { ...pass, fromId: "" }, { ...pass, toId: "" }, pass, { ...pass, arrivalMs: 700 }, shot,
  ] })).toEqual(timing);
});

test("removing a receiver during editing falls back to a direct path only for that ball", () => {
  const frames = drill();
  frames[1].elements = frames[1].elements.filter(item => item.id !== "B");
  expect(motion(frames, "one")).toEqual([
    { left: "12%", top: "20%", offset: 0 }, { left: "56%", top: "38%", offset: 1 },
  ]);
  expect(motion(frames, "two")).toHaveLength(3);
});

test("editing and reloading preserve timing, but an inserted frame cannot inherit the old pass", async () => {
  const source = { id: "block", tacticalFrames: drill(), tacticalActiveFrameId: "start", tacticalPitchMode: "full" };
  const editor = createSessionPlannerTacticalFramesController({
    getBlock: () => source, getKey: () => source.id, canEdit: () => true, confirmDelete: async () => true,
    cloneElement: helpers.cloneTacticalElement, cloneFrame: helpers.cloneTacticalFrame,
    normalizeFrames: helpers.normalizeTacticalFrames, markFields() {}, writeState() {}, clearInteraction() {}, render() {},
  });
  editor.getEditorBlock().tacticalElements.find(item => item.id === "A").x = 14;
  expect(editor.persist()).toBe(true);
  const stored = JSON.parse(JSON.stringify(compactTacticalBlock(source)));
  const reloaded = helpers.normalizeTacticalFrames(stored.tacticalFrames);
  expect(reloaded[0].timing).toEqual(timing);
  expect(motion(reloaded, "one")[1].left).toBe("13%");
  expect(editor.next()).toBe(true);
  const inserted = createTacticalTimeline(source.tacticalFrames);
  expect(inserted.duration).toBe(3000);
  expect(inserted.segments[0].flights).toBeUndefined();
  expect(await editor.remove()).toBe(true);
  expect(createTacticalTimeline(source.tacticalFrames).duration).toBe(800);
});
