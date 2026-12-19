import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { normalizePeriodizationDay, periodizationTrackedFields } from "../src/modules/periodization/periodization-state.mjs";
import { previousPlans, reuseOptions } from "../src/modules/periodization/periodization-reuse.mjs";

const require = createRequire(import.meta.url);
const handler = require("../api/app-state.js");
const { recordChanges, historyView } = require("../api/_lib/periodization-history.js");
const key = "football-periodization-v2", date = "2027-01-06";
const user = "a89249b0-0b64-4c41-a22e-10d38fa89e60";
const team = "b89249b0-0b64-4c41-a22e-10d38fa89e60";
const org = "c89249b0-0b64-4c41-a22e-10d38fa89e60";
const endpoint = "/api/app-state?periodizationHistory=" + date;

let fixtureNumber = 0;
async function withServer(run) {
  const actorId = user.slice(0, -4) + String(++fixtureNumber).padStart(4, "0");
  const priorEnv = process.env, priorFetch = global.fetch;
  process.env = { ...process.env, SUPABASE_URL: "https://example.supabase.co", APP_STATE_DATABASE_MODE: "database",
    SUPABASE_ANON_KEY: "local-anon", SUPABASE_SERVICE_ROLE_KEY: "local-server" };
  const context = { role: "coach", race: false, member: true, allowed: true, writes: 0 };
  let row = {
    organization_id: "global", state_key: key, module_id: "periodization", revision: 10,
    value: JSON.stringify({ days: { [date]: { physicalLoad: "Moderate", nutritionPlan: "Lunch", matchPhases: ["A"] },
      "2027-01-07": { sessionNotes: "Other day" } } }), metadata: { retained: true },
  };
  const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
  global.fetch = async (input, init = {}) => {
    const { pathname, searchParams } = new URL(input);
    if (pathname.startsWith("/auth/v1/")) return json({ id: actorId, email: "hidden@example.org",
      app_metadata: { role: context.role, status: "active" },
      user_metadata: { firstName: "Sam", lastName: "Lee", role: "admin", teamId: team } });
    if (pathname.endsWith("/platform_memberships")) return json(context.member ? [{ scope: "team", status: "active",
      accepted_at: "2026-01-01T12:00:00Z", role: context.role, user_id: actorId, team_id: team, organization_id: org,
      ...context.membership }] : []);
    if (pathname.endsWith("/platform_teams")) return json([{ id: team, organization_id: org, status: "active" }]);
    if (pathname.endsWith("/platform_organizations")) return json([{ id: org, status: "active" }]);
    if (pathname.endsWith("/platform_app_state_records")) {
      const filter = searchParams.get("state_key");
      if (filter === "eq.football-session-planner-v3") {
        context.sessionReads = (context.sessionReads || 0) + 1;
        return json([{ organization_id: "global", state_key: "football-session-planner-v3",
          value: JSON.stringify({ sessions: context.sessions }) }]);
      }
      if (filter === "eq.football-schedule-v1") return json([{ organization_id: "global",
        state_key: "football-schedule-v1", revision: context.scheduleRevision || 5, value: JSON.stringify({ events: context.events || [] }) }]);
      if (filter === "eq.football-workspace-hub-v3") return json([{ organization_id: "global",
        state_key: "football-workspace-hub-v3", value: JSON.stringify(context.allowed ? {} : {
          workspaceAccess: { periodization: { view: ["admin"], edit: ["admin"] } },
        }) }]);
      return json([row]);
    }
    if (pathname.endsWith("/rpc/write_platform_app_state_record")) {
      const body = JSON.parse(init.body);
      if (context.race || row.revision !== body.p_expected_revision) return json([{ ...row, applied: false }]);
      context.writes++;
      row = { ...row, value: body.p_value, revision: row.revision + 1, metadata: body.p_metadata };
      return json([{ ...row, applied: true }]);
    }
    if (pathname.startsWith("/storage/v1/object/") && (!init.method || init.method === "GET")) return json({}, 404);
    if (pathname.startsWith("/storage/")) return json({});
    return json([]);
  };
  async function call(path, body) {
    const req = { method: body ? "POST" : "GET", url: path,
      headers: { authorization: "Bearer periodization-history-test-" + actorId + context.role },
      async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    const res = { setHeader() {}, end(payload) { this.payload = JSON.parse(payload); } };
    await handler(req, res);
    return { status: res.statusCode, ...res.payload };
  }
  async function save(patch, batch = false) {
    const state = JSON.parse(row.value), day = state.days[date];
    Object.assign(day, patch);
    day.fieldUpdatedAt ||= {};
    for (const field of Object.keys(patch)) day.fieldUpdatedAt[field] = new Date(1730000000000 + row.revision).toISOString();
    const value = JSON.stringify(state);
    const result = await call("/api/app-state", batch ? { entries: { [key]: value }, metadata: { [key]: { revision: row.revision } } }
      : { key, value, metadata: { revision: row.revision, periodizationHistoryV1: ["spoof"] } });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, status: 200 });
    expect(JSON.stringify(result)).not.toContain("periodizationHistoryV1");
  }
  try { await run({ call, save, context, actorId, row: () => row }); }
  finally { process.env = priorEnv; global.fetch = priorFetch; }
}

