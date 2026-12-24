import { expect, test } from "@playwright/test";
import {
  goalkeeperPlanLimits, isGoalkeeperOnlyDateShell, isValidGoalkeeperPlan, normalizeGoalkeeperPlan, projectGoalkeeperPlanWrite,
  restoreSessionWithGoalkeeperPlan,
} from "../src/modules/session-planner/session-goalkeeper-plan.mjs";
import { createSessionPlannerRuntimeStateService } from "../src/modules/session-planner/session-planner-runtime-state-service.mjs";
import { createSessionPlannerStateMergeHelpers } from "../src/modules/session-planner/session-planner-state-merge-helpers.mjs";
import { applySessionDateChange, createSessionDateChanges } from "../src/modules/session-planner/session-save-protocol.mjs";

const date = "2026-12-01";
const otherDate = "2026-12-02";
const drill = (id = "gk-first", fields = {}) => ({ id, title: "High catches", minutes: 10, setup: "Two stations", equipment: "Balls", ...fields });
const plan = (blocks = [drill()], joinBlockId = "team-1") => ({ blocks, joinBlockId });
const teamSession = { date, title: "Team training", blocks: [{ id: "team-1", title: "Possession", minutes: 25 }] };
const withTeam = (fields = {}) => ({ selectedDate: date, sessions: { [date]: { ...teamSession, ...fields } } });
const operation = (before, after) => createSessionDateChanges(before, after, () => "keeper-test")[0];
const merge = (before, after, current) => applySessionDateChange(current, operation(before, after));

test("GK plan normalization bounds older values without adding absent plans", () => {
  expect(normalizeGoalkeeperPlan()).toEqual({ blocks: [], joinBlockId: "" });
  const sanitized = normalizeGoalkeeperPlan({
    joinBlockId: "team-1",
    blocks: [drill(), drill(), drill("gk-other", { minutes: "999", title: "a".repeat(200) }), null],
  });
  expect(sanitized.blocks).toHaveLength(2);
  expect(sanitized.blocks[1].minutes).toBe(goalkeeperPlanLimits.minutes);
  expect(sanitized.blocks[1].title).toHaveLength(goalkeeperPlanLimits.title);
  expect(isValidGoalkeeperPlan(sanitized)).toBe(true);
  expect(isValidGoalkeeperPlan(plan([drill(), drill()]))).toBe(false);
  expect(isValidGoalkeeperPlan(plan([drill("gk-bad", { minutes: 12.5 })]))).toBe(false);
});

test("GK objective is an optional bounded field on each drill", () => {
  expect(normalizeGoalkeeperPlan(plan()).blocks[0]).not.toHaveProperty("objective");
  const longObjective = "x".repeat(goalkeeperPlanLimits.text + 1);
  const oversized = plan([drill("gk-first", { objective: longObjective })]);
  expect(isValidGoalkeeperPlan(oversized)).toBe(false);
  expect(isValidGoalkeeperPlan(plan([drill("gk-first", { objective: 42 })]))).toBe(false);
  expect(isValidGoalkeeperPlan(plan([drill("gk-first", { objective: "", unknown: "" })]))).toBe(false);
  const normalized = normalizeGoalkeeperPlan(oversized);
  expect(normalized.blocks[0].objective).toHaveLength(goalkeeperPlanLimits.text);
  expect(isValidGoalkeeperPlan(normalized)).toBe(true);
});

test("GK drills allow multiple distinct topics and bounded text independently of session focus", () => {
  const fields = {
    phase: ["Defending the Space", "Defending the Goal"], subPhase: ["Recoveries", "1v1: Block/Spread/Smother"],
    possessionFocus: ["Playing Through", "Playing Around"], why: "React to the rebound", coachingPoints: "Set early",
  };
  const saved = {
    ...plan([drill("gk-first", fields), drill("gk-other")]),
    phase: "Defending the Area", possessionFocus: "Playing Over", principles: "Read play",
  };
  expect(isValidGoalkeeperPlan(saved)).toBe(true);
  const copy = normalizeGoalkeeperPlan(saved);
  expect(copy).toEqual(saved);
  copy.blocks[0].phase.pop();
  expect(fields.phase).toHaveLength(2);

  const oversized = "x".repeat(goalkeeperPlanLimits.text + 1);
  for (const invalid of [
    { phase: "Defending the Area" }, { phase: ["Crossing"] }, { subPhase: ["Unknown"] },
    { subPhase: ["Crossing", "Crossing"] }, { phase: [null] }, { subPhase: {} },
    { why: 1 }, { coachingPoints: [] }, { why: oversized }, { coachingPoints: oversized },
    { possessionFocus: "Playing Over" }, { possessionFocus: ["Crossing"] },
    { possessionFocus: ["Playing Over", "Playing Over"] }, { possessionFocus: [null] },
    { principles: "Session only" }, { postSessionNotes: "Private" },
  ]) expect(isValidGoalkeeperPlan(plan([drill("gk", invalid)]))).toBe(false);
  const normalized = normalizeGoalkeeperPlan(plan([drill("gk", {
    phase: "Defending the Area", subPhase: ["Crossing", "Crossing", "Ignore"], why: oversized, coachingPoints: oversized,
    possessionFocus: ["Playing Over", "Playing Over", "Ignore"],
  })]));
  expect(normalized.blocks[0]).toEqual(drill("gk", {
    subPhase: ["Crossing"], possessionFocus: ["Playing Over"], why: oversized.slice(1), coachingPoints: oversized.slice(1),
  }));
  expect(isValidGoalkeeperPlan(normalized)).toBe(true);
});

