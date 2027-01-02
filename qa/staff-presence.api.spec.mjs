import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { activityFor } from "../src/modules/admin/admin-staff-presence.mjs";
import { staffView } from "../src/core/staff-presence.mjs";
import { defaultHubState } from "../src/core/workspace-defaults.mjs";
import { createDashboardChatPresenceRuntime } from "../src/modules/chat/dashboard-chat-presence-runtime.mjs";
const require = createRequire(import.meta.url);
const presence = require("../api/presence.js");
const directory = require("../api/admin-users.js");
const { saveSignal, readDirectory } = require("../api/_lib/staff-presence.js");

const id = n => "56006212-1111-4111-8111-" + String(n).padStart(12, "0");
const owner = id(1), coach = id(2), other = id(3), tabId = id(11);
const event = { status: "online", focused: true, tabId, sequence: 1, activityAgeMs: 1500, workspaceId: "schedule", tab: "Week" };
const actor = { id: coach };
const raw = (key, role) => ({ id: key, app_metadata: { role, status: "active" },
  user_metadata: { role: "admin", teamId: "editable" }, last_sign_in_at: "2026-11-09T09:32:00Z" });

function fixture() {
  const cfg = { SUPABASE_URL: "https://staff-presence.invalid", SUPABASE_SECRET_KEY: "test-service",
    SUPABASE_ANON_KEY: "test-anon", APP_STATE_DATABASE_MODE: "database", PLATFORM_PREVIEW_OWNER_USER_ID: owner };
  const saved = Object.fromEntries(Object.keys(cfg).map(key => [key, process.env[key]]));
  Object.assign(process.env, cfg);
  const original = globalThis.fetch;
  const records = new Map();
  const state = { records, writes: 0, failed: false, user: raw(owner, "admin"), queries: 0, unexpected: [] };
  globalThis.fetch = async (input, opts) => {
    const url = new URL(input);
    if (url.origin !== cfg.SUPABASE_URL) throw new Error("Fixture only");
    if (url.pathname === "/auth/v1/user") return Response.json(state.user);
    if (url.pathname === "/auth/v1/admin/users") return Response.json({ users: [raw(coach, "coach"), raw(other, "coach")] });
    state.queries++;
    if (url.pathname === "/rest/v1/chat_team_memberships") {
      return Response.json([owner, coach, other].map(user_id => ({
        user_id, role: "coach", team_id: id(20), relationship: "staff", status: "active", organization_id: user_id === other ? id(21) : id(22),
      })));
    }
    if (url.pathname === "/rest/v1/platform_app_state_records") {
      expect(url.searchParams.get("organization_id")).toBe("eq.staff-presence:v2");
      if (state.failed) return Response.json({}, { status: 503 });
      const key = url.searchParams.get("state_key");
      return Response.json([...records.values()].filter(row => !key || key.includes(row.state_key)));
    }
    if (url.pathname === "/rest/v1/rpc/write_platform_app_state_record") {
      const params = JSON.parse(opts.body);
      expect(params.p_organization_id).toBe("staff-presence:v2");
      expect(params.p_module_id).toBe("presence");
      const prev = records.get(params.p_state_key);
      if (params.p_expected_revision !== (prev?.revision || 0)) return Response.json([{ ...prev, applied: false }]);
      state.writes++;
      const row = { organization_id: params.p_organization_id, state_key: params.p_state_key, module_id: "presence",
        updated_by: params.p_updated_by, revision: params.p_next_revision, value: params.p_value, removed: false };
      records.set(row.state_key, row);
      return Response.json([{ ...row, applied: true }]);
    }
    state.unexpected.push(url.pathname);
    throw new Error("Unexpected route");
  };
  state.call = async (path, body) => {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    Object.assign(req, { method: body ? "POST" : "GET", url: path,
      headers: { authorization: "Bearer fixture-presence", "content-type": "application/json" } });
    let data;
    const headers = {};
    const res = { setHeader(k,v) { headers[k] = v; }, end(value) { data = JSON.parse(value); } };
    await (path.startsWith("/api/presence") ? presence : directory)(req, res);
    return { status: res.statusCode, data, headers };
  };
  state.restore = () => {
    globalThis.fetch = original;
    for (const [key,value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    expect(state.unexpected).toEqual([]);
  };
  return state;
}

test("Staff presence checks the owner afresh on every read and limits sign-in metadata", async () => {
  const f = fixture();
  try {
    const path = "/api/presence?directory=1";
    await saveSignal(actor, event);
    const ok = await f.call(path);
    expect(ok.status).toBe(200);
    expect(ok.headers["Cache-Control"]).toContain("no-store");
    expect(ok.data.entries).toMatchObject([{ userId: coach, active: true, workspaceId: "schedule", tab: "Week" }]);
    expect((await f.call("/api/admin-users")).data.users[0].lastSignInAt).toBeTruthy();
    const calls = f.queries;
    for (const candidate of [raw(owner, "coach"), raw(owner, "team-admin"), raw(owner, "club-admin"),
      raw(other, "admin"), raw(owner, "player-portal"), raw(owner, undefined),
      { ...raw(owner, "admin"), app_metadata: { role: "admin", status: "paused" } }]) {
      f.user = candidate;
      const response = await f.call(path);
      expect(response.status).toBe(403);
      expect(response.data.entries).toBeUndefined();
    }
    expect(f.queries).toBe(calls);
    f.user = raw(coach, "team-admin");
    const list = await f.call("/api/admin-users");
    expect(list.status).toBe(200);
    expect(list.data.users).toHaveLength(2);
    for (const item of list.data.users) expect(item).not.toHaveProperty("lastSignInAt");
  } finally { f.restore(); }
});

test("Chat gets only teammate dots on GET and legacy POST, no view, times, account data or typing", async () => {
  const f = fixture();
  try {
    await saveSignal({ id: owner }, event);
    await saveSignal({ id: other }, event);
    f.user = raw(coach, "coach");
    const write = await f.call("/api/presence", { ...event, userId: owner, lastSignInAt: 9201, tab: "sensitive-value",
      title: "sensitive-value", typingThreadId: "sensitive-value", url: "sensitive-value" });
    expect(write.data).toEqual({ ok: true });
    expect(JSON.stringify([...f.records.values()])).not.toContain("sensitive-value");
    for (const data of [(await f.call("/api/presence")).data,
      (await f.call("/api/presence", { status: "away", workspaceId: "sensitive-value" })).data]) {
      expect(data.entries).toHaveLength(2);
      expect(data.entries).toEqual(expect.arrayContaining([owner, coach].map(userId => ({
        userId, status: "online", updatedAt: data.updatedAt,
      }))));
    }
    const result = (await readDirectory()).entries.find(row => row.userId === coach);
    expect(result).toMatchObject({ active: true, workspaceId: "schedule", tab: "",
      lastSignInAt: Date.parse(f.user.last_sign_in_at) });
    expect(JSON.stringify([...f.records.values()])).not.toContain("sensitive-value");
  } finally { f.restore(); }
});

test("Concurrent tabs merge only their own signals, expire by interaction and ignore delayed sequences", async () => {
  const f = fixture();
  try {
    const now = Date.now();
    const latest = async () => (await readDirectory()).entries.find(row => row.userId === coach);
    const second = { ...event, tabId: id(12), workspaceId: "session-planner", tab: "Planner", activityAgeMs: 10 };
    expect(await Promise.all([saveSignal(actor, event, now - 3000), saveSignal(actor, second, now - 1000)])).toEqual([true,true]);
    expect(await latest()).toMatchObject({ active: true, tab: "Planner" });
    await saveSignal(actor, { ...event, status: "away", sequence: 3, activityAgeMs: 4500 }, now);
    await saveSignal(actor, { ...event, sequence: 2, activityAgeMs: 0 }, now);
    expect(await latest()).toMatchObject({ active: true, tab: "Planner", lastActivityAt: now - 1010 });
    expect(f.records.size).toBe(1);
    const view = await latest();
    expect(activityFor({ status: "paused" }, view, now).active).toBe(false);
    expect(activityFor({ status: "active" }, view, now + 92000).active).toBe(true);
    expect(activityFor({ status: "active" }, view, now + 120000).active).toBe(false);
    await saveSignal(actor, { ...second, sequence: 2, focused: false, activityAgeMs: null });
    expect(await latest()).toMatchObject({ active: false, workspaceId: "", tab: "", lastActivityAt: now - 1010 });
    const writes = f.writes;
    await saveSignal(actor, { ...second, sequence: 3, focused: false, activityAgeMs: null });
    expect(f.writes).toBe(writes);
    f.failed = true;
    expect(await saveSignal(actor, event)).toBe(false);
    expect((await f.call("/api/presence?directory=1")).status).toBe(503);
    expect(f.writes).toBe(writes);
  } finally { f.restore(); }
});

test("Idle tabs and focus alone never assert activity, redundant pulses stay quiet and switching accounts retires old callbacks", async () => {
  let user = { id: coach }, focused = true;
  const sent = [];
  const win = { crypto: globalThis.crypto, setInterval() {}, clearInterval() {}, setTimeout() {}, clearTimeout() {} };
  const doc = { visibilityState: "visible", hasFocus: () => focused, querySelector: () => ({ value: "week" }) };
  const runtime = createDashboardChatPresenceRuntime({
    documentRef: doc, win, getHubState: () => ({ activeWorkspaceId: "schedule" }),
    getCurrentPlatformUser: () => user, getPlatformAuthStore: () => ({
      updatePresence: async (status, body) => { sent.push({ status, body }); return { ok: true }; },
    }),
  });
  runtime.startDashboardPresenceRuntime();
  await runtime.pushDashboardPresence("online");
  expect(sent).toHaveLength(0);
  runtime.markDashboardPresenceActivity();
  await runtime.pushDashboardPresence();
  for (let n=0; n<25; n++) await runtime.pushDashboardPresence();
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toMatchObject({ tab: "Week", workspaceId: "schedule", focused: true });
  focused = false;
  await runtime.pushDashboardPresence("away", { force: true });
  await runtime.pushDashboardPresence("away", { force: true });
  expect(sent.map(item => item.status)).toEqual(["online","away"]);
  user = { id: other };
  runtime.startDashboardPresenceRuntime();
  expect(sent[0].body.isCurrent()).toBe(false);
  await runtime.pushDashboardPresence();
  expect(sent).toHaveLength(2);
});

test("All standard workspaces have a safe label. Only approved subviews can be returned", () => {
  for (const { id } of defaultHubState.workspaces) {
    const view = staffView(id, "private document");
    expect(view.workspaceId).toBe(id);
    expect(view.label).toBeTruthy();
    expect(view.tab).toBe("");
  }
  expect(staffView("https://private.invalid", "Week")).toEqual({ workspaceId: "", label: "", tab: "" });
  expect(staffView("__proto__").workspaceId).toBe("");
});

test("An out-of-order foreground signal cannot bring back an inactive tab or its view", async () => {
  const f = fixture();
  try {
    const away = { ...event, status: "away", focused: false, activityAgeMs: null };
    await saveSignal(actor, away);
    await saveSignal(actor, { ...away, sequence: 3 });
    await saveSignal(actor, { ...event, sequence: 2 });
    const latest = (await readDirectory()).entries[0];
    expect(latest).toMatchObject({ active: false, workspaceId: "", tab: "", lastActivityAt: null });
    await saveSignal(actor, { ...event, sequence: 4, activityAgeMs: 125000 });
    const idle = (await readDirectory()).entries[0];
    expect(idle).toMatchObject({ active: false, workspaceId: "", tab: "" });
    expect(activityFor({ status: "active" }, idle, Date.now()).label).toBe("Last active 2 min ago");
    expect(f.records.size).toBe(1);
  } finally { f.restore(); }
});
