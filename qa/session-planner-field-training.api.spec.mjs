import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { createSessionPlannerSessionFactory } from "../src/modules/session-planner/session-planner-session-factory.mjs";
import { plannerTitle, plannerTraining } from "../src/modules/session-planner/session-planner-training.mjs";

const { readGameModelFocusSchedule } = createRequire(import.meta.url)("../api/_lib/game-model-focus-schedule.js");
const date = "2027-01-07";

test("field sessions keep football labels and ignore standalone strength slots", () => {
  for (const title of ["Lift", "  LIFT ", "Optional Lift", "Lift (Home)", "Team Lift", "Gym", "IDP"]) {
    expect(plannerTraining({ type: "training", title })).toBeNull();
  }
  for (const [title, expected] of [
    ["Lift + Training/IDP", "Training/IDP"],
    ["Training/IDP + Lift", "Training/IDP"],
    ["Training & Lift (Madrid)", "Training"],
    ["Training/Lift", "Training"],
    ["Training / Lift / Recovery", "Training / Recovery"],
    ["Lifted passes", "Lifted passes"],
  ]) {
    const activity = Object.freeze({ type: "training", title, id: "original", date });
    expect(plannerTraining(activity)).toEqual({ ...activity, title: expected });
  }
  expect(plannerTitle("No session planned")).toBe("");
  expect(plannerTraining({ type: "meeting", title: "Training meeting" })).toBeNull();
});

test("a Lift slot cannot take the training's title, change sharing or make the day OFF", () => {
  const lift = { id: "lift", date, type: "training", title: "Lift" };
  const training = { ...lift, id: "field", title: "Team training" };
  const events = [lift];
  const sessions = createSessionPlannerSessionFactory({ getScheduleEventsForDate: () => events });
  expect(sessions.getScheduleSessionEventForDate(date)).toBeNull();
  expect(sessions.createEmptySession(date).title).toBe("Session");
  expect(sessions.isOffDate(date)).toBe(false);
  expect(sessions.getPlayerPlanEvent(date)).toBeNull();
  events.push(training);
  expect(sessions.createEmptySession(date).title).toBe(training.title);
  expect(sessions.getPlayerPlanEvent(date)).toBe(training);
  training.title = "Training + Lift";
  expect(sessions.createEmptySession(date).title).toBe("Training");
  expect(sessions.getPlayerPlanEvent(date)).toBeNull();
});

test("player focus can only target the field training on a shared date", async () => {
  const lift = { id: "lift", title: "Lift", time: "08:00" };
  const field = { id: "field", title: "Training/IDP + Lift", time: "10:00" };
  const options = { verifySchedule: async () => true, readTrainingSessions: async () => [lift, field] };
  const schedule = async id => (await readGameModelFocusSchedule({}, date, id, options)).focusSchedule;
  expect(await schedule()).toEqual({ date, activityId: field.id, activities: [{ ...field, title: "Training/IDP" }] });
  expect((await schedule(lift.id)).activityId).toBeNull();
  options.readTrainingSessions = async () => [lift];
  expect(await schedule()).toEqual({ date, activityId: null, activities: [] });
});
