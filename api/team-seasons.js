const { guardStaffWorkspace } = require("./_lib/staff-workspace-guard.js");
const { getCurrentActor, parseJsonBody, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest, enforceApiPermission } = require("./_lib/platform-security.js");
const { resolvePlatformActorScope } = require("./_lib/platform-identity.js");
const { membershipCoversTeam } = require("./_lib/leaderboard-scope.js");
const { resolveSquadTeam } = require("./_lib/leaderboard-database.js");
const { isUuid } = require("./_lib/leaderboard-contract.js");
const { createTeamSeason, listTeamSeasons, renameTeamSeason, setTeamHomeSeason } = require("./_lib/team-seasons-database.js");
const { hasModulePermission, normalizeRole, scopedAdminRoles } = require("../src/core/permission-matrix.cjs");

const route = "/api/team-seasons";
const moduleId = "schedule";

function resolveSeasonTeam(platform, action) {
  const staff = (platform.scope?.memberships || []).filter((membership) =>
    membership.relationship === "staff"
      && normalizeRole(membership.role) !== "guest" && hasModulePermission(membership, moduleId, "read")
  );
  const candidates = (platform.scope?.teams || []).filter((team) =>
    team.status === "active" && isUuid(team.id) && isUuid(team.organizationId)
      && staff.some((membership) => membership.organizationId === team.organizationId && membershipCoversTeam(membership, team))
  );
  const team = [platform.actor?.profile?.primaryTeamId, platform.scope?.primary?.teamId]
    .map((id) => candidates.find((candidate) => candidate.id === id)).find(Boolean)
    || (candidates.length === 1 ? candidates[0] : null);
  if (!team) return null;

  const roles = staff.filter((membership) => membership.organizationId === team.organizationId && membershipCoversTeam(membership, team))
    .map((membership) => normalizeRole(membership.role));
  const canCreate = roles.some((role) => hasModulePermission({ role }, moduleId, "write"));
  const renameRole = roles.find((role) => scopedAdminRoles.includes(role));
  const role = roles.find((entry) => hasModulePermission({ role: entry }, moduleId, action)) || roles[0];
  return { team, role, canCreate, renameRole };
}

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const instant = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(instant.valueOf()) && instant.toISOString().slice(0, 10) === value;
}

function parseSeason(body) {
  const { teamId, startsOn, endsOn } = body || {};
  const label = typeof body?.label === "string" ? body.label.trim() : "";
  if (!isUuid(teamId) || !label || [...label].length > 80 || /[\u0000-\u001f\u007f]/.test(label)) return null;
  if (!isDate(startsOn) || !isDate(endsOn) || startsOn > endsOn) return null;
  return { teamId, label, startsOn, endsOn };
}

function parseSeasonRename(body) {
  const { teamId, seasonId, label: name } = body || {};
  if (typeof teamId !== "string" || !isUuid(teamId) || typeof seasonId !== "string" || !isUuid(seasonId)
    || typeof name !== "string" || /\p{Cc}/u.test(name)) return null;
  const label = name.trim();
  if (!label || [...label].length > 80) return null;
  return { teamId, seasonId: seasonId.trim(), label };
}

function isHomeSeason(season, id) {
  return season.id === id && isDate(season.startsOn) && isDate(season.endsOn) && season.startsOn <= season.endsOn;
}

