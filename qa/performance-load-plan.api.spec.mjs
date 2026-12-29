import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import endpoint from "../api/performance-load-plan.js";
import sourceContracts from "../api/_lib/performance-load-sources.js";
import rangeContracts from "../api/_lib/performance-gps-range.js";
import checkinContracts from "../api/_lib/performance-checkins.js";
import { createLoadPlanApi } from "../src/modules/performance/performance-load-plan-api.mjs";

import platformSecurity from "../api/_lib/platform-security.js";

// Each test owns a fresh rate-limit window. Requests within a test still share it.
test.beforeEach(() => platformSecurity.rateLimitBuckets.clear());
const { createPerformanceLoadPlanHandler } = endpoint;
const { resolvePerformanceTeam, readPerformanceActivities, readPerformanceSources,
  readArchivedPerformancePlayer, readArchivedPerformanceSources } = sourceContracts;
const actorId = "5fde923a-69d6-4806-ba5c-c6a47cef514f";
const teamId = "c42c5d9e-d78b-4267-9ad8-1663360a84fe";
const organizationId = "8065153f-58c1-4955-a0ee-361a4255431b";
const week = "2026-11-23";
const subjectKey = "player:squad-athlete";
const activityId = "central-training";
const secondSubjectKey = "player:second-athlete";
const saved = { kind: "plan", subjectKey, activityId, revision: 0, targets: { distance: 5200, sprint: 0 } };
const formerId = "former-athlete";
const archiveSnapshot = {
  players: [{ id: "squad-athlete" }],
  archivedPlayers: [{ id: formerId, name: "Former Athlete", archivedAt: "2026-11-25T02:00:00.000Z", archiveVersion: 1 }],
};
const afterArchiveActivity = "after-archive";
const historicalActivities = [
  { id: "baseline-1", date: "2026-11-16", type: "training" },
  { id: "baseline-2", date: "2026-11-21", type: "training" },
  { id: activityId, date: "2026-11-24", type: "training" },
  { id: afterArchiveActivity, date: "2026-11-25", type: "training" },
];

function archiveReads(squad = archiveSnapshot, activities = historicalActivities) {
  const readState = async (key) => ({ value: JSON.stringify(key === "football-player-profiles-v1"
    ? squad : { events: activities }) });
  return {
    readArchivedPlayer: (playerId) => readArchivedPerformancePlayer(playerId, readState),
    readArchivedSources: (from, end, player) => readArchivedPerformanceSources(from, end, player, readState),
  };
}

function platformFixture(roles = ["performance"]) {
  return {
    ok: true,
    actor: { id: actorId, status: "active" },
    scope: {
      teams: [{ id: teamId, organizationId, status: "active" }],
      memberships: roles.map((role) => ({ status: "active", scope: "team", organizationId, teamId, role })),
    },
  };
}

