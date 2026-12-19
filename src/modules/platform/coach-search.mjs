import { formatHomeDate, isDateInHomeSeason } from "../home/home-season-dates.mjs";
import { platformSidebarPrimaryOrder, platformSidebarMoreOrder } from "../../core/workspace-defaults.mjs";

// Private workspaces are available exclusively in More.
const destinations = new Set(["home", ...platformSidebarPrimaryOrder,
  ...platformSidebarMoreOrder.filter(id => !["sdp", "season-review"].includes(id))]);
// Split punctuation in names while keeping date and time fragments like 2027-03 and 10:30 intact.
function clean(value) {
  const folded = String(value ?? "").normalize("NFKD").replace(/[\p{M}'’]/gu, "").toLowerCase();
  return folded.match(/\d+(?:[-:]\d+)+|[\p{L}\p{N}#]+/gu)?.join(" ") || "";
}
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

function rankMatches(rows, needle, parts) {
  const matches = [];
  const workspaceQuery = rows.some(row => row.type === "workspace" && clean(row.title) === needle);
  for (const row of rows) {
    const title = clean(row.title);
    // "Schedule" should not match every fixture just because its source is Schedule.
    const detail = workspaceQuery && ["date", "session", "player"].includes(row.type)
      ? row.detail.split(" · ").slice(1).join(" ") : row.detail;
    const content = `${title} ${clean(detail)} ${clean(row.keywords)}`;
    if (!parts.every(part => content.includes(part))) continue;
    // Favor names and destinations over a long run of similarly named fixtures.
    const shortcut = row.type === "player" || row.type === "workspace";
    const words = title.split(" ");
    const wordStarts = parts.every(part => words.some(word => word.startsWith(part)));
    let score = 0;
    if (title === needle || (row.type === "player" && row.keywords === `#${needle}`)) score = 6;
    else if (shortcut && wordStarts) score = 5;
    else if (title.startsWith(needle)) score = 4;
    else if (wordStarts) score = 3;
    else if (parts.every(part => title.includes(part))) score = 2;
    else if (parts.some(part => title.includes(part))) score = 1;
    matches.push({ row, score });
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, 30).map(match => match.row);
}

export function getCoachSearchFilters(api) {
  if (!api.getUser()?.id || api.getActive() !== "home") return [];
  const ids = new Set(visibleWorkspaces(api).map(item => item.id));
  if (!ids.has("home")) return [];
  const filters = ["all"];
  if (ids.has("player-profiles")) filters.push("player");
  if (ids.has("schedule") && ids.has("session-planner")) filters.push("session");
  if (ids.has("schedule")) filters.push("match");
  return filters;
}

export function getCoachResults(api, query = "", filter = "all") {
  if (!api.getUser()?.id || api.getActive() !== "home") return [];
  const workspaces = visibleWorkspaces(api);
  const allowed = id => workspaces.some(item => item.id === id);
  if (!allowed("home")) return [];
  const entered = String(query ?? "").trim();
  const needle = clean(entered).replace(/# (\d)/g, "#$1");
  if (entered && !needle) return [];
  const parts = needle.split(" ").filter(Boolean);
  const shirt = parts.find(part => /^#\d+$/.test(part));
  const rows = [];
  const all = filter === "all";
  if ((filter === "player" || (all && parts.length)) && allowed("player-profiles")) {
    for (const player of api.getPlayers()) {
      if (!player?.name || !player.id || player.archived || player.archivedAt || player.deletedAt) continue;
      const number = String(player.number ?? "").trim().replace(/^#\s*/, "");
      const tag = number ? `#${number}` : "";
      if (shirt && tag !== shirt) continue;
      rows.push(makeRow("player", player.id, player.name, ["Squad Room", player.position, tag].filter(Boolean).join(" · "), tag));
    }
  }
  if (filter === "player" || shirt) {
    return parts.length ? rankMatches(rows, needle, parts)
      : rows.sort((a, b) => a.title.localeCompare(b.title)).slice(0, 30);
  }
  const date = api.dashboard.getHomeDate();
  const season = api.dashboard.getHomeSeason();
  if (all) {
    for (const [type, name] of [["team", "Team Meeting"], ["technical", "Technical Staff Meeting"]]) {
      if (api.meetingButton(type)) rows.push(makeRow("meeting", type, name, `Presentation · ${formatHomeDate(date)}`, dateTerms(date)));
    }
    if (api.leaderboardButton()) rows.push(makeRow("leaderboard", "current", "Leaderboard", "Current month"));
  }
  if (allowed("schedule") && (all || filter === "match" || (filter === "session" && allowed("session-planner")))) {
    const selected = validDate(entered) ? entered : date;
    if (all && validDate(selected) && isDateInHomeSeason(selected, season)) {
      rows.push(makeRow("date", selected, formatHomeDate(selected), "Schedule", dateTerms(selected)));
    }
    const seen = new Set();
    const events = scopedEvents(api, season);
    if (!all && !parts.length) {
      // Browse upcoming dates first, followed by the most recent past dates.
      const today = api.dashboard.getTodayValue();
      events.sort((a, b) => {
        if ((a.date < today) !== (b.date < today)) return a.date < today ? 1 : -1;
        return (a.date < today ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date))
          || (a.time || "").localeCompare(b.time || "");
      });
    }
    for (const event of events) {
      if (all && !parts.length && event.date !== date) continue;
      const match = event.type === "match";
      const isSession = !match && allowed("session-planner") && api.isTraining(event);
      if ((filter === "match" && !match) || (filter === "session" && !isSession)) continue;
      const key = `${event.date}/${event.title}/${event.type}/${event.time || ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const title = event.title || (match ? "Match" : isSession ? "Training" : "Schedule");
      const detail = [isSession ? "Sessions" : "Schedule", formatHomeDate(event.date), event.time].filter(Boolean).join(" · ");
      const row = makeRow(isSession ? "session" : "date", event.date, title, detail, `${event.type} ${dateTerms(event.date)}`);
      if (match) row.eventType = "match";
      rows.push(row);
      if (!all && !parts.length && rows.length === 30) break;
    }
  }
  if (!all) return parts.length ? rankMatches(rows, needle, parts) : rows;
  for (const item of workspaces) {
    if (!parts.length && item.id === "home") continue;
    rows.push(makeRow("workspace", item.id, api.getLabel(item), "Workspace", item.title));
  }
  return parts.length ? rankMatches(rows, needle, parts) : rows.slice(0, 9);
}

export function getHomeReminders(api) {
  const user = api.getUser();
  if (!user?.id) return [];
  const workspaces = visibleWorkspaces(api);
  if (!workspaces.some(w => w.id === "home")) return [];
  const reminders = [];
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
      // The date is the navigation target. Several different events can share it and the time.
      const row = makeRow("date", event.date, event.title || "Schedule", detail, event.time || "");
      reminders.push({ ...row, eventId: event.id });
    }
  }
  return reminders;
}
