import { expect, test } from "@playwright/test";
import { Readable } from "node:stream";
import database from "../api/_lib/idp-database.js";
import conversation from "../api/_lib/idp-profile-conversation.js";
import { squadRoleOptions } from "../src/modules/squad/players.mjs";

const uuid = (n) => `ab0a0001-2222-4333-a444-${String(n).padStart(12, "0")}`;
const actor = { id: uuid(1), role: "coach", status: "active" };
const team = { actor, organizationId: uuid(2), teamId: uuid(3) };
const platform = { ok: true, actor, scope: { primary: team } };
const playerId = "qa-player";
const query = new URLSearchParams({ action: "profile-conversation", playerId });
const scope = { organization_id: "club-ncc", team_id: "team-ncc-first", player_id: playerId };
const row = {
  ...scope, id: uuid(4), status: "active", deleted_at: null, row_version: 3,
  learning_notes: "Staff only\nAgreed on weekly feedback.", primary_owner_id: uuid(5), metadata: { extra: "private" },
};
const edit = { profileId: row.id, rowVersion: 3, notes: "New notes" };
const meeting = {
  playerStep: "Bring one clip", coachStep: "Discuss the save", identity: "I enjoy organising",
  strength: "Anticipation", feedback: "One cue", life: "Hiking", strongFoot: "Both",
};
const record = { ...meeting, coachName: "A Coach", createdAt: "2026-11-12T14:01:02.123Z" };
const submit = { profileId: row.id, rowVersion: 3, meeting };
const rate = { profileId: row.id, rowVersion: 3, positionRating: { role: "LB", rating: 5 } };
const rows = (...payload) => ({ ok: true, payload });

function run(body, deps = {}, input = {}) {
  return conversation.handleIdpProfileConversation({ actor, query, body, ...input }, {
    readScope: async () => platform,
    resolveTeam: async () => team,
    readRoster: async () => [{ id: playerId }],
    readRows: async () => rows(row),
    patch: async () => ({ ok: false }),
    insert: async () => ({ ok: false }),
    ...deps,
  });
}

test("conversation reads are scoped to one active profile and omit private metadata outside the history", async () => {
  let read;
  const result = await run(undefined, { readRows: async (table, params) => {
    read = { table, params: Object.fromEntries(params) };
    return rows(row);
  } });
  expect(read.table).toBe("idp_profiles");
  expect(read.params).toMatchObject({
    organization_id: "eq.club-ncc", team_id: "eq.team-ncc-first", player_id: "eq.qa-player",
    status: "neq.archived", deleted_at: "is.null",
  });
  expect(read.params.select).not.toMatch(/\*|owner/);
  expect(read.params.select).toContain("metadata");
  expect(result).toEqual({ status: 200, payload: {
    ok: true, playerId, notes: row.learning_notes, rowVersion: 3, profileId: row.id,
  } });
  expect((await run(undefined, { readRows: async () => rows() })).payload).toEqual({
    ok: true, playerId, notes: "", rowVersion: 0, profileId: "",
  });
});

test("coaches can save and clear multiline notes without updating unrelated fields", async () => {
  for (const notes of ["  Hello\r\n\r\nCoach  ", "", "a".repeat(1200)]) {
    let write;
    const result = await run({ ...edit, notes }, { patch: async (table, params, fields) => {
      write = { table, params: Object.fromEntries(params), fields };
      return rows({ ...row, ...fields, row_version: 4 });
    } });
    const normalized = notes.trim().replaceAll("\r\n", "\n");
    expect(write.table).toBe("idp_profiles");
    expect(write.params).toMatchObject({
      organization_id: "eq.club-ncc", team_id: "eq.team-ncc-first", player_id: "eq.qa-player",
      id: `eq.${row.id}`, row_version: "eq.3", status: "neq.archived", deleted_at: "is.null",
    });
    expect(write.fields).toEqual({ learning_notes: normalized || null, updated_by: actor.id });
    expect(result).toEqual({ status: 200, payload: { ok: true, playerId, notes: normalized, rowVersion: 4, profileId: row.id } });
  }
});

test("a first note creates only the selected profile and never implicitly assigns an IDP coach", async () => {
  const initial = { profileId: "", rowVersion: 0, notes: edit.notes };
  const missing = { readRows: async () => rows() };
  const writes = [];
  const result = await run(initial, { ...missing, insert: async (table, fields) => {
    writes.push({ table, fields });
    return rows({ ...row, ...fields, row_version: 1 });
  } });
  expect(writes).toEqual([{ table: "idp_profiles", fields: {
    ...scope, learning_notes: edit.notes, created_by: actor.id, updated_by: actor.id,
  } }]);
  expect(result.payload).toEqual({ ok: true, playerId, notes: edit.notes, rowVersion: 1, profileId: row.id });
  expect((await run(initial)).status).toBe(409);
  expect((await run(initial, { ...missing, insert: async () => ({ ok: false, status: 409 }) })).status).toBe(409);
  expect((await run(edit, missing)).status).toBe(409);
});

