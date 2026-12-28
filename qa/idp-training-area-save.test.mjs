import test from "node:test";
import assert from "node:assert/strict";
import idp from "../api/_lib/idp-database.js";
import { normalizeBoardState } from "../src/modules/idp/domain/idp-board-state.mjs";
import { createIdpStore } from "../src/modules/idp/idp-state.mjs";
import { normalizePlayerPayload } from "../src/modules/idp/idp-player-payloads.mjs";
import { buildIdpPlayerBoardBlock, idpPlayerBoardHelpers, normalizeIdpPlayerBoardState } from "../src/modules/idp/idp-player-board-helpers.mjs";
import { addFrame, exerciseSavePayload, getCurrentBlock, persistBlockToDetail } from "../src/modules/idp/idp-board-session.mjs";
import { persistIdpPlayerBoardDraft } from "../src/modules/idp/idp-player-board-runtime.mjs";

const actor = { id: "coach", role: "coach", organizationId: "org", teamId: "squad" };
const playerId = "player-one";
const area = { x: 12.5, y: 20 };
const id = "09f0b819-9236-4443-a70c-987654321111";

function mockDatabase(t) {
  const origin = "https://board-test.invalid";
  for (const [key, value] of Object.entries({ SUPABASE_URL: origin, SUPABASE_SECRET_KEY: "test-only" })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const saved = {};
  t.mock.method(globalThis, "fetch", async (url, { method, body }) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, origin);
    const table = endpoint.pathname.split("/").at(-1);
    if (table === "idp_profiles") return Response.json([{ id: "profile", player_id: playerId, status: "active" }]);
    if (table === "idp_audit_events" && method === "POST") return Response.json([{}]);
    if (table === "idp_development_interventions") {
      if (method === "PATCH") assert.equal(endpoint.searchParams.get("row_version"), "eq." + saved.row_version);
      if (method !== "GET") Object.assign(saved, JSON.parse(body), { id, row_version: (saved.row_version || 0) + 1 });
      return Response.json([saved]);
    }
    assert.equal(method, "GET");
    return Response.json([]);
  });
  return saved;
}

async function readPlayer() {
  let data;
  const res = { setHeader() {}, end(body) { data = JSON.parse(body); } };
  await idp.handleIdpRequest({ method: "GET", url: "/api/idp?action=player&playerId=" + playerId }, res, actor);
  assert.equal(res.statusCode, 200);
  return data;
}

test("measured player copies keep their area across frame edits, save, reload and legacy drawing updates", async t => {
  const saved = mockDatabase(t);
  const playerDetail = { profile: { playerId }, interventions: [] };
  const runtime = { context: { canEdit: () => true }, store: createIdpStore({ playerDetail }) };
  const boardState = { trainingArea: { ...area, extra: "not a dimension" }, tacticalPitchMode: "full-wide",
    tacticalElements: [{ id: "cone", type: "cone", x: 100 / 3, y: 70 }] };
  const block = buildIdpPlayerBoardBlock(playerDetail, { intervention: { title: "Receive", boardState } });
  assert.deepEqual(block.trainingArea, area);
  persistBlockToDetail(runtime, block);
  addFrame(runtime);
  const draft = persistIdpPlayerBoardDraft(runtime);
  assert.deepEqual(draft.boardState.trainingArea, area);
  const created = await idp.createDevelopmentIntervention(draft, actor);
  assert.ok(created.ok, created.reason);
  assert.deepEqual(saved.board_state.trainingArea, area);
  const reload = { store: createIdpStore({ playerDetail: normalizePlayerPayload(await readPlayer()) }) };
  const reopened = getCurrentBlock(reload);
  assert.deepEqual(idpPlayerBoardHelpers.getTacticalPitchDimensionsForBlock(reopened), area);
  assert.equal(reopened.tacticalFrames.length, 2);
  assert.equal(reopened.tacticalElements[0].x, 100 / 3);
  reopened.title = "Receive & play";
  const patch = () => exerciseSavePayload(reload, persistIdpPlayerBoardDraft(reload));
  assert.equal(Object.hasOwn(patch(), "boardState"), false);
  getCurrentBlock(reload).tacticalElements[0].x = 60;
  const edited = patch();
  assert.deepEqual(edited.boardState.trainingArea, area);
  assert.ok((await idp.updateDevelopmentIntervention(edited, actor)).ok);
  assert.equal(saved.board_state.tacticalElements[0].x, 60);
  delete edited.boardState.trainingArea;
  assert.ok((await idp.updateDevelopmentIntervention({ ...edited, rowVersion: 2 }, actor)).ok);
  assert.deepEqual(saved.board_state.trainingArea, area);
  assert.equal(buildIdpPlayerBoardBlock(reload.store.getState().playerDetail, { forceDraft: true }).trainingArea, undefined);
});

test("only finite metre spans cross the API and editor boundaries, without changing older boards", async t => {
  const saved = mockDatabase(t);
  for (const trainingArea of [undefined, null, [], { x: "8", y: 12 }, { x: 8, y: 0 }, { x: 151, y: 20 }, { x: 12, y: Infinity }]) {
    const boardState = { trainingArea, tacticalPitchMode: "goalkeeper" };
    for (const normalize of [normalizeBoardState, normalizeIdpPlayerBoardState]) {
      assert.equal(Object.hasOwn(normalize(boardState), "trainingArea"), false);
    }
    assert.ok((await idp.createDevelopmentIntervention({ playerId, title: "Catch", boardState }, actor)).ok);
    assert.equal(Object.hasOwn(saved.board_state, "trainingArea"), false);
    assert.equal(saved.board_state.tacticalPitchMode, "goalkeeper");
  }
  const dirty = { ...area, privateNote: "do not copy" };
  assert.ok((await idp.createDevelopmentIntervention({ playerId, title: "Catch", boardState: { trainingArea: dirty } }, actor)).ok);
  assert.deepEqual(saved.board_state.trainingArea, area);
  saved.board_state.trainingArea = dirty;
  assert.deepEqual((await readPlayer()).interventions[0].board_state.trainingArea, area);
  saved.board_state.trainingArea = { x: 0, y: 9 };
  assert.equal(Object.hasOwn((await readPlayer()).interventions[0].board_state, "trainingArea"), false);
});
