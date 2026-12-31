const { randomUUID } = require("node:crypto");
const {
  actorScope,
  buildTeamParams,
  insertRow,
  normalizeText,
  normalizeUuid,
  patchRows,
  selectRows,
} = require("./video-analysis-database-core.js");
const {
  PORTABLE_MEDIA_BUCKET,
  PLAYER_CLIP_DELIVERY,
  PLAYER_UNIT_SHARE_MODE,
  canActorAccessPortableAsset,
  normalizePortableReservation,
  portableAssetClient,
  portableAccessForActor,
  portableStoragePath,
} = require("./video-analysis-portable-contracts.js");
const {
  portableOwnerQuota,
  readyDuplicate,
  validateReservationReferences,
} = require("./video-analysis-portable-governance.js");
const {
  exactPlayerViewRecipients,
  playerDeliveryAccess,
  recipientIdOf,
  unitDeliveryMetadata,
  validatePlayerClipResume,
} = require("./video-analysis-player-delivery-database.js");
const {
  createPortablePlaybackUrl,
  createPortableUpload,
  ensurePlayerClipBucket,
  ensurePortableMediaBucket,
  portableObjectInfo,
  removePortableObject,
} = require("./video-analysis-portable-storage.js");

const { attachPlayerArchiveControls } = require("./video-analysis-player-archive.js");
const VIDEO_ANALYSIS_SCHEMA = "footballscience-video-analysis-v2";

function rowList(result = {}) {
  return result.ok && Array.isArray(result.payload) ? result.payload : [];
}

function rowResult(result = {}) {
  return rowList(result)[0] || null;
}

function assetParams(assetId, scope) {
  const params = buildTeamParams(scope);
  params.set("id", `eq.${assetId}`);
  params.set("select", "*");
  params.set("limit", "1");
  return params;
}

async function findAsset(assetId, actor) {
  const id = normalizeUuid(assetId);
  if (!id) return { ok: false, status: 400, reason: "A valid portable review id is required." };
  const result = await selectRows("video_portable_media_assets", assetParams(id, actorScope(actor)));
  if (!result.ok) return result;
  const asset = rowResult(result);
  return asset ? { ok: true, asset } : { ok: false, status: 404, reason: "Portable review not found." };
}

async function targetsForAssets(assetIds = [], scope = {}) {
  if (!assetIds.length) return { ok: true, targets: [] };
  const params = buildTeamParams(scope);
  params.set("asset_id", `in.(${assetIds.join(",")})`);
  params.set("status", "eq.active");
  params.set("select", "*");
  params.set("limit", "1000");
  const result = await selectRows("video_portable_media_share_targets", params);
  return result.ok ? { ok: true, targets: rowList(result) } : result;
}

async function markAsset(asset, status, metadata = {}, expectedStatus = "") {
  const scope = { organizationId: asset.organization_id, teamId: asset.team_id };
  const params = assetParams(asset.id, scope);
  params.delete("select");
  params.delete("limit");
  if (expectedStatus) {
    params.set("status", `eq.${expectedStatus}`);
    if (status === "ready") params.set("upload_expires_at", `gt.${new Date(Date.now()).toISOString()}`);
  }
  return patchRows("video_portable_media_assets", params, {
    status,
    metadata: { ...(asset.metadata || {}), ...metadata },
    ...(status === "ready" ? { published_at: new Date().toISOString() } : {}),
    ...(status === "revoked" ? { revoked_at: new Date().toISOString() } : {}),
  });
}

async function insertTargets(asset, targets = [], actor = {}) {
  const rows = targets.map((target) => ({
    organization_id: asset.organization_id,
    team_id: asset.team_id,
    asset_id: asset.id,
    target_type: target.targetType,
    target_id: target.targetId,
    access_level: target.accessLevel,
    status: "active",
    created_by: actor.id,
  }));
  if (asset.manifest?.shareMode === PLAYER_UNIT_SHARE_MODE) {
    const result = await insertRow("video_portable_media_share_targets", rows);
    if (!result.ok) return result;
    const saved = rowList(result);
    if (!exactPlayerViewRecipients(asset, saved, actorScope(actor)).length) {
      return { ok: false, status: 409, reason: "The selected Unit clip recipients could not be confirmed." };
    }
    return { ok: true, targets: saved };
  }
  const saved = [];
  for (const row of rows) {
    const result = await insertRow("video_portable_media_share_targets", row);
    if (!result.ok) return result;
    saved.push(...rowList(result));
  }
  return { ok: true, targets: saved };
}

