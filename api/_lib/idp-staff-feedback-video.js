const { handleStaffPlayerFeedback } = require("./idp-staff-player-feedback.js");
const { isUuid } = require("./leaderboard-contract.js");
const { buildTeamParams, selectRows } = require("./video-analysis-database-core.js");
const { exactPlayerViewRecipients, playerDeliveryAccess } = require("./video-analysis-player-delivery-database.js");
const {
  PLAYER_CLIP_DELIVERY, PORTABLE_MEDIA_BUCKET, canActorAccessPortableAsset, playerClipDurationMs, portableStoragePath,
} = require("./video-analysis-portable-contracts.js");
const { createPortablePlaybackUrl } = require("./video-analysis-portable-storage.js");

const fail = (status) => ({ status, payload: { ok: false, reason: "This video is unavailable." } });

function publicationParams(scope) {
  const params = buildTeamParams(scope);
  params.set("status", "eq.ready");
  params.set("visibility", "eq.targets");
  params.set("select", [
    "id,organization_id,team_id,owner_id,storage_path,storage_bucket,visibility,status,published_at",
    "clip_id,export_manifest_id,manifest,metadata",
    "targets:video_portable_media_share_targets!inner(asset_id,organization_id,team_id,target_id,target_type,access_level,status)",
  ].join(","));
  params.set("targets.status", "eq.active");
  return params;
}

function matchesPublication(asset, context, { scope, playerId, actor }) {
  return asset?.id === context.clipId && isUuid(asset.clip_id) && isUuid(asset.export_manifest_id)
    && asset.visibility === "targets" && asset.manifest?.delivery === PLAYER_CLIP_DELIVERY
    && asset.published_at && Date.parse(asset.published_at) === Date.parse(context.sharedAt)
    && asset.storage_bucket === PORTABLE_MEDIA_BUCKET && asset.storage_path === portableStoragePath(scope, asset.id)
    && Array.isArray(asset.targets) && exactPlayerViewRecipients(asset, asset.targets, scope).includes(playerId)
    && canActorAccessPortableAsset(asset, asset.targets, actor);
}

function validMoment(asset, context) {
  const duration = playerClipDurationMs(asset.manifest.range);
  return duration && Number.isSafeInteger(context.offsetMs) && context.offsetMs >= 0 && context.offsetMs <= duration;
}

// Only enrich the staff UI response. The feedback RPC identifies a publication,
// whereas the staff Clip Bank links to the original clip instance.
async function handleProfileFeedback(request, {
  readFeedback = handleStaffPlayerFeedback, readAccess = playerDeliveryAccess, readRows = selectRows,
} = {}) {
  const result = await readFeedback(request);
  if (result.status !== 200) return result;
  const entries = result.payload.feedback || (result.payload.entry ? [result.payload.entry] : []);
  const contexts = entries.map(entry => entry.context).filter(context =>
    context?.kind === "video" && context.available === true && isUuid(context.clipId));
  if (!contexts.length) return result;
  const { query, actor } = request;
  const playerId = query.get("playerId").trim();
  try {
    const access = await readAccess(actor, { includeTeamShared: true, requirePrimaryTeam: true });
    if (!access.ok || !access.rosterIds.has(playerId)) return result;
    const { scope } = access;
    const ids = [...new Set(contexts.map(context => context.clipId))];
    const params = publicationParams(scope);
    params.set("id", `in.(${ids.join(",")})`);
    params.set("limit", String(ids.length));
    const rows = await readRows("video_portable_media_assets", params);
    if (!rows.ok || !Array.isArray(rows.payload)) return result;
    const byId = new Map(rows.payload.map(asset => [asset.id, asset]));
    for (const context of contexts) {
      const asset = byId.get(context.clipId);
      if (matchesPublication(asset, context, { scope, playerId, actor }) && validMoment(asset, context)) {
        context.clipInstanceId = asset.clip_id;
      }
    }
  } catch {
    // A failed lookup must not hide a reflection or turn a saved reply into a retry.
  }
  return result;
}

// The caller only chooses a feedback entry. Never use a client-supplied clip,
// storage path, time, or grant to authorize Staff playback.
async function handleStaffFeedbackVideo({ actor, query, body }, {
  readFeedback = handleStaffPlayerFeedback, readAccess = playerDeliveryAccess,
  readRows = selectRows, sign = createPortablePlaybackUrl,
} = {}) {
  const playerId = query.get("playerId");
  if (query.size !== 2 || query.get("action") !== "player-feedback-video" || !playerId
    || playerId.trim() !== playerId || typeof body?.id !== "string" || body.id.trim() !== body.id
    || !isUuid(body.id) || Object.keys(body).length !== 1) return fail(400);

  try {
    const feedback = await readFeedback({ actor, query: new URLSearchParams({ action: "player-feedback", playerId }) });
    if (feedback.status !== 200) return fail(feedback.status);
    const context = feedback.payload.feedback.find(entry => entry.id === body.id)?.context;
    if (context?.kind !== "video" || context.available !== true || !isUuid(context.clipId)) return fail(404);

    const access = await readAccess(actor, { includeTeamShared: true, requirePrimaryTeam: true });
    if (!access.ok || !access.rosterIds.has(playerId)) return fail(access.status === 503 ? 503 : 403);
    const { scope } = access;
    const params = publicationParams(scope);
    params.set("id", `eq.${context.clipId}`);
    params.set("limit", "1");
    const result = await readRows("video_portable_media_assets", params);
    if (!result.ok || !Array.isArray(result.payload)) return fail(503);
    const [asset] = result.payload;
    if (!matchesPublication(asset, context, { scope, playerId, actor })) return fail(403);
    if (!validMoment(asset, context)) return fail(404);

    const signed = await sign(asset.storage_path, 300, false);
    if (!signed.ok || !signed.payload?.url) return fail(503);
    return { status: 200, payload: { ok: true, url: signed.payload.url, offsetMs: context.offsetMs } };
  } catch {
    return fail(503);
  }
}

module.exports = { handleStaffFeedbackVideo, handleProfileFeedback };
