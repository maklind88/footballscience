const { isDeepStrictEqual: same } = require("node:util");
const { shift, validDate } = require("./nutrition-contract.js");
const slots = ["Breakfast", "Lunch", "Snack", "Dinner"];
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
  const announced = new Map();
  for (const key of keys(before.plans, after.plans)) {
    const player = key.slice(0, -11), date = key.slice(-10);
    const old = before.plans[key] || {}, next = after.plans[key] || {};
    // Studio may make the implicit full week of a legacy publication explicit.
    const week = [date, shift(date, 6)];
    if (!same(old.live, next.live) || !same(old.range || week, next.range || week)) {
      const range = next.live ? next.range || week : old.range || week;
      const group = JSON.stringify([player, !!next.live, range]);
      const prior = announced.get(group);
      if (next.live) {
        const target = planTarget(date, old.live, next.live);
        if (!prior) {
          const entry = post("personal", target.date, "Your plan was updated", { player, publishedAt });
          announced.set(group, { entry, changed: target.changed });
        } else if (target.changed === prior.changed ? target.date < prior.entry.date : target.changed) {
          prior.entry.date = target.date;
          prior.changed = target.changed;
        }
      } else if (!prior) {
        announced.set(group, post("personal", range[0], "Your plan ended", { player }));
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
