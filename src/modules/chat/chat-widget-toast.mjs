import { createStaffChatVisibility } from "./chat-staff-visibility.mjs";

export function createChatWidgetToast({
  dashboardChatTeamThreadId, getDashboardApiThreads, readDashboardMessages,
  isDashboardChatThreadActivelyViewed, readDashboardChatWidgetNotificationState,
  readDashboardChatWidgetState, readDashboardChatWidgetNotificationCursor,
  writeDashboardChatWidgetNotificationCursor, getCurrentPlatformUser, getPlatformUsers,
  dashboardChatThreadSettings, normalizeDashboardChatThreadId, normalizeDashboardApiMessage,
  getDashboardMessageCreatedAtMs, formatDashboardChatThreadLabel,
  markDashboardChatWidgetNotificationSeenForThread, formatUserName, sendBrowserNotification, ui, win,
  isDashboardChatPreviewMessage,
}) {
  let dashboardChatWidgetToastTimer = null;
  let dashboardChatWidgetToastState = null;

  function setDashboardChatWidgetToastDataset(element, toastState) {
    if (!element) {
      return;
    }
    element.dataset.dashboardChatToastThread = toastState.threadId;
    if (toastState.messageId) {
      element.dataset.dashboardChatToastMessage = toastState.messageId;
    } else {
      delete element.dataset.dashboardChatToastMessage;
    }
  }

  function clearDashboardChatWidgetToastDataset(element) {
    if (!element) {
      return;
    }
    delete element.dataset.dashboardChatToastThread;
    delete element.dataset.dashboardChatToastMessage;
  }

  function applyDashboardChatWidgetToastState(root, toastState) {
    const toastRoot = root?.querySelector?.("[data-dashboard-chat-widget-toast]");
    if (!toastRoot || !toastState?.text || !toastState.visible) {
      return false;
    }

    const toastOpenButton = toastRoot.querySelector?.("[data-dashboard-chat-toast-open]");
    const toastDismissButton = toastRoot.querySelector?.("[data-dashboard-chat-toast-dismiss]") || null;
    const toastBrand = toastOpenButton?.querySelector?.("[data-dashboard-chat-toast-brand]");
    const toastText = toastOpenButton?.querySelector?.("[data-dashboard-chat-toast-text]");
    if (!toastText) {
      return false;
    }
    const context = toastOpenButton.querySelector("[data-dashboard-chat-toast-context]");
    const split = Boolean(context && toastState.messageId && toastState.heading && toastState.context);
    toastText.textContent = split ? toastState.heading : toastState.text;
    if (context) {
      context.textContent = split ? toastState.context : "";
      context.hidden = !split;
      if (split) toastOpenButton.setAttribute("aria-label", toastState.text);
      else toastOpenButton.removeAttribute("aria-label");
    }
    if (toastBrand) {
      toastBrand.hidden = !toastState.messageId;
    }
    toastOpenButton.hidden = false;
    if (toastDismissButton) {
      toastDismissButton.hidden = false;
    }
    setDashboardChatWidgetToastDataset(toastRoot, toastState);
    setDashboardChatWidgetToastDataset(toastOpenButton, toastState);
    setDashboardChatWidgetToastDataset(toastDismissButton, toastState);
    toastRoot.hidden = false;
    return true;
  }

  function showDashboardChatWidgetToast(messageText, threadId = dashboardChatTeamThreadId, options = {}) {
    const root = ui.dashboardChatWidgetRoot;
    if (!root) {
      return;
    }

    if (dashboardChatWidgetToastTimer) {
      win.clearTimeout(dashboardChatWidgetToastTimer);
      dashboardChatWidgetToastTimer = null;
    }

    const toastState = {
      text: String(messageText || "").trim(),
      heading: options?.heading,
      context: options?.context,
      createdAt: Date.now(),
      threadId: normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId),
      message: options?.message || null,
      messageId: String(options?.message?.id || "").trim(),
      visible: true,
    };

    dashboardChatWidgetToastState = toastState;

    if (!applyDashboardChatWidgetToastState(root, toastState)) {
      return;
    }

    dashboardChatWidgetToastTimer = win.setTimeout(() => {
      const currentToastRoot = root.querySelector("[data-dashboard-chat-widget-toast]");
      if (currentToastRoot) {
        currentToastRoot.hidden = true;
      }
      if (dashboardChatWidgetToastState === toastState) {
        dashboardChatWidgetToastState = { ...toastState, visible: false };
      }
      dashboardChatWidgetToastTimer = null;
    }, 3900);
  }

  function hideDashboardChatWidgetToast() {
    const root = ui.dashboardChatWidgetRoot;
    if (!root) {
      return;
    }

    const toastRoot = root.querySelector("[data-dashboard-chat-widget-toast]");
    if (toastRoot) {
      const toastOpenButton = toastRoot.querySelector?.("[data-dashboard-chat-toast-open]");
      const toastDismissButton = toastRoot.querySelector?.("[data-dashboard-chat-toast-dismiss]") || null;
      const toastText = toastOpenButton?.querySelector?.("[data-dashboard-chat-toast-text]");
      const context = toastOpenButton?.querySelector?.("[data-dashboard-chat-toast-context]");
      if (context) {
        context.hidden = true;
        context.textContent = "";
        toastOpenButton.removeAttribute("aria-label");
      }
      const toastBrand = toastOpenButton?.querySelector?.("[data-dashboard-chat-toast-brand]");
      toastRoot.hidden = true;
      if (toastText) toastText.textContent = "";
      if (toastBrand) toastBrand.hidden = true;
      clearDashboardChatWidgetToastDataset(toastRoot);
      clearDashboardChatWidgetToastDataset(toastOpenButton);
      clearDashboardChatWidgetToastDataset(toastDismissButton);
    }

    if (dashboardChatWidgetToastTimer) {
      win.clearTimeout(dashboardChatWidgetToastTimer);
      dashboardChatWidgetToastTimer = null;
    }

    dashboardChatWidgetToastState = null;
  }

  function dismissDashboardChatWidgetToast() {
    const toastState = dashboardChatWidgetToastState;
    if (toastState?.message?.id) {
      writeDashboardChatWidgetNotificationCursorForMessage(toastState.message);
      markDashboardChatWidgetNotificationSeenForThread?.(toastState.threadId, toastState.message);
    } else if (toastState?.threadId) {
      markDashboardChatWidgetNotificationSeenForThread?.(toastState.threadId);
    }
    hideDashboardChatWidgetToast();
  }

  function lastReceivedMessageId(messages, threadId) {
    return messages.findLast((message) => message.threadId === threadId &&
      !isDashboardChatPreviewMessage(message) && !message.isDeleted &&
      !["pending", "failed", "deleted"].includes(message.status))?.id;
  }

  function isDashboardChatNotificationCursorCurrentForMessage(cursor = {}, message = {}) {
    if (!cursor || !message?.id) {
      return false;
    }
    const messageThreadId = normalizeDashboardChatThreadId(message.threadId, dashboardChatTeamThreadId);
    const cursorThreadId = normalizeDashboardChatThreadId(cursor.threadId, "");
    const messageId = String(message.id || "").trim();
    const cursorMessageId = String(cursor.lastMessageId || "").trim();
    if (cursorThreadId === messageThreadId && cursorMessageId === messageId) {
      return true;
    }
    const messageCreatedAtMs = Number(getDashboardMessageCreatedAtMs(message) || 0) || 0;
    const cursorSeenAt = Number(cursor.seenAt || 0) || 0;
    const cursorMessageCreatedAtMs = Number(cursor.messageCreatedAtMs || 0) || 0;
    return Boolean(
      cursorThreadId === messageThreadId &&
        messageCreatedAtMs > 0 &&
        (cursorSeenAt >= messageCreatedAtMs || cursorMessageCreatedAtMs >= messageCreatedAtMs)
    );
  }

  function writeDashboardChatWidgetNotificationCursorForMessage(message = {}) {
    if (!message?.id) {
      return;
    }

    const threadId = normalizeDashboardChatThreadId(message.threadId, dashboardChatTeamThreadId);
    writeDashboardChatWidgetNotificationCursor({
      lastMessageId: message.id,
      seenAt: Date.now(),
      userId: message.userId,
      threadId,
      messageCreatedAtMs: getDashboardMessageCreatedAtMs(message),
    });
  }

  function syncDashboardChatWidgetNotificationCursor() {
    const currentUser = getCurrentPlatformUser();
    if (!currentUser) {
      return;
    }

    const state = readDashboardChatWidgetState();
    const notifications = readDashboardChatWidgetNotificationState();
    const normalizedActiveThreadId = normalizeDashboardChatThreadId(state.selectedThreadId, dashboardChatTeamThreadId);
    const apiThreads = getDashboardApiThreads?.() || [];
    const users = getPlatformUsers();
    const visibility = createStaffChatVisibility(users, apiThreads);
    const messages = readDashboardMessages().filter(visibility.allowsMessage);
    const activeThreadApi = apiThreads.find((thread) => thread.threadId === normalizedActiveThreadId) || null;
    const activeThreadApiLastMessage = activeThreadApi?.lastMessage
      ? normalizeDashboardApiMessage(activeThreadApi.lastMessage, activeThreadApi)
      : null;
    const isSettledVisibleMessage = (message) => {
      const status = String(message?.status || "sent").trim().toLowerCase();
      return Boolean(message?.id && message?.text && status !== "pending" && status !== "failed" && status !== "deleted");
    };
    const newestMessage = (sourceMessages = []) =>
      sourceMessages
        .filter(isSettledVisibleMessage)
        .sort((first, second) => getDashboardMessageCreatedAtMs(second) - getDashboardMessageCreatedAtMs(first))[0] || null;
    const activeThreadLastMessage =
      newestMessage(messages.filter((message) => message.threadId === normalizedActiveThreadId)) ||
      activeThreadApiLastMessage ||
      (activeThreadApi?.lastMessageId ? { id: activeThreadApi.lastMessageId, userId: "", threadId: normalizedActiveThreadId } : null);
    const currentCursor = readDashboardChatWidgetNotificationCursor();
    const activeThreadCursor = currentCursor?.threads?.[activeThreadLastMessage?.threadId] || {};

    if (
      activeThreadLastMessage &&
      isDashboardChatThreadActivelyViewed(activeThreadLastMessage.threadId)
    ) {
      if (
        !isDashboardChatNotificationCursorCurrentForMessage(activeThreadCursor, activeThreadLastMessage)
      ) {
        writeDashboardChatWidgetNotificationCursorForMessage(activeThreadLastMessage);
      }
      if (dashboardChatWidgetToastState?.threadId === activeThreadLastMessage.threadId) {
        hideDashboardChatWidgetToast();
      }
    }

    if (!notifications?.enabled) {
      return;
    }

    const latestMessage = newestMessage(messages.filter((message) => message.userId !== currentUser.id));
    const latestApiThreadMessage = apiThreads
      .map((thread) => (thread.lastMessage ? normalizeDashboardApiMessage(thread.lastMessage, thread) : null))
      .filter((message) => message && message.userId !== currentUser.id && visibility.allowsMessage(message))
      .sort((first, second) => getDashboardMessageCreatedAtMs(second) - getDashboardMessageCreatedAtMs(first))[0] || null;
    const latestVisibleMessage =
      [latestMessage, latestApiThreadMessage]
        .filter(Boolean)
        .sort((first, second) => getDashboardMessageCreatedAtMs(second) - getDashboardMessageCreatedAtMs(first))[0] || null;

    if (!latestVisibleMessage) {
      return;
    }

    const latestCursorState = readDashboardChatWidgetNotificationCursor();
    const cursor = latestCursorState?.threads?.[latestVisibleMessage.threadId] || latestCursorState;
    if (isDashboardChatNotificationCursorCurrentForMessage(cursor, latestVisibleMessage)) {
      return;
    }

    if (isDashboardChatThreadActivelyViewed(latestVisibleMessage.threadId)) {
      writeDashboardChatWidgetNotificationCursorForMessage(latestVisibleMessage);
      markDashboardChatWidgetNotificationSeenForThread?.(latestVisibleMessage.threadId, latestVisibleMessage);
      if (dashboardChatWidgetToastState?.threadId === latestVisibleMessage.threadId) {
        hideDashboardChatWidgetToast();
      }
      return;
    }

    const currentSettings = dashboardChatThreadSettings || { get: () => ({ muted: false }) };
    const muted = currentSettings?.get?.(latestVisibleMessage.threadId)?.muted;
    if (muted) {
      return;
    }

    const sender = users?.find((entry) => entry.id === latestVisibleMessage.userId);
    const senderName = formatUserName(sender ?? latestVisibleMessage.author ?? { firstName: "Team", lastName: "Member" });
    const threadName = formatDashboardChatThreadLabel(latestVisibleMessage.threadId, currentUser, users);
    const mentionedCurrentUser = Array.isArray(latestVisibleMessage.mentionedUserIds) && latestVisibleMessage.mentionedUserIds.includes(currentUser.id);

    if (notifications.level === "mentions" && !mentionedCurrentUser) {
      return;
    }

    const heading = mentionedCurrentUser ? `${senderName} mentioned you` : `New message from ${senderName}`;
    showDashboardChatWidgetToast(
      `${heading} in ${threadName}`,
      latestVisibleMessage.threadId,
      { message: latestVisibleMessage, heading, context: threadName === senderName ? "Direct message" : threadName }
    );
    sendBrowserNotification({
      title: heading,
      body: threadName,
      threadId: latestVisibleMessage.threadId,
      messageId: latestVisibleMessage.id,
    });
    writeDashboardChatWidgetNotificationCursorForMessage(latestVisibleMessage);
    markDashboardChatWidgetNotificationSeenForThread?.(latestVisibleMessage.threadId, latestVisibleMessage);
  }

  function getDashboardChatWidgetToastState() {
    return dashboardChatWidgetToastState;
  }

  return {
    getDashboardChatWidgetToastState, applyDashboardChatWidgetToastState, showDashboardChatWidgetToast,
    hideDashboardChatWidgetToast, dismissDashboardChatWidgetToast, lastReceivedMessageId,
    syncDashboardChatWidgetNotificationCursor,
  };
}
