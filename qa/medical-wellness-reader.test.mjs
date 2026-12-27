import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import reader from "../api/_lib/medical-wellness-reader.cjs";
import clinical from "../api/_lib/medical-wellness-policy.cjs";

const userId = "00000000-0000-4000-8000-000000000003";
const membershipId = "00000000-0000-4000-8000-000000000011";
const organizationId = "00000000-0000-4000-8000-000000000101";
const teamId = "00000000-0000-4000-8000-000000000301";
const otherId = "00000000-0000-4000-8000-000000000302";
const player = "fixture-one", date = "2026-12-20";
const grant = { access: "reports-read-v1", userId, membershipId, organizationId, teamId, scope: "player", playerId: player };
const actor = { id: userId, role: "admin", status: "active", bootstrapRole: "admin", profile: { status: "active", primaryTeamId: teamId } };
const scope = {
  teams: [{ id: teamId, organizationId, status: "active" }],
  memberships: [{ id: membershipId, organizationId, role: "admin", scope: "organization", status: "active",
    relationship: "staff", acceptedAt: "2026-11-01" }],
};
const bodyReport = { version: 1, mode: "reported", mapVersion: "athlete-v1", sensations: [
  { id: otherId, view: "front", region: "right-ankle", type: "soreness", intensity: 0, note: "Test only" },
] };
const member = { player_id: "canonical", legacy: player, squad_players: { display_name: "Test Player", legacy: player } };
const detail = { player, date };

async function run({ query = {}, authorization = grant, user = actor, method = "GET", rows = {}, clinicalOnly = false, body, rpc } = {}) {
  const calls = [];
  const parts = body ? { view: "wellness-body-receipt", ...query } : { view: "wellness-body-reader", teamId, ...query };
  const res = { setHeader(key, value) { this[key] = value; }, end(body) { this.body = JSON.parse(body); } };
  const read = async (table, filter) => {
    calls.push({ table, filter });
    const data = {
      platform_memberships: authorization ? [{ grant: authorization }] : [],
      platform_teams: [{ id: teamId, organization_id: organizationId }],
      platform_tenant_links: [{ module_record_id: teamId }],
      squad_teams: [{ id: teamId }],
      squad_roster_memberships: [member],
      performance_player_daily_wellness: filter.day === "eq." + date
        ? [{ player_id: player, date, bodyReport, sleep_quality: 4, unrelated: "private" }]
        : [{ player_id: player, day: date }, { player_id: "other", day: date }],
      medical_review_tasks: [{ legacy: player, player_id: "canonical", state: "reviewed", status: "completed", day: date,
        internal_note: "private", due_on: date, assigned_to: userId }],
      ...rows,
    };
    return { ok: true, rows: data[table] };
  };
  const create = clinicalOnly ? clinical.createMedicalWellnessInboxHandler : reader.createMedicalWellnessReader;
  const request = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), { method });
  await create({ readScope: async () => ({ ok: true, actor: user, scope }), read, rpc, today: () => "2026-12-21" })(
    request, res, user, new URLSearchParams(parts));
  assert.equal(res["Cache-Control"], "private, no-store");
  return { status: res.statusCode, data: res.body, calls };
}

