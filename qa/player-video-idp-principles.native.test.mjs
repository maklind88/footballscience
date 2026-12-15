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

async function listVideos(queryRows, recipientId = playerId, rpc = async () => null) {
  const handler = video.createVideoHandler({
    config: () => ({ url: "https://example.invalid" }),
    bind: async () => ({ actor: { id: uuid("c"), playerOnly: true }, playerId: recipientId }),
    readRoster: async () => [{ id: playerId }, { id: teammate }],
    queryRows, rpc,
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

test("video focus IDs come only from the recipient's visible published focus cards", async () => {
  const first = uuid("1");
  const second = uuid("2");
  const hidden = uuid("3");
  const sharedFocus = uuid("e");
  const privateFocus = uuid("f");
  const rows = [asset(uuid("4"), first), asset(uuid("5"), second), asset(uuid("6"), hidden)];
  const bank = [
    link(first, ["early-crosses"], { linked_focus_id: sharedFocus }),
    link(second, [], { linked_focus_id: sharedFocus }),
    link(hidden, ["change-corridor"], { linked_focus_id: privateFocus }),
  ];
  const reads = [];
  const calls = [];
  const videos = await listVideos(async (table, params) => {
    reads.push([table, params]);
    return { ok: true, payload: table === "video_portable_media_assets" ? rows : bank };
  }, playerId, async (name, fields) => {
    calls.push([name, fields]);
    return { playerId, gps: [], developmentSharing: { focuses: [
      { id: uuid("d"), title: "Main", publishedAt: sharedAt },
      { id: sharedFocus, title: "Supporting", description: "Not video metadata", publishedAt: sharedAt },
    ] } };
  });
  assert.match(reads[1][1].get("select"), /\blinked_focus_id\b/);
  assert.deepEqual(calls, [["read_courage_player_profile_modules", { p_user_id: uuid("c"), p_week: null }]]);
  const expected = { title: "Training clip", sharedAt, durationSeconds: 25 };
  assert.deepEqual(videos, [
    { ...expected, id: uuid("4"), focusId: sharedFocus, principles: ["Early crosses"] },
    { ...expected, id: uuid("5"), focusId: sharedFocus },
    { ...expected, id: uuid("6"), principles: ["Change corridor"] },
  ]);
});

test("the weekly link uses the visible match's tagged moment without publishing source details", async () => {
  const clipId = uuid("1");
  const matchId = uuid("2");
  const focusId = uuid("3");
  const active = { ...scope, status: "active", archived_at: null };
  const match = { ...active, id: matchId, title: "NCC - Denver", private: "hidden" };
  const clip = { ...active, id: clipId, match_id: matchId, start_ms: 366123, match };
  const item = { ...asset(uuid("4"), clipId), title: "Match clip", match_id: matchId };
  item.manifest.range = { startMs: 361123, endMs: 386123 };
  const card = { id: focusId, title: "Main", publishedAt: sharedAt };
  async function list(source, { published = true, assetRow = item, missingRelation = false } = {}) {
    const [video] = await listVideos(async (table, query) => {
      if (table === "video_portable_media_assets") {
        assert.match(query.get("select"), /,match_id,/);
        return { ok: true, payload: [assetRow] };
      }
      const joined = query.get("select").includes("clip:video_clip_instances(");
      if (missingRelation && joined) return { ok: false };
      if (joined) assert.match(query.get("select"), /start_ms,match_id,match:video_matches\(.*?,title\)/);
      return { ok: true, payload: [link(clipId, ["early-crosses"], {
        linked_focus_id: focusId, clip: joined ? source : undefined,
      })] };
    }, playerId, async () => ({ playerId, gps: [], developmentSharing: { focuses: published ? [card] : [] } }));
    return video;
  }
  const expected = { id: item.id, title: item.title, sharedAt, durationSeconds: 25, focusId, principles: ["Early crosses"] };
  assert.deepEqual(await list(clip), { ...expected, focusMatch: { title: "NCC - Denver", startMs: 366123 } });
  assert.deepEqual(await list(clip, { missingRelation: true }), expected);
  assert.deepEqual(await list(clip, { assetRow: { ...item, match_id: uuid("5") } }), expected);
  assert.deepEqual(await list(clip, { published: false }), {
    id: item.id, title: item.title, sharedAt, durationSeconds: 25, principles: ["Early crosses"],
  });
  for (const patch of [
    { team_id: "other" }, { id: uuid("7") }, { start_ms: null }, { start_ms: -1 }, { status: "archived" },
    ...[{ archived_at: sharedAt }, { id: uuid("6") }, { organization_id: "other" }, { title: "training.mp4" },
      { title: "https://example.invalid/match" }].map((change) => ({ match: { ...match, ...change } })),
  ]) assert.deepEqual(await list({ ...clip, ...patch }), expected);
});

test("a missing, withdrawn or mismatched focus never hides a playable clip or leaks its ID", async () => {
  const clip = uuid("2");
  const card = { id: uuid("d"), title: "Private", publishedAt: sharedAt };
  const query = async (table) => ({ ok: true, payload: table === "video_portable_media_assets"
    ? [asset(uuid("5"), clip)] : [link(clip, ["early-crosses"], { linked_focus_id: card.id })] });
  const profile = { playerId, gps: [], developmentSharing: { focuses: [card] } };
  for (const rpc of [
    async () => null,
    async () => { throw Error("Focus read unavailable"); },
    async () => ({ ...profile, playerId: teammate }),
    async () => ({ ...profile, developmentSharing: { focuses: [], focus: card } }),
    async () => ({ ...profile, developmentSharing: { focuses: [{ ...card, publishedAt: null }] } }),
    async () => ({ ...profile, developmentSharing: { focuses: [{ ...card, publishedAt: "invalid" }] } }),
    async () => ({ playerId, gps: [], development: { focus: card.title, id: card.id, nextStep: "Legacy" } }),
  ]) {
    assert.deepEqual(await listVideos(query, playerId, rpc), [
      { id: uuid("5"), title: "Training clip", sharedAt, durationSeconds: 25, principles: ["Early crosses"] },
    ]);
  }
});

test("foreign, hidden or unassigned clip rows cannot initiate a player focus lookup", async () => {
  const clip = uuid("1");
  const linked = { linked_focus_id: uuid("d") };
  const rows = [asset(uuid("2"), clip), asset(uuid("3"), uuid("4"), [teammate])];
  const bank = [
    link(clip, [], { ...linked, organization_id: "outside" }),
    link(clip, [], { ...linked, team_id: "outside" }),
    link(clip, [], { ...linked, player_id: teammate }),
    link(clip, [], { ...linked, deleted_at: sharedAt }),
    link(clip, [], { ...linked, status: "Hidden" }),
    link(clip, [], { ...linked, status: "Archived" }),
    link(clip, [], { linked_focus_id: "invalid" }),
    link(uuid("4"), [], linked),
  ];
  let calls = 0;
  const videos = await listVideos(async (table) => ({ ok: true, payload: table === "video_portable_media_assets" ? rows : bank }),
    playerId, async () => { calls++; });
  assert.equal(calls, 0);
  assert.deepEqual(videos, [{ id: uuid("2"), title: "Training clip", sharedAt, durationSeconds: 25 }]);
});
