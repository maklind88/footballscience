import assert from "node:assert/strict";
import test from "node:test";
import portable from "../api/_lib/video-analysis-portable-contracts.js";
import governance from "../api/_lib/video-analysis-portable-governance.js";
import video from "../apps/player/server/video.cjs";

const asId = (last) => `829a87bc-9a8d-4205-966e-fccaa83b624${last}`;
const [actorId, clipId, exportId, matchId, videoId, sourceId, assetId] = "0123456".split("").map(asId);
const { PLAYER_CLIP_SCOPE, MAX_UNIT_CLIP_RECIPIENTS } = portable;
const staff = { id: actorId, role: "coach", status: "active", clubId: "club-ncc", teamId: "team-ncc-first" };
const players = ["roster-first", 'roster second, "wide" \\ player'];
const target = (targetId) => ({ targetType: "player", targetId, accessLevel: "view" });
const reservation = () => ({
  delivery: "player-clip", shareMode: "unit", clipId, exportManifestId: exportId, matchId,
  fileName: "unit-clip.mp4", sizeBytes: 825_000, sha256: "f".repeat(64), sourceManifestSha256: "b".repeat(64),
  manifest: { title: "Unit clip", range: { startMs: 2000, endMs: 27_000 }, source: { matchId, videoId, sourceId } },
  shareTargets: players.map(target),
});

test("unit sharing requires explicit mode and a bounded set of distinct view-only players", () => {
  const value = reservation();
  const unit = portable.normalizePortableReservation(value, staff);
  assert.deepEqual(unit.targets, players.map(target));
  assert.equal(unit.manifest.delivery, "player-clip");
  assert.equal(unit.manifest.shareMode, "unit");
  assert.equal(unit.visibility, "targets");
  assert.ok(!JSON.stringify(unit.manifest).includes(players[0]));

  const individual = { ...value, shareMode: undefined, shareTargets: [target(players[0])] };
  assert.equal(portable.normalizePortableReservation(individual, staff).manifest.shareMode, undefined);
  const singleSquad = portable.normalizePortableReservation({ ...value, shareTargets: individual.shareTargets }, staff);
  assert.equal(singleSquad.manifest.shareMode, "unit");
  assert.deepEqual(singleSquad.targets, [target(players[0])]);
  assert.throws(() => portable.normalizePortableReservation({ ...value, shareMode: undefined }, staff), { status: 400 });
  assert.throws(() => portable.normalizePortableReservation(individual, { ...staff, teamId: "other-team" }), { status: 403 });

  assert.equal(MAX_UNIT_CLIP_RECIPIENTS, 28);
  const maxTargets = Array.from({ length: MAX_UNIT_CLIP_RECIPIENTS }, (_, index) => target(`player-${index}`));
  assert.equal(portable.normalizePortableReservation({ ...value, shareTargets: maxTargets }, staff).targets.length, MAX_UNIT_CLIP_RECIPIENTS);
  for (const shareTargets of [
    [],
    [target(players[0]), target(players[0])],
    [target(players[0]), target(players[1]), target(players[0])],
    [target(players[0]), { targetType: "team", targetId: staff.teamId, accessLevel: "view" }],
    [target(players[0]), { ...target(players[1]), accessLevel: "download" }],
    [target(players[0]), { ...target(players[1]), accessLevel: "unknown" }],
    [target(players[0]), target(players[1]), null],
    [...maxTargets, target("extra-player")],
  ]) {
    assert.throws(() => portable.normalizePortableReservation({ ...value, shareTargets }, staff), { status: 400 });
  }
});

test("unit sharing allows explicitly selected squad players without clip tags", async () => {
  const input = portable.normalizePortableReservation(reservation(), staff);
  const access = {
    readScope: async () => ({ ok: true }),
    resolveTeam: async () => ({ actor: { role: "coach" } }),
    readRoster: async () => [...players, "active-but-unselected"].map((id) => ({ id })),
    readRows: async () => assert.fail("Unit recipient eligibility does not depend on player clip tags"),
  };
  assert.deepEqual(await governance.validatePlayerClipRecipients(input, staff, access), { ok: true });
  const single = { ...input, targets: [input.targets[0]] };
  assert.deepEqual(await governance.validatePlayerClipRecipients(single, staff, access), { ok: true });
  assert.equal((await governance.validatePlayerClipRecipients(single, staff, {
    ...access, readRoster: async () => [{ id: players[1] }],
  })).status, 400);
  assert.equal((await governance.validatePlayerClipRecipients(input, staff, {
    ...access, readRoster: async () => [{ id: players[0] }, { id: "active-but-unselected" }],
  })).status, 400);
  assert.equal((await governance.validatePlayerClipRecipients(input, staff, {
    ...access, resolveTeam: async () => null,
  })).status, 403);
  assert.equal((await governance.validatePlayerClipRecipients(input, staff, {
    ...access, resolveTeam: async () => ({ actor: { role: "player" } }),
  })).status, 403);
});

