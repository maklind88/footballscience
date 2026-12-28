const { readHomeTestTraining } = require("./home-test-training.js");
const { validActivityId } = require("./player-home-schedule.js");
const { hasPlayerSchedule } = require("./game-model-focus-schedule.js");
const { readPlayerScope } = require("../../apps/player/server/player-access.cjs");

const types = new Set(["training", "match", "recovery", "off", "travel", "meeting", "other"]);
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function isSharedActivity(activity) {
  if (!validActivityId(activity.id) || !types.has(activity.type)
    || typeof activity.title !== "string" || !activity.title.trim()) return false;
  // Staff can also use Other for internal work. Only team-visible titles and
  // scheduled meals are meaningful to the player in this category.
  return activity.type !== "other" || ["public", "team"].includes(activity.visibility)
    || /^(breakfast|lunch|dinner|snack|meal)\b/i.test(activity.title.trim());
}

function projectHomeAgenda(week, activities, plans) {
  const monday = Date.parse(week + "T00:00:00Z");
  const days = Array.from({ length: 7 }, (_, i) => ({
    date: new Date(monday + i * 86400000).toISOString().slice(0, 10), activities: [],
  }));
  const byDate = new Map(days.map(day => [day.date, day]));
  const ordered = activities.filter(row => byDate.has(row.date))
    .sort((a, b) => (a.plannerOrder ?? Infinity) - (b.plannerOrder ?? Infinity));
  for (const row of ordered) {
    const time = typeof row.time === "string" && timePattern.test(row.time) ? row.time : null;
    const plan = row.type === "training" && plans?.get(row.id);
    byDate.get(row.date).activities.push({
      type: row.type, title: row.title.trim().slice(0, 180), time, ...(plan && { plan }),
    });
  }
  for (const day of days) day.activities.sort((a, b) => (a.time ?? "24:00").localeCompare(b.time ?? "24:00"));
  return { week, days };
}

async function readHomeAgenda({ week, activities, readRows, readPlans, actorId, playerId, today, profileName,
  readTestRecord, goalkeeper = false }) {
  // Leave headroom for the rest of the 16s player request, even if a
  // large planner snapshot is slow. No unverified data on a timeout.
  const deadline = AbortSignal.timeout(5500);
  const expired = new Promise(resolve => deadline.addEventListener("abort", () => resolve(null), { once: true }));
  const verified = await Promise.race([verifyScope(readRows, actorId, playerId), expired]);
  if (!verified) return null;
  const { teamEvent } = await import("../../src/modules/session-planner/session-player-sharing.mjs");
  const visible = activities.filter(row => teamEvent(row) && isSharedActivity(row));
  const end = new Date(Date.parse(week + "T00:00:00Z") + 7 * 86400000).toISOString().slice(0, 10);
  const training = visible.some(row => row.type === "training" && row.date >= week && row.date < end);
  // Avoid extra reads on ordinary profiles. The registry, account link, tenant,
  // user and player IDs are all checked independently of this display-name filter.
  const sample = profileName?.trim().toLowerCase() === "test spelare"
    ? Promise.race([readHomeTestTraining({ scope: verified, actorId, playerId, today, readRows,
      readRecord: readTestRecord }), expired]).catch(() => null) : null;
  const plans = training ? await Promise.race([readPlans({ week, activities: visible, goalkeeper }), expired]).catch(() => null) : null;
  const agenda = projectHomeAgenda(week, visible, plans);
  const extra = await sample;
  const day = agenda.days.find(item => item.date === today);
  if (extra && day && !day.activities.some(row => row.plan)) {
    day.activities.push(extra);
    day.activities.sort((a, b) => (a.time ?? "24:00").localeCompare(b.time ?? "24:00"));
  }
  return agenda;
}

async function verifyScope(readRows, actorId, playerId) {
  const scope = await readPlayerScope(readRows, actorId, playerId);
  if (!scope) return null;
  const tenant = { teamId: scope.team_id.slice(3), organizationId: scope.organization_id.slice(3) };
  return await hasPlayerSchedule(tenant, readRows) ? tenant : null;
}

module.exports = { readHomeAgenda, verifyPlayerScheduleScope: verifyScope };
