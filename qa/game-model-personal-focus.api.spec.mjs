import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { defaultGameModelItems } from "../src/modules/game-model/catalog.mjs";

const require = createRequire(import.meta.url);
const { createGameModelHandler } = require("../api/game-model.js");
const { readGameModelFocusSchedule } = require("../api/_lib/game-model-focus-schedule.js");
const { readFocusPlayers, readOwnFocuses } = require("../api/_lib/game-model-personal-focus.js");
const { readPlayerPositionFocus, saveGameModelPositionFocus } = require("../api/_lib/game-model-position-focus.js");
const { createPlayerPositionFocusHandler } = require("../apps/player/server/position-focus.cjs");
const organizationId = "b01c9fac-cf18-4e27-8f38-fbfab89a1b9d";
const teamId = "40234f5f-b7d2-4a62-bf1a-a31a57908d04";
const actor = { id: "f428b29e-eae8-4088-81a7-87fc9baf06b0", role: "coach" };
const date = "2026-12-07";
const am = { id: "morning", title: "Training", time: "09:00" };
const pm = { id: "afternoon", title: "Technical", time: "14:00" };
const url = "/api/game-model?includePlayers=1&focusDate=" + date + "&activityId=" + am.id;
const positionId = "CMF-6";
const [first, second] = defaultGameModelItems.filter(item =>
  item.kind === "individual-action" && item.positionIds.includes(positionId));
const reference = ({ id, revision }) => ({ id, revision });
const visible = ({ title, when }) => ({ title, when });
const snapshot = item => ({ ...reference(item), ...visible(item) });
const selection = { playerId: "p1", positionId, revision: 0, items: [reference(second)] };

function fixture() {
  const scope = { ok: true, teamId, organizationId, canEdit: true, actor: { ...actor } };
  const records = new Map();
  const roster = [
    { id: "p1", name: "One", primaryRole: "6", privateValue: true },
    { id: "p2", name: "Two", primary_role: "CMF-6" },
    { id: "p3", name: "Three", primaryRole: "ST" },
    { id: "p4", name: "Keeper", primaryRole: "GK" },
    { id: "p5", name: "Unknown", primaryRole: "LWB" },
  ];
  const accounts = ["691ef92a-8f06-48a3-ba52-5660d4a8953e", "74a8b57c-a4d4-4519-ab7e-8bea328f725b"]
    .map((user_id, i) => ({
      organization_id: organizationId, team_id: teamId, user_id, player_id: roster[i].id,
      linked_at: "2026-12-01T09:00:00Z", revoked_at: null, demo_until: null,
    }));
  const sources = [];
  const store = {
    readRoster: async () => roster,
    readCatalog: async () => ({ ok: true, items: defaultGameModelItems }),
    readRows: async (table, query) => {
      if (table === "game_model_items") return { ok: true, rows: sources };
      expect(table).toBe("performance_player_accounts");
      expect(query).toMatchObject({ revoked_at: "is.null", demo_until: "is.null" });
      if (query.user_id) return { ok: true, rows: accounts.filter(link => "eq." + link.user_id === query.user_id) };
      expect(query).toMatchObject({ organization_id: "eq." + organizationId, team_id: "eq." + teamId });
      return { ok: true, rows: accounts };
    },
    readRecord: async (key, org) => {
      expect(org).toBe(organizationId);
      return { ok: true, entry: records.get(key) ?? null };
    },
    writeRecord: async (entry, expected) => {
      if ((records.get(entry.key)?.revision ?? 0) !== expected) return { ok: false, conflict: true };
      expect(entry).toMatchObject({ moduleId: "game-model", organizationId, revision: expected + 1, updatedBy: actor.id });
      records.set(entry.key, entry);
      return { ok: true, entry };
    },
    rpc: async (name, request) => {
      expect(name).toBe("read_player_game_model_session_focuses");
      expect(request).toMatchObject({ p_activity_ids: [], p_position_id: positionId });
      return accounts.some(link => link.user_id === request.p_user_id && link.player_id === request.p_player_id) ? [] : null;
    },
  };
  const handler = createGameModelHandler({
    readAccess: async () => ({}),
    getCurrentActor: async () => scope.actor, resolveGameModelScope: async () => scope,
    guardApiRequest: () => ({ ok: true }), enforceApiPermission: () => ({ ok: true }),
    readGameModelCatalog: store.readCatalog, readGameModelPositionFocuses: async () => ({ ok: true, positionFocuses: [] }),
    readGameModelFocusSchedule: (s, day, id) => readGameModelFocusSchedule(s, day, id, {
      verifySchedule: async () => true, readTrainingSessions: async () => day === date ? [am, pm] : [],
    }),
    readFocusPlayers: (s, schedule, items) => readFocusPlayers(s, schedule, items, store),
    saveGameModelPositionFocus: (s, value, args) => saveGameModelPositionFocus(s, value, { ...args, ...store }),
  });
  async function invoke(path, body) {
    const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
      url: path, method: body ? "POST" : "GET", headers: { authorization: "Bearer staff" },
    });
    const res = { setHeader() {}, end(value) { this.body = JSON.parse(value); } };
    await handler(req, res);
    return { status: res.statusCode, body: res.body };
  }
  const save = (positionFocus = selection, activityId = am.id) =>
    invoke("/api/game-model", { teamId, activityId, focusDate: date, positionFocus });
  const player = (index = 0, options = {}, rpc = async () =>
    [am, pm].map(({ id }) => ({ activityId: id, items: [snapshot(first)] }))) =>
    readPlayerPositionFocus({
      actor: { id: accounts[index].user_id }, player: roster[index], date, activities: [am, pm], ...options,
    }, { rpc, readPersonal: input => readOwnFocuses(input, store) });
  return { scope, records, roster, accounts, sources, store, invoke, save, player };
}

