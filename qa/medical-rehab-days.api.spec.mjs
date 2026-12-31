import { test, expect } from "@playwright/test";
import { Readable } from "node:stream";
import playerEndpoint from "../api/player-app.js";
import { staffHandler, playerHandler } from "../api/_lib/medical-rehab.cjs";
import { prepareMedia, saveWithMedia } from "../api/_lib/rehab-media.cjs";
import { youtubeId } from "../src/modules/medical/rehab-demonstration.mjs";
import { changeSchedule, planWindow, playerView, respond } from "../api/_lib/rehab-schedule.cjs";

const today = "2026-12-26";
const target = { day: today, teamId: "team", planId: "plan", playerId: "test", revision: 0 };
const exercise = { name: "Test", dose: "2 x 3", note: "QA", private: "staff-only" };
const initial = { today, days: [] };
const add = { ...target, action: "add", exercise };
const snapshot = { today, days: [{ ...target, exercises: [{ ...exercise, id: "item" }], revision: 1 }] };

test("Only validated demonstrations follow an exercise across dates and copies", () => {
  const video = "A-_01234567";
  expect(youtubeId("https://www.youtube.com/shorts/" + video + "?tracking=1")).toBe(video);
  expect(youtubeId("https://www.youtube.com.invalid/watch?v=" + video)).toBe("");
  const input = { ...add, exercise: { ...exercise, media: { image: "another-key" } } };
  expect(changeSchedule(input, initial)[0].exercises[0].media).toBeUndefined();
  for (const media of [{ image: "another-key" }, { kind: "video", video: "https://invalid" },
    { kind: "image", data: "data:image/jpeg;base64,dGVzdA==" },
    { kind: "image", data: "data:image/jpeg;base64," + "A".repeat(524289) }]) {
    expect(() => prepareMedia({ ...add, media })).toThrow();
  }
  const { media } = prepareMedia({ ...add, media: { kind: "video", video } });
  const days = changeSchedule({ ...input, until: "2027-01-02", weekdays: [5] }, initial, new Map(), [], media);
  expect(days.map(d => d.exercises[0].media)).toEqual([{ video }, { video }]);
  const edit = { ...add, action: "edit", exerciseId: days[0].exercises[0].id };
  expect(changeSchedule(edit, { days })[0].exercises[0].media).toEqual({ video });
  const [copy] = changeSchedule({ action: "copy", day: "2027-01-03", span: 1, source: today }, initial, new Map(), [days[0]]);
  expect(copy.exercises[0].media).toEqual({ video });
  const [clear] = changeSchedule(edit, { days }, new Map(), [], prepareMedia({ ...edit, media: null }).media);
  expect(clear.exercises[0].media).toBeUndefined();
  expect(days[1].exercises[0].media).toEqual({ video });
});

test("Rehab paste only uses the selected plan, day and revision; copies never inherit reports", () => {
  const image = { image: "private-demo" };
  const item = { ...exercise, id: "one", media: image, response: { state: "issue", note: "private" } };
  const source = { ...target, revision: 7, rest: false, drawing: { version: 1 }, exercises: [
    item, { ...exercise, name: "Other", id: "two", media: { video: "A-_01234567" } },
  ] };
  const day = "2027-01-01";
  const paste = { ...target, day, action: "paste", source: today, sourceRevision: 7, exerciseId: null };
  const single = { ...paste, exerciseId: "one", revision: 1 };
  const row = { day, revision: 1, exercises: [{ id: "original", name: "Saved", response: { state: "done" } }] };
  const apply = (body, days = []) => changeSchedule(body, { days }, new Map(), [source])[0];
  expect(planWindow(single, today)).toEqual([day, day]);
  const copied = apply(paste);
  expect(copied.drawing).toEqual(source.drawing);
  expect(copied.exercises.map(x => x.media)).toEqual(source.exercises.map(x => x.media));
  expect(copied.exercises[0].id).not.toBe(item.id);
  expect(copied.exercises[0].response).toBeUndefined();
  const appended = apply({ ...single, exercise: { name: "Ignore" } }, [row]);
  expect(appended.exercises).toHaveLength(2);
  expect(appended.exercises[0]).toEqual(row.exercises[0]);
  expect(appended.exercises[1]).toMatchObject({ name: item.name, dose: item.dose, note: item.note, media: image });
  expect(appended.exercises[1].id).not.toBe(item.id);
  expect(appended.exercises[1].response).toBeUndefined();
  expect(appended).not.toHaveProperty("drawing");
  expect(item.response.state).toBe("issue");
  for (const invalid of [{ day: today }, { day: "2026-12-25" }, { exerciseId: "" }, { until: "2027-01-02" }]) {
    expect(() => planWindow({ ...single, ...invalid }, today)).toThrow();
  }
  for (const invalid of [{ playerId: "other" }, { planId: "other" }, { sourceRevision: 6 }, { revision: 2 },
    { source: "2026-12-27" }, { exerciseId: "missing" }]) {
    expect(() => apply({ ...single, ...invalid }, [row])).toThrow();
  }
  expect(() => apply(single, [appended])).toThrow(/already scheduled/);
  expect(() => apply(single, [{ ...row, rest: true, exercises: [] }])).toThrow(/rest/);
  expect(() => apply({ ...paste, revision: 1 }, [row])).toThrow(/overwritten/);
  expect(() => apply({ ...paste, revision: 1 }, [{ ...row, drawing: {}, exercises: [] }])).toThrow(/overwritten/);
  const rest = { ...source, rest: true, drawing: null, exercises: [] };
  expect(changeSchedule(paste, initial, new Map(), [rest])).toMatchObject([{ day, rest: true, exercises: [] }]);
});

