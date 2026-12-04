const {
  buildTeamParams,
  selectRows,
} = require("./video-analysis-database-core.js");
const { PLAYER_CLIP_DELIVERY } = require("./video-analysis-portable-contracts.js");
const { resolvePerformanceTeam, readPerformanceRoster } = require("./performance-load-sources.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");

const MAX_OWNER_ACTIVE_ASSETS = 120;
const MAX_OWNER_ACTIVE_BYTES = 250 * 1024 * 1024 * 1024;

function rowList(result = {}) {
  return result.ok && Array.isArray(result.payload) ? result.payload : [];
}

function rowResult(result = {}) {
  return rowList(result)[0] || null;
}

async function scopedReference(table, id, scope, readRows = selectRows) {
  if (!id) return null;
  const params = buildTeamParams(scope);
  params.set("id", `eq.${id}`);
  params.set("select", "*");
  params.set("limit", "1");
  const result = await readRows(table, params);
  return result.ok ? rowResult(result) : null;
}

async function validatePlayerClipRecipient(input, actor, { readRows, readScope, resolveTeam, readRoster }) {
  const platform = await readScope(actor);
  if (!platform.ok) return { ok: false, status: platform.status >= 500 ? 503 : 403, reason: "Active team access is required." };
  const nativeScope = await resolveTeam(platform, "read");
  if (!nativeScope || !hasModulePermission(nativeScope.actor, "video-analysis", "write")) {
    return { ok: false, status: 403, reason: "Active team access is required." };
  }
  const playerId = input.targets[0].targetId;
  const params = buildTeamParams(input.scope);
  params.set("clip_instance_id", `eq.${input.clipId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("archived_at", "is.null");
  params.set("select", "id,player_id");
  params.set("limit", "1");
  const [tags, roster] = await Promise.all([readRows("video_clip_players", params), readRoster()]);
  if (!tags.ok) return { ok: false, status: 503, reason: "The tagged player could not be verified." };
  return rowList(tags).some((tag) => tag.player_id === playerId) && roster.some((player) => player.id === playerId)
    ? { ok: true }
    : { ok: false, status: 400, reason: "Choose a player who is tagged in the clip and on the active roster." };
}

function matchesPlayerClipExport(input, clip, exported) {
  const { source, range } = input.manifest;
  return clip?.status === "active" && !clip.archived_at && clip.video_id === source.videoId &&
    exported.status === "completed" && !exported.archived_at && exported.rendered_by === input.scope.actorId &&
    exported.clip_id === input.clipId && exported.video_id === source.videoId && exported.source_id === source.sourceId &&
    Number(exported.start_ms) === range.startMs && Number(exported.end_ms) === range.endMs &&
    Number(exported.output_size_bytes) === input.sizeBytes &&
    range.startMs < Number(clip.end_ms) && range.endMs > Number(clip.start_ms);
}

async function validateReservationReferences(input, actor = {}, {
  readRows = selectRows, readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
} = {}) {
  const playerClip = input.manifest.delivery === PLAYER_CLIP_DELIVERY;
  if (playerClip) {
    const recipient = await validatePlayerClipRecipient(input, actor, { readRows, readScope, resolveTeam, readRoster });
    if (!recipient.ok) return recipient;
  }
  const readReference = (table, id) => scopedReference(table, id, input.scope, readRows);
  const match = await readReference("video_matches", input.matchId);
  if (!match) return { ok: false, status: 404, reason: "The selected match is outside this team or no longer exists." };
  const source = input.manifest.source || {};
  const pendingReferences = new Map();
  if (playerClip) {
    for (const [table, id] of [
      ["video_videos", source.videoId],
      ["video_sources", source.sourceId],
      ["video_clip_instances", input.clipId],
      ["video_export_manifests", input.exportManifestId],
    ]) {
      const request = readReference(table, id);
      // A preceding validation can return before this request is awaited.
      void request.catch(() => {});
      pendingReferences.set(table, request);
    }
  }
  const reference = (table, id) => pendingReferences.get(table) || readReference(table, id);
  if (source.videoId) {
    const video = await reference("video_videos", source.videoId);
    if (!video || video.match_id !== input.matchId) {
      return { ok: false, status: 400, reason: "The portable review video does not belong to this team and match." };
    }
  }
  if (source.sourceId) {
    const videoSource = await reference("video_sources", source.sourceId);
    if (!videoSource || videoSource.match_id !== input.matchId || (source.videoId && videoSource.video_id !== source.videoId)) {
      return { ok: false, status: 400, reason: "The portable review source does not match its team, match and video." };
    }
  }
  if (source.angleId) {
    const angle = await readReference("video_media_angles", source.angleId);
    if (!angle || angle.match_id !== input.matchId || (source.sourceId && angle.source_id !== source.sourceId)) {
      return { ok: false, status: 400, reason: "The portable review angle does not match its source." };
    }
  }
  if (input.presentationId) {
    const presentation = await readReference("video_presentations", input.presentationId);
    if (!presentation) return { ok: false, status: 400, reason: "The selected presentation does not belong to this team." };
  }
  let clip;
  if (input.clipId) {
    clip = await reference("video_clip_instances", input.clipId);
    if (!clip || clip.match_id !== input.matchId) {
      return { ok: false, status: 400, reason: "The selected clip does not belong to this team and match." };
    }
  }
  const presentationItemId = input.manifest.analysis?.presentationItemId;
  if (presentationItemId) {
    const item = await readReference("video_presentation_items", presentationItemId);
    if (!item || (input.presentationId && item.presentation_id !== input.presentationId)
      || (input.clipId && item.clip_instance_id !== input.clipId)) {
      return { ok: false, status: 400, reason: "The presentation item does not match this portable review." };
    }
  }
  if (input.exportManifestId) {
    const exported = await reference("video_export_manifests", input.exportManifestId);
    if (!exported || exported.match_id !== input.matchId || exported.output_sha256 !== input.sha256
      || exported.manifest_sha256 !== input.sourceManifestSha256) {
      return { ok: false, status: 400, reason: "The central export manifest does not match this rendered review." };
    }
    if (playerClip && !matchesPlayerClipExport(input, clip, exported)) {
      return { ok: false, status: 400, reason: "Render the selected 20–30 second clip again before sharing." };
    }
  }
  return { ok: true };
}

async function portableOwnerQuota(input, readRows = selectRows) {
  const params = buildTeamParams(input.scope);
  const now = new Date(Date.now()).toISOString();
  params.set("owner_id", `eq.${input.scope.actorId}`);
  params.set("status", "in.(uploading,ready)");
  params.set("or", `(status.eq.ready,and(status.eq.uploading,upload_expires_at.gt.${now}))`);
  params.set("select", "size_bytes");
  params.set("limit", String(MAX_OWNER_ACTIVE_ASSETS));
  const result = await readRows("video_portable_media_assets", params);
  if (!result.ok) return result;
  const active = rowList(result);
  const usedBytes = active.reduce((total, row) => total + Math.max(0, Number(row.size_bytes) || 0), 0);
  if (active.length >= MAX_OWNER_ACTIVE_ASSETS || usedBytes + input.sizeBytes > MAX_OWNER_ACTIVE_BYTES) {
    return { ok: false, status: 429, reason: "Portable review quota reached. Revoke older reviews before publishing another." };
  }
  return { ok: true };
}

async function readyDuplicate(input) {
  const params = buildTeamParams(input.scope);
  params.set("owner_id", `eq.${input.scope.actorId}`);
  params.set("match_id", `eq.${input.matchId}`);
  params.set("sha256", `eq.${input.sha256}`);
  params.set("source_manifest_sha256", `eq.${input.sourceManifestSha256}`);
  params.set("status", "eq.ready");
  params.set("select", "id");
  params.set("limit", "1");
  const result = await selectRows("video_portable_media_assets", params);
  return result.ok ? { ok: true, row: rowResult(result) } : result;
}

module.exports = {
  portableOwnerQuota,
  readyDuplicate,
  validateReservationReferences,
};
