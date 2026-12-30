import test from "node:test";
import assert from "node:assert/strict";
import { archiveFields, handleIdpArchive } from "../api/_lib/idp-archive.js";
import { handleIdpRequest } from "../api/_lib/idp-database.js";
import { createPlatformActorScopePayload } from "../api/_lib/platform-identity.js";
import { resolvePerformanceTeam } from "../api/_lib/performance-load-sources.js";

const uuid = n => `18ac001a-2222-4333-a444-${String(n).padStart(12, "0")}`;
const actor = { id: uuid(1), status: "active", role: "coach" };
const team = { actor, organizationId: uuid(2), teamId: uuid(3) };
const playerId = "qa-player";
const scope = { organization_id: "club-ncc", team_id: "team-ncc-first", player_id: playerId };
const profile = { ...scope, id: uuid(4), status: "active", deleted_at: null, row_version: 1 };
const query = new URLSearchParams({ action: "archive", playerId });
const date = "2026-06-19T14:05:24.000Z";
const tables = { focus: "idp_focuses", goal: "idp_development_goals", exercise: "idp_development_interventions" };
const names = { focus: "Dribble 1v1", goal: "Weekly attempts", exercise: "Drive diagonally" };
const ids = { focus: uuid(5), goal: uuid(6), exercise: uuid(7) };

function item(kind, extra = {}) {
  const title = names[kind];
  return {
    ...scope, id: ids[kind], profile_id: profile.id, title, row_version: 3,
    created_at: "2026-06-02T15:12:00.000Z", updated_at: date, updated_by: actor.id,
    deleted_at: date, deleted_by: actor.id, status: kind === "focus" ? "Archived" : "archived",
    metadata: { private: "private metadata", idpLifecycleV1: [{ event: "archived", at: date, by: actor.id, title }] },
    ...({
      focus: { focus_level: "main", description: "Attack space", category: "Technical" },
      goal: { focus_id: ids.focus, goal_role: "primary", current_value: 6, target_value: 10, metric_label: "Attempts" },
      exercise: { focus_id: ids.focus, goal_id: ids.goal, objective: "Cut in",
        board_state: { tacticalElements: [{ type: "cone", x: 22.4, y: 64.5 }] } },
    })[kind],
    ...extra,
  };
}

function request(kind, fields = {}) {
  return { kind, id: ids[kind], operation: "reactivate", rowVersion: 3, ...fields };
}

const clubId = uuid(31);
const admin = { ...actor, role: "club-admin" };
function adminScope({ role, changes = {}, status = "active", clubStatus = "active" } = {}) {
  return {
    readScope(user) {
      const assigned = role ?? user.role;
      return createPlatformActorScopePayload(user, { id: user.id, app_metadata: { role: assigned } }, {
        profile: { primary_organization_id: team.organizationId, primary_team_id: team.teamId, primary_club_id: clubId, status },
        teams: [{ id: team.teamId, organization_id: team.organizationId, club_id: clubId, status: "active" }],
        clubs: [{ id: clubId, organization_id: team.organizationId, status: clubStatus }],
        memberships: [{ organization_id: team.organizationId, relationship: "staff", status: "active", role: assigned,
          ...(assigned === "admin" ? { scope: "organization" } : { scope: "club", club_id: clubId }), ...changes }],
      });
    },
    resolveTeam: (platform, mode) => resolvePerformanceTeam(platform, mode, async () => ({
      ok: true, rows: [{ id: team.teamId, organization_id: team.organizationId }],
    })),
  };
}

// Simulate the subset of the REST filters used by the archive. Projection keeps
// GET tests from quietly using metadata columns the production query never selects.
function matches(row, params) {
  return [...params].every(([field, filter]) => {
    const value = row[field];
    if (filter === "is.null") return value === null;
    if (filter === "not.is.null") return value !== null;
    if (filter.startsWith("eq.")) return String(value) === filter.slice(3);
    if (filter.startsWith("neq.")) return String(value) !== filter.slice(4);
    if (filter.startsWith("in.(")) return filter.slice(4, -1).replaceAll('"', "").split(",").includes(value);
    return true;
  });
}

function project(row, params) {
  const fields = params.get("select");
  if (!fields || fields === "*") return structuredClone(row);
  return Object.fromEntries(fields.split(",").map(field => field === "lifecycle:metadata->idpLifecycleV1"
    ? ["lifecycle", structuredClone(row.metadata?.idpLifecycleV1 ?? null)]
    : [field, structuredClone(row[field])]));
}