async function send(handler, method, body, signedIn = true, requestedWeek = week, view = "", query = {}) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
  req.method = method;
  const params = (method === "POST" && view.startsWith("coach-")) || view.startsWith("wellness-body-") || view === "archived-gps-range"
    ? { view, ...query } : { week: requestedWeek, view, ...query };
  req.url = `/api/performance-load-plan?${new URLSearchParams(params)}`;
  req.headers = signedIn ? { authorization: "Bearer example" } : {};
  const headers = {};
  const res = {
    setHeader(key, value) { headers[key.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body, headers };
}

function fixture({
  registerRpc, targetRevisions, roles, tenantMatch = true, conflict = false, readActuals, readGpsSnapshots, rangeSources, readBodyReports,
  readBodyPolicy = async () => null, medicalActivities = [], archivedReads, checkins, archivedLoadRecords,
} = {}) {
  const calls = [];
  const handler = createPerformanceLoadPlanHandler({
    readAccess: async () => ({}),
    readActuals, readGpsSnapshots, readBodyReports, readBodyPolicy, checkins, registerRpc, ...archivedReads,
    readMedicalActivities: async (from, end) => {
      calls.push({ activityRange: [from, end] });
      return medicalActivities;
    },
    readActor: async (auth) => auth ? { id: actorId, role: "admin" } : null,
    readScope: async () => platformFixture(roles),
    resolveTeam: (platform, action) => resolvePerformanceTeam(platform, action, async (table, query) => {
      expect(table).toBe("platform_teams");
      expect(query.id).toBe(`in.(${teamId})`);
      expect(query["metadata->>legacyTeamId"]).toBe("eq.team-north-carolina-courage");
      expect(query["platform_organizations.metadata->>legacyOrganization"]).toBe("eq.football-science-live");
      return { ok: true, rows: tenantMatch ? [{ id: teamId, organization_id: organizationId }] : [] };
    }),
    readSources: async (start, end) => {
      calls.push({ sourceWeek: [start, end] });
      if (rangeSources) return rangeSources;
      return { subjectKeys: new Set([subjectKey, secondSubjectKey, "role:Midfielder", "team"]), activityIds: new Set([activityId]) };
    },
    rpc: async (operation, scope, fields) => {
      calls.push({ operation, scope, fields });
      if (operation === "revisions") return {ok:true,data:targetRevisions};
      if (conflict) return { ok: false, data: { code: "40001" } };
      return { ok: true, data: operation === "read" ? archivedLoadRecords ?? [{ ...saved, revision: 1 }] : null };
    },
  });
  return { handler, calls };
}

test("only editors may read change history or submit a controlled reason with a plan",async()=>{
  const {handler,calls} = fixture();
  const write = reason => send(handler,"POST",{week,records:[saved],reason});
  expect((await write("free text")).status).toBe(400);
  expect((await write("minutes")).status).toBe(200);
  expect(calls.find(c=>c.operation==="save_explained")?.fields.p_reason).toBe("minutes");
  const query = {player:"squad-athlete",activity:activityId};
  const read = (fn,args) => send(fn,"GET",undefined,true,week,"target-history",args);
  expect((await read(fixture({roles:["coach"]}).handler,query)).status).toBe(403);
  expect((await read(handler,{...query,player:"other"})).status).toBe(400);
  const revision = {revision:2,reason:"minutes",distance:5500};
  const source = fixture({targetRevisions:[revision]});
  expect((await read(source.handler,query)).body.revisions).toEqual([revision]);
});

test("briefing publication, acknowledgement and access use the exact session, role and team", async () => {
  const date = "2026-11-24";
  const rangeSources = { activities:[{id:activityId,date,type:"training"}] };
  const calls = [];
  const briefRpc = async (name,fields) => {
    calls.push({name,fields});
    return fields.p_expected === 44 ? {conflict:true} : {revision:1,canPublish:true,canAck:true};
  };
  const prepare = (role,tenantMatch=true) => fixture({roles:[role],tenantMatch,rangeSources,archivedReads:{briefRpc}}).handler;
  const staff = prepare("performance"), coach = prepare("coach");
  const read = handler => send(handler,"GET",undefined,true,week,"coach-brief",{activityId,date});
  const publish = (handler,extra) => send(handler,"POST",{week,date,activityId,revision:0,owner:"head-coach",message:"Review",...extra},true,week,"coach-brief");
  const ack = (handler,extra) => send(handler,"POST",{week,date,activityId,revision:1,...extra},true,week,"coach-receipt");
  expect((await read(prepare("performance",false))).status).toBe(403);
  expect((await read(prepare("guest"))).status).toBe(403);
  expect((await publish(coach)).status).toBe(403);
  expect((await ack(staff)).status).toBe(403);
  expect((await ack(coach,{readerId:actorId})).status).toBe(400);
  expect((await publish(staff,{date:week})).status).toBe(409);
  expect(calls).toHaveLength(0);
  expect((await publish(staff)).body.brief).toMatchObject({revision:1,canPublish:true,canAck:false});
  expect((await read(coach)).body.brief).toMatchObject({canPublish:false,canAck:true});
  expect((await ack(coach)).status).toBe(200);
  expect(calls.at(-1)).toMatchObject({name:"performance_session_brief",fields:{p_org:organizationId,p_team:teamId,p_actor:actorId,p_expected:1,p_action:"ack"}});
  expect((await publish(staff,{revision:44})).status).toBe(409);
});

test("full Wellness body history requires explicit exact Medical membership and one Squad player", async () => {
  const report = { version: 1, mapVersion: "athlete-v1", mode: "none", sensations: [] };
  const readBodyReports = async (operation, fields) => {
    if (operation === "read_performance_medical_wellness_activity_context") return [];
    expect(operation).toBe("read_performance_medical_wellness_body_reports");
    expect(fields).toEqual({
      p_actor_id: actorId, p_team_id: teamId, p_organization_id: organizationId, p_player_id: "squad-athlete",
    });
    return [{ date: week, bodyReport: report, owner_id: "private" }];
  };
  const view = "wellness-body-reports";
  const query = { teamId, player: "squad-athlete" };
  const medical = fixture({ roles: ["admin", "medical"], readBodyReports });
  const read = (handler, options = {}) => send(handler, options.method ?? "GET", undefined, options.signedIn ?? true,
    week, view, options.query ?? query);
  const result = await read(medical.handler);
  expect(result).toMatchObject({ status: 200, body: {
    ok: true, reports: [{ date: week, bodyReport: report }], activityContext: [],
  } });
  expect(result.headers["cache-control"]).toBe("private, no-store");
  expect((await read(medical.handler, { signedIn: false })).status).toBe(401);
  expect((await read(medical.handler, { method: "POST" })).status).toBe(405);
  expect((await read(medical.handler, { query: { player: "squad-athlete" } })).status).toBe(400);
  expect((await read(medical.handler, { query: { ...query, teamId: actorId } })).status).toBe(403);
  const blocked = () => { throw new Error("Unauthorized scope reached the report store."); };
  for (const roles of [["performance"], ["admin"], ["club-admin"], ["coach"]]) {
    expect((await read(fixture({ roles, readBodyReports: blocked }).handler)).status).toBe(403);
  }
  expect((await read(fixture({ roles: ["medical"], tenantMatch: false, readBodyReports: blocked }).handler)).status).toBe(403);
  expect(medical.calls).toEqual([]);
});

test("Medical activity context only describes exact recorded RPE and preserves review alerts", async () => {
  const sensation = { id: actorId, region: "left-calf", view: "back", type: "tightness", intensity: 3 };
  const reports = [{ date: week, bodyReport: { version: 1, mapVersion: "athlete-v1", mode: "reported", sensations: [sensation] } }];
  const exact = { id: "training", date: week, type: "training", title: " Main training ", note: "private" };
  const activities = [exact,
    { ...exact, id: "match", type: "match", title: "Match" },
    { ...exact, id: "wrong-date", date: "2026-11-24" },
    { ...exact, id: "wrong-type", type: "match" },
    { ...exact, id: "cancelled", status: "cancelled" },
    { ...exact, id: "private", visibility: "staff" },
    { ...exact, id: "scheduled-only" },
  ];
  const scopedReplies = async (operation, fields) => {
    expect(fields).toMatchObject({
      p_actor_id: actorId, p_team_id: teamId, p_organization_id: organizationId, p_player_id: "squad-athlete",
    });
    if (operation === "read_performance_medical_wellness_body_reports") return reports;
    expect(operation).toBe("read_performance_medical_wellness_activity_context");
    expect(fields.p_report_days).toEqual([week]);
    return [
      { activityId: "training", date: week, rating: 0, answeredBy: "private" },
      { activityId: "match", date: week, type: "match", rating: 7 },
      ...["wrong-date", "wrong-type", "cancelled", "private", "missing"].map((activityId) => ({
        activityId, date: week, type: "training",
      })),
    ];
  };
  const { handler, calls } = fixture({ roles: ["medical"], medicalActivities: activities,
    readBodyReports: scopedReplies, readBodyPolicy: async () => ({ alerts: { new: true } }) });
  const response = await send(handler, "GET", undefined, true, week, "wellness-body-reports", { teamId, player: "squad-athlete" });
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ ok: true, reports,
    reviewAlerts: [{ id: sensation.id, date: week, reasons: ["new"] }],
    activityContext: [
      { date: week, type: "training", title: "Main training", source: "recorded-rpe" },
      { date: week, type: "match", title: "Match", source: "recorded-rpe" },
    ],
  });
  expect(calls).toEqual([{ activityRange: [week, "2026-11-24"] }]);

  const missing = fixture({ roles: ["medical"], readBodyReports: scopedReplies });
  const unavailable = await send(missing.handler, "GET", undefined, true, week, "wellness-body-reports",
    { teamId, player: "squad-athlete" });
  expect(unavailable.body).toEqual({ ok: true, reports, activityContext: [] });
});

test("the Medical activity source reads only the central Schedule and drops ambiguous activity IDs", async () => {
  const selected = { id: "active", date: week, type: "training", title: "Training" };
  const events = [selected,
    { ...selected, id: "duplicate" }, { ...selected, id: "duplicate", date: "2026-11-24" },
    { ...selected, id: "deleted", deletedAt: "2026-11-23" }, { ...selected, id: "outside", date: "2026-11-22" },
  ];
  const reads = [];
  expect(await readPerformanceActivities(week, "2026-11-24", async (key) => {
    reads.push(key);
    return { value: JSON.stringify({ events }) };
  })).toEqual([selected]);
  expect(reads).toEqual(["football-schedule-v1"]);
});

