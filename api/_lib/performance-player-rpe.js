const { activeActivity, teamActivity } = require("./player-home-schedule.js");
const { currentCourageActivity } = require("./performance-checkins.js");
const { canRateScheduledActivity } = require("./performance-rpe-schedule.js");

const activityTypes = new Set(["training", "match", "recovery"]);
const assignedRating = (rating) => Number.isInteger(rating) && rating >= 0 && rating <= 10;
const activityTitle = (title) => typeof title === "string" && title.trim() ? title.trim().slice(0, 160) : "Activity";

function projectRpeEntry(activity, rating) {
  return { activityId: activity.id, date: activity.date, title: activityTitle(activity.title),
    ...(activityTypes.has(activity.type) ? { type: activity.type } : {}), rating: assignedRating(rating) ? rating : null };
}

function assignedRpeEntries(entries, activities, now) {
  return entries.flatMap(({ activityId, date, rating }) => {
    const activity = activities.get(activityId);
    return activity?.date === date && (assignedRating(rating) || activeActivity(activity)) && currentCourageActivity(activity, now) ? [projectRpeEntry(activity, rating)] : [];
  });
}

function scheduledRpeActivities(activities, now) {
  return new Map([...activities.values()].filter((activity) => teamActivity(activity) && canRateScheduledActivity(activity, now))
    .slice(0, 200).map((activity) => [activity.id, activity]));
}

function mergeScheduledRpeEntries(assigned, stored, scheduled, week, end) {
  const ratedIds = new Set(stored.filter(({ rating }) => assignedRating(rating)).map(({ activityId }) => activityId));
  const byActivity = new Map(assigned.filter(({ activityId, rating }) => assignedRating(rating) || !ratedIds.has(activityId))
    .map((entry) => [entry.activityId, entry]));
  for (const { activityId, date, rating, title, type } of stored) {
    if (date >= week && date < end && !byActivity.has(activityId) && assignedRating(rating)) {
      byActivity.set(activityId, projectRpeEntry({ id: activityId, date, title, type }, rating));
    }
  }
  for (const [id, activity] of scheduled) {
    if (!ratedIds.has(id) && !byActivity.has(id)) byActivity.set(id, projectRpeEntry(activity, null));
  }
  return [...byActivity.values()];
}

module.exports = { activityTitle, assignedRating, assignedRpeEntries, mergeScheduledRpeEntries, scheduledRpeActivities };