test("GK drill details survive legacy edits by ID and can be cleared without changing session focus", () => {
  const state = (fields) => withTeam({ goalkeeperPlan: {
    ...plan([drill("gk-first", fields), drill("gk-other")]),
    phase: "Defending the Goal", possessionFocus: "Playing Around", principles: "Stay compact",
  } });
  const details = {
    phase: ["Defending the Area"], subPhase: ["Crossing"], possessionFocus: ["Playing Over"],
    why: "Protect the box", coachingPoints: "First step",
  };
  const before = state(details);
  const revised = { ...details, why: "Read crosses", subPhase: ["Recoveries"], possessionFocus: ["Playing Through"] };
  const current = state(revised);
  const legacy = state({ minutes: 12 });
  const expected = state({ ...revised, minutes: 12 });
  const merged = merge(before, legacy, current);
  expect(merged.ok).toBe(true);
  expect(merged.next.session).toEqual(expected.sessions[date]);
  expect(projectGoalkeeperPlanWrite(current, date, legacy.sessions[date].goalkeeperPlan)).toEqual(expected);

  const cleared = state({ phase: [], subPhase: [], possessionFocus: [], why: "", coachingPoints: "" });
  expect(merge(before, cleared, before).next.session).toEqual(cleared.sessions[date]);
  const conflict = merge(before, cleared, current);
  expect(conflict.ok).toBe(false);
  expect(conflict.conflicts).toContain(`${date}.session.goalkeeperPlan.blocks.gk-first.subPhase`);
  expect(conflict.conflicts).toContain(`${date}.session.goalkeeperPlan.blocks.gk-first.possessionFocus`);
  expect(conflict.state).toEqual(current);
});

test("older GK edits preserve saved objectives and an explicit blank clears them", () => {
  const withDrill = (fields = {}) => withTeam({ goalkeeperPlan: plan([drill("gk-first", fields)]) });
  const before = withDrill({ objective: "Set before the shot" });
  const current = withDrill({ objective: "Recover into the set position" });
  const legacyEdit = withDrill({ minutes: 14 });
  for (const baseline of [before, withDrill()]) {
    const result = merge(baseline, legacyEdit, current);
    expect(result.ok).toBe(true);
    expect(result.next.session.goalkeeperPlan.blocks[0]).toMatchObject({
      minutes: 14, objective: "Recover into the set position",
    });
  }
  const cleared = merge(current, withDrill({ objective: "" }), current);
  expect(cleared.ok).toBe(true);
  expect(cleared.next.session.goalkeeperPlan.blocks[0].objective).toBe("");
  const removed = merge(current, withTeam({ goalkeeperPlan: plan([]) }), current);
  expect(removed.ok).toBe(true);
  expect(removed.next.session.goalkeeperPlan.blocks).toEqual([]);
});

test("GK writes preserve raw team data and other dates", () => {
  const stored = withTeam({ legacy: { keep: true } });
  stored.sessions[otherDate] = { date: otherDate, blocks: [] };
  let written = JSON.stringify(stored);
  const state = withTeam({ goalkeeperPlan: plan() });
  state.sessions[date].blocks = [{ id: "team-1", title: "Normalized in editor", minutes: 5 }];
  const service = createSessionPlannerRuntimeStateService({
    getSessionPlannerState: () => state,
    win: { localStorage: { getItem: () => written, setItem: (_key, value) => { written = value; } } },
  });
  expect(service.writeState({ goalkeeperPlan: true })).toBe(true);
  expect(JSON.parse(written)).toEqual(projectGoalkeeperPlanWrite(stored, date, plan()));
  expect(JSON.parse(written).sessions[date].blocks).toEqual(stored.sessions[date].blocks);
  expect(JSON.parse(written).sessions[otherDate]).toEqual(stored.sessions[otherDate]);
  expect(stored.sessions[date]).not.toHaveProperty("goalkeeperPlan");
});

