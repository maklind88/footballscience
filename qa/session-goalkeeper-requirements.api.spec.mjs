import { expect, test } from "@playwright/test";
import {
  getTeamGoalkeeperAvailability,
  getTeamGoalkeeperRequirements,
  updateTeamGoalkeeperRequirement,
} from "../src/modules/session-planner/session-goalkeeper-requirements.mjs";
import { getGoalkeeperPlanView } from "../src/modules/session-planner/session-goalkeeper-plan-renderer.mjs";
import { restoreSessionWithGoalkeeperPlan } from "../src/modules/session-planner/session-goalkeeper-plan.mjs";
import { createSessionPlannerBlockHelpers } from "../src/modules/session-planner/session-planner-block-helpers.mjs";
import { createSessionPlannerStateMergeHelpers } from "../src/modules/session-planner/session-planner-state-merge-helpers.mjs";
import { applySessionDateChange, createSessionDateChanges } from "../src/modules/session-planner/session-save-protocol.mjs";

const date = "2026-12-02";
const warmUp = { id: "warm-up", label: "Warm Up", minutes: 15 };
const block = (id, fields = {}) => ({ id, title: "Team training", minutes: 20, ...fields });
const requirement = (count, inherit = false) => ({ goalkeeperRequirement: { count, inherit } });
const state = (...blocks) => ({ sessions: { [date]: { date, blocks } } });
const merge = (before, after, current, options) =>
  applySessionDateChange(current, createSessionDateChanges(before, after, () => "gk-requirement-test")[0], options);

test("reaching the eligible count fills later Team blocks until another anchor, with local overrides", () => {
  const blocks = [
    warmUp, block("1"), block("2", requirement(4, true)), block("3", requirement(0)),
    block("4"), block("5", requirement(3, true)), block("6", { goalkeeperRequirement: null }),
  ];
  expect([...getTeamGoalkeeperRequirements(blocks)]).toEqual([
    ["2", { count: 4, inherited: false }],
    ["3", { count: 0, inherited: false }],
    ["4", { count: 4, inherited: true }],
    ["5", { count: 3, inherited: false }],
    ["6", { count: 3, inherited: true }],
  ]);
  const limits = (available) => new Map(blocks.map(({ id }) => [id, { available }]));
  expect(updateTeamGoalkeeperRequirement(blocks, "warm-up", 1, limits(4))).toEqual({ count: 1, inherit: false });
  expect(updateTeamGoalkeeperRequirement(blocks, "missing", 1, limits(4))).toBeUndefined();
  expect(updateTeamGoalkeeperRequirement(blocks, "3", -1, limits(4))).toBeUndefined();
  expect(updateTeamGoalkeeperRequirement(blocks, "4", 1, limits(4))).toBeUndefined();
  expect(updateTeamGoalkeeperRequirement(blocks, "4", -1, limits(4))).toEqual({ count: 3, inherit: false });
  expect(updateTeamGoalkeeperRequirement(blocks, "4", -1, limits(3))).toEqual({ count: 2, inherit: false });
  expect(updateTeamGoalkeeperRequirement(blocks, "5", 1, limits(4))).toEqual({ count: 4, inherit: true });
  expect(updateTeamGoalkeeperRequirement(blocks, "1", 1, limits(0))).toBeUndefined();
  expect(getTeamGoalkeeperRequirements(blocks).get("4").count).toBe(4);
});

test("GK time ranges show partial team requests, full handover and an independent later return", () => {
  const blocks = [
    { ...warmUp, minutes: 10 },
    block("one", { minutes: 15, ...requirement(1) }),
    block("two", { minutes: 15, ...requirement(2) }),
    block("three", requirement(3, true)),
    block("four", requirement(0)),
  ];
  const keepers = Array.from({ length: 3 }, () => ({ record: {}, participation: 100 }));
  const view = getGoalkeeperPlanView({
    session: { blocks }, goalkeeperAvailability: getTeamGoalkeeperAvailability(blocks, keepers),
  });
  expect(view.teamTimeline.map(({ start, end, requested, withCoach }) => [start, end, requested, withCoach]))
    .toEqual([[0, 10, 0, 3], [10, 25, 1, 2], [25, 40, 2, 1], [40, 60, 3, 0], [60, 80, 0, 3]]);
  expect(view.handover?.start).toBe(40);
  expect(getGoalkeeperPlanView({ session: { blocks } }).teamTimeline[0].withCoach).toBeNull();
});

