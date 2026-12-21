const { isUuid } = require("../../../api/_lib/leaderboard-contract.js");
const { buildTeamParams } = require("../../../api/_lib/video-analysis-database-core.js");
const { PLAYER_CLIP_SCOPE } = require("../../../api/_lib/video-analysis-portable-contracts.js");

function libraryOwner(actor, playerId) {
  if (!isUuid(actor.id) || !playerId || playerId.length > 160) throw new Error("Invalid player binding.");
  return { accountId: actor.id, playerId };
}

const active = row => row && row.organization_id === PLAYER_CLIP_SCOPE.organizationId &&
  row.team_id === PLAYER_CLIP_SCOPE.teamId && row.status === "active" && row.archived_at === null;

function receipt(row, playerId) {
  const target = row.recipient.find(item => item?.target_id === playerId && item.target_type === "player"
    && item.organization_id === row.organization_id && item.team_id === row.team_id && item.asset_id === row.id
    && item.status === "active" && item.access_level === "view");
  return typeof target?.player_viewed_at === "string" && Number.isFinite(Date.parse(target.player_viewed_at))
    ? { viewedAt: new Date(target.player_viewed_at).toISOString() } : {};
}

function cue(row, source) {
  const { startMs, endMs } = row.manifest.range;
  const message = typeof row.manifest.coachMessage === "string" ? row.manifest.coachMessage.trim() : "";
  const explicit = message.match(/^(\d{1,2}):([0-5]\d)(?!\s*(?:am|pm)\b)(?=\s|$|[-–—])/i);
  const offset = explicit ? (Number(explicit[1]) * 60 + Number(explicit[2])) * 1000
    : Number.isSafeInteger(source?.start_ms) ? source.start_ms - startMs : -1;
  return offset >= 0 && offset < endMs - startMs ? { cueSeconds: offset / 1000 } : {};
}

// Read only a relative cue and the event category. Never return a source ID, a full
// match timestamp, raw metadata, the roster, or another recipient's receipt.
async function libraryDetails(assets, playerId, queryRows) {
  const result = new Map(assets.map(asset => [asset.id, { ...receipt(asset, playerId), ...cue(asset) }]));
  if (!assets.length) return result;
  const ids = [...new Set(assets.map(row => row.clip_id))];
  const query = buildTeamParams(PLAYER_CLIP_SCOPE);
  const fields = "id,organization_id,team_id,status,archived_at";
  query.set("select", fields + ",start_ms,match_id,match:video_matches(" + fields +
    ",type:metadata->>eventType,legacy:metadata->>event_type)");
  query.set("id", "in.(" + ids.join(",") + ")");
  query.set("status", "eq.active");
  query.set("archived_at", "is.null");
  query.set("limit", String(ids.length));
  let timeout;
  try {
    const read = await Promise.race([queryRows("video_clip_instances", query),
      new Promise(resolve => { timeout = setTimeout(resolve, 1800); })]);
    if (!read?.ok || !Array.isArray(read.payload)) return result;
    const clips = new Map(read.payload.filter(active).map(row => [row.id, row]));
    for (const asset of assets) {
      const row = clips.get(asset.clip_id);
      if (!row || !active(row.match) || !isUuid(row.match_id) || row.match_id !== asset.match_id || row.match.id !== row.match_id) continue;
      const kind = row.match.type || row.match.legacy;
      result.set(asset.id, { ...result.get(asset.id), ...cue(asset, row),
        ...(["training", "match"].includes(kind) ? { kind } : {}) });
    }
  } catch {
    // The clip and an explicit coaching cue remain available without source metadata.
  } finally { clearTimeout(timeout); }
  return result;
}

module.exports = { libraryDetails, libraryOwner };
