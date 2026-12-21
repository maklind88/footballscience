export function createChatWidgetScroll({
  dashboardChatTeamThreadId, readDashboardChatWidgetState, normalizeDashboardChatThreadId, ui, win,
}) {
  let dashboardChatScrollToLatestRequest = { threadId: "", requestedAt: 0 };

  function focusDashboardChatWidgetComposer() {
    win.setTimeout(() => {
      const composer = ui.dashboardChatWidgetRoot?.querySelector("[data-dashboard-chat-input]");
      if (!composer?.focus) {
        return;
      }
      try {
        composer.focus({ preventScroll: true });
      } catch {
        composer.focus();
      }
    }, 0);
  }

  function focusDashboardChatElement(element) {
    if (!element?.focus) {
      return;
    }
    try {
      element.focus({ preventScroll: true });
    } catch {
      element.focus();
    }
  }

  function applyDashboardChatListScrollTop(chatList, scrollTop, threadId = "") {
    if (!chatList) {
      return;
    }
    const expectedThreadId = String(threadId || chatList.dataset?.dashboardChatActiveThread || "").trim();
    const startingTarget = chatList.querySelector?.(".is-deep-link-target");
    let previousTop;
    const apply = () => {
      // A manual scroll or a notification target takes precedence over a deferred layout retry.
      if (previousTop !== undefined && !startingTarget &&
        (Math.abs(chatList.scrollTop - previousTop) > 2 || chatList.querySelector?.(".is-deep-link-target"))) return;
      if (expectedThreadId && String(chatList.dataset?.dashboardChatActiveThread || "").trim() !== expectedThreadId) {
        return;
      }
      const maxScrollTop = Math.max(0, (chatList.scrollHeight || 0) - (chatList.clientHeight || 0));
      const targetScrollTop = typeof scrollTop === "function" ? scrollTop(chatList, maxScrollTop) : scrollTop;
      const nextScrollTop = Math.min(Math.max(0, Number(targetScrollTop) || 0), maxScrollTop);
      if (typeof chatList.scrollTo === "function") {
        chatList.scrollTo({ top: nextScrollTop, behavior: "auto" });
      } else {
        chatList.scrollTop = nextScrollTop;
      }
      previousTop = chatList.scrollTop;
    };
    apply();
    const raf = typeof win.requestAnimationFrame === "function"
      ? win.requestAnimationFrame.bind(win)
      : (callback) => win.setTimeout(callback, 0);
    raf(() => {
      apply();
      raf(apply);
    });
  }

  function scrollDashboardChatListToLatest(chatList, threadId = "") {
    if (!chatList) {
      return;
    }
    applyDashboardChatListScrollTop(chatList, (_chatList, maxScrollTop) => maxScrollTop, threadId);
  }

  function requestDashboardChatScrollToLatest(threadId = "") {
    dashboardChatScrollToLatestRequest = {
      threadId: normalizeDashboardChatThreadId(threadId || readDashboardChatWidgetState().selectedThreadId, dashboardChatTeamThreadId),
      requestedAt: Date.now(),
    };
  }

  function clearDashboardChatScrollToLatestRequest(threadId = "") {
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId || dashboardChatScrollToLatestRequest.threadId, dashboardChatTeamThreadId);
    if (!dashboardChatScrollToLatestRequest.threadId || dashboardChatScrollToLatestRequest.threadId !== normalizedThreadId) {
      return;
    }
    dashboardChatScrollToLatestRequest = { threadId: "", requestedAt: 0 };
  }

  function scrollDashboardChatActiveThreadToLatest(threadId = "") {
    const root = ui.dashboardChatWidgetRoot;
    const chatList = root?.querySelector("[data-dashboard-chat-list]");
    const targetThreadId = normalizeDashboardChatThreadId(threadId || chatList?.dataset?.dashboardChatActiveThread, dashboardChatTeamThreadId);
    if (!chatList || String(chatList.dataset?.dashboardChatActiveThread || "").trim() !== targetThreadId) {
      requestDashboardChatScrollToLatest(targetThreadId);
      return false;
    }
    scrollDashboardChatListToLatest(chatList, targetThreadId);
    clearDashboardChatScrollToLatestRequest(targetThreadId);
    return true;
  }

  function scrollDashboardChatFirstUnread(options = {}) {
    const root = ui.dashboardChatWidgetRoot;
    const jump = root?.querySelector("[data-dashboard-chat-jump-unread]");
    if (jump && !jump.hidden) return scrollDashboardChatActiveThreadToLatest(jump.dataset.dashboardChatJumpUnread);
    const target =
      root?.querySelector("[data-dashboard-chat-first-unread]") ||
      root?.querySelector("[data-dashboard-chat-first-unread-message='true']");
    if (!target?.scrollIntoView) {
      return false;
    }
    target.scrollIntoView({
      block: options.block || "center",
      inline: "nearest",
      behavior: options.behavior || "smooth",
    });
    return true;
  }

  function getDashboardChatScrollToLatestRequest() {
    return dashboardChatScrollToLatestRequest;
  }

  return {
    getDashboardChatScrollToLatestRequest, focusDashboardChatWidgetComposer, focusDashboardChatElement,
    applyDashboardChatListScrollTop, scrollDashboardChatListToLatest,
    requestDashboardChatScrollToLatest, clearDashboardChatScrollToLatestRequest,
    scrollDashboardChatActiveThreadToLatest, scrollDashboardChatFirstUnread,
  };
}
