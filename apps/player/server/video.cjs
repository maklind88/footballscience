const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { projectPlayerModules } = require("../../../api/_lib/player-profile.js");
const { guardApiRequest } = require("../../../api/_lib/platform-security.js");
const { sendJson } = require("../../../api/_lib/supabase-admin.js");
const { buildTeamParams, selectRows } = require("../../../api/_lib/video-analysis-database-core.js");
const { MAX_PLAYER_CLIP_BYTES, PLAYER_CLIP_DELIVERY, PLAYER_CLIP_SCOPE, PORTABLE_MEDIA_BUCKET, normalizePlayerClipCoachMessage, playerClipDurationMs, portableStoragePath } =
  require("../../../api/_lib/video-analysis-portable-contracts.js");
const { createPortablePlaybackUrl } = require("../../../api/_lib/video-analysis-portable-storage.js");
const { playerClipAdaptiveIndex } = require("../../../api/_lib/video-analysis-player-adaptive.js");
const { authorizationHeader, playerRoute, readBoundPlayer, rejectPlayer } = require("./player-access.cjs");
const { relayAuth } = require("./session-relay.cjs");
const { libraryDetails, libraryOwner } = require("./video-library.cjs");
const { readSenderNames } = require("./video-senders.cjs");

const unavailable = "Player videos are temporarily unavailable. Try again.";
const assetTable = "video_portable_media_assets";
const targetTable = "video_portable_media_share_targets";
const clipBankMetadataWaitMs = 2_000;

function videoParams(playerId, id, publicationWindow, library = false, includeArchive = false) {
  const query = buildTeamParams(PLAYER_CLIP_SCOPE);
  const recipientColumns = "asset_id,organization_id,team_id,target_type,target_id,status,access_level,archived_at,player_archived_at"
    + (library ? ",player_viewed_at" : "");
  const columns = ["id", "organization_id", "team_id", "clip_id", "match_id", "export_manifest_id", "title", "published_at",
    "status", "archived_at", "revoked_at", "visibility", "size_bytes", "manifest", `recipient:${targetTable}!inner(${recipientColumns})`];
  if (id || publicationWindow) columns.push("storage_bucket", "storage_path");
  if (!id) columns.push("owner_id");
  query.set("select", columns.join(","));
  query.set("status", "eq.ready");
  query.set("revoked_at", "is.null");
  query.set("archived_at", "is.null");
  query.set("recipient.archived_at", "is.null");
  if (!includeArchive || !id) query.set("recipient.player_archived_at", "is.null");
  query.set("visibility", "eq.targets");
  query.set("clip_id", "not.is.null");
  query.set("export_manifest_id", "not.is.null");
  query.set("manifest->>delivery", `eq.${PLAYER_CLIP_DELIVERY}`);
  query.set("recipient.organization_id", `eq.${PLAYER_CLIP_SCOPE.organizationId}`);
  query.set("recipient.team_id", `eq.${PLAYER_CLIP_SCOPE.teamId}`);
  query.set("recipient.target_type", "eq.player");
  if (playerId) query.set("recipient.target_id", `eq.${playerId}`);
  query.set("recipient.status", "eq.active");
  query.set("recipient.access_level", "eq.view");
  query.set("limit", id ? "1" : publicationWindow ? "200" : "60");
  if (id) query.set("id", `eq.${id}`);
  else query.set("order", "published_at.desc,id.desc");
  if (publicationWindow) {
    query.append("published_at", `gte.${publicationWindow.since}`);
    query.append("published_at", `lte.${publicationWindow.until}`);
  }
  return query;
}

function isPlayerClip(row, playerId, includeArchive = false) {
  return row?.organization_id === PLAYER_CLIP_SCOPE.organizationId && row.team_id === PLAYER_CLIP_SCOPE.teamId &&
    isUuid(row.id) && isUuid(row.clip_id) && isUuid(row.export_manifest_id) && row.status === "ready" &&
    row.revoked_at == null && row.archived_at == null &&
    row.visibility === "targets" && row.manifest?.delivery === PLAYER_CLIP_DELIVERY &&
    playerClipDurationMs(row.manifest.range) > 0 && typeof row.title === "string" && row.title.trim() &&
    typeof row.published_at === "string" && Number.isFinite(Date.parse(row.published_at)) &&
    Array.isArray(row.recipient) && row.recipient.some((target) => target?.asset_id === row.id &&
      target.organization_id === row.organization_id && target.team_id === row.team_id && target.target_type === "player" &&
      target.archived_at == null && (includeArchive || target.player_archived_at == null) &&
      target.target_id === playerId && target.status === "active" && target.access_level === "view");
}

// Use the tagged moment, not the padded start of the exported video.
function focusMatchForClip(clip, clipId) {
  const active = (row) => row?.organization_id === PLAYER_CLIP_SCOPE.organizationId &&
    row.team_id === PLAYER_CLIP_SCOPE.teamId && row.status === "active" && row.archived_at === null;
  if (!active(clip) || clip.id !== clipId || !Number.isSafeInteger(clip.start_ms) || clip.start_ms < 0 ||
    !active(clip.match) || !isUuid(clip.match_id) || clip.match_id !== clip.match.id) return null;
  const title = typeof clip.match.title === "string" ? clip.match.title.trim() : "";
  if (!title || title.length > 180 || /[\\/\x00-\x1f]|\.(?:mp4|m4v|mov|mkv|avi|webm|m3u8)\b/i.test(title)) return null;
  return { id: clip.match_id, title, startMs: clip.start_ms };
}