test("a first agreement creates a profile without an active focus, owner, or private notes", async () => {
  const initial = { profileId: "", rowVersion: 0, meeting: { playerStep: "  Watch\r\nagain ", coachStep: " Prompt " } };
  const writes = [];
  const result = await run(initial, {
    readScope: async () => ({ ...platform, actor: { ...actor, profile: { displayName: "user@team.invalid" } } }),
    readRows: async () => rows(),
    insert: async (table, fields) => {
      writes.push({ table, fields });
      return rows({ ...row, ...fields, learning_notes: null, row_version: 1 });
    },
  });
  const expected = {
    playerStep: "Watch\nagain", coachStep: "Prompt", identity: "", strength: "", feedback: "", life: "", strongFoot: "",
    coachName: "Coach", createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
  };
  expect(writes).toEqual([{ table: "idp_profiles", fields: {
    ...scope, metadata: { staffMeetingsV1: [expected] }, created_by: actor.id, updated_by: actor.id,
  } }]);
  expect(result.payload).toEqual({ ok: true, playerId, notes: "", profileId: row.id, rowVersion: 1, meetings: [expected] });
  expect((await run(initial, { readRows: async () => rows(), insert: async () => ({ ok: false, status: 409 }) })).status).toBe(409);
});

test("meetings append newest first, preserve private notes and metadata and survive note edits", async () => {
  let stored = { ...row, metadata: { ...row.metadata, staffMeetingsV1: [record] } };
  const writes = [];
  const db = {
    readScope: async () => ({ ...platform, actor: { ...actor, profile: { displayName: "Sam Reed", email: "user@team.invalid" } } }),
    readRows: async () => rows(stored),
    patch: async (table, params, fields) => {
      writes.push({ table, params: Object.fromEntries(params), fields });
      stored = { ...stored, ...structuredClone(fields), row_version: stored.row_version + 1 };
      return rows(stored);
    },
  };
  const expected = [{ ...meeting, coachName: "Sam Reed", createdAt: expect.any(String) }, record];
  const saved = await run(submit, db);
  expect(saved.payload).toEqual({ ok: true, playerId, profileId: row.id, rowVersion: 4, notes: row.learning_notes, meetings: expected });
  expect(writes[0]).toMatchObject({ table: "idp_profiles", params: {
    id: "eq." + row.id, row_version: "eq.3", player_id: "eq.qa-player", organization_id: "eq.club-ncc", team_id: "eq.team-ncc-first",
  } });
  expect(writes[0].fields).toEqual({ metadata: { ...row.metadata, staffMeetingsV1: expected }, updated_by: actor.id });
  expect((await run(undefined, db)).payload).toEqual(saved.payload);
  expect((await run(submit, db)).status).toBe(409);
  expect((await run({ ...edit, rowVersion: 4 }, db)).payload).toEqual({ ...saved.payload, notes: edit.notes, rowVersion: 5 });
  expect(writes).toHaveLength(2);
  expect(writes[1].fields).toEqual({ learning_notes: edit.notes, updated_by: actor.id });
  expect((await run({ ...submit, rowVersion: 5 }, { ...db, patch: async () => rows() })).status).toBe(409);
});

test("first ratings create only the selected profile, with numeric values for each Squad role", async () => {
  const writes = [];
  const db = {
    readRows: async () => rows(),
    insert: async (table, fields) => {
      writes.push({ table, fields });
      return rows({ ...row, ...fields, learning_notes: null, row_version: 1 });
    },
  };
  const initial = { profileId: "", rowVersion: 0 };
  for (const [index, role] of squadRoleOptions.entries()) {
    const rating = index % 5 + 1;
    const result = await run({ ...initial, positionRating: { role, rating } }, db);
    expect(result.payload).toEqual({
      ok: true, playerId, notes: "", rowVersion: 1, profileId: row.id, positionRatings: { [role]: rating },
    });
    expect(writes[index]).toEqual({ table: "idp_profiles", fields: {
      ...scope, metadata: { staffPositionRatingsV1: { [role]: rating } }, created_by: actor.id, updated_by: actor.id,
    } });
  }
  expect((await run({ ...initial, positionRating: { role: "GK", rating: null } }, db)).status).toBe(400);
  expect(writes).toHaveLength(squadRoleOptions.length);
  const first = { ...initial, positionRating: rate.positionRating };
  expect((await run(first, { ...db, insert: async () => ({ ok: false, status: 409 }) })).status).toBe(409);
});