function fixture(records = {}, overrides = {}) {
  const db = {
    idp_profiles: [profile], idp_focuses: [item("focus")], idp_development_goals: [item("goal")],
    idp_development_interventions: [item("exercise")], idp_audit_events: [], ...records,
  };
  const reads = [], writes = [], audits = [];
  const services = {
    readScope: async user => ({ ok: true, actor: user, scope: { primary: team } }),
    resolveTeam: async platform => ({ ...team, actor: platform.actor }),
    readRoster: async () => [{ id: playerId, idp: { status: "active" } }],
    async readRows(table, params) {
      reads.push({ table, params: Object.fromEntries(params) });
      const rows = db[table].filter(row => matches(row, params));
      const offset = Number(params.get("offset"));
      const limit = Number(params.get("limit")) || rows.length;
      return { ok: true, payload: rows.slice(offset, offset + limit).map(row => project(row, params)) };
    },
    async patch(table, params, fields) {
      writes.push({ table, params: Object.fromEntries(params), fields });
      const rows = db[table].filter(row => matches(row, params));
      for (const row of rows) Object.assign(row, fields, { row_version: row.row_version + 1 });
      return { ok: true, payload: structuredClone(rows) };
    },
    async audit(context, event) {
      audits.push({ context, event });
      return { ok: true };
    },
    ...overrides,
  };
  const run = (body, input = {}) => handleIdpArchive({ actor, query, body, ...input }, services);
  return { run, db, reads, writes, audits };
}

function assertScope(params) {
  for (const [key, value] of Object.entries(scope)) assert.equal(params[key], `eq.${value}`, key);
}

test("History only returns this player's archived items and safe event fields", async () => {
  const { run, reads, writes } = fixture({ idp_focuses: [
    item("focus"), item("focus", { id: uuid(8), player_id: "another-player" }),
    item("focus", { id: uuid(9), team_id: "another-team" }),
    item("focus", { id: uuid(10), profile_id: uuid(100) }),
    item("focus", { id: uuid(11), status: "Active", deleted_at: null, metadata: {} }),
  ] });
  const { status, payload } = await run();
  assert.equal(status, 200);
  assert.equal(payload.ok, true);
  assert.equal(payload.playerId, playerId);
  assert.equal(payload.canReactivate, true);
  assert.equal(payload.canDelete, false);
  assert.equal(payload.items.length, 3);
  assert.equal(payload.events.length, 3);
  for (const kind of Object.keys(tables)) {
    const row = payload.items.find(row => row.kind === kind);
    assert.equal(row.id, ids[kind]);
    assert.equal(row.title, names[kind]);
    assert.equal(row.rowVersion, 3);
    assert.equal(row.archivedAt, date);
    assert.ok(payload.events.some(event => event.kind === kind && event.id === ids[kind]
      && event.event === "archived" && event.title === names[kind] && event.at === date));
  }
  assert.doesNotMatch(JSON.stringify(payload), /private metadata|idpLifecycleV1|"metadata"|board_state/);
  for (const { params } of reads) assertScope(params);
  assert.deepEqual(writes, []);
});

test("old focus archives require archive evidence for soft deletions, never delete events", async () => {
  const legacy = (id, extra = {}) => item("focus", { id: uuid(id), metadata: {}, ...extra });
  const audit = (id, action) => ({
    ...scope, id: uuid(id + 100), entity_id: uuid(id), entity_type: "idp_focus", action,
    created_at: date, actor_id: actor.id, before_summary: { title: names.focus, status: "Active" },
  });
  const { run, reads, writes } = fixture({
    idp_focuses: [legacy(5), legacy(8), legacy(9), legacy(10, { deleted_at: null, deleted_by: null })],
    idp_audit_events: [audit(5, "focus.archived"), audit(8, "focus.deleted"),
      { ...audit(9, "focus.archived"), player_id: "another-player" }],
  });
  const { status, payload } = await run();
  assert.equal(status, 200);
  assert.deepEqual(payload.items.filter(row => row.kind === "focus").map(row => row.id).sort(), [uuid(5), uuid(10)]);
  assert.ok(reads.some(({ table }) => table === "idp_audit_events"));
  for (const { params } of reads) assertScope(params);
  for (const id of [8, 9]) assert.ok((await run(request("focus", { id: uuid(id) }))).status >= 400);
  assert.deepEqual(writes, []);
  assert.equal((await run(request("focus"))).status, 200);
  const refreshed = await run();
  assert.ok(refreshed.payload.events.some(event => event.id === ids.focus && event.event === "archived"));
});

