import test from "node:test";
import assert from "node:assert/strict";
import playerApp from "../api/player-app.js";
import archive from "../apps/player/server/archive.cjs";

const actor = { id: "862f973d-d19b-40ae-bf98-2f71aeb1f762", role: "guest", status: "active", playerOnly: true };
const playerId = "bound-fixture";
const goal = { module: "idp", kind: "goal", title: "Previously shared goal", archivedOn: "2026-12-18", attempts: 5 };
const day = { module: "rtp", kind: "rehab", day: "2026-12-14", archivedOn: "2026-12-15",
  description: "Exercise", completed: 1, planned: 2 };

function handler(options = {}) {
  return archive.createArchiveHandler({
    config: () => true,
    bind: async () => ({ actor, playerId }),
    readRoster: async () => [{ id: playerId }],
    rpc: () => assert.fail("Unexpected database request"),
    ...options,
  });
}

async function get(runtime, suffix = "", method = "GET") {
  const req = { method, url: "/api/player-app?operation=archive" + suffix,
    headers: { authorization: "Bearer synthetic" } };
  const headers = {};
  const res = {
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(body) { this.body = JSON.parse(body); },
  };
  await runtime(req, res);
  assert.equal(headers["cache-control"], "private, no-store");
  return { status: res.statusCode, body: res.body };
}

test("only the bound player and the page offset reach the archive RPC, with a strict output projection", async () => {
  const calls = [];
  const run = handler({ rpc: (name, fields) => {
    calls.push({ name, fields });
    return [{ ...goal, actor, goalId: "private", metadata: "private", exercise_board: "private" },
      { ...day, playerId, title: "clinical", note: "private", response: "private", image: "private" }];
  } });
  assert.deepEqual(await get(run, "&offset=40"), { status: 200, body: { ok: true, items: [goal, day], more: false } });
  assert.deepEqual(calls, [{ name: "read_player_archive",
    fields: { p_user_id: actor.id, p_player_id: playerId, p_offset: 40 } }]);
});

test("archive is read-only and has no player, identity, or module overrides", async () => {
  assert.equal((await get(playerApp, "", "POST")).status, 405);
  for (const extra of ["&playerId=other", "&userId=other", "&area=idp", "&offset=0&offset=40"]) {
    assert.equal((await get(playerApp, extra)).status, 400);
  }
  for (const offset of ["-1", "1", "00", "40000000", "null"]) {
    assert.equal((await get(handler(), "&offset=" + offset)).status, 400);
  }
});

test("rejects unbound, revoked, and unrostered access, and returns no real data for demos", async () => {
  assert.equal((await get(handler({ bind: async () => ({ status: 401 }) }))).status, 401);
  assert.equal((await get(handler({ readRoster: async () => [] }))).status, 403);
  assert.equal((await get(handler({ rpc: () => null }))).status, 403);
  assert.deepEqual((await get(handler({ bind: async () => ({ actor, playerId, demo: true }) }))).body,
    { ok: true, items: [], more: false });
});

test("archive page keeps 40 records, omits the lookahead, and rejects malformed data", async () => {
  const page = await get(handler({ rpc: () => [...Array(40).fill(goal), day] }));
  assert.deepEqual(page.body, { ok: true, items: Array(40).fill(goal), more: true });
  for (const bad of [[{ ...goal, module: "clinical" }], [{ ...day, planned: -1 }], { private: true }]) {
    assert.equal((await get(handler({ rpc: () => bad }))).status, 503);
  }
});
