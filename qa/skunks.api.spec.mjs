import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import store from "../api/_lib/skunks-store.js";
import domain from "../api/_lib/skunks.js";
import { suggestObservation } from "../src/modules/skunks/observation.mjs";
import { periodizationTeamPrinciplesBySubPhase, periodizationMiniGamePrinciplesBySubPhase } from "../src/modules/periodization/periodization-options.mjs";

test("Observation suggestions pair a countable event with the relevant exercise cue only", () => {
  const exercise = "Technical & Passing";
  const block = { coaching: "Scan early before receiving, adjust position constantly, open body shape to see multiple options." };
  const body = suggestObservation({ exercise, block, principle: "Open body shape" });
  expect(body.question).toContain("In Technical & Passing");
  expect(body.criterion).toMatch(/^Count each reception once\. Yes if/);
  expect(body.criterion).toContain("multiple options");
  expect(body.criterion).not.toContain("adjust position");
  const move = suggestObservation({ exercise, block, principle: "Pass n’ Move" });
  expect(move.criterion).toContain("each completed pass");
  expect(move.criterion).not.toContain("multiple options");
  expect(suggestObservation({ exercise, block })).toEqual({ question: "", criterion: "" });
});

test("Use the exercise context for duels and respect a coach's explicit condition", () => {
  const duel = { principle: "1v1" };
  expect(suggestObservation({ ...duel, exercise: "Attacking" }).criterion).toContain("attacking duel");
  expect(suggestObservation({ ...duel, exercise: "Box Defending" }).criterion).toContain("defensive duel");
  const block = { coaching: "Yes if the No. 6 finds the free player in two touches." };
  expect(suggestObservation({ exercise: "4v2", principle: "Find the free player", block }).criterion)
    .toBe("Count each possession once. Yes if the No. 6 finds the free player in two touches.");
  expect(suggestObservation({ principle: "SOP with Rytm" }).criterion).toContain("two touches");
  expect(suggestObservation({ principle: "Air Gate" }).criterion).toContain("onside");
});

test("Movement after a pass, the passing foot and the first touch each get their own cue", () => {
  const exercise = "Technical & Passing";
  const block = { coaching: "Stay playable, pass to the away foot, first touch with direction, move immediately after passing to offer support." };
  const yes = principle => suggestObservation({ exercise, block, principle }).criterion;
  expect(yes("Pass n’ Move")).toContain("move immediately after passing");
  expect(yes("Pass n’ Move")).not.toContain("away foot");
  expect(yes("Passing to away foot")).toContain("pass to the away foot");
  expect(yes("Directional first touch")).toContain("first touch with direction");
  expect(yes("Split / Double")).not.toContain("Cue:");
});

test("Suggestions fit the assignment fields, including custom principles and long session titles", () => {
  const exercise = "x".repeat(120);
  const catalog = [periodizationTeamPrinciplesBySubPhase, periodizationMiniGamePrinciplesBySubPhase];
  for (const principle of [...catalog.flatMap(group => Object.values(group).flat()), "y".repeat(180)]) {
    const { question, criterion } = suggestObservation({ exercise, principle, block: { coaching: "x".repeat(800) } });
    expect(question.endsWith("?")).toBe(true);
    expect(question.length).toBeLessThanOrEqual(240);
    expect(criterion).toMatch(/^Count each .*once\. Yes if/);
    expect(criterion.length).toBeLessThanOrEqual(300);
  }
});

function planningFixture() {
  const team = { id: randomUUID(), organizationId: randomUUID(), status: "active" };
  const owner = { teamId: team.id, organizationId: team.organizationId };
  const actor = { id: randomUUID(), role: "admin", status: "active" };
  const member = { ...owner, role: actor.role, relationship: "staff", status: "active", scope: "team" };
  const platform = { ok: true, actor, scope: { memberships: [member], teams: [team] } };
  const events = [], days = {}, sessions = {}, reviews = { ...owner, days: {} }, reads = [];
  const records = {
    "football-workspace-hub-v3": { workspaceAccess: {} }, "football-schedule-v1": { events },
    "football-periodization-v2": { days, periodizationDeliveryV1: reviews },
    "football-session-planner-v3": { sessions },
  };
  const ctx = { team, actor, platform, role: actor.role, date: "2027-01-04", canView: () => true,
    deps: { resolveTeam: () => owner, readRecord(key) {
      reads.push(key);
      return { ok: true, entry: { key, organizationId: "global", value: JSON.stringify(records[key]) } };
    } } };
  return { ctx, events, days, sessions, reviews, reads };
}

