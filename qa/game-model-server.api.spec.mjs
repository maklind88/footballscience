import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { defaultGameModelItems, gameModelActionForFocus, gameModelTechnicalSkills } from "../src/modules/game-model/catalog.mjs";
import { goalkeeperActions } from "../src/modules/game-model/goalkeeper-actions.mjs";
import { goalkeeperFocusFields } from "../src/modules/session-planner/session-goalkeeper-focus.mjs";

const require = createRequire(import.meta.url);
const { createGameModelHandler } = require("../api/game-model.js");
const { readGameModelCatalog, saveGameModelItem } = require("../api/_lib/game-model-catalog.js");
const { resolveGameModelScope } = require("../api/_lib/game-model-scope.js");
const { readGameModelPositionFocuses, readPlayerPositionFocus, saveGameModelPositionFocus } =
  require("../api/_lib/game-model-position-focus.js");
const { readGameModelFocusSchedule, readPlayerTrainingSessions } = require("../api/_lib/game-model-focus-schedule.js");
const { createPlayerPositionFocusHandler } = require("../apps/player/server/position-focus.cjs");

const actorId = "f428b29e-eae8-4088-81a7-87fc9baf06b0";
const teamId = "40234f5f-b7d2-4a62-bf1a-a31a57908d04";
const otherTeamId = "aa369313-1ea4-4b7a-be66-6980c6dcd843";
const organizationId = "b01c9fac-cf18-4e27-8f38-fbfab89a1b9d";
const actionId = "build-up-6-find-the-free-third-player";
const trainingDate = "2026-12-07";
const training = { id: "session-am", title: "Morning training", time: "09:00" };
const afternoon = { id: "session-pm", title: "Afternoon training", time: null };


async function invoke(handler, { method = "GET", url = "/api/game-model", body, authenticated = true } = {}) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
    method, url, headers: authenticated ? { authorization: "Bearer game-model-test" } : {},
  });
  const headers = new Map();
  const res = {
    statusCode: 0,
    body: null,
    setHeader: (name, value) => headers.set(name.toLowerCase(), value),
    end(value) {
      this.body = value ? JSON.parse(String(value)) : null;
    },
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body, headers };
}

test("the Game Model route uses fresh team membership to authorize reads and writes", async () => {
  const calls = { read: 0, save: 0 };
  const teams = [teamId, otherTeamId].map((id) => ({ id, organizationId, status: "active" }));
  const memberships = [{ teamId, organizationId, role: "analyst", scope: "team", status: "active" }];
  const handler = createGameModelHandler({
    readAccess: async () => ({}),
    getCurrentActor: async (authorization) => authorization ? { id: actorId, role: "admin" } : null,
    resolveGameModelScope: (actor, requestedTeam) => resolveGameModelScope(actor, requestedTeam, {
      resolvePlatformActorScope: async () => ({
        ok: true,
        actor: { id: actorId, status: "active", profile: { primaryTeamId: teamId, status: "active" } },
        scope: { teams, memberships },
      }),
    }),
    readGameModelCatalog: async (scope) => {
      calls.read += 1;
      expect(scope).toMatchObject({ teamId, organizationId, actor: { id: actorId, role: "analyst" } });
      return { ok: true, items: [] };
    },
    readGameModelPositionFocuses: async () => ({ ok: true, positionFocuses: [] }),
    saveGameModelItem: async () => {
      calls.save += 1;
      return { ok: true, item: {} };
    },
  });

  expect((await invoke(handler, { authenticated: false })).status).toBe(401);
  const response = await invoke(handler);
  expect(response).toMatchObject({ status: 200, body: { ok: true, teamId, canEdit: false, items: [] } });
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect((await invoke(handler, { url: `/api/game-model?teamId=${otherTeamId}` })).status).toBe(403);
  expect((await invoke(handler, { method: "POST", body: { teamId, item: { title: "Cannot write" } } })).status).toBe(403);
  expect((await invoke(handler, { method: "POST", body: { teamId, positionFocus: { positionId: "CB", revision: 0, items: [] } } })).status).toBe(403);
  expect(calls).toEqual({ read: 1, save: 0 });
});

