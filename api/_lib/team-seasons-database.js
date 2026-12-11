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

module.exports = { createTeamSeason, listTeamSeasons, renameTeamSeason };
