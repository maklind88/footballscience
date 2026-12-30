const legacyTeam = "team-north-carolina-courage";
const errors = {
  400: "Check the selected dates and required fields.",
  401: "Sign in again to open Nutrition.",
  403: "Nutrition access is unavailable for this account.",
  409: "Another change was saved. Reload Nutrition before editing again.",
  413: "The Nutrition workspace is too large to save.",
  422: "Check the meal, roster and week before saving.",
};

function failure(status) {
  return Object.assign(new Error(errors[status] || "Nutrition is unavailable. Please try again."), {
    status, code: status === 409 ? "conflict" : "unavailable",
  });
}

async function request({ getAuthToken, actorId, teamId, signal }, { access = false, body } = {}) {
  if (!actorId || !getAuthToken) throw failure(401);
  const token = await getAuthToken();
  if (!token) throw failure(401);
  const query = new URLSearchParams();
  if (teamId) query.set("teamId", teamId);
  if (access) query.set("view", "access");
  const timeout = AbortSignal.timeout(25000);
  const response = await fetch("/api/nutrition?" + query, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store", credentials: "same-origin", redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw failure(response.status);
  const data = await response.json();
  if (data.ok !== true || data.actorId !== actorId || !data.teamId ||
      (teamId && teamId !== legacyTeam && data.teamId !== teamId)) throw failure(403);
  return data;
}

export async function canAccessNutrition(options) {
  try { return (await request(options, { access: true })).ok === true; }
  catch { return false; }
}

export function createNutritionClient(options) {
  let snapshot, pending = false;
  async function exchange(body) {
    if (pending) throw failure(409);
    pending = true;
    try {
      const result = await request(options, { body });
      if (!Number.isSafeInteger(result.version) || !Array.isArray(result.roster) || !result.data ||
          (snapshot && result.teamId !== snapshot.teamId)) throw failure(503);
      snapshot = result;
      return structuredClone(result.data);
    } catch (error) {
      if ([401, 403].includes(error.status)) { snapshot = null; options.onUnauthorized?.(); }
      throw error;
    } finally { pending = false; }
  }
  return {
    today: () => snapshot?.today,
    roster: () => structuredClone(snapshot?.roster || []),
    reload: () => exchange(),
    save: data => {
      if (!snapshot) throw failure(409);
      return exchange({ actorId: options.actorId, teamId: snapshot.teamId, version: snapshot.version, data });
    },
  };
}