test("the Medical team heatmap returns only bounded counts and requires exact Medical membership", async () => {
  const view = "wellness-body-heatmap";
  const query = { teamId };
  const stored = { from: "2026-11-01", through: "2026-11-30", regions: [
    { region: "left-achilles", players: 2, reports: 3, playerIds: ["private"], note: "private" },
  ], exposures: ["private"], notes: "private" };
  const readBodyReports = async (operation, fields) => {
    expect(operation).toBe("read_performance_medical_wellness_body_heatmap");
    expect(fields).toEqual({ p_actor_id: actorId, p_team_id: teamId, p_organization_id: organizationId });
    return stored;
  };
  const request = (handler, requestedQuery = query) => send(handler, "GET", undefined, true, week, view, requestedQuery);
  const medical = fixture({ roles: ["medical"], readBodyReports });
  expect(await request(medical.handler)).toMatchObject({
    status: 200,
    body: { ok: true, from: stored.from, through: stored.through, regions: [{ region: "left-achilles", players: 2, reports: 3 }] },
  });
  expect((await request(medical.handler, { ...query, from: "2026-01-01" })).status).toBe(400);
  expect((await request(medical.handler, { ...query, player: "squad-athlete" })).status).toBe(400);
  expect((await request(medical.handler, { teamId: actorId })).status).toBe(403);
  expect((await request(fixture({ roles: ["performance", "admin"], readBodyReports }).handler)).status).toBe(403);
  expect((await request(fixture({ roles: ["medical"], tenantMatch: false, readBodyReports }).handler)).status).toBe(403);
  for (const invalid of [
    { ...stored, from: "2026-10-31" },
    { ...stored, regions: [{ region: "invalid", players: 1, reports: 1 }] },
    { ...stored, regions: [{ region: "left-achilles", players: 1, reports: 31 }] },
  ]) {
    expect((await request(fixture({ roles: ["medical"], readBodyReports: async () => invalid }).handler)).status).toBe(503);
  }
});

test("saved load plans use exact team membership and preserve zero values and revisions", async () => {
  const { handler, calls } = fixture({ roles: ["coach", "performance"] });
  const write = await send(handler, "POST", { week, records: [saved] });
  expect(write.status).toBe(200);
  expect(write.headers["cache-control"]).toBe("private, no-store");
  expect(write.body).toMatchObject({ canEdit: true, records: [{ ...saved, revision: 1 }] });
  expect(calls).toEqual([
    { sourceWeek: [week, "2026-11-30"] },
    { operation: "save", scope: { actor: { id: actorId, role: "performance" }, teamId, organizationId, canEdit: true },
      fields: { p_records: [{ kind: "plan", subject_key: subjectKey, activity_id: activityId, base_revision: 0,
        distance_m: 5200, hsr_m: undefined, sprint_m: 0 }] } },
  ]);
  const read = await send(handler, "GET");
  expect(read.body.records).toEqual(write.body.records);
  expect(read.body.gpsActuals).toEqual({ status: "not-connected", rows: [] });
  expect(read.body.planningSources).toEqual({ playerIds: ["squad-athlete", "second-athlete"], activityIds: [activityId] });
  expect(calls.at(-1).fields).toEqual({ p_subject_keys: [subjectKey, secondSubjectKey, "role:Midfielder", "team", `week:${week}`], p_activity_ids: [activityId] });
});

test("unmapped teams and unauthorized roles cannot touch the legacy owner state", async () => {
  const foreign = fixture({ tenantMatch: false });
  expect((await send(foreign.handler, "GET")).status).toBe(403);
  expect(foreign.calls).toEqual([]);
  const coach = fixture({ roles: ["coach"] });
  expect((await send(coach.handler, "POST", { week, records: [saved] })).status).toBe(403);
  expect((await send(coach.handler, "GET", undefined, false)).status).toBe(401);
  expect(coach.calls).toEqual([]);
  const read = await send(coach.handler, "GET");
  expect(read.status).toBe(200);
  expect(read.body.canEdit).toBe(false);
});

test("invalid references and dates are rejected, and stale revisions return a recoverable conflict", async () => {
  const { handler, calls } = fixture({ conflict: true });
  expect((await send(handler, "GET", undefined, true, "2026-02-30")).status).toBe(400);
  expect((await send(handler, "POST", { week, records: [{ ...saved, subjectKey: "player:unknown" }] })).status).toBe(400);
  expect((await send(handler, "POST", { week, records: [{ ...saved, activityId: "not-scheduled" }] })).status).toBe(400);
  expect((await send(handler, "POST", { week, records: [{ ...saved, targets: { hsr: 50.5 } }] })).status).toBe(400);
  expect((await send(handler, "POST", { week, records: [saved, saved] })).status).toBe(400);
  expect(calls.every((call) => !call.operation)).toBe(true);
  expect((await send(handler, "POST", { week, records: [saved] })).status).toBe(409);
});

test("the owner projection uses saved identities and activities within the requested week", async () => {
  const players = [
    { id: "squad-athlete", roleGroup: "Midfielder" },
    { id: "removed" },
    { id: "archived", archivedAt: "2026-09-01" },
    { id: "deleted", deletedAt: "2026-09-01" },
    { id: "academy", rosterType: "academy", countsInSquad: true, roleGroup: "Academy unit" },
    { id: "guest", playerType: "Training guest", temporaryFrom: week, temporaryTo: "2026-11-29" },
    { id: "trial", rosterType: "trialist" },
    { id: "loan", rosterType: "loan" },
    { id: "non-member", countsInSquad: false },
    { id: "legacy-member", rosterType: "Squad player", countsInSquad: true },
    { id: "ambiguous" }, { id: "ambiguous" },
  ];
  const events = [
    { id: activityId, date: week, type: "training" },
    { id: "fixture", date: "2026-11-29", type: "match" },
    { id: "meeting", date: week, type: "meeting" },
    { id: "outside", date: "2026-11-30", type: "training" },
  ];
  const snapshots = {
    "football-player-profiles-v1": { players, removedPlayerIds: ["removed"] },
    "football-schedule-v1": { events },
  };
  const sources = await readPerformanceSources(week, "2026-11-30", async (key) => {
    expect(Object.hasOwn(snapshots, key)).toBe(true);
    return { key, value: JSON.stringify(snapshots[key]) };
  });
  expect([...sources.subjectKeys]).toEqual(["team", subjectKey, "player:legacy-member", "role:Midfielder"]);
  expect(sources.players.map(({ id }) => id)).toEqual(["squad-athlete", "legacy-member"]);
  expect([...sources.activityIds]).toEqual([activityId, "fixture"]);
});

