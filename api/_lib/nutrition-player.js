const { isUuid } = require("./leaderboard-contract.js");
const { fail, errorBody, nutritionRpc, readNutritionRoster } = require("./nutrition-data.js");
const { playerNotices } = require("./nutrition-notices.js");
const { rangeFits, validDay, hasPlan, messages, only, validPlayer, validDate, monday, shift, during, text } = require("./nutrition-contract.js");

const mealTypes = ["Breakfast", "Lunch", "Snack", "Dinner", "Morning snack", "Evening snack", "Extra meal", "Travel snack"];
const colors = ["green", "yellow", "orange", "red"];

function dayForPlayer(date, publicDay, overrides = {}) {
  if (publicDay && !validDay(publicDay, "public")) fail(503);
  const meals = Object.entries({ ...publicDay?.m, ...overrides }).map(([key, row]) => {
    const [time, place, title, details, portion = "", alternative = ""] = row;
    return { time, place, title, details, portion, alternative, type: mealTypes[key], personal: Object.hasOwn(overrides, key) };
  }).sort((a, b) => a.time.localeCompare(b.time));
  return {
    ...(publicDay?.extra && { extra: publicDay.extra }),
    date, color: colors[publicDay?.c] || "", mdMinusOne: !!publicDay?.md, matchDay: !!publicDay?.game,
    activity: publicDay?.activity || "", why: publicDay?.a?.[0] || "", learnMore: publicDay?.a?.[1] || "", meals,
  };
}

function publishedChanges(data, week) {
  if (!data?.updated || data.ack || !Array.isArray(data.changes)) return [];
  return data.changes.flatMap(({ offset, slot, beforeTime }) => {
    if (!Number.isInteger(offset) || offset < 0 || offset > 6 || !Number.isInteger(slot) || !mealTypes[slot]) fail(503);
    const meal = data.live[offset][slot];
    return [{ date: shift(week, offset), type: mealTypes[slot],
      ...(typeof beforeTime === "string" && /^\d\d:\d\d$/.test(beforeTime) && { beforeTime }),
      ...(meal ? { time: meal[0], title: meal[2] } : { removed: true }) }];
  });
}

async function project(snapshot, week) {
  const data = snapshot.plan;
  if (data && (!hasPlan(data.live) || !isUuid(data.version) || !messages(data.chat, week))) fail(503);
  if (data?.range && !rangeFits(data.range, week, data.live)) fail(503);
  const chat = data?.chat || snapshot.conversation || [];
  if (!messages(chat, week)) fail(503);
  const { questionIndexes, wasDeclined } = await import("../../src/modules/nutrition/nutrition-conversation-state.mjs");
  const questions = questionIndexes(chat);
  const resolved = Array.isArray(snapshot.resolved) ? snapshot.resolved : [];
  const conversation = chat.map(({ type, n, text: body, replyTo }, i) => ({
    type, date: n, text: body, ...(replyTo !== undefined && { replyTo }),
    ...(type === "Question" && { answered: !questions.has(i) }),
    ...(type === "Adjustment" && { resolved: resolved.includes(i),
      ...(wasDeclined({ chat, resolved }, i) && { declined: true }) }),
  }));
  const changes = publishedChanges(data, week);
  const focus = snapshot.focus;
  if (focus && (!Array.isArray(focus) || focus.length !== 2 || !text(focus[0], 70, true) || !text(focus[1], 400))) fail(503);
  const plan = data ? {
    ...(data.range && { range: data.range }),
    ...(data.updated === true && data.ack !== true && { updated: true }),
    ...(Number.isInteger(data.updatedThrough) && data.updatedThrough > 0 &&
      data.updatedThrough <= data.chat.length && { updatedThrough: data.updatedThrough }),
    ack: data.ack === true,
    version: data.version,
    ...(changes.length && { changes }),
    messages: conversation,
  } : null;
  const days = Array.from({ length: 7 }, (_, offset) => {
    const date = shift(week, offset);
    return dayForPlayer(date, snapshot.p?.[date], data?.live[offset]);
  });
  return { ok: true, week, days, plan, messages: conversation, focus: focus || null,
    notifications: playerNotices(snapshot.notices), awayDate: validDate(snapshot.awayDate) ? snapshot.awayDate : "" };
}

function validAction(change, week) {
  if (!only(change, ["action", "version", "date", "text"]) ||
      !(isUuid(change.version) || (change.version === "menu" && change.action === "question")) || !during(change.date, week)) return false;
  if (change.action === "ack") return !change.text;
  return ["question", "adjustment"].includes(change.action) && text(change.text, 320, true);
}

async function playerNutrition(input, { rpc = nutritionRpc, readRoster = readNutritionRoster } = {}) {
  try {
    const { actorId, playerId, teamId, organizationId, week, change } = input;
    if (![actorId, teamId, organizationId].every(v => isUuid(v)) || !validPlayer(playerId)) fail(403);
    if (!monday(week) || (change !== undefined && !validAction(change, week))) fail(400);
    const call = async action => {
      const state = await rpc("nutrition_player_week_status", {
        p_actor: actorId, p_team: teamId, p_org: organizationId,
        p_player: playerId, p_week: week, p_change: action || null,
      });
      if (state?.actorId !== actorId || state.playerId !== playerId || state.teamId !== teamId || state.week !== week) fail(403);
      return state;
    };
    const scoped = await call();
    if (!(await readRoster()).some(row => row.id === playerId)) fail(403);
    if (change && (scoped.plan?.version || "menu") !== change.version) fail(409);
    if (change?.version === "menu" && !Object.keys(scoped.p?.[change.date]?.m || {}).length) fail(409);
    return { status: 200, body: await project(change ? await call(change) : scoped, week) };
  } catch (error) {
    return errorBody(error);
  }
}

module.exports = { playerNutrition };
