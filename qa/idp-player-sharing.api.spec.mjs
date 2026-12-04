import { expect, test } from "@playwright/test";
import sharing from "../api/_lib/idp-player-sharing.js";
import profile from "../api/_lib/player-profile.js";

const id = "4765b949-4f59-4303-9d91-1515353b0101";
const goal = "4765b949-4f59-4303-9d91-1515353b0102";
const observation = "4765b949-4f59-4303-9d91-1515353b0103";
const actor = { id: "4765b949-4f59-4303-9d91-1515353b0104", role: "coach", status: "active" };
const team = { organizationId: "4765b949-4f59-4303-9d91-1515353b0105", teamId: "4765b949-4f59-4303-9d91-1515353b0106" };

test("IDP card sharing forwards only the reviewed source and verified coach scope", async () => {
  const calls = [];
  const dependencies = {
    readScope: async () => ({ ok: true }),
    resolveTeam: async () => team,
    rpc: async (name, parameters) => {
      calls.push({ name, parameters });
      return { state: "ready", item: { id, revision: 3 } };
    },
  };
  const input = {
    actor,
    query: new URLSearchParams({ playerId: "  courage-player  ", organizationId: "foreign", teamId: "foreign" }),
    body: { operation: "publish", id, kind: "focus", sourceVersion: 4, revision: 2, nextStep: "  Scan the far shoulder  " },
  };
  const call = overrides => sharing.handleIdpPlayerSharing({ ...input, ...overrides }, dependencies);
  expect((await call({})).payload.sharing.item.revision).toBe(3);
  expect(calls).toEqual([{ name: "manage_idp_player_sharing", parameters: {
    p_actor_id: actor.id, p_organization_id: team.organizationId, p_team_id: team.teamId,
    p_player_id: "courage-player", p_operation: "publish", p_kind: "focus", p_source_id: id,
    p_source_version: 4, p_revision: 2, p_next_step: "Scan the far shoulder", p_standalone: false,
  } }]);
  expect((await call({ body: { ...input.body, description: "Unreviewed staff text" } })).status).toBe(400);
  expect((await call({ body: { operation: "publish", kind: "goal", id: goal, revision: 0, sourceVersion: 1, isLeadership: true } })).status).toBe(400);
  expect((await call({ body: { ...input.body, sourceVersion: undefined } })).status).toBe(400);
  expect((await call({ body: { ...input.body, standalone: true } })).status).toBe(400);
  expect((await call({ actor: { ...actor, role: "guest" } })).status).toBe(403);
  expect((await call({ actor: { ...actor, status: "paused" } })).status).toBe(403);
  expect(calls).toHaveLength(1);
  const read = { actor, body: null, query: new URLSearchParams({ playerId: "courage-player", kind: "observation", id: observation }) };
  expect((await sharing.handleIdpPlayerSharing(read, { ...dependencies,
    rpc: async () => ({ state: "not-found" }),
  })).status).toBe(404);
  expect((await sharing.handleIdpPlayerSharing(input, { ...dependencies,
    rpc: async () => ({ state: "source-conflict" }),
  })).status).toBe(409);
  expect((await sharing.handleIdpPlayerSharing(input, { ...dependencies,
    rpc: async () => { throw new Error("Unavailable"); },
  })).status).toBe(503);
});

