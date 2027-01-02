const { isWellnessDay } = require("./wellness-body-report.cjs");

// FS Player ratings all run from 1 (least favourable) to 5. Imported /100
// scores and sleep duration have different units and never enter this series.
const validSleepMinutes = value => Number.isInteger(value) && value >= 0 && value <= 1440;
const validScore = value => Number.isFinite(value) && value >= 1 && value <= 5;

const validSleepSource = value => value === "oura_manual" || value === "oura_csv";

// Keep PostgreSQL microseconds intact when the player sends the revision back.
function validWellnessRevision(value) {
  return typeof value === "string" && isWellnessDay(value.slice(0, 10)) &&
    /^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(value.slice(10));
}

function projectPlayerScore({ sleepMinutes, sleepSource, wellnessScore, seasonAverage, seasonCount, editedAt }) {
  const fields = {};
  if (validWellnessRevision(editedAt)) fields.editedAt = editedAt;
  if (validSleepMinutes(sleepMinutes)) {
    fields.sleepMinutes = sleepMinutes;
    if (validSleepSource(sleepSource)) fields.sleepSource = sleepSource;
  }
  if (validScore(wellnessScore) && Number.isInteger(wellnessScore * 4)) {
    fields.wellnessScore = wellnessScore;
    if (Number.isSafeInteger(seasonCount) && seasonCount > 0 && validScore(seasonAverage)) {
      fields.seasonAverage = seasonAverage;
      fields.seasonCount = seasonCount;
    }
  }
  return fields;
}

module.exports = { validSleepMinutes, validSleepSource, validWellnessRevision, projectPlayerScore };