async function readyPlayerClip(input, actor, assetId) {
  const match = await findAsset(assetId, actor);
  if (!match.ok) return match;
  const asset = match.asset;
  if (asset.status !== "ready" || asset.owner_id !== input.scope.actorId || asset.visibility !== "targets" || asset.manifest?.delivery !== PLAYER_CLIP_DELIVERY ||
    asset.clip_id !== input.clipId || asset.manifest.shareMode !== input.manifest.shareMode ||
    asset.manifest.coachMessage !== input.manifest.coachMessage) return null;
  const recipients = await targetsForAssets([asset.id], input.scope);
  if (!recipients.ok) return recipients;
  const confirmed = exactPlayerViewRecipients(asset, recipients.targets, input.scope);
  const requested = input.targets.map((target) => target.targetId).sort();
  if (confirmed.length !== requested.length || !confirmed.every((id, index) => id === requested[index])) return null;
  return { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, asset: portableAssetClient(asset, recipients.targets, actor), upload: null } };
}

async function reservePortableMedia(payload = {}, actor = {}) {
  let input;
  try {
    input = normalizePortableReservation(payload, actor);
  } catch (error) {
    return { ok: false, status: error.status || 400, reason: error.message };
  }
  const references = await validateReservationReferences(input, actor);
  if (!references.ok) return references;
  const playerClip = input.manifest.delivery === PLAYER_CLIP_DELIVERY;
  if (!playerClip) {
    const quota = await portableOwnerQuota(input);
    if (!quota.ok) return quota;
  }
  const duplicate = await readyDuplicate(input);
  if (!duplicate.ok) return duplicate;
  if (duplicate.row) {
    if (playerClip) {
      const ready = await readyPlayerClip(input, actor, duplicate.row.id);
      if (ready) return ready;
    }
    return { ok: false, status: 409, reason: "This exact rendered review is already published." };
  }
  if (playerClip) {
    const quota = await portableOwnerQuota(input);
    if (!quota.ok) return quota;
  }
  const bucket = playerClip ? await ensurePlayerClipBucket(input.sizeBytes) : await ensurePortableMediaBucket();
  if (!bucket.ok) return { ok: false, status: bucket.status || 503, reason: bucket.reason || "Portable media storage is unavailable." };
  const id = randomUUID();
  const storagePath = portableStoragePath(input.scope, id);
  const uploadExpiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const inserted = await insertRow("video_portable_media_assets", {
    id,
    organization_id: input.scope.organizationId,
    team_id: input.scope.teamId,
    match_id: input.matchId,
    presentation_id: input.presentationId || null,
    clip_id: input.clipId || null,
    export_manifest_id: input.exportManifestId || null,
    owner_id: input.scope.actorId,
    title: input.title,
    file_name: input.fileName,
    mime_type: "video/mp4",
    size_bytes: input.sizeBytes,
    sha256: input.sha256,
    manifest_sha256: input.manifestSha256,
    source_manifest_sha256: input.sourceManifestSha256,
    storage_bucket: PORTABLE_MEDIA_BUCKET,
    storage_path: storagePath,
    visibility: input.visibility,
    status: "uploading",
    upload_expires_at: uploadExpiresAt,
    manifest: input.manifest,
    metadata: { uploadProtocol: "tus-1.0", portableSchema: "football-science-portable-review-v1", ...unitDeliveryMetadata(input) },
  });
  if (!inserted.ok) return inserted;
  const asset = rowResult(inserted);
  const targetResult = await insertTargets(asset, input.targets, actor);
  if (!targetResult.ok) {
    await markAsset(asset, "failed", { failureStage: "share-targets" });
    return targetResult;
  }
  const signed = await createPortableUpload(storagePath);
  if (!signed.ok) {
    await markAsset(asset, "failed", { failureStage: "upload-reservation" });
    return signed;
  }
  return {
    ok: true,
    payload: {
      schema: VIDEO_ANALYSIS_SCHEMA,
      asset: portableAssetClient(asset, targetResult.targets, actor),
      upload: {
        assetId: asset.id,
        endpoint: signed.payload.endpoint,
        token: signed.payload.token,
        bucket: PORTABLE_MEDIA_BUCKET,
        objectPath: storagePath,
        expectedBytes: input.sizeBytes,
        sha256: input.sha256,
        expiresAt: uploadExpiresAt,
      },
    },
  };
}

