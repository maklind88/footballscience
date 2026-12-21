export function createChatApiHistory({
  dashboardChatTeamThreadId, normalizeDashboardChatThreadId, dashboardChatApiPageLimit,
  canFallbackDashboardChatApiResult, fetchDashboardChatApi, getDashboardChatThreadTypeForApi,
  renderDashboardChatWidget, logDashboardChatApiFailure, initialHistoryRequests, getPagination,
  getOldestPayloadMessageCursor, setChatApiSyncingStatus, setChatApiResultStatus, markThreadHydrated,
  unmarkThreadHydrated, getDashboardChatPayloadThread, getDashboardChatPayloadMessages,
  applyDashboardChatApiPayload, refreshDashboardChatFromApi,
}) {
  function isDashboardChatHistoryLoading(threadId) {
    return initialHistoryRequests.has(threadId);
  }

  async function fetchDashboardChatHistory(threadId, options) {
    const initialCursor = getPagination()[threadId];
    const query = {
      threadId,
      threadType: getDashboardChatThreadTypeForApi(threadId),
      limit: options.limit || dashboardChatApiPageLimit,
      __activeChatRead: true,
      ...(options.forceNetwork ? { __forceNetwork: true } : {}),
    };

    if (options.cursor) {
      query.cursor = options.cursor;
    }

    if (options.search) {
      query.search = options.search;
      delete query.threadId;
    }

    const isSearch = Boolean(options.search);
    if (!isSearch) setChatApiSyncingStatus("messages");
    const result = await fetchDashboardChatApi(query);
    if (options.isCurrentSearch && !options.isCurrentSearch()) {
      return { ...result, superseded: true };
    }
    if (!isSearch) setChatApiResultStatus(result, "messages");
    if (!result.ok) {
      if (!isSearch) unmarkThreadHydrated(threadId);
      if (!canFallbackDashboardChatApiResult(result)) {
        logDashboardChatApiFailure("load", result);
      }
      if (!options.deferRender) renderDashboardChatWidget();
      return result;
    }

    const payload = result.result || {};
    const payloadMessages = getDashboardChatPayloadMessages(payload, { threadId, search: options.search });
    const payloadThread = getDashboardChatPayloadThread(payload, { threadId });
    const payloadThreadMessageCount = Number(payloadThread?.messageCount || payloadThread?.message_count || 0) || 0;
    const requestedMessageLimit = Math.max(1, Number(options.limit || dashboardChatApiPageLimit) || dashboardChatApiPageLimit);
    const expectedInitialPayloadCount = payloadThreadMessageCount
      ? Math.min(payloadThreadMessageCount, requestedMessageLimit)
      : 0;
    const payloadHasIncompleteInitialHistory = Boolean(
      !options.cursor &&
        !options.search &&
        payloadMessages.length &&
        expectedInitialPayloadCount &&
        payloadMessages.length < expectedInitialPayloadCount
    );
    const recoveryCursor = payloadHasIncompleteInitialHistory
      ? String(payload.nextCursor || getOldestPayloadMessageCursor(payloadMessages) || "").trim()
      : "";
    const payloadHasCompleteInitialHistory = Boolean(
      payloadMessages.length &&
        (!expectedInitialPayloadCount || payloadMessages.length >= expectedInitialPayloadCount)
    );
    const payloadThreadHasServerActivity = Boolean(
      payloadThread &&
        (
          payloadThreadMessageCount > 0 ||
          payloadThread.lastMessage ||
          payloadThread.last_message ||
          payloadThread.lastMessageId ||
          payloadThread.last_message_id ||
          payloadThread.lastMessageAt ||
          payloadThread.last_message_at
        )
    );

    const cursorAdvanced = !options.cursor && !isSearch && getPagination()[threadId] !== initialCursor;
    applyDashboardChatApiPayload(payload, {
      threadId,
      replaceThread: !options.cursor && !isSearch,
      keepThread: payloadHasIncompleteInitialHistory || cursorAdvanced,
      preserveCursor: cursorAdvanced,
      nextCursorFallback: recoveryCursor || undefined,
    });

    if (!isSearch) {
      if (payloadHasCompleteInitialHistory || !payloadThreadHasServerActivity || options.cursor) {
        markThreadHydrated(threadId);
      } else {
        unmarkThreadHydrated(threadId);
      }
    }
    if (!options.deferRender) renderDashboardChatWidget();
    if (recoveryCursor && !cursorAdvanced && options.autoLoadOlder !== false) {
      const recoveryResult = await refreshDashboardChatFromApi({
        threadId,
        cursor: recoveryCursor,
        forceNetwork: options.forceNetwork,
        deferRender: options.deferRender,
        autoLoadOlder: false,
      });
      return {
        ...result,
        recoveredOlderHistory: Boolean(recoveryResult?.ok),
        olderResult: recoveryResult,
      };
    }
    return result;
  }

  let dashboardChatPageScroll = false;

  async function loadOlderDashboardChatMessagesWithApi(threadId) {
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    const cursor = getPagination()[normalizedThreadId];
    if (!cursor) {
      return null;
    }
    dashboardChatPageScroll = true;
    return refreshDashboardChatFromApi({ threadId: normalizedThreadId, cursor });
  }

  function isDashboardChatPageScrollActive() {
    return dashboardChatPageScroll;
  }

  function setDashboardChatPageScroll(nextState = false) {
    dashboardChatPageScroll = Boolean(nextState);
  }

  return {
    isDashboardChatHistoryLoading, fetchDashboardChatHistory, loadOlderDashboardChatMessagesWithApi,
    isDashboardChatPageScrollActive, setDashboardChatPageScroll,
  };
}
