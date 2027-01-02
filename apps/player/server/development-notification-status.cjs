const { callCheckinRpc } = require("../../../api/_lib/performance-checkins.js");
const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { readPerformanceRoster } = require("../../../api/_lib/performance-load-sources.js");
const { projectPlayerModules } = require("../../../api/_lib/player-profile.js");
const { selectRows } = require("../../../api/_lib/video-analysis-database-core.js");
const { playerConfig } = require("./player-access.cjs");
const { createShareNotificationStatus, readNotificationLinks } = require("./share-notification-status.cjs");

const developmentSources = [
  { table: "idp_player_shared_items", date: "published_at", kind: "eq.focus" },
  { table: "idp_player_publications", date: "updated_at" },
];

async function readRecentPublications(links, since, until, queryRows) {
  const teams = new Map();
  for (const link of links) {
    if (!teams.has(link.team_id)) teams.set(link.team_id, []);
    teams.get(link.team_id).push(link);
  }
  const candidates = await Promise.all([...teams.values()].flatMap((teamLinks) => {
    const { organization_id, team_id } = teamLinks[0];
    const playerIds = [...new Set(teamLinks.map(({ player_id }) => player_id))];
    return developmentSources.map(async ({ table, date, kind }) => {
      // IDs here are trusted account bindings. Quote them for the PostgREST in-list.
      const params = new URLSearchParams({
        select: "player_id",
        organization_id: `eq.${organization_id}`, team_id: `eq.${team_id}`,
        player_id: `in.(${playerIds.map(id => JSON.stringify(id)).join(",")})`,
        published: "eq.true",
        ...(kind ? { kind } : {}),
      });
      params.append(date, `gte.${since}`);
      params.append(date, `lte.${until}`);
      const rows = await queryRows(table, params);
      if (!rows.ok || !Array.isArray(rows.payload)) throw new Error("Player development publications unavailable.");
      const players = new Set(rows.payload.map(row => row?.player_id));
      return teamLinks.filter(({ player_id }) => players.has(player_id));
    });
  }));
  return [...new Set(candidates.flat())];
}

async function readFocusShare(link, start, now, rpc) {
  const { user_id: playerId, player_id: rosterId, linked_at: linkedAt } = link;
  const source = await rpc("read_courage_player_profile_modules", { p_user_id: playerId, p_week: null });
  const modules = projectPlayerModules(source, rosterId, new Map());
  // The profile orders visible cards by coaching priority, not publication time.
  // The projection also suppresses legacy text once structured sharing takes over.
  const focuses = modules?.development ? [modules.development] : modules?.developmentSharing?.focuses ?? [];
  const earliest = Math.max(start, Date.parse(linkedAt));
  let latest;
  for (const focus of focuses) {
    const at = Date.parse(focus.publishedAt);
    if (at >= earliest && at <= now && (latest === undefined || at > latest)) latest = at;
  }
  return latest === undefined ? null : { playerId, publishedAt: new Date(latest).toISOString() };
}

function createDevelopmentNotificationStatus({ env = process.env, config = () => playerConfig(env), queryRows = selectRows,
  readReplies = (users, since, until) => callCheckinRpc("recent_idp_leadership_replies", {
    p_users: users, p_since: since, p_until: until,
  }),
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }), rpc = callCheckinRpc, now = () => new Date() } = {}) {
  return createShareNotificationStatus({
    env, config, now, authorizationMessage: "Development notification authorization is required.",
    async readShares({ since, playerIds }, current) {
      const links = await readNotificationLinks(playerIds, queryRows, { scoped: true });
      if (!links.length) return [];
      const [recent, replies] = await Promise.all([
        readRecentPublications(links, since, current.toISOString(), queryRows),
        readReplies(links.map(link => link.user_id), since, current.toISOString()),
      ]);
      if (!Array.isArray(replies)) throw new Error("Invalid Leadership replies.");
      if (!recent.length && !replies.length) return [];
      const roster = new Set((await readRoster()).map(({ id }) => id));
      const recipients = recent.filter(({ player_id }) => roster.has(player_id));
      const shares = await Promise.all(recipients.map((link) => readFocusShare(link, Date.parse(since), Number(current), rpc)));
      const latest = new Map(shares.filter(Boolean).map(share => [share.playerId, share]));
      for (const {playerId, goalId, publishedAt} of replies) {
        const link = links.find(row => row.user_id === playerId);
        const at = Date.parse(publishedAt);
        if (!link || !roster.has(link.player_id) || !isUuid(goalId) || !Number.isFinite(at)
          || at < Math.max(Date.parse(link.linked_at), Date.parse(since)) || at > Number(current)
          || at <= Date.parse(latest.get(playerId)?.publishedAt)) continue;
        latest.set(playerId, { playerId, goalId, kind:"leadership-reply", publishedAt:new Date(at).toISOString() });
      }
      return [...latest.values()];
    },
  });
}

module.exports = { createDevelopmentNotificationStatus, status: createDevelopmentNotificationStatus() };
