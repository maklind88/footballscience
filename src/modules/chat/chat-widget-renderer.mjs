import { createDashboardChatActionPlanRenderer } from "./chat-action-plan-renderer.mjs";
import { createDashboardChatDetailsRenderer } from "./chat-details-renderer.mjs";
import { createDashboardChatIntelligenceRenderer } from "./chat-intelligence-renderer.mjs";

function defaultEscapeHtml(value) {
  return String(value ?? "");
}

function defaultFormatUserName(user = {}) {
  return [user?.firstName || user?.first_name, user?.lastName || user?.last_name].filter(Boolean).join(" ") || "Staff";
}

function defaultNormalizePriority(value, priorityOptions = []) {
  const priority = String(value || "normal").trim().toLowerCase();
  return priorityOptions.some((option) => option.key === priority) ? priority : "normal";
}

function parseThreadActivityTime(thread = {}) {
  const time = Date.parse(thread.lastActivityAt || thread.lastMessage?.createdAt || thread.apiThread?.lastMessageAt || thread.apiThread?.createdAt || "");
  return Number.isFinite(time) ? time : 0;
}

function dateSeparatorKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDateSeparator(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDate) / (24 * 60 * 60 * 1000));
  if (dayDiff === 0) {
    return "Today";
  }
  if (dayDiff === 1) {
    return "Yesterday";
  }
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  }).format(date);
}

const MESSAGE_GROUP_WINDOW_MS = 15 * 60 * 1000;

function getMessageGroupingAuthorKey(message = {}, currentUser = null) {
  const source = message || {};
  const userId = String(source.userId || source.authorId || source.senderId || "").trim();
  const author = source.author || {};
  const authorId = String(author.id || author.userId || author.user_id || "").trim();
  const currentUserId = String(currentUser?.id || "").trim();
  if (currentUserId && (userId === currentUserId || authorId === currentUserId)) {
    return `self:${currentUserId}`;
  }
  if (userId || authorId) {
    return userId || authorId;
  }
  return [
    author.firstName || author.first_name,
    author.lastName || author.last_name,
    author.email,
    author.username,
  ]
    .map((part) => String(part || "").trim().toLowerCase())
    .filter(Boolean)
    .join("|");
}

function shouldGroupWithPreviousMessage(message = {}, previousMessage = null, currentDateKey = "", previousDateKey = "", currentUser = null) {
  if (!message || !previousMessage) {
    return false;
  }
  if (currentDateKey && previousDateKey && currentDateKey !== previousDateKey) {
    return false;
  }
  const currentAuthorKey = getMessageGroupingAuthorKey(message, currentUser);
  const previousAuthorKey = getMessageGroupingAuthorKey(previousMessage, currentUser);
  if (!currentAuthorKey || currentAuthorKey !== previousAuthorKey) {
    return false;
  }

  const currentTime = Date.parse(message.createdAt || "");
  const previousTime = Date.parse(previousMessage.createdAt || "");
  if (!Number.isFinite(currentTime) || !Number.isFinite(previousTime)) {
    return true;
  }

  return Math.abs(currentTime - previousTime) <= MESSAGE_GROUP_WINDOW_MS;
}

function getMessageBubbleTimeLabel(value, fullLabel = "") {
  const label = String(fullLabel || "").trim();
  const labelTimeMatch = label.match(/([0-2]?\d:[0-5]\d(?:\s?[AP]M)?)$/i);
  if (labelTimeMatch?.[1]) {
    return labelTimeMatch[1];
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return label;
  }
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function getThreadTimeLabel(value, fullLabel) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return fullLabel;
  const today = new Date();
  if (dateSeparatorKey(date) === dateSeparatorKey(today)) return getMessageBubbleTimeLabel(value, fullLabel);
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === today.getFullYear() ? undefined : "2-digit",
  });
}

function isUnreadForCurrentUser(message = {}, currentUser = null) {
  const currentUserId = String(currentUser?.id || "").trim();
  if (!currentUserId || !message?.id || String(message.userId || "") === currentUserId) {
    return false;
  }
  const status = String(message.status || "sent").trim().toLowerCase();
  if (message.isDeleted || ["deleted", "failed", "pending", "preview"].includes(status)) {
    return false;
  }
  const readBy = Array.isArray(message.readBy) ? message.readBy.map((userId) => String(userId || "")) : [];
  return !readBy.includes(currentUserId);
}

function getFirstUnreadMessageId(messages = [], currentUser = null) {
  return String((Array.isArray(messages) ? messages : []).find((message) => isUnreadForCurrentUser(message, currentUser))?.id || "");
}

function formatFileSize(value) {
  const bytes = Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getAttachmentDraftIcon(attachmentDraft = {}) {
  const mimeType = String(attachmentDraft.metadata?.mimeType || attachmentDraft.mimeType || attachmentDraft.mime_type || "").toLowerCase();
  const fileName = String(attachmentDraft.metadata?.fileName || attachmentDraft.file_name || "").toLowerCase();
  if (mimeType.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg)$/.test(fileName)) {
    return "IMG";
  }
  if (mimeType.includes("pdf") || fileName.endsWith(".pdf")) {
    return "PDF";
  }
  if (mimeType.includes("spreadsheet") || /\.(xlsx?|csv)$/.test(fileName)) {
    return "XLS";
  }
  if (mimeType.includes("word") || /\.(docx?|rtf)$/.test(fileName)) {
    return "DOC";
  }
  if (mimeType.startsWith("video/")) {
    return "VID";
  }
  return "FILE";
}

export function renderDashboardChatTextPartWithSearchHighlight(part = "", searchQuery = "", escapeHtml = defaultEscapeHtml) {
  const text = String(part || "");
  const query = String(searchQuery || "").trim();
  if (query.length < 2) {
    return escapeHtml(text).replaceAll("\n", "<br />");
  }
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  let cursor = 0;
  let output = "";
  while (cursor < text.length) {
    const matchIndex = lowerText.indexOf(lowerQuery, cursor);
    if (matchIndex === -1) {
      output += escapeHtml(text.slice(cursor)).replaceAll("\n", "<br />");
      break;
    }
    output += escapeHtml(text.slice(cursor, matchIndex)).replaceAll("\n", "<br />");
    output += `<mark class="dashboard-chat-search-hit">${escapeHtml(text.slice(matchIndex, matchIndex + query.length)).replaceAll("\n", "<br />")}</mark>`;
    cursor = matchIndex + query.length;
  }
  return output;
}