test("position edits preserve other ratings, private metadata, notes and meetings across reads and writes", async () => {
  const metadata = { ...row.metadata, staffMeetingsV1: [record] };
  let stored = { ...row, metadata: { ...metadata, staffPositionRatingsV1: { "8": 3, LB: 1 } } };
  const writes = [];
  const db = {
    readRows: async () => rows(stored),
    patch: async (table, params, fields) => {
      writes.push({ table, params: Object.fromEntries(params), fields });
      stored = { ...stored, ...structuredClone(fields), row_version: stored.row_version + 1 };
      return rows(stored);
    },
  };
  const saved = await run(rate, db);
  const positionRatings = { "8": 3, LB: 5 };
  expect(saved.payload).toEqual({
    ok: true, playerId, profileId: row.id, rowVersion: 4, notes: row.learning_notes, meetings: [record], positionRatings,
  });
  expect(writes[0]).toMatchObject({ table: "idp_profiles", params: {
    id: "eq." + row.id, row_version: "eq.3", player_id: "eq.qa-player", organization_id: "eq.club-ncc", team_id: "eq.team-ncc-first",
    status: "neq.archived", deleted_at: "is.null",
  } });
  expect(writes[0].fields).toEqual({ metadata: { ...metadata, staffPositionRatingsV1: positionRatings }, updated_by: actor.id });
  expect((await run(undefined, db)).payload).toEqual(saved.payload);
  for (const body of [rate, submit, edit]) expect((await run(body, db)).status).toBe(409);
  expect(writes).toHaveLength(1);
  const noted = await run({ ...edit, rowVersion: 4 }, db);
  expect(noted.payload).toEqual({ ...saved.payload, rowVersion: 5, notes: edit.notes });
  const agreed = await run({ ...submit, rowVersion: 5 }, db);
  expect(agreed.payload).toEqual({ ...noted.payload, rowVersion: 6, meetings: [expect.objectContaining(meeting), record] });
  const clear = (role, rowVersion) => run({ profileId: row.id, rowVersion, positionRating: { role, rating: null } }, db);
  expect((await clear("LB", 6)).payload).toEqual({ ...agreed.payload, rowVersion: 7, positionRatings: { "8": 3 } });
  const empty = await clear("8", 7);
  expect(empty.payload).toEqual({
    ok: true, playerId, profileId: row.id, rowVersion: 8, notes: edit.notes, meetings: agreed.payload.meetings,
  });
  expect(stored.metadata).toEqual({ ...row.metadata, staffMeetingsV1: agreed.payload.meetings });
  expect((await run(undefined, db)).payload).toEqual(empty.payload);
  expect((await run({ ...rate, rowVersion: 8 }, { ...db, patch: async () => rows() })).status).toBe(409);
});

test("a position edit requires a single exact role and integer rating or an explicit clear", async () => {
  let reads = 0;
  const readScope = async () => { reads++; return platform; };
  const invalid = [
    null, [], {}, { role: "LB" }, { rating: 5 }, { ...rate.positionRating, extra: true },
    ...[8, " LB", "lb", "GK ", "FB", "constructor", "__proto__", ["LB"]].map((role) => ({ role, rating: 3 })),
    ...["3", 0, 6, 1.5, true, {}, []].map((rating) => ({ role: "LB", rating })),
  ];
  for (const body of [
    ...invalid.map((positionRating) => ({ ...rate, positionRating })),
    { ...rate, notes: "other" }, { ...rate, meeting }, { ...edit, positionRatings: { LB: 5 } },
    { profileId: row.id, rowVersion: 3, positionRatings: { LB: 5 } },
  ]) expect((await run(body, { readScope })).status).toBe(400);
  expect(reads).toBe(0);
});

