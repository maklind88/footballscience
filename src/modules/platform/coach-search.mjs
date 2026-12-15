import { formatHomeDate, isDateInHomeSeason } from "../home/home-season-dates.mjs";
import { platformSidebarPrimaryOrder, platformSidebarMoreOrder } from "../../core/workspace-defaults.mjs";

// Keep the owner's SDP entry exclusively in More.
const destinations = new Set(["home", ...platformSidebarPrimaryOrder, ...platformSidebarMoreOrder.filter(id => id !== "sdp")]);
const clean = value => String(value ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim();
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" });

function validDate(value) {
  if (!datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

function dateTerms(date) {
  return `${date} ${formatHomeDate(date)} ${monthFormat.format(new Date(`${date}T00:00:00Z`))}`;
}

function visibleWorkspaces(api) {
  return api.getWorkspaces().filter(item => destinations.has(item.id) && (!item.hiddenFromNav || item.id === "home"));
}

function scopedEvents(api, season) {
  return (api.getSchedule()?.events || []).filter(event => validDate(event?.date) && isDateInHomeSeason(event.date, season));
}

function makeRow(type, id, title, detail, keywords = "") {
  return { type, id, title, detail, keywords };
}

export function getCoachResults(api, query = "") {
  if (!api.getUser()?.id) return [];
  const workspaces = visibleWorkspaces(api);
  const allowed = id => workspaces.some(item => item.id === id);
  const inHome = api.getActive() === "home" && allowed("home");
  const parts = clean(query).split(/\s+/).filter(Boolean);
  const date = inHome ? api.dashboard.getHomeDate() : api.dashboard.getTodayValue();
  const season = inHome ? api.dashboard.getHomeSeason() : null;
  const rows = [];
  if (inHome) {
    for (const [type, name] of [["team", "Team Meeting"], ["technical", "Technical Staff Meeting"]]) {
      if (api.meetingButton(type)) rows.push(makeRow("meeting", type, name, `Presentation · ${formatHomeDate(date)}`, dateTerms(date)));
    }
    if (api.leaderboardButton()) rows.push(makeRow("leaderboard", "current", "Leaderboard", "Current month"));
  }
  if (allowed("schedule")) {
    const entered = clean(query);
    const selected = validDate(entered) ? entered : date;
    if (validDate(selected) && isDateInHomeSeason(selected, season)) {
      rows.push(makeRow("date", selected, formatHomeDate(selected), "Schedule", dateTerms(selected)));
    }
    const seen = new Set();
    for (const event of scopedEvents(api, season)) {
      if (!parts.length && event.date !== date) continue;
      const isSession = allowed("session-planner") && api.isTraining(event);
      const key = `${event.date}/${event.title}/${isSession}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const title = event.title || (isSession ? "Training" : "Schedule");
      const detail = [isSession ? "Sessions" : "Schedule", formatHomeDate(event.date), event.time].filter(Boolean).join(" · ");
      rows.push(makeRow(isSession ? "session" : "date", event.date, title, detail, `${event.type} ${dateTerms(event.date)}`));
    }
  }
  if (parts.length && allowed("player-profiles")) {
    for (const player of api.getPlayers()) {
      if (!player?.name || !player.id || player.archived || player.archivedAt) continue;
      const number = player.number ? `#${player.number}` : "";
      rows.push(makeRow("player", player.id, player.name, ["Squad Room", player.position, number].filter(Boolean).join(" · ")));
    }
  }
  for (const item of workspaces) {
    rows.push(makeRow("workspace", item.id, api.getLabel(item), "Workspace", item.title));
  }
  if (!parts.length) return rows.slice(0, 9);
  const matching = rows.filter(row => {
    const content = clean(`${row.title} ${row.detail} ${row.keywords}`);
    return parts.every(part => content.includes(part));
  });
  const rank = row => clean(row.title) === clean(query) ? 2 : clean(row.title).startsWith(parts[0]) ? 1 : 0;
  return matching.sort((a, b) => rank(b) - rank(a)).slice(0, 30);
}

export function getHomeReminders(api) {
  const user = api.getUser();
  if (!user?.id || api.getActive() !== "home") return [];
  const workspaces = visibleWorkspaces(api);
  if (!workspaces.some(w => w.id === "home")) return [];
  const reminders = [];
  const chat = api.chatBadge();
  if (chat) reminders.push(makeRow("chat", "chat", "Team chat", `${chat} unread`));
  for (const task of api.getTasks()) {
    if (task.status !== "open" || task.assignedTo !== user.id || task.createdBy === user.id || task.scope !== "team") continue;
    reminders.push(makeRow("task", task.id, task.title, "Assigned to you"));
  }
  if (workspaces.some(w => w.id === "schedule")) {
    const today = api.dashboard.getTodayValue();
    const events = scopedEvents(api, api.dashboard.getHomeSeason())
      .filter(event => event.date >= today && (event.type === "match" || api.isTraining(event)))
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || ""));
    for (const event of events.slice(0, 3)) {
      const detail = [event.type === "match" ? "Match" : "Training", formatHomeDate(event.date), event.time].filter(Boolean).join(" · ");
      reminders.push(makeRow("date", event.date, event.title || "Schedule", detail, event.time || ""));
    }
  }
  return reminders;
}