test("only allowlisted fields and visible focus relationships reach the player", () => {
  const playerId = "courage-player";
  const publishedAt = "2026-11-30T22:30:00+00:00";
  const storedLegacy = { focus: "Old focus", nextStep: "Old step", feedback: "Old feedback", publishedAt };
  const legacy = { playerId, gps: [], development: storedLegacy };
  expect(profile.projectPlayerModules(legacy, playerId, new Map())).toEqual({ development: storedLegacy, gps: [] });
  const data = { ...legacy, developmentSharing: {
    useLegacyFocus: false,
    coach: { name: "Coach Riley", email: "firstname@example.test" },
    focus: { id, title: "Scan before receiving", description: "See the defender", nextStep: "Scan twice", publishedAt, private: "Staff" },
    goals: [{ id: goal, focusId: id, title: "Lead the press", description: "Cue the first defender", dueOn: "2026-12-07", publishedAt, isLeadership: true, private: "Staff" }],
    observations: [
      { id: observation, focusId: null, title: "Coach Note", description: "Supported a teammate", observedAt: publishedAt, publishedAt, revision: 3, isLeadership: true },
      { id: observation, focusId: goal, title: "Private parent", publishedAt },
    ],
  } };
  const result = profile.projectPlayerModules(data, playerId, new Map());
  expect(result.development).toBeNull();
  expect(result.developmentSharing.coach).toEqual({ name: "Coach Riley" });
  expect(result.developmentSharing.focus).not.toHaveProperty("private");
  expect(result.developmentSharing.goals).toEqual([{
    id: goal, focusId: id, title: "Lead the press", description: "Cue the first defender", dueOn: "2026-12-07", publishedAt, isLeadership: true,
  }]);
  expect(result.developmentSharing.observations.map(({ title }) => title)).toEqual(["Coach Note"]);
  expect(result.developmentSharing.observations[0]).not.toHaveProperty("isLeadership");
  expect(result.developmentSharing.observations[0].revision).toBe(3);
  for (const isLeadership of [undefined, null, false, "true", 1]) {
    const projection = sharing.projectIdpPlayerSharing({
      ...data.developmentSharing, goals: [{ ...data.developmentSharing.goals[0], isLeadership }],
    });
    expect(projection.goals[0].isLeadership).toBe(false);
  }
  const withdrawn = profile.projectPlayerModules({
    ...data, developmentSharing: { ...data.developmentSharing, focus: null },
  }, playerId, new Map());
  expect(withdrawn.development).toBeNull();
  expect(withdrawn.developmentSharing.goals).toEqual([]);
  expect(withdrawn.developmentSharing.observations).toHaveLength(1);
  const badData = profile.projectPlayerModules({ ...data, developmentSharing: null }, playerId, new Map());
  expect(badData.development).toBeNull();
  expect(badData.developmentSharing.focus).toBeNull();
  expect(profile.projectPlayerModules(data, "different-player", new Map())).toBeNull();
});

test("Staff sees an observation timestamp only on the matching visible publication revision", async () => {
  const seenAt = "2026-12-01T17:35:04Z";
  const item = { kind: "observation", id: observation, revision: 3, visible: true, published: true };
  const input = { actor, body: null, query: new URLSearchParams({ playerId: "courage-player", id: observation, kind: "observation" }) };
  const dependencies = { readScope: async () => ({ ok: true }), resolveTeam: async () => team };
  const read = (record, receipt) => sharing.handleIdpPlayerSharing(input, {
    ...dependencies,
    rpc: async (operation, params) => {
      if (operation === "manage_idp_player_sharing") return { state: "ready", item: record };
      expect(operation).toBe("read_staff_idp_observation_views");
      expect(params).toEqual({
        p_actor_id: actor.id, p_organization_id: team.organizationId, p_team_id: team.teamId, p_player_id: "courage-player",
      });
      return [receipt];
    },
  });
  const current = { id: observation, revision: 3, seenAt, readerId: "hidden" };
  expect((await read(item, current)).payload.sharing.item).toEqual({ ...item, playerSeenAt: seenAt });
  expect((await read(item, { ...current, revision: 2 })).payload.sharing.item).toEqual(item);
  expect((await read({ ...item, visible: false }, current)).payload.sharing.item).not.toHaveProperty("playerSeenAt");
});

