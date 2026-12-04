const { createHash } = require("node:crypto");
const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { readPerformanceRoster, resolvePerformanceTeam } = require("./performance-load-sources.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { actorScope, buildTeamParams, normalizeText, normalizeUuid, selectRows } = require("./video-analysis-database-core.js");
const {
  MAX_UNIT_CLIP_RECIPIENTS,
  PLAYER_CLIP_DELIVERY,
  PLAYER_CLIP_SCOPE,
  PLAYER_UNIT_SHARE_MODE,
  PORTABLE_MEDIA_BUCKET,
  playerClipDurationMs,
  portableStoragePath,
} = require("./video-analysis-portable-contracts.js");

const maxStatusClips = 40;
const visibleDeliveryStates = new Set(["ready", "uploading", "failed"]);
const unavailable = { ok: false, status: 503, reason: "Player clip delivery status is temporarily unavailable." };
const accessDenied = { ok: false, status: 403, reason: "Active team access is required." };
const recipientUnavailable = { ok: false, status: 400, reason: "Choose a player on the active roster." };
const missingDelivery = { ok: false, status: 404, reason: "This player clip delivery was not found." };

function recipientIdOf(value) {
  return typeof value === "string" && normalizeText(value, 160) === value ? value : "";
}

function hasScope(row, scope) {
  return row?.organization_id === scope.organizationId && row.team_id === scope.teamId;
}

function isPlayerViewTarget(target, asset, scope) {
  return hasScope(target, scope) && target.asset_id === asset.id && target.status === "active"
    && target.target_type === "player" && target.access_level === "view" && Boolean(recipientIdOf(target.target_id));
}

function recipientDigest(ids) {
  return createHash("sha256").update(JSON.stringify([...ids].sort())).digest("hex");
}

function unitDeliveryMetadata(input) {
  if (input.manifest.shareMode !== PLAYER_UNIT_SHARE_MODE) return {};
  const ids = input.targets.map((target) => target.targetId);
  return { playerClipRecipientCount: ids.length, playerClipRecipientSha256: recipientDigest(ids) };
}

function exactPlayerViewRecipients(asset, targets, scope) {
  if (!targets.length || !targets.every((target) => isPlayerViewTarget(target, asset, scope))) return [];
  const ids = targets.map((target) => target.target_id).sort();
  if (asset.manifest?.shareMode !== PLAYER_UNIT_SHARE_MODE) return ids.length === 1 ? ids : [];
  return ids.length >= 2 && ids.length <= MAX_UNIT_CLIP_RECIPIENTS && new Set(ids).size === ids.length
    && asset.metadata?.playerClipRecipientCount === ids.length
    && asset.metadata.playerClipRecipientSha256 === recipientDigest(ids) ? ids : [];
}

async function playerDeliveryAccess(actor, {
  readScope = resolvePlatformActorScope,
  resolveTeam = resolvePerformanceTeam,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
} = {}) {
  const scope = actorScope(actor);
  if (!scope.actorId || scope.organizationId !== PLAYER_CLIP_SCOPE.organizationId || scope.teamId !== PLAYER_CLIP_SCOPE.teamId) {
    return accessDenied;
  }
  try {
    const platform = await readScope(actor);
    if (!platform.ok) return platform.status >= 500 ? unavailable : accessDenied;
    const team = await resolveTeam(platform, "read");
    if (!team || !hasModulePermission(team.actor, "video-analysis", "write")) return accessDenied;
    const roster = await readRoster();
    return { ok: true, scope, rosterIds: new Set(roster.map((player) => player.id)) };
  } catch {
    return unavailable;
  }
}

function statusParams(scope, clipIds, recipientId, unitDigest) {
  const params = buildTeamParams(scope);
  const targetColumns = "asset_id,organization_id,team_id,target_id,target_type,status,access_level";
  const deliveryColumns = ["id", "clip_id", "organization_id", "team_id", "owner_id", "status", "published_at", "updated_at",
    "upload_expires_at", "share_mode:manifest->>shareMode", "unit_count:metadata->>playerClipRecipientCount",
    "unit_digest:metadata->>playerClipRecipientSha256",
    `recipients:video_portable_media_share_targets!inner(${targetColumns})`];
  params.set("select", `id,deliveries:video_portable_media_assets(${deliveryColumns.join(",")})`);
  params.set("id", `in.(${clipIds.join(",")})`);
  params.set("limit", String(clipIds.length));
  params.set("deliveries.organization_id", `eq.${scope.organizationId}`);
  params.set("deliveries.team_id", `eq.${scope.teamId}`);
  params.set("deliveries.owner_id", `eq.${scope.actorId}`);
  params.set("deliveries.visibility", "eq.targets");
  params.set("deliveries.status", "in.(ready,uploading,failed)");
  params.set("deliveries.manifest->>delivery", `eq.${PLAYER_CLIP_DELIVERY}`);
  params.set("deliveries.export_manifest_id", "not.is.null");
  if (unitDigest) {
    params.set("deliveries.manifest->>shareMode", `eq.${PLAYER_UNIT_SHARE_MODE}`);
    params.set("deliveries.metadata->>playerClipRecipientSha256", `eq.${unitDigest}`);
  }
  params.set("deliveries.recipients.organization_id", `eq.${scope.organizationId}`);
  params.set("deliveries.recipients.team_id", `eq.${scope.teamId}`);
  params.set("deliveries.recipients.target_type", "eq.player");
  params.set("deliveries.recipients.target_id", `eq.${recipientId}`);
  params.set("deliveries.recipients.status", "eq.active");
  params.set("deliveries.recipients.access_level", "eq.view");
  // A failed retry must not hide a clip already available to this player.
  params.set("deliveries.order", "published_at.desc.nullslast,updated_at.desc,id.desc");
  params.set("deliveries.limit", "1");
  return params;
}

function statusRecord(row, scope, clipIds, recipientId, now, unitIds, unitDigest) {
  if (!clipIds.has(row?.id) || !Array.isArray(row.deliveries)) return null;
  const delivery = row.deliveries[0];
  if (!hasScope(delivery, scope) || delivery.clip_id !== row.id || delivery.owner_id !== scope.actorId || !normalizeUuid(delivery.id)
    || !visibleDeliveryStates.has(delivery.status) || !Array.isArray(delivery.recipients)
    || !delivery.recipients.some((target) => target.target_id === recipientId && isPlayerViewTarget(target, delivery, scope))) return null;
  const targetCount = delivery.share_mode === PLAYER_UNIT_SHARE_MODE ? Number(delivery.unit_count) : 1;
  if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > MAX_UNIT_CLIP_RECIPIENTS
    || (delivery.share_mode === PLAYER_UNIT_SHARE_MODE && targetCount < 2)) return null;
  if (unitDigest && (delivery.share_mode !== PLAYER_UNIT_SHARE_MODE || delivery.unit_digest !== unitDigest || targetCount !== unitIds.length)) return null;
  const expired = delivery.status === "uploading" && !(Date.parse(delivery.upload_expires_at) > now);
  return {
    clipId: row.id, recipientId, status: expired ? "failed" : delivery.status, assetId: delivery.id, targetCount,
    updatedAt: delivery.updated_at || "", publishedAt: delivery.published_at || "",
    ...(delivery.share_mode === PLAYER_UNIT_SHARE_MODE ? { shareMode: PLAYER_UNIT_SHARE_MODE } : {}),
  };
}