test("Insights: only the mapped team's active Coach can read a single day's saved block notes", () =>
  withServer(async ({ call, context }) => {
    const path = "/api/app-state?periodizationInsights=" + date;
    context.sessions = {
      [date]: { date, blocks: [
        { label: "Block 1", title: "Build", postSessionNotes: "  Press <early>  ", tacticalFrames: ["private"] },
        { title: "No note", postSessionNotes: " " },
        { label: "Block 3", title: "Transition", postSessionNotes: "Next day" },
      ] },
      "2027-01-07": { blocks: [{ postSessionNotes: "Other day" }] },
    };
    expect((await call(path, { key, value: "{}" })).status).toBe(405);
    expect((await call(path + "&keys=" + key)).status).toBe(400);
    expect((await call(path + "&periodizationInsights=" + date)).status).toBe(400);
    expect((await call(path.replace(date, "2027-02-29"))).status).toBe(400);
    for (const role of ["admin", "team-admin", "club-admin", "performance", "medical", "analyst", "scout", "guest"]) {
      context.role = role;
      expect((await call(path)).status).toBe(403);
    }
    context.role = "coach";
    for (const membership of [{ status: "paused" }, { role: "analyst" }, { scope: "club" },
      { accepted_at: null }, { organization_id: team }, { team_id: org }]) {
      context.membership = membership;
      expect((await call(path)).status).toBe(403);
    }
    context.membership = {};
    context.allowed = false;
    expect((await call(path)).status).toBe(403);
    expect(context.sessionReads).toBeUndefined();
    context.allowed = true;
    expect(await call(path)).toEqual({ ok: true, status: 200, date, notes: [
      { label: "Block 1", title: "Build", note: "Press <early>" },
      { label: "Block 3", title: "Transition", note: "Next day" },
    ] });
    context.sessions[date].date = "2027-01-07";
    expect((await call(path)).status).toBe(503);
    delete context.sessions[date];
    expect((await call(path)).notes).toEqual([]);
    expect(context.writes).toBe(0);
  }));

test("Periodization: one confirmed save, one entry; restore only load over newer nutrition and reject replay", () =>
  withServer(async ({ call, save, context, row }) => {
    expect(await call(endpoint)).toMatchObject({ status: 200, items: [], canRestore: true });
    await save({ physicalLoad: "Hard", matchPhases: ["B", "C"] });
    const first = await call(endpoint);
    expect(first.items).toHaveLength(1);
    expect(first.items[0]).toMatchObject({ name: "Sam Lee", role: "coach", changes: [
      { field: "physicalLoad", before: "Moderate", after: "Hard" },
      { field: "matchPhases", before: ["A"], after: ["B", "C"] },
    ] });
    expect(JSON.stringify(first)).not.toMatch(/Other day|hidden@|spoof|a89249b0/);
    const command = { field: "physicalLoad", revision: 11, expected: first.current.physicalLoad.version };
    context.role = "performance";
    await save({ nutritionPlan: "Pasta" }, true);
    expect(await call(endpoint)).toMatchObject({ canRestore: false });
    expect((await call(endpoint, command)).status).toBe(403);
    context.role = "coach";
    const saved = JSON.parse(row().value);
    expect(await call(endpoint, command)).toMatchObject({ status: 200, savedRevision: 13 });
    const after = JSON.parse(row().value);
    expect(after.days[date].physicalLoad).toBe("Moderate");
    expect(after.days[date].nutritionPlan).toBe("Pasta");
    saved.days[date].physicalLoad = "Moderate";
    saved.days[date].fieldUpdatedAt.physicalLoad = after.days[date].fieldUpdatedAt.physicalLoad;
    expect(after).toEqual(saved);
    expect(row().metadata.retained).toBe(true);
    const history = await call(endpoint);
    expect(history.items).toHaveLength(3);
    expect(history.items[0]).toMatchObject({ restored: true, changes: [{ field: "physicalLoad", before: "Hard", after: "Moderate" }] });
    expect(history.items[1].role).toBe("performance");
    expect((await call(endpoint, command)).status).toBe(409);
    expect(context.writes).toBe(3);
    const standard = await call("/api/app-state?fresh=1&keys=" + key);
    expect(standard.status).toBe(200);
    expect(JSON.stringify(standard)).not.toMatch(/periodizationHistoryV1|Sam Lee/);
  }));

