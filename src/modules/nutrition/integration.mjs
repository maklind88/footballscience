import { getScheduleMainEvent } from "../schedule/schedule-selectors.mjs";
import { scheduleEventTypes } from "../schedule/events.mjs";
import { teamEvent } from "../session-planner/session-player-sharing.mjs";
import { isTeamTraining } from "../periodization/periodization-plan-check.mjs";
import { addDays, validDate } from "./nutrition-dates.mjs";

function time(value) {
  const parts = typeof value === "string" && /^([01]?\d|2[0-3]):([0-5]\d)(?:\s*[-–—]\s*(?:[01]?\d|2[0-3]):[0-5]\d)?$/.exec(value.trim());
  return parts ? parts[1].padStart(2, "0") + ":" + parts[2] : "";
}
const loadColors = new Map([["Low", 0], ["Moderate", 1], ["Hard", 3]]);
const activities = new Set(["Activation", "Training", "Training + Lift", "Training + Travel",
  "Training / IDP", "Off", "Recovery", "Travel Day"]);
const isGame = day => day?.matchDay === "Match Day" || day?.sessionType === "Match" ||
  day?.physicalLoad === "Match" || day?.daySchedule === "Match";

function visibleToTeam(row) {
  if (!teamEvent(row) || row.privateCopy || row.isPrivate || row.isCancelled || row.isCanceled) return false;
  if (row.moved || row.movedTo || row.postponed || row.removed || row.removedAt) return false;
  if (["participants", "participantIds", "playerId", "playerIds", "player_id", "player_ids"]
    .some(key => Object.hasOwn(row, key))) return false;
  if (row.audience !== undefined && !/^(?:team|public)$/i.test(row.audience)) return false;
  if (row.state && !teamEvent({ status: row.state })) return false;
  return !/\b(?:cancell?ed|postponed|private|staff(?: only)?|no training)\b/i.test(row.title || "");
}

// Only fixed activity labels and times can become part of a published menu.
// Never copy a coach's free text, notes, opponent or private session details.
export function nutritionSchedule({ schedule, periodization } = {}) {
  const dates = new Map();
  const excluded = new Set();
  const rows = Array.isArray(schedule) ? schedule : schedule?.events;
  for (const event of Array.isArray(rows) ? rows : []) {
    if (!["match", "training", "travel", "recovery", "off"].includes(event?.type)) continue;
    if (!validDate(event.date)) continue;
    if (!visibleToTeam(event)) {
      excluded.add(event.date);
      continue;
    }
    if (event.type === "training" && !isTeamTraining(event)) continue;
    if (!dates.has(event.date)) dates.set(event.date, []);
    dates.get(event.date).push(event);
  }
  // A plan may still mention a cancelled match. It must not revive the
  // match, its load, or the MD−1 marker on the preceding date.
  const day = iso => {
    const plan = periodization?.days?.[iso];
    return !excluded.has(iso) && visibleToTeam(plan) ? plan : null;
  };
  const match = iso => dates.get(iso)?.find(event => event.type === "match");
  return iso => {
    const source = day(iso);
    const events = dates.get(iso) || [];
    const main = getScheduleMainEvent(events);
    const training = events.filter(event => event.type === "training");
    const next = validDate(iso) ? addDays(iso, 1) : "";
    const game = main?.type === "match" || isGame(source);
    const away = game && /(?:\baway\b|^\s*@|^\s*at\s|\(A\))/i.test(match(iso)?.title || "");
    const md = !game && !!(match(next) || isGame(day(next)) ||
      (!excluded.has(next) && source?.matchDay === "Match Day -1"));
    const double = !game && training.length === 2;
    const title = [source?.sessionType, source?.daySchedule].find(label => activities.has(label));
    let label = main ? scheduleEventTypes[main.type].label : title || "";
    if (main?.type === "training" && source?.sessionType === "Activation") label = "Activation";
    if (game) label = away ? "Away game" : "Match day";
    if (double) label = "Two sessions";
    const travel = events.some(event => event.type === "travel") || /travel/i.test(title || "");
    if (!game && travel && !/travel/i.test(label) && main?.type !== "off") {
      label = label ? label + " + Travel" : "Travel Day";
    }
    const times = double ? training.map(event => time(event.time)).filter(Boolean).sort().join(" / ")
      : game && !match(iso) ? "" : time(main?.time);
    const c = double ? 2 : loadColors.get(source?.physicalLoad) ?? (main?.type === "recovery" ? 0 : -1);
    const previous = validDate(iso) ? addDays(iso, -1) : "";
    const extra = game || md ? 0 : main?.type === "travel" || label === "Travel Day" ? 7 :
      main?.type === "off" || label === "Off" ? 8 : match(previous) || isGame(day(previous)) ? 6 :
      main?.type === "recovery" || label === "Recovery" ? 9 : 0;
    return { ...(extra && { extra }), activity: [label, times].filter(Boolean).join(" · "), c, md, game, away };
  };
}
