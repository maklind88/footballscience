export function createChatMessageNormalization({
  getCurrentPlatformUser, getPlatformUsers, dashboardChatTeamThreadId, dashboardChatPriorityKeys,
  dashboardChatReactionOptions, dashboardChatMaxMessageLength, createDashboardId,
  normalizePlatformRole, normalizeDashboardChatThreadId, getDashboardMentionUserIds,
}) {
  function canPinDashboardChatMessage(user = getCurrentPlatformUser()) {
    const normalizedRole = normalizePlatformRole(user?.role, "");
    return (
      normalizedRole === "admin" ||
      normalizedRole === "coach" ||
      normalizedRole === "club-admin" ||
      normalizedRole === "team-admin"
    );
  }

  function normalizeDashboardChatPriority(value) {
    const priority = String(value || "normal").trim().toLowerCase();
    return dashboardChatPriorityKeys.has(priority) ? priority : "normal";
  }

  function normalizeDashboardReactions(reactions = {}) {
    const normalized = {};
    dashboardChatReactionOptions.forEach((option) => {
      normalized[option.key] = Array.from(
        new Set(
          (Array.isArray(reactions?.[option.key]) ? reactions[option.key] : [])
            .map((userId) => String(userId || "").trim())
            .filter(Boolean)
        )
      );
    });
    return normalized;
  }

  function normalizeDashboardMessageAuthor(author = {}) {
    const id = String(author?.id || "").trim();
    if (!id) {
      return null;
    }
    return {
      id,
      email: String(author?.email || "").toLowerCase(),
      username: String(author?.username || "").trim(),
      firstName: String(author?.firstName || author?.first_name || "").trim(),
      lastName: String(author?.lastName || author?.last_name || "").trim(),
      role: String(author?.role || "coach").trim().toLowerCase(),
      title: String(author?.title || "").trim(),
      department: String(author?.department || "").trim(),
      team: String(author?.team || "").trim(),
      status: String(author?.status || "active").trim().toLowerCase(),
      profileImageUrl: String(author?.profileImageUrl || author?.profile_image_url || "").trim(),
    };
  }

  function normalizeDashboardMessage(message) {
    const currentUser = getCurrentPlatformUser();
    const userId = message?.userId || message?.authorId || message?.senderId || currentUser?.id || "";
    const text = String(message?.text ?? "").trim().slice(0, dashboardChatMaxMessageLength);
    const id = String(message?.id || message?.messageId || "").trim() || createDashboardId("message");
    const clientMessageId = String(
      message?.clientMessageId ||
        message?.client_message_id ||
        message?.metadata?.clientMessageId ||
        message?.metadata?.client_message_id ||
        ""
    ).trim();
    const createdAt = String(message?.createdAt || message?.created_at || "").trim() || new Date().toISOString();
    const readBy = Array.isArray(message?.readBy)
      ? message.readBy.map((userId) => String(userId ?? "").trim()).filter(Boolean)
      : [];
    const mentionedUserIds = Array.isArray(message?.mentionedUserIds)
      ? message.mentionedUserIds.map((userId) => String(userId || "").trim()).filter(Boolean)
      : getDashboardMentionUserIds(text, getPlatformUsers(), userId, message?.threadId);
    return {
      id,
      clientMessageId,
      userId,
      threadId: normalizeDashboardChatThreadId(message?.threadId, dashboardChatTeamThreadId),
      text,
      createdAt,
      editedAt: String(message?.editedAt || message?.edited_at || "").trim(),
      deliveredAt: message?.deliveredAt || message?.createdAt || createdAt,
      ...(message?.delivery && typeof message.delivery === "object" && !Array.isArray(message.delivery)
        ? { delivery: message.delivery }
        : {}),
      readBy: Array.from(new Set([userId, ...readBy].filter(Boolean))),
      mentionedUserIds: Array.from(new Set(mentionedUserIds)),
      reactions: normalizeDashboardReactions(message?.reactions),
      replyToId: String(message?.replyToId || "").trim(),
      priority: normalizeDashboardChatPriority(message?.priority),
      pinnedAt: String(message?.pinnedAt || "").trim(),
      pinnedBy: String(message?.pinnedBy || "").trim(),
      author: normalizeDashboardMessageAuthor(message?.author || message?.user || null),
      metadata: message?.metadata && typeof message.metadata === "object" ? message.metadata : {},
      forwardedFromMessageId: String(message?.forwardedFromMessageId || message?.forwarded_from_message_id || message?.metadata?.forwardedFromMessageId || "").trim(),
      forwardedFromThreadId: String(message?.forwardedFromThreadId || message?.forwarded_from_thread_id || message?.metadata?.forwardedFromThreadId || "").trim(),
      attachments: Array.isArray(message?.attachments) ? message.attachments : [],
      status: String(message?.status || "sent").trim().toLowerCase(),
    };
  }

  function getDashboardMessageCreatedAtMs(message = {}) {
    const createdAtMs = Date.parse(message.createdAt || message.created_at || "");
    if (Number.isFinite(createdAtMs)) {
      return createdAtMs;
    }
    const deliveredAtMs = Date.parse(message.deliveredAt || message.delivered_at || "");
    return Number.isFinite(deliveredAtMs) ? deliveredAtMs : 0;
  }

  function compareDashboardChatMessages(first = {}, second = {}) {
    const firstTime = getDashboardMessageCreatedAtMs(first);
    const secondTime = getDashboardMessageCreatedAtMs(second);
    if (firstTime !== secondTime) {
      return firstTime - secondTime;
    }
    const firstId = String(first.id || first.clientMessageId || "");
    const secondId = String(second.id || second.clientMessageId || "");
    return firstId.localeCompare(secondId, undefined, { sensitivity: "base" });
  }

  function getDashboardMessageIdentityKeys(message = {}) {
    return Array.from(
      new Set(
        [
          message.id,
          message.messageId,
          message.clientMessageId,
          message.client_message_id,
          message.metadata?.clientMessageId,
          message.metadata?.client_message_id,
        ]
          .map((value) => String(value || "").trim())
          .filter(Boolean)
      )
    );
  }

  return {
    canPinDashboardChatMessage, normalizeDashboardChatPriority, normalizeDashboardReactions,
    normalizeDashboardMessageAuthor, normalizeDashboardMessage, getDashboardMessageCreatedAtMs,
    compareDashboardChatMessages, getDashboardMessageIdentityKeys,
  };
}
