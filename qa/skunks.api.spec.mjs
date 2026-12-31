import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import store from "../api/_lib/skunks-store.js";
import domain from "../api/_lib/skunks.js";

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
  const own = await store.save(ctx, { ...request, analystId: ctx.actor.id }, write);
  expect(own.analyst.id).toBe(own.coach.id);
});

test("Only the analyst can submit; coach can decide or reassign to the same analyst", async () => {
  const { coach, analyst, stranger, request, send } = fixture();
  let task = await send(coach, request);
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
  expect(task.events).toHaveLength(0);
  task = await act(coach,"cancel");
  expect(() => domain.transition(analyst,task,{ type:"accept", revision:task.revision })).toThrow();
});
