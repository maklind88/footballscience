import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import push from "../api/_lib/staff-reminder-push.js";
import projection from "../api/_lib/staff-reminder-events.js";

const uuid = n => "11223344-1234-4000-8000-" + String(n).padStart(12, "0");
const actor = { id: uuid(1), status: "active", role: "coach" };
const team = { id: uuid(2), organizationId: uuid(3) };
const body = { teamId: team.id, subscriptionId: uuid(4) };
const a = "a".repeat(64), b = "b".repeat(64);

function fixture() {
  const state = { time: 123456, device: { user_id: actor.id, id: body.subscriptionId,
    endpoint: "https://example.test/device", auth_key: "auth", p256dh_key: "key" },
    row: null, events: [a], messages: [], ctx: { actor, team } };
  const deps = {
    now: () => state.time,
    rows: async (table, query) => {
      if (table === "chat_push_subscriptions") {
        expect(query).toMatchObject({ permission: "eq.granted", enabled: "is.true", revoked_at: "is.null",
          user_id: "eq." + actor.id, id: "eq." + body.subscriptionId });
        return { ok: true, rows: state.device ? [state.device] : [] };
      }
      expect(table).toBe("platform_app_state_records");
      return { ok: true, rows: state.row ? [{ state_key: state.row.key, organization_id: state.row.organizationId }] : [] };
    },
    staff: async (user, request) => user.id === actor.id && request === team.id ? state.ctx : null,
    context: async () => state.ctx,
    events: async () => ({ events: state.events, partial: state.partial }),
    read: async () => ({ ok: true, entry: state.row }),
    write: async (row, rev) => {
      if ((state.row?.revision ?? 0) !== rev) return { ok: false, status: 409 };
      state.row = row;
      return { ok: true, entry: row };
    },
    sendNotification: async (device, data, options) => {
      state.messages.push({ device, data, options });
      if (state.fail) throw new Error("No provider confirmation");
    },
  };
  const preference = (enabled, user = actor, input = body) => push.staffReminderPreference(user, input, enabled, deps);
  return { state, deps, preference, tick: () => push.dispatchStaffReminders(deps) };
}

test("Existing reminders are silent, concurrent minute runs coalesce additions and unsubscribe wins", async () => {
  const { preference, tick, state } = fixture();
  expect(await preference(null)).toEqual({ ok: true, enabled: false });
  expect(state.row).toBeNull();
  expect(await preference(true)).toEqual({ ok: true, enabled: true });
  expect(state.row.organizationId).toBe(team.organizationId);
  expect((await tick()).quiet).toBe(1);
  state.events = [a, b, "c".repeat(64)];
  const runs = await Promise.all([tick(), tick()]);
  expect(runs[0].sent + runs[1].sent).toBe(1);
  expect(state.messages).toHaveLength(1);
  const { data, options } = state.messages[0];
  expect(data).toEqual({ schema: "footballscience-staff-push-v1", kind: "reminder",
    tag: "footballscience-reminder-" + options.topic });
  expect(options.topic).toMatch(/^[a-f0-9]{32}$/);
  state.partial = true;
  state.events = [];
  expect((await tick()).partial).toBe(1);
  state.events = [a, b];
  state.partial = false;
  expect((await tick()).quiet).toBe(1);
  expect(await preference(false)).toEqual({ ok: true, enabled: false });
  state.events.push("d".repeat(64));
  expect((await tick()).skipped).toBe(1);
  expect(state.messages).toHaveLength(1);
});

test("Reminder topics describe only fresh items and never expose a private, mixed or unknown category", async () => {
  for (const [kinds, expected] of [
    [["schedule"], "schedule"], [["task", "task"], "task"], [["training"], "training"],
    [["idp"], "idp"], [["medical-followup"], undefined], [["schedule", "reminder"], undefined],
    [["task", "training"], undefined], [["arbitrary text"], undefined],
  ]) {
    const { preference, tick, state, deps } = fixture();
    await preference(true);
    const categories = new Map([[a, "reminder"], ...kinds.map((k, i) => [String(i).repeat(64), k])]);
    deps.events = async () => ({ events: [...categories.keys()], partial: false, categories });
    expect((await tick()).sent).toBe(1);
    expect(state.messages[0].data.category).toBe(expected);
    expect(Object.keys(JSON.parse(state.row.value)).sort()).toEqual(["known", "lease"]);
  }
});

test("No send on revoked device, foreign user, team change, ambiguous snapshot or corrupt delivery record", async () => {
  const { preference, tick, state } = fixture();
  expect((await preference(true, { ...actor, playerOnly: true })).status).toBe(403);
  expect((await preference(true, { ...actor, id: uuid(11) })).status).toBe(403);
  expect((await preference(true, actor, { ...body, teamId: uuid(10) })).status).toBe(403);
  state.partial = true;
  expect((await preference(true)).status).toBe(503);
  expect(state.row).toBeNull();
  state.partial = false;
  expect((await preference(true)).ok).toBe(true);
  state.events.push(b);
  state.ctx = { actor, team: { ...team, organizationId: uuid(5) } };
  expect((await tick()).skipped).toBe(1);
  state.ctx = null;
  expect((await tick()).skipped).toBe(1);
  state.ctx = { actor, team };
  state.device.user_id = uuid(5);
  expect((await tick()).skipped).toBe(1);
  state.device = null;
  expect((await tick()).skipped).toBe(1);
  state.row.value = "{}";
  expect((await tick()).failed).toBe(1);
  expect(state.messages).toEqual([]);
});

