const { isDeepStrictEqual: same } = require("node:util");
const { shift, validDate } = require("./nutrition-contract.js");
const slots = ["Breakfast", "Lunch", "Snack", "Dinner"];
const keys = (before, after) => new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);

// Only published events enter the feed. Never copy food descriptions, profiles,
// message text, or catering notes into a notification.
function noticeLog(snapshot, after) {
  const before = snapshot.data;
  const fresh = [], weekly = new Set();
  function post(kind, date, title, scope = {}) {
    fresh.push({ id: snapshot.version + "-" + fresh.length, kind, date, title, ...scope });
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
  const announced = new Set();
  for (const key of keys(before.plans, after.plans)) {
    const player = key.slice(0, -11), date = key.slice(-10);
    const old = before.plans[key] || {}, next = after.plans[key] || {};
    if (!same(old.live, next.live) || !same(old.range, next.range)) {
      const group = JSON.stringify([player, !!next.live, next.range || old.range || date]);
      if (!announced.has(group)) {
        post("personal", next.range?.[0] || old.range?.[0] || date,
          next.live ? "Your plan was updated" : "Your plan ended", { player });
        announced.add(group);
      }
    }
    if ((next.chat?.length || 0) > (old.chat?.length || 0) && next.chat.at(-1).type === "Reply") {
      post("messages", next.chat.at(-1).n, "Nutritionist replied", { player });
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
