const { DateTime } = require("luxon");
const { isUuid } = require("./leaderboard-contract.js");

class BriefError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const deny = () => { throw new BriefError(403, "You do not have access to this assignment."); };
const invalid = message => { throw new BriefError(400, message || "Check the assignment details."); };
const conflict = () => { throw new BriefError(409, "This assignment has changed. Check the latest result before trying again."); };
const canAssign = ctx => ["admin", "team-admin", "club-admin", "coach"].includes(ctx.role);
const participant = (ctx, item) => item?.teamId === ctx.team.id &&
  (item.coach.id === ctx.actor.id || item.analyst.id === ctx.actor.id);
const prefix = ctx => "skunks-v1:" + ctx.team.id + ":";
function key(ctx, id) {
  const parts = typeof id === "string" ? id.split(":") : [];
  if (parts.length !== 3 || !parts.every(x => isUuid(x)) || !parts.slice(0, 2).includes(ctx.actor.id)) deny();
  return prefix(ctx) + id;
}
function text(s, size, required = true) {
  if (typeof s !== "string" || s.length > size || (required && !s.trim())) invalid();
  return s.trim();
}
function date(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s) || !DateTime.fromISO(s).isValid) invalid("Select a valid date.");
  return s;
}
function exercise(input) {
  const time = text(input.time ?? "", 5, false);
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) invalid();
  return { date: date(input.date), time, exercise: text(input.exercise, 120), question: text(input.question, 240),
    principle: text(input.principle ?? "", 180, false),
    criterion: text(input.criterion ?? "", 300, false) };
}
function newBrief(ctx, input, recipient) {
  if (!canAssign(ctx) || !recipient || recipient.id !== input.analystId) deny();
  if (!isUuid(input.uid)) invalid();
  const name = ctx.actor.displayName || [ctx.actor.firstName, ctx.actor.lastName].filter(Boolean).join(" ") || "Coach";
  const coach = { id: ctx.actor.id, name: name.slice(0, 120) };
  return {
    id: [coach.id, recipient.id, input.uid].join(":"), teamId: ctx.team.id, coach,
    analyst: coach.id === recipient.id ? coach : { id: recipient.id, name: recipient.name },
    ...exercise(input), state: "assigned", events: [], note: "", previous: [], created: ctx.now,
  };
}
function playlist(link) {
  if (!link) return "";
  let url;
  try { url = new URL(text(link, 1024)); } catch { invalid("Paste a link to an FS Player playlist."); }
  const id = url.searchParams.get("playlist");
  if (url.origin !== "https://footballscience.xyz" || url.searchParams.get("workspace") !== "analysis-room" ||
    !id || !/^(timeline|presentation):[a-zA-Z0-9_.:-]{1,400}$/.test(id)) invalid("Invalid FS Player playlist.");
  return id;
}
function transition(ctx, old, input) {
  if (!participant(ctx, old)) deny();
  const manager = ["close", "follow", "cancel"].includes(input.type);
  if (manager ? (!canAssign(ctx) || old.coach.id !== ctx.actor.id) : old.analyst.id !== ctx.actor.id) deny();
  if (input.revision !== old.revision) conflict();
  const item = { ...old, events: old.events.slice() };
  if (input.type === "cancel" && ["assigned", "live"].includes(old.state)) return { ...item, state: "cancelled" };
  if (old.state === "assigned" && input.type === "accept") return { ...item, state: "live", started: ctx.now };
  if (old.state === "sent" && input.type === "close") return { ...item, state: "done" };
  if (old.state === "sent" && input.type === "follow") {
    if (item.previous.length >= 20) invalid("Start a new assignment.");
    const { previous, teamId, id, coach, analyst, revision, ...round } = item;
    return { id, teamId, coach, analyst, ...exercise(input), previous: [...previous, round], created: ctx.now,
      state: "assigned", events: [], note: "" };
  }
  if (old.state !== "live") conflict();
  const last = item.events.at(-1);
  switch (input.type) {
    case "count":
      if (typeof input.yes !== "boolean" || item.events.length >= 1000) invalid();
      item.events.push({ yes: input.yes, at: ctx.now, marked: false });
      break;
    case "undo":
      if (!last) invalid();
      item.events.pop();
      break;
    case "mark":
      if (!last) invalid();
      item.events[item.events.length - 1] = { ...last, marked: !last.marked };
      break;
    case "note":
      item.note = text(input.note, 400);
      break;
    case "send":
      if (!last) invalid("Record at least one observation.");
      item.summary = text(input.summary, 600);
      item.playlist = playlist(input.playlist);
      item.state = "sent";
      item.sent = ctx.now;
      break;
    default: invalid();
  }
  return item;
}
module.exports = { BriefError, canAssign, participant, key, prefix, deny, conflict, date, newBrief, transition };