test("Periodization: same-field ABA, stale CAS, forged payloads and invalid scope fail closed", () =>
  withServer(async ({ call, save, context }) => {
    await save({ physicalLoad: "Hard" });
    const command = { revision: 11, field: "physicalLoad", expected: (await call(endpoint)).current.physicalLoad.version };
    expect((await call(endpoint, { ...command, before: "Forged" })).status).toBe(400);
    expect((await call(endpoint, { ...command, field: "__proto__" })).status).toBe(400);
    expect((await call(endpoint.replace(date, "2027-02-29"))).status).toBe(400);
    expect((await call(endpoint.replace(date, "2027-01-07"), command)).status).toBe(409);
    context.race = true;
    expect((await call(endpoint, command)).status).toBe(409);
    context.race = false;
    await save({ physicalLoad: "Low" });
    await save({ physicalLoad: "Hard" });
    expect((await call(endpoint, command)).status).toBe(409);
    await save({ physicalLoad: "Hard" });
    expect((await call(endpoint)).items).toHaveLength(3);
    context.member = false;
    expect((await call(endpoint)).status).toBe(403);
    expect((await call(endpoint, command)).status).toBe(403);
    context.member = true;
    context.allowed = false;
    expect((await call(endpoint)).status).toBe(403);
    expect(context.writes).toBe(4);
  }));

test("Periodization: ignore default values, bound recent history, retain a cleared field's prior value", () => {
  let previous = null;
  for (let i = 1; i <= 55; i++) {
    const entry = { revision: i, updatedAt: new Date().toISOString(), value: JSON.stringify({ days: { [date]: {
      sessionType: "Training", nutritionPlan: i === 55 ? "" : String(i), fieldUpdatedAt: { nutritionPlan: new Date().toISOString() },
    } } }) };
    entry.metadata = recordChanges({ entry, previous, actor: { id: user }, fields: periodizationTrackedFields, normalize: normalizePeriodizationDay });
    previous = entry;
  }
  const view = historyView(previous, date, normalizePeriodizationDay, false);
  expect(view.items).toHaveLength(50);
  expect(view.items[0].changes).toEqual([{ field: "nutritionPlan", before: "54", after: "" }]);
});

const earlier = "2026-12-30";
const reusePath = "/api/app-state?periodizationReuse=" + date;
const training = { daySchedule: "Training", sessionType: "Training", matchDay: "Match Day -3" };
const tactical = { matchPhases: ["In Possession"], subPhases: ["Build Up"],
  teamPrinciples: ["Find space"], miniGamePrinciples: ["Drive past press"] };
const source = { ...training, ...tactical, pitchSize: "MSG", physicalLoad: "Hard", gkFocus: "Distribution",
  nutritionPlan: "Lunch", sessionNotes: "Private", block1: "Other exercise", preTrainingVideo: "Review" };
const target = { ...training, nutritionPlan: "Pasta", physicalLoad: "Moderate", block1: "Keep", sessionNotes: "Stay" };
const command = { revision: 10, from: earlier, choices: [{ id: "focus", fields: tactical }, { id: "pitchSize", fields: { pitchSize: "MSG" } }] };
function seed(row, current = target) {
  row().value = JSON.stringify({ days: { [earlier]: source, [date]: current }, importVersion: "seed" });
}

