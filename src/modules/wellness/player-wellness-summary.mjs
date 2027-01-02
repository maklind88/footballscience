const rating = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
const validRating = value => Number.isFinite(value) && value >= 1 && value <= 5;

export function formatSleep(minutes) {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) return "";
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)}h${rest ? ` ${rest}m` : ""}`;
}

// Only the Player App has comparable 1–5 ratings. Imported /100 scores stay separate.
export function playerWellnessSummary(row) {
  if (row?.source !== "player") return null;
  const { wellnessScore, seasonAverage, seasonCount } = row;
  const sleep = formatSleep(row.sleepMinutes);
  const score = validRating(wellnessScore) ? rating.format(wellnessScore) : "";
  const summary = { sleep, score, average: "", comparison: "", edited: Boolean(row.editedAt) };
  if (!score || !validRating(seasonAverage) || !Number.isSafeInteger(seasonCount) || seasonCount <= 0) return summary;
  const difference = Math.round(wellnessScore * 100) - Math.round(seasonAverage * 100);
  const delta = difference === 0 ? "Level" : (difference > 0 ? "+" : "−") + rating.format(Math.abs(difference) / 100);
  return {
    ...summary, average: rating.format(seasonAverage),
    comparison: `${delta} · ${seasonCount} prior ${seasonCount === 1 ? "day" : "days"}`,
  };
}
