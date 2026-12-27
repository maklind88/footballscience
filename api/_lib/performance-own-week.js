const { projectActuals } = require("./performance-gps-actuals.js");
const keys = ["distance", "hsr", "sprint"];

async function ownWeek(rpc, user, playerId, week, activities) {
  const ids = [...activities.keys()];
  if (!ids.length) return [];
  const data = await rpc("read_performance_own_week", { p_user:user, p_player:playerId, p_week:week, p_activities:ids });
  if (data?.playerId !== playerId || !Array.isArray(data.plans) || !Array.isArray(data.gps)) return null;
  const plan = new Map();
  for (const row of data.plans) {
    if (!activities.has(row?.activityId)) continue;
    if (plan.has(row.activityId)) return null;
    plan.set(row.activityId, Object.fromEntries(keys.filter(k => Number.isSafeInteger(row[k]) && row[k] >= 0 && row[k] <= 1000000)
      .map(k => [k,row[k]])));
  }
  const gps = new Map(projectActuals(data.gps,[playerId],ids).map(row => [row.activityId,row]));
  return ids.flatMap(activityId => {
    const { title, type, date, time } = activities.get(activityId);
    const targets = plan.get(activityId) || {};
    const row = gps.get(activityId);
    const actual = {}, held = [];
    for (const key of keys) {
      if (!Number.isFinite(row?.metrics[key])) continue;
      if (row.comparable.includes(key)) actual[key] = row.metrics[key];
      else held.push(key);
    }
    if (!Object.keys(targets).length && !row) return [];
    return [{activityId,date,type,time:time || "",title:String(title || type).slice(0,160),targets,actual,held}];
  }).sort((a,b) => a.date.localeCompare(b.date) || String(a.time).localeCompare(String(b.time)));
}
module.exports = { ownWeek };
