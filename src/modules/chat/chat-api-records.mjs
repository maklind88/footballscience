export function createDefaultChatThreadIdNormalizer(dashboardChatTeamThreadId) {
  return (threadId, fallbackThreadId) => {
    const normalized = String(threadId || "").trim();
    const fallback = String(fallbackThreadId || dashboardChatTeamThreadId).trim() || dashboardChatTeamThreadId;
    return normalized || fallback;
  };
}

export function createChatApiRecords({
  dashboardChatTeamThreadId, getDashboardChatTeamChatTitle, normalizeDashboardChatThreadId,
  normalizeDashboardMessage, getAdvancedThreadTemplates, getThreadSettingsStore,
  getDashboardChatPublicThreadId,
}) {
  function normalizeDashboardApiParticipant(participant = {}) {
    if (participant && typeof participant === "object" && !Array.isArray(participant)) {
      const metadata = participant.metadata && typeof participant.metadata === "object" ? participant.metadata : {};
      const profileCandidates = [
        participant.profile,
        participant.user,
        participant.userProfile,
        participant.user_profile,
        participant.userMetadata,
        participant.user_metadata,
        metadata.profile,
        metadata.user,
        metadata.userProfile,
        metadata.user_profile,
        metadata.userMetadata,
        metadata.user_metadata,
        metadata,
      ];
      const profile = profileCandidates.find((candidate) => candidate && typeof candidate === "object" && !Array.isArray(candidate)) || {};
      const userId = String(participant.userId || participant.user_id || participant.id || "").trim();
      const displayName = String(
        participant.name ||
          participant.fullName ||
          participant.full_name ||
          profile.name ||
          profile.fullName ||
          profile.full_name ||
          ""
      ).trim();
      const [fallbackFirstName = "", ...fallbackLastNameParts] = displayName.split(/\s+/).filter(Boolean);
      const firstName = String(
        participant.firstName ||
          participant.first_name ||
          profile.firstName ||
          profile.first_name ||
          fallbackFirstName ||
          ""
      ).trim();
      const lastName = String(
        participant.lastName ||
          participant.last_name ||
          profile.lastName ||
          profile.last_name ||
          fallbackLastNameParts.join(" ") ||
          ""
      ).trim();
      return {
        id: userId,
        userId,
        name: displayName || [firstName, lastName].filter(Boolean).join(" ").trim(),
        firstName,
        lastName,
        email: String(participant.email || profile.email || "").trim().toLowerCase(),
        username: String(participant.username || participant.userName || profile.username || profile.userName || "").trim(),
        participantRole:
          String(participant.participantRole || participant.participant_role || participant.role || "member").trim().toLowerCase() || "member",
        role:
          String(participant.participantRole || participant.participant_role || participant.role || "member").trim().toLowerCase() || "member",
        chatParticipantRole:
          String(participant.chatParticipantRole || participant.participantRole || participant.participant_role || participant.role || "member").trim().toLowerCase() || "member",
        notificationLevel: String(participant.notificationLevel || participant.notification_level || "all").trim() || "all",
        metadata,
        userState: participant.userState && typeof participant.userState === "object" ? participant.userState : {},
        joinedAt: String(participant.joinedAt || participant.joined_at || "").trim(),
        leftAt: String(participant.leftAt || participant.left_at || "").trim(),
        lastReadAt: String(participant.lastReadAt || participant.last_read_at || "").trim(),
        lastReadMessageId: String(participant.lastReadMessageId || participant.last_read_message_id || "").trim(),
      };
    }

    const userId = String(participant || "").trim();
    return userId
      ? { id: userId, userId, participantRole: "member", role: "member", joinedAt: "", leftAt: "", lastReadAt: "", lastReadMessageId: "" }
      : null;
  }

  function normalizeDashboardApiActionItem(actionItem = {}, thread = null) {
    const metadata = actionItem.metadata && typeof actionItem.metadata === "object" ? actionItem.metadata : {};
    const rawPriority = String(actionItem.priority || "normal").trim().toLowerCase();
    const rawStatus = String(actionItem.status || "open").trim().toLowerCase();
    return {
      id: String(actionItem.id || actionItem.actionItemId || actionItem.action_item_id || "").trim(),
      actionItemId: String(actionItem.actionItemId || actionItem.action_item_id || actionItem.id || "").trim(),
      threadId: normalizeDashboardChatThreadId(
        thread?.threadId || actionItem.legacyThreadId || actionItem.legacy_thread_id || actionItem.threadId || actionItem.thread_id || "",
        dashboardChatTeamThreadId
      ),
      databaseThreadId: String(actionItem.thread_id || actionItem.databaseThreadId || thread?.databaseThreadId || thread?.id || "").trim(),
      messageId: String(actionItem.messageId || actionItem.message_id || "").trim(),
      clientActionId: String(actionItem.clientActionId || actionItem.client_action_id || "").trim(),
      title: String(actionItem.title || actionItem.summary || "").trim(),
      status: ["open", "done", "archived"].includes(rawStatus) ? rawStatus : "open",
      priority: ["urgent", "important", "normal"].includes(rawPriority) ? rawPriority : "normal",
      ownerId: String(actionItem.ownerId || actionItem.owner_id || "").trim(),
      ownerLabel: String(actionItem.ownerLabel || actionItem.owner_label || metadata.ownerLabel || metadata.owner_label || "").trim(),
      dueLabel: String(actionItem.dueLabel || actionItem.due_label || "").trim(),
      dueAt: String(actionItem.dueAt || actionItem.due_at || "").trim(),
      createdBy: String(actionItem.createdBy || actionItem.created_by || "").trim(),
      completedBy: String(actionItem.completedBy || actionItem.completed_by || "").trim(),
      createdAt: String(actionItem.createdAt || actionItem.created_at || "").trim(),
      updatedAt: String(actionItem.updatedAt || actionItem.updated_at || "").trim(),
      completedAt: String(actionItem.completedAt || actionItem.completed_at || "").trim(),
      archivedAt: String(actionItem.archivedAt || actionItem.archived_at || "").trim(),
      persisted: true,
      metadata,
    };
  }

  function normalizeDashboardApiMessageDelivery(delivery = {}, message = {}) {
    const source = delivery && typeof delivery === "object" && !Array.isArray(delivery) ? delivery : {};
    const rawStatus = String(source.status || source.state || "").trim().toLowerCase();
    const fallbackStatus = String(message.status || "").trim().toLowerCase();
    const authorId = String(message.userId || message.author_id || message.authorId || "").trim();
    const readBy = Array.from(new Set(
      (Array.isArray(source.readBy) ? source.readBy : Array.isArray(message.readBy) ? message.readBy : [])
        .map((userId) => String(userId || "").trim())
        .filter((userId) => userId && userId !== authorId)
    ));
    const status = ["pending", "failed", "sent", "delivered", "read", "deleted"].includes(rawStatus)
      ? rawStatus
      : readBy.length || fallbackStatus === "read"
        ? "read"
        : ["pending", "failed", "deleted"].includes(fallbackStatus)
          ? fallbackStatus
          : "sent";

    return {
      status,
      deliveredAt: String(source.deliveredAt || source.delivered_at || message.deliveredAt || message.delivered_at || message.createdAt || message.created_at || "").trim(),
      readAt: String(source.readAt || source.read_at || "").trim(),
      readBy,
      readCount: Number(source.readCount || source.read_count || readBy.length) || 0,
      source: String(source.source || (Object.keys(source).length ? "api" : "derived")).trim(),
    };
  }

  function normalizeDashboardApiThread(thread = {}) {
    const type = String(thread.type || "team").trim().toLowerCase();
    const legacyThreadId = String(thread.metadata?.legacyThreadId || thread.legacyThreadId || "").trim();
    const messageCount = Number(thread.message_count || thread.messageCount || 0) || 0;
    const lastMessage = thread.lastMessage || thread.last_message || null;
    const lastMessageId = String(thread.lastMessageId || thread.last_message_id || lastMessage?.id || lastMessage?.messageId || "").trim();

    const templates = getAdvancedThreadTemplates();
    const templateByLegacyId = legacyThreadId
      ? templates.find((candidate) => candidate.key === legacyThreadId)
      : null;
    const templateByManagedType = ["medical", "matchday", "training", "announcement"].includes(type)
      ? templates.find((candidate) => candidate.type === type)
      : null;
    const template = templateByLegacyId || templateByManagedType;
    const resolvedLegacyThreadId = legacyThreadId || template?.key || "";
    const threadId = normalizeDashboardChatThreadId(
      resolvedLegacyThreadId || (type === "team" ? dashboardChatTeamThreadId : thread.id),
      dashboardChatTeamThreadId
    );
    const databaseThreadId = String(thread.id || "").trim();
    const sourceActionItems = Array.isArray(thread.actionItems)
      ? thread.actionItems
      : Array.isArray(thread.action_items)
        ? thread.action_items
        : [];

    return {
      threadId,
      databaseThreadId,
      type,
      title: String(
        thread.title || thread.name || template?.title || (type === "team" ? getDashboardChatTeamChatTitle() : "Chat")
      ).trim(),
      visibility: String(thread.visibility || "members").trim(),
      createdAt: String(thread.created_at || thread.createdAt || "").trim(),
      archivedAt: String(thread.archived_at || thread.archivedAt || "").trim(),
      avatarUrl: String(thread.avatarUrl || thread.avatar_url || thread.metadata?.avatarUrl || thread.metadata?.imageUrl || thread.metadata?.avatarImage || "").trim(),
      lastMessageAt: String(messageCount || lastMessage ? thread.last_message_at || thread.lastMessageAt || "" : "").trim(),
      messageCount,
      unreadCount: Number(thread.unreadCount || thread.unread_count || 0) || 0,
      lastReadAt: String(thread.lastReadAt || thread.last_read_at || "").trim(),
      lastMessage,
      lastMessageId,
      lastMessagePreview: String(thread.lastMessagePreview || thread.last_message_preview || "").trim(),
      historyComplete: Boolean(thread.historyComplete || thread.history_complete || thread.metadata?.historyComplete || thread.metadata?.history_complete),
      participants: Array.isArray(thread.participants)
        ? thread.participants.map(normalizeDashboardApiParticipant).filter(Boolean)
        : [],
      permissions: thread.permissions && typeof thread.permissions === "object" ? thread.permissions : {},
      settings: getThreadSettingsStore()?.normalize ? getThreadSettingsStore().normalize(thread.settings || thread.threadSettings || {}) : {},
      userState: thread.userState && typeof thread.userState === "object" ? thread.userState : {},
      notificationLevel: String(thread.notificationLevel || thread.notification_level || "all").trim() || "all",
      actionItems: sourceActionItems.map((actionItem) => normalizeDashboardApiActionItem(actionItem, { ...thread, threadId, databaseThreadId })),
      hasActionItemsPayload: Array.isArray(thread.actionItems) || Array.isArray(thread.action_items),
      metadata: thread.metadata || {},
    };
  }

  function normalizeDashboardApiMessage(message = {}, thread = null) {
    const apiThread = thread ? normalizeDashboardApiThread(thread) : null;
    const messageMetadata = message.metadata && typeof message.metadata === "object" ? message.metadata : {};
    const messageLegacyThreadId = String(
      message.legacyThreadId ||
        message.legacy_thread_id ||
        messageMetadata.legacyThreadId ||
        messageMetadata.legacy_thread_id ||
        ""
    ).trim();
    const threadId = normalizeDashboardChatThreadId(
      getDashboardChatPublicThreadId(messageLegacyThreadId) ||
        getDashboardChatPublicThreadId(message.threadId || message.thread_id) ||
        apiThread?.threadId ||
        message.threadId ||
        message.thread_id ||
        dashboardChatTeamThreadId,
      dashboardChatTeamThreadId
    );
    const author = message.author || message.user || null;
    const authorId = message.userId || message.author_id || message.authorId || "";
    const delivery = normalizeDashboardApiMessageDelivery(message.delivery, {
      ...message,
      userId: authorId,
    });
    const readBy = Array.from(new Set([
      authorId,
      ...(Array.isArray(message.readBy) ? message.readBy : []),
      ...delivery.readBy,
    ].map((userId) => String(userId || "").trim()).filter(Boolean)));

    return normalizeDashboardMessage({
      id: message.id || message.messageId,
      clientMessageId:
        message.clientMessageId ||
        message.client_message_id ||
        messageMetadata.clientMessageId ||
        messageMetadata.client_message_id ||
        "",
      threadId,
      text: message.text ?? message.body ?? "",
      userId: authorId,
      createdAt: message.createdAt || message.created_at,
      editedAt: message.editedAt || message.edited_at || "",
      deliveredAt: delivery.deliveredAt || message.deliveredAt || message.createdAt || message.created_at,
      readBy,
      delivery,
      mentionedUserIds: Array.isArray(message.mentionedUserIds) ? message.mentionedUserIds : [],
      reactions: message.reactions || {},
      replyToId: message.replyToId || message.reply_to_id || "",
      priority: message.priority,
      pinnedAt: message.pinnedAt || message.pinned_at || "",
      pinnedBy: message.pinnedBy || message.pinned_by || "",
      author,
      metadata: messageMetadata,
      forwardedFromMessageId: message.forwardedFromMessageId || message.forwarded_from_message_id || messageMetadata.forwardedFromMessageId || "",
      forwardedFromThreadId: message.forwardedFromThreadId || message.forwarded_from_thread_id || messageMetadata.forwardedFromThreadId || "",
      attachments: Array.isArray(message.attachments) ? message.attachments : [],
      status: message.status || (message.deleted_at || message.deletedAt ? "deleted" : "sent"),
    });
  }

  return {
    normalizeDashboardApiParticipant, normalizeDashboardApiActionItem,
    normalizeDashboardApiMessageDelivery, normalizeDashboardApiThread, normalizeDashboardApiMessage,
  };
}
