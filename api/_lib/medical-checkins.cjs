const { DateTime } = require("luxon");
const { sendJson } = require("./supabase-admin.js");
const { fetchRows } = require("./leaderboard-database.js");
const { isUuid } = require("./leaderboard-contract.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { resolvePerformanceTeam } = require("./performance-load-sources.js");
const { readMedicalTeam, readMedicalWellnessPolicy } = require("./medical-wellness-policy.cjs");
const { medicalReaderScope } = require("./medical-wellness-reader.cjs");
const { readReportRoster } = require("./medical-wellness-inbox.cjs");
const { isWellnessDay, normalizeWellnessBodyReport } = require("./wellness-body-report.cjs");

async function checkinScope(actor, teamId) {
  if (actor.role === "admin") return medicalReaderScope(actor, teamId);
  if (actor.role !== "medical") return null;
  const scope = await readMedicalTeam(actor, teamId, resolvePlatformActorScope, resolvePerformanceTeam, "read");
  // The policy RPC also verifies Medical's live tenant and membership at the database.
  if (scope) await readMedicalWellnessPolicy(scope);
  return scope;
}

async function readCheckins(scope, from, today, read) {
  const members = await readReportRoster(scope, read);
  const squad = new Map();
  for (const [playerId, member] of members) {
    if (!member) continue;
    const joined = member.joined_on;
    if (joined && !isWellnessDay(joined)) throw Error("Invalid membership");
    if (joined && joined > today) continue;
    squad.set(playerId, { playerId, playerName: member.squad_players.display_name,
      since: joined && joined > from ? joined : from, days: [] });
  }
  if (!squad.size) return [];
  // One bounded read per page, not one request per player. Never select Performance ratings.
  for (let offset = 0; ; offset += 500) {
    const result = await read("performance_player_daily_wellness", {
      organization_id: "eq." + scope.organizationId, team_id: "eq." + scope.teamId,
      select: "player_id,day,bodyReport:body_report", body_report: "not.is.null",
      and: "(day.gte." + from + ",day.lte." + today + ")", order: "day.desc,player_id.asc",
      limit: "500", offset: String(offset),
    });
    if (!result.ok || !Array.isArray(result.rows) || result.rows.length > 500) throw Error("Incomplete reports");
    for (const { player_id, day, bodyReport } of result.rows) {
      const player = squad.get(player_id);
      if (!player || !isWellnessDay(day) || day < player.since || day > today) continue;
      const report = normalizeWellnessBodyReport(bodyReport);
      if (!report || player.days.some(row => row.date === day)) throw Error("Invalid medical check-in");
      // A zero-intensity mark is still a mark. Only an explicit "none" has no sensations.
      player.days.push({ date: day, mode: report.mode,
        symptoms: report.sensations.map(({ region, intensity }) => ({ region, intensity })) });
    }
    if (result.rows.length < 500) break;
    if (offset >= 29500) throw Error("Incomplete reports");
  }
  return [...squad.values()];
}

function createCheckinsHandler({ authorize = checkinScope, read = fetchRows,
  now = () => DateTime.now().setZone("America/New_York") } = {}) {
  return async (req, res, actor, params) => {
    res.setHeader("Cache-Control", "private, no-store");
    const fail = status => sendJson(res, status, { ok: false, reason: "Squad check-ins unavailable." });
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return fail(405);
    }
    const teamId = params.get("teamId");
    if (params.size !== 2 || !isUuid(teamId) || teamId !== teamId.toLowerCase()) return fail(400);
    if (!["admin", "medical"].includes(actor?.role) || actor.status !== "active") return fail(403);
    try {
      const scope = await authorize(actor, teamId);
      if (!scope || scope.onlyPlayer || scope.teamId !== teamId || !isUuid(scope.organizationId)) return fail(403);
      const date = now();
      const today = date.toISODate();
      const from = date.minus({ days: 29 }).toISODate();
      const queue = await readCheckins(scope, from, today, read);
      return sendJson(res, 200, { ok: true, teamId, from, today, queue });
    } catch (error) {
      return fail(error?.code === "42501" ? 403 : 503);
    }
  };
}

module.exports = { createCheckinsHandler, handleCheckins: createCheckinsHandler() };
