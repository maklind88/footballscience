const phoneSource = source => source === "oura_apple_health" || source === "oura_health_connect";
const phoneMinutes = value => Number.isInteger(value) && value >= 120 && value <= 1440;

function staffSleep(rows, selected, dates, linked) {
  if (!Array.isArray(rows)) return [];
  return rows.filter(row => row && selected.has(row.playerId) && linked.includes(row.playerId) &&
      dates.has(row.date) && phoneSource(row.sleepSource) && phoneMinutes(row.sleepMinutes))
    .map(({ playerId, date, sleepSource, sleepMinutes }) => ({ playerId, date, sleepSource, sleepMinutes }));
}
module.exports = { phoneSource, phoneMinutes, staffSleep };
