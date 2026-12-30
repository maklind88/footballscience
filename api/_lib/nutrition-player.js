const { isUuid } = require("./leaderboard-contract.js");
const { fail, errorBody, nutritionRpc, readNutritionRoster } = require("./nutrition-data.js");
const { validDay, hasPlan, messages, only, validPlayer, validDate, monday, shift, during, text } = require("./nutrition-contract.js");

const mealTypes = ["Breakfast", "Lunch", "Snack", "Dinner", "Morning snack", "Evening snack", "Extra meal", "Travel snack"];
const colors = ["green", "yellow", "orange", "red"];

function dayForPlayer(date, publicDay, overrides = {}) {
  if (publicDay && !validDay(publicDay, "public")) fail(503);
  const meals = Object.entries({ ...publicDay?.m, ...overrides }).map(([key, row]) => {
    const [time, place, title, details, portion = "", alternative = ""] = row;
    return { time, place, title, details, portion, alternative, type: mealTypes[key], personal: Object.hasOwn(overrides, key) };
  }).sort((a, b) => a.time.localeCompare(b.time));
  return {
    date, color: colors[publicDay?.c] || "", mdMinusOne: !!publicDay?.md, matchDay: !!publicDay?.game,
    activity: publicDay?.activity || "", why: publicDay?.a?.[0] || "", learnMore: publicDay?.a?.[1] || "", meals,
  };
}

function project(snapshot, week) {
  const data = snapshot.plan;
  if (data && (!hasPlan(data.live) || !isUuid(data.version) || !messages(data.chat, week))) fail(503);
  const plan = data ? {
    ack: data.ack === true,
    version: data.version,
    messages: data.chat.map(({ type, n, text: body }) => ({ type, date: n, text: body })),
  } : null;
  const days = Array.from({ length: 7 }, (_, offset) => {
    const date = shift(week, offset);
    return dayForPlayer(date, snapshot.p?.[date], data?.live[offset]);
  });
  return { ok: true, week, days, plan, awayDate: validDate(snapshot.awayDate) ? snapshot.awayDate : "" };
}

function validAction(change, week) {
  if (!only(change, ["action", "version", "date", "text"]) || !isUuid(change.version) || !during(change.date, week)) return false;
  if (change.action === "ack") return !change.text;
  return ["question", "adjustment"].includes(change.action) && text(change.text, 320, true);
}

async function playerNutrition(input, { rpc = nutritionRpc, readRoster = readNutritionRoster } = {}) {
  try {
    const { actorId, playerId, teamId, organizationId, week, change } = input;
    if (![actorId, teamId, organizationId].every(v => isUuid(v)) || !validPlayer(playerId)) fail(403);
    if (!monday(week) || (change !== undefined && !validAction(change, week))) fail(400);
    const call = async action => {
      const state = await rpc("nutrition_player_week", {
        p_actor: actorId, p_team: teamId, p_org: organizationId,
        p_player: playerId, p_week: week, p_change: action || null,
      });
      if (state?.actorId !== actorId || state.playerId !== playerId || state.teamId !== teamId || state.week !== week) fail(403);
      return state;
    };
    const scoped = await call();
    if (!(await readRoster()).some(row => row.id === playerId)) fail(403);
    if (change && scoped.plan?.version !== change.version) fail(409);
    return { status: 200, body: project(change ? await call(change) : scoped, week) };
  } catch (error) {
    return errorBody(error);
  }
}

module.exports = { playerNutrition };
