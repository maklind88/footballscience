import assert from "node:assert/strict";
import test from "node:test";
import idp from "../api/_lib/idp-database.js";
import { IDP_CLIP_PRINCIPLE_IDS_KEY, MAX_IDP_CLIP_PRINCIPLES, idpClipPrincipleTitles, idpClipPrinciples,
  normalizeIdpClipPrincipleIds } from "../src/modules/idp/idp-clip-principles.mjs";
import { miniGamePrinciples } from "../src/modules/video-analysis/constants/miniGamePrinciples.js";
import { IDP_CLIP_CLASSIFICATION_KEY, idpClipClassification } from "../src/modules/idp/domain/idp-clip-classification.mjs";
import { normalizeIdpClipBankItem } from "../src/modules/idp/domain/idp.models.mjs";

const itemId = "629a87bc-9a8d-4205-966e-fccaa83b6240";
const clipId = "629a87bc-9a8d-4205-966e-fccaa83b6241";
const playerId = "test-roster-player";
const updatedAt = "2026-12-01T15:30:00+00:00";
const actor = { id: "test-coach", role: "coach", organizationId: "test-club", teamId: "test-team" };
const origin = "https://idp-principles.invalid";
const key = IDP_CLIP_PRINCIPLE_IDS_KEY;
const action = "update-clip-bank-principles";

function input(changes = {}) {
  return { id: itemId, playerId, rowVersion: 3, principleIds: ["third-player", "fix-release"], ...changes };
}

async function invoke(clipBankItem, { method = "POST", requestAction = action, url = `/api/idp?action=${requestAction}` } = {}) {
  const headers = new Map();
  let payload;
  const request = { url, method,
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ action: requestAction, clipBankItem })); } };
  const response = { setHeader: (name, value) => headers.set(name.toLowerCase(), value), end: (body) => { payload = JSON.parse(body); } };
  await idp.handleIdpRequest(request, response, actor);
  return { status: response.statusCode, payload, headers };
}

function database(t, { row = {}, race = false, failAudit = false } = {}) {
  for (const [name, value] of Object.entries({ SUPABASE_URL: origin, SUPABASE_SECRET_KEY: "synthetic-service-key" })) {
    const before = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (before === undefined) delete process.env[name]; else process.env[name] = before;
    });
  }
  const current = {
    id: itemId, clip_instance_id: clipId, player_id: playerId, row_version: 3, status: "Linked To Focus",
    organization_id: actor.organizationId, team_id: actor.teamId, source_module: "video-analysis", deleted_at: null,
    linked_focus_id: "keep-focus", metadata: { coach_private: { note: "Keep this" }, [key]: ["counterpress-five-seconds"] },
    ...row,
  };
  const writes = [];
  const audit = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const request = new URL(url);
    assert.equal(request.origin, origin);
    if (request.pathname === "/rest/v1/idp_audit_events" && options.method === "POST") {
      audit.push(JSON.parse(options.body));
      if (failAudit) throw new Error("audit storage is temporarily offline");
      return Response.json([{}]);
    }
    const query = request.searchParams;
    assert.match(request.pathname, /^\/rest\/v1\/idp_/);
    assert.equal(query.get("organization_id"), `eq.${actor.organizationId}`);
    assert.equal(query.get("team_id"), `eq.${actor.teamId}`);
    assert.equal(query.get("player_id"), `eq.${playerId}`);
    if (request.pathname === "/rest/v1/idp_clip_bank_items" && query.has("id")) {
      assert.equal(query.get("id"), `eq.${itemId}`);
      assert.equal(query.get("deleted_at"), "is.null");
      assert.equal(query.get("status"), "not.in.(Archived,Hidden)");
      if (options.method === "GET") return Response.json([current]);
      assert.equal(options.method, "PATCH");
      assert.equal(query.get("row_version"), `eq.${current.row_version}`);
      const patch = JSON.parse(options.body);
      assert.deepEqual(Object.keys(patch).sort(), ["metadata", "updated_by"]);
      writes.push(patch);
      if (race) return Response.json([]);
      Object.assign(current, patch, { updated_at: updatedAt, row_version: current.row_version + 1 });
      return Response.json([current]);
    }
    assert.equal(options.method, "GET");
    return Response.json([{ updated_at: updatedAt, created_at: updatedAt }]);
  });
  return { current, writes, audit };
}

test("principle choices and labels use FS Player's established IDs", () => {
  assert.equal(idpClipPrinciples, miniGamePrinciples);
  assert.deepEqual(normalizeIdpClipPrincipleIds(["third-player", "third-player", "fix-release"]), ["third-player", "fix-release"]);
  assert.deepEqual(idpClipPrincipleTitles(["fix-release", "third-player"]), ["Fix & Release", "Third Player"]);
  assert.deepEqual(idpClipPrincipleTitles(["Third Player"]), []);
  assert.deepEqual(normalizeIdpClipPrincipleIds([]), []);
});