function objectSize(value = {}) {
  const size = Object.hasOwn(value, "size")
    ? value.size
    : value.metadata?.size ?? value.metadata?.contentLength ?? value.metadata?.content_length;
  return Number(size) || 0;
}

function objectMime(value = {}) {
  const mimeType = Object.hasOwn(value, "content_type")
    ? value.content_type
    : value.mimetype || value.mimeType || value.contentType || value.metadata?.mimetype || value.metadata?.contentType;
  return normalizeText(mimeType, 120).toLowerCase();
}

async function completedAssetResponse(asset, actor) {
  const targets = await targetsForAssets([asset.id], actorScope(actor));
  return targets.ok
    ? { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, asset: portableAssetClient(asset, targets.targets, actor) } }
    : targets;
}

function playerClipVerificationUnavailable() {
  return { ok: false, status: 503, reason: "The player clip could not be verified yet. Try again." };
}

function playerClipReservationExpired(asset) {
  const expiresAt = Date.parse(asset.upload_expires_at);
  return !Number.isFinite(expiresAt) || expiresAt <= Date.now();
}

function expiredUploadResponse() {
  return { ok: false, status: 410, reason: "The portable upload reservation expired." };
}

function isMissingPlayerClipObject(info) {
  const code = info.payload?.code || info.payload?.error;
  const message = info.payload?.message || "";
  const notFound = info.status === 404 || Number(info.payload?.statusCode ?? info.payload?.httpStatusCode) === 404;
  return code === "NoSuchKey" || (notFound && (/^object not found\.?$/i.test(message) || (!code && !/bucket|tenant/i.test(message))));
}

async function reconcilePlayerClipCompletion(assetId, actor) {
  const found = await findAsset(assetId, actor).catch(playerClipVerificationUnavailable);
  if (!found.ok) return found;
  const { asset } = found;
  if (asset.status === "ready") return completedAssetResponse(asset, actor);
  if (asset.status === "uploading") {
    return playerClipReservationExpired(asset) ? expiredUploadResponse() : playerClipVerificationUnavailable();
  }
  return { ok: false, status: 409, reason: "This review is not waiting for an upload." };
}

async function failPlayerClipUpload(asset, actor, stage, failure) {
  const saved = await markAsset(asset, "failed", { failureStage: stage }, "uploading").catch(playerClipVerificationUnavailable);
  // A concurrent completion can win. Delete only after this request changes the row to failed.
  if (!rowResult(saved)) return reconcilePlayerClipCompletion(asset.id, actor);
  if (stage !== "upload-expired") await removePortableObject(asset.storage_path).catch(() => {});
  return failure;
}

async function completePlayerClip(asset, actor) {
  if (playerClipReservationExpired(asset)) return failPlayerClipUpload(asset, actor, "upload-expired", expiredUploadResponse());
  const info = await portableObjectInfo(asset.storage_path);
  if (playerClipReservationExpired(asset)) return failPlayerClipUpload(asset, actor, "upload-expired", expiredUploadResponse());
  if (!info.ok) {
    return isMissingPlayerClipObject(info)
      ? { ok: false, status: 425, reason: "The player clip upload has not reached storage yet." }
      : playerClipVerificationUnavailable();
  }
  const actualBytes = objectSize(info.payload);
  const mimeType = objectMime(info.payload);
  if (actualBytes !== Number(asset.size_bytes) || mimeType !== "video/mp4") {
    return failPlayerClipUpload(asset, actor, "object-verification", {
      ok: false, status: 409, reason: "The uploaded review failed its storage verification.",
    });
  }
  const saved = await markAsset(asset, "ready", {
    verifiedSizeBytes: actualBytes, verifiedMimeType: mimeType,
  }, "uploading").catch(playerClipVerificationUnavailable);
  const ready = rowResult(saved);
  if (ready) return completedAssetResponse(ready, actor);
  if (saved.payload?.code === "23505") {
    return failPlayerClipUpload(asset, actor, "duplicate-or-save-conflict", {
      ok: false, status: 409, reason: "This exact rendered review is already published.",
    });
  }
  return reconcilePlayerClipCompletion(asset.id, actor);
}

