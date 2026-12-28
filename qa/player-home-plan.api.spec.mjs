import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { projectPlayerSharingWrite } from "../src/modules/session-planner/session-player-sharing.mjs";

const { readPlayerHomePlans, projectPrivatePlan } = createRequire(import.meta.url)("../api/_lib/player-home-plan.js");
const week = "2026-12-07";
const date = "2026-12-13";
const training = { id: "training-1", type: "training", date, time: "10:00", title: "Team training" };
const match = { id: "match-1", type: "match", date: "2026-12-15", title: "Match" };
const plannerKey = "football-session-planner-v3";
const dayKey = "football-periodization-v2";
const principle = "Break pressure with control to progress play";
const player = {
  id: "private-player-id", type: "blue-player", x: 20, y: 30, playerNumber: "9", label: "private-name",
  playerIdentity: { squadPlayerId: "private", name: "private", photoUrl: "private" }, playerDisplay: "photo",
};
const exercise = { id: "block-1", title: "Pressing", minutes: "12", intensity: 4, pitchSize: "30m x 24m" };
const session = { date, shareWithPlayers: true, sharedActivityId: training.id, playerPlanFieldsVersion: 2, blocks: [exercise] };
const emptyBlock = { subPhases: [], objective: "", why: "", organization: "", material: "" };

function fixture({ activities = [training], sessions = { [date]: session }, days = {}, override, start = week } = {}) {
  const calls = [];
  const states = { [plannerKey]: { sessions }, [dayKey]: { days } };
  const readRecord = async key => {
    calls.push(key);
    const entry = { key, organizationId: "global", removed: false, value: JSON.stringify(states[key]) };
    return override?.(key, entry) ?? { ok: true, entry };
  };
  return { calls, run: (goalkeeper = false) => readPlayerHomePlans({ week: start, activities, goalkeeper }, { readRecord }) };
}

test("published session uses real blocks in order and only approved periodization and exercise fields", async () => {
  const blocks = [
    { id: "warm-up", title: "Activation", minutes: 10, intensity: 2, pitchSize: "20m x 20m", objective: "Prepare" },
    { ...exercise, phase: "Out of Possession, In Possession", subPhase: "Block Defending / High Press",
      objective: "  Close space  ", why: " Win the ball back\n", organization: "  Two teams\nRotate  ", material: "  4 cones  ",
      tacticalFrames: [{ id: "private-frame", elements: [player] }], tacticalElements: [player],
      principles: "Protect the goal\nprivate-coaching-point", notes: "private-note",
      postSessionNotes: "private-post", visualImage: "private-image", playerBoardCustomPeople: ["private-player"] },
    { id: "block-2", title: "New Exercise", objective: "private-placeholder" },
    { id: "block-3", title: "private-drill", visibility: "staff", why: "private-reason" },
    { id: "block-4", title: "Hidden", private: true, material: "private-equipment" },
    { id: "game", title: "Game Form", pitchSize: "Half pitch", principles: "private-tactics" },
  ];
  const days = { [date]: {
    pitchSize: "SSG", physicalLoad: "Hard", matchPhases: ["In Possession", "private-phase", "In Possession"],
    subPhases: "Build Up|Build with GK", teamPrinciples: [principle, "private-principle"],
    nutritionPlan: "private-diet", block1: "private-ad-hoc-plan", sessionNotes: "private",
  } };
  const sessions = { [date]: { ...session, blocks, theme: "private-theme", goalkeeperPlan: "private-gk" } };
  const { run, calls } = fixture({ activities: [match, training, { ...training, id: "lift", title: "Lift" }], sessions, days });
  const plans = await run();
  expect(calls).toEqual([plannerKey, dayKey]);
  expect([...plans.keys()]).toEqual([training.id]);
  expect(plans.get(training.id)).toStrictEqual({
    physicalLoad: "Hard", pitchSize: "SSG", subPhases: ["Build Up", "Build with GK"],
    blocks: [
      { ...emptyBlock, objective: "Prepare" },
      { subPhases: ["Block Defending", "High Press"], objective: "Close space", why: "Win the ball back",
        organization: "Two teams\nRotate", material: "4 cones" },
      emptyBlock,
    ],
  });
});

