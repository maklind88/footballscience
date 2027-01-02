import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { supportedLevels, ruleWorkspaces, moreWorkspaces } from "../src/core/workspace-person-access.mjs";
import { fixture, hub, schedule, moduleAdmin as admin, first, second, third, forged, paused, scout } from "./helpers/admin-workspace-access-fixture.mjs";

const require = createRequire(import.meta.url);
const service = require("../src/core/staff-workspace-policy.cjs");
const { platformRoles } = require("../src/core/permission-matrix.cjs");
const { ruleAllowed } = require("../api/_lib/workspace-people.js");
const { dataSafetyRegistry } = require("../src/core/data-safety-contracts.cjs");
const sessions = "football-session-planner-v3", exercises = "football-session-exercise-library-v1";
const medical = "football-medical-team-v1", setPieces = "football-set-pieces-room-v1", chat = "football-dashboard-chat-v1";
const homeAvailability = "keys=" + medical + "&homeMedical=availability-v1&homeDate=2026-12-28";
const empty = { rules: { roles: {}, people: {} } };
const personal = (level, role = "coach") => ({ level, role });
const access = (roles, people = {}) => ({ rules: { roles, people } });
const modules = ["session-planner", "exercise-library", "medical-team", "player-profiles", "gameplan",
  "set-pieces-room", "scouting", "home", "chat", "game-simulator"];
const keys = [...dataSafetyRegistry.keys()].filter(key => modules.includes(dataSafetyRegistry.requireByKey(key).moduleId));
const state = {
  [sessions]: { sessions: {} }, [exercises]: [], [medical]: { records: [], players: [], rosterVersion: 1 },
  "football-player-profiles-v1": { players: [] },
};
const rows = keys.map(key => [key, dataSafetyRegistry.requireByKey(key).moduleId, state[key] || {}]);
const write = key => ({ key, value: JSON.stringify(state[key] || {}), metadata: { revision: 5 } });
const readOnly = access({ coach: "none" }, { [first]: personal("view") });

test("Staff role and person controls match every backend module ceiling and reject untrusted identities", () => {
  expect(ruleWorkspaces).toEqual(service.ruleWorkspaces);
  expect(moreWorkspaces).toEqual(service.moreWorkspaces);
  for (const id of ruleWorkspaces) {
    for (const role of [...platformRoles, "player-portal", "unknown"]) {
      const levels = supportedLevels(id, role);
      expect(levels, id + " " + role).toEqual(service.supportedLevels(id, role));
      for (const level of ["none", "view", "edit"]) {
        const rule = personal(level, role);
        expect(service.validRules(id, access({}, { [first]: rule }).rules)).toBe(levels.includes(level));
        expect(service.validRules(id, access({ [role]: level }).rules)).toBe(levels.includes(level));
        if (!levels.includes(level)) continue;
        const actor = { id: first, role, appMetadataRole: role, status: "active" };
        const entry = access({ [role]: "none" }, { [first]: rule });
        expect(ruleAllowed(actor, id, entry)).toBe(level !== "none");
        expect(ruleAllowed(actor, id, entry, true)).toBe(level === "edit");
        expect(ruleAllowed({ ...actor, appMetadataRole: "" }, id, entry)).toBe(false);
        expect(ruleAllowed({ ...actor, playerOnly: true }, id, entry)).toBe(false);
        expect(ruleAllowed({ ...actor, status: "paused" }, id, entry)).toBe(false);
        expect(ruleAllowed({ ...actor, id: second }, id, entry)).toBe(false);
        expect(ruleAllowed(actor, id, empty)).toBeUndefined();
      }
    }
  }
});