test("invalid stored history or position ratings are never returned or overwritten", async () => {
  let writes = 0;
  for (const metadata of [
    null, [], { staffMeetingsV1: {} }, { staffMeetingsV1: [null] }, { staffMeetingsV1: [meeting] },
    { staffMeetingsV1: [{ ...record, secret: "private" }] }, { staffMeetingsV1: [{ ...record, createdAt: "invalid" }] },
    { staffMeetingsV1: [{ ...record, coachName: "user@team.invalid" }] },
    ...[null, [], "bad", { LB: null }, { "8": "3" }, { LB: 2.5 }, { CB: 0 }, { ST: 6 }, { LB: 1, secret: 2 }]
      .map((staffPositionRatingsV1) => ({ staffPositionRatingsV1 })),
  ]) {
    const db = { readRows: async () => rows({ ...row, metadata }), patch: async () => { writes++; return rows(); } };
    for (const body of [undefined, submit, edit, rate]) {
      const result = await run(body, db);
      expect(result.status).toBe(503);
      expect(result.payload).not.toHaveProperty("meetings");
      expect(result.payload).not.toHaveProperty("notes");
      expect(result.payload).not.toHaveProperty("positionRatings");
    }
  }
  expect(writes).toBe(0);
});

test("a partial database response cannot confirm a save that lost private profile data", async () => {
  const current = { ...row, metadata: { ...row.metadata, staffMeetingsV1: [record], staffPositionRatingsV1: { GK: 4 } } };
  const db = { readRows: async () => rows(current) };
  for (const body of [submit, edit, rate]) {
    for (const missing of ["staffMeetingsV1", "staffPositionRatingsV1", "extra", "learning_notes"]) {
      const patch = async (_table, _params, fields) => {
        const saved = structuredClone({ ...current, ...fields, row_version: 4 });
        if (missing === "learning_notes") saved.learning_notes = null;
        else delete saved.metadata[missing];
        return rows(saved);
      };
      const result = await run(body, { ...db, patch });
      expect(result.status).toBe(503);
      expect(result.payload).not.toHaveProperty("notes");
      expect(result.payload).not.toHaveProperty("meetings");
      expect(result.payload).not.toHaveProperty("positionRatings");
    }
  }
});

test("meeting fields enforce text limits, strict foot options, and server ownership of author and timestamp", async () => {
  let reads = 0;
  const readRows = async () => { reads++; return rows(row); };
  const invalid = [
    { ...submit, notes: "" }, { ...submit, extra: true }, { ...submit, meeting: null }, { ...submit, meeting: [] },
    ...[{ identity: "a".repeat(241) }, { playerStep: " " }, { coachStep: "a".repeat(281) }, { feedback: "x\0" },
      { strongFoot: "right" }, { strongFoot: null }, { life: {} }, { coachName: "Fake" }, { createdAt: record.createdAt },
      { notes: "" }, { playerId: "fake" }].map((patch) => ({ ...submit, meeting: { ...meeting, ...patch } })),
  ];
  for (const body of invalid) expect((await run(body, { readRows })).status).toBe(400);
  expect(reads).toBe(0);
  for (const strongFoot of ["", "Left", "Right", "Both"]) {
    const valid = { ...meeting, strongFoot, life: "a".repeat(240), playerStep: "a".repeat(280) };
    const result = await run({ ...submit, meeting: valid }, {
      patch: async (table, params, fields) => rows({ ...row, ...fields, row_version: 4 }),
    });
    expect(result.payload.meetings[0]).toMatchObject(valid);
  }
});

test("missing, stale, cross-team or ambiguous records never leak notes or fall back to an insert", async () => {
  let writes = 0;
  const write = async () => { writes++; return rows(); };
  for (const change of [{ rowVersion: 2 }, { profileId: uuid(8) }]) {
    expect((await run({ ...edit, ...change }, { patch: write, insert: write })).status).toBe(409);
  }
  for (const response of [
    rows({ ...row, player_id: "someone-else" }), rows({ ...row, team_id: "another-team" }),
    rows({ ...row, status: "archived" }), rows({ ...row, deleted_at: "yesterday" }),
    rows(row, row), { ok: false, reason: row.learning_notes },
  ]) {
    const result = await run(edit, { readRows: async () => response, patch: write, insert: write });
    expect(result.status).toBe(503);
    expect(result.payload).not.toHaveProperty("notes");
    expect(result.payload.reason).not.toContain(row.learning_notes);
  }
  expect(writes).toBe(0);
  expect((await run(edit, { patch: async () => rows() })).status).toBe(409);
  expect((await run(edit, { patch: async () => rows({ ...row, row_version: 4, player_id: "other" }) })).status).toBe(503);
});

