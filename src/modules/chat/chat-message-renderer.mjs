import { renderBlink } from "./chat-blink.mjs";
import { getDashboardChatMessageDisplayText } from "./chat-attachment-renderer.mjs";
import {
  dateSeparatorKey, formatDateSeparator, shouldGroupWithPreviousMessage, getMessageBubbleTimeLabel,
  shouldRenderDashboardChatApiStatus,
} from "./chat-message-format.mjs";

export function createChatMessageRenderer({
  escapeHtml, formatUserName, formatTime, normalizePriority, renderPresenceAvatar,
  renderMessageStatus, renderMessageText, renderMessageReactions, renderMessageAttachments,
  renderReplyReference, getMessageById, canDeleteMessage, canPinMessage, getThreadStatus,
}) {
  function getChatSyncTrustLabel(status = {}) {
    if (status.key === "ready" || status.key === "syncing") {
      return "Synced";
    }
    if (status.key === "idle") {
      return "Sync pending";
    }
    return status.retryable ? "Retry sync" : status.label || "Sync needs attention";
  }

  function getConversationDeliveryFailure(messages, currentUser) {
    const currentUserId = String(currentUser?.id || "").trim();
    if (!currentUserId) {
      return null;
    }
    const failedMessages = messages.filter((message) => {
      const status = String(message?.status || "").trim().toLowerCase();
      return (
        status === "failed" &&
        !message.isDeleted &&
        String(message.userId || "").trim() === currentUserId
      );
    });
    if (!failedMessages.length) {
      return null;
    }
    return {
      label: `${failedMessages.length} not sent`,
      detail: failedMessages.length === 1 ? "Retry the failed message." : "Retry the latest failed message.",
      retryMessageId: failedMessages.at(-1).id || "",
    };
  }

  function renderConversationTrustStrip({ status = {}, activeThread = null, messages = [], currentUser = {}, users = [] } = {}) {
    const deliveryFailure = getConversationDeliveryFailure(messages, currentUser);
    if (!deliveryFailure && !shouldRenderDashboardChatApiStatus(status)) {
      return "";
    }
    const retryMessageId = escapeHtml(deliveryFailure?.retryMessageId || "");
    const deliveryRetryMarkup = retryMessageId
      ? `<button type="button" data-dashboard-retry-message="${retryMessageId}" data-dashboard-chat-delivery-retry="${retryMessageId}">Retry</button>`
      : "";
    const messageCount = Number(activeThread?.messageCount || messages.length || 0) || 0;
    const contextLabel = activeThread
      ? `${messageCount} message${messageCount === 1 ? "" : "s"} - ${getThreadStatus(activeThread, users)}`
      : "No active conversation";
    return `
      <section class="dashboard-chat-sync-status dashboard-chat-trust-strip is-${escapeHtml(status.key || "idle")}" data-dashboard-chat-trust role="status" aria-live="polite" aria-atomic="true">
        <span class="dashboard-chat-sync-status-dot" aria-hidden="true"></span>
        <span class="dashboard-chat-sync-status-copy">
          <strong data-dashboard-chat-trust-sync>${escapeHtml(getChatSyncTrustLabel(status))}</strong>
          <small data-dashboard-chat-trust-context>${escapeHtml(contextLabel)}</small>
        </span>
        ${
          deliveryFailure
            ? `<span class="dashboard-chat-delivery-pill is-failed" data-dashboard-chat-delivery-state="failed" aria-label="${escapeHtml(`${deliveryFailure.label}. ${deliveryFailure.detail}`)}">
                <strong data-dashboard-chat-trust-delivery>${escapeHtml(deliveryFailure.label)}</strong>
                <small data-dashboard-chat-trust-delivery-detail>${escapeHtml(deliveryFailure.detail)}</small>
                ${deliveryRetryMarkup}
              </span>`
            : ""
        }
      </section>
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
    const blink = renderBlink(message, isOwn, escapeHtml);
    const canEditChat = !isPreviewOnly && isOwn && canDeleteForMe && !blink;
    const hasMessageText = Boolean(String(message.text || "").trim());
    const displayMessageText = getDashboardChatMessageDisplayText(message);
    const canCreateTask = canDeleteForMe && hasMessageText && !blink;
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
        ${blink || (displayMessageText ? `<p>${renderMessageText(message, users, { searchQuery })}</p>${renderMessageLinkPreview(message)}` : "")}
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

  return { renderConversationTrustStrip, renderMessage, renderMessagesWithDateSeparators };
}
