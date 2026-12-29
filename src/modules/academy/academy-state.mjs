import { plannerTraining } from "../session-planner/session-planner-training.mjs";

export function validDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function academyEntry(status, reason = "") {
  if (!["scheduled", "available", "unavailable", "unknown"].includes(status)) throw new Error("Invalid availability.");
  if (typeof reason !== "string" || reason.length > 120 || /[\u0000-\u001f]/.test(reason)) throw new Error("Check the reason (120 characters maximum).");
  return { status, reason: status === "unavailable" ? reason.trim() : "" };
}

export const isGuest = profile => Boolean(profile?.id && profile.name && !profile.archivedAt &&
  profile.countsInSquad === false && ["academy", "guest"].includes(profile.rosterType));

export function getAcademyPlanningDecision(profileState, profile, dateValue, hasTraining = true) {
  if (!profile?.id || profile.countsInSquad === true || !validDate(dateValue)) return null;
  if (profileState?.academyRestricted && profile.rosterType === "academy" && !profile.temporaryFrom && !profile.temporaryTo) return false;
  const members = profileState?.academy?.members;
  const member = Array.isArray(members) && members.find(m => m?.playerId === profile.id);
  if (!member) return null;
  if (profile.archivedAt || profileState.removedPlayerIds?.includes(profile.id)) return false;
  const entry = member.days?.[dateValue];
  if (entry) return hasTraining && entry.status === "scheduled";
  // Only pre-existing bounded guest spells can precede the Academy calendar.
  if (dateValue < member.from && (profile.temporaryFrom || profile.temporaryTo)) return null;
  return false;
}

export function academyDays(events = []) {
  const days = {};
  for (const event of events) {
    if (!event || !validDate(event.date)) continue;
    const { date, type } = event;
    const current = days[date];
    const training = plannerTraining(event);
    if (training) {
      const time = event.time || "";
      if (current?.training && current.time && (!time || current.time <= time)) continue;
      days[date] = { time, training: true, label: "Training" };
    } else if (!current?.training && (type === "match" || type === "off")) {
      days[date] = { training: false, time: "", label: type === "match" ? "Match" : "OFF" };
    }
  }
  return days;
}

function initialDate(today, players, days) {
  const monday = new Date(today + "T12:00:00Z");
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const start = monday.toISOString().slice(0, 10);
  monday.setUTCDate(monday.getUTCDate() + 6);
  const end = monday.toISOString().slice(0, 10);
  const dates = Object.keys(days).filter(date => days[date].training && date >= start).sort();
  if (dates.some(d => d <= end)) return today;
  return dates.find(date => players.some(p => p.days[date])) || today;
}

export function readAcademy({ state, events, today, canEdit, canOpenSession }) {
  const { members = [] } = state.academy || {};
  const days = academyDays(events);
  const available = new Map(state.players.filter(isGuest).map(p => [p.id, p]));
  const players = [];
  for (const { playerId, days: decisions } of members) {
    const p = available.get(playerId);
    if (!p) continue;
    // A cancellation suppresses the invitation without editing the player's history.
    const visible = { ...decisions };
    for (const [date, entry] of Object.entries(visible)) {
      if (entry.status === "scheduled" && !days[date]?.training) visible[date] = academyEntry("available");
    }
    players.push({ id: p.id, name: p.name, position: p.position, photoUrl: p.photoUrl, days: visible });
    available.delete(playerId);
  }
  const guests = [...available.values()].map(({ id, name, position }) => ({ id, name, position }));
  return { players, guests, days, today, initialDate: initialDate(today, players, days), canEdit, canOpenSession };
}
