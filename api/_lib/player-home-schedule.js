const sessionTypes = new Set(["training", "match"]);
const teamVisibility = new Set(["", "team", "public"]);
const unavailableStatuses = new Set(["draft", "cancelled", "canceled", "postponed", "archived"]);
const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function activeActivity(activity) {
  const { status } = activity;
  const state = typeof status === "string" ? status.trim().toLowerCase() : status;
  return !(unavailableStatuses.has(state) || activity.archivedAt || activity.deletedAt
    || activity.cancelledAt || activity.canceledAt || activity.cancelled || activity.canceled);
}

function teamActivity(activity) {
  const { visibility } = activity;
  const audience = typeof visibility === "string" ? visibility.trim().toLowerCase() : visibility;
  return activeActivity(activity) && teamVisibility.has(audience ?? "");
}

function sessionForDay(activity, date) {
  const { time, type, title } = activity;
  if (activity.date !== date || !sessionTypes.has(type) || !teamActivity(activity)) return [];

  const name = typeof title === "string" ? title.trim().slice(0, 160) : "";
  return name ? [{ time: typeof time === "string" && clockTime.test(time) ? time : null, type, title: name }] : [];
}

function compareTime(a, b) {
  return (a.time ?? "24:00").localeCompare(b.time ?? "24:00");
}

function projectTodaySchedule(activities, date) {
  return { date, activities: [...activities].flatMap((activity) => sessionForDay(activity, date))
    .sort(compareTime) };
}

function projectNextSession(activities, today) {
  let next = null;
  for (const activity of activities) {
    const date = activity.date;
    if (date <= today || (next && date > next.date)) continue;
    const [session] = sessionForDay(activity, date);
    if (!session || (next?.date === date && compareTime(next, session) <= 0)) continue;
    const instant = new Date(date + "T00:00:00Z");
    if (Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === date) {
      next = { date, ...session };
    }
  }
  return next;
}

function projectTrainingSessions(activities, date) {
  return [...activities].flatMap((activity) => {
    if (activity.type !== "training" || !validActivityId(activity.id)) return [];
    return sessionForDay(activity, date).map(({ title, time }) => ({ id: activity.id, title, time }));
  }).sort(compareTime);
}

function validActivityId(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 180 && id === id.trim() &&
    !/[\u0000-\u001f\u007f]/.test(id);
}

module.exports = { activeActivity, teamActivity, projectTodaySchedule, projectNextSession, projectTrainingSessions, validActivityId };