test("legacy archived status without a soft deletion can be restored", async () => {
  const goal = item("goal", { metadata: {}, deleted_at: null, deleted_by: null });
  const { run } = fixture({ idp_development_goals: [goal] });
  assert.ok((await run()).payload.items.some(item => item.id === goal.id));
  assert.equal((await run(request("goal"))).status, 200);
  assert.equal(goal.status, "active");
});

for (const [kind, table] of Object.entries(tables)) {
  test(`reactivating the ${kind} preserves the original ID, saved fields and archive event`, async () => {
    const { run, db, writes, audits } = fixture();
    const before = structuredClone(db[table][0]);
    const result = await run(request(kind));
    assert.equal(result.status, 200);
    assert.doesNotMatch(JSON.stringify(result.payload), /private metadata|idpLifecycleV1|"metadata"|board_state/);
    assert.equal(writes.length, 1);
    const write = writes[0];
    assert.equal(write.table, table);
    assertScope(write.params);
    assert.equal(write.params.id, `eq.${before.id}`);
    assert.equal(write.params.profile_id, `eq.${profile.id}`);
    assert.equal(write.params.deleted_at, "not.is.null");
    assert.equal(write.params.row_version, "eq.3");
    assert.equal(write.params.status, `eq.${before.status}`);
    assert.equal(write.fields.status, kind === "focus" ? "Active" : "active");
    assert.equal(write.fields.updated_by, actor.id);
    assert.equal(write.fields.deleted_at, null);
    assert.equal(write.fields.deleted_by, null);
    assert.equal(write.fields.metadata.private, before.metadata.private);
    for (const field of ["id", "title", "profile_id", "focus_id", "goal_id", "board_state", "current_value", "target_value"]) {
      assert.equal(Object.hasOwn(write.fields, field), false, field);
      assert.deepEqual(db[table][0][field], before[field], field);
    }
    assert.equal(audits.length, 1);
    assert.equal(audits[0].event.entityId, before.id);
    assert.equal(audits[0].event.playerId, playerId);
    assert.match(audits[0].event.action, /\.reactivated$/);
    const { payload } = await run();
    assert.equal(payload.items.some(item => item.id === before.id), false);
    const events = payload.events.filter(event => event.id === before.id);
    assert.deepEqual(events.map(event => event.event).sort(), ["archived", "reactivated"]);
    assert.equal(events.find(event => event.event === "archived").at, date);
    assert.equal((await run(request(kind))).status, 409);
    assert.equal(writes.length, 1);
  });
}

test("archive cycles retain the title as it was at each event", async () => {
  const goal = item("goal");
  const { run } = fixture({ idp_development_goals: [goal] });
  assert.equal((await run(request("goal"))).status, 200);
  goal.title = "Updated goal";
  Object.assign(goal, archiveFields(goal, actor.id, "goal"), { row_version: 5 });
  assert.equal(goal.status, "archived");
  assert.equal(goal.metadata.private, "private metadata");
  assert.equal((await run(request("goal", { rowVersion: 5 }))).status, 200);
  const history = (await run()).payload.events.filter(event => event.id === ids.goal);
  assert.equal(history.length, 4);
  assert.equal(history.filter(row => row.title === "Updated goal").length, 2);
  assert.equal(history.filter(row => row.title === names.goal).length, 2);
  assert.equal(history.filter(row => row.event === "reactivated").length, 2);
});

test("a previous client cannot delete a focus via the original direct action", async () => {
  const req = {
    method: "POST", url: "/api/idp",
    async *[Symbol.asyncIterator]() {
      yield JSON.stringify({ action: "delete-focus", focus: { id: ids.focus, playerId, rowVersion: 3 } });
    },
  };
  const res = { setHeader() {}, end(data) { this.body = JSON.parse(data); } };
  await handleIdpRequest(req, res, actor);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.ok, false);
  assert.match(res.body.reason, /History/);
});

