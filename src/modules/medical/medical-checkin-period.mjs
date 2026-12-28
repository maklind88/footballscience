import { reportDate } from "./medical-wellness-body-report-model.mjs";
import { regionNames } from "../wellness/body-map-regions.mjs";

const utc = day => new Date(day + "T00:00:00Z");
const iso = date => date.toISOString().slice(0, 10);
const span = (start, end) => 1 + (utc(end) - utc(start)) / 86400000;

export function checkinPeriod(anchor, mode, from, today) {
  const first = utc(anchor);
  const last = utc(anchor);
  if (mode === "Week") {
    first.setUTCDate(first.getUTCDate() - (first.getUTCDay() + 6) % 7);
    last.setTime(first.getTime() + 6 * 86400000);
  } else if (mode === "Month") {
    first.setUTCDate(1);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
  }
  const start = iso(first) < from ? from : iso(first);
  const end = iso(last) > today ? today : iso(last);
  return { start, end, previous: start > from ? iso(new Date(+first - 86400000)) : null,
    next: end < today ? iso(new Date(+last + 86400000)) : null };
}

export function checkinSquad(data, teamId, roster) {
  const { from, today, queue } = data || {};
  if (data?.ok !== true || data.teamId !== teamId || !reportDate(from) || !reportDate(today)
    || span(from, today) !== 30 || !Array.isArray(queue)) throw Error("Invalid check-in window");
  const order = new Map(roster.map((player, index) => [player.id, { player, index }]));
  const ids = new Set();
  return queue.map(({ playerId, playerName, since, days }) => {
    if (typeof playerId !== "string" || !playerId.trim() || ids.has(playerId) || !playerName?.trim()
      || !reportDate(since) || since < from || since > today || !Array.isArray(days)) throw Error("Invalid roster");
    ids.add(playerId);
    const dates = new Set();
    for (const { date, mode, symptoms } of days) {
      if (!reportDate(date) || date < since || date > today || dates.has(date)
        || !["none", "reported"].includes(mode) || !Array.isArray(symptoms) || symptoms.length > 16
        || (mode === "none") !== (symptoms.length === 0) || symptoms.some(({ region, intensity }) =>
          !Object.hasOwn(regionNames, region) || !Number.isInteger(intensity) || intensity < 0 || intensity > 10)) {
        throw Error("Invalid report");
      }
      dates.add(date);
    }
    const { player, index = order.size } = order.get(playerId) || {};
    return { player, playerId, playerName, since, days, index };
  }).sort((a, b) => a.index - b.index || a.playerName.localeCompare(b.playerName));
}

export function summarizeCheckins(squad, { start, end }) {
  const counts = { submitted: 0, reported: 0, none: 0, missing: 0, total: 0 };
  const players = [];
  for (const member of squad) {
    if (member.since > end) continue;
    const total = span(member.since > start ? member.since : start, end);
    const days = member.days.filter(day => day.date >= start && day.date <= end)
      .sort((a,b) => b.date.localeCompare(a.date));
    const marked = days.filter(day => day.mode === "reported");
    const symptoms = marked.flatMap(day => day.symptoms).sort((a,b) => b.intensity - a.intensity);
    const regions = [...new Set(symptoms.map(item => regionNames[item.region]))];
    const submitted = days.length, reported = marked.length;
    const stats = { submitted, reported, total, none: submitted - reported, missing: total - submitted };
    for (const key of Object.keys(counts)) counts[key] += stats[key];
    players.push({ ...member, source: member, days, stats, regions, peak: symptoms[0]?.intensity });
  }
  return { players, counts };
}
