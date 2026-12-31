import { formatHomeDate, isDateInHomeSeason } from "./home-season-dates.mjs";
import { selectPerformanceSquadPlayers } from "../performance/performance-squad-roster.mjs";
import { resolveLeaderboardProfilePhoto } from "../leaderboard/leaderboard-ui-helpers.mjs";

const coach = ["admin", "coach", "team-admin", "club-admin"];
// Only informational changes have a read receipt. Actions follow their source's completion state.
const kinds = new Map([
  ["leadership", [["performance"], "idp", "feedback", "hot", "Open Leadership", true, 0]],
  ["reflections", [coach, "idp", "feedback", "hot", "Open IDP", true, 0]],
  ["training-review", [coach, "session-planner", "review", "due", "Reflect", true, 1]],
  ["idp-training", [coach, "idp", "idp", "due", "Open Player Board", true, 2]],
  ["idp-reviews", [coach, "idp", "idp", "due", "Open IDP", true, 4]],
  ["availability", [coach, "player-profiles", "staff", "update", "Open Squad", false, 3]],
  ["body-medical", [["medical"], "medical-team", "body", "hot", "Open Medical inbox", true, 0]],
  ["medical-followup", [["medical"], "medical-team", "clock", "due", "Open Medical inbox", true, 1]],
  ["rtp-review", [["medical"], "medical-team", "cycle", "due", "Open cases", true, 3]],
  ["body-performance", [["performance"], "performance-room", "body", "hot", "Open Performance", false, 0]],
  ["rpe-missing", [["performance"], "performance-room", "pulse", "due", "Open RPE", true, 1]],
  ["session-load", [["performance"], "performance-room", "pulse", "update", "Review session", false, 3]],
  ["wellness-complete", [["performance"], "performance-room", "check", "update", "Open Wellness", false, 5]],
  ["participation", [["performance"], "player-profiles", "staff", "update", "Open Squad", false, 4]],
  ["schedule-change", [null, "schedule", "cal", "update", "Open Schedule", false, 2]],
]);

function copy(item, today) {
  const { count, date, kind, total } = item;
  const plural = count === 1 ? "" : "s";
  const players = count + " player" + plural;
  const day = date === today ? "Today" : formatHomeDate(date);
  switch (kind) {
    case "leadership": return [players + (count === 1 ? " needs" : " need") + " a reply", "Leadership · Player reflections"];
    case "training-review": {
      const session = date === today ? "Today’s training" : "Training · " + day;
      const range = item.start && item.end ? " · " + item.start + "–" + item.end : "";
      return [item.personalPending ? "My reflection" : "Team reflection", session + range];
    }
    case "reflections": return [players + " shared feedback", "FS Player · Unread reflections"];
    case "idp-training": return ["IDP exercise ready", [day, item.time, "Review on Player Board"].filter(Boolean).join(" · ")];
    case "idp-reviews": return [count + " IDP review" + plural + " due", "Player development"];
    case "availability": return ["Player availability updated", "Squad · " + players];
    case "participation": return ["Participation plan updated", players + " · " + day];
    case "body-medical": case "body-performance": return [count + " new body map report" + plural,
      "FS Player · " + (kind === "body-medical" ? "Awaiting medical review" : "Review training load")];
    case "medical-followup": return [count + " follow-up" + plural + " due", "Medical · " + day];
    case "rtp-review": return [count + " return-to-play review" + plural + " due", "Medical · " + day];
    case "rpe-missing": return [count + " RPE response" + plural + " missing", "NCC Training · " + (total - count) + " of " + total + " received"];
    case "session-load": return ["Session load above plan", "Team distance · " + item.value + "% above target"];
    case "wellness-complete": return ["Morning check-ins complete", "Wellness · " + count + " of " + total + " received"];
    case "schedule-change": return [item.title, [day, item.previous ? item.previous + " → " + item.start : item.start,
      item.location].filter(Boolean).join(" · ")];
  }
}