test("Reuse plan ranks the same MD first across years and protects existing tactical parents", () => {
  const days = { [date]: target, [earlier]: source, "2027-01-03": { ...source, matchDay: "Match Day +1" },
    "2027-01-04": { ...source, sessionType: "Off" }, "2027-01-05": { ...source, matchDay: "Match Day" },
    "2027-01-07": source, "2026-11-31": source };
  const plans = previousPlans({ selectedDate: date, days }, d => days[d]);
  expect(plans.map(p => p.from)).toEqual([earlier, "2027-01-03"]);
  expect(plans[0].options.map(o => o.id)).toEqual(["focus", "gkFocus", "pitchSize"]);
  expect(reuseOptions(source, { ...target, matchPhases: ["Set Pieces"] }).map(o => o.id)).toEqual(["gkFocus", "pitchSize"]);
  const options = reuseOptions(source, { ...target, matchPhases: tactical.matchPhases, physicalLoad: "" });
  expect(options[0].fields).not.toHaveProperty("matchPhases");
  expect(options.at(-1).fields).toEqual({ physicalLoad: "Hard" });
  expect(reuseOptions(source, { ...target, daySchedule: "Off" })).toEqual([]);
});

test("Reuse plan writes only selected empty fields once, with atomic history and own-action undo", () =>
  withServer(async ({ call, context, row, actorId }) => {
    seed(row);
    const response = await call(reusePath, command);
    expect(response, JSON.stringify(response)).toEqual({ status: 200, ok: true, date, savedRevision: 11,
      fields: { ...tactical, pitchSize: "MSG" } });
    const after = JSON.parse(row().value);
    expect(after.days[earlier]).toEqual(source);
    expect(after.days[date]).toEqual({ ...target, ...response.fields, fieldUpdatedAt: expect.any(Object) });
    expect(Object.keys(after.days[date].fieldUpdatedAt).sort()).toEqual(Object.keys(response.fields).sort());
    const history = await call(endpoint);
    expect(history.items).toHaveLength(1);
    expect(history.items[0].reusedFrom).toBe(earlier);
    expect(history.items[0].changes).toHaveLength(5);
    expect((await call(reusePath, command)).status).toBe(409);
    expect((await call(reusePath, { ...command, revision: 11 })).status).toBe(409);
    const undo = { undo: true, revision: 11 };
    row().metadata.periodizationHistoryV1[0].actorId = "different";
    expect((await call(reusePath, undo)).status).toBe(409);
    row().metadata.periodizationHistoryV1[0].actorId = actorId;
    expect(await call(reusePath, undo)).toMatchObject({ status: 200, savedRevision: 12 });
    expect(JSON.parse(row().value).days[date]).toMatchObject({ ...target, matchPhases: [], subPhases: [],
      teamPrinciples: [], miniGamePrinciples: [], pitchSize: "" });
    expect((await call(endpoint)).items[0].undidReuse).toBe(earlier);
    expect((await call(reusePath, undo)).status).toBe(409);
    expect(context.writes).toBe(2);
  }));

test("Reuse rejects stale, forged, unscoped or read-only attempts and preserves concurrent changes", () =>
  withServer(async ({ call, context, row }) => {
    seed(row);
    expect((await call(reusePath)).status).toBe(405);
    expect((await call(reusePath, { ...command, from: date })).status).toBe(400);
    for (const fields of [{ nutritionPlan: "Forged" }, { pitchSize: "SSG" }, { physicalLoad: "Hard" }]) {
      const choices = [{ id: Object.keys(fields)[0], fields }];
      expect((await call(reusePath, { ...command, choices })).status).toBe(409);
    }
    context.race = true;
    expect((await call(reusePath, command)).status).toBe(409);
    context.race = false;
    context.member = false;
    expect((await call(reusePath, command)).status).toBe(403);
    context.member = true;
    context.allowed = false;
    expect((await call(reusePath, command)).status).toBe(403);
    context.allowed = true;
    context.role = "analyst";
    expect((await call(reusePath, command)).status).toBe(403);
    expect(context.writes).toBe(0);
    expect(JSON.parse(row().value).days[date]).toEqual(target);
  }));