test("GK plans survive Off dates and are independently recoverable from a backup", () => {
  const helpers = createSessionPlannerStateMergeHelpers({
    formatDateValue: () => date, shouldClearSessionForDate: () => true,
  });
  const savedPlan = plan([drill("gk-first", { objective: "Start balanced" })]);
  const stored = withTeam({ goalkeeperPlan: savedPlan });
  const view = helpers.cloneSessionPlannerState(stored);
  expect(view.sessions[date]).toMatchObject({ blocks: [], goalkeeperPlan: savedPlan });
  expect(helpers.cloneSessionPlannerState(withTeam()).sessions[date]).not.toHaveProperty("goalkeeperPlan");
  expect(helpers.mergeSessionPlannerStateFromBackup(withTeam(), stored).state.sessions[date].goalkeeperPlan).toEqual(savedPlan);
  const cleared = plan([], "");
  expect(helpers.mergeSessionPlannerStateFromBackup(withTeam({ goalkeeperPlan: cleared }), stored)
    .state.sessions[date].goalkeeperPlan).toEqual(cleared);
});

test("simultaneous first GK and Team writes keep both plans in either arrival order", () => {
  const empty = { sessions: {} };
  const keeper = projectGoalkeeperPlanWrite(empty, date, plan([drill()], ""));
  const team = withTeam({ id: "known-team-session", theme: "High press" });
  for (const [after, current] of [[keeper, team], [team, keeper]]) {
    const result = merge(empty, after, current);
    expect(result.ok).toBe(true);
    expect(result.state.sessions[date]).toEqual({ ...team.sessions[date], goalkeeperPlan: keeper.sessions[date].goalkeeperPlan });
  }
});

test("concurrent first GK adds and later field edits merge by block ID", () => {
  const before = withTeam();
  const left = withTeam({ goalkeeperPlan: plan([drill("gk-left")], "team-1") });
  const right = withTeam({ goalkeeperPlan: plan([drill("gk-right")], "") });
  const combined = merge(before, left, right);
  expect(combined.ok).toBe(true);
  const next = combined.state.sessions[date].goalkeeperPlan;
  expect(next.blocks.map(({ id }) => id).sort()).toEqual(["gk-left", "gk-right"]);
  expect(next.joinBlockId).toBe("team-1");

  const base = withTeam({ goalkeeperPlan: plan() });
  const coachA = withTeam({ goalkeeperPlan: plan([drill("gk-first", { minutes: 15 })]) });
  const coachB = withTeam({ goalkeeperPlan: plan([drill("gk-first", { setup: "One station" })]) });
  const combinedEdit = merge(base, coachA, coachB);
  expect(combinedEdit.ok).toBe(true);
  expect(combinedEdit.state.sessions[date].goalkeeperPlan.blocks[0]).toMatchObject({ minutes: 15, setup: "One station" });
});

test("a pre-GK edit cannot drop a plan, and explicit clearing remains available", () => {
  const before = withTeam({ goalkeeperPlan: plan() });
  const oldClient = withTeam({ title: "Team revision" });
  const updatedPlan = plan([drill("gk-first", { minutes: 15 })]);
  const authoritative = withTeam({ goalkeeperPlan: updatedPlan });
  const result = merge(before, oldClient, authoritative);
  expect(result.ok).toBe(true);
  expect(result.state.sessions[date]).toMatchObject({ title: "Team revision", goalkeeperPlan: updatedPlan });

  const cleared = plan([], "");
  expect(merge(authoritative, withTeam({ goalkeeperPlan: cleared }), authoritative).state.sessions[date].goalkeeperPlan)
    .toEqual(cleared);
});

test("GK persistence requires full Sessions write scope in a connected browser", () => {
  const value = withTeam({ goalkeeperPlan: plan() });
  let writes = 0;
  const createService = (options) => createSessionPlannerRuntimeStateService({
    getSessionPlannerState: () => value,
    win: {
      localStorage: { getItem: () => JSON.stringify(withTeam()), setItem: () => { writes += 1; } },
      footballScienceCentralState: { stageSessionWrite() { writes += 1; }, getStatus: () => ({}) },
    },
    ...options,
  });
  expect(createService({ getRecoveryContext: () => ({ ready: false }) }).writeState({ goalkeeperPlan: true })).toBe(false);
  expect(createService({ isWarmUpOnlyWriter: () => true, getSaveContext: () => ({ ready: true }) })
    .writeState({ goalkeeperPlan: true, warmUp: { blockId: "warm-up" } })).toBe(false);
  expect(writes).toBe(0);
});