function createTeamSeasonsHandler({
  readAccess,
  readActor = getCurrentActor,
  readScope = resolvePlatformActorScope,
  readSquadTeam = resolveSquadTeam,
  listSeasons = listTeamSeasons,
  saveSeason = createTeamSeason,
  renameSeason = renameTeamSeason,
  setHomeSeason = setTeamHomeSeason,
} = {}) {
  return async (req, res) => {
    sendCorsHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method === "OPTIONS") {
      res.statusCode = 200;
      return res.end();
    }
    const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
    if (!["GET", "POST", "PATCH"].includes(req.method)) return fail(405, "Method not allowed.");
    const action = req.method === "GET" ? "read" : "write";
    const adminChange = req.method === "PATCH";

    try {
      const actor = await readActor(req.headers?.authorization || req.headers?.Authorization);
      const preflight = guardApiRequest(req, res, { route, moduleId, action, actor, requireAuth: true, enforcePermission: false });
      if (!preflight.ok) return;

      const platform = await readScope(actor, { includeHomeSeason: true });
      if (!platform.ok) return fail(platform.status || 503, "Platform team access could not be verified.");
      if (platform.actor?.id !== actor.id || platform.actor.status !== "active") return fail(403, "Active staff access is required.");
      const context = resolveSeasonTeam(platform, action);
      if (!context) return fail(403, "An active staff membership for the current team is required.");
      const { team, role, canCreate, renameRole } = context;
      const permission = enforceApiPermission(req, res, {
        route, moduleId, action, actor: { id: actor.id, role: adminChange ? renameRole : role },
        permissionDeniedReason: adminChange ? "An active administrator membership for the current team is required." : undefined,
      });
      if (!permission.ok) return;
      // The catalogue is shared with Squad and SDP. Season changes belong to Home.
      if (action === "write" && !await guardStaffWorkspace(req, res, actor, "home", { readAccess })) return;

      const canSetHomeSeason = Boolean(renameRole) && actor.canPreviewWorkspaces === true;
      let season, homeSeasonId;
      if (action === "write") {
        const body = await parseJsonBody(req, { maxBytes: 4096 });
        if (body && Object.hasOwn(body, "homeSeasonId")) {
          if (!adminChange || !canSetHomeSeason) return fail(403, "Admin access is required to set the team's Home season.");
          homeSeasonId = body.homeSeasonId;
          if (Object.keys(body).length !== 2 || typeof body.teamId !== "string" || !isUuid(body.teamId)
            || (homeSeasonId !== null && (typeof homeSeasonId !== "string" || !isUuid(homeSeasonId)))) {
            return fail(400, "Select a valid Home season.");
          }
        } else {
          season = adminChange ? parseSeasonRename(body) : parseSeason(body);
          if (!season) return fail(400, adminChange ? "Select a season and enter a valid season name."
            : "Enter a season name and valid start and end dates in date order.");
        }
        if (body.teamId !== team.id) return fail(403, "The selected team has changed. Reload and try again.");
      }

      const mapping = await readSquadTeam({ teamId: team.id, organizationId: team.organizationId });
      const squadTeam = mapping.squadTeam;
      if (!mapping.ok) {
        return fail(mapping.status || 503, "The Squad season catalogue for this team is unavailable.");
      }
      if (!isUuid(squadTeam?.id) || !isUuid(squadTeam?.organizationId)
        || (squadTeam.id === team.id && squadTeam.organizationId !== team.organizationId)) {
        return fail(409, "The Squad team mapping could not be verified.");
      }

      if (homeSeasonId !== undefined) {
        if (homeSeasonId !== null) {
          const catalogue = await listSeasons(squadTeam);
          if (!catalogue.ok) return fail(catalogue.status || 503, catalogue.reason);
          if (!catalogue.seasons.some(entry => isHomeSeason(entry, homeSeasonId))) {
            return fail(404, "This season is unavailable for the current team.");
          }
        }
        const saved = await setHomeSeason(team, actor.id, homeSeasonId);
        return saved.ok ? sendJson(res, 200, saved) : fail(saved.status || 503, saved.reason);
      }

      if (adminChange) {
        const result = await renameSeason(squadTeam, { seasonId: season.seasonId, label: season.label });
        return result.ok ? sendJson(res, 200, { ok: true, season: result.season }) : fail(result.status || 503, result.reason);
      }

      const result = season ? await saveSeason(squadTeam, actor.id, season) : await listSeasons(squadTeam);
      if (!result.ok) return fail(result.status || 503, result.reason);
      return season
        ? sendJson(res, 201, { ok: true, season: result.season })
        : sendJson(res, 200, {
          ok: true, team: { id: team.id, name: team.name }, canCreate, canRename: Boolean(renameRole), seasons: result.seasons,
          canSetHomeSeason, homeSeasonId: result.seasons.find(entry => isHomeSeason(entry, team.homeSeasonId))?.id ?? null,
        });
    } catch (error) {
      if (error?.code === "BODY_TOO_LARGE") return fail(413, "Request body is too large.");
      return fail(503, "The season catalogue is unavailable.");
    }
  };
}

module.exports = createTeamSeasonsHandler();
module.exports.createTeamSeasonsHandler = createTeamSeasonsHandler;
