import assert from "node:assert/strict";
import test from "node:test";
import video from "../apps/player/server/video.cjs";

const uuid = (suffix) => `829a87bc-9a8d-4205-966e-fccaa83b624${suffix}`;
const scope = { organization_id: "club-ncc", team_id: "team-ncc-first" };
const playerId = "roster-player";
const teammate = "roster-teammate";
const sharedAt = "2026-12-01T15:30:00.000Z";
const asset = (id, clipId, recipients = [playerId]) => ({
  ...scope,
  id,
  clip_id: clipId,
  export_manifest_id: uuid("a"),
  status: "ready",
  visibility: "targets",
  title: "Training clip",
  published_at: sharedAt,
  manifest: { delivery: "player-clip", shareMode: "unit", range: { startMs: 1000, endMs: 26000 } },
  recipient: recipients.map((target_id) => ({
    ...scope, asset_id: id, target_id, target_type: "player", status: "active", access_level: "view",
  })),
});
const link = (clipId, principleIds, overrides = {}) => ({
  ...scope, clip_instance_id: clipId, player_id: playerId, status: "Reviewed", deleted_at: null,
  principle_ids: principleIds, ...overrides,
});

async function listVideos(queryRows, recipientId = playerId) {
  const handler = video.createVideoHandler({
    config: () => ({ url: "https://example.invalid" }),
    bind: async () => ({ actor: { id: uuid("c"), playerOnly: true }, playerId: recipientId }),
    readRoster: async () => [{ id: playerId }, { id: teammate }],
    queryRows,
  });
  let body;
  const res = { setHeader() {}, end(value) { body = JSON.parse(value); } };
  await handler({ method: "GET", url: "/api/player-app?operation=videos" }, res);
  assert.equal(res.statusCode, 200);
  return body.videos;
}

test("Player App resolves exact Unit recipients' saved principles in one scoped lookup", async () => {
  const requests = [];
  const first = uuid("1");
  const second = uuid("2");
  const unshared = uuid("3");
  const rows = [
    asset(uuid("4"), first, [playerId, teammate]), asset(uuid("5"), first, [playerId, teammate]),
    asset(uuid("6"), second, [playerId, teammate]), asset(uuid("7"), unshared, ["other"]),
  ];
  const clips = [
    link(first, ["ft3-find-the-third", "change-corridor", "ft3-find-the-third"]),
    link(first, ["early-crosses"], { player_id: teammate }),
    link(first, ["early-crosses"], { organization_id: "outside" }),
    link(first, ["early-crosses"], { team_id: "outside" }),
    link(second, ["early-crosses"], { status: "Archived" }),
    link(second, ["early-crosses"], { status: "Hidden", player_id: teammate }),
    link(second, ["early-crosses"], { deleted_at: sharedAt }),
    link(unshared, ["early-crosses"]),
  ];
  const readRows = async (table, params) => {
    requests.push({ table, params });
    return { ok: true, payload: table === "video_portable_media_assets" ? rows : clips };
  };
  const videos = await listVideos(readRows);
  assert.deepEqual(requests.map(({ table }) => table), ["video_portable_media_assets", "idp_clip_bank_items"]);
  const query = requests[1].params;
  assert.equal(query.get("organization_id"), "eq.club-ncc");
  assert.equal(query.get("team_id"), "eq.team-ncc-first");
  assert.equal(query.get("player_id"), `eq.${playerId}`);
  assert.equal(query.get("clip_instance_id"), `in.(${first},${second})`);
  assert.equal(query.get("deleted_at"), "is.null");
  assert.equal(query.get("limit"), "2");
  assert.match(query.get("select"), /principle_ids:metadata->idp_clip_principle_ids/);
  assert.deepEqual(videos.map(({ id, principles }) => ({ id, principles })), [
    { id: uuid("4"), principles: ["FT3 (Find the Third)", "Change corridor"] },
    { id: uuid("5"), principles: ["FT3 (Find the Third)", "Change corridor"] },
    { id: uuid("6"), principles: undefined },
  ]);
  const teammateVideos = await listVideos(readRows, teammate);
  assert.equal(requests[3].params.get("player_id"), `eq.${teammate}`);
  assert.deepEqual(teammateVideos.map(({ principles }) => principles), [["Early crosses"], ["Early crosses"], undefined]);
});

test("Player App still lists authorized videos when principle rows are empty, unsupported, or unavailable", async () => {
  const clipId = uuid("1");
  const shared = asset(uuid("3"), clipId);
  for (const readClipBank of [
    () => ({ ok: true, payload: [] }),
    () => ({ ok: true, payload: [link(clipId, [])] }),
    () => ({ ok: true, payload: [link(clipId, ["unknown-id"])] }),
    () => ({ ok: false, status: 503 }),
    () => { throw Error("Clip Bank read unavailable"); },
  ]) {
    const videos = await listVideos(async (table) => table === "video_portable_media_assets"
      ? { ok: true, payload: [shared] } : readClipBank());
    assert.deepEqual(videos, [{ id: shared.id, title: "Training clip", sharedAt, durationSeconds: 25 }]);
  }
  const calls = [];
  const empty = await listVideos(async (table) => { calls.push(table); return { ok: true, payload: [] }; });
  assert.deepEqual(calls, ["video_portable_media_assets"]);
  assert.deepEqual(empty, []);
});
