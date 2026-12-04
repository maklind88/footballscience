import assert from "node:assert/strict";
import test from "node:test";
import delivery from "../api/_lib/video-analysis-player-delivery-database.js";

const id = (suffix) => `829a87bc-9a8d-4205-966e-fccaa83b624${suffix}`;
const [owner, coach, clipId, latestAsset, earlierAsset, pendingAsset] = [0, 1, 2, 3, 4, 5].map(id);
const playerId = "roster-anna";
const teammate = "roster-beth";
const scope = { organization_id: "club-ncc", team_id: "team-ncc-first" };
const staff = { id: coach, role: "coach", clubId: scope.organization_id, teamId: scope.team_id };
const roster = [{ id: playerId }, { id: teammate }];
const link = (player = playerId) => ({ ...scope, clip_instance_id: clipId, player_id: player });
const grant = (assetId, player = playerId, viewedAt = null) => ({
  ...scope, asset_id: assetId, target_id: player, target_type: "player", status: "active", access_level: "view", player_viewed_at: viewedAt,
});
const publishedAt = "2026-12-01T10:30:00.000Z";
const viewedAt = "2026-12-02T10:30:00.000Z";
const asset = (assetId, overrides = {}) => ({
  ...scope, id: assetId, clip_id: clipId, owner_id: owner, status: "ready",
  published_at: publishedAt, updated_at: publishedAt, recipients: [grant(assetId)],
  storage_path: "private-file", owner_email: "private-email", ...overrides,
});
const inClipBank = { recipientId: playerId, clipIds: clipId, includeTeamShared: "true" };
const dependencies = {
  readScope: async () => ({ ok: true }),
  resolveTeam: async () => ({ actor: { role: "coach" } }),
  readRoster: async () => roster,
};
const rows = (row) => async () => ({ ok: true, payload: [{ id: clipId, links: [link()], ...row }] });

test("Clip Bank sees another coach's ready shares without exposing their pending shares or management IDs", async () => {
  const readRows = async (table, params) => {
    assert.equal(table, "video_clip_instances");
    assert.equal(params.get("organization_id"), `eq.${scope.organization_id}`);
    assert.equal(params.get("team_id"), `eq.${scope.team_id}`);
    assert.equal(params.get("links.organization_id"), `eq.${scope.organization_id}`);
    assert.equal(params.get("links.team_id"), `eq.${scope.team_id}`);
    assert.equal(params.get("links.player_id"), `eq.${playerId}`);
    assert.equal(params.get("links.deleted_at"), "is.null");
    assert.equal(params.get("published.owner_id"), null);
    assert.equal(params.get("published.status"), "eq.ready");
    assert.equal(params.get("published.visibility"), "eq.targets");
    assert.equal(params.get("published.manifest->>delivery"), "eq.player-clip");
    assert.equal(params.get("published.recipients.target_id"), `eq.${playerId}`);
    assert.equal(params.get("published.recipients.status"), "eq.active");
    assert.equal(params.get("published.recipients.access_level"), "eq.view");
    assert.equal(params.get("watched.status"), "eq.ready");
    assert.equal(params.get("watched.recipients.player_viewed_at"), "not.is.null");
    assert.equal(params.get("attempt.owner_id"), `eq.${staff.id}`);
    assert.equal(params.get("attempt.status"), "in.(uploading,failed)");
    for (const alias of ["published", "watched", "attempt"]) {
      assert.equal(params.get(`${alias}.limit`), "1");
      assert.equal(params.get(`${alias}.export_manifest_id`), "not.is.null");
    }
    return rows({
      published: [asset(latestAsset, { published_at: null })],
      attempt: [asset(pendingAsset, { owner_id: coach, status: "failed" })],
    })();
  };
  const status = await delivery.listPlayerClipDeliveryStatus(inClipBank, staff, { ...dependencies, readRows });
  assert.deepEqual(status.payload.deliveries, [{
    clipId, recipientId: playerId, status: "ready", targetCount: 1, canManage: false,
    updatedAt: publishedAt, publishedAt: "",
  }]);
  const peerPending = { attempt: [asset(pendingAsset, { status: "uploading" })] };
  assert.deepEqual((await delivery.listPlayerClipDeliveryStatus(inClipBank, staff, {
    ...dependencies, readRows: rows(peerPending),
  })).payload.deliveries, []);
});

