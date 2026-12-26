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

function matchesPlayerViewTarget(target, asset, scope) {
  return hasScope(target, scope) && target.asset_id === asset.id && target.target_type === "player"
    && target.access_level === "view" && Boolean(recipientIdOf(target.target_id));
}

function isPlayerViewTarget(target, asset, scope) {
  return matchesPlayerViewTarget(target, asset, scope) && target.status === "active";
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
  return ids.length <= MAX_UNIT_CLIP_RECIPIENTS && new Set(ids).size === ids.length
    && asset.metadata?.playerClipRecipientCount === ids.length
    && asset.metadata.playerClipRecipientSha256 === recipientDigest(ids) ? ids : [];
}

function isPrimaryDeliveryTeam(platform, team, actorId) {
  const primary = platform.scope?.primary;
  const profile = platform.actor?.profile;
  return platform.actor?.id === actorId && platform.actor.status === "active"
    && Boolean(normalizeUuid(team.teamId) && normalizeUuid(team.organizationId))
    && [primary?.teamId, profile?.primaryTeamId].every((id) => !id || id === team.teamId)
    && [primary?.organizationId, profile?.primaryOrganizationId].every((id) => !id || id === team.organizationId);
}

async function playerDeliveryAccess(actor, {
  readScope = resolvePlatformActorScope,
  resolveTeam = resolvePerformanceTeam,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
  includeTeamShared = false,
  requirePrimaryTeam = false,
  requireSquadAccess = false,
} = {}) {
  const scope = actorScope(actor);
  if (!scope.actorId || scope.organizationId !== PLAYER_CLIP_SCOPE.organizationId || scope.teamId !== PLAYER_CLIP_SCOPE.teamId) {
    return accessDenied;
  }
  try {
    const platform = await readScope(actor);
    if (!platform.ok) return platform.status >= 500 ? unavailable : accessDenied;
    const team = await resolveTeam(platform, "read");
    if (!team || (requirePrimaryTeam && !isPrimaryDeliveryTeam(platform, team, scope.actorId))) return accessDenied;
    if (requireSquadAccess && !hasModulePermission(team.actor, "player-profiles", "read")) return accessDenied;
    const canWrite = hasModulePermission(team.actor, "video-analysis", "write");
    const canReadClipBank = hasModulePermission(team.actor, "video-analysis", "read")
      && hasModulePermission(team.actor, "idp", "read");
    if (!(includeTeamShared ? canReadClipBank : canWrite)) return accessDenied;
    const roster = await readRoster();
    return { ok: true, scope, canWrite, rosterIds: new Set(roster.map((player) => player.id)) };
  } catch {
    return unavailable;
  }
}

function deliveryStatusSelect(alias, withReceipt = false) {
  const targetColumns = `asset_id,organization_id,team_id,target_id,target_type,status,access_level${withReceipt ? ",player_viewed_at" : ""}`;
  const deliveryColumns = ["id", "clip_id", "organization_id", "team_id", "owner_id", "status", "published_at", "updated_at",
    "upload_expires_at", "share_mode:manifest->>shareMode", "unit_count:metadata->>playerClipRecipientCount",
    "unit_digest:metadata->>playerClipRecipientSha256",
    ...(alias === "deliveries" ? ["clip_range:manifest->range"] : []),
    `recipients:video_portable_media_share_targets!inner(${targetColumns})`];
  return `${alias}:video_portable_media_assets(${deliveryColumns.join(",")})`;
}

function addDeliveryStatusFilters(params, alias, scope, recipientId, { status, owned = false, viewed = false }) {
  const recipient = `${alias}.recipients`;
  params.set(`${alias}.organization_id`, `eq.${scope.organizationId}`);
  params.set(`${alias}.team_id`, `eq.${scope.teamId}`);
  if (owned) params.set(`${alias}.owner_id`, `eq.${scope.actorId}`);
  params.set(`${alias}.visibility`, "eq.targets");
  params.set(`${alias}.status`, status);
  params.set(`${alias}.manifest->>delivery`, `eq.${PLAYER_CLIP_DELIVERY}`);
  params.set(`${alias}.export_manifest_id`, "not.is.null");
  params.set(`${recipient}.organization_id`, `eq.${scope.organizationId}`);
  params.set(`${recipient}.team_id`, `eq.${scope.teamId}`);
  params.set(`${recipient}.target_type`, "eq.player");
  params.set(`${recipient}.target_id`, `eq.${recipientId}`);
  params.set(`${recipient}.status`, "eq.active");
  params.set(`${recipient}.access_level`, "eq.view");
  if (viewed) params.set(`${recipient}.player_viewed_at`, "not.is.null");
  params.set(`${alias}.order`, "published_at.desc.nullslast,updated_at.desc,id.desc");
  params.set(`${alias}.limit`, "1");
}