test("All additional modules round-trip through admin CAS, project only the current person and survive legacy saves", () =>
  fixture(async ({ call, save, saved, db }) => {
    const permissions = Object.fromEntries(ruleWorkspaces.map(id => [id, access({ "team-admin": "none" },
      { [third]: personal("view", "team-admin") })]));
    permissions.chat = access({ coach: "none" }, { [first]: personal("edit"), [third]: personal("view", "team-admin") });
    expect(JSON.parse((await call(admin)).entries[hub]).workspaceAccess.lift).toBeUndefined();
    expect((await save(admin, permissions)).status).toBe(200);
    expect(saved()).toMatchObject(permissions);
    expect(JSON.parse((await call(admin)).entries[hub]).workspaceAccess).toMatchObject(permissions);
    const change = db.audits.find(event => event.action === "access.updated");
    expect(change.details.changedAccess).toContainEqual(expect.objectContaining({
      workspaceId: "chat", peopleChanged: 2, changedRoles: "coach inherit → none",
    }));
    for (const id of [first, third]) expect(JSON.stringify(change.details)).not.toContain(id);
    const one = await call(first, null, [hub, chat]);
    expect(JSON.parse(one.entries[hub]).workspaceAccess.chat.rules.people).toEqual({ [first]: personal("edit") });
    expect(JSON.stringify(one)).not.toContain(third);
    expect(one.entries[chat]).toBeTruthy();
    expect((await call(third, null, [chat])).entries[chat]).toBeUndefined();
    expect((await call(first, write(chat))).status).toBe(200);
    for (const user of [second, paused, forged]) {
      const result = await save(user, { chat: empty });
      expect(JSON.stringify(result)).not.toContain(first);
      expect(saved().chat.rules).toEqual(permissions.chat.rules);
    }
    expect((await save(admin, { chat: ["admin", "coach"] })).ok).toBe(true);
    expect(saved()).toMatchObject(permissions);
    expect((await call(second, null, [chat])).entries[chat]).toBeUndefined();
    expect((await save(admin, { chat: empty })).ok).toBe(true);
    expect((await call(second, null, [chat])).entries[chat]).toBeTruthy();
  }, false, undefined, rows));

test("Explicit denials override required access, direct reads, batch seeds, deletion and command endpoints", () =>
  fixture(async ({ call, save, db }) => {
    const permissions = Object.fromEntries(modules.map(id => [id, readOnly]));
    expect((await save(admin, permissions)).status).toBe(200);
    const blocked = await call(second, null, [schedule, ...keys]);
    expect(blocked.status).toBe(200);
    expect(Object.keys(blocked.entries)).toEqual([schedule]);
    expect(blocked.deniedKeys.sort()).toEqual([...keys].sort());
    expect(Object.keys(blocked.metadata)).toEqual([schedule]);
    const allowed = await call(first, null, [sessions, medical, exercises, setPieces, chat]);
    expect(Object.keys(allowed.entries).sort()).toEqual([sessions, medical, exercises, setPieces, chat].sort());
    expect(allowed.medicalRecoveryRead.private).toBe(false);
    for (const [index, key] of keys.entries()) {
      expect((await call(first, write(key))).status, key).toBe(403);
      const actor = index % 2 ? first : second;
      expect((await call(actor, write(key), [], "", "DELETE")).status, key).toBe(403);
    }
    for (const [key, action] of [[sessions, "sessionChange"], [exercises, "libraryChange"], [setPieces, "setPieceChange"]]) {
      expect((await call(first, { ...write(key), [action]: {} })).status).toBe(403);
    }
    const batch = await call(second, { entries: Object.fromEntries(keys.map(key => [key, write(key).value])) });
    expect(batch.ok).toBe(true);
    expect(batch.skipped.map(item => item.key).sort()).toEqual([...keys].sort());
    expect((await call(second, null, [], "presentationGate=1")).status).toBe(403);
    expect((await call(second, null, [], homeAvailability)).homeMedical.unavailable).toBe(true);
    expect(db.writes).toBe(1);
  }, false, undefined, rows));

test("Transfer Room grants always require existing room selection. View blocks writes and Hidden blocks reads", () => {
  const key = "football-transfer-room-v1", team = "team-ncc-first";
  const state = { teams: [{ id: team }], activeTeamId: team, accessByTeam: { [team]: { userIds: [first] } }, targetPlans: {} };
  return fixture(async ({ call, save }) => {
    const setRoom = level => save(admin, { "transfer-room": access({ coach: level }) });
    expect((await setRoom("edit")).status).toBe(200);
    expect((await call(first, null, [key])).transferRoomRetry).toBe("edit");
    expect((await call(admin, null, [key])).transferRoomRetry).toBe("manage");
    expect((await call(first, null, [schedule])).transferRoomRetry).toBeUndefined();
    expect((await call(second, null, [key])).transferRoomRetry).toBe("none");
    expect((await call(second, null, [key])).entries[key]).toBeUndefined();
    expect((await call(second, write(key))).status).toBe(403);
    expect((await setRoom("view")).status).toBe(200);
    expect((await call(first, null, [key])).transferRoomRetry).toBe("none");
    expect((await call(first, null, [key])).entries[key]).toBeTruthy();
    expect((await call(first, write(key))).status).toBe(403);
    expect((await setRoom("none")).status).toBe(200);
    expect((await call(first, null, [key])).transferRoomRetry).toBe("none");
    expect((await call(first, null, [key])).entries[key]).toBeUndefined();
  }, false, undefined, [[key, "transfer-room", state]]);
});