async function readClipBankMetadata(assets, playerId, userId, queryRows, rpc) {
  const metadata = new Map();
  if (!assets.length) return metadata;
  const clipIds = new Set(assets.map((asset) => asset.clip_id));
  let timeout;
  try {
    const { canEditIdpClipPrinciples, IDP_CLIP_PRINCIPLE_IDS_KEY, idpClipPrincipleActiveStatuses, idpClipPrincipleTitles } =
      await import("../../../src/modules/idp/idp-clip-principles.mjs");
    const query = buildTeamParams(PLAYER_CLIP_SCOPE);
    const fields = `clip_instance_id,organization_id,team_id,player_id,status,deleted_at,linked_focus_id,principle_ids:metadata->${IDP_CLIP_PRINCIPLE_IDS_KEY}`;
    const sourceColumns = "id,organization_id,team_id,status,archived_at";
    const withMatch = assets.some((asset) => asset.title.trim() === "Match clip");
    query.set("select", withMatch
      ? `${fields},clip:video_clip_instances(${sourceColumns},start_ms,match_id,match:video_matches(${sourceColumns},title))`
      : fields);
    query.set("clip_instance_id", `in.(${[...clipIds].join(",")})`);
    query.set("player_id", `eq.${playerId}`);
    query.set("status", `in.(${idpClipPrincipleActiveStatuses.map((status) => JSON.stringify(status)).join(",")})`);
    query.set("deleted_at", "is.null");
    query.set("limit", String(clipIds.size));
    const deadline = new Promise((resolve) => { timeout = setTimeout(resolve, clipBankMetadataWaitMs); });
    let result = await Promise.race([queryRows("idp_clip_bank_items", query), deadline]);
    if (withMatch && result && !result.ok) {
      // Keep focus links and principles available if embedded relationships are unavailable.
      query.set("select", fields);
      result = await Promise.race([queryRows("idp_clip_bank_items", query), deadline]);
    }
    if (!result?.ok || !Array.isArray(result.payload)) return metadata;
    const linkedFocuses = new Map();
    for (const row of result.payload) {
      if (row?.organization_id !== PLAYER_CLIP_SCOPE.organizationId || row.team_id !== PLAYER_CLIP_SCOPE.teamId
        || row.player_id !== playerId || !clipIds.has(row.clip_instance_id) || row.deleted_at !== null
        || !canEditIdpClipPrinciples(row.status)) continue;
      const titles = idpClipPrincipleTitles(row.principle_ids);
      if (titles.length) metadata.set(row.clip_instance_id, { principles: titles });
      if (isUuid(row.linked_focus_id)) linkedFocuses.set(row.clip_instance_id, row);
    }
    if (linkedFocuses.size) {
      // A clip assignment alone does not grant access to its focus. Reuse the player's visible publications.
      const source = await Promise.race([
        rpc("read_courage_player_profile_modules", { p_user_id: userId, p_week: null }), deadline,
      ]);
      const modules = projectPlayerModules(source, playerId, new Map());
      const visible = new Set((modules?.developmentSharing?.focuses || [])
        .filter((focus) => Number.isFinite(Date.parse(focus.publishedAt))).map((focus) => focus.id));
      for (const [clipId, row] of linkedFocuses) {
        const focusId = row.linked_focus_id;
        if (visible.has(focusId)) {
          metadata.set(clipId, { ...metadata.get(clipId), focusId, match: focusMatchForClip(row.clip, clipId) });
        }
      }
    }
  } catch {
    // An optional Clip Bank lookup must not hide otherwise playable shared videos.
  } finally {
    clearTimeout(timeout);
  }
  return metadata;
}