async function listPlayerClipDeliveryStatus(query = {}, actor = {}, { readRows = selectRows, ...accessDependencies } = {}) {
  const recipientId = recipientIdOf(query.recipientId);
  const clipIds = typeof query.clipIds === "string" ? query.clipIds.split(",").map((id) => normalizeUuid(id).toLowerCase()) : [];
  const wanted = new Set(clipIds);
  if (!recipientId || !clipIds.length || clipIds.length > maxStatusClips || wanted.has("") || wanted.size !== clipIds.length) {
    return { ok: false, status: 400, reason: "Choose a recipient and up to 40 distinct clips." };
  }
  const unitIds = typeof query.unitPlayerIds === "string" ? query.unitPlayerIds.split(",").map(recipientIdOf) : [];
  if (query.unitPlayerIds !== undefined && (unitIds.length < 2 || unitIds.length > MAX_UNIT_CLIP_RECIPIENTS
    || unitIds.includes("") || !unitIds.includes(recipientId) || new Set(unitIds).size !== unitIds.length)) {
    return { ok: false, status: 400, reason: "Choose the distinct players in this unit." };
  }
  const access = await playerDeliveryAccess(actor, accessDependencies);
  if (!access.ok) return access;
  if (![recipientId, ...unitIds].every((id) => access.rosterIds.has(id))) return recipientUnavailable;
  const unitDigest = unitIds.length ? recipientDigest(unitIds) : "";
  const result = await readRows("video_clip_instances", statusParams(access.scope, clipIds, recipientId, unitDigest)).catch(() => unavailable);
  if (!result.ok || !Array.isArray(result.payload)) return unavailable;
  const now = Date.now();
  const deliveries = result.payload.map((row) => statusRecord(row, access.scope, wanted, recipientId, now, unitIds, unitDigest)).filter(Boolean);
  return { ok: true, payload: { deliveries } };
}

