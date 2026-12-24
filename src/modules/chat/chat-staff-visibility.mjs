import { isStaffPlatformAccount } from "../../core/staff-platform-account.mjs";

// Older local DMs and thread snapshots can outlive the account classification.
// Project only the staff UI. Message storage and writes keep the full history.
export function createStaffChatVisibility(users = [], threads = []) {
  const excluded = new Set(users.filter(user => user?.id && !isStaffPlatformAccount(user)).map(user => user.id));
  const allowsUser = person => isStaffPlatformAccount(person) &&
    !excluded.has(person.userId || person.user_id || person.id);
  const excludedThreads = new Set();
  for (const thread of threads) {
    const direct = String(thread?.type).toLowerCase() === "dm" || String(thread?.threadId).startsWith("dm:");
    if (direct && Array.isArray(thread.participants)
        && thread.participants.some(person => person && !allowsUser(person))) {
      excludedThreads.add(thread.threadId);
    }
  }
  const allowsThread = id => !excludedThreads.has(id) &&
    !(excluded.size && String(id).startsWith("dm:") && id.split(":").slice(1).some(userId => excluded.has(userId)));
  const allowsMessage = message => !excluded.has(message.userId || message.author_id || message.authorId)
    && (!message.author || allowsUser(message.author)) && allowsThread(message.threadId);

  function projectMessages(messages) {
    const visible = messages.filter(allowsMessage);
    if (visible.length === messages.length) return messages;
    const hiddenIds = new Set(messages.filter(message => !allowsMessage(message)).map(message => message.id));
    return visible.map(message => message.replyToId && hiddenIds.has(message.replyToId)
      ? { ...message, replyToId: "" } : message);
  }

  function projectThread(thread) {
    if (!thread || !allowsThread(thread.threadId)) return null;
    const participants = Array.isArray(thread.participants) ? thread.participants.filter(allowsUser) : [];
    const hidePreview = thread.lastMessage && !allowsMessage(thread.lastMessage);
    if (!hidePreview && participants.length === (thread.participants?.length || 0)) return thread;
    return { ...thread, participants,
      ...(hidePreview ? { lastMessage: null, lastMessageId: "", lastMessagePreview: "" } : {}),
    };
  }
  return { allowsUser, allowsThread, allowsMessage, projectThread, projectMessages };
}