test("technical edits on the Game Model route use current permissions and only one operation per request", async () => {
  let edits = 0;
  let reads = 0;
  let role = "analyst";
  const handler = createGameModelHandler({
    readAccess: async () => ({}),
    getCurrentActor: async () => ({ id: actorId, role: "admin" }),
    resolveGameModelScope: async () => ({ ok: true, teamId, organizationId, canEdit: role === "coach", actor: { id: actorId, role } }),
    readGameModelCatalog: async () => ({ ok: true, items: [] }),
    readGameModelPositionFocuses: async () => ({ ok: true, positionFocuses: [] }),
    readGameModelSkillEdits: async (scope) => {
      reads++;
      expect(scope.teamId).toBe(teamId);
      return { ok: true, skillEdits: [] };
    },
    saveGameModelSkill: async (scope, skill) => {
      expect(scope.actor.role).toBe("coach");
      edits++;
      return { ok: true, skill: { ...skill, revision: 1 } };
    },
  });
  await invoke(handler);
  expect(reads).toBe(0);
  const response = await invoke(handler, { url: "/api/game-model?includeSkills=1" });
  expect(response.body).toMatchObject({ canEdit: false, skillEdits: [] });
  expect(reads).toBe(1);
  const body = { teamId, skill: gameModelTechnicalSkills[0] };
  expect((await invoke(handler, { method: "POST", body })).status).toBe(403);
  role = "coach";
  for (const key of ["item", "positionFocus"]) {
    expect((await invoke(handler, { method: "POST", body: { ...body, [key]: {} } })).status).toBe(400);
  }
  expect(edits).toBe(0);
  expect((await invoke(handler, { method: "POST", body })).body.skill.revision).toBe(1);
  expect(edits).toBe(1);
});

test("position focus uses active same-position revisions and serves an ordered public snapshot", async () => {
  const scope = { ok: true, teamId, organizationId, canEdit: true, actor: { id: actorId, role: "coach" } };
  const [first, second] = defaultGameModelItems.filter((item) => item.kind === "individual-action"
    && item.positionIds.includes("CMF-6"));
  const selection = { positionId: "CMF-6", revision: 0, items: [second, first].map(({ id, revision }) => ({ id, revision })) };
  const snapshots = [second, first].map(({ id, revision, title, when }) => ({ id, revision, title, when }));
  const positionFocus = { positionId: "CMF-6", revision: 1, items: snapshots };
  const calls = [];
  const rpc = async (name, fields) => {
    calls.push([name, fields]);
    if (name === "read_staff_game_model_position_focuses") return [{ ...positionFocus, revision: 7 }];
    if (name === "read_staff_game_model_session_focuses") return [positionFocus];
    if (name === "read_player_game_model_session_focuses") return [{ activityId: training.id, items: snapshots }];
    return { state: "saved", positionFocus };
  };
  const service = { rpc, readCatalog: async () => ({ ok: true, items: defaultGameModelItems }) };
  const handler = createGameModelHandler({
    readAccess: async () => ({}),
    getCurrentActor: async () => scope.actor, resolveGameModelScope: async () => scope,
    guardApiRequest: () => ({ ok: true }), enforceApiPermission: () => ({ ok: true }),
    readGameModelCatalog: service.readCatalog,
    readGameModelPositionFocuses: (requestScope, options) => readGameModelPositionFocuses(requestScope, { rpc, ...options }),
    saveGameModelPositionFocus: (requestScope, value, options) => saveGameModelPositionFocus(requestScope, value, { ...service, ...options }),
    readGameModelFocusSchedule: (requestScope, date, activityId) => readGameModelFocusSchedule(requestScope, date, activityId, {
      verifySchedule: async () => true,
      readTrainingSessions: async () => date === trainingDate ? [training, afternoon] : [],
    }),
  });

  expect((await invoke(handler)).body.positionFocuses).toEqual([{ ...positionFocus, revision: 7 }]);
  const query = `/api/game-model?teamId=${teamId}&focusDate=${trainingDate}`;
  expect((await invoke(handler, { url: query })).body).toMatchObject({
    positionFocuses: [], focusSchedule: { date: trainingDate, activityId: null, activities: [training, afternoon] },
  });
  expect((await invoke(handler, { url: `${query}&activityId=${training.id}` })).body).toMatchObject({
    positionFocuses: [positionFocus], focusSchedule: { activityId: training.id },
  });
  const publication = { teamId, focusDate: trainingDate, activityId: training.id, positionFocus: selection };
  expect(await invoke(handler, { method: "POST", body: { teamId, positionFocus: selection } })).toMatchObject({ status: 400 });
  expect(await invoke(handler, { method: "POST", body: { ...publication, focusDate: "2026-12-06" } }))
    .toMatchObject({ status: 409 });
  expect(await invoke(handler, { method: "POST", body: publication }))
    .toMatchObject({ status: 200, body: { ok: true, activityId: training.id, positionFocus } });
  expect(calls.at(-1)).toEqual(["save_game_model_session_focus", {
    p_actor_id: actorId, p_organization_id: organizationId, p_team_id: teamId, p_activity_id: training.id,
    p_position_id: "CMF-6", p_expected_revision: 0, p_items: snapshots,
  }]);
  const writes = calls.length;
  for (const items of [[selection.items[0], selection.items[0]], [...selection.items, selection.items[0]]]) {
    expect(await saveGameModelPositionFocus(scope, { ...selection, items }, service)).toMatchObject({ status: 400 });
  }
  expect(await saveGameModelPositionFocus(scope, { ...selection, positionId: "CB" }, service)).toMatchObject({ status: 409 });
  expect(await saveGameModelPositionFocus(scope, selection, {
    ...service, readCatalog: async () => ({ ok: true, items: [{ ...first, archived: true }, { ...second, revision: 1 }] }),
  })).toMatchObject({ status: 409 });
  expect(calls).toHaveLength(writes);

  const player = { id: "bound-player", primaryRole: "6", position: "CB" };
  const input = { actor: scope.actor, player, date: trainingDate, activities: [training, afternoon] };
  expect(await readPlayerPositionFocus(input, { rpc })).toEqual({
    date: trainingDate, positionLabel: "CMF – 6", sessions: [{
      activityId: training.id, title: training.title, time: training.time,
      items: snapshots.map(({ title, when }) => ({ title, when })),
    }],
  });
  expect(calls.at(-1)).toEqual(["read_player_game_model_session_focuses", {
    p_user_id: actorId, p_player_id: player.id, p_position_id: "CMF-6", p_activity_ids: [training.id, afternoon.id],
  }]);
  for (const primaryRole of ["LWB", "RWB", ""]) {
    expect(await readPlayerPositionFocus({ ...input, player: { ...player, primaryRole } }, { rpc })).toBeNull();
  }
  expect(calls).toHaveLength(writes + 1);
});

