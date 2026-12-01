import { renderDashboardChatDirectCreate } from "./chat-direct-create.mjs";
import { renderDashboardChatGroupCreateForm } from "./chat-group-create.mjs";
import { createDashboardChatDetailsRenderer } from "./chat-details-renderer.mjs";
import { createDashboardChatSavedTasksRenderer } from "./chat-saved-tasks-renderer.mjs";
import { getDashboardChatMessageDisplayText } from "./chat-attachment-renderer.mjs";
import { isStaffPlatformAccount } from "../../core/staff-platform-account.mjs";

const chatSearchIconMarkup = `<svg class="dashboard-chat-search-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="10.8" cy="10.8" r="5.5"></circle><path d="m15 15 4 4"></path></svg>`;
const chatNavIconMarkup = `
  <svg viewBox="0 0 24 24" focusable="false">
    <path d="M4 5.5h16a1.8 1.8 0 0 1 1.8 1.8v8.2a1.8 1.8 0 0 1-1.8 1.8H9.5L5 20.5v-3.2H4a1.8 1.8 0 0 1-1.8-1.8V7.3A1.8 1.8 0 0 1 4 5.5Z"></path>
    <path d="M7.2 10h9.6M7.2 13.2h5.8"></path>
  </svg>
`;

const attachmentMenuIconPaths = {
  document: '<path d="M13.5 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8.5L13.5 3Z"/><path d="M13.5 3v5.5H19M8.5 13h7M8.5 16.5h7"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9" r="1.5"/><path d="m3.5 16.5 4.2-3.8a1 1 0 0 1 1.4.1l2.2 2.2 4.1-4a1 1 0 0 1 1.4 0l4.2 4.2"/>',
  camera: '<path d="M4.5 7H7l1.2-2a1 1 0 0 1 .9-.5h5.8a1 1 0 0 1 .9.5L17 7h2.5A1.5 1.5 0 0 1 21 8.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V8.5A1.5 1.5 0 0 1 4.5 7Z"/><circle cx="12" cy="13.25" r="3.2"/>',
};

function renderAttachmentMenuIcon(kind) {
  return `<svg class="dashboard-chat-attachment-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${attachmentMenuIconPaths[kind]}</svg>`;
}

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

