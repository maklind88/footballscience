import { test, expect } from "@playwright/test";
import { Readable } from "node:stream";
import { staffHandler, playerHandler } from "../api/_lib/medical-rehab.cjs";
import { changeSchedule, planWindow, playerView, respond } from "../api/_lib/rehab-schedule.cjs";

const today = "2026-12-26";
const target = { day: today, teamId: "team", planId: "plan", playerId: "test", revision: 0 };
const exercise = { name: "Test", dose: "2 x 3", note: "QA", private: "staff-only" };
const initial = { today, days: [] };
const add = { ...target, action: "add", exercise };
const snapshot = { today, days: [{ ...target, exercises: [{ ...exercise, id: "item" }], revision: 1 }] };

test("A series, one date, copy and planned rest are distinct", () => {
  const repeat = { ...add, until: "2027-01-02", weekdays: [5, 0] };
  const entries = changeSchedule(repeat, initial);
  expect(entries.map(x => x.day)).toEqual([today, "2026-12-28", "2027-01-02"]);
  const id = entries[0].exercises[0].id;
  expect(entries.every(x => x.exercises[0].id === id)).toBe(true);
  const edit = { ...add, action: "edit", exerciseId: id, exercise: { ...exercise, dose: "3 x 2" } };
  const [one] = changeSchedule(edit, { days: entries });
  expect(one.exercises[0].dose).toBe("3 x 2");
  expect(entries[1].exercises[0].dose).toBe("2 x 3");
  entries[0].exercises[0].response = { state: "done" };
  const [copied] = changeSchedule({ action: "copy", day: "2027-01-02", span: 1, source: today }, initial, new Map(), [entries[0]]);
  expect(copied.exercises[0].id).not.toBe(id);
  expect(copied.exercises[0].response).toBeUndefined();
  expect(() => changeSchedule({ ...target, action: "rest" }, { days: entries })).toThrow();
  const rest = changeSchedule({ ...target, action: "rest" }, initial);
  expect(() => changeSchedule(repeat, { days: rest })).toThrow(/rest/);
  expect(() => planWindow(add, "2026-12-27")).toThrow();
});

test("Only today's own assigned work accepts responses; no private fields, stale edits or review loss", () => {
  const command = { ...target, action: "issue", exerciseId: "item", revision: 1, reason: "Other", note: "QA report" };
  const [reported] = respond(command, snapshot);
  const days = [{ ...target, ...reported, drawing: { staff: true } }];
  const result = JSON.stringify(playerView({ today, days }, new Map()));
  for (const key of ["playerId", "drawing", "staff-only", "QA report"]) expect(result).not.toContain(key);
  expect(() => respond({ ...command, revision: 0 }, snapshot)).toThrow();
  expect(() => respond(command, { ...snapshot, today: "2026-12-27" })).toThrow();
  expect(() => respond({ ...command, action: "undo" }, { today, days })).toThrow();
  expect(() => changeSchedule({ ...command, action: "remove" }, { today, days })).toThrow();
  const [reviewed] = respond({ ...command, action: "review" }, { today, days }, true);
  expect(reviewed.exercises[0].response.reviewedAt).toBeTruthy();
});

test("Staff schedules, player completes, undoes, reports and only Medical can review", async () => {
  let stored = [];
  const rpc = async (name, params) => {
    expect(name).toBe("medical_rehab_access");
    if (params.p_changes) {
      expect(params.p_player).toBe("test");
      stored = params.p_changes.map(row => ({ ...row, planId: "plan", playerId: "test", revision: row.revision + 1 }));
    }
    return { today, days: stored, connected: true };
  };
  const deps = { rpc, roster: async () => [{ id: "test" }], today: () => today };
  const staff = staffHandler({ ...deps, identity: actor => ({ ok: true, actor, scope: { memberships: [] } }),
    resolve: () => ({ teamId: "team" }), reader: async () => null });
  const player = playerHandler({ ...deps, bind: async () => ({ actor: { id: "linked" }, playerId: "test" }),
    guard: () => ({ ok: true }), config: () => ({}) });
  async function call(role, body, status = 200) {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    req.method = body ? "POST" : "GET";
    let data;
    const res = { setHeader() {}, end(text) { data = JSON.parse(text); } };
    const params = new URLSearchParams({ first: today, last: today, teamId: "team" });
    await (role === "player" ? player : staff)(req, res, { id: role, status: "active", role }, params);
    expect(res.statusCode, data?.reason).toBe(status);
    return data;
  }
  await call("medical", { ...add, playerId: "wrong" }, 403);
  await call("coach", add, 403);
  await call("medical", add);
  const x = (await call("player")).days[0].exercises[0];
  const cmd = { exerciseId: x.id, day: today, planId: "plan", revision: 1, action: "complete" };
  await call("player", { ...cmd, playerId: "wrong" }, 400);
  expect((await call("player", cmd)).days[0].exercises[0].state).toBe("done");
  await call("player", cmd, 409);
  await call("player", { ...cmd, action: "undo", revision: 2 });
  await call("player", { ...cmd, action: "issue", revision: 3, reason: "Other", note: "QA report" });
  expect(JSON.stringify(await call("admin"))).not.toContain("QA report");
  expect(JSON.stringify(await call("medical"))).toContain("QA report");
  const review = { ...target, action: "review", exerciseId: x.id, revision: 4 };
  await call("admin", review, 403);
  await call("medical", review);
  expect(stored[0].exercises[0].response.reviewedAt).toBeTruthy();
});