async function completePortableMedia(payload = {}, actor = {}) {
  const found = await findAsset(payload.assetId || payload.id, actor);
  if (!found.ok) return found;
  const { asset } = found;
  if (asset.owner_id !== actorScope(actor).actorId) return { ok: false, status: 403, reason: "Only the publisher can complete this review." };
  const playerClip = asset.manifest?.delivery === PLAYER_CLIP_DELIVERY;
  if (playerClip && asset.manifest.shareMode === PLAYER_UNIT_SHARE_MODE) {
    const scope = actorScope(actor);
    const recipients = await targetsForAssets([asset.id], scope);
    if (!recipients.ok) return recipients;
    if (!exactPlayerViewRecipients(asset, recipients.targets, scope).length) {
      return { ok: false, status: 409, reason: "The selected Unit clip recipients could not be confirmed." };
    }
  }
  if (playerClip && asset.status === "ready") return completedAssetResponse(asset, actor);
  if (asset.status !== "uploading") return { ok: false, status: 409, reason: "This review is not waiting for an upload." };
  if (playerClip) return completePlayerClip(asset, actor);
  if (Date.parse(asset.upload_expires_at) <= Date.now()) {
    await markAsset(asset, "failed", { failureStage: "upload-expired" });
    return { ok: false, status: 410, reason: "The portable upload reservation expired." };
  }
  const info = await portableObjectInfo(asset.storage_path);
  const actualBytes = info.ok ? objectSize(info.payload) : 0;
  const mimeType = info.ok ? objectMime(info.payload) : "";
  if (!info.ok || actualBytes !== Number(asset.size_bytes) || (mimeType && mimeType !== "video/mp4")) {
    await removePortableObject(asset.storage_path).catch(() => {});
    await markAsset(asset, "failed", { failureStage: "object-verification" });
    return { ok: false, status: 409, reason: "The uploaded review failed its storage verification." };
  }
  const saved = await markAsset(asset, "ready", { verifiedSizeBytes: actualBytes, verifiedMimeType: mimeType || "video/mp4" });
  if (!saved.ok) {
    await removePortableObject(asset.storage_path).catch(() => {});
    await markAsset(asset, "failed", { failureStage: "duplicate-or-save-conflict" }).catch(() => {});
    return { ok: false, status: saved.status || 409, reason: saved.reason || "The portable review could not be finalized." };
  }
  return completedAssetResponse(rowResult(saved), actor);
}

async function resumePlayerClipDelivery(payload = {}, actor = {}, { readRows = selectRows, ...accessDependencies } = {}) {
  const clipId = normalizeUuid(payload.clipId).toLowerCase();
  const assetId = normalizeUuid(payload.assetId).toLowerCase();
  const recipientId = recipientIdOf(payload.recipientId);
  if (!clipId || !assetId || !recipientId) {
    return { ok: false, status: 400, reason: "Choose a clip, recipient and existing delivery." };
  }
  const access = await playerDeliveryAccess(actor, accessDependencies);
  if (!access.ok) return access;
  const found = await findAsset(assetId, actor);
  if (!found.ok) return found;
  const { asset } = found;
  if (asset.owner_id !== access.scope.actorId || asset.clip_id !== clipId || asset.manifest?.delivery !== PLAYER_CLIP_DELIVERY) {
    return { ok: false, status: 404, reason: "This player clip delivery was not found." };
  }
  const recipients = await targetsForAssets([asset.id], access.scope);
  if (!recipients.ok) return recipients;
  const eligible = await validatePlayerClipResume({ clipId, recipientId, asset, targets: recipients.targets, access }, readRows);
  if (!eligible.ok) return eligible;
  if (asset.status === "ready") return completedAssetResponse(asset, actor);
  if (asset.status !== "uploading") {
    return { ok: false, status: 409, reason: "This player clip delivery needs a new upload." };
  }
  return completePlayerClip(asset, actor);
}