async function validatePlayerClipResume({ clipId, recipientId, asset, targets, access }, readRows = selectRows) {
  const { scope, rosterIds } = access;
  if (!hasScope(asset, scope) || asset.owner_id !== scope.actorId || asset.clip_id !== clipId || asset.visibility !== "targets"
    || !normalizeUuid(asset.export_manifest_id) || asset.manifest?.delivery !== PLAYER_CLIP_DELIVERY || !playerClipDurationMs(asset.manifest.range)
    || asset.storage_bucket !== PORTABLE_MEDIA_BUCKET || asset.storage_path !== portableStoragePath(scope, asset.id)) return missingDelivery;
  const ids = exactPlayerViewRecipients(asset, targets, scope);
  if (!ids.includes(recipientId)) return missingDelivery;
  if (!ids.every((id) => rosterIds.has(id))) return recipientUnavailable;

  const clip = buildTeamParams(scope);
  clip.set("id", `eq.${clipId}`);
  clip.set("status", "eq.active");
  clip.set("archived_at", "is.null");
  clip.set("select", "id,match_id,video_id,start_ms,end_ms");
  clip.set("limit", "1");
  const reads = [readRows("video_clip_instances", clip)];
  if (asset.manifest.shareMode !== PLAYER_UNIT_SHARE_MODE) {
    const tags = buildTeamParams(scope);
    tags.set("clip_instance_id", `eq.${clipId}`);
    tags.set("archived_at", "is.null");
    tags.set("player_id", `in.(${JSON.stringify(recipientId)})`);
    tags.set("select", "player_id");
    tags.set("limit", "4");
    reads.push(readRows("video_clip_players", tags));
  }
  const result = await Promise.all(reads)
    .catch(() => null);
  if (!result?.every((read) => read.ok && Array.isArray(read.payload))) return unavailable;
  const [found, players] = result;
  const currentClip = found.payload.find((row) => row.id === clipId && row.match_id === asset.match_id
    && row.video_id === asset.manifest.source?.videoId);
  if (!currentClip) return missingDelivery;
  const { startMs, endMs } = asset.manifest.range;
  const clipStart = Number(currentClip.start_ms);
  const clipEnd = Number(currentClip.end_ms);
  if (!Number.isFinite(clipStart) || !Number.isFinite(clipEnd) || startMs >= clipEnd || endMs <= clipStart) {
    return { ok: false, status: 409, reason: "This clip changed and needs a new upload." };
  }
  if (players && !players.payload.some((row) => row.player_id === recipientId)) {
    return { ok: false, status: 400, reason: "Choose players who are still tagged in this clip." };
  }
  return { ok: true };
}

module.exports = {
  exactPlayerViewRecipients,
  listPlayerClipDeliveryStatus,
  playerDeliveryAccess,
  recipientIdOf,
  unitDeliveryMetadata,
  validatePlayerClipResume,
};
