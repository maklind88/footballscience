// Only origin-wide estimates belong here. Neither the disk's free space
// nor the separate localStorage limit can be derived from a browser quota.
const day = 86400000;
const utcDay = time => Math.floor(time / day);

function valid(sample) {
  return Number.isSafeInteger(sample?.time) && sample.time >= 0 &&
    Number.isSafeInteger(sample.usage) && sample.usage >= 0 &&
    Number.isSafeInteger(sample.quota) && sample.quota > 0;
}

// Keep one numeric reading per UTC day. A late result from another tab cannot
// replace a newer one. Resolve exact time ties conservatively in either order.
export function nextSamples(samples, current) {
  const previous = Array.isArray(samples) ? samples : [];
  const days = new Map();
  for (const item of [...previous, current]) {
    if (!valid(item)) continue;
    const { time, usage, quota } = item;
    const key = utcDay(time), saved = days.get(key);
    if (!saved || time > saved.time || (time === saved.time &&
      (usage > saved.usage || (usage === saved.usage && quota < saved.quota)))) {
      days.set(key, { time, usage, quota });
    }
  }
  const sorted = [...days.values()].sort((a, b) => a.time - b.time);
  if (!sorted.length) return [];
  const firstDay = utcDay(sorted.at(-1).time) - 30;
  return sorted.filter(item => utcDay(item.time) >= firstDay);
}

function trendSamples(samples, current) {
  const older = Array.isArray(samples) ? samples.filter(item => valid(item) && item.time < current.time) : [];
  const recent = nextSamples(older, current).slice(-8);
  // Relearn the trend after a material decrease, e.g. archiving. Small
  // fluctuations in estimates should not restart the forecast every day.
  for (let i = recent.length - 1; i > 0; i--) {
    if (recent[i].usage < 0.95 * recent[i - 1].usage) return recent.slice(i);
  }
  return recent;
}

// Use the lower median of growth rates over actual elapsed times. Require
// growth in at least two independent intervals. A single spike can still
// raise the immediate quota warning.
function growthRate(points) {
  const rates = [];
  let increases = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    if (points[i + 1].usage > a.usage) increases++;
    for (let j = i + 1; j < points.length; j++) {
      if (points.length === 3 && j - i > 1) continue;
      const b = points[j];
      rates.push((b.usage - a.usage) / ((b.time - a.time) / day));
    }
  }
  rates.sort((a, b) => a - b);
  const rate = rates[Math.floor((rates.length - 1) / 2)];
  return increases >= 2 ? rate : Math.min(0, rate);
}

export function forecastStorage(samples, current) {
  if (!valid(current)) {
    return { level: "unknown", remaining: null, ratio: null, bytesPerDay: null, daysLeft: null, count: 0, spanDays: 0 };
  }
  const points = trendSamples(samples, current);
  const count = points.length, spanDays = (current.time - points[0].time) / day;
  const remaining = Math.max(0, current.quota - current.usage);
  const ratio = Math.min(1, current.usage / current.quota);
  const bytesPerDay = count >= 3 && spanDays >= 2 ? growthRate(points) : null;
  const daysLeft = bytesPerDay > 0 ? remaining / bytesPerDay : null;
  const level = ratio >= 0.95 || (daysLeft !== null && daysLeft <= 7) ? "critical"
    : ratio >= 0.8 || (daysLeft !== null && daysLeft <= 30) ? "warning" : "ok";
  return { level, remaining, ratio, bytesPerDay, daysLeft, count, spanDays };
}
