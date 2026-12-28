import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";

const { trainingAccess, trainingNotices, trainingContext, getEligibleDays, reviewDays } =
  createRequire(import.meta.url)("../api/_lib/home-training-notices.js");
const date = "2027-01-21";
const pending = { teamPending: true, personalPending: true };
const training = { type: "training", title: "Training", date, time: "11:00–12:30" };
const owner = {
  teamId: "cc288be1-053e-4282-aa72-d9766b725575",
  organizationId: "7f29c218-4a7a-4abf-ac12-db2bfed14993",
};
const now = clock => Date.parse(date + "T" + clock + ":00-05:00");

function fixture(role = "coach") {
  const actor = { id: "337fe2ea-75de-497e-99a0-05447dbf260f", role, status: "active" };
  const team = { id: owner.teamId, organizationId: owner.organizationId, status: "active" };
  const member = { ...owner, role, relationship: "staff", scope: "team", status: "active" };
  const platform = { ok: true, actor, scope: { memberships: [member], teams: [team] } };
  const ctx = { actor, platform, team, role, date, now: now("13:30") };
  const schedule = { events: [training] };
  const plan = { ...owner, days: {} };
  const session = { date, blocks: [{ title: "Pressing", postSessionNotes: "Start earlier." }] };
  const hub = { workspaceAccess: {} };
  const state = {
    "football-workspace-hub-v3": hub, "football-schedule-v1": schedule,
    "football-periodization-v2": { periodizationDeliveryV1: plan },
    "football-session-planner-v3": { sessions: { [date]: session } },
  };
  const reads = [];
  const deps = {
    resolveTeam: () => owner, checkCoach: () => ({ ok: true, ...owner }),
    readRecord: key => {
      reads.push(key);
      return { ok: true, entry: { key, organizationId: "global", value: JSON.stringify(state[key]) } };
    },
    delivery: () => ({ ok: true, revision: 3, scheduleRevision: 9, days: [
      { date, ready: true, plan: ["Press"], review: { name: "Private coach", result: { status: "adjusted", delivered: ["Build"] } } },
    ] }),
  };
  return { ctx, deps, schedule, plan, session, member, hub, reads };
}

test("Season Review tracks only completed, non-cancelled training days since Home tracking began", async () => {
  const { ctx, deps, schedule, plan } = fixture("admin");
  const review = { ...ctx, deps, canView: key => key === "periodization" };
  schedule.events.push(
    { ...training, date: "2026-12-20" }, { ...training, date: "2026-12-21" },
    { ...training, date: "2027-01-15" }, { ...training, date: "2027-01-22" },
    { ...training, time: "16:00-17:15" }
  );
  plan.days["2027-01-15"] = { events: [{ result: { status: "cancelled" } }] };
  const dates = async () => (await reviewDays(review)).map(row => row.date);
  expect(await dates()).toEqual(["2026-12-21"]);
  review.now = now("17:15");
  expect(await dates()).toEqual([date, "2026-12-21"]);
  review.canView = () => false;
  await expect(dates()).rejects.toThrow("Training days unavailable.");
});

test("My reflection opens at the final training end in New York, while the team keeps its own reminder time", async () => {
  const { ctx, deps, schedule } = fixture();
  const at = time => trainingNotices({ ...ctx, now: now(time) }, deps);
  expect(await trainingNotices({ ...ctx, now: now("12:30") - 1 }, deps)).toEqual([]);
  expect(await at("12:30")).toEqual([
    { kind: "training-review", date, time: "12:30", start: "11:00", end: "12:30", personalPending: true, teamPending: false },
  ]);
  ctx.personalDates = new Set([date]);
  expect(await at("13:29")).toEqual([]);
  expect(await at("13:30")).toMatchObject([{ teamPending: true, personalPending: false, time: "13:30" }]);
  ctx.personalDates.clear();
  expect(await trainingNotices(ctx, deps)).toEqual([
    { kind: "training-review", date, time: "12:30", start: "11:00", end: "12:30", ...pending },
  ]);
  schedule.events.push({ ...training, time: "16:00-17:15" });
  expect(await at("17:14")).toEqual([]);
  expect(await at("17:15")).toMatchObject([{ personalPending: true, teamPending: false }]);
  expect(await at("17:45")).toEqual([
    { kind: "training-review", date, time: "17:15", start: "16:00", end: "17:15", ...pending },
  ]);
});

