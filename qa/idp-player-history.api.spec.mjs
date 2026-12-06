import { expect, test } from "@playwright/test";
import database from "../api/_lib/idp-database.js";
import history from "../api/_lib/idp-player-history.js";

const playerId = "qa-player";
const uuid = (value) => `a00abbbb-3333-4555-a555-${String(value).padStart(12, "0")}`;
const actor = { id: uuid(1), role: "coach", status: "active" };
const team = { actor, organizationId: uuid(2), teamId: uuid(3) };
const platform = { ok: true, actor, scope: { primary: team } };
const request = (cursor) => new URLSearchParams({ action: "player-history", playerId, ...(cursor ? { cursor } : {}) });
const auditRow = (id, extra) => ({ id: uuid(id), created_at: "2026-12-04T16:30:01.123456+00:00", action: "focus.updated", ...extra });

function read(query = request(), options = {}, user = actor) {
  return history.handleIdpPlayerHistory({ actor: user, query }, {
    readScope: async () => platform,
    resolveTeam: async () => team,
    readRows: async () => ({ ok: true, payload: [] }),
    readFeedback: async () => ({ status: 200, payload: { feedback: [] } }),
    ...options,
  });
}

test("IDP history uses verified scope and projects saved events without private source payloads", async () => {
  const seen = [];
  const result = await read(request(), {
    readRows: async (table, params) => {
      seen.push(table);
      expect(params.get("organization_id")).toBe("eq.club-ncc");
      expect(params.get("team_id")).toBe("eq.team-ncc-first");
      expect(params.get("player_id")).toBe(`eq.${playerId}`);
      expect(params.get("limit")).toBe("41");
      expect(params.get("select")).not.toMatch(/\*|summary|metadata|note/i);
      return { ok: true, payload: table === "idp_audit_events" ? [
        auditRow(10, { actor_id: actor.id, before_summary: { title: "private focus" } }),
        auditRow(11, { action: "unsupported.event", actor_id: "private@example.test" }),
      ] : [{ id: uuid(12), created_at: "2026-12-03T16:30:00Z", milestone_type: "Current Focus Created", created_by: actor.id }] };
    },
    readFeedback: async (feedbackRequest, dependencies) => {
      expect(feedbackRequest.actor).toEqual(actor);
      expect(Object.fromEntries(feedbackRequest.query)).toEqual({ action: "player-feedback", playerId });
      expect(await dependencies.readScope()).toBe(platform);
      expect(await dependencies.resolveTeam()).toBe(team);
      return { status: 200, payload: { feedback: [
        { id: uuid(13), createdAt: "2026-12-05T16:30:00Z", message: "private player text", staffSeenAt: "private read receipt" },
      ] } };
    },
  });
  expect(seen).toEqual(["idp_audit_events", "idp_milestones"]);
  expect(result).toEqual({ status: 200, payload: {
    ok: true,
    events: [
      { id: `feedback:${uuid(13)}`, source: "player-app", kind: "feedback.submitted", title: "Player App feedback submitted", createdAt: "2026-12-05T16:30:00Z" },
      { id: `audit:${uuid(10)}`, source: "idp", kind: "focus.updated", title: "IDP focus updated", createdAt: "2026-12-04T16:30:01.123456+00:00", actorId: actor.id },
      { id: `milestone:${uuid(12)}`, source: "idp", kind: "focus.created", title: "IDP focus created", createdAt: "2026-12-03T16:30:00Z", actorId: actor.id },
    ],
    nextCursor: null,
    feedback: { status: "ready", limit: 50, limited: false },
  } });
});