function hasDashboardChatRecipientDelivery(message = {}) {
  const source = String(message.delivery?.source || "").trim().toLowerCase();
  // These sources only establish server storage or a read receipt.
  if (source === "chat_read_receipts" || source === "derived") return false;
  return [message.delivery?.status, message.status].some(
    (status) => String(status || "").trim().toLowerCase() === "delivered"
  );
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
      : hasDashboardChatRecipientDelivery(message)
        ? "delivered"
        : "sent";
  const statusIcon = statusKey === "pending" ? "..." : statusKey === "failed" ? "!" : "";
  const hasTwoChecks = statusKey === "delivered" || statusKey === "read";
  const statusMarkup = statusIcon
    ? `<span class="dashboard-chat-check-label" aria-hidden="true">${statusIcon}</span>`
    : `<svg class="dashboard-chat-check-cluster ${statusKey === "read" ? "is-read" : "is-checkmark"}" viewBox="0 0 ${hasTwoChecks ? 18 : 13} 11" aria-hidden="true" focusable="false">
      <path class="dashboard-chat-check" d="M1.25 5.35 2.4 4.25 5.15 7 11.15 1 12.25 2.12 5.15 9.22Z"/>
      ${hasTwoChecks ? '<path class="dashboard-chat-check" d="M7.5 7.05 8.62 5.93 9.68 7 15.7 1 16.8 2.12 9.68 9.22Z"/>' : ""}
    </svg>`;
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
    isVoiceRecordingSupported = () => false,
    isPlatformStaffUser = () => true,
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
    getPinnedMessagesForThread = () => [],
    getMessageById = (messageId, messages = []) => messages.find((message) => message.id === messageId) || null,
    canDeleteMessage = () => false,
    canPinMessage = () => false,
    canClearThread = (currentUser) => canDeleteMessage(null, currentUser),
  } = dependencies;
  const renderSavedTasks = createDashboardChatSavedTasksRenderer({ escapeHtml, formatUserName, formatTime });
  const isStaffChatRecipient = (user) => Boolean(user?.id && isStaffPlatformAccount(user) && isPlatformStaffUser(user));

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

  function isTeamConversation(thread, threadId = thread?.threadId) {
    return Boolean(thread?.isTeamThread || threadId === teamThreadId);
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
    return ["all", "unread", "mentions", "pinned", "rooms"].includes(filter) ? filter : "all";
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
    if (latestOwnMessage && hasDashboardChatRecipientDelivery(latestOwnMessage)) {
      return { key: "delivered", label: "Delivered", detail: "Latest message reached a recipient.", retryMessageId: "" };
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

  function renderThreadFilters(activeFilter = "all", threads = [], roomCount = 0) {
    const normalizedFilter = getNormalizedThreadFilter(activeFilter);
    const counts = { ...getThreadFilterCounts(threads), rooms: roomCount };
    const primaryFilters = [
      { key: "all", label: "All" },
      { key: "unread", label: "Unread" },
    ];
    const secondaryFilters = [
      { key: "mentions", label: "Mentions" },
      { key: "pinned", label: "Pinned" },
      { key: "rooms", label: "Rooms" },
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
      rooms: "No rooms yet",
      all: "No conversations yet",
    };
    const filter = getNormalizedThreadFilter(activeFilter);
    return `
      <div class="dashboard-chat-thread-empty" role="status">
        ${filter === "unread" ? '<span class="dashboard-chat-thread-empty-mark" aria-hidden="true">&#10003;</span>' : ""}
        <strong>${escapeHtml(labels[filter])}</strong>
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

  function renderThreadAvatarStack(thread = null, users = [], clubLogoUrl = "") {
    if (thread?.type === "dm" && users[0]) {
      return `
        <span class="dashboard-chat-avatar-stack" aria-hidden="true">
          ${renderPresenceAvatar(users[0], "dashboard-chat-stack-avatar")}
        </span>
      `;
    }
    const threadSettings = thread?.settings || {};
    const avatarUrl = clubLogoUrl || threadSettings.avatarUrl || thread?.avatarUrl || "";
    const clubLogoClass = clubLogoUrl ? " is-club-logo" : "";
    const avatarLabel = getThreadAvatarLabel(thread);
    return `
      <span class="dashboard-chat-avatar-stack" aria-hidden="true">
        ${
          avatarUrl
            ? `<span class="dashboard-chat-stack-avatar is-team has-photo${clubLogoClass}"><img src="${escapeHtml(avatarUrl)}" alt=""></span>`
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
    const hasMessageText = Boolean(String(message.text || "").trim());
    const displayMessageText = getDashboardChatMessageDisplayText(message);
    const canCreateTask = canDeleteForMe && hasMessageText;
    const canPinChat = !isPreviewOnly && canPinMessage(currentUser);
    const canRetryMessage = isOwn && messageStatus === "failed";
    const pinLabel = message.pinnedAt ? "Unpin" : "Pin";
    const replyMessage = message.replyToId ? getMessageById(message.replyToId) : null;
    const replyMarkup = replyMessage ? renderReplyReference(replyMessage, users, { compact: true }) : "";
    const priorityMarkup = "";
    const reactionMarkup = canDeleteForMe ? renderMessageReactions(message, currentUser) : "";
    const workflowBadgeMarkup = "";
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
          <summary aria-label="Open message actions" aria-haspopup="menu">
            <span aria-hidden="true">&#8230;</span>
          </summary>
          <div class="dashboard-chat-message-menu-panel" role="menu" aria-label="Message actions">
            ${reactionMarkup ? `<div class="dashboard-chat-menu-reaction-group" role="group" aria-label="Quick reactions">${reactionMarkup}</div>` : ""}
            <div class="dashboard-chat-menu-section" role="group" aria-label="Message shortcuts">
              ${canRetryMessage ? `<button type="button" class="dashboard-chat-menu-action is-primary" data-dashboard-retry-message="${escapeHtml(message.id)}" data-dashboard-chat-message-retry="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#8635;</span><span>Retry send</span></button>` : ""}
              <button type="button" class="dashboard-chat-menu-action" data-dashboard-reply-message="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#8617;</span><span>Reply</span></button>
              ${canEditChat ? `<button type="button" class="dashboard-chat-menu-action" data-dashboard-edit-message="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#9998;</span><span>Edit</span></button>` : ""}
              ${hasMessageText ? `<button type="button" class="dashboard-chat-menu-action" data-dashboard-copy-message="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#10697;</span><span>Copy</span></button>` : ""}
            </div>
            ${canPinChat || canCreateTask ? `
              <div class="dashboard-chat-menu-section" role="group" aria-label="Organize message">
                ${canPinChat ? `<button type="button" class="dashboard-chat-menu-action" data-dashboard-toggle-pin-message="${escapeHtml(message.id)}" role="menuitem"><span aria-hidden="true">&#9734;</span><span>${escapeHtml(pinLabel)}</span></button>` : ""}
                ${canCreateTask ? `<button type="button" class="dashboard-chat-menu-action" data-dashboard-copy-message="${escapeHtml(message.id)}" data-dashboard-chat-promote-target="task" role="menuitem"><span aria-hidden="true">&#9744;</span><span>Create task</span></button>` : ""}
              </div>
            ` : ""}
            ${canDeleteForMe || canDeleteChat ? `
              <details class="dashboard-chat-message-menu-delete">
                <summary class="dashboard-chat-menu-action is-danger"><span aria-hidden="true">&#128465;&#65038;</span><span>Delete…</span><span class="dashboard-chat-menu-disclosure" aria-hidden="true">&#8250;</span></summary>
                ${canDeleteForMe ? `<button type="button" class="dashboard-chat-menu-action" data-dashboard-delete-message-for-me="${escapeHtml(message.id)}" aria-label="Delete message for me" role="menuitem">Delete for me</button>` : ""}
                ${canDeleteChat ? `<button type="button" class="dashboard-chat-menu-action is-danger" data-dashboard-delete-message-for-everyone="${escapeHtml(message.id)}" data-dashboard-remove-message="${escapeHtml(message.id)}" aria-label="Delete message from ${escapeHtml(userName)} for everyone" role="menuitem">Delete for everyone</button>` : ""}
              </details>
            ` : ""}
          </div>
        </details>`}
        ${priorityMarkup}
        ${workflowBadgeMarkup}
        ${replyMarkup}
        ${forwardedMarkup}
        ${displayMessageText ? `<p>${renderMessageText(message, users, { searchQuery })}</p>${renderMessageLinkPreview(message)}` : ""}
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

  function renderThreadItem(thread, currentUser, users, isSelected, isUnread, teamChatLogoUrl = "") {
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
    let avatarMarkup;
    if (isTeamConversation(thread)) {
      avatarMarkup = renderThreadAvatarStack(thread, [], teamChatLogoUrl);
    } else if (thread.participant && isDirectConversation(thread)) {
      avatarMarkup = renderPresenceAvatar(thread.participant, "dashboard-chat-thread-avatar");
    } else {
      const avatarLabel = getThreadAvatarLabel(thread);
      const avatarUrl = threadSettings.avatarUrl || thread.avatarUrl || "";
      avatarMarkup = avatarUrl
        ? `<span class="dashboard-chat-thread-avatar is-team has-photo" aria-hidden="true"><img src="${escapeHtml(avatarUrl)}" alt=""></span>`
        : `<span class="dashboard-chat-thread-avatar is-team" aria-hidden="true">${escapeHtml(avatarLabel)}</span>`;
    }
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
    if (isTeamConversation(thread)) {
      return users.filter(isStaffChatRecipient);
    }
    if (Array.isArray(thread.participants) && thread.participants.length) {
      return thread.participants;
    }
    if (!thread.participant) {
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
        <span aria-hidden="true">${escapeHtml(getAttachmentDraftIcon(attachment))}</span>
        <small>${escapeHtml(name)}${size ? ` · ${escapeHtml(size)}` : ""}</small>
      </button>
    `;
  }

  function renderLinkLibraryItem(url = "") {
    return `
      <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">
        <span aria-hidden="true">&#8599;</span>
        <small>${escapeHtml(getLinkLabel(url))}</small>
      </a>
    `;
  }

  function renderAttachmentLibrary(attachments, links) {
    if (!attachments.length && !links.length) return "";
    return `
      <div class="dashboard-chat-attachment-library">
        ${attachments.length ? `
          <div class="dashboard-chat-details-section">
            <strong>Files</strong>
            <div class="dashboard-chat-details-library-items">${attachments.map(renderAttachmentLibraryItem).join("")}</div>
          </div>
        ` : ""}
        ${links.length ? `
          <div class="dashboard-chat-details-section">
            <strong>Links</strong>
            <div class="dashboard-chat-details-library-items">${links.map(renderLinkLibraryItem).join("")}</div>
          </div>
        ` : ""}
      </div>
    `;
  }

  const { renderThreadDetailsPanel } = createDashboardChatDetailsRenderer({
    escapeHtml,
    formatUserName,
    renderPresenceAvatar,
    renderPinnedMessages,
    renderAttachmentLibrary,
    renderSavedTasks,
    getThreadDetailParticipants,
    getThreadFiles,
    getThreadLinks,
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

  function renderConversationSearch(query, count, activeIndex, isOpen) {
    const position = count ? activeIndex + 1 : 0;
    return `
      <div class="dashboard-chat-conversation-search" role="search" aria-label="Current conversation">
        <button type="button" class="dashboard-chat-search-toggle${isOpen ? " is-active" : ""}" data-dashboard-chat-search-toggle
          aria-expanded="${isOpen}"${isOpen ? ' aria-controls="dashboardChatConversationSearch"' : ""} aria-label="Search messages" title="Search messages">
          ${chatSearchIconMarkup}
        </button>
        ${isOpen ? `
          <div id="dashboardChatConversationSearch" data-dashboard-chat-search-panel>
            <input type="search" data-dashboard-chat-message-search value="${escapeHtml(query)}" maxlength="120"
              placeholder="Search messages" aria-label="Search messages" aria-controls="dashboardChatMessageList" autocomplete="off">
            <div class="dashboard-chat-search-nav" role="group" aria-label="Search result navigation">
              <strong role="status"${query.trim() ? ` aria-label="${position} of ${count} matches"` : ""}>${query.trim() ? `${position} / ${count}` : ""}</strong>
              <button type="button" data-dashboard-chat-search-step="previous" ${count > 1 ? "" : "disabled"} aria-label="Previous search result" title="Previous search result"><span aria-hidden="true">&#8249;</span></button>
              <button type="button" data-dashboard-chat-search-step="next" ${count > 1 ? "" : "disabled"} aria-label="Next search result" title="Next search result"><span aria-hidden="true">&#8250;</span></button>
            </div>
          </div>` : ""}
      </div>`;
  }

  function renderConversationEmptyState(thread, threadLabel, isSearching) {
    const isDirect = isDirectConversation(thread);
    const heading = isSearching ? "No matching messages" : isDirect ? "Start a conversation" : "No messages yet";
    const description = isSearching
      ? "Try a different search term."
      : isDirect ? `Send your first message to ${threadLabel}.` : "Write the first message below.";
    return `
      <div class="dashboard-chat-empty-state dashboard-chat-conversation-empty${isSearching ? " is-search" : ""}">
        <span class="dashboard-chat-conversation-empty-icon" aria-hidden="true">${isSearching ? chatSearchIconMarkup : chatNavIconMarkup}</span>
        <strong>${heading}</strong>
        <p>${escapeHtml(description)}</p>
        ${isSearching ? '<button type="button" data-dashboard-chat-search-clear>Clear search</button>' : ""}
      </div>`;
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
      messageSearchOpen = false,
      messageSearchQuery = "",
      messageSearchActiveIndex = 0,
      hasOlderMessages = false,
      historyLoading = false,
      advancedThreadTemplates = [],
      attachmentDraft = null,
      teamChatTitle = "Team Chat",
      teamChatLogoUrl = "",
      groupCreatorOpen = false,
      chatCreatorMode = "group",
      threadFilter = "all",
      threadSettingsDialog = null,
      firstUnreadMessageId = "",
      recentEmojis = [],
      detailsTab = "people",
    } = options;
    const isOpen = Boolean(state.isOpen);
    const showVoiceRecording = isOpen && isVoiceRecordingSupported();
    const activeThread = threads.find((thread) => thread.threadId === activeThreadId);
    const hasThreadMessages = messages.filter((message) =>
      message.threadId === activeThreadId && message.status !== "preview" &&
      !message.previewOnly && !message.metadata?.previewOnly
    );
    const headerSearchQuery = messageSearchOpen ? String(messageSearchQuery || "") : "";
    const normalizedMessageSearch = headerSearchQuery.trim().toLowerCase();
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
    const conversationMessages = historyLoading
      ? []
      : searchedMessages.slice(visibleSearchWindowStart, visibleSearchWindowStart + activeMessageLimit);
    const requestedFirstUnreadMessageId = normalizedMessageSearch ? "" : String(firstUnreadMessageId || getFirstUnreadMessageId(hasThreadMessages, currentUser)).trim();
    const visibleFirstUnreadMessageId = requestedFirstUnreadMessageId && conversationMessages.some((message) => String(message.id) === requestedFirstUnreadMessageId)
      ? requestedFirstUnreadMessageId
      : "";
    const pinnedMessages = getPinnedMessagesForThread(messages, activeThreadId);
    const latestThread = threads.find((thread) => thread.unreadCount) || getLatestThread(threads);
    const activeThreadLabel = activeThread?.label || teamChatTitle;
    const activeThreadStatus = isDirectConversation(activeThread) ? getThreadStatus(activeThread, users) : "";
    const activeThreadSubLabel = activeThread
      ? activeThreadStatus
      : "No messages";
    const headerParticipants = [activeThread?.participant].filter(Boolean);
    const headerClubLogoUrl = isTeamConversation(activeThread, activeThreadId) ? teamChatLogoUrl : "";
    const launcherThread = activeThread || latestThread;
    const launcherLabel = launcherThread?.label || teamChatTitle;
    const launcherUnreadDisplay = unreadCount > 99 ? "99+" : String(unreadCount);
    const launcherUnreadLabel = unreadCount
      ? `, ${unreadCount} unread chat message${unreadCount === 1 ? "" : "s"}`
      : "";
    const normalizedApiStatus = getStableDashboardChatApiDisplayStatus(normalizeDashboardChatApiStatus(apiStatus));
    const apiStatusBannerMarkup = renderDashboardChatApiStatusBanner(normalizedApiStatus, activeThreadId, escapeHtml);
    const directCreateUsers = users.filter((user) => isStaffChatRecipient(user) && user.id !== currentUser?.id);
    const normalizedChatCreatorMode = chatCreatorMode === "dm" ? "dm" : "group";
    const normalizedThreadFilter = getNormalizedThreadFilter(threadFilter);
    const inboxThreads = threads.filter(shouldShowThreadInInbox);
    const rooms = threads.filter((thread) => thread?.threadId && !isDirectConversation(thread));
    const filteredThreads = normalizedThreadFilter === "rooms"
      ? rooms
      : inboxThreads.filter((thread) => doesThreadMatchFilter(thread, normalizedThreadFilter));
    const threadFilterMarkup = renderThreadFilters(normalizedThreadFilter, inboxThreads, rooms.length);
    const conversationTrustMarkup = renderConversationTrustStrip({ status: normalizedApiStatus, activeThread, messages: hasThreadMessages, currentUser, users });
    const chatStatusOverlayMarkup = apiStatusBannerMarkup || conversationTrustMarkup
      ? `<div class="dashboard-chat-status-overlay" data-dashboard-chat-status-overlay>${apiStatusBannerMarkup}${conversationTrustMarkup}</div>`
      : "";
    const groupCreateOverlayMarkup = groupCreatorOpen
      ? `
          <div class="dashboard-chat-group-create-overlay" data-dashboard-chat-group-create-backdrop>
            <section id="dashboardChatGroupCreateDialog" class="dashboard-chat-group-create-card${normalizedChatCreatorMode === "group" ? " is-group-creation" : " is-direct-creation"}" role="dialog" aria-modal="true" aria-keyshortcuts="Escape" aria-labelledby="dashboardChatGroupCreateTitle" tabindex="-1">
              <header>
                <span>
                  <strong id="dashboardChatGroupCreateTitle">${normalizedChatCreatorMode === "dm" ? "New message" : "New group"}</strong>
                </span>
                ${normalizedChatCreatorMode === "dm" && directCreateUsers.length ? '<button type="button" class="dashboard-chat-create-group-link" data-dashboard-chat-open-group-creator>New group</button>' : ""}
                <button type="button" class="dashboard-chat-group-create-close" aria-controls="dashboardChatGroupCreateDialog" aria-label="${normalizedChatCreatorMode === "dm" ? "Close new chat dialog" : "Close new group dialog"}" title="${normalizedChatCreatorMode === "dm" ? "Close new chat dialog" : "Close new group dialog"}" data-dashboard-chat-group-create-close>×</button>
              </header>
              ${normalizedChatCreatorMode === "dm"
                ? renderDashboardChatDirectCreate({ users: directCreateUsers, escapeHtml, formatUserName, renderPresenceAvatar, findExistingThread: (user) => getDirectThreadForUser(user, threads, currentUser) })
                : renderDashboardChatGroupCreateForm({ users: directCreateUsers, groupNameMinLength, escapeHtml, formatUserName, renderPresenceAvatar, searchIconMarkup: chatSearchIconMarkup })}
            </section>
          </div>
        `
      : "";
    const newMessageButtonMarkup = directCreateUsers.length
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
      { key: "hearts", label: "Hearts", emojis: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🤍", "🫶"] },
      { key: "football", label: "Football", emojis: ["⚽", "🏆", "🎯", "💯", "⭐", "🔥", "🎉", "✅", "🚀", "🥇", "📋", "⏱️"] },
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
    const launcherActionLabel = /\bchat\b/i.test(trimmedLauncherLabel)
      ? `Open ${trimmedLauncherLabel}${launcherUnreadLabel}`
      : `Open chat with ${trimmedLauncherLabel}${launcherUnreadLabel}`;
    const widgetDialogLabel = /\bchat$/i.test(trimmedLauncherLabel)
      ? `${trimmedLauncherLabel} panel`
      : `${trimmedLauncherLabel} chat panel`;
    const widgetDialogAttributes = isOpen
      ? ` role="dialog" aria-modal="false" aria-keyshortcuts="Escape" aria-label="${escapeHtml(widgetDialogLabel)}"`
      : "";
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
          <details class="dashboard-chat-notification-diagnostics" data-dashboard-chat-notification-diagnostics>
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
                ${renderThreadAvatarStack(activeThread, headerParticipants, headerClubLogoUrl)}
                <span class="dashboard-chat-widget-title-copy dashboard-chat-header-desktop-label">
                  <span>${escapeHtml(activeThreadLabel)}</span>
                  ${activeThreadStatus ? `<small>${escapeHtml(activeThreadStatus)}</small>` : ""}
                </span>
                <span class="dashboard-chat-widget-title-copy dashboard-chat-header-mobile-label is-inbox">
                  <span>Chats</span>
                  <small>${escapeHtml(mobileInboxSubLabel)}</small>
                </span>
                <span class="dashboard-chat-widget-title-copy dashboard-chat-header-mobile-label is-conversation">
                  <span>${escapeHtml(activeThreadLabel)}</span>
                  ${activeThreadSubLabel ? `<small>${escapeHtml(activeThreadSubLabel)}</small>` : ""}
                </span>
              </div>
              <div class="dashboard-chat-widget-actions">
                <details class="dashboard-chat-more-menu">
                  <summary aria-label="Open chat menu"><span class="dashboard-chat-action-icon" aria-hidden="true">&#8230;</span></summary>
                  <div class="dashboard-chat-more-menu-panel">
                    ${!isDirectConversation(activeThread) ? '<button type="button" class="dashboard-chat-more-action" data-dashboard-chat-open-people>People</button>' : ""}
                    <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-open-shared>Shared items</button>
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
            <button type="button" class="dashboard-chat-launcher" data-dashboard-chat-widget-toggle aria-expanded="false" aria-controls="dashboardChatWidgetRoot" aria-haspopup="dialog" aria-label="${escapeHtml(launcherActionLabel)}" title="${escapeHtml(launcherActionLabel)}">
              <span class="dashboard-chat-launcher-icon" aria-hidden="true">
                ${chatNavIconMarkup}
              </span>
              <span class="dashboard-chat-launcher-label" aria-hidden="true">Chat</span>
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
      ${isOpen && detailsOpen ? renderThreadDetailsPanel({ activeThread, activeThreadId, currentUser, users, messages, pinnedMessages, notificationState, notificationDiagnosticsMarkup, detailsTab }) : ""}
      <div class="dashboard-chat-widget-body">
        <section class="dashboard-chat-thread-list" aria-label="Chat threads">
          <div class="dashboard-chat-inbox-head">
            <div>
              <strong>Inbox</strong>
            </div>
            ${newMessageButtonMarkup}
            <div class="dashboard-chat-inbox-search">
              ${chatSearchIconMarkup}
              <input
                type="search"
                data-dashboard-chat-filter
                autocomplete="off"
                placeholder="Search"
                aria-label="Search chat threads"
              />
            </div>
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
                      thread.unreadCount,
                      teamChatLogoUrl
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
          ${isOpen ? renderConversationSearch(headerSearchQuery, searchMatchCount, searchActiveMatchIndex, messageSearchOpen) : ""}
          ${chatStatusOverlayMarkup}
          ${renderPinnedMessages(pinnedMessages, users, currentUser)}
          ${visibleFirstUnreadMessageId ? `<button type="button" class="dashboard-chat-unread-jump" data-dashboard-chat-jump-unread="${escapeHtml(activeThreadId)}">Jump to unread</button>` : ""}
          <div class="dashboard-chat-list" id="dashboardChatMessageList" data-dashboard-chat-list data-dashboard-chat-active-thread="${escapeHtml(activeThreadId)}" aria-live="polite"${historyLoading ? ' aria-busy="true"' : ""}>
            ${hasOlderMessages && !historyLoading && !normalizedMessageSearch ? `<button type="button" class="dashboard-chat-load-more" data-dashboard-chat-load-earlier="${escapeHtml(activeThreadId)}">Load earlier</button>` : ""}
            ${historyLoading
              ? '<div class="dashboard-chat-history-loading" data-dashboard-chat-history-loading role="status">Loading messages…</div>'
              : conversationMessages.length
                ? renderMessagesWithDateSeparators(conversationMessages, users, currentUser, { searchQuery: normalizedMessageSearch, activeSearchMatchId, firstUnreadMessageId: visibleFirstUnreadMessageId })
                : renderConversationEmptyState(activeThread, activeThreadLabel, Boolean(normalizedMessageSearch))}
          </div>
          ${replyComposerMarkup}
          ${attachmentDraftMarkup}
          ${isOpen ? `
            <div class="dashboard-chat-typing" data-dashboard-chat-typing role="status">
              <div data-dashboard-chat-typing-dots aria-hidden="true" hidden><i></i><i></i><i></i></div>
              <small data-dashboard-chat-typing-text></small>
            </div>
          ` : ""}
          <form class="dashboard-chat-form" data-dashboard-chat-form${attachmentDraft ? " data-dashboard-chat-attachment-draft" : ""}${attachmentDraft?.status === "uploaded" ? " data-dashboard-chat-attachment-ready" : ""}>
            <details class="dashboard-chat-attachment-menu dashboard-chat-more-menu dashboard-chat-compose-more">
              <summary class="dashboard-chat-attachment-button" aria-label="Add attachment" title="Add attachment">
                <span aria-hidden="true">+</span>
              </summary>
              <div class="dashboard-chat-more-menu-panel dashboard-chat-compose-more-panel" role="group" aria-label="Add attachment">
                <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-attachment-trigger="document">
                  ${renderAttachmentMenuIcon("document")}<span>Attach document</span>
                </button>
                <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-attachment-trigger="image">
                  ${renderAttachmentMenuIcon("image")}<span>Upload image</span>
                </button>
                <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-take-photo>
                  ${renderAttachmentMenuIcon("camera")}<span>Take photo</span>
                </button>
              </div>
            </details>
            <input type="file" data-dashboard-chat-attachment-input hidden />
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
              ${emojiPickerMarkup}
              ${mentionPickerMarkup}
            </div>
            ${showVoiceRecording ? `<button type="button" class="dashboard-chat-record-voice" data-dashboard-chat-record-voice aria-label="Record voice message" title="Record voice message"${attachmentDraft ? " hidden" : ""}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="9" y="3" width="6" height="12" rx="3" />
                <path d="M5.5 11.5v.5a6.5 6.5 0 0 0 13 0v-.5M12 18.5V22" />
              </svg>
            </button>` : ""}
            <button type="submit" aria-label="Send message" title="Send message"${showVoiceRecording && !attachmentDraft ? " hidden" : ""}${attachmentDraft?.status !== "uploaded" ? " disabled" : ""}>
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
