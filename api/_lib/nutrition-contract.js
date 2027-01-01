const { isDeepStrictEqual: same } = require("node:util");

const MAX_BYTES = 1536 * 1024;
const record = value => value && typeof value === "object" && !Array.isArray(value);
const only = (value, keys) => !!record(value) && Object.keys(value).every(key => keys.includes(key));
const text = (value, max, required = false) => typeof value === "string" && value.length <= max &&
  !value.includes(String.fromCharCode(0)) && (!required || !!value.trim());
const map = (value, valid) => !!record(value) && Object.entries(value).every(([key, item]) => valid(key, item));
const optional = (value, valid) => value === undefined || valid(value);
const validDate = value => typeof value === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const monday = value => validDate(value) && new Date(value).getUTCDay() === 1;
const shift = (date, count) => new Date(Date.parse(date) + count * 86400000).toISOString().slice(0, 10);
const during = (day, week) => validDate(day) && day >= week && day <= shift(week, 6);
const pair = value => Array.isArray(value) && value.length === 2 && text(value[0], 160) && text(value[1], 400);
const validPlayer = id => text(id, 193, true) && !/[\x00-\x1f]/.test(id);

const validTime = value => text(value, 5) && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
function validMeal(row, type) {
  if (!Array.isArray(row) || !validTime(row[0]) ||
      !text(row[1], 100, true) || !text(row[2], 100, true) || !text(row[3], 400)) return false;
  if (type === "private") return row.length === 6 && text(row[4], 80) && text(row[5], 150);
  if (type === "draft") return row.length === 5 && [0, 1, 2].includes(row[4]);
  return row.length === 4;
}

function validDay(day, type) {
  return only(day, ["m", "c", "md", "game", "a", "activity", "away", "extra", "reviewed"]) &&
    optional(day.reviewed, v => type === "draft" && only(v, ["activity", "away", "c", "md", "game", "extra"]) &&
      optional(v.c, c => [-1, 0, 1, 2, 3].includes(c)) && optional(v.extra, x => [0, 6, 7, 8, 9].includes(x)) &&
      optional(v.md, x => typeof x === "boolean") && optional(v.game, x => typeof x === "boolean") &&
      text(v.activity, 320) && typeof v.away === "boolean") &&
    optional(day.extra, v => [0, 6, 7, 8, 9].includes(v)) &&
    [-1, 0, 1, 2, 3].includes(day.c) && typeof day.md === "boolean" && typeof day.game === "boolean" &&
    optional(day.away, v => typeof v === "boolean") && optional(day.activity, v => text(v, 320)) &&
    (day.a === null && type === "draft" || pair(day.a)) &&
    map(day.m, (k, row) => /^[0-7]$/.test(k) && validMeal(row, type));
}

const weekRows = w => Array.isArray(w) && w.length === 7 && w.every(day =>
  map(day, (k, row) => /^[0-7]$/.test(k) && validMeal(row, "private")));
const hasPlan = w => weekRows(w) && w.some(day => Object.keys(day).length);
const messages = (chat, week) => Array.isArray(chat) && chat.length <= 100 &&
  chat.every((m, i) => {
    if (!only(m, ["type", "text", "n", "replyTo", "declined"]) || !["Reply", "Adjustment", "Question"].includes(m.type) ||
        !text(m.text, 320, true) || !during(m.n, week)) return false;
    if (m.replyTo === undefined) return m.declined === undefined;
    const original = chat[m.replyTo];
    return m.type === "Reply" && Number.isInteger(m.replyTo) && m.replyTo >= 0 && m.replyTo < i &&
      original.n === m.n && original.type !== "Reply" &&
      (m.declined === undefined || (m.declined === true && original.type === "Adjustment"));
  });

function rangeFits(range, week, rows) {
  if (!rows || !Array.isArray(range) || range.length !== 2 || !range.every(validDate)) return false;
  const [from, to] = range;
  return from <= to && to <= shift(from, 83) && rows.every((day, i) =>
    !Object.keys(day).length || (shift(week, i) >= from && shift(week, i) <= to));
}

function validPlan(key, plan) {
  const week = key.slice(-10);
  return key.at(-11) === "/" && validPlayer(key.slice(0, -11)) && monday(week) &&
    only(plan, ["draft", "live", "alerts", "pending", "reply", "ack", "chat", "resolved", "range", "draftRange"]) &&
    optional(plan.draft, weekRows) && optional(plan.live, hasPlan) &&
    optional(plan.range, v => rangeFits(v, week, plan.live)) &&
    optional(plan.draftRange, v => rangeFits(v, week, plan.draft)) &&
    optional(plan.alerts, a => Array.isArray(a) && a.length <= 7 && a.every(n => during(n, week))) &&
    ["pending", "reply", "ack"].every(k => optional(plan[k], v => typeof v === "boolean")) &&
    optional(plan.chat, chat => messages(chat, week)) &&
    optional(plan.resolved, ids => Array.isArray(ids) && ids.length <= 100 && new Set(ids).size === ids.length &&
      ids.every(i => Number.isInteger(i) && i >= 0 && plan.chat?.[i]?.type === "Adjustment"));
}