test("staff recipient overview is opt-in and restricted to the selected session and supported outfield squad", async () => {
  const { invoke, store, accounts } = fixture();
  for (const path of ["/api/game-model?includePlayers=1", url.split("&activityId=")[0], url.replace("includePlayers=1", "")]) {
    expect((await invoke(path)).body.focusPlayers).toBeUndefined();
  }
  const result = await invoke(url);
  expect(result.body.focusPlayers).toEqual([
    { id: "p1", name: "One", positionId, linked: true },
    { id: "p2", name: "Two", positionId, linked: true },
    { id: "p3", name: "Three", positionId: "9", linked: false },
  ]);
  expect(result.body.playerFocuses).toEqual([]);
  accounts[0].team_id = actor.id;
  expect((await invoke(url)).body.playersUnavailable).toBe(true);
  accounts[0].team_id = teamId;
  store.readRoster = async () => { throw new Error("roster error"); };
  const { body } = await invoke(url);
  expect(body.playersUnavailable).toBe(true);
  expect(body.focusPlayers).toBeUndefined();
  expect(body.playerFocuses).toBeUndefined();
});

test("personal publication replaces the position only for that account, training and day, clear restores it", async () => {
  const { invoke, save, player } = fixture();
  const saved = { ...selection, revision: 1, items: [snapshot(second)] };
  expect(await save()).toEqual({ status: 200, body: { ok: true, activityId: am.id, positionFocus: saved } });
  expect((await invoke(url)).body.playerFocuses).toEqual([saved]);
  expect((await invoke(url.replace(am.id, pm.id))).body.playerFocuses).toEqual([]);
  const inherited = { date, positionLabel: "CMF – 6", sessions: [am, pm].map(({ id, title, time }) =>
    ({ activityId: id, title, time, items: [visible(first)] })) };
  const own = structuredClone(inherited);
  own.sessions[0].items = [visible(second)];
  expect(await player()).toEqual(own);
  expect(await player(1)).toEqual(inherited);
  expect(await player(0, { date: "2026-12-08" })).toEqual({ ...inherited, date: "2026-12-08" });
  expect(await player(0, {}, async () => [])).toEqual({ ...own, sessions: [own.sessions[0]] });
  expect(await player(0, {}, async () => null)).toBeNull();
  expect((await save()).status).toBe(409);
  const cleared = { ...selection, revision: 1, items: [] };
  expect((await save(cleared)).body.positionFocus).toEqual({ ...cleared, revision: 2 });
  expect(await player()).toEqual(inherited);
  expect((await save()).status).toBe(409);
});

test("personal focus fails closed on role, identity, authorization, source or revision mismatch", async () => {
  const { scope, records, store, save } = fixture();
  expect((await save(selection, "old-training")).status).toBe(409);
  for (const change of [{ positionId: "GK" }, { playerId: " p1" }, { userId: actor.id }, { items: [{ ...snapshot(second) }] }]) {
    expect((await save({ ...selection, ...change })).status).toBe(400);
  }
  for (const change of [{ playerId: "p3" }, { playerId: "missing" }, { items: [{ id: second.id, revision: 3 }] },
    { positionId: "CB", items: [] }]) {
    expect((await save({ ...selection, ...change })).status).toBe(409);
  }
  scope.canEdit = false;
  expect((await save()).status).toBe(403);
  scope.canEdit = true;
  const verify = store.rpc;
  store.rpc = async () => null;
  expect((await save()).status).toBe(409);
  store.rpc = verify;
  store.writeRecord = async () => ({ ok: false, conflict: true });
  expect((await save()).status).toBe(409);
  expect(records.size).toBe(0);
});