test("existing shares keep only previously authorized fields until explicit consent for exercise text", async () => {
  const blocks = [{ ...exercise, subPhase: "High Press", objective: "private-objective", why: "private-why",
    organization: "private-organization", material: "private-material", tacticalElements: [player] }];
  const days = { [date]: { physicalLoad: "Hard", pitchSize: "SSG", subPhases: ["Build Up"] } };
  for (const playerPlanFieldsVersion of [undefined, null, 1, "2", true, "3", 4]) {
    const sessions = { [date]: { ...session, playerPlanFieldsVersion, blocks } };
    const plans = await fixture({ sessions, days }).run();
    expect(plans.get(training.id)).toStrictEqual({
      physicalLoad: "Hard", pitchSize: "SSG", subPhases: ["Build Up"],
      blocks: [{ ...emptyBlock, subPhases: ["High Press"] }],
    });
  }
});

test("malformed exercise fields cannot expose nested content or unknown periodization values", async () => {
  const blocks = [{ ...exercise, subPhase: "private-topic", objective: { value: "private-objective" },
    why: ["private-why"], organization: "private\u0000organization", material: 123 }];
  const days = { [date]: { physicalLoad: "private-load", pitchSize: "private-pitch", subPhases: ["private-topic"] } };
  const plans = await fixture({ sessions: { [date]: { ...session, blocks } }, days }).run();
  expect(plans.get(training.id)).toStrictEqual({
    physicalLoad: "", pitchSize: "", subPhases: [], blocks: [emptyBlock],
  });
});

test("test flags in Team records cannot opt a real session into the private drawing projection", async () => {
  const blocks = [{ ...exercise, test: true, tacticalElements: [player] }];
  const sessions = { [date]: { ...session, test: true, blocks } };
  const plans = await fixture({ activities: [{ ...training, test: true }], sessions }).run();
  expect(plans.get(training.id)).toStrictEqual({
    physicalLoad: "", pitchSize: "", subPhases: [], blocks: [emptyBlock],
  });
});

test("cannot attach a plan to an ambiguous, non-team, off, deleted, foreign or out-of-week event", async () => {
  const variants = [
    [training, { ...training, id: "second" }], [training, { ...training, date: week }],
    [training, { ...training, date: week, hidden: true }],
    [training, { date, type: "off" }], [match], [],
    ...[{ title: "Gym" }, { title: "Lift" }, { title: "IDP" }, { date: "2026-12-14" }, { type: "travel" },
      { status: "postponed" }, { private: true }, { visibility: "staff" }, { deletedAt: "yesterday" },
      { staffOnly: true }, { playerId: "other" }, { playerIds: ["other"] }, { externalId: "other" },
      { teamId: "other" }, { organizationId: "other" }, { id: "" }].map(change => [{ ...training, ...change }]),
  ];
  for (const activities of variants) {
    const { run, calls } = fixture({ activities });
    expect((await run()).size).toBe(0);
    expect(calls).toEqual([]);
  }
  for (const start of ["2026-12-08", "2026-12-32", "", null]) {
    const { run, calls } = fixture({ start });
    expect((await run()).size).toBe(0);
    expect(calls).toEqual([]);
  }
});

test("no implicit or stale consent and no unnecessary periodization reads", async () => {
  for (const change of [
    { date: week }, { date: undefined }, { shareWithPlayers: undefined }, { shareWithPlayers: 1 },
    { shareWithPlayers: false }, { sharedActivityId: "old" }, { sharedActivityId: undefined },
    { status: "cancelled" }, { teamId: "other" }, { visibleToPlayers: false }, { blocks: {} }, { blocks: [] },
    { blocks: [{ title: "New Warm Up" }] }, { blocks: Array(41).fill(exercise) }, { blocks: [{ ...exercise, private: true }] },
  ]) {
    const { run, calls } = fixture({ sessions: { [date]: { ...session, ...change } } });
    expect((await run()).size).toBe(0);
    expect(calls).toEqual([plannerKey]);
  }
});

