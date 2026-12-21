export function createChatMessageReactions({
  canPinDashboardChatMessage, getCurrentPlatformUser, getDashboardChatReactionOptions,
  normalizeDashboardMessage, normalizeDashboardReactions, readDashboardMessages,
  writeDashboardMessages, commitDashboardChatApiAction,
}) {
  const dashboardChatReactionOptions = getDashboardChatReactionOptions();

  function toggleDashboardMessagePin(messageId, options = {}) {
    const currentUser = getCurrentPlatformUser();
    if (!canPinDashboardChatMessage(currentUser)) {
      return false;
    }
    let changed = false;
    const currentTime = new Date().toISOString();
    const currentUserId = currentUser?.id || "";
    const nextMessages = readDashboardMessages().map((message) => {
      if (message.id !== messageId) {
        return message;
      }
      const pinned = options.pinned ?? !message.pinnedAt;
      changed = true;
      if (Boolean(message.pinnedAt) === pinned) return message;
      return normalizeDashboardMessage({
        ...message,
        pinnedAt: pinned ? message.pinnedAt || currentTime : "",
        pinnedBy: pinned ? message.pinnedBy || currentUserId : "",
      });
    });
    if (changed) {
      writeDashboardMessages(nextMessages, { skipCentralSync: Boolean(options.skipCentralSync) });
    }
    return changed;
  }

  function toggleDashboardMessagePinWithApi(messageId) {
    const normalizedMessageId = String(messageId || "").trim();
    const message = readDashboardMessages().find((candidate) => candidate.id === normalizedMessageId);
    if (!message || !canPinDashboardChatMessage()) {
      return Promise.resolve(false);
    }
    // Applying the API response may already have updated the message.
    const pinned = !message.pinnedAt;
    return commitDashboardChatApiAction(
      { action: "setMessagePinned", messageId: normalizedMessageId, pinned },
      (apiResult) => toggleDashboardMessagePin(normalizedMessageId, { pinned, skipCentralSync: Boolean(apiResult?.ok) })
    );
  }

  function toggleDashboardMessageReaction(messageId, reactionKey, options = {}) {
    const currentUser = getCurrentPlatformUser();
    const normalizedReactionKey = dashboardChatReactionOptions.some((option) => option.key === reactionKey) ? reactionKey : "";
    if (!currentUser?.id || !normalizedReactionKey) {
      return false;
    }
    let changed = false;
    const nextMessages = readDashboardMessages().map((message) => {
      if (message.id !== messageId) {
        return message;
      }
      changed = true;
      const reactions = normalizeDashboardReactions(message.reactions);
      const currentSet = new Set(reactions[normalizedReactionKey] || []);
      const active = options.active ?? !currentSet.has(currentUser.id);
      if (active) currentSet.add(currentUser.id);
      else currentSet.delete(currentUser.id);
      reactions[normalizedReactionKey] = Array.from(currentSet);
      return normalizeDashboardMessage({
        ...message,
        reactions,
      });
    });
    if (changed) {
      writeDashboardMessages(nextMessages, { skipCentralSync: Boolean(options.skipCentralSync) });
    }
    return changed;
  }

  function toggleDashboardMessageReactionWithApi(messageId, reactionKey) {
    const currentUser = getCurrentPlatformUser();
    const normalizedMessageId = String(messageId || "").trim();
    const normalizedReactionKey = dashboardChatReactionOptions.some((option) => option.key === reactionKey) ? reactionKey : "";
    const message = readDashboardMessages().find((candidate) => candidate.id === normalizedMessageId);
    if (!currentUser?.id || !normalizedMessageId || !normalizedReactionKey || !message) {
      return Promise.resolve(false);
    }
    const reactions = normalizeDashboardReactions(message.reactions);
    const action = reactions[normalizedReactionKey]?.includes(currentUser.id) ? "removeReaction" : "addReaction";
    return commitDashboardChatApiAction(
      {
        action,
        messageId: normalizedMessageId,
        reaction: normalizedReactionKey,
      },
      (apiResult) =>
        toggleDashboardMessageReaction(normalizedMessageId, normalizedReactionKey, {
          active: action === "addReaction",
          skipCentralSync: Boolean(apiResult?.ok),
        })
    );
  }

  return {
    toggleDashboardMessagePin, toggleDashboardMessagePinWithApi, toggleDashboardMessageReaction,
    toggleDashboardMessageReactionWithApi,
  };
}