test("archived weekly Performance reads only the former player's IDs and includes their last club day", async () => {
  const own = { ...saved, subjectKey: `player:${formerId}`, revision: 1 };
  const row = (playerId, activityId) => ({ playerId, activityId, metrics: { distance: 5200 }, comparable: ["distance"] });
  const readActuals = async (query) => {
    expect(query).toMatchObject({ teamId, organizationId, playerIds: [formerId], activityIds: [activityId] });
    return { rows: [row(formerId, activityId), row(formerId, afterArchiveActivity), row("squad-athlete", activityId)] };
  };
  const { handler, calls } = fixture({ archivedReads: archiveReads(), readActuals, archivedLoadRecords: [
    own, { ...own, activityId: afterArchiveActivity }, saved,
  ] });
  const response = await send(handler, "GET", undefined, true, week, "archived-week", { player: formerId });
  expect(response).toMatchObject({ status: 200, body: { canEdit: false, records: [own],
    planningSources: { playerIds: [formerId], activityIds: [activityId] },
    gpsActuals: { status: "ready", rows: [row(formerId, activityId)] },
  } });
  expect(calls.at(-1).fields).toEqual({ p_subject_keys: [own.subjectKey], p_activity_ids: [activityId] });
  expect((await send(handler, "POST", { week, records: [own] }, true, week, "archived-week", { player: formerId })).status).toBe(405);
  expect((await send(handler, "GET", undefined, true, "2026-11-30", "archived-week", { player: formerId })).status).toBe(400);
  expect((await send(handler, "GET", undefined, true, week, "archived-week", { player: "squad-athlete" })).status).toBe(404);
  expect((await send(handler, "GET", undefined, true, week, "archived-week", { player: formerId, teamId })).status).toBe(400);
  expect((await send(handler, "GET", undefined, false, week, "archived-week", { player: formerId })).status).toBe(401);
  expect(calls).toHaveLength(1);
});

test("the historical roster rejects archived identities that are active, deleted, duplicated, temporary or invalid", async () => {
  const player = archiveSnapshot.archivedPlayers[0];
  for (const badState of [
    { ...archiveSnapshot, players: [{ id: formerId }] },
    { ...archiveSnapshot, removedPlayerIds: [formerId] },
    { ...archiveSnapshot, archivedPlayers: [player, player] },
    { ...archiveSnapshot, archivedPlayers: [{ ...player, rosterType: "trialist" }] },
    { ...archiveSnapshot, archivedPlayers: [{ ...player, archivedAt: "2026-02-30T00:00:00.000Z" }] },
    { ...archiveSnapshot, archivedPlayers: [{ ...player, archiveVersion: 0 }] },
  ]) expect(await archiveReads(badState).readArchivedPlayer(formerId)).toBeNull();
});

test("archived RPE reuses authorized check-in reads without returning wellness or account access", async () => {
  const answer = { playerId: formerId, activityId, date: "2026-11-24", rating: 0, answeredAt: "2026-11-24T19:00:00Z" };
  const checkins = (options) => checkinContracts.handleStaffCheckins(options, { rpc: async (name, fields) => {
    expect(name).toBe("read_performance_player_checkins");
    expect(fields).toEqual({ p_actor_id: actorId, p_organization_id: organizationId, p_team_id: teamId,
      p_week: week, p_player_ids: [formerId], p_activity_ids: [activityId] });
    return {
      wellness: [{ playerId: formerId, date: "2026-11-24", score: null, source: "player",
        sleepQuality: "1 / 5", stress: "1 / 5", fatigue: "1 / 5", soreness: "1 / 5" }],
      rpe: [answer, { ...answer, playerId: "squad-athlete" }, { ...answer, activityId: afterArchiveActivity }],
      linkedPlayerIds: [formerId],
    };
  } });
  const query = { player: formerId };
  const staff = fixture({ archivedReads: archiveReads(), checkins });
  expect(await send(staff.handler, "GET", undefined, true, week, "archived-checkins", query)).toMatchObject({
    status: 200, body: {
      rpe: [answer], linkedPlayerIds: [], wellness: [], canManageAccounts: false,
      activities: [{ id: activityId, canOpen: false }], players: [{ id: formerId, name: "Former Athlete" }],
    },
  });
  expect((await send(fixture({ roles: ["coach"], archivedReads: archiveReads(), checkins }).handler,
    "GET", undefined, true, week, "archived-checkins", query)).status).toBe(403);
  expect((await send(staff.handler, "POST", { week, action: "open-rpe" }, true, week, "archived-checkins", query)).status).toBe(405);
  expect((await send(staff.handler, "GET", undefined, true, week, "archived-checkins")).status).toBe(400);
});

test("archived weekly GPS and RPE apply the selected season's dates to partial weeks", async () => {
  const previousSeasonActivity = { id: "previous-season", date: week, type: "training" };
  const activities = [...historicalActivities, previousSeasonActivity];
  const row = (id, date) => ({ playerId: formerId, activityId: id, date, rating: 4 });
  const checkins = (options) => checkinContracts.handleStaffCheckins(options, { rpc: async (name, fields) => {
    expect(name).toBe("read_performance_player_checkins");
    expect(fields.p_activity_ids).toEqual([activityId]);
    return { wellness: [], linkedPlayerIds: [], rpe: [
      row(previousSeasonActivity.id, week), row(activityId, "2026-11-24"),
    ] };
  } });
  const readActuals = async ({ activityIds }) => {
    expect(activityIds).toEqual([activityId]);
    return { rows: [
      { playerId: formerId, activityId: previousSeasonActivity.id, metrics: { distance: 1500 } },
      { playerId: formerId, activityId, metrics: { distance: 3500 } },
    ] };
  };
  const { handler } = fixture({ archivedReads: archiveReads(archiveSnapshot, activities), readActuals, checkins });
  const range = { from: "2026-11-24", through: "2028-12-31" };
  const api = createLoadPlanApi(async () => "example", async (url) => {
    const { view, week, ...params } = Object.fromEntries(new URL(url, "https://example.test").searchParams);
    const result = await send(handler, "GET", undefined, true, week, view, params);
    return Response.json(result.body, { status: result.status });
  });
  const signal = new AbortController().signal;
  expect(await api.readArchivedWeek(week, formerId, signal, { range })).toMatchObject({
    planningSources: { activityIds: [activityId] },
    gpsActuals: { rows: [{ activityId, metrics: { distance: 3500 } }] },
  });
  expect(await api.readCheckins(week, formerId, signal, { archived: true, range })).toMatchObject({
    activities: [{ id: activityId }], rpe: [row(activityId, "2026-11-24")],
  });
  for (const dates of [{ from: range.from }, { through: range.through },
    { from: "2026-11-25", through: "2026-11-27" }, { from: "2026-11-21", through: "2026-11-22" }]) {
    expect((await send(handler, "GET", undefined, true, week, "archived-week", { player: formerId, ...dates })).status).toBe(400);
  }
});

