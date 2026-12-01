const sessionTypes = new Set(["training", "match"]);
const teamVisibility = new Set(["", "team", "public"]);
const unavailableStatuses = new Set(["draft", "cancelled", "canceled", "postponed", "archived"]);
const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function sessionForDay(activity, date) {
  const { time, type, title, visibility, status } = activity;
  const audience = typeof visibility === "string" ? visibility.trim().toLowerCase() : visibility;
  const state = typeof status === "string" ? status.trim().toLowerCase() : status;
  if (activity.date !== date || !sessionTypes.has(type) || !teamVisibility.has(audience ?? "")
      || unavailableStatuses.has(state) || activity.archivedAt || activity.deletedAt
      || activity.cancelledAt || activity.canceledAt || activity.cancelled || activity.canceled) return [];

  const name = typeof title === "string" ? title.trim().slice(0, 160) : "";
  return name ? [{ time: typeof time === "string" && clockTime.test(time) ? time : null, type, title: name }] : [];
}

function projectTodaySchedule(activities, date) {
  return { date, activities: [...activities].flatMap((activity) => sessionForDay(activity, date))
    .sort((a, b) => (a.time ?? "24:00").localeCompare(b.time ?? "24:00")) };
}

module.exports = { projectTodaySchedule };