function attachSenders(row, item, players) {
  const assigned = new Set(item.playerIds);
  if (!item.count || item.count !== assigned.size || assigned.size !== item.playerIds.length ||
    item.playerIds.some(id => typeof id !== "string" || !id || id.trim() !== id || id.length > 160)) return;
  // Keep the exact link even while Squad is loading. Never infer an identity from a partial match.
  if (item.count === 1) row.playerId = item.playerIds[0];
  const matches = selectPerformanceSquadPlayers({ players })
    .filter(p => assigned.has(p.id) && !p.archived && typeof p.name === "string" && p.name.trim());
  row.players = matches.map(p => ({ id: p.id, name: p.name.trim() }));
  if (matches.length !== item.count) return;
  row.senders = matches.slice(0, 2).map(p => ({
    name: p.name.trim(),
    photoUrl: resolveLeaderboardProfilePhoto({ photoUrl: p.photoUrl || p.photo_url || p.imageUrl || p.profileImageUrl }),
  }));
  if (row.playerId) {
    row.title = row.senders[0].name;
    row.detail = "FS Player · New reflection";
    const number = String(matches[0].number ?? matches[0].shirtNumber ?? "").trim().replace(/^#\s*/, "");
    if (/^\d{1,3}$/.test(number)) row.senderTag = "#" + number;
  } else {
    const names = row.senders.map(p => p.name.split(/\s+/)[0]);
    row.title = (names[0] === names[1] ? row.senders.map(p => p.name) : names).join(" & ");
    row.detail = "FS Player · New reflections";
    if (item.count > 2) row.senderTag = "+" + (item.count - 2);
  }
}

export function noticeRows(feed, api) {
  const allowed = new Set(api.getWorkspaces().map(w => w.id));
  if (!allowed.has("home")) return [];
  const rows = [];
  const trainingPlayers = new Set();
  let squad;
  const archived = new Set(api.getArchivedPlayers?.().map(p => p.id));
  for (let item of feed.notices) {
    if (archived.size && item?.kind === "reflections" && Array.isArray(item.playerIds)) {
      const playerIds = item.playerIds.filter(id => !archived.has(id));
      if (playerIds.length !== item.playerIds.length) {
        if (!playerIds.length || item.count !== item.playerIds.length) continue;
        item = { ...item, playerIds, count: playerIds.length };
      }
    }
    if (!kinds.has(item?.kind) || !/^[a-f0-9]{64}$/.test(item.revision) || !/^\d{4}-\d\d-\d\d$/.test(item.date)) continue;
    const [roles, workspace, icon, tone, action, sticky, priority] = kinds.get(item.kind);
    if (roles && !roles.includes(feed.role)) continue;
    // The staff API authorizes these aggregate counts. Performance Room itself
    // is still a preview workspace for some accounts, so never link into it there.
    const summaryOnly = workspace === "performance-room" && !allowed.has(workspace);
    if (!summaryOnly && !allowed.has(workspace)) continue;
    if (item.kind === "schedule-change" && (!item.title || !isDateInHomeSeason(item.date, api.dashboard.getHomeSeason()))) continue;
    const [title, detail] = copy(item, feed.today);
    const row = { title, detail, workspace, icon, tone, action: summaryOnly ? "" : action, sticky, priority, kind: item.kind, time: item.time,
      type: sticky ? "notice" : "update", id: item.date, date: item.date, keywords: item.revision };
    if (item.kind === "idp-training") {
      const { playerId } = item;
      if (!allowed.has("player-profiles") || !allowed.has("schedule") || archived.has(playerId)
        || typeof playerId !== "string" || !playerId || playerId.trim() !== playerId || playerId.length > 160
        || trainingPlayers.has(playerId)) continue;
      trainingPlayers.add(playerId);
      row.playerId = playerId;
      row.time = undefined;
      squad ??= selectPerformanceSquadPlayers({ players: api.getPlayers() });
      const player = squad.find(p => p.id === playerId && !p.archived);
      if (typeof player?.name === "string" && player.name.trim()) row.title += " · " + player.name.trim();
    }
    if (item.kind === "training-review") {
      row.time = undefined;
      row.personalPending = item.personalPending === true;
      row.teamPending = item.teamPending === true;
      if (row.personalPending) row.priority = item.date === feed.today ? -1 : 0;
      if (row.personalPending && Number.isSafeInteger(item.remindedAt)) {
        row.title = "My reflection · Reminder";
        row.tone = "hot";
        row.priority = -2;
        row.remindedAt = item.remindedAt;
      }
    }
    if (item.kind === "schedule-change") row.changed = item.previous ? "New time" : "New location";
    if (item.kind === "reflections") row.count = item.count;
    if (item.kind === "reflections" && Array.isArray(item.playerIds) && allowed.has("player-profiles")) {
      attachSenders(row, item, api.getPlayers());
    }
    rows.push(row);
  }
  return rows.sort((a, b) => a.priority - b.priority || (b.remindedAt || 0) - (a.remindedAt || 0));
}