test("untagged unit recipients still require an eligible same-team match, clip and publisher-owned render", async () => {
  const input = portable.normalizePortableReservation(reservation(), staff);
  const records = {
    video_matches: { id: matchId },
    video_videos: { id: videoId, match_id: matchId },
    video_sources: { id: sourceId, match_id: matchId, video_id: videoId },
    video_clip_instances: { id: clipId, match_id: matchId, video_id: videoId, start_ms: 2_000, end_ms: 27_000, status: "active" },
    video_export_manifests: { id: exportId, match_id: matchId, source_id: sourceId, clip_id: clipId, video_id: videoId,
      start_ms: 2_000, end_ms: 27_000, output_sha256: input.sha256, manifest_sha256: input.sourceManifestSha256,
      rendered_by: actorId, output_size_bytes: input.sizeBytes, status: "completed" },
  };
  const check = (overrides = {}) => governance.validateReservationReferences(input, staff, {
    readScope: async () => ({ ok: true }),
    resolveTeam: async () => ({ actor: { role: "coach" } }),
    readRoster: async () => players.map((id) => ({ id })),
    readRows: async (table, params) => {
      assert.notEqual(table, "video_clip_players");
      assert.equal(params.get("organization_id"), "eq.club-ncc");
      assert.equal(params.get("team_id"), "eq.team-ncc-first");
      const record = { ...records[table], ...overrides[table] };
      assert.equal(params.get("id"), `eq.${record.id}`);
      return { ok: true, payload: [record] };
    },
  });
  assert.deepEqual(await check(), { ok: true });
  assert.equal((await check({ video_clip_instances: { status: "archived" } })).status, 400);
  assert.equal((await check({ video_clip_instances: { match_id: asId("7") } })).status, 400);
  assert.equal((await check({ video_export_manifests: { rendered_by: asId("7") } })).status, 400);
});

test("Player App shows a unit clip to each explicit recipient and withholds it from another roster player", async () => {
  const coachMessage = "Shift together.\nKeep the far side compact.";
  const manifest = portable.normalizePortableReservation({ ...reservation(), coachMessage }, staff).manifest;
  const scope = { organization_id: PLAYER_CLIP_SCOPE.organizationId, team_id: PLAYER_CLIP_SCOPE.teamId };
  const other = "other-active-player";
  for (const playerId of [...players, other]) {
    const handler = video.createVideoHandler({
      config: () => ({ url: "https://example.invalid" }),
      bind: async () => ({ actor: { id: actorId, playerOnly: true }, playerId }),
      readRoster: async () => [...players, other].map((id) => ({ id })),
      queryRows: async (table, params) => {
        assert.equal(table, "video_portable_media_assets");
        assert.equal(params.get("recipient.target_id"), `eq.${playerId}`);
        return { ok: true, payload: [{
          ...scope, id: assetId, clip_id: clipId, export_manifest_id: exportId,
          title: "Unit clip", published_at: "2026-12-01T15:30:00.000Z", status: "ready", visibility: "targets",
          manifest, recipient: players.map((target_id) => ({
            ...scope, asset_id: assetId, target_type: "player", target_id, status: "active", access_level: "view",
          })),
        }] };
      },
    });
    let result;
    const response = { setHeader() {}, end(body) { result = JSON.parse(body); } };
    await handler({ method: "GET", url: "/api/player-app?operation=videos" }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(result.videos, players.includes(playerId)
      ? [{ id: assetId, title: "Unit clip", sharedAt: "2026-12-01T15:30:00.000Z", durationSeconds: 25, coachMessage }]
      : []);
  }
});