for (const [kind, table] of Object.entries(tables)) {
  test(`a verified club admin can remove one archived ${kind} without deleting any linked records`, async () => {
    const { run, db, writes, audits } = fixture({}, adminScope());
    const before = structuredClone(db);
    const input = { actor: admin };
    const permissions = (await run(undefined, input)).payload;
    assert.equal(permissions.canDelete, true);
    assert.equal(permissions.canReactivate, false);
    assert.equal((await run(request(kind, { operation: "delete" }), input)).status, 200);
    assert.equal(writes.length, 1);
    const [write] = writes;
    assert.equal(write.table, table);
    assertScope(write.params);
    assert.equal(write.params.profile_id, "eq." + profile.id);
    assert.equal(write.params.id, "eq." + ids[kind]);
    assert.equal(write.params.row_version, "eq.3");
    assert.equal(write.params.status, "eq." + before[table][0].status);
    assert.equal(write.params.deleted_at, "not.is.null");
    assert.equal(write.fields.deleted_by, admin.id);
    assert.equal(write.fields.metadata.idpLifecycleV1.at(-1).event, "deleted");
    assert.equal(write.fields.metadata.private, "private metadata");
    assert.equal(audits.length, 1);
    assert.equal(audits[0].event.action, { focus: "focus", goal: "development_goal", exercise: "development_intervention" }[kind] + ".deleted");
    assert.equal(audits[0].event.entityId, ids[kind]);
    assert.deepEqual(db, { ...before, [table]: [{ ...before[table][0], ...write.fields, row_version: 4 }] });
    const { payload } = await run(undefined, input);
    assert.equal(payload.items.length, 2);
    assert.equal(payload.items.some(row => row.id === ids[kind]), false);
    assert.equal(payload.events.some(row => row.id === ids[kind]), false);
    for (const operation of ["delete", "reactivate"]) {
      assert.equal((await run(request(kind, { rowVersion: 4, operation }), { actor: { ...actor, role: "admin" } })).status, 409);
    }
    assert.equal(writes.length, 1);
  });
}

test("only a current staff admin of the resolved club or organization can remove archive records", async () => {
  const input = { actor: { ...actor, role: "admin" } };
  const authorized = fixture({}, adminScope());
  assert.equal((await authorized.run(undefined, input)).payload.canDelete, true);
  assert.equal((await authorized.run(request("goal", { operation: "delete" }), input)).status, 200);
  for (const options of [
    { role: "coach" }, { status: "paused" }, { clubStatus: "archived" },
    { changes: { role: "coach" } }, { changes: { relationship: "player" } },
    { changes: { scope: "organization" } }, { changes: { scope: "team", team_id: team.teamId } },
    { changes: { status: "paused" } }, { changes: { organization_id: uuid(200) } }, { changes: { club_id: uuid(201) } },
  ]) {
    const { run, writes } = fixture({}, adminScope(options));
    const response = await run(undefined, { actor: admin });
    assert.ok(response.status === 403 || (response.status === 200 && response.payload.canDelete === false));
    assert.equal((await run(request("goal", { operation: "delete" }), { actor: admin })).status, 403);
    assert.deepEqual(writes, []);
  }
  for (const role of ["coach", "team-admin", "analyst"]) {
    const { run, writes } = fixture();
    for (const kind of Object.keys(tables)) {
      assert.equal((await run(request(kind, { operation: "delete" }), { actor: { ...actor, role } })).status, 403);
    }
    assert.deepEqual(writes, []);
  }
});

test("even an admin cannot remove active, changed or other players' records", async () => {
  for (const [kind, table] of Object.entries(tables)) {
    for (const extra of [{ status: kind === "focus" ? "Active" : "active", deleted_at: null },
      { row_version: 4 }, { player_id: "someone-else" }, { profile_id: uuid(55) }, { team_id: "other-team" }]) {
      const { run, writes, audits } = fixture({ [table]: [item(kind, extra)] }, adminScope());
      assert.equal((await run(request(kind, { operation: "delete" }), { actor: admin })).status, 409);
      assert.deepEqual(writes, []);
      assert.deepEqual(audits, []);
    }
  }
});

