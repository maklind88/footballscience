import assert from "node:assert/strict";
import test from "node:test";
import archive from "../api/_lib/video-analysis-player-archive.js";
import { renderMediaProductionPanel } from "../src/modules/video-analysis/components/MediaProductionPanel.js";
import { createPortableMediaController } from "../src/modules/video-analysis/controllers/portableMediaController.js";

const actor = { id: "53d19f8a-912e-435a-9f2c-89e57cecf0c2", clubId: "club-ncc", teamId: "team-ncc-first" };
const assetId = "aac95b66-8696-474f-bdb9-8b0f66c3c10e";
const asset = { owner: true, ownerId: actor.id, id: assetId, status: "ready", visibility: "targets",
  manifest: { delivery: "player-clip" }, publishedAt: "2026-12-05T00:00:00Z", clipId: "fixture" };
const recipients = ["first", "second", "withdrawn", "different-team", "inactive"];
const roster = async () => recipients.slice(0, 4).map(id => ({ id, name: "<" + id + ">" }));
const accessRoster = async (_, { readRoster }) => {
  await readRoster();
  return { ok: true, canWrite: true };
};
const targets = new Map([[assetId, recipients.map(target_id => ({
  asset_id: assetId, organization_id: actor.clubId, team_id: target_id === "different-team" ? "other" : actor.teamId,
  target_id, target_type: "player", status: target_id === "withdrawn" ? "archived" : "active", access_level: "view",
  player_archived_at: target_id === "second" ? "2026-12-06T00:00:00Z" : null,
}))]]);

test("only the publisher sees individual archive actions for matching player grants", async () => {
  const rows = [{ ...asset }, { ...asset, owner: false }, { ...asset, ownerId: "other" },
    { ...asset, manifest: {} }, { ...asset, status: "revoked" }];
  await archive.attachPlayerArchiveControls(rows, targets, actor, async () => ({ ok: false }), roster);
  assert.ok(rows.every(row => !row.playerArchives));
  await archive.attachPlayerArchiveControls(rows, targets, actor, accessRoster, roster);
  assert.deepEqual(rows[0].playerArchives, [
    { recipientId: "first", name: "<first>", archived: false },
    { recipientId: "second", name: "<second>", archived: true },
  ]);
  assert.ok(rows.slice(1).every(row => !row.playerArchives));
  const html = renderMediaProductionPanel({ mediaProduction: { panelOpen: true, panel: "share", portable: { assets: rows } } });
  assert.match(html, /Move to player archive for &lt;first&gt;/);
  assert.match(html, /Restore to Video for &lt;second&gt;/);
  assert.doesNotMatch(html, /<first>|withdrawn|different-team|inactive/);
});

test("archive accepts only an exact owned delivery, one current player, and an explicit action", async () => {
  const calls = [];
  const access = async () => ({ ok: true, canWrite: true, rosterIds: new Set(["first"]) });
  const rpc = async (...args) => { calls.push(args); return true; };
  const run = (changes = {}, options = {}) => archive.setPlayerVideoArchive(
    { assetId, recipientId: "first", archived: true, ...changes }, actor, { access, rpc, ...options });
  assert.equal((await run({ recipientId: "other" })).status, 403);
  assert.equal((await run({}, { access: async () => ({ ok: false, status: 403 }) })).status, 403);
  for (const bad of [{ actorId: actor.id }, { archived: "false" }, { recipientId: ["first"] }, { assetId: [assetId] }]) {
    assert.equal((await run(bad)).status, 400);
  }
  assert.equal((await run({}, { rpc: async () => false })).status, 409);
  assert.deepEqual(calls, []);
  for (const archived of [true, false]) {
    assert.equal((await run({ archived })).payload.archived, archived);
    assert.deepEqual(calls.pop(), ["set_player_video_archive", { p_actor_id: actor.id, p_asset_id: assetId,
      p_player_id: "first", p_archived: archived }]);
  }
});

test("archiving in a shared delivery leaves every other recipient and playback untouched", async () => {
  const assets = [{ ...asset }];
  await archive.attachPlayerArchiveControls(assets, targets, actor, accessRoster, roster);
  let state = { mediaProduction: { portable: { assets, playback: { active: true } } } };
  const calls = [];
  const controller = createPortableMediaController({ getState: () => state, updateState: fn => { state = fn(state); },
    repository: { setPlayerVideoArchive: async (...args) => { calls.push(args); return { archived: args[2] }; } } });
  for (const action of ["archive", "restore"]) {
    const button = { nodeType: 1, dataset: { videoAnalysisPortableAction: action, videoAnalysisPortableAsset: assetId,
      playerRecipient: "first" }, closest: () => button };
    controller.handleClick({ target: button });
    controller.handleClick({ target: button });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls.splice(0), [[assetId, "first", action === "archive"]]);
    assert.deepEqual(state.mediaProduction.portable.assets[0].playerArchives.map(x => x.archived), [action === "archive", true]);
    assert.equal(state.mediaProduction.portable.playback.active, true);
  }
});