test("GK actions are distinct from drill choices and have unique publication IDs", () => {
  const topics = goalkeeperFocusFields.flatMap(({ choices }) => choices);
  expect(new Set(goalkeeperActions.map(({ id }) => id)).size).toBe(goalkeeperActions.length);
  for (const { id, title, when, revision } of goalkeeperActions) {
    expect(id).toMatch(/^gk-action-[a-z0-9-]+$/);
    expect(revision).toBe(0);
    expect(topics).not.toContain(title);
    expect(when).toMatch(/^When /);
  }
});

test("GK session focus publishes ordered goalkeeper cues only to the bound goalkeeper", async () => {
  const scope = { ok: true, teamId, organizationId, actor: { id: actorId, role: "coach" } };
  const items = ["gk-action-set-before-shot", "gk-action-claim-cross"].map((id) => ({ id, revision: 0 }));
  const selection = { positionId: "GK", revision: 0, items };
  let saved;
  const rpc = async (name, fields) => {
    if (name === "save_game_model_session_focus") {
      expect(fields).toMatchObject({
        p_actor_id: actorId, p_organization_id: organizationId, p_team_id: teamId,
        p_activity_id: training.id, p_position_id: "GK", p_expected_revision: 0,
      });
      expect(fields.p_items).toEqual([
        { ...items[0], title: "Set before the shot", when: "When the attacker draws back their foot to shoot." },
        { ...items[1], title: "Claim the cross", when: "When you can meet the ball above the attackers." },
      ]);
      saved = { positionId: fields.p_position_id, revision: 1, items: fields.p_items };
      return { state: "saved", positionFocus: saved };
    }
    expect(name).toBe("read_staff_game_model_session_focuses");
    expect(fields.p_activity_id).toBe(training.id);
    return [saved];
  };
  const service = { rpc, activityId: training.id, readCatalog: async () => ({ ok: true, items: defaultGameModelItems }) };
  const result = await saveGameModelPositionFocus(scope, selection, service);
  expect(result).toEqual({ ok: true, positionFocus: saved });
  expect(await readGameModelPositionFocuses(scope, service)).toEqual({ ok: true, positionFocuses: [saved] });

  const actor = { id: actorId, role: "guest", status: "active", playerOnly: true };
  const keeper = { id: "keeper", primaryRole: "GK" };
  const midfielder = { id: "midfielder", primaryRole: "6", secondaryRoles: ["GK"] };
  const playerHandler = (bound) => createPlayerPositionFocusHandler({
    config: () => ({}), bind: async () => ({ actor, playerId: bound.id }),
    readRoster: async () => [keeper, midfielder], readTrainingSessions: async () => [training, afternoon],
    now: () => new Date(`${trainingDate}T17:00:00Z`),
    readFocus: (input) => readPlayerPositionFocus(input, { rpc: async (name, fields) => {
      expect(name).toBe("read_player_game_model_session_focuses");
      expect(fields).toEqual({
        p_user_id: actorId, p_player_id: bound.id, p_position_id: bound === keeper ? "GK" : "CMF-6",
        p_activity_ids: [training.id, afternoon.id],
      });
      // Even a misplaced revision-zero snapshot must match the player's primary role.
      return [{ activityId: training.id, items: saved.items }];
    } }),
  });
  const url = "/api/player-app?operation=position-focus&positionId=GK&playerId=keeper";
  expect((await invoke(playerHandler(midfielder), { url })).body).toEqual({ ok: true, positionFocus: null });
  expect((await invoke(playerHandler(keeper), { url })).body).toEqual({ ok: true, positionFocus: {
    date: trainingDate, positionLabel: "GK", sessions: [{
      activityId: training.id, title: training.title, time: training.time,
      items: saved.items.map(({ title, when }) => ({ title, when })),
    }],
  } });
});

