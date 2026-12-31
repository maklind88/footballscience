const { isUuid } = require("./leaderboard-contract.js");
const { callCheckinRpc } = require("./performance-checkins.js");
const { readPerformanceRoster } = require("./performance-load-sources.js");
const { actorScope } = require("./video-analysis-database-core.js");
const { playerDeliveryAccess, recipientIdOf, matchesPlayerViewTarget } = require("./video-analysis-player-delivery-database.js");
const { PLAYER_CLIP_DELIVERY, PLAYER_CLIP_SCOPE } = require("./video-analysis-portable-contracts.js");

const squad = () => readPerformanceRoster(undefined, { squadOnly: true });

// The existing portable-media list can include private and generic reviews.
// Expose controls only on a publisher's own, explicitly targeted player deliveries.
async function attachPlayerArchiveControls(assets, grouped, actor, access = playerDeliveryAccess, readRoster = squad) {
  const scope = actorScope(actor);
  if (scope.organizationId !== PLAYER_CLIP_SCOPE.organizationId || scope.teamId !== PLAYER_CLIP_SCOPE.teamId) return;
  const eligible = assets.filter(asset => asset.owner && asset.ownerId === scope.actorId && asset.status === "ready"
    && asset.visibility === "targets" && asset.manifest?.delivery === PLAYER_CLIP_DELIVERY && asset.publishedAt && asset.clipId);
  if (!eligible.length) return;
  let names;
  try {
    const grant = await access(actor, {
      requirePrimaryTeam: true,
      readRoster: async () => {
        const players = await readRoster();
        names = new Map(players.map(player => [player.id, player.name]));
        return players;
      },
    });
    if (!grant.ok || !grant.canWrite || !names) return;
  } catch {
    return; // Keep existing reviews usable if the roster cannot load.
  }
  for (const asset of eligible) {
    const targets = grouped.get(asset.id) || [];
    asset.playerArchives = targets.filter(target => target.status === "active" && !target.archived_at
      && matchesPlayerViewTarget(target, asset, scope) && names.has(target.target_id))
      .map(target => ({ recipientId: target.target_id, name: names.get(target.target_id),
        archived: Boolean(target.player_archived_at) }));
  }
}

async function setPlayerVideoArchive(body, actor, { access = playerDeliveryAccess, rpc = callCheckinRpc } = {}) {
  const { assetId, recipientId, archived } = body;
  if (typeof assetId !== "string" || assetId.length !== 36 || !isUuid(assetId) || !recipientIdOf(recipientId) || typeof archived !== "boolean"
    || Object.keys(body).some(key => !["action", "assetId", "recipientId", "archived"].includes(key))) {
    return { ok: false, status: 400, reason: "Choose one player and one shared video." };
  }
  const grant = await access(actor, { requirePrimaryTeam: true });
  if (!grant.ok) return grant;
  if (!grant.canWrite || !grant.rosterIds.has(recipientId)) {
    return { ok: false, status: 403, reason: "Choose a current player in your team." };
  }
  const saved = await rpc("set_player_video_archive", {
    p_actor_id: actor.id, p_asset_id: assetId, p_player_id: recipientId, p_archived: archived,
  });
  return saved === true ? { ok: true, payload: { archived } }
    : { ok: false, status: 409, reason: "The player or video is no longer available for this change. Refresh the list." };
}

module.exports = { attachPlayerArchiveControls, setPlayerVideoArchive };