test("Home uses approved NCC times without leaking agenda details or waiting for Lift and IDP", async () => {
  const { ctx, deps, schedule } = fixture();
  schedule.events = [{ ...training, time: "" }];
  const approved = { title: "NCC Training", start: date + "T16:00:00.000Z", end: date + "T17:30:00.000Z", location: "Private" };
  ctx.agenda = { timeZone: "America/New_York", entries: [approved,
    ...["Lift on field", "IDP on field", "Training review"].map(title => ({ ...approved, title, end: date + "T21:00:00.000Z" })),
  ] };
  expect(await trainingNotices(ctx, deps)).toEqual([
    { kind: "training-review", date, time: "12:30", start: "11:00", end: "12:30", ...pending },
  ]);
  ctx.agenda.entries.push({ ...approved, start: date + "T20:00:00.000Z", end: date + "T21:30:00.000Z" });
  expect(await trainingNotices(ctx, deps)).toEqual([]);
  expect(await trainingNotices({ ...ctx, now: now("16:30") - 1 }, deps)).toEqual([]);
  expect(await trainingNotices({ ...ctx, now: now("16:30") }, deps)).toMatchObject([
    { time: "16:30", teamPending: false, personalPending: true },
  ]);
});

test("Both reviews persist across midnight and tactical changes. Only cancellation suppresses unfinished work", async () => {
  const { ctx, deps, plan, schedule } = fixture();
  const previous = "2026-12-21";
  schedule.events.push({ ...training, date: previous, time: "" }, { ...training, date: "2026-12-20" });
  const rows = () => trainingNotices(ctx, deps).then(list => list.map(row => row.date));
  expect(await rows()).toEqual([date, previous]);
  ctx.completedDates = new Set([previous]);
  ctx.personalDates = new Set([date]);
  expect(await trainingNotices(ctx, deps)).toMatchObject([
    { date, teamPending: true, personalPending: false },
    { date: previous, teamPending: false, personalPending: true },
  ]);
  ctx.personalDates.add(previous);
  for (const status of ["same", "adjusted"]) {
    plan.days[date] = { events: [{ result: { status } }] };
    expect(await rows()).toEqual([date]);
  }
  plan.days[date].events.unshift({ result: { status: "cancelled" } });
  expect(await rows()).toEqual([]);
  plan.days[date].events.unshift({ undo: true, result: null });
  expect(await rows()).toEqual([date]);
  ctx.completedDates.add(date);
  expect(await rows()).toEqual([]);
  expect((await getEligibleDays(ctx, deps)).map(row => row.date)).toEqual([date, previous]);
});

test("Only eligible team trainings generate a review and a start-only time uses the training RPE window", async () => {
  const { ctx, deps, schedule } = fixture();
  schedule.events = [{ type: "match" }, { title: "Lift" }, { title: "IDP on field" }, { status: "cancelled" },
    { cancelledAt: "today" }, { deletedAt: "today" }, { date: "2027-01-22" }, { status: "postponed" },
  ].map(row => ({ ...training, ...row }));
  expect(await trainingNotices(ctx, deps)).toEqual([]);
  schedule.events.push({ ...training, time: "15:00" });
  expect(await trainingNotices({ ...ctx, now: now("16:59") }, deps)).toEqual([]);
  expect(await trainingNotices({ ...ctx, now: now("17:00") }, deps)).toEqual([{ kind: "training-review", date, time: "17:00", ...pending }]);
});

test("Review context separates per-block and keeper notes from a date-matched authorized tactical review", async () => {
  const { ctx, deps, session } = fixture();
  session.goalkeeperPlan = { postSessionNotes: "Follow up." };
  expect(await trainingContext(ctx, date, deps)).toEqual({
    notes: [{ label: "Pressing", note: "Start earlier." }, { label: "Goalkeepers", note: "Follow up." }],
    plan: { status: "adjusted", planned: ["Press"], delivered: ["Build"], revision: 3, scheduleRevision: 9, ready: true },
  });
  const admin = fixture("admin");
  expect(await trainingContext(admin.ctx, date, admin.deps)).toEqual({ notes: [{ label: "Pressing", note: "Start earlier." }] });
  expect(await trainingNotices(admin.ctx, admin.deps)).toHaveLength(1);
  expect(admin.reads).not.toContain("football-periodization-v2");
});

test("No legacy reads for unrelated roles, revoked membership, guest accounts or a mismatched mapping", async () => {
  for (const role of ["medical", "performance", "guest", "analyst", "scout"]) {
    const { ctx, deps, reads } = fixture(role);
    expect(await trainingAccess(ctx, deps)).toBe(false);
    expect(await trainingContext(ctx, date, deps)).toEqual({ notes: [] });
    expect(await trainingNotices(ctx, deps)).toEqual([]);
    expect(reads).toEqual([]);
  }
  const { ctx, deps, reads, member, hub } = fixture();
  expect(await trainingAccess(ctx, { ...deps, resolveTeam: () => ({ ...owner, teamId: "other" }) })).toBe(false);
  expect(await trainingAccess({ ...ctx, actor: { ...ctx.actor, playerOnly: true } }, deps)).toBe(false);
  member.status = "revoked";
  expect(await trainingNotices(ctx, deps)).toEqual([]);
  expect(reads).toEqual([]);
  member.status = "active";
  hub.workspaceAccess.schedule = ["admin"];
  expect(await trainingNotices(ctx, deps)).toEqual([]);
  expect(reads).toEqual(["football-workspace-hub-v3"]);
});
