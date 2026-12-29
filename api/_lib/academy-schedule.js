const { staffContext } = require("./home-staff-context.js");
const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { isDeepStrictEqual: equal } = require("node:util");

const map = value => value && typeof value === "object" && !Array.isArray(value);
const shape = (value, keys) => map(value) && Object.keys(value).every(k => keys.includes(k));
const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const text = (value, limit) => typeof value === "string" && value.length <= limit && !/[\u0000-\u001f]/.test(value);
const isEntry = item => shape(item, ["status", "reason"]) && ["available", "scheduled", "unavailable", "unknown"].includes(item.status)
  && text(item.reason, 120) && (item.status === "unavailable" || item.reason === "");
const isDay = item => shape(item, ["label","time"]) && text(item.label, 48) &&
  text(item.time, 5) && (!item.time || /^([01]\d|2[0-3]):[0-5]\d$/.test(item.time));
const validDays = (list, check) => map(list) && Object.entries(list).every(([key, item]) => date(key) && check(item));

function validSchedule(next, previous, players) {
  if (!shape(next, ["calendar", "members"]) || !validDays(next.calendar, isDay) ||
      !Array.isArray(next.members) || next.members.length > 500) return false;
  const known = new Map((previous?.members || []).map(m => [m.playerId, m]));
  const guests = new Set(players.filter(p => p?.countsInSquad === false && !p.archivedAt &&
    ["academy", "guest"].includes(p.rosterType)).map(p => p.id));
  const ids = new Set();
  for (const m of next.members) {
    if (!shape(m, ["playerId", "from", "days"]) || !text(m.playerId, 200) || !m.playerId.trim() ||
        ids.has(m.playerId) || !date(m.from) || !validDays(m.days, isEntry)) return false;
    const prior = known.get(m.playerId);
    // Archived and promoted guests keep their history, but cannot acquire new decisions.
    if (!guests.has(m.playerId) && !equal(m, prior)) return false;
    if (prior && (m.from > prior.from || Object.keys(prior.days).some(d => !Object.hasOwn(m.days, d)))) return false;
    ids.add(m.playerId);
  }
  return [...known.keys()].every(id => ids.has(id)) &&
    Object.keys(previous?.calendar || {}).every(d => Object.hasOwn(next.calendar, d));
}

// The legacy Squad record has a single owner. A client-supplied team ID is
// never sufficient authority for Academy availability or planning.
async function allowed(actor, edit, config, resolve = staffContext) {
  if (actor?.status !== "active" || actor.playerOnly || !actor.role || actor.appMetadataRole !== actor.role ||
      !hasModulePermission(actor, "player-profiles", edit ? "write" : "read")) return false;
  const roleAllowed = id => actor.role === "admin" || config[id]?.view?.includes(actor.role);
  if (!["player-profiles", "schedule", "academy"].every(roleAllowed)) return false;
  if (edit && actor.role !== "admin" &&
      !["player-profiles", "academy"].every(id => config[id]?.edit?.includes(actor.role))) return false;
  const ctx = await resolve(actor, "team-ncc-first", { config: () => [], getAccess: async () => config });
  return Boolean(ctx?.team?.id && ctx.team.organizationId && ctx.actor?.id === actor.id);
}

async function authorize({ existing, incoming, actor, stale, config, resolve }) {
  delete incoming.academyRestricted;
  if (!Object.hasOwn(incoming,"academy") || equal(existing?.academy, incoming.academy)) return null;
  if (stale) return { ok:false, status:409, reason:"The Academy calendar has changed. Refresh before editing." };
  if (!validSchedule(incoming.academy, existing?.academy, incoming.players)) {
    return { ok:false, status:400, reason:"Invalid Academy schedule or training guest." };
  }
  if (!await allowed(actor, true, await config(), resolve)) {
    return { ok:false, status:403, reason:"Academy requires edit access for this team's staff." };
  }
  return null;
}

async function project(value, actor, config, resolve) {
  if (typeof value !== "string" || !value.includes('"academy"')) return value;
  const state = JSON.parse(value);
  if (!state?.academy) return value;
  // Membership failures must hide this calendar without blocking unrelated Squad reads.
  try {
    if (await allowed(actor, false, await config(), resolve)) return value;
  } catch {
    // Return the restricted projection below.
  }
  delete state.academy;
  state.academyRestricted = true;
  if (Array.isArray(state.changeLog)) state.changeLog = state.changeLog.filter(entry => entry?.type !== "academy-schedule");
  return JSON.stringify(state);
}

module.exports = { authorize, project, validSchedule };