test("Reuse on an unsaved scheduled day preserves schedule defaults; later edits stop undo", () =>
  withServer(async ({ call, context, row, save }) => {
    row().value = JSON.stringify({ days: { [earlier]: source } });
    expect((await call(reusePath, command)).status).toBe(409);
    context.events = [{ type: "training", date }];
    expect((await call(reusePath, command)).status).toBe(200);
    expect(JSON.parse(row().value).days[date]).toMatchObject({ daySchedule: "Training", physicalLoad: "Moderate", ...tactical });
    expect(JSON.parse(row().value).days[date].matchDay).toBe("");
    await save({ nutritionPlan: "Late entry" });
    expect((await call(reusePath, { revision: 11, undo: true })).status).toBe(409);
    expect(JSON.parse(row().value).days[date].nutritionPlan).toBe("Late entry");
  }));

const templatesPath = "/api/app-state?periodizationTemplates=";
const originalWeek = templatesPath + "2026-12-28", newWeek = templatesPath + "2027-01-04";
const saveWeek = { revision: 10, scheduleRevision: 5, action: "save", name: "Saturday press" };
function seedWeek(row, context) {
  context.events = [{ type: "match", date: "2027-01-02" }, { type: "match", date: "2027-01-10" },
    { type: "training", date: "2027-01-08" }, { type: "travel", date: "2027-01-09" }];
  row().value = JSON.stringify({ days: {
    [earlier]: source, "2026-12-31": source, "2027-01-01": source, [date]: target,
    "2027-01-07": { ...target, physicalLoad: "", pitchSize: "SSG" }, "2027-01-09": target,
  } });
}

test("Week templates: freeze private slots, shift Sat to Sun, skip travel, undo a single atomic revision", () =>
  withServer(async ({ call, context, row }) => {
    seedWeek(row, context);
    const saved = await call(originalWeek, saveWeek);
    expect(saved).toMatchObject({ status: 200, savedRevision: 11, id: expect.any(String) });
    const plan = JSON.parse(row().value);
    plan.days[earlier].pitchSize = "BSG";
    row().value = JSON.stringify(plan);
    const view = await call(newWeek);
    expect(view.templates).toHaveLength(1);
    expect(view.templates[0].slots[-3]).toEqual({ ...tactical, pitchSize: "MSG", physicalLoad: "Hard" });
    expect(JSON.stringify(view)).not.toMatch(/Pasta|Private|Other exercise|a89249b0|Lunch|Distribution/);
    const apply = { revision: 11, scheduleRevision: 5, action: "apply", id: saved.id, groups: ["focus", "pitchSize", "physicalLoad"] };
    const result = await call(newWeek, apply);
    expect(result).toMatchObject({ status: 200, savedRevision: 12 });
    expect(result.patches).toEqual({ "2027-01-07": { ...tactical, physicalLoad: "Hard" },
      "2027-01-08": { ...tactical, pitchSize: "MSG" } });
    const after = JSON.parse(row().value).days;
    expect(after[date]).toEqual(target);
    expect(after["2027-01-07"]).toMatchObject({ nutritionPlan: "Pasta", pitchSize: "SSG", sessionNotes: "Stay" });
    expect(after["2027-01-08"].physicalLoad).toBe("Moderate");
    expect(after["2027-01-09"]).toEqual(target);
    const history = await call(endpoint.replace(date, "2027-01-07"));
    expect(history.items[0].weekAction).toBe("apply");
    expect(JSON.stringify(history)).not.toContain(saveWeek.name);
    const undo = { action: "undo", revision: 12, scheduleRevision: 5 };
    expect((await call(originalWeek, undo)).status).toBe(409);
    expect((await call(newWeek, undo)).status).toBe(200);
    expect(JSON.parse(row().value).days["2027-01-07"]).toMatchObject({ matchPhases: [], physicalLoad: "", pitchSize: "SSG" });
    expect(JSON.parse(row().value).days["2027-01-08"]).toMatchObject({ subPhases: [], pitchSize: "" });
    expect((await call(newWeek, undo)).status).toBe(409);
    expect(context.writes).toBe(3);
  }));