function validService(row, date) {
  return only(row, ["supplier", "count", "deadline", ...(date ? ["deadlineDate"] : [])]) &&
    Number.isInteger(row.count) && row.count >= 1 && row.count <= 9999 &&
    text(row.supplier, 100, true) && text(row.deadline, 5) && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.deadline) &&
    (!date || (validDate(row.deadlineDate) && row.deadlineDate <= date));
}
const freshMeal = meal => validMeal(meal, "draft") && meal[4] === 0;
const four = (v, fn) => Array.isArray(v) && v.length === 4 && v.every(row => row === null || fn(row));
const profileKeys = ["diet", "allergy", "source", "focus", "alternative", "notes", "review"];
function validProfile(key, p) {
  return validPlayer(key) && only(p, profileKeys) &&
    profileKeys.every(k => text(p[k], k === "notes" ? 400 : 160)) &&
    (!p.allergy.trim() || !!p.source.trim()) && (!p.review || validDate(p.review));
}
const validFocus = obj => map(obj, (date, row) => monday(date) && pair(row) && text(row[0], 70, true));

function validDocument(data) {
  return only(data, ["d", "p", "plans", "b", "t", "foods", "saved", "profiles", "defaults",
    "serviceDefaults", "servingDefaults", "catering", "focus", "focusLive", "clubWeeks"]) &&
    optional(data.profiles, obj => map(obj, validProfile)) &&
    optional(data.focus, validFocus) && optional(data.focusLive, validFocus) &&
    optional(data.defaults, v => four(v, freshMeal)) &&
    optional(data.servingDefaults, v => four(v, row => Array.isArray(row) && row.length === 2 &&
      validTime(row[0]) && text(row[1], 100))) &&
    optional(data.serviceDefaults, v => four(v, row => validService(row))) &&
    optional(data.catering, obj => map(obj, (date, values) => validDate(date) &&
      map(values, (k, row) => /^[0-7]$/.test(k) && validService(row, date)))) &&
    optional(data.clubWeeks, v => Array.isArray(v) && v.every(f => only(f, ["name", "week"]) && text(f.name, 60, true) &&
      Array.isArray(f.week) && f.week.length === 7 &&
      f.week.every(day => map(day, (k, row) => /^[0-7]$/.test(k) && freshMeal(row))))) &&
    map(data.d, (date, day) => validDate(date) && validDay(day, "draft")) &&
    map(data.p, (date, day) => validDate(date) && validDay(day, "public") && Object.keys(day.m).length > 0) &&
    map(data.plans, validPlan) && map(data.t, (k, v) => /^[0-9]$/.test(k) && pair(v)) &&
    (data.b === null || validMeal(data.b, "draft")) &&
    Array.isArray(data.foods) && data.foods.every(f => only(f, ["k", "m"]) && [0, 1, 2, 3, 4, 5, 6, 7].includes(f.k) && validMeal(f.m, "draft")) &&
    Array.isArray(data.saved) && data.saved.every(f => only(f, ["name", "week"]) && text(f.name, 60, true) &&
      hasPlan(f.week) && f.week.every(day => Object.values(day).every(m => !m[3])));
}

// Keep old plans for archived players, but don't allow targeting them or
// forging player receipts/questions through the staff endpoint.
function validChanges(before, after, roster) {
  const active = new Set(roster.map(row => row.id));
  for (const id of new Set([...Object.keys(before.profiles || {}), ...Object.keys(after.profiles || {})])) {
    if (!active.has(id) && !same(before.profiles?.[id], after.profiles?.[id])) return false;
  }
  return [...new Set([...Object.keys(before.plans), ...Object.keys(after.plans)])].every(key => {
    const old = before.plans[key] || {}, next = after.plans[key] || {};
    const { alerts: oldAlerts, ...prior } = old;
    const { alerts: nextAlerts, ...changed } = next;
    if (!active.has(key.slice(0, -11))) return same(prior, changed);
    if (next.ack && (!old.ack || !same(old.live, next.live))) return false;
    const history = old.chat || [], chat = next.chat || [];
    if (!same(history, chat.slice(0, history.length))) return false;
    if (chat.length > history.length && ((!history.length && (!old.live || !next.live)) || chat.length !== history.length + 1 ||
        chat.at(-1).type !== "Reply")) return false;
    return true;
  });
}

module.exports = { MAX_BYTES, rangeFits, validPlayer, validDocument, validChanges, validDay, hasPlan, messages, text, monday, during, shift, validDate, only };
