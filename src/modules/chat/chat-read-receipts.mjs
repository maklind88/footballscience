export function createChatReadReceipts({
  dashboardChatTeamThreadId, canFallbackDashboardChatApiResult, getCurrentPlatformUser,
  getDashboardChatThreads, setDashboardChatThreads, logDashboardChatApiFailure,
  normalizeDashboardApiMessage, normalizeDashboardChatThreadId, normalizeDashboardMessage,
  readDashboardMessages, renderDashboardChatWidget, sendDashboardChatApiAction,
  writeDashboardMessages,
}) {
  const dashboardChatApiReadReceiptSyncSignatures = new Set();

  function markDashboardChatApiThreadRead(threadId) {
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    if (!normalizedThreadId) {
      return;
    }
    const nextThreads = getDashboardChatThreads().map((thread) =>
      thread.threadId === normalizedThreadId
        ? {
            ...thread,
            unreadCount: 0,
            lastReadAt: new Date().toISOString(),
          }
        : thread
    );
    setDashboardChatThreads(nextThreads);
  }

  function queueDashboardChatReadReceiptApiFromPayload(threadId, messages = readDashboardMessages()) {
    const currentUser = getCurrentPlatformUser();
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    const latestMessage = [...messages]
      .reverse()
      .find((message) => message.threadId === normalizedThreadId && message.status !== "pending" && message.status !== "failed");
    const currentThreads = getDashboardChatThreads();
    const apiThread = currentThreads.find((thread) => thread.threadId === normalizedThreadId) || null;
    const apiLastMessage = apiThread?.lastMessage ? normalizeDashboardApiMessage(apiThread.lastMessage, apiThread) : null;
    const latestMessageId = String(latestMessage?.id || apiLastMessage?.id || apiThread?.lastMessageId || "").trim();
    if (!currentUser?.id || !latestMessageId) {
      return;
    }
    const signature = `${currentUser.id}:${normalizedThreadId}:${latestMessageId}`;
    if (dashboardChatApiReadReceiptSyncSignatures.has(signature)) {
      return;
    }
    if (dashboardChatApiReadReceiptSyncSignatures.size > 250) {
      dashboardChatApiReadReceiptSyncSignatures.clear();
    }
    dashboardChatApiReadReceiptSyncSignatures.add(signature);
    void sendDashboardChatApiAction({
      action: "markThreadRead",
      threadId: normalizedThreadId,
      lastReadMessageId: latestMessageId,
    }).then((result) => {
      if (result.ok) {
        markDashboardChatApiThreadRead(normalizedThreadId);
        renderDashboardChatWidget();
        return;
      }
      if (!canFallbackDashboardChatApiResult(result)) {
        dashboardChatApiReadReceiptSyncSignatures.delete(signature);
        logDashboardChatApiFailure("markThreadRead", result);
      }
    });
  }

  function markDashboardMessagesReadForCurrentUser(messages = readDashboardMessages(), threadId = null) {
    const currentUser = getCurrentPlatformUser();
    if (!currentUser) {
      return messages;
    }
    const normalizedThreadId = threadId ? normalizeDashboardChatThreadId(threadId, null) : null;
    let changed = false;
    const nextMessages = messages.map((message) => {
      if (normalizedThreadId && message.threadId !== normalizedThreadId) {
        return message;
      }
      if (message.userId === currentUser.id || message.readBy.includes(currentUser.id)) {
        return message;
      }
      changed = true;
      return normalizeDashboardMessage({
        ...message,
        readBy: [...message.readBy, currentUser.id],
      });
    });

    if (changed) {
      writeDashboardMessages(nextMessages);
      if (normalizedThreadId) {
        markDashboardChatApiThreadRead(normalizedThreadId);
        queueDashboardChatReadReceiptApiFromPayload(normalizedThreadId, nextMessages);
      }
    } else if (normalizedThreadId) {
      markDashboardChatApiThreadRead(normalizedThreadId);
      queueDashboardChatReadReceiptApiFromPayload(normalizedThreadId, nextMessages);
    }
    return nextMessages;
  }

  return {
    markDashboardChatApiThreadRead, queueDashboardChatReadReceiptApiFromPayload,
    markDashboardMessagesReadForCurrentUser,
  };
}