test("Rehab selection appends atomically in program order, without responses, drawing or client overrides", () => {
  const source = { ...target, revision: 2, drawing: { version: 1 }, exercises: [
    { ...exercise, id: "first", media: { image: "demo" }, response: { state: "issue", note: "private" } },
    { ...exercise, id: "middle", name: "Other" }, { ...exercise, id: "last", name: "Balance" },
  ] };
  const day = "2026-12-27";
  const paste = { ...target, day, revision: 3, action: "paste", source: today, sourceRevision: 2,
    exerciseIds: ["last", "first"], exercise: { name: "Injected" } };
  const old = { day, revision: 3, exercises: [{ id: "old", name: "Saved" }] };
  const apply = (values, row = old) => changeSchedule({ ...paste, ...values }, { days: [row] }, new Map(), [source])[0];
  expect(planWindow(paste, today)).toEqual([day, day]);
  const added = apply({});
  expect(added.exercises.map(x => x.name)).toEqual(["Saved", "Test", "Balance"]);
  expect(added.exercises[1]).toMatchObject({ media: { image: "demo" }, dose: exercise.dose });
  expect(added.exercises[1].response).toBeUndefined();
  expect(added.exercises[1].id).not.toBe("first");
  expect(added).not.toHaveProperty("drawing");
  for (const values of [{ exerciseId: null }, { exerciseIds: [] }, { exerciseIds: ["first", "first"] },
    { exerciseIds: ["first", "missing"] }, { sourceRevision: 1 }, { revision: 2 }, { planId: "other" }]) {
    expect(() => apply(values)).toThrow();
  }
  const duplicate = { ...old, exercises: [source.exercises[2]] };
  expect(() => apply({}, duplicate)).toThrow(/already scheduled/);
  expect(duplicate.exercises).toHaveLength(1);
  expect(() => apply({}, { ...old, exercises: Array.from({ length: 31 }, (_, i) => ({ name: String(i) })) })).toThrow(/32/);
  expect(old.exercises).toHaveLength(1);
});

test("Rehab order is an exact permutation of saved exercises, with reported positions locked", () => {
  const list = ["a", "b", "c"].map(id => ({ ...exercise, id, name: id }));
  list[1].response = { state: "done" };
  const command = { ...target, revision: 1, action: "reorder", exerciseIds: ["c", "b", "a"] };
  const apply = values => changeSchedule({ ...command, ...values }, { days: [{ ...target, revision: 1, exercises: list }] });
  expect(planWindow(command, today)).toEqual([today, today]);
  const changes = apply({ exercises: [], drawing: {}, rest: true });
  expect(changes[0].exercises).toEqual([list[2], list[1], list[0]]);
  expect(changes[0]).not.toHaveProperty("drawing");
  expect(playerView({ today, days: changes }, new Map()).days[0].exercises.map(x => x.name)).toEqual(["c", "b", "a"]);
  for (const exerciseIds of [["a", "a", "c"], ["c", "a", "b"], ["a", "b"], ["x", "b", "a"], null]) {
    expect(() => apply({ exerciseIds })).toThrow();
  }
  expect(() => apply({ revision: 2 })).toThrow(/changed/);
  expect(() => planWindow({ ...command, until: "2026-12-28" }, today)).toThrow();
  expect(() => planWindow(command, "2026-12-27")).toThrow();
});