async function listPortableMedia(query = {}, actor = {}) {
  const scope = actorScope(actor);
  const params = buildTeamParams(scope);
  const matchId = normalizeUuid(query.matchId || query.match_id);
  params.set("select", "*");
  params.set("status", "eq.ready");
  params.set("order", "published_at.desc,id.desc");
  params.set("limit", "80");
  if (matchId) params.set("match_id", `eq.${matchId}`);
  const result = await selectRows("video_portable_media_assets", params);
  if (!result.ok) return result;
  const assets = rowList(result);
  const targetResult = await targetsForAssets(assets.map((asset) => asset.id), scope);
  if (!targetResult.ok) return targetResult;
  const grouped = Map.groupBy
    ? Map.groupBy(targetResult.targets, (target) => target.asset_id)
    : targetResult.targets.reduce((map, target) => map.set(target.asset_id, [...(map.get(target.asset_id) || []), target]), new Map());
  const visibleAssets = assets
    .filter((asset) => canActorAccessPortableAsset(asset, grouped.get(asset.id) || [], actor))
    .map((asset) => portableAssetClient(asset, grouped.get(asset.id) || [], actor));
  await attachPlayerArchiveControls(visibleAssets, grouped, actor);
  return { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, assets: visibleAssets } };
}

async function openPortableMedia(payload = {}, actor = {}) {
  const found = await findAsset(payload.assetId || payload.id, actor);
  if (!found.ok) return found;
  const targets = await targetsForAssets([found.asset.id], actorScope(actor));
  if (!targets.ok) return targets;
  const access = portableAccessForActor(found.asset, targets.targets, actor);
  if (!access.canView) {
    return { ok: false, status: 403, reason: "You do not have access to this portable review." };
  }
  if (payload.download === true && !access.canDownload) {
    return { ok: false, status: 403, reason: "This review was shared for playback only." };
  }
  const range = found.asset.manifest?.range || {};
  const reviewSeconds = Math.max(1, Math.ceil((Number(range.endMs) - Number(range.startMs)) / 1000));
  const expiresIn = payload.download === true
    ? 10 * 60
    : Math.min(2 * 60 * 60, Math.max(15 * 60, reviewSeconds + 15 * 60));
  const signed = await createPortablePlaybackUrl(found.asset.storage_path, expiresIn, payload.download === true);
  return signed.ok
    ? {
        ok: true,
        payload: {
          schema: VIDEO_ANALYSIS_SCHEMA,
          asset: portableAssetClient(found.asset, targets.targets, actor),
          playback: signed.payload,
        },
      }
    : signed;
}

async function revokePortableMedia(payload = {}, actor = {}) {
  const found = await findAsset(payload.assetId || payload.id, actor);
  if (!found.ok) return found;
  const scope = actorScope(actor);
  if (found.asset.owner_id !== scope.actorId) return { ok: false, status: 403, reason: "Only the publisher can revoke this review." };
  const removed = await removePortableObject(found.asset.storage_path);
  if (!removed.ok && removed.status !== 404) return removed;
  const saved = await markAsset(found.asset, "revoked", { revokedBy: scope.actorId });
  if (!saved.ok) return saved;
  const targetParams = buildTeamParams(scope);
  targetParams.set("asset_id", `eq.${found.asset.id}`);
  targetParams.set("status", "eq.active");
  await patchRows("video_portable_media_share_targets", targetParams, { status: "archived", archived_at: new Date().toISOString() });
  return { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, asset: portableAssetClient(rowResult(saved), [], actor) } };
}

module.exports = {
  completePortableMedia,
  listPortableMedia,
  openPortableMedia,
  reservePortableMedia,
  resumePlayerClipDelivery,
  revokePortableMedia,
};