test("Training choices prioritize the team date, ignore rest, staff and cancelled days, and project only one plan", async () => {
  const { ctx, events, days, sessions, reviews } = planningFixture();
  const date = "2027-01-08";
  const practice = { type: "training", title: "Training", date, time: "9:00 - 09:45" };
  events.push(practice, { ...practice, date: "2027-01-03" }, { ...practice, date: ctx.date, title: "Lift" },
    { ...practice, date: "2027-01-05", title: "IDP" }, { ...practice, date: "2027-01-06" },
    { ...practice, date: "2027-01-07" }, { ...practice, date: "2027-01-10", type: "match" },
    { ...practice, date: "2027-01-11", title: "Staff conference" });
  reviews.days["2027-01-06"] = { events: [{ result: { status: "cancelled" } }] };
  days["2027-01-07"] = { daySchedule: "Off" };
  days[date] = { daySchedule: "Training", subPhases: ["Build Up"], teamPrinciples: "Width|Depth",
    miniGamePrinciples: ["Third player"], sessionNotes: "Private" };
  days["2027-01-09"] = { daySchedule: "Training", block1: "Press" };
  sessions[date] = { date, blocks: [
    { label: "Warm Up", title: "Warm up", minutes: 10 },
    { title: "4v2", minutes: 15, principles: "Play forward\nPlay forward\nSupport", postSessionNotes: "Private" },
    { title: "6v6", minutes: 20, objective: "Break the press" },
  ] };
  sessions["2027-01-12"] = { blocks: [{ title: "New exercise" }] };
  sessions["2027-01-13"] = { blocks: [{ title: "Private" }] };
  const data = await store.trainingPlan(ctx);
  expect(data.days.map(d => d.date)).toEqual(["2027-01-03", date, "2027-01-09", "2027-01-13"]);
  expect(data).toMatchObject({ date, focus: "Build Up", team: ["Width", "Depth"], miniGame: ["Third player"] });
  expect(data.blocks).toMatchObject([{ title: "4v2", time: "09:10", principles: ["Play forward", "Support"] },
    { title: "6v6", time: "09:25", objective: "Break the press" }]);
  expect(JSON.stringify(data)).not.toContain("Private");
  expect((await store.trainingPlan(ctx, "2027-01-09")).blocks).toMatchObject([{ title: "Press", source: "Periodization" }]);
  expect((await store.trainingPlan(ctx, "2027-01-06")).blocks).toEqual([]);
  ctx.date = date;
  events.push({ ...practice, time: "15:00 - 15:45" });
  expect(await store.trainingPlan(ctx)).toMatchObject({ date, time: "", blocks: [{ time: "" }, { time: "" }] });
  sessions[date].startTime = "15:00";
  expect((await store.trainingPlan(ctx)).blocks[1].time).toBe("15:25");
  ctx.date = "2027-02-01";
  expect(await store.trainingPlan(ctx)).toMatchObject({ date: ctx.date, blocks: [] });
});

test("Exercise principles stay individual, including bracketed lists, numbered duels and separate coaching notes", async () => {
  const { ctx, sessions } = planningFixture();
  sessions[ctx.date] = { blocks: [
    { title: "Passing", principles: "MG Principles: LRT (Left, Right & Through), Open body shape, 1v1 (away from toes).\nCoaching Points: Scan early, play forward." },
    { title: "Game", principles: "Team Principles: Create space, Attack the box.\nMG Principles: Pass and move, Third player." },
    { title: "Game 2", principles: "Make sure everyone is ready, reset after each goal." },
  ] };
  expect((await store.trainingPlan(ctx)).blocks).toMatchObject([
    { principles: ["LRT (Left, Right & Through)", "Open body shape", "1v1 (away from toes)"], coaching: "Scan early, play forward." },
    { principles: ["Create space", "Attack the box", "Pass and move", "Third player"] },
    { principles: [], coaching: "Make sure everyone is ready, reset after each goal." },
  ]);
});

test("Skunk Room requires the verified team and source permissions before exposing training details", async () => {
  const { ctx, reads, days, reviews } = planningFixture();
  days[ctx.date] = { daySchedule: "Training", teamPrinciples: "Support" };
  const other = { ...ctx, deps: { ...ctx.deps, resolveTeam: () => ({ teamId: randomUUID() }) } };
  expect((await store.trainingPlan(other)).days).toEqual([]);
  expect(reads).toEqual([]);
  expect((await store.trainingPlan({ ...ctx, canView: () => false })).days).toEqual([]);
  expect(reads).not.toContain("football-periodization-v2");
  reviews.teamId = randomUUID();
  await expect(store.trainingPlan(ctx)).rejects.toThrow("Invalid team plan");
});