test("medical block limits cap inherited requests and determine the first positive handover", () => {
  const keepers = [100, 50, 25, 0].map((participation) => ({ record: {}, participation }));
  keepers.push({ record: null, participation: 100 });
  const blocks = [warmUp, block("one", requirement(2)), block("two", requirement(3, true)), block("three")];
  const availability = getTeamGoalkeeperAvailability(blocks, keepers);
  expect([...availability]).toEqual([
    ["warm-up", { squadCount: 5, available: 3, unconfirmed: 1 }],
    ["one", { squadCount: 5, available: 3, unconfirmed: 1 }],
    ["two", { squadCount: 5, available: 2, unconfirmed: 1 }],
    ["three", { squadCount: 5, available: 1, unconfirmed: 1 }],
  ]);
  expect([...getTeamGoalkeeperRequirements(blocks, availability)]).toEqual([
    ["one", { count: 2, inherited: false }],
    ["two", { count: 3, inherited: false }],
    ["three", { count: 2, inherited: true }],
  ]);
  expect(updateTeamGoalkeeperRequirement(blocks, "two", -1, availability)).toEqual({ count: 2, inherit: false });
  const view = (blocks, goalkeepers = keepers) => getGoalkeeperPlanView({
    session: { blocks, goalkeeperPlan: { joinBlockId: "one", blocks: [] } },
    goalkeeperAvailability: getTeamGoalkeeperAvailability(blocks, goalkeepers),
  });
  expect(view(blocks).handover).toMatchObject({ id: "two", start: 35 });
  expect(view(blocks).teamTimeline.map(({ withCoach }) => withCoach)).toEqual([3, 1, 0, 0]);
  expect(view(blocks).teamTimeline.map(({ pending }) => pending)).toEqual([0, 0, 1, 1]);
  expect(view(blocks).teamTimeline.map(({ shortfall }) => shortfall)).toEqual([0, 0, 0, 0]);
  expect(view(blocks, [{ record: null, participation: 100 }]).handover).toBeUndefined();
  expect(view([block("one", requirement(3))]).handover).toMatchObject({ id: "one", start: 0 });
  expect(view([block("one", requirement(0))]).handover).toBeUndefined();
});

test("Warm Up can start the handover while later requests follow their own medical caps", () => {
  const keepers = [50, 25, 10, 0].map((participation) => ({ record: {}, participation }));
  const blocks = [{ ...warmUp, ...requirement(2) }, block("one"), block("two"), block("three")];
  const availability = getTeamGoalkeeperAvailability(blocks, keepers);
  const next = updateTeamGoalkeeperRequirement(blocks, "warm-up", 1, availability);
  expect(next).toEqual({ count: 3, inherit: true });
  blocks[0] = { ...warmUp, goalkeeperRequirement: next };
  expect([...getTeamGoalkeeperRequirements(blocks, availability)]).toEqual([
    ["warm-up", { count: 3, inherited: false }],
    ["one", { count: 2, inherited: true }],
    ["two", { count: 1, inherited: true }],
    ["three", { count: 0, inherited: true }],
  ]);
  expect(getGoalkeeperPlanView({
    session: { blocks }, goalkeeperAvailability: availability,
  }).handover).toMatchObject({ id: "warm-up", start: 0 });
  expect(updateTeamGoalkeeperRequirement(blocks, "warm-up", 1, availability)).toEqual({ count: 4, inherit: true });
  expect(merge(state(warmUp), state(blocks[0]), state(warmUp)).next.session.blocks[0])
    .toMatchObject(requirement(3, true));
});

