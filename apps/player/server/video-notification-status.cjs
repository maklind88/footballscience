const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { selectRows } = require("../../../api/_lib/video-analysis-database-core.js");
const { PLAYER_CLIP_SCOPE, PORTABLE_MEDIA_BUCKET, portableStoragePath } =
  require("../../../api/_lib/video-analysis-portable-contracts.js");
const { playerConfig } = require("./player-access.cjs");
const { createShareNotificationStatus, readNotificationLinks } = require("./share-notification-status.cjs");
const { assetTable, isPlayerClip, videoParams } = require("./video.cjs");

const profileBatchSize = 48;

function playableShares(rows, since, now) {
  const byPlayer = new Map();
  for (const row of rows) {
    const published = Date.parse(row?.published_at);
    if (!isUuid(row?.id) || row.id.length !== 36 || !Number.isFinite(published) || published < since || published > now
      || !Array.isArray(row.recipient)
      || row.storage_bucket !== PORTABLE_MEDIA_BUCKET || row.storage_path !== portableStoragePath(PLAYER_CLIP_SCOPE, row.id)) continue;
    for (const rosterId of new Set(row.recipient.map((recipient) => recipient?.target_id))) {
      if (typeof rosterId !== "string" || !isPlayerClip(row, rosterId)) continue;
      if (!byPlayer.has(rosterId)) byPlayer.set(rosterId, []);
      byPlayer.get(rosterId).push({ clipId: row.id, published, ownerId: row.owner_id });
    }
  }
  return byPlayer;
}

async function readRecipients(playerIds, shares, queryRows, readRoster, rpc) {
  const links = await readNotificationLinks(playerIds, queryRows);
  const candidates = links.filter((link) => shares.has(link.player_id));
  if (!candidates.length) return [];
  const roster = new Set((await readRoster()).map(({ id }) => id));
  const deliveries = await Promise.all(candidates.filter(({ player_id }) => roster.has(player_id)).map(async (link) => {
    const { user_id: playerId, player_id: rosterId, linked_at: linkedAt } = link;
    // No dated Wellness or RPE rows are needed for this account eligibility check.
    const account = await rpc("read_performance_player_portal", { p_user_id: playerId, p_week: null });
    if (account?.playerId !== rosterId || account.demo !== false) return [];
    return shares.get(rosterId).filter(({ published }) => published >= Date.parse(linkedAt)).map(({ clipId, published, ownerId }) => ({
      clipId, playerId, sharedAt: new Date(published).toISOString(), ownerId,
    }));
  }));
  return deliveries.flat().sort((left, right) => left.sharedAt.localeCompare(right.sharedAt)).slice(0, 256);
}

function normalizeSenderName(value) {
  if (typeof value !== "string" || value.length > 128 || /[^\p{L}\p{M}\p{Zs}.'’‐‑-]/u.test(value)) return undefined;
  const name = value.normalize("NFC").replace(/\p{Zs}+/gu, " ").trim();
  const namePart = /^\p{L}[\p{L}\p{M}]*(?:['’‐‑-]\p{L}[\p{L}\p{M}]*)*$/u;
  const initial = /^\p{L}\p{M}*\.$/u;
  return [...name].length <= 64 && name.split(" ").every(part => namePart.test(part) || initial.test(part)) ? name : undefined;
}

async function readSenderProfiles(ownerIds, queryRows) {
  try {
    const profiles = await queryRows("platform_user_profiles", new URLSearchParams({
      select: "user_id,display_name,first_name,last_name,status,deleted_at",
      user_id: `in.(${ownerIds.join(",")})`, status: "eq.active", deleted_at: "is.null",
      limit: String(ownerIds.length),
    }));
    return profiles.ok && Array.isArray(profiles.payload) ? profiles.payload : [];
  } catch {
    // The clip can still be announced with the generic copy when profile lookup fails.
    return [];
  }
}

async function labelShares(shares, queryRows) {
  const ownerIds = [...new Set(shares.map(({ ownerId }) => ownerId)
    .filter(id => isUuid(id) && id.length === 36).map(id => id.toLowerCase()))];
  const names = new Map();
  for (let offset = 0; offset < ownerIds.length; offset += profileBatchSize) {
    const batch = ownerIds.slice(offset, offset + profileBatchSize);
    const profiles = await readSenderProfiles(batch, queryRows);
    for (const profile of profiles) {
      if (!batch.includes(profile?.user_id) || profile.status !== "active" || profile.deleted_at !== null) continue;
      const name = normalizeSenderName(profile.display_name)
        ?? normalizeSenderName([profile.first_name, profile.last_name].join(" "));
      if (name) names.set(profile.user_id, name);
    }
  }
  return shares.map(({ ownerId, ...share }) => {
    const coachName = names.get(typeof ownerId === "string" ? ownerId.toLowerCase() : undefined);
    return coachName ? { ...share, coachName } : share;
  });
}

function createVideoNotificationStatus({ env = process.env, config = () => playerConfig(env), queryRows = selectRows,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }), rpc = callCheckinRpc, now = () => new Date() } = {}) {
  return createShareNotificationStatus({
    env, config, now, authorizationMessage: "Video notification authorization is required.",
    async readShares({ since, playerIds }, current) {
      const rows = await queryRows(assetTable, videoParams(null, null, { since, until: current.toISOString() }));
      if (!rows.ok || !Array.isArray(rows.payload)) throw new Error("Player video notifications unavailable.");
      const candidates = playableShares(rows.payload, Date.parse(since), Number(current));
      const shares = candidates.size ? await readRecipients(playerIds, candidates, queryRows, readRoster, rpc) : [];
      return labelShares(shares, queryRows);
    },
  });
}

module.exports = { createVideoNotificationStatus, status: createVideoNotificationStatus() };