function renderDashboardChatTextPartWithLinks(part = "", searchQuery = "", escapeHtml = defaultEscapeHtml) {
  return String(part || "")
    .split(/(https?:\/\/[^\s<>"']+)/gi)
    .map((segment) => {
      if (!/^https?:\/\//i.test(segment)) {
        return renderDashboardChatTextPartWithSearchHighlight(segment, searchQuery, escapeHtml);
      }
      try {
        const parsed = new URL(segment);
        if (!/^https?:$/.test(parsed.protocol)) {
          return renderDashboardChatTextPartWithSearchHighlight(segment, searchQuery, escapeHtml);
        }
        return `<a class="dashboard-chat-message-link" href="${escapeHtml(parsed.href)}" target="_blank" rel="noopener noreferrer">${renderDashboardChatTextPartWithSearchHighlight(segment, searchQuery, escapeHtml)}</a>`;
      } catch {
        return renderDashboardChatTextPartWithSearchHighlight(segment, searchQuery, escapeHtml);
      }
    })
    .join("");
}

export function createDashboardChatMessageTextRenderer({ escapeHtml = defaultEscapeHtml, getMentionUserIdsForToken = () => [] } = {}) {
  return function renderDashboardChatMessageText(message, users = [], options = {}) {
    return String(message?.text || "")
      .split(/(@[a-zA-Z0-9._-]{2,64})/g)
      .map((part) => {
        if (!part.startsWith("@") || !getMentionUserIdsForToken(part.slice(1), users, message.userId).length) {
          return renderDashboardChatTextPartWithLinks(part, options.searchQuery, escapeHtml);
        }
        return `<mark class="dashboard-chat-mention">${escapeHtml(part)}</mark>`;
      })
      .join("");
  };
}

export function renderDashboardChatMessageStatus(message = {}, currentUser = {}, escapeHtml = defaultEscapeHtml) {
  if (message.userId !== currentUser?.id) {
    return "";
  }
  const delivery = message?.delivery && typeof message.delivery === "object" && !Array.isArray(message.delivery) ? message.delivery : {};
  const deliveryStatus = String(delivery.status || "").trim().toLowerCase();
  const deliveryReadBy = Array.isArray(delivery.readBy) ? delivery.readBy : [];
  const readCount = new Set(
    [...(Array.isArray(message?.readBy) ? message.readBy : []), ...deliveryReadBy]
      .map((userId) => String(userId || "").trim())
      .filter((userId) => userId && userId !== currentUser?.id && userId !== message.userId)
  ).size;
  const status = String(message?.status || "").trim().toLowerCase();
  const statusKey = status === "failed" || status === "pending"
    ? status
    : readCount || deliveryStatus === "read" || status === "read"
      ? "read"
      : deliveryStatus === "delivered" || status === "delivered"
        ? "delivered"
        : "sent";
  const statusIcon = statusKey === "pending" ? "..." : statusKey === "failed" ? "!" : "";
  const checkCount = statusKey === "sent" ? 1 : statusKey === "delivered" || statusKey === "read" ? 2 : 0;
  const statusMarkup = checkCount
    ? `<span class="dashboard-chat-check-cluster ${statusKey === "read" ? "is-read" : "is-checkmark"}">
      ${Array.from({ length: checkCount })
        .map(() => `<span class="dashboard-chat-check" aria-hidden="true">✓</span>`)
        .join("")}
    </span>`
    : `<span class="dashboard-chat-check-label" aria-hidden="true">${statusIcon}</span>`;
  const statusLabel =
    statusKey === "pending" ? "Sending" : statusKey === "failed" ? "Not sent" : statusKey === "read" ? (readCount ? `Read by ${readCount}` : "Read") : statusKey === "delivered" ? "Delivered" : "Sent";
  return `<div class="dashboard-chat-status is-${statusKey}" data-dashboard-chat-message-delivery-status="${escapeHtml(statusKey)}" title="${escapeHtml(statusLabel)}" aria-label="${escapeHtml(statusLabel)}">
    ${statusMarkup}
    <span class="dashboard-chat-status-text">${escapeHtml(statusLabel)}</span>
  </div>`;
}

function normalizeDashboardChatApiStatus(apiStatus = {}) {
  const status = apiStatus && typeof apiStatus === "object" && !Array.isArray(apiStatus) ? apiStatus : {};
  const checkedAtSource = status.checkedAt ?? status.checked_at ?? status.updatedAt ?? status.updated_at ?? 0;
  const rawKey = String(status.key || status.state || status.status || "idle")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-");
  const knownKeys = new Set(["idle", "ready", "syncing", "auth", "rate-limited", "server-error", "offline", "error"]);
  const key = knownKeys.has(rawKey) ? rawKey : "error";
  const fallbackLabel = {
    idle: "Chat ready",
    ready: "Chat synced",
    syncing: "Syncing chat",
    auth: "Chat needs sign-in",
    "rate-limited": "Chat is slowing down",
    "server-error": "Chat server issue",
    offline: "Chat connection issue",
    error: "Chat could not sync",
  }[key] || "Chat could not sync";
  const fallbackDetail = {
    idle: "Open a conversation to sync.",
    ready: "Messages are up to date.",
    syncing: "Loading the latest messages.",
    auth: "Sign in again to keep messages synced.",
    "rate-limited": "Retrying automatically. You can also retry now.",
    "server-error": "Retrying automatically. You can also retry now.",
    offline: "Check the connection, then retry.",
    error: "Retry when the session is ready.",
  }[key] || "Retry when the session is ready.";

  return {
    key,
    label: String(status.label || fallbackLabel).trim().slice(0, 80) || fallbackLabel,
    detail: String(status.detail || status.reason || fallbackDetail).trim().slice(0, 180) || fallbackDetail,
    checkedAt: Number(checkedAtSource) || checkedAtSource || 0,
    retryable: Boolean(status.retryable),
  };
}

function shouldRenderDashboardChatApiStatus(status = {}) {
  return Boolean(status && !["idle", "ready", "syncing"].includes(status.key));
}

function getStableDashboardChatApiDisplayStatus(status = {}) {
  if (!status || typeof status !== "object") {
    return status;
  }
  if (status.key !== "syncing") {
    return status;
  }
  return {
    ...status,
    key: "ready",
    label: "Chat synced",
    detail: "Messages update quietly in the background.",
    checkedAt: 0,
  };
}

function renderDashboardChatApiStatusBanner(status = {}, activeThreadId = "", escapeHtml = defaultEscapeHtml) {
  if (!shouldRenderDashboardChatApiStatus(status)) {
    return "";
  }
  const retryMarkup = status.key === "syncing"
    ? ""
    : `<button type="button" data-dashboard-chat-retry-sync="${escapeHtml(activeThreadId || "team")}">Retry</button>`;
  return `
    <section class="dashboard-chat-sync-status is-${escapeHtml(status.key)}" data-dashboard-chat-sync-status role="status" aria-live="polite" aria-atomic="true">
      <span class="dashboard-chat-sync-status-dot" aria-hidden="true"></span>
      <span class="dashboard-chat-sync-status-copy">
        <strong>${escapeHtml(status.label)}</strong>
        <small>${escapeHtml(status.detail)}</small>
      </span>
      ${retryMarkup}
    </section>
  `;
}

function defaultRenderMessageText(message = {}, options = {}, escapeHtml = defaultEscapeHtml) {
  return renderDashboardChatTextPartWithSearchHighlight(message?.text, options.searchQuery, escapeHtml);
}

export function createDashboardChatWidgetRenderer(dependencies = {}) {
  const {
    teamThreadId = "team",
    messageLimit = 50,
    conversationMessageLimit = 500,
    maxMessageLength = 1600,
    groupNameMinLength = 2,
    priorityOptions = [],
    escapeHtml = defaultEscapeHtml,
    formatUserName = defaultFormatUserName,
    formatTime = () => "",
    normalizePriority = (value) => defaultNormalizePriority(value, priorityOptions),
    getPresenceSummary = () => ({ online: 0, away: 0, offline: 0 }),
    getPresenceStatus = () => "offline",
    getPresenceLabel = (status) => String(status || "Offline"),
    renderPresenceAvatar = () => `<span class="dashboard-chat-stack-avatar is-team">T</span>`,
    renderMessageStatus = () => "",
    renderMessageText = (message, _users, options = {}) => defaultRenderMessageText(message, options, escapeHtml),
    renderMessageReactions = () => "",
    renderMessageAttachments = () => "",
    getAttachmentPreviewTarget = () => ({ key: "", url: "" }),
    renderReplyReference = () => "",
    renderPinnedMessages = () => "",
    renderTypingIndicator = () => "",
    getPinnedMessagesForThread = () => [],
    getMessageById = (messageId, messages = []) => messages.find((message) => message.id === messageId) || null,
    canDeleteMessage = () => false,
    canPinMessage = () => false,
    canClearThread = (currentUser) => canDeleteMessage(null, currentUser),
  } = dependencies;
  const chatIntelligenceRenderer = createDashboardChatIntelligenceRenderer({
    teamThreadId,
    escapeHtml,
    formatUserName,
    formatTime,
    renderPresenceAvatar,
  });
  const chatActionPlanRenderer = createDashboardChatActionPlanRenderer({
    teamThreadId,
    escapeHtml,
    formatUserName,
    formatTime,
  });
  const {
    renderCoachWorkflowPanel,
    renderConversationIntelligenceRail,
    renderThreadIntelligencePanel,
    renderMessagePromoteActions,
  } = chatIntelligenceRenderer;
  const { renderThreadActionPlanPanel } = chatActionPlanRenderer;

  function renderMessagePriority(message, normalizedPriority = "") {
    const priority = normalizedPriority || normalizePriority(message?.priority);
    if (priority === "normal") {
      return "";
    }

    const option = priorityOptions.find((candidate) => candidate.key === priority);
    return `<span class="dashboard-chat-priority is-${escapeHtml(priority)}">${escapeHtml(option?.label || priority)}</span>`;
  }

  function getThreadPreview(thread, users, currentUser) {
    const lastMessage = getThreadLastMessage(thread);
    if (!lastMessage) {
      return thread?.isTeamThread ? "Open team room" : thread?.type === "announcement" ? "Broadcast staff updates" : "Start a conversation";
    }

    const isOwn = lastMessage.userId === currentUser?.id;
    const sender = users.find((user) => user.id === lastMessage.userId);
    const senderName = isOwn ? "You" : (sender || lastMessage.author ? formatUserName(sender || lastMessage.author) : "Staff");
    const normalizedText = String(lastMessage.text || "")
      .replace(/\s+/g, " ")
      .trim();
    const shortText = normalizedText.length > 42 ? `${normalizedText.slice(0, 39).trimEnd()}...` : normalizedText;
    const priority = normalizePriority(lastMessage.priority);
    const priorityOption = priorityOptions.find((option) => option.key === priority);
    const priorityPrefix = priority === "normal" ? "" : `${priorityOption?.label || priority}: `;
    const attachmentCount = getMessageAttachmentCount(lastMessage);
    const attachmentSuffix = attachmentCount
      ? ` · ${attachmentCount} attachment${attachmentCount === 1 ? "" : "s"}`
      : "";
    const previewText = shortText || (attachmentCount ? "Attachment" : "Message");

    return lastMessage.mentionedUserIds?.includes(currentUser?.id)
      ? `${priorityPrefix}Mentioned you: ${previewText}${attachmentSuffix}`
      : `${priorityPrefix}${senderName}: ${previewText}${attachmentSuffix}`;
  }

  function getThreadLastMessage(thread = {}) {
    return thread?.lastMessage || thread?.apiThread?.lastMessage || thread?.apiThread?.last_message || null;
  }

  function getThreadPreviewFallbackMessages(thread = null, activeThreadId = teamThreadId, users = [], currentUser = null) {
    if (!thread?.threadId) {
      return [];
    }

    const lastMessage = getThreadLastMessage(thread);
    const previewText = String(thread.lastMessagePreview || thread.apiThread?.lastMessagePreview || thread.apiThread?.last_message_preview || "").trim();
    const lastMessageText = String(lastMessage?.text ?? lastMessage?.body ?? "").trim();
    const fallbackText = lastMessageText || previewText.replace(/^you:\s*/i, "").trim();
    if (!fallbackText) {
      return [];
    }

    const currentUserId = String(currentUser?.id || "").trim();
    const senderId = String(
      lastMessage?.userId ||
        lastMessage?.author_id ||
        lastMessage?.authorId ||
        lastMessage?.author?.id ||
        (/^you:\s*/i.test(previewText) ? currentUserId : "")
    ).trim();
    const fallbackUserId = senderId || users.find((user) => user?.id)?.id || "chat-preview";
    const createdAt = String(lastMessage?.createdAt || lastMessage?.created_at || thread.lastMessageAt || thread.apiThread?.lastMessageAt || thread.apiThread?.last_message_at || "").trim();
    const messageId = String(lastMessage?.id || lastMessage?.messageId || thread.lastMessageId || thread.apiThread?.lastMessageId || thread.apiThread?.last_message_id || "").trim();

    return [{
      ...lastMessage,
      id: messageId || `thread-preview-${thread.threadId}`,
      threadId: activeThreadId,
      text: fallbackText,
      userId: fallbackUserId,
      createdAt,
      status: "preview",
      metadata: {
        ...(lastMessage?.metadata || {}),
        previewOnly: true,
      },
      readBy: Array.isArray(lastMessage?.readBy) ? lastMessage.readBy : [],
      mentionedUserIds: Array.isArray(lastMessage?.mentionedUserIds) ? lastMessage.mentionedUserIds : [],
      reactions: lastMessage?.reactions || {},
      attachments: Array.isArray(lastMessage?.attachments) ? lastMessage.attachments : [],
    }];
  }

  function getMessageAttachmentCount(message = {}) {
    return Array.isArray(message?.attachments) ? message.attachments.length : 0;
  }

  function getThreadAttachmentCount(thread = {}) {
    return getMessageAttachmentCount(thread.lastMessage || thread.apiThread?.lastMessage || thread.apiThread?.last_message || null);
  }

  function getThreadKindLabel(thread = {}) {
    if (thread.isTeamThread) {
      return "Team";
    }
    if (thread.participant) {
      return "Direct";
    }
    return {
      group: "Staff",
      medical: "Medical",
      matchday: "Matchday",
      training: "Training",
      announcement: "Announcements",
    }[thread.type] || "Group";
  }

  function getLatestThread(threads = []) {
    return [...threads].sort((first, second) => {
      return parseThreadActivityTime(second) - parseThreadActivityTime(first);
    })[0] ?? null;
  }

  function hasThreadConversationActivity(thread = {}) {
    return Boolean(
      Number(thread.messageCount || 0) > 0 ||
        getThreadLastMessage(thread) ||
        thread.apiThread?.lastMessageAt ||
        thread.apiThread?.last_message_at
    );
  }

  function isDirectConversation(thread) {
    const threadId = String(thread?.threadId || thread?.legacyThreadId || thread?.metadata?.legacyThreadId || "").trim().toLowerCase();
    const type = String(thread?.type || thread?.threadType || "").trim().toLowerCase();
    return type === "dm" || threadId.startsWith("dm:");
  }

  function shouldShowThreadInInbox(thread = {}) {
    if (!thread?.threadId) {
      return false;
    }
    return Boolean(
      thread.isTeamThread ||
        thread.threadId === teamThreadId ||
        Number(thread.unreadCount || 0) > 0 ||
        Number(thread.mentionCount || 0) > 0 ||
        hasThreadConversationActivity(thread)
    );
  }

  function getThreadStatus(thread, users = []) {
    if (thread?.isTeamThread) {
      const summary = getPresenceSummary(users);
      if (summary.online || summary.away) {
        return `${summary.online} online${summary.away ? ` \u00b7 ${summary.away} passive` : ""}`;
      }
      return `${users.length} staff`;
    }

    if (!thread?.participant) {
      return {
        group: "staff group",
        medical: "medical staff",
        matchday: "matchday",
        training: "training",
        announcement: "announcements",
      }[thread?.type] || "staff thread";
    }

    return getPresenceLabel(getPresenceStatus(thread?.participant?.id));
  }

  function getNormalizedThreadFilter(value = "") {
    const filter = String(value || "all").trim().toLowerCase();
    return ["all", "unread", "mentions", "pinned"].includes(filter) ? filter : "all";
  }

  function doesThreadMatchFilter(thread = {}, filter = "all") {
    const normalizedFilter = getNormalizedThreadFilter(filter);
    if (normalizedFilter === "unread") {
      return Number(thread.unreadCount || 0) > 0;
    }
    if (normalizedFilter === "mentions") {
      return Number(thread.mentionCount || 0) > 0;
    }
    if (normalizedFilter === "pinned") {
      return Boolean(thread.settings?.pinned);
    }
    return true;
  }

  function getThreadFilterCounts(threads = []) {
    return {
      all: threads.length,
      unread: threads.filter((thread) => doesThreadMatchFilter(thread, "unread")).length,
      mentions: threads.filter((thread) => doesThreadMatchFilter(thread, "mentions")).length,
      pinned: threads.filter((thread) => doesThreadMatchFilter(thread, "pinned")).length,
    };
  }

  function getChatSyncTrustLabel(status = {}) {
    if (status.key === "ready" || status.key === "syncing") {
      return "Synced";
    }
    if (status.key === "idle") {
      return "Sync pending";
    }
    return status.retryable ? "Retry sync" : status.label || "Sync needs attention";
  }

  function getMessageReadByCount(message = {}, currentUser = {}) {
    const currentUserId = String(currentUser?.id || "").trim();
    const messageUserId = String(message?.userId || "").trim();
    const delivery = message?.delivery && typeof message.delivery === "object" && !Array.isArray(message.delivery) ? message.delivery : {};
    const deliveryReadBy = Array.isArray(delivery.readBy) ? delivery.readBy : [];
    return new Set(
      [...(Array.isArray(message?.readBy) ? message.readBy : []), ...deliveryReadBy]
        .map((userId) => String(userId || "").trim())
        .filter((userId) => userId && userId !== currentUserId && userId !== messageUserId)
    ).size;
  }

  function getOwnDeliveryMessages(messages = [], currentUser = {}) {
    const currentUserId = String(currentUser?.id || "").trim();
    return (Array.isArray(messages) ? messages : []).filter((message) => {
      const status = String(message?.status || "").trim().toLowerCase();
      return (
        currentUserId &&
        String(message?.userId || "").trim() === currentUserId &&
        status !== "deleted" &&
        status !== "preview" &&
        !message?.isDeleted
      );
    });
  }

  function getConversationDeliveryState(messages = [], currentUser = {}) {
    const ownMessages = getOwnDeliveryMessages(messages, currentUser);
    const failedMessages = ownMessages.filter((message) => String(message?.status || "").trim().toLowerCase() === "failed");
    const pendingMessages = ownMessages.filter((message) => String(message?.status || "").trim().toLowerCase() === "pending");
    if (failedMessages.length) {
      const latestFailedMessage = failedMessages.at(-1);
      return {
        key: "failed",
        label: `${failedMessages.length} not sent`,
        detail: failedMessages.length === 1 ? "Retry the failed message." : "Retry the latest failed message.",
        retryMessageId: latestFailedMessage?.id || "",
      };
    }
    if (pendingMessages.length) {
      return {
        key: "pending",
        label: `${pendingMessages.length} sending`,
        detail: "Waiting for server confirmation.",
        retryMessageId: "",
      };
    }
    const latestOwnMessage = ownMessages.at(-1);
    const readCount = getMessageReadByCount(latestOwnMessage, currentUser);
    if (readCount) {
      return {
        key: "read",
        label: `Read by ${readCount}`,
        detail: readCount === 1 ? "Latest message has been read." : "Latest message has been read by teammates.",
        retryMessageId: "",
      };
    }
    const latestOwnStatus = String(latestOwnMessage?.status || "").trim().toLowerCase();
    if (latestOwnStatus === "read") {
      return { key: "read", label: "Read", detail: "Latest message has been read.", retryMessageId: "" };
    }
    const latestOwnDeliveryStatus = String(latestOwnMessage?.delivery?.status || "").trim().toLowerCase();
    if (latestOwnDeliveryStatus === "read") {
      return { key: "read", label: "Read", detail: "Latest message has been read.", retryMessageId: "" };
    }
    if (latestOwnDeliveryStatus === "delivered" || latestOwnStatus === "delivered") {
      return { key: "delivered", label: "Delivered", detail: "Latest message reached the conversation.", retryMessageId: "" };
    }
    return latestOwnMessage
      ? { key: "sent", label: "Sent", detail: "Latest message is safely stored.", retryMessageId: "" }
      : { key: "ready", label: "Ready to send", detail: "No outgoing messages yet.", retryMessageId: "" };
  }

  function renderConversationTrustStrip({ status = {}, activeThread = null, messages = [], currentUser = {}, users = [] } = {}) {
    const syncLabel = getChatSyncTrustLabel(status);
    const deliveryState = getConversationDeliveryState(messages, currentUser);
    const shouldRenderSync = shouldRenderDashboardChatApiStatus(status);
    const shouldRenderDelivery = deliveryState.key === "failed" || deliveryState.key === "pending";
    if (!shouldRenderSync && !shouldRenderDelivery) {
      return "";
    }
    const deliveryAriaLabel = `${deliveryState.label}. ${deliveryState.detail}`;
    const deliveryRetryMarkup = deliveryState.retryMessageId
      ? `<button type="button" data-dashboard-retry-message="${escapeHtml(deliveryState.retryMessageId)}" data-dashboard-chat-delivery-retry="${escapeHtml(deliveryState.retryMessageId)}">Retry</button>`
      : "";
    const messageCount = Number(activeThread?.messageCount || messages.length || 0) || 0;
    const contextLabel = activeThread
      ? `${messageCount} message${messageCount === 1 ? "" : "s"} - ${getThreadStatus(activeThread, users)}`
      : "No active conversation";
    return `
      <section class="dashboard-chat-sync-status dashboard-chat-trust-strip is-${escapeHtml(status.key || "idle")}" data-dashboard-chat-trust role="status" aria-live="polite" aria-atomic="true">
        <span class="dashboard-chat-sync-status-dot" aria-hidden="true"></span>
        <span class="dashboard-chat-sync-status-copy">
          <strong data-dashboard-chat-trust-sync>${escapeHtml(syncLabel)}</strong>
          <small data-dashboard-chat-trust-context>${escapeHtml(contextLabel)}</small>
        </span>
        ${
          shouldRenderDelivery
            ? `<span class="dashboard-chat-delivery-pill is-${escapeHtml(deliveryState.key)}" data-dashboard-chat-delivery-state="${escapeHtml(deliveryState.key)}" aria-label="${escapeHtml(deliveryAriaLabel)}">
                <strong data-dashboard-chat-trust-delivery>${escapeHtml(deliveryState.label)}</strong>
                <small data-dashboard-chat-trust-delivery-detail>${escapeHtml(deliveryState.detail)}</small>
                ${deliveryRetryMarkup}
              </span>`
            : ""
        }
      </section>
    `;
  }

  function renderThreadFilters(activeFilter = "all", threads = []) {
    const normalizedFilter = getNormalizedThreadFilter(activeFilter);
    const counts = getThreadFilterCounts(threads);
    const primaryFilters = [
      { key: "all", label: "All" },
      { key: "unread", label: "Unread" },
    ];
    const secondaryFilters = [
      { key: "mentions", label: "Mentions" },
      { key: "pinned", label: "Pinned" },
    ];

    const renderFilterButton = (filter, className = "") => {
      const isActive = filter.key === normalizedFilter;
      const count = counts[filter.key] || 0;
      return `
        <button
          type="button"
          class="${[className, isActive ? "is-active" : ""].filter(Boolean).join(" ")}"
          data-dashboard-chat-thread-filter="${escapeHtml(filter.key)}"
          aria-pressed="${isActive}"
        >
          <span>${escapeHtml(filter.label)}</span>
          ${count ? `<small>${escapeHtml(String(count))}</small>` : ""}
        </button>
      `;
    };

    return `
      <div class="dashboard-chat-thread-filters" role="toolbar" aria-label="Filter chat conversations" data-dashboard-chat-thread-filters>
        ${primaryFilters.map((filter) => renderFilterButton(filter)).join("")}
        <details class="dashboard-chat-thread-filter-more">
          <summary aria-label="More conversation filters" title="More filters">&#9776;</summary>
          <div role="menu" aria-label="More conversation filters">
            ${secondaryFilters.map((filter) => renderFilterButton(filter, "is-secondary-filter")).join("")}
          </div>
        </details>
      </div>
    `;
  }

  function renderThreadFilterEmpty(activeFilter = "all") {
    const labels = {
      unread: "No unread conversations",
      mentions: "No mentions right now",
      pinned: "No pinned conversations",
      all: "No relevant conversations yet",
    };
    const detail = {
      unread: "Everything is caught up.",
      mentions: "No one needs your attention.",
      pinned: "Pin key rooms from conversation details.",
      all: "Team rooms, active chats and unread conversations will appear here.",
    };
    const filter = getNormalizedThreadFilter(activeFilter);
    return `
      <div class="dashboard-chat-thread-empty" role="status">
        <strong>${escapeHtml(labels[filter] || labels.all)}</strong>
        <small>${escapeHtml(detail[filter] || detail.all)}</small>
      </div>
    `;
  }

  function renderAvatarStack(users = [], className = "dashboard-chat-avatar-stack") {
    const visibleUsers = users.filter(Boolean).slice(0, 3);
    if (!visibleUsers.length) {
      return `
      <span class="${className}" aria-hidden="true">
        <span class="dashboard-chat-stack-avatar is-team">T</span>
      </span>
    `;
    }

    return `
    <span class="${className}" aria-hidden="true">
      ${visibleUsers.map((user) => renderPresenceAvatar(user, "dashboard-chat-stack-avatar")).join("")}
    </span>
  `;
  }

  function getThreadAvatarLabel(thread = null) {
    const threadSettings = thread?.settings || {};
    const configuredLabel = String(threadSettings.avatarLabel || "").trim();
    if (configuredLabel) {
      return configuredLabel.slice(0, 2).toUpperCase();
    }
    const words = String(thread?.label || "Chat")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const initials = words.slice(0, 2).map((word) => word[0]).join("");
    return (initials || "C").slice(0, 2).toUpperCase();
  }

  function renderThreadAvatarStack(thread = null, users = []) {
    if (thread?.type === "dm" && users[0]) {
      return `
        <span class="dashboard-chat-avatar-stack" aria-hidden="true">
          ${renderPresenceAvatar(users[0], "dashboard-chat-stack-avatar")}
        </span>
      `;
    }
    const threadSettings = thread?.settings || {};
    const avatarUrl = threadSettings.avatarUrl || thread?.avatarUrl || "";
    const avatarLabel = getThreadAvatarLabel(thread);
    return `
      <span class="dashboard-chat-avatar-stack" aria-hidden="true">
        ${
          avatarUrl
            ? `<span class="dashboard-chat-stack-avatar is-team has-photo"><img src="${escapeHtml(avatarUrl)}" alt=""></span>`
            : `<span class="dashboard-chat-stack-avatar is-team">${escapeHtml(avatarLabel)}</span>`
        }
      </span>
    `;
  }

  function renderMessageLinkPreview(message = {}) {
    const match = String(message.text || "").match(/https?:\/\/[^\s<>"']+/i);
    if (!match?.[0]) {
      return "";
    }
    try {
      const parsed = new URL(match[0]);
      if (!/^https?:$/.test(parsed.protocol)) {
        return "";
      }
      const pathLabel = `${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}`.slice(0, 72);
      return `
        <a class="dashboard-chat-link-preview" href="${escapeHtml(parsed.href)}" target="_blank" rel="noopener noreferrer">
          <span aria-hidden="true">&#8599;</span>
          <small><strong>${escapeHtml(parsed.hostname.replace(/^www\./i, ""))}</strong>${pathLabel ? `<em>${escapeHtml(pathLabel)}</em>` : ""}</small>
        </a>
      `;
    } catch {
      return "";
    }
  }

  function renderMessage(message, users, currentUser, options = {}) {
    const isOwn = message.userId === currentUser?.id;
    const isPreviewOnly = Boolean(message.previewOnly || message.metadata?.previewOnly || message.status === "preview");
    const isMentioned = !isOwn && message.mentionedUserIds.includes(currentUser?.id);
    const isGroupedWithPrevious = Boolean(options.groupedWithPrevious);
    const isGroupedWithNext = Boolean(options.groupedWithNext);
    const searchQuery = String(options.searchQuery || "").trim();
    const isTextSearchMatch = Boolean(searchQuery && String(message.text || "").toLowerCase().includes(searchQuery.toLowerCase()));
    const isActiveSearchMatch = Boolean(searchQuery && options.activeSearchMatchId && String(message.id) === String(options.activeSearchMatchId));
    const isSearchMatch = Boolean(isTextSearchMatch || isActiveSearchMatch);
    const isFirstUnread = Boolean(options.isFirstUnread);
    const messageStatus = String(message.status || "sent").trim().toLowerCase().replace(/[^a-z-]/g, "");
    const normalizedPriority = normalizePriority(message?.priority);
    const user = users.find((candidate) => candidate.id === message.userId) ?? message.author ?? null;
    const userName = user ? formatUserName(user) : "Unknown";
    const avatarMarkup = user
      ? renderPresenceAvatar(user, "dashboard-chat-avatar")
      : `<span class="dashboard-chat-avatar" aria-hidden="true">?</span>`;
    const messageStatusMarkup = isOwn && !isGroupedWithNext && !isPreviewOnly ? renderMessageStatus(message, users, currentUser) : "";
    const canDeleteChat = !isPreviewOnly && canDeleteMessage(message, currentUser);
    const canDeleteForMe = !isPreviewOnly && messageStatus !== "pending" && messageStatus !== "failed" && messageStatus !== "deleted";
    const canEditChat = !isPreviewOnly && isOwn && canDeleteForMe;
    const canForwardChat = !isPreviewOnly && canDeleteForMe && Boolean(String(message.text || "").trim());
    const canPinChat = !isPreviewOnly && canPinMessage(currentUser);
    const canRetryMessage = isOwn && messageStatus === "failed";
    const pinLabel = message.pinnedAt ? "Unpin" : "Pin";
    const replyMessage = message.replyToId ? getMessageById(message.replyToId) : null;
    const replyMarkup = replyMessage ? renderReplyReference(replyMessage, users, { compact: true }) : "";
    const priorityMarkup = "";
    const reactionMarkup = isPreviewOnly ? "" : renderMessageReactions(message, currentUser);
    const workflowBadgeMarkup = "";
    const promoteActionMarkup = isPreviewOnly ? "" : renderMessagePromoteActions(message);
    const hasAttachments = Array.isArray(message.attachments) && message.attachments.length > 0;
    const cardStateClasses = [
      normalizedPriority && normalizedPriority !== "normal" ? ` is-priority-${escapeHtml(normalizedPriority)}` : "",
      replyMarkup ? " has-reply" : "",
      hasAttachments ? " has-evidence" : "",
      reactionMarkup ? " has-reactions" : "",
    ].join("");
    const fullTimeLabel = formatTime(message.createdAt);
    const bubbleTimeLabel = getMessageBubbleTimeLabel(message.createdAt, fullTimeLabel);
    const metaMarkup = isGroupedWithPrevious
      ? ""
      : `
      <div class="dashboard-chat-meta">
        ${avatarMarkup}
        <span class="dashboard-chat-author">
          <strong>${escapeHtml(userName)}</strong>
        </span>
      </div>
    `;
    const editedMarkup = message.editedAt ? `<span class="dashboard-chat-edited-label">edited</span>` : "";
    const forwardedMarkup = message.forwardedFromMessageId || message.metadata?.forwardedFromMessageId
      ? `<span class="dashboard-chat-forwarded-label" aria-label="Forwarded message">Forwarded</span>`
      : "";
    const bubbleFooterMarkup = bubbleTimeLabel || editedMarkup
      ? `
        <div class="dashboard-chat-bubble-footer">
          ${bubbleTimeLabel ? `<time class="dashboard-chat-bubble-time" datetime="${escapeHtml(message.createdAt || "")}" title="${escapeHtml(fullTimeLabel || bubbleTimeLabel)}">${escapeHtml(bubbleTimeLabel)}</time>` : ""}
          ${editedMarkup}
        </div>
      `
      : "";
    const messageStatusFooterMarkup = messageStatusMarkup
      ? `<div class="dashboard-chat-message-status">${messageStatusMarkup}</div>`
      : "";
    return `
    <article class="dashboard-chat-message${isOwn ? " is-own" : ""}${isPreviewOnly ? " is-preview" : ""}${isMentioned ? " is-mentioned" : ""}${isSearchMatch ? " is-search-match" : ""}${isActiveSearchMatch ? " is-active-search-match" : ""}${isFirstUnread ? " is-first-unread" : ""}${message.pinnedAt ? " is-pinned" : ""}${isGroupedWithPrevious ? " is-grouped-with-previous" : ""}${isGroupedWithNext ? " is-grouped-with-next" : ""}${messageStatus ? ` is-${escapeHtml(messageStatus)} is-status-${escapeHtml(messageStatus)}` : ""}${cardStateClasses}" data-dashboard-chat-message-id="${escapeHtml(message.id)}" data-dashboard-chat-message-card${isActiveSearchMatch ? ' data-dashboard-chat-search-active="true"' : ""}${isFirstUnread ? ' data-dashboard-chat-first-unread-message="true"' : ""} aria-label="${escapeHtml(`${userName}${fullTimeLabel ? `, ${fullTimeLabel}` : ""}`)}">
      ${metaMarkup}
      <div class="dashboard-chat-bubble">
        <div class="dashboard-chat-message-content">
        ${isPreviewOnly ? "" : `<details class="dashboard-chat-message-menu">
          <summary aria-label="Open message actions">
            <span aria-hidden="true">&#8964;</span>
          </summary>
          <div class="dashboard-chat-message-menu-panel" role="menu">
            <button type="button" class="dashboard-chat-menu-action" data-dashboard-reply-message="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#8617;</span><span>Reply</span></button>
            ${
              canEditChat
                ? `<button type="button" class="dashboard-chat-menu-action" data-dashboard-edit-message="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#9998;</span><span>Edit</span></button>`
                : ""
            }
            ${
              canRetryMessage
                ? `<button type="button" class="dashboard-chat-menu-action is-primary" data-dashboard-retry-message="${escapeHtml(message.id)}" data-dashboard-chat-message-retry="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#8635;</span><span>Retry send</span></button>`
                : ""
            }
            <button type="button" class="dashboard-chat-menu-action" data-dashboard-copy-message="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#10697;</span><span>Copy</span></button>
            ${
              canForwardChat
                ? `<button type="button" class="dashboard-chat-menu-action" data-dashboard-forward-message="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#10148;</span><span>Forward</span></button>`
                : ""
            }
            ${promoteActionMarkup}
            ${
              reactionMarkup
                ? `<div class="dashboard-chat-menu-reaction-group" role="group" aria-label="React to message"><strong>React</strong>${reactionMarkup}</div>`
                : ""
            }
            ${
              canPinChat
                ? `<button type="button" class="dashboard-chat-menu-action" data-dashboard-toggle-pin-message="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#9733;</span><span>${escapeHtml(pinLabel)}</span></button>`
                : ""
            }
            ${
              canDeleteForMe
                ? `<button type="button" class="dashboard-chat-menu-action" data-dashboard-delete-message-for-me="${escapeHtml(message.id)}" aria-label="Delete message for me" role="menuitem"><span aria-hidden="true">&#128465;</span><span>Delete for me</span></button>`
                : ""
            }
            ${
              canDeleteChat
                ? `<button type="button" class="dashboard-chat-menu-action is-danger" data-dashboard-delete-message-for-everyone="${escapeHtml(message.id)}" data-dashboard-remove-message="${escapeHtml(message.id)}" aria-label="Delete message from ${escapeHtml(userName)} for everyone" role="menuitem"><span aria-hidden="true">&#128465;</span><span>Delete for everyone</span></button>`
                : ""
            }
          </div>
        </details>`}
        ${priorityMarkup}
        ${workflowBadgeMarkup}
        ${replyMarkup}
        ${forwardedMarkup}
        <p>${renderMessageText(message, users, { searchQuery })}</p>
        ${renderMessageLinkPreview(message)}
        ${renderMessageAttachments(message, users)}
        ${bubbleFooterMarkup || messageStatusFooterMarkup ? `<div class="dashboard-chat-message-footer">${bubbleFooterMarkup}${messageStatusFooterMarkup}</div>` : ""}
        </div>
      </div>
    </article>
  `;
  }

  function renderMessagesWithDateSeparators(messages, users, currentUser, options = {}) {
    let previousKey = "";
    let previousMessage = null;
    return messages
      .map((message, index, source) => {
        const currentKey = dateSeparatorKey(message.createdAt);
        const nextMessage = source[index + 1] || null;
        const nextKey = nextMessage ? dateSeparatorKey(nextMessage.createdAt) : "";
        const hasSeparator = Boolean(currentKey && currentKey !== previousKey);
        const separator = hasSeparator
          ? `<div class="dashboard-chat-date-separator"><span>${escapeHtml(formatDateSeparator(message.createdAt))}</span></div>`
          : "";
        const isFirstUnread = Boolean(options.firstUnreadMessageId && String(message.id) === String(options.firstUnreadMessageId));
        const unreadSeparator = isFirstUnread
          ? `<div class="dashboard-chat-unread-separator" data-dashboard-chat-first-unread data-dashboard-chat-first-unread-message-id="${escapeHtml(message.id)}" role="status" aria-live="polite"><span>Unread messages</span></div>`
          : "";
        const groupedWithPrevious = !hasSeparator && shouldGroupWithPreviousMessage(message, previousMessage, currentKey, previousKey, currentUser);
        const groupedWithNext = shouldGroupWithPreviousMessage(nextMessage, message, nextKey, currentKey, currentUser);
        previousKey = currentKey || previousKey;
        previousMessage = message;
        return `${separator}${unreadSeparator}${renderMessage(message, users, currentUser, { groupedWithPrevious, groupedWithNext, searchQuery: options.searchQuery, activeSearchMatchId: options.activeSearchMatchId, isFirstUnread })}`;
      })
      .join("");
  }

  function renderThreadItem(thread, currentUser, users, isSelected, isUnread) {
    const threadLabel = thread.isTeamThread ? thread.label || "Team Room" : thread.label;
    const preview = getThreadPreview(thread, users, currentUser);
    const threadStatus = getThreadStatus(thread, users);
    const threadKindLabel = getThreadKindLabel(thread);
    const threadSettings = thread.settings || {};
    const attachmentCount = getThreadAttachmentCount(thread);
    const unreadCount = Number(isUnread || 0) || 0;
    const unreadLabel = unreadCount > 99 ? "99+" : String(unreadCount);
    const signalMarkup = [
      attachmentCount
        ? `<span class="dashboard-chat-thread-signal is-attachment" title="${escapeHtml(`${attachmentCount} attachment${attachmentCount === 1 ? "" : "s"}`)}" aria-label="${escapeHtml(`${attachmentCount} attachment${attachmentCount === 1 ? "" : "s"}`)}">&#128206;</span>`
        : "",
      threadSettings.pinned ? `<span class="dashboard-chat-thread-signal is-pinned" title="Pinned conversation" aria-label="Pinned conversation">&#9733;</span>` : "",
      threadSettings.muted ? `<span class="dashboard-chat-thread-signal is-muted" title="Muted conversation" aria-label="Muted conversation">&#128263;</span>` : "",
      thread.mentionCount ? `<span class="dashboard-chat-thread-mention-badge" aria-label="Mentioned">@</span>` : "",
      unreadCount ? `<span class="dashboard-chat-thread-unread" aria-label="${escapeHtml(`${unreadLabel} unread message${unreadCount === 1 ? "" : "s"}`)}">${escapeHtml(unreadLabel)}</span>` : "",
    ].filter(Boolean).join("");
    const avatarLabel = threadSettings.avatarLabel || (thread.isTeamThread ? "T" : (threadLabel[0] || "C"));
    const avatarUrl = threadSettings.avatarUrl || thread.avatarUrl || "";
    const avatarMarkup = thread.participant
      ? renderPresenceAvatar(thread.participant, "dashboard-chat-thread-avatar")
      : avatarUrl
        ? `<span class="dashboard-chat-thread-avatar is-team has-photo" aria-hidden="true"><img src="${escapeHtml(avatarUrl)}" alt=""></span>`
        : `<span class="dashboard-chat-thread-avatar is-team" aria-hidden="true">${escapeHtml(avatarLabel)}</span>`;
    const threadTimeSource = thread.lastActivityAt || thread.lastMessage?.createdAt || thread.apiThread?.lastMessageAt || thread.apiThread?.last_message_at || "";
    const threadFullTime = threadTimeSource ? formatTime(threadTimeSource) : "";
    const threadTime = escapeHtml(getThreadTimeLabel(threadTimeSource, threadFullTime));
    const searchText = `${threadLabel} ${preview} ${threadStatus} ${threadKindLabel}`.toLowerCase();

    return `
    <button
      type="button"
      class="dashboard-chat-thread-item${isSelected ? " is-active" : ""}${unreadCount ? " is-unread" : ""}${thread.mentionCount ? " is-mentioned" : ""}${attachmentCount ? " has-attachment" : ""}${threadSettings.pinned ? " is-thread-pinned" : ""}${threadSettings.muted ? " is-thread-muted" : ""}"
      data-dashboard-chat-thread="${escapeHtml(thread.threadId)}"
      data-dashboard-chat-search="${escapeHtml(searchText)}"
      title="${escapeHtml(`${threadLabel} - ${preview}`)}"
      aria-label="${escapeHtml(`${threadLabel}. ${preview}. ${unreadCount ? `${unreadLabel} unread.` : "No unread messages."}`)}"
      aria-current="${isSelected}"
    >
      ${avatarMarkup}
      <span class="dashboard-chat-thread-copy">
        <span class="dashboard-chat-thread-row">
          <strong>${escapeHtml(threadLabel)}</strong>
        </span>
        <span class="dashboard-chat-thread-preview-line">
          <small class="dashboard-chat-thread-preview">${escapeHtml(preview)}</small>
          <time class="dashboard-chat-thread-time${threadTime ? "" : " is-empty"}" datetime="${escapeHtml(threadTimeSource)}" title="${escapeHtml(threadFullTime)}">${threadTime}</time>
        </span>
      </span>
      <span class="dashboard-chat-thread-signals">${signalMarkup}</span>
    </button>
  `;
  }

  function renderConfirmDialog(confirmAction) {
    if (!confirmAction) {
      return "";
    }

    return `
    <div class="dashboard-chat-confirm-backdrop" data-dashboard-chat-confirm-backdrop>
      <section class="dashboard-chat-confirm-card" role="dialog" aria-modal="true" aria-labelledby="dashboardChatConfirmTitle" aria-describedby="dashboardChatConfirmMessage">
        <span class="dashboard-chat-confirm-kicker">Chat safety</span>
        <h3 id="dashboardChatConfirmTitle">${escapeHtml(confirmAction.title)}</h3>
        <p id="dashboardChatConfirmMessage">${escapeHtml(confirmAction.message)}</p>
        <div class="dashboard-chat-confirm-actions">
          <button type="button" class="dashboard-chat-confirm-secondary" data-dashboard-chat-confirm-cancel>Cancel</button>
          <button type="button" class="dashboard-chat-confirm-danger" data-dashboard-chat-confirm-apply>${escapeHtml(confirmAction.confirmLabel)}</button>
        </div>
      </section>
    </div>
  `;
  }

  function renderThreadSettingsDialog(dialog = null, threads = [], users = [], currentUser = null) {
    if (!dialog) {
      return "";
    }

    const type = String(dialog.type || "").trim().toLowerCase();
    const threadId = String(dialog.threadId || teamThreadId).trim() || teamThreadId;
    const activeThread = threads.find((thread) => thread.threadId === threadId) || threads[0] || null;
    const activeThreadLabel = activeThread?.label || "Conversation";
    const settings = activeThread?.settings || {};
    const dialogTitle = type === "avatar" ? "Conversation image" : type === "participants" ? "People" : "Conversation name";
    const dialogDescription = type === "participants"
      ? activeThreadLabel
      : `${activeThreadLabel} settings`;
    const selectedParticipantIds = new Set(
      getThreadDetailParticipants(activeThread, users)
        .map((participant) => String(participant.id || participant.userId || "").trim())
        .filter(Boolean)
    );
    const participantRows = users
      .filter((user) => user?.id && user.id !== currentUser?.id)
      .map((user) => {
        const userName = formatUserName(user);
        const userMeta = user.role || user.teamRole || user.email || "Staff";
        const checked = selectedParticipantIds.has(user.id);
        const search = `${userName} ${userMeta} ${user.email || ""} ${user.username || ""}`.toLowerCase();
        return `
          <label class="dashboard-chat-settings-person" data-dashboard-chat-participant-row data-dashboard-chat-participant-search="${escapeHtml(search)}">
            <input type="checkbox" name="participantIds" value="${escapeHtml(user.id)}" ${checked ? "checked" : ""}>
            ${renderPresenceAvatar(user, "dashboard-chat-settings-avatar")}
            <span>
              <strong>${escapeHtml(userName)}</strong>
              <small>${escapeHtml(userMeta)}</small>
            </span>
          </label>
        `;
      })
      .join("");

    const formMarkup = type === "participants"
      ? `
        <form class="dashboard-chat-settings-form is-participants" data-dashboard-chat-participants-form data-dashboard-chat-thread="${escapeHtml(threadId)}">
          <label class="dashboard-chat-settings-field">
            <span>Find staff</span>
            <input type="search" data-dashboard-chat-participant-filter autocomplete="off" placeholder="Search people">
          </label>
          <div class="dashboard-chat-settings-people" role="group" aria-label="Conversation participants">
            ${participantRows || `<em>No staff available.</em>`}
          </div>
          <footer>
            <button type="button" class="dashboard-chat-settings-secondary" data-dashboard-chat-settings-close>Cancel</button>
            <button type="submit" class="dashboard-chat-settings-primary" data-dashboard-chat-participants-save>Save people</button>
          </footer>
        </form>
      `
      : `
        <form class="dashboard-chat-settings-form" data-dashboard-chat-settings-form data-dashboard-chat-settings-type="${escapeHtml(type === "avatar" ? "avatar" : "rename")}" data-dashboard-chat-thread="${escapeHtml(threadId)}">
          <label class="dashboard-chat-settings-field">
            <span>${escapeHtml(type === "avatar" ? "Image URL or initials" : "Display name")}</span>
            <input
              name="value"
              type="text"
              maxlength="${type === "avatar" ? "800" : "80"}"
              value="${escapeHtml(type === "avatar" ? settings.avatarUrl || settings.avatarLabel || "" : settings.customTitle || activeThreadLabel)}"
              autocomplete="off"
              spellcheck="${type === "avatar" ? "false" : "true"}"
              data-dashboard-chat-settings-input
            >
          </label>
          <footer>
            <button type="button" class="dashboard-chat-settings-secondary" data-dashboard-chat-settings-close>Cancel</button>
            <button type="submit" class="dashboard-chat-settings-primary" data-dashboard-chat-settings-save>Save</button>
          </footer>
        </form>
      `;

    return `
      <div class="dashboard-chat-settings-overlay" data-dashboard-chat-settings-backdrop>
        <section class="dashboard-chat-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="dashboardChatSettingsTitle" aria-describedby="dashboardChatSettingsDescription">
          <header>
            <span>
              <strong id="dashboardChatSettingsTitle">${escapeHtml(dialogTitle)}</strong>
              <small id="dashboardChatSettingsDescription">${escapeHtml(dialogDescription)}</small>
            </span>
            <button type="button" data-dashboard-chat-settings-close aria-label="Close conversation settings">&times;</button>
          </header>
          ${formMarkup}
        </section>
      </div>
    `;
  }

  function getThreadDetailParticipants(thread, users = []) {
    if (!thread) {
      return [];
    }
    if (Array.isArray(thread.participants) && thread.participants.length) {
      return thread.participants;
    }
    if (thread.isTeamThread || !thread.participant) {
      return users;
    }
    return [thread.participant].filter(Boolean);
  }

  function getDirectThreadForUser(user = {}, threads = [], currentUser = null) {
    const targetKeys = new Set(
      [user.id, user.userId, user.email, user.username]
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean)
    );
    const currentKeys = new Set(
      [currentUser?.id, currentUser?.userId, currentUser?.email, currentUser?.username]
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean)
    );
    if (!targetKeys.size || !currentKeys.size) {
      return null;
    }

    return threads.find((thread) => {
      const hasPersistedConversation = Boolean(
        thread?.apiThread ||
          thread?.createdAt ||
          thread?.created_at ||
          thread?.lastActivityAt ||
          thread?.lastMessage ||
          Number(thread?.messageCount || 0) > 0
      );
      if (!isDirectConversation(thread) || thread?.isTeamThread || !hasPersistedConversation) {
        return false;
      }

      const participants = Array.isArray(thread.participants) && thread.participants.length
        ? thread.participants
        : [thread.participant].filter(Boolean);
      const participantKeys = participants.map((participant) =>
        [participant?.id, participant?.userId, participant?.email, participant?.username]
          .map((value) => String(value || "").trim().toLowerCase())
          .filter(Boolean)
      );
      const hasTarget = participantKeys.some((keys) => keys.some((key) => targetKeys.has(key)));
      const hasCurrent = participantKeys.some((keys) => keys.some((key) => currentKeys.has(key)));
      return hasTarget && (hasCurrent || Boolean(thread?.participant));
    }) || null;
  }

  function getThreadFiles(messages = [], activeThreadId = teamThreadId) {
    return messages
      .filter((message) => message.threadId === activeThreadId)
      .flatMap((message) =>
        (Array.isArray(message.attachments) ? message.attachments : []).map((attachment) => ({
          attachment,
          message,
        }))
      )
      .slice(-8)
      .reverse();
  }

  function getSafePanelId(value = "") {
    return String(value || "thread").replace(/[^a-zA-Z0-9_-]/g, "-") || "thread";
  }

  function getAttachmentDisplayName(attachment = {}) {
    return String(
      attachment.metadata?.fileName ||
        attachment.metadata?.filename ||
        attachment.fileName ||
        attachment.file_name ||
        attachment.name ||
        "Attachment"
    ).trim();
  }

  function getAttachmentMimeType(attachment = {}) {
    return String(attachment.metadata?.mimeType || attachment.mimeType || attachment.mime_type || "").toLowerCase();
  }

  function getAttachmentLibraryType(attachment = {}) {
    const mimeType = getAttachmentMimeType(attachment);
    const fileName = getAttachmentDisplayName(attachment).toLowerCase();
    if (mimeType.startsWith("image/") || mimeType.startsWith("video/") || /\.(png|jpe?g|webp|gif|svg|mp4|mov|m4v|webm)$/.test(fileName)) {
      return "media";
    }
    if (
      mimeType.includes("pdf") ||
      mimeType.includes("document") ||
      mimeType.includes("spreadsheet") ||
      mimeType.includes("presentation") ||
      /\.(pdf|docx?|xlsx?|pptx?|csv|txt|rtf)$/.test(fileName)
    ) {
      return "docs";
    }
    return "files";
  }

  function getThreadLinks(messages = [], activeThreadId = teamThreadId) {
    const urlPattern = /\bhttps?:\/\/[^\s<>"']+/gi;
    const seen = new Set();
    return messages
      .filter((message) => message.threadId === activeThreadId)
      .flatMap((message) => Array.from(String(message.text || "").matchAll(urlPattern)).map((match) => String(match[0] || "").replace(/[),.;]+$/, "")))
      .filter((url) => {
        if (!url || seen.has(url)) {
          return false;
        }
        seen.add(url);
        return true;
      })
      .slice(-12)
      .reverse();
  }

  function getLinkLabel(url = "") {
    try {
      const parsed = new URL(url);
      return parsed.hostname.replace(/^www\./, "") || url;
    } catch {
      return url;
    }
  }

  function renderAttachmentLibraryItem(entry = {}) {
    const attachment = entry.attachment || {};
    const name = getAttachmentDisplayName(attachment);
    const size = formatFileSize(attachment.metadata?.byteSize || attachment.byte_size || attachment.size);
    const { key, url: cachedUrl } = getAttachmentPreviewTarget(attachment);
    const url = cachedUrl || attachment.signedUrl || attachment.url || "";
    return `
      <button type="button" data-dashboard-chat-attachment-preview data-dashboard-chat-attachment-key="${escapeHtml(key)}" data-dashboard-chat-attachment-url="${escapeHtml(url)}" data-dashboard-chat-attachment-name="${escapeHtml(name)}" data-dashboard-chat-attachment-mime="${escapeHtml(getAttachmentMimeType(attachment))}" ${url ? "" : "disabled"}>
        <span>${escapeHtml(getAttachmentDraftIcon(attachment))}</span>
        <small>${escapeHtml(name)}${size ? ` · ${escapeHtml(size)}` : ""}</small>
      </button>
    `;
  }

  function renderLinkLibraryItem(url = "") {
    return `
      <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">
        <span>LINK</span>
        <small>${escapeHtml(getLinkLabel(url))}</small>
      </a>
    `;
  }

  function renderLibraryPanel(section) {
    return `
      <div class="dashboard-chat-library-panel is-${escapeHtml(section.key)}">
        ${
          section.items.length
            ? section.items.map((item) => (section.key === "links" ? renderLinkLibraryItem(item) : renderAttachmentLibraryItem(item))).join("")
            : `<em>No ${escapeHtml(section.label.toLowerCase())} yet.</em>`
        }
      </div>
    `;
  }

  function renderAttachmentLibrary(messages = [], activeThreadId = teamThreadId) {
    const attachments = getThreadFiles(messages, activeThreadId);
    const links = getThreadLinks(messages, activeThreadId);
    const sections = [
      { key: "media", label: "Media", items: attachments.filter((entry) => getAttachmentLibraryType(entry.attachment) === "media") },
      { key: "docs", label: "Docs", items: attachments.filter((entry) => getAttachmentLibraryType(entry.attachment) === "docs") },
      { key: "links", label: "Links", items: links },
      { key: "files", label: "Files", items: attachments.filter((entry) => getAttachmentLibraryType(entry.attachment) === "files") },
    ];
    const panelId = `dashboardChatLibrary-${getSafePanelId(activeThreadId)}`;
    return `
      <div class="dashboard-chat-attachment-library">
        ${sections
          .map((section, index) => `<input class="dashboard-chat-library-radio is-${escapeHtml(section.key)}" type="radio" id="${escapeHtml(`${panelId}-${section.key}`)}" name="${escapeHtml(panelId)}" ${index === 0 ? "checked" : ""}>`)
          .join("")}
        <div class="dashboard-chat-library-tabs" role="tablist" aria-label="Attachment library">
          ${sections
            .map(
              (section) => `
                <label for="${escapeHtml(`${panelId}-${section.key}`)}">
                  ${escapeHtml(section.label)}
                  <span>${escapeHtml(String(section.items.length))}</span>
                </label>
              `
            )
            .join("")}
        </div>
        <div class="dashboard-chat-library-panels">
          ${sections.map(renderLibraryPanel).join("")}
        </div>
      </div>
    `;
  }

  const { renderThreadDetailsPanel } = createDashboardChatDetailsRenderer({
    escapeHtml,
    formatTime,
    formatUserName,
    renderPresenceAvatar,
    renderPinnedMessages,
    renderAttachmentLibrary,
    renderThreadIntelligencePanel,
    renderThreadActionPlanPanel,
    getThreadDetailParticipants,
    getThreadFiles,
    getThreadLinks,
    canClearThread,
  });

  function resolveReplyDraft(replyDraft, activeThreadId, messages) {
    if (replyDraft?.threadId !== activeThreadId) {
      return { replyDraft: null, activeReplyMessage: null };
    }

    const activeReplyMessage = getMessageById(replyDraft.messageId, messages);
    return activeReplyMessage
      ? { replyDraft, activeReplyMessage }
      : { replyDraft: null, activeReplyMessage: null };
  }

  function render(options = {}) {
    const {
      currentUser,
      users = [],
      notificationState = { enabled: true },
      apiStatus = null,
      state = { isOpen: false, selectedThreadId: teamThreadId },
      messages = [],
      threads = [],
      activeThreadId = threads.some((thread) => thread.threadId === state.selectedThreadId)
        ? state.selectedThreadId
        : threads[0]?.threadId || teamThreadId,
      unreadCount = 0,
      detailsOpen = false,
      mobileConversationOpen = true,
      replyDraft = null,
      priorityDraft = "normal",
      confirmAction = null,
      messageSearchQuery = "",
      messageSearchActiveIndex = 0,
      hasOlderMessages = false,
      advancedThreadTemplates = [],
      attachmentDraft = null,
      teamChatTitle = "Team Chat",
      groupCreatorOpen = false,
      chatCreatorMode = "group",
      threadFilter = "all",
      threadSettingsDialog = null,
      firstUnreadMessageId = "",
      recentEmojis = [],
      detailsTab = "people",
    } = options;
    const isOpen = Boolean(state.isOpen);
    const activeThread = threads.find((thread) => thread.threadId === activeThreadId);
    const hasThreadMessages = messages.filter((message) => message.threadId === activeThreadId);
    const normalizedMessageSearch = String(messageSearchQuery || "").trim().toLowerCase();
    const searchedMessages = normalizedMessageSearch
      ? hasThreadMessages.filter((message) =>
          `${message.text || ""} ${formatUserName(users.find((user) => user.id === message.userId) || message.author || {})}`
            .toLowerCase()
            .includes(normalizedMessageSearch)
        )
      : hasThreadMessages;
    const searchMatchCount = normalizedMessageSearch ? searchedMessages.length : 0;
    const normalizedSearchActiveIndex = Number.isFinite(Number(messageSearchActiveIndex)) ? Math.trunc(Number(messageSearchActiveIndex)) : 0;
    const searchActiveMatchIndex = normalizedMessageSearch && searchMatchCount
      ? ((normalizedSearchActiveIndex % searchMatchCount) + searchMatchCount) % searchMatchCount
      : 0;
    const activeSearchMatchId = normalizedMessageSearch && searchMatchCount ? searchedMessages[searchActiveMatchIndex]?.id || "" : "";
    const activeMessageLimit = normalizedMessageSearch
      ? messageLimit
      : Math.max(messageLimit, Number(conversationMessageLimit) || messageLimit);
    const visibleSearchWindowStart = normalizedMessageSearch && searchedMessages.length > activeMessageLimit
      ? Math.max(0, Math.min(searchActiveMatchIndex - Math.floor(activeMessageLimit / 2), searchedMessages.length - activeMessageLimit))
      : Math.max(0, searchedMessages.length - activeMessageLimit);
    const visibleMessages = searchedMessages.slice(visibleSearchWindowStart, visibleSearchWindowStart + activeMessageLimit);
    const previewFallbackMessages = visibleMessages.length
      ? []
      : getThreadPreviewFallbackMessages(activeThread, activeThreadId, users, currentUser);
    const conversationMessages = visibleMessages.length ? visibleMessages : previewFallbackMessages;
    const requestedFirstUnreadMessageId = normalizedMessageSearch ? "" : String(firstUnreadMessageId || getFirstUnreadMessageId(hasThreadMessages, currentUser)).trim();
    const visibleFirstUnreadMessageId = requestedFirstUnreadMessageId && conversationMessages.some((message) => String(message.id) === requestedFirstUnreadMessageId)
      ? requestedFirstUnreadMessageId
      : "";
    const pinnedMessages = getPinnedMessagesForThread(messages, activeThreadId);
    const latestThread = threads.find((thread) => thread.unreadCount) || getLatestThread(threads);
    const activeThreadLabel = activeThread?.label || teamChatTitle;
    const activeThreadStatus = activeThread ? getThreadStatus(activeThread, users) : "";
    const activeThreadSubLabel = activeThread
      ? `${activeThreadStatus} \u00b7 ${activeThread.messageCount} message${activeThread.messageCount === 1 ? "" : "s"}`
      : "No messages";
    const headerParticipants = [activeThread?.participant].filter(Boolean);
    const launcherThread = activeThread || latestThread;
    const launcherLabel = launcherThread?.label || teamChatTitle;
    const launcherUnreadDisplay = unreadCount > 99 ? "99+" : String(unreadCount);
    const launcherUnreadLabel = unreadCount
      ? `, ${unreadCount} unread chat message${unreadCount === 1 ? "" : "s"}`
      : "";
    const normalizedApiStatus = getStableDashboardChatApiDisplayStatus(normalizeDashboardChatApiStatus(apiStatus));
    const apiStatusBannerMarkup = renderDashboardChatApiStatusBanner(normalizedApiStatus, activeThreadId, escapeHtml);
    const directCreateUsers = users.filter((user) => user?.id && user.id !== currentUser?.id);
    const groupCreateUsers = directCreateUsers.slice(0, 18);
    const normalizedChatCreatorMode = chatCreatorMode === "dm" ? "dm" : "group";
    const normalizedThreadFilter = getNormalizedThreadFilter(threadFilter);
    const inboxThreads = threads.filter(shouldShowThreadInInbox);
    const emptyRooms = threads.filter((thread) => thread?.threadId && !isDirectConversation(thread) && !shouldShowThreadInInbox(thread));
    const filteredThreads = inboxThreads.filter((thread) => doesThreadMatchFilter(thread, normalizedThreadFilter));
    const threadFilterMarkup = renderThreadFilters(normalizedThreadFilter, inboxThreads);
    const conversationTrustMarkup = renderConversationTrustStrip({ status: normalizedApiStatus, activeThread, messages: hasThreadMessages, currentUser, users });
    const chatStatusOverlayMarkup = apiStatusBannerMarkup || conversationTrustMarkup
      ? `<div class="dashboard-chat-status-overlay" data-dashboard-chat-status-overlay>${apiStatusBannerMarkup}${conversationTrustMarkup}</div>`
      : "";
    const renderDirectCreateForm = () => `
          <form class="dashboard-chat-direct-create-form" aria-label="Start a private chat" data-dashboard-chat-direct-create-form>
            <p class="dashboard-chat-group-create-error" data-dashboard-chat-group-create-error hidden></p>
            ${emptyRooms.length ? `
              <details class="dashboard-chat-new-message-rooms" data-dashboard-chat-new-message-rooms>
                <summary>Rooms and groups</summary>
                <div class="dashboard-chat-new-message-room-list">
                  ${emptyRooms.map((thread) => `
                    <button type="button" data-dashboard-chat-thread="${escapeHtml(thread.threadId)}">${escapeHtml(thread.label || thread.title || "Room")}</button>
                  `).join("")}
                </div>
              </details>
            ` : ""}
            ${directCreateUsers.length ? `
            <label class="dashboard-chat-group-search">
              <span>Search people</span>
              <input type="search" placeholder="Search name, role or email" autocomplete="off" data-dashboard-chat-direct-user-filter>
            </label>
            <div class="dashboard-chat-group-create-status" data-dashboard-chat-direct-filter-status aria-live="polite" aria-atomic="true">
              ${escapeHtml(`${directCreateUsers.length} teammates available · start new or open existing`)}
            </div>
            <div class="dashboard-chat-group-create-users is-direct" role="list" aria-label="Start a private chat">
              ${directCreateUsers
                .map((user) => {
                  const userName = formatUserName(user);
                  const userInitial = String(userName || "?").trim().slice(0, 1).toUpperCase() || "?";
                  const userMeta = user.role || user.teamRole || user.email || "Team member";
                  const userDomId = String(user.id || userName || userInitial).trim().replace(/[^a-zA-Z0-9_-]+/g, "-") || "member";
                  const userMetaId = `dashboardChatDirectUserMeta-${userDomId}`;
                  const userSearch = `${userName} ${userMeta} ${user.email || ""} ${user.username || ""}`.toLowerCase();
                  const existingDirectThread = getDirectThreadForUser(user, threads, currentUser);
                  const existingDirectThreadId = String(existingDirectThread?.threadId || existingDirectThread?.legacyThreadId || existingDirectThread?.metadata?.legacyThreadId || "").trim();
                  const directActionLabel = existingDirectThreadId ? "Open" : "Start";
                  const directActionVerb = existingDirectThreadId ? "Open" : "Start";
                  return `
                    <label class="dashboard-chat-group-user dashboard-chat-direct-user${existingDirectThreadId ? " is-existing-thread" : " is-new-thread"}" role="listitem" data-dashboard-chat-direct-user-search="${escapeHtml(userSearch)}"${existingDirectThreadId ? ` data-dashboard-chat-direct-existing-thread="${escapeHtml(existingDirectThreadId)}"` : ""}>
                      <input
                        type="radio"
                        name="participantId"
                        value="${escapeHtml(user.id)}"
                        aria-label="${escapeHtml(`${directActionVerb} private chat with ${userName} (${userMeta})`)}"
                        aria-describedby="${escapeHtml(userMetaId)}"
                        data-dashboard-chat-direct-existing-thread="${escapeHtml(existingDirectThreadId)}"
                        data-dashboard-chat-direct-participant-email="${escapeHtml(user.email || "")}"
                        data-dashboard-chat-direct-participant-username="${escapeHtml(user.username || "")}"
                        data-dashboard-chat-direct-participant-name="${escapeHtml(userName)}"
                      >
                      <span class="dashboard-chat-group-user-avatar">${escapeHtml(userInitial)}</span>
                      <span>
                        <strong>${escapeHtml(userName)}</strong>
                        <small id="${escapeHtml(userMetaId)}">${escapeHtml(userMeta)}</small>
                      </span>
                      <span class="dashboard-chat-direct-user-action" aria-hidden="true">${escapeHtml(directActionLabel)}</span>
                    </label>
                  `;
                })
                .join("")}
            </div>
            <button type="submit" class="dashboard-chat-direct-create-submit" data-dashboard-chat-direct-create-submit hidden aria-hidden="true" tabindex="-1" aria-label="Start selected private chat" title="Start chat">Start chat</button>
            ` : '<div class="dashboard-chat-group-create-empty"><strong>No teammates yet</strong></div>'}
          </form>
        `;
    const renderGroupCreateForm = () => groupCreateUsers.length
      ? `
          <form class="dashboard-chat-group-create-form" data-dashboard-chat-group-create-form>
            <p class="dashboard-chat-group-create-error" data-dashboard-chat-group-create-error hidden></p>
            <div class="dashboard-chat-group-create-flow" aria-hidden="true">
              <span>Name</span>
              <span>Members</span>
              <span>Create</span>
            </div>
            <label class="dashboard-chat-group-name">
              <span>Group name</span>
              <input name="title" type="text" minlength="${escapeHtml(groupNameMinLength)}" maxlength="80" placeholder="Group name" required autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" aria-label="Group name" data-dashboard-chat-group-name-input>
            </label>
            <label class="dashboard-chat-group-avatar-field">
              <span>Group icon</span>
              <small id="dashboardChatGroupAvatarHelp">Optional · image URL or two initials</small>
              <input name="avatar" type="text" maxlength="800" placeholder="MP" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="Group image URL or initials" aria-describedby="dashboardChatGroupAvatarHelp" data-dashboard-chat-group-avatar-input>
            </label>
            <div class="dashboard-chat-group-title-presets" aria-label="Suggested group names">
              <button type="button" data-dashboard-chat-group-title-preset="Match prep">Match prep</button>
              <button type="button" data-dashboard-chat-group-title-preset="Training staff">Training staff</button>
              <button type="button" data-dashboard-chat-group-title-preset="Medical update">Medical update</button>
            </div>
            <label class="dashboard-chat-group-search">
              <span>Add people</span>
              <input type="search" placeholder="Search name, role or email" autocomplete="off" data-dashboard-chat-group-user-filter>
            </label>
            <div class="dashboard-chat-group-create-status" data-dashboard-chat-group-filter-status aria-live="polite" aria-atomic="true">
              ${escapeHtml(`${groupCreateUsers.length} teammates available · 0 selected`)}
            </div>
            <div class="dashboard-chat-group-selected-people" data-dashboard-chat-group-selected-list hidden aria-live="polite" aria-atomic="true"></div>
            <div class="dashboard-chat-group-create-users" role="group" aria-label="Choose group members">
              ${groupCreateUsers
                .map((user) => {
                  const userName = formatUserName(user);
                  const userInitial = String(userName || "?").trim().slice(0, 1).toUpperCase() || "?";
                  const userMeta = user.role || user.teamRole || user.email || "Team member";
                  const userDomId = String(user.id || userName || userInitial).trim().replace(/[^a-zA-Z0-9_-]+/g, "-") || "member";
                  const userMetaId = `dashboardChatGroupUserMeta-${userDomId}`;
                  const userSearch = `${userName} ${userMeta} ${user.email || ""} ${user.username || ""}`.toLowerCase();
                  return `
                    <label class="dashboard-chat-group-user" data-dashboard-chat-group-user-search="${escapeHtml(userSearch)}">
                      <input
                        type="checkbox"
                        name="participantIds"
                        value="${escapeHtml(user.id)}"
                        aria-label="${escapeHtml(`Add ${userName} (${userMeta}) to group`)}"
                        aria-describedby="${escapeHtml(userMetaId)}"
                        data-dashboard-chat-group-participant-email="${escapeHtml(user.email || "")}"
                        data-dashboard-chat-group-participant-username="${escapeHtml(user.username || "")}"
                        data-dashboard-chat-group-participant-name="${escapeHtml(userName)}"
                      >
                      <span class="dashboard-chat-group-user-avatar">${escapeHtml(userInitial)}</span>
                      <span>
                        <strong>${escapeHtml(userName)}</strong>
                        <small id="${escapeHtml(userMetaId)}">${escapeHtml(userMeta)}</small>
                      </span>
                      <span class="dashboard-chat-group-user-action" aria-hidden="true">Add</span>
                    </label>
                  `;
                })
                .join("")}
            </div>
            <button type="submit" data-dashboard-chat-group-create-submit disabled aria-disabled="true" aria-label="Create selected group" title="Add a group name with at least 2 characters and choose at least one teammate">Create group</button>
          </form>
        `
      : `
          <div class="dashboard-chat-group-create-empty">
            <strong>No teammates yet</strong>
            <small>Add users before creating a group chat.</small>
          </div>
        `;
    const groupCreateOverlayMarkup = groupCreatorOpen
      ? `
          <div class="dashboard-chat-group-create-overlay" data-dashboard-chat-group-create-backdrop>
            <section id="dashboardChatGroupCreateDialog" class="dashboard-chat-group-create-card" role="dialog" aria-modal="true" aria-keyshortcuts="Escape" aria-labelledby="dashboardChatGroupCreateTitle" aria-describedby="dashboardChatGroupCreateDescription">
              <header>
                <span>
                  <strong id="dashboardChatGroupCreateTitle">${normalizedChatCreatorMode === "dm" ? "New message" : "New group"}</strong>
                  <small id="dashboardChatGroupCreateDescription">${normalizedChatCreatorMode === "dm" ? (emptyRooms.length ? "Choose a teammate or room." : "Choose a teammate.") : "Name the group, add people, then create the chat."}</small>
                </span>
                ${normalizedChatCreatorMode === "dm" && groupCreateUsers.length ? '<button type="button" class="dashboard-chat-create-group-link" data-dashboard-chat-open-group-creator>New group</button>' : ""}
                <button type="button" class="dashboard-chat-group-create-close" aria-controls="dashboardChatGroupCreateDialog" aria-label="${normalizedChatCreatorMode === "dm" ? "Close new chat dialog" : "Close new group dialog"}" title="${normalizedChatCreatorMode === "dm" ? "Close new chat dialog" : "Close new group dialog"}" data-dashboard-chat-group-create-close>×</button>
              </header>
              ${normalizedChatCreatorMode === "dm" ? renderDirectCreateForm() : renderGroupCreateForm()}
            </section>
          </div>
        `
      : "";
    const newMessageButtonMarkup = directCreateUsers.length || emptyRooms.length
      ? `
          <button type="button" class="dashboard-chat-new-message" data-dashboard-chat-create-menu-trigger data-dashboard-chat-open-direct-creator aria-haspopup="dialog">
            <span aria-hidden="true">+</span> New message
          </button>
        `
      : "";
    const attachmentDraftMarkup = attachmentDraft
      ? `
          <div class="dashboard-chat-attachment-draft is-${escapeHtml(attachmentDraft.status || "pending")}">
            <span class="dashboard-chat-attachment-draft-icon" aria-hidden="true">${escapeHtml(attachmentDraft.status === "uploading" ? "..." : attachmentDraft.status === "failed" ? "!" : getAttachmentDraftIcon(attachmentDraft))}</span>
            <span class="dashboard-chat-attachment-draft-copy">
              <strong>${escapeHtml(attachmentDraft.metadata?.fileName || "Attachment")}</strong>
              <small>${escapeHtml(attachmentDraft.status === "failed" ? attachmentDraft.error || "Upload failed" : attachmentDraft.status === "uploading" ? "Uploading" : formatFileSize(attachmentDraft.metadata?.byteSize || attachmentDraft.byte_size) || "Ready")}</small>
            </span>
            <button type="button" data-dashboard-chat-attachment-clear aria-label="Remove attachment">&times;</button>
          </div>
        `
      : "";
    const replyState = resolveReplyDraft(replyDraft, activeThreadId, messages);
    const replyComposerMarkup = replyState.activeReplyMessage
      ? renderReplyReference(replyState.activeReplyMessage, users, { cancelable: true })
      : "";
    const emojiSections = [
      { key: "recent", label: "Recent", emojis: Array.from(new Set(recentEmojis)).slice(0, 14) },
      { key: "faces", label: "Smileys", emojis: ["😀", "😂", "🤣", "😊", "😍", "😘", "😎", "😢", "😭", "😮", "😡", "🤔", "🥳", "🤩"] },
      { key: "gestures", label: "Gestures", emojis: ["👍", "👏", "🙌", "🙏", "🤝", "💪", "👌", "👀", "👋", "🤞", "✌️", "🙋"] },
      { key: "football", label: "Football", emojis: ["⚽", "🏆", "🎯", "💯", "⭐", "🔥", "🎉", "✅", "🚀", "🥇", "📋", "💚"] },
    ].filter((section) => section.emojis.length);
    const emojiPickerMarkup = `
      <details class="dashboard-chat-compose-more dashboard-chat-more-menu dashboard-chat-emoji-menu">
        <summary class="dashboard-chat-emoji-toggle" aria-label="Open emoji picker" title="Insert emoji">
          <span aria-hidden="true">&#9786;&#65038;</span>
        </summary>
        <div class="dashboard-chat-more-menu-panel dashboard-chat-compose-more-panel dashboard-chat-emoji-picker" role="menu" aria-label="Insert emoji">
          ${emojiSections.map((section) => `
            <section class="dashboard-chat-emoji-section is-${escapeHtml(section.key)}">
              <strong>${escapeHtml(section.label)}</strong>
              ${section.emojis.map((emoji) => `
                <button type="button" class="dashboard-chat-emoji" data-dashboard-chat-emoji="${escapeHtml(emoji)}" aria-label="Insert ${escapeHtml(emoji)}" title="${escapeHtml(emoji)}">
                  ${escapeHtml(emoji)}
                </button>
              `).join("")}
            </section>
          `).join("")}
        </div>
      </details>
    `;
    const mentionSource = activeThread?.type === "group" && Array.isArray(activeThread.participants)
      ? activeThread.participants
      : activeThread?.isTeamThread
        ? users
        : [];
    const mentionOptions = mentionSource
      .filter((user) => user?.id && user.id !== currentUser?.id)
      .map((user) => {
        const name = formatUserName(user);
        const token = String(user.username || user.email || name.replace(/\s+/g, "."))
          .split("@", 1)[0]
          .trim()
          .replace(/^@/, "")
          .replace(/[^a-zA-Z0-9._-]/g, "");
        return token ? { user, name, token } : null;
      })
      .filter(Boolean)
      .slice(0, 30);
    const mentionPickerMarkup = mentionOptions.length
      ? `
          <div class="dashboard-chat-mention-picker" data-dashboard-chat-mention-picker role="listbox" aria-label="Mention a teammate" hidden>
            ${mentionOptions.map(({ user, name, token }) => `
              <button type="button" role="option" data-dashboard-chat-mention-option data-dashboard-chat-mention-token="${escapeHtml(token)}" data-dashboard-chat-mention-search="${escapeHtml(`${name} ${token}`.toLowerCase())}">
                ${renderPresenceAvatar(user, "dashboard-chat-mention-avatar")}
                <span><strong>${escapeHtml(name)}</strong><small>@${escapeHtml(token)}</small></span>
              </button>
            `).join("")}
          </div>
        `
      : "";
    const trimmedLauncherLabel = launcherLabel.trim() || teamChatTitle;
    const widgetDialogLabel = /\bchat$/i.test(trimmedLauncherLabel)
      ? `${trimmedLauncherLabel} panel`
      : `${trimmedLauncherLabel} chat panel`;
    const widgetDialogAttributes = isOpen
      ? ` role="dialog" aria-modal="false" aria-keyshortcuts="Escape" aria-label="${escapeHtml(widgetDialogLabel)}"`
      : "";
    const chatNavIconMarkup = `
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M4 5.5h16a1.8 1.8 0 0 1 1.8 1.8v8.2a1.8 1.8 0 0 1-1.8 1.8H9.5L5 20.5v-3.2H4a1.8 1.8 0 0 1-1.8-1.8V7.3A1.8 1.8 0 0 1 4 5.5Z"></path>
        <path d="M7.2 10h9.6M7.2 13.2h5.8"></path>
      </svg>
    `;
    const mobileInboxSubLabel = unreadCount ? `${unreadCount} unread` : "Inbox";
    const headerCanManageParticipants = Boolean(activeThread?.permissions?.canManageParticipants && !activeThread?.isTeamThread);
    const headerCanManageGroup = Boolean(activeThread && activeThread.type === "group" && headerCanManageParticipants);
    const headerCanClearThread = Boolean(canClearThread(currentUser, activeThread));
    const headerCanArchiveForMe = Boolean(activeThread?.permissions?.canArchiveForMe && !activeThread?.isTeamThread);
    const headerCanDeleteForMe = Boolean(activeThread?.permissions?.canDeleteForMe && !activeThread?.isTeamThread);
    const headerCanLeaveThread = Boolean(activeThread?.permissions?.canLeave && activeThread?.type === "group");
    const headerCanBlockThread = Boolean(activeThread?.permissions?.canBlock && activeThread?.type === "dm");
    const notificationDiagnosticsMarkup = detailsOpen && detailsTab === "settings"
      ? `
          <details class="dashboard-chat-notification-diagnostics">
            <summary>Notification health</summary>
            <div class="dashboard-chat-settings-grid">
              <button type="button" data-dashboard-chat-widget-refresh-push-status>
                <span>Refresh status</span>
                <small>Check this device</small>
              </button>
              <button type="button" data-dashboard-chat-widget-test-push>
                <span>Test push</span>
                <small>Send a test notification</small>
              </button>
            </div>
          </details>
        `
      : "";

    return {
      activeThreadId,
      replyDraft: replyState.replyDraft,
      html: `
    <aside${widgetDialogAttributes} class="dashboard-chat-widget${isOpen ? " is-open" : ""}${mobileConversationOpen ? " is-mobile-conversation" : " is-mobile-inbox"}">
      ${
        isOpen
          ? `
            <header class="dashboard-chat-widget-header">
              <div class="dashboard-chat-widget-title">
                ${renderThreadAvatarStack(activeThread, headerParticipants)}
                <span class="dashboard-chat-widget-title-copy dashboard-chat-header-desktop-label">
                  <span>${escapeHtml(activeThreadLabel)}</span>
                  <small>${escapeHtml(activeThreadStatus)}</small>
                </span>
                <span class="dashboard-chat-widget-title-copy dashboard-chat-header-mobile-label is-inbox">
                  <span>Chats</span>
                  <small>${escapeHtml(mobileInboxSubLabel)}</small>
                </span>
                <span class="dashboard-chat-widget-title-copy dashboard-chat-header-mobile-label is-conversation">
                  <span>${escapeHtml(activeThreadLabel)}</span>
                  <small>${escapeHtml(activeThreadSubLabel)}</small>
                </span>
              </div>
              <div class="dashboard-chat-widget-actions">
                <button type="button" class="dashboard-chat-details-button${detailsOpen ? " is-active" : ""}" data-dashboard-chat-details-toggle aria-expanded="${detailsOpen}" aria-label="Open conversation details">
                  <span class="dashboard-chat-action-icon" aria-hidden="true">i</span>
                </button>
                <details class="dashboard-chat-more-menu">
                  <summary aria-label="Open chat menu"><span class="dashboard-chat-action-icon" aria-hidden="true">&#8230;</span></summary>
                  <div class="dashboard-chat-more-menu-panel">
                    <button
                      type="button"
                      class="dashboard-chat-more-action"
                      data-dashboard-chat-open-shared
                    >
                      Search and shared
                      <small>Messages, pins and files</small>
                    </button>
                    <button
                      type="button"
                      class="dashboard-chat-more-action"
                      data-dashboard-chat-open-settings
                    >
                      Conversation settings
                      <small>Notifications and access</small>
                    </button>
                    ${
                      headerCanArchiveForMe
                        ? `
                          <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-thread-user-state="archive" data-dashboard-chat-thread-user-state-thread="${escapeHtml(activeThreadId)}">
                            Archive chat
                            <small>Hide from your inbox</small>
                          </button>
                        `
                        : ""
                    }
                    ${
                      headerCanDeleteForMe
                        ? `
                          <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-thread-user-state="delete" data-dashboard-chat-thread-user-state-thread="${escapeHtml(activeThreadId)}">
                            Delete chat for me
                            <small>Clear your copy only</small>
                          </button>
                        `
                        : ""
                    }
                    ${
                      headerCanLeaveThread
                        ? `
                          <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-leave-thread="${escapeHtml(activeThreadId)}">
                            Leave group
                            <small>Remove yourself</small>
                          </button>
                        `
                        : ""
                    }
                    ${
                      headerCanBlockThread
                        ? `
                          <button type="button" class="dashboard-chat-more-action is-danger" data-dashboard-chat-thread-user-state="block" data-dashboard-chat-thread-user-state-thread="${escapeHtml(activeThreadId)}">
                            Block chat
                            <small>Remove this direct chat</small>
                          </button>
                        `
                        : ""
                    }
                    ${
                      headerCanClearThread
                        ? `
                          <button
                            type="button"
                            class="dashboard-chat-more-action is-danger"
                            data-dashboard-clear-thread
                            data-dashboard-chat-clear-thread="${escapeHtml(activeThreadId)}"
                          >
                            Clear chat
                            <small>Delete for everyone</small>
                          </button>
                        `
                        : ""
                    }
                    ${
                      headerCanManageGroup
                        ? `
                          <button
                            type="button"
                            class="dashboard-chat-more-action is-danger"
                            data-dashboard-chat-more-archive-thread="${escapeHtml(activeThreadId)}"
                          >
                            Delete group
                            <small>Remove group for everyone</small>
                          </button>
                        `
                        : ""
                    }
                  </div>
                </details>
                <button
                  type="button"
                  class="dashboard-chat-widget-close"
                  data-dashboard-chat-widget-toggle
                  aria-expanded="true"
                  aria-controls="dashboardChatWidgetRoot"
                  aria-label="${escapeHtml(`Close ${widgetDialogLabel}`)}"
                  title="${escapeHtml(`Close ${widgetDialogLabel}`)}"
                >
                  &times;
                </button>
              </div>
            </header>
          `
          : `
            <button type="button" class="dashboard-chat-launcher" data-dashboard-chat-widget-toggle aria-expanded="false" aria-controls="dashboardChatWidgetRoot" aria-haspopup="dialog" aria-label="${escapeHtml(`Open ${launcherLabel}${launcherUnreadLabel}`)}" title="${escapeHtml(`Open ${launcherLabel}${launcherUnreadLabel}`)}">
              <span class="dashboard-chat-launcher-icon" aria-hidden="true">
                ${chatNavIconMarkup}
              </span>
              ${unreadCount ? `<span class="dashboard-chat-header-badge is-unread" aria-hidden="true">${escapeHtml(launcherUnreadDisplay)}</span>` : ""}
            </button>
          `
      }
      <div class="dashboard-chat-widget-toast" data-dashboard-chat-widget-toast aria-live="polite" aria-atomic="true" hidden>
        <button type="button" class="dashboard-chat-widget-toast-open" data-dashboard-chat-toast-open></button>
        <button type="button" class="dashboard-chat-widget-toast-dismiss" data-dashboard-chat-toast-dismiss aria-label="Dismiss chat notification" title="Dismiss chat notification">&times;</button>
      </div>
      ${renderConfirmDialog(confirmAction)}
      ${isOpen ? groupCreateOverlayMarkup : ""}
      ${isOpen ? renderThreadSettingsDialog(threadSettingsDialog, threads, users, currentUser) : ""}
      ${isOpen && detailsOpen ? renderThreadDetailsPanel({ activeThread, activeThreadId, activeThreadLabel, activeThreadSubLabel, currentUser, users, messages, pinnedMessages, messageSearchQuery, searchMatchCount, searchActiveMatchIndex, threadMessageCount: hasThreadMessages.length, notificationState, notificationDiagnosticsMarkup, detailsTab }) : ""}
      <div class="dashboard-chat-widget-body">
        <section class="dashboard-chat-thread-list" aria-label="Chat threads">
          <div class="dashboard-chat-inbox-head">
            <div>
              <strong>Inbox</strong>
            </div>
            ${newMessageButtonMarkup}
            <input
              type="search"
              data-dashboard-chat-filter
              autocomplete="off"
              placeholder="Find a conversation"
              aria-label="Search chat threads"
            />
            ${threadFilterMarkup}
          </div>
          <div class="dashboard-chat-thread-scroll" data-dashboard-chat-thread-list>
            ${filteredThreads.length
              ? filteredThreads
                  .map((thread) =>
                    renderThreadItem(
                      thread,
                      currentUser,
                      users,
                      thread.threadId === activeThreadId,
                      thread.unreadCount
                    )
                  )
                  .join("")
              : renderThreadFilterEmpty(normalizedThreadFilter)}
          </div>
        </section>
        <section class="dashboard-chat-conversation" aria-label="Active conversation">
          <div class="dashboard-chat-mobile-thread-bar">
            <button type="button" data-dashboard-chat-mobile-back aria-label="Back to inbox">&#8592;</button>
            <span>
              <strong>${escapeHtml(activeThreadLabel)}</strong>
              <small>${escapeHtml(activeThreadSubLabel)}</small>
            </span>
          </div>
          ${chatStatusOverlayMarkup}
          ${renderPinnedMessages(pinnedMessages, users, currentUser)}
          ${visibleFirstUnreadMessageId ? `<button type="button" class="dashboard-chat-unread-jump" data-dashboard-chat-jump-unread="${escapeHtml(activeThreadId)}">Jump to unread</button>` : ""}
          <div class="dashboard-chat-list" data-dashboard-chat-list data-dashboard-chat-active-thread="${escapeHtml(activeThreadId)}" aria-live="polite">
            ${hasOlderMessages && !normalizedMessageSearch ? `<button type="button" class="dashboard-chat-load-more" data-dashboard-chat-load-earlier="${escapeHtml(activeThreadId)}">Load earlier</button>` : ""}
            ${conversationMessages.length ? renderMessagesWithDateSeparators(conversationMessages, users, currentUser, { searchQuery: normalizedMessageSearch, activeSearchMatchId, firstUnreadMessageId: visibleFirstUnreadMessageId }) : '<div class="dashboard-chat-empty-state"><strong>No messages yet</strong></div>'}
          </div>
          ${renderTypingIndicator(activeThreadId, users, currentUser)}
          ${replyComposerMarkup}
          ${attachmentDraftMarkup}
          <form class="dashboard-chat-form" data-dashboard-chat-form>
            <div class="dashboard-chat-input-shell">
              ${
                replyState.activeReplyMessage || attachmentDraft || priorityDraft !== "normal"
                  ? `<div class="dashboard-chat-compose-status" aria-live="polite">
                      ${replyState.activeReplyMessage ? `<span>Reply</span>` : ""}
                      ${attachmentDraft ? `<span>${escapeHtml(attachmentDraft.status === "failed" ? "Attachment failed" : attachmentDraft.status === "uploading" ? "Uploading file" : "File ready")}</span>` : ""}
                      ${priorityDraft !== "normal" ? `<span>${escapeHtml((priorityOptions.find((option) => option.key === priorityDraft)?.label || priorityDraft))}</span>` : ""}
                    </div>`
                  : ""
              }
              <textarea
                name="message"
                data-dashboard-chat-input
                autocomplete="off"
                rows="1"
                maxlength="${maxMessageLength}"
                placeholder="Message"
                aria-label="${escapeHtml(`Message ${activeThreadLabel}`)}"
              ></textarea>
              ${mentionPickerMarkup}
              <div class="dashboard-chat-compose-tools" role="group" aria-label="Message tools and attachments">
                ${emojiPickerMarkup}
                <button type="button" class="dashboard-chat-attachment-button" data-dashboard-chat-attachment-trigger title="Attach file" aria-label="Attach file">
                  <span aria-hidden="true">&#128206;&#65038;</span>
                </button>
                <input type="file" data-dashboard-chat-attachment-input hidden />
              </div>
            </div>
            <button type="submit" aria-label="Send message">
              <span class="dashboard-chat-send-icon" aria-hidden="true">&#8593;</span>
              <span class="dashboard-chat-send-label">Send</span>
            </button>
          </form>
        </section>
      </div>
    </aside>
  `,
    };
  }

  return Object.freeze({
    render,
    renderMessage,
    renderThreadItem,
    renderAvatarStack,
    renderConfirmDialog,
    getThreadPreview,
    getLatestThread,
    getThreadStatus,
    renderMessagePriority,
  });
}
