const { isUuid } = require("./leaderboard-contract.js");

const maxFeedbackCharacters = 1200;
const maxFeedbackBytes = 8192;

function feedbackMessage(value) {
  if (typeof value !== "string" || value.includes("\0")) return "";
  const message = value.trim();
  return message.length <= maxFeedbackCharacters ? message : "";
}

function projectFeedbackEntry(entry) {
  if (!isUuid(entry?.id) || !feedbackMessage(entry?.message) || typeof entry.createdAt !== "string" ||
      !Number.isFinite(Date.parse(entry.createdAt))) throw new Error("Invalid IDP feedback entry.");
  const projected = { id: entry.id, message: entry.message, createdAt: entry.createdAt };
  if (typeof entry.staffSeenAt === "string" && Number.isFinite(Date.parse(entry.staffSeenAt))) {
    projected.staffSeenAt = entry.staffSeenAt;
  }
  return projected;
}

function projectFeedbackEntries(entries) {
  if (!Array.isArray(entries)) throw new Error("Invalid IDP feedback list.");
  return entries.slice(0, 50).map(projectFeedbackEntry);
}

module.exports = { feedbackMessage, maxFeedbackBytes, maxFeedbackCharacters, projectFeedbackEntries, projectFeedbackEntry };
