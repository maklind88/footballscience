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
  assert.throws(() => portable.normalizePortableReservation({ ...value, shareMode: undefined }, staff), { status: 400 });
  assert.throws(() => portable.normalizePortableReservation(individual, { ...staff, teamId: "other-team" }), { status: 403 });

  const maxTargets = Array.from({ length: MAX_UNIT_CLIP_RECIPIENTS }, (_, index) => target(`player-${index}`));
  assert.equal(portable.normalizePortableReservation({ ...value, shareTargets: maxTargets }, staff).targets.length, MAX_UNIT_CLIP_RECIPIENTS);
  for (const shareTargets of [
    [target(players[0])],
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

test("unit sharing checks every selected player against one scoped clip tag read and the active roster", async () => {
  const input = portable.normalizePortableReservation(reservation(), staff);
  const checks = [];
  const tagRows = [...players, players[0], "tagged-but-not-selected"].map((player_id) => ({ player_id }));
  const check = (tags, roster) => governance.validatePlayerClipRecipients(input, staff, {
    readScope: async () => ({ ok: true }),
    resolveTeam: async () => ({ actor: { role: "coach" } }),
    readRoster: async () => roster.map((id) => ({ id })),
    readRows: async (table, params) => {
      checks.push({ table, params });
      return { ok: true, payload: tags };
    },
  });

  assert.deepEqual(await check(tagRows, [...players, "tagged-but-not-selected"]), { ok: true });
  assert.equal(checks.length, 1);
  assert.equal(checks[0].table, "video_clip_players");
  assert.equal(checks[0].params.get("organization_id"), "eq.club-ncc");
  assert.equal(checks[0].params.get("team_id"), "eq.team-ncc-first");
  assert.equal(checks[0].params.get("clip_instance_id"), `eq.${clipId}`);
  assert.equal(checks[0].params.get("archived_at"), "is.null");
  assert.equal(checks[0].params.get("player_id"), `in.(${players.map((id) => JSON.stringify(id)).join(",")})`);
  assert.equal((await check(tagRows.filter(({ player_id }) => player_id !== players[1]), players)).status, 400);
  assert.equal((await check(tagRows, [players[0], "tagged-but-not-selected"])).status, 400);
});

test("Player App shows a unit clip to each explicit recipient and withholds it from another roster player", async () => {
  const manifest = portable.normalizePortableReservation(reservation(), staff).manifest;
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
    assert.deepEqual(result.videos.map(({ id }) => id), players.includes(playerId) ? [assetId] : []);
  }
});