test("the same Staff session appears on sharing and is withdrawn on revocation without a new schedule", async () => {
  const blocks = [{ ...exercise, objective: "Press together" }];
  const saved = { selectedDate: date, sessions: { [date]: { id: "session", date, blocks } } };
  const published = projectPlayerSharingWrite(saved, saved, { date, activityId: training.id });
  const withdrawn = projectPlayerSharingWrite(published, published, { date, activityId: null });
  const records = [saved, published, withdrawn];
  const { run } = fixture({ override(key, entry) {
    if (key === plannerKey) return { ok: true, entry: { ...entry, value: JSON.stringify(records.shift()) } };
  } });
  expect((await run()).size).toBe(0);
  expect((await run()).get(training.id).blocks[0]).toStrictEqual({ ...emptyBlock, objective: "Press together" });
  expect((await run()).size).toBe(0);
  expect(records).toEqual([]);
});

test("fail closed on either invalid snapshot without exposing private diagnostics", async () => {
  for (const key of [plannerKey, dayKey]) {
    for (const change of [
      () => { throw new Error("private"); }, () => ({ ok: false }), () => ({ ok: true, entry: null }),
      ...[{ key: "foreign" }, { organizationId: "other" }, { removed: true }, { value: "{broken" },
        { value: '{"sessions":[],"days":[]}' }, { value: '{"sessions":{},"days":{},"teamId":"other"}' }]
        .map(fields => entry => ({ ok: true, entry: { ...entry, ...fields } })),
    ]) {
      const { run } = fixture({ override: (name, entry) => name === key ? change(entry) : undefined });
      expect((await run()).size).toBe(0);
    }
  }
  for (const day of [null, { date: week }, { private: true }, { daySchedule: "Off" }, { physicalLoad: "Off" }]) {
    expect((await fixture({ days: { [date]: day } }).run()).size).toBe(0);
  }
});

test("manual and inferred match days are omitted and unsaved load and pitch remain blank", async () => {
  const days = { [date]: { matchDay: "Match Day +1", fieldUpdatedAt: { matchDay: "2026-12-01T12:00:00Z" } } };
  const manual = await fixture({ activities: [training, match], days }).run();
  expect(manual.get(training.id)).not.toHaveProperty("matchDay");
  const implicit = await fixture({ activities: [training, { ...match, private: true },
    { ...match, id: "cancelled", status: "cancelled" }, { ...match, id: "other", teamId: "other" }] }).run();
  expect(implicit.get(training.id)).toStrictEqual({ physicalLoad: "", pitchSize: "", subPhases: [], blocks: [emptyBlock] });
});

test("one snapshot pair for the week, with independent consent and no sharing across dates", async () => {
  const monday = { ...training, date: week, id: "monday" };
  const next = { ...training, date: "2026-12-14", id: "next" };
  const sessions = Object.fromEntries([training, monday, next].map(event => [
    event.date, { ...session, date: event.date, sharedActivityId: event.id, blocks: [{ ...exercise, objective: event.date }] },
  ]));
  const { run, calls } = fixture({ activities: [monday, training, next], sessions });
  const plans = await run();
  expect([...plans.keys()]).toEqual([monday.id, training.id]);
  expect(plans.get(monday.id).blocks[0].objective).toBe(week);
  expect(plans.get(training.id).blocks[0].objective).toBe(date);
  expect(calls).toEqual([plannerKey, dayKey]);
});

// Only the private test training can include a diagram. The Team plan has no drawing fields.
async function withDiagram(changes) {
  const blocks = [{ ...exercise, ...changes }];
  const plan = await projectPrivatePlan({ event: { ...training, test: true }, session: { ...session, blocks }, day: { date } });
  return plan.blocks[0];
}

test("the private test plan retains staff participation thresholds when omitting hidden blocks", async () => {
  const blocks = [
    { id: "block-4", label: "Game", title: "Finishing", participationMin: 10 },
    { id: "warm-up", title: "Activation" },
    { id: "other", title: "Private", visibility: "staff" },
    { id: "game", title: "Possession" },
  ];
  const plan = await projectPrivatePlan({ event: { ...training, test: true }, session: { ...session, blocks }, day: { date } });
  expect(plan.blocks.map(b => [b.label, b.participationMin])).toEqual([
    ["Game", 100], ["Warm Up", 10], ["Game", 75],
  ]);
  expect(JSON.stringify(plan.blocks)).not.toContain("Private");
});

