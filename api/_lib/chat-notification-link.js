const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LINK_ID = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$/;
const MANAGED_TYPES = new Map([
  ["team", "team"],
  ["staff", "group"],
  ["medical", "medical"],
  ["matchday", "matchday"],
  ["training", "training"],
  ["announcements", "announcement"],
]);

function parseNotificationThreadId(value = "") {
  if (!LINK_ID.test(value)) return null;
  if (UUID.test(value)) return { id: value.toLowerCase(), type: "" };
  if (MANAGED_TYPES.has(value)) return { id: value, type: MANAGED_TYPES.get(value) };
  if (/^group[-:][a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(value)) return { id: value, type: "group" };
  const [prefix, ...ids] = value.split(":");
  if (prefix !== "dm" || ids.length !== 2 || !ids.every((id) => UUID.test(id))) return null;
  const participants = ids.map((id) => id.toLowerCase()).sort();
  if (participants[0] === participants[1]) return null;
  return { id: `dm:${participants.join(":")}`, type: "dm" };
}

function parseChatNotificationQuery(query) {
  const thread = parseNotificationThreadId(query.get("threadId") || "");
  const messageId = query.get("messageId") || "";
  if (!thread || query.getAll("threadId").length !== 1 || query.getAll("messageId").length > 1 || (messageId && !LINK_ID.test(messageId))) {
    return null;
  }
  return { ...thread, messageId: UUID.test(messageId) ? messageId.toLowerCase() : messageId };
}

module.exports = { parseChatNotificationQuery };