test("conversation access checks signed-in staff, verified primary membership and current squad before reads or writes", async () => {
  let reads = 0;
  const readRows = async () => { reads++; return rows(row); };
  for (const body of [undefined, edit, submit, rate]) {
    for (const identity of [{ role: "analyst" }, { role: "medical" }, { role: "guest" }, { status: "inactive" }, { playerOnly: true }]) {
      expect((await run(body, { readRows }, { actor: { ...actor, ...identity } })).status).toBe(403);
    }
    for (const overrides of [
      { readScope: async () => ({ ...platform, actor: { ...actor, id: uuid(9) } }) },
      { resolveTeam: async () => null },
      { resolveTeam: async () => ({ ...team, actor: { ...actor, role: "analyst" } }) },
      { resolveTeam: async () => ({ ...team, teamId: uuid(9) }) },
      { resolveTeam: async () => ({ ...team, organizationId: uuid(9) }) },
      { readRoster: async () => [{ id: "other" }] },
      { readRoster: async () => [{ id: playerId, idp: { status: "none" } }] },
      { readRoster: async () => [{ id: playerId }, { id: playerId }] },
    ]) {
      expect((await run(body, { readRows, ...overrides })).status).toBe(403);
    }
  }
  expect(reads).toBe(0);
});

test("malformed queries and writes are rejected before data access", async () => {
  let reads = 0;
  const readScope = async () => { reads++; return platform; };
  for (const suffix of ["&playerId=other", "&teamId=other", "&action=other"]) {
    expect((await run(edit, { readScope }, { query: new URLSearchParams(`${query}${suffix}`) })).status).toBe(400);
  }
  for (const body of [null, [], {}, { ...edit, notes: "x".repeat(1201) }, { ...edit, notes: "hello\0coach" },
    { ...edit, notes: [] }, { ...edit, profileId: [row.id] }, { ...edit, rowVersion: 0 },
    { ...edit, rowVersion: "3" }, { ...edit, playerId }, { profileId: "", rowVersion: 0, notes: "  " }]) {
    expect((await run(body, { readScope })).status).toBe(400);
  }
  expect(reads).toBe(0);
});

test("conversation route accepts bounded JSON only and is never cacheable", async () => {
  const url = `/api/idp?${query}`;
  const headers = {};
  const res = { setHeader: (key, value) => { headers[key.toLowerCase()] = value; }, end() {} };
  const post = (text) => Object.assign(Readable.from([text]), {
    method: "POST", url, headers: { "content-type": "application/json; charset=utf-8" },
  });
  await database.handleIdpRequest({ method: "PUT", url }, res, actor);
  expect(res.statusCode).toBe(405);
  await database.handleIdpRequest({ method: "POST", url }, res, actor);
  expect(res.statusCode).toBe(415);
  await database.handleIdpRequest(post("null"), res, actor);
  expect(res.statusCode).toBe(400);
  await expect(database.handleIdpRequest(post(" ".repeat(8193)), res, actor)).rejects.toMatchObject({ code: "BODY_TOO_LARGE" });
  expect(headers["cache-control"]).toBe("private, no-store");
});

test("dashboard, player details and assigning an owner never select or return staff notes, meetings or ratings", async () => {
  const originalFetch = globalThis.fetch;
  const previous = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY };
  process.env.SUPABASE_URL = "https://idp-test.invalid";
  process.env.SUPABASE_SECRET_KEY = "test-only-key";
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    expect(url.hostname).toBe("idp-test.invalid");
    if (!url.pathname.endsWith("/idp_profiles")) return Response.json([]);
    expect(url.searchParams.get("select")).not.toMatch(/\*|metadata|learning_notes/);
    return Response.json([{ ...row, metadata: { staffMeetingsV1: [record], staffPositionRatingsV1: { LB: 5 } } }]);
  };
  try {
    for (const action of ["dashboard", "player"]) {
      let data;
      const res = { setHeader() {}, end(value) { data = JSON.parse(value); } };
      await database.handleIdpRequest({ method: "GET", url: `/api/idp?action=${action}&playerId=${playerId}` }, res, actor);
      expect(res.statusCode).toBe(200);
      const profile = action === "dashboard" ? data.players[0].profile : data.profile;
      expect(profile.id).toEqual(row.id);
      expect(profile).not.toHaveProperty("learning_notes");
      expect(profile).not.toHaveProperty("metadata");
      expect(profile).not.toHaveProperty("positionRatings");
      expect(JSON.stringify(data)).not.toContain(record.feedback);
    }
    const updated = await database.assignOwner({ playerId, ownerId: actor.id }, actor);
    expect(updated.payload.profile.id).toEqual(row.id);
    expect(updated.payload.profile).not.toHaveProperty("learning_notes");
    expect(updated.payload.profile).not.toHaveProperty("metadata");
    expect(updated.payload.profile).not.toHaveProperty("positionRatings");
    expect(JSON.stringify(updated.payload)).not.toContain(record.feedback);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