test("real tactical frame order and geometry survive, private references, labels and text do not", async () => {
  const block = await withDiagram({
    tacticalPitchMode: "full-wide", tacticalActiveFrameId: "private-last", tacticalElements: [{ ...player, y: 94 }],
    tacticalFrames: [
      { id: "private-first", label: "private-tactics", elements: [player, { type: "text", label: "private", x: 1, y: 1 }] },
      { id: "private-last", label: "private-staff", elements: [{ ...player, y: 53 }, {
        type: "run", x: 20, y: 30, x2: 20, y2: 53, label: "private-name", playerNumber: "private",
      }] },
    ],
  });
  expect(block.board).toMatchObject({
    pitchMode: "full-wide", activeFrameId: "frame-1",
    frames: [
      { id: "frame-1", label: "Frame 1", elements: [{ type: "blue-player", id: "element-1", x: 20, y: 30, playerNumber: "9" }] },
      { id: "frame-2", elements: [{ id: "element-1", y: 53 }, { type: "run", x2: 20, y2: 53, playerNumber: null }] },
    ],
  });
  expect(JSON.stringify(block)).not.toContain("private");
  const single = await withDiagram({
    tacticalPitchMode: "half", tacticalActiveFrameId: "active",
    tacticalFrames: [{ id: "active", elements: [player] }], tacticalElements: [{ ...player, y: 61 }],
  });
  expect(single.board).toMatchObject({ pitchMode: "attacking-half", frames: [{ elements: [{ y: 61 }] }] });
});

test("no invented, partially truncated or private diagram, no free-text size, no invalid ratings", async () => {
  for (const diagram of [
    { diagram: "build-up", visualImage: "private", notes: [player] },
    { tacticalElements: [{ type: "text", x: 4, y: 5, label: "private" }] },
    { tacticalElements: [player, { ...player, private: true }] },
    { tacticalElements: [player, { type: "unknown" }] },
    { tacticalElements: Array(251).fill(player) },
    { tacticalFrames: Array(9).fill({ elements: [player] }) },
    { tacticalFrames: [{ elements: [player], visibility: "private" }] },
    { tacticalFrames: [{ elements: null, visibility: "private" }], tacticalElements: [player] },
    { tacticalElements: Array(220).fill({ type: "freehand", x: 1, y: 2, points: Array(180).fill({ x: 10, y: 20 }) }) },
  ]) {
    const block = await withDiagram({ ...diagram, pitchSize: "private", minutes: true, intensity: 6 });
    expect(block).toMatchObject({ pitchSize: "", minutes: null, intensity: null });
    expect(block).not.toHaveProperty("board");
  }
});

test("shared drawings preserve only approved curve and equipment variants across saved frames", async () => {
  const { compactTacticalBlock } = await import("../src/modules/session-planner/session-tactical-storage.mjs");
  const { tacticalStrokePreset } = await import("../src/modules/session-planner/session-planner-tactical-strokes.mjs");
  const { tacticalEquipmentPreset } = await import("../src/modules/session-planner/session-planner-tactical-agility.mjs");
  const curve = { x: 23, y: 54, x2: 56, y2: 35, controlX: 35, controlY: 11, lineWidth: .5 };
  const first = [
    { ...curve, ...tacticalStrokePreset("lofted"), id: "private-1", color: "#2563eb", lineStyle: "dashed" },
    { ...curve, ...tacticalStrokePreset("cross"), id: "private-2", color: "#4930b7", lineStyle: "solid" },
    { ...tacticalEquipmentPreset("hurdle"), x: 45, y: 62, id: "private-3", rotation: 70, color: "#f97316" },
    { ...tacticalEquipmentPreset("ladder"), x: 65, y: 70, id: "private-4", rotation: 315, color: "#ffbd25" },
  ];
  const block = await withDiagram(compactTacticalBlock({ tacticalPitchMode: "attacking-half", tacticalFrames: [
    { elements: [first[0], { type: "text", label: "private", x: 1, y: 2 }, ...first.slice(1)] },
    { elements: [
      { ...first[3], rotation: 15, color: "#10b981" },
      { ...first[0], lineStyle: "solid", controlY: 38, color: "#111827" },
      { ...first[1], color: "#1080ef", lineStyle: "dotted", lineWidth: 2.25 },
    ] },
  ] }));
  const [a, b] = block.board.frames;
  expect(a.elements.map(item => item.preset)).toEqual(["lofted", "cross", "hurdle", "ladder"]);
  expect(a.elements.map(item => item.label)).toEqual(["", "", "", ""]);
  expect(a.elements).toMatchObject(first.map(({ id, label, ...geometry }) => geometry));
  expect(b.elements).toMatchObject([
    { id: a.elements[3].id, preset: "ladder", rotation: 15, color: "#10b981" },
    { id: a.elements[0].id, preset: "lofted", lineStyle: "solid", controlY: 38, color: "#111827" },
    { id: a.elements[1].id, preset: "cross", lineStyle: "dotted", lineWidth: 2.25, color: "#1080ef" },
  ]);
  expect(JSON.stringify(block)).not.toContain("private");
});

