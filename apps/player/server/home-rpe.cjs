const { readPlayerScope } = require("./player-access.cjs");
const { assignedRpeEntries, scheduledRpeActivities, mergeScheduledRpeEntries } = require("../../../api/_lib/performance-player-rpe.js");

// Manual assignments have no fixed closing date. Read only unscored IDs/dates
// from this authenticated player's team, then match the current Schedule.
async function readAssignments(readRows, binding, week) {
  const { p_user_id: userId, p_player_id: playerId } = binding;
  const signal = AbortSignal.timeout(6000);
  const query = (table, params) => readRows(table, params, {
    fetchImpl: (url, options) => fetch(url, { ...options, signal }),
  });
  const scope = await readPlayerScope(query, userId, playerId);
  if (!scope) throw new Error("Player binding unavailable.");
  const result = await query("performance_rpe_checkins", {
    ...scope, player_id: "eq." + playerId, activity_date: "lt." + week, rating: "is.null",
    select: "activity_id,activity_date", order: "activity_date.desc,activity_id", limit: "501",
  });
  if (!result.ok || !Array.isArray(result.rows) || result.rows.length > 500) throw new Error("Earlier sessions unavailable.");
  return result.rows.map(({ activity_id, activity_date }) => ({ activityId: activity_id, date: activity_date, rating: null }));
}

async function earlierCheckins({ schedule, week, now, binding, auto, readRows, rpc }) {
  const previousWeek = new Date(Date.parse(week + "T00:00:00Z") - 7 * 86400000).toISOString().slice(0, 10);
  const past = new Map(schedule.filter(row => row.date < week).map(row => [row.id, row]));
  if (!past.size) return { earlierRpe: [] };
  // The automatic window can only cross one Monday. Do not evaluate clock
  // transitions for every historical session in the schedule.
  const recent = new Map([...past].filter(([, row]) => row.date >= previousWeek));
  const automatic = auto ? scheduledRpeActivities(recent, now) : new Map();
  const [manual, history] = await Promise.allSettled([
    readAssignments(readRows, binding, week),
    automatic.size ? rpc("read_performance_scheduled_rpe", {
      ...binding, p_week: previousWeek, p_activity_ids: [...automatic.keys()],
    }) : [],
  ]);
  const complete = Array.isArray(manual.value) && Array.isArray(history.value);
  const assigned = assignedRpeEntries(manual.value ?? [], past, now);
  // Never assume a failed history lookup means the player hasn't answered.
  const rows = Array.isArray(history.value)
    ? mergeScheduledRpeEntries(assigned, history.value, automatic, previousWeek, week)
    : assigned;
  return { earlierRpe: rows.filter(row => row.rating === null), ...(!complete && { earlierRpeUnavailable: true }) };
}

module.exports = { earlierCheckins };
