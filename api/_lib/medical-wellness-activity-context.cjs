const { currentCourageActivity } = require("./performance-checkins.js");
const { projectTodaySchedule } = require("./player-home-schedule.js");

const dayInMs = 86_400_000;

async function readMedicalWellnessActivityContext(fields, reports, { rpc, readActivities }) {
  const dates = [...new Set(reports.map(({ date }) => date))].sort();
  if (!dates.length) return [];

  const recorded = await rpc("read_performance_medical_wellness_activity_context", {
    ...fields, p_report_days: dates,
  });
  if (!Array.isArray(recorded) || !recorded.length) return [];

  const end = new Date(Date.parse(dates.at(-1)) + dayInMs).toISOString().slice(0, 10);
  const activities = await readActivities(dates[0], end);
  // The shared Schedule loader excludes duplicate and removed activity IDs.
  const schedule = new Map(activities.map((activity) => [activity.id, activity]));
  const allowedDates = new Set(dates);
  const now = new Date();
  return recorded.flatMap(({ activityId, date, type: recordedType }) => {
    const activity = schedule.get(activityId);
    if (!activity || !allowedDates.has(date) || (recordedType && recordedType !== activity.type) ||
        !currentCourageActivity(activity, now)) return [];
    const [published] = projectTodaySchedule([activity], date).activities;
    return published ? [{ date, type: published.type, title: published.title, source: "recorded-rpe" }] : [];
  });
}

module.exports = { readMedicalWellnessActivityContext };