test("No delivery when opt-out occurs during a feed read", async () => {
  const { deps, preference, tick, state } = fixture();
  expect((await preference(true)).ok).toBe(true);
  deps.events = async () => {
    await preference(false);
    return { events: [b] };
  };
  expect((await tick()).skipped).toBe(1);
  expect(state.messages).toHaveLength(0);
  expect((await preference(null)).enabled).toBe(false);
});

test("Unconfirmed delivery retries with the same topic after the lease and settles once", async () => {
  const { preference, tick, state } = fixture();
  await preference(true);
  state.events = [b];
  state.fail = true;
  expect((await tick()).failed).toBe(1);
  expect((await tick()).skipped).toBe(1);
  state.time += 91000;
  state.fail = false;
  expect((await tick()).sent).toBe(1);
  expect((await tick()).quiet).toBe(1);
  expect(state.messages).toHaveLength(2);
  expect(state.messages[0]).toEqual(state.messages[1]);
});

test("Reminder context fails closed without a current matching Staff role", async () => {
  const context = async (user, teamId) => ({ user, teamId });
  const read = async () => ({ ok: true, actor: { ...actor, bootstrapRole: actor.role } });
  const invoke = scope => projection.reminderContext(actor.id, team.id, scope, context);
  expect(await invoke(read)).toMatchObject({ user: actor, teamId: team.id });
  const department = JSON.stringify(["", "club-ncc", "team-ncc-first", "football"]);
  const moved = async () => ({ ok: true, actor: { ...actor, bootstrapRole: actor.role, staffDepartment: department } });
  expect((await invoke(moved)).user.staffDepartment).toBe(department);
  expect(await projection.reminderContext(actor.id, team.id, moved, async () => ({ homeHidden: true }))).toBeNull();
  const foreign = { ok: true, actor: { ...actor, bootstrapRole: "admin" },
    scope: { teams: [{ ...team, status: "active" }], organizations: [{ id: team.organizationId, status: "active" }],
      memberships: [{ status: "active", teamId: team.id, role: actor.role, scope: "team", relationship: "staff", organizationId: team.organizationId }] } };
  expect(await projection.reminderContext(actor.id, team.id, async () => foreign)).toBeNull();
  for (const changes of [{ status: "inactive" }, { bootstrapRole: "guest" }, { bootstrapRole: "" }, { id: uuid(9) }]) {
    expect(await invoke(async () => ({ ok: true, actor: { ...actor, bootstrapRole: actor.role, ...changes } }))).toBeNull();
  }
});

test("Real Home task projection only includes an open assignment to the current Staff account", async () => {
  const task = { id: "one", title: "Private assignment", scope: "team", assignedTo: actor.id, createdBy: uuid(8) };
  const tasks = [task, { ...task, id: "two", assignedTo: uuid(11) }, { ...task, id: "three", status: "done" },
    { ...task, id: "four", createdBy: actor.id }, { ...task, id: "five", scope: "personal" }];
  const deps = { readRecord: async (key, organizationId) => ({ ok: true, entry: key === "football-dashboard-tasks-v1"
    ? { key, organizationId, value: JSON.stringify(tasks) } : null }) };
  const result = await projection.reminderEvents({ actor, team, role: actor.role, deps, canView: () => false });
  const digest = createHash("sha256").update(JSON.stringify(["bell-v1", actor.id, team.id, JSON.stringify(["task", task.id, ""])])).digest("hex");
  expect(result).toEqual({ events: [digest], categories: new Map([[digest, "task"]]), partial: false });
});

test("Only new authorized bell signals are projected, using account receipts and separate feedback opt-in", async () => {
  const receipt = key => createHash("sha256").update(JSON.stringify(["bell-v1", actor.id, team.id, JSON.stringify(key)])).digest("hex");
  const date = "2026-12-27";
  const seen = [receipt(["task", "done", ""]), receipt(["update", date, a])];
  const ctx = { team, actor, deps: { readRecord: async (key, organizationId) => {
    expect(key).toBe("fs-bell-v1:" + team.id + ":" + actor.id);
    expect(organizationId).toBe(team.organizationId);
    return { ok: true, entry: { key, organizationId, value: JSON.stringify(seen) } };
  } } };
  const notices = [{ kind: "reflections", revision: b }, { kind: "availability", revision: a, date },
    { kind: "training-review", date, personalPending: true, teamPending: true }];
  const project = () => projection.reminderEvents(ctx, {
    assigned: async () => [["task", "done", ""], ["task", "pending", ""]],
    personal: async () => [["private", b]],
    feed: async ({ deps }) => {
      expect(deps.skipFeedback).toBe(true);
      return { notices, partial: false };
    },
  });
  const initial = await project();
  expect(initial.events).toHaveLength(4);
  expect([...initial.categories.values()].sort()).toEqual(["reminder", "task", "training", "training"]);
  expect(initial.events).toContain(receipt(["task", "pending", ""]));
  expect(initial.events).toContain(receipt(["private", b]));
  expect(initial.events.every(event => /^[0-9a-f]{64}$/.test(event))).toBe(true);
  notices[2].teamPending = false;
  const after = await project();
  expect(after.events).toHaveLength(3);
  expect(after.events.every(event => initial.events.includes(event))).toBe(true);
  notices[2].remindedAt = 100;
  expect((await project()).events.filter(event => !initial.events.includes(event))).toHaveLength(1);
});