function fixture() {
  const team = { id: randomUUID(), organizationId: randomUUID() };
  const rows = new Map();
  function staff(role) {
    return { role, actor: { id: randomUUID(), firstName: role, role, status: "active" }, team, now: Date.now(),
      deps: { readRecord: async (key, org) => ({ ok: org === team.organizationId, entry: rows.get(key) }) } };
  }
  const coach = staff("coach"), analyst = staff("analyst"), stranger = staff("analyst");
  async function send(ctx, input) {
    return store.save(ctx, input, async (entry, revision) => {
      expect(entry.organizationId).toBe(team.organizationId);
      if ((rows.get(entry.key)?.revision || 0) !== revision) return { ok: false, status: 409 };
      rows.set(entry.key, entry);
      return { ok: true, entry };
    }, async () => [{ id: analyst.actor.id, name: "Sam" }]);
  }
  const request = { type: "create", uid: randomUUID(), analystId: analyst.actor.id,
    date: "2026-11-01", exercise: "Uppspel", question: "Nådde vi sexan?" };
  return { coach, analyst, stranger, request, send, rows };
}
test("Skunks checks both participants, team, write rights, current recipient and revision", async () => {
  const { coach, analyst, stranger, request, send, rows } = fixture();
  const denied = { status: 403 };
  await expect(send(analyst, request)).rejects.toMatchObject(denied);
  await expect(send(coach, { ...request, analystId: stranger.actor.id })).rejects.toMatchObject(denied);
  const item = await send(coach, request);
  await expect(send(coach, request)).rejects.toMatchObject({ status: 409 });
  const accept = { type: "accept", id: item.id, revision: 1 };
  await expect(send(coach, accept)).rejects.toMatchObject(denied);
  await expect(send(stranger, accept)).rejects.toMatchObject(denied);
  await expect(send({ ...analyst, team: { ...coach.team, id: randomUUID() } }, accept)).rejects.toMatchObject(denied);
  await send(analyst, accept);
  const input = { type: "count", yes: true, id: item.id, revision: 2 };
  const concurrent = await Promise.allSettled([send(analyst,input), send(analyst,input)]);
  expect(concurrent.filter(r => r.status === "fulfilled")).toHaveLength(1);
  expect(concurrent.find(r => r.status === "rejected").reason.status).toBe(409);
  const read = async () => ({ ok: true, rows: [...rows.values()].map(row => ({ ...row, state_key: row.key })) });
  expect((await store.list(coach, read))[0].events).toHaveLength(1);
  await expect(store.list(stranger, read)).rejects.toMatchObject(denied);
  for (const role of ["analyst","coach","scout","player"]) {
    const actor = { ...analyst.actor, role };
    const access = { "analysis-room": { view: [role], edit: [role] } };
    expect(store.allowed(actor,access)).toBe(["analyst","coach"].includes(role));
    expect(store.allowed(actor,{})).toBe(false);
  }
});
test("Private mode has no staff targets, rejects shared writes and allows only self assignment", async () => {
  const { coach, request, send } = fixture();
  const shared = await send(coach, request);
  const ctx = { ...coach, privateOnly: true };
  expect(await store.people(ctx)).toEqual([]);
  const write = async entry => ({ ok: true, entry });
  await expect(store.save(ctx, request, write)).rejects.toMatchObject({ status: 403 });
  await expect(store.save(ctx, { id: shared.id, revision: 1, type: "cancel" }, write)).rejects.toMatchObject({ status: 403 });
  const own = await store.save(ctx, { ...request, analystId: ctx.actor.id, principle: "Third player" }, write);
  expect(own.analyst.id).toBe(own.coach.id);
  expect(own.principle).toBe("Third player");
  await expect(store.save(ctx, { ...request, analystId: ctx.actor.id, principle: "x".repeat(181) }, write))
    .rejects.toMatchObject({ status: 400 });
});

test("Only the analyst can submit; coach can decide or reassign to the same analyst", async () => {
  const { coach, analyst, stranger, request, send } = fixture();
  let task = await send(coach, { ...request, principle: "Play forward" });
  const act = (ctx,type,extra) => send(ctx,{ id: task.id, revision: task.revision, type, ...extra });
  task = await act(analyst,"accept");
  await expect(act(analyst,"send",{ summary:"Too soon" })).rejects.toMatchObject({ status: 400 });
  task = await act(analyst,"count",{ yes:false });
  task = await act(analyst,"mark");
  task = await act(analyst,"note",{ note:"Insida" });
  await expect(act(coach,"undo")).rejects.toMatchObject({ status:403 });
  await expect(act(analyst,"send",{ summary:"X", playlist:"javascript:alert(1)" })).rejects.toMatchObject({ status:400 });
  task = await act(analyst,"send",{ summary:"Öppna upp", playlist:"https://footballscience.xyz/?workspace=analysis-room&playlist=timeline:a:b" });
  expect(task.playlist).toBe("timeline:a:b");
  await expect(act(analyst,"close")).rejects.toMatchObject({ status:403 });
  task = await act(coach,"follow",{ ...request, type:"follow", analystId:stranger.actor.id, question:"Ny fråga?" });
  expect(task.analyst.id).toBe(analyst.actor.id);
  expect(task.previous[0].events[0].marked).toBe(true);
  expect(task.previous[0].principle).toBe("Play forward");
  expect(task.principle).toBe("");
  expect(task.events).toHaveLength(0);
  task = await act(coach,"cancel");
  expect(() => domain.transition(analyst,task,{ type:"accept", revision:task.revision })).toThrow();
});