test("archived season GPS totals use the exact player and clip to the archive day", async () => {
  const observation = (activityId, distance, playerId = formerId, comparable = ["hsr"]) => ({
    playerId, activityId, metrics: { distance, hsr: distance / 10, sprint: 0 }, comparable,
  });
  const readGpsSnapshots = async (scope, bounds) => {
    expect(scope).toMatchObject({ teamId, organizationId });
    expect(bounds).toMatchObject({ from: "2026-11-17", through: "2026-11-24", end: "2026-11-25" });
    return [
      { week_start: "2026-11-16", observations: [observation("baseline-1", 2000), observation("baseline-2", 3000)] },
      { week_start: week, observations: [observation(activityId, 4000, formerId, ["sprint"]),
        observation(afterArchiveActivity, 9000), observation(activityId, 9000, "squad-athlete")] },
    ];
  };
  const { handler, calls } = fixture({ roles: ["coach"], archivedReads: archiveReads(), readGpsSnapshots });
  const api = createLoadPlanApi(async () => "example", async (url) => {
    const { view, ...params } = Object.fromEntries(new URL(url, "https://example.test").searchParams);
    expect(view).toBe("archived-gps-range");
    const result = await send(handler, "GET", undefined, true, "", view, params);
    expect(result.headers["cache-control"]).toBe("private, no-store");
    expect(result.body).toMatchObject({ from: "2026-11-17", through: "2026-11-24", playerId: formerId });
    return Response.json(result.body, { status: result.status });
  });
  const totals = await api.readArchivedGpsRange("2026-11-17", "2026-11-30", formerId, new AbortController().signal);
  expect(totals).toMatchObject({
    status: "ready", rosterSize: 1, scheduled: 2,
    all: { players: 1, activities: 2, metrics: {
      distance: { average: 7000, players: 1 }, hsr: { average: 300, players: 1 }, sprint: { average: 0, players: 1 },
    } },
    weeks: [{ week: "2026-11-16", activities: 1 }, { week, activities: 1 }],
  });
  const view = "archived-gps-range";
  const query = { from: "2026-11-17", through: "2026-11-30", player: formerId };
  expect((await send(handler, "GET", undefined, false, "", view, query)).status).toBe(401);
  expect((await send(handler, "POST", {}, true, "", view, query)).status).toBe(405);
  expect((await send(handler, "GET", undefined, true, "", view, { ...query, player: "squad-athlete" })).status).toBe(404);
  expect((await send(handler, "GET", undefined, true, "", view, { ...query, from: "2026-11-25" })).status).toBe(400);
  expect((await send(handler, "GET", undefined, true, "", view, { ...query, from: "2025-11-24" })).status).toBe(400);
  expect((await send(handler, "GET", undefined, true, "", view, { ...query, teamId })).status).toBe(400);
  expect(calls).toEqual([]);
});

test("an archived GPS baseline uses the four weeks up to the archive day when a later week is selected", async () => {
  const observation = (activityId, distance, playerId = formerId) => ({
    playerId, activityId, metrics: { distance, hsr: distance / 10, sprint: 0 }, comparable: ["hsr", "sprint"],
  });
  const readGpsSnapshots = async (_scope, bounds) => {
    expect(bounds).toMatchObject({ from: "2026-10-28", through: "2026-11-24", end: "2026-11-25" });
    return [
      { week_start: "2026-11-16", observations: [observation("baseline-1", 2000), observation("baseline-2", 3000)] },
      { week_start: week, observations: [observation(activityId, 4000), observation(afterArchiveActivity, 9000),
        observation(activityId, 9000, "squad-athlete")] },
    ];
  };
  const { handler } = fixture({ roles: ["coach"], archivedReads: archiveReads(), readGpsSnapshots });
  const adapter = createLoadPlanApi(async () => "example", async (url) => {
    const params = new URL(url, "https://example.test").searchParams;
    expect(params.get("view")).toBe("archived-gps-player-baseline");
    const result = await send(handler, "GET", undefined, true, params.get("week"), params.get("view"), { player: params.get("player") });
    return Response.json(result.body, { status: result.status });
  });
  const baseline = await adapter.readGpsPlayerBaseline("2026-11-30", formerId, new AbortController().signal, { archived: true });
  expect(baseline).toEqual({ byType: {training:baseline.metrics,recovery:{},match:{}}, status: "ready", from: "2026-10-28", through: "2026-11-24", minimumSessions: 3, metrics: {
    distance: { count: 3, average: 3000 }, hsr: { count: 3, average: 300 }, sprint: { count: 3, average: 0 },
  } });
});

test("GPS ranges use published weeks and average each Squad player's subtotal without archive rows or duplicates", async () => {
  const rangeSources = {
    players: [{ id: "a" }, { id: "b" }, { id: "c" }],
    activities: [
      { id: "training", date: "2026-11-17", type: "training" },
      { id: "match", date: "2026-11-23", type: "match" },
      { id: "recovery", date: "2026-11-25", type: "recovery" },
    ],
  };
  const row = (playerId, activityId, metrics, comparable = [], sessionDurationMinutes) =>
    ({ playerId, activityId, metrics, comparable, sessionDurationMinutes });
  const snapshotRows = [
    { week_start: "2026-11-16", observations: [
      row("a", "training", { distance: 4000, hsr: 900, hml: 600, maxSpeed: 27 }, [], 60),
      row("b", "training", { distance: 0, hsr: 0 }, ["hsr"], 0),
      row("c", "training", { distance: 8000 }),
      row("c", "training", { distance: 9000 }),
      row("former-player", "training", { distance: 9700 }),
      row("b", "match", { distance: 20000 }),
    ] },
    { week_start: "2026-11-23", observations: [
      row("a", "match", { distance: 8000, hsr: 400, hml: 1000, maxSpeed: 33 }, ["hsr"], 90),
      row("b", "unmatched", { distance: 6000 }),
    ] },
  ];
  const tables = [];
  const readGpsSnapshots = (scope, bounds) => rangeContracts.readPublishedGpsSnapshots(scope, bounds, async (table, query) => {
    tables.push(table);
    expect(query).toMatchObject({ organization_id: `eq.${organizationId}`, team_id: `eq.${teamId}` });
    if (table === "performance_gps_imports") {
      expect(query.is_current).toBe("eq.true");
      return { ok: true, rows: [{ dataset_sha256: "a".repeat(64) }] };
    }
    expect(query).toMatchObject({ dataset_sha256: `eq.${"a".repeat(64)}`, select: "week_start,observations",
      and: "(week_start.gte.2026-11-16,week_start.lte.2026-11-23)" });
    return { ok: true, rows: snapshotRows };
  });
  const { handler, calls } = fixture({ rangeSources, readGpsSnapshots });
  const dates = { from: "2026-11-17", through: "2026-11-25" };
  expect((await send(handler, "GET", undefined, false, "", "gps-range", dates)).status).toBe(401);
  expect((await send(handler, "GET", undefined, true, "", "gps-range", { ...dates, from: "2025-11-24" })).status).toBe(400);
  const response = await send(handler, "GET", undefined, true, "", "gps-range", dates);
  expect(response.status).toBe(200);
  expect(response.headers["cache-control"]).toBe("private, no-store");
  expect(tables).toEqual(["performance_gps_imports", "performance_gps_week_snapshots"]);
  expect(calls).toEqual([{ sourceWeek: ["2026-11-17", "2026-11-26"] }]);
  expect(response.body.gpsRange).toMatchObject({
    status: "ready", rosterSize: 3, scheduled: 3,
    all: { players: 2, activities: 2, metrics: {
      distance: { average: 6000, players: 2 }, hml: { average: 1600, players: 1 },
      hsr: { average: 200, players: 2 }, gpsMinutes: { average: 75, players: 2 }, maxSpeed: { average: 33, players: 1 },
    } },
    training: { metrics: { distance: { average: 2000, players: 2 }, hsr: { average: 0, players: 1 } } },
    matches: { metrics: { distance: { average: 8000, players: 1 } } },
    weeks: [{ week: "2026-11-16", activities: 1 }, { week: "2026-11-23", activities: 1 }],
  });
  expect(response.body.gpsRange.all.metrics.sprint).toBeUndefined();
});