test("GK focus keeps previously published topics readable without admitting unknown IDs", async () => {
  const previous = { title: "Shot-stopping", when: "When a shot is struck towards goal." };
  const focus = await readPlayerPositionFocus({
    actor: { id: actorId }, player: { id: "keeper", primaryRole: "GK" }, date: trainingDate, activities: [training],
  }, { rpc: async () => [{ activityId: training.id, items: [
    { id: "gk-shot-stopping", revision: 0, ...previous },
    { id: "gk-action-unknown", revision: 0, title: "Unknown", when: "Unknown" },
  ] }] });
  expect(focus.sessions[0].items).toEqual([previous]);
});

test("GK focus rejects legacy publication, cross-position actions and forged snapshots before writing", async () => {
  const scope = { ok: true, teamId, organizationId, actor: { id: actorId, role: "coach" } };
  const cue = { id: "gk-action-set-before-shot", revision: 0 };
  const selection = { positionId: "GK", revision: 0, items: [cue] };
  const service = {
    rpc: async () => { throw new Error("Invalid focus reached the database."); },
    readCatalog: async () => ({ ok: true, items: defaultGameModelItems }),
  };
  expect(await saveGameModelPositionFocus(scope, selection, service)).toMatchObject({ ok: false });
  for (const invalid of [
    { ...selection, positionId: "CMF-6" },
    { ...selection, items: [{ id: actionId, revision: 0 }] },
    { ...selection, items: [cue, cue] },
    { ...selection, items: [cue, { id: "gk-defending-the-goal", revision: 0 }] },
    { ...selection, items: [{ id: "gk-shot-stopping", revision: 0 }] },
    { ...selection, items: [{ id: "gk-playing-through", revision: 0 }] },
    { ...selection, items: [{ ...cue, revision: 1 }] },
    { ...selection, items: [{ ...cue, title: "Injected title" }] },
  ]) {
    expect(await saveGameModelPositionFocus(scope, invalid, { ...service, activityId: training.id }))
      .toMatchObject({ ok: false });
  }
});

