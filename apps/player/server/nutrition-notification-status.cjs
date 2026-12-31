const { validDate } = require("../../../api/_lib/nutrition-contract.js");
const { nutritionRpc, readNutritionRoster } = require("../../../api/_lib/nutrition-data.js");
const { selectRows } = require("../../../api/_lib/video-analysis-database-core.js");
const { playerConfig } = require("./player-access.cjs");
const { createShareNotificationStatus, readNotificationLinks } = require("./share-notification-status.cjs");

function eligibleShares(rows, links, roster, since, current) {
  const active = new Set(roster.map(player => player.id));
  const accounts = new Map();
  for (const link of links) {
    // An ambiguous binding must never receive a private alert.
    accounts.set(link.user_id, accounts.has(link.user_id) ? null : link);
  }
  const shares = new Map();
  for (const row of rows) {
    const { playerId, rosterId, kind, noticeId, date, publishedAt } = row || {};
    const link = accounts.get(playerId);
    if (!link || link.player_id !== rosterId || !active.has(rosterId) ||
        !["personal", "messages"].includes(kind) || !validDate(date) ||
        typeof noticeId !== "string" || !/^\d{1,16}-\d{1,6}$/.test(noticeId) || typeof publishedAt !== "string") continue;
    const at = Date.parse(publishedAt);
    if (!Number.isFinite(at) || new Date(at).toISOString() !== publishedAt ||
        at < Math.max(since, Date.parse(link.linked_at)) || at > current) continue;
    // A reply and a publication can be committed at the same instant.
    shares.set(playerId + "/" + noticeId, { playerId, kind, noticeId, date, publishedAt });
    if (shares.size === 240) break;
  }
  return [...shares.values()];
}

function createNutritionNotificationStatus({
  env = process.env, config = () => playerConfig(env), now = () => new Date(),
  rpc = nutritionRpc, queryRows = selectRows, readRoster = readNutritionRoster,
} = {}) {
  return createShareNotificationStatus({
    env, config, now, authorizationMessage: "Nutrition notification authorization is required.",
    async readShares({ since, playerIds }, current) {
      // The RPC scopes events to current accounts and the active club. Only
      // recheck account links and the central Squad when there are candidates.
      const rows = await rpc("recent_nutrition_notifications", {
        p_users: playerIds, p_since: since, p_until: current.toISOString(),
      });
      if (!Array.isArray(rows)) throw new Error("Invalid nutrition notifications.");
      if (!rows.length) return [];
      const [links, roster] = await Promise.all([
        readNotificationLinks(playerIds, queryRows, { scoped: true }), readRoster(),
      ]);
      return eligibleShares(rows, links, roster, Date.parse(since), Number(current));
    },
  });
}

module.exports = { createNutritionNotificationStatus, status: createNutritionNotificationStatus() };