test("a personal GPS baseline averages only the selected player's comparable published sessions before the week", async () => {
  const playerId = "squad-athlete";
  const otherPlayer = "second-athlete";
  const rangeSources = {
    squadPlayerIds: new Set([playerId, otherPlayer]),
    activities: [
      ["old-training", "2026-10-25"], ["first-training", "2026-10-26"], ["second-training", "2026-11-03"],
      ["duplicate", "2026-11-10"], ["last-match", "2026-11-22"], ["this-week", "2026-11-23"],
    ].map(([id, date]) => ({ id, date, type: id === "last-match" ? "match" : "training" })),
  };
  const row = (activityId, metrics, comparable = ["hsr", "sprint"], exactPlayer = playerId) =>
    ({ playerId: exactPlayer, activityId, metrics, comparable });
  const snapshotRows = [
    { week_start: "2026-10-19", observations: [row("old-training", { distance: 50000, hsr: 1000 })] },
    { week_start: "2026-10-26", observations: [
      row("first-training", { distance: 0, hsr: 50, sprint: 0, hml: 100 }),
      row("first-training", { distance: 100000, hsr: 99000 }, ["hsr"], otherPlayer),
      row("second-training", { distance: 100000, hsr: 900 }, ["hsr"]),
    ] },
    { week_start: "2026-11-02", observations: [
      row("second-training", { distance: 4500, hsr: 100, sprint: 100 }, ["sprint"]),
      row("missing-schedule", { distance: 50000, hsr: 99999 }),
    ] },
    { week_start: "2026-11-09", observations: [
      row("duplicate", { distance: 50000, hsr: 2000, sprint: 2000 }),
      row("duplicate", { distance: 50000, hsr: 2000, sprint: 2000 }),
    ] },
    { week_start: "2026-11-16", observations: [
      row("last-match", { distance: 6000, hsr: 250, sprint: 50 }),
    ] },
    { week_start: "2026-11-23", observations: [row("this-week", { distance: 50000, hsr: 99999 })] },
  ];
  const tables = [];
  const readGpsSnapshots = (scope, bounds) => rangeContracts.readPublishedGpsSnapshots(scope, bounds, async (table, query) => {
    tables.push(table);
    expect(query).toMatchObject({ organization_id: `eq.${organizationId}`, team_id: `eq.${teamId}` });
    if (table === "performance_gps_imports") {
      expect(query.is_current).toBe("eq.true");
      return { ok: true, rows: [{ dataset_sha256: "a".repeat(64) }] };
    }
    expect(query).toMatchObject({ dataset_sha256: `eq.${"a".repeat(64)}`,
      and: "(week_start.gte.2026-10-26,week_start.lte.2026-11-16)", select: "week_start,observations" });
    return { ok: true, rows: snapshotRows };
  });
  const { handler, calls } = fixture({ roles: ["coach"], rangeSources, readGpsSnapshots });
  const result = await send(handler, "GET", undefined, true, week, "gps-player-baseline", { player: playerId });
  expect(result.status).toBe(200);
  expect(result.headers["cache-control"]).toBe("private, no-store");
  expect(calls).toEqual([{ sourceWeek: ["2026-10-26", "2026-11-23"] }]);
  expect(tables).toEqual(["performance_gps_imports", "performance_gps_week_snapshots"]);
  expect(result.body).toEqual({
    ok: true, week, playerId, gpsBaseline: {
      status: "ready", from: "2026-10-26", through: "2026-11-22", minimumSessions: 3,
      byType: {
        training:{ distance:{count:2,average:null}, hsr:{count:1,average:null}, sprint:{count:2,average:null} },
        match:{ distance:{count:1,average:null}, hsr:{count:1,average:null}, sprint:{count:1,average:null} },
        recovery:{},
      },
      metrics: { distance: { count: 3, average: 3500 }, hsr: { count: 2, average: null }, sprint: { count: 3, average: 50 } },
    },
  });
});

test("a personal GPS baseline requires staff access, an exact active Squad player and a valid read request", async () => {
  const view = "gps-player-baseline";
  const player = "squad-athlete";
  const rangeSources = { squadPlayerIds: new Set([player]), activities: [] };
  const rejected = fixture({ rangeSources, readGpsSnapshots: async () => { throw new Error("Unexpected GPS access."); } });
  expect((await send(rejected.handler, "GET", undefined, false, week, view, { player })).status).toBe(401);
  expect((await send(rejected.handler, "POST", {}, true, week, view, { player })).status).toBe(405);
  expect((await send(rejected.handler, "GET", undefined, true, "2026-11-22", view, { player })).status).toBe(400);
  expect((await send(rejected.handler, "GET", undefined, true, week, view, { player: `${player} ` })).status).toBe(400);
  expect((await send(rejected.handler, "GET", undefined, true, week, view, { player, from: "2020-01-01" })).status).toBe(400);
  expect(rejected.calls).toEqual([]);
  expect((await send(rejected.handler, "GET", undefined, true, week, view, { player: player.toUpperCase() })).status).toBe(404);

  for (const options of [{ roles: ["scout"] }, { roles: ["coach"], tenantMatch: false }]) {
    const blocked = fixture({ ...options, rangeSources, readGpsSnapshots: async () => { throw new Error("Unexpected GPS access."); } });
    expect((await send(blocked.handler, "GET", undefined, true, week, view, { player })).status).toBe(403);
    expect(blocked.calls).toEqual([]);
  }
  const disconnected = fixture({ rangeSources, readGpsSnapshots: async () => null });
  expect((await send(disconnected.handler, "GET", undefined, true, week, view, { player })).body).toEqual({
    ok: true, week, playerId: player, gpsBaseline: {
      status: "not-connected", from: "2026-10-26", through: "2026-11-22", minimumSessions: 3, metrics: {},
    },
  });
});