test("a new link, changed role, or superseded seed cannot inherit a personal snapshot", async () => {
  const { save, accounts, player, sources, roster } = fixture();
  expect((await save()).status).toBe(200);
  sources.push({ id: second.id, team_id: teamId, organization_id: organizationId, revision: 1, position_ids: [positionId], archived: false });
  expect((await player()).sessions[0].items).toEqual([visible(first)]);
  sources.pop();
  roster[0].primaryRole = "8";
  expect(await player(0, {}, async () => [])).toBeNull();
  roster[0].primaryRole = "6";
  accounts[0].linked_at = "2026-12-07T08:00:00Z";
  expect((await player()).sessions[0].items).toEqual([visible(first)]);
});

test("published custom actions require current unarchived rows with the right positions", async () => {
  const { save, store, player, sources } = fixture();
  const custom = { ...second, id: "2b63acb7-152c-4be0-a682-68349352260e", revision: 1 };
  store.readCatalog = async () => ({ ok: true, items: [custom] });
  expect((await save({ ...selection, items: [reference(custom)] })).status).toBe(200);
  sources.push({
    organization_id: organizationId, team_id: teamId, id: custom.id, revision: 1, title: custom.title,
    when_text: custom.when, kind: custom.kind, sub_phase_id: custom.subPhaseId, position_ids: [positionId], archived: false,
  });
  expect((await player()).sessions[0].items).toEqual([visible(second)]);
  sources[0].archived = true;
  expect((await player()).sessions[0].items).toEqual([visible(first)]);
  sources[0].archived = false;
  sources[0].position_ids = ["LB"];
  expect((await player()).sessions[0].items).toEqual([visible(first)]);
});

test("the FS Player route reads only the signed-in player's override through the server-only records adapter", async () => {
  const { save, accounts, roster, records } = fixture();
  expect((await save()).status).toBe(200);
  const [record] = records.values();
  const handler = createPlayerPositionFocusHandler({
    config: () => ({}), readRoster: async () => roster,
    bind: async () => ({ actor: { id: accounts[0].user_id, role: "guest" }, playerId: roster[0].id }),
    now: () => new Date(date + "T17:00:00Z"), readTrainingSessions: async () => [am],
  });
  const originalFetch = globalThis.fetch;
  const originalEnv = process.env;
  try {
    process.env = { ...originalEnv, APP_STATE_DATABASE_MODE: "database",
      SUPABASE_URL: "https://example.supabase.co", SUPABASE_SECRET_KEY: "synthetic-test-only" };
    globalThis.fetch = async (request, options) => {
      const { pathname, searchParams } = new URL(request);
      if (pathname.endsWith("/rpc/read_player_game_model_session_focuses")) {
        expect(JSON.parse(options.body)).toEqual({
          p_user_id: accounts[0].user_id, p_player_id: "p1", p_position_id: positionId, p_activity_ids: [am.id],
        });
        return Response.json([]);
      }
      if (pathname.endsWith("/performance_player_accounts")) {
        expect(searchParams.get("user_id")).toBe("eq." + accounts[0].user_id);
        return Response.json([accounts[0]]);
      }
      expect(searchParams.get("organization_id")).toBe("eq." + organizationId);
      if (pathname.endsWith("/platform_app_state_records")) {
        expect(searchParams.get("state_key")).toBe("eq." + record.key);
        return Response.json([{ state_key: record.key, organization_id: organizationId, module_id: record.moduleId,
          revision: record.revision, removed: false, value: record.value }]);
      }
      expect(pathname).toBe("/rest/v1/game_model_items");
      expect(searchParams.get("team_id")).toBe("eq." + teamId);
      expect(searchParams.get("id")).toBe("in.(" + second.id + ")");
      return Response.json([]);
    };
    const res = { setHeader() {}, end(value) { this.body = JSON.parse(value); } };
    await handler({ method: "GET", url: "/api/player-app?operation=position-focus&playerId=p2", headers: {} }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, positionFocus: { date, positionLabel: "CMF – 6", sessions: [
      { activityId: am.id, title: am.title, time: am.time, items: [visible(second)] },
    ] } });
  } finally {
    globalThis.fetch = originalFetch;
    process.env = originalEnv;
  }
});
