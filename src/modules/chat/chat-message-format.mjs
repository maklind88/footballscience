export const chatSearchIconMarkup = `<svg class="dashboard-chat-search-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="10.8" cy="10.8" r="5.5"></circle><path d="m15 15 4 4"></path></svg>`;
export const chatNavIconMarkup = `
  <svg viewBox="0 0 24 24" focusable="false">
    <path d="M12 3.25c-5.25 0-9.5 3.58-9.5 8 0 2.36 1.21 4.47 3.13 5.94-.07 1.3-.55 2.49-1.38 3.56 2.07-.09 3.9-.78 5.29-1.77.79.18 1.61.27 2.46.27 5.25 0 9.5-3.58 9.5-8s-4.25-8-9.5-8Z"></path>
    <g fill="currentColor" stroke="none">
      <circle cx="7.75" cy="11.25" r="1.2"/>
      <circle cx="12" cy="11.25" r="1.2"/>
      <circle cx="16.25" cy="11.25" r="1.2"/>
    </g>
  </svg>
`;

export function defaultEscapeHtml(value) {
  return String(value ?? "");
}

export function defaultFormatUserName(user = {}) {
  return [user?.firstName || user?.first_name, user?.lastName || user?.last_name].filter(Boolean).join(" ") || "Staff";
}

export function defaultNormalizePriority(value, priorityOptions = []) {
  const priority = String(value || "normal").trim().toLowerCase();
  return priorityOptions.some((option) => option.key === priority) ? priority : "normal";
}

export function parseThreadActivityTime(thread = {}) {
  const time = Date.parse(thread.lastActivityAt || thread.lastMessage?.createdAt || thread.apiThread?.lastMessageAt || thread.apiThread?.createdAt || "");
  return Number.isFinite(time) ? time : 0;
}

export function dateSeparatorKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function formatDateSeparator(value) {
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

export function shouldGroupWithPreviousMessage(message = {}, previousMessage = null, currentDateKey = "", previousDateKey = "", currentUser = null) {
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

export function getMessageBubbleTimeLabel(value, fullLabel = "") {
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

export function getThreadTimeLabel(value, fullLabel) {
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

export function getFirstUnreadMessageId(messages = [], currentUser = null) {
  return String((Array.isArray(messages) ? messages : []).find((message) => isUnreadForCurrentUser(message, currentUser))?.id || "");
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
        if (!part.startsWith("@") || !getMentionUserIdsForToken(part.slice(1), users, message.userId, message.threadId).length) {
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

export function normalizeDashboardChatApiStatus(apiStatus = {}) {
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

export function shouldRenderDashboardChatApiStatus(status = {}) {
  return Boolean(status && !["idle", "ready", "syncing"].includes(status.key));
}

export function getStableDashboardChatApiDisplayStatus(status = {}) {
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

export function renderDashboardChatApiStatusBanner(status = {}, activeThreadId = "", escapeHtml = defaultEscapeHtml) {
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

export function defaultRenderMessageText(message = {}, options = {}, escapeHtml = defaultEscapeHtml) {
  return renderDashboardChatTextPartWithSearchHighlight(message?.text, options.searchQuery, escapeHtml);
}
