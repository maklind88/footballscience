import { getSchedulePlannerTone } from "../schedule/events.mjs";
import { teamEvent } from "../session-planner/session-player-sharing.mjs";
import { isTeamTraining } from "../periodization/periodization-plan-check.mjs";

// A marker describes the team's calendar. It never creates a player prescription.
function includesLift(title) {
  if (typeof title !== "string") return false;
  const text = title.trim();
  if (/\b(?:cancelled|canceled|no lift|lift off)\b/i.test(text)) return false;
  return text.split(/[+&/]/).some(part => /^(?:optional\s+)?lift(?:\s*\([^()]+\))?$/i.test(part.trim()));
}

function liftSource({ date, events, sessionType }) {
  const sessions = events.filter(event => teamEvent(event) && event.date === date && typeof event.title === "string" &&
    (event.type === "training" || event.type === "recovery"));
  const scheduled = sessions.find(event => getSchedulePlannerTone(event) === "lift" || includesLift(event.title));
  if (scheduled) return scheduled.title.trim() + " · Schedule";
  // A periodization entry alone may outlive a moved or cancelled training.
  if (includesLift(sessionType) && sessions.some(isTeamTraining)) return sessionType.trim() + " · Periodization";
  return "";
}

export function teamLiftDays(days) {
  const result = new Map();
  for (const day of days) {
    const source = liftSource(day);
    if (source) result.set(day.date, source);
  }
  return result;
}
