const { APP_STATE_RECORDS_TABLE, readAppStateRecord } = require("./app-state-records-database.js");
const { fetchRows } = require("./leaderboard-database.js");
const { trainingWithMinutes } = require("./performance-rpe-schedule.js");

const plannerKey = "football-session-planner-v3";
const globalPlanner = { organization_id: "eq.global", state_key: "eq." + plannerKey, limit: "1" };
const startOnly = /^(?:[01]?\d|2[0-3]):[0-5]\d$/;

function projectMinutes(state, sharing) {
  const result = new Map();
  const { teamEvent, hasShareableExercises, playerPlanBlockTitle, playerPlanShareFields } = sharing;
  if (!teamEvent(state) || !state.sessions || typeof state.sessions !== "object" || Array.isArray(state.sessions)) return result;
  for (const [date, session] of Object.entries(state.sessions)) {
    const { sharedActivityId } = playerPlanShareFields(session, date);
    if (!sharedActivityId || !hasShareableExercises(session)) continue;
    let minutes = 0;
    for (const block of session.blocks) {
      const value = block?.minutes;
      if (!playerPlanBlockTitle(block) || !(typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value))) ||
          !Number.isSafeInteger(Number(value)) || Number(value) <= 0) {
        minutes = 0;
        break;
      }
      minutes += Number(value);
    }
    if (minutes > 0 && minutes < 1440) result.set(date, { sharedActivityId, minutes });
  }
  return result;
}

// A planner snapshot contains large boards. Retain only explicitly shared times and recheck
// the revision before every reuse, including after a withdrawal or deletion.
function createPlanMinutesReader({ readRecord = readAppStateRecord, readRows = fetchRows } = {}) {
  let cache;
  return async function readMinutes(sharing) {
    if (cache) {
      const meta = await readRows(APP_STATE_RECORDS_TABLE, {
        ...globalPlanner, select: "organization_id,state_key,removed,revision,value_hash",
      }, { fetchImpl: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(2500) }) });
      const row = meta?.ok && meta.rows?.length === 1 && meta.rows[0];
      if (row?.organization_id !== "global" || row.state_key !== plannerKey || row.removed !== false) return new Map();
      if (row.revision === cache.revision && row.value_hash === cache.hash) return cache.minutes;
    }
    const source = await readRecord(plannerKey);
    const entry = source?.ok && source.entry;
    if (entry?.key !== plannerKey || entry.organizationId !== "global" || entry.removed) return new Map();
    const minutes = projectMinutes(JSON.parse(entry.value), sharing);
    if (Number.isSafeInteger(entry.revision) && entry.revision > 0 && entry.hash) {
      cache = { revision: entry.revision, hash: entry.hash, minutes };
    }
    return minutes;
  };
}

const readPlanMinutes = createPlanMinutesReader();

async function withTrainingTimes(events, readMinutes = readPlanMinutes) {
  const dates = new Set(events.filter(event => event.type === "training" && typeof event.time === "string"
    && startOnly.test(event.time.trim())).map(event => event.date));
  if (!dates.size) return events;
  try {
    const sharing = await import("../../src/modules/session-planner/session-player-sharing.mjs");
    const eligible = [...dates].map(date => sharing.eligiblePlayerPlanEvent(events, date))
      .filter(event => event && typeof event.time === "string" && startOnly.test(event.time.trim()));
    if (!eligible.length) return events;
    const durations = await readMinutes(sharing);
    const timed = new Map();
    for (const event of eligible) {
      const plan = durations.get(event.date);
      if (plan?.sharedActivityId === event.id) timed.set(event.id, trainingWithMinutes(event, plan.minutes));
    }
    return events.map(event => timed.get(event.id) ?? event);
  } catch {
    // Absence of a verified shared duration keeps the normal Schedule estimate.
    return events;
  }
}

module.exports = { createPlanMinutesReader, withTrainingTimes };