function statusParams(scope, clipIds, recipientId, { unitDigest, includeTeamShared, canWrite }) {
  const params = buildTeamParams(scope);
  params.set("id", `in.(${clipIds.join(",")})`);
  params.set("limit", String(clipIds.length));
  if (includeTeamShared) {
    const columns = ["id", "links:idp_clip_bank_items!inner(clip_instance_id,organization_id,team_id,player_id)",
      deliveryStatusSelect("published", true), deliveryStatusSelect("watched", true)];
    params.set("links.organization_id", `eq.${scope.organizationId}`);
    params.set("links.team_id", `eq.${scope.teamId}`);
    params.set("links.player_id", `eq.${recipientId}`);
    params.set("links.deleted_at", "is.null");
    addDeliveryStatusFilters(params, "published", scope, recipientId, { status: "eq.ready" });
    addDeliveryStatusFilters(params, "watched", scope, recipientId, { status: "eq.ready", viewed: true });
    if (canWrite) {
      columns.push(deliveryStatusSelect("attempt"));
      addDeliveryStatusFilters(params, "attempt", scope, recipientId, { status: "in.(uploading,failed)", owned: true });
    }
    params.set("select", columns.join(","));
    return params;
  }
  params.set("select", `id,${deliveryStatusSelect("deliveries")}`);
  addDeliveryStatusFilters(params, "deliveries", scope, recipientId, { status: "in.(ready,uploading,failed)", owned: true });
  if (unitDigest) {
    params.set("deliveries.manifest->>shareMode", `eq.${PLAYER_UNIT_SHARE_MODE}`);
    params.set("deliveries.metadata->>playerClipRecipientSha256", `eq.${unitDigest}`);
  }
  return params;
}

function statusRecord(delivery, clipId, { scope, recipientId, now, unitIds, unitDigest, includeTeamShared, canWrite }) {
  if (!hasScope(delivery, scope) || delivery.clip_id !== clipId || !normalizeUuid(delivery.id)
    || !visibleDeliveryStates.has(delivery.status) || !Array.isArray(delivery.recipients)) return null;
  const owned = delivery.owner_id === scope.actorId;
  if (!owned && !(includeTeamShared && delivery.status === "ready")) return null;
  const grant = delivery.recipients.find((target) => target?.target_id === recipientId && isPlayerViewTarget(target, delivery, scope));
  if (!grant) return null;
  const targetCount = delivery.share_mode === PLAYER_UNIT_SHARE_MODE ? Number(delivery.unit_count) : 1;
  if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > MAX_UNIT_CLIP_RECIPIENTS) return null;
  if (unitDigest && (delivery.share_mode !== PLAYER_UNIT_SHARE_MODE || delivery.unit_digest !== unitDigest || targetCount !== unitIds.length)) return null;
  const expired = delivery.status === "uploading" && !(Date.parse(delivery.upload_expires_at) > now);
  const canManage = owned && canWrite;
  const viewedTime = includeTeamShared && delivery.status === "ready" && typeof grant.player_viewed_at === "string"
    ? Date.parse(grant.player_viewed_at) : NaN;
  return {
    clipId, recipientId, status: expired ? "failed" : delivery.status, targetCount,
    ...(!includeTeamShared && playerClipDurationMs(delivery.clip_range)
      ? { startMs: delivery.clip_range.startMs, endMs: delivery.clip_range.endMs,
        ...(delivery.clip_range.drawingSha256 ? { drawingSha256: delivery.clip_range.drawingSha256 } : {}) } : {}),
    ...(!includeTeamShared || canManage ? { assetId: delivery.id } : {}),
    ...(includeTeamShared ? { canManage } : {}),
    ...(Number.isFinite(viewedTime) ? { viewedAt: new Date(viewedTime).toISOString() } : {}),
    updatedAt: delivery.updated_at || "", publishedAt: delivery.published_at || "",
    ...(delivery.share_mode === PLAYER_UNIT_SHARE_MODE ? { shareMode: PLAYER_UNIT_SHARE_MODE } : {}),
  };
}