test("Week templates: no private sync data, client overwrite, cross-owner access or stale undo", () =>
  withServer(async ({ call, row, context, save }) => {
    seedWeek(row, context);
    const { id } = await call(originalWeek, saveWeek);
    const plan = JSON.parse(row().value);
    plan.microcycleTemplatesV1.push({ owner: "other", id: "other", name: "Secret", slots: {} });
    row().value = JSON.stringify(plan);
    expect((await call(newWeek)).templates.map(t => t.id)).toEqual([id]);
    const read = await call("/api/app-state?keys=" + key + "&fresh=1");
    expect(read.entries[key]).toContain("Pasta");
    expect(JSON.stringify(read)).not.toContain("microcycleTemplatesV1");
    const write = await call("/api/app-state", { key, metadata: { revision: 11 },
      value: JSON.stringify({ ...plan, microcycleTemplatesV1: [] }) });
    expect(write.status).toBe(200);
    expect(JSON.stringify(write)).not.toContain("microcycleTemplatesV1");
    expect(JSON.parse(row().value).microcycleTemplatesV1).toEqual(plan.microcycleTemplatesV1);
    const apply = { action: "apply", revision: 12, scheduleRevision: 5, id, groups: ["focus"] };
    expect((await call(newWeek, { ...apply, id: "other" })).status).toBe(409);
    expect((await call(newWeek, { ...apply, groups: ["nutritionPlan"] })).status).toBe(400);
    expect((await call(newWeek, apply)).status).toBe(200);
    await save({ nutritionPlan: "Keep this" }, true);
    expect((await call(newWeek, { action: "undo", revision: 13, scheduleRevision: 5 })).status).toBe(409);
    expect((await call(newWeek, { action: "delete", id, revision: 14, scheduleRevision: 5 })).status).toBe(200);
    expect(JSON.parse(row().value).microcycleTemplatesV1.map(t => t.id)).toEqual(["other"]);
    expect(JSON.parse(row().value).days[date].nutritionPlan).toBe("Keep this");
  }));

test("Week templates: reject ambiguous calendars, MD conflicts, denied access and concurrent edits", () =>
  withServer(async ({ call, context, row }) => {
    seedWeek(row, context);
    expect((await call(templatesPath + date)).status).toBe(400);
    expect((await call(templatesPath + "2027-01-18")).days).toEqual([]);
    context.events.push(context.events[0]);
    expect((await call(originalWeek, saveWeek)).status).toBe(400);
    context.events.pop();
    const { id } = await call(originalWeek, saveWeek);
    const plan = JSON.parse(row().value);
    plan.days["2027-01-07"].fieldUpdatedAt = { matchDay: new Date().toISOString() };
    plan.days["2027-01-07"].matchDay = "Match Day -1";
    row().value = JSON.stringify(plan);
    expect((await call(newWeek)).days[3].eligible).toBe(false);
    const apply = { revision: 11, scheduleRevision: 5, action: "apply", id, groups: ["focus"] };
    context.race = true;
    expect((await call(newWeek, apply)).status).toBe(409);
    context.race = false;
    context.scheduleRevision = 6;
    expect((await call(newWeek, apply)).status).toBe(409);
    context.role = "analyst";
    expect((await call(newWeek)).status).toBe(403);
    expect((await call(newWeek, apply)).status).toBe(403);
    expect(context.writes).toBe(1);
  }));

const focusPath = "/api/app-state?periodizationFocus=2027-01-04";
const addFocus = { date, action: "add", revision: 10, scheduleRevision: 5, label: "High Press" };
const undoFocus = { date, action: "undo", revision: 11, scheduleRevision: 5 };
const session = { type: "training", date, title: "Training", time: "10:00" };