test("position focus reads the bound official squad player without a client selector", async () => {
  const actor = { id: actorId, role: "guest", status: "active", playerOnly: true };
  const player = { id: "own-player", primaryRole: "ST" };
  const ownFocus = { date: trainingDate, positionLabel: "9", sessions: [{
    activityId: training.id, title: training.title, time: training.time, items: [{ title: "Own action", when: "During attacks" }],
  }] };
  const calls = [];
  const makeHandler = (overrides) => createPlayerPositionFocusHandler({
    config: () => ({}), bind: async () => ({ actor, playerId: player.id }),
    readRoster: async () => [player, { id: "other-player", primaryRole: "CMF-6" }],
    now: () => new Date("2026-12-08T04:59:00Z"),
    readTrainingSessions: async () => [training],
    readFocus: async (parameters) => { calls.push(parameters); return ownFocus; },
    ...overrides,
  });
  const query = "/api/player-app?operation=position-focus&positionId=CB&playerId=other-player";
  expect(await invoke(makeHandler(), { url: query })).toMatchObject({ status: 200, body: { ok: true, positionFocus: ownFocus } });
  expect(calls).toEqual([{ actor, player, date: trainingDate, activities: [training] }]);
  expect((await invoke(makeHandler({ readTrainingSessions: async () => [] }))).body)
    .toEqual({ ok: true, positionFocus: null });
  expect((await invoke(makeHandler(), { method: "POST", body: { positionId: "CB" } })).status).toBe(405);
  expect((await invoke(makeHandler({ bind: async () => ({ actor, demo: true }) }), { url: query })).body)
    .toEqual({ ok: true, positionFocus: null });
  expect((await invoke(makeHandler({ readRoster: async () => [] }), { url: query })).status).toBe(403);
  expect(calls).toHaveLength(1);
});

test("session focus only accepts eligible visible training on the requested day", async () => {
  const current = { ...training, date: trainingDate, type: "training" };
  const timed = { ...afternoon, date: trainingDate, type: "training" };
  const activities = [timed, current,
    { ...current, id: "cancelled", status: "Canceled" },
    { ...current, id: "private", visibility: "staff" },
    { ...current, id: "match", type: "match" },
    { ...current, id: "earlier", date: "2026-12-06" }];
  expect(await readPlayerTrainingSessions(trainingDate, async (from, end) => {
    expect([from, end]).toEqual([trainingDate, "2026-12-08"]);
    return activities;
  })).toEqual([training, afternoon]);
  const verifySchedule = async () => true;
  const readTrainingSessions = async () => [training];
  const options = { verifySchedule, readTrainingSessions };
  expect(await readGameModelFocusSchedule({}, trainingDate, undefined, options))
    .toMatchObject({ ok: true, focusSchedule: { activityId: training.id } });
  expect(await readGameModelFocusSchedule({}, trainingDate, "private", options))
    .toMatchObject({ ok: true, focusSchedule: { activityId: null } });
  expect(await readGameModelFocusSchedule({}, "2026-02-29", undefined, options)).toMatchObject({ status: 400 });
  expect(await readGameModelFocusSchedule({}, trainingDate, undefined, { ...options, verifySchedule: async () => false }))
    .toMatchObject({ status: 403 });
});

