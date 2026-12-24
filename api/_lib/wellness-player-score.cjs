// FS Player ratings all run from 1 (least favourable) to 5. Imported /100
// scores and sleep duration have different units and never enter this series.
const validSleepMinutes = value => Number.isInteger(value) && value >= 0 && value <= 1440;
const validScore = value => Number.isFinite(value) && value >= 1 && value <= 5;

function projectPlayerScore({ sleepMinutes, wellnessScore, seasonAverage, seasonCount }) {
  const fields = {};
  if (validSleepMinutes(sleepMinutes)) fields.sleepMinutes = sleepMinutes;
  if (validScore(wellnessScore) && Number.isInteger(wellnessScore * 4)) {
    fields.wellnessScore = wellnessScore;
    if (Number.isSafeInteger(seasonCount) && seasonCount > 0 && validScore(seasonAverage)) {
      fields.seasonAverage = seasonAverage;
      fields.seasonCount = seasonCount;
    }
  }
  return fields;
}

module.exports = { validSleepMinutes, projectPlayerScore };
