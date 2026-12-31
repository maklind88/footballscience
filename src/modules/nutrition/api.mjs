import { mergeDraft } from "./nutrition-merge.mjs";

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

async function request({ getAuthToken, actorId, teamId, signal }, { view, body } = {}) {
  if (!actorId || !getAuthToken) throw failure(401);
  const token = await getAuthToken();
  if (!token) throw failure(401);
  const query = new URLSearchParams();
  if (teamId) query.set("teamId", teamId);
  if (view) query.set("view", view);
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
  try { return (await request(options, { view: "access" })).ok === true; }
  catch { return false; }
}

export async function fetchNutritionUpdates(options) {
  const { version, rows } = await request(options, { view: "updates" });
  if (!Number.isSafeInteger(version) || version < 0 || !Array.isArray(rows)) throw failure(503);
  return { version, rows };
}

export function createNutritionClient(options) {
  let snapshot, pending = false;
  async function read(body) {
    try {
      const result = await request(options, { body });
      if (!Number.isSafeInteger(result.version) || !Array.isArray(result.roster) || !result.data ||
          (snapshot && result.teamId !== snapshot.teamId)) throw failure(503);
      return result;
    } catch (error) {
      if ([401, 403].includes(error.status)) { snapshot = null; options.onUnauthorized?.(); }
      throw error;
    }
  }

  async function exchange(body, op) {
    if (pending) throw failure(409);
    pending = true;
    try {
      try {
        snapshot = await read(body);
      } catch (error) {
        if (error.status !== 409 || !body || !op) throw error;
        const latest = await read();
        if (latest.version <= body.version || latest.today !== snapshot.today ||
            JSON.stringify(latest.roster) !== JSON.stringify(snapshot.roster)) throw error;
        const data = mergeDraft(op, snapshot.data, body.data, latest.data);
        if (!data) throw error;
        snapshot = await read({ ...body, version: latest.version, data });
      }
      return structuredClone(snapshot.data);
    } finally { pending = false; }
  }

  async function refresh(version, canApply, apply) {
    if (!snapshot || version <= snapshot.version || pending || !canApply()) return;
    const previous = snapshot;
    const updated = await read();
    // A background GET cannot advance the base of an editor or a save that
    // started while we were awaiting this response.
    if (pending || snapshot !== previous || updated.version < version || !canApply()) return;
    // The notices response is never a replacement for the full document.
    const { d, p, plans, t, saved, foods } = updated.data;
    if (!updated.today || !d || !p || !plans || !t || !Array.isArray(saved) ||
        !Array.isArray(foods) || !Object.hasOwn(updated.data, "b")) throw failure(503);
    const data = structuredClone(updated.data);
    snapshot = updated;
    try { apply(data); }
    catch (error) { snapshot = previous; throw error; }
  }
  return {
    version: () => snapshot?.version, refresh,
    today: () => snapshot?.today,
    roster: () => structuredClone(snapshot?.roster || []),
    reload: () => exchange(),
    save: (data, op) => {
      if (!snapshot) throw failure(409);
      const base = { actorId: options.actorId, teamId: snapshot.teamId, version: snapshot.version };
      if (op === "archivePlanYes" || op === "revokePlanYes") return exchange({ ...base, archive: data });
      return exchange({ ...base, data }, op);
    },
  };
}