test("team overrides retain stable IDs and scoped revisions across save, archive and read", async () => {
  const scope = { ok: true, teamId, organizationId, actor: { id: actorId, role: "coach" } };
  const seed = defaultGameModelItems.find(({ id }) => id === actionId);
  const requestLog = [];
  let row;
  const options = {
    config: { url: "https://game-model-test.invalid", serviceRoleKey: "test-only" },
    fetchImpl: async (input, options) => {
      const url = new URL(input);
      const body = options.body ? JSON.parse(options.body) : undefined;
      requestLog.push({ method: options.method, query: url.searchParams, path: url.pathname, body });
      if (options.method === "GET") return Response.json(row ? [row] : []);
      if (options.method === "POST") {
        if (row) return Response.json({ code: "23505" }, { status: 409 });
        row = body;
        return Response.json([row]);
      }
      if (!row || url.searchParams.get("revision") !== `eq.${row.revision}`) return Response.json([]);
      row = { ...row, ...body };
      return Response.json([row]);
    },
  };

  const absentPosition = await saveGameModelItem(scope, { ...seed, positionIds: [] }, options);
  expect(absentPosition).toMatchObject({ ok: false, status: 400 });
  expect(requestLog).toHaveLength(0);

  const edited = { ...seed, title: "Connect the next forward option" };
  const saved = await saveGameModelItem(scope, edited, options);
  expect(saved).toMatchObject({ ok: true, item: { id: actionId, title: edited.title, revision: 1, archived: false } });
  expect(requestLog[0]).toMatchObject({
    method: "POST", path: "/rest/v1/game_model_items",
    body: { organization_id: organizationId, team_id: teamId, id: actionId, updated_by: actorId },
  });
  expect(await saveGameModelItem(scope, edited, options)).toMatchObject({ ok: false, status: 409 });

  const merged = await readGameModelCatalog(scope, options);
  expect(merged.ok).toBe(true);
  expect(merged.items.filter(({ id }) => id === actionId)).toEqual([saved.item]);
  expect(merged.items).toHaveLength(defaultGameModelItems.length);
  expect(gameModelActionForFocus(merged.items, actionId, "CMF-6").title).toBe(edited.title);

  const archived = await saveGameModelItem(scope, { ...saved.item, archived: true }, options);
  expect(archived).toMatchObject({ ok: true, item: { id: actionId, archived: true, revision: 2 } });
  const patch = requestLog.find(({ method }) => method === "PATCH");
  expect(patch.query.get("id")).toBe(`eq.${actionId}`);
  expect(patch.query.get("revision")).toBe("eq.1");
  expect(await saveGameModelItem(scope, { ...saved.item, title: "Stale override" }, options))
    .toMatchObject({ ok: false, status: 409 });
  expect(row).toMatchObject({ title: edited.title, archived: true, revision: 2 });

  const afterArchive = await readGameModelCatalog(scope, options);
  expect(gameModelActionForFocus(afterArchive.items, actionId, "CMF-6")).toBeNull();
  for (const call of requestLog.filter(({ method }) => method !== "POST")) {
    expect(call.query.get("organization_id")).toBe(`eq.${organizationId}`);
    expect(call.query.get("team_id")).toBe(`eq.${teamId}`);
  }
});

function actionLinkStorage(initialRows = []) {
  const rows = [...initialRows];
  const requests = [];
  const options = {
    config: { url: "https://game-model-link-test.invalid", serviceRoleKey: "test-only" },
    fetchImpl: async (input, { method, body }) => {
      const query = new URL(input).searchParams;
      const values = body ? JSON.parse(body) : null;
      requests.push({ method, query, values });
      if (method === "POST") {
        rows.push(values);
        return Response.json([values]);
      }
      const matches = rows.filter((row) => [...query].every(([key, filter]) =>
        !filter.startsWith("eq.") || filter === `eq.${row[key]}`));
      if (method === "PATCH") matches.forEach((row) => Object.assign(row, values));
      return Response.json(matches);
    },
  };
  return { options, requests };
}

const linkScope = { ok: true, teamId, organizationId, actor: { id: actorId, role: "coach" } };

function principleFixture(id, values = {}) {
  return {
    id,
    organization_id: organizationId,
    team_id: teamId,
    kind: "team-principle",
    sub_phase_id: "build-up",
    title: "Custom team principle",
    archived: true,
    revision: 3,
    ...values,
  };
}

test("Action links inherit seed values at creation, preserve omitted fields, and round-trip explicit clears", async () => {
  const seed = defaultGameModelItems.find((item) => item.kind === "individual-action" && item.relatedPrincipleId && item.technicalSkillIds?.length);
  expect(seed).toBeDefined();
  const { relatedPrincipleId, technicalSkillIds, ...legacyPayload } = seed;
  const { options, requests } = actionLinkStorage();
  const created = await saveGameModelItem(linkScope, legacyPayload, options);
  expect(created).toMatchObject({ ok: true, item: { relatedPrincipleId, technicalSkillIds, revision: 1 } });
  expect(requests[0]).toMatchObject({ method: "POST", values: { related_principle_id: relatedPrincipleId, technical_skill_ids: technicalSkillIds } });

  const edited = await saveGameModelItem(linkScope, { ...legacyPayload, title: "Coach wording", positionIds: ["9"], revision: 1 }, options);
  expect(edited).toMatchObject({ ok: true, item: { relatedPrincipleId, technicalSkillIds, positionIds: ["9"], revision: 2 } });
  const patch = requests.find((request) => request.method === "PATCH");
  expect(patch.values).not.toHaveProperty("related_principle_id");
  expect(patch.values).not.toHaveProperty("technical_skill_ids");

  const unlinked = await saveGameModelItem(linkScope, { ...edited.item, relatedPrincipleId: null, technicalSkillIds: [] }, options);
  expect(unlinked).toMatchObject({ ok: true, item: { relatedPrincipleId: null, technicalSkillIds: [], revision: 3 } });
  const loaded = await readGameModelCatalog(linkScope, options);
  expect(loaded.items.find((item) => item.id === seed.id)).toEqual(unlinked.item);
});