test("advance squad requests survive Medical updates without releasing unconfirmed keepers", () => {
  const blocks = [warmUp, block("one"), block("two"), block("three", requirement(1)), block("four")];
  const status = (...values) => getTeamGoalkeeperAvailability(blocks, values.map(participation => ({
    participation, record: participation === null ? null : { participation },
  })));
  const unknown = status(null, null, null);
  const view = goalkeeperAvailability => getGoalkeeperPlanView({ session: { blocks }, goalkeeperAvailability });
  for (let count = 1; count <= 3; count++) {
    const next = updateTeamGoalkeeperRequirement(blocks, "one", 1, unknown);
    expect(next).toEqual({ count, inherit: count === 3 });
    blocks[1].goalkeeperRequirement = next;
  }
  expect(updateTeamGoalkeeperRequirement(blocks, "one", 1, unknown)).toBeUndefined();
  expect(view(unknown).teamTimeline.map(row => row.requested)).toEqual([0, 3, 3, 1, 3]);
  expect(view(unknown).handover).toMatchObject({ id: "one", start: 15, available: 0, unconfirmed: 3 });
  expect(view(unknown).teamTimeline[1]).toMatchObject({ withCoach: 0, pending: 3, shortfall: 0 });
  const mixed = status(100, null, 0);
  expect(view(mixed).teamTimeline[1]).toMatchObject({ requested: 3, available: 1, pending: 1, shortfall: 1 });
  expect(view(mixed).teamTimeline[2]).toMatchObject({ requested: 2, available: 1, pending: 1, shortfall: 0 });
  const confirmed = view(status(100, 50, 0));
  expect(confirmed.teamTimeline.map(row => row.requested)).toEqual([0, 3, 2, 1, 1]);
  expect(confirmed.teamTimeline[1]).toMatchObject({ pending: 0, shortfall: 1 });
  expect(confirmed.handover).toMatchObject({ id: "one", start: 15 });
  expect(updateTeamGoalkeeperRequirement(blocks, "two", 1, status(0, 0, 0))).toEqual({ count: 1, inherit: false });
  expect(updateTeamGoalkeeperRequirement(blocks, "one", -1, status())).toEqual({ count: 2, inherit: false });
  expect(updateTeamGoalkeeperRequirement(blocks, "warm-up", 1, status())).toBeUndefined();
  expect(blocks[1]).toMatchObject(requirement(3, true));
});

test("GK planning uses the first full request before Medical reports and recalculates after confirmation", () => {
  const blocks = [
    { ...warmUp, minutes: 10 }, block("one", { minutes: 15 }),
    block("two", { minutes: 15, ...requirement(1) }),
    block("three", { minutes: 25, ...requirement(2) }),
    block("four", requirement(3)),
  ];
  const view = (...participation) => getGoalkeeperPlanView({
    session: { blocks },
    goalkeeperAvailability: getTeamGoalkeeperAvailability(blocks, participation.map((value) => ({
      record: value === null ? null : {}, participation: value,
    }))),
  });
  const planned = view(null, null, null);
  expect(planned.handover).toMatchObject({ id: "four", start: 65, available: 0, unconfirmed: 3 });
  expect(planned.teamTimeline.map(({ withCoach }) => withCoach)).toEqual([0, 0, 0, 0, 0]);
  expect(view(100, 100, 100).handover).toMatchObject({ id: "four", start: 65, available: 3 });
  expect(view(100, 100, 0).handover).toMatchObject({ id: "three", start: 40, available: 2 });
  expect(view(0, 0, 0).handover).toBeUndefined();
  expect(view().handover).toBeUndefined();
  blocks[4].goalkeeperRequirement = null;
  expect(view(null, null, null).handover).toBeUndefined();
  blocks[0] = { ...blocks[0], ...requirement(3) };
  expect(view(null, null, null).handover).toMatchObject({ id: "warm-up", start: 0 });
});

