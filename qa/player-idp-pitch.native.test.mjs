import assert from "node:assert/strict";
import test from "node:test";
import playerApp from "../api/player-app.js";
import idpPitch from "../apps/player/server/idp-pitch.cjs";

const actor = { id: "862f973d-d19b-40ae-bf98-2f71aeb1f762", role: "guest", playerOnly: true };
const exerciseId = "862f973d-d19b-40ae-bf98-2f71aeb1f763";
const focusId = "862f973d-d19b-40ae-bf98-2f71aeb1f764";
const playerId = "roster-synthetic-player";
const route = "/api/player-app?operation=idp-pitch";
const ability = { actor, playerId };
const makeRow = (overrides = {}) => ({
  id: exerciseId,
  focus_id: focusId,
  player_id: playerId,
  viewer_user_id: actor.id,
  organization_id: "club-ncc",
  team_id: "team-ncc-first",
  status: "active",
  deleted_at: null,
  title: "First touch after the pass",
  objective: "Face forward",
  coaching_cue: "Check your shoulder",
  success_criteria: ["Receive on the back foot"],
  pitch_mode: "full",
  board_state: { tacticalFrames: [{ id: "main", label: "Setup", elements: [{ type: "blue-player", x: 25, y: 30 }] }] },
  ...overrides,
});

async function invoke(handler, { url = route, token = true, method = "GET" } = {}) {
  const request = { url, method, headers: token ? { authorization: "Bearer synthetic-player" } : {} };
  const headers = {};
  let payload;
  const response = {
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(body) { payload = JSON.parse(body); },
  };
  await handler(request, response);
  return { status: response.statusCode, headers, payload };
}

function testHandler(options = {}) {
  return idpPitch.createIdpPitchHandler({
    config: () => ({ url: "https://sample.invalid", serviceRoleKey: "synthetic" }),
    bind: async (auth) => auth ? ability : { status: 401 },
    readRoster: async () => [{ id: playerId }],
    queryRows: async () => ({ ok: true, payload: [makeRow()] }),
    ...options,
  });
}

test("requires a bound active roster player and avoids any database query in denied or practice cases", async () => {
  const queryRows = () => assert.fail("exercise publications are only read for a bound active roster player");
  const denied = await invoke(testHandler({ queryRows }), { token: false });
  assert.equal(denied.status, 401);
  assert.equal(denied.headers["cache-control"], "private, no-store");
  assert.equal((await invoke(testHandler({ queryRows, bind: async () => ({ status: 403 }) }))).status, 403);
  assert.equal((await invoke(testHandler({ queryRows, readRoster: async () => [{ id: "different-player" }] }))).status, 403);
  const demo = await invoke(testHandler({ queryRows, bind: async () => ({ ...ability, demo: true }) }));
  assert.deepEqual(demo.payload, { ok: true, exercises: [] });
});

test("reads only the exact bound player's shared exercises in Courage scope and rechecks returned rows", async () => {
  const read = await invoke(testHandler({ queryRows: async (table, query) => {
    assert.equal(table, "idp_player_shared_exercise_boards");
    assert.equal(query.get("organization_id"), "eq.club-ncc");
    assert.equal(query.get("team_id"), "eq.team-ncc-first");
    assert.equal(query.get("player_id"), `eq.${playerId}`);
    assert.equal(query.get("viewer_user_id"), `eq.${actor.id}`);
    assert.equal(query.get("status"), "eq.active");
    assert.equal(query.get("deleted_at"), "is.null");
    assert.match(query.get("select"), /\bfocus_id\b/);
    assert.doesNotMatch(query.get("select"), /metadata|goal_id/);
    return { ok: true, payload: [
      makeRow(), ...["draft", "review", "completed", "archived"].map((status) => makeRow({ status })),
      makeRow({ player_id: "different-player" }), makeRow({ viewer_user_id: "different-user" }),
      makeRow({ organization_id: "different-organization" }),
      makeRow({ team_id: "different-team" }), makeRow({ deleted_at: "2026-12-01T10:00:00Z" }),
    ] };
  } }));
  assert.equal(read.status, 200);
  assert.equal(read.payload.exercises.length, 1);
  assert.equal(read.payload.exercises[0].id, exerciseId);
  assert.equal(read.payload.exercises[0].focusId, focusId);
});

test("lists only scoped exercise links without loading boards or accepting player or focus selectors", async () => {
  const linksRoute = `${route}-links`;
  const handler = testHandler({ linksOnly: true, queryRows: async (table, query) => {
    assert.equal(table, "idp_player_shared_exercise_boards");
    assert.equal(query.get("select"), "id,focus_id,organization_id,team_id,player_id,viewer_user_id,status,deleted_at,title");
    return { ok: true, payload: [makeRow({ title: "  1v1 – Drive diagonally  " }), makeRow({ status: "archived" }),
      makeRow({ viewer_user_id: "other-viewer" }), makeRow({ player_id: "different-player" })] };
  } });
  const links = await invoke(handler, { url: linksRoute });
  assert.deepEqual(links.payload, { ok: true, exercises: [{ id: exerciseId, focusId, title: "1v1 – Drive diagonally" }] });
  assert.equal((await invoke(handler, { url: linksRoute, token: false })).status, 401);
  assert.equal((await invoke(playerApp, { url: `${linksRoute}&focusId=${focusId}` })).status, 400);
  assert.equal((await invoke(playerApp, { url: linksRoute, method: "POST" })).status, 405);
});