test("an older ready copy keeps an exact player's viewed receipt when another copy is shared", async () => {
  for (const recipient of [playerId, teammate]) {
    const unit = { share_mode: "unit", unit_count: "2" };
    const latest = asset(latestAsset, { ...unit, recipients: [grant(latestAsset, recipient)] });
    const earlier = asset(earlierAsset, { ...unit, recipients: [
      grant(earlierAsset, playerId, "2026-12-02T11:30:00+01:00"), grant(earlierAsset, teammate),
    ] });
    const readRows = rows({ links: [link(recipient)], published: [latest], watched: [earlier] });
    const result = await delivery.listPlayerClipDeliveryStatus({ ...inClipBank, recipientId: recipient }, staff, { ...dependencies, readRows });
    assert.deepEqual(result.payload.deliveries, [{
      clipId, recipientId: recipient, status: "ready", targetCount: 2, canManage: false,
      updatedAt: publishedAt, publishedAt, shareMode: "unit", ...(recipient === playerId ? { viewedAt } : {}),
    }]);
  }
});

test("Clip Bank keeps the publisher's own recovery status and preserves read-only access for IDP viewers", async () => {
  const ownPending = asset(pendingAsset, { owner_id: coach, status: "uploading", published_at: null, upload_expires_at: "2099-01-01T00:00:00Z" });
  const staffStatus = await delivery.listPlayerClipDeliveryStatus(inClipBank, staff, {
    ...dependencies, readRows: rows({ attempt: [ownPending] }),
  });
  assert.deepEqual(staffStatus.payload.deliveries, [{
    clipId, recipientId: playerId, status: "uploading", targetCount: 1, assetId: pendingAsset, canManage: true,
    updatedAt: publishedAt, publishedAt: "",
  }]);

  const staffOnly = await delivery.listPlayerClipDeliveryStatus(inClipBank, staff, {
    ...dependencies,
    resolveTeam: async () => ({ actor: { role: "scout" } }),
    readRows: async (_, params) => {
      assert.equal(params.get("attempt.owner_id"), null);
      return rows({ published: [asset(latestAsset, { owner_id: coach })], attempt: [ownPending] })();
    },
  });
  assert.equal(staffOnly.payload.deliveries[0].canManage, false);
  assert.ok(!("assetId" in staffOnly.payload.deliveries[0]));
});

test("Clip Bank suppresses records outside the exact active IDP link, team, or recipient", async () => {
  for (const row of [
    { links: [link(teammate)], published: [asset(latestAsset)] },
    { links: [{ ...link(), team_id: "other-team" }], published: [asset(latestAsset)] },
    { published: [asset(latestAsset, { team_id: "other-team" })] },
    { published: [asset(latestAsset, { recipients: [grant(latestAsset, teammate, viewedAt)] })] },
    { published: [asset(latestAsset, { status: "unrecognized" })] },
    { published: [asset(latestAsset, { recipients: [{ ...grant(latestAsset), status: "archived" }] })] },
    { published: [asset(latestAsset, { recipients: [{ ...grant(latestAsset), access_level: "download" }] })] },
  ]) {
    const result = await delivery.listPlayerClipDeliveryStatus(inClipBank, staff, { ...dependencies, readRows: rows(row) });
    assert.deepEqual(result.payload.deliveries, []);
  }
  const rejectReads = { ...dependencies, readRows: async () => assert.fail("Unauthorized request cannot read receipts") };
  assert.equal((await delivery.listPlayerClipDeliveryStatus(inClipBank, { ...staff, teamId: "other-team" }, rejectReads)).status, 403);
  assert.equal((await delivery.listPlayerClipDeliveryStatus(inClipBank, staff, {
    ...rejectReads, resolveTeam: async () => ({ actor: { role: "player" } }),
  })).status, 403);
  assert.equal((await delivery.listPlayerClipDeliveryStatus(inClipBank, staff, {
    ...rejectReads, readRoster: async () => [{ id: teammate }],
  })).status, 400);
  assert.equal((await delivery.listPlayerClipDeliveryStatus({ ...inClipBank, unitPlayerIds: `${playerId},${teammate}` }, staff, rejectReads)).status, 400);
});