function teamStatusRecord(row, context) {
  const { scope, recipientId, canWrite } = context;
  if (!Array.isArray(row.links)
    || !row.links.some((link) => hasScope(link, scope) && link.player_id === recipientId && link.clip_instance_id === row.id)) return null;
  const published = statusRecord(row.published?.[0], row.id, context);
  if (published?.status === "ready") {
    // A new copy of the same clip does not erase an earlier view of an active copy.
    const watched = statusRecord(row.watched?.[0], row.id, context);
    return published.viewedAt || !watched?.viewedAt ? published : { ...published, viewedAt: watched.viewedAt };
  }
  const attempt = canWrite ? statusRecord(row.attempt?.[0], row.id, context) : null;
  return attempt?.canManage && attempt.status !== "ready" ? attempt : null;
}

async function listPlayerClipDeliveryStatus(query = {}, actor = {}, { readRows = selectRows, ...accessDependencies } = {}) {
  const recipientId = recipientIdOf(query.recipientId);
  const clipIds = typeof query.clipIds === "string" ? query.clipIds.split(",").map((id) => normalizeUuid(id).toLowerCase()) : [];
  const wanted = new Set(clipIds);
  if (!recipientId || !clipIds.length || clipIds.length > maxStatusClips || wanted.has("") || wanted.size !== clipIds.length) {
    return { ok: false, status: 400, reason: "Choose a recipient and up to 40 distinct clips." };
  }
  const unitIds = typeof query.unitPlayerIds === "string" ? query.unitPlayerIds.split(",").map(recipientIdOf) : [];
  if (query.unitPlayerIds !== undefined && (!unitIds.length || unitIds.length > MAX_UNIT_CLIP_RECIPIENTS
    || unitIds.includes("") || !unitIds.includes(recipientId) || new Set(unitIds).size !== unitIds.length)) {
    return { ok: false, status: 400, reason: "Choose distinct squad players to check delivery." };
  }
  const includeTeamShared = query.includeTeamShared === "true";
  if (includeTeamShared && unitIds.length) {
    return { ok: false, status: 400, reason: "Choose either a Clip Bank player or an exact unit to check." };
  }
  const access = await playerDeliveryAccess(actor, { ...accessDependencies, includeTeamShared });
  if (!access.ok) return access;
  if (![recipientId, ...unitIds].every((id) => access.rosterIds.has(id))) return recipientUnavailable;
  const unitDigest = unitIds.length ? recipientDigest(unitIds) : "";
  const context = { ...access, recipientId, unitIds, unitDigest, includeTeamShared, now: Date.now() };
  const result = await readRows("video_clip_instances", statusParams(access.scope, clipIds, recipientId, context)).catch(() => unavailable);
  if (!result.ok || !Array.isArray(result.payload)) return unavailable;
  const deliveries = result.payload.filter((row) => wanted.has(row?.id)).map((row) => includeTeamShared
    ? teamStatusRecord(row, context)
    : statusRecord(Array.isArray(row.deliveries) ? row.deliveries[0] : null, row.id, context)).filter(Boolean);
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
  if (startMs !== clipStart || endMs !== clipEnd) {
    return { ok: false, status: 409, reason: "This clip changed and needs a new upload." };
  }
  if (players && !players.payload.some((row) => row.player_id === recipientId)) {
    return { ok: false, status: 400, reason: "Choose players who are still tagged in this clip." };
  }
  return { ok: true };
}

module.exports = {
  exactPlayerViewRecipients,
  hasScope,
  listPlayerClipDeliveryStatus,
  matchesPlayerViewTarget,
  playerDeliveryAccess,
  recipientIdOf,
  unitDeliveryMetadata,
  validatePlayerClipResume,
};