test("Team week saves multiple player targets together and restricts team goals to the requested week", async () => {
  const { handler, calls } = fixture();
  const goal = { kind: "week-goal", basis: "per-player", subjectKey: `week:${week}`, activityId: "", revision: 0, targets: { distance: 20000, hsr: 0 } };
  const second = { ...saved, subjectKey: secondSubjectKey, revision: 2, targets: { hsr: 450 } };
  const write = await send(handler, "POST", { week, records: [saved, second] });
  expect(write.status).toBe(200);
  expect(write.body.records).toEqual([{ ...saved, revision: 1 }, { ...second, revision: 3 }]);
  expect(calls.filter(({ operation }) => operation === "save")).toHaveLength(1);
  expect(calls.at(-1).fields.p_records.map(({ subject_key }) => subject_key)).toEqual([subjectKey, secondSubjectKey]);
  const save = item => send(handler, "POST", { week, records: [item] }, true, week, "", { goalBasis: "per-player" });
  expect((await send(handler, "POST", { week, records: [goal] })).status).toBe(409);
  expect((await save({ ...goal, basis: undefined })).status).toBe(400);
  expect((await save(goal)).body.records).toEqual([{ ...goal, revision: 1 }]);
  expect(calls.at(-1).fields.p_records[0].distance_m).toBe(20000);
  expect((await save({ ...goal, subjectKey: "week:2026-11-30" })).status).toBe(400);
  expect((await save({ ...goal, targets: { distance: 1000001 } })).status).toBe(400);
  expect((await send(handler, "POST", { week, records: [saved, { ...second, targets: { distance: 1200000 } }] })).status).toBe(400);
  expect(calls.filter(({ operation }) => operation === "save")).toHaveLength(2);
});

test("weekly GPS reads project exact player and activity IDs, keep measured zero and reject duplicate summaries", async () => {
  const { handler } = fixture({ readActuals: async (scope) => {
    expect(scope).toEqual({ actorId, organizationId, teamId, week, playerIds: ["squad-athlete", "second-athlete"], activityIds: [activityId] });
    const row = { playerId: "squad-athlete", activityId, metrics: { distance: 5801.2, hml: 721, hsr: "450", sprint: 0, maxSpeed: 28.9, accelerations: 22, decelerations: -1, ignored: 18 },
      comparable: ["distance", "hsr", "sprint"], sessionDurationMinutes: 94.2, matchMinutes: 90 };
    const duplicate = { ...row, playerId: "second-athlete" };
    return { rows: [row, duplicate, { ...duplicate, metrics: { distance: 100 } },
      { ...row, playerId: "outside-squad" }, { ...row, activityId: "outside-week" }] };
  } });
  const read = await send(handler, "GET");
  expect(read.status).toBe(200);
  expect(read.body.gpsActuals).toEqual({ status: "ready", sample: false, rows: [{
    playerId: "squad-athlete", activityId, metrics: { distance: 5801.2, hml: 721, sprint: 0, maxSpeed: 28.9, accelerations: 22 }, comparable: ["distance", "sprint"], sessionDurationMinutes: 94.2,
  }] });
});

test("a GPS outage does not block planning reads or affect writes", async () => {
  let reads = 0;
  const { handler } = fixture({ readActuals: async () => { reads++; throw new Error("source unavailable"); } });
  const read = await send(handler, "GET");
  expect(read.status).toBe(200);
  expect(read.body.records).toEqual([{ ...saved, revision: 1 }]);
  expect(read.body.gpsActuals).toEqual({ status: "unavailable", rows: [] });
  expect((await send(handler, "POST", { week, records: [saved] })).status).toBe(200);
  expect(reads).toBe(1);
});

test("a slow GPS source is canceled without blocking the saved plan", async () => {
  let canceled = false;
  const { handler } = fixture({ readActuals: (_query, { signal }) => new Promise(() => {
    signal.addEventListener("abort", () => { canceled = true; }, { once: true });
  }) });
  const read = await send(handler, "GET");
  expect(canceled).toBe(true);
  expect(read.status).toBe(200);
  expect(read.body).toMatchObject({
    records: [{ ...saved, revision: 1 }], gpsActuals: { status: "unavailable", rows: [] },
  });
});

test("GPS history is tenant-scoped and ships only reviewed fields for the selected week", async () => {
  const requests = [];
  const readActuals = async (scope) => {
    requests.push(scope);
    return { rows: [
      { date: week, player: "Alex Example", type: "match", opponent: "Example FC", link: "unmatched-player",
        recordId: "private-source-record", note: "private context",
        metrics: { distance: 5100, sprint: 0, gpsMinutes: 72, wellness: 1, hsr: -5 } },
      { date: "2026-11-30", player: "Out of range", type: "training", metrics: {} },
    ] };
  };
  const { handler, calls } = fixture({ roles: ["coach"], readActuals });
  const read = await send(handler, "GET", undefined, true, week, "gps-history");
  expect(read.status).toBe(200);
  expect(read.headers["cache-control"]).toBe("private, no-store");
  expect(read.body.history).toEqual({ status: "ready", rows: [
    { date: week, player: "Alex Example", type: "match", opponent: "Example FC", link: "unmatched-player",
      metrics: { distance: 5100, sprint: 0, gpsMinutes: 72 } },
  ] });
  expect(calls).toEqual([]);
  expect(requests).toEqual([{ actorId, organizationId, teamId, week, history: true }]);

  expect((await send(handler, "GET", undefined, false, week, "gps-history")).status).toBe(401);
  const other = fixture({ tenantMatch: false, readActuals });
  expect((await send(other.handler, "GET", undefined, true, week, "gps-history")).status).toBe(403);
  expect(requests).toHaveLength(1);
});

