const { isUuid } = require("./leaderboard-contract.js");

const maxFeedbackCharacters = 1200;
const maxFeedbackBytes = 8192;
const validId = (value) => typeof value === "string" && value.trim() === value && isUuid(value);
const validTime = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function feedbackMessage(value) {
  if (typeof value !== "string" || value.includes("\0")) return "";
  const message = value.trim();
  return message.length <= maxFeedbackCharacters ? message : "";
}

function publication(clipId, sharedAt) {
  if (!validId(clipId) || !validTime(sharedAt) || new Date(sharedAt).toISOString() !== sharedAt) return null;
  return { clipId: clipId.toLowerCase(), sharedAt };
}

function feedbackContext(value, receipt = false) {
  if (!record(value)) return null;
  const { kind, offsetMs, weekStart, goalId } = value;
  let context;
  if (kind === "video") {
    const clip = publication(value.clipId, value.sharedAt);
    if (!clip || !Number.isSafeInteger(offsetMs) || offsetMs < 0 || offsetMs > 120000) return null;
    context = { kind, ...clip, offsetMs };
  } else {
    if (typeof weekStart !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(weekStart)
        || !validTime(weekStart) || new Date(weekStart).toISOString().slice(0, 10) !== weekStart
        || new Date(weekStart).getUTCDay() !== 1) return null;
    if (kind === "week") context = { kind, weekStart };
    else if (kind === "goal" && validId(goalId)) context = { kind, goalId: goalId.toLowerCase(), weekStart };
    else return null;
  }
  if (!receipt) return Object.keys(value).length === Object.keys(context).length ? context : null;
  context.available = value.available === true;
  if (context.available && kind !== "week" && typeof value.title === "string") context.title = value.title.trim().slice(0, 180);
  return context;
}

function feedbackSubmission(value) {
  if (!record(value) || !validId(value.id) || !feedbackMessage(value.message)) return null;
  const result = { id: value.id.toLowerCase(), message: feedbackMessage(value.message) };
  if (value.leadership === true && value.context?.kind === "goal") result.leadership = true;
  if (Object.hasOwn(value, "context")) {
    result.context = feedbackContext(value.context);
    if (!result.context) return null;
  } else if (Object.hasOwn(value, "parentId")) {
    if (!validId(value.parentId) || value.id.toLowerCase() === value.parentId.toLowerCase()) return null;
    result.parentId = value.parentId.toLowerCase();
  }
  return Object.keys(value).length === Object.keys(result).length ? result : null;
}

function projectMessage(value) {
  if (!validId(value?.id) || !feedbackMessage(value?.message) || !validTime(value.createdAt)) {
    throw new Error("Invalid IDP feedback entry.");
  }
  return { id: value.id, message: value.message, createdAt: value.createdAt };
}

function projectFeedbackEntry(entry) {
  const projected = projectMessage(entry);
  if (entry.leadership === true && entry.context?.kind === "goal") projected.leadership = true;
  if (validTime(entry.staffSeenAt)) projected.staffSeenAt = entry.staffSeenAt;
  if (entry.context != null) {
    projected.context = feedbackContext(entry.context, true);
    if (!projected.context) throw new Error("Invalid IDP feedback context.");
  }
  if (entry.replies != null) {
    if (!Array.isArray(entry.replies)) throw new Error("Invalid IDP conversation.");
    projected.replies = entry.replies.map((reply) => {
      if (!["coach", "player"].includes(reply?.author)) throw new Error("Invalid IDP reply author.");
      const name = projected.leadership && reply.author === "coach" && typeof reply.authorName === "string"
        && !reply.authorName.includes("@") && reply.authorName.trim().slice(0,180);
      return { ...projectMessage(reply), author: reply.author, ...(name ? { authorName: name } : {}) };
    });
  }
  return projected;
}

function projectReceipt(value, submitted, author) {
  const entry = projectFeedbackEntry(value);
  if (submitted.parentId) {
    if (entry.id === submitted.parentId && entry.replies?.some((reply) =>
      reply.id === submitted.id && reply.author === author && reply.message === submitted.message)) return entry;
  } else if (entry.id === submitted.id && entry.message === submitted.message &&
    (submitted.context ? Object.entries(submitted.context).every(([key, field]) => entry.context?.[key] === field)
      : !entry.context)) return entry;
  throw new Error("Feedback receipt did not match.");
}

function projectFeedbackEntries(entries) {
  if (!Array.isArray(entries)) throw new Error("Invalid IDP feedback list.");
  return entries.slice(0, 50).map(projectFeedbackEntry);
}

function leadershipThread(rows, goalId) {
  return validId(goalId) && Array.isArray(rows) && rows.every(row => row?.leadership === true
    && row.context?.kind === "goal" && row.context.goalId === goalId.toLowerCase());
}

module.exports = { feedbackMessage, maxFeedbackBytes, maxFeedbackCharacters, projectFeedbackEntries, projectFeedbackEntry,
  validId, leadershipThread,
  feedbackSubmission, publication, projectReceipt };