test("player observation receipts distinguish known unread, seen, and unavailable", () => {
  const publishedAt = "2026-12-01T16:00:00Z";
  const seenAt = "2026-12-01T17:35:04.123456+00:00";
  const card = { id: observation, focusId: null, title: "Coach note", publishedAt, revision: 3 };
  const project = (item) => sharing.projectIdpPlayerSharing({
    observations: [item],
    goals: [{ ...item, id: goal }],
  });

  const seen = project({ ...card, playerSeenAt: seenAt, readerId: actor.id });
  expect(seen.observations[0]).toHaveProperty("playerSeenAt", seenAt);
  expect(seen.observations[0]).not.toHaveProperty("readerId");
  expect(seen.goals[0]).toHaveProperty("playerSeenAt", seenAt);
  expect(project({ ...card, playerSeenAt: null }).observations[0]).toHaveProperty("playerSeenAt", null);
  expect(project(card).observations[0]).not.toHaveProperty("playerSeenAt");
  expect(project({ ...card, focusId: goal, playerSeenAt: seenAt }).observations).toEqual([]);
  expect(project({ ...card, revision: undefined, playerSeenAt: seenAt }).observations[0]).not.toHaveProperty("playerSeenAt");
  for (const invalid of [42, {}, "", "2026-12-01", "2026-02-30T12:00:00Z", "2026-12-01T17:35:04"]) {
    expect(project({ ...card, playerSeenAt: invalid }).observations[0]).not.toHaveProperty("playerSeenAt");
  }
});

test("exercise sharing uses the saved board and the verified coach scope", async () => {
  const calls = [];
  const query = new URLSearchParams({ playerId: "courage-player" });
  const body = { operation: "publish", kind: "exercise", id, sourceVersion: 5, revision: 0 };
  const deps = {
    readScope: async () => ({ ok: true }),
    resolveTeam: async () => team,
    rpc: async (name, params) => {
      calls.push({ name, params });
      return { state: "ready", item: { id, kind: "exercise", visible: true } };
    },
  };
  expect((await sharing.handleIdpPlayerSharing({ actor, query, body }, deps)).status).toBe(200);
  expect(calls).toEqual([{ name: "manage_idp_player_exercise_sharing", params: {
    p_actor_id: actor.id, p_organization_id: team.organizationId, p_team_id: team.teamId,
    p_player_id: "courage-player", p_operation: "publish", p_source_id: id,
    p_source_version: 5, p_revision: 0,
  } }]);
  expect((await sharing.handleIdpPlayerSharing({
    actor, query, body: { ...body, boardState: { tacticalFrames: [] } },
  }, deps)).status).toBe(400);
  expect(calls).toHaveLength(1);
});

test("all published focuses keep their own linked cards and the first focus remains compatible", () => {
  const personal = "4765b949-4f59-4303-9d91-1515353b0107";
  const supporting = "4765b949-4f59-4303-9d91-1515353b0108";
  const hiddenFocus = "4765b949-4f59-4303-9d91-1515353b0109";
  const publishedAt = "2026-12-01T16:00:00Z";
  const focuses = [
    { id, title: "Main cue", focusLevel: "main" },
    { id: supporting, title: "Supporting cue", focusLevel: "secondary", isLeadership: "true" },
    { id: personal, title: "Personal cue", focusLevel: "personal", isLeadership: true },
  ].map((focus) => ({ ...focus, publishedAt, staffOnly: "Internal" }));
  const input = {
    focuses,
    focus: { id: hiddenFocus, title: "Old primary", publishedAt },
    goals: [{ id: goal, focusId: supporting, title: "Supporting goal", publishedAt }],
    observations: [{ id: observation, focusId: hiddenFocus, title: "Hidden link", publishedAt }],
  };
  const shared = sharing.projectIdpPlayerSharing(input);
  expect(shared.focuses.map(({ id, focusLevel }) => ({ id, focusLevel })))
    .toEqual(focuses.map(({ id, focusLevel }) => ({ id, focusLevel })));
  expect(shared.focus.id).toBe(id);
  expect(shared.focus).not.toHaveProperty("focusLevel");
  expect(shared.focus).not.toHaveProperty("isLeadership");
  expect(shared.focuses.map(({ isLeadership }) => isLeadership)).toEqual([false, false, true]);
  expect(shared.focuses[0]).not.toHaveProperty("staffOnly");
  expect(shared.goals).toHaveLength(1);
  expect(shared.observations).toEqual([]);
  const withdrawn = sharing.projectIdpPlayerSharing({ ...input, focuses: [focuses[0], focuses[2]] });
  expect(withdrawn.focuses.map(({ id }) => id)).toEqual([id, personal]);
  expect(withdrawn.goals).toEqual([]);
});