test("history restoring a previous Team snapshot preserves GK unless the snapshot includes it", () => {
  const current = withTeam({ goalkeeperPlan: plan() }).sessions[date];
  const snapshot = withTeam({ title: "Older training" }).sessions[date];
  expect(restoreSessionWithGoalkeeperPlan(current, snapshot, date)).toEqual({ ...snapshot, goalkeeperPlan: plan() });
  const fullSnapshot = { ...snapshot, goalkeeperPlan: plan([], "") };
  expect(restoreSessionWithGoalkeeperPlan(current, fullSnapshot, date)).toEqual(fullSnapshot);
  expect(restoreSessionWithGoalkeeperPlan(current, null, date)).toMatchObject({ date, blocks: [], goalkeeperPlan: plan() });
  const firstGoalkeeperPlan = projectGoalkeeperPlanWrite({}, date, plan()).sessions[date];
  expect(isGoalkeeperOnlyDateShell(firstGoalkeeperPlan, date)).toBe(true);
  expect(isGoalkeeperOnlyDateShell({ ...firstGoalkeeperPlan, blocks: undefined }, date)).toBe(false);
  expect(isGoalkeeperOnlyDateShell(current, date)).toBe(false);
  expect(restoreSessionWithGoalkeeperPlan(current, null, date, { undoGoalkeeperCreation: true }))
    .toEqual({ ...current, goalkeeperPlan: plan([], "") });
});

test("GK session focus is optional, bounded and allow-listed, including days without exercises", () => {
  const metadata = {
    phase: "Defending the Space", subPhase: "Recoveries", possessionFocus: "Playing Over",
    principles: "Scan", postSessionNotes: "Next time",
  };
  const empty = { ...plan([]), ...metadata };
  expect(normalizeGoalkeeperPlan(empty)).toEqual(empty);
  expect(isValidGoalkeeperPlan(empty)).toBe(true);
  for (const fields of [
    { phase: "unknown" }, { subPhase: 42 }, { possessionFocus: {} },
    { extra: true }, { principles: "x".repeat(goalkeeperPlanLimits.text + 1) }, { postSessionNotes: [] },
  ]) expect(isValidGoalkeeperPlan({ ...empty, ...fields })).toBe(false);
  expect(isValidGoalkeeperPlan(plan([drill("gk", { diagram: { pitch: "other", marks: [] } })]))).toBe(false);
  const read = withTeam({ goalkeeperPlan: empty });
  const active = projectGoalkeeperPlanWrite(read, date, plan());
  expect(active.sessions[date].goalkeeperPlan).toMatchObject(metadata);
});

test("older clients preserve session settings and diagrams, while explicit clearing and conflicting edits work", () => {
  const diagram = { pitch: "box", marks: [{ type: "server", x: 35, y: 50 }] };
  const before = withTeam({ goalkeeperPlan: {
    ...plan([drill("gk-first", { diagram })]), phase: "Defending the Goal", principles: "Cues", postSessionNotes: "Notes",
  } });
  const legacy = withTeam({ goalkeeperPlan: plan([drill("gk-first", { minutes: 8 })]) });
  const current = structuredClone(before);
  current.sessions[date].goalkeeperPlan.blocks[0].diagram.pitch = "half";
  current.sessions[date].goalkeeperPlan.postSessionNotes = "Latest";
  const replay = merge(before, legacy, current);
  expect(replay.ok).toBe(true);
  expect(replay.next.session.goalkeeperPlan).toMatchObject({
    phase: "Defending the Goal", principles: "Cues", postSessionNotes: "Latest",
    blocks: [{ minutes: 8, diagram: { ...diagram, pitch: "half" } }],
  });
  const cleared = withTeam({ goalkeeperPlan: {
    ...plan([drill("gk-first", { diagram: { pitch: "box", marks: [] } })]), phase: "", principles: "", postSessionNotes: "",
  } });
  expect(merge(before, cleared, before).next.session.goalkeeperPlan).toEqual(cleared.sessions[date].goalkeeperPlan);
  const conflict = merge(before, cleared, current);
  expect(conflict.ok).toBe(false);
  expect(conflict.conflicts).toContain(`${date}.session.goalkeeperPlan.blocks.gk-first.diagram`);
  expect(conflict.state).toEqual(current);
});
