// Nutrition dates and serving times follow the same team clock as FS Player.
const zone = "America/New_York";
const dateAt = day => new Date(day + "T00:00:00Z");
export const shift = (day, offset) => new Date(+dateAt(day) + offset * 86400000).toISOString().slice(0, 10);
export const monday = day => shift(day, -((dateAt(day).getUTCDay() + 6) % 7));
export const clubToday = new Intl.DateTimeFormat("en-CA", {
  timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
}).format;
export const clubTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: zone, hourCycle: "h23", hour: "2-digit", minute: "2-digit",
}).format;
export const formatDay = (date, weekday = "long") => dateAt(date).toLocaleDateString("en-US", {
  weekday, day: "numeric", month: "short", timeZone: "UTC",
});
const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const shortDate = date => monthDay.format(dateAt(date));
export const weekRange = week => [week, shift(week, 6)].map(shortDate).join(" – ");

export function planRange(data) {
  const range = data.plan?.range;
  if (!Array.isArray(range) || range.length !== 2 || !range.every(date => /^\d{4}-\d\d-\d\d$/.test(date) &&
      Number.isFinite(+dateAt(date)) && shift(date, 0) === date) || range[0] > range[1]) return weekRange(data.week);
  const includeYear = range[0].slice(0, 4) !== range[1].slice(0, 4);
  return range.map(date => shortDate(date) + (includeYear ? ", " + date.slice(0, 4) : "")).join(" – ");
}

export function publishedWeek(data, week) {
  return data?.ok && data.week === week && Array.isArray(data.days) &&
    data.days.every(row => Array.isArray(row?.meals) && !row.meals.some(meal => meal.personal && !data.plan));
}

export const messagesFor = data => data.messages ?? data.plan?.messages ?? [];

// Explicit states survive unrelated replies and publishing. Older responses
// expose only the boundary of the last published plan.
export function pendingMessage(item) {
  return (item.type === "Question" && item.answered === false) ||
    (item.type === "Adjustment" && item.resolved === false && !item.declined);
}

export function nutritionStatus(data) {
  const { plan } = data;
  const messages = messagesFor(data);
  const last = messages.at(-1);
  const waiting = messages.find(pendingMessage);
  const latest = messages.length > (plan?.updatedThrough ?? 0) ? last : null;
  if (waiting || (latest?.type === "Adjustment" && !latest.resolved && !latest.declined)
      || (latest?.type === "Question" && !latest.answered)) {
    const label = waiting?.type === "Adjustment" ? "Open request" : "Awaiting response";
    return { tone: "waiting", icon: "clock", label,
      date: (waiting || latest).date };
  }
  if (last?.type === "Adjustment" && (last.resolved || last.declined)) {
    return { tone: "complete", icon: "ready", label: last.declined ? "Request declined" : "Resolved", date: last.date };
  }
  if (latest?.type === "Reply") {
    return { tone: "reply", icon: "notes", label: "Nutritionist replied", date: latest.date };
  }
  if (plan?.updated && !plan.ack) return { tone: "updated", icon: "ready", label: "Updated plan" };
}

export function mealPrefix(meal) {
  return meal ? [meal.type, meal.time, meal.title].join(" · ") + "\n" : "";
}

// Keep replies on the same day and use only a unique meal reference. A
// changed name or ambiguous slot requires an explicit choice by the player.
export function replyContext(data, message) {
  const messages = messagesFor(data);
  const linked = Number.isInteger(message.replyTo) && messages[message.replyTo];
  const date = message.date;
  const source = linked && linked.date === date ? linked : message;
  const meals = data.days.find(row => row.date === date)?.meals || [];
  const prefix = source.text?.split("\n")[0];
  const match = /^(.+?) · \d\d:\d\d · (.+)$/.exec(prefix);
  const exact = meals.filter(meal => mealPrefix(meal).trimEnd() === prefix);
  const candidates = exact.length || !match ? exact : meals.filter(meal => meal.type === match[1] && meal.title === match[2]);
  return { date, meal: candidates.length === 1 ? candidates[0] : undefined, needsChoice: !!match && candidates.length !== 1 };
}

// Without a personal plan the API accepts questions only for published meal days.
export function questionDays(data) {
  if (!data.plan && !Array.isArray(data.messages)) return [];
  return Array.from({ length: 7 }, (_, i) => shift(data.week, i))
    .filter(key => data.plan || data.days.some(row => row.date === key && row.meals.length));
}

export function playerResponse(data, action, text, date) {
  if (!data || monday(date) !== data.week || !["ack", "question", "adjustment"].includes(action)) return;
  if (!data.plan && (action !== "question" || !questionDays(data).includes(date))) return;
  const version = data.plan ? data.plan.version : "menu";
  if (!version || (data.plan && version === "menu")) return;
  if (action !== "ack" && (!text?.trim() || text.length > 320)) return;
  return { action, version, date, ...(action !== "ack" && { text }) };
}

export function homeMeals(data, date, time) {
  const today = data.days.find(row => row.date === date)?.meals || [];
  const tomorrow = data.days.find(row => row.date === shift(date, 1))?.meals || [];
  const next = today.find(meal => meal.time >= time);
  const first = next || tomorrow[0];
  return { first, isTomorrow: !next && !!first };
}

export function changeLabel(change) {
  if (change.removed) return "Removed";
  if (change.restored) return "Back to team menu";
  if (change.beforeTime && change.time && change.beforeTime !== change.time) return "Previously " + change.beforeTime;
  return "Updated";
}
