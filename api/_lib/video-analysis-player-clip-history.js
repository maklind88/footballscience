const { readArchivedPerformancePlayer } = require("./performance-load-sources.js");
const { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } = require("node:crypto");
const { readConfig } = require("./supabase-admin.js");
const { buildTeamParams, normalizeUuid, selectRows } = require("./video-analysis-database-core.js");
const { hasScope, matchesPlayerViewTarget, playerDeliveryAccess, recipientIdOf } = require("./video-analysis-player-delivery-database.js");
const { PLAYER_CLIP_DELIVERY } = require("./video-analysis-portable-contracts.js");

const pageSize = 30;
const cursorIvBytes = 12;
const cursorHeaderBytes = cursorIvBytes + 16;
const unavailable = { ok: false, status: 503, reason: "Player clip history is temporarily unavailable." };
const invalidCursor = { ok: false, status: 400, reason: "The player clip history cursor is invalid." };

function isPublishedTimestamp(value) {
  return typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function isUuid(value) {
  return typeof value === "string" && Boolean(value) && normalizeUuid(value) === value;
}

function cursorKey(secret) {
  return createHmac("sha256", secret).update("football-science-player-clip-history-v1").digest();
}

function cursorContext({ scope, recipientId }) {
  return Buffer.from(JSON.stringify([scope.organizationId, scope.teamId, scope.actorId, recipientId]));
}

function encodeCursor(row, context, secret) {
  // A Clip Bank reader can page history without receiving private asset IDs.
  const iv = randomBytes(cursorIvBytes);
  const cipher = createCipheriv("aes-256-gcm", cursorKey(secret), iv);
  cipher.setAAD(cursorContext(context));
  const data = Buffer.concat([cipher.update(JSON.stringify([row.published_at, row.id])), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

function decodeCursor(value, context, secret) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,180}$/.test(value)) return null;
  try {
    const buffer = Buffer.from(value, "base64url");
    if (buffer.length <= cursorHeaderBytes || buffer.toString("base64url") !== value) return null;
    const decipher = createDecipheriv("aes-256-gcm", cursorKey(secret), buffer.subarray(0, cursorIvBytes));
    decipher.setAAD(cursorContext(context));
    decipher.setAuthTag(buffer.subarray(cursorIvBytes, cursorHeaderBytes));
    const data = Buffer.concat([decipher.update(buffer.subarray(cursorHeaderBytes)), decipher.final()]);
    const [publishedAt, id] = JSON.parse(data.toString("utf8"));
    return isPublishedTimestamp(publishedAt) && isUuid(id) ? { publishedAt, id } : null;
  } catch {
    return null;
  }
}

function historyParams({ scope, recipientId, canWrite }, cursor) {
  const params = buildTeamParams(scope);
  params.set("select", [
    "id,clip_id,organization_id,team_id,owner_id,visibility,status,published_at,export_manifest_id",
    "delivery:manifest->>delivery",
    "grants:video_portable_media_share_targets!inner(asset_id,organization_id,team_id,target_type,target_id,access_level,status)",
    "bank_clip:video_clip_instances!video_portable_media_assets_clip_id_fkey(id,organization_id,team_id,links:idp_clip_bank_items!inner(clip_instance_id,organization_id,team_id,player_id,deleted_at))",
  ].join(","));
  params.set("visibility", "eq.targets");
  params.set("status", canWrite ? "in.(ready,revoked)" : "eq.ready");
  params.set("published_at", "not.is.null");
  params.set("export_manifest_id", "not.is.null");
  params.set("manifest->>delivery", `eq.${PLAYER_CLIP_DELIVERY}`);
  params.set("order", "published_at.desc,id.desc");
  params.set("limit", String(pageSize + 1));

  for (const prefix of ["grants", "bank_clip", "bank_clip.links"]) {
    params.set(`${prefix}.organization_id`, `eq.${scope.organizationId}`);
    params.set(`${prefix}.team_id`, `eq.${scope.teamId}`);
  }
  params.set("grants.target_type", "eq.player");
  params.set("grants.target_id", `eq.${recipientId}`);
  params.set("grants.access_level", "eq.view");
  params.set("grants.status", canWrite ? "in.(active,archived)" : "eq.active");
  params.set("grants.order", "status.asc");
  params.set("grants.limit", "1");
  params.set("bank_clip.links.player_id", `eq.${recipientId}`);
  params.set("bank_clip.links.deleted_at", "is.null");
  params.set("bank_clip.links.limit", "1");

  if (canWrite) {
    params.set("or", `(owner_id.eq.${scope.actorId},and(status.eq.ready,bank_clip.not.is.null))`);
  } else {
    params.set("bank_clip", "not.is.null");
  }
  if (cursor) {
    const { publishedAt, id } = cursor;
    params.set("and", `(or(published_at.lt.${publishedAt},and(published_at.eq.${publishedAt},id.lt.${id})))`);
  }
  return params;
}

function hasClipBankLink(row, scope, recipientId) {
  const clip = row.bank_clip;
  return hasScope(clip, scope) && clip.id === row.clip_id && Array.isArray(clip.links)
    && clip.links.some((item) => hasScope(item, scope) && item.player_id === recipientId
      && item.clip_instance_id === clip.id && item.deleted_at === null);
}

function historyEvent(row, { scope, recipientId, canWrite }) {
  if (!hasScope(row, scope) || !isUuid(row.id) || !isUuid(row.clip_id) || !isUuid(row.export_manifest_id)
    || !isPublishedTimestamp(row.published_at) || row.visibility !== "targets" || row.delivery !== PLAYER_CLIP_DELIVERY) return null;

  const ownShare = canWrite && row.owner_id === scope.actorId && ["ready", "revoked"].includes(row.status);
  const teamShare = row.status === "ready" && hasClipBankLink(row, scope, recipientId);
  if (!ownShare && !teamShare) return null;
  if (!Array.isArray(row.grants) || !row.grants.some((grant) => matchesPlayerViewTarget(grant, row, scope)
    && grant.target_id === recipientId
    && (grant.status === "active" || (row.status === "revoked" && grant.status === "archived")))) return null;

  const id = createHash("sha256")
    .update(JSON.stringify([scope.organizationId, scope.teamId, recipientId, row.id]))
    .digest("hex");
  return {
    id: `clip-share:${id}`,
    source: "player-app",
    kind: "video.shared",
    title: "Clip shared in Player App",
    createdAt: row.published_at,
    ...(isUuid(row.owner_id) ? { actorId: row.owner_id } : {}),
  };
}

async function listPlayerClipHistory(query = {}, actor = {}, {
  readRows = selectRows,
  readArchived = readArchivedPerformancePlayer,
  readCursorSecret = () => readConfig().serviceRoleKey,
  ...accessDependencies
} = {}) {
  const recipientId = recipientIdOf(query.recipientId);
  if (!recipientId) return { ok: false, status: 400, reason: "Choose a player on the active roster." };
  const archived = query.view === "archived";
  // The history read is the only operation allowed to resolve an archived
  // recipient. Delivery, sharing and permissions still use the active roster.
  const access = await playerDeliveryAccess(actor, {
    ...accessDependencies, includeTeamShared: true, requirePrimaryTeam: true,
    ...(archived && { requireSquadAccess: true, readRoster: async () => {
      const record = await readArchived(recipientId);
      return record?.player?.id === recipientId ? [record.player] : [];
    } }),
  });
  if (!access.ok) return access;
  if (archived && !access.rosterIds.has(recipientId)) return { ok: false, status: 404, reason: "Archived player unavailable." };
  if (!access.rosterIds.has(recipientId)) return { ok: false, status: 400, reason: "Choose a player on the active roster." };

  const context = { ...access, canWrite: access.canWrite && isUuid(access.scope.actorId), recipientId };
  const secret = readCursorSecret();
  const cursor = query.cursor === undefined ? null : secret && decodeCursor(query.cursor, context, secret);
  if (query.cursor !== undefined && !cursor) return invalidCursor;

  const result = await readRows("video_portable_media_assets", historyParams(context, cursor)).catch(() => unavailable);
  if (!result.ok || !Array.isArray(result.payload)) return unavailable;
  const rows = result.payload.slice(0, pageSize);
  const events = rows.map((row) => historyEvent(row, context)).filter(Boolean);
  const last = rows.at(-1);
  const hasMore = result.payload.length > pageSize;
  if (hasMore && (!secret || !isPublishedTimestamp(last?.published_at) || !isUuid(last?.id))) return unavailable;
  return { ok: true, payload: { ok: true, events, nextCursor: hasMore ? encodeCursor(last, context, secret) : null } };
}

module.exports = { listPlayerClipHistory };
