import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { normalizePeriodizationDay, periodizationTrackedFields } from "../src/modules/periodization/periodization-state.mjs";

const require = createRequire(import.meta.url);
const handler = require("../api/app-state.js");
const { recordChanges, historyView } = require("../api/_lib/periodization-history.js");
const key = "football-periodization-v2", date = "2027-01-06";
const user = "a89249b0-0b64-4c41-a22e-10d38fa89e60";
const team = "b89249b0-0b64-4c41-a22e-10d38fa89e60";
const org = "c89249b0-0b64-4c41-a22e-10d38fa89e60";
const endpoint = "/api/app-state?periodizationHistory=" + date;

async function withServer(run) {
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
    if (pathname.startsWith("/auth/v1/")) return json({ id: user, email: "hidden@example.org",
      app_metadata: { role: context.role, status: "active" },
      user_metadata: { firstName: "Sam", lastName: "Lee", role: "admin", teamId: team } });
    if (pathname.endsWith("/platform_memberships")) return json(context.member ? [{ scope: "team", status: "active",
      role: context.role, user_id: user, team_id: team, organization_id: org }] : []);
    if (pathname.endsWith("/platform_teams")) return json([{ id: team, organization_id: org, status: "active" }]);
    if (pathname.endsWith("/platform_organizations")) return json([{ id: org, status: "active" }]);
    if (pathname.endsWith("/platform_app_state_records")) {
      const filter = searchParams.get("state_key");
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
      headers: { authorization: "Bearer periodization-history-test-" + context.role },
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
  try { await run({ call, save, context, row: () => row }); }
  finally { process.env = priorEnv; global.fetch = priorFetch; }
}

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
