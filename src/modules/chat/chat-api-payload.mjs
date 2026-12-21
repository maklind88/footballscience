export function createChatApiPayload({
  dashboardChatTeamThreadId, normalizeDashboardChatThreadId, getDashboardChatCurrentViewState,
  normalizeDashboardApiThread, mergeDashboardChatApiMessages, setApiScope, getApiThreads,
  setApiThreads, getPagination, setPagination, getModerationState, setModerationState,
  setupDashboardChatRealtime,
}) {
  function getDashboardChatLegacyStatePayload(payload = {}) {
    const state = payload?.state;
    return state && typeof state === "object" && !Array.isArray(state) ? state : null;
  }

  function isDashboardChatLegacyStatePayload(payload = {}) {
    const state = getDashboardChatLegacyStatePayload(payload);
    return Boolean(state && (Array.isArray(state.messages) || Array.isArray(state.threads)));
  }

  function getDashboardChatPayloadThreads(payload = {}) {
    if (Array.isArray(payload?.threads)) {
      return payload.threads;
    }
    const legacyState = getDashboardChatLegacyStatePayload(payload);
    return Array.isArray(legacyState?.threads) ? legacyState.threads : [];
  }

  function getDashboardChatSourceThreadId(thread = {}) {
    const type = String(thread?.type || "").trim().toLowerCase();
    return normalizeDashboardChatThreadId(
      thread?.threadId ||
        thread?.thread_id ||
        thread?.legacyThreadId ||
        thread?.legacy_thread_id ||
        thread?.metadata?.legacyThreadId ||
        thread?.metadata?.legacy_thread_id ||
        (type === "team" ? dashboardChatTeamThreadId : thread?.id),
      dashboardChatTeamThreadId
    );
  }

  function getDashboardChatPayloadThread(payload = {}, options = {}) {
    if (payload?.thread) {
      return payload.thread;
    }
    const normalizedThreadId = normalizeDashboardChatThreadId(options.threadId || "", "");
    if (!normalizedThreadId) {
      return null;
    }
    return getDashboardChatPayloadThreads(payload).find((thread) => getDashboardChatSourceThreadId(thread) === normalizedThreadId) || null;
  }

  function getDashboardChatSourceMessageThreadId(message = {}, payloadThread = null) {
    return normalizeDashboardChatThreadId(
      message?.threadId ||
        message?.thread_id ||
        message?.legacyThreadId ||
        message?.legacy_thread_id ||
        message?.metadata?.legacyThreadId ||
        message?.metadata?.legacy_thread_id ||
        getDashboardChatSourceThreadId(payloadThread || {}),
      dashboardChatTeamThreadId
    );
  }

  function getDashboardChatPayloadMessages(payload = {}, options = {}) {
    const legacyState = getDashboardChatLegacyStatePayload(payload);
    const sourceMessages = Array.isArray(payload?.messages)
      ? payload.messages
      : Array.isArray(legacyState?.messages)
        ? legacyState.messages
        : [];
    if (!options.threadId || options.search) {
      return sourceMessages;
    }

    const normalizedThreadId = normalizeDashboardChatThreadId(options.threadId, dashboardChatTeamThreadId);
    const payloadThread = getDashboardChatPayloadThread(payload, options);
    return sourceMessages.filter((message) => getDashboardChatSourceMessageThreadId(message, payloadThread) === normalizedThreadId);
  }

  function isArchivedApiThread(thread = {}) {
    return Boolean(thread?.archivedAt || thread?.archived_at || thread?.metadata?.archivedAt || thread?.metadata?.archived_at);
  }

  function updateDashboardChatApiThreads(threads = [], options = {}) {
    if (!Array.isArray(threads)) {
      return;
    }

    const existingThreads = getApiThreads().filter((thread) => thread?.threadId && !isArchivedApiThread(thread));
    const normalizedThreads = threads.map(normalizeDashboardApiThread).filter((thread) => thread?.threadId);
    const selectedThreadId = normalizeDashboardChatThreadId(getDashboardChatCurrentViewState?.().selectedThreadId || "", "");
    const shouldPreserveSelectedThread = Boolean(
      options.replace &&
        selectedThreadId &&
        existingThreads.some((thread) => thread.threadId === selectedThreadId) &&
        !normalizedThreads.some((thread) => thread.threadId === selectedThreadId)
    );
    const preservedSelectedThread = shouldPreserveSelectedThread
      ? existingThreads.find((thread) => thread.threadId === selectedThreadId)
      : null;
    const existingById = new Map(existingThreads.map((thread) => [thread.threadId, thread]));
    const byId = new Map(
      (options.replace ? [preservedSelectedThread].filter(Boolean) : existingThreads).map((thread) => [thread.threadId, thread])
    );
    normalizedThreads.forEach((thread) => {
      if (isArchivedApiThread(thread)) {
        byId.delete(thread.threadId);
      } else {
        const existingThread = existingById.get(thread.threadId) || null;
        if (!existingThread) {
          byId.set(thread.threadId, thread);
          return;
        }

        const sameLastMessage = Boolean(
          (thread.lastMessageId && existingThread.lastMessageId && thread.lastMessageId === existingThread.lastMessageId) ||
            (thread.lastMessageAt && existingThread.lastMessageAt && thread.lastMessageAt === existingThread.lastMessageAt)
        );
        const keepVerifiedMessageCount = Boolean(
          existingThread.historyComplete &&
            !thread.historyComplete &&
            sameLastMessage &&
            Number(existingThread.messageCount || 0) < Number(thread.messageCount || 0)
        );
        const nextThread = {
          ...existingThread,
          ...thread,
          createdAt: thread.createdAt || existingThread.createdAt || "",
          lastMessageAt: thread.lastMessageAt || (thread.historyComplete && !thread.messageCount ? "" : existingThread.lastMessageAt) || "",
          lastReadAt: thread.lastReadAt || existingThread.lastReadAt || "",
          participants: Array.isArray(thread.participants) && thread.participants.length
            ? thread.participants
            : existingThread.participants || [],
          permissions: Object.keys(thread.permissions || {}).length
            ? thread.permissions
            : existingThread.permissions || {},
          settings: Object.keys(thread.settings || {}).length ? thread.settings : existingThread.settings || {},
          actionItems: thread.hasActionItemsPayload ? thread.actionItems || [] : existingThread.actionItems || [],
          hasActionItemsPayload: Boolean(thread.hasActionItemsPayload || existingThread.hasActionItemsPayload),
          historyComplete: Boolean(thread.historyComplete || (existingThread.historyComplete && sameLastMessage)),
        };
        if (keepVerifiedMessageCount) {
          nextThread.messageCount = existingThread.messageCount;
        }
        byId.set(thread.threadId, nextThread);
      }
    });
    setApiThreads(Array.from(byId.values()).filter((thread) => !isArchivedApiThread(thread)));
  }

  function clearDashboardChatCachedThreadSummary(threadId, clearedAt) {
    const clearedAtMs = Date.parse(clearedAt);
    if (!threadId || !Number.isFinite(clearedAtMs)) {
      return;
    }
    setApiThreads(getApiThreads().map((thread) => {
      if (thread.threadId !== threadId || Date.parse(thread.lastMessageAt || thread.lastMessage?.createdAt) > clearedAtMs) {
        return thread;
      }
      return {
        ...thread,
        lastMessage: null,
        lastMessageId: "",
        lastMessageAt: "",
        lastMessagePreview: "",
        messageCount: 0,
        unreadCount: 0,
        historyComplete: true,
      };
    }));
  }

  function applyDashboardChatApiPayload(payload = {}, options = {}) {
    if (payload.scope) {
      setApiScope(payload.scope);
      setupDashboardChatRealtime();
    }

    if (payload.health) {
      const moderationState = getModerationState();
      setModerationState({
        ...moderationState,
        health: payload.health,
        audits: Array.isArray(payload.audits) ? payload.audits : moderationState.audits,
      });
    }

    const payloadThreads = getDashboardChatPayloadThreads(payload);
    if (payloadThreads.length) {
      updateDashboardChatApiThreads(payloadThreads, { replace: Boolean(options.replaceThreadList) });
    } else if (payload.thread) {
      updateDashboardChatApiThreads([payload.thread]);
    }
    if (options.clearedAt) {
      clearDashboardChatCachedThreadSummary(options.threadId, options.clearedAt);
    }

    if (!options.preserveCursor && (payload.nextCursor !== undefined || options.nextCursorFallback !== undefined)) {
      const cursorValue = options.nextCursorFallback ?? payload.nextCursor;
      const threadId = normalizeDashboardChatThreadId(
        options.threadId || payload.thread?.threadId || payload.thread?.legacyThreadId || payload.thread?.metadata?.legacyThreadId || dashboardChatTeamThreadId,
        dashboardChatTeamThreadId
      );
      const nextPagination = {
        ...getPagination(),
        [threadId]: String(cursorValue || ""),
      };
      setPagination(nextPagination);
    }

    const payloadThread = getDashboardChatPayloadThread(payload, options);
    const payloadMessages = getDashboardChatPayloadMessages(payload, options);

    if (Array.isArray(payload.messages) || isDashboardChatLegacyStatePayload(payload)) {
      mergeDashboardChatApiMessages(payloadMessages, {
        render: false,
        thread: payloadThread,
        keepThread: Boolean(payload.nextCursor || options.keepThread),
        replaceThreadId: options.replaceThread
          ? options.threadId || payloadThread?.threadId || payloadThread?.legacyThreadId || payloadThread?.metadata?.legacyThreadId
          : "",
      });
    }

    if (payload.message) {
      mergeDashboardChatApiMessages([payload.message], {
        render: false,
        thread: payloadThread,
      });
    }
  }

  return {
    getDashboardChatPayloadThread, getDashboardChatPayloadMessages, updateDashboardChatApiThreads,
    applyDashboardChatApiPayload,
  };
}