test("block normalization and local merges keep the optional field and its own edit clock", () => {
  const blockHelpers = createSessionPlannerBlockHelpers({ blockMergeFields: ["title"] });
  const mergeHelpers = createSessionPlannerStateMergeHelpers({
    createBlock: blockHelpers.createBlock,
    normalizeBlockFieldMeta: blockHelpers.normalizeBlockFieldMeta,
    blockMergeFields: ["title"],
  });
  const original = blockHelpers.createBlock(block("one", requirement(4, true)));
  mergeHelpers.markSessionPlannerBlockFieldsUpdated(original, ["goalkeeperRequirement"]);
  expect(original.fieldUpdatedAt.goalkeeperRequirement).toBe(original.updatedAt);
  expect(blockHelpers.createBlock(original).goalkeeperRequirement).toEqual({ count: 4, inherit: true });
  const legacy = block("one", { title: "Older editor changed the title" });
  expect(mergeHelpers.mergeSessionPlannerBlockForWrite(original, legacy)).toMatchObject({
    title: legacy.title,
    ...requirement(4, true),
    fieldUpdatedAt: original.fieldUpdatedAt,
  });
  const cleared = { ...original, goalkeeperRequirement: null };
  expect(mergeHelpers.mergeSessionPlannerBlockForWrite(original, cleared).goalkeeperRequirement).toBeNull();
  expect(mergeHelpers.mergeSessionPlannerBlockForWrite(legacy, legacy)).not.toHaveProperty("goalkeeperRequirement");
  expect(blockHelpers.createBlock(block("invalid", requirement(-1)))).not.toHaveProperty("goalkeeperRequirement");
});

test("session date commands keep goalkeeper counts during concurrent Team edits and legacy omissions", () => {
  const prior = state(block("one", requirement(2)));
  const newerCount = state(block("one", requirement(3, true)));
  const legacy = state(block("one", { title: "Updated Team exercise" }));
  for (const baseline of [prior, state(block("one"))]) {
    const result = merge(baseline, legacy, newerCount);
    expect(result.ok).toBe(true);
    expect(result.next.session.blocks[0]).toMatchObject({
      title: "Updated Team exercise", ...requirement(3, true),
    });
  }
  const direct = merge(state(block("one")), newerCount, legacy);
  expect(direct.ok).toBe(true);
  expect(direct.next.session.blocks[0]).toMatchObject({
    title: "Updated Team exercise", ...requirement(3, true),
  });
});

test("conflicting goalkeeper edits are atomic and malformed counts are rejected", () => {
  const prior = state(block("one", requirement(2)));
  const local = state(block("one", requirement(2, true)));
  const central = state(block("one", requirement(3)));
  const conflict = merge(prior, local, central);
  expect(conflict.ok).toBe(false);
  expect(conflict.state).toBe(central);
  expect(conflict.conflicts).toEqual([`${date}.session.blocks.one.goalkeeperRequirement`]);
  expect(merge(prior, local, central, { preferLocalOnConflict: true }).next.session.blocks[0])
    .toMatchObject(requirement(2, true));
  for (const invalid of [-1, 1.5, "3", Number.MAX_SAFE_INTEGER + 1]) {
    expect(() => merge(prior, state(block("one", requirement(invalid))), prior))
      .toThrow("Invalid goalkeeper requirement.");
  }
  const cleared = merge(prior, state(block("one", { goalkeeperRequirement: null })), prior);
  expect(cleared.ok).toBe(true);
  expect(cleared.next.session.blocks[0].goalkeeperRequirement).toBeNull();
});

test("legacy Team snapshots keep saved requests on surviving blocks and explicit versions restore their value", () => {
  const current = state(block("one", requirement(4, true)), block("two", requirement(2))).sessions[date];
  const snapshot = state(block("one", { title: "Historical title" })).sessions[date];
  expect(restoreSessionWithGoalkeeperPlan(current, snapshot, date).blocks).toEqual([
    block("one", { title: "Historical title", ...requirement(4, true) }),
  ]);
  expect(restoreSessionWithGoalkeeperPlan(current, {
    ...snapshot, blocks: [block("one", { goalkeeperRequirement: null })],
  }, date).blocks[0].goalkeeperRequirement).toBeNull();
});
