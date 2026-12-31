const { readConfig, buildSupabaseKeyHeaders } = require("./supabase-admin.js");
const { readPerformanceRoster } = require("./performance-load-sources.js");
const { fetchRows } = require("./leaderboard-database.js");
const { validPlayer } = require("./nutrition-contract.js");

function fail(status) {
  throw Object.assign(new Error("Nutrition unavailable."), { status });
}

function errorBody(error) {
  const errors = {
    400: "Check the selected dates and required fields.",
    401: "Please sign in.",
    403: "Nutrition access unavailable.",
    409: "This plan has changed. Refresh and try again.",
    413: "This request is too large.",
    422: "Check the meal, player and week.",
    503: "Nutrition is temporarily unavailable.",
  };
  const status = error?.code === "BODY_TOO_LARGE" ? 413 : Object.hasOwn(errors, error?.status) ? error.status : 503;
  return { status, body: { ok: false, reason: errors[status] } };
}

async function nutritionRpc(operation, args) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) fail(503);
  const res = await fetch(url + "/rest/v1/rpc/" + operation, {
    method: "POST", headers: buildSupabaseKeyHeaders(serviceRoleKey, { contentType: "application/json" }),
    body: JSON.stringify(args), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000),
  });
  const payload = await res.json();
  if (!res.ok) {
    if (payload?.code === "42501") fail(403);
    if (["40001", "23505"].includes(payload?.code)) fail(409);
    if (payload?.code === "22023") fail(422);
    fail(503);
  }
  return payload;
}

// Reuse the same central Squad source as the player portal. Call only after
// verifying the tenant in the RPC. Never project a whole profile to staff.
async function readNutritionRoster(teamId) {
  const [players, bindings] = await Promise.all([
    readPerformanceRoster(undefined, { squadOnly: true }),
    // Only the staff view needs to know whether each profile has an app link.
    teamId ? fetchRows("performance_player_accounts", {
      select: "player_id", team_id: "eq." + teamId, revoked_at: "is.null", demo_until: "is.null",
    }).catch(() => null) : null,
  ]);
  const linked = bindings?.ok ? new Set(bindings.rows.map(link => link.player_id)) : null;
  return players.filter(p => validPlayer(p.id)).map(p => ({
    id: p.id, name: String(p.name || "").slice(0, 180),
    ...(teamId ? { linked: linked?.has(p.id) ?? null } : {}),
    ...(teamId && typeof p.photoUrl === "string" && p.photoUrl.length < 1800 &&
      /^(?:https:\/\/|\/(?![\/\\]))/i.test(p.photoUrl) && { photo: p.photoUrl }),
    number: String(p.number ?? p.shirtNumber ?? p.jerseyNumber ?? "").slice(0, 10),
  }));
}

module.exports = { fail, errorBody, nutritionRpc, readNutritionRoster };
