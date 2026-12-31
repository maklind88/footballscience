const { isDeepStrictEqual: same } = require("node:util");
const { shift, validDate } = require("./nutrition-contract.js");
const slots = ["Breakfast", "Lunch", "Snack", "Dinner", "Morning snack", "Evening snack", "Extra meal", "Travel snack"];
const keys = (before, after) => new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);

// Multi-week ranges can begin well before the first personalised meal.
// Prefer a changed meal. For a removal or range edit, open a remaining meal.
function planTarget(monday, old, next) {
  const changed = next.findIndex((day, i) => Object.keys(day).length && !same(day, old?.[i]));
  const offset = changed >= 0 ? changed : next.findIndex(day => Object.keys(day).length);
  return { date: shift(monday, offset), changed: changed >= 0 };
}

// Only published events enter the feed. Never copy food descriptions, profiles,
// message text, or catering notes into a notification.
function noticeLog(snapshot, after) {
  const before = snapshot.data;
  // Only new private publications can enter the background push window.
  // Older bell entries retain their original shape on every later save.
  const publishedAt = new Date().toISOString();
  const fresh = [], weekly = new Set();
  function post(kind, date, title, scope = {}) {
    const entry = { id: snapshot.version + "-" + fresh.length, kind, date, title, ...scope };
    fresh.push(entry);
    return entry;
  }
  for (const date of keys(before.p, after.p)) {
    const old = before.p[date]?.m || {}, next = after.p[date]?.m || {};
    for (const [slot, label] of slots.entries()) {
      const a = old[slot], b = next[slot];
      if (same(a, b)) continue;
      if (!a) {
        weekly.add(shift(date, -((new Date(date).getUTCDay() + 6) % 7)));
      } else if (!b || a[0] !== b[0] || a[1] !== b[1]) {
        post("updates", date, !b ? label + " cancelled" : label + " · Time or venue changed", { slot });
      }
    }
  }
  for (const date of weekly) post("weekly", date, "Team menu available");
  // A shared range can span many weekly records. Match renamed periods via
  // retained weeks and distinguish a removed week from the end of the plan.
  const period = (key, plan) => JSON.stringify([key.slice(0, -11), plan.range || [key.slice(-10), shift(key.slice(-10), 6)]]);
  const moved = new Map(), live = new Set(), announced = new Map();
  for (const [key, next] of Object.entries(after.plans)) {
    if (!next.live) continue;
    const current = period(key, next);
    live.add(current);
    const old = before.plans[key];
    if (old?.live) moved.set(period(key, old), current);
  }
  for (const key of keys(before.plans, after.plans)) {
    const player = key.slice(0, -11), date = key.slice(-10);
    const old = before.plans[key] || {}, next = after.plans[key] || {};
    const from = period(key, old), to = period(key, next);
    if ((old.live || next.live) && (!same(old.live, next.live) || from !== to)) {
      const group = next.live ? to : moved.get(from) || from;
      const prior = announced.get(group);
      const target = next.live ? planTarget(date, old.live, next.live) : planTarget(date, null, old.live);
      // Prefer changed published meals over removed weeks, then range-only edits.
      const priority = next.live ? (target.changed ? 2 : 0) : 1;
      if (!prior || priority > prior.priority || (priority === prior.priority && target.date < prior.entry.date)) {
        const title = live.has(group) ? "Your plan was updated" : "Your plan ended";
        const entry = prior?.entry || post("personal", target.date, title, { player });
        entry.date = target.date;
        if (next.live) entry.publishedAt = publishedAt;
        else delete entry.publishedAt;
        announced.set(group, { entry, priority });
      }
    }
    if ((next.chat?.length || 0) > (old.chat?.length || 0) && next.chat.at(-1).type === "Reply") {
      post("messages", next.chat.at(-1).n, "Nutritionist replied", { player, publishedAt });
    }
  }
  return [...fresh.reverse(), ...(snapshot.noticeLog || [])].slice(0, 240);
}

function playerNotices(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(n => n && validDate(n.date) && ["weekly", "updates", "personal", "messages"].includes(n.kind)
    && typeof n.id === "string" && typeof n.title === "string" && !Object.hasOwn(n, "player"))
    .slice(0, 40).map(({ id, date, kind, title }) => ({ id, date, kind, title }));
}

module.exports = { noticeLog, playerNotices };
