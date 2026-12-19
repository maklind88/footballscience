const { isUuid } = require("./leaderboard-contract.js");
const { buildSupabaseKeyHeaders, readConfig } = require("./supabase-admin.js");

function failure(status, reason) {
  return { ok: false, status, reason };
}

function seasonPayload(row) {
  return { id: row.id, label: row.label, startsOn: row.starts_on, endsOn: row.ends_on };
}

async function requestSeasons(squadTeam, { config = readConfig(), fetchImpl = fetch, query = {}, body, method = "GET" } = {}) {
  if (!isUuid(squadTeam?.id) || !isUuid(squadTeam?.organizationId)) {
    return failure(409, "The current team has no verified season catalogue.");
  }
  if (!config?.url || !config?.serviceRoleKey) {
    return failure(503, "The season catalogue is unavailable.");
  }

  try {
    const url = new URL(`${config.url}/rest/v1/squad_seasons`);
    url.search = new URLSearchParams({
      select: "id,label,starts_on,ends_on",
      ...query,
      organization_id: `eq.${squadTeam.organizationId}`,
      team_id: `eq.${squadTeam.id}`,
    }).toString();
    const response = await fetchImpl(url.toString(), {
      method,
      headers: {
        ...buildSupabaseKeyHeaders(config.serviceRoleKey, { contentType: body ? "application/json" : undefined }),
        ...(body && { Prefer: "return=representation" }),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    const rows = await response.json();
    if (response.ok && Array.isArray(rows)) return { ok: true, rows };
    if (body && rows?.code === "23505") {
      return failure(409, "A season with that name already exists for this team.");
    }
  } catch {
    // Database and network details stay on the server.
  }
  return failure(503, "The season catalogue is unavailable.");
}

async function listTeamSeasons(squadTeam, options) {
  const result = await requestSeasons(squadTeam, {
    ...options, query: { order: "starts_on.desc.nullslast,label.asc,id.asc" },
  });
  return result.ok ? { ok: true, seasons: result.rows.map(seasonPayload) } : result;
}

async function checkSeasonLabel(squadTeam, label, options) {
  if (!/^\d{4}$/.test(label)) return { ok: true };

  // Legacy Squad initialization uses the plain year as its operational season name.
  const active = await requestSeasons(squadTeam, {
    ...options, query: { select: "id", status: "eq.active", limit: "1" },
  });
  if (active.ok && !active.rows.length) {
    return failure(400, "Until this team has an active Squad season, use a descriptive name such as 2026 NWSL.");
  }
  return active;
}

async function createTeamSeason(squadTeam, actorId, season, options) {
  const labelCheck = await checkSeasonLabel(squadTeam, season.label, options);
  if (!labelCheck.ok) return labelCheck;

  const result = await requestSeasons(squadTeam, {
    ...options,
    method: "POST",
    body: {
      organization_id: squadTeam.organizationId,
      team_id: squadTeam.id,
      label: season.label,
      starts_on: season.startsOn,
      ends_on: season.endsOn,
      status: "planned",
      created_by: actorId,
    },
  });
  if (!result.ok) return result;
  if (result.rows.length !== 1) return failure(503, "The season could not be confirmed. Check the season list before trying again.");
  return { ok: true, season: seasonPayload(result.rows[0]) };
}

async function renameTeamSeason(squadTeam, { seasonId, label }, options) {
  if (!isUuid(seasonId)) return failure(400, "Select a valid season.");
  const labelCheck = await checkSeasonLabel(squadTeam, label, options);
  if (!labelCheck.ok) return labelCheck;

  const result = await requestSeasons(squadTeam, {
    ...options, method: "PATCH", query: { id: `eq.${seasonId}` }, body: { label },
  });
  if (!result.ok) return result;
  if (!result.rows.length) return failure(404, "The season could not be found for this team.");
  if (result.rows.length !== 1) return failure(503, "The season could not be confirmed. Check the season list before trying again.");
  return { ok: true, season: seasonPayload(result.rows[0]) };
}

// This preference belongs to the platform team. Never change Squad's operational season.
async function setTeamHomeSeason(team, actorId, homeSeasonId, { config = readConfig(), fetchImpl = fetch } = {}) {
  const unavailable = () => failure(503, "Could not save the Home season. Reload and try again.");
  if (!config?.url || !config.serviceRoleKey) return unavailable();
  if (![team?.id, team?.organizationId, actorId].every(isUuid)
    || (homeSeasonId !== null && !isUuid(homeSeasonId))) return failure(400, "Invalid team season.");

  const url = new URL(`${config.url}/rest/v1/platform_teams`);
  url.search = new URLSearchParams({
    select: "metadata,row_version", id: `eq.${team.id}`, organization_id: `eq.${team.organizationId}`,
    status: "eq.active", deleted_at: "is.null",
  }).toString();
  const conflict = () => failure(409, "The team changed. Reload before choosing a season.");
  try {
    const response = await fetchImpl(url.toString(), {
      headers: buildSupabaseKeyHeaders(config.serviceRoleKey), signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return unavailable();
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length !== 1) return conflict();
    const { metadata, row_version: version } = rows[0];
    if (!Number.isSafeInteger(version) || !metadata || typeof metadata !== "object" || Array.isArray(metadata)) return unavailable();
    if ((metadata.homeSeasonId ?? null) !== (team.homeSeasonId ?? null)) return conflict();

    // A concurrent edit to any other team setting must not be overwritten.
    url.searchParams.set("row_version", `eq.${version}`);
    url.searchParams.set("select", "id,home_season_id:metadata->>homeSeasonId");
    const saved = await fetchImpl(url.toString(), {
      method: "PATCH",
      headers: { ...buildSupabaseKeyHeaders(config.serviceRoleKey, { contentType: "application/json" }), Prefer: "return=representation" },
      body: JSON.stringify({ metadata: { ...metadata, homeSeasonId }, updated_by: actorId }),
      signal: AbortSignal.timeout(8000),
    });
    if (!saved.ok) return unavailable();
    const updated = await saved.json();
    if (Array.isArray(updated) && !updated.length) return conflict();
    if (!Array.isArray(updated) || updated.length !== 1 || updated[0].id !== team.id
      || updated[0].home_season_id !== homeSeasonId) return unavailable();
    return { ok: true, teamId: team.id, homeSeasonId };
  } catch {
    return unavailable();
  }
}

module.exports = { createTeamSeason, listTeamSeasons, renameTeamSeason, setTeamHomeSeason };
