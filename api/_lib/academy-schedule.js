const { allowed, allowedContext } = require("./academy-access.js");
const { readAcademyMeals } = require("./academy-meals.js");
const { isDeepStrictEqual: equal } = require("node:util");

const map = value => value && typeof value === "object" && !Array.isArray(value);
const shape = (value, keys) => map(value) && Object.keys(value).every(k => keys.includes(k));
const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const text = (value, limit) => typeof value === "string" && value.length <= limit && !/[\u0000-\u001f]/.test(value);
const clock = value => typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const validHours = value => (shape(value, ["absent"]) && value.absent === true) ||
  (shape(value, ["start", "end"]) && clock(value.start) && clock(value.end) && value.end > value.start);
const isEntry = item => shape(item, ["status", "reason", "hours"]) && ["available", "scheduled", "unavailable", "unknown"].includes(item.status)
  && text(item.reason, 120) && (item.status === "unavailable" || item.reason === "")
  && (!Object.hasOwn(item, "hours") || (item.status === "scheduled" && validHours(item.hours)));
const validDays = (list, check) => map(list) && Object.entries(list).every(([key, item]) => date(key) && check(item));

function validSchedule(next, previous, players) {
  // A pre-existing time snapshot may pass through unchanged. Only Schedule owns events.
  if (!shape(next, ["calendar", "members"]) ||
      (Object.hasOwn(next, "calendar") && !equal(next.calendar, previous?.calendar ?? {})) ||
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
  return [...known.keys()].every(id => ids.has(id));
}

async function authorize({ existing, incoming, actor, stale, config, resolve }) {
  delete incoming.academyRestricted;
  // This projection belongs to Schedule. Only explicit attendance exceptions are stored in Squad.
  delete incoming.academyMeals;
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

async function project(value, actor, config, resolve, readMeals = readAcademyMeals) {
  if (typeof value !== "string" || !(value.includes('"academy"') || value.includes('"academyMeals"'))) return value;
  const state = JSON.parse(value);
  const injected = Object.hasOwn(state, "academyMeals");
  delete state.academyMeals;
  if (!state?.academy) return injected ? JSON.stringify(state) : value;
  // Membership failures must hide this calendar without blocking unrelated Squad reads.
  let ctx;
  try {
    ctx = await allowedContext(actor, false, await config(), resolve);
  } catch {
    // Return the restricted projection below.
  }
  if (ctx) {
    try {
      const dates = new Set();
      for (const member of state.academy.members) {
        for (const [day, entry] of Object.entries(member.days)) {
          if (entry?.status === "scheduled") dates.add(day);
        }
      }
      const meals = await readMeals(ctx, [...dates].sort());
      if (meals) state.academyMeals = meals;
    } catch {
      state.academyMeals = { unavailable: true, windows: {} };
    }
    return injected || state.academyMeals ? JSON.stringify(state) : value;
  }
  delete state.academy;
  state.academyRestricted = true;
  if (Array.isArray(state.changeLog)) state.changeLog = state.changeLog.filter(entry => entry?.type !== "academy-schedule");
  return JSON.stringify(state);
}

module.exports = { authorize, project, validSchedule };