test("Clean up new images on a known conflict, not an ambiguous timeout", async () => {
  for (const status of [409, 504]) {
    const calls = [];
    const store = async method => { calls.push(method); return new Response(); };
    const commit = async () => { throw Object.assign(Error("failed"), { rehabStatus: status }); };
    await expect(saveWithMedia({ bytes: Buffer.from("test"), media: { image: "id" } }, commit, store)).rejects.toThrow();
    expect(calls).toEqual(status === 409 ? ["POST", "DELETE"] : ["POST"]);
  }
});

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

test("Staff schedules, player completes, undoes, reports and only Medical reviews by default", async () => {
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

async function rehabRequest(handler, query = "", body) {
  const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
    url: "/api/player-app?operation=rehab" + query, method: body ? "POST" : "GET",
    headers: { authorization: "Bearer fixture", "content-type": "application/json" },
  });
  const headers = {};
  const res = { setHeader(key, value) { headers[key.toLowerCase()] = value; },
    end(value) { this.body = JSON.parse(value); } };
  await handler(req, res);
  expect(headers["cache-control"]).toBe("private, no-store");
  return res;
}

function rehabPlayer(overrides) {
  return playerHandler({
    config: () => ({}), guard: () => ({ ok: true }), today: () => today,
    bind: async () => ({ actor: { id: "linked" }, playerId: "test" }),
    roster: async () => [{ id: "test" }], ...overrides,
  });
}

test("RTP history reads one linked player's Monday–Sunday across New Year with only player-visible results", async () => {
  const week = "2026-12-28", sunday = "2027-01-03", current = "2027-01-04";
  const calls = [];
  const row = { ...target, revision: 3, linked: true, drawing: { private: "staff-only" } };
  const player = rehabPlayer({
    today: () => current,
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (args.p_first === current) return { today: current, connected: true, days: [] };
      return { today: current, connected: true, days: [
        { ...row, day: week, rest: false, exercises: [
          { ...exercise, id: "one", media: { image: "private" }, response: { state: "done", at: "private" } },
          { ...exercise, id: "two", response: { state: "issue", reason: "Other", note: "private", reviewedAt: "private" } },
          { ...exercise, id: "three" },
        ] },
        { ...row, day: "2026-12-31", rest: false, exercises: [] },
        { ...row, day: "2026-12-29", playerId: "other", rest: true, exercises: [] },
        { ...row, day: current, rest: true, exercises: [] },
        { ...row, day: sunday, rest: true, exercises: [] },
      ] };
    },
  });
  const result = await rehabRequest(player, "&week=" + week);
  expect(result.statusCode).toBe(200);
  expect(calls).toEqual([{ name: "medical_rehab_access", args: {
    p_actor: "linked", p_team: null, p_player: "test", p_plan: null, p_mode: "player",
    p_first: week, p_last: sunday, p_changes: null,
  } }]);
  const item = { name: "Test", dose: "2 x 3", note: "QA", video: null };
  expect(result.body).toEqual({ ok: true, today: current, week, days: [
    { day: week, planId: "plan", revision: 3, rest: false, exercises: [
      { ...item, id: "one", state: "done" }, { ...item, id: "two", state: "issue" },
      { ...item, id: "three", state: "planned" },
    ] },
    { day: sunday, planId: "plan", revision: 3, rest: true, exercises: [] },
  ] });
  const active = await rehabRequest(player);
  expect(active.body).toEqual({ ok: true, today: current, days: [] });
  expect(calls[1].args).toMatchObject({ p_first: current, p_last: "2027-01-17", p_changes: null });
});