test("updates the exact IDP clip without changing its focus, status, source, or other metadata", async (t) => {
  const { current, writes, audit } = database(t);
  const saved = await invoke(input({ principleIds: ["fix-release", "third-player", "fix-release"] }));
  assert.equal(saved.status, 200);
  assert.equal(saved.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(saved.payload.clipBankItem, current);
  assert.equal(current.row_version, 4);
  assert.equal(current.linked_focus_id, "keep-focus");
  assert.equal(current.clip_instance_id, clipId);
  assert.equal(current.status, "Linked To Focus");
  assert.deepEqual(current.metadata, { coach_private: { note: "Keep this" }, [key]: ["fix-release", "third-player"] });
  assert.deepEqual(writes, [{ metadata: current.metadata, updated_by: actor.id }]);
  assert.equal(audit[0].player_id, playerId);
  assert.deepEqual(audit[0].changed_fields, [`metadata.${key}`]);
  assert.equal(audit[0].action, "clip_bank.principles_updated");
  assert.equal(saved.payload.sync.playerId, playerId);
  assert.equal(saved.payload.sync.revision, updatedAt);

  const cleared = await invoke(input({ rowVersion: current.row_version, principleIds: [] }));
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.payload.clipBankItem.metadata, { coach_private: { note: "Keep this" }, [key]: [] });
});

test("rejects invalid body, IDs, count and methods before attempting a database change", async (t) => {
  t.mock.method(globalThis, "fetch", async () => assert.fail("Invalid requests do not access the database."));
  for (const principleIds of [null, "third-player", ["Third Player"], [1], ["unrecognized"], Array(MAX_IDP_CLIP_PRINCIPLES + 1).fill("third-player")]) {
    assert.equal((await invoke(input({ principleIds }))).status, 400);
  }
  for (const changes of [{ bad: "field" }, { id: "broken" }, { playerId: "  wrong player" }, { rowVersion: "3" }, { rowVersion: 0 }]) {
    assert.equal((await invoke(input(changes))).status, 400);
  }
  assert.equal((await invoke(input(), { method: "PUT" })).status, 405);
  assert.equal((await invoke(input(), { method: "GET" })).status, 405);
});

test("declines another player's row, another scope, and inactive items", async (t) => {
  for (const row of [{ player_id: "different-player" }, { team_id: "different-team" }, { organization_id: "different-scope" },
    { status: "Hidden" }, { status: "Archived" }, { deleted_at: updatedAt }]) {
    await t.test(JSON.stringify(row), async (caseTest) => {
      const { writes } = database(caseTest, { row });
      assert.equal((await invoke(input())).status, 404);
      assert.deepEqual(writes, []);
    });
  }
});

test("rejects stale metadata and a racing editor without issuing sync or audit for a missed update", async (t) => {
  await t.test("initial read already changed", async (caseTest) => {
    const { writes, audit } = database(caseTest, { row: { row_version: 4 } });
    assert.equal((await invoke(input())).status, 409);
    assert.deepEqual(writes, []);
    assert.deepEqual(audit, []);
  });
  await t.test("database comparison lost", async (caseTest) => {
    const { current, writes, audit } = database(caseTest, { race: true });
    assert.equal((await invoke(input())).status, 409);
    assert.equal(writes.length, 1);
    assert.deepEqual(current.metadata[key], ["counterpress-five-seconds"]);
    assert.deepEqual(audit, []);
  });
  await t.test("incompatible historical metadata", async (caseTest) => {
    const { writes } = database(caseTest, { row: { metadata: ["unknown history"] } });
    assert.equal((await invoke(input())).status, 409);
    assert.deepEqual(writes, []);
  });
});

test("reports the saved row when a secondary audit request fails", async (t) => {
  const { current } = database(t, { failAudit: true });
  const result = await invoke(input());
  assert.equal(result.status, 200);
  assert.deepEqual(result.payload.clipBankItem, current);
  assert.equal(current.row_version, 4);
});

test("clip tags allow an explicit clear and preserve independently saved principles, source and focus links", async (t) => {
  const { current, audit } = database(t);
  const requestAction = "update-clip-bank-classification";
  const edit = (classification, rowVersion = current.row_version) =>
    invoke({ id: itemId, playerId, rowVersion, classification }, { requestAction });
  assert.equal((await edit({ phase: "Out of Possession", subPhase: "Build Up" })).status, 400);
  assert.equal((await edit({ startMs: 1000 })).status, 400);
  const first = await edit({ phase: "In Possession", subPhase: "Build Up", outcome: "Development" });
  assert.equal(first.status, 200);
  assert.equal((await edit({ subPhase: "" }, 3)).status, 409);
  const cleared = await edit({ subPhase: "" });
  assert.equal(cleared.status, 200);
  assert.equal(current.clip_instance_id, clipId);
  assert.equal(current.linked_focus_id, "keep-focus");
  assert.deepEqual(current.metadata, {
    coach_private: { note: "Keep this" },
    [key]: ["counterpress-five-seconds"],
    [IDP_CLIP_CLASSIFICATION_KEY]: { phase: "In Possession", subPhase: "", outcome: "Development" },
  });
  const reopened = normalizeIdpClipBankItem({ ...current, phase: "In Possession", sub_phase: "Creating Phase", outcome: "Positive" });
  assert.deepEqual(idpClipClassification(reopened), { phase: "In Possession", subPhase: "", outcome: "Development" });
  assert.equal(audit.at(-1).action, "clip_bank.classification_updated");
  assert.deepEqual(audit.at(-1).changed_fields, [`metadata.${IDP_CLIP_CLASSIFICATION_KEY}`]);
});
