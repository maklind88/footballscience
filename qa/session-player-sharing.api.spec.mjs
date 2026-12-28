import { expect, test } from "@playwright/test";
import warmUpAccess from "../api/_lib/session-warm-up-access.js";
import {
  eligiblePlayerPlanEvent, playerPlanBlockTitle, playerPlanShareFields, projectPlayerSharingWrite,
} from "../src/modules/session-planner/session-player-sharing.mjs";
import { renderPlayerSharingControl } from "../src/modules/session-planner/session-player-sharing-control.mjs";
import { createSessionPlannerSessionFactory } from "../src/modules/session-planner/session-planner-session-factory.mjs";
import { createSessionPlannerStateMergeHelpers } from "../src/modules/session-planner/session-planner-state-merge-helpers.mjs";
import { projectGoalkeeperPlanWrite, restoreSessionWithGoalkeeperPlan } from "../src/modules/session-planner/session-goalkeeper-plan.mjs";
import {
  applySessionDateChange, createSessionDateChanges, sameSessionValue,
} from "../src/modules/session-planner/session-save-protocol.mjs";

const date = "2027-11-30";
const other = "2027-12-01";
const event = { type: "training", date, id: "training-a", title: "Training" };
const exercise = { id: "possession", title: "3 v 3", minutes: 15, postSessionNotes: "Staff only" };
const session = { id: "session-a", date, blocks: [exercise] };
const state = { selectedDate: date, sessions: { [date]: session } };
const visibility = { shareWithPlayers: true, sharedActivityId: event.id, playerPlanFieldsVersion: 3 };
const shared = { ...session, ...visibility };
const sharedState = { selectedDate: date, sessions: { [date]: shared } };

test("only a single visible team training on the selected day can own the plan", () => {
  expect(eligiblePlayerPlanEvent([event, { ...event, id: "lift", title: "Lift" }], date)).toBe(event);
  expect(eligiblePlayerPlanEvent([event, { ...event, id: "off", type: "off" }], date)).toBeNull();
  expect(eligiblePlayerPlanEvent([event, { ...event, id: "training-b" }], date)).toBeNull();
  expect(eligiblePlayerPlanEvent([event, { ...event, date: other }], date)).toBeNull();
  expect(eligiblePlayerPlanEvent([event], other)).toBeNull();
  for (const fields of [
    { type: "match" }, { id: "" }, { id: " invalid" }, { visibility: "coaches" }, { status: "draft" },
    { status: "cancelled" }, { status: "other" }, { archivedAt: date }, { cancelled: true }, { private: true },
    { staffOnly: true }, { teamId: "other" }, { organizationId: "other" }, { deleted: true },
    { playerId: "individual" }, { playerIds: ["individual"] }, { externalId: "outside" },
    ...["Lift (Home)", "Gym training", "IDP", "Training + Lift", "Training/IDP", "FIFA Window", "Training x 2", ""].map(title => ({ title })),
  ]) {
    expect(eligiblePlayerPlanEvent([{ ...event, ...fields }], date)).toBeNull();
  }
  const factory = createSessionPlannerSessionFactory({
    getScheduleEventsForDate: () => [event], getPeriodizationOverride: () => ({ daySchedule: "OFF" }),
  });
  expect(factory.getPlayerPlanEvent(date)).toBeNull();
});

test("the consent command changes only the selected session's sharing fields and cannot use Warm Up permission", () => {
  const saved = projectPlayerSharingWrite(state, state, { date, activityId: event.id });
  expect(saved).toEqual(sharedState);
  expect(state.sessions[date]).toEqual(session);
  const [change] = createSessionDateChanges(state, saved);
  expect(warmUpAccess.validateWarmUpTransition(change.before, change.after, date, sameSessionValue)).toBeNull();
  const applied = applySessionDateChange(state, change);
  expect(applied.ok).toBe(true);
  expect(applied.state.sessions[date]).toEqual(shared);
  const revoked = projectPlayerSharingWrite(saved, saved, { date, activityId: null });
  expect(revoked).toEqual(state);
  expect(() => projectPlayerSharingWrite(revoked, saved, { date, activityId: event.id })).toThrow();
  expect(() => projectPlayerSharingWrite(saved, saved, { date: other, activityId: event.id })).toThrow();
});