test("An action links only to a principle in its own sub-phase and team", async () => {
  const archivedId = "40234f5f-b7d2-4a62-bf1a-a31a57908d11";
  const otherTeamPrincipleId = "40234f5f-b7d2-4a62-bf1a-a31a57908d12";
  const otherPhasePrincipleId = "40234f5f-b7d2-4a62-bf1a-a31a57908d13";
  const notAPrincipleId = "40234f5f-b7d2-4a62-bf1a-a31a57908d14";
  const { options, requests } = actionLinkStorage([
    principleFixture(archivedId),
    principleFixture(otherTeamPrincipleId, { team_id: otherTeamId }),
    principleFixture(otherPhasePrincipleId, { sub_phase_id: "creating-phase" }),
    principleFixture(notAPrincipleId, { kind: "individual-action" }),
  ]);
  const seed = defaultGameModelItems.find(({ id }) => id === actionId);
  const foreignSeed = defaultGameModelItems.find((item) => item.kind === "team-principle" && item.subPhaseId !== seed.subPhaseId);
  for (const id of [otherTeamPrincipleId, otherPhasePrincipleId, notAPrincipleId, foreignSeed.id]) {
    expect(await saveGameModelItem(linkScope, { ...seed, relatedPrincipleId: id }, options))
      .toMatchObject({ ok: false, status: 400 });
  }
  expect(requests.every((request) => request.method === "GET")).toBe(true);
  const saved = await saveGameModelItem(linkScope, { ...seed, relatedPrincipleId: archivedId }, options);
  expect(saved).toMatchObject({ ok: true, item: { relatedPrincipleId: archivedId } });
  for (const { query } of requests.filter(({ method }) => method === "GET")) {
    expect(query.get("organization_id")).toBe(`eq.${organizationId}`);
    expect(query.get("team_id")).toBe(`eq.${teamId}`);
    expect(query.get("sub_phase_id")).toBe("eq.build-up");
    expect(query.get("kind")).toBe("in.(team-principle,mini-game-principle)");
  }
});

test("Technical skills must be known and distinct and are only assignable to actions", async () => {
  const { options, requests } = actionLinkStorage();
  const action = defaultGameModelItems.find(({ id }) => id === actionId);
  const principle = defaultGameModelItems.find((item) => item.kind === "team-principle");
  const skillId = gameModelTechnicalSkills[0].id;
  for (const item of [
    { ...action, technicalSkillIds: ["unknown-skill"] },
    { ...action, technicalSkillIds: [skillId, skillId] },
    { ...action, technicalSkillIds: null },
    { ...principle, technicalSkillIds: [skillId] },
    { ...principle, relatedPrincipleId: principle.id },
  ]) {
    expect(await saveGameModelItem(linkScope, item, options)).toMatchObject({ ok: false, status: 400 });
  }
  expect(requests).toHaveLength(0);
});