test("Delivery: freeze the first plan, isolate daily outcomes, audit corrections and undo without changing plan fields", () =>
  withServer(async ({ call, context, row, save }) => {
    const date = "2024-01-03", path = "/api/app-state?periodizationDelivery=2024-01-01";
    const command = { date, revision: 10, scheduleRevision: 5, action: "confirm", delivered: ["High Press", "Box Defending"] };
    const state = JSON.parse(row().value);
    const plan = ["High Press", "Defensive Transition"];
    state.days[date] = { daySchedule: "Training", subPhases: plan };
    row().value = JSON.stringify(state);
    const snapshot = () => JSON.parse(row().value);
    context.events = [{ ...session, date }, { ...session, date, time: "12:30" }, { ...session, date: "2024-01-04", title: "Gym" }];
    expect((await call(path)).days).toEqual([expect.objectContaining({ date, multiple: true, review: null, plan })]);
    expect(await call(path, command)).toMatchObject({ savedRevision: 11, review: { name: "Sam Lee",
      result: { status: "adjusted", delivered: command.delivered } } });
    expect(snapshot().days).toEqual(state.days);
    expect((await call(path, command)).status).toBe(409);
    const undo = { action: "undo", date, revision: 11, scheduleRevision: 5 };
    const stored = snapshot();
    const record = stored.periodizationDeliveryV1.days[date];
    const author = record.events[0].actorId;
    record.events[0].actorId = "different";
    row().value = JSON.stringify(stored);
    expect((await call(path, undo)).status).toBe(409);
    record.events[0].actorId = author;
    row().value = JSON.stringify(stored);
    expect(await call(path, undo)).toMatchObject({ savedRevision: 12, review: { undo: true, result: null } });
    expect((await call(path)).days[0].review).toBeNull();
    expect((await call(path, { ...command, delivered: plan, revision: 12 })).review.result.status).toBe("same");
    expect(snapshot().days).toEqual(state.days);
    const newer = JSON.parse(row().value);
    newer.days[date].subPhases = ["Build Up"];
    row().value = JSON.stringify(newer);
    await save({ nutritionPlan: "Pasta" });
    const changed = snapshot().days;
    const cancelled = { ...undo, action: "cancel", revision: 14 };
    expect((await call(path, cancelled)).review.result.status).toBe("cancelled");
    expect((await call(path, { ...undo, revision: 15 })).review.result).toEqual({ status: "same", delivered: plan });
    const result = await call(path);
    expect(result.days[0]).toMatchObject({ plan, changed: true, canUndo: false });
    expect(result.days[0].history).toHaveLength(5);
    expect(JSON.stringify(result)).not.toMatch(/actorId|Pasta|hidden@/);
    expect(snapshot().days).toEqual(changed);
    expect(row().metadata.retained).toBe(true);
    const privateReview = snapshot().periodizationDeliveryV1;
    expect(privateReview.days[date].events).toHaveLength(5);
    context.role = "performance";
    const shared = await call("/api/app-state?fresh=1&keys=" + key);
    expect(JSON.stringify(shared)).not.toMatch(/periodizationDelivery|Box Defending|Sam Lee/);
    const forged = { ...JSON.parse(shared.entries[key]), periodizationDeliveryV1: { days: {} } };
    const write = await call("/api/app-state", { key, value: JSON.stringify(forged), metadata: { revision: 16 } });
    expect(write.status).toBe(200);
    expect(JSON.stringify(write)).not.toMatch(/periodizationDelivery|Box Defending|Sam Lee/);
    expect(snapshot().periodizationDeliveryV1).toEqual(privateReview);
  }));

test("Delivery: deny other roles, stale weeks, invalid inputs, unscheduled or future dates and concurrent writes", () =>
  withServer(async ({ call, context, row }) => {
    const path = "/api/app-state?periodizationDelivery=2024-01-01", date = "2024-01-03";
    const command = { date, revision: 10, scheduleRevision: 5, action: "confirm", delivered: ["High Press"] };
    const before = row().value;
    context.events = [{ ...session, date }, { ...session, date: "2099-01-06" }];
    for (const role of ["performance", "admin", "analyst", "guest", "team-admin"]) {
      context.role = role;
      expect((await call(path)).status).toBe(403);
      expect((await call(path, command)).status).toBe(403);
    }
    context.role = "coach";
    for (const membership of [{ team_id: org }, { accepted_at: null }, { status: "paused" }, { role: "performance" }]) {
      context.membership = membership;
      expect((await call(path, command)).status).toBe(403);
    }
    context.membership = {};
    context.allowed = false;
    expect((await call(path, command)).status).toBe(403);
    context.allowed = true;
    expect((await call(path + "&keys=" + key)).status).toBe(400);
    expect((await call(path.replace("2024-01-01", "2099-01-05"), { ...command, date: "2099-01-06" })).status).toBe(400);
    for (const patch of [{ delivered: ["Fake"] }, { delivered: ["High Press", "High Press"] }, { plan: [] },
      { date: "2024-01-04" }, { action: "cancel" }, { action: "add" }]) {
      expect((await call(path, { ...command, ...patch })).status).toBe(400);
    }
    expect((await call(path, { ...command, scheduleRevision: 4 })).status).toBe(409);
    context.race = true;
    expect((await call(path, command)).status).toBe(409);
    expect(context.writes).toBe(0);
    expect(row().value).toBe(before);
  }));