test("Session and exercise gates apply together. Home and Medical both guard the Home projection", () =>
  fixture(async ({ call, save }) => {
    const read = async () => (await call(second, null, [], homeAvailability)).homeMedical;
    expect(await read()).toMatchObject({ schema: "availability-v1", logged: 0 });
    expect((await save(admin, { "exercise-library": readOnly, home: readOnly })).ok).toBe(true);
    expect((await call(second, null, [sessions, exercises])).deniedKeys).toEqual([exercises]);
    expect((await read()).unavailable).toBe(true);
    expect((await save(admin, { "exercise-library": empty, home: empty, "medical-team": readOnly, "session-planner": readOnly })).ok).toBe(true);
    expect((await call(second, null, [sessions, exercises])).deniedKeys.sort()).toEqual([exercises, sessions].sort());
    expect((await read()).unavailable).toBe(true);
  }, false, undefined, rows));

test("An explicit Staff edit grant does not grant permission to delete a source record", () =>
  fixture(async ({ call, save, db }) => {
    const squad = "football-player-profiles-v1";
    expect((await save(admin, {
      chat: access({ scout: "none" }, { [scout]: personal("edit", "scout") }),
      "player-profiles": access({ scout: "edit" }),
    })).status).toBe(200);
    expect((await call(scout, write(chat))).status).toBe(200);
    expect((await call(scout, { key: chat, removed: true, metadata: { revision: 6 } })).status).toBe(403);
    expect((await call(scout, write(squad), [], "", "DELETE")).status).toBe(403);
    const visible = await call(scout, null, [chat, squad]);
    expect(visible.entries[chat]).toBeTruthy();
    expect(visible.entries[squad]).toBeTruthy();
    expect(db.writes).toBe(2);
  }, false, undefined, rows));

test("Storage compatibility rechecks access after another server revoked a cached Sessions grant", () =>
  fixture(async ({ call }) => {
    process.env.APP_STATE_DATABASE_MODE = "storage";
    const fetch = global.fetch;
    let denied = false, unavailable = false, reads = 0;
    global.fetch = async (url, options = {}) => {
      const { pathname, searchParams } = new URL(url);
      if ((options.method || "GET") === "GET" && pathname.includes("/storage/v1/object/")) {
        if (pathname.endsWith("/" + hub + ".json")) {
          expect(searchParams.has("cacheNonce")).toBe(true);
          if (unavailable) return Response.json({}, { status: 503 });
          return Response.json({ key: hub, revision: denied ? 6 : 5,
            value: JSON.stringify({ workspaceAccess: denied ? { "session-planner": readOnly } : {} }) });
        }
        if (pathname.endsWith("/" + sessions + ".json")) {
          reads++;
          return Response.json({ key: sessions, revision: 5, value: write(sessions).value });
        }
      }
      return fetch(url, options);
    };
    expect((await call(second, null, [], "fresh=1")).entries[sessions]).toBeTruthy();
    denied = true;
    const blocked = await call(second, null, [], "keys=" + sessions);
    expect(blocked.deniedKeys).toContain(sessions);
    expect(blocked.entries).toEqual({});
    expect(blocked.metadata).toEqual({});
    expect(reads).toBe(1);
    unavailable = true;
    const unknown = await call(second, null, [], "keys=" + sessions);
    expect(unknown.status).toBe(500);
    expect(unknown.entries).toBeUndefined();
  }));

test("Unsupported levels, owners, malformed exceptions, stale revisions and database races never clear a denial", () =>
  fixture(async ({ save, saved, db }) => {
    expect((await save(admin, { "session-planner": readOnly })).ok).toBe(true);
    const previous = saved();
    for (const invalid of [{ edit: ["coach"] }, { view: ["unknown"] }, { view: ["analyst"] }]) {
      expect((await save(admin, { "medical-team": invalid })).status).toBe(400);
    }
    for (const key of ["admin", "academy", "season-review", "schedule", "unknown"]) {
      expect((await save(admin, { [key]: readOnly })).status).toBe(400);
    }
    for (const rules of [null, {}, { roles: [] }, { roles: {}, people: {}, extra: {} },
      ...[access({ admin: "none" }), access({ coach: "edit" }), access({ coach: "inherit" }),
        access({}, { [first.toUpperCase()]: personal("view") }), access({}, { [first]: personal("edit") }),
        access({}, { [first]: { ...personal("none"), department: "Football" } })].map(entry => entry.rules)]) {
      expect((await save(admin, { "medical-team": { rules } })).status).toBe(400);
    }
    expect((await save(admin, { "session-planner": empty }, 5)).status).toBe(409);
    db.race = true;
    expect((await save(admin, { "session-planner": empty })).status).toBe(409);
    expect(saved()).toEqual(previous);
    expect(db.writes).toBe(1);
  }));