test("IDP saves the current team catalogue revision on the existing focus", async () => {
  const { updateFocus } = require("../api/_lib/idp-database.js");
  const playerId = "qa-idp-player";
  const focusId = "e09ca6ba-78ab-4208-9392-a2d52ed25381";
  const actor = { id: actorId, role: "coach", organizationId, teamId };
  let focus = {
    id: focusId,
    player_id: playerId,
    organization_id: organizationId,
    team_id: teamId,
    row_version: 5,
    title: "Coach focus",
    description: "Keep the existing coaching text.",
    metadata: { retained: "keep" },
  };
  const gameModelRow = {
    id: actionId,
    kind: "individual-action",
    sub_phase_id: "build-up",
    title: "Team-edited third-player action",
    when_text: "The pivot is pressed from the front.",
    detail: "Use the angle past the pressure.",
    position_ids: ["CMF-6"],
    revision: 3,
    archived: false,
  };
  const gameModelReads = [];
  const patches = [];
  const savedFetch = globalThis.fetch;
  const savedUrl = process.env.SUPABASE_URL;
  const savedKey = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_URL = "https://game-model-idp-test.invalid";
  process.env.SUPABASE_SECRET_KEY = "test-only";
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    expect(url.hostname).toBe("game-model-idp-test.invalid");
    if (url.pathname === `/auth/v1/admin/users/${actorId}`) {
      return Response.json({ id: actorId, app_metadata: { role: "coach", status: "active" } });
    }
    const table = url.pathname.split("/").at(-1);
    if (table === "platform_memberships") {
      return Response.json([teamId, otherTeamId].map((id) => ({
        organization_id: organizationId, team_id: id, role: "coach", scope: "team", status: "active",
      })));
    }
    if (table === "platform_user_profiles") {
      return Response.json([{ user_id: actorId, primary_organization_id: organizationId, primary_team_id: teamId, status: "active" }]);
    }
    if (table === "platform_organizations") {
      return Response.json([{ id: organizationId, status: "active", metadata: { legacyOrganization: "football-science-live" } }]);
    }
    if (table === "platform_teams") {
      if (url.searchParams.get("select") === "metadata") {
        return Response.json(url.searchParams.get("id") === `eq.${teamId}`
          ? [{ metadata: { legacyTeamId: "team-north-carolina-courage" } }]
          : [{ metadata: { legacyTeamId: "other-team" } }]);
      }
      return Response.json([teamId, otherTeamId].map((id) => ({
        id, organization_id: organizationId, status: "active", metadata: {},
      })));
    }
    if (table === "game_model_items") {
      gameModelReads.push(url.searchParams);
      return Response.json([gameModelRow]);
    }
    if (table === "idp_focuses" && options.method === "PATCH") {
      patches.push(url.searchParams);
      focus = { ...focus, ...JSON.parse(options.body), row_version: focus.row_version + 1 };
    }
    if (table === "idp_focuses") return Response.json([focus]);
    return Response.json([]);
  };
  try {
    const payload = {
      id: focusId,
      playerId,
      rowVersion: 5,
      gameModelTeamId: teamId,
      gameModelActionId: actionId,
      gameModelPositionId: "CMF-6",
      gameModelItemRevision: "3",
    };
    const stored = await updateFocus(payload, actor);
    expect(stored).toMatchObject({
      ok: true,
      payload: {
        focus: {
          id: focusId,
          row_version: 6,
          title: "Coach focus",
          description: "Keep the existing coaching text.",
          metadata: {
            retained: "keep",
            game_model_action: {
              actionId,
              title: gameModelRow.title,
              when: gameModelRow.when_text,
              detail: gameModelRow.detail,
              positionId: "CMF-6",
            },
          },
        },
      },
    });
    expect(patches[0].get("row_version")).toBe("eq.5");
    expect(patches[0].get("id")).toBe(`eq.${focusId}`);

    const currentFocus = { ...payload, rowVersion: 6 };
    expect(await updateFocus({ ...currentFocus, gameModelItemRevision: "2" }, actor)).toMatchObject({ ok: false, status: 409 });
    expect(await updateFocus({ ...currentFocus, gameModelTeamId: otherTeamId }, actor)).toMatchObject({ ok: false, status: 403 });
    gameModelRow.archived = true;
    expect(await updateFocus(currentFocus, actor)).toMatchObject({ ok: false, status: 409 });
    expect(patches).toHaveLength(1);
    expect(gameModelReads).toHaveLength(3);
    expect(gameModelReads.map((query) => query.get("team_id"))).toEqual(Array(3).fill(`eq.${teamId}`));
    expect(focus.metadata.game_model_action.title).toBe(gameModelRow.title);

    const { gameModelActionMetadata } = require("../api/_lib/idp-game-model-action.js");
    gameModelRow.archived = false;
    const legacyActor = { ...actor, organizationId: "club-ncc", teamId: "team-ncc-first" };
    const legacyLink = await gameModelActionMetadata(payload, {}, legacyActor);
    expect(legacyLink).toMatchObject({ ok: true, metadata: { game_model_action: { title: gameModelRow.title } } });
    expect(await gameModelActionMetadata(payload, {}, { ...legacyActor, organizationId: "foreign-legacy-org" }))
      .toMatchObject({ ok: false, status: 403 });
  } finally {
    globalThis.fetch = savedFetch;
    if (savedUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = savedUrl;
    if (savedKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = savedKey;
  }
});