test("permission checks include the current actor, resolved team member and roster", async () => {
  for (const user of [{ ...actor, status: "inactive" }, { ...actor, playerOnly: true }, { ...actor, role: "guest" }]) {
    const { run, reads } = fixture();
    assert.equal((await run(undefined, { actor: user })).status, 403);
    assert.equal((await run(request("goal"), { actor: user })).status, 403);
    assert.deepEqual(reads, []);
  }
  for (const services of [
    { resolveTeam: async () => ({ ...team, teamId: uuid(100) }) },
    { resolveTeam: async () => ({ ...team, actor: { ...actor, id: uuid(101) } }) },
    { readRoster: async () => [] },
    { readRoster: async () => [{ id: playerId, idp: { status: "archived" } }] },
  ]) {
    const { run, reads } = fixture({}, services);
    assert.equal((await run(undefined)).status, 403);
    assert.equal((await run(request("exercise"))).status, 403);
    assert.deepEqual(reads, []);
  }
  for (const role of ["analyst", "team-admin"]) {
    const user = { ...actor, role };
    for (const [services, input] of [[{}, { actor: user }], [{ resolveTeam: async () => ({ ...team, actor: user }) }, {}]]) {
      const { run, writes } = fixture({}, services);
      const { status, payload } = await run(undefined, input);
      assert.equal(status, 200);
      assert.equal(payload.canReactivate, false);
      assert.equal(payload.canDelete, false);
      assert.equal((await run(request("focus"), input)).status, 403);
      assert.equal((await run(request("focus", { operation: "delete" }), input)).status, 403);
      assert.deepEqual(writes, []);
    }
  }
});

test("a stale version, different profile or non-archived row cannot be reactivated", async () => {
  for (const records of [
    { idp_profiles: [{ ...profile, status: "archived" }] },
    { idp_profiles: [{ ...profile, deleted_at: date }] },
    { idp_development_goals: [item("goal", { profile_id: uuid(50) })] },
    { idp_development_goals: [item("goal", { player_id: "other" })] },
    { idp_development_goals: [item("goal", { status: "active", deleted_at: null })] },
    { idp_development_goals: [item("goal", { row_version: 4 })] },
  ]) {
    const { run, writes, audits } = fixture(records);
    assert.ok((await run(request("goal"))).status >= 400);
    assert.deepEqual(writes, []);
    assert.deepEqual(audits, []);
  }
});

test("an occupied focus level and concurrent changes return a conflict without recording a restore", async () => {
  const active = item("focus", { id: uuid(66), status: "Ready For Review", deleted_at: null, metadata: {} });
  const conflict = { ok: false, status: 409, payload: { code: "23505" } };
  const { run, db, audits, writes } = fixture({ idp_focuses: [item("focus"), active] });
  assert.equal((await run(request("focus"))).status, 409);
  assert.equal(db.idp_focuses[1].status, "Ready For Review");
  assert.deepEqual(audits, []);
  assert.deepEqual(writes, []);
  for (const response of [conflict, { ok: true, payload: [] }]) {
    const raced = fixture({}, { patch: async () => response });
    assert.equal((await raced.run(request("focus"))).status, 409);
    assert.deepEqual(raced.audits, []);
  }
});

test("history survives failure of the secondary audit write", async () => {
  const { run, writes } = fixture({}, { audit: async () => { throw new Error("Offline"); } });
  const { status, payload } = await run(request("exercise"));
  assert.equal(status, 200);
  assert.equal(payload.auditPending, true);
  assert.equal(writes.length, 1);
  const history = (await run()).payload.events.filter(event => event.id === ids.exercise);
  assert.deepEqual(history.map(event => event.event).sort(), ["archived", "reactivated"]);
});

test("older archived records beyond one batch stay available", async () => {
  const goals = Array.from({ length: 201 }, (_, i) => item("goal", { id: uuid(1000 + i) }));
  const { run, reads } = fixture({ idp_development_goals: goals });
  const result = await run();
  assert.equal(result.status, 200);
  assert.equal(result.payload.items.filter(row => row.kind === "goal").length, goals.length);
  assert.ok(result.payload.items.some(row => row.id === goals.at(-1).id));
  for (const { params } of reads) assertScope(params);
});

test("the caller cannot supply arbitrary changes, ambiguous player IDs or an unknown kind", async () => {
  const { run, writes } = fixture();
  const duplicate = new URLSearchParams(query);
  duplicate.append("playerId", "other");
  assert.equal((await run(undefined, { query: duplicate })).status, 400);
  for (const fields of [{ id: "bad-id" }, { id: [ids.goal] }, { id: ids.goal + " " }, { rowVersion: 0 }, { kind: "evidence" },
    { operation: "replace" }, { metadata: {} }, { deleted_at: null }, { playerId: "other" }]) {
    assert.equal((await run(request("goal", fields))).status, 400);
  }
  assert.deepEqual(writes, []);
});
