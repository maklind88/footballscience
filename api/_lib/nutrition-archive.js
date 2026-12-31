const { isUuid } = require("./leaderboard-contract.js");
const { only, monday, validDate } = require("./nutrition-contract.js");
const { fail } = require("./nutrition-data.js");

// Archive intent never carries a client-supplied meal, conversation or draft.
function archiveChange(body, snapshot, roster) {
  const item = body.archive;
  if (!only(body, ["actorId", "teamId", "version", "archive"]) ||
      !only(item, ["action", "playerId", "week", "id"]) || !monday(item.week)) fail(400);
  const player = roster.find(p => p.id === item.playerId);
  if (!player) fail(403);
  if (item.action === "archive") {
    if (player.linked !== true) fail(403);
    if (item.id !== undefined || !snapshot.data.plans[item.playerId + "/" + item.week]?.live) fail(422);
  } else if (item.action !== "revoke" || !isUuid(item.id) || !snapshot.archives?.some(record =>
    record.id === item.id && record.playerId === player.id && record.weeks.includes(item.week))) fail(422);
  return { p_expected: body.version, p_archive: item };
}

function archiveRoster(roster, archives = []) {
  if (!Array.isArray(archives)) fail(503);
  if (!archives.length) return roster;
  const byPlayer = new Map();
  for (const { id, playerId, weeks, archivedOn } of archives) {
    if (!isUuid(id) || !validDate(archivedOn) || !Array.isArray(weeks) || !weeks.length || !weeks.every(monday)) fail(503);
    if (!byPlayer.has(playerId)) byPlayer.set(playerId, []);
    byPlayer.get(playerId).push({ id, weeks, archivedOn });
  }
  return roster.map(row => byPlayer.has(row.id) ? { ...row, archives: byPlayer.get(row.id) } : row);
}
module.exports = { archiveChange, archiveRoster };
