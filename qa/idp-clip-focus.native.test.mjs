import assert from "node:assert/strict";
import test from "node:test";
import idp from "../api/_lib/idp-database.js";

const actor = { id: "coach", role: "coach", organizationId: "org", teamId: "squad" };
const id = "629a87bc-9a8d-4205-966e-fccaa83b6240";
const focusId = "829a87bc-9a8d-4205-966e-fccaa83b6241";
const input = { id, playerId: "player-one", focusId, status: "Linked To Focus", rowVersion: 4 };

test("Linking is scoped and versioned, preserves metadata and never publishes", async (t) => {
  const origin = "https://test-clips.invalid";
  for (const [key, value] of Object.entries({ SUPABASE_URL: origin, SUPABASE_SECRET_KEY: "fake" })) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (before === undefined) delete process.env[key];
      else process.env[key] = before;
    });
  }
  let focus = { id: focusId, player_id: input.playerId, status: "Active" };
  const writes = [];
  let stale = false;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { pathname, searchParams: params } = new URL(url);
    if (options.method === "POST" && pathname.endsWith("idp_audit_events")) return Response.json([{}]);
    if (params.has("id")) {
      assert.equal(params.get("organization_id"), "eq.org");
      assert.equal(params.get("team_id"), "eq.squad");
      assert.equal(params.get("player_id"), "eq.player-one");
      assert.equal(params.get("deleted_at"), "is.null");
      if (pathname.endsWith("idp_focuses")) {
        assert.equal(params.get("id"), "eq." + focusId);
        return Response.json([focus]);
      }
    }
    if (options.method === "PATCH") {
      assert.equal(pathname, "/rest/v1/idp_clip_bank_items");
      assert.equal(params.get("id"), "eq." + id);
      assert.equal(params.get("row_version"), "eq.4");
      assert.equal(params.get("status"), 'in.(New,Reviewed,"Linked To Focus")');
      const patch = JSON.parse(options.body);
      writes.push(patch);
      return Response.json(stale ? [] : [{ id, ...patch, player_id: input.playerId, row_version: 5 }]);
    }
    assert.equal(options.method, "GET");
    return Response.json([]);
  });
  assert.equal((await idp.reviewClipBank({ ...input, rowVersion: undefined }, actor)).status, 400);
  assert.equal((await idp.reviewClipBank(input, actor)).ok, true);
  assert.equal(writes[0].linked_focus_id, focusId);
  assert.equal(writes[0].metadata, undefined);
  focus.status = "Completed";
  assert.equal((await idp.reviewClipBank(input, actor)).status, 409);
  focus = { ...focus, status: "Active", player_id: "other-player" };
  assert.equal((await idp.reviewClipBank(input, actor)).status, 409);
  assert.equal(writes.length, 1);
  const remove = { ...input, focusId: "", status: "Reviewed" };
  assert.equal((await idp.reviewClipBank(remove, actor)).ok, true);
  assert.equal(writes[1].linked_focus_id, null);
  stale = true;
  assert.equal((await idp.reviewClipBank(remove, actor)).status, 409);
});