test("unknown, forged and mistyped drawing presets cannot publish labels or change regular shapes", async () => {
  const tacticalElements = [
    ["gate", "Cross"], ["curve", "Hurdle"], ["gate", "Agility ladder private"],
    ["curve", "Lofted pass "], ["curve", ["Cross"]], ["gate", "private"], ["arrow", "Shot arrow"],
    ["blue-player", "Agility ladder"], ["curve", ""], ["gate", ""],
  ].map(([type, label]) => ({ type, label, x: 20, y: 50, preset: "cross", playerNumber: "private" }));
  const { board } = await withDiagram({ tacticalElements });
  expect(board.frames[0].elements).toHaveLength(tacticalElements.length);
  for (const element of board.frames[0].elements) {
    expect(element).not.toHaveProperty("preset");
    expect(element.label).toBe("");
  }
  expect(JSON.stringify(board)).not.toContain("private");
  const denied = await withDiagram({ tacticalElements: [{ type: "gate", x: 20, y: 50, label: "Hurdle", staffOnly: true }] });
  expect(denied).not.toHaveProperty("board");
});

test("only a current shared session exposes its allowed GK fields to verified keepers", async () => {
  const drill = {
    id: "private-id", title: "private title", minutes: 12, setup: "  Start centrally ", equipment: "Mini goals",
    subPhase: ["1v1: Block/Spread/Smother", "private", "Crossing"], objective: "Close the angle", why: "Deny space",
    diagram: { private: true }, coachingPoints: "private", possessionFocus: ["Playing Through"], phase: ["Defending the Goal"],
  };
  const goalkeeperPlan = { postSessionNotes: "private", principles: "private", blocks: [
    { ...drill, private: true }, { ...drill, draft: true }, { ...drill, title: "New GK exercise" },
    drill, { title: "Second task", setup: "Reposition", objective: {}, why: ["private"], equipment: "private\u0000" },
  ] };
  const run = (extra = {}, keeper = true) => fixture({ sessions: {
    [date]: { ...session, playerPlanFieldsVersion: 3, goalkeeperPlan, ...extra },
  } }).run(keeper).then(plans => plans.get(training.id));
  const team = await run({}, false);
  expect(team).not.toHaveProperty("goalkeeperBlocks");
  expect(await run()).toStrictEqual({ ...team, goalkeeperBlocks: [
    { subPhases: ["1v1: Block/Spread/Smother", "Crossing"], objective: "Close the angle", why: "Deny space",
      organization: "Start centrally", material: "Mini goals" },
    { ...emptyBlock, organization: "Reposition" },
  ] });
  expect(await run({}, "true")).toStrictEqual(team);
  for (const value of [null, { blocks: [] }, { ...goalkeeperPlan, staffOnly: true }, { ...goalkeeperPlan, teamId: "other" },
    { blocks: Array(41).fill(drill) }, { blocks: [{ title: "Empty" }] }]) {
    expect(await run({ goalkeeperPlan: value })).toStrictEqual(team);
  }
  for (const version of [undefined, 2, "3", 4]) expect(await run({ playerPlanFieldsVersion: version })).toStrictEqual(team);
  for (const extra of [{ sharedActivityId: "other" }, { shareWithPlayers: false }, { date: "2027-01-01" }]) {
    expect(await run(extra)).toBeUndefined();
  }
});