test("RTP rejects invalid or nonhistorical weeks, identity overrides, past edits and past image requests", async () => {
  const calls = [];
  const player = rehabPlayer({ rpc: async () => { calls.push("rpc"); return initial; },
    store: async () => { calls.push("media"); } });
  const query = "&week=2026-12-14";
  for (const value of ["", "2026-02-30", "2026-12-15", "2026-12-21", "2026-12-28"]) {
    expect((await rehabRequest(player, "&week=" + value)).statusCode).toBe(400);
  }
  for (const invalid of [query + query, query + "&playerId=other", query + "&planId=other"]) {
    expect((await rehabRequest(playerEndpoint, invalid)).statusCode).toBe(400);
  }
  const command = { day: "2026-12-14", planId: "plan", revision: 1, exerciseId: "item" };
  for (const action of ["complete", "undo", "issue", "image"]) {
    expect((await rehabRequest(player, "", { ...command, action })).statusCode).toBe(400);
  }
  expect((await rehabRequest(playerEndpoint, query, { ...command, day: today, action: "complete" })).statusCode).toBe(400);
  for (const scope of [{ roster: async () => [] },
    { bind: async () => ({ actor: { id: "linked" }, playerId: "test", demo: true }) }]) {
    const restricted = rehabPlayer({ ...scope, rpc: async () => { calls.push("rpc"); return snapshot; } });
    expect((await rehabRequest(restricted, query)).body.days).toEqual([]);
  }
  expect(calls).toEqual([]);
});

test("Personal rehab acknowledgement requires a live grant and the same player-scoped reader", async () => {
  const team = { teamId: "team", organizationId: "org" };
  const reader = { ...team, onlyPlayer: "test" };
  let teamReceipts = false;
  const review = { ...target, action: "review", exerciseId: "id", revision: 1 };
  const calls = [];
  const staff = staffHandler({
    roster: async () => ["test", "other"].map(id => ({ id })),
    identity: actor => ({ ok: true, actor, scope: { memberships: [] } }),
    resolve: () => team,
    reader: async actor => actor.id === "teamReader" || teamReceipts ? { ...team, teamReceipts } : reader,
    rpc: async (name, args) => {
      if (name === "medical_rehab_access") {
        if (args.p_changes) throw Error("Must not write the schedule");
        return { today, days: ["test", "other"].map(playerId => ({ playerId, day: today,
          exercises: [{ response: { state: "issue", note: playerId + " note" } }] })) };
      }
      calls.push({ name, args });
      if (args.p_actor !== "owner") return "denied";
      if (!args.p_plan) return "allowed";
      return args.p_revision === 1 ? "reviewed" : "conflict";
    },
  });
  async function call(user, body, status, role = "admin", player) {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    req.method = body ? "POST" : "GET";
    const res = { setHeader() {}, end(data) { this.data = JSON.parse(data); } };
    const query = new URLSearchParams({ first: today, last: today, teamId: "team",
      ...player ? { playerId: player, planId: "plan" } : {} });
    await staff(req, res, { id: user, role, status: "active" }, query);
    expect(res.statusCode, res.data.reason).toBe(status);
    return res.data;
  }
  await call("owner", { ...review, playerId: "other", canReview: true }, 403);
  await call("owner", { ...review, teamId: "elsewhere" }, 403);
  await call("owner", review, 403, "team-admin");
  await call("teamReader", review, 403);
  await call("owner", { ...review, revision: 0 }, 400);
  expect(calls).toHaveLength(0);
  const data = await call("owner", null, 200);
  expect(data.canReview).toBe(false);
  expect(data.days[0].canReview).toBe(true);
  expect(data.days[1].canReview).toBeFalsy();
  expect(JSON.stringify(data)).not.toContain("other note");
  expect((await call("other", null, 200)).days[0].canReview).toBe(false);
  expect((await call("owner", null, 200, "admin", "test")).canReview).toBe(true);
  await call("other", { ...review, actor: "owner" }, 403);
  await call("owner", { ...review, revision: 2 }, 409);
  await call("owner", { ...review, exercises: [], note: "ignored" }, 200);
  expect(calls.at(-1)).toEqual({ name: "medical_rehab_acknowledge", args: {
    p_actor: "owner", p_team: "team", p_player: "test", p_plan: "plan", p_day: today, p_exercise: "id", p_revision: 1,
  } });
  teamReceipts = true;
  const expanded = await call("owner", null, 200);
  expect(expanded.days.map(day => day.canReview)).toEqual([true, true]);
  expect(JSON.stringify(expanded)).toContain("other note");
  expect(calls.at(-1).args.p_player).toBeNull();
  await call("owner", { ...review, playerId: "other" }, 200);
  expect(calls.at(-1).args.p_player).toBe("other");
  await call("owner", { ...review, playerId: "inactive" }, 403);
  await call("other", { ...review, playerId: "other" }, 403);
  await call("owner", { ...review, playerId: "other" }, 403, "team-admin");
});