test("Team receipts are personal, require both grants and never submit clinical changes", async () => {
  const authorization = { ...grant, scope: "team", receiptAccess: "team-reports-v1" };
  delete authorization.playerId;
  const body = { teamId, player, date };
  let saved = false;
  const rpc = async (name, args) => {
    assert.equal(name, "medical_reader_receipts");
    assert.equal(args.p_actor, userId);
    assert.equal(args.p_team, teamId);
    if (args.p_ack) {
      assert.equal(args.p_day, date);
      assert.equal(args.p_player, player);
      saved = true;
    }
    return { allowed: true, receipts: saved ? [{ playerId: player, date }] : [] };
  };
  const post = opts => run({ method: "POST", authorization, body, rpc, ...opts });
  assert.equal((await post({ authorization: grant })).status, 403);
  assert.equal((await post({ authorization: { ...authorization, receiptAccess: undefined } })).status, 403);
  assert.equal((await post({ user: { ...actor, id: otherId } })).status, 403);
  assert.equal((await post({ body: { ...body, teamId: otherId } })).status, 403);
  assert.equal((await post({ body: { ...body, action: "review" } })).status, 400);
  assert.equal((await post({ body: { ...body, player: "inactive" } })).status, 404);
  assert.equal((await post({ rpc: async () => ({ allowed: false }) })).status, 403);
  assert.equal(saved, false);
  assert.equal((await run({ authorization, rpc, query: detail })).data.acknowledgedByMe, false);
  assert.deepEqual((await post()).data, { ok: true, playerId: player, date, acknowledgedByMe: true });
  assert.equal((await run({ authorization, rpc, query: detail })).data.acknowledgedByMe, true);
  const result = await run({ authorization, rpc });
  assert.equal(result.data.queue[0].state, "reviewed");
  assert.equal(result.data.queue[0].acknowledgedByMe, true);
});

test("reader is a per-account, per-membership, per-tenant grant, independent of clinical permission", async () => {
  for (const options of [
    { authorization: null }, { authorization: { ...grant, membershipId: otherId } },
    { authorization: { ...grant, teamId: otherId } }, { authorization: { ...grant, organizationId: otherId } },
    { authorization: { ...grant, scope: null } }, { authorization: { ...grant, playerId: "" } },
    { user: { ...actor, id: otherId } }, { user: { ...actor, status: "paused" } },
    { user: { ...actor, role: "coach" } }, { user: { ...actor, bootstrapRole: "guest" } },
    { query: { teamId: otherId } }, { rows: { platform_tenant_links: [] } }, { rows: { squad_teams: [] } },
    { clinicalOnly: true, query: { view: "wellness-body-inbox" } },
  ]) {
    const { status, calls } = await run(options);
    assert.equal(status, 403);
    assert.ok(calls.every(call => call.table !== "performance_player_daily_wellness"));
  }
  for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
    const result = await run({ method });
    assert.equal(result.status, 405);
    assert.equal(result.calls.length, 0);
  }
});

test("reviewed reports stay readable without revealing staff records or other wellness responses", async () => {
  const index = await run();
  assert.equal(index.status, 200);
  assert.deepEqual(index.data.queue, [{ playerId: player, date, state: "reviewed", playerName: "Test Player" }]);
  assert.ok(index.calls.every(({ filter }) => !filter.select.includes("bodyReport") && !filter.select.includes("internal_note")));
  const result = await run({ query: detail });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { ok: true, playerId: player, reports: [{ date, bodyReport }] });
  const last = result.calls.at(-1).filter;
  assert.deepEqual([last.team_id, last.organization_id, last.player_id, last.day],
    ["eq." + teamId, "eq." + organizationId, "eq." + player, "eq." + date]);
  assert.equal((await run({ query: detail, authorization: null })).status, 403);
  const teamGrant = { ...grant, scope: "team" };
  delete teamGrant.playerId;
  assert.equal((await run({ authorization: teamGrant, query: detail })).status, 200);
});

test("no detail for a different player, date, unrostered or ambiguous player, or extra parameters", async () => {
  for (const options of [
    { query: { ...detail, player: "other" } }, { query: { ...detail, date: "2026-12-03" } },
    { rows: { squad_roster_memberships: [] } },
    { rows: { squad_roster_memberships: [member, { ...member, player_id: "different" }] } },
  ]) {
    const result = await run({ query: detail, ...options });
    assert.equal(result.status, 404);
    assert.ok(result.calls.every(({ filter }) => !filter.select.includes("bodyReport")));
  }
  for (const query of [{ player }, { date }, { ...detail, scope: "team" }, { ...detail, player: "user,other" }]) {
    assert.equal((await run({ query })).status, 400);
  }
});