test("Register validates before commit, isolates teams and rejects stale and unverified records", async () => {
  const monday = "2025-01-06";
  const rangeSources = {activities:[{id:activityId,type:"training",date:monday}],squadPlayerIds:new Set(["squad-athlete"])};
  const calls = [];
  const registerRpc = async (name,args) => {
    calls.push([name,args]);
    return {revision:1,changed:1,raw:"private",items:[...(args.p_entries||[]),{date:monday,playerId:"other"}]};
  };
  const raw = "date,playerId,activityId,minutes\n2025-01-06,squad-athlete,central-training,41";
  const post = (options={},overrides={},kind="exposure") => send(fixture({rangeSources,registerRpc,...options}).handler,"POST",
    {week:monday,version:1,mode:"commit",revision:0,label:"Session export",raw,teamId:"other",...overrides},true,monday,"source-register",{kind});
  expect((await post({tenantMatch:false})).status).toBe(403);
  expect((await post({roles:["coach"]})).status).toBe(403);
  expect((await post({},{raw:'[{"playerId":"other","date":"2025-01-06"}]'})).status).toBe(422);
  expect((await post({},{mode:"validate"})).body.saved).toBe(false);
  expect((await post({},{mode:"auto"})).status).toBe(400);
  for (const kind of ["gps","drill"]) {
    expect((await post({}, {},kind)).status).toBe(400);
    expect((await post({}, {mode:"validate"},kind)).status).toBe(400);
  }
  expect((await post({}, {raw:raw.replace("minutes","distanceKm")})).status).toBe(400);
  expect(calls).toHaveLength(0);
  const result = await post();
  expect(result.status).toBe(200);
  expect(result.body.items).toHaveLength(1);
  expect(result.body.raw).toBeUndefined();
  expect(calls[0][0]).toBe("performance_source_register");
  expect(calls[0][1]).toMatchObject({p_team_id:teamId,p_actor_id:actorId,p_organization_id:organizationId,p_base:0,p_raw:raw});
  expect(calls[0][1].p_entries[0].minutes).toEqual(41);
  expect((await post({registerRpc:async()=>{throw Object.assign(new Error(),{code:"40001"});}})).status).toBe(409);
  const get = roles => send(fixture({rangeSources,registerRpc,roles}).handler,"GET",undefined,true,monday,"source-register",{kind:"test",weeks:4});
  expect((await get(["coach"])).status).toBe(403);
  expect((await get(["performance"])).body.items).toEqual([]);
});

test("GPS Devices verifies the team, session, revision, active players, CSV and permissions without writing GPS",async()=>{
  const p1 = "squad-athlete", p2 = "second-athlete";
  const date = "2026-11-24";
  const rangeSources = {squadPlayerIds:new Set([p1,p2]),activities:[{id:activityId,date}]};
  const writes = [];
  let stored = {revision:0,items:[{playerId:"former",deviceId:"88"}],raw_csv:"private",actor_id:"other"};
  const registerRpc = async (name, fields) => {
    expect(name).toBe("performance_gps_devices");
    expect(fields).toMatchObject({p_actor_id:actorId,p_team_id:teamId,p_organization_id:organizationId,p_provider:"statsports"});
    if(fields.p_assignments) {
      writes.push(fields);
      stored = {revision:stored.revision+1,items:fields.p_assignments,changed:true};
    }
    return stored;
  };
  const req = (overrides={}, options={}, plan={}, signedIn=true) =>
    send(fixture({rangeSources,registerRpc,...plan}).handler,overrides?"POST":"GET",
      overrides?{week,mode:"save",revision:0,teamId:"wrong",...overrides}:undefined,
      signedIn,week,"gps-devices",{provider:"statsports",activityId:"",date:"",...options});
  for (const role of ["coach","medical","player"]) expect((await req(null,{}, {roles:[role]})).status).toBe(403);
  expect((await req(null,{}, {},false)).status).toBe(401);
  expect((await req(null,{}, {tenantMatch:false})).status).toBe(403);
  expect((await req(null,{provider:"unknown"})).status).toBe(400);
  const empty = await req(null);
  expect(empty.body.items).toEqual([]);
  expect(JSON.stringify(empty.body)).not.toContain("private");
  const row = {playerId:p1,deviceId:"001"};
  expect((await req({items:[row]},{activityId,date:"2026-11-23"})).status).toBe(422);
  expect((await req({items:[{...row,playerId:"former"}]})).status).toBe(422);
  expect((await req({items:[row,{...row,playerId:p2}]})).status).toBe(422);
  const raw = "playerId,deviceId\r\nsquad-athlete,001\r\n";
  const preview = await req({raw,mode:"preview"});
  expect(preview.body.items).toEqual([row]);
  expect(writes).toHaveLength(0);
  expect((await req({raw},{activityId,date})).status).toBe(200);
  const check = await req({mode:"match",observations:[{deviceId:"001"},{deviceId:"unmapped"}]},{activityId,date});
  expect(check.body.results).toEqual([{index:0,playerId:p1},{index:1,reason:"unmatched"}]);
  expect((await req({mode:"match",observations:[{deviceId:"001",distance:500}]},{activityId,date})).status).toBe(422);
  expect((await req({mode:"match",observations:[row]})).status).toBe(400);
  expect(writes[0]).toMatchObject({p_raw_csv:raw,p_base:0,p_date:date,p_activity_id:activityId,p_assignments:[row]});
  expect((await req({raw},{activityId,date})).status).toBe(200);
  expect((await req({items:[]},{activityId,date})).status).toBe(409);
  expect(writes).toHaveLength(1);
});

test("GPS Devices Whistle names use the approved team and reject cross-roster, cross-session or stale changes",async()=>{
  const players=[{id:"first",name:"Ali Example"},{id:"second",name:"Bo Example"}];
  const rangeSources={players,squadPlayerIds:new Set(players.map(p=>p.id)),activities:[]};
  const former={playerId:"former",name:"Former Player",aliases:["Past"],retired:true};
  const link={playerId:"first",name:"Alex Example",aliases:["A. Example"],retired:false};
  let state={revision:0,items:[former]},writes=0;
  const registerRpc=async (name,fields)=>{
    expect(name).toBe("performance_gps_identities");
    expect(fields).toMatchObject({p_actor_id:actorId,p_team_id:teamId,p_organization_id:organizationId,p_provider:"whistle"});
    if(fields.p_identities){
      expect(fields.p_identities).toContainEqual(former);
      state={items:fields.p_identities,revision:++writes};
    }
    return state;
  };
  const req=(body,params={},extra={})=>send(fixture({rangeSources,registerRpc,...extra}).handler,
    body?"POST":"GET",body?{week,...body}:undefined,true,week,"gps-devices",{provider:"whistle",activityId:"",date:"",...params});
  const save={mode:"save",revision:0,items:[link]};
  for(const role of ["coach","medical","player"])expect((await req(save,{},{roles:[role]})).status).toBe(403);
  expect((await req(save,{},{tenantMatch:false})).status).toBe(403);
  expect((await req(save,{activityId:"a"})).status).toBe(400);
  expect((await req()).body.items).toEqual([]);
  expect((await req({...save,items:[former]})).status).toBe(422);
  expect((await req({...save,items:[{...link,name:"Bo Example"}]})).status).toBe(422);
  expect((await req({...save,items:[{...link,name:"past"}]})).status).toBe(422);
  expect((await req({...save,mode:"preview"})).body.items).toEqual([link]);
  expect(writes).toBe(0);
  expect((await req(save)).body.items).toEqual([link]);
  expect((await req(save)).body.revision).toBe(1);
  const matched=await req({mode:"match",names:["A. Example","Past"]});
  expect(matched.body.results).toEqual([{index:0,playerId:"first",via:"alias"},{index:1,reason:"unmatched"}]);
  expect((await req({...save,items:[{...link,retired:true}]})).status).toBe(409);
  expect((await req({...save,revision:1,items:[{playerId:"first",clear:true}]})).body.items).toEqual([]);
  expect(writes).toBe(2);
});