test("edits preserve an active choice but copies, restores and stale edits cannot re-enable sharing", () => {
  const helpers = createSessionPlannerStateMergeHelpers();
  expect(helpers.cloneSessionPlannerState(sharedState).sessions[date]).toMatchObject(visibility);
  expect(helpers.mergeSessionPlannerStateForWrite(sharedState, state).sessions[date]).toMatchObject(visibility);
  expect(helpers.mergeSessionPlannerStateForWrite(state, sharedState).sessions[date].shareWithPlayers).toBeUndefined();
  expect(helpers.cloneSessionPlannerState({ sessions: { [other]: shared } }).sessions[other].shareWithPlayers).toBeUndefined();
  expect(helpers.mergeSessionPlannerStateFromBackup({}, sharedState).state.sessions[date].shareWithPlayers).toBeUndefined();
  expect(restoreSessionWithGoalkeeperPlan(session, shared, date)).toEqual(session);
  expect(createSessionPlannerSessionFactory().createSessionForNewPlan(other).shareWithPlayers).toBeUndefined();
  expect(playerPlanShareFields({ ...shared, blocks: [] }, date)).toEqual({});
  expect(playerPlanShareFields({ ...shared, shareWithPlayers: "true" }, date)).toEqual({});
});

test("previous shares stay limited on ordinary edits until explicitly withdrawn and shared again", () => {
  const helpers = createSessionPlannerStateMergeHelpers();
  const legacy = { ...session, shareWithPlayers: true, sharedActivityId: event.id };
  expect(renderPlayerSharingControl(legacy, event)).toContain("Turn sharing off and on");
  expect(renderPlayerSharingControl(shared, event)).not.toContain("Turn sharing off and on");
  const stored = { ...state, sessions: { [date]: legacy } };
  const edited = helpers.mergeSessionPlannerStateForWrite(stored, sharedState).sessions[date];
  expect(edited.sharedActivityId).toBe(event.id);
  expect(edited).not.toHaveProperty("playerPlanFieldsVersion");
  const revoked = projectPlayerSharingWrite(stored, stored, { date, activityId: null });
  expect(projectPlayerSharingWrite(revoked, revoked, { date, activityId: event.id })).toEqual(sharedState);
});

test("sharing skips private blocks and placeholders and escapes the calendar title", () => {
  for (const block of [null, { title: "New exercise" }, { title: "New Warm Up" }, { ...exercise, private: true },
    { title: "https://example.org" }, { title: "x".repeat(161) }]) expect(playerPlanBlockTitle(block)).toBe("");
  expect(renderPlayerSharingControl(session, { ...event, title: "<em>Training</em>" })).toContain("&lt;em&gt;");
  expect(renderPlayerSharingControl(session, null)).toContain("disabled");
  expect(renderPlayerSharingControl(shared, null)).not.toContain("disabled");
  expect(renderPlayerSharingControl({ ...session, blocks: [] }, event)).toBe("");
});

test("GK plan updates preserve the original sharing scope until the coach shares again", () => {
  const plan = { joinBlockId: "", blocks: [
    { id: "drill", title: "Cutbacks", minutes: 10, setup: "Two servers", equipment: "Balls" },
  ] };
  const helpers = createSessionPlannerStateMergeHelpers();
  const old = { ...state, sessions: { [date]: { ...shared, playerPlanFieldsVersion: 2 } } };
  const withPlan = projectGoalkeeperPlanWrite(old, date, plan);
  expect(helpers.mergeSessionPlannerStateForWrite(withPlan, sharedState).sessions[date].playerPlanFieldsVersion).toBe(2);
  expect(renderPlayerSharingControl(withPlan.sessions[date], event)).toContain("Team only.");
  const off = projectPlayerSharingWrite(withPlan, withPlan, { date, activityId: null });
  const on = projectPlayerSharingWrite(off, off, { date, activityId: event.id });
  expect(on.sessions[date]).toStrictEqual({ ...shared, goalkeeperPlan: plan });
  expect(renderPlayerSharingControl(on.sessions[date], event)).not.toContain("Team only.");
  const changed = projectGoalkeeperPlanWrite(on, date, { ...plan, blocks: [] });
  expect(changed.sessions[date]).toMatchObject(visibility);
});