test("returns only validated exercise receipt fields and supports older database schemas", async () => {
  const stamp = "2026-12-04T21:30:01.123456+00:00";
  for (const player_seen_at of [null, stamp]) {
    const read = await invoke(testHandler({ queryRows: async (_table, query) => {
      assert.match(query.get("select"), /,revision,player_seen_at$/);
      return { ok: true, payload: [makeRow({ revision: 4, player_seen_at })] };
    } }));
    assert.equal(read.status, 200);
    assert.equal(read.payload.exercises[0].revision, 4);
    assert.equal(read.payload.exercises[0].playerSeenAt, player_seen_at);
  }
  const calls = [];
  const oldSchema = await invoke(testHandler({ queryRows: async (_table, query) => {
    calls.push(query.get("select"));
    if (calls.length === 1) return { ok: false, payload: { code: "42703", message: "column player_seen_at does not exist" } };
    return { ok: true, payload: [makeRow()] };
  } }));
  assert.equal(oldSchema.status, 200);
  assert.match(calls[0], /,revision,player_seen_at$/);
  assert.doesNotMatch(calls[1], /revision|player_seen_at/);
  assert.equal(Object.hasOwn(oldSchema.payload.exercises[0], "playerSeenAt"), false);
  let unrelatedCalls = 0;
  const unrelatedError = await invoke(testHandler({ queryRows: async () => {
    unrelatedCalls += 1;
    return { ok: false, payload: { code: "42703", message: "column title does not exist" } };
  } }));
  assert.equal(unrelatedError.status, 503);
  assert.equal(unrelatedCalls, 1);
});

test("keeps saved frames and safe geometry while withholding raw board keys", async () => {
  const row = makeRow({
    coaching_cue: "c".repeat(805),
    rawPrivateNotes: "private-marker",
    board_state: {
      visualImage: "https://private.invalid/image",
      linkedClipIds: ["clip-secret"],
      tacticalPitchMode: "defending-half",
      tacticalActiveFrameId: "finish",
      tacticalFrames: [
        { id: "start", label: "Start", elements: [{ type: "ball", x: 61, y: 52, raw: "raw-marker" }] },
        { id: "finish", label: "Finish", elements: [{
          id: "passing-line", type: "pass", x: -1, y: 25, x2: 120, y2: 67,
          color: "url(https://private.invalid/color)", points: [{ x: 17, y: 71, hidden: "point-marker" }],
        }, { type: "image", x: 20, y: 30, url: "https://private.invalid/svg" }] },
      ],
    },
  });
  const { payload } = await invoke(testHandler({ queryRows: async () => ({ ok: true, payload: [row] }) }));
  const [exercise] = payload.exercises;
  assert.deepEqual(Object.keys(exercise).sort(), ["activeFrameId", "coachingCue", "focusId", "frames", "id", "objective", "pitchMode", "successCriteria", "title"]);
  assert.equal(exercise.coachingCue.length, 800);
  assert.equal(exercise.pitchMode, "defending-half");
  assert.equal(exercise.activeFrameId, "finish");
  assert.deepEqual(exercise.frames.map(({ id }) => id), ["start", "finish"]);
  assert.equal(exercise.frames[1].elements.length, 1);
  const [element] = exercise.frames[1].elements;
  assert.deepEqual([element.type, element.x, element.x2, element.y2, element.color], ["pass", 0, 100, 67, "#111827"]);
  assert.deepEqual(element.points, [{ x: 17, y: 71 }]);
  assert.doesNotMatch(JSON.stringify(payload), /private|secret|raw-marker|point-marker/);
});

test("renders legacy board shapes and accepts no caller-selected identity or writes", async () => {
  const read = await invoke(testHandler({ queryRows: async () => ({ ok: true, payload: [makeRow({
    pitch_mode: "box",
    board_state: { player: { x: 25, y: 71 }, arrows: [{ from: { x: 24, y: 60 }, to: { x: 25, y: 40 } }] },
  })] }) }));
  const [exercise] = read.payload.exercises;
  assert.equal(exercise.pitchMode, "goalkeeper");
  assert.deepEqual(exercise.frames[0].elements.map(({ type }) => type), ["blue-player", "run"]);
  assert.equal((await invoke(playerApp, { url: `${route}&playerId=different-player` })).status, 400);
  assert.equal((await invoke(playerApp, { method: "POST" })).status, 405);
});

test("returns a clear failure when many saved drawings exceed the aggregate response budget", async () => {
  const points = Array.from({ length: 200 }, (_, index) => ({ x: index / 10, y: 28.5 }));
  const elements = Array.from({ length: 36 }, (_, index) => ({ id: `shape-${index}`, type: "freehand", x: 0, y: 0, points }));
  const row = makeRow({ board_state: { tacticalFrames: [{ id: "dense", elements }] } });
  const single = await invoke(testHandler({ queryRows: async () => ({ ok: true, payload: [row] }) }));
  assert.equal(single.status, 200);
  assert.equal(single.payload.exercises[0].frames[0].elements.length, 36);
  assert.equal(single.payload.exercises[0].frames[0].elements[0].points.length, 200);
  const many = await invoke(testHandler({ queryRows: async () => ({ ok: true, payload: Array(26).fill(row) }) }));
  assert.equal(many.status, 503);
  assert.deepEqual(many.payload, { ok: false, reason: "The shared drawings are too large to load together." });
});