test("IDP history pages across tied source events without dropping older microsecond timestamps", async () => {
  const latestAudit = Array.from({ length: 41 }, (_, index) => auditRow(150 - index));
  const timestamp = latestAudit[0].created_at;
  const earlier = auditRow(1, { created_at: "2026-12-04T16:30:01.123455Z" });
  const sameTime = { id: uuid(2), created_at: "2026-12-04T16:30:01.123456Z", milestone_type: "Current Focus Created" };
  const feedback = { id: uuid(3), createdAt: sameTime.created_at };
  const initialRows = (table) => table === "idp_audit_events" ? latestAudit : [sameTime];
  const readFeedback = async () => ({ status: 200, payload: { feedback: [feedback] } });
  const first = await read(request(), { readRows: async (table) => ({ ok: true, payload: initialRows(table) }), readFeedback });
  expect(first.payload.events).toHaveLength(40);
  expect(first.payload.events.slice(0, 2).map(({ id }) => id)).toEqual([`milestone:${sameTime.id}`, `feedback:${feedback.id}`]);
  const lastId = latestAudit[37].id;
  expect(first.payload.events.at(-1).id).toBe(`audit:${lastId}`);
  expect(first.payload.nextCursor).toBeTruthy();

  const second = await read(request(first.payload.nextCursor), {
    readRows: async (table, params) => {
      if (table === "idp_milestones") {
        expect(params.get("created_at")).toBe(`lt.${timestamp}`);
        return { ok: true, payload: [] };
      }
      expect(params.get("or")).toBe(`(created_at.lt.${timestamp},and(created_at.eq.${timestamp},id.lt.${lastId}))`);
      return { ok: true, payload: [...latestAudit.slice(38), earlier] };
    },
    readFeedback,
  });
  expect(second.payload.events.map(({ id }) => id)).toEqual([...latestAudit.slice(38), earlier].map(({ id }) => `audit:${id}`));
  expect(second.payload.nextCursor).toBeNull();
});

test("IDP history rejects ambiguous identities and unsupported route input before source reads", async () => {
  let sourceCalls = 0;
  const readRows = async () => { sourceCalls++; return { ok: false }; };
  for (const user of [{ ...actor, status: "inactive" }, { ...actor, playerOnly: true }, { ...actor, role: "guest" }]) {
    expect((await read(request(), { readRows }, user)).status).toBe(403);
  }
  for (const alternate of [null, { ...team, actor: { ...actor, role: "guest" } }, { ...team, teamId: uuid(99) }]) {
    expect((await read(request(), { readRows, resolveTeam: async () => alternate })).status).toBe(403);
  }
  const otherPlayer = Buffer.from(JSON.stringify([1, "other", "2026-12-03T16:30:00Z", `audit:${uuid(8)}`])).toString("base64url");
  for (const suffix of ["&teamId=other", "&playerId=other", "&cursor=bad", `&cursor=${otherPlayer}`]) {
    expect((await read(new URLSearchParams(`${request()}${suffix}`), { readRows })).status).toBe(400);
  }
  expect(sourceCalls).toBe(0);
});

test("IDP history exposes the feedback limit and preserves the IDP feed on feedback denial", async () => {
  const feedback = Array.from({ length: 50 }, (_, index) => ({ id: uuid(index + 1), createdAt: "2026-12-05T16:30:00Z" }));
  const result = await read(request(), { readFeedback: async () => ({ status: 200, payload: { feedback } }) });
  expect(result.payload.feedback).toEqual({ status: "ready", limit: 50, limited: true });
  expect(result.payload.nextCursor).toBeTruthy();
  expect((await read(request(), { readFeedback: async () => ({ status: 403 }) })).payload).toEqual({
    ok: true, events: [], nextCursor: null, feedback: { status: "forbidden", limit: 50, limited: false },
  });
});

test("the player-history route is private and read-only", async () => {
  const headers = {};
  const res = { setHeader: (key, value) => { headers[key.toLowerCase()] = value; }, end() {} };
  await database.handleIdpRequest({ method: "POST", url: `/api/idp?${request()}` }, res, actor);
  expect(res.statusCode).toBe(405);
  expect(headers["cache-control"]).toBe("private, no-store");
});