test("Focus: one date per double session, append and undo both phases with versioned history", () =>
  withServer(async ({ call, context, row }) => {
    context.events = [session, { ...session, time: "16:00" }, { type: "match", date: "2027-01-09" }];
    const state = JSON.parse(row().value);
    const original = state.days[date] = { ...state.days[date], matchPhases: ["In Possession"], subPhases: ["Build Up"],
      teamPrinciples: ["Keep"], miniGamePrinciples: ["Keep too"], sessionNotes: "Private" };
    row().value = JSON.stringify(state);
    const view = await call(focusPath);
    expect(view).toMatchObject({ status: 200, canUndo: true, revision: 10, scheduleRevision: 5 });
    expect(view.days).toEqual([{ date, md: "MD-3", matchPhases: ["In Possession"], subPhases: ["Build Up"] }]);
    const patches = { [date]: { matchPhases: ["In Possession", "Out of Possession"], subPhases: ["Build Up", "High Press"] } };
    expect(await call(focusPath, addFocus)).toMatchObject({ status: 200, savedRevision: 11, patches });
    const changed = JSON.parse(row().value);
    expect(changed.days[date]).toMatchObject({ ...original, ...patches[date] });
    expect(changed.days["2027-01-07"]).toEqual(state.days["2027-01-07"]);
    expect(Object.keys(changed.days[date].fieldUpdatedAt).sort()).toEqual(["matchPhases", "subPhases"]);
    expect((await call(endpoint)).items[0].weekAction).toBe("focus");
    expect((await call(focusPath, { ...addFocus, revision: 11 })).status).toBe(409);
    const event = row().metadata.periodizationHistoryV1[0];
    const author = event.actorId;
    event.actorId = "another";
    expect((await call(focusPath, undoFocus)).status).toBe(409);
    event.actorId = author;
    expect(await call(focusPath, undoFocus)).toMatchObject({ status: 200, savedRevision: 12 });
    expect(JSON.parse(row().value).days[date]).toMatchObject(original);
    expect((await call(endpoint)).items[0].weekAction).toBe("undoFocus");
    expect((await call(focusPath, undoFocus)).status).toBe(409);
    expect((await call(focusPath, { ...addFocus, label: "Creating Phase", revision: 12 })).patches)
      .toEqual({ [date]: { subPhases: ["Build Up", "Creating Phase"] } });
    expect(context.writes).toBe(3);
  }));

test("Focus: protect non-training, scope, fields, conflicting Schedule and plan revision", () =>
  withServer(async ({ call, context, row }) => {
    const before = row().value;
    for (const event of [null, { ...session, title: "IDP" }, { ...session, title: "Gym" },
      ...["off", "match", "recovery", "travel"].map(type => ({ ...session, type }))]) {
      context.events = event ? [event] : [];
      expect((await call(focusPath)).days).toEqual([]);
      expect((await call(focusPath, addFocus)).status).toBe(400);
    }
    context.events = [session, { ...session, date: "2027-01-13" }];
    expect((await call(focusPath + "&periodizationHistory=" + date)).status).toBe(400);
    for (const change of [{ label: "Not in catalog" }, { date: "2027-01-13" }, { nutritionPlan: "Replace" }, { action: "save" }]) {
      expect((await call(focusPath, { ...addFocus, ...change })).status).toBe(400);
    }
    expect((await call(focusPath, { ...addFocus, revision: 9 })).status).toBe(409);
    context.scheduleRevision = 6;
    expect((await call(focusPath, addFocus)).status).toBe(409);
    context.scheduleRevision = 5;
    context.race = true;
    expect((await call(focusPath, addFocus)).status).toBe(409);
    context.race = false;
    context.member = false;
    expect((await call(focusPath, addFocus)).status).toBe(403);
    context.member = true;
    context.role = "analyst";
    expect((await call(focusPath)).status).toBe(403);
    expect((await call(focusPath, addFocus)).status).toBe(403);
    expect(context.writes).toBe(0);
    expect(row().value).toBe(before);
  }));