async function videoSenders(eligible, queryRows) {
  // Each delivery belongs to the staff member who shared it, not the source clip's author.
  let timer;
  try {
    return await Promise.race([
      readSenderNames(eligible.map(row => row.owner_id), queryRows),
      new Promise(resolve => { timer = setTimeout(() => resolve(new Map()), clipBankMetadataWaitMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function videoQuality(row) {
  // Recheck the stored projection. An old or damaged index must not hide the playable MP4.
  if (row.size_bytes > MAX_PLAYER_CLIP_BYTES) return {};
  const adaptive = playerClipAdaptiveIndex(row.manifest.adaptive, row.size_bytes, playerClipDurationMs(row.manifest.range));
  return adaptive ? { adaptive } : {};
}

function playerVideoMetadata(row, { principles, focusId, match } = {}) {
  const durationMs = playerClipDurationMs(row.manifest.range);
  const coachMessage = normalizePlayerClipCoachMessage(row.manifest.coachMessage);
  return {
    id: row.id,
    title: row.title.trim().slice(0, 180),
    sharedAt: new Date(row.published_at).toISOString(),
    durationSeconds: Math.round(durationMs / 1000),
    ...(durationMs % 1000 ? { durationMs } : {}),
    ...videoQuality(row),
    ...(coachMessage ? { coachMessage } : {}),
    ...(principles?.length ? { principles } : {}),
    ...(focusId ? { focusId } : {}),
    ...(match && row.title.trim() === "Match clip" && row.match_id === match.id
      ? { focusMatch: { title: match.title, startMs: match.startMs } } : {}),
  };
}

function hasPlayableVideoStorage(row) {
  return row?.storage_bucket === PORTABLE_MEDIA_BUCKET && row.storage_path === portableStoragePath(PLAYER_CLIP_SCOPE, row.id);
}

function playbackUrl(value, path, config) {
  const signed = new URL(value);
  const query = [...signed.searchParams.keys()];
  if (signed.origin !== config.url || signed.pathname !== `/storage/v1/object/sign/${PORTABLE_MEDIA_BUCKET}/${path}` ||
    signed.username || signed.password || signed.hash || query.length !== 1 || query[0] !== "token" ||
    !/^[A-Za-z0-9._~-]+$/.test(signed.searchParams.get("token") || "")) throw new Error("Invalid player playback URL.");
  return signed.toString();
}

function createVideoHandler({ playback = false, config, bind = readBoundPlayer, queryRows = selectRows, rpc = callCheckinRpc,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }), sign = createPortablePlaybackUrl,
  secret = () => process.env.PLAYER_SESSION_RELAY_SECRET } = {}) {
  return playerRoute(["GET"], async (req, res, target) => {
    const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
    const url = new URL(req.url, "http://localhost");
    const library = !playback && url.searchParams.get("library") === "1";
    if (library && !relayAuth(req.headers?.["x-football-science-session-relay"], secret())) return fail(403, unavailable);
    const id = playback || library ? url.searchParams.get("id") : null;
    if (library && id !== null && (!isUuid(id) || url.searchParams.getAll("id").length !== 1)) return fail(400, "Choose a valid video.");
    if (playback) {
      if (!relayAuth(req.headers?.["x-football-science-session-relay"], secret())) return fail(403, unavailable);
      if (!isUuid(id) || url.searchParams.getAll("id").length !== 1) return fail(400, "Choose a valid video.");
    }
    const { actor, playerId, demo, status } = await bind(authorizationHeader(req));
    if (!actor) return rejectPlayer(res, status);
    if (!guardApiRequest(req, res, { route: "/api/performance-rpe", actor, enforcePermission: false }).ok) return;
    const notFound = () => fail(404, "This video is unavailable.");
    if (demo) return playback ? notFound() : sendJson(res, 200, { ok: true, videos: [] });
    if (!(await readRoster()).some((player) => player.id === playerId)) return rejectPlayer(res);
    // Only direct playback may resolve an archived delivery. Feeds, push,
    // preference writes and view receipts always use the active grant filter.
    const direct = Boolean(id && playback);
    const read = await queryRows(assetTable, videoParams(playerId, id, undefined, library, direct));
    if (!read.ok || !Array.isArray(read.payload)) return fail(503, unavailable);
    const eligible = read.payload.filter((row) => (!id || row.id === id) && isPlayerClip(row, playerId, direct));
    if (direct && eligible.some(row => !isPlayerClip(row, playerId))) {
      const allowed = await rpc("can_play_archived_player_video", {
        p_user_id: actor.id, p_player_id: playerId, p_asset_id: id,
      });
      if (allowed !== true) return notFound();
    }
    if (!playback) {
      const [metadata, details, senders] = id ? [new Map(), new Map(), new Map()] : await Promise.all([
        readClipBankMetadata(eligible, playerId, actor.id, queryRows, rpc),
        library ? libraryDetails(eligible, playerId, queryRows) : new Map(),
        videoSenders(eligible, queryRows),
      ]);
      const videos = eligible.map(row => {
        const coachName = senders.get(typeof row.owner_id === "string" ? row.owner_id.toLowerCase() : undefined);
        return {
          ...playerVideoMetadata(row, metadata.get(row.clip_id)), ...details.get(row.id),
          ...(coachName ? { coachName } : {}),
        };
      });
      // Only the authenticated Sites relay receives the account / recipient pair.
      return sendJson(res, 200, { ok: true, ...(library ? { videoOwner: libraryOwner(actor, playerId) } : {}), videos });
    }
    const row = eligible.find((video) => video.id === id);
    if (!hasPlayableVideoStorage(row)) return notFound();
    const path = row.storage_path;
    const signed = await sign(path, 60, false);
    if (!signed.ok) return fail(503, unavailable);
    return sendJson(res, 200, { ok: true, url: playbackUrl(signed.payload?.url, path, target), ...videoQuality(row) });
  }, { config });
}

module.exports = {
  assetTable, createVideoHandler, hasPlayableVideoStorage, isPlayerClip, videoParams,
  listPlayerVideos: createVideoHandler(),
  openPlayerVideo: createVideoHandler({ playback: true }),
};
