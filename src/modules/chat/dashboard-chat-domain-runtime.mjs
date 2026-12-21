import { isStaffPlatformAccount } from "../../core/staff-platform-account.mjs";
import { isDashboardChatDatabaseId } from "./chat-notification-link.mjs";
import { createChatWidgetState } from "./chat-widget-state.mjs";
import { isGenericDashboardChatIdentity, resolveDashboardChatThreadIdentity } from "./chat-identity.mjs";
import { createChatMessageNormalization } from "./chat-message-normalization.mjs";

export function createDashboardChatDomainRuntime(dependencies = {}) {
  const {
    getCurrentPlatformUser = () => null,
    getPlatformUsers = () => [],
    isPlatformStaffUser = () => false,
    getDashboardChatApiScope = () => null,
    getDashboardChatAdvancedThreadTemplates = () => [],
    getDashboardChatApiThreads = () => [],
    getDashboardChatThreadSettings = () => null,
    dashboardChatTeamThreadId = "team",
    dashboardChatWidgetStateStorageKey = "football-dashboard-chat-widget-state-v1",
    dashboardChatWidgetNotificationStateStorageKey = "football-dashboard-chat-widget-notification-state-v1",
    dashboardChatWidgetNotificationCursorStorageKey = "football-dashboard-chat-widget-notification-cursor-v1",
    dashboardChatPriorityKeys = new Set(["normal", "important", "urgent"]),
    dashboardChatReactionOptions = [],
    dashboardChatMaxMessageLength = 1600,
    createDashboardId = () => `dashboard-chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    normalizePlatformRole = () => "",
    formatUserName = (user = {}) => [user.firstName || user.first_name, user.lastName || user.last_name].filter(Boolean).join(" ") || "Staff",
    escapeHtml = (value) => String(value ?? ""),
    normalizeDashboardApiMessage = () => null,
    readDashboardMessages = () => [],
    createDashboardChatMessageTextRenderer,
    readDashboardJson = () => null,
    writeDashboardJson = () => {},
  } = dependencies;

  const createMessageTextRenderer = createDashboardChatMessageTextRenderer;
  const safeReadDashboardJson = readDashboardJson;
  const safeWriteDashboardJson = writeDashboardJson;
  const widgetState = createChatWidgetState({
    getCurrentUser: getCurrentPlatformUser,
    readJson: safeReadDashboardJson,
    writeJson: safeWriteDashboardJson,
    storageKey: dashboardChatWidgetStateStorageKey,
    normalizeThreadId: normalizeDashboardChatThreadId,
    teamThreadId: dashboardChatTeamThreadId,
  });

  if (typeof createMessageTextRenderer !== "function") {
    throw new Error("createDashboardChatDomainRuntime requires createDashboardChatMessageTextRenderer.");
  }

  function normalizeDashboardChatThreadId(rawThreadId, fallbackThreadId = dashboardChatTeamThreadId) {
    const threadId = String(rawThreadId || fallbackThreadId || "").trim();
    if (!threadId || threadId === dashboardChatTeamThreadId) {
      return dashboardChatTeamThreadId;
    }
    if (isDashboardChatDatabaseId(threadId)) {
      return threadId.toLowerCase();
    }
    const templates = getDashboardChatAdvancedThreadTemplates();
    if (templates.some((template) => template.key === threadId)) {
      return threadId;
    }
    const sanitizedThreadId = threadId.replace(/[^a-zA-Z0-9_.:-]/g, "-");
    if (sanitizedThreadId.startsWith("group-") || sanitizedThreadId.startsWith("group:")) {
      return sanitizedThreadId;
    }
    if (!threadId.startsWith("dm:")) {
      return dashboardChatTeamThreadId;
    }
    const [, leftId = "", rightId = ""] = threadId.split(":");
    const normalizedIds = [leftId, rightId]
      .map((id) => String(id || "").trim())
      .filter(Boolean)
      .sort();
    if (normalizedIds.length !== 2 || normalizedIds[0] === normalizedIds[1]) {
      return dashboardChatTeamThreadId;
    }
    return `dm:${normalizedIds[0]}:${normalizedIds[1]}`;
  }

  function createDashboardChatThreadId(firstUserId, secondUserId) {
    return normalizeDashboardChatThreadId(`dm:${String(firstUserId || "").trim()}:${String(secondUserId || "").trim()}`, dashboardChatTeamThreadId);
  }

  function getDashboardChatTeamName() {
    const dashboardChatApiScope = getDashboardChatApiScope();
    const scopedTeamName = String(
      dashboardChatApiScope?.teamName || dashboardChatApiScope?.team?.name || dashboardChatApiScope?.team_name || ""
    ).trim();
    const userTeamName = String(getCurrentPlatformUser()?.team || "").trim();
    return scopedTeamName || userTeamName || "Team";
  }

  function getDashboardChatTeamChatTitle() {
    const teamName = getDashboardChatTeamName();
    return teamName && teamName !== "Team" ? `${teamName} Chat` : "Team Chat";
  }

  function formatDashboardChatThreadLabel(threadId, currentUser, users = getPlatformUsers()) {
    const normalized = normalizeDashboardChatThreadId(threadId);
    const templates = getDashboardChatAdvancedThreadTemplates();
    const template = templates.find((candidate) => candidate.key === normalized);
    if (template) {
      return template.title;
    }
    const apiThread = getDashboardChatApiThreads().find((thread) => thread.threadId === normalized) || null;
    const threadSettings = getDashboardChatThreadSettings();
    const mergedSettings = threadSettings?.merge?.(normalized, apiThread?.settings || {}) || {};
    const participants = getDashboardChatThreadParticipants(normalized, users);
    return resolveDashboardChatThreadIdentity({
      threadId: normalized,
      type: apiThread?.type || (normalized === dashboardChatTeamThreadId ? "team" : normalized.startsWith("group-") || normalized.startsWith("group:") ? "group" : "dm"),
      isTeamThread: normalized === dashboardChatTeamThreadId,
      teamTitle: getDashboardChatTeamChatTitle(),
      customTitle: mergedSettings.customTitle,
      apiTitle: apiThread?.title,
      currentUser,
      participants,
      messages: apiThread?.lastMessage ? [apiThread.lastMessage] : [],
      users,
      isSameUser: isSameDashboardUser,
      formatUserName,
    });
  }

  function normalizeDashboardUserIdentityValue(value = "") {
    return String(value || "").trim().toLowerCase();
  }

  function isSameDashboardUser(firstUser = {}, secondUser = {}) {
    if (!firstUser || !secondUser) {
      return false;
    }
    const firstKeys = [firstUser.id, firstUser.email, firstUser.username]
      .map(normalizeDashboardUserIdentityValue)
      .filter(Boolean);
    const secondKeys = new Set([secondUser.id, secondUser.email, secondUser.username].map(normalizeDashboardUserIdentityValue).filter(Boolean));
    return firstKeys.some((key) => secondKeys.has(key));
  }

  function isGenericDashboardChatThreadTitle(value = "") {
    return isGenericDashboardChatIdentity(value);
  }

  function getDashboardChatThreadParticipants(threadId, users = getPlatformUsers()) {
    const normalized = normalizeDashboardChatThreadId(threadId);
    const templates = getDashboardChatAdvancedThreadTemplates();
    if (normalized === dashboardChatTeamThreadId || templates.some((template) => template.key === normalized)) {
      return [];
    }
    const dashboardChatApiThreads = getDashboardChatApiThreads();
    const apiThread = dashboardChatApiThreads.find((thread) => thread.threadId === normalized);
    const apiParticipants = Array.isArray(apiThread?.participants) ? apiThread.participants : [];
    if (apiParticipants.length) {
      return apiParticipants
        .map((participant) => {
          const userId = String(participant.userId || participant.id || "").trim();
          const platformUser =
            users.find((user) => user.id === userId) ||
            users.find((user) => isSameDashboardUser(user, participant)) ||
            null;
          return userId || platformUser
            ? {
                ...(platformUser || {}),
                ...participant,
                id: userId || platformUser?.id || "",
                userId: userId || platformUser?.id || "",
                name: participant.name || participant.fullName || participant.full_name || platformUser?.name || "",
                firstName: platformUser?.firstName || platformUser?.first_name || participant.firstName || participant.first_name || "",
                lastName: platformUser?.lastName || platformUser?.last_name || participant.lastName || participant.last_name || "",
                email: participant.email || platformUser?.email || "",
                username: participant.username || participant.userName || platformUser?.username || "",
              }
            : null;
        })
        .filter(Boolean);
    }
    const [, firstId = "", secondId = ""] = normalized.split(":");
    const userIds = [firstId, secondId];
    return userIds.map((userId) => users.find((user) => user.id === userId)).filter(Boolean);
  }

  function getDashboardChatThreadLabel(threadId, currentUser, users = getPlatformUsers()) {
    if (threadId === dashboardChatTeamThreadId) {
      return getDashboardChatTeamChatTitle();
    }
    return formatDashboardChatThreadLabel(threadId, currentUser, users);
  }

  function readDashboardChatWidgetState() {
    return widgetState.read();
  }

  function writeDashboardChatWidgetState(nextState) {
    widgetState.write(nextState);
  }

  function readDashboardChatWidgetNotificationState() {
    const parsed = safeReadDashboardJson(dashboardChatWidgetNotificationStateStorageKey, {
      enabled: true,
      level: "all",
    });
    const level = ["all", "mentions", "muted"].includes(parsed?.level)
      ? parsed.level
      : parsed?.enabled === false
      ? "muted"
      : "all";
    return {
      enabled: level !== "muted",
      level,
    };
  }

  function writeDashboardChatWidgetNotificationState(nextState) {
    const level = ["all", "mentions", "muted"].includes(nextState?.level)
      ? nextState.level
      : nextState?.enabled === false
      ? "muted"
      : "all";
    safeWriteDashboardJson(dashboardChatWidgetNotificationStateStorageKey, {
      enabled: level !== "muted",
      level,
    });
  }

  function readDashboardChatWidgetNotificationCursor() {
    const parsed = safeReadDashboardJson(dashboardChatWidgetNotificationCursorStorageKey, {});
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { lastMessageId: "", seenAt: 0, userId: "", threadId: dashboardChatTeamThreadId, threads: {} };
    }
    const fallbackThreadId = normalizeDashboardChatThreadId(parsed.threadId, dashboardChatTeamThreadId);
    const legacyCursor = {
      lastMessageId: String(parsed.lastMessageId || "").trim(),
      seenAt: Number.isFinite(Number(parsed.seenAt)) ? Number(parsed.seenAt) : 0,
      userId: String(parsed.userId || "").trim(),
      threadId: fallbackThreadId,
      messageCreatedAtMs: Number.isFinite(Number(parsed.messageCreatedAtMs)) ? Number(parsed.messageCreatedAtMs) : 0,
    };
    const rawThreads = parsed.threads && typeof parsed.threads === "object" && !Array.isArray(parsed.threads) ? parsed.threads : {};
    const threads = Object.fromEntries(
      Object.entries(rawThreads)
        .map(([threadId, cursor]) => {
          const normalizedThreadId = normalizeDashboardChatThreadId(threadId, "");
          if (!normalizedThreadId || !cursor || typeof cursor !== "object" || Array.isArray(cursor)) {
            return null;
          }
          return [
            normalizedThreadId,
            {
              lastMessageId: String(cursor.lastMessageId || "").trim(),
              seenAt: Number.isFinite(Number(cursor.seenAt)) ? Number(cursor.seenAt) : 0,
              userId: String(cursor.userId || "").trim(),
              threadId: normalizedThreadId,
              messageCreatedAtMs: Number.isFinite(Number(cursor.messageCreatedAtMs)) ? Number(cursor.messageCreatedAtMs) : 0,
            },
          ];
        })
        .filter(Boolean)
    );
    if (legacyCursor.lastMessageId && !threads[legacyCursor.threadId]) {
      threads[legacyCursor.threadId] = legacyCursor;
    }
    return { ...legacyCursor, threads };
  }

  function writeDashboardChatWidgetNotificationCursor(nextCursor) {
    const parsed = safeReadDashboardJson(dashboardChatWidgetNotificationCursorStorageKey, {});
    const previousThreads =
      parsed?.threads && typeof parsed.threads === "object" && !Array.isArray(parsed.threads) ? parsed.threads : {};
    const threadId = normalizeDashboardChatThreadId(nextCursor?.threadId, dashboardChatTeamThreadId);
    const cursor = {
      lastMessageId: String(nextCursor?.lastMessageId || "").trim(),
      seenAt: Number(nextCursor?.seenAt || 0) || 0,
      userId: String(nextCursor?.userId || "").trim(),
      threadId,
      messageCreatedAtMs: Number.isFinite(Number(nextCursor?.messageCreatedAtMs))
        ? Number(nextCursor.messageCreatedAtMs)
        : Number.isFinite(Date.parse(nextCursor?.createdAt || ""))
          ? Date.parse(nextCursor.createdAt)
          : 0,
    };
    const threads = {
      ...previousThreads,
      [threadId]: cursor,
    };
    const trimmedThreads = Object.fromEntries(
      Object.entries(threads)
        .sort(([, first], [, second]) => (Number(second?.seenAt || 0) || 0) - (Number(first?.seenAt || 0) || 0))
        .slice(0, 100)
    );
    safeWriteDashboardJson(dashboardChatWidgetNotificationCursorStorageKey, {
      ...cursor,
      threads: trimmedThreads,
    });
  }

  function getDashboardChatLatestNotificationMessageForThread(threadId, messages = readDashboardMessages()) {
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    const dashboardChatApiThreads = getDashboardChatApiThreads();
    const apiThread = dashboardChatApiThreads.find((thread) => thread.threadId === normalizedThreadId) || null;
    const apiLastMessage = apiThread?.lastMessage ? normalizeDashboardApiMessage(apiThread.lastMessage, apiThread) : null;
    const latestLocalMessage = (Array.isArray(messages) ? messages : [])
      .filter((message) => {
        const status = String(message?.status || "sent").trim().toLowerCase();
        return message?.threadId === normalizedThreadId && message?.id && message?.text && status !== "pending" && status !== "failed" && status !== "deleted";
      })
      .sort((first, second) => Date.parse(second.createdAt || "") - Date.parse(first.createdAt || ""))[0] || null;
    return (
      latestLocalMessage ||
      apiLastMessage ||
      (apiThread?.lastMessageId ? { id: apiThread.lastMessageId, userId: "", threadId: normalizedThreadId } : null)
    );
  }

  function markDashboardChatWidgetNotificationSeenForThread(threadId, messages = readDashboardMessages()) {
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    const exactMessage =
      !Array.isArray(messages) &&
      messages?.id &&
      normalizeDashboardChatThreadId(messages.threadId, dashboardChatTeamThreadId) === normalizedThreadId
        ? messages
        : null;
    const latestMessage = exactMessage || getDashboardChatLatestNotificationMessageForThread(normalizedThreadId, messages);
    if (!latestMessage?.id) {
      return;
    }
    writeDashboardChatWidgetNotificationCursor({
      lastMessageId: latestMessage.id,
      seenAt: Date.now(),
      userId: latestMessage.userId,
      threadId: latestMessage.threadId,
      messageCreatedAtMs: getDashboardMessageCreatedAtMs(latestMessage),
    });
  }

  function isDashboardDocumentActivelyViewed() {
    return document.visibilityState === "visible" && document.hasFocus();
  }

  function isDashboardChatThreadActivelyViewed(threadId = "") {
    const state = readDashboardChatWidgetState();
    const selectedThreadId = normalizeDashboardChatThreadId(state.selectedThreadId, dashboardChatTeamThreadId);
    const targetThreadId = threadId ? normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId) : selectedThreadId;
    return Boolean(state.isOpen && isDashboardDocumentActivelyViewed() && selectedThreadId === targetThreadId);
  }

  function normalizeDashboardMentionToken(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/^@/, "")
      .replace(/[^a-z0-9._-]/g, "");
  }

  function getDashboardMentionKeys(user = {}) {
    const emailHandle = String(user.email || "").split("@", 1)[0];
    const fullName = `${user.firstName || ""}.${user.lastName || ""}`;
    return new Set(
      [user.username, emailHandle, user.firstName, user.lastName, fullName, formatUserName(user).replace(/\s+/g, ".")]
        .map(normalizeDashboardMentionToken)
        .filter(Boolean)
    );
  }

  function getMentionParticipantIds(threadId) {
    const normalized = normalizeDashboardChatThreadId(threadId);
    if (normalized === dashboardChatTeamThreadId || getDashboardChatAdvancedThreadTemplates().some(template => template.key === normalized)) {
      return null;
    }
    const thread = getDashboardChatApiThreads().find(candidate => candidate.threadId === normalized);
    const participants = Array.isArray(thread?.participants) ? thread.participants : [];
    if (!participants.length && normalized.startsWith("dm:")) {
      return new Set(normalized.split(":").slice(1));
    }
    return new Set(participants
      .filter(person => isStaffPlatformAccount(person) && !person.leftAt && !person.left_at)
      .map(person => person.userId || person.user_id || person.id));
  }

  function getDashboardMentionUserIdsForToken(token, users = getPlatformUsers(), authorUserId = "", threadId = dashboardChatTeamThreadId) {
    const normalizedToken = normalizeDashboardMentionToken(token);
    if (!normalizedToken) {
      return [];
    }
    const participantIds = getMentionParticipantIds(threadId);
    const activeUsers = users.filter(user =>
      user?.id && user.id !== authorUserId && user.status === "active" &&
      isStaffPlatformAccount(user) && isPlatformStaffUser(user) &&
      (!participantIds || participantIds.has(user.id))
    );
    if (["all", "team", "staff", "everyone"].includes(normalizedToken)) {
      return activeUsers.map((user) => user.id);
    }
    return activeUsers.filter((user) => getDashboardMentionKeys(user).has(normalizedToken)).map((user) => user.id);
  }

  function getDashboardMentionUserIds(text, users = getPlatformUsers(), authorUserId = "", threadId = dashboardChatTeamThreadId) {
    const matches = String(text || "").matchAll(/@([a-zA-Z0-9._-]{2,64})/g);
    const mentionedUserIds = new Set();
    for (const match of matches) {
      getDashboardMentionUserIdsForToken(match[1], users, authorUserId, threadId).forEach((userId) => mentionedUserIds.add(userId));
    }
    return Array.from(mentionedUserIds);
  }

  const dashboardChatMessageTextRenderer = createMessageTextRenderer({
    escapeHtml,
    getMentionUserIdsForToken: getDashboardMentionUserIdsForToken,
  });

  function renderDashboardMessageText(message, users = getPlatformUsers(), options = {}) {
    return dashboardChatMessageTextRenderer(message, users, options);
  }

  const {
    canPinDashboardChatMessage, normalizeDashboardChatPriority, normalizeDashboardReactions,
    normalizeDashboardMessageAuthor, normalizeDashboardMessage, getDashboardMessageCreatedAtMs,
    compareDashboardChatMessages, getDashboardMessageIdentityKeys,
  } = createChatMessageNormalization({
    getCurrentPlatformUser, getPlatformUsers, dashboardChatTeamThreadId, dashboardChatPriorityKeys,
    dashboardChatReactionOptions, dashboardChatMaxMessageLength, createDashboardId,
    normalizePlatformRole, normalizeDashboardChatThreadId, getDashboardMentionUserIds,
  });

  return {
    normalizeDashboardChatThreadId,
    createDashboardChatThreadId,
    getDashboardChatTeamName,
    getDashboardChatTeamChatTitle,
    formatDashboardChatThreadLabel,
    normalizeDashboardUserIdentityValue,
    isSameDashboardUser,
    isGenericDashboardChatThreadTitle,
    getDashboardChatThreadParticipants,
    getDashboardChatThreadLabel,
    readDashboardChatWidgetState,
    writeDashboardChatWidgetState,
    readDashboardChatWidgetNotificationState,
    writeDashboardChatWidgetNotificationState,
    readDashboardChatWidgetNotificationCursor,
    writeDashboardChatWidgetNotificationCursor,
    getDashboardChatLatestNotificationMessageForThread,
    markDashboardChatWidgetNotificationSeenForThread,
    isDashboardDocumentActivelyViewed,
    isDashboardChatThreadActivelyViewed,
    normalizeDashboardMentionToken,
    getDashboardMentionKeys,
    getDashboardMentionUserIdsForToken,
    getDashboardMentionUserIds,
    renderDashboardMessageText,
    canPinDashboardChatMessage,
    normalizeDashboardChatPriority,
    normalizeDashboardReactions,
    normalizeDashboardMessageAuthor,
    normalizeDashboardMessage,
    getDashboardMessageCreatedAtMs,
    compareDashboardChatMessages,
    getDashboardMessageIdentityKeys,
  };
}
