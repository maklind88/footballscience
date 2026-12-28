import { isTeamTraining } from "../periodization/periodization-plan-check.mjs";

// Schedule also stores gym slots as training. Keep the football part of
// compound calendar labels, without changing the event or historical plans.
const liftSlot = /^(?:optional\s+|team\s+)?lift(?:\s*\([^()]+\))?$/i;

export function plannerTitle(value) {
  const title = String(value ?? "").trim();
  if (!title || /^no session planned$/i.test(title)) return "";
  if (!/\blift\b/i.test(title)) return title;
  const parts = title.split(/(\s*[+&/]\s*)/);
  let result = "";
  for (let i = 0; i < parts.length; i += 2) {
    if (liftSlot.test(parts[i])) continue;
    result += (result ? parts[i - 1] : "") + parts[i];
  }
  return result;
}

export function plannerTraining(event) {
  if (event?.type !== "training") return null;
  const title = plannerTitle(event.title);
  if (!title && event.title) return null;
  const training = title === event.title ? event : { ...event, title };
  return isTeamTraining(training) ? training : null;
}
